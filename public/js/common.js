import { office } from './main.js';
import { esc } from './md.js';
import { beep } from './notify.js';

// ================= state =================
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const MODEL_LABEL = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode', unknown: '알 수 없음' };
export const S = {
  demo: new URLSearchParams(location.search).get('demo') === '1',
  panel: null, drafts: new Map(), pending: new Map(), awaiting: new Map(), screens: new Map(),
  data: null, conn: 'connecting', connErr: null, gen: 0,
  models: { claude: true, codex: true, agy: true, opencode: true }, floor: (() => { try { return localStorage.getItem('ao.floor.v1') || null; } catch { return null; } })(), recent: false, q: '',
  selectedId: null, view: 'office',
  decSel: null, decPane: 'list', decEmp: null, decSeenPosted: new Set(), decMore: new Set(), decMode: 'open', decPast: { proj: '', cat: '', q: '' }, decBase: new Map(), decAllDone: false, booted: false, decErr: new Map(), decSending: new Set(), decComposing: false, decHeld: false, decHoldFor: null, decSide: false, decReturn: null, decUp: new Map(),
  acceptMode: 'auto', acks: {},
  seqs: new Map(), played: new Set(),
  detail: { id: null, key: '' },
  editors: new Map(),
  reportUI: new Map(), reportCache: new Map(), reportFilter: 'all', reportSel: new Set(), reportCollapsed: new Set(), reportGroup: false, reportFocus: null,
  screenCtx: new Map(), sending: new Set(), interrupted: new Map(), notify: { on: false, beep: false, hintOpen: false, base: false, seen: new Set(), last: new Map() }, newWait: null,
};
export const lsKey = (k) => (S.demo ? k + '.demo' : k);
export function lsGet(k) { try { return localStorage.getItem(lsKey(k)); } catch { return null; } }
export function lsSet(k, v) { try { localStorage.setItem(lsKey(k), v); } catch { /* ignore */ } }
export function loadPrefs() {
  try { S.acks = JSON.parse(lsGet('ao.acks.v1') || '{}') || {}; } catch { S.acks = {}; }
  S.acceptMode = lsGet('ao.accept.v1') === 'manual' ? 'manual' : 'auto'; S.reportGroup = lsGet('ao.rgroup.v1') === '1';
}
export function saveAcks() {
  const cut = Date.now() - 3 * 864e5;
  for (const k of Object.keys(S.acks)) if (S.acks[k] < cut) delete S.acks[k];
  lsSet('ao.acks.v1', JSON.stringify(S.acks));
}

// ================= utils =================
export const pad = (n) => String(n).padStart(2, '0');
export function fmtTime(ms) {
  if (!ms) return '—';
  const d = new Date(ms), t = new Date();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return d.toDateString() === t.toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
export function rel(ms) {
  if (!ms) return '';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}
export const safeHref = (u) => (typeof u === 'string' && /^(superset|codex):\/\/[^\s"'<>]+$/i.test(u) ? u : null);
export const api = (path, extra = {}) => {
  const q = new URLSearchParams(extra);
  if (S.demo) q.set('demo', '1');
  const qs = q.toString();
  return path + (qs ? (path.includes('?') ? '&' : '?') + qs : '');
};
export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3200);
}
export const floorsMap = () => new Map((S.data?.floors || []).map((f) => [f.key, f]));
export const floorName = (k) => floorsMap().get(k)?.name || k || '—';
export const sigCache = {};
export function changed(name, sig) { const s = typeof sig === 'string' ? sig : JSON.stringify(sig); if (sigCache[name] === s) return false; sigCache[name] = s; return true; }

// ================= derived =================
export function sourceOf(e) {
  if (e.state === 'offline') return { text: '퇴근 · 최근 기록', kind: 'offline' };
  if (e.state === 'unknown') return { text: '상태 확인 필요', kind: 'unknown' };
  if (e.stateSource === 'inferred') return { text: '추정', kind: 'inferred' };
  return { text: '확인됨 · 이벤트', kind: 'event' };
}
export function allEmployees() { return S.data?.employees || []; }
export function baseFiltered() { // model + recent filters (no floor / search)
  return allEmployees().filter((e) => {
    if (e.state === 'offline' && !S.recent) return false;
    if (S.models[e.model] === false) return false;
    return true;
  });
}
export function visibleEmployees() {
  const q = S.q.trim().toLowerCase();
  return baseFiltered().filter((e) => {
    if (S.floor && e.floorKey !== S.floor) return false;
    if (q && !`${e.title} ${e.workspaceName} ${e.branch} ${e.activityLabel} ${e.activity?.tool || ''} ${e.activity?.target || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
}
export function reportsList() { const cut = Date.now() - 864e5; return (S.data?.reports || []).filter((r) => r.at >= cut).sort((a, b) => b.at - a.at); }
// A report counts as 안 봄 only while it is the latest report of a session that is still at its desk and idle after Stop
// (not 퇴근, not interrupted). Older reports of the same session, sessions working again and sessions that left count as read,
// so the menu badge, tab title, bottom bar and inbox all give the same number. Cached per snapshot.
export let latestReports = { data: undefined, ids: new Map() };
export function isLatestReport(id) {
  if (latestReports.data !== S.data) latestReports = { data: S.data, ids: new Map(allEmployees().filter((e) => e.state !== 'offline' && e.lastEventType === 'Stop' && !e.interrupted).map((e) => [`${e.id}:${e.lastEventAt}`, e])) };
  const e = latestReports.ids.get(id);
  return !!e && S.interrupted.get(e.id) !== e.lastEventAt;
}
export const isAcked = (id) => !!S.acks[id] || !isLatestReport(id);
export const unackedCount = () => reportsList().filter((r) => !isAcked(r.id)).length;
export function waitingFor(id) { return (S.data?.waiting || []).find((w) => w.employeeId === id); }

export const POSE_OF = { working: 'working', approval: 'waiting', idle: 'idle', reporting: 'idle', unknown: 'failed', offline: 'idle' };
export function effective(e) {
  let pose = POSE_OF[e.state] || 'idle', badge = null, badgeKind = null;
  const seq = S.seqs.get(e.id);
  const w = waitingFor(e.id);
  if (seq) { pose = seq.pose; badge = '보고'; badgeKind = 'report'; }
  else if (e.state !== 'offline' && S.acceptMode === 'manual' && e.lastEventType === 'Stop' && (S.data.reports || []).some((r) => r.id === `${e.id}:${e.lastEventAt}`) && !isAcked(`${e.id}:${e.lastEventAt}`)) {
    pose = 'review'; badge = '보고'; badgeKind = 'report';
  }
  if (!badge) {
    if (w?.kind === 'approval' || (e.state === 'approval' && !w)) { badge = '결재'; badgeKind = 'approval'; }
    else if (w?.kind === 'answer') { badge = '응답'; badgeKind = 'answer'; }
    else if (e.state === 'unknown') { badge = '확인 필요'; badgeKind = 'unknown'; }
  }
  return { pose, badge, badgeKind, dim: e.state === 'offline' || (e.state === 'idle' && pose === 'idle'), src: sourceOf(e) };
}

export async function post(path, body) {
  const res = await fetch(api(path), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const b = await res.json().catch(() => ({}));
  if (!res.ok || b.ok === false) throw new Error(b.error || `HTTP ${res.status}`);
  return b;
}

// ---- confirm dialog (default focus = cancel)
// alt: a third button between cancel and ok; picking it resolves 'alt' (Esc and a click outside still resolve false)
export function askConfirm({ title, lines = [], warn = '', ok = '확인', cancel = '취소', danger = false, alt = '' }) {
  return new Promise((resolve) => {
    const m = document.createElement('div'); m.className = 'modal'; m.id = 'confirmDlg';
    m.innerHTML = `<div class="modalbox confirmbox" role="alertdialog" aria-modal="true" aria-labelledby="cfTitle"><h2 id="cfTitle">${esc(title)}</h2>
      ${lines.map((l) => `<p class="cfline">${l}</p>`).join('')}${warn ? `<p class="cfwarn" role="alert">${esc(warn)}</p>` : ''}
      <div class="cfbtns"><button type="button" class="btn ghost" data-cf="no">${esc(cancel)}</button>${alt ? `<button type="button" class="btn ghost" data-cf="alt">${esc(alt)}</button>` : ''}<button type="button" class="btn${danger ? ' danger' : ''}" data-cf="yes">${esc(ok)}</button></div></div>`;
    const from = document.activeElement; const done = (v) => { m.remove(); document.removeEventListener('keydown', onKey, true); from?.focus?.(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } else if (e.key === 'Tab') { const b = [...m.querySelectorAll('button')]; const i = b.indexOf(document.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus(); } };
    m.addEventListener('click', (e) => { if (e.target === m) done(false); const b = e.target.closest('[data-cf]'); if (b) done(b.dataset.cf === 'alt' ? 'alt' : b.dataset.cf === 'yes'); });
    document.addEventListener('keydown', onKey, true); document.body.appendChild(m); m.querySelector('[data-cf=no]').focus();
  });
}
