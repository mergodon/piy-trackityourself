# Track It Yourself

https://trackityourself.com: one calendar of release dates for new series and films: season premieres, new series, cinema dates and digital
dates for the next four months. US dates for everyone (mate, 2026-12-19): in English-speaking countries they are
mostly the same or close (the header of `tools/fetch.py` has the numbers). Free, open source, no ads, an account only if you want one. Star a title to keep it on your list (in your browser, or in your account; save and load it as a file); mark it Watching, Seen it or Dropped, and give it a heart. "Request a feature"
opens the shared Prompt It Yourself form with three questions: what, why, and would it make you a supporter.

It is a proof of concept. The question it answers: **do people come, come back, and star titles?** (see "Burn").
Alerts and game releases come only if the answer is yes. The sign-in, the statuses and the monthly newsletter came first (mate, 2026-12-21: "minimal").

## Sources

| Source | Gives | Terms |
|---|---|---|
| [TVmaze API](https://www.tvmaze.com/api) | series: premiere dates on US broadcast and streaming, network, summary, poster, weight; the new season's episode guide and the recap of the season before (episode summaries, credited and linked under each) | CC BY-SA 4.0, any use, credit and link back |
| [TMDB API](https://developer.themoviedb.org/) | films: US cinema and digital dates (else GB, CA), summary, poster, score + votes, trailer; series (found by TVmaze's IMDb or TheTVDB id): the new season's trailer | non-commercial, TMDB logo + notice on /about, keep data at most 6 months |
| JustWatch, through TMDB | where to watch in the US, the UK, Canada, Australia and Ireland (fetch.py `WATCH`) | must credit JustWatch (every page footer, every "Where to watch") |
| [Wikidata](https://www.wikidata.org/) | the Wikipedia article of a title; director, creator, based on, follows (title page) | CC0, any use; credited on /about |
| [Trakt API](https://trakt.tv/docs) | a score input only: list counts (anticipated) and watchers (trending) | any use; the credit sentence on /about; call the result our own score and name Trakt where it is explained; `TRAKT_CLIENT_ID` in td-sops `apps/piy-trackityourself.enc.env`; an app unused for 30 days is deleted by Trakt |

Never in the data path: IMDb data (its licence forbids a public database), releases.com or any scraped site.
**TMDB data never goes into git**: `var/` is gitignored, and the nightly fetch replaces it (the 6-month rule).

The Prompt It Yourself promotion (a strip above the bar, one row in the calendar, the footer link) is mate's
decision (2026-12-19): if TMDB asks about it, they contact mate.

## Trending

`tools/signals.py` (its header has the score and every rule): Wikipedia page views through Wikidata (CC0, free), TMDB
trending, Trakt anticipated + trending (free, about 30 calls a night), and SerpApi: Google Trends "Trending Now" + Yahoo trends daily (2 credits), Google News links + TikTok plays
for the top 20 once per ISO week (cached in `var/signals/`, about 40 credits). Every SerpApi call is a line in
`var/serpapi-log.jsonl`. We show our own result only: the "Trending" row and marks, Wikipedia views (CC0), news as links
out. Never Google's words, numbers or pictures (SerpApi terms), never a YouTube number in the score (YouTube policy).
No Reddit (its API needs an agreement).

## Interest score and archive

Each title page has an Interest section: our score (0-100) and rank, a graph of 14 days of Wikipedia views (SVG made by
the build, no script), and the points of each input; never a Trakt number on its own (`parts` in signals.json; /about#interest explains it).
`tools/archive.py` keeps every title ever in a snapshot (`var/data/archive.json`, 180 days after it was last seen: the
TMDB cache limit). A title that left the calendar keeps its page, so a found page never turns 404.

## The views

Four tabs (a phone: at the bottom; a laptop: in the bar). A title page keeps the tab it was opened from lit; a topic page is part of Browse.

- **Home**, `/`, the page the domain opens (mate, 2026-12-22): the 10 best trending titles as a picture that changes by itself, "Your genres", then one row of posters per topic (Trending now, this week, next week, in
  theaters, streaming, new series, new seasons, just out).
- **Calendar**, `/radar`: a section per day from 90 days back (`fetch.py --days-back 90`) to four months ahead, open at Today;
  the week strip on top leads and follows (app.js `weekStrip`); a month with nothing left says so. A laptop also has a month grid
  (`monthGrid`). My list's calendar is the same two parts, with the visitor's own titles.
- **Browse**, `/browse`: every title of the last week and the next four months. Order: Top (one list, the
  best trending first; the default), Trend (the date groups, the best trending first inside each) or Date. Filters: kind, my
  list, release, service, genre; posters or rows. Topic pages have the same filters. Without a script: the same titles by date.
- **My list**, `/my`; **Settings**, `/account` (the gear): the sign-in, the genres, how pages open, the calendar link, the copy of the list, privacy. Signed in, the account keeps the genres, country, views and filters too (D1 table `prefs`, `POST /api/me/prefs`; the account wins at a sign-in, and gets what it does not have from the browser). An account is optional: a note on Home and My list says so to a visitor with a list or genres, until "No thanks". The browser also keeps the last view of each page, the filters per page, the open tab of My list and the country (head of `site/app.js`).
- The search popup (the bar's search button, or "/"): every title, as you type, a typo or two forgiven (each word: its
  start, inside a word, or 1 edit, 2 for long words). `/?q=` opens it; the old `/search` and `/overview` are a 301 to `/`; an old filter link on `/` goes to `/browse` (app.js).

**Your genres** (mate, 2026-12-22): the visitor chooses the genres Home shows (none = all) and bans genres. A banned title is hidden on
every page and in the search, but not on My list, its own page or its genre's page. Set on Home or in the Settings; kept in this browser (`sic-genres`) and, signed in, in the
account. The rule is `build.py` GENRE_JS (CSS, before the first paint); Home refills its rows from `/data/home.json`.

A title page has one score row (Trend out of 100, the TMDB or TVmaze score out of 10) and an action bar (`build.py actions`).
The filter panel, "Your genres" and "More" slide up in Ionic's `ion-modal`: `site/ionic.js`, made by `tools/ionic.mjs`, loaded at
the first tap only. Nothing else uses Ionic: the pages, the tabs and the dialogs are our own HTML and CSS.

The filters live in the address (`/browse?kind=movie&rel=cinema,digital&svc=netflix,hulu&gen=drama&sort=trend`): OR inside
one filter, AND between filters; never in the browser,
so a reload, Back or a shared link shows the same list; a value the page does not know is ignored. Every poster shows
its date and its trend rating (the interest score below, 0-100; no chip at 0).

## Topic pages and SEO

`tools/build.py` makes a topic page wherever the data has 5 titles or more (`hub_list`): intent pages (`/this-week`,
`/next-week`, `/movies/in-theaters`, `/movies/streaming`, `/series/new`, `/series/returning`, `/most-anticipated`), one
per month (`/releases/<month-year>`), per US streaming service (`/streaming/<service>`) and per genre (`/genre/<genre>`).
Country pages (`/uk`, `/ca`, `/au`, `/ie`, and `/<country>/streaming/<service>`; build.py `COUNTRIES`, `C_SERVICES`) list only what is true there: a film's own dates in that country (TMDB), a series that comes out worldwide (TVmaze, no country). A title page's "Where to watch" box has every country; it says only yes ("Is X on Netflix in the UK?"), never no. Each has its own h1, an intro from the data, ItemList and breadcrumb JSON-LD, and links to the others; a title page links
to its topic pages. `tools/seo_check.py dist` checks every page (title <= 60, description 50-160, one h1, canonical,
JSON-LD, internal links, alt, sitemap, no duplicates); the nightly run stops on a fault. 

**What Google gets** (mate, 2026-12-27: "pages always with reason"): only the pages in `var/data/google.json`, with Home and the
Calendar. All others stay for the visitors, noindex and out of the sitemap. `tools/google_pages.py` picks them each night (its
head has the rule and the numbers): at most 3 new ones, first by Google searches, then by trend; one that Google does not show
in 28 days leaves. Its log line in `var/refresh.log` says what came in or left, and why. `tests/test_google_pages.py` tests the rule.
A title page starts with its answer: one line that says when it is out (`build.py answer`).

## Scores, episodes, the game

**Scores** (mate, 2026-12-23): four, each answers one question, never mixed into one number. Trend (0 to 100, ours: how many people
look at it now); the public score (0 to 10: TMDB for films, TVmaze for series and each episode); the visitor's own stars (1 to 5: a
film, a series, a season; an episode has a heart, no stars); the match (what the visitor will like: only orders the game's titles and
its "Coming soon, for you"). Seen is a fact, not a score.

**Episodes**: one fact is kept, which episodes a visitor saw (`worker/account.js` TRACK, `site/app.js` drawEps); the status, "8 of 14" and
"Next for you" come from it. "Seen it" on a series = every episode out that day; when a new season comes after that day, the series is back
on My list, in the calendar feed and in the newsletter's own dates (`LISTED`). Specials do not count. Signed out, stars and episodes never
leave the browser; a sign-in takes them into the account.

**The game** (`/game`, `site/game.js`): marks what a visitor has seen, nine posters at a time or one by one with stars. A swipe
always goes to the next or the previous card. The next title is a guess from the visitor's own marks only (genre, years, film series),
fame first. On the nine (mate, 2026-12-23) the posters are clean, with one row under them. The first tap opens a poster large: the stars,
Not for me, On my list, and for a series how far (all, dropped in a season, the episodes). After that, one tap gives the last answer
again; a tap on a poster that has an answer opens it, and what is chosen there is the new last answer. "Open large" in the row turns the
quick tap off. The last answer lives until the page is left. The next nine: three close to what was just marked, three of its year,
three at random, shuffled. After a page with an answer, the others on it count as not seen. `tools/library.py` makes its list (the best known 25 films and 12 series of each year since 1980, TMDB) and the episodes of every
series (TVmaze) into `var/data/library.json`, its own cache: each night only the series that changed are read again.

## Logo and brand

**Share pictures** (`og:image`): every page has its own card, 1200 x 630 (mate's picks, 2026-12-23). The site: the orange seat
(`tools/media/seat.mjs`). A title: its wide picture, name, date and our logo (`still.mjs`); with only a poster: `poster.mjs`. A
topic: the wide picture of its best trending title. A card is a recipe; the same recipe gives the same address, so each one can
be drawn again. `tools/build.py --recipes` writes tonight's, `node tools/media.mjs sync` draws the new ones into the R2 bucket
`trackityourself-media` (https://media.trackityourself.com), `tools/build.py --cards` puts the addresses in the pages. A
card that cannot be made: the page shares the plain picture. `node tools/media.mjs draw <folder>` only draws. The pictures of
studios are in the bucket, never in git; each card names its source (TMDB, TVmaze) and none is kept longer than TMDB's 6 months.

`node tools/logo.mjs` draws the logo: the t of our name and the orange dot that ends it (mate's pick, 2026-12-23), from the site's
own font. It writes `site/img/icon.svg`, `site/favicon.ico`, `site/apple-touch-icon.png`, `site/img/icon-192|512.png`; then
`node tools/brand.mjs` (the start screens) and `node tools/media.mjs draw site/img` (`og.jpg`).
`tools/brand_check.py` checks our words against brand.json `words.never` (no em or en dash, no "safe", the name in full);
the nightly run stops on a fault.

## Nightly release

`tools/refresh.sh` (deploy/trackityourself-refresh.timer, 05:30 UTC): its header lists the steps; a step that fails stops the run before
the deploy. The build is deterministic: same snapshot + signals + code = same `dist/` ("today" is the snapshot's
day). Every run pings ciu.mergodon.com, project `piy-trackityourself`, check `refresh`, with its exit code and log tail
(keys: `td-sops/apps/piy-trackityourself.enc.env`). Log of the last run: `var/refresh.log`.

## Front end, back end, a phone app later

The front end is `site/` and the pages `tools/build.py` makes. The back end is `worker/` (list, statuses, sign-in, newsletter, the
calendar feed) and the nightly data. mate's plan (2026-12-22): a native Swift app later, on our own API, with none of the web's
Ionic. Keep that open: a rule about data (dates, scores, what is on a service) belongs in `tools/` or `worker/`, never only in
`site/app.js`. What such an app has today: `/data/list.json`, `/data/all.json` and `/api/*`. What it needs: issue "API for the Swift app".

## Layout

- `tools/fetch.py` - TVmaze + TMDB -> `var/data/releases.json`. Its header says what is kept and its checks. Each series
  premiere carries what TVmaze's episode list knows of its season (`season_facts`: episodes, all on day one or weekly, the last date) and its story (`season_story`: the episode guide, and the recap of the season before when half its episodes have a summary; build.py `story`, words from the writer #81).
- `tools/signals.py` - trending signals -> `var/data/signals.json`; `tools/check.py` - the snapshot check; `tools/refresh.sh` - the nightly run.
- `tools/catalogue.py` - the series people know (a score, a date to come or a weight of 50 on TVmaze: about 38,000) and every film with 100 votes on TMDB (about 24,000; mate, 2026-12-25) -> its own D1,
  `piy-trackityourself-catalogue`: the search finds it, `/show/<number>` or `/film/<number>` is its page,
  My list, the calendar feed and the newsletter take its dates (`worker/catalogue.js`). Our calendar stays new releases only.
- `tools/build.py` - `var/data/releases.json` (+ signals) + `site/` -> `dist/`: the calendar, one page per title, `/my`, `/about`, sitemap.
  The sitemap's lastmod is the day a page last changed (`var/data/lastmod.json`: a hash without the nightly trend numbers).
- `tools/look.py` - the design picker for mate: real pages of the last build with each design choice as a switch
  (`python3 -I tools/look.py ~/share/work/mer-piy-trackityourself/<day>_look`; the page itself is `tools/look.html`).
- `site/` - hand-written files (but `ionic.js`: `tools/ionic.mjs`): `app.js` (stars, statuses, filters, panels, week strip, month grid, the counts), `style.css`, pictures;
  `_about.html` and `_404.html` are page bodies that `build.py` wraps.
- `worker/index.js` - Cloudflare Worker: `dist/` as static files + the list, counts and calendar API (D1); `worker/account.js` -
  statuses, sign-in, newsletter, demo. Each file's header is its API.
- `tools/newsletter.py` - builds and sends the monthly issue (its header).
- `tests/*.spec.js` - Playwright on laptop, iPhone and Android (`site`, `account`, `app`).
- `deploy/trackityourself-web.service` - the dev server (`wrangler dev`, local D1) on devproxy port 11013.

## Run it

```sh
npm ci && npx playwright install chromium webkit
TMDB_API_KEY=$(sops -d --extract '["TMDB_API_KEY"]' ~/projects/td-sops/apps/viskyfamily-mediatracker.enc.env) \
  python3 -I tools/fetch.py var/data/releases.json      # about 2 minutes
tools/refresh.sh                                         # the whole nightly run: it DEPLOYS to the live site (its header)
npm run build                                            # dist/, which the dev server serves
npm test
SIC_URL=https://trackityourself.com \
  DEMO_KEY=$(sops -d --extract '["TIY_DEMO_KEY"]' ~/projects/td-sops/apps/piy-trackityourself.enc.env) npm test   # live; email tests skip
tools/stats.sh                                           # the burn numbers (local D1)
```

The TMDB key is the one of `viskyfamily-mediatracker` (one TMDB account), read from its app env, never copied.

## Burn

What the Worker counts (no IP, no cookie, nothing that names a person; /about "Privacy" says the same):

- `hit`: views per day and path, and `back`: views from a browser first seen on an earlier day.
- `watch`: one row per browser and starred title.

Our own visits and tests are not in these numbers (mate, 2026-12-23): the Worker knows our address from the secret `OWN_IP` (never in git;
`tools/own_ip.sh` sets it, each night before the deploy), sends no page view of it to `hit`, and keeps its browsers in `own`, which the public
"people wait for this" leaves out. A browser seen there once keeps `tiy-own` and is not counted anywhere else either, nor by Google.
`hit` before 2026-12-23 is mostly our tests.

`tools/stats.sh [--remote]` prints them. Read them after 4 to 6 weeks live: returning views and stars per browser
say more than views.

## Tracking (mergodon/piy-social#202)

Google Analytics `G-TJNFBRSH6T` (its own property) loads from `site/consent.js` only after a yes to the cookie question,
the same way as coachityourself.com; only on trackityourself.com, never on the dev server. The choice is kept in
localStorage `tiy-analytics`; "Cookie choice" in the footer asks again; /about#privacy says it. Every page's static head
has the Google and Bing site verification tags. Search Console (`sc-domain:trackityourself.com`): `tools/gsc.py`, read only, with piy-social's key (its header). The links to Prompt It Yourself carry `utm_source=trackityourself`
(the strip: `utm_content=home-tile`; the list card: `list`; the footer: `footer`), as brand.json's
`words.link` asks (one word, no ".com"). Our own visits: "Burn".

## Statuses, accounts, newsletter (mate, 2026-12-21)

The statuses follow the trackers people know (Simkl, Trakt, Letterboxd), kept small: want (the star), Watching (series only),
Seen it, Dropped, Not for me, Did not see (the game), and a heart apart from them. Want and Watching are on the list (the calendar, the feed, the public count);
Seen and Dropped take a title off it. My list has the tabs On my list, Seen, Dropped, Liked (`data/all.json`: archived titles too).
Not built on purpose: a dated diary, a collection, free tags.

An account is an email address attached to a voter id made by the server (`worker/account.js`, its head is the API). Sign-in is a
link by email (30 minutes, no password), as piy-learn-web does it; one cookie `tiy` (HttpOnly). The list was always kept per
voter id on the server, so a signed-in browser takes the account's id and every device reads the same rows; at a sign-in
the browser's own list joins the account. A link signs in by itself only in the browser that asked (the `tiy_n` nonce cookie);
in any other browser My list names the account and asks first, so nobody can sign you into their account with their link.
My list: download my data, sign out, delete (everything of the account goes). Unsubscribe deletes the address;
an unconfirmed one goes after 7 days (/about#privacy says how long each thing stays, and names Mergodon Pty Ltd, brand.json
siteRules).

The demo account (the how-to video, a quick look): `https://trackityourself.com/api/demo?k=<key>` signs in as
demo@trackityourself.com with a list made from tonight's data, new at each visit; never a newsletter. The key is the Worker
secret `DEMO_KEY`, its copy `TIY_DEMO_KEY` in td-sops `apps/piy-trackityourself.enc.env`.

Add to home screen: a footer button on every page (hidden in the installed app) opens the browser's own install box where
there is one (Chrome, Edge, Android), else the steps for the device (iPhone: Share, Add to Home Screen).

The newsletter: one email a month, double opt-in (`/newsletter`, or the unticked box at sign-in, where the link proves the
address), one-click unsubscribe (`List-Unsubscribe`). `tools/newsletter.py build YYYY-MM` makes the issue from our own data
and a preview on the share for mate; `send --test <email>`, then `send --approved` only after his yes to that issue. It
puts in the postal address (CAN-SPAM wants one) at each send, from brand.json `words.postal`, and keeps no copy; no address, no send.

Email: Cloudflare Email Service, binding `EMAIL`, from `hello@trackityourself.com`, replies to contact@promptityourself.com.
The domain was onboarded for sending through the API (`POST zones/<zone>/email/sending/subdomains {"name": ...}`): it added
the `cf-bounce` records. Tests: `.dev.vars` (gitignored) sets `TEST_MAIL=1` (an email goes to the `outbox` table, read by
`GET /api/test/outbox`) and a dev `ADMIN_KEY`. The live `ADMIN_KEY` is a Worker secret; its copy is `TIY_ADMIN_KEY` in
td-sops `apps/piy-trackityourself.enc.env`.

## Deploy

Live at https://trackityourself.com (Cloudflare zone on mergodon's account). `wrangler deploy` (the nightly run does it)
publishes `dist/` and the Worker `piy-trackityourself` on both custom domains (`wrangler.jsonc` routes), with the D1 database
`piy-trackityourself`. Set once in the zone, not in this repo: a redirect rule `www` -> the bare domain (301, keeps the path
and query), Always Use HTTPS, and no inbound mail (`v=spf1 -all`, DMARC `p=reject`, a null MX; sending goes through `cf-bounce`, above). Every name is
`trackityourself` (repo, Worker, D1, ciu project, systemd units, `utm_source`, the report form's `data-project`, the list
file's `app`). The old name was `seeitcoming`: a list file saved with it still loads.
