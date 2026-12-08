// OpenCode V2 stores conversation text in SQLite; Paradev supplies the exact session id.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { HOME, clip } from './util.js';

const DB = path.join(process.env.XDG_DATA_HOME || path.join(HOME, '.local', 'share'), 'opencode', 'opencode.db');
const SESSION_ID = /^ses_[A-Za-z0-9]+$/;
const MAX_ROWS = 240;
const TEXT_LIMIT = 60000;

function withSession(id, read) {
  if (!SESSION_ID.test(id || '')) throw new Error('Paradev가 아직 OpenCode 대화 ID를 확인하지 못했어요');
  let db;
  try {
    const file = fs.realpathSync(DB);
    if (!file.startsWith(fs.realpathSync(HOME) + path.sep) || !fs.statSync(file).isFile()) throw new Error();
    db = new DatabaseSync(file, { readOnly: true });
    if (!db.prepare('SELECT 1 FROM session_v2 WHERE id = ?').get(id)) {
      throw new Error('OpenCode 대화 없음');
    }
    return read(db);
  } catch {
    throw new Error('이 OpenCode 세션의 로컬 대화 기록을 읽을 수 없어요');
  } finally {
    db?.close();
  }
}

export function openCodeInfo(id) {
  try {
    return withSession(id, (db) => {
      const row = db.prepare(`SELECT title, model AS selected, (SELECT json_extract(m.data, '$.model')
        FROM session_message m WHERE m.session_id = s.id AND m.type = 'assistant'
        AND json_type(m.data, '$.model.id') = 'text' ORDER BY m.seq DESC LIMIT 1) AS used
        FROM session_v2 s WHERE id = ?`).get(id);
      const selected = JSON.parse(row.selected || 'null');
      const model = selected?.id ? selected : JSON.parse(row.used || 'null');
      return { title: clip(row.title?.trim(), 200) || null, run: model?.id ? {
        model: model.id, provider: model.providerID, effort: model.variant === 'default' ? null : model.variant,
        source: selected?.id ? 'selection' : 'request',
      } : null };
    });
  } catch { return null; }
}

// Inline TUI footer, or the wide TUI's right-hand status bar. Both show the
// percentage next to a compact token count and the session cost.
export function openCodeFooter(lines) {
  for (const line of lines.slice(-12).reverse()) {
    const inline = /(?:^|\s·\s)([^·]+?)\s·\s\d+(?:\.\d+)?[KMB]?\s+\((\d{1,3})%\)\s·\s[^·]+\s·\s\$\d[\d.,]*(?:\s·\sctrl\+p\s+menu\b|$)/i.exec(line);
    if (inline && Number(inline[2]) <= 100 && (/ctrl\+p\s+menu\b/i.test(line) || /^[^\p{L}\p{N}]*esc interrupt\s·/iu.test(line))) {
      return { pct: Number(inline[2]), model: inline[1].trim() };
    }
    if (!/ctrl\+p\s+commands\b/i.test(line)) continue;
    const wide = /\b\d+(?:\.\d+)?[KMB]?\s+\((\d{1,3})%\)\s·\s\$\d[\d.,]*/i.exec(line);
    if (wide && Number(wide[1]) <= 100) return { pct: Number(wide[1]) };
  }
  return null;
}

// Only text parts belong in the chat. OpenCode stores user text on the message itself.
const ASSISTANT_TEXT = `(SELECT group_concat(substr(json_extract(p.data, '$.text'), 1, ${TEXT_LIMIT + 1}), char(10) || char(10) ORDER BY p.ordinal)
  FROM session_part p WHERE p.session_id = m.session_id AND p.message_id = m.id AND p.type = 'text')`;

export function openCodeChat(id) {
  return withSession(id, (db) => {
    const rows = db.prepare(`SELECT m.type AS role, m.time_created AS at,
      substr(CASE m.type WHEN 'user' THEN json_extract(m.data, '$.text') ELSE ${ASSISTANT_TEXT} END, 1, ?) AS text
      FROM session_message m WHERE m.session_id = ? AND (m.type = 'user' OR (m.type = 'assistant' AND EXISTS (
        SELECT 1 FROM session_part p WHERE p.session_id = m.session_id AND p.message_id = m.id AND p.type = 'text'
      ))) ORDER BY m.seq DESC LIMIT ?`).all(TEXT_LIMIT + 1, id, MAX_ROWS + 1);
    const messages = rows.slice(0, MAX_ROWS).reverse()
      .filter((m) => typeof m.text === 'string' && m.text.trim())
      .map((m) => ({ ...m, text: clip(m.text.trim(), TEXT_LIMIT) }));
    return { messages, truncated: rows.length > MAX_ROWS || rows.some((m) => m.text?.length > TEXT_LIMIT) };
  });
}

export function openCodeReport(id, at) {
  const report = withSession(id, (db) => db.prepare(`WITH completed AS (
    SELECT seq, json_extract(data, '$.outcome') AS outcome FROM session_message
    WHERE session_id = ? AND type = 'idle' AND time_created BETWEEN ? AND ? ORDER BY seq DESC LIMIT 1
  )
  SELECT substr(${ASSISTANT_TEXT}, 1, ?) AS markdown, m.time_created AS at
  FROM session_message m JOIN completed c ON c.outcome = 'succeeded' AND m.seq < c.seq
  WHERE m.session_id = ? AND m.type = 'assistant' AND json_extract(m.data, '$.finish') = 'stop'
    AND m.seq > COALESCE((SELECT max(seq) FROM session_message WHERE session_id = m.session_id
      AND type IN ('user', 'idle') AND seq < c.seq), 0)
  ORDER BY m.seq DESC LIMIT 1`).get(id, at - 5000, at, TEXT_LIMIT + 1, id));
  if (!report?.markdown?.trim()) throw new Error('이 OpenCode 완료 이벤트의 최종 답변을 찾지 못했어요');
  return { markdown: clip(report.markdown.trim(), TEXT_LIMIT), at: report.at };
}
