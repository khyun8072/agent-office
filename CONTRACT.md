# Agent Office — build contract (shared by backend + frontend)

Local web app showing Superset coding agents as pixel mascots in an isometric office.
User = 대표(CEO). Claude agents = Clawd-like pink pixel creature, Codex agents = Codex-like blue cloud bot.
Full product spec: `SPEC.md` (user's original prompt). This file narrows it to **phase 1: Superset integration, read-only**.

## Hard rules
- Zero dependencies. Node 26 built-ins only (`node:http`, `node:sqlite`, `node:fs`, `node:child_process`). No npm install, no bundler.
- Server binds **127.0.0.1 only**. No outbound network. No model/API calls. Observation model calls = 0 (show this in UI).
- **Read-only** on everything outside `~/agent-office/`. Open SQLite with `{ readOnly: true }`. Never modify Superset/Claude/Codex files, settings, hooks.
- Phase 1 does **not** send messages to agents (`superset terminals send` is phase 2 — leave a disabled input box placeholder in detail panel labeled "메시지 보내기 (준비 중)").
- App-owned writable data lives in `~/agent-office/data/` (gitignored).
- UI text in Korean. Ivory + green palette, large type.

## Data sources (verified on this machine)
1. `~/.superset/host/<hostDir>/host.db` (glob the single dir). Tables:
   - `terminal_agent_bindings(terminal_id PK, workspace_id, agent_id['claude'|'codex'|...], agent_session_id, started_at ms, last_event_at ms, last_event_type['Start'|'Stop'|'PermissionRequest'|'Attached'|'Failed'], ended_at, end_reason, resumed_into_terminal_id, transcript_path)`
   - `terminal_sessions(id, origin_workspace_id, status['active'|...], created_at, last_attached_at, ended_at, custom_title)`
   - `workspaces(id, project_id, worktree_path, branch, name, type['local'|'worktree'], archived_at, last_activity_at)`
   - `projects(id, repo_path, name, color, icon)`
2. CLI `~/.superset/bin/superset` (host service at 127.0.0.1, already running):
   - `superset terminals list --local --workspace <wsId> --json` → `{sessions:[{terminalId, title, customTitle, exited, attached, createdAt}]}` — use `title` (agent sets it, may start with spinner glyph ◐◑✳ — strip leading glyph+space) as the session title.
   - Do NOT call `agents read`/`terminals read` in the poll loop. Only on demand (detail open).
3. Transcripts (`transcript_path`), JSONL, read on demand only:
   - Claude Code: lines `{type:'user'|'assistant', message:{role, content:[{type:'text'|'tool_use'|'thinking'|'tool_result',...}]}, timestamp, isSidechain}`.
   - Codex: `~/.codex/sessions/.../rollout-*.jsonl`, lines `{timestamp, type:'response_item'|'event_msg'|..., payload:{...}}`; final answer = last `event_msg` with `payload.type==='task_complete'` (`payload.last_agent_message`) or last `response_item` with `payload.role==='assistant'` text. Inspect a real file to confirm before coding.
   - Read only the tail (≤ 2 MB) of the file; check file size; refuse symlinks pointing outside the home dir.

## Agent ("employee") derivation
One employee per binding row where `ended_at IS NULL` and terminal session `status='active'` (default view). "최근 기록 포함" toggle adds bindings ended within 24h, shown as 퇴근(dimmed, in no room / lobby) — never as working.
- `model`: 'claude' | 'codex' | 'unknown' from `agent_id`. Detail shows agent_id raw; never infer model from process names.
- `state` (event-derived, label 확인됨) — map `last_event_type`:
  - `Start` → `working` → room **개발실** (action `laptop`)
  - `PermissionRequest` → `approval` → **대표실** (action `clipboard`) — persists until a later event of a different type
  - `Stop` → if within last 8s of observation edge: `reporting` sequence in **대표실** (clipboard→laptop-explain→joy, total ≈8s, play once per Stop event id = terminal_id+last_event_at; never restart on re-poll), then `idle` → room **회의실** action `wave` (인사, 응답 대기)
  - `Attached` → `idle` (wave) in 회의실
  - `Failed` → `unknown` → 회의실 action `think`, label "상태 확인 필요"
  - anything else → `unknown` (think) "상태 확인 필요"
- Also mark `stale` (추정) if `Start` but `last_event_at` older than 30 min: keep working room but label "추정: 작업 중 (30분+ 이벤트 없음)". Never convert silence into "완료".
- Floor (층) = Superset project (`projects.name`, key = project id). Workspaces whose worktree_path is under `~/.superset/sessions/` group into floor "개인 작업" (key `personal`). Workspace without project → floor named by folder basename with key = worktree_path, keep original path shown.

## Rooms (iso office)
자료실(목재, 문서 읽기) · 개발실(녹색 카펫, 코드 수정) · 서버실(파란 타일, 명령/테스트) · 검색실(목재, 조사) · 회의실(보라 러그, 계획/검토/대기) · 대표실(차분한 전용색, 응답·결재·완료 보고).
Phase 1 only uses 개발실/회의실/대표실 from events; other rooms exist visually (future: activity from transcript tool names: Read/Grep→자료실, Bash→서버실, WebSearch/WebFetch→검색실, Edit/Write→개발실, plan→회의실). Backend MAY compute `activity` from the last tool_use in transcript tail (cheap, cached by file mtime) — if done, include `room` accordingly; otherwise default rooms above.

## HTTP API (server: `node server.js`, default port 4777, `PORT` env)
- `GET /` → `public/index.html`; static from `public/`.
- `GET /api/state` → snapshot JSON:
```json
{
  "observedAt": 0, "connectedAt": 0, "observationModelCalls": 0, "demo": false,
  "source": {"hostDb": "path", "ok": true, "error": null},
  "floors": [{"key":"...", "name":"NER", "kind":"project|personal|folder", "path":"...", "employeeCount": 3, "info": {"intro":"", "goal":"", "updatedAt":0}, "doing": ["session title", "..."]}],
  "employees": [{
    "id":"<terminal_id>", "workspaceId":"", "workspaceName":"", "branch":"", "worktreePath":"",
    "floorKey":"", "model":"claude|codex|unknown", "agentId":"claude",
    "title":"session title or workspace name", "state":"working|approval|reporting|idle|unknown|offline",
    "stateSource":"event|inferred", "lastEventType":"Start", "lastEventAt":0, "startedAt":0,
    "room":"dev|meeting|ceo|library|server|search|lobby", "action":"laptop|memo|present|wave|think|joy|clipboard|explain",
    "activity":"코드 수정 중 / 응답 대기 / ...", "reportSeq": "<id or null>",
    "links": {"superset": "superset://... or null", "codex": "codex://threads/<uuid> or null"}
  }],
  "waiting": [{"id":"terminal_id:last_event_at", "employeeId":"", "kind":"approval|answer", "since":0, "title":"", "floorKey":""}],
  "reports": [{"id":"terminal_id:last_event_at", "employeeId":"", "model":"", "title":"", "at":0, "floorKey":""}]
}
```
- `GET /api/events` → SSE; sends `event: state` with the same snapshot whenever it changes (poll host.db every 2s by `max(last_event_at)` + count; terminals list titles every 10s). Heartbeat comment every 15s.
- `GET /api/report?id=<terminal_id:ts>` → `{ok, markdown, source:"transcript", at}` — the final assistant answer for that turn only (no tool output, no thinking, no user input). On failure `{ok:false, error, hint:"Superset에서 원래 터미널을 열어 확인하세요"}`.
- `GET /api/employee?id=<terminal_id>` → detail: `{...employee, recent:[{at, kind:'user'|'assistant'|'tool', text(≤300 chars)}] (last 12 from transcript tail), transcriptPath}`.
- `GET /api/projects/info?key=` / `PUT /api/projects/info` body `{key, intro, goal, baseUpdatedAt}` → stored in `data/projects.json`; if stored `updatedAt` ≠ `baseUpdatedAt` return 409 `{conflict:true, current}` (don't overwrite another window's edit).
- `POST /api/open` body `{employeeId}` → runs `superset ws open <workspaceId>` (check exact CLI flags with `--help`) to focus the workspace in the Superset desktop app. Only allowed action that touches another app; it sends nothing to agents.
- `GET /api/state?demo=1` and `/api/events?demo=1` → synthetic demo data (fake floors/employees/waiting/reports clearly labeled 체험), never touching real data or `data/projects.json` (demo uses in-memory store).

## Waiting / reports semantics (phase 1)
- `waiting`: employees whose current state is `approval` (kind approval). Persist across server restart by recomputing from host.db (state is event-sourced, so it naturally persists). Released only when a newer event for that terminal arrives.
- `reports`: every Stop event in last 24h (current last_event_at per binding; plus keep an in-memory+`data/reports-seen.json` ring of previously observed Stop ids so earlier Stops of the same terminal within 24h are retained). 확인(acknowledged) state is stored **in browser localStorage** by the frontend, not the server.

## Sprites
Codex pet sprite-sheet contract: cell 192×208, 8 columns; rows: 0 idle(6) 1 run-right(8) 2 run-left(8) 3 waving(4) 4 jumping(5) 5 failed(8) 6 waiting(6) 7 running=working(6) 8 review(6).
Files: `public/sprites/claude.png`, `public/sprites/codex.png` (user will later drop real sheets in). Until then generate placeholder sheets with this exact layout via a Node script `tools/make-placeholder-sprites.js` (pure Node PNG encoder with zlib, no deps): chunky pixel art (draw on a 24×26 logical grid scaled ×8), Claude = salmon-pink (#D97757-ish) blocky creature with two black eyes and stubby legs; Codex = blue rounded cloud head with dark visor and `>_` mark. Frames differ slightly (bob/blink/arms) so motion is visible.
Action → row mapping in frontend: laptop/working→7, memo→8, present/explain→8, wave→3, think→5 (first frames), joy→4, clipboard/approval→6, idle→0, walking between rooms→1/2.
Render with `image-rendering: pixelated`, feet anchored to bottom-center of cell.
