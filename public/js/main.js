import { esc, renderMarkdown } from './md.js';
import { createOffice } from './office.js';
import { createSketchOffice } from './sketch-office.js';
import { applyTheme, initialTheme, saveTheme, theme } from './theme.js';
import { closeDetail, closeSession, ctxOf, decSideOn, destroyPanel, fetchScreen, layout, openDetail, openInSuperset, renderChat, renderDetail, runLabel, showCtx, syncScreen, trunc } from './chat.js';
import { $, $$, MODEL_LABEL, S, allEmployees, api, askConfirm, baseFiltered, changed, effective, floorName, floorsMap, fmtTime, isAcked, loadPrefs, lsSet, post, rel, reportsList, sigCache, toast, unackedCount, visibleEmployees } from './common.js';
import { interruptSession, renderComposers } from './composer.js';
import { apprCards, apprCount, backToDecision, fitDecBox, openDecisions, renderDecisions, wireDecisions } from './decisions.js';
import { checkNewArrival, closeNew, deleteDept, initNew, openNew, wireDept } from './newtask.js';
import { loadNotifyPrefs, notifyDiff, renderNotify, updateTabTitle } from './notify.js';
import { fetchReport, renderReports, reportsKey, reportsShown, setSeen } from './reports.js';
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
export const depts = () => (Array.isArray(S.data?.departments) ? S.data.departments : []);
export const leadIdsOf = (d) => d.leadIds || (d.leadId ? [d.leadId] : []);
export function deptIndex() { // employee id -> department
  const m = new Map(); const byId = new Map(depts().map((d) => [d.id, d]));
  for (const d of depts()) for (const id of [...leadIdsOf(d), ...(d.memberIds || [])]) if (!m.has(id)) m.set(id, d);
  for (const e of allEmployees()) if (!m.has(e.id) && byId.has(e.workspaceId)) m.set(e.id, byId.get(e.workspaceId));
  return m;
}
const deptCustom = (d) => d.nameSource === 'custom';
export let office;
// the latest finished turn (Stop with a report in the 24h inbox) that the user has not marked 봤음
export const hasUnread = (e) => e.state !== 'offline' && e.lastEventType === 'Stop' && reportsList().some((r) => r.id === `${e.id}:${e.lastEventAt}`) && !isAcked(`${e.id}:${e.lastEventAt}`);
const REST_MS = 30 * 60 * 1000;
// open decision cards whose answer goes to this session
export const decOpenFor = (id) => (S.data?.decisions?.items || []).filter((i) => i.term === id && ['답 필요', '검수뷰 확인'].includes(i.status)).length;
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
export function fitDetail() { // the detail panel is exactly as tall as the map column (wide screens); narrow screens use CSS
  const d = $('#detail'), mc = $('.mapcol'); if (!d || !mc) return;
  const wide = window.matchMedia('(min-width: 901px)').matches;
  const h = d.hidden ? '' : decSideOn() ? $('#viewDecisions').style.height : wide ? Math.max(420, mc.offsetHeight) + 'px' : ''; // beside a decision card: as tall as that view
  if (d.style.height !== h) d.style.height = h;
}
export function renderOffice() { if (S.data) { fitOfficeBox(); office.render(buildModel(), S.selectedId); } }

// ================= sidebar / topbar =================
function renderSidebar() {
  const base = baseFiltered();
  const n = { claude: 0, codex: 0, agy: 0, opencode: 0 };
  for (const e of allEmployees()) if ((e.state !== 'offline' || S.recent) && n[e.model] != null) n[e.model]++;
  $('#nClaude').textContent = n.claude; $('#nCodex').textContent = n.codex; $('#nAgy').textContent = n.agy; $('#nOc').textContent = n.opencode;
  const un = unackedCount(); const b = $('#unackBadge'); b.hidden = !un; b.textContent = un; b.setAttribute('aria-label', `안 본 보고 ${un}건`);
  const dn = (S.data?.decisions?.count || 0) + apprCount(); const db = $('#decBadge'); db.hidden = !dn; db.textContent = dn; db.setAttribute('aria-label', `답할 것 ${dn}건 (결재 ${apprCount()} 포함)`);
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
  $('#crumbFloor').textContent = { reports: '최근 24시간', depts: '전체', decisions: `답할 것 ${(d?.decisions?.count || 0) + apprCount()}건` }[S.view] || (S.floor ? floorName(S.floor) : '전체 오피스');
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
  const row = (model, label, x, extra = '', empty = '읽지 못함') => {
    let pct = null, note = empty;
    if (x) {
      if (x.resetsAt && x.resetsAt < now) { pct = 0; note = '초기화됨'; } else { pct = x.pct; const l = x.resetsIn || (x.resetsAt ? fmtLeft(x.resetsAt - now) : ''); note = l ? `${l} 뒤 초기화` : ''; }
    }
    const lv = pct == null ? '' : pct >= 80 ? 'hi' : pct >= 50 ? 'mid' : 'ok';
    return `<div class="urow" data-m="${model}" data-lv="${lv}" title="${esc([note, extra].filter(Boolean).join(' · '))}"><span class="ul">${esc(label)}</span><span class="ubar"><i style="width:${pct ?? 0}%"></i></span><b>${pct == null ? '—' : pct + '%'}</b><small>${esc(note.replace(' 뒤 초기화', ''))}</small></div>`;
  };
  // one block per Claude account (the server keeps each account's numbers to its own sessions and folders)
  const acc = u.claude?.accounts || []; const many = acc.length > 1;
  const html = (acc.length ? acc : [{}]).map((a) => `<div class="umodel" title="${esc(a.email ? `${a.email} · ${a.source || ''}` : '')}"><i class="dot claude"></i>Claude${many ? ` · ${esc((a.email || '기본값').split('@')[0])}` : ''}${a.today != null ? `<small>오늘 +${a.today}%p</small>` : ''}</div>`
      + row('claude', '5시간', a.fiveHour, '', a.sessions === 0 ? '세션 없음' : '읽지 못함') + row('claude', '주간', a.week)).join('')
    + `<div class="umodel"><i class="dot codex"></i>Codex</div>${row('codex', '5시간', u.codex?.fiveHour)}${row('codex', '주간', u.codex?.week)}`
    + (u.agy
      ? `<div class="umodel"><i class="dot agy"></i>Antigravity${u.agy.status === 'expired' ? '<small>로그인 만료 · agy 실행</small>' : ''}</div>${(u.agy.windows.some((w) => w.group === 'Gemini') ? '' : '<p class="usrc">Gemini 모델 한도는 Antigravity 의 /usage 에서만 보여요</p>')}${[...new Set(u.agy.windows.map((w) => w.group))].map((g) => `<p class="ugrp">${esc(g)} 모델을 쓸 때</p>` + u.agy.windows.filter((w) => w.group === g).map((w) => row('agy', w.label, w)).join('')).join('')}`
      : '')
    + `<p class="usrc" title="${esc(`Claude: ${acc.map((a) => `${a.email || '기본값'} ${a.source}`).join(', ') || '-'} · Codex: ${u.codex?.source || '-'}`)}">1분마다 갱신 · 모델 호출 없음${u.codex?.at ? ` · Codex 기록 ${fmtTime(u.codex.at)}` : ''}</p>`;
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

// ---- guide (사용법)
function guideHtml() {
  const ws = depts().slice().sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const cmdText = '~/.superset/bin/superset browser open --workspace <워크스페이스ID> --url http://127.0.0.1:4777/ --target new-tab';
  return `<div class="gsec"><h3>직원 · 방 · 상태</h3><p>직원을 클릭하거나 Tab·화살표로 고른 뒤 Enter를 누르면 상세가 열려요. 직원 한 명 = Superset 터미널에서 도는 Claude/Codex 세션 하나예요. 각자 자기 부서(워크스페이스) 카펫의 책상에 앉아 있어요. 방을 옮기지 않고 자리에서 노트북을 열면 작업 중, 빨간 「Needs you!」 표지판이 뜨면 결재 대기예요.</p><p>책상 위 이름표는 지금 쓰는 도구(예: <code>Edit lib/org.js</code>), 아래 줄은 「제목 · typing / reading / running / thinking / delegating / waiting」이에요. 오른쪽 휴게실에는 24시간 안에 퇴근한 직원이 앉아요(「최근 기록 포함」을 켰을 때).</p><p>책상 위 배지: 빨간 <b>Needs you!</b>(결재) &gt; <b>확인 필요</b> &gt; 파란 <b>작업 중</b>(30분 넘게 조용하면 <b>작업 중?</b>, Esc 로 멈추면 <b>중단됨</b>) &gt; 초록 <b>완료!</b>(안 본 보고) &gt; 회색 <b>대기</b>. <b>완료!</b> 는 그 직원의 상세 「대화」 탭을 열어 보는 순간 봤음 처리돼 사라지고(메신저처럼), 「완료 보고」 화면에서 「안 봄」으로 되돌리면 다시 떠요. 아래 막대의 「안 본 완료 N」을 누르면 그 직원들로 차례로 이동해요.</p><p>부서 자리는 만든 순서대로 왼쪽부터 고정이라, 누가 일을 시켜도 옮겨지지 않아요(새 부서는 오른쪽 끝). 점선 화살표는 부서 간 지시(화살촉 쪽이 지시받은 부서)이고 숫자는 마지막 지시 시각과 횟수예요. 책상 옆에 서 있는 작은 직원은 인턴(서브에이전트)이에요.</p><p><b>★ 팀장</b> = 최근 24시간 안에 다른 세션에 일을 시킨 세션이에요. <code>superset agents create</code>·<code>terminals send</code> 로 시켰거나, 다른 세션에서 「[…] DONE / BLOCKED」 결과 보고를 받았거나, 「[… 지시]」 메시지를 보낸 경우예요. 팀장은 쉬어도 책상에 남고, 나머지는 30분 넘게 쉬면 휴게실로 가요.</p></div>
  <div class="gsec"><h3>일 시키기</h3><p>직원을 누르면 상세 아래쪽 입력창이 그 세션에 연결돼요. <b>Enter 보내기 · Shift+Enter 줄바꿈</b>(⌘/Ctrl+Enter 도 보내기, 한글 조합 중에는 보내지 않아요). ↑ 를 누르면 이전에 보낸 지시를 불러오고(보내지는 않아요), Esc 로 쓰던 글로 돌아와요.</p><p>작업 중인 세션의 입력창에서 <b>Esc</b> 만 눌러도 터미널처럼 바로 중단돼요(확인창 없음). ↑ 로 이전 지시를 보는 중이면 첫 Esc 는 쓰던 글로 돌아와요. 「■ 중단」 버튼은 진행 중인 도구가 있을 때만 한 번 물어요.</p><p>파일은 📎 버튼, 끌어다 놓기, 붙여넣기로 올리면 경로가 입력창에 들어가요.</p><p><code>/</code> 를 치면 명령·내 스킬·플러그인 스킬이 추천돼요(Tab 으로 채우기). <code>/model</code> <code>/effort</code> <code>/resume</code> 처럼 메뉴가 열리면 「선택지」에 항목과 그 메뉴의 키(예: 「s 이 세션에만」, 「Enter 기본값으로」, ←/→)가 버튼으로 나와요. 「이 세션에만」 같은 동작이 있는 메뉴에서는 항목을 누르면 커서만 옮기고, 아래 버튼으로 확정해요. 메뉴가 Ctrl+A 같은 키를 안내하면 그 버튼도 생기고, 「Type to search」 메뉴(<code>/config</code> <code>/resume</code>)에는 검색어 칸이 생겨요.</p><p>작업 중인 세션에 보내면 중간에 끼어들게 돼요.</p></div>
  <div class="gsec"><h3>새 일 시키기</h3><p>아래 막대 또는 위쪽의 「+ 새 일 시키기」를 누르면 새 세션을 만들 수 있어요. 부서(워크스페이스)와 에이전트(Claude / Codex)를 고르고 지시문을 적은 뒤 「만들기」(또는 Enter, 줄바꿈은 Shift+Enter)를 누르세요.</p><p>세션 제목은 지시를 보고 에이전트가 자동으로 지어요. 만들어지면 곧 사무실에 출근하고, 출근하면 자동으로 선택돼 상세가 열려요(최대 30초 기다려요).</p><p>지시문은 최대 8000자이고 기록에는 글자 수만 남아요. 체험 모드에서는 쓸 수 없어요.</p></div>
  <div class="gsec"><h3>알림</h3><p>위쪽 「🔔 알림 켜기」를 누르면 브라우저가 허용 여부를 물어요(누르기 전에는 묻지 않아요). 켜 두면 결재 요청 · 완료 · 확인 필요 · 결정 카드(새 카드 · 급함 · 바뀜) 때 알림이 떠요. 알림을 누르면 그 직원의 상세(결재 · 결정 알림은 결정 화면의 그 카드)가 열려요.</p><p>같은 직원 · 같은 카드는 30초에 한 번만 알려요. 처음 연결된 순간의 상태는 알리지 않아요. 탭 제목의 <code>(N)</code> 은 결재 대기 + 미확인 보고 + 답할 결정 수이고 알림이 꺼져 있어도 표시돼요.</p><p>「결재 소리」를 켜면 결재 요청에만 짧은 소리가 나요. 차단돼 있으면 주소창 왼쪽 자물쇠 → 사이트 설정에서 「알림」을 허용으로 바꾸세요. Superset 안 브라우저 창은 알림을 지원하지 않을 수 있어 크롬에서 열어야 해요.</p></div>
  <div class="gsec"><h3>결재 답하기</h3><p>결재는 「결정」 화면의 「답할 것」 맨 위 「결재」 묶음에 급한 카드로 올라와요(화이트보드 「결재 대기」 · 결재 알림을 눌러도 그 카드로 가요). 결재 대기 직원의 상세에도 같은 「결재」 상자가 나와요. 맨 위에 무슨 허락인지(명령 실행 · 새 파일 만들기 · 파일 고치기 …), Claude가 붙인 설명, 실행할 명령이나 파일 내용이 보이고, 그 아래 버튼마다 누르면 어떻게 되는지가 한국어로 적혀 있어요(작은 글씨는 원래 영어 문구). 터미널 화면 그대로 보고 싶으면 맨 아래 「터미널 화면 그대로 보기」를 펼치세요.</p><p>번호만으로 확정되지 않으면 「Enter 보내기」를 눌러요. Esc·방향키는 보낼 수 없어요.</p></div>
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

// ================= view switching =================
export function setView(v) {
  S.view = v; if (v !== 'decisions') S.decSide = false;
  $('#viewOffice').hidden = v !== 'office'; $('#viewReports').hidden = v !== 'reports'; $('#viewDepts').hidden = v !== 'depts'; $('#viewDecisions').hidden = v !== 'decisions';
  layout(); renderAll(true);
}

// ================= global render =================
let rafPending = false;
export function renderAll(force) {
  if (!S.data) return;
  // beside a decision card the panel may show a session the office filters hide
  if (S.selectedId && !(decSideOn() ? allEmployees() : visibleEmployees()).some((e) => e.id === S.selectedId)) { S.selectedId = null; S.detail = { id: null, key: '' }; S.decSide = false; layout(); }
  renderTop(); renderSidebar(); renderOffice();
  if ((S.view === 'office' || decSideOn()) && S.selectedId) renderDetail(force);
  if (S.view === 'depts') renderBelow();
  renderReports(force); renderDecisions(force);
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
  if (!S.booted) { S.booted = true; if (!S.demo && (d.decisions?.count || apprCount())) setView('decisions'); }
  checkSequences();
  // refresh detail records when the selected employee got a new event
  const sel = S.selectedId && allEmployees().find((e) => e.id === S.selectedId);
  const old = prev?.employees?.find((e) => e.id === S.selectedId);
  renderAll(false); checkNewArrival();
}
export async function refreshState() { try { const r = await fetch(api('/api/state', S.recent ? { recent: 1 } : {})); if (r.ok) applyState(await r.json()); } catch { /* SSE will recover */ } }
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
  S.q = ''; $('#q').value = ''; S.floor = null; S.reportUI.clear(); S.reportCache.clear(); S.reportFilter = 'all';
  clearSequences(); office.hideBubble();
  for (const k of Object.keys(sigCache)) delete sigCache[k];
  S.drafts.clear(); S.decBase.clear(); S.pending.clear(); S.awaiting.clear(); S.screens.clear(); destroyPanel(); S.sending.clear();
  S.newWait = null; $('#newDlg').hidden = true; S.data = null; loadPrefs(); layout();
  $('#detail').innerHTML = ''; $('#floorCards').innerHTML = '';
  connect();
}

// ================= theme: 도트 (pixel office) / 스케치 (pencil cards) — only the office drawing and the CSS differ =================
function makeOffice(cb) {
  const el = $('#map');
  el.className = theme() === 'sketch' ? 'skoffice' : 'office';
  return theme() === 'sketch' ? createSketchOffice(el, cb) : createOffice(el, cb);
}
function switchTheme(t, cb) {
  saveTheme(t); applyTheme(t); office.hideBubble();
  // a fresh box: the old drawing's listeners and observers stay on the detached one
  const n = document.createElement('div'); n.id = 'map'; n.setAttribute('role', 'region'); n.setAttribute('aria-label', '오피스 지도');
  $('#map').replaceWith(n); office = makeOffice(cb);
  layout(); renderAll(true);
}

// ================= wiring =================
export function init() {
  loadPrefs(); loadNotifyPrefs(); initGuide(); initNew(); renderNotify();
  const onPick = (id, o) => { if (S.selectedId === id) { if (o?.badge && S.panel) { S.panel.tab = 'chat'; S.panel.readKey = null; } renderDetail(true); } else openDetail(id); };
  wireShell(); wireDept(); wireDecisions();
  const officeCb = { onSelect: onPick, onGuide: openGuide, onNew: () => openNew(), onNewIn: (ws, agent) => (agent === 'shell' ? createShell(ws) : agent === 'delete' ? deleteDept(ws) : openNew({ ws, agent })),
      onBoard: (k) => {
      if (k === 'decision') openDecisions(); else if (k === 'approval') openDecisions({ id: apprCards()[0]?.id || null }); // 결재 cards sit on top of 「결정」
    }, onDecision: (id) => openDecisions({ emp: id }), onCtx: (id, x, y) => showCtx(id, x, y) };
  applyTheme(initialTheme()); office = makeOffice(officeCb);
  $('#themeBtn').addEventListener('click', () => switchTheme(theme() === 'sketch' ? 'dot' : 'sketch', officeCb));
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
    if (S.selectedId && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) closeDetail();
    else if (S.selectedId && document.activeElement?.id === 'q') closeDetail(false);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fetchScreen(); });
  const loadUsage = async () => { try { const r = await fetch(api('/api/usage')); const b = await r.json(); if (b.ok) { S.usage = b; renderUsage(); } } catch { /* keep last */ } };
  loadUsage(); setInterval(() => { if (document.visibilityState === 'visible') loadUsage(); }, 60000);
  setInterval(() => { if (S.data) { renderTop(); if (S.view === 'reports') renderReports(false); if (S.selectedId) renderDetail(false); if (S.view === 'depts') renderBelow(); } }, 30000);
  initChatUi(); new ResizeObserver(fitDetail).observe($('.mapcol'));
  connect();
}
function initChatUi() {
  const main = $('#main'); let w0 = null; // on #main: the panel keeps its width in the office and beside a decision card
  try { w0 = Number(localStorage.getItem('ao.detailw.v1')) || null; } catch { /* ignore */ } // the width dragged last time (it was inside the comment above, so a reload lost it)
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
