# 야근없는회사 (Agent Office)

(제품 이름은 「야근없는회사」, 폴더·저장소·패키지 이름은 그대로 `agent-office`.)

Paradev(구 Superset)에서 돌고 있는 Claude Code·Codex·Antigravity·OpenCode 세션을 픽셀 직원으로 보여주는 로컬 웹앱. 의존성 없음(Node 22.5+ 내장 모듈만). 각 컴퓨터에 설치하면 그 컴퓨터의 Paradev 세션을 보여준다.

## 설치 (macOS)

필요한 것: Superset 데스크톱 앱(실행해 둔 상태), Node 22.5 이상(`brew install node`).

```bash
git clone https://github.com/khyun8072/agent-office.git ~/agent-office
cd ~/agent-office
./install.sh               # 로그인 때 자동 시작(launchd) + 바로 실행
# → http://127.0.0.1:4777   (포트 변경: PORT=4800 ./install.sh)
```

- Chrome에서 열고 ⋮ → 전송, 저장, 공유 → 「페이지를 앱으로 설치」 하면 Dock 앱으로 쓸 수 있다.
- 업데이트: 설치할 때 자동 업데이트를 켜면(`./install.sh --auto-update`) 15분마다 GitHub 새 버전을 받아 서버를 다시 켜고, 열려 있는 화면도 스스로 새로고침한다(기록 `data/update.log`, 이 폴더를 직접 고쳤으면 건너뜀). 비공개 저장소라 그 컴퓨터에서 `gh auth login` + `gh auth setup-git` 이 되어 있어야 한다. 수동: `git pull` 후 `launchctl kickstart -k gui/$(id -u)/com.$USER.agent-office`
- 제거: `./install.sh --uninstall` (자동 시작만 끄고 폴더는 남김)
- 설치 없이 한 번만 띄우기: `npm start` (종료는 `Ctrl+C`)

### Claude 사용 한도 · 터미널 하단 상태줄 (선택)

Superset 터미널 하단의 `◷ 5h ⟮▉░░⟯ 30%  ◷ wk …  ◧ ctx …` 막대는 Superset 기능이 아니라 Claude Code의 상태줄(`statusLine`)이다. Claude Code가 사용량(`rate_limits`)을 `tools/statusline.mjs`에 넘겨주고, 이 스크립트가 막대를 그리면서 날짜별 주간 사용률을 `<Claude 설정 폴더>/hooks/state/daily-budget.json`에 적는다. 사이드바의 Claude 5시간·주간·「오늘 +N%p」는 이 화면과 파일에서 읽는다.

- 설치할 때 묻는 질문에 `y`, 또는 `./install.sh --with-statusline` 으로 설정된다. `settings.json`을 `settings.json.bak-agent-office`로 백업한 뒤 `statusLine` 한 항목만 넣는다.
- 이미 상태줄을 쓰고 있으면 바꾸지 않는다(그때 사이드바 Claude 칸은 「읽지 못함」일 수 있다).
- 새로 여는 Claude 세션부터 보인다.

Codex 사용량은 설정 없이 `~/.codex/sessions` 기록에서 읽는다.

## 연결되는 것 (읽기 전용 — 입력 보내기 제외)

| 출처 | 쓰는 곳 |
|---|---|
| `~/.superset/host/<host>/host.db` — `terminal_agent_bindings`·`terminal_sessions`·`workspaces`·`projects` | 직원(=에이전트 터미널), 상태(Start/Stop/PermissionRequest/Failed), 층(=프로젝트), 부서(=워크스페이스) |
| `superset ws list` · `superset terminals list` (CLI, 읽기) | 터미널 제목 |
| Claude transcript (`transcript_path`) 의 `ai-title`, Codex `~/.codex/session_index.jsonl` 의 `thread_name` | 세션 제목 — 각 도구가 이미 지어 둔 제목을 재사용(추가 모델 호출 없음) |
| transcript 의 `superset agents create` / `superset terminals send` Bash 호출 | 부서 간·세션 간 지시 관계(24시간 유지) |
| transcript 의 `Agent`/`Task` 도구 호출 | 인턴(서브에이전트) |
| transcript 꼬리(≤2MB), 열 때만 | 완료 보고 본문, 최근 기록 |
| OpenCode V2의 로컬 `opencode.db`(기본 `~/.local/share/opencode/`), 읽기 전용 | Paradev에 세션 ID가 등록된 직원의 제목·대화·모델·완료 보고. 세션 ID가 아직 없으면 직원은 보이지만 대화는 열리지 않음 |

관측용 모델 호출은 0회. 서버는 127.0.0.1 에만 열리고 외부로 아무것도 보내지 않음.
앱이 쓰는 파일은 `data/` 뿐(`projects.json`·`departments.json` = 소개·목표·부서 이름, `reports-seen.json` = 24시간 보고 목록).

## 화면

- **오피스 한 장** — 어두운 픽셀 사무실 하나가 창 크기에 맞춰 통째로 보임(스크롤 없음). 위쪽 뒷벽에 현황판(결정 대기 N · 급함 수, 결재가 있으면 결재 대기)·실시간 시계·문·창·책장·정수기·화분, 바닥은 나무 마루.
- **층(프로젝트)은 날개** — 층마다 배너를 달고 좌우로 나란히 놓임. 날개 안에서 부서(워크스페이스)는 만든 순서대로 왼쪽 → 오른쪽에 고정(새 부서는 오른쪽 끝), 누가 누구에게 지시했는지로는 자리가 바뀌지 않음. 부서 카펫마다 팻말(이름·브랜치·인원), 부서 사이는 점선(마지막 지시 시각 ×횟수, 10분 안이면 초록으로 움직임).
- **책상** — 직원마다 자기 부서 카펫에 책상(모니터·키보드·소품). 팀장(★)은 더 큰 책상이 맨 앞. 방을 옮기지 않고 자리에서 표현: 작업 중=노트북, 결재 대기=「Needs you!」 빨간 표지판+붉은 빛, 완료=보고(review)→점프→원래 상태(한 번), 대기=흐리게 「대기」, 상태 불명=「상태 확인 필요」.
- **활동 이름표** — 책상 위에 지금 쓰는 도구(`Edit lib/org.js`, `Bash npm test`…), 아래 줄에 「★ 제목 · typing/reading/running/thinking/delegating/waiting」. 값은 transcript 꼬리에서 결과가 아직 없는 마지막 도구 호출로 계산(`employee.activity = {tool,target,verb,at}`, 명령·내용 전체는 저장 안 함). 전체 글은 마우스를 올리면 말풍선으로.
- **인턴**(서브에이전트)은 부모 책상 옆에 작은 모습으로 서서 「↳ 설명」. **휴게실**은 맨 오른쪽(소파·러그·스탠드·어항) — 「최근 기록 포함」을 켰을 때 24시간 안에 퇴근한 직원만 앉음.
- **자동 맞춤** — 창·패널 크기가 바뀌면(상세 열기, 좁은 Superset 패널 포함) 책상 크기·부서별 열 수·이름표 줄 수(1~3줄)를 다시 골라, 이름이 8자 가까이 보이는 범위에서 책상이 가장 큰 배치를 씀. 부서 카펫은 바닥 높이까지 늘어나고 남는 가로는 부서 폭에 나눔. 뒷벽은 낮게. 작아지면 이름표·상태 줄부터 감추고(이름·★·「Needs you!」는 유지) 전체 정보는 말풍선으로. 아래 막대: 안 본 완료(누르면 그 직원들로 차례로 이동)·「+ 새 일 시키기」·`?`(사용법). 작업 중·결재 대기·완료 보고(24h) 숫자는 뒷벽 화이트보드에만.
- 직원 클릭 → 오른쪽 상세(대화·화면·정보 탭, 정보 = 제목·상태 근거·실행 환경·조직·Superset 링크). Esc 로 닫기.
- 사이드바: 오피스 · 부서 · 층(부서·층 카드, 「+ 새 부서」) · 완료 보고, 모델·층 필터, 열린 터미널, 사용 한도.
- 완료 보고함 — 최근 24시간, 미확인/확인 완료(확인 상태는 브라우저에 저장), 마크다운/원문 전환. HTML·스크립트·이미지 차단.
- 체험 모드(`?demo=1`) — 가상 데이터. 실제 등록 정보·링크와 분리. 화면 토글은 없음.

## 세션에 입력 보내기

`superset terminals send` 로 선택한 세션에 입력을 보냄.

- 받는 세션: 지도에서 직원을 누르면 상세 대화 탭 맨 아래 입력창이 그 세션에 연결됨. 파일은 📎·끌어다 놓기(창 어디든)·붙여넣기 → `data/uploads/`에 복사본을 두고 그 경로를 입력창에 넣음. **Enter 보내기 · Shift+Enter 줄바꿈**(`⌘Enter`/`Ctrl+Enter` 도 전송, 한글 IME 조합 중 Enter 는 무시), 「Enter 없이 입력만」 체크 가능. ↑(첫 줄에서) / ↓ 로 이전 지시 불러오기(전송 안 함, Esc 로 원래 글 복원, 「↑ 이전 지시」 버튼은 최근 10개), 최근 50개는 해당 직원의 transcript + 이 브라우저에서 보낸 것(sessionStorage `ao.hist.v1`). 체험 모드에서는 숨김.
- 대상은 현재 스냅샷의 직원에서만 찾음(클라이언트가 준 터미널 id 는 쓰지 않음). 퇴근·체험 직원은 거부(체험은 403). 최대 8000자. 보낸 기록은 `data/sent.log`(시각·직원 id·제목·글자 수·성공 여부, 본문은 기록 안 함).
- 상세 패널: **대화** 탭(기본) = transcript 의 내 요청(오른쪽)·최종 답변(왼쪽, 도구·생각 제외, 최근 20턴, `GET /api/chat`, 3초 갱신, 마크다운 안전 렌더). 보낸 직후 내 말풍선이 「전송됨」으로 먼저 뜨고 「작업 중…」 표시가 새 답변·Stop 까지 유지. **화면** 탭 = `GET /api/screen`(마지막 60줄, 3초 갱신, ↻) + 키 버튼.
- OpenCode 상세 헤더의 문맥 수치는 터미널 상태줄에 표시된 값을 읽는다. 대화에는 앱으로 올린 파일의 이름만 짧게 표시하며, OpenCode에는 파일 자체가 아니라 로컬 경로를 보낸다.
- 결재: `approval` 상태면 상세·대기 목록(화이트보드 「결재 대기」)에 「선택지」(화면의 `1. Yes` 같은 번호 줄을 읽음) + 화면 발췌. 번호 버튼은 `POST /api/key`, 확정이 안 되면 「Enter 보내기」를 따로 누름.
- 키 한계(throwaway 터미널 실측): `--no-submit` 은 붙여넣기(`ESC[200~…ESC[201~`)로 들어가서 Esc·↑·↓·Tab 은 키로 전달되지 않음(API 422, 버튼 비활성). Enter = 빈 문자열 submit(진짜 `\r` 로 도착), 숫자·Ctrl+C 는 붙여넣기로 도착 — 셸에선 먹지만 TUI(에이전트)에서는 안 먹을 수 있음.

### /clear 후 보내기 · 세션 닫기

- **「/clear 후 보내기」** (명령창 보내기 옆) — 확인창(「/clear 하면 이 세션의 대화 문맥이 비워져요. 계속할까요?」) 후 `POST /api/send {employeeId, text, clearFirst:true}`. 순서: ① 화면 읽기(기준) → ② `/clear` 전송 → ③ 500ms 마다 `terminals read`, 최대 10초 — 입력 줄(`❯`/`›`)이 비어서 다시 있고, 「esc to interrupt」 같은 작업 중 표시가 없고, 입력 줄 위 대화 부분이 기준과 달라지면 완료 → ④ 지시 전송. 응답 `steps:[{step:'clear'},{step:'wait-idle',ms,polls},{step:'send'}]`. 10초 안에 확인이 안 되면 지시는 보내지 않고 「/clear 완료를 확인하지 못해 지시는 보내지 않았어요」. 판정 코드는 `lib/screen.js`. Claude Code 는 실측(1.9초·1회 폴링 만에 완료). Codex 는 사용 한도에 걸려 실측하지 못함 — `›` 줄 기준 추정 규칙.
- **「세션 닫기」** (상세 맨 아래, 빨간 작은 버튼) — 확인창(세션 제목·모델, 작업 중/결재 대기면 경고 한 줄, 기본 포커스 「취소」) 후 `POST /api/close {employeeId}` → `superset terminals close --local --workspace W --terminal T --json`. 대상은 현재 스냅샷에서만 찾고 체험·퇴근 직원은 거부. 닫아도 대화 기록 파일은 남아 Superset에서 이어서 열 수 있음. 체험 모드에서는 버튼 비활성.
- `data/sent.log` 마지막 열에 `action=send|clear+send|close|create` 기록(본문은 기록 안 함).

## 내 프로젝트 세션이 사용자에게 물을 때 (결정 카드)

어느 프로젝트 세션이든 사용자에게 정할 것을 물을 때는 대화창에 늘어놓지 말고 결정 카드를 올린다. 앱의 「결정 대기」 화면에 카드로 뜨고, 사용자가 답하면 그 답이 **카드를 올린 세션 터미널에 `[<카테고리> <id>] <답>` 한 줄로** 들어온다(여러 줄 답은 ` / ` 로 이어 붙음).

도구는 `tools/decision_cards.py`(정본), 카드 파일은 `data/decisions.json`(앱 data · git 제외)이다. NER 밖 카드는 `--project` 를 꼭 적는다. 답 받을 터미널은 지금 세션(`SUPERSET_TERMINAL_ID`)이 기본이다.

```bash
T=~/agent-office/tools/decision_cards.py
# 올리기 — 물음 하나(90자 이내 · 물음표로 끝남) + 판단할 내용(detail) + 안
python3 $T add --project help-ai-bot --id B1 --category 배포 \
  --ask "새 응답 규칙을 오늘 배포할까요?" \
  --detail $'지금 상황: 시험 40건 중 38건 통과\n남은 문제: 2건은 사내 용어를 잘못 풂\n안을 고르면: ⓐ 오늘 배포 · ⓑ 용어집 보강 뒤 배포' \
  --option 'ⓐ=오늘 배포' --option 'ⓑ=용어집 보강 뒤 배포' --recommend 'ⓑ — 틀린 2건이 자주 묻는 질문'
# 고치기 — 안 · 추천 · 물음이 바뀌면 화면에 「바뀜」이 뜬다
python3 $T edit --id B1 --option 'ⓒ=두 건만 막고 배포' --recommend 'ⓒ — 오늘 내보내되 틀린 2건은 막음'
# 대화 남기기 — who 는 「사용자」 또는 이 세션 이름(화면 왼쪽 말풍선)
python3 $T say --id B1 --who help-ai-bot --text '용어집 초안은 docs/용어.md 에 있습니다'
# 끝내기
python3 $T status --id B1 --status 끝
python3 $T list --open; python3 $T check
```

카드 글 틀: `ask` 는 정할 것 하나만 묻는 한 문장이다. `detail` 은 **지금 상황 → 남은 문제 → 안을 고르면** 순서로 쓰고, 사용자가 이 상자만 읽고 고를 수 있게 한다. `--review` 에 검수 파일(.html · .tsv · .csv · .md)을 주면 「열기」 버튼이 생긴다. 앱이 아는 부서 폴더나 `~/Desktop/connect_wave/.agent_workspace/` 안의 파일만 열린다.

## 중단 · 문맥 사용량

- **■ 중단** (작업 중인 직원의 입력창 옆 + 상세 헤더) — `POST /api/interrupt {employeeId}` → Superset 호스트 서비스의 `terminal.writeInput`(raw pty 쓰기, CLI 가 쓰는 같은 서비스. `~/.superset/host/*/manifest.json` 의 127.0.0.1 endpoint·토큰을 읽기만 함)으로 ESC 한 글자. throwaway 터미널 실측: Claude Code 「Interrupted · What should Claude do instead?」, Codex 「■ Conversation interrupted」. 대상은 스냅샷에서만 찾고 체험·퇴근·작업 중 아님은 거부, `sent.log` 에 `action=interrupt`. 진행 중인 도구가 있을 때만 확인창. 입력창에서 Esc 만 눌러도 같은 중단(작업 중일 때만, 확인창 없음 · ↑ 이력 보는 중이면 첫 Esc 는 글 복원). 같은 경로로 화면 탭의 Esc/↑/↓ 키 버튼도 동작(`action=key-esc` 등).
- **문맥 게이지** — `employee.context = {usedTokens, windowTokens, pct, source, estimated, at}`. Codex: rollout `token_count` 의 `last_token_usage.total_tokens - reasoning_output_tokens` 와 `model_context_window`, Codex 와 같은 공식(12k 기준선)으로 %. Claude: 마지막 assistant `message.usage` 의 input+cache_read+cache_creation+output, 창 크기는 추정(기본 200k, 사용량이 200k 를 넘은 적이 있거나 모델/설정에 `[1m]` 이면 1M, `estimated:true`), `/clear`·compact 경계에서 초기화. 화면(`/api/screen` 응답 `context`)에서 `ctx … NN%` / `Context NN% used` 를 읽으면 그 값을 우선. 상세 헤더에 `ctx ▮▮▯▯▯ 31%`(60% 미만 초록·60~80 호박·80↑ 빨강, 툴팁에 토큰), 책상 이름표 밑 3칸 막대(60%↑만), 80%↑ 이면 입력창에 「문맥이 거의 찼어요」.

## 새 일 시키기 · 알림

- **「+ 새 일 시키기」** (상단 칩 + 아래 막대) — 모달: 부서(워크스페이스, 빈 부서 포함 · 선택한 직원의 부서가 기본) · 에이전트(Claude/Codex, 기본 Claude) · 지시문(필수, ≤ 8000자, ⌘/Ctrl+Enter 로 만들기). 제목은 에이전트가 지시를 보고 자동으로 지음. `POST /api/create {workspaceId, agent:'claude'|'codex', prompt}` → `superset agents create --local --workspace W --agent A --prompt P --json`(30초 제한) → `{ok, terminalId}`(CLI 응답의 `sessionId`). workspaceId 는 host.db 의 보관되지 않은 워크스페이스만, 체험 모드는 403, Host/Origin 검사 유지. `data/sent.log` 에 `action=create workspace=… agent=…` 와 글자 수만 기록(본문은 기록 안 함). 만들면 토스트 후 최대 30초 동안 같은 terminalId 의 직원이 스냅샷에 나타나길 기다렸다가 자동 선택·상세 열기.
- **알림** (상단 「🔔 알림 켜기」) — 누를 때만 `Notification.permission` 을 요청(자동 요청 없음). 켬/끔은 `localStorage` `ao.notify.v1`(기본 꺼짐). 연속된 SSE 스냅샷을 비교해 결재 요청(`approval` 진입) · 완료(새 Stop/보고, 보고 본문이 이미 캐시돼 있으면 앞 80자) · 확인 필요(`unknown`)를 브라우저 알림으로 띄움. 접속/재연결 직후 첫 스냅샷은 기준선이라 알리지 않음, id(`terminal:lastEventAt`) 중복 제거, 직원당 30초 1회, `tag` 로 반복 교체, 클릭 시 창 포커스 + 그 직원 상세, 체험 모드 제외. 탭 제목 `(N) agentoffice` 의 N = 결재 대기 + 미확인 보고(알림이 꺼져도 갱신). 「결재 소리」(WebAudio, 결재 요청에만, `ao.notify.beep.v1`, 기본 꺼짐). 차단되면 「브라우저에서 알림이 차단됨」+ 사이트 설정 안내, `Notification` 이 없는 창(Superset 안 브라우저 등)은 「이 창에서는 알림을 지원하지 않아요 — 크롬에서 열어 주세요」.

## 사용법 · Superset 안에서 열기

상단 「?」 = 사용법(처음 방문 때 자동으로 열림, 닫으면 기억). 「Superset 안에서 열기」에서 워크스페이스를 골라 `POST /api/open-pane` → `superset browser open --workspace <id> --url http://127.0.0.1:4777/ --target new-tab`. 워크스페이스 id 는 host.db 에 있는 것만 허용. CLI 에 pane 닫기 명령은 없음. 서버는 launchd(`tools/com.kyeonghyun.agent-office.plist`)로 로그인 때 자동 시작, 포트 4777.

층 선택은 `localStorage`(`ao.floor.v1`)에 기억.

## 상태 해석 규칙

- 「확인됨」 = host.db 이벤트 그대로. 「추정」 = Start 후 30분 넘게 이벤트 없음(완료로 보지 않음).
- 결재 대기는 다음 이벤트가 올 때까지 유지(재시작해도 host.db 에서 다시 계산).
- 응답 대기(질문)는 이벤트로 구분되지 않아 아직 「결재」만 집계.

## 지원하지 않는 범위

- Superset 밖에서 실행한 세션, claude.ai·데스크톱 앱 일반 채팅.
- Obsidian 연결(Vault 미지정).

## 캐릭터 교체

`public/sprites/claude.png`, `codex.png` 를 Codex 펫 시트 규격(칸 192×208, 8열 × 9행: idle · run-right · run-left · waving · jumping · failed · waiting · running · review)의 PNG 로 덮어쓰면 바로 바뀜. 지금 파일은 `tools/make-placeholder-sprites.js` 로 만든 임시 그림.

- **책상 배지** — 상태별 하나: Needs you!(결재) > 확인 필요 > 작업 중(30분+ 무이벤트면 작업 중?, Esc 후 중단됨) > 완료!(안 본 최신 Stop 보고) > 대기. 완료! 는 상세 「대화」 탭을 보면 봤음 처리(메신저식), 보고함에서 「안 봄」으로 되돌리면 복귀. HUD 「작업 중 N」「완료 N」 클릭 = 해당 직원 순회.
- **완료 보고함** — 줄마다 체크박스 + 「안 봄/봤음」 칩(클릭 토글), 고정 툴바(전체 선택·선택 항목 봤음/안 봄·모두 봤음·오늘 이전 모두 봤음·필터 N·직원별 묶기), 키보드 j/k·↑↓·x·e·Enter, 일괄 처리 뒤 「되돌리기」 토스트. 상태는 localStorage `ao.acks.v1`(직원별 묶기 선택은 `ao.rgroup.v1`).
