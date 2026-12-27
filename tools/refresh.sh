#!/bin/bash
# The nightly run (deploy/trackityourself-refresh.timer). Each step must pass, or nothing is published:
#   1 fetch     TVmaze + TMDB -> var/snapshots/<day>.json (the last 7 kept: the diff and a rollback; TMDB allows 6 months)
#   2 check     tools/check.py against the snapshot before it
#   3 signals   tools/signals.py --serpapi weekly (2 SerpApi credits a day, news and TikTok once a week)
#   4 build     tools/media.mjs (the new share cards, to R2), then tools/build.py -> dist/, for https://trackityourself.com (the dev server serves it too: http://192.168.172.11:11013/)
#               the pages Google may show: tools/google_pages.py (the others are noindex)
#   4b catalogue  tools/catalogue.py: the series people know (TVmaze), every film with 100 votes -> its own D1 (the search, /show/<number>, /film/<number>); a bad night keeps yesterday's
#   5 test      Playwright on the dev server, laptop + iPhone + Android (the server restarts first: a rebuilt dist/ 404s until then)
#   6 deploy    wrangler deploy: the live site
#   7 live      the live site serves today's data, its pages and the API (a fault fails the run: ciu alerts)
#   tools/refresh.sh [--no-serpapi]
# Every run pings ciu.mergodon.com (project piy-trackityourself, check `refresh`, daily 05:30 UTC + 1 h grace) with its exit
# code and the last 10 kB of its log: a failure, or no run at all, shows in mate's morning email.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/share/mise/installs/node/lts/bin:$HOME/.local/bin:$HOME/bin:$PATH"
mkdir -p var
exec > >(tee var/refresh.log) 2>&1
CIU_PING_URL=$(sops -d --extract '["CIU_PING_URL"]' "$HOME/projects/td-sops/apps/piy-trackityourself.enc.env")
ping() { local code=$?; sleep 1; tail -c 10000 var/refresh.log | curl -fsS -m 10 --retry 3 --data-binary @- "$CIU_PING_URL/$code" >/dev/null || true; }
trap ping EXIT
SERP=weekly; [ "${1:-}" = "--no-serpapi" ] && SERP=none
DAY=$(date -u +%F)
mkdir -p var/snapshots var/data
TMDB_API_KEY=$(sops -d --extract '["TMDB_API_KEY"]' "$HOME/projects/td-sops/apps/viskyfamily-mediatracker.enc.env"); export TMDB_API_KEY
TRAKT_CLIENT_ID=$(sops -d --extract '["TRAKT_CLIENT_ID"]' "$HOME/projects/td-sops/apps/piy-trackityourself.enc.env"); export TRAKT_CLIENT_ID
if [ "$SERP" != none ]; then SERPAPI_API_KEY=$(td-pw get serpapi key </dev/null | tr -d '\n'); export SERPAPI_API_KEY; fi

echo "1 fetch"
NEW="var/snapshots/$DAY.new"   # a snapshot only after the check: a broken one must not be what tomorrow is compared with
python3 -I tools/fetch.py "$NEW" --days-back 90   # the Radar: 90 days back
PREV=$(ls var/snapshots/*.json | grep -v "/$DAY.json" | sort | tail -1 || true)
echo "2 check ${PREV:-(first snapshot)}"
python3 -I tools/check.py "$NEW" $PREV
mv "$NEW" "var/snapshots/$DAY.json"
cp "var/snapshots/$DAY.json" var/data/releases.json
python3 -I tools/archive.py var/data/releases.json var/data/archive.json   # released titles keep their page
# the game's titles and the episodes: it is its own cache, so on a bad night yesterday's file stays
python3 -I tools/library.py var/data/library.json var/data/releases.json var/data/archive.json || { [ -s var/data/library.json ] && echo "library: yesterday's stays"; }
ls var/snapshots/*.json | sort | head -n -7 | xargs -r rm --   # keep the newest 7
echo "3 signals ($SERP)"
python3 -I tools/signals.py var/data/releases.json var/data/signals.json --serpapi "$SERP"
echo "4 build"
source <(grep -E '^export CLOUDFLARE_(API_TOKEN|ACCOUNT_ID)=' "$HOME/.secrets")   # systemd has no shell env: only these two
# the share cards first: the build puts in the address of each card that exists
python3 -I tools/build.py var/data/releases.json dist --signals var/data/signals.json --archive var/data/archive.json --library var/data/library.json --recipes var/data/cards.json --pages var/data/pages.json
CLOUDFLARE_API_TOKEN=$CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID=$CLOUDFLARE_ACCOUNT_ID node tools/media.mjs sync var/data/cards.json var/data/card-urls.json
# the pages Google may show: 3 new ones a night at most, each with a reason; Search Console down: yesterday's list stays
google() {
  sops -d --extract '["MWK_GSC_KEY"]' "$HOME/projects/td-sops/apps/mwk-social.enc.env" | python3 -I tools/gsc.py query sc-domain:trackityourself.com \
    "{\"startDate\":\"2026-12-17\",\"endDate\":\"$DAY\",\"dimensions\":[\"date\",\"page\"],\"rowLimit\":25000}" > var/data/gsc.json &&
  python3 -I tools/google_pages.py var/data/pages.json var/data/gsc.json var/data/google.json --day "$DAY"
}
google || { [ -s var/data/google.json ] && echo "google: yesterday's list stays"; }
python3 -I tools/build.py var/data/releases.json dist --signals var/data/signals.json --archive var/data/archive.json --library var/data/library.json --google var/data/google.json --lastmod var/data/lastmod.json --cards var/data/card-urls.json --origin "${SIC_ORIGIN:-https://trackityourself.com}"
python3 -I tools/brand_check.py   # our words against the PIY brand rules
python3 -I tools/seo_check.py dist   # titles, descriptions, h1, canonical, JSON-LD, links, sitemap: a fault stops the release
echo "4b catalogue"
catalogue() {   # the difference with the last night, to the live database and the dev server's; --done only when both have it
  python3 -I tools/catalogue.py var/data/catalogue.sqlite var/data/catalogue.sql &&
  CLOUDFLARE_API_TOKEN=$CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID=$CLOUDFLARE_ACCOUNT_ID npx wrangler d1 execute piy-trackityourself-catalogue --remote --yes --file var/data/catalogue.sql >/dev/null &&
  npx wrangler d1 execute piy-trackityourself-catalogue --local --yes --file var/data/catalogue.sql >/dev/null &&
  python3 -I tools/catalogue.py var/data/catalogue.sqlite var/data/catalogue.sql --done
}
catalogue || echo "catalogue: yesterday's stays"
echo "5 test"
systemctl --user restart trackityourself-web
for i in $(seq 30); do curl -fso /dev/null http://192.168.172.11:11013/data/list.json && break; sleep 2; done
npx playwright test --reporter=line
echo "6 deploy"
CLOUDFLARE_API_TOKEN=$CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID=$CLOUDFLARE_ACCOUNT_ID tools/own_ip.sh || echo "own address: not updated"
WRANGLER_HIDE_BANNER=true npx wrangler deploy
echo "7 live"
LIVE=https://trackityourself.com
for i in $(seq 10); do
  GEN=$(curl -fsS -m 20 "$LIVE/data/list.json" | python3 -I -c 'import json,sys; print(json.load(sys.stdin)["generated"][:10])' || true)
  [ "$GEN" = "$(python3 -I -c 'import json; print(json.load(open("var/data/releases.json"))["generated"][:10])')" ] && break; sleep 6
done
[ "$GEN" = "$(python3 -I -c 'import json; print(json.load(open("var/data/releases.json"))["generated"][:10])')" ] || { echo "live data is $GEN, not today's"; exit 1; }
for u in / /search /about /sitemap.xml "/api/watch?ids=movie-1"; do curl -fsS -m 20 -o /dev/null "$LIVE$u" || { echo "live $u failed"; exit 1; }; done
echo "live: data $GEN, pages and API answer"
echo "done $DAY: $(wc -l < var/serpapi-log.jsonl 2>/dev/null || echo 0) SerpApi calls in the log"
