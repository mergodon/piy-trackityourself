#!/usr/bin/env python3
"""Trending signals for the titles of one snapshot: what people look at, search for and talk about.

    python3 -I tools/signals.py var/data/releases.json var/data/signals.json [--serpapi daily|weekly|none]

Needs TMDB_API_KEY and TRAKT_CLIENT_ID; SERPAPI_API_KEY for --serpapi (README "Trending"). Writes {id: {...}} for every title plus "_meta".

Sources, and what may be shown (README "Trending" has the terms):
- Wikidata (CC0): the article of each title, and the facts of its page: director, creator, based on, follows.
- Wikipedia page views (CC0, free): the article of each title through Wikidata (TMDB film id P4947, TVmaze id P8600),
  daily views for the last 14 days. The main signal, and the number we may show.
- TMDB trending (films and series, the week): is the title on it (series through Wikidata P4983, TMDB series id).
- Trakt (free, any use with the credit on /about; https://trakt.tv/docs, API use policy): "anticipated", how many
  Trakt users' lists hold a coming title, and "trending", how many watch a title now (a title that is out drops off
  anticipated). Films matched by TMDB id, series by IMDb id, else TMDB series id. A score input, named where the score
  is explained; never shown as a Trakt rating.
- SerpApi, daily (2 credits): Google Trends "Trending Now" (US, 24 h) and Yahoo trends, the Entertainment ones only,
  matched to the titles by name. Shown only as our own "Trending today" mark, never their words or numbers.
- SerpApi, weekly (cached per ISO week in var/signals/, so a second run that week spends nothing): Google News links
  (headline, source, link: shown as links out) and TikTok plays (a score input only, never shown) for the top 20.
Every SerpApi call is one line in var/serpapi-log.jsonl ({at, engine, q}): the credits each run spent.

The score (0-100) is ours: 50 x the percentile of 7-day Wikipedia views, 10 x the percentile of their growth over the 7
days before, 15 x the better of two Trakt percentiles (lists or watchers), 10 for TMDB trending, 10 for a Trending Now match, 5 x the percentile
of TikTok plays (when known).
Each title keeps its "parts" (the points of each input) and its "rank" (1 = the highest score), for the title page.
YouTube numbers are never an input (YouTube's developer policies forbid derived metrics).
"""
import argparse, datetime as dt, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

UA = "piy-trackityourself/0.1 (https://github.com/mergodon/piy-trackityourself)"
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
LOG = os.path.join(ROOT, "var", "serpapi-log.jsonl")
TOP = 20


def get(url, tries=5, **headers):
    """JSON, None for a 404. A 429 or 5xx waits longer each time (Retry-After when the server sends one); the
    last fault is in the message, so a failed night says why."""
    last = ""
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, **headers})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 404: return None
            if e.code == 400:   # our request is wrong: asking again spends another credit for the same answer
                raise RuntimeError(f"400 {e.read()[:300]!r}: {hide(url)}")
            last = f"HTTP {e.code}"
            wait = e.headers.get("Retry-After", "")
            time.sleep(min(int(wait), 120) if wait.isdigit() else 3 * 2 ** i)   # 3, 6, 12, 24 s
        except Exception as e:
            last = f"{type(e).__name__}: {e}"
            time.sleep(3 * 2 ** i)
    raise RuntimeError(f"failed after {tries} tries ({last}): {hide(url)}")


def hide(url):
    return re.sub(r"api_key=[^&]+", "api_key=<key>", url)


def serp(engine, **q):
    with open(LOG, "a") as f:
        f.write(json.dumps({"at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "engine": engine, "q": q.get("q", "")}) + "\n")
    q.update(engine=engine, api_key=os.environ["SERPAPI_API_KEY"])
    d = get("https://serpapi.com/search.json?" + urllib.parse.urlencode(q))
    if d and "hasn't returned any results" in (d.get("error") or ""):
        return {}   # an empty answer, not a fault
    if not d or d.get("error"):
        raise RuntimeError(f"SerpApi {engine}: {(d or {}).get('error')}")
    return d


# ---------------------------------------------------------------- Wikidata + Wikipedia
def wikidata(items):
    """{title id: {"article": "Avengers:_Doomsday", "tmdb_tv": "123"}} through one SPARQL query per kind."""
    out = {}
    for kind, prop, ids in (("movie", "P4947", [t["id"][6:] for t in items if t["kind"] == "movie"]),
                            ("tv", "P8600", [t["id"][3:] for t in items if t["kind"] == "tv"])):
        if not ids: continue
        values = " ".join(f'"{i}"' for i in ids)
        sparql = f"""SELECT ?id ?article ?tmdbtv WHERE {{ VALUES ?id {{ {values} }} ?item wdt:{prop} ?id .
          OPTIONAL {{ ?item wdt:P4983 ?tmdbtv . }}
          OPTIONAL {{ ?a schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?article . }} }}"""
        d = get("https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": sparql, "format": "json"}),
                Accept="application/sparql-results+json")
        for b in d["results"]["bindings"]:
            x = out.setdefault(f"{kind}-{b['id']['value']}", {})
            if "article" in b: x["article"] = b["article"]["value"].replace(" ", "_")
            if "tmdbtv" in b: x["tmdb_tv"] = b["tmdbtv"]["value"]
    return out


FACTS = (("director", "P57"), ("creator", "P170"), ("based_on", "P144"), ("follows", "P155"))


def wikidata_facts(items):
    """{title id: {"director": [names], "creator": [...], "based_on": [...], "follows": [...]}} from Wikidata (CC0), for
    the title page. No cast: Wikidata gives an order (P1545) for almost none (3 of 683 titles, 2026-12-20)."""
    out = {}
    for kind, prop, ids in (("movie", "P4947", [t["id"][6:] for t in items if t["kind"] == "movie"]),
                            ("tv", "P8600", [t["id"][3:] for t in items if t["kind"] == "tv"])):
        for k in range(0, len(ids), 150):   # one query per 150 titles: the endpoint stops a query after 60 s
            values = " ".join(f'"{i}"' for i in ids[k:k + 150])
            parts = " ".join(f"OPTIONAL {{ ?item wdt:{p} ?{f} . ?{f} rdfs:label ?{f}L . FILTER(LANG(?{f}L) = \"en\") }}" for f, p in FACTS)
            sel = " ".join(f'(GROUP_CONCAT(DISTINCT ?{f}L; separator="|") AS ?{f})' for f, _ in FACTS)
            sparql = f"""SELECT ?id {sel} WHERE {{ VALUES ?id {{ {values} }} ?item wdt:{prop} ?id . {parts} }} GROUP BY ?id"""
            d = get("https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": sparql, "format": "json"}),
                    Accept="application/sparql-results+json")
            for b in d["results"]["bindings"]:
                x = {}
                for f, _ in FACTS:
                    v = [s for s in b.get(f, {}).get("value", "").split("|") if s]
                    if v: x[f] = sorted(v)[:3]
                if x: out[f"{kind}-{b['id']['value']}"] = x
    return out


def pageviews(article, end):
    start = end - dt.timedelta(13)
    url = (f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/all-access/user/"
           f"{urllib.parse.quote(article, safe='')}/daily/{start:%Y%m%d}/{end:%Y%m%d}")
    d = get(url)
    days = {i["timestamp"][:8]: i["views"] for i in (d or {}).get("items", [])}
    v = [days.get((start + dt.timedelta(k)).strftime("%Y%m%d")) for k in range(14)]
    # A missing day inside the window had no views (0); missing days at the end are not published yet (Wikimedia
    # publishes some articles hours later than others): None, never a 0 that pulls the week down.
    last = max((k for k, x in enumerate(v) if x is not None), default=-1)
    return [x if x is not None else (None if k > last else 0) for k, x in enumerate(v)]


# ---------------------------------------------------------------- name matching
STOP = {"the", "a", "an", "of", "and", "part", "season", "movie", "film", "series", "show"}


def norm(s):
    return " ".join(re.sub(r"[^a-z0-9]+", " ", s.lower()).split())


def names(title):
    """The forms of a title a search may use: the whole, the part before and after a colon. Each at least 7 letters
    and not one common word, so "Allegiance" or "Doomsday" alone do not match every news line."""
    parts = {title} | ({p.strip() for p in title.split(":")} if ":" in title else set())
    out = set()
    for p in parts:
        n = norm(p)
        words = [w for w in n.split() if w not in STOP]
        if len(n.replace(" ", "")) >= 7 and (len(words) >= 2 or p == title):
            out.add(n)
    return out


def matches(texts, items):
    """{title id: [the text it matched]} for whole-word matches of a title's names in the texts."""
    hit = {}
    for t in items:
        for n in names(t["title"]):
            rx = re.compile(rf"\b{re.escape(n)}\b")
            for x in texts:
                if rx.search(norm(x)):
                    hit.setdefault(t["id"], []).append(x)
    return hit


# ---------------------------------------------------------------- main
TRAKT_PAGES = 10   # 100 titles a page: at most 1,000 films and 1,000 series a list, about 30 calls a night


def trakt(lst, field):
    """{("movie", tmdb id) | ("imdb", id) | ("tv", tmdb id): count} from a Trakt list of films and series:
    anticipated (list_count) or trending (watchers)."""
    out, h = {}, {"trakt-api-version": "2", "trakt-api-key": os.environ["TRAKT_CLIENT_ID"]}
    for kind, key in (("movies", "movie"), ("shows", "show")):
        for page in range(1, TRAKT_PAGES + 1):
            rows = get(f"https://api.trakt.tv/{kind}/{lst}?page={page}&limit=100", **h) or []
            for r in rows:
                ids, n = r[key]["ids"], r[field]
                if kind == "movies" and ids.get("tmdb"): out[("movie", str(ids["tmdb"]))] = n
                if kind == "shows":
                    if ids.get("imdb"): out[("imdb", ids["imdb"])] = n
                    if ids.get("tmdb"): out[("tv", str(ids["tmdb"]))] = n
            if len(rows) < 100: break
    return out


def rate(v):
    """The last 7 days against the 7 before, per day known."""
    now = [x for x in v[7:] if x is not None]
    return (sum(now) / len(now) * 7 + 1) / (sum(v[:7]) + 1) if now else None


def pct(values):
    xs = sorted(v for v in values.values() if v is not None)
    return {k: (sum(x <= v for x in xs) / len(xs) if xs and v is not None else 0) for k, v in values.items()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data"); ap.add_argument("out")
    ap.add_argument("--serpapi", choices=["daily", "weekly", "none"], default="weekly",
                    help="daily: Trending Now only; weekly: also news and TikTok, once per ISO week (default)")
    a = ap.parse_args()
    snap = json.load(open(a.data))
    items = snap["items"]
    day = dt.date.fromisoformat(snap["generated"][:10]) - dt.timedelta(1)   # yesterday: the last full day of views
    os.makedirs(os.path.join(ROOT, "var", "signals"), exist_ok=True)

    wd = wikidata(items)
    facts = wikidata_facts(items)
    with ThreadPoolExecutor(4) as pool:   # 200 requests a minute allowed with a User-Agent: 4 at a time stays far below
        arts = [(t["id"], wd[t["id"]]["article"]) for t in items if wd.get(t["id"], {}).get("article")]
        views = dict(zip([i for i, _ in arts], pool.map(lambda x: pageviews(x[1], day), arts)))

    key = os.environ["TMDB_API_KEY"]
    trending = set()
    for kind in ("movie", "tv"):
        d = get(f"https://api.themoviedb.org/3/trending/{kind}/week?api_key={key}")
        trending |= {f"{kind}:{r['id']}" for r in d["results"]}

    tl, tw = trakt("anticipated", "list_count"), trakt("trending", "watchers")
    tk = lambda m, t: (m.get(("movie", t["id"][6:])) if t["kind"] == "movie" else
                       m.get(("imdb", t.get("imdb") or "")) or m.get(("tv", str(wd.get(t["id"], {}).get("tmdb_tv") or ""))))
    sig = {}
    for t in items:
        v = views.get(t["id"])
        tmdb_id = f"movie:{t['id'][6:]}" if t["kind"] == "movie" else (f"tv:{wd[t['id']]['tmdb_tv']}" if wd.get(t["id"], {}).get("tmdb_tv") else "")
        sig[t["id"]] = {"article": wd.get(t["id"], {}).get("article"), "views": v,
                        "views7": sum(x for x in v[7:] if x is not None) if v else None,
                        "days7": sum(x is not None for x in v[7:]) if v else None,   # under 7: the last day not published yet
                        "growth": rate(v) if v else None,
                        "tmdb_trending": tmdb_id in trending, "trending_now": [], "news": [], "tiktok": None,
                        "trakt": tk(tl, t), "trakt_watchers": tk(tw, t), "facts": facts.get(t["id"], {})}

    if a.serpapi != "none":
        tn = serp("google_trends_trending_now", geo="US", hours=24)
        texts = [x for s in tn.get("trending_searches", []) if any(c.get("name") == "Entertainment" for c in s.get("categories", []))
                 for x in [s["query"]] + s.get("trend_breakdown", [])]
        yt = serp("yahoo_trends")
        texts += [x for s in yt.get("trending_topics", []) if s.get("category") == "Entertainment"
                  for x in (s.get("title", ""), s.get("description", ""))]
        for i, hits in matches(texts, items).items():
            sig[i]["trending_now"] = sorted(set(hits))[:5]

    def score(with_tiktok):
        p7 = pct({i: s["views7"] / s["days7"] if s["views7"] is not None and s["days7"] else None for i, s in sig.items()})   # views a day
        pg = pct({i: s["growth"] for i, s in sig.items()})
        pt = pct({i: s["tiktok"] for i, s in sig.items()}) if with_tiktok else {}
        pk = pct({i: s["trakt"] for i, s in sig.items()})
        pw = pct({i: s["trakt_watchers"] for i, s in sig.items()})
        for i, s in sig.items():   # parts: the points of each input, so a page can show where the score comes from
            s["parts"] = {"views": round(50 * p7[i] * (s["views7"] is not None), 1), "growth": round(10 * pg[i] * (s["growth"] is not None), 1),
                          "trakt": round(15 * max(pk[i] * (s["trakt"] is not None), pw[i] * (s["trakt_watchers"] is not None)), 1),
                          "tmdb": 10 * s["tmdb_trending"], "searches": 10 * bool(s["trending_now"]), "tiktok": round(5 * pt.get(i, 0), 1)}
            s["score"] = round(sum(s["parts"].values()), 1)
        for n, i in enumerate(sorted(sig, key=lambda i: (-sig[i]["score"], i)), 1):
            sig[i]["rank"] = n
    score(False)

    if a.serpapi == "weekly":
        week = os.path.join(ROOT, "var", "signals", f"week-{day.isocalendar()[0]}-W{day.isocalendar()[1]:02d}.json")
        cache = json.load(open(week)) if os.path.exists(week) else {}
        top = sorted(items, key=lambda t: -sig[t["id"]]["score"])[:TOP]
        for t in top:
            if t["id"] in cache: continue
            q = f'"{t["title"]}" {"series" if t["kind"] == "tv" else "movie"}'
            news = []
            for r in serp("google_news", q=q, gl="us", hl="en").get("news_results", []):
                for s in [r] + r.get("stories", []):
                    if s.get("link") and (s.get("source") or {}).get("name"):
                        news.append({"title": s["title"], "source": s["source"]["name"], "link": s["link"], "date": s.get("iso_date") or ""})
            news = sorted({n["link"]: n for n in news}.values(), key=lambda n: n["date"], reverse=True)[:5]
            try:   # TikTok takes only letters, numbers, spaces and hyphens; a TikTok fault leaves the signal empty
                tq = " ".join(re.sub(r"[^A-Za-z0-9 \-]+", " ", t["title"]).split())
                plays = sum(v.get("plays") or 0 for v in serp("tiktok_discover", q=tq).get("video_results", []))
            except RuntimeError as e:
                print(f"tiktok {t['title']}: {e}", file=sys.stderr); plays = None
            cache[t["id"]] = {"news": news, "tiktok": plays}
            tmp = week + ".tmp"; json.dump(cache, open(tmp, "w")); os.replace(tmp, week)   # after each title: credits spent stay spent once
        tmp = week + ".tmp"; json.dump(cache, open(tmp, "w")); os.replace(tmp, week)
        for i, c in cache.items():
            if i in sig: sig[i].update(news=c["news"], tiktok=c["tiktok"])
        score(True)
    elif a.serpapi == "daily":   # this week's news and TikTok, if the weekly run made them already
        week = os.path.join(ROOT, "var", "signals", f"week-{day.isocalendar()[0]}-W{day.isocalendar()[1]:02d}.json")
        if os.path.exists(week):
            for i, c in json.load(open(week)).items():
                if i in sig: sig[i].update(news=c["news"], tiktok=c["tiktok"])
            score(True)

    sig["_meta"] = {"generated": snap["generated"], "views_until": day.isoformat(), "serpapi": a.serpapi,
                    "with_article": sum(1 for s in sig.values() if s.get("article")), "titles": len(items)}
    tmp = a.out + ".tmp"; json.dump(sig, open(tmp, "w"), ensure_ascii=False); os.replace(tmp, a.out)
    m = sig["_meta"]
    print(f"signals: {m['with_article']}/{m['titles']} titles with a Wikipedia article, "
          f"{sum(1 for i, s in sig.items() if i != '_meta' and s['trending_now'])} trending now, "
          f"{sum(1 for i, s in sig.items() if i != '_meta' and s['tmdb_trending'])} TMDB trending, "
          f"{sum(1 for i, s in sig.items() if i != '_meta' and s['trakt'])} Trakt anticipated, "
          f"{sum(1 for i, s in sig.items() if i != '_meta' and s['trakt_watchers'])} Trakt trending", file=sys.stderr)


if __name__ == "__main__":
    main()
