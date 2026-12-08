import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const PUBLIC_DIR = path.join(ROOT, 'public');
export const DATA_DIR = process.env.AO_DATA_DIR || path.join(ROOT, 'data'); // tests point this at a temp folder
export const HOME = os.homedir();
export const SUPERSET_BIN = path.join(HOME, '.superset', 'bin', 'superset');
export const SESSIONS_DIR = path.join(HOME, '.paradev', 'sessions'); // Superset was renamed Paradev (~/.superset is now a symlink to ~/.paradev)
export const OLD_SESSIONS_DIR = path.join(HOME, '.superset', 'sessions');

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const UUID_IN_NAME_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;
// report id: <terminal_id>:<last_event_at>  (demo ids may use non-uuid terminal ids)
export const REPORT_ID_RE = /^[A-Za-z0-9_-]{1,64}:\d{1,16}$/;
export const EMPLOYEE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const REPORT_WINDOW_MS = 8000;
export const DAY_MS = 24 * 3600 * 1000;
export const STALE_MS = 30 * 60 * 1000;

export function clip(s, n) {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

export const ORG_EDGE_TTL_MS = 24 * 3600 * 1000;
export const ORG_FIRST_SCAN_CAP = 20 * 1024 * 1024;
export const INTERN_DONE_MS = 10 * 60 * 1000;
export const INTERN_MAX_RUNNING_MS = 6 * 3600 * 1000; // unmatched Agent/Task older than this is not shown as running
