#!/bin/bash
# 자동 업데이트: GitHub(origin/main)에 새 커밋이 있으면 fast-forward 로만 받고 서버를 다시 켠다.
# launchd 가 15분마다 실행(install.sh --auto-update). 이 폴더에서 직접 고친 내용이 있으면 아무것도 하지 않는다.
set -u
DIR="$(cd "$(dirname "$0")/.." && pwd)"; cd "$DIR" || exit 0
export GIT_TERMINAL_PROMPT=0
now() { date '+%Y-%m-%d %H:%M:%S'; }
before="$(git rev-parse HEAD 2>/dev/null)" || exit 0
if ! git fetch -q origin main 2>/tmp/agent-office-fetch.$$; then echo "$(now) fetch 실패: $(head -c 300 /tmp/agent-office-fetch.$$)"; rm -f /tmp/agent-office-fetch.$$; exit 0; fi
rm -f /tmp/agent-office-fetch.$$
[ "$before" = "$(git rev-parse origin/main)" ] && exit 0
if ! git diff --quiet || ! git diff --cached --quiet; then echo "$(now) 이 폴더에 직접 고친 내용이 있어 건너뜀"; exit 0; fi
if ! git merge -q --ff-only origin/main; then echo "$(now) fast-forward 가 안 돼 건너뜀"; exit 0; fi
launchctl kickstart -k "gui/$(id -u)/com.${USER}.agent-office"
echo "$(now) 업데이트 ${before:0:7} -> $(git rev-parse --short HEAD)"
