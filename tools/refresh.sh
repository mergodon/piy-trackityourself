#!/bin/bash
# The nightly run (deploy/seeitcoming-refresh.timer). Each step must pass, or nothing is published:
#   1 fetch     TVmaze + TMDB -> var/snapshots/<day>.json (the last 7 kept: the diff and a rollback; TMDB allows 6 months)
#   2 check     tools/check.py against the snapshot before it
#   3 signals   tools/signals.py --serpapi weekly (2 SerpApi credits a day, news and TikTok once a week)
#   4 build     tools/build.py -> dist/ (the dev server serves it: http://192.168.172.11:11011/)
#   5 test      Playwright on the dev server, laptop + iPhone + Android
#   6 deploy    only when wrangler.jsonc names a real D1 database (README "Deploy"); until the domain: skipped
#   tools/refresh.sh [--no-serpapi]
# Every run pings ciu.mergodon.com (project piy-seeitcoming, check `refresh`, daily 05:30 UTC + 1 h grace) with its exit
# code and the last 10 kB of its log: a failure, or no run at all, shows in mate's morning email.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/share/mise/installs/node/lts/bin:$HOME/.local/bin:$HOME/bin:$PATH"
mkdir -p var
exec > >(tee var/refresh.log) 2>&1
CIU_PING_URL=$(sops -d --extract '["CIU_PING_URL"]' "$HOME/projects/td-sops/apps/piy-seeitcoming.enc.env")
ping() { local code=$?; sleep 1; tail -c 10000 var/refresh.log | curl -fsS -m 10 --retry 3 --data-binary @- "$CIU_PING_URL/$code" >/dev/null || true; }
trap ping EXIT
SERP=weekly; [ "${1:-}" = "--no-serpapi" ] && SERP=none
DAY=$(date -u +%F)
mkdir -p var/snapshots var/data
TMDB_API_KEY=$(sops -d --extract '["TMDB_API_KEY"]' "$HOME/projects/td-sops/apps/viskyfamily-mediatracker.enc.env"); export TMDB_API_KEY
if [ "$SERP" != none ]; then SERPAPI_API_KEY=$(td-pw get serpapi key </dev/null | tr -d '\n'); export SERPAPI_API_KEY; fi

echo "1 fetch"
python3 -I tools/fetch.py "var/snapshots/$DAY.json"
PREV=$(ls var/snapshots/*.json | grep -v "/$DAY.json" | sort | tail -1 || true)
echo "2 check ${PREV:-(first snapshot)}"
python3 -I tools/check.py "var/snapshots/$DAY.json" $PREV
cp "var/snapshots/$DAY.json" var/data/releases.json
python3 -I tools/archive.py var/data/releases.json var/data/archive.json   # released titles keep their page
ls var/snapshots/*.json | sort | head -n -7 | xargs -r rm --   # keep the newest 7
echo "3 signals ($SERP)"
python3 -I tools/signals.py var/data/releases.json var/data/signals.json --serpapi "$SERP"
echo "4 build"
python3 -I tools/build.py var/data/releases.json dist --signals var/data/signals.json --archive var/data/archive.json --origin "${SIC_ORIGIN:-http://192.168.172.11:11011}"
python3 -I tools/brand_check.py   # our words against the PIY brand rules
python3 -I tools/seo_check.py dist   # titles, descriptions, h1, canonical, JSON-LD, links, sitemap: a fault stops the release
echo "5 test"
npx playwright test --reporter=line
echo "6 deploy"
if grep -q '"database_id": "00000000-0000-0000-0000-000000000000"' wrangler.jsonc; then
  echo "skipped: no domain and no D1 database yet (README \"Deploy\")"
else
  npx wrangler deploy
fi
echo "done $DAY: $(wc -l < var/serpapi-log.jsonl 2>/dev/null || echo 0) SerpApi calls in the log"
