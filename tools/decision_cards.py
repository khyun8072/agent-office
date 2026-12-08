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
STATUSES = ["답 필요", "검수뷰 확인", "전달됨", "끝"]
OPEN_STATUSES = ["답 필요", "검수뷰 확인"]
USER = "사용자"  # 그 밖의 who 는 답을 다는 세션 이름(결정목록 · 감독-제습기 …) — 화면에서 왼쪽 말풍선
ONE_CATEGORY = "카드 하나에는 카테고리 하나만 — 여러 카테고리면 카드를 나눈다"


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
    elif len(ask) > 200:
        bad.append(f"ask 가 {len(ask)}자다(200자 이하)")
    if item.get("status") in ("답 필요", "검수뷰 확인") and isinstance(ask, str):
        # 열린 카드는 화면에서 사용자가 바로 읽는다 — 정할 것은 짧은 물음 하나, 상황은 detail 에
        if len(ask) > 90:
            bad.append(f"열린 카드의 ask 가 {len(ask)}자다(90자 이하 · 물음 하나만 — 상황과 근거는 --detail 에)")
        if not ask.rstrip().endswith("?"):
            bad.append("열린 카드의 ask 는 물음표로 끝나는 물음이어야 한다")
        if "…" in ask or "..." in ask:
            bad.append("ask 에 줄임표가 있다(상품명 · 내용을 줄이지 않는다 — 긴 것은 --detail 에)")
        det = item.get("detail") or ""
        for head in ("지금 상황", "안을 고르면"):
            if head not in det:
                bad.append(f"열린 카드의 detail 에 「{head}」 단락이 없다(run_rules §8 카드 글 틀)")
    rv = item.get("review")
    if rv and not os.path.isabs(os.path.expanduser(rv)):
        bad.append(f"review 가 절대 경로가 아니다: {rv}")
    elif rv and not os.path.exists(os.path.expanduser(rv)):
        bad.append(f"review 경로가 없다: {rv}")
    if rv and os.path.splitext(rv)[1].lower() not in VIEWABLE:
        bad.append(f"review 는 사람이 열어 볼 파일({' · '.join(VIEWABLE)})만 된다 — 판단할 내용은 --detail 에 적는다: {rv}")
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
        options.append({"key": k, "text": t})
    a.category = a.category.replace("/", "_")
    if a.detail_file:
        a.detail = open(os.path.expanduser(a.detail_file), encoding="utf-8").read().strip()
    if a.review:  # 화면은 절대 경로만 연다 — 올린 자리(cwd) 기준 경로를 풀어 둔다
        a.review = os.path.abspath(os.path.expanduser(a.review))
    if a.project != "NER" and not a.reply_terminal:
        a.reply_terminal = os.environ.get("SUPERSET_TERMINAL_ID", "")
        if not a.reply_terminal:
            return fail(f"✗ {a.id} NER 밖 카드는 답 받을 터미널이 있어야 한다(--reply-terminal 또는 SUPERSET_TERMINAL_ID)")
    item = {"id": a.id, "category": a.category, "bet": a.bet, "ask": a.ask,
            "names": a.name, "options": options, "recommend": a.recommend,
            "review": a.review, "detail": a.detail, "project": a.project,
            "reply_terminal": a.reply_terminal, "urgent": a.urgent, "status": a.status, "thread": [],
            "updated": now()}
    bad = validate_item(item, category_names(a.queue))
    if bad:
        return fail("\n".join(f"✗ {a.id} {b}" for b in bad))
    data["items"].append(item)
    save(a.file, data)
    print(f"추가: {a.id} ({a.category})")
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
            opts.append({"key": k, "text": t})
            what.append(f"안 {k} 추가")
        elif cur.get("text") != t:
            cur["text"] = t
            what.append(f"안 {k} 글 바뀜")
    for k in a.drop_option:
        if not any(x.get("key") == k for x in opts):
            return fail(f"✗ {a.id} 뺄 안 {k} 가 없다")
        new["options"] = opts = [x for x in opts if x.get("key") != k]
        what.append(f"안 {k} 뺌")
    if a.review:
        a.review = os.path.abspath(os.path.expanduser(a.review))
    if a.detail_file:
        a.detail = open(os.path.expanduser(a.detail_file), encoding="utf-8").read().strip()
    for field, arg, label in (("detail", a.detail, "설명 바뀜"),
                              ("recommend", a.recommend, "추천 바뀜"),
                              ("ask", a.ask, "정할 것 바뀜"),
                              ("review", a.review, "검수뷰 바뀜")):
        if arg is not None and arg != new.get(field):
            new[field] = arg
            what.append(label)
    added = [n for n in dict.fromkeys(a.name) if n not in new.setdefault("names", [])]
    if added:
        new["names"].extend(added)
        what.append(f"상품명 {len(added)}줄 추가")
    if a.urgent is not None and a.urgent != bool(new.get("urgent")):
        new["urgent"] = a.urgent
        what.append("급함 켬" if a.urgent else "급함 끔")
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
    pending = [i for i in items if i.get("status") in OPEN_STATUSES]
    cats = list(dict.fromkeys(i.get("category", "") for i in pending))
    print(f"답할 것 {len(pending)}건 — {', '.join(cats)}")
    for cat, g in groups.items():
        print(f"\n[{cat}]")
        for i in g:
            mark = "급 " if i.get("urgent") else ""
            print(f"  {mark}{i.get('id')} [{i.get('status')}] {i.get('ask')}")
            for n in i.get("names") or []:
                print(f"    상품명: {n}")
            for o in i.get("options") or []:
                print(f"    {o.get('key')} {o.get('text')}")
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
    s.add_argument("--name", action="append", default=[])
    s.add_argument("--option", action="append", default=[])
    s.add_argument("--recommend", default="")
    s.add_argument("--review", default="")
    s.add_argument("--project", default="NER", help="부서(프로젝트) 이름 — NER 이 아니면 카테고리는 자유이고 답은 올린 세션 터미널로 간다")
    s.add_argument("--reply-terminal", default="", help="이 카드의 답을 받을 터미널 id(NER 밖 카드는 기본 = 지금 세션 SUPERSET_TERMINAL_ID)")
    s.add_argument("--detail", default="", help="판단할 내용(여러 줄 · 무엇을 정하는지 항목으로)")
    s.add_argument("--detail-file", help="--detail 을 파일에서 읽는다")
    s.add_argument("--urgent", action="store_true")
    s.add_argument("--status", choices=["답 필요", "검수뷰 확인"], default="답 필요")
    s.set_defaults(fn=cmd_add)
    s = sub.add_parser("edit")
    s.add_argument("--id", required=True)
    s.add_argument("--ask")
    s.add_argument("--option", action="append", default=[])
    s.add_argument("--drop-option", action="append", default=[])
    s.add_argument("--recommend")
    s.add_argument("--review")
    s.add_argument("--detail")
    s.add_argument("--detail-file")
    s.add_argument("--name", action="append", default=[])
    g = s.add_mutually_exclusive_group()
    g.add_argument("--urgent", dest="urgent", action="store_true", default=None)
    g.add_argument("--no-urgent", dest="urgent", action="store_false")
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
