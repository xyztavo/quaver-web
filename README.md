# Quaver Web Player

A browser player for **Quaver `.qp` mapsets** (4K and 7K) with an interface that follows the native client: flat dark theme (`#181818`), `triangles.png` background, 1px cyan borders, Inter font, and official icons/textures/logo from [Quaver.Resources](https://github.com/Quaver/Quaver.Resources).

Built with plain HTML, CSS and **vanilla JavaScript modules** (WebGPU / Canvas 2D + Web Audio API), with no build step. JSZip and js-yaml are loaded from CDN (jsDelivr, with automatic fallbacks).

**Live:** https://quaver.lunai.monster/ · **Source:** https://github.com/xyztavo/quaver-web

## Running locally

Open [`index.html`](./index.html) directly in a browser, or use the included dev server:

```bash
node dev-server.mjs          # http://localhost:5173/
node dev-server.mjs 8080     # another port
```

The dev server is static, dependency-free, and sends `Cache-Control: no-store`. It also exposes the **`/api/pack`** range proxy required for direct community map downloads (see below).

> Opening `index.html` via `file://` or hosting it as plain static files works for official maps, skins, and local `.qp` files. Without a proxy for `/api/pack`, community maps outside the public packs are marked **SITE ONLY** and open on quavergame.com instead.

### Deploying to Cloudflare

```bash
node cloudflare/deploy.mjs
```

The script stages a temporary build containing `index.html`, `cloudflare/worker.mjs`, and a generated `wrangler.jsonc`, then runs `wrangler deploy`. The Worker serves static assets through the `ASSETS` binding and handles `/api/pack` with a range proxy for the public map packs. The custom domain `quaver.lunai.monster` is configured as a route (fallback: `quaver-web.gustavocluna81.workers.dev`).

## Screens

- **HOME** — native-style vertical menu (`SINGLE PLAYER`, `DOWNLOAD SONGS`, `SKINS`, `OPTIONS`, `SOURCE CODE`), official logo, tip/news cards, and quick actions.
- **MAPS** — native two-column song select with animations:
  - **Header:** artist/title, selected difficulty, mode, length, BPM, LNs %, NPS and map count, plus search and mode/source/sort filters.
  - **Right list:** banner rows styled after the native client (selected row expands ~50px with easing, banner brightens, hover overlay, OutQuint smooth scrolling). Click a row (or press `Enter`) to select it; click it again / press `Enter` again to slide into the **difficulty pane** (450ms transition) with native difficulty colors (`DifficultyToColor` tiers, so Insane is red) and the native colored difficulty bar (`difficultybar-bg.png` + `difficultybar-colour.png`, filled to rating/50 with the same OutQuint slide), plus colored ratings, note/LN counts, BPM, length, NPS and availability badges. Clicking the selected difficulty (or pressing `Enter`) starts the map; `Esc` goes back one level.
  - **Left panel:** `LEADERBOARD` with the real **Global** ranking from the Quaver API for the selected chart (top 12: grade, avatar, country flag, score, accuracy, rating) and `PERSONAL BEST` with the best local score saved in the browser. The `VIEW MAP` footer button toggles this panel to the map preview (banner, description, mapper, availability, preview controls).
  - **Auto-looping preview:** selecting any official or community map starts its official audio preview automatically in a loop (switching smoothly between maps) and stops when leaving song select or starting a map. `PLAY PREVIEW` / `STOP PREVIEW` pauses/resumes manually.
  - **Official maps:** 11 default Quaver mapsets (4K/7K, 8 difficulties each), downloaded automatically from `Quaver.Resources` (jsDelivr/raw).
  - **Community maps:** live Quaver v2 API catalogue (`api.quavergame.com`) with search, 4K/7K filter, source filter, sort options (most played, newest, oldest, A–Z) and infinite scroll.
  - **Local library:** drop any `.qp` file anywhere in the window to add it to the list and play it immediately.
  - **Type-to-search:** just start typing while on MAPS to focus the search box and search automatically; `/` focuses it too. `Load more` only appends new rows, without replaying the entrance animation.
- **JUKEBOX** — auto-playing preview jukebox with a **header mini player**:
  - **Starts playing on app launch**: as soon as the app opens, the jukebox loads the queue and starts the last played track (or track 1 on first visit). Browsers that block audible autoplay start muted and automatically unmute and play on the very first click/key press anywhere; the mini player's play button also starts it immediately.
  - **Header mini player** on every menu screen: previous / play-pause / next controls, cover thumbnail, track title & artist, clickable progress bar and a `JUKEBOX` button that opens the full screen. It stays in sync with the full Jukebox and is also reachable from the top bar `JUKEBOX` tab.
  - Playback continues across HOME, SKINS and JUKEBOX. It automatically pauses when entering MAPS (where the song-select preview takes over) or starting gameplay, and resumes when coming back from MAPS if it was playing before. The mini player stays visible in the results header and can be used to bring the music back.
  - Tracks are official mapsets plus the top 50 played community mapsets (deduplicated), using official audio preview clips.
  - Full Jukebox screen: Now Playing panel with blurred map art background, cover, title, artist, mapper, source, clickable progress bar, previous/play-pause/next, shuffle and volume (synced with the Music Volume setting); queue panel with cover thumbnails, title/artist/mapper, map length, animated equalizer on the active track, live search filter and click-to-play.
- **SKINS** — **Community skin Quixotic as default** (monochrome 4K/7K, loaded from the author's GitHub repository, with a Steam Workshop link), plus **Official noteskins** (**Circle**, **Bar** and **Arrow**, downloaded from `Quaver.Resources`) and other **Community skins** (**Log-Skin** and **mach2**, loaded from the authors' GitHub repositories with links to their Steam Workshop pages). Everything is cached in `localStorage`, applied immediately in gameplay, with 4K/7K previews and a procedural fallback if a download fails.
- **OPTIONS** — scroll speed from **10 to 200** (default **70**), audio offset, music volume, **Smooth frame timing** (default ON, same idea as native Quaver's "Use Smooth Audio/Frame Timing During Gameplay"), **Show FPS counter** (compact live FPS/frame-time readout), and per-mode key rebinding (duplicate detection and reset to defaults). Keyboard navigation: `↑`/`↓` select a setting, `←`/`→` adjust sliders or toggle switches (mouse/drag works too), `Esc` closes. Works from the HOME, MAPS, SKINS and RESULTS footers.
- **RESULTS** — native-style Overview screen:
  - Header with map banner, avatar, song title/difficulty/mapper, large grade, `Overview`/`Multiplayer` tabs, tab selector bar and `NONE` modifier badge.
  - Metadata row (`Played by`, `Played on`, `Judgement Preset: Standard`).
  - Score panel: Max Combo, Accuracy, Performance Rating, Ranked Accuracy, Ratio.
  - Animated judgement graph (1s OutQuint count and bar animations) with native icons/colors, plus `Mine Miss`, `Mean` and `Std. Dev` timing stats.
  - Graph selector with **Deviance / Accuracy / Health / Rating** drawn on canvas with the native colors, grid lines, filled areas/dots and axis labels.
  - Footer with `BACK`, `OPTIONS` and `RETRY MAP`.

## Downloading community maps

Quaver's public API does not allow downloading other people's `.qp` files without a website session. To work around this without login, the app uses the **public "All Ranked" bulk packs** (Quaver playlist #1297 on Google Drive):

| Pack | Size |
| --- | --- |
| 4K Part 1–4 | ~4.8 GB each |
| 7K | ~4.8 GB |

- The app reads only each ZIP's **central directory** through HTTP Range requests and builds a local index of **3,827 unique mapset IDs** (`<mapsetId> - <mapId>.qp`), cached in `localStorage`.
- When playing a map marked **DIRECT**, it downloads only the required `.qp` entry using Range requests and inflates it with `DecompressionStream('deflate-raw')` (JSZip fallback) through `/api/pack`; Google Drive blocks cross-origin browser requests, hence the proxy.
- Newer community maps not yet in those packs (or unranked ones) are marked **SITE ONLY**: the play button becomes **OPEN SITE**, opening the map page on `quavergame.com`. After downloading the `.qp` there, drag it into this window.
- **LOGIN WITH STEAM** opens a dialog explaining the limitation and links to `https://quavergame.com/login/steam` so users can download the remaining mapsets on the official website (the official developer application flow is currently unavailable, so direct download via OAuth is not offered).

## Controls

| Mode | Default keys |
| --- | --- |
| 4K | `A` `S` `K` `L` |
| 7K | `S` `D` `F` `Space` `J` `K` `L` |

**HOME:** `↑`/`↓` (or `←`/`→`) select a menu item, `Enter` activates it. The top bar (`HOME`, `MAPS`, `JUKEBOX`, `SKINS`) stays clickable while OPTIONS/LOGIN dialogs are open: clicking a tab closes the dialog and navigates.

**MAPS:** `↑`/`↓` (or `←`/`→`) navigate, `Enter` opens difficulties / starts the selected chart, `Esc` goes back (difficulties → mapsets → preview → home), start typing anywhere to search or press `/`.

**JUKEBOX:** `Space` toggles play/pause, `←`/`→` previous/next track, `Esc` goes home. The progress bar is clickable to seek. The header mini player is always available on menu screens (previous / play-pause / next, seek, click the track info or `JUKEBOX` to open the full screen).

**OPTIONS:** `↑`/`↓` select a setting, `←`/`→` adjust sliders or toggle switches, `PageUp`/`PageDown` step a slider by 5, `Esc` closes.

**Gameplay:** `Esc` pauses/resumes. The pause menu uses the native Quaver assets (`pause-background.png` + `CONTINUE` / `RETRY` / `BACK` buttons): `↑`/`↓` choose, `Enter` confirms, `Esc` continues, `` ` `` restarts. Results: `Enter` retries, `Esc` returns to song select; the graph selector switches between the four result graphs.

**Touch / mobile:** tap (or hold, for long notes) the lanes directly on the playfield to hit notes — multi-touch is supported, so several lanes can be held or tapped at once. The lane area spans the playfield height. A pause button appears at the top center during gameplay on touch devices; the pause overlay buttons (`CONTINUE`, `RETRY`, `BACK`) are tappable. On phones the layout becomes an app-style fixed shell: footer controls stay pinned at the bottom, the top bar and MAPS filters are compact, the leaderboard panel is hidden, the Jukebox stacks Now Playing above the queue, Options sliders span full width, and Results stacks the score panel and graphs vertically while remaining scrollable.

Settings (speed, offset, volume, skin, smooth frame timing, FPS counter, keys, local best scores, jukebox last track/shuffle) are saved in `localStorage`.

## Rules and engine

- **Clock:** `songTimeMs = (audioContext.currentTime - startTime) * 1000`, with `decodeAudioData`, 2s lead-in, pause/resume re-anchoring, and auto-pause on focus loss. Playback start is compensated by the browser's reported output latency (`baseLatency + outputLatency`, clamped) so chart time 0 lines up with the audio the player actually hears, like native Quaver's `GameplayAudioTiming`. Judgements use the event's own `timeStamp` (corrected for handler delay) against the audio clock, while note rendering uses a frame-delta-integrated smooth clock that gently locks back to the audio clock (native "Smooth Audio/Frame Timing"), removing the ~2.7 ms Web Audio quantum steps that otherwise cause micro-jitter in note motion. The smooth visual clock can be toggled with **Smooth frame timing** in OPTIONS.
- **Judgements (Quaver Standard):** Marvelous ±18 ms · Perfect ±43 ms · Great ±76 ms · Good ±106 ms · Okay ±127 ms · Miss >127 ms. Long notes count as two judgements with 1.5× release windows; holding to the end guarantees at least Good.
- **Score / accuracy:** Quaver's `ScoreProcessorKeys` formulas (max score 1,000,000 with combo multiplier; accuracy weights 100 / 98.25 / 65 / 25 / −100 / −50, floored at 0%).
- **Rendering:** centered 4K/7K playfield, downscroll, notes and LN heads/tails, receptors with the active skin's textures, dimmed background, native HUD (score, rating, grade, accuracy, KPS, combo, judgement, health bar, elapsed/remaining time).
  - **WebGPU renderer (automatic):** when `navigator.gpu` is available, the playfield scene (background, lane glow, notes, LN bodies, receptors, particles) is rendered through a single instanced WebGPU pipeline with one sprite atlas — one draw call for the whole scene instead of hundreds of Canvas 2D calls. Skins are baked into per-lane sprites once, so notes are plain textured quads with no per-note transforms. HUD text is drawn on a separate transparent 2D overlay canvas. Falls back automatically to Canvas 2D if WebGPU is missing, blocked or the device is lost; force the fallback with `?renderer=2d`.
- **Hitsound:** native `sound-hit.wav` from `Quaver.Resources`, played very quietly (gain 0.08) on each successful hit; misses and LN releases are silent.
- **Performance:** vsync-paced by `requestAnimationFrame` (75 FPS on a 75 Hz display, 60 on 60 Hz, 144 on 144 Hz, etc.) at a fixed native resolution (`min(devicePixelRatio, 2)`, never auto-downscaled). Note: the native client defaults to an uncapped frame limiter, while browsers always present on the display's refresh cadence — Quaver Web keeps every displayed frame smooth instead of dropping/quantising motion. Rendering uses baked per-lane skin sprites (no per-note scaling/rotation), cached lane-glow colors, a note render cursor for dense maps, a static background layer in its own composited layer, HUD drawn on the main 2D canvas (WebGPU keeps the 2D HUD overlay), reused HUD/combo text canvases (no realloc per hit), cached judgement metrics, pooled particles with precomputed colors, a shared hitsound gain bus, and reused WebGPU uniform/instance buffers. Gameplay feedback is frame-rate independent and smoothed like native Quaver: score/accuracy/health counters ease toward their targets, combo and judgement text pop/settle with EaseOutExpo bumps, column lighting ramps/fades per frame, and the jukebox progress bars are driven by rAF instead of coarse `timeupdate` ticks. Song-select row expansion and results bars animate with compositor transforms instead of layout properties. Diagnose with `?perf=1` or the **Show FPS counter** option; `?fix=hud,bg,cache,text` limits optimisations for A/B testing and `?nofix=...` / `?fix=none` disables them.

## Project structure

```
quaver-web/
├── index.html              # markup only (loads css/style.css and the js modules in order)
├── css/
│   └── style.css           # full native-style theme and layout
├── js/
│   ├── official-data.js    # official mapset metadata (11 mapsets + charts)
│   ├── core.js             # constants, settings, utilities, shared UI helpers
│   ├── audio.js            # Web Audio engine (song clock, hitsound, volume)
│   ├── packs.js            # public bulk map-pack index + Range downloads
│   ├── skins.js            # official/community skins manager + preview renderer
│   ├── loader.js           # .qp parser (JSZip + js-yaml)
│   ├── gpu.js              # WebGPU instanced sprite renderer + sprite atlas
│   ├── game.js             # gameplay engine (WebGPU scene + Canvas 2D fallback/HUD), scoring, input
│   ├── app.js              # app controller: HOME/MAPS/JUKEBOX/SKINS/options/results
│   └── boot.js             # CDN fallbacks + initialization
├── assets/
│   ├── favicon-32x32.png
│   └── apple-touch-icon.png
├── cloudflare/
│   ├── worker.mjs          # production Worker: static assets + /api/pack
│   └── deploy.mjs          # stage + `wrangler deploy`
├── dev-server.mjs          # local static server + /api/pack range proxy
├── .gitignore
└── README.md
```

The JS files are plain classic scripts loaded in dependency order and share the top-level scope (no bundler required); `cloudflare/deploy.mjs` copies `index.html`, `css/`, `js/` and `assets/` into the Worker's assets directory.

Production: https://quaver.lunai.monster (Worker `quaver-web`; fallback `quaver-web.gustavocluna81.workers.dev`).

## Credits

Fan-made project, not affiliated with the Quaver Team. Quaver is open-source (MPL-2.0). Official maps, official skins, textures, sounds and icons belong to [Quaver.Resources](https://github.com/Quaver/Quaver.Resources); community maps belong to their creators and are listed through the public Quaver API.

Community skins: [Quixotic](https://github.com/danatationn/Quixotic) by danatationn (WTFPL · [Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3119237347)); [Log-Skin](https://github.com/lowgain/log-skin) by lowgain; [mach2](https://github.com/prank855/mach2) by prank855 ([Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=2551597268)). All credits and licenses belong to their respective authors.
