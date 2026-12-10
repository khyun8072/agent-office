#!/usr/bin/env python3
"""세션이 사용자에게 물을 결정 거리를 카드로 기록하는 json 관리 CLI(agent-office 「결정」 화면이 읽는다).

정본은 이 파일(~/agent-office/tools/decision_cards.py)이다. 어느 프로젝트 세션이든 쓴다 —
NER 카드만 queue 카테고리를 검사하고, NER 밖 카드는 답 받을 터미널을 함께 적는다."""
import argparse
import json
import os
import re
import sys
from datetime import datetime

# 카드 파일은 앱 data 폴더(git 제외 · Desktop 접근 허용 없이 앱이 읽음). 앱 서버의 DECISIONS_FILE 과 같은 자리
DEFAULT_FILE = os.environ.get("DECISIONS_FILE") or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "decisions.json")
DEFAULT_QUEUE = os.path.expanduser("~/Desktop/connect_wave/workspace/NER/05_open추출-병합/harness/queue.json")
STATUSES = ["답 필요", "검수뷰 확인", "보류", "전달됨", "끝"]
OPEN_STATUSES = ["답 필요", "검수뷰 확인"]  # 「답할 것」 · 배지 수에 드는 것(보류는 빠진다)
MINE_STATUSES = OPEN_STATUSES + ["보류"]  # 올린 세션이 아직 챙겨야 하는 카드(mine · hooks/decision_remind.py)
USER = "사용자"  # 그 밖의 who 는 답을 다는 세션 이름(결정목록 · 감독-제습기 …) — 화면에서 왼쪽 말풍선
ONE_CATEGORY = "카드 하나에는 카테고리 하나만 — 여러 카테고리면 카드를 나눈다"
# 이보다 길면 add · edit 가 저장한 뒤 「길다」 한 줄을 찍는다(거절하지 않는다 · check 는 보지 않는다)
LONG = {"ask": 60, "problem_lines": 2, "problem_line": 60, "examples": 3, "option": 20, "effect": 60, "recommend": 50, "detail": 300}
EXAMPLE_COLS = ("name", "now", "want", "why")


class Corrupt(Exception):
    pass


def now():
    return datetime.now().isoformat(timespec="seconds")


def category_names(queue_path):
    """NER queue 의 카테고리 이름들. queue 파일이 없으면 None(카테고리 검사를 건너뜀)."""
    if not os.path.exists(queue_path):
        return None
    with open(queue_path, encoding="utf-8") as f:
        data = json.load(f)
    # queue 는 「커피/차」, 폴더와 세션 이름은 「커피_차」 — 카드는 폴더 꼴로 둔다
    return {c["중분류"].replace("/", "_") for c in data["카테고리"]}


def load(path):
    """파일이 없으면 None, 깨져 있으면 Corrupt."""
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (ValueError, OSError) as e:
        raise Corrupt(f"{path}: {e}")
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise Corrupt(f"{path}: 최상위가 dict 이고 items 리스트여야 한다")
    return data


def save(path, data):
    data["updated"] = now()
    d = os.path.dirname(os.path.abspath(path))
    os.makedirs(d, exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(tmp, path)


def empty():
    return {"updated": now(), "reply_terminal": "", "items": []}


VIEWABLE = (".html", ".md", ".tsv", ".csv")


def validate_item(item, names):
    """어긴 이유 목록(없으면 빈 리스트). id 중복은 호출하는 쪽이 본다."""
    if not isinstance(item, dict):
        return ["카드가 객체가 아니다"]
    bad = []
    cat = item.get("category")
    if not isinstance(cat, str) or not cat.strip():
        bad.append("category 가 비어 있다")
    elif names is not None and item.get("project", "NER") == "NER" and cat != "공통" and cat not in names:
        bad.append(f"category 「{cat}」 는 queue 카테고리도 공통도 아니다 — {ONE_CATEGORY}")
    iid = item.get("id")
    if not isinstance(iid, str) or not re.fullmatch(r"[A-Z]+\d+", iid):
        bad.append(f"id 「{iid}」 는 대문자 + 숫자여야 한다(NER 은 A + 숫자)")
    ask = item.get("ask")
    if not isinstance(ask, str) or not ask.strip():
        bad.append("ask 가 비어 있다")
    elif "\n" in ask or "\r" in ask:
        bad.append("ask 에 줄바꿈이 있다")
    opts = [o for o in item.get("options") or [] if isinstance(o, dict)]
    if item.get("status") in OPEN_STATUSES and isinstance(ask, str):
        # 열린 카드는 화면에서 사용자가 바로 읽는다 — 꼴만 본다(길이는 warn_long 이 알려 준다)
        if not ask.rstrip().endswith("?"):
            bad.append("열린 카드의 ask 는 물음표로 끝나는 물음이어야 한다")
        if "…" in ask or "..." in ask:
            bad.append("ask 에 줄임표가 있다(상품명 · 내용을 줄이지 않는다 — 상황은 --problem 에)")
        if not str(item.get("problem") or "").strip():
            bad.append("열린 카드에 problem 이 없다 — 뭐가 문제인지 --problem 에 적는다")
        if item.get("status") == "답 필요":
            if len(opts) < 2:
                bad.append(f"「답 필요」 카드의 안이 {len(opts)}개다(2개 이상) — 고를 안을 --option 으로 적는다")
            for o in opts:
                if not str(o.get("effect") or "").strip():
                    bad.append(f"안 {o.get('key')} 에 effect 가 없다 — 고르면 생기는 일을 --effect \"{o.get('key')}=…\" 로 적는다")
        rec = item.get("recommend") or ""
        if rec.strip() and not any(o.get("key") and rec.strip().startswith(o["key"]) for o in opts):
            bad.append("recommend 는 안 기호로 시작해야 한다(예: 「ⓐ — 이유」)")
        if not is_must(item):
            # 가정 카드 = 세션이 추천 안으로 이미 일을 이어 가는 카드: 무엇으로 가정했는지(추천)가 있어야 하고, 막힌 일이 아니니 급함이 아니다
            if not rec.strip():
                bad.append("가정하고 진행하는 카드(--assume)는 가정한 안을 --recommend 로 적어야 한다(예: 「ⓐ — 이유」)")
            if item.get("urgent"):
                bad.append("가정하고 진행하는 카드(--assume)는 급함이 될 수 없다 — 급하면 --must 로 꼭 정할 카드로 둔다")
    if not isinstance(item.get("must", True), bool):
        bad.append("must 는 true · false 여야 한다")
    if not isinstance(item.get("problem", ""), str):
        bad.append("problem 이 글이 아니다")
    exs = item.get("examples", [])
    if not isinstance(exs, list):
        bad.append("examples 가 목록이 아니다")
    else:
        for e in exs:
            if not isinstance(e, dict) or not all(isinstance(e.get(c, ""), str) for c in EXAMPLE_COLS) or not e.get("name") or not e.get("now"):
                bad.append(f"examples 줄은 name · now 가 있는 글 칸({' · '.join(EXAMPLE_COLS)})이어야 한다: {e}")
            elif e["name"].rstrip().endswith(("…", "...")):
                bad.append(f"examples 의 상품명이 잘렸다: {e['name']}")
    rv = item.get("review")
    if rv and not os.path.isabs(os.path.expanduser(rv)):
        bad.append(f"review 가 절대 경로가 아니다: {rv}")
    elif rv and not os.path.exists(os.path.expanduser(rv)):
        bad.append(f"review 경로가 없다: {rv}")
    if rv and os.path.splitext(rv)[1].lower() not in VIEWABLE:
        bad.append(f"review 는 사람이 열어 볼 파일({' · '.join(VIEWABLE)})만 된다 — 판단할 내용은 --problem · --example 에 적는다: {rv}")
    if not isinstance(item.get("detail", ""), str):
        bad.append("detail 이 글이 아니다")
    for n in item.get("names") or []:
        if not isinstance(n, str) or n.rstrip().endswith(("…", "...")):
            bad.append(f"names 가 잘렸다: {n}")
    if not item.get("updated"):
        bad.append("updated 가 없다")
    if item.get("status") not in STATUSES:
        bad.append(f"status 「{item.get('status')}」 는 {' · '.join(STATUSES)} 중 하나여야 한다")
    for t in item.get("thread") or []:
        who = t.get("who") if isinstance(t, dict) else None
        if not isinstance(who, str) or not who.strip() or len(who) > 20:
            bad.append(f"thread who 「{who}」 는 「{USER}」 이나 답을 다는 세션 이름(20자 이내)이어야 한다")
    ch = item.get("changed")
    if ch is not None:
        if not (isinstance(ch, dict) and isinstance(ch.get("at"), str)
                and isinstance(ch.get("what"), list) and ch["what"]):
            bad.append("changed 는 at 문자열 · 비지 않은 what 리스트여야 한다")
    return bad


def is_must(item):
    """꼭 정할 카드인지. must 칸이 없는 옛 카드는 꼭 정할 것으로 본다(false = 세션이 추천 안으로 가정하고 진행 중)."""
    return item.get("must", True) is not False


def rec_key(item):
    rec = (item.get("recommend") or "").strip()
    return next((o["key"] for o in item.get("options") or [] if o.get("key") and rec.startswith(o["key"])), "")


def rec_reason(item):
    """추천에서 안 기호와 구분 글자를 뗀 이유."""
    rec = (item.get("recommend") or "").strip()
    return rec[len(rec_key(item)):].lstrip(" \t—–:·-")


def warn_long(item):
    """길어 보이는 칸마다 한 줄(저장은 이미 됐다) — 장황한 카드를 쓴 세션이 스스로 줄이게."""
    out = []
    hint = "결정에 필요한 것만 남길 수 있는지 본다"

    def over(label, n, limit, unit="자"):
        if n > limit:
            out.append(f"길다: {label} {n}{unit} — {hint}")
    over("ask", len(item.get("ask") or ""), LONG["ask"])
    lines = [l for l in (item.get("problem") or "").splitlines() if l.strip()]
    over("problem", len(lines), LONG["problem_lines"], "줄")
    for n, l in enumerate(lines, 1):
        over(f"problem {n}째 줄", len(l), LONG["problem_line"])
    over("예시", len(item.get("examples") or []), LONG["examples"], "줄")
    for o in item.get("options") or []:
        over(f"안 {o.get('key')} 이름", len(o.get("text") or ""), LONG["option"])
        over(f"안 {o.get('key')} effect", len(o.get("effect") or ""), LONG["effect"])
    over("추천 이유", len(rec_reason(item)), LONG["recommend"])
    over("detail", len(item.get("detail") or ""), LONG["detail"])
    return out


def parse_example(raw):
    """「<예시 전체> || <지금> || <맞는 값> || <왜>」 → dict. 칸은 2~4개, 앞의 둘은 꼭."""
    cols = [c.strip() for c in raw.split("||")]
    if not 2 <= len(cols) <= 4 or not cols[0] or not cols[1]:
        return None
    return dict(zip(EXAMPLE_COLS, cols + [""] * (4 - len(cols))))


def set_effects(opts, effects, what=None):
    """--effect "ⓐ=…" 들을 그 key 의 안에 넣는다. 잘못된 것이 있으면 이유 글."""
    for raw in effects:
        if "=" not in raw:
            return f"--effect 는 key=고르면 생기는 일 꼴이어야 한다: {raw}"
        k, t = raw.split("=", 1)
        cur = next((x for x in opts if x.get("key") == k), None)
        if cur is None:
            return f"--effect 의 안 {k} 가 없다(--option 으로 먼저 적는다)"
        if cur.get("effect", "") != t:
            cur["effect"] = t
            if what is not None and f"안 {k} 추가" not in what and f"안 {k} 글 바뀜" not in what:
                what.append(f"안 {k} 글 바뀜")
    return None


def fail(msg, code=1):
    print(msg, file=sys.stderr)
    return code


def need(path):
    data = load(path)
    if data is None:
        raise Corrupt(f"{path}: 파일이 없다")
    return data


def find(data, iid):
    return next((i for i in data["items"] if isinstance(i, dict) and i.get("id") == iid), None)


def cmd_add(a):
    data = load(a.file) or empty()
    if find(data, a.id):
        return fail(f"✗ {a.id} 이미 있는 id 다")
    options = []
    for o in a.option:
        if "=" not in o:
            return fail(f"✗ {a.id} --option 은 key=설명 꼴이어야 한다: {o}")
        k, t = o.split("=", 1)
        options.append({"key": k, "text": t, "effect": ""})
    err = set_effects(options, a.effect)
    if err:
        return fail(f"✗ {a.id} {err}")
    examples = [parse_example(e) for e in a.example]
    if None in examples:
        return fail(f"✗ {a.id} --example 은 「예시 전체 || 지금 || 맞는 값 || 왜」 꼴이어야 한다(칸 2~4개 · 앞의 둘은 꼭)")
    a.category = a.category.replace("/", "_")
    if a.detail_file:
        a.detail = open(os.path.expanduser(a.detail_file), encoding="utf-8").read().strip()
    if a.review:  # 화면은 절대 경로만 연다 — 올린 자리(cwd) 기준 경로를 풀어 둔다
        a.review = os.path.abspath(os.path.expanduser(a.review))
    a.reply_terminal = a.reply_terminal or os.environ.get("SUPERSET_TERMINAL_ID", "")
    if not a.reply_terminal and a.project != "NER":
        return fail(f"✗ {a.id} NER 밖 카드는 답 받을 터미널이 있어야 한다(--reply-terminal 또는 SUPERSET_TERMINAL_ID)")
    if a.reply_terminal == (data.get("reply_terminal") or ""):
        a.reply_terminal = ""  # 결정목록 자신이 올림 — 결정목록은 세션이 바뀌므로 파일 기본값을 따라가게 비워 둔다
    item = {"id": a.id, "category": a.category, "bet": a.bet, "ask": a.ask,
            "problem": "\n".join(a.problem), "examples": examples,
            "names": a.name, "options": options, "recommend": a.recommend,
            "review": a.review, "detail": a.detail, "project": a.project,
            "reply_terminal": a.reply_terminal, "urgent": a.urgent, "must": a.must, "status": a.status, "thread": [],
            "updated": now()}
    bad = validate_item(item, category_names(a.queue))
    if bad:
        return fail("\n".join(f"✗ {a.id} {b}" for b in bad))
    data["items"].append(item)
    save(a.file, data)
    print(f"추가: {a.id} ({a.category})")
    if not item["must"]:
        print(f"가정: {rec_key(item)} 로 진행 — 답이 오면 그 안으로 고친다(「답할 것」 수 · 급함 · 알림에서 빠짐)")
    print(f"답 받는 곳: 이 세션({a.reply_terminal[:8]})" if a.reply_terminal else "답 받는 곳: 결정목록(파일 기본값)")
    print("\n".join(warn_long(item)), end="\n" if warn_long(item) else "")
    return 0


def cmd_say(a):
    data = need(a.file)
    item = find(data, a.id)
    if not item:
        return fail(f"✗ {a.id} 없는 id 다")
    if not a.who.strip() or len(a.who) > 20:
        return fail(f"✗ {a.id} --who 는 「{USER}」 이나 답을 다는 세션 이름(20자 이내)이어야 한다")
    item.setdefault("thread", []).append({"who": a.who, "at": now(), "text": a.text})
    item["updated"] = now()
    save(a.file, data)
    return 0


def cmd_status(a):
    data = need(a.file)
    item = find(data, a.id)
    if not item:
        return fail(f"✗ {a.id} 없는 id 다")
    if a.status == "보류" and item.get("status") != "보류":
        # 보류 전 상태를 적어 둔다 — 화면의 「다시 꺼내기」가 그 상태로 돌린다
        item["held"] = {"at": now(), "from": item.get("status") if item.get("status") in OPEN_STATUSES else "답 필요", "reason": ""}
    elif a.status != "보류":
        item.pop("held", None)
    item.pop("closed", None)  # 화면에서 사용자가 닫은 기록 — 세션이 상태를 정하면 지운다(「다시 열기」는 사용자가 닫은 카드에만 뜬다)
    item["status"] = a.status
    item["updated"] = now()
    save(a.file, data)
    return 0


def cmd_reply_terminal(a):
    data = load(a.file) or empty()
    data["reply_terminal"] = a.terminal
    save(a.file, data)
    return 0


def cmd_edit(a):
    data = need(a.file)
    item = find(data, a.id)
    if not item:
        return fail(f"✗ {a.id} 없는 id 다")
    new = json.loads(json.dumps(item))
    what = []
    opts = new.setdefault("options", [])
    for o in a.option:
        if "=" not in o:
            return fail(f"✗ {a.id} --option 은 key=설명 꼴이어야 한다: {o}")
        k, t = o.split("=", 1)
        cur = next((x for x in opts if x.get("key") == k), None)
        if cur is None:
            opts.append({"key": k, "text": t, "effect": ""})
            what.append(f"안 {k} 추가")
        elif cur.get("text") != t:
            cur["text"] = t
            what.append(f"안 {k} 글 바뀜")
    for k in a.drop_option:
        if not any(x.get("key") == k for x in opts):
            return fail(f"✗ {a.id} 뺄 안 {k} 가 없다")
        new["options"] = opts = [x for x in opts if x.get("key") != k]
        what.append(f"안 {k} 뺌")
    err = set_effects(opts, a.effect, what)
    if err:
        return fail(f"✗ {a.id} {err}")
    if a.clear_examples and new.get("examples"):
        new["examples"] = []
        what.append("예시 비움")
    more = [parse_example(e) for e in a.example]
    if None in more:
        return fail(f"✗ {a.id} --example 은 「예시 전체 || 지금 || 맞는 값 || 왜」 꼴이어야 한다(칸 2~4개 · 앞의 둘은 꼭)")
    more = [e for e in more if e not in new.setdefault("examples", [])]
    if more:
        new["examples"].extend(more)
        what.append(f"예시 {len(more)}줄 추가")
    if a.problem:
        a.problem = "\n".join(a.problem)
    if a.review:
        a.review = os.path.abspath(os.path.expanduser(a.review))
    if a.detail_file:
        a.detail = open(os.path.expanduser(a.detail_file), encoding="utf-8").read().strip()
    for field, arg, label in (("problem", a.problem or None, "문제 바뀜"),
                              ("detail", a.detail, "설명 바뀜"),
                              ("recommend", a.recommend, "추천 바뀜"),
                              ("ask", a.ask, "정할 것 바뀜"),
                              ("review", a.review, "검수뷰 바뀜")):
        if arg is not None and arg != new.get(field):
            new[field] = arg
            what.append(label)
    if a.clear_names and new.get("names"):
        new["names"] = []
        what.append("상품명 비움")
    added = [n for n in dict.fromkeys(a.name) if n not in new.setdefault("names", [])]
    if added:
        new["names"].extend(added)
        what.append(f"상품명 {len(added)}줄 추가")
    if a.urgent is not None and a.urgent != bool(new.get("urgent")):
        new["urgent"] = a.urgent
        what.append("급함 켬" if a.urgent else "급함 끔")
    if a.must is not None and a.must != is_must(new):
        new["must"] = a.must
        what.append("꼭 정할 것으로 바뀜" if a.must else "가정으로 바뀜")
    if not what:
        return fail("바뀐 것 없음")
    t = now()
    new["changed"] = {"at": t, "what": what}
    new["updated"] = t
    bad = validate_item(new, category_names(a.queue))
    if bad:
        return fail("\n".join(f"✗ {a.id} {b}" for b in bad))
    item.clear()
    item.update(new)
    save(a.file, data)
    print(f"바뀜: {a.id} — {' · '.join(what)}")
    print("\n".join(warn_long(new)), end="\n" if warn_long(new) else "")
    return 0


def id_num(item):
    m = re.search(r"\d+", str(item.get("id", "")))
    return int(m.group()) if m else 0


def cmd_list(a):
    data = need(a.file)
    items = [i for i in data["items"] if isinstance(i, dict)]
    if a.open:
        items = [i for i in items if i.get("status") in OPEN_STATUSES]
    groups = {}
    for i in items:
        groups.setdefault(i.get("category", ""), []).append(i)
    for g in groups.values():
        g.sort(key=lambda i: (not i.get("urgent"), -id_num(i)))
    opened = [i for i in items if i.get("status") in OPEN_STATUSES]
    pending = [i for i in opened if is_must(i)]
    assumed = len(opened) - len(pending)
    cats = list(dict.fromkeys(i.get("category", "") for i in pending))
    print(f"답할 것 {len(pending)}건 — {', '.join(cats)}" + (f" · 가정하고 진행 {assumed}건" if assumed else ""))
    for cat, g in groups.items():
        print(f"\n[{cat}]")
        for i in g:
            mark = "급 " if i.get("urgent") else ""
            tail = "" if is_must(i) else f" (가정 {rec_key(i)})"
            print(f"  {mark}{i.get('id')} [{i.get('status')}] {i.get('ask')}{tail}")
            for pl in (i.get("problem") or "").splitlines():
                print(f"    문제: {pl}")
            for e in i.get("examples") or []:
                print("    예시: " + " || ".join(e.get(c, "") for c in EXAMPLE_COLS if e.get(c)))
            for n in i.get("names") or []:
                print(f"    상품명: {n}")
            for o in i.get("options") or []:
                print(f"    {o.get('key')} {o.get('text')}" + (f" → {o['effect']}" if o.get("effect") else ""))
            if i.get("recommend"):
                print(f"    추천: {i['recommend']}")
            for dl in (i.get("detail") or "").splitlines():
                print(f"    | {dl}")
            if i.get("review"):
                print(f"    검수뷰: {i['review']}")
            ch = i.get("changed")
            if isinstance(ch, dict) and ch.get("what"):
                print(f"    바뀜({str(ch.get('at', ''))[11:16]}): {' · '.join(ch['what'])}")
            for t in i.get("thread") or []:
                print(f"    - {t.get('who')} {t.get('at')}: {t.get('text')}")
    return 0


def cmd_mine(a):
    """이 터미널이 답을 받는 열린 카드(답 필요 · 검수뷰 확인 · 보류)를 「id · 주제 · 물음」 한 줄씩."""
    term = a.terminal or os.environ.get("SUPERSET_TERMINAL_ID", "")
    if not term:
        return fail("✗ 어느 터미널인지 모른다(--terminal 또는 SUPERSET_TERMINAL_ID)")
    data = load(a.file) or empty()
    top = data.get("reply_terminal") or ""  # 카드에 답 받을 터미널이 없으면 파일의 기본값(NER 결정목록)
    for i in data["items"]:
        if isinstance(i, dict) and i.get("status") in MINE_STATUSES and (i.get("reply_terminal") or top) == term:
            tail = " (보류)" if i.get("status") == "보류" else "" if is_must(i) else f" (가정 {rec_key(i)})"
            print(f"{i.get('id')} · {i.get('category')} · {i.get('ask')}" + tail)
    return 0


def cmd_check(a):
    data = need(a.file)
    names = category_names(a.queue)
    seen = set()
    bad = 0
    for item in data["items"]:
        iid = item.get("id") if isinstance(item, dict) else None
        reasons = validate_item(item, names)
        if iid in seen:
            reasons.append("id 가 중복이다")
        seen.add(iid)
        for r in reasons:
            print(f"✗ {iid} {r}")
            bad += 1
    return 1 if bad else 0


def build():
    p = argparse.ArgumentParser(description="결정 대기 카드 관리")
    p.add_argument("--file", default=DEFAULT_FILE)
    p.add_argument("--queue", default=DEFAULT_QUEUE)
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("add")
    s.add_argument("--id", required=True)
    s.add_argument("--category", required=True)
    s.add_argument("--ask", required=True)
    s.add_argument("--bet", default="")
    s.add_argument("--problem", action="append", default=[], help="뭐가 문제인지 — 줄 하나에 사실 하나(여러 번 쓰면 여러 줄)")
    s.add_argument("--example", action="append", default=[], help="예시 한 줄: 「예시 전체 || 지금 || 맞는 값 || 왜」(뒤 두 칸은 없어도 됨)")
    s.add_argument("--name", action="append", default=[])
    s.add_argument("--option", action="append", default=[], help="안: 「ⓐ=안 이름」")
    s.add_argument("--effect", action="append", default=[], help="그 안을 고르면 생기는 일: 「ⓐ=…」")
    s.add_argument("--recommend", default="")
    s.add_argument("--review", default="")
    s.add_argument("--project", default="NER", help="부서(프로젝트) 이름 — NER 이 아니면 카테고리는 자유이고 답은 올린 세션 터미널로 간다")
    s.add_argument("--reply-terminal", default="", help="이 카드의 답을 받을 터미널 id(기본 = 지금 세션 SUPERSET_TERMINAL_ID · 파일 기본값과 같으면 카드에는 비움)")
    s.add_argument("--detail", default="", help="더 볼 배경 · 긴 목록(없어도 됨 — 화면에서 「더 보기」로 접힌다)")
    s.add_argument("--detail-file", help="--detail 을 파일에서 읽는다")
    s.add_argument("--urgent", action="store_true")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--must", dest="must", action="store_true", default=True, help="꼭 정할 것(기본) — 답이 올 때까지 그 일을 멈춘다")
    g.add_argument("--assume", dest="must", action="store_false", help="가정하고 진행 — 추천 안(--recommend)으로 일을 계속하고 답이 오면 고친다")
    s.add_argument("--status", choices=["답 필요", "검수뷰 확인"], default="답 필요")
    s.set_defaults(fn=cmd_add)
    s = sub.add_parser("edit")
    s.add_argument("--id", required=True)
    s.add_argument("--ask")
    s.add_argument("--problem", action="append", default=[], help="뭐가 문제인지를 통째로 바꾼다(여러 번 쓰면 여러 줄)")
    s.add_argument("--example", action="append", default=[], help="예시 줄을 더한다")
    s.add_argument("--clear-names", action="store_true", help="상품명 원문을 모두 지운다(같이 준 --name 은 그 뒤에 더한다)")
    s.add_argument("--clear-examples", action="store_true", help="예시를 모두 지운다(같이 준 --example 은 그 뒤에 더한다)")
    s.add_argument("--option", action="append", default=[])
    s.add_argument("--effect", action="append", default=[])
    s.add_argument("--drop-option", action="append", default=[])
    s.add_argument("--recommend")
    s.add_argument("--review")
    s.add_argument("--detail")
    s.add_argument("--detail-file")
    s.add_argument("--name", action="append", default=[])
    g = s.add_mutually_exclusive_group()
    g.add_argument("--urgent", dest="urgent", action="store_true", default=None)
    g.add_argument("--no-urgent", dest="urgent", action="store_false")
    g = s.add_mutually_exclusive_group()
    g.add_argument("--must", dest="must", action="store_true", default=None, help="꼭 정할 것으로 바꾼다")
    g.add_argument("--assume", dest="must", action="store_false", help="가정하고 진행으로 바꾼다(추천이 있어야 하고 급함이면 안 됨)")
    s.set_defaults(fn=cmd_edit)
    s = sub.add_parser("say")
    s.add_argument("--id", required=True)
    s.add_argument("--who", required=True, help=f"「{USER}」 또는 답을 다는 세션 이름(결정목록 · 감독-제습기 …)")
    s.add_argument("--text", required=True)
    s.set_defaults(fn=cmd_say)
    s = sub.add_parser("status")
    s.add_argument("--id", required=True)
    s.add_argument("--status", required=True, choices=STATUSES)
    s.set_defaults(fn=cmd_status)
    s = sub.add_parser("reply-terminal")
    s.add_argument("--terminal", required=True)
    s.set_defaults(fn=cmd_reply_terminal)
    s = sub.add_parser("list")
    s.add_argument("--open", action="store_true")
    s.set_defaults(fn=cmd_list)
    s = sub.add_parser("mine", help="이 터미널이 답을 받는 열린 카드(답 필요 · 검수뷰 확인 · 보류)")
    s.add_argument("--terminal", default="", help="터미널 id(기본 = 지금 세션 SUPERSET_TERMINAL_ID)")
    s.set_defaults(fn=cmd_mine)
    s = sub.add_parser("check")
    s.set_defaults(fn=cmd_check)
    return p


def main(argv=None):
    a = build().parse_args(argv)
    try:
        return a.fn(a)
    except Corrupt as e:
        return fail(f"✗ 파일을 읽을 수 없다: {e}", 2)


if __name__ == "__main__":
    sys.exit(main())
