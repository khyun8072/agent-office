// server.js over HTTP with a fake HOME: a decision answer whose reply terminal is not a live session is not sent,
// and the answer is not recorded as sent; 보류 · 다시 꺼내기 · 닫기 · 다시 열기 change the card file even when that session is gone.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { tempDir, makeHostDb, sleep, writeTranscript, iso } from './helpers.js';

const home = tempDir('srv'); const W = path.join(home, 'w'); fs.mkdirSync(W);
const PORT = 4700 + Math.floor(Math.random() * 50); const base = `http://127.0.0.1:${PORT}`;
const live = '00000001-0000-4000-8000-000000000000';
let proc;
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
before(async () => {
  const T0 = Date.now() - 5e3;
  const tr = writeTranscript(home, 'live', [{ type: 'user', timestamp: iso(T0 - 9e3), message: { role: 'user', content: '버튼 색을 바꿔 줘' } },
    { type: 'assistant', timestamp: iso(T0 - 1e3), message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: '바꿨습니다.\n\n달라진 것: 버튼이 파랑\n확인하는 법: 오피스를 연다' }] } }]);
  makeHostDb(home, [{ id: live, lastAt: T0, lastType: 'Stop', transcript: tr }]);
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

test('완료 보고: 정해진 꼴이 있으면 두 줄(lines)을 함께 돌려줌', async () => {
  const s = await (await fetch(`${base}/api/state`)).json();
  const r = await (await fetch(`${base}/api/report?id=${encodeURIComponent(s.reports[0].id)}`)).json();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.lines, { changed: '버튼이 파랑', how: '오피스를 연다' });
});

test('끝나면 멈춤: 쉬는 세션에 켜면 바로 멈춤 → 지시 · 키 · 결정 답 · 보류 알림을 보내지 않음, 끄면 풀림', async () => {
  const on = await post('/api/stop-after', { employeeId: live, on: true });
  assert.deepEqual(on, { ok: true, stopAfter: 'stopped' });
  const st = await (await fetch(`${base}/api/state`)).json();
  assert.equal(st.employees[0].stopAfter, 'stopped');
  const s = await post('/api/send', { employeeId: live, text: '다음 일' });
  assert.equal(s.ok, false); assert.match(s.error, /멈춤/);
  const k = await post('/api/key', { employeeId: live, key: 'enter' });
  assert.equal(k.ok, false); assert.match(k.error, /멈춤/);
  const cards = JSON.parse(fs.readFileSync(path.join(W, 'cards.json'), 'utf8'));
  cards.items.push({ ...cards.items[0], id: 'G5', status: '답 필요', reply_terminal: live, thread: [] }); fs.writeFileSync(path.join(W, 'cards.json'), JSON.stringify(cards));
  await sleep(1500);
  const d = await post('/api/decisions/send', { id: 'G5', text: 'ⓐ' });
  assert.equal(d.ok, false); assert.match(d.error, /멈춤/);
  const h = await post('/api/decisions/move', { id: 'G5', action: 'hold' });
  assert.equal(h.ok, true); assert.equal(h.notified, false);
  assert.equal((await post('/api/stop-after?demo=1', { employeeId: live, on: false })).ok, false, '체험 모드');
  const off = await post('/api/stop-after', { employeeId: live, on: false });
  assert.deepEqual(off, { ok: true, stopAfter: null });
  const s2 = await post('/api/send', { employeeId: live, text: '다음 일' });
  assert.doesNotMatch(String(s2.error || ''), /멈춤/);
});
