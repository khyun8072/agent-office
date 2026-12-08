// lib/decisions: reading the cards file, a broken file, sent records vs the card's own update, the one-line answer, the review-file check.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir, sleep } from './helpers.js';

const home = tempDir('dec'); const W = path.join(home, 'w'); fs.mkdirSync(W);
const CARDS = path.join(W, 'cards.json'); const SENT = path.join(W, 'sent.json'); const SEEN = path.join(W, 'seen.json');
const T0 = Date.parse('2026-12-01T10:00:00Z');
const card = (id, extra = {}) => ({ id, category: '배포', ask: `${id} 할까요?`, problem: 'p', options: [{ key: 'ⓐ', text: 'a', effect: 'x' }, { key: 'ⓑ', text: 'b', effect: 'y' }], status: '답 필요', updated: new Date(T0).toISOString(), ...extra });
let dec;
before(async () => {
  process.env.HOME = home; process.env.DECISIONS_FILE = CARDS; process.env.DECISIONS_SENT = SENT; process.env.DECISIONS_SEEN = SEEN; process.env.AO_DATA_DIR = path.join(W, 'data');
  fs.writeFileSync(CARDS, JSON.stringify({ reply_terminal: 'term-top', items: [card('A1'), card('A2', { reply_terminal: 'term-own' }), card('A3', { status: '끝' }), card('bad id!')] }));
  // A1: answered here after the card's last update -> 전달됨 · A2: the card was updated after the answer -> json wins
  fs.writeFileSync(SENT, JSON.stringify({ A1: { text: '사용자 답', at: T0 + 60e3 }, A2: { text: '옛 답', at: T0 - 60e3 } }));
  dec = await import('../lib/decisions.js');
  await dec.refresh(); await sleep(100); // sent/seen are read once in the background
});

test('카드 파일 읽기: 열린 수 · 잘못된 id 거름 · 답 받을 터미널(카드 것, 없으면 맨 위)', () => {
  const v = dec.decisionsView();
  assert.deepEqual(v.items.map((i) => i.id), ['A1', 'A2', 'A3']);
  assert.equal(v.count, 1); // A1 is 전달됨 (sent here), A3 끝 -> only A2 open
  assert.equal(dec.findCard('A1').replyTerminal, 'term-top');
  assert.equal(dec.findCard('A2').replyTerminal, 'term-own');
});

test('보낸 답과 카드 갱신이 겹칠 때: 보낸 뒤 카드가 안 바뀌었으면 전달됨, 바뀌었으면 카드 그대로', () => {
  const v = dec.decisionsView(); const a1 = v.items.find((i) => i.id === 'A1'); const a2 = v.items.find((i) => i.id === 'A2');
  assert.equal(a1.status, '전달됨'); assert.equal(a1.localSent, true); assert.equal(a1.thread.at(-1).text, '사용자 답');
  assert.equal(a2.status, '답 필요'); assert.equal(a2.localSent, undefined);
});

test('답 한 줄: 줄바꿈은 「 / 」, 빈 답은 null', () => {
  assert.deepEqual(dec.answerLine({ category: '배포', id: 'A1' }, '  ⓐ\n  이유 하나\r\n이유 둘 '), { answer: 'ⓐ / 이유 하나 / 이유 둘', line: '[배포 A1] ⓐ / 이유 하나 / 이유 둘' });
  assert.equal(dec.answerLine({ category: '배포', id: 'A1' }, ' \n '), null);
});

test('검수 파일 열기: 아는 폴더 안 .html/.md 만, HOME 바로 아래 폴더는 뿌리로 안 침', async () => {
  const dept = path.join(home, 'proj', 'one'); fs.mkdirSync(dept, { recursive: true });
  const shared = path.join(home, 'Desktop/connect_wave/.agent_workspace'); fs.mkdirSync(shared, { recursive: true });
  for (const f of [path.join(dept, 'r.html'), path.join(dept, 'r.txt'), path.join(shared, 's.md'), path.join(home, 'top', 'x.html')]) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'); }
  assert.deepEqual(await dec.reviewPath({ review: path.join(dept, 'r.html') }, [dept]), { path: path.join(dept, 'r.html'), how: 'ego' });
  assert.deepEqual(await dec.reviewPath({ review: path.join(shared, 's.md') }, []), { path: path.join(shared, 's.md'), how: 'default' });
  assert.ok((await dec.reviewPath({ review: path.join(dept, 'r.txt') }, [dept])).error, '.txt 는 열지 않음');
  assert.ok((await dec.reviewPath({ review: path.join(home, 'top', 'x.html') }, [path.join(home, 'top')])).error, 'HOME 바로 아래 폴더는 뿌리가 아님');
  assert.ok((await dec.reviewPath({ review: path.join(dept, '..', 'one', '..', '..', 'top', 'x.html') }, [dept])).error, '부서 폴더 밖');
  assert.ok((await dec.reviewPath({ review: 'proj/one/r.html' }, [dept])).error, '상대 경로');
});

test('깨진 카드 파일은 0장(옛 카드를 남기지 않음)', async () => {
  fs.writeFileSync(CARDS, '{"items": [ 깨짐'); await dec.refresh(); await dec.refresh();
  assert.deepEqual(dec.decisionsView(), { count: 0, items: [] });
  fs.writeFileSync(CARDS, JSON.stringify({ items: 'not a list' })); await dec.refresh(); await dec.refresh();
  assert.equal(dec.decisionsView().count, 0);
});
