// lib/screen approvalVerdict: is a PermissionRequest still waiting for a person? Screens are a real Claude permission dialog
// (manual mode, measured 2026-12-08) and a request refused with nobody asked in a bypass session (still working).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { approvalVerdict } from '../lib/screen.js';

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
