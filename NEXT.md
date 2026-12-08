# 인계 (2026-12-08)

새 세션은 이 파일 → `CONTRACT.md` → `README.md` 순서로 읽고 시작한다. 예전 인계(2026-10-27)는 git 기록에 있다(`git show 84d0b5b:NEXT.md`).

## 맡은 일 — NER 허브 세션 「ner-77」의 「agent-office 다음 단계」 2~4단계
0단계 · 카드 글 꼴 · 1단계는 끝났다(아래 완료). 남은 것은 2 → 3 → 4 순서로 하고, **단계마다 확인 → 그 단계 한 커밋 → `git push origin main` → ner-77 에 보고** 뒤 다음 단계로 간다.
보고: SendMessage 로 `ner-77` 에게 직접 — 첫 줄 `[agent-office 다음 단계] <N>단계 DONE|BLOCKED — 한 줄` + 핵심 수치(+ 찍은 화면 경로). 막히거나 사용자가 정할 것이 생기면 그 단계에서 멈추고 알린다.
공통: 사용자 실제 작업 세션에는 시험 입력을 보내지 않는다(버릴 세션을 만들어 쓰고 닫은 뒤 `terminals list` 0건 확인). 요구에 없는 화면 정리는 하지 않는다. 비밀값 · `data/` 는 커밋하지 않는다.

### 2단계 — 작은 것들
- **다음에 바로 할 것 — 완료 보고 수 세는 법**(결정 카드 R1 답 2026-12-08 「ⓐ」 = 직원 수로 맞춤 · 시간 기준 없음 · 3일 상수는 넣지 않는다). 아직 코드 안 고침. 할 일: 보고는 「지금 어떤 직원(퇴근 아님 · lastEventType Stop)의 최신 보고 `${e.id}:${e.lastEventAt}`」일 때만 안 봄으로 치고 그 밖(같은 세션의 지난 보고 · 다시 일하는 세션 · 떠난 세션)은 읽은 것으로 친다 — main.js `isAcked` 한 곳에서(S.data 단위로 최신 보고 id 집합을 캐시). 그러면 메뉴 배지 · 탭 제목 (N)(`unackedCount`) = 아래 막대(office.js `describe(i).kind === 'done'`, 필터를 걸면 보이는 직원만) = 보고함의 안 봄 수가 같은 수가 된다. 지난 보고 줄의 「안 봄으로 되돌리기」 칩은 눌러도 안 바뀌니 title 을 「새 보고가 와서 읽은 것으로 침」으로 바꾸거나 끈다. 확인(시험 서버 · 한 번의 evaluate 로 같이 읽기): 배지 = 막대 = 보고함 안 봄 수, 봤음 표시하면 셋이 같이 줄어듦. 끝나면 `python3 tools/decision_cards.py status --id R1 --status 끝` 으로 카드를 닫고 ner-77 에 `[agent-office 다음 단계] 2단계 DONE` 보고. 실측(14:50): 막대 8 대 배지 200, 서버는 보고를 24시간 · 최신 200건만 준다(`lib/observer.js`).
- 커밋: 이미 한다(단계마다). 미커밋 정리는 0단계 전에 끝냄.

### 3단계 — 서버가 멈추지 않게
- 「전」 측정 끝(코드는 아직 안 고침): `data/test-kit/perf.mjs 60 <out.json>`(서버의 1초 일을 HTTP 없이 60번 · 결과 `data/test-kit/perf-before.json`). 직원 26 · transcript 118개에서 한 틱 평균 133ms · 최대 2,170ms(pollDb 평균 63 · 최대 1,099 / buildSnapshot 40 · 548 / decisionsView 25 · 546 / stringify+hash 6 · 173), 이벤트 루프 지연 평균 7ms · p99 35ms · 최대 2,177ms. 고칠 곳으로 본 것: pollDb 의 `resolveSafe`(transcript 마다 realpathSync 2번 + statSync) · `readRows`(host.db 를 매초 다시 엶 — mtime · 크기 같으면 건너뛰기) · buildSnapshot 의 `detachedState`(매번 256KB 동기 읽기) · `senderOf` 의 execFileSync ps · `agyInterns` 의 readFileSync · `settingsSay1M` · decisionsView 의 `readSent` · `readJson(SEEN)`(매 스냅샷 동기 읽기) · server.js 의 `security` execFileSync(5초 제한) · 요청마다 buildSnapshot 을 다시 부르는 6곳(resolveTarget · handleDecisionOpen · handleEmployee · usage · 678 · 745 줄).
- 먼저 잰다: 스냅샷 한 번 만드는 시간(평균 · 최댓값)과 이벤트 루프 지연을 지금 세션 수에서 1분. 그다음 1초 주기 경로(pollDb · buildSnapshot · scanOrg · transcript 읽기) 안의 동기 파일 읽기 · execFileSync(ps · security)를 비동기나 캐시(mtime · 크기 같으면 다시 안 읽음)로 바꾸고, 요청 처리 중 buildSnapshot 을 다시 부르는 곳(resolveTarget · handleDecisionOpen 등)은 마지막 스냅샷을 쓴다. 어떤 읽기가 막혀도(macOS 폴더 접근 창 등) 그 조각만 옛 값으로 남고 서버는 응답한다(`lib/decisions.js` refresh 가 본보기).
- 확인: 같은 조건으로 다시 재서 전후 숫자. 화면에 보이는 값(직원 상태 · 제목 · 사용 한도)이 전후 같은지 스냅샷 json 비교(시각 필드 제외). 시험용 지연을 넣어 응답 유지 확인.

### 4단계 — 테스트와 파일 나누기
- `node --test` 자동 테스트, `npm test` 로 돈다(지금 package.json 확인): lib/decisions(읽기 · 깨진 파일 · sent/seen 겹침 · 열기 경로 검사) · transcript(숨김 · 접힘 규칙) · observer/org 상태 판정(중단됨 · 분리됨 · 휴게실) · 보내기 줄바꿈 → ` / ` · 터미널 찾지 못함. 테스트마다 코드를 일부러 틀리게 해 빨개지는지 확인하고, 되돌릴 때 `git checkout` 을 쓰지 않고 손으로 되돌린다. 보고는 「변이 N개 중 N개 잡힘」.
- `public/js/main.js`(약 1,850줄 · 400자 넘는 줄 많음)를 기능별 파일로: 결정 판 · 대화창 · 결재/선택지 상자 · 새 일/부서 · 알림 · 공용(상태 · post). 동작은 바꾸지 않는다. 나누기 전후 같은 시험 데이터에서 주요 화면(오피스 · 직원 상세 대화 · 결정 · 완료 보고 · `?demo=1` 결재 상자)을 찍어 같음을 보인다. 긴 한 줄은 나누는 김에 푼다.

## 완료 (2026-12-08, 확인한 것)
- 세션으로 가기(2단계 맨 위 · 사용자 지적 2026-12-08): 카드 메타 줄 「올린 세션: <제목> →」 → 직원 상세 `#detail` 을 `#main.decside` 로 옮겨 카드 오른쪽에 연다(`S.decSide` · `layout()` · `openDecPoster`). 본문 폭 800px 아래면 오피스 상세로 넘어가고 「← 결정 <번호>」(`S.decReturn` · `backToDecision`). 세션 없으면 「올린 세션을 찾지 못함」, 「지난 결정」은 살아 있을 때만 버튼. 결정 화면의 한 칸 배치는 창 폭 media 가 아니라 `#viewDecisions[data-narrow]`(화면 폭 728px 이하 · `fitDecBox` 가 붙임). 상품명 원문 상자는 예시와 같은 줄을 뺀다(ner-77 요청). 시험 `data/test-kit/t_goto.mjs`(카드 폴더 `t2/` · 화면 `shots2/`) 33항목 중 33 통과, 1단계 시험 47 중 47 통과.
- 답 칸 올리기(사용자 지적 2026-12-08 · ner-77 전달): 결정 답 칸에 붙여넣기 · 끌어다 놓기 · 「📎 파일」(같은 `uploadFiles`). 답 칸은 자주 다시 그려져서 요소를 붙잡지 않고 `decUploader(id)` 가 그때 화면의 답 칸과 `S.drafts` 에 쓴다(진행 · 오류 글은 `S.decUp`). 문서 drop 은 `dropTarget(ev.target)` — 결정 화면이면 답 칸, 옆 세션 패널 위면 그 입력창. 시험 `data/test-kit/t_upload.mjs`(카드 폴더 `t2/`) 17항목 중 17 통과, 세션으로 가기 33 · 1단계 47 다시 통과.
- `edit --clear-names`(432d6bb · ner-77 이 넣음): 상품명 원문을 모두 비움, pytest 42 통과.
- 카드 글 꼴(6400833 · ner-77 이 전한 사용자 추가 지시): 카드에 `problem` · `examples[{name,now,want,why}]` · 안별 `effect`. 상세 순서 = 정할 것 → 뭐가 문제인지 → 예시 → 어떻게 할지 → 검수 파일 → detail(「더 보기」) → 주고받은 말, 두 칸이 없는 옛 카드는 예전 꼴. 도구는 꼴만 거절하고 길이는 저장 뒤 「길다」 줄만 찍는다(`LONG` 상수). pytest 41 통과 · 변이 15개 중 15개 잡힘 · 실제 카드 파일 check exit 0.
- 1단계(e7b8c88): 결정 판이 본문 `#viewDecisions`(메뉴 「결정」 + 배지, 열린 카드가 있으면 첫 화면). 대기 창의 「결정」 칸 없음. 알림(새 카드 · 급함 · changed, 카드당 30초) · 탭 제목 · 쓰는 동안 바뀜 경고와 보내기 확인 · 보낸 뒤 다음 카드 · 키 a b c / j k / Enter · 「지난 결정」(부서 · 카테고리 · 글 찾기 · 읽기 전용). 시험 47항목 중 47 통과, 화면은 `data/shots-step1/`.
- ner-77 에 알렸고 아직 답 없는 것: 사용자 전역 `~/.claude/CLAUDE.md` 의 결정 카드 줄이 옛 꼴(90자 · `--detail "지금 상황…"`)이라 그대로 쓰면 add 가 거절된다. 전역 파일은 이 일에서 고치지 않는다.
- 미커밋 수정 8커밋으로 나눠 push(19dabbc … 0103b8d): 개인 층 인식 · agy/OpenCode · 새 일 모델/effort · 인턴 · 대화창 접기/따라가기 · Esc 중단 표시 · 휴게실 부서별 자리 · 결정 판과 화이트보드 정리.
- 0단계(75b843d): 카드 파일 `data/decisions.json`(옛 `~/Desktop/connect_wave/.agent_workspace/NER/결정대기_카드.json` 은 `.옮김_20261208` 로 이름만 바꿈 · 옮길 때 두 파일 동일 · 16장). 정본 도구 `tools/decision_cards.py` + `tools/tests/`(pytest 36 통과 · 새 규칙 변이 3개 중 3개 잡힘). 옛 자리 도구는 정본을 exec 해서 `check` exit 0. queue 없으면 카테고리 검사 건너뜀, who 는 아무 세션 이름. 검수 파일 열기 허용 = 층 경로 · 직원 worktree(HOME 아래 2단계 이상) + `~/Desktop/connect_wave/.agent_workspace/`. README 「내 프로젝트 세션이 사용자에게 물을 때」 절(예시를 임시 파일로 실제 실행해 확인).

## 자산 · 시험 방법
- 서버: launchd `com.kyeonghyun.agent-office`(4777). 다시 켜기 `launchctl kickstart -k gui/$(id -u)/com.kyeonghyun.agent-office`. 버전 = git HEAD + public/ 해시라 다시 켜면 열린 화면이 저절로 새로 고쳐진다.
- 시험 서버: `PORT=4799 DECISIONS_FILE=<시험 json> DECISIONS_SENT=<...> DECISIONS_SEEN=<...> node server.js`(직원 목록은 실제 Paradev 그대로). 끝나면 PID 로 kill(pkill 은 hook 이 막음).
- 화면 시험: 헤드리스 Chrome `--headless=new --remote-debugging-port=<포트> --user-data-dir=<새 폴더>` + Node 내장 WebSocket 으로 CDP(Runtime.evaluate · Input.insertText · Emulation.setDeviceMetricsOverride · Page.captureScreenshot). 새 프로필은 사용법 창이 먼저 떠서 `#guideClose` 를 눌러야 한다. 본보기 스크립트는 지난 세션 scratchpad 에 있었지만 사라질 수 있으니 새로 쓴다.
- 버릴 세션: `~/.paradev/bin/paradev agents create --local --workspace <ws> --agent claude --model haiku --prompt "시험용 버릴 세션입니다. 아무 작업도 하지 말고 '대기'라고만 답하세요." --json` → sessionId. 화면 읽기 `terminals read --local --workspace <ws> --terminal <id>`, 닫기 `terminals close …`, 확인 `terminals list --local --workspace <ws> | grep -c <id>` = 0.
- 화면 시험 도구(git 제외 · 지워져도 다시 쓰면 됨): `data/test-kit/` 의 `cdp.mjs`(헤드리스 Chrome 드라이버 — launch · ev · key · type · shot · size) · `mkcards2.sh <절대 폴더> <버릴 세션 id>`(시험 카드 열린 3 + 닫힌 3) · `t_step1.mjs <버릴 세션 id>`(1단계 47항목 — 같은 폴더의 `t1/` 을 카드 폴더로 쓰고 `shots/` 에 찍으니 두 폴더를 먼저 만든다. 시험 서버는 `PORT=4799 DECISIONS_FILE=<…>/t1/cards.json DECISIONS_SENT=<…>/t1/sent.json DECISIONS_SEEN=<…>/t1/seen.json node server.js`) · `mutate_cards.py`(카드 도구 변이 시험 — 저장소 폴더에서 실행, 3~4분). 브라우저 알림은 가짜 `Notification` 클래스를 심어 센다(t_step1.mjs 의 INIT).
- 2단계 화면 시험(같은 `data/test-kit/`, 시험 서버는 `t2/` 를 카드 폴더로): `mkcards_goto.sh <…>/t2 <버릴 세션 id>`(시험 카드 + 예시와 겹치는 상품명 · 세션 없는 카드) → `t_goto.mjs <id>`(세션으로 가기 33항목) · `t_upload.mjs <id>`(답 칸 올리기 17항목 — N1 에 답을 보내니 다시 돌릴 때는 카드를 새로 만든다 · `SUPERSET_WORKSPACE_ID` 필요). 헤드리스 Chrome 은 창 크기를 바꿔도 resize 이벤트를 늦게 주는 때가 있어 시험이 기다렸다가 없으면 직접 쏜다. t_step1 은 도는 사이 실제 세션의 「완료」 알림이 끼면 알림 수 2항목이 빨개진다(다시 돌리면 통과).
- 버릴 세션은 이 세션 워크스페이스(`$SUPERSET_WORKSPACE_ID`)에 만들면 된다. 답 받을 터미널로 쓰려면 카드의 `--reply-terminal` 에 그 sessionId 를 준다.
- 사용자 Chrome 에는 탭을 띄우지 않는다. .html 검수 파일은 `open -a "ego lite"`.

## 함정
- launchd node 가 ~/Desktop 을 처음 읽으면 macOS 권한 창을 기다리며 동기 읽기가 서버 전체를 멈춘다(3분 멈춘 적 있음). 1초 주기 경로에 동기 fs 를 새로 넣지 않는다.
- 한국어 IME: 조합 중(compositionstart~end)에는 다시 그리지 않는다(`S.decComposing` · `S.decHeld`).
- 결정 판 다시 그리기는 html 문자열이 같으면 건너뛰고, 다를 때 입력 글 · 포커스 · 선택 범위 · 목록/상세 스크롤을 복원한다. 카드별 쓰던 글은 `S.drafts` 의 `dec:<id>`.
- 「찾지 못했어요」 안내 문구는 그대로 둔다(허브 지시).
- CSS 클래스 이름 `.main` 은 본문 틀이 쓴다(패딩이 붙음). 새 클래스에 `main` 을 쓰지 않는다(카드 소제목은 `.dsec.dkey`).
- zsh 는 변수에 담은 명령을 낱말로 쪼개지 않는다(`$T add …` 실패). 시험 명령은 bash 스크립트나 함수로 쓴다. 상대 경로를 스크립트에 넘기면 저장소 안에 시험 파일이 생기니 절대 경로만 쓴다.
- 실제 호스트라 완료 보고 · 결재 수가 시험 중에도 바뀐다. 수를 비교할 때는 한 번의 evaluate 로 같이 읽는다.
- 4단계에서 main.js 를 나눌 때: 결정 화면 코드는 `// ================= 「결정」 view =================` 부터 `function closeModal()` 앞까지 한 덩어리다(이미 긴 줄을 풀어 둠). 알림(`notifyDiff`)이 `decIsOpen` · `openDecisions` 를 쓴다.
