// 「결정 대기」 cards: read-only view of a json that sessions of any project write (tools/decision_cards.py), plus what this app sent and the json has not caught up with.
import fs from 'node:fs';
import path from 'node:path';
import { HOME, DATA_DIR } from './util.js';

const CARDS_FILE = process.env.DECISIONS_FILE || path.join(DATA_DIR, 'decisions.json');
const SENT_FILE = process.env.DECISIONS_SENT || path.join(DATA_DIR, 'decisions-sent.json');
const SEEN_FILE = process.env.DECISIONS_SEEN || path.join(DATA_DIR, 'decisions-seen.json'); // when each card was last opened here (for the 「바뀜」 tag)
const STATUSES = ['답 필요', '검수뷰 확인', '보류', '전달됨', '끝'];
const OPEN = new Set(['답 필요', '검수뷰 확인']); // what counts as 「답할 것」 (보류 is set aside: not counted)
// the review page may only be opened from inside a folder the app knows (each department's folder and worktrees, passed in by the server)
// or the shared agent workspace — compared after realpath, and never a folder less than two levels under HOME
const FIXED_ROOTS = [path.join(HOME, 'Desktop/connect_wave/.agent_workspace')];
export const CARD_ID_RE = /^[\w.-]{1,40}$/;

const str = (v, max = 20000) => (typeof v === 'string' ? v.slice(0, max) : '');
const time = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? t : 0; };

// read off the request path (async, 1s): the first read of ~/Desktop from a launchd node can wait on a macOS
// privacy prompt, and a sync read there would freeze the whole server until someone answers it
let cache = { key: '', data: null };
let warned = '';
let busy = null;
// one read at a time; a caller that comes while one runs gets that one (exported for tests)
export function refresh() { return busy || (busy = readCardsFile().finally(() => { busy = null; })); }
async function readCardsFile() {
  let st;
  try { st = await fs.promises.stat(CARDS_FILE); } catch (e) { cache = { key: '', data: null }; if (e.code !== 'ENOENT' && warned !== e.code) { warned = e.code; console.error(`decisions: ${CARDS_FILE} 에 접근하지 못함 — ${e.code}`); } return; } // no file (or no access): the board quietly shows 0
  const key = `${st.mtimeMs}|${st.size}`;
  if (cache.key === key) return;
  let data = null;
  try {
    const j = JSON.parse(await fs.promises.readFile(CARDS_FILE, 'utf8'));
    if (!j || !Array.isArray(j.items)) throw new Error('items 가 배열이 아님');
    const items = j.items.filter((x) => x && CARD_ID_RE.test(String(x.id || ''))).map((x) => {
      const status = STATUSES.includes(x.status) ? x.status : '답 필요';
      return {
        id: String(x.id), category: str(x.category, 80) || '(카테고리 없음)', bet: str(x.bet, 80), ask: str(x.ask),
        problem: str(x.problem),
        examples: (Array.isArray(x.examples) ? x.examples : []).filter((e) => e && typeof e === 'object').map((e) => ({ name: str(e.name), now: str(e.now), want: str(e.want), why: str(e.why) })).filter((e) => e.name),
        names: (Array.isArray(x.names) ? x.names : []).map((n) => str(n)).filter(Boolean),
        options: (Array.isArray(x.options) ? x.options : []).filter((o) => o && typeof o === 'object').map((o) => ({ key: str(o.key, 20), text: str(o.text), effect: str(o.effect) })).filter((o) => o.key),
        // must:false = 「가정하고 진행」 — the session goes on with the recommended option: not counted, never urgent (old cards: must)
        recommend: str(x.recommend), review: str(x.review, 1000), must: x.must !== false, urgent: x.urgent === true && x.must !== false, status, badStatus: status !== x.status,
        thread: (Array.isArray(x.thread) ? x.thread : []).filter((t) => t && typeof t === 'object').map((t) => ({ who: str(t.who, 20), at: time(t.at), text: str(t.text) })),
        held: status === '보류' ? { at: time(x.held?.at), reason: str(x.held?.reason, 300) } : null,
        closedByUser: status === '끝' && !!x.closed && typeof x.closed === 'object', // closed from this screen: it can be opened again
        updated: time(x.updated), detail: str(x.detail), project: str(x.project, 80) || 'NER', term: str(x.reply_terminal, 80), ownTerm: !!str(x.reply_terminal, 80),
        changed: x.changed && typeof x.changed === 'object' && time(x.changed.at) ? { at: time(x.changed.at), what: (Array.isArray(x.changed.what) ? x.changed.what : []).map((w) => str(w, 200)).filter(Boolean) } : null,
      };
    });
    const top = str(j.reply_terminal, 80);
    for (const it of items) it.term = it.term || top; // a card's own reply terminal, else the file's
    data = { updated: time(j.updated), replyTerminal: top, items };
    warned = '';
  } catch (e) {
    if (warned !== key) { warned = key; console.error(`decisions: ${CARDS_FILE} 를 읽지 못함 — ${e.message}`); }
  }
  cache = { key, data };
}
refresh(); setInterval(refresh, 1000).unref();
const readCards = () => cache.data;

// sent / seen are written only by this app: read once at start (async, each on its own) and kept in memory, so building
// the view reads no file. Until a file has been read it counts as empty; the actions that change it wait for that read.
const loadJson = (f) => fs.promises.readFile(f, 'utf8').then((t) => { const j = JSON.parse(t); return j && typeof j === 'object' ? j : {}; }).catch(() => ({}));
const writeJson = (f, obj) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(obj, null, 1)); fs.renameSync(tmp, f); };
const mem = { sent: {}, seen: {} };
const sentLoaded = loadJson(SENT_FILE).then((j) => { mem.sent = j; });
const seenLoaded = loadJson(SEEN_FILE).then((j) => { mem.seen = j; });

// what the board shows: json cards, with a reply sent from here shown as 「전달됨」 until that card's own `updated` passes it
export function decisionsView() {
  const d = readCards();
  if (!d) return { count: 0, items: [] };
  const { sent, seen } = mem;
  const items = d.items.map((x) => {
    const it = { ...x, seenAt: Number(seen[x.id]) || 0 };
    const s = sent[it.id];
    if (!s || !(s.at > it.updated)) return it;
    return { ...it, status: '전달됨', localSent: true, thread: [...it.thread, { who: '사용자', at: s.at, text: s.text, local: true }] };
  });
  return { count: items.filter((i) => OPEN.has(i.status) && i.must).length, items };
}

// the one line sent to the card's terminal: `[<카테고리> <id>] <답>`, line breaks as ` / ` (null when the answer is empty)
export function answerLine(card, text) {
  const answer = oneLine(text, Infinity);
  return answer ? { answer, line: `[${card.category} ${card.id}] ${answer}` } : null;
}

// ---- the user's own moves on a card: the only writes this app makes to the cards file. The file is read again, that one
// card changed (status · a line in its thread · when) and the file replaced, the way tools/decision_cards.py saves it.
// 보류: an open card is set aside (out of 「답할 것」 and the counts) · 다시 꺼내기: back to what it was before
// 닫기: settled in a conversation, so the user ends the card (nothing is sent) · 다시 열기: undo of that, only for a card closed here
const USER = '사용자';
export const MOVES = {
  hold: { from: ['답 필요', '검수뷰 확인'], go: (x, cur, t, reason) => { x.held = { at: t, from: cur, reason }; return ['보류', reason ? `보류 — ${reason}` : '보류']; } },
  unhold: { from: ['보류'], go: (x) => { const to = OPEN.has(x.held?.from) ? x.held.from : '답 필요'; delete x.held; return [to, '다시 꺼냄']; } },
  close: { from: ['답 필요', '검수뷰 확인', '보류'], go: (x, cur, t) => { x.closed = { at: t, from: cur }; return ['끝', '사용자가 화면에서 닫음']; } },
  reopen: { from: ['끝'], need: (x) => (x.closed && typeof x.closed === 'object' ? '' : '화면에서 닫은 카드만 다시 열 수 있어요'),
    go: (x) => { const to = MOVES.close.from.includes(x.closed.from) ? x.closed.from : '답 필요'; delete x.closed; return [to, '다시 엶']; } },
};
// local time without a zone, as the tool writes it
const localIso = (d = new Date()) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
export const oneLine = (v, max = 200) => (typeof v === 'string' ? v.trim().replace(/\s*\r?\n\s*/g, ' / ').slice(0, max) : '');
export async function moveCard(id, action, reason = '') {
  const mv = Object.hasOwn(MOVES, action) ? MOVES[action] : null; if (!mv) return { error: '알 수 없는 동작이에요' };
  let j;
  try { j = JSON.parse(await fs.promises.readFile(CARDS_FILE, 'utf8')); if (!j || !Array.isArray(j.items)) throw new Error('items'); } catch { return { error: '카드 파일을 읽지 못했어요' }; }
  const x = j.items.find((i) => i && typeof i === 'object' && String(i.id) === id); if (!x) return { error: '카드를 찾을 수 없어요' };
  const cur = STATUSES.includes(x.status) ? x.status : '답 필요';
  if (!mv.from.includes(cur)) return { error: `「${cur}」 카드에는 할 수 없어요 (그 사이 카드가 바뀌었을 수 있어요)` };
  const no = mv.need?.(x); if (no) return { error: no };
  const t = localIso(); const [to, say] = mv.go(x, cur, t, reason);
  x.status = to; x.updated = t; j.updated = t;
  x.thread = [...(Array.isArray(x.thread) ? x.thread : []), { who: USER, at: t, text: say }];
  const tmp = CARDS_FILE + '.app.tmp';
  try { await fs.promises.writeFile(tmp, JSON.stringify(j, null, 1) + '\n'); await fs.promises.rename(tmp, CARDS_FILE); } catch (e) { return { error: `카드 파일에 쓰지 못했어요 — ${e.code || e.message}` }; }
  if (busy) await busy; // a read that began before the write
  await refresh();
  return { card: findCard(id).card, from: cur };
}
// the one line that tells the posting session its card was set aside, so it stops waiting for an answer
export const holdLine = (card, reason) => `[${card.category} ${card.id}] 보류${reason ? ` — ${reason}` : ''}`;

export function findCard(id) { const card = readCards()?.items.find((i) => i.id === id) || null; return { card, replyTerminal: card?.term || '' }; }

// the card was opened here: its 「바뀜」 tag goes until `changed.at` moves past this
export async function markSeen(id) { await seenLoaded; const d = readCards(); const all = { ...mem.seen }; for (const k of Object.keys(all)) if (!d?.items.some((i) => i.id === k)) delete all[k]; all[id] = Date.now(); writeJson(SEEN_FILE, all); mem.seen = all; }

export async function markSent(id, text) {
  await sentLoaded; const d = readCards(); const all = { ...mem.sent };
  // drop records the json has already caught up with
  for (const [k, v] of Object.entries(all)) { const c = d?.items.find((i) => i.id === k); if (!c || c.updated >= v.at) delete all[k]; }
  all[id] = { text, at: Date.now() };
  writeJson(SENT_FILE, all); mem.sent = all;
}

// the card's review file, only inside the known folders: .html opens in Ego, .tsv/.csv/.md in the default app, nothing else
export const REVIEW_EXT = { '.html': 'ego', '.tsv': 'default', '.csv': 'default', '.md': 'default' };
export async function reviewPath(card, deptRoots = []) {
  let p = card?.review || '';
  if (!p) return { error: '이 카드에는 검수뷰가 없어요' };
  if (p.startsWith('~/')) p = path.join(HOME, p.slice(2));
  if (!path.isAbsolute(p)) return { error: '검수뷰 경로가 절대 경로가 아니에요' };
  let real;
  try { real = await fs.promises.realpath(p); } catch { return { error: '검수뷰 파일이 없어요' }; }
  const cand = [...new Set([...FIXED_ROOTS, ...deptRoots].filter((r) => typeof r === 'string' && path.isAbsolute(r)))];
  const roots = (await Promise.all(cand.map((r) => fs.promises.realpath(r).catch(() => null))))
    .filter((r) => r && r.startsWith(HOME + path.sep) && r.slice(HOME.length + 1).split(path.sep).length >= 2);
  const how = REVIEW_EXT[path.extname(real).toLowerCase()];
  if (!how || !roots.some((r) => real.startsWith(r + path.sep))) return { error: '앱이 아는 부서 폴더 밖이거나 열 수 있는 파일(.html .tsv .csv .md)이 아니라 열지 않았어요' };
  return { path: real, how };
}
