#!/bin/sh
# The burn numbers (README "Burn"): views and returning views per day, and the most-starred titles.
#   tools/stats.sh            the dev server's local D1
#   tools/stats.sh --remote   the live D1 (needs the deploy token in the env, README "Deploy")
set -eu
cd "$(dirname "$0")/.."
where="${1:---local}"
q() { npx wrangler d1 execute piy-trackityourself "$where" --json --command "$1" | python3 -I -c '
import json, sys
rows = json.load(sys.stdin)[0]["results"]
if not rows: print("  (none)"); sys.exit()
keys = list(rows[0])
print("  " + " | ".join(keys))
for r in rows: print("  " + " | ".join(str(r[k]) for k in keys))'; }
echo "Views per day (back = from a browser first seen on an earlier day):"
q "select day, sum(views) views, sum(back) back, count(*) pages from hit group by day order by day desc limit 30"
echo "Most-starred titles:"
q "select id, count(*) stars from watch group by id order by stars desc limit 20"
echo "Browsers with a star, and stars per browser:"
q "select count(distinct voter) browsers, round(1.0 * count(*) / max(count(distinct voter), 1), 2) stars_each from watch"
