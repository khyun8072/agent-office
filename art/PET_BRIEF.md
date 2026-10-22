# Agent Office 펫 2종 제작 지시 (Codex)

## 목표
Agent Office 앱의 직원 캐릭터 2종을 **Codex 펫 스프라이트 시트 규격**으로 새로 그린다.
- `claude` — Claude Code 에이전트용
- `codex` — Codex 에이전트용

## 그림체 기준 (참고 이미지)
- `ref-style-fireball-seedy.png` — **이 그림체를 그대로 따른다.** Codex 내장 펫 Fireball·Seedy.
  - 작은 2등신 픽셀 아트, 둥근 사각형 머리 틀(모니터/후드 같은 테두리) 안에 크림색 얼굴, 점 눈 2개, 분홍 볼, 작은 입
  - 짧은 몸통·짧은 팔다리, 가슴에 작은 엠블럼, 머리 위에 정체성을 나타내는 장식(불꽃·새싹)
  - 진한 외곽선, 단순한 2~3단 음영
- `ref-codex-pets-grid.png` — 같은 계열의 다른 내장 펫(Codex, Dewey, Hoots, Rocky, Stacky, BSOD). 크기·비율 참고.

## 캐릭터 설계
| | claude | codex |
|---|---|---|
| 머리 틀 색 | 테라코타/코랄 (#D97757 계열) | 블루~인디고 (#4C6FFF 계열) |
| 머리 위 장식 | Claude 로고를 닮은 **주황 방사형 스파크(✳ 꽃잎 8갈래)** — 불꽃 대신 | Codex 로고를 닮은 **작은 구름 퐁퐁** (둥근 구름 실루엣) |
| 가슴 엠블럼 | 작은 스파크(✳) | `>_` 프롬프트 기호 |
| 성격 | 차분·다정 | 경쾌·집중 |
얼굴(크림색, 점 눈, 분홍 볼)과 몸 비율은 두 캐릭터가 같게 — 같은 회사 직원처럼 보이도록.
실제 회사 로고를 그대로 복제하지 말고 모티프만 닮게.

## 산출 규격 (반드시 지킬 것)
`create-pet` 스킬의 sprite-sheet 계약 **v1** 레이아웃:
- 투명 PNG, `1536×1872`, 칸 `192×208`, 8열 × 9행, 사용 안 하는 칸은 완전 투명
- 행: 0 idle(6) · 1 running-right(8) · 2 running-left(8) · 3 waving(4) · 4 jumping(5) · 5 failed(8) · 6 waiting(6) · 7 running=작업 중(6) · 8 review(6)
- 앱에서의 쓰임: 7=노트북 작업(노트북 소품 있으면 좋음), 6=결재 대기(클립보드/서류 들고 기다림), 8=완료 보고·검토(서류 보며 설명), 4=기쁨, 3=인사, 5=고민·상태 확인 필요, 1/2=방 이동
- 발 기준점은 모든 프레임에서 칸 하단 중앙에 고정, 귀·장식·소품 잘림 없음, 반투명 가장자리(헤일로) 없음

## 절차
`create-pet` 스킬(`~/.codex/plugins/cache/openai-curated-remote/work-pets/0.1.6/skills/create-pet/`)의 이미지 생성·추출·검증 스크립트를 그대로 쓴다. 단:
- **업로드·`create_pet`·Pets MCP·ChatGPT Library 저장은 하지 않는다.** (로컬 파일만)
- 최종 시트가 `validate_atlas.py` 를 통과해야 완료.

## 저장 위치
- 최종: `~/agent-office/art/pets/claude.png`, `~/agent-office/art/pets/codex.png`
- 미리보기(애니메이션 GIF·contact sheet)와 중간 산출물: `~/agent-office/art/pets/work/`
- `~/agent-office/public/` 은 건드리지 않는다(검수 후 교체는 따로 함).

## 끝나면
두 시트의 검증 출력, 미리보기 경로, 아쉬운 점을 짧게 보고.
