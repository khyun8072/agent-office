import { canStop, ctxOf, decSideOn, empById, fetchChat, fetchScreen, renderChat, renderDetail, trunc } from './chat.js';
import { $, S, api, askConfirm, pad, post, toast } from './common.js';
import { decUploader } from './decisions.js';
import { init, office } from './main.js';
import { esc } from './md.js';
import { nd } from './newtask.js';

// ---- composer in the detail panel: per-employee drafts ('bar:<id>') and one send routine
// ---- prompt history (↑/↓ recall, nothing is sent): prompts sent from this app (sessionStorage) + the user turns of the transcript
export const HIST_MAX = 50;
export function histLoad() { try { return JSON.parse(sessionStorage.getItem('ao.hist.v1') || '{}') || {}; } catch { return {}; } }
export function histAdd(id, text) {
  const t = String(text || '').trim(); if (!t) return;
  const h = histLoad(); const a = [t, ...(h[id] || []).filter((x) => x !== t)].slice(0, HIST_MAX); h[id] = a;
  const all = [t, ...(h['*'] || []).filter((x) => x !== t)].slice(0, HIST_MAX); h['*'] = all;
  try { sessionStorage.setItem('ao.hist.v1', JSON.stringify(h)); } catch { /* ignore */ }
}
export function histList(id) { // newest first, deduped
  const seen = new Set(); const out = [];
  const chat = S.panel && S.panel.empId === id ? (S.panel.chat || []).filter((m) => m.role === 'user').map((m) => String(m.text || '').trim()).filter((t) => t && !/^(\[Request interrupted|<(system-reminder|command-|local-command|task-notification))/.test(t)).reverse() : [];
  for (const t of [...(id === '*' ? [] : histLoad()[id] || []), ...(id === '*' ? histLoad()['*'] || [] : []), ...chat]) { if (t && !seen.has(t)) { seen.add(t); out.push(t); } if (out.length >= HIST_MAX) break; }
  return out;
}
// Enter sends, Shift+Enter is a newline; never while an IME (Korean) composition is in progress
export const isEnterSend = (ev) => ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && ev.keyCode !== 229;
// ↑/↓ recall in a textarea; h = {idx, draft}. Returns true if the key was consumed.
// y of the caret at pos inside a textarea, measured on a hidden copy with the same box and font (wrapping included)
export let caretMirror = null;
export function caretTop(ta, pos) {
  if (!caretMirror) { caretMirror = document.createElement('div'); caretMirror.setAttribute('aria-hidden', 'true'); document.body.appendChild(caretMirror); }
  const cs = getComputedStyle(ta); const m = caretMirror.style;
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'boxSizing', 'tabSize', 'wordBreak', 'overflowWrap']) m[k] = cs[k];
  Object.assign(m, { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', whiteSpace: 'pre-wrap', width: ta.clientWidth + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) + 'px', borderStyle: 'solid', overflow: 'hidden' });
  caretMirror.textContent = ta.value.slice(0, pos); const mk = document.createElement('span'); mk.textContent = '\u200b'; caretMirror.appendChild(mk);
  return mk.offsetTop;
}
export function histKey(ev, ta, h, list) {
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
export const slashLists = new Map(); const slashLoading = new Set();
export function loadSlash(id) {
  if (slashLists.has(id) || slashLoading.has(id) || S.demo) return; slashLoading.add(id);
  fetch(api('/api/slash', { id })).then((r) => r.json()).then((b) => { if (b.ok) { slashLists.set(id, b.list); for (const c of Object.values(S.panel?.comps || {})) c.slashRender?.(); } }).catch(() => {}).finally(() => slashLoading.delete(id));
}
// slash commands offered in the composer (the agent itself does the work; menus it opens show up as 「선택지」)
export const SLASH = {
  claude: [['/model', '모델 바꾸기 (메뉴)'], ['/effort', 'effort 바꾸기'], ['/clear', '대화 문맥 비우기'], ['/compact', '대화 요약해서 문맥 줄이기'], ['/context', '문맥 사용량 보기'],
    ['/usage', '사용 한도 보기'], ['/cost', '이 세션 비용 보기'], ['/status', '상태 보기'], ['/resume', '이전 대화 이어가기 (메뉴)'], ['/rewind', '이전 시점으로 되돌리기 (메뉴)'],
    ['/fast', 'Fast 모드 켜기/끄기'], ['/memory', '메모리 파일 편집'], ['/mcp', 'MCP 서버 보기'], ['/permissions', '권한 규칙 보기'], ['/config', '설정 (메뉴)'], ['/init', 'CLAUDE.md 만들기'],
    ['/review', '변경 리뷰'], ['/help', '도움말']],
  codex: [['/model', '모델·effort 바꾸기 (메뉴)'], ['/permissions', '승인 방식 바꾸기 (메뉴)'], ['/status', '상태·사용량 보기'], ['/compact', '대화 요약해서 문맥 줄이기'],
    ['/new', '새 대화 시작'], ['/diff', '변경 내용 보기'], ['/review', '변경 리뷰'], ['/init', 'AGENTS.md 만들기'], ['/mcp', 'MCP 서버 보기'], ['/mention', '파일 언급'], ['/quit', '종료']],
  // Antigravity's own menu (measured 2026-12-10): it answers "Unknown command" to Claude's skills and commands it does not have
  agy: [['/model', '모델 바꾸기 (메뉴)'], ['/effort', 'effort 바꾸기 (메뉴)'], ['/clear', '대화 문맥 비우기'], ['/compact', '대화 요약해서 문맥 줄이기'], ['/context', '문맥 사용량 보기'],
    ['/usage', '사용 한도 보기'], ['/credits', '남은 크레딧 보기'], ['/diff', '변경 내용 보기'], ['/tasks', '백그라운드 작업 보기'], ['/permissions', '권한 규칙 보기'], ['/mcp', 'MCP 서버 보기'],
    ['/skills', '스킬 목록 보기'], ['/plan', '계획부터 세우고 실행'], ['/rename', '대화 이름 바꾸기'], ['/help', '도움말']],
};
export const compHtml = () => `<div class="comp"><div class="compmenu slashmenu" data-c="slash" role="listbox" hidden></div><textarea data-c="text" rows="1" maxlength="8000" aria-label="이 세션에 보내기" placeholder="이 세션에 보내기 — Enter 보내기 · Shift+Enter 줄바꿈 · ↑ 이전 지시"></textarea>
  <div class="comprow"><label class="nosub"><input type="checkbox" data-c="nosub"> Enter 없이 입력만</label><span class="errtxt" data-c="err" role="alert"></span><span class="sp"></span><span class="ctxhint" data-c="hint" hidden>문맥이 거의 찼어요</span>
  <span class="mwrap"><button type="button" class="btn ghost small" data-c="attach" title="파일을 올려 경로를 넣어요 — 입력창에 끌어다 놓거나 붙여넣어도 돼요">📎 파일</button><input type="file" data-c="file" multiple hidden><button type="button" class="btn ghost small" data-c="hbtn" title="이전에 보낸 지시 10개">↑ 이전 지시</button><div class="compmenu histmenu" data-c="hmenu" role="menu" hidden></div></span>
  <span class="mwrap"><button type="button" class="btn ghost small" data-c="more" aria-haspopup="menu" aria-label="더 보기" title="더 보기">⋯</button><div class="compmenu" data-c="menu" role="menu" hidden><button type="button" role="menuitem" data-c="clear" title="먼저 /clear 로 대화 문맥을 비운 뒤 보내요">/clear 후 보내기…</button></div></span>
  <button type="button" class="btn danger" data-c="stop" title="지금 하던 일을 멈춰요 — 입력창에서 Esc 만 눌러도 같아요" hidden>■ 중단</button><button type="button" class="btn" data-c="send">보내기</button></div></div>`;
export function wireComposer(root, getId) {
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
export function insertPath(text, p) {
  const t = (/\s/.test(p) ? `"${p}"` : p) + ' '; const a = text.selectionStart, b = text.selectionEnd, v = text.value;
  const pre = a > 0 && !/\s$/.test(v.slice(0, a)) ? ' ' : '';
  text.value = v.slice(0, a) + pre + t + v.slice(b); text.selectionStart = text.selectionEnd = a + pre.length + t.length;
  text.dispatchEvent(new Event('input', { bubbles: true }));
}
export async function uploadFiles(text, errEl, files) {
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
export function dropTarget(at) {
  if (!$('#newDlg').hidden) return { root: $('#newForm'), addFiles: (l) => uploadFiles(nd.prompt, nd.err, l) };
  if (S.demo) return null;
  if (S.view === 'decisions' && !(decSideOn() && at?.closest?.('#detail'))) {
    const ans = $('#viewDecisions .dans'); return ans ? { root: ans, dec: true, addFiles: decUploader(ans.querySelector('[data-dans]').dataset.dans) } : null;
  }
  return S.panel?.comps.panel || null;
}
export const clearDropping = () => {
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
export const stopping = new Set();
export async function interruptSession(id, viaEsc) {
  const e = empById(id); if (!e || S.demo || e.state === 'offline' || stopping.has(id)) return;
  if (!viaEsc && e.activity?.tool && !(await askConfirm({ title: '중단', lines: [`<b>${esc(e.title || e.workspaceName)}</b>`, '진행 중인 작업을 멈출까요?'], ok: '중단', danger: true }))) return;
  stopping.add(id);
  try { await post('/api/interrupt', { employeeId: id }); S.interrupted.set(id, e.lastEventAt); toast('중단 신호(Esc)를 보냈어요'); renderComposers(); renderDetail(true); }
  catch (err) { toast(`중단하지 못했어요: ${err.message} — Superset 터미널에서 Esc 를 눌러 주세요`); }
  stopping.delete(id);
  setTimeout(() => { if (S.panel?.empId === id) { fetchChat(); fetchScreen(); } }, 900);
}
export async function composerSend(c, clearFirst) {
  const id = c.getId(); const e = empById(id); const text = c.text.value;
  if (!e || S.sending.has(id) || S.demo || e.state === 'offline') return;
  if (!text.trim()) { c.err.textContent = '보낼 내용을 입력하세요'; return; }
  // Claude Code and Codex run a prompt that begins with "!" in the shell instead of sending it to the model (measured 2026-12-10;
  // Antigravity sends it as text). One space in front makes it plain text in both (measured), so 「글로 보내기」 sends that.
  let out = text;
  if (text[0] === '!' && (e.model === 'claude' || e.model === 'codex')) {
    const how = await askConfirm({ title: '셸 명령으로 실행될 글', lines: [`<b>${esc(e.title || e.workspaceName)}</b>`, `맨 앞이 <code>!</code> 라서 ${e.model === 'codex' ? 'Codex' : 'Claude Code'} 는 이 글을 모델에게 보내지 않고 <b>셸 명령으로 실행</b>해요.`, '글로 보내려면 「글로 보내기」 — 앞에 공백 한 칸을 붙여 모델에게 보내요.'], ok: '셸 명령으로 실행', alt: '글로 보내기', danger: true });
    if (!how) return;
    if (how === 'alt') out = ' ' + text;
  }
  if (clearFirst && !(await askConfirm({ title: '/clear 후 보내기', lines: [`<b>${esc(e.title || e.workspaceName)}</b>`, '/clear 하면 이 세션의 대화 문맥이 비워져요. 계속할까요?'], ok: '/clear 후 보내기', danger: true }))) return;
  const submit = clearFirst || !c.nosub.checked; c.err.textContent = ''; S.sending.add(id); renderComposers();
  if (clearFirst) c.err.textContent = '/clear 보내는 중… 비워질 때까지 기다려요 (최대 10초)';
  const sentAt = Date.now();
  try {
    const r = await post('/api/send', clearFirst ? { employeeId: id, text: out, clearFirst: true } : { employeeId: id, text: out, submit });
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
export function renderComposers() { for (const c of Object.values(S.panel?.comps || {})) c.render(); }
// ---- floating bar (only while no employee is selected): pick a session -> its detail opens and the text moves into that composer
