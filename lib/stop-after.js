// 「이번 일 끝나고 멈춤」 (결정 카드 K3 ⓐ): a mark per session, switched by the user. While the session works it is 'armed'; once the
// turn that was running ends (a Stop or Failed event newer than the switch) it is 'stopped', and this app sends that session nothing —
// no instruction, key, decision answer or 보류 notice — until the user switches it off. The session itself is never touched (no close,
// no key): the app only refuses its own sends. Kept in data/stop-after.json (read once at start, written on each change).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './util.js';

const FILE = path.join(DATA_DIR, 'stop-after.json');
const KEEP_MS = 7 * 864e5; // a mark on a session that is gone is dropped after a week
let marks = {}; // terminal id -> { at, since (its lastEventAt when switched on), stoppedAt }
export const loaded = fs.promises.readFile(FILE, 'utf8').then((t) => { const j = JSON.parse(t); if (j && typeof j === 'object') marks = j; }).catch(() => {});
let writing = Promise.resolve();
function save() {
  const body = JSON.stringify(marks, null, 1);
  writing = writing.then(async () => {
    try { await fs.promises.mkdir(DATA_DIR, { recursive: true }); const tmp = FILE + '.tmp'; await fs.promises.writeFile(tmp, body); await fs.promises.rename(tmp, FILE); } catch (e) { console.error('stop-after:', e.message); }
  });
}
const BUSY = new Set(['working', 'approval']);
const turnEnded = (m, e) => (e.lastEventType === 'Stop' || e.lastEventType === 'Failed') && (e.lastEventAt || 0) > m.since;

export const stopState = (id) => (marks[id] ? (marks[id].stoppedAt ? 'stopped' : 'armed') : null);
export const isStopped = (id) => stopState(id) === 'stopped';

// on: a session not working right now stops at once; off: the mark goes
export function setStopAfter(e, on) {
  if (!on) { if (marks[e.id]) { delete marks[e.id]; save(); } return null; }
  const now = Date.now();
  marks[e.id] = { at: now, since: e.lastEventAt || 0, stoppedAt: BUSY.has(e.state) ? null : now };
  save(); return stopState(e.id);
}

// each tick: an armed session whose turn ended becomes stopped; marks of sessions gone for a week are dropped
export function advance(employees) {
  const byId = new Map(employees.map((e) => [e.id, e])); const now = Date.now(); let changed = false;
  for (const [id, m] of Object.entries(marks)) {
    const e = byId.get(id);
    if (!e) { if (now - (m.stoppedAt || m.at) > KEEP_MS) { delete marks[id]; changed = true; } continue; }
    if (!m.stoppedAt && turnEnded(m, e)) { m.stoppedAt = now; changed = true; }
  }
  if (changed) save();
}
export const STOPPED_ERROR = '「이번 일 끝나고 멈춤」으로 멈춘 세션이라 보내지 않았어요 — 직원 상세에서 「멈춤 풀기」를 누르면 다시 보낼 수 있어요';
