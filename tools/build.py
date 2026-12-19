#!/usr/bin/env python3
"""Build the static site from the fetched calendar.

    python3 -I tools/build.py var/data/releases.json dist [--signals var/data/signals.json] [--origin https://<domain>]

Deterministic: the same snapshot, signals, code and site/ give the same dist/. "Today" is the snapshot's date, never
the clock, and nothing here asks a service.

dist/ = site/ (the hand-written files: style, script, pictures; site/_<name>.html is the body of /<name>) + the generated pages:
index.html (the calendar), tv/<slug>.html and movie/<slug>.html (one page per title), my.html (the
watch list, drawn in the browser), data/list.json (what my.html and the filters read), sitemap.xml, robots.txt.
Every page is full HTML, so a search engine sees every title without running a script.
"""
import argparse, datetime as dt, html, json, os, shutil, sys

NAME = "See It Coming"
TAGLINE = "Upcoming series and film release dates"
JUST_OUT_SHOWN = 5
PIY = "https://promptityourself.com/?utm_source=seeitcoming&utm_medium=referral&utm_campaign=project"
e = lambda s: html.escape(str(s if s is not None else ""), quote=True)


def fmt_day(d):
    return dt.date.fromisoformat(d).strftime("%a %-d %b")


def short_num(n):
    return f"{n / 1e6:.1f}M" if n >= 1e6 else f"{n / 1e3:.0f}k" if n >= 1e3 else str(n)


TODAY = [None]   # the snapshot's day, set in main()
SIG = {}   # the signals of every title (tools/signals.py); empty when the build runs without them


def trending(items):
    """The top 10 by our score: titles with a Wikipedia article or a Trending Now match, and a release in the window."""
    xs = [t for t in items if SIG.get(t["id"], {}).get("score") and (SIG[t["id"]].get("views7") or SIG[t["id"]].get("trending_now"))]
    xs.sort(key=lambda t: (-SIG[t["id"]]["score"], t["id"]))
    cards = []
    for t in xs[:10]:
        g = SIG[t["id"]]
        badge = '<b class="hot">Trending today</b>' if g.get("trending_now") else ""
        line = f'{short_num(g["views7"])} Wikipedia views this week' if g.get("views7") else ""
        img = f'<img src="{e(t["poster"])}" alt="" loading="lazy" width="120" height="180">' if t["poster"] else '<span class="noimg"></span>'
        cards.append(f'<li><a href="{e(t["path"])}">{img}{badge}<span class="t">{e(t["title"])}</span><span class="sub">{line}</span></a></li>')
    return f'<section class="trend"><h2>Trending now</h2><ul class="cards">{"".join(cards)}</ul></section>' if cards else ""


def fmt_long(d):
    return dt.date.fromisoformat(d).strftime("%A %-d %B %Y")


def page(title, desc, path, body, origin, og_image="", ld=None):
    canon = origin.rstrip("/") + path
    ld = "".join(f'<script type="application/ld+json">{json.dumps(x, separators=(",", ":")).replace("</", "<\\/")}</script>\n' for x in (ld or []))
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{e(canon)}">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:type" content="website">
<meta property="og:url" content="{e(canon)}">
{f'<meta property="og:image" content="{e(og_image)}">' if og_image else ''}
<meta name="theme-color" content="#2f3a4f">
{ld}
<link rel="icon" href="/img/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<header class="bar">
  <a class="brand" href="/"><img src="/img/icon.svg" alt="" width="28" height="28"><span>{NAME}</span></a>
  <nav><a href="/">Calendar</a><a href="/my" data-my>My list</a><a href="/about">About</a></nav>
</header>
<main>
{body}
</main>
<footer class="foot">
  <p class="ask">Missing something? <button type="button" class="reqbtn" data-request>Request a feature</button></p>
  <a class="made" href="{e(PIY + '&utm_content=footer')}" target="_blank" rel="noopener" data-piy-promo><img src="/img/piy-tile.svg" alt="" width="28" height="28"><span>Made by Prompt It Yourself</span></a>
  <p>Series data from <a href="https://www.tvmaze.com/" rel="noopener">TVmaze</a> (CC BY-SA). Film data and pictures from
    <a href="https://www.themoviedb.org/" rel="noopener">TMDB</a>. Where to watch from <a href="https://www.justwatch.com/" rel="noopener">JustWatch</a>.
    <a href="/about#sources">Sources</a> &middot; <a href="/about#privacy">Privacy</a> &middot; <a href="mailto:contact@promptityourself.com">contact@promptityourself.com</a></p>
  <p class="small">A free, open source project. Not affiliated with or endorsed by TVmaze, TMDB, JustWatch or any studio. Titles and pictures belong to their owners.</p>
</footer>
<script src="https://promptityourself.com/report.js" data-project="seeitcoming" defer></script>
<script src="/app.js" defer></script>
</body>
</html>
"""


def kind_word(t):
    return "Series" if t["kind"] == "tv" else "Film"


def where(t):
    if t["kind"] == "tv":
        return t["network"]
    p = t.get("providers") or {}
    return ", ".join(p.get("stream") or [])


def short_label(ev):
    """The badge on a poster: New, S3, Cinema, Digital."""
    return {"series": "New", "cinema": "Cinema", "digital": "Digital"}.get(ev["kind"]) or (f'S{ev["season"]}' if ev.get("season") else "Season")


def row(t, ev):
    """One title in the calendar. The same markup is a poster tile (grid view) or a row (list view): style.css decides."""
    sub = e(where(t)) or e(", ".join(t["genres"][:2]))
    poster = (f'<img src="{e(t["poster"])}" alt="" loading="lazy" width="154" height="231">' if t["poster"]
              else f'<span class="noimg">{e(t["title"])}</span>')
    return (f'<li class="row" data-kind="{t["kind"]}" data-id="{t["id"]}">'
            f'<a href="{e(t["path"])}"><span class="pic">{poster}<b class="badge tag-{e(ev["kind"])}">{e(short_label(ev))}</b>'
            f'<span class="cd" data-date="{ev["date"]}"></span></span>'
            f'<span class="txt"><span class="t">{e(t["title"])}</span>'
            f'<span class="sub"><b class="tag tag-{e(ev["kind"])}">{e(ev["label"])}</b> {sub}</span></span>'
            f'<span class="when"><time datetime="{ev["date"]}">{fmt_day(ev["date"])}</time><span class="cd" data-date="{ev["date"]}"></span></span></a>'
            f'<button type="button" class="star" data-watch="{t["id"]}" aria-label="Watch {e(t["title"])}" aria-pressed="false">&#9734;</button></li>')


def slug(s):
    return "".join(c if c.isalnum() else "-" for c in s.lower()).strip("-")


def buckets(events, today):
    """[(heading, [(title, event)])] in date order: Just out, Today, This week, Next week, then by month."""
    mon = today - dt.timedelta(today.weekday())
    def head(d):
        if d < today: return "Just out"
        if d == today: return "Today"
        if d < mon + dt.timedelta(7): return "This week"
        if d < mon + dt.timedelta(14): return "Next week"
        return d.strftime("%B %Y")
    out = []
    for t, ev in events:
        h = head(dt.date.fromisoformat(ev["date"]))
        if not out or out[-1][0] != h: out.append((h, []))
        out[-1][1].append((t, ev))
    return [b for b in out if b[0] != "Just out"] + [b for b in out if b[0] == "Just out"]   # what is coming first


PROMO = (f'<li class="promo" data-piy-made><a href="{e(PIY + "&utm_content=list")}" target="_blank" rel="noopener" data-piy-promo>'
         '<img src="/img/piy-tile.svg" alt="" width="40" height="40"><span>This site was prompted. Want to learn it for free?</span>'
         '<span class="go">Show me</span></a></li>')


def index(items, today, origin):
    evs = sorted(((t, ev) for t in items for ev in t["events"]), key=lambda x: (x[1]["date"], -x[0]["rank"]))
    parts, jump, n = [], [], 0
    for h, rows in buckets(evs, today):
        past = h == "Just out"
        if past:   # the last week: the best known first, and only the first few until "Show all"
            rows = sorted(rows, key=lambda x: -x[0]["rank"])
        lis = []
        for i, (t, ev) in enumerate(rows):
            r = row(t, ev)
            if past and i >= JUST_OUT_SHOWN: r = r.replace('<li class="row"', '<li class="row more"', 1)
            lis.append(r)
        btn = (f'<button type="button" class="showall" data-showall>Show all {len(rows)}</button>'
               if past and len(rows) > JUST_OUT_SHOWN else "")
        cls = ' class="past"' if past else ""
        parts.append(f'<section id="{slug(h)}"{cls}><h2>{e(h)} <small>{len(rows)}</small></h2><ul class="list">{"".join(lis)}</ul>{btn}</section>')
        jump.append(f'<a href="#{slug(h)}">{e(h)}</a>')
        n += len(rows)
        if n >= 3 and not any("data-piy-made" in x for x in parts):   # one card, between two groups: never inside a row of posters
            parts.append(f'<ul class="list promo-wrap">{PROMO}</ul>')
    body = f"""<div class="hero">
  <h1>{TAGLINE}</h1>
  <p>New series, new seasons, cinema and streaming dates in the US for the next four months. Elsewhere most dates are the same or close.
    Tap the star to keep a title on your list.</p>
</div>
<div class="tools">
  <div class="toolrow">
    <div class="seg" role="group" aria-label="Show">
      <button type="button" data-filter="all" aria-pressed="true">All</button>
      <button type="button" data-filter="tv" aria-pressed="false">Series</button>
      <button type="button" data-filter="movie" aria-pressed="false">Films</button>
      <button type="button" data-filter="mine" aria-pressed="false">&#9733; Mine</button>
    </div>
    <div class="seg" role="group" aria-label="View">
      <button type="button" data-view="grid" aria-pressed="true" aria-label="Posters" title="Posters">&#9638;</button>
      <button type="button" data-view="list" aria-pressed="false" aria-label="List" title="List">&#9776;</button>
    </div>
  </div>
  <nav class="jump" aria-label="Go to">{"".join(jump)}</nav>
</div>
{trending(items)}
<div class="cal grid">{''.join(parts)}</div>
<p class="empty" hidden>Nothing here yet. Tap the star on a title to add it to your list.</p>"""
    return page(f"Upcoming series and film release dates | {NAME}", "New series, season premieres and film releases for the next four months in "
                "one calendar: cinema, digital and streaming dates in the US. Free, no account, no ads.", "/", body, origin,
                ld=[{"@context": "https://schema.org", "@type": "WebSite", "name": NAME, "url": origin.rstrip("/") + "/"}])


def title_page(t, items, origin):
    evs = "".join(f'<li><b class="tag tag-{e(ev["kind"])}">{e(ev["label"])}</b> <time datetime="{ev["date"]}">{fmt_long(ev["date"])}</time>'
                  f' <span class="cd" data-date="{ev["date"]}"></span></li>' for ev in t["events"])
    facts = []
    if t["network"]: facts.append(("On", t["network"]))
    if t["genres"]: facts.append(("Genre", ", ".join(t["genres"])))
    if t.get("runtime"): facts.append(("Length", f'{t["runtime"]} min'))
    if t["rating"] and (t["votes"] or 0) >= 20: facts.append(("TMDB score", f'{t["rating"]:.1f} / 10 from {t["votes"]:,} votes'))
    elif t["rating"] and t["kind"] == "tv": facts.append(("TVmaze score", f'{t["rating"]:.1f} / 10'))
    prov = ""
    p = t.get("providers")
    if p and any(p.values()):
        lines = "".join(f"<dt>{k}</dt><dd>{e(', '.join(v))}</dd>" for k, v in (("Stream", p["stream"]), ("Rent", p["rent"]), ("Buy", p["buy"])) if v)
        prov = f'<section class="watchon"><h2>Where to watch in the US</h2><dl>{lines}</dl><p class="small">Source: <a href="https://www.justwatch.com/" rel="noopener">JustWatch</a>, through TMDB.</p></section>'
    links = [f'<a href="{e(t["source_url"])}" rel="noopener">{e(t["source"])} page</a>']
    if t["trailer"]: links.insert(0, f'<a href="https://www.youtube.com/watch?v={e(t["trailer"])}" rel="noopener">Watch the trailer on YouTube</a>')
    if t["imdb"]: links.append(f'<a href="https://www.imdb.com/title/{e(t["imdb"])}/" rel="noopener">IMDb page</a>')
    first = t["events"][0]["date"]
    near = sorted((x for x in items if x is not t and any(abs((dt.date.fromisoformat(ev["date"]) - dt.date.fromisoformat(first)).days) <= 7 for ev in x["events"])),
                  key=lambda x: -x["rank"])[:6]
    more = "".join(f'<li><a href="{e(x["path"])}">' + (f'<img src="{e(x["poster"])}" alt="" loading="lazy" width="120" height="180">' if x["poster"] else '<span class="noimg"></span>')
                   + f'<span class="t">{e(x["title"])}</span><span class="sub">{kind_word(x)}, {fmt_day(x["events"][0]["date"])}</span></a></li>' for x in near)
    poster = f'<img class="poster" src="{e(t["poster"])}" alt="Poster of {e(t["title"])}" width="342" height="513">' if t["poster"] else ""
    g = SIG.get(t["id"], {})
    hero = ""
    if t.get("backdrop"):
        logo = f'<img class="logo" src="{e(t["logo"])}" alt="" loading="lazy">' if t.get("logo") else ""
        hero = f'<div class="hero-img"><img src="{e(t["backdrop"])}" alt="" width="1280" height="720">{logo}</div>'
    if g.get("trending_now"): facts.insert(0, ("Now", "Trending today in US searches"))
    if g.get("views7") and g.get("article"):
        facts.append(("Interest", f'{g["views7"]:,} Wikipedia views in the last 7 days'))
        links.append(f'<a href="https://en.wikipedia.org/wiki/{e(g["article"])}" rel="noopener">Wikipedia</a>')
    dl = "".join(f"<dt>{e(k)}</dt><dd>{e(v)}</dd>" for k, v in facts)
    news = "".join(f'<li><a href="{e(n["link"])}" rel="noopener nofollow">{e(n["title"])}</a> <small>{e(n["source"])}'
                   f'{", " + fmt_day(n["date"][:10]) if n.get("date") else ""}</small></li>' for n in g.get("news", []))
    label = t["events"][0]["label"]
    body = f"""{hero}<article class="title" data-id="{t['id']}">
  {poster}
  <div class="info">
    <p class="kind">{kind_word(t)} &middot; release date</p>
    <h1>{e(t['title'])}</h1>
    <ul class="events">{evs}</ul>
    <p><button type="button" class="watchbtn" data-watch="{t['id']}" aria-pressed="false"><span class="s">&#9734;</span> <span class="l">Watch</span></button>
      <span class="count" data-count="{t['id']}"></span></p>
    <p class="summary">{e(t['summary']) or 'No summary yet.'}</p>
    <dl class="facts">{dl}</dl>
    <p class="links">{' &middot; '.join(links)}</p>
  </div>
</article>
{prov}
{f'<section class="news"><h2>In the news</h2><ul>{news}</ul></section>' if news else ''}
{f'<section class="near"><h2>Also coming that week</h2><ul class="cards">{more}</ul></section>' if more else ''}"""
    grp = buckets([(t, t["events"][0])], TODAY[0])[0][0]
    body = f'<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Calendar</a> &rsaquo; <a href="/#{slug(grp)}">{e(grp)}</a></nav>' + body
    when = fmt_long(first)
    desc = f"{t['title']} release date: {label.lower()} on {when}. {t['summary'][:140]}".strip()
    url = origin.rstrip("/") + t["path"]
    work = {"@context": "https://schema.org", "@type": "Movie" if t["kind"] == "movie" else "TVSeries", "name": t["title"], "url": url,
            "description": t["summary"] or desc, "genre": t["genres"]}
    if t["poster"]: work["image"] = t["poster"]
    if t["kind"] == "movie": work["datePublished"] = first
    elif t["events"][0]["kind"] == "series": work["startDate"] = first
    if t["imdb"]: work["sameAs"] = [f'https://www.imdb.com/title/{t["imdb"]}/']
    crumbs = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "Calendar", "item": origin.rstrip("/") + "/"},
        {"@type": "ListItem", "position": 2, "name": t["title"], "item": url}]}
    return page(f"{t['title']} release date: {label}, {when} | {NAME}", desc, t["path"], body, origin, t["poster"], ld=[work, crumbs])


def my(origin):
    body = """<div class="hero"><h1>My list</h1><p>The titles you starred, kept in this browser only. No account needed.</p></div>
<ul class="list" id="mine"></ul>
<p class="empty" hidden>Your list is empty. Tap the star on a title in the <a href="/">calendar</a> to add it.</p>
<section class="keep">
  <h2>Keep your list</h2>
  <p>Your list lives only in this browser. Save it as a file to keep it safe or to move it to another device.</p>
  <p class="btns"><button type="button" data-export>Save my list</button>
    <label class="filebtn">Load a list<input type="file" accept="application/json,.json" data-import hidden></label></p>
  <p class="msg" role="status" data-msg></p>
  <p>Want your list on every device, alerts or something else? <button type="button" class="reqbtn" data-request>Request a feature</button></p>
</section>"""
    return page(f"My list | {NAME}", "Your starred series and films, kept in your browser.", "/my", body, origin)


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f: f.write(text)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data"); ap.add_argument("out")
    ap.add_argument("--origin", default=os.environ.get("SIC_ORIGIN", "http://localhost"))
    ap.add_argument("--signals", help="tools/signals.py output; without it there is no Trending row")
    a = ap.parse_args()
    d = json.load(open(a.data))
    items, today = d["items"], dt.date.fromisoformat(d["generated"][:10])   # the snapshot's day, never the clock
    TODAY[0] = today
    if a.signals:
        SIG.update(json.load(open(a.signals)))
    # Empty dist/, never delete it: the dev server (wrangler dev) watches the folder and serves 404s for a new one.
    os.makedirs(a.out, exist_ok=True)
    for n in os.listdir(a.out):
        x = os.path.join(a.out, n)
        shutil.rmtree(x) if os.path.isdir(x) and not os.path.islink(x) else os.remove(x)
    src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site")
    shutil.copytree(src, a.out, ignore=shutil.ignore_patterns("_*"), dirs_exist_ok=True)   # _<name>.html: a body for a page below
    body = lambda n: open(os.path.join(src, n)).read()
    write(f"{a.out}/about.html", page(f"About | {NAME}", "How See It Coming is made, its sources and what it keeps.", "/about", body("_about.html"), a.origin))
    write(f"{a.out}/404.html", page(f"Not found | {NAME}", "This page is not on the calendar.", "/404", body("_404.html"), a.origin))
    write(f"{a.out}/index.html", index(items, today, a.origin))
    write(f"{a.out}/my.html", my(a.origin))
    for t in items:
        write(f"{a.out}{t['path']}.html", title_page(t, items, a.origin))
    lite = [{k: t[k] for k in ("id", "kind", "title", "path", "poster", "genres", "network", "rank")}
            | {"where": where(t), "events": t["events"]} for t in items]
    write(f"{a.out}/data/list.json", json.dumps({"generated": d["generated"], "items": lite}, separators=(",", ":")))
    urls = ["/", "/about"] + [t["path"] for t in items]
    write(f"{a.out}/sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + "".join(f"<url><loc>{e(a.origin.rstrip('/') + u)}</loc><lastmod>{today}</lastmod></url>\n" for u in urls) + "</urlset>\n")
    write(f"{a.out}/robots.txt", f"User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: {a.origin.rstrip('/')}/sitemap.xml\n")
    print(f"built {a.out}: {len(items)} title pages, data from {d['generated']}", file=sys.stderr)


if __name__ == "__main__":
    main()
