# Agent Office

Superset에서 돌고 있는 Claude Code·Codex 세션을 픽셀 직원으로 보여주는 로컬 웹앱. 의존성 없음(Node 26 내장 모듈만).

## 실행

```bash
cd ~/agent-office
npm start              # 또는 node server.js
# → http://127.0.0.1:4777   (포트 변경: PORT=4780 npm start)
```

종료는 터미널에서 `Ctrl+C`. 설치·계정·API 키 없음.

## 연결되는 것 (읽기 전용 — 입력 보내기 제외)

| 출처 | 쓰는 곳 |
|---|---|
| `~/.superset/host/<host>/host.db` — `terminal_agent_bindings`·`terminal_sessions`·`workspaces`·`projects` | 직원(=에이전트 터미널), 상태(Start/Stop/PermissionRequest/Failed), 층(=프로젝트), 부서(=워크스페이스) |
| `superset ws list` · `superset terminals list` (CLI, 읽기) | 터미널 제목 |
| Claude transcript (`transcript_path`) 의 `ai-title`, Codex `~/.codex/session_index.jsonl` 의 `thread_name` | 세션 제목 — 각 도구가 이미 지어 둔 제목을 재사용(추가 모델 호출 없음) |
| transcript 의 `superset agents create` / `superset terminals send` Bash 호출 | 부서 간·세션 간 지시 관계(24시간 유지) |
| transcript 의 `Agent`/`Task` 도구 호출 | 인턴(서브에이전트) |
| transcript 꼬리(≤2MB), 열 때만 | 완료 보고 본문, 최근 기록 |

관측용 모델 호출은 0회. 서버는 127.0.0.1 에만 열리고 외부로 아무것도 보내지 않음.
앱이 쓰는 파일은 `data/` 뿐(`projects.json`·`departments.json` = 소개·목표·부서 이름, `reports-seen.json` = 24시간 보고 목록).

## 화면

- **활동별 보기** — 등각 사무실. 작업 중=개발실, 결재 요청=대표실, 완료=대표실에서 보고→설명→기쁨(약 8초) 후 휴게실, 대기=휴게실, 상태 불명=회의실(「상태 확인 필요」).
- **부서별 보기** — 층(프로젝트)별 띠 안에 부서(워크스페이스)를 조직도처럼 배치. 지시한 부서가 위, 지시받은 부서가 아래, 연결선에 마지막 지시 시각·횟수.
- 직원 클릭 → 오른쪽 상세(제목·상태 근거·실행 환경·조직·최근 기록·Superset 링크). Esc 로 닫기.
- 완료 보고함 — 최근 24시간, 미확인/확인 완료(확인 상태는 브라우저에 저장), 마크다운/원문 전환. HTML·스크립트·이미지 차단.
- 체험 모드 — 가상 데이터. 실제 등록 정보·링크와 분리.

## 세션에 입력 보내기

`superset terminals send` 로 선택한 세션에 입력을 보냄. 화면 아래 **명령창**(받는 세션 ▾ · 입력 · 보내기)이 항상 떠 있음.

- 받는 세션: 지도에서 직원을 누르면 자동 지정. `⌘K` 로 검색, 입력 중 `@이름` 으로 자동완성. `⌘Enter`/`Ctrl+Enter` 전송, Enter 는 줄바꿈, 「Enter 없이 입력만」 체크 가능. 체험 모드에서는 숨김.
- 대상은 현재 스냅샷의 직원에서만 찾음(클라이언트가 준 터미널 id 는 쓰지 않음). 퇴근·체험 직원은 거부(체험은 403). 최대 8000자. 보낸 기록은 `data/sent.log`(시각·직원 id·제목·글자 수·성공 여부, 본문은 기록 안 함).
- 상세 패널: **대화** 탭(기본) = transcript 의 내 요청(오른쪽)·최종 답변(왼쪽, 도구·생각 제외, 최근 20턴, `GET /api/chat`, 3초 갱신, 마크다운 안전 렌더). 보낸 직후 내 말풍선이 「전송됨」으로 먼저 뜨고 「작업 중…」 표시가 새 답변·Stop 까지 유지. **화면** 탭 = `GET /api/screen`(마지막 60줄, 3초 갱신, ↻) + 키 버튼.
- 결재: `approval` 상태면 상세·대기 창에 「선택지」(화면의 `1. Yes` 같은 번호 줄을 읽음) + 화면 발췌. 번호 버튼은 `POST /api/key`, 확정이 안 되면 「Enter 보내기」를 따로 누름.
- 키 한계(throwaway 터미널 실측): `--no-submit` 은 붙여넣기(`ESC[200~…ESC[201~`)로 들어가서 Esc·↑·↓·Tab 은 키로 전달되지 않음(API 422, 버튼 비활성). Enter = 빈 문자열 submit(진짜 `\r` 로 도착), 숫자·Ctrl+C 는 붙여넣기로 도착 — 셸에선 먹지만 TUI(에이전트)에서는 안 먹을 수 있음.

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
