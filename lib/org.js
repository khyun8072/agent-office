// Org hierarchy from transcripts: Bash `superset terminals send|agents create` (parent->child) and Agent/Task subagents.
// Incremental per file (byte offset). Read-only.
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { resolveSafe } from './transcript.js';
import { HOME, UUID_IN_NAME_RE, ORG_EDGE_TTL_MS, ORG_FIRST_SCAN_CAP, INTERN_DONE_MS, INTERN_MAX_RUNNING_MS, UUID_RE, clip } from './util.js';

const CHUNK = 4 * 1024 * 1024;
const files = new Map(); // terminalId -> state
let busy = false;

const CMD_RE = /(?:^|[;&|(\n])\s*(?:\S*\/)?superset\s+(terminals\s+send|agents\s+create)\b/g;

function newState(path) {
  return { path, offset: null, mtimeMs: 0, partial: false, edges: new Map(), pending: new Map(), agents: new Map(), carry: '', aiTitle: null };
}

function preview(raw) {
  if (raw == null) return '';
  let t = String(raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^\$|\$\(|\$\{|\$[A-Za-z_]/.test(t)) return '(변수)';
  return clip(t, 80);
}

// returns [{kind:'send'|'create', terminal?, text}]
function parseCommands(cmd) {
  cmd = cmd.replace(/\\"/g, '"').replace(/\\n/g, '\n');
  const out = [];
  const marks = [...cmd.matchAll(CMD_RE)];
  marks.forEach((m, i) => {
    const seg = cmd.slice(m.index, marks[i + 1] ? marks[i + 1].index : m.index + 6000);
    if (/--help\b/.test(seg.split('\n')[0])) return;
    const kind = m[1].startsWith('terminals') ? 'send' : 'create';
    const tm = /--terminal[ =]+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(seg);
    const xm = /--(?:text|message|prompt)[ =]+("([^"\\]|\\.)*"|'[^']*'|\S+)/s.exec(seg);
    let text = xm ? xm[1] : '';
    if (/^["']/.test(text)) text = text.slice(1, -1);
    if (kind === 'send') {
      if (!tm || /--no-submit/.test(seg) || !text.replace(/\$'[^']*'|[\u0000-\u001f\s]/g, '')) return; // contact only, not an instruction
      out.push({ kind, terminal: tm[1].toLowerCase(), text });
    } else out.push({ kind, text });
  });
  return out;
}

function toolText(out) {
  if (typeof out === 'string') return out;
  if (Array.isArray(out)) return out.map((x) => x?.text || '').join('\n');
  return out && typeof out === 'object' ? JSON.stringify(out) : '';
}
const ID_RE = /"(?:sessionId|terminalId)"\s*:\s*"([0-9a-f-]{36})"/gi;

function handleResult(st, callId, outText, ts) {
  const a = st.agents.get(callId);
  if (a && !a.doneAt) a.doneAt = ts;
  const p = st.pending.get(callId);
  if (!p) return;
  st.pending.delete(callId);
  const ids = [...outText.matchAll(ID_RE)].map((m) => m[1].toLowerCase()).filter((x) => UUID_RE.test(x));
  const uniq = [...new Set(ids)];
  if (uniq.length !== p.creates.length) return; // cannot pair confidently -> skip
  p.creates.forEach((c, i) => addEdge(st, uniq[i], p.ts, c.text));
}
function addEdge(st, child, ts, text) {
  const cur = st.edges.get(child);
  if (!cur || ts >= cur.at) st.edges.set(child, { at: ts, preview: preview(text) });
}

function handleLine(st, line, ownTerminal) {
  if (line.startsWith('{"type":"ai-title"')) {
    try { const t = JSON.parse(line).aiTitle; if (typeof t === 'string' && t.trim()) st.aiTitle = clip(t.trim(), 200); } catch { /* ignore */ }
    return;
  }
  const hasUse = line.includes('"tool_use"') || line.includes('function_call') || line.includes('custom_tool_call');
  let d;
  const trackedIds = [...st.pending.keys(), ...[...st.agents].filter(([, a]) => !a.doneAt).map(([k]) => k)];
  const maybeResult = trackedIds.length && (line.includes('tool_result') || line.includes('_output')) && trackedIds.some((id) => line.includes(id));
  const maybeAgent = line.includes('"Agent"') || line.includes('"Task"');
  if (!(hasUse && (line.includes('superset ') || maybeAgent)) && !maybeResult) return;
  try { d = JSON.parse(line); } catch { return; }
  if (d.isSidechain) return;
  const ts = Date.parse(d.timestamp) || 0;
  if (d.type === 'assistant' && Array.isArray(d.message?.content)) {
    for (const b of d.message.content) {
      if (b.type !== 'tool_use') continue;
      if (b.name === 'Agent' || b.name === 'Task') {
        st.agents.set(b.id, { id: b.id, description: clip(b.input?.description || '', 120), subagentType: b.input?.subagent_type || null, startedAt: ts, doneAt: 0 });
      } else if (b.name === 'Bash' && typeof b.input?.command === 'string') registerCmds(st, b.id, ts, b.input.command);
    }
  } else if (d.type === 'user' && Array.isArray(d.message?.content)) {
    for (const b of d.message.content) if (b.type === 'tool_result') handleResult(st, b.tool_use_id, toolText(b.content), ts);
  } else if (d.type === 'response_item') {
    const p = d.payload || {};
    if (p.type === 'function_call' || p.type === 'custom_tool_call') {
      let cmd = '';
      if (p.type === 'custom_tool_call') cmd = String(p.input || '');
      else { try { const a = JSON.parse(p.arguments || '{}'); cmd = Array.isArray(a.command) ? a.command.join(' ') : String(a.cmd || a.command || ''); } catch { cmd = ''; } }
      if (cmd) registerCmds(st, p.call_id, ts, cmd);
    } else if (/_output$/.test(p.type || '')) handleResult(st, p.call_id, toolText(p.output), ts);
  }
}
function registerCmds(st, id, ts, command) {
  const cmds = parseCommands(command);
  const creates = cmds.filter((c) => c.kind === 'create');
  for (const c of cmds) if (c.kind === 'send') addEdge(st, c.terminal, ts, c.text);
  if (creates.length) st.pending.set(id, { ts, creates });
}

async function scanFile(terminalId, st) {
  const { real, st: fst } = resolveSafe(st.path);
  if (st.offset !== null && fst.size === st.offset && fst.mtimeMs === st.mtimeMs) return;
  if (st.offset !== null && fst.size < st.offset) { Object.assign(st, newState(st.path)); }
  let first = st.offset === null;
  let pos = first ? Math.max(0, fst.size - ORG_FIRST_SCAN_CAP) : st.offset;
  if (first && pos > 0) st.partial = true;
  const fh = await fsp.open(real, 'r');
  try {
    let skipFirst = first && pos > 0;
    while (pos < fst.size) {
      const len = Math.min(CHUNK, fst.size - pos);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, pos);
      pos += len;
      const text = st.carry + buf.toString('utf8');
      const nl = text.lastIndexOf('\n');
      if (nl < 0) { st.carry = text; continue; }
      st.carry = text.slice(nl + 1);
      let body = text.slice(0, nl);
      if (skipFirst) { const i = body.indexOf('\n'); body = i >= 0 ? body.slice(i + 1) : ''; skipFirst = false; }
      for (const line of body.split('\n')) if (line) handleLine(st, line, terminalId);
    }
    st.offset = fst.size; st.mtimeMs = fst.mtimeMs;
  } finally { await fh.close(); }
}

// targets: [{terminalId, transcriptPath}]
export async function scanOrg(targets) {
  if (busy) return;
  busy = true;
  try {
    const want = new Set();
    for (const t of targets) {
      if (!t.transcriptPath) continue;
      want.add(t.terminalId);
      let st = files.get(t.terminalId);
      if (!st || st.path !== t.transcriptPath) { st = newState(t.transcriptPath); files.set(t.terminalId, st); }
      try { await scanFile(t.terminalId, st); } catch { /* unreadable: keep what we have */ }
    }
    for (const k of files.keys()) if (!want.has(k)) files.delete(k);
  } finally { busy = false; }
}

// ---------- AI titles ----------
// Claude: last {"type":"ai-title"} line seen by the incremental scan. Codex: ~/.codex/session_index.jsonl (append-only, offset-based).
const INDEX_FILE = path.join(HOME, '.codex', 'session_index.jsonl');
const codexTitles = new Map(); // thread uuid -> {name, at}
let idxOffset = 0; let idxCarry = ''; let idxMtime = 0;
export function scanCodexIndex() {
  try {
    const st = fs.statSync(INDEX_FILE);
    if (st.size < idxOffset) { idxOffset = 0; idxCarry = ''; codexTitles.clear(); }
    if (st.size === idxOffset && st.mtimeMs === idxMtime) return;
    const fd = fs.openSync(INDEX_FILE, 'r');
    try {
      const len = st.size - idxOffset;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, idxOffset);
      idxOffset = st.size; idxMtime = st.mtimeMs;
      const text = idxCarry + buf.toString('utf8');
      const nl = text.lastIndexOf('\n');
      idxCarry = text.slice(nl + 1);
      for (const line of text.slice(0, Math.max(nl, 0)).split('\n')) {
        if (!line) continue;
        try {
          const d = JSON.parse(line);
          if (typeof d.id !== 'string' || typeof d.thread_name !== 'string' || !d.thread_name.trim()) continue;
          const at = Date.parse(d.updated_at) || 0;
          const cur = codexTitles.get(d.id.toLowerCase());
          if (!cur || at >= cur.at) codexTitles.set(d.id.toLowerCase(), { name: clip(d.thread_name.trim(), 200), at });
        } catch { /* skip */ }
      }
    } finally { fs.closeSync(fd); }
  } catch { /* index missing: no AI titles for codex */ }
}
export function aiTitleOf({ terminalId, agentId, sessionId, transcriptPath }) {
  if (agentId === 'codex') {
    const m = UUID_IN_NAME_RE.exec(transcriptPath || '');
    for (const id of [sessionId, m && m[1]]) { const t = id && codexTitles.get(String(id).toLowerCase()); if (t) return t.name; }
    return null;
  }
  return files.get(terminalId)?.aiTitle || null;
}

// employees: snapshot employees (with id, title, floorKey, state). Mutates each with .org and returns {departments, departmentLinks, orgScan}.
export function applyOrg(employees, now, deptStore, resolveParent, wsOf, wsMeta, allWsIds = []) {
  const byId = new Map(employees.map((e) => [e.id, e]));
  const parentOf = new Map(); // child -> {parent, at, preview}  (employee-level, live parents only)
  const raw = []; // all fresh session edges, incl. ended terminals: {from, to, parentWs, childWs, at, preview}
  for (const [pid, st] of files) {
    const rp = resolveParent(pid);
    const parent = rp?.liveId || pid;
    for (const [child, ed] of st.edges) {
      if (child === parent || child === pid || now - ed.at > ORG_EDGE_TTL_MS) continue;
      raw.push({ from: parent, to: child, parentWs: wsOf(pid), childWs: wsOf(child), at: ed.at, preview: ed.preview });
      if (!rp?.liveId) continue;
      const cur = parentOf.get(child);
      if (!cur || ed.at > cur.at) parentOf.set(child, { parent, at: ed.at, preview: ed.preview });
    }
  }
  const children = new Map();
  for (const [child, p] of parentOf) {
    if (!children.has(p.parent)) children.set(p.parent, []);
    children.get(p.parent).push(child);
  }
  for (const e of employees) {
    const p = parentOf.get(e.id);
    const kids = (children.get(e.id) || []).filter((c) => byId.has(c));
    const st = files.get(e.id);
    const interns = [];
    let recentDone = 0;
    if (st && e.state !== 'offline') {
      for (const a of st.agents.values()) {
        if (!a.doneAt && now - a.startedAt < INTERN_MAX_RUNNING_MS) interns.push({ id: a.id, description: a.description, subagentType: a.subagentType, startedAt: a.startedAt });
        else if (a.doneAt && now - a.doneAt < INTERN_DONE_MS) recentDone++;
      }
    }
    let lastAt = null; let lastPrev = '';
    for (const c of children.get(e.id) || []) { const x = parentOf.get(c); if (lastAt === null || x.at > lastAt) { lastAt = x.at; lastPrev = x.preview; } }
    e.org = { parentId: p ? p.parent : null, childIds: kids, lastInstructionAt: lastAt, lastInstructionPreview: lastPrev, interns, recentDone };
  }

  // workspace-level links (cross-workspace edges only)
  const links = new Map();
  const leads = new Map(); // wsId -> Set(employee ids)
  for (const r of raw) {
    if (!r.parentWs || !r.childWs || r.parentWs === r.childWs) continue;
    const k = `${r.parentWs}|${r.childWs}`;
    let l = links.get(k);
    if (!l) { l = { from: r.parentWs, to: r.childWs, pairs: new Set(), lastAt: 0, lastPreview: '', fromEmployeeIds: new Set(), toEmployeeIds: new Set() }; links.set(k, l); }
    l.pairs.add(`${r.from}>${r.to}`);
    if (r.at >= l.lastAt) { l.lastAt = r.at; l.lastPreview = r.preview; }
    if (byId.has(r.from)) { l.fromEmployeeIds.add(r.from); if (!leads.has(r.parentWs)) leads.set(r.parentWs, new Set()); leads.get(r.parentWs).add(r.from); }
    if (byId.has(r.to)) l.toEmployeeIds.add(r.to);
  }
  const departmentLinks = [...links.values()].map((l) => ({
    from: l.from, to: l.to, count: l.pairs.size, lastAt: l.lastAt, lastPreview: l.lastPreview,
    fromEmployeeIds: [...l.fromEmployeeIds], toEmployeeIds: [...l.toEmployeeIds],
  })).sort((a, b) => b.lastAt - a.lastAt);

  const wsIds = new Set([...allWsIds, ...employees.map((e) => e.workspaceId).filter(Boolean)]);
  for (const l of departmentLinks) { wsIds.add(l.from); wsIds.add(l.to); }
  const departments = [];
  for (const id of wsIds) {
    const m = wsMeta(id);
    if (!m) continue;
    const info = deptStore.get(id);
    const memberIds = employees.filter((e) => e.workspaceId === id).map((e) => e.id);
    departments.push({
      id, key: id, name: info.name || m.name, nameSource: info.name ? 'custom' : 'workspace', floorKey: m.floorKey,
      branch: m.branch, worktreePath: m.worktreePath,
      memberIds, memberCount: memberIds.length, lastActivityAt: m.lastActivityAt ?? null, leadIds: [...(leads.get(id) || [])], info,
    });
  }
  departments.sort((a, b) => a.floorKey.localeCompare(b.floorKey) || a.name.localeCompare(b.name, 'ko'));
  const partialFiles = [...files].filter(([, s]) => s.partial).map(([k]) => k);
  return { departments, departmentLinks, orgScan: { firstScanCapBytes: ORG_FIRST_SCAN_CAP, partialFiles, filesTracked: files.size } };
}
