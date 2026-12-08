#!/usr/bin/env python3
"""Claude Code UserPromptSubmit hook — 이 터미널이 답을 받는 열린 결정 카드를 한 줄로 일러 준다.

사용자가 카드 화면이 아니라 대화로 답을 정해 버리면 카드가 「결정 대기」에 남는다. 그래서 사용자가 글을 보낼 때마다
이 세션에 열린 카드(답 필요 · 검수뷰 확인 · 보류)가 있으면 stdout 에 한 줄을 찍어, 세션이 스스로 카드를 끝내거나 고치게 한다.
카드 답 꼴(「[<주제> <id>] …」)로 들어온 글에는 찍지 않는다. 카드가 없거나 터미널을 모르거나 무엇이든 읽지 못하면
아무것도 찍지 않고 exit 0 — 사용자의 글을 막지 않는다. 빨리 끝나야 해서 카드 json 만 읽는다(decision_cards.py 를 import 하지 않는다).

stdin: Claude Code 가 주는 JSON(`prompt` 칸). 환경: SUPERSET_TERMINAL_ID(이 터미널), DECISIONS_FILE(시험용 카드 파일)."""
import json
import os
import re
import sys

MINE = ("답 필요", "검수뷰 확인", "보류")
ANSWER = re.compile(r"\s*\[[^\]\n]* [A-Z]+\d+\]")  # 「[<주제> <id>] …」 — 화면에서 온 카드 답 · 보류 알림
SHOW = 5  # 이보다 많으면 앞의 것만 싣고 「외 N장」
TOOLS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def remind():
    term = os.environ.get("SUPERSET_TERMINAL_ID", "")
    if not term:
        return ""
    prompt = json.load(sys.stdin).get("prompt")
    if not isinstance(prompt, str) or ANSWER.match(prompt):
        return ""
    path = os.environ.get("DECISIONS_FILE") or os.path.join(os.path.dirname(TOOLS), "data", "decisions.json")
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    top = data.get("reply_terminal") or ""  # 카드에 답 받을 터미널이 없으면 파일의 기본값
    cards = [i for i in data["items"] if isinstance(i, dict) and i.get("status") in MINE and (i.get("reply_terminal") or top) == term]
    if not cards:
        return ""
    shown = " · ".join(f"{i.get('id')} {i.get('ask')}" + (" (보류)" if i.get("status") == "보류" else "") for i in cards[:SHOW])
    more = f" 외 {len(cards) - SHOW}장(mine 으로 전체)" if len(cards) > SHOW else ""
    tool = os.path.join(TOOLS, "decision_cards.py").replace(os.path.expanduser("~"), "~", 1)
    return (f"열린 결정 카드 {len(cards)}장: {shown}{more} — 이 대화로 답이 났으면 python3 {tool} status --id <id> --status 끝, "
            "물음이나 안이 바뀌었으면 edit, 사용자가 미루자고 하면 status --id <id> --status 보류")


if __name__ == "__main__":
    try:
        line = remind()
        if line:
            print(line)
    except Exception:  # 무엇이 잘못돼도 사용자의 글은 그대로 간다
        pass
    sys.exit(0)
