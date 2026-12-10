import { empById, openDetail, trunc } from './chat.js';
import { $, S, changed, toast, unackedCount } from './common.js';
import { decCounts, openDecisions } from './decisions.js';
import { office, setView } from './main.js';

// ================= notifications (알림) =================
export const NOTIFY_KEY = 'ao.notify.v1', BEEP_KEY = 'ao.notify.beep.v1', NOTIFY_THROTTLE_MS = 30000;
export const notifySupported = () => typeof window !== 'undefined' && 'Notification' in window;
export const notifyPerm = () => (notifySupported() ? Notification.permission : 'unsupported');
export function loadNotifyPrefs() {
  try { S.notify.on = localStorage.getItem(NOTIFY_KEY) === '1'; S.notify.beep = localStorage.getItem(BEEP_KEY) === '1'; } catch { S.notify.on = S.notify.beep = false; }
}
export function saveNotifyPref(key, v) { try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* ignore */ } }
export const notifyActive = () => !S.demo && S.notify.on && notifyPerm() === 'granted';
export const NOTIFY_HINT = {
  unsupported: '이 창에서는 알림을 지원하지 않아요 — 크롬에서 열어 주세요',
  denied: '브라우저에서 알림이 차단됨 — 주소창 왼쪽 자물쇠(사이트 설정)에서 「알림」을 「허용」으로 바꾼 뒤 새로고침하세요.',
};
export function renderNotify() {
  const b = $('#notifyBtn'); if (!b) return;
  const perm = notifyPerm(); let st, txt;
  if (perm === 'unsupported') { st = 'unsupported'; txt = '🔔 알림 지원 안 됨'; }
  else if (perm === 'denied') { st = 'denied'; txt = '🔔 브라우저에서 알림이 차단됨'; }
  else if (S.notify.on && perm === 'granted') { st = 'on'; txt = '🔔 알림 켜짐'; }
  else if (perm === 'granted') { st = 'off'; txt = '🔔 알림 꺼짐'; }
  else { st = 'ask'; txt = '🔔 알림 켜기'; }
  b.dataset.s = st; b.textContent = txt; b.hidden = S.demo; $('#newBtn').hidden = S.demo;
  b.title = st === 'on' ? '눌러서 알림 끄기' : (NOTIFY_HINT[st] || '결재 요청·완료·확인 필요·새 결정 카드를 브라우저 알림으로 알려줘요');
  const bw = $('#beepWrap'); bw.hidden = S.demo || st !== 'on'; $('#beepToggle').checked = S.notify.beep;
  const h = $('#notifyHint'); const hint = NOTIFY_HINT[st];
  h.hidden = !(S.notify.hintOpen && hint); h.textContent = hint || '';
}
export async function toggleNotify() {
  S.notify.hintOpen = false;
  const perm = notifyPerm();
  if (perm === 'unsupported' || perm === 'denied') { S.notify.hintOpen = true; return renderNotify(); }
  if (S.notify.on && perm === 'granted') { S.notify.on = false; saveNotifyPref(NOTIFY_KEY, false); toast('알림을 껐어요'); return renderNotify(); }
  let p = perm;
  if (p !== 'granted') { try { p = await Notification.requestPermission(); } catch { p = Notification.permission; } }
  if (p === 'granted') { S.notify.on = true; saveNotifyPref(NOTIFY_KEY, true); toast('알림을 켰어요'); }
  else { S.notify.on = false; saveNotifyPref(NOTIFY_KEY, false); if (p === 'denied') S.notify.hintOpen = true; }
  renderNotify();
}
export function beep() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    beep.ctx ||= new AC(); const c = beep.ctx; if (c.state === 'suspended') c.resume();
    const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(0.12, c.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.25);
    o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.27);
  } catch { /* ignore */ }
}
// key = what the 30-second rule counts as one source (an employee, or one decision card); open = what a click on the notification shows
export function showNotification({ id, empId, kind, title, body, key = empId, open }) {
  const N = S.notify; const now = Date.now();
  if (N.seen.has(id)) return false;
  N.seen.add(id); if (N.seen.size > 500) N.seen.delete(N.seen.values().next().value);
  if (now - (N.last.get(key) || 0) < NOTIFY_THROTTLE_MS) return false;
  N.last.set(key, now);
  try {
    const n = new Notification(title, { body, tag: 'ao-' + key, icon: 'sprites/claude.png' });
    n.onclick = () => {
      try { window.focus(); n.close(); } catch { /* ignore */ }
      if (open) return open();
      setView('office'); if (empById(empId)) openDetail(empId);
    };
  } catch { return false; }
  if (kind === 'approval' && N.beep) beep();
  return true;
}
// Compares two consecutive snapshots. The first snapshot after load/reconnect is only a baseline.
export function notifyDiff(prev, next) {
  if (!prev || !notifyActive()) return [];
  const out = []; const before = new Map((prev.employees || []).map((e) => [e.id, e]));
  const title = (e) => e?.title || e?.workspaceName || '세션';
  for (const e of next.employees || []) {
    const o = before.get(e.id); if (!o) continue;
    const id = `${e.id}:${e.lastEventAt}`;
    if (e.state === 'approval' && o.state !== 'approval') out.push({ id, empId: e.id, kind: 'approval', title: `결재 요청 · ${title(e)}`, body: e.workspaceName || '', open: () => openDecisions({ id: 'appr:' + id }) }); // = that 결재 card
    else if (e.state === 'unknown' && o.state !== 'unknown') out.push({ id, empId: e.id, kind: 'check', title: `확인 필요 · ${title(e)}`, body: e.workspaceName || '' });
  }
  const oldReports = new Set((prev.reports || []).map((r) => r.id)); const byId = new Map((next.employees || []).map((e) => [e.id, e]));
  for (const r of next.reports || []) {
    if (oldReports.has(r.id)) continue;
    const c = S.reportCache.get(r.id); const md = c?.status === 'ok' ? c.md.replace(/\s+/g, ' ').trim() : '';
    out.push({ id: r.id, empId: r.employeeId, kind: 'done', title: `완료 · ${r.title || title(byId.get(r.employeeId))}`, body: md ? trunc(md, 80) : (byId.get(r.employeeId)?.workspaceName || '') });
  }
  // decision cards: a card that is newly open, an open card that turned urgent, an open card whose `changed` moved
  const oldCards = new Map((prev.decisions?.items || []).map((i) => [i.id, i]));
  for (const i of next.decisions?.items || []) {
    if (!decCounts(i)) continue; // a 가정 card does not call for the user: no notice (one turned 꼭 정할 것 counts as new)
    const o = oldCards.get(i.id); const wasOpen = !!o && decCounts(o);
    let why = null;
    if (!wasOpen) why = [`open:${i.updated}`, i.urgent ? '급한 결정' : '새 결정', i.ask];
    else if (i.urgent && !o.urgent) why = [`urgent:${i.updated}`, '급한 결정', i.ask];
    else if (i.changed && i.changed.at > (o.changed?.at || 0)) why = [`changed:${i.changed.at}`, '결정 카드 바뀜', i.changed.what.join(' · ') || i.ask];
    if (why) out.push({ id: `dec:${i.id}:${why[0]}`, key: 'dec:' + i.id, kind: 'decision', title: `${why[1]} · ${i.id}`, body: trunc(why[2] || i.category, 80), open: () => openDecisions({ id: i.id }) });
  }
  return out.filter((n) => showNotification(n));
}
export function updateTabTitle() {
  const n = (S.data?.waiting || []).filter((w) => w.kind === 'approval').length + unackedCount() + (S.data?.decisions?.count || 0);
  document.title = (S.demo ? '[체험] ' : '') + (n > 0 ? `(${n}) ` : '') + '야근없는회사';
}
