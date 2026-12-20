# Track It Yourself

One calendar of release dates for new series and films: season premieres, new series, cinema dates and digital
dates for the next four months. US dates for everyone (mate, 2026-12-19): in English-speaking countries they are
mostly the same or close (the header of `tools/fetch.py` has the numbers). Free, open source, no account, no ads. Star a title to keep it on your list (in your browser; save and load it as a file). "Request a feature"
opens the shared Prompt It Yourself form with three questions: what, why, and would it make you a supporter.

It is a proof of concept. The question it answers: **do people come, come back, and star titles?** (see "Burn").
A login, alerts and game releases come only if the answer is yes.

## Sources

| Source | Gives | Terms |
|---|---|---|
| [TVmaze API](https://www.tvmaze.com/api) | series: premiere dates on US broadcast and streaming, network, summary, poster, weight | CC BY-SA 4.0, any use, credit and link back |
| [TMDB API](https://developer.themoviedb.org/) | films: US cinema and digital dates (else GB, CA), summary, poster, score + votes, trailer | non-commercial, TMDB logo + notice on /about, keep data at most 6 months |
| JustWatch, through TMDB | where to watch in the US | must credit JustWatch (every page footer, every "Where to watch") |

Never in the data path: IMDb data (its licence forbids a public database), releases.com or any scraped site.
**TMDB data never goes into git**: `var/` is gitignored, and the nightly fetch replaces it (the 6-month rule).

The Prompt It Yourself promotion (a strip above the bar, one row in the calendar, the footer link) is mate's
decision (2026-12-19): if TMDB asks about it, they contact mate.

## Trending

`tools/signals.py` (its header has the score and every rule): Wikipedia page views through Wikidata (CC0, free), TMDB
trending, and SerpApi: Google Trends "Trending Now" + Yahoo trends daily (2 credits), Google News links + TikTok plays
for the top 20 once per ISO week (cached in `var/signals/`, about 40 credits). Every SerpApi call is a line in
`var/serpapi-log.jsonl`. We show our own result only: the "Trending" row and marks, Wikipedia views (CC0), news as links
out. Never Google's words, numbers or pictures (SerpApi terms), never a YouTube number in the score (YouTube policy).
No Reddit (its API needs an agreement).

## Interest score and archive

Each title page has an Interest section: our score (0-100) and rank, a graph of 14 days of Wikipedia views (SVG made by
the build, no script), and the points of each input (`parts` in signals.json; /about#interest explains it).
`tools/archive.py` keeps every title ever in a snapshot (`var/data/archive.json`, 180 days after it was last seen: the
TMDB cache limit). A title that left the calendar keeps its page and its sitemap line, so a found page never turns 404.

## Topic pages and SEO

`tools/build.py` makes a topic page wherever the data has 5 titles or more (`hub_list`): intent pages (`/this-week`,
`/next-week`, `/movies/in-theaters`, `/movies/streaming`, `/series/new`, `/series/returning`, `/most-anticipated`), one
per month (`/releases/<month-year>`), per US streaming service (`/streaming/<service>`) and per genre (`/genre/<genre>`).
Each has its own h1, an intro from the data, ItemList and breadcrumb JSON-LD, and links to the others; a title page links
to its topic pages. `tools/seo_check.py dist` checks every page (title <= 60, description 50-160, one h1, canonical,
JSON-LD, internal links, alt, sitemap, no duplicates); the nightly run stops on a fault. /my and /404 are noindex.

## Logo and brand

`node tools/logo.mjs` draws the logo: S|C on the Prompt It Yourself tile, with PIY's own geometry (promptityourself-web
`src/data/logo-mark.ts`): the amber gradient, the nose bar and the smile; the eyes S and C in PIY's font, scale, baseline
and eye points. It writes `site/img/icon.svg`, `site/favicon.ico`, `site/apple-touch-icon.png`, `site/img/icon-192|512.png`.
`tools/brand_check.py` checks our words against brand.json `words.never` (no em or en dash, no "safe", the name in full);
the nightly run stops on a fault.

## Nightly release

`tools/refresh.sh` (deploy/seeitcoming-refresh.timer, 05:30 UTC): fetch -> snapshot `var/snapshots/<day>.json` (7 kept)
-> `tools/check.py` against the last one (stops on 30% of titles gone) -> archive -> signals -> build -> tests -> deploy (skipped
until the domain). The build is deterministic: same snapshot + signals + code = same `dist/` ("today" is the snapshot's
day). Every run pings ciu.mergodon.com, project `piy-seeitcoming`, check `refresh`, with its exit code and log tail
(keys: `td-sops/apps/piy-seeitcoming.enc.env`). Log of the last run: `var/refresh.log`.

## Layout

- `tools/fetch.py` - TVmaze + TMDB -> `var/data/releases.json`. Its header says what is kept and its checks.
- `tools/signals.py` - trending signals -> `var/data/signals.json`; `tools/check.py` - the snapshot check; `tools/refresh.sh` - the nightly run.
- `tools/build.py` - `var/data/releases.json` (+ signals) + `site/` -> `dist/`: the calendar, one page per title, `/my`, `/about`, sitemap.
- `site/` - hand-written files: `app.js` (stars, filters, countdowns, the strip, the counts), `style.css`, pictures;
  `_about.html` and `_404.html` are page bodies that `build.py` wraps.
- `worker/index.js` - Cloudflare Worker: `dist/` as static files + `/api/watch` and `/api/hit` (D1). The header is the API.
- `tests/site.spec.js` - Playwright on laptop, iPhone and Android.
- `deploy/seeitcoming-web.service` - the dev server (`wrangler dev`, local D1) on devproxy port 11011.

## Run it

```sh
npm ci && npx playwright install chromium webkit
TMDB_API_KEY=$(sops -d --extract '["TMDB_API_KEY"]' ~/projects/td-sops/apps/viskyfamily-mediatracker.enc.env) \
  python3 -I tools/fetch.py var/data/releases.json      # about 2 minutes
tools/refresh.sh                                         # or all of it at once: fetch, check, signals, build, tests
python3 -I tools/build.py var/data/releases.json dist --signals var/data/signals.json --origin http://192.168.172.11:11011
npm test
tools/stats.sh                                           # the burn numbers (local D1)
```

The TMDB key is the one of `viskyfamily-mediatracker` (one TMDB account), read from its app env, never copied.

## Burn

What the Worker counts (no IP, no cookie, nothing that names a person; /about "Privacy" says the same):

- `hit`: views per day and path, and `back`: views from a browser first seen on an earlier day.
- `watch`: one row per browser and starred title.

`tools/stats.sh [--remote]` prints them. Read them after 4 to 6 weeks live: returning views and stars per browser
say more than views.

## Deploy

Not live yet: it needs a domain. The first deploy then: create the D1 database and put its id in `wrangler.jsonc`, add
the domain routes, `wrangler deploy`, a ciu check, and register the site in `promptityourself-web` `words.projects`
(the shared report form refuses an unknown origin).
