<div align="center">

<img src="public/icon-192.png" width="76" alt="야근없는회사" />

<h1>야근없는회사 <small>(agent-office)</small></h1>

<p>
  <strong>직원은 AI, 퇴근은 대표님</strong><br />
  Paradev(구 Superset)에서 돌고 있는 AI 코딩 세션을 <strong>사무실의 직원</strong>으로 보여 주는 로컬 웹앱
</p>

<p>
  <img src="https://img.shields.io/badge/platform-macOS-1f2328?style=flat-square&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522.5-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22.5+" />
  <img src="https://img.shields.io/badge/dependencies-0-2da44e?style=flat-square" alt="외부 패키지 없음" />
  <img src="https://img.shields.io/badge/network-127.0.0.1_only-0969da?style=flat-square" alt="로컬 전용" />
  <img src="https://img.shields.io/badge/LLM_calls-0-8250df?style=flat-square" alt="모델 호출 0회" />
</p>

<p>
  <a href="#설치-macos">설치</a> ·
  <a href="#화면">화면 둘러보기</a> ·
  <a href="#안전하게-지키는-것">안전 원칙</a> ·
  <a href="#세션이-사용자에게-물을-때-결정-카드">결정 카드</a> ·
  <a href="#개발">개발</a>
</p>

<br />

<img src="docs/images/dot_office.png" alt="야근없는회사 오피스 화면 — 도트 테마 체험 모드" width="100%" />

<p><sub>체험 모드(<code>?demo=1</code>) 가상 데이터 화면 · Claude Code · Codex · Antigravity · OpenCode 지원</sub></p>

</div>

---

**야근없는회사**는 Paradev(구 Superset)에서 실행 중인 AI 코딩 세션(**Claude Code · Codex · Antigravity · OpenCode**)을 사무실의 직원으로 한눈에 보여 주는 로컬 웹앱입니다. 누가 일하는지, 누가 허락을 기다리는지, 누가 일을 끝냈는지 한 화면에서 확인하고, 그 자리에서 지시를 보내거나 결재할 수 있습니다.

- **내 컴퓨터 안에서만 동작**(`127.0.0.1`) — 밖으로 아무것도 보내지 않고, 화면을 그리려고 모델을 부르지 않습니다.
- **Node 하나면 설치 끝** — 외부 패키지 의존성이 없습니다.
- **두 가지 화면 모양** — 픽셀 아트로 꾸민 **도트** 테마와 모눈종이 카드 스타일의 **스케치** 테마를 오갈 수 있습니다.

## 설치 (macOS)

> **준비물**: 실행 중인 Paradev(Superset) 데스크톱 앱, Node 22.5 이상(`brew install node`)

```bash
git clone https://github.com/khyun8072/agent-office.git ~/agent-office
cd ~/agent-office
./install.sh        # 로그인할 때 자동으로 켜지게 등록하고 바로 실행
```

브라우저에서 **http://127.0.0.1:4777** 을 엽니다.
Chrome 메뉴 `⋮` → **전송, 저장, 공유** → **「페이지를 앱으로 설치」** 를 하면 Dock 앱처럼 쓸 수 있습니다. 업데이트되면 열려 있는 화면은 저절로 새로고침됩니다.

<details>
<summary><strong>설치 · 업데이트 · 제거 옵션 전체 보기</strong></summary>

<br />

| 하고 싶은 것 | 명령 |
|---|---|
| 다른 포트로 설치 | `PORT=4800 ./install.sh` |
| 15분마다 새 버전 자동으로 받기 | `./install.sh --auto-update` *(비공개 저장소라 그 컴퓨터에서 `gh auth login` · `gh auth setup-git` 필요)* |
| Claude 사용 한도를 메뉴에 보이기 | `./install.sh --with-statusline` *(아래 「사용 한도」 참고)* |
| 손으로 업데이트 | `git pull` 후 `launchctl kickstart -k gui/$(id -u)/com.$USER.agent-office` |
| 자동 실행 끄기 | `./install.sh --uninstall` *(폴더는 남음)* |
| 설치 없이 한 번만 띄우기 | `npm start` *(끄기 `Ctrl+C`)* |

</details>

## 화면

왼쪽 메뉴에서 네 화면을 오갑니다.

| 화면 | 하는 일 |
|---|---|
| **오피스** | 프로젝트(층)와 워크스페이스(부서)별 자리에 앉은 직원(세션) 상태를 실시간으로 보고, 클릭해 바로 지시를 보냅니다. |
| **결정** | 세션들이 물어 온 **결정 카드**와 허락 요청(**결재**)이 모이는 곳입니다. 열린 카드가 있으면 앱을 열 때 이 화면이 먼저 뜹니다. |
| **부서 · 층** | 부서와 층 카드를 모아 보고, 이름 · 소개를 고치거나 새 부서를 만들고 지웁니다. |
| **완료 보고** | 최근 24시간 동안 끝난 작업의 마지막 답변을 모아 「안 봄 / 봤음」으로 표시합니다. |

### 도트 / 스케치 — 두 가지 화면 모양

왼쪽 메뉴의 **「화면: 도트 / 스케치」** 로 픽셀 사무실(**도트**)과 연필 스케치 카드(**스케치**)를 바로 바꿉니다. 선택한 모양은 브라우저에 기억되고, 주소에 `?theme=sketch` 를 붙여 열 수도 있습니다.

<table>
  <thead>
    <tr>
      <th width="50%">도트 (기본)</th>
      <th width="50%">스케치 (<code>?theme=sketch</code>)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><img src="docs/images/dot_office.png" alt="도트 테마 오피스 화면" width="100%" /></td>
      <td><img src="docs/images/sketch_office.png" alt="스케치 테마 오피스 화면" width="100%" /></td>
    </tr>
    <tr>
      <td>픽셀 아트 사무실. 부서별 자리, 쓰는 도구, 하위 에이전트, 휴게실까지 한눈에 봅니다.</td>
      <td>모눈종이 위 연필 스케치와 형광펜 카드. 많은 세션을 글 중심으로 빠르게 훑기 좋습니다.</td>
    </tr>
  </tbody>
</table>

### 오피스 & 직원 상세

직원(세션)이 부서(워크스페이스)별 자리에 앉아 있습니다. 층은 프로젝트입니다.

- **자리 위 상태 표시** — `작업 중`(쓰는 도구) · **`Needs you!`**(허락 대기) · **`완료!`**(안 본 보고) · `대기` · `확인 필요`
- **오른쪽 상세 패널** — 직원을 누르면 열립니다.
  - **대화** 탭: 지금까지의 대화를 보고 바로 지시 전송 (`Enter` 보내기 · `Shift+Enter` 줄바꿈 · 파일은 `📎` / 붙여넣기 / 끌어다 놓기)
  - **화면** 탭: 터미널 화면과 키 단추
  - **정보** 탭: 실행 환경과 조직 정보
- **세션 제어** — 작업 중인 세션은 **「■ 중단」**(또는 입력칸에서 `Esc`)으로 멈출 수 있고, **「⋯ → /clear 후 보내기」** 로 문맥을 비운 뒤 지시를 보냅니다. **「+ 새 일 시키기」** 로 부서와 에이전트를 골라 새 세션을 만듭니다.

<table>
  <thead>
    <tr>
      <th width="50%">직원 상세 · 대화 (도트)</th>
      <th width="50%">직원 상세 · 대화 (스케치)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><img src="docs/images/dot_detail.png" alt="도트 테마 직원 상세 패널" width="100%" /></td>
      <td><img src="docs/images/sketch_detail.png" alt="스케치 테마 직원 상세 패널" width="100%" /></td>
    </tr>
  </tbody>
</table>

### 결정 · 결재

세션들이 사용자에게 물어 온 것(결정 카드)과 허락 요청(결재)이 한곳에 모입니다.

- **카드 구성과 응답** — 정할 것 · 뭐가 문제인지 · 예시 · 안(고르면 생기는 일)을 보고 답을 보내면, 그 카드를 올린 세션에 한 줄로 들어가고 다음 카드로 넘어갑니다.
- **키보드 단축키** — `a` `b` `c` 안 고르기 · `j` `k` 카드 이동 · `Enter` 답 쓰기
- **상태 정리 & 원문 확인** — 지금 답하지 않을 카드는 **「보류」**, 대화로 이미 정한 카드는 **「대화에서 정함(닫기)」**, 지난 카드는 **「지난 결정」** 에서 찾습니다. **「올린 세션 →」** 을 누르면 그 세션 대화가 카드 옆에 열립니다.

<table>
  <thead>
    <tr>
      <th width="50%">결정 · 결재 화면 (도트)</th>
      <th width="50%">결정 · 결재 화면 (스케치)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><img src="docs/images/dot_decisions.png" alt="도트 테마 결정 화면" width="100%" /></td>
      <td><img src="docs/images/sketch_decisions.png" alt="스케치 테마 결정 화면" width="100%" /></td>
    </tr>
  </tbody>
</table>

### 편의 기능 & 사용 한도

| 기능 | 설명 |
|---|---|
| **알림** | 위쪽 **「🔔 알림 켜기」** 를 누르면 허락 요청 · 완료 · 새 결정 카드를 브라우저 알림으로 받습니다. 탭 제목의 `(N)` 은 볼 것의 수입니다. |
| **체험 모드** | `http://127.0.0.1:4777/?demo=1` 은 가상 데이터로 보여 줍니다(아무 동작도 실제로 하지 않음). |
| **Paradev 안에서 열기** | `?` 사용법 창에서 워크스페이스를 고르면 Paradev 탭으로 엽니다. |
| **사용 한도** | 메뉴 아래에 Claude 5시간 · 주간 사용률과 「오늘 +N%p」, Codex 사용률이 보입니다. |

<details>
<summary><strong>Claude · Codex 사용 한도 표시 설정 자세히 보기</strong></summary>

<br />

- **Codex** 는 별도 설정 없이 자동으로 읽습니다.
- **Claude** 는 터미널 하단 상태줄(`tools/statusline.mjs`)이 적는 값을 읽으므로 `./install.sh --with-statusline` 이 필요합니다.
- 이 옵션은 Claude `settings.json` 을 백업한 뒤 `statusLine` 한 항목만 넣고, 이미 다른 상태줄이 있으면 건드리지 않습니다. 새로 여는 Claude 세션부터 보입니다.

</details>

## 안전하게 지키는 것

| 원칙 | 내용 |
|---|---|
| **로컬 전용 · 모델 호출 0회** | 서버는 `127.0.0.1` 에만 열리고 외부 네트워크를 쓰지 않습니다. |
| **외부 기록은 읽기 전용** | Paradev · Claude · Codex 의 기록과 설정은 **읽기만** 합니다. 바꾸는 것은 사용자가 누른 동작뿐입니다(지시 보내기 · 키 · 새 세션 · 닫기 · 중단 · 결정 카드 보류/닫기). |
| **최소 저장 · `data/` 격리** | 앱이 쓰는 파일은 `data/` 폴더에만 있습니다(git 제외). 보낸 지시는 시각 · 대상 · 글자 수만 남기고 본문은 남기지 않습니다. |

## 세션이 사용자에게 물을 때 (결정 카드)

어느 프로젝트 세션이든 사용자에게 정할 것이 생기면 대화창에 늘어놓지 말고 결정 카드를 올립니다. 카드는 「결정」 화면에 뜨고, 사용자의 답은 **카드를 올린 세션 터미널에** `[<카테고리> <id>] <답>` 한 줄로 들어옵니다(여러 줄 답은 ` / ` 로 이어짐).

도구는 `tools/decision_cards.py`, 카드 파일은 `data/decisions.json` 입니다. NER 밖 카드는 `--project` 를 꼭 적습니다. 답은 늘 카드를 올린 세션으로 가고(`--reply-terminal` 을 주면 그 값), 올린 뒤 「답 받는 곳」 한 줄로 알려 줍니다.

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
python3 $T edit --id B1 --recommend 'ⓐ — …'        # 안 · 추천 · 물음 바꾸기(화면에 「바뀜」)
python3 $T edit --id B1 --clear-names               # 상품명 원문 비우기
python3 $T say --id B1 --who help-ai-bot --text '…' # 대화 남기기
python3 $T status --id B1 --status 끝               # 끝내기 (미루면 --status 보류)
python3 $T list --open; python3 $T check            # 열린 카드 보기 · 꼴 검사
python3 $T mine                                     # 이 세션이 답을 받는 열린 카드
```

| 칸 | 쓰는 것 |
|---|---|
| `--ask` | 정할 것 하나만 묻는 한 문장. 물음표로 끝난다. |
| `--problem` | 뭐가 문제인지. 줄 하나에 사실 하나(여러 줄이면 여러 번). |
| `--example` | `예시 전체 \|\| 지금 \|\| 맞는 값 \|\| 왜` (뒤 두 칸은 없어도 됨). 원문은 자르지 않는다. 많으면 대표 몇 줄만, 나머지는 `--review` 파일로. |
| `--option` · `--effect` | 안의 이름(`ⓐ=…`)과 그 안을 고르면 실제로 생기는 일(`ⓐ=…`). |
| `--recommend` | `ⓐ — 이유` 꼴. |
| `--detail` | 더 볼 배경(화면에서는 「더 보기」로 접힘). 없어도 된다. |
| `--review` | 검수 파일(.html · .tsv · .csv · .md). 앱이 아는 부서 폴더나 `~/Desktop/connect_wave/.agent_workspace/` 안의 파일만 「열기」가 된다. |

글은 사용자가 카드만 보고 바로 고를 수 있게 씁니다. 결정에 필요한 것만, 경과와 과정은 빼고, 답이 달라지는 수치만, 같은 말은 한 번만, 풀이가 필요한 낱말은 쉬운 말로.

- 사용자가 화면에서 **보류**하면 답 대신 `[<카테고리> <id>] 보류 — <사유>` 가 옵니다. 그 결정이 필요 없는 일을 이어 갑니다.
- 사용자와 **대화로** 답이 정해졌으면 올린 세션이 카드를 닫습니다(`status --status 끝`). 잊지 않으려면 `tools/hooks/decision_remind.py` 를 Claude Code 설정의 `hooks.UserPromptSubmit` 에 `{"hooks": [{"type": "command", "command": "python3 ~/agent-office/tools/hooks/decision_remind.py"}]}` 로 등록해 두면, 사용자가 글을 보낼 때마다 이 세션의 열린 카드를 한 줄로 일러 줍니다.
- `add` · `edit` · `check` 는 꼴만 검사합니다(물음표 · 안 두 개 이상 · 안마다 effect · 추천은 안 기호로 시작). 칸이 길면 저장한 뒤 「길다」 줄을 찍으니 줄일 수 있는지 한 번 봅니다.

## 개발

| 작업 | 명령 |
|---|---|
| 로컬 실행 | `npm start` |
| 앱 테스트 | `npm test` *(가짜 HOME 과 임시 `data/` 에서 돌아 실제 기록을 건드리지 않음)* |
| 카드 도구 테스트 | `python3 -m pytest tools/tests` |

관련 문서: 지켜야 할 규칙 · 데이터 출처 · API 는 [CONTRACT.md](CONTRACT.md), 지금 진행 중인 일은 [NEXT.md](NEXT.md), 처음 요구사항은 [SPEC.md](SPEC.md).

<details>
<summary><strong>코드 구조 & 캐릭터 스프라이트 바꾸기</strong></summary>

<br />

**코드 구조**

- **서버**: `server.js` + `lib/`
- **화면 (`public/`)**:
  - `js/main.js` — 오피스 · 메뉴 · 화면 전환
  - `chat.js` 상세 · 대화 · `composer.js` 입력창 · `decisions.js` 결정 · `reports.js` 보고함 · `approval.js` 결재 · `notify.js` 알림 · `newtask.js` 새 일 · 부서
  - `office.js` · `sketch-office.js` — 두 가지 오피스 그림

**캐릭터 바꾸기**

`public/sprites/claude.png` · `codex.png` 를 같은 규격의 PNG 로 덮어쓰면 바로 바뀝니다.

- 규격: 칸 `192×208`, `8열 × 9행` (`idle` · `run-right` · `run-left` · `waving` · `jumping` · `failed` · `waiting` · `running` · `review`)
- 지금 그림은 `tools/make-placeholder-sprites.js` 로 만든 임시 그림입니다.

</details>
