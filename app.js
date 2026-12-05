/* CapEdit — mobile-first video editor engine (single page, offline, no server) */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const ASPECTS = { '9:16': [9, 16], '1:1': [1, 1], '16:9': [16, 9], '4:5': [4, 5], '3:4': [3, 4], '21:9': [21, 9] };

const LOOKS = {
  none: { n: 'Original' },
  warm: { n: 'Warm', b: 1.03, c: 1.05, s: 1.18, h: -6, sep: 0.1 },
  golden: { n: 'Golden hour', b: 1.07, c: 1.02, s: 1.22, h: -10, sep: 0.18 },
  sunset: { n: 'Sunset', b: 1.02, c: 1.08, s: 1.3, h: -14, sep: 0.12 },
  cool: { n: 'Cool', b: 1.03, c: 1.04, s: 1.12, h: 16 },
  teal: { n: 'Teal & orange', c: 1.16, s: 1.2, h: 8 },
  night: { n: 'Night', b: 0.86, c: 1.14, s: 1.05, h: 22 },
  bw: { n: 'B & W', c: 1.12, gray: true },
  noir: { n: 'Noir', c: 1.45, b: 0.9, gray: true },
  mono: { n: 'Mono soft', c: 0.95, b: 1.08, gray: true },
  vivid: { n: 'Vivid', c: 1.12, s: 1.55 },
  punch: { n: 'Punch', c: 1.22, s: 1.35, b: 1.02 },
  fade: { n: 'Fade', b: 1.09, c: 0.88, s: 0.78 },
  matte: { n: 'Matte', b: 1.1, c: 0.82, s: 0.9 },
  vintage: { n: 'Vintage', b: 1.06, c: 0.95, s: 0.95, sep: 0.45 },
  retro: { n: 'Retro', b: 1.04, c: 0.98, s: 1.1, sep: 0.3, h: -6 },
  film: { n: 'Film', c: 1.1, s: 0.92, sep: 0.12 },
  cinematic: { n: 'Cinematic', b: 0.95, c: 1.22, s: 0.88 },
  drama: { n: 'Drama', b: 0.92, c: 1.35, s: 1.05 },
  dream: { n: 'Dream', b: 1.12, s: 1.2, blur: 0.6 },
  soft: { n: 'Soft', b: 1.06, c: 0.94, s: 1.05 },
  crisp: { n: 'Crisp', c: 1.18, s: 1.1, b: 1.02 },
  sepia: { n: 'Sepia', sep: 0.85, c: 1.05 },
  neon: { n: 'Neon', s: 1.8, c: 1.15, h: -20 },
};

const FILTERS = LOOKS; // older projects store a key here; the keys still resolve

const BLENDS = ['source-over', 'screen', 'multiply', 'overlay', 'lighten', 'darken', 'color-dodge', 'soft-light', 'difference'];

const EASINGS = {
  smooth: (p) => p * p * (3 - 2 * p),
  linear: (p) => p,
  easeIn: (p) => p * p,
  easeOut: (p) => 1 - (1 - p) * (1 - p),
  back: (p) => {
    const c = 1.70158;
    const q = p - 1;
    return 1 + (c + 1) * q * q * q + c * q * q;
  },
};

/* Every entry is a recipe: `k` is the primitive, the rest are its parameters.
   The renderer turns a recipe plus a 0..1 progress into a draw state. */
const TRANSITIONS = {
  none: { n: 'None', k: 'none' },

  dissolve: { n: 'Dissolve', k: 'alpha' },
  fadeBlack: { n: 'From black', k: 'alpha', tint: '#000000' },
  fadeWhite: { n: 'Flash white', k: 'alpha', tint: '#ffffff' },
  glowIn: { n: 'Glow in', k: 'alpha', tint: '#7c5cff', soft: 1 },

  slideUp: { n: 'Slide up', k: 'slide', dx: 0, dy: 1 },
  slideDown: { n: 'Slide down', k: 'slide', dx: 0, dy: -1 },
  slideLeft: { n: 'Slide left', k: 'slide', dx: 1, dy: 0 },
  slideRight: { n: 'Slide right', k: 'slide', dx: -1, dy: 0 },
  slideUpLeft: { n: 'Slide up-left', k: 'slide', dx: 1, dy: 1 },
  slideUpRight: { n: 'Slide up-right', k: 'slide', dx: -1, dy: 1 },
  slideDownLeft: { n: 'Slide down-left', k: 'slide', dx: 1, dy: -1 },
  slideDownRight: { n: 'Slide down-right', k: 'slide', dx: -1, dy: -1 },

  wipeLeft: { n: 'Wipe →', k: 'wipe', edge: 'left' },
  wipeRight: { n: 'Wipe ←', k: 'wipe', edge: 'right' },
  wipeUp: { n: 'Wipe ↑', k: 'wipe', edge: 'top' },
  wipeDown: { n: 'Wipe ↓', k: 'wipe', edge: 'bottom' },
  wipeDiag: { n: 'Wipe diagonal', k: 'wipe', edge: 'diag' },
  wipeDiag2: { n: 'Wipe diagonal 2', k: 'wipe', edge: 'diag2' },

  circle: { n: 'Circle open', k: 'circle' },
  iris: { n: 'Iris', k: 'iris' },
  diamond: { n: 'Diamond', k: 'poly', sides: 4, rot: 0 },
  triangle: { n: 'Triangle', k: 'poly', sides: 3, rot: -Math.PI / 2 },
  star: { n: 'Star', k: 'poly', sides: 5, rot: -Math.PI / 2, inner: 0.45 },
  hexagon: { n: 'Hexagon', k: 'poly', sides: 6, rot: 0 },

  blindsH: { n: 'Blinds →', k: 'blinds', n: 8, vertical: false },
  blindsV: { n: 'Blinds ↓', k: 'blinds', n: 8, vertical: true },
  splitH: { n: 'Split →←', k: 'split', vertical: false },
  splitV: { n: 'Split ↑↓', k: 'split', vertical: true },

  zoom: { n: 'Zoom in', k: 'zoom', from: 1.35 },
  zoomOut: { n: 'Zoom out', k: 'zoom', from: 0.7 },
  spin: { n: 'Spin in', k: 'spin', deg: 90 },
  spinOut: { n: 'Spin out', k: 'spin', deg: -90 },
  drop: { n: 'Drop in', k: 'slide', dx: 0, dy: -0.8, soft: 1 },
  rise: { n: 'Rise', k: 'slide', dx: 0, dy: 0.55, soft: 1 },
  swing: { n: 'Swing', k: 'spin', deg: 12 },

  blurIn: { n: 'Blur in', k: 'blur' },
  whip: { n: 'Whip pan', k: 'whip' },
  glitch: { n: 'Glitch', k: 'glitch' },
  shake: { n: 'Shake', k: 'shake' },
  pulse: { n: 'Pulse', k: 'pulse' },
};

const TRANSITION_GROUPS = [
  ['Basic', ['dissolve', 'fadeBlack', 'fadeWhite', 'glowIn']],
  ['Slide', ['slideUp', 'slideDown', 'slideLeft', 'slideRight', 'slideUpLeft', 'slideUpRight', 'slideDownLeft', 'slideDownRight']],
  ['Wipe', ['wipeLeft', 'wipeRight', 'wipeUp', 'wipeDown', 'wipeDiag', 'wipeDiag2']],
  ['Shapes', ['circle', 'iris', 'diamond', 'triangle', 'star', 'hexagon']],
  ['Bars', ['blindsH', 'blindsV', 'splitH', 'splitV']],
  ['Motion', ['zoom', 'zoomOut', 'spin', 'spinOut', 'drop', 'rise', 'swing']],
  ['Effects', ['blurIn', 'whip', 'glitch', 'shake', 'pulse']],
];

const TEXT_ANIMS = [
  ['none', 'None'],
  ['fade', 'Fade'],
  ['slideUp', 'Slide up'],
  ['slideDown', 'Slide down'],
  ['slideLeft', 'Slide left'],
  ['slideRight', 'Slide right'],
  ['pop', 'Pop'],
  ['scaleIn', 'Scale in'],
  ['rotateIn', 'Rotate in'],
  ['type', 'Typewriter'],
  ['wordIn', 'Word by word'],
  ['bounce', 'Bounce'],
  ['wave', 'Wave'],
  ['blurIn', 'Blur in'],
  ['glow', 'Glow'],
];

/* --------------------------------------------------------------- stickers */

const EMOJIS = ['😀','😄','😂','🥹','😍','🥳','😎','🤩','😭','😱','🤔','😴','🙌','👏','👍','👎','✌️','🤞','💪','🙏','👀','🧠','🔥','✨','⭐','🌟','💫','⚡','💥','💯','❤️','🧡','💛','💚','💙','💜','🖤','🤍','💖','💘','💝','🎉','🎊','🎁','🏆','🥇','🎯','🎬','📸','🎵','🎧','🎤','📢','💬','💭','✅','❌','❗','❓','💡','🚀','🌈','☀️','🌙','☁️','🌊','🍕','☕','🍦','🐶','🐱','🦄','🌸','🌻','🍀','🇮🇳','🪔','🥁','🕺','💃'];

const STICKER_SHAPES = ['star', 'heart', 'sparkle', 'arrow', 'bubble', 'blob', 'ring', 'bolt', 'crown', 'flower', 'check', 'play'];

/* every shape is drawn centred on 0,0 inside a box of size s */
function stickerPath(ctx, shape, s, color) {
  const r = s / 2;
  ctx.save();
  ctx.fillStyle = color || '#ffd166';
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = Math.max(1.5, s * 0.02);
  ctx.lineJoin = 'round';
  const star = (n, outer, inner) => {
    ctx.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const rad = i % 2 ? inner : outer;
      const ang = (Math.PI / n) * i - Math.PI / 2;
      const x = Math.cos(ang) * rad,
        y = Math.sin(ang) * rad;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  };
  if (shape === 'star') star(5, r, r * 0.45);
  else if (shape === 'sparkle') star(4, r, r * 0.28);
  else if (shape === 'heart') {
    ctx.beginPath();
    ctx.moveTo(0, r * 0.75);
    ctx.bezierCurveTo(-r * 1.4, -r * 0.15, -r * 0.5, -r * 0.95, 0, -r * 0.35);
    ctx.bezierCurveTo(r * 0.5, -r * 0.95, r * 1.4, -r * 0.15, 0, r * 0.75);
    ctx.closePath();
  } else if (shape === 'arrow') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.9, -r * 0.28);
    ctx.lineTo(r * 0.1, -r * 0.28);
    ctx.lineTo(r * 0.1, -r * 0.62);
    ctx.lineTo(r, 0);
    ctx.lineTo(r * 0.1, r * 0.62);
    ctx.lineTo(r * 0.1, r * 0.28);
    ctx.lineTo(-r * 0.9, r * 0.28);
    ctx.closePath();
  } else if (shape === 'bubble') {
    const w = r * 1.9, h = r * 1.35;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(-w / 2, -h / 2 - r * 0.1, w, h, r * 0.35) : ctx.rect(-w / 2, -h / 2 - r * 0.1, w, h);
    ctx.moveTo(-w * 0.15, h / 2 - r * 0.1);
    ctx.lineTo(-w * 0.05, h / 2 + r * 0.45);
    ctx.lineTo(w * 0.15, h / 2 - r * 0.1);
  } else if (shape === 'blob') {
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const ang = (Math.PI * 2 * i) / 40;
      const rad = r * (0.82 + 0.18 * Math.sin(ang * 3 + 0.6) + 0.06 * Math.cos(ang * 5));
      const x = Math.cos(ang) * rad,
        y = Math.sin(ang) * rad;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  } else if (shape === 'ring') {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2, true);
  } else if (shape === 'bolt') {
    ctx.beginPath();
    ctx.moveTo(r * 0.15, -r);
    ctx.lineTo(-r * 0.5, r * 0.12);
    ctx.lineTo(-r * 0.02, r * 0.12);
    ctx.lineTo(-r * 0.2, r);
    ctx.lineTo(r * 0.55, -r * 0.12);
    ctx.lineTo(r * 0.05, -r * 0.12);
    ctx.closePath();
  } else if (shape === 'crown') {
    ctx.beginPath();
    ctx.moveTo(-r, r * 0.5);
    ctx.lineTo(-r, -r * 0.5);
    ctx.lineTo(-r * 0.45, -r * 0.05);
    ctx.lineTo(0, -r * 0.72);
    ctx.lineTo(r * 0.45, -r * 0.05);
    ctx.lineTo(r, -r * 0.5);
    ctx.lineTo(r, r * 0.5);
    ctx.closePath();
  } else if (shape === 'flower') {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 3) * i;
      ctx.ellipse(Math.cos(ang) * r * 0.52, Math.sin(ang) * r * 0.52, r * 0.42, r * 0.42, 0, 0, Math.PI * 2);
    }
  } else if (shape === 'check') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.7, 0);
    ctx.lineTo(-r * 0.15, r * 0.55);
    ctx.lineTo(r * 0.75, -r * 0.6);
    ctx.lineWidth = s * 0.16;
    ctx.strokeStyle = color || '#2ee6a8';
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
    return;
  } else if (shape === 'play') {
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, -r * 0.8);
    ctx.lineTo(r * 0.8, 0);
    ctx.lineTo(-r * 0.5, r * 0.8);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/* ------------------------------------------------------------ backgrounds */

const BACKGROUNDS = [
  { id: 'g-sunset', n: 'Sunset', type: 'linear', a: '#ff9a3c', b: '#c2185b', angle: 135 },
  { id: 'g-ocean', n: 'Ocean', type: 'linear', a: '#2e6bff', b: '#0a1a3c', angle: 160 },
  { id: 'g-mint', n: 'Mint', type: 'linear', a: '#2ee6a8', b: '#0b6b52', angle: 135 },
  { id: 'g-violet', n: 'Violet', type: 'linear', a: '#8f6bff', b: '#241a4d', angle: 150 },
  { id: 'g-peach', n: 'Peach', type: 'linear', a: '#ffd9b0', b: '#ff8a80', angle: 120 },
  { id: 'g-slate', n: 'Slate', type: 'linear', a: '#3a4252', b: '#12151c', angle: 160 },
  { id: 'g-rose', n: 'Rose', type: 'linear', a: '#ff6fa5', b: '#6a1b4d', angle: 140 },
  { id: 'g-lime', n: 'Lime', type: 'linear', a: '#d6ff5e', b: '#2f6b1f', angle: 130 },
  { id: 'g-sky', n: 'Sky', type: 'linear', a: '#a5e6ff', b: '#2b6cff', angle: 150 },
  { id: 'g-coal', n: 'Coal', type: 'linear', a: '#20242e', b: '#05060a', angle: 160 },
  { id: 'g-saffron', n: 'Saffron', type: 'linear', a: '#ffb347', b: '#1f7a3f', angle: 140 },
  { id: 'g-mono', n: 'Mono', type: 'linear', a: '#f2f2f2', b: '#8b8b8b', angle: 140 },
  { id: 's-ink', n: 'Ink', type: 'solid', a: '#0e0f13' },
  { id: 's-white', n: 'White', type: 'solid', a: '#ffffff' },
  { id: 's-cream', n: 'Cream', type: 'solid', a: '#f3ead6' },
  { id: 's-black', n: 'Black', type: 'solid', a: '#000000' },
  { id: 'p-dots', n: 'Dots', type: 'pattern', pattern: 'dots', a: '#12141a', b: '#2ee6a8' },
  { id: 'p-stripes', n: 'Stripes', type: 'pattern', pattern: 'stripes', a: '#1b1030', b: '#7c5cff' },
  { id: 'p-grid', n: 'Grid', type: 'pattern', pattern: 'grid', a: '#0d1117', b: '#243447' },
  { id: 'p-waves', n: 'Waves', type: 'pattern', pattern: 'waves', a: '#0a1a2f', b: '#2e6bff' },
  { id: 'p-confetti', n: 'Confetti', type: 'pattern', pattern: 'confetti', a: '#1a1030', b: '#ff6fa5' },
  { id: 'p-rings', n: 'Rings', type: 'pattern', pattern: 'rings', a: '#120f1c', b: '#8f6bff' },
  { id: 'p-zig', n: 'Zigzag', type: 'pattern', pattern: 'zigzag', a: '#141018', b: '#ffb347' },
  { id: 'p-checker', n: 'Checker', type: 'pattern', pattern: 'checker', a: '#101216', b: '#232a35' },
];

const STICKER_ANIMS = [
  ['pop', 'Pop in'],
  ['float', 'Float'],
  ['bounce', 'Bounce'],
  ['spin', 'Spin'],
  ['pulse', 'Pulse'],
  ['none', 'Still'],
];

const FONTS = {
  sans: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "Courier New", monospace',
  impact: '"Arial Black", Impact, system-ui, sans-serif',
};

/* ------------------------------------------------------------------ state */

const state = {
  name: 'Untitled project',
  aspect: '9:16',
  bg: { mode: 'blur', color: '#000000', blur: 26, dim: 0.18 },
  clips: [],
  tracks: [
    { id: 'V1', kind: 'visual', label: 'Main' },
    { id: 'T1', kind: 'text', label: 'Text' },
    { id: 'A1', kind: 'audio', label: 'Audio' },
  ],
};

const media = {}; // mediaId -> {id, kind, name, url, blob, duration, w, h}
let t = 0;
let playing = false;
let pps = 70; // pixels per second on the timeline
let selectedId = null;
let activeTab = 'media';
let exportMode = false;
let history = [];
let future = [];

const canvas = $('#stage');
const ctx = canvas.getContext('2d');
const stageWrap = $('#stageWrap');

/* ------------------------------------------------------------------ media */

/* A still strip per media: a frame for video, the picture for images, a
   waveform for audio. Used as the repeating background of timeline clips. */
async function makeStrip(m) {
  try {
    if (m.kind === 'image') {
      m.strip = m.url;
      return;
    }
    if (m.kind === 'video') {
      const v = document.createElement('video');
      v.src = m.url;
      v.muted = true;
      v.playsInline = true;
      await new Promise((res) => {
        v.onloadeddata = res;
        v.onerror = res;
        setTimeout(res, 1200);
        v.load();
      });
      try {
        v.currentTime = Math.min(1, (v.duration || 2) * 0.35);
        await new Promise((res) => {
          v.onseeked = res;
          setTimeout(res, 700);
        });
      } catch (e) {}
      const h = 64;
      const w = Math.max(24, Math.round((h * (v.videoWidth || 16)) / (v.videoHeight || 9)));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d').drawImage(v, 0, 0, w, h);
      m.strip = c.toDataURL('image/jpeg', 0.6);
      return;
    }
    if (m.kind === 'audio') {
      const buf = await decodeBlobAudio(m.blob);
      const d = buf.getChannelData(0);
      const bars = 320;
      const step = Math.max(1, Math.floor(d.length / bars));
      const peaks = new Float32Array(bars);
      let max = 0.0001;
      for (let i = 0; i < bars; i++) {
        let peak = 0;
        for (let j = 0; j < step; j += 8) {
          const v2 = Math.abs(d[i * step + j] || 0);
          if (v2 > peak) peak = v2;
        }
        peaks[i] = peak;
        if (peak > max) max = peak;
      }
      const c = document.createElement('canvas');
      c.width = bars;
      c.height = 60;
      const g = c.getContext('2d');
      g.fillStyle = 'rgba(255,255,255,.78)';
      for (let i = 0; i < bars; i++) {
        const hh = Math.max(1, (peaks[i] / max) * 56);
        g.fillRect(i, 30 - hh / 2, 1, hh);
      }
      m.strip = c.toDataURL('image/png');
    }
  } catch (e) {
    m.strip = '';
  }
}

/* once a strip exists, repaint the timeline so the clip shows it */
function afterStrip(m) {
  makeStrip(m).then(() => {
    try {
      renderTimeline();
      if (activeTab === 'media') renderPanel();
    } catch (e) {}
  });
}

function addMediaFromFile(file) {
  return new Promise((resolve) => {
    const kind = file.type.startsWith('video') ? 'video' : file.type.startsWith('audio') ? 'audio' : file.type.startsWith('image') ? 'image' : null;
    if (!kind) return resolve(null);
    const url = URL.createObjectURL(file);
    const id = uid();
    if (kind === 'image') {
      const im = new Image();
      im.onload = () => {
        media[id] = { id, kind, name: file.name, url, blob: file, duration: 5, w: im.naturalWidth, h: im.naturalHeight };
        afterStrip(media[id]);
        resolve(id);
      };
      im.onerror = () => resolve(null);
      im.src = url;
    } else {
      const v = document.createElement(kind === 'audio' ? 'audio' : 'video');
      v.preload = 'metadata';
      v.playsInline = true;
      v.muted = true;
      v.onloadedmetadata = () => {
        const d = isFinite(v.duration) && v.duration > 0 ? v.duration : 10;
        media[id] = { id, kind, name: file.name, url, blob: file, duration: d, w: v.videoWidth || 0, h: v.videoHeight || 0 };
        afterStrip(media[id]);
        resolve(id);
      };
      v.onerror = () => resolve(null);
      v.src = url;
    }
  });
}

async function importFiles(files) {
  const list = Array.from(files || []);
  if (!list.length) return;
  toast('Importing ' + list.length + ' file(s)…');
  for (const f of list) {
    const id = await addMediaFromFile(f);
    if (id) {
      addClipFromMedia(id);
      const m = media[id];
      if (m && m.blob) {
        LIB.putFile({
          id,
          name: m.name,
          kind: m.kind,
          type: m.blob.type,
          duration: m.duration,
          w: m.w,
          h: m.h,
          size: m.blob.size,
          blob: m.blob,
          added: Date.now(),
        }).catch(() => {});
      }
    }
  }
  pushHistory();
  renderAll();
  toast('Added to timeline');
}

/* ------------------------------------------------------- picture in picture
   A second video track that draws over the main one. The overlay clip is just a
   normal clip on V2: scale it, move it, crop it. */

function ensureOverlayTrack() {
  if (state.tracks.some((t) => t.id === 'V2')) return;
  const at = state.tracks.findIndex((t) => t.id === 'V1');
  state.tracks.splice(at >= 0 ? at + 1 : 0, 0, { id: 'V2', kind: 'visual', label: 'Overlay' });
}

function addAsOverlay(mediaId) {
  const m = media[mediaId];
  if (!m) return;
  ensureOverlayTrack();
  const c = addClipFromMedia(mediaId, 'V2');
  if (!c) return;
  c.start = Math.max(0, t);
  c.scale = 0.34;
  c.x = 0.29;
  c.y = -0.32;
  c.name = m.name + ' · PiP';
  c.crop = { l: 0, r: 0, t: 0, b: 0 };
  selectedId = c.id;
  pushHistory();
  renderAll();
  setTab('adjust');
  toast('Added as an overlay — drag the sliders to place it');
}

function makePiP() {
  const c = getClip(selectedId);
  if (!c || (c.kind !== 'video' && c.kind !== 'image')) return toast('Select a video or image first');
  ensureOverlayTrack();
  if (c.trackId !== 'V2') c.trackId = 'V2';
  c.scale = 0.34;
  c.x = 0.29;
  c.y = -0.32;
  c.crop = c.crop || { l: 0, r: 0, t: 0, b: 0 };
  pushHistory();
  renderAll();
  toast('Now a picture-in-picture overlay');
}

function targetTrackFor(kind) {
  if (kind === 'audio') return 'A1';
  if (kind === 'text') return 'T1';
  return 'V1';
}

function addClipFromMedia(mediaId, trackId) {
  const m = media[mediaId];
  if (!m) return null;
  const track = trackId || targetTrackFor(m.kind);
  const clip = {
    id: uid(),
    trackId: track,
    kind: m.kind,
    mediaId,
    name: m.name,
    start: track === 'V1' || track === 'T1' ? endOfTrack(track) : Math.max(0, t),
    dur: m.kind === 'image' ? 4 : Math.min(m.duration, 600),
    inPoint: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    filter: 'none',
    adj: { b: 1, c: 1, s: 1, h: 0 },
    keys: {},
    x: 0,
    y: 0,
    scale: 1,
    rotate: 0,
    opacity: 1,
    flipH: false,
    noise: false,
    text: {
      str: m.kind === 'text' ? '' : '',
      size: 64,
      color: '#ffffff',
      font: 'sans',
      bg: 'none',
      stroke: true,
      anim: 'fade',
      align: 'center',
    },
  };
  state.clips.push(clip);
  selectedId = clip.id;
  return clip;
}

function addTextClip(str) {
  const clip = {
    id: uid(),
    trackId: 'T1',
    kind: 'text',
    mediaId: null,
    name: 'Text',
    start: t,
    dur: 3,
    inPoint: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    filter: 'none',
    adj: { b: 1, c: 1, s: 1, h: 0 },
    keys: {},
    x: 0,
    y: 0.28,
    scale: 1,
    rotate: 0,
    opacity: 1,
    flipH: false,
    noise: false,
    text: { str: str || 'Your text', size: 64, color: '#ffffff', font: 'sans', bg: 'none', stroke: true, anim: 'fade', align: 'center' },
  };
  state.clips.push(clip);
  selectedId = clip.id;
  pushHistory();
  renderAll();
  setTab('text');
  return clip;
}

const getClip = (id) => state.clips.find((c) => c.id === id);
const clipsOn = (trackId) => state.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
const endOfTrack = (trackId) => clipsOn(trackId).reduce((m, c) => Math.max(m, c.start + c.dur), 0);
const projectDuration = () => state.clips.reduce((m, c) => Math.max(m, c.start + c.dur), 0) || 10;

/* ------------------------------------------------------------- audio graph */

let ac = null;
let master = null;
let streamDest = null;

function ensureAudioCtx() {
  if (ac) return ac;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ac = new AC();
  master = ac.createGain();
  master.gain.value = 1;
  master.connect(ac.destination);
  streamDest = ac.createMediaStreamDestination();
  master.connect(streamDest);
  return ac;
}

/* One audio graph per clip element, built once and never rebuilt:
   createMediaElementSource() may only be called a single time per element,
   so "voice clean" is a bypass on filter parameters, not a re-wire. */
function ensureAudio(clip) {
  if (!ac) return null;
  const el = audioSourceEl(clip);
  if (!el || clip.kind === 'image') return null;
  if (clip._nodes && clip._nodes.src) return clip._nodes;
  try {
    const src = ac.createMediaElementSource(el);
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 10;
    const cut = ac.createBiquadFilter();
    cut.type = 'peaking';
    cut.frequency.value = 240;
    cut.Q.value = 1.1;
    cut.gain.value = 0;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = 0;
    comp.ratio.value = 1;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    const gain = ac.createGain();
    gain.gain.value = 0;
    src.connect(hp);
    hp.connect(cut);
    cut.connect(comp);
    comp.connect(gain);
    gain.connect(master);
    clip._nodes = { src, hp, cut, comp, gain, el };
    el.muted = false;
    if (clip.cleanMediaId && clip._el && clip._el !== el) clip._el.muted = true;
    applyNoise(clip);
  } catch (e) {
    clip._nodes = { src: null, gain: null };
  }
  return clip._nodes;
}

/* Voice clean: high-pass (kills rumble/hum) + presence cut (nasal hiss) +
   gentle compressor. Off = every stage is a true pass-through. */
function applyNoise(clip) {
  const n = clip._nodes;
  if (!n || !n.hp) return;
  const on = !!clip.noise;
  n.hp.frequency.value = on ? 95 : 10;
  n.cut.gain.value = on ? -4 : 0;
  n.comp.threshold.value = on ? -30 : 0;
  n.comp.ratio.value = on ? 3.2 : 1;
}

/* ------------------------------------------------------------- media elems */

const hidden = $('#mediaHost');

function elFor(clip) {
  if (clip.kind === 'text') return null;
  const m = media[clip.mediaId];
  if (!m) return null;
  if (!clip._el) {
    if (m.kind === 'image') {
      const im = new Image();
      im.src = m.url;
      clip._el = im;
    } else {
      const v = document.createElement(m.kind === 'audio' ? 'audio' : 'video');
      v.src = m.url;
      v.preload = 'auto';
      v.playsInline = true;
      v.muted = true;
      v.loop = false;
      hidden.appendChild(v);
      clip._el = v;
      if (ac) ensureAudio(clip);
    }
  }
  return clip._el;
}

/* A denoised copy of a clip's audio lives in its own media entry; it plays in
   step with the picture while the video element itself is muted. */
function cleanElFor(clip) {
  if (!clip.cleanMediaId) return null;
  const m = media[clip.cleanMediaId];
  if (!m) return null;
  if (!clip._cleanEl) {
    const a = document.createElement('audio');
    a.src = m.url;
    a.preload = 'auto';
    a.playsInline = true;
    a.muted = true;
    hidden.appendChild(a);
    clip._cleanEl = a;
  }
  return clip._cleanEl;
}

function audioSourceEl(clip) {
  if (clip.kind === 'image' || clip.kind === 'text') return null;
  return cleanElFor(clip) || elFor(clip);
}

/* ------------------------------------------------------------------ canvas */

function outSize() {
  const [aw, ah] = ASPECTS[state.aspect] || ASPECTS['9:16'];
  const short = exportMode ? EXPORT.short : 540;
  const r = aw / ah;
  let W, H;
  if (r <= 1) {
    W = Math.round(short * r);
    H = short;
  } else {
    H = Math.round(short / r);
    W = short;
  }
  return { W, H };
}

function resizeCanvas() {
  const { W, H } = outSize();
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  layoutStage();
}

let stageObserver = null;

function watchStage() {
  if (stageObserver || typeof ResizeObserver === 'undefined') return;
  stageObserver = new ResizeObserver(() => layoutStage());
  stageObserver.observe(stageWrap);
}

function layoutStage() {
  const box = stageWrap.getBoundingClientRect();
  const pad = 16;
  const aw = canvas.width,
    ah = canvas.height;
  const s = Math.min((box.width - pad) / aw, (box.height - pad) / ah);
  canvas.style.width = Math.max(60, Math.floor(aw * s)) + 'px';
  canvas.style.height = Math.max(60, Math.floor(ah * s)) + 'px';
}

function lookStr(clip) {
  const L = LOOKS[clip.filter] || LOOKS.none;
  const k = clip.lookIntensity == null ? 1 : clip.lookIntensity;
  if (!L || L === LOOKS.none || k <= 0) return '';
  const m = (v) => 1 + ((v == null ? 1 : v) - 1) * k;
  const out = [`brightness(${m(L.b).toFixed(3)})`, `contrast(${m(L.c).toFixed(3)})`, `saturate(${m(L.s).toFixed(3)})`];
  if (L.gray) out.push(`grayscale(${k.toFixed(2)})`);
  if (L.h) out.push(`hue-rotate(${(L.h * k).toFixed(1)}deg)`);
  if (L.sep) out.push(`sepia(${(L.sep * k).toFixed(2)})`);
  if (L.blur) out.push(`blur(${(L.blur * k).toFixed(2)}px)`);
  return out.join(' ');
}

function filterStr(clip) {
  const a = clip.adj || { b: 1, c: 1, s: 1, h: 0 };
  const look = lookStr(clip);
  // an identity filter still forces Skia down the slow path, so say 'none'
  const plain = a.b === 1 && a.c === 1 && a.s === 1 && !a.h && (!clip.filter || clip.filter === 'none');
  if (plain && (!look || look === 'none')) return 'none';
  return `brightness(${a.b}) contrast(${a.c}) saturate(${a.s}) hue-rotate(${a.h}deg) ${look}`.trim();
}

/* entry transition: works when the clip overlaps the one before it */
function clipProgress(clip, time) {
  return clip.dur > 0 ? clamp((time - clip.start) / clip.dur, 0, 1) : 0;
}

function fadeAlpha(clip, time) {
  const p = clipProgress(clip, time);
  let a = 1;
  if (clip.fadeIn > 0) a = Math.min(a, (time - clip.start) / clip.fadeIn);
  if (clip.fadeOut > 0) a = Math.min(a, (clip.start + clip.dur - time) / clip.fadeOut);
  return clamp(a, 0, 1);
}

/* Turns a recipe + progress into a draw state. Pure maths, no canvas. */
function stateFor(def, p, W, H, easeName) {
  const ease = EASINGS[easeName] || EASINGS.smooth;
  const e = clamp(ease(clamp(p, 0, 1)), -0.5, 1.6);
  const st = { alpha: 1, dx: 0, dy: 0, scale: 1, rotate: 0, blur: 0, path: null, glitch: 0, tint: null, tintA: 0 };
  const k = (def && def.k) || 'none';
  const q = 1 - e;
  if (k === 'alpha') {
    st.alpha = e;
    if (def.tint) {
      st.tint = def.tint;
      st.tintA = q * (def.soft ? 0.7 : 1);
    }
  } else if (k === 'slide') {
    st.dx = q * W * (def.dx || 0);
    st.dy = q * H * (def.dy || 0);
    st.alpha = Math.min(1, e * 2.4);
  } else if (k === 'wipe') {
    const edge = def.edge || 'left';
    st.alpha = 1;
    if (edge === 'left') st.path = { t: 'rect', x: 0, y: 0, w: W * e, h: H };
    else if (edge === 'right') st.path = { t: 'rect', x: W - W * e, y: 0, w: W * e, h: H };
    else if (edge === 'top') st.path = { t: 'rect', x: 0, y: 0, w: W, h: H * e };
    else if (edge === 'bottom') st.path = { t: 'rect', x: 0, y: H - H * e, w: W, h: H * e };
    else st.path = { t: 'diag', p: e, flip: edge === 'diag2' };
  } else if (k === 'circle') {
    st.path = { t: 'circle', r: Math.max(W, H) * 0.78 * e };
  } else if (k === 'iris') {
    st.path = { t: 'circle', r: Math.max(W, H) * 0.52 * e };
    st.alpha = Math.min(1, e * 1.6);
  } else if (k === 'poly') {
    st.path = { t: 'poly', sides: def.sides || 5, rot: def.rot || 0, inner: def.inner || 0, r: Math.max(W, H) * 0.85 * e };
  } else if (k === 'blinds') {
    st.path = { t: 'blinds', n: def.n || 8, vertical: !!def.vertical, p: e };
  } else if (k === 'split') {
    st.path = { t: 'split', vertical: !!def.vertical, p: e };
  } else if (k === 'zoom') {
    const from = def.from == null ? 1.3 : def.from;
    st.scale = from + (1 - from) * e;
    st.alpha = Math.min(1, e * 1.5);
  } else if (k === 'spin') {
    st.rotate = q * (def.deg || 90);
    st.scale = 0.72 + 0.28 * e;
    st.alpha = Math.min(1, e * 1.4);
  } else if (k === 'blur') {
    st.blur = q * 26;
    st.alpha = e;
  } else if (k === 'whip') {
    st.dx = q * W * 0.55;
    st.blur = q * 30;
    st.alpha = Math.min(1, e * 1.6);
  } else if (k === 'glitch') {
    st.glitch = q;
    st.alpha = Math.min(1, 0.25 + e);
  } else if (k === 'shake') {
    st.dx = Math.sin(e * 60) * 16 * q;
    st.dy = Math.cos(e * 47) * 10 * q;
    st.alpha = Math.min(1, e * 2);
  } else if (k === 'pulse') {
    st.scale = 0.86 + 0.14 * e;
    st.alpha = e;
  }
  return st;
}

function mergeStates(base, extra) {
  if (!extra) return base;
  base.alpha *= extra.alpha;
  base.dx += extra.dx;
  base.dy += extra.dy;
  base.scale *= extra.scale;
  base.rotate += extra.rotate;
  base.blur = Math.max(base.blur, extra.blur);
  base.glitch = Math.max(base.glitch, extra.glitch);
  if (!base.path && extra.path) base.path = extra.path;
  if (!base.tint && extra.tint) {
    base.tint = extra.tint;
    base.tintA = extra.tintA;
  }
  return base;
}

/* Combines the incoming and outgoing transitions of one clip. */
function transitionState(clip, time, W, H) {
  let st = { alpha: 1, dx: 0, dy: 0, scale: 1, rotate: 0, blur: 0, path: null, glitch: 0, tint: null, tintA: 0 };
  const ti = clip.transIn;
  if (ti && ti.type && ti.type !== 'none') {
    const d = Math.max(0.08, ti.dur || 0.6);
    if (time < clip.start + d) {
      st = mergeStates(st, stateFor(TRANSITIONS[ti.type] || {}, (time - clip.start) / d, W, H, ti.ease));
    }
  }
  const to = clip.transOut;
  if (to && to.type && to.type !== 'none') {
    const d = Math.max(0.08, to.dur || 0.6);
    const t0 = clip.start + clip.dur - d;
    if (time > t0) {
      st = mergeStates(st, stateFor(TRANSITIONS[to.type] || {}, 1 - (time - t0) / d, W, H, to.ease));
    }
  }
  return st;
}

/* Builds the clipping path a transition asked for. */
function applyTransitionPath(tr, W, H) {
  const p = tr.path;
  if (!p) return false;
  ctx.beginPath();
  if (p.t === 'rect') {
    ctx.rect(p.x, p.y, p.w, p.h);
  } else if (p.t === 'circle') {
    ctx.arc(W / 2, H / 2, Math.max(1, p.r), 0, Math.PI * 2);
  } else if (p.t === 'diag') {
    const cx = W / 2,
      cy = H / 2;
    const ang = p.flip ? Math.PI * 0.75 : Math.PI * 0.25;
    const len = Math.hypot(W, H) * 1.6 * p.p;
    const nx = Math.cos(ang),
      ny = Math.sin(ang);
    const px = -ny,
      py = nx;
    ctx.moveTo(cx + nx * len + px * len, cy + ny * len + py * len);
    ctx.lineTo(cx + nx * len - px * len, cy + ny * len - py * len);
    ctx.lineTo(cx - nx * len - px * len, cy - ny * len - py * len);
    ctx.lineTo(cx - nx * len + px * len, cy - ny * len + py * len);
    ctx.closePath();
  } else if (p.t === 'poly') {
    const n = p.sides;
    const R = Math.max(1, p.r);
    for (let i = 0; i < n * 2; i++) {
      const rad = p.inner && i % 2 ? R * p.inner : R;
      const ang = (Math.PI / n) * i + (p.rot || 0);
      const x = W / 2 + Math.cos(ang) * rad;
      const y = H / 2 + Math.sin(ang) * rad;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  } else if (p.t === 'blinds') {
    const n = p.n;
    const step = (p.vertical ? H : W) / n;
    for (let i = 0; i < n; i++) {
      const a = i * step;
      const len = step * p.p;
      if (p.vertical) ctx.rect(0, a, W, len);
      else ctx.rect(a, 0, len, H);
    }
  } else if (p.t === 'split') {
    const half = (p.vertical ? H : W) / 2;
    const len = half * p.p;
    if (p.vertical) {
      ctx.rect(0, H / 2 - len, W, len);
      ctx.rect(0, H / 2, W, len);
    } else {
      ctx.rect(W / 2 - len, 0, len, H);
      ctx.rect(W / 2, 0, len, H);
    }
  }
  ctx.clip();
  return true;
}

function drawVisual(clip, time) {
  const el = elFor(clip);
  if (!el) return;
  const W = canvas.width,
    H = canvas.height;
  const sw = clip.kind === 'image' ? el.naturalWidth || 1080 : el.videoWidth || 1080;
  const sh = clip.kind === 'image' ? el.naturalHeight || 1920 : el.videoHeight || 1920;
  if (!sw || !sh) return;

  const tr = transitionState(clip, time, W, H);
  // keyframes: resolve every animatable property at local clip time
  const lt = time - clip.start;
  const kv = (p, d) => (window.VitarKeys ? VitarKeys.valueAt(clip, p, lt, d) : d);
  const kScale = kv('scale', clip.scale);
  const kx = kv('x', clip.x);
  const ky = kv('y', clip.y);
  const krot = kv('rotate', clip.rotate);
  const kop = kv('opacity', clip.opacity);
  // crop: fractions trimmed from each edge before the cover fit
  const cr0 = clip.crop || { l: 0, r: 0, t: 0, b: 0 };
  const cr = {
    l: kv('crop.l', cr0.l || 0),
    r: kv('crop.r', cr0.r || 0),
    t: kv('crop.t', cr0.t || 0),
    b: kv('crop.b', cr0.b || 0),
  };
  const sx = Math.max(0, sw * (cr.l || 0));
  const sy = Math.max(0, sh * (cr.t || 0));
  const cw = Math.max(8, sw * (1 - (cr.l || 0) - (cr.r || 0)));
  const chh = Math.max(8, sh * (1 - (cr.t || 0) - (cr.b || 0)));
  const fitMode = clip.fit === 'cover' ? 'cover' : 'contain';
  const base = fitMode === 'cover' ? Math.max(W / cw, H / chh) : Math.min(W / cw, H / chh);
  const cover = base * kScale * tr.scale;

  ctx.save();
  applyTransitionPath(tr, W, H);
  ctx.globalAlpha = kop * fadeAlpha(clip, time) * tr.alpha;
  ctx.globalCompositeOperation = clip.blend && clip.blend !== 'source-over' ? clip.blend : 'source-over';
  ctx.filter = tr.blur ? `blur(${tr.blur.toFixed(1)}px) ${filterStr(clip)}` : filterStr(clip);
  ctx.translate(W / 2 + kx * W + tr.dx, H / 2 + ky * H + tr.dy);
  if (krot || tr.rotate) ctx.rotate(((krot + (tr.rotate || 0)) * Math.PI) / 180);
  if (clip.flipH) ctx.scale(-1, 1);
  const bgm = state.bg || { mode: 'blur' };
  // only the main visual track paints the canvas backdrop — an overlay clip must
  // not blur-fill the whole frame over the picture underneath it
  const firstVisual = state.tracks.find((t) => t.kind === 'visual');
  const isPrimary = !firstVisual || clip.trackId === firstVisual.id;
  if (fitMode === 'contain' && bgm.mode === 'blur' && isPrimary) drawBlurFill(el, sx, sy, cw, chh, W, H);
  try {
    ctx.drawImage(el, sx, sy, cw, chh, (-cw * cover) / 2, (-chh * cover) / 2, cw * cover, chh * cover);
  } catch (e) {
    /* element not ready */
  }
  ctx.restore();

  // glitch: two displaced, colour-shifted copies over the frame
  if (tr.glitch > 0.02) {
    for (const [ox, hue] of [[-14, 90], [14, -90]]) {
      ctx.save();
      ctx.globalAlpha = 0.45 * tr.glitch;
      ctx.globalCompositeOperation = 'screen';
      ctx.filter = 'hue-rotate(' + hue + 'deg) saturate(2)';
      ctx.translate(W / 2 + kx * W + tr.dx + ox * tr.glitch, H / 2 + ky * H + tr.dy);
      if (krot) ctx.rotate((krot * Math.PI) / 180);
      try {
        ctx.drawImage(el, sx, sy, cw, chh, (-cw * cover) / 2, (-chh * cover) / 2, cw * cover, chh * cover);
      } catch (e) {}
      ctx.restore();
    }
  }

  // flash / glow: a full-frame tint that fades out with the transition
  if (tr.tint && tr.tintA > 0.01) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = clamp(tr.tintA, 0, 1);
    ctx.fillStyle = tr.tint;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
}

/* CapCut's answer to a mismatched ratio: the clip is fitted, and the gaps are
   filled with a blurred, over-scaled copy of the same frame. Painted at quarter
   resolution so the blur costs almost nothing. */
let _bgCv = null;

function drawBlurFill(el, sx, sy, sw, sh, W, H) {
  const bg = state.bg || {};
  if (!_bgCv) _bgCv = document.createElement('canvas');
  const q = 0.25;
  const bw = Math.max(32, Math.round(W * q));
  const bh = Math.max(32, Math.round(H * q));
  if (_bgCv.width !== bw || _bgCv.height !== bh) {
    _bgCv.width = bw;
    _bgCv.height = bh;
  }
  const g = _bgCv.getContext('2d');
  const scale = Math.max(bw / sw, bh / sh) * 1.12;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, bw, bh);
  g.filter = 'blur(' + Math.max(2, (bg.blur == null ? 26 : bg.blur) * q) + 'px) brightness(0.82)';
  try {
    g.drawImage(el, sx, sy, sw, sh, (bw - sw * scale) / 2, (bh - sh * scale) / 2, sw * scale, sh * scale);
  } catch (e) {}
  g.filter = 'none';
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(_bgCv, 0, 0, W, H);
  if (bg.dim) {
    ctx.fillStyle = 'rgba(0,0,0,' + bg.dim + ')';
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

function drawStickerClip(clip, time) {
  const W = canvas.width,
    H = canvas.height;
  const st = clip.sticker || {};
  const size = (st.size || 220) * (W / 1080);
  const p = clipProgress(clip, time);
  const unit = W / 1080;
  let alpha = clip.opacity * fadeAlpha(clip, time);
  let sc = 1;
  let dy = 0;
  let rot = 0;
  const anim = st.anim || 'pop';
  if (anim === 'pop') {
    const k = Math.min(1, p / 0.22);
    sc = 0.6 + 0.4 * (1 - Math.pow(1 - k, 3));
    alpha *= k;
  } else if (anim === 'float') {
    dy = Math.sin(time * 2.4) * 10 * unit;
  } else if (anim === 'bounce') {
    dy = -Math.abs(Math.sin(time * 3)) * 22 * unit;
  } else if (anim === 'spin') {
    rot = time * 1.1;
  } else if (anim === 'pulse') {
    sc = 1 + 0.07 * Math.sin(time * 4.2);
  }
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.translate(W / 2 + clip.x * W, H / 2 + clip.y * H + dy);
  ctx.rotate((clip.rotate * Math.PI) / 180 + rot);
  ctx.scale(clip.scale * sc, clip.scale * sc);
  if (st.type === 'emoji') {
    ctx.font = `${size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.value || '⭐', 0, 0);
  } else {
    stickerPath(ctx, st.value || 'star', size, st.color || '#ffd166');
  }
  ctx.restore();
}

function drawBackgroundClip(clip, time) {
  const W = canvas.width,
    H = canvas.height;
  const bg = clip.bg || {};
  ctx.save();
  ctx.globalAlpha = clamp(clip.opacity * fadeAlpha(clip, time), 0, 1);
  if (bg.type === 'solid') {
    ctx.fillStyle = bg.a || '#000';
    ctx.fillRect(0, 0, W, H);
  } else if (bg.type === 'linear') {
    const ang = ((bg.angle == null ? 135 : bg.angle) * Math.PI) / 180;
    const dx = Math.cos(ang) * W * 0.5,
      dy = Math.sin(ang) * H * 0.5;
    const g = ctx.createLinearGradient(W / 2 - dx, H / 2 - dy, W / 2 + dx, H / 2 + dy);
    g.addColorStop(0, bg.a || '#000');
    g.addColorStop(1, bg.b || '#111');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else if (bg.type === 'pattern') {
    ctx.fillStyle = bg.a || '#111';
    ctx.fillRect(0, 0, W, H);
    const col = bg.b || '#2ee6a8';
    const u = W / 1080;
    const t = time;
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    if (bg.pattern === 'dots') {
      const step = 90 * u;
      const off = (t * 18 * u) % step;
      for (let y = -step; y < H + step; y += step)
        for (let x = -step; x < W + step; x += step) {
          ctx.beginPath();
          ctx.arc(x + off, y, 7 * u, 0, Math.PI * 2);
          ctx.fill();
        }
    } else if (bg.pattern === 'stripes') {
      const step = 70 * u;
      const off = (t * 24 * u) % step;
      ctx.lineWidth = 26 * u;
      for (let x = -step * 2; x < W + step * 2; x += step) {
        ctx.beginPath();
        ctx.moveTo(x + off, 0);
        ctx.lineTo(x + off - H * 0.35, H);
        ctx.stroke();
      }
    } else if (bg.pattern === 'grid') {
      ctx.lineWidth = 2 * u;
      const step = 72 * u;
      for (let x = 0; x <= W; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y <= H; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }
    } else if (bg.pattern === 'waves') {
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        const amp = 40 * u,
          yb = (H / 6) * i + 40 * u;
        for (let x = 0; x <= W; x += 8 * u) {
          const y = yb + Math.sin(x / (120 * u) + t * 1.6 + i) * amp;
          x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.lineWidth = 6 * u;
        ctx.stroke();
      }
    } else if (bg.pattern === 'confetti') {
      const cols = ['#ff6fa5', '#ffd166', '#2ee6a8', '#7c5cff', '#4aa3ff'];
      for (let i = 0; i < 70; i++) {
        const seed = i * 12.9898;
        const rx = Math.abs(Math.sin(seed)) % 1,
          ry = Math.abs(Math.cos(seed * 1.7)) % 1;
        const y = (ry * H + t * 40 * u * (0.5 + (i % 5) / 5)) % H;
        ctx.fillStyle = cols[i % cols.length];
        ctx.save();
        ctx.translate(rx * W, y);
        ctx.rotate(t + i);
        ctx.fillRect(-5 * u, -9 * u, 10 * u, 18 * u);
        ctx.restore();
      }
    } else if (bg.pattern === 'rings') {
      const cx = W / 2,
        cy = H / 2;
      for (let i = 0; i < 8; i++) {
        const rad = ((i * 120 * u + t * 30 * u) % (W * 0.9)) + 40 * u;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.lineWidth = 4 * u;
        ctx.stroke();
      }
    } else if (bg.pattern === 'zigzag') {
      ctx.lineWidth = 8 * u;
      const step = 60 * u;
      for (let y = -step; y < H + step * 2; y += step * 1.6) {
        ctx.beginPath();
        for (let x = 0; x <= W; x += step) {
          const yy = y + (Math.floor(x / step) % 2 ? step * 0.5 : 0);
          x ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy);
        }
        ctx.stroke();
      }
    } else if (bg.pattern === 'checker') {
      const step = 90 * u;
      for (let y = 0, j = 0; y < H; y += step, j++)
        for (let x = 0, i = 0; x < W; x += step, i++) {
          if ((i + j) % 2) continue;
          ctx.fillRect(x, y, step, step);
        }
    }
  }
  ctx.restore();
}

function wrapLines(text, maxW) {
  const out = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(' ');
    let cur = '';
    for (const w of words) {
      const test = cur ? cur + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && cur) {
        out.push(cur);
        cur = w;
      } else cur = test;
    }
    out.push(cur);
  }
  return out;
}

function drawText(clip, time) {
  const _lt = time - clip.start;
  if (window.VitarKeys && clip.text) {
    clip.text = Object.assign({}, clip.text, {
      color: VitarKeys.valueAt(clip, 'text.color', _lt, clip.text.color),
      size: VitarKeys.valueAt(clip, 'text.size', _lt, clip.text.size),
    });
  }
  const W = canvas.width,
    H = canvas.height;
  const scale = W / 1080;
  const txt = clip.text || {};
  const str = txt.str || '';
  if (!str.trim()) return;
  const size = (txt.size || 64) * scale;
  const p = clipProgress(clip, time);
  let alpha = clip.opacity * fadeAlpha(clip, time);
  let dy = 0;
  let sc = 1;
  const anim = txt.anim || 'none';
  const e = (x) => 1 - Math.pow(1 - clamp(x, 0, 1), 3);
  let dx = 0;
  let rot = 0;
  let blur = 0;
  let glow = 0;
  let str2 = str;
  if (anim === 'fade') alpha *= Math.min(1, p / 0.18, (1 - p) / 0.18);
  else if (anim === 'slideUp') {
    const k = e(p / 0.25);
    dy = (1 - k) * 40 * scale;
    alpha *= k;
  } else if (anim === 'slideDown') {
    const k = e(p / 0.25);
    dy = -(1 - k) * 40 * scale;
    alpha *= k;
  } else if (anim === 'slideLeft') {
    const k = e(p / 0.25);
    dx = (1 - k) * 60 * scale;
    alpha *= k;
  } else if (anim === 'slideRight') {
    const k = e(p / 0.25);
    dx = -(1 - k) * 60 * scale;
    alpha *= k;
  } else if (anim === 'pop') {
    const k = e(p / 0.2);
    sc = 0.7 + 0.3 * k;
    alpha *= k;
  } else if (anim === 'scaleIn') {
    const k = e(p / 0.3);
    sc = 0.2 + 0.8 * k;
    alpha *= k;
  } else if (anim === 'rotateIn') {
    const k = e(p / 0.3);
    rot = (1 - k) * -18;
    sc = 0.8 + 0.2 * k;
    alpha *= k;
  } else if (anim === 'type') {
    const n = Math.floor(str.length * clamp(p / 0.5, 0, 1));
    if (n <= 0) return;
    str2 = str.slice(0, n);
  } else if (anim === 'wordIn') {
    const words = str.split(' ');
    const n = Math.max(1, Math.ceil(words.length * clamp(p / 0.45, 0, 1)));
    str2 = words.slice(0, n).join(' ');
  } else if (anim === 'bounce') {
    const k = clamp(p / 0.5, 0, 1);
    dy = -Math.abs(Math.sin(k * Math.PI * 2.2)) * (1 - k) * 34 * scale;
    alpha *= Math.min(1, k * 2.2);
  } else if (anim === 'wave') {
    dy = Math.sin(time * 5.5) * 7 * scale;
    sc = 1 + Math.sin(time * 5.5) * 0.015;
  } else if (anim === 'blurIn') {
    const k = e(p / 0.35);
    blur = (1 - k) * 14 * scale;
    alpha *= k;
  } else if (anim === 'glow') {
    glow = (0.6 + 0.4 * Math.sin(time * 3.2)) * size * 0.45;
  }
  drawTextString(clip, str2, size, alpha, dy, sc, W, H, dx, rot, blur, glow);
}

/* Captions: the whole line stays on screen while the word being spoken is
   highlighted, the way CapCut and Premiere do it. Word timings come from the
   speech recogniser as [{ w, s, e }] in clip-local seconds. */
function drawCaptionClip(clip, time) {
  const W = canvas.width,
    H = canvas.height;
  const scale = W / 1080;
  const txt = clip.text || {};
  const words = (clip.words || []).filter((w) => w && w.w);
  if (!words.length) return;
  const size = (txt.size || 64) * scale;
  const lt = time - clip.start;
  const alpha = (clip.opacity == null ? 1 : clip.opacity) * fadeAlpha(clip, time);
  if (alpha <= 0.01) return;

  // word times arrive absolute from the recogniser on older projects and local
  // on newer ones; detect which so the highlight lands on the right word
  const firstS = words[0].s == null ? 0 : words[0].s;
  const absolute = firstS > 0.02 && Math.abs(firstS - clip.start) < 0.35;
  const base = absolute ? clip.start : 0;
  const ws = (w) => (w.s == null ? 0 : w.s - base);
  const we = (w, s) => (w.e == null ? s + 0.4 : w.e - base);

  // which word is being said right now (-1 when between words)
  let active = -1;
  for (let i = 0; i < words.length; i++) {
    const s = ws(words[i]);
    const e = we(words[i], s);
    if (lt >= s - 0.02 && lt < e + 0.02) {
      active = i;
      break;
    }
  }

  const font = FONTS[txt.font] || FONTS.sans;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.font = `700 ${size}px ${font}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const space = ctx.measureText(' ').width;
  const maxW = W * 0.86;
  const lh = size * 1.22;

  // lay the words out, wrapping like the plain text path does
  const lines = [];
  let line = [];
  let lineW = 0;
  for (const w of words) {
    const ww = ctx.measureText(w.w).width;
    if (lineW + ww > maxW && line.length) {
      lines.push({ words: line, width: lineW });
      line = [];
      lineW = 0;
    }
    line.push({ w: w.w, width: ww, index: words.indexOf(w) });
    lineW += ww + space;
  }
  if (line.length) lines.push({ words: line, width: lineW - space });

  const totalH = lh * lines.length;
  const cx = W / 2 + (clip.x || 0) * W;
  const cy = H / 2 + (clip.y || 0) * H;
  ctx.translate(cx, cy);
  if (clip.rotate) ctx.rotate((clip.rotate * Math.PI) / 180);
  if (clip.scale && clip.scale !== 1) ctx.scale(clip.scale, clip.scale);

  // background plate behind the whole block
  if (txt.bg && txt.bg !== 'none') {
    const padX = size * 0.35,
      padY = size * 0.22;
    let widest = 0;
    lines.forEach((l) => (widest = Math.max(widest, l.width)));
    ctx.fillStyle = txt.bg;
    roundRect(-widest / 2 - padX, -totalH / 2 - padY, widest + padX * 2, totalH + padY * 2, size * 0.18);
    ctx.fill();
  }

  const hlBg = txt.hlBg || '#ffd400';
  const hlText = txt.hlColor || '#101010';

  lines.forEach((l, li) => {
    const y = -totalH / 2 + lh / 2 + li * lh;
    let x = -l.width / 2;
    for (const word of l.words) {
      const isActive = word.index === active;
      if (isActive) {
        // highlight box behind the spoken word
        ctx.save();
        ctx.fillStyle = hlBg;
        const padX = size * 0.10;
        roundRect(x - padX, y - lh * 0.44, word.width + padX * 2, lh * 0.88, size * 0.12);
        ctx.fill();
        ctx.restore();
      }
      if (txt.stroke) {
        ctx.lineWidth = Math.max(2, size * 0.09);
        ctx.strokeStyle = 'rgba(0,0,0,0.55)';
        ctx.lineJoin = 'round';
        ctx.strokeText(word.w, x, y);
      }
      ctx.fillStyle = isActive ? hlText : txt.color || '#fff';
      ctx.fillText(word.w, x, y);
      x += word.width + space;
    }
  });

  ctx.restore();
  ctx.filter = 'none';
}

function drawTextString(clip, str, size, alpha, dy, sc, W, H, dx, rot, blur, glow) {
  const txt = clip.text;
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  if (blur) ctx.filter = `blur(${blur.toFixed(1)}px)`;
  ctx.font = `700 ${size}px ${FONTS[txt.font] || FONTS.sans}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxW = W * 0.86;
  const lines = wrapLines(str, maxW);
  const lh = size * 1.22;
  const totalH = lh * lines.length;
  const cx = W / 2 + clip.x * W + (dx || 0);
  const cy = H / 2 + clip.y * H + dy;
  ctx.translate(cx, cy);
  if (clip.rotate || rot) ctx.rotate(((clip.rotate + (rot || 0)) * Math.PI) / 180);
  ctx.scale(sc, sc);
  if (glow) {
    ctx.shadowColor = txt.color || '#fff';
    ctx.shadowBlur = glow;
  }
  if (txt.bg && txt.bg !== 'none') {
    const padX = size * 0.35,
      padY = size * 0.22;
    let widest = 0;
    lines.forEach((l) => (widest = Math.max(widest, ctx.measureText(l).width)));
    ctx.fillStyle = txt.bg;
    roundRect(-widest / 2 - padX, -totalH / 2 - padY, widest + padX * 2, totalH + padY * 2, size * 0.18);
    ctx.fill();
  }
  lines.forEach((line, i) => {
    const y = -totalH / 2 + lh / 2 + i * lh;
    if (txt.stroke) {
      ctx.lineWidth = Math.max(2, size * 0.09);
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.lineJoin = 'round';
      ctx.strokeText(line, 0, y);
    }
    ctx.fillStyle = txt.color || '#fff';
    ctx.fillText(line, 0, y);
  });
  ctx.restore();
  ctx.filter = 'none';
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/* ------------------------------------------------------------- watermark
   The VE mark, background removed, drawn over every exported frame. */
const WM = { img: null, ready: false };

function loadWatermark() {
  if (WM.img) return;
  WM.img = new Image();
  WM.img.onload = () => {
    WM.ready = true;
  };
  WM.img.src = 'icons/watermark.png?v=1';
}

function drawWatermark(W, H) {
  if (!WM.ready || !WM.img) return;
  const w = W * 0.17;
  const h = (w * WM.img.naturalHeight) / WM.img.naturalWidth;
  const pad = W * 0.035;
  const x = W - w - pad;
  const y = H - h - pad;
  ctx.save();
  ctx.globalAlpha = 0.82;
  ctx.shadowColor = 'rgba(0,0,0,.45)';
  ctx.shadowBlur = Math.max(4, W * 0.008);
  try {
    ctx.drawImage(WM.img, x, y, w, h);
  } catch (e) {}
  ctx.restore();
}

function renderFrame(time) {
  const W = canvas.width,
    H = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = 'none';
  ctx.globalAlpha = 1;
  const bg = state.bg || { mode: 'blur' };
  ctx.fillStyle = bg.mode === 'color' ? bg.color || '#000' : '#000';
  ctx.fillRect(0, 0, W, H);
  const order = state.tracks.map((tr) => tr.id);
  const active = state.clips
    .filter((c) => time >= c.start - 1e-6 && time < c.start + c.dur)
    .sort((a, b) => order.indexOf(a.trackId) - order.indexOf(b.trackId) || a.start - b.start);
  // backgrounds always paint first, whatever track they sit on
  for (const c of active) if (c.kind === 'background') drawBackgroundClip(c, time);
  for (const c of active) {
    if (c.kind === 'background') continue;
    if (c.kind === 'sticker') drawStickerClip(c, time);
    else if (c.kind === 'text') {
      if (c.caption && c.words && c.words.length) drawCaptionClip(c, time);
      else drawText(c, time);
    } else if (c.kind === 'video' || c.kind === 'image') drawVisual(c, time);
  }
  if (!active.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.font = `600 ${Math.round(W * 0.038)}px ${FONTS.sans}`;
    ctx.textAlign = 'center';
    ctx.fillText('Add media to start editing', W / 2, H / 2);
  }
  // last, so nothing can paint over it
  if (exportMode && EXPORT.watermark) drawWatermark(W, H);
}

/* -------------------------------------------------------------- transport */

function driveElement(c, el, time, isPlaying, inRange, target) {
  if (!el || typeof el.pause !== 'function') return;
  if (isPlaying && inRange) {
    if (el.paused) {
      el.playbackRate = clamp(c.speed, 0.25, 4);
      el.play().catch(() => {});
    }
    if (Math.abs(el.currentTime - target) > 0.22) {
      try {
        el.currentTime = target;
      } catch (e) {}
    }
  } else {
    if (!el.paused) el.pause();
    if (Math.abs(el.currentTime - target) > 0.05) {
      try {
        el.currentTime = target;
      } catch (e) {}
    }
  }
}

function syncElements(time, isPlaying) {
  for (const c of state.clips) {
    if (c.kind === 'text' || c.kind === 'image' || c.kind === 'sticker' || c.kind === 'background') continue;
    const vel = elFor(c);
    const ael = audioSourceEl(c);
    if (!vel && !ael) continue;
    const inRange = time >= c.start - 1e-6 && time < c.start + c.dur;
    const local = clamp((time - c.start) * c.speed, 0, Math.max(0, c.dur * c.speed - 0.001));
    const target = c.inPoint + local;
    driveElement(c, vel, time, isPlaying, inRange, target);
    if (ael && ael !== vel) driveElement(c, ael, time, isPlaying, inRange, target);
    // the element feeding the Web Audio graph must not be muted; the picture
    // element must be, once a cleaned track is carrying the sound
    if (vel && ael && vel !== ael) vel.muted = true;
    if (ael) ael.muted = !ac;
    const nodes = c._nodes;
    if (nodes && nodes.gain) {
      const f = fadeAlpha(c, time);
      const v = inRange ? c.volume * f : 0;
      try {
        nodes.gain.gain.setTargetAtTime(v, ac.currentTime, 0.02);
      } catch (e) {}
    }
  }
}

let lastTs = 0;
let rafId = null;
let onEndCallback = null;

/* The loop used to run forever at 60 fps even when paused, re-syncing every
   media element on each frame. Now it only spins while playing, and any edit
   asks for exactly one frame. */
let needFrame = false;

function requestRender() {
  needFrame = true;
  if (!rafId) rafId = requestAnimationFrame(loop);
}

function loop(ts) {
  rafId = 0;
  if (!lastTs) lastTs = ts;
  const dt = Math.min(0.1, (ts - lastTs) / 1000);
  lastTs = ts;
  if (playing) {
    t += dt;
    if (t >= projectDuration()) {
      t = projectDuration();
      pause();
      if (onEndCallback) {
        const cb = onEndCallback;
        onEndCallback = null;
        cb();
      }
    }
  }
  // one bad frame must not stop the clock — a missing draw function used to
  // freeze the playhead while the audio kept playing
  try {
    syncElements(t, playing);
    renderFrame(t);
    updatePlayhead();
    updateTimeLabel();
  } catch (err) {
    if (!loop._warned) {
      loop._warned = true;
      console.error('frame error:', err && err.message);
      toast('A frame failed to draw — playback continues');
    }
  }
  needFrame = false;
  if (playing) rafId = requestAnimationFrame(loop);
}

function play() {
  if (playing) return;
  if (t >= projectDuration() - 0.02) t = 0;
  ensureAudioCtx();
  if (ac && ac.state === 'suspended') ac.resume();
  for (const c of state.clips) if (c.kind === 'video' || c.kind === 'audio') ensureAudio(c);
  playing = true;
  lastTs = 0;
  $('#btnPlay').textContent = '❚❚';
  if (!rafId) rafId = requestAnimationFrame(loop);
}

function pause() {
  playing = false;
  $('#btnPlay').textContent = '▶';
  syncElements(t, false);
  requestRender();
}

function togglePlay() {
  playing ? pause() : play();
}

function seek(time) {
  t = clamp(time, 0, projectDuration());
  if (!playing) syncElements(t, false);
  requestRender();
  renderFrame(t);
  updatePlayhead();
  updateTimeLabel();
}

/* -------------------------------------------------------------------- UI */

function fmt(s) {
  s = Math.max(0, s || 0);
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const cs = Math.floor((s % 1) * 100);
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* Snapshots never carry runtime handles (video elements, audio nodes) — those
   are rebuilt on demand by elFor()/ensureAudio(). */
function snapshot() {
  return JSON.stringify(
    { aspect: state.aspect, bg: state.bg, clips: state.clips, tracks: state.tracks, name: state.name },
    (k, v) => (k === '_el' || k === '_nodes' ? undefined : v)
  );
}

let curSnap = null;

/* call AFTER a mutation: stores the state as it was before that mutation */
function pushHistory() {
  const s = snapshot();
  if (curSnap === null) curSnap = s;
  history.push(curSnap);
  if (history.length > 60) history.shift();
  curSnap = s;
  future = [];
  updateUndoBtns();
}

function updateUndoBtns() {
  $('#btnUndo').disabled = !history.length;
  $('#btnRedo').disabled = !future.length;
}

function applySnapshot(json) {
  const s = JSON.parse(json);
  state.aspect = s.aspect;
  state.bg = s.bg || { mode: 'blur', color: '#000000', blur: 26, dim: 0.18 };
  state.name = s.name;
  state.tracks = s.tracks;
  state.clips = s.clips.map((c) => {
    delete c._el;
    delete c._nodes;
    return c;
  });
  selectedId = null;
  resizeCanvas();
  renderAll();
}

function undo() {
  if (!history.length) return;
  future.push(curSnap);
  curSnap = history.pop();
  applySnapshot(curSnap);
  updateUndoBtns();
}

function redo() {
  if (!future.length) return;
  history.push(curSnap);
  curSnap = future.pop();
  applySnapshot(curSnap);
  updateUndoBtns();
}

function renderAll() {
  renderTimeline();
  renderPanel();
  layoutStage();
  requestRender();
}

let _lastNow = '';
let _lastTotal = '';

function updateTimeLabel() {
  const now = fmt(t);
  const total = fmt(projectDuration());
  if (now !== _lastNow) {
    _lastNow = now;
    $('#timeNow').textContent = now;
  }
  if (total !== _lastTotal) {
    _lastTotal = total;
    $('#timeTotal').textContent = total;
  }
}

function updatePlayhead() {
  const ph = $('#playhead');
  if (ph) ph.style.left = t * pps + 'px';
  const sc = $('#tlScroll');
  if (sc && playing) {
    const x = t * pps;
    if (x > sc.scrollLeft + sc.clientWidth - 60) sc.scrollLeft = x - sc.clientWidth + 120;
  }
}

/* --------------------------------------------------------------- timeline */

function trackLabel(tr) {
  return tr.kind === 'visual' ? 'VIDEO' : tr.kind === 'text' ? 'TEXT' : 'AUDIO';
}

function renderTimeline() {
  const dur = Math.max(projectDuration() + 4, 12);
  const wrap = $('#tlTracks');
  wrap.innerHTML = '';
  $('#tlRuler').style.width = dur * pps + 'px';
  wrap.style.width = dur * pps + 'px';

  // ruler ticks
  const ruler = $('#tlRuler');
  ruler.innerHTML = '';
  const step = pps > 90 ? 1 : pps > 45 ? 2 : 5;
  for (let s = 0; s <= dur; s += step) {
    const tick = document.createElement('div');
    tick.className = 'tick';
    tick.style.left = s * pps + 'px';
    tick.innerHTML = `<span>${fmt(s).slice(0, 5)}</span>`;
    ruler.appendChild(tick);
  }

  for (const tr of state.tracks) {
    const row = document.createElement('div');
    row.className = 'tlRow';
    row.dataset.track = tr.id;
    const lbl = document.createElement('div');
    lbl.className = 'tlLabel';
    lbl.textContent = trackLabel(tr);
    lbl.dataset.track = tr.id;
    row.appendChild(lbl);
    const lane = document.createElement('div');
    lane.className = 'tlLane';
    lane.dataset.track = tr.id;
    lane.style.width = dur * pps + 'px';

    for (const c of clipsOn(tr.id)) {
      const el = document.createElement('div');
      el.className = 'clip' + (c.id === selectedId ? ' sel' : '') + ' k-' + c.kind;
      el.style.left = c.start * pps + 'px';
      el.style.width = Math.max(18, c.dur * pps) + 'px';
      el.dataset.id = c.id;
      const label = c.kind === 'text' ? (c.text && c.text.str) || 'Text' : c.name || c.kind;
      el.innerHTML =
        (media[c.mediaId] && media[c.mediaId].strip
          ? `<div class="strip" style="background-image:url(${media[c.mediaId].strip})"></div>`
          : '') +
        `<div class="clipIn">` +
        `<span class="ci">${
          c.kind === 'text' ? 'T' : c.kind === 'sticker' ? '★' : c.kind === 'background' ? '▦' : c.kind === 'video' ? '▶' : c.kind === 'audio' ? '♪' : '▣'
        }</span>` +
        `<span class="cname">${escapeHtml(String(label).slice(0, 26))}</span>` +
        `<span class="cdur">${c.dur.toFixed(1)}s</span>` +
        `</div><div class="h l"></div><div class="h r"></div>`;
      el.addEventListener('pointerdown', (ev) => onClipPointerDown(ev, c));
      lane.appendChild(el);
    }
    row.appendChild(lane);
    wrap.appendChild(row);
  }
  updatePlayhead();
}

function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function snapTime(val, ignoreId) {
  const edges = [0];
  for (const c of state.clips) {
    if (c.id === ignoreId) continue;
    edges.push(c.start, c.start + c.dur);
  }
  const tol = 8 / pps;
  let best = val,
    bd = tol;
  for (const e of edges) {
    const d = Math.abs(e - val);
    if (d < bd) {
      bd = d;
      best = e;
    }
  }
  return Math.round(best * 1000) / 1000;
}

function onClipPointerDown(ev, clip) {
  ev.preventDefault();
  ev.stopPropagation();
  selectClip(clip.id);
  const target = ev.target;
  const mode = target.classList.contains('h') ? (target.classList.contains('l') ? 'trimL' : 'trimR') : 'move';
  const startX = ev.clientX;
  const orig = { start: clip.start, dur: clip.dur, inPoint: clip.inPoint, trackId: clip.trackId };
  const el = ev.currentTarget;
  let moved = false;

  // NB: listeners live on window and the clip element is never re-created during
  // the drag — re-rendering the timeline here would drop pointer capture.
  const paint = () => {
    el.style.left = clip.start * pps + 'px';
    el.style.width = Math.max(18, clip.dur * pps) + 'px';
    const dEl = el.querySelector('.cdur');
    if (dEl) dEl.textContent = clip.dur.toFixed(1) + 's';
  };

  const onMove = (e) => {
    const dx = (e.clientX - startX) / pps;
    if (Math.abs(e.clientX - startX) > 3) moved = true;
    if (!moved) return;
    if (mode === 'move') {
      let ns = Math.max(0, orig.start + dx);
      ns = snapTime(ns, clip.id);
      clip.start = clamp(ns, 0, Math.max(0, projectDuration() + 30 - clip.dur));
      const rowEl = document.elementFromPoint(e.clientX, e.clientY);
      const lane = rowEl && rowEl.closest ? rowEl.closest('.tlLane') : null;
      if (lane) {
        const tr = state.tracks.find((x) => x.id === lane.dataset.track);
        const sameKind = tr && ((tr.kind === 'visual' && (clip.kind === 'video' || clip.kind === 'image')) || (tr.kind === 'audio' && clip.kind === 'audio') || (tr.kind === 'text' && clip.kind === 'text'));
        if (sameKind && tr.id !== clip.trackId) {
          clip.trackId = tr.id;
          lane.appendChild(el);
        }
      }
    } else if (mode === 'trimL') {
      const maxDelta = orig.dur - 0.2;
      let d = clamp(dx, -orig.inPoint, maxDelta);
      if (clip.kind === 'image' || clip.kind === 'text') d = clamp(dx, -orig.start, maxDelta);
      clip.start = Math.max(0, orig.start + d);
      clip.dur = Math.max(0.2, orig.dur - d);
      if (clip.kind !== 'image' && clip.kind !== 'text') clip.inPoint = Math.max(0, orig.inPoint + d * clip.speed);
    } else {
      const maxDur =
        clip.kind === 'image' || clip.kind === 'text'
          ? 60
          : Math.max(0.2, (media[clip.mediaId] ? media[clip.mediaId].duration - orig.inPoint : 60) / clip.speed);
      clip.dur = clamp(orig.dur + dx, 0.2, maxDur);
    }
    paint();
    renderFrame(t);
    updateTimeLabel();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    if (moved) {
      pushHistory();
      renderAll();
    }
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

/* ------------------------------------------------------------ clip commands */

/* Freeze the frame under the playhead into a still clip. */
function freezeFrame() {
  const c = getClip(selectedId);
  const at = c && t >= c.start && t <= c.start + c.dur ? t : t;
  renderFrame(at);
  const cv = document.createElement('canvas');
  cv.width = canvas.width;
  cv.height = canvas.height;
  cv.getContext('2d').drawImage(canvas, 0, 0);
  cv.toBlob(async (blob) => {
    if (!blob) return toast('Could not capture that frame');
    const file = new File([blob], 'freeze-' + Math.round(at * 10) + '.jpg', { type: 'image/jpeg' });
    const id = await addMediaFromFile(file);
    if (!id) return toast('Could not add the still');
    const clip = addClipFromMedia(id, 'V1');
    if (!clip) return;
    clip.kind = 'image';
    clip.start = at;
    clip.dur = 2;
    clip.name = 'Freeze frame';
    selectedId = clip.id;
    pushHistory();
    renderAll();
    toast('Freeze frame added');
  }, 'image/jpeg', 0.92);
}

/* Pull a video's sound onto its own audio clip and silence the picture. */
function detachAudio() {
  const c = getClip(selectedId);
  if (!c || c.kind !== 'video') return toast('Select a video clip first');
  const copy = JSON.parse(JSON.stringify({ ...c, _el: undefined, _nodes: undefined, _cleanEl: undefined }));
  delete copy._el;
  delete copy._nodes;
  delete copy._cleanEl;
  copy.id = uid();
  copy.trackId = 'A1';
  copy.kind = 'audio';
  copy.name = (c.name || 'clip') + ' · audio';
  copy.crop = null;
  copy.transIn = null;
  copy.blend = null;
  state.clips.push(copy);
  c.volume = 0;
  c.muted = true;
  pushHistory();
  renderAll();
  toast('Audio detached to the audio track');
}

/* Delete and close the gap it leaves behind. */
function rippleDelete() {
  const c = getClip(selectedId);
  if (!c) return toast('Select a clip first');
  const gap = c.dur;
  const start = c.start;
  state.clips = state.clips.filter((x) => x.id !== c.id);
  state.clips.forEach((x) => {
    if (x.trackId === c.trackId && x.start > start) x.start = Math.max(0, x.start - gap);
  });
  selectedId = null;
  pushHistory();
  renderAll();
  toast('Deleted and closed the gap');
}

let CLIPBOARD = null;

function copyClip() {
  const c = getClip(selectedId);
  if (!c) return toast('Select a clip first');
  CLIPBOARD = JSON.parse(JSON.stringify({ ...c, _el: undefined, _nodes: undefined, _cleanEl: undefined }));
  delete CLIPBOARD._el;
  delete CLIPBOARD._nodes;
  delete CLIPBOARD._cleanEl;
  toast('Copied');
}

function pasteClip() {
  if (!CLIPBOARD) return toast('Nothing copied yet');
  const c = JSON.parse(JSON.stringify(CLIPBOARD));
  c.id = uid();
  c.start = t;
  if (c.kind === 'video' || c.kind === 'audio' || c.kind === 'image') {
    if (!media[c.mediaId]) return toast('That media is no longer in this project');
  }
  state.clips.push(c);
  selectedId = c.id;
  pushHistory();
  renderAll();
  toast('Pasted at the playhead');
}

function nudgeSelected(dir) {
  const c = getClip(selectedId);
  if (!c) return;
  c.start = Math.max(0, c.start + dir * (1 / 30));
  renderTimeline();
  renderFrame(t);
}

function selectClip(id) {
  selectedId = id;
  $$('.clip').forEach((n) => n.classList.toggle('sel', n.dataset.id === id));
  renderPanel();
}

function deleteSelected() {
  if (!selectedId) return;
  state.clips = state.clips.filter((c) => c.id !== selectedId);
  selectedId = null;
  pushHistory();
  renderAll();
}

function duplicateSelected() {
  const c = getClip(selectedId);
  if (!c) return;
  const copy = JSON.parse(JSON.stringify({ ...c, _el: undefined, _nodes: undefined }));
  copy.id = uid();
  copy.start = c.start + c.dur;
  delete copy._el;
  delete copy._nodes;
  state.clips.push(copy);
  selectedId = copy.id;
  pushHistory();
  renderAll();
}

function splitAtPlayhead() {
  const c = getClip(selectedId) || state.clips.find((x) => t > x.start && t < x.start + x.dur);
  if (!c) return toast('Select a clip to split');
  if (!(t > c.start + 0.05 && t < c.start + c.dur - 0.05)) return toast('Move the playhead inside the clip');
  const right = JSON.parse(JSON.stringify({ ...c, _el: undefined, _nodes: undefined }));
  delete right._el;
  delete right._nodes;
  right.id = uid();
  const cut = t - c.start;
  right.start = t;
  right.dur = c.dur - cut;
  if (c.kind !== 'image' && c.kind !== 'text') right.inPoint = c.inPoint + cut * c.speed;
  c.dur = cut;
  // keyframes are stored in local clip time, so the right half has to be
  // rebased — otherwise both halves replay the whole animation
  if (window.VitarKeys && c.keys) {
    const kf = c.keys;
    const rightKeys = {};
    for (const prop of Object.keys(kf)) {
      const keys = (kf[prop] || []).slice();
      const at = window.VitarKeys.valueAt(c, prop, cut, c[prop]);
      const moved = keys
        .filter((k) => k.t > cut + 0.0001)
        .map((k) => ({ t: k.t - cut, v: k.v, ease: k.ease }));
      // a key on the cut line belongs to both halves
      moved.unshift({ t: 0, v: at, ease: (keys[0] && keys[0].ease) || 'smooth' });
      rightKeys[prop] = moved;
      // the left half keeps only what happens before the cut
      c.keys[prop] = keys.filter((k) => k.t < cut - 0.0001).concat([{ t: cut, v: at, ease: 'smooth' }]);
    }
    right.keys = rightKeys;
  }
  state.clips.push(right);
  selectedId = right.id;
  pushHistory();
  renderAll();
}

/* ------------------------------------------------------------------ panel */

const TABS = ['media', 'text', 'captions', 'filters', 'adjust', 'speed', 'audio'];

const LEFT_TABS = ['media', 'crop', 'templates', 'stickers', 'backgrounds', 'captions'];
let leftTab = 'media';
let rightTab = 'text';

function isMobileLayout() {
  return window.matchMedia('(max-width: 980px)').matches;
}

function hostPanel() {
  const body = $('#panelBody');
  const host = $('#sheetHost');
  if (host && body.parentElement !== host) host.appendChild(body);
}

function setTab(id) {
  if (LEFT_TABS.indexOf(id) >= 0) leftTab = id;
  else rightTab = id;
  activeTab = id;
  $$('.tab').forEach((b) => {
    const isLeft = LEFT_TABS.indexOf(b.dataset.tab) >= 0;
    b.classList.toggle('on', b.dataset.tab === (isLeft ? leftTab : rightTab));
  });
  renderPanel();
}

function panelHTML(tab, c) {
  if (tab === 'media') return mediaPanel();
  if (tab === 'templates') return templatesPanel();
  if (tab === 'crop') return cropPanel();
  hideCropOverlay();
  if (tab === 'stickers') return stickersPanel();
  if (tab === 'canvas') return canvasPanel();
  if (tab === 'transitions') return transitionsPanel();
  if (tab === 'backgrounds') return backgroundsPanel();
  if (tab === 'captions') return captionsPanel();
  if (tab === 'text') return textPanel(c);
  if (tab === 'filters') return filtersPanel(c);
  if (tab === 'adjust') return adjustPanel(c);
  if (tab === 'speed') return speedPanel(c);
  if (tab === 'audio') return audioPanel(c);
  return '';
}

function renderPanel() {
  const c = getClip(selectedId);
  if (isMobileLayout()) {
    const body = $('#panelBody');
    hostPanel();
    body.innerHTML = panelHTML(activeTab, c);
    attachRanges(body);
    body.scrollTop = 0;
    layoutStage();
    return;
  }
  const L = $('#leftBody');
  const R = $('#rightBody');
  if (L) {
    L.innerHTML = panelHTML(leftTab, c);
    attachRanges(L);
  }
  if (R) {
    R.innerHTML = panelHTML(rightTab, c);
    attachRanges(R);
  }
  layoutStage();
}

/* every slider in the panel: live value label + cap:change event + history on release */
function attachRanges(root) {
  $$('input[type=range]', root).forEach((inp) => {
    inp.addEventListener('input', () => {
      const b = inp.parentElement.querySelector('b');
      if (b) {
        const step = parseFloat(inp.step) || 1;
        b.textContent = (+inp.value).toFixed(step < 1 ? 2 : 0) + (inp.dataset.suffix || '');
      }
      inp.dispatchEvent(new CustomEvent('cap:change', { detail: +inp.value }));
    });
    inp.addEventListener('change', () => pushHistory());
  });
  $$('input[type=color]', root).forEach((inp) => inp.addEventListener('change', () => pushHistory()));
}

function onRange(inp, fn) {
  if (!inp) return;
  inp.addEventListener('cap:change', (e) => {
    fn(e.detail);
    renderFrame(t);
    updateTimeLabel();
  });
}

function noSel(msg) {
  return `<div class="empty">${msg}</div>`;
}

/* An ad card that lives inside the media grid, always in the second slot, and
   scrolls with the tiles like any other item. It is a native unit, so it looks
   like content rather than a pasted banner. */
function mediaAdCard() {
  const cfg = (window.VITAR_CONFIG && window.VITAR_CONFIG.ads) || {};
  if (!cfg.enabled) return '';
  if (typeof REF !== 'undefined' && REF.adFree()) return '';
  const ast = cfg.adsterra || {};
  if (!ast.on || !ast.mediaCard || !ast.native || !ast.native.src) return '';
  const id = 'media-ad-' + Date.now();
  return `<div class="mwrap mad" id="${id}">
      <div class="mthumb madbody"><div id="adMediaSlot"></div></div>
      <span class="mik madtag">AD</span>
      <span class="min">Sponsored</span>
      <span class="mid">tap to open</span>
    </div>`;
}

function spliceAdCard(html, card) {
  if (!card) return html;
  // media tiles are top-level .mwrap blocks; put the ad after the first one
  const parts = html.split('</div>\n      <button class="mpip"');
  if (parts.length < 2) return card + html;
  const first = parts[0] + '</div>\n      <button class="mpip"' + parts[1];
  const rest = parts.slice(2).map((p) => '</div>\n      <button class="mpip"' + p).join('');
  return first + card + rest;
}

/* Mount the native script into the media card once the grid exists. */
function mountMediaAd() {
  const slot = $('#adMediaSlot');
  const cfg = (window.VITAR_CONFIG && window.VITAR_CONFIG.ads) || {};
  const ast = cfg.adsterra || {};
  if (!slot || !ast.native || !ast.native.src) return;
  if (slot.dataset.mounted) return;
  slot.dataset.mounted = '1';
  const box = document.createElement('div');
  box.id = ast.native.container + '-media';
  slot.appendChild(box);
  const s = document.createElement('script');
  s.src = ast.native.src;
  s.async = true;
  s.setAttribute('data-cfasync', 'false');
  s.setAttribute('data-vitar-ad', 'native-media');
  slot.appendChild(s);
}

function mediaPanel() {
  const tiles = Object.values(media).map(
    (m) => `<div class="mwrap">
      <button class="mi" data-mid="${m.id}" title="Add the whole clip">
        ${m.strip ? `<span class="mthumb" style="background-image:url(${m.strip})"></span>` : ''}
        <span class="mik">${m.kind === 'video' ? '▶' : m.kind === 'audio' ? '♪' : '▣'}</span>
        <span class="min">${escapeHtml(m.name.slice(0, 16))}</span>
        <span class="mid">${m.kind === 'image' ? 'image' : m.duration.toFixed(1) + 's'}</span>
      </button>
      <button class="mpip" data-pip="${m.id}" title="Add as a picture-in-picture overlay">▣</button>
      ${m.kind === 'image' ? '' : `<button class="mrange" data-range="${m.id}" title="Add just a section">⌗</button>`}
    </div>`
  );
  // the ad card always reads as the second tile, and scrolls with the rest
  const card = mediaAdCard();
  if (card) tiles.splice(Math.min(1, tiles.length), 0, card);
  const grid = tiles.join('');
  setTimeout(() => {
    if (!$('#btnImport')) return;
    const ls = $('#libSave');
    if (ls) ls.addEventListener('click', () => saveToLibrary());
    LIB.all()
      .then((recs) => {
        const box = $('#libList');
        if (box) box.innerHTML = libraryListHTML(recs);
        $$('[data-open]').forEach((b) => b.addEventListener('click', () => loadFromLibrary(b.dataset.open)));
        $$('[data-del]').forEach((b) =>
          b.addEventListener('click', (ev) => {
            ev.stopPropagation();
            deleteFromLibrary(b.dataset.del);
          })
        );
      })
      .catch(() => {});
    mountMediaAd();
    $$('[data-range]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openRange(b.dataset.range); }));
    $$('[data-pip]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); addAsOverlay(b.dataset.pip); }));
    $$('.mi').forEach((b) =>
      b.addEventListener('click', () => {
        addClipFromMedia(b.dataset.mid);
        pushHistory();
        renderAll();
      })
    );
  });
  return `
    <div class="btnrow">
      <button class="btn primary" id="btnImport">+ Import media</button>
      <button class="btn" id="btnVoice">Voiceover</button>
    </div>
    ${grid ? `<div class="grid">${grid}</div>` : '<div class="empty">No media yet.<br>Import video, photos or music.</div>'}
    <div class="btnrow"><button class="btn" id="libSave">Save project on this device</button></div>
    <div id="libList"></div>`;
}

function textPanel(c) {
  if (!c || c.kind !== 'text') {
    return `<div class="btnrow"><button class="btn primary" id="btnAddText">+ Add text at playhead</button></div>
      <div class="empty">Select a text clip to style it. Tap "Add text" to create one.</div>`;
  }
  const txt = c.text;
  setTimeout(() => {
    // handled by the delegated listener wired at boot — a listener attached
    // here dies as soon as the panel re-renders and the textarea is replaced
    $$('[data-tf]').forEach((b) =>
      b.addEventListener('click', () => {
        txt.font = b.dataset.tf;
        renderPanel();
        renderFrame(t);
        pushHistory();
      })
    );
    $$('[data-anim]').forEach((b) =>
      b.addEventListener('click', () => {
        txt.anim = b.dataset.anim;
        renderPanel();
        pushHistory();
      })
    );
    $$('[data-tpreset]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = TITLE_PRESETS[+b.dataset.tpreset];
        if (!p) return;
        Object.assign(txt, p.t);
        c.y = p.y;
        renderPanel();
        renderFrame(t);
        pushHistory();
      })
    );
    $$('[data-bg]').forEach((b) =>
      b.addEventListener('click', () => {
        txt.bg = b.dataset.bg;
        renderPanel();
        pushHistory();
      })
    );
    $$('[data-pos]').forEach((b) =>
      b.addEventListener('click', () => {
        const v = b.dataset.pos;
        c.x = v === 'l' ? -0.28 : v === 'r' ? 0.28 : 0;
        c.y = v === 'top' ? -0.3 : v === 'bot' ? 0.3 : 0;
        renderPanel();
        renderFrame(t);
        pushHistory();
      })
    );
    const col = $('#txtColor');
    col.addEventListener('input', () => {
      txt.color = col.value;
      renderFrame(t);
    });
    col.addEventListener('change', () => pushHistory());
    const s = $('#txtSize');
    onRange(s, (v) => (txt.size = v));
    const rot = $('#txtRot');
    onRange(rot, (v) => (c.rotate = v));
    const op = $('#txtOpacity');
    onRange(op, (v) => (c.opacity = v));
  });
  return `
  <textarea id="txtStr" rows="2" placeholder="Type your text">${escapeHtml(txt.str || '')}</textarea>
  <div class="row2">
    <div class="chips">${Object.keys(FONTS).map((f) => `<button class="chip ${txt.font === f ? 'on' : ''}" data-tf="${f}">${f}</button>`).join('')}</div>
    <input type="color" id="txtColor" value="${txt.color}" title="Text colour">
  </div>
  <label class="row"><span>Size</span><input id="txtSize" type="range" min="24" max="180" step="1" value="${txt.size}" data-bind="size"><b>${txt.size}</b></label>
  <label class="row"><span>Rotate</span><input id="txtRot" type="range" min="-45" max="45" step="1" value="${c.rotate}" data-bind="rot"><b>${c.rotate}</b></label>
  <label class="row"><span>Opacity</span><input id="txtOpacity" type="range" min="0.1" max="1" step="0.05" value="${c.opacity}" data-bind="op"><b>${c.opacity}</b></label>
  <div class="lbl">Background</div>
  <div class="chips">${[
    ['none', 'None'],
    ['rgba(0,0,0,0.6)', 'Black'],
    ['rgba(255,255,255,0.85)', 'White'],
    ['#2ee6a8', 'Mint'],
    ['#ff3b6b', 'Pink'],
  ]
    .map(([v, n]) => `<button class="chip ${txt.bg === v ? 'on' : ''}" data-bg="${v}">${n}</button>`)
    .join('')}</div>
  <div class="lbl">Position</div>
  <div class="chips">${[
    ['top', 'Top'],
    ['mid', 'Center'],
    ['bot', 'Bottom'],
    ['l', 'Left'],
    ['r', 'Right'],
  ]
    .map(([v, n]) => `<button class="chip" data-pos="${v}">${n}</button>`)
    .join('')}</div>
  <div class="lbl">Title presets</div>
  <div class="chips">${TITLE_PRESETS.map((p, i) => `<button class="chip" data-tpreset="${i}">${p.n}</button>`).join('')}</div>
  <div class="lbl">Animation</div>
  <div class="chips wide">${TEXT_ANIMS.map(([v, n]) => `<button class="chip ${txt.anim === v ? 'on' : ''}" data-anim="${v}">${n}</button>`).join('')}</div>`;
}

function captionsPanel() {
  const caps = state.clips.filter((c) => c.caption).sort((x, y) => x.start - y.start);
  const anyCap = caps[0];
  const LANGS = [
    ['auto', 'Auto-detect'],
    ['en', 'English'],
    ['hi', 'Hindi'],
    ['bn', 'Bengali'],
    ['ta', 'Tamil'],
    ['te', 'Telugu'],
    ['mr', 'Marathi'],
    ['gu', 'Gujarati'],
    ['kn', 'Kannada'],
    ['ml', 'Malayalam'],
    ['pa', 'Punjabi'],
  ];
  setTimeout(() => {
    const autoBtn = $('#capAuto');
    if (!autoBtn) return;
    autoBtn.addEventListener('click', () => autoCaption(CAPLANG));
    const ls = $('#capLang');
    if (ls)
      ls.addEventListener('change', () => {
        CAPLANG = ls.value;
      });
    $$('.txta').forEach((ta) =>
      ta.addEventListener('input', () => {
        const c = getClip(ta.dataset.id);
        if (!c) return;
        retimeCaptionLine(c, ta.value);
        renderFrame(t);
      })
    );
    $$('.txta').forEach((ta) =>
      ta.addEventListener('change', () => {
        pushHistory();
        renderTimeline();
      })
    );
    $$('.txtime').forEach((b) =>
      b.addEventListener('click', () => {
        const c = getClip(b.dataset.id);
        if (c) seek(c.start + 0.02);
      })
    );
    $$('.txrow').forEach((row) =>
      row.addEventListener('click', (e) => {
        if (e.target.classList.contains('txta')) return;
        const c = getClip(row.dataset.id);
        if (c) {
          selectClip(c.id);
          seek(c.start + 0.02);
        }
      })
    );
    $$('[data-cpreset]').forEach((b) =>
      b.addEventListener('click', () => {
        const p = CAPTION_PRESETS[+b.dataset.cpreset];
        if (!p) return;
        state.clips.filter((c) => c.caption).forEach((c) => Object.assign(c.text, p.t));
        renderPanel();
        renderFrame(t);
        pushHistory();
      })
    );
    const sz = $('#capSize');
    if (sz)
      onRange(sz, (v) => {
        state.clips.filter((c) => c.caption).forEach((c) => (c.text.size = v));
      });
    const hb = $('#capHl');
    if (hb)
      hb.addEventListener('input', () => {
        state.clips.filter((c) => c.caption).forEach((c) => (c.text.hlBg = hb.value));
        renderFrame(t);
      });
    const bg = $('#capBg');
    if (bg)
      bg.addEventListener('change', () => {
        state.clips.filter((c) => c.caption).forEach((c) => (c.text.bg = bg.value));
        renderFrame(t);
        pushHistory();
      });
    const ex = $('#capExport');
    if (ex) ex.addEventListener('click', exportSRT);
    const cl = $('#capClear');
    if (cl)
      cl.addEventListener('click', () => {
        state.clips = state.clips.filter((c) => !c.caption);
        pushHistory();
        renderAll();
        toast('Captions cleared');
      });
    const byokKey = $('#capKey');
    if (byokKey)
      byokKey.addEventListener('change', () => {
        AI.keys[AI.provider] = byokKey.value.trim();
        AI.save();
        toast('Key saved');
      });
  });
  return `
  <button class="btn primary big" id="capAuto">Auto caption</button>
  <div class="row2">
    <select id="capLang" class="sel">${LANGS.map(([v, n]) => `<option value="${v}" ${CAPLANG === v ? 'selected' : ''}>${n}</option>`).join('')}</select>
  </div>
  <p class="hint">Captions are generated from this clip's audio, then each word lights up as it is spoken. Fix any misheard word in the transcript below — the timing follows automatically.</p>
  ${
    BYOK
      ? `<input id="capKey" type="password" placeholder="Your transcription API key" value="${escapeHtml(AI.key())}">`
      : ''
  }
  ${
    caps.length
      ? `<div class="lbl">Transcript · ${caps.length} lines</div>
  <div id="transcript">${caps
    .map(
      (c) => `<div class="txrow" data-id="${c.id}">
      <div class="txtime" data-id="${c.id}">${fmt(c.start).slice(0, 5)}</div>
      <div style="flex:1;min-width:0">
        <textarea class="txta" data-id="${c.id}" rows="2" spellcheck="true">${escapeHtml(c.text.str || '')}</textarea>
      </div>
    </div>`
    )
    .join('')}</div>
  <div class="lbl">Caption presets</div>
  <div class="chips">${CAPTION_PRESETS.map((p, i) => `<button class="chip" data-cpreset="${i}">${p.n}</button>`).join('')}</div>
  <div class="lbl">Caption style</div>
  <label class="row"><span>Size</span><input id="capSize" type="range" min="28" max="110" step="1" value="${(anyCap.text && anyCap.text.size) || 54}" data-bind="size"><b>${(anyCap.text && anyCap.text.size) || 54}</b></label>
  <div class="row2"><span class="hint">Highlight</span><input type="color" id="capHl" value="${(anyCap.text && anyCap.text.hlBg) || '#2ee6a8'}">
    <select id="capBg" class="sel">
      <option value="none" ${anyCap.text.bg === 'none' ? 'selected' : ''}>No box</option>
      <option value="rgba(0,0,0,0.45)" ${anyCap.text.bg === 'rgba(0,0,0,0.45)' ? 'selected' : ''}>Dark box</option>
      <option value="rgba(0,0,0,0.72)" ${anyCap.text.bg === 'rgba(0,0,0,0.72)' ? 'selected' : ''}>Black box</option>
      <option value="rgba(255,255,255,0.85)" ${anyCap.text.bg === 'rgba(255,255,255,0.85)' ? 'selected' : ''}>White box</option>
    </select></div>
  <div class="btnrow">
    <button class="btn" id="capExport">Export .srt</button>
    <button class="btn" id="capClear">Clear all</button>
  </div>`
      : '<div class="empty">No captions yet.<br>Tap <b>Auto caption</b> and the whole clip is transcribed — then edit any line here.</div>'
  }`;
}

function importSRT(text) {
  const blocks = text.replace(/\r/g, '').split(/\n\n+/);
  let n = 0;
  for (const b of blocks) {
    const lines = b.split('\n').filter(Boolean);
    const tm = lines.find((l) => l.includes('-->'));
    if (!tm) continue;
    const [a, z] = tm.split('-->').map((s) => parseSrtTime(s.trim()));
    const str = lines.slice(lines.indexOf(tm) + 1).join(' ');
    if (!str) continue;
    const c = addTextClip(str);
    c.start = a;
    c.dur = Math.max(0.4, z - a);
    c.y = 0.3;
    c.text.size = 54;
    c.text.bg = 'rgba(0,0,0,0.6)';
    n++;
  }
  pushHistory();
  renderAll();
  toast(n + ' captions imported');
}

function parseSrtTime(s) {
  const m = s.match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return 0;
  return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
}

function exportSRT() {
  const caps = clipsOn('T1').filter((c) => c.text && c.text.str);
  if (!caps.length) return toast('No captions to export');
  const pad = (n, l = 2) => String(n).padStart(l, '0');
  const ts = (s) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(Math.floor(s % 60))},${pad(Math.floor((s % 1) * 1000), 3)}`;
  const body = caps.map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(c.start + c.dur)}\n${c.text.str}\n`).join('\n');
  download(new Blob([body], { type: 'text/plain' }), 'captions.srt');
}

const TITLE_PRESETS = [
  { n: 'Bold white', t: { size: 84, color: '#ffffff', font: 'sans', bg: 'none', stroke: true, anim: 'pop' }, y: 0 },
  { n: 'Lower third', t: { size: 44, color: '#ffffff', font: 'sans', bg: 'rgba(0,0,0,0.62)', stroke: false, anim: 'slideLeft' }, y: 0.3 },
  { n: 'Caption bar', t: { size: 52, color: '#ffffff', font: 'sans', bg: 'rgba(0,0,0,0.55)', stroke: false, anim: 'fade' }, y: 0.32 },
  { n: 'Mint highlight', t: { size: 64, color: '#04120d', font: 'sans', bg: '#2ee6a8', stroke: false, anim: 'scaleIn' }, y: 0.28 },
  { n: 'News strap', t: { size: 40, color: '#ffffff', font: 'impact', bg: '#e5484d', stroke: false, anim: 'slideUp' }, y: 0.33 },
  { n: 'Cinema title', t: { size: 92, color: '#ffffff', font: 'serif', bg: 'none', stroke: true, anim: 'blurIn' }, y: -0.22 },
  { n: 'Typewriter', t: { size: 58, color: '#ffffff', font: 'mono', bg: 'rgba(0,0,0,0.5)', stroke: false, anim: 'type' }, y: 0.3 },
  { n: 'Neon glow', t: { size: 76, color: '#7cf7d0', font: 'sans', bg: 'none', stroke: false, anim: 'glow' }, y: 0 },
  { n: 'Big impact', t: { size: 110, color: '#ffffff', font: 'impact', bg: 'none', stroke: true, anim: 'bounce' }, y: 0 },
  { n: 'Minimal', t: { size: 40, color: '#ffffff', font: 'sans', bg: 'none', stroke: false, anim: 'fade' }, y: -0.34 },
];

const CAPTION_PRESETS = [
  { n: 'Clean', t: { size: 54, color: '#ffffff', bg: 'rgba(0,0,0,0.45)', hlBg: '#2ee6a8', font: 'sans' } },
  { n: 'Boxed', t: { size: 50, color: '#ffffff', bg: 'rgba(0,0,0,0.78)', hlBg: '#ffd166', font: 'sans' } },
  { n: 'Karaoke', t: { size: 60, color: '#ffffff', bg: 'none', hlBg: '#6b4eff', font: 'sans' } },
  { n: 'Bold yellow', t: { size: 58, color: '#ffffff', bg: 'none', hlBg: '#ffd400', font: 'impact' } },
  { n: 'Light', t: { size: 48, color: '#1f1d2b', bg: 'rgba(255,255,255,0.88)', hlBg: '#6b4eff', font: 'sans' } },
  { n: 'Subtle', t: { size: 44, color: '#ffffff', bg: 'none', hlBg: '#2ee6a8', font: 'serif' } },
];

function filtersPanel(c) {
  if (!c || c.kind === 'audio') return noSel('Select a video, photo or text clip to apply a look.');
  setTimeout(() => {
    if (!$('[data-look]')) return;
    $$('[data-look]').forEach((b) =>
      b.addEventListener('click', () => {
        c.filter = b.dataset.look;
        if (c.lookIntensity == null) c.lookIntensity = 1;
        renderPanel();
        renderFrame(t);
        pushHistory();
      })
    );
    const li = $('#lookInt');
    if (li) onRange(li, (v) => (c.lookIntensity = v));
    const all = $('#lookAll');
    if (all)
      all.addEventListener('click', () => {
        state.clips.filter((x) => x.kind === 'video' || x.kind === 'image').forEach((x) => {
          x.filter = c.filter;
          x.lookIntensity = c.lookIntensity == null ? 1 : c.lookIntensity;
        });
        pushHistory();
        renderFrame(t);
        toast('Look applied to every clip');
      });
  });
  return `<div class="chips wide">${Object.keys(LOOKS)
    .map((k) => `<button class="chip ${c.filter === k ? 'on' : ''}" data-look="${k}">${LOOKS[k].n}</button>`)
    .join('')}</div>
  <label class="row"><span>Intensity</span><input id="lookInt" type="range" min="0" max="1" step="0.05" value="${c.lookIntensity == null ? 1 : c.lookIntensity}" data-bind="int"><b>${Math.round((c.lookIntensity == null ? 1 : c.lookIntensity) * 100)}%</b></label>
  <div class="btnrow"><button class="btn" id="lookAll">Apply this look to all clips</button></div>`;
}

function adjustPanel(c) {
  if (!c) return noSel('Select a clip to adjust colour, framing, blending and transitions.');
  const isVisual = c.kind !== 'audio';
  setTimeout(() => {
    if (!$('#adjB')) return;
    const map = { Bright: 'b', Contrast: 'c', Saturation: 's', Hue: 'h' };
    $$('input[type=range]', $('#panelBody')).forEach((inp) => {
      const key = map[inp.dataset.bind];
      if (!key) return;
      onRange(inp, (v) => (c.adj[key] = v));
    });
    const setProp = (prop, v) => {
      const lt = t - c.start;
      if (window.VitarKeys && VitarKeys.keyIndexAt(c, prop, lt) >= 0) VitarKeys.addKey(c, prop, lt, v);
      else c[prop] = v;
    };
    onRange($('#adjScale'), (v) => setProp('scale', v));
    onRange($('#adjX'), (v) => setProp('x', v));
    onRange($('#adjY'), (v) => setProp('y', v));
    onRange($('#adjRot'), (v) => setProp('rotate', v));
    onRange($('#adjOp'), (v) => setProp('opacity', v));

    // keyframe editor for this clip
    const kfHost = $('#kfHost');
    if (kfHost && window.VitarKeysUI && (c.kind === 'video' || c.kind === 'image' || c.kind === 'text' || c.kind === 'sticker')) {
      kfHost.innerHTML = '';
      VitarKeysUI.mount(kfHost, c, [
        { key: 'scale', label: 'Scale', min: 0.2, max: 3, step: 0.01 },
        { key: 'x', label: 'X', min: -0.5, max: 0.5, step: 0.01 },
        { key: 'y', label: 'Y', min: -0.5, max: 0.5, step: 0.01 },
        { key: 'rotate', label: 'Rotate', min: -180, max: 180, step: 1 },
        { key: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.01 },
      ], {
        getTime: () => Math.max(0, Math.min(c.dur, t - c.start)),
        onChange: () => {
          renderFrame(t);
          pushHistory();
        },
      });
    }
    const pip = $('#mkPip');
    if (pip) pip.addEventListener('click', makePiP);
    const srcDur = (media[c.mediaId] && media[c.mediaId].duration) || 600;
    const applyTrim = (inP, outP) => {
      inP = clamp(inP, 0, srcDur - 0.1);
      outP = clamp(outP, inP + 0.1, srcDur);
      const speed = c.speed || 1;
      c.inPoint = inP;
      c.dur = (outP - inP) / speed;
      const iEl = $('#trIn');
      const oEl = $('#trOut');
      if (iEl) iEl.value = inP.toFixed(2);
      if (oEl) oEl.value = outP.toFixed(2);
      renderTimeline();
      requestRender();
      updateTimeLabel();
    };
    const ti = $('#trIn');
    if (ti) ti.addEventListener('change', () => applyTrim(+ti.value, +($('#trOut') || { value: srcDur }).value));
    const to = $('#trOut');
    if (to) to.addEventListener('change', () => applyTrim(+($('#trIn') || { value: 0 }).value, +to.value));
    const ts1 = $('#trStart');
    if (ts1)
      ts1.addEventListener('click', () => {
        const delta = t - c.start;
        if (delta <= 0.02) return toast('Move the playhead inside the clip');
        applyTrim((c.inPoint || 0) + delta * (c.speed || 1), (c.inPoint || 0) + c.dur * (c.speed || 1));
        c.start = t;
        c.dur = c.dur - delta;
        pushHistory();
        renderAll();
      });
    const te = $('#trEnd');
    if (te)
      te.addEventListener('click', () => {
        if (t <= c.start + 0.05) return toast('Move the playhead inside the clip');
        applyTrim(c.inPoint || 0, (c.inPoint || 0) + (t - c.start) * (c.speed || 1));
        pushHistory();
        renderAll();
      });
    const crop = () => {
      c.crop = {
        l: +($('#crL') || { value: 0 }).value,
        r: +($('#crR') || { value: 0 }).value,
        t: +($('#crT') || { value: 0 }).value,
        b: +($('#crB') || { value: 0 }).value,
      };
      renderFrame(t);
    };
    ['#crL', '#crR', '#crT', '#crB'].forEach((sel) => {
      const el = $(sel);
      if (el) el.addEventListener('input', crop);
      if (el) el.addEventListener('change', () => pushHistory());
    });
    const bl = $('#adjBlend');
    if (bl) bl.addEventListener('change', () => { c.blend = bl.value; renderFrame(t); pushHistory(); });
    const tr = $('#adjTrans');
    if (tr)
      tr.addEventListener('change', () => {
        c.transIn = { type: tr.value, dur: (c.transIn && c.transIn.dur) || 0.6 };
        renderPanel();
        renderFrame(t);
        pushHistory();
      });
    const td = $('#adjTransDur');
    if (td) onRange(td, (v) => { c.transIn = { type: (c.transIn && c.transIn.type) || 'dissolve', dur: v }; renderFrame(t); });
    const ov = $('#adjOverlap');
    if (ov)
      ov.addEventListener('click', () => {
        const dur = (c.transIn && c.transIn.dur) || 0.6;
        const prev = clipsOn(c.trackId).filter((x) => x.id !== c.id && x.start < c.start).pop();
        if (!prev) return toast('No clip before this one on the track');
        if (!c.transIn || c.transIn.type === 'none') c.transIn = { type: 'dissolve', dur };
        c.start = Math.max(prev.start + 0.1, c.start - dur);
        pushHistory();
        renderAll();
        toast('Overlapped with the previous clip');
      });
    $('#adjFlip').addEventListener('click', () => { c.flipH = !c.flipH; renderFrame(t); pushHistory(); });
    $('#adjReset').addEventListener('click', () => {
      c.adj = { b: 1, c: 1, s: 1, h: 0 };
      c.scale = 1; c.x = 0; c.y = 0; c.rotate = 0; c.flipH = false; c.opacity = 1;
      renderPanel(); renderFrame(t); pushHistory();
    });
  });
  const a = c.adj;
  return `
  <label class="row"><span>Bright</span><input id="adjB" type="range" min="0.4" max="1.8" step="0.01" value="${a.b}" data-bind="Bright"><b>${a.b.toFixed(2)}</b></label>
  <label class="row"><span>Contrast</span><input id="adjC" type="range" min="0.4" max="1.8" step="0.01" value="${a.c}" data-bind="Contrast"><b>${a.c.toFixed(2)}</b></label>
  <label class="row"><span>Saturation</span><input id="adjS" type="range" min="0" max="2" step="0.01" value="${a.s}" data-bind="Saturation"><b>${a.s.toFixed(2)}</b></label>
  <label class="row"><span>Hue</span><input id="adjH" type="range" min="-180" max="180" step="1" value="${a.h}" data-bind="Hue"><b>${a.h}</b></label>
  ${isVisual ? `
  <div class="lbl">Framing</div>
  <label class="row"><span>Scale</span><input id="adjScale" type="range" min="0.2" max="3" step="0.01" value="${c.scale}" data-bind="scale"><b>${c.scale.toFixed(2)}</b></label>
  <label class="row"><span>X</span><input id="adjX" type="range" min="-0.5" max="0.5" step="0.01" value="${c.x}" data-bind="x"><b>${c.x.toFixed(2)}</b></label>
  <label class="row"><span>Y</span><input id="adjY" type="range" min="-0.5" max="0.5" step="0.01" value="${c.y}" data-bind="y"><b>${c.y.toFixed(2)}</b></label>
  <label class="row"><span>Rotate</span><input id="adjRot" type="range" min="-180" max="180" step="1" value="${c.rotate}" data-bind="rot"><b>${c.rotate}</b></label>
  <label class="row"><span>Opacity</span><input id="adjOp" type="range" min="0" max="1" step="0.01" value="${c.opacity}" data-bind="op"><b>${Math.round(c.opacity * 100)}%</b></label>
  ${
    c.kind === 'video' || c.kind === 'image'
      ? `<div class="btnrow"><button class="btn" id="mkPip">Make picture-in-picture</button></div>`
      : ''
  }
  <div class="lbl">Keyframes</div>
  <div id="kfHost"></div>
  <div class="lbl">Trim</div>
  <div class="row2">
    <label class="minifield"><span>In</span><input id="trIn" type="number" step="0.1" min="0" value="${(c.inPoint || 0).toFixed(2)}"></label>
    <label class="minifield"><span>Out</span><input id="trOut" type="number" step="0.1" min="0" value="${((c.inPoint || 0) + c.dur * (c.speed || 1)).toFixed(2)}"></label>
  </div>
  <div class="btnrow">
    <button class="btn" id="trStart">Start → playhead</button>
    <button class="btn" id="trEnd">End → playhead</button>
  </div>
  <p class="hint">In and out are source times. The two buttons move the clip edges to the playhead without touching the other clips.</p>
  <div class="lbl">Crop</div>
  <label class="row"><span>Left</span><input id="crL" type="range" min="0" max="0.45" step="0.01" value="${(c.crop && c.crop.l) || 0}" data-bind="cl"><b>${Math.round(((c.crop && c.crop.l) || 0) * 100)}%</b></label>
  <label class="row"><span>Right</span><input id="crR" type="range" min="0" max="0.45" step="0.01" value="${(c.crop && c.crop.r) || 0}" data-bind="cr"><b>${Math.round(((c.crop && c.crop.r) || 0) * 100)}%</b></label>
  <label class="row"><span>Top</span><input id="crT" type="range" min="0" max="0.45" step="0.01" value="${(c.crop && c.crop.t) || 0}" data-bind="ct"><b>${Math.round(((c.crop && c.crop.t) || 0) * 100)}%</b></label>
  <label class="row"><span>Bottom</span><input id="crB" type="range" min="0" max="0.45" step="0.01" value="${(c.crop && c.crop.b) || 0}" data-bind="cb"><b>${Math.round(((c.crop && c.crop.b) || 0) * 100)}%</b></label>
  <div class="lbl">Blend mode</div>
  <select id="adjBlend" class="sel">${BLENDS.map((b) => `<option value="${b}" ${(c.blend || 'source-over') === b ? 'selected' : ''}>${b}</option>`).join('')}</select>
  <div class="lbl">Transition in</div>
  <select id="adjTrans" class="sel">${Object.keys(TRANSITIONS).map((k) => `<option value="${k}" ${((c.transIn && c.transIn.type) || 'none') === k ? 'selected' : ''}>${TRANSITIONS[k]}</option>`).join('')}</select>
  <label class="row"><span>Length</span><input id="adjTransDur" type="range" min="0.2" max="2" step="0.05" value="${(c.transIn && c.transIn.dur) || 0.6}" data-bind="tdur"><b>${((c.transIn && c.transIn.dur) || 0.6).toFixed(2)}s</b></label>
  <div class="btnrow"><button class="btn" id="adjOverlap">Overlap previous clip</button><button class="btn" id="adjFlip">Flip</button></div>
  ` : ''}
  <div class="btnrow"><button class="btn" id="adjReset">Reset adjustments</button></div>`;
}

function speedPanel(c) {
  if (!c || c.kind === 'text' || c.kind === 'image') return noSel('Select a video or audio clip to change its speed.');
  setTimeout(() => {
    if (!$('#spd')) return;
    onRange($('#spd'), (v) => {
      c.speed = v;
      const m = media[c.mediaId];
      if (m && c.kind !== 'image') c.dur = Math.min(c.dur, Math.max(0.2, (m.duration - c.inPoint) / v));
      renderTimeline();
    });
  });
  return `<label class="row"><span>Speed</span><input id="spd" type="range" min="0.25" max="3" step="0.05" value="${c.speed}" data-bind="speed"><b>${c.speed.toFixed(2)}x</b></label>
  <div class="chips">${[0.25, 0.5, 1, 1.5, 2, 3].map((v) => `<button class="chip" data-sp="${v}">${v}x</button>`).join('')}</div>
  <p class="hint">Speed is applied to the source video and its audio pitch stays natural.</p>`;
}

function audioPanel(c) {
  if (!c || c.kind === 'text' || c.kind === 'image') return noSel('Select a video or audio clip to control its sound.');
  const cleaned = !!c.cleanMediaId;
  setTimeout(() => {
    if (!$('#vol')) return;
    onRange($('#vol'), (v) => {
      c.volume = v;
      syncElements(t, playing);
    });
    onRange($('#fin'), (v) => (c.fadeIn = v));
    onRange($('#fout'), (v) => (c.fadeOut = v));
    const st = $('#nrStr');
    if (st) st.addEventListener('change', () => pushHistory());
    denoiseService().then((s) => {
      const sel = $('#nrMode');
      if (!sel) return;
      const opt = sel.querySelector('option[value="studio"]');
      if (!s.ok) {
        opt.disabled = true;
        opt.textContent = 'Studio \u2014 AI model (not on this deployment)';
      } else {
        opt.textContent = 'Studio \u2014 AI model (' + bestBackendLabel(s.backends) + ')';
      }
    });
    $('#nr').addEventListener('click', async () => {
      const strength = st ? +st.value : 0.8;
      const mode = $('#nrMode') ? $('#nrMode').value : 'fast';
      pause();
      try {
        if (mode === 'voice') {
          showBusy('Voice AI', 'cleaning the voice on this device');
          startCrawl(90);
          const clean = await rnnoiseDenoise(c, (n) => setBusy(null, n));
          stopCrawl();
          setBusy(100, 'done');
          installCleanAudio(c, clean, 48000);
          hideBusy();
          pushHistory();
          renderPanel();
          renderAll();
          toast('Voice AI applied');
        } else if (mode === 'studio') {
          showBusy('Studio noise removal', 'separating the voice from the background');
          startCrawl(92);
          const clean = await denoiseStudio(c, strength, (p, el) => setBusy(Math.round((p || 0) * 100), 'working\u2026 ' + (el ? el + 's' : '')));
          stopCrawl();
          setBusy(100, 'done');
          installCleanAudio(c, clean);
          hideBusy();
          pushHistory();
          renderPanel();
          renderAll();
          toast('Studio noise removal applied');
        } else {
          showBusy('Removing background noise', 'analysing this clip on the device');
          startCrawl(85);
          const r = await denoiseClip(c, strength, (n) => setBusy(null, n));
          stopCrawl();
          setBusy(100, 'done');
          hideBusy();
          pushHistory();
          renderPanel();
          renderAll();
          const drop = r.before > 0 ? Math.round((1 - r.after / r.before) * 100) : 0;
          toast('Noise removed \u2014 overall level ' + drop + '% lower');
        }
      } catch (e) {
        hideBusy();
        toast(e && e.message === 'NO_AUDIO' ? 'That clip has no usable audio track' : 'Noise removal failed: ' + (e.message || e));
      }
    });
    const un = $('#nrUndo');
    if (un)
      un.addEventListener('click', () => {
        removeCleanAudio(c);
        pushHistory();
        renderPanel();
        renderAll();
        toast('Back to the original audio');
      });
  });
  return `
  <label class="row"><span>Volume</span><input id="vol" type="range" min="0" max="2" step="0.01" value="${c.volume}" data-bind="vol"><b>${Math.round(c.volume * 100)}%</b></label>
  <label class="row"><span>Fade in</span><input id="fin" type="range" min="0" max="3" step="0.05" value="${c.fadeIn}" data-bind="fin"><b>${c.fadeIn.toFixed(2)}s</b></label>
  <label class="row"><span>Fade out</span><input id="fout" type="range" min="0" max="3" step="0.05" value="${c.fadeOut}" data-bind="fout"><b>${c.fadeOut.toFixed(2)}s</b></label>
  <div class="lbl">Noise removal ${cleaned ? '\u00b7 applied' : ''}</div>
  <label class="row"><span>Strength</span><input id="nrStr" type="range" min="0.3" max="1" step="0.05" value="0.8" data-bind="str"><b>0.80</b></label>
  <select id="nrMode" class="sel">
    <option value="fast">Fast \u2014 on this device</option>
    <option value="voice">Voice AI \u2014 on this device</option>
    <option value="studio">Studio \u2014 AI model</option>
  </select>
  <div class="btnrow">
    <button class="btn ${cleaned ? '' : 'primary'}" id="nr">${cleaned ? 'Re-run noise removal' : 'Remove background noise'}</button>
    ${cleaned ? '<button class="btn" id="nrUndo">Undo</button>' : ''}
  </div>
  <p class="hint" id="nrHint">Fast mode learns the hiss and room tone of this clip and subtracts it, on the device, in under a second. Studio mode sends the clip's audio to the noise-removal model, which separates the voice from everything else \u2014 slower, and much stronger on traffic, fans and music.</p>`;
}

/* ------------------------------------------------------- stickers & backgrounds */

function addStickerClip(type, value, color) {
  const c = {
    id: uid(),
    trackId: 'T1',
    kind: 'sticker',
    mediaId: null,
    name: type === 'emoji' ? value : 'Sticker',
    start: t,
    dur: 3,
    inPoint: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    filter: 'none',
    adj: { b: 1, c: 1, s: 1, h: 0 },
    x: 0,
    y: 0,
    scale: 1,
    rotate: 0,
    opacity: 1,
    flipH: false,
    noise: false,
    sticker: { type, value, color: color || '#ffd166', size: 240, anim: 'pop' },
    text: { str: '', size: 64, color: '#fff', font: 'sans', bg: 'none', stroke: true, anim: 'none' },
  };
  state.clips.push(c);
  selectedId = c.id;
  pushHistory();
  renderAll();
  setTab('adjust');
  return c;
}

function addBackgroundClip(bgId) {
  const bg = BACKGROUNDS.find((b) => b.id === bgId);
  if (!bg) return;
  const c = {
    id: uid(),
    trackId: 'V1',
    kind: 'background',
    mediaId: null,
    name: bg.n,
    start: 0,
    dur: Math.max(4, projectDuration() || 4),
    inPoint: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    filter: 'none',
    adj: { b: 1, c: 1, s: 1, h: 0 },
    x: 0,
    y: 0,
    scale: 1,
    rotate: 0,
    opacity: 1,
    flipH: false,
    noise: false,
    bg: { type: bg.type, pattern: bg.pattern, a: bg.a, b: bg.b, angle: bg.angle },
    text: { str: '', size: 64, color: '#fff', font: 'sans', bg: 'none', stroke: true, anim: 'none' },
  };
  state.clips.push(c);
  selectedId = c.id;
  pushHistory();
  renderAll();
  toast(bg.n + ' background added');
  return c;
}

/* --------------------------------------------------------- insert a section
   Take a range out of one source file and drop it on the timeline as its own
   clip. The same media can be used as many times as you like. */

const RANGE = { mediaId: null, in: 0, out: 0 };

function openRange(mediaId) {
  const m = media[mediaId];
  if (!m) return;
  const dur = m.kind === 'image' ? 4 : Math.max(0.2, m.duration || 10);
  RANGE.mediaId = mediaId;
  RANGE.in = 0;
  RANGE.out = dur;
  const v = $('#rangeVid');
  if (v) {
    if (m.kind === 'image') {
      v.style.display = 'none';
    } else {
      v.style.display = 'block';
      v.src = m.url;
      v.currentTime = 0;
    }
  }
  const i = $('#rangeIn');
  const o = $('#rangeOut');
  if (i) {
    i.max = dur;
    i.value = 0;
  }
  if (o) {
    o.max = dur;
    o.value = dur;
  }
  const ttl = $('#rangeTitle');
  if (ttl) ttl.textContent = m.name + ' — pick a section';
  updateRange();
  $('#rangeWrap').classList.add('show');
}

function updateRange() {
  const i = $('#rangeIn');
  const o = $('#rangeOut');
  if (!i || !o) return;
  let a1 = +i.value;
  let b1 = +o.value;
  if (b1 - a1 < 0.2) {
    if (document.activeElement === i) b1 = a1 + 0.2;
    else a1 = b1 - 0.2;
    i.value = a1;
    o.value = b1;
  }
  RANGE.in = a1;
  RANGE.out = b1;
  const info = $('#rangeInfo');
  if (info) info.textContent = fmt(a1) + ' → ' + fmt(b1) + '  ·  ' + (b1 - a1).toFixed(2) + 's';
  const v = $('#rangeVid');
  if (v && v.style.display !== 'none') {
    try {
      v.currentTime = a1;
    } catch (e) {}
  }
}

function addRange() {
  const m = media[RANGE.mediaId];
  if (!m) return;
  const dur = Math.max(0.2, RANGE.out - RANGE.in);
  const track = targetTrackFor(m.kind);
  const clip = {
    id: uid(),
    trackId: track,
    kind: m.kind,
    mediaId: m.id,
    name: m.name + ' · ' + dur.toFixed(1) + 's',
    start: endOfTrack(track),
    dur,
    inPoint: RANGE.in,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    filter: 'none',
    adj: { b: 1, c: 1, s: 1, h: 0 },
    x: 0,
    y: 0,
    scale: 1,
    rotate: 0,
    opacity: 1,
    flipH: false,
    noise: false,
    text: { str: '', size: 64, color: '#fff', font: 'sans', bg: 'none', stroke: true, anim: 'none' },
  };
  state.clips.push(clip);
  selectedId = clip.id;
  $('#rangeWrap').classList.remove('show');
  pushHistory();
  renderAll();
  toast('Section added (' + dur.toFixed(1) + 's)');
}

/* ------------------------------------------------------------ canvas settings */

/* ---------------------------------------------------------------- transitions */

function transitionsPanel() {
  const c = getClip(selectedId);
  setTimeout(() => {
    $$('[data-tr]').forEach((b) =>
      b.addEventListener('click', () => {
        const cc = getClip(selectedId);
        if (!cc) return toast('Select a clip on the timeline first');
        const side = $('#trSide') ? $('#trSide').value : 'in';
        const dur = +($('#trDur') ? $('#trDur').value : 0.6);
        const ease = $('#trEase') ? $('#trEase').value : 'smooth';
        const rec = { type: b.dataset.tr, dur, ease };
        if (side === 'in') cc.transIn = rec;
        else cc.transOut = rec;
        pushHistory();
        renderAll();
        renderFrame(Math.max(cc.start + 0.05, t));
        toast(TRANSITIONS[b.dataset.tr].n + ' · ' + side);
      })
    );
    const side = $('#trSide');
    if (side) side.addEventListener('change', renderPanel);
    const dur = $('#trDur');
    if (dur)
      dur.addEventListener('input', () => {
        const cc = getClip(selectedId);
        if (!cc) return;
        const d = +dur.value;
        if (cc.transIn) cc.transIn.dur = d;
        if (cc.transOut) cc.transOut.dur = d;
        const lbl = $('#trDurLbl');
        if (lbl) lbl.textContent = d.toFixed(1) + 's';
        requestRender();
      });
    const ease = $('#trEase');
    if (ease)
      ease.addEventListener('change', () => {
        const cc = getClip(selectedId);
        if (!cc) return;
        if (cc.transIn) cc.transIn.ease = ease.value;
        if (cc.transOut) cc.transOut.ease = ease.value;
        requestRender();
        pushHistory();
      });
    const clr = $('#trClear');
    if (clr)
      clr.addEventListener('click', () => {
        const cc = getClip(selectedId);
        if (!cc) return;
        cc.transIn = null;
        cc.transOut = null;
        pushHistory();
        renderAll();
      });
  });

  const side = $('#trSide') ? $('#trSide').value : 'in';
  const cur = c ? (side === 'in' ? c.transIn : c.transOut) : null;
  const curType = (cur && cur.type) || 'none';
  const curDur = cur && cur.dur ? cur.dur : 0.6;
  const curEase = (cur && cur.ease) || 'smooth';
  return `<p class="hint">${Object.keys(TRANSITIONS).length - 1} transitions. Pick one, then tune how long it lasts and how it eases. Clip transitions need the clips to touch or overlap on the same track.</p>
  <div class="row2">
    <select id="trSide" class="sel">
      <option value="in" ${side === 'in' ? 'selected' : ''}>In — at the start</option>
      <option value="out" ${side === 'out' ? 'selected' : ''}>Out — at the end</option>
    </select>
  </div>
  <label class="row"><span>Length</span><input id="trDur" type="range" min="0.1" max="3" step="0.1" value="${curDur}"><b id="trDurLbl">${(+curDur).toFixed(1)}s</b></label>
  <select id="trEase" class="sel">
    ${Object.keys(EASINGS).map((k) => `<option value="${k}" ${k === curEase ? 'selected' : ''}>${k}</option>`).join('')}
  </select>
  <div class="btnrow"><button class="btn" id="trClear">Remove transition</button></div>
  ${TRANSITION_GROUPS.map(
    ([g, ids]) => `<div class="lbl">${g}</div>
    <div class="trgrid">${ids
      .map(
        (id) =>
          `<button class="trbtn ${curType === id ? 'on' : ''}" data-tr="${id}" title="${TRANSITIONS[id].n}"><span class="trdot k-${TRANSITIONS[id].k}"></span>${TRANSITIONS[id].n}</button>`
      )
      .join('')}</div>`
  ).join('')}`;
}

function canvasPanel() {
  const bg = state.bg || { mode: 'blur', color: '#000000', blur: 26, dim: 0.18 };
  setTimeout(() => {
    $$('[data-bgmode]').forEach((b) =>
      b.addEventListener('click', () => {
        state.bg = Object.assign({}, bg, { mode: b.dataset.bgmode });
        pushHistory();
        renderAll();
      })
    );
    const bl = $('#bgBlur');
    if (bl)
      onRange(bl, (v) => {
        state.bg.blur = v;
        requestRender();
      });
    const dm = $('#bgDim');
    if (dm)
      onRange(dm, (v) => {
        state.bg.dim = v;
        requestRender();
      });
    const col = $('#bgColor');
    if (col)
      col.addEventListener('input', () => {
        state.bg.color = col.value;
        requestRender();
      });
    const fitC = $('#fitContain');
    const fitF = $('#fitFill');
    const c = getClip(selectedId);
    if (c && fitC && fitF) {
      fitC.addEventListener('click', () => {
        c.fit = 'contain';
        pushHistory();
        renderAll();
      });
      fitF.addEventListener('click', () => {
        c.fit = 'cover';
        pushHistory();
        renderAll();
      });
    }
  });
  const c = getClip(selectedId);
  const showFit = c && (c.kind === 'video' || c.kind === 'image');
  return `<p class="hint">When a clip's shape does not match the canvas, it is fitted and the gaps are filled. This is what CapCut does when you switch a vertical video to 16:9.</p>
  <div class="lbl">Gap fill</div>
  <div class="chips">
    ${[
      ['blur', 'Blurred copy'],
      ['color', 'Solid colour'],
      ['none', 'Black'],
    ]
      .map(([v, n]) => `<button class="chip ${bg.mode === v ? 'on' : ''}" data-bgmode="${v}">${n}</button>`)
      .join('')}
  </div>
  ${bg.mode === 'blur' ? `<label class="row"><span>Blur</span><input id="bgBlur" type="range" min="0" max="60" step="1" value="${bg.blur == null ? 26 : bg.blur}" data-bind="bb"><b>${bg.blur == null ? 26 : bg.blur}</b></label>
  <label class="row"><span>Dim</span><input id="bgDim" type="range" min="0" max="0.7" step="0.02" value="${bg.dim || 0}" data-bind="bd"><b>${Math.round((bg.dim || 0) * 100)}%</b></label>` : ''}
  ${bg.mode === 'color' ? `<label class="row"><span>Colour</span><input id="bgColor" type="color" value="${bg.color || '#000000'}"></label>` : ''}
  ${
    showFit
      ? `<div class="lbl">This clip</div>
  <div class="chips">
    <button class="chip ${c.fit !== 'cover' ? 'on' : ''}" id="fitContain">Fit inside</button>
    <button class="chip ${c.fit === 'cover' ? 'on' : ''}" id="fitFill">Fill the frame</button>
  </div>
  <p class="hint">Fit keeps the whole picture visible; fill crops the edges to cover the canvas.</p>`
      : ''
  }`;
}

/* -------------------------------------------------------------- crop tool
   Crop the way people actually crop: pick a ratio, drag the corners. The
   fractions stored on the clip are the same ones the renderer already reads. */

const CROP_RATIOS = [
  ['free', 'Free'],
  ['1:1', '1:1'],
  ['4:5', '4:5'],
  ['9:16', '9:16'],
  ['16:9', '16:9'],
  ['4:3', '4:3'],
  ['3:4', '3:4'],
  ['21:9', '21:9'],
];

function ratioValue(id) {
  if (id === 'free') return 0;
  const [w, h] = id.split(':').map(Number);
  return w / h;
}

/* Trim the source so what is left has the wanted shape. */
function cropToRatio(clip, r) {
  const m = media[clip.mediaId];
  if (!m) return;
  const sw = m.w || 1080;
  const sh = m.h || 1920;
  const srcRatio = sw / sh;
  if (srcRatio > r) {
    const keep = r / srcRatio;
    const side = (1 - keep) / 2;
    clip.crop = { l: side, r: side, t: 0, b: 0 };
  } else {
    const keep = srcRatio / r;
    const side = (1 - keep) / 2;
    clip.crop = { l: 0, r: 0, t: side, b: side };
  }
  clip.cropRatio = r;
}

/* ------------------------------------------------------- auto-reframe (faces)
   The camera path comes back from the facecrop service as one window per frame
   in source pixels. It is applied as a static crop plus keyframes, so the clip
   follows the face without the footage ever being re-encoded. */

function median(arr) {
  const s = arr.slice().sort((p, q) => p - q);
  return s[Math.floor(s.length / 2)];
}

function applyFacePath(clip, path) {
  const frames = (path && path.frames) || [];
  if (!frames.length) return false;
  const src = (path.source && path.source.width) || (media[clip.mediaId] || {}).w || 1080;
  const srcH = (path.source && path.source.height) || (media[clip.mediaId] || {}).h || 1920;

  const wMed = median(frames.map((f) => f.w));
  const hMed = median(frames.map((f) => f.h));
  const cxMed = median(frames.map((f) => f.x + f.w / 2));
  const cyMed = median(frames.map((f) => f.y + f.h / 2));

  // the static part: the crop window that holds most of the move
  clip.crop = {
    l: clamp((cxMed - wMed / 2) / src, 0, 0.45),
    r: clamp(1 - (cxMed + wMed / 2) / src, 0, 0.45),
    t: clamp((cyMed - hMed / 2) / srcH, 0, 0.45),
    b: clamp(1 - (cyMed + hMed / 2) / srcH, 0, 0.45),
  };
  clip.cropRatio = wMed / hMed;

  // the moving part: where the window goes, how much it zooms, how far it rolls
  const step = Math.max(1, Math.round(frames.length / Math.max(8, Math.round(clip.dur * 6))));
  const xs = [];
  const ys = [];
  const scs = [];
  const rots = [];
  for (let i = 0; i < frames.length; i += step) {
    const f = frames[i];
    const tLocal = clamp((f.time || 0) * (clip.speed || 1), 0, clip.dur);
    const dx = (f.x + f.w / 2 - cxMed) / src;
    const dy = (f.y + f.h / 2 - cyMed) / srcH;
    const sc = clamp(hMed / Math.max(1, f.h), 0.75, 1.5);
    xs.push({ t: tLocal, v: +dx.toFixed(4), ease: 'smooth' });
    ys.push({ t: tLocal, v: +dy.toFixed(4), ease: 'smooth' });
    scs.push({ t: tLocal, v: +sc.toFixed(3), ease: 'smooth' });
    if (f.roll != null) rots.push({ t: tLocal, v: +(+f.roll).toFixed(2), ease: 'smooth' });
  }
  clip.keys = clip.keys || {};
  clip.keys.x = xs;
  clip.keys.y = ys;
  clip.keys.scale = scs;
  if (rots.length) clip.keys.rotate = rots;
  clip.faceTrack = { frames: frames.length, detected: path.detected_frames || 0 };
  return true;
}

async function autoReframe(clip) {
  const m = media[clip.mediaId];
  if (!m || !m.blob) throw new Error('That clip has no media to analyse');
  const fd = new FormData();
  fd.append('file', new File([m.blob], m.name || 'clip', { type: m.blob.type || 'video/mp4' }));
  fd.append('aspect', '9:16');
  fd.append('zoom', '3.2');
  fd.append('anchor', 'upper-third');
  const r = await fetch('api/facecrop', { method: 'POST', body: fd });
  if (!r.ok) throw new Error('the face service is not available');
  const j = await r.json();
  if (!j || !j.ok || !j.path) throw new Error(j && j.error ? j.error : 'no camera path came back');
  if (!applyFacePath(clip, j.path)) throw new Error('the path had no frames');
  return j.path;
}

function cropPanel() {
  const c = getClip(selectedId);
  if (!c || (c.kind !== 'video' && c.kind !== 'image')) {
    return `<p class="hint">Select a video or image on the timeline, then pick a shape and drag the corners on the preview.</p>`;
  }
  const cr = c.crop || { l: 0, r: 0, t: 0, b: 0 };
  const m = media[c.mediaId] || {};
  const outW = Math.round((m.w || 1080) * (1 - cr.l - cr.r));
  const outH = Math.round((m.h || 1920) * (1 - cr.t - cr.b));

  setTimeout(() => {
    $$('[data-crratio]').forEach((b) =>
      b.addEventListener('click', () => {
        const cc = getClip(selectedId);
        if (!cc) return;
        const r = ratioValue(b.dataset.crratio);
        if (r) cropToRatio(cc, r);
        else cc.crop = { l: 0, r: 0, t: 0, b: 0 };
        pushHistory();
        renderAll();
        showCropOverlay(cc);
      })
    );
    ['#crL', '#crR', '#crT', '#crB'].forEach((sel) => {
      const el = $(sel);
      if (!el) return;
      el.addEventListener('input', () => {
        const cc = getClip(selectedId);
        if (!cc) return;
        cc.crop = {
          l: +($('#crL') || { value: 0 }).value,
          r: +($('#crR') || { value: 0 }).value,
          t: +($('#crT') || { value: 0 }).value,
          b: +($('#crB') || { value: 0 }).value,
        };
        renderFrame(t);
        showCropOverlay(cc);
      });
      el.addEventListener('change', () => pushHistory());
    });
    const au = $('#crAuto');
    if (au)
      au.addEventListener('click', async () => {
        const cc = getClip(selectedId);
        if (!cc) return;
        au.disabled = true;
        au.textContent = 'Analysing faces\u2026';
        try {
          const p = await autoReframe(cc);
          pushHistory();
          renderAll();
          showCropOverlay(cc);
          toast('Following ' + (p.detected_frames || 0) + ' of ' + (p.total_frames || 0) + ' frames');
        } catch (e) {
          toast('Auto-reframe failed: ' + (e.message || e));
        } finally {
          au.disabled = false;
          au.textContent = 'Auto-reframe this clip';
        }
      });
    const rs = $('#crReset');
    if (rs)
      rs.addEventListener('click', () => {
        const cc = getClip(selectedId);
        if (!cc) return;
        cc.crop = { l: 0, r: 0, t: 0, b: 0 };
        pushHistory();
        renderAll();
        showCropOverlay(cc);
      });
    showCropOverlay(c);
  }, 0);

  const pct = (v) => Math.round((v || 0) * 100);
  return `<p class="hint">Pick a shape, then drag the corners of the box on the preview. The result is ${outW}×${outH}.</p>
  <div class="chips">
    ${CROP_RATIOS.map(([id, label]) => `<button class="chip ${(c.cropRatio || 0) === ratioValue(id) ? 'on' : ''}" data-crratio="${id}">${label}</button>`).join('')}
  </div>
  <label class="row"><span>Left</span><input id="crL" type="range" min="0" max="0.45" step="0.005" value="${cr.l || 0}"><b>${pct(cr.l)}%</b></label>
  <label class="row"><span>Right</span><input id="crR" type="range" min="0" max="0.45" step="0.005" value="${cr.r || 0}"><b>${pct(cr.r)}%</b></label>
  <label class="row"><span>Top</span><input id="crT" type="range" min="0" max="0.45" step="0.005" value="${cr.t || 0}"><b>${pct(cr.t)}%</b></label>
  <label class="row"><span>Bottom</span><input id="crB" type="range" min="0" max="0.45" step="0.005" value="${cr.b || 0}"><b>${pct(cr.b)}%</b></label>
  <div class="btnrow"><button class="btn" id="crReset">Reset crop</button></div>
  <div class="lbl">Follow the face</div>
  <p class="hint">Crops to the subject and drives the camera with it — the effect Shorts and Reels use.</p>
  <div class="btnrow"><button class="btn primary" id="crAuto">Auto-reframe this clip</button></div>`;
}

/* ---- the draggable box on the preview ---- */
let cropDrag = null;

function showCropOverlay(clip) {
  const box = $('#cropBox');
  const wrap = $('#stageWrap');
  if (!box || !wrap) return;
  if (!clip || (clip.kind !== 'video' && clip.kind !== 'image')) {
    box.hidden = true;
    return;
  }
  const cv = $('#stage');
  const cr = clip.crop || { l: 0, r: 0, t: 0, b: 0 };
  const cw = cv.clientWidth,
    chh = cv.clientHeight;
  const ox = cv.offsetLeft,
    oy = cv.offsetTop;
  const left = ox + cw * (cr.l || 0);
  const top = oy + chh * (cr.t || 0);
  const w = Math.max(24, cw * (1 - (cr.l || 0) - (cr.r || 0)));
  const h = Math.max(24, chh * (1 - (cr.t || 0) - (cr.b || 0)));
  box.hidden = false;
  box.style.left = left + 'px';
  box.style.top = top + 'px';
  box.style.width = w + 'px';
  box.style.height = h + 'px';
  box.dataset.clip = clip.id;
}

function hideCropOverlay() {
  const box = $('#cropBox');
  if (box) box.hidden = true;
}

function wireCropOverlay() {
  const box = $('#cropBox');
  const wrap = $('#stageWrap');
  if (!box || !wrap) return;
  box.querySelectorAll('.ch').forEach((h) => {
    h.addEventListener('pointerdown', (e) => {
      const c = getClip(selectedId);
      if (!c) return;
      e.preventDefault();
      e.stopPropagation();
      const cv = $('#stage');
      const rect = cv.getBoundingClientRect();
      cropDrag = {
        corner: h.dataset.c,
        startX: e.clientX,
        startY: e.clientY,
        crop: Object.assign({}, c.crop || { l: 0, r: 0, t: 0, b: 0 }),
        rect,
        clip: c,
      };
      document.body.classList.add('cropping');
      window.addEventListener('pointermove', onCropMove);
      window.addEventListener('pointerup', endCropDrag);
    });
  });
}

function onCropMove(e) {
  if (!cropDrag) return;
  const { corner, startX, startY, crop, rect, clip } = cropDrag;
  const dx = (e.clientX - startX) / rect.width;
  const dy = (e.clientY - startY) / rect.height;
  const next = Object.assign({}, crop);
  const min = 0.05;
  if (corner.includes('l')) next.l = clamp(crop.l + dx, 0, 1 - crop.r - min);
  if (corner.includes('r')) next.r = clamp(crop.r - dx, 0, 1 - crop.l - min);
  if (corner.includes('t')) next.t = clamp(crop.t + dy, 0, 1 - crop.b - min);
  if (corner.includes('b')) next.b = clamp(crop.b - dy, 0, 1 - crop.t - min);
  clip.crop = next;
  clip.cropRatio = 0;                        // free-form once dragged
  renderFrame(t);
  showCropOverlay(clip);
}

function endCropDrag() {
  if (!cropDrag) return;
  window.removeEventListener('pointermove', onCropMove);
  window.removeEventListener('pointerup', endCropDrag);
  document.body.classList.remove('cropping');
  cropDrag = null;
  pushHistory();
  renderPanel();
}

function stickersPanel() {
  setTimeout(() => {
    if (!$('[data-emoji]')) return;
    $$('[data-emoji]').forEach((b) => b.addEventListener('click', () => addStickerClip('emoji', b.dataset.emoji)));
    $$('[data-shape]').forEach((b) =>
      b.addEventListener('click', () => {
        const col = $('#stkColor') ? $('#stkColor').value : '#ffd166';
        const anim = $('#stkAnim') ? $('#stkAnim').value : 'pop';
        const c = addStickerClip('shape', b.dataset.shape, col);
        if (c) c.sticker.anim = anim;
      })
    );
    const cv = $$('.shapeprev');
    cv.forEach((el) => {
      const g = el.getContext('2d');
      g.clearRect(0, 0, el.width, el.height);
      g.translate(el.width / 2, el.height / 2);
      stickerPath(g, el.dataset.shape, el.width * 0.72, '#ffd166');
    });
  });
  return `<p class="hint">Tap a sticker to drop it at the playhead. Drag it on the preview, resize and animate it in Adjust.</p>
  <div class="lbl">Emoji · ${EMOJIS.length}</div>
  <div class="emojigrid">${EMOJIS.map((e) => `<button class="emoji" data-emoji="${e}" title="${e}">${e}</button>`).join('')}</div>
  <div class="lbl">Shapes · ${STICKER_SHAPES.length}</div>
  <div class="shapegrid">${STICKER_SHAPES.map(
    (s) => `<button class="shapebtn" data-shape="${s}" title="${s}"><canvas class="shapeprev" data-shape="${s}" width="46" height="46"></canvas></button>`
  ).join('')}</div>
  <div class="row2"><input type="color" id="stkColor" value="#ffd166" title="Shape colour">
    <select id="stkAnim" class="sel">${STICKER_ANIMS.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select>
  </div>`;
}

function backgroundsPanel() {
  setTimeout(() => {
    if (!$('[data-bgid]')) return;
    $$('[data-bgid]').forEach((b) => b.addEventListener('click', () => addBackgroundClip(b.dataset.bgid)));
  });
  const swatch = (bg) => {
    if (bg.type === 'solid') return `background:${bg.a}`;
    if (bg.type === 'linear') return `background:linear-gradient(${bg.angle || 135}deg, ${bg.a}, ${bg.b})`;
    const pat = {
      dots: 'radial-gradient(circle at 6px 6px, ' + bg.b + ' 2.4px, transparent 2.6px) 0 0/16px 16px',
      stripes: 'repeating-linear-gradient(45deg, ' + bg.b + ' 0 5px, transparent 5px 12px)',
      grid: 'linear-gradient(' + bg.b + ' 1px, transparent 1px) 0 0/14px 14px, linear-gradient(90deg, ' + bg.b + ' 1px, transparent 1px) 0 0/14px 14px',
      waves: 'repeating-radial-gradient(circle at 50% 120%, transparent 0 10px, ' + bg.b + ' 10px 12px)',
      confetti: 'radial-gradient(' + bg.b + ' 2px, transparent 2.2px) 0 0/18px 18px, radial-gradient(' + bg.b + ' 1.6px, transparent 1.8px) 9px 9px/18px 18px',
      rings: 'repeating-radial-gradient(circle at 50% 50%, transparent 0 8px, ' + bg.b + ' 8px 9px)',
      zigzag: 'repeating-linear-gradient(135deg, ' + bg.b + ' 0 4px, transparent 4px 10px)',
      checker: 'conic-gradient(' + bg.b + ' 90deg, transparent 90deg 180deg, ' + bg.b + ' 180deg 270deg, transparent 270deg) 0 0/16px 16px',
    }[bg.pattern] || '';
    return 'background:' + bg.a + ';background-image:' + pat;
  };
  return `<p class="hint">Backgrounds sit behind every clip and animate on their own. Pick one and it spans the project.</p>
  <div class="lbl">Gradients</div>
  <div class="bggrid">${BACKGROUNDS.filter((b) => b.type === 'linear')
    .map((b) => `<button class="bgsw" data-bgid="${b.id}" style="${swatch(b)}" title="${b.n}"></button>`)
    .join('')}</div>
  <div class="lbl">Patterns</div>
  <div class="bggrid">${BACKGROUNDS.filter((b) => b.type === 'pattern')
    .map((b) => `<button class="bgsw" data-bgid="${b.id}" style="${swatch(b)}" title="${b.n}"></button>`)
    .join('')}</div>
  <div class="lbl">Solid</div>
  <div class="bggrid">${BACKGROUNDS.filter((b) => b.type === 'solid')
    .map((b) => `<button class="bgsw" data-bgid="${b.id}" style="${swatch(b)}" title="${b.n}"></button>`)
    .join('')}</div>`;
}

/* ------------------------------------------------------------- templates */

const TEMPLATES = [
  { id: 'yt', n: 'YouTube video', d: '16:9 · crisp look · bold title', aspect: '16:9', look: 'crisp', title: 0, cap: 0 },
  { id: 'reel', n: 'Instagram Reel', d: '9:16 · vivid · karaoke captions', aspect: '9:16', look: 'vivid', title: 0, cap: 2 },
  { id: 'wedding', n: 'Wedding highlight', d: '16:9 · golden · soft titles', aspect: '16:9', look: 'golden', title: 5, cap: 5 },
  { id: 'promo', n: 'Product promo', d: '1:1 · punchy · mint highlight', aspect: '1:1', look: 'punch', title: 3, cap: 1 },
  { id: 'news', n: 'News explainer', d: '16:9 · cinematic · red strap', aspect: '16:9', look: 'cinematic', title: 4, cap: 1 },
  { id: 'podcast', n: 'Podcast clip', d: '9:16 · film · boxed captions', aspect: '9:16', look: 'film', title: 1, cap: 2 },
];

/* ---------------------------------------------------- extended preset library */

Object.assign(LOOKS, {
  tealorange: { n: 'Teal & orange', c: 1.18, s: 1.24, h: 6 },
  bollywood: { n: 'Bollywood', b: 1.06, c: 1.12, s: 1.35, h: -6, sep: 0.06 },
  monsoon: { n: 'Monsoon', b: 0.96, c: 1.1, s: 0.85, h: 12 },
  haldi: { n: 'Haldi', b: 1.1, c: 1.04, s: 1.3, h: -12, sep: 0.16 },
  indigo: { n: 'Indigo', b: 0.98, c: 1.12, s: 1.05, h: 28 },
  kerala: { n: 'Kerala', b: 1.04, c: 1.02, s: 1.18, h: 10 },
  desert: { n: 'Desert', b: 1.08, c: 1.0, s: 1.12, h: -16, sep: 0.22 },
  pastel: { n: 'Pastel', b: 1.12, c: 0.88, s: 0.92 },
  cyber: { n: 'Cyber', c: 1.2, s: 1.4, h: -30 },
  infrared: { n: 'Infrared', c: 1.25, s: 1.5, h: 150 },
  washed: { n: 'Washed', b: 1.14, c: 0.82, s: 0.8, sep: 0.1 },
  kodak: { n: 'Kodak', b: 1.04, c: 1.06, s: 1.12, sep: 0.14 },
  fuji: { n: 'Fuji', b: 1.02, c: 1.08, s: 1.08, h: 8 },
  bleach: { n: 'Bleach', b: 1.1, c: 1.3, s: 0.6 },
});



TITLE_PRESETS.push(
  { n: 'Gradient fill', t: { size: 84, color: '#ffd166', font: 'sans', bg: 'none', stroke: true, anim: 'scaleIn' }, y: -0.1 },
  { n: 'Outline only', t: { size: 92, color: '#ffffff', font: 'impact', bg: 'none', stroke: false, anim: 'fade' }, y: 0 },
  { n: 'Highlight bar', t: { size: 56, color: '#04120d', font: 'sans', bg: '#ffd400', stroke: false, anim: 'slideLeft' }, y: 0.18 },
  { n: 'Quote card', t: { size: 48, color: '#ffffff', font: 'serif', bg: 'rgba(0,0,0,0.72)', stroke: false, anim: 'blurIn' }, y: 0 },
  { n: 'Reel hook', t: { size: 72, color: '#ffffff', font: 'impact', bg: 'none', stroke: true, anim: 'bounce' }, y: -0.26 },
  { n: 'Lower caption', t: { size: 42, color: '#ffffff', font: 'sans', bg: 'rgba(0,0,0,0.55)', stroke: false, anim: 'wordIn' }, y: 0.34 },
  { n: 'Shayari', t: { size: 52, color: '#ffe9c7', font: 'serif', bg: 'none', stroke: true, anim: 'type' }, y: 0 },
  { n: 'Price tag', t: { size: 64, color: '#ffffff', font: 'impact', bg: '#e5484d', stroke: false, anim: 'pop' }, y: 0.24 },
  { n: 'Chapter', t: { size: 46, color: '#ffffff', font: 'mono', bg: 'none', stroke: false, anim: 'fade' }, y: -0.3 },
  { n: 'Sticker label', t: { size: 54, color: '#04120d', font: 'sans', bg: '#2ee6a8', stroke: false, anim: 'rotateIn' }, y: 0.3 }
);

TEMPLATES.push(
  { id: 'recipe', n: 'Recipe / food', d: '9:16 · warm · chunky titles', aspect: '9:16', look: 'haldi', title: 10, cap: 1 },
  { id: 'gym', n: 'Gym / fitness', d: '9:16 · punch · big impact', aspect: '9:16', look: 'punch', title: 8, cap: 3 },
  { id: 'travel', n: 'Travel vlog', d: '16:9 · kodak · lower thirds', aspect: '16:9', look: 'kodak', title: 1, cap: 0 },
  { id: 'study', n: 'Study / lecture', d: '16:9 · crisp · clean captions', aspect: '16:9', look: 'crisp', title: 2, cap: 0 },
  { id: 'festival', n: 'Festival post', d: '1:1 · bollywood · gold title', aspect: '1:1', look: 'bollywood', title: 10, cap: 3 },
  { id: 'shop', n: 'Shop / product ad', d: '4:5 · vivid · price tag', aspect: '4:5', look: 'vivid', title: 17, cap: 1 },
  { id: 'quote', n: 'Quote reel', d: '9:16 · fade · serif quote', aspect: '9:16', look: 'fade', title: 13, cap: 5 },
  { id: 'news2', n: 'Breaking news', d: '16:9 · drama · red strap', aspect: '16:9', look: 'drama', title: 4, cap: 1 }
);

function applyTemplate(id) {
  const tp = TEMPLATES.find((x) => x.id === id);
  if (!tp) return;
  state.aspect = tp.aspect;
  if ($('#aspectSel')) $('#aspectSel').value = tp.aspect;
  if ($('#aspectBadge')) $('#aspectBadge').textContent = tp.aspect;
  state.clips
    .filter((c) => c.kind === 'video' || c.kind === 'image')
    .forEach((c) => {
      c.filter = tp.look;
      c.lookIntensity = 1;
    });
  const cp = CAPTION_PRESETS[tp.cap];
  if (cp) state.clips.filter((c) => c.caption).forEach((c) => Object.assign(c.text, cp.t));
  const t = TITLE_PRESETS[tp.title];
  const tc = addTextClip(tp.n);
  if (t) {
    Object.assign(tc.text, t.t);
    tc.y = t.y;
  }
  resizeCanvas();
  pushHistory();
  renderAll();
  toast(tp.n + ' applied');
}

function templatesPanel() {
  setTimeout(() => {
    if (!$('[data-tpl]')) return;
    $$('[data-tpl]').forEach((b) => b.addEventListener('click', () => applyTemplate(b.dataset.tpl)));
  });
  return `<p class="hint">One tap sets the aspect ratio, a look on every clip, the caption style and a matching title.</p>
  <div class="tplgrid">${TEMPLATES.map(
    (tp) => `<button class="tpl" data-tpl="${tp.id}">
      <span class="tplprev">${tp.aspect}</span>
      <b>${tp.n}</b>
      <i>${tp.d}</i>
    </button>`
  ).join('')}</div>`;
}

/* ------------------------------------------------------- local project library
   Free tier keeps projects (and their media) in this browser's IndexedDB. */

const LIB = {
  db: null,
  async open() {
    if (this.db) return this.db;
    this.db = await new Promise((res, rej) => {
      const r = indexedDB.open('capedit', 2);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('projects')) d.createObjectStore('projects', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return this.db;
  },
  async store(name, mode) {
    const db = await this.open();
    return db.transaction(name, mode).objectStore(name);
  },
  _put(name, rec) {
    return this.store(name, 'readwrite').then(
      (s) =>
        new Promise((res, rej) => {
          const q = s.put(rec);
          q.onsuccess = () => res(rec.id);
          q.onerror = () => rej(q.error);
        })
    );
  },
  _all(name) {
    return this.store(name, 'readonly').then(
      (s) =>
        new Promise((res, rej) => {
          const q = s.getAll();
          q.onsuccess = () => res(q.result || []);
          q.onerror = () => rej(q.error);
        })
    );
  },
  _get(name, id) {
    return this.store(name, 'readonly').then(
      (s) =>
        new Promise((res, rej) => {
          const q = s.get(id);
          q.onsuccess = () => res(q.result || null);
          q.onerror = () => rej(q.error);
        })
    );
  },
  _del(name, id) {
    return this.store(name, 'readwrite').then(
      (s) =>
        new Promise((res) => {
          const q = s.delete(id);
          q.onsuccess = () => res(true);
          q.onerror = () => res(false);
        })
    );
  },

  putProject(rec) {
    return this._put('projects', rec);
  },
  allProjects() {
    return this._all('projects');
  },
  delProject(id) {
    return this._del('projects', id);
  },
  putFile(rec) {
    return this._put('files', rec);
  },
  getFile(id) {
    return this._get('files', id);
  },
  allFiles() {
    return this._all('files');
  },
  delFile(id) {
    return this._del('files', id);
  },

  /* older call sites still use these names for projects */
  put(rec) {
    return this.putProject(rec);
  },
  all() {
    return this.allProjects();
  },
  del(id) {
    return this.delProject(id);
  },
};

/* a small JPEG of the current frame, used as the project card thumbnail */
function makeThumb() {
  try {
    const w = 220;
    const h = Math.max(1, Math.round((w * canvas.height) / canvas.width));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    renderFrame(t);
    g.drawImage(canvas, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 400) sum += px[i] + px[i + 1] + px[i + 2];
    if (sum / (px.length / 400) / 3 < 6) return '';
    return c.toDataURL('image/jpeg', 0.72);
  } catch (e) {
    return '';
  }
}

function fmtSize(bytes) {
  if (!bytes) return '';
  const mb = bytes / 1048576;
  return mb >= 1 ? mb.toFixed(1) + ' MB' : Math.round(bytes / 1024) + ' KB';
}

function projectJSON() {
  return JSON.stringify(
    { aspect: state.aspect, bg: state.bg, clips: state.clips, tracks: state.tracks, name: state.name },
    (k, v) => (k === '_el' || k === '_nodes' || k === '_cleanEl' ? undefined : v)
  );
}

async function saveToLibrary(quiet) {
  try {
    const id = state.projectId || (state.projectId = uid());
    const entries = [];
    for (const m of Object.values(media)) {
      if (!m.blob) continue;
      await LIB.putFile({
        id: m.id,
        name: m.name,
        kind: m.kind,
        type: m.blob.type,
        duration: m.duration,
        w: m.w,
        h: m.h,
        size: m.blob.size,
        blob: m.blob,
        added: Date.now(),
      });
      entries.push({ id: m.id, name: m.name, kind: m.kind, type: m.blob.type, duration: m.duration, w: m.w, h: m.h, size: m.blob.size });
    }
    await LIB.putProject({
      id,
      name: state.name,
      updated: Date.now(),
      json: projectJSON(),
      media: entries,
      thumb: makeThumb(),
      clips: state.clips.length,
      dur: projectDuration(),
    });
    if (!quiet) toast('Saved on this device');
    return id;
  } catch (e) {
    toast('Could not save: ' + (e && e.message ? e.message : e));
    return null;
  }
}

async function loadFromLibrary(id) {
  try {
    const recs = await LIB.allProjects();
    const rec = recs.find((r) => r.id === id);
    if (!rec) return false;
    for (const m of Object.values(media)) {
      try {
        URL.revokeObjectURL(m.url);
      } catch (e) {}
    }
    Object.keys(media).forEach((k) => delete media[k]);
    for (const r of rec.media || []) {
      let blob = r.blob || null;
      if (!blob) {
        const f = await LIB.getFile(r.id);
        blob = f && f.blob ? f.blob : null;
      }
      if (!blob) continue;
      media[r.id] = {
        id: r.id,
        kind: r.kind,
        name: r.name,
        url: URL.createObjectURL(blob),
        blob,
        duration: r.duration,
        w: r.w,
        h: r.h,
      };
      afterStrip(media[r.id]);
    }
    const s = JSON.parse(rec.json);
    state.aspect = s.aspect;
    state.bg = s.bg || { mode: 'blur', color: '#000000', blur: 26, dim: 0.18 };
    state.tracks = s.tracks;
    state.clips = s.clips;
    state.name = rec.name;
    state.projectId = rec.id;
    selectedId = null;
    if ($('#aspectSel')) $('#aspectSel').value = state.aspect;
    if ($('#aspectBadge')) $('#aspectBadge').textContent = state.aspect;
    if ($('#projName')) $('#projName').value = state.name;
    resizeCanvas();
    renderAll();
    pushHistory();
    return true;
  } catch (e) {
    toast('Could not open that project');
    return false;
  }
}

async function deleteFromLibrary(id) {
  await LIB.del(id);
  renderPanel();
  toast('Project deleted');
}

function libraryListHTML(recs) {
  if (!recs.length) return '';
  return `<div class="lbl">Saved on this device</div>
  <div class="caplist">${recs
    .sort((x, y) => y.updated - x.updated)
    .map(
      (r) => `<div class="librow">
      <button class="capItem" data-open="${r.id}"><b>${new Date(r.updated).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}</b> ${escapeHtml(r.name)}</button>
      <button class="libdel" data-del="${r.id}" title="Delete">×</button>
    </div>`
    )
    .join('')}</div>`;
}

/* --------------------------------------------------------------- busy overlay */

let crawlTimer = null;

function showBusy(title, note) {
  $('#busyTitle').textContent = title;
  $('#busyNote').textContent = note || '';
  $('#busyPct').style.width = '3%';
  $('#busyWrap').classList.add('show');
}
function setBusy(pct, note) {
  if (pct != null) $('#busyPct').style.width = clamp(pct, 0, 100) + '%';
  if (note) $('#busyNote').textContent = note;
}
function startCrawl(limit) {
  stopCrawl();
  let p = 6;
  crawlTimer = setInterval(() => {
    p = Math.min(limit || 88, p + Math.max(0.4, (limit || 88 - p) * 0.02));
    $('#busyPct').style.width = p + '%';
  }, 400);
}
function stopCrawl() {
  if (crawlTimer) clearInterval(crawlTimer);
  crawlTimer = null;
}
function hideBusy() {
  stopCrawl();
  $('#busyWrap').classList.remove('show');
}

/* ============================================================================
   AUTO CAPTIONS — speech recognition that runs on the device (Whisper, ONNX)
   ========================================================================== */

const ASR = { pipe: null, loading: null, lib: null, localLib: false, localModels: false };
let CAPLANG = 'auto';

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => rej(new Error('could not load ' + src));
    document.head.appendChild(s);
  });
}

async function urlExists(u) {
  try {
    const r = await fetch(u, { method: 'HEAD' });
    return r.ok;
  } catch (e) {
    return false;
  }
}

async function ensureASRLib() {
  if (ASR.lib) return ASR.lib;
  const CDN = 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist/transformers.min.js';
  ASR.localLib = await urlExists('transformers.min.js');
  // the bundle is an ES module, so it is imported rather than script-tagged
  const mod = await import(ASR.localLib ? './transformers.min.js' : CDN);
  ASR.lib = mod.default || mod;
  const T = ASR.lib;
  if (!T || !T.pipeline) throw new Error('the AI runtime did not load');
  const env = T.env;
  ASR.localModels = await urlExists('models/Xenova/whisper-tiny/config.json');
  env.allowLocalModels = ASR.localModels;
  env.allowRemoteModels = !ASR.localModels;
  env.useBrowserCache = !!(window.isSecureContext && typeof caches !== 'undefined');
  if (ASR.localModels) env.localModelPath = 'models/';
  try {
    if (ASR.localLib) env.backends.onnx.wasm.wasmPaths = 'ort/';
    const threaded = typeof SharedArrayBuffer !== 'undefined' && self.crossOriginIsolated === true;
    env.backends.onnx.wasm.numThreads = threaded ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  } catch (e) {}
  return T;
}

async function ensureASR(onProgress) {
  if (ASR.pipe) return ASR.pipe;
  if (ASR.loading) return ASR.loading;
  ASR.loading = (async () => {
    const T = await ensureASRLib();
    const pipe = await T.pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', {
      quantized: true,
      progress_callback: (p) => onProgress && onProgress(p),
    });
    ASR.pipe = pipe;
    return pipe;
  })();
  try {
    return await ASR.loading;
  } finally {
    ASR.loading = null;
  }
}

function resampleTo(input, from, to) {
  if (!from || !to || Math.abs(from - to) < 1) return input;
  const ratio = from / to;
  const n = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(input.length - 1, i0 + 1);
    const f = pos - i0;
    out[i] = input[i0] * (1 - f) + input[i1] * f;
  }
  return out;
}

function resampleTo16k(input, from) {
  return resampleTo(input, from, 16000);
}

function rmsOf(f) {
  let s = 0;
  for (let i = 0; i < f.length; i++) s += f[i] * f[i];
  return f.length ? Math.sqrt(s / f.length) : 0;
}

async function decodeBlobAudio(blob) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const actx = new AC();
  try {
    const raw = await blob.arrayBuffer();
    const buf = await new Promise((res, rej) => {
      const p = actx.decodeAudioData(raw, res, rej);
      if (p && p.then) p.then(res).catch(rej);
    });
    return buf;
  } finally {
    try {
      actx.close();
    } catch (e) {}
  }
}

/* mono, 16 kHz, trimmed to the part of the file the clip actually uses */
function trimMix16k(buf, inPoint, dur, speed) {
  const sr = buf.sampleRate;
  const startS = Math.max(0, inPoint || 0);
  const endS = Math.min(buf.duration, startS + (dur || buf.duration) * (speed || 1));
  const i0 = Math.max(0, Math.floor(startS * sr));
  const i1 = Math.max(i0 + 1, Math.min(buf.length, Math.floor(endS * sr)));
  const n = i1 - i0;
  const mono = new Float32Array(n);
  const chs = buf.numberOfChannels;
  for (let c = 0; c < chs; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += d[i0 + i] / chs;
  }
  return resampleTo16k(mono, sr);
}

/* Fallback for files the platform decoder refuses (some HEVC/AAC mp4s in
   WebView): play the clip through the audio graph and record what comes out. */
async function captureClipAudio(clip, onProgress, maxSeconds) {
  ensureAudioCtx();
  if (!ac) throw new Error('no audio engine');
  if (ac.state === 'suspended') await ac.resume();
  const nodes = ensureAudio(clip);
  if (!nodes || !nodes.src) throw new Error('cannot tap this clip');
  const dest = ac.createMediaStreamDestination();
  nodes.src.connect(dest);
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
  const rec = new MediaRecorder(dest.stream, { mimeType: mime });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const el = nodes.el || elFor(clip);
  const prevRate = el.playbackRate;
  try {
    el.playbackRate = 1;
    el.muted = false;
    el.currentTime = clip.inPoint;
    rec.start(200);
    await el.play().catch(() => {});
    const need = Math.min(clip.dur * clip.speed, maxSeconds || 1e9);
    await new Promise((res) => {
      const iv = setInterval(() => {
        const done = el.currentTime - clip.inPoint;
        if (onProgress) onProgress(clamp(done / need, 0, 1));
        if (done >= need - 0.08 || el.ended || el.paused) {
          clearInterval(iv);
          res();
        }
      }, 120);
      setTimeout(() => {
        clearInterval(iv);
        res();
      }, (need + 3) * 1000);
    });
    el.pause();
  } finally {
    try {
      el.playbackRate = prevRate || 1;
    } catch (e) {}
    if (rec.state !== 'inactive') rec.stop();
    await new Promise((r) => (rec.onstop = r));
    try {
      nodes.src.disconnect(dest);
    } catch (e) {}
  }
  if (!chunks.length) throw new Error('nothing was captured');
  return decodeBlobAudio(new Blob(chunks, { type: 'audio/webm' }));
}

/* Every AI feature needs the clip's sound as 16 kHz mono floats. This tries the
   fast decoder first and falls back to a real-time capture, then refuses to
   hand silence to a speech model (silence is what makes Whisper invent text). */
async function audioFromClip(clip, onNote) {
  const m = media[clip.mediaId];
  if (!m || !m.blob) throw new Error('that clip has no media');
  let audio = null;
  try {
    const buf = await decodeBlobAudio(m.blob);
    audio = trimMix16k(buf, clip.inPoint, clip.dur, clip.speed);
  } catch (e) {
    audio = null;
  }
  if (!audio || rmsOf(audio) < 2e-4) {
    // The platform decoder gave us silence. Before spending a real-time pass on
    // the whole clip, listen to the first 15 s to see whether there is sound at all.
    if (onNote) onNote('re-reading the audio track…');
    try {
      const probeBuf = await captureClipAudio(clip, null, 15);
      const probe = trimMix16k(probeBuf, 0, Math.min(clip.dur * clip.speed, 15), 1);
      if (rmsOf(probe) < 2e-4) throw new Error('NO_AUDIO');
      if (clip.dur * clip.speed <= 15.5) {
        audio = probe;
      } else {
        const cap = await captureClipAudio(clip, (p) => onNote && onNote('reading audio ' + Math.round(p * 100) + '%'));
        audio = trimMix16k(cap, 0, clip.dur * clip.speed, 1);
      }
    } catch (e) {
      if (e && e.message === 'NO_AUDIO') throw e;
    }
  }
  if (!audio || !audio.length) throw new Error('NO_AUDIO');
  if (rmsOf(audio) < 2e-4) throw new Error('NO_AUDIO');
  return { audio, sampleRate: 16000, offset: clip.inPoint };
}

function encodeWav(samples, sampleRate) {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

/* ------------------------------------------------------- spectral denoiser
   Real noise removal, not a tone control: STFT -> per-bin noise floor
   estimate (20th percentile over time) -> spectral subtraction with a
   residual floor and gain smoothing -> inverse STFT overlap-add. */

function makeFFT(n) {
  const levels = Math.round(Math.log(n) / Math.LN2);
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let x = i,
      r = 0;
    for (let j = 0; j < levels; j++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    rev[i] = r;
  }
  const cos = new Float32Array(n / 2),
    sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = Math.sin((2 * Math.PI * i) / n);
  }
  return function (re, im, inverse) {
    for (let i = 0; i < n; i++) {
      const j = rev[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1,
        step = n / size;
      for (let i = 0; i < n; i += size) {
        for (let j = i, k = 0; j < i + half; j++, k += step) {
          const c = cos[k],
            s = inverse ? sin[k] : -sin[k];
          const tre = re[j + half] * c - im[j + half] * s;
          const tim = re[j + half] * s + im[j + half] * c;
          re[j + half] = re[j] - tre;
          im[j + half] = im[j] - tim;
          re[j] += tre;
          im[j] += tim;
        }
      }
    }
    if (inverse) for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  };
}

/* The pass spectral subtraction cannot do: it leaves a residual hiss because it
   only subtracts a fraction of each bin. This cleans up what is left.
   1. a high-pass at 90 Hz — kills mains hum, rumble and the low tail of echo
   2. a gated downward expander — pulls the noise between words down without
      chopping the words themselves (hysteresis + slow release, so no pumping) */
function postDenoise(x, sampleRate, opts) {
  const sr = sampleRate || 48000;
  const o = opts || {};
  const hpHz = o.highpass == null ? 90 : o.highpass;
  const maxCut = o.maxCut == null ? 0.14 : o.maxCut;   // ~-17 dB in the pauses
  const out = new Float32Array(x.length);

  // --- biquad high-pass (RBJ), Q = 0.707
  const w0 = (2 * Math.PI * hpHz) / sr;
  const cos0 = Math.cos(w0),
    alpha = Math.sin(w0) / (2 * Math.SQRT1_2);
  const b0 = (1 + cos0) / 2,
    b1 = -(1 + cos0),
    b2 = (1 + cos0) / 2;
  const a0 = 1 + alpha,
    a1 = -2 * cos0,
    a2 = 1 - alpha;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xn = x[i];
    const yn = (b0 * xn + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = xn; y2 = y1; y1 = yn;
    out[i] = yn;
  }

  // --- envelope and gate
  const win = Math.max(1, Math.round(sr * 0.02));
  const frames = Math.max(1, Math.floor(out.length / win));
  const rms = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = f * win; i < (f + 1) * win && i < out.length; i++) s += out[i] * out[i];
    rms[f] = Math.sqrt(s / win);
  }
  const sorted = Array.prototype.slice.call(rms).sort((p, q) => p - q);
  const floor = sorted[Math.floor(frames * 0.1)] || 0.0005;
  const open = Math.max(floor * 3.2, 0.0035);
  const close = open * 0.62;

  const atk = Math.exp(-1 / (sr * 0.005));
  const rel = Math.exp(-1 / (sr * 0.12));
  let g = 1;
  let gateOpen = false;
  for (let f = 0; f < frames; f++) {
    const level = rms[f];
    if (!gateOpen && level > open) gateOpen = true;
    else if (gateOpen && level < close) gateOpen = false;
    const target = gateOpen ? 1 : maxCut;
    for (let i = f * win; i < (f + 1) * win && i < out.length; i++) {
      const k = target > g ? atk : rel;
      g = k * g + (1 - k) * target;
      out[i] *= g;
    }
  }
  return out;
}

function spectralDenoise(x, strength) {
  const N = 1024,
    H = 256,
    half = N / 2 + 1;
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const fft = makeFFT(N);
  const frames = Math.max(1, Math.floor((x.length - N) / H) + 1);
  const mags = new Float32Array(frames * half);
  const phases = new Float32Array(frames * half);
  const re = new Float32Array(N),
    im = new Float32Array(N);
  for (let f = 0; f < frames; f++) {
    const off = f * H;
    for (let i = 0; i < N; i++) {
      const s = off + i < x.length ? x[off + i] : 0;
      re[i] = s * win[i];
      im[i] = 0;
    }
    fft(re, im, false);
    for (let k = 0; k < half; k++) {
      mags[f * half + k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      phases[f * half + k] = Math.atan2(im[k], re[k]);
    }
  }
  // per-bin noise floor: 20th percentile across time
  const noise = new Float32Array(half);
  const col = new Float32Array(frames);
  for (let k = 0; k < half; k++) {
    for (let f = 0; f < frames; f++) col[f] = mags[f * half + k];
    const sorted = Array.prototype.slice.call(col).sort((p, q) => p - q);
    noise[k] = sorted[Math.floor(frames * 0.2)] || 0;
  }
  // gains with over-subtraction, a residual floor, and smoothing
  const floor = 0.06;
  const over = 1.4;
  const prevG = new Float32Array(half).fill(1);
  const g = new Float32Array(half);
  const out = new Float32Array(x.length);
  const norm = new Float32Array(x.length);
  for (let f = 0; f < frames; f++) {
    for (let k = 0; k < half; k++) {
      const m = mags[f * half + k];
      const n = noise[k] * over;
      let gain = m > 1e-9 ? 1 - (strength * n) / m : floor;
      if (gain < floor) gain = floor;
      if (gain > 1) gain = 1;
      g[k] = gain;
    }
    // smooth across frequency, then blend with the previous frame in time
    for (let k = 0; k < half; k++) {
      const a = g[Math.max(0, k - 1)],
        b = g[k],
        c = g[Math.min(half - 1, k + 1)];
      const sm = (a + 2 * b + c) / 4;
      g[k] = 0.65 * prevG[k] + 0.35 * sm;
      prevG[k] = g[k];
    }
    const off = f * H;
    for (let k = 0; k < half; k++) {
      const mag = mags[f * half + k] * g[k];
      const ph = phases[f * half + k];
      re[k] = mag * Math.cos(ph);
      im[k] = mag * Math.sin(ph);
      if (k > 0 && k < N - k) {
        re[N - k] = re[k];
        im[N - k] = -im[k];
      }
    }
    fft(re, im, true);
    for (let i = 0; i < N; i++) {
      const idx = off + i;
      if (idx >= x.length) break;
      out[idx] += re[i] * win[i];
      norm[idx] += win[i] * win[i];
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = norm[i] > 1e-6 ? out[i] / norm[i] : 0;
  return out;
}

function installCleanAudio(clip, clean, sr) {
  const rate = sr || 16000;
  const wav = encodeWav(clean, rate);
  const id = uid();
  media[id] = {
    id,
    kind: 'audio',
    name: (clip.name || 'clip') + ' (clean)',
    url: URL.createObjectURL(wav),
    blob: wav,
    duration: clean.length / rate,
    w: 0,
    h: 0,
  };
  if (clip.cleanMediaId) removeCleanAudio(clip);
  clip.cleanMediaId = id;
  delete clip._nodes;
  if (ac) ensureAudio(clip);
  return id;
}

async function denoiseClip(clip, strength, onNote) {
  const { audio } = await audioFromClip(clip, onNote);
  if (onNote) onNote('estimating the noise floor\u2026');
  await new Promise((r) => setTimeout(r, 30));
  const reduced = spectralDenoise(audio, strength);
  const clean = postDenoise(reduced, 16000, { maxCut: 0.12 });
  const before = rmsOf(audio);
  const after = rmsOf(clean);
  installCleanAudio(clip, clean);
  return { before, after };
}

/* ---------------------------------------------------- on-device voice AI
   RNNoise (the model Jitsi Meet uses) compiled to WebAssembly: 112 KB, runs
   frame by frame on the CPU, no server and no network. 48 kHz mono, 480-sample
   frames, which is what the model expects. */

let RNNOISE = null;

async function ensureRNNoise() {
  if (RNNOISE) return RNNOISE;
  let mod;
  try {
    mod = await import('./rnnoise-sync.js');
  } catch (e) {
    throw new Error('Voice AI needs the full site — it loads a separate module');
  }
  const factory = mod.default || mod;
  RNNOISE = await factory();
  return RNNOISE;
}

async function audio48kFromClip(clip, onNote) {
  const m = media[clip.mediaId];
  if (!m || !m.blob) throw new Error('that clip has no media');
  const AC = window.AudioContext || window.webkitAudioContext;
  let actx;
  try {
    actx = new AC({ sampleRate: 48000 });
  } catch (e) {
    actx = new AC();
  }
  let buf;
  try {
    const raw = await m.blob.arrayBuffer();
    buf = await new Promise((res, rej) => {
      const p = actx.decodeAudioData(raw.slice(0), res, rej);
      if (p && p.then) p.then(res).catch(rej);
    });
  } finally {
    try {
      actx.close();
    } catch (e) {}
  }
  const sr = buf.sampleRate;
  const startS = Math.max(0, clip.inPoint);
  const endS = Math.min(buf.duration, startS + clip.dur * clip.speed);
  const i0 = Math.max(0, Math.floor(startS * sr));
  const i1 = Math.max(i0 + 1, Math.min(buf.length, Math.floor(endS * sr)));
  const n = i1 - i0;
  const mono = new Float32Array(n);
  const chs = buf.numberOfChannels;
  for (let c = 0; c < chs; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) mono[i] += d[i0 + i] / chs;
  }
  if (rmsOf(mono) < 2e-4) throw new Error('NO_AUDIO');
  return resampleTo(mono, sr, 48000);
}

async function rnnoiseDenoise(clip, onNote) {
  if (onNote) onNote('reading the audio track…');
  const audio = await audio48kFromClip(clip, onNote);
  if (onNote) onNote('loading the voice model…');
  const M = await ensureRNNoise();
  const FRAME = 480;
  const st = M._rnnoise_create(0);
  if (!st) throw new Error('could not start the model');
  const inPtr = M._malloc(FRAME * 4);
  const outPtr = M._malloc(FRAME * 4);
  const out = new Float32Array(audio.length);
  try {
    for (let i = 0; i < audio.length; i += FRAME) {
      const n = Math.min(FRAME, audio.length - i);
      // RNNoise works on int16-range samples, not ±1.0 floats
      const inF = M.HEAPF32.subarray(inPtr >> 2, (inPtr >> 2) + FRAME);
      inF.fill(0);
      for (let k = 0; k < n; k++) inF[k] = audio[i + k] * 32768;
      M._rnnoise_process_frame(st, outPtr, inPtr);
      const res = M.HEAPF32.subarray(outPtr >> 2, (outPtr >> 2) + n);
      for (let k = 0; k < n; k++) out[i + k] = Math.max(-1, Math.min(1, res[k] / 32768));
      if (onNote && (i / FRAME) % 200 === 0) onNote('cleaning ' + Math.round((i / audio.length) * 100) + '%');
    }
  } finally {
    M._rnnoise_destroy(st);
    M._free(inPtr);
    M._free(outPtr);
  }
  // RNNoise is a speech model: it leaves hiss in the gaps, so finish with the
  // high-pass and gate
  return postDenoise(out, 48000, { maxCut: 0.10 });
}

/* ------------------------------------------------------- studio noise removal
   Sends the clip audio to the denoise service (Demucs / DeepFilterNet /
   spectral), polls the job, and installs whatever comes back. */

const DENOISE = { checked: false, ok: false, backends: null };

async function denoiseService() {
  if (DENOISE.checked) return DENOISE;
  DENOISE.checked = true;
  try {
    const r = await fetch('api/denoise', { headers: { accept: 'application/json' } });
    const j = await r.json().catch(() => ({}));
    DENOISE.ok = r.ok && j && j.ok === true;
    DENOISE.backends = (j && j.backends) || null;
  } catch (e) {
    DENOISE.ok = false;
  }
  return DENOISE;
}

function bestBackendLabel(b) {
  if (!b) return 'AI model';
  if (b.demucs) return 'Demucs';
  if (b.dfn) return 'DeepFilterNet';
  return 'spectral';
}

async function denoiseStudio(clip, strength, onProgress) {
  const { audio } = await audioFromClip(clip, null);
  const wav = encodeWav(audio, 16000);
  const fd = new FormData();
  fd.append('file', new File([wav], 'clip.wav', { type: 'audio/wav' }));
  fd.append('backend', 'auto');
  fd.append('strength', String(strength));
  const r = await fetch('api/denoise', { method: 'POST', body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.job_id) throw new Error(j.error || j.detail || 'could not start the job');
  const id = j.job_id;
  let finished = false;
  for (let i = 0; i < 300; i++) {
    await wait(1200);
    let s = {};
    try {
      s = await (await fetch('api/denoise/' + id)).json();
    } catch (e) {}
    if (s.status === 'failed' || (s.error && s.status !== 'done')) throw new Error(s.error || 'the job failed');
    if (onProgress) onProgress(s.progress || 0, s.elapsed);
    if (s.status === 'done') {
      finished = true;
      break;
    }
  }
  if (!finished) throw new Error('timed out waiting for the service');
  const res = await fetch('api/denoise/' + id + '/result');
  if (!res.ok) throw new Error('could not fetch the cleaned file');
  const blob = await res.blob();
  const buf = await decodeBlobAudio(blob);
  // the service leaves a residual floor too, so finish it on the device
  const ch = buf.getChannelData(0);
  const polished = postDenoise(Float32Array.from(ch), buf.sampleRate, { maxCut: 0.12 });
  const outBuf = new AudioBuffer({ length: polished.length, sampleRate: buf.sampleRate, numberOfChannels: 1 });
  outBuf.copyToChannel(polished, 0);
  return trimMix16k(outBuf, 0, outBuf.duration, 1);
}

function removeCleanAudio(clip) {
  if (clip.cleanMediaId && media[clip.cleanMediaId]) {
    try {
      URL.revokeObjectURL(media[clip.cleanMediaId].url);
    } catch (e) {}
    delete media[clip.cleanMediaId];
  }
  delete clip.cleanMediaId;
  if (clip._cleanEl) {
    try {
      clip._cleanEl.remove();
    } catch (e) {}
    delete clip._cleanEl;
  }
  delete clip._nodes;
  if (clip._el) clip._el.muted = !ac;
  if (ac) ensureAudio(clip);
}

/* ------------------------------------------------------------- AI settings */

const AI = {
  mode: 'device',
  provider: 'groq',
  baseUrl: '',
  keys: {},
  load() {
    try {
      this.mode = localStorage.getItem('capedit.ai.mode') || 'device';
      this.provider = localStorage.getItem('capedit.ai.provider') || 'groq';
      this.baseUrl = localStorage.getItem('capedit.ai.baseUrl') || '';
      this.keys = JSON.parse(localStorage.getItem('capedit.ai.keys') || '{}');
    } catch (e) {}
  },
  save() {
    try {
      localStorage.setItem('capedit.ai.mode', this.mode);
      localStorage.setItem('capedit.ai.provider', this.provider);
      localStorage.setItem('capedit.ai.baseUrl', this.baseUrl);
      localStorage.setItem('capedit.ai.keys', JSON.stringify(this.keys));
    } catch (e) {}
  },
  key() {
    return (this.keys[this.provider] || '').trim();
  },
};

const STT_PROVIDERS = {
  groq: {
    label: 'Groq · whisper-large-v3-turbo',
    kind: 'openai',
    url: 'https://api.groq.com/openai/v1/audio/transcriptions',
    model: 'whisper-large-v3-turbo',
    signup: 'console.groq.com (free tier)',
  },
  openai: {
    label: 'OpenAI · whisper-1',
    kind: 'openai',
    url: 'https://api.openai.com/v1/audio/transcriptions',
    model: 'whisper-1',
    signup: 'platform.openai.com',
  },
  deepgram: {
    label: 'Deepgram · nova-2',
    kind: 'deepgram',
    url: 'https://api.deepgram.com/v1/listen',
    model: 'nova-2',
    signup: 'console.deepgram.com (free credit)',
  },
  custom: {
    label: 'Custom (OpenAI-compatible)',
    kind: 'openai',
    url: '',
    model: 'whisper-1',
    signup: 'your own faster-whisper / vLLM server',
  },
};

/* ------------------------------------------------------- transcription paths */

async function transcribeOffline(clip, lang, onNote) {
  const pipe = await ensureASR();
  const { audio, offset } = await audioFromClip(clip, onNote);
  if (onNote) onNote('listening… ' + Math.round(audio.length / 16000) + 's of audio');
  const opts = {
    return_timestamps: 'word',
    chunk_length_s: 30,
    stride_length_s: 5,
    task: 'transcribe',
    condition_on_previous_text: false,
  };
  if (lang && lang !== 'auto') opts.language = lang;
  const res = await pipe(audio, opts);
  const words = [];
  for (const ch of res.chunks || []) {
    const ts = ch.timestamp || [0, 0];
    const txt = String(ch.text || '').trim();
    if (!txt) continue;
    const s = (ts[0] == null ? 0 : ts[0]) + offset;
    const e = (ts[1] == null ? s + 0.35 : ts[1]) + offset;
    words.push({ w: txt, s, e: Math.max(e, s + 0.08) });
  }
  return words;
}

async function transcribeCloud(clip, lang, onNote) {
  const p = STT_PROVIDERS[AI.provider];
  if (!p) throw new Error('pick a provider');
  const key = AI.key();
  if (!key) throw new Error('add your ' + p.label.split('·')[0].trim() + ' API key first');
  const url = AI.provider === 'custom' ? AI.baseUrl.trim() : p.url;
  if (!url) throw new Error('set the endpoint URL for the custom provider');
  const { audio, offset } = await audioFromClip(clip, onNote);
  const wav = encodeWav(audio, 16000);
  if (wav.size > 24 * 1024 * 1024) throw new Error('that clip is too long for one upload — split it under ~12 minutes');
  if (onNote) onNote('uploading ' + (wav.size / 1048576).toFixed(1) + ' MB…');

  let words = [];
  if (p.kind === 'deepgram') {
    const q = new URLSearchParams({ model: p.model, smart_format: 'true', punctuate: 'true' });
    if (lang && lang !== 'auto') q.set('language', lang);
    const r = await fetch(url + '?' + q.toString(), {
      method: 'POST',
      headers: { Authorization: 'Token ' + key, 'Content-Type': 'audio/wav' },
      body: wav,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(cloudErr(r.status, j));
    const alt = (((j.results || {}).channels || [{}])[0].alternatives || [{}])[0];
    for (const w of alt.words || []) {
      const txt = (w.punctuated_word || w.word || '').trim();
      if (txt) words.push({ w: txt, s: w.start + offset, e: w.end + offset });
    }
  } else {
    const fd = new FormData();
    fd.append('file', new File([wav], 'audio.wav', { type: 'audio/wav' }));
    fd.append('model', p.model);
    fd.append('response_format', 'verbose_json');
    fd.append('timestamp_granularities[]', 'word');
    if (lang && lang !== 'auto') fd.append('language', lang);
    const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(cloudErr(r.status, j));
    if (Array.isArray(j.words) && j.words.length) {
      for (const w of j.words) {
        const txt = String(w.word || '').trim();
        if (txt) words.push({ w: txt, s: w.start + offset, e: w.end + offset });
      }
    } else if (Array.isArray(j.segments)) {
      for (const sg of j.segments) {
        const parts = String(sg.text || '').trim().split(/\s+/).filter(Boolean);
        if (!parts.length) continue;
        const step = (sg.end - sg.start) / parts.length;
        parts.forEach((txt, k) =>
          words.push({ w: txt, s: offset + sg.start + k * step, e: offset + sg.start + (k + 1) * step })
        );
      }
    } else if (typeof j.text === 'string' && j.text.trim()) {
      const parts = j.text.trim().split(/\s+/);
      const step = (clip.dur * clip.speed) / parts.length;
      parts.forEach((txt, k) =>
        words.push({ w: txt, s: offset + k * step, e: offset + (k + 1) * step })
      );
    }
  }
  if (!words.length) throw new Error('the service returned no words');
  return words;
}

function cloudErr(status, j) {
  const msg = (j && (j.error && (j.error.message || j.error)) ) || (j && j.message) || '';
  if (status === 401 || status === 403) return 'key rejected (' + status + ') — check the API key';
  if (status === 429) return 'rate limited — wait a moment or check your plan';
  if (status === 413) return 'audio too long for one request';
  return 'service error ' + status + (msg ? ': ' + msg : '');
}

/* ------------------------------------------------------------ caption build */

function buildCaptionSegments(words, clip) {
  const segs = [];
  let cur = null;
  const MAXW = 6;
  const MAXD = 3.4;
  const clipEnd = clip.start + clip.dur;
  for (const w of words) {
    const ts = clamp(clip.start + (w.s - clip.inPoint) / clip.speed, clip.start, clipEnd);
    const te = clamp(clip.start + (w.e - clip.inPoint) / clip.speed, ts + 0.08, clipEnd);
    const item = { w: w.w, s: ts, e: te };
    const prev = cur && cur.words[cur.words.length - 1];
    const gap = prev ? ts - prev.e : 0;
    if (!cur || cur.words.length >= MAXW || ts - cur.start > MAXD || gap > 0.7) {
      cur = { start: ts, end: te, words: [] };
      segs.push(cur);
    }
    cur.words.push(item);
    cur.end = te;
    if (/[.!?।]$/.test(w.w) && cur.words.length >= 3) cur = null;
  }
  return segs;
}

function applyCaptionSegments(segs, style) {
  state.clips = state.clips.filter((c) => !c.caption);
  const st = style || {};
  for (const sg of segs) {
    state.clips.push({
      id: uid(),
      trackId: 'T1',
      kind: 'text',
      caption: true,
      mediaId: null,
      name: 'Caption',
      start: sg.start,
      dur: Math.max(0.45, sg.end - sg.start + 0.12),
      inPoint: 0,
      speed: 1,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      filter: 'none',
      adj: { b: 1, c: 1, s: 1, h: 0 },
      x: 0,
      y: 0.3,
      scale: 1,
      rotate: 0,
      opacity: 1,
      flipH: false,
      noise: false,
      words: (sg.words || []).map((w) => ({
        w: w.w,
        s: (w.s == null ? 0 : w.s) - sg.start,
        e: (w.e == null ? (w.s || 0) + 0.4 : w.e) - sg.start,
      })),
      text: {
        str: sg.words.map((w) => w.w).join(' '),
        size: st.size || 54,
        color: '#ffffff',
        font: 'sans',
        bg: st.bg || 'rgba(0,0,0,0.45)',
        stroke: true,
        anim: 'none',
        align: 'center',
        hlBg: st.hlBg || '#2ee6a8',
        hlColor: '#04120d',
      },
    });
  }
}

const BYOK = /(^|[?&])byok=1/.test(location.search);
const SVC = { checked: false, ok: false };

async function serviceAvailable() {
  if (SVC.checked) return SVC.ok;
  SVC.checked = true;
  try {
    const r = await fetch('api/transcribe', { method: 'GET', headers: { accept: 'application/json' } });
    const j = await r.json().catch(() => ({}));
    SVC.ok = r.ok && j && j.ok === true;
  } catch (e) {
    SVC.ok = false;
  }
  return SVC.ok;
}

async function transcribeViaService(clip, lang, onNote) {
  const { audio, offset } = await audioFromClip(clip, onNote);
  const wav = encodeWav(audio, 16000);
  if (wav.size > 24 * 1024 * 1024) throw new Error('that clip is too long for one request — split it first');
  if (onNote) onNote('transcribing…');
  const fd = new FormData();
  fd.append('audio', new File([wav], 'audio.wav', { type: 'audio/wav' }));
  if (lang && lang !== 'auto') fd.append('language', lang);
  const r = await fetch('api/transcribe', { method: 'POST', body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'transcription service error ' + r.status);
  const words = (j.words || []).map((w) => ({ w: w.w, s: w.s + offset, e: w.e + offset }));
  if (!words.length) throw new Error('no speech found');
  return words;
}

async function autoCaption(lang) {
  const targets = state.clips.filter((c) => (c.kind === 'video' || c.kind === 'audio') && c.mediaId);
  if (!targets.length) return toast('Add a video or audio clip first');
  const sel = getClip(selectedId);
  const clip = sel && (sel.kind === 'video' || sel.kind === 'audio') ? sel : targets[0];
  pause();
  showBusy('Auto caption', 'reading the audio in this clip');
  try {
    let words = null;
    if (await serviceAvailable()) {
      words = await transcribeViaService(clip, lang, (n) => setBusy(null, n));
    } else if (BYOK && AI.key()) {
      words = await transcribeCloud(clip, lang, (n) => setBusy(null, n));
    } else {
      await ensureASR((p) => {
        if (p && p.status === 'progress' && p.progress != null) setBusy(p.progress, 'preparing the speech engine');
        else if (p && p.status) setBusy(null, 'preparing the speech engine');
      });
      words = await transcribeOffline(clip, lang, (n) => setBusy(null, n));
    }
    if (!words || !words.length) {
      hideBusy();
      return toast('No speech detected in that clip');
    }
    const segs = buildCaptionSegments(words, clip);
    applyCaptionSegments(segs);
    pushHistory();
    renderAll();
    hideBusy();
    setTab('captions');
    toast(segs.length + ' caption lines ready to edit');
  } catch (e) {
    hideBusy();
    const msg = e && e.message ? e.message : String(e);
    if (msg === 'NO_AUDIO') toast('That clip has no usable audio track');
    else {
      console.error(e);
      toast('Caption failed: ' + msg);
    }
  }
}

/* ----------------------------------------------------------------- export */

const EXPORT = { short: 1080, fmt: 'auto', mbps: 9, watermark: true };

function pickMime(pref) {
  if (pref === 'webm') {
    for (const c of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(c)) return c;
    }
  }
  const cands = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  for (const c of cands) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

function blobToBase64(b) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1] || '');
    fr.onerror = rej;
    fr.readAsDataURL(b);
  });
}

/* On Android (CapEdit APK) exports go straight into Movies/CapEdit via a native
   bridge; in a plain browser we fall back to a normal file download. */
async function download(blob, name) {
  const bridge = window.CapEditAndroid;
  if (bridge && bridge.startFile) {
    try {
      if (!bridge.startFile(name, blob.type || 'application/octet-stream')) {
        toast('Could not create the output file');
        return;
      }
      const CH = 256 * 1024;
      for (let off = 0; off < blob.size; off += CH) {
        const b64 = await blobToBase64(blob.slice(off, off + CH));
        if (!bridge.saveChunk(b64)) throw new Error('write failed');
      }
      const path = bridge.finishFile();
      toast(path ? 'Saved to ' + path : 'Saved to gallery');
      return;
    } catch (e) {
      toast('Save failed: ' + e.message);
      return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 10000);
}

/* A one-second confirmation, used after the export options are accepted. */
function confirmFlash(text, kind) {
  const el = $('#confirmFlash');
  if (!el) return;
  el.textContent = text;
  el.className = 'confirmflash show ' + (kind || 'ok');
  clearTimeout(confirmFlash._t);
  confirmFlash._t = setTimeout(() => el.classList.remove('show'), 1500);
}

/* After an export: keep the file, or hand it to the system share sheet, which
   is how it reaches Drive, Instagram, YouTube, WhatsApp — whatever the device
   offers. Nothing is uploaded by us. */
function showExportResult(blob, filename, ext) {
  const w = $('#shareWrap');
  if (!w) {
    download(blob, filename);
    return;
  }
  const mb = (blob.size / 1048576).toFixed(1);
  $('#shareBody').innerHTML =
    `<p class="refbig"><b>${filename}</b></p>
     <p class="hint">${mb} MB · ${ext.toUpperCase()}${EXPORT.watermark ? ' · with the VE watermark' : ' · no watermark'}</p>
     <p class="hint">Share sends the file to Drive, Instagram, YouTube, WhatsApp or wherever your phone offers. Nothing is uploaded by us.</p>`;
  w.classList.add('show');

  const sh = $('#shareGo');
  sh.onclick = async () => {
    const file = new File([blob], filename, { type: blob.type || 'video/' + ext });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: state.name || 'Vitar Edit' });
        w.classList.remove('show');
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        toast('Sharing is not available here — use Download');
      }
    } else if (navigator.share) {
      try {
        await navigator.share({ title: state.name || 'Vitar Edit', text: 'Made with Vitar Edit' });
      } catch (e) {}
    } else {
      toast('This browser cannot share files — use Download');
    }
  };
  $('#shareSave').onclick = () => {
    download(blob, filename);
    toast('Saved to your downloads');
  };
  $('#shareClose').onclick = () => w.classList.remove('show');
}

async function exportVideo() {
  if (!state.clips.length) return toast('Timeline is empty');
  if (!window.MediaRecorder) return toast('This browser cannot record video. Use Chrome.');
  pause();
  ensureAudioCtx();
  if (ac && ac.state === 'suspended') await ac.resume();
  exportMode = true;
  resizeCanvas();
  for (const c of state.clips) {
    if (c.kind === 'video' || c.kind === 'audio') {
      elFor(c);
      ensureAudio(c);
    } else if (c.kind === 'image') elFor(c);
  }
  await wait(400);
  seek(0);

  const vs = canvas.captureStream(30);
  const at = streamDest ? streamDest.stream.getAudioTracks()[0] : null;
  const stream = new MediaStream(at ? [vs.getVideoTracks()[0], at] : [vs.getVideoTracks()[0]]);
  const mime = pickMime(EXPORT.fmt);
  let rec;
  try {
    rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: Math.round(EXPORT.mbps * 1e6), audioBitsPerSecond: 128000 });
  } catch (e) {
    exportMode = false;
    resizeCanvas();
    return toast('Recorder unavailable on this browser');
  }
  const chunks = [];
  rec.ondataavailable = (e) => e.data && e.data.size && chunks.push(e.data);

  const done = new Promise((resolve) => {
    rec.onstop = () => {
      const type = mime.includes('mp4') ? 'video/mp4' : 'video/webm';
      const blob = new Blob(chunks, { type });
      const ext = type === 'video/mp4' ? 'mp4' : 'webm';
      exportMode = false;
      resizeCanvas();
      resolve({ blob, ext });
    };
  });

  $('#exportWrap').classList.add('show');
  $('#exportPct').style.width = '0%';
  $('#exportNote').textContent = 'Recording in real time — keep this screen open';

  rec.start(250);
  play();
  const total = projectDuration();
  const tick = setInterval(() => {
    $('#exportPct').style.width = Math.min(100, (t / total) * 100) + '%';
  }, 200);
  onEndCallback = () => {
    setTimeout(() => rec.state !== 'inactive' && rec.stop(), 300);
  };
  if (playing) {
    // safety: if playback never ends (e.g. tab throttled), stop after duration*1.6
    setTimeout(() => {
      if (rec.state !== 'inactive') rec.stop();
    }, (total + 3) * 1000);
  }
  const { blob, ext } = await done;
  clearInterval(tick);
  $('#exportPct').style.width = '100%';
  $('#exportNote').textContent = `Done — ${(blob.size / 1048576).toFixed(1)} MB .${ext}`;
  const name = (state.name || 'capedit').replace(/[^\w\-]+/g, '-').toLowerCase();
  setTimeout(() => $('#exportWrap').classList.remove('show'), 600);
  renderAll();
  showExportResult(blob, `${name}.${ext}`, ext);
}

/* ---------------------------------------------------------- project files */

function saveProject() {
  const data = { app: 'CapEdit', version: 1, state: { aspect: state.aspect, clips: state.clips, tracks: state.tracks, name: state.name } };
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), (state.name || 'project') + '.capedit.json');
}

async function loadProject(file) {
  const text = await file.text();
  const data = JSON.parse(text);
  if (!data.state) throw new Error('bad file');
  state.aspect = data.state.aspect || '9:16';
  state.name = data.state.name || 'Project';
  state.tracks = data.state.tracks;
  state.clips = data.state.clips.map((c) => {
    delete c._el;
    delete c._nodes;
    return c;
  });
  $('#aspectSel').value = state.aspect;
  resizeCanvas();
  renderAll();
  toast('Project loaded — re-import the media files to relink');
}

/* -------------------------------------------------------------- app wiring */

function wire() {
  const np = $('#btnNewProject');
  if (np) np.addEventListener('click', () => newProject());
  const homeBtn = $('#btnHome');
  if (homeBtn)
    homeBtn.addEventListener('click', async () => {
      if (state.clips.length) await saveToLibrary(true);
      showHome();
    });
  const db = $('#btnDrive');
  if (db) {
    if (!DRIVE.configured()) db.hidden = true;
    db.addEventListener('click', () => toggleDrive());
  }
  const pn = $('#projName');
  if (pn)
    pn.addEventListener('change', () => {
      state.name = pn.value.trim() || 'Untitled project';
      pushHistory();
    });
  wireLayout();
  $('#fileInput').addEventListener('change', (e) => {
    importFiles(e.target.files);
    e.target.value = '';
  });
  $('#btnPlay').addEventListener('click', togglePlay);
  $('#btnSplit').addEventListener('click', splitAtPlayhead);
  const bf = $('#btnFreeze');
  if (bf) bf.addEventListener('click', freezeFrame);
  const bd = $('#btnDetach');
  if (bd) bd.addEventListener('click', detachAudio);
  const br = $('#btnRipple');
  if (br) br.addEventListener('click', rippleDelete);
  $('#btnDel').addEventListener('click', deleteSelected);
  $('#btnDup').addEventListener('click', duplicateSelected);
  $('#btnUndo').addEventListener('click', undo);
  $('#btnRedo').addEventListener('click', redo);
  $('#btnExport').addEventListener('click', () => {
    if (!state.clips.length) return toast('Timeline is empty');
    $('#optsWrap').classList.add('show');
  });
  const og = $('#optGo');
  if (og)
    og.addEventListener('click', () => {
      EXPORT.short = +($('#optRes') ? $('#optRes').value : 1080);
      EXPORT.fmt = $('#optFmt') ? $('#optFmt').value : 'auto';
      EXPORT.mbps = +($('#optQ') ? $('#optQ').value : 9);
      EXPORT.watermark = $('#optWM') ? $('#optWM').checked : true;
      $('#optsWrap').classList.remove('show');
      // a short confirmation of the choice, then straight into the export
      confirmFlash(
        EXPORT.watermark ? 'VE watermark will be added' : 'Exporting without a watermark',
        EXPORT.watermark ? 'ok' : 'off'
      );
      setTimeout(() => exportVideo(), 900);
    });
  const oc = $('#optCancel');
  if (oc) oc.addEventListener('click', () => $('#optsWrap').classList.remove('show'));
  const ri = $('#rangeIn');
  const ro = $('#rangeOut');
  if (ri) ri.addEventListener('input', updateRange);
  if (ro) ro.addEventListener('input', updateRange);
  const rc = $('#rangeCancel');
  if (rc) rc.addEventListener('click', () => $('#rangeWrap').classList.remove('show'));
  const ra = $('#rangeAdd');
  if (ra) ra.addEventListener('click', addRange);
  $('#btnSave').addEventListener('click', async () => {
    await saveToLibrary(true);
    saveProject();
  });
  $('#projFile').addEventListener('change', (e) => {
    if (e.target.files[0]) loadProject(e.target.files[0]).catch(() => toast('Could not read that project file'));
  });
  $('#aspectSel').addEventListener('change', (e) => {
    state.aspect = e.target.value;
    $('#aspectBadge').textContent = state.aspect;
    exportMode = false;
    resizeCanvas();
    renderFrame(t);
    pushHistory();
  });
  $('#zoomIn').addEventListener('click', () => {
    pps = clamp(pps * 1.3, 25, 320);
    renderTimeline();
  });
  $('#zoomOut').addEventListener('click', () => {
    pps = clamp(pps / 1.3, 25, 320);
    renderTimeline();
  });
  $$('.tab').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));

  // click / drag on the ruler and lanes to scrub
  const scroll = $('#tlScroll');
  const scrub = (e) => {
    const r = $('#tlTracks').getBoundingClientRect();
    seek((e.clientX - r.left) / pps);
  };
  scroll.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.clip')) return;
    scrub(e);
    const move = (ev) => scrub(ev);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  // keyboard (desktop convenience)
  window.addEventListener('keydown', (e) => {
    if (/input|textarea|select/i.test(document.activeElement.tagName)) return;
    if (!document.body.classList.contains('editing')) return;
    const meta = e.ctrlKey || e.metaKey;
    if (meta && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.shiftKey ? redo() : undo();
      return;
    }
    if (meta && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if (meta && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      copyClip();
      return;
    }
    if (meta && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      pasteClip();
      return;
    }
    if (meta && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      duplicateSelected();
      return;
    }
    if (meta && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveToLibrary(true).then(() => toast('Saved'));
      return;
    }
    if (meta) return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    }
    if (e.key === 's') splitAtPlayhead();
    if (e.key === 'f') freezeFrame();
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (e.shiftKey) rippleDelete();
      else deleteSelected();
    }
    if (e.key === 'ArrowRight') e.shiftKey ? nudgeSelected(1) : seek(t + 1 / 30);
    if (e.key === 'ArrowLeft') e.shiftKey ? nudgeSelected(-1) : seek(t - 1 / 30);
    if (e.key === '+' || e.key === '=') {
      pps = clamp(pps * 1.3, 25, 320);
      renderTimeline();
    }
    if (e.key === '-') {
      pps = clamp(pps / 1.3, 25, 320);
      renderTimeline();
    }
  });

  window.addEventListener('resize', () => {
    layoutStage();
    if (isMobileLayout()) hostPanel();
    renderPanel();
  });
  window.addEventListener('orientationchange', () => setTimeout(layoutStage, 120));
  watchStage();
  // delegate panel buttons that live outside the panel
  document.addEventListener('click', (e) => {
    const t1 = e.target;
    if (t1.id === 'btnImport') $('#fileInput').click();
    if (t1.id === 'btnAddText') addTextClip('Your text');
    if (t1.id === 'btnVoice') recordVoiceover();
    if (t1.closest && t1.closest('[data-sp]')) {
      const c = getClip(selectedId);
      if (c) {
        c.speed = +t1.closest('[data-sp]').dataset.sp;
        renderPanel();
        renderTimeline();
        pushHistory();
      }
    }
  });
}

async function recordVoiceover() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return toast('Microphone not available');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      const blob = new Blob(chunks, { type: 'audio/webm' });
      const file = new File([blob], 'voiceover.webm', { type: 'audio/webm' });
      const id = await addMediaFromFile(file);
      if (id) {
        const c = addClipFromMedia(id, 'A1');
        c.start = t;
        pushHistory();
        renderAll();
        toast('Voiceover added');
      }
    };
    rec.start();
    toast('Recording… tap Voiceover again to stop');
    const stopBtn = document.createElement('button');
    stopBtn.className = 'btn primary';
    stopBtn.textContent = '■ Stop recording';
    stopBtn.style.position = 'fixed';
    stopBtn.style.left = '50%';
    stopBtn.style.bottom = '40%';
    stopBtn.style.transform = 'translateX(-50%)';
    stopBtn.style.zIndex = 99;
    stopBtn.onclick = () => {
      rec.stop();
      stopBtn.remove();
    };
    document.body.appendChild(stopBtn);
  } catch (e) {
    toast('Mic permission denied');
  }
}

/* ------------------------------------------------------------ flexible layout
   Panel widths and timeline height are draggable and remembered per browser. */

const LAYOUT = {
  key: 'vitar.layout',
  v: { lw: 296, rw: 296, tlh: 224, lc: false, rc: false, focus: false },
  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.key) || '{}');
      Object.assign(this.v, saved);
    } catch (e) {}
    this.apply();
  },
  save() {
    try {
      localStorage.setItem(this.key, JSON.stringify(this.v));
    } catch (e) {}
  },
  apply() {
    const root = document.documentElement.style;
    root.setProperty('--lw', this.v.lw + 'px');
    root.setProperty('--rw', this.v.rw + 'px');
    root.setProperty('--tlh', this.v.tlh + 'px');
    const L = $('#leftPanel');
    const R = $('#rightPanel');
    if (L) L.classList.toggle('collapsed', !!this.v.lc);
    if (R) R.classList.toggle('collapsed', !!this.v.rc);
    document.body.classList.toggle('focus', !!this.v.focus);
    const sl = $('#splitL');
    const sr = $('#splitR');
    if (sl) sl.classList.toggle('hidden', !!this.v.lc || !!this.v.focus);
    if (sr) sr.classList.toggle('hidden', !!this.v.rc || !!this.v.focus);
    layoutStage();
  },
  reset() {
    this.v = { lw: 296, rw: 296, tlh: 224, lc: false, rc: false, focus: false };
    this.apply();
    this.save();
  },
};

function wireLayout() {
  const drag = (el, axis, read, write, min, maxFn) => {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const start = axis === 'x' ? e.clientX : e.clientY;
      const base = read();
      document.body.style.userSelect = 'none';
      const move = (ev) => {
        const d = (axis === 'x' ? ev.clientX : ev.clientY) - start;
        write(clamp(base + d, min, maxFn()));
        LAYOUT.apply();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        document.body.style.userSelect = '';
        LAYOUT.save();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    el.addEventListener('dblclick', () => LAYOUT.reset());
  };

  drag($('#splitL'), 'x', () => LAYOUT.v.lw, (v) => (LAYOUT.v.lw = v), 210, () => Math.min(620, innerWidth * 0.45));

  // the right handle moves the other way round
  const sr = $('#splitR');
  if (sr) {
    sr.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const start = e.clientX;
      const base = LAYOUT.v.rw;
      document.body.style.userSelect = 'none';
      const move = (ev) => {
        LAYOUT.v.rw = clamp(base - (ev.clientX - start), 210, Math.min(620, innerWidth * 0.45));
        LAYOUT.apply();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        document.body.style.userSelect = '';
        LAYOUT.save();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }
  const tl = $('#splitTL');
  if (tl) {
    tl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const start = e.clientY;
      const base = LAYOUT.v.tlh;
      document.body.style.userSelect = 'none';
      const move = (ev) => {
        LAYOUT.v.tlh = clamp(base - (ev.clientY - start), 120, Math.max(140, innerHeight - 280));
        LAYOUT.apply();
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        document.body.style.userSelect = '';
        LAYOUT.save();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  const cl = $('#collapseL');
  if (cl)
    cl.addEventListener('click', () => {
      LAYOUT.v.lc = !LAYOUT.v.lc;
      LAYOUT.apply();
      LAYOUT.save();
    });
  const cr = $('#collapseR');
  if (cr)
    cr.addEventListener('click', () => {
      LAYOUT.v.rc = !LAYOUT.v.rc;
      LAYOUT.apply();
      LAYOUT.save();
    });
  const focus = $('#btnFocus');
  if (focus)
    focus.addEventListener('click', () => {
      LAYOUT.v.focus = !LAYOUT.v.focus;
      LAYOUT.apply();
      LAYOUT.save();
    });
  let rzPending = 0;
  window.addEventListener('resize', () => {
    if (rzPending) return;
    rzPending = requestAnimationFrame(() => {
      rzPending = 0;
      LAYOUT.apply();
    });
  });
}

/* ============================================================ home screen
   The landing page: every project, every file, and the two places projects
   can live — this browser, or the user's own Google Drive. */

const HOME = { projects: [], files: [], drive: [], driveReady: false };

function isEditing() {
  return document.body.classList.contains('editing');
}

function showHome() {
  pause();
  document.body.classList.remove('editing');
  renderAdStrip();
  refreshHome();
}

async function showEditor() {
  document.body.classList.add('editing');
  hideAdOverlays();
  initAds();
  resizeCanvas();
  renderAll();
  layoutStage();
}

async function refreshHome() {
  setTimeout(mountSmartlinkSlots, 60);
  let projects = [];
  let files = [];
  try {
    projects = await LIB.allProjects();
  } catch (e) {}
  try {
    files = await LIB.allFiles();
  } catch (e) {}
  HOME.projects = projects.sort((x, y) => (y.updated || 0) - (x.updated || 0));
  HOME.files = files.sort((x, y) => (y.added || 0) - (x.added || 0));
  renderHome();
}

function projectCard(p) {
  const when = p.updated ? new Date(p.updated).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '';
  const meta = [p.clips ? p.clips + (p.clips === 1 ? ' clip' : ' clips') : '', p.dur ? fmt(p.dur).slice(0, 5) : '', when].filter(Boolean).join(' · ');
  const thumb = p.thumb
    ? `<img class="pthumb" src="${p.thumb}" alt="">`
    : `<div class="pthumb empty"><span>${escapeHtml((p.name || '?').slice(0, 1).toUpperCase())}</span></div>`;
  return `<article class="pcard" data-open="${p.id}">
    ${thumb}
    <div class="pmeta">
      <b>${escapeHtml(p.name || 'Untitled')}</b>
      <i>${meta}</i>
    </div>
    <div class="pactions">
      <button class="mini" data-driveup="${p.id}" title="Copy to Google Drive">↑ Drive</button>
      <button class="mini danger" data-delproj="${p.id}" title="Delete project">×</button>
    </div>
  </article>`;
}

function fileTile(f) {
  const glyph = f.kind === 'video' ? '▶' : f.kind === 'audio' ? '♪' : '▣';
  return `<article class="fcard">
    <span class="fglyph k-${f.kind}">${glyph}</span>
    <div class="fmeta"><b>${escapeHtml(f.name || 'file')}</b><i>${fmtSize(f.size)}</i></div>
    <div class="factions">
      <button class="mini" data-usefile="${f.id}" title="Add to the timeline">Add</button>
      <button class="mini danger" data-delfile="${f.id}" title="Remove from library">×</button>
    </div>
  </article>`;
}

function renderHome() {
  const pg = $('#projGrid');
  const fg = $('#fileGrid');
  if (!pg || !fg) return;
  pg.innerHTML = HOME.projects.length
    ? HOME.projects.map(projectCard).join('')
    : `<div class="hempty">No projects yet. Tap <b>New project</b> to start one — it saves here as you work.</div>`;
  fg.innerHTML = HOME.files.length
    ? HOME.files.map(fileTile).join('')
    : `<div class="hempty">No files yet. Import video, photos or audio in a project and they appear here.</div>`;
  const pc = $('#projCount');
  if (pc) pc.textContent = HOME.projects.length ? HOME.projects.length + ' saved' : '';
  const fc = $('#fileCount');
  if (fc) fc.textContent = HOME.files.length ? HOME.files.length + ' files' : '';

  $$('[data-open]').forEach((el) =>
    el.addEventListener('click', async (ev) => {
      if (ev.target.closest('button')) return;
      const ok = await loadFromLibrary(el.dataset.open);
      if (ok) showEditor();
    })
  );
  $$('[data-delproj]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('Delete this project? The files stay in your library.')) return;
      await LIB.delProject(b.dataset.delproj);
      if (state.projectId === b.dataset.delproj) state.projectId = null;
      refreshHome();
    })
  );
  $$('[data-driveup]').forEach((b) =>
    b.addEventListener('click', async () => {
      const rec = HOME.projects.find((p) => p.id === b.dataset.driveup);
      if (!rec) return;
      try {
        await DRIVE.saveProject(rec);
        toast('Copied to Google Drive');
        await refreshDrive();
      } catch (e) {
        toast('Drive: ' + (e.message || e));
      }
    })
  );
  $$('[data-usefile]').forEach((b) => b.addEventListener('click', () => useStoredFile(b.dataset.usefile)));
  $$('[data-delfile]').forEach((b) =>
    b.addEventListener('click', async () => {
      await LIB.delFile(b.dataset.delfile);
      refreshHome();
    })
  );
  renderDrive();
}

function renderDrive() {
  const sec = $('#driveSec');
  if (!sec) return;
  sec.hidden = !HOME.driveReady;
  const g = $('#driveGrid');
  const c = $('#driveCount');
  if (!HOME.driveReady) return;
  if (c) c.textContent = HOME.drive.length ? HOME.drive.length + ' in Drive' : 'empty';
  g.innerHTML = HOME.drive.length
    ? HOME.drive
        .map(
          (f) => `<article class="pcard drive" data-dopen="${f.id}">
      <div class="pthumb empty"><span>☁</span></div>
      <div class="pmeta"><b>${escapeHtml((f.name || '').replace(/\.patra\.json$/, ''))}</b>
        <i>${f.modifiedTime ? new Date(f.modifiedTime).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : ''}</i></div>
    </article>`
        )
        .join('')
    : `<div class="hempty">Nothing in Drive yet. Open a project and use <b>↑ Drive</b> to copy it there.</div>`;
  $$('[data-dopen]').forEach((el) =>
    el.addEventListener('click', async () => {
      try {
        toast('Opening from Drive…');
        const rec = await DRIVE.loadProject(el.dataset.dopen);
        await applyDriveProject(rec);
        showEditor();
      } catch (e) {
        toast('Drive: ' + (e.message || e));
      }
    })
  );
}

async function refreshDrive() {
  if (!DRIVE.token) return;
  try {
    HOME.drive = await DRIVE.listProjects();
    HOME.driveReady = true;
  } catch (e) {
    HOME.driveReady = false;
  }
  renderDrive();
}

async function newProject() {
  for (const m of Object.values(media)) {
    try {
      URL.revokeObjectURL(m.url);
    } catch (e) {}
  }
  Object.keys(media).forEach((k) => delete media[k]);
  state.clips = [];
  state.name = 'Untitled project';
  state.aspect = '9:16';
  state.bg = { mode: 'blur', color: '#000000', blur: 26, dim: 0.18 };
  state.projectId = uid();
  state.tracks = [
    { id: 'V1', kind: 'visual', label: 'Main' },
    { id: 'V2', kind: 'visual', label: 'Overlay' },
    { id: 'T1', kind: 'text', label: 'Text' },
    { id: 'A1', kind: 'audio', label: 'Audio' },
  ];
  selectedId = null;
  t = 0;
  history = [];
  future = [];
  curSnap = snapshot();
  if ($('#projName')) $('#projName').value = state.name;
  if ($('#aspectSel')) $('#aspectSel').value = state.aspect;
  if ($('#aspectBadge')) $('#aspectBadge').textContent = state.aspect;
  await showEditor();
  setTab('media');
  toast('New project — import something to begin');
}

async function useStoredFile(id) {
  const f = await LIB.getFile(id);
  if (!f) return;
  if (!isEditing()) await newProject();
  const file = new File([f.blob], f.name || 'file', { type: f.type || 'video/mp4' });
  const mid = await addMediaFromFile(file);
  if (!mid) return;
  addClipFromMedia(mid);
  pushHistory();
  renderAll();
  toast('Added to the timeline');
}

/* ------------------------------------------------------- Google Drive storage
   Client-side only: the user signs in with Google Identity Services and the
   browser talks to Drive directly. No server of ours ever sees the files.
   Needs an OAuth client id in config.js — see README. */

const DRIVE = {
  token: null,
  exp: 0,
  folder: null,
  get clientId() {
    const c = window.VITAR_CONFIG || window.STAREDIT_CONFIG || window.PATRALEKH_CONFIG || {};
    return c.driveClientId || '';
  },
  configured() {
    return !!this.clientId;
  },
  async loadGis() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return;
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = res;
      s.onerror = () => rej(new Error('could not load Google sign-in'));
      document.head.appendChild(s);
    });
  },
  async connect() {
    if (!this.configured()) throw new Error('Drive is not configured (add an OAuth client id)');
    await this.loadGis();
    return new Promise((res, rej) => {
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: this.clientId,
        scope: 'https://www.googleapis.com/auth/drive.file',
        callback: (r) => {
          if (r.error) return rej(new Error(r.error));
          this.token = r.access_token;
          this.exp = Date.now() + ((r.expires_in || 3600) - 90) * 1000;
          res(this.token);
        },
      });
      tc.requestAccessToken({ prompt: this.token ? '' : 'consent' });
    });
  },
  async auth() {
    if (this.token && Date.now() < this.exp) return this.token;
    return this.connect();
  },
  async api(path, opts) {
    const token = await this.auth();
    const r = await fetch('https://www.googleapis.com' + path, Object.assign({}, opts, { headers: Object.assign({ Authorization: 'Bearer ' + token }, (opts && opts.headers) || {}) }));
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error((j.error && j.error.message) || 'Drive error ' + r.status);
    }
    return r;
  },
  async ensureFolder() {
    if (this.folder) return this.folder;
    const q = encodeURIComponent("name='Vitar Edit' and mimeType='application/vnd.google-apps.folder' and trashed=false");
    const r = await this.api('/drive/v3/files?q=' + q + '&fields=files(id,name)');
    const j = await r.json();
    if (j.files && j.files.length) {
      this.folder = j.files[0].id;
      return this.folder;
    }
    const c = await this.api('/drive/v3/files?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Vitar Edit', mimeType: 'application/vnd.google-apps.folder' }),
    });
    const cj = await c.json();
    this.folder = cj.id;
    return this.folder;
  },
  async uploadBlob(name, mime, blob, parents) {
    const folder = await this.ensureFolder();
    const body = new FormData();
    body.append('metadata', new Blob([JSON.stringify({ name, mimeType: mime, parents: parents || [folder] })], { type: 'application/json' }));
    body.append('file', blob);
    const r = await this.api('/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime', { method: 'POST', body });
    return r.json();
  },
  async saveProject(rec) {
    const folder = await this.ensureFolder();
    const mediaOut = [];
    for (const m of rec.media || []) {
      const f = await LIB.getFile(m.id);
      if (!f || !f.blob) continue;
      const up = await this.uploadBlob(m.name || 'media', f.type || 'application/octet-stream', f.blob);
      mediaOut.push({ id: m.id, name: m.name, kind: m.kind, type: f.type, duration: m.duration, w: m.w, h: m.h, driveId: up.id });
    }
    const payload = {
      app: 'Vitar Edit',
      version: 2,
      name: rec.name,
      updated: Date.now(),
      state: JSON.parse(rec.json),
      media: mediaOut,
    };
    const up = await this.uploadBlob((rec.name || 'project') + '.vitar.json', 'application/json', new Blob([JSON.stringify(payload)], { type: 'application/json' }), [folder]);
    return up;
  },
  async listProjects() {
    const folder = await this.ensureFolder();
    const q = encodeURIComponent("'" + folder + "' in parents and trashed=false and name contains '.json'");
    const r = await this.api('/drive/v3/files?q=' + q + '&fields=files(id,name,modifiedTime,size)&orderBy=modifiedTime desc&pageSize=50');
    const j = await r.json();
    return j.files || [];
  },
  async loadProject(id) {
    const r = await this.api('/drive/v3/files/' + id + '?alt=media');
    const rec = await r.json();
    for (const m of rec.media || []) {
      if (!m.driveId) continue;
      const br = await this.api('/drive/v3/files/' + m.driveId + '?alt=media');
      m.blob = await br.blob();
    }
    return rec;
  },
};

async function applyDriveProject(rec) {
  for (const m of Object.values(media)) {
    try {
      URL.revokeObjectURL(m.url);
    } catch (e) {}
  }
  Object.keys(media).forEach((k) => delete media[k]);
  for (const m of rec.media || []) {
    if (!m.blob) continue;
    media[m.id] = { id: m.id, kind: m.kind, name: m.name, url: URL.createObjectURL(m.blob), blob: m.blob, duration: m.duration, w: m.w, h: m.h };
    await LIB.putFile({ id: m.id, name: m.name, kind: m.kind, type: m.blob.type, duration: m.duration, w: m.w, h: m.h, size: m.blob.size, blob: m.blob, added: Date.now() });
  }
  state.aspect = rec.state.aspect;
  state.bg = rec.state.bg || { mode: 'blur', color: '#000000', blur: 26, dim: 0.18 };
  state.tracks = rec.state.tracks;
  state.clips = rec.state.clips;
  state.name = rec.name || 'Untitled project';
  state.projectId = uid();
  selectedId = null;
  if ($('#projName')) $('#projName').value = state.name;
  if ($('#aspectSel')) $('#aspectSel').value = state.aspect;
  if ($('#aspectBadge')) $('#aspectBadge').textContent = state.aspect;
  resizeCanvas();
  renderAll();
  pushHistory();
  await saveToLibrary(true);
  toast('Opened from Google Drive');
}

async function toggleDrive() {
  const btn = $('#btnDrive');
  try {
    if (DRIVE.token && Date.now() < DRIVE.exp) {
      DRIVE.token = null;
      HOME.driveReady = false;
      HOME.drive = [];
      if (btn) btn.textContent = 'Connect Google Drive';
      renderDrive();
      return;
    }
    if (btn) btn.textContent = 'Connecting…';
    await DRIVE.connect();
    if (btn) btn.textContent = 'Google Drive ✓';
    await refreshDrive();
    toast('Google Drive connected');
  } catch (e) {
    if (btn) {
      if (DRIVE.configured()) {
        btn.hidden = false;
        btn.textContent = 'Connect Google Drive';
      } else {
        btn.hidden = true;          // nothing to offer until a client id is set
      }
    }
    toast(e.message || 'Could not connect');
  }
}

/* ================================================================== invites
   Two friends open your link and ads are off for fourteen days. Counting needs
   the app to run on its own server (server.mjs on Render), because a browser
   cannot count visits from other people's browsers. On the static GitHub Pages
   copy the link still works, it just cannot be tallied there. */

const REF = {
  key: 'vitar.ref.code',
  until: 'vitar.adfree.until',
  credited: 'vitar.ref.credited',
  api: '',

  code() {
    let c = null;
    try {
      c = localStorage.getItem(this.key);
    } catch (e) {}
    if (!c) {
      c = Math.random().toString(36).slice(2, 8).toUpperCase();
      try {
        localStorage.setItem(this.key, c);
      } catch (e) {}
    }
    return c;
  },

  link() {
    const base = location.origin + location.pathname;
    return base + '?ref=' + this.code();
  },

  /* called on boot: if we arrived from someone else's link, credit them once */
  async creditReferrer() {
    const p = new URLSearchParams(location.search);
    const from = (p.get('ref') || '').toUpperCase();
    if (!from || from === this.code()) return;
    try {
      if (localStorage.getItem(this.credited) === from) return;
      localStorage.setItem(this.credited, from);
    } catch (e) {}
    try {
      await fetch('api/invite/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: from }),
      });
    } catch (e) {}
  },

  async count() {
    try {
      const r = await fetch('api/invite/status?code=' + encodeURIComponent(this.code()));
      if (!r.ok) return null;
      const j = await r.json();
      return typeof j.count === 'number' ? j.count : null;
    } catch (e) {
      return null;
    }
  },

  adFreeUntil() {
    try {
      return +localStorage.getItem(this.until) || 0;
    } catch (e) {
      return 0;
    }
  },

  adFree() {
    return this.adFreeUntil() > Date.now();
  },

  grant() {
    const until = Date.now() + 14 * 24 * 60 * 60 * 1000;
    try {
      localStorage.setItem(this.until, String(until));
    } catch (e) {}
    return until;
  },

  async refresh() {
    const n = await this.count();
    if (n != null && n >= 2 && !this.adFree()) {
      this.grant();
      // pull the units that are already in the page
      document.querySelectorAll('script[data-vitar-ad]').forEach((s) => s.remove());
      for (const sel of ['#adNativeRow', '#adBannerRow', '#adStrip']) {
        const el = $(sel);
        if (el) el.hidden = true;
      }
      document.body.classList.remove('hasadstrip');
      toast('Ads are off for 14 days — thanks for sharing');
    }
    this.paint();
    return n;
  },

  paint() {
    const b = $('#btnInvite');
    if (b) {
      if (this.adFree()) {
        const days = Math.max(1, Math.ceil((this.adFreeUntil() - Date.now()) / 86400000));
        b.textContent = 'Ad-free · ' + days + 'd';
        b.title = 'Ads are off until the counter runs out';
        b.classList.add('on');
      } else {
        const tight = window.innerWidth < 760;
        b.textContent = tight ? 'Invite · 14d free' : 'Invite 2 friends · 14 days ad-free';
        b.title = 'Invite 2 friends and ads go away for 14 days';
        b.classList.remove('on');
      }
    }
  },

  async sheet() {
    const w = $('#refWrap');
    if (!w) return;
    const until = this.adFreeUntil();
    const free = until > Date.now();
    const n = await this.count();
    const body = $('#refBody');
    const days = free ? Math.max(1, Math.ceil((until - Date.now()) / 86400000)) : 0;
    const progress = n == null ? '' : `<div class="refprog"><b>${Math.min(n, 2)} / 2</b> friends joined</div>`;
    body.innerHTML = free
      ? `<p class="refbig">Ads are off for <b>${days} day${days === 1 ? '' : 's'}</b>.</p>
         <p class="hint">Thanks for spreading the word. It comes back on its own when the time is up.</p>`
      : `<p>Share your link. When two friends open it, ads disappear for fourteen days.</p>
         ${progress}
         <div class="reflink"><input id="refLink" readonly value="${this.link()}"><button class="btn primary" id="refCopy">Copy</button></div>
         <div class="btnrow"><button class="btn" id="refShare">Share…</button></div>
         <p class="hint">${n == null ? 'Counting needs the app to run on its own server — the shared link still works, it just cannot be tallied on the static copy.' : 'Your friends do not need to sign up. Opening the link is enough.'}</p>`;
    $('#refWrap').classList.add('show');
    const cp = $('#refCopy');
    if (cp)
      cp.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(this.link());
          cp.textContent = 'Copied';
          setTimeout(() => (cp.textContent = 'Copy'), 1500);
        } catch (e) {
          const el = $('#refLink');
          if (el) {
            el.select();
            document.execCommand('copy');
          }
        }
      });
    const sh = $('#refShare');
    if (sh)
      sh.addEventListener('click', async () => {
        if (navigator.share) {
          try {
            await navigator.share({ title: 'Vitar Edit', text: 'Free video editor in your browser — no watermark.', url: this.link() });
          } catch (e) {}
        } else {
          toast('Copy the link above');
        }
      });
  },
};

/* ================================================================== install
   One app, installed from the browser: Android and desktop get the native
   prompt, iOS gets the two-tap Share → Add to Home Screen route. Nothing to
   download and nothing to update — the installed app is the live site. */

const PWA = {
  prompt: null,
  installed: false,
  key: 'vitar.install.seen',
  dismissedAt: 0,

  platform() {
    const ua = navigator.userAgent || '';
    const iOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const android = /Android/.test(ua);
    return { iOS, android, standalone: this.isApp() };
  },

  /* True whenever we are already running as the app rather than a browser tab:
     an installed PWA (any display mode), the iOS home-screen app, the Android
     WebView, or a Trusted Web Activity. */
  isApp() {
    try {
      for (const mode of ['standalone', 'minimal-ui', 'fullscreen', 'window-controls-overlay']) {
        if (window.matchMedia && window.matchMedia('(display-mode: ' + mode + ')').matches) return true;
      }
    } catch (e) {}
    if (window.navigator.standalone === true) return true;
    const ua = navigator.userAgent || '';
    // the APK stamps its own token on the user agent
    if (ua.indexOf('VitarEditApp') !== -1) return true;
    // fallback: an Android WebView served from the app's own loopback server
    const host = location.hostname;
    const loopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
    if (loopback && /; wv\)/.test(ua)) return true;
    // Trusted Web Activity
    if (document.referrer && document.referrer.indexOf('android-app://') === 0) return true;
    return false;
  },

  seen() {
    try {
      return localStorage.getItem(this.key) === '1';
    } catch (e) {
      return false;
    }
  },

  markSeen() {
    try {
      localStorage.setItem(this.key, '1');
    } catch (e) {}
  },

  init() {
    this.installed = this.isApp();

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      if (this.installed) return;
      this.prompt = e;
      this.updateButton();
    });
    window.addEventListener('appinstalled', () => {
      this.installed = true;
      this.prompt = null;
      this.markSeen();
      this.updateButton();
      toast('Installed — it is on your home screen now');
    });

    const b = $('#btnInstall');
    if (b) b.addEventListener('click', () => this.sheet());
    const sg = $('#suggestInstall');
    if (sg) sg.addEventListener('click', () => { this.closeSuggest(); this.sheet(); });
    const sx = $('#suggestX');
    if (sx) sx.addEventListener('click', () => this.closeSuggest());
    const sl = $('#suggestLater');
    if (sl) sl.addEventListener('click', () => this.closeSuggest());
    const ic = $('#installClose');
    if (ic) ic.addEventListener('click', () => $('#installWrap').classList.remove('show'));
    const ig = $('#installGo');
    if (ig) ig.addEventListener('click', () => this.go());

    this.updateButton();
    if (!this.seen() && !this.installed) setTimeout(() => this.suggest(), 4000);
  },

  updateButton() {
    const b = $('#btnInstall');
    if (!b) return;
    const p = this.platform();
    if (this.installed) {
      // already the app — the offer is noise, so remove it entirely
      b.style.display = 'none';
      b.setAttribute('aria-hidden', 'true');
      const w = $('#suggestWrap');
      if (w) w.classList.remove('show');
      return;
    }
    b.style.display = '';
    b.removeAttribute('aria-hidden');
    b.textContent = 'Install app';
    b.title = p.iOS ? 'Add to Home Screen on iPhone or iPad' : 'Install on this device';
  },

  suggest() {
    if (this.installed || this.isApp() || this.seen()) return;
    const w = $('#suggestWrap');
    if (!w) return;
    w.classList.add('show');
    let left = 60;
    const label = $('#suggestTimer');
    const tick = () => {
      left -= 1;
      if (label) label.textContent = 'closes in ' + left + 's';
      if (left <= 0) this.closeSuggest();
    };
    if (label) label.textContent = 'closes in ' + left + 's';
    this.timer = setInterval(tick, 1000);
  },

  closeSuggest() {
    const w = $('#suggestWrap');
    if (w) w.classList.remove('show');
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    // seen either way: it never opens on its own again
    this.markSeen();
  },

  sheet(force) {
    if (this.isApp()) {
      this.installed = true;
      this.updateButton();
      return;
    }
    const p = this.platform();
    const which = force || (p.iOS ? 'ios' : 'android');
    const title = $('#installTitle');
    const body = $('#installBody');
    const go = $('#installGo');
    if (!body) return;
    if (title) title.textContent = 'Install Vitar Edit';

    const android = `<ol class="steps">
        <li>Tap <b>Download APK</b> below. It is 2.7 MB.</li>
        <li>Open the downloaded file. Android will ask to allow installs from your browser — tap <b>Settings</b> and allow it once.</li>
        <li>Tap <b>Install</b>. The app appears in your launcher as Vitar Edit.</li>
      </ol>
      <p class="hint">The APK is signed and works offline. Because it is not from the Play Store, Android shows the "unknown apps" warning — that is normal for any app installed from a website.</p>`;

    const ios = `<ol class="steps">
        <li>Open this page in <b>Safari</b> — iOS only installs from Safari, not Chrome.</li>
        <li>Tap <b>Share</b> — the square with the arrow, at the bottom of the screen.</li>
        <li>Scroll and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
      </ol>
      <p class="hint">Apple does not allow apps from outside the App Store, so on iPhone this installs as a home-screen app rather than a file. It opens full screen and works offline, same as the Android app.</p>`;

    body.innerHTML =
      `<div class="chips" style="margin-bottom:10px">
        <button class="chip ${which === 'android' ? 'on' : ''}" data-inst="android">Android</button>
        <button class="chip ${which === 'ios' ? 'on' : ''}" data-inst="ios">iPhone / iPad</button>
      </div>` +
      (which === 'android' ? android : ios) +
      (which === 'android'
        ? `<a class="btn primary dlapk" href="download/VitarEdit.apk" download="VitarEdit.apk">Download APK · 2.7 MB</a>
           <button class="btn wide" id="installGo">${this.prompt ? 'Or install from Chrome, no file' : 'Other ways to install'}</button>`
        : `<button class="btn primary wide" id="installGo">Show me how</button>`);

    $$('[data-inst]').forEach((b2) => b2.addEventListener('click', () => this.sheet(b2.dataset.inst)));
    const g2 = $('#installGo');
    if (g2) g2.addEventListener('click', () => this.go());
    $('#installWrap').classList.add('show');
  },

  async go() {
    const p = this.platform();
    if (p.iOS) {
      toast('Safari → Share → Add to Home Screen');
      return;
    }
    if (!this.prompt) {
      toast('Chrome menu ⋮ → Install app — or use the APK above');
      return;
    }
    try {
      this.prompt.prompt();
      const choice = await this.prompt.userChoice;
      this.prompt = null;
      $('#installWrap').classList.remove('show');
      if (choice && choice.outcome === 'accepted') toast('Installing…');
    } catch (e) {
      toast('Could not open the install prompt');
    }
  },
};

/* --------------------------------------------------------------------- ads
   Four Monetag formats behind switches in config.js, plus a sticky sponsored
   strip we control ourselves. The network decides where its own banner lands;
   the strip is the one placement whose position we can guarantee. */

const ADS = { status: {}, shown: 0 };

function adScript(key, src, zone, parent) {
  const s = document.createElement('script');
  s.src = src;
  if (zone) s.dataset.zone = zone;
  s.async = true;
  s.setAttribute('data-cfasync', 'false');
  s.setAttribute('data-vitar-ad', key);
  ADS.status[key] = 'loading';
  s.onload = () => {
    ADS.status[key] = 'loaded';
    paintAdDebug();
  };
  s.onerror = () => {
    ADS.status[key] = 'failed';
    paintAdDebug();
    // one retry with a cache-buster — a blocked or half-cached tag is the most
    // common reason a banner silently never appears
    if (!s.dataset.retried) {
      const again = document.createElement('script');
      again.src = src + (src.indexOf('?') >= 0 ? '&' : '?') + 'r=' + Date.now();
      if (zone) again.dataset.zone = zone;
      again.async = true;
      again.setAttribute('data-cfasync', 'false');
      again.setAttribute('data-vitar-ad', key);
      again.dataset.retried = '1';
      again.onload = () => {
        ADS.status[key] = 'loaded (retry)';
        paintAdDebug();
      };
      (parent || document.body || document.documentElement).appendChild(again);
    }
  };
  const host = parent || document.body || document.documentElement;
  host.appendChild(s);
  return s;
}

function adCfg() {
  const c = (window.VITAR_CONFIG && window.VITAR_CONFIG.ads) || {};
  if (!c.enabled) return null;
  if (typeof REF !== 'undefined' && REF.adFree()) return null;   // invite reward
  return c;
}

/* Smartlinks alternate across every placement, so both zones collect traffic. */
function smartlinkList() {
  const cfg = (window.VITAR_CONFIG && window.VITAR_CONFIG.ads) || {};
  const a = cfg.adsterra || {};
  const list = Array.isArray(a.smartlinks) ? a.smartlinks.filter(Boolean) : [];
  if (!list.length && (a.smartlink || cfg.direct)) list.push(a.smartlink || cfg.direct);
  return list;
}

function smartlinkAt(i) {
  const list = smartlinkList();
  if (!list.length) return '';
  return list[i % list.length];
}

/* The bottom bar is two separate things stacked: a "Try this" strip on top that
   goes to a smartlink, and the native banner underneath with its own click
   target. They must never overlap, or a tap on one would fire the other. */
function renderAdStrip() {
  const cfg = adCfg();
  const strip = $('#adStrip');
  if (!strip) return;
  const links = smartlinkList();
  if (!cfg || !links.length) {
    strip.hidden = true;
    document.body.classList.remove('hasadstrip');
    return;
  }
  // dismissed means "not for a while", not "never again"
  let closedAt = 0;
  try {
    closedAt = +sessionStorage.getItem('vitar.adstrip.closedAt') || 0;
  } catch (e) {}
  if (closedAt && Date.now() - closedAt < 30000) {
    strip.hidden = true;
    document.body.classList.remove('hasadstrip');
    clearTimeout(renderAdStrip._t);
    renderAdStrip._t = setTimeout(renderAdStrip, 30000 - (Date.now() - closedAt) + 200);
    return;
  }
  const url = smartlinkAt(0);
  strip.innerHTML =
    `<a class="adtry" href="${url}" target="_blank" rel="noopener sponsored nofollow">
       <span class="adtag">AD</span>
       <span class="adtrytext">Try this</span>
       <span class="adtryarrow">›</span>
     </a>
     <div class="adbelow">
       <div id="adStripNative" class="adslot"></div>
       <button class="adx" id="adStripX" title="Hide">×</button>
     </div>`;
  strip.hidden = false;
  document.body.classList.add('hasadstrip');

  const x = $('#adStripX');
  if (x)
    x.addEventListener('click', (e) => {
      e.stopPropagation();
      strip.hidden = true;
      document.body.classList.remove('hasadstrip');
      try {
        sessionStorage.setItem('vitar.adstrip.closedAt', String(Date.now()));
      } catch (e2) {}
      setTimeout(renderAdStrip, 30200);
    });

  // mount a native unit under the strip when the operator asked for one
  const ast = (cfg.adsterra || {});
  if (ast.nativeStrip && ast.native && ast.native.src && ast.native.container) {
    const host = $('#adStripNative');
    if (host) {
      const box = document.createElement('div');
      box.id = ast.native.container + '-strip';
      host.appendChild(box);
      const s = document.createElement('script');
      s.src = ast.native.src;
      s.async = true;
      s.setAttribute('data-cfasync', 'false');
      s.setAttribute('data-vitar-ad', 'native-strip');
      host.appendChild(s);
    }
  }
}

/* Inline "Try this" links, so the offer appears in more than one place without
   ever covering content. Each one takes the next smartlink in the rotation. */
function mountSmartlinkSlots() {
  const links = smartlinkList();
  if (!links.length || !adCfg()) return;
  $$('[data-smartslot]').forEach((el, i) => {
    if (el.dataset.done) return;
    el.dataset.done = '1';
    const url = smartlinkAt(i + 1);
    el.innerHTML =
      `<a class="smartlink" href="${url}" target="_blank" rel="noopener sponsored nofollow">
         <span class="adtag">AD</span> Try this <span class="sarrow">›</span>
       </a>`;
    el.hidden = false;
  });
}

function adsterraCfg() {
  const ads = (window.VITAR_CONFIG && window.VITAR_CONFIG.ads) || {};
  return ads.enabled && ads.adsterra && ads.adsterra.on ? ads.adsterra : null;
}

function loadAdsterra() {
  const cfg = adsterraCfg();
  if (!cfg) return;

  // social bar — body-level, no container
  if (cfg.socialBar && cfg.socialBar.on && cfg.socialBar.src && !document.querySelector('script[data-vitar-ad="adsterra-social"]')) {
    adScript('adsterra-social', cfg.socialBar.src);
  }

  // native banner — script plus its own container div
  if (cfg.native && cfg.native.on && cfg.native.src) {
    const row = $('#adNativeRow');
    const slot = $('#adNative');
    if (slot && !$('#' + cfg.native.container)) {
      const d = document.createElement('div');
      d.id = cfg.native.container;
      slot.appendChild(d);
      if (row) row.hidden = false;
    }
    if (!document.querySelector('script[data-vitar-ad="adsterra-native"]')) {
      adScript('adsterra-native', cfg.native.src);
    }
  }

  // 300x250 — atOptions first, then the script
  if (cfg.banner && cfg.banner.on && cfg.banner.src) {
    const row = $('#adBannerRow');
    if (row) row.hidden = false;
    if (!document.querySelector('script[data-vitar-ad="adsterra-banner"]')) {
      window.atOptions = {
        key: cfg.banner.key,
        format: 'iframe',
        height: cfg.banner.height || 250,
        width: cfg.banner.width || 300,
        params: {},
      };
      // inside the slot, not on <body> — Adsterra writes its iframe at the
      // position of the script tag
      adScript('adsterra-banner', cfg.banner.src, null, $('#adBanner') || undefined);
    }
  }
}

/* Adsterra's native container reserves a tall box and paints its cards at the
   bottom of it, which reads as a black hole above the ads. Measure the real
   content and clip the slot to it. */
function trimAdSlot(rowId, slotId) {
  const row = $(rowId);
  const slot = $(slotId);
  if (!row || !slot) return;
  const kids = Array.from(slot.querySelectorAll('a, img, iframe, ins')).filter((k) => k.offsetHeight > 0 || k.offsetWidth > 0);
  if (!kids.length) {
    row.hidden = true;
    ADS.status[rowId.slice(1)] = 'empty — hidden';
    return;
  }
  let top = Infinity;
  let bottom = -Infinity;
  for (const k of kids) {
    const r = k.getBoundingClientRect();
    if (r.height < 1) continue;
    top = Math.min(top, r.top);
    bottom = Math.max(bottom, r.bottom);
  }
  const contentH = Math.max(0, Math.round(bottom - top));
  if (!isFinite(top) || contentH < 20) {
    row.hidden = true;
    ADS.status[rowId.slice(1)] = 'empty — hidden';
    return;
  }
  const slotBox = slot.getBoundingClientRect();
  const gap = Math.round(slotBox.height - contentH);
  ADS.status[rowId.slice(1)] = 'filled ' + contentH + 'px (box ' + Math.round(slotBox.height) + ')';
  if (gap > 40) {
    // clip the empty band: align the content to the top, then shrink to fit
    slot.style.display = 'flex';
    slot.style.alignItems = 'flex-start';
    slot.style.height = contentH + 'px';
    slot.style.minHeight = '0';
    slot.style.overflow = 'hidden';
    const inner = slot.firstElementChild;
    if (inner) {
      inner.style.height = 'auto';
      inner.style.minHeight = '0';
    }
  }
  row.hidden = false;
}

function checkAdFill() {
  const run = () => {
    trimAdSlot('#adNativeRow', '#adNative');
    trimAdSlot('#adBannerRow', '#adBanner');
    paintAdDebug();
  };
  setTimeout(run, 3500);
  setTimeout(run, 8000);
  setTimeout(run, 15000);
}

let _adsTimer = 0;

/* Rebuild the ad slots on a timer. This creates fresh impressions, which is why
   the floor is 30 seconds and the default is 60 — see config.js. */
function scheduleAdRefresh() {
  const cfg = adCfg();
  clearInterval(_adsTimer);
  if (!cfg) return;
  const secs = Math.max(30, +(cfg.refreshSeconds || 60));
  _adsTimer = setInterval(() => {
    if (document.hidden) return;          // never refresh a page nobody is looking at
    if (!adCfg()) return;                 // ad-free window, or ads switched off
    // clear what was mounted, then rebuild
    document.querySelectorAll('script[data-vitar-ad="native-media"],script[data-vitar-ad="native-strip"]').forEach((s) => s.remove());
    const m = $('#adMediaSlot');
    if (m) m.dataset.mounted = '';
    renderAdStrip();
    mountMediaAd();
  }, secs * 1000);
}

function initAds() {
  const cfg = adCfg();
  if (!cfg) return;
  renderAdStrip();
  loadAdsterra();
  mountSmartlinkSlots();
  checkAdFill();
  scheduleAdRefresh();
  if (document.querySelector('script[data-vitar-ad]:not([data-retried])')) return;

  // push and the in-page banner run everywhere, including inside a project —
  // the editor is where most of the session time is spent
  if (cfg.push && cfg.push.on && cfg.push.src) adScript('push', cfg.push.src);
  if (cfg.inpage && cfg.inpage.on && cfg.inpage.src) adScript('inpage', cfg.inpage.src, cfg.inpage.zone);

  // any other network's tags, verbatim
  if (Array.isArray(cfg.extra)) {
    cfg.extra.forEach((t, i) => {
      if (t && t.src) adScript(t.key || 'extra' + i, t.src, t.zone);
    });
  }

  // the vignette covers the whole viewport, so it only fires on the home screen
  if (cfg.vignette && cfg.vignette.on && cfg.vignette.src && !document.body.classList.contains('editing')) {
    adScript('vignette', cfg.vignette.src, cfg.vignette.zone);
  }
  paintAdDebug();
}

/* ?ads=debug — shows what each tag did, so "the banner is not showing" becomes
   a fact instead of a guess. */
function paintAdDebug() {
  if (!/[?&]ads=debug/.test(location.search)) return;
  let el = $('#adsDebug');
  if (!el) {
    el = document.createElement('div');
    el.id = 'adsDebug';
    el.style.cssText =
      'position:fixed;left:8px;bottom:56px;z-index:200;background:#000c;color:#fff;font:11px/1.6 ui-monospace,monospace;' +
      'padding:8px 10px;border-radius:8px;border:1px solid #fff3;max-width:320px;white-space:pre-wrap';
    document.body.appendChild(el);
  }
  const cfg = adCfg();
  const lines = Object.keys(ADS.status).map((k) => k + ': ' + ADS.status[k]);
  el.textContent =
    'ads: ' + (cfg ? 'on' : 'OFF (config.ads.enabled)') + '\n' + (lines.join('\n') || 'no tags injected yet');
}

/* A full-screen interstitial must not sit on top of a timeline. Only the
   vignette-shaped elements are hidden — the in-page banner is left alone. */
function hideAdOverlays() {
  if (!adCfg()) return;
  for (const sel of ['[class*="vignette"]', '[id*="vignette"]', '#onesignal-slidedown-container']) {
    try {
      document.querySelectorAll(sel).forEach((el) => {
        if (el.closest('.app') || el.closest('#home') || el.id === 'adStrip') return;
        el.style.display = 'none';
      });
    } catch (e) {}
  }
}

/* ------------------------------------------------------------------- boot *//* ------------------------------------------------------------------- boot *//* ------------------------------------------------------------------- boot */

function boot() {
  AI.load();
  LAYOUT.load();
  wireCropOverlay();

  // text editing survives panel re-renders
  document.addEventListener('input', (e) => {
    if (!e.target || e.target.id !== 'txtStr') return;
    const c = getClip(selectedId);
    if (!c || !c.text) return;
    c.text.str = e.target.value;
    renderTimeline();
    renderFrame(t);
  });
  document.addEventListener('change', (e) => {
    if (!e.target || e.target.id !== 'txtStr') return;
    const c = getClip(selectedId);
    if (!c || !c.text) return;
    c.text.str = e.target.value;
    pushHistory();
  });
  loadWatermark();
  PWA.init();
  REF.paint();
  REF.creditReferrer();
  REF.refresh().then(() => {
    const b = $('#btnInvite');
    if (b) b.addEventListener('click', () => REF.sheet());
  });
  const rw = $('#refClose');
  if (rw) rw.addEventListener('click', () => $('#refWrap').classList.remove('show'));
  setTimeout(initAds, 2500);
  if (isMobileLayout()) hostPanel();
  resizeCanvas();
  wire();
  renderAll();
  if ($('#projName')) $('#projName').value = state.name;
  $$('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === (LEFT_TABS.indexOf(b.dataset.tab) >= 0 ? leftTab : rightTab)));
  showHome();
  curSnap = snapshot();
  requestAnimationFrame(loop);
  if (!window.MediaRecorder) toast('Recording needs Chrome or Firefox');
  // offline install when hosted over http(s); harmless inside the APK
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

document.addEventListener('DOMContentLoaded', boot);
