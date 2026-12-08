import { empById, fetchScreen, layout, linkHtml, showErr, syncDisabled } from './chat.js';
import { $, $$, S, allEmployees, api, floorName, fmtTime, pad, post, rel, toast, visibleEmployees } from './common.js';
import { esc } from './md.js';

// ---- approval choices (parsed from the screen text)
export function parseChoices(lines) {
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
export function approvalView(lines) {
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
export const DLG_KIND = [[/^bash command/i, '명령 실행'], [/^create file/i, '새 파일 만들기'], [/^edit file|^edit notebook/i, '파일 고치기'], [/^(read file|read)$/i, '파일 읽기'], [/^fetch/i, '웹 페이지 가져오기'], [/^web ?search/i, '웹 검색'], [/^(tool use|mcp)/i, '외부 도구 사용'], [/^(delete|remove) file/i, '파일 지우기']];
export function parseDialog(lines) {
  const L = lines || []; const o1 = L.findLastIndex((l) => /^\s*[›>❯▶●○◉*]?\s*1[.)]\s/.test(l)); if (o1 < 0) return null;
  const rule = L.slice(0, o1).findLastIndex((l) => /^\s*─{8,}\s*$/.test(l)); if (rule < 0 || o1 - rule > 60) return null;
  const D = L.slice(rule + 1, o1); const qi = D.findLastIndex((l) => /\?\s*$/.test(l)); if (qi < 0) return null;
  const titleI = D.findIndex((l) => l.trim()); if (titleI < 0 || titleI >= qi) return null;
  const titleEn = D[titleI].trim(); const kind = DLG_KIND.find(([re]) => re.test(titleEn))?.[1] || '';
  const dash = (l) => /^\s*╌{8,}\s*$/.test(l); const d1 = D.findIndex(dash); const d2 = D.findLastIndex(dash);
  const note = (a, b) => D.slice(a, b).map((l) => l.trim()).filter((l) => l && !/^Tip:/i.test(l));
  const body = d1 >= 0 && d2 > d1 ? D.slice(d1 + 1, d2).map((l) => l.replace(/^ (│ ?)?/, '')).join('\n').replace(/^\n+|\s+$/g, '') : '';
  const desc = d1 >= 0 && d1 < qi ? [...note(titleI + 1, d1), ...note(d2 + 1, qi)] : note(titleI + 1, qi);
  const q = D[qi].trim(); let m;
  const qKo = /^do you want to proceed\?$/i.test(q) ? '진행할까요?' : (m = /^do you want to create (.+)\?$/i.exec(q)) ? `${m[1]} 파일을 만들까요?` : (m = /^do you want to make this edit to (.+)\?$/i.exec(q)) ? `${m[1]} 파일을 이렇게 고칠까요?` : (m = /^do you want to (?:allow|let) .*?(fetch|read|use|run)/i.exec(q)) ? '허락할까요?' : '';
  // the file a Create/Edit/Read dialog is about: a path, or (file dialogs) the bare name on the line under the title ("notes.md")
  const fileDlg = /^(create|edit|read|delete|remove|write)\b.*\b(file|notebook)|^read$/i.test(titleEn);
  const isPath = (l, i) => /^[~.\w-]*\/\S*$/.test(l) || (fileDlg && i === 0 && /^[^\s/]+\.\w{1,8}$/.test(l));
  const files = desc.filter(isPath); const rest = desc.filter((l, i) => !isPath(l, i));
  // 「무엇을 하려는지」 in one line: the file, else the command's first line, else Claude's first line
  const target = files[0] || (/^bash/i.test(titleEn) && body ? body.split('\n').find((l) => l.trim())?.trim() || '' : '') || rest[0] || '';
  return { kind, titleEn, files, desc: rest, body, target, question: q, questionKo: qKo };
}
// a permission option -> what pressing it means, in Korean (the English original stays under it)
export function optionKo(label) {
  const t = label.replace(/\s+/g, ' ').replace(/[‘’]/g, "'").trim(); let m; // the screen writes "don’t
  if (/^yes$/i.test(t)) return '허락 — 이번 한 번만';
  if (/^no\b/i.test(t)) return /tell claude/i.test(t) ? '거절 — Claude에게 다르게 하라고 말하기' : '거절';
  if (/switch to auto mode/i.test(t)) return '허락 + 자동 모드로 바꾸기 (이후 결재는 Claude가 스스로 판단)';
  if (/accept edits/i.test(t)) return '허락 + 이 세션 동안 파일 수정은 묻지 않기';
  if ((m = /^yes, (?:and )?(?:always allow|don't ask again for):? (.+?)(?: from this project| for this session)?$/i.exec(t))) return `허락 + 앞으로 묻지 않기: ${m[1].replace(/^access to /i, '')}${/from this project/i.test(t) ? ' (이 프로젝트)' : /for this session/i.test(t) ? ' (이 세션)' : ''}`;
  if (/^yes\b/i.test(t)) return '허락 — ' + t.replace(/^yes,?\s*(and\s*)?/i, '');
  return '';
}
// a ←/→ slider (Claude /effort): a line with the ▲ marker and the level names right under it
export function parseSlider(lines) {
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
export function approvalHtml(id, lines, attrs) {
  const ch = parseChoices(lines); const v = approvalView(lines); const hints = parseHints(lines); const sl = ch.length ? null : parseSlider(lines);
  const dlg = ch.length ? parseDialog(lines) : null; const panel = !ch.length && !sl && panelOpen(lines || []);
  const rich = hints.some((h) => ['s', 'left', 'right', 'space'].includes(h.key));
  const typeable = /type to (filter|search)|to search\b|search ·|^\s*search\b/im.test((lines || []).slice(-6).join('\n'));
  // always offer ↑ ↓ Enter Esc; the footer adds the menu's own keys with their meaning
  const keys = [...hints]; for (const k of panel ? ['left', 'right', 'up', 'down', 'esc'] : ['up', 'down', 'enter', 'esc']) if (!keys.some((h) => h.key === k)) keys.push({ key: k, label: { up: '↑', down: '↓', enter: 'Enter', esc: panel ? 'Esc 닫기' : 'Esc 취소', left: '← 탭', right: '탭 →' }[k] });
  return `<div class="appr${panel ? ' panel' : ''}"><b>${dlg ? '결재' : panel ? '설정 창' : '선택지'}</b> <small>— ${dlg ? '무엇을 허락할지 읽고 버튼을 누르세요.' : panel ? '← → 로 탭(Status·Config·Usage·Stats)을 바꾸고, ↑↓ 로 내려 보고, Esc 로 닫아요.' : '↑↓ 로 고르고 Enter, 또는 버튼을 누르세요.'}</small>
    ${sl ? `<div class="slider" role="radiogroup" aria-label="단계">${sl.levels.map((n, i) => `<button type="button" class="btn ${i === sl.cur ? 'cur' : 'ghost'}" data-aslide="${i - sl.cur}" aria-checked="${i === sl.cur}" role="radio" ${attrs}>${esc(n)}</button>`).join('')}</div>${sl.note || sl.extra ? `<p class="slnote">${esc([sl.note, sl.extra].filter(Boolean).join(' · '))}</p>` : ''}` : ''}
    ${dlg ? '' : ch.length || sl ? `<details class="apprmore"><summary>화면 원문 보기</summary><pre class="apprraw">${esc(v.raw)}</pre></details>` : `<pre class="apprraw">${v.raw ? esc(v.raw) : '화면을 불러오는 중…'}</pre>`}
    ${dlg ? `<div class="dlg"><p class="dlgwhat" title="${esc(dlg.titleEn)}"><b>${esc(dlg.kind || dlg.titleEn)}</b>${dlg.target ? ` <code>${esc(dlg.target.length > 160 ? dlg.target.slice(0, 160) + '…' : dlg.target)}</code>` : ' 허락 요청'}</p>
      ${dlg.files.length > 1 ? `<p class="dlgdesc"><small>파일</small> <code>${esc(dlg.files.join(' '))}</code></p>` : ''}
      ${dlg.desc.length ? `<p class="dlgdesc"><small>Claude 설명</small> ${esc(dlg.desc.join(' '))}</p>` : ''}
      ${dlg.body && dlg.body !== dlg.target ? `<pre class="dlgbody">${esc(dlg.body)}</pre>` : ''}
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
export const PANEL_RE = /^\s*Settings\s+Status\s+Config\s+Usage\b/;
export const panelOpen = (L) => { const i = L.findLastIndex((l) => PANEL_RE.test(l)); return i >= 0 && !L.slice(i + 1).some((l) => /^\s*[❯›]\s/.test(l)); };
export const menuOpen = (lines) => {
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
export const HINT_KO = { cancel: '취소', confirm: '확인', adjust: '조절', 'set as default': '확정 + 새 세션 기본값으로 저장', 'use this session only': '이 세션에만 적용',
  'this session only': '이 세션에만 적용', select: '선택', continue: '계속', toggle: '켜기/끄기', switch: '탭 바꾸기', preview: '미리보기', 'go back': '뒤로', back: '뒤로',
  default: '확정 + 새 세션 기본값으로 저장', session: '이 세션에만 적용', 'show all projects': '모든 프로젝트 보기', 'only show current branch': '현재 브랜치만', rename: '이름 바꾸기',
  close: '닫기', 'only show current repo': '현재 저장소만', search: '검색', filter: '검색', tabs: '탭으로', 'clear': '지우기', clear: '지우기', amend: '고쳐 쓰기' };
export const HINT_KEYS = { enter: ['enter'], 'enter/↓': ['enter'], esc: ['esc'], tab: ['tab'], space: ['space'], s: ['s'], '←/→': ['left', 'right'], '↑/↓': ['up', 'down'], '↑': ['up'], '↓': ['down'] };
export const KEY_GLYPH = { enter: 'Enter', esc: 'Esc', tab: 'Tab', space: 'Space', s: 's', left: '←', right: '→', up: '↑', down: '↓' };
export function parseHints(lines) {
  const out = []; const seen = new Set();
  // footer lines only: they join hints with '·' or say "x to y" (a list item like "↓ Ok" is not a hint)
  for (const l of (lines || []).slice(-6).filter((x) => x.includes('·') || /\s(to|for)\s/i.test(x))) for (const seg of l.split('·')) {
    const m = /^\s*(ctrl\+[a-z]|enter\/↓|enter|esc|tab|space|←\/→|↑\/↓|↑|↓|s)\s+(?:(?:to|for)\s+)?([a-z][a-z /]{1,40}?)\s*$/i.exec(seg); if (!m) continue; // Codex writes "enter select · esc back"
    if (/^ctrl/i.test(m[1]) && /^[a-z] /i.test(m[2])) continue; // a chord ("ctrl+x r to report …"): one button cannot send it
    const act = m[2].toLowerCase(); const ko = HINT_KO[act] || act; const kn = m[1].toLowerCase();
    if (kn.startsWith('ctrl+')) { const k = 'ctrl-' + kn.slice(5); if (!seen.has(k)) { seen.add(k); out.push({ key: k, label: `Ctrl+${kn.slice(5).toUpperCase()} ${ko}` }); } continue; }
    for (const k of HINT_KEYS[m[1].toLowerCase()] || []) if (!seen.has(k)) { seen.add(k); out.push({ key: k, label: HINT_KEYS[m[1].toLowerCase()].length > 1 ? KEY_GLYPH[k] : `${KEY_GLYPH[k]} ${ko}` }); }
  }
  return out;
}

export function renderApproval(P) {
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
export const BOX_KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'enter', Escape: 'esc', Tab: 'tab', ' ': 'space', Backspace: 'backspace' };
export function boxKey(ev, P) {
  if (ev.target.closest('[data-atype]') || ev.isComposing || ev.metaKey || ev.altKey) return;
  let k = ev.ctrlKey ? (/^[a-z]$/i.test(ev.key) ? 'ctrl-' + ev.key.toLowerCase() : null) : BOX_KEYS[ev.key] || (/^[1-9]$/.test(ev.key) ? ev.key : ev.key === 's' ? 's' : null);
  if (!k) return;
  if (ev.key === 'Enter' && ev.target.closest('button')) return; // Enter on a focused button = click it
  ev.preventDefault(); ev.stopPropagation();
  if (/^[1-9]$/.test(k) && P.q('approval').querySelector('[data-amove]')) { moveCursor(P.empId, Number(k)); return; }
  post('/api/key', { employeeId: P.empId, key: k }).then(() => setTimeout(fetchScreen, 60)).catch((err) => showErr(`키를 보내지 못했어요: ${err.message}`));
}
export async function stepKeys(id, d, plus, minus) {
  const P = S.panel; if (!P || P.empId !== id || S.demo || !d) return;
  P.busy = true; syncDisabled();
  try { for (let i = 0; i < Math.abs(d); i++) await post('/api/key', { employeeId: id, key: d > 0 ? plus : minus }); }
  catch (err) { showErr(`키를 보내지 못했어요: ${err.message}`); }
  P.busy = false; syncDisabled(); setTimeout(fetchScreen, 60);
}
export async function moveCursor(id, n) {
  const P = S.panel; if (!P || P.empId !== id || S.demo) return;
  const cur = parseChoices(P.lines).find((c) => c.selected); if (!cur) { toast('지금 선택된 항목을 찾지 못했어요. ↑/↓ 를 쓰세요'); return; }
  const d = n - Number(cur.n); if (!d) return;
  P.busy = true; syncDisabled();
  try { for (let i = 0; i < Math.abs(d); i++) await post('/api/key', { employeeId: id, key: d > 0 ? 'down' : 'up' }); }
  catch (err) { showErr(`키를 보내지 못했어요: ${err.message}`); }
  P.busy = false; syncDisabled(); setTimeout(fetchScreen, 60);
}
export async function answerKey(id, key) {
  if (S.demo) return;
  const P = S.panel; if (P && P.empId === id) { P.busy = true; syncDisabled(); showErr(''); }
  try { await post('/api/key', { employeeId: id, key }); }
  catch (err) { if (S.panel && S.panel.empId === id) showErr(`키를 보내지 못했어요: ${err.message}`); else toast(`키를 보내지 못했어요: ${err.message}`); }
  if (P && S.panel === P) { P.busy = false; syncDisabled(); }
  setTimeout(() => { if (S.panel?.empId === id) fetchScreen(); refreshModalScreens(); }, 80);
}
// ---- waiting modal: approval choices for each waiting item
export async function refreshModalScreens() {
  if (!S.modalOpen || S.demo) return;
  const ids = (S.data?.waiting || []).filter((w) => w.kind === 'approval').map((w) => w.employeeId);
  await Promise.all(ids.map(async (id) => {
    try { const r = await fetch(api('/api/screen', { id })); const b = await r.json(); if (r.ok && b.ok !== false) S.screens.set(id, { lines: b.lines || [], at: Date.now() }); } catch { /* ignore */ }
  }));
  if (S.modalOpen) renderModal();
}

// ================= waiting modal =================
export function renderModal() {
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
export function openModal() {
  S.modalOpen = true; refreshModalScreens(); clearInterval(S.modalTimer);
  S.modalTimer = setInterval(() => { if (document.visibilityState === 'visible') refreshModalScreens(); }, 3000);
  S.modalFrom = document.activeElement; renderModal(); $('#modalClose').focus();
}

export function closeModal() { S.modalOpen = false; clearInterval(S.modalTimer); $('#modal').hidden = true; (document.contains(S.modalFrom) ? S.modalFrom : $('#map'))?.focus?.(); }
