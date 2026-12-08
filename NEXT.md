# 인계 (2026-12-08 · 마지막 커밋 e7b8c88)

새 세션은 이 파일 → `CONTRACT.md` → `README.md` 순서로 읽고 시작한다. 예전 인계(2026-10-27)는 git 기록에 있다(`git show 84d0b5b:NEXT.md`).

## 맡은 일 — NER 허브 세션 「ner-77」의 「agent-office 다음 단계」 2~4단계
0단계 · 카드 글 꼴 · 1단계는 끝났다(아래 완료). 남은 것은 2 → 3 → 4 순서로 하고, **단계마다 확인 → 그 단계 한 커밋 → `git push origin main` → ner-77 에 보고** 뒤 다음 단계로 간다.
보고: SendMessage 로 `ner-77` 에게 직접 — 첫 줄 `[agent-office 다음 단계] <N>단계 DONE|BLOCKED — 한 줄` + 핵심 수치(+ 찍은 화면 경로). 막히거나 사용자가 정할 것이 생기면 그 단계에서 멈추고 알린다.
공통: 사용자 실제 작업 세션에는 시험 입력을 보내지 않는다(버릴 세션을 만들어 쓰고 닫은 뒤 `terminals list` 0건 확인). 요구에 없는 화면 정리는 하지 않는다. 비밀값 · `data/` 는 커밋하지 않는다.

### 2단계 — 작은 것들
- **먼저 할 것 — 결정 화면에서 카드를 올린 세션으로 가기**(사용자 지적 2026-12-08 「여기서 이제 해당 세션으로 가는게 없어서 다시 오피스를 누르고 가야할거 같은데?」 · 화면 `data/uploads/20261208-143049-image.png` · ner-77 전달). 보고 첫 줄은 `[agent-office 다음 단계] 세션으로 가기 DONE|BLOCKED — 한 줄`.
  - 카드 상세의 메타 줄(카테고리 · 번호 · 상태 옆)에 「올린 세션: <세션 제목> →」 버튼. 대상은 그 카드의 답 받을 터미널(카드 `reply_terminal` · 없으면 맨 위 `reply_terminal`)의 직원 — 책상 딱지 「결정 N」과 같은 짝짓기(main.js `decOpenFor` 가 쓰는 `i.term === 직원 id`).
  - 누르면 결정 화면을 떠나지 않고 그 직원의 상세 패널(대화 탭)이 오른쪽에 열린다. 카드를 보면서 그 세션 대화를 읽거나 바로 말을 걸 수 있어야 한다. 화면이 좁아 나란히 못 놓으면 직원 상세로 넘어가고, 상세에 「← 결정 <번호>」로 돌아오는 길을 둔다. 쓰던 답 글은 유지한다.
  - 그 세션이 없으면(퇴근 · 교대) 버튼 대신 「올린 세션을 찾지 못함」을 작게 보인다(보내기의 찾지 못함 안내와 같은 조건).
  - 「지난 결정」의 읽기 전용 상세에도 같은 버튼(세션이 살아 있을 때만).
  - 확인: 시험 서버 + 버릴 세션으로 1600 · 640 화면 — 버튼 → 상세 패널이 열리고 카드가 그대로 보임 · 돌아오기 · 쓰던 글 유지 · 세션 없는 카드의 안내. 화면 경로를 보고에 붙인다.
  - 참고(지금 코드): 직원 상세 `#detail` 은 `#viewOffice` 의 `#stage` 안에 있고 `layout()` 이 `S.view === 'office'` 일 때만 연다. `openDetail` · `renderDetail` · `mountPanel` 이 그 자리를 전제로 한다.
- 「완료 보고」 안 읽음: 3일 넘은 안 읽은 보고는 자동으로 읽음 처리(기준일수는 상수 하나). 아래 「안 본 완료 N」 막대와 왼쪽 메뉴 배지가 같은 수를 쓴다. 읽음 상태는 localStorage `ao.acks.v1`(main.js `S.acks` · `isAcked` · `reportsList`).
- 커밋: 이미 한다(단계마다). 미커밋 정리는 0단계 전에 끝냄.

### 3단계 — 서버가 멈추지 않게
- 먼저 잰다: 스냅샷 한 번 만드는 시간(평균 · 최댓값)과 이벤트 루프 지연을 지금 세션 수에서 1분. 그다음 1초 주기 경로(pollDb · buildSnapshot · scanOrg · transcript 읽기) 안의 동기 파일 읽기 · execFileSync(ps · security)를 비동기나 캐시(mtime · 크기 같으면 다시 안 읽음)로 바꾸고, 요청 처리 중 buildSnapshot 을 다시 부르는 곳(resolveTarget · handleDecisionOpen 등)은 마지막 스냅샷을 쓴다. 어떤 읽기가 막혀도(macOS 폴더 접근 창 등) 그 조각만 옛 값으로 남고 서버는 응답한다(`lib/decisions.js` refresh 가 본보기).
- 확인: 같은 조건으로 다시 재서 전후 숫자. 화면에 보이는 값(직원 상태 · 제목 · 사용 한도)이 전후 같은지 스냅샷 json 비교(시각 필드 제외). 시험용 지연을 넣어 응답 유지 확인.

### 4단계 — 테스트와 파일 나누기
- `node --test` 자동 테스트, `npm test` 로 돈다(지금 package.json 확인): lib/decisions(읽기 · 깨진 파일 · sent/seen 겹침 · 열기 경로 검사) · transcript(숨김 · 접힘 규칙) · observer/org 상태 판정(중단됨 · 분리됨 · 휴게실) · 보내기 줄바꿈 → ` / ` · 터미널 찾지 못함. 테스트마다 코드를 일부러 틀리게 해 빨개지는지 확인하고, 되돌릴 때 `git checkout` 을 쓰지 않고 손으로 되돌린다. 보고는 「변이 N개 중 N개 잡힘」.
- `public/js/main.js`(약 1,850줄 · 400자 넘는 줄 많음)를 기능별 파일로: 결정 판 · 대화창 · 결재/선택지 상자 · 새 일/부서 · 알림 · 공용(상태 · post). 동작은 바꾸지 않는다. 나누기 전후 같은 시험 데이터에서 주요 화면(오피스 · 직원 상세 대화 · 결정 · 완료 보고 · `?demo=1` 결재 상자)을 찍어 같음을 보인다. 긴 한 줄은 나누는 김에 푼다.

## 완료 (2026-12-08, 확인한 것)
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
