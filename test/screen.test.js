// lib/screen approvalVerdict: is a PermissionRequest still waiting for a person? Screens are a real Claude permission dialog
// (manual mode, measured 2026-12-08) and a request refused with nobody asked in a bypass session (still working).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { approvalVerdict, analyzeScreen } from '../lib/screen.js';

const fx = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const R = '─'.repeat(60);

test('진짜 결재 창(번호 선택지 + Esc to cancel)은 approval', () => {
  assert.equal(approvalVerdict(fx('screen-real-dialog.txt')), 'approval');
  assert.equal(approvalVerdict(fx('screen-real-dialog.txt') + '\n'.repeat(20)), 'approval'); // blank rows under the dialog
});

test('선택지 없이 「esc to interrupt」만 있으면 working (허락을 이미 했거나 사람 없이 거절되고 계속 일하는 중)', () => {
  assert.equal(approvalVerdict(fx('screen-false-approval.txt')), 'working');
  assert.equal(approvalVerdict(fx('screen-false-approval.txt') + '\n'.repeat(20)), 'working');
});

test('번호 선택지만 있고 꼬리말이 없어도 approval, 답 속 번호 목록 뒤에 입력줄이 있으면 선택지가 아님', () => {
  assert.equal(approvalVerdict(['Switch model?', ' ❯ 1. Yes', '   2. No'].join('\n')), 'approval');
  const reply = ['⏺ 할 일:', '  1. 고치기', '  2. 시험', '', R, '❯ ', R, '  esc to interrupt'].join('\n');
  assert.equal(approvalVerdict(reply), 'working');
});

test('바쁜 표시도 선택지도 없으면 모름(null) — 이벤트대로 결재 대기로 둠', () => {
  assert.equal(approvalVerdict(['⏺ 끝', '', R, '❯ ', R, '  ⏵⏵ bypass permissions on'].join('\n')), null);
  assert.equal(approvalVerdict(''), null);
  // "esc to interrupt" far up in the conversation does not count, only the bottom rows
  assert.equal(approvalVerdict(['esc to interrupt 이라는 글', ...Array(12).fill('…'), R, '❯ ', R].join('\n')), null);
});

// Antigravity (agy) keeps "esc to cancel" under its input box the whole time it works, and puts the mode on the same line only in
// some modes ("auto · Gemini 4 Neon · high"; the default request-review mode has no mode name). Measured 2026-12-10 on a throwaway agy.
test('Antigravity 가 일하는 화면(입력칸 아래 esc to cancel · 스피너)은 모드와 상관없이 working', () => {
  assert.equal(approvalVerdict(fx('screen-agy-working-auto.txt')), 'working');
  assert.equal(approvalVerdict(fx('screen-agy-working-default.txt')), 'working');
  // a narrow terminal wraps the mode line under "esc to cancel"
  const narrow = fx('screen-agy-working-auto.txt').replace(/(esc to cancel)\s+(.*)$/m, '$1\n$2');
  assert.equal(approvalVerdict(narrow), 'working');
});

test('Antigravity 결재 창(번호 선택지 + ↑/↓ Navigate + esc to cancel)은 approval', () => {
  assert.equal(approvalVerdict(fx('screen-agy-dialog.txt')), 'approval');
});

// a working agy's screen is read each tick too (it never sends PermissionRequest): its idle screen and its own menus are not 결재
test('Antigravity 쉬는 화면 · 메뉴는 결재가 아님(null)', () => {
  for (const n of ['screen-agy-idle.txt', 'screen-agy-menu-model.txt', 'screen-agy-menu-effort.txt', 'screen-agy-panel-usage.txt']) assert.equal(approvalVerdict(fx(n)), null, n);
});

// Antigravity leaves an unknown command on its input line ("> Unknown command: /x"); the next paste was glued to it ("/x/help").
// The server reads the input line before sending (as for Claude) and clears it; the mode hint is a placeholder, not text.
test('Antigravity 입력줄: 모드 안내는 빈 줄, 남은 명령은 남은 글', () => {
  const box = (line) => ['> 시험', '  대기', R, line, R, '? for shortcuts            accept-edits · Gemini 4 Neon · high'].join('\n');
  assert.equal(analyzeScreen(box('> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)'), 'agy').promptEmpty, true);
  assert.equal(analyzeScreen(box('>'), 'agy').promptEmpty, true);
  const s = analyzeScreen(box('> Unknown command: /zz-left'), 'agy');
  assert.equal(s.promptEmpty, false); assert.equal(s.rest, '/zz-left');
  assert.equal(analyzeScreen(box('> 쓰다 만 글'), 'agy').rest, '쓰다 만 글');
});
