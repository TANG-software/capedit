# Vitar Edit — roadmap to feature parity

The goal is not to match Adobe Premiere feature for feature. It is to be the editor
most people reach for: instant to open, free, private, mobile-first — and strong
enough that a serious creator does not feel limited.

Each item below is a self-contained work package. They are ordered by what makes the
biggest difference to how capable the editor feels.

## Ground rules for every work package

- **Vanilla JavaScript, no build step, no framework, no bundler.** The app is served as
  static files from GitHub Pages. Anything added must run from a plain `<script>` tag.
- **New code goes in its own file under `features/`.** Do not rewrite `app.js` wholesale.
  Return the module plus a short integration note saying exactly which functions to call
  and where. `app.js` is a single 5,500-line file; large rewrites lose work.
- **Everything must degrade.** If the browser lacks an API (WebCodecs, WebGL2, a codec),
  fall back to the current path and keep working.
- **No new runtime dependency from a CDN without a documented fallback.**
- **Test before returning.** Include a self-test that can run in headless Chromium.
- **Performance budget:** preview must stay above 30 fps on a mid-range Android phone.

## 1. WebCodecs export — highest impact  ✅ built (features/export-webcodecs.js, 31/31)

**Problem.** Export records the canvas with `MediaRecorder` in real time. A 3-minute
project takes 3 minutes and drops frames when the device is slow.

**Build.** `features/export-webcodecs.js`

- Render each frame at an exact timestamp, feed it to `VideoEncoder`, mux the result.
- Target 5–10× faster than real time on desktop, 2–4× on a mid-range phone.
- Support H.264/AVC in MP4 where available, VP9/VP8 in WebM otherwise.
- Audio: `AudioEncoder` (AAC or Opus) mixed from the existing Web Audio graph, or an
  `OfflineAudioContext` render of the whole timeline.
- Fall back to the current `MediaRecorder` path when `VideoEncoder` is missing.

**Done when:** a 60-second 1080p project exports in under 20 seconds on desktop, the
output plays in VLC and in a phone gallery, and audio stays in sync.

## 2. Keyframes — the line between trimmer and editor  ✅ shipped

**Problem.** Nothing can animate. Every property is a constant.

**Build.** `features/keyframes.js`

- A generic track: `{ prop: 'scale', keys: [{ t: 0, v: 1, ease: 'smooth' }, ...] }`.
- Resolver: `valueAt(clip, prop, localTime)` returning the interpolated value, falling
  back to the clip's static property when there are no keys.
- Easing: linear, smooth, ease-in, ease-out, back, plus hold.
- Works for: scale, x, y, rotate, opacity, volume, crop edges, and text colour.
- UI: a keyframe toggle per property, a diamond on the timeline ruler, and a curve
  editor in the properties panel.

**Done when:** you can animate a sticker across the frame, save, reload, and it plays
back identically and exports identically.

## 3. Chroma key and masks  ✅ built (features/chroma.js, 52/52)

**Build.** `features/chroma.js`

- WebGL2 fragment shader: key colour, similarity, smoothness, spill suppression.
- Falls back to a CPU path for browsers without WebGL2.
- Mask shapes (rectangle, ellipse, free polygon) that combine with the key.
- Must compose with the existing crop and the blurred gap-fill.

**Done when:** a green-screen clip keys cleanly over another clip and exports correctly.

## 4. Audio engine  ✅ built (features/audio-mixer.js, 6/6)

**Build.** `features/audio-mixer.js`

- Per-track gain and mute, plus per-clip volume keyframes.
- Ducking: music drops automatically under a voice track, with an adjustable depth.
- Fade curves (linear, equal power) applied to the existing fadeIn/fadeOut.
- A meter that shows clipping before export.

**Done when:** two music tracks and a voice track mix without clipping and the exported
file matches the preview.

## 5. AI features

- **Auto-reframe** — follow the subject and keep it centred when the ratio changes.
  MediaPipe or a small on-device model.
- **Background removal** — person segmentation, on device, no upload.
- **Auto-cut silence** — use the word timestamps Whisper already produces; remove gaps
  longer than a threshold. Nearly free given what is already there.
- **Text to speech** — Web Speech API first, then a hosted voice if configured.

## 6. Free content library

Integrate only what is legal and free. No scraping, no pirated stock.

- **Pexels** and **Pixabay** APIs for stock video and photos.
- **Freesound** CC0 audio.
- **Google Fonts** — 1,500+ licensed families, self-hosted subsets.
- Lottie animations from open sources.

## 7. Indian languages — the unfair advantage

Nobody has done this well. It is the shortest path from "another editor" to "the editor
for 600 million people".

- Captions in Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam.
- Hindi and Indic text-to-speech for dubbing.
- Devanagari-safe fonts with correct shaping, bundled.
- Transliteration helpers for typing.

## What not to build

- A stock library to rival Canva — that is a licensing budget, not code.
- Pro colour: scopes, HDR, 10-bit, ProRes. A browser tab will not win there.
- Multi-cam, nested sequences, adjustment layers. Real, but not what our users need.
