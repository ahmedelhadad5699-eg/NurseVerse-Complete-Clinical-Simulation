/**
 * ECG synthesis driven by the physiology engine.
 *
 * The trace is generated from the same state that produces the vital signs, so
 * rate, rhythm, and the patient's condition always agree. No recorded strips and
 * no static images: every sample is computed.
 *
 * Educational model: morphology is a teaching approximation, not a diagnostic
 * 12-lead system. Rhythm interpretation guidance is in CLINICAL-REFERENCES.md.
 */

import { clamp, mulberry32 } from './engine.js';

export const SAMPLE_RATE = 250; // Hz
export const STRIP_SECONDS = 6;

const gauss = (x, mu, sigma) => Math.exp(-((x - mu) * (x - mu)) / (2 * sigma * sigma));

/** One beat morphology in mV, tau = seconds since the R peak. */
function beatMorphology(kind, tau, lead) {
  switch (kind) {
    case 'wide':
      return (
        -0.35 * gauss(tau, -0.03, 0.025) +
        1.05 * gauss(tau, 0.0, 0.035) -
        0.55 * gauss(tau, 0.055, 0.035) +
        0.28 * gauss(tau, 0.26, 0.06)
      );
    default:
      // Narrow complex: small Q, tall R, small S, then T.
      return (
        -0.12 * gauss(tau, -0.022, 0.009) +
        1.0 * gauss(tau, 0.0, 0.012) -
        0.22 * gauss(tau, 0.024, 0.012) +
        0.3 * gauss(tau, 0.24, 0.055)
      );
  }
}

function pWave(tau) {
  return 0.13 * gauss(tau, 0, 0.028);
}

export class EcgGenerator {
  constructor(state, seed = 7) {
    this.state = state;
    this.rng = mulberry32(seed);
    this.buffer = new Float32Array(SAMPLE_RATE * STRIP_SECONDS);
    this.writeIndex = 0;
    this.t = 0;
    this.beats = []; // {t, kind}
    this.nextBeatAt = 0.2;
    this.captured = [];
  }

  /** Rhythm label for the monitor and for the ECG event record. */
  rhythmLabel() {
    const s = this.state;
    const p = s.p;
    const hr = Math.round(p.hr);
    switch (p.rhythm) {
      case 'af':
        return `Atrial fibrillation, ${hr} bpm`;
      case 'vt':
        return 'Ventricular tachycardia';
      case 'vf':
        return 'Ventricular fibrillation';
      case 'asystole':
        return 'Asystole';
      case 'svt':
        return `Supraventricular tachycardia, ${hr} bpm`;
      default:
        if (hr > 100) return `Sinus tachycardia, ${hr} bpm`;
        if (hr < 60) return `Sinus bradycardia, ${hr} bpm`;
        return `Sinus rhythm, ${hr} bpm`;
    }
  }

  /** Advance the generator by dt seconds, appending samples. */
  advance(dt) {
    const p = this.state.p;
    const n = Math.max(1, Math.round(dt * SAMPLE_RATE));
    const beatInterval = 60 / clamp(p.rhythmRate || p.hr, 25, 220);

    if (p.rhythm === 'asystole' || p.rhythm === 'vf') {
      this.beats.length = 0;
      this.nextBeatAt = this.t + beatInterval;
    } else if (p.rhythm === 'af') {
      // Irregularly irregular: next interval jittered around the mean.
      while (this.nextBeatAt < this.t + dt) {
        this.beats.push({ t: this.nextBeatAt, kind: 'narrow', p: false });
        const jitter = 0.55 + 0.9 * this.rng();
        this.nextBeatAt += beatInterval * jitter;
      }
    } else if (p.rhythm === 'vt') {
      while (this.nextBeatAt < this.t + dt) {
        this.beats.push({ t: this.nextBeatAt, kind: 'wide', p: false });
        this.nextBeatAt += 60 / clamp(p.rhythmRate || 160, 100, 220);
      }
    } else {
      while (this.nextBeatAt < this.t + dt) {
        this.beats.push({ t: this.nextBeatAt, kind: 'narrow', p: true });
        this.nextBeatAt += beatInterval;
      }
    }
    // Drop old beats we no longer need.
    const horizon = this.t - 2;
    while (this.beats.length && this.beats[0].t < horizon) this.beats.shift();

    for (let i = 0; i < n; i += 1) {
      const t = this.t + i / SAMPLE_RATE;
      this.push(this.sampleAt(t));
    }
    this.t += dt;
  }

  sampleAt(t) {
    const p = this.state.p;
    let mv = 0;
    if (p.rhythm === 'vf') {
      mv =
        0.32 * Math.sin(2 * Math.PI * 4.1 * t + 1.2) +
        0.22 * Math.sin(2 * Math.PI * 6.7 * t + 0.4) +
        0.14 * Math.sin(2 * Math.PI * 2.9 * t + 2.1);
      mv += (this.rng() - 0.5) * 0.05;
    } else if (p.rhythm === 'asystole') {
      mv = (this.rng() - 0.5) * 0.03;
    } else {
      if (p.rhythm === 'flutter') {
        mv += 0.14 * Math.sin(2 * Math.PI * 5.0 * t);
      }
      for (const b of this.beats) {
        const tau = t - b.t;
        if (tau > -0.3 && tau < 0.5) {
          mv += beatMorphology(b.kind, tau);
          if (b.p) mv += pWave(tau + 0.16);
        }
      }
      if (p.rhythm === 'af') {
        mv += (this.rng() - 0.5) * 0.06;
      }
      // Baseline wander from breathing, plus small muscle noise.
      mv += 0.05 * Math.sin(2 * Math.PI * (p.rr / 60) * t);
      mv += (this.rng() - 0.5) * 0.012;
    }
    return mv;
  }

  push(v) {
    this.buffer[this.writeIndex] = v;
    this.writeIndex = (this.writeIndex + 1) % this.buffer.length;
  }

  /** Ordered copy of the last STRIP_SECONDS, oldest first. */
  strip() {
    const out = new Float32Array(this.buffer.length);
    for (let i = 0; i < this.buffer.length; i += 1) {
      out[i] = this.buffer[(this.writeIndex + i) % this.buffer.length];
    }
    return out;
  }

  /**
   * Capture the currently displayed strip. This is a snapshot for review and
   * documentation only; it never touches the physiology engine.
   */
  capture(meta = {}) {
    const samples = this.strip();
    let min = Infinity;
    let max = -Infinity;
    for (const v of samples) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const record = {
      id: `ecg-${Date.now()}-${this.captured.length + 1}`,
      simTime: Math.round(this.state.p.t),
      label: this.rhythmLabel(),
      hr: Math.round(this.state.p.hr),
      samples: Array.from(samples),
      sampleRate: SAMPLE_RATE,
      amplitude: Math.round((max - min) * 100) / 100,
      ...meta,
    };
    this.captured.push(record);
    return record;
  }
}

/** Heart-sound timing (S1/S2) for the audio layer, derived from the same beats. */
export function heartSoundTimes(ecg, fromT, toT) {
  return ecg.beats
    .filter((b) => b.t >= fromT && b.t < toT)
    .map((b) => ({ s1: b.t, s2: b.t + 0.32 }));
}
