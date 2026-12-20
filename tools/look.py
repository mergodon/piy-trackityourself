#!/usr/bin/env python3
"""The design picker for mate: real pages of the last build, each design choice a switch, a phone or a desktop frame.

    python3 -I tools/look.py <out dir>      # after `npm run build`; writes <out>/report.html, its logos, fonts and pictures

mate (2026-12-20): "work on a consistent design, create me a template editor to help you select the correct setup". The page
shows Discover, Overview and one title page as they are built tonight (no script of the site, no visit counted), and
changes them with CSS and a little script in the page itself. Nothing here goes to the site: mate picks, copies his
choice, and the picked variant is built into the site for real; the others are dropped.
"""
import datetime as dt, json, os, re, shutil, subprocess, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "tools"))
import build  # noqa: E402  (row(), key_event(), the same cards as the site)

TITLE = "/movie/avengers-doomsday"
PIY_STRIP = ('<div class="piy-strip"><a href="#"><img src="img/piy-tile.svg" alt="" width="22" height="22">'
             '<span>This site was prompted. Want to learn it for free? <b>Learn it &rarr;</b></span></a>'
             '<button type="button" aria-label="Close">&times;</button></div>')


def snapshot(path, css, extra=""):
    s = open(os.path.join(ROOT, "dist", (path.strip("/") or "index") + ".html")).read()
    s = re.sub(r"<script\b[^>]*>.*?</script>", "", s, flags=re.S)
    s = re.sub(r'<link rel="(?:preload|stylesheet|manifest|icon|apple-touch-icon|apple-touch-startup-image)"[^>]*>', "", s)
    s = s.replace("</head>", f"<style>{css}</style><style id=look></style></head>")
    s = s.replace('src="/img/', 'src="img/')
    s = s.replace('<header class="bar">', PIY_STRIP + '<header class="bar">', 1)
    return s.replace("</main>", extra + "</main>", 1)


def near_cards(items, t):
    """The title page's "Also coming that week" with the site's own poster card (variant b)."""
    first = t["events"][0]["date"]
    near = sorted((x for x in items if x is not t and any(abs((dt.date.fromisoformat(ev["date"]) - dt.date.fromisoformat(first)).days) <= 7
                                                          for ev in x["events"])), key=lambda x: -x["rank"])[:6]
    lis = "".join(build.row(x, build.key_event(x)) for x in near)
    return f'<section class="rail grid lk-nearb"><h2>Also coming that week</h2><ul class="list">{lis}</ul></section>'


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    d = json.load(open(os.path.join(ROOT, "var/data/releases.json")))
    build.SIG.update(json.load(open(os.path.join(ROOT, "var/data/signals.json"))))
    build.TODAY[0] = dt.date.fromisoformat(d["generated"][:10])
    t = next(x for x in d["items"] if x["path"] == TITLE)
    css = open(os.path.join(ROOT, "site/style.css")).read().replace("url(/fonts/", "url(fonts/")
    pages = {"Discover": snapshot("/", css), "Overview": snapshot("/overview", css),
             "Title page": snapshot(TITLE, css, near_cards(d["items"], t))}
    for sub in ("fonts", "img"):
        shutil.copytree(os.path.join(ROOT, "site", sub), os.path.join(out, sub), dirs_exist_ok=True)
    shutil.copy(os.path.join(ROOT, "tools/brand-src/hall-tall.jpg"), os.path.join(out, "img"))   # the "film" poster of Prompt It Yourself
    subprocess.run(["node", os.path.join(ROOT, "tools/logo.mjs"), "--preview", os.path.join(out, "logos")], check=True)
    page = open(os.path.join(ROOT, "tools/look.html")).read()
    page = page.replace("/*PAGES*/null", json.dumps(pages).replace("</", "<\\/")).replace("/*TODAY*/null", json.dumps(d["generated"][:10]))
    open(os.path.join(out, "report.html"), "w").write(page)
    print(f"look: {out}/report.html, {len(pages)} pages, {sum(map(len, pages.values())) // 1024} KB")


if __name__ == "__main__":
    main()
