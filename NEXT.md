# 인계 (2026-12-08 · 마지막 커밋 75b843d)

새 세션은 이 파일 → `CONTRACT.md` → `README.md` 순서로 읽고 시작한다. 예전 인계(2026-10-27)는 git 기록에 있다(`git show 84d0b5b:NEXT.md`).

## 맡은 일 — NER 허브 세션 「ner-77」의 「agent-office 다음 단계」 1~4단계
0단계는 끝났다(아래 완료). 1 → 2 → 3 → 4 순서로 하고, **단계마다 확인 → 그 단계 한 커밋 → `git push origin main` → ner-77 에 보고** 뒤 다음 단계로 간다.
보고: SendMessage 로 `ner-77` 에게 직접 — 첫 줄 `[agent-office 다음 단계] <N>단계 DONE|BLOCKED — 한 줄` + 핵심 수치(+ 찍은 화면 경로). 막히거나 사용자가 정할 것이 생기면 그 단계에서 멈추고 알린다.
공통: 사용자 실제 작업 세션에는 시험 입력을 보내지 않는다(버릴 세션을 만들어 쓰고 닫은 뒤 `terminals list` 0건 확인). 요구에 없는 화면 정리는 하지 않는다. 비밀값 · `data/` 는 커밋하지 않는다.

### 1단계 — 결정을 매일 쓰는 흐름으로
- 첫 화면: 왼쪽 메뉴에 「결정」(열린 수 배지)을 「오피스」 위에 둔다. 열린 카드가 있으면 앱을 열 때 그 화면이 먼저 뜬다(없으면 오피스). 지금 대기 창(#modal) 안의 두 칸 결정 화면(renderDecisions · decDetail · decItem · wireDecisions, `public/js/main.js`)을 팝업이 아니라 본문 자리(`#viewReports` 같은 view)에 그린다. 화이트보드 「결정 대기」와 책상 「결정 N」 · 직원 상세 「결정 N」 버튼은 그 화면으로 간다. 대기 창의 「결정」 칸은 없앤다(한 곳만).
- 알림: 새 열린 카드 · 급함 카드 · 열린 카드의 changed 갱신 때 브라우저 알림. 지금 「알림 켜기」와 30초 묶음 규칙 그대로, 누르면 그 카드가 열림, 처음 연결된 순간의 상태는 알리지 않음. 탭 제목 `(N)` 에 열린 결정 수를 더한다. 급함 소리는 넣지 않는다.
- 바뀜 경고: 사용자가 그 카드에 답을 쓰기 시작한 뒤 changed.at 이나 안 · 추천 · 정할 것이 바뀌면 입력칸 위에 「쓰는 동안 바뀌었어요 — 안 ⓒ 추가 · 추천 바뀜」, 보내기를 누르면 한 번 확인(「그래도 보내기」 · 「다시 보기」). 쓰던 글은 지우지 않는다.
- 답한 뒤 흐름: 보내면 다음 열린 카드로(급함 → 목록 순, 없으면 「모두 답했어요」). 키보드: 입력칸 밖에서 a/b/c… = 그 안 기호 넣고 입력칸으로, j/k 또는 ↑↓ = 카드 이동, Enter = 입력칸으로. 입력칸 안은 지금 그대로(Enter 보내기 · Shift+Enter 줄바꿈). 도움말(가이드, main.js `gsec`)에 한 줄.
- 지난 결정 보기: 「전달됨 · 끝」 카드를 부서 · 카테고리로 걸러 보고 글자로 찾는 칸(정할 것 · detail · 대화에서 찾음). 카드 상세는 지금 상세를 읽기 전용으로.
- 확인: 시험 서버와 시험 json 으로 640 · 1600 화면 + 알림 발생 조건(새 카드 · 급함 · changed) 각 1회 · 쓰는 중 changed 를 올렸을 때 경고와 확인 · 보낸 뒤 다음 카드 · 키 a/j/k · 찾기.

### 2단계 — 작은 것들
- 「완료 보고」 안 읽음: 3일 넘은 안 읽은 보고는 자동으로 읽음 처리(기준일수는 상수 하나). 아래 「안 본 완료 N」 막대와 왼쪽 메뉴 배지가 같은 수를 쓴다. 읽음 상태는 localStorage `ao.acks.v1`(main.js `S.acks` · `isAcked` · `reportsList`).
- 커밋: 이미 한다(단계마다). 미커밋 정리는 0단계 전에 끝냄.

### 3단계 — 서버가 멈추지 않게
- 먼저 잰다: 스냅샷 한 번 만드는 시간(평균 · 최댓값)과 이벤트 루프 지연을 지금 세션 수에서 1분. 그다음 1초 주기 경로(pollDb · buildSnapshot · scanOrg · transcript 읽기) 안의 동기 파일 읽기 · execFileSync(ps · security)를 비동기나 캐시(mtime · 크기 같으면 다시 안 읽음)로 바꾸고, 요청 처리 중 buildSnapshot 을 다시 부르는 곳(resolveTarget · handleDecisionOpen 등)은 마지막 스냅샷을 쓴다. 어떤 읽기가 막혀도(macOS 폴더 접근 창 등) 그 조각만 옛 값으로 남고 서버는 응답한다(`lib/decisions.js` refresh 가 본보기).
- 확인: 같은 조건으로 다시 재서 전후 숫자. 화면에 보이는 값(직원 상태 · 제목 · 사용 한도)이 전후 같은지 스냅샷 json 비교(시각 필드 제외). 시험용 지연을 넣어 응답 유지 확인.

### 4단계 — 테스트와 파일 나누기
- `node --test` 자동 테스트, `npm test` 로 돈다(지금 package.json 확인): lib/decisions(읽기 · 깨진 파일 · sent/seen 겹침 · 열기 경로 검사) · transcript(숨김 · 접힘 규칙) · observer/org 상태 판정(중단됨 · 분리됨 · 휴게실) · 보내기 줄바꿈 → ` / ` · 터미널 찾지 못함. 테스트마다 코드를 일부러 틀리게 해 빨개지는지 확인하고, 되돌릴 때 `git checkout` 을 쓰지 않고 손으로 되돌린다. 보고는 「변이 N개 중 N개 잡힘」.
- `public/js/main.js`(약 1,850줄 · 400자 넘는 줄 많음)를 기능별 파일로: 결정 판 · 대화창 · 결재/선택지 상자 · 새 일/부서 · 알림 · 공용(상태 · post). 동작은 바꾸지 않는다. 나누기 전후 같은 시험 데이터에서 주요 화면(오피스 · 직원 상세 대화 · 결정 · 완료 보고 · `?demo=1` 결재 상자)을 찍어 같음을 보인다. 긴 한 줄은 나누는 김에 푼다.

## 완료 (2026-12-08, 확인한 것)
- 미커밋 수정 8커밋으로 나눠 push(19dabbc … 0103b8d): 개인 층 인식 · agy/OpenCode · 새 일 모델/effort · 인턴 · 대화창 접기/따라가기 · Esc 중단 표시 · 휴게실 부서별 자리 · 결정 판과 화이트보드 정리.
- 0단계(75b843d): 카드 파일 `data/decisions.json`(옛 `~/Desktop/connect_wave/.agent_workspace/NER/결정대기_카드.json` 은 `.옮김_20261208` 로 이름만 바꿈 · 옮길 때 두 파일 동일 · 16장). 정본 도구 `tools/decision_cards.py` + `tools/tests/`(pytest 36 통과 · 새 규칙 변이 3개 중 3개 잡힘). 옛 자리 도구는 정본을 exec 해서 `check` exit 0. queue 없으면 카테고리 검사 건너뜀, who 는 아무 세션 이름. 검수 파일 열기 허용 = 층 경로 · 직원 worktree(HOME 아래 2단계 이상) + `~/Desktop/connect_wave/.agent_workspace/`. README 「내 프로젝트 세션이 사용자에게 물을 때」 절(예시를 임시 파일로 실제 실행해 확인).

## 자산 · 시험 방법
- 서버: launchd `com.kyeonghyun.agent-office`(4777). 다시 켜기 `launchctl kickstart -k gui/$(id -u)/com.kyeonghyun.agent-office`. 버전 = git HEAD + public/ 해시라 다시 켜면 열린 화면이 저절로 새로 고쳐진다.
- 시험 서버: `PORT=4799 DECISIONS_FILE=<시험 json> DECISIONS_SENT=<...> DECISIONS_SEEN=<...> node server.js`(직원 목록은 실제 Paradev 그대로). 끝나면 PID 로 kill(pkill 은 hook 이 막음).
- 화면 시험: 헤드리스 Chrome `--headless=new --remote-debugging-port=<포트> --user-data-dir=<새 폴더>` + Node 내장 WebSocket 으로 CDP(Runtime.evaluate · Input.insertText · Emulation.setDeviceMetricsOverride · Page.captureScreenshot). 새 프로필은 사용법 창이 먼저 떠서 `#guideClose` 를 눌러야 한다. 본보기 스크립트는 지난 세션 scratchpad 에 있었지만 사라질 수 있으니 새로 쓴다.
- 버릴 세션: `~/.paradev/bin/paradev agents create --local --workspace <ws> --agent claude --model haiku --prompt "시험용 버릴 세션입니다. 아무 작업도 하지 말고 '대기'라고만 답하세요." --json` → sessionId. 화면 읽기 `terminals read --local --workspace <ws> --terminal <id>`, 닫기 `terminals close …`, 확인 `terminals list --local --workspace <ws> | grep -c <id>` = 0.
- 사용자 Chrome 에는 탭을 띄우지 않는다. .html 검수 파일은 `open -a "ego lite"`.

## 함정
- launchd node 가 ~/Desktop 을 처음 읽으면 macOS 권한 창을 기다리며 동기 읽기가 서버 전체를 멈춘다(3분 멈춘 적 있음). 1초 주기 경로에 동기 fs 를 새로 넣지 않는다.
- 한국어 IME: 조합 중(compositionstart~end)에는 다시 그리지 않는다(`S.decComposing` · `S.decHeld`).
- 결정 판 다시 그리기는 html 문자열이 같으면 건너뛰고, 다를 때 입력 글 · 포커스 · 선택 범위 · 목록/상세 스크롤을 복원한다. 카드별 쓰던 글은 `S.drafts` 의 `dec:<id>`.
- 「찾지 못했어요」 안내 문구는 그대로 둔다(허브 지시).
