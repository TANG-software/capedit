/* =====================================================================
   Vitar Edit — features/chroma.js
   Chroma key (green/blue screen) + masks, WebGL2 with a CPU fallback.

   Plain vanilla JS, no build step, no dependencies. Load with:
     <script src="features/chroma.js"></script>

   Public surface (global `VitarChroma`):
     VitarChroma.createGL()  -> instance  (WebGL2; CPU-backed if unavailable)
     VitarChroma.createCPU() -> instance  (forced CPU path)
     VitarChroma.apply(opts) -> HTMLCanvasElement   (shared instance)
     VitarChroma.destroy()   -> void
     VitarChroma.path        -> 'webgl2' | 'cpu'    (what the shared instance uses)

   An instance is { ok, path, canvas, apply(opts), destroy() }.

   opts = {
     source,                          // video | img | canvas | ImageBitmap
     src:    {x,y,w,h},               // optional sub-rect of the source (crop), px
     width,  height,                  // output canvas size, px
     key:    { color, similarity, smoothness, spill },  // 0..1 each
     mask:   { type, feather, invert, points }
   }
   mask.type: 'none' | 'rect' | 'ellipse' | 'poly'
   mask.points: normalized 0..1, origin top-left.
       rect    [[x0,y0],[x1,y1]]           corners (default: whole frame)
       ellipse [[cx,cy],[rx,ry]]           centre + radii (default: centred 0.35)
       poly    [[x,y],[x,y],...]           3..64 points, any winding
   mask.feather: 0..1, soft edge half-width as a fraction of the short side.
   mask.invert:  truthy to swap inside/outside.

   Nothing here throws on bad input: an unusable source yields a
   fully transparent canvas of the requested size.
   ===================================================================== */
(function (global) {
  'use strict';

  var VERSION = '1.0.0';
  var MAX_POLY = 64;
  var MAX_DIM = 4096;

  /* ---------------------------------------------------------- helpers */

  function clamp(v, a, b) {
    v = +v;
    return v !== v ? a : v < a ? a : v > b ? b : v;
  }

  function smoothstep(e0, e1, x) {
    if (e1 <= e0) return x < e0 ? 0 : 1;
    var t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  var NAMED = {
    green: [0, 1, 0], lime: [0, 1, 0], blue: [0, 0, 1], cyan: [0, 1, 1],
    magenta: [1, 0, 1], white: [1, 1, 1], black: [0, 0, 0], red: [1, 0, 0],
    yellow: [1, 1, 0], grey: [0.5, 0.5, 0.5], gray: [0.5, 0.5, 0.5]
  };

  /* Accepts '#0f0', '#00ff00', 'rgb(0,255,0)', 'rgba(...)', [r,g,b] (0..1 or
     0..255), {r,g,b} or a colour name. Always returns 3 floats in 0..1. */
  function parseColor(c) {
    var m;
    if (Array.isArray(c) && c.length >= 3) {
      var a = [+c[0], +c[1], +c[2]];
      var big = a[0] > 1.0001 || a[1] > 1.0001 || a[2] > 1.0001;
      return [clamp(big ? a[0] / 255 : a[0], 0, 1), clamp(big ? a[1] / 255 : a[1], 0, 1), clamp(big ? a[2] / 255 : a[2], 0, 1)];
    }
    if (c && typeof c === 'object' && 'r' in c) {
      var big2 = c.r > 1.0001 || c.g > 1.0001 || c.b > 1.0001;
      return [clamp(big2 ? c.r / 255 : c.r, 0, 1), clamp(big2 ? c.g / 255 : c.g, 0, 1), clamp(big2 ? c.b / 255 : c.b, 0, 1)];
    }
    if (typeof c === 'string') {
      var s = c.trim().toLowerCase();
      if (NAMED[s]) return NAMED[s].slice();
      if (s.charAt(0) === '#') {
        var h = s.slice(1);
        if (h.length === 3 || h.length === 4) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
        if (h.length >= 6) {
          var n = parseInt(h.slice(0, 6), 16);
          if (n === n) return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
        }
      }
      m = s.match(/^rgba?\(([^)]+)\)$/);
      if (m) {
        var p = m[1].split(/[,\s\/]+/).filter(function (t) { return t.length; }).map(parseFloat);
        if (p.length >= 3) {
          var big3 = p[0] > 1.0001 || p[1] > 1.0001 || p[2] > 1.0001;
          return [clamp(big3 ? p[0] / 255 : p[0], 0, 1), clamp(big3 ? p[1] / 255 : p[1], 0, 1), clamp(big3 ? p[2] / 255 : p[2], 0, 1)];
        }
      }
    }
    return [0, 1, 0];
  }

  /* [[x,y],...] | [x,y,x,y,...] | [{x,y},...] -> [[x,y],...] */
  function normPoints(pts) {
    var out = [];
    if (!pts) return out;
    if (Array.isArray(pts)) {
      if (pts.length && typeof pts[0] === 'number') {
        for (var i = 0; i + 1 < pts.length; i += 2) out.push([+pts[i], +pts[i + 1]]);
      } else {
        for (var j = 0; j < pts.length; j++) {
          var p = pts[j];
          if (Array.isArray(p)) out.push([+p[0], +p[1]]);
          else if (p && typeof p === 'object') out.push([+p.x, +p.y]);
        }
      }
    }
    return out.filter(function (p) { return isFinite(p[0]) && isFinite(p[1]); }).slice(0, MAX_POLY);
  }

  /* A video with no decoded frame, or an image that has not loaded, makes
     texImage2D throw — which would cost a CPU fallback on every frame while
     the media warms up. Detect it and paint nothing instead. */
  function sourceReady(el) {
    if (!el) return false;
    if (typeof el.videoWidth === 'number' && 'readyState' in el) return el.videoWidth > 0 && el.videoHeight > 0;
    if (typeof el.naturalWidth === 'number') return el.naturalWidth > 0 && el.naturalHeight > 0;
    return (el.width || 0) > 0 && (el.height || 0) > 0;
  }

  /* Normalise the caller's options into plain numbers the shader/loop can use. */
  function normalizeOpts(o) {
    o = o || {};
    var src = o.src || null;
    var w = Math.round(clamp(o.width || 0, 0, MAX_DIM));
    var h = Math.round(clamp(o.height || 0, 0, MAX_DIM));
    if (!w || !h) {
      var el = o.source;
      var dw = (el && (el.videoWidth || el.naturalWidth || el.width)) || 1;
      var dh = (el && (el.videoHeight || el.naturalHeight || el.height)) || 1;
      w = w || Math.round(clamp(src && src.w || dw, 1, MAX_DIM));
      h = h || Math.round(clamp(src && src.h || dh, 1, MAX_DIM));
    }
    w = Math.max(1, w);
    h = Math.max(1, h);

    var key = o.key || {};
    var mask = o.mask || {};
    var type = String(mask.type || 'none').toLowerCase();
    var typeId = type === 'rect' ? 1 : type === 'ellipse' ? 2 : type === 'poly' || type === 'polygon' ? 3 : 0;

    // source sub-rect in source pixels
    var sRect = null;
    var el = o.source;
    var sw = (el && (el.videoWidth || el.naturalWidth || el.width)) || 0;
    var sh = (el && (el.videoHeight || el.naturalHeight || el.height)) || 0;
    if (src && sw > 0 && sh > 0) {
      var sx = clamp(src.x || 0, 0, sw);
      var sy = clamp(src.y || 0, 0, sh);
      var sww = clamp(src.w || sw - sx, 1, sw - sx);
      var shh = clamp(src.h || sh - sy, 1, sh - sy);
      sRect = { x: sx, y: sy, w: sww, h: shh, texW: sw, texH: sh };
    } else if (sw > 0 && sh > 0) {
      sRect = { x: 0, y: 0, w: sw, h: sh, texW: sw, texH: sh };
    }

    var pts = normPoints(mask.points);
    var m1 = [w * 0.5, h * 0.5];
    var m2 = [w * 0.5, h * 0.5];
    var poly = [];
    if (typeId === 1) {
      if (pts.length >= 2) {
        var x0 = pts[0][0] * w, y0 = pts[0][1] * h, x1 = pts[1][0] * w, y1 = pts[1][1] * h;
        m1 = [(x0 + x1) / 2, (y0 + y1) / 2];
        m2 = [Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2];
      } else {
        m1 = [w / 2, h / 2];
        m2 = [w / 2, h / 2];
      }
    } else if (typeId === 2) {
      if (pts.length >= 2) {
        m1 = [pts[0][0] * w, pts[0][1] * h];
        m2 = [Math.abs(pts[1][0]) * w, Math.abs(pts[1][1]) * h];
      } else {
        m1 = [w / 2, h / 2];
        m2 = [w * 0.35, h * 0.35];
      }
      if (m2[0] < 0.5) m2[0] = 0.5;
      if (m2[1] < 0.5) m2[1] = 0.5;
    } else if (typeId === 3) {
      if (pts.length < 3) typeId = 0;
      else for (var i = 0; i < pts.length; i++) poly.push(pts[i][0] * w, pts[i][1] * h);
    }

    return {
      source: o.source || null,
      ready: sourceReady(o.source),
      width: w,
      height: h,
      srcRect: sRect,
      key: parseColor(key.color === undefined ? '#00ff00' : key.color),
      sim: clamp(key.similarity === undefined ? 0.35 : key.similarity, 0, 1),
      smooth: clamp(key.smoothness === undefined ? 0.08 : key.smoothness, 0, 1),
      spill: clamp(key.spill === undefined ? 0.5 : key.spill, 0, 1),
      maskType: typeId,
      feather: clamp(mask.feather === undefined ? 0 : mask.feather, 0, 1),
      invert: mask.invert ? 1 : 0,
      m1: m1,
      m2: m2,
      poly: poly,
      count: poly.length / 2
    };
  }

  /* ------------------------------------------------------ mask geometry
     Shared by both paths: signed distance in pixels, negative inside. */

  function maskAlphaAt(p, n, featherPx) {
    if (n.maskType === 0) return 1;
    var d;
    if (n.maskType === 1) {
      var qx = Math.abs(p[0] - n.m1[0]) - n.m2[0];
      var qy = Math.abs(p[1] - n.m1[1]) - n.m2[1];
      var ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0;
      d = Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0);
    } else if (n.maskType === 2) {
      var dx = (p[0] - n.m1[0]) / n.m2[0];
      var dy = (p[1] - n.m1[1]) / n.m2[1];
      d = (Math.sqrt(dx * dx + dy * dy) - 1) * Math.min(n.m2[0], n.m2[1]);
    } else {
      d = sdPoly(p, n.poly, n.count);
    }
    var a = 1 - smoothstep(-featherPx, featherPx, d);
    return n.invert ? 1 - a : a;
  }

  function sdPoly(p, poly, count) {
    if (count < 3) return 1e6;
    var px = p[0], py = p[1];
    var d = 1e18, s = 1;
    for (var i = 0, j = count - 1; i < count; j = i, i++) {
      var ix = poly[i * 2], iy = poly[i * 2 + 1];
      var jx = poly[j * 2], jy = poly[j * 2 + 1];
      var ex = jx - ix, ey = jy - iy;
      var wx = px - ix, wy = py - iy;
      var t = clamp((wx * ex + wy * ey) / Math.max(ex * ex + ey * ey, 1e-9), 0, 1);
      var bx = wx - ex * t, by = wy - ey * t;
      var dd = bx * bx + by * by;
      if (dd < d) d = dd;
      // same winding test as the shader: (p.y>=vi.y, p.y<vj.y, side)
      var c1 = py >= iy, c2 = py < jy, c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  }

  /* ------------------------------------------------------ key + despill
     Mirrors the shader exactly so both paths agree. */

  function cbcr(r, g, b) {
    return [-0.168736 * r - 0.331264 * g + 0.5 * b, 0.5 * r - 0.418688 * g - 0.081312 * b];
  }

  function luma(r, g, b) {
    return 0.299 * r + 0.587 * g + 0.114 * b;
  }

  function makeDespill(key) {
    var a = [Math.abs(key[0]), Math.abs(key[1]), Math.abs(key[2])];
    var mx = Math.max(a[0], a[1], a[2]);
    var mn = Math.min(a[0], a[1], a[2]);
    var sat = (mx - mn) / Math.max(mx, 1e-4);
    var isKey = [a[0] >= mx - 1e-4 ? 1 : 0, a[1] >= mx - 1e-4 ? 1 : 0, a[2] >= mx - 1e-4 ? 1 : 0];
    return { on: sat >= 0.15, isKey: isKey };
  }

  /* ------------------------------------------------------------- WebGL2 */

  var VERT = [
    '#version 300 es',
    'layout(location=0) in vec2 a_pos;',
    'out vec2 v_uv;',
    'void main(){',
    '  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);',
    '  gl_Position = vec4(a_pos, 0.0, 1.0);',
    '}'
  ].join('\n');

  var FRAG = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 v_uv;',
    'out vec4 outColor;',
    'uniform sampler2D u_tex;',
    'uniform vec4 u_src;',       // x,y,w,h in uv, y from top
    'uniform vec2 u_res;',
    'uniform vec3 u_key;',
    'uniform float u_sim;',
    'uniform float u_smooth;',
    'uniform float u_spill;',
    'uniform int u_maskType;',
    'uniform float u_feather;',
    'uniform float u_invert;',
    'uniform vec2 u_m1;',
    'uniform vec2 u_m2;',
    'uniform vec2 u_pts[64];',
    'uniform int u_count;',
    '',
    'vec2 cbcr(vec3 c){',
    '  return vec2(-0.168736*c.r - 0.331264*c.g + 0.5*c.b,',
    '               0.5*c.r - 0.418688*c.g - 0.081312*c.b);',
    '}',
    '',
    'float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }',
    '',
    '/* Distance in the CbCr plane, but with the key chroma scaled to the',
    '   pixel\'s own brightness. A green backdrop at 50% brightness sits far',
    '   from pure green in raw CbCr, so without this a shadowed screen keys',
    '   as opaque. The 0.5..2.0 clamp stops near-black pixels from matching',
    '   the key by collapse. */',
    'float keyDistance(vec3 c){',
    '  float yk = max(luma(u_key), 0.02);',
    '  float scale = clamp(luma(c) / yk, 0.5, 2.0);',
    '  return distance(cbcr(c), cbcr(u_key) * scale);',
    '}',
    '',
    'float sdPoly(vec2 p){',
    '  if (u_count < 3) return 1e6;',
    '  float d = dot(p - u_pts[0], p - u_pts[0]);',
    '  float s = 1.0;',
    '  int j = u_count - 1;',
    '  for (int i = 0; i < 64; i++){',
    '    if (i >= u_count) break;',
    '    vec2 vi = u_pts[i];',
    '    vec2 vj = u_pts[j];',
    '    vec2 e = vj - vi;',
    '    vec2 w = p - vi;',
    '    vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-6), 0.0, 1.0);',
    '    d = min(d, dot(b, b));',
    '    bvec3 c = bvec3(p.y >= vi.y, p.y < vj.y, e.x * w.y > e.y * w.x);',
    '    if (all(c) || all(not(c))) s = -s;',
    '    j = i;',
    '  }',
    '  return s * sqrt(d);',
    '}',
    '',
    'float maskAlpha(vec2 p){',
    '  if (u_maskType == 0) return 1.0;',
    '  float f = max(u_feather * 0.5 * min(u_res.x, u_res.y), 0.75);',
    '  float d;',
    '  if (u_maskType == 1){',
    '    vec2 q = abs(p - u_m1) - u_m2;',
    '    d = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0);',
    '  } else if (u_maskType == 2){',
    '    vec2 r = max(u_m2, vec2(0.5));',
    '    d = (length((p - u_m1) / r) - 1.0) * min(r.x, r.y);',
    '  } else {',
    '    d = sdPoly(p);',
    '  }',
    '  float a = 1.0 - smoothstep(-f, f, d);',
    '  return mix(a, 1.0 - a, step(0.5, u_invert));',
    '}',
    '',
    'vec3 despill(vec3 c){',
    '  vec3 a = abs(u_key);',
    '  float mx = max(a.r, max(a.g, a.b));',
    '  float mn = min(a.r, min(a.g, a.b));',
    '  if ((mx - mn) / max(mx, 1e-4) < 0.15) return c;',
    '  vec3 isKey = step(mx - 1e-4, a);',
    '  vec3 others = mix(c, vec3(-1.0), isKey);',
    '  float otherMax = max(others.r, max(others.g, others.b));',
    '  float keyVal = dot(c, isKey);',
    '  float excess = max(0.0, keyVal - max(otherMax, 0.0));',
    '  return clamp(c - isKey * (excess * u_spill), 0.0, 1.0);',
    '}',
    '',
    'void main(){',
    '  vec2 uv = u_src.xy + v_uv * u_src.zw;',
    '  vec3 rgb = texture(u_tex, uv).rgb;',
    '  float d = keyDistance(rgb);',
    '  float t0 = u_sim * 0.5;',
    '  float t1 = t0 + u_smooth * 0.5 + 0.002;',
    '  float a = smoothstep(t0, t1, d);',
    '  rgb = despill(rgb);',
    '  a *= maskAlpha(v_uv * u_res);',
    '  outColor = vec4(a > 0.0005 ? rgb : vec3(0.0), a);',
    '}'
  ].join('\n');

  function compile(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('shader: ' + log);
    }
    return sh;
  }

  function createGLInstance() {
    var canvas = document.createElement('canvas');
    var gl = null;
    try {
      gl = canvas.getContext('webgl2', {
        alpha: true,
        premultipliedAlpha: false,
        preserveDrawingBuffer: true,
        antialias: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance'
      });
    } catch (e) {
      gl = null;
    }
    if (!gl) return null;

    var prog = null, tex = null, quad = null, U = {};
    var lost = false;

    function init() {
      var vs = compile(gl, gl.VERTEX_SHADER, VERT);
      var fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
      prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(prog));

      quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

      var names = ['u_tex', 'u_src', 'u_res', 'u_key', 'u_sim', 'u_smooth', 'u_spill',
        'u_maskType', 'u_feather', 'u_invert', 'u_m1', 'u_m2', 'u_pts', 'u_count'];
      U = {};
      for (var i = 0; i < names.length; i++) {
        U[names[i]] = gl.getUniformLocation(prog, names[i] === 'u_pts' ? 'u_pts[0]' : names[i]);
      }
      lost = false;
    }

    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); lost = true; }, false);
    canvas.addEventListener('webglcontextrestored', function () { try { init(); } catch (e) { lost = true; } }, false);

    try {
      init();
    } catch (e) {
      return null;
    }

    var polyBuf = new Float32Array(MAX_POLY * 2);

    function clear(w, h) {
      canvas.width = w;
      canvas.height = h;
      try {
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      } catch (e) { /* nothing drawable to do */ }
    }

    function draw(n) {
      var w = n.width, h = n.height;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (lost) { init(); }

      gl.viewport(0, 0, w, h);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, n.source);
      gl.uniform1i(U.u_tex, 0);

      var r = n.srcRect || { x: 0, y: 0, w: w, h: h, texW: w, texH: h };
      gl.uniform4f(U.u_src, r.x / r.texW, r.y / r.texH, r.w / r.texW, r.h / r.texH);
      gl.uniform2f(U.u_res, w, h);
      gl.uniform3f(U.u_key, n.key[0], n.key[1], n.key[2]);
      gl.uniform1f(U.u_sim, n.sim);
      gl.uniform1f(U.u_smooth, n.smooth);
      gl.uniform1f(U.u_spill, n.spill);
      gl.uniform1i(U.u_maskType, n.maskType);
      gl.uniform1f(U.u_feather, n.feather);
      gl.uniform1f(U.u_invert, n.invert);
      gl.uniform2f(U.u_m1, n.m1[0], n.m1[1]);
      gl.uniform2f(U.u_m2, n.m2[0], n.m2[1]);
      gl.uniform1i(U.u_count, n.count);
      if (n.count > 0) {
        for (var i = 0; i < n.count * 2; i++) polyBuf[i] = n.poly[i];
        gl.uniform2fv(U.u_pts, polyBuf.subarray(0, n.count * 2));
      }

      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    return {
      ok: true,
      path: 'webgl2',
      gl: gl,
      canvas: canvas,
      _draw: draw,
      _clear: clear,
      _lost: function () { return lost; }
    };
  }

  /* ----------------------------------------------------------- CPU path */

  function createCPUInstance() {
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    var staging = document.createElement('canvas');
    var sctx = staging.getContext('2d', { willReadFrequently: true });

    function apply(n) {
      var w = n.width, h = n.height;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (!n.source) return canvas;

      if (staging.width !== w || staging.height !== h) {
        staging.width = w;
        staging.height = h;
      }
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, w, h);
      var r = n.srcRect;
      try {
        if (r) sctx.drawImage(n.source, r.x, r.y, r.w, r.h, 0, 0, w, h);
        else sctx.drawImage(n.source, 0, 0, w, h);
      } catch (e) {
        return canvas; // source not decodable yet — stays transparent
      }

      var img;
      try {
        img = sctx.getImageData(0, 0, w, h);
      } catch (e) {
        return canvas; // tainted canvas
      }
      var d = img.data;
      var key = n.key;
      var kc = cbcr(key[0], key[1], key[2]);
      // key chroma is rescaled to each pixel's brightness — see the shader
      var yk = Math.max(luma(key[0], key[1], key[2]), 0.02);
      var t0 = n.sim * 0.5;
      var t1 = t0 + n.smooth * 0.5 + 0.002;
      var dp = makeDespill(key);
      var ik = dp.isKey;
      var featherPx = Math.max(n.feather * 0.5 * Math.min(w, h), 0.75);
      var maskOn = n.maskType !== 0;
      var invert = n.invert;
      var m1x = n.m1[0], m1y = n.m1[1], m2x = Math.max(n.m2[0], 0.5), m2y = Math.max(n.m2[1], 0.5);
      var poly = n.poly, count = n.count;
      var spill = n.spill;
      // quick reject box for the polygon path
      var bx0 = 0, bx1 = 0, by0 = 0, by1 = 0;
      if (n.maskType === 3) {
        bx0 = by0 = 1e18; bx1 = by1 = -1e18;
        for (var q = 0; q < count; q++) {
          bx0 = Math.min(bx0, poly[q * 2]); bx1 = Math.max(bx1, poly[q * 2]);
          by0 = Math.min(by0, poly[q * 2 + 1]); by1 = Math.max(by1, poly[q * 2 + 1]);
        }
      }

      for (var y = 0; y < h; y++) {
        var py = y + 0.5;
        var row = y * w * 4;
        for (var x = 0; x < w; x++) {
          var i = row + x * 4;
          var rr = d[i] / 255, gg = d[i + 1] / 255, bb = d[i + 2] / 255;

          var cb = -0.168736 * rr - 0.331264 * gg + 0.5 * bb;
          var cr = 0.5 * rr - 0.418688 * gg - 0.081312 * bb;
          var sc = (0.299 * rr + 0.587 * gg + 0.114 * bb) / yk;
          if (sc < 0.5) sc = 0.5; else if (sc > 2) sc = 2;
          cb -= kc[0] * sc;
          cr -= kc[1] * sc;
          var dist = Math.sqrt(cb * cb + cr * cr);
          var a;
          if (dist <= t0) a = 0;
          else if (dist >= t1) a = 1;
          else {
            var tt = (dist - t0) / (t1 - t0);
            a = tt * tt * (3 - 2 * tt);
          }

          if (a > 0.0005 && dp.on && spill > 0) {
            var otherMax = -1;
            if (!ik[0] && rr > otherMax) otherMax = rr;
            if (!ik[1] && gg > otherMax) otherMax = gg;
            if (!ik[2] && bb > otherMax) otherMax = bb;
            var keyVal = (ik[0] ? rr : 0) + (ik[1] ? gg : 0) + (ik[2] ? bb : 0);
            var ex = keyVal - (otherMax > 0 ? otherMax : 0);
            if (ex > 0) {
              var k = ex * spill;
              if (ik[0]) rr = Math.max(0, rr - k);
              if (ik[1]) gg = Math.max(0, gg - k);
              if (ik[2]) bb = Math.max(0, bb - k);
              d[i] = rr * 255; d[i + 1] = gg * 255; d[i + 2] = bb * 255;
            }
          }

          if (maskOn) {
            var px = x + 0.5, ma;
            if (n.maskType === 3) {
              if (px < bx0 - featherPx || px > bx1 + featherPx || py < by0 - featherPx || py > by1 + featherPx) {
                ma = invert ? 1 : 0;
              } else {
                ma = maskAlphaAt([px, py], n, featherPx);
              }
            } else if (n.maskType === 1) {
              var qx = Math.abs(px - m1x) - m2x, qy = Math.abs(py - m1y) - m2y;
              var ox = qx > 0 ? qx : 0, oy = qy > 0 ? qy : 0;
              var dd = Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0);
              ma = 1 - smoothstep(-featherPx, featherPx, dd);
              if (invert) ma = 1 - ma;
            } else {
              var ex2 = (px - m1x) / m2x, ey2 = (py - m1y) / m2y;
              var de = (Math.sqrt(ex2 * ex2 + ey2 * ey2) - 1) * Math.min(m2x, m2y);
              ma = 1 - smoothstep(-featherPx, featherPx, de);
              if (invert) ma = 1 - ma;
            }
            a *= ma;
          }

          d[i + 3] = a * 255;
          if (a < 0.0005) { d[i] = d[i + 1] = d[i + 2] = 0; }
        }
      }
      ctx.putImageData(img, 0, 0);
      return canvas;
    }

    return { ok: false, path: 'cpu', canvas: canvas, _apply: apply };
  }

  /* -------------------------------------------------------- public API */

  var shared = null;

  function wrap(inst) {
    return {
      ok: inst.ok,
      path: inst.path,
      canvas: inst.canvas,
      gl: inst.gl || null,
      apply: function (opts) {
        var n;
        try {
          n = normalizeOpts(opts);
        } catch (e) {
          n = null;
        }
        if (!n) return inst.canvas;
        try {
          if (inst.ok) {
            if (!n.source || !n.ready) {
              inst._clear(n.width, n.height);
              return inst.canvas;
            }
            inst._draw(n);
            return inst.canvas;
          }
          return inst._apply(n);
        } catch (e) {
          // A GPU failure must never take the frame down: fall back to CPU.
          try {
            if (!cpu) cpu = createCPUInstance();
            return cpu._apply(n);
          } catch (e2) {
            try { inst._clear(n.width, n.height); } catch (e3) {}
            return inst.canvas;
          }
        }
      },
      destroy: function () {
        try {
          if (inst.ok && inst.gl) {
            var ext = inst.gl.getExtension('WEBGL_lose_context');
            if (ext) ext.loseContext();
          }
          inst.canvas.width = 1;
          inst.canvas.height = 1;
        } catch (e) {}
        if (inst.ok) cpu = null;
      }
    };
  }

  var cpu = null; // shared CPU fallback used when a GPU draw throws

  function getShared() {
    if (shared) return shared;
    var inst = null;
    try {
      inst = createGLInstance();
    } catch (e) {
      inst = null;
    }
    shared = wrap(inst || createCPUInstance());
    return shared;
  }

  var api = {
    version: VERSION,
    MAX_POLY: MAX_POLY,
    createGL: function () {
      var inst = null;
      try {
        inst = createGLInstance();
      } catch (e) {
        inst = null;
      }
      return wrap(inst || createCPUInstance());
    },
    createCPU: function () {
      return wrap(createCPUInstance());
    },
    apply: function (opts) {
      return getShared().apply(opts);
    },
    destroy: function () {
      if (shared) {
        try { shared.destroy(); } catch (e) {}
        shared = null;
      }
      cpu = null;
    },
    /* Exposed for the test harness and for callers that want to preflight. */
    _parseColor: parseColor,
    _normalize: normalizeOpts
  };

  Object.defineProperty(api, 'path', {
    enumerable: true,
    get: function () { return getShared().path; }
  });
  Object.defineProperty(api, 'supported', {
    enumerable: true,
    get: function () { return getShared().path === 'webgl2'; }
  });

  global.VitarChroma = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
