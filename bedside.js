/**
 * Bedside view: the real patient.
 *
 * The patient is a photograph. Everything the view promises is driven by the
 * physiology engine: breathing rate and effort, colour, sweat, the findings at
 * the intercostal space the trainee actually touches, and the alarms.
 *
 * Honest limits (also in FEATURE-INVENTORY.md):
 *  - A photograph cannot deform. Breathing is shown by a small anchored scale of
 *    the chest area plus a moving chest-wall shadow, not by a deforming body.
 *  - Colour is a CSS filter and overlay on the photograph, not a re-rendered skin.
 *  - Placement is judged by side and intercostal space within the chest map below,
 *    which is an approximation drawn over this particular photograph.
 */

import { clamp } from './engine.js?v=46';

export const PHOTO_URL =
  'https://images.pexels.com/photos/20897580/pexels-photo-20897580.jpeg?auto=compress&cs=tinysrgb&w=900';

/** Chest map over the photograph, normalised to the image box. */
export const CHEST_MAP = { x0: 0.06, x1: 0.66, y0: 0.26, y1: 0.92 };

/**
 * Which side and intercostal space a point falls on.
 * The patient faces the camera, so the viewer's left is the patient's right.
 */
export function zoneFromPoint(nx, ny) {
  const { x0, x1, y0, y1 } = CHEST_MAP;
  if (nx < x0 || nx > x1 || ny < y0 || ny > y1) return null;
  const fx = (nx - x0) / (x1 - x0);
  const fy = (ny - y0) / (y1 - y0);
  const side = fx < 0.5 ? 'R' : 'L';
  const ics = clamp(Math.ceil(fy * 6), 1, 6);
  return { side, ics, fx, fy };
}

/** Where this patient's abnormality is. Pneumonia: right lower zone. */
export function abnormalZone(state) {
  if (state.scenarioId === 'er-sepsis-pneumonia') return { side: 'R', ics: [5, 6] };
  if (state.scenarioId === 'er-asthma') return { side: 'both', ics: [1, 2, 3, 4, 5, 6] };
  return null;
}

/**
 * What the trainee hears at a placement. Correct zone returns the engine's
 * finding; anywhere else honestly returns a normal chest.
 */
export function auscultateAt(state, zone, findingsModule) {
  if (!zone) return { ok: false, tone: 'error', text: 'That is not a listening site. Place the chestpiece on the chest wall.' };
  const target = abnormalZone(state);
  const label = `${zone.side === 'R' ? 'Right' : 'Left'} ${ordinal(zone.ics)} intercostal space`;
  let hit = false;
  if (target) {
    if (target.side === 'both') hit = true;
    else hit = target.side === zone.side && zone.ics >= target.ics[0];
  }
  if (hit) {
    const siteId = zone.side === 'R' ? 'chest-r-lower' : 'chest-l-lower';
    const f = findingsModule.examine(state, siteId, 'auscultate');
    return { ok: true, tone: 'abnormal', text: f.text, sound: f.sound, label, zone };
  }
  return {
    ok: true,
    tone: 'normal',
    text: 'Vesicular breath sounds, clear. Nothing abnormal at this space.',
    sound: { type: 'normal', rate: state.v.rr, intensity: 1 },
    label,
    zone,
  };
}

function ordinal(n) {
  return ['', '1st', '2nd', '3rd', '4th', '5th', '6th'][n] || `${n}th`;
}

/** CSS filter that carries the patient's condition onto the photograph. */
export function appearanceFilter(state) {
  const v = state.v;
  const pallor = clamp((93 - v.spo2) / 26 + (1 - clamp(v.perfusion ?? 1, 0, 1)) * 0.5, 0, 1);
  const flush = clamp((v.temp - 37.4) / 1.8, 0, 1);
  const desat = 0.9 - 0.35 * pallor + 0.12 * flush;
  const bright = 1 - 0.10 * pallor + 0.04 * flush;
 * Bedside view: the real patient.
 *
 * The patient is a photograph. Everything the view promises is driven by the
 * physiology engine: breathing rate and effort, colour, sweat, the findings at
 * the intercostal space the trainee actually touches, and the alarms.
 *
 * Honest limits (also in FEATURE-INVENTORY.md):
 *  - A photograph cannot deform. Breathing is shown by a small anchored scale of
 *    the chest area plus a moving chest-wall shadow, not by a deforming body.
 *  - Colour is a CSS filter and overlay on the photograph, not a re-rendered skin.
 *  - Placement is judged by side and intercostal space within the chest map below,
 *    which is an approximation drawn over this particular photograph.
 */

import { clamp } from './engine.js?v=46';

export const PHOTO_URL =
  'https://images.pexels.com/photos/20897580/pexels-photo-20897580.jpeg?auto=compress&cs=tinysrgb&w=900';

/** Chest map over the photograph, normalised to the image box. */
export const CHEST_MAP = { x0: 0.06, x1: 0.66, y0: 0.26, y1: 0.92 };

/**
 * Which side and intercostal space a point falls on.
 * The patient faces the camera, so the viewer's left is the patient's right.
 */
export function zoneFromPoint(nx, ny) {
  const { x0, x1, y0, y1 } = CHEST_MAP;
  if (nx < x0 || nx > x1 || ny < y0 || ny > y1) return null;
  const fx = (nx - x0) / (x1 - x0);
  const fy = (ny - y0) / (y1 - y0);
  const side = fx < 0.5 ? 'R' : 'L';
  const ics = clamp(Math.ceil(fy * 6), 1, 6);
  return { side, ics, fx, fy };
}

/** Where this patient's abnormality is. Pneumonia: right lower zone. */
export function abnormalZone(state) {
  if (state.scenarioId === 'er-sepsis-pneumonia') return { side: 'R', ics: [5, 6] };
  if (state.scenarioId === 'er-asthma') return { side: 'both', ics: [1, 2, 3, 4, 5, 6] };
  return null;
}

/**
 * What the trainee hears at a placement. Correct zone returns the engine's
 * finding; anywhere else honestly returns a normal chest.
 */
export function auscultateAt(state, zone, findingsModule) {
  if (!zone) return { ok: false, tone: 'error', text: 'That is not a listening site. Place the chestpiece on the chest wall.' };
  const target = abnormalZone(state);
  const label = `${zone.side === 'R' ? 'Right' : 'Left'} ${ordinal(zone.ics)} intercostal space`;
  let hit = false;
  if (target) {
    if (target.side === 'both') hit = true;
    else hit = target.side === zone.side && zone.ics >= target.ics[0];
  }
  if (hit) {
    const siteId = zone.side === 'R' ? 'chest-r-lower' : 'chest-l-lower';
    const f = findingsModule.examine(state, siteId, 'auscultate');
    return { ok: true, tone: 'abnormal', text: f.text, sound: f.sound, label, zone };
  }
  return {
    ok: true,
    tone: 'normal',
    text: 'Vesicular breath sounds, clear. Nothing abnormal at this space.',
    sound: { type: 'normal', rate: state.v.rr, intensity: 1 },
    label,
    zone,
  };
}

function ordinal(n) {
  return ['', '1st', '2nd', '3rd', '4th', '5th', '6th'][n] || `${n}th`;
}

/** CSS filter that carries the patient's condition onto the photograph. */
export function appearanceFilter(state) {
  const v = state.v;
  const pallor = clamp((93 - v.spo2) / 26 + (1 - clamp(v.perfusion ?? 1, 0, 1)) * 0.5, 0, 1);
  const flush = clamp((v.temp - 37.4) / 1.8, 0, 1);
  const desat = 0.9 - 0.35 * pallor + 0.12 * flush;
  const bright = 1 - 0.10 * pallor + 0.04 * flush;
  const contrast = 1.02 + 0.05 * pallor;
  const hue = -6 * flush;
  return `saturate(${desat.toFixed(2)}) brightness(${bright.toFixed(2)}) contrast(${contrast.toFixed(2)}) hue-rotate(${hue.toFixed(0)}deg)`;
}

/** Overlay opacities for sweat, cyanosis and mottling. */
export function appearanceOverlays(state) {
  const v = state.v;
  const wob = v.workOfBreathing ?? 0;
  return {
    cyanosis: clamp((93 - v.spo2) / 12, 0, 1) * 0.30,
    sweat: clamp((v.temp - 37.6) / 1.6 + wob * 0.6, 0, 1) * 0.35,
    mottle: clamp((1 - clamp(v.perfusion ?? 1, 0, 1)) * 1.4 - 0.25, 0, 1) * 0.35,
  };
}

/** Alarm list from the engine, not fixed text. */
export function alarmsFrom(state) {
  const v = state.v;
  const out = [];
  if (v.spo2 < 90) out.push({ key: 'spo2', text: `SpO2 ${v.spo2}% low`, level: 'alarm' });
  else if (v.spo2 < 94) out.push({ key: 'spo2', text: `SpO2 ${v.spo2}%`, level: 'warn' });
  if (v.hr > 130 || v.hr < 50) out.push({ key: 'hr', text: `HR ${v.hr}`, level: 'warn' });
  if (v.sbp < 90) out.push({ key: 'bp', text: `SBP ${v.sbp}`, level: 'alarm' });
  if (v.rr > 28) out.push({ key: 'rr', text: `RR ${v.rr}`, level: 'warn' });
  if (v.temp >= 38.5) out.push({ key: 'temp', text: `${v.temp} C`, level: 'warn' });
  return out;
}

/** The bedside markup. The chestpiece and inset are positioned by updateBedside(). */
export function renderBedside(state, opts = {}) {
  return `
  <div class="bedside" id="bedside">
    <div class="bs-alarms" id="bs-alarms"></div>
    <div class="bs-stage" id="bs-stage">
      <div class="bs-photo" id="bs-photo"${opts.photo ? ` style="background-image:url('${opts.photo}')"` : ''}></div>
      <div class="bs-shadow" id="bs-shadow"></div>
      <div class="bs-cyan" id="bs-cyan"></div>
      <div class="bs-sweat" id="bs-sweat"></div>
      <div class="bs-mottle" id="bs-mottle"></div>
      <div class="bs-chip" id="bs-chip">Touch the chest where you listen</div>
      <div class="bs-chestpiece" id="bs-chestpiece" aria-hidden="true">
        <svg viewBox="0 0 56 56" width="56" height="56">
          <circle cx="28" cy="28" r="23" fill="#16242f" stroke="#cfe0ea" stroke-width="2.6"/>
          <circle cx="28" cy="28" r="14" fill="#0c1620" stroke="#7fa2b4" stroke-width="1.2"/>
          <path d="M 43 43 q 11 7 9 13" stroke="#cfe0ea" stroke-width="3.4" fill="none" stroke-linecap="round"/>
        </svg>
      </div>
      <div class="bs-equip" id="bs-equip"></div>
      <div class="bs-scope" id="bs-scope">
        <svg id="bs-scope-svg" viewBox="0 0 120 120" width="120" height="120"></svg>
        <span class="bs-scope-lab" id="bs-scope-lab">anatomy view</span>
      </div>
    </div>
    <div class="bs-tray" id="bs-tray">
      <button class="bs-tool is-on" data-tool="stethoscope"><span>Stethoscope</span></button>
      <button class="bs-tool" data-tool="thermometer"><span>Thermometer</span></button>
      <button class="bs-tool" data-tool="glucometer"><span>Glucometer</span></button>
      <button class="bs-tool" data-tool="nibp"><span>BP cuff</span></button>
      ${equipmentButtons(opts.held)}
      <button class="bs-tool bs-proc" data-bs-med="1"><span>Medication</span></button>
    </div>
    <div class="bs-reading" id="bs-reading">Select an instrument, then touch the patient.</div>
  </div>`;
}

/**
 * Equipment the trainee has taken from the supplies menu. Only what is in the
 * hand appears at the bedside, so nothing can be performed with equipment that
 * was never fetched.
 */
export function equipmentButtons(held = {}) {
  const rows = [
    ['iv', ['cannula-20'], 'IV cannula'],
    ['oxygen', ['nasal', 'mask', 'rebreather', 'venturi'], 'Oxygen'],
    ['suction', ['suction'], 'Suction'],
    ['catheter', ['catheter'], 'Catheter'],
    ['wound', ['dressing'], 'Wound dressing'],
  ];
  return rows
    .filter(([, needs]) => needs.some((id) => held && held[id]))
    .map(([kind, , label]) => `<button class="bs-tool bs-proc" data-bs-proc="${kind}"><span>${label}</span></button>`)
    .join('');
}

/** Per-frame update: breathing, colour, chestpiece, inset, alarms, equipment. */
export function updateBedside(root, state, simTime, ui) {
  if (!root) return;
  const q = (s) => root.querySelector(s);
  const photo = q('#bs-photo');
  if (photo) {
    photo.style.filter = appearanceFilter(state);
    const depth = clamp(0.5 + (state.v.workOfBreathing ?? 0), 0.3, 1.6);
    const phase = Math.sin((simTime * state.v.rr * Math.PI * 2) / 60);
    const lift = 1 + 0.006 * depth * phase;
    photo.style.transform = `scaleY(${lift.toFixed(4)})`;
    photo.style.transformOrigin = '50% 92%';
  }
  const shadow = q('#bs-shadow');
  if (shadow) {
    const phase = Math.sin((simTime * state.v.rr * Math.PI * 2) / 60);
    shadow.style.opacity = (0.25 + 0.35 * Math.max(0, phase) * (0.5 + (state.v.workOfBreathing ?? 0))).toFixed(3);
  }
  const ov = appearanceOverlays(state);
  const setOp = (sel, v) => {
    const el = q(sel);
    if (el) el.style.opacity = v.toFixed(3);
  };
  setOp('#bs-cyan', ov.cyanosis);
  setOp('#bs-sweat', ov.sweat);
  setOp('#bs-mottle', ov.mottle);

  const alarms = alarmsFrom(state);
  const bar = q('#bs-alarms');
  if (bar) {
    const worst = alarms.find((a) => a.level === 'alarm') || alarms[0];
    bar.className = `bs-alarms${worst ? (worst.level === 'alarm' ? ' is-alarm' : ' is-warn') : ''}`;
    bar.innerHTML = worst
      ? `<span class="pulse"></span><b>${worst.text}</b><span class="rest">${alarms.slice(1).map((a) => a.text).join(' · ')}</span>`
      : `<span class="ok">No active alarms</span>`;
  }

  const equip = q('#bs-equip');
  if (equip) {
    const e = (ui && ui.equipment) || {};
    const chips = [];
    if (e.oxygen) chips.push(`<span class="eq eq-face">O2 ${e.oxygen}</span>`);
    if (e.iv) chips.push('<span class="eq eq-arm">IV 20G</span>');
    if (e.suction) chips.push('<span class="eq eq-airway">Suctioned</span>');
    if (e.catheter) chips.push('<span class="eq eq-lower">Catheter</span>');
    if (e.wound) chips.push('<span class="eq eq-flank">Dressing</span>');
    const html = chips.join('');
    if (equip.innerHTML !== html) equip.innerHTML = html;
  }

  if (ui && ui.placement) {
    const cp = q('#bs-chestpiece');
    if (cp) {
      cp.style.left = `${ui.placement.nx * 100}%`;
      cp.style.top = `${ui.placement.ny * 100}%`;
      cp.style.opacity = ui.tool === 'stethoscope' ? 1 : 0;
    }
    const scope = q('#bs-scope-svg');
    if (scope) scope.innerHTML = anatomyInset(ui.placement, ui.hitZone);
    const lab = q('#bs-scope-lab');
    if (lab) lab.textContent = ui.hitZone ? `${ui.hitZone.side} ${ordinal(ui.hitZone.ics)} ICS` : 'anatomy view';
  }
}

/** Ribs, heart shadow and the placed chestpiece, magnified. */
export function anatomyInset(placement, zone) {
  const zx = zone ? (zone.side === 'R' ? 34 : 66) : 50;
  const zy = zone ? 24 + (zone.ics - 1) * 12 : 50;
  const ribs = [30, 42, 54, 66, 78, 90]
    .map((y) => `<path d="M 8 ${y} q 52 -14 104 2" stroke="#3f6b7e" stroke-width="1.6" fill="none" opacity="0.85"/>`)
    .join('');
  return `
    <rect width="120" height="120" fill="#0a1620"/>
    <path d="M 46 8 q -18 26 -12 62 q 6 34 26 42 q 20 -8 26 -42 q 6 -36 -12 -62" fill="rgba(120,170,190,.10)" stroke="#2c4b5c" stroke-width="1"/>
    ${ribs}
    <path d="M 60 34 q -14 10 -12 30 q 2 18 12 24 q 10 -6 12 -24 q 2 -20 -12 -30" fill="rgba(255,90,110,.10)" stroke="rgba(255,120,130,.35)" stroke-width="1"/>
    ${zone ? `<circle cx="${zx}" cy="${zy}" r="6.5" fill="rgba(25,211,230,.25)" stroke="#19d3e6" stroke-width="1.6"/>
      <line x1="${zx}" y1="${zy - 12}" x2="${zx}" y2="${zy - 6}" stroke="#19d3e6" stroke-width="1.4"/>` : ''}
    ${placement ? `<circle cx="${placement.nx * 120}" cy="${placement.ny * 120}" r="3" fill="#ffd479"/>` : ''}
    <text x="60" y="114" text-anchor="middle" font-size="7" fill="#7ea7b8" font-family="system-ui">${zone ? `${zone.side} ${ordinal(zone.ics)} intercostal` : 'place the chestpiece'}</text>`;
}
