// audio.js — 100% procedural WebAudio. No audio files anywhere.
// Crowd ambience, cheers, groans, whistle, kicks, post clang, UI blips.

import { clamp } from './core.js';

function makeNoiseBuffer(ctx, seconds = 2) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    last = (last + 0.02 * w) / 1.02; // pinkish
    d[i] = last * 3.2;
  }
  return buf;
}

export class ArcadiumAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ambGain = null;
    this.ambFilter = null;
    this.excitement = 0.25;
    this.chantTimer = 14;
    this.ready = false;
  }

  /** Must be called from a user gesture at least once. Safe to call repeatedly. */
  ensure() {
    if (this.ready) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.noiseBuf = makeNoiseBuffer(this.ctx);
      // Crowd ambience loop: looped noise -> lowpass -> gain.
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      this.ambFilter = this.ctx.createBiquadFilter();
      this.ambFilter.type = 'lowpass';
      this.ambFilter.frequency.value = 420;
      this.ambGain = this.ctx.createGain();
      this.ambGain.gain.value = 0.0;
      src.connect(this.ambFilter).connect(this.ambGain).connect(this.ctx.destination);
      src.start();
      this.ready = true;
      return true;
    } catch (e) { return false; }
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx && this.ctx.destination) {
      // Master mute via ambience gain only; one-shot nodes check this.muted.
      if (this.ambGain) this.ambGain.gain.value = m ? 0 : 0.05 + this.excitement * 0.06;
    }
  }

  setExcitement(v, dt) {
    this.excitement = clamp(v, 0, 1);
    if (this.ready && this.ambGain && !this.muted) {
      const target = 0.045 + this.excitement * 0.075;
      this.ambGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.4);
      this.ambFilter.frequency.setTargetAtTime(380 + this.excitement * 500, this.ctx.currentTime, 0.5);
    }
  }

  _burst(dur, filterFreq, peak, type = 'bandpass') {
    if (!this.ready || this.muted) return;
    try {
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = type; f.frequency.value = filterFreq; f.Q.value = 0.8;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f).connect(g).connect(this.ctx.destination);
      src.start(t); src.stop(t + dur + 0.1);
    } catch (e) { /* no-op */ }
  }

  _tone(freq0, freq1, dur, peak, type = 'sine', when = 0) {
    if (!this.ready || this.muted) return;
    try {
      const t = this.ctx.currentTime + when;
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq0, t);
      if (freq1 !== freq0) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq1), t + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(this.ctx.destination);
      o.start(t); o.stop(t + dur + 0.05);
    } catch (e) { /* no-op */ }
  }

  kick(power = 0.5) {
    this._tone(150, 48, 0.14, 0.25 + power * 0.35);
    this._burst(0.06, 2400, 0.1 + power * 0.12, 'highpass');
  }

  post() { // metallic clang off woodwork
    this._tone(820, 790, 0.35, 0.16, 'triangle');
    this._tone(1240, 1180, 0.22, 0.08, 'triangle');
  }

  whistle(kind = 'short') {
    if (!this.ready || this.muted) return;
    const blows = kind === 'fulltime' ? [0, 0.45, 0.9] : kind === 'half' ? [0, 0.4] : [0];
    const dur = kind === 'fulltime' ? 0.38 : 0.3;
    for (const w of blows) {
      this._tone(2100, 2100, dur, 0.12, 'square', w);
      this._tone(2330, 2330, dur, 0.08, 'square', w);
    }
  }

  cheer(homeScored) {
    // crowd swell + handclaps
    this._burst(2.6, 900, homeScored ? 0.5 : 0.34);
    this._burst(1.4, 1600, homeScored ? 0.3 : 0.18);
    for (let i = 0; i < 9; i++) this._burst(0.05, 3000, 0.12, 'highpass');
    if (homeScored) this._tone(520, 880, 0.9, 0.05, 'sine', 0.1);
  }

  groan() {
    this._burst(1.6, 500, 0.3);
    this._tone(300, 170, 1.1, 0.06, 'sawtooth', 0.05);
  }

  save() { // "oooh" — crowd gasp
    this._burst(0.9, 1200, 0.28);
    this._tone(420, 620, 0.6, 0.05, 'sine', 0.05);
  }

  click() { this._tone(620, 620, 0.05, 0.08, 'sine'); }

  chant() { // home chant — 2-beat drum + clap, no recording
    if (!this.ready || this.muted) return;
    const pat = [0, 0.28, 0.56, 0.84, 1.12, 1.5, 1.78];
    for (const w of pat) {
      this._tone(120, 55, 0.16, 0.22, 'sine', w);
      this._burst(0.04, 3200, 0.07, 'highpass');
    }
  }

  update(dt) {
    if (!this.ready) return;
    this.chantTimer -= dt;
    if (this.chantTimer <= 0) {
      this.chantTimer = 22 + Math.random() * 10;
      if (this.excitement > 0.35) this.chant();
    }
  }
}
