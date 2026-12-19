# piy-seeitcoming

See It Coming: one calendar of new series (TVmaze) and films (TMDB). A proof of concept for "burn". README.md is the runbook.

- Data only from the sources in README "Sources". Never IMDb data, never a scraped site. TMDB data never goes into git.
- Every page credits TVmaze, TMDB and JustWatch; /about keeps the TMDB logo and its exact notice. A test checks both.
- Brand: promptityourself.com/api/brand.json (`words.never`, `siteRules`, `link`). The promotion is mate's call: keep it.
- Words a visitor reads come from the PIY writer (`writer` skill), not from you: `write` for new text, `check` for what exists.
- Visitor tracking (GA4, UTM, the numbers): ask mergodon/piy-social, which already runs GA4 for Prompt It Yourself.
- Every change a visitor can see: run `npm test` on the dev server (port 11011) first.

## Cross-repo
mergodon/viskyfamily-mediatracker (the fetch logic came from it; its TMDB key is read, never copied)
mergodon/promptityourself-web (brand, report form, words.projects)
mergodon/piy-writer-helper (the writer: site words; a team token is needed)
mergodon/piy-social (GA4, UTM links, the stats)
