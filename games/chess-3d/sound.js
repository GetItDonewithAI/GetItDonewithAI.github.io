// sound.js - the same Web Audio sounds as the 2D chess game, generated in code.
// iPad Safari only allows audio after a user gesture, so main.js calls unlock() on the first touch.

export const Sound = {
  ctx: null, master: null, noiseBuf: null,
  muted: false,
  theme: 'classic',

  unlock() {
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.7;
        this.master.connect(this.ctx.destination);
        // A silent blip fully wakes iOS audio on the first touch.
        const b = this.ctx.createBuffer(1, 1, 22050), s = this.ctx.createBufferSource();
        s.buffer = b; s.connect(this.ctx.destination); s.start(0);
      } catch (e) { this.ctx = null; return; }
    }
    if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) { /* ignore */ } }
  },

  noise() {
    if (!this.noiseBuf) {
      const len = this.ctx.sampleRate, buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), d = buf.getChannelData(0);
      for (let k = 0; k < len; k++) d[k] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    return this.noiseBuf;
  },

  env(g, t, attack, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  },

  tone(o) {
    const c = this.ctx, t = c.currentTime + (o.t || 0);
    const osc = c.createOscillator(), g = c.createGain();
    let node = osc;
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    if (o.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); node = f; }
    this.env(g, t, o.a || 0.005, o.gain || 0.3, o.dur);
    node.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + o.dur + 0.05);
  },

  burst(o) {
    const c = this.ctx, t = c.currentTime + (o.t || 0);
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = this.noise();
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.f, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    f.Q.value = o.q || 1;
    this.env(g, t, o.a || 0.002, o.gain || 0.5, o.dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 0.4); src.stop(t + o.dur + 0.05);
  },

  play(name) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const fn = SOUNDS[this.theme + '_' + name] || SOUNDS[name];
    try { if (fn) fn(this); } catch (e) { /* never let sound break the game */ }
  }
};

const SOUNDS = {
  classic_move(s) { // wooden click
    s.burst({ f: 2100, q: 5, dur: 0.05, gain: 0.55 });
    s.tone({ f: 480, f2: 300, dur: 0.07, gain: 0.25, type: 'triangle' });
  },
  classic_capture(s) { // sharper clack
    s.burst({ f: 3300, q: 2.5, dur: 0.06, gain: 0.95 });
    s.tone({ f: 950, f2: 520, dur: 0.06, gain: 0.22, type: 'square', lp: 2600 });
    s.burst({ t: 0.05, f: 2600, q: 4, dur: 0.05, gain: 0.45 });
  },
  classic_check(s) { // two-note alert
    s.tone({ f: 880, dur: 0.14, gain: 0.24, type: 'triangle' });
    s.tone({ t: 0.16, f: 1175, dur: 0.22, gain: 0.24, type: 'triangle' });
  },
  lake_move(s) { // soft water lap
    s.burst({ type: 'lowpass', f: 280, f2: 900, dur: 0.2, gain: 0.3, a: 0.06 });
    s.burst({ t: 0.17, type: 'lowpass', f: 800, f2: 220, dur: 0.32, gain: 0.2, a: 0.05 });
  },
  lake_capture(s) { // splash
    s.burst({ f: 1900, f2: 450, q: 0.7, dur: 0.5, gain: 0.9, a: 0.004 });
    s.burst({ t: 0.03, type: 'highpass', f: 3500, dur: 0.25, gain: 0.25 });
    for (let k = 0; k < 4; k++) {
      const f = 500 + Math.random() * 500;
      s.tone({ t: 0.1 + k * 0.06, f, f2: f * 1.9, dur: 0.06, gain: 0.1 });
    }
  },
  lake_check(s) { // boat horn toot
    s.tone({ type: 'sawtooth', f: 196, dur: 0.6, gain: 0.22, a: 0.05, lp: 900 });
    s.tone({ type: 'sawtooth', f: 247, dur: 0.6, gain: 0.16, a: 0.05, lp: 900 });
    s.tone({ type: 'square', f: 98, dur: 0.6, gain: 0.08, a: 0.05, lp: 500 });
  },
  win(s) { // fanfare
    [523, 659, 784].forEach((f, k) => {
      s.tone({ t: k * 0.13, f, dur: 0.14, gain: 0.22, type: 'triangle' });
      s.tone({ t: k * 0.13, f, dur: 0.12, gain: 0.06, type: 'square', lp: 2000 });
    });
    s.tone({ t: 0.39, f: 1047, dur: 0.7, gain: 0.26, type: 'triangle' });
    s.tone({ t: 0.39, f: 784, dur: 0.7, gain: 0.12, type: 'triangle' });
    s.tone({ t: 0.39, f: 1047, dur: 0.6, gain: 0.05, type: 'square', lp: 2000 });
  },
  lose(s) { // low tone
    s.tone({ f: 196, f2: 98, dur: 1.1, gain: 0.3 });
    s.tone({ f: 147, f2: 73, dur: 1.1, gain: 0.18, type: 'triangle' });
  },
  draw(s) {
    s.tone({ f: 440, dur: 0.25, gain: 0.18, type: 'triangle' });
    s.tone({ t: 0.22, f: 392, dur: 0.45, gain: 0.18, type: 'triangle' });
  }
};
