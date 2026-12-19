#!/usr/bin/env python3
"""Keep a title's page after the title leaves the calendar: a search engine that found the page must not get a 404.

    python3 -I tools/archive.py var/data/releases.json var/data/archive.json

The archive is {id: title} for every title of every snapshot so far, each with "last_seen" (the snapshot day it was
last in). A title in today's snapshot takes its new data. A title not seen for 180 days leaves the archive: TMDB lets
us keep its data for six months, no longer (README "Sources"). The archive is under var/, never in git (TMDB data).
"""
import datetime as dt, json, os, sys

KEEP_DAYS = 180

snap_path, out = sys.argv[1], sys.argv[2]
snap = json.load(open(snap_path))
day = snap["generated"][:10]
arc = json.load(open(out)) if os.path.exists(out) else {}
for t in snap["items"]:
    arc[t["id"]] = t | {"last_seen": day}
limit = (dt.date.fromisoformat(day) - dt.timedelta(KEEP_DAYS)).isoformat()
gone = [i for i, t in arc.items() if t["last_seen"] < limit]
for i in gone:
    del arc[i]
tmp = out + ".tmp"
json.dump(dict(sorted(arc.items())), open(tmp, "w"), ensure_ascii=False)
os.replace(tmp, out)
print(f"archive: {len(arc)} titles, {len(arc) - len(snap['items'])} only in the archive, {len(gone)} past {KEEP_DAYS} days removed", file=sys.stderr)
