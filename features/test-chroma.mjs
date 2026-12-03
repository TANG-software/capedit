/* =====================================================================
   features/test-chroma.mjs
   Headless proof for features/chroma.js.

   Serves the repo root over plain node http on 127.0.0.1, loads the module
   in headless Chromium (SwiftShader WebGL2), and asserts:

     1. WebGL2 initialises — or the CPU fallback engages, never a throw.
     2. A synthetic green background becomes transparent (alpha < 20) while
        the subject in front of it stays opaque (alpha > 200).
     3. Mask shapes (rect / ellipse / poly, invert, feather) clip correctly.
     4. The CPU path agrees with the WebGL2 path.
     5. A missing WebGL2 context at runtime degrades to CPU instead of
        throwing.

   Run:  node features/test-chroma.mjs
   Exit code 0 = all checks passed.
   ===================================================================== */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const CHROMIUM = '/usr/local/bin/chromium';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const HARNESS = `<!doctype html>
<meta charset="utf-8">
<title>chroma harness</title>
<style>body{margin:0;background:#111;color:#eee;font:14px system-ui}</style>
<script src="/features/chroma.js"></script>
<body>harness</body>`;

/* ------------------------------------------------------------ the tests
   This function is stringified and run inside the page. */
function pageTests() {
  const out = [];
  const chk = (name, ok, info) => out.push({ name, ok: !!ok, info: info === undefined ? '' : String(info) });
  const f2 = (n) => Math.round(n * 100) / 100;

  /* ---------- synthetic source: green screen + subject ---------- */
  function makeSource() {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 240;
    const g = c.getContext('2d');
    g.fillStyle = '#00ff00';
    g.fillRect(0, 0, 320, 240);
    // subject spans x 80..240, y 80..160 — straddles the vertical centre line
    g.fillStyle = '#e01010';
    g.fillRect(80, 80, 160, 80);
    return c;
  }
  /* green-tinted "skin" so spill suppression has something to act on */
  function makeSpillSource() {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 240;
    const g = c.getContext('2d');
    g.fillStyle = '#00ff00';
    g.fillRect(0, 0, 320, 240);
    g.fillStyle = 'rgb(200,230,190)';
    g.fillRect(80, 80, 160, 80);
    return c;
  }

  const probeCv = document.createElement('canvas');
  function px(cv, x, y) {
    if (probeCv.width !== cv.width || probeCv.height !== cv.height) {
      probeCv.width = cv.width;
      probeCv.height = cv.height;
    }
    const g = probeCv.getContext('2d', { willReadFrequently: true });
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, probeCv.width, probeCv.height);
    g.drawImage(cv, 0, 0);
    const d = g.getImageData(x, y, 1, 1).data;
    return { r: d[0], g: d[1], b: d[2], a: d[3] };
  }

  /* A backdrop the way a real one is lit: bright at the top, falling off to
     40% at the bottom, plus sensor noise. Raw CbCr distance keys the dark half
     as opaque, so this is the check that catches a luma-blind keyer. */
  function makeUnevenSource() {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 240;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 240);
    grad.addColorStop(0, '#00ff00');
    grad.addColorStop(0.5, '#00b000');
    grad.addColorStop(1, '#006600');
    g.fillStyle = grad;
    g.fillRect(0, 0, 320, 240);
    const id = g.getImageData(0, 0, 320, 240);
    const d = id.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * 18;
      d[i] += n * 0.4;
      d[i + 1] += n;
      d[i + 2] += n * 0.4;
    }
    g.putImageData(id, 0, 0);
    g.fillStyle = '#e01010';
    g.fillRect(80, 80, 160, 80);
    return c;
  }

  const SRC = makeSource();
  const KEY = { color: '#00ff00', similarity: 0.35, smoothness: 0.08, spill: 0.6 };

  function opts(extra) {
    const o = {
      source: SRC,
      width: 320,
      height: 240,
      key: Object.assign({}, KEY),
      mask: { type: 'none' }
    };
    if (extra) {
      for (const k of Object.keys(extra)) {
        if (k === 'key' || k === 'mask') o[k] = Object.assign({}, o[k], extra[k]);
        else o[k] = extra[k];
      }
    }
    return o;
  }

  /* ---------- 1. backend selection ---------- */
  const rawGL = (() => {
    try {
      return !!document.createElement('canvas').getContext('webgl2');
    } catch (e) {
      return false;
    }
  })();
  chk('browser reports WebGL2', true, rawGL ? 'available' : 'absent (CPU path expected)');

  const shared = VitarChroma;
  chk('module exposes the API', typeof shared.apply === 'function' && typeof shared.createGL === 'function' &&
    typeof shared.destroy === 'function', 'apply/createGL/destroy');
  chk('backend resolved', shared.path === 'webgl2' || shared.path === 'cpu', 'path=' + shared.path);
  if (rawGL) chk('WebGL2 initialises when the browser has it', shared.path === 'webgl2', 'path=' + shared.path);

  /* ---------- 2. keying on both paths ---------- */
  function runSuite(inst, label) {
    const tag = label + ' · ';
    const res = (cv) => cv && cv.getContext && cv.width > 0;

    // -- key only
    let cv = inst.apply(opts());
    chk(tag + 'apply returns a canvas', res(cv), cv && cv.width + 'x' + cv.height);

    const bg = [px(cv, 10, 10), px(cv, 300, 20), px(cv, 20, 220), px(cv, 300, 220)];
    chk(tag + 'green background is transparent (alpha < 20)',
      bg.every((p) => p.a < 20), 'alpha=' + bg.map((p) => p.a).join(','));
    const subj = [px(cv, 100, 120), px(cv, 160, 120), px(cv, 220, 120), px(cv, 100, 90)];
    chk(tag + 'subject stays opaque (alpha > 200)',
      subj.every((p) => p.a > 200), 'alpha=' + subj.map((p) => p.a).join(','));
    const sc = px(cv, 100, 120);
    chk(tag + 'subject colour survives the key', sc.r > 150 && sc.g < 100, 'rgb=' + [sc.r, sc.g, sc.b].join(','));

    // -- uneven lighting: a backdrop that falls off to 40% must still key out
    {
      const unev = makeUnevenSource();
      const u = inst.apply(opts({ source: unev }));
      const top = px(u, 10, 8).a;
      const mid = px(u, 300, 120).a;
      const bot = px(u, 10, 232).a;
      const us = px(u, 160, 120).a;
      chk(tag + 'uneven / shadowed backdrop still keys out',
        top < 20 && mid < 20 && bot < 20,
        'top=' + top + ' mid=' + mid + ' bottom=' + bot);
      chk(tag + 'subject survives uneven lighting', us > 200, 'subject alpha=' + us);
    }

    // -- spill suppression
    const sp0 = px(inst.apply(opts({ source: makeSpillSource(), key: { spill: 0 } })), 160, 120);
    const sp1 = px(inst.apply(opts({ source: makeSpillSource(), key: { spill: 1 } })), 160, 120);
    chk(tag + 'spill suppression lowers the key channel',
      sp1.a > 200 && sp1.g < sp0.g - 10, 'g ' + sp0.g + ' -> ' + sp1.g);

    // -- rect mask, left half only
    cv = inst.apply(opts({ mask: { type: 'rect', points: [[0, 0], [0.5, 1]] } }));
    let L = px(cv, 100, 120), R = px(cv, 220, 120);
    chk(tag + 'rect mask keeps the inside', L.a > 200, 'left alpha=' + L.a);
    chk(tag + 'rect mask clips the outside', R.a < 20, 'right alpha=' + R.a);

    // -- rect mask inverted
    cv = inst.apply(opts({ mask: { type: 'rect', points: [[0, 0], [0.5, 1]], invert: true } }));
    L = px(cv, 100, 120);
    R = px(cv, 220, 120);
    chk(tag + 'inverted mask swaps inside/outside', L.a < 20 && R.a > 200, 'left=' + L.a + ' right=' + R.a);

    // -- ellipse around the left third of the subject
    cv = inst.apply(opts({ mask: { type: 'ellipse', points: [[0.25, 0.5], [0.12, 0.15]] } }));
    L = px(cv, 100, 120);
    R = px(cv, 220, 120);
    chk(tag + 'ellipse mask keeps its centre', L.a > 200, 'inside alpha=' + L.a);
    chk(tag + 'ellipse mask clips its outside', R.a < 20, 'outside alpha=' + R.a);

    // -- polygon covering the right half
    cv = inst.apply(opts({
      mask: { type: 'poly', points: [[0.5, 0.05], [0.95, 0.05], [0.95, 0.95], [0.5, 0.95]] }
    }));
    L = px(cv, 100, 120);
    R = px(cv, 220, 120);
    chk(tag + 'poly mask keeps its interior', R.a > 200, 'inside alpha=' + R.a);
    chk(tag + 'poly mask clips outside the polygon', L.a < 20, 'outside alpha=' + L.a);

    // -- winding direction must not matter
    cv = inst.apply(opts({
      mask: { type: 'poly', points: [[0.5, 0.95], [0.95, 0.95], [0.95, 0.05], [0.5, 0.05]] }
    }));
    chk(tag + 'poly winding is irrelevant',
      px(cv, 220, 120).a > 200 && px(cv, 100, 120).a < 20,
      'inside=' + px(cv, 220, 120).a + ' outside=' + px(cv, 100, 120).a);

    // -- concave (L-shaped) polygon with a notch at x 0.70..0.90, y 0.40..0.60
    cv = inst.apply(opts({
      mask: {
        type: 'poly',
        points: [[0.5, 0], [0.9, 0], [0.9, 0.4], [0.7, 0.4], [0.7, 0.6], [0.9, 0.6], [0.9, 1], [0.5, 1]]
      }
    }));
    chk(tag + 'concave poly respects its notch',
      px(cv, 220, 120).a > 200 && px(cv, 230, 120).a < 20,
      'solid=' + px(cv, 220, 120).a + ' notch=' + px(cv, 230, 120).a);

    // -- feather gives a soft edge instead of a hard step
    cv = inst.apply(opts({ mask: { type: 'rect', points: [[0.5, 0], [1, 1]], feather: 0.2 } }));
    const edge = px(cv, 160, 120).a;
    const far = px(cv, 220, 120).a;
    chk(tag + 'feather softens the mask edge', edge > 20 && edge < 235 && far > 200,
      'edge=' + edge + ' far=' + far);

    // -- crop composition: key only the left 160px of the source
    cv = inst.apply(opts({ src: { x: 0, y: 0, w: 160, h: 240 }, width: 160, height: 240 }));
    const cBg = px(cv, 10, 120).a;      // still background
    const cSubj = px(cv, 140, 120).a;   // subject, now near the right edge
    chk(tag + 'src sub-rect keys the cropped region', cBg < 20 && cSubj > 200,
      'bg=' + cBg + ' subject=' + cSubj);

    // -- nothing throws, always drawable
    let threw = '';
    try {
      // the instance reuses one canvas, so read each width before the next call
      const a1 = inst.apply({});
      const w1 = a1 && a1.width;
      const a2 = inst.apply({ source: null, width: 32, height: 32 });
      const w2 = a2 && a2.width;
      const a3 = inst.apply(opts({ key: { color: 'not-a-colour', similarity: 9, smoothness: -3 } }));
      const w3 = a3 && a3.width;
      chk(tag + 'never throws on bad input',
        w1 > 0 && w2 === 32 && w3 === 320,
        [w1, w2, w3].join('/'));
    } catch (e) {
      threw = e.message;
      chk(tag + 'never throws on bad input', false, threw);
    }

    // -- timing
    const t0 = performance.now();
    for (let i = 0; i < 12; i++) inst.apply(opts());
    const ms = (performance.now() - t0) / 12;
    chk(tag + 'frame cost recorded', true, f2(ms) + ' ms/frame @320x240');

    return res;
  }

  const glInst = VitarChroma.createGL();
  const cpuInst = VitarChroma.createCPU();
  chk('createGL() returns a usable instance', !!glInst && typeof glInst.apply === 'function',
    'path=' + glInst.path + ' ok=' + glInst.ok);
  chk('createCPU() forces the CPU path', cpuInst.path === 'cpu', 'path=' + cpuInst.path);

  runSuite(glInst, 'GL');
  runSuite(cpuInst, 'CPU');

  /* ---------- 4. the two paths agree ---------- */
  {
    const a = glInst.apply(opts({ mask: { type: 'ellipse', points: [[0.5, 0.5], [0.3, 0.35]], feather: 0.1 } }));
    const b = cpuInst.apply(opts({ mask: { type: 'ellipse', points: [[0.5, 0.5], [0.3, 0.35]], feather: 0.1 } }));
    let worst = 0;
    for (const [x, y] of [[10, 10], [80, 80], [100, 120], [160, 120], [220, 120], [300, 60], [160, 30], [160, 200]]) {
      worst = Math.max(worst, Math.abs(px(a, x, y).a - px(b, x, y).a));
    }
    chk('GL and CPU alpha agree', worst <= 12, 'max alpha delta=' + worst);
  }

  /* ---------- 5. WebGL2 vanishing at runtime ---------- */
  {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      if (type === 'webgl2' || type === 'webgl') return null;
      return orig.call(this, type, ...rest);
    };
    try {
      const degraded = VitarChroma.createGL();
      chk('no WebGL2 -> createGL() still returns an instance', !!degraded && typeof degraded.apply === 'function',
        degraded ? 'path=' + degraded.path : 'null');
      chk('no WebGL2 -> CPU fallback engages', degraded.path === 'cpu' && degraded.ok === false,
        'path=' + degraded.path + ' ok=' + degraded.ok);
      const cv = degraded.apply(opts());
      const bg = px(cv, 10, 10).a;
      const subj = px(cv, 160, 120).a;
      chk('CPU fallback still keys correctly', bg < 20 && subj > 200, 'bg=' + bg + ' subject=' + subj);
    } finally {
      HTMLCanvasElement.prototype.getContext = orig;
    }
  }

  /* ---------- 6. destroy is safe and recoverable ---------- */
  {
    const tmp = VitarChroma.createGL();
    tmp.apply(opts());
    tmp.destroy();
    let ok = false;
    try {
      ok = tmp.apply(opts()) && tmp.canvas.width > 0;
    } catch (e) {
      ok = false;
    }
    chk('apply after destroy still returns a canvas', !!ok, 'width=' + tmp.canvas.width);
    VitarChroma.destroy(); // shared instance teardown
    const after = VitarChroma.apply(opts());
    chk('shared apply recreates itself after destroy', !!after && after.width === 320,
      'width=' + (after && after.width) + ' path=' + VitarChroma.path);
  }

  return { path: VitarChroma.path, webgl2: rawGL, checks: out };
}

/* ------------------------------------------------------------- server */

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent((req.url || '/').split('?')[0]);
      if (url === '/' || url === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(HARNESS);
        return;
      }
      const file = path.join(ROOT, url);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found');
        return;
      }
      const type = file.endsWith('.js') || file.endsWith('.mjs') ? 'text/javascript'
        : file.endsWith('.css') ? 'text/css'
          : file.endsWith('.html') ? 'text/html'
            : 'application/octet-stream';
      res.writeHead(200, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

/* --------------------------------------------------------------- main */

let browser = null;
let server = null;
let failed = 0;
let passed = 0;

function report(checks) {
  for (const c of checks) {
    if (c.ok) {
      passed++;
      console.log('  PASS  ' + c.name + (c.info ? '   [' + c.info + ']' : ''));
    } else {
      failed++;
      console.log('  FAIL  ' + c.name + (c.info ? '   [' + c.info + ']' : ''));
    }
  }
}

try {
  const s = await serve();
  server = s.server;

  browser = await puppeteer.launch({
    executablePath: CHROMIUM,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=swiftshader',
      '--enable-unsafe-swiftshader'
    ]
  });

  const page = await browser.newPage();
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push('console: ' + m.text());
  });

  await page.goto('http://127.0.0.1:' + s.port + '/', { waitUntil: 'load' });
  await page.waitForFunction('typeof window.VitarChroma === "object"', { timeout: 10000 });

  console.log('\nchroma.js headless test — synthetic green screen 320x240\n');
  const result = await page.evaluate(pageTests);

  console.log('backend: ' + result.path + '   (browser WebGL2: ' + (result.webgl2 ? 'yes' : 'no') + ')\n');
  report(result.checks);

  if (consoleErrors.length) {
    failed++;
    console.log('\n  FAIL  page had errors:');
    for (const e of consoleErrors) console.log('        ' + e);
  }

  console.log('\n' + passed + ' passed, ' + failed + ' failed\n');
  if (failed) process.exitCode = 1;
} catch (err) {
  console.error('\nharness error: ' + (err && err.stack ? err.stack : err) + '\n');
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  if (server) server.close();
}
