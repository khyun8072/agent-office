import { esc, renderMarkdown } from './md.js';
import { createOffice } from './office.js';

// ================= state =================
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const MODEL_LABEL = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity', opencode: 'OpenCode', unknown: '알 수 없음' };
const S = {
  demo: new URLSearchParams(location.search).get('demo') === '1',
  panel: null, drafts: new Map(), pending: new Map(), awaiting: new Map(), screens: new Map(),
  data: null, conn: 'connecting', connErr: null, gen: 0,
  models: { claude: true, codex: true, agy: true, opencode: true }, floor: (() => { try { return localStorage.getItem('ao.floor.v1') || null; } catch { return null; } })(), recent: false, q: '',
  selectedId: null, view: 'office',
  waitFilter: 'all', modalOpen: false, decSel: null, decPane: 'list', decEmp: null, decSeenPosted: new Set(), decMore: new Set(), decMode: 'open', decPast: { proj: '', cat: '', q: '' }, decBase: new Map(), decAllDone: false, booted: false, decErr: new Map(), decSending: new Set(), decComposing: false, decHeld: false, decSide: false, decReturn: null, decUp: new Map(),
  acceptMode: 'auto', acks: {},
  seqs: new Map(), played: new Set(),
  detail: { id: null, key: '' },
  editors: new Map(),
  reportUI: new Map(), reportCache: new Map(), reportFilter: 'all', reportSel: new Set(), reportCollapsed: new Set(), reportGroup: false, reportFocus: null,
  screenCtx: new Map(), sending: new Set(), interrupted: new Map(), notify: { on: false, beep: false, hintOpen: false, base: false, seen: new Set(), last: new Map() }, newWait: null,
};
const lsKey = (k) => (S.demo ? k + '.demo' : k);
function lsGet(k) { try { return localStorage.getItem(lsKey(k)); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(lsKey(k), v); } catch { /* ignore */ } }
function loadPrefs() {
  try { S.acks = JSON.parse(lsGet('ao.acks.v1') || '{}') || {}; } catch { S.acks = {}; }
  S.acceptMode = lsGet('ao.accept.v1') === 'manual' ? 'manual' : 'auto'; S.reportGroup = lsGet('ao.rgroup.v1') === '1';
}
function saveAcks() {
  const cut = Date.now() - 3 * 864e5;
  for (const k of Object.keys(S.acks)) if (S.acks[k] < cut) delete S.acks[k];
  lsSet('ao.acks.v1', JSON.stringify(S.acks));
}

// ================= utils =================
const pad = (n) => String(n).padStart(2, '0');
function fmtTime(ms) {
  if (!ms) return '—';
  const d = new Date(ms), t = new Date();
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return d.toDateString() === t.toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
function rel(ms) {
  if (!ms) return '';
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}
const safeHref = (u) => (typeof u === 'string' && /^(superset|codex):\/\/[^\s"'<>]+$/i.test(u) ? u : null);
const api = (path, extra = {}) => {
  const q = new URLSearchParams(extra);
  if (S.demo) q.set('demo', '1');
  const qs = q.toString();
  return path + (qs ? (path.includes('?') ? '&' : '?') + qs : '');
};
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3200);
}
const floorsMap = () => new Map((S.data?.floors || []).map((f) => [f.key, f]));
const floorName = (k) => floorsMap().get(k)?.name || k || '—';
const sigCache = {};
function changed(name, sig) { const s = typeof sig === 'string' ? sig : JSON.stringify(sig); if (sigCache[name] === s) return false; sigCache[name] = s; return true; }

// ================= derived =================
function sourceOf(e) {
  if (e.state === 'offline') return { text: '퇴근 · 최근 기록', kind: 'offline' };
  if (e.state === 'unknown') return { text: '상태 확인 필요', kind: 'unknown' };
  if (e.stateSource === 'inferred') return { text: '추정', kind: 'inferred' };
  return { text: '확인됨 · 이벤트', kind: 'event' };
}
function allEmployees() { return S.data?.employees || []; }
function baseFiltered() { // model + recent filters (no floor / search)
  return allEmployees().filter((e) => {
    if (e.state === 'offline' && !S.recent) return false;
    if (S.models[e.model] === false) return false;
    return true;
  });
}
function visibleEmployees() {
  const q = S.q.trim().toLowerCase();
  return baseFiltered().filter((e) => {
    if (S.floor && e.floorKey !== S.floor) return false;
    if (q && !`${e.title} ${e.workspaceName} ${e.branch} ${e.activityLabel} ${e.activity?.tool || ''} ${e.activity?.target || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
}
function reportsList() { const cut = Date.now() - 864e5; return (S.data?.reports || []).filter((r) => r.at >= cut).sort((a, b) => b.at - a.at); }
// A report counts as 안 봄 only while it is the latest report of a session that is still at its desk and idle after Stop
// (not 퇴근, not interrupted). Older reports of the same session, sessions working again and sessions that left count as read,
// so the menu badge, tab title, bottom bar and inbox all give the same number. Cached per snapshot.
let latestReports = { data: undefined, ids: new Map() };
function isLatestReport(id) {
  if (latestReports.data !== S.data) latestReports = { data: S.data, ids: new Map(allEmployees().filter((e) => e.state !== 'offline' && e.lastEventType === 'Stop' && !e.interrupted).map((e) => [`${e.id}:${e.lastEventAt}`, e])) };
  const e = latestReports.ids.get(id);
  return !!e && S.interrupted.get(e.id) !== e.lastEventAt;
}
const isAcked = (id) => !!S.acks[id] || !isLatestReport(id);
const unackedCount = () => reportsList().filter((r) => !isAcked(r.id)).length;
function waitingFor(id) { return (S.data?.waiting || []).find((w) => w.employeeId === id); }

const POSE_OF = { working: 'working', approval: 'waiting', idle: 'idle', reporting: 'idle', unknown: 'failed', offline: 'idle' };
function effective(e) {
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

// ================= reporting animation =================
const PHASES = [['review', 4000], ['jump', 4000]];
function checkSequences() {
  for (const e of allEmployees()) {
    if (e.state !== 'reporting' || !e.reportSeq) continue;
    const key = String(e.reportSeq);
    if (S.played.has(key)) continue;
    S.played.add(key);
    const seq = { key, i: 0, pose: PHASES[0][0] };
    S.seqs.set(e.id, seq);
    const step = () => {
      if (S.seqs.get(e.id) !== seq) return;
      seq.i++;
      if (seq.i >= PHASES.length) { S.seqs.delete(e.id); } else seq.pose = PHASES[seq.i][0];
      renderOffice();
      if (S.seqs.get(e.id) === seq) seq.t = setTimeout(step, PHASES[seq.i][1]);
    };
    seq.t = setTimeout(step, PHASES[0][1]);
  }
}
function clearSequences() { for (const s of S.seqs.values()) clearTimeout(s.t); S.seqs.clear(); }

// ================= office =================
const depts = () => (Array.isArray(S.data?.departments) ? S.data.departments : []);
const leadIdsOf = (d) => d.leadIds || (d.leadId ? [d.leadId] : []);
function deptIndex() { // employee id -> department
  const m = new Map(); const byId = new Map(depts().map((d) => [d.id, d]));
  for (const d of depts()) for (const id of [...leadIdsOf(d), ...(d.memberIds || [])]) if (!m.has(id)) m.set(id, d);
  for (const e of allEmployees()) if (!m.has(e.id) && byId.has(e.workspaceId)) m.set(e.id, byId.get(e.workspaceId));
  return m;
}
const deptCustom = (d) => d.nameSource === 'custom';
let office;
// the latest finished turn (Stop with a report in the 24h inbox) that the user has not marked 봤음
const hasUnread = (e) => e.state !== 'offline' && e.lastEventType === 'Stop' && reportsList().some((r) => r.id === `${e.id}:${e.lastEventAt}`) && !isAcked(`${e.id}:${e.lastEventAt}`);
const REST_MS = 30 * 60 * 1000;
// open decision cards whose answer goes to this session
const decOpenFor = (id) => (S.data?.decisions?.items || []).filter((i) => i.term === id && ['답 필요', '검수뷰 확인'].includes(i.status)).length;
function buildModel() {
  const idx = deptIndex(); const leads = new Set(depts().flatMap(leadIdsOf));
  const items = visibleEmployees().map((e) => {
    const ef = effective(e); const d = idx.get(e.id); const org = e.org || {};
    return {
      id: e.id, title: e.title || e.workspaceName || e.id, model: e.model, modelLabel: (MODEL_LABEL[e.model] || e.model) + (e.run ? ` · ${runLabel(e.run)}` : ''), state: e.state, pose: ef.pose,
      badge: ef.badge, badgeKind: ef.badgeKind, activity: e.activity || null, activityLabel: e.activityLabel || '',
      sourceText: ef.src.text, sourceKind: ef.src.kind, stale: !!e.stale, lastEventAt: e.lastEventAt || 0, lastEventType: e.lastEventType || '', interrupted: !!e.interrupted || S.interrupted.get(e.id) === e.lastEventAt, unread: hasUnread(e),
      // waiting 30+ min with nothing new to read: goes to sit in the lounge (still online — click opens it as usual); 팀장(★) stay at their desks
      rest: !(d && leads.has(e.id)) && e.state === 'idle' && !hasUnread(e) && Date.now() - (e.lastEventType === 'Attached' ? e.activeAt || 0 : e.lastEventAt || 0) > REST_MS,
      decN: decOpenFor(e.id), ctxPct: ctxOf(e)?.pct ?? null, deptId: d ? d.id : null, lead: !!d && leads.has(e.id), interns: Array.isArray(org.interns) ? org.interns : [],
    };
  });
  const floors = (S.data?.floors || []).filter((f) => !S.floor || f.key === S.floor).map((f) => ({ key: f.key, name: f.name, path: f.path || '' }));
  const dl = depts().filter((d) => !S.floor || d.floorKey === S.floor).map((d) => ({ id: d.id, name: d.name || d.id, custom: deptCustom(d), branch: d.branch || '', floorKey: d.floorKey, createdAt: d.createdAt || 0 }));
  const links = (S.data?.departmentLinks || []).map((l) => ({ from: l.from, to: l.to, count: l.count, lastAt: l.lastAt, lastPreview: l.lastPreview }));
  const online = items.filter((i) => i.state !== 'offline');
  const stats = {
    employees: online.length, interns: online.reduce((n, i) => n + i.interns.filter((x) => !x.doneAt).length, 0),
    approval: (S.data?.waiting || []).filter((w) => w.kind === 'approval').length, decision: S.data?.decisions?.count || 0, decUrgent: (S.data?.decisions?.items || []).filter((i) => i.urgent && ['답 필요', '검수뷰 확인'].includes(i.status)).length, demo: S.demo,
  };
  return { items, floors, depts: dl, links, stats };
}
// the office box takes what is left of the window (below the top bar, above the command bar): the page itself never scrolls for it
function fitOfficeBox() {
  const box = $('#map'); if (!box || $('#viewOffice').hidden) return;
  const hint = $('.maphint');
  const top = box.getBoundingClientRect().top + window.scrollY;
  const padB = parseFloat(getComputedStyle($('.main')).paddingBottom) || 0; // .main's bottom padding also counts, or the page scrolls by it
  const h = Math.max(260, window.innerHeight - top - (hint ? hint.offsetHeight + 8 : 0) - padB - 4);
  if (box.style.height !== h + 'px') box.style.height = h + 'px';
  fitDetail();
}
function fitDetail() { // the detail panel is exactly as tall as the map column (wide screens); narrow screens use CSS
  const d = $('#detail'), mc = $('.mapcol'); if (!d || !mc) return;
  const wide = window.matchMedia('(min-width: 901px)').matches;
  const h = d.hidden ? '' : decSideOn() ? $('#viewDecisions').style.height : wide ? Math.max(420, mc.offsetHeight) + 'px' : ''; // beside a decision card: as tall as that view
  if (d.style.height !== h) d.style.height = h;
}
function renderOffice() { if (S.data) { fitOfficeBox(); office.render(buildModel(), S.selectedId); } }

// ================= sidebar / topbar =================
function renderSidebar() {
  const base = baseFiltered();
  const n = { claude: 0, codex: 0, agy: 0, opencode: 0 };
  for (const e of allEmployees()) if ((e.state !== 'offline' || S.recent) && n[e.model] != null) n[e.model]++;
  $('#nClaude').textContent = n.claude; $('#nCodex').textContent = n.codex; $('#nAgy').textContent = n.agy; $('#nOc').textContent = n.opencode;
  const un = unackedCount(); const b = $('#unackBadge'); b.hidden = !un; b.textContent = un; b.setAttribute('aria-label', `안 본 보고 ${un}건`);
  const dn = S.data?.decisions?.count || 0; const db = $('#decBadge'); db.hidden = !dn; db.textContent = dn; db.setAttribute('aria-label', `답할 결정 ${dn}장`);
  const cnt = new Map(); for (const e of base) cnt.set(e.floorKey, (cnt.get(e.floorKey) || 0) + 1);
  const fl = S.data?.floors || [];
  const sig = [S.floor, base.length, fl.map((f) => [f.key, f.name, cnt.get(f.key) || 0])];
  if (changed('floors', sig)) {
    $('#floorList').innerHTML = `<button type="button" class="floorbtn" data-floor="" aria-pressed="${!S.floor}"><span>전체 오피스</span><i>${base.length}</i></button>` +
      fl.map((f) => `<button type="button" class="floorbtn" data-floor="${esc(f.key)}" aria-pressed="${S.floor === f.key}" title="${esc(f.path || '')}"><span>${esc(f.name)}</span><i>${cnt.get(f.key) || 0}</i></button>`).join('');
  }
  $$('.navbtn[data-nav]').forEach((b2) => b2.toggleAttribute('aria-current', b2.dataset.nav === S.view));
}
function renderTop() {
  const d = S.data;
  $('#callsChip').textContent = `이 기기 안 · 모델 호출 ${d?.observationModelCalls ?? 0}회`;
  $('#times').innerHTML = d ? `<span title="가장 최근 관측 시각">관측 ${fmtTime(d.observedAt)}</span><span title="이 화면이 서버에 연결된 시각">연결 ${fmtTime(d.connectedAt)}</span>` : '';
  const c = $('#connChip'); c.dataset.s = S.conn;
  c.textContent = { live: '실시간 연결됨', connecting: '연결 중…', error: '연결 끊김 · 재연결 중' }[S.conn];
  $('#crumbView').textContent = { reports: '완료 보고', depts: '부서 · 층', decisions: '결정' }[S.view] || '오피스';
  $('#crumbFloor').textContent = { reports: '최근 24시간', depts: '전체', decisions: `답할 카드 ${d?.decisions?.count || 0}장` }[S.view] || (S.floor ? floorName(S.floor) : '전체 오피스');
  $('#banner').hidden = !S.demo;

  const eb = $('#errbar'); const msgs = [];
  if (S.conn === 'error') msgs.push(`서버와 연결이 끊겼어요${S.connErr ? ` (${S.connErr})` : ''}. 마지막으로 받은 상태를 보여주고 자동으로 다시 연결해요.`);
  if (d && d.source && d.source.ok === false) msgs.push(`관측 소스를 읽지 못했어요: ${d.source.error || '알 수 없는 오류'}. 마지막 상태를 보여줘요.`);
  eb.hidden = !msgs.length; eb.innerHTML = msgs.map(esc).join('<br>');
  updateTabTitle(); renderNotify();
}

// ---- plan usage in the sidebar: bar + % + time to reset (Claude: status line / daily-budget.json, Codex: last rollout event)
function renderUsage() {
  const u = S.usage; const box = $('#usageBox'); if (!box || !u) return; const now = Date.now();
  const fmtLeft = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60); return d ? `${d}d${h}h` : h ? `${h}h${m % 60}m` : `${m}m`; };
  const row = (model, label, x, extra = '') => {
    let pct = null, note = '읽지 못함';
    if (x) {
      if (x.resetsAt && x.resetsAt < now) { pct = 0; note = '초기화됨'; } else { pct = x.pct; const l = x.resetsIn || (x.resetsAt ? fmtLeft(x.resetsAt - now) : ''); note = l ? `${l} 뒤 초기화` : ''; }
    }
    const lv = pct == null ? '' : pct >= 80 ? 'hi' : pct >= 50 ? 'mid' : 'ok';
    return `<div class="urow" data-m="${model}" data-lv="${lv}" title="${esc([note, extra].filter(Boolean).join(' · '))}"><span class="ul">${esc(label)}</span><span class="ubar"><i style="width:${pct ?? 0}%"></i></span><b>${pct == null ? '—' : pct + '%'}</b><small>${esc(note.replace(' 뒤 초기화', ''))}</small></div>`;
  };
  const html = `<div class="umodel"><i class="dot claude"></i>Claude${u.claude?.today != null ? `<small>오늘 +${u.claude.today}%p</small>` : ''}</div>${row('claude', '5시간', u.claude?.fiveHour)}${row('claude', '주간', u.claude?.week)}`
    + `<div class="umodel"><i class="dot codex"></i>Codex</div>${row('codex', '5시간', u.codex?.fiveHour)}${row('codex', '주간', u.codex?.week)}`
    + (u.agy ? `<div class="umodel"><i class="dot agy"></i>Antigravity${u.agy.status === 'expired' ? '<small>로그인 만료 · agy 실행</small>' : ''}</div>${(u.agy.windows.some((w) => w.group === 'Gemini') ? '' : '<p class="usrc">Gemini 모델 한도는 Antigravity 의 /usage 에서만 보여요</p>')}${[...new Set(u.agy.windows.map((w) => w.group))].map((g) => `<p class="ugrp">${esc(g)} 모델을 쓸 때</p>` + u.agy.windows.filter((w) => w.group === g).map((w) => row('agy', w.label, w)).join('')).join('')}` : '')
    + `<p class="usrc" title="${esc(`Claude: ${u.claude?.source || '-'} · Codex: ${u.codex?.source || '-'}`)}">1분마다 갱신 · 모델 호출 없음${u.codex?.at ? ` · Codex 기록 ${fmtTime(u.codex.at)}` : ''}</p>`;
  if (changed('usage', html)) box.innerHTML = html;
}
// ---- plain shell terminals (부서 「+」 → 터미널): one window, screen polled while it is open
const SH = { list: [], cur: null, timer: 0, hist: [], hi: -1 };
async function loadShells() {
  if (S.demo) return;
  try { const b = await (await fetch(api('/api/shells'))).json(); if (b.ok) { SH.list = b.shells; renderShellList(); } } catch { /* keep */ }
}
function renderShellList() {
  const g = $('#shellGrp'); g.hidden = !SH.list.length;
  $('#shellList').innerHTML = SH.list.map((x) => `<button type="button" class="shellrow" data-shell="${esc(x.id)}"><span>&gt;_</span>${esc(x.wsName || '터미널')}<small>${fmtTime(x.createdAt)}</small></button>`).join('');
}
async function createShell(ws) {
  const d = depts().find((x) => x.id === ws);
  try { const b = await post('/api/shells/create', { workspaceId: ws, wsName: d?.name || '' }); SH.list.push(b.shell); renderShellList(); openShell(b.shell.id); }
  catch (err) { toast(`터미널을 열지 못했어요: ${err.message}`); }
}
function openShell(id) {
  const sh = SH.list.find((x) => x.id === id); if (!sh) return;
  SH.cur = sh; SH.hi = -1; $('#shellTitle').textContent = `터미널 · ${sh.wsName || ''}`; $('#shellScreen').textContent = '불러오는 중…';
  $('#shellWin').hidden = false; $('#shellInput').focus();
  clearInterval(SH.timer); refreshShell(); SH.timer = setInterval(() => { if (document.visibilityState === 'visible') refreshShell(); }, 1200);
}
function hideShell() { clearInterval(SH.timer); SH.cur = null; $('#shellWin').hidden = true; }
async function refreshShell() {
  const sh = SH.cur; if (!sh) return;
  try {
    const b = await (await fetch(api('/api/shells/screen?id=' + encodeURIComponent(sh.id)))).json();
    if (SH.cur !== sh) return;
    if (!b.ok) { $('#shellScreen').textContent = b.error || '화면을 읽지 못했어요'; if (/닫혔/.test(b.error || '')) { SH.list = SH.list.filter((x) => x.id !== sh.id); renderShellList(); } return; }
    const pre = $('#shellScreen'); const atBottom = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 30;
    const t = b.lines.join('\n'); if (pre.textContent !== t) { pre.textContent = t; if (atBottom) pre.scrollTop = pre.scrollHeight; }
  } catch { /* next tick */ }
}
async function shellSend(text) {
  const sh = SH.cur; if (!sh) return;
  try { await post('/api/shells/send', { id: sh.id, text }); if (text.trim() && SH.hist[0] !== text) SH.hist.unshift(text); setTimeout(refreshShell, 300); }
  catch (err) { toast(`보내지 못했어요: ${err.message}`); }
}
function wireShell() {
  $('#shellForm').addEventListener('submit', (e) => { e.preventDefault(); const i = $('#shellInput'); const v = i.value; if (!v) { shellKey('enter'); return; } i.value = ''; SH.hi = -1; shellSend(v); });
  $('#shellInput').addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowUp' && SH.hist.length) { e.preventDefault(); SH.hi = Math.min(SH.hi + 1, SH.hist.length - 1); e.target.value = SH.hist[SH.hi]; }
    else if (e.key === 'ArrowDown' && SH.hi >= 0) { e.preventDefault(); SH.hi -= 1; e.target.value = SH.hi < 0 ? '' : SH.hist[SH.hi]; }
    else if (e.key === 'c' && e.ctrlKey) { e.preventDefault(); shellKey('ctrl-c'); }
    else if (e.key === 'Escape') { e.stopPropagation(); hideShell(); }
  });
  $('#shellWin').addEventListener('click', (e) => { const k = e.target.closest('[data-skey]'); if (k) { shellKey(k.dataset.skey); $('#shellInput').focus(); } });
  $('#shellWin').addEventListener('mousedown', (e) => { if (e.target.id === 'shellWin') hideShell(); });
  $('#shellHide').addEventListener('click', hideShell);
  $('#shellClose').addEventListener('click', async () => {
    const sh = SH.cur; if (!sh) return;
    if (!(await askConfirm({ title: '터미널 닫기', lines: [`<b>${esc(sh.wsName || '터미널')}</b>`, '이 터미널을 닫을까요? 실행 중인 명령도 함께 끝나요.'], ok: '닫기', danger: true }))) return;
    try { await post('/api/shells/close', { id: sh.id }); SH.list = SH.list.filter((x) => x.id !== sh.id); renderShellList(); hideShell(); toast('터미널을 닫았어요'); }
    catch (err) { toast(`닫지 못했어요: ${err.message}`); }
  });
  $('#shellList').addEventListener('click', (e) => { const b = e.target.closest('[data-shell]'); if (b) openShell(b.dataset.shell); });
  loadShells(); setInterval(() => { if (document.visibilityState === 'visible') loadShells(); }, 30000);
}
async function shellKey(key) { const sh = SH.cur; if (!sh) return; try { await post('/api/shells/key', { id: sh.id, key }); setTimeout(refreshShell, 250); } catch (err) { toast(`키를 보내지 못했어요: ${err.message}`); } }
// ---- 부서 지우기: show what would be lost (server reads git status read-only), refuse while sessions still run
async function deleteDept(id) {
  if (!id || S.demo) return;
  let c; try { const r = await fetch(api('/api/workspaces/check', { id })); const b = await r.json(); if (!b.ok) throw new Error(b.error); c = b.check; }
  catch (err) { toast(`부서 정보를 읽지 못했어요: ${err.message}`); return; }
  if (c.active.length) { await askConfirm({ title: '부서 지우기', lines: [`<b>${esc(c.name)}</b>`, `아직 일하는 세션이 ${c.active.length}개 있어요: ${esc(c.active.slice(0, 3).join(', '))}${c.active.length > 3 ? ' 외' : ''}`, '세션을 먼저 닫은 뒤 지울 수 있어요.'], ok: '확인' }); return; }
  const risks = [];
  if (c.changes?.length) risks.push(`커밋 안 된 파일 ${c.changes.length}개: ${c.changes.slice(0, 4).join(', ')}${c.changes.length > 4 ? ' …' : ''}`);
  if (c.branch && c.path && !c.upstream && c.floorKey !== 'personal') risks.push(`브랜치 ${c.branch} 는 원격 저장소에 올라간 적이 없어요`);
  if (c.unpushed) risks.push(`원격에 안 올린 커밋 ${c.unpushed}개`);
  const ok = await askConfirm({ title: '부서 지우기', lines: [`<b>${esc(c.name)}</b>${c.branch ? ` <code>${esc(c.branch)}</code>` : ''}`, `<small>${esc(c.path)}</small>`, 'Superset 에서 이 워크스페이스를 지워요. 작업 폴더도 함께 지워질 수 있어요.', ...risks.map((x) => `⚠ ${esc(x)}`)], warn: risks.length ? '위 내용이 사라질 수 있어요. 필요하면 먼저 옮기거나 커밋하세요.' : '', ok: '지우기', danger: true });
  if (!ok) return;
  try { await post('/api/workspaces/delete', { id }); toast(`부서 「${c.name}」를 지웠어요`); }
  catch (err) { toast(`지우지 못했어요: ${err.message}`); }
}
// ---- 새 부서 (= a new Superset workspace)
const DD = {};
function openDeptNew(floorKey) {
  if (S.demo) return;
  const fl = (S.data?.floors || []).filter((f) => f.kind === 'project' || f.key === 'personal');
  if (!fl.some((f) => f.key === 'personal')) fl.push({ key: 'personal', name: '개인 작업', kind: 'personal' });
  DD.floor.innerHTML = fl.map((f) => `<option value="${esc(f.key)}"${f.key === floorKey ? ' selected' : ''}>${esc(f.name)}${f.kind === 'personal' ? ' (프로젝트 없는 폴더)' : ''}</option>`).join('');
  DD.name.value = ''; DD.branch.value = ''; DD.branchTouched = false; DD.err.textContent = ''; syncDeptForm();
  $('#newDlg').hidden = true; DD.dlg.hidden = false; DD.name.focus();
}
function syncDeptForm() {
  const personal = DD.floor.value === 'personal'; DD.proj.hidden = personal;
  const fl = (S.data?.floors || []).find((f) => f.key === DD.floor.value);
  DD.note.textContent = personal ? `~/.superset/sessions/ 아래에 새 폴더가 생겨요.` : `${fl?.name || ''} 저장소(${fl?.path || ''})에 브랜치를 만들어 부서로 써요.`;
}
async function submitDept(e) {
  e.preventDefault(); if (DD.busy) return;
  const body = { floorKey: DD.floor.value, name: DD.name.value.trim(), branch: DD.branch.value.trim(), checkout: $('input[name=deptCheckout]:checked')?.value };
  if (!body.name) { DD.err.textContent = '부서 이름을 적어 주세요'; DD.name.focus(); return; }
  if (body.floorKey !== 'personal' && !body.branch) { DD.err.textContent = '브랜치 이름을 적어 주세요'; DD.branch.focus(); return; }
  DD.busy = true; DD.submit.disabled = true; DD.err.textContent = '만드는 중…';
  try {
    const b = await post('/api/workspaces/create', body); const id = b.workspace.id;
    DD.dlg.hidden = true; toast(`새 부서 「${b.workspace.name}」를 만들었어요`);
    if ($('#deptThen').checked) { for (let i = 0; i < 20 && !depts().some((d) => d.id === id); i++) await new Promise((r) => setTimeout(r, 300)); openNew({ ws: id }); }
  } catch (err) { DD.err.textContent = `만들지 못했어요: ${err.message}`; }
  DD.busy = false; DD.submit.disabled = false;
}
function wireDept() {
  Object.assign(DD, { dlg: $('#deptDlg'), floor: $('#deptFloor'), name: $('#deptName'), branch: $('#deptBranch'), proj: $('#deptProj'), note: $('#deptNote'), err: $('#deptErr'), submit: $('#deptSubmit') });
  DD.floor.addEventListener('change', syncDeptForm);
  // branch follows the name until typed by hand (Korean names give no usable slug, so it then stays empty)
  DD.name.addEventListener('input', () => { if (!DD.branchTouched) DD.branch.value = DD.name.value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60); });
  DD.branch.addEventListener('input', () => { DD.branchTouched = true; });
  $('#deptForm').addEventListener('submit', submitDept);
  for (const id of ['#deptClose', '#deptCancel']) $(id).addEventListener('click', () => { DD.dlg.hidden = true; });
  DD.dlg.addEventListener('mousedown', (e) => { if (e.target === DD.dlg) DD.dlg.hidden = true; });
  DD.dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); DD.dlg.hidden = true; } });
  $('#deptNewBtn').addEventListener('click', () => openDeptNew(S.floor || ''));
  $('#newDeptLink').addEventListener('click', () => openDeptNew(depts().find((d) => d.id === $('#newWs').value)?.floorKey || ''));
}
// ================= below-map =================
function renderBelow() {
  renderDeptCards();
  renderFloorCards();
}
function floorCardHtml(f) {
  const info = f.info || {}; const doing = (f.doing || []).slice(0, 5);
  const emps = allEmployees().filter((e) => e.floorKey === f.key && (e.state !== 'offline' || S.recent)).length;
  return `<header><h3>${esc(f.name)}</h3><span class="kind">${{ project: '프로젝트', personal: '개인 작업', folder: '폴더' }[f.kind] || ''}</span><span class="cnt">${emps}명</span></header>
  <p class="path" title="${esc(f.path || '')}">${esc(f.path || '')}</p>
  <dl><dt>소개</dt><dd class="${info.intro ? '' : 'empty'}">${info.intro ? esc(info.intro) : '소개 미등록'}</dd>
  <dt>목표</dt><dd class="${info.goal ? '' : 'empty'}">${info.goal ? esc(info.goal) : '목표 미등록'}</dd>
  <dt>현재 하는 일</dt><dd>${doing.length ? `<ul>${doing.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '<span class="empty">지금 하는 일이 없어요</span>'}</dd></dl>
  <div class="fact"><button type="button" class="btn ghost" data-act="edit-info" data-key="${esc(f.key)}">정보 등록</button>${info.updatedAt ? `<small>수정 ${fmtTime(info.updatedAt)}</small>` : ''}</div>`;
}
const cardEls = new Map();
function renderFloorCards() {
  const box = $('#floorCards');
  const list = (S.data?.floors || []).slice(); // the 부서 · 층 tab lists everything; the floor pick only filters the office
  const keys = new Set(list.map((f) => f.key));
  for (const [k, c] of cardEls) if (!keys.has(k) && !S.editors.has(k)) { c.el.remove(); cardEls.delete(k); }
  list.forEach((f, i) => {
    let c = cardEls.get(f.key);
    if (!c) { const el = document.createElement('article'); el.className = 'card fcard'; el.dataset.key = f.key; c = { el, sig: '' }; cardEls.set(f.key, c); }
    if (!S.editors.has(f.key)) {
      const sig = JSON.stringify([f, S.recent, allEmployees().filter((e) => e.floorKey === f.key).length]);
      if (sig !== c.sig) { c.sig = sig; c.el.innerHTML = floorCardHtml(f); }
    }
    if (box.children[i] !== c.el) box.insertBefore(c.el, box.children[i] || null);
  });
  box.classList.toggle('empty', !list.length);
  if (!list.length) { if (!box.querySelector('.noflr')) box.insertAdjacentHTML('beforeend', '<p class="noflr">표시할 층이 없어요.</p>'); } else box.querySelector('.noflr')?.remove();
}
function editorHtml(f, ed) {
  return `<header><h3>${esc(f.name)}</h3><span class="kind">정보 등록</span></header>
  <label class="fld">소개<textarea rows="3" data-f="intro" maxlength="2000" placeholder="이 프로젝트는 무엇인가요?">${esc(ed.intro)}</textarea></label>
  <label class="fld">목표<textarea rows="3" data-f="goal" maxlength="2000" placeholder="이 프로젝트의 목표는 무엇인가요?">${esc(ed.goal)}</textarea></label>
  ${ed.conflict ? `<div class="conflict" role="alert"><b>다른 창에서 먼저 수정됨</b> — 덮어쓰지 않았어요. 현재 저장된 값:<dl><dt>소개</dt><dd>${esc(ed.conflict.intro || '소개 미등록')}</dd><dt>목표</dt><dd>${esc(ed.conflict.goal || '목표 미등록')}</dd></dl><button type="button" class="btn ghost" data-act="take-current" data-key="${esc(f.key)}">현재 값 불러와서 다시 편집</button></div>` : ''}
  ${ed.error ? `<p class="errtxt" role="alert">${esc(ed.error)}</p>` : ''}
  <div class="fact"><button type="button" class="btn" data-act="save-info" data-key="${esc(f.key)}" ${ed.saving ? 'disabled' : ''}>${ed.saving ? '저장 중…' : '저장'}</button><button type="button" class="btn ghost" data-act="cancel-info" data-key="${esc(f.key)}">취소</button></div>`;
}
function openEditor(key) {
  const f = floorsMap().get(key); if (!f) return;
  const ed = { intro: f.info?.intro || '', goal: f.info?.goal || '', base: f.info?.updatedAt || 0, saving: false, conflict: null, error: null };
  S.editors.set(key, ed);
  const c = cardEls.get(key); c.el.classList.add('editing'); c.el.innerHTML = editorHtml(f, ed);
  c.el.querySelector('textarea')?.focus();
}
function closeEditor(key) {
  S.editors.delete(key); const c = cardEls.get(key); if (c) { c.el.classList.remove('editing'); c.sig = ''; }
  renderFloorCards();
}
async function saveEditor(key) {
  const ed = S.editors.get(key); const c = cardEls.get(key); if (!ed || !c) return;
  ed.intro = c.el.querySelector('[data-f=intro]').value; ed.goal = c.el.querySelector('[data-f=goal]').value;
  ed.saving = true; ed.error = null; c.el.innerHTML = editorHtml(floorsMap().get(key) || { name: key, key }, ed);
  try {
    const res = await fetch(api('/api/projects/info'), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, intro: ed.intro, goal: ed.goal, baseUpdatedAt: ed.base }) });
    const body = await res.json().catch(() => ({}));
    if (res.status === 409) { ed.saving = false; ed.conflict = body.current || {}; ed.conflictAt = body.current?.updatedAt || 0; }
    else if (!res.ok || body.ok === false) { ed.saving = false; ed.error = body.error || `저장하지 못했어요 (${res.status})`; }
    else {
      const f = floorsMap().get(key); if (f) f.info = body.info || { intro: ed.intro, goal: ed.goal, updatedAt: Date.now() };
      S.editors.delete(key); c.el.classList.remove('editing'); c.sig = ''; toast('저장했어요'); renderFloorCards(); refreshState(); return;
    }
  } catch (err) { ed.saving = false; ed.error = `저장하지 못했어요: ${err.message}`; }
  c.el.innerHTML = editorHtml(floorsMap().get(key) || { name: key, key }, ed);
}

// ---- department cards (name/intro editor, same conflict UX as floors)
const deptCards = new Map(); const deptEditors = new Map();
function deptCardHtml(d) {
  const info = d.info || {}; const emps = new Map(allEmployees().map((x) => [x.id, x]));
  const pick = (id) => { const x = emps.get(id); return x ? `<button type="button" class="orgbtn" data-select="${esc(id)}" title="${esc(x.title)}">${esc(trunc(x.title, 18))}</button>` : ''; };
  const leads = leadIdsOf(d).map(pick).join(''); const mem = (d.memberIds || []).filter((id) => !leadIdsOf(d).includes(id));
  const nm = new Map(depts().map((x) => [x.id, x.name])); const links = S.data?.departmentLinks || [];
  const out = links.filter((l) => l.from === d.id).map((l) => `→ ${esc(nm.get(l.to) || l.to)} <small>${l.count}회 · ${rel(l.lastAt)}</small>`);
  const inn = links.filter((l) => l.to === d.id).map((l) => `← ${esc(nm.get(l.from) || l.from)} <small>${l.count}회 · ${rel(l.lastAt)}</small>`);
  return `<header><h3>${esc(d.name)}${deptCustom(d) ? ' <em class="ed" title="직접 지은 이름">✎</em>' : ''}</h3><span class="kind">${esc(floorName(d.floorKey))}</span><span class="cnt">${(d.memberIds || []).length}명</span></header>
  <p class="path" title="${esc(d.worktreePath || '')}">${d.branch ? `<code>${esc(d.branch)}</code> ` : ''}${esc(d.worktreePath || '')}</p>
  <dl><dt>지시 담당</dt><dd>${leads || '<span class="empty">없음</span>'}</dd>
  <dt>구성원</dt><dd>${mem.length ? `<span class="orglist">${mem.slice(0, 6).map(pick).join('')}${mem.length > 6 ? `<small>외 ${mem.length - 6}명</small>` : ''}</span>` : '<span class="empty">없음</span>'}</dd>
  ${out.length || inn.length ? `<dt>다른 부서와의 지시</dt><dd class="lk">${[...out, ...inn].map((x) => `<div>${x}</div>`).join('')}</dd>` : ''}
  <dt>소개</dt><dd class="${info.intro ? '' : 'empty'}">${info.intro ? esc(info.intro) : '소개 미등록'}</dd></dl>
  <div class="fact"><button type="button" class="btn ghost" data-dact="edit" data-key="${esc(d.key)}">이름·소개 편집</button><button type="button" class="btn ghost danger-text" data-dact="delete" data-key="${esc(d.key)}">부서 지우기…</button></div>`;
}
function deptEditorHtml(d, ed) {
  return `<header><h3>${esc(d.name)}</h3><span class="kind">이름·소개 편집</span></header>
  <label class="fld">이름<input type="text" data-f="name" maxlength="60" value="${esc(ed.name)}" placeholder="비우면 워크스페이스 이름을 써요"></label>
  <label class="fld">소개<textarea rows="3" data-f="intro" maxlength="2000" placeholder="이 부서는 무엇을 하나요?">${esc(ed.intro)}</textarea></label>
  ${ed.conflict ? `<div class="conflict" role="alert"><b>다른 창에서 먼저 수정됨</b> — 덮어쓰지 않았어요. 현재 저장된 값:<dl><dt>이름</dt><dd>${esc(ed.conflict.name || '(워크스페이스 이름)')}</dd><dt>소개</dt><dd>${esc(ed.conflict.intro || '소개 미등록')}</dd></dl><button type="button" class="btn ghost" data-dact="take" data-key="${esc(d.key)}">현재 값 불러와서 다시 편집</button></div>` : ''}
  ${ed.error ? `<p class="errtxt" role="alert">${esc(ed.error)}</p>` : ''}
  <div class="fact"><button type="button" class="btn" data-dact="save" data-key="${esc(d.key)}" ${ed.saving ? 'disabled' : ''}>${ed.saving ? '저장 중…' : '저장'}</button><button type="button" class="btn ghost" data-dact="cancel" data-key="${esc(d.key)}">취소</button></div>`;
}
const deptByKey = (k) => depts().find((d) => d.key === k);
function renderDeptCards() {
  const box = $('#deptCards'); const list = depts();
  $('#deptSec').hidden = !list.length && !deptEditors.size; box.hidden = $('#deptSec').hidden;
  const keys = new Set(list.map((d) => d.key));
  for (const [k, c] of deptCards) if (!keys.has(k) && !deptEditors.has(k)) { c.el.remove(); deptCards.delete(k); }
  list.sort((a, b) => (floorName(a.floorKey) || '').localeCompare(floorName(b.floorKey) || '', 'ko') || a.name.localeCompare(b.name, 'ko'));
  for (const h of $$('.fhead', box)) h.remove();
  list.forEach((d, i) => {
    let c = deptCards.get(d.key);
    if (!c) { const el = document.createElement('article'); el.className = 'card fcard dcard'; c = { el, sig: '' }; deptCards.set(d.key, c); }
    if (!deptEditors.has(d.key)) { const sig = JSON.stringify([d, S.data?.departmentLinks, allEmployees().map((e) => e.title), Math.floor(Date.now() / 30000)]); if (sig !== c.sig) { c.sig = sig; c.el.innerHTML = deptCardHtml(d); } }
    if (box.children[i] !== c.el) box.insertBefore(c.el, box.children[i] || null);
  });
  // floor headings (re-added each render; cards stay persistent so open editors keep their text)
  let prev = null;
  for (const d of list) { const f = floorName(d.floorKey) || '기타'; if (f !== prev) { const h = document.createElement('h3'); h.className = 'fhead'; h.textContent = `${f} 층`; box.insertBefore(h, deptCards.get(d.key).el); prev = f; } }
}
function openDeptEditor(key) {
  const d = deptByKey(key); if (!d) return;
  const ed = { name: d.nameSource === 'custom' ? d.name : (d.info?.name || ''), intro: d.info?.intro || '', base: d.info?.updatedAt || 0, saving: false, conflict: null, error: null };
  deptEditors.set(key, ed); const c = deptCards.get(key); c.el.classList.add('editing'); c.el.innerHTML = deptEditorHtml(d, ed); c.el.querySelector('input')?.focus();
}
function closeDeptEditor(key) { deptEditors.delete(key); const c = deptCards.get(key); if (c) { c.el.classList.remove('editing'); c.sig = ''; } renderDeptCards(); }
async function saveDeptEditor(key) {
  const ed = deptEditors.get(key); const c = deptCards.get(key); const d = deptByKey(key); if (!ed || !c || !d) return;
  ed.name = c.el.querySelector('[data-f=name]').value; ed.intro = c.el.querySelector('[data-f=intro]').value;
  ed.saving = true; ed.error = null; c.el.innerHTML = deptEditorHtml(d, ed);
  try {
    const res = await fetch(api('/api/departments/info'), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, name: ed.name, intro: ed.intro, baseUpdatedAt: ed.base }) });
    const body = await res.json().catch(() => ({}));
    if (res.status === 409) { ed.saving = false; ed.conflict = body.current || {}; }
    else if (!res.ok || body.ok === false) { ed.saving = false; ed.error = body.error || `저장하지 못했어요 (${res.status})`; }
    else { deptEditors.delete(key); c.el.classList.remove('editing'); c.sig = ''; toast('저장했어요'); renderDeptCards(); refreshState(); return; }
  } catch (err) { ed.saving = false; ed.error = `저장하지 못했어요: ${err.message}`; }
  c.el.innerHTML = deptEditorHtml(d, ed);
}

// ================= detail =================
function openDetail(id, fromKeyboard) {
  S.selectedId = id; S.lastFocus = id;
  if (S.decReturn && S.decReturn.emp !== id) S.decReturn = null;
  S.detail = { id, key: '' };
  layout(); renderOffice(); renderDetail(true); syncScreen();
  renderComposers();
  const act = document.activeElement; const typing = act && act !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(act.tagName) && !act.closest('#detail');
  const ct = S.panel?.comps?.panel?.text;
  if (!fromKeyboard && ct && !ct.disabled && !typing) ct.focus({ preventScroll: true }); else if (!typing) $('#detail h2')?.focus({ preventScroll: false });
}
function closeDetail(focusBack = true) {
  const id = S.selectedId; const side = decSideOn();
  S.selectedId = null; S.detail = { id: null, key: '' }; S.decSide = false; S.decReturn = null;
  layout(); renderOffice(); renderDetail(true); syncScreen(); renderComposers();
  if (side) { if (focusBack) $('#viewDecisions [data-dfrom]')?.focus(); } else if (focusBack && id) office.focusEmployee(id);
}
// the detail panel sits beside the office map, or — opened from a decision card (「올린 세션」) — beside that card
const decSideOn = () => S.view === 'decisions' && S.decSide;
function layout() {
  const side = decSideOn() && !!S.selectedId;
  const open = !!S.selectedId && (S.view === 'office' || side);
  const d = $('#detail'); const home = side ? $('#main') : $('#stage');
  if (d.parentElement !== home) home.appendChild(d);
  $('#main').classList.toggle('decside', side);
  $('#stage').classList.toggle('has-detail', open && !side); d.hidden = !open; fitDecBox(); fitDetail();
  requestAnimationFrame(() => office.relayout());
}
function linkHtml(label, href) {
  if (S.demo) return `<span class="link disabled" title="체험 모드에서는 실제 채팅을 열지 않아요">${esc(label)} <small>(체험 모드: 열 수 없음)</small></span>`;
  const h = safeHref(href);
  return h ? `<a class="link" href="${esc(h)}" rel="noopener">${esc(label)}</a>` : '';
}
const trunc = (t, n) => { const a = [...String(t ?? '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
function orgHtml(e) {
  const o = e.org;
  if (!o) return '<section><h3>조직</h3><p class="muted">조직 정보가 없어요.</p></section>';
  const d = deptIndex().get(e.id); const emps = new Map(allEmployees().map((x) => [x.id, x]));
  const pick = (id) => { const x = emps.get(id); return x ? `<button type="button" class="orgbtn" data-select="${esc(id)}" title="${esc(x.title)}">${esc(trunc(x.title, 24))}</button>` : `<span class="muted">${esc(String(id).slice(0, 8))} (표시 범위 밖)</span>`; };
  const isLead = d && leadIdsOf(d).includes(e.id);
  const interns = Array.isArray(o.interns) ? o.interns : [];
  return `<section><h3>조직</h3><dl class="kv">
    <dt>부서</dt><dd>${d ? `${esc(d.name)}${d.branch ? ` <code>${esc(d.branch)}</code>` : ''}${isLead ? ' <span class="tag">지시 담당</span>' : ''}` : '<span class="muted">소속 미확인</span>'}</dd>
    <dt>상위</dt><dd>${o.parentId ? pick(o.parentId) : '<span class="muted">없음</span>'}</dd>
    <dt>하위</dt><dd>${(o.childIds || []).length ? `<span class="orglist">${o.childIds.map(pick).join('')}</span>` : '<span class="muted">없음</span>'}</dd>
    <dt>마지막 지시</dt><dd>${o.lastInstructionAt ? `${fmtTime(o.lastInstructionAt)} (${rel(o.lastInstructionAt)})${o.lastInstructionPreview ? `<p class="preview">${esc(trunc(o.lastInstructionPreview, 200))}</p>` : ''}` : '<span class="muted">기록 없음</span>'}</dd>
    <dt>인턴</dt><dd>${interns.length ? `<ul class="interns">${interns.map((i) => `<li>${i.doneAt ? '✓ ' : ''}<b>${esc(i.description || '(설명 없음)')}</b>${i.subagentType ? ` <code>${esc(i.subagentType)}</code>` : ''}${i.startedAt ? ` <small>${rel(i.startedAt)} 시작</small>` : ''}</li>`).join('')}</ul>` : '<span class="muted">실행 중인 인턴 없음</span>'}</dd></dl></section>`;
}
// ---- chat / screen panel (persistent element: re-rendering the detail must not wipe scroll or focus)
const KEYS = [['enter', 'Enter'], ['esc', 'Esc'], ['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→'], ['tab', 'Tab'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['ctrl-c', 'Ctrl+C']];
function destroyPanel() { stopPolling(); S.panel = null; }
const nearBottom = (box) => box.scrollHeight - box.scrollTop - box.clientHeight < 60;
// at the bottom, new messages pull the view down — unless a reply is being typed: then the view stays and the pill offers them
const follow = (v) => v.stick && !Object.values(S.panel?.comps || {}).some((c) => c.text.value.trim());
function makeView(box, pill) {
  const v = { box, pill, stick: true, top: 0, sig: '', count: 0, msgs: [] };
  box.addEventListener('scroll', () => { if (!box.clientHeight) return; v.top = box.scrollTop; v.stick = nearBottom(box); if (pill && box.scrollHeight - box.scrollTop - box.clientHeight < 5) pill.hidden = true; });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (follow(v) && box.clientHeight) box.scrollTop = box.scrollHeight; }).observe(box);
  pill?.addEventListener('click', () => { v.stick = true; box.scrollTop = box.scrollHeight; pill.hidden = true; });
  return v;
}
function restoreScroll(v) { if (!v.box.clientHeight) return; v.box.scrollTop = follow(v) ? v.box.scrollHeight : v.top; }
function buildPanel(e) {
  const el = document.createElement('div'); el.className = 'pnl';
  el.innerHTML = `<div class="tabs" role="tablist" aria-label="상세 보기"><button type="button" role="tab" data-tab="chat">대화</button><button type="button" role="tab" data-tab="screen">화면</button><button type="button" role="tab" data-tab="info">정보</button></div>
  <div class="chatwrap" data-p="chatwrap"><div class="chat" data-p="chat" aria-live="polite"></div><button type="button" class="newpill" data-p="pill" hidden>새 메시지 ↓</button></div>
  <div data-p="screenv" hidden><div class="scrhead"><h3>현재 화면</h3><button type="button" class="refresh" data-p="refresh" aria-label="화면 새로고침" title="새로고침">↻</button></div>
  <pre class="screen" data-p="screen" tabindex="0" aria-label="터미널 현재 화면"></pre>
  <div class="keys" data-p="keys" role="group" aria-label="특수 키">${KEYS.map(([k, l, off]) => `<button type="button" data-key="${k}" ${off ? 'disabled' : ''}>${l}</button>`).join('')}</div></div>
  <div class="infov" data-p="info" hidden></div>
  <div data-p="approval" hidden></div>
  <div data-p="comp">${compHtml()}</div>
  <p class="errtxt" data-p="err" role="alert" hidden></p>`;
  const q = (n) => el.querySelector(`[data-p=${n}]`);
  const P = { el, empId: e.id, demo: S.demo, q, busy: false, timer: null, lines: null, loading: false, chat: null, chatErr: null, chatLoading: false, tab: 'chat', screenTop: 0, expanded: new Set(), pinned: new Set(), views: {} };
  P.views.panel = makeView(q('chat'), q('pill'));
  P.comps = { panel: wireComposer(q('comp'), () => P.empId) };
  q('screen').addEventListener('scroll', () => { if (q('screen').clientHeight) P.screenTop = q('screen').scrollTop; });
  el.addEventListener('keydown', (ev) => { if (ev.target.closest('[data-p=approval]')) boxKey(ev, P); });
  el.addEventListener('submit', async (ev) => { // menu search box: type the text into the open menu
    const f = ev.target.closest('.apprtype'); if (!f) return; ev.preventDefault();
    const inp = f.querySelector('[data-atype]'); const text = inp.value; if (!text || S.demo) return;
    try { await post('/api/type', { employeeId: P.empId, text }); inp.value = ''; setTimeout(fetchScreen, 80); }
    catch (err) { showErr(`입력하지 못했어요: ${err.message}`); }
  });
  el.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-tab]'); if (t) { P.tab = t.dataset.tab; P.readKey = null; syncTabs(); if (P.tab === 'screen') fetchScreen(); return; }
    if (chatAction(ev)) return;
    if (ev.target.closest('[data-p=refresh]')) { fetchScreen(); return; }
    const a = ev.target.closest('[data-akey]'); if (a) { answerKey(P.empId, a.dataset.akey); return; }
    const mv = ev.target.closest('[data-amove]'); if (mv) { moveCursor(P.empId, Number(mv.dataset.amove)); return; }
    const sv = ev.target.closest('[data-aslide]'); if (sv) { stepKeys(P.empId, Number(sv.dataset.aslide), 'right', 'left'); return; }
    const b = ev.target.closest('[data-key]'); if (!b || b.disabled) return;
    if (b.dataset.key === 'ctrl-c' && !confirm('이 세션에 Ctrl+C 를 보낼까요? 실행 중인 작업이 중단될 수 있어요.')) return;
    answerKey(P.empId, b.dataset.key);
  });
  return P;
}
function syncTabs() {
  const P = S.panel; if (!P) return;
  P.el.querySelectorAll('[data-tab]').forEach((b) => { b.setAttribute('aria-selected', b.dataset.tab === P.tab); b.classList.toggle('on', b.dataset.tab === P.tab); });
  P.q('chatwrap').hidden = P.tab !== 'chat'; P.q('comp').hidden = P.tab !== 'chat'; P.q('screenv').hidden = P.tab !== 'screen'; P.q('info').hidden = P.tab !== 'info';
  syncDisabled(); renderChat(false); renderScreen(true);
  if (P.tab === 'chat') { restoreScroll(P.views.panel); P.comps.panel.grow(); markReadIfViewing(); }
  if (P.tab === 'screen') P.q('screen').scrollTop = P.screenTop;
}
// messenger-style: looking at the 대화 tab of a finished employee marks the latest report 봤음 (the inbox can set it back to 안 봄)
function markReadIfViewing() {
  const P = S.panel; if (!P || P.demo || P.tab !== 'chat' || document.visibilityState !== 'visible') return;
  const e = empById(P.empId); if (!e || !hasUnread(e) || P.readKey === `${e.id}:${e.lastEventAt}`) return;
  P.readKey = `${e.id}:${e.lastEventAt}`; // once per report: marking it 안 봄 again in the inbox must stick while this panel stays open
  S.acks[`${e.id}:${e.lastEventAt}`] = Date.now(); saveAcks();
  setTimeout(() => { renderAll(true); renderChat(true, 'bottom'); }, 0);
}
function syncDisabled() {
  const P = S.panel; if (!P) return; const off = P.busy || P.demo;
  P.el.querySelectorAll('[data-key],[data-akey],[data-amove],[data-aslide]').forEach((b) => { b.disabled = off || KEYS.find((k) => k[0] === b.dataset.key)?.[2] === 'x'; });
  P.q('refresh').disabled = P.demo;
}
// renderDetail replaces #detail's innerHTML, which detaches this element and resets every scrollTop to 0,
// so scroll positions are tracked by scroll listeners (view.top / view.stick / P.screenTop) and restored here.
function mountPanel(e, hadFocus, infoHtml) {
  if (!S.panel || S.panel.empId !== e.id || S.panel.demo !== S.demo) { destroyPanel(); S.panel = buildPanel(e); }
  const P = S.panel; const host = $('#sendHost'); if (!host) return;
  host.appendChild(P.el); P.q('info').innerHTML = infoHtml || ''; syncTabs(); renderApproval(P);
  for (const c of Object.values(P.comps)) { if (c.text !== document.activeElement) c.load(); c.render(); }
  if (hadFocus && P.el.contains(hadFocus.el)) { hadFocus.el.focus(); if (hadFocus.s != null) try { hadFocus.el.setSelectionRange(hadFocus.s, hadFocus.e); } catch { /* not a text field */ } }
}
const empById = (id) => allEmployees().find((x) => x.id === id);
// context usage: a reading parsed from the terminal footer (exact, only while the screen is being polled) beats the transcript estimate
function ctxOf(e) {
  if (!e || e.state === 'offline') return null;
  const sc = S.screenCtx.get(e.id);
  if (sc && Date.now() - sc.at < 20000 && Number.isInteger(sc.pct)) return { ...(e.context || {}), pct: sc.pct, source: 'screen', estimated: false };
  return e.context || null;
}
// Claude Code/Codex fire no Stop hook after an Esc interrupt, so the state stays 'working': hide ■ 중단 until the next event arrives
const canStop = (e) => !!e && !S.demo && e.state === 'working' && S.interrupted.get(e.id) !== e.lastEventAt;
const ctxLv = (pct) => (pct > 80 ? 'hi' : pct >= 60 ? 'mid' : 'lo');
const kfmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M` : `${Math.round(n / 1000)}k`);
function ctxTip(c) {
  const src = c.source === 'screen' ? '화면에서 읽은 값' : c.estimated ? '추정 창 크기' : 'Codex 기록';
  return c.usedTokens && c.windowTokens && c.source !== 'screen' ? `${kfmt(c.usedTokens)} / ${kfmt(c.windowTokens)} (${src})` : `문맥 ${c.pct}% 사용 (${src})`;
}
// "claude-opus-5-5" -> "Opus 5.5", Codex ids stay as they are; effort appended ("Opus 5.5 · medium")
function runLabel(r) {
  const m = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(r.model || '');
  const name = m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}` : r.model;
  return r.effort ? `${name} · ${r.effort}` : name;
}
function ctxGaugeHtml(e) {
  const c = ctxOf(e); if (!c) return '';
  const lit = Math.max(c.pct > 0 ? 1 : 0, Math.ceil(c.pct / 20));
  return `<span class="ctxg" data-lv="${ctxLv(c.pct)}" title="${esc(ctxTip(c))}" aria-label="문맥 사용량 ${c.pct}%">ctx <span class="segs">${[0, 1, 2, 3, 4].map((i) => `<i${i < lit ? ' class="on"' : ''}></i>`).join('')}</span> <b>${c.pct}%</b></span>`;
}
const COLLAPSE_LINES = 25;
const mkey = (m, i) => `${m.role}:${m.at || i}`;
function msgHtml(P, m, i, latest, extra = '') {
  const lines = String(m.text || '').split('\n').length;
  const key = mkey(m, i);
  const collapsible = !latest && lines > COLLAPSE_LINES; const open = !collapsible || P.expanded.has(key);
  const more = collapsible ? `<button type="button" class="more" data-more="${esc(key)}">${open ? '접기' : `더 보기 (${lines}줄)`}</button>` : '';
  if (m.role === 'peer') { // folded by default: sender only, click to read
    const show = P.expanded.has(key);
    return `<div class="msg peer" data-mk="${esc(key)}"><button type="button" class="peerhd" data-more="${esc(key)}" aria-expanded="${show}">${show ? '▾' : '▸'} ↘ ${esc(m.from || '다른 세션')} 세션이 보낸 메시지 <span>${show ? '접기' : `펼치기 · ${lines}줄`}</span></button>${show ? `<div class="bub">${esc(m.text).replace(/\n/g, '<br>')}</div>` : ''}<small>${fmtTime(m.at)}</small></div>`;
  }
  if (m.role === 'user') return `<div class="msg me" data-mk="${esc(key)}"><div class="bub${open ? '' : ' clipped'}">${esc(m.displayText ?? m.text).replace(/\n/g, '<br>')}</div>${more}<small>${fmtTime(m.at)}${m.queued && !extra ? ' · 작업 중에 보냄 · 대기열' : ''}${extra}</small></div>`;
  return `<article class="msg ai" data-mk="${esc(key)}"><div class="amsg"><div class="clip${open ? '' : ' clipped'}">${renderMarkdown(m.text)}</div>${more}<div class="mmeta"><time>${fmtTime(m.at)}</time><button type="button" class="cp" data-cp="${i}" title="원문 마크다운 복사">복사</button></div></div></article>`;
}
// progress notes written before a tool call (m.mid) fold into a toggle; every real answer (turn-ending text) stays visible, however many a turn has
function midFolded(P, msgs) {
  const isMid = (i) => msgs[i].role === 'assistant' && msgs[i].mid && i < msgs.length - 1 && !P.pinned.has(mkey(msgs[i], i)); // the newest message is never folded
  let h = '';
  for (let i = 0; i < msgs.length; i++) {
    if (isMid(i)) {
      let j = i; while (j + 1 < msgs.length && isMid(j + 1)) j++;
      const k = `mid:${msgs[i].at || i}`; const open = P.expanded.has(k);
      h += `<button type="button" class="midtog" data-more="${esc(k)}" aria-expanded="${open}">중간 메시지 ${j - i + 1}개 ${open ? '접기' : '보기'}</button>`;
      if (open) for (let x = i; x <= j; x++) h += msgHtml(P, msgs[x], x, false);
      i = j;
    } else h += msgHtml(P, msgs[i], i, i === msgs.length - 1 || P.pinned.has(mkey(msgs[i], i)));
  }
  return h;
}
// mode: undefined = normal refresh, 'bottom' = user just sent (always jump to bottom), 'keep' = re-render in place (expand/collapse)
function renderChat(force, mode) {
  const P = S.panel; if (!P) return;
  if (P.tab === 'chat') renderChatView(P, P.views.panel, force, mode);
}
function renderChatView(P, v, force, mode) {
  const box = v.box; const id = P.empId; const e = empById(id);
  if (P.demo) { box.innerHTML = '<p class="muted pad">체험 모드에서는 실제 대화를 읽지 않아요.</p>'; return; }
  const msgs = (P.chat || []).slice();
  // optimistic bubbles stay until the transcript has the same text within ±60s of the send (queued prompts show up late), or 2 minutes
  let pend = S.pending.get(id) || [];
  // match by order, not text: Claude rewrites what it logs (image paths become attachments, pastes get wrapped), so the
  // k-th user line logged since the first pending send is the k-th pending bubble. Text match stays for queued prompts.
  pend = pend.filter((p) => Date.now() - p.at < 120000 && !msgs.some((m) => m.role === 'user' && m.text.trim() === p.text.trim() && Math.abs((m.at || 0) - p.at) <= 60000));
  if (pend.length) { const t0 = Math.min(...pend.map((p) => p.at)) - 1500; const k = msgs.filter((m) => m.role === 'user' && !m.queued && (m.at || 0) >= t0).length; pend = pend.sort((a, b) => a.at - b.at).slice(k); }
  if (pend.length) S.pending.set(id, pend); else S.pending.delete(id);
  const sentAt = S.awaiting.get(id);
  // done waiting: an answer came, the turn stopped, or it was interrupted (Esc fires no Stop and may leave no answer).
  // The interrupt must belong to this send: an older one is still flagged until the server sees the new prompt.
  if (sentAt && (msgs.some((m) => m.role === 'assistant' && (m.at || 0) > sentAt) || (e && e.lastEventType === 'Stop' && e.lastEventAt > sentAt) || (e && e.interrupted && e.state !== 'working' && e.lastEventAt >= sentAt - 2000))) S.awaiting.delete(id);
  const working = S.awaiting.has(id) || e?.state === 'working';
  const runI = (e?.org?.interns || []).filter((x) => !x.doneAt);
  const sig = JSON.stringify([msgs.map((m) => [m.role, m.at, m.text.length, !!m.queued]), pend.map((p) => p.at), working, P.chatErr, P.chat == null, [...P.expanded], runI.map((x) => x.id)]);
  if (mode === 'bottom') v.stick = true;
  // the user is reading above: the answer that was newest must not fold or clip when something new arrives under it
  const prev = v.msgs[v.msgs.length - 1];
  const arrived = !!(prev && msgs.length && mkey(prev, v.msgs.length - 1) !== mkey(msgs[msgs.length - 1], msgs.length - 1));
  if (!force && sig === v.sig) return;
  if (arrived && !follow(v)) P.pinned.add(mkey(prev, v.msgs.length - 1));
  const count = msgs.length + pend.length; const grew = v.sig !== '' && (count > v.count || sig !== v.sig);
  v.sig = sig; v.count = count; v.msgs = msgs;
  const live = box.clientHeight > 0;
  const stick = mode === 'keep' ? false : mode === 'bottom' || follow(v); const top = mode === 'keep' && live ? box.scrollTop : v.top;
  // reading older messages: remember the first visible one and where it sat, so changes above it cannot push the view
  let anchor = null;
  // the panel may have just been re-attached with scrollTop reset to 0: put it back where the user was before measuring,
  // or the anchor would be the first message and the view would stick to the top
  if (live && !stick) { if (Math.abs(box.scrollTop - top) > 1) box.scrollTop = top; const bt = box.getBoundingClientRect().top; const el = [...box.querySelectorAll('[data-mk]')].find((x) => x.getBoundingClientRect().bottom > bt); if (el) anchor = { mk: el.dataset.mk, off: el.getBoundingClientRect().top - bt }; }
  box.innerHTML = (P.chatErr ? `<p class="errtxt">대화를 읽지 못했어요: ${esc(P.chatErr)}</p>` : '') +
    (P.chat == null && !P.chatErr ? '<p class="muted pad">불러오는 중…</p>' : !msgs.length && !pend.length ? '<p class="muted pad">표시할 대화가 없어요.</p>' : '') +
    midFolded(P, msgs) + pend.map((p, i) => msgHtml(P, p, -1 - i, true, p.queued ? ' · 전송됨 · 대기열에 들어가요 — 지금 작업이 끝나면 읽어요' : ' · 전송됨')).join('') +
    (working ? '<div class="msg ai"><div class="bub typing" aria-label="작업 중">작업 중<span>.</span><span>.</span><span>.</span></div></div>' : '') +
    (runI.length ? `<div class="subchip" title="${esc(runI.map((x) => x.description || '(설명 없음)').join('\n'))}">🐥 인턴 ${runI.length}명 작업 중 · ${esc(trunc(runI[0].description || '(설명 없음)', 30))}${runI.length > 1 ? ` 외 ${runI.length - 1}` : ''}</div>` : '');
  if (!live) return; // hidden: restoreScroll() runs when it is shown again
  if (stick) { box.scrollTop = box.scrollHeight; v.stick = true; if (v.pill) v.pill.hidden = true; }
  else {
    box.scrollTop = top;
    const el = anchor && box.querySelector(`[data-mk="${CSS.escape(anchor.mk)}"]`);
    if (el) box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - anchor.off;
    v.top = box.scrollTop; v.stick = nearBottom(box); if (grew && !stick && mode !== 'keep' && v.pill) v.pill.hidden = false; }
}
// expand/collapse, copy (shared by the panel and the big-chat modal)
function chatAction(ev) {
  const P = S.panel; if (!P) return false;
  const more = ev.target.closest('[data-more]'); if (more) { const k = more.dataset.more; if (P.expanded.has(k)) P.expanded.delete(k); else P.expanded.add(k); renderChat(true, 'keep'); return true; }
  const cp = ev.target.closest('[data-cp]');
  if (cp) {
    const v = P.views.panel; const m = v?.msgs[Number(cp.dataset.cp)];
    if (m) navigator.clipboard.writeText(m.text).then(() => { cp.textContent = '복사됨'; setTimeout(() => { cp.textContent = '복사'; }, 1200); }, () => toast('복사하지 못했어요'));
    return true;
  }
  return false;
}
async function fetchChat() {
  const P = S.panel; if (!P || P.demo || !S.selectedId || P.chatLoading) return;
  P.chatLoading = true;
  try {
    const res = await fetch(api('/api/chat', { id: P.empId })); const b = await res.json().catch(() => ({}));
    if (S.panel !== P) return;
    if (!res.ok || b.ok === false) P.chatErr = b.error || res.status; else { P.chatErr = null; P.chat = b.messages || []; }
  } catch (err) { if (S.panel !== P) return; P.chatErr = err.message; }
  finally { P.chatLoading = false; }
  renderChat(false);
}
function renderScreen(keepPos) {
  const P = S.panel; if (!P || P.tab !== 'screen') return; const scr = P.q('screen');
  if (P.demo) { scr.innerHTML = '<span class="muted">체험 모드에서는 실제 화면을 읽지 않아요.</span>'; return; }
  const near = !keepPos && scr.scrollHeight - scr.scrollTop - scr.clientHeight < 40;
  const txt = P.screenErr ? `화면을 읽지 못했어요: ${P.screenErr}` : P.lines == null ? '불러오는 중…' : P.lines.join('\n') || '(빈 화면)';
  if (scr.textContent !== txt) { scr.textContent = txt; if (near || P.first !== true) { scr.scrollTop = scr.scrollHeight; P.first = true; } }
}
async function fetchScreen() {
  const P = S.panel; if (!P || P.demo || !S.selectedId || P.loading) return;
  P.loading = true;
  try {
    const res = await fetch(api('/api/screen', { id: P.empId })); const b = await res.json().catch(() => ({}));
    if (S.panel !== P) return;
    if (!res.ok || b.ok === false) { P.screenErr = b.error || res.status; } else {
      if (b.context || b.model) S.screenCtx.set(P.empId, { pct: b.context?.pct, model: b.model, at: Date.now() });
      else if (Date.now() - (S.screenCtx.get(P.empId)?.at || 0) >= 20000) S.screenCtx.delete(P.empId);
      P.screenErr = null; P.lines = b.lines || []; S.screens.set(P.empId, { lines: P.lines, at: Date.now() });
    }
  } catch (err) { if (S.panel !== P) return; P.screenErr = err.message; }
  finally { P.loading = false; }
  renderScreen(false); renderApproval(P); if (S.selectedId === P.empId) renderDetail(false);
}
function stopPolling() { if (S.panel?.timer) { clearInterval(S.panel.timer); S.panel.timer = null; } }
function syncScreen() {
  const P = S.panel;
  if (!P || !S.selectedId || !(S.view === 'office' || decSideOn()) || S.demo) { stopPolling(); return; }
  if (!P.timer) {
    // screen reads are ~2ms now (host-service snapshot): the screen/menus refresh every 0.7s, the chat every ~2.8s
    let n = 0;
    // the screen is also read every ~2.8s anyway, so a menu/panel opened in Superset itself (e.g. /usage typed there) shows up too
    const tick = () => { const k = n++ % 4; if (k === 0) fetchChat(); if (k === 2 || P.tab === 'screen' || empById(P.empId)?.state === 'approval' || P.menuUntil > Date.now() || menuOpen(P.lines)) fetchScreen(); };
    tick(); P.timer = setInterval(() => { if (document.visibilityState === 'visible') tick(); }, 700);
  }
  renderApproval(P);
}

// ---- approval choices (parsed from the screen text)
function parseChoices(lines) {
  const tail = (lines || []).slice(-30); const found = new Map(); let last = null;
  for (const l of tail) {
    const m = /^(\s*)([›>❯▶●○◉*↑↓]?)\s*(\d{1,2})[.)]\s+(.{1,120})$/.exec(l);
    if (m) { last = { n: m[3], label: m[4].trim().replace(/\s{2,}/g, ' — '), selected: !!m[2] && !'*↑↓'.includes(m[2]), indent: l.indexOf(m[4]) }; found.set(m[3], last); continue; }
    // an option wrapped onto the next line(s): indented at least as far as its label
    if (last && l.trim() && l.search(/\S/) >= last.indent && !/Esc to|Tab to/i.test(l)) last.label += ' ' + l.trim(); else last = null;
  }
  const arr = [...found.values()].sort((a, b) => a.n - b.n);
  return arr.length >= 2 || (arr.length === 1 && arr[0].n === '1') ? arr : [];
}
// the dialog = from the last solid rule above the options down to the bottom; the question is the last line ending in '?' above option 1
function approvalView(lines) {
  const L = lines || []; const o1 = L.findLastIndex((l) => /^\s*[›>❯▶●○◉*]?\s*1[.)]\s/.test(l));
  let start = Math.max(0, L.length - 12), question = '';
  if (o1 >= 0) {
    const rule = L.slice(0, o1).findLastIndex((l) => /^\s*─{8,}\s*$/.test(l)); if (rule >= 0 && o1 - rule <= 40) start = rule + 1;
    const qi = L.slice(start, o1).findLastIndex((l) => /\?\s*$/.test(l)); if (qi >= 0) question = L[start + qi].trim();
  } else { const top = L.findLastIndex((l) => /^\s*▔{8,}\s*$/.test(l)); if (top >= 0 && panelOpen(L)) start = top + 1; } // the whole settings panel
  return { raw: L.slice(start).join('\n'), question };
}
// a Claude permission dialog, in plain words: what kind of request, Claude's own note, the command/file (between ╌ rules), the question
// measured layout: "─── / Bash command / [Tip: …] / <description> / ╌╌╌ / <command> / ╌╌╌ / Do you want to proceed? / ❯ 1. Yes …"
const DLG_KIND = [[/^bash command/i, '명령 실행'], [/^create file/i, '새 파일 만들기'], [/^edit file|^edit notebook/i, '파일 고치기'], [/^(read file|read)$/i, '파일 읽기'], [/^fetch/i, '웹 페이지 가져오기'], [/^web ?search/i, '웹 검색'], [/^(tool use|mcp)/i, '외부 도구 사용'], [/^(delete|remove) file/i, '파일 지우기']];
function parseDialog(lines) {
  const L = lines || []; const o1 = L.findLastIndex((l) => /^\s*[›>❯▶●○◉*]?\s*1[.)]\s/.test(l)); if (o1 < 0) return null;
  const rule = L.slice(0, o1).findLastIndex((l) => /^\s*─{8,}\s*$/.test(l)); if (rule < 0 || o1 - rule > 60) return null;
  const D = L.slice(rule + 1, o1); const qi = D.findLastIndex((l) => /\?\s*$/.test(l)); if (qi < 0) return null;
  const titleI = D.findIndex((l) => l.trim()); if (titleI < 0 || titleI >= qi) return null;
  const titleEn = D[titleI].trim(); const kind = DLG_KIND.find(([re]) => re.test(titleEn))?.[1] || '';
  const dash = (l) => /^\s*╌{8,}\s*$/.test(l); const d1 = D.findIndex(dash); const d2 = D.findLastIndex(dash);
  const note = (a, b) => D.slice(a, b).map((l) => l.trim()).filter((l) => l && !/^Tip:/i.test(l));
  const body = d1 >= 0 && d2 > d1 ? D.slice(d1 + 1, d2).map((l) => l.replace(/^ /, '')).join('\n').replace(/^\n+|\s+$/g, '') : '';
  const desc = d1 >= 0 && d1 < qi ? [...note(titleI + 1, d1), ...note(d2 + 1, qi)] : note(titleI + 1, qi);
  const q = D[qi].trim(); let m;
  const qKo = /^do you want to proceed\?$/i.test(q) ? '진행할까요?' : (m = /^do you want to create (.+)\?$/i.exec(q)) ? `${m[1]} 파일을 만들까요?` : (m = /^do you want to make this edit to (.+)\?$/i.exec(q)) ? `${m[1]} 파일을 이렇게 고칠까요?` : (m = /^do you want to (?:allow|let) .*?(fetch|read|use|run)/i.exec(q)) ? '허락할까요?' : '';
  const isPath = (l) => /^[~.\w-]*\/\S*$/.test(l); // the file a Create/Edit dialog is about
  return { kind, titleEn, files: desc.filter(isPath), desc: desc.filter((l) => !isPath(l)), body, question: q, questionKo: qKo };
}
// a permission option -> what pressing it means, in Korean (the English original stays under it)
function optionKo(label) {
  const t = label.replace(/\s+/g, ' ').trim(); let m;
  if (/^yes$/i.test(t)) return '허락 — 이번 한 번만';
  if (/^no\b/i.test(t)) return /tell claude/i.test(t) ? '거절 — Claude에게 다르게 하라고 말하기' : '거절';
  if (/switch to auto mode/i.test(t)) return '허락 + 자동 모드로 바꾸기 (이후 결재는 Claude가 스스로 판단)';
  if (/accept edits/i.test(t)) return '허락 + 이 세션 동안 파일 수정은 묻지 않기';
  if ((m = /^yes, (?:and )?(?:always allow|don't ask again for) (.+?)(?: from this project| for this session)?$/i.exec(t))) return `허락 + 앞으로 묻지 않기: ${m[1].replace(/^access to /i, '')}${/from this project/i.test(t) ? ' (이 프로젝트)' : /for this session/i.test(t) ? ' (이 세션)' : ''}`;
  if (/^yes\b/i.test(t)) return '허락 — ' + t.replace(/^yes,?\s*(and\s*)?/i, '');
  return '';
}
// a ←/→ slider (Claude /effort): a line with the ▲ marker and the level names right under it
function parseSlider(lines) {
  const L = lines || []; const i = L.findLastIndex((l) => l.includes('▲')); if (i < 0 || i + 1 >= L.length) return null;
  const caret = [...L[i]].indexOf('▲'); const row = [...L[i + 1]];
  const levels = []; let w = '';
  row.forEach((ch, k) => { if (/[a-z]/i.test(ch)) { if (!w) levels.push({ start: k }); w += ch; } else if (w) { levels[levels.length - 1].name = w; levels[levels.length - 1].end = k; w = ''; } });
  if (w) { levels[levels.length - 1].name = w; levels[levels.length - 1].end = row.length; }
  const lv = []; for (const x of levels) { if (!/^[a-z]+$/.test(x.name) || (lv.length && x.start - lv[lv.length - 1].end > 12)) break; lv.push(x); } // stop at "Tab to toggle"
  if (lv.length < 2) return null;
  let cur = 0, best = Infinity; lv.forEach((x, k) => { const d = Math.abs((x.start + x.end - 1) / 2 - caret); if (d < best) { best = d; cur = k; } });
  const extra = L[i].replace(/[─━▲\s]+/, ' ').trim().replace(/\s{2,}/g, ' '); const note = (L[i + 2] || '').trim();
  return { levels: lv.map((x) => x.name), cur, extra: extra.replace(/^[─━▲\s]+/, ''), note: /to |·/.test(note) ? '' : note };
}
function approvalHtml(id, lines, attrs) {
  const ch = parseChoices(lines); const v = approvalView(lines); const hints = parseHints(lines); const sl = ch.length ? null : parseSlider(lines);
  const dlg = ch.length ? parseDialog(lines) : null; const panel = !ch.length && !sl && panelOpen(lines || []);
  const rich = hints.some((h) => ['s', 'left', 'right', 'space'].includes(h.key));
  const typeable = /type to (filter|search)|to search\b|search ·|^\s*search\b/im.test((lines || []).slice(-6).join('\n'));
  // always offer ↑ ↓ Enter Esc; the footer adds the menu's own keys with their meaning
  const keys = [...hints]; for (const k of panel ? ['left', 'right', 'up', 'down', 'esc'] : ['up', 'down', 'enter', 'esc']) if (!keys.some((h) => h.key === k)) keys.push({ key: k, label: { up: '↑', down: '↓', enter: 'Enter', esc: panel ? 'Esc 닫기' : 'Esc 취소', left: '← 탭', right: '탭 →' }[k] });
  return `<div class="appr${panel ? ' panel' : ''}"><b>${dlg ? '결재' : panel ? '설정 창' : '선택지'}</b> <small>— ${dlg ? '무엇을 허락할지 읽고 버튼을 누르세요.' : panel ? '← → 로 탭(Status·Config·Usage·Stats)을 바꾸고, ↑↓ 로 내려 보고, Esc 로 닫아요.' : '↑↓ 로 고르고 Enter, 또는 버튼을 누르세요.'}</small>
    ${sl ? `<div class="slider" role="radiogroup" aria-label="단계">${sl.levels.map((n, i) => `<button type="button" class="btn ${i === sl.cur ? 'cur' : 'ghost'}" data-aslide="${i - sl.cur}" aria-checked="${i === sl.cur}" role="radio" ${attrs}>${esc(n)}</button>`).join('')}</div>${sl.note || sl.extra ? `<p class="slnote">${esc([sl.note, sl.extra].filter(Boolean).join(' · '))}</p>` : ''}` : ''}
    ${dlg ? '' : ch.length || sl ? `<details class="apprmore"><summary>화면 원문 보기</summary><pre class="apprraw">${esc(v.raw)}</pre></details>` : `<pre class="apprraw">${v.raw ? esc(v.raw) : '화면을 불러오는 중…'}</pre>`}
    ${dlg ? `<div class="dlg"><p class="dlgkind"><b>${esc(dlg.kind || dlg.titleEn)}</b> 허락 요청${dlg.kind ? ` <small>${esc(dlg.titleEn)}</small>` : ''}</p>
      ${dlg.files.length ? `<p class="dlgdesc"><small>파일</small> <code>${esc(dlg.files.join(' '))}</code></p>` : ''}
      ${dlg.desc.length ? `<p class="dlgdesc"><small>Claude 설명</small> ${esc(dlg.desc.join(' '))}</p>` : ''}
      ${dlg.body ? `<pre class="dlgbody">${esc(dlg.body)}</pre>` : ''}
      <p class="apprq">${esc(dlg.questionKo || dlg.question)}${dlg.questionKo ? ` <small>${esc(dlg.question)}</small>` : ''}</p></div>`
    : v.question ? `<p class="apprq">${esc(v.question)}</p>` : ''}
    ${ch.length ? `<div class="apprbtns${dlg ? ' dlgopts' : ''}">${ch.map((c) => { const ko = dlg ? optionKo(c.label) : ''; return `<button type="button" class="btn ghost${c.selected ? ' cur' : ''}" ${rich ? `data-amove="${esc(c.n)}"` : `data-akey="${esc(c.n)}"`} title="${esc(c.label)}" ${attrs}>${c.selected ? '› ' : ''}${esc(c.n)}. ${ko ? `${esc(ko)}<small>${esc(c.label)}</small>` : esc(c.label)}</button>`; }).join('')}</div>` : ''}
    ${typeable ? `<form class="apprtype" ${attrs}><input data-atype autocomplete="off" spellcheck="false" placeholder="검색어 — 메뉴에 바로 입력돼요 (Enter 는 보내지 않음)" aria-label="메뉴 검색어"><button type="submit" class="btn ghost small">입력</button><button type="button" class="btn ghost small" data-akey="backspace" title="한 글자 지우기">⌫</button></form>` : ''}
    <div class="apprbtns keysrow">${keys.map((h) => `<button type="button" class="btn${h.key === 'enter' ? '' : ' ghost'}" data-akey="${h.key}" ${attrs}>${esc(h.label)}</button>`).join('')}</div>
    ${dlg ? `<details class="apprmore"><summary>터미널 화면 그대로 보기</summary><pre class="apprraw">${esc(v.raw)}</pre></details>` : ''}
    <small class="muted">${panel ? '' : rich ? '항목을 누르거나 ↑↓ 로 커서를 옮긴 뒤, 「s 이 세션에만 적용」(지금 이 세션만 바뀜) 또는 「Enter」(앞으로 새로 여는 세션도 이 값으로 시작)로 확정하세요.' : ch.length ? '번호를 누르면 그 항목이 바로 선택돼요.' : '↑/↓ 로 고르고 Enter 로 확정해요.'}</small></div>`;
}
// a numbered picker is on screen: its footer says how to leave it, and option lines are there
// a picker is open: its footer says how to leave it, or numbered options sit at the very bottom with no input prompt after them
// (confirm dialogs like "Switch model?" have no footer; a numbered list in a reply is always followed by the ❯/› prompt)
// Claude's full-screen settings panel (/usage, /status, /config: "Settings  Status  Config  Usage  Stats" tabs) is taller than the
// screen, so its footer is cut off and it has no numbered options: open while no input prompt follows the tab row
const PANEL_RE = /^\s*Settings\s+Status\s+Config\s+Usage\b/;
const panelOpen = (L) => { const i = L.findLastIndex((l) => PANEL_RE.test(l)); return i >= 0 && !L.slice(i + 1).some((l) => /^\s*[❯›]\s/.test(l)); };
const menuOpen = (lines) => {
  const L = lines || [];
  // Antigravity (agy) shows "esc to cancel" under its prompt the whole time it works: that footer alone is not a menu
  // (wide screen: "esc to cancel      auto · Gemini 4 Neon · high" on one line; narrow: the mode line wraps below it)
  const ti = L.findLastIndex((l) => /^\s*esc to cancel\b/i.test(l));
  const agyBusy = ti >= 0 && ti >= L.length - 4 && /\b(auto|accept-edits|plan)\s*·\s*\S.*·\s*(low|medium|high|xhigh|max)\s*$/i.test(L.slice(ti).join(' '));
  if (!agyBusy && /\besc to (cancel|go back|exit|close|clear)\b/i.test(L.slice(-8).join('\n'))) return true;
  if (panelOpen(L)) return true;
  const o = L.findLastIndex((l) => /^\s*[›>❯▶●○◉*↑↓]?\s*\d{1,2}[.)]\s+\S/.test(l));
  return o >= 0 && o >= L.length - 8 && !L.slice(o + 1).some((l) => /^\s*[❯›]\s*(?!\d)/.test(l) || /^\s*─{8,}/.test(l));
};
// the menu's own footer ("←/→ to adjust · Enter to confirm · s for this session only · Esc to cancel") -> buttons
const HINT_KO = { cancel: '취소', confirm: '확인', adjust: '조절', 'set as default': '확정 + 새 세션 기본값으로 저장', 'use this session only': '이 세션에만 적용', 'this session only': '이 세션에만 적용', select: '선택', continue: '계속', toggle: '켜기/끄기', switch: '탭 바꾸기', preview: '미리보기', 'go back': '뒤로', back: '뒤로', default: '확정 + 새 세션 기본값으로 저장', session: '이 세션에만 적용', 'show all projects': '모든 프로젝트 보기', 'only show current branch': '현재 브랜치만', rename: '이름 바꾸기', close: '닫기', 'only show current repo': '현재 저장소만', search: '검색', filter: '검색', tabs: '탭으로', 'clear': '지우기', clear: '지우기', amend: '고쳐 쓰기' };
const HINT_KEYS = { enter: ['enter'], 'enter/↓': ['enter'], esc: ['esc'], tab: ['tab'], space: ['space'], s: ['s'], '←/→': ['left', 'right'], '↑/↓': ['up', 'down'], '↑': ['up'], '↓': ['down'] };
const KEY_GLYPH = { enter: 'Enter', esc: 'Esc', tab: 'Tab', space: 'Space', s: 's', left: '←', right: '→', up: '↑', down: '↓' };
function parseHints(lines) {
  const out = []; const seen = new Set();
  // footer lines only: they join hints with '·' or say "x to y" (a list item like "↓ Ok" is not a hint)
  for (const l of (lines || []).slice(-6).filter((x) => x.includes('·') || /\s(to|for)\s/i.test(x))) for (const seg of l.split('·')) {
    const m = /^\s*(ctrl\+[a-z]|enter\/↓|enter|esc|tab|space|←\/→|↑\/↓|↑|↓|s)\s+(?:(?:to|for)\s+)?([a-z][a-z /]{1,40}?)\s*$/i.exec(seg); if (!m) continue; // Codex writes "enter select · esc back"
    const act = m[2].toLowerCase(); const ko = HINT_KO[act] || act; const kn = m[1].toLowerCase();
    if (kn.startsWith('ctrl+')) { const k = 'ctrl-' + kn.slice(5); if (!seen.has(k)) { seen.add(k); out.push({ key: k, label: `Ctrl+${kn.slice(5).toUpperCase()} ${ko}` }); } continue; }
    for (const k of HINT_KEYS[m[1].toLowerCase()] || []) if (!seen.has(k)) { seen.add(k); out.push({ key: k, label: HINT_KEYS[m[1].toLowerCase()].length > 1 ? KEY_GLYPH[k] : `${KEY_GLYPH[k]} ${ko}` }); }
  }
  return out;
}

function renderApproval(P) {
  const box = P.q('approval'); const e = empById(P.empId);
  // a permission request, or any numbered menu a slash command opened (/model, /resume, ...)
  const on = !P.demo && (e?.state === 'approval' || menuOpen(P.lines));
  const was = !box.hidden; box.hidden = !on; if (!on) { box.innerHTML = ''; return; }
  if (!was) { box.tabIndex = 0; const t = document.activeElement; if (!t || t === document.body || (t.tagName === 'TEXTAREA' && !t.value)) setTimeout(() => box.focus({ preventScroll: true }), 0); } // a menu just opened: take the keys
  const html = approvalHtml(P.empId, P.lines, '');
  if (box.dataset.h !== html) {
    const inp = box.querySelector('[data-atype]'); const keep = inp ? { v: inp.value, f: document.activeElement === inp } : null; const hadFocus = box.contains(document.activeElement);
    box.dataset.h = html; box.innerHTML = html; const pre = box.querySelector('.apprraw'); if (pre) pre.scrollTop = pre.scrollHeight;
    const ni = box.querySelector('[data-atype]'); if (ni && keep) { ni.value = keep.v; if (keep.f) ni.focus(); }
    if (hadFocus && !(keep && keep.f)) box.focus({ preventScroll: true }); // re-render must not drop the keys
  }
  syncDisabled();
}
// rich menus: walk the cursor (↑/↓) from the highlighted option to option n, without confirming
// keys pressed while the 「선택지」 box has focus go to the menu (like typing in the terminal)
const BOX_KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'enter', Escape: 'esc', Tab: 'tab', ' ': 'space', Backspace: 'backspace' };
function boxKey(ev, P) {
  if (ev.target.closest('[data-atype]') || ev.isComposing || ev.metaKey || ev.altKey) return;
  let k = ev.ctrlKey ? (/^[a-z]$/i.test(ev.key) ? 'ctrl-' + ev.key.toLowerCase() : null) : BOX_KEYS[ev.key] || (/^[1-9]$/.test(ev.key) ? ev.key : ev.key === 's' ? 's' : null);
  if (!k) return;
  if (ev.key === 'Enter' && ev.target.closest('button')) return; // Enter on a focused button = click it
  ev.preventDefault(); ev.stopPropagation();
  if (/^[1-9]$/.test(k) && P.q('approval').querySelector('[data-amove]')) { moveCursor(P.empId, Number(k)); return; }
  post('/api/key', { employeeId: P.empId, key: k }).then(() => setTimeout(fetchScreen, 60)).catch((err) => showErr(`키를 보내지 못했어요: ${err.message}`));
}
async function stepKeys(id, d, plus, minus) {
  const P = S.panel; if (!P || P.empId !== id || S.demo || !d) return;
  P.busy = true; syncDisabled();
  try { for (let i = 0; i < Math.abs(d); i++) await post('/api/key', { employeeId: id, key: d > 0 ? plus : minus }); }
  catch (err) { showErr(`키를 보내지 못했어요: ${err.message}`); }
  P.busy = false; syncDisabled(); setTimeout(fetchScreen, 60);
}
async function moveCursor(id, n) {
  const P = S.panel; if (!P || P.empId !== id || S.demo) return;
  const cur = parseChoices(P.lines).find((c) => c.selected); if (!cur) { toast('지금 선택된 항목을 찾지 못했어요. ↑/↓ 를 쓰세요'); return; }
  const d = n - Number(cur.n); if (!d) return;
  P.busy = true; syncDisabled();
  try { for (let i = 0; i < Math.abs(d); i++) await post('/api/key', { employeeId: id, key: d > 0 ? 'down' : 'up' }); }
  catch (err) { showErr(`키를 보내지 못했어요: ${err.message}`); }
  P.busy = false; syncDisabled(); setTimeout(fetchScreen, 60);
}
async function answerKey(id, key) {
  if (S.demo) return;
  const P = S.panel; if (P && P.empId === id) { P.busy = true; syncDisabled(); showErr(''); }
  try { await post('/api/key', { employeeId: id, key }); }
  catch (err) { if (S.panel && S.panel.empId === id) showErr(`키를 보내지 못했어요: ${err.message}`); else toast(`키를 보내지 못했어요: ${err.message}`); }
  if (P && S.panel === P) { P.busy = false; syncDisabled(); }
  setTimeout(() => { if (S.panel?.empId === id) fetchScreen(); refreshModalScreens(); }, 80);
}
function showErr(msg) { const P = S.panel; if (!P) return; const x = P.q('err'); x.hidden = !msg; x.textContent = msg || ''; }
async function post(path, body) {
  const res = await fetch(api(path), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const b = await res.json().catch(() => ({}));
  if (!res.ok || b.ok === false) throw new Error(b.error || `HTTP ${res.status}`);
  return b;
}

// ---- confirm dialog (default focus = cancel)
function askConfirm({ title, lines = [], warn = '', ok = '확인', cancel = '취소', danger = false }) {
  return new Promise((resolve) => {
    const m = document.createElement('div'); m.className = 'modal'; m.id = 'confirmDlg';
    m.innerHTML = `<div class="modalbox confirmbox" role="alertdialog" aria-modal="true" aria-labelledby="cfTitle"><h2 id="cfTitle">${esc(title)}</h2>
      ${lines.map((l) => `<p class="cfline">${l}</p>`).join('')}${warn ? `<p class="cfwarn" role="alert">${esc(warn)}</p>` : ''}
      <div class="cfbtns"><button type="button" class="btn ghost" data-cf="no">${esc(cancel)}</button><button type="button" class="btn${danger ? ' danger' : ''}" data-cf="yes">${esc(ok)}</button></div></div>`;
    const from = document.activeElement; const done = (v) => { m.remove(); document.removeEventListener('keydown', onKey, true); from?.focus?.(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } else if (e.key === 'Tab') { const b = [...m.querySelectorAll('button')]; const i = b.indexOf(document.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus(); } };
    m.addEventListener('click', (e) => { if (e.target === m) done(false); const b = e.target.closest('[data-cf]'); if (b) done(b.dataset.cf === 'yes'); });
    document.addEventListener('keydown', onKey, true); document.body.appendChild(m); m.querySelector('[data-cf=no]').focus();
  });
}

async function openInSuperset(id) {
  try { const r = await fetch(api('/api/open'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ employeeId: id }) }); const b = await r.json().catch(() => ({})); toast(r.ok && b.ok !== false ? 'Superset에서 열었어요' : `열지 못했어요: ${b.error || r.status}`); } catch (err) { toast('열지 못했어요: ' + err.message); }
}
// small context menu (detail header ⋯ and right-click on an employee)
function hideCtx() { $('#ctxMenu')?.remove(); document.removeEventListener('mousedown', ctxOutside, true); document.removeEventListener('keydown', ctxKey, true); }
const ctxOutside = (ev) => { if (!ev.target.closest('#ctxMenu')) hideCtx(); };
const ctxKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); hideCtx(); } };
function showCtx(id, x, y) {
  hideCtx(); const e = empById(id); if (!e) return;
  const m = document.createElement('div'); m.id = 'ctxMenu'; m.className = 'ctxmenu'; m.setAttribute('role', 'menu');
  const off = S.demo || e.state === 'offline';
  m.innerHTML = `<button type="button" role="menuitem" data-c="open" ${S.demo ? 'disabled' : ''}>Superset에서 보기</button><button type="button" role="menuitem" class="danger" data-c="close" ${off ? 'disabled' : ''} title="${S.demo ? '체험 모드에서는 닫을 수 없어요' : off ? '퇴근한 세션이에요' : '이 터미널 세션 닫기'}">세션 닫기…</button>`;
  m.style.left = Math.max(6, Math.min(x, window.innerWidth - 206)) + 'px'; m.style.top = Math.max(6, Math.min(y, window.innerHeight - 100)) + 'px';
  m.addEventListener('click', (ev) => { const b = ev.target.closest('[data-c]'); if (!b || b.disabled) return; hideCtx(); if (b.dataset.c === 'open') openInSuperset(id); else closeSession(id); });
  document.body.appendChild(m); m.querySelector('button:not(:disabled)')?.focus();
  document.addEventListener('mousedown', ctxOutside, true); document.addEventListener('keydown', ctxKey, true);
}
async function closeSession(id) {
  const e = id && empById(id); if (!e || S.demo) return;
  const busy = e.state === 'working' || e.state === 'approval';
  const ok = await askConfirm({ title: '세션 닫기', lines: [`<b>${esc(e.title || e.workspaceName)}</b>`, `모델: ${esc(MODEL_LABEL[e.model] || e.model)}`], warn: busy ? '지금 작업 중(또는 결재 대기)인 세션이에요. 닫으면 진행 중인 작업이 멈춰요.' : '', ok: '닫기', danger: true });
  if (!ok) return;
  try { await post('/api/close', { employeeId: id }); toast('세션을 닫았어요'); if (S.selectedId === id) closeDetail(false); }
  catch (err) { toast(`닫지 못했어요: ${err.message}`); }
}

// ---- waiting modal: approval choices for each waiting item
async function refreshModalScreens() {
  if (!S.modalOpen || S.demo) return;
  const ids = (S.data?.waiting || []).filter((w) => w.kind === 'approval').map((w) => w.employeeId);
  await Promise.all(ids.map(async (id) => {
    try { const r = await fetch(api('/api/screen', { id })); const b = await r.json(); if (r.ok && b.ok !== false) S.screens.set(id, { lines: b.lines || [], at: Date.now() }); } catch { /* ignore */ }
  }));
  if (S.modalOpen) renderModal();
}

// ---- composer in the detail panel: per-employee drafts ('bar:<id>') and one send routine
// ---- prompt history (↑/↓ recall, nothing is sent): prompts sent from this app (sessionStorage) + the user turns of the transcript
const HIST_MAX = 50;
function histLoad() { try { return JSON.parse(sessionStorage.getItem('ao.hist.v1') || '{}') || {}; } catch { return {}; } }
function histAdd(id, text) {
  const t = String(text || '').trim(); if (!t) return;
  const h = histLoad(); const a = [t, ...(h[id] || []).filter((x) => x !== t)].slice(0, HIST_MAX); h[id] = a;
  const all = [t, ...(h['*'] || []).filter((x) => x !== t)].slice(0, HIST_MAX); h['*'] = all;
  try { sessionStorage.setItem('ao.hist.v1', JSON.stringify(h)); } catch { /* ignore */ }
}
function histList(id) { // newest first, deduped
  const seen = new Set(); const out = [];
  const chat = S.panel && S.panel.empId === id ? (S.panel.chat || []).filter((m) => m.role === 'user').map((m) => String(m.text || '').trim()).filter((t) => t && !/^(\[Request interrupted|<(system-reminder|command-|local-command|task-notification))/.test(t)).reverse() : [];
  for (const t of [...(id === '*' ? [] : histLoad()[id] || []), ...(id === '*' ? histLoad()['*'] || [] : []), ...chat]) { if (t && !seen.has(t)) { seen.add(t); out.push(t); } if (out.length >= HIST_MAX) break; }
  return out;
}
// Enter sends, Shift+Enter is a newline; never while an IME (Korean) composition is in progress
const isEnterSend = (ev) => ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && ev.keyCode !== 229;
// ↑/↓ recall in a textarea; h = {idx, draft}. Returns true if the key was consumed.
// y of the caret at pos inside a textarea, measured on a hidden copy with the same box and font (wrapping included)
let caretMirror = null;
function caretTop(ta, pos) {
  if (!caretMirror) { caretMirror = document.createElement('div'); caretMirror.setAttribute('aria-hidden', 'true'); document.body.appendChild(caretMirror); }
  const cs = getComputedStyle(ta); const m = caretMirror.style;
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'boxSizing', 'tabSize', 'wordBreak', 'overflowWrap']) m[k] = cs[k];
  Object.assign(m, { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', whiteSpace: 'pre-wrap', width: ta.clientWidth + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) + 'px', borderStyle: 'solid', overflow: 'hidden' });
  caretMirror.textContent = ta.value.slice(0, pos); const mk = document.createElement('span'); mk.textContent = '\u200b'; caretMirror.appendChild(mk);
  return mk.offsetTop;
}
function histKey(ev, ta, h, list) {
  if (ev.isComposing || ev.keyCode === 229 || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return false;
  // visual lines, not just '\n': a long line that wraps must let ↑/↓ move the caret between its rows first
  const pos = ta.selectionStart, flat = ta.selectionStart === ta.selectionEnd;
  const onFirst = flat && caretTop(ta, pos) === caretTop(ta, 0);
  const onLast = flat && caretTop(ta, pos) === caretTop(ta, ta.value.length);
  if (ev.key === 'Escape' && h.idx >= 0) { ta.value = h.draft; h.idx = -1; ta.dispatchEvent(new Event('input', { bubbles: true })); h.idx = -1; ev.preventDefault(); ev.stopPropagation(); return true; }
  if (ev.key === 'ArrowUp' && onFirst) {
    const l = list(); if (!l.length) return false; if (h.idx < 0) h.draft = ta.value;
    h.idx = Math.min(h.idx + 1, l.length - 1); const idx = h.idx; ta.value = l[idx]; ta.dispatchEvent(new Event('input', { bubbles: true })); h.idx = idx; ta.setSelectionRange(0, 0); ev.preventDefault(); return true;
  }
  if (ev.key === 'ArrowDown' && h.idx >= 0 && onLast) {
    const l = list(); h.idx -= 1; const idx = h.idx; ta.value = idx < 0 ? h.draft : l[idx]; ta.dispatchEvent(new Event('input', { bubbles: true })); h.idx = idx; ta.setSelectionRange(ta.value.length, ta.value.length); ev.preventDefault(); return true;
  }
  return false;
}
// skills / custom commands per session, from GET /api/slash (fetched once per session when "/" is first typed)
const slashLists = new Map(); const slashLoading = new Set();
function loadSlash(id) {
  if (slashLists.has(id) || slashLoading.has(id) || S.demo) return; slashLoading.add(id);
  fetch(api('/api/slash', { id })).then((r) => r.json()).then((b) => { if (b.ok) { slashLists.set(id, b.list); for (const c of Object.values(S.panel?.comps || {})) c.slashRender?.(); } }).catch(() => {}).finally(() => slashLoading.delete(id));
}
// slash commands offered in the composer (the agent itself does the work; menus it opens show up as 「선택지」)
const SLASH = {
  claude: [['/model', '모델 바꾸기 (메뉴)'], ['/effort', 'effort 바꾸기'], ['/clear', '대화 문맥 비우기'], ['/compact', '대화 요약해서 문맥 줄이기'], ['/context', '문맥 사용량 보기'], ['/usage', '사용 한도 보기'], ['/cost', '이 세션 비용 보기'], ['/status', '상태 보기'], ['/resume', '이전 대화 이어가기 (메뉴)'], ['/rewind', '이전 시점으로 되돌리기 (메뉴)'], ['/fast', 'Fast 모드 켜기/끄기'], ['/memory', '메모리 파일 편집'], ['/mcp', 'MCP 서버 보기'], ['/permissions', '권한 규칙 보기'], ['/config', '설정 (메뉴)'], ['/init', 'CLAUDE.md 만들기'], ['/review', '변경 리뷰'], ['/help', '도움말']],
  codex: [['/model', '모델·effort 바꾸기 (메뉴)'], ['/approvals', '승인 방식 바꾸기 (메뉴)'], ['/status', '상태·사용량 보기'], ['/compact', '대화 요약해서 문맥 줄이기'], ['/new', '새 대화 시작'], ['/diff', '변경 내용 보기'], ['/review', '변경 리뷰'], ['/init', 'AGENTS.md 만들기'], ['/mcp', 'MCP 서버 보기'], ['/mention', '파일 언급'], ['/quit', '종료']],
};
const compHtml = () => `<div class="comp"><div class="compmenu slashmenu" data-c="slash" role="listbox" hidden></div><textarea data-c="text" rows="1" maxlength="8000" aria-label="이 세션에 보내기" placeholder="이 세션에 보내기 — Enter 보내기 · Shift+Enter 줄바꿈 · ↑ 이전 지시"></textarea>
  <div class="comprow"><label class="nosub"><input type="checkbox" data-c="nosub"> Enter 없이 입력만</label><span class="errtxt" data-c="err" role="alert"></span><span class="sp"></span><span class="ctxhint" data-c="hint" hidden>문맥이 거의 찼어요</span>
  <span class="mwrap"><button type="button" class="btn ghost small" data-c="attach" title="파일을 올려 경로를 넣어요 — 입력창에 끌어다 놓거나 붙여넣어도 돼요">📎 파일</button><input type="file" data-c="file" multiple hidden><button type="button" class="btn ghost small" data-c="hbtn" title="이전에 보낸 지시 10개">↑ 이전 지시</button><div class="compmenu histmenu" data-c="hmenu" role="menu" hidden></div></span>
  <span class="mwrap"><button type="button" class="btn ghost small" data-c="more" aria-haspopup="menu" aria-label="더 보기" title="더 보기">⋯</button><div class="compmenu" data-c="menu" role="menu" hidden><button type="button" role="menuitem" data-c="clear" title="먼저 /clear 로 대화 문맥을 비운 뒤 보내요">/clear 후 보내기…</button></div></span>
  <button type="button" class="btn danger" data-c="stop" title="지금 하던 일을 멈춰요 — 입력창에서 Esc 만 눌러도 같아요" hidden>■ 중단</button><button type="button" class="btn" data-c="send">보내기</button></div></div>`;
function wireComposer(root, getId) {
  const f = (n) => root.querySelector(`[data-c=${n}]`);
  const c = { root, getId, hist: { idx: -1, draft: '' }, hbtn: f('hbtn'), hmenu: f('hmenu'), stop: f('stop'), text: f('text'), send: f('send'), nosub: f('nosub'), err: f('err'), menu: f('menu'), more: f('more'), clear: f('clear') };
  // "/" at the start: suggest the agent's slash commands (Tab or click fills it in; Enter still sends what is typed)
  c.slash = f('slash');
  c.slashRender = () => {
    const m = /^\/(\S*)$/.exec(c.text.value); const e = empById(getId());
    if (!m || !e) { c.slash.hidden = true; return; }
    const q = m[1].toLowerCase(); loadSlash(e.id);
    // built-ins first (prefix match), then skills/commands from disk (anywhere in the name)
    const extra = (slashLists.get(e.id) || []).filter(([n]) => !(SLASH[e.model] || SLASH.claude).some(([b]) => b === n));
    const list = [...(SLASH[e.model] || SLASH.claude).filter(([n]) => n.slice(1).startsWith(q)), ...extra.filter(([n]) => n.slice(1).toLowerCase().includes(q))].slice(0, 30);
    c.slash.hidden = !list.length; c.slash._l = list;
    c.slash.innerHTML = list.map(([n, d, src], i) => `<button type="button" role="option" data-sl="${i}" title="${esc(d)}"><code>${esc(n)}</code><small>${src ? `<i>${esc(src)}</i> ` : ''}${esc(trunc(d, 60))}</small></button>`).join('');
  };
  c.slash.addEventListener('mousedown', (ev) => { const b = ev.target.closest('[data-sl]'); if (!b) return; ev.preventDefault(); c.text.value = c.slash._l[Number(b.dataset.sl)][0] + ' '; c.slash.hidden = true; c.text.dispatchEvent(new Event('input', { bubbles: true })); c.text.focus(); });
  c.grow = () => {
    // the chat above shrinks as the box grows: keep its bottom edge where it was in the same frame (no jump, no jitter)
    const views = Object.values(S.panel?.views || {}).filter((v) => v.box.clientHeight); const keep = views.map((v) => v.box.scrollHeight - v.box.scrollTop - v.box.clientHeight);
    c.text.style.height = 'auto'; c.text.style.height = Math.min(c.text.scrollHeight + 2, 150) + 'px'; c.text.style.overflowY = c.text.scrollHeight > 150 ? 'auto' : 'hidden';
    views.forEach((v, i) => { v.box.scrollTop = v.box.scrollHeight - v.box.clientHeight - keep[i]; });
  };
  c.load = () => { const v = S.drafts.get('bar:' + getId()) || ''; if (c.text.value !== v) c.text.value = v; c.grow(); };
  c.render = () => {
    const id = getId(); const e = empById(id); const dead = !e || S.demo || e.state === 'offline'; const off = dead || S.sending.has(id);
    // the textarea stays enabled while sending: disabling a focused element blurs it and the user could not keep typing
    c.text.disabled = dead; c.send.disabled = c.more.disabled = c.nosub.disabled = c.hbtn.disabled = f('attach').disabled = off; c.stop.hidden = !(canStop(e));
    { const h = f('hint'); const cx = ctxOf(e); h.hidden = !(cx && cx.pct >= 80); }
    c.text.placeholder = e?.state === 'offline' ? '퇴근한 세션에는 보낼 수 없어요' : `이 세션에 보내기 — Enter 보내기 · Shift+Enter 줄바꿈 · ↑ 이전 지시${canStop(e) ? ' · Esc 중단' : ''}`;
  };
  // renderDetail re-mounts the panel, which ends an IME (Korean) composition mid-syllable: hold it until the syllable is done
  c.text.addEventListener('compositionstart', () => { S.composing = true; });
  c.text.addEventListener('compositionend', () => { S.composing = false; if (S.detailHeld) { S.detailHeld = false; setTimeout(() => renderDetail(true), 0); } });
  c.text.addEventListener('input', () => {
    const id = getId(); S.drafts.set('bar:' + id, c.text.value); c.grow(); if (!c.histSet) c.hist.idx = -1; c.slashRender();
    for (const o of Object.values(S.panel?.comps || {})) if (o !== c && o.getId() === id) { o.text.value = c.text.value; o.grow(); }
  });
  c.text.addEventListener('keydown', (ev) => {
    if (ev.key === 'Tab' && !c.slash.hidden && c.slash._l?.length) { ev.preventDefault(); c.text.value = c.slash._l[0][0] + ' '; c.slash.hidden = true; c.text.dispatchEvent(new Event('input', { bubbles: true })); return; }
    if (ev.key === 'Escape' && !c.slash.hidden) { ev.preventDefault(); ev.stopPropagation(); c.slash.hidden = true; return; }
    if (histKey(ev, c.text, c.hist, () => histList(getId()))) return;
    // plain Esc = interrupt (like the terminal), only while the target is working; otherwise it falls through to the usual rules
    if (ev.key === 'Escape' && !ev.isComposing && ev.keyCode !== 229 && canStop(empById(getId()))) { ev.preventDefault(); ev.stopPropagation(); interruptSession(getId(), true); return; }
    if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey) && !ev.isComposing) { ev.preventDefault(); composerSend(c, false); return; }
    if (isEnterSend(ev)) { ev.preventDefault(); if (c.text.value.trim()) composerSend(c, false); }
  });
  c.hbtn.addEventListener('click', () => {
    if (!c.hmenu.hidden) { c.hmenu.hidden = true; return; }
    const l = histList(getId()).slice(0, 10);
    c.hmenu.innerHTML = l.length ? l.map((t, i) => `<button type="button" role="menuitem" data-h="${i}" title="${esc(t)}">${esc(trunc(t.replace(/\s+/g, ' '), 56))}</button>`).join('') : '<p class="muted pad">아직 보낸 지시가 없어요.</p>';
    c.hmenu.hidden = false; c.hmenu._l = l;
  });
  c.hmenu.addEventListener('click', (ev) => { const b = ev.target.closest('[data-h]'); if (!b) return; c.text.value = c.hmenu._l[Number(b.dataset.h)] || ''; c.hmenu.hidden = true; c.text.dispatchEvent(new Event('input', { bubbles: true })); c.text.focus(); });
  const addFiles = (files) => uploadFiles(c.text, c.err, files);
  f('attach').addEventListener('click', () => f('file').click());
  f('file').addEventListener('change', () => { const l = [...f('file').files]; f('file').value = ''; if (l.length) addFiles(l); });
  c.text.addEventListener('paste', (ev) => { const l = [...(ev.clipboardData?.files || [])]; if (!l.length) return; ev.preventDefault(); addFiles(l); });
  c.stop.addEventListener('click', () => interruptSession(getId()));
  c.send.addEventListener('click', () => composerSend(c, false));
  c.more.addEventListener('click', () => { c.menu.hidden = !c.menu.hidden; });
  c.clear.addEventListener('click', () => { c.menu.hidden = true; composerSend(c, true); });
  document.addEventListener('mousedown', (ev) => { if (!ev.target.closest('.mwrap')) { c.menu.hidden = true; c.hmenu.hidden = true; } });
  c.addFiles = addFiles;
  c.load(); c.render();
  return c;
}
// files: picked, dropped or pasted -> server keeps a copy (browsers hide the real path) -> its absolute path goes in at the cursor
function insertPath(text, p) {
  const t = (/\s/.test(p) ? `"${p}"` : p) + ' '; const a = text.selectionStart, b = text.selectionEnd, v = text.value;
  const pre = a > 0 && !/\s$/.test(v.slice(0, a)) ? ' ' : '';
  text.value = v.slice(0, a) + pre + t + v.slice(b); text.selectionStart = text.selectionEnd = a + pre.length + t.length;
  text.dispatchEvent(new Event('input', { bubbles: true }));
}
async function uploadFiles(text, errEl, files) {
  for (const fl of files) {
    errEl.textContent = `「${trunc(fl.name, 30)}」 올리는 중…`;
    try {
      const res = await fetch(api('/api/upload?name=' + encodeURIComponent(fl.name)), { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: fl });
      const b = await res.json().catch(() => ({}));
      if (!res.ok || !b.ok) throw new Error(b.error || `HTTP ${res.status}`);
      insertPath(text, b.path); errEl.textContent = '';
    } catch (err) { errEl.textContent = `파일을 올리지 못했어요: ${err.message}`; return; }
  }
  text.focus();
}
// a file dropped anywhere in the window (chat, office, ...) goes to the open session's composer; never let the browser open it
// On the 「결정」 view it goes to the answer box of the card on screen — unless it lands on the session panel open beside the card.
function dropTarget(at) {
  if (!$('#newDlg').hidden) return { root: $('#newForm'), addFiles: (l) => uploadFiles(nd.prompt, nd.err, l) };
  if (S.demo) return null;
  if (S.view === 'decisions' && !(decSideOn() && at?.closest?.('#detail'))) {
    const ans = $('#viewDecisions .dans'); return ans ? { root: ans, dec: true, addFiles: decUploader(ans.querySelector('[data-dans]').dataset.dans) } : null;
  }
  return S.panel?.comps.panel || null;
}
const clearDropping = () => {
  document.body.classList.remove('filedrag'); $('#newForm').classList.remove('dropping'); $('#viewDecisions .dans')?.classList.remove('dropping');
  for (const c of Object.values(S.panel?.comps || {})) c.root.classList.remove('dropping');
};
document.addEventListener('dragover', (ev) => {
  if (![...(ev.dataTransfer?.types || [])].includes('Files')) return;
  ev.preventDefault(); clearDropping(); const c = dropTarget(ev.target); ev.dataTransfer.dropEffect = c ? 'copy' : 'none';
  document.body.classList.toggle('filedrag', !!c && !c.dec); if (c) c.root.classList.add('dropping');
});
document.addEventListener('dragleave', (ev) => { if (!ev.relatedTarget) clearDropping(); });
document.addEventListener('drop', (ev) => {
  const l = [...(ev.dataTransfer?.files || [])]; if (!l.length) return; ev.preventDefault();
  clearDropping();
  const c = dropTarget(ev.target); if (!c) { toast('먼저 직원을 눌러 대화창을 연 뒤 파일을 놓아 주세요'); return; }
  c.addFiles(l);
});
const stopping = new Set();
async function interruptSession(id, viaEsc) {
  const e = empById(id); if (!e || S.demo || e.state === 'offline' || stopping.has(id)) return;
  if (!viaEsc && e.activity?.tool && !(await askConfirm({ title: '중단', lines: [`<b>${esc(e.title || e.workspaceName)}</b>`, '진행 중인 작업을 멈출까요?'], ok: '중단', danger: true }))) return;
  stopping.add(id);
  try { await post('/api/interrupt', { employeeId: id }); S.interrupted.set(id, e.lastEventAt); toast('중단 신호(Esc)를 보냈어요'); renderComposers(); renderDetail(true); }
  catch (err) { toast(`중단하지 못했어요: ${err.message} — Superset 터미널에서 Esc 를 눌러 주세요`); }
  stopping.delete(id);
  setTimeout(() => { if (S.panel?.empId === id) { fetchChat(); fetchScreen(); } }, 900);
}
async function composerSend(c, clearFirst) {
  const id = c.getId(); const e = empById(id); const text = c.text.value;
  if (!e || S.sending.has(id) || S.demo || e.state === 'offline') return;
  if (!text.trim()) { c.err.textContent = '보낼 내용을 입력하세요'; return; }
  if (clearFirst && !(await askConfirm({ title: '/clear 후 보내기', lines: [`<b>${esc(e.title || e.workspaceName)}</b>`, '/clear 하면 이 세션의 대화 문맥이 비워져요. 계속할까요?'], ok: '/clear 후 보내기', danger: true }))) return;
  const submit = clearFirst || !c.nosub.checked; c.err.textContent = ''; S.sending.add(id); renderComposers();
  if (clearFirst) c.err.textContent = '/clear 보내는 중… 비워질 때까지 기다려요 (최대 10초)';
  const sentAt = Date.now();
  try {
    const r = await post('/api/send', clearFirst ? { employeeId: id, text, clearFirst: true } : { employeeId: id, text, submit });
    if (r.clearedLine) toast(`터미널 입력줄에 있던 「${trunc(r.clearedLine, 40)}」(남은 글 또는 추천 문구)를 비우고 보냈어요`);
    c.err.textContent = ''; if (S.drafts.get('bar:' + id) === text) S.drafts.delete('bar:' + id); histAdd(id, text); c.hist.idx = -1;
    for (const o of Object.values(S.panel?.comps || {})) if (o.getId() === id && o.text.value === text) { o.text.value = ''; o.grow(); o.slashRender?.(); } // keep anything typed while the send was in flight
    if (S.panel?.empId === id && /^\s*\//.test(text)) { S.panel.menuUntil = Date.now() + 60000; setTimeout(fetchScreen, 250); setTimeout(fetchScreen, 700); } // a slash command may open a picker
    if (submit) {
      S.pending.set(id, [...(S.pending.get(id) || []), { role: 'user', text, at: sentAt, queued: e.state === 'working' }]); if (!/^\s*\//.test(text)) S.awaiting.set(id, sentAt); // a slash command (/usage, /model …) may run no model turn: nothing to wait for
      S.panel?.empId === id && renderChat(true, 'bottom');
    } else toast('입력만 해 두었어요 (Enter 는 보내지 않음)');
    setTimeout(() => { if (S.panel?.empId === id) { fetchChat(); if (S.panel.tab === 'screen') fetchScreen(); } }, 800);
  } catch (err) { c.err.textContent = `보내지 못했어요: ${err.message}`; }
  S.sending.delete(id); renderComposers();
}
function renderComposers() { for (const c of Object.values(S.panel?.comps || {})) c.render(); }
// ---- floating bar (only while no employee is selected): pick a session -> its detail opens and the text moves into that composer
// ================= notifications (알림) =================
const NOTIFY_KEY = 'ao.notify.v1', BEEP_KEY = 'ao.notify.beep.v1', NOTIFY_THROTTLE_MS = 30000;
const notifySupported = () => typeof window !== 'undefined' && 'Notification' in window;
const notifyPerm = () => (notifySupported() ? Notification.permission : 'unsupported');
function loadNotifyPrefs() {
  try { S.notify.on = localStorage.getItem(NOTIFY_KEY) === '1'; S.notify.beep = localStorage.getItem(BEEP_KEY) === '1'; } catch { S.notify.on = S.notify.beep = false; }
}
function saveNotifyPref(key, v) { try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* ignore */ } }
const notifyActive = () => !S.demo && S.notify.on && notifyPerm() === 'granted';
const NOTIFY_HINT = {
  unsupported: '이 창에서는 알림을 지원하지 않아요 — 크롬에서 열어 주세요',
  denied: '브라우저에서 알림이 차단됨 — 주소창 왼쪽 자물쇠(사이트 설정)에서 「알림」을 「허용」으로 바꾼 뒤 새로고침하세요.',
};
function renderNotify() {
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
async function toggleNotify() {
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
function beep() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    beep.ctx ||= new AC(); const c = beep.ctx; if (c.state === 'suspended') c.resume();
    const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(0.12, c.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.25);
    o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + 0.27);
  } catch { /* ignore */ }
}
// key = what the 30-second rule counts as one source (an employee, or one decision card); open = what a click on the notification shows
function showNotification({ id, empId, kind, title, body, key = empId, open }) {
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
function notifyDiff(prev, next) {
  if (!prev || !notifyActive()) return [];
  const out = []; const before = new Map((prev.employees || []).map((e) => [e.id, e]));
  const title = (e) => e?.title || e?.workspaceName || '세션';
  for (const e of next.employees || []) {
    const o = before.get(e.id); if (!o) continue;
    const id = `${e.id}:${e.lastEventAt}`;
    if (e.state === 'approval' && o.state !== 'approval') out.push({ id, empId: e.id, kind: 'approval', title: `결재 요청 · ${title(e)}`, body: e.workspaceName || '' });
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
    if (!decIsOpen(i)) continue;
    const o = oldCards.get(i.id); const wasOpen = !!o && decIsOpen(o);
    let why = null;
    if (!wasOpen) why = [`open:${i.updated}`, i.urgent ? '급한 결정' : '새 결정', i.ask];
    else if (i.urgent && !o.urgent) why = [`urgent:${i.updated}`, '급한 결정', i.ask];
    else if (i.changed && i.changed.at > (o.changed?.at || 0)) why = [`changed:${i.changed.at}`, '결정 카드 바뀜', i.changed.what.join(' · ') || i.ask];
    if (why) out.push({ id: `dec:${i.id}:${why[0]}`, key: 'dec:' + i.id, kind: 'decision', title: `${why[1]} · ${i.id}`, body: trunc(why[2] || i.category, 80), open: () => openDecisions({ id: i.id }) });
  }
  return out.filter((n) => showNotification(n));
}
function updateTabTitle() {
  const n = (S.data?.waiting || []).filter((w) => w.kind === 'approval').length + unackedCount() + (S.data?.decisions?.count || 0);
  document.title = (S.demo ? '[체험] ' : '') + (n > 0 ? `(${n}) ` : '') + '야근없는회사';
}

// ================= 새 일 시키기 =================
const NEW_MAX = 8000;
const nd = {};
const newAgent = () => $('input[name=newAgent]:checked', $('#newForm'))?.value || 'claude';
// model / effort pickers: choices come from the server (lib/agent-options.js = what Paradev accepts); the last pick per agent is remembered
let AGENT_OPTS = null;
async function loadAgentOpts() { if (AGENT_OPTS) return; try { const b = await (await fetch(api('/api/agent-options'))).json(); if (b.ok) AGENT_OPTS = b.options; } catch { /* pickers stay on default */ } }
function renderModelPick(keep) {
  const o = AGENT_OPTS?.[newAgent()]; const ms = $('#newModel'); const ef = $('#newEffort');
  if (!o) { ms.innerHTML = '<option value="">기본값</option>'; ef.innerHTML = '<option value="">기본값</option>'; ms.disabled = ef.disabled = true; return; }
  const m0 = keep ? ms.value : lsGet(`ao.model.${newAgent()}`);
  ms.innerHTML = o.models.map(([id, l]) => `<option value="${esc(id)}">${esc(l)}</option>`).join(''); ms.disabled = false;
  ms.value = o.models.some(([id]) => id === m0) ? m0 : '';
  const list = o.effortsByModel[ms.value] || []; const e0 = keep ? ef.value : lsGet(`ao.effort.${newAgent()}`);
  ef.innerHTML = '<option value="">기본값</option>' + list.map((e) => `<option value="${e}">${e}</option>`).join('');
  ef.value = list.includes(e0) ? e0 : ''; ef.disabled = !list.length;
  ef.title = list.length ? '' : (o.effortNeedsModel ? '모델을 고르면 effort 도 고를 수 있어요' : '');
}
function newWsLabel(d) { return d.name + (d.branch ? ` · ${d.branch}` : ''); }
function openNew(preset) {
  if (S.demo) return;
  if (preset && typeof preset !== 'object') preset = null;
  const list = depts().slice().sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  if (!list.length) { toast('부서(워크스페이스) 정보를 아직 받지 못했어요'); return; }
  const sel = (S.selectedId && empById(S.selectedId)) || null;
  const def = preset?.ws && list.some((d) => d.id === preset.ws) ? preset.ws : sel && list.some((d) => d.id === sel.workspaceId) ? sel.workspaceId : list[0].id;
  nd.from = document.activeElement;
  // grouped by floor (project) so NER's workspaces are not mixed with the personal ones
  const groups = new Map(); for (const d of list) { const k = floorName(d.floorKey) || '기타'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); }
  nd.ws.innerHTML = [...groups].map(([g, ds]) => `<optgroup label="${esc(g)}">${ds.map((d) => `<option value="${esc(d.id)}"${d.id === def ? ' selected' : ''}>${esc(newWsLabel(d))} (${d.memberCount || 0}명)</option>`).join('')}</optgroup>`).join('');
  $(`input[name=newAgent][value=${['codex', 'agy', 'opencode'].includes(preset?.agent) ? preset.agent : 'claude'}]`).checked = true;
  loadAgentOpts().then(() => { renderModelPick(false); renderNew(); });
  nd.prompt.value = ''; nd.err.textContent = ''; nd.busy = false; nd.submit.disabled = false;
  renderNew(); $('#newDlg').hidden = false; nd.prompt.focus();
}
function closeNew() { $('#newDlg').hidden = true; (nd.from && document.contains(nd.from) ? nd.from : $('#newBtn')).focus?.(); }
function renderNew() {
  const len = nd.prompt.value.length; $('#newCount').textContent = `${len} / ${NEW_MAX}`;
  const name = nd.ws.selectedOptions[0]?.textContent.replace(/ \(\d+명\)$/, '').split(' · ')[0] || '';
  const ml = $('#newModel').selectedOptions[0]?.textContent || '기본값'; const ev = $('#newEffort').value;
  $('#newWill').textContent = `${name} 워크스페이스에 새 ${MODEL_LABEL[newAgent()] || newAgent()} 세션(${ml}${ev ? ` · effort ${ev}` : ''})을 만들고 이 지시로 시작해요`;
}
async function submitNew() {
  if (nd.busy) return;
  const prompt = nd.prompt.value;
  if (!prompt.trim()) { nd.err.textContent = '지시문을 적어야 시작돼요'; nd.prompt.focus(); return; }
  if (prompt.length > NEW_MAX) { nd.err.textContent = `지시문이 너무 길어요 (최대 ${NEW_MAX}자)`; return; }
  nd.busy = true; nd.submit.disabled = true; nd.submit.textContent = '만드는 중…'; nd.err.textContent = '';
  try {
    const model = $('#newModel').value; const effort = $('#newEffort').value;
    const r = await post('/api/create', { workspaceId: nd.ws.value, agent: newAgent(), model, effort, prompt });
    lsSet(`ao.model.${newAgent()}`, model); lsSet(`ao.effort.${newAgent()}`, effort);
    S.newWait = { id: r.terminalId, until: Date.now() + 30000 };
    closeNew(); toast('새 세션을 만들었어요 — 곧 사무실에 출근해요');
    setTimeout(() => { if (S.newWait?.id === r.terminalId && Date.now() >= S.newWait.until) { S.newWait = null; toast('새 직원이 아직 보이지 않아요 — 잠시 뒤 지도를 확인하세요'); } }, 30100);
    checkNewArrival();
  } catch (err) { nd.err.textContent = `만들지 못했어요: ${err.message}`; }
  nd.busy = false; nd.submit.disabled = false; nd.submit.textContent = '만들기';
}
// an employee hidden by the floor · model · search filters: clear them so the office shows that desk
function showInOffice(id) {
  if (visibleEmployees().some((x) => x.id === id)) return;
  S.floor = null; S.q = ''; $('#q').value = '';
  S.models.claude = S.models.codex = S.models.agy = S.models.opencode = true;
  $('#fClaude').checked = $('#fCodex').checked = $('#fAgy').checked = $('#fOc').checked = true;
  renderAll(false);
}
function checkNewArrival() {
  const w = S.newWait; if (!w) return;
  if (Date.now() > w.until) { S.newWait = null; return; }
  const e = empById(w.id); if (!e) return;
  S.newWait = null;
  if (S.view !== 'office') setView('office');
  showInOffice(e.id);
  openDetail(e.id);
  toast(`${e.title || e.workspaceName} 가 출근했어요`);
}
function initNew() {
  Object.assign(nd, { ws: $('#newWs'), prompt: $('#newPrompt'), err: $('#newErr'), submit: $('#newSubmit'), busy: false });
  $('#newBtn').addEventListener('click', () => openNew());
  $('#newClose').addEventListener('click', closeNew); $('#newCancel').addEventListener('click', closeNew);
  $('#newDlg').addEventListener('mousedown', (e) => { if (e.target.id === 'newDlg') closeNew(); });
  $('#newForm').addEventListener('input', renderNew); $('#newForm').addEventListener('change', (e) => { if (e.target.name === 'newAgent') renderModelPick(false); else if (e.target.id === 'newModel') renderModelPick(true); renderNew(); });
  $('#newForm').addEventListener('submit', (e) => { e.preventDefault(); submitNew(); });
  $('#newAttach').addEventListener('click', () => $('#newFile').click());
  $('#newFile').addEventListener('change', () => { const l = [...$('#newFile').files]; $('#newFile').value = ''; if (l.length) uploadFiles(nd.prompt, nd.err, l); });
  nd.prompt.addEventListener('paste', (ev) => { const l = [...(ev.clipboardData?.files || [])]; if (!l.length) return; ev.preventDefault(); uploadFiles(nd.prompt, nd.err, l); });
  nd.prompt.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey) && !ev.isComposing) || isEnterSend(ev)) { ev.preventDefault(); if (nd.prompt.value.trim()) submitNew(); } });
  $('#notifyBtn').addEventListener('click', toggleNotify);
  $('#beepToggle').addEventListener('change', (e) => { S.notify.beep = e.target.checked; saveNotifyPref(BEEP_KEY, S.notify.beep); if (S.notify.beep) beep(); });
}

// ---- guide (사용법)
function guideHtml() {
  const ws = depts().slice().sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const cmdText = '~/.superset/bin/superset browser open --workspace <워크스페이스ID> --url http://127.0.0.1:4777/ --target new-tab';
  return `<div class="gsec"><h3>직원 · 방 · 상태</h3><p>직원을 클릭하거나 Tab·화살표로 고른 뒤 Enter를 누르면 상세가 열려요. 직원 한 명 = Superset 터미널에서 도는 Claude/Codex 세션 하나예요. 각자 자기 부서(워크스페이스) 카펫의 책상에 앉아 있어요. 방을 옮기지 않고 자리에서 노트북을 열면 작업 중, 빨간 「Needs you!」 표지판이 뜨면 결재 대기예요.</p><p>책상 위 이름표는 지금 쓰는 도구(예: <code>Edit lib/org.js</code>), 아래 줄은 「제목 · typing / reading / running / thinking / delegating / waiting」이에요. 오른쪽 휴게실에는 24시간 안에 퇴근한 직원이 앉아요(「최근 기록 포함」을 켰을 때).</p><p>책상 위 배지: 빨간 <b>Needs you!</b>(결재) &gt; <b>확인 필요</b> &gt; 파란 <b>작업 중</b>(30분 넘게 조용하면 <b>작업 중?</b>, Esc 로 멈추면 <b>중단됨</b>) &gt; 초록 <b>완료!</b>(안 본 보고) &gt; 회색 <b>대기</b>. <b>완료!</b> 는 그 직원의 상세 「대화」 탭을 열어 보는 순간 봤음 처리돼 사라지고(메신저처럼), 「완료 보고」 화면에서 「안 봄」으로 되돌리면 다시 떠요. 아래 막대의 「안 본 완료 N」을 누르면 그 직원들로 차례로 이동해요.</p><p>부서 자리는 만든 순서대로 왼쪽부터 고정이라, 누가 일을 시켜도 옮겨지지 않아요(새 부서는 오른쪽 끝). 점선 화살표는 부서 간 지시(화살촉 쪽이 지시받은 부서)이고 숫자는 마지막 지시 시각과 횟수예요. 책상 옆에 서 있는 작은 직원은 인턴(서브에이전트)이에요.</p><p><b>★ 팀장</b> = 최근 24시간 안에 다른 세션에 일을 시킨 세션이에요. <code>superset agents create</code>·<code>terminals send</code> 로 시켰거나, 다른 세션에서 「[…] DONE / BLOCKED」 결과 보고를 받았거나, 「[… 지시]」 메시지를 보낸 경우예요. 팀장은 쉬어도 책상에 남고, 나머지는 30분 넘게 쉬면 휴게실로 가요.</p></div>
  <div class="gsec"><h3>일 시키기</h3><p>직원을 누르면 상세 아래쪽 입력창이 그 세션에 연결돼요. <b>Enter 보내기 · Shift+Enter 줄바꿈</b>(⌘/Ctrl+Enter 도 보내기, 한글 조합 중에는 보내지 않아요). ↑ 를 누르면 이전에 보낸 지시를 불러오고(보내지는 않아요), Esc 로 쓰던 글로 돌아와요.</p><p>작업 중인 세션의 입력창에서 <b>Esc</b> 만 눌러도 터미널처럼 바로 중단돼요(확인창 없음). ↑ 로 이전 지시를 보는 중이면 첫 Esc 는 쓰던 글로 돌아와요. 「■ 중단」 버튼은 진행 중인 도구가 있을 때만 한 번 물어요.</p><p>파일은 📎 버튼, 끌어다 놓기, 붙여넣기로 올리면 경로가 입력창에 들어가요.</p><p><code>/</code> 를 치면 명령·내 스킬·플러그인 스킬이 추천돼요(Tab 으로 채우기). <code>/model</code> <code>/effort</code> <code>/resume</code> 처럼 메뉴가 열리면 「선택지」에 항목과 그 메뉴의 키(예: 「s 이 세션에만」, 「Enter 기본값으로」, ←/→)가 버튼으로 나와요. 「이 세션에만」 같은 동작이 있는 메뉴에서는 항목을 누르면 커서만 옮기고, 아래 버튼으로 확정해요. 메뉴가 Ctrl+A 같은 키를 안내하면 그 버튼도 생기고, 「Type to search」 메뉴(<code>/config</code> <code>/resume</code>)에는 검색어 칸이 생겨요.</p><p>작업 중인 세션에 보내면 중간에 끼어들게 돼요.</p></div>
  <div class="gsec"><h3>새 일 시키기</h3><p>아래 막대 또는 위쪽의 「+ 새 일 시키기」를 누르면 새 세션을 만들 수 있어요. 부서(워크스페이스)와 에이전트(Claude / Codex)를 고르고 지시문을 적은 뒤 「만들기」(또는 Enter, 줄바꿈은 Shift+Enter)를 누르세요.</p><p>세션 제목은 지시를 보고 에이전트가 자동으로 지어요. 만들어지면 곧 사무실에 출근하고, 출근하면 자동으로 선택돼 상세가 열려요(최대 30초 기다려요).</p><p>지시문은 최대 8000자이고 기록에는 글자 수만 남아요. 체험 모드에서는 쓸 수 없어요.</p></div>
  <div class="gsec"><h3>알림</h3><p>위쪽 「🔔 알림 켜기」를 누르면 브라우저가 허용 여부를 물어요(누르기 전에는 묻지 않아요). 켜 두면 결재 요청 · 완료 · 확인 필요 · 결정 카드(새 카드 · 급함 · 바뀜) 때 알림이 떠요. 알림을 누르면 그 직원의 상세(결정 알림은 그 카드)가 열려요.</p><p>같은 직원 · 같은 카드는 30초에 한 번만 알려요. 처음 연결된 순간의 상태는 알리지 않아요. 탭 제목의 <code>(N)</code> 은 결재 대기 + 미확인 보고 + 답할 결정 수이고 알림이 꺼져 있어도 표시돼요.</p><p>「결재 소리」를 켜면 결재 요청에만 짧은 소리가 나요. 차단돼 있으면 주소창 왼쪽 자물쇠 → 사이트 설정에서 「알림」을 허용으로 바꾸세요. Superset 안 브라우저 창은 알림을 지원하지 않을 수 있어 크롬에서 열어야 해요.</p></div>
  <div class="gsec"><h3>결재 답하기</h3><p>결재 대기 직원의 상세(또는 결재가 있을 때 화이트보드에 뜨는 「결재 대기」를 눌러 여는 목록)에 「결재」 상자가 나와요. 맨 위에 무슨 허락인지(명령 실행 · 새 파일 만들기 · 파일 고치기 …), Claude가 붙인 설명, 실행할 명령이나 파일 내용이 보이고, 그 아래 버튼마다 누르면 어떻게 되는지가 한국어로 적혀 있어요(작은 글씨는 원래 영어 문구). 터미널 화면 그대로 보고 싶으면 맨 아래 「터미널 화면 그대로 보기」를 펼치세요.</p><p>번호만으로 확정되지 않으면 「Enter 보내기」를 눌러요. Esc·방향키는 보낼 수 없어요.</p></div>
  <div class="gsec"><h3>결정 답하기</h3><p>세션이 올린 결정 카드는 왼쪽 메뉴 「결정」에 모여요. 입력칸 밖에서 <b>a · b · c…</b> 는 그 안의 기호를 답 칸에 넣고, <b>j / k</b>(또는 ↑ ↓)는 카드를 옮기고, <b>Enter</b> 는 답 칸으로 가요. 보내면 다음 카드로 넘어가요.</p></div>
  <div class="gsec"><h3>보이지 않는 것</h3><p>Claude 일반 채팅(claude.ai·데스크톱 앱)은 관측할 수 없어요. Superset 터미널에서 실행한 Claude Code·Codex만 보여요.</p></div>
  <div class="gsec"><h3>무엇이 실제로 전송되나요</h3><p>입력한 글은 고른 그 터미널에만, 직접 타이핑한 것처럼 들어가요. 이 앱은 인터넷으로 아무것도 보내지 않아요.</p><p>보낸 기록은 시각·글자 수만 <code>data/sent.log</code> 에 남고 내용은 저장하지 않아요.</p><p>「/clear 후 보내기」는 먼저 /clear 를 보내고 입력창이 비어 돌아올 때까지(최대 10초) 확인한 뒤 지시를 보내요. 확인이 안 되면 지시는 보내지 않아요.</p><p>상세 맨 아래 「세션 닫기」는 그 터미널을 닫아요. 닫아도 대화 기록 파일은 남아 Superset에서 이어서 열 수 있어요.</p></div>
  <div class="gsec"><h3>Superset 안에서 열기</h3><p>워크스페이스의 새 브라우저 탭에 이 앱(포트 4777)을 열어 둘 수 있어요. 서버는 로그인할 때 launchd 로 자동 시작돼요.</p>
  <div class="gws">${ws.length ? ws.map((d) => `<div class="gwrow"><span title="${esc(d.worktreePath || '')}">${esc(d.name)}${d.branch ? ` <code>${esc(d.branch)}</code>` : ''}</span><button type="button" class="btn ghost" data-openpane="${esc(d.id)}">이 워크스페이스 탭에 열기</button></div>`).join('') : '<p class="muted">워크스페이스 정보를 아직 받지 못했어요.</p>'}</div>
  <p class="muted">직접 열려면 터미널에서:</p><div class="gcmd"><code class="wrap">${esc(cmdText)}</code><button type="button" class="btn ghost" data-copy="${esc(cmdText)}">복사</button></div></div>`;
}
function openGuide() { $('#guideBody').innerHTML = guideHtml(); $('#guide').hidden = false; $('#guideClose').focus(); }
function closeGuide() { $('#guide').hidden = true; try { localStorage.setItem('ao.guide.v1', '1'); } catch { /* ignore */ } }
function initGuide() {
  $('#helpBtn').addEventListener('click', openGuide);
  $('#guideClose').addEventListener('click', closeGuide);
  $('#guide').addEventListener('click', async (ev) => {
    if (ev.target.id === 'guide') return closeGuide();
    const c = ev.target.closest('[data-copy]');
    if (c) { try { await navigator.clipboard.writeText(c.dataset.copy); toast('복사했어요'); } catch { toast('복사하지 못했어요 — 직접 선택해서 복사하세요'); } return; }
    const o = ev.target.closest('[data-openpane]'); if (!o) return;
    o.disabled = true;
    try { await post('/api/open-pane', { workspaceId: o.dataset.openpane }); toast('Superset 워크스페이스에 새 탭을 열었어요'); } catch (err) { toast(`열지 못했어요: ${err.message}`); }
    o.disabled = false;
  });
  let seen = false; try { seen = localStorage.getItem('ao.guide.v1') === '1'; } catch { /* ignore */ }
  if (!seen) { const t = setInterval(() => { if (S.data) { clearInterval(t); openGuide(); } }, 300); }
}

function renderDetail(force) {
  const box = $('#detail');
  const e = allEmployees().find((x) => x.id === S.selectedId);
  if (!e) { box.innerHTML = ''; return; }
  if (S.composing && S.panel?.empId === e.id) { S.detailHeld = true; return; }
  const ef = effective(e);
  const reading = S.screenCtx.get(e.id);
  const screenModel = e.model === 'opencode' && reading && Date.now() - reading.at < 20000 ? reading.model : null;
  const back = S.view === 'office' && S.decReturn?.emp === e.id ? S.decReturn.id : null; // came here from a decision card on a narrow screen
  const key = JSON.stringify([e, ef.pose, S.demo, ctxOf(e)?.pct, screenModel, back]);
  if (!force && !changed('detail', key)) return;
  changed('detail', key);
  const fl = floorsMap().get(e.floorKey);
  const modelName = e.run ? runLabel(e.run) : screenModel;
  const modelTip = e.run ? `${e.run.source === 'selection' ? '선택된 모델' : '실제 요청 기록'}: ${e.run.provider ? `${e.run.provider}/` : ''}${e.run.model}${e.run.effort ? ` · ${e.run.effort}` : ''}` : screenModel ? 'OpenCode 화면에서 읽은 모델' : '아직 모델을 확인하지 못했어요';
  const links = [linkHtml('Superset에서 보기 (링크)', e.links?.superset), linkHtml('Codex 스레드 열기', e.links?.codex)].filter(Boolean);
  const hadFocus = S.panel && S.panel.el.contains(document.activeElement) ? { el: document.activeElement, s: document.activeElement.selectionStart, e: document.activeElement.selectionEnd } : null;
  const info = `<section><h3>현재 활동</h3><p class="act">${esc(e.activityLabel || '—')}</p>${e.activity?.verb ? `<p class="actline">${e.activity.tool ? `<code>${esc(e.activity.tool)}${e.activity.target ? ' ' + esc(e.activity.target) : ''}</code> ` : ''}<span class="verb" data-v="${esc(e.activity.verb)}">${esc(e.activity.verb)}</span></p>` : ''}<p class="srcline"><span class="src" data-src="${ef.src.kind}">${esc(ef.src.text)}</span><small>마지막 이벤트 ${esc(e.lastEventType || '—')} · ${fmtTime(e.lastEventAt)} (${rel(e.lastEventAt)})</small></p></section>
  <section><h3>실행 환경</h3><dl class="kv"><dt>워크스페이스</dt><dd>${esc(e.workspaceName || '—')}</dd><dt>브랜치</dt><dd><code>${esc(e.branch || '—')}</code></dd><dt>워크트리 경로</dt><dd><code class="wrap">${esc(e.worktreePath || '—')}</code></dd><dt>에이전트 ID</dt><dd><code>${esc(e.agentId || '—')}</code></dd></dl></section>
  ${orgHtml(e)}
  <section><h3>원래 채팅으로 이동</h3><div class="links">${links.join('') || '<p class="muted">연결된 링크 정보가 없어요. Superset 앱에서 직접 열어주세요.</p>'}${S.demo ? '' : '<button type="button" class="btn" id="openSuperset">Superset에서 열기</button>'}</div></section>
  <section class="closezone"><button type="button" class="btn danger small" id="closeSession" ${S.demo || e.state === 'offline' ? 'disabled' : ''} title="${S.demo ? '체험 모드에서는 닫을 수 없어요' : '이 터미널 세션 닫기'}">세션 닫기</button></section>`;
  box.innerHTML = `<div class="dresize" id="dresize" title="드래그해서 너비 조절" role="separator" aria-orientation="vertical"></div>
  <header class="dh"><div>${back ? `<button type="button" class="decret" id="decBackBtn">← 결정 ${esc(back)}</button>` : ''}<h2 tabindex="-1">${esc(e.title || e.workspaceName)}</h2><div class="tags"><span class="model" data-model="${esc(e.model)}" title="${esc(modelTip)}">${esc(MODEL_LABEL[e.model] || e.model)}${modelName ? ` · ${esc(modelName)}` : ''}</span><span class="tag">${esc(fl?.name || e.floorKey || '')}</span><span class="tag">${esc(deptIndex().get(e.id)?.name || '')}</span>${ctxGaugeHtml(e)}</div></div>
  <div class="dhbtns">${decOpenFor(e.id) ? `<button type="button" class="btn small decempbtn" id="decEmpBtn" title="이 세션이 올린 결정 카드 보기">결정 ${decOpenFor(e.id)}</button>` : ''}${canStop(e) ? '<button type="button" class="btn danger small stopbtn" id="stopBtn" title="지금 하던 일을 멈춰요 — 입력창에서 Esc 만 눌러도 같아요">■ 중단</button>' : ''}<button type="button" class="dots" id="dotsBtn" aria-haspopup="menu" title="더 보기 — 세션 닫기, Superset에서 보기">⋯</button><button type="button" class="x" id="detailClose" aria-label="상세 닫기 (Esc, 입력창 밖에서)">✕</button></div></header>
  <section class="sendbox" id="sendHost"></section>
`;
  mountPanel(e, hadFocus, info);
}

// ================= waiting modal =================
function renderModal() {
  const m = $('#modal'); m.hidden = !S.modalOpen;
  if (!S.modalOpen) return;
  const all = S.data?.waiting || [];
  const f = S.waitFilter;
  const cnt = { all: all.length, answer: all.filter((w) => w.kind === 'answer').length, approval: all.filter((w) => w.kind === 'approval').length };
  $('#waitSeg').innerHTML = [['all', '전체'], ['answer', '응답'], ['approval', '결재']].map(([k, l]) => `<button type="button" aria-pressed="${f === k}" data-wf="${k}">${l} <i>${cnt[k]}</i></button>`).join('');
  const list = all.filter((w) => f === 'all' || w.kind === f).sort((a, b) => a.since - b.since);
  const emps = new Map(allEmployees().map((e) => [e.id, e]));
  $('#waitList').innerHTML = list.length ? list.map((w) => {
    const e = emps.get(w.employeeId);
    const lk = e ? [linkHtml('원래 채팅 열기', e.links?.superset || e.links?.codex)].filter(Boolean)[0] : '';
    const inView = visibleEmployees().some((x) => x.id === w.employeeId);
    return `<article class="witem" data-kind="${esc(w.kind)}"><header><span class="kindchip" data-kind="${esc(w.kind)}">${w.kind === 'approval' ? '결재' : '응답'}</span><h3>${esc(w.title || e?.title || '(제목 없음)')}</h3></header>
      <dl><dt>요청 시각</dt><dd>${fmtTime(w.since)} · ${rel(w.since)}</dd><dt>층</dt><dd>${esc(floorName(w.floorKey))}</dd></dl>
      ${w.kind === 'approval' && !S.demo ? approvalHtml(w.employeeId, S.screens.get(w.employeeId)?.lines, `data-emp="${esc(w.employeeId)}"`) : ''}
      <div class="links">${lk || '<span class="muted">원래 링크 정보 없음</span>'}${inView ? `<button type="button" class="btn ${w.kind === 'approval' ? '' : 'ghost'}" data-pick="${esc(w.employeeId)}">${w.kind === 'approval' ? '상세 열기' : '직원 보기'}</button>` : ''}</div></article>`;
  }).join('') : '<p class="muted pad">대기 중인 항목이 없어요.</p>';
  for (const pre of $$('#waitList .apprraw')) pre.scrollTop = pre.scrollHeight;
}
function openModal() {
  S.modalOpen = true; refreshModalScreens(); clearInterval(S.modalTimer);
  S.modalTimer = setInterval(() => { if (document.visibilityState === 'visible') refreshModalScreens(); }, 3000);
  S.modalFrom = document.activeElement; renderModal(); $('#modalClose').focus();
}

// ================= 「결정」 view =================
// data: S.data.decisions from the server; an answer goes to the terminal of the session that posted the card
const DEC_OPEN = new Set(['답 필요', '검수뷰 확인']);
const decIsOpen = (i) => DEC_OPEN.has(i.status);
const decRank = (i) => (decIsOpen(i) ? (i.urgent ? 0 : 1) : 2);
const decCards = () => S.data?.decisions?.items || [];
const decProjects = () => [...new Set(decCards().map((i) => i.project || 'NER'))];
// which review files the server will open (it re-checks): .html in Ego, table/markdown files in the default app; others stay a plain path
const decOpenLabel = (p) => {
  const x = (/\.[^./]+$/.exec(p.toLowerCase()) || [''])[0];
  return x === '.html' ? '검수뷰 열기 (Ego)' : ['.tsv', '.csv', '.md'].includes(x) ? '파일 열기' : '';
};
const hhmm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// the recommendation belongs to the option whose mark it starts with (「ⓐ — 근거」); unmatched recommendations stay a separate line
function decRec(i) {
  const r = (i.recommend || '').trim(); const o = i.options.find((x) => x.key && r.startsWith(x.key));
  return o ? { key: o.key, why: r.slice(o.key.length).replace(/^[\s—–:·-]+/, '') } : { key: null, why: r };
}
// 「바뀜」: the card changed (options · recommendation · question) after it was last opened here; 「안 ⓒ 추가」 marks that option new
const decUnseen = (i) => !!(i.changed && i.changed.at > (i.seenAt || 0));
const decNewKeys = (i) => new Set((i.changed?.what || []).map((w) => /^안\s*(\S+?)\s*추가/.exec(w)?.[1]).filter(Boolean));

// the session that posted a card = the employee on its reply terminal (the desk 「결정 N」 tag matches the same way);
// gone or 퇴근 = not found, the same condition under which an answer is not sent
const decPoster = (i) => allEmployees().find((e) => e.id === i.term && e.state !== 'offline') || null;
const decCanSide = () => $('#main').clientWidth >= DEC_SIDE_MIN;
const DEC_SIDE_MIN = 800; // px of #main below which a card and a session panel do not fit side by side
// 「올린 세션 →」: that session's detail panel opens beside the card, which stays (with the answer being written).
// Too narrow for both: the office's own detail panel, which then shows 「← 결정 <id>」 to come back.
function openDecPoster(cardId) {
  const card = decCards().find((x) => x.id === cardId); const emp = card && decPoster(card); if (!emp) return;
  if (decCanSide()) { S.decSide = true; S.decReturn = null; S.decSel = cardId; S.decPane = 'detail'; openDetail(emp.id); rerenderDec(); return; }
  S.decReturn = { id: cardId, emp: emp.id, mode: S.decMode, only: S.decEmp };
  setView('office'); showInOffice(emp.id); openDetail(emp.id);
  $('#detail').scrollIntoView({ block: 'start' });
}
function backToDecision() {
  const r = S.decReturn; if (!r) return;
  S.decReturn = null; S.decEmp = r.only; S.decMode = r.mode; S.decSel = r.id; S.decPane = 'detail';
  setView('decisions'); $('#viewDecisions .ddet .dq')?.focus({ preventScroll: true });
}

// ---- files into an answer (paste · drop · 📎): the same upload as a session's composer (uploadFiles), the path goes into the answer.
// The answer box is re-drawn whenever a card changes, so the upload does not hold on to elements: it writes to whichever box shows
// this card at that moment and always to the card's draft; its progress · error line is kept in S.decUp for the same reason.
function decUploader(id) {
  const live = () => $(`#viewDecisions [data-dans="${CSS.escape(id)}"]`);
  const draft = () => S.drafts.get('dec:' + id) || '';
  const text = {
    get value() { return live()?.value ?? draft(); }, set value(v) { const t = live(); if (t) t.value = v; setDecDraft(id, v); },
    get selectionStart() { return live()?.selectionStart ?? draft().length; }, set selectionStart(n) { const t = live(); if (t) t.selectionStart = n; },
    get selectionEnd() { return live()?.selectionEnd ?? draft().length; }, set selectionEnd(n) { const t = live(); if (t) t.selectionEnd = n; },
    dispatchEvent() {}, focus() { live()?.focus(); },
  };
  const err = { set textContent(v) { if (v) S.decUp.set(id, v); else S.decUp.delete(id); const p = $(`#viewDecisions [data-dupl="${CSS.escape(id)}"]`); if (p) p.textContent = v; } };
  return (files) => uploadFiles(text, err, files);
}

// ---- 「쓰는 동안 바뀌었어요」: what the card looked like when the user started typing its answer
const decSig = (i) => ({ at: i.changed?.at || 0, ask: i.ask, rec: i.recommend, opts: i.options.map((o) => [o.key, `${o.text}\n${o.effect || ''}`]) });
function setDecDraft(id, v) {
  S.drafts.set('dec:' + id, v);
  if (!v.trim()) S.decBase.delete(id);
  else if (!S.decBase.has(id)) { const c = decCards().find((x) => x.id === id); if (c) S.decBase.set(id, decSig(c)); }
}
// what moved on the card since then (null = nothing, or no answer being written)
function decDrift(i) {
  const b = S.decBase.get(i.id); if (!b || !(S.drafts.get('dec:' + i.id) || '').trim()) return null;
  const n = decSig(i); const what = []; const old = new Map(b.opts); const now = new Set(n.opts.map(([k]) => k));
  for (const [k, t] of n.opts) { if (!old.has(k)) what.push(`안 ${k} 추가`); else if (old.get(k) !== t) what.push(`안 ${k} 바뀜`); }
  for (const [k] of b.opts) if (!now.has(k)) what.push(`안 ${k} 빠짐`);
  if (n.rec !== b.rec) what.push('추천 바뀜');
  if (n.ask !== b.ask) what.push('정할 것 바뀜');
  if (!what.length && n.at === b.at) return null;
  return what.length ? what : (i.changed?.what?.length ? i.changed.what : ['내용 바뀜']);
}

// ---- which cards are on screen, in list order
// several projects post cards: group by project, then category (one project: category only); urgent cards first inside a group
function decGroups(items) {
  const multi = decProjects().length > 1; const gk = (it) => (multi ? `${it.project} · ${it.category}` : it.category);
  const groups = new Map();
  for (const it of items) { if (!groups.has(gk(it))) groups.set(gk(it), []); groups.get(gk(it)).push(it); }
  return [...groups.entries()]
    .map(([c, l]) => ({ c, p: l[0].project, l: l.sort((a, b) => decRank(a) - decRank(b) || b.updated - a.updated) }))
    .sort((a, b) => (multi ? a.p.localeCompare(b.p, 'ko') : 0) || Math.min(...a.l.map(decRank)) - Math.min(...b.l.map(decRank)) || a.c.localeCompare(b.c, 'ko'));
}
const decMine = () => (S.decEmp ? decCards().filter((i) => i.term === S.decEmp) : decCards());
// 「답할 것」 = open cards; 「지난 결정」 = 전달됨 · 끝, narrowed by project · category · text (question, detail, thread)
function decShown() {
  if (S.decMode !== 'past') return decGroups(decMine().filter(decIsOpen));
  const { proj, cat, q } = S.decPast; const needle = q.trim().toLowerCase();
  return decGroups(decMine().filter((i) => !decIsOpen(i) && (!proj || i.project === proj) && (!cat || i.category === cat)
    && (!needle || [i.ask, i.detail, ...i.thread.map((t) => t.text)].join('\n').toLowerCase().includes(needle))));
}
const decOrder = () => decShown().flatMap(({ l }) => l);

// list (left): one line per card — status dot · id · the question clamped to two lines
function decItem(i) {
  const open = decIsOpen(i);
  const tags = `${i.urgent && open ? '<span class="durg">급함</span>' : ''}${decUnseen(i) ? '<span class="dchg">바뀜</span>' : ''}${open ? '' : `<span class="dstx">${esc(i.status)}</span>`}`;
  return `<button type="button" class="ditem" data-dsel="${esc(i.id)}" data-st="${esc(i.status)}" aria-current="${i.id === S.decSel}"><span class="ddot" title="${esc(i.status)}"></span>`
    + `<span class="dit"><span class="ditop"><b class="did">${esc(i.id)}</b>${tags}</span><span class="dask">${esc(i.ask || '(정할 것 없음)')}</span></span></button>`;
}
// one option: its mark, its name and (new cards) what picking it does; the recommended one carries the tag and the reason under it
function decOptionHtml(i, o, rec, nk, ro) {
  const isRec = o.key === rec.key;
  const inner = `<b class="dk">${esc(o.key)}</b><span class="dotx"><span class="dname${o.effect ? ' big' : ''}">${esc(o.text)}</span>${o.effect ? `<span class="deff">${esc(o.effect)}</span>` : ''}</span>`
    + `${nk.has(o.key) ? '<span class="dtag new">새 안</span>' : ''}${isRec ? '<span class="dtag">추천</span>' : ''}`;
  const btn = ro ? `<div class="dopt ro">${inner}</div>` : `<button type="button" class="dopt" data-dopt="${esc(i.id)}" data-k="${esc(o.key)}">${inner}</button>`;
  return `<div class="doptw${isRec ? ' rec' : ''}">${btn}${isRec && rec.why ? `<p class="dwhy">${esc(rec.why)}</p>` : ''}</div>`;
}
// 예시: one row per example — 「지금」 and 「맞는 값」 in different colours; the last two columns only when some row has them
function decExamplesHtml(i) {
  const cols = [['name', '예시'], ['now', '지금'], ['want', '맞는 값'], ['why', '왜']].filter(([k], n) => n < 2 || i.examples.some((e) => e[k]));
  return `<section class="dsec dkey"><h4>예시</h4><table class="dex"><thead><tr>${cols.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead>`
    + `<tbody>${i.examples.map((e) => `<tr>${cols.map(([k, l]) => `<td class="dex-${k}" data-l="${l}">${esc(e[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></section>`;
}
const decThreadHtml = (t) => `<li class="${t.who === '사용자' ? 'me' : 'ai'}${t.local ? ' local' : ''}"><small>${esc(t.who || '?')}${t.at ? ' · ' + hhmm(t.at) : ''}${t.local ? ' · 전달됨 (결정목록이 아직 기록하기 전)' : ''}</small><div>${esc(t.text).replace(/\n/g, '<br>')}</div></li>`;
// detail (right). New cards (problem · examples): meta · question · 뭐가 문제인지 · 예시 · 어떻게 할지 · review file · detail folded under 「더 보기」 · thread.
// Older cards (neither): meta · question · detail · review file · names · options · thread, as before. The answer bar sits below the scroller.
// ro (지난 결정): the same card, read only — options are not buttons and there is no answer bar
function decDetail(i, ro) {
  const err = S.decErr.get(i.id); const sending = S.decSending.has(i.id); const rec = decRec(i); const lab = i.review ? decOpenLabel(i.review) : ''; const nk = decNewKeys(i);
  const drift = ro ? null : decDrift(i);
  const fresh = !!(i.problem || i.examples.length);
  const poster = decPoster(i);
  const from = poster ? `<button type="button" class="dfrom" data-dfrom="${esc(i.id)}" title="이 카드를 올린 세션의 대화를 옆에 열어요">올린 세션: ${esc(trunc(poster.title || poster.workspaceName || '(제목 없음)', 30))} →</button>`
    : ro ? '' : '<span class="dnofrom">올린 세션을 찾지 못함</span>';
  const meta = `${decProjects().length > 1 ? `<span>${esc(i.project)}</span>` : ''}<span>${esc(i.category)}</span><b class="did">${esc(i.id)}</b><span class="dst" data-st="${esc(i.status)}">${esc(i.status)}</span>`
    + `${i.urgent && decIsOpen(i) ? '<span class="durg">급함</span>' : ''}${i.bet ? `<span>벌 ${esc(i.bet)}</span>` : ''}${from}`;
  const problem = i.problem ? `<section class="dsec dkey"><h4>뭐가 문제인지</h4><ul class="dprob">${i.problem.split('\n').filter((l) => l.trim()).map((l) => `<li>${esc(l)}</li>`).join('')}</ul></section>` : '';
  const review = i.review
    ? `<p class="drev">${lab ? `<button type="button" class="btn" data-dreview="${esc(i.id)}">${lab}</button> ` : '<span class="muted">검수 파일</span> '}<code title="${esc(i.review)}">${esc(lab ? i.review.split('/').pop() : i.review)}</code></p>`
    : '';
  // a name already shown as an example is not repeated here (all of them: no box)
  const exNames = new Set(i.examples.map((e) => e.name.trim())); const nameList = i.names.filter((n) => !exNames.has(n.trim()));
  const names = nameList.length ? `<section class="dsec"><h4>상품명 원문 ${nameList.length}줄</h4><ol class="dnames">${nameList.map((n) => `<li>${esc(n)}</li>`).join('')}</ol></section>` : '';
  const hint = ro ? '' : ' <small>누르면 답 칸에 들어가요 (키 a · b · c…)</small>';
  const options = (i.options.length ? `<section class="dsec${fresh ? ' dkey' : ''}"><h4>${fresh ? '어떻게 할지' : '안'}${hint}</h4><div class="dopts">${i.options.map((o) => decOptionHtml(i, o, rec, nk, ro)).join('')}</div></section>` : '')
    + (!rec.key && rec.why ? `<p class="drec"><b>추천</b> ${esc(rec.why)}</p>` : '');
  const detail = i.detail ? `<div class="ddetail md">${renderMarkdown(i.detail)}</div>` : '';
  const more = detail ? `<details class="dmore" data-dmore="${esc(i.id)}" ${S.decMore.has(i.id) ? 'open' : ''}><summary>더 보기</summary>${detail}</details>` : '';
  const thread = i.thread.length ? `<section class="dsec"><h4>주고받은 말</h4><ol class="dthread">${i.thread.map(decThreadHtml).join('')}</ol></section>` : '';
  const answer = ro ? '' : `<div class="dans">${drift ? `<p class="ddrift" role="status">쓰는 동안 바뀌었어요 — ${esc(drift.join(' · '))}</p>` : ''}${err ? `<p class="errtxt">${esc(err)}</p>` : ''}<div class="dansrow">`
    + `<textarea data-dans="${esc(i.id)}" rows="2" aria-label="${esc(i.id)} 답" placeholder="답 — Enter 보내기 · Shift+Enter 줄바꿈 (줄바꿈은 「 / 」로 바뀌어 한 줄로 가요)"></textarea>`
    + `<div class="dansbtns"><button type="button" class="btn ghost small" data-dattach="${esc(i.id)}" title="파일을 올려 경로를 답에 넣어요 — 답 칸에 끌어다 놓거나 붙여넣어도 돼요">📎 파일</button>`
    + `<button type="button" class="btn" data-dsend="${esc(i.id)}" ${sending ? 'disabled' : ''}>${sending ? '보내는 중…' : '보내기'}</button></div></div>`
    + `<p class="errtxt dupl" data-dupl="${esc(i.id)}" role="status">${esc(S.decUp.get(i.id) || '')}</p></div>`;
  const body = fresh ? [problem, i.examples.length ? decExamplesHtml(i) : '', names, options, review, more, thread] : [detail, review, names, options, thread];
  return `<div class="ddet" data-did="${esc(i.id)}"><div class="ddscroll"><div class="ddin">
    <button type="button" class="dback" data-dback>← 목록</button>
    <p class="dmeta">${meta}</p>
    ${i.badStatus ? '<p class="dwarn">상태 값 이상 — 「답 필요」로 봤어요</p>' : ''}
    ${i.changed ? `<p class="dchgline"><span class="dchg">바뀜</span> ${hhmm(i.changed.at)}${i.changed.what.length ? ' — ' + esc(i.changed.what.join(' · ')) : ''}</p>` : ''}
    <h3 class="dq" tabindex="-1">${esc(i.ask || '(정할 것 없음)')}</h3>
    ${body.filter(Boolean).join('\n    ')}
  </div></div>
  ${answer}</div>`;
}
// 지난 결정: project (only when several) · category pickers and a text box
function decPastTools() {
  const done = decMine().filter((i) => !decIsOpen(i)); const P = S.decPast; const ko = (a, b) => a.localeCompare(b, 'ko');
  const projs = [...new Set(done.map((i) => i.project))].sort(ko);
  if (P.proj && !projs.includes(P.proj)) P.proj = '';
  const cats = [...new Set(done.filter((i) => !P.proj || i.project === P.proj).map((i) => i.category))].sort(ko);
  if (P.cat && !cats.includes(P.cat)) P.cat = '';
  const opts = (l, cur) => l.map((v) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
  return `<div class="dpast">${projs.length > 1 ? `<label><span class="sr">부서</span><select data-dpf="proj"><option value="">부서 전체</option>${opts(projs, P.proj)}</select></label>` : ''}`
    + `<label><span class="sr">카테고리</span><select data-dpf="cat"><option value="">카테고리 전체</option>${opts(cats, P.cat)}</select></label>`
    + '<label><span class="sr">지난 결정에서 찾기</span><input type="search" data-dpq placeholder="정할 것 · 내용 · 대화에서 찾기" autocomplete="off"></label></div>';
}
// the view fills what is left of the window, so the list and the card scroll on their own
function fitDecBox() {
  const box = $('#viewDecisions'); if (!box || box.hidden) return;
  const top = box.getBoundingClientRect().top + window.scrollY;
  const padB = parseFloat(getComputedStyle($('.main')).paddingBottom) || 0;
  const h = Math.max(360, window.innerHeight - top - padB - 4) + 'px';
  if (box.style.height !== h) box.style.height = h;
  // one pane at a time when the view itself is narrow: a small window, or the session panel open beside it
  box.toggleAttribute('data-narrow', box.clientWidth <= DEC_NARROW);
  if (decSideOn()) fitDetail();
}
const DEC_NARROW = 728; // = a 760px window minus the page padding
function renderDecisions(force) {
  if (S.view !== 'decisions') return;
  const box = $('#viewDecisions');
  fitDecBox();
  if (S.decComposing) { S.decHeld = true; return; } // re-rendering mid-syllable would break the Korean IME
  const mine = decMine(); const past = S.decMode === 'past';
  const nOpen = mine.filter(decIsOpen).length; const nPast = mine.length - nOpen;
  if (nOpen) S.decAllDone = false;
  const tools = past ? decPastTools() : ''; // also drops a picked project · category that no longer exists
  const gl = decShown(); const order = gl.flatMap(({ l }) => l);
  if (!order.some((i) => i.id === S.decSel)) S.decSel = order[0]?.id || null; // opening picks the urgent (else first) card
  const sel = order.find((i) => i.id === S.decSel);
  if (!sel) S.decPane = 'list';
  const seg = [['open', '답할 것', nOpen], ['past', '지난 결정', nPast]].map(([k, l, n]) => `<button type="button" data-dmode="${k}" aria-pressed="${(past ? 'past' : 'open') === k}">${l} <i>${n}</i></button>`).join('');
  const keys = past ? 'j/k·↑↓ 카드 이동' : 'a b c… 안 고르기 · j/k·↑↓ 카드 이동 · Enter 답 쓰기';
  const filt = S.decEmp ? `<p class="dfilt">${esc(allEmployees().find((e) => e.id === S.decEmp)?.title || '이 세션')} 카드만 <button type="button" class="btn ghost small" data-dall>전체 보기</button></p>` : '';
  const none = past ? (nPast ? '찾는 카드가 없어요.' : '지난 결정이 아직 없어요.') : (S.decAllDone ? '모두 답했어요.' : '답할 카드가 없어요.');
  const list = gl.map(({ c, l }) => `<section class="dgrp"><h3 class="dcat">${esc(c)}${past ? '' : ` <i>${l.length}</i>`}</h3>${l.map(decItem).join('')}</section>`).join('');
  const html = `<div class="dhead"><h1>결정</h1><div class="seg" role="group" aria-label="카드 종류">${seg}</div><small class="muted dkeys">${keys}</small></div>
    <div class="declay" data-pane="${S.decPane}"><nav class="dlist" aria-label="결정 카드 목록">${filt}${tools}${list || `<p class="muted pad dnonel">${none}</p>`}</nav>${sel ? decDetail(sel, past) : `<div class="ddet dnone"><p>${none}</p></div>`}</div>`;
  if (!force && box.dataset.dh === html) return;
  const ae = document.activeElement; const inBox = ae && box.contains(ae);
  const foc = inBox && ae.dataset.dans ? { sel: `[data-dans="${CSS.escape(ae.dataset.dans)}"]`, s: ae.selectionStart, e: ae.selectionEnd }
    : inBox && ae.matches('[data-dpq]') ? { sel: '[data-dpq]', s: ae.selectionStart, e: ae.selectionEnd } : null;
  const ls = box.querySelector('.dlist')?.scrollTop || 0; const ds = box.querySelector('.ddscroll'); const dTop = ds && ds.closest('.ddet').dataset.did === S.decSel ? ds.scrollTop : 0;
  box.dataset.dh = html; box.innerHTML = html;
  const nl = box.querySelector('.dlist'); if (nl) nl.scrollTop = ls;
  const nd2 = box.querySelector('.ddscroll'); if (nd2) nd2.scrollTop = dTop;
  for (const t of box.querySelectorAll('[data-dans]')) t.value = S.drafts.get('dec:' + t.dataset.dans) || '';
  const pq = box.querySelector('[data-dpq]'); if (pq) pq.value = S.decPast.q;
  if (foc) { const t = box.querySelector(foc.sel); if (t) { t.focus({ preventScroll: true }); t.setSelectionRange(foc.s, foc.e); } }
  // the card on screen counts as opened (narrow: only once its detail pane shows)
  if (sel && decUnseen(sel) && (S.decPane === 'detail' || !box.hasAttribute('data-narrow'))) {
    const k = `${sel.id}:${sel.changed.at}`;
    if (!S.decSeenPosted.has(k)) { S.decSeenPosted.add(k); post('/api/decisions/seen', { id: sel.id }).then(refreshState).catch(() => S.decSeenPosted.delete(k)); }
  }
}
const rerenderDec = () => renderDecisions(true);
// go to the 「결정」 view: one card (notification), one session's cards (desk · detail 「결정 N」), or all of them (whiteboard · menu)
function openDecisions({ id = null, emp = null } = {}) {
  S.decEmp = emp; S.decMode = 'open';
  if (id) { S.decSel = id; S.decPane = 'detail'; } else { S.decPane = 'list'; if (emp) S.decSel = null; }
  if (S.view !== 'decisions') setView('decisions'); else rerenderDec();
}
async function sendDecision(id) {
  if (S.decSending.has(id)) return;
  const text = (S.drafts.get('dec:' + id) || '').trim();
  if (!text) { S.decErr.set(id, '답을 적어 주세요'); rerenderDec(); return; }
  // the card moved while the answer was being written: ask once before it goes (the typed answer stays either way)
  const card = decCards().find((x) => x.id === id); const drift = card && decDrift(card);
  if (drift && !(await askConfirm({ title: '쓰는 동안 카드가 바뀌었어요', lines: [esc(drift.join(' · ')), '쓴 답은 그대로 있어요.'], ok: '그래도 보내기', cancel: '다시 보기' }))) return;
  // what comes after this card: an urgent one first, else the next card down the list (wrapping to the top)
  const open = decOrder().filter(decIsOpen); const at = open.findIndex((i) => i.id === id); const rest = open.filter((i) => i.id !== id);
  const next = rest.find((i) => i.urgent) || (at >= 0 ? open.slice(at + 1).concat(open.slice(0, at))[0] : rest[0]) || null;
  S.decSending.add(id); S.decErr.delete(id); rerenderDec();
  let sent = false;
  try {
    const r = await post('/api/decisions/send', { id, text });
    sent = true; S.drafts.delete('dec:' + id); S.decBase.delete(id);
    if (S.decSel === id) { S.decSel = next?.id || null; S.decPane = next ? 'detail' : 'list'; if (!next) S.decAllDone = true; }
    toast(r.clearedLine ? `결정목록 입력줄에 있던 「${trunc(r.clearedLine, 40)}」를 비우고 보냈어요` : '결정목록 세션에 보냈어요');
    await refreshState();
  } catch (err) { if (!sent) S.decErr.set(id, err.message); } // the typed answer stays in the box
  finally { S.decSending.delete(id); rerenderDec(); if (sent) $('#viewDecisions .ddet .dq')?.focus({ preventScroll: true }); }
}
// an option's mark goes to the front of the answer (replacing another option's mark), then the answer box takes the focus
function pickDecOption(id, k) {
  const box = $('#viewDecisions'); const card = decCards().find((x) => x.id === id);
  const v = S.drafts.get('dec:' + id) || ''; const cur = (card?.options || []).map((o) => o.key).find((x) => v.startsWith(x));
  const nv = cur ? k + v.slice(cur.length) : k + (v ? ' ' + v : ' ');
  setDecDraft(id, nv); S.decPane = 'detail'; rerenderDec();
  const t = box.querySelector(`[data-dans="${CSS.escape(id)}"]`); if (t) { t.focus({ preventScroll: true }); t.setSelectionRange(nv.length, nv.length); }
}
// keys outside any input: a b c… = that option, j/k · ↑↓ = previous/next card, Enter = the answer box.
// Letters are read from the physical key (ev.code) so they also work while the Korean keyboard is on.
function decKey(ev) {
  if (S.view !== 'decisions' || ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey || ev.isComposing) return;
  if (S.modalOpen || !$('#guide').hidden || !$('#newDlg').hidden || !$('#deptDlg').hidden || !$('#shellWin').hidden || $('#confirmDlg')) return;
  const ae = document.activeElement; const tag = ae?.tagName; if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
  const box = $('#viewDecisions'); const order = decOrder(); const letter = /^Key([A-K])$/.exec(ev.code)?.[1].toLowerCase();
  const step = letter === 'j' || ev.key === 'ArrowDown' ? 1 : letter === 'k' || ev.key === 'ArrowUp' ? -1 : 0;
  if (step) {
    if (!order.length) return;
    ev.preventDefault();
    const i = order.findIndex((c) => c.id === S.decSel);
    S.decSel = order[Math.min(Math.max(i + step, 0), order.length - 1)].id; rerenderDec();
    box.querySelector('.ditem[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  const card = order.find((c) => c.id === S.decSel); if (!card || S.decMode === 'past') return;
  if (ev.key === 'Enter') {
    if (/^(BUTTON|A|SUMMARY)$/.test(tag)) return; // Enter on a focused button presses that button
    ev.preventDefault(); S.decPane = 'detail'; rerenderDec();
    box.querySelector(`[data-dans="${CSS.escape(card.id)}"]`)?.focus();
    return;
  }
  if (!letter) return;
  // ⓐ ⓑ ⓒ (or a b c) marks are matched by letter; cards with other marks (1 2 3 …) go by position
  const n = letter.charCodeAt(0) - 97; const circ = (x) => String.fromCodePoint(0x24d0 + x);
  const lettered = card.options.some((o) => /^[ⓐ-ⓩa-z]$/i.test(o.key));
  const o = lettered ? card.options.find((x) => x.key === circ(n) || x.key.toLowerCase() === letter) : card.options[n];
  if (!o) return;
  ev.preventDefault(); pickDecOption(card.id, o.key);
}
function wireDecisions() {
  const box = $('#viewDecisions');
  box.addEventListener('input', (e) => {
    const t = e.target.closest('[data-dans]');
    if (t) { setDecDraft(t.dataset.dans, t.value); if (!t.value.trim() && box.querySelector('.ddrift')) rerenderDec(); return; }
    if (e.target.matches('[data-dpq]')) { S.decPast.q = e.target.value; rerenderDec(); }
  });
  box.addEventListener('change', (e) => {
    const f = e.target.closest('[data-dpf]'); if (!f) return;
    S.decPast[f.dataset.dpf] = f.value; if (f.dataset.dpf === 'proj') S.decPast.cat = '';
    rerenderDec();
  });
  box.addEventListener('compositionstart', (e) => { if (e.target.closest('[data-dans],[data-dpq]')) S.decComposing = true; });
  box.addEventListener('compositionend', () => { S.decComposing = false; if (S.decHeld) { S.decHeld = false; setTimeout(rerenderDec, 0); } });
  box.addEventListener('keydown', (e) => {
    const t = e.target.closest('[data-dans]');
    if (t && e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); sendDecision(t.dataset.dans); }
  });
  // pasted files · images, and the 📎 picker (one file input outside the re-drawn html)
  box.addEventListener('paste', (e) => {
    const t = e.target.closest('[data-dans]'); const l = [...(e.clipboardData?.files || [])]; if (!t || !l.length) return;
    e.preventDefault(); decUploader(t.dataset.dans)(l);
  });
  const file = Object.assign(document.createElement('input'), { type: 'file', multiple: true, hidden: true, id: 'decFile' }); let fileFor = null;
  document.body.appendChild(file);
  file.addEventListener('change', () => { const l = [...file.files]; file.value = ''; if (l.length && fileFor) decUploader(fileFor)(l); });
  box.addEventListener('toggle', (e) => { const d = e.target.closest?.('[data-dmore]'); if (d) S.decMore[d.open ? 'add' : 'delete'](d.dataset.dmore); }, true);
  box.addEventListener('click', async (e) => {
    const md = e.target.closest('[data-dmode]'); if (md) { S.decMode = md.dataset.dmode; S.decPane = 'list'; S.decSel = null; rerenderDec(); return; }
    const sl = e.target.closest('[data-dsel]'); if (sl) { S.decSel = sl.dataset.dsel; S.decPane = 'detail'; rerenderDec(); box.querySelector('.ddet .dq')?.focus?.({ preventScroll: true }); return; }
    if (e.target.closest('[data-dall]')) { S.decEmp = null; rerenderDec(); return; }
    if (e.target.closest('[data-dback]')) { S.decPane = 'list'; rerenderDec(); box.querySelector('.ditem[aria-current="true"]')?.focus(); return; }
    const fr = e.target.closest('[data-dfrom]'); if (fr) return openDecPoster(fr.dataset.dfrom);
    const at = e.target.closest('[data-dattach]'); if (at) { fileFor = at.dataset.dattach; file.click(); return; }
    const op = e.target.closest('[data-dopt]'); if (op) return pickDecOption(op.dataset.dopt, op.dataset.k);
    const rv = e.target.closest('[data-dreview]');
    if (rv) { try { await post('/api/decisions/open', { id: rv.dataset.dreview }); toast('열었어요'); } catch (err) { toast(`열지 못했어요: ${err.message}`); } return; }
    const sd = e.target.closest('[data-dsend]'); if (sd) sendDecision(sd.dataset.dsend);
  });
  document.addEventListener('keydown', decKey);
  // the window shrank under the open session panel: move on to the office detail, as a narrow screen does from the start
  window.addEventListener('resize', () => { if (decSideOn() && S.selectedId && S.decSel && !decCanSide()) { S.decSide = false; layout(); openDecPoster(S.decSel); } else fitDecBox(); });
}
function closeModal() { S.modalOpen = false; clearInterval(S.modalTimer); $('#modal').hidden = true; (document.contains(S.modalFrom) ? S.modalFrom : $('#map'))?.focus?.(); }

// ================= reports view =================
async function fetchReport(id) {
  if (S.reportCache.has(id)) return;
  S.reportCache.set(id, { status: 'loading' }); renderReports(true);
  const gen = S.gen;
  try {
    const res = await fetch(api('/api/report', { id }));
    const body = await res.json();
    if (gen !== S.gen) return;
    S.reportCache.set(id, body.ok === false || !res.ok ? { status: 'err', error: body.error || String(res.status), hint: body.hint || 'Superset에서 원래 터미널을 열어 확인하세요' } : { status: 'ok', md: String(body.markdown ?? ''), at: body.at });
  } catch (err) { if (gen !== S.gen) return; S.reportCache.set(id, { status: 'err', error: err.message, hint: 'Superset에서 원래 터미널을 열어 확인하세요' }); }
  renderReports(true);
}
// 봤음/안 봄: S.acks[id] = time marked seen (absent = 안 봄). Every bulk action keeps the previous set for 「되돌리기」.
function toastUndo(msg, undo) {
  const t = $('#toast'); t.textContent = msg + ' '; const b = document.createElement('button'); b.type = 'button'; b.className = 'toastbtn'; b.textContent = '되돌리기';
  b.addEventListener('click', () => { undo(); t.hidden = true; clearTimeout(toast._t); }); t.appendChild(b); t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 9000);
}
function setSeen(ids, seen, label) {
  const prev = { ...S.acks }; const now = Date.now(); let n = 0;
  for (const id of ids) { if (seen && !S.acks[id]) { S.acks[id] = now; n++; } else if (!seen && S.acks[id]) { delete S.acks[id]; n++; } }
  if (!n) return;
  saveAcks(); renderAll(true);
  if (label) toastUndo(`${label} (${n}개)`, () => { S.acks = prev; saveAcks(); renderAll(true); });
}
const reportsShown = () => { const f = S.reportFilter; return reportsList().filter((r) => f === 'all' || (f === 'unacked' ? !isAcked(r.id) : isAcked(r.id))); };
function renderReports(force) {
  if (S.view !== 'reports') return;
  const list = reportsList();
  const un = list.filter((r) => !isAcked(r.id)).length;
  const sig = [list, S.acks, S.reportFilter, S.acceptMode, [...S.reportUI], [...S.reportCache].map(([k, v]) => [k, v.status]), S.demo, Math.floor(Date.now() / 30000), [...S.reportSel], S.reportGroup, [...S.reportCollapsed], S.reportFocus];
  if (!force && !changed('reports', sig)) return;
  changed('reports', sig);
  const f = S.reportFilter;
  const shown = reportsShown();
  const ids = new Set(shown.map((r) => r.id)); for (const id of [...S.reportSel]) if (!ids.has(id)) S.reportSel.delete(id);
  const emps = new Map(allEmployees().map((e) => [e.id, e]));
  const box = $('#viewReports');
  const keep = window.scrollY; const keepBox = box.scrollTop;
  const nSel = S.reportSel.size; const shownUn = shown.filter((r) => !isAcked(r.id)).length;
  const today0 = new Date().setHours(0, 0, 0, 0); const beforeToday = shown.filter((r) => !isAcked(r.id) && r.at < today0).length;
  let body;
  if (!shown.length) body = `<p class="muted pad">${list.length ? '이 필터에 해당하는 보고가 없어요.' : '최근 24시간 동안 완료 보고가 없어요.'}</p>`;
  else if (!S.reportGroup) body = shown.map((r) => reportItemHtml(r, emps.get(r.employeeId))).join('');
  else {
    const groups = new Map(); for (const r of shown) { if (!groups.has(r.employeeId)) groups.set(r.employeeId, []); groups.get(r.employeeId).push(r); }
    body = [...groups].map(([eid, rs]) => {
      const e = emps.get(eid); const gu = rs.filter((r) => !isAcked(r.id)).length; const col = S.reportCollapsed.has(eid);
      return `<section class="rgroup"><header class="rghead"><button type="button" class="rgtoggle" data-rgc="${esc(eid)}" aria-expanded="${!col}"><span class="car">${col ? '▸' : '▾'}</span><span class="dot ${esc(rs[0].model)}"></span><b>${esc(e?.title || rs[0].title || '(제목 없음)')}</b><small>안 봄 ${gu} / ${rs.length}</small></button><button type="button" class="btn ghost small" data-rgall="${esc(eid)}" ${gu ? '' : 'disabled'}>이 직원 모두 봤음</button></header>${col ? '' : `<div class="rgbody">${rs.map((r) => reportItemHtml(r, e)).join('')}</div>`}</section>`;
    }).join('');
  }
  box.innerHTML = `<div class="rhead"><div><h1>완료 보고함</h1><p class="muted">최근 24시간 동안 끝난 작업의 최종 답변이에요. 본문을 열어도 자동으로 「봤음」이 되지 않아요 — 줄의 「안 봄/봤음」 칩을 눌러 바꿔요.</p></div>
    <div class="accept" role="radiogroup" aria-label="보고 접수 방식"><label><input type="radio" name="accept" value="auto" ${S.acceptMode === 'auto' ? 'checked' : ''}> 자동 접수</label><label><input type="radio" name="accept" value="manual" ${S.acceptMode === 'manual' ? 'checked' : ''}> 수동 접수</label>
    <small>${S.acceptMode === 'auto' ? '완료되면 자리에서 보고 동작을 한 번 하고 원래대로 돌아가요. (자동 접수 ≠ 봤음)' : '봤음 처리할 때까지 직원이 자리에서 클립보드를 들고 기다려요.'}</small></div></div>
    <div class="rbar" role="toolbar" aria-label="보고 일괄 처리">
      <label class="rall"><input type="checkbox" data-rselall ${shown.length && nSel === shown.length ? 'checked' : ''} ${shown.length ? '' : 'disabled'}> 전체 선택${nSel ? ` <b>${nSel}</b>` : ''}</label>
      <button type="button" class="btn small" data-rbulk="seen" ${nSel ? '' : 'disabled'}>선택 항목 봤음</button>
      <button type="button" class="btn ghost small" data-rbulk="unseen" ${nSel ? '' : 'disabled'}>선택 항목 안 봄</button>
      <button type="button" class="btn small" data-rbulk="all" ${shownUn ? '' : 'disabled'}>모두 봤음</button>
      <button type="button" class="btn ghost small" data-rbulk="old" ${beforeToday ? '' : 'disabled'} title="오늘 0시 이전에 끝난 안 본 보고">오늘 이전 모두 봤음</button>
      <span class="sp"></span>
      <label class="rgrp"><input type="checkbox" data-rgroup ${S.reportGroup ? 'checked' : ''}> 직원별 묶기</label>
      <div class="seg" role="group" aria-label="보고 필터">${[['all', '전체', list.length], ['unacked', '안 봄', un], ['acked', '봤음', list.length - un]].map(([k, l, n]) => `<button type="button" data-rf="${k}" aria-pressed="${f === k}">${l} <i>${n}</i></button>`).join('')}</div>
      <small class="muted rkeys">j/k·↑↓ 이동 · x 선택 · e 봤음/안 봄 · Enter 열기</small>
    </div>
    <div class="rlist">${body}</div>`;
  const sa = box.querySelector('[data-rselall]'); if (sa) sa.indeterminate = nSel > 0 && nSel < shown.length;
  window.scrollTo(0, keep); box.scrollTop = keepBox;
  const kf = S.reportFocus && box.querySelector(`.ritem[data-id="${CSS.escape(S.reportFocus)}"]`); if (kf) kf.classList.add('kf');
}
function reportItemHtml(r, e) {
  const ui = S.reportUI.get(r.id) || {}; const ack = isAcked(r.id);
  const c = S.reportCache.get(r.id);
  let body = '';
  if (ui.open) {
    if (!c || c.status === 'loading') body = '<p class="muted">본문을 불러오는 중…</p>';
    else if (c.status === 'err') body = `<p class="errtxt">보고 본문을 읽지 못했어요: ${esc(c.error)}<br><small>${esc(c.hint)}</small></p>`;
    else {
      const mode = ui.mode || 'md';
      body = `<div class="seg small" role="group" aria-label="보기 방식"><button type="button" data-rm="md" data-id="${esc(r.id)}" aria-pressed="${mode === 'md'}">마크다운</button><button type="button" data-rm="raw" data-id="${esc(r.id)}" aria-pressed="${mode === 'raw'}">원문</button></div>` +
        (mode === 'md' ? renderMarkdown(c.md) : `<pre class="md-raw">${esc(c.md)}</pre>`);
    }
  }
  const lk = e ? linkHtml('원래 채팅 열기', e.links?.superset || e.links?.codex) : '';
  return `<article class="ritem ${ack ? 'acked' : 'unseen'}" data-id="${esc(r.id)}"><header><input type="checkbox" class="rsel" data-rsel="${esc(r.id)}" aria-label="이 보고 선택" ${S.reportSel.has(r.id) ? 'checked' : ''}><span class="dot ${esc(r.model)}"></span><h3>${esc(r.title || '(제목 없음)')}</h3>
  ${isLatestReport(r.id) ? `<button type="button" class="rchip ${ack ? 'seen' : 'new'}" data-rtog="${esc(r.id)}" title="${ack ? '눌러서 안 봄으로 되돌리기' : '눌러서 봤음으로 표시'}">${ack ? '봤음' : '안 봄'}</button>` : '<button type="button" class="rchip seen" disabled title="새 보고가 왔거나 세션이 다시 일하거나 떠나서 읽은 것으로 침">봤음</button>'}</header>
  <p class="meta">${esc(MODEL_LABEL[r.model] || r.model)} · ${esc(floorName(r.floorKey))} · ${fmtTime(r.at)} (${rel(r.at)})</p>
  <div class="ract"><button type="button" class="btn ghost" data-ro="${esc(r.id)}" aria-expanded="${!!ui.open}">${ui.open ? '접기' : '본문 열기'}</button>${lk}</div>
  ${ui.open ? `<div class="rbody">${body}</div>` : ''}</article>`;
}
function reportsKey(ev) {
  if (S.view !== 'reports' || ev.metaKey || ev.ctrlKey || ev.altKey || S.modalOpen || !$('#guide').hidden || !$('#newDlg').hidden || $('#confirmDlg')) return;
  const tag = document.activeElement?.tagName; if (/^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(tag) && !(tag === 'INPUT' && document.activeElement.type === 'checkbox' && ev.key !== ' ')) { if (tag !== 'INPUT') return; }
  const k = ev.key; if (!['j', 'k', 'ArrowDown', 'ArrowUp', 'x', 'e', 'Enter'].includes(k)) return;
  const rows = [...$('#viewReports').querySelectorAll('.ritem[data-id]')]; if (!rows.length) return;
  let i = rows.findIndex((r) => r.dataset.id === S.reportFocus);
  if (i < 0) i = S.reportFocusIdx != null ? Math.min(S.reportFocusIdx, rows.length - 1) : -1;
  ev.preventDefault();
  if (k === 'j' || k === 'ArrowDown' || k === 'k' || k === 'ArrowUp') i = k === 'j' || k === 'ArrowDown' ? Math.min(i + 1, rows.length - 1) : Math.max(i - 1, 0);
  else if (i < 0) i = 0;
  const id = rows[i].dataset.id; S.reportFocus = id; S.reportFocusIdx = i;
  if (k === 'x') { if (S.reportSel.has(id)) S.reportSel.delete(id); else S.reportSel.add(id); }
  else if (k === 'e') {
    const wasSeen = isAcked(id); const nextRow = rows[i + 1] || rows[i - 1]; if (S.reportFilter !== 'all' && nextRow) { S.reportFocus = nextRow.dataset.id; S.reportFocusIdx = Math.min(i, rows.length - 2); }
    return setSeen([id], !wasSeen, null);
  } else if (k === 'Enter') { const ui = S.reportUI.get(id) || {}; ui.open = !ui.open; S.reportUI.set(id, ui); if (ui.open) fetchReport(id); }
  renderReports(true);
  $('#viewReports').querySelector('.ritem.kf')?.scrollIntoView({ block: 'nearest' });
}

// ================= view switching =================
function setView(v) {
  S.view = v; if (v !== 'decisions') S.decSide = false;
  $('#viewOffice').hidden = v !== 'office'; $('#viewReports').hidden = v !== 'reports'; $('#viewDepts').hidden = v !== 'depts'; $('#viewDecisions').hidden = v !== 'decisions';
  layout(); renderAll(true);
}

// ================= global render =================
let rafPending = false;
function renderAll(force) {
  if (!S.data) return;
  // beside a decision card the panel may show a session the office filters hide
  if (S.selectedId && !(decSideOn() ? allEmployees() : visibleEmployees()).some((e) => e.id === S.selectedId)) { S.selectedId = null; S.detail = { id: null, key: '' }; S.decSide = false; layout(); }
  renderTop(); renderSidebar(); renderOffice();
  if ((S.view === 'office' || decSideOn()) && S.selectedId) renderDetail(force);
  if (S.view === 'depts') renderBelow();
  renderReports(force); renderDecisions(force);
  if (S.modalOpen) renderModal();
  syncScreen(); renderComposers(); if (S.panel) renderChat(false);
}

// ================= data / SSE =================
let es = null, retryT = null, retryN = 0;
function applyState(d) {
  // the server was updated (install.sh --auto-update): load the new page code too
  if (S.data?.version && d.version && d.version !== S.data.version) { location.reload(); return; }
  const prev = S.data; S.data = d; S.conn = 'live'; S.connErr = null;
  if (S.notify.base) notifyDiff(prev, d); S.notify.base = true;
  if (S.floor && !(d.floors || []).some((f) => f.key === S.floor)) S.floor = null;
  // opening the app: cards waiting for an answer come first
  if (!S.booted) { S.booted = true; if (!S.demo && d.decisions?.count) setView('decisions'); }
  checkSequences();
  // refresh detail records when the selected employee got a new event
  const sel = S.selectedId && allEmployees().find((e) => e.id === S.selectedId);
  const old = prev?.employees?.find((e) => e.id === S.selectedId);
  renderAll(false); checkNewArrival();
}
async function refreshState() { try { const r = await fetch(api('/api/state', S.recent ? { recent: 1 } : {})); if (r.ok) applyState(await r.json()); } catch { /* SSE will recover */ } }
function connect() {
  const gen = ++S.gen; clearTimeout(retryT); es?.close(); es = null; S.notify.base = false;
  S.conn = 'connecting'; renderTop();
  const extra = S.recent ? { recent: 1 } : {};
  fetch(api('/api/state', extra)).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then((d) => {
    if (gen !== S.gen) return;
    applyState(d); openStream(gen);
  }).catch((err) => {
    if (gen !== S.gen) return;
    S.conn = 'error'; S.connErr = err.message; renderTop();
    retryT = setTimeout(() => { if (gen === S.gen) connect(); }, Math.min(15000, 2000 * ++retryN));
  });
}
function openStream(gen) {
  es?.close();
  es = new EventSource(api('/api/events', S.recent ? { recent: 1 } : {}));
  es.addEventListener('state', (ev) => { if (gen !== S.gen) return; try { retryN = 0; applyState(JSON.parse(ev.data)); } catch (err) { console.error('bad state event', err); } });
  es.onopen = () => { if (gen !== S.gen) return; S.conn = 'live'; S.connErr = null; renderTop(); };
  es.onerror = () => {
    if (gen !== S.gen) return;
    S.conn = 'error'; S.connErr = '이벤트 스트림 오류'; renderTop();
    if (es.readyState === 2) { clearTimeout(retryT); retryT = setTimeout(() => { if (gen === S.gen) openStream(gen); }, Math.min(15000, 2000 * ++retryN)); }
  };
}

function setDemo(on) {
  if (S.demo === on) return;
  S.demo = on;
  const u = new URL(location.href); if (on) u.searchParams.set('demo', '1'); else u.searchParams.delete('demo');
  history.replaceState(null, '', u);
  S.selectedId = null; S.detail = { id: null, key: '' };
  S.editors.clear(); cardEls.forEach((c) => c.el.remove()); cardEls.clear(); deptEditors.clear(); deptCards.forEach((c) => c.el.remove()); deptCards.clear();
  S.modalOpen = false; S.q = ''; $('#q').value = ''; S.floor = null; S.reportUI.clear(); S.reportCache.clear(); S.waitFilter = 'all'; S.reportFilter = 'all';
  clearSequences(); office.hideBubble();
  for (const k of Object.keys(sigCache)) delete sigCache[k];
  S.drafts.clear(); S.decBase.clear(); S.pending.clear(); S.awaiting.clear(); S.screens.clear(); destroyPanel(); S.sending.clear();
  S.newWait = null; $('#newDlg').hidden = true; S.data = null; loadPrefs(); layout(); $('#modal').hidden = true;
  $('#detail').innerHTML = ''; $('#floorCards').innerHTML = '';
  connect();
}

// ================= wiring =================
function init() {
  loadPrefs(); loadNotifyPrefs(); initGuide(); initNew(); renderNotify();
  const onPick = (id, o) => { if (S.selectedId === id) { if (o?.badge && S.panel) { S.panel.tab = 'chat'; S.panel.readKey = null; } renderDetail(true); } else openDetail(id); };
  wireShell(); wireDept(); wireDecisions();
  office = createOffice($('#map'), { onSelect: onPick, onGuide: openGuide, onNew: () => openNew(), onNewIn: (ws, agent) => (agent === 'shell' ? createShell(ws) : agent === 'delete' ? deleteDept(ws) : openNew({ ws, agent })), onBoard: (k) => { if (k === 'decision') openDecisions(); else if (k === 'approval') openModal(); }, onDecision: (id) => openDecisions({ emp: id }), onCtx: (id, x, y) => showCtx(id, x, y) });
  const pickEmp = (id) => { if (!visibleEmployees().some((x) => x.id === id)) { toast('지금 필터에서 보이지 않는 직원이에요'); return; } openDetail(id); };
  $('#detail').addEventListener('click', (e) => { const b = e.target.closest('[data-select]'); if (b) pickEmp(b.dataset.select); });
  $('#deptCards').addEventListener('click', (e) => {
    const sel = e.target.closest('[data-select]'); if (sel) return pickEmp(sel.dataset.select);
    const b = e.target.closest('[data-dact]'); if (!b) return; const key = b.dataset.key;
    if (b.dataset.dact === 'delete') { deleteDept(deptByKey(key)?.id); return; }
    if (b.dataset.dact === 'edit') openDeptEditor(key); else if (b.dataset.dact === 'cancel') closeDeptEditor(key); else if (b.dataset.dact === 'save') saveDeptEditor(key);
    else if (b.dataset.dact === 'take') { const ed = deptEditors.get(key); if (ed?.conflict) { ed.name = ed.conflict.name || ''; ed.intro = ed.conflict.intro || ''; ed.base = ed.conflict.updatedAt || 0; ed.conflict = null; deptCards.get(key).el.innerHTML = deptEditorHtml(deptByKey(key), ed); } }
  });
  $('#fClaude').addEventListener('change', (e) => { S.models.claude = e.target.checked; renderAll(false); });
  $('#fCodex').addEventListener('change', (e) => { S.models.codex = e.target.checked; renderAll(false); });
  $('#fAgy').addEventListener('change', (e) => { S.models.agy = e.target.checked; renderAll(false); });
  $('#fOc').addEventListener('change', (e) => { S.models.opencode = e.target.checked; renderAll(false); });
  $('#fRecent').addEventListener('change', (e) => { S.recent = e.target.checked; renderAll(false); connect(); });
  $('#q').addEventListener('input', (e) => { S.q = e.target.value; renderAll(false); });
  $('#backReal').addEventListener('click', () => setDemo(false));
  $('#modalClose').addEventListener('click', closeModal);
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); const wf = e.target.closest('[data-wf]'); if (wf) { S.waitFilter = wf.dataset.wf; renderModal(); } const ak = e.target.closest('[data-akey]'); if (ak) answerKey(ak.dataset.emp, ak.dataset.akey); const p = e.target.closest('[data-pick]'); if (p) { closeModal(); setView('office'); openDetail(p.dataset.pick); } });
  window.addEventListener('resize', fitOfficeBox);
  new ResizeObserver(() => { fitOfficeBox(); fitDecBox(); }).observe($('.top'));
  $('#sideToggle').addEventListener('click', (e) => { const o = document.body.classList.toggle('side-open'); e.currentTarget.setAttribute('aria-expanded', o); });
  $('#floorList').addEventListener('click', (e) => { const b = e.target.closest('[data-floor]'); if (!b) return; S.floor = b.dataset.floor || null; try { if (S.floor) localStorage.setItem('ao.floor.v1', S.floor); else localStorage.removeItem('ao.floor.v1'); } catch { /* ignore */ } changed('floors', 'x'); setView('office'); });
  $$('.navbtn[data-nav]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.nav)));
  $('#detail').addEventListener('click', async (e) => {
    if (e.target.closest('#detailClose')) return closeDetail();
    if (e.target.closest('#decBackBtn')) return backToDecision();
    if (e.target.closest('#closeSession')) return closeSession(S.selectedId);
    if (e.target.closest('#stopBtn')) return interruptSession(S.selectedId);
    if (e.target.closest('#decEmpBtn')) return openDecisions({ emp: S.selectedId });
    if (e.target.closest('#openSuperset')) { const btn = e.target.closest('#openSuperset'); btn.disabled = true; await openInSuperset(S.selectedId); btn.disabled = false; return; }
    if (e.target.closest('#dotsBtn')) { const r = e.target.closest('#dotsBtn').getBoundingClientRect(); showCtx(S.selectedId, r.right - 190, r.bottom + 4); }
  });
  $('#floorCards').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return; const key = b.dataset.key;
    if (b.dataset.act === 'edit-info') openEditor(key);
    else if (b.dataset.act === 'cancel-info') closeEditor(key);
    else if (b.dataset.act === 'save-info') saveEditor(key);
    else if (b.dataset.act === 'take-current') { const ed = S.editors.get(key); if (ed?.conflict) { ed.intro = ed.conflict.intro || ''; ed.goal = ed.conflict.goal || ''; ed.base = ed.conflict.updatedAt || 0; ed.conflict = null; cardEls.get(key).el.innerHTML = editorHtml(floorsMap().get(key), ed); } }
  });
  $('#viewReports').addEventListener('click', (e) => {
    const t = e.target;
    const rf = t.closest('[data-rf]'); if (rf) { S.reportFilter = rf.dataset.rf; return renderReports(true); }
    const sel = t.closest('[data-rsel]'); if (sel) { const id = sel.dataset.rsel; if (sel.checked) S.reportSel.add(id); else S.reportSel.delete(id); S.reportFocus = id; return renderReports(true); }
    if (t.closest('[data-rselall]')) { const all = reportsShown(); if (S.reportSel.size === all.length) S.reportSel.clear(); else all.forEach((r) => S.reportSel.add(r.id)); return renderReports(true); }
    const tg = t.closest('[data-rtog]'); if (tg) { S.reportFocus = tg.dataset.rtog; return setSeen([tg.dataset.rtog], !isAcked(tg.dataset.rtog), null); }
    const bk = t.closest('[data-rbulk]');
    if (bk) {
      const kind = bk.dataset.rbulk; const shown = reportsShown();
      if (kind === 'seen' || kind === 'unseen') { const ids = [...S.reportSel]; S.reportSel.clear(); return setSeen(ids, kind === 'seen', kind === 'seen' ? '선택 항목을 봤음으로 표시' : '선택 항목을 안 봄으로 표시'); }
      if (kind === 'old') { const t0 = new Date().setHours(0, 0, 0, 0); return setSeen(shown.filter((r) => r.at < t0).map((r) => r.id), true, '오늘 이전 보고를 봤음으로 표시'); }
      const ids = shown.filter((r) => !isAcked(r.id)).map((r) => r.id);
      return askConfirm({ title: '모두 봤음', lines: [`${ids.length}개를 모두 봤음으로 표시할까요?`], ok: '모두 봤음' }).then((ok) => { if (ok) setSeen(ids, true, '모두 봤음으로 표시'); });
    }
    const gc = t.closest('[data-rgc]'); if (gc) { const id = gc.dataset.rgc; if (S.reportCollapsed.has(id)) S.reportCollapsed.delete(id); else S.reportCollapsed.add(id); return renderReports(true); }
    const ga = t.closest('[data-rgall]'); if (ga) { const id = ga.dataset.rgall; return setSeen(reportsShown().filter((r) => r.employeeId === id).map((r) => r.id), true, '이 직원 보고를 봤음으로 표시'); }
    const ro = t.closest('[data-ro]'); if (ro) { const id = ro.dataset.ro; S.reportFocus = id; const ui = S.reportUI.get(id) || {}; ui.open = !ui.open; S.reportUI.set(id, ui); if (ui.open) fetchReport(id); return renderReports(true); }
    const rm = t.closest('[data-rm]'); if (rm) { const ui = S.reportUI.get(rm.dataset.id) || {}; ui.mode = rm.dataset.rm; S.reportUI.set(rm.dataset.id, ui); return renderReports(true); }
  });
  $('#viewReports').addEventListener('change', (e) => { if (e.target.matches('[data-rgroup]')) { S.reportGroup = e.target.checked; lsSet('ao.rgroup.v1', S.reportGroup ? '1' : '0'); return renderReports(true); } if (e.target.name === 'accept') { S.acceptMode = e.target.value; lsSet('ao.accept.v1', S.acceptMode); renderAll(true); } });
  document.addEventListener('keydown', reportsKey);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#newDlg').hidden) return closeNew();
    if (!$('#guide').hidden) return closeGuide();
    if (S.modalOpen) return closeModal();
    if (S.selectedId && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) closeDetail();
    else if (S.selectedId && document.activeElement?.id === 'q') closeDetail(false);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fetchScreen(); });
  const loadUsage = async () => { try { const r = await fetch(api('/api/usage')); const b = await r.json(); if (b.ok) { S.usage = b; renderUsage(); } } catch { /* keep last */ } };
  loadUsage(); setInterval(() => { if (document.visibilityState === 'visible') loadUsage(); }, 60000);
  setInterval(() => { if (S.data) { renderTop(); if (S.view === 'reports') renderReports(false); if (S.modalOpen) renderModal(); if (S.selectedId) renderDetail(false); if (S.view === 'depts') renderBelow(); } }, 30000);
  initChatUi(); new ResizeObserver(fitDetail).observe($('.mapcol'));
  connect();
}
function initChatUi() {
  const main = $('#main'); let w0 = null; // on #main: the panel keeps its width in the office and beside a decision card try { w0 = Number(localStorage.getItem('ao.detailw.v1')) || null; } catch { /* ignore */ }
  if (w0) main.style.setProperty('--detailw', Math.min(900, Math.max(380, w0)) + 'px');
  $('#detail').addEventListener('pointerdown', (ev) => {
    if (!ev.target.closest('#dresize')) return; ev.preventDefault();
    document.body.classList.add('resizing'); let w = null, raf = 0;
    const move = (e) => {
      const r = $('#detail').parentElement.getBoundingClientRect();
      w = Math.round(Math.min(Math.max(r.right - e.clientX, 380), Math.min(900, r.width - 320))); main.style.setProperty('--detailw', w + 'px');
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; office.relayout(); fitDecBox(); });
    };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); if (w) { try { localStorage.setItem('ao.detailw.v1', String(w)); } catch { /* ignore */ } } office.relayout(); };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
  });
}
init();

// test hook (local app, harmless): lets a test feed snapshots and stop the live stream
window.__ao = { S, renderChat, applyState, notifyDiff, freeze() { S.gen++; es?.close(); es = null; clearTimeout(retryT); } };
