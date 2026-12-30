# Instructions for AI assistants

Humblebrag is a static web page that turns a Strava bulk export or an Apple Health export into a 30-second 1080x1920 MP4. Live at https://humblebrag.kylejsears.com/

## Who you're probably helping

Someone who has never used GitHub or a terminal. So:

- **To make a film they only need the live page.** Don't have them clone, install or run anything.
- Give one step at a time, in plain words. Say what they will see on screen.
- Don't ask them to upload their Strava or Apple Health export or paste GPS data. Both reveal their home, and Apple's contains medical records.
- When guiding them on Strava, the button is "Request download". Account deletion is on the same page. Warn them.
- For a code change without file access, give the complete new file, not a diff.

## Rules for changes

1. **No server, no uploads, no analytics.** Activity data must never leave the browser. The only network requests are for elevation tiles. The Content-Security-Policy in `index.html` enforces this, so don't loosen it.
2. **"Hide where I live" stays on by default.** Don't weaken `prepareTracks()` in `src/strava.js`.
3. **No build step.** `index.html` loads `src/*.js` directly as ES modules, and the host (Cloudflare, or GitHub Pages for copies) serves the folder as it is. Use relative paths. No CDN links: libraries live in `vendor/`.
4. **`draw(t)` must depend only on `t`** and the film's inputs. No `Date.now()` or `Math.random()` while drawing. The preview and saved video rely on this.
5. Never commit Strava exports, GPX/FIT/TCX files or finished videos.
6. Don't copy Strava's logo, name styling or orange, or another creator's design.

## Where things are

| File | What it does |
|---|---|
| `index.html`, `style.css` | The page |
| `src/main.js` | The four panels (landing, loading, edit, saved), live edits, rebuilds, error messages, `parseNext()` for next year's races |
| `src/ridge.js` | The playback bar: the year as a ridge with a flag for each race |
| `src/files.js` | Opens a zip (reads only needed parts, zip64 included) or an unzipped folder |
| `src/tracks.js` | GPX, TCX and FIT readers |
| `src/strava.js` | `activities.csv`, race detection, **privacy trimming** |
| `src/apple.js` | Apple Health export: streams the XML, keeps workouts only, removes duplicates |
| `src/timeline.js` | What happens when: durations, places, counters |
| `src/film.js` | Every shot and all text in the film |
| `src/terrain.js` | Elevation tiles to 3D landscape with light, shadow, contours |
| `src/ribbons.js` | Route lines |
| `src/globe.js` | Opening globe |
| `src/themes.js` | **Colours** |
| `src/export.js` | MP4 saving (WebCodecs through Mediabunny) |
| `src/sample.js` | The made-up athlete |
| `assets/sample-poster.jpg` | Still of the sample film at `SAMPLE_START` seconds (in `main.js`), shown until it plays |
| `data/`, `vendor/`, `fonts/` | Map data, libraries, fonts. Don't hand-edit |

## The page

- The film sits on one side and the panel beside it changes. `body[data-view]` says which panel is showing.
- Dropping an export builds the film at once from the detected races. There is no "make" button.
- Words and units change instantly (`live()`), because `draw(t)` reads them each time. Year, colours, privacy and the set of races need a rebuild (`rebuildSoon()`).
- Typing in a field moves the film to the moment that shows it. On phones the film shrinks and stays in view.
- The page takes its colours from the chosen theme (`paintPage()`), so use the variables in `style.css`, not fixed colours.

## The film

| Seconds | Shot | In `film.js` |
|---|---|---|
| 0 to 3 | Globe dives to the most-used area | `globeShot` |
| 3 to 24 | The year in date order. Each featured race interrupts with its own terrain and a race bib | `terrainShot`, `hud`, `bib` |
| 24 to 27 | All routes light up, with totals | the `FILM.teaser` branch |
| 27 to 30 | Next year rises behind the ridge, with upcoming races | the last branch |

- Races get 2.5 s each, or 2 s if there are five or six. The remaining time is split by number of activities.
- Cuts fall on half-seconds, to match 120 BPM music.
- Text stays between `L` and `R` and between about y=250 and y=1560. Instagram's buttons cover the rest.
- A "place" is a cluster of activities within 45 km. The largest is home.
- Hills are exaggerated 1x to 5x, depending on how flat the area is.

## Common requests

- **New colours:** copy a block in `src/themes.js`, rename it, edit the hex values (six digits, always). It appears in the menu by itself. For a light theme add `light: true`: `ink` is then the pale background, `paper` the dark text, and routes are drawn as solid ink instead of glowing. `node --test` checks that the text is readable.
- **Different wording:** search `src/film.js` for the words.
- **Race not detected:** `RACE_WORDS` and `NOT_RACE` in `src/strava.js`. Users can also add any activity by hand.
- **Timing:** `FILM` and `raceLen` in `src/timeline.js`.

## Publishing

Pushes to `main` deploy to https://humblebrag.kylejsears.com through Cloudflare Workers Builds, using `wrangler.jsonc`. There is still no build step. Any new top-level file or folder the page loads must be added to `.assetsignore`, or it will 404 in production.

## Running and checking

```
python3 -m http.server 8000     # then open http://localhost:8000
node --test                     # quick checks, nothing to install
node scripts/build-single-file.mjs   # optional: dist/humblebrag.html, one file that works offline apart from terrain (needs: npm i --no-save esbuild)
```

Opening `index.html` by double-clicking doesn't work, because browsers block modules on `file://`. Use the server or the single-file build. After any visual change, look at the sample film at several times, including each cut.
