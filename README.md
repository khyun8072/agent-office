<a id="top"></a>

<div align="center">

<br />

<img src="public/icon-192.png" width="88" alt="야근없는회사" />

<h1>야근없는회사</h1>

<p><code>agent-office</code></p>

<h3>직원은 AI, 퇴근은 대표님</h3>

<p>
  Paradev(구 Superset)에서 돌고 있는 AI 코딩 세션을<br />
  <strong>사무실의 직원</strong>으로 보여 주는 로컬 웹앱
</p>

<p>
  <img src="https://img.shields.io/badge/platform-macOS-1f2328?style=flat-square&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522.5-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 22.5+" />
  <img src="https://img.shields.io/badge/dependencies-0-2da44e?style=flat-square" alt="외부 패키지 없음" />
  <img src="https://img.shields.io/badge/network-127.0.0.1_only-0969da?style=flat-square" alt="로컬 전용" />
  <img src="https://img.shields.io/badge/LLM_calls-0-8250df?style=flat-square" alt="모델 호출 0회" />
</p>

<p>
  <a href="#설치-macos"><b>설치</b></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#화면"><b>화면 둘러보기</b></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#안전하게-지키는-것"><b>안전 원칙</b></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#세션이-사용자에게-물을-때-결정-카드"><b>결정 카드</b></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#개발"><b>개발</b></a>
</p>

<br />

<img src="docs/images/dot_office.png" alt="야근없는회사 오피스 화면 — 도트 테마 체험 모드" width="100%" />

<p>
  <sub>체험 모드(<code>?demo=1</code>)의 가상 데이터 화면</sub><br />
  <sub><b>Claude Code</b> · <b>Codex</b> · <b>Antigravity</b> · <b>OpenCode</b> 지원</sub>
</p>

</div>

<br />

<p align="center">
  👀 <b>누가 일하는지</b>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  ✋ <b>누가 허락을 기다리는지</b>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  ✅ <b>누가 일을 끝냈는지</b>
</p>

<p align="center">
  한 화면에서 확인하고, 그 자리에서 <b>지시를 보내거나 결재</b>할 수 있습니다.
</p>

<br />

<table>
  <tr>
    <td align="center" width="33%" valign="top">

<br />

🔒

**로컬 전용 · 모델 호출 0회**

내 컴퓨터(`127.0.0.1`) 안에서만 동작합니다.<br />
밖으로 아무것도 보내지 않고,<br />
화면을 그리려고 모델을 부르지 않습니다.

<br />

</td>
    <td align="center" width="33%" valign="top">

<br />

📦

**의존성 0**

Node 하나면 설치 끝.<br />
외부 패키지 의존성이 없습니다.

<br />

</td>
    <td align="center" width="33%" valign="top">

<br />

🎨

**화면 모양 두 가지**

픽셀 아트로 꾸민 **도트**<br />
모눈종이 카드 스타일의 **스케치**<br />
언제든 오갈 수 있습니다.

<br />

</td>
  </tr>
</table>

<br />

## 설치 (macOS)

> [!NOTE]
> **준비물** — 실행 중인 Paradev(Superset) 데스크톱 앱, Node 22.5 이상 (`brew install node`)

<br />

**① 내려받고 설치하기**

```bash
git clone https://github.com/khyun8072/agent-office.git ~/agent-office
cd ~/agent-office
./install.sh        # 로그인할 때 자동으로 켜지게 등록하고 바로 실행
```

**② 브라우저로 열기**

&nbsp;&nbsp;&nbsp;&nbsp;👉&nbsp; **http://127.0.0.1:4777**

업데이트되면 열려 있는 화면은 저절로 새로고침됩니다.

<br />

> [!TIP]
> **Dock 앱처럼 쓰기**
>
> Chrome 메뉴 <kbd>⋮</kbd> → <kbd>전송, 저장, 공유</kbd> → <kbd>페이지를 앱으로 설치</kbd>

<br />

<details>
<summary><strong>⚙️ 설치 · 업데이트 · 제거 옵션 전체 보기</strong></summary>

<br />

| 하고 싶은 것 | 명령 |
|---|---|
| 다른 포트로 설치 | `PORT=4800 ./install.sh` |
| 15분마다 새 버전 자동으로 받기 | `./install.sh --auto-update` <br /><sub>비공개 저장소라 그 컴퓨터에서 `gh auth login` · `gh auth setup-git` 필요</sub> |
| Claude 사용 한도를 메뉴에 보이기 | `./install.sh --with-statusline` <br /><sub>아래 「사용 한도」 참고</sub> |
| 손으로 업데이트 | `git pull` 후 `launchctl kickstart -k gui/$(id -u)/com.$USER.agent-office` |
| 자동 실행 끄기 | `./install.sh --uninstall` <br /><sub>폴더는 남음</sub> |
| 설치 없이 한 번만 띄우기 | `npm start` <br /><sub>끄기 <kbd>Ctrl</kbd>+<kbd>C</kbd></sub> |

</details>

<br />

## 화면

왼쪽 메뉴에서 네 화면을 오갑니다.

<table>
  <tr>
    <td width="50%" valign="top">

<br />

🏢 &nbsp;**오피스**

직원(세션) 상태를 실시간으로 보고,<br />
클릭해 바로 지시를 보냅니다.

<sub>프로젝트(층)와 워크스페이스(부서)별 자리에 앉아 있습니다.</sub>

</td>
    <td width="50%" valign="top">

<br />

🗳️ &nbsp;**결정**

세션들이 물어 온 **결정 카드**와<br />
허락 요청(**결재**)이 모이는 곳입니다.

<sub>열린 카드가 있으면 앱을 열 때 이 화면이 먼저 뜹니다.</sub>

</td>
  </tr>
  <tr>
    <td width="50%" valign="top">

<br />

🏷️ &nbsp;**부서 · 층**

부서와 층 카드를 모아 봅니다.

<sub>이름 · 소개를 고치거나 새 부서를 만들고 지웁니다.</sub>

</td>
    <td width="50%" valign="top">

<br />

📬 &nbsp;**완료 보고**

최근 24시간 동안 끝난 작업의<br />
마지막 답변을 모아 봅니다.

<sub>「안 봄 / 봤음」으로 표시합니다.</sub>

</td>
  </tr>
</table>

<br />

### 도트 / 스케치 — 두 가지 화면 모양

왼쪽 메뉴의 **「화면: 도트 / 스케치」** 로 바로 바꿉니다.

<table>
  <thead>
    <tr>
      <th width="50%">🟩 도트 (기본)</th>
      <th width="50%">✏️ 스케치 (<code>?theme=sketch</code>)</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><img src="docs/images/dot_office.png" alt="도트 테마 오피스 화면" width="100%" /></td>
      <td><img src="docs/images/sketch_office.png" alt="스케치 테마 오피스 화면" width="100%" /></td>
    </tr>
    <tr>
      <td valign="top">픽셀 아트 사무실.<br />부서별 자리, 쓰는 도구, 하위 에이전트, 휴게실까지 한눈에 봅니다.</td>
      <td valign="top">모눈종이 위 연필 스케치와 형광펜 카드.<br />많은 세션을 글 중심으로 빠르게 훑기 좋습니다.</td>
    </tr>
  </tbody>
</table>

> [!TIP]
> 선택한 모양은 브라우저에 기억됩니다. 주소에 `?theme=sketch` 를 붙여 열 수도 있습니다.

<br />

### 오피스 & 직원 상세

직원(세션)이 부서(워크스페이스)별 자리에 앉아 있습니다. 층은 프로젝트입니다.

| 🏬 층 | 🗂️ 부서 | 🧑‍💻 직원 |
|:---:|:---:|:---:|
| 프로젝트 | 워크스페이스 | 세션 |

<br />

**자리 위 상태 표시**

| `작업 중` | **`Needs you!`** | **`완료!`** | `대기` | `확인 필요` |
|:---:|:---:|:---:|:---:|:---:|
| 쓰는 도구 표시 | 허락 대기 | 안 본 보고 | | |

<br />

**오른쪽 상세 패널** — 직원을 누르면 열립니다.

| 탭 | 하는 일 |
|---|---|
| 💬 **대화** | 지금까지의 대화를 보고 바로 지시 전송 |
| 🖥️ **화면** | 터미널 화면과 키 단추 |
| ℹ️ **정보** | 실행 환경과 조직 정보 |

<br />

**지시 보내기 & 세션 제어**

| 하고 싶은 것 | 방법 |
|---|---|
| 지시 보내기 | <kbd>Enter</kbd> |
| 줄바꿈 | <kbd>Shift</kbd> + <kbd>Enter</kbd> |
| 파일 첨부 | `📎` · 붙여넣기 · 끌어다 놓기 |
| 작업 중인 세션 멈추기 | **「■ 중단」** 또는 입력칸에서 <kbd>Esc</kbd> |
| 문맥을 비운 뒤 지시 보내기 | **「⋯ → /clear 후 보내기」** |
| 새 세션 만들기 | **「+ 새 일 시키기」** → 부서와 에이전트 고르기 |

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

<br />

### 결정 · 결재

세션들이 사용자에게 물어 온 것(**결정 카드**)과 허락 요청(**결재**)이 한곳에 모입니다.

**카드 한 장에 담기는 것**

> 📌 정할 것 &nbsp;→&nbsp; ❓ 뭐가 문제인지 &nbsp;→&nbsp; 🔎 예시 &nbsp;→&nbsp; 🅰️ 안(고르면 생기는 일)

답을 보내면 그 카드를 올린 세션에 **한 줄로** 들어가고, 다음 카드로 넘어갑니다.

<br />

**키보드로 빠르게**

| <kbd>a</kbd> <kbd>b</kbd> <kbd>c</kbd> | <kbd>j</kbd> <kbd>k</kbd> | <kbd>Enter</kbd> |
|:---:|:---:|:---:|
| 안 고르기 | 카드 이동 | 답 쓰기 |

<br />

**카드 정리 & 원문 확인**

| 단추 | 언제 쓰나 |
|---|---|
| **「보류」** | 지금 답하지 않을 카드 |
| **「대화에서 정함(닫기)」** | 대화로 이미 정한 카드 |
| **「지난 결정」** | 지난 카드 찾기 |
| **「올린 세션 →」** | 그 세션 대화를 카드 옆에 열기 |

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

<br />

### 편의 기능 & 사용 한도

| 기능 | 설명 |
|---|---|
| 🔔 **알림** | 위쪽 **「🔔 알림 켜기」** 를 누르면 허락 요청 · 완료 · 새 결정 카드를 브라우저 알림으로 받습니다.<br /><sub>탭 제목의 `(N)` 은 볼 것의 수입니다.</sub> |
| 🧪 **체험 모드** | `http://127.0.0.1:4777/?demo=1` 은 가상 데이터로 보여 줍니다.<br /><sub>아무 동작도 실제로 하지 않습니다.</sub> |
| 🪟 **Paradev 안에서 열기** | `?` 사용법 창에서 워크스페이스를 고르면 Paradev 탭으로 엽니다. |
| 📊 **사용 한도** | 메뉴 아래에 Claude 5시간 · 주간 사용률과 「오늘 +N%p」, Codex 사용률이 보입니다. |

<details>
<summary><strong>📊 Claude · Codex 사용 한도 표시 설정 자세히 보기</strong></summary>

<br />

- **Codex** 는 별도 설정 없이 자동으로 읽습니다.
- **Claude** 는 터미널 하단 상태줄(`tools/statusline.mjs`)이 적는 값을 읽으므로 `./install.sh --with-statusline` 이 필요합니다.
- 이 옵션은 Claude `settings.json` 을 백업한 뒤 `statusLine` 한 항목만 넣고, 이미 다른 상태줄이 있으면 건드리지 않습니다.
- 새로 여는 Claude 세션부터 보입니다.

</details>

<br />

## 안전하게 지키는 것

<table>
  <tr>
    <td width="33%" valign="top">

<br />

🔒 &nbsp;**로컬 전용 · 모델 호출 0회**

서버는 `127.0.0.1` 에만 열립니다.

외부 네트워크를 쓰지 않습니다.

</td>
    <td width="33%" valign="top">

<br />

👁️ &nbsp;**외부 기록은 읽기 전용**

Paradev · Claude · Codex 의 기록과 설정은 **읽기만** 합니다.

바꾸는 것은 사용자가 누른 동작뿐입니다.<br />
<sub>지시 보내기 · 키 · 새 세션 · 닫기 · 중단 · 결정 카드 보류/닫기</sub>

</td>
    <td width="33%" valign="top">

<br />

🗄️ &nbsp;**최소 저장 · `data/` 격리**

앱이 쓰는 파일은 `data/` 폴더에만 있습니다(git 제외).

보낸 지시는 시각 · 대상 · 글자 수만 남기고 **본문은 남기지 않습니다.**

</td>
  </tr>
</table>

<br />

## 세션이 사용자에게 물을 때 (결정 카드)

어느 프로젝트 세션이든 사용자에게 정할 것이 생기면 **대화창에 늘어놓지 말고 결정 카드를 올립니다.**

> 🧑‍💻 세션이 카드 올림 &nbsp;→&nbsp; 🗳️ 「결정」 화면에 뜸 &nbsp;→&nbsp; 🙋 사용자가 답함 &nbsp;→&nbsp; 📥 **카드를 올린 세션 터미널에** `[<카테고리> <id>] <답>` 한 줄로 들어옴
>
> <sub>여러 줄 답은 ` / ` 로 이어집니다.</sub>

| | |
|---|---|
| **도구** | `tools/decision_cards.py` |
| **카드 파일** | `data/decisions.json` |
| **답 받는 곳** | 늘 카드를 올린 세션(`--reply-terminal` 을 주면 그 값). 올린 뒤 「답 받는 곳」 한 줄로 알려 줍니다. |

> [!IMPORTANT]
> NER 밖 카드는 `--project` 를 꼭 적습니다.

<br />

### 명령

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

<br />

### 칸마다 쓰는 것

| 칸 | 쓰는 것 |
|---|---|
| `--ask` | 정할 것 하나만 묻는 한 문장. 물음표로 끝난다. |
| `--problem` | 뭐가 문제인지. 줄 하나에 사실 하나(여러 줄이면 여러 번). |
| `--example` | `예시 전체 \|\| 지금 \|\| 맞는 값 \|\| 왜` (뒤 두 칸은 없어도 됨). 원문은 자르지 않는다. 많으면 대표 몇 줄만, 나머지는 `--review` 파일로. |
| `--option` · `--effect` | 안의 이름(`ⓐ=…`)과 그 안을 고르면 실제로 생기는 일(`ⓐ=…`). |
| `--recommend` | `ⓐ — 이유` 꼴. |
| `--detail` | 더 볼 배경(화면에서는 「더 보기」로 접힘). 없어도 된다. |
| `--review` | 검수 파일(.html · .tsv · .csv · .md). 앱이 아는 부서 폴더나 `~/Desktop/connect_wave/.agent_workspace/` 안의 파일만 「열기」가 된다. |

> [!NOTE]
> `add` · `edit` · `check` 는 **꼴만** 검사합니다 — 물음표 · 안 두 개 이상 · 안마다 effect · 추천은 안 기호로 시작.
>
> 칸이 길면 저장한 뒤 「길다」 줄을 찍으니, 줄일 수 있는지 한 번 봅니다.

<br />

### 글 쓰는 법

사용자가 **카드만 보고 바로 고를 수 있게** 씁니다.

- ✂️ 결정에 필요한 것만
- 🚫 경과와 과정은 빼고
- 🔢 답이 달라지는 수치만
- 1️⃣ 같은 말은 한 번만
- 💬 풀이가 필요한 낱말은 쉬운 말로

<br />

### 답을 받은 뒤

- ⏸️ 사용자가 화면에서 **보류**하면 답 대신 `[<카테고리> <id>] 보류 — <사유>` 가 옵니다. 그 결정이 필요 없는 일을 이어 갑니다.
- ✅ 사용자와 **대화로** 답이 정해졌으면 올린 세션이 카드를 닫습니다(`status --status 끝`).

> [!TIP]
> **닫는 걸 잊지 않으려면** `tools/hooks/decision_remind.py` 를 Claude Code 설정의 `hooks.UserPromptSubmit` 에 아래처럼 등록해 둡니다. 사용자가 글을 보낼 때마다 이 세션의 열린 카드를 한 줄로 일러 줍니다.
>
> ```json
> {"hooks": [{"type": "command", "command": "python3 ~/agent-office/tools/hooks/decision_remind.py"}]}
> ```

<br />

## 개발

| 작업 | 명령 |
|---|---|
| ▶️ 로컬 실행 | `npm start` |
| 🧪 앱 테스트 | `npm test` |
| 🐍 카드 도구 테스트 | `python3 -m pytest tools/tests` |

> [!NOTE]
> `npm test` 는 가짜 HOME 과 임시 `data/` 에서 돌아 실제 기록을 건드리지 않습니다.

<br />

**관련 문서**

| 문서 | 내용 |
|---|---|
| 📘 [CONTRACT.md](CONTRACT.md) | 지켜야 할 규칙 · 데이터 출처 · API |
| 🧭 [NEXT.md](NEXT.md) | 지금 진행 중인 일 |
| 📝 [SPEC.md](SPEC.md) | 처음 요구사항 |

<br />

<details>
<summary><strong>🧱 코드 구조</strong></summary>

<br />

```text
server.js                  서버
lib/                       서버
public/
└─ js/
   ├─ main.js              오피스 · 메뉴 · 화면 전환
   ├─ chat.js              상세 · 대화
   ├─ composer.js          입력창
   ├─ decisions.js         결정
   ├─ reports.js           보고함
   ├─ approval.js          결재
   ├─ notify.js            알림
   ├─ newtask.js           새 일 · 부서
   ├─ office.js            ┐ 두 가지 오피스 그림
   └─ sketch-office.js     ┘
```

</details>

<details>
<summary><strong>🎨 캐릭터 스프라이트 바꾸기</strong></summary>

<br />

`public/sprites/claude.png` · `codex.png` 를 같은 규격의 PNG 로 덮어쓰면 바로 바뀝니다.

| 항목 | 규격 |
|---|---|
| 칸 크기 | `192×208` |
| 배열 | `8열 × 9행` |
| 행(동작) | `idle` · `run-right` · `run-left` · `waving` · `jumping` · `failed` · `waiting` · `running` · `review` |

지금 그림은 `tools/make-placeholder-sprites.js` 로 만든 임시 그림입니다.

</details>

<br />

---

<div align="center">

<sub><b>야근없는회사</b> — 직원은 AI, 퇴근은 대표님</sub>

<sub><a href="#top">↑ 맨 위로</a></sub>

</div>
