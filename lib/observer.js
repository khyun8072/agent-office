// Real-data observer: host.db (read-only) + superset CLI titles -> snapshot.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { execFile } from 'node:child_process';
import { HOME, SUPERSET_BIN, SESSIONS_DIR, OLD_SESSIONS_DIR, UUID_RE, UUID_IN_NAME_RE, REPORT_WINDOW_MS, DAY_MS, STALE_MS } from './util.js';
import { createReportRing } from './store.js';
import { scanOrg, scanCodexIndex, aiTitleOf, applyOrg } from './org.js';
import { openCodeInfo } from './opencode.js';

const HOST_ROOT = path.join(HOME, '.superset', 'host');
const connectedAt = Date.now();
const ring = createReportRing();
const ringIdsAtStart = new Set(ring.all().map((e) => e.id));
const firstSeen = new Map(); // stop id -> ms first observed by this process
const titleCache = new Map(); // terminalId -> title
let titlesAt = 0;
let titlesBusy = false;
let rows = { ok: false, error: '아직 읽지 않음', rows: [], workspaces: [], hostDb: null };
let infoStore = null;
let deptStore = null;

export function setInfoStore(s, d) { infoStore = s; deptStore = d; }

function findHostDb() {
  let best = null;
  for (const d of fs.readdirSync(HOST_ROOT)) {
    const f = path.join(HOST_ROOT, d, 'host.db');
    try { const st = fs.statSync(f); if (!best || st.mtimeMs > best.m) best = { f, m: st.mtimeMs }; } catch { /* skip */ }
  }
  if (!best) throw new Error('host.db 를 찾을 수 없음 (~/.superset/host/*/host.db)');
  return best.f;
}

const SQL = `
SELECT b.terminal_id, b.workspace_id, b.agent_id, b.agent_session_id, b.started_at, b.last_event_at, b.last_event_type,
       b.ended_at, b.end_reason, b.resumed_into_terminal_id, b.transcript_path, s.status AS s_status, s.custom_title,
       w.project_id, w.worktree_path, w.branch, w.name AS wname, p.name AS pname, p.repo_path
FROM terminal_agent_bindings b
LEFT JOIN terminal_sessions s ON s.id = b.terminal_id
LEFT JOIN workspaces w ON w.id = b.workspace_id
LEFT JOIN projects p ON p.id = w.project_id`;

function readRows() {
  let db;
  try {
    const hostDb = findHostDb();
    db = new DatabaseSync(hostDb, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 1500');
    const r = db.prepare(SQL).all();
    const w = db.prepare(`SELECT w.id AS workspace_id, w.project_id, w.worktree_path, w.branch, w.name AS wname, w.last_activity_at, w.created_at, p.name AS pname, p.repo_path
      FROM workspaces w LEFT JOIN projects p ON p.id = w.project_id WHERE w.archived_at IS NULL`).all();
    rows = { ok: true, error: null, rows: r, workspaces: w, hostDb };
  } catch (e) {
    rows = { ...rows, ok: false, error: String(e.message || e) }; // keep last good rows
  } finally {
    try { db?.close(); } catch { /* ignore */ }
  }
}

// Titles via CLI (async, every 10s). Only `terminals list` — read-only.
function refreshTitles(workspaceIds) {
  if (titlesBusy || Date.now() - titlesAt < 10000) return;
  titlesBusy = true;
  titlesAt = Date.now();
  Promise.all([...workspaceIds].map((id) => new Promise((resolve) => {
    execFile(SUPERSET_BIN, ['terminals', 'list', '--local', '--workspace', id, '--json'], { timeout: 8000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve();
      try {
        for (const s of JSON.parse(out).sessions || []) {
          const t = String(s.title || '').replace(/^[←-⯿⠀-⣿*·•]+\s*/u, '').trim();
          if (s.terminalId && t) titleCache.set(s.terminalId, t);
        }
      } catch { /* ignore */ }
      resolve();
    });
  }))).finally(() => { titlesBusy = false; });
}

const STATE_LABEL = {
  working: '작업 중',
  approval: '승인 대기 (대표 결재)',
  reporting: '완료 보고 중',
  idle: '응답 대기',
  unknown: '상태 확인 필요',
  offline: '퇴근',
};

function floorOf(r) {
  const wt = r.worktree_path || '';
  if (wt && [SESSIONS_DIR, OLD_SESSIONS_DIR].some((d) => wt === d || wt.startsWith(d + path.sep))) return { key: 'personal', name: '개인 작업', kind: 'personal', path: SESSIONS_DIR };
  if (r.project_id && r.pname) return { key: r.project_id, name: r.pname, kind: 'project', path: r.repo_path || wt };
  const p = wt || '(알 수 없음)';
  return { key: p, name: path.basename(p) || p, kind: 'folder', path: p };
}

function codexUuid(r) {
  if (r.agent_id !== 'codex') return null;
  if (UUID_RE.test(r.agent_session_id || '')) return r.agent_session_id.toLowerCase();
  const m = UUID_IN_NAME_RE.exec(r.transcript_path || '');
  return m && UUID_RE.test(m[1]) ? m[1].toLowerCase() : null;
}

function titleOf(r, openCode) {
  if (r.custom_title && r.custom_title.trim()) return { title: r.custom_title.trim(), titleSource: 'custom' };
  const ai = r.agent_id === 'opencode' ? openCode?.title : aiTitleOf({ terminalId: r.terminal_id, agentId: r.agent_id, sessionId: r.agent_session_id, transcriptPath: r.transcript_path });
  if (ai) return { title: ai, titleSource: 'ai' };
  if (titleCache.get(r.terminal_id)) return { title: titleCache.get(r.terminal_id), titleSource: 'terminal' };
  return { title: r.wname || path.basename(r.worktree_path || '') || r.terminal_id, titleSource: 'workspace' };
}

// Superset sometimes marks a still-running agent 'detached' (e.g. after the agent runs `codex`
// inside its terminal) and stops sending it events. Read the transcript tail instead: a turn-end
// record means idle, anything else means working. Only the last DAY_MS counts.
const TURN_END = new Set(['turn_duration', 'stop_hook_summary', 'away_summary']);
function detachedState(r, now) {
  if (r.end_reason !== 'detached' || !r.transcript_path) return null;
  let buf;
  try {
    const fd = fs.openSync(r.transcript_path, 'r');
    try {
      const size = fs.fstatSync(fd).size, n = Math.min(size, 256 * 1024);
      buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, size - n);
    } finally { fs.closeSync(fd); }
  } catch { return null; }
  const lines = buf.toString('utf8').split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    let d; try { d = JSON.parse(lines[i]); } catch { continue; }
    const at = Date.parse(d.timestamp);
    if (!at) continue;
    if (now - at > DAY_MS) return null;
    return { last_event_type: d.type === 'system' && TURN_END.has(d.subtype) ? 'Stop' : 'Start', last_event_at: at };
  }
  return null;
}

export function buildSnapshot({ recent = false } = {}) {
  const now = Date.now();
  const employees = [];
  const floorMap = new Map();
  const wsIds = new Set();

  for (let r of rows.rows) {
    const det = r.ended_at != null && r.s_status === 'active' ? detachedState(r, now) : null;
    if (det) r = { ...r, ...det, ended_at: null };
    const active = r.ended_at == null && r.s_status === 'active';
    const last = r.last_event_at || r.started_at || 0;
    if (!active && !(recent && now - (r.ended_at || last) < DAY_MS)) continue;
    const fl = floorOf(r);
    if (!floorMap.has(fl.key)) floorMap.set(fl.key, { ...fl, employeeCount: 0, doing: [] });
    let state;
    let stale = false;
    const id = `${r.terminal_id}:${r.last_event_at}`;
    if (!active) state = 'offline';
    else switch (r.last_event_type) {
      case 'Start': state = 'working'; stale = now - last > STALE_MS; break;
      case 'PermissionRequest': state = 'approval'; break;
      case 'Stop': {
        state = 'idle';
        if (!firstSeen.has(id)) firstSeen.set(id, ringIdsAtStart.has(id) ? 0 : now);
        if (now - last < REPORT_WINDOW_MS && now - firstSeen.get(id) < REPORT_WINDOW_MS) state = 'reporting';
        break;
      }
      case 'Attached': state = 'idle'; break;
      default: state = 'unknown';
    }
    const model = ['claude', 'codex', 'agy', 'opencode'].includes(r.agent_id) ? r.agent_id : 'unknown'; // agy = Google Antigravity CLI
    const openCode = model === 'opencode' ? openCodeInfo(r.agent_session_id) : null;
    const { title, titleSource } = titleOf(r, openCode);
    const uuid = codexUuid(r);
    wsIds.add(r.workspace_id);
    const emp = {
      id: r.terminal_id, workspaceId: r.workspace_id || '', workspaceName: r.wname || '', branch: r.branch || '', worktreePath: r.worktree_path || '',
      floorKey: fl.key, model, agentId: r.agent_id || '', title, titleSource, state,
      run: openCode?.run || null,
      stateSource: state === 'working' && stale ? 'inferred' : 'event',
      stale, lastEventType: r.last_event_type || '', lastEventAt: r.last_event_at || 0, startedAt: r.started_at || 0,
      activityLabel: stale ? '추정: 작업 중 (30분+ 이벤트 없음)' : STATE_LABEL[state],
      reportSeq: state === 'reporting' ? id : null,
      links: { superset: r.workspace_id ? `superset://v2-workspace/${r.workspace_id}` : null, codex: uuid ? `codex://threads/${uuid}` : null },
    };
    employees.push(emp);
    Object.defineProperty(emp, '_k', { value: r.agent_session_id || r.terminal_id, enumerable: false });
    if (active) { // keep transcript info for report/detail lookups (not serialized)
      Object.defineProperty(emp, '_t', { value: conversationOf(r), enumerable: false });
    }
    const f = floorMap.get(fl.key);
    f.employeeCount++;
    if (state === 'working' || state === 'approval' || state === 'reporting') f.doing.push(title);
  }

  const live = new Map(employees.map((e) => [e.id, e]));
  const byTerm = new Map(rows.rows.map((x) => [x.terminal_id, x]));
  const resolveParent = (pid) => {
    if (live.has(pid)) return { liveId: pid };
    const row = byTerm.get(pid);
    if (!row) return null;
    let cur = row;
    for (let i = 0; i < 10 && cur; i++) { // follow resume chain to a live terminal
      const nx = cur.resumed_into_terminal_id;
      if (!nx) break;
      if (live.has(nx)) return { liveId: nx };
      cur = byTerm.get(nx);
    }
    if (row.agent_session_id) { // same agent session resumed in another live terminal
      const m = employees.find((e) => e._k === row.agent_session_id);
      if (m) return { liveId: m.id };
    }
    return null; // ended lead, no live successor: employee-level edge dropped (workspace links still count it)
  };
  const orgRes = applyOrg(employees, now, deptStore, resolveParent,
    (tid) => byTerm.get(tid)?.workspace_id || null,
    (wsId) => {
      const r = rows.workspaces.find((x) => x.workspace_id === wsId) || rows.rows.find((x) => x.workspace_id === wsId);
      if (!r) return null;
      const fl = floorOf(r);
      if (!floorMap.has(fl.key)) floorMap.set(fl.key, { ...fl, employeeCount: 0, doing: [] });
      return { name: r.wname || path.basename(r.worktree_path || '') || wsId, branch: r.branch || '', worktreePath: r.worktree_path || '', floorKey: fl.key, lastActivityAt: r.last_activity_at || null, createdAt: r.created_at || null };
    }, rows.workspaces.map((x) => x.workspace_id));

  // report ring (active Stops within 24h)
  for (const e of employees) {
    if (e.lastEventType !== 'Stop' || e.state === 'offline' || now - e.lastEventAt > DAY_MS) continue;
    ring.upsert({ id: `${e.id}:${e.lastEventAt}`, employeeId: e.id, title: e.title, model: e.model, at: e.lastEventAt, floorKey: e.floorKey, ...e._t });
  }
  ring.flush(now);
  const recent24 = ring.all().filter((e) => now - e.at <= DAY_MS);
  const reportsCount = recent24.length; // the list below is capped at 200; the whiteboard shows the real 24h count
  const reports = recent24
    .sort((a, b) => b.at - a.at).slice(0, 200)
    .map(({ id, employeeId, model, title, at, floorKey }) => ({ id, employeeId, model, title, at, floorKey }));

  const waiting = employees.filter((e) => e.state === 'approval').map((e) => ({
    id: `${e.id}:${e.lastEventAt}`, employeeId: e.id, kind: 'approval', since: e.lastEventAt, title: e.title, floorKey: e.floorKey,
  }));

  employees.sort((a, b) => a.floorKey.localeCompare(b.floorKey) || b.lastEventAt - a.lastEventAt);
  const rank = { project: 0, folder: 1, personal: 2 };
  const floors = [...floorMap.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || a.name.localeCompare(b.name, 'ko'))
    .map((f) => ({ ...f, info: infoStore ? infoStore.get(f.key) : { intro: '', goal: '', updatedAt: 0 } }));

  refreshTitles(wsIds);
  return {
    observedAt: now, connectedAt, observationModelCalls: 0, demo: false,
    source: { hostDb: rows.hostDb, ok: rows.ok, error: rows.error },
    floors, employees, waiting, reports, reportsCount,
    departments: orgRes.departments, departmentLinks: orgRes.departmentLinks, orgScan: orgRes.orgScan,
  };
}

// internal lookups for report / detail
function conversationOf(r) {
  return { transcriptPath: r.transcript_path, agentId: r.agent_id, ...(r.agent_id === 'opencode' ? { sessionId: r.agent_session_id } : {}) };
}
export function findEmployeeInternal(id) {
  const r = rows.rows.find((x) => x.terminal_id === id);
  return r ? { ...conversationOf(r), workspaceId: r.workspace_id } : null;
}
export const workspaceExists = (id) => rows.workspaces.some((w) => w.workspace_id === id);
export function findReportEntry(id) {
  const e = ring.get(id);
  if (e) return e;
  const [tid, ts] = id.split(':');
  const r = rows.rows.find((x) => x.terminal_id === tid && String(x.last_event_at) === ts && x.last_event_type === 'Stop');
  return r ? { id, at: Number(ts), ...conversationOf(r) } : null;
}


export function pollDb() {
  readRows();
  scanCodexIndex();
  const now = Date.now();
  const targets = rows.rows.filter((r) => r.transcript_path && ((r.ended_at == null && r.s_status === 'active') || now - (r.ended_at || r.last_event_at || 0) < DAY_MS))
    .map((r) => ({ terminalId: r.terminal_id, transcriptPath: r.transcript_path }));
  scanOrg(targets).catch(() => {});
}
