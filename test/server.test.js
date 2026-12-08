// server.js over HTTP with a fake HOME: a decision answer whose reply terminal is not a live session is not sent,
// and the answer is not recorded as sent.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { tempDir, makeHostDb, sleep } from './helpers.js';

const home = tempDir('srv'); const W = path.join(home, 'w'); fs.mkdirSync(W);
const PORT = 4700 + Math.floor(Math.random() * 50); const base = `http://127.0.0.1:${PORT}`;
const live = '00000001-0000-4000-8000-000000000000';
let proc;
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
before(async () => {
  makeHostDb(home, [{ id: live, lastAt: Date.now() - 5e3, lastType: 'Stop' }]);
  const card = (id, term) => ({ id, category: '배포', ask: '할까요?', problem: 'p', status: '답 필요', updated: new Date().toISOString(), reply_terminal: term, options: [{ key: 'ⓐ', text: 'a', effect: 'x' }, { key: 'ⓑ', text: 'b', effect: 'y' }] });
  fs.writeFileSync(path.join(W, 'cards.json'), JSON.stringify({ items: [card('G1', '99999999-0000-4000-8000-000000000000')] }));
  proc = spawn(process.execPath, ['server.js'], { cwd: path.dirname(import.meta.dirname), stdio: 'ignore',
    env: { ...process.env, HOME: home, PORT: String(PORT), AO_DATA_DIR: path.join(W, 'data'), DECISIONS_FILE: path.join(W, 'cards.json'), DECISIONS_SENT: path.join(W, 'sent.json'), DECISIONS_SEEN: path.join(W, 'seen.json') } });
  for (let i = 0; i < 50; i++) { try { const s = await (await fetch(`${base}/api/state`)).json(); if (s.decisions?.count === 1 && s.employees.length === 1) return; } catch { /* not up yet */ } await sleep(100); }
  throw new Error('test server did not come up');
});
after(() => proc?.kill());

test('결정 답: 답 받을 터미널이 지금 세션에 없으면 보내지 않고, 보낸 기록도 남기지 않음', async () => {
  const r = await post('/api/decisions/send', { id: 'G1', text: 'ⓐ\n이유' });
  assert.equal(r.ok, false); assert.match(r.error, /세션을 찾지 못해 보내지 않았어요/);
  assert.equal(fs.existsSync(path.join(W, 'sent.json')), false);
  const s = await (await fetch(`${base}/api/state`)).json();
  assert.equal(s.decisions.items[0].status, '답 필요');
});

test('결정 답: 빈 답 · 없는 카드는 거절', async () => {
  assert.equal((await post('/api/decisions/send', { id: 'G1', text: ' \n ' })).error, '보낼 답이 비어 있어요');
  assert.equal((await post('/api/decisions/send', { id: 'NOPE', text: 'a' })).ok, false);
});
