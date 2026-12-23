/**
 * The patient.
 *
 * A patient in a bed, in a room, drawn as layered vector art and animated from
 * the physiology engine: breathing depth and rate, work of breathing, posture,
 * colour, sweat, eyes, mouth. Examination happens by touching the body where the
 * finding actually is.
 *
 * Why vector and not 3D: a WebGL human that looks real needs a scanned/photogrammetry
 * asset and a GPU budget this target phone does not have, and a low-poly figure reads
 * as a toy. Shaded vector art with a real clinical silhouette is the honest middle:
 * it stays under 30 KB, runs at 60 fps on a weak GPU, and every visual cue can be
 * driven by the same numbers as the monitor.
 *
 * appearanceModel() is pure and testable; renderPatientScene() returns SVG markup;
 * updatePatientScene() mutates only transforms and opacities per frame.
 */

import { clamp } from './engine.js?v=68';

/* ------------------------------------------------------------------ model */

/**
 * Map the physiological state to how the patient looks and moves.
 * Pure: no DOM. Everything here is derived from the engine's vitals.
 */
export function appearanceModel(state) {
  const v = state.v;
  const spo2 = v.spo2;
  const perfusion = v.perfusion ?? 1;
  const temp = v.temp;
  const wob = v.workOfBreathing ?? 0;
  const rr = v.rr;
  const consciousness = v.consciousness ?? 1;

  const pallor = clamp((93 - spo2) / 28 + (1 - clamp(perfusion, 0, 1)) * 0.5, 0, 1);
  const cyanosis = clamp((93 - spo2) / 12, 0, 1);
  const flush = clamp((temp - 37.4) / 1.8, 0, 1);
  const sweat = clamp((temp - 37.6) / 1.6 + wob * 0.7 + (pallor > 0.5 ? 0.25 : 0), 0, 1);
  const mottle = clamp((1 - clamp(perfusion, 0, 1)) * 1.4 - 0.2, 0, 1);

  const eyesOpen = consciousness > 0.5;
  const mouthOpen = rr >= 22 || wob > 0.45;
  const browFurrow = wob > 0.35 || (v.painScore ?? 0) > 5;
  const tripod = wob > 0.55;
  const tremor = temp > 38.8 ? 0.8 : 0;

  // Breathing: rate sets the cycle, effort sets how much the chest moves.
  const breathDepth = clamp((0.45 + wob) * (0.55 + (v.workOfBreathing ?? 0) * 0.7), 0.3, 1.5);
  const postureDeg = tripod ? -3 : -12;
  const headTilt = tripod ? -6 : -2;

  return {
    pallor,
    cyanosis,
    flush,
    sweat,
    mottle,
    eyesOpen,
    mouthOpen,
    browFurrow,
    tripod,
    tremor,
    breathDepth,
    breathRate: clamp(rr, 4, 50),
    postureDeg,
    headTilt,
    unresponsive: consciousness < 0.35,
  };
}

/** Sites the trainee can touch on the patient's body. */
export const TOUCH_SITES = [
  { id: 'head-eyes', label: 'Face and eyes', cx: 0, cy: -96, r: 24 },
  { id: 'chest-r-upper', label: 'Right upper chest', x: -22, y: -70, w: 21, h: 13 },
  { id: 'chest-r-mid', label: 'Right mid chest', x: -22, y: -57, w: 21, h: 13 },
  { id: 'chest-r-lower', label: 'Right lower chest', x: -22, y: -44, w: 21, h: 13 },
  { id: 'chest-l-upper', label: 'Left upper chest', x: 1, y: -70, w: 21, h: 13 },
  { id: 'chest-l-mid', label: 'Left mid chest', x: 1, y: -57, w: 21, h: 13 },
  { id: 'chest-l-lower', label: 'Left lower chest', x: 1, y: -44, w: 21, h: 13 },
  { id: 'heart-aortic', label: 'Aortic area', cx: -5, cy: -66, r: 6, heart: true },
  { id: 'heart-pulmonic', label: 'Pulmonic area', cx: 5, cy: -66, r: 6, heart: true },
  { id: 'heart-tricuspid', label: 'Tricuspid area', cx: 4, cy: -52, r: 6, heart: true },
  { id: 'heart-mitral', label: 'Mitral area', cx: 10, cy: -42, r: 6, heart: true },
  { id: 'abdomen', label: 'Abdomen', x: -24, y: -30, w: 48, h: 26 },
  { id: 'skin', label: 'Forearm and skin', x: 22, y: -30, w: 16, h: 26 },
];

/* ------------------------------------------------------------------ render */

export function renderPatientScene(state, opts = {}) {
  const ivAccess = Boolean(opts.ivAccess);
  const hotspots = TOUCH_SITES.map((s) => {
    if (s.r) {
      return `<circle class="pv-hot${s.heart ? ' pv-heart' : ''}" data-site="${s.id}" cx="${s.cx}" cy="${s.cy}" r="${s.r}"><title>${s.label}</title></circle>`;
    }
    return `<rect class="pv-hot" data-site="${s.id}" x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="3"><title>${s.label}</title></rect>`;
  }).join('');

  return `
<svg class="patient-scene" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Patient in a hospital bed">
  <defs>
    <linearGradient id="pv-wall" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#16273a"/><stop offset="100%" stop-color="#0b1622"/>
    </linearGradient>
    <radialGradient id="pv-glow" cx="38%" cy="42%" r="60%">
      <stop offset="0%" stop-color="#3d6076" stop-opacity="0.55"/><stop offset="100%" stop-color="#0b1622" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="pv-mattress" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#e9eff3"/><stop offset="100%" stop-color="#b9c6cf"/>
    </linearGradient>
    <linearGradient id="pv-blanket" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0%" stop-color="#6f93ad"/><stop offset="55%" stop-color="#4e738d"/><stop offset="100%" stop-color="#3a5a72"/>
    </linearGradient>
    <linearGradient id="pv-gown" x1="0" y1="0" x2="0.6" y2="1">
      <stop offset="0%" stop-color="#cfe4ee"/><stop offset="100%" stop-color="#a9c6d6"/>
    </linearGradient>
    <linearGradient id="pv-skin" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0%" stop-color="#e2b491"/><stop offset="100%" stop-color="#c99a76"/>
    </linearGradient>
    <linearGradient id="pv-pillow" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f4f8fa"/><stop offset="100%" stop-color="#cfdae1"/>
    </linearGradient>
    <filter id="pv-soft" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="4"/>
    </filter>
  </defs>

  <!-- room -->
  <rect width="400" height="300" fill="url(#pv-wall)"/>
  <rect width="400" height="300" fill="url(#pv-glow)"/>
  <rect y="252" width="400" height="48" fill="#0a121b"/>
  <rect y="250" width="400" height="3" fill="#1d2f3f" opacity="0.8"/>
  <!-- wall equipment: oxygen outlet and suction, soft focus -->
  <rect x="330" y="70" width="34" height="22" rx="4" fill="#203444" opacity="0.8"/>
  <circle cx="340" cy="81" r="3.5" fill="#3f6f5f"/>
  <circle cx="352" cy="81" r="3.5" fill="#3f5f7f"/>
  <rect x="330" y="104" width="34" height="8" rx="3" fill="#1b2b39" opacity="0.7"/>

  <!-- bed -->
  <rect x="16" y="104" width="28" height="120" rx="9" fill="#1b2c3c" stroke="#2b4155" stroke-width="1"/>
  <rect x="40" y="222" width="342" height="16" rx="7" fill="#152430"/>
  <rect x="56" y="238" width="10" height="30" rx="3" fill="#12202c"/>
  <rect x="356" y="238" width="10" height="30" rx="3" fill="#12202c"/>
  <rect x="40" y="194" width="342" height="30" rx="11" fill="url(#pv-mattress)"/>
  <rect x="40" y="194" width="342" height="7" rx="4" fill="#ffffff" opacity="0.35"/>
  <path d="M58 170 q42 -12 84 0 q6 16 -6 26 q-36 8 -72 0 q-12 -10 -6 -26 z" fill="url(#pv-pillow)" stroke="#c3d1da" stroke-width="0.8"/>
  <path d="M60 172 q40 -9 80 0" stroke="#ffffff" stroke-width="2" opacity="0.5" fill="none"/>

  <!-- legs under the blanket -->
  <path d="M206 200 q46 -16 96 -6 q40 8 66 4 l0 22 q-70 10 -162 0 z" fill="url(#pv-blanket)"/>
  <path d="M232 196 q40 -8 74 -2" stroke="#8fb2c7" stroke-width="1.4" opacity="0.5" fill="none"/>
  <path d="M262 192 q34 -4 60 2" stroke="#2f4c62" stroke-width="1.2" opacity="0.5" fill="none"/>

  <!-- patient -->
  <g id="pv-body" transform="translate(214 206) rotate(-12)">
    <!-- torso -->
    <g id="pv-torso">
      <path id="pv-chest" d="M -27 2 L 27 2 L 31 -44 L 24 -68 L -24 -68 L -31 -44 Z" fill="url(#pv-gown)"/>
      <!-- gown folds and V neck -->
      <path d="M -9 -68 L 0 -52 L 9 -68" fill="none" stroke="#8fb0c4" stroke-width="1.2"/>
      <path d="M -22 -30 q10 6 22 2" stroke="#8fb0c4" stroke-width="0.9" fill="none" opacity="0.7"/>
      <path d="M 18 -58 q4 10 2 20" stroke="#8fb0c4" stroke-width="0.9" fill="none" opacity="0.6"/>
    </g>

    <!-- neck + head -->
    <g id="pv-head">
      <rect x="-8" y="-80" width="16" height="14" rx="6" fill="#c99a76"/>
      <ellipse cx="0" cy="-96" rx="20" ry="23" fill="url(#pv-skin)"/>
      <!-- ear -->
      <ellipse cx="19" cy="-94" rx="4" ry="6" fill="#c99a76"/>
      <!-- hair -->
      <path d="M -20 -104 q4 -20 20 -20 q17 0 20 20 q-8 -9 -20 -9 q-12 0 -20 9 z" fill="#2b2119"/>
      <!-- brows -->
      <path id="pv-brow-l" d="M -12 -105 q5 -2 9 0" stroke="#2b2119" stroke-width="1.6" fill="none" stroke-linecap="round"/>
      <path id="pv-brow-r" d="M 3 -105 q5 -2 9 0" stroke="#2b2119" stroke-width="1.6" fill="none" stroke-linecap="round"/>
      <!-- eyes -->
      <g id="pv-eyes-open">
        <ellipse cx="-6.5" cy="-99" rx="4.2" ry="3" fill="#ffffff"/>
        <ellipse cx="6.5" cy="-99" rx="4.2" ry="3" fill="#ffffff"/>
        <circle cx="-6" cy="-99" r="1.9" fill="#3a2b22"/>
        <circle cx="7" cy="-99" r="1.9" fill="#3a2b22"/>
      </g>
      <g id="pv-eyes-closed" opacity="0">
        <path d="M -11 -99 q4.5 3 9 0" stroke="#5a4436" stroke-width="1.4" fill="none" stroke-linecap="round"/>
        <path d="M 2 -99 q4.5 3 9 0" stroke="#5a4436" stroke-width="1.4" fill="none" stroke-linecap="round"/>
      </g>
      <!-- nose -->
      <path d="M 0 -97 q-2 5 1 6" stroke="#b98462" stroke-width="1.2" fill="none"/>
      <!-- mouth -->
      <path id="pv-mouth-closed" d="M -5 -88 q5 2 10 0" stroke="#a86a5c" stroke-width="1.6" fill="none" stroke-linecap="round"/>
      <ellipse id="pv-mouth-open" cx="0" cy="-87.5" rx="4" ry="3.4" fill="#6d3a37" opacity="0"/>
      <!-- lips tint target for cyanosis -->
      <ellipse id="pv-lips-cyan" cx="0" cy="-88" rx="6" ry="4" fill="#4b7fa8" opacity="0"/>
      <!-- sweat -->
      <g id="pv-sweat" opacity="0">
        <ellipse cx="-13" cy="-107" rx="1.6" ry="2.4" fill="#cfe9ff" opacity="0.9"/>
        <ellipse cx="12" cy="-104" rx="1.4" ry="2.1" fill="#cfe9ff" opacity="0.85"/>
        <ellipse cx="15" cy="-92" rx="1.3" ry="2" fill="#cfe9ff" opacity="0.7"/>
      </g>
      <!-- pallor / flush / mottling overlays on the face -->
      <ellipse id="pv-pallor" cx="0" cy="-96" rx="20" ry="23" fill="#cfd8dd" opacity="0"/>
      <ellipse id="pv-flush" cx="0" cy="-96" rx="20" ry="23" fill="#e06a52" opacity="0"/>
      <ellipse id="pv-face-cyan" cx="0" cy="-96" rx="20" ry="23" fill="#4b7fa8" opacity="0"/>
    </g>

    <!-- arms -->
    <path id="pv-arm-far" d="M -24 -64 q-12 18 -8 38 q2 8 8 10" stroke="#c99a76" stroke-width="13" fill="none" stroke-linecap="round"/>
    <path id="pv-arm-near" d="M 25 -62 q14 16 10 34 q-2 8 -10 8" stroke="#c99a76" stroke-width="13" fill="none" stroke-linecap="round"/>
    <!-- IV cannula and tubing on the near forearm -->
    <g id="pv-iv" opacity="${ivAccess ? 1 : 0}">
      <rect x="30" y="-32" width="10" height="4" rx="2" fill="#e9f6ff" opacity="0.9"/>
      <path d="M 40 -30 q22 -4 26 -22" stroke="#cfe4ee" stroke-width="1.6" fill="none" opacity="0.85"/>
      <path d="M 40 -30 q22 -4 26 -22" stroke="#7fb6d0" stroke-width="0.8" fill="none" opacity="0.9"/>
    </g>

    <!-- abdomen shading and blanket edge -->
    <path d="M -27 2 L 27 2 L 24 -14 L -24 -14 Z" fill="#93b6c8" opacity="0.35"/>
    <path d="M -30 2 q30 8 60 0" stroke="#6f93ad" stroke-width="3" fill="none" opacity="0.6"/>

    <!-- touch regions -->
    <g class="pv-hotspots">${hotspots}</g>
  </g>

  <!-- blanket edge in front of the patient -->
  <path d="M 196 202 q26 -6 56 -2 l0 18 q-30 4 -56 0 z" fill="url(#pv-blanket)" opacity="0.95"/>
  <path d="M 40 200 q40 -4 60 4" stroke="#8fb2c7" stroke-width="1" opacity="0.35" fill="none"/>

  <!-- side rail (near side) -->
  <g opacity="0.55">
    <rect x="120" y="176" width="250" height="4" rx="2" fill="#9fb4c2"/>
    <rect x="120" y="176" width="4" height="34" rx="2" fill="#9fb4c2"/>
    <rect x="366" y="176" width="4" height="34" rx="2" fill="#9fb4c2"/>
    <rect x="120" y="206" width="250" height="4" rx="2" fill="#9fb4c2"/>
  </g>

  <!-- monitor screen on the wall, behind the bed -->
  <g opacity="0.9">
    <rect x="28" y="40" width="96" height="58" rx="5" fill="#0a1520" stroke="#25404f" stroke-width="1.5"/>
    <polyline points="34,74 44,74 48,64 52,84 58,70 66,70 70,60 74,80 82,74 92,74 100,68 108,74 118,74"
      fill="none" stroke="#22d3a6" stroke-width="1.6" opacity="0.9"/>
    <text x="34" y="55" font-family="system-ui, sans-serif" font-size="8" fill="#5f8ba1">ECG II</text>
  </g>
</svg>`;
}

/* ----------------------------------------------------------------- animate */

/**
 * Apply one animation frame. Only transforms and opacities change, so the browser
 * never re-parses the scene.
 */
export function updatePatientScene(root, state, simTime) {
  if (!root) return;
  const a = appearanceModel(state);
  const q = (sel) => root.querySelector(sel);

  // Breathing phase: one cycle per breath at the current rate.
  const phase = Math.sin((simTime * a.breathRate * Math.PI * 2) / 60);
  const chest = q('#pv-chest');
  if (chest) {
    const lift = 1 + 0.045 * a.breathDepth * phase;
    chest.setAttribute('transform', `translate(0 2) scale(1 ${lift.toFixed(3)}) translate(0 -2)`);
  }
  const head = q('#pv-head');
  if (head) {
    const bob = -1.6 * a.breathDepth * phase;
    const tremor = a.tremor ? (Math.sin(simTime * 22) * 0.5 * a.tremor).toFixed(2) : 0;
    head.setAttribute('transform', `translate(${tremor} ${bob.toFixed(2)}) rotate(${a.headTilt})`);
  }
  const body = q('#pv-body');
  if (body) body.setAttribute('transform', `translate(214 206) rotate(${a.postureDeg})`);

  const setOpacity = (sel, value) => {
    const el = q(sel);
    if (el) el.setAttribute('opacity', value.toFixed(2));
  };
  setOpacity('#pv-eyes-open', a.eyesOpen ? 1 : 0);
  setOpacity('#pv-eyes-closed', a.eyesOpen ? 0 : 1);
  setOpacity('#pv-mouth-open', a.mouthOpen ? 1 : 0);
  setOpacity('#pv-mouth-closed', a.mouthOpen ? 0 : 1);
  setOpacity('#pv-sweat', a.sweat * 0.95);
  setOpacity('#pv-pallor', a.pallor * 0.45);
  setOpacity('#pv-flush', a.flush * 0.35);
  setOpacity('#pv-face-cyan', a.cyanosis * 0.28);
  setOpacity('#pv-lips-cyan', a.cyanosis * 0.55);

  const browL = q('#pv-brow-l');
  const browR = q('#pv-brow-r');
  if (browL && browR) {
    const tilt = a.browFurrow ? 2.2 : 0;
    browL.setAttribute('transform', `rotate(${tilt} -8 -105)`);
    browR.setAttribute('transform', `rotate(${-tilt} 8 -105)`);
  }
}

/** Which site was touched, from an SVG element's data-site. */
export function siteFromTouch(el) {
  return el && el.dataset ? el.dataset.site || null : null;
}
