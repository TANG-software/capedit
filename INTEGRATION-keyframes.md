# Keyframes — integration note

Drop in both files, then make the five edits below. Nothing else changes: `clip.keys`
is plain JSON, so the existing load path (`JSON.parse`, line 1597) round-trips it.

**1. `index.html`** — after the `app.js` tag (line 308):
```html
<script src="features/keyframes.js"></script>
<script src="features/keyframes-ui.js"></script>
```

**2. `addClipFromMedia()`** (511) — add `keys: {}` to the clip literal, beside `adj`.
Same in `addTextClip()` (555) and `addStickerClip()` (2727); the UI needs the object.

**3. `drawVisual()`** (953) — resolve once at the top, then swap the reads:
```js
const lt = time - clip.start;                       // LOCAL clip time
const sc  = VitarKeys.valueAt(clip, 'scale',   lt, clip.scale);
const px  = VitarKeys.valueAt(clip, 'x',       lt, clip.x);
const py  = VitarKeys.valueAt(clip, 'y',       lt, clip.y);
const rot = VitarKeys.valueAt(clip, 'rotate',  lt, clip.rotate);
const op  = VitarKeys.valueAt(clip, 'opacity', lt, clip.opacity);
```
`clip.scale` → `sc` in the `cover` line; `clip.x`/`clip.y` in both `ctx.translate`
calls (glitch loop too); `clip.rotate` in `ctx.rotate`; `clip.opacity` in
`ctx.globalAlpha`. Crop: `valueAt(clip,'crop.l',lt,cr.l)` etc. at the `sx/sy/cw/chh`
block, so crop edges animate too.

**4. `drawText()`** (1237) — `const col = VitarKeys.valueAt(clip,'text.color', time-clip.start, txt.color)`
and pass `col` to `drawTextString()` instead of `txt.color`. Resolve `clip.opacity`
and `text.size` the same way.

**5. `adjustPanel()`** (2464) — the sliders, then the editor:
```js
const setProp = (c, p, v) => {                      // auto-key on a keyed prop
  const lt = t - c.start;
  if (VitarKeys.keyIndexAt(c, p, lt) >= 0) VitarKeys.addKey(c, p, lt, v);
  else c[p] = v;
};
```
Replace each `onRange($('#adjScale'), v => c.scale = v)` with `setProp(c,'scale',v)`
(and `adjX`/`adjY`/`adjRot`/`adjOp`). Then append a host and mount:
```js
const host = document.createElement('div'); panelBody.appendChild(host);
VitarKeysUI.mount(host, c, [
  { key:'scale', label:'Scale', min:.2, max:3, step:.01 },
  { key:'x', label:'X', min:-.5, max:.5, step:.01 },
  { key:'y', label:'Y', min:-.5, max:.5, step:.01 },
  { key:'rotate', label:'Rotate', step:1 },
  { key:'opacity', label:'Opacity', min:0, max:1, step:.01 },
  { key:'text.color', label:'Text colour', kind:'color' },
], { getTime: () => Math.max(0, Math.min(c.dur, t - c.start)),
     onChange: () => { renderFrame(t); pushHistory(); } });
```
**Also:** `splitAtPlayhead()` (1955) must rebase the right-hand copy — subtract the
split offset from every `k.t` and add a key on the split line, or the halves jump.
`copyClip()`/`pasteClip()` need nothing; the deep clone carries `keys`. **Audio:** line
1471, use `VitarKeys.valueAt(c,'volume', time - c.start, c.volume)`.
**Test:** `node features/test-keyframes.mjs` — 44 assertions, headless Chromium.
