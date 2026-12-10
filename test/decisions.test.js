// lib/decisions: reading the cards file, a broken file, sent records vs the card's own update, the one-line answer, the review-file check,
// the user's own moves on a card (보류 · 다시 꺼내기 · 닫기 · 다시 열기).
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

const rawCards = () => JSON.parse(fs.readFileSync(CARDS, 'utf8'));
test('보류: 열린 수에서 빠지고 사유 · 보류 전 상태 · 주고받은 말 한 줄이 파일에 남음, 다른 카드와 모르는 칸은 그대로', async () => {
  fs.writeFileSync(CARDS, JSON.stringify({ reply_terminal: 'term-top', items: [card('H1', { extra: { keep: 1 } }), card('H2', { status: '검수뷰 확인', options: [] }), card('H3', { status: '끝' }), card('bad id!')] }));
  await dec.refresh(); await dec.refresh();
  assert.equal(dec.decisionsView().count, 2);
  const r = await dec.moveCard('H1', 'hold', '내일 회의 뒤');
  assert.equal(r.error, undefined); assert.equal(r.from, '답 필요'); assert.equal(r.card.status, '보류');
  const v = dec.decisionsView(); const h1 = v.items.find((i) => i.id === 'H1');
  assert.equal(v.count, 1, '보류 카드는 열린 수에 안 든다');
  assert.equal(h1.status, '보류'); assert.equal(h1.held.reason, '내일 회의 뒤'); assert.ok(h1.held.at > T0);
  assert.equal(h1.thread.at(-1).who, '사용자'); assert.equal(h1.thread.at(-1).text, '보류 — 내일 회의 뒤');
  const j = rawCards(); const x = j.items[0];
  assert.deepEqual(j.items.map((i) => i.id), ['H1', 'H2', 'H3', 'bad id!']); assert.equal(j.reply_terminal, 'term-top');
  assert.deepEqual(x.extra, { keep: 1 }); assert.equal(x.held.from, '답 필요');
  assert.match(x.updated, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/, '도구와 같은 시각 꼴(지역 시각 · 초까지)'); assert.equal(j.updated, x.updated);
  assert.equal(dec.holdLine(r.card, '내일 회의 뒤'), '[배포 H1] 보류 — 내일 회의 뒤'); assert.equal(dec.holdLine(r.card, ''), '[배포 H1] 보류');
});

test('보류는 열린 카드만 · 다시 꺼내기는 보류 카드만 — 보류 전 상태(검수뷰 확인)로 돌아옴', async () => {
  assert.match((await dec.moveCard('H1', 'hold')).error, /「보류」 카드에는 할 수 없어요/); // already held
  assert.match((await dec.moveCard('H3', 'hold')).error, /「끝」 카드에는 할 수 없어요/);
  assert.match((await dec.moveCard('H2', 'unhold')).error, /「검수뷰 확인」 카드에는 할 수 없어요/);
  assert.ok((await dec.moveCard('NOPE', 'hold')).error); assert.ok((await dec.moveCard('H2', 'toString')).error);
  assert.equal((await dec.moveCard('H2', 'hold')).card.held.reason, ''); assert.equal(rawCards().items[1].thread.at(-1).text, '보류');
  assert.equal(dec.decisionsView().count, 0);
  assert.equal((await dec.moveCard('H2', 'unhold')).card.status, '검수뷰 확인');
  const back = await dec.moveCard('H1', 'unhold');
  assert.equal(back.card.status, '답 필요'); assert.equal(back.card.held, null); assert.equal(rawCards().items[0].held, undefined);
  assert.equal(back.card.thread.at(-1).text, '다시 꺼냄'); assert.equal(dec.decisionsView().count, 2);
  // a card held by the tool has no record of what it was: back to 「답 필요」
  const j = rawCards(); j.items[0].status = '보류'; fs.writeFileSync(CARDS, JSON.stringify(j)); await dec.refresh(); await dec.refresh();
  assert.equal((await dec.moveCard('H1', 'unhold')).card.status, '답 필요');
});

test('닫기: 열린 · 보류 카드를 「끝」으로(「사용자가 화면에서 닫음」 한 줄), 다시 열기는 화면에서 닫은 카드만 닫기 전 상태로', async () => {
  fs.writeFileSync(CARDS, JSON.stringify({ reply_terminal: 'term-top', items: [card('C1'), card('C2'), card('C3', { status: '끝' }), card('C4', { status: '전달됨' })] }));
  await dec.refresh(); await dec.refresh();
  const c = await dec.moveCard('C1', 'close', '사유는 안 씀');
  assert.equal(c.card.status, '끝'); assert.equal(c.card.closedByUser, true); assert.equal(c.card.thread.at(-1).text, '사용자가 화면에서 닫음'); assert.equal(c.card.thread.at(-1).who, '사용자');
  assert.equal(rawCards().items[0].closed.from, '답 필요'); assert.equal(dec.decisionsView().count, 1);
  assert.match((await dec.moveCard('C1', 'close')).error, /「끝」 카드에는 할 수 없어요/);
  assert.match((await dec.moveCard('C4', 'close')).error, /「전달됨」 카드에는 할 수 없어요/);
  // a card the session ended itself was not closed here: no way back from this screen
  assert.equal(dec.decisionsView().items.find((i) => i.id === 'C3').closedByUser, false);
  assert.match((await dec.moveCard('C3', 'reopen')).error, /화면에서 닫은 카드만/);
  assert.match((await dec.moveCard('C2', 'reopen')).error, /「답 필요」 카드에는 할 수 없어요/);
  const o = await dec.moveCard('C1', 'reopen');
  assert.equal(o.card.status, '답 필요'); assert.equal(o.card.closedByUser, false); assert.equal(rawCards().items[0].closed, undefined);
  assert.equal(o.card.thread.at(-1).text, '다시 엶'); assert.equal(dec.decisionsView().count, 2);
  // a held card can be closed too, and comes back held (with its reason)
  await dec.moveCard('C2', 'hold', '다음 주'); assert.equal((await dec.moveCard('C2', 'close')).card.status, '끝');
  assert.equal(rawCards().items[1].closed.from, '보류');
  const h = await dec.moveCard('C2', 'reopen');
  assert.equal(h.card.status, '보류'); assert.equal(h.card.held.reason, '다음 주'); assert.equal(dec.decisionsView().count, 1);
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

test('가정 카드(must:false): 열린 수에서 빠지고 급함이 아님, must 없는 옛 카드는 꼭 정할 것', async () => {
  fs.writeFileSync(CARDS, JSON.stringify({ reply_terminal: 'term-top', items: [card('M1'), card('M2', { must: false, urgent: true, recommend: 'ⓐ — 이유' }), card('M3', { must: true })] }));
  await dec.refresh(); await dec.refresh();
  const v = dec.decisionsView(); const by = (id) => v.items.find((i) => i.id === id);
  assert.equal(v.count, 2);
  assert.equal(by('M1').must, true); assert.equal(by('M3').must, true);
  assert.equal(by('M2').must, false); assert.equal(by('M2').urgent, false);
  assert.equal(by('M2').status, '답 필요'); // still answerable
});
