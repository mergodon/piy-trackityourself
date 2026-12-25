#!/usr/bin/env python3
"""The series and films people know: every series with a score, a date to come or a weight of 50 on TVmaze, and every film with 100 votes on TMDB, for the search, /show/<number> and /film/<number>: the D1 database
piy-trackityourself-catalogue.

    TMDB_API_KEY=... python3 -I tools/catalogue.py var/data/catalogue.sqlite var/data/catalogue.sql [--full] [--strict]

One walk through TVmaze's show index (/shows?page=N, about 390 calls, 4 minutes at their limit of 20 calls in 10 seconds) and one call for
every episode still to come (/schedule/full). At the same time the films (about 24,000 in 1,300 calls to TMDB, a year at a time: a query
stops at 10,000), each night again: TMDB lets us keep data for 6 months. A film has the id -<TMDB id>, so both kinds share one table and
one index; its dates stay in our calendar only. The limits are mate's idea (2026-12-25: "films which is worth to download", then "the same stuff with series"). TVmaze gives no number of votes,
so a series is measured by worth(): 38,000 of 92,000; of 109 series with about 50 votes on TMDB it keeps 100. A series that is in stays in when
its weight falls (it can be on a list), until TVmaze has it no more; --strict: the limit for all, also for those that are in. The sqlite file is what the live database holds; the .sql file is the difference, made to be
run on it (--full: everything, for an empty database). The caller applies the .sql, then calls again with --done: only then does the
sqlite file count as applied, so a failed upload is sent again the next night.
TVmaze is CC BY-SA: each page credits it and links the show there; a film page does the same for TMDB. Exit 1, nothing written, when a page failed or the walk is too small.
"""
import datetime as dt, json, math, os, re, sqlite3, sys, unicodedata
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch as F

TV = F.Limiter(0.52)   # TVmaze: 20 calls in 10 seconds
VOTES, WEIGHT = 100, 50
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


def worth(r):
    """A row of a series: does somebody look for it? Its score, its weight (TVmaze's popularity, 0 to 100), its dates to come."""
    return r[15] is not None or r[14] >= WEIGHT or r[17] != ""


def films():
    names = {g["id"]: g["name"] for g in (F.tmdb("/genre/movie/list", language="en-US") or {}).get("genres", [])}
    if not names: sys.exit("catalogue: the film genres failed: nothing written")

    def page(year, n):
        when = {"primary_release_date.lte": f"{year}-12-31"} if year == 1919 else {"primary_release_year": year}   # 1919: and all before it
        r = F.tmdb("/discover/movie", sort_by="vote_count.desc", include_adult="false", language="en-US", page=n, **{"vote_count.gte": VOTES}, **when)
        if not r: sys.exit(f"catalogue: films of {year}, page {n} failed: nothing written")
        return r

    years = range(1919, dt.date.today().year + 1)
    with ThreadPoolExecutor(8) as pool:
        first = list(pool.map(lambda y: page(y, 1), years))
        rest = list(pool.map(lambda a: page(*a), [(y, n) for y, r in zip(years, first) for n in range(2, r["total_pages"] + 1)]))
    return [film_row(m, [names[g] for g in m["genre_ids"] if g in names]) for r in first + rest for m in r["results"] if m.get("title") and not m.get("softcore")]


def film_row(m, genres):
    n, year = norm(m["title"]), int(m["release_date"][:4]) if m.get("release_date") else None
    return (-m["id"], m["title"], n, n.replace(" ", ""), year, year, "Released", "Film", m.get("original_language"), None, None, json.dumps(genres, ensure_ascii=False, separators=(",", ":")),
            m.get("overview") or "", f"https://image.tmdb.org/t/p/w185{m['poster_path']}" if m.get("poster_path") else "",
            min(100, round(22 * math.log10(max(m["vote_count"], 1)))),   # 100 votes: 44, 1,000: 66, 35,000: 100 (TVmaze's weight is 0 to 100 too)
            round(m["vote_average"], 1), f"https://www.themoviedb.org/movie/{m['id']}", "")


def still(old, now):
    """A film that fell just under the limit stays (it can be on a list): it goes only when TMDB has it no more."""
    lost = [i for i in old if i < 0 and i not in now]
    if len(lost) > 500: sys.exit(f"catalogue: {len(lost)} films are missing: nothing written")
    with ThreadPoolExecutor(8) as pool: found = list(pool.map(lambda i: F.tmdb(f"/movie/{-i}", language="en-US"), lost))
    if None in found: sys.exit("catalogue: a film check failed: nothing written")
    return {-m["id"]: film_row(m, [g["name"] for g in m["genres"]]) for m in found if m}   # a 404 is []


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
    lines += [f"delete from {t} where {k} in ({','.join(map(str, gone[n:n + 500]))});" for n in range(0, len(gone), 500) for t, k in (("show", "id"), ("find", "rowid"))]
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
    with ThreadPoolExecutor(1) as side:   # two sources, two limits: at the same time
        movies = side.submit(films)
        shows, nxt = walk(), coming()
        series = {s["id"]: row(s, nxt.get(s["id"])) for s in shows if (s.get("name") or "").strip()}
        movies = {r[0]: r for r in movies.result()}
    if len(series) < 80000: sys.exit(f"catalogue: only {len(series)} series on TVmaze: nothing written")
    old = {}
    if os.path.exists(db) and "--full" not in sys.argv:
        c = sqlite3.connect(db); old = {r[0]: r for r in c.execute(f"select {','.join(COLS)} from show")}; c.close()
    now = {i: r for i, r in series.items() if worth(r) or (i in old and "--strict" not in sys.argv)} | movies
    now |= still(old, now)
    for kind, least, mine in (("series", 30000, lambda i: i > 0), ("films", 20000, lambda i: i < 0)):
        n, before = sum(map(mine, now)), sum(map(mine, old))
        if n < max(least, 0 if "--strict" in sys.argv else before * .98): sys.exit(f"catalogue: only {n} {kind} (before: {before}): nothing written")
    lines, put, gone = difference(old, now)
    with open(sql, "w") as f: f.write("\n".join(lines) + "\n")
    if os.path.exists(new): os.remove(new)
    c = sqlite3.connect(new)
    c.execute(SCHEMA[0]); c.executemany(f"insert into show values ({','.join('?' * len(COLS))})", now.values()); c.commit(); c.close()
    print(f"catalogue: {sum(i > 0 for i in now)} series, {sum(i < 0 for i in now)} films, {len(put)} new or changed, {len(gone)} gone, {len(nxt)} with a date to come; {os.path.getsize(sql) / 1e6:.1f} MB of SQL", file=sys.stderr)


if __name__ == "__main__": main()
