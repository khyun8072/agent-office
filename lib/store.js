// App-owned data in ~/agent-office/data: projects info + observed-stop ring.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, DAY_MS } from './util.js';

fs.mkdirSync(DATA_DIR, { recursive: true });

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, obj) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

// ---------- projects info ----------
const PROJECTS_FILE = path.join(DATA_DIR, 'projects.json');
const DEPARTMENTS_FILE = path.join(DATA_DIR, 'departments.json');
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_TEXT = 4000;
const MAX_NAME = 100;

// Generic optimistic-concurrency info store. fields: {fieldName: maxLen}
function createInfoStore({ persist, file, fields }) {
  const names = Object.keys(fields);
  const map = new Map();
  const empty = () => ({ ...Object.fromEntries(names.map((n) => [n, ''])), updatedAt: 0 });
  if (persist) {
    const raw = readJson(file, {});
    for (const [k, v] of Object.entries(raw)) {
      if (BAD_KEYS.has(k) || !v || typeof v !== 'object') continue;
      map.set(k, { ...Object.fromEntries(names.map((n) => [n, String(v[n] ?? '')])), updatedAt: Number(v.updatedAt) || 0 });
    }
  }
  return {
    get: (key) => ({ ...(map.get(key) || empty()) }),
    put(body) {
      const { key, baseUpdatedAt } = body;
      if (typeof key !== 'string' || !key || key.length > 512 || /[\u0000-\u001f]/.test(key) || BAD_KEYS.has(key)) return { status: 400, body: { ok: false, error: 'key 형식 오류' } };
      for (const n of names) {
        const v = body[n] ?? '';
        if (typeof v !== 'string') return { status: 400, body: { ok: false, error: `${n} 은 문자열` } };
        if (v.length > fields[n]) return { status: 400, body: { ok: false, error: `${n} 은 ${fields[n]}자 이하` } };
      }
      const cur = map.get(key) || empty();
      if (Number(baseUpdatedAt ?? 0) !== cur.updatedAt) return { status: 409, body: { conflict: true, current: { ...cur } } };
      const next = { ...Object.fromEntries(names.map((n) => [n, body[n] ?? ''])), updatedAt: Math.max(Date.now(), cur.updatedAt + 1) };
      map.set(key, next);
      if (persist) writeJson(file, Object.fromEntries(map));
      return { status: 200, body: { ok: true, info: { ...next } } };
    },
  };
}
export const createProjectsStore = ({ persist }) => createInfoStore({ persist, file: PROJECTS_FILE, fields: { intro: MAX_TEXT, goal: MAX_TEXT } });
export const createDepartmentsStore = ({ persist }) => createInfoStore({ persist, file: DEPARTMENTS_FILE, fields: { name: MAX_NAME, intro: MAX_TEXT } });

// ---------- reports-seen ring ----------
const SEEN_FILE = path.join(DATA_DIR, 'reports-seen.json');

export function createReportRing() {
  const raw = readJson(SEEN_FILE, { entries: [] });
  const entries = new Map();
  for (const e of raw.entries || []) if (e && typeof e.id === 'string') entries.set(e.id, e);
  let dirty = false;
  return {
    has: (id) => entries.has(id),
    get: (id) => entries.get(id),
    all: () => [...entries.values()],
    upsert(e) {
      const old = entries.get(e.id);
      if (!old || old.title !== e.title || old.floorKey !== e.floorKey || old.transcriptPath !== e.transcriptPath || old.sessionId !== e.sessionId) { entries.set(e.id, { ...old, ...e }); dirty = true; }
    },
    flush(now) {
      for (const [id, e] of entries) if (now - e.at > DAY_MS) { entries.delete(id); dirty = true; }
      if (!dirty) return;
      dirty = false;
      try { writeJson(SEEN_FILE, { entries: [...entries.values()] }); } catch (err) { console.error('reports-seen write failed:', err.message); }
    },
  };
}
