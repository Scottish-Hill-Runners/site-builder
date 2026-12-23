# Race results build process

## External content repository workflow

This project can build from content stored in another repository.

- `CONTENT_ROOT` controls where content folders are read from.
- Supported content folders are `clubs`, `info`, `epics`, `news`, `championships`, and `races`.

Example workflow using a separate repository:

```sh
CONTENT_REPO=Scottish-Hill-Runners/contents
CONTENT_REF=main
npm run content:sync
npm run content:build
```

Validation against synced content:

```sh
npm run validate:results:content
```

## Map tile proxy

The map components can load OS raster tiles through the separate Cloudflare
Worker in `workers/os-tiles/`. Route and GPX maps can also load MapTiler
Terrain RGB tiles through it. This keeps both keys in Worker secrets rather
than exposing them to browsers. The Worker accepts only `GET` requests for
`Outdoor_3857` and Terrain RGB PNG tiles, validates coordinates, and applies a
shared approximate limit of 600 requests per IP address per minute per
Cloudflare location.
This is not a strict global quota or protection against distributed abuse.
Monitor Cloudflare, OS and MapTiler usage; the Workers Free request limit is
shared across the account. The Worker preserves upstream caching headers and
does not override them; check applicable licensing terms before changing caching.

### Deploy and switch over

1. Sign in to the correct Cloudflare account with Wrangler. From the project
   root, deploy the Worker with Wrangler 4.36 or later:

   ```sh
   npx wrangler@4 deploy --config workers/os-tiles/wrangler.jsonc
   ```

   The configured name is `shr-os-tiles`: check it does not already identify
   another Worker in the account before deploying. The rate-limit namespace
   must also be unique within the account unless sharing counters is intended.
   Each provider's endpoint returns 503 until its secret is set.
2. Set the Worker runtime secrets using Wrangler's secure interactive prompts:

   ```sh
   npx wrangler@4 secret put OS_MAPS_API_KEY --config workers/os-tiles/wrangler.jsonc
   npx wrangler@4 secret put MAPTILER_API_KEY --config workers/os-tiles/wrangler.jsonc
   ```

   Paste each key only into its prompt, never into a command, source file,
   build variable, chat or log. Runtime secrets are separate from build
   variables. Check provider-side key restrictions allow requests from the
   Worker; browser-origin restrictions may not work for server-side requests.
3. Visit the Worker's `workers.dev` URL followed by `/tiles/7/62/39.png` and
   confirm an image loads. Also test `/terrain/7/62/39.png` for MapTiler.
   Check Cloudflare logs and provider usage if either fails. Configure a custom
   domain separately if desired.
4. Set `NEXT_PUBLIC_OS_TILE_PROXY_URL` to the Worker's HTTPS origin, for
   example `https://your-worker.example`, in the site-builder's build
   environment. Set `NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL` to the same origin
   to enable proxied terrain. Use the appropriate production and preview
   values, then rebuild and deploy the public site. HTTP is accepted only for
   localhost development. Test calendar, race-route and GPX checkpoint maps.
5. Remove `NEXT_PUBLIC_OS_MAPS_API_KEY` and `NEXT_PUBLIC_MAPTILER_KEY` from all
   site-builder build environments and rebuild again. Until they are removed,
   Next.js may still embed the old keys in the public build even if the proxy
   is configured. Old deployments and browser caches can also contain them. Once the proxy
   works, rotate the exposed keys, update the Worker runtime secrets, and
   test the maps again. OS regeneration immediately invalidates the previous
   key and also changes the project secret; coordinate all other consumers.

For staged rollout, without `NEXT_PUBLIC_OS_TILE_PROXY_URL` the site retains
its existing direct OS-key behavior, or OpenTopoMap if no OS key is present.
Without `NEXT_PUBLIC_MAPTILER_TILE_PROXY_URL`, terrain similarly uses the
existing direct MapTiler key, or is disabled if no key is present.
The direct-key behavior continues to expose those keys and is only a temporary
migration path. Do not remove the Worker until all deployed site versions
that use it have been replaced. Cloudflare's local rate limiter is approximate
and IP addresses can be shared by multiple users; review limits if normal map
use is blocked. No custom persistent cache is configured.

The focused checks are:

```sh
./node_modules/.bin/tsx --test tests/os-tiles-worker.test.mjs tests/map-raster-source.test.ts
```

## Links to Markdown headings

Markdown headings receive linkable IDs. For example, link to the FAQ heading
`## I have some photos to share` with:

```markdown
[Sharing photos](/info/FAQs#user-content-i-have-some-photos-to-share)
```

IDs start with `user-content-` for safety, followed by a GitHub-style slug of
the heading: letters are lowercased, spaces become hyphens, and most punctuation
is removed. Repeated headings get suffixes such as `-1` and `-2`. Use just the
fragment (e.g. `#user-content-i-have-some-photos-to-share`) for links within the
same page. Changing a heading can break existing links. Only headings receive
IDs; blockquoted questions need to be made headings before they can be linked
directly.

## Facebook feed

The homepage loads the public feed from `${NEXT_PUBLIC_ADMIN_HOST}/api/facebook-feed`
(defaulting to the admin2 deployment). It does not contact Facebook; photographs
are served from Cloudinary. Posts appear alongside recent news in date order.
Links in post messages are clickable; the messages otherwise remain plain text.
Feed refresh and storage run in admin2, independently of this site's static build.

Configure admin2's server-side `FACEBOOK_PAGE_ID`, `FACEBOOK_PAGE_ACCESS_TOKEN`,
Blob and Cloudinary credentials. Set `FACEBOOK_APP_SECRET` too if the Meta app
requires app-secret proof. Never use `NEXT_PUBLIC_` for these secrets.
The [Meta Pages API](https://developers.facebook.com/docs/graph-api/reference/page/feed/)
documents the Page tasks, permissions and app-review requirements. To create a
long-lived Page token, follow [Meta's token guide](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived.md)
and verify the resulting token in Meta's debugger. Tokens can be revoked even
when they have no scheduled expiry; regenerate and redeploy if needed.
If `/me/accounts` omits SHR, try requesting `/{page-id}?fields=access_token`
with the long-lived user token and verify the returned Page token's expiry.

An authenticated admin uses **Facebook feed → Refresh feed** in admin2.
Only published Page-owned text and photo posts are imported; shared posts and
videos are excluded. Meta's feed is ranked and may not expose every post, so the
30 retained entries are the newest eligible entries returned by the API, not
a guaranteed complete Facebook archive. Each successful refresh removes
superseded feed-owned Cloudinary photos. Failed deletions are retried on later
refreshes; interrupted upload journals become eligible for cleanup after 24
hours. No scheduled refresh or cleanup runs without an admin refresh.
Very large photo feeds can exceed the hosting platform's function timeout; the
previous feed remains available and an interrupted upload is cleaned up later.

If Meta cannot establish whether a previously imported post is still available,
the existing copy is retained and flagged for admin review. An admin can remove
it from the feed; it remains suppressed while it is among the latest 30 eligible
posts. A refresh publishes a new snapshot only after its photos are uploaded;
if a write times out, check the feed and logs to establish the outcome. Confirm that SHR
has permission to republish photos and comply with Meta's platform terms.

## Overview

The `build-race-results.js` script transforms raw race results from CSV files into compressed JSON format that the application uses.

## Directory structure

Place your raw race data in a `races/` folder at the project root:

```text
project-root/
├── races/
│   ├── ArrocharAlps/
│   │   └── 2023.csv
│   │   └── index.md
│   ├── BeinnResipol/
│   │   └── 2023.csv
│   │   ├── 2024.csv
│   │   └── index.md
│   ├── TwoBreweries/
│   │   └── 2022.csv
│   │   ├── 2023.csv
│   │   ├── 2024.csv
│   │   └── index.md
```

The pre-build step generates compressed JSON files.

- Each race has a `.json` file containing the extracted contents of `index.md`
  and all the results for the race.
- A set of files `R-0` to `R-99` contain individual results, grouped by a hash
  of the runner surname.
- A `years.json` file gives statistics of the number of runners in each category
  for each year.
- `races.json` contains an entry for each race, with race details and organiser
  contact information.
- `race-ids.json` lists all race directories, including those without an
  `index.md`, for checking new race IDs. Requests are emailed for review; the
  reviewer must recheck availability against current content before creating a
  race.
- `championships.json` contains an entry for each championship series.
- Race reports are written separately to `public/reports/{raceId}.json.gz`.

Visitors can download a printable PDF from the calendar page. It is generated in
the browser for the chosen year. The current year can include either the whole
year or the remaining races; other years always include the whole year. The PDF
includes only races matching the selected championship, distance and ascent
filters. It includes the race venue, distance, ascent, organiser, website, men's
and women's records, and championship series when available. Categories are
estimates based on the site's rounded distance bands (short < 10 km, medium < 20
km, long otherwise) and ascent per km (A >= 50 m, B >= 25 m, C >= 20 m); they
are not official classifications. Dates and details should be confirmed with the
organiser. Records are the current records in the race data, not historical
records for the selected year. Organiser contact details included in the public
race data are also printed in the PDFs.

Race metadata can specify an absolute `raceDate`, such as `13th June 2027` or
`Sunday 13th June 2027`. The weekday is optional and is ignored when calculating
the date. The year is also optional for recurring dates. Month and weekday names
can be abbreviated (e.g. `21 Feb 2027`, `2nd Sun in Jun`, `Last Sat in Sept`),
and ordinal suffixes (`st`, `nd`, `rd`, `th`) are optional.
In the race details form, the picker defaults to the current calendar date when
available. Choose either that date alone or a matching recurring weekday rule.
Existing rules remain unchanged unless replaced, and additional dates can be
added. Fifth-weekday rules cannot be selected because they do not occur every
year.

Championship frontmatter can use a quoted consecutive-year season such as
`'2026/27'` or `'2026/2027'` instead of a single year. For each race, the
schedule uses the calendar date closest to 1 January of the second year; ties go
to the earlier date. Results are taken from the year of that date. If there is
no calendar date, results from either year are included. Official standings CSVs
use a hyphen in place of the slash, e.g. `2026-27.csv`.

```text
├── public/
│   └── results/
│       └── ArrocharAlps.json.gz
│       ├── BeinnResipol.json.gz
│       ├── TwoBreweries.json.gz
│       ├── ....json.gz
│       └── R-0.json.gz
│       └── R-1.json.gz
│       └── R-....json.gz
│       └── years.json.gz
│       └── races.json.gz
│       └── championships.json.gz
└── ... other project files
```

### Race venue Plus Codes

The build decodes Plus Codes in a race's `venue` for calendar coordinates.
The first point of `route.geojson` takes precedence, followed by the venue
Plus Code, then the legacy `latitude` and `longitude` fields. Full Plus Codes
are decoded offline. Short codes, such as `V4FH+4G Castle Douglas`, need a
nearby locality reference from `LOCALITY_REFERENCES` in
[`scripts/plus-code.ts`](scripts/plus-code.ts). An unknown locality causes the
build to fail; no online lookup is made during the build.

To investigate an unknown locality using Google's Geocoding API:

1. Enable the [Geocoding API](https://developers.google.com/maps/documentation/geocoding/start)
   in a Google Cloud project with billing enabled. Create a suitably restricted
   API key and set it locally as `GOOGLE_MAPS_API_KEY`; do not commit the key.
2. Query the short code and locality, adding country or region if needed:

   ```sh
   curl --get 'https://maps.googleapis.com/maps/api/geocode/json' \
     --data-urlencode 'address=V4FH+4G Castle Douglas, Scotland, UK' \
     --data-urlencode "key=$GOOGLE_MAPS_API_KEY"
   ```

   `--data-urlencode` ensures the `+` is encoded correctly. Check that the
   response `status` is `OK`, inspect `results`, and confirm the location is
   the intended one. The result's `geometry.location` contains `lat` and `lng`.
   A query for just the locality can instead provide a nearby reference.
3. Before storing or using Google results, review the
   [Geocoding API policies](https://developers.google.com/maps/documentation/geocoding/policies)
   and applicable terms. Google limits coordinate caching and restricts use of
   its content outside its services; **do not commit API-derived coordinates**
   to this repository without confirming permission. Use a suitably licensed
   independent source for a persistent locality reference if necessary.
4. Add the independently sourced locality coordinates and a case-insensitive
   matching `pattern` to `LOCALITY_REFERENCES`. The coordinates should identify
   the locality, not the race start: the build uses them to recover the full
   code and decodes that code to the race coordinates. Check that the locality
   name is unambiguous and close enough to recover the intended code.
5. Run `npm run prebuild` against the relevant content and verify the resulting
   calendar coordinates. Commit the reference update separately from secrets.

## Race reports

Place reports in `content/races/{raceId}/{year}[-suffix].md`, alongside
the race's `index.md` and results. The four-digit year identifies the report
year; an optional non-empty suffix distinguishes multiple reports in that year.
The report is Markdown and may have YAML frontmatter containing string fields
`title`, `author`, and `excerpt`:

```markdown
---
title: A day on the hill
author: A Runner
excerpt: A report from the race.
---

The report goes here.
```

The build writes one gzip-compressed JSON array per race with reports to
`public/reports/{raceId}.json.gz`. Each entry contains `slug` (the filename
without `.md`), numeric `year`, Markdown `content`, and any supplied metadata
fields. Entries are ordered by year descending, then slug ascending. Races
without reports have no file; obsolete report files are removed on rebuild.
`CONTENT_ROOT` applies to these files as it does to other content.

Visitors can use **Add a race report** on the race info or reports tab to
compose a report and send it by email for review. The form requests a race year
and report, with optional title, author, and excerpt. Each submission suggests
a distinct year-prefixed filename so reports for the same year can coexist.

## CSV format

Each CSV file should contain race results with the following columns:

```csv
RunnerPosition,Surname,Firstname,Club,RunnerCategory,FinishTime
1,John,Smith,City Athletic,M,23:45
2,Mary,Johnson,Town Runners,F40,26:12
...
```

**Core columns (required):**

- `RunnerPosition` (or `Position`, `FinishPosition`, `Pos`)
- `Surname` + `Firstname` (or single `Name` column)
- `RunnerCategory` (or `Category`, `Cat`) — optional but recommended
- `FinishTime` (or `Time`)
- `Club` — optional but recommended

**Team and relay columns (optional):**

- `Team` — team name (e.g., `Carnethy A`)
- `Leg` — leg number or label (e.g., `1`, `2`, `prologue`)

If either `Team` or `Leg` is present, both should ideally be populated for consistency.
The results submission form preserves these optional columns and removes a
shared prefix such as `Leg-` from numeric leg values. It warns about unusual
leg values or team sizes, but warnings do not prevent submission.

**Important:**

- The CSV filename (without `.csv` extension) is used as the **year** field
- Include a header row
- Times can be in multiple formats: `hh:mm:ss`, `mm:ss`, or decimal minutes (e.g., `85:30` or `85.30`)
- For team/relay events with missing times, leave the cell empty; incomplete legs will be marked in the UI
- Prefer canonical club names (e.g., `Westerlands CCC` over `Westies`) to enable accurate club linking

## Build process

The script runs automatically before each build:

```bash
npm run build
```

`npm` automatically executes the `prebuild` script once before `build`. The `prebuild` script:

1. Reads all race folders in `results/`
2. For each race folder, processes all `.csv` files
3. Extracts the year from each filename
4. Parses the CSV data
5. Creates a JSON object with year field added
6. Compresses to `.json.gz` format
7. Outputs to `public/results/...`
