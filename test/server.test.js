// server.js over HTTP with a fake HOME: a decision answer whose reply terminal is not a live session is not sent,
// and the answer is not recorded as sent; 보류 · 다시 꺼내기 · 닫기 · 다시 열기 change the card file even when that session is gone.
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
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'a@co.kr' } }));
  fs.mkdirSync(path.join(home, '.claude-b')); fs.writeFileSync(path.join(home, '.claude-b', '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'b@x.io' } }));
  fs.mkdirSync(path.join(home, '.claude-nologin'));
  const card = (id, term) => ({ id, category: '배포', ask: '할까요?', problem: 'p', status: '답 필요', updated: new Date().toISOString(), reply_terminal: term, options: [{ key: 'ⓐ', text: 'a', effect: 'x' }, { key: 'ⓑ', text: 'b', effect: 'y' }] });
  fs.writeFileSync(path.join(W, 'cards.json'), JSON.stringify({ items: [card('G1', '99999999-0000-4000-8000-000000000000'), { ...card('G2'), reply_terminal: undefined, status: '끝' }] }));
  proc = spawn(process.execPath, ['server.js'], { cwd: path.dirname(import.meta.dirname), stdio: 'ignore',
    env: { ...process.env, HOME: home, PORT: String(PORT), AO_DATA_DIR: path.join(W, 'data'), DECISIONS_FILE: path.join(W, 'cards.json'), DECISIONS_SENT: path.join(W, 'sent.json'), DECISIONS_SEEN: path.join(W, 'seen.json') } });
  for (let i = 0; i < 50; i++) { try { const s = await (await fetch(`${base}/api/state`)).json(); if (s.decisions?.count === 1 && s.employees.length === 1) return; } catch { /* not up yet */ } await sleep(100); }
  throw new Error('test server did not come up');
});
after(() => proc?.kill());

test('결정 답: 답 받을 터미널이 지금 세션에 없으면 보내지 않고, 보낸 기록도 남기지 않음', async () => {
  const r = await post('/api/decisions/send', { id: 'G1', text: 'ⓐ\n이유' });
  assert.equal(r.ok, false); assert.match(r.error, /이 카드를 올린 세션을 찾지 못해 보내지 않았어요/);
  const r2 = await post('/api/decisions/send', { id: 'G2', text: 'ⓐ\n이유' });
  assert.equal(r2.ok, false); assert.match(r2.error, /결정목록 세션을 찾지 못해 보내지 않았어요/);
  assert.equal(fs.existsSync(path.join(W, 'sent.json')), false);
  const s = await (await fetch(`${base}/api/state`)).json();
  assert.equal(s.decisions.items[0].status, '답 필요');
});

test('보류: 올린 세션이 없어도 카드는 보류되고(알림 못 함), 열린 수에서 빠졌다가 다시 꺼내면 돌아옴', async () => {
  const r = await post('/api/decisions/move', { id: 'G1', action: 'hold', reason: ' 내일\n다시 ' });
  assert.equal(r.ok, true); assert.equal(r.status, '보류'); assert.equal(r.notified, false);
  let s = await (await fetch(`${base}/api/state`)).json();
  assert.equal(s.decisions.count, 0); assert.equal(s.decisions.items[0].status, '보류'); assert.equal(s.decisions.items[0].held.reason, '내일 / 다시');
  assert.equal((await post('/api/decisions/move', { id: 'G1', action: 'hold' })).ok, false, '이미 보류');
  assert.equal((await post('/api/decisions/move', { id: 'G1', action: 'nope' })).ok, false);
  assert.equal((await post('/api/decisions/move', { id: 'NOPE', action: 'hold' })).ok, false);
  assert.equal((await post('/api/decisions/move?demo=1', { id: 'G1', action: 'unhold' })).ok, false, '체험 모드');
  const u = await post('/api/decisions/move', { id: 'G1', action: 'unhold' });
  assert.equal(u.ok, true); assert.equal(u.notified, null);
  s = await (await fetch(`${base}/api/state`)).json();
  assert.equal(s.decisions.count, 1); assert.equal(s.decisions.items[0].status, '답 필요');
  assert.deepEqual(s.decisions.items[0].thread.map((t) => t.text), ['보류 — 내일 / 다시', '다시 꺼냄']);
});

test('닫기: 「끝」이 되어 열린 수에서 빠지고 세션에는 알리지 않음(notified null), 다시 열면 돌아옴', async () => {
  const c = await post('/api/decisions/move', { id: 'G1', action: 'close' });
  assert.equal(c.ok, true); assert.equal(c.status, '끝'); assert.equal(c.notified, null);
  let s = await (await fetch(`${base}/api/state`)).json();
  assert.equal(s.decisions.count, 0); assert.equal(s.decisions.items[0].closedByUser, true); assert.equal(s.decisions.items[0].thread.at(-1).text, '사용자가 화면에서 닫음');
  const o = await post('/api/decisions/move', { id: 'G1', action: 'reopen' });
  assert.equal(o.ok, true); assert.equal(o.status, '답 필요');
  s = await (await fetch(`${base}/api/state`)).json();
  assert.equal(s.decisions.count, 1); assert.equal(s.decisions.items[0].closedByUser, false);
  assert.equal((await post('/api/decisions/move', { id: 'G1', action: 'reopen' })).ok, false, '열린 카드는 다시 열 것이 없음');
});

test('결정 답: 빈 답 · 없는 카드는 거절', async () => {
  assert.equal((await post('/api/decisions/send', { id: 'G1', text: ' \n ' })).error, '보낼 답이 비어 있어요');
  assert.equal((await post('/api/decisions/send', { id: 'NOPE', text: 'a' })).ok, false);
});

test('계정: agent-options 는 스캔한 계정을, create 는 스캔하지 않은 경로를 거절', async () => {
  const o = await (await fetch(`${base}/api/agent-options`)).json();
  assert.deepEqual(o.options.claude.accounts, [{ dir: '', label: '기본값 (a@co.kr)' }, { dir: path.join(home, '.claude-b'), label: 'b@x.io' }]);
  assert.deepEqual(o.options.codex.accounts, [{ dir: '', label: '기본값' }]);
  for (const account of [path.join(home, '.claude-nologin'), '/tmp', path.join(home, '.claude-b', '..'), 42]) {
    const r = await post('/api/create', { workspaceId: 'ws1', agent: 'claude', prompt: 'hi', account });
    assert.equal(r.ok, false); assert.equal(r.error, '고를 수 없는 계정이에요', String(account));
  }
  const r = await post('/api/create', { workspaceId: 'ws1', agent: 'agy', prompt: 'hi', account: path.join(home, '.claude-b') });
  assert.equal(r.error, '고를 수 없는 계정이에요', '다른 에이전트의 계정');
});
