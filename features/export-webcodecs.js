/*!
 * Vitar Edit — faster-than-realtime export via WebCodecs.
 * ---------------------------------------------------------------------------
 * Load with a plain <script> tag: exposes a single global `VitarExport`.
 *
 *   const res = await VitarExport.export({
 *     canvas, duration, fps, width, height,
 *     renderFrame(time) { ...draw the frame at `time`... },
 *     audioBuffer,              // optional, already mixed (AudioBuffer)
 *     audioClips,               // optional, mixed here with OfflineAudioContext
 *     onProgress(p) {}
 *   });
 *   if (!res.ok) { ...fall back to MediaRecorder... } else download(res.blob);
 *
 * How it works: every frame is drawn at an exact timestamp (t = i / fps) and
 * handed to VideoEncoder. Nothing waits on wall-clock time, so the only cost is
 * draw + encode, which is typically 5-10x faster than realtime on a desktop and
 * 2-4x on a mid-range phone.
 *
 * MUXER: hand-written minimal muxers for both containers are in this file
 * (no vendored third-party code, nothing fetched at runtime, no CDN):
 *   - MP4: ISO BMFF boxes, avc1 (H.264/AVC) or 'Opus' sample entries.
 *   - WebM: EBML/Matroska, V_VP9 / V_VP8 + A_OPUS.
 * Rationale: mp4-muxer / webm-muxer are MIT and good, but they are two large
 * files to vendor for a 300-line job, and a self-contained muxer keeps this
 * module to one file with one licence (ours) and no build step. See the
 * integration note for the trade-offs (no Cues in WebM, no 4GB+ files).
 *
 * Degrades cleanly: if VideoEncoder (or AudioEncoder) is missing, or no codec
 * is supported, export() resolves with { ok:false, reason:'not-supported' }
 * instead of throwing, so the caller can use the existing MediaRecorder path.
 * ---------------------------------------------------------------------------
 */
(function (root) {
  'use strict';

  var VERSION = '1.0.0';

  /* =======================================================================
   * small helpers
   * ===================================================================== */

  function now() {
    return (root.performance && root.performance.now) ? root.performance.now() : Date.now();
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function sleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  function getVideoEncoder() {
    return typeof VideoEncoder !== 'undefined' && VideoEncoder ? VideoEncoder : null;
  }

  function getAudioEncoder() {
    return typeof AudioEncoder !== 'undefined' && AudioEncoder ? AudioEncoder : null;
  }

  function getOfflineCtx() {
    return root.OfflineAudioContext || root.webkitOfflineAudioContext || null;
  }

  function concat(parts) {
    var total = 0, i;
    for (i = 0; i < parts.length; i++) total += parts[i].length;
    var out = new Uint8Array(total), off = 0;
    for (i = 0; i < parts.length; i++) {
      out.set(parts[i], off);
      off += parts[i].length;
    }
    return out;
  }

  function fail(reason, message, extra) {
    var r = { ok: false, reason: reason, message: message || reason };
    if (extra) for (var k in extra) r[k] = extra[k];
    return r;
  }

  /* =======================================================================
   * capability detection
   * ===================================================================== */

  /* Codec strings are built from a profile x level ladder rather than a fixed
     list: the level must be high enough for the resolution (Baseline 3.1 tops
     out at 921,600 pixels, i.e. 720p), and isConfigSupported() enforces that,
     so we ask it instead of hard-coding a guess per resolution. */
  var AVC_PROFILES = ['6400', '4D40', '42E0']; // High, Main, Baseline
  var AVC_LEVELS = ['1E', '1F', '28', '29', '2A', '33', '34']; // 3.0, 3.1, 4.0, 4.1, 4.2, 5.1, 5.2
  var VP9_LEVELS = ['10', '21', '31', '41', '51'];

  function avcCandidates() {
    var list = [];
    for (var p = 0; p < AVC_PROFILES.length; p++) {
      for (var l = 0; l < AVC_LEVELS.length; l++) list.push('avc1.' + AVC_PROFILES[p] + AVC_LEVELS[l]);
    }
    return list;
  }

  function vpCandidates() {
    var list = [];
    for (var i = 0; i < VP9_LEVELS.length; i++) list.push('vp09.00.' + VP9_LEVELS[i] + '.08');
    list.push('vp8');
    return list;
  }

  function probeVideo(VE, codec, w, h, fps, bitrate) {
    return VE.isConfigSupported({
      codec: codec,
      width: w,
      height: h,
      bitrate: bitrate,
      framerate: fps,
      latencyMode: 'quality',
      avc: { format: 'avc' }
    }).then(function (s) {
      return !!(s && s.supported);
    }, function () {
      return false;
    });
  }

  function probeAudio(AE, codec, sampleRate, channels, bitrate) {
    if (!AE) return Promise.resolve(false);
    return AE.isConfigSupported({
      codec: codec,
      sampleRate: sampleRate,
      numberOfChannels: channels,
      bitrate: bitrate
    }).then(function (s) {
      return !!(s && s.supported);
    }, function () {
      return false;
    });
  }

  /* Decides container + codecs. Returns a plan or { ok:false, message }. */
  async function planOutput(o) {
    var VE = getVideoEncoder();
    var AE = getAudioEncoder();
    if (!VE) {
      return {
        ok: false,
        message: 'This browser has no VideoEncoder (WebCodecs). Export needs Chrome 94+, Edge 94+ or Safari 16.4+.'
      };
    }

    var wantAudio = !!(o.audioBuffer || (o.audioClips && o.audioClips.length)) && o.audio !== false;
    var formats = o.format === 'webm' ? ['webm'] : o.format === 'mp4' ? ['mp4'] : ['mp4', 'webm'];

    async function supportedLadder(list) {
      var found = [];
      var seenProfile = {};
      for (var i = 0; i < list.length; i++) {
        var codec = list[i];
        var prof = codec.slice(0, 9); // one level per profile is enough
        if (seenProfile[prof]) continue;
        if (await probeVideo(VE, codec, o.width, o.height, o.fps, o.bitrate)) {
          seenProfile[prof] = true;
          found.push(codec);
        }
      }
      return found;
    }

    var avcList = await supportedLadder(avcCandidates());
    var vpList = await supportedLadder(vpCandidates());
    var avc = avcList.length ? avcList[0] : null;
    var vp = vpList.length ? vpList[0] : null;

    var aac = await probeAudio(AE, 'mp4a.40.2', o.sampleRate, o.channels, o.audioBitrate);
    var opus = await probeAudio(AE, 'opus', o.sampleRate, o.channels, o.audioBitrate);

    var audioDropped = false;
    var audioCodec = null;

    function audioFor(container) {
      if (!wantAudio) return null;
      if (container === 'mp4') {
        if (aac) return 'aac';
        if (opus) return 'opus'; // Opus-in-MP4 ('Opus' sample entry + dOps)
        return null;
      }
      if (opus) return 'opus';
      return null;
    }

    for (var i = 0; i < formats.length; i++) {
      var f = formats[i];
      if (f === 'mp4' && avc) {
        audioCodec = audioFor('mp4');
        if (wantAudio && !audioCodec) audioDropped = true;
        return {
          ok: true,
          container: 'mp4',
          mimeType: 'video/mp4',
          extension: 'mp4',
          videoCodec: avc,
          videoCodecFamily: 'avc',
          videoCandidates: avcList,
          audioCodec: audioCodec,
          audioDropped: audioDropped,
          hasAudioEncoder: !!AE
        };
      }
      if (f === 'webm' && vp) {
        audioCodec = audioFor('webm');
        if (wantAudio && !audioCodec) audioDropped = true;
        return {
          ok: true,
          container: 'webm',
          mimeType: 'video/webm',
          extension: 'webm',
          videoCodec: vp,
          videoCodecFamily: vp.indexOf('vp09') === 0 ? 'vp9' : 'vp8',
          videoCandidates: vpList,
          audioCodec: audioCodec,
          audioDropped: audioDropped,
          hasAudioEncoder: !!AE
        };
      }
    }

    return {
      ok: false,
      message:
        o.format === 'mp4'
          ? 'This browser cannot encode H.264 (no avc1 support in VideoEncoder).'
          : o.format === 'webm'
          ? 'This browser cannot encode VP9 or VP8.'
          : 'No supported video codec found (tried H.264, VP9, VP8).'
    };
  }

  /* Public: what would export() do here? Handy for showing/hiding UI. */
  async function probe(opts) {
    var o = normalize(opts || {});
    var plan = await planOutput(o);
    if (!plan.ok) {
      return {
        supported: false,
        reason: 'not-supported',
        message: plan.message,
        hasVideoEncoder: !!getVideoEncoder(),
        hasAudioEncoder: !!getAudioEncoder()
      };
    }
    return {
      supported: true,
      container: plan.container,
      mimeType: plan.mimeType,
      extension: plan.extension,
      videoCodec: plan.videoCodec,
      audioCodec: plan.audioCodec,
      hasVideoEncoder: true,
      hasAudioEncoder: plan.hasAudioEncoder
    };
  }

  /* =======================================================================
   * timeline audio mix (OfflineAudioContext — renders faster than realtime)
   * ===================================================================== */

  /**
   * clips: [{ buffer: AudioBuffer, start, dur, inPoint, speed, volume,
   *           fadeIn, fadeOut }]
   * Mirrors how the app drives its live Web Audio graph, but off the clock.
   */
  async function mixTimeline(opts) {
    var clips = (opts && opts.clips) || [];
    var duration = Math.max(0, (opts && opts.duration) || 0);
    var sampleRate = (opts && opts.sampleRate) || 48000;
    var channels = (opts && opts.channels) || 2;
    var OAC = getOfflineCtx();
    if (!OAC) throw new Error('OfflineAudioContext is not available');
    if (!clips.length || duration <= 0) {
      return { silent: true, length: 0 };
    }
    var length = Math.max(1, Math.ceil(duration * sampleRate));
    var ctx = new OAC(channels, length, sampleRate);
    var master = ctx.createGain();
    master.gain.value = 1;
    master.connect(ctx.destination);

    for (var i = 0; i < clips.length; i++) {
      var c = clips[i] || {};
      if (!c.buffer) continue;
      var speed = clamp(c.speed == null ? 1 : c.speed, 0.25, 4);
      var start = Math.max(0, c.start || 0);
      if (start >= duration) continue;
      var buf = c.buffer;
      var inPoint = Math.max(0, c.inPoint || 0);
      var dur = c.dur == null ? Math.max(0, (buf.duration - inPoint) / speed) : c.dur;
      dur = Math.min(dur, duration - start);
      if (dur <= 0) continue;

      var src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = speed;

      var g = ctx.createGain();
      var vol = c.volume == null ? 1 : c.volume;
      var fi = Math.max(0, c.fadeIn || 0);
      var fo = Math.max(0, c.fadeOut || 0);
      var end = start + dur;
      if (fi > 0) {
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(vol, start + Math.min(fi, dur));
      } else {
        g.gain.setValueAtTime(vol, start);
      }
      if (fo > 0) {
        var foStart = Math.max(start, end - Math.min(fo, dur));
        g.gain.setValueAtTime(vol, foStart);
        g.gain.linearRampToValueAtTime(0, end);
      }

      src.connect(g);
      g.connect(master);
      // source.start(when, offset, duration) — duration is in buffer time,
      // so it scales with playbackRate.
      var take = Math.min(dur * speed, Math.max(0, buf.duration - inPoint));
      try {
        src.start(start, inPoint, take);
      } catch (e) {
        /* a clip that runs past the buffer is dropped, not fatal */
      }
    }
    return await ctx.startRendering();
  }

  /* Resample / normalise an arbitrary AudioBuffer to the encoder rate. */
  async function conformAudio(buf, sampleRate, channels) {
    if (!buf) return null;
    if (buf.sampleRate === sampleRate && buf.numberOfChannels <= channels) return buf;
    var OAC = getOfflineCtx();
    if (!OAC) return buf;
    var length = Math.max(1, Math.ceil(buf.duration * sampleRate));
    var ctx = new OAC(Math.min(channels, buf.numberOfChannels || channels), length, sampleRate);
    var src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(0);
    return await ctx.startRendering();
  }

  /* =======================================================================
   * MP4 muxer (ISO/IEC 14496-12) — hand written, no dependencies
   * ===================================================================== */

  function u8() {
    var a = new Uint8Array(arguments.length);
    for (var i = 0; i < arguments.length; i++) a[i] = arguments[i] & 0xff;
    return a;
  }

  function u16(n) {
    return new Uint8Array([(n >>> 8) & 0xff, n & 0xff]);
  }

  function u32(n) {
    return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
  }

  function i32(n) {
    return u32(n < 0 ? n + 0x100000000 : n);
  }

  function u64(n) {
    var hi = Math.floor(n / 0x100000000);
    var lo = n >>> 0;
    return concat([u32(hi), u32(lo)]);
  }

  function fourcc(s) {
    var a = new Uint8Array(4);
    for (var i = 0; i < 4; i++) a[i] = s.charCodeAt(i) & 0xff;
    return a;
  }

  function box(type) {
    var body = concat(Array.prototype.slice.call(arguments, 1));
    return concat([u32(body.length + 8), fourcc(type), body]);
  }

  function fullBox(type, version, flags) {
    var body = concat(Array.prototype.slice.call(arguments, 3));
    var f = flags || 0;
    var head = concat([u8(version & 0xff), u8((f >>> 16) & 0xff), u8((f >>> 8) & 0xff), u8(f & 0xff), body]);
    return concat([u32(head.length + 8), fourcc(type), head]);
  }

  var UNITY_MATRIX = concat([
    u32(0x00010000), u32(0), u32(0),
    u32(0), u32(0x00010000), u32(0),
    u32(0), u32(0), u32(0x40000000)
  ]);

  /* run-length encode sample durations -> stts */
  function sttsBox(durs) {
    var runs = [];
    for (var i = 0; i < durs.length; i++) {
      var last = runs[runs.length - 1];
      if (last && last[1] === durs[i]) last[0]++;
      else runs.push([1, durs[i]]);
    }
    var parts = [u32(runs.length)];
    for (var j = 0; j < runs.length; j++) parts.push(u32(runs[j][0]), u32(runs[j][1]));
    return fullBox.apply(null, ['stts', 0, 0].concat(parts));
  }

  function stscBox(counts) {
    var runs = [];
    for (var i = 0; i < counts.length; i++) {
      var last = runs[runs.length - 1];
      if (last && last[1] === counts[i]) continue;
      runs.push([i + 1, counts[i]]);
    }
    var parts = [u32(runs.length)];
    for (var j = 0; j < runs.length; j++) parts.push(u32(runs[j][0]), u32(runs[j][1]), u32(1));
    return fullBox.apply(null, ['stsc', 0, 0].concat(parts));
  }

  function stszBox(sizes) {
    var parts = [u32(0), u32(sizes.length)];
    for (var i = 0; i < sizes.length; i++) parts.push(u32(sizes[i]));
    return fullBox.apply(null, ['stsz', 0, 0].concat(parts));
  }

  function stcoBox(offsets) {
    var parts = [u32(offsets.length)];
    for (var i = 0; i < offsets.length; i++) parts.push(u32(offsets[i]));
    return fullBox.apply(null, ['stco', 0, 0].concat(parts));
  }

  function co64Box(offsets) {
    var parts = [u32(offsets.length)];
    for (var i = 0; i < offsets.length; i++) parts.push(u64(offsets[i]));
    return fullBox.apply(null, ['co64', 0, 0].concat(parts));
  }

  function stssBox(nums) {
    var parts = [u32(nums.length)];
    for (var i = 0; i < nums.length; i++) parts.push(u32(nums[i]));
    return fullBox.apply(null, ['stss', 0, 0].concat(parts));
  }

  /* MPEG-4 descriptor with the 1-4 byte base-128 length encoding */
  function descriptor(tag, payload) {
    var len = payload.length;
    var lenBytes;
    if (len < 0x80) lenBytes = u8(len);
    else if (len < 0x4000) lenBytes = u8(0x80 | (len >> 7), len & 0x7f);
    else if (len < 0x200000) lenBytes = u8(0x80 | (len >> 14), 0x80 | ((len >> 7) & 0x7f), len & 0x7f);
    else lenBytes = u8(0x80 | (len >> 21), 0x80 | ((len >> 14) & 0x7f), 0x80 | ((len >> 7) & 0x7f), len & 0x7f);
    return concat([u8(tag), lenBytes, payload]);
  }

  function esdsBox(asc, avgBitrate) {
    var br = Math.max(1, avgBitrate);
    var dcd = descriptor(
      0x04,
      concat([
        u8(0x40), // objectTypeIndication: MPEG-4 Audio
        u8(0x15), // streamType: AudioStream, upStream 0, reserved 1
        u8(0, 0, 0), // bufferSizeDB
        u32(br), // maxBitrate
        u32(br), // avgBitrate
        descriptor(0x05, asc) // DecoderSpecificInfo = AudioSpecificConfig
      ])
    );
    var esd = descriptor(0x03, concat([u16(1), u8(0), dcd, descriptor(0x06, u8(0x02))]));
    return fullBox('esds', 0, 0, esd);
  }

  /* AudioSpecificConfig for AAC-LC when the encoder gave us none */
  function makeASC(sampleRate, channels) {
    var rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    var idx = rates.indexOf(sampleRate);
    if (idx < 0) idx = 3; // 48k
    var objType = 2; // AAC-LC
    var v = (objType << 11) | (idx << 7) | (channels << 3);
    return u8((v >>> 8) & 0xff, v & 0xff);
  }

  function avc1Entry(width, height, avcC) {
    var body = concat([
      new Uint8Array(6), u16(1), // data_reference_index
      u16(0), u16(0), u32(0), u32(0), u32(0), // pre_defined / reserved
      u16(width), u16(height),
      u32(0x00480000), u32(0x00480000), // 72 dpi
      u32(0),
      u16(1), // frame_count
      new Uint8Array(32), // compressorname
      u16(0x0018), u16(0xffff), // depth, pre_defined
      box('avcC', avcC)
    ]);
    return box('avc1', body);
  }

  function mp4aEntry(sampleRate, channels, asc, bitrate) {
    var body = concat([
      new Uint8Array(6), u16(1),
      u32(0), u32(0),
      u16(channels), u16(16), u16(0), u16(0),
      u32((sampleRate & 0xffff) << 16),
      esdsBox(asc, bitrate)
    ]);
    return box('mp4a', body);
  }

  function opusEntry(sampleRate, channels, preSkip, inputRate) {
    var dOps = concat([
      u8(0), // Version
      u8(channels),
      u16(preSkip),
      u32(inputRate || sampleRate),
      u16(0), // OutputGain
      u8(0) // ChannelMappingFamily
    ]);
    var body = concat([
      new Uint8Array(6), u16(1),
      u32(0), u32(0),
      u16(channels), u16(16), u16(0), u16(0),
      u32((sampleRate & 0xffff) << 16),
      box('dOps', dOps)
    ]);
    return box('Opus', body);
  }

  /* Builds the sample table + trak for one track. */
  function makeTrak(t) {
    var isVideo = t.kind === 'video';
    var mediaDuration = t.mediaDuration;
    var trakParts = [
      // tkhd
      fullBox(
        'tkhd',
        0,
        7, // enabled | in movie | in preview
        u32(0), u32(0), // creation, modification
        u32(t.trackId),
        u32(0),
        u32(Math.round((mediaDuration / t.timescale) * 1000)), // duration in movie timescale
        u32(0), u32(0),
        u16(0), u16(0), // layer, alternate_group
        isVideo ? u16(0) : u16(0x0100), // volume
        u16(0),
        UNITY_MATRIX,
        u32(isVideo ? t.width << 16 : 0),
        u32(isVideo ? t.height << 16 : 0)
      ),
      // mdia
      box(
        'mdia',
        fullBox('mdhd', 0, 0, u32(0), u32(0), u32(t.timescale), u32(mediaDuration), u16(0x55c4), u16(0)),
        fullBox(
          'hdlr',
          0,
          0,
          u32(0),
          fourcc(isVideo ? 'vide' : 'soun'),
          u32(0), u32(0), u32(0),
          new Uint8Array([0x56, 0x69, 0x64, 0x65, 0x6f, 0x48, 0x61, 0x6e, 0x64, 0x6c, 0x65, 0x72, 0x00])
        ),
        box(
          'minf',
          isVideo
            ? fullBox('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0))
            : fullBox('smhd', 0, 0, u16(0), u16(0)),
          box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))),
          box(
            'stbl',
            fullBox('stsd', 0, 0, u32(1), t.sampleEntry),
            sttsBox(t.durations),
            stscBox(t.samplesPerChunk),
            stszBox(t.sizes),
            t.offsets64 ? co64Box(t.offsets) : stcoBox(t.offsets),
            t.syncSamples && t.syncSamples.length && t.syncSamples.length !== t.sizes.length
              ? stssBox(t.syncSamples)
              : new Uint8Array(0)
          )
        )
      )
    ];
    return box('trak', concat(trakParts));
  }

  /**
   * muxMP4({ video, audio, width, height })
   *   video: { codec:'avc', description:Uint8Array, chunks:[{data,timestamp,duration,key}], timescale }
   *   audio: { codec:'aac'|'opus', sampleRate, channels, description, chunks, preSkip }
   * chunks[].timestamp is microseconds.
   */
  function muxMP4(spec) {
    var v = spec.video;
    var a = spec.audio || null;
    var vTimescale = v.timescale || 90000;
    var movieTimescale = 1000;

    function prep(track, timescale, isVideo) {
      var chunks = track.chunks;
      var n = chunks.length;
      var ts = new Array(n), durs = new Array(n), sizes = new Array(n);
      for (var i = 0; i < n; i++) {
        ts[i] = Math.round((chunks[i].timestamp * timescale) / 1e6);
        sizes[i] = chunks[i].data.length;
      }
      for (var j = 0; j < n; j++) {
        if (j < n - 1) durs[j] = Math.max(1, ts[j + 1] - ts[j]);
        else durs[j] = j > 0 ? durs[j - 1] : Math.max(1, Math.round(timescale / 30));
      }
      var mediaDuration = 0;
      for (var k = 0; k < n; k++) mediaDuration += durs[k];
      return { ts: ts, durs: durs, sizes: sizes, mediaDuration: mediaDuration, isVideo: isVideo };
    }

    var vp = prep(v, vTimescale, true);
    var ap = a ? prep(a, a.sampleRate, false) : null;

    // Chunk the samples (~1s per chunk) so video and audio interleave in mdat.
    function chunkify(p, timescale) {
      var per = Math.max(1, Math.round(timescale * 1)); // ~1 second of samples
      var out = [], cur = null;
      for (var i = 0; i < p.sizes.length; i++) {
        if (!cur || cur.count >= per) {
          cur = { start: i, count: 0, bytes: 0, time: p.ts[i] };
          out.push(cur);
        }
        cur.count++;
        cur.bytes += p.sizes[i];
      }
      return out;
    }

    var vChunks = chunkify(vp, vTimescale);
    var aChunks = ap ? chunkify(ap, a.sampleRate) : [];

    // ftyp is fixed-size, so offsets can be computed before mdat is built.
    var ftyp = box('ftyp', fourcc('isom'), u32(0x200), fourcc('isom'), fourcc('iso2'), fourcc('avc1'), fourcc('mp41'));

    var pieces = []; // { track:'v'|'a', chunk }
    var vi = 0, ai = 0;
    while (vi < vChunks.length || ai < aChunks.length) {
      var vt = vi < vChunks.length ? vChunks[vi].time / vTimescale : Infinity;
      var at = ai < aChunks.length ? aChunks[ai].time / a.sampleRate : Infinity;
      if (vt <= at) pieces.push({ kind: 'v', chunk: vChunks[vi++] });
      else pieces.push({ kind: 'a', chunk: aChunks[ai++] });
    }

    var offset = ftyp.length + 8; // + mdat header
    var vOffsets = [], aOffsets = [], mdatParts = [];
    for (var p = 0; p < pieces.length; p++) {
      var pc = pieces[p];
      var off = offset;
      var bytes = 0;
      for (var s = pc.chunk.start; s < pc.chunk.start + pc.chunk.count; s++) {
        var data = (pc.kind === 'v' ? v : a).chunks[s].data;
        mdatParts.push(data);
        bytes += data.length;
      }
      offset += bytes;
      if (pc.kind === 'v') vOffsets.push(off);
      else aOffsets.push(off);
    }
    var mdatPayload = concat(mdatParts);
    var mdat = concat([u32(mdatPayload.length + 8), fourcc('mdat'), mdatPayload]);

    function samplesPerChunk(list) {
      return list.map(function (c) { return c.count; });
    }

    var syncSamples = [];
    for (var q = 0; q < v.chunks.length; q++) if (v.chunks[q].key) syncSamples.push(q + 1);

    var desc = v.description || new Uint8Array(0);
    var vTrak = makeTrak({
      kind: 'video',
      trackId: 1,
      timescale: vTimescale,
      mediaDuration: vp.mediaDuration,
      width: spec.width,
      height: spec.height,
      durations: vp.durs,
      sizes: vp.sizes,
      offsets: vOffsets,
      samplesPerChunk: samplesPerChunk(vChunks),
      syncSamples: syncSamples,
      sampleEntry: avc1Entry(spec.width, spec.height, desc)
    });

    var traks = [vTrak];
    if (a) {
      var aEntry =
        a.codec === 'opus'
          ? opusEntry(a.sampleRate, a.channels, a.preSkip || 312, a.sampleRate)
          : mp4aEntry(a.sampleRate, a.channels, a.description && a.description.length ? a.description : makeASC(a.sampleRate, a.channels), spec.audioBitrate || 128000);
      traks.push(
        makeTrak({
          kind: 'audio',
          trackId: 2,
          timescale: a.sampleRate,
          mediaDuration: ap.mediaDuration,
          durations: ap.durs,
          sizes: ap.sizes,
          offsets: aOffsets,
          samplesPerChunk: samplesPerChunk(aChunks),
          syncSamples: null,
          sampleEntry: aEntry
        })
      );
    }

    var movieDuration = Math.max(
      Math.round((vp.mediaDuration / vTimescale) * movieTimescale),
      ap ? Math.round((ap.mediaDuration / a.sampleRate) * movieTimescale) : 0
    );

    var mvhd = fullBox(
      'mvhd',
      0,
      0,
      u32(0), u32(0),
      u32(movieTimescale),
      u32(movieDuration),
      u32(0x00010000), // rate
      u16(0x0100), // volume
      u16(0), u32(0), u32(0),
      UNITY_MATRIX,
      new Uint8Array(24), // pre_defined
      u32(traks.length + 1) // next_track_ID
    );

    var moov = box('moov', mvhd, concat(traks));
    return concat([ftyp, mdat, moov]);
  }

  /* =======================================================================
   * WebM muxer (EBML / Matroska) — hand written, no dependencies
   * ===================================================================== */

  function idBytes(n) {
    var bytes = [];
    while (n > 0) {
      bytes.unshift(n & 0xff);
      n = Math.floor(n / 256);
    }
    return Uint8Array.from(bytes);
  }

  function vintSize(n) {
    var len = 1;
    while (n >= Math.pow(2, 7 * len) - 1) len++;
    var b = new Uint8Array(len);
    var v = n;
    for (var i = len - 1; i >= 0; i--) {
      b[i] = v & 0xff;
      v = Math.floor(v / 256);
    }
    b[0] |= 0x80 >> (len - 1);
    return b;
  }

  function ebml(id, payload) {
    var p = payload instanceof Uint8Array ? payload : concat(payload);
    return concat([idBytes(id), vintSize(p.length), p]);
  }

  function ebmlUint(id, n) {
    var bytes = [];
    var v = n;
    do {
      bytes.unshift(v & 0xff);
      v = Math.floor(v / 256);
    } while (v > 0);
    return ebml(id, Uint8Array.from(bytes));
  }

  function ebmlFloat(id, n) {
    var b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, n, false);
    return ebml(id, b);
  }

  function ebmlStr(id, s) {
    var b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0x7f;
    return ebml(id, b);
  }

  function trackNumberVint(n) {
    // 1 -> 0x81, 2 -> 0x82 (single byte for tracks < 127)
    return Uint8Array.from([0x80 | (n & 0x7f)]);
  }

  function simpleBlock(track, relMs, key, data) {
    var head = new Uint8Array(4);
    head.set(trackNumberVint(track), 0);
    var rel = clamp(relMs, -32768, 32767);
    head[1] = (rel >> 8) & 0xff;
    head[2] = rel & 0xff;
    head[3] = key ? 0x80 : 0x00;
    return ebml(0xa3, concat([head, data]));
  }

  function muxWebM(spec) {
    var v = spec.video;
    var a = spec.audio || null;
    var fps = spec.fps || 30;

    var blocks = [];
    var i;
    for (i = 0; i < v.chunks.length; i++) {
      var c = v.chunks[i];
      blocks.push({ track: 1, ms: Math.round(c.timestamp / 1000), key: !!c.key, data: c.data });
    }
    if (a) {
      for (i = 0; i < a.chunks.length; i++) {
        var ac = a.chunks[i];
        blocks.push({ track: 2, ms: Math.round(ac.timestamp / 1000), key: true, data: ac.data });
      }
    }
    blocks.sort(function (x, y) { return x.ms - y.ms || x.track - y.track; });

    // One cluster per video keyframe, hard-capped at 5s so relative
    // block timecodes always fit in an int16 of milliseconds.
    var clusters = [];
    var cur = null;
    for (i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      var startNew =
        !cur ||
        (b.track === 1 && b.key) ||
        b.ms - cur.base > 5000;
      if (startNew) {
        cur = { base: b.ms, blocks: [] };
        clusters.push(cur);
      }
      cur.blocks.push(b);
    }

    var clusterBytes = clusters.map(function (cl) {
      var parts = [ebmlUint(0xe7, cl.base)];
      for (var j = 0; j < cl.blocks.length; j++) {
        var bb = cl.blocks[j];
        parts.push(simpleBlock(bb.track, bb.ms - cl.base, bb.key, bb.data));
      }
      return ebml(0x1f43b675, concat(parts));
    });

    var durationMs = spec.durationMs || (v.chunks.length ? Math.round((v.chunks[v.chunks.length - 1].timestamp + (v.chunks[v.chunks.length - 1].duration || 0)) / 1000) : 0);

    var header = ebml(
      0x1a45dfa3,
      concat([
        ebmlUint(0x4286, 1),
        ebmlUint(0x42f7, 1),
        ebmlUint(0x42f2, 4),
        ebmlUint(0x42f3, 8),
        ebmlStr(0x4282, 'webm'),
        ebmlUint(0x4287, 4),
        ebmlUint(0x4285, 2)
      ])
    );

    var info = ebml(
      0x1549a966,
      concat([
        ebmlUint(0x2ad7b1, 1000000), // TimecodeScale: 1 ms
        ebmlStr(0x4d80, 'VitarExport'),
        ebmlStr(0x5741, 'VitarExport ' + VERSION),
        ebmlFloat(0x4489, durationMs)
      ])
    );

    var vTrack = ebml(
      0xae,
      concat([
        ebmlUint(0xd7, 1),
        ebmlUint(0x73c5, 1),
        ebmlUint(0x83, 1), // video
        ebmlUint(0x9c, 0), // no lacing
        ebmlStr(0x86, v.codec === 'vp9' ? 'V_VP9' : 'V_VP8'),
        ebmlUint(0x23e383, Math.round(1e9 / fps)),
        ebml(0xe0, concat([ebmlUint(0xb0, spec.width), ebmlUint(0xba, spec.height)]))
      ])
    );

    var trackParts = [vTrack];
    if (a) {
      var opusHead = a.description && a.description.length ? a.description : null;
      if (!opusHead) {
        // OpusHead: magic, version, channels, pre-skip, input rate, gain, mapping
        var oh = new Uint8Array(19);
        oh.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], 0); // "OpusHead"
        oh[8] = 1; // version
        oh[9] = a.channels & 0xff;
        var ps = a.preSkip || 312;
        oh[10] = ps & 0xff;
        oh[11] = (ps >> 8) & 0xff;
        var ir = a.sampleRate || 48000;
        oh[12] = ir & 0xff;
        oh[13] = (ir >> 8) & 0xff;
        oh[14] = (ir >> 16) & 0xff;
        oh[15] = (ir >> 24) & 0xff;
        oh[16] = 0;
        oh[17] = 0;
        oh[18] = 0;
        opusHead = oh;
      }
      trackParts.push(
        ebml(
          0xae,
          concat([
            ebmlUint(0xd7, 2),
            ebmlUint(0x73c5, 2),
            ebmlUint(0x83, 2), // audio
            ebmlUint(0x9c, 0),
            ebmlStr(0x86, 'A_OPUS'),
            ebml(0x63a2, opusHead), // CodecPrivate
            ebml(
              0xe1,
              concat([ebmlFloat(0xb5, a.sampleRate || 48000), ebmlUint(0x9f, a.channels || 2)])
            )
          ])
        )
      );
    }

    var tracks = ebml(0x1654ae6b, concat(trackParts));
    var segmentBody = concat([info, tracks].concat(clusterBytes));
    var segment = ebml(0x18538067, segmentBody);

    return concat([header, segment]);
  }

  /* =======================================================================
   * encoding
   * ===================================================================== */

  function normalize(opts) {
    var o = opts || {};
    var w = Math.max(2, Math.round(o.width || (o.canvas && o.canvas.width) || 1280));
    var h = Math.max(2, Math.round(o.height || (o.canvas && o.canvas.height) || 720));
    // even dimensions keep every codec happy
    w -= w % 2;
    h -= h % 2;
    var fps = clamp(o.fps || 30, 1, 120);
    var bitrate = Math.round(o.bitrate || Math.min(40e6, Math.max(1.5e6, w * h * fps * 0.1)));
    return {
      canvas: o.canvas || null,
      renderFrame: o.renderFrame || null,
      duration: Math.max(0, +o.duration || 0),
      fps: fps,
      width: w,
      height: h,
      bitrate: bitrate,
      audioBitrate: Math.round(o.audioBitrate || 128000),
      sampleRate: o.sampleRate || 48000,
      channels: clamp(o.channels || 2, 1, 2),
      format: o.format || 'auto',
      audio: o.audio !== false,
      audioBuffer: o.audioBuffer || null,
      audioClips: o.audioClips || null,
      keyframeInterval: Math.max(0.25, o.keyframeInterval || 2),
      onProgress: typeof o.onProgress === 'function' ? o.onProgress : null,
      signal: o.signal || null,
      hardwareAcceleration: o.hardwareAcceleration || 'no-preference'
    };
  }

  function copyChunk(chunk) {
    var u8a = new Uint8Array(chunk.byteLength);
    chunk.copyTo(u8a);
    return u8a;
  }

  /* Waits until the encoder has drained a little, without busy-waiting. */
  async function drain(encoder, below) {
    var guard = 0;
    while (encoder.encodeQueueSize > below && guard++ < 2000) {
      await sleep(1);
    }
  }

  function scaleCanvasIfNeeded(canvas, width, height) {
    if (canvas.width === width && canvas.height === height) return canvas;
    var scratch =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : (function () {
            var c = document.createElement('canvas');
            c.width = width;
            c.height = height;
            return c;
          })();
    var sctx = scratch.getContext('2d');
    return {
      __scratch: true,
      canvas: scratch,
      copy: function () {
        sctx.clearRect(0, 0, width, height);
        sctx.drawImage(canvas, 0, 0, width, height);
        return scratch;
      }
    };
  }

  /* Opens an encoder on the first candidate codec that both isConfigSupported()
     liked and configure() accepts. Browsers do disagree about the second part. */
  function openVideoEncoder(o, plan) {
    var VE = getVideoEncoder();
    var candidates = plan.videoCandidates && plan.videoCandidates.length ? plan.videoCandidates : [plan.videoCodec];
    var lastError = null;
    for (var i = 0; i < candidates.length; i++) {
      var state = { chunks: [], description: null, error: null, codec: candidates[i] };
      var enc;
      try {
        enc = new VE({
          output: function (chunk, meta) {
            if (meta && meta.decoderConfig && meta.decoderConfig.description) {
              state.description = new Uint8Array(meta.decoderConfig.description);
            }
            state.chunks.push({
              data: copyChunk(chunk),
              timestamp: chunk.timestamp,
              duration: chunk.duration || 0,
              key: chunk.type === 'key'
            });
          },
          error: function (e) {
            state.error = e;
          }
        });
        enc.configure({
          codec: candidates[i],
          width: o.width,
          height: o.height,
          bitrate: o.bitrate,
          framerate: o.fps,
          latencyMode: 'quality',
          hardwareAcceleration: o.hardwareAcceleration,
          avc: { format: 'avc' }
        });
        state.encoder = enc;
        return state;
      } catch (e) {
        lastError = e;
        try { if (enc && enc.state !== 'closed') enc.close(); } catch (e2) {}
      }
    }
    throw lastError || new Error('No encoder configuration was accepted');
  }

  async function encodeVideo(o, plan, report) {
    var vs = openVideoEncoder(o, plan);
    var encoder = vs.encoder;
    var chunks = vs.chunks;
    var usedCodec = vs.codec;

    function checkError() {
      if (vs.error) throw vs.error;
    }

    var frameCount = Math.max(1, Math.round(o.duration * o.fps));
    var frameDurUs = 1e6 / o.fps;
    var keyEvery = Math.max(1, Math.round(o.fps * o.keyframeInterval));
    var scratch = scaleCanvasIfNeeded(o.canvas, o.width, o.height);
    var canvasForFrame = scratch.__scratch ? scratch.canvas : o.canvas;

    for (var i = 0; i < frameCount; i++) {
      checkError();
      if (o.signal && o.signal.aborted) {
        try { encoder.close(); } catch (e) {}
        return { aborted: true, chunks: chunks };
      }
      var time = i / o.fps;
      if (o.renderFrame) await o.renderFrame(time, i);
      if (scratch.__scratch) scratch.copy();
      var frame = new VideoFrame(canvasForFrame, {
        timestamp: Math.round(i * frameDurUs),
        duration: Math.round(frameDurUs)
      });
      encoder.encode(frame, { keyFrame: i % keyEvery === 0 });
      frame.close();
      if (encoder.encodeQueueSize > 6) await drain(encoder, 3);
      if (report && (i % 4 === 0 || i === frameCount - 1)) {
        report('video', (i + 1) / frameCount, { frame: i + 1, frames: frameCount });
      }
    }
    await encoder.flush();
    checkError();
    try { encoder.close(); } catch (e) {}

    if (!chunks.length) throw new Error('VideoEncoder produced no frames');

    return {
      chunks: chunks,
      description: vs.description,
      timescale: 90000,
      codec: plan.videoCodecFamily,
      videoCodec: usedCodec
    };
  }

  async function encodeAudio(o, plan, audioBuffer, report) {
    var AE = getAudioEncoder();
    if (!AE || !audioBuffer) return null;

    var sampleRate = o.sampleRate;
    var src = await conformAudio(audioBuffer, sampleRate, o.channels);
    var nch = Math.min(o.channels, src.numberOfChannels || 1);
    var totalFrames = src.length;
    var frameSize = plan.audioCodec === 'aac' ? 1024 : 960; // Opus: 20 ms @ 48k

    var chunks = [];
    var error = null;
    var description = null;

    var encoder = new AE({
      output: function (chunk, meta) {
        if (meta && meta.decoderConfig && meta.decoderConfig.description) {
          description = new Uint8Array(meta.decoderConfig.description);
        }
        chunks.push({
          data: copyChunk(chunk),
          timestamp: chunk.timestamp,
          duration: chunk.duration || 0,
          key: true
        });
      },
      error: function (e) {
        error = e;
      }
    });

    encoder.configure({
      codec: plan.audioCodec === 'aac' ? 'mp4a.40.2' : 'opus',
      sampleRate: sampleRate,
      numberOfChannels: nch,
      bitrate: o.audioBitrate
    });

    var chans = [];
    for (var c = 0; c < nch; c++) chans.push(src.getChannelData(c));

    for (var pos = 0; pos < totalFrames; pos += frameSize) {
      if (error) throw error;
      var n = Math.min(frameSize, totalFrames - pos);
      var data = new Float32Array(frameSize * nch); // planar, zero-padded tail
      for (var ch = 0; ch < nch; ch++) {
        data.set(chans[ch].subarray(pos, pos + n), ch * frameSize);
      }
      var ad = new AudioData({
        format: 'f32-planar',
        sampleRate: sampleRate,
        numberOfFrames: frameSize,
        numberOfChannels: nch,
        timestamp: Math.round((pos / sampleRate) * 1e6),
        data: data
      });
      encoder.encode(ad);
      ad.close();
      if (encoder.encodeQueueSize > 24) await drain(encoder, 8);
      if (report && pos % (frameSize * 50) === 0) {
        report('audio', pos / totalFrames, {});
      }
    }
    await encoder.flush();
    if (error) throw error;
    try { encoder.close(); } catch (e) {}

    if (!chunks.length) return null;

    var preSkip = 312; // OpusHead bytes 10-11, when the encoder gave us one
    if (description && description.length >= 12) preSkip = description[10] | (description[11] << 8);

    return {
      chunks: chunks,
      description: description,
      codec: plan.audioCodec,
      sampleRate: sampleRate,
      channels: nch,
      preSkip: preSkip
    };
  }

  /* =======================================================================
   * public entry point
   * ===================================================================== */

  async function exportVideo(options) {
    var t0 = now();
    var o = normalize(options);

    if (!o.canvas) return fail('no-canvas', 'export() needs a canvas to draw frames onto.');
    if (!o.renderFrame) return fail('no-render', 'export() needs a renderFrame(time) callback.');
    if (!(o.duration > 0)) return fail('empty-timeline', 'Nothing to export: duration is 0.');

    var plan = await planOutput(o);
    if (!plan.ok) {
      return fail('not-supported', plan.message, {
        fallback: 'mediarecorder',
        hasVideoEncoder: !!getVideoEncoder(),
        hasAudioEncoder: !!getAudioEncoder()
      });
    }

    var lastReport = 0;
    function report(phase, p, extra) {
      if (!o.onProgress) return;
      var t = now();
      if (t - lastReport < 40 && p < 1) return; // don't drown the UI in events
      lastReport = t;
      var overall = phase === 'video' ? p * 0.82 : phase === 'audio' ? 0.82 + p * 0.13 : 0.95;
      o.onProgress({
        phase: phase,
        progress: clamp(overall, 0, 1),
        elapsedMs: Math.round(t - t0),
        container: plan.container,
        videoCodec: plan.videoCodec,
        audioCodec: plan.audioCodec,
        frame: extra && extra.frame,
        frames: extra && extra.frames
      });
    }

    try {
      if (o.onProgress) {
        o.onProgress({ phase: 'prepare', progress: 0, container: plan.container, videoCodec: plan.videoCodec, audioCodec: plan.audioCodec });
      }

      // ---- audio first (cheap, and it tells us if we have any)
      var audioBuffer = o.audioBuffer;
      if (!audioBuffer && o.audioClips && o.audioClips.length) {
        audioBuffer = await mixTimeline({
          clips: o.audioClips,
          duration: o.duration,
          sampleRate: o.sampleRate,
          channels: o.channels
        });
      }
      if (audioBuffer && (!audioBuffer.length || audioBuffer.silent)) audioBuffer = null;

      var audioEncoded = null;
      if (audioBuffer && plan.audioCodec) {
        audioEncoded = await encodeAudio(o, plan, audioBuffer, report);
      }

      // ---- video
      var videoEncoded = await encodeVideo(o, plan, report);
      if (videoEncoded.aborted) return fail('aborted', 'Export was cancelled.', { fallback: false });

      if (o.onProgress) o.onProgress({ phase: 'mux', progress: 0.95, container: plan.container });

      // ---- mux
      var spec = {
        video: {
          codec: plan.videoCodecFamily,
          description: videoEncoded.description,
          chunks: videoEncoded.chunks,
          timescale: videoEncoded.timescale
        },
        audio: audioEncoded,
        width: o.width,
        height: o.height,
        fps: o.fps,
        durationMs: Math.round(o.duration * 1000),
        audioBitrate: o.audioBitrate
      };

      var bytes = plan.container === 'mp4' ? muxMP4(spec) : muxWebM(spec);
      var blob = new Blob([bytes], { type: plan.mimeType });

      var elapsed = now() - t0;
      if (o.onProgress) o.onProgress({ phase: 'done', progress: 1, elapsedMs: Math.round(elapsed) });

      return {
        ok: true,
        blob: blob,
        container: plan.container,
        mimeType: plan.mimeType,
        extension: plan.extension,
        videoCodec: videoEncoded.videoCodec || plan.videoCodec,
        videoCodecFamily: plan.videoCodecFamily,
        audioCodec: plan.audioCodec,
        audioDropped: !!plan.audioDropped,
        width: o.width,
        height: o.height,
        fps: o.fps,
        duration: o.duration,
        frames: videoEncoded.chunks.length,
        audioChunks: audioEncoded ? audioEncoded.chunks.length : 0,
        size: blob.size,
        elapsedMs: Math.round(elapsed),
        realtimeFactor: elapsed > 0 ? +((o.duration * 1000) / elapsed).toFixed(2) : null
      };
    } catch (e) {
      var msg = e && e.message ? e.message : String(e);
      return fail('encode-failed', msg, { fallback: 'mediarecorder', error: msg });
    }
  }

  /* =======================================================================
   * global
   * ===================================================================== */

  var api = {
    version: VERSION,
    export: exportVideo,
    probe: probe,
    mixTimeline: mixTimeline,
    isSupported: function (opts) {
      return probe(opts).then(function (p) { return p.supported; });
    },
    // exposed for the headless test; not part of the public contract
    _internal: {
      muxMP4: muxMP4,
      muxWebM: muxWebM,
      planOutput: planOutput,
      normalize: normalize,
      mixTimeline: mixTimeline
    }
  };

  root.VitarExport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
