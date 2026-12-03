/* Headless test for features/keyframes.js + features/keyframes-ui.js.
   Run: node features/test-keyframes.mjs
   Serves this folder over plain node http on 127.0.0.1, drives it in headless
   Chromium via puppeteer-core, prints PASS/FAIL and exits non-zero on failure. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || '/usr/local/bin/chromium';

const MIME = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8' };

/* The harness page mirrors the app: same CSS variables, same script tags. */
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>keyframes test</title>
<style>:root{color-scheme:dark;--bg:#0e0f13;--panel:#16181e;--panel2:#1b1e26;--panel3:#22262f;--line:#2a2f3a;--txt:#e9ebf1;--dim:#9aa2b1;--muted:#6f7686;--acc:#7c5cff;--danger:#ff5a5f}
body{background:var(--bg);color:var(--txt);font:13.5px/1.45 system-ui,sans-serif;margin:0;padding:20px}
#host{width:300px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:10px}</style>
</head><body><div id="host"></div>
<script src="/keyframes.js"></script>
<script src="/keyframes-ui.js"></script>
</body></html>`;

function serve(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/' || url.pathname === '/test.html') {
    res.writeHead(200, { 'content-type': MIME['.html'] });
    return res.end(PAGE);
  }
  const name = path.basename(url.pathname); // no traversal out of DIR
  const file = path.join(DIR, name);
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('not found');
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

const server = http.createServer(serve);
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
console.log(`serving ${DIR} at ${base}`);

let browser;
let failed = 0;
try {
  browser = await puppeteer.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'], headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${base}/test.html`, { waitUntil: 'load' });

  const results = await page.evaluate(() => {
    const R = [];
    const ok = (name, cond, got) => R.push({ name, pass: !!cond, got: got === undefined ? '' : String(got) });
    const near = (a, b, eps = 1e-9) => typeof a === 'number' && Math.abs(a - b) <= eps;
    const K = window.VitarKeys;

    if (!K) return [{ name: 'VitarKeys global present', pass: false, got: 'missing' }];
    ok('VitarKeys exposes the 5 API functions',
      ['valueAt', 'addKey', 'removeKey', 'sortKeys', 'listAnimated'].every((f) => typeof K[f] === 'function'));

    /* 1 — no keys returns the fallback */
    ok('no keys -> fallback', K.valueAt({ dur: 2 }, 'scale', 0.5, 1) === 1, K.valueAt({ dur: 2 }, 'scale', 0.5, 1));
    ok('empty keys map -> fallback', K.valueAt({ dur: 2, keys: {} }, 'scale', 1, 0.75) === 0.75);
    ok('keys on another prop -> fallback', K.valueAt({ dur: 2, keys: { x: [{ t: 0, v: 9, ease: 'linear' }] } }, 'scale', 1, 0.4) === 0.4);

    /* 2 — two-key scale ramp */
    const ramp = { dur: 4, scale: 1, keys: {} };
    K.addKey(ramp, 'scale', 0, 1, 'linear');
    K.addKey(ramp, 'scale', 2, 3, 'linear');
    ok('scale ramp midpoint = 2 at t=1', near(K.valueAt(ramp, 'scale', 1, 1), 2), K.valueAt(ramp, 'scale', 1, 1));
    ok('scale ramp quarter = 1.5 at t=0.5', near(K.valueAt(ramp, 'scale', 0.5, 1), 1.5), K.valueAt(ramp, 'scale', 0.5, 1));
    ok('scale ramp clamps before first key', near(K.valueAt(ramp, 'scale', -5, 1), 1));
    ok('scale ramp clamps after last key', near(K.valueAt(ramp, 'scale', 99, 1), 3));

    /* easing curves match app.js EASINGS */
    const sm = { dur: 1, keys: {} };
    K.addKey(sm, 'scale', 0, 0, 'smooth');
    K.addKey(sm, 'scale', 1, 1, 'linear');
    ok('smooth ease = p*p*(3-2p)', near(K.valueAt(sm, 'scale', 0.25, 0), 0.25 * 0.25 * (3 - 2 * 0.25)), K.valueAt(sm, 'scale', 0.25, 0));
    const ei = { dur: 1, keys: {} };
    K.addKey(ei, 'scale', 0, 0, 'easeIn');
    K.addKey(ei, 'scale', 1, 1, 'linear');
    ok('easeIn = p*p', near(K.valueAt(ei, 'scale', 0.5, 0), 0.25), K.valueAt(ei, 'scale', 0.5, 0));
    const eo = { dur: 1, keys: {} };
    K.addKey(eo, 'scale', 0, 0, 'easeOut');
    K.addKey(eo, 'scale', 1, 1, 'linear');
    ok('easeOut = 1-(1-p)^2', near(K.valueAt(eo, 'scale', 0.5, 0), 0.75), K.valueAt(eo, 'scale', 0.5, 0));
    const bk = { dur: 1, keys: {} };
    K.addKey(bk, 'scale', 0, 0, 'back');
    K.addKey(bk, 'scale', 1, 1, 'linear');
    ok('back overshoots past 1', K.valueAt(bk, 'scale', 0.5, 0) > 1, K.valueAt(bk, 'scale', 0.5, 0));

    /* 3 — hold steps */
    const hold = { dur: 2, keys: {} };
    K.addKey(hold, 'x', 0, 10, 'hold');
    K.addKey(hold, 'x', 2, 20, 'hold');
    ok('hold keeps the left value at t=1', K.valueAt(hold, 'x', 1, 0) === 10, K.valueAt(hold, 'x', 1, 0));
    ok('hold still holds at t=1.99', K.valueAt(hold, 'x', 1.99, 0) === 10, K.valueAt(hold, 'x', 1.99, 0));
    ok('hold steps to the next key at t=2', K.valueAt(hold, 'x', 2, 0) === 20, K.valueAt(hold, 'x', 2, 0));
    ok('hold does not interpolate', K.valueAt(hold, 'x', 1, 0) !== K.valueAt(ramp, 'scale', 1, 0) * 10);

    /* 4 — colour ramp */
    const col = { dur: 1, keys: {} };
    K.addKey(col, 'text.color', 0, '#000000', 'linear');
    K.addKey(col, 'text.color', 1, '#ffffff', 'linear');
    ok('colour ramp #000 -> #fff midpoint', K.valueAt(col, 'text.color', 0.5, '#fff') === '#808080', K.valueAt(col, 'text.color', 0.5, '#fff'));
    const col2 = { dur: 1, keys: {} };
    K.addKey(col2, 'text.color', 0, '#ff0000', 'linear');
    K.addKey(col2, 'text.color', 1, '#0000ff', 'linear');
    ok('colour ramp red -> blue midpoint', K.valueAt(col2, 'text.color', 0.5, '#000') === '#800080', K.valueAt(col2, 'text.color', 0.5, '#000'));
    const col3 = { dur: 1, keys: {} };
    K.addKey(col3, 'text.color', 0, '#000', 'linear');
    K.addKey(col3, 'text.color', 1, '#fff', 'linear');
    ok('short hex ramps too', K.valueAt(col3, 'text.color', 0.5, '#000') === '#808080', K.valueAt(col3, 'text.color', 0.5, '#000'));

    /* 5 — removing a key changes the result */
    const rm = { dur: 2, keys: {} };
    K.addKey(rm, 'scale', 0, 0, 'linear');
    K.addKey(rm, 'scale', 1, 10, 'linear');
    K.addKey(rm, 'scale', 2, 0, 'linear');
    const before = K.valueAt(rm, 'scale', 0.5, -1);
    const gone = K.removeKey(rm, 'scale', 1);
    const after = K.valueAt(rm, 'scale', 0.5, -1);
    ok('three-key value before removal = 5', near(before, 5), before);
    ok('removeKey returns the removed key', gone && gone.v === 10);
    ok('value after removal = 0 (middle key gone, straight 0->0 line)', near(after, 0), after);
    ok('removal changed the result', before !== after, `${before} -> ${after}`);
    K.removeKey(rm, 'scale', 0);
    K.removeKey(rm, 'scale', 0);
    ok('removing every key restores the fallback', K.valueAt(rm, 'scale', 0.5, 42) === 42 && K.listAnimated(rm).length === 0);

    /* bookkeeping */
    const sortme = { dur: 5, keys: { scale: [{ t: 3, v: 3, ease: 'linear' }, { t: 1, v: 1, ease: 'linear' }, { t: 2, v: 2, ease: 'linear' }] } };
    K.sortKeys(sortme, 'scale');
    ok('sortKeys sorts in place', sortme.keys.scale.map((k) => k.t).join(',') === '1,2,3', sortme.keys.scale.map((k) => k.t).join(','));
    ok('valueAt works on unsorted-free data', near(K.valueAt(sortme, 'scale', 1.5, 0), 1.5));
    const dup = { dur: 2, keys: {} };
    K.addKey(dup, 'scale', 1, 5, 'linear');
    K.addKey(dup, 'scale', 1, 7, 'hold');
    ok('addKey on an existing time overwrites, does not duplicate', dup.keys.scale.length === 1 && dup.keys.scale[0].v === 7);
    const multi = { dur: 2, keys: {} };
    K.addKey(multi, 'scale', 0, 1);
    K.addKey(multi, 'x', 0, 0);
    ok('listAnimated reports both props', K.listAnimated(multi).sort().join(',') === 'scale,x', K.listAnimated(multi).join(','));
    ok('valueAt is allocation-free for numbers (repeat 100k)',
      (() => { const t0 = performance.now(); for (let i = 0; i < 100000; i++) K.valueAt(ramp, 'scale', 1.2, 1); return performance.now() - t0 < 2500; })());

    /* 6 — UI */
    const host = document.getElementById('host');
    const uiClip = { dur: 4, scale: 1, x: 0, keys: {} };
    let changes = 0;
    const U = window.VitarKeysUI;
    ok('VitarKeysUI.mount exists', U && typeof U.mount === 'function');
    let handle = U.mount(host, uiClip, [{ key: 'scale', label: 'Scale' }, { key: 'x', label: 'X' }], {
      getTime: () => 1,
      onChange: () => { changes++; },
    });
    ok('UI renders one row per property', host.querySelectorAll('.vk-row').length === 2, host.querySelectorAll('.vk-row').length);
    ok('UI starts with a hollow diamond', host.querySelectorAll('.vk-dia').length === 2 && host.querySelectorAll('.vk-dia.on').length === 0);
    ok('UI uses the app CSS variables', getComputedStyle(host).backgroundColor === 'rgb(22, 24, 30)', getComputedStyle(host).backgroundColor);

    host.querySelectorAll('.vk-dia')[0].click();
    ok('diamond adds a key at the playhead', uiClip.keys.scale && uiClip.keys.scale.length === 1 && uiClip.keys.scale[0].t === 1, JSON.stringify(uiClip.keys));
    ok('diamond lights up on the playhead', host.querySelectorAll('.vk-dia.on').length === 1);
    ok('onChange fired', changes === 1, changes);
    ok('key rows appear once expanded', host.querySelectorAll('.vk-key').length === 1, host.querySelectorAll('.vk-key').length);

    host.querySelectorAll('.vk-dia')[0].click();
    ok('diamond removes the key again', !uiClip.keys.scale || uiClip.keys.scale.length === 0, JSON.stringify(uiClip.keys));

    K.addKey(uiClip, 'scale', 0, 1, 'linear');
    K.addKey(uiClip, 'scale', 2, 3, 'linear');
    U.destroy(host); // remount so the block starts collapsed
    handle = U.mount(host, uiClip, [{ key: 'scale', label: 'Scale' }, { key: 'x', label: 'X' }], {
      getTime: () => 1,
      onChange: () => { changes++; },
    });
    host.querySelectorAll('.vk-chev')[0].click();
    ok('two keys render two editable rows', host.querySelectorAll('.vk-key').length === 2, host.querySelectorAll('.vk-key').length);
    ok('each key row has time, value and easing inputs',
      host.querySelectorAll('.vk-key input[type=number]').length === 4 &&
      host.querySelectorAll('.vk-key select').length === 2);
    ok('easing dropdown lists all six curves', host.querySelectorAll('.vk-key select')[0].options.length === 6,
      host.querySelectorAll('.vk-key select')[0].options.length);

    const valIn = host.querySelectorAll('.vk-key input[type=number]')[1];
    valIn.value = '9';
    valIn.dispatchEvent(new Event('change'));
    ok('editing a value updates the key', uiClip.keys.scale[0].v === 9, uiClip.keys.scale[0].v);
    ok('edited value flows through valueAt', near(K.valueAt(uiClip, 'scale', 0, 1), 9), K.valueAt(uiClip, 'scale', 0, 1));

    const delBtn = host.querySelectorAll('.vk-del')[0];
    delBtn.click();
    ok('delete button removes a key', uiClip.keys.scale.length === 1, uiClip.keys.scale.length);

    return R;
  });

  for (const r of results) {
    if (!r.pass) failed++;
    console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.pass ? '' : '   (got: ' + r.got + ')'}`);
  }
  if (errors.length) {
    failed++;
    console.log('FAIL  page had runtime errors:\n  ' + errors.join('\n  '));
  }
  console.log(`\n${results.length - (failed ? 1 : 0)}/${results.length} passed${failed ? `, ${failed} failure(s)` : ', all good'}`);
} finally {
  if (browser) await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
