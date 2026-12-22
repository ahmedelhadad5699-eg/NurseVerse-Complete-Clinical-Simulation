/**
 * Examination findings.
 *
 * Every finding is derived from the physiology state at the moment of the
 * examination. Nothing here is a fixed script: a chest that is clear at minute
 * two can have crackles at minute eight because the patient changed.
 *
 * The sounds requested here are synthesised by audio.js from the same numbers.
 */

import { clamp } from './engine.js?v=36';

export const EXAM_SITES = [
  { id: 'general', label: 'General appearance', techniques: ['inspect'] },
  { id: 'head-eyes', label: 'Eyes and pupils', techniques: ['inspect'] },
  { id: 'chest-r-upper', label: 'Right upper chest', techniques: ['inspect', 'palpate', 'percuss', 'auscultate'], zone: 'lung' },
  { id: 'chest-r-mid', label: 'Right mid chest', techniques: ['inspect', 'palpate', 'percuss', 'auscultate'], zone: 'lung' },
  { id: 'chest-r-lower', label: 'Right lower chest', techniques: ['inspect', 'palpate', 'percuss', 'auscultate'], zone: 'lung' },
  { id: 'chest-l-upper', label: 'Left upper chest', techniques: ['inspect', 'palpate', 'percuss', 'auscultate'], zone: 'lung' },
  { id: 'chest-l-mid', label: 'Left mid chest', techniques: ['inspect', 'palpate', 'percuss', 'auscultate'], zone: 'lung' },
  { id: 'chest-l-lower', label: 'Left lower chest', techniques: ['inspect', 'palpate', 'percuss', 'auscultate'], zone: 'lung' },
  { id: 'heart-aortic', label: 'Aortic area (right 2nd intercostal space)', techniques: ['auscultate'], zone: 'heart' },
  { id: 'heart-pulmonic', label: 'Pulmonic area (left 2nd intercostal space)', techniques: ['auscultate'], zone: 'heart' },
  { id: 'heart-tricuspid', label: 'Tricuspid area (left 4th intercostal space)', techniques: ['auscultate'], zone: 'heart' },
  { id: 'heart-mitral', label: 'Mitral area (apex, 5th intercostal space)', techniques: ['auscultate'], zone: 'heart' },
  { id: 'abdomen', label: 'Abdomen', techniques: ['inspect', 'auscultate', 'palpate'] },
  { id: 'skin', label: 'Skin and perfusion', techniques: ['inspect', 'palpate'] },
  { id: 'legs', label: 'Legs and ankles', techniques: ['inspect', 'palpate'] },
];

export function siteById(id) {
  return EXAM_SITES.find((s) => s.id === id) || EXAM_SITES[0];
}

const fmt = (n, unit = '') => `${n}${unit}`;

/** Which lung zones are abnormal, from the scenario and the state. */
function lungZoneProfile(state) {
  const p = state.p;
  const scenario = state.scenarioId || '';
  const zones = {};
  for (const id of ['chest-r-upper', 'chest-r-mid', 'chest-r-lower', 'chest-l-upper', 'chest-l-mid', 'chest-l-lower']) {
    zones[id] = { crackles: 0, wheeze: 0, dull: 0, airEntry: 1 };
  }
  if (scenario === 'er-sepsis-pneumonia') {
    // Right lower lobe consolidation, worsening as the infection grows.
    const sev = clamp(p.infection, 0, 1);
    zones['chest-r-lower'].crackles = 0.5 + 0.5 * sev;
    zones['chest-r-lower'].dull = 0.4 + 0.5 * sev;
    zones['chest-r-lower'].airEntry = clamp(1 - 0.45 * sev, 0.4, 1);
    zones['chest-r-mid'].crackles = 0.25 * sev;
    zones['chest-r-mid'].airEntry = clamp(1 - 0.15 * sev, 0.6, 1);
  }
  if (scenario === 'er-asthma') {
    const sev = clamp(1 - p.compliance, 0, 1);
    for (const id of Object.keys(zones)) {
      zones[id].wheeze = clamp(0.4 + sev, 0, 1);
      zones[id].airEntry = clamp(1 - 0.5 * sev, 0.35, 1);
    }
    if (p.flags.silentChest) {
      for (const id of Object.keys(zones)) {
        zones[id].wheeze = 0;
        zones[id].airEntry = 0.12;
      }
    }
  }
  // General hypoxaemia worsens air entry a little everywhere.
  const hypox = clamp((94 - state.v.spo2) / 20, 0, 0.4);
  for (const id of Object.keys(zones)) {
    zones[id].airEntry = clamp(zones[id].airEntry - hypox * 0.3, 0.05, 1);
  }
  return zones;
}

function lungFinding(state, siteId) {
  const z = lungZoneProfile(state)[siteId];
  const p = state.p;
  const parts = [];
  const sound = { type: 'normal', rate: p.rr, intensity: z.airEntry };

  if (p.flags.silentChest) {
    parts.push('Very quiet: air entry is barely audible.');
    sound.type = 'silent';
  } else if (z.wheeze > 0.45) {
    parts.push('Widespread expiratory wheeze.');
    sound.type = 'wheeze';
    sound.intensity = z.wheeze;
  } else if (z.crackles > 0.35) {
    parts.push('Fine inspiratory crackles.');
    sound.type = 'crackles';
    sound.intensity = z.crackles;
  } else {
    parts.push('Vesicular breath sounds, clear.');
  }
  if (z.airEntry < 0.7 && !p.flags.silentChest) parts.push('Air entry is reduced compared with the other side.');
  if (state.v.rr > 26) parts.push('Respiratory rate is high and the patient is using accessory muscles.');
  return { text: parts.join(' '), sound };
}

function percussionFinding(state, siteId) {
  const z = lungZoneProfile(state)[siteId];
  if (z.dull > 0.4) return { text: 'Dull to percussion over this area.', tone: 'abnormal' };
  return { text: 'Resonant to percussion.', tone: 'normal' };
}

function heartFinding(state, siteId) {
  const p = state.p;
  const hr = Math.round(p.hr);
  if (p.rhythm === 'af') {
    return { text: `Irregularly irregular heart sounds at about ${hr}/min. No clear S1 variability is audible at this site.`, sound: { type: 'heart', rate: hr, rhythm: 'irregular' } };
  }
  const tone = hr > 100 ? 'Fast but regular' : 'Regular';
  return { text: `${tone} S1 and S2 at about ${hr}/min. No added sounds or murmur heard here.`, sound: { type: 'heart', rate: hr, rhythm: 'regular' } };
}

/**
 * Perform one examination. Returns a documented-style finding plus the sound
 * specification for the audio layer.
 */
export function examine(state, siteId, technique) {
  const v = state.v;
  const p = state.p;
  const site = siteById(siteId);

  if (!site.techniques.includes(technique)) {
    return { ok: false, text: `${technique} is not a valid technique for ${site.label.toLowerCase()}.`, tone: 'error' };
  }

  switch (siteId) {
    case 'general':
      return {
        ok: true,
        tone: v.consciousness < 0.8 ? 'abnormal' : 'normal',
        text:
          `Patient is ${v.avpu === 'A' ? 'alert' : v.avpu === 'V' ? 'responding to voice' : v.avpu === 'P' ? 'responding to pain' : 'unresponsive'}, ` +
          `${v.workOfBreathing > 0.5 ? 'clearly working to breathe' : 'breathing comfortably'}. ` +
          `Skin is ${v.capRefill > 3 ? 'cool and mottled' : 'warm'}, capillary refill ${fmt(v.capRefill, ' s')}. ` +
          `${p.painScore >= 4 ? `Reports pain ${p.painScore}/10.` : 'Denies significant pain.'}`,
      };
    case 'head-eyes': {
      const pupils = v.consciousness < 0.5 ? 'Pupils equal, sluggish to light.' : 'Pupils equal and reactive to light.';
      return { ok: true, tone: v.consciousness < 0.8 ? 'abnormal' : 'normal', text: `${pupils} GCS ${v.gcs} (${v.avpu}). Blood glucose ${fmt(v.glucose, ' mmol/L')}.` };
    }
    case 'abdomen':
      if (technique === 'auscultate') return { ok: true, tone: 'normal', text: 'Bowel sounds present in all four quadrants.', sound: { type: 'bowel' } };
      if (technique === 'palpate') return { ok: true, tone: 'normal', text: 'Soft, non-tender, no guarding or rebound. No organomegaly.' };
      return { ok: true, tone: 'normal', text: 'Abdomen flat, moves with respiration, no distension or scars.' };
    case 'skin':
      return {
        ok: true,
        tone: v.capRefill > 3 ? 'abnormal' : 'normal',
        text:
          `Capillary refill ${fmt(v.capRefill, ' s')}. Skin ${v.capRefill > 3 ? 'cool peripherally, mottled' : 'warm and well perfused'}. ` +
          `Temperature ${fmt(v.temp, ' C')}. ${v.temp > 38.2 ? 'Flushed and sweating.' : 'No diaphoresis.'}`,
      };
    case 'legs':
      return { ok: true, tone: 'normal', text: 'No peripheral oedema. Calves soft and non-tender. Peripheral pulses palpable.' };
    default:
      break;
  }

  if (site.zone === 'lung') {
    if (technique === 'auscultate') {
      const f = lungFinding(state, siteId);
      return { ok: true, tone: f.text.includes('clear') ? 'normal' : 'abnormal', text: f.text, sound: f.sound };
    }
    if (technique === 'percuss') return { ok: true, ...percussionFinding(state, siteId) };
    if (technique === 'palpate') {
      return {
        ok: true,
        tone: 'normal',
        text: state.v.rr > 26 ? 'Chest expansion reduced on the right, with increased effort.' : 'Chest expansion symmetrical, no crepitus or tenderness.',
      };
    }
    return { ok: true, tone: 'normal', text: 'No scars, no visible accessory muscle use at rest.' };
  }

  if (site.zone === 'heart') {
    const f = heartFinding(state, siteId);
    return { ok: true, tone: 'normal', text: f.text, sound: f.sound };
  }

  return { ok: true, tone: 'normal', text: 'No abnormality detected.' };
}

/** A short summary of what the trainee has actually examined, for the record. */
export function examinationSummary(findings) {
  if (!findings.length) return 'No examination recorded.';
  return findings.map((f) => `${f.site}: ${f.text}`).join('\n');
}
