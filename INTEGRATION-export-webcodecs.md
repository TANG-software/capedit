# Integrating `features/export-webcodecs.js`

Plain IIFE, no build step. Load it **before** `app.js`:
`<script src="features/export-webcodecs.js"></script><script src="app.js"></script>`
Global `VitarExport.export(opts) → Promise<Result>`; also `probe`, `isSupported`, `mixTimeline`.
Result `{ok:true, blob, container, extension, mimeType, frames, elapsedMs, realtimeFactor, audioDropped}`
or `{ok:false, reason, message, fallback:'mediarecorder'}`. It never throws.
## Where — `exportVideo()`, app.js ~4484
Keep the existing `pause(); exportMode = true; resizeCanvas();` + `elFor()/ensureAudio()` warm-up,
then **replace the `MediaRecorder` block** (`captureStream` → `rec.start(250)` → `play()`).
`exportMode` stays `true` throughout: `outSize()` (~715) sizes the canvas from `EXPORT.short`, and
`renderFrame()` (~1426) draws the `EXPORT.watermark`.

```js
const W = canvas.width, H = canvas.height, duration = projectDuration();   // ~589
const audioClips = [];                                                  // mixed offline
for (const c of state.clips) {                                          // one decode per clip
  const m = media[c.mediaId];
  if ((c.kind === 'video' || c.kind === 'audio') && m && m.blob) audioClips.push({ buffer: await
    decodeBlobAudio(m.blob), start: c.start, dur: c.dur, inPoint: c.inPoint, speed: c.speed,
    volume: c.volume, fadeIn: c.fadeIn, fadeOut: c.fadeOut });
}
const res = await VitarExport.export({
  canvas, duration, width: W, height: H, fps: 30,
  bitrate: Math.round(EXPORT.mbps * 1e6),          // EXPORT = {short, fmt, mbps, watermark}, ~4374
  format: EXPORT.fmt === 'webm' ? 'webm' : 'auto', // 'auto' = H.264/MP4 first, VP9/WebM fallback
  audioClips,
  renderFrame: async (time) => { await seekForExport(time); renderFrame(time); },
  onProgress: (p) => { $('#exportPct').style.width = Math.round(p.progress * 100) + '%';
    $('#exportNote').textContent = p.phase === 'video' ? `Frame ${p.frame}/${p.frames}` : 'Mixing audio…'; }
});
```

Add `seekForExport(time)` beside `syncElements()` (~1449) — it sets `currentTime` but never waits, and offline rendering must.
```js
async function seekForExport(time) {
  const waits = [];
  for (const c of state.clips) {
    if (['text','image','sticker','background'].includes(c.kind)) continue;
    const el = elFor(c); if (!el) continue;
    const tgt = c.inPoint + clamp((time - c.start) * c.speed, 0, Math.max(0, c.dur * c.speed - 0.001));
    if (time < c.start - 1e-6 || time >= c.start + c.dur || Math.abs(el.currentTime - tgt) < 0.001) continue;
    waits.push(new Promise((r) => { el.addEventListener('seeked', r, { once: true });
      el.currentTime = tgt; setTimeout(r, 150); }));
  }
  if (waits.length) await Promise.all(waits);
}
```

## Handling the result
```js
exportMode = false; resizeCanvas(); renderAll();
if (!res.ok) return res.fallback === 'mediarecorder' ? legacyExportVideo() : toast(res.message);
if (res.audioDropped) toast('No audio encoder here — exported video only');
const name = (state.name || 'capedit').replace(/[^\w\-]+/g, '-').toLowerCase();
showExportResult(res.blob, `${name}.${res.extension}`, res.extension);   // ~4457, unchanged
```
Never `play()` — the exporter drives the clock; `showExportResult()`/`download()` already read
`blob.type`. With no AAC encoder the audio is Opus-in-MP4 (Chrome/VLC play it, not every phone gallery).
