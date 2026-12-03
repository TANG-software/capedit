# Audio mixer — integration note

Two new files, nothing existing touched: `features/audio-mixer.js` (global `VitarMixer`) and
`features/test-mixer.mjs` (headless test, `node features/test-mixer.mjs`). Add one tag in
`index.html` after `app.js`: `<script src="features/audio-mixer.js"></script>`.
## Hook points in app.js

**`ensureAudio(clip)` — ~line 613.** Builds `src → hp → cut → comp → gain → master`. Keep that
chain, but hand its last node to the mixer rather than master, once per context:

```js
mixer = VitarMixer.build(ac, state.clips, state.tracks, {
  startTime: ac.currentTime - t,   // ctx time that equals timeline 0
  destination: master,             // keeps the existing master + streamDest
});
```
`build()` disconnects the `gain` you pass (`clip.node = clip._nodes.gain`) and re-routes it:
`gain → env (volume + fades) → trim → trackGain → duck → master`. Afterwards use
`mixer.setClipGain(clip.id, v)` instead of writing `clip._nodes.gain.gain`.

**`play()` — ~line 1518.** Unchanged except it now only calls `ensureAudio(c)`; the mixer is
built once and cached in a module-level `mixer`. Automation is scheduled in context time, so
**rebuild on seek**: in `seek()`/`pause()` do `mixer.dispose(); mixer = null;`. Never rebuild
while playing without disposing — sources are single-use.

**`syncElements()` — ~line 1471.** Its per-frame `c.volume * fadeAlpha(c)` write is the gain
the mixer replaces; delete it once the mixer is on. `fadeAlpha()` itself stays — the visual
fade still uses it.

**Tracks.** `state.tracks` (`V1, V2, T1, A1`, ~line 5138) gains three optional fields —
`gain` (0..2), `mute`, `role: 'music' | 'voice'`. No migration: absent means gain 1, unmuted.

**Ducking.** `applyDucking(mixer, { musicTracks: ['A1'], voiceTracks: ['A1'], depth: 0.6,
attack: 0.25, release: 0.4 })` right after `build()`. Depth is 0..1 (0.6 = music drops 60%);
voice regions come from the clips already on the voice tracks, so no new data is needed.

**Fades.** `fadeIn`/`fadeOut` are scheduled automatically; add `fadeCurve: 'linear' |
'equalpower'` per clip, defaulting to linear (today's behaviour).

**Meter.** `const m = VitarMixer.createMeter(ac, mixer.master, el)` appends a canvas to `el`
and turns red past 0 dBFS; call `m.dispose()` on teardown.

**Export.** `const buf = await VitarMixer.renderOffline(state.clips, state.tracks, 48000,
projectDuration(), { ducking: {...} })` — feed it to `AudioEncoder`. Clips need a decoded
`buffer`; decode once and cache beside `media[clip.mediaId]`.

## When it is not used
No global besides `VitarMixer`, no DOM, no context on load. If `build()` is never called the
app behaves exactly as today, and a missing `AudioContext` is still just a silent fallback.
