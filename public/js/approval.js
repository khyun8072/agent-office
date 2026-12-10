import { empById, fetchScreen, layout, showErr, syncDisabled } from './chat.js';
import { S, api, pad, post, toast } from './common.js';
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
  return { raw: L.slice(start).join('\n'), question, title: menuTitle(L, o1) };
}
// the menu's own heading ("Select model", "Switch Model", "Set Effort", "Select Model and Effort"): the first words-only line after
// the last long rule above the options (or above the bottom), within 14 lines
function menuTitle(L, o1) {
  const end = o1 >= 0 ? o1 : L.length; let from = Math.max(0, end - 14);
  const r = L.slice(from, end).findLastIndex((l) => /^\s*[─━▔]{40,}\s*$/.test(l)); if (r >= 0) from += r + 1;
  return L.slice(from, end).find((l) => /^\s{0,4}[A-Z][a-z]+(?: [A-Za-z]+){0,5}\s*$/.test(l))?.trim() || '';
}
// a Claude permission dialog, in plain words: what kind of request, Claude's own note, the command/file (between ╌ rules), the question
// measured layout: "─── / Bash command / [Tip: …] / <description> / ╌╌╌ / <command> / ╌╌╌ / Do you want to proceed? / ❯ 1. Yes …"
export const DLG_KIND = [[/^(bash )?command$/i, '명령 실행'], [/^create file/i, '새 파일 만들기'], [/^edit file|^edit notebook/i, '파일 고치기'], [/^(read file|read)$/i, '파일 읽기'], [/^fetch/i, '웹 페이지 가져오기'], [/^web ?search/i, '웹 검색'], [/^(tool use|mcp)/i, '외부 도구 사용'], [/^(delete|remove) file/i, '파일 지우기']];
export function parseDialog(lines) {
  const L = lines || []; const o1 = L.findLastIndex((l) => /^\s*[›>❯▶●○◉*]?\s*1[.)]\s/.test(l)); if (o1 < 0) return null;
  const rule = L.slice(0, o1).findLastIndex((l) => /^\s*─{8,}\s*$/.test(l)); if (rule < 0 || o1 - rule > 60) return null;
  const D = L.slice(rule + 1, o1); const qi = D.findLastIndex((l) => /\?\s*$/.test(l)); if (qi < 0) return null;
  const titleI = D.findIndex((l) => l.trim()); if (titleI < 0 || titleI >= qi) return null;
  // several requests in a row put their count on the title line: "Read file          1 of 4"
  // Antigravity: the title ("Command") sits above the rule, then "Requesting permission for:" and the indented command
  const agyReq = /^requesting permission for:?$/i.test(D[titleI].trim());
  const tm = /^(.*?)\s{2,}(\d+) of (\d+)$/.exec(D[titleI].trim()); const titleEn = agyReq ? (L[rule - 1] || '').trim() || 'Command' : tm ? tm[1] : D[titleI].trim(); const step = tm ? `${tm[3]}개 중 ${tm[2]}번째` : '';
  const kind = DLG_KIND.find(([re]) => re.test(titleEn))?.[1] || '';
  const dash = (l) => /^\s*╌{8,}\s*$/.test(l); const d1 = D.findIndex(dash); const d2 = D.findLastIndex(dash);
  const note = (a, b) => D.slice(a, b).map((l) => l.trim()).filter((l) => l && !/^Tip:/i.test(l));
  const body = agyReq ? D.slice(titleI + 1, qi).map((l) => l.replace(/^ {1,3}/, '')).join('\n').replace(/^\n+|\s+$/g, '')
    : d1 >= 0 && d2 > d1 ? D.slice(d1 + 1, d2).map((l) => l.replace(/^ (│ ?)?/, '')).join('\n').replace(/^\n+|\s+$/g, '') : '';
  const desc = agyReq ? [] : d1 >= 0 && d1 < qi ? [...note(titleI + 1, d1), ...note(d2 + 1, qi)] : note(titleI + 1, qi);
  const q = D[qi].trim(); let m;
  const qKo = /^do you want to proceed\?$/i.test(q) ? '진행할까요?' : /^run this command\?$/i.test(q) ? '이 명령을 실행할까요?' : (m = /^do you want to create (.+)\?$/i.exec(q)) ? `${m[1]} 파일을 만들까요?` : (m = /^do you want to make this edit to (.+)\?$/i.exec(q)) ? `${m[1]} 파일을 이렇게 고칠까요?` : (m = /^do you want to (?:allow|let) .*?(fetch|read|use|run)/i.exec(q)) ? '허락할까요?' : '';
  // the file a Create/Edit/Read dialog is about: a path, or (file dialogs) the bare name on the line under the title ("notes.md")
  const fileDlg = /^(create|edit|read|delete|remove|write)\b.*\b(file|notebook)|^read$/i.test(titleEn);
  const isPath = (l, i) => /^[~.\w-]*\/\S*$/.test(l) || (fileDlg && i === 0 && /^[^\s/]+\.\w{1,8}$/.test(l));
  const files = desc.filter(isPath); const rest = desc.filter((l, i) => !isPath(l, i));
  // 「무엇을 하려는지」 in one line: the file, else the command's first line, else Claude's first line
  // (a tool call shown as the body, "Read(/path/a.png)", stands for its argument)
  const call = /^[A-Z]\w*\((.+)\)$/.exec(body.trim());
  const target = files[0] || (/^(bash|command)/i.test(titleEn) && body ? body.split('\n').find((l) => l.trim())?.trim() || '' : '') || (call ? call[1] : '') || rest[0] || '';
  return { kind, titleEn, step, files, desc: rest, body: call && !/^(bash|command)/i.test(titleEn) ? '' : body, target, question: q, questionKo: qKo };
}
// a permission option -> what pressing it means, in Korean (the English original stays under it)
export function optionKo(label) {
  const t = label.replace(/\s+/g, ' ').replace(/[‘’]/g, "'").trim(); let m; // the screen writes "don’t
  if (/^yes(, run command)?$/i.test(t)) return '허락 — 이번 한 번만';
  // Antigravity: "Yes, and always allow in this conversation for commands that start with 'x'" / "… (Persist to settings.json)"
  if ((m = /^yes, and always allow (in this conversation )?for commands that start with '?(.+?)'?( \(persist to settings\.json\))?$/i.exec(t))) return `허락 + ${m[1] ? '이 대화 동안 묻지 않기' : '앞으로 늘 묻지 않기(설정 파일에 저장)'}: ${m[2]}로 시작하는 명령`;
  if (/^no\b/i.test(t)) return /tell claude/i.test(t) ? '거절 — Claude에게 다르게 하라고 말하기' : '거절';
  if ((m = /^yes, allow (reading|writing|editing) (?:from|to|in) (.+?) during this session$/i.exec(t))) return `허락 + 이 세션 동안 묻지 않기: ${m[2]} ${{ reading: '읽기', writing: '쓰기', editing: '고치기' }[m[1].toLowerCase()]}`;
  if (/switch to auto mode/i.test(t)) return '허락 + 자동 모드로 바꾸기 (이후 결재는 Claude가 스스로 판단)';
  if (/accept edits/i.test(t)) return '허락 + 이 세션 동안 파일 수정은 묻지 않기';
  if ((m = /^yes, (?:and )?(?:always allow|don't ask again for):? (.+?)(?: from this project| for this session)?$/i.exec(t))) return `허락 + 앞으로 묻지 않기: ${m[1].replace(/^access to /i, '')}${/from this project/i.test(t) ? ' (이 프로젝트)' : /for this session/i.test(t) ? ' (이 세션)' : ''}`;
  if (/^yes\b/i.test(t)) return '허락 — ' + t.replace(/^yes,?\s*(and\s*)?/i, '');
  return '';
}
// a ←/→ slider (Claude /effort): a line with the ▲ marker and the level names right under it
export function parseSlider(lines) {
  const L = lines || []; const i = L.findLastIndex((l) => l.includes('▲')); if (i < 0 || i + 1 >= L.length) return null;
  const caret = [...L[i]].indexOf('▲'); const row = [...L[i + 1].replace(/\s{2,}\w+ to \w+.*$/, '')]; // a trailing hint ("tab to toggle") is not a level
  const levels = []; let w = '';
  row.forEach((ch, k) => { if (/[a-z]/i.test(ch)) { if (!w) levels.push({ start: k }); w += ch; } else if (w) { levels[levels.length - 1].name = w; levels[levels.length - 1].end = k; w = ''; } });
  if (w) { levels[levels.length - 1].name = w; levels[levels.length - 1].end = row.length; }
  const lv = []; for (const x of levels) { if (!/^[a-z]+$/.test(x.name) || (lv.length && x.start - lv[lv.length - 1].end > 12)) break; lv.push(x); } // stop at "Tab to toggle"
  if (lv.length < 2) return null;
  let cur = 0, best = Infinity; lv.forEach((x, k) => { const d = Math.abs((x.start + x.end - 1) / 2 - caret); if (d < best) { best = d; cur = k; } });
  const extra = L[i].replace(/[─━▲\s]+/, ' ').trim().replace(/\s{2,}/g, ' '); const note = (L[i + 2] || '').trim();
  return { levels: lv.map((x) => x.name), cur, extra: extra.replace(/^[─━▲\s]+/, ''), note: /to |·/.test(note) ? '' : note };
}
// menu headings in Korean (the English stays as the tooltip)
const TITLE_KO = [[/^(select|switch) model( and effort)?$/i, '모델 고르기'], [/^(set )?effort$/i, 'effort 고르기']];
// The box, top to bottom: one line saying what is asked · the choices as big buttons · the menu's own keys small, 취소 (Esc) on the
// right · the terminal text folded (open only when it is the content itself: a settings panel, or a menu without numbered choices)
export function approvalHtml(id, lines, attrs) {
  const ch = parseChoices(lines); const v = approvalView(lines); const hints = parseHints(lines); const sl = ch.length ? null : parseSlider(lines);
  const dlg = ch.length ? parseDialog(lines) : null; const panel = !ch.length && !sl && panelOpen(lines || []);
  const rich = hints.some((h) => ['s', 'left', 'right', 'space'].includes(h.key));
  const sess = hints.some((h) => h.key === 's'); // "s to use this session only": a number (or a level) = move there, then s
  const typeable = /type to (filter|search)|to search\b|search ·|^\s*search\b/im.test((lines || []).slice(-6).join('\n'));
  // always offer ↑ ↓ Enter Esc; the footer adds the menu's own keys with their meaning
  const keys = [...hints]; for (const k of panel ? ['left', 'right', 'up', 'down', 'esc'] : ['up', 'down', 'enter', 'esc']) if (!keys.some((h) => h.key === k)) keys.push({ key: k, label: { up: '↑', down: '↓', enter: 'Enter', esc: panel ? 'Esc 닫기' : 'Esc 취소', left: '← 탭', right: '탭 →' }[k] });
  const esck = keys.find((h) => h.key === 'esc'); const others = keys.filter((h) => h.key !== 'esc');
  const cancelWord = /뒤로|닫기/.exec(esck.label)?.[0] || '취소';
  const tag = dlg ? '결재' : panel ? '설정 창' : '선택지';
  const titleEn = dlg ? dlg.question : v.question || v.title; const titleKo = dlg ? dlg.questionKo : TITLE_KO.find(([re]) => re.test(titleEn))?.[1] || '';
  const head = titleKo || titleEn || (panel ? '← → 로 탭을 바꾸고 ↑↓ 로 내려 봐요' : ch.length ? '하나를 고르세요' : '↑↓ 로 고르고 Enter');
  const btn = (c) => { const ko = dlg ? optionKo(c.label) : ''; return `<button type="button" class="btn ghost apprchoice${c.selected ? ' cur' : ''}" ${rich ? `data-amove="${esc(c.n)}"${sess ? ' data-asess' : ''}` : `data-akey="${esc(c.n)}"`} title="${esc(c.label)}" ${attrs}><span class="apprn">${esc(c.n)}</span><span class="apprl">${ko ? `${esc(ko)}<small>${esc(c.label)}</small>` : esc(c.label)}</span></button>`; };
  const rawOpen = !ch.length && !sl && !dlg;
  return `<div class="appr${panel ? ' panel' : ''}">
    <div class="apprhd"><b class="apprtag">${tag}</b><p class="apprq"${titleEn && titleEn !== head ? ` title="${esc(titleEn)}"` : ''}>${esc(head)}${titleKo && titleEn ? ` <small>${esc(titleEn)}</small>` : ''}</p></div>
    ${dlg ? `<div class="dlg"><p class="dlgwhat" title="${esc(dlg.titleEn)}"><b>${esc(dlg.kind || dlg.titleEn)}</b>${dlg.step ? ` <small>${esc(dlg.step)}</small>` : ''}${dlg.target ? ` <code>${esc(dlg.target.length > 160 ? dlg.target.slice(0, 160) + '…' : dlg.target)}</code>` : ' 허락 요청'}</p>
      ${dlg.files.length > 1 ? `<p class="dlgdesc"><small>파일</small> <code>${esc(dlg.files.join(' '))}</code></p>` : ''}
      ${dlg.desc.length ? `<p class="dlgdesc"><small>설명</small> ${esc(dlg.desc.join(' '))}</p>` : ''}
      ${dlg.body && dlg.body !== dlg.target ? `<pre class="dlgbody">${esc(dlg.body)}</pre>` : ''}</div>` : ''}
    ${sl ? `<div class="slider" role="radiogroup" aria-label="단계">${sl.levels.map((n, i) => `<button type="button" class="btn ${i === sl.cur ? 'cur' : 'ghost'}" data-aslide="${i - sl.cur}" data-alevel="${i}"${sess ? ' data-asess' : ''} aria-checked="${i === sl.cur}" role="radio" ${attrs}>${esc(n)}</button>`).join('')}</div>${sl.note || sl.extra ? `<p class="slnote">${esc([sl.note, sl.extra].filter(Boolean).join(' · '))}</p>` : ''}` : ''}
    ${ch.length ? `<div class="apprbtns apprchoices${dlg ? ' dlgopts' : ''}">${ch.map(btn).join('')}</div>` : ''}
    ${rawOpen ? `<pre class="apprraw">${v.raw ? esc(v.raw) : '화면을 불러오는 중…'}</pre>` : ''}
    ${typeable ? `<form class="apprtype" ${attrs}><input data-atype autocomplete="off" spellcheck="false" placeholder="검색어 — 메뉴에 바로 입력돼요 (Enter 는 보내지 않음)" aria-label="메뉴 검색어"><button type="submit" class="btn ghost small">입력</button><button type="button" class="btn ghost small" data-akey="backspace" title="한 글자 지우기">⌫</button></form>` : ''}
    ${sess && ch.length ? `<p class="apprtip">번호를 누르면 그 항목이 이 세션에만 적용되고 메뉴가 닫혀요(s). 새 세션 기본값으로 저장하려면 ↑/↓ 로 옮긴 뒤 「Enter」.</p>`
      : sess && sl ? `<p class="apprtip">단계를 누르면 이 세션에만 적용되고 메뉴가 닫혀요(s). 새 세션 기본값으로 저장하려면 ←/→ 로 옮긴 뒤 「Enter」.</p>`
      : rich && ch.length ? `<p class="apprtip">번호를 누르면 커서만 옮겨요 — 「s 이 세션에만 적용」 또는 「Enter」(새 세션 기본값도 바뀜)로 정해요.</p>` : ''}
    <div class="apprfoot"><div class="apprbtns keysrow">${others.map((h) => `<button type="button" class="btn ghost small${h.key === 'enter' || h.key === 's' ? ' keymain' : ''}" data-akey="${h.key}" ${attrs}>${esc(h.label)}</button>`).join('')}</div>
      <button type="button" class="btn apprcancel" data-akey="esc" title="Esc" ${attrs}>${cancelWord}<small>Esc</small></button></div>
    ${rawOpen ? '' : `<details class="apprmore"><summary>터미널 원문 보기</summary><pre class="apprraw">${esc(v.raw)}</pre></details>`}</div>`;
}
// a numbered picker is on screen: its footer says how to leave it, and option lines are there
// a picker is open: its footer says how to leave it, or numbered options sit at the very bottom with no input prompt after them
// (confirm dialogs like "Switch model?" have no footer; a numbered list in a reply is always followed by the ❯/› prompt)
// Claude's full-screen settings panel (/usage, /status, /config: "Settings  Status  Config  Usage  Stats" tabs) is taller than the
// screen, so its footer is cut off and it has no numbered options: open while no input prompt follows the tab row
export const PANEL_RE = /^\s*Settings\s+Status\s+Config\s+Usage\b/;
export const panelOpen = (L) => { const i = L.findLastIndex((l) => PANEL_RE.test(l)); return i >= 0 && !L.slice(i + 1).some((l) => /^\s*[❯›]\s/.test(l)); };
// agy's busy footer: an "esc to cancel" line at the bottom right under the input box's rule (same rule as lib/screen.js agyBusyAt)
export const agyBusyAt = (L) => { const i = L.findLastIndex((l) => /^\s*esc to cancel\b/i.test(l)); return i >= 1 && i >= L.length - 3 && /^[\s─━—-]{8,}$/.test(L[i - 1]) ? i : -1; };
export const menuOpen = (lines) => {
  const L = lines || [];
  // Antigravity (agy) shows "esc to cancel" under its input box the whole time it works: that footer alone is not a menu
  // (the mode, when it has one, follows on the line or wraps under it; the default mode has none — so the rule above it decides)
  const ai = agyBusyAt(L);
  // Antigravity and Codex menus write the key without "to": "Keyboard: … enter Select  esc Go Back", "esc close"
  if (/\besc (to )?(cancel|go back|exit|close|clear|back)\b/i.test((ai >= 0 ? L.slice(-8, ai) : L.slice(-8)).join('\n'))) return true;
  if (panelOpen(L)) return true;
  const o = L.findLastIndex((l) => /^\s*[›>❯▶●○◉*↑↓]?\s*\d{1,2}[.)]\s+\S/.test(l));
  return o >= 0 && o >= L.length - 8 && !L.slice(o + 1).some((l) => /^\s*[❯›]\s*(?!\d)/.test(l) || /^\s*─{8,}/.test(l));
};
// the menu's own footer ("←/→ to adjust · Enter to confirm · s for this session only · Esc to cancel") -> buttons
export const HINT_KO = { cancel: '취소', confirm: '확인', adjust: '조절', 'set as default': '확정 + 새 세션 기본값으로 저장', 'use this session only': '이 세션에만 적용',
  'this session only': '이 세션에만 적용', select: '선택', continue: '계속', toggle: '켜기/끄기', switch: '탭 바꾸기', preview: '미리보기', 'go back': '뒤로', back: '뒤로',
  default: '확정 + 새 세션 기본값으로 저장', session: '이 세션에만 적용', 'show all projects': '모든 프로젝트 보기', 'only show current branch': '현재 브랜치만', rename: '이름 바꾸기',
  save: '저장 (새 세션 기본값도)', close: '닫기', 'only show current repo': '현재 저장소만', search: '검색', filter: '검색', tabs: '탭으로', 'clear': '지우기', clear: '지우기', amend: '고쳐 쓰기' };
export const HINT_KEYS = { enter: ['enter'], 'enter/↓': ['enter'], esc: ['esc'], tab: ['tab'], space: ['space'], s: ['s'], '←/→': ['left', 'right'], '↑/↓': ['up', 'down'], '↑': ['up'], '↓': ['down'] };
export const KEY_GLYPH = { enter: 'Enter', esc: 'Esc', tab: 'Tab', space: 'Space', s: 's', left: '←', right: '→', up: '↑', down: '↓' };
export function parseHints(lines) {
  const out = []; const seen = new Set();
  // footer lines only: they join hints with '·' or say "x to y" (a list item like "↓ Ok" is not a hint);
  // Antigravity writes one "Keyboard: ↑/↓ Navigate  ←/→ Effort  enter Select  esc Go Back" line, keys apart by two spaces
  const segs = (lines || []).slice(-6).flatMap((x) => /^\s*Keyboard:/.test(x) ? x.replace(/^\s*Keyboard:\s*/, '').split(/\s{2,}/)
    : x.includes('·') || /\s(to|for)\s/i.test(x) ? x.split('·') : []);
  for (const seg of segs) {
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
  if (/^[1-9]$/.test(k) && P.q('approval').querySelector('[data-amove]')) { (P.q('approval').querySelector('[data-asess]') ? pickForSession : moveCursor)(P.empId, Number(k)); return; }
  walking.then(() => post('/api/key', { employeeId: P.empId, key: k })).then(() => setTimeout(fetchScreen, 60)).catch((err) => showErr(`키를 보내지 못했어요: ${err.message}`));
}
export async function stepKeys(id, d, plus, minus) {
  const P = S.panel; if (!P || P.empId !== id || S.demo || !d) return;
  P.busy = true; syncDisabled();
  try { for (let i = 0; i < Math.abs(d); i++) await post('/api/key', { employeeId: id, key: d > 0 ? plus : minus }); }
  catch (err) { showErr(`키를 보내지 못했어요: ${err.message}`); }
  P.busy = false; syncDisabled(); setTimeout(fetchScreen, 60);
}
// One walk at a time, each counted from a screen read just then: a second click while the first walk ran used the screen from before
// it and overshot (measured: 1 then 4 sent ↑×5 and the cursor wrapped past the top to "More models"). It reads again where the
// cursor landed and walks the rest (up to 3 times), else says so. Clicks during a walk queue up (the buttons stay live); a confirming
// key (Enter, a digit, Esc …) waits for the walks before it so it lands on the option the person picked.
let walking = Promise.resolve();
export function moveCursor(id, n) { walking = walking.then(() => walkTo(id, n)); return walking; }
// Menus with "s to use this session only" (Claude /model · /effort): a number (or a level) = this option for this session only. The
// cursor walk ends on a fresh screen read that shows it there, and only then (the menu still offering s) goes the s: a second quick
// click finds the menu closed and sends nothing (an s or an arrow would land in the input line). Saving as the default stays Enter.
// The next queued walk waits until a read shows the menu gone (up to 2s): reading it the moment after s, it still saw the menu, walked ↑
// and the arrows landed in the input line once the menu closed (measured: the input recalled "/model" from history).
const sessionKey = async (id, L) => {
  if (!L || !parseHints(L).some((h) => h.key === 's')) return;
  await post('/api/key', { employeeId: id, key: 's' });
  for (let t = Date.now(); Date.now() - t < 2000;) { await new Promise((r) => setTimeout(r, 150)); if (!parseHints(await screenNow(id)).some((h) => h.key === 's')) break; }
  if (S.panel?.empId === id) setTimeout(fetchScreen, 80);
};
export function pickForSession(id, n) { walking = walking.then(async () => { try { await sessionKey(id, await walkTo(id, n, true)); } catch (err) { showErr(`키를 보내지 못했어요: ${err.message}`); } }); return walking; }
export function pickLevel(id, i) { walking = walking.then(async () => { try { await sessionKey(id, await slideTo(id, i, true)); } catch (err) { showErr(`키를 보내지 못했어요: ${err.message}`); } }); return walking; }
const screenNow = async (id) => { const r = await fetch(api('/api/screen', { id })); const b = await r.json(); if (!r.ok || b.ok === false) throw new Error(b.error || `화면 ${r.status}`); return b.lines || []; };
// -> the screen lines read with the cursor on n, else null. sess: only in a menu that still offers s (a quick second click must not walk
// the cursor of what came next, e.g. Claude's "Switch model?" question)
const sessGone = (L) => { if (parseHints(L).some((h) => h.key === 's')) return false; toast('메뉴가 이미 닫혔어요'); return true; };
async function walkTo(id, n, sess = false) {
  const P = S.panel; if (!P || P.empId !== id || S.demo) return null;
  let at = null;
  try {
    for (let round = 0; ; round++) {
      const L = await screenNow(id); if (sess && !round && sessGone(L)) break;
      const cur = parseChoices(L).find((c) => c.selected);
      if (!cur) { toast('지금 선택된 항목을 찾지 못했어요. ↑/↓ 를 쓰세요'); break; }
      const d = n - Number(cur.n); if (!d) { at = L; break; }
      if (round === 3) { toast(`커서를 ${n}번에 두지 못했어요 — 화면을 보고 ↑/↓ 를 쓰세요`); break; }
      for (let i = 0; i < Math.abs(d); i++) await post('/api/key', { employeeId: id, key: d > 0 ? 'down' : 'up' });
      await new Promise((r) => setTimeout(r, 120));
    }
  } catch (err) { showErr(`키를 보내지 못했어요: ${err.message}`); }
  if (S.panel === P) setTimeout(fetchScreen, 60);
  return at;
}
// the same for a level slider (/effort): ←/→ from the level a fresh read shows to level i -> the lines read with it there, else null
async function slideTo(id, i, sess = false) {
  const P = S.panel; if (!P || P.empId !== id || S.demo) return null;
  for (let round = 0; round < 4; round++) {
    const L = await screenNow(id); if (sess && !round && sessGone(L)) return null;
    const sl = parseSlider(L);
    if (!sl) { toast('단계 막대를 찾지 못했어요. ←/→ 를 쓰세요'); return null; }
    const d = i - sl.cur; if (!d) return L;
    for (let k = 0; k < Math.abs(d); k++) await post('/api/key', { employeeId: id, key: d > 0 ? 'right' : 'left' });
    await new Promise((r) => setTimeout(r, 120));
  }
  toast('단계를 옮기지 못했어요 — 화면을 보고 ←/→ 를 쓰세요'); return null;
}
export async function answerKey(id, key) {
  if (S.demo) return;
  await walking;
  const P = S.panel; if (P && P.empId === id) { P.busy = true; syncDisabled(); showErr(''); }
  try { await post('/api/key', { employeeId: id, key }); }
  catch (err) { if (S.panel && S.panel.empId === id) showErr(`키를 보내지 못했어요: ${err.message}`); else toast(`키를 보내지 못했어요: ${err.message}`); }
  if (P && S.panel === P) { P.busy = false; syncDisabled(); }
  setTimeout(() => { if (S.panel?.empId === id) fetchScreen(); }, 80);
}
// ---- screens of approvals shown in the 「결정」 view (a card shows that session's permission dialog); one read in flight per session
const screenBusy = new Set();
export async function refreshApprovalScreens(ids) {
  if (S.demo) return;
  await Promise.all(ids.filter((id) => !screenBusy.has(id)).map(async (id) => {
    screenBusy.add(id);
    try { const r = await fetch(api('/api/screen', { id })); const b = await r.json(); if (r.ok && b.ok !== false) S.screens.set(id, { lines: b.lines || [], at: Date.now() }); } catch { /* keep the last screen */ }
    finally { screenBusy.delete(id); }
  }));
}
