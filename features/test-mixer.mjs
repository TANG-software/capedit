/* Vitar Edit — headless test for features/audio-mixer.js
 *
 *   node features/test-mixer.mjs
 *
 * Serves the module and a generated harness over plain node http on
 * 127.0.0.1, drives it in headless Chromium (puppeteer-core), and proves:
 *   1. renderOffline returns an AudioBuffer of the right length for a
 *      3-clip timeline
 *   2. ducking lowers music RMS under a voice clip and restores it after
 *   3. equal-power fades differ from linear fades
 *   4. a muted track renders silence
 *   5. (smoke) createMeter builds a canvas meter and dispose() is clean
 *
 * Audio is generated in the page from sine oscillators written sample by
 * sample — no media files, no network.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIXER_PATH = path.join(HERE, 'audio-mixer.js');
const CHROME = process.env.CHROME_PATH || '/usr/local/bin/chromium';

if (!fs.existsSync(MIXER_PATH)) {
  console.error('audio-mixer.js not found next to this test: ' + MIXER_PATH);
  process.exit(2);
}

/* ------------------------------------------------------------------ harness */

const HARNESS = `<!doctype html>
<html><head><meta charset="utf-8"><title>mixer test</title></head>
<body style="margin:0;background:#111">
<div id="meterHost" style="width:20px;height:120px"></div>
<script src="/audio-mixer.js"></script>
<script>
var SR = 44100;
var tmpCtx = null;
function audioCtxForBuffers() {
  if (!tmpCtx) tmpCtx = new OfflineAudioContext(1, 1, SR);
  return tmpCtx;
}
/* deterministic sine, 5 ms cosine edges so clip boundaries do not click */
function tone(seconds, freq, amp, sr) {
  sr = sr || SR;
  var n = Math.max(1, Math.round(seconds * sr));
  var b = audioCtxForBuffers().createBuffer(1, n, sr);
  var d = b.getChannelData(0);
  var edge = Math.round(0.005 * sr);
  for (var i = 0; i < n; i++) {
    var env = 1;
    if (i < edge) env = 0.5 - 0.5 * Math.cos(Math.PI * (i / edge));
    else if (i > n - edge) env = 0.5 - 0.5 * Math.cos(Math.PI * ((n - i) / edge));
    d[i] = amp * env * Math.sin(2 * Math.PI * freq * (i / sr));
  }
  return b;
}
function rms(buf, t0, t1, ch) {
  var sr = buf.sampleRate;
  var d = buf.getChannelData(ch || 0);
  var a = Math.max(0, Math.floor(t0 * sr));
  var b = Math.min(buf.length, Math.floor(t1 * sr));
  if (b <= a) return 0;
  var sum = 0;
  for (var i = a; i < b; i++) sum += d[i] * d[i];
  return Math.sqrt(sum / (b - a));
}
function peakAbs(buf, t0, t1, ch) {
  var sr = buf.sampleRate;
  var d = buf.getChannelData(ch || 0);
  var a = Math.max(0, Math.floor(t0 * sr));
  var b = Math.min(buf.length, Math.floor(t1 * sr));
  var p = 0;
  for (var i = a; i < b; i++) { var v = d[i] < 0 ? -d[i] : d[i]; if (v > p) p = v; }
  return p;
}
function close(a, b, tol) { return Math.abs(a - b) <= tol; }

function suite() {
  var out = [];

  function test(name, fn) {
    out.push({ name: name, fn: fn });
  }

  /* 1 ------------------------------------------------------------------ */
  test('renderOffline: 3-clip timeline has the right length', async function () {
    var clips = [
      { id: 'c1', trackId: 'A1', kind: 'audio', start: 0, dur: 1, inPoint: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, buffer: tone(1, 220, 0.5) },
      { id: 'c2', trackId: 'A1', kind: 'audio', start: 1, dur: 1, inPoint: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, buffer: tone(1, 330, 0.5) },
      { id: 'c3', trackId: 'A1', kind: 'audio', start: 2, dur: 1, inPoint: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, buffer: tone(1, 440, 0.5) }
    ];
    var tracks = [{ id: 'A1', gain: 1, mute: false }];
    var buf = await VitarMixer.renderOffline(clips, tracks, SR, 3);
    var expect = Math.ceil(3 * SR);
    var checks = {
      'is an AudioBuffer': !!(buf && typeof buf.getChannelData === 'function'),
      'length === 132300': buf.length === expect,
      'sampleRate === 44100': buf.sampleRate === SR,
      'stereo': buf.numberOfChannels === 2,
      'actually contains audio': rms(buf, 0.2, 2.8) > 0.05,
      'each clip is audible': rms(buf, 0.2, 0.8) > 0.05 && rms(buf, 1.2, 1.8) > 0.05 && rms(buf, 2.2, 2.8) > 0.05
    };
    return { checks: checks, metrics: { length: buf.length, expected: expect, sampleRate: buf.sampleRate, rms: +rms(buf, 0.2, 2.8).toFixed(4) } };
  });

  /* 2 ------------------------------------------------------------------ */
  test('ducking: music drops under voice, restores after', async function () {
    var music = { id: 'm1', trackId: 'A1', kind: 'audio', start: 0, dur: 3, inPoint: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, buffer: tone(3, 220, 0.5) };
    /* the voice clip is real (it defines the region) but its track is muted
       for this measurement so the RMS window sees the music alone */
    var voice = { id: 'v1', trackId: 'A2', kind: 'audio', start: 1, dur: 1, inPoint: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, buffer: tone(1, 660, 0.8) };
    var tracks = [{ id: 'A1', gain: 1, role: 'music' }, { id: 'A2', gain: 0, role: 'voice' }];
    var ducking = { musicTracks: ['A1'], voiceTracks: ['A2'], depth: 0.8, attack: 0.15, release: 0.25 };

    var plain = await VitarMixer.renderOffline([music, voice], tracks, SR, 3);
    var ducked = await VitarMixer.renderOffline([music, voice], tracks, SR, 3, { ducking: ducking });

    var before = rms(ducked, 0.2, 0.9);
    var during = rms(ducked, 1.3, 1.9);
    var after = rms(ducked, 2.4, 2.9);
    var plainBefore = rms(plain, 0.2, 0.9);

    /* control: with the voice audible, the ducked mix must still be quieter
       in the voice window than the unducked one */
    var tracks2 = [{ id: 'A1', gain: 1, role: 'music' }, { id: 'A2', gain: 1, role: 'voice' }];
    var plain2 = await VitarMixer.renderOffline([music, voice], tracks2, SR, 3);
    var ducked2 = await VitarMixer.renderOffline([music, voice], tracks2, SR, 3, { ducking: ducking });

    var checks = {
      'ducked < 50% of plain while voice plays': during < plainBefore * 0.5,
      'restored after voice ends (within 10%)': close(after, before, before * 0.1),
      'before region untouched': close(before, plainBefore, plainBefore * 0.02),
      'audible-voice mix also drops': rms(ducked2, 1.3, 1.9) < rms(plain2, 1.3, 1.9) * 0.9
    };
    return {
      checks: checks,
      metrics: {
        plainBefore: +plainBefore.toFixed(4), before: +before.toFixed(4),
        during: +during.toFixed(4), after: +after.toFixed(4),
        dropDb: +(20 * Math.log10(during / plainBefore)).toFixed(1),
        withVoicePlain: +rms(plain2, 1.3, 1.9).toFixed(4),
        withVoiceDucked: +rms(ducked2, 1.3, 1.9).toFixed(4)
      }
    };
  });

  /* 3 ------------------------------------------------------------------ */
  test('equal-power fade differs from linear fade', async function () {
    var base = { id: 'f1', trackId: 'A1', kind: 'audio', start: 0, dur: 1, inPoint: 0, speed: 1, volume: 1, fadeIn: 0.5, fadeOut: 0, buffer: tone(1, 300, 1) };
    var lin = Object.assign({}, base, { fadeCurve: 'linear' });
    var eqp = Object.assign({}, base, { fadeCurve: 'equalpower' });
    var tracks = [{ id: 'A1', gain: 1 }];
    var a = await VitarMixer.renderOffline([lin], tracks, SR, 1);
    var b = await VitarMixer.renderOffline([eqp], tracks, SR, 1);

    var linFade = rms(a, 0, 0.5);
    var eqpFade = rms(b, 0, 0.5);
    var linMid = peakAbs(a, 0.24, 0.26);
    var eqpMid = peakAbs(b, 0.24, 0.26);
    var tail = Math.abs(rms(a, 0.6, 0.95) - rms(b, 0.6, 0.95));

    var checks = {
      'equal-power fade is louder over the fade': eqpFade > linFade * 1.1,
      'midpoint gain sqrt(0.5) vs 0.5': eqpMid > linMid * 1.25,
      'after the fade the two are identical': tail < 0.005,
      'fade ends at full level': close(rms(b, 0.6, 0.95), 1 / Math.SQRT2, 0.02)
    };
    return {
      checks: checks,
      metrics: {
        linearRms: +linFade.toFixed(4), equalPowerRms: +eqpFade.toFixed(4),
        ratio: +(eqpFade / linFade).toFixed(3),
        linMidPeak: +linMid.toFixed(3), eqpMidPeak: +eqpMid.toFixed(3)
      }
    };
  });

  /* 4 ------------------------------------------------------------------ */
  test('muted track renders silence', async function () {
    var clip = { id: 'mute1', trackId: 'A1', kind: 'audio', start: 0, dur: 2, inPoint: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0, buffer: tone(2, 220, 0.9) };
    var loud = await VitarMixer.renderOffline([clip], [{ id: 'A1', gain: 1 }], SR, 2);
    var silent = await VitarMixer.renderOffline([clip], [{ id: 'A1', gain: 1, mute: true }], SR, 2);
    var silentPeak = Math.max(peakAbs(silent, 0, 2, 0), peakAbs(silent, 0, 2, 1));
    var checks = {
      'unmuted reference is loud': rms(loud, 0.2, 1.8) > 0.3,
      'muted peak is zero': silentPeak < 1e-6,
      'muted RMS is zero': rms(silent, 0, 2) < 1e-6,
      'muted length still correct': silent.length === Math.ceil(2 * SR)
    };
    return { checks: checks, metrics: { referenceRms: +rms(loud, 0.2, 1.8).toFixed(4), mutedPeak: silentPeak } };
  });

  /* 5 ------------------------------------------------------------------ */
  test('meter builds into a DOM element and disposes', async function () {
    var AC = window.AudioContext || window.webkitAudioContext;
    var ctx = new AC();
    var g = ctx.createGain();
    g.gain.value = 0.5;
    g.connect(ctx.destination);
    var host = document.getElementById('meterHost');
    var m = VitarMixer.createMeter(ctx, g, host, { width: 12, height: 100 });
    await new Promise(function (r) { setTimeout(r, 120); });
    var level = m.level();
    var hasCanvas = !!(m.canvas && m.canvas.parentNode === host);
    m.dispose();
    var removed = !document.querySelector('#meterHost canvas');
    try { ctx.close(); } catch (e) {}
    var checks = {
      'meter object returned': !!m && !!m.analyser,
      'canvas mounted in the host': hasCanvas,
      'reads a level': typeof level.db === 'number' && isFinite(level.db),
      'dispose removes the canvas': removed
    };
    return { checks: checks, metrics: { db: +level.db.toFixed(1), peak: +level.peak.toFixed(3) } };
  });

  /* 6 ------------------------------------------------------------------ */
  test('build(): live path routes an existing node through track gain', async function () {
    var ctx = new OfflineAudioContext(2, Math.ceil(1 * SR), SR);
    var osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = 220;
    osc.start(0);
    var clip = { id: 'live1', trackId: 'A1', kind: 'video', start: 0, dur: 1, inPoint: 0, speed: 1, volume: 1, fadeIn: 0.2, fadeOut: 0, node: osc };
    var mixer = VitarMixer.build(ctx, [clip], [{ id: 'A1', gain: 1 }]);
    var apiOk = !!(mixer.master && mixer.nodes.live1 && typeof mixer.setTrackGain === 'function' &&
      typeof mixer.setClipGain === 'function' && typeof mixer.dispose === 'function');
    var buf = await ctx.startRendering();
    mixer.dispose();

    var ctx2 = new OfflineAudioContext(2, Math.ceil(1 * SR), SR);
    var osc2 = ctx2.createOscillator();
    osc2.frequency.value = 220;
    osc2.start(0);
    var m2 = VitarMixer.build(ctx2, [Object.assign({}, clip, { id: 'live2', fadeIn: 0, node: osc2 })], [{ id: 'A1', gain: 1 }]);
    m2.setTrackGain('A1', 0, false);
    var mutedBuf = await ctx2.startRendering();
    m2.dispose();

    var checks = {
      'returns master/nodes/setters/dispose': apiOk,
      'live node is audible': rms(buf, 0.5, 0.9) > 0.3,
      'fadeIn is applied on the live path': rms(buf, 0, 0.05) < rms(buf, 0.5, 0.9) * 0.5,
      'setTrackGain(0) silences the track': rms(mutedBuf, 0.3, 0.9) < 0.01,
      'dispose is idempotent': (function () { try { mixer.dispose(); m2.dispose(); return true; } catch (e) { return false; } })()
    };
    return { checks: checks, metrics: { liveRms: +rms(buf, 0.5, 0.9).toFixed(4), fadedRms: +rms(buf, 0, 0.05).toFixed(4), mutedRms: +rms(mutedBuf, 0.3, 0.9).toFixed(4) } };
  });

  return out;
}

window.runTests = async function () {
  var results = [];
  var tests = suite();
  for (var i = 0; i < tests.length; i++) {
    var t = tests[i];
    var rec = { name: t.name, ok: false, checks: {}, metrics: {}, error: null };
    try {
      var r = await t.fn();
      rec.checks = r.checks || {};
      rec.metrics = r.metrics || {};
      var keys = Object.keys(rec.checks);
      rec.ok = keys.length > 0 && keys.every(function (k) { return rec.checks[k] === true; });
    } catch (e) {
      rec.error = (e && e.stack ? e.stack : String(e));
    }
    results.push(rec);
  }
  return results;
};
</script>
</body></html>`;

/* -------------------------------------------------------------------- server */

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = (req.url || '/').split('?')[0];
      if (url === '/' || url === '/harness.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(HARNESS);
        return;
      }
      if (url === '/audio-mixer.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        res.end(fs.readFileSync(MIXER_PATH));
        return;
      }
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

/* ---------------------------------------------------------------------- main */

const server = await startServer();
const port = server.address().port;
const origin = `http://127.0.0.1:${port}`;
console.log(`[test] serving ${path.basename(MIXER_PATH)} on ${origin}`);

let browser = null;
let failures = 0;
let total = 0;

try {
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  page.on('console', (m) => {
    if (m.type() === 'error') pageErrors.push('console: ' + m.text());
  });

  await page.goto(`${origin}/harness.html`, { waitUntil: 'load', timeout: 20000 });

  const hasMixer = await page.evaluate(() => typeof window.VitarMixer === 'object' && typeof window.VitarMixer.renderOffline === 'function');
  if (!hasMixer) throw new Error('window.VitarMixer did not load from audio-mixer.js');

  const results = await page.evaluate(async () => await window.runTests());

  console.log('');
  for (const r of results) {
    total++;
    if (!r.ok) failures++;
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}`);
    for (const [k, v] of Object.entries(r.checks)) console.log(`        ${v ? 'ok  ' : 'BAD '} ${k}`);
    if (Object.keys(r.metrics).length) console.log(`        { ${Object.entries(r.metrics).map(([k, v]) => `${k}: ${v}`).join(', ')} }`);
    if (r.error) console.log(`        error: ${r.error.split('\n')[0]}`);
  }

  if (pageErrors.length) {
    console.log('\nPage errors:');
    for (const e of pageErrors) console.log('  - ' + e);
  }

  console.log(`\n${total - failures}/${total} tests passed`);
  if (failures || pageErrors.length) failures = failures || 1;
} catch (err) {
  console.error('\n[test] harness failed:', err && err.stack ? err.stack : err);
  failures = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.close();
}

process.exit(failures ? 1 : 0);
