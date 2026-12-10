// Agent Office backend. Zero deps, 127.0.0.1 only, read-only toward Superset/Claude/Codex.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { HOME, PUBLIC_DIR, DATA_DIR, SUPERSET_BIN, REPORT_ID_RE, EMPLOYEE_ID_RE, clip } from './lib/util.js';
import { createProjectsStore, createDepartmentsStore } from './lib/store.js';
import { buildSnapshot, pollDb, setInfoStore, findEmployeeInternal, findReportEntry, workspaceExists, approvalTargets, noteApprovalScreen } from './lib/observer.js';
import { buildDemoSnapshot, demoReport, demoRecent } from './lib/demo.js';
import { readReport, readRecent, readChat } from './lib/transcript.js';
import { openCodeFooter } from './lib/opencode.js';
import { AGENT_OPTIONS, effortsFor } from './lib/agent-options.js';
import { noteInterrupt } from './lib/org.js';
import { analyzeScreen, clearDone, approvalVerdict } from './lib/screen.js';
import { reportLines } from './lib/report-lines.js';
import { advance as advanceStops, isStopped, setStopAfter, stopState, STOPPED_ERROR } from './lib/stop-after.js';
import { decisionsView, findCard, markSent, markSeen, reviewPath, answerLine, moveCard, holdLine, oneLine, CARD_ID_RE } from './lib/decisions.js';

const PORT = Number(process.env.PORT) || 4777;
const HOST = '127.0.0.1';
const HINT = 'Superset에서 원래 터미널을 열어 확인하세요';

const realInfo = createProjectsStore({ persist: true });
const demoInfo = createProjectsStore({ persist: false });
const realDept = createDepartmentsStore({ persist: true });
const demoDept = createDepartmentsStore({ persist: false });
setInfoStore(realInfo, realDept);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.map': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json',
};

// ---------- snapshots ----------
// the code version this server runs (git HEAD + a hash of public/ at start): open pages reload themselves when it changes after a restart,
// also for page changes not committed yet
const PUBLIC_HASH = (() => {
  const h = crypto.createHash('sha1');
  const walk = (d) => { for (const n of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const f = path.join(d, n.name); if (n.isDirectory()) walk(f); else h.update(n.name).update(fs.readFileSync(f)); } };
  try { walk(PUBLIC_DIR); return h.digest('hex').slice(0, 8); } catch { return 'x'; }
})();
const GIT_HEAD = (() => {
  try {
    const g = path.join(path.dirname(new URL(import.meta.url).pathname), '.git'); const head = fs.readFileSync(path.join(g, 'HEAD'), 'utf8').trim();
    if (!head.startsWith('ref: ')) return head.slice(0, 12);
    const ref = head.slice(5); try { return fs.readFileSync(path.join(g, ref), 'utf8').trim().slice(0, 12); } catch { /* packed */ }
    const line = fs.readFileSync(path.join(g, 'packed-refs'), 'utf8').split('\n').find((l) => l.endsWith(' ' + ref)); return line ? line.slice(0, 12) : 'dev';
  } catch { return 'dev'; }
})();
const APP_VERSION = `${GIT_HEAD}-${PUBLIC_HASH}`;
// one snapshot per 1s tick: SSE pushes and requests reuse it instead of building their own
const snapCache = new Map(); // recent -> snapshot
function liveSnapshot(recent = false) {
  let s = snapCache.get(!!recent);
  if (!s) {
    s = buildSnapshot({ recent: !!recent });
    advanceStops(s.employees); for (const e of s.employees) e.stopAfter = stopState(e.id); // 「이번 일 끝나고 멈춤」: armed | stopped | null
    snapCache.set(!!recent, s);
  }
  return s;
}
function snapshot(demo, recent) {
  return { ...(demo ? buildDemoSnapshot(Date.now(), demoInfo, demoDept) : { ...liveSnapshot(recent), decisions: decisionsView() }), version: APP_VERSION };
}
const hashOf = (snap) => crypto.createHash('sha1').update(JSON.stringify({ ...snap, observedAt: 0 })).digest('hex');

// ---------- http helpers ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}
function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('본문이 너무 큼'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(Object.assign(new Error('JSON 형식 오류'), { status: 400 })); } });
    req.on('error', reject);
  });
}
function hostAllowed(req) {
  const h = (req.headers.host || '').toLowerCase();
  const ok = [`127.0.0.1:${PORT}`, `localhost:${PORT}`, '127.0.0.1', 'localhost'];
  if (!ok.includes(h)) return false;
  const o = req.headers.origin;
  if (o && !ok.some((x) => o === `http://${x}`)) return false;
  return true;
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return sendJson(res, 400, { ok: false, error: 'bad path' }); }
  if (rel.includes('\0')) return sendJson(res, 400, { ok: false, error: 'bad path' });
  if (rel.endsWith('/')) rel += 'index.html';
  const root = path.resolve(PUBLIC_DIR);
  let file = path.resolve(root, '.' + path.sep + rel);
  if (file !== root && !file.startsWith(root + path.sep)) return sendJson(res, 403, { ok: false, error: 'forbidden' });
  try {
    let real = fs.realpathSync(file);
    const realRoot = fs.realpathSync(root);
    if (!real.startsWith(realRoot + path.sep)) return sendJson(res, 403, { ok: false, error: 'forbidden' });
    if (fs.statSync(real).isDirectory()) real = path.join(real, 'index.html');
    const data = fs.readFileSync(real);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(real).toLowerCase()] || 'application/octet-stream',
      'Content-Length': data.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    sendJson(res, 404, { ok: false, error: 'not found' });
  }
}

// ---------- SSE ----------
const clients = new Set();
function handleEvents(req, res, q) {
  const demo = q.get('demo') === '1';
  const recent = q.get('recent') === '1';
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\n\n');
  const c = { res, demo, recent, hash: null, hb: setInterval(() => res.write(': hb\n\n'), 15000) };
  clients.add(c);
  const cleanup = () => { clearInterval(c.hb); clients.delete(c); };
  req.on('close', cleanup); res.on('error', cleanup);
  pushTo(c, new Map());
}
function pushTo(c, memo) {
  const k = `${c.demo}|${c.recent}`;
  if (!memo.has(k)) { const s = snapshot(c.demo, c.recent); memo.set(k, { s, h: hashOf(s) }); }
  const { s, h } = memo.get(k);
  if (h === c.hash) return;
  c.hash = h;
  c.res.write(`event: state\ndata: ${JSON.stringify(s)}\n\n`);
}
// Every PermissionRequest employee's screen is read each tick (host-service snapshot, ~2ms) to tell a real permission dialog from
// a request that was refused with nobody asked (lib/screen.js approvalVerdict). One read in flight per employee; a failed read keeps
// the last verdict, which goes stale after 15s (then the event's word, 결재 대기, stands again).
const screenBusy = new Set();
function checkApprovalScreens() {
  return Promise.all(approvalTargets().map(async (t) => {
    if (screenBusy.has(t.id) || !/^[A-Za-z0-9_-]{1,64}$/.test(t.workspaceId)) return;
    screenBusy.add(t.id);
    try { const r = await readTerm(t.workspaceId, t.id); if (r.ok && typeof r.result?.text === 'string') noteApprovalScreen(t.id, t.at, approvalVerdict(r.result.text)); }
    catch { /* keep the last verdict */ } finally { screenBusy.delete(t.id); }
  }));
}
// pollDb's reads are async; wait for them up to 500ms, then push whatever is there (a read that hangs keeps its last value)
let ticking = false;
setInterval(async () => {
  if (ticking) return; ticking = true;
  try {
    await Promise.race([pollDb(), new Promise((r) => setTimeout(r, 500))]);
    await Promise.race([checkApprovalScreens(), new Promise((r) => setTimeout(r, 300))]);
    snapCache.clear();
    if (!clients.size) return;
    const memo = new Map();
    for (const c of clients) { try { pushTo(c, memo); } catch (e) { console.error('sse push failed:', e.message); } }
  } finally { ticking = false; }
}, 1000);
const firstPoll = Promise.race([pollDb(), new Promise((r) => setTimeout(r, 3000))]);

// ---------- API ----------
async function handleReport(res, q) {
  const id = q.get('id') || '';
  if (!REPORT_ID_RE.test(id)) return sendJson(res, 400, { ok: false, error: 'id 형식 오류', hint: HINT });
  if (q.get('demo') === '1' || id.startsWith('demo-')) {
    const r = demoReport(id);
    return sendJson(res, r ? 200 : 404, r || { ok: false, error: '체험 보고서를 찾을 수 없음' });
  }
  try {
    const entry = findReportEntry(id);
    if (!entry) throw new Error('관측된 완료 이벤트가 아님 (24시간 경과 또는 알 수 없는 id)');
    const r = await readReport(entry);
    sendJson(res, 200, { ok: true, markdown: r.markdown, lines: reportLines(r.markdown), source: entry.agentId === 'opencode' ? 'opencode' : 'transcript', at: r.at });
  } catch (e) {
    sendJson(res, 200, { ok: false, error: String(e.message || e), hint: HINT });
  }
}

async function handleEmployee(res, q) {
  const id = q.get('id') || '';
  if (!EMPLOYEE_ID_RE.test(id)) return sendJson(res, 400, { ok: false, error: 'id 형식 오류' });
  const demo = q.get('demo') === '1' || id.startsWith('demo-');
  const snap = snapshot(demo, true);
  const emp = snap.employees.find((e) => e.id === id);
  if (!emp) return sendJson(res, 404, { ok: false, error: '직원을 찾을 수 없음' });
  if (demo) return sendJson(res, 200, { ...emp, recent: demoRecent(id) || [], transcriptPath: null });
  const internal = findEmployeeInternal(id);
  let recent = []; let recentError = null;
  try { recent = await readRecent(internal || {}); } catch (e) { recentError = String(e.message || e); }
  sendJson(res, 200, { ...emp, recent, recentError, transcriptPath: internal?.transcriptPath || null });
}

async function handleProjects(req, res, q) {
  const demo = q.get('demo') === '1';
  const store = demo ? demoInfo : realInfo;
  if (req.method === 'GET') {
    const key = q.get('key') || '';
    if (!key) return sendJson(res, 400, { ok: false, error: 'key 필요' });
    return sendJson(res, 200, { ok: true, key, info: store.get(key) });
  }
  const body = await readBody(req);
  const r = store.put({ key: body.key, intro: body.intro ?? '', goal: body.goal ?? '', baseUpdatedAt: body.baseUpdatedAt });
  sendJson(res, r.status, r.body);
}

async function handleDepartments(req, res, q) {
  const store = q.get('demo') === '1' ? demoDept : realDept;
  if (req.method === 'GET') {
    const key = q.get('key') || '';
    if (!key) return sendJson(res, 400, { ok: false, error: 'key 필요' });
    return sendJson(res, 200, { ok: true, key, info: store.get(key) });
  }
  const body = await readBody(req);
  const r = store.put({ key: body.key, name: body.name ?? '', intro: body.intro ?? '', baseUpdatedAt: body.baseUpdatedAt });
  sendJson(res, r.status, r.body);
}

function handleOpen(res, body) {
  const id = String(body.employeeId || '');
  if (!EMPLOYEE_ID_RE.test(id) || id.startsWith('demo-')) return sendJson(res, 400, { ok: false, error: '체험 모드이거나 id 형식 오류 — 열 수 없음' });
  const ws = findEmployeeInternal(id)?.workspaceId;
  if (!ws || !/^[A-Za-z0-9_-]{1,64}$/.test(ws)) return sendJson(res, 404, { ok: false, error: '워크스페이스를 찾을 수 없음' });
  execFile(SUPERSET_BIN, ['ws', 'open', ws, '--local'], { timeout: 10000 }, (err, out, errOut) => {
    if (err) return sendJson(res, 200, { ok: false, error: clip(errOut || err.message, 300) });
    sendJson(res, 200, { ok: true, workspaceId: ws });
  });
}

// ---------- phase 2: send input / read screen (ids resolved ONLY from the current snapshot) ----------
const MAX_TEXT = 8000;
const SENT_LOG = path.join(DATA_DIR, 'sent.log');
const KEY_MAP = { enter: '\r', esc: '\x1b', up: '\x1b[A', down: '\x1b[B', left: '\x1b[D', right: '\x1b[C', tab: '\t', 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', s: 's', space: ' ', backspace: '\x7f', 'ctrl-c': '\x03' };
// Measured on a throwaway terminal: `terminals send --no-submit` pastes text, so ESC/Tab/arrows never act as keys
// (ESC is stripped). Enter works as an empty submit; digits and Ctrl-C (running foreground process) pass through.
// Esc/arrows/Tab therefore go through the host-service's raw pty write (tRPC terminal.writeInput — the same service the CLI talks to;
// measured on throwaway Claude Code + Codex terminals: a single ESC interrupts the turn, ESC[A recalls history).
// digits and Enter too: a pasted "1" is not a key press for Claude's numbered menu, so it needed an extra Enter
const RAW_KEYS = new Set(['esc', 'up', 'down', 'left', 'right', 'tab', 'enter', '1', '2', '3', '4', '5', '6', '7', '8', '9', 's', 'space', 'backspace']);
// async (the screen check calls this every tick) and remembered for 10s: a restarted host-service gets a new token, and the callers
// fall back to the CLI when the host-service path fails meanwhile
let manifestMemo = { at: 0, v: null };
async function hostManifest() {
  if (Date.now() - manifestMemo.at < 10000) return manifestMemo.v;
  let v = null;
  try {
    const dir = path.join(HOME, '.superset', 'host');
    for (const d of await fs.promises.readdir(dir)) {
      try {
        const m = JSON.parse(await fs.promises.readFile(path.join(dir, d, 'manifest.json'), 'utf8'));
        const u = new URL(m.endpoint);
        if ((u.hostname === '127.0.0.1' || u.hostname === 'localhost') && typeof m.authToken === 'string' && m.authToken) { v = { endpoint: u.origin, token: m.authToken }; break; }
      } catch { /* next host dir */ }
    }
  } catch { /* none */ }
  manifestMemo = { at: Date.now(), v };
  return v;
}
async function rawWrite(workspaceId, terminalId, data) {
  const h = await hostManifest();
  if (!h) return { ok: false, error: 'Superset 호스트 연결 정보를 찾지 못했어요' };
  try {
    const r = await fetch(`${h.endpoint}/trpc/terminal.writeInput`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${h.token}` }, body: JSON.stringify({ json: { terminalId, workspaceId, data } }), signal: AbortSignal.timeout(5000) });
    if (!r.ok) return { ok: false, error: `호스트 응답 ${r.status}` };
    return { ok: true };
  } catch (e) { return { ok: false, error: clip(String(e.message || e), 200) }; }
}

// Text into a terminal (paste, then Enter unless submit=false): host-service terminal.send (~10ms) instead of the CLI (~800ms).
// Same result shape as `superset terminals send --json`; falls back to the CLI if the host-service path fails.
async function sendTerm(workspaceId, terminalId, text, submit = true) {
  const h = await hostManifest();
  if (h) {
    try {
      const r = await fetch(`${h.endpoint}/trpc/terminal.send`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${h.token}` }, body: JSON.stringify({ json: { terminalId, workspaceId, text, submit } }), signal: AbortSignal.timeout(5000) });
      if (r.ok) { const b = await r.json(); const d = b?.result?.data?.json; if (d && d.terminalId) return { ok: true, result: d }; }
    } catch { /* fall back */ }
  }
  return run(['terminals', 'send', '--local', '--workspace', workspaceId, '--terminal', terminalId, '--text', text, ...(submit ? [] : ['--no-submit']), '--json'], 15000);
}
// Screen text: the host-service's terminal.snapshot query answers in ~2ms (the CLI takes ~800ms to start);
// falls back to `superset terminals read` if the host-service path fails. Same shape as the CLI: { ok, result: { text } }.
async function readTerm(workspaceId, terminalId) {
  const h = await hostManifest();
  if (h) {
    try {
      const input = encodeURIComponent(JSON.stringify({ json: { terminalId, workspaceId } }));
      const r = await fetch(`${h.endpoint}/trpc/terminal.snapshot?input=${input}`, { headers: { authorization: `Bearer ${h.token}` }, signal: AbortSignal.timeout(3000) });
      if (r.ok) { const b = await r.json(); const text = b?.result?.data?.json?.text; if (typeof text === 'string') return { ok: true, result: { text } }; }
    } catch { /* fall back */ }
  }
  return run(['terminals', 'read', '--local', '--workspace', workspaceId, '--terminal', terminalId, '--json'], 8000);
}
function run(args, timeout) {
  return new Promise((resolve) => {
    execFile(SUPERSET_BIN, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (err, out, errOut) => {
      if (err) return resolve({ ok: false, error: clip((errOut || err.message || '').trim(), 300) });
      try { resolve({ ok: true, result: JSON.parse(out) }); } catch { resolve({ ok: true, result: { raw: clip(out, 500) } }); }
    });
  });
}
// -> { emp } | { status, error }
// sending: an instruction · key · decision answer · notice — refused once the session is 「멈춤」 (이번 일 끝나고 멈춤)
function resolveTarget(id, demoFlag, sending = false) {
  if (demoFlag || String(id).startsWith('demo-')) return { status: 403, error: '체험 모드에서는 보낼 수 없어요' };
  if (!EMPLOYEE_ID_RE.test(String(id))) return { status: 400, error: 'id 형식 오류' };
  const emp = liveSnapshot(false).employees.find((e) => e.id === id);
  if (!emp) return { status: 404, error: '직원을 찾을 수 없음' };
  if (emp.state === 'offline') return { status: 409, error: '퇴근한 직원에게는 보낼 수 없어요' };
  if (!emp.workspaceId || !/^[A-Za-z0-9_-]{1,64}$/.test(emp.workspaceId)) return { status: 404, error: '워크스페이스를 찾을 수 없음' };
  if (sending && isStopped(emp.id)) return { status: 409, error: STOPPED_ERROR, stopped: true };
  return { emp };
}
function logSent(emp, len, ok, action = 'send') {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(SENT_LOG, `${new Date().toISOString()}\t${emp.id}\t${clip(emp.title, 80).replace(/[\t\r\n]+/g, ' ')}\t${len}\t${ok ? 'ok' : 'fail'}\taction=${action}\n`);
  } catch (e) { console.error('sent.log failed:', e.message); }
}
// Text left on Claude's input line (typed in the terminal, never submitted) would be glued to ours and submitted together.
// The screen text cannot tell it from Claude's grey suggestion text, so when anything is there we clear the line (Ctrl+U)
// and report what was there, so the user can still see it.
async function clearInputLine(emp) {
  if (emp.model !== 'claude' || emp.state === 'approval') return null; // a permission dialog has no input line to clear
  const s = await readScreen(emp);
  if (!s || s.promptIdx < 0 || !s.rest) return null;
  const w = await rawWrite(emp.workspaceId, emp.id, '\x15');
  if (!w.ok) return null;
  await new Promise((r) => setTimeout(r, 150));
  return s.rest;
}
async function deliver(res, emp, text, submit) {
  const cleared = submit ? await clearInputLine(emp) : null;
  const r = await sendTerm(emp.workspaceId, emp.id, text, submit);
  logSent(emp, text.length, r.ok);
  sendJson(res, 200, cleared ? { ...r, clearedLine: clip(cleared, 200) } : r);
}
async function handleSend(req, res, q) {
  const body = await readBody(req, 64 * 1024);
  const t = resolveTarget(String(body.employeeId || ''), q.get('demo') === '1' || body.demo === true, true);
  if (!t.emp) return sendJson(res, t.status, { ok: false, error: t.error });
  if (typeof body.text !== 'string' || !body.text.length) return sendJson(res, 400, { ok: false, error: '보낼 내용이 비어 있어요' });
  if (body.text.length > MAX_TEXT) return sendJson(res, 400, { ok: false, error: `내용이 너무 길어요 (최대 ${MAX_TEXT}자)` });
  if (body.clearFirst === true) return await clearAndSend(res, t.emp, body.text);
  await deliver(res, t.emp, body.text, body.submit !== false);
}
// 「결정 대기」 card answer -> the NER decision session's terminal as one line `[<카테고리> <id>] <답>`.
// The target comes from the cards json (server side) and must be a live session in the current snapshot.
async function handleDecisionSend(req, res) {
  const body = await readBody(req, 64 * 1024);
  const id = String(body.id || ''); if (!CARD_ID_RE.test(id)) return sendJson(res, 400, { ok: false, error: 'id 형식 오류' });
  const { card, replyTerminal } = findCard(id); if (!card) return sendJson(res, 404, { ok: false, error: '카드를 찾을 수 없어요' });
  const al = answerLine(card, body.text);
  if (!al) return sendJson(res, 400, { ok: false, error: '보낼 답이 비어 있어요' });
  const { answer, line: text } = al;
  if (text.length > MAX_TEXT) return sendJson(res, 400, { ok: false, error: `답이 너무 길어요 (최대 ${MAX_TEXT}자)` });
  const t = resolveTarget(replyTerminal, false, true);
  if (!t.emp) return sendJson(res, 200, { ok: false, error: t.stopped ? STOPPED_ERROR : card.ownTerm
    ? '이 카드를 올린 세션을 찾지 못해 보내지 않았어요 (세션이 닫혔으면 「대화에서 정함(닫기)」로 치우거나, 새 세션이 카드를 다시 올려야 해요)'
    : '결정목록 세션을 찾지 못해 보내지 않았어요 (세션이 바뀌었으면 결정목록이 카드 파일을 고칠 때까지 기다려 주세요)' });
  const cleared = await clearInputLine(t.emp);
  const r = await sendTerm(t.emp.workspaceId, t.emp.id, text, true);
  logSent(t.emp, text.length, r.ok, 'decision');
  if (r.ok) await markSent(card.id, answer);
  sendJson(res, 200, cleared ? { ...r, clearedLine: clip(cleared, 200) } : r);
}
// The user's own move on a card ({id, action: hold|unhold|close|reopen, reason}): the card file is changed here. 보류 also tells
// the session that posted the card, in one line, so it stops waiting; the card is set aside even when that session is gone.
// 닫기 · 다시 열기 · 다시 꺼내기 send nothing.
async function handleDecisionMove(req, res) {
  const body = await readBody(req);
  const id = String(body.id || ''); if (!CARD_ID_RE.test(id)) return sendJson(res, 400, { ok: false, error: 'id 형식 오류' });
  const action = String(body.action || ''); const reason = oneLine(body.reason);
  const r = await moveCard(id, action, reason); if (r.error) return sendJson(res, 200, { ok: false, error: r.error });
  let notified = null;
  if (action === 'hold') {
    const t = resolveTarget(r.card.term, false, true); const text = holdLine(r.card, reason);
    if (t.emp) { await clearInputLine(t.emp); const s = await sendTerm(t.emp.workspaceId, t.emp.id, text, true); logSent(t.emp, text.length, s.ok, 'decision-hold'); notified = s.ok; } else notified = false;
  }
  sendJson(res, 200, { ok: true, status: r.card.status, notified });
}
async function handleDecisionSeen(req, res) {
  const body = await readBody(req);
  const id = String(body.id || ''); if (!CARD_ID_RE.test(id) || !findCard(id).card) return sendJson(res, 404, { ok: false, error: '카드를 찾을 수 없어요' });
  await markSeen(id); sendJson(res, 200, { ok: true });
}
async function handleDecisionOpen(req, res) {
  const body = await readBody(req);
  const id = String(body.id || ''); if (!CARD_ID_RE.test(id)) return sendJson(res, 400, { ok: false, error: 'id 형식 오류' });
  const { card } = findCard(id); if (!card) return sendJson(res, 404, { ok: false, error: '카드를 찾을 수 없어요' });
  const snap = liveSnapshot(false);
  const r = await reviewPath(card, [...snap.floors.map((f) => f.path), ...snap.employees.map((e) => e.worktreePath)]); if (r.error) return sendJson(res, 200, { ok: false, error: r.error });
  execFile('open', r.how === 'ego' ? ['-a', 'ego lite', r.path] : [r.path], { timeout: 10000 }, (err, out, errOut) => sendJson(res, 200, err ? { ok: false, error: clip(errOut || err.message, 300) } : { ok: true, how: r.how }));
}
// /clear -> wait until the agent prompt is idle and empty again (poll 500ms, max 10s) -> send the text. Never sends the text if the clear is unconfirmed.
const CLEAR_WAIT_MS = 10000, CLEAR_POLL_MS = 500;
const termArgs = (emp) => ['--local', '--workspace', emp.workspaceId, '--terminal', emp.id];
const readScreen = async (emp) => { const r = await readTerm(emp.workspaceId, emp.id); return r.ok ? analyzeScreen(r.result?.text, emp.model) : null; };
async function clearAndSend(res, emp, text) {
  const steps = [];
  const fail = (error) => { logSent(emp, text.length, false, 'clear+send'); sendJson(res, 200, { ok: false, error, steps }); };
  const before = await readScreen(emp);
  if (!before) { steps.push({ step: 'read-before', ok: false }); return fail('화면을 읽지 못해 /clear 를 보내지 않았어요'); }
  const c = await sendTerm(emp.workspaceId, emp.id, '/clear');
  steps.push({ step: 'clear', ok: c.ok, ...(c.ok ? {} : { error: c.error }) });
  if (!c.ok) return fail(`/clear 를 보내지 못했어요: ${c.error}`);
  const t0 = Date.now(); let polls = 0, done = false;
  while (Date.now() - t0 < CLEAR_WAIT_MS) {
    await new Promise((r) => setTimeout(r, CLEAR_POLL_MS));
    polls++; const now = await readScreen(emp);
    if (now && clearDone(before, now)) { done = true; break; }
  }
  steps.push({ step: 'wait-idle', ok: done, ms: Date.now() - t0, polls });
  if (!done) return fail('/clear 완료를 확인하지 못해 지시는 보내지 않았어요');
  const s = await sendTerm(emp.workspaceId, emp.id, text);
  steps.push({ step: 'send', ok: s.ok, ...(s.ok ? {} : { error: s.error }) });
  logSent(emp, text.length, s.ok, 'clear+send');
  sendJson(res, 200, s.ok ? { ok: true, steps } : { ok: false, error: s.error, steps });
}
// Closes the terminal (dispose). Target comes only from the snapshot; demo/offline are refused by resolveTarget.
async function handleClose(req, res, q) {
  const body = await readBody(req, 4 * 1024);
  const t = resolveTarget(String(body.employeeId || ''), q.get('demo') === '1' || body.demo === true);
  if (!t.emp) return sendJson(res, t.status, { ok: false, error: t.error });
  const r = await run(['terminals', 'close', ...termArgs(t.emp), '--json'], 15000);
  logSent(t.emp, 0, r.ok, 'close');
  sendJson(res, 200, r);
}
// Creates a new agent session in an existing, non-archived workspace. The prompt text is never logged.
async function handleCreate(req, res, q) {
  const body = await readBody(req, 64 * 1024);
  if (q.get('demo') === '1' || body.demo === true) return sendJson(res, 403, { ok: false, error: '체험 모드에서는 만들 수 없어요' });
  const ws = String(body.workspaceId ?? '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(ws) || !workspaceExists(ws)) return sendJson(res, 400, { ok: false, error: '워크스페이스를 찾을 수 없어요 (없거나 보관됨)' });
  const agent = body.agent;
  if (!Object.hasOwn(AGENT_OPTIONS, agent)) return sendJson(res, 400, { ok: false, error: `에이전트는 ${Object.values(AGENT_OPTIONS).map((option) => option.label).join(', ')} 중 하나예요` });
  const model = String(body.model || ''); const effort = String(body.effort || '');
  if (!AGENT_OPTIONS[agent].models.some(([id]) => id === model)) return sendJson(res, 400, { ok: false, error: '고를 수 없는 모델이에요' });
  if (effort && !effortsFor(agent, model).includes(effort)) return sendJson(res, 400, { ok: false, error: '이 모델에서는 고를 수 없는 effort 예요' });
  const prompt = body.prompt;
  if (typeof prompt !== 'string' || !prompt.trim().length) return sendJson(res, 400, { ok: false, error: '지시문을 적어야 시작돼요' });
  if (prompt.length > MAX_TEXT) return sendJson(res, 400, { ok: false, error: `지시문이 너무 길어요 (최대 ${MAX_TEXT}자)` });
  const r = await run(['agents', 'create', '--local', '--workspace', ws, '--agent', agent, ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : []), '--prompt', prompt, '--json'], 30000);
  const terminalId = r.ok ? (r.result?.sessionId || r.result?.terminalId || null) : null;
  const ok = r.ok && !!terminalId;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(SENT_LOG, `${new Date().toISOString()}\t${terminalId || '-'}\t-\t${prompt.length}\t${ok ? 'ok' : 'fail'}\taction=create\tworkspace=${ws}\tagent=${agent}\tmodel=${model || '-'}\teffort=${effort || '-'}\n`);
  } catch (e) { console.error('sent.log failed:', e.message); }
  if (!r.ok) return sendJson(res, 200, { ok: false, error: r.error });
  if (!terminalId) return sendJson(res, 200, { ok: false, error: '만들었지만 세션 id 를 받지 못했어요' });
  sendJson(res, 200, { ok: true, terminalId });
}
async function handleKey(req, res, q) {
  const body = await readBody(req, 4 * 1024);
  const key = String(body.key ?? '');
  const ctrl = /^ctrl-([a-z])$/.exec(key); // menus advertise Ctrl+A, Ctrl+B, Ctrl+R ... in their footer
  if (!Object.hasOwn(KEY_MAP, key) && !ctrl) return sendJson(res, 400, { ok: false, error: '지원하지 않는 키' });
  const t = resolveTarget(String(body.employeeId || ''), q.get('demo') === '1' || body.demo === true, true);
  if (!t.emp) return sendJson(res, t.status, { ok: false, error: t.error });
  if (ctrl) { const r = await rawWrite(t.emp.workspaceId, t.emp.id, String.fromCharCode(ctrl[1].charCodeAt(0) - 96)); logSent(t.emp, 0, r.ok, 'key-' + key); return sendJson(res, 200, r); }
  if (RAW_KEYS.has(key)) { const r = await rawWrite(t.emp.workspaceId, t.emp.id, KEY_MAP[key]); logSent(t.emp, 0, r.ok, 'key-' + key); return sendJson(res, 200, r); }
  await deliver(res, t.emp, KEY_MAP[key], false);
}
// Typing into an open menu's filter/search ("Type to filter"): raw printable characters only — no control keys, no Enter.
async function handleType(req, res, q) {
  const body = await readBody(req, 4 * 1024);
  const text = String(body.text ?? '');
  if (!text || text.length > 200 || /[\x00-\x1f\x7f]/.test(text)) return sendJson(res, 400, { ok: false, error: '글자만 200자까지 보낼 수 있어요' });
  const t = resolveTarget(String(body.employeeId || ''), q.get('demo') === '1' || body.demo === true, true);
  if (!t.emp) return sendJson(res, t.status, { ok: false, error: t.error });
  const r = await rawWrite(t.emp.workspaceId, t.emp.id, text); logSent(t.emp, text.length, r.ok, 'type'); sendJson(res, 200, r);
}
// 「이번 일 끝나고 멈춤」 switch ({employeeId, on}): only the app's own mark changes — nothing is sent to the session
async function handleStopAfter(req, res, q) {
  const body = await readBody(req, 4 * 1024);
  const t = resolveTarget(String(body.employeeId || ''), q.get('demo') === '1' || body.demo === true);
  if (!t.emp) return sendJson(res, t.status, { ok: false, error: t.error });
  const v = setStopAfter(t.emp, body.on === true); snapCache.clear();
  logSent(t.emp, 0, true, body.on === true ? 'stop-after-on' : 'stop-after-off');
  sendJson(res, 200, { ok: true, stopAfter: v });
}
// Interrupt = a single ESC on the pty (Claude Code and Codex both treat it as "stop the current turn"). Target comes from the snapshot only.
async function handleInterrupt(req, res, q) {
  const body = await readBody(req, 4 * 1024);
  const t = resolveTarget(String(body.employeeId || ''), q.get('demo') === '1' || body.demo === true);
  if (!t.emp) return sendJson(res, t.status, { ok: false, error: t.error });
  if (t.emp.state !== 'working' && t.emp.state !== 'approval') return sendJson(res, 409, { ok: false, error: '지금 작업 중이 아니에요' });
  const r = await rawWrite(t.emp.workspaceId, t.emp.id, '\x1b');
  logSent(t.emp, 0, r.ok, 'interrupt');
  if (r.ok) noteInterrupt(t.emp.id, Date.now());
  sendJson(res, 200, r);
}
async function handleChat(res, q) {
  const id = q.get('id') || '';
  if (!EMPLOYEE_ID_RE.test(id)) return sendJson(res, 400, { ok: false, error: 'id 형식 오류' });
  if (q.get('demo') === '1' || id.startsWith('demo-')) {
    const m = (demoRecent(id) || []).filter((r) => r.kind !== 'tool').map((r) => ({ role: r.kind, at: r.at, text: r.text }));
    return sendJson(res, 200, { ok: true, messages: m, at: Date.now() });
  }
  const emp = findEmployeeInternal(id);
  if (!emp) return sendJson(res, 404, { ok: false, error: '직원을 찾을 수 없음' });
  try {
    const r = await readChat(emp);
    const messages = emp.agentId === 'opencode' ? r.messages.map((m) => {
      if (m.role !== 'user') return m;
      const displayText = describeUploadPaths(m.text);
      return displayText === m.text ? m : { ...m, displayText };
    }) : r.messages;
    sendJson(res, 200, { ok: true, messages, truncated: r.truncated, at: Date.now() });
  } catch (e) { sendJson(res, 200, { ok: false, error: String(e.message || e) }); }
}
// Opens this app (port 4777, the launchd one) in a new browser tab of a Superset workspace. Workspace id must exist in host.db.
const PANE_URL = 'http://127.0.0.1:4777/';
async function handleOpenPane(res, body) {
  const ws = String(body.workspaceId || '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(ws) || !workspaceExists(ws)) return sendJson(res, 404, { ok: false, error: '워크스페이스를 찾을 수 없음' });
  const r = await run(['browser', 'open', '--workspace', ws, '--url', PANE_URL, '--target', 'new-tab', '--json'], 15000);
  sendJson(res, 200, r);
}
// statusline / footer context readings: Claude statusline `ctx [███░░] 31%`, Codex footer `Context 34% used` or `NN% context left`
function screenContext(lines) {
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 12); i--) {
    const l = lines[i]; let m;
    if ((m = /Context\s+(\d{1,3})%\s+used/i.exec(l))) return { pct: Math.min(100, Number(m[1])), source: 'screen', estimated: false };
    if ((m = /(\d{1,3})%\s+context\s+left/i.exec(l))) return { pct: Math.max(0, 100 - Number(m[1])), source: 'screen', estimated: false };
    if ((m = /\bctx\b[^%\n]{0,40}?(\d{1,3})\s*%/i.exec(l))) return { pct: Math.min(100, Number(m[1])), source: 'screen', estimated: false };
  }
  return null;
}
async function handleScreen(res, q) {
  const id = q.get('id') || '';
  const t = resolveTarget(id, q.get('demo') === '1');
  if (!t.emp) return sendJson(res, t.status, { ok: false, error: t.error });
  const r = await readTerm(t.emp.workspaceId, t.emp.id);
  if (!r.ok) return sendJson(res, 200, r);
  const lines = String(r.result?.text ?? '').split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.length);
  const footer = t.emp.agentId === 'opencode' ? openCodeFooter(lines) : null;
  const context = footer ? { pct: footer.pct, source: 'screen', estimated: false } : screenContext(lines);
  sendJson(res, 200, { ok: true, lines: lines.slice(-60), at: Date.now(), context, ...(footer?.model ? { model: footer.model } : {}) });
}

// A file dropped/picked in the composer: the browser never reveals its original path, so we keep a copy in
// data/uploads/ and hand back that absolute path for the composer to insert. Only same-origin pages may upload.
const UPLOAD_MAX = 50 * 1024 * 1024, UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const uploadPrefix = `${UPLOAD_DIR}${path.sep}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const uploadStamp = '\\d{8}-\\d{6}-';
const uploadPathInText = new RegExp(`"${uploadPrefix}${uploadStamp}([^"/\\n]+)"|${uploadPrefix}${uploadStamp}([^\\s"/]+)`, 'g');
function describeUploadPaths(text) {
  return text.replace(uploadPathInText, (_, quoted, bare) => `📎 ${quoted || bare} (파일 경로)`);
}
// uploads are only there to hand a path to a session: files older than 7 days are removed (at start, then every 6h)
const UPLOAD_KEEP_MS = 7 * 24 * 3600 * 1000;
function pruneUploads() {
  let names = []; try { names = fs.readdirSync(UPLOAD_DIR); } catch { return; }
  for (const n of names) {
    const f = path.join(UPLOAD_DIR, n);
    try { const st = fs.lstatSync(f); if (st.isFile() && Date.now() - st.mtimeMs > UPLOAD_KEEP_MS) fs.unlinkSync(f); } catch { /* skip */ }
  }
}
pruneUploads(); setInterval(pruneUploads, 6 * 3600 * 1000).unref();
async function handleUpload(req, res, q) {
  const o = req.headers.origin;
  if (o && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o)) return sendJson(res, 403, { ok: false, error: 'forbidden origin' });
  const base = path.basename(String(q.get('name') || '')).replace(/[\x00-\x1f\/\\:*?"<>|]/g, '_').slice(-120).trim() || 'file';
  const chunks = []; let size = 0;
  await new Promise((resolve, reject) => {
    req.on('data', (c) => { size += c.length; if (size > UPLOAD_MAX) { reject(Object.assign(new Error('파일이 너무 커요 (최대 50MB)'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', resolve); req.on('error', reject);
  });
  const d = new Date(), pad = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const dest = path.join(UPLOAD_DIR, `${stamp}-${base}`);
  fs.writeFileSync(dest, Buffer.concat(chunks), { flag: 'wx' });
  sendJson(res, 200, { ok: true, path: dest, size });
}

// Plan usage (read-only, no API call). Claude: the 5h / wk numbers its status line prints on a live terminal, plus
// today's share from the status line's own daily-budget.json. Codex: the last rate_limits event in the newest rollout file.
const USAGE_TTL = 60000; let usageCache = null;
function readTailText(file, max = 512 * 1024) {
  const st = fs.statSync(file); const len = Math.min(st.size, max); const fd = fs.openSync(file, 'r');
  try { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, st.size - len); return b.toString('utf8'); } finally { fs.closeSync(fd); }
}
function newestCodexRollout() {
  const root = path.join(HOME, '.codex', 'sessions'); let best = null;
  const walk = (d, depth) => {
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (e.isFile() && /^rollout-.*\.jsonl$/.test(e.name)) { const m = fs.statSync(p).mtimeMs; if (!best || m > best.m) best = { p, m }; }
    }
  };
  walk(root, 0); return best;
}
function codexUsage() {
  const f = newestCodexRollout(); if (!f) return null;
  const lines = readTailText(f.p).split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"rate_limits"')) continue;
    let o; try { o = JSON.parse(lines[i]); } catch { continue; }
    const rl = o.payload?.rate_limits || o.payload?.info?.rate_limits; if (!rl) continue;
    const w = (x) => (x && typeof x.used_percent === 'number' ? { pct: Math.round(x.used_percent), resetsAt: x.resets_at ? x.resets_at * 1000 : null } : null);
    return { fiveHour: w(rl.primary), week: w(rl.secondary), at: Date.parse(o.timestamp) || f.m, source: 'Codex 세션 기록' };
  }
  return null;
}
// the status line's own daily-budget.json: today's share and the 7-day % it last saw (newest of the config dirs)
function claudeBudget() {
  // every Claude config dir: $CLAUDE_CONFIG_DIR plus ~/.claude* (launchd does not pass the shell's env)
  let home = []; try { home = fs.readdirSync(HOME).filter((n) => n.startsWith('.claude')).map((n) => path.join(HOME, n)); } catch { /* none */ }
  const dirs = [...new Set([process.env.CLAUDE_CONFIG_DIR, ...home].filter(Boolean))];
  const day = new Date(); const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  let best = null;
  for (const d of dirs) {
    try { const st = JSON.parse(fs.readFileSync(path.join(d, 'hooks', 'state', 'daily-budget.json'), 'utf8')); const t = st.days?.[key]; if (t && (!best || t.ts > best.t.ts)) best = { t, resetsAt: st.resets_at }; } catch { /* none */ }
  }
  if (!best || best.t.last == null) return { today: null, week: null };
  return { today: best.t.baseline != null ? Math.round(best.t.last - best.t.baseline) : null, week: { pct: Math.round(best.t.last), resetsAt: best.resetsAt ? best.resetsAt * 1000 : null } };
}
async function claudeUsage() {
  const b = claudeBudget();
  const emps = (liveSnapshot(false).employees || []).filter((e) => e.model === 'claude' && e.state !== 'offline').sort((a, c) => c.lastEventAt - a.lastEventAt).slice(0, 5);
  let fiveHour = null, week = null;
  for (const e of emps) { // a narrow terminal cuts the status line, so look at a few until both numbers are found
    const r = await readTerm(e.workspaceId, e.id);
    const t = String(r.ok ? r.result?.text ?? '' : '');
    const g = (k) => { const m = new RegExp(`${k}\\s*⟮[^⟯]*⟯\\s*(\\d{1,3})%\\s*([0-9dhm]+)?`).exec(t); return m ? { pct: Number(m[1]), resetsIn: m[2] || null } : null; };
    fiveHour = fiveHour || g('5h'); week = week || g('wk');
    if (fiveHour && week) break;
  }
  return { fiveHour, week: week || b.week, today: b.today, at: Date.now(), source: fiveHour ? 'Claude 상태줄 화면' + (week ? '' : ' + daily-budget.json') : '화면에서 찾지 못함' };
}
// Antigravity (agy): the same call Paradev makes — sign-in token from the macOS keychain (written by `agy`), quota from Google.
// Read-only. The token lasts about an hour; running `agy` refreshes it.
const AGY_BUCKETS = { 'gemini-5h': ['Gemini', '5시간'], 'gemini-weekly': ['Gemini', '주간'], '3p-5h': ['Claude·GPT', '5시간'], '3p-weekly': ['Claude·GPT', '주간'] };
async function agyUsage() {
  let auth;
  try {
    const raw = (await new Promise((resolve, reject) => execFile('security', ['find-generic-password', '-s', 'gemini', '-a', 'antigravity', '-w'], { timeout: 5000 }, (err, out) => (err ? reject(err) : resolve(String(out)))))).trim();
    auth = JSON.parse(raw.startsWith('go-keyring-base64:') ? Buffer.from(raw.slice(18), 'base64').toString('utf8') : raw);
  } catch { return null; } // not signed in on this Mac
  const tok = auth?.token?.access_token; if (!tok) return null;
  if (Date.parse(auth.token.expiry) <= Date.now()) return { windows: [], status: 'expired', at: Date.now() };
  for (const base of ['https://daily-cloudcode-pa.googleapis.com', 'https://cloudcode-pa.googleapis.com']) {
    try {
      const r = await fetch(`${base}/v1internal:retrieveUserQuotaSummary`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', 'User-Agent': 'antigravity' }, body: '{}', signal: AbortSignal.timeout(10000) });
      if (r.status === 401 || r.status === 403) return { windows: [], status: 'expired', at: Date.now() };
      if (!r.ok) continue;
      const j = await r.json(); const windows = [];
      for (const g of j.groups || []) for (const b of g.buckets || []) {
        const k = AGY_BUCKETS[b.bucketId]; if (!k || typeof b.remainingFraction !== 'number') continue;
        windows.push({ id: b.bucketId, group: k[0], label: k[1], pct: Math.round((1 - Math.max(0, Math.min(1, b.remainingFraction))) * 100), resetsAt: Date.parse(b.resetTime) || null });
      }
      windows.sort((a, b) => Object.keys(AGY_BUCKETS).indexOf(a.id) - Object.keys(AGY_BUCKETS).indexOf(b.id));
      return { windows, status: 'ok', at: Date.now() };
    } catch { /* try the next base */ }
  }
  return { windows: [], status: 'error', at: Date.now() };
}
async function handleUsage(res) {
  if (!usageCache || Date.now() - usageCache.at > USAGE_TTL) {
    let codex = null; try { codex = codexUsage(); } catch { codex = null; }
    let agy = null; try { agy = await agyUsage(); } catch { agy = null; }
    usageCache = { at: Date.now(), claude: await claudeUsage(), codex, agy };
  }
  sendJson(res, 200, { ok: true, ...usageCache });
}

// Plain shell terminals opened from the app (부서 「+」 → 터미널). Only terminals this app created are reachable here
// (ids kept in data/shells.json); agents stay on the employee routes. Text/keys go to that terminal only.
const SHELLS_FILE = path.join(DATA_DIR, 'shells.json');
const loadShells = () => { try { const a = JSON.parse(fs.readFileSync(SHELLS_FILE, 'utf8')); return Array.isArray(a) ? a : []; } catch { return []; } };
const saveShells = (a) => { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(SHELLS_FILE, JSON.stringify(a)); };
const shellArgs = (sh) => ['--local', '--workspace', sh.workspaceId, '--terminal', sh.id];
const findShell = (id) => loadShells().find((x) => x.id === id) || null;
function logShell(sh, len, ok, action) { logSent({ id: sh.id, title: `터미널 · ${sh.wsName || sh.workspaceId}` }, len, ok, action); }
async function handleShells(req, res, p) {
  if (req.method === 'GET' && p === '/api/shells') { // drop the ones Superset no longer has
    const list = loadShells(); const alive = [];
    for (const ws of [...new Set(list.map((x) => x.workspaceId))]) {
      const r = await run(['terminals', 'list', '--local', '--workspace', ws, '--json'], 8000);
      if (!r.ok) { alive.push(...list.filter((x) => x.workspaceId === ws)); continue; } // unknown: keep
      const live = new Set((r.result?.sessions || []).filter((t) => !t.exited).map((t) => t.terminalId));
      alive.push(...list.filter((x) => x.workspaceId === ws && live.has(x.id)));
    }
    if (alive.length !== list.length) saveShells(alive);
    return sendJson(res, 200, { ok: true, shells: alive });
  }
  const body = req.method === 'POST' ? await readBody(req, 64 * 1024) : {};
  if (p === '/api/shells/create') {
    const ws = String(body.workspaceId ?? '');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(ws) || !workspaceExists(ws)) return sendJson(res, 400, { ok: false, error: '워크스페이스를 찾을 수 없어요 (없거나 보관됨)' });
    const r = await run(['terminals', 'create', '--local', '--workspace', ws, '--json'], 20000);
    const id = r.ok ? r.result?.terminalId : null;
    const sh = { id, workspaceId: ws, wsName: clip(String(body.wsName || ''), 60), createdAt: Date.now() };
    logShell(sh, 0, !!id, 'shell-create');
    if (!id) return sendJson(res, 200, { ok: false, error: r.error || '터미널을 만들지 못했어요' });
    saveShells([...loadShells(), sh]);
    return sendJson(res, 200, { ok: true, shell: sh });
  }
  const sh = findShell(String(req.method === 'GET' ? new URL(req.url, 'http://x').searchParams.get('id') : body.id || ''));
  if (!sh) return sendJson(res, 404, { ok: false, error: '이 앱에서 연 터미널이 아니거나 이미 닫혔어요' });
  if (req.method === 'GET' && p === '/api/shells/screen') {
    const r = await readTerm(sh.workspaceId, sh.id);
    if (!r.ok) return sendJson(res, 200, r);
    const lines = String(r.result?.text ?? '').split('\n').map((l) => l.replace(/\s+$/, ''));
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    return sendJson(res, 200, { ok: true, lines: lines.slice(-200), at: Date.now() });
  }
  if (p === '/api/shells/send') {
    if (typeof body.text !== 'string' || !body.text.length || body.text.length > MAX_TEXT) return sendJson(res, 400, { ok: false, error: '보낼 명령이 없거나 너무 길어요' });
    const r = await sendTerm(sh.workspaceId, sh.id, body.text);
    logShell(sh, body.text.length, r.ok, 'shell-send'); return sendJson(res, 200, r);
  }
  if (p === '/api/shells/key') {
    const key = String(body.key ?? '');
    const map = { ...KEY_MAP, 'ctrl-d': '\x04', 'ctrl-l': '\x0c' };
    if (!Object.hasOwn(map, key)) return sendJson(res, 400, { ok: false, error: '지원하지 않는 키' });
    const r = await rawWrite(sh.workspaceId, sh.id, map[key]); logShell(sh, 0, r.ok, 'shell-key-' + key); return sendJson(res, 200, r);
  }
  if (p === '/api/shells/close') {
    const r = await run(['terminals', 'close', ...shellArgs(sh), '--json'], 15000);
    if (r.ok) saveShells(loadShells().filter((x) => x.id !== sh.id));
    logShell(sh, 0, r.ok, 'shell-close'); return sendJson(res, 200, r);
  }
  return sendJson(res, 404, { ok: false, error: 'unknown endpoint' });
}

// 새 부서 = a new Superset workspace. On a project floor: `ws create --project <id> --branch <b>` (git worktree by default,
// or the project's own checkout with checkout=local). On 개인 작업: a project-less session folder. Project id comes from the snapshot only.
async function handleWsCreate(req, res) {
  const body = await readBody(req, 8 * 1024);
  const name = String(body.name ?? '').trim();
  if (!name || name.length > 60 || /[\x00-\x1f]/.test(name)) return sendJson(res, 400, { ok: false, error: '부서 이름을 1~60자로 적어 주세요' });
  const args = ['ws', 'create', '--local', '--name', name];
  if (body.floorKey === 'personal') args.push('--session');
  else {
    const fl = (liveSnapshot(false).floors || []).find((f) => f.key === body.floorKey && f.kind === 'project');
    if (!fl) return sendJson(res, 400, { ok: false, error: '층(프로젝트)을 찾을 수 없어요' });
    const branch = String(body.branch ?? '').trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,99}$/.test(branch) || branch.includes('..')) return sendJson(res, 400, { ok: false, error: '브랜치 이름은 영문·숫자·. _ - / 만 쓸 수 있어요' });
    args.push('--project', fl.key, '--branch', branch);
    if (body.checkout === 'local') args.push('--checkout', 'local');
  }
  const r = await run([...args, '--json'], 60000);
  const ws = r.ok ? r.result?.workspace : null;
  logSent({ id: ws?.id || '-', title: `새 부서 · ${name}` }, 0, !!ws, 'ws-create');
  if (!ws) return sendJson(res, 200, { ok: false, error: r.error || '워크스페이스를 만들지 못했어요' });
  sendJson(res, 200, { ok: true, workspace: { id: ws.id, name: ws.name, branch: ws.branch, type: ws.type } });
}

// Slash suggestions beyond the built-ins: the user's and the project's skills/commands, enabled plugins' skills (Claude),
// custom prompts (Codex). Names + one-line descriptions only, read from the first 3KB of each file. Cached 60s.
const slashCache = new Map();
function claudeConfigDirs() {
  let home = []; try { home = fs.readdirSync(HOME).filter((n) => n.startsWith('.claude')).map((n) => path.join(HOME, n)); } catch { /* none */ }
  return [...new Set([process.env.CLAUDE_CONFIG_DIR, ...home].filter(Boolean))].filter((d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });
}
function describeMd(file) {
  try {
    const fd = fs.openSync(file, 'r'); const b = Buffer.alloc(3072); const n = fs.readSync(fd, b, 0, 3072, 0); fs.closeSync(fd);
    const t = b.toString('utf8', 0, n); const m = /^description:[ \t]*(.*)$/m.exec(t); if (!m) return '';
    let v = m[1].trim();
    if (/^[|>][-+]?$/.test(v)) { // YAML block scalar: the indented lines below it
      const rest = t.slice(m.index + m[0].length + 1).split('\n'); const body = [];
      for (const l of rest) { if (l.trim() && !/^\s/.test(l)) break; body.push(l.trim()); }
      v = body.join(' ').trim();
    }
    return clip(v.replace(/^["']|["']$/g, ''), 90);
  } catch { return ''; }
}
function listDirs(d) { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !/^[._]/.test(e.name)).map((e) => e.name); } catch { return []; } }
function listMd(d) { try { return fs.readdirSync(d).filter((n) => n.endsWith('.md') && !n.startsWith('.')); } catch { return []; } }
function slashFor(emp) {
  const key = `${emp.model}|${emp.worktreePath || ''}`; const hit = slashCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.list;
  const out = new Map(); const add = (name, desc, src) => { if (!out.has(name)) out.set(name, [name, desc || src, src]); };
  if (emp.model === 'codex') {
    const pd = path.join(HOME, '.codex', 'prompts'); for (const f of listMd(pd)) add(`/prompts:${f.slice(0, -3)}`, describeMd(path.join(pd, f)), 'Codex 프롬프트');
  } else {
    const roots = [...claudeConfigDirs().map((d) => [d, '내 스킬']), ...(emp.worktreePath ? [[path.join(emp.worktreePath, '.claude'), '프로젝트']] : [])];
    for (const [r, src] of roots) {
      for (const n of listDirs(path.join(r, 'skills'))) { const f = path.join(r, 'skills', n, 'SKILL.md'); if (fs.existsSync(f)) add(`/${n}`, describeMd(f), src); }
      for (const f of listMd(path.join(r, 'commands'))) add(`/${f.slice(0, -3)}`, describeMd(path.join(r, 'commands', f)), src);
    }
    for (const d of claudeConfigDirs()) { // enabled plugins: /plugin:skill
      let inst = {}, enabled = {};
      try { inst = JSON.parse(fs.readFileSync(path.join(d, 'plugins', 'installed_plugins.json'), 'utf8')); inst = inst.plugins || inst; } catch { continue; }
      try { enabled = JSON.parse(fs.readFileSync(path.join(d, 'settings.json'), 'utf8')).enabledPlugins || {}; } catch { /* none */ }
      for (const [id, v] of Object.entries(inst)) {
        if (enabled[id] !== true) continue; const ip = (Array.isArray(v) ? v[0] : v)?.installPath; if (!ip) continue; const pn = id.split('@')[0];
        for (const n of listDirs(path.join(ip, 'skills'))) { const f = path.join(ip, 'skills', n, 'SKILL.md'); if (fs.existsSync(f)) add(`/${pn}:${n}`, describeMd(f), pn); }
        for (const f of listMd(path.join(ip, 'commands'))) add(`/${pn}:${f.slice(0, -3)}`, describeMd(path.join(ip, 'commands', f)), pn);
      }
    }
  }
  const list = [...out.values()].sort((a, b) => a[0].localeCompare(b[0]));
  slashCache.set(key, { at: Date.now(), list }); return list;
}

// 부서 지우기 = `superset ws delete`. First a read-only check of what would be lost (sessions still running, files not
// committed, commits never pushed); the delete itself refuses while any session in that workspace is still running.
const gitOut = (cwd, args) => new Promise((resolve) => execFile('git', ['-c', 'core.quotepath=off', '-C', cwd, ...args], { timeout: 8000 }, (err, out) => resolve(err ? null : String(out))));
async function wsCheck(id) {
  const snap = liveSnapshot(false);
  const dept = (snap.departments || []).find((d) => d.id === id); if (!dept) return null;
  const active = (snap.employees || []).filter((e) => e.workspaceId === id && e.state !== 'offline').map((e) => e.title);
  const p = dept.worktreePath || ''; let changes = null, unpushed = null, upstream = null;
  if (p && fs.existsSync(path.join(p, '.git'))) {
    const st = await gitOut(p, ['status', '--porcelain']); changes = st == null ? null : st.split('\n').filter(Boolean).map((l) => l.slice(3));
    upstream = (await gitOut(p, ['rev-parse', '--abbrev-ref', '@{u}']))?.trim() || null;
    if (upstream) { const c = await gitOut(p, ['rev-list', '--count', '@{u}..HEAD']); unpushed = c == null ? null : Number(c.trim()); }
  }
  return { id, name: dept.name, branch: dept.branch || '', path: p, floorKey: dept.floorKey, active, changes, upstream, unpushed };
}
async function handleWsDelete(req, res, p, q) {
  if (q.get('demo') === '1') return sendJson(res, 403, { ok: false, error: '체험 모드에서는 지울 수 없어요' });
  if (req.method === 'GET') { const c = await wsCheck(String(q.get('id') || '')); return c ? sendJson(res, 200, { ok: true, check: c }) : sendJson(res, 404, { ok: false, error: '부서를 찾을 수 없어요' }); }
  const body = await readBody(req, 4 * 1024); const c = await wsCheck(String(body.id || ''));
  if (!c) return sendJson(res, 404, { ok: false, error: '부서를 찾을 수 없어요' });
  if (c.active.length) return sendJson(res, 409, { ok: false, error: `아직 일하는 세션이 있어요: ${c.active.slice(0, 3).join(', ')} — 먼저 세션을 닫아 주세요` });
  const r = await run(['ws', 'delete', c.id, '--local', '--json'], 60000);
  const ok = r.ok && (r.result?.deleted || []).includes(c.id);
  logSent({ id: c.id, title: `부서 지우기 · ${c.name}` }, 0, ok, 'ws-delete');
  sendJson(res, 200, ok ? { ok: true, warnings: r.result?.warnings || [] } : { ok: false, error: r.error || '지우지 못했어요' });
}

const server = http.createServer(async (req, res) => {
  try {
    if (!hostAllowed(req)) return sendJson(res, 403, { ok: false, error: 'forbidden host' });
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    const p = url.pathname; const q = url.searchParams;
    if (p.startsWith('/api/')) {
      if (req.method === 'GET' && p === '/api/state') return sendJson(res, 200, snapshot(q.get('demo') === '1', q.get('recent') === '1'));
      if (req.method === 'GET' && p === '/api/events') return handleEvents(req, res, q);
      if (req.method === 'GET' && p === '/api/report') return await handleReport(res, q);
      if (req.method === 'GET' && p === '/api/employee') return await handleEmployee(res, q);
      if (p === '/api/projects/info' && (req.method === 'GET' || req.method === 'PUT')) return await handleProjects(req, res, q);
      if (p === '/api/departments/info' && (req.method === 'GET' || req.method === 'PUT')) return await handleDepartments(req, res, q);
      if (req.method === 'GET' && p === '/api/chat') return await handleChat(res, q);
      if (req.method === 'POST' && p === '/api/open-pane') return await handleOpenPane(res, await readBody(req));
      if (req.method === 'GET' && p === '/api/screen') return await handleScreen(res, q);
      if (req.method === 'GET' && p === '/api/usage') return await handleUsage(res);
      if (req.method === 'GET' && p === '/api/agent-options') return sendJson(res, 200, { ok: true, options: Object.fromEntries(Object.entries(AGENT_OPTIONS).map(([k, o]) => [k, { ...o, effortsByModel: Object.fromEntries(o.models.map(([m]) => [m, effortsFor(k, m)])) }])) });
      if (req.method === 'GET' && p === '/api/slash') { const t = resolveTarget(q.get('id') || '', q.get('demo') === '1'); if (!t.emp) return sendJson(res, t.status, { ok: false, error: t.error }); return sendJson(res, 200, { ok: true, list: slashFor(t.emp) }); }
      if (p === '/api/workspaces/check' || (req.method === 'POST' && p === '/api/workspaces/delete')) return await handleWsDelete(req, res, p, q);
      if (req.method === 'POST' && p === '/api/workspaces/create') { if (q.get('demo') === '1') return sendJson(res, 403, { ok: false, error: '체험 모드에서는 만들 수 없어요' }); return await handleWsCreate(req, res); }
      if (p === '/api/shells' || p.startsWith('/api/shells/')) { if (q.get('demo') === '1') return sendJson(res, 403, { ok: false, error: '체험 모드에서는 쓸 수 없어요' }); return await handleShells(req, res, p); }
      if (req.method === 'POST' && p === '/api/send') return await handleSend(req, res, q);
      if (req.method === 'POST' && p === '/api/decisions/send') return q.get('demo') === '1' ? sendJson(res, 403, { ok: false, error: '체험 모드에서는 보낼 수 없어요' }) : await handleDecisionSend(req, res);
      if (req.method === 'POST' && p === '/api/decisions/move') return q.get('demo') === '1' ? sendJson(res, 403, { ok: false, error: '체험 모드에서는 바꿀 수 없어요' }) : await handleDecisionMove(req, res);
      if (req.method === 'POST' && p === '/api/decisions/seen') return q.get('demo') === '1' ? sendJson(res, 403, { ok: false, error: '체험 모드' }) : await handleDecisionSeen(req, res);
      if (req.method === 'POST' && p === '/api/decisions/open') return q.get('demo') === '1' ? sendJson(res, 403, { ok: false, error: '체험 모드에서는 열 수 없어요' }) : await handleDecisionOpen(req, res);
      if (req.method === 'POST' && p === '/api/upload') return await handleUpload(req, res, q);
      if (req.method === 'POST' && p === '/api/close') return await handleClose(req, res, q);
      if (req.method === 'POST' && p === '/api/create') return await handleCreate(req, res, q);
      if (req.method === 'POST' && p === '/api/interrupt') return await handleInterrupt(req, res, q);
      if (req.method === 'POST' && p === '/api/stop-after') return await handleStopAfter(req, res, q);
      if (req.method === 'POST' && p === '/api/key') return await handleKey(req, res, q);
      if (req.method === 'POST' && p === '/api/type') return await handleType(req, res, q);
      if (req.method === 'POST' && p === '/api/open') return handleOpen(res, await readBody(req));
      return sendJson(res, 404, { ok: false, error: 'unknown endpoint' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { ok: false, error: 'method not allowed' });
    serveStatic(req, res, p);
  } catch (e) {
    if (!res.headersSent) sendJson(res, e.status || 500, { ok: false, error: String(e.message || e) });
    else res.end();
  }
});

firstPoll.then(() => server.listen(PORT, HOST, () => console.log(`Agent Office: http://${HOST}:${PORT}  (read-only, 관측 모델 호출 0회)`)));
function shutdown() { for (const c of clients) { clearInterval(c.hb); c.res.end(); } server.close(); setTimeout(() => process.exit(0), 300).unref(); }
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
