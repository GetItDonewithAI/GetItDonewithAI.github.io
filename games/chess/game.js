/*
 * game.js - drawing, input, sound and saving for the chess game.
 * All chess rules live in engine.js; this file only asks the engine questions.
 */
(function () {
  'use strict';

  var Engine = ChessEngineFactory();
  var FILES = 'abcdefgh';
  var LEVELS = ['beginner', 'easy', 'medium', 'hard'];
  var LEVEL_NAME = { beginner: 'Beginner', easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  var PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

  // ===================================================================
  // Storage (every call wrapped: private mode / disabled storage)
  // ===================================================================
  var Store = {
    get: function (key, fallback) {
      try {
        var v = localStorage.getItem('chess.' + key);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { localStorage.setItem('chess.' + key, JSON.stringify(value)); } catch (e) { /* ignore */ }
    },
    remove: function (key) {
      try { localStorage.removeItem('chess.' + key); } catch (e) { /* ignore */ }
    }
  };

  var settings = {
    theme: Store.get('theme', 'classic') === 'lake' ? 'lake' : 'classic',
    muted: !!Store.get('muted', false)
  };
  var record = Store.get('record', null);
  if (!record || typeof record !== 'object') record = {};
  LEVELS.forEach(function (l) {
    var r = record[l] || {};
    record[l] = { w: r.w | 0, l: r.l | 0, d: r.d | 0 };
  });
  var setup = Store.get('setup', null) || {};
  setup = {
    mode: setup.mode === '2p' ? '2p' : 'cpu',
    level: LEVELS.indexOf(setup.level) >= 0 ? setup.level : 'easy',
    side: ['w', 'b', 'r'].indexOf(setup.side) >= 0 ? setup.side : 'w',
    autoFlip: !!setup.autoFlip
  };

  // ===================================================================
  // Piece artwork (inline SVG, 100x100 viewBox)
  // ===================================================================
  function classicSVG(color, type) {
    var F = color === 'w' ? '#fbf8ef' : '#2a2a2a';
    var S = color === 'w' ? '#1b1b1b' : '#050505';
    var D = color === 'w' ? '#1b1b1b' : '#d9d9d9';
    var base = '<path d="M20 81 H80 Q82 81 82 84 V87 Q82 90 79 90 H21 Q18 90 18 87 V84 Q18 81 20 81Z"/>';
    var body = {
      p: '<circle cx="50" cy="27" r="12.5"/>' +
         '<path d="M37 44 Q50 38 63 44 L60 50 H40Z"/>' +
         '<path d="M41 50 C42 63 35 72 27 81 H73 C65 72 58 63 59 50Z"/>' + base,
      r: '<path d="M30 35 V14 H39 V21 H46 V14 H54 V21 H61 V14 H70 V35Z"/>' +
         '<path d="M30 35 L36 41 H64 L70 35Z"/>' +
         '<path d="M36 41 L34 71 H66 L64 41Z"/>' +
         '<path d="M30 81 L33 71 H67 L70 81Z"/>' + base +
         '<path d="M36 35 H64" fill="none" stroke="' + D + '" stroke-width="2"/>',
      b: '<circle cx="50" cy="12" r="6"/>' +
         '<path d="M50 18 C34 30 32 46 39 56 H61 C68 46 66 30 50 18Z"/>' +
         '<path d="M37 56 H63 L60 63 H40Z"/>' +
         '<path d="M41 63 C42 71 35 76 28 81 H72 C65 76 58 71 59 63Z"/>' + base +
         '<path d="M55 29 L45 44" fill="none" stroke="' + D + '" stroke-width="3.5" stroke-linecap="round"/>',
      n: '<path d="M30 81 C30 67 41 60 46 50 C40 54 34 56 30 58 C25 62 17 59 16 53 C15 48 18 45 22 42 L35 28 C38 21 42 17 46 16 L48 7 L55 15 C67 19 75 32 77 48 C79 61 75 72 73 81 Z"/>' + base +
         '<circle cx="41" cy="30" r="3" fill="' + D + '" stroke="none"/>' +
         '<circle cx="22" cy="50" r="1.8" fill="' + D + '" stroke="none"/>' +
         '<path d="M59 21 C67 30 71 42 71 58" fill="none" stroke="' + D + '" stroke-width="2.5" stroke-linecap="round"/>',
      q: '<circle cx="14" cy="25" r="5.5"/><circle cx="31" cy="16" r="5.5"/><circle cx="50" cy="11" r="5.5"/><circle cx="69" cy="16" r="5.5"/><circle cx="86" cy="25" r="5.5"/>' +
         '<path d="M24 62 L15 30 L33 48 L31 21 L44 44 L50 16 L56 44 L69 21 L67 48 L85 30 L76 62Z"/>' +
         '<path d="M24 62 H76 L72 70 H28Z"/>' +
         '<path d="M29 70 C30 75 26 79 22 81 H78 C74 79 70 75 71 70Z"/>' + base,
      k: '<path d="M46 4 H54 V11 H61 V18 H54 V26 H46 V18 H39 V11 H46Z"/>' +
         '<path d="M50 27 C40 26 32 28 25 33 C15 41 18 53 27 62 H73 C82 53 85 41 75 33 C68 28 60 26 50 27Z"/>' +
         '<path d="M27 62 H73 L70 70 H30Z"/>' +
         '<path d="M30 70 C31 75 27 79 22 81 H78 C73 79 69 75 70 70Z"/>' + base +
         '<path d="M50 30 V60 M30 47 Q50 40 70 47" fill="none" stroke="' + D + '" stroke-width="2.5" stroke-linecap="round"/>'
    }[type];
    return '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<g fill="' + F + '" stroke="' + S + '" stroke-width="3" stroke-linejoin="round">' + body + '</g></svg>';
  }

  function lakeSVG(color, type) {
    var w = color === 'w';
    var H = w ? '#fdfdfb' : '#1d2f66';      // hull
    var T = w ? '#f6c21c' : '#ff8a1f';      // trim
    var L = w ? '#23344d' : '#070d24';      // outline
    var C = w ? '#e6edf3' : '#2d4589';      // cabin
    var G = '#8fdcff';                      // glass
    var SAIL = w ? '#ffffff' : '#2a4290';
    var SKIN = '#f2c9a0';
    var foam = '<ellipse cx="50" cy="86" rx="38" ry="5" fill="#ffffff" opacity="0.45"/>';
    var s;
    switch (type) {
      case 'k': // houseboat
        s = foam +
          '<path d="M8 63 H92 L84 82 H16Z" fill="' + H + '" stroke="' + L + '" stroke-width="3" stroke-linejoin="round"/>' +
          '<rect x="12" y="67" width="76" height="4.5" fill="' + T + '"/>' +
          '<rect x="20" y="38" width="60" height="25" fill="' + C + '" stroke="' + L + '" stroke-width="3"/>' +
          '<rect x="25" y="44" width="11" height="9" rx="1.5" fill="' + G + '" stroke="' + L + '" stroke-width="1.8"/>' +
          '<rect x="44.5" y="44" width="11" height="19" rx="1.5" fill="' + T + '" stroke="' + L + '" stroke-width="1.8"/>' +
          '<rect x="64" y="44" width="11" height="9" rx="1.5" fill="' + G + '" stroke="' + L + '" stroke-width="1.8"/>' +
          '<rect x="14" y="31" width="72" height="8" rx="2" fill="' + T + '" stroke="' + L + '" stroke-width="3"/>' +
          '<line x1="50" y1="31" x2="50" y2="7" stroke="' + L + '" stroke-width="3" stroke-linecap="round"/>' +
          '<path d="M51.5 8 L70 13.5 L51.5 19Z" fill="' + T + '" stroke="' + L + '" stroke-width="2" stroke-linejoin="round"/>';
        break;
      case 'q': // speedboat
        s = foam +
          '<path d="M2 72 Q10 63 22 67 L24 79 Q12 83 2 79Z" fill="#ffffff" opacity="0.95"/>' +
          '<path d="M3 62 Q11 57 19 60 M6 86 Q14 82 22 84" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>' +
          '<g transform="rotate(-8 55 66)">' +
          '<path d="M16 58 H66 Q82 58 98 50 Q93 66 81 74 Q74 78 64 78 H22 Q16 78 16 72Z" fill="' + H + '" stroke="' + L + '" stroke-width="3" stroke-linejoin="round"/>' +
          '<path d="M19 67 H70 Q83 65 92 59" fill="none" stroke="' + T + '" stroke-width="4.5" stroke-linecap="round"/>' +
          '<path d="M44 58 L53 40 Q55 38 58 40 L63 58Z" fill="' + G + '" stroke="' + L + '" stroke-width="2.5" stroke-linejoin="round"/>' +
          '<path d="M27 58 V47 Q27 45 29 45 H35 V58" fill="' + T + '" stroke="' + L + '" stroke-width="2.5" stroke-linejoin="round"/>' +
          '</g>';
        break;
      case 'r': // lighthouse
        s = '<path d="M16 90 Q20 77 34 80 Q50 73 66 80 Q80 77 84 90Z" fill="#8c929c" stroke="' + L + '" stroke-width="3" stroke-linejoin="round"/>' +
          '<path d="M36 80 L40 32 H60 L64 80Z" fill="' + H + '" stroke="' + L + '" stroke-width="3" stroke-linejoin="round"/>' +
          '<path d="M36.6 74 H63.4 L62.8 66 H37.2Z M37.8 58 H62.2 L61.5 50 H38.5Z M39.2 42 H60.8 L60.2 34 H39.8Z" fill="' + T + '"/>' +
          '<path d="M36 80 L40 32 H60 L64 80Z" fill="none" stroke="' + L + '" stroke-width="3" stroke-linejoin="round"/>' +
          '<path d="M46 80 V72 Q50 67 54 72 V80Z" fill="' + L + '"/>' +
          '<rect x="32" y="27" width="36" height="6" rx="1.5" fill="' + L + '"/>' +
          '<path d="M40 19 L25 13 M40 23 L25 29 M60 19 L75 13 M60 23 L75 29" stroke="#fff3a0" stroke-width="3" stroke-linecap="round"/>' +
          '<rect x="41" y="14" width="18" height="13" fill="#fff3a0" stroke="' + L + '" stroke-width="2.5"/>' +
          '<path d="M39 15 Q50 2 61 15Z" fill="' + T + '" stroke="' + L + '" stroke-width="2.5" stroke-linejoin="round"/>';
        break;
      case 'b': // sailboat
        s = foam +
          '<path d="M13 70 H87 L76 84 H24Z" fill="' + H + '" stroke="' + L + '" stroke-width="3" stroke-linejoin="round"/>' +
          '<rect x="18" y="73" width="64" height="4" fill="' + T + '"/>' +
          '<line x1="50" y1="70" x2="50" y2="5" stroke="' + L + '" stroke-width="3" stroke-linecap="round"/>' +
          '<path d="M53.5 9 Q75 36 83 66 H53.5Z" fill="' + SAIL + '" stroke="' + L + '" stroke-width="2.5" stroke-linejoin="round"/>' +
          '<path d="M53.5 48 H77.5 L80.5 57 H53.5Z" fill="' + T + '"/>' +
          '<path d="M46.5 15 Q30 40 21 66 H46.5Z" fill="' + SAIL + '" stroke="' + L + '" stroke-width="2.5" stroke-linejoin="round"/>' +
          '<path d="M50 5 L61 8.5 L50 12Z" fill="' + T + '" stroke="' + L + '" stroke-width="1.5" stroke-linejoin="round"/>';
        break;
      case 'n': // jet ski with rider leaning into a turn
        s = '<path d="M4 84 Q9 70 18 74 M10 66 Q14 58 22 60" fill="none" stroke="#ffffff" stroke-width="3.5" stroke-linecap="round"/>' +
          '<circle cx="8" cy="58" r="2.5" fill="#ffffff"/><circle cx="16" cy="52" r="2" fill="#ffffff"/><circle cx="4" cy="72" r="2" fill="#ffffff"/>' +
          '<ellipse cx="54" cy="86" rx="34" ry="4.5" fill="#ffffff" opacity="0.45"/>' +
          '<g transform="rotate(-12 52 62)">' +
          '<path d="M14 70 L68 68 Q84 66 95 55 Q93 72 81 78 Q72 82 60 82 H22 Q14 82 14 76Z" fill="' + H + '" stroke="' + L + '" stroke-width="3" stroke-linejoin="round"/>' +
          '<path d="M18 75 H66 Q80 74 89 66" fill="none" stroke="' + T + '" stroke-width="4.5" stroke-linecap="round"/>' +
          '<path d="M29 69 Q31 62 50 62 L53 68Z" fill="' + L + '"/>' +
          '<path d="M60 68 L65 55 L74 57 L71 67Z" fill="' + T + '" stroke="' + L + '" stroke-width="2.2" stroke-linejoin="round"/>' +
          '<path d="M41 64 L50 53 L58 66" fill="none" stroke="' + L + '" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M41 64 L50 53 L58 66" fill="none" stroke="' + T + '" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M49 54 L62 33" fill="none" stroke="' + L + '" stroke-width="12" stroke-linecap="round"/>' +
          '<path d="M49 54 L62 33" fill="none" stroke="' + T + '" stroke-width="8" stroke-linecap="round"/>' +
          '<path d="M60 37 L71 53" fill="none" stroke="' + L + '" stroke-width="7" stroke-linecap="round"/>' +
          '<path d="M60 37 L71 53" fill="none" stroke="' + SKIN + '" stroke-width="3.5" stroke-linecap="round"/>' +
          '<circle cx="66" cy="25" r="8" fill="' + H + '" stroke="' + L + '" stroke-width="2.8"/>' +
          '<path d="M66 21 Q74 21 74 27 L67 27Z" fill="' + G + '" stroke="' + L + '" stroke-width="1.8" stroke-linejoin="round"/>' +
          '</g>';
        break;
      default: // 'p' swimmer in an inner tube
        s = '<g transform="translate(9 14) scale(0.82)">' +
          '<ellipse cx="50" cy="86" rx="34" ry="5" fill="#ffffff" opacity="0.45"/>' +
          '<path d="M37 68 Q37 55 50 55 Q63 55 63 68Z" fill="' + T + '" stroke="' + L + '" stroke-width="2.5"/>' +
          '<ellipse cx="50" cy="71" rx="29" ry="13" fill="' + H + '" stroke="' + L + '" stroke-width="3"/>' +
          '<path d="M24 64 Q20 71 24 78 M76 64 Q80 71 76 78 M44 83.5 Q50 85 56 83.5" fill="none" stroke="' + T + '" stroke-width="6" stroke-linecap="round"/>' +
          '<ellipse cx="50" cy="68" rx="14" ry="4.5" fill="#0d3b5e" opacity="0.55"/>' +
          '<path d="M39 62 Q30 63 28 70 M61 62 Q70 63 72 70" fill="none" stroke="' + L + '" stroke-width="7" stroke-linecap="round"/>' +
          '<path d="M39 62 Q30 63 28 70 M61 62 Q70 63 72 70" fill="none" stroke="' + SKIN + '" stroke-width="3.8" stroke-linecap="round"/>' +
          '<circle cx="50" cy="43" r="12" fill="' + SKIN + '" stroke="' + L + '" stroke-width="3"/>' +
          '<path d="M38 41 Q39 29 50 29 Q61 29 62 41 Q50 36 38 41Z" fill="' + T + '" stroke="' + L + '" stroke-width="2.2" stroke-linejoin="round"/>' +
          '<circle cx="45.5" cy="46" r="1.6" fill="' + L + '"/><circle cx="54.5" cy="46" r="1.6" fill="' + L + '"/>' +
          '</g>';
    }
    return '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' + s + '</svg>';
  }

  var svgCache = {};
  function pieceSVG(color, type, theme) {
    theme = theme || settings.theme;
    var key = theme + color + type;
    if (!svgCache[key]) svgCache[key] = theme === 'lake' ? lakeSVG(color, type) : classicSVG(color, type);
    return svgCache[key];
  }

  // ===================================================================
  // Sound (Web Audio, generated in code)
  // ===================================================================
  var Sound = {
    ctx: null, master: null, noiseBuf: null,
    unlock: function () {
      if (!this.ctx) {
        try {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          this.ctx = new AC();
          this.master = this.ctx.createGain();
          this.master.gain.value = 0.7;
          this.master.connect(this.ctx.destination);
        } catch (e) { this.ctx = null; return; }
      }
      if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) { /* ignore */ } }
    },
    noise: function () {
      if (!this.noiseBuf) {
        var len = this.ctx.sampleRate, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
        for (var k = 0; k < len; k++) d[k] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      }
      return this.noiseBuf;
    },
    env: function (g, t, attack, peak, dur) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    },
    tone: function (o) {
      var c = this.ctx, t = c.currentTime + (o.t || 0);
      var osc = c.createOscillator(), g = c.createGain(), node = osc;
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.f, t);
      if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
      if (o.lp) { var flt = c.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = o.lp; osc.connect(flt); node = flt; }
      this.env(g, t, o.a || 0.005, o.gain || 0.3, o.dur);
      node.connect(g); g.connect(this.master);
      osc.start(t); osc.stop(t + o.dur + 0.05);
    },
    burst: function (o) {
      var c = this.ctx, t = c.currentTime + (o.t || 0);
      var src = c.createBufferSource(), flt = c.createBiquadFilter(), g = c.createGain();
      src.buffer = this.noise();
      flt.type = o.type || 'bandpass';
      flt.frequency.setValueAtTime(o.f, t);
      if (o.f2) flt.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
      flt.Q.value = o.q || 1;
      this.env(g, t, o.a || 0.002, o.gain || 0.5, o.dur);
      src.connect(flt); flt.connect(g); g.connect(this.master);
      src.start(t, Math.random() * 0.4); src.stop(t + o.dur + 0.05);
    },
    play: function (name) {
      if (settings.muted) return;
      this.unlock();
      if (!this.ctx) return;
      var fn = SOUNDS[settings.theme + '_' + name] || SOUNDS[name];
      try { if (fn) fn(this); } catch (e) { /* never let sound break the game */ }
    }
  };

  var SOUNDS = {
    classic_move: function (s) { // wooden click
      s.burst({ f: 2100, q: 5, dur: 0.05, gain: 0.55 });
      s.tone({ f: 480, f2: 300, dur: 0.07, gain: 0.25, type: 'triangle' });
    },
    classic_capture: function (s) { // sharper clack
      s.burst({ f: 3300, q: 2.5, dur: 0.06, gain: 0.95 });
      s.tone({ f: 950, f2: 520, dur: 0.06, gain: 0.22, type: 'square', lp: 2600 });
      s.burst({ t: 0.05, f: 2600, q: 4, dur: 0.05, gain: 0.45 });
    },
    classic_check: function (s) { // two-note alert
      s.tone({ f: 880, dur: 0.14, gain: 0.24, type: 'triangle' });
      s.tone({ t: 0.16, f: 1175, dur: 0.22, gain: 0.24, type: 'triangle' });
    },
    lake_move: function (s) { // soft water lap
      s.burst({ type: 'lowpass', f: 280, f2: 900, dur: 0.2, gain: 0.3, a: 0.06 });
      s.burst({ t: 0.17, type: 'lowpass', f: 800, f2: 220, dur: 0.32, gain: 0.2, a: 0.05 });
    },
    lake_capture: function (s) { // splash
      s.burst({ f: 1900, f2: 450, q: 0.7, dur: 0.5, gain: 0.9, a: 0.004 });
      s.burst({ t: 0.03, type: 'highpass', f: 3500, dur: 0.25, gain: 0.25 });
      for (var k = 0; k < 4; k++) {
        var f = 500 + Math.random() * 500;
        s.tone({ t: 0.1 + k * 0.06, f: f, f2: f * 1.9, dur: 0.06, gain: 0.1 });
      }
    },
    lake_check: function (s) { // boat horn toot
      s.tone({ type: 'sawtooth', f: 196, dur: 0.6, gain: 0.22, a: 0.05, lp: 900 });
      s.tone({ type: 'sawtooth', f: 247, dur: 0.6, gain: 0.16, a: 0.05, lp: 900 });
      s.tone({ type: 'square', f: 98, dur: 0.6, gain: 0.08, a: 0.05, lp: 500 });
    },
    win: function (s) { // fanfare
      [523, 659, 784].forEach(function (f, k) {
        s.tone({ t: k * 0.13, f: f, dur: 0.14, gain: 0.22, type: 'triangle' });
        s.tone({ t: k * 0.13, f: f, dur: 0.12, gain: 0.06, type: 'square', lp: 2000 });
      });
      s.tone({ t: 0.39, f: 1047, dur: 0.7, gain: 0.26, type: 'triangle' });
      s.tone({ t: 0.39, f: 784, dur: 0.7, gain: 0.12, type: 'triangle' });
      s.tone({ t: 0.39, f: 1047, dur: 0.6, gain: 0.05, type: 'square', lp: 2000 });
    },
    lose: function (s) { // low tone
      s.tone({ f: 196, f2: 98, dur: 1.1, gain: 0.3 });
      s.tone({ f: 147, f2: 73, dur: 1.1, gain: 0.18, type: 'triangle' });
    },
    draw: function (s) {
      s.tone({ f: 440, dur: 0.25, gain: 0.18, type: 'triangle' });
      s.tone({ t: 0.22, f: 392, dur: 0.45, gain: 0.18, type: 'triangle' });
    }
  };

  // ===================================================================
  // Computer player in a Web Worker (built from engine.js via a Blob, so it
  // also works when the page is opened straight from the folder)
  // ===================================================================
  var AI = {
    worker: null, failed: false, nextId: 0, pending: null,
    ensure: function () {
      if (this.worker || this.failed) return this.worker;
      try {
        var src = ChessEngineFactory.toString() +
          '\nvar E = ChessEngineFactory();\nself.onmessage = function (e) { self.postMessage(E.handleWorkerMessage(e.data)); };';
        var url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
        var w = new Worker(url);
        var self = this;
        w.onmessage = function (e) { self.receive(e.data); };
        w.onerror = function () {
          // Worker unavailable: fall back to thinking on the page (brief pause).
          self.failed = true; self.worker = null;
          if (self.pending) self.runInline(self.pending.payload);
        };
        this.worker = w;
      } catch (e) { this.failed = true; this.worker = null; }
      return this.worker;
    },
    ask: function (level, cb) {
      var payload = { id: ++this.nextId, startFen: S.game.startFen, level: level,
        moves: S.game.history.map(function (h) { return h.uci; }) };
      this.pending = { id: payload.id, cb: cb, payload: payload };
      var w = this.ensure();
      if (w) w.postMessage(payload);
      else this.runInline(payload);
    },
    runInline: function (payload) {
      var self = this;
      setTimeout(function () {
        if (!self.pending || self.pending.id !== payload.id) return;
        self.receive(Engine.handleWorkerMessage(payload));
      }, 60);
    },
    receive: function (r) {
      if (!this.pending || !r || r.id !== this.pending.id) return;
      var cb = this.pending.cb;
      this.pending = null;
      cb(r);
    },
    cancel: function () {
      if (!this.pending) return;
      this.pending = null;
      if (this.worker) { this.worker.terminate(); this.worker = null; }
    }
  };

  // ===================================================================
  // State
  // ===================================================================
  var S = {
    game: null, status: null,
    mode: 'cpu', level: 'easy', human: 'w', autoFlip: false, flipped: false,
    selected: null, cursor: null, showCursor: false, hint: null,
    thinking: false, hinting: false, recorded: false, token: 0
  };

  var $ = function (id) { return document.getElementById(id); };
  var boardEl = $('board'), frameEl = $('frame');
  var squareEls = {}, sqSize = 48;
  var drag = null;

  function sideName(c) {
    if (settings.theme === 'lake') return c === 'w' ? 'White Fleet' : 'Navy Fleet';
    return c === 'w' ? 'White' : 'Black';
  }
  function other(c) { return c === 'w' ? 'b' : 'w'; }
  function isOver() { return S.status && S.status.over; }
  function modalOpen() {
    return !$('promo').classList.contains('hidden') || !$('confirm').classList.contains('hidden') ||
      !$('setup').classList.contains('hidden');
  }
  function humanTurn() {
    return S.game && !isOver() && !S.thinking && (S.mode === '2p' || S.game.turn() === S.human);
  }

  // ===================================================================
  // Board geometry
  // ===================================================================
  function coords(name) { // square name -> display column/row
    var f = FILES.indexOf(name.charAt(0)), r = +name.charAt(1) - 1;
    return S.flipped ? { c: 7 - f, r: r } : { c: f, r: 7 - r };
  }
  function nameAt(c, r) {
    return S.flipped ? FILES.charAt(7 - c) + (r + 1) : FILES.charAt(c) + (8 - r);
  }
  function squareFromPoint(x, y) {
    var rect = boardEl.getBoundingClientRect();
    var c = Math.floor((x - rect.left) / sqSize), r = Math.floor((y - rect.top) / sqSize);
    if (c < 0 || c > 7 || r < 0 || r > 7) return null;
    return nameAt(c, r);
  }

  function layout() {
    // Shrink the board first so an old, larger board can't widen the page we measure.
    var root = document.documentElement.style;
    root.setProperty('--sq', '20px'); root.setProperty('--lab', '14px'); root.setProperty('--boardpx', '188px');
    void document.body.offsetWidth;
    var W = document.documentElement.clientWidth || window.innerWidth, H = window.innerHeight;
    var wide = window.matchMedia('(min-width: 760px) and (min-aspect-ratio: 1/1)').matches;
    var availW = wide ? W - 290 - 48 : W - 16;
    var availH = wide ? H - 44 - 96 - 16 : H - 46 - 96 - 150;
    var size = Math.min(availW, Math.max(availH, wide ? 200 : 260));
    sqSize = Math.max(28, Math.floor(size / 8.8));
    var lab = Math.max(14, Math.round(sqSize * 0.4));
    root.setProperty('--sq', sqSize + 'px');
    root.setProperty('--lab', lab + 'px');
    root.setProperty('--boardpx', (sqSize * 8 + lab * 2) + 'px');
    placeLabels(lab);
  }

  function buildBoard() {
    boardEl.innerHTML = '';
    squareEls = {};
    for (var r = 0; r < 8; r++) {
      for (var c = 0; c < 8; c++) {
        var name = nameAt(c, r);
        var f = FILES.indexOf(name.charAt(0)), rk = +name.charAt(1) - 1;
        var d = document.createElement('div');
        d.className = 'sq ' + ((f + rk) % 2 ? 'light' : 'dark');
        d.dataset.sq = name;
        boardEl.appendChild(d);
        squareEls[name] = d;
      }
    }
    var ripple = document.createElement('div');
    ripple.className = 'ripple';
    boardEl.appendChild(ripple);
    placeLabels();
  }

  function placeLabels(lab) {
    lab = lab || Math.max(14, Math.round(sqSize * 0.4));
    var old = frameEl.querySelectorAll('.lbl');
    for (var k = 0; k < old.length; k++) old[k].remove();
    for (var i = 0; i < 8; i++) {
      var file = document.createElement('div');
      file.className = 'lbl';
      file.textContent = S.flipped ? FILES.charAt(7 - i) : FILES.charAt(i);
      file.style.cssText = 'left:' + (lab + i * sqSize) + 'px;top:' + (lab + 8 * sqSize) + 'px;width:' + sqSize + 'px;height:' + lab + 'px';
      frameEl.appendChild(file);
      var rank = document.createElement('div');
      rank.className = 'lbl';
      rank.textContent = S.flipped ? String(i + 1) : String(8 - i);
      rank.style.cssText = 'left:0;top:' + (lab + i * sqSize) + 'px;width:' + lab + 'px;height:' + sqSize + 'px';
      frameEl.appendChild(rank);
    }
  }

  // ===================================================================
  // Rendering
  // ===================================================================
  function render(anim) {
    var g = S.game, st = S.status;
    if (!g) return;
    var last = g.history[g.history.length - 1];
    var targets = {};
    if (S.selected) g.moves(S.selected).forEach(function (m) { targets[m.to] = m.capture ? 'ring' : 'dot'; });
    var checkSq = (st.check || st.reason === 'checkmate') ? g.kingSquare(g.turn()) : null;
    if (st.over && st.reason !== 'checkmate') checkSq = null;

    for (var name in squareEls) {
      var el = squareEls[name];
      var f = FILES.indexOf(name.charAt(0)), rk = +name.charAt(1) - 1;
      var cls = 'sq ' + ((f + rk) % 2 ? 'light' : 'dark');
      if (last && (name === last.from || name === last.to)) cls += ' last';
      if (name === S.selected) cls += ' sel';
      if (name === checkSq) cls += ' check';
      if (S.hint && (name === S.hint.from || name === S.hint.to)) cls += ' hint';
      if (S.showCursor && name === S.cursor) cls += ' cursor';
      el.className = cls;
      var p = g.get(name);
      var html = '<div class="hl"></div>';
      if (p) html += '<div class="piece pc-' + p.color + '">' + pieceSVG(p.color, p.type) + '</div>';
      if (targets[name] === 'dot') html += '<div class="dot"></div>';
      else if (targets[name] === 'ring') html += '<div class="ringm"></div>';
      el.innerHTML = html;
    }
    if (anim) animateMoves(anim);
    renderBars();
    renderMoves();
    renderStatus();
    renderButtons();
  }

  function animateMoves(list) {
    list.forEach(function (mv) {
      var el = squareEls[mv.to] && squareEls[mv.to].querySelector('.piece');
      if (!el) return;
      var a = coords(mv.from), b = coords(mv.to);
      var dx = (a.c - b.c) * sqSize, dy = (a.r - b.r) * sqSize;
      el.style.transition = 'none';
      el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      el.style.zIndex = 4;
      void el.offsetWidth;
      el.style.transition = 'transform 0.2s ease-out';
      el.style.transform = '';
    });
  }

  function capturedBy(color) { // pieces of the other colour that `color` has taken
    var out = [];
    S.game.history.forEach(function (h) { if (h.color === color && h.captured) out.push(h.captured); });
    var order = 'qrbnp';
    out.sort(function (a, b) { return order.indexOf(a) - order.indexOf(b); });
    return out;
  }

  function material(color) {
    return S.game.pieces().reduce(function (sum, p) { return sum + (p.color === color ? PIECE_VALUE[p.type] : 0); }, 0);
  }

  function playerLabel(color) {
    if (S.mode === '2p') return sideName(color);
    if (color === S.human) return 'You (' + sideName(color) + ')';
    return 'Computer · ' + LEVEL_NAME[S.level];
  }

  function renderBars() {
    var top = S.flipped ? 'w' : 'b', bottom = other(top);
    var diff = material('w') - material('b');
    [[$('barTop'), top], [$('barBottom'), bottom]].forEach(function (pair) {
      var el = pair[0], color = pair[1];
      var caps = capturedBy(color).map(function (t) { return '<span>' + pieceSVG(other(color), t) + '</span>'; }).join('');
      var adv = color === 'w' ? diff : -diff;
      var thinking = S.thinking && S.mode === 'cpu' && color !== S.human && !isOver();
      el.className = 'pbar' + (!isOver() && S.game.turn() === color ? ' turn' : '');
      el.innerHTML = '<span class="chip">' + pieceSVG(color, 'k') + '</span>' +
        '<span class="who">' + playerLabel(color) + '</span>' +
        '<span class="caps">' + caps + (adv > 0 ? '<span class="adv">+' + adv + '</span>' : '') + '</span>' +
        (thinking ? '<span class="thinking">thinking<i>.</i><i>.</i><i>.</i></span>' : '');
    });
  }

  function renderMoves() {
    var h = S.game.history, el = $('moves');
    if (!h.length) { el.innerHTML = '<li><span class="empty">No moves yet</span></li>'; return; }
    var html = '';
    for (var k = 0; k < h.length; k += 2) {
      html += '<li><span class="num">' + (k / 2 + 1) + '.</span>' +
        '<span' + (k === h.length - 1 ? ' class="cur"' : '') + '>' + h[k].san + '</span>' +
        '<span' + (k + 1 === h.length - 1 ? ' class="cur"' : '') + '>' + (h[k + 1] ? h[k + 1].san : '') + '</span></li>';
    }
    el.innerHTML = html;
    el.scrollTop = el.scrollHeight;
  }

  function renderStatus() {
    var st = S.status, t;
    if (st.over) t = resultText(st).title;
    else if (S.thinking) t = (settings.theme === 'lake' ? 'Computer is charting a course' : 'Computer is thinking') + '…';
    else if (S.hinting) t = 'Looking for a hint…';
    else {
      var turn = S.game.turn();
      var who = S.mode === 'cpu' ? (turn === S.human ? 'Your move' : 'Computer to move') : sideName(turn) + ' to move';
      t = who + (S.mode === 'cpu' ? ' (' + sideName(turn) + ')' : '');
      if (st.check) t = (settings.theme === 'lake' ? '⚠ Wake warning! ' : 'Check! ') + t;
    }
    $('status').textContent = t;
  }

  function renderButtons() {
    var g = S.game;
    $('bUndo').disabled = !g.history.length || (S.mode === 'cpu' && !g.history.some(function (h) { return h.color === S.human; }));
    $('bHint').disabled = !humanTurn() || S.hinting;
    $('bResign').disabled = isOver();
    $('bDraw').disabled = isOver();
    $('bDraw').classList.toggle('hidden', S.mode !== '2p');
    $('bResign').style.gridColumn = S.mode === '2p' ? '' : 'span 2';
    $('bMute').textContent = settings.muted ? 'Muted' : 'Sound';
    $('bMute').setAttribute('aria-pressed', settings.muted ? 'true' : 'false');
    $('bTheme').textContent = 'Theme';
    $('bTheme').title = 'Switch to ' + (settings.theme === 'lake' ? 'Classic' : 'Lake Day') + ' (T)';
  }

  // ===================================================================
  // Effects
  // ===================================================================
  function squareCenter(name) {
    var p = coords(name);
    return { x: (p.c + 0.5) * sqSize, y: (p.r + 0.5) * sqSize };
  }

  function splash(name) {
    var c = squareCenter(name), fx = document.createElement('div');
    fx.className = 'fx';
    fx.style.left = c.x + 'px'; fx.style.top = c.y + 'px';
    var html = '<div class="splashring"></div>';
    for (var k = 0; k < 14; k++) {
      var ang = (k / 14) * Math.PI * 2 + Math.random() * 0.4;
      var dist = sqSize * (0.55 + Math.random() * 0.55);
      var size = Math.max(4, sqSize * (0.08 + Math.random() * 0.08));
      html += '<div class="drop" style="width:' + size + 'px;height:' + size + 'px;--dx:' +
        (Math.cos(ang) * dist).toFixed(1) + 'px;--dy:' + (Math.sin(ang) * dist - sqSize * 0.2).toFixed(1) +
        'px;animation-delay:' + (Math.random() * 0.06).toFixed(2) + 's"></div>';
    }
    fx.innerHTML = html;
    boardEl.appendChild(fx);
    setTimeout(function () { fx.remove(); }, 900);
  }

  function wakeWarning(name) {
    var old = boardEl.querySelector('.wake');
    if (old) old.remove();
    var c = squareCenter(name), el = document.createElement('div');
    el.className = 'wake';
    el.textContent = '⚠ Wake warning!';
    var p = coords(name);
    el.style.left = Math.min(Math.max(c.x, sqSize * 1.2), sqSize * 6.8) + 'px';
    el.style.top = (p.r === 0 ? c.y + sqSize * 0.95 : c.y - sqSize * 0.35) + 'px';
    boardEl.appendChild(el);
    setTimeout(function () { el.remove(); }, 2500);
  }

  // ===================================================================
  // Moves
  // ===================================================================
  function animFor(rec) {
    var list = [{ from: rec.from, to: rec.to }];
    if (rec.castle) list.push({ from: rec.castle.rookFrom, to: rec.castle.rookTo });
    return list;
  }

  function tryMove(from, to, animate) {
    var opts = S.game.moves(from).filter(function (m) { return m.to === to; });
    if (!opts.length) return false;
    if (opts[0].promotion) {
      showPromo(S.game.turn(), function (choice) {
        if (choice) commitMove(from + to + choice, animate);
        else render();
      });
    } else commitMove(opts[0].uci, animate);
    return true;
  }

  function commitMove(uci, animate) {
    if (S.hinting) { AI.cancel(); S.hinting = false; }
    var rec = S.game.move(uci);
    if (!rec) { render(); return; }
    S.selected = null; S.hint = null;
    S.status = S.game.status();
    var st = S.status;

    if (st.check && !(st.over && st.reason === 'checkmate')) Sound.play('check');
    else if (rec.captured) Sound.play('capture');
    else Sound.play('move');

    render(animate ? animFor(rec) : null);
    if (rec.captured && settings.theme === 'lake') splash(rec.capturedSquare);
    if (st.check && settings.theme === 'lake') wakeWarning(S.game.kingSquare(S.game.turn()));
    saveGame();

    if (st.over) { gameOver(); return; }
    if (S.mode === '2p' && S.autoFlip) {
      var token = S.token;
      setTimeout(function () {
        if (token !== S.token) return;
        var want = S.game.turn() === 'b';
        if (want !== S.flipped) { S.flipped = want; buildBoard(); render(); saveGame(); }
      }, 550);
    }
    computerTurn();
  }

  function computerTurn() {
    if (S.mode !== 'cpu' || isOver() || S.game.turn() === S.human || S.thinking) return;
    S.thinking = true;
    render();
    var token = ++S.token, t0 = Date.now();
    AI.ask(S.level, function (r) {
      var wait = Math.max(0, 500 - (Date.now() - t0));
      setTimeout(function () {
        if (token !== S.token) return;
        S.thinking = false;
        if (r.move) commitMove(r.move, true); else render();
      }, wait);
    });
  }

  function stopThinking() {
    S.token++;
    AI.cancel();
    S.thinking = false; S.hinting = false;
  }

  // ===================================================================
  // Game lifecycle
  // ===================================================================
  function startGame() {
    stopThinking();
    S.game = new Engine.Game();
    S.mode = setup.mode; S.level = setup.level; S.autoFlip = setup.autoFlip;
    S.human = setup.mode === 'cpu' ? (setup.side === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : setup.side) : 'w';
    S.flipped = S.mode === 'cpu' && S.human === 'b';
    S.selected = null; S.hint = null; S.recorded = false; S.placeholder = false;
    S.cursor = S.flipped ? 'e7' : 'e2';
    S.status = S.game.status();
    hide('setup'); hide('banner');
    buildBoard(); layout(); render();
    saveGame();
    computerTurn();
  }

  function saveGame() {
    if (!S.game) return;
    Store.set('game', {
      game: S.game.toJSON(), mode: S.mode, level: S.level, human: S.human,
      autoFlip: S.autoFlip, flipped: S.flipped, recorded: S.recorded
    });
  }

  function loadGame() {
    var d = Store.get('game', null);
    if (!d || !d.game) return false;
    try {
      var g = Engine.Game.fromJSON(d.game);
      S.game = g;
      S.mode = d.mode === '2p' ? '2p' : 'cpu';
      S.level = LEVELS.indexOf(d.level) >= 0 ? d.level : 'easy';
      S.human = d.human === 'b' ? 'b' : 'w';
      S.autoFlip = !!d.autoFlip; S.flipped = !!d.flipped; S.recorded = !!d.recorded;
      S.status = g.status();
      S.cursor = S.flipped ? 'e7' : 'e2';
      return true;
    } catch (e) { return false; }
  }

  function gameOver() {
    var st = S.status;
    var humanWon = S.mode === 'cpu' && st.winner === S.human;
    var humanLost = S.mode === 'cpu' && st.winner && st.winner !== S.human;
    if (S.mode === 'cpu' && !S.recorded) {
      var rec = record[S.level];
      if (humanWon) rec.w++; else if (humanLost) rec.l++; else rec.d++;
      S.recorded = true;
      Store.set('record', record);
      saveGame();
    }
    setTimeout(function () {
      if (!isOver()) return;
      if (humanLost) Sound.play('lose');
      else if (st.winner) Sound.play('win');
      else Sound.play('draw');
      showBanner();
    }, 650);
  }

  function resultText(st) {
    var lake = settings.theme === 'lake', title, sub = '';
    var w = st.winner, l = w ? other(w) : null;
    switch (st.reason) {
      case 'checkmate':
        title = lake ? 'Checkmate — Dead in the water!' : 'Checkmate — ' + sideName(w) + ' wins';
        if (lake) sub = sideName(w) + ' wins.';
        break;
      case 'stalemate':
        title = lake ? 'Stalemate — Becalmed.' : 'Draw by stalemate';
        sub = sideName(S.game.turn()) + ' has no legal move but is not in check.';
        break;
      case 'repetition':
        title = lake ? 'Draw — Going in circles' : 'Draw by threefold repetition';
        if (lake) sub = 'The same position came up three times.';
        break;
      case 'fifty':
        title = lake ? 'Draw — Drifting nowhere' : 'Draw by the 50-move rule';
        sub = '50 moves each with no capture or pawn move.';
        break;
      case 'insufficient':
        title = lake ? 'Draw — Not enough fleet left' : 'Draw by insufficient material';
        sub = 'Neither side has enough pieces left to checkmate.';
        break;
      case 'agreed':
        title = 'Draw agreed';
        break;
      case 'resign':
        title = sideName(l) + ' resigns — ' + sideName(w) + ' wins';
        break;
      default:
        title = 'Game over';
    }
    if (S.mode === 'cpu') {
      var r = w === S.human ? 'You win!' : w ? 'The computer wins.' : "It's a draw.";
      sub = (sub ? sub + ' ' : '') + r;
    }
    return { title: title, sub: sub };
  }

  function showBanner() {
    var t = resultText(S.status);
    $('bannerTitle').textContent = t.title;
    $('bannerSub').textContent = t.sub;
    show('banner');
    $('bAgain').focus();
  }

  function undo() {
    var g = S.game;
    if (!g || !g.history.length) return;
    if (S.mode === 'cpu') {
      // Take back to the player's turn: their move plus the computer's reply.
      if (!g.history.some(function (h) { return h.color === S.human; })) return;
      stopThinking();
      do { g.undo(); } while (g.history.length && g.turn() !== S.human);
    } else {
      stopThinking();
      g.undo();
      if (S.autoFlip) { var want = g.turn() === 'b'; if (want !== S.flipped) { S.flipped = want; buildBoard(); } }
    }
    S.selected = null; S.hint = null;
    S.status = g.status();
    hide('banner');
    render();
    saveGame();
    computerTurn();
  }

  function flip() {
    S.flipped = !S.flipped;
    buildBoard(); render(); saveGame();
  }

  function setTheme(theme) {
    settings.theme = theme === 'lake' ? 'lake' : 'classic';
    Store.set('theme', settings.theme);
    document.body.className = 'theme-' + settings.theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', settings.theme === 'lake' ? '#5fb7dc' : '#2a211b');
    if (S.game) render();
    if (!$('banner').classList.contains('hidden')) showBanner();
    if (promoState) drawPromoChoices();
    renderSetup();
  }

  function toggleMute() {
    settings.muted = !settings.muted;
    Store.set('muted', settings.muted);
    if (S.game) renderButtons();
    if (!settings.muted) Sound.play('move');
  }

  function hint() {
    if (!humanTurn() || S.hinting) return;
    S.hinting = true; S.hint = null;
    render();
    var token = S.token;
    AI.ask('medium', function (r) {
      if (token !== S.token) return;
      S.hinting = false;
      if (r.move) S.hint = { from: r.move.slice(0, 2), to: r.move.slice(2, 4) };
      render();
    });
  }

  function resign() {
    if (isOver()) return;
    var loser = S.mode === 'cpu' ? S.human : S.game.turn();
    ask('Resign?', sideName(loser) + ' gives up this game.', 'Resign', function () {
      stopThinking();
      S.game.end('resign', other(loser));
      S.status = S.game.status();
      render(); saveGame(); gameOver();
    });
  }

  function offerDraw() {
    if (isOver() || S.mode !== '2p') return;
    var offerer = S.game.turn(), taker = other(offerer);
    ask('Draw offer', sideName(offerer) + ' offers a draw. ' + sideName(taker) + ', do you accept?', 'Accept', function () {
      S.game.end('agreed', null);
      S.status = S.game.status();
      render(); saveGame(); gameOver();
    }, 'Decline');
  }

  // ===================================================================
  // Dialogs
  // ===================================================================
  function show(id) { $(id).classList.remove('hidden'); }
  function hide(id) { $(id).classList.add('hidden'); }

  var confirmCb = null;
  function ask(title, text, yes, cb, no) {
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = text;
    $('confirmYes').textContent = yes || 'Yes';
    $('confirmNo').textContent = no || 'Cancel';
    confirmCb = cb;
    show('confirm');
    $('confirmNo').focus();
  }
  $('confirmYes').addEventListener('click', function () { var cb = confirmCb; confirmCb = null; hide('confirm'); if (cb) cb(); });
  $('confirmNo').addEventListener('click', function () { confirmCb = null; hide('confirm'); });

  var promoState = null;
  var PROMO_NAMES = {
    classic: { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' },
    lake: { q: 'Speedboat', r: 'Lighthouse', b: 'Sailboat', n: 'Jet ski' }
  };
  function showPromo(color, cb) {
    promoState = { color: color, cb: cb };
    drawPromoChoices();
    show('promo');
    var first = $('promoChoices').querySelector('button');
    if (first) first.focus();
  }
  function drawPromoChoices() {
    var lake = settings.theme === 'lake';
    $('promoTitle').textContent = lake ? 'Pick your new ride!' : 'Promote pawn';
    $('promoChoices').innerHTML = ['q', 'r', 'b', 'n'].map(function (t) {
      return '<button data-p="' + t + '" class="pc-' + promoState.color + '">' + pieceSVG(promoState.color, t) +
        '<span>' + PROMO_NAMES[settings.theme][t] + '</span></button>';
    }).join('');
  }
  function closePromo(choice) {
    if (!promoState) return;
    var cb = promoState.cb;
    promoState = null;
    hide('promo');
    cb(choice);
  }
  $('promoChoices').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (b) closePromo(b.dataset.p);
  });
  $('promoCancel').addEventListener('click', function () { closePromo(null); });

  // ===================================================================
  // Setup screen
  // ===================================================================
  function renderSetup() {
    var lake = settings.theme === 'lake';
    $('setupTitle').textContent = lake ? 'Lake Day Chess' : 'Chess';
    $('setupSub').textContent = lake ? 'White Fleet vs Navy Fleet' : 'Pick your game';
    $('sideW').textContent = lake ? 'White Fleet' : 'White';
    $('sideB').textContent = lake ? 'Navy Fleet' : 'Black';
    $('preview').innerHTML = ['k', 'q', 'r', 'b', 'n', 'p'].map(function (t, k) {
      var c = k % 2 ? 'b' : 'w';
      return '<span class="pc-' + c + '">' + pieceSVG(c, t) + '</span>';
    }).join('');
    var vals = { theme: settings.theme, mode: setup.mode, level: setup.level, side: setup.side };
    var segs = document.querySelectorAll('#setup .seg');
    for (var k = 0; k < segs.length; k++) {
      var group = segs[k].dataset.group, btns = segs[k].querySelectorAll('button');
      for (var j = 0; j < btns.length; j++) btns[j].setAttribute('aria-pressed', btns[j].dataset.val === vals[group] ? 'true' : 'false');
    }
    $('rowLevel').classList.toggle('hidden', setup.mode !== 'cpu');
    $('rowSide').classList.toggle('hidden', setup.mode !== 'cpu');
    $('rowFlip').classList.toggle('hidden', setup.mode !== '2p');
    $('autoFlip').checked = setup.autoFlip;
    var r = record[setup.level];
    $('record').textContent = 'Your record vs ' + LEVEL_NAME[setup.level] + ': ' + r.w + ' won · ' + r.l + ' lost · ' + r.d + ' drawn';
    $('bResume').classList.toggle('hidden', !(S.game && !isOver() && !S.placeholder));
  }

  function openSetup() {
    renderSetup();
    show('setup');
    $('bStart').focus();
  }

  $('setup').addEventListener('click', function (e) {
    var b = e.target.closest('.seg button');
    if (!b) return;
    var group = b.parentNode.dataset.group, val = b.dataset.val;
    if (group === 'theme') setTheme(val);
    else { setup[group] = val; Store.set('setup', setup); renderSetup(); }
  });
  $('autoFlip').addEventListener('change', function () { setup.autoFlip = this.checked; Store.set('setup', setup); });
  $('bStart').addEventListener('click', function () { Sound.unlock(); startGame(); });
  $('bResume').addEventListener('click', function () { hide('setup'); layout(); render(); });

  // ===================================================================
  // Buttons
  // ===================================================================
  $('bUndo').addEventListener('click', undo);
  $('bNew').addEventListener('click', openSetup);
  $('bFlip').addEventListener('click', flip);
  $('bTheme').addEventListener('click', function () { setTheme(settings.theme === 'lake' ? 'classic' : 'lake'); });
  $('bMute').addEventListener('click', toggleMute);
  $('bHint').addEventListener('click', hint);
  $('bResign').addEventListener('click', resign);
  $('bDraw').addEventListener('click', offerDraw);
  $('bAgain').addEventListener('click', function () { hide('banner'); openSetup(); });
  $('bView').addEventListener('click', function () { hide('banner'); });

  // ===================================================================
  // Pointer input: tap-tap and drag-and-drop (mouse, pen, touch)
  // ===================================================================
  function isTarget(from, to) {
    return S.game.moves(from).some(function (m) { return m.to === to; });
  }

  boardEl.addEventListener('pointerdown', function (e) {
    if (e.button) return;
    Sound.unlock();
    var name = squareFromPoint(e.clientX, e.clientY);
    if (!name || !humanTurn() || modalOpen()) return;
    S.showCursor = false;
    var g = S.game, p = g.get(name);
    if (S.selected && S.selected !== name && isTarget(S.selected, name)) {
      tryMove(S.selected, name, true);
      return;
    }
    if (p && p.color === g.turn()) {
      var wasSelected = S.selected === name;
      S.selected = name; S.cursor = name;
      render();
      drag = { from: name, x: e.clientX, y: e.clientY, id: e.pointerId, moved: false, wasSelected: wasSelected, ghost: null, over: null };
      try { boardEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    } else {
      S.selected = null;
      render();
    }
  });

  boardEl.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 6) return;
      drag.moved = true;
      var p = S.game.get(drag.from);
      var ghost = document.createElement('div');
      ghost.className = 'ghost pc-' + p.color;
      ghost.innerHTML = pieceSVG(p.color, p.type);
      document.body.appendChild(ghost);
      drag.ghost = ghost;
      var orig = squareEls[drag.from].querySelector('.piece');
      if (orig) orig.classList.add('lifted');
    }
    drag.ghost.style.transform = 'translate(' + (e.clientX - sqSize / 2) + 'px,' + (e.clientY - sqSize / 2) + 'px)';
    var over = squareFromPoint(e.clientX, e.clientY);
    if (over !== drag.over) {
      if (drag.over && squareEls[drag.over]) squareEls[drag.over].classList.remove('hover');
      drag.over = over;
      if (over && isTarget(drag.from, over)) squareEls[over].classList.add('hover');
    }
  });

  function endDrag(e, cancelled) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    var d = drag;
    drag = null;
    if (d.ghost) d.ghost.remove();
    if (d.moved) {
      var to = cancelled ? null : squareFromPoint(e.clientX, e.clientY);
      if (!(to && to !== d.from && isTarget(d.from, to) && tryMove(d.from, to, false))) render();
    } else if (d.wasSelected && !cancelled) {
      S.selected = null;
      render();
    }
  }
  boardEl.addEventListener('pointerup', function (e) { endDrag(e, false); });
  boardEl.addEventListener('pointercancel', function (e) { endDrag(e, true); });
  boardEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ===================================================================
  // Keyboard
  // ===================================================================
  function moveCursor(dc, dr) {
    if (!S.cursor) S.cursor = S.flipped ? 'e7' : 'e2';
    if (S.showCursor) {
      var p = coords(S.cursor);
      S.cursor = nameAt(Math.min(7, Math.max(0, p.c + dc)), Math.min(7, Math.max(0, p.r + dr)));
    }
    S.showCursor = true;
    render();
  }

  function activateCursor() {
    if (!S.showCursor || !S.cursor) { S.showCursor = true; render(); return; }
    if (!humanTurn()) return;
    var name = S.cursor, p = S.game.get(name);
    if (S.selected && S.selected !== name && isTarget(S.selected, name)) { tryMove(S.selected, name, true); return; }
    if (p && p.color === S.game.turn()) S.selected = S.selected === name ? null : name;
    else S.selected = null;
    render();
  }

  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    Sound.unlock();
    var key = e.key, lower = key.length === 1 ? key.toLowerCase() : key;

    if (promoState) {
      if (key === 'Escape') { closePromo(null); e.preventDefault(); }
      else if ('qrbn'.indexOf(lower) >= 0 && lower.length === 1) { closePromo(lower); e.preventDefault(); }
      return;
    }
    if (!$('confirm').classList.contains('hidden')) {
      if (key === 'Escape') { $('confirmNo').click(); e.preventDefault(); }
      return;
    }
    var setupOpen = !$('setup').classList.contains('hidden');
    var bannerOpen = !$('banner').classList.contains('hidden');
    if (lower === 't') { setTheme(settings.theme === 'lake' ? 'classic' : 'lake'); return; }
    if (lower === 'm') { toggleMute(); return; }
    if (setupOpen) {
      if (key === 'Escape' && S.game && !isOver()) $('bResume').click();
      return;
    }
    if (bannerOpen) {
      if (key === 'Escape') { hide('banner'); e.preventDefault(); }
      else if (lower === 'n') { hide('banner'); openSetup(); }
      else if (lower === 'u') undo();
      return;
    }
    var onButton = document.activeElement && document.activeElement.tagName === 'BUTTON';
    switch (key) {
      case 'ArrowUp': moveCursor(0, -1); e.preventDefault(); return;
      case 'ArrowDown': moveCursor(0, 1); e.preventDefault(); return;
      case 'ArrowLeft': moveCursor(-1, 0); e.preventDefault(); return;
      case 'ArrowRight': moveCursor(1, 0); e.preventDefault(); return;
      case 'Enter': case ' ':
        if (onButton && !S.showCursor) return; // let the focused button work
        if (onButton) document.activeElement.blur();
        activateCursor(); e.preventDefault(); return;
      case 'Escape':
        S.selected = null; S.showCursor = false; render(); return;
    }
    if (lower === 'u') undo();
    else if (lower === 'n') openSetup();
    else if (lower === 'f') flip();
    else if (lower === 'h') hint();
  });

  // ===================================================================
  // Start up
  // ===================================================================
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { layout(); if (S.game) render(); }, 80);
  });

  document.body.className = 'theme-' + settings.theme;
  setTheme(settings.theme);
  layout();
  if (loadGame() && !isOver()) {
    // A game was in progress: carry on where we left off.
    hide('setup');
    buildBoard(); layout(); render();
    computerTurn();
  } else {
    // Fresh visit (or last game finished): show the title screen over a board.
    if (!S.game) { S.game = new Engine.Game(); S.status = S.game.status(); S.placeholder = true; }
    buildBoard(); layout(); render();
    openSetup();
  }
})();
