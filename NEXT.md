# 인계 (2026-10-27 · 마지막 커밋 277e753)

새 세션은 이 파일 → `CONTRACT.md`(규칙·데이터 출처·API) → `README.md`(사용법) 순서로 읽고 시작한다.

## 완료 (이 세션에서 확인한 것)
- 저장소: GitHub 비공개 `khyun8072/agent-office`, `main`, 원격과 같음. 서버는 이 Mac의 launchd `com.kyeonghyun.agent-office`(포트 4777). 정적 파일은 매번 다시 읽어서 프런트 수정은 새로고침만 하면 되고, 서버 코드(`server.js`, `lib/`)를 고치면 `launchctl kickstart -k gui/$(id -u)/com.kyeonghyun.agent-office`.
- 다른 컴퓨터: `./install.sh [--with-statusline] [--auto-update]`. 자동 업데이트는 15분마다 ff-only pull 후 서버를 다시 켜고, 열린 화면은 버전이 바뀌면 스스로 새로고침함(`tools/update.sh`, `data/update.log`). 노트북 설치는 사용자가 확인함(2026-10-26).
- 빨라진 경로: 화면 읽기는 host-service `terminal.snapshot`(~2ms), 글 보내기는 `terminal.send`, 키는 `terminal.writeInput`. 실패하면 `superset` CLI로 돌아감. 모두 Superset 비공식 경로.
- 대화창: 다른 세션이 보낸 메시지는 기본으로 접혀 「▸ ↘ 이름 세션이 보낸 메시지 · 펼치기」 한 줄만 보이고 누르면 본문이 펼쳐짐(2026-10-27, `.peerhd`), `<pasted_content>`·`[Image #N]` 정리, 「전송됨」은 순서로 짝지음, 읽던 메시지 위치 고정.
- 결재 상자(2026-10-26): Claude 권한 창을 풀어서 보여 줌 — 종류(명령 실행·새 파일 만들기·파일 고치기…)·파일 경로·Claude 설명·명령/내용·질문 번역, 버튼마다 한국어 뜻 + 작은 영어 원문. 터미널 원문은 맨 아래 접힘. `parseDialog`/`optionKo`(main.js). 실제 Bash·Write 창으로 확인, 결재 대기 목록에서 「4. 거절」 한 번 클릭으로 바로 거절됨.
- 선택지 상자: 번호 메뉴·확인 창·`/effort` 슬라이더를 읽어 버튼으로 보여 줌. 메뉴 맨 아래 키 안내(Enter/s/←→/Space/Ctrl+?)가 버튼이 되고, 상자에 초점이 있으면 방향키가 메뉴로 감. `/config`·`/resume`은 검색어 칸이 생김. `/` 치면 명령 + 내 스킬·플러그인 스킬 추천.
- 사무실: 30분 넘게 대기(Attached는 활동으로 안 침)인 팀원은 휴게실로 감. 휴게실은 폭의 약 30%까지만 쓰고, 넘치면 휴게실 캐릭터를 작게 그림. 팀장(★) = 24시간 안에 `superset agents create|terminals send`로 일을 시켰거나, DONE/BLOCKED 보고를 받았거나, 「[… 지시]」 메시지를 보낸 세션. 지금 팀장은 NER 보고 허브 세션(=ner-c0), NER-night, NER-supervise.
- 부서: 「+ 새 부서」(프로젝트 층이면 브랜치 worktree, 개인 작업이면 세션 폴더), 「부서 지우기…」(커밋 안 된 파일·원격에 없는 브랜치를 먼저 보여 주고, 일하는 세션이 있으면 거부). 「+ 터미널」로 일반 터미널을 앱 안에서 씀.
- 부서 자리 고정(2026-10-26): 층 안 부서 순서 = 워크스페이스 생성 시각(`workspaces.created_at`) → 이름. 지시 관계로는 안 바뀜, 화살표는 왼쪽·오른쪽 어느 쪽으로든 그림(`layout.js`). 폭은 인원에 따라 여전히 변함.
- `/clear` 후(2026-10-26): 같은 터미널에 새 대화 파일이 붙어도 이전 AI 제목·휴게실 타이머·지시 기록을 이어받음(`org.js` scanOrg). 새 제목이 생기면 그걸로 바뀜. 서버를 다시 켜면 이어받을 이전 정보가 없어 「Claude Code」로 보일 수 있음.
- Esc 중단(2026-10-26): 대화 기록의 `[Request interrupted by user` / Codex `turn_aborted` 시각이 마지막 Start 이후면 서버가 idle + 「중단됨」으로 바꿈(앱 밖 Superset에서 눌러도). 다음 지시의 Start 가 오면 다시 작업 중.
- 설정 창(2026-10-26): `/usage`·`/status`·`/config` 의 전체 화면 설정 창(탭 줄 `Settings Status Config Usage`)을 「설정 창」 상자로 보여 줌(←→ 탭, ↑↓, Esc 닫기). 상세가 열려 있으면 화면을 ~2.8초마다 읽어 Superset 에서 연 메뉴도 뜸.
- 선택지·결재·설정 창 상자는 상세 패널의 입력창 바로 위(2026-10-26). `/`로 시작하는 명령을 보내면 「작업 중..」을 기다리지 않음(Start/Stop 이 안 오는 명령이 있어서).
- 「분리됨」 세션(2026-10-26): Superset이 살아 있는 세션을 `end_reason='detached'`로 끝냄 처리하는 경우가 있음(그 세션이 터미널에서 `codex`를 실행한 직후 관찰). 터미널이 열려 있으면 대화 파일 끝의 마지막 시각 기록으로 상태를 정함 — 턴 종료 기록(turn_duration·stop_hook_summary·away_summary)이면 대기, 아니면 작업 중, 하루 넘으면 뺌(`observer.js` detachedState). 파일 수정 시각만 보면 안 됨: Claude가 턴이 끝난 뒤에도 파일 끝에 메타 정보를 덧붙임.
- 대화창에서 `<task-notification>`(백그라운드 작업 완료 알림) 숨김(`transcript.js`).
- 사이드바: 사용 한도(Claude 5시간·주간·오늘 +%p, Codex), 부서·층 탭, 열린 터미널.

## 자산
- 코드: `server.js`, `lib/{observer,org,transcript,screen,store,util,demo}.js`, `public/js/{main,office,layout,pixelart,md}.js`, `public/app.css`
- 설치: `install.sh`, `tools/agent-office.plist.template`, `tools/agent-office-update.plist.template`, `tools/update.sh`, `tools/statusline.mjs`
- 앱 데이터(git 제외): `data/` — `sent.log`(본문 없음), `shells.json`, `uploads/`(7일 뒤 삭제), `reports-seen.json`, `projects.json`, `departments.json`

## 다음 (사용자가 요청하면)
- **UI 새 판 (`ui-floorplan` 브랜치, 사용자 합의 2026-10-27, 그림 교체 끝남 · `main` 합치기는 사용자 결정 대기)**: 픽셀 사무실이 「너무 스타듀밸리 같다」는 의견 → 그림체만 평면도 스타일로 바꾼 판. 시안 = `art/floorplan-mockup.html`(시안 2: 사람마다 이름 색 아바타 + 상태 점·라벨·왼쪽 색 막대, 휴게실은 이름·쉰 시간 카드).
  - 규칙: 기능·배치는 그대로, 바꾸는 건 `public/`(그림·CSS)뿐. 지금처럼 **한 화면에 모든 세션**이 들어와야 함(시안 카드보다 작고 촘촘하게). 휴게실도 이름이 보이게.
  - `main`(4777, 노트북 자동 업데이트)은 그대로 둠. 서버·`lib/` 수정은 `main`에서 하고 이 브랜치로 `git merge main`.
  - 작업 폴더 `~/agent-office-ui`(git worktree). 띄우기: `PORT=4778 node server.js`. `data/`는 폴더마다 따로라 부서·읽음 기록이 비어 있음 — 필요하면 `~/agent-office/data/departments.json` 복사.
- desktop-training 부서 정리: 사용자가 지우기로 했지만, 커밋 안 된 `06_학습-모델비교/deploy/DELIVERY.md`와 원격에 없는 브랜치 `model_training`이 있어 앱에서 경고만 확인하고 지우지 않음. 사용자가 직접 「부서 지우기…」로 지우기로 함.
- 확인 못 한 것: 새 메시지가 도착하는 순간 대화창이 위로 튀지 않는지(b46d8a7). 결재 상자는 Edit(diff)·Fetch·MCP 창 실물로는 아직 안 봄 — 종류 이름이 표에 없으면 영어 제목 그대로 나옴.

- ui-floorplan 진행(2026-10-27, 최신 `88e4809`): 픽셀 그림 제거, 평면 카드 + 첫 글자 아바타. `layout.js` 는 `main` 과 같음(사용자 요청 「기존처럼 크기」). 아바타는 Claude 주황 네모 · Codex 파란 동그라미. 4778 포트에서 확인(재부팅하면 꺼짐: `cd ~/agent-office-ui && PORT=4778 nohup node server.js &`). 남은 확인: 결재 상자 실물, 패널 열면 0.49배로 줄어듦(원래 판 0.54배).

## 함정
- 사용자의 실제 작업 세션에는 시험 입력을 보내지 않는다. 시험은 /doctor 워크스페이스(`731a2280-fd84-42d6-8649-d680ecb8c075`)에 `/api/create`로 임시 세션을 만들어 하고 끝나면 `/api/close`로 닫는다.
- 시험 세션은 기본이 bypass 모드라 결재 창이 안 뜸 → Shift+Tab(`\x1b[Z`, host-service writeInput)으로 「manual mode」까지 돌린 뒤 시킨다.
- `/model` 메뉴에서 숫자나 Enter는 새 세션 기본값까지 바꾼다. 시험은 `s`(이 세션에만)나 Esc로 한다.
- `~/Library/LaunchAgents`에 쓰는 것은 권한 분류기가 막는다. 이 Mac에서 `install.sh`를 돌리면 지금 서비스를 덮어쓰므로 돌리지 않는다.
- `terminals read` 화면 텍스트로는 Claude 입력줄의 회색 추천 문구와 진짜 남은 글을 구분할 수 없다(그래서 보내기 전 Ctrl+U로 비움).
- 서버를 다시 켠 직후 1~3초는 `/api/state`의 직원 목록이 비어 있다.
