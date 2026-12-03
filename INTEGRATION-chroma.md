# Chroma key + masks — integration note

`features/chroma.js` (WebGL2 keyer, CPU fallback) + `features/test-chroma.mjs`; no build step, just add `<script src="features/chroma.js"></script>` beside app.js.

## Where it hooks in

One function: **`drawVisual(clip, time)`** (`app.js:953`). It already computes the crop
rect (`sx, sy, cw, chh` — `app.js:964-968`) and the cover fit (`app.js:970-971`).
Replace only the `ctx.drawImage` at **`app.js:988`**:

```js
const ch = clip.chroma;
let src = el, ox = sx, oy = sy;
if (ch && ch.enabled) {
  src = VitarChroma.apply({ source: el, src: { x: sx, y: sy, w: cw, h: chh },
    width: Math.round(cw), height: Math.round(chh), key: ch.key, mask: ch.mask });
  ox = 0; oy = 0;                       // the keyed canvas is already cropped
}
try { ctx.drawImage(src, ox, oy, cw, chh,
  (-cw * cover) / 2, (-chh * cover) / 2, cw * cover, chh * cover); }
catch (e) { /* element not ready */ }
```

Pass the same `src` to `drawBlurFill` (`app.js:986`) and the glitch copies (`app.js:1004`).

**Why it composes with crop:** `apply()` takes the *cropped* rect and returns a canvas of
exactly that size, so `cover`, `scale`, `x`, `y`, `rotate`, `flipH`, `opacity`, `blend`
and `ctx.filter` run on keyed pixels unchanged — the key happens in source space, before
the transform stack. Mask points are relative to the cropped frame, not the output.

## Per-clip data

`clip.chroma = { enabled, key: { color, similarity, smoothness, spill },
mask: { type: 'none'|'rect'|'ellipse'|'poly', points, feather, invert } }`.
Absent or `enabled: false` means today's behaviour byte for byte. Initialise it as
`c.chroma = null` next to `c.crop` in `addClipFromMedia()` (`app.js:483`), and add a
Chroma section to the Adjust tab beside the crop sliders (`app.js:2594-2597`), calling
`pushHistory()` then `renderAll()`. `points` are normalised 0..1, origin top-left:
rect `[[x0,y0],[x1,y1]]`, ellipse `[[cx,cy],[rx,ry]]`, poly 3–64 `[[x,y],…]`.

## Behaviour and cost

- WebGL2 when available, CPU silently otherwise; never throws — an undecoded video or a
  missing source gives a transparent canvas. Call `apply()` once per clip per frame and
  draw immediately, it reuses one canvas.
- 320×240 on SwiftShader: 9 ms/frame GPU, 5 ms CPU. CPU scales with pixel count, so it
  is a fallback, not a preview path at 1080p.
- `renderFrame()` (`app.js:1396`) drives `drawVisual()`, so export picks this up free.
  Test: `node features/test-chroma.mjs`.
