# See It Coming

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

## Layout

- `tools/fetch.py` - TVmaze + TMDB -> `var/data/releases.json`. Its header says what is kept and its checks.
- `tools/build.py` - `var/data/releases.json` + `site/` -> `dist/`: the calendar, one page per title, `/my`, `/about`, sitemap.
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
python3 -I tools/build.py var/data/releases.json dist --origin http://192.168.172.11:11011
systemctl --user restart seeitcoming-web                 # http://192.168.172.11:11011/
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
