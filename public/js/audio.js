export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('ff_muted') === '1';
    this.volume = Number(localStorage.getItem('ff_volume') ?? 0.65);
    if (Number.isNaN(this.volume)) this.volume = 0.65;
    this.noiseBuffer = null;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this._createNoiseBuffer();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    localStorage.setItem('ff_muted', this.muted ? '1' : '0');
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    localStorage.setItem('ff_volume', String(this.volume));
  }

  _createNoiseBuffer() {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 0.6;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  _gain(level = 0.3) {
    if (!this.ctx || this.muted || this.volume <= 0.01) return null;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const g = this.ctx.createGain();
    g.gain.value = level * this.volume;
    g.connect(this.ctx.destination);
    return g;
  }

  playUI(kind = 'click') {
    const out = this._gain(0.18);
    if (!out) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    if (kind === 'ready') {
      osc.frequency.setValueAtTime(520, t);
      osc.frequency.exponentialRampToValueAtTime(780, t + 0.11);
    } else if (kind === 'error') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, t);
      osc.frequency.linearRampToValueAtTime(140, t + 0.15);
    } else {
      osc.frequency.setValueAtTime(640, t);
      osc.frequency.exponentialRampToValueAtTime(420, t + 0.06);
    }
    out.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(out);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  playJump(isDouble = false) {
    const out = this._gain(0.22);
    if (!out) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const base = isDouble ? 360 : 240;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 2.1, t + 0.12);
    out.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(out);
    osc.start(t);
    osc.stop(t + 0.15);
  }

  playDash(hydroBoost = false) {
    const out = this._gain(hydroBoost ? 0.34 : 0.24);
    if (!out || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = hydroBoost ? 4.5 : 2.5;
    filter.frequency.setValueAtTime(hydroBoost ? 1400 : 850, t);
    filter.frequency.exponentialRampToValueAtTime(hydroBoost ? 3400 : 220, t + 0.18);

    out.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    src.connect(filter);
    filter.connect(out);
    src.start(t);
    src.stop(t + 0.21);

    if (hydroBoost) {
      const g2 = this._gain(0.22);
      if (g2) {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(580, t);
        osc.frequency.exponentialRampToValueAtTime(1180, t + 0.16);
        g2.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        osc.connect(g2);
        osc.start(t);
        osc.stop(t + 0.19);
      }
    }
  }

  playSwing(heavy = false) {
    const out = this._gain(heavy ? 0.25 : 0.16);
    if (!out || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.0;
    filter.frequency.setValueAtTime(heavy ? 550 : 950, t);
    filter.frequency.exponentialRampToValueAtTime(heavy ? 180 : 320, t + (heavy ? 0.17 : 0.1));

    const dur = heavy ? 0.18 : 0.11;
    out.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(out);
    src.start(t);
    src.stop(t + dur + 0.01);
  }

  playHit(heavy = false, combo = 1) {
    const out = this._gain(heavy ? 0.42 : 0.3);
    if (!out) return;
    const t = this.ctx.currentTime;

    // Punch sub-thump
    const osc = this.ctx.createOscillator();
    osc.type = heavy ? 'triangle' : 'sine';
    const pitchMult = 1 + Math.min(8, combo - 1) * 0.05;
    osc.frequency.setValueAtTime((heavy ? 190 : 240) * pitchMult, t);
    osc.frequency.exponentialRampToValueAtTime(46, t + (heavy ? 0.18 : 0.11));

    out.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.2 : 0.13));
    osc.connect(out);
    osc.start(t);
    osc.stop(t + 0.22);

    // Fluid splash crackle
    if (this.noiseBuffer) {
      const g2 = this._gain(heavy ? 0.28 : 0.18);
      if (g2) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filt = this.ctx.createBiquadFilter();
        filt.type = 'highpass';
        filt.frequency.setValueAtTime(heavy ? 1100 : 1600, t);
        g2.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        src.connect(filt);
        filt.connect(g2);
        src.start(t);
        src.stop(t + 0.13);
      }
    }
  }

  playBlock() {
    const out = this._gain(0.24);
    if (!out) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(320, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.08);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600;
    out.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(filter);
    filter.connect(out);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  playParry() {
    const out = this._gain(0.36);
    if (!out) return;
    const t = this.ctx.currentTime;
    for (const freq of [880, 1320, 1760]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.04, t + 0.28);
      osc.connect(out);
      osc.start(t);
      osc.stop(t + 0.3);
    }
    out.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  }

  playUltimate() {
    const out = this._gain(0.42);
    if (!out) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(440, t + 0.26);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(400, t);
    filter.frequency.exponentialRampToValueAtTime(3600, t + 0.28);
    out.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    osc.connect(filter);
    filter.connect(out);
    osc.start(t);
    osc.stop(t + 0.46);
  }

  playExplosion() {
    const out = this._gain(0.34);
    if (!out || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, t);
    filter.frequency.exponentialRampToValueAtTime(90, t + 0.32);
    out.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    src.connect(filter);
    filter.connect(out);
    src.start(t);
    src.stop(t + 0.35);
  }

  playAnnounce(kind) {
    const out = this._gain(0.28);
    if (!out) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    if (kind === 'go') {
      osc.frequency.setValueAtTime(523.25, t);
      osc.frequency.setValueAtTime(783.99, t + 0.08);
      out.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
      osc.connect(out);
      osc.start(t);
      osc.stop(t + 0.33);
    } else if (kind === 'ko') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(280, t);
      osc.frequency.exponentialRampToValueAtTime(55, t + 0.55);
      out.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
      osc.connect(out);
      osc.start(t);
      osc.stop(t + 0.6);
    } else {
      osc.frequency.setValueAtTime(440, t);
      out.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      osc.connect(out);
      osc.start(t);
      osc.stop(t + 0.15);
    }
  }
}
