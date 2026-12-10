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
- 자동 테스트: `npm test` (`node --test test/` — 가짜 HOME 과 임시 data 폴더에서 돌아 실제 기록을 건드리지 않음)
- 화면 코드: `public/js/main.js`(오피스 · 사이드바 · 화면 전환 · 데이터 연결) + 기능별 파일 `common.js`(상태 · 공용 함수 · post) · `chat.js`(직원 상세 · 대화창) · `composer.js`(입력창 · 파일 올리기) · `approval.js`(결재 · 선택지 상자 · 결재 화면 읽기) · `notify.js`(알림) · `newtask.js`(새 일 · 부서) · `decisions.js`(결정 화면) · `reports.js`(완료 보고함)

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
- 사이드바: 결정(열린 카드 수 배지 — 열린 카드가 있으면 앱을 열 때 이 화면이 먼저 뜸) · 오피스 · 부서 · 층(부서·층 카드, 「+ 새 부서」) · 완료 보고, 모델·층 필터, 열린 터미널, 사용 한도.
- 결정 화면 — 왼쪽 목록 + 오른쪽 카드. 「답할 것」에서 답을 보내면 다음 카드로 넘어가고(급한 카드 먼저), 입력칸 밖에서 a b c… = 안 고르기 · j/k·↑↓ = 카드 이동 · Enter = 답 쓰기. 답을 쓰는 동안 카드가 바뀌면 입력칸 위에 알리고 보내기 전에 한 번 묻는다. 답 칸에도 파일 · 이미지를 붙여넣거나 끌어다 놓거나 「📎 파일」로 넣을 수 있다(경로가 답에 들어간다). 지금 답하지 않을 카드는 「보류」(사유 한 줄은 안 써도 됨)로 「보류」 탭에 치워 두면 답할 것 수에서 빠지고, 그 탭의 「다시 꺼내기」로 돌아온다. 세션과 대화로 이미 정한 카드는 「대화에서 정함(닫기)」로 끝낸다(세션에는 아무것도 보내지 않고, 잘못 눌렀으면 「지난 결정」의 「다시 열기」). 「지난 결정」은 전달됨 · 끝 카드를 부서 · 카테고리로 거르고 글로 찾는다(읽기 전용). 카드의 「올린 세션: <제목> →」을 누르면 그 세션의 대화가 카드 옆에 열려 바로 말을 걸 수 있다(좁은 화면에서는 직원 상세로 넘어가고 「← 결정 <번호>」로 돌아온다).
- 완료 보고함 — 최근 24시간, 미확인/확인 완료(확인 상태는 브라우저에 저장), 마크다운/원문 전환. HTML·스크립트·이미지 차단.
- 완료 보고 두 줄 — 세션의 마지막 답에 정해진 꼴이 있으면 보고 본문 맨 위와 직원 상세 머리 아래(그 보고가 그 세션의 최신일 때)에 「무엇이 달라졌나 / 직접 확인하는 법」 두 줄이 뜬다. 꼴은 `달라진 것: …` · `확인하는 법: …` 줄(굵게 · 목록 표시 · `무엇이 달라졌나` · `바뀐 것` · `직접 확인하는 법` · `확인 방법` 도 됨), JSON 한 줄 `{"changed": "…", "how_to_see": "…"}`, 또는 `요청 N개 중 N개 완료 — 근거` 줄(달라진 것으로). 꼴이 없으면 앱이 짐작으로 요약하지 않고 본문만 보인다.
- 체험 모드(`?demo=1`) — 가상 데이터. 실제 등록 정보·링크와 분리. 화면 토글은 없음.
- **화면 모양: 도트 / 스케치** — 왼쪽 메뉴의 「화면: 도트 / 스케치」 단추로 바꾼다(새로고침 없이 바뀌고 쓰던 글 · 고른 직원은 그대로, 이 브라우저에 기억 `ao.theme.v1`). 주소에 `?theme=sketch` · `?theme=dot` 을 붙이면 그 한 번은 주소가 이긴다. 기본은 도트. 스케치는 연필로 그린 종이 화면으로, 오피스가 부서 구획 안의 세션 카드(제목 · 상태 동그라미 · 모델 · 문맥 막대 · 하위 에이전트 · ★ · 결정 N)로 바뀌고 사람이 많으면 가운데만 스크롤된다. 쉬는 · 퇴근 직원은 부서마다 「쉬는 중 N · 퇴근 M ▸」 줄에 접혀 있고, 상태 · 색 풀이는 맨 아래 「읽는 법 ▸」, 동사 · 도구 전체 · 인턴 목록은 카드의 말풍선(마우스 · Tab)에 있다. 부서의 새 세션 · 터미널 · 부서 지우기는 ⊕ 메뉴. 서버와 API 는 같다.

## 세션에 입력 보내기

`superset terminals send` 로 선택한 세션에 입력을 보냄.

- 받는 세션: 지도에서 직원을 누르면 상세 대화 탭 맨 아래 입력창이 그 세션에 연결됨. 파일은 📎·끌어다 놓기(창 어디든)·붙여넣기 → `data/uploads/`에 복사본을 두고 그 경로를 입력창에 넣음. **Enter 보내기 · Shift+Enter 줄바꿈**(`⌘Enter`/`Ctrl+Enter` 도 전송, 한글 IME 조합 중 Enter 는 무시), 「Enter 없이 입력만」 체크 가능. ↑(첫 줄에서) / ↓ 로 이전 지시 불러오기(전송 안 함, Esc 로 원래 글 복원, 「↑ 이전 지시」 버튼은 최근 10개), 최근 50개는 해당 직원의 transcript + 이 브라우저에서 보낸 것(sessionStorage `ao.hist.v1`). 체험 모드에서는 숨김.
- 대상은 현재 스냅샷의 직원에서만 찾음(클라이언트가 준 터미널 id 는 쓰지 않음). 퇴근·체험 직원은 거부(체험은 403). 최대 8000자. 보낸 기록은 `data/sent.log`(시각·직원 id·제목·글자 수·성공 여부, 본문은 기록 안 함).
- 상세 패널: **대화** 탭(기본) = transcript 의 내 요청(오른쪽)·최종 답변(왼쪽, 도구·생각 제외, 최근 20턴, `GET /api/chat`, 3초 갱신, 마크다운 안전 렌더). 보낸 직후 내 말풍선이 「전송됨」으로 먼저 뜨고 「작업 중…」 표시가 새 답변·Stop 까지 유지. **화면** 탭 = `GET /api/screen`(마지막 60줄, 3초 갱신, ↻) + 키 버튼.
- OpenCode 상세 헤더의 문맥 수치는 터미널 상태줄에 표시된 값을 읽는다. 대화에는 앱으로 올린 파일의 이름만 짧게 표시하며, OpenCode에는 파일 자체가 아니라 로컬 경로를 보낸다.
- 결재: `approval` 상태면 결정 화면 「답할 것」 맨 위의 결재 카드와 그 직원 상세에 결재 상자(화이트보드 「결재 대기」 · 결재 알림은 그 카드로). Claude 허락 창이면 맨 위에 무엇을 하려는지 한 줄(「명령 실행 `echo hi > a.txt`」 · 「새 파일 만들기 `notes.md`」), Claude 설명, 새 파일 내용 · 여러 줄 명령, 질문(한국어 + 원문), 화면에 뜬 선택지 그대로 버튼(뜻을 한국어로, 원문은 아래 작게) · 키 버튼, 터미널 원문은 「터미널 화면 그대로 보기」로 접힘. 허락 창으로 읽지 못하면 화면 원문 + 번호 선택지. 번호 버튼은 `POST /api/key`, 확정이 안 되면 「Enter」를 따로 누름. host.db 가 PermissionRequest 라도 화면에 선택지 없이 `esc to interrupt` 만 있으면(허락을 이미 했거나 bypass 세션에서 사람 없이 거절된 경우) 작업 중으로 보이고 결재에 세지 않는다.
- 키 한계(throwaway 터미널 실측): `--no-submit` 은 붙여넣기(`ESC[200~…ESC[201~`)로 들어가서 Esc·↑·↓·Tab 은 키로 전달되지 않음(API 422, 버튼 비활성). Enter = 빈 문자열 submit(진짜 `\r` 로 도착), 숫자·Ctrl+C 는 붙여넣기로 도착 — 셸에선 먹지만 TUI(에이전트)에서는 안 먹을 수 있음.

### /clear 후 보내기 · 세션 닫기

- **「/clear 후 보내기」** (명령창 보내기 옆) — 확인창(「/clear 하면 이 세션의 대화 문맥이 비워져요. 계속할까요?」) 후 `POST /api/send {employeeId, text, clearFirst:true}`. 순서: ① 화면 읽기(기준) → ② `/clear` 전송 → ③ 500ms 마다 `terminals read`, 최대 10초 — 입력 줄(`❯`/`›`)이 비어서 다시 있고, 「esc to interrupt」 같은 작업 중 표시가 없고, 입력 줄 위 대화 부분이 기준과 달라지면 완료 → ④ 지시 전송. 응답 `steps:[{step:'clear'},{step:'wait-idle',ms,polls},{step:'send'}]`. 10초 안에 확인이 안 되면 지시는 보내지 않고 「/clear 완료를 확인하지 못해 지시는 보내지 않았어요」. 판정 코드는 `lib/screen.js`. Claude Code 는 실측(1.9초·1회 폴링 만에 완료). Codex 는 사용 한도에 걸려 실측하지 못함 — `›` 줄 기준 추정 규칙.
- **「세션 닫기」** (상세 맨 아래, 빨간 작은 버튼) — 확인창(세션 제목·모델, 작업 중/결재 대기면 경고 한 줄, 기본 포커스 「취소」) 후 `POST /api/close {employeeId}` → `superset terminals close --local --workspace W --terminal T --json`. 대상은 현재 스냅샷에서만 찾고 체험·퇴근 직원은 거부. 닫아도 대화 기록 파일은 남아 Superset에서 이어서 열 수 있음. 체험 모드에서는 버튼 비활성.
- `data/sent.log` 마지막 열에 `action=send|clear+send|close|create` 기록(본문은 기록 안 함).

## 내 프로젝트 세션이 사용자에게 물을 때 (결정 카드)

> **먼저 세션에게 알려 줘야 한다.** 결정 화면은 세션이 `tools/decision_cards.py` 로 카드를 올려야 채워진다. 앱은 세션에게 무엇을 시키지 않으므로(관측만 함), 세션이 카드를 쓰게 하려면 쓰는 사람이 자기 `CLAUDE.md`(전역 `~/.claude/CLAUDE.md` 나 프로젝트 것 · Codex 는 `AGENTS.md`)에 아래 같은 줄을 넣어야 한다. 넣지 않으면 결정 화면에는 결재(허락 요청)만 뜨고 카드는 비어 있다. 만든 사람의 환경에서 카드가 뜨는 것은 그의 `CLAUDE.md` 에 이 규칙이 있어서다.
>
> ```markdown
> - 사용자가 정할 것이 생기면 대화에만 쓰지 않고 결정 카드로 올린다:
>   `python3 ~/agent-office/tools/decision_cards.py add --project <프로젝트> --category <주제> --id <대문자+숫자> --ask "<물음?>" --problem "<뭐가 문제인지>" --option "ⓐ=<안>" --effect "ⓐ=<고르면 생기는 일>" --option "ⓑ=…" --effect "ⓑ=…" --recommend "ⓐ — <이유>"`
>   (막히지 않는 물음은 `--assume` 으로 추천 안대로 일을 계속한다.) 답은 이 터미널에 `[<주제> <id>] <답>` 한 줄로 온다. 대화로 정해지면 `status --id <id> --status 끝`.
> - 일을 마친 답의 끝에 `달라진 것: …` 과 `확인하는 법: …` 두 줄을 쓴다(완료 보고 맨 위 두 줄로 뜬다).
> ```
>
> 완료 보고 두 줄도 같다 — 세션이 그 꼴을 써야 뜨고, 앱이 짐작으로 채우지 않는다.

어느 프로젝트 세션이든 사용자에게 정할 것을 물을 때는 대화창에 늘어놓지 말고 결정 카드를 올린다. 앱의 「결정」 화면에 카드로 뜨고, 사용자가 답하면 그 답이 **카드를 올린 세션 터미널에 `[<카테고리> <id>] <답>` 한 줄로** 들어온다(여러 줄 답은 ` / ` 로 이어 붙음).

도구는 `tools/decision_cards.py`(정본), 카드 파일은 `data/decisions.json`(앱 data · git 제외)이다. NER 밖 카드는 `--project` 를 꼭 적는다. 답은 항상 카드를 올린 세션으로 간다 — `--reply-terminal` 을 주면 그 값, 아니면 지금 세션(`SUPERSET_TERMINAL_ID`)이다. 그 값이 파일 기본값(`reply-terminal` 명령으로 정한 결정목록 터미널)과 같으면 카드에는 비워 두고(결정목록은 세션이 바뀌므로 파일 기본값을 따라감), 올린 뒤 「답 받는 곳」 한 줄이 어디로 가는지 알려 준다. 터미널을 알 수 없으면 NER 은 비운 채(파일 기본값으로 감), NER 밖은 거절한다.

```bash
T=~/agent-office/tools/decision_cards.py
# 올리기 — 물음 하나 + 뭐가 문제인지 + 예시 + 안(이름과 고르면 생기는 일)
python3 $T add --project help-ai-bot --id B1 --category 배포 \
  --ask "새 응답 규칙을 오늘 배포할까요?" \
  --problem "시험 40건 가운데 2건이 사내 용어를 잘못 풉니다." \
  --example "「CS 티켓」이 뭐예요? || 고객만족 점수로 풂 || 고객 문의 건 || 용어집에 없음" \
  --option 'ⓐ=오늘 배포' --effect 'ⓐ=2건은 틀린 채 나갑니다.' \
  --option 'ⓑ=용어집 보강 뒤 배포' --effect 'ⓑ=배포가 하루 밀립니다.' \
  --recommend 'ⓑ — 틀린 2건이 자주 묻는 질문입니다.'
# 가정하고 올리기 — 막히지 않는 물음은 추천 안으로 일을 계속하고 카드만 남긴다(답이 다른 안이면 그때 고친다)
python3 $T add --project help-ai-bot --id B2 --category 배포 --assume \
  --ask "로그를 7일 둘까요?" --problem "디스크가 넉넉합니다." \
  --option 'ⓐ=7일' --effect 'ⓐ=지금처럼 둡니다.' --option 'ⓑ=30일' --effect 'ⓑ=디스크를 3GB 더 씁니다.' \
  --recommend 'ⓐ — 지금 그대로가 안전합니다.'
python3 $T edit --id B2 --must   # 꼭 정할 것으로 바꾸기(반대는 --assume)
# 고치기 — 안 · 추천 · 물음이 바뀌면 화면에 「바뀜」이 뜬다
python3 $T edit --id B1 --option 'ⓒ=두 건만 막고 배포' --effect 'ⓒ=그 두 질문에는 답하지 않습니다.' --recommend 'ⓒ — 오늘 내보내되 틀린 답은 막습니다.'
# 상품명 원문 비우기 — --clear-names (같이 준 --name 은 비운 뒤에 더한다 · 화면에 「바뀜 — 상품명 비움」)
python3 $T edit --id B1 --clear-names
# 대화 남기기 — who 는 「사용자」 또는 이 세션 이름(화면 왼쪽 말풍선)
python3 $T say --id B1 --who help-ai-bot --text '용어집 초안은 docs/용어.md 에 있습니다'
# 끝내기 · 미루기(사용자가 나중에 정하겠다고 하면 보류 — 「답할 것」에서 빠져 「보류」 탭으로 간다)
python3 $T status --id B1 --status 끝
python3 $T status --id B1 --status 보류
python3 $T list --open; python3 $T check
# 이 세션이 답을 받는 열린 카드(답 필요 · 검수뷰 확인 · 보류) — 「id · 주제 · 물음」 한 줄씩(다른 터미널 것은 --terminal <id>)
python3 $T mine
```

가정 카드(`--assume`)는 「답할 것」 맨 아래 「가정하고 진행 중」 묶음에 「가정 ⓐ」 딱지로 뜨고, 카드 머리에 「가정: ⓐ … 로 진행 중」이 보인다. 메뉴 배지 · 탭 제목 · 책상 「결정 N」 수와 급함 · 알림에서는 빠진다. 답은 여느 카드처럼 오니, 가정과 다른 안이면 그 안으로 고친다. 그 답 없이는 일을 이어 갈 수 없는 물음만 꼭 정할 카드로 올린다.

사용자가 화면에서 카드를 보류하면 답 대신 `[<카테고리> <id>] 보류 — <사유>` 한 줄(사유가 없으면 `[<카테고리> <id>] 보류`)이 온다. 그 카드의 답을 기다리지 말고 그 결정이 필요 없는 일을 이어 간다. 사용자가 다시 꺼내 답하면 여느 답처럼 온다.

사용자가 카드 화면이 아니라 대화로 답을 정했으면 그 카드는 올린 세션이 닫는다(`status --id <id> --status 끝` · 물음이나 안이 바뀌었으면 `edit` · 미루자고 하면 `--status 보류`). 잊지 않게 `tools/hooks/decision_remind.py` 를 Claude Code 설정의 `hooks.UserPromptSubmit` 에 `{"hooks": [{"type": "command", "command": "python3 ~/agent-office/tools/hooks/decision_remind.py"}]}` 로 등록해 두면, 사용자가 글을 보낼 때마다 이 터미널의 열린 카드를 한 줄로 일러 준다(카드 답 꼴 글이거나 카드가 없거나 터미널을 모르면 아무것도 찍지 않는다).

카드의 칸 — 화면은 이 순서로 「뭐가 문제인지 · 예시 · 어떻게 할지」를 보인다.

| 칸 | 쓰는 것 |
|---|---|
| `--ask` | 정할 것 하나만 묻는 한 문장. 물음표로 끝난다. |
| `--problem` | 뭐가 문제인지. 줄 하나에 사실 하나(여러 줄이면 `--problem` 을 여러 번). |
| `--example` | 예시 한 줄 `예시 전체 \|\| 지금 \|\| 맞는 값 \|\| 왜`. 뒤의 두 칸은 없어도 된다. 상품명 같은 원문은 자르지 않고 전체를 쓴다. 많으면 대표 몇 줄만 싣고 나머지는 `--review` 파일로 보낸다. |
| `--option` · `--effect` | 안의 이름(`ⓐ=…`)과 그 안을 고르면 실제로 생기는 일(`ⓐ=…`). |
| `--recommend` | `ⓐ — 이유` 꼴. 안 기호로 시작한다. |
| `--must` · `--assume` | 꼭 정할 것(기본 — 답이 올 때까지 그 일을 멈춘다) 또는 가정하고 진행(추천 안으로 일을 계속한다). `--assume` 은 `--recommend` 가 있어야 하고 `--urgent` 와 같이 쓸 수 없다. |
| `--detail` | 더 볼 배경이나 긴 목록. 없어도 되고, 화면에서는 「더 보기」로 접혀 있다. |
| `--review` | 검수 파일(.html · .tsv · .csv · .md). 「열기」 버튼이 생긴다. 앱이 아는 부서 폴더나 `~/Desktop/connect_wave/.agent_workspace/` 안의 파일만 열린다. |

글 틀 — 사용자가 카드만 보고 바로 고를 수 있게 쓴다.

- 결정에 필요한 것만 쓴다.
- 한 일의 경과와 과정은 쓰지 않는다.
- 수치는 답이 달라지는 것만 쓴다.
- 같은 말을 두 칸에 쓰지 않는다(안 이름에 쓴 것을 effect 에 다시 쓰지 않는다).
- 풀이가 필요한 낱말은 쓰지 않거나 쉬운 말로 바꾼다.

같은 내용을 쓴 두 카드 — 왼쪽처럼 쓴다.

| | 짧게 쓴 카드 | 장황하게 쓴 카드 |
|---|---|---|
| ask | 메인보드 v23n을 지금 상태로 서빙할까요? | 메인보드 v23n 학습과 평가가 끝났는데 남은 줄이 있어 서빙 여부를 정해 주실 수 있을까요? |
| problem | 짚어 주신 11줄 가운데 9줄이 고쳐졌습니다.<br>남은 줄은 학습데이터는 맞는데 모델이 틀립니다. | 어제 v22 를 만들고 오늘 오전에 v23, 오후에 v23n 을 다시 학습했습니다. 평가는 세 번 돌렸고 지표는 0.912 → 0.915 → 0.917 입니다. 짚어 주신 11줄을 하나씩 대조했더니 9줄이 고쳐졌고 2줄이 남았는데, 학습데이터는 맞게 들어가 있어 모델 쪽 문제로 보입니다. |
| example | [호환] nzxt 메인보드 인텔 칩셋 호환 pc 업그레이드 n9 z890 화이트 \|\| 시리즈 빈칸 \|\| 시리즈 n9 \|\| 이런 꼴이 학습데이터에 1줄뿐 | nzxt 메인보드… \|\| 시리즈가 안 나옴 (상품명을 줄였고, 맞는 값과 이유가 없다) |
| 안 ⓐ | 지금 판으로 서빙 → 남은 줄은 비운 채 나갑니다. 내일 서빙을 요청합니다. | 지금 판으로 서빙하는 안 → 지금 판으로 서빙합니다. 지표가 좋아졌고 9줄이 고쳐졌기 때문입니다. |
| 안 ⓑ | 새 판을 만들어 다시 학습 → 이번 주 서빙이 밀립니다. 고쳐진다는 보장은 없습니다. | 재학습 → 재학습합니다. |
| recommend | ⓐ — 남은 줄은 다시 학습해도 고쳐진다는 보장이 없습니다. | ⓐ 를 추천드립니다. 여러 가지를 종합적으로 고려했을 때 ⓐ 가 낫다고 판단됩니다. |

`check` 와 `add` · `edit` 는 꼴만 본다. 열린 카드(답 필요 · 검수뷰 확인)는 ask 가 물음표로 끝나고 줄임표가 없어야 하고, problem 이 있어야 하고, 「답 필요」 카드는 안이 둘 이상이며 안마다 effect 가 있어야 하고, 추천은 안 기호로 시작해야 한다. 길이는 막지 않는다. 대신 칸이 길어 보이면 저장한 뒤 `길다: problem 4줄 — 결정에 필요한 것만 남길 수 있는지 본다` 같은 줄을 찍으니, 그 줄이 나오면 줄일 수 있는지 한 번 본다. problem 과 examples 가 없는 옛 카드는 화면에서 예전 꼴(detail · 상품명 · 안)로 보인다.

## 중단 · 문맥 사용량

- **끝나면 멈춤** (직원 상세 머리) — 그 세션의 지금 일이 끝나면(Stop · Failed) 「멈춤」이 되어, 이 앱은 그 세션에 지시 · 키 · 결정 답 · 보류 알림을 보내지 않는다(보내기를 누르면 「멈춘 세션이라 보내지 않았어요」). 세션은 닫거나 건드리지 않는다. 쉬는 세션에 켜면 바로 멈춤, 일하는 중이면 상세에 노란 줄 「이번 일이 끝나면 멈춰요」와 책상 딱지 「끝나면 멈춤」(좁으면 ⏸), 멈추면 빨간 줄과 딱지 「멈춤」. 「멈춤 풀기」로 푼다. 다른 세션이 CLI 로 보내는 글이나 작업 중에 미리 넣어 둔 글(대기열)은 막지 못한다. 표시는 `data/stop-after.json`.

- **■ 중단** (작업 중인 직원의 입력창 옆 + 상세 헤더) — `POST /api/interrupt {employeeId}` → Superset 호스트 서비스의 `terminal.writeInput`(raw pty 쓰기, CLI 가 쓰는 같은 서비스. `~/.superset/host/*/manifest.json` 의 127.0.0.1 endpoint·토큰을 읽기만 함)으로 ESC 한 글자. throwaway 터미널 실측: Claude Code 「Interrupted · What should Claude do instead?」, Codex 「■ Conversation interrupted」. 대상은 스냅샷에서만 찾고 체험·퇴근·작업 중 아님은 거부, `sent.log` 에 `action=interrupt`. 진행 중인 도구가 있을 때만 확인창. 입력창에서 Esc 만 눌러도 같은 중단(작업 중일 때만, 확인창 없음 · ↑ 이력 보는 중이면 첫 Esc 는 글 복원). 같은 경로로 화면 탭의 Esc/↑/↓ 키 버튼도 동작(`action=key-esc` 등).
- **문맥 게이지** — `employee.context = {usedTokens, windowTokens, pct, source, estimated, at}`. Codex: rollout `token_count` 의 `last_token_usage.total_tokens - reasoning_output_tokens` 와 `model_context_window`, Codex 와 같은 공식(12k 기준선)으로 %. Claude: 마지막 assistant `message.usage` 의 input+cache_read+cache_creation+output, 창 크기는 추정(기본 200k, 사용량이 200k 를 넘은 적이 있거나 모델/설정에 `[1m]` 이면 1M, `estimated:true`), `/clear`·compact 경계에서 초기화. 화면(`/api/screen` 응답 `context`)에서 `ctx … NN%` / `Context NN% used` 를 읽으면 그 값을 우선. 상세 헤더에 `ctx ▮▮▯▯▯ 31%`(60% 미만 초록·60~80 호박·80↑ 빨강, 툴팁에 토큰), 책상 이름표 밑 3칸 막대(60%↑만), 80%↑ 이면 입력창에 「문맥이 거의 찼어요」.

## 새 일 시키기 · 알림

- **「+ 새 일 시키기」** (상단 칩 + 아래 막대) — 모달: 부서(워크스페이스, 빈 부서 포함 · 선택한 직원의 부서가 기본) · 에이전트(Claude/Codex, 기본 Claude) · 지시문(필수, ≤ 8000자, ⌘/Ctrl+Enter 로 만들기). 제목은 에이전트가 지시를 보고 자동으로 지음. `POST /api/create {workspaceId, agent:'claude'|'codex', prompt}` → `superset agents create --local --workspace W --agent A --prompt P --json`(30초 제한) → `{ok, terminalId}`(CLI 응답의 `sessionId`). workspaceId 는 host.db 의 보관되지 않은 워크스페이스만, 체험 모드는 403, Host/Origin 검사 유지. `data/sent.log` 에 `action=create workspace=… agent=…` 와 글자 수만 기록(본문은 기록 안 함). 만들면 토스트 후 최대 30초 동안 같은 terminalId 의 직원이 스냅샷에 나타나길 기다렸다가 자동 선택·상세 열기.
- **알림** (상단 「🔔 알림 켜기」) — 누를 때만 `Notification.permission` 을 요청(자동 요청 없음). 켬/끔은 `localStorage` `ao.notify.v1`(기본 꺼짐). 연속된 SSE 스냅샷을 비교해 결재 요청(`approval` 진입) · 완료(새 Stop/보고, 보고 본문이 이미 캐시돼 있으면 앞 80자) · 확인 필요(`unknown`) · 결정 카드(새로 열림 · 급함이 됨 · 열린 카드의 바뀜, 카드당 30초 1회, 누르면 그 카드)를 브라우저 알림으로 띄움. 접속/재연결 직후 첫 스냅샷은 기준선이라 알리지 않음, id(`terminal:lastEventAt`) 중복 제거, 직원당 30초 1회, `tag` 로 반복 교체, 클릭 시 창 포커스 + 그 직원 상세(결재 요청은 결정 화면의 그 결재 카드), 체험 모드 제외. 탭 제목 `(N) 야근없는회사` 의 N = 결재 대기 + 미확인 보고 + 열린 결정(알림이 꺼져도 갱신). 「결재 소리」(WebAudio, 결재 요청에만, `ao.notify.beep.v1`, 기본 꺼짐). 차단되면 「브라우저에서 알림이 차단됨」+ 사이트 설정 안내, `Notification` 이 없는 창(Superset 안 브라우저 등)은 「이 창에서는 알림을 지원하지 않아요 — 크롬에서 열어 주세요」.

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
