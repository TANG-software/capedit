# Vitar Edit

A free video editor that runs entirely in the browser — no account, no upload, no
watermark. Installable as a PWA or an Android APK, and it works offline. Built for
phones on real Indian data, by a 14-year-old developer.

**Live:** https://tang-software.github.io/capedit/ ·
**APK:** [latest release](https://github.com/TANG-software/capedit/releases/latest) ·
**Install as an app:** tap *Install app* on the home screen

Editing and export happen on the visitor's device. Footage is never uploaded; projects
live in the browser's IndexedDB or in the user's own Google Drive.

## What it does

- Multi-track timeline with filmstrips and waveforms
- Word-level auto captions generated on device, fully editable
- 40 transitions, each with per-clip in/out, length and easing
- Picture-in-picture overlays, crop, freeze frame, detach audio, ripple delete
- Noise removal — an on-device model and a server-side option
- 1080p export, no watermark

A browser video editor with word-level auto captions. Light three-pane workspace,
full-width timeline, transcript you can edit line by line.

Static site — no build step, no framework, no bundler. One optional serverless
function adds cloud transcription.

```
index.html  app.js  style.css       the whole editor
functions/api/transcribe.js         Cloudflare Pages Function
netlify/functions/transcribe.mjs    Netlify adapter for the same code
shared/transcribe.js                provider calls, normalised to {w,s,e} words
```

## Flexible workspace

Every panel edge is draggable: the library on the left, the properties panel on
the right, and the timeline height — double-click any handle to reset. Each side
panel collapses with its `‹` / `›` button, and the `⤢` button in the top bar
hides both for a clean preview. The arrangement is remembered per browser.

## Transitions

40 of them, in the **Transitions** tab: four basic fades, eight slides, six
wipes, six shapes (circle, iris, diamond, triangle, star, hexagon), four bar
wipes, seven motion moves and five effects including glitch and whip pan.

Each clip carries an **in** and an **out** transition, set independently. Length
is a slider from 0.1 to 3 seconds and the easing is a choice of smooth, linear,
ease-in, ease-out or back. Transitions draw on the canvas, so they export with
the video exactly as previewed.

## Canvas and gap fill

Change the ratio and the picture is no longer cropped to death. Clips are fitted
(contained) and the gaps are filled the way CapCut does it: a blurred, over-scaled
copy of the same frame behind the clip. The **Canvas** tab sets the fill —
*Blurred copy* with blur and dim sliders, *Solid colour* with a colour picker, or
*Black* — and the choice is saved with the project. A single clip can be switched
between *Fit inside* and *Fill the frame* when you do want the crop.

## Cutting

The timeline clips carry a **filmstrip** (a frame from the video, the picture
itself for stills) or a **waveform** for audio, so you can see what you are
cutting. Trim by dragging either edge, or use the numeric **In / Out** fields in
Adjust, or the two one-click buttons: *Start → playhead* and *End → playhead*.

**Sections.** Any video or audio file can be used more than once. The `⌗` button
on a media tile opens a section picker: scrub the in and out points, see the
length, and add just that piece as its own clip. Importing several files at once
lays them end to end rather than stacking them at the playhead.

## Clip tools

Crop (four edges, per clip), freeze frame (captures the frame under the playhead
as a still clip), detach audio (moves a video's sound onto the audio track and
silences the picture), ripple delete (removes a clip and closes the gap), copy and
paste clips at the playhead, nudge by a frame, and duplicate.

Keyboard: `Space` play · `S` split · `F` freeze · `Shift+Delete` ripple ·
`Delete` remove · `Ctrl/Cmd+Z` undo · `Shift+Ctrl/Cmd+Z` redo · `Ctrl/Cmd+C/V`
copy/paste · `Ctrl/Cmd+D` duplicate · `Ctrl/Cmd+S` save · `←/→` step a frame
(`Shift` nudges the clip) · `+/-` zoom the timeline.

## Export options

Resolution 720p or 1080p, format MP4 (when the browser can) or WebM, and three
quality tiers mapped to bitrate. The dialog opens from the Export button.

## Where projects are saved

Two places, and the app is honest about which one it is using.

**This browser** — every project and every imported file goes into IndexedDB. No
account, no upload, works offline. The home screen lists all projects with a
thumbnail and all files with their size; opening one restores its clips *and*
its media, because the blobs are kept in a separate `files` store and the project
record references them by id (so a file used twice is stored once).

**The user's Google Drive** — optional. With an OAuth client id in `config.js`,
the "Connect Google Drive" button signs the user in with Google Identity Services
(scope `drive.file`, so the app only ever sees files it created itself) and the
browser talks to the Drive API directly. Projects are written to a `Vitar Edit`
folder as `<name>.vitar.json`, with each media file uploaded alongside and
referenced by its Drive id. There is no server of ours in the path.

### Turning Drive on

1. `console.cloud.google.com` → new project
2. APIs & Services → enable **Google Drive API**
3. OAuth consent screen → External → add yourself as a test user
4. Credentials → OAuth client ID → Web application
5. Authorised JavaScript origins: your site, e.g. `https://tang-software.github.io`
   and `http://localhost:8787`. Leave redirect URIs empty — this flow has none.
6. Paste the client id into `config.js` (`window.VITAR_CONFIG.driveClientId`)

Until that is done the button reads "Drive not configured" and everything else
works normally. Note `drive.file` is a non-sensitive scope, so a consent screen
does not need Google verification for personal use, but a public app should still
publish its privacy policy on the consent screen.

## Advertising

Adsterra is the active network: Social Bar, a native banner below the hero, a 300×250 on
the home screen, and a Smartlink behind the sticky "Sponsored" strip. The native banner
and the 300×250 need containers in `index.html` (`#adNative`, `#adBanner`); the 300×250
also needs a global `atOptions` set **before** its script runs, which `loadAdsterra()`
does. Monetag's formats are still configured but switched off.

Four Monetag formats, each with its own switch in `config.js`: push notification, an
in-page banner, a full-screen vignette, and a direct link (rendered as a labelled
"Sponsored" link that opens in a new tab, never embedded). All are off unless
`ads.enabled` is true.

Ads load 2.5 seconds after the home screen appears, and never when a project is already
open. Opening a project also hides any ad overlay, because a full-screen interstitial on
top of a timeline is how you lose someone's work.

The push format registers its own service worker, which competes with ours for the site
scope — if offline mode ever stops working, that is the switch to turn off first.

Other networks go in `ads.extra`, which takes any list of `{ key, src, zone }` and treats
them exactly like the built-in ones — same retry, same `?ads=debug` readout. That is how
an Adsterra Social Bar or display banner is added without touching app.js.

## The Android app

The APK loads the live site (`vitar-edit.onrender.com`) rather than the bundled copy,
because ad networks refuse to serve on a loopback origin — the app showed no ads at all
while it loaded from `127.0.0.1`. If the live site cannot be reached within 9 seconds,
or the main frame fails, it falls back to the bundled copy in `assets/www`, which still
works offline with no ads.

## Auto-reframe (face tracking)

`facecrop/` is a Python package that finds the face with YuNet and follows it with
a 478-point mesh, emitting a **camera path** as JSON — one crop window and roll angle
per frame. `facecrop/service.py` wraps it as an HTTP endpoint.

The browser never uploads video for this: it posts the clip once, gets the path back,
and applies it as a static crop plus **keyframes** on x, y, scale and rotate. The
original footage is untouched and the move exports with the video.

Deploy the service next to the denoise one, point `FACECROP_URL` at it, and the
**Auto-reframe this clip** button in the Crop panel starts working.

## Export, watermark and sharing

Export opens a dialog: resolution, format, quality, and **Add the VE watermark** —
on by default, with an OK button. Accepting shows a one-line confirmation of the
choice (on or off) before recording starts. The watermark is the VE mark with its
background removed, drawn bottom-right at 17% of the frame width, and it is drawn
once at the end of the frame so nothing paints over it.

When the export finishes you get **Download** or **Share…**. Share hands the file to
the system share sheet, which is how it reaches Drive, Instagram, YouTube or
WhatsApp on the device — nothing is uploaded by the app itself, and there is no
Drive upload in the export path.

## Install it as an app

There is nothing to download. The site is the app.

**Android** — tap **Install app** in the top bar and press **Download APK**. The
file is served from this site at `download/VitarEdit.apk`, signed, and works
offline. Chrome can also install the same app without any file, if the browser
offers its own prompt.

**iPhone / iPad** — open it in Safari, tap Share, then **Add to Home Screen**. Apple
allows nothing from outside the App Store, so this is the only route on iOS; the
sheet says so plainly rather than pretending there is a file.

Because it is a PWA there is no store review, no download and **no updates**: the
installed icon loads the live site, so a deploy is picked up on the next open. The
service worker caches the shell so it also opens with no network at all; the shell
is network-first, so an update is never stuck behind a stale cache.

On first visit a small card offers to install. It closes itself after a minute,
never opens on its own again, and the **Install app** button stays in the bar.

## Run locally

```bash
npx serve .        # any static server; file:// will not work for captions
```

Captions work without a server (the browser transcribes locally). To exercise the
cloud path locally, run `netlify dev` or `wrangler pages dev .` with a key set.

## Deploy on Render

Two ways, same repo.

**A. Web Service (recommended — cloud captions work)**

| Field | Value |
|---|---|
| Type | Web Service |
| Repository | `TANG-software/capedit` |
| Branch | `main` |
| Runtime | Node |
| Region | Singapore (closest to India) |
| Build Command | `npm install --no-audit --no-fund` |
| Start Command | `node server.mjs` |
| Instance Type | Free |
| Health Check Path | `/` |
| Environment variable | `GROQ_API_KEY` = your key (Secret) |

`server.mjs` serves the editor and `/api/transcribe` from one process, with no
dependencies. Add `STT_PROVIDER=groq` only if you set more than one key.

**B. Static Site (no server, captions run in the browser)**

| Field | Value |
|---|---|
| Type | Static Site |
| Repository | `TANG-software/capedit` |
| Branch | `main` |
| Build Command | *(leave empty)* |
| Publish Directory | `.` |
| Environment variables | none |

Or use the included `render.yaml`: **New + → Blueprint → pick this repo**, and
Render fills the form in for you.

Note: Render's free instance sleeps after ~15 minutes idle, so the first caption
after a quiet spell waits ~40 s while it wakes. The static site never sleeps but
has no server, so captions fall back to the in-browser engine.

## Deploy elsewhere

| Host | Captions | Command |
|---|---|---|
| **Cloudflare Pages** (recommended) | Cloud transcription via `/api/transcribe` | connect repo, set env var, build command empty, output `/` |
| **Netlify** | Cloud transcription via `/api/transcribe` (redirect in `netlify.toml`) | connect repo, set env var |
| **GitHub Pages** | On-device only (Pages cannot run functions) | push to `main`, workflow included |

`index.html` at the repository root is the site, so all three hosts work from the
same tree.

## API keys

Set exactly one as an environment variable on the host. Nothing is exposed to the
browser.

| Variable | Provider | Model | Notes |
|---|---|---|---|
| `GROQ_API_KEY` | Groq | whisper-large-v3-turbo | Fastest, generous free tier — start here |
| `OPENAI_API_KEY` | OpenAI | whisper-1 | Paid, very accurate |
| `DEEPGRAM_API_KEY` | Deepgram | nova-2 | Tightest word timings |
| `STT_PROVIDER` | — | `groq` / `openai` / `deepgram` | Optional, when more than one key is set |

Get keys at `console.groq.com`, `platform.openai.com`, `console.deepgram.com`.

That is the complete list. No storage, CDN, database or email keys are needed —
video never leaves the browser, only a clip's audio goes to the function.

### How the key stays secret

The browser posts audio to `/api/transcribe` on your own domain. That function
holds the key and calls the provider. If no function is deployed (GitHub Pages),
the editor silently falls back to its built-in speech engine, so the feature
never breaks — it just runs slower and less accurately.

## Editing a transcript

After **Auto caption**, the left panel lists every line. Each line is a textarea:
fix a misheard word and the word timings for that line are recomputed across its
original span, so the karaoke highlight keeps up. Click a timestamp to jump there.

## Noise removal

Two modes, in the Audio panel of any video or audio clip.

**Fast** runs in the browser: STFT, per-bin noise floor from the 20th percentile
over time, spectral subtraction with a residual floor, inverse STFT. Under a
second for a minute of audio, no network, no model.

**Voice AI** also runs on the device, and it is the one to use for speech.
RNNoise — the model Jitsi Meet uses for live noise suppression — compiled to
WebAssembly, 112 KB, processing 480-sample frames at 48 kHz. Measured on real
speech with white noise added: noise floor 0.0416 → 0.0020 (95% gone) while
speech stayed at 97%, in about 3 seconds for 11 seconds of audio. No server, no
upload, works offline.

**Studio** is optional and needs a server: it sends the clip's audio to `denoise/denoise_api.py`, a FastAPI service
with three backends — `demucs` (Hybrid-Transformer Demucs vocal isolation),
`dfn` (DeepFilterNet3) and `spectral` (numpy Wiener filter). The editor shows
whichever backend the service reports and installs the returned audio as the
clip's new track. On Render the free instance gives you `spectral`; Demucs needs
torch and about 1.5–2 GB of RAM, so a Standard instance.

Both modes write a cleaned track that plays and exports with the video, and the
original is one tap away. Note the licence: the Demucs backend uses Meta's
htdemucs weights (MIT) via torchaudio — check the licence of any model you ship
commercially.

## What is built

**Stickers** — 80 emoji and 12 vector shapes (star, heart, sparkle, arrow, bubble,
blob, ring, bolt, crown, flower, check, play) in any colour, with six animations
(pop in, float, bounce, spin, pulse, still). They behave like any other clip:
drag, resize, rotate, layer over video.

**Backdrops** — 24 full-frame backgrounds: 12 gradients, 8 animated patterns
(dots, stripes, grid, waves, confetti, rings, zigzag, checker) and 4 solids. They
paint behind everything and loop on their own.

**Look and finish** — 38 graded looks with an intensity slider (Warm, Golden hour,
Sunset, Cool, Teal & orange, Night, B&W, Noir, Mono, Vivid, Punch, Fade, Matte,
Vintage, Retro, Film, Cinematic, Drama, Dream, Soft, Crisp, Sepia, Neon), plus
per-clip brightness, contrast, saturation and hue.

**Titles** — 20 title presets (bold white, lower third, caption bar, mint
highlight, news strap, cinema title, typewriter, neon glow, big impact, minimal)
and 15 animations (fade, slide up/down/left/right, pop, scale in, rotate in,
typewriter, word by word, bounce, wave, blur in, glow).

**Compositing** — 9 blend modes and 16 entry transitions (dissolve, wipe right,
wipe up, slide up, zoom, blur, flash) with a one-tap overlap helper.

**Templates** — 14 one-tap project templates: YouTube video, Instagram Reel,
Wedding highlight, Product promo, News explainer, Podcast clip, Recipe, Gym,
Travel vlog, Study, Festival post, Shop ad, Quote reel, Breaking news. Each sets the
aspect ratio, a look on every clip, the caption style and a matching title.

**Captions** — 6 caption presets on top of the editable word-level transcript.

**Projects** — saved on the device in IndexedDB, media included, so a project
reopens intact without re-importing anything.

Multi-track timeline (drag, trim, split, duplicate, snapping, zoom) · video,
overlay, text and audio tracks · scale/position/rotate/flip · 10 filters plus
brightness/contrast/saturation/hue · styled text with 5 animations · word-level
captions with editable transcript and SRT export · volume, fades, voiceover ·
0.25×–3× speed · 9:16, 1:1, 4:5, 3:4, 16:9, 21:9 at 1080p · MP4/WebM export ·
undo/redo · project save and load.

## What is not built (honest list vs Clipchamp)

Transitions, keyframes, masks, chroma key, blend modes, speed ramps, stock
library, templates, brand kit, auto-reframe, beat sync, text-to-speech, cloud
project storage, multi-user collaboration. The layout follows Clipchamp's
arrangement (library left, preview centre, properties right, timeline below);
the feature set does not.

## Privacy

Video and images are processed in the browser and never uploaded. When cloud
transcription is enabled, only the selected clip's audio (16 kHz mono WAV) is sent
to the function and on to the configured provider. The service keeps no copy.

## License

MIT — see `LICENSE`.
