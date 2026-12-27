#!/usr/bin/env python3
"""Build the static site from the fetched calendar.

    python3 -I tools/build.py var/data/releases.json dist [--signals var/data/signals.json] [--origin https://<domain>]

Deterministic: the same snapshot, signals, code and site/ give the same dist/. "Today" is the snapshot's date, never
the clock, and nothing here asks a service.

dist/ = site/ (the hand-written files: style, script, pictures; site/_<name>.html is the body of /<name>) + the generated pages:
index.html (Home), browse.html (Browse), radar.html (Calendar), tv/<slug>.html and movie/<slug>.html (one page per title), my.html
(the watch list, drawn in the browser), account.html, data/list.json (what my.html and the filters read), data/home.json (Home's rows in full, for a visitor's genres), sitemap.xml, robots.txt.
Every page is full HTML, so a search engine sees every title without running a script.
"""
import argparse, datetime as dt, hashlib, html, json, os, re, shutil, sys

NAME = "Track It Yourself"
TAGLINE = "Upcoming series and film release dates"
JUST_OUT_SHOWN = 5
PIY = "https://promptityourself.com/?utm_source=trackityourself&utm_medium=referral&utm_campaign=project"
PIY_FOOT = "https://promptityourself.com/?utm_source=trackityourself&utm_medium=referral&utm_campaign=project&utm_content=footer"   # brand.json words.link: utm_source one word
e = lambda s: html.escape(str(s if s is not None else ""), quote=True)


def fmt_day(d):
    return dt.date.fromisoformat(d).strftime("%a %b %-d")


TODAY = [None]   # the snapshot's day, set in main()
SIG = {}   # the signals of every title (tools/signals.py); empty when the build runs without them
LIB = {"titles": [], "episodes": {}}   # tools/library.py: the titles of the game, the episodes of every series
CARDS = {}   # {page: the address of its share card, "*": the site's own}: tools/media.mjs sync
GOOGLE = set()   # the pages Google may show (tools/google_pages.py); every other page is noindex
TWINS = set()   # titles that a film and a series share ("Steps"): their pages name the kind, so no two pages are the same


PARTS = (("views", "Wikipedia views this week", 50), ("growth", "Growth on the week before", 10),
         ("trakt", "On Trakt lists or watched now", 15), ("tmdb", "On TMDB trending", 10),
         ("searches", "Trending today in US searches", 10), ("tiktok", "Talk on TikTok", 5))


def interest(t):
    """The title's interest: our score, its rank, a line of 14 days of Wikipedia views (SVG, drawn here: no script),
    and the points of each input. Only our own numbers and Wikimedia's (CC0); never a SerpApi number."""
    g = SIG.get(t["id"])
    if not g or "score" not in g: return ""
    n = SIG.get("_meta", {}).get("titles") or len(SIG) - 1
    out = [f'<div class="score"><span class="num"><b>{g["score"]:.0f}</b>/100</span><p>Trend rating<br><small>#{g["rank"]} of {n} titles this week</small></p></div>']
    v, until = g.get("views"), SIG.get("_meta", {}).get("views_until")
    if v and until and len(v) == 14 and max(x or 0 for x in v):
        # One line of the 14 days and one sentence (mate's pick, 2026-12-20: "the graphs should be simplified").
        # A day Wikimedia has not published yet is no point on the line, never a 0.
        W, H, top_v = 360, 64, max(x or 0 for x in v)
        pts = [(k * W / 13, H - 4 - (H - 12) * x / top_v) for k, x in enumerate(v) if x is not None]
        line = "".join(f'{"L" if k else "M"}{x:.1f} {y:.1f}' for k, (x, y) in enumerate(pts))
        (lx, ly) = pts[-1]
        growth = g["growth"]
        trend = (f"{growth:.1f} times the week before" if growth >= 1.15 else f"down {100 - growth * 100:.0f}% on the week before" if growth <= .87
                 else "about the same as the week before")
        out.append(f'<figure class="chart"><svg viewBox="0 0 {W} {H}" role="img" aria-label="Wikipedia views a day, the last 14 days">'
                   f'<path class="area" d="{line}L{lx:.1f} {H}L0 {H}Z"/><path class="line" d="{line}"/><circle cx="{lx:.1f}" cy="{ly:.1f}" r="4.5"/></svg>'
                   f'<figcaption><b>{g["views7"]:,}</b> Wikipedia views in the last {g.get("days7") or 7} days, {trend}.</figcaption></figure>')
    else:
        out.append('<p class="small">No Wikipedia article yet, so no graph. The score uses the other signals.</p>')
    p = g.get("parts") or {}
    rows = "".join(f'<li><span>{e(name)}</span><span class="m"><i style="width:{100 * p.get(k, 0) / mx:.0f}%"></i></span><b>{p.get(k, 0):.0f}<small>/{mx}</small></b></li>'
                   for k, name, mx in PARTS)
    out.append(f'<details class="parts"><summary>How the score is made</summary><ul>{rows}</ul>'
               '<p class="small">Our own score, made every night. Sources: Wikipedia page views (Wikimedia), Trakt, TMDB trending, '
               'US search trends and TikTok. <a href="/about#interest">More</a></p></details>')
    return f'<section class="interest" id="interest"><h2>Trend</h2>{"".join(out)}</section>'


def fit(text, n):
    """Cut text at a word to n characters at most, with an ellipsis when cut."""
    text = " ".join(text.split())
    if len(text) <= n: return text
    return text[:n - 1].rsplit(" ", 1)[0].rstrip(",.;:") + "\u2026"


def seo_title(*forms, n=60):
    """The page's <title>: the first form that fits in what a search result shows (60 characters), the site name added
    when it still fits; the last form cut at a word when none fits."""
    for f in forms:   # a form's facts count more than the site name: the date before the name
        for x in (f"{f} | {NAME}", f):
            if len(x) <= n: return x
    return fit(forms[-1], n)


def fmt_long(d):
    return dt.date.fromisoformat(d).strftime("%A, %B %-d, %Y")


# The iPhone start screens of the installed app (tools/brand.mjs SPLASH): CSS width, height, scale.
SPLASH = ((430, 932, 3), (393, 852, 3), (428, 926, 3), (390, 844, 3), (375, 812, 3), (414, 896, 2), (375, 667, 2))
STARTUP = "".join(f'<link rel="apple-touch-startup-image" href="/img/splash/{w * s}x{h * s}.jpg" media="(device-width: {w}px) and '
                  f'(device-height: {h}px) and (-webkit-device-pixel-ratio: {s}) and (orientation: portrait)">\n' for w, h, s in SPLASH)


ALT = {}   # path -> [(hreflang, path)]: the same page for another country (set_alternates)
LANG = {"US": "en-US", "GB": "en-GB", "CA": "en-CA", "AU": "en-AU", "IE": "en-IE"}


def set_alternates(hubs):
    """hreflang: Browse and a streaming service's page have a version per country (/browse and /uk, /streaming/netflix and
    /uk/streaming/netflix). Each version names all of them and itself; the US one is the default. Only pages that are built
    and that Google may show."""
    have = ({h["path"] for h in hubs} | {"/browse"}) & GOOGLE
    slugs = {sl for sls in C_SERVICES.values() for sl in sls}
    groups = [{"US": "/browse"} | {cc: f"/{p}" for p, cc, _, _ in COUNTRIES}]
    groups += [{"US": f"/streaming/{sl}"} | {cc: f"/{p}/streaming/{sl}" for p, cc, _, _ in COUNTRIES} for sl in sorted(slugs)]
    for g in groups:
        g = {cc: p for cc, p in g.items() if p in have}
        if len(g) < 2: continue
        links = [(LANG[cc], p) for cc, p in g.items()] + ([("x-default", g["US"])] if "US" in g else [])
        for p in g.values(): ALT[p] = links


# Labels of the app design (version 1): words checked by the PIY writer.
UI = {"home": "Home", "cal": "Calendar", "browse": "Browse", "my": "My list",
      "key": "Trend shows how much interest a title has now, from 0 to 100. It is not a review score.",
      "rank": "Trend, number {n} of {total}", "tmdb": "TMDB score, {n} votes", "tvmaze": "TVmaze score", "noscore": "None yet",
      "add": "Add", "more": "More", "ics": "Add the date to my calendar", "share": "Share this page", "trailer": "Trailer",
      "nomonth": "No titles in {month}", "noday": "Nothing comes out today.", "week": "Week", "month": "Month",
      "signin": "Sign in to load your list"}
# The Settings page (/account): words checked by the PIY writer (#199).
SET = {"title": "Settings", "desc": "Your account, your genres, how each page opens, and a copy of your list.", "g_acct": "Account", "g_gen": "Genres",
       "all": "All genres", "none": "None", "g_view": "How pages open", "view_hint": "This browser remembers what you used last. You can also set it here.",
       "posters": "Posters", "rows": "Rows", "country": "Your country", "country_hint": "Where to watch opens with this country.", "auto": "Automatic",
       "g_list": "Your list", "r_cal": "In your calendar app", "r_file": "As a file", "r_link": "On another device", "g_priv": "Privacy",
       "r_cookie": "Cookie choice", "change": "Change", "r_what": "What we keep"}
_I = lambda d: f'<svg viewBox="0 0 24 24" aria-hidden="true">{d}</svg>'
ICON = {"home": _I('<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>'), "cal": _I('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>'),
        "browse": _I('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
        "star": _I('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/>'),
        "eye": _I('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
        "check": _I('<circle cx="12" cy="12" r="9"/><path d="M8 12.500l2.8 2.800L16 9.5"/>'), "x": _I('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>'),
        "heart": _I('<path d="M12 20S3.5 15 3.5 9.200A4.7 4.7 0 0 1 12 6.500a4.7 4.7 0 0 1 8.5 2.700C20.5 15 12 20 12 20z"/>'),
        "more": _I('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>'),
        "back": _I('<path d="M15 5l-7 7 7 7"/>'), "share": _I('<path d="M12 15V3M8 7l4-4 4 4M6 11H5v9h14v-9h-1"/>'),
        "gear": _I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
        "rows": _I('<path d="M4 6h16M4 12h16M4 18h16"/>'), "play": _I('<path d="M8 5l11 7-11 7z"/>')}


def page(title, desc, path, body, origin, og_image="", ld=None, index=True, name="", back=None, cls="", tall=False):
    """name: the page's name in the bar of a phone; back: the page above it (a phone's back arrow); cls: the body's class."""
    tab = lambda url, ico, label, extra="": f'<a href="{url}" data-nav="{url}">{ICON[ico]}<span{extra}>{label}</span></a>'
    canon = origin.rstrip("/") + path
    index = index and path in GOOGLE
    alt = "".join(f'<link rel="alternate" hreflang="{h}" href="{e(origin.rstrip("/") + p)}">\n' for h, p in ALT.get(path, []) if index)
    # Our own card of the page (tools/media.mjs). None made: the page's plain picture, else the site's card.
    if path in CARDS: og_image, tall = CARDS[path], False
    og_image = og_image or CARDS.get("*") or origin.rstrip("/") + "/img/og.jpg?v=3"
    size = '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">\n' if og_image in CARDS.values() else ""
    ld = "".join(f'<script type="application/ld+json">{json.dumps(x, separators=(",", ":")).replace("</", "<\\/")}</script>\n' for x in (ld or []))
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(desc)}">
{'' if index else '<meta name="robots" content="noindex">'}
<link rel="canonical" href="{e(canon)}">
{alt}<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:type" content="website">
<meta property="og:url" content="{e(canon)}">
<meta property="og:image" content="{e(og_image)}">
{size}<meta name="twitter:card" content="{"summary" if tall else "summary_large_image"}">
<meta name="theme-color" content="#0b0b0c">
<meta name="google-site-verification" content="S4rhztnXjRVZHqqsqb4aLuKfijOmZF_mHcfB30zl30U">
<meta name="msvalidate.01" content="035204A22CECAF320CD0049CCE7EBAA3">
{ld}
<link rel="preconnect" href="https://image.tmdb.org"><link rel="preconnect" href="https://static.tvmaze.com">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/img/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Track It">
{STARTUP}
<link rel="preload" href="/fonts/archivo-latin.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
{GENRE_JS}
</head>
<body{f' class="{cls}"' if cls else ""}>
<header class="bar{" has-back" if back else ""}">
  {f'<a class="back" href="{e(back)}" data-back aria-label="Back">{ICON["back"]}</a>' if back else ""}<a class="brand" href="/"><img src="/img/icon.svg" alt="" width="28" height="28"><span>{NAME}</span></a>
  <p class="pgname" aria-hidden="true">{e(name)}</p>
  <nav>{tab("/", "home", UI["home"])}{tab("/radar", "cal", UI["cal"])}{tab("/browse", "browse", UI["browse"])}{tab("/my", "star", UI["my"], " data-my")}</nav>
  <a class="find gear" href="/account" aria-label="{SET["title"]}" title="{SET["title"]}"{' aria-current="page"' if path == "/account" else ""}>{ICON["gear"]}</a><button type="button" class="find" data-find aria-label="Search" title="Search">{SEARCH_ICON}</button>
</header>
<main>
{body}
</main>
<dialog class="finder" aria-label="Search">
  <form class="search" role="search" action="/" method="get">{SEARCH_ICON}<input type="search" name="q" placeholder="Search a series or film" aria-label="Search a series or film" autocomplete="off" enterkeyhint="go" role="combobox" aria-expanded="false" aria-controls="hits" aria-autocomplete="list"><button type="button" class="x" data-close aria-label="Close">&times;</button></form>
  <ul class="hits" id="hits" role="listbox"></ul>
  <p class="hint" data-hint>Type a title. A typo is fine.</p>
</dialog>
<dialog class="appdlg" aria-labelledby="apph"><h2 id="apph">{e(APP["h2"])}</h2><p>{e(APP["p"])}</p>
  <p data-os="ios">{e(APP["ios"])}</p><p data-os="android">{e(APP["android"])}</p><p data-os="desktop">{e(APP["desktop"])}</p>
  <p class="btns"><button type="button" data-appclose>{e(APP["close"])}</button></p></dialog>
<footer class="foot">
  <p class="ask">Missing something? <button type="button" class="reqbtn" data-request>Request a feature</button></p>
  <p class="getapp" data-install hidden><button type="button" class="reqbtn">{e(APP["btn"])}</button></p>
  <a class="made" href="{e(PIY_FOOT)}" target="_blank" rel="noopener" data-piy-promo><img src="/img/piy-tile.svg" alt="" width="28" height="28"><span>Made by Prompt It Yourself</span></a>
  <p>Series data from <a href="https://www.tvmaze.com/" rel="noopener">TVmaze</a> (CC BY-SA). Film data and pictures from
    <a href="https://www.themoviedb.org/" rel="noopener">TMDB</a>. Where to watch from <a href="https://www.justwatch.com/" rel="noopener">JustWatch</a>.
    <a href="/about">About</a> &middot; <a href="/about#sources">Sources</a> &middot; <a href="/about#privacy">Privacy</a> &middot; <a href="/newsletter">Newsletter</a> &middot; <a href="mailto:contact@promptityourself.com">contact@promptityourself.com</a>
    <button type="button" class="linkbtn" data-consent hidden>Cookie choice</button></p>
  <p class="small">A free, open source project. Not affiliated with or endorsed by TVmaze, TMDB, JustWatch or any studio. Titles and pictures belong to their owners.</p>
</footer>
{trackwords()}
<script src="https://promptityourself.com/report.js" data-project="trackityourself" defer></script>
<script src="/consent.js" defer></script>
<script src="/app.js" defer></script>
</body>
</html>
"""


def norm_title(s):
    return " ".join("".join(c if c.isalnum() else " " for c in s.lower()).split())


def kind_word(t):
    return "Series" if t["kind"] == "tv" else "Film"


def where(t):
    if t["kind"] == "tv":
        return t["network"]
    p = t.get("providers") or {}
    return ", ".join(p.get("stream") or [])


def key_event(t):
    """The date a search is about: the next one to come, else the last one (a film out in cinemas: its digital date)."""
    up = [ev for ev in t["events"] if ev["date"] >= TODAY[0].isoformat()]
    return min(up, key=lambda ev: ev["date"]) if up else max(t["events"], key=lambda ev: ev["date"])


def search_name(t, ev):
    """The title as people search for it: "Show Season 2", "Film (2026)"; a series and a film with one name: "(series)"."""
    if t["kind"] == "movie":
        return f'{t["title"]} ({min(x["date"] for x in t["events"])[:4]})'
    name = f'{t["title"]} (series)' if norm_title(t["title"]) in TWINS else t["title"]
    return f'{name} Season {ev["season"]}' if ev["kind"] == "season" and ev.get("season") else name


def thin(t):
    """A title with no Wikipedia article and no trend: little to read, few searches. It is never picked for Google (tools/google_pages.py)."""
    g = SIG.get(t["id"], {})
    return not g.get("article") and not g.get("score")


def score(t):
    """The trend rating, 0-100 (tools/signals.py), or None."""
    v = SIG.get(t["id"], {}).get("score")
    return None if v is None else round(v)


def svcs(t):
    return " ".join(sl for sl, _, names in SERVICES if on_service(t, names))


def pic(t):
    """The picture of a card: the poster, else the wide picture (a 2:3 cut of its middle; TMDB's at 780 wide, not 1280),
    else "": a card with the name."""
    return t["poster"] or (t.get("backdrop") or "").replace("/t/p/w1280/", "/t/p/w780/")


def wide(t, sizes):
    """The wide picture at the size the screen needs: TMDB has it at 780 and 1280 wide; TVmaze at one size. A phone always
    takes 780 (sizes says 260px: 3x is 780): under the dark fade and the title it looks the same, and it is half the bytes."""
    b = t["backdrop"]
    if "/t/p/w1280/" not in b: return f'src="{e(b)}"'
    return (f'src="{e(b)}" srcset="{e(b.replace("/t/p/w1280/", "/t/p/w780/"))} 780w, {e(b)} 1280w" sizes="{sizes}"')


def row(t, ev):
    """One title in the calendar. The same markup is a poster tile (grid view) or a row (list view): style.css decides.
    data-*: what the filters and the sort of the search view read (site/app.js)."""
    sub = e(where(t)) or e(", ".join(t["genres"][:2]))
    sc = score(t)
    # fetchpriority low: on a slow phone the posters share the line with the page's big picture (its LCP), which goes first
    poster = (f'<img src="{e(pic(t))}" alt="" loading="lazy" fetchpriority="low" width="154" height="231">' if pic(t)
              else f'<span class="noimg" data-k="{"Series" if t["kind"] == "tv" else "Film"}">{e(t["title"])}</span>')
    tr = f'<b class="tr" title="Trend rating {sc} of 100"><i>Trend</i> {sc}</b>' if sc else ""   # 0: no signal yet, no chip
    return (f'<li class="row" data-kind="{t["kind"]}" data-ev="{e(ev["kind"])}" data-svc="{svcs(t)}" data-gen="{" ".join(slug(g) for g in genres_of(t))}" data-score="{sc if sc is not None else -1}" data-id="{t["id"]}">'
            f'<a href="{e(t["path"])}"><span class="pic">{poster}<span class="dt" data-date="{ev["date"]}">{dt.date.fromisoformat(ev["date"]):%b %-d}</span></span>'
            f'<span class="txt"><span class="t">{e(t["title"])}</span>'
            f'<span class="sub">{tr}<b class="tag tag-{e(ev["kind"])}">{e(ev["label"])}</b> <span class="w">{sub}</span></span></span>'
            f'<span class="when"><time datetime="{ev["date"]}">{fmt_day(ev["date"])}</time><span class="cd" data-date="{ev["date"]}"></span></span></a>'
            f'<button type="button" class="star" data-watch="{t["id"]}" aria-label="Add {e(t["title"])} to my list" aria-pressed="false">&#9734;</button></li>')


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


def groups(evs, today, promo=True):
    """The calendar: (sections, jump links). evs: [(title, event)] in date order. One PIY card at most, between groups."""
    parts, jump, n = [], [], 0   # n: titles so far; the PIY card goes after the group that passes 3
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
        if promo and n >= 3 and not any("data-piy-made" in x for x in parts):   # one card, between two groups: never inside a row of posters
            parts.append(f'<ul class="list promo-wrap">{PROMO}</ul>')
    return parts, jump


VIEW = """<div class="seg" role="group" aria-label="View">
      <button type="button" data-view="grid" aria-pressed="true" aria-label="Posters" title="Posters">&#9638;</button>
      <button type="button" data-view="list" aria-pressed="false" aria-label="List" title="List">&#9776;</button>
    </div>"""


FILTER_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>'


def tools(lead, panel, quick=""):
    """lead (a topic page's name), then the one sticky row: the Filter button and the most used filters, always in view
    (quick: the same chips as the panel's, one state), before them the filters that are on (a chip each, tap to remove). Always
    one row (mate, 2026-12-23): it scrolls sideways. The rest is behind the Filter button."""
    return f"""{lead}<div class="tools">
  <div class="toolrow"><button type="button" class="filterbtn" aria-expanded="false" aria-controls="panel">{FILTER_ICON}Filter<b data-active></b></button><div class="quick" role="group" aria-label="Quick filters"><span class="chips" data-chips hidden></span>{quick}</div></div>
  <div class="panel" id="panel" hidden>{panel}</div>
</div>"""


SEARCH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>'
RAIL_MAX = 14   # posters in one row of the overview; "All" opens the rest
RECENT = 7      # days: what came out in the last week stays on Browse, Home and the topic pages ("Just out")


RAILS = {}   # path of "All" -> every poster of that row: data/home.json, for a visitor who chose genres


def rail(name, evs, more):
    """One row of the overview: posters that scroll sideways, and a link to all of them. One poster per title."""
    seen, lis = set(), []
    for t, ev in evs:
        if t["id"] in seen: continue
        seen.add(t["id"]); lis.append(row(t, ev))
    if not lis: return ""
    RAILS[more] = lis
    return (f'<section class="rail grid" data-rail="{e(more)}"><h2>{e(name)} <a href="{e(more)}">All {len(lis)} &rsaquo;</a></h2>'
            f'<ul class="list">{"".join(lis[:RAIL_MAX])}</ul></section>')


def optin():
    """The note that an account exists and is optional (app.js data-optin: only signed out, with a list or genres to keep)."""
    return (f'<div class="optin" data-optin hidden><p>{OPT["note"]}</p><p class="btns"><a href="/account">{OPT["yes"]}</a>'
            f'<button type="button" data-optno>{OPT["no"]}</button></p></div>')


def overview(items, today, origin, hubs):
    """/, Home (the opening page): tonight's number 1 trend, then one row of posters per topic."""
    up = [(t, ev) for t in items for ev in t["events"] if ev["date"] >= today.isoformat()]
    up.sort(key=lambda x: (x[1]["date"], -x[0]["rank"]))
    best = {}
    for t, ev in up: best.setdefault(t["id"], (t, ev))   # a title's next date, or its last one if it is out
    for t in items: best.setdefault(t["id"], (t, max(t["events"], key=lambda ev: ev["date"])))
    hot = sorted(best.values(), key=lambda x: (-(score(x[0]) or -1), x[1]["date"], x[0]["id"]))
    by = {h["path"]: h for h in hubs}
    rails = [rail("Trending now", hot, "/browse")]
    for path in ("/this-week", "/next-week", "/movies/in-theaters", "/movies/streaming", "/series/new", "/series/returning"):
        h = by.get(path)
        if not h: continue
        evs = [x for x in h["evs"] if x[1]["date"] >= today.isoformat()] or h["evs"]
        rails.append(rail(h["short"], evs, path))
        if len(rails) == 2: rails.append(f'<ul class="list promo-wrap">{PROMO}</ul>')
    past = sorted(((t, ev) for t in items for ev in t["events"] if ev["date"] < today.isoformat()), key=lambda x: -x[0]["rank"])
    rails.append(rail("Just out", past, "/radar"))
    body = f"""<h1 class="sr">New series and films this week</h1>
<section class="tops" data-tops aria-roledescription="carousel" aria-label="{GW["region"]}"><div class="slides" tabindex="0">{"".join(slides(items)[:TOPS])}</div>
<p class="topnav" hidden><button type="button" data-pause data-play="{GW["play"]}" aria-label="{GW["pause"]}"></button><span data-dots></span></p></section>
<p class="yours"><button type="button" class="filterbtn" data-opengenres>{GW["btn"]} <b data-gn></b></button> <a class="filterbtn" href="/game">{ICON["check"]}{e(GAME["h1"])}</a></p>
<p class="nohit" data-nogenre hidden>{GW["none"]}</p>
{genre_box(items)}
{optin()}
<p class="trendkey"><b>Trend</b>{e(UI["key"].removeprefix("Trend"))}</p>
<div class="overview">{''.join(rails)}</div>
{browse(hubs)}"""
    return page(f"New TV shows and movies this week | {NAME}", "Trending titles, this week, next week, in theaters, new on "
                "streaming, new series and new seasons: one row of posters each. US dates, free, no ads.", "/", body, origin,
                ld=[{"@context": "https://schema.org", "@type": "WebSite", "name": NAME, "url": origin.rstrip("/") + "/",
                     "potentialAction": {"@type": "SearchAction", "target": origin.rstrip("/") + "/?q={search_term_string}",
                                         "query-input": "required name=search_term_string"}}], name=UI["home"])


def seg(name, key, opts, on):
    """One choice of several (the order): data-f is the setting, data-v its value."""
    bs = "".join(f'<button type="button" data-f="{key}" data-v="{v}" aria-pressed="{str(v == on).lower()}">{label}</button>' for v, label in opts)
    return f'<div class="seg" role="group" aria-label="{name}">{bs}</div>'


def chips(key, opts):
    """Filter chips: each one on or off, several at once (data-m: a multi-select filter)."""
    return "".join(f'<button type="button" class="chip" data-m="{key}" data-v="{v}" aria-pressed="false">{label}</button>' for v, label in opts)


QUICK = (chips("kind", (("tv", "Series"), ("movie", "Films"))) + chips("rel", (("cinema", "In theaters"), ("digital", "Digital")))
         + '<button type="button" class="chip mine" data-m="mine" data-v="1" aria-pressed="false">&#9733; Mine</button>')


SORTS = {"top": ("top", "Top"), "trend": ("trend", "Trend"), "date": ("date", "Date")}


def filters(items, jump, sorts, view=VIEW):
    """The panel behind the Filter button, on Browse, the Calendar and the topic pages: the order and the view on one line, then the
    filters as chips, several at once (Series + Films, Netflix + Hulu); service and genre open on a tap.
    The values live in the address (site/app.js). sorts: the orders this page offers, its default first."""
    have = {sl for t in items for sl in svcs(t).split()}
    gs = sorted({g for t in items for g in genres_of(t)})
    group = lambda name, body, n="": f'<div class="fgroup"><p class="lab">{name}</p><div class="chips-in">{body}</div></div>'
    fold = lambda key, name, body: (f'<details class="fgroup fold" data-fold="{key}"><summary class="lab">{name} <b data-count="{key}"></b></summary>'
                                    f'<div class="chips-in">{body}</div></details>')
    return (f'<div class="frow"><p class="lab">Order</p>{seg("Order", "sort", [SORTS[k] for k in sorts], sorts[0])}{view}</div>' +
            group("Show", chips("kind", (("tv", "Series"), ("movie", "Films"))) + '<button type="button" class="chip mine" data-m="mine" data-v="1" aria-pressed="false">&#9733; Mine</button>') +
            group("Release", chips("rel", (("cinema", "In theaters"), ("digital", "Digital"), ("series", "New series"), ("season", "New season")))) +
            fold("svc", "Service", chips("svc", [(sl, e(name)) for sl, name, _ in SERVICES if sl in have])) +
            fold("gen", "Genre", chips("gen", [(slug(g), e(g)) for g in gs])) +
            (f'<details class="fgroup fold jumpbox"><summary class="lab">Go to</summary><nav class="jump" aria-label="Go to">{"".join(jump)}</nav></details>' if jump else "") +
            f'<p class="small keepnote">{e(SAVED["panel_note"])}</p>'
            '<p class="panelfoot"><button type="button" class="reset" data-reset>Clear all</button><button type="button" class="done" data-done>Show <span data-n></span></button></p>')


# The choices this browser keeps (app.js: sic-filters, sic-country): words from the PIY writer (#83).
SAVED = {"panel_note": "This browser keeps your filters for next time. Clear all removes them.",
         "where_note": "This browser keeps the country you open last, so it opens first next time."}

EMPTY = """<p class="empty" hidden>Your list is empty. Tap the star on a title to add it.</p>
<p class="nohit" hidden>No title matches these filters. <button type="button" class="reqbtn" data-reset>Clear the filters</button></p>"""


TOPS = 10   # the changing picture on Home (mate, 2026-12-22)
# The visitor's genres on Home: words checked by the PIY writer (#195).
# Checked by the PIY writer (#206), with the account's words that changed that day.
OPT = {"note": "Want your list and your genres on your other devices too? Sign in with your email address. You do not have to: the site works without an account.",
       "yes": "Sign in", "no": "No thanks"}
GW = {"btn": "Your genres", "like": "Show on Home", "like_hint": "Choose one or more, and Home shows only these. Choose none, and it shows everything.",
      "ban": "Never show", "ban_hint": "Hidden on Home, in the Calendar, in Browse and in the search. Your own list keeps its titles.",
      "keep": "Your genres are saved in this browser only.", "keep_in": "Your genres are saved in your account.", "clear": "Clear all", "done": "Done",
      "none": "No titles in your genres right now.", "pause": "Pause", "play": "Play", "region": "The 10 titles with the best trend rating"}


def slides(items):
    """Home's changing picture: the real still (TMDB or TVmaze backdrop) of each title of the last week or still to come, the
    best trend rating first, with its place among all of them. No picture of ours (mate, 2026-12-20: A on the pages)."""
    best = sorted((t for t in items if score(t) is not None), key=lambda t: (-score(t), t["id"]))
    out = []
    for n, t in enumerate(best, 1):
        if not t.get("backdrop"): continue
        ev, first = key_event(t), not out
        out.append(f'<a class="tophero" href="{e(t["path"])}" data-gen="{" ".join(slug(g) for g in genres_of(t))}"><img {wide(t, "(max-width: 700px) 260px, (max-width: 1080px) 100vw, 1048px")} alt="" width="1280" height="720" {"" if first else 'loading="lazy" '}fetchpriority="{"high" if first else "low"}">'
            f'<span class="txt"><small>#{n} trending tonight</small><strong>{e(t["title"])}</strong>'
            f'<span class="hw"><b class="tag tag-{e(ev["kind"])}">{e(ev["label"])}</b> <time datetime="{ev["date"]}">{fmt_day(ev["date"])}</time>'
            f' <span class="cd" data-date="{ev["date"]}"></span></span></span></a>')
    return out


def genre_box(items):
    """The panel "Your genres" (app.js: sic-genres), on Home and in the Settings: the genres Home shows, and the ones shown nowhere."""
    gs = sorted({g for t in items for g in genres_of(t)} - {"TV Movie"})
    group = lambda key: (f'<h3 data-gh="{key}">{GW[key]}</h3><p class="small">{GW[key + "_hint"]}</p><div class="chips-in" role="group" aria-label="{GW[key]}">'
                         + "".join(f'<button type="button" class="chip" data-g="{key}" data-v="{slug(g)}" aria-pressed="false">{e(g)}</button>' for g in gs) + "</div>")
    return (f'<div class="morebox genrebox" data-genres hidden><h2>{GW["btn"]}</h2>{group("like")}{group("ban")}<p class="small" data-genkeep="{GW["keep_in"]}">{GW["keep"]}</p>'
            f'<p class="panelfoot"><button type="button" class="reset" data-gclear>{GW["clear"]}</button><button type="button" class="done" data-gdone>{GW["done"]}</button></p></div>')


# The visitor's genres (sic-genres: {"like": [slug], "ban": [slug]}) as CSS, before the first paint, so a banned title never
# flashes. A banned genre is hidden on every page but its own (/genre/<it>, opened on purpose) and My list (its rows have no
# data-gen). app.js calls tiyGenres() again after a change.
GENRE_JS = """<script>window.tiyGenres=()=>{let g={};try{g=JSON.parse(localStorage.getItem("sic-genres"))||{}}catch{}
const here=location.pathname.replace(/\\/$/,"")||"/",ok=(l)=>(Array.isArray(l)?l:[]).filter((x)=>/^[a-z0-9-]+$/.test(x)),like=ok(g.like),ban=ok(g.ban).filter((x)=>here!=="/genre/"+x),
no=ban.flatMap((x)=>['[data-gen~="'+x+'"]','[data-m="gen"][data-v="'+x+'"]','.browse a[href$="/genre/'+x+'"]']);
if(here==="/"&&like.length){const n=like.map((x)=>':not([data-gen~="'+x+'"])').join("");no.push(".overview li[data-gen]"+n,".tophero"+n)}
let s=document.getElementById("gen-css");if(!s){s=document.createElement("style");s.id="gen-css";document.head.append(s)}
s.textContent=no.length?no.join(",")+"{display:none!important}":"";return{like,ban}};tiyGenres()</script>"""


def discover(items, today, origin, hubs):
    """/browse, Browse: every title of the last week and the next four months. Order: Top (one list, the best
    trending first), Trend (the date groups, the best trending first in each) or Date; filters behind one Filter button. Without a script: the same titles, by date (what a search engine reads)."""
    evs = sorted(((t, ev) for t in items for ev in t["events"]), key=lambda x: (x[1]["date"], -x[0]["rank"]))
    parts, jump = groups(evs, today, promo=False)
    body = f"""<h1 class="sr">{TAGLINE}</h1>
{tools("", filters(items, jump, ("top", "trend", "date")), QUICK)}
<div class="cal grid" data-sort="top">{''.join(parts)}</div>
{EMPTY}
{browse(hubs)}"""
    return page(f"Upcoming series and film release dates | {NAME}", "New series, season premieres and film releases for the next four months in "
                "one calendar: theater, digital and streaming dates in the US. Free, no ads.", "/browse", body, origin, name=UI["browse"])


def day_head(d, today):
    """The name of a day in the Calendar, and its date."""
    n = (d - today).days
    return {0: "Today", 1: "Tomorrow", -1: "Yesterday"}.get(n, f"{d:%A}"), f"{d:%b %-d}"


def radar(items, today, origin):
    """/radar, the Calendar: one timeline, a section per day, the past at the top; the page opens at Today. The week strip
    on top and the month grid (a laptop) are drawn by app.js from these sections; a month's name stands before its first day."""
    evs = sorted(((t, ev) for t in items for ev in t["events"]), key=lambda x: (x[1]["date"], -x[0]["rank"]))
    days = {today.isoformat(): []}   # Today is always there, between the past and the future
    for t, ev in evs: days.setdefault(ev["date"], []).append((t, ev))
    first, last = evs[0][1]["date"], evs[-1][1]["date"]
    m, months = dt.date.fromisoformat(first).replace(day=1), []
    while m.isoformat() <= last: months.append(m); m = (m + dt.timedelta(32)).replace(day=1)
    parts = []
    for m in months:
        parts.append(f'<p class="mo" data-month="{m:%Y-%m}" data-name="{m:%B %Y}" data-none="{e(UI["nomonth"].format(month=f"{m:%B %Y}"))}">{m:%B %Y}</p>')
        for iso in sorted(x for x in days if x[:7] == f"{m:%Y-%m}"):
            d, rows = dt.date.fromisoformat(iso), days[iso]
            cls = "rdsec" + (" was" if d < today else " now" if d == today else "")
            h, date = day_head(d, today)
            lis = "".join(row(t, ev) for t, ev in rows) or f'<li class="nothing">{e(UI["noday"])}</li>'
            parts.append(f'<section id="d-{iso}" class="{cls}" data-day="{iso}"><h2>{h} <span>{date}</span> <small>{len(rows)}</small></h2><ul class="list">{lis}</ul></section>')
    switch = (f'<div class="seg calview" role="group" aria-label="View"><button type="button" data-calview="week" aria-pressed="true">{UI["week"]}</button>'
              f'<button type="button" data-calview="month" aria-pressed="false">{UI["month"]}</button></div>')
    body = f"""<h1 class="sr">Release calendar: past and upcoming series and films</h1>
<div class="week" data-week></div>
{tools("", filters(items, [], ("trend", "date"), ""), QUICK).replace('<div class="toolrow">', '<div class="toolrow">' + switch, 1)}
<div class="cal radar" data-sort="trend">{''.join(parts)}</div>
<div class="monthview" data-monthview hidden></div>
{EMPTY}
<a class="totoday" href="#d-{today}">Today</a>
<p class="pagenote">Every release from {fmt_long(first)} to {fmt_long(last)} on one timeline: what came out above, what is coming below. Updated every night.</p>"""
    return page(f"TV and movie release calendar | {NAME}", fit(f"Every new series, new season and film from {fmt_long(first)} "
                f"to {fmt_long(last)} on one timeline, with US theater, streaming and premiere dates.", 158), "/radar", body, origin,
                name=UI["cal"], cls="p-cal")


GENRE_FIX = {"Science-Fiction": "Science Fiction"}   # TVmaze and TMDB spell it differently


def genres_of(t):
    return list(dict.fromkeys(GENRE_FIX.get(g, g) for g in t["genres"]))


# US streaming services with a page: (slug, name, the names TVmaze and JustWatch give it: a network, or a provider's first words)
SERVICES = (("netflix", "Netflix", ("Netflix",)), ("prime-video", "Prime Video", ("Prime Video", "Amazon Prime Video")),
            ("apple-tv", "Apple TV", ("Apple TV",)), ("disney-plus", "Disney+", ("Disney+", "Disney Plus")),
            ("hbo-max", "HBO Max", ("HBO Max", "HBO", "Max")), ("hulu", "Hulu", ("Hulu",)),
            ("paramount-plus", "Paramount+", ("Paramount+", "Paramount Plus")), ("peacock", "Peacock", ("Peacock",)))


def on_service(t, names):
    if t["network"] in names: return True
    return any(p == n or p.startswith(n + " ") for p in ((t.get("providers") or {}).get("stream") or []) for n in names
               if not p.endswith(("Amazon Channel", "Roku Premium Channel", "Apple TV channel", "Apple TV Channel")) or p.startswith(n + " Amazon"))


# The countries with pages (mate, 2026-12-20: "english first ... uk canada au ir"): (path, TMDB code, name, after "in").
COUNTRIES = (("uk", "GB", "UK", "the UK"), ("ca", "CA", "Canada", "Canada"), ("au", "AU", "Australia", "Australia"),
             ("ie", "IE", "Ireland", "Ireland"))
US = ("us", "US", "US", "the US")
_S = {sl: (name, names) for sl, name, names in SERVICES}
# Each country's services, the big ones first: JustWatch's names there (measured in the data, 2026-12-20).
LOCAL = {"sky-go": ("Sky Go", ("Sky Go",)), "now": ("NOW", ("Now TV", "NOW", "Now")), "bbc-iplayer": ("BBC iPlayer", ("BBC iPlayer",)),
         "itvx": ("ITVX", ("ITVX",)), "crave": ("Crave", ("Crave",)), "stan": ("Stan", ("Stan",)), "binge": ("Binge", ("BINGE", "Binge")),
         "foxtel-now": ("Foxtel Now", ("Foxtel Now",))}
C_SERVICES = {"GB": ("netflix", "prime-video", "disney-plus", "sky-go", "now", "bbc-iplayer", "itvx", "paramount-plus", "apple-tv"),
              "CA": ("netflix", "crave", "prime-video", "disney-plus", "paramount-plus", "apple-tv"),
              "AU": ("netflix", "stan", "binge", "disney-plus", "prime-video", "paramount-plus", "foxtel-now", "hbo-max", "apple-tv"),
              "IE": ("netflix", "sky-go", "disney-plus", "prime-video", "now", "paramount-plus", "hbo-max", "apple-tv")}
# Words: the PIY writer, #82.
CW = {"country_h1": "{country}: upcoming movies and new series",
      "country_lead": "New movies and series with their release dates in {in_country}: movies with their own date there, on the big screen or to stream, rent or buy, and series that come out worldwide on one date. Updated every night.",
      "service_h1": "New on {service} {country}",
      "service_lead": "Movies and series on {service} in {in_country}, as JustWatch lists them, and {service}'s own series with their worldwide release date. Updated every night.",
      "box_h2": "Where to watch {title}", "box_none": "JustWatch lists no way to watch it there yet.",
      "box_q": "Is {title} on {service} in {in_country}?", "box_yes": "Yes, JustWatch lists it to stream there.",
      "box_source": "Services: JustWatch via TMDB. Movie dates: TMDB. Series dates: TVmaze. Updated every night.",
      "browse_h3": "Choose your country"}


def watch_in(t, cc):
    """A title's providers in one country ({stream, rent, buy}) or {}; the US: what the calendar uses."""
    return ((t.get("watch") or {}).get(cc) or (t.get("providers") if cc == "US" else None)) or {}


def worldwide(t):
    """A series on a streaming service with no country in TVmaze: one date the world over (the US date is the date there)."""
    return t["kind"] == "tv" and not t.get("country")


def country_events(t, cc):
    """What we know of a title's dates in a country: a film's own dates there (TMDB), a worldwide series' dates; else none."""
    if t["kind"] == "movie": return (t.get("dates_by") or {}).get(cc) or []
    return t["events"] if worldwide(t) else []


def streams_on(t, names, cc):
    """JustWatch lists the title on the service in the country, or the service's own series comes out worldwide."""
    if worldwide(t) and t["network"] in names: return True
    return any(p == n or p.startswith(n + " ") for p in watch_in(t, cc).get("stream") or [] for n in names
               if not p.endswith(("Amazon Channel", "Roku Premium Channel", "Apple TV channel", "Apple TV Channel")) or p.startswith(n + " Amazon"))


HUB_MIN = 5   # a topic page with fewer titles is thin: not made


def hub_list(items, today):
    """Every topic page: (a dict per page) with the events it lists. Made from the data, so a page exists only when it has titles."""
    mon = today - dt.timedelta(today.weekday())
    up = lambda ev: ev["date"] >= today.isoformat()
    hs = [
        dict(kind="intent", path="/this-week", short="This week", h1="New releases this week",
             lead="Every new series, new season and film that comes out this week in the US: in theaters, on streaming and to rent or buy.",
             pick=lambda t, ev: mon.isoformat() <= ev["date"] < (mon + dt.timedelta(7)).isoformat()),
        dict(kind="intent", path="/next-week", short="Next week", h1="Releases next week",
             lead="The series, seasons and films that come out next week in the US.",
             pick=lambda t, ev: (mon + dt.timedelta(7)).isoformat() <= ev["date"] < (mon + dt.timedelta(14)).isoformat()),
        dict(kind="intent", path="/movies/in-theaters", short="In theaters", h1="Movies coming to theaters",
             lead="New films and their US theater release dates, with the ones that opened in the last week.",
             pick=lambda t, ev: ev["kind"] == "cinema"),
        dict(kind="intent", path="/movies/streaming", short="New on streaming", h1="New movies on streaming and digital",
             lead="Films that come to streaming services, or to rent and buy at home, with their US dates.",
             pick=lambda t, ev: ev["kind"] == "digital"),
        dict(kind="intent", path="/series/new", short="New series", h1="New TV series premieres",
             lead="Brand new series and the day their first episode comes out in the US or on a worldwide streaming service.",
             pick=lambda t, ev: ev["kind"] == "series"),
        dict(kind="intent", path="/series/returning", short="New seasons", h1="Returning series: new season dates",
             lead="When the next season of a series starts: the premiere date of each new season.",
             pick=lambda t, ev: ev["kind"] == "season"),
        dict(kind="intent", path="/most-anticipated", short="Most anticipated", h1="Most anticipated series and movies",
             lead="The coming titles people look for most right now, ranked by our trend rating (Wikipedia views, trending and searches).",
             pick=lambda t, ev: up(ev) and SIG.get(t["id"], {}).get("score"), ranked=True),
    ]
    first = today.replace(day=1)
    for k in range(5):
        m = (first + dt.timedelta(32 * k)).replace(day=1)
        hs.append(dict(kind="month", path=f"/releases/{m:%B-%Y}".lower(), short=f"{m:%B %Y}", h1=f"{m:%B %Y} release dates",
                       lead=f"Every new series, new season and film in the US in {m:%B %Y}, day by day.",
                       pick=lambda t, ev, m=m: ev["date"][:7] == f"{m:%Y-%m}", group="month"))
    for sl, name, names in SERVICES:
        hs.append(dict(kind="service", path=f"/streaming/{sl}", short=name, h1=f"New on {name} this week & coming soon",
                       lead=f"New series, new seasons and films coming to {name} in the US, and the ones that came out in the last week.",
                       pick=lambda t, ev, names=names: on_service(t, names)))
        for k in range(5):   # "new on netflix january 2027": a page only for a month with enough titles (HUB_MIN)
            m = (first + dt.timedelta(32 * k)).replace(day=1)
            hs.append(dict(kind="service", path=f"/streaming/{sl}/{m:%B-%Y}".lower(), short=f"{name} {m:%B}", h1=f"New on {name} in {m:%B %Y}",
                           lead=f"Every new series, new season and film coming to {name} in the US in {m:%B %Y}, day by day.",
                           pick=lambda t, ev, names=names, m=m: ev["date"][:7] == f"{m:%Y-%m}" and on_service(t, names), group="month"))
    for y in sorted({ev["date"][:4] for t in items for ev in t["events"] if ev["date"] >= today.isoformat()}):
        if int(y) == today.year and today.month > 10: continue   # this year's last weeks: the month pages cover them
        hs.append(dict(kind="year", path=f"/movies/{y}", short=f"Movies {y}", h1=f"Upcoming movies {y}",
                       lead=f"Films coming out in {y}: US theater dates and the dates they come to streaming, rent and buy.",
                       pick=lambda t, ev, y=y: t["kind"] == "movie" and ev["date"][:4] == y))
        hs.append(dict(kind="year", path=f"/series/{y}", short=f"TV premieres {y}", h1=f"TV premiere dates {y}",
                       lead=f"New series and new seasons that start in {y}, with their US premiere dates.",
                       pick=lambda t, ev, y=y: t["kind"] == "tv" and ev["date"][:4] == y))
    since = (today - dt.timedelta(RECENT)).isoformat()
    for path, cc, name, inc in COUNTRIES:   # a country's own dates: the page lists only what is true there
        evs = lambda t, cc=cc: [ev for ev in country_events(t, cc) if ev["date"] >= since]
        hs.append(dict(kind="country", path=f"/{path}", short=name, h1=CW["country_h1"].format(country=name), cc=cc, where=inc,
                       lead=CW["country_lead"].format(in_country=inc), events=evs, pick=lambda t, ev: True))
        for sl in C_SERVICES[cc]:
            sname, names = _S.get(sl) or LOCAL[sl]
            hs.append(dict(kind="cservice", path=f"/{path}/streaming/{sl}", short=sname, cc=cc, where=inc, parent=f"/{path}",
                           h1=CW["service_h1"].format(service=sname, country=name), events=evs,
                           lead=CW["service_lead"].format(service=sname, in_country=inc),
                           pick=lambda t, ev, names=names, cc=cc: streams_on(t, names, cc)))
    gs = sorted({g for t in items for g in genres_of(t)})
    for g in gs:
        hs.append(dict(kind="genre", path=f"/genre/{slug(g)}", short=g, h1=f"Upcoming {g.lower()} series and movies",
                       lead=f"{g} films, new series and new seasons coming out in the US, with their release dates.",
                       pick=lambda t, ev, g=g: g in genres_of(t)))
    out = []
    for h in hs:
        each = h.get("events") or (lambda t: t["events"])
        evs = sorted(((t, ev) for t in items for ev in each(t) if h["pick"](t, ev)), key=lambda x: (x[1]["date"], -x[0]["rank"]))
        if len({t["id"] for t, _ in evs}) >= HUB_MIN:
            out.append(h | {"evs": evs})
    return out


KIND_NAME = {"intent": "Popular", "month": "By month", "year": "By year", "service": "By streaming service", "genre": "By genre",
             "country": CW["browse_h3"]}   # a country's service pages: linked from its country page, not from every page


def browse(hubs, here=None):
    """Links to the topic pages, by kind: on the calendar, on every topic page."""
    rows = []
    for k, name in KIND_NAME.items():
        links = "".join(f'<a href="{h["path"]}"{" aria-current=page" if h["path"] == here else ""}>{e(h["short"])}</a>' for h in hubs if h["kind"] == k)
        if links: rows.append(f'<h3>{name}</h3><p>{links}</p>')
    return f'<section class="browse"><h2>Browse releases</h2>{"".join(rows)}</section>'


def wide_pic(ts):
    """A topic's picture: the wide one of its best trending title, never a poster (cut at the neck)."""
    return next((x["backdrop"] for x in sorted({t["id"]: t for t in ts}.values(), key=lambda x: (-(score(x) or -1), x["id"])) if x.get("backdrop")), "")


def hub_page(h, hubs, today, origin):
    evs = h["evs"]
    titles = list(dict.fromkeys(t["id"] for t, _ in evs))
    by_id = {t["id"]: t for t, _ in evs}
    films = sum(by_id[i]["kind"] == "movie" for i in titles)
    dates = sorted(ev["date"] for _, ev in evs)
    stats = (f'{len(titles)} titles: {films} {"film" if films == 1 else "films"} and {len(titles) - films} series, '
             f'from {fmt_long(dates[0])} to {fmt_long(dates[-1])}. Updated every night.')
    if h.get("ranked"):
        best = sorted(titles, key=lambda i: (-SIG[i]["score"], i))[:30]
        lis = "".join(row(by_id[i], next(ev for t, ev in evs if t["id"] == i)).replace('<li class="row"', f'<li class="row" data-rank="{n}"', 1)
                      for n, i in enumerate(best, 1))
        parts, jump = [f'<section id="ranked"><h2>Ranked by trend <small>{len(best)}</small></h2><ol class="list">{lis}</ol></section>'], []
        stats = f"The top {len(best)} of {len(titles)} titles still to come. Updated every night."
        titles = best
    else:
        parts, jump = groups(evs, today, promo=False)
    # A list in rank order has nothing to filter by date group: only the view. The rest: the same filters as Browse.
    panel = f'<p class="lab">View</p>{VIEW}' if h.get("ranked") else filters(list(by_id.values()), jump, ("date", "trend"))
    up = next((x for x in hubs if x["path"] == h.get("parent")), None)
    crumb = f'<a href="{up["path"]}">{e(up["short"])}</a>' if up else KIND_NAME[h["kind"]]
    subs = "".join(f'<a href="{x["path"]}">{e(x["short"])}</a>' for x in hubs if x.get("parent") == h["path"])
    body = f"""<nav class="crumbs" aria-label="Breadcrumb"><a href="/browse">{UI["browse"]}</a> &rsaquo; {crumb}</nav>
{tools(f'<h1 class="h1">{e(h["h1"])}</h1>', panel, "" if h.get("ranked") else QUICK)}
{f'<nav class="subhubs" aria-label="Streaming services"><p>{subs}</p></nav>' if subs else ''}
<div class="cal grid hub" data-sort="date">{''.join(parts)}</div>
{"" if h.get("ranked") else EMPTY}
<p class="pagenote">{e(h["lead"])} {e(stats)}</p>
{browse(hubs, h["path"])}"""
    url = origin.rstrip("/") + h["path"]
    paths = list(dict.fromkeys(by_id[i]["path"] for i in titles))
    ld = [{"@context": "https://schema.org", "@type": "ItemList", "name": h["h1"], "url": url, "numberOfItems": len(paths),
           "itemListElement": [{"@type": "ListItem", "position": n, "url": origin.rstrip("/") + p} for n, p in enumerate(paths, 1)]},
          {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
              {"@type": "ListItem", "position": 1, "name": UI["browse"], "item": origin.rstrip("/") + "/browse"},
              *([{"@type": "ListItem", "position": 2, "name": up["short"], "item": origin.rstrip("/") + up["path"]}] if up else []),
              {"@type": "ListItem", "position": 3 if up else 2, "name": h["h1"], "item": url}]}]
    names = ", ".join(by_id[i]["title"] for i in sorted(titles, key=lambda i: (-by_id[i]["rank"], i))[:3])   # the best known
    desc = f'{h["h1"]}{"" if h.get("cc") else " in the US"}: {names} and more. {len(titles)} titles with theater, streaming and premiere dates.'
    return page(seo_title(h["h1"]), fit(desc, 158), h["path"], body, origin, wide_pic(by_id.values()), ld=ld, name=h["short"], back=h.get("parent") or "/browse")


# How a season comes out (TVmaze episode lists, tools/fetch.py season_facts). Words: the PIY writer, request #74.
SEASON = {"all": "All {n} episodes on day one", "weekly": "{n} episodes, weekly on {weekday}s until {date}",
          "weekly_nodate": "{n} episodes, weekly on {weekday}s", "weekly_first": "{k} on day one, then {weekday}s until {date}",
          "weekly_first_nodate": "{k} on day one, then weekly on {weekday}s", "count": "{n} episodes", "count_date": "{n} episodes, the last on {date}"}


def season_line(ev):
    n, k, fin, wd = ev.get("episodes"), ev.get("first_day"), ev.get("finale"), ev.get("weekday")
    date = f"{dt.date.fromisoformat(fin):%b %-d}" if fin else ""
    if not n: return ""
    if n == 1: return "One episode"
    if ev.get("drop") == "all": case = "all"
    elif ev.get("drop") == "weekly": case = ("weekly_first" if k else "weekly") + ("" if fin else "_nodate")
    else: case = "count_date" if fin else "count"
    return SEASON[case].format(n=n, k=k, weekday=wd, date=date)


# The new season's episodes and the recap of the season before (tools/fetch.py season_story). Words: the PIY writer, #81.
STORY = {"list_h2": "{show} season {n} episode guide", "list_tba": "Title not announced",
         "list_more": "{k} of {total} episodes listed so far. Titles and dates can change.",
         "recap_h2": "{show} season {prev} recap before season {n}", "recap_open": "Read the season {prev} recap",
         "recap_warn": "Spoilers: this tells the whole story of season {prev}."}


def lite_ev(ev):
    """An event for list.json: the episode guide and the recap are page text, so only their size goes to the browser."""
    return {k: v for k, v in ev.items() if k not in ("list", "recap")} | (
        {"guide": len(ev["list"])} if ev.get("list") else {}) | ({"recap": len(ev["recap"]["episodes"])} if ev.get("recap") else {})


def story(t, ev):
    """The episode guide of season n and the recap of season n-1, TVmaze's words unchanged, with its credit."""
    if t["kind"] != "tv": return ""
    n, show, out = ev.get("season") or 1, t["title"], []
    credit = (f'<p class="small">Episode summaries, titles and US air dates from <a href="{e(t["source_url"])}" rel="noopener">TVmaze</a>'
              f' (<a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="noopener license">CC BY-SA</a>).</p>')
    if eps := ev.get("list"):
        lis = "".join(f'<li><b>{x["n"]}</b> <span>{e(x["name"]) or "<i>" + STORY["list_tba"] + "</i>"}</span>'
                      + (f' <time datetime="{x["date"]}">{dt.date.fromisoformat(x["date"]):%b %-d}</time>' if x["date"] else "") + "</li>" for x in eps)
        total = ev.get("episodes") or 0
        more = f'<p class="small">{STORY["list_more"].format(k=len(eps), total=total)}</p>' if total > len(eps) else ""
        out.append(f'<section class="story" id="episodes"><h2>{e(STORY["list_h2"].format(show=show, n=n))}</h2><ol class="eplist">{lis}</ol>{more}{credit}</section>')
    if rc := ev.get("recap"):
        prev = n - 1
        lis = "".join(f'<li><h3>{x["n"]}. {e(x["name"]) or "Episode " + str(x["n"])}</h3>' + (f'<p>{e(x["summary"])}</p>' if x["summary"] else "") + "</li>"
                      for x in rc["episodes"])
        whole = f'<p>{e(rc["summary"])}</p>' if rc.get("summary") else ""
        out.append(f'<section class="story" id="recap"><h2>{e(STORY["recap_h2"].format(show=show, prev=prev, n=n))}</h2>'
                   f'<p class="warn">{e(STORY["recap_warn"].format(prev=prev))}</p>'
                   f'<details class="recap"><summary>{e(STORY["recap_open"].format(prev=prev))}</summary>{whole}<ol class="recaplist">{lis}</ol></details>{credit}</section>')
    return "".join(out)


def where_box(t, hubs):
    """Where to watch, country by country (the US first): stream, rent, buy (JustWatch), a film's own dates there (TMDB),
    and the question people search ("Is X on Netflix in the UK?"), answered only with a yes: no listing proves nothing.
    The visitor's own country opens (app.js, from the browser's language); the US without a script."""
    if t["kind"] == "tv" and not any(watch_in(t, cc) for _, cc, _, _ in (US,) + COUNTRIES): return ""
    out = []
    for path, cc, name, inc in (US,) + COUNTRIES:
        p = watch_in(t, cc)
        lines = "".join(f"<dt>{k}</dt><dd>{e(', '.join(v))}</dd>" for k, v in (("Stream", p.get("stream")), ("Rent", p.get("rent")), ("Buy", p.get("buy"))) if v)
        if cc != "US" and t["kind"] == "movie":
            lines += "".join(f'<dt>{e(ev["label"])}</dt><dd><time datetime="{ev["date"]}">{fmt_long(ev["date"])}</time></dd>' for ev in country_events(t, cc))
        first = next((x for x in p.get("stream") or [] if "with Ads" not in x and not x.lower().endswith("channel")), None)
        q = (f'<p class="q"><b>{e(CW["box_q"].format(title=t["title"], service=first, in_country=inc))}</b> {e(CW["box_yes"])}</p>' if first else "")
        hub = next((h for h in hubs if h["path"] == f"/{path}"), None)
        more = f'<p class="small"><a href="{hub["path"]}">{e(hub["h1"])}</a></p>' if hub else ""
        body = f'<dl>{lines}</dl>{q}' if lines else f'<p>{e(CW["box_none"])}</p>'
        out.append(f'<details class="cty" data-cc="{cc}"{" open" if cc == "US" else ""}><summary>{e(name)}</summary>{body}{more}</details>')
    return (f'<section class="watchon" id="where"><h2>{e(CW["box_h2"].format(title=t["title"]))}</h2>{"".join(out)}'
            f'<p class="small">{e(SAVED["where_note"])}</p>'
            f'<p class="small">{e(CW["box_source"]).replace("JustWatch", "<a href=\"https://www.justwatch.com/\" rel=\"noopener\">JustWatch</a>", 1)}</p></section>')


def crumb_path(t, kev, hubs):
    """The topic pages above a title, the way people search: its streaming service (else its kind of release), then the
    month of its date; a month with no page: its day in the Calendar. [(name, url)]"""
    has = lambda h: any(x["id"] == t["id"] for x, _ in h["evs"])
    top = next((h for h in hubs if h["kind"] == "service" and not h.get("group") and has(h)), None)
    if not top:
        want = {"cinema": "/movies/in-theaters", "digital": "/movies/streaming", "series": "/series/new", "season": "/series/returning"}.get(kev["kind"])
        top = next((h for h in hubs if h["path"] == want and has(h)), None)
    d = dt.date.fromisoformat(kev["date"])
    month = next((h for h in hubs if h["path"] == f"/releases/{d:%B-%Y}".lower() and has(h)), None)
    out = [(top["short"], top["path"])] if top else [(UI["cal"], "/radar")]
    return out + [(month["short"], month["path"]) if month else (f"{d:%B %-d}", f"/radar#d-{d}")]


def trackwords():
    """The words app.js needs to draw the stars and the episodes, once on each page."""
    w = TRK | {k: ST[k] for k in ("watching", "seen", "dropped", "like")} | {"no": GAME["no"], "want": MYTABS["list"]}
    return f'<div data-trackwords="{e(json.dumps(w, ensure_ascii=False))}" hidden></div>'


def st5():
    return "".join(f'<button type="button" data-star="{k}" aria-pressed="false" aria-label="{e(TRK["of"].format(n=k))}">&#9733;</button>' for k in range(1, 6))


def mystars(t):
    """The visitor's own stars (app.js setStars). Before a title is out: a line in their place."""
    first = t["events"][0]
    wait = f' data-from="{first["date"]}"' if first["kind"] in ("cinema", "series") else ""
    return (f'<div class="mystars" data-stars="{t["id"]}"{wait} role="group" aria-label="{TRK["stars"]}"><span>{TRK["stars"]}</span><span class="st5">{st5()}</span>'
            f'<small data-avg title="{TRK["avg"]}" hidden>&Oslash; <b></b></small><small class="later">{TRK["wait"]}</small></div>')


def myeps(t):
    """The visitor's own episodes: drawn by app.js from /data/tv/<id>.json (the page itself stays the same for everyone)."""
    return f'<section class="story track" id="your-episodes" data-episodes="{t["id"]}" hidden></section>' if LIB["episodes"].get(t["id"], {}).get("seasons") else ""


def game(origin):
    """/game: the best known titles since 1980, nine at a time (a year on each card) or one by one (site/game.js)."""
    w = "".join(f' data-{k.replace("_", "-")}="{e(v)}"' for k, v in GAME.items())
    body = f"""<section class="game" data-game{w}><h1 class="h1 solo">{e(GAME["h1"])}</h1>
<div data-gbody class="gbody"><noscript>{e(GAME["desc"])}</noscript></div>
<div class="ghead"><div class="seg" role="group" aria-label="{e(GAME["h1"])}"><button type="button" data-gmode="nine" aria-pressed="true">{e(GAME["nine"])}</button><button type="button" data-gmode="one" aria-pressed="false">{e(GAME["one"])}</button></div><a href="/my" class="gcount" data-gcount></a></div></section>
<section class="rail grid gsoon" data-gsoon hidden><h2>{e(GAME["soon"])}</h2><ul class="list"></ul></section>"""
    return page(f'{GAME["h1"]} | {NAME}', GAME["desc"], "/game", body, origin, name=GAME["h1"], back="/my", cls="p-game").replace(
        '<script src="/app.js" defer></script>', '<script src="/app.js" defer></script>\n<script src="/game.js" defer></script>')


def show_shell(origin, kind):
    """The page of a title that is not in the calendar: worker/catalogue.js fills in every {{name}} (/show/<number>, /film/<number>)."""
    tv, path = kind == "tv", "/show" if kind == "tv" else "/film"
    t = {"id": kind + "-{{id}}", "kind": kind, "title": "{{title}}", "events": []}
    credit = f'<p class="small">{e(SHOW["filmcredit"])} <a href="{{{{url}}}}" rel="noopener">TMDB</a>.</p>' if not tv else (f'<p class="small">{e(SHOW["credit"])} <a href="{{{{url}}}}" rel="noopener">TVmaze</a>'
              ' (<a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="noopener license">CC BY-SA</a>).</p>')
    stars = f'<div class="mystars" data-stars="{t["id"]}" role="group" aria-label="{TRK["stars"]}"><span>{TRK["stars"]}</span><span class="st5">{st5()}</span></div>'
    body = f"""<article class="title" data-id="{t['id']}">
  {{{{poster}}}}
  <div class="info">
    <p class="kind">{kind_word(t)}</p>
    <h1>{{{{title}}}}</h1>
    <ul class="events">{{{{events}}}}</ul>
    <div class="scores"><p class="sc rate"><b>{{{{score}}}}</b><span>{e(UI["tvmaze"] if tv else UI["tmdb"].split(",")[0])}</span></p></div>
    {stars}
    {actions(t).replace('data-ics="[]"', 'data-ics="{{ics}}"')}
    <p class="count" data-count="{t['id']}"></p>
    <p class="summary">{{{{summary}}}}</p>
    <dl class="facts">{{{{facts}}}}</dl>
    {credit}
  </div>
</article>"""
    if tv: body += f'\n<section class="story track" id="your-episodes" data-episodes="{t["id"]}" hidden></section>'
    body = f'<nav class="crumbs" aria-label="Breadcrumb"><a href="/browse">{UI["browse"]}</a></nav>' + body
    return page("{{title}} | " + NAME, "{{title}}", path, body, origin, index=False, back="/browse")


def write_library(out):
    """What the browser reads of the library: the game's titles, and one small file of episodes for each series."""
    ts = LIB["titles"]
    gs = sorted({g for t in ts for g in t["genres"]})
    write(f"{out}/data/library.json", json.dumps({"g": gs, "t": [[t["id"], t["title"], t["year"], [gs.index(g) for g in t["genres"]], t["pic"], t["votes"], t.get("set", 0)] for t in ts]},
                                                 ensure_ascii=False, separators=(",", ":")))
    for i, x in LIB["episodes"].items():
        if x["seasons"]: write(f"{out}/data/tv/{i}.json", json.dumps({"u": x["url"], "s": x["seasons"]}, ensure_ascii=False, separators=(",", ":")))


def actions(t):
    """The bar of a title (a phone: at the bottom, above the tabs): Add, Watching (series only), Seen it, Like, More; and
    the panel behind More with every status, the date as a calendar file and Share (app.js setMark, sheet)."""
    btn = lambda st, ico, label: f'<button type="button" data-st="{st}" aria-pressed="false">{ICON[ico]}<span>{e(label)}</span></button>'
    like = f'<button type="button" class="like" data-like aria-pressed="false">{ICON["heart"]}<span>{e(ST["like"])}</span></button>'
    watching = btn("watching", "eye", ST["watching"]) if t["kind"] == "tv" else ""
    seen, i = btn("seen", "check", ST["seen"]), t["id"]
    evs = [{"d": ev["date"], "k": ev["kind"], "l": ev["label"], "s": ev.get("season")} for ev in t["events"]]
    return (f'<div class="actbar marks" data-marks="{i}" role="group" aria-label="{e(ST["group"])}">'
            f'<button type="button" class="watchbtn" data-watch="{i}" aria-pressed="false">{ICON["star"]}<span class="l">{UI["add"]}</span></button>'
            f'{watching}{seen}{like}<button type="button" data-openmore aria-haspopup="dialog">{ICON["more"]}<span>{UI["more"]}</span></button></div>'
            f'<div class="morebox" data-more hidden><h2>{e(t["title"])}</h2><div class="marks rowsmenu" data-marks="{i}" role="group" aria-label="{e(ST["group"])}">'
            f'{btn("want", "star", MYTABS["list"])}{watching}{seen}{btn("dropped", "x", ST["dropped"])}{like}'
            f'<button type="button" data-ics="{e(json.dumps(evs, separators=(",", ":")))}">{ICON["cal"]}<span>{e(UI["ics"])}</span></button>'
            f'<button type="button" data-share>{ICON["share"]}<span>{e(UI["share"])}</span></button></div></div>')


def scores(t):
    """One row under the title: our trend rating (0-100: interest) and the review score of TMDB or TVmaze (0-10), each with
    its name and its scale."""
    g, out = SIG.get(t["id"]) or {}, []
    if "score" in g:
        n = SIG.get("_meta", {}).get("titles") or len(SIG) - 1
        out.append(f'<a class="sc trend" href="#interest"><b>{g["score"]:.0f}<small>/100</small></b><span>{e(UI["rank"].format(n=g["rank"], total=n))}</span></a>')
    if t["kind"] == "movie": ok, label = t["rating"] and (t["votes"] or 0) >= 20, UI["tmdb"].format(n=f'{t["votes"] or 0:,}')
    else: ok, label = t["rating"], UI["tvmaze"]
    out.append(f'<p class="sc rate"><b>{t["rating"]:.1f}<small>/10</small></b><span>{e(label)}</span></p>' if ok else
               f'<p class="sc rate none"><b>{UI["noscore"]}</b><span>{e(UI["tmdb"].split(",")[0] if t["kind"] == "movie" else label)}</span></p>')
    return f'<div class="scores">{"".join(out)}</div>'


# The answer to the question people search, the first line of a title page. Words: the PIY writer, #410.
ANSWER = {"no_home": "We do not have a date to watch it at home right now.",
          "home_out": "{title} has been available to watch at home since {date}.",
          "home_next": "You can watch {title} at home starting {date}.",
          "no_season": "We do not have a date for a new season right now.",
          "cinema_out": "{title} opened in US theaters on {date}.",
          "season_out": "Season {n} of {title} started{on} on {date}.",
          "series_out": "{title} started{on} on {date}.",
          "cinema_next": "{title} opens in US theaters on {date}.",
          "season_next": "Season {n} of {title} starts{on} on {date}.",
          "series_next": "{title} starts{on} on {date}.",
          "also_home_out": "It has been available to watch at home since {date}.",
          "also_home_next": "You can watch it at home starting {date}."}


def answer(t):
    """"When is it out?" in one or two sentences, from the title's US dates."""
    now, kev, on = TODAY[0].isoformat(), key_event(t), f' on {t["network"]}' if t["network"] else ""
    day = lambda ev: f'{dt.date.fromisoformat(ev["date"]):%B %-d, %Y}'
    say = lambda k, ev=kev: ANSWER[k].format(title=t["title"], n=ev.get("season"), date=day(ev), on=on)
    when = lambda ev: "next" if ev["date"] >= now else "out"
    if t["kind"] == "tv":
        kind = "season" if kev["kind"] == "season" and kev.get("season") else "series"
        return say(f"{kind}_{when(kev)}") + (f' {ANSWER["no_season"]}' if when(kev) == "out" else "")
    by = {ev["kind"]: ev for ev in t["events"]}
    cinema, home = by.get("cinema"), by.get("digital")
    if not cinema: return say(f"home_{when(home)}", home)
    more = say(f"also_home_{when(home)}", home) if home else ANSWER["no_home"] if when(cinema) == "out" else ""
    return f'{say(f"cinema_{when(cinema)}", cinema)} {more}'.strip()


def title_page(t, items, origin, hubs=()):
    evs = "".join(f'<li><b class="tag tag-{e(ev["kind"])}">{e(ev["label"])}</b> <time datetime="{ev["date"]}">{fmt_long(ev["date"])}</time>'
                  f' <span class="cd" data-date="{ev["date"]}"></span>'
                  + (f'<small class="eps">{e(line)}</small>' if (line := season_line(ev)) else "") + '</li>' for ev in t["events"])
    facts = []
    if t["network"]: facts.append(("On", t["network"]))
    if t["genres"]: facts.append(("Genre", ", ".join(t["genres"])))
    if t.get("runtime"): facts.append(("Length", f'{t["runtime"]} min'))
    prov = where_box(t, hubs)
    links = [f'<a href="{e(t["source_url"])}" rel="noopener">{e(t["source"])}</a>']
    trailer = f'<a class="play" href="https://www.youtube.com/watch?v={e(t["trailer"])}" rel="noopener" aria-label="Watch the trailer on YouTube">{ICON["play"]}{UI["trailer"]}</a>' if t["trailer"] else ""
    if trailer and not t.get("backdrop"): links.insert(0, trailer.replace(' class="play"', ""))
    if t["imdb"]: links.append(f'<a href="https://www.imdb.com/title/{e(t["imdb"])}/" rel="noopener">IMDb</a>')
    first = t["events"][0]["date"]
    week = lambda d: dt.date.fromisoformat(d).isocalendar()[:2]   # Monday to Sunday: the week of the date each card shows
    near = sorted((x for x in items if x is not t and week(key_event(x)["date"]) == week(key_event(t)["date"])), key=lambda x: -x["rank"])[:6]
    more = "".join(row(x, key_event(x)) for x in near)   # the same card as Browse (mate's pick, 2026-12-20)
    mine = "".join(f'<a href="{h["path"]}">{e(h["h1"])}</a>' for h in hubs if not h.get("ranked") and not h.get("cc") and any(x["id"] == t["id"] for x, _ in h["evs"]))
    poster = f'<img class="poster" src="{e(t["poster"])}" alt="Poster of {e(t["title"])}" width="342" height="513">' if t["poster"] else ""
    g = SIG.get(t["id"], {})
    hero = ""
    if t.get("backdrop"):
        logo = f'<img class="logo" src="{e(t["logo"])}" alt="" loading="lazy">' if t.get("logo") else ""
        hero = f'<div class="hero-img"><img {wide(t, "(max-width: 700px) 260px, (max-width: 1080px) 100vw, 1048px")} alt="" width="1280" height="720" fetchpriority="high">{logo}{trailer}</div>'
    if g.get("trending_now"): facts.insert(0, ("Now", "Trending today in US searches"))
    wf = g.get("facts") or {}   # Wikidata (CC0): signals.py wikidata_facts
    for k, name in (("director", "Directed by"), ("creator", "Created by"), ("based_on", "Based on"), ("follows", "Follows")):
        if wf.get(k): facts.append((name, ", ".join(wf[k])))
    if g.get("views7") and g.get("article"):
        facts.append(("Trend", f'{g["views7"]:,} Wikipedia views in the last {g.get("days7") or 7} days'))
    if g.get("article"):
        links.append(f'<a href="https://en.wikipedia.org/wiki/{e(g["article"])}" rel="noopener">Wikipedia</a>')
    dl = "".join(f"<dt>{e(k)}</dt><dd>{e(v)}</dd>" for k, v in facts)
    news = "".join(f'<li><a href="{e(n["link"])}" rel="noopener nofollow">{e(n["title"])}</a> <small>{e(n["source"])}'
                   f'{", " + fmt_day(n["date"][:10]) if n.get("date") else ""}</small></li>' for n in g.get("news", []))
    kev = key_event(t)
    label, sname = kev["label"], search_name(t, kev)
    h1 = sname if t["kind"] == "tv" else t["title"]
    body = f"""{hero}<article class="title" data-id="{t['id']}">
  {poster}
  <div class="info">
    <p class="kind">{kind_word(t)} &middot; release date</p>
    <h1>{e(h1)}{f' <span class="yr">({first[:4]})</span>' if t["kind"] == "movie" else ""}</h1>
    <p class="answer">{e(answer(t))}</p>
    <ul class="events">{evs}</ul>
    {scores(t)}
    {mystars(t)}
    {actions(t)}
    <p class="count" data-count="{t['id']}"></p>
    <p class="summary">{e(t['summary']) or 'No summary yet.'}</p>
    <dl class="facts">{dl}</dl>
    <p class="links">{''.join(links)}</p>
  </div>
</article>
{myeps(t)}
{interest(t)}
{story(t, key_event(t))}
{prov}
{f'<section class="news"><h2>In the news</h2><ul>{news}</ul></section>' if news else ''}
{f'<section class="near rail grid"><h2>Also coming that week</h2><ul class="list">{more}</ul></section>' if more else ''}
{f'<nav class="more-pages" aria-label="More releases"><h2>More releases like this</h2><p>{mine}</p></nav>' if mine else ''}"""
    path = crumb_path(t, kev, hubs)
    body = ('<nav class="crumbs" aria-label="Breadcrumb">' + " &rsaquo; ".join(f'<a href="{u}">{e(n)}</a>' for n, u in path) + '</nav>') + body
    when = fmt_long(kev["date"])
    us = dt.date.fromisoformat(kev["date"]).strftime("%b %-d, %Y")
    phrase = "streaming & digital release date" if kev["kind"] == "digital" else "release date"
    out = " is out:" if kev["date"] < TODAY[0].isoformat() else ":"
    lead = f"{sname} {phrase}{out} {label.lower()} on {when} in the US."
    desc = fit(f"{lead} {t['summary']}", 158)
    url = origin.rstrip("/") + t["path"]
    work = {"@context": "https://schema.org", "@type": "Movie" if t["kind"] == "movie" else "TVSeries", "name": t["title"], "url": url,
            "description": t["summary"] or desc, "genre": t["genres"]}
    if t["poster"]: work["image"] = t["poster"]
    if t["kind"] == "movie": work["datePublished"] = first
    elif t["events"][0]["kind"] == "series": work["startDate"] = first
    if t["kind"] == "tv":
        work["containsSeason"] = [{"@type": "TVSeason", "seasonNumber": ev.get("season") or 1, "startDate": ev["date"]}
                                  | ({"numberOfEpisodes": ev["episodes"]} if ev.get("episodes") else {})
                                  | ({"endDate": ev["finale"]} if ev.get("finale") else {})
                                  | ({"episode": [{"@type": "TVEpisode", "episodeNumber": x["n"]} | ({"name": x["name"]} if x["name"] else {})
                                                  | ({"datePublished": x["date"]} if x["date"] else {}) for x in ev["list"]]} if ev.get("list") else {})
                                  for ev in t["events"]]
    if t["imdb"]: work["sameAs"] = [f'https://www.imdb.com/title/{t["imdb"]}/']
    crumbs = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": n, "item": origin.rstrip("/") + u.split("#")[0]} for i, (n, u) in enumerate(path)]
        + [{"@type": "ListItem", "position": len(path) + 1, "name": t["title"], "item": url}]}
    if t["kind"] == "movie":   # each US release (theaters, digital) as its own dated event
        work["releasedEvent"] = [{"@type": "PublicationEvent", "name": ev["label"], "startDate": ev["date"],
                                  "location": {"@type": "Country", "name": "United States"}} for ev in t["events"]]
    if t["trailer"]:
        work["trailer"] = {"@type": "VideoObject", "name": f"{search_name(t, kev)} trailer", "description": f"The trailer of {search_name(t, kev)}.",
                           "embedUrl": f"https://www.youtube.com/embed/{t['trailer']}", "url": f"https://www.youtube.com/watch?v={t['trailer']}",
                           "thumbnailUrl": f"https://i.ytimg.com/vi/{t['trailer']}/hqdefault.jpg"} | ({"uploadDate": t["trailer_date"]} if t.get("trailer_date") else {})
    net = f" ({t['network']})" if t["kind"] == "tv" and t["network"] else ""
    short = phrase.replace("streaming & ", "")   # a long name: "digital release date", then the name without its year
    forms = [f"{sname} {phrase}: {us}{net}", f"{sname} {phrase}: {us}", f"{sname} {short}: {us}", f"{t['title']} {short}: {us}",
             f"{sname} {short}", f"{t['title']} {short}"]
    return page(seo_title(*forms), desc, t["path"], body, origin,
                t.get("backdrop") or t["poster"], ld=[work, crumbs], name=t["title"], back=path[0][1], cls="p-title", tall=not t.get("backdrop") and bool(t["poster"]))   # a share card is wide: the wide picture first


# My link (app.js: data-mylink, data-take): words from the PIY writer (#85).
# The statuses and the account (worker/account.js): words checked by the PIY writer (README "Words").
ST = {"group": "My status", "watching": "Watching", "seen": "Seen it", "dropped": "Dropped", "like": "Like"}
# The stars, the episodes and the game (app.js, game.js): words checked by the PIY writer (#219).
TRK = {"stars": "Your stars", "of": "{n} of 5 stars", "wait": "You can give stars when it is out.", "avg": "The average of your season stars",
       "h2": "Your episodes", "n": "{n} of {total} episodes seen", "next": "Next for you: season {s}, episode {n}", "done": "You are up to date.",
       "all": "All seen", "hint": "Tap an episode and the ones before it are marked too.", "season": "Season {n}", "ep": "Episode {n}", "credit": "Episodes and their scores from"}
SHOW = {"credit": "Series data and pictures from", "filmcredit": "Film data and pictures from", "nodate": "No new date"}
GAME = {"h1": "What have you seen?", "desc": "Mark the films and series you have seen, fast: rate one, then give the next the same answer with one tap. We guess the next titles from your answers.",
        "nine": "Nine at a time", "one": "One by one", "nine_hint": "Tap what you have seen.", "tap": "One tap gives", "open": "Open large", "clear": "Clear", "close": "Close", "one_hint": "Seen it? Tap the stars. If not, swipe on.",
        "rate_hint": "You saw this one. How good was it?", "no": "Not for me", "why_set": "You saw another film in this series", "why_genre": "You saw a lot of {genre}",
        "why_year": "You saw a lot from around {year}", "why_fame": "Well known", "far": "How far did you get?", "eps": "Episodes", "in_season": "In which season?", "soon": "Coming soon, for you",
        "end": "That was the last one. Nothing is left to mark.", "inv_h": "Have you seen a lot already?", "inv_p": "Mark them fast in a small game: one tap for each title.", "inv_b": "Play"}
ACCT = {"h2": "Your list on every device",
        "p": "An account is optional. Sign in with your email address. We send you a link: no password. Your list, your statuses, your stars, your episodes and your choices (genres, country, views and filters) are then the same on every device where you sign in.",
        "news": "Also send me the monthly newsletter",
        "btn": "Email me a sign-in link",
        "sent": "Check your email. The link works for 30 minutes.",
        "in": "Signed in as",
        "newsme": "Send me the monthly newsletter",
        "data": "Download my data", "out": "Sign out", "del": "Delete my account",
        "delq": "Delete your account? Your list, your statuses, your choices and your calendar link are deleted too. This cannot be undone.",
        "deleted": "Your account is deleted.",
        "welcome": "You are signed in. Your list is now kept in your account.",
        "old": "This sign-in link has expired. Ask for a new one below.",
        "outfail": "You are still signed in: the sign-out did not reach us. Try again in a minute.",
        "confirm": "Sign in on this device as",
        "confirmbtn": "Sign in",
        "confirmnote": "Do this only if you asked for the link yourself."}
NEWS = {"h1": "The monthly newsletter",
        "lead": "One email a month: the big series and films of the next month, with their dates. Signed in? Then the dates from your own list come too.",
        "promise": "We never share or sell your email address. Every email has a link to unsubscribe.",
        "btn": "Subscribe", "label": "Your email address",
        "sent": "Check your email and tap the link to confirm. We send nothing until you do.",
        "on": "Done. Your first newsletter comes at the start of next month.",
        "bad": "This confirmation link does not work. Subscribe again below.",
        "offq": "Unsubscribe from the monthly newsletter?", "offbtn": "Unsubscribe",
        "off": "You are unsubscribed. You get no more newsletters from us."}
# "Add to home screen" (app.js: the browser's own install box where there is one, else these steps for the device).
MAILFAIL = "The email was not sent. Your address is fine: try again in a minute."
APP = {"btn": "Add to home screen", "h2": "Track It Yourself on your home screen",
       "p": "Open it from your home screen like an app: full screen, one tap away.",
       "ios": "On iPhone or iPad: tap the Share button (the square with an arrow up), then Add to Home Screen.",
       "android": "On Android: open the browser menu (the three dots), then tap Add to Home screen or Install app.",
       "desktop": "On a computer: in Chrome or Edge, click the install button at the right end of the address bar.",
       "close": "Close"}

MYTABS = {"list": "On my list", "seen": "Seen", "dropped": "Dropped", "liked": "Liked",
          "none": "Nothing here yet. Mark a title on its page, or play the game to mark many at once.", "remove": "Remove"}

MYLINK = {"link_p": "Or share your list with a link to your other stuff. My link holds your list and your choices. Send it to your other phone or computer, or bookmark it: Chrome and iCloud copy bookmarks to your other devices.",
          "link_btn": "Share my link",
          "link_note": "Anyone with this link can see your list. It is a copy of now: later stars are not in it.",
          "copied": "Link copied. Open it on your other phone or computer.",
          "shared": "Sent. Open it on your other device.",
          "take_h2": "Add this list here?",
          "take_p": "This link holds {n} titles and saved choices: the filters, the country and the view. Add them to this browser? Titles you have here stay; your choices here are replaced.",
          "take_yes": "Add them here",
          "take_no": "Not now",
          "taken": "Done. {n} titles were added, and your choices are saved in this browser.",
          "bad": "This link is broken. Make a new one on your other device."}


def my(origin, items):
    """(/my, /account): the list; and the Settings: account, genres, how pages open, the copy of the list, privacy."""
    w = {k: e(v) for k, v in MYLINK.items()}
    take = (f'<section class="keep take" data-take data-taken="{w["taken"]}" data-bad="{w["bad"]}" hidden><h2>{w["take_h2"]}</h2><p data-taketext="{w["take_p"]}"></p>'
            f'<p class="btns"><button type="button" class="go" data-takeyes>{w["take_yes"]}</button><button type="button" data-takeno>{w["take_no"]}</button></p>'
            f'<p class="msg" role="status" data-takemsg></p></section>')
    a, t = {k: e(v) for k, v in ACCT.items()}, {k: e(v) for k, v in MYTABS.items()}
    tabs = "".join(f'<button type="button" data-mytab="{k}" aria-pressed="{str(k == "list").lower()}">{t[k]} <small data-tabn="{k}"></small></button>'
                   for k in ("list", "seen", "dropped", "liked"))
    acct = f"""<section class="setg acct" id="account"><h2>{SET["g_acct"]}</h2><div class="setbox pad">
  <p class="msg" role="status" data-acctmsg data-welcome="{a['welcome']}" data-old="{a['old']}" data-deleted="{a['deleted']}" data-outfail="{a['outfail']}"></p>
  <div class="take" data-confirm hidden><p>{a['confirm']} <b data-cemail></b>?</p>
  <p class="btns"><button type="button" class="go" data-confirmyes>{a['confirmbtn']}</button></p><p class="small">{a['confirmnote']}</p></div>
  <div data-out><h3>{a['h2']}</h3><p>{a['p']}</p>
  <form class="mailform" data-signin><input type="email" name="email" required autocomplete="email" placeholder="you@example.com" aria-label="Your email address">
    <label class="tick"><input type="checkbox" name="news"> {a['news']}</label>
    <button type="submit" class="go">{a['btn']}</button></form>
  <p class="msg" role="status" data-signmsg data-sent="{a['sent']}" data-fail="{MAILFAIL}"></p></div>
  <div data-in hidden><p>{a['in']} <b data-email></b></p>
  <p><label class="tick"><input type="checkbox" data-newsme> {a['newsme']}</label></p>
  <p class="btns"><button type="button" data-mydata>{a['data']}</button><button type="button" data-signout>{a['out']}</button><button type="button" data-delete data-q="{a['delq']}">{a['del']}</button></p></div>
</div></section>"""
    views = "".join(f'<button type="button" data-myview="{k}" aria-pressed="{str(k == "cal").lower()}" aria-label="{n}" title="{n}">{ICON[i]}</button>'
                    for k, n, i in (("cal", "Calendar", "cal"), ("month", UI["month"], "browse"), ("list", "List", "rows")))
    said = f'data-welcome="{a["welcome"]}" data-old="{a["old"]}" data-deleted="{a["deleted"]}"'
    body = take + f"""<h1 class="sr">My list</h1><p class="msg" role="status" data-acctmsg {said}></p>""" + """
<div class="myrow"><div class="seg mytabs" role="group" aria-label="Show">""" + tabs + """</div>
<div class="seg myview" role="group" aria-label="View">""" + views + """</div></div>
""" + optin() + f"""<a class="gcard" href="/game"><span><b>{e(GAME["inv_h"])}</b><small>{e(GAME["inv_p"])}</small></span><i>{e(GAME["inv_b"])}</i></a>""" + """
<div data-listpart>
<div class="week" data-week hidden></div>
<div class="mycal rows" id="mycal" data-none=\"""" + e(UI["nomonth"]) + """\" data-nodate=\"""" + e(SHOW["nodate"]) + """\"></div><div id="mymonth" hidden></div>
<ul class="list rows" id="mine" hidden></ul>
<p class="empty" hidden>Your list is empty. Tap the star on a title in the <a href="/radar">calendar</a> to add it.<br><a href="/account" data-signinlink>""" + UI["signin"] + """</a></p></div>
<ul class="list rows" id="marked" hidden data-remove=\"""" + t["remove"] + """\"></ul>
<p class="markedempty" hidden>""" + t["none"] + """</p>"""
    row = lambda name, ctl, hint="", cls="": f'<div class="setrow{cls}"><div><b>{name}</b>{f"<small>{hint}</small>" if hint else ""}</div><div class="ctl">{ctl}</div></div>'
    group = lambda name, rows, hint="": f'<section class="setg"><h2>{name}</h2>{f"<p class=small>{hint}</p>" if hint else ""}<div class="setbox">{"".join(rows)}</div></section>'
    pick = lambda key, name, opts: (f'<div class="seg" role="group" aria-label="{name}">' + "".join(
        f'<button type="button" data-set="{key}" data-v="{v}" aria-pressed="false"{" class=wide" if v == "month" else ""}>{n}</button>' for v, n in opts) + "</div>")
    link = lambda key, val: (f'<button type="button" class="setrow go2" data-opengenres="{key}"><span><b>{GW[key]}</b></span>'
                             f'<span class="ctl"><span data-gval="{key}" data-zero="{val}">{val}</span><i aria-hidden="true">&rsaquo;</i></span></button>')
    country = (f'<select data-setcountry aria-label="{SET["country"]}"><option value="">{SET["auto"]}</option>'
               + "".join(f'<option value="{cc}">{e(n)}</option>' for cc, n in [(US[1], US[2])] + [(c[1], c[2]) for c in COUNTRIES]) + "</select>")
    account = (f'<div class="settings"><h1 class="h1 solo">{SET["title"]}</h1>' + acct
        + group(SET["g_gen"], [link("like", SET["all"]), link("ban", SET["none"])], f'<span data-genkeep="{GW["keep_in"]}">{GW["keep"]}</span>') + genre_box(items)
        + group(SET["g_view"], [
            row(UI["browse"], pick("sic-view", UI["browse"], (("grid", SET["posters"]), ("list", SET["rows"])))),
            row(UI["cal"], pick("sic-calview", UI["cal"], (("week", UI["week"]), ("month", UI["month"]))), cls=" wideonly"),
            row(UI["my"], pick("sic-myview", UI["my"], (("cal", "Calendar"), ("month", UI["month"]), ("list", "List")))),
            row(SET["country"], country, SET["country_hint"])], SET["view_hint"])
        + group(SET["g_list"], [
            row(SET["r_cal"], '<button type="button" data-calget>Get the calendar link</button>',
                "Every date of every title on your list, in Google Calendar, Apple Calendar or Outlook. It keeps itself up to date.")
            + """<div class="callinks pad" data-callinks hidden><p class="btns"><a data-calgoogle target="_blank" rel="noopener">Add to Google Calendar</a><a data-calwebcal>Add to Apple Calendar or Outlook</a>
      <button type="button" data-calcopy>Copy the link</button></p><p class="small">Anyone with this link can see your list, not change it.</p></div>""",
            row(SET["r_file"], '<button type="button" data-export>Save my list</button><label class="filebtn">Load a list<input type="file" accept="application/json,.json" data-import hidden></label>',
                "Not signed in? Then your list lives only in this browser. Save it as a file: then you do not lose it, and you can move it to another device."),
            row(SET["r_link"], f'<button type="button" data-mylink data-copied="{w["copied"]}" data-shared="{w["shared"]}">{w["link_btn"]}</button>', w["link_note"])])
        + '<p class="msg" role="status" data-msg></p>'
        + group(SET["g_priv"], [
            f'<div data-consent-row hidden>{row(SET["r_cookie"], f"""<button type="button" data-consent hidden>{SET["change"]}</button>""")}</div>',
            f'<a class="setrow go2" href="/about#privacy"><span><b>{SET["r_what"]}</b></span><span class="ctl"><i aria-hidden="true">&rsaquo;</i></span></a>'])
        + "</div>")
    return (page(f"My list | {NAME}", "Your series and films: on your list, seen, dropped and liked.", "/my", body, origin, index=False, name=UI["my"], cls="p-my"),
            page(f"{SET["title"]} | {NAME}", SET["desc"], "/account", account, origin, index=False, name=SET["title"], back="/my"))


def newsletter(origin):
    w = {k: e(v) for k, v in NEWS.items()}
    body = f"""<article class="prose nl"><h1>{w['h1']}</h1>
<p>{w['lead']}</p>
<p class="msg" role="status" data-nlmsg data-on="{w['on']}" data-bad="{w['bad']}" data-sent="{w['sent']}" data-fail="{MAILFAIL}" data-off="{w['off']}"></p>
<form class="mailform" data-news><input type="email" name="email" required autocomplete="email" placeholder="you@example.com" aria-label="{w['label']}">
  <button type="submit" class="go">{w['btn']}</button></form>
<div class="keep take" data-offbox hidden><p>{w['offq']}</p><p class="btns"><button type="button" class="go" data-offyes>{w['offbtn']}</button></p></div>
<p class="small">{w['promise']} <a href="/about#privacy">Privacy</a></p>
</article>"""
    return page(f"Newsletter | {NAME}", NEWS["lead"], "/newsletter", body, origin, name="Newsletter", back="/")


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f: f.write(text)


# What changes every night without a change of the page's content: the trend (its section, chips, the Trend fact, the
# sort key) and the JSON-LD. A moved date, new words, a new title in a list: a change.
NOISE = re.compile(r'<meta property="og:image[^>]*>|<section class="interest".*?</section>|<script type="application/ld\+json">.*?</script>|<b class="tr"[^>]*>.*?</b>'
                   r'|data-score="[^"]*"|<a class="sc trend".*?</a>|<dt>Trend</dt><dd>.*?</dd>|<a class="tophero".*?</a>', re.S)


def recipes(items, hubs):
    """The share cards of the titles and the topics, for tools/media.mjs: a wide picture (still), else the poster, else none."""
    credit = lambda u: "Picture: TVmaze" if "tvmaze.com" in u else "Picture: TMDB"
    out = []
    for t in items:
        ev, back = key_event(t), t.get("backdrop")
        art = back or (t["poster"] or "").replace("/medium_portrait/", "/original_untouched/").replace("/w342/", "/w500/")
        if not art: continue
        d = dt.date.fromisoformat(ev["date"])
        out.append({"page": t["path"], "template": "still" if back else "poster", "pic": art,
                    "fields": {"title": t["title"], "tag": ev["label"], "date": f"{d:%b} {d.day}, {d.year}", "credit": credit(art)}})
    for h in hubs:
        if art := wide_pic(t for t, _ in h["evs"]):
            out.append({"page": h["path"], "template": "still", "pic": art, "fields": {"title": h["h1"], "credit": credit(art)}})
    return out


def changed(seen, url, html_text, today):
    """The sitemap's lastmod: the day the page last changed, not the day of the build (Google stops reading a lastmod
    that is always today). seen: {url: [hash, day]}, updated in place."""
    h = hashlib.sha1(NOISE.sub("", html_text).encode()).hexdigest()[:16]
    if seen.get(url, [None])[0] != h: seen[url] = [h, today]
    return seen[url][1]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data"); ap.add_argument("out")
    ap.add_argument("--origin", default=os.environ.get("SIC_ORIGIN", "http://localhost"))
    ap.add_argument("--signals", help="tools/signals.py output; without it there is no Trending row")
    ap.add_argument("--lastmod", help="a JSON file (var/data/lastmod.json): each sitemap URL's content hash and the day it last changed")
    ap.add_argument("--archive", help="tools/archive.py output: titles that left the calendar keep their page (not in the calendar)")
    ap.add_argument("--library", required=True, help="tools/library.py output: the titles of the game and the episodes of every series")
    ap.add_argument("--recipes", help="write the share cards' recipes to this file and stop: nothing is built")
    ap.add_argument("--pages", help="with --recipes: write every page that Google may get to this file, for tools/google_pages.py")
    ap.add_argument("--google", help="tools/google_pages.py output: the pages Google may show; the others are noindex and not in the sitemap")
    ap.add_argument("--cards", help="tools/media.mjs sync output: the address of each page's share card")
    a = ap.parse_args()
    if a.cards and os.path.exists(a.cards): CARDS.update(json.load(open(a.cards)))
    LIB.update(json.load(open(a.library)))
    d = json.load(open(a.data))
    items, today = d["items"], dt.date.fromisoformat(d["generated"][:10])   # the snapshot's day, never the clock
    TODAY[0] = today
    if a.signals:
        SIG.update(json.load(open(a.signals)))
    # Empty dist/, never delete it: the dev server (wrangler dev) watches the folder and serves 404s for a new one.
    now = {t["id"] for t in items}
    old = [t for i, t in sorted(json.load(open(a.archive)).items()) if i not in now] if a.archive else []
    used = {t["path"] for t in items}
    for t in old:   # another title has this address now (two films called Hunger): the archived one takes its id
        if t["path"] in used: t["path"] += "-" + t["id"].split("-")[1]
        used.add(t["path"])
    since = (today - dt.timedelta(RECENT)).isoformat()   # older dates: only in the Calendar and on the title pages
    cal = [t | {"events": evs} for t in items if (evs := [ev for ev in t["events"] if ev["date"] >= since])]
    hubs = hub_list(cal, today)
    if a.recipes:
        write(a.recipes, json.dumps(recipes(items + old, hubs)))
        if a.pages:
            coming = lambda t: key_event(t)["date"] >= today.isoformat()
            write(a.pages, json.dumps([{"path": h["path"], "ok": True, "coming": False, "score": None} for h in hubs]
                  + [{"path": t["path"], "ok": bool(t["summary"]) and not thin(t), "coming": coming(t), "score": SIG.get(t["id"], {}).get("score")} for t in items + old]))
        return
    if not a.google: ap.error("--google is needed: without it no page would be in Google")
    GOOGLE.update(["/", "/radar"], json.load(open(a.google))["in"])   # Home and the Calendar: always (google_pages.py ALWAYS)
    os.makedirs(a.out, exist_ok=True)
    for n in os.listdir(a.out):
        x = os.path.join(a.out, n)
        shutil.rmtree(x) if os.path.isdir(x) and not os.path.islink(x) else os.remove(x)
    src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "site")
    shutil.copytree(src, a.out, ignore=shutil.ignore_patterns("_*"), dirs_exist_ok=True)   # _<name>.html: a body for a page below
    body = lambda n: open(os.path.join(src, n)).read()
    write(f"{a.out}/about.html", page(f"About | {NAME}", "How Track It Yourself is made, its sources and what it keeps.", "/about", body("_about.html"), a.origin, name="About", back="/"))
    write(f"{a.out}/404.html", page(f"Not found | {NAME}", "This page is not on the calendar.", "/404", body("_404.html"), a.origin, index=False, name="Not found", back="/"))
    set_alternates(hubs)
    write(f"{a.out}/browse.html", discover(cal, today, a.origin, hubs))
    write(f"{a.out}/index.html", overview(cal, today, a.origin, hubs))
    write(f"{a.out}/data/home.json", json.dumps({"slides": slides(cal), "rails": RAILS}, separators=(",", ":")))
    write(f"{a.out}/radar.html", radar(items, today, a.origin))
    write(f"{a.out}/_redirects", "/search / 301\n/overview / 301\n")   # the old search view, and Home's address before 2026-12-22 (app.js sends an old filter link on / to /browse)
    for h in hubs:
        write(f"{a.out}{h['path']}.html", hub_page(h, hubs, today, a.origin))
    for n, text in zip(("my", "account"), my(a.origin, cal)): write(f"{a.out}/{n}.html", text)
    write(f"{a.out}/newsletter.html", newsletter(a.origin))
    write(f"{a.out}/game.html", game(a.origin))
    write(f"{a.out}/show.html", show_shell(a.origin, "tv"))
    write(f"{a.out}/film.html", show_shell(a.origin, "movie"))
    write_library(a.out)
    kinds = {}
    for t in items + old: kinds.setdefault(norm_title(t["title"]), set()).add(t["kind"])
    TWINS.update(n for n, k in kinds.items() if len(k) > 1)
    for t in items + old:   # an archived title: its page; never a calendar row
        write(f"{a.out}{t['path']}.html", title_page(t, items, a.origin, hubs))
    lite = [{k: t[k] for k in ("id", "kind", "title", "path", "genres", "network", "rank")}
            | {"pic": pic(t), "where": where(t), "events": [lite_ev(ev) for ev in t["events"]]} for t in items]
    write(f"{a.out}/data/list.json", json.dumps({"generated": d["generated"], "items": lite}, separators=(",", ":")))
    # My list's Seen, Dropped and Liked tabs: every title with a page, the archived ones too (they left list.json)
    write(f"{a.out}/data/all.json", json.dumps({t["id"]: [t["title"], t["path"], pic(t)] for t in items + old}, separators=(",", ":")))
    urls = [u for u in ["/", "/radar"] + [h["path"] for h in hubs] + [t["path"] for t in items + old] if u in GOOGLE]
    seen = json.load(open(a.lastmod)) if a.lastmod and os.path.exists(a.lastmod) else {}
    mod = {u: changed(seen, u, open(f"{a.out}{u if u != '/' else '/index'}.html").read(), today.isoformat()) for u in urls}
    if a.lastmod:
        write(a.lastmod, json.dumps(seen, separators=(",", ":")))
    write(f"{a.out}/sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + "".join(f"<url><loc>{e(a.origin.rstrip('/') + u)}</loc><lastmod>{mod[u]}</lastmod></url>\n" for u in urls) + "</urlset>\n")
    write(f"{a.out}/robots.txt", f"User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: {a.origin.rstrip('/')}/sitemap.xml\n")
    print(f"built {a.out}: {len(hubs)} topic pages, {len(items) + len(old)} title pages ({len(old)} archived), data from {d['generated']}", file=sys.stderr)


if __name__ == "__main__":
    main()
