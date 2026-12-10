// public/js/approval.js parsers on real Claude permission dialogs (measured 2026-12-08): what the request is about in one line,
// the file of a Create dialog, the command without its "│" gutter, the options, and footer chords that one button cannot send.
// The browser module imports DOM helpers; the parsers do not use them, so the imports are dropped and the rest is loaded as is.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

let A;
before(async () => {
  const src = fs.readFileSync(new URL('../public/js/approval.js', import.meta.url), 'utf8').replace(/^import .*$/mg, '');
  A = await import('data:text/javascript,' + encodeURIComponent('const esc = (s) => String(s);\n' + src));
});
const lines = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8').split('\n').map((l) => l.replace(/\s+$/, ''));

test('명령 실행 창: 한 줄 요약은 실행할 명령, Claude 설명은 따로, 선택지 4개', () => {
  const L = lines('screen-real-dialog.txt'); const d = A.parseDialog(L);
  assert.equal(d.kind, '명령 실행'); assert.equal(d.target, 'echo hi > ao-approval-test.txt');
  assert.deepEqual(d.desc, ['Write "hi" to ao-approval-test.txt in the working directory']); assert.equal(d.questionKo, '진행할까요?');
  assert.deepEqual(A.parseChoices(L).map((c) => c.n), ['1', '2', '3', '4']);
  assert.equal(A.optionKo(A.parseChoices(L)[3].label), '거절');
});

test('긴 명령: 「│」 테두리를 벗긴 명령이 요약과 본문에', () => {
  const d = A.parseDialog(lines('screen-dialog-bash-long.txt'));
  assert.match(d.target, /^python3 -c "print\(sum/); assert.match(d.body, /^python3 /);
  assert.equal(A.optionKo(A.parseChoices(lines('screen-dialog-bash-long.txt'))[1].label), '허락 + 앞으로 묻지 않기: python3 *'); // "don’t" (curly)
});

test('새 파일 창: 슬래시 없는 파일 이름도 파일로(설명으로 보내지 않음)', () => {
  const d = A.parseDialog(lines('screen-dialog-create.txt'));
  assert.equal(d.kind, '새 파일 만들기'); assert.deepEqual(d.files, ['notes.md']); assert.equal(d.target, 'notes.md'); assert.deepEqual(d.desc, []);
  assert.equal(d.questionKo, 'notes.md 파일을 만들까요?');
});

test('파일 읽기 창(여러 건 중 하나): 제목의 「1 of 4」는 차례로, 「Read(경로)」 는 경로 한 줄로, 이 세션 허용 안 번역', () => {
  const L = lines('screen-dialog-read-step.txt'); const d = A.parseDialog(L);
  assert.equal(d.kind, '파일 읽기'); assert.equal(d.step, '4개 중 1번째'); assert.equal(d.target, '/tmp/ao/data/uploads/20261208-164546-image.png'); assert.equal(d.body, '');
  assert.equal(A.optionKo(A.parseChoices(L)[1].label), '허락 + 이 세션 동안 묻지 않기: /tmp/ao/data/uploads 읽기');
});

test('꼬리말: 「ctrl+x r」 같은 두 키 조합은 버튼으로 만들지 않고 Esc 취소는 남김', () => {
  const keys = A.parseHints(lines('screen-real-dialog.txt')).map((h) => h.key);
  assert.ok(keys.includes('esc')); assert.ok(!keys.includes('ctrl-x'));
});

test('결재 상자 HTML: 위에 질문 한 줄 · 무엇을 허락하는지 · 가운데 선택지 · 아래 취소 · 원문은 맨 아래 접힘', () => {
  const h = A.approvalHtml('x', lines('screen-real-dialog.txt'), '');
  assert.match(h, /<p class="apprq"[^>]*>진행할까요\?/);
  assert.match(h, /<p class="dlgwhat"[^>]*><b>명령 실행<\/b> <code>echo hi > ao-approval-test.txt<\/code>/);
  const at = (x) => h.indexOf(x);
  assert.ok(at('apprq') < at('dlgwhat') && at('dlgwhat') < at('apprchoices') && at('apprchoices') < at('apprcancel') && at('apprcancel') < at('<details class="apprmore">'));
  assert.match(h, /<details class="apprmore"><summary>터미널 원문 보기/); assert.equal((h.match(/data-akey="esc"/g) || []).length, 1);
  // a menu without numbered choices: its screen text is the content, so it stays open
  assert.match(A.approvalHtml('x', raw('screen-agy-menu-model.txt'), ''), /<p class="apprq"[^>]*>모델 고르기 <small>Switch Model<\/small>[\s\S]*<pre class="apprraw">/);
  assert.ok(!h.includes('class="dlgbody"')); // a one-line command is not shown twice
  assert.match(A.approvalHtml('x', lines('screen-dialog-create.txt'), ''), /<pre class="dlgbody"> 1 시험 메모<\/pre>/); // a new file's text is
});

// Antigravity: "esc to cancel" under the input box (a rule right above it) is its busy footer, not a menu's — in every mode
const raw = (n) => lines(n).filter((l) => l.length);
test('Antigravity 가 일하는 화면은 선택창이 아님 (auto · 모드 이름 없는 기본 모드 · 좁은 화면)', () => {
  assert.equal(A.menuOpen(raw('screen-agy-working-auto.txt')), false);
  assert.equal(A.menuOpen(raw('screen-agy-working-default.txt')), false);
  const L = raw('screen-agy-working-auto.txt'); const i = L.length - 1; const m = /^(esc to cancel)\s+(.*)$/.exec(L[i]);
  assert.equal(A.menuOpen([...L.slice(0, i), m[1], m[2]]), false);
});
test('Antigravity 결재 창은 선택창, 선택지 4개와 질문', () => {
  const L = raw('screen-agy-dialog.txt');
  assert.equal(A.menuOpen(L), true);
  assert.deepEqual(A.parseChoices(L).map((c) => c.n), ['1', '2', '3', '4']);
  assert.equal(A.approvalView(L).question, 'Run this command?');
});

// menus a slash command opens in Antigravity and Codex write their keys without "to" ("esc Go Back", "esc close"), measured 2026-12-10
test('Antigravity /model · /effort · /usage 와 Codex @ 메뉴는 선택창, 꼬리말 키가 버튼으로', () => {
  for (const n of ['screen-agy-menu-model.txt', 'screen-agy-menu-effort.txt', 'screen-agy-panel-usage.txt', 'screen-codex-mention.txt']) assert.equal(A.menuOpen(raw(n)), true, n);
  const keys = (n) => A.parseHints(raw(n)).map((h) => h.key);
  assert.deepEqual(keys('screen-agy-menu-effort.txt'), ['left', 'right', 'enter', 'esc']);
  assert.deepEqual(keys('screen-agy-menu-model.txt'), ['up', 'down', 'left', 'right', 'enter', 'esc']);
  assert.ok(keys('screen-codex-mention.txt').includes('esc'));
  assert.equal(A.parseHints(raw('screen-agy-menu-model.txt')).find((h) => h.key === 'esc').label, 'Esc 뒤로');
});

// Antigravity's dialog: "Command" title above the rule, "Requesting permission for:" + the indented command, "Run this command?"
test('Antigravity 결재 창: 종류 · 명령 · 질문 · 선택지를 한국어로', () => {
  const L = raw('screen-agy-dialog.txt'); const d = A.parseDialog(L);
  assert.equal(d.kind, '명령 실행'); assert.equal(d.target, "python3 -c 'print(1+1)'"); assert.deepEqual(d.desc, []);
  assert.equal(d.questionKo, '이 명령을 실행할까요?');
  const ko = A.parseChoices(L).map((c) => A.optionKo(c.label));
  assert.equal(ko[0], '허락 — 이번 한 번만');
  assert.match(ko[1], /^허락 \+ 이 대화 동안 묻지 않기: python3 -c 'print\(1\+1\)'로 시작하는 명령/);
  assert.match(ko[2], /^허락 \+ 앞으로 늘 묻지 않기\(설정 파일에 저장\): python3/);
  assert.equal(ko[3], '거절');
});
test('선택 상자 머리: 메뉴 제목 줄을 질문 자리에', () => {
  assert.equal(A.approvalView(raw('screen-agy-menu-model.txt')).title, 'Switch Model');
});

// Claude /model · /effort (measured 2026-12-10): their footer has "s to use this session only" — a number or a level button moves
// there and then sends s (decided: one press = this session only); saving as the default stays the separate Enter button.
test('「s 이 세션에만」 메뉴: 번호 · 단계 단추에 data-asess, 안내 줄이 이 세션 · Enter 저장을 말함, Enter 단추는 따로', () => {
  const m = A.approvalHtml('x', lines('screen-claude-menu-model.txt'), '');
  assert.equal((m.match(/data-amove="\d" data-asess/g) || []).length, 5);
  assert.match(m, /class="apprtip">번호를 누르면 그 항목이 이 세션에만 적용되고/); assert.match(m, /data-akey="enter"/);
  const e = A.approvalHtml('x', lines('screen-claude-menu-effort.txt'), '');
  assert.deepEqual([...e.matchAll(/data-alevel="(\d)" data-asess/g)].map((x) => x[1]), ['0', '1', '2', '3', '4']);
  assert.match(e, /class="apprtip">단계를 누르면 이 세션에만 적용되고/); assert.match(e, /data-akey="enter"/);
  // a menu without s (Antigravity /model: ←/→ effort) keeps moving the cursor only
  const g = A.approvalHtml('x', lines('screen-agy-menu-model.txt'), '');
  assert.doesNotMatch(g, /data-asess/);
});
