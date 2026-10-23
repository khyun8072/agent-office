#!/bin/bash
# 야근없는회사 설치 — 이 컴퓨터의 Superset 을 보는 로컬 앱을 로그인 때 자동으로 띄운다.
# 사용: ./install.sh                   (기본 포트 4777)
#       PORT=4800 ./install.sh         (다른 포트)
#       ./install.sh --with-statusline (Claude 터미널 하단 사용량 상태줄도 설정 — 묻지 않고)
#       ./install.sh --auto-update     (15분마다 GitHub 새 버전 받기 — 묻지 않고)
#       ./install.sh --uninstall
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-4777}"
LABEL="com.${USER}.agent-office"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
ULABEL="com.${USER}.agent-office.update"
UPLIST="$HOME/Library/LaunchAgents/$ULABEL.plist"
has() { for a in "${ARGS[@]:-}"; do [[ "$a" == "$1" ]] && return 0; done; return 1; }
ARGS=("$@")
UID_="$(id -u)"

if has --uninstall; then
  launchctl bootout "gui/$UID_/$LABEL" 2>/dev/null || true
  launchctl bootout "gui/$UID_/$ULABEL" 2>/dev/null || true
  rm -f "$PLIST" "$UPLIST"
  echo "자동 시작을 껐어요. 앱 폴더($DIR)는 그대로 있어요."
  exit 0
fi

# 1) Node 22.5+ (node:sqlite 가 필요)
NODE="$(command -v node || true)"
if [[ -z "$NODE" ]]; then echo "Node 가 없어요. https://nodejs.org 에서 22.5 이상을 설치하세요 (brew install node)."; exit 1; fi
if ! "$NODE" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)'; then
  echo "Node $("$NODE" -v) 는 너무 낮아요. 22.5 이상이 필요해요."; exit 1
fi

# 2) Superset
if [[ ! -x "$HOME/.superset/bin/superset" ]]; then echo "Superset CLI(~/.superset/bin/superset)가 없어요. Superset 데스크톱 앱을 먼저 설치·실행하세요."; exit 1; fi
if ! ls "$HOME"/.superset/host/*/host.db >/dev/null 2>&1; then echo "주의: ~/.superset/host/*/host.db 가 아직 없어요. Superset 을 한 번 실행한 뒤 다시 확인하세요."; fi

# 3) 자동 시작(launchd)
mkdir -p "$DIR/data" "$HOME/Library/LaunchAgents"
sed -e "s#__LABEL__#$LABEL#g" -e "s#__NODE__#$NODE#g" -e "s#__DIR__#$DIR#g" -e "s#__PORT__#$PORT#g" -e "s#__HOME__#$HOME#g" \
  "$DIR/tools/agent-office.plist.template" > "$PLIST"
launchctl bootout "gui/$UID_/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$UID_" "$PLIST"

# 4) Claude 상태줄(터미널 하단 5h·wk·ctx 막대) — 사이드바 「사용 한도」의 Claude 값도 여기서 읽는다.
#    기존 statusLine 이 있으면 절대 바꾸지 않는다. 바꿀 때는 settings.json 을 먼저 백업한다.
CFG="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"; SETTINGS="$CFG/settings.json"
want=""
if has --with-statusline; then want=y
elif [[ -t 0 ]]; then read -r -p "Claude 터미널 하단 사용량 상태줄도 설정할까요? (기존 상태줄이 있으면 건드리지 않아요) [y/N] " want || true; fi
if [[ "$want" =~ ^[yY] ]]; then
  "$NODE" - "$SETTINGS" "$DIR/tools/statusline.mjs" <<'JS'
const fs = require('fs'); const [file, script] = process.argv.slice(2);
let s = {}; try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') { console.log(`settings.json 을 읽지 못해 상태줄은 건너뛰어요: ${e.message}`); process.exit(0); } }
if (s.statusLine) { console.log(`이미 상태줄이 있어 바꾸지 않았어요: ${JSON.stringify(s.statusLine.command || s.statusLine)}`); process.exit(0); }
if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak-agent-office`);
fs.mkdirSync(require('path').dirname(file), { recursive: true });
s.statusLine = { type: 'command', command: `node ${JSON.stringify(script)}` };
fs.writeFileSync(file, JSON.stringify(s, null, 2) + '\n');
console.log(`상태줄을 설정했어요 (${file}${fs.existsSync(file + '.bak-agent-office') ? ', 백업: settings.json.bak-agent-office' : ''}). 새로 여는 Claude 세션부터 보여요.`);
JS
fi

# 5) 자동 업데이트(선택) — 15분마다 origin/main 을 fast-forward 로 받고, 바뀌면 서버를 다시 켠다(열린 화면은 스스로 새로고침).
upd=""
if has --auto-update; then upd=y
elif [[ -t 0 ]]; then read -r -p "GitHub 에 올라온 새 버전을 15분마다 자동으로 받을까요? [y/N] " upd || true; fi
if [[ "$upd" =~ ^[yY] ]]; then
  if ! (cd "$DIR" && GIT_TERMINAL_PROMPT=0 git fetch -q origin main); then
    echo "주의: GitHub 에서 받아오지 못했어요(비공개 저장소면 'gh auth login' 후 'gh auth setup-git'). 자동 업데이트는 설정하되, 실패하면 data/update.log 에 남아요."
  fi
  sed -e "s#__LABEL__#$ULABEL#g" -e "s#__DIR__#$DIR#g" -e "s#__HOME__#$HOME#g" -e "s#__USER__#$USER#g" "$DIR/tools/agent-office-update.plist.template" > "$UPLIST"
  launchctl bootout "gui/$UID_/$ULABEL" 2>/dev/null || true
  launchctl bootstrap "gui/$UID_" "$UPLIST"
  echo "자동 업데이트를 켰어요 (기록: $DIR/data/update.log)."
fi

for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://127.0.0.1:$PORT/api/state" >/dev/null 2>&1; then
    echo "설치 완료: http://127.0.0.1:$PORT"
    echo "- Chrome 에서 열고 ⋮ → 전송, 저장, 공유 → 「페이지를 앱으로 설치」 하면 Dock 앱으로 쓸 수 있어요."
    [[ "$want" =~ ^[yY] ]] || echo "- Claude 사용 한도(5시간·주간)도 보려면: ./install.sh --with-statusline"
    [[ "$upd" =~ ^[yY] ]] || echo "- 새 버전을 자동으로 받으려면: ./install.sh --auto-update"
    exit 0
  fi
  sleep 1
done
echo "서버가 아직 응답하지 않아요. 로그를 확인하세요: $DIR/data/server.log"; exit 1
