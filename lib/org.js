// Org hierarchy from transcripts: Bash `superset terminals send|agents create` (parent->child) and Agent/Task subagents.
// Incremental per file (byte offset). Read-only.
import fsp from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { resolveSafe } from './transcript.js';
import { execFile } from 'node:child_process';
import { HOME, UUID_IN_NAME_RE, ORG_EDGE_TTL_MS, ORG_FIRST_SCAN_CAP, INTERN_DONE_MS, INTERN_MAX_RUNNING_MS, UUID_RE, clip } from './util.js';

const CHUNK = 4 * 1024 * 1024;
const files = new Map(); // terminalId -> state
let busy = false;

const CMD_RE = /(?:^|[;&|(\n])\s*(?:\S*\/)?superset\s+(terminals\s+send|agents\s+create)\b/g;

function newState(path) {
  return { path, offset: null, mtimeMs: 0, partial: false, edges: new Map(), pending: new Map(), agents: new Map(), agentIds: new Map(), carry: '', aiTitle: null, open: new Map(), lastAt: 0, ctx: null, big: false, run: null, inbox: new Map() };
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
  // a background agent's tool_result only says it launched; it finishes when its <task-notification> arrives (trackTaskDone)
  if (a && !a.doneAt) {
    if (!outText.includes('Async agent launched')) a.doneAt = ts;
    else { const m = /agentId: ([a-z0-9]+)/.exec(outText); if (m) st.agentIds.set(m[1], callId); } // notification may carry only <task-id>
  }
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


// ---------- activity: the tool call currently in flight (tool_use / function_call without a result yet) ----------
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'apply_patch']);
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'LS', 'view_image', 'web_search']);
const SHELL_TOOLS = new Set(['Bash', 'BashOutput', 'exec', 'exec_command', 'write_stdin', 'shell', 'shell_command', 'local_shell']);
const THINK_TOOLS = new Set(['TodoWrite', 'update_plan']);
const DELEGATE_RE = /\bsuperset\s+(?:terminals\s+send|agents\s+create)\b/;
const oneLine = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
const shortPath = (p) => clip(String(p || '').split('/').filter(Boolean).slice(-2).join('/'), 30);
const shortCmd = (c) => clip(oneLine(c).replace(/^(?:cd\s+\S+\s*(?:&&|;)\s*)+/, ''), 30);

function describeTool(name, input) {
  let target = ''; let cmd = null;
  if (typeof input === 'string') { // codex custom_tool_call: raw text
    if (name === 'apply_patch') { const m = /\*\*\* (?:Update|Add|Delete) File:\s*(\S[^\n]*)/.exec(input); target = m ? shortPath(m[1]) : ''; }
    else { const m = /\bcmd:\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/.exec(input); if (m) cmd = m[2]; else { const t = /\btools\.(\w+)/.exec(input); target = t ? t[1] : ''; } }
  } else {
    const i = input && typeof input === 'object' ? input : {};
    if (i.file_path || i.notebook_path) target = shortPath(i.file_path || i.notebook_path);
    else if (SHELL_TOOLS.has(name)) cmd = Array.isArray(i.command) ? i.command.join(' ') : String(i.command || i.cmd || '');
    else if (name === 'Agent' || name === 'Task') target = clip(oneLine(i.description || i.subagent_type || ''), 30);
    else if (i.pattern || i.query) target = clip(oneLine(i.pattern || i.query), 30);
    else if (i.url) { try { target = new URL(i.url).hostname; } catch { target = ''; } }
    else if (i.path) target = shortPath(i.path);
  }
  if (cmd !== null) target = shortCmd(cmd);
  const tool = name === 'exec_command' || name === 'shell_command' || name === 'local_shell' ? 'exec' : clip(String(name || ''), 24);
  let verb = 'running';
  if (name === 'Agent' || name === 'Task' || (cmd !== null && DELEGATE_RE.test(cmd))) verb = 'delegating';
  else if (EDIT_TOOLS.has(name)) verb = 'typing';
  else if (READ_TOOLS.has(name)) verb = 'reading';
  else if (THINK_TOOLS.has(name)) verb = 'thinking';
  else if (name === 'sleep') verb = 'waiting';
  return { tool, target, verb };
}
function addOpen(st, id, at, info) {
  if (!id) return;
  st.open.set(id, { ...info, at });
  if (st.open.size > 64) st.open.delete(st.open.keys().next().value);
}
const RESULT_ID_RE = /"(?:tool_use_id|call_id)":"([^"]+)"/g;
function trackActivity(st, line) {
  if (line.includes('"isSidechain":true')) return;
  const claudeUse = line.includes('"tool_use"');
  const codexUse = line.includes('"function_call"') || line.includes('"custom_tool_call"');
  if (claudeUse || codexUse) {
    let d; try { d = JSON.parse(line); } catch { return; }
    const at = Date.parse(d.timestamp) || 0;
    if (at > st.lastAt) st.lastAt = at;
    if (d.type === 'assistant' && Array.isArray(d.message?.content)) {
      for (const b of d.message.content) if (b.type === 'tool_use') addOpen(st, b.id, at, describeTool(b.name, b.input));
      return;
    }
    if (d.type === 'response_item' && (d.payload?.type === 'function_call' || d.payload?.type === 'custom_tool_call')) {
      const p = d.payload;
      if (p.type === 'function_call') { let a = {}; try { a = JSON.parse(p.arguments || '{}'); } catch { /* keep {} */ } addOpen(st, p.call_id, at, describeTool(p.name, a)); }
      else addOpen(st, p.call_id, at, describeTool(p.name, String(p.input || '')));
      return;
    }
  }
  if (!st.open.size) return;
  const isResult = line.includes('"tool_result"') || line.includes('_call_output"');
  if (isResult) { for (const m of line.matchAll(RESULT_ID_RE)) st.open.delete(m[1]); return; }
  // a new prompt, an abort or a finished turn means anything still "open" was dropped
  if (line.includes('"type":"user"') || line.includes('"type":"task_complete"') || line.includes('"type":"turn_aborted"') || line.includes('"type":"task_started"')) st.open.clear();
}
// {tool, target, verb, at} for the employee's current state (null = nothing to show)
function activityFor(st, state, lastEventAt) {
  if (state === 'offline') return null;
  if (state === 'idle' || state === 'reporting') return { tool: '', target: '', verb: 'waiting', at: lastEventAt || 0 };
  let cur = null;
  if (st) for (const o of st.open.values()) if (!cur || o.at >= cur.at) cur = o;
  if (cur) return { tool: cur.tool, target: cur.target, verb: cur.verb, at: cur.at };
  return state === 'working' ? { tool: '', target: '', verb: 'thinking', at: lastEventAt || 0 } : null;
}

// ---------- context usage (cheap: string checks + a few regexes, no JSON.parse for Claude lines) ----------
const bigModels = new Set(); // models seen above 200k in any session: the account has the 1M window for them
const NUM = (s, k) => { const m = new RegExp(`"${k}":(\\d+)`).exec(s); return m ? Number(m[1]) : 0; };
function trackContext(st, line) {
  // Antigravity (agy): each PLANNER_RESPONSE step reports the tokens it sent (input excludes the cached part, so the three add up)
  if (line.includes('"type":"PLANNER_RESPONSE"') && line.includes('"input_tokens"')) {
    const used = NUM(line, 'input_tokens') + NUM(line, 'cache_read_tokens') + NUM(line, 'output_tokens');
    if (used) st.ctx = { used, model: (/"model":"([^"]+)"/.exec(line) || [])[1] || '', source: 'agy', at: Date.parse((/"created_at":"([^"]+)"/.exec(line) || [])[1]) || 0 };
    return;
  }
  if (line.includes('"type":"assistant"') && line.includes('"usage":{')) {
    if (line.includes('"isSidechain":true')) return;
    const i = line.indexOf('"usage":{'); const u = line.slice(i, i + 500);
    const used = NUM(u, 'input_tokens') + NUM(u, 'cache_read_input_tokens') + NUM(u, 'cache_creation_input_tokens') + NUM(u, 'output_tokens');
    const model = (/"model":"([^"]+)"/.exec(line) || [])[1] || '';
    if (!used || model === '<synthetic>') return;
    const at = Date.parse((/"timestamp":"([^"]+)"/.exec(line) || [])[1]) || 0;
    if (used > 200000) { st.big = true; bigModels.add(model); }
    st.ctx = { used, model, source: 'claude-usage', at };
    return;
  }
  if (line.includes('"content":"<command-name>/clear</command-name>') || line.includes('"subtype":"compact_boundary"') || (line.startsWith('{"parentUuid"') && line.includes('"isCompactSummary":true'))) { st.ctx = null; return; }
  if (line.includes('"token_count"') && line.includes('"model_context_window"')) {
    let d; try { d = JSON.parse(line); } catch { return; }
    const info = d.payload?.info; const l = info?.last_token_usage;
    if (!l || !info.model_context_window) return;
    st.ctx = { used: (l.total_tokens || 0) - (l.reasoning_output_tokens || 0), window: info.model_context_window, source: 'codex', at: Date.parse(d.timestamp) || 0 };
  }
}
// read-only: any ~/.claude*/settings.json with a [1m] model. Answers from the last read; re-reads in the background every 30s.
let claudeModelCache = { at: 0, oneM: false, busy: false };
function settingsSay1M() {
  const c = claudeModelCache;
  if (!c.busy && Date.now() - c.at >= 30000) {
    c.busy = true;
    (async () => {
      let oneM = false;
      for (const d of await fsp.readdir(HOME)) {
        if (!d.startsWith('.claude') || d.endsWith('.json') || d.includes('bak')) continue;
        try { const j = JSON.parse(await fsp.readFile(path.join(HOME, d, 'settings.json'), 'utf8')); if (typeof j.model === 'string' && /\[1m\]/i.test(j.model)) oneM = true; } catch { /* no settings */ }
      }
      c.oneM = oneM;
    })().catch(() => {}).finally(() => { c.at = Date.now(); c.busy = false; });
  }
  return c.oneM;
}
// -> employee.context | null.  Codex: exact window + Codex's own formula (12k baseline). Claude: window is inferred (200k, or 1M when [1m]/usage>200k).
function contextFor(st) {
  const c = st?.ctx; if (!c) return null;
  if (c.source === 'codex') {
    const BASE = 12000; const pct = Math.max(0, Math.min(100, Math.round(((c.used - BASE) / Math.max(1, c.window - BASE)) * 100)));
    return { usedTokens: c.used, windowTokens: c.window, pct, source: 'codex', estimated: false, at: c.at };
  }
  if (c.source === 'agy') {
    // window per model family as Google's model list reports it (fetchAvailableModels maxTokens): Gemini 1,048,576 · Claude 1,000,000 · GPT-OSS 131,072.
    // Gemini 4 itself is not in that list, so its window is the Gemini family value (estimated). Measured: a session ran to 480K with no compaction.
    const w = /^claude/i.test(c.model) ? 1000000 : /^gpt-oss/i.test(c.model) ? 131072 : 1048576;
    return { usedTokens: c.used, windowTokens: w, pct: Math.min(100, Math.round((c.used / w) * 100)), source: 'agy', estimated: true, at: c.at };
  }
  const oneM = st.big || bigModels.has(c.model) || /\[1m\]/i.test(c.model) || settingsSay1M();
  const windowTokens = oneM ? 1000000 : 200000;
  return { usedTokens: c.used, windowTokens, pct: Math.min(100, Math.round((c.used / windowTokens) * 100)), source: 'claude-usage', estimated: true, at: c.at };
}

// model + effort actually used: Claude logs each request as {"type":"api-request", params:{model, output_config:{effort}}},
// Codex each turn as {"type":"turn_context", payload:{model, effort}}. Regex on the raw line: these can be large.
function trackRun(st, line) {
  if (!line.includes('"type":"api-request"') && !line.includes('"type":"turn_context"')) return;
  const m = /"model":"([^"]{1,80})"/.exec(line); if (!m) return;
  const e = /"effort":"([a-z]{2,10})"/.exec(line);
  st.run = { model: m[1], effort: e ? e[1] : null };
  const t = /"timestamp":"([^"]+)"/.exec(line); const at = t ? Date.parse(t[1]) : NaN; if (at > (st.runAt || 0)) st.runAt = at; // last real model request
}
// messages another Claude session sent straight to this one (SendMessage): <cross-session-message from="uds:/tmp/cc-socks/<pid>.sock"
// from-name="..."> — the sender is resolved later (by its name, or by the pid's --resume session id)
function trackInbox(st, line) {
  if (!line.includes('cross-session-message')) return;
  const m = /from=\\?"uds:[^"\\]*\/(\d+)\.sock\\?" from-name=\\?"([^"\\]*)\\?"/.exec(line); if (!m) return;
  const t = /"timestamp":"([^"]+)"/.exec(line); const at = t ? Date.parse(t[1]) : NaN; if (!(at > 0)) return;
  const body = /from-mode=\\?"[^"\\]*\\?">([\s\S]{0,400})/.exec(line);
  const key = `${m[1]}|${m[2]}`; const cur = st.inbox.get(key);
  const text = body ? body[1].replace(/\\n/g, ' ') : '';
  // a result report ("[냉장고] DONE — …", "BLOCKED — …") goes to whoever gave the work: the receiver is the one in charge
  const report = /^\s*(\[[^\]]{1,80}\]\s*)?(DONE|BLOCKED)\b/.test(text);
  const order = /^\s*\[[^\]]*지시[^\]]*\]/.test(text); // "[허브 지시] …": an explicit instruction
  if (!cur || at >= cur.at || (report && !cur.report) || (order && !cur.order)) st.inbox.set(key, { pid: m[1], name: m[2], at, report: report || !!cur?.report, order: order || !!cur?.order, preview: preview(text) });
}
// Esc: Claude writes a "[Request interrupted by user" turn, Codex a turn_aborted event — neither fires a Stop hook
function trackInterrupt(st, line) {
  if (!(line.includes('[Request interrupted by user') && line.includes('"type":"user"')) && !line.includes('"turn_aborted"')) return;
  if (line.includes('"isSidechain":true')) return;
  const t = /"timestamp":"([^"]+)"/.exec(line); const at = t ? Date.parse(t[1]) : NaN; if (at > (st.stoppedAt || 0)) st.stoppedAt = at;
}
// Esc sent from the app: an Esc before Claude's first output leaves no interrupt line in the transcript, so record it here
export function noteInterrupt(terminalId, at) {
  const st = files.get(terminalId); if (st && at > (st.stoppedAt || 0)) st.stoppedAt = at;
}
function handleLine(st, line, ownTerminal) {
  if (line.startsWith('{"type":"ai-title"')) {
    try { const t = JSON.parse(line).aiTitle; if (typeof t === 'string' && t.trim()) st.aiTitle = clip(t.trim(), 200); } catch { /* ignore */ }
    return;
  }
  trackActivity(st, line);
  trackContext(st, line);
  trackRun(st, line);
  trackInbox(st, line);
  trackInterrupt(st, line);
  trackTaskDone(st, line);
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
// background agent finished: Claude Code logs <task-notification>…<tool-use-id>ID</tool-use-id> (queue-operation and/or user line)
const TASK_DONE_RE = /<task-notification>\\n<task-id>([^<]+)<\/task-id>(?:\\n<tool-use-id>([^<]+)<\/tool-use-id>)?/g;
function trackTaskDone(st, line) {
  if (!line.includes('<task-notification>')) return;
  const ts = Date.parse((/"timestamp":"([^"]+)"/.exec(line) || [])[1]) || Date.now();
  for (const m of line.matchAll(TASK_DONE_RE)) { const a = st.agents.get(m[2] || st.agentIds.get(m[1])); if (a && !a.doneAt) a.doneAt = ts; }
}
function registerCmds(st, id, ts, command) {
  const cmds = parseCommands(command);
  const creates = cmds.filter((c) => c.kind === 'create');
  for (const c of cmds) if (c.kind === 'send') addEdge(st, c.terminal, ts, c.text);
  if (creates.length) st.pending.set(id, { ts, creates });
}

async function scanFile(terminalId, st) {
  const { real, st: fst } = await resolveSafe(st.path);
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
      if (!st || st.path !== t.transcriptPath) {
        const old = st; st = newState(t.transcriptPath); files.set(t.terminalId, st);
        // same terminal, new transcript (/clear, /compact): keep its name until the new one is titled, its rest timer and who it instructed / heard from
        if (old) Object.assign(st, { prevTitle: old.aiTitle || old.prevTitle || null, runAt: old.runAt, lastAt: old.lastAt, edges: old.edges, inbox: old.inbox });
      }
      try { await scanFile(t.terminalId, st); } catch { /* unreadable: keep what we have */ }
    }
    for (const k of files.keys()) if (!want.has(k)) files.delete(k);
  } finally { busy = false; }
}

// ---------- AI titles ----------
// Claude: last {"type":"ai-title"} line seen by the incremental scan. Codex: ~/.codex/session_index.jsonl (append-only, offset-based).
const INDEX_FILE = path.join(HOME, '.codex', 'session_index.jsonl');
const codexTitles = new Map(); // thread uuid -> {name, at}
let idxOffset = 0; let idxCarry = ''; let idxMtime = 0; let idxBusy = false;
export async function scanCodexIndex() {
  if (idxBusy) return;
  idxBusy = true;
  try {
    const st = await fsp.stat(INDEX_FILE);
    if (st.size < idxOffset) { idxOffset = 0; idxCarry = ''; codexTitles.clear(); }
    if (st.size === idxOffset && st.mtimeMs === idxMtime) return;
    const fh = await fsp.open(INDEX_FILE, 'r');
    try {
      const len = st.size - idxOffset;
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, idxOffset);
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
    } finally { await fh.close(); }
  } catch { /* index missing: no AI titles for codex */ } finally { idxBusy = false; }
}
// Antigravity (agy): titles live in ~/.gemini/antigravity-cli/conversation_summaries.db, keyed by conversation id (= agent_session_id)
const AGY_DB = path.join(HOME, '.gemini', 'antigravity-cli', 'conversation_summaries.db');
let agyTitles = new Map(); let agyAt = 0;
function agyTitle(id) {
  if (Date.now() - agyAt > 30000) {
    agyAt = Date.now();
    try { const db = new DatabaseSync(AGY_DB, { readOnly: true }); try { agyTitles = new Map(db.prepare('SELECT conversation_id AS id, title FROM conversation_summaries').all().map((r) => [r.id, r.title])); } finally { db.close(); } } catch { /* not installed / locked: keep last */ }
  }
  const t = id && agyTitles.get(id); return t ? clip(t, 200) : null;
}
// Antigravity subagents (invoke_subagent) are conversations of their own: rows whose parent_conversation_id is the session.
// Running = status other than IDLE; the role comes from brain/<parent>/.system_generated/subagents/<child>.json.
let agyKids = new Map(); let agyKidsAt = 0;
const agyTime = (s) => Date.parse(String(s || '').replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')) || 0;
function agyInterns(parentId, now) {
  if (now - agyKidsAt > 5000) {
    agyKidsAt = now;
    try {
      const db = new DatabaseSync(AGY_DB, { readOnly: true });
      try {
        const m = new Map();
        for (const r of db.prepare("SELECT conversation_id AS id, parent_conversation_id AS parent, status, agent_name AS agent, last_modified_time AS mod FROM conversation_summaries WHERE parent_conversation_id != ''").all()) { if (!m.has(r.parent)) m.set(r.parent, []); m.get(r.parent).push(r); }
        agyKids = m;
      } finally { db.close(); }
    } catch { /* keep last */ }
  }
  const out = [];
  for (const r of agyKids.get(parentId) || []) {
    const running = r.status !== 'CASCADE_RUN_STATUS_IDLE'; const doneAt = running ? 0 : agyTime(r.mod);
    if (!running && now - doneAt >= INTERN_DONE_MS) continue;
    const { role, startedAt } = agyDescriptor(parentId, r.id);
    if (running && startedAt && now - startedAt >= INTERN_MAX_RUNNING_MS) continue;
    out.push({ id: r.id, description: clip(role || r.agent || '', 120), subagentType: r.agent || null, startedAt, ...(doneAt ? { doneAt } : {}) });
  }
  return out;
}
// brain/<parent>/.system_generated/subagents/<child>.json: read once in the background, then reused (empty until read)
const agyDesc = new Map(); // child id -> { role, startedAt } | 'busy'
function agyDescriptor(parentId, id) {
  const c = agyDesc.get(id);
  if (c && c !== 'busy') return c;
  if (!c) {
    agyDesc.set(id, 'busy');
    const f = path.join(HOME, '.gemini', 'antigravity-cli', 'brain', parentId, '.system_generated', 'subagents', `${id}.json`);
    Promise.all([fsp.readFile(f, 'utf8'), fsp.stat(f)])
      .then(([t, st]) => agyDesc.set(id, { role: JSON.parse(t).subagentDescriptor?.role || '', startedAt: st.mtimeMs }))
      .catch(() => agyDesc.set(id, { role: '', startedAt: 0 })); // no descriptor
  }
  return { role: '', startedAt: 0 };
}
export function aiTitleOf({ terminalId, agentId, sessionId, transcriptPath }) {
  if (agentId === 'agy') return agyTitle(sessionId);
  if (agentId === 'codex') {
    const m = UUID_IN_NAME_RE.exec(transcriptPath || '');
    for (const id of [sessionId, m && m[1]]) { const t = id && codexTitles.get(String(id).toLowerCase()); if (t) return t.name; }
    return null;
  }
  const st = files.get(terminalId); return st?.aiTitle || st?.prevTitle || null;
}

// sender of a cross-session message: the employee titled with that name, or the live Claude process behind the socket
// (`claude --resume <session id>`), matched to the employee running that session. ps output is cached per pid.
// ps runs in the background; until it answers, the last answer (or none) is used.
const pidSessions = new Map();
function senderOf(x, employees) {
  const byName = employees.find((e) => e.title === x.name); if (byName) return byName.id;
  let c = pidSessions.get(x.pid);
  if (!c || (!c.busy && Date.now() - c.at > 10 * 60 * 1000)) {
    c = { sid: c?.sid ?? null, at: Date.now(), busy: true }; pidSessions.set(x.pid, c);
    const cur = c;
    execFile('ps', ['-o', 'command=', '-p', String(x.pid)], { encoding: 'utf8', timeout: 2000 }, (err, cmd) => {
      const m = err ? null : /--(?:resume|session-id)[ =]([0-9a-f-]{36})/i.exec(cmd);
      cur.sid = m ? m[1].toLowerCase() : null; cur.at = Date.now(); cur.busy = false;
    });
  }
  return c.sid ? employees.find((e) => (e._k || '').toLowerCase() === c.sid)?.id || null : null;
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
  // direct session-to-session messages count as instructions too (sender found by its name, else by its process)
  for (const [tid, st] of files) {
    for (const x of st.inbox.values()) {
      if (now - x.at > ORG_EDGE_TTL_MS) continue;
      const sender = senderOf(x, employees); if (!sender || sender === tid) continue;
      // reports point back up (receiver = the one in charge); other messages are instructions (sender in charge)
      const [boss, worker] = x.report ? [tid, sender] : [sender, tid];
      raw.push({ from: boss, to: worker, parentWs: wsOf(boss), childWs: wsOf(worker), at: x.at, preview: x.preview, msg: true, report: x.report || x.order });
      const cur = parentOf.get(worker); if (!cur || x.at > cur.at) parentOf.set(worker, { parent: boss, at: x.at, preview: x.preview });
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
        else if (a.doneAt && now - a.doneAt < INTERN_DONE_MS) { recentDone++; interns.push({ id: a.id, description: a.description, subagentType: a.subagentType, startedAt: a.startedAt, doneAt: a.doneAt }); } // finished: stands still for a while
      }
    }
    if (e.agentId === 'agy' && e.state !== 'offline' && UUID_RE.test(e._k || '')) for (const x of agyInterns(e._k, now)) { interns.push(x); if (x.doneAt) recentDone++; }
    interns.sort((a, b) => !!a.doneAt - !!b.doneAt); // running ones first: the office shows only the first two
    let lastAt = null; let lastPrev = '';
    for (const c of children.get(e.id) || []) { const x = parentOf.get(c); if (lastAt === null || x.at > lastAt) { lastAt = x.at; lastPrev = x.preview; } }
    if (e.state === 'working' && st?.stoppedAt > e.lastEventAt) Object.assign(e, { state: 'idle', interrupted: true, stale: false, stateSource: 'transcript', activityLabel: '중단됨 (Esc)' }); // until the next prompt's Start
    e.activity = activityFor(st, e.state, e.lastEventAt);
    e.context = e.state === 'offline' ? null : contextFor(st);
    e.run = e.run || st?.run || null;
    e.activeAt = Math.max(st?.runAt || 0, st?.lastAt || 0) || null; // Superset re-attaching a terminal is not activity
    e.org = { parentId: p ? p.parent : null, childIds: kids, lastInstructionAt: lastAt, lastInstructionPreview: lastPrev, interns, recentDone };
  }

  // workspace-level links (cross-workspace edges only)
  const links = new Map();
  const leads = new Map(); // wsId -> Set(employee ids)
  for (const r of raw) {
    // 팀장 (last 24h, same department too) = started/sent work with `superset agents create|terminals send`, or received a
    // DONE/BLOCKED report from another session, or sent one marked "[… 지시]". Plain session messages alone do not make a lead. Links stay cross-department.
    if (byId.has(r.from) && r.parentWs && r.from !== r.to && (!r.msg || r.report)) { if (!leads.has(r.parentWs)) leads.set(r.parentWs, new Set()); leads.get(r.parentWs).add(r.from); }
    if (!r.parentWs || !r.childWs || r.parentWs === r.childWs) continue;
    const k = `${r.parentWs}|${r.childWs}`;
    let l = links.get(k);
    if (!l) { l = { from: r.parentWs, to: r.childWs, pairs: new Set(), lastAt: 0, lastPreview: '', fromEmployeeIds: new Set(), toEmployeeIds: new Set() }; links.set(k, l); }
    l.pairs.add(`${r.from}>${r.to}`);
    if (r.at >= l.lastAt) { l.lastAt = r.at; l.lastPreview = r.preview; }
    if (byId.has(r.from)) l.fromEmployeeIds.add(r.from);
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
      memberIds, memberCount: memberIds.length, lastActivityAt: m.lastActivityAt ?? null, createdAt: m.createdAt ?? null, leadIds: [...(leads.get(id) || [])], info,
    });
  }
  departments.sort((a, b) => a.floorKey.localeCompare(b.floorKey) || a.name.localeCompare(b.name, 'ko'));
  const partialFiles = [...files].filter(([, s]) => s.partial).map(([k]) => k);
  return { departments, departmentLinks, orgScan: { firstScanCapBytes: ORG_FIRST_SCAN_CAP, partialFiles, filesTracked: files.size } };
}
