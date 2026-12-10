"""decision_cards.py 시험 — 임시 경로만 쓴다(기본 데이터 파일 무접촉)."""
import json
import os
import subprocess
import sys

import pytest

TOOLS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGET = os.path.join(TOOLS, "decision_cards.py")


@pytest.fixture
def env(tmp_path):
    q = tmp_path / "queue.json"
    q.write_text(json.dumps({"카테고리": [{"중분류": "메인보드"}, {"중분류": "가습기"}]}, ensure_ascii=False))
    return {"file": str(tmp_path / "cards.json"), "queue": str(q), "tmp": tmp_path}


def run(env, *args):
    e = {k: v for k, v in os.environ.items() if k != "SUPERSET_TERMINAL_ID"}  # 시험을 돌리는 세션의 터미널이 카드에 섞이지 않게
    return subprocess.run([sys.executable, TARGET, "--file", env["file"], "--queue", env["queue"], *args],
                          capture_output=True, text=True, env=e)


OK_ASK = "이대로 서빙할까요?"
OK_PROBLEM = ["--problem", "남은 줄이 있다"]
OK_OPTIONS = ["--option", "ⓐ=가", "--effect", "ⓐ=내일 나간다", "--option", "ⓑ=나", "--effect", "ⓑ=한 주 밀린다"]
OK_CARD = OK_PROBLEM + OK_OPTIONS


def add(env, iid, cat="메인보드", *extra, ask=OK_ASK, base=OK_CARD):
    """열린 카드 꼴(물음 하나 · problem · 안 둘과 effect)을 지키는 기본 카드. ask 와 base 는 바꿔 줄 수 있다."""
    return run(env, "add", "--id", iid, "--category", cat, "--ask", ask, *base, *extra)


def test_add_then_list(env):
    r = add(env, "A605", "메인보드", "--option", "ⓒ=a=b", "--effect", "ⓒ=x=y", "--name", "상품 전체")
    assert r.returncode == 0, r.stderr
    d = json.load(open(env["file"], encoding="utf-8"))
    assert d["items"][0]["options"][2] == {"key": "ⓒ", "text": "a=b", "effect": "x=y"}
    assert d["items"][0]["status"] == "답 필요"
    out = run(env, "list").stdout
    assert "A605" in out and "답할 것 1건 — 메인보드" in out


def test_duplicate_id_rejected(env):
    assert add(env, "A1").returncode == 0
    assert add(env, "A1").returncode == 1


def test_multi_category_rejected(env):
    r = add(env, "A2", "메인보드 · 가습기")
    assert r.returncode == 1 and "카테고리 하나만" in r.stderr


def test_common_allowed(env):
    assert add(env, "A3", "공통").returncode == 0


def test_missing_review_rejected(env):
    assert add(env, "A4", "메인보드", "--review", "/nonexistent/x.html").returncode == 1
    ok = env["tmp"] / "v.html"
    ok.write_text("x")
    assert add(env, "A5", "메인보드", "--review", str(ok)).returncode == 0


def test_truncated_name_rejected(env):
    assert add(env, "A6", "메인보드", "--name", "상품명…").returncode == 1
    assert add(env, "A7", "메인보드", "--name", "상품명...").returncode == 1


def test_say_appends_thread(env):
    add(env, "A8")
    assert run(env, "say", "--id", "A8", "--who", "사용자", "--text", "ⓐ").returncode == 0
    t = json.load(open(env["file"], encoding="utf-8"))["items"][0]["thread"]
    assert t[0]["who"] == "사용자" and t[0]["text"] == "ⓐ"
    assert run(env, "say", "--id", "A8", "--who", "감독-제습기", "--text", "x").returncode == 0  # 다른 세션도 제 이름으로 답을 단다
    assert run(env, "say", "--id", "A8", "--who", " ", "--text", "x").returncode != 0


def test_status_removes_from_open(env):
    add(env, "A9")
    assert "A9" in run(env, "list", "--open").stdout
    assert run(env, "status", "--id", "A9", "--status", "끝").returncode == 0
    assert "A9" not in run(env, "list", "--open").stdout


def test_reply_terminal_creates_file(env):
    assert run(env, "reply-terminal", "--terminal", "T1").returncode == 0
    assert json.load(open(env["file"]))["reply_terminal"] == "T1"


def test_check_flags_broken(env):
    add(env, "A10")
    d = json.load(open(env["file"], encoding="utf-8"))
    d["items"][0]["status"] = "엉뚱"
    d["items"][0]["category"] = "없는곳"
    d["items"][0]["ask"] = "가\n나"
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    r = run(env, "check")
    assert r.returncode == 1
    assert r.stdout.count("✗ A10") >= 3


def test_check_ok(env):
    add(env, "A11")
    assert run(env, "check").returncode == 0


def test_corrupt_json_add_exit2_untouched(env):
    open(env["file"], "w").write("{깨진")
    r = add(env, "A12")
    assert r.returncode == 2
    assert open(env["file"]).read() == "{깨진"


def test_urgent_first_then_id_desc(env):
    for i in ("A1", "A5", "A3"):
        add(env, i)
    add(env, "A2", "메인보드", "--urgent")
    out = run(env, "list").stdout
    pos = [out.index(f"{i} [") for i in ("A2", "A5", "A3", "A1")]
    assert pos == sorted(pos)


def test_say_and_status_touch_only_that_card_updated(env):
    add(env, "A1")
    add(env, "A2")
    d = json.load(open(env["file"], encoding="utf-8"))
    assert all(i["updated"] for i in d["items"])
    for i in d["items"]:
        i["updated"] = "2000-01-01T00:00:00"
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    run(env, "say", "--id", "A1", "--who", "사용자", "--text", "x")
    d = {i["id"]: i for i in json.load(open(env["file"], encoding="utf-8"))["items"]}
    assert d["A1"]["updated"] != "2000-01-01T00:00:00"
    assert d["A2"]["updated"] == "2000-01-01T00:00:00"
    run(env, "status", "--id", "A2", "--status", "끝")
    d = {i["id"]: i for i in json.load(open(env["file"], encoding="utf-8"))["items"]}
    assert d["A2"]["updated"] != "2000-01-01T00:00:00"


def test_check_flags_missing_item_updated(env):
    add(env, "A1")
    d = json.load(open(env["file"], encoding="utf-8"))
    del d["items"][0]["updated"]
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    r = run(env, "check")
    assert r.returncode == 1 and "✗ A1 updated" in r.stdout


def test_slash_category_stored_as_folder_name(tmp_path):
    import json, subprocess, sys
    q = tmp_path / "queue.json"
    q.write_text(json.dumps({"카테고리": [{"중분류": "커피/차"}]}, ensure_ascii=False))
    f = tmp_path / "cards.json"
    tool = str((__import__("pathlib").Path(__file__).parent.parent / "decision_cards.py"))
    for i, cat in enumerate(["커피/차", "커피_차"]):
        r = subprocess.run([sys.executable, tool, "--file", str(f), "--queue", str(q), "add",
                            "--id", f"A{i+1}", "--category", cat, "--ask", "이대로 서빙할까요?", *OK_CARD])
        assert r.returncode == 0
    assert [i["category"] for i in json.loads(f.read_text())["items"]] == ["커피_차", "커피_차"]


def card(env, iid):
    return {i["id"]: i for i in json.load(open(env["file"], encoding="utf-8"))["items"]}[iid]


def edit_env(env):
    add(env, "A611", "메인보드", "--option", "ⓒ=다", "--effect", "ⓒ=없던 일이 된다", "--recommend", "ⓐ · 근거")
    add(env, "A612")
    d = json.load(open(env["file"], encoding="utf-8"))
    for i in d["items"]:
        i["updated"] = "2000-01-01T00:00:00"
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)


def test_edit_add_and_change_option(env):
    edit_env(env)
    r = run(env, "edit", "--id", "A611", "--option", "ⓓ=라", "--effect", "ⓓ=새 일", "--option", "ⓐ=가2")
    assert r.returncode == 0, r.stderr
    c = card(env, "A611")
    assert [(o["key"], o["text"]) for o in c["options"]] == [("ⓐ", "가2"), ("ⓑ", "나"), ("ⓒ", "다"), ("ⓓ", "라")]
    assert c["options"][3]["effect"] == "새 일"
    assert c["changed"]["what"] == ["안 ⓓ 추가", "안 ⓐ 글 바뀜"]
    assert card(env, "A612")["updated"] == "2000-01-01T00:00:00"
    assert card(env, "A611")["updated"] != "2000-01-01T00:00:00"


def test_edit_drop_option(env):
    edit_env(env)
    assert run(env, "edit", "--id", "A611", "--drop-option", "ⓑ").returncode == 0
    assert [o["key"] for o in card(env, "A611")["options"]] == ["ⓐ", "ⓒ"]
    assert card(env, "A611")["changed"]["what"] == ["안 ⓑ 뺌"]


def test_edit_drop_missing_option_rejected(env):
    edit_env(env)
    before = open(env["file"], encoding="utf-8").read()
    assert run(env, "edit", "--id", "A611", "--drop-option", "ⓩ").returncode == 1
    assert open(env["file"], encoding="utf-8").read() == before


def test_edit_recommend_and_only_real_changes(env):
    edit_env(env)
    r = run(env, "edit", "--id", "A611", "--recommend", "ⓑ · 새 근거", "--option", "ⓑ=나", "--no-urgent")
    assert r.returncode == 0
    c = card(env, "A611")
    assert c["recommend"] == "ⓑ · 새 근거"
    assert c["changed"]["what"] == ["추천 바뀜"]
    assert "바뀜(" in run(env, "list").stdout


def test_edit_no_change_rejected_file_untouched(env):
    edit_env(env)
    before = open(env["file"], encoding="utf-8").read()
    assert run(env, "edit", "--id", "A611").returncode == 1
    assert run(env, "edit", "--id", "A611", "--recommend", "ⓐ · 근거", "--option", "ⓐ=가").returncode == 1
    assert open(env["file"], encoding="utf-8").read() == before


def test_edit_second_overwrites_changed(env):
    edit_env(env)
    run(env, "edit", "--id", "A611", "--option", "ⓓ=라", "--effect", "ⓓ=새 일")
    run(env, "edit", "--id", "A611", "--urgent", "--name", "상품 하나")
    assert card(env, "A611")["changed"]["what"] == ["상품명 1줄 추가", "급함 켬"]
    assert run(env, "edit", "--id", "A611", "--name", "상품 하나").returncode == 1


def test_check_changed_shape(env):
    edit_env(env)
    d = json.load(open(env["file"], encoding="utf-8"))
    d["items"][0]["changed"] = {"at": "x", "what": []}
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    r = run(env, "check")
    assert r.returncode == 1 and "✗ A611 changed" in r.stdout


def _run(f, q, *args):
    import subprocess, sys, pathlib
    tool = str(pathlib.Path(__file__).parent.parent / "decision_cards.py")
    return subprocess.run([sys.executable, tool, "--file", str(f), "--queue", str(q), *args], capture_output=True, text=True)


def test_detail_and_viewable_review(tmp_path):
    import json
    q = tmp_path / "queue.json"; q.write_text(json.dumps({"카테고리": [{"중분류": "제습기"}]}, ensure_ascii=False))
    f = tmp_path / "cards.json"; bad = tmp_path / "x.json"; bad.write_text("{}"); ok = tmp_path / "x.md"; ok.write_text("x")
    base = ["add", "--id", "A1", "--category", "제습기", "--ask", OK_ASK, *OK_CARD]
    assert _run(f, q, *base, "--review", str(bad)).returncode == 1
    assert not f.exists()
    assert _run(f, q, *base, "--review", str(ok), "--detail", "배경:\n1. 가").returncode == 0
    assert json.loads(f.read_text())["items"][0]["detail"] == "배경:\n1. 가"
    r = _run(f, q, "edit", "--id", "A1", "--detail", "배경:\n1. 다")
    assert r.returncode == 0 and "설명 바뀜" in r.stdout
    assert "| 1. 다" in _run(f, q, "list").stdout


def test_other_project_card(tmp_path, monkeypatch):
    import json, os, subprocess, sys, pathlib
    q = tmp_path / "queue.json"; q.write_text(json.dumps({"카테고리": [{"중분류": "제습기"}]}, ensure_ascii=False))
    f = tmp_path / "cards.json"
    tool = str(pathlib.Path(__file__).parent.parent / "decision_cards.py")
    base = [sys.executable, tool, "--file", str(f), "--queue", str(q), "add", "--category", "배포", "--ask", OK_ASK, *OK_CARD]
    env = {k: v for k, v in os.environ.items() if k != "SUPERSET_TERMINAL_ID"}
    assert subprocess.run(base + ["--id", "A1"], env=env).returncode == 1            # NER 인데 queue 밖
    assert subprocess.run(base + ["--id", "B1", "--project", "help-ai-bot"], env=env).returncode == 1   # 터미널 없음
    assert subprocess.run(base + ["--id", "B1", "--project", "help-ai-bot"], env={**env, "SUPERSET_TERMINAL_ID": "t-1"}).returncode == 0
    it = json.loads(f.read_text())["items"][0]
    assert (it["project"], it["reply_terminal"], it["category"]) == ("help-ai-bot", "t-1", "배포")
    assert subprocess.run([sys.executable, tool, "--file", str(f), "--queue", str(q), "check"], env=env).returncode == 0


def test_open_card_ask_must_end_with_question_mark(env):
    r = add(env, "A1", "메인보드", ask="이대로 서빙한다")
    assert r.returncode == 1 and "물음표" in r.stderr and not os.path.exists(env["file"])


def test_open_card_ask_ellipsis_rejected(env):
    for ask in ("이대로…서빙할까요?", "이대로...서빙할까요?"):
        r = add(env, "A1", "메인보드", ask=ask)
        assert r.returncode == 1 and "줄임표" in r.stderr


def test_open_card_needs_problem(env):
    r = add(env, "A1", base=OK_OPTIONS)
    assert r.returncode == 1 and "problem 이 없다" in r.stderr
    assert add(env, "A1", base=OK_OPTIONS + ["--problem", " "]).returncode == 1


def test_answer_card_needs_two_options(env):
    r = add(env, "A1", base=OK_PROBLEM + ["--option", "ⓐ=가", "--effect", "ⓐ=내일 나간다"])
    assert r.returncode == 1 and "2개 이상" in r.stderr
    assert add(env, "A2", base=OK_PROBLEM).returncode == 1


def test_answer_card_needs_effect_on_every_option(env):
    r = add(env, "A1", "메인보드", "--option", "ⓒ=다")
    assert r.returncode == 1 and "안 ⓒ 에 effect 가 없다" in r.stderr
    assert "ⓐ" not in r.stderr


def test_review_card_may_have_no_options(env):
    assert add(env, "A1", "메인보드", "--status", "검수뷰 확인", base=OK_PROBLEM).returncode == 0
    assert run(env, "check").returncode == 0


def test_recommend_must_start_with_option_key(env):
    r = add(env, "A1", "메인보드", "--recommend", "지금 판이 낫다")
    assert r.returncode == 1 and "안 기호로 시작" in r.stderr
    assert add(env, "A2", "메인보드", "--recommend", "ⓩ — 없는 안").returncode == 1
    assert add(env, "A3", "메인보드", "--recommend", "ⓑ — 남은 줄이 적다").returncode == 0


def test_example_columns_and_truncated_name(env):
    assert add(env, "A1", "메인보드", "--example", "상품 전체 원문 || 시리즈 빈칸 || 시리즈 n9 || 학습데이터에 1줄뿐", "--example", "설정 파일 || 꺼짐").returncode == 0
    assert card(env, "A1")["examples"] == [
        {"name": "상품 전체 원문", "now": "시리즈 빈칸", "want": "시리즈 n9", "why": "학습데이터에 1줄뿐"},
        {"name": "설정 파일", "now": "꺼짐", "want": "", "why": ""}]
    for bad in ("상품명만", "상품명 || ", " || 지금", "가 || 나 || 다 || 라 || 마"):
        r = add(env, "A2", "메인보드", "--example", bad)
        assert r.returncode == 1 and "--example" in r.stderr, bad
    for cut in ("상품명… || 빈칸", "상품명... || 빈칸"):
        r = add(env, "A2", "메인보드", "--example", cut)
        assert r.returncode == 1 and "잘렸다" in r.stderr


def test_effect_needs_existing_option(env):
    r = add(env, "A1", "메인보드", "--effect", "ⓩ=없는 안")
    assert r.returncode == 1 and "안 ⓩ 가 없다" in r.stderr
    assert add(env, "A1", "메인보드", "--effect", "꼴이 아님").returncode == 1


def test_edit_effect_problem_examples(env):
    edit_env(env)
    r = run(env, "edit", "--id", "A611", "--effect", "ⓐ=모레 나간다", "--problem", "첫 줄", "--problem", "둘째 줄", "--example", "상품 가 || 빈칸 || n9")
    assert r.returncode == 0, r.stderr
    c = card(env, "A611")
    assert c["options"][0]["effect"] == "모레 나간다" and c["problem"] == "첫 줄\n둘째 줄"
    assert c["changed"]["what"] == ["안 ⓐ 글 바뀜", "예시 1줄 추가", "문제 바뀜"]
    assert run(env, "edit", "--id", "A611", "--effect", "ⓐ=모레 나간다", "--example", "상품 가 || 빈칸 || n9").returncode == 1  # 바뀐 것 없음
    r = run(env, "edit", "--id", "A611", "--clear-examples", "--example", "상품 나 || 빈칸")
    assert r.returncode == 0 and [e["name"] for e in card(env, "A611")["examples"]] == ["상품 나"]
    assert card(env, "A611")["changed"]["what"] == ["예시 비움", "예시 1줄 추가"]
    out = run(env, "list").stdout
    assert "문제: 둘째 줄" in out and "예시: 상품 나 || 빈칸" in out and "ⓐ 가 → 모레 나간다" in out


def test_open_card_rules_also_checked_by_check_and_edit(env):
    edit_env(env)
    before = open(env["file"], encoding="utf-8").read()
    assert run(env, "edit", "--id", "A611", "--recommend", "근거만").returncode == 1
    assert run(env, "edit", "--id", "A611", "--drop-option", "ⓑ", "--drop-option", "ⓒ").returncode == 1
    assert open(env["file"], encoding="utf-8").read() == before
    d = json.load(open(env["file"], encoding="utf-8"))
    d["items"][0]["ask"] = "물음표 없음"
    d["items"][0]["problem"] = ""
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    r = run(env, "check")
    assert r.returncode == 1 and "✗ A611 열린 카드의 ask 는 물음표" in r.stdout and "✗ A611 열린 카드에 problem" in r.stdout


@pytest.mark.parametrize("status", ["전달됨", "끝"])
def test_closed_card_skips_open_rules(env, status):
    """옛 꼴 카드(problem · effect 없음 · 안 하나 · 추천이 기호로 안 시작)도 닫혀 있으면 check 를 지난다."""
    add(env, "A1")
    d = json.load(open(env["file"], encoding="utf-8"))
    it = d["items"][0]
    it.update(status=status, ask="x…", detail="", recommend="근거만", options=[{"key": "ⓐ", "text": "가"}])
    del it["problem"], it["examples"]
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    assert run(env, "check").returncode == 0
    assert run(env, "edit", "--id", "A1", "--ask", "가" * 250).returncode == 0


def test_long_fields_warn_but_save(env):
    long_card = ["--problem", "가" * 61, "--problem", "둘", "--problem", "셋",
                 "--option", "ⓐ=" + "가" * 21, "--effect", "ⓐ=" + "나" * 61, "--option", "ⓑ=나", "--effect", "ⓑ=짧다",
                 "--recommend", "ⓑ — " + "다" * 51, "--detail", "라" * 301,
                 *[x for n in range(4) for x in ("--example", f"상품 {n} || 빈칸")]]
    r = add(env, "A1", ask="가" * 60 + "?", base=long_card)
    assert r.returncode == 0, r.stderr
    warned = [l for l in r.stdout.splitlines() if l.startswith("길다: ")]
    for label in ("ask 61자", "problem 3줄", "problem 1째 줄 61자", "예시 4줄", "안 ⓐ 이름 21자", "안 ⓐ effect 61자", "추천 이유 51자", "detail 301자"):
        assert any(l.startswith(f"길다: {label} — ") for l in warned), (label, r.stdout)
    assert len(warned) == 8 and card(env, "A1")["detail"] == "라" * 301
    r = run(env, "check")
    assert r.returncode == 0 and "길다" not in r.stdout   # check 는 꼴만 본다
    r = run(env, "edit", "--id", "A1", "--urgent")
    assert r.returncode == 0 and r.stdout.count("길다: ") == 8


def test_short_card_prints_no_warning(env):
    r = add(env, "A1", "메인보드", "--recommend", "ⓐ — " + "다" * 50, "--detail", "라" * 300, ask="가" * 59 + "?",
            base=["--problem", "가" * 60, "--problem", "둘", "--option", "ⓐ=" + "가" * 20, "--effect", "ⓐ=" + "나" * 60, "--option", "ⓑ=나", "--effect", "ⓑ=짧다"])
    assert r.returncode == 0 and "길다" not in r.stdout


def test_missing_queue_skips_category_check(tmp_path):
    """queue 파일이 없으면 NER 카테고리 검사를 건너뛴다(다른 기기 · 다른 프로젝트에서 죽지 않음)."""
    import json
    f = tmp_path / "cards.json"; q = tmp_path / "없는" / "queue.json"
    assert _run(f, q, "add", "--id", "C1", "--category", "아무거나", "--ask", OK_ASK, *OK_CARD).returncode == 0
    assert _run(f, q, "check").returncode == 0
    assert json.loads(f.read_text())["items"][0]["category"] == "아무거나"


def test_edit_clear_names(env):
    edit_env(env)
    assert run(env, "edit", "--id", "A611", "--name", "상품 가").returncode == 0
    r = run(env, "edit", "--id", "A611", "--clear-names", "--name", "상품 나")
    assert r.returncode == 0, r.stderr
    assert card(env, "A611")["names"] == ["상품 나"]
    assert card(env, "A611")["changed"]["what"] == ["상품명 비움", "상품명 1줄 추가"]
    assert run(env, "edit", "--id", "A611", "--clear-names").returncode == 0 and card(env, "A611")["names"] == []
    assert run(env, "edit", "--id", "A611", "--clear-names").returncode == 1  # 비울 것 없음 = 바뀐 것 없음


def test_status_hold_is_not_open_and_records_what_it_was(env):
    """보류: 열린 목록에서 빠지고, 보류 전 상태를 적어 둔다(화면의 「다시 꺼내기」가 그리로 돌린다). 다른 상태로 가면 그 기록은 지운다."""
    add(env, "A1")
    run(env, "add", "--id", "A2", "--category", "메인보드", "--ask", OK_ASK, *OK_PROBLEM, "--status", "검수뷰 확인")
    assert run(env, "status", "--id", "A1", "--status", "보류").returncode == 0
    assert run(env, "status", "--id", "A2", "--status", "보류").returncode == 0
    d = json.load(open(env["file"], encoding="utf-8"))
    assert [i["status"] for i in d["items"]] == ["보류", "보류"]
    assert [i["held"]["from"] for i in d["items"]] == ["답 필요", "검수뷰 확인"]
    assert run(env, "check").returncode == 0
    out = run(env, "list", "--open").stdout
    assert out.startswith("답할 것 0건") and "A1" not in out
    assert "A1 [보류]" in run(env, "list").stdout
    # 보류인 카드를 또 보류해도 처음 적은 상태가 남는다
    run(env, "status", "--id", "A2", "--status", "보류")
    assert json.load(open(env["file"], encoding="utf-8"))["items"][1]["held"]["from"] == "검수뷰 확인"
    run(env, "status", "--id", "A1", "--status", "답 필요")
    d = json.load(open(env["file"], encoding="utf-8"))
    assert d["items"][0]["status"] == "답 필요" and "held" not in d["items"][0]


def test_status_by_session_drops_closed_by_user_mark(env):
    """화면에서 사용자가 닫은 기록(closed)은 세션이 상태를 정하면 지운다 — 「다시 열기」는 사용자가 닫은 카드에만 뜬다."""
    add(env, "A1")
    d = json.load(open(env["file"], encoding="utf-8"))
    d["items"][0].update(status="끝", closed={"at": "2026-12-08T10:00:00", "from": "답 필요"})
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    assert run(env, "check").returncode == 0
    assert run(env, "status", "--id", "A1", "--status", "끝").returncode == 0
    assert "closed" not in json.load(open(env["file"], encoding="utf-8"))["items"][0]


def run_as(env, term, *args):
    """SUPERSET_TERMINAL_ID 를 정해서(None 이면 없이) 돌린다 — 시험을 돌리는 세션의 값이 섞이지 않게."""
    e = {k: v for k, v in os.environ.items() if k != "SUPERSET_TERMINAL_ID"}
    if term is not None:
        e["SUPERSET_TERMINAL_ID"] = term
    return subprocess.run([sys.executable, TARGET, "--file", env["file"], "--queue", env["queue"], *args],
                          capture_output=True, text=True, env=e)


def test_mine_lists_open_cards_of_this_terminal(env):
    """mine: 이 터미널이 답을 받는 열린 카드(답 필요 · 검수뷰 확인 · 보류)만 「id · 주제 · 물음」 한 줄씩."""
    r = run_as(env, "t-me", "mine")
    assert (r.returncode, r.stdout) == (0, "")  # 파일이 없으면 0장
    run(env, "reply-terminal", "--terminal", "t-top")
    add(env, "A1")  # 답 받을 터미널 없음 → 파일의 기본값(t-top)
    add(env, "A2", "가습기", "--reply-terminal", "t-me", ask="가습기는 이대로 둘까요?")
    add(env, "A3", "메인보드", "--reply-terminal", "t-me")
    add(env, "A4", "메인보드", "--reply-terminal", "t-me")
    add(env, "A5", "메인보드", "--reply-terminal", "t-other")
    run(env, "add", "--id", "A6", "--category", "메인보드", "--ask", OK_ASK, *OK_PROBLEM, "--status", "검수뷰 확인", "--reply-terminal", "t-me")
    run(env, "status", "--id", "A3", "--status", "보류")
    run(env, "status", "--id", "A4", "--status", "끝")
    r = run_as(env, "t-me", "mine")
    assert r.returncode == 0
    assert r.stdout.splitlines() == ["A2 · 가습기 · 가습기는 이대로 둘까요?", f"A3 · 메인보드 · {OK_ASK} (보류)", f"A6 · 메인보드 · {OK_ASK}"]
    assert run_as(env, "t-top", "mine").stdout.splitlines() == [f"A1 · 메인보드 · {OK_ASK}"]
    assert run_as(env, "t-me", "mine", "--terminal", "t-other").stdout.splitlines() == [f"A5 · 메인보드 · {OK_ASK}"]
    assert run_as(env, "t-nobody", "mine").stdout == ""
    run(env, "status", "--id", "A2", "--status", "전달됨")
    assert "A2" not in run_as(env, "t-me", "mine").stdout


def test_mine_needs_a_terminal(env):
    add(env, "A1")
    r = run_as(env, None, "mine")
    assert r.returncode == 1 and "터미널" in r.stderr and r.stdout == ""


# --- 답은 올린 세션으로: add 의 reply_terminal 규칙(환경변수 SUPERSET_TERMINAL_ID 를 시험이 스스로 정한다) ---
LIST_TERM = "DECISION-LIST-TERM"
OTHER_TERM = "OTHER-SESSION-TERM"


def add_as(env, term, iid, *extra):
    return run_as(env, term, "add", "--id", iid, "--category", "메인보드", "--ask", OK_ASK, *OK_CARD, *extra)


def seed_list_term(env):
    with open(env["file"], "w", encoding="utf-8") as f:
        json.dump({"updated": "", "reply_terminal": LIST_TERM, "items": []}, f)


def stored_term(env, iid):
    return next(i for i in json.load(open(env["file"], encoding="utf-8"))["items"] if i["id"] == iid)["reply_terminal"]


def test_reply_ner_default_project_other_terminal_is_kept(env):
    seed_list_term(env)
    r = add_as(env, OTHER_TERM, "R1")
    assert r.returncode == 0, r.stderr
    assert stored_term(env, "R1") == OTHER_TERM
    assert "답 받는 곳: 이 세션(OTHER-SE)" in r.stdout


def test_reply_same_as_file_default_is_left_empty(env):
    seed_list_term(env)
    r = add_as(env, LIST_TERM, "R2")
    assert r.returncode == 0, r.stderr
    assert stored_term(env, "R2") == ""
    assert "답 받는 곳: 결정목록(파일 기본값)" in r.stdout


def test_reply_other_project_with_terminal_keeps_it(env):
    seed_list_term(env)
    r = add_as(env, OTHER_TERM, "R3", "--project", "x")
    assert r.returncode == 0, r.stderr
    assert stored_term(env, "R3") == OTHER_TERM


def test_reply_other_project_without_terminal_rejected(env):
    seed_list_term(env)
    r = add_as(env, None, "R4", "--project", "x")
    assert r.returncode == 1 and "답 받을 터미널" in r.stderr
    assert json.load(open(env["file"], encoding="utf-8"))["items"] == []


def test_reply_ner_without_terminal_passes_empty(env):
    seed_list_term(env)
    r = add_as(env, None, "R5")
    assert r.returncode == 0, r.stderr
    assert stored_term(env, "R5") == ""
    assert "답 받는 곳: 결정목록(파일 기본값)" in r.stdout


def test_reply_flag_beats_environment(env):
    seed_list_term(env)
    r = add_as(env, OTHER_TERM, "R6", "--reply-terminal", "FLAG-TERM-XYZ")
    assert r.returncode == 0, r.stderr
    assert stored_term(env, "R6") == "FLAG-TERM-XYZ"
    assert "이 세션(FLAG-TER)" in r.stdout


def test_reply_mine_follows_posting_session(env):
    seed_list_term(env)
    assert add_as(env, OTHER_TERM, "R7").returncode == 0
    assert add_as(env, LIST_TERM, "R8").returncode == 0
    mine_other = run_as(env, None, "mine", "--terminal", OTHER_TERM).stdout
    mine_list = run_as(env, None, "mine", "--terminal", LIST_TERM).stdout
    assert "R7" in mine_other and "R8" not in mine_other
    assert "R7" not in mine_list and "R8" in mine_list


# ---- 꼭 정할 것 / 가정하고 진행(must) ----
REC = ["--recommend", "ⓐ — 이유"]


def card(env, iid):
    return next(i for i in json.load(open(env["file"], encoding="utf-8"))["items"] if i["id"] == iid)


def test_must_is_default(env):
    assert add(env, "A1").returncode == 0
    assert card(env, "A1")["must"] is True


def test_assume_stores_must_false(env):
    r = add(env, "A1", "메인보드", "--assume", *REC)
    assert r.returncode == 0, r.stderr
    assert card(env, "A1")["must"] is False
    assert "가정: ⓐ 로 진행" in r.stdout


def test_assume_needs_recommend(env):
    r = add(env, "A1", "메인보드", "--assume")
    assert r.returncode == 1 and "가정" in r.stderr and "--recommend" in r.stderr
    assert not os.path.exists(env["file"]) or not json.load(open(env["file"]))["items"]


def test_assume_not_urgent(env):
    r = add(env, "A1", "메인보드", "--assume", "--urgent", *REC)
    assert r.returncode == 1 and "급함" in r.stderr


def test_must_and_assume_exclusive(env):
    r = add(env, "A1", "메인보드", "--assume", "--must", *REC)
    assert r.returncode == 2


def test_edit_to_assume_and_back(env):
    add(env, "A1", "메인보드", *REC)
    r = run(env, "edit", "--id", "A1", "--assume")
    assert r.returncode == 0, r.stderr
    c = card(env, "A1")
    assert c["must"] is False and "가정으로 바뀜" in c["changed"]["what"]
    r = run(env, "edit", "--id", "A1", "--must")
    assert r.returncode == 0, r.stderr
    c = card(env, "A1")
    assert c["must"] is True and "꼭 정할 것으로 바뀜" in c["changed"]["what"]


def test_edit_assume_without_recommend_rejected(env):
    add(env, "A1")
    r = run(env, "edit", "--id", "A1", "--assume")
    assert r.returncode == 1 and "--recommend" in r.stderr
    assert card(env, "A1")["must"] is True


def test_edit_assume_on_urgent_rejected_unless_unurgent(env):
    add(env, "A1", "메인보드", "--urgent", *REC)
    assert run(env, "edit", "--id", "A1", "--assume").returncode == 1
    r = run(env, "edit", "--id", "A1", "--assume", "--no-urgent")
    assert r.returncode == 0, r.stderr
    assert card(env, "A1")["must"] is False and card(env, "A1")["urgent"] is False


def test_edit_urgent_on_assumed_rejected(env):
    add(env, "A1", "메인보드", "--assume", *REC)
    r = run(env, "edit", "--id", "A1", "--urgent")
    assert r.returncode == 1 and "급함" in r.stderr


def test_list_counts_must_only(env):
    add(env, "A1")
    add(env, "A2", "메인보드", "--assume", *REC)
    out = run(env, "list").stdout
    assert "답할 것 1건 — 메인보드 · 가정하고 진행 1건" in out
    assert "가정 ⓐ" in out.split("A2", 1)[1].splitlines()[0]


def test_check_flags_assumed_without_recommend(env):
    add(env, "A1", "메인보드", "--assume", *REC)
    d = json.load(open(env["file"], encoding="utf-8"))
    d["items"][0]["recommend"] = ""
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    r = run(env, "check")
    assert r.returncode == 1 and "가정" in r.stdout


def test_old_card_without_must_is_must(env):
    add(env, "A1")
    d = json.load(open(env["file"], encoding="utf-8"))
    del d["items"][0]["must"]
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    assert run(env, "check").returncode == 0
    assert "답할 것 1건" in run(env, "list").stdout


def test_mine_marks_assumed(env):
    add(env, "A1", "메인보드", "--assume", "--reply-terminal", "T9", *REC)
    out = run(env, "mine", "--terminal", "T9").stdout
    assert out.strip() == f"A1 · 메인보드 · {OK_ASK} (가정 ⓐ)"
