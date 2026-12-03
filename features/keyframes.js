/* Vitar Edit — generic keyframe engine.
   Pure maths: no DOM, no canvas, no timers. The only global is `VitarKeys`.

   Storage lives on the clip:
     clip.keys = { scale: [{ t, v, ease }], x: [...], 'text.color': [...] }
   `t` is LOCAL time in seconds from the clip start (0..clip.dur), `v` is the
   value (number, or a hex colour string), `ease` names the curve of the
   segment that STARTS at that key.

   Hot path (`valueAt`) allocates nothing for numeric tracks: no array copies,
   no closures, no objects. Colour tracks allocate one short string, because a
   hex result is a string by definition.

   Curves are byte-identical to the ones app.js already uses in `EASINGS`
   (search app.js for `const EASINGS`), plus `hold`. */
(function (global) {
  'use strict';

  var EASES = ['linear', 'smooth', 'easeIn', 'easeOut', 'back', 'hold'];
  var DEFAULT_EASE = 'smooth';
  var TOL = 1e-4; // two keys closer than this are the same key

  /* ------------------------------------------------------------- easing */

  /* Returns the eased progress for 0..1. `hold` returns 0, so the caller's
     lerp degenerates to "keep the left value" — a step with no interpolation. */
  function ease(name, p) {
    switch (name) {
      case 'linear':
        return p;
      case 'easeIn':
        return p * p;
      case 'easeOut':
        return 1 - (1 - p) * (1 - p);
      case 'back': {
        var c = 1.70158;
        var q = p - 1;
        return 1 + (c + 1) * q * q * q + c * q * q;
      }
      case 'hold':
        return 0;
      case 'smooth':
      default:
        return p * p * (3 - 2 * p);
    }
  }

  /* ------------------------------------------------------------ colours */

  function hexVal(code) {
    if (code >= 48 && code <= 57) return code - 48; // 0-9
    if (code >= 97 && code <= 102) return code - 87; // a-f
    if (code >= 65 && code <= 70) return code - 55; // A-F
    return -1;
  }

  /* #rgb / #rgba / #rrggbb / #rrggbbaa -> packed 0xRRGGBBAA, or -1 if the
     string is not a hex colour. No regex, no allocation. */
  function parseHex(s) {
    if (typeof s !== 'string') return -1;
    var n = s.length;
    if (s.charCodeAt(0) !== 35) return -1; // '#'
    var r, g, b, a;
    if (n === 4 || n === 5) {
      r = hexVal(s.charCodeAt(1));
      g = hexVal(s.charCodeAt(2));
      b = hexVal(s.charCodeAt(3));
      a = n === 5 ? hexVal(s.charCodeAt(4)) : 15;
      if (r < 0 || g < 0 || b < 0 || a < 0) return -1;
      return (((r * 17) << 24) | ((g * 17) << 16) | ((b * 17) << 8) | (a * 17)) >>> 0;
    }
    if (n === 7 || n === 9) {
      var r1 = hexVal(s.charCodeAt(1)), r2 = hexVal(s.charCodeAt(2));
      var g1 = hexVal(s.charCodeAt(3)), g2 = hexVal(s.charCodeAt(4));
      var b1 = hexVal(s.charCodeAt(5)), b2 = hexVal(s.charCodeAt(6));
      if (r1 < 0 || r2 < 0 || g1 < 0 || g2 < 0 || b1 < 0 || b2 < 0) return -1;
      r = r1 * 16 + r2;
      g = g1 * 16 + g2;
      b = b1 * 16 + b2;
      a = 255;
      if (n === 9) {
        var a1 = hexVal(s.charCodeAt(7)), a2 = hexVal(s.charCodeAt(8));
        if (a1 < 0 || a2 < 0) return -1;
        a = a1 * 16 + a2;
      }
      return ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
    }
    return -1;
  }

  function hex2(v) {
    return v < 16 ? '0' + v.toString(16) : v.toString(16);
  }

  function clamp255(v) {
    v = Math.round(v);
    return v < 0 ? 0 : v > 255 ? 255 : v;
  }

  function hasAlpha(s) {
    return s.length === 5 || s.length === 9;
  }

  /* --------------------------------------------------------- resolution */

  /* Interpolate one segment. `ka` is the key the segment starts at, so its
     ease governs the segment (matches how NLEs label the outgoing key). */
  function between(ka, kb, t) {
    var span = kb.t - ka.t;
    var p = span > 0 ? (t - ka.t) / span : 1;
    if (p < 0) p = 0;
    else if (p > 1) p = 1;
    var e = ease(ka.ease, p);

    var av = ka.v, bv = kb.v;

    if (typeof av === 'number' && typeof bv === 'number') {
      return av + (bv - av) * e;
    }

    var ca = parseHex(av), cb = parseHex(bv);
    if (ca !== -1 && cb !== -1) {
      var ar = (ca >>> 24) & 255, ag = (ca >>> 16) & 255, ab = (ca >>> 8) & 255, aa = ca & 255;
      var br = (cb >>> 24) & 255, bg = (cb >>> 16) & 255, bb = (cb >>> 8) & 255, ba = cb & 255;
      var out =
        '#' +
        hex2(clamp255(ar + (br - ar) * e)) +
        hex2(clamp255(ag + (bg - ag) * e)) +
        hex2(clamp255(ab + (bb - ab) * e));
      if (hasAlpha(av) || hasAlpha(bv)) out += hex2(clamp255(aa + (ba - aa) * e));
      return out;
    }

    // numeric strings ("0.5") still interpolate
    var na = +av, nb = +bv;
    if (isFinite(na) && isFinite(nb)) return na + (nb - na) * e;

    // nothing sensible to interpolate: snap at the halfway point
    return p < 0.5 ? av : bv;
  }

  /* valueAt(clip, prop, localTime, fallback) -> number | string
     The only function the render loop calls. Returns `fallback` when the
     property has no keys, which is exactly the clip's static value. */
  function valueAt(clip, prop, localTime, fallback) {
    var keys = clip && clip.keys;
    if (!keys) return fallback;
    var track = keys[prop];
    if (!track || track.length === 0) return fallback;

    var t = typeof localTime === 'number' ? localTime : +localTime;
    if (!isFinite(t)) return fallback;

    var first = track[0];
    if (track.length === 1 || t <= first.t) return first.v;

    var prev = first;
    for (var i = 1; i < track.length; i++) {
      var cur = track[i];
      if (t < cur.t) return between(prev, cur, t);
      prev = cur;
    }
    return prev.v; // past the last key: hold the final value
  }

  /* ------------------------------------------------------------ editing */

  function normEase(name) {
    return EASES.indexOf(name) >= 0 ? name : DEFAULT_EASE;
  }

  function round3(t) {
    return Math.round(t * 1000) / 1000;
  }

  function hasKeys(clip, prop) {
    var track = clip && clip.keys && clip.keys[prop];
    return !!track && track.length > 0;
  }

  /* In-place insertion sort: stable, no allocation, no array copies. */
  function sortKeys(clip, prop) {
    var track = clip && clip.keys && clip.keys[prop];
    if (!track || track.length < 2) return track || null;
    for (var i = 1; i < track.length; i++) {
      var k = track[i];
      var j = i - 1;
      while (j >= 0 && track[j].t > k.t) {
        track[j + 1] = track[j];
        j--;
      }
      track[j + 1] = k;
    }
    return track;
  }

  /* Index of a key sitting on `localTime` (within tolerance), else -1.
     The UI uses it for the diamond toggle. */
  function keyIndexAt(clip, prop, localTime, tol) {
    var track = clip && clip.keys && clip.keys[prop];
    if (!track) return -1;
    var eps = tol == null ? 1 / 30 : tol;
    for (var i = 0; i < track.length; i++) {
      if (Math.abs(track[i].t - localTime) <= eps) return i;
    }
    return -1;
  }

  /* addKey -> the key object. If a key already sits on this time it is
     overwritten instead of duplicated (that is what the diamond toggle wants). */
  function addKey(clip, prop, localTime, value, easeName) {
    if (!clip) return null;
    var keys = clip.keys || (clip.keys = {});
    var track = keys[prop] || (keys[prop] = []);
    var t = round3(+localTime || 0);
    var e = normEase(easeName);

    for (var i = 0; i < track.length; i++) {
      if (Math.abs(track[i].t - t) < TOL) {
        track[i].v = value;
        track[i].ease = e;
        return track[i];
      }
    }
    var k = { t: t, v: value, ease: e };
    track.push(k);
    sortKeys(clip, prop);
    return k;
  }

  function removeKey(clip, prop, index) {
    var track = clip && clip.keys && clip.keys[prop];
    if (!track || index < 0 || index >= track.length) return null;
    var gone = track.splice(index, 1)[0];
    if (track.length === 0) delete clip.keys[prop]; // keep listAnimated honest
    return gone;
  }

  function listAnimated(clip) {
    var out = [];
    var keys = clip && clip.keys;
    if (!keys) return out;
    for (var p in keys) {
      if (Object.prototype.hasOwnProperty.call(keys, p) && keys[p] && keys[p].length) out.push(p);
    }
    return out;
  }

  global.VitarKeys = {
    valueAt: valueAt,
    addKey: addKey,
    removeKey: removeKey,
    sortKeys: sortKeys,
    listAnimated: listAnimated,
    // small extras the UI needs; the five above are the public contract
    keyIndexAt: keyIndexAt,
    hasKeys: hasKeys,
    ease: ease,
    EASES: EASES,
    DEFAULT_EASE: DEFAULT_EASE,
  };
})(typeof window !== 'undefined' ? window : this);
