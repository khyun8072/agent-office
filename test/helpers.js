// Shared fixtures: a fake HOME (realpath'd — macOS tmp is a symlink) with Paradev's host.db and transcripts, and a temp data folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function tempDir(tag) { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ao-test-${tag}-`))); }

// rows: [{ id, ws, agent, sessionId, started, lastAt, lastType, endedAt, endReason, status, transcript }]
export function makeHostDb(home, rows, workspaces = [{ id: 'ws1', name: 'dept-one', path: path.join(home, 'proj', 'one') }]) {
  const dir = path.join(home, '.superset', 'host', 'h1'); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'host.db'); fs.rmSync(f, { force: true });
  const db = new DatabaseSync(f);
  db.exec(`CREATE TABLE projects (id TEXT, name TEXT, repo_path TEXT);
    CREATE TABLE workspaces (id TEXT, project_id TEXT, worktree_path TEXT, branch TEXT, name TEXT, last_activity_at INTEGER, created_at INTEGER, archived_at INTEGER);
    CREATE TABLE terminal_sessions (id TEXT, status TEXT, custom_title TEXT);
    CREATE TABLE terminal_agent_bindings (terminal_id TEXT, workspace_id TEXT, agent_id TEXT, agent_session_id TEXT, started_at INTEGER, last_event_at INTEGER, last_event_type TEXT,
      ended_at INTEGER, end_reason TEXT, resumed_into_terminal_id TEXT, transcript_path TEXT);`);
  db.prepare('INSERT INTO projects VALUES (?, ?, ?)').run('p1', 'proj', path.join(home, 'proj'));
  for (const w of workspaces) db.prepare('INSERT INTO workspaces VALUES (?, ?, ?, ?, ?, ?, ?, NULL)').run(w.id, 'p1', w.path, 'main', w.name, Date.now(), Date.now() - 1e6);
  for (const r of rows) {
    db.prepare('INSERT INTO terminal_sessions VALUES (?, ?, ?)').run(r.id, r.status || 'active', r.title || null);
    db.prepare('INSERT INTO terminal_agent_bindings VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)').run(r.id, r.ws || 'ws1', r.agent || 'claude', r.sessionId || r.id,
      r.started || Date.now() - 3600e3, r.lastAt ?? null, r.lastType || null, r.endedAt ?? null, r.endReason || null, r.transcript || null);
  }
  db.close();
}
// a Claude transcript under the fake HOME: lines = objects (written one per line)
export function writeTranscript(home, name, lines) {
  const f = path.join(home, '.claude', 'projects', 'p', `${name}.jsonl`); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n'); return f;
}
export const iso = (ms) => new Date(ms).toISOString();
