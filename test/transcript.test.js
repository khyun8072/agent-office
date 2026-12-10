// lib/transcript chat view: which lines are hidden, which are shown as another session's, and which answers fold (mid = note before a tool call).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { tempDir, writeTranscript, iso } from './helpers.js';

const home = tempDir('tr'); let tr;
before(async () => { process.env.HOME = home; process.env.AO_DATA_DIR = path.join(home, 'data'); tr = await import('../lib/transcript.js'); });
const t = (s) => iso(Date.parse('2026-12-01T10:00:00Z') + s * 1000);
const user = (s, text, extra = {}) => ({ type: 'user', timestamp: t(s), message: { role: 'user', content: text }, ...extra });
const asst = (s, text, stop = 'end_turn', extra = {}) => ({ type: 'assistant', timestamp: t(s), message: { role: 'assistant', stop_reason: stop, content: [{ type: 'text', text }] }, ...extra });

test('대화: 시스템 글 · 곁가지(sidechain) · meta 는 숨기고, 붙여넣기 태그는 벗기고, 다른 세션 글은 peer, 작업 중 보낸 글은 queued', async () => {
  const f = writeTranscript(home, 'chat', [
    user(1, '<system-reminder>숨김</system-reminder>'),
    user(2, '<pasted_content id="x">첫 지시</pasted_content>'),
    asst(3, '파일을 볼게요', 'tool_use'),
    asst(4, '서브에이전트 글', 'end_turn', { isSidechain: true }),
    asst(5, '다 했어요'),
    { type: 'attachment', timestamp: t(6), attachment: { type: 'queued_command', prompt: '하나 더' } },
    { type: 'user', isMeta: true, timestamp: t(7), message: { role: 'user', content: '<cross-session-message from-name="ner-hub" from-pid="1">허브가 보낸 말</cross-session-message>' } },
    user(8, '# AGENTS.md instructions for x'),
  ]);
  const r = await tr.readChat({ agentId: 'claude', transcriptPath: f });
  const msgs = r.messages.map((m) => [m.role, m.text, !!m.mid, !!m.queued, m.from || '']);
  assert.deepEqual(msgs, [
    ['user', '첫 지시', false, false, ''],
    ['assistant', '파일을 볼게요', true, false, ''],
    ['assistant', '다 했어요', false, false, ''],
    ['user', '하나 더', false, true, ''],
    ['peer', '허브가 보낸 말', false, false, 'ner-hub'],
  ]);
});

test('완료 보고 본문: 마지막 사용자 글 뒤의 답 글만, 그 턴 시각까지', async () => {
  const f = writeTranscript(home, 'rep', [user(1, '해 줘'), asst(2, '중간 메모', 'tool_use'), asst(3, '끝났어요'), user(20, '다음 일'), asst(21, '다음 답')]);
  const r = await tr.readReport({ agentId: 'claude', transcriptPath: f, at: Date.parse(t(3)) });
  assert.equal(r.markdown, '중간 메모\n\n끝났어요');
});

test('홈 밖 · jsonl 아닌 파일은 읽지 않음', async () => {
  const txt = path.join(home, 'a.txt'); fs.writeFileSync(txt, '{}');
  await assert.rejects(tr.readChat({ agentId: 'claude', transcriptPath: txt }), /jsonl/);
  await assert.rejects(tr.readChat({ agentId: 'claude', transcriptPath: '/etc/hosts' }), /홈 폴더 밖|jsonl/);
});

// Claude Code shell mode: a prompt starting with "!" runs in the shell and is logged as two user lines, <bash-input> and then
// <bash-stdout>…<bash-stderr> (measured 2026-12-10 — the app showed both tags raw). One user message 「! 명령」 with the output on it.
test('셸 모드(!): bash-input 은 「! 명령」 사용자 글(shell), 뒤따르는 bash-stdout/stderr 는 그 글의 출력, 다음 글과 섞이지 않음', async () => {
  const f = writeTranscript(home, 'bang', [
    user(1, '<bash-input>echo 시험 글</bash-input>'),
    user(2, '<bash-stdout>시험 글\n</bash-stdout><bash-stderr></bash-stderr>'),
    user(3, '<bash-input>ls 없는폴더</bash-input>'),
    user(4, '<bash-stdout></bash-stdout><bash-stderr>ls: 없는폴더: No such file or directory\n</bash-stderr>'),
    user(5, '보통 글'), asst(6, '답'),
  ]);
  const r = await tr.readChat({ agentId: 'claude', transcriptPath: f });
  assert.deepEqual(r.messages.map((m) => [m.role, m.text, m.shell || null]), [
    ['user', '!echo 시험 글', { cmd: 'echo 시험 글', stdout: '시험 글', stderr: '' }],
    ['user', '!ls 없는폴더', { cmd: 'ls 없는폴더', stdout: '', stderr: 'ls: 없는폴더: No such file or directory' }],
    ['user', '보통 글', null], ['assistant', '답', null],
  ]);
});

// Codex runs "!cmd" in the shell too and logs one user message <user_shell_command><command>…</command><result>Exit code: N …
// Output: …</result> (measured 2026-12-10). Same 「! 명령」 message; a non-zero exit code shows the output as 오류.
test('Codex 셸 명령(!): user_shell_command 는 「! 명령」 사용자 글, 종료 코드 0 은 출력, 아니면 오류', async () => {
  const cx = (s, role, text) => ({ timestamp: t(s), type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });
  const sh = (cmd, code, out) => `<user_shell_command>\n<command>\n${cmd}\n</command>\n<result>\nExit code: ${code}\nDuration: 0.0801 seconds\nOutput:\n${out}\n\n</result>\n</user_shell_command>`;
  const f = writeTranscript(home, 'cxbang', [cx(1, 'user', sh('echo 시험 글', 0, '시험 글')), cx(2, 'user', sh('ls 없는폴더', 1, 'ls: 없는폴더: No such file or directory')), cx(3, 'user', '보통 글')]);
  const r = await tr.readChat({ agentId: 'codex', transcriptPath: f });
  assert.deepEqual(r.messages.map((m) => [m.role, m.text, m.shell || null]), [
    ['user', '!echo 시험 글', { cmd: 'echo 시험 글', stdout: '시험 글', stderr: '' }],
    ['user', '!ls 없는폴더', { cmd: 'ls 없는폴더', stdout: '', stderr: 'ls: 없는폴더: No such file or directory' }],
    ['user', '보통 글', null],
  ]);
});
