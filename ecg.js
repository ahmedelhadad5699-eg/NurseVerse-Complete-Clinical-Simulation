/**
 * ECG synthesis, all monitored rhythms, and a twelve-lead approximation.
 *
 * Every sample is computed from the patient's state and a beat schedule; there
 * are no recorded strips. Morphology is a teaching approximation: it shows the
 * features a student must recognise (P waves, irregularity, width, rate,
 * precordial progression) without claiming to be a diagnostic ECG.
 *
 * Rhythms: sinus, sinus tachycardia, sinus bradycardia, junctional, atrial
 * fibrillation, atrial flutter, SVT, PVCs, ventricular tachycardia, ventricular
 * fibrillation, asystole, and PEA (organised rhythm with no output).
 */

import { clamp, mulberry32 } from './engine.js?v=46';

export const SAMPLE_RATE = 250;
export const STRIP_SECONDS = 6;

export const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

/** Per-lead gains for the P, QRS and T components (approximate frontal/precordial). */
const LEAD_GAIN = {
  I: { p: 0.7, qrs: 0.75, t: 0.6 },
  II: { p: 1.0, qrs: 1.0, t: 1.0 },
  III: { p: 0.6, qrs: 0.55, t: 0.5 },
  aVR: { p: -0.8, qrs: -0.9, t: -0.7 },
  aVL: { p: 0.3, qrs: 0.45, t: 0.3 },
  aVF: { p: 0.8, qrs: 0.85, t: 0.8 },
  V1: { p: 0.3, qrs: -0.55, t: -0.2 },
  V2: { p: 0.4, qrs: -0.25, t: 0.1 },
  V3: { p: 0.5, qrs: 0.25, t: 0.3 },
  V4: { p: 0.6, qrs: 0.7, t: 0.5 },
  V5: { p: 0.6, qrs: 0.85, t: 0.55 },
  V6: { p: 0.55, qrs: 0.7, t: 0.45 },
};

const gauss = (x, mu, sigma) => Math.exp(-((x - mu) * (x - mu)) / (2 * sigma * sigma));

function pShape(tau, amp = 1) {
  return amp * 0.13 * gauss(tau, 0, 0.028);
}
function qrsShape(tau, wide = false) {
  if (wide) {
    return -0.35 * gauss(tau, -0.03, 0.026) + 1.0 * gauss(tau, 0, 0.037) - 0.5 * gauss(tau, 0.058, 0.036);
  }
  return -0.12 * gauss(tau, -0.022, 0.009) + 1.0 * gauss(tau, 0, 0.012) - 0.22 * gauss(tau, 0.024, 0.012);
}
function tShape(tau, amp = 1) {
  return amp * 0.3 * gauss(tau, 0.24, 0.055);
}

export class EcgGenerator {
  constructor(state, seed = 7) {
    this.state = state;
    this.rng = mulberry32(seed);
    this.buffer = new Float32Array(SAMPLE_RATE * STRIP_SECONDS);
    this.writeIndex = 0;
    this.t = 0;
    this.beats = [];
    this.nextBeatAt = 0.2;
    this.captured = [];
    this.lead = 'II';
  }

  /** Rhythm name for the monitor, derived from the state, never from a label set by hand. */
  rhythmLabel() {
    const p = this.state.p;
    const hr = Math.round(p.rhythmRate || p.hr);
    if (p.rhythm === 'pea') return 'PEA - organised rhythm, no output';
    switch (p.rhythm) {
      case 'af':
        return `Atrial fibrillation, ${hr} bpm`;
      case 'flutter':
        return `Atrial flutter, ${hr} bpm`;
      case 'svt':
        return `SVT, ${hr} bpm`;
      case 'junctional':
        return `Junctional rhythm, ${hr} bpm`;
      case 'vt':
        return `Ventricular tachycardia, ${hr} bpm`;
      case 'vf':
        return 'Ventricular fibrillation';
      case 'asystole':
        return 'Asystole';
      default:
        if (p.flags && p.flags.pvc && p.flags.pvc > 0.4) return `Sinus rhythm with PVCs, ${hr} bpm`;
        if (hr > 100) return `Sinus tachycardia, ${hr} bpm`;
        if (hr < 60) return `Sinus bradycardia, ${hr} bpm`;
 * ECG synthesis, all monitored rhythms, and a twelve-lead approximation.
 *
 * Every sample is computed from the patient's state and a beat schedule; there
 * are no recorded strips. Morphology is a teaching approximation: it shows the
 * features a student must recognise (P waves, irregularity, width, rate,
 * precordial progression) without claiming to be a diagnostic ECG.
 *
 * Rhythms: sinus, sinus tachycardia, sinus bradycardia, junctional, atrial
 * fibrillation, atrial flutter, SVT, PVCs, ventricular tachycardia, ventricular
 * fibrillation, asystole, and PEA (organised rhythm with no output).
 */

import { clamp, mulberry32 } from './engine.js?v=46';

export const SAMPLE_RATE = 250;
export const STRIP_SECONDS = 6;

export const LEADS = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];

/** Per-lead gains for the P, QRS and T components (approximate frontal/precordial). */
const LEAD_GAIN = {
  I: { p: 0.7, qrs: 0.75, t: 0.6 },
  II: { p: 1.0, qrs: 1.0, t: 1.0 },
  III: { p: 0.6, qrs: 0.55, t: 0.5 },
  aVR: { p: -0.8, qrs: -0.9, t: -0.7 },
  aVL: { p: 0.3, qrs: 0.45, t: 0.3 },
  aVF: { p: 0.8, qrs: 0.85, t: 0.8 },
  V1: { p: 0.3, qrs: -0.55, t: -0.2 },
  V2: { p: 0.4, qrs: -0.25, t: 0.1 },
  V3: { p: 0.5, qrs: 0.25, t: 0.3 },
  V4: { p: 0.6, qrs: 0.7, t: 0.5 },
  V5: { p: 0.6, qrs: 0.85, t: 0.55 },
  V6: { p: 0.55, qrs: 0.7, t: 0.45 },
};

const gauss = (x, mu, sigma) => Math.exp(-((x - mu) * (x - mu)) / (2 * sigma * sigma));

function pShape(tau, amp = 1) {
  return amp * 0.13 * gauss(tau, 0, 0.028);
}
function qrsShape(tau, wide = false) {
  if (wide) {
    return -0.35 * gauss(tau, -0.03, 0.026) + 1.0 * gauss(tau, 0, 0.037) - 0.5 * gauss(tau, 0.058, 0.036);
  }
  return -0.12 * gauss(tau, -0.022, 0.009) + 1.0 * gauss(tau, 0, 0.012) - 0.22 * gauss(tau, 0.024, 0.012);
}
function tShape(tau, amp = 1) {
  return amp * 0.3 * gauss(tau, 0.24, 0.055);
}

export class EcgGenerator {
  constructor(state, seed = 7) {
    this.state = state;
    this.rng = mulberry32(seed);
    this.buffer = new Float32Array(SAMPLE_RATE * STRIP_SECONDS);
    this.writeIndex = 0;
    this.t = 0;
    this.beats = [];
    this.nextBeatAt = 0.2;
    this.captured = [];
    this.lead = 'II';
  }

  /** Rhythm name for the monitor, derived from the state, never from a label set by hand. */
  rhythmLabel() {
    const p = this.state.p;
    const hr = Math.round(p.rhythmRate || p.hr);
    if (p.rhythm === 'pea') return 'PEA - organised rhythm, no output';
    switch (p.rhythm) {
      case 'af':
        return `Atrial fibrillation, ${hr} bpm`;
      case 'flutter':
        return `Atrial flutter, ${hr} bpm`;
      case 'svt':
        return `SVT, ${hr} bpm`;
      case 'junctional':
        return `Junctional rhythm, ${hr} bpm`;
      case 'vt':
        return `Ventricular tachycardia, ${hr} bpm`;
      case 'vf':
        return 'Ventricular fibrillation';
      case 'asystole':
        return 'Asystole';
      default:
        if (p.flags && p.flags.pvc && p.flags.pvc > 0.4) return `Sinus rhythm with PVCs, ${hr} bpm`;
        if (hr > 100) return `Sinus tachycardia, ${hr} bpm`;
        if (hr < 60) return `Sinus bradycardia, ${hr} bpm`;
        return `Sinus rhythm, ${hr} bpm`;
    }
  }

  advance(dt) {
    const p = this.state.p;
    const n = Math.max(1, Math.round(dt * SAMPLE_RATE));
    this.scheduleBeats(dt);

    for (let i = 0; i < n; i += 1) {
      this.push(this.sampleAt(this.lead, this.t + i / SAMPLE_RATE));
    }
    this.t += dt;
  }

  scheduleBeats(dt) {
    const p = this.state.p;
    const rate = clamp(p.rhythmRate || p.hr, 25, 240);
    const interval = 60 / rate;

    if (p.rhythm === 'asystole' || p.rhythm === 'vf') {
      this.beats.length = 0;
      this.nextBeatAt = this.t + interval;
      return;
    }

    while (this.nextBeatAt < this.t + dt) {
      let kind = 'sinus';
      let wide = false;
      let pWave = true;
      if (p.rhythm === 'af' || p.rhythm === 'svt') pWave = false;
      if (p.rhythm === 'junctional') pWave = false;
      if (p.rhythm === 'vt') { wide = true; pWave = false; }
      if (p.rhythm === 'sinus' && p.flags && p.flags.pvc) {
        const r = this.rng();
        if (r < p.flags.pvc * 0.35) { wide = true; pWave = false; }
      }
      this.beats.push({ t: this.nextBeatAt, wide, pWave });
      let step = interval;
      if (p.rhythm === 'af') step = interval * (0.55 + 0.9 * this.rng());
      if (wide && p.rhythm !== 'vt') step = interval * 1.35; // compensatory pause after a PVC
      this.nextBeatAt += step;
    }
    const horizon = this.t - 2.5;
    while (this.beats.length && this.beats[0].t < horizon) this.beats.shift();
  }

  /** Sample one lead at absolute time t. */
  sampleAt(lead, t) {
    const p = this.state.p;
    const g = LEAD_GAIN[lead] || LEAD_GAIN.II;
    let mv = 0;

    if (p.rhythm === 'vf') {
      mv = 0.32 * Math.sin(2 * Math.PI * 4.1 * t + 1.2) + 0.22 * Math.sin(2 * Math.PI * 6.7 * t + 0.4) + 0.12 * Math.sin(2 * Math.PI * 2.9 * t + 2.1);
      return mv + (this.rng() - 0.5) * 0.05;
    }
    if (p.rhythm === 'asystole') return (this.rng() - 0.5) * 0.03;

    if (p.rhythm === 'flutter') {
      // Sawtooth flutter waves at about 300/min.
      const f = (t * 5) % 1;
      mv += g.p * 0.22 * (f < 0.5 ? f * 2 - 0.5 : 1.5 - f * 2);
    }

    for (const b of this.beats) {
      const tau = t - b.t;
      if (tau < -0.35 || tau > 0.55) continue;
      if (b.pWave) mv += pShape(tau + 0.16, g.p);
      mv += qrsShape(tau, b.wide) * g.qrs;
      mv += tShape(tau, g.t) * (b.wide ? -0.6 : 1);
    }

    if (p.rhythm === 'af') mv += (this.rng() - 0.5) * 0.06;
    mv += 0.05 * Math.sin(2 * Math.PI * (p.rr / 60) * t);
    mv += (this.rng() - 0.5) * 0.012;
    return mv;
  }

  push(v) {
    this.buffer[this.writeIndex] = v;
    this.writeIndex = (this.writeIndex + 1) % this.buffer.length;
  }

  strip() {
    const out = new Float32Array(this.buffer.length);
    for (let i = 0; i < this.buffer.length; i += 1) out[i] = this.buffer[(this.writeIndex + i) % this.buffer.length];
    return out;
  }

  /** Twelve-lead snapshot: 2.5 s per lead, computed from the same beats. */
  twelveLead(seconds = 2.5) {
    const n = Math.round(seconds * SAMPLE_RATE);
    const start = this.t - seconds;
    const leads = {};
    for (const lead of LEADS) {
      const arr = new Float32Array(n);
      for (let i = 0; i < n; i += 1) arr[i] = this.sampleAt(lead, start + i / SAMPLE_RATE);
      leads[lead] = arr;
    }
    return leads;
  }

  capture(meta = {}) {
    const samples = this.strip();
    let min = Infinity;
    let max = -Infinity;
    for (const v of samples) { if (v < min) min = v; if (v > max) max = v; }
    const record = {
      id: `ecg-${Date.now()}-${this.captured.length + 1}`,
      simTime: Math.round(this.state.p.t),
      label: this.rhythmLabel(),
      hr: Math.round(this.state.p.rhythmRate || this.state.p.hr),
      samples: Array.from(samples),
      sampleRate: SAMPLE_RATE,
      amplitude: Math.round((max - min) * 100) / 100,
      ...meta,
    };
    this.captured.push(record);
    return record;
  }
}

/* --------------------------------------------------------------- measurement */

/** Detect R peaks in a strip (simple threshold on a moving baseline). */
export function detectPeaks(samples, sampleRate = SAMPLE_RATE) {
  const peaks = [];
  let max = 0;
  for (const v of samples) max = Math.max(max, Math.abs(v));
  if (max < 0.15) return []; // flat line: noise is not a complex
  const threshold = max * 0.55;
  for (let i = 1; i < samples.length - 1; i += 1) {
    if (samples[i] > threshold && samples[i] >= samples[i - 1] && samples[i] > samples[i + 1]) {
      const last = peaks[peaks.length - 1];
      if (!last || (i - last) / sampleRate > 0.22) peaks.push(i);
    }
  }
  return peaks.map((i) => (i / sampleRate) * 1000);
}

/** Rate and RR variability from the peaks. */
export function rhythmMetrics(samples, sampleRate = SAMPLE_RATE) {
  const peaks = detectPeaks(samples, sampleRate);
  if (peaks.length < 2) return { rate: 0, rrMean: 0, rrSd: 0, irregular: false, peaks };
  const rr = [];
  for (let i = 1; i < peaks.length; i += 1) rr.push(peaks[i] - peaks[i - 1]);
  const mean = rr.reduce((a, b) => a + b, 0) / rr.length;
  const sd = Math.sqrt(rr.reduce((a, b) => a + (b - mean) * (b - mean), 0) / rr.length);
  return { rate: Math.round(60000 / mean), rrMean: Math.round(mean), rrSd: Math.round(sd), irregular: sd > mean * 0.12, peaks };
}

/** QRS width by full-width-half-maximum around the strongest peak. */
export function qrsWidth(samples, sampleRate = SAMPLE_RATE) {
  const peaks = detectPeaks(samples, sampleRate);
  if (!peaks.length) return null;
  const idx = Math.round((peaks[0] / 1000) * sampleRate);
  const peak = Math.abs(samples[idx]);
  const half = peak / 2;
  let left = idx;
  let right = idx;
  while (left > 0 && Math.abs(samples[left]) > half) left -= 1;
  while (right < samples.length - 1 && Math.abs(samples[right]) > half) right += 1;
  return Math.round(((right - left) / sampleRate) * 1000);
}

/** Interval between two caliper points, in ms. */
export function caliperMs(x1, x2, widthPx, seconds) {
  const perPx = (seconds * 1000) / widthPx;
  return Math.round(Math.abs(x2 - x1) * perPx);
}
