#!/usr/bin/env python3
"""Every series TVmaze knows, for the search and the /show/<number> pages: the D1 database piy-trackityourself-catalogue.

    python3 -I tools/catalogue.py var/data/catalogue.sqlite var/data/catalogue.sql [--full]

One walk through TVmaze's show index (/shows?page=N, about 390 calls, 4 minutes at their limit of 20 calls in 10 seconds) and one call for
every episode still to come (/schedule/full). The sqlite file is what the live database holds; the .sql file is the difference, made to be
run on it (--full: everything, for an empty database). The caller applies the .sql, then calls again with --done: only then does the
sqlite file count as applied, so a failed upload is sent again the next night.
TVmaze is CC BY-SA: each page credits it and links the show there. Exit 1, nothing written, when a page failed or the walk is too small.
"""
import datetime as dt, json, os, re, sqlite3, sys, unicodedata
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch as F

TV = F.Limiter(0.52)   # TVmaze: 20 calls in 10 seconds
COLS = ["id", "title", "norm", "flat", "year", "ended", "status", "type", "lang", "net", "country", "genres", "summary", "pic", "weight", "score", "url", "next"]
SCHEMA = ["create table if not exists show (id integer primary key, title text not null, norm text not null, flat text not null, year integer, ended integer, "
          "status text, type text, lang text, net text, country text, genres text not null, summary text not null, pic text not null, weight integer not null, "
          "score real, url text not null, next text not null)",
          "create virtual table if not exists find using fts5(norm, flat, content='', contentless_delete=1, tokenize='trigram')",
          "create index if not exists show_norm on show(norm)"]


def norm(s):
    """The same as site/app.js norm(): the search compares the two."""
    s = "".join(c for c in unicodedata.normalize("NFKD", s) if not "\u0300" <= c <= "\u036f").lower().replace("&", " and ")
    return re.sub(r"[\W_]+", " ", s).strip()   # letters and digits of every alphabet


def walk():
    pages, start = {}, 0
    with ThreadPoolExecutor(6) as pool:
        while True:
            block = range(start, start + 24)
            for p, r in zip(block, pool.map(lambda p: F.get(f"https://api.tvmaze.com/shows?page={p}", TV), block)):
                if r is None: sys.exit(f"catalogue: page {p} failed: nothing written")
                pages[p] = r
            if not any(pages[p] for p in block): break   # the end: 24 pages with nothing (a 404 is an empty page)
            start += 24
    return [s for p in sorted(pages) for s in pages[p]]


def coming():
    """{show: [[season, number, name, date], ...]}: what is still to come, at most 40 a show."""
    rows, today = F.get("https://api.tvmaze.com/schedule/full", TV), dt.date.today().isoformat()
    if not rows: sys.exit("catalogue: the schedule failed: nothing written")
    out = {}
    for e in rows:
        show = ((e.get("_embedded") or {}).get("show") or {}).get("id")
        if not show or e.get("type", "regular") != "regular" or not e.get("number") or (e.get("airdate") or "") < today: continue
        name = (e.get("name") or "").strip()
        out.setdefault(show, []).append([e["season"], e["number"], "" if F.PLACEHOLDER.match(name) else name, e["airdate"]])
    return {k: sorted(v, key=lambda x: (x[3], x[0], x[1]))[:40] for k, v in out.items()}


def row(s, nxt):
    ch, n = s.get("webChannel") or s.get("network") or {}, norm(s["name"])
    year = lambda d: int(d[:4]) if d else None
    dump = lambda x: json.dumps(x, ensure_ascii=False, separators=(",", ":"))
    return (s["id"], s["name"], n, n.replace(" ", ""), year(s.get("premiered")), year(s.get("ended")), s.get("status"), s.get("type"), s.get("language"), ch.get("name"),
            (ch.get("country") or {}).get("code"), dump(s.get("genres") or []), F.clean(s.get("summary")), ((s.get("image") or {}).get("medium") or "").replace("http://", "https://"),
            s.get("weight") or 0, (s.get("rating") or {}).get("average"), s["url"], dump(nxt) if nxt else "")


def lit(v):
    if v is None: return "null"
    return str(v) if isinstance(v, (int, float)) else "'" + v.replace("\0", "").replace("'", "''") + "'"


def difference(old, now):
    """The SQL that makes the database of `old` hold `now`; {} = an empty database."""
    put, gone = [r for i, r in now.items() if old.get(i) != r], [i for i in old if i not in now]
    lines = ["select 1;"] if old else [s + ";" for s in SCHEMA]   # a night with no change: an empty file is an error
    lines += [f"delete from {t} where {k} = {i};" for i in gone for t, k in (("show", "id"), ("find", "rowid"))]
    for r in put:
        lines.append(f"insert or replace into show ({','.join(COLS)}) values ({','.join(map(lit, r))});")
        before = old.get(r[0])
        if before and before[2] == r[2]: continue   # the name is the same: the index too
        if old: lines.append(f"delete from find where rowid = {r[0]};")
        lines.append(f"insert into find (rowid, norm, flat) values ({r[0]}, {lit(r[2])}, {lit(r[3])});")
    return lines, put, gone


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    db, sql, new = args[0], args[1], args[0] + ".new"
    if "--done" in sys.argv: os.replace(new, db); return
    shows, nxt = walk(), coming()
    now = {s["id"]: row(s, nxt.get(s["id"])) for s in shows if (s.get("name") or "").strip()}
    old = {}
    if os.path.exists(db) and "--full" not in sys.argv:
        c = sqlite3.connect(db); old = {r[0]: r for r in c.execute(f"select {','.join(COLS)} from show")}; c.close()
    if len(now) < max(80000, len(old) * .98): sys.exit(f"catalogue: only {len(now)} series (before: {len(old)}): nothing written")
    lines, put, gone = difference(old, now)
    with open(sql, "w") as f: f.write("\n".join(lines) + "\n")
    if os.path.exists(new): os.remove(new)
    c = sqlite3.connect(new)
    c.execute(SCHEMA[0]); c.executemany(f"insert into show values ({','.join('?' * len(COLS))})", now.values()); c.commit(); c.close()
    print(f"catalogue: {len(now)} series, {len(put)} new or changed, {len(gone)} gone, {len(nxt)} with a date to come; {os.path.getsize(sql) / 1e6:.1f} MB of SQL", file=sys.stderr)


if __name__ == "__main__": main()
