#!/usr/bin/env python3
"""The monthly newsletter: build an issue from the site's own data, show it to mate, send it only after his yes.

  python3 -I tools/newsletter.py build 2027-01          var/news/2027-01.json (subject, html, text) and a preview page on the
                                                        share (README.md + preview.html): the month's biggest series and films
  python3 -I tools/newsletter.py send 2027-01 --test <email>          one copy to one address (it need not be subscribed)
  python3 -I tools/newsletter.py send 2027-01 --approved              every confirmed subscriber, once each (the Worker's
                                                                      sent table), in batches of 40

send needs TIY_ADMIN_KEY in the environment (the Worker's ADMIN_KEY secret; td-sops apps/piy-trackityourself.enc.env):
  TIY_ADMIN_KEY=$(sops -d --extract '["TIY_ADMIN_KEY"]' ~/projects/td-sops/apps/piy-trackityourself.enc.env) python3 -I tools/newsletter.py send ...
--approved is mate's yes to this issue's words (README "Newsletter"), never a default. The postal address (US law, CAN-SPAM, wants one in every
such email) is read at each send from brand.json words.postal and never kept: the issue and the preview say {{postal}}. No address: no send.
The Worker fills {{mine}} / {{mine_text}} (the reader's own dates in the month, when signed in) and {{unsub}} per reader.
"""
import argparse, datetime as dt, html, json, os, sys, time, urllib.request

ORIGIN = "https://trackityourself.com"
BRAND = "https://promptityourself.com/api/brand.json"
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
e = html.escape


def month_name(issue):
    return dt.date.fromisoformat(issue + "-01").strftime("%B %Y")


def picks(items, issue, kind, n):
    rows = []
    for t in items:
        if t["kind"] != kind: continue
        ev = next((x for x in t["events"] if x["date"].startswith(issue)), None)
        if ev: rows.append((t, ev))
    rows.sort(key=lambda r: -r[0]["rank"])
    return sorted(rows[:n], key=lambda r: r[1]["date"])


def day(d):
    x = dt.date.fromisoformat(d)
    return f"{x.strftime('%b')} {x.day}"


def build(issue, data):
    items = json.load(open(data))["items"]
    series, films = picks(items, issue, "tv", 8), picks(items, issue, "movie", 8)
    if not series and not films: sys.exit(f"no dates in {issue} in {data}")
    name = month_name(issue)
    subject = f"Coming in {name.split()[0]}: the big series and films"
    intro = f"Here are the biggest series and films of {name}, with their dates. Tap a title for where to watch it."

    def block(h, rows):
        if not rows: return "", ""
        hh = (f'<h2 style="font-size:18px;margin:26px 0 10px">{e(h)}</h2>' + "".join(
            f'<table role="presentation" style="margin:0 0 12px;border-collapse:collapse"><tr>'
            + (f'<td style="width:54px;vertical-align:top;padding-right:12px"><img src="{e(t["pic"])}" width="54" alt="" style="border-radius:6px;display:block"></td>' if t["pic"] else "")
            + f'<td style="vertical-align:top;font-size:15px;line-height:1.45"><b style="color:#ff4d00">{e(day(ev["date"]))}</b><br>'
            f'<a href="{e(ORIGIN + t["path"])}" style="color:#f2f2f3;font-weight:800;text-decoration:none">{e(t["title"])}</a><br>'
            f'<span style="color:#a9a9b0">{e(ev["label"])}{" &middot; " + e(t["where"]) if t["where"] else ""}</span></td></tr></table>' for t, ev in rows))
        tt = h + "\n" + "\n".join(f'{day(ev["date"])}  {t["title"]}: {ev["label"]}{" (" + t["where"] + ")" if t["where"] else ""}  {ORIGIN}{t["path"]}' for t, ev in rows) + "\n"
        return hh, tt

    sh, st = block("Series", series)
    fh, ft = block("Films", films)
    foot = "You get this email because you subscribed at trackityourself.com. We never share or sell your address."
    body = f"""<!DOCTYPE html><html><body style="margin:0;background:#0b0b0c;font-family:Arial,Helvetica,sans-serif;color:#f2f2f3">
<div style="max-width:560px;margin:0 auto;padding:28px 22px">
<p style="font-weight:800;font-size:18px;margin:0 0 6px">Track It Yourself</p>
<p style="color:#a9a9b0;margin:0 0 22px">{e(name)}</p>
<p style="font-size:16px;line-height:1.5">{e(intro)}</p>
{{{{mine}}}}{sh}{fh}
<p style="margin:28px 0"><a href="{ORIGIN}/" style="background:#ff4d00;color:#0b0b0c;font-weight:800;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">See the whole calendar</a></p>
<p style="font-size:12.5px;line-height:1.5;color:#a9a9b0">{e(foot)} <a href="{{{{unsub}}}}" style="color:#a9a9b0">Unsubscribe</a><br>{{{{postal}}}}<br>
Series data from TVmaze, film data and pictures from TMDB, where to watch from JustWatch.</p>
</div></body></html>"""
    text = f"Track It Yourself, {name}\n\n{intro}\n\n{{{{mine_text}}}}\n{st}\n{ft}\nThe whole calendar: {ORIGIN}/\n\n{foot}\nUnsubscribe: {{{{unsub}}}}\n{{{{postal}}}}\n"
    os.makedirs(f"{ROOT}/var/news", exist_ok=True)
    out = f"{ROOT}/var/news/{issue}.json"
    json.dump({"issue": issue, "subject": subject, "html": body, "text": text}, open(out, "w"), indent=1)
    # The preview for mate: the work share (CLAUDE.md "Work-file review"), the latest only.
    share = os.path.expanduser(f"~/share/work/mer-piy-trackityourself/{dt.date.today()}_newsletter-{issue}")
    os.makedirs(share, exist_ok=True)
    sample = '<h2 style="font-size:18px;margin:26px 0 10px">From your list</h2><p style="color:#a9a9b0">(A signed-in reader sees their own dates of the month here.)</p>'
    open(f"{share}/preview.html", "w").write(body.replace("{{mine}}", sample).replace("{{unsub}}", "#").replace("{{postal}}", "[postal address]"))
    open(f"{share}/README.md", "w").write(f"# Newsletter {name}\n\nSubject: **{subject}**\n\n[The email as a reader sees it](preview.html)\n\n"
                                         f"Plain text version:\n\n```\n{text}```\n")
    print(f"{out}\n{share}/preview.html")


def call(key, body):
    req = urllib.request.Request(f"{ORIGIN}/api/admin/send", data=json.dumps(body).encode(), method="POST",
                                 headers={"content-type": "application/json", "x-admin-key": key, "user-agent": "trackityourself-newsletter"})
    return json.load(urllib.request.urlopen(req, timeout=120))


def with_postal(m):
    """The issue with the postal address in it: for this send only."""
    req = urllib.request.Request(BRAND, headers={"user-agent": "trackityourself-newsletter"})
    line = json.load(urllib.request.urlopen(req, timeout=30)).get("words", {}).get("postal", {}).get("line", "").strip()
    if not line: sys.exit("brand.json has no postal address: nothing sent")
    if any("{{postal}}" not in m[k] for k in ("html", "text")): sys.exit("this issue has no place for the postal address: build it again")
    return m | {"html": m["html"].replace("{{postal}}", e(line)), "text": m["text"].replace("{{postal}}", line)}


def send(issue, test, approved):
    key = os.environ.get("TIY_ADMIN_KEY") or sys.exit("TIY_ADMIN_KEY is not set (this file's head)")
    if not test and not approved: sys.exit("a send to all needs --approved: mate's yes to this issue")
    m = with_postal(json.load(open(f"{ROOT}/var/news/{issue}.json")))
    if test:
        print(call(key, m | {"test": test}))
        return
    while True:
        r = call(key, m)
        print(r, flush=True)
        if not r["left"]: break
        if not r["sent"]: sys.exit("nothing went out in the last batch: stopped (the Worker's log names the refusal code)")
        time.sleep(2)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["build", "send"]); ap.add_argument("issue", help="YYYY-MM")
    ap.add_argument("--data", default=f"{ROOT}/dist/data/list.json")
    ap.add_argument("--test", help="send one copy to this address"); ap.add_argument("--approved", action="store_true")
    a = ap.parse_args()
    try: dt.date.fromisoformat(a.issue + "-01")
    except ValueError: sys.exit("issue: YYYY-MM")
    build(a.issue, a.data) if a.what == "build" else send(a.issue, a.test, a.approved)
