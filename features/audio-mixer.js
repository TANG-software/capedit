/* Vitar Edit — audio mixer (roadmap §4)
   Plain vanilla JS, no build step, one global: window.VitarMixer.

   Additive and optional: nothing here runs until a caller invokes it, and
   nothing in app.js changes if nobody does.

   Graph shape, per clip:
     [source] -> env (volume + fade curve) -> trim (setClipGain)
       -> trackGain (per-track gain / mute) -> duck (automation) -> master -> dest

   Two nodes per clip is deliberate: the envelope is written once from the
   clip's volume/fadeIn/fadeOut, so a later setClipGain() cannot fight the
   automation (which is what breaks naive "just ramp the same param" mixers).
*/
(function (global) {
  'use strict';

  var VERSION = '1.0.0';
  var EPS = 1e-6;
  var DEFAULT_SAMPLE_RATE = 48000;
  var DEFAULT_MASTER_GAIN = 1;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function num(v, d) {
    return typeof v === 'number' && isFinite(v) ? v : d;
  }

  /* ------------------------------------------------------------ fade curves */

  /* A curve maps 0..1 of the fade to 0..1 of gain. */
  var CURVES = {
    linear: function (x) {
      return clamp(x, 0, 1);
    },
    /* equal power: two crossfaded sources sum to constant power, so the
       perceptual level stays flat instead of dipping in the middle. */
    equalpower: function (x) {
      return Math.sqrt(clamp(x, 0, 1));
    },
  };
  CURVES['equal-power'] = CURVES.equalpower;
  CURVES.sqrt = CURVES.equalpower;

  function curveFn(name) {
    return CURVES[name] || CURVES.linear;
  }

  function curveName(clip, fallback) {
    var n = (clip && (clip.fadeCurve || clip.curve)) || fallback || 'linear';
    return CURVES[n] ? (n === 'equal-power' || n === 'sqrt' ? 'equalpower' : n) : 'linear';
  }

  /* --------------------------------------------------------------- utilities */

  function timelineDuration(clips) {
    var d = 0;
    for (var i = 0; i < clips.length; i++) {
      var c = clips[i];
      d = Math.max(d, num(c.start, 0) + Math.max(0, num(c.dur, 0)));
    }
    return d;
  }

  function isAudible(clip) {
    var k = clip && clip.kind;
    return !k || k === 'audio' || k === 'video';
  }

  function clipEnd(clip) {
    return num(clip.start, 0) + Math.max(0, num(clip.dur, 0));
  }

  /* ------------------------------------------------------- gain automation */

  /* The clip envelope as a list of segments in absolute context time.
     A segment runs a..b with gain from..to along the named curve. */
  function envelopeSegments(clip, t0, cname) {
    var dur = Math.max(0, num(clip.dur, 0));
    var base = clamp(num(clip.volume, 1), 0, 8);
    var segs = [];
    if (dur <= EPS) return segs;
    var fi = clamp(num(clip.fadeIn, 0), 0, dur);
    var fo = clamp(num(clip.fadeOut, 0), 0, dur - fi);
    var t = t0;
    if (fi > EPS) {
      segs.push({ a: t, b: t + fi, from: 0, to: base, curve: cname });
      t += fi;
    }
    var flatEnd = t0 + dur - fo;
    if (flatEnd - t > EPS) segs.push({ a: t, b: flatEnd, from: base, to: base, curve: 'linear' });
    if (fo > EPS) segs.push({ a: Math.max(t, t0 + dur - fo), b: t0 + dur, from: base, to: 0, curve: cname });
    return segs;
  }

  /* Writes the segments onto an AudioParam. Non-linear curves are emitted as a
     chain of linear ramps: sample-accurate, no setValueCurveAtTime conflicts,
     and identical in every engine. */
  function scheduleSegments(param, segs, now) {
    var RAMP_STEPS = 16;
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      if (s.b <= now + EPS) continue;
      var a = Math.max(s.a, now);
      var span = s.b - a;
      if (span <= EPS) continue;
      var f = curveFn(s.curve);
      var full = Math.max(EPS, s.b - s.a);
      var x0 = clamp((a - s.a) / full, 0, 1);
      var v0 = s.from + (s.to - s.from) * f(x0);
      try {
        param.setValueAtTime(v0, a);
      } catch (e) {
        return;
      }
      if (Math.abs(s.to - v0) < 1e-5) continue;
      if (s.curve === 'linear') {
        try {
          param.linearRampToValueAtTime(s.to, s.b);
        } catch (e) {}
      } else {
        for (var k = 1; k <= RAMP_STEPS; k++) {
          var x = x0 + (1 - x0) * (k / RAMP_STEPS);
          var tt = a + span * (k / RAMP_STEPS);
          var vv = s.from + (s.to - s.from) * f(x);
          try {
            param.linearRampToValueAtTime(vv, tt);
          } catch (e) {
            break;
          }
        }
      }
    }
  }

  /* ------------------------------------------------------------------- build */

  /* build(ctx, clips, tracks, opts?)
     clips:  { id, trackId, kind, start, dur, inPoint, speed, volume,
               fadeIn, fadeOut, fadeCurve, mute,
               buffer | node | source }
     tracks: { id, gain, mute, role }   (role: 'music' | 'voice' | anything)
     opts:   { startTime, masterGain, destination, defaultFadeCurve }
     returns { master, nodes, setTrackGain, setClipGain, dispose, ... } */
  function build(ctx, clips, tracks, opts) {
    if (!ctx || typeof ctx.createGain !== 'function') {
      throw new Error('VitarMixer.build: a BaseAudioContext is required');
    }
    opts = opts || {};
    var startTime = num(opts.startTime, 0);
    var now = Math.max(num(ctx.currentTime, 0), startTime);
    var defCurve = opts.defaultFadeCurve || 'linear';

    var master = ctx.createGain();
    master.gain.value = num(opts.masterGain, DEFAULT_MASTER_GAIN);
    master.connect(opts.destination || ctx.destination);

    var trackNodes = {}; // id -> { gain, duck, settings }
    var nodes = {}; // clipId -> { input, env, trim, track, duck, source }
    var created = []; // sources we made and must stop on dispose
    var wired = []; // nodes we connected and must disconnect
    var live = []; // clip records, kept for ducking

    function ensureTrack(id) {
      id = id == null ? 'A1' : String(id);
      if (trackNodes[id]) return trackNodes[id];
      var t = null;
      for (var i = 0; i < (tracks || []).length; i++) {
        if (String(tracks[i].id) === id) {
          t = tracks[i];
          break;
        }
      }
      var g = ctx.createGain();
      var muted = !!(t && t.mute);
      g.gain.value = muted ? 0 : clamp(num(t && t.gain, 1), 0, 8);
      var duck = ctx.createGain();
      duck.gain.value = 1;
      g.connect(duck);
      duck.connect(master);
      wired.push(g, duck);
      trackNodes[id] = {
        id: id,
        gain: g,
        duck: duck,
        settings: t || { id: id },
        baseGain: muted ? 0 : clamp(num(t && t.gain, 1), 0, 8),
        mute: muted,
      };
      return trackNodes[id];
    }

    (tracks || []).forEach(function (t) {
      if (t && t.id != null) ensureTrack(t.id);
    });

    function makeSource(clip) {
      var buf = clip.buffer || clip.audioBuffer || null;
      if (buf && typeof ctx.createBufferSource === 'function') {
        var src = ctx.createBufferSource();
        src.buffer = buf;
        var rate = clamp(num(clip.speed, 1), 0.0625, 16);
        src.playbackRate.value = rate;
        var when = startTime + Math.max(0, num(clip.start, 0));
        var offset = clamp(num(clip.inPoint, 0), 0, Math.max(0, buf.duration - EPS));
        var playLen = Math.min(num(clip.dur, buf.duration) * rate, Math.max(0, buf.duration - offset));
        try {
          if (playLen > EPS) src.start(when, offset, playLen);
        } catch (e) {}
        created.push(src);
        return src;
      }
      var n = clip.node || clip.audioNode || null;
      if (!n && typeof clip.source === 'function') n = clip.source(ctx, clip);
      else if (!n && clip.source && typeof clip.source.connect === 'function') n = clip.source;
      if (n) {
        /* A caller handing us an already-connected node (e.g. app.js's
           per-clip gain, which currently feeds master directly) wants it
           re-routed through the mixer. */
        try {
          n.disconnect();
        } catch (e) {}
      }
      return n || null;
    }

    for (var i = 0; i < (clips || []).length; i++) {
      var clip = clips[i];
      if (!clip || !isAudible(clip)) continue;
      var input = makeSource(clip);
      if (!input) continue;

      var env = ctx.createGain();
      env.gain.value = 0;
      var trim = ctx.createGain();
      trim.gain.value = clip.mute ? 0 : clamp(num(clip.gain, 1), 0, 8);
      var t = ensureTrack(clip.trackId);

      input.connect(env);
      env.connect(trim);
      trim.connect(t.gain);
      wired.push(env, trim);

      var t0 = startTime + Math.max(0, num(clip.start, 0));
      scheduleSegments(env.gain, envelopeSegments(clip, t0, curveName(clip, defCurve)), now);

      nodes[clip.id != null ? clip.id : 'clip' + i] = {
        id: clip.id,
        input: input,
        env: env,
        trim: trim,
        track: t.gain,
        duck: t.duck,
        trackId: t.id,
        source: created.indexOf(input) >= 0 ? input : null,
      };
      live.push({ clip: clip, trackId: t.id, start: num(clip.start, 0), end: clipEnd(clip) });
    }

    var disposed = false;

    function setTrackGain(trackId, gain, smooth) {
      var t = trackNodes[String(trackId)];
      if (!t) return;
      var v = t.mute ? 0 : clamp(num(gain, 1), 0, 8);
      t.baseGain = v;
      var at = Math.max(num(ctx.currentTime, 0), 0);
      try {
        if (smooth === false) t.gain.gain.setValueAtTime(v, at);
        else t.gain.gain.setTargetAtTime(v, at, 0.02);
      } catch (e) {
        t.gain.gain.value = v;
      }
    }

    function setTrackMute(trackId, muted) {
      var t = trackNodes[String(trackId)];
      if (!t) return;
      t.mute = !!muted;
      var at = Math.max(num(ctx.currentTime, 0), 0);
      try {
        t.gain.gain.setTargetAtTime(t.mute ? 0 : t.baseGain, at, 0.02);
      } catch (e) {
        t.gain.gain.value = t.mute ? 0 : t.baseGain;
      }
    }

    function setClipGain(clipId, gain) {
      var n = nodes[String(clipId)] || nodes[clipId];
      if (!n) return;
      var v = clamp(num(gain, 1), 0, 8);
      var at = Math.max(num(ctx.currentTime, 0), 0);
      try {
        n.trim.gain.setTargetAtTime(v, at, 0.02);
      } catch (e) {
        n.trim.gain.value = v;
      }
    }

    function setMasterGain(gain) {
      var at = Math.max(num(ctx.currentTime, 0), 0);
      try {
        master.gain.setTargetAtTime(clamp(num(gain, 1), 0, 8), at, 0.02);
      } catch (e) {
        master.gain.value = gain;
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      created.forEach(function (s) {
        try {
          s.stop();
        } catch (e) {}
        try {
          s.disconnect();
        } catch (e) {}
      });
      Object.keys(nodes).forEach(function (k) {
        var n = nodes[k];
        try {
          n.input.disconnect();
        } catch (e) {}
        try {
          n.env.disconnect();
        } catch (e) {}
        try {
          n.trim.disconnect();
        } catch (e) {}
      });
      Object.keys(trackNodes).forEach(function (k) {
        try {
          trackNodes[k].gain.disconnect();
        } catch (e) {}
        try {
          trackNodes[k].duck.disconnect();
        } catch (e) {}
      });
      try {
        master.disconnect();
      } catch (e) {}
      nodes = {};
      trackNodes = {};
    }

    return {
      version: VERSION,
      ctx: ctx,
      master: master,
      nodes: nodes,
      tracks: trackNodes,
      clips: live,
      startTime: startTime,
      setTrackGain: setTrackGain,
      setTrackMute: setTrackMute,
      setClipGain: setClipGain,
      setMasterGain: setMasterGain,
      dispose: dispose,
    };
  }

  /* ----------------------------------------------------------------- ducking */

  function trackIds(list) {
    var out = [];
    (list || []).forEach(function (t) {
      if (t == null) return;
      if (typeof t === 'string' || typeof t === 'number') out.push(String(t));
      else if (t.id != null) out.push(String(t.id));
    });
    return out;
  }

  /* Voice regions from the clips sitting on the voice tracks, merged so a
     run of back-to-back lines ducks once instead of pumping. */
  function voiceRegions(mixer, voiceTracks, mergeGap) {
    var ids = trackIds(voiceTracks);
    var regs = [];
    for (var i = 0; i < mixer.clips.length; i++) {
      var c = mixer.clips[i];
      if (ids.indexOf(c.trackId) < 0) continue;
      if (c.clip.mute) continue;
      if (c.end - c.start <= EPS) continue;
      regs.push({ start: Math.max(0, c.start), end: c.end });
    }
    regs.sort(function (a, b) {
      return a.start - b.start;
    });
    var merged = [];
    for (var j = 0; j < regs.length; j++) {
      var r = regs[j];
      var last = merged[merged.length - 1];
      if (last && r.start - last.end <= mergeGap) last.end = Math.max(last.end, r.end);
      else merged.push({ start: r.start, end: r.end });
    }
    return merged;
  }

  /* applyDucking(mixer, { musicTracks, voiceTracks, depth, attack, release })
     depth 0..1 — how far the music drops (0.6 => music plays at 40%).
     attack/release are seconds of ramp, not instant steps, so no clicks. */
  function applyDucking(mixer, opts) {
    if (!mixer || !mixer.tracks) return null;
    opts = opts || {};
    var depth = clamp(num(opts.depth, 0.6), 0, 1);
    var attack = Math.max(0.005, num(opts.attack, 0.25));
    var release = Math.max(0.01, num(opts.release, 0.4));
    var floor = num(opts.floor, 0);

    var music = trackIds(opts.musicTracks);
    if (!music.length) {
      Object.keys(mixer.tracks).forEach(function (id) {
        var s = mixer.tracks[id].settings || {};
        if (s.role === 'music' || s.duck === true) music.push(id);
      });
    }
    var voice = trackIds(opts.voiceTracks);
    if (!voice.length) {
      Object.keys(mixer.tracks).forEach(function (id) {
        var s = mixer.tracks[id].settings || {};
        if (s.role === 'voice') voice.push(id);
      });
    }

    var regions = voiceRegions(mixer, voice, Math.min(0.12, release * 0.5));
    var target = Math.max(floor, 1 - depth);
    var now = Math.max(num(mixer.ctx.currentTime, 0), mixer.startTime);
    var endTime = 0;
    regions.forEach(function (r) {
      endTime = Math.max(endTime, r.end);
    });

    music.forEach(function (id) {
      var t = mixer.tracks[id];
      if (!t) return;
      var p = t.duck.gain;
      try {
        p.cancelScheduledValues(0);
      } catch (e) {}
      try {
        p.setValueAtTime(1, now);
      } catch (e) {}
      if (!regions.length) return;
      for (var i = 0; i < regions.length; i++) {
        var r = regions[i];
        var downAt = Math.max(now, r.start - attack);
        if (r.start > now + EPS) {
          try {
            p.setValueAtTime(1, downAt);
            p.linearRampToValueAtTime(target, Math.max(r.start, downAt + 0.001));
            p.setValueAtTime(target, r.end);
            p.linearRampToValueAtTime(1, r.end + release);
          } catch (e) {}
        } else if (r.end > now + EPS) {
          /* already inside a line when we got called (a seek) */
          try {
            p.setValueAtTime(target, now);
            p.setValueAtTime(target, r.end);
            p.linearRampToValueAtTime(1, r.end + release);
          } catch (e) {}
        }
      }
    });

    return { regions: regions, depth: depth, attack: attack, release: release, target: target, endTime: endTime };
  }

  /* --------------------------------------------------------------- offline */

  /* renderOffline(clips, tracks, sampleRate, duration, opts?)
     The exporter calls this: a whole timeline mixed down without playback.
     opts.ducking  -> same object you would pass to applyDucking
     opts.channels -> 2 by default
     opts.masterGain
     Returns a Promise<AudioBuffer> of exactly ceil(duration * sampleRate). */
  function renderOffline(clips, tracks, sampleRate, duration, opts) {
    opts = opts || {};
    var OAC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    if (!OAC) return Promise.reject(new Error('VitarMixer: OfflineAudioContext unavailable'));

    var sr = Math.max(3000, Math.round(num(sampleRate, DEFAULT_SAMPLE_RATE)));
    var dur = num(duration, 0) > 0 ? num(duration, 0) : timelineDuration(clips || []);
    if (!(dur > 0)) dur = 0.01;
    var channels = Math.max(1, Math.min(8, Math.round(num(opts.channels, 2))));
    var frames = Math.max(1, Math.ceil(dur * sr));

    var ctx = new OAC(channels, frames, sr);
    var mixer = build(ctx, clips, tracks, {
      startTime: 0,
      masterGain: num(opts.masterGain, 1),
      defaultFadeCurve: opts.defaultFadeCurve,
    });

    var duck = opts.ducking || (opts.musicTracks || opts.voiceTracks ? opts : null);
    if (duck) applyDucking(mixer, duck);

    return ctx.startRendering().then(function (buf) {
      /* sources are already stopped by the render; just drop the graph */
      try {
        mixer.dispose();
      } catch (e) {}
      return buf;
    });
  }

  /* ------------------------------------------------------------------- meter */

  function dbFromPeak(peak) {
    return 20 * Math.log10(Math.max(peak, 1e-6));
  }

  /* createMeter(ctx, node, el, opts?)
     Renders a vertical level meter into `el` (a <canvas>, or any element we
     can append one to). Red once the signal passes 0 dBFS, i.e. before the
     export does it for you.
     opts: { height, width, peakHold, floorDb, label } */
  function createMeter(ctx, node, el, opts) {
    opts = opts || {};
    var an = null;
    try {
      an = ctx.createAnalyser();
      an.fftSize = 1024;
      an.smoothingTimeConstant = 0.6;
      an.minDecibels = -100;
      an.maxDecibels = 0;
    } catch (e) {
      return null;
    }
    try {
      node.connect(an);
    } catch (e) {}

    var canvas = null;
    if (el && el.tagName === 'CANVAS') canvas = el;
    else if (el && el.appendChild) {
      canvas = el.ownerDocument.createElement('canvas');
      el.appendChild(canvas);
    }
    var W = Math.max(8, Math.round(num(opts.width, 10)));
    var H = Math.max(24, Math.round(num(opts.height, 120)));
    var floorDb = num(opts.floorDb, -60);
    var dpr = (global.devicePixelRatio || 1) > 1 ? Math.min(3, global.devicePixelRatio) : 1;
    var g2d = null;
    if (canvas) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
      if (canvas.style.display === '') canvas.style.display = 'block';
      try {
        g2d = canvas.getContext('2d');
        if (g2d) g2d.scale(dpr, dpr);
      } catch (e) {
        g2d = null;
      }
    }

    var buf = new Float32Array(an.fftSize);
    var peakHold = 0;
    var raf = 0;
    var running = true;
    var last = { peak: 0, rms: 0, db: -120, clipped: false };

    function read() {
      var peak = 0;
      var sum = 0;
      if (an.getFloatTimeDomainData) {
        an.getFloatTimeDomainData(buf);
        for (var i = 0; i < buf.length; i++) {
          var v = buf[i] < 0 ? -buf[i] : buf[i];
          if (v > peak) peak = v;
          sum += buf[i] * buf[i];
        }
      }
      var rms = Math.sqrt(sum / buf.length);
      return { peak: peak, rms: rms, db: dbFromPeak(peak), clipped: peak >= 1 };
    }

    function draw(s) {
      if (!g2d) return;
      g2d.clearRect(0, 0, W, H);
      /* scale: floorDb..0 dBFS */
      var frac = clamp((s.db - floorDb) / -floorDb, 0, 1);
      var h = Math.round(frac * H);
      g2d.fillStyle = 'rgba(255,255,255,0.08)';
      g2d.fillRect(0, 0, W, H);
      var grad = g2d.createLinearGradient(0, H, 0, 0);
      if (s.clipped) {
        grad.addColorStop(0, '#e5484d');
        grad.addColorStop(1, '#ff5a5f');
      } else {
        grad.addColorStop(0, '#2fbf71');
        grad.addColorStop(0.72, '#e2c044');
        grad.addColorStop(1, '#e5484d');
      }
      g2d.fillStyle = grad;
      g2d.fillRect(0, H - h, W, h);
      /* 0 dBFS tick */
      g2d.fillStyle = 'rgba(255,255,255,0.35)';
      g2d.fillRect(0, 0, W, 1);
      if (peakHold > 0) {
        var ph = Math.round(clamp((dbFromPeak(peakHold) - floorDb) / -floorDb, 0, 1) * H);
        g2d.fillStyle = peakHold >= 1 ? '#ff5a5f' : 'rgba(255,255,255,0.85)';
        g2d.fillRect(0, Math.max(0, H - ph - 1), W, 2);
      }
    }

    function frame() {
      raf = 0;
      if (!running) return;
      var s = read();
      last = s;
      peakHold = Math.max(s.peak, peakHold * 0.94 - 0.001);
      draw(s);
      raf = global.requestAnimationFrame ? global.requestAnimationFrame(frame) : 0;
    }

    if (global.requestAnimationFrame) raf = global.requestAnimationFrame(frame);
    else {
      var s0 = read();
      last = s0;
      peakHold = s0.peak;
      draw(s0);
    }

    function stop() {
      running = false;
      if (raf && global.cancelAnimationFrame) global.cancelAnimationFrame(raf);
      raf = 0;
    }

    function dispose() {
      stop();
      try {
        node.disconnect(an);
      } catch (e) {}
      try {
        an.disconnect();
      } catch (e) {}
      if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
    }

    return {
      analyser: an,
      canvas: canvas,
      level: function () {
        return read();
      },
      last: function () {
        return last;
      },
      stop: stop,
      dispose: dispose,
    };
  }

  /* ------------------------------------------------------------------ export */

  var api = {
    version: VERSION,
    build: build,
    applyDucking: applyDucking,
    renderOffline: renderOffline,
    createMeter: createMeter,
    timelineDuration: timelineDuration,
    dbFromPeak: dbFromPeak,
    curves: CURVES,
    FADE_CURVES: CURVES,
  };

  global.VitarMixer = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
