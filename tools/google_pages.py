#!/usr/bin/env python3
"""The pages Google may show: each one has a reason (mate, 2026-12-27). Every other page stays for the visitors: noindex, not
in the sitemap (tools/build.py --google).

    python3 -I tools/google_pages.py <pages.json> <search console answer.json> <google.json> [--day YYYY-MM-DD]

pages.json: build.py --pages, every page that can be picked. The answer: gsc.py query, dimensions date + page, from the first day.
google.json: {"in": {path: {since, why}}, "out": {path: the day it left}}; read, changed, written.

ALWAYS (Home, the Calendar) are in. The first run takes the START pages Google showed most. Each later day adds DAILY at most:
  1 what people search for: the pages Google showed SEEN times or more, the most first;
  2 then the trend: a title still to come with a trend score of TREND or more, the highest first.
Not enough pages with a reason: fewer, or none. A page in for TRIAL days that Google did not show one time in them leaves, and
does not come back for REST days; not when Google shows the whole site less than ALIVE times: that says nothing about one page.
Only a page Google may show gets new numbers, so 1 ends when the old numbers are used, and 2 goes on.
A month's page that is over gives its place to the next month's page.
"""
import argparse, datetime as dt, json, os, re

ALWAYS = ("/", "/radar")
START, DAILY, SEEN, TREND, TRIAL, REST, ALIVE = 30, 3, 10, 60, 28, 90, 100
LAG = 3   # Search Console is 2 to 3 days late


def next_month(path):
    m = re.search(r"([a-z]+-\d{4})$", path)
    try: d = dt.datetime.strptime(m[1], "%B-%Y") if m else None
    except ValueError: d = None
    return path[:m.start()] + f"{d + dt.timedelta(32):%B-%Y}".lower() if d else None


def pick(pages, rows, state, day):
    """pages: [{path, ok, coming, score}]; rows: [(date, path, times shown)]; gives the new state."""
    ago = lambda n: (dt.date.fromisoformat(day) - dt.timedelta(n)).isoformat()
    have, first = {p["path"]: p for p in pages}, not state
    ins, out = dict((state or {}).get("in", {})), {p: d for p, d in (state or {}).get("out", {}).items() if d > ago(REST)}
    for p in [p for p in ins if p not in have]:   # the page is no longer built
        was, n = ins.pop(p), next_month(p)
        if n in have and n not in ins: ins[n] = {"since": day, "why": was["why"], "after": p}
    shown, late = {}, {}
    for d, p, n in rows:
        shown[p] = shown.get(p, 0) + n
        if d > ago(TRIAL + LAG): late[p] = late.get(p, 0) + n
    if sum(late.values()) >= ALIVE:
        for p in [p for p, x in ins.items() if x["since"] <= ago(TRIAL + LAG) and not late.get(p)]:
            del ins[p]; out[p] = day
    free = [p for p in pages if p["ok"] and p["path"] not in ins and p["path"] not in out and p["path"] not in ALWAYS]
    search = sorted((p for p in free if shown.get(p["path"], 0) >= (1 if first else SEEN)), key=lambda p: (-shown[p["path"]], p["path"]))
    trend = sorted((p for p in free if p not in search and p["coming"] and (p["score"] or 0) >= TREND), key=lambda p: (-p["score"], p["path"]))
    n = START if first else DAILY - sum(x["since"] == day and "after" not in x for x in ins.values())
    for p in (search + trend)[:max(n, 0)]:
        ins[p["path"]] = {"since": day, "why": f"search {shown[p['path']]}" if p in search else f"trend {p['score']:.0f}"}
    return {"in": ins, "out": out}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pages"); ap.add_argument("answer"); ap.add_argument("state")
    ap.add_argument("--day", default=dt.datetime.now(dt.timezone.utc).date().isoformat())
    a = ap.parse_args()
    got = json.load(open(a.answer))
    if not got.get("rows"): raise SystemExit(f"Search Console gave no rows: {str(got)[:300]}")
    rows = [(r["keys"][0], re.sub(r"^https?://[^/]+", "", r["keys"][1]) or "/", r["impressions"]) for r in got["rows"]]
    old = json.load(open(a.state)) if os.path.exists(a.state) else None
    new = pick(json.load(open(a.pages)), rows, old, a.day)
    with open(a.state + ".new", "w") as f: json.dump(new, f, indent=1)
    os.replace(a.state + ".new", a.state)
    was = (old or {}).get("in", {})
    for p in new["in"]:
        if p not in was: print(f"  in  {p} ({new['in'][p]['why']})")
    for p in was:
        if p not in new["in"]: print(f"  out {p}")
    print(f"google: {len(new['in'])} pages + {len(ALWAYS)} always")


if __name__ == "__main__":
    main()
