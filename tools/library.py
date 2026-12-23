#!/usr/bin/env python3
"""The titles of the game (/game) and the episodes of every series.

    TMDB_API_KEY=... python3 -I tools/library.py var/data/library.json var/data/releases.json var/data/archive.json

- "titles": the best known films and series of each year since 1980 (TMDB, by the number of votes), a series with its TVmaze id, so a
  mark in the game and a mark on a title page are the same mark. Made again each week (TMDB lets us keep data for 6 months).
- "episodes": every regular episode of those series and of every series with a page (TVmaze, CC BY-SA): number, title, date, score.
  Only the series TVmaze changed since the last run are read again (/updates/shows); specials do not count.
The file is its own cache. A request that fails keeps what was there; exit 1 only when the result is too small to use. Under var/, never in git.
"""
import datetime as dt, json, os, sys, time
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch as F

FIRST, FILMS, SERIES = 1980, 25, 12
NOT_TV = "10763,10764,10766,10767"   # news, reality, soap, talk
TV = F.Limiter(0.52)                 # TVmaze: 20 calls in 10 seconds
GENRE = {"Science Fiction": ["Sci-fi"], "Sci-Fi & Fantasy": ["Sci-fi", "Fantasy"], "Action & Adventure": ["Action", "Adventure"],
         "War & Politics": ["War"], "Kids": ["Family"], "TV Movie": []}

out, snap, arch = sys.argv[1:4]
old = json.load(open(out)) if os.path.exists(out) else {}
now, today = int(time.time()), dt.date.today()
eps = old.get("episodes") or {}


def listed():
    names = {g["id"]: g["name"] for k in ("movie", "tv") for g in (F.tmdb(f"/genre/{k}/list", language="en-US") or {}).get("genres", [])}
    genres = lambda ids: list(dict.fromkeys(x for i in ids for x in GENRE.get(names.get(i), [names[i]] if i in names else [])))
    maze = {t["tmdb"]: t["id"] for t in old.get("titles", []) if t["id"].startswith("tv-")}

    def year(y):
        q = dict(sort_by="vote_count.desc", include_adult="false", language="en-US")
        films = [x for p in (1, 2) for x in (F.tmdb("/discover/movie", primary_release_year=y, page=p, **{"vote_count.gte": 300}, **q) or {}).get("results", [])][:FILMS]
        series = (F.tmdb("/discover/tv", first_air_date_year=y, without_genres=NOT_TV, **{"vote_count.gte": 100}, **q) or {}).get("results", [])[:SERIES]
        return [("movie", x) for x in films] + [("tv", x) for x in series]

    def one(kx):
        k, x = kx
        if not x.get("poster_path"): return None
        t = {"tmdb": x["id"], "title": x["title" if k == "movie" else "name"], "year": int((x.get("release_date") or x.get("first_air_date"))[:4]),
             "genres": genres(x["genre_ids"]), "pic": x["poster_path"], "votes": x["vote_count"]}
        if k == "movie":
            det = F.tmdb(f"/movie/{x['id']}", language="en-US") or {}
            return t | {"id": f"movie-{x['id']}"} | ({"set": det["belongs_to_collection"]["id"]} if det.get("belongs_to_collection") else {})
        if x["id"] in maze: return t | {"id": maze[x["id"]]}
        ext = F.tmdb(f"/tv/{x['id']}/external_ids") or {}
        for name, i in (("imdb", ext.get("imdb_id")), ("thetvdb", ext.get("tvdb_id"))):
            hit = i and F.get(f"https://api.tvmaze.com/lookup/shows?{name}={i}", TV)
            if hit: return t | {"id": f"tv-{hit['id']}"}
        return None   # TVmaze does not know it: no episodes, so not in the game
    with ThreadPoolExecutor(8) as pool:
        stubs = [x for xs in pool.map(year, range(FIRST, today.year + 1)) for x in xs]
        found = [t for t in pool.map(one, stubs) if t]
    return list({t["id"]: t for t in found}.values())


def episodes(i):
    sh = F.get(f"https://api.tvmaze.com/shows/{i[3:]}?embed=episodes", TV)
    if not sh: return
    seasons = {}
    for x in (sh.get("_embedded") or {}).get("episodes") or []:
        if x.get("type", "regular") != "regular" or not x.get("number"): continue
        name = (x.get("name") or "").strip()
        seasons.setdefault(str(x["season"]), []).append([x["number"], "" if F.PLACEHOLDER.match(name) else name, x.get("airdate") or "", (x.get("rating") or {}).get("average")])
    eps[i] = {"at": now, "ended": sh.get("status") == "Ended", "url": sh.get("url"), "seasons": seasons}


titles, made = old.get("titles") or [], old.get("made") or ""
if not titles or made <= (today - dt.timedelta(7)).isoformat():
    new = listed()
    if len(new) >= max(800, len(titles) * .8): titles, made = new, today.isoformat()
    else: print(f"library: only {len(new)} titles, the old list stays", file=sys.stderr)
want = {t["id"] for t in titles} | {t["id"] for t in json.load(open(snap))["items"]} | (set(json.load(open(arch))) if os.path.exists(arch) else set())
want = sorted(i for i in want if i.startswith("tv-"))
changed = F.get("https://api.tvmaze.com/updates/shows?since=month", TV) or {}
read = [i for i in want if i not in eps or changed.get(i[3:], 0) > eps[i]["at"] or now - eps[i]["at"] > 28 * 86400]
with ThreadPoolExecutor(6) as pool: list(pool.map(episodes, read))
eps = {i: eps[i] for i in want if i in eps}
if len(titles) < 800 or len(eps) < len(want) * .9: sys.exit(f"library: too small ({len(titles)} titles, episodes of {len(eps)} of {len(want)} series): not written")
with open(out + ".tmp", "w") as f: json.dump({"made": made, "titles": titles, "episodes": eps}, f, ensure_ascii=False, separators=(",", ":"))
os.replace(out + ".tmp", out)
print(f"library: {len(titles)} titles ({sum(t['id'].startswith('tv-') for t in titles)} series), episodes of {len(eps)} series, {len(read)} read, {len(F.FAILED)} failed requests", file=sys.stderr)
