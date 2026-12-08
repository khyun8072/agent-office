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
