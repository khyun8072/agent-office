# 야근없는회사 (Agent Office) — 설계 계약

Superset에서 도는 Claude Code·Codex 세션을 픽셀 사무실의 직원으로 보여 주고, 그 세션에 일을 시키는 로컬 웹앱.
원래 요구사항은 `SPEC.md`, 사용법은 `README.md`. 이 문서는 **지켜야 할 규칙과 데이터·API 계약**만 적는다.

## 지켜야 할 규칙
- 의존성 없음. Node 22.5+ 내장 모듈만(`node:http`, `node:sqlite`, `node:fs`, `node:child_process`). npm 설치·번들러 없음.
- 서버는 **127.0.0.1에만** 연다. Host·Origin 검사. 밖으로 나가는 네트워크 없음. **관측을 위한 모델 호출 0회**(화면에 표시).
- 앱 밖의 파일은 **읽기만** 한다. `host.db`는 `{ readOnly: true }`. Superset·Claude·Codex 설정·기록을 바꾸지 않는다.
  예외는 사용자가 누른 동작뿐: 세션에 입력 보내기, 새 세션·워크스페이스·터미널 만들기, 닫기, 중단(Esc), 결정 카드의 검수 파일 열기(macOS `open`), 결정 카드 보류 · 다시 꺼내기 · 닫기 · 다시 열기(카드 파일에서 그 카드만 고침).
  `install.sh --with-statusline`만 Claude `settings.json`에 상태줄 한 항목을 넣는다(백업 후, 기존 상태줄이 있으면 그대로 둠).
- 앱이 쓰는 파일은 `data/`(git 제외)에만: `projects.json`, `departments.json`, `reports-seen.json`, `shells.json`,
  `sent.log`(시각·대상·글자 수·성공 여부만, **본문 없음**), `uploads/`(7일 뒤 자동 삭제), `server.log`,
  `decisions-seen.json`(결정 카드 id → 이 앱에서 마지막으로 연 시각, 「바뀜」 딱지용 · 없어진 카드는 지운다), `decisions-sent.json`(결정 카드에 보낸 답 — 카드 id · **답 본문** · 시각. json 의 그 카드 `updated` 가 보낸 시각을 넘으면 지운다. 본문을 두는 유일한 파일).
- 확인한 사실(이벤트)과 추정을 구분한다. 모르면 「상태 확인 필요」. 조용하다고 「완료」로 바꾸지 않는다.
- 1초 주기 경로(pollDb · 스냅샷)의 파일 읽기와 프로세스 실행은 비동기이고 각자 진행 중 표시를 둔다. 하나가 막혀도(macOS 접근 창 · 느린 디스크) 그 조각만 옛 값으로 남고 스냅샷은 계속 나간다. 요청 처리는 그 틱의 스냅샷을 다시 쓴다(새로 만들지 않음). 결정 카드의 sent · seen 파일은 시작할 때 한 번 읽어 메모리에 둔다.
- transcript는 끝부분만 읽는다(보통 2MB, 대화 탭은 턴이 모자랄 때 24MB까지). 실제 경로가 홈 밖이거나 `.jsonl`이 아니면 거부.
- 입력을 보낼 대상은 **서버의 현재 스냅샷**에서만 찾는다(브라우저가 준 터미널 id를 믿지 않음). 일반 터미널은 이 앱이 만든 것(`shells.json`)만.

## 화면 모양 (도트 / 스케치)
- 테마는 화면만 바꾼다. 서버 · API · 데이터는 같다. 고른 값은 localStorage `ao.theme.v1`(`dot`|`sketch`, 기본 dot), 주소 `?theme=` 가 그 한 번은 이긴다. `index.html` 머리의 인라인 스크립트가 첫 그림 전에 `<html data-theme=sketch>` 를 붙인다.
- 스케치에서 달라지는 것은 둘뿐: 오피스 그림(`public/js/sketch-office.js` — 도트 `office.js` 와 같은 `render · hideBubble · relayout · focusEmployee` 계약, 같은 `buildModel()` 결과)과 `public/sketch.css`(모든 규칙이 `html[data-theme=sketch]` 아래). 나머지 화면은 같은 HTML · JS 다.
- **도트는 바뀌지 않는다**: 도트에서 달라진 것은 왼쪽 메뉴의 「화면: 도트 / 스케치」 단추 한 줄뿐(`app.css` 끝 `.themebtn`). 확인은 `data/test-kit/t_dot.mjs`(전 · 후 서버 · 같은 스냅샷 · `FREEZE=1` 로 애니메이션 멈춤) — 5화면 DOM 같음 · 메뉴 밖 픽셀 차이 0.
- 스케치 규칙: 카드 안 18 · 카드 사이 18 · 구획 사이 46px, 가장 작은 글자 12.5px, 계속 도는 애니메이션 없음(「완료!」는 끝난 순간 한 번 튐 · 움직임 줄이기면 없음), 900px 이하는 도트와 같은 배치(지도 위 · 상세 아래). 제목 · 소제목의 형광펜은 굵은 밑줄(`text-decoration`)로 그려 줄이 넘어가도 줄마다 칠해진다. 기능을 없애지 않는다 — 접은 것(쉬는 줄 · 읽는 법 · 말풍선 · ⊕ 메뉴)은 누르거나 포커스하면 펴진다.

## 데이터 출처
| 무엇 | 어디서 |
|---|---|
| 세션·상태 | `~/.superset/host/*/host.db` — `terminal_agent_bindings`(last_event_type: Start/Stop/PermissionRequest/Attached/Failed), `terminal_sessions`, `workspaces`, `projects` |
| 세션 제목 | Claude transcript의 `ai-title`, Codex `~/.codex/session_index.jsonl`의 `thread_name`, 없으면 `superset terminals list` 제목 |
| 대화 | Claude transcript(user/assistant 텍스트, 작업 중 보낸 `queued_command`, 다른 세션이 보낸 `cross-session-message`, `<pasted_content>` 태그는 벗김, 셸 모드 `<bash-input>` + 뒤따르는 `<bash-stdout>`/`<bash-stderr>` 는 「셸 명령 !…」 글 하나와 그 출력), Codex rollout(`response_item` message, `<user_shell_command>` 는 같은 셸 명령 글 · 종료 코드가 0 이 아니면 출력을 오류로) |
| 화면·결재 선택지 | host-service `terminal.snapshot`(약 2ms, 실패하면 `superset terminals read`) |
| 부서 간 지시 | transcript의 `superset agents create`/`terminals send` 호출, 24시간 |
| 인턴 | 결과가 아직 없는 `Agent`/`Task` 도구 호출 |
| 결정 대기 카드 | `data/decisions.json`(어느 프로젝트 세션이든 `tools/decision_cards.py` 로 씀. 앱은 읽고, 사용자가 누른 보류 · 다시 꺼내기 · 닫기 · 다시 열기 때만 그 카드의 `status` · `held` · `closed` · `thread` · `updated` 를 고쳐 도구와 같은 꼴로 파일을 바꿔 놓는다 · 시험은 `DECISIONS_FILE`·`DECISIONS_SENT`·`DECISIONS_SEEN` 환경변수로 바꿈). 꼴: `{updated, reply_terminal, items:[{id, category, bet, ask, problem(뭐가 문제인지 · 줄바꿈으로 여러 줄), examples[{name,now,want,why}], names[], options[{key,text,effect(고르면 생기는 일)}], recommend, review, urgent, status(답 필요·검수뷰 확인·보류·전달됨·끝, 그 밖은 답 필요로 봄), held{at, from(보류 전 상태), reason} (보류일 때만), closed{at, from(닫기 전 상태)} (사용자가 화면에서 닫았을 때만 · 세션이 `status` 를 정하면 지워짐), thread[{who,at,text}], updated, detail(더 볼 배경, 마크다운 · 없어도 됨), changed{at, what[]}, project(없으면 NER), reply_terminal(카드별, 없으면 맨 위 값 · 도구 add 는 올린 세션의 터미널을 적고 그 값이 맨 위 값과 같으면 비움)}]}`. 없거나 깨지면 0 |
| 사용 한도 | Claude: 터미널 하단 상태줄(`5h`/`wk`) + `<설정 폴더>/hooks/state/daily-budget.json`. Codex: 최신 rollout의 `rate_limits` |

## 상태 → 화면
- `Start` → 작업 중(30분 넘게 이벤트 없으면 「작업 중?」) · `PermissionRequest` → 결재 대기(「Needs you!」). Antigravity 는 결재 창에서도 PermissionRequest 를 내지 않고 Start 그대로라, 서버가 일하는(Start) Antigravity 화면도 틱마다 읽어 같은 `approvalVerdict` 가 'approval'(번호 결재 창)이면 결재 대기(stateSource `screen` · waiting · 알림 · 결정 화면 결재 카드)로 본다. 같은 이벤트의 15초 안 판정일 때만이고, 일하는 화면 · 쉬는 화면 · 자기 메뉴(/model 등)는 결재가 아니다. 단 서버가 그 직원 화면을 틱마다 읽어(`lib/screen.js` `approvalVerdict`) 번호 선택지 · 메뉴 꼬리말 없이 `esc to interrupt` 만 있으면 작업 중(stateSource `screen`, 결재 목록에서 빠짐) — 허락을 이미 했거나 bypass 세션에서 사람 없이 거절되고 계속 일하는 경우다. Antigravity 는 일하는 내내 입력칸 아래에 「esc to cancel」(모드가 있으면 같은 줄이나 다음 줄에 「auto · Gemini … · high」)을 띄우므로, **입력칸을 닫는 가로줄 바로 아래의 「esc to cancel」 줄**은 선택창 꼬리말로 보지 않고 일하는 중으로 읽는다(서버 `agyBusyAt` · 브라우저 `approval.js` `agyBusyAt` 같은 규칙 · 모드 이름에 기대지 않음 — 이름 없는 기본 모드에서 일하는 화면이 선택창으로 보이던 문제). 맨 앞이 점자 스피너(`⣯  Working...`)인 줄도 일하는 중이다. 화면을 못 읽었거나 15초 넘게 새 판정이 없으면 결재 대기 그대로 · `Stop` → 완료 보고 후 대기 · `Attached` → 대기 · `Failed`·그 밖 → 상태 확인 필요.
- 층 = Superset 프로젝트(세션 폴더 워크스페이스는 「개인 작업」), 부서 = 워크스페이스, 직원 = 에이전트가 붙은 터미널.

## 보내기·키
- 글: host-service `terminal.send`(붙여넣기, 약 0.5초 — 실패하면 `superset terminals send`). Claude · Antigravity에 보낼 때는 입력줄에 남은 글을 먼저 Ctrl+U로 비움(결재 창일 때는 안 함 · Antigravity 는 모르는 / 명령을 「Unknown command: /x」로 입력줄에 남겨 다음 글이 붙어 모델에게 갔다 — 모드 안내 「… mode: … (shift+tab to cycle)」는 빈 줄로 봄). / 명령도 같은 붙여넣기 + Enter 로 보낸다(Claude · Codex · Antigravity 버릴 세션에서 메뉴가 바로 열림을 확인, 2026-12-10). **맨 앞이 `!` 인 글**: Claude Code · Codex 는 그 글을 모델에게 보내지 않고 셸 명령으로 실행한다(Antigravity 는 보통 글로 보냄 — 2026-12-10 버릴 세션에서 잼). 그래서 Claude · Codex 에 그런 글을 보낼 때는 확인창(「셸 명령으로 실행」 / 「글로 보내기」 / 「취소」 · Esc 도 취소)을 띄우고, 「글로 보내기」는 앞에 공백 한 칸을 붙여 보낸다(둘 다 공백이 있으면 셸 모드가 안 걸림을 잼). 대화창은 셸 명령을 「셸 명령 !…」 말풍선으로, 출력은 그 아래 접힌 상자로(빈 stdout 은 숨김, stderr 는 「오류」 상자) 보인다. 입력창 / 목록은 에이전트별(`composer.js` `SLASH` — Antigravity 는 자기 메뉴에서 모은 명령만, Claude 스킬은 붙이지 않음).
- 선택 상자 번호 버튼: 숫자를 받는 메뉴(결재 창 · Codex /model · Antigravity 결재 창)는 숫자 키를 바로 보낸다. 「s 이 세션에만」 키가 있는 메뉴(Claude /model · /effort)에서는 숫자 키를 보내지 않는다(숫자가 곧바로 기본값 저장까지 간다). 번호 단추 · 숫자 키(/model)와 단계 단추(/effort)는 **이 세션에만**으로 정한다 — 커서(또는 단계)를 옮기고, 새로 읽은 화면에서 그 자리와 메뉴에 아직 s 가 있음을 확인한 뒤 `s` 를 보내고, 메뉴가 닫힌 것을 볼 때까지(최대 2초) 다음 누름을 기다린다(빨리 두 번 누르면 두 번째는 「메뉴가 이미 닫혔어요」로 끝나고 아무 키도 안 감 — 닫히기 전 화면으로 걸으면 ↑ 가 입력줄에 들어가 지난 명령을 불러왔다). 새 세션 기본값 저장은 따로 남긴 「Enter 저장」 단추(↑/↓ · ←/→ 로 옮긴 뒤). 커서 옮기기는 한 번에 하나씩, 누를 때마다 화면을 새로 읽어 칸 수를 세고 옮긴 뒤 자리를 확인한다(옛 화면으로 세면 맨 위를 넘어 다른 항목으로 갔다). s 가 없는 커서 메뉴는 번호 단추가 커서만 옮긴다. 그 사이 누른 확정 키(Enter · 숫자 · Esc)는 커서 옮기기가 끝난 뒤 간다.
- 키(Esc·방향키·Tab·숫자·Enter·Ctrl+C): Superset host-service의 `terminal.writeInput`(토큰은 `~/.superset/host/*/manifest.json`에서 읽기만). 비공식 경로라 Superset 업데이트로 깨질 수 있다.

## 선택 상자 (결재 · 선택지 · 설정 창 — 직원 상세와 결정 화면 결재 카드가 같은 `approval.js` `approvalHtml`)
- 위에서 아래로: 종류 딱지(결재 · 선택지 · 설정 창)와 질문 한 줄(결재 창은 한국어 질문 + 영어 원문, 메뉴는 제목 줄 「Select model」 → 「모델 고르기」) · 결재 창이면 무엇을 허락하는지(종류 + 명령/파일) · 큰 선택지 단추(번호 동그라미 + 한국어 뜻, 원문은 작게) · 메뉴 자신의 키(작게, Enter · s 는 강조)와 오른쪽 「취소 Esc」(꼬리말이 back/close 면 「뒤로」 · 「닫기」) · 맨 아래 접힌 「터미널 원문 보기」. 번호 선택지도 결재 창도 슬라이더도 없으면(설정 창 · 번호 없는 메뉴) 원문이 내용이라 펼쳐 둔다.
- Antigravity 결재 창(제목 「Command」가 가로줄 위 · 「Requesting permission for:」 · 「Run this command?」)도 종류 · 명령 · 질문 · 선택지를 한국어로 읽는다.

## 결정 대기 판
- 화이트보드는 「결정 대기 N」 한 칸(0 이면 강조색 없이, 열린 급함 카드가 있으면 「급함 N」)과 결재가 1 이상일 때만 뜨는 「결재 대기」뿐이다. 「결재 대기」는 결정 화면의 첫 결재 카드로 간다(예전 「대기 중인 항목」 창은 없앴다).
- 결재 카드: 결재 대기(`waiting` 의 approval) 직원마다 한 장이 「답할 것」 맨 위 「결재」 묶음에 급함으로 붙는다(id `appr:<terminal>:<lastEventAt>`, 세션 필터 「결정 N」을 켜면 그 세션 것만). 목록 줄 = 세션 제목 — 무엇을 허락하는지(화면을 읽은 뒤), 상세 = 층 · 요청 시각 · 「세션: <제목> →」(옆에 대화 열기) + 직원 상세와 같은 결재 상자. 버튼은 그 세션 터미널로 키(`/api/key`)를 보낸다. 번호 · Enter · Esc 를 보내면 다음 카드로 간다(다른 결재 먼저, 그다음 급한 카드, 없으면 목록에서 그다음). 키보드: j/k 로 오가고 Enter 는 고른 선택지 버튼에 초점만 옮긴다(키 하나로 허락이 가지 않게). 결정 화면이 열려 있으면 결재 카드 화면을 2초마다 읽는다. 메뉴 「결정」 배지 · 위 경로 「답할 것 N건」 = 열린 결정 + 결재, 앱을 열 때 결재만 있어도 결정 화면이 먼저 뜬다. 결재 알림을 누르면 그 결재 카드.
- 결정 카드는 본문의 「결정」 화면 한 곳에서만 본다(왼쪽 메뉴 「결정」 + 열린 수 배지, 「오피스」 위). 열린 카드(N = 답 필요 + 검수뷰 확인)가 있으면 앱을 열 때 이 화면이 먼저 뜬다. 화이트보드 「결정 대기 N」 · 책상 「결정 N」 · 직원 상세 「결정 N」이 모두 이 화면으로 간다. 「답할 것」은 카테고리별 묶음(project 가 둘 이상이면 부서 → 카테고리)에 급함이 위, 「지난 결정」은 전달됨 · 끝 카드를 부서 · 카테고리로 거르고 글(정할 것 · detail · 주고받은 말)로 찾으며 상세는 읽기 전용이다. 왼쪽 목록 + 오른쪽 상세(760px 아래는 한 칸). 상세는 정할 것 아래로 「뭐가 문제인지」(`problem`) · 「예시」(`examples` 표 — 예시 · 지금 · 맞는 값 · 왜, 좁으면 줄마다 카드) · 「어떻게 할지」(안 이름 + `effect`, 추천 안에 딱지와 이유) · 검수 파일 · `detail`(「더 보기」로 접힘) · 주고받은 말 순서다. `problem` 과 `examples` 가 없는 옛 카드는 `detail` 을 정할 것 바로 아래 연한 상자로 전부 보이고 그 아래 상품명 · 안이 온다.
- 보류: 열린 카드의 답 칸 아래 「보류」를 누르면 사유 한 줄 칸이 열린다(비워도 됨 · Enter 나 「보류하기」 · Esc 나 「취소」). 서버(`/api/decisions/move`)가 카드를 「보류」로 바꾸고 `held` 와 주고받은 말에 「보류 — <사유>」 한 줄을 남긴 뒤, 답 받을 터미널에 `[<카테고리> <id>] 보류 — <사유>`(사유가 없으면 `[<카테고리> <id>] 보류`) 한 줄을 보내 그 세션이 답을 기다리지 않게 한다. 그 세션이 없어도 카드는 보류되고 화면이 「알리지는 못했어요」라고 알린다. 보류 카드는 「답할 것」 · 메뉴 배지 · 위 경로 · 탭 제목 · 책상 「결정 N」 · 화이트보드 수에서 빠지고 「보류」 탭(「답할 것」과 「지난 결정」 사이)에 모인다. 보류 탭의 카드는 읽기 전용이고 「다시 꺼내기」가 보류 전 상태(기록이 없으면 「답 필요」)로 돌린다(주고받은 말에 「다시 꺼냄」 · 세션에는 보내지 않음). 세션도 `status --status 보류` 로 보류할 수 있다.
- 직접 닫기: 열린 카드와 보류 카드의 「대화에서 정함(닫기)」를 누르면 카드가 「끝」이 되어 「지난 결정」으로 간다(주고받은 말에 「사용자가 화면에서 닫음」 한 줄 · `closed` 에 닫기 전 상태 · 세션에는 아무것도 보내지 않음 · 확인창 없음). 그렇게 닫은 카드만 「지난 결정」 상세에 「다시 열기」가 있고, 누르면 닫기 전 상태(답 필요 · 검수뷰 확인 · 보류)로 돌아온다(주고받은 말에 「다시 엶」). 세션이 끝낸 카드에는 「다시 열기」가 없다.
- 대화로 정해진 카드: 사용자가 세션과 대화로 답을 정하면 올린 세션이 카드를 닫는다. `decision_cards.py mine`(이 터미널 — `SUPERSET_TERMINAL_ID` 나 `--terminal` — 이 답을 받는 답 필요 · 검수뷰 확인 · 보류 카드를 「id · 주제 · 물음」 한 줄씩, 카드에 `reply_terminal` 이 없으면 파일의 맨 위 값)과 `tools/hooks/decision_remind.py`(Claude Code UserPromptSubmit hook — 그런 카드가 있고 들어온 글이 `[<주제> <id>] …` 꼴이 아니면 stdout 에 한 줄, 그 밖에는 아무것도 찍지 않고 exit 0 · 카드 json 만 읽고 아무것도 쓰지 않음)가 그것을 돕는다. hook 을 설정 파일에 등록하는 일은 이 저장소가 하지 않는다.
- 바뀜: `changed.at` 이 그 카드를 연 시각보다 새로우면 목록 줄에 「바뀜」, 상세 위에 「바뀜 HH:MM — what」, what 의 「안 ⓧ 추가」는 그 안 버튼에 「새 안」. 상세에 보이면 연 것으로 친다(`/api/decisions/seen`).
- 세션별: 답 받을 터미널(카드 `reply_terminal`, 없으면 맨 위)이 그 직원인 열린 카드 수를 책상에 「결정 N」, 책상 「결정 N」과 직원 상세의 「결정 N」 버튼은 그 세션 카드만 걸러 연다(「전체 보기」로 풀림). 화이트보드 수는 전체.
- 올린 세션으로 가기: 카드 상세의 메타 줄에 「올린 세션: <세션 제목> →」(답 받을 터미널의 직원, 퇴근 · 없음이면 「올린 세션을 찾지 못함」 — 보내기가 거절되는 조건과 같다. 「지난 결정」은 세션이 살아 있을 때만 버튼). 누르면 결정 화면을 떠나지 않고 그 직원 상세 패널이 카드 오른쪽에 열린다(패널은 줄의 절반까지, 결정 화면 폭이 728px 아래가 되면 목록 · 카드 한 칸씩). 본문 폭이 800px 아래면 오피스의 직원 상세로 넘어가고 상세 머리에 「← 결정 <번호>」가 생겨 그 카드(와 「지난 결정」 여부)로 돌아온다. 쓰던 답은 그대로 남는다.
- 상품명 원문 상자는 예시(`examples`)에 이미 있는 줄을 빼고 보인다(다 빠지면 상자 없음).
- 쓰는 동안 바뀜: 답을 쓰기 시작한 뒤 그 카드의 `changed.at` · 안(이름 · effect) · 추천 · 정할 것이 바뀌면 입력칸 위에 「쓰는 동안 바뀌었어요 — 무엇」, 보내기를 누르면 한 번 확인한다(「다시 보기」 · 「그래도 보내기」). 쓰던 글은 지우지 않는다.
- 보낸 뒤: 다음 열린 카드로 간다(급한 카드 먼저, 없으면 목록에서 그다음 카드, 없으면 「모두 답했어요」). 입력칸 밖 키: a b c… = 그 안 기호를 답 칸에 넣음(자판 자리로 읽어 한글 자판에서도 됨) · j/k · ↑↓ = 카드 이동 · Enter = 답 칸으로.
- 알림(켜 둔 경우): 새로 열린 카드 · 급함이 된 카드 · 열린 카드의 `changed` 갱신. 같은 카드는 30초에 한 번, 처음 연결된 순간은 알리지 않음, 누르면 그 카드가 열림. 탭 제목 `(N)` = 결재 대기 + 미확인 보고 + 열린 결정. 미확인 보고는 「지금 자리에 있고(퇴근 아님) Stop 뒤 쉬는 직원의 최신 보고」 가운데 봤음 표시 안 한 것만 센다 — 같은 세션의 지난 보고 · 다시 일하는 세션 · 떠난 세션의 보고는 읽은 것으로 친다(시간 기준 없음). 그래서 메뉴 배지 · 탭 제목 · 아래 막대 「안 본 완료」(필터로 보이는 직원만) · 보고함 「안 봄」이 같은 수다.
- 답 보내기: 브라우저는 {카드 id, 답}만 보낸다. 서버가 그 카드의 답 받을 터미널(카드 `reply_terminal`, 없으면 맨 위 `reply_terminal`)을 현재 스냅샷에서 찾아 `[<카테고리> <id>] <답>` 한 줄(줄바꿈은 ` / `)로 보낸다. 못 찾으면 보내지 않고 입력한 답은 남긴다(카드에 자기 `reply_terminal` 이 있으면 「이 카드를 올린 세션을 찾지 못해」, 없으면 「결정목록 세션을 찾지 못해」 문구).
- 답에 파일 넣기: 답 칸에 파일 · 이미지를 붙여넣거나, 카드 위에 끌어다 놓거나, 「📎 파일」로 고르면 세션 입력창과 같은 올리기(`/api/upload` → `data/uploads/`)로 올라가고 그 절대 경로가 답 글에 들어간다. 올리는 사이 카드가 다시 그려지거나 다른 카드로 가도 경로는 그 카드의 쓰던 글에 남는다. 세션 패널이 옆에 열려 있을 때 패널 위에 놓은 파일은 그 세션 입력창으로 간다.
- 검수 파일 열기: realpath 가 앱이 아는 부서 폴더(층 경로 · 직원 worktree, HOME 아래 두 단계 이상) 또는 `~/Desktop/connect_wave/.agent_workspace/` 아래일 때만. `.html` 은 `open -a "ego lite"`, `.tsv`·`.csv`·`.md` 는 기본 앱, 그 밖은 경로 글자만.

## HTTP API (`PORT`, 기본 4777)
- 읽기: `GET /api/state`, `/api/events`(SSE), `/api/report?id=`, `/api/employee?id=`, `/api/chat?id=`, `/api/screen?id=`, `/api/usage`, `/api/shells`, `/api/shells/screen?id=`, `GET·PUT /api/projects/info`, `/api/departments/info`(409 충돌 감지)
- 동작(POST): `/api/send`(clearFirst 지원), `/api/key`, `/api/interrupt`, `/api/close`, `/api/create`(새 세션, 지시문 필수), `/api/workspaces/create`(새 부서), `/api/shells/create·send·key·close`, `/api/upload?name=`(≤50MB), `/api/open`, `/api/open-pane`, `/api/decisions/send`({id, text}), `/api/decisions/move`({id, action: hold·unhold·close·reopen, reason} → {ok, status, notified}), `/api/decisions/open`({id}), `/api/decisions/seen`({id})
- `?demo=1`: 가상 데이터, 모든 동작 거부.

## 캐릭터
스프라이트 시트 칸 192×208, 9행(0 idle · 1/2 run · 3 wave · 4 jump · 5 failed · 6 waiting · 7 working · 8 review). `public/sprites/{claude,codex}.png`, 원본은 `art/pets/`.
