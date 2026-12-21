/**
 * Audio.
 *
 * Every sound is synthesised from the patient's current state with the Web
 * Audio API: no recorded files, no downloads, and the sound cannot contradict
 * the monitor. Heart sounds follow the ECG beat times, breath sounds follow the
 * respiratory rate, and crackles/wheeze follow the examination finding.
 */

export class ClinicalAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.nodes = [];
    this.muted = false;
  }

  init() {
    if (this.ctx) return this.ctx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.35;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.35;
  }

  noiseBuffer(seconds = 1) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  stopAll() {
    for (const n of this.nodes) {
      try {
        n.stop ? n.stop() : n.disconnect();
      } catch (e) {
        /* already stopped */
      }
    }
    this.nodes = [];
  }

  /** A single heart-sound pair (S1 "lub", S2 "dub"). */
  thump(at, freq = 62, gain = 0.9) {
    const t = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.11);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(filter).connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + 0.2);
    this.nodes.push(osc);
  }

  /** Play heart sounds for a few seconds at the given rate. */
  playHeart(rate, irregular = false, seconds = 6) {
    if (!this.init()) return;
    this.stopAll();
    const interval = 60 / Math.max(30, Math.min(200, rate));
    let t = 0.1;
    while (t < seconds) {
      this.thump(t, 64, 0.85);
      this.thump(t + 0.3, 78, 0.55);
      const jitter = irregular ? interval * (0.55 + Math.random() * 0.9) : interval;
      t += jitter;
    }
  }

  /** Breath sounds for a few seconds: normal, crackles, wheeze or silent. */
  playLung(type, rate, intensity = 1, seconds = 6) {
    if (!this.init()) return;
    this.stopAll();
    const cycle = 60 / Math.max(6, Math.min(50, rate));
    const buf = this.noiseBuffer(1);
    let t = 0.05;
    let n = 0;
    while (t < seconds) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      const start = this.ctx.currentTime + t;
      const dur = cycle * 0.42;

      if (type === 'wheeze') {
        filter.type = 'bandpass';
        filter.frequency.value = 380 + 120 * Math.sin(n);
        filter.Q.value = 12;
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(0.5 * intensity, start + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      } else if (type === 'crackles') {
        filter.type = 'highpass';
        filter.frequency.value = 900;
        g.gain.setValueAtTime(0.0001, start);
        for (let k = 0; k < 4; k += 1) {
          const at = start + 0.06 * k;
          g.gain.exponentialRampToValueAtTime(0.45 * intensity, at + 0.01);
          g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
        }
      } else if (type === 'silent') {
        filter.type = 'lowpass';
        filter.frequency.value = 300;
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(0.05, start + 0.1);
        g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      } else {
        filter.type = 'lowpass';
        filter.frequency.value = 520;
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(0.22 * intensity, start + 0.12);
        g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      }
      src.connect(filter).connect(g).connect(this.master);
      src.start(start);
      src.stop(start + dur + 0.05);
      this.nodes.push(src);
      t += cycle;
      n += 1;
    }
  }

  /** Monitor alarm: short beeps, repeated. */
  alarm(kind = 'spo2', seconds = 3) {
    if (!this.init()) return;
    const freq = kind === 'spo2' ? 880 : kind === 'hr' ? 660 : 520;
    let t = 0;
    while (t < seconds) {
      const start = this.ctx.currentTime + t;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.16, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      osc.connect(g).connect(this.master);
      osc.start(start);
      osc.stop(start + 0.15);
      this.nodes.push(osc);
      t += 0.45;
    }
  }

  /** Bowel sounds: sparse low rumbles. */
  playBowel(seconds = 4) {
    if (!this.init()) return;
    this.stopAll();
    const buf = this.noiseBuffer(1);
    for (let t = 0.2; t < seconds; t += 1.1 + Math.random()) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      const g = this.ctx.createGain();
      const start = this.ctx.currentTime + t;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.18, start + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      src.connect(filter).connect(g).connect(this.master);
      src.start(start);
      src.stop(start + 0.4);
      this.nodes.push(src);
    }
  }
}
