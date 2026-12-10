import { answerKey, boxKey, menuOpen, moveCursor, renderApproval, stepKeys } from './approval.js';
import { $, MODEL_LABEL, S, allEmployees, api, askConfirm, changed, effective, floorsMap, fmtTime, isLatestReport, pad, post, rel, reportsList, safeHref, saveAcks, toast } from './common.js';
import { compHtml, renderComposers, wireComposer } from './composer.js';
import { fitDecBox } from './decisions.js';
import { decOpenFor, deptIndex, fitDetail, hasUnread, leadIdsOf, office, renderAll, renderOffice } from './main.js';
import { esc, renderMarkdown } from './md.js';
import { fetchReport, reportLinesHtml } from './reports.js';

// ================= detail =================
export function openDetail(id, fromKeyboard) {
  S.selectedId = id; S.lastFocus = id;
  if (S.decReturn && S.decReturn.emp !== id) S.decReturn = null;
  S.detail = { id, key: '' };
  layout(); renderOffice(); renderDetail(true); syncScreen();
  renderComposers();
  const act = document.activeElement; const typing = act && act !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(act.tagName) && !act.closest('#detail');
  const ct = S.panel?.comps?.panel?.text;
  if (!fromKeyboard && ct && !ct.disabled && !typing) ct.focus({ preventScroll: true }); else if (!typing) $('#detail h2')?.focus({ preventScroll: false });
}
export function closeDetail(focusBack = true) {
  const id = S.selectedId; const side = decSideOn();
  S.selectedId = null; S.detail = { id: null, key: '' }; S.decSide = false; S.decReturn = null;
  layout(); renderOffice(); renderDetail(true); syncScreen(); renderComposers();
  if (side) { if (focusBack) $('#viewDecisions [data-dfrom]')?.focus(); } else if (focusBack && id) office.focusEmployee(id);
}
// the detail panel sits beside the office map, or — opened from a decision card (「올린 세션」) — beside that card
export const decSideOn = () => S.view === 'decisions' && S.decSide;
export function layout() {
  const side = decSideOn() && !!S.selectedId;
  const open = !!S.selectedId && (S.view === 'office' || side);
  const d = $('#detail'); const home = side ? $('#main') : $('#stage');
  if (d.parentElement !== home) home.appendChild(d);
  $('#main').classList.toggle('decside', side);
  $('#stage').classList.toggle('has-detail', open && !side); d.hidden = !open; fitDecBox(); fitDetail();
  requestAnimationFrame(() => office.relayout());
}
export function linkHtml(label, href) {
  if (S.demo) return `<span class="link disabled" title="체험 모드에서는 실제 채팅을 열지 않아요">${esc(label)} <small>(체험 모드: 열 수 없음)</small></span>`;
  const h = safeHref(href);
  return h ? `<a class="link" href="${esc(h)}" rel="noopener">${esc(label)}</a>` : '';
}
export const trunc = (t, n) => { const a = [...String(t ?? '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };
export function orgHtml(e) {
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
export const KEYS = [['enter', 'Enter'], ['esc', 'Esc'], ['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→'], ['tab', 'Tab'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['ctrl-c', 'Ctrl+C']];
export function destroyPanel() { stopPolling(); S.panel = null; }
export const nearBottom = (box) => box.scrollHeight - box.scrollTop - box.clientHeight < 60;
// at the bottom, new messages pull the view down — unless a reply is being typed: then the view stays and the pill offers them
export const follow = (v) => v.stick && !Object.values(S.panel?.comps || {}).some((c) => c.text.value.trim());
export function makeView(box, pill) {
  const v = { box, pill, stick: true, top: 0, sig: '', count: 0, msgs: [] };
  box.addEventListener('scroll', () => { if (!box.clientHeight) return; v.top = box.scrollTop; v.stick = nearBottom(box); if (pill && box.scrollHeight - box.scrollTop - box.clientHeight < 5) pill.hidden = true; });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (follow(v) && box.clientHeight) box.scrollTop = box.scrollHeight; }).observe(box);
  pill?.addEventListener('click', () => { v.stick = true; box.scrollTop = box.scrollHeight; pill.hidden = true; });
  return v;
}
export function restoreScroll(v) { if (!v.box.clientHeight) return; v.box.scrollTop = follow(v) ? v.box.scrollHeight : v.top; }
export function buildPanel(e) {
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
export function syncTabs() {
  const P = S.panel; if (!P) return;
  P.el.querySelectorAll('[data-tab]').forEach((b) => { b.setAttribute('aria-selected', b.dataset.tab === P.tab); b.classList.toggle('on', b.dataset.tab === P.tab); });
  P.q('chatwrap').hidden = P.tab !== 'chat'; P.q('comp').hidden = P.tab !== 'chat'; P.q('screenv').hidden = P.tab !== 'screen'; P.q('info').hidden = P.tab !== 'info';
  syncDisabled(); renderChat(false); renderScreen(true);
  if (P.tab === 'chat') { restoreScroll(P.views.panel); P.comps.panel.grow(); markReadIfViewing(); }
  if (P.tab === 'screen') P.q('screen').scrollTop = P.screenTop;
}
// messenger-style: looking at the 대화 tab of a finished employee marks the latest report 봤음 (the inbox can set it back to 안 봄)
export function markReadIfViewing() {
  const P = S.panel; if (!P || P.demo || P.tab !== 'chat' || document.visibilityState !== 'visible') return;
  const e = empById(P.empId); if (!e || !hasUnread(e) || P.readKey === `${e.id}:${e.lastEventAt}`) return;
  P.readKey = `${e.id}:${e.lastEventAt}`; // once per report: marking it 안 봄 again in the inbox must stick while this panel stays open
  S.acks[`${e.id}:${e.lastEventAt}`] = Date.now(); saveAcks();
  setTimeout(() => { renderAll(true); renderChat(true, 'bottom'); }, 0);
}
export function syncDisabled() {
  const P = S.panel; if (!P) return; const off = P.busy || P.demo;
  P.el.querySelectorAll('[data-key],[data-akey],[data-amove],[data-aslide]').forEach((b) => { b.disabled = off || KEYS.find((k) => k[0] === b.dataset.key)?.[2] === 'x'; });
  P.q('refresh').disabled = P.demo;
}
// renderDetail replaces #detail's innerHTML, which detaches this element and resets every scrollTop to 0,
// so scroll positions are tracked by scroll listeners (view.top / view.stick / P.screenTop) and restored here.
export function mountPanel(e, hadFocus, infoHtml) {
  if (!S.panel || S.panel.empId !== e.id || S.panel.demo !== S.demo) { destroyPanel(); S.panel = buildPanel(e); }
  const P = S.panel; const host = $('#sendHost'); if (!host) return;
  host.appendChild(P.el); P.q('info').innerHTML = infoHtml || ''; syncTabs(); renderApproval(P);
  for (const c of Object.values(P.comps)) { if (c.text !== document.activeElement) c.load(); c.render(); }
  if (hadFocus && P.el.contains(hadFocus.el)) { hadFocus.el.focus(); if (hadFocus.s != null) try { hadFocus.el.setSelectionRange(hadFocus.s, hadFocus.e); } catch { /* not a text field */ } }
}
export const empById = (id) => allEmployees().find((x) => x.id === id);
// context usage: a reading parsed from the terminal footer (exact, only while the screen is being polled) beats the transcript estimate
export function ctxOf(e) {
  if (!e || e.state === 'offline') return null;
  const sc = S.screenCtx.get(e.id);
  if (sc && Date.now() - sc.at < 20000 && Number.isInteger(sc.pct)) return { ...(e.context || {}), pct: sc.pct, source: 'screen', estimated: false };
  return e.context || null;
}
// Claude Code/Codex fire no Stop hook after an Esc interrupt, so the state stays 'working': hide ■ 중단 until the next event arrives
export const canStop = (e) => !!e && !S.demo && e.state === 'working' && S.interrupted.get(e.id) !== e.lastEventAt;
export const ctxLv = (pct) => (pct > 80 ? 'hi' : pct >= 60 ? 'mid' : 'lo');
export const kfmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M` : `${Math.round(n / 1000)}k`);
export function ctxTip(c) {
  const src = c.source === 'screen' ? '화면에서 읽은 값' : c.estimated ? '추정 창 크기' : 'Codex 기록';
  return c.usedTokens && c.windowTokens && c.source !== 'screen' ? `${kfmt(c.usedTokens)} / ${kfmt(c.windowTokens)} (${src})` : `문맥 ${c.pct}% 사용 (${src})`;
}
// "claude-opus-5-5" -> "Opus 5.5", Codex ids stay as they are; effort appended ("Opus 5.5 · medium")
export function runLabel(r) {
  const m = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(r.model || '');
  const name = m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}` : r.model;
  return r.effort ? `${name} · ${r.effort}` : name;
}
export function ctxGaugeHtml(e) {
  const c = ctxOf(e); if (!c) return '';
  const lit = Math.max(c.pct > 0 ? 1 : 0, Math.ceil(c.pct / 20));
  return `<span class="ctxg" data-lv="${ctxLv(c.pct)}" title="${esc(ctxTip(c))}" aria-label="문맥 사용량 ${c.pct}%">ctx <span class="segs">${[0, 1, 2, 3, 4].map((i) => `<i${i < lit ? ' class="on"' : ''}></i>`).join('')}</span> <b>${c.pct}%</b></span>`;
}
export const COLLAPSE_LINES = 25;
export const mkey = (m, i) => `${m.role}:${m.at || i}`;
export function msgHtml(P, m, i, latest, extra = '') {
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
export function midFolded(P, msgs) {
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
export function renderChat(force, mode) {
  const P = S.panel; if (!P) return;
  if (P.tab === 'chat') renderChatView(P, P.views.panel, force, mode);
}
export function renderChatView(P, v, force, mode) {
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
export function chatAction(ev) {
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
export async function fetchChat() {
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
export function renderScreen(keepPos) {
  const P = S.panel; if (!P || P.tab !== 'screen') return; const scr = P.q('screen');
  if (P.demo) { scr.innerHTML = '<span class="muted">체험 모드에서는 실제 화면을 읽지 않아요.</span>'; return; }
  const near = !keepPos && scr.scrollHeight - scr.scrollTop - scr.clientHeight < 40;
  const txt = P.screenErr ? `화면을 읽지 못했어요: ${P.screenErr}` : P.lines == null ? '불러오는 중…' : P.lines.join('\n') || '(빈 화면)';
  if (scr.textContent !== txt) { scr.textContent = txt; if (near || P.first !== true) { scr.scrollTop = scr.scrollHeight; P.first = true; } }
}
export async function fetchScreen() {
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
export function stopPolling() { if (S.panel?.timer) { clearInterval(S.panel.timer); S.panel.timer = null; } }
export function syncScreen() {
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

export function showErr(msg) { const P = S.panel; if (!P) return; const x = P.q('err'); x.hidden = !msg; x.textContent = msg || ''; }
export async function openInSuperset(id) {
  try { const r = await fetch(api('/api/open'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ employeeId: id }) }); const b = await r.json().catch(() => ({})); toast(r.ok && b.ok !== false ? 'Superset에서 열었어요' : `열지 못했어요: ${b.error || r.status}`); } catch (err) { toast('열지 못했어요: ' + err.message); }
}
// small context menu (detail header ⋯ and right-click on an employee)
export function hideCtx() { $('#ctxMenu')?.remove(); document.removeEventListener('mousedown', ctxOutside, true); document.removeEventListener('keydown', ctxKey, true); }
export const ctxOutside = (ev) => { if (!ev.target.closest('#ctxMenu')) hideCtx(); };
export const ctxKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); hideCtx(); } };
export function showCtx(id, x, y) {
  hideCtx(); const e = empById(id); if (!e) return;
  const m = document.createElement('div'); m.id = 'ctxMenu'; m.className = 'ctxmenu'; m.setAttribute('role', 'menu');
  const off = S.demo || e.state === 'offline';
  m.innerHTML = `<button type="button" role="menuitem" data-c="open" ${S.demo ? 'disabled' : ''}>Superset에서 보기</button><button type="button" role="menuitem" class="danger" data-c="close" ${off ? 'disabled' : ''} title="${S.demo ? '체험 모드에서는 닫을 수 없어요' : off ? '퇴근한 세션이에요' : '이 터미널 세션 닫기'}">세션 닫기…</button>`;
  m.style.left = Math.max(6, Math.min(x, window.innerWidth - 206)) + 'px'; m.style.top = Math.max(6, Math.min(y, window.innerHeight - 100)) + 'px';
  m.addEventListener('click', (ev) => { const b = ev.target.closest('[data-c]'); if (!b || b.disabled) return; hideCtx(); if (b.dataset.c === 'open') openInSuperset(id); else closeSession(id); });
  document.body.appendChild(m); m.querySelector('button:not(:disabled)')?.focus();
  document.addEventListener('mousedown', ctxOutside, true); document.addEventListener('keydown', ctxKey, true);
}
export async function closeSession(id) {
  const e = id && empById(id); if (!e || S.demo) return;
  const busy = e.state === 'working' || e.state === 'approval';
  const ok = await askConfirm({ title: '세션 닫기', lines: [`<b>${esc(e.title || e.workspaceName)}</b>`, `모델: ${esc(MODEL_LABEL[e.model] || e.model)}`], warn: busy ? '지금 작업 중(또는 결재 대기)인 세션이에요. 닫으면 진행 중인 작업이 멈춰요.' : '', ok: '닫기', danger: true });
  if (!ok) return;
  try { await post('/api/close', { employeeId: id }); toast('세션을 닫았어요'); if (S.selectedId === id) closeDetail(false); }
  catch (err) { toast(`닫지 못했어요: ${err.message}`); }
}

// 「이번 일 끝나고 멈춤」 (K3 ⓐ): off → 「끝나면 멈춤」, armed (working) → 「끝나면 멈춤 ✓」 to switch off, stopped → 「멈춤 풀기」.
// Only this app's sends are refused once stopped; the session is not touched.
export function stopAfterBtnHtml(e) {
  if (S.demo || e.state === 'offline') return '';
  const v = e.stopAfter;
  if (!v) return '<button type="button" class="btn ghost small sabtn" data-sa="on" aria-pressed="false" title="지금 하는 일이 끝나면 이 앱에서 이 세션에 더 보내지 않아요 — 세션은 그대로 두고, 쉬는 중이면 바로 멈춰요">끝나면 멈춤</button>';
  return v === 'armed' ? '<button type="button" class="btn small sabtn on" data-sa="off" aria-pressed="true" title="켜져 있어요 — 지금 일이 끝나면 멈춰요. 누르면 꺼요">끝나면 멈춤 ✓</button>'
    : '<button type="button" class="btn small sabtn stopped" data-sa="off" aria-pressed="true" title="멈춘 세션이에요 — 누르면 다시 보낼 수 있어요">멈춤 풀기</button>';
}
export function stopNoteHtml(e) {
  if (S.demo || !e.stopAfter) return '';
  return e.stopAfter === 'armed' ? '<p class="stopnote" role="status">이번 일이 끝나면 멈춰요 — 그 뒤로 이 앱은 지시 · 키 · 결정 답을 보내지 않아요.</p>'
    : '<p class="stopnote stopped" role="status"><b>멈춤</b> — 이 앱은 이 세션에 지시 · 키 · 결정 답 · 보류 알림을 보내지 않아요. 「멈춤 풀기」로 풀어요.</p>';
}
export async function toggleStopAfter(id, on) {
  const e = empById(id); if (!e || S.demo) return;
  try { const r = await post('/api/stop-after', { employeeId: id, on }); e.stopAfter = r.stopAfter; renderDetail(true); renderOffice(); toast(on ? (r.stopAfter === 'stopped' ? '멈췄어요 — 이 앱에서 더 보내지 않아요' : '이번 일이 끝나면 멈춰요') : '멈춤을 풀었어요'); }
  catch (err) { toast(`바꾸지 못했어요: ${err.message}`); }
}
export function renderDetail(force) {
  const box = $('#detail');
  const e = allEmployees().find((x) => x.id === S.selectedId);
  if (!e) { box.innerHTML = ''; return; }
  if (S.composing && S.panel?.empId === e.id) { S.detailHeld = true; return; }
  const ef = effective(e);
  const reading = S.screenCtx.get(e.id);
  const screenModel = e.model === 'opencode' && reading && Date.now() - reading.at < 20000 ? reading.model : null;
  const back = S.view === 'office' && S.decReturn?.emp === e.id ? S.decReturn.id : null; // came here from a decision card on a narrow screen
  // the latest report's two lines (「무엇이 달라졌나 / 직접 확인하는 법」) on top, while that report is this session's latest
  const rid = `${e.id}:${e.lastEventAt}`; const rc = !S.demo && isLatestReport(rid) && reportsList().some((r) => r.id === rid) ? S.reportCache.get(rid) : null;
  if (!S.demo && isLatestReport(rid) && !rc && reportsList().some((r) => r.id === rid)) fetchReport(rid);
  const sum = rc?.status === 'ok' ? reportLinesHtml(rc.lines, 'dsum') : '';
  const key = JSON.stringify([e, ef.pose, S.demo, ctxOf(e)?.pct, screenModel, back, sum]);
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
  <div class="dhbtns">${stopAfterBtnHtml(e)}${decOpenFor(e.id) ? `<button type="button" class="btn small decempbtn" id="decEmpBtn" title="이 세션이 올린 결정 카드 보기">결정 ${decOpenFor(e.id)}</button>` : ''}${canStop(e) ? '<button type="button" class="btn danger small stopbtn" id="stopBtn" title="지금 하던 일을 멈춰요 — 입력창에서 Esc 만 눌러도 같아요">■ 중단</button>' : ''}<button type="button" class="dots" id="dotsBtn" aria-haspopup="menu" title="더 보기 — 세션 닫기, Superset에서 보기">⋯</button><button type="button" class="x" id="detailClose" aria-label="상세 닫기 (Esc, 입력창 밖에서)">✕</button></div></header>
  ${stopNoteHtml(e)}${sum}<section class="sendbox" id="sendHost"></section>
`;
  mountPanel(e, hadFocus, info);
}
