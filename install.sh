#!/bin/bash
# 야근없는회사 설치 — 이 컴퓨터의 Superset 을 보는 로컬 앱을 로그인 때 자동으로 띄운다.
# 사용: ./install.sh            (기본 포트 4777)
#       PORT=4800 ./install.sh  (다른 포트)
#       ./install.sh --uninstall
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
PORT="${PORT:-4777}"
LABEL="com.${USER}.agent-office"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
UID_="$(id -u)"

if [[ "${1:-}" == "--uninstall" ]]; then
  launchctl bootout "gui/$UID_/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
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

for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://127.0.0.1:$PORT/api/state" >/dev/null 2>&1; then
    echo "설치 완료: http://127.0.0.1:$PORT"
    echo "- Chrome 에서 열고 ⋮ → 전송, 저장, 공유 → 「페이지를 앱으로 설치」 하면 Dock 앱으로 쓸 수 있어요."
    echo "- Claude 사용 한도(5시간·주간)를 보려면 README 의 「Claude 사용 한도」를 따라 상태줄을 설정하세요 (선택)."
    exit 0
  fi
  sleep 1
done
echo "서버가 아직 응답하지 않아요. 로그를 확인하세요: $DIR/data/server.log"; exit 1
