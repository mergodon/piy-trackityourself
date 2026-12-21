#!/usr/bin/env python3
"""Fetch the release calendar from TVmaze (series) and TMDB (films) into one JSON file.

    TMDB_API_KEY=... python3 -I tools/fetch.py var/data/releases.json [--days-back 7] [--days-ahead 120]

Sources and their rules (README "Sources"): TVmaze is CC BY-SA, TMDB is non-commercial with attribution,
JustWatch (TMDB watch providers) must be credited. No other site is ever in the data path (no IMDb data,
no scraping). The output stays in var/ (gitignored): TMDB data never goes into git.

US dates everywhere (mate, 2026-12-19: "default everything to US ... we will be mostly right"; measured the same day:
86-93% of films open in cinemas in GB, AU, CA, IE within 7 days of the US date, 52 of 121 series premieres are
worldwide streaming dates). Series: every season premiere (episode 1) in the window, US broadcast plus streaming, of Scripted, Animation
and Documentary shows in English. Films: the most popular films per month by TMDB, each with its cinema
and digital dates (US, then GB, CA), the US streaming providers and one YouTube trailer, a wide picture (backdrop) and the title logo.
Exit 1 when a request failed for good or a check fails: a half calendar is never written.
"""
import argparse, datetime as dt, html, json, os, re, sys, threading, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

UA = "piy-trackityourself/0.1 (open source release calendar)"
TAG = re.compile(r"<[^>]+>")
TV_TYPES = {"Scripted", "Animation", "Documentary"}
FILM_PAGES_PER_MONTH = 5            # 20 films a page: the 100 most popular films of each month
CINEMA, DIGITAL = (2, 3), (4,)      # TMDB release types (developer.themoviedb.org/reference/movie-release-dates)
COUNTRIES = ("US", "GB", "CA")      # a cinema date only from these, US first: no date beats a wrong one
FAILED = []


class Limiter:
    """At most one request per `gap` seconds, across threads."""
    def __init__(self, gap): self.gap, self.lock, self.next = gap, threading.Lock(), 0.0
    def wait(self):
        with self.lock:
            now = time.monotonic(); w = max(0.0, self.next - now); self.next = max(now, self.next) + self.gap
        if w: time.sleep(w)


TVMAZE_RL, TMDB_RL = Limiter(0.25), Limiter(0.05)   # TVmaze: 20 per 10 s allowed; TMDB: about 50 a second


def get(url, rl, tries=4):
    """JSON, [] for a 404 (an empty day), or None after the last try (recorded in FAILED)."""
    for i in range(tries):
        rl.wait()
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404: return []
            time.sleep(2 + 2 * i if e.code == 429 else 1 + i)
        except Exception:
            time.sleep(1 + i)
    FAILED.append(re.sub(r"api_key=[^&]+", "api_key=<key>", url))
    return None


def clean(s):
    return html.unescape(TAG.sub("", s)).strip() if s else ""


def slug(s):
    s = re.sub(r"[^a-z0-9]+", "-", (s or "").lower()).strip("-")
    return s[:60].strip("-") or "title"


# ---------------------------------------------------------------- series (TVmaze)
def fetch_tv(start, end):
    days = [start + dt.timedelta(d) for d in range((end - start).days + 1)]

    def day(d):
        ds = d.isoformat()
        return (get(f"https://api.tvmaze.com/schedule?country=US&date={ds}", TVMAZE_RL) or [],
                [(e.get("_embedded") or {}).get("show") and dict(e, show=e["_embedded"]["show"])
                 for e in (get(f"https://api.tvmaze.com/schedule/web?date={ds}", TVMAZE_RL) or [])])

    shows = {}
    with ThreadPoolExecutor(8) as pool:
        for bc, web in pool.map(day, days):
            for ep in bc + [e for e in web if e]:
                sh = ep.get("show") or {}
                if ep.get("number") != 1 or not ep.get("airdate") or sh.get("type") not in TV_TYPES:
                    continue
                if sh.get("language") != "English":
                    continue
                ch = sh.get("webChannel") or sh.get("network") or {}
                season = ep.get("season") or 1
                ev = {"date": ep["airdate"], "kind": "series" if season == 1 else "season",
                      "label": "New series" if season == 1 else f"Season {season}", "season": season}
                t = shows.setdefault(sh["id"], {
                    "id": f"tv-{sh['id']}", "kind": "tv", "slug": slug(sh.get("name")), "title": sh.get("name"),
                    "network": ch.get("name") or "", "country": ((ch.get("country") or {}).get("code") or ""),
                    "genres": sh.get("genres") or [], "summary": clean(sh.get("summary")),
                    "poster": ((sh.get("image") or {}).get("medium") or "").replace("http://", "https://"),
                    "popularity": sh.get("weight") or 0, "rating": (sh.get("rating") or {}).get("average"),
                    "votes": None, "source": "TVmaze", "source_url": sh.get("url"),
                    "imdb": (sh.get("externals") or {}).get("imdb"), "tvdb": (sh.get("externals") or {}).get("thetvdb"),
                    "trailer": None, "providers": None,
                    "events": []})
                if not any(e["season"] == season for e in t["events"]):   # broadcast and web list one premiere twice
                    t["events"].append(ev)
    out = list(shows.values())
    with ThreadPoolExecutor(8) as pool:   # one call a show: the wide picture and title logo, the seasons and the episodes
        emb = lambda t: get(f"https://api.tvmaze.com/shows/{t['id'][3:]}?embed[]=images&embed[]=seasons&embed[]=episodes", TVMAZE_RL)
        for t, sh in zip(out, pool.map(emb, out)):
            em = (sh or {}).get("_embedded") or {}
            imgs = em.get("images") if isinstance(em.get("images"), list) else []
            for ev in t["events"]:
                ev.update(season_facts(ev["season"], em.get("seasons") or [], em.get("episodes") or [], dt.date.today().isoformat()))
                ev.update(season_story(ev["season"], em.get("seasons") or [], em.get("episodes") or []))
            url = lambda kind: next((((i.get("resolutions") or {}).get("original") or {}).get("url", "").replace("http://", "https://")
                                    for i in imgs if i.get("type") == kind), "")
            t["backdrop"], t["logo"] = url("background"), url("typography")
        for t, extra in zip(out, pool.map(tv_tmdb, out)): t.update(extra)
    return out


PLACEHOLDER = re.compile(r"^(episode\s*#?[\d.]+|tba|tbd|untitled.*)$", re.I)   # TVmaze's name for an episode with no title yet


def season_story(n, seasons, episodes):
    """The episodes of season n (number, title, date: what TVmaze lists so far, a title "" when it has none yet) and, for
    season 2 on, the recap of season n-1: TVmaze's season summary and its episode summaries, unchanged (CC BY-SA). The recap
    is left out when fewer than half of its episodes have a summary: a recap with holes tells no story."""
    regular = lambda k: sorted((x for x in episodes if x.get("season") == k and x.get("type", "regular") == "regular"),
                               key=lambda x: x.get("number") or 0)
    name = lambda x: "" if PLACEHOLDER.match((x.get("name") or "").strip()) else (x.get("name") or "").strip()
    out = {}
    if eps := [{"n": x.get("number"), "name": name(x), "date": x.get("airdate") or ""} for x in regular(n)]:
        out["list"] = eps
    prev = [{"n": x.get("number"), "name": name(x), "summary": clean(x.get("summary"))} for x in regular(n - 1)] if n > 1 else []
    if prev and sum(bool(p["summary"]) for p in prev) * 2 >= len(prev):
        s = next((x for x in seasons if x.get("number") == n - 1), {}) or {}
        out["recap"] = {"summary": clean(s.get("summary")), "episodes": prev}
    return out


WATCH = ("US", "GB", "CA", "AU", "IE")   # the countries with pages (mate, 2026-12-20: "english first ... uk canada au ir")


def providers(det, cc="US"):
    """The watch providers of a TMDB title in one country (JustWatch data, credited on the page), or None."""
    us = ((det.get("watch/providers") or {}).get("results") or {}).get(cc) or {}
    names = lambda k: [p["provider_name"] for p in sorted(us.get(k) or [], key=lambda p: p.get("display_priority", 99))][:6]
    return {"stream": names("flatrate"), "rent": names("rent"), "buy": names("buy")} if us else None


def watch(det):
    """The providers in each country with pages: {country: providers}; a country with none left out."""
    return {cc: p for cc in WATCH if (p := providers(det, cc))}


def trailer(videos, date=False):
    """The YouTube key of the first official trailer, else the first trailer, else None; date=True: its upload day."""
    vids = [v for v in (videos or {}).get("results", []) if v.get("site") == "YouTube" and v.get("type") == "Trailer"]
    vids.sort(key=lambda v: (not v.get("official"), v.get("published_at") or ""))
    if date: return (vids[0].get("published_at") or "")[:10] if vids else ""
    return vids[0]["key"] if vids else None


def tv_tmdb(t):
    """A series' US watch providers and the trailer of its new season, from TMDB, found by the IMDb or TheTVDB id TVmaze
    gives. The trailer is the season's own; a show's general trailer only for a new series: a season 1 trailer on a
    season 4 page would show the wrong season."""
    hit = None
    for ext, src in ((t.get("imdb"), "imdb_id"), (t.get("tvdb"), "tvdb_id")):
        if ext and not hit:
            hit = next(iter((tmdb(f"/find/{ext}", external_source=src) or {}).get("tv_results") or []), None)
    if not hit: return {}
    det = tmdb(f"/tv/{hit['id']}", append_to_response="watch/providers,videos", language="en-US")
    if not isinstance(det, dict): return {}
    n = t["events"][0]["season"]
    vids = tmdb(f"/tv/{hit['id']}/season/{n}/videos", language="en-US")
    if not trailer(vids) and n == 1: vids = det.get("videos")
    # TVmaze has no poster or wide picture for some new shows: TMDB's fill the gap (never replace TVmaze's)
    img = {k: f"https://image.tmdb.org/t/p/{w}{det[p]}" for k, w, p in (("poster", "w342", "poster_path"), ("backdrop", "w1280", "backdrop_path"))
           if not t.get(k) and det.get(p)}
    return {"providers": providers(det), "watch": watch(det), "trailer": trailer(vids), "trailer_date": trailer(vids, date=True), "tmdb": hit["id"]} | img


def season_facts(n, seasons, episodes, today):
    """What TVmaze knows of season n, and nothing guessed: a key is left out when TVmaze does not know it.
    episodes: the season's episode order, else (a season already over) the episodes listed. A season to come often lists
    only its first episodes, and TVmaze's endDate is only the last one listed: so "all on day one" and the last date need
    every episode dated; "weekly" needs 3 dates, three quarters of them on one weekday."""
    s = next((x for x in seasons if x.get("number") == n), {}) or {}
    days = sorted(e["airdate"] for e in episodes if e.get("season") == n and e.get("type", "regular") == "regular" and e.get("airdate"))
    count = s.get("episodeOrder") or (len(days) if days and days[-1] < today else None)
    full = bool(count) and len(days) == count
    out = {"episodes": count}
    if full and count > 1 and days[0] == days[-1]: out["drop"] = "all"
    elif len(days) >= 3 and days[0] != days[-1]:
        wd = [dt.date.fromisoformat(d).strftime("%A") for d in days]
        top = max(set(wd), key=wd.count)
        if wd.count(top) >= len(wd) * .75: out["drop"], out["weekday"] = "weekly", top
        if days.count(days[0]) > 1: out["first_day"] = days.count(days[0])
    if full: out["finale"] = days[-1]
    return {k: v for k, v in out.items() if v}


# ---------------------------------------------------------------- films (TMDB)
def tmdb(path, **params):
    params["api_key"] = os.environ["TMDB_API_KEY"]
    return get(f"https://api.themoviedb.org/3{path}?{urllib.parse.urlencode(params)}", TMDB_RL)


def months(start, end):
    y, m = start.year, start.month
    while dt.date(y, m, 1) <= end:
        first, nxt = dt.date(y, m, 1), dt.date(y + (m == 12), m % 12 + 1, 1)
        yield max(first, start), min(nxt - dt.timedelta(1), end)
        y, m = nxt.year, nxt.month


def film_dates(det, only=None):
    """The cinema and digital dates: US first, else GB, CA (the calendar); only=(country,): that country's own dates."""
    by = {c["iso_3166_1"]: c.get("release_dates") or [] for c in (det.get("release_dates") or {}).get("results", [])}
    first = lambda cc, want: min((r["release_date"][:10] for r in by.get(cc, []) if r.get("type") in want and r.get("release_date")), default=None)
    out = []
    for kind, label, want, ccs in (("cinema", "In theaters", CINEMA, only or COUNTRIES),
                                   ("digital", "Digital", DIGITAL, only or COUNTRIES + tuple(sorted(by)))):
        d = next((x for x in (first(cc, want) for cc in ccs) if x), None)
        if d: out.append({"date": d, "kind": kind, "label": label})
    return out


def film(m):
    det = tmdb(f"/movie/{m['id']}", append_to_response="release_dates,videos,watch/providers,images",
               include_image_language="en,null", language="en-US")
    if not isinstance(det, dict): return None   # failed (in FAILED) or a 404 ([]): leave it out
    events = film_dates(det)
    if not events: return None                 # no dated release in our countries: not on the calendar
    pcs = det.get("production_countries") or []
    return {"id": f"movie-{m['id']}", "kind": "movie", "slug": slug(det.get("title")), "title": det.get("title"),
            "network": "", "country": pcs[0]["iso_3166_1"] if pcs else "",
            "genres": [g["name"] for g in det.get("genres") or []], "summary": det.get("overview") or "",
            "poster": f"https://image.tmdb.org/t/p/w342{det['poster_path']}" if det.get("poster_path") else "",
            "popularity": det.get("popularity") or 0, "rating": det.get("vote_average") or None,
            "votes": det.get("vote_count") or 0, "runtime": det.get("runtime") or None,
            "language": det.get("original_language") or "",
            "source": "TMDB", "source_url": f"https://www.themoviedb.org/movie/{m['id']}", "imdb": det.get("imdb_id"),
            "trailer": trailer(det.get("videos")), "trailer_date": trailer(det.get("videos"), date=True),
            "backdrop": f"https://image.tmdb.org/t/p/w1280{det['backdrop_path']}" if det.get("backdrop_path") else "",
            "logo": next((f"https://image.tmdb.org/t/p/w500{i['file_path']}" for i in (det.get("images") or {}).get("logos", [])
                          if i.get("iso_639_1") == "en"), ""),
            "providers": providers(det), "watch": watch(det), "dates_by": {cc: d for cc in WATCH[1:] if (d := film_dates(det, (cc,)))},
            "events": events}


def fetch_films(start, end):
    stubs, seen = [], set()
    for a, b in months(start - dt.timedelta(60), end):   # a film's digital date comes weeks after its cinema date
        for page in range(1, FILM_PAGES_PER_MONTH + 1):
            res = tmdb("/discover/movie", sort_by="popularity.desc", include_adult="false", language="en-US",
                       **{"primary_release_date.gte": a.isoformat(), "primary_release_date.lte": b.isoformat(), "page": page})
            if res is None: break
            for m in res.get("results", []):
                if m["id"] not in seen: seen.add(m["id"]); stubs.append(m)
            if page >= res.get("total_pages", 1): break
    with ThreadPoolExecutor(8) as pool:
        return [f for f in pool.map(film, stubs) if f]


# ---------------------------------------------------------------- rank, window, checks
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--days-back", type=int, default=7)
    ap.add_argument("--days-ahead", type=int, default=120)
    a = ap.parse_args()
    if not os.environ.get("TMDB_API_KEY"): sys.exit("TMDB_API_KEY is not set (README \"Run it\")")
    today = dt.date.today()
    start, end = today - dt.timedelta(a.days_back), today + dt.timedelta(a.days_ahead)
    items = fetch_tv(start, end) + fetch_films(start, end)
    for t in items:   # only the events inside the window; the title stays when one is left
        t["events"] = sorted((e for e in t["events"] if start.isoformat() <= e["date"] <= end.isoformat()), key=lambda e: e["date"])
    items = [t for t in items if t["events"]]
    # Films: English-language ones, like the series (the PoC audience). A big film in another language still gets in.
    pop = sorted(t["popularity"] for t in items if t["kind"] == "movie")
    top = pop[int(len(pop) * 0.9)] if pop else 0
    items = [t for t in items if t["kind"] == "tv" or t.get("language") == "en" or t["popularity"] >= top]
    # TVmaze weight (0-100) and TMDB popularity are two scales: rank each as a percentile inside its own kind
    for kind in ("tv", "movie"):
        xs = sorted((t for t in items if t["kind"] == kind), key=lambda t: t["popularity"])
        for i, t in enumerate(xs): t["rank"] = round(100 * (i + 1) / len(xs))
    seen_paths = {}
    for t in sorted(items, key=lambda t: t["id"]):     # two titles with one name get the id in the path
        p = f"/{'tv' if t['kind'] == 'tv' else 'movie'}/{t['slug']}"
        t["path"] = p if p not in seen_paths else f"{p}-{t['id'].split('-')[1]}"
        seen_paths[t["path"]] = 1
    n_tv, n_film = sum(t["kind"] == "tv" for t in items), sum(t["kind"] == "movie" for t in items)
    print(f"{start}..{end}: {n_tv} series, {n_film} films, {len(FAILED)} failed requests", file=sys.stderr)
    if FAILED:
        print("\n".join(FAILED[:10]), file=sys.stderr); sys.exit(1)
    if n_tv < 40 or n_film < 60:                 # far below every normal run: a source changed, do not publish it
        sys.exit(f"too few titles ({n_tv} series, {n_film} films): not written")
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    tmp = a.out + ".tmp"
    with open(tmp, "w") as f:
        json.dump({"generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
                   "from": start.isoformat(), "to": end.isoformat(), "items": items}, f, ensure_ascii=False)
    os.replace(tmp, a.out)


if __name__ == "__main__":
    main()
