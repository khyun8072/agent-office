# Agent Office

Superset에서 돌고 있는 Claude Code·Codex 세션을 픽셀 직원으로 보여주는 로컬 웹앱. 의존성 없음(Node 26 내장 모듈만).

## 실행

```bash
cd ~/agent-office
npm start              # 또는 node server.js
# → http://127.0.0.1:4777   (포트 변경: PORT=4780 npm start)
```

종료는 터미널에서 `Ctrl+C`. 설치·계정·API 키 없음.

## 연결되는 것 (모두 읽기 전용)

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

## 상태 해석 규칙

- 「확인됨」 = host.db 이벤트 그대로. 「추정」 = Start 후 30분 넘게 이벤트 없음(완료로 보지 않음).
- 결재 대기는 다음 이벤트가 올 때까지 유지(재시작해도 host.db 에서 다시 계산).
- 응답 대기(질문)는 이벤트로 구분되지 않아 아직 「결재」만 집계.

## 지원하지 않는 범위

- Superset 밖에서 실행한 세션, claude.ai·데스크톱 앱 일반 채팅.
- 메시지 보내기(다음 단계 — `superset terminals send` 연결 예정).
- Obsidian 연결(Vault 미지정).

## 캐릭터 교체

`public/sprites/claude.png`, `codex.png` 를 Codex 펫 시트 규격(칸 192×208, 8열 × 9행: idle · run-right · run-left · waving · jumping · failed · waiting · running · review)의 PNG 로 덮어쓰면 바로 바뀜. 지금 파일은 `tools/make-placeholder-sprites.js` 로 만든 임시 그림.
