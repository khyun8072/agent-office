"""hooks/decision_remind.py 시험 — 임시 카드 파일만 읽는다(DECISIONS_FILE)."""
import json
import os
import subprocess
import sys
import time

import pytest

TOOLS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOOK = os.path.join(TOOLS, "hooks", "decision_remind.py")
ME = "t-me"


def card(iid, status="답 필요", term=ME, ask=None):
    return {"id": iid, "category": "배포", "ask": ask or f"{iid} 을 오늘 배포할까요?", "status": status, "reply_terminal": term}


@pytest.fixture
def cards(tmp_path):
    p = tmp_path / "cards.json"

    def write(items, top=""):
        p.write_text(json.dumps({"reply_terminal": top, "items": items}, ensure_ascii=False), encoding="utf-8")
        return str(p)
    return write


def hook(path, prompt="그건 내일 하자", term=ME, stdin=None):
    env = {k: v for k, v in os.environ.items() if k not in ("SUPERSET_TERMINAL_ID", "DECISIONS_FILE")}
    if term is not None:
        env["SUPERSET_TERMINAL_ID"] = term
    if path is not None:
        env["DECISIONS_FILE"] = path
    data = json.dumps({"hook_event_name": "UserPromptSubmit", "prompt": prompt}, ensure_ascii=False) if stdin is None else stdin
    return subprocess.run([sys.executable, HOOK], input=data, capture_output=True, text=True, env=env)


def test_open_cards_are_named_in_one_line(cards):
    p = cards([card("B1"), card("B2", "보류"), card("B3", "검수뷰 확인"), card("B4", "끝"), card("B5", "전달됨"), card("B6", term="t-other")])
    r = hook(p)
    assert r.returncode == 0 and r.stderr == ""
    assert r.stdout.count("\n") == 1
    assert r.stdout.startswith("열린 결정 카드 3장: B1 B1 을 오늘 배포할까요? · B2 B2 을 오늘 배포할까요? (보류) · B3 B3 을 오늘 배포할까요? — ")
    for word in ("decision_cards.py status --id <id> --status 끝", "edit", "--status 보류"):
        assert word in r.stdout
    for gone in ("B4", "B5", "B6"):
        assert gone not in r.stdout


def test_card_without_its_own_terminal_uses_the_files(cards):
    p = cards([card("A1", term=""), card("A2", term="t-other")], top=ME)
    assert hook(p).stdout.startswith("열린 결정 카드 1장: A1 ")
    assert hook(p, term="t-nobody").stdout == ""


def test_nothing_when_no_open_card_here(cards):
    r = hook(cards([card("B4", "끝"), card("B6", term="t-other")]))
    assert (r.returncode, r.stdout, r.stderr) == (0, "", "")


@pytest.mark.parametrize("prompt", ["[배포 B1] ⓐ 오늘 배포", "  [커피_차 A12] 보류 — 내일", "[배포 B1] 보류"])
def test_nothing_when_the_prompt_is_a_card_answer(cards, prompt):
    r = hook(cards([card("B1")]), prompt=prompt)
    assert (r.returncode, r.stdout) == (0, "")


@pytest.mark.parametrize("prompt", ["[보고] DONE — 끝났습니다", "B1 은 ⓐ 로 하자", "이건 [배포 B1] 얘긴데", "[배포 b1] 소문자 id"])
def test_other_prompts_still_remind(cards, prompt):
    assert hook(cards([card("B1")]), prompt=prompt).stdout.startswith("열린 결정 카드 1장: B1 ")


def test_no_terminal_matches_no_card(cards):
    """터미널을 모르면, 답 받을 터미널이 비어 있는 카드(파일 기본값도 없음)도 내 카드로 치지 않는다."""
    p = cards([card("A1", term="")], top="")
    for term in (None, ""):
        r = hook(p, term=term)
        assert (r.returncode, r.stdout) == (0, "")


def test_many_cards_are_cut_short(cards):
    r = hook(cards([card(f"B{n}") for n in range(1, 9)]))
    assert r.stdout.startswith("열린 결정 카드 8장: B1 ") and "B5 " in r.stdout and "B6 " not in r.stdout and "외 3장" in r.stdout


def test_silent_and_exit_0_when_anything_is_missing_or_broken(cards, tmp_path):
    p = cards([card("B1")])
    broken = tmp_path / "broken.json"
    broken.write_text('{"items": [ 깨짐', encoding="utf-8")
    odd = tmp_path / "odd.json"
    odd.write_text('{"items": "목록 아님"}', encoding="utf-8")
    for r in (hook(p, term=None), hook(p, term=""), hook(str(tmp_path / "none.json")), hook(str(broken)), hook(str(odd)),
              hook(p, stdin="json 아님"), hook(p, stdin=""), hook(p, stdin='{"no_prompt": 1}'), hook(p, stdin='["목록"]')):
        assert (r.returncode, r.stdout, r.stderr) == (0, "", "")


def test_fast_enough_for_every_prompt(cards):
    """글을 보낼 때마다 돌므로 0.3초 안에 끝나야 한다(세 번 가운데 가장 빠른 것 · 카드 200장)."""
    p = cards([card(f"B{n}", "끝" if n % 3 else "답 필요", term=ME if n % 2 else "t-other") for n in range(1, 201)])
    best = 9.0
    for _ in range(3):
        t = time.perf_counter()
        assert hook(p).stdout.startswith("열린 결정 카드 ")
        best = min(best, time.perf_counter() - t)
    assert best < 0.3, best


def test_reads_only_the_json():
    """도구 전체를 import 하지 않는다(빨리 끝나야 하고, 도구가 깨져도 hook 은 돈다)."""
    src = open(HOOK, encoding="utf-8").read()
    assert "import decision_cards" not in src and "from decision_cards" not in src and "argparse" not in src
