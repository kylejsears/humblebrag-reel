# Instructions for AI assistants

Humblebrag is a static web page that turns a Strava bulk export, a Garmin account export or an Apple Health export into a 1080x1920 MP4, 20 to 60 seconds long. Live at https://humblebrag.kylejsears.com/

## Who you're probably helping

Someone who has never used GitHub or a terminal. So:

- **To make a film they only need the live page.** Don't have them clone, install or run anything.
- Give one step at a time, in plain words. Say what they will see on screen.
- Don't ask them to upload their Strava, Garmin or Apple Health export or paste GPS data. All reveal their home, and Garmin's and Apple's contain health records.
- When guiding them on Strava, the button is "Request download". Account deletion is on the same page. Warn them.
- On Garmin, it is "Export Your Data" on the Account Management page, in a browser. Deletion is there too. Warn them. The email can take days.
- For a code change without file access, give the complete new file, not a diff.

## Rules for changes

1. **No server, no uploads, no analytics.** Activity data must never leave the browser. The only network requests are for elevation tiles. The Content-Security-Policy in `index.html` enforces this, so don't loosen it.
2. **"Hide where I live" stays on by default.** Don't weaken `prepareTracks()` in `src/strava.js`.
3. **No build step.** `index.html` loads `src/*.js` directly as ES modules, and the host (Cloudflare, or GitHub Pages for copies) serves the folder as it is. Use relative paths. No CDN links: libraries live in `vendor/`.
4. **`draw(t)` must depend only on `t`** and the film's inputs. No `Date.now()` or `Math.random()` while drawing. The preview and saved video rely on this.
5. Never commit Strava, Garmin or Apple Health exports, GPX/FIT/TCX files or finished videos.
6. Don't copy Strava's logo, name styling or orange, or another creator's design.

7. Anything people will notice gets an entry at the top of `src/changelog.js`, in plain words. Its first entry is the version number shown on the page.

## Where things are

| File | What it does |
|---|---|
| `index.html`, `style.css` | The page |
| `src/main.js` | The four panels (landing, loading, edit, saved), live edits, rebuilds, error messages, `parseNext()` for next year's races |
| `src/ridge.js` | The playback bar: the year as a ridge with a flag for each race |
| `src/files.js` | Opens a zip (reads only needed parts, zip64 included) or an unzipped folder |
| `src/tracks.js` | GPX, TCX and FIT readers, and the totals inside a FIT file |
| `src/strava.js` | `activities.csv`, race detection, **privacy trimming** |
| `src/garmin.js` | Garmin export: opens the zips inside the zip, matches each activity's name and totals (`summarizedActivities.json`, in centimetres and milliseconds) to its FIT file by start time. Also takes loose FIT files. Garmin documents none of this, so find files by name or content, not folder |
| `src/apple.js` | Apple Health export: streams the XML, keeps workouts only, removes duplicates |
| `src/timeline.js` | What happens when: durations, trips, counters |
| `src/rules.js` | **The rulebook:** what each length and emphasis allows. The editor and film both read it |
| `src/spotlight.js` | Pictures for the shots that show off one number |
| `src/places.js` | Groups activities into places, names them, picks the trips worth showing |
| `src/film.js` | Every shot and all text in the film |
| `src/terrain.js` | Downloads elevation tiles and builds the 3D landscape |
| `src/relief.js` | The heavy sums: heights, sea, light, shadow, contours, and the globe's map. No page or network in here |
| `src/relief-worker.js`, `src/workshop.js` | Run `relief.js` on background threads, and remember recent results so small changes are quick |
| `src/motion.js` | Fades, glides and the dissolve between films. Everything respects "reduce motion" |
| `src/ribbons.js` | Route lines |
| `src/arena.js` | The race floor for HYROX and other hybrid fitness races: the hall, the stations and the athletes' movements |
| `src/globe.js` | The globe: opening, flights and the map |
| `src/themes.js` | **Colours** |
| `src/mark.js` | The words of the small Humblebrag line on every film |
| `src/changelog.js` | What's new, and the version number |
| `src/export.js` | MP4 saving (WebCodecs through Mediabunny) |
| `src/sample.js` | The made-up athlete |
| `assets/sample-poster.jpg` | Still of the sample film at `SAMPLE_START` seconds (in `main.js`), shown until it plays |
| `assets/share.jpg` | The picture that appears when the link is shared (1200x630), set by the `og:` lines in `index.html`. Those need the full web address |
| `data/`, `vendor/`, `fonts/` | Map data, libraries, fonts. Don't hand-edit |

## The page

- The film sits on one side and the panel beside it changes. `body[data-view]` says which panel is showing.
- Dropping an export builds the film at once from the detected races. There is no "make" button.
- Words, units and the Humblebrag line change instantly (`live()`), because `draw(t)` reads them each time. Year, length, what to show off, whether it ends on next year, colours, privacy and the set of races or places need a rebuild (`rebuildSoon()`).
- A rebuild leaves the old film playing with a small "Updating your film" note, then dissolves to the new one (`keep` in `build()`). The big loading screen is only for a new export or year. Keep heavy work in `relief.js`, or the page will stutter.
- Typing in a field moves the film to the moment that shows it. On phones the film shrinks and stays in view.
- On phones the landing film sits between the headline and the button, sized so both fit on the first screen. Places start folded (`.fold`). Anything you tap is at least 44px tall.
- A plain on/off choice is one row under Options (`label.toggle` in `index.html`), not a card of its own. If it has more to fill in, it gets a section with the switch beside the heading, like "End on {next year}".
- "Hide where I live" and the Humblebrag line start on for every new film (`ready()`) and are never remembered. Everything in `KEEP` is.
- The page takes its colours from the chosen theme (`paintPage()`), so use the variables in `style.css`, not fixed colours.

## The film

Times below are for 30 seconds. `TIMES` in `rules.js` has the others.

| Seconds | Shot | In `film.js` |
|---|---|---|
| 0 to 3 | Globe dives to the most-used area | `globeShot` |
| 3 to 24 | The year in date order. Each trip starts with a flight across the globe, and each featured race interrupts with its own terrain and a race bib | `arriveShot`, `terrainShot`, `hud`, `bib` |
| in place of terrain, for hybrid fitness races | The race floor: stations light up in order as the leader runs the loop | `floorShot` |
| before the map | One shot for each number being shown off | `statShot` |
| 22 to 24 | Everywhere the year went, only if there was travel | `mapShot` |
| 24 to 27 | All routes light up, with totals | the `FILM.teaser` branch |
| 27 to 30 | Next year rises behind the ridge, with upcoming races. With "End on {next year}" off, this is skipped and the totals start at 26.5 | the last branch |

- `recipe(length, focus)` sets how many races and trips fit and how long each shot wants to be (`want`) and can shrink to (`min`). `buildTimeline()` adds trips while everything fits at `min`, then lengthens shots as far as there's room. `check()` corrects impossible choices and gives the reason shown in the editor.
- To add something to show off: add it to `FOCUS` (and `STATS` if it has its own shot), then draw it in `spotlight.js` and `statShot`. Comparisons must be true: round down, never up.
- Cuts fall on half-seconds, to match 120 BPM music. The contour wipe is only for somewhere new: the first landing, each flight, and next year (`wipes` in `timeline.js`). Every other cut is straight, so the first frame of each shot is seen: check it.
- Text stays between `L` and `R` and between about y=250 and y=1560. Instagram's buttons cover the rest. Only the Humblebrag line (`mark()`) sits lower, at y=1592. Keep other words clear of it.
- Never write a year in the code or on the page. It comes from `S.year`.
- A "place" is a cluster of activities within 45 km. The largest is home. One 100 km or more from home counts as travel (`AWAY`). Trips get a flight for as long as they fit; the rest appear on the map.
- While "Hide where I live" is on, never draw the home town's name or its labels, or an exact distance from home. `placeName()` and `farFrom()` in `film.js` handle this.
- `floorFor()` in `strava.js` decides whether a race gets the race floor. It reads the name on the bib too, so typing "HYROX" there switches it at once. Name the stations only for a format whose line-up you have checked (`FLOORS` in `arena.js`). Others share an unlabelled floor.
- Hills are exaggerated 1x to 5x, depending on how flat the area is.

## Common requests

- **New colours:** copy a block in `src/themes.js`, rename it, edit the hex values (six digits, always). It appears in the menu by itself. For a light theme add `light: true`: `ink` is then the pale background, `paper` the dark text, and routes are drawn as solid ink instead of glowing. `node --test` checks that the text is readable.
- **Different wording:** search `src/film.js` for the words.
- **Race not detected:** `RACE_WORDS` and `NOT_RACE` in `src/strava.js`. Users can also add any activity by hand.
- **Another fitness race format:** add it to `FLOORS` in `src/arena.js` with exactly eight stations, and to `floorFor()`. A new exercise is a new entry in `MOVES`.
- **The Humblebrag line:** the words and web address are in `src/mark.js`.
- **Timing:** `TIMES` and `recipe()` in `src/rules.js`.

## Publishing

Pushes to `main` deploy to https://humblebrag.kylejsears.com through Cloudflare Workers Builds, using `wrangler.jsonc`. There is still no build step. Any new top-level file or folder the page loads must be added to `.assetsignore`, or it will 404 in production.

## Running and checking

```
python3 -m http.server 8000     # then open http://localhost:8000
node --test                     # quick checks, nothing to install
node scripts/build-single-file.mjs   # optional: dist/humblebrag.html, one file that works offline apart from terrain (needs: npm i --no-save esbuild)
```

Opening `index.html` by double-clicking doesn't work, because browsers block modules on `file://`. Use the server or the single-file build. After any visual change, look at the sample film at several times, including each cut.
