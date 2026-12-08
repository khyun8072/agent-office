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
    return subprocess.run([sys.executable, TARGET, "--file", env["file"], "--queue", env["queue"], *args],
                          capture_output=True, text=True)


OK_ASK = "이대로 서빙할까요?"
OK_DETAIL = "지금 상황: 가\n안을 고르면: 나"


def add(env, iid, cat="메인보드", *extra, ask=OK_ASK, detail=OK_DETAIL):
    """새 열린 카드 규칙(ask 짧은 물음 · detail 두 단락)을 지키는 기본 카드. ask · detail 은 바꿔 줄 수 있다."""
    return run(env, "add", "--id", iid, "--category", cat, "--ask", ask, "--detail", detail, *extra)


def test_add_then_list(env):
    r = add(env, "A605", "메인보드", "--option", "ⓐ=a=b", "--name", "상품 전체")
    assert r.returncode == 0, r.stderr
    d = json.load(open(env["file"], encoding="utf-8"))
    assert d["items"][0]["options"] == [{"key": "ⓐ", "text": "a=b"}]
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
                            "--id", f"A{i+1}", "--category", cat, "--ask", "이대로 서빙할까요?",
                            "--detail", "지금 상황: 가\n안을 고르면: 나"])
        assert r.returncode == 0
    assert [i["category"] for i in json.loads(f.read_text())["items"]] == ["커피_차", "커피_차"]


def card(env, iid):
    return {i["id"]: i for i in json.load(open(env["file"], encoding="utf-8"))["items"]}[iid]


def edit_env(env):
    add(env, "A611", "메인보드", "--option", "ⓐ=가", "--option", "ⓑ=나", "--recommend", "ⓐ · 근거")
    add(env, "A612")
    d = json.load(open(env["file"], encoding="utf-8"))
    for i in d["items"]:
        i["updated"] = "2000-01-01T00:00:00"
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)


def test_edit_add_and_change_option(env):
    edit_env(env)
    r = run(env, "edit", "--id", "A611", "--option", "ⓒ=다", "--option", "ⓐ=가2")
    assert r.returncode == 0, r.stderr
    c = card(env, "A611")
    assert c["options"] == [{"key": "ⓐ", "text": "가2"}, {"key": "ⓑ", "text": "나"}, {"key": "ⓒ", "text": "다"}]
    assert c["changed"]["what"] == ["안 ⓒ 추가", "안 ⓐ 글 바뀜"]
    assert card(env, "A612")["updated"] == "2000-01-01T00:00:00"
    assert card(env, "A611")["updated"] != "2000-01-01T00:00:00"


def test_edit_drop_option(env):
    edit_env(env)
    assert run(env, "edit", "--id", "A611", "--drop-option", "ⓑ").returncode == 0
    assert [o["key"] for o in card(env, "A611")["options"]] == ["ⓐ"]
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


def test_edit_long_ask_rejected_file_untouched(env):
    # 200자 규칙을 보려고 닫힌 카드(끝)로 바꾼 뒤 201자로 고친다 — 열린 카드는 90자 규칙이 먼저 걸린다
    edit_env(env)
    run(env, "status", "--id", "A611", "--status", "끝")
    before = open(env["file"], encoding="utf-8").read()
    r = run(env, "edit", "--id", "A611", "--ask", "가" * 201)
    assert r.returncode == 1 and "200자" in r.stderr
    assert open(env["file"], encoding="utf-8").read() == before


def test_edit_second_overwrites_changed(env):
    edit_env(env)
    run(env, "edit", "--id", "A611", "--option", "ⓒ=다")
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
    assert _run(f, q, "add", "--id", "A1", "--category", "제습기", "--ask", OK_ASK, "--detail", OK_DETAIL, "--review", str(bad)).returncode == 1
    assert not f.exists()
    assert _run(f, q, "add", "--id", "A1", "--category", "제습기", "--ask", OK_ASK, "--review", str(ok), "--detail", "지금 상황:\n1. 가\n안을 고르면:\n2. 나").returncode == 0
    assert json.loads(f.read_text())["items"][0]["detail"] == "지금 상황:\n1. 가\n안을 고르면:\n2. 나"
    r = _run(f, q, "edit", "--id", "A1", "--detail", "지금 상황:\n1. 다\n안을 고르면:\n2. 나")
    assert r.returncode == 0 and "설명 바뀜" in r.stdout
    assert "| 1. 다" in _run(f, q, "list").stdout


def test_other_project_card(tmp_path, monkeypatch):
    import json, os, subprocess, sys, pathlib
    q = tmp_path / "queue.json"; q.write_text(json.dumps({"카테고리": [{"중분류": "제습기"}]}, ensure_ascii=False))
    f = tmp_path / "cards.json"
    tool = str(pathlib.Path(__file__).parent.parent / "decision_cards.py")
    base = [sys.executable, tool, "--file", str(f), "--queue", str(q), "add", "--category", "배포", "--ask", OK_ASK, "--detail", OK_DETAIL]
    env = {k: v for k, v in os.environ.items() if k != "SUPERSET_TERMINAL_ID"}
    assert subprocess.run(base + ["--id", "A1"], env=env).returncode == 1            # NER 인데 queue 밖
    assert subprocess.run(base + ["--id", "B1", "--project", "help-ai-bot"], env=env).returncode == 1   # 터미널 없음
    assert subprocess.run(base + ["--id", "B1", "--project", "help-ai-bot"], env={**env, "SUPERSET_TERMINAL_ID": "t-1"}).returncode == 0
    it = json.loads(f.read_text())["items"][0]
    assert (it["project"], it["reply_terminal"], it["category"]) == ("help-ai-bot", "t-1", "배포")
    assert subprocess.run([sys.executable, tool, "--file", str(f), "--queue", str(q), "check"], env=env).returncode == 0


def test_open_card_ask_over_90_rejected(env):
    r = add(env, "A1", "메인보드", ask="가" * 90 + "?")
    assert r.returncode == 1 and "90자" in r.stderr and not os.path.exists(env["file"])
    assert add(env, "A2", "메인보드", ask="가" * 89 + "?").returncode == 0


def test_open_card_ask_must_end_with_question_mark(env):
    r = add(env, "A1", "메인보드", ask="이대로 서빙한다")
    assert r.returncode == 1 and "물음표" in r.stderr


def test_open_card_ask_ellipsis_rejected(env):
    for ask in ("이대로…서빙할까요?", "이대로...서빙할까요?"):
        r = add(env, "A1", "메인보드", ask=ask)
        assert r.returncode == 1 and "줄임표" in r.stderr


@pytest.mark.parametrize("detail,missing", [("안을 고르면: 나", "지금 상황"), ("지금 상황: 가", "안을 고르면"), ("", "지금 상황")])
def test_open_card_detail_needs_both_paragraphs(env, detail, missing):
    r = add(env, "A1", "메인보드", detail=detail)
    assert r.returncode == 1 and f"「{missing}」" in r.stderr


def test_open_card_rules_also_checked_by_check_and_edit(env):
    edit_env(env)
    assert run(env, "edit", "--id", "A611", "--detail", "지금 상황: 가").returncode == 1
    d = json.load(open(env["file"], encoding="utf-8"))
    d["items"][0]["ask"] = "물음표 없음"
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    r = run(env, "check")
    assert r.returncode == 1 and "✗ A611 열린 카드의 ask 는 물음표" in r.stdout


@pytest.mark.parametrize("status", ["전달됨", "끝"])
def test_closed_card_skips_open_rules(env, status):
    add(env, "A1")
    d = json.load(open(env["file"], encoding="utf-8"))
    it = d["items"][0]
    it.update(status=status, ask="x…", detail="")
    json.dump(d, open(env["file"], "w", encoding="utf-8"), ensure_ascii=False)
    assert run(env, "check").returncode == 0
    assert run(env, "edit", "--id", "A1", "--ask", "가" * 150).returncode == 0


def test_missing_queue_skips_category_check(tmp_path):
    """queue 파일이 없으면 NER 카테고리 검사를 건너뛴다(다른 기기 · 다른 프로젝트에서 죽지 않음)."""
    import json
    f = tmp_path / "cards.json"; q = tmp_path / "없는" / "queue.json"
    assert _run(f, q, "add", "--id", "C1", "--category", "아무거나", "--ask", OK_ASK, "--detail", OK_DETAIL).returncode == 0
    assert _run(f, q, "check").returncode == 0
    assert json.loads(f.read_text())["items"][0]["category"] == "아무거나"
