# piy-trackityourself

Track It Yourself, https://trackityourself.com (was "See It Coming", piy-seeitcoming): one calendar of new series (TVmaze) and films (TMDB). A proof of concept for "burn". README.md is the runbook.

- Data only from the sources in README "Sources". Never IMDb data, never a scraped site. TMDB data never goes into git.
- Every page credits TVmaze, TMDB and JustWatch; /about keeps the TMDB logo and its exact notice. A test checks both.
- Look: our own brand "Dot" (site/style.css head: black, white, the orange #ff4d00, Archivo served from /fonts); No capitals in headings. The logo is the t of our name and its orange dot (mate, 2026-12-23; tools/logo.mjs). Share pictures: our own cards in R2 (tools/media.mjs). Design choices: mate picks them in the picker (tools/look.py); his picks of 2026-12-20 are built in (2 posters a row on a phone, the date alone on the poster, the links at the bottom on a phone, the strip stays at the top). The Prompt It Yourself strip and card keep the PIY colours (--piy-*).
- App design, version 1 (mate, 2026-12-22): 4 tabs (Home at /, Calendar, Browse at /browse, My list), "Your genres" on Home (a banned genre is shown nowhere), Ionic for the slide-up panels only ("A is enough"). A native Swift app may come later, on our own API, without Ionic: README "Front end, back end".
- Scores (mate, 2026-12-23): Trend, public score, your stars (1 to 5; not on episodes), match: never mixed. Seen is kept per episode. The game (/game) finds what a visitor saw; its cards always swipe to the next and the previous one. Maps (years, people, ...) may come later. README "Scores, episodes, the game".
- Countries: US first; the UK, Canada, Australia and Ireland have pages (mate, 2026-12-20). A country page shows only what is true there; a "no" is never said (a missing JustWatch listing proves nothing).
- Words: promptityourself.com/api/brand.json (`words.never`, `siteRules`, `link`). The promotion is mate's call: keep it.
- Words a visitor reads come from the PIY writer (`writer` skill), not from you: `write` for new text, `check` for what exists.
- Visitor tracking (GA4, UTM, the numbers): ask mergodon/piy-social, which already runs GA4 for Prompt It Yourself.
- Every change a visitor can see: run `npm test` on the dev server (port 11013) first.

## Cross-repo
mergodon/viskyfamily-mediatracker (the fetch logic came from it; its TMDB key is read, never copied)
mergodon/promptityourself-web (brand, report form, words.projects)
mergodon/piy-writer-helper (the writer: site words; a team token is needed)
mergodon/piy-social (GA4, UTM links, the stats)
