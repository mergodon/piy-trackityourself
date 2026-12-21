#!/usr/bin/env python3
"""SEO checks over a built dist/: every rule a search engine cares about that we can check offline. Exit 1 on a fault.

    python3 -I tools/seo_check.py dist

Per page: one <title> (10-65 characters), a description (50-160), one <h1>, a canonical URL that is the page's own
path, valid JSON-LD, no broken internal link, an alt on every <img>. Over the site: no two pages with the same title
or description, every indexable page in the sitemap, no noindex page in it, hreflang sets that agree.
"""
import collections, html, json, os, re, sys

D = sys.argv[1]
faults, pages = [], {}
for root, _, files in os.walk(D):
    for f in files:
        if f.endswith(".html"):
            p = os.path.join(root, f)
            path = "/" + os.path.relpath(p, D)[:-5]
            path = "/" if path == "/index" else path
            pages[path] = open(p).read()


def one(rx, h):
    m = re.findall(rx, h, re.S)
    return html.unescape(m[0]).strip() if len(m) == 1 else None


sm = open(os.path.join(D, "sitemap.xml")).read()
in_sm = {re.sub(r"^https?://[^/]+", "", u) for u in re.findall(r"<loc>(.*?)</loc>", sm)}
titles, descs = collections.defaultdict(list), collections.defaultdict(list)
for path, h in sorted(pages.items()):
    bad = lambda m: faults.append(f"{path}: {m}")
    noindex = 'name="robots" content="noindex"' in h
    head = h.split("</head>")[0]   # an SVG <title> in the body is a tooltip, not the page title
    t = one(r"<title>(.*?)</title>", head)
    d = one(r'<meta name="description" content="(.*?)">', h)
    if not t or not 10 <= len(t) <= 60: bad(f"title {len(t or '')} chars: {t!r}")
    if not noindex and (not d or not 50 <= len(d) <= 160): bad(f"description {len(d or '')} chars")
    if h.count("<h1") != 1: bad(f"{h.count('<h1')} h1")
    c = one(r'<link rel="canonical" href="(.*?)">', h)
    if not c or re.sub(r"^https?://[^/]+", "", c) != path: bad(f"canonical {c}")
    for j in re.findall(r'<script type="application/ld\+json">(.*?)</script>', h, re.S):
        try: json.loads(j.replace("<\\/", "</"))
        except ValueError as x: bad(f"JSON-LD: {x}")
    for img in re.findall(r"<img\b[^>]*>", h):
        if " alt=" not in img: bad(f"img without alt: {img[:80]}")
    for href in re.findall(r'href="(/[^"#?]*)', h):
        if href.startswith(("/img/", "/style.css", "/app.js", "/data/", "/api/")): continue
        if (href.rstrip("/") or "/") not in pages and not os.path.isfile(os.path.join(D, href.lstrip("/"))): bad(f"broken link {href}")
    if noindex:
        if path in in_sm: bad("noindex page in the sitemap")
    else:
        if path not in in_sm and path != "/404": bad("not in the sitemap")
        titles[t].append(path); descs[d].append(path)
for k, v in list(titles.items()) + list(descs.items()):
    if len(v) > 1: faults.append(f"same title/description on {len(v)} pages: {v[:3]} {(k or "")[:60]!r}")
for u in in_sm - set(pages): faults.append(f"sitemap URL with no page: {u}")
# hreflang: each target is an indexable page that names the same set back (Google ignores a one-way pair)
alts = {path: sorted((l, re.sub(r"^https?://[^/]+", "", u) or "/") for l, u in re.findall(r'<link rel="alternate" hreflang="(.*?)" href="(.*?)">', h))
        for path, h in pages.items()}
for path, a in alts.items():
    if a and path not in {u for _, u in a}: faults.append(f"{path}: hreflang does not name itself")
    for _, u in a:
        if u not in pages or 'name="robots" content="noindex"' in pages[u]: faults.append(f"{path}: hreflang to {u}, not an indexable page")
        elif alts[u] != a: faults.append(f"{path}: hreflang not the same on {u}")
print(f"{len(pages)} pages, {len(in_sm)} in the sitemap, {len(faults)} faults")
for f in faults[:40]: print(" ", f)
sys.exit(1 if faults else 0)
