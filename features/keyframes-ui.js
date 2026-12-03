/* Vitar Edit — keyframe editor UI.
   Plain DOM, styled entirely from the app's CSS variables (--panel2, --line,
   --txt, --dim, --acc), so it looks native in the dark properties panel.

   Usage (from adjustPanel() in app.js):

     VitarKeysUI.mount(document.getElementById('kfHost'), clip, [
       { key: 'scale', label: 'Scale', min: 0.2, max: 3, step: 0.01 },
       { key: 'x', label: 'X', min: -0.5, max: 0.5, step: 0.01 },
       { key: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.01 },
       { key: 'text.color', label: 'Colour', kind: 'color' },
     ], {
       getTime: () => Math.max(0, Math.min(clip.dur, t - clip.start)),
       onChange: () => { requestRender(); pushHistory(); },
     });

   `getTime` must return LOCAL clip time. Call `handle.refresh()` from the
   render loop so the diamond lights up as the playhead moves. */
(function (global) {
  'use strict';

  var K = global.VitarKeys;
  var STYLE_ID = 'vk-style';
  var TOL = 1 / 30; // a key counts as "on the playhead" within one frame

  var CSS = [
    '.vk-root{display:flex;flex-direction:column;gap:2px;font-size:12.5px;color:var(--txt,#e9ebf1)}',
    '.vk-row{display:flex;align-items:center;gap:8px;padding:3px 2px;border-radius:7px}',
    '.vk-row:hover{background:var(--panel2,#1b1e26)}',
    '.vk-name{flex:1 1 auto;min-width:0;color:var(--dim,#9aa2b1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.vk-row.on .vk-name{color:var(--txt,#e9ebf1)}',
    '.vk-n{font-size:10.5px;color:var(--dim,#9aa2b1);font-variant-numeric:tabular-nums;flex:0 0 auto}',
    '.vk-dia{flex:0 0 auto;width:20px;height:20px;display:grid;place-items:center;border-radius:5px;',
    'border:1px solid transparent;background:none;color:var(--dim,#9aa2b1);font-size:11px;line-height:1;padding:0}',
    '.vk-dia:hover{border-color:var(--acc,#7c5cff);color:var(--txt,#e9ebf1)}',
    '.vk-dia.on{color:var(--acc,#7c5cff)}',
    '.vk-chev{flex:0 0 auto;width:18px;height:18px;border-radius:5px;background:none;border:0;',
    'color:var(--dim,#9aa2b1);font-size:10px;padding:0;line-height:1}',
    '.vk-chev:hover{color:var(--txt,#e9ebf1)}',
    '.vk-keys{display:flex;flex-direction:column;gap:4px;margin:0 0 6px 28px;padding:6px 0 0;',
    'border-top:1px solid var(--line,#2a2f3a)}',
    '.vk-key{display:flex;align-items:center;gap:4px}',
    '.vk-key input,.vk-key select{background:var(--panel2,#1b1e26);border:1px solid var(--line,#2a2f3a);',
    'border-radius:6px;color:var(--txt,#e9ebf1);font-size:11.5px;padding:3px 5px;min-width:0}',
    '.vk-key input[type=number]{width:58px;font-variant-numeric:tabular-nums}',
    '.vk-key input[type=color]{width:34px;height:24px;padding:1px;flex:0 0 auto}',
    '.vk-key select{flex:1 1 auto;max-width:96px}',
    '.vk-key input:focus,.vk-key select:focus{outline:none;border-color:var(--acc,#7c5cff)}',
    '.vk-del{flex:0 0 auto;width:20px;height:20px;border-radius:5px;background:none;border:0;',
    'color:var(--dim,#9aa2b1);font-size:13px;line-height:1;padding:0}',
    '.vk-del:hover{color:var(--danger,#ff5a5f)}',
    '.vk-empty{color:var(--dim,#9aa2b1);font-size:11px;padding:2px 0 6px}',
    '.vk-hint{color:var(--dim,#9aa2b1);font-size:10.5px;line-height:1.5;margin:2px 0 0}',
  ].join('');

  function inject() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function normProps(props) {
    var out = [];
    for (var i = 0; i < (props || []).length; i++) {
      var p = props[i];
      if (typeof p === 'string') out.push({ key: p, label: p });
      else if (p && p.key) out.push(p);
    }
    return out;
  }

  function isColor(clip, def) {
    if (def.kind) return def.kind === 'color';
    var track = clip && clip.keys && clip.keys[def.key];
    if (track && track.length) return typeof track[0].v === 'string' && track[0].v.charAt(0) === '#';
    var v = clip ? clip[def.key] : null;
    return typeof v === 'string' && v.charAt(0) === '#';
  }

  function fallbackFor(clip, key) {
    var v = clip ? clip[key] : null;
    return v == null ? 0 : v;
  }

  function num(v) {
    var n = Math.round((+v || 0) * 1000) / 1000;
    return String(n);
  }

  function mount(container, clip, props, opts) {
    if (!container || !clip || !K) return null;
    inject();
    opts = opts || {};
    var list = normProps(props);
    var getTime = typeof opts.getTime === 'function' ? opts.getTime : function () { return 0; };
    var onChange = typeof opts.onChange === 'function' ? opts.onChange : function () {};
    var open = {};
    var handle = { element: container, refresh: paint, destroy: function () { container.textContent = ''; } };

    function commit() {
      onChange(clip);
      paint();
    }

    function diamond(def) {
      var t = getTime();
      var at = K.keyIndexAt(clip, def.key, t, TOL);
      var b = el('button', 'vk-dia' + (at >= 0 ? ' on' : ''), '\u25C6');
      b.type = 'button';
      b.title = at >= 0 ? 'Remove key at playhead' : 'Add key at playhead';
      b.addEventListener('click', function () {
        if (at >= 0) K.removeKey(clip, def.key, at);
        else K.addKey(clip, def.key, t, K.valueAt(clip, def.key, t, fallbackFor(clip, def.key)), 'smooth');
        open[def.key] = true;
        commit();
      });
      return b;
    }

    function keyRow(def, key, i) {
      var row = el('div', 'vk-key');
      var color = isColor(clip, def);

      var ti = document.createElement('input');
      ti.type = 'number';
      ti.step = '0.01';
      ti.min = '0';
      ti.max = String(Math.max(0, clip.dur || 0));
      ti.value = num(key.t);
      ti.title = 'Local time (s)';
      ti.addEventListener('change', function () {
        key.t = Math.max(0, Math.min(clip.dur || 0, +ti.value || 0));
        K.sortKeys(clip, def.key);
        commit();
      });
      row.appendChild(ti);

      var vi = document.createElement('input');
      if (color) {
        vi.type = 'color';
        vi.value = String(key.v).slice(0, 7);
      } else {
        vi.type = 'number';
        vi.step = String(def.step || 0.01);
        vi.value = num(key.v);
      }
      vi.title = 'Value';
      vi.addEventListener('change', function () {
        key.v = color ? vi.value : +vi.value || 0;
        commit();
      });
      row.appendChild(vi);

      var se = el('select');
      for (var e = 0; e < K.EASES.length; e++) {
        var o = el('option', null, K.EASES[e]);
        o.value = K.EASES[e];
        if (K.EASES[e] === key.ease) o.selected = true;
        se.appendChild(o);
      }
      se.title = 'Easing out of this key';
      se.addEventListener('change', function () {
        key.ease = se.value;
        commit();
      });
      row.appendChild(se);

      var del = el('button', 'vk-del', '\u00D7');
      del.type = 'button';
      del.title = 'Delete key';
      del.addEventListener('click', function () {
        K.removeKey(clip, def.key, i);
        commit();
      });
      row.appendChild(del);
      return row;
    }

    function propBlock(def) {
      var track = (clip.keys && clip.keys[def.key]) || [];
      var t = getTime();
      var at = K.keyIndexAt(clip, def.key, t, TOL);
      var wrap = el('div');
      var row = el('div', 'vk-row' + (at >= 0 ? ' on' : ''));
      row.appendChild(diamond(def));
      row.appendChild(el('span', 'vk-name', def.label || def.key));
      row.appendChild(el('span', 'vk-n', track.length ? track.length + '\u25C6' : '\u2014'));
      var chev = el('button', 'vk-chev', open[def.key] ? '\u25BE' : '\u25B8');
      chev.type = 'button';
      chev.title = open[def.key] ? 'Hide keys' : 'Show keys';
      chev.addEventListener('click', function () {
        open[def.key] = !open[def.key];
        paint();
      });
      row.appendChild(chev);
      wrap.appendChild(row);

      if (open[def.key]) {
        var box = el('div', 'vk-keys');
        if (!track.length) box.appendChild(el('div', 'vk-empty', 'No keys — static value.'));
        for (var i = 0; i < track.length; i++) box.appendChild(keyRow(def, track[i], i));
        wrap.appendChild(box);
      }
      return wrap;
    }

    function paint() {
      var root = el('div', 'vk-root');
      for (var i = 0; i < list.length; i++) root.appendChild(propBlock(list[i]));
      root.appendChild(el('p', 'vk-hint', '\u25C6 keys the current value at the playhead.'));
      container.textContent = '';
      container.appendChild(root);
    }

    paint();
    return handle;
  }

  global.VitarKeysUI = {
    mount: mount,
    render: mount, // alias
    destroy: function (container) { if (container) container.textContent = ''; },
  };
})(typeof window !== 'undefined' ? window : this);
