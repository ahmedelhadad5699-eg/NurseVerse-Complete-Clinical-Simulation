import { defaultVent, ventDerived } from './vent.js?v=81';
/**
 * NurseVerse Complete Clinical Simulation - central physiology engine.
 *
 * One deterministic, tick-based model of the patient. It owns the numbers that
 * everything else reads: the monitor, the ECG generator, the examination
 * findings, the audio, the scenario triggers and the evaluation.
 *
 * Educational model, NOT a medical device and NOT clinically validated.
 * It encodes widely taught qualitative relationships plus deliberately simple
 * quantitative approximations; see CLINICAL-REFERENCES.md for sources and for
 * the list of what this model does not represent.
 *
 * Units: seconds for time, bpm, mmHg, %, degrees C, mmol/L, L/min.
 * Pure functions only: no DOM, no timers, no audio, no rendering.
 */

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** Deterministic PRNG so a scenario replays identically from a seed. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Approximate oxygen-haemoglobin dissociation curve (Hill equation). */
export function spo2FromPao2(pao2, pH = 7.4, temp = 37) {
  // P50 shifts right (higher) with acidosis, hypercapnia and fever.
  const p50 = 26.6 * (1 + 0.45 * (7.4 - pH)) * (1 + 0.012 * (temp - 37));
  const n = 2.7;
  const p = Math.max(1, pao2);
  const sat = Math.pow(p, n) / (Math.pow(p, n) + Math.pow(p50, n));
  return clamp(sat * 100, 0, 100);
}

/**
 * Alveolar gas equation -> arterial PO2, with a real shunt equation.
 *
 * Shunt is not a dilution of the alveolar oxygen: the shunted blood never sees
 * the alveolus at all, so what mixes is oxygen CONTENT, not partial pressure.
 * The capillary content is computed at the alveolar PO2, the mixed venous
 * content from the assumed venous saturation, the two are mixed by flow, and
 * the content equation is then inverted to recover the arterial PO2. That is
 * why a shunt of 0.5 keeps a patient at about 90 percent on 40 percent oxygen
 * however high the inspired fraction is pushed.
 *
 * Reference: standard shunt equation, CcO2 = 1.34 x Hb x SaO2 + 0.003 x PO2
 * (see any physiology text; the numbers here are teaching approximations).
 */
export function pao2From({ fio2, paco2, shunt, diffusion = 1, hb = 15, svo2 = 0.7, pvo2 = 40 }) {
  const paO2Alv = Math.max(20, fio2 * (760 - 47) - paco2 / 0.8);
  const qs = clamp(shunt, 0, 0.6);
  const ccO2 = 1.34 * hb * (spo2FromPao2(paO2Alv) / 100) + 0.003 * paO2Alv;
  const cvO2 = 1.34 * hb * svo2 + 0.003 * pvo2;
  const caO2 = ccO2 * (1 - qs) + cvO2 * qs;
  let lo = 20;
  let hi = 600;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const c = 1.34 * hb * (spo2FromPao2(mid) / 100) + 0.003 * mid;
    if (c < caO2) lo = mid;
    else hi = mid;
  }
  return clamp(((lo + hi) / 2) * diffusion, 20, 600);
}

/** Henderson-Hasselbalch, simplified. */
export function pHFrom({ hco3, paco2 }) {
  const ratio = hco3 / Math.max(0.8, 0.03 * paco2);
  return clamp(6.1 + Math.log10(ratio), 6.6, 7.8);
}

/**
 * Create the mutable physiological state for a patient profile.
 * Profile fields are documented in patient.js; every one has a default here so
 * a new department only has to supply what is different.
 */
export function createState(profile, seed = 20261222, scenarioId = null) {
  const p = {
    age: profile.age ?? 40,
    weightKg: profile.weightKg ?? 70,
    sex: profile.sex ?? 'male',
    // Cardiovascular
    vol: profile.vol ?? 1.0, // relative intravascular volume, 1 = euvolemic
    svr: profile.svr ?? 1.0, // relative systemic vascular resistance
    svrBase: profile.svr ?? 1.0,
    contractility: profile.contractility ?? 1.0,
    artCompliance: profile.artCompliance ?? 1.6, // mL/mmHg
    hrSet: profile.hr ?? 76,
    hr: profile.hr ?? 76,
    // Respiratory
    rr: profile.rr ?? 14,
    vt: profile.vt ?? 480, // mL
    compliance: profile.compliance ?? 1.0, // relative; 1 = normal
    airwayResistance: profile.airwayResistance ?? 1.0,
    baseResistance: profile.airwayResistance ?? 1.0,
    // Retained airway secretions (0..1). Only the ICU case starts with any; a
    // case that does not set it never sees this code change anything.
    secretions: profile.secretions ?? 0,
    ufRate: profile.ufRate ?? 0, // mL/hour of ultrafiltration, dialysis only
    ufRemoved: 0,
    // Transient desaturation from a suction pass taken without pre-oxygenation.
    hypoxiaPenalty: 0,
    // Pulmonary oedema (0..1). A case declares `oedemaRisk` in its profile and
    // the fluid that is over its dry weight becomes congestion: the alveoli fill,
    // the shunt rises and the lung stiffens. Only a case that declares it sees it.
    oedemaRisk: profile.oedemaRisk ?? false,
    // Myocardial ischaemia (0..1). A case declares `ischaemiaRisk` and a rate
    // pressure threshold; the muscle is starved when demand outruns supply, and
    // that state drives the pain and the ST segment on the trace.
    ischaemiaRisk: profile.ischaemiaRisk ?? false,
    ischaemiaThreshold: profile.ischaemiaThreshold ?? 9.5,
    ischaemia: 0,
    oedema: 0,
    nitrateEffect: 0,
    complianceBase: profile.compliance ?? 1.0,
    shunt: profile.shunt ?? 0.03,
    shuntBase: profile.shunt ?? 0.03,
    fio2: profile.fio2 ?? 0.21,
    hb: profile.hb ?? 15, // g/dL, used by the shunt equation
    oxygenDevice: null,
    opioidDrive: profile.opioidDrive ?? 0,
    respDriveExtra: profile.respDriveExtra ?? 0,
    glucoseDrain: profile.glucoseDrain ?? 0,
    // Plasma lost through a burn, as a fraction of circulating volume per second.
    // Default 0, so only a case that declares a burn loses volume this way.
    burnLoss: profile.burnLoss ?? 0,
    // Extra breaths a case adds for pain, anxiety or a splinted chest (default 0).
    rrDrive: profile.rrDrive ?? 0,
    paco2: profile.paco2 ?? 40,
    pao2: profile.pao2 ?? 95,
    // Metabolic / infection
    temp: profile.temp ?? 37.0,
    infection: profile.infection ?? 0, // 0..1 source load
    sepsisDrive: profile.sepsisDrive ?? 0, // vasodilation / leak from sepsis
    sepsisRamp: profile.sepsisRamp ?? 1, // how fast this case's infection escalates (per case, not universal)
    lactate: profile.lactate ?? 1.0,
    hco3: profile.hco3 ?? 24,
    glucose: profile.glucose ?? 5.5,
    potassium: profile.potassium ?? 4.2,
    // Neuro / renal / perfusion
    consciousness: profile.consciousness ?? 1, // 1 alert .. 0 unresponsive
    // A case can hold the conscious level down and let it fall (a stroke in
    // evolution). The ceiling comes from the case, so no other case drifts.
    neuroCeilingBase: profile.neuroCeilingBase,
    sedated: profile.sedated ?? false, // a sedated patient's consciousness is held down by the drugs
    urineRate: 1.0, // mL/kg/h
    painScore: profile.painScore ?? 2, // 0..10
    // Rhythm control
    afRisk: profile.afRisk ?? false,
    afDecompensates: profile.afDecompensates ?? false,
    // Stroke volume scales with the size of the ventricle: a 1.4 kg baby moves
    // millilitres, not the 70 mL the adult model assumes.
    svScale: profile.svScale ?? 1,
    // The respiratory constants are adult ones too: dead space, tidal volume and
    // carbon dioxide production all scale with the size of the patient.
    deadSpace: profile.deadSpace ?? 120,
    vtScale: profile.vtScale ?? 1,
    vco2Scale: profile.vco2Scale ?? 1,
    apnoea: profile.apnoea ?? false,
    // Postpartum bleeding, in mL/min, and the running total that the record and
    // the evaluation both read. Blood loss is a volume, not a sentence.
    bleedingRate: profile.bleedingRate ?? 0,
    volumeHrDrive: profile.volumeHrDrive ?? 0,
    bloodLossMl: profile.bloodLossMl ?? 0,
    // The adult consciousness scale does not describe a neonate: tone and
    // responsiveness are charted, not scored out of one.
    adultNeuro: profile.adultNeuro ?? true,
    fetalBase: profile.fetalBase,
    // A case can declare fixed laboratory values (a suppressed marrow, a known
    // potassium) that the physiology model cannot derive.
    labOverrides: profile.labOverrides,
    rhythm: profile.rhythm ?? 'sinus',
    rhythmRate: profile.hr ?? 76,
    irregularity: 0,
    // Measurement gating (nothing shows on a monitor that is not attached)
    monitor: { ecg: false, spo2: false, nibp: false },
    // Ventilation
    vent: { ...defaultVent(), ...(profile.vent || {}) },
    // Bookkeeping
    t: 0,
    ended: false,
    flags: {},
    log: [],
  };
  // Start the patient in the state their sepsis drive implies, so the first
  // reading is coherent rather than a transient.
  p.svr = clamp(p.svrBase * (1 - 0.65 * p.sepsisDrive), 0.25, 3.2);
  const rng = mulberry32(seed);
  const state = {
    p,
    v: {},
    rng,
    seed,
    scenarioId,
    tickCount: 0,
  };
  recompute(state);
  // Settle the model before the case opens. A patient must open at the numbers
  // their own handover gives and stay there until the student acts: the first
  // steps used to move the circulation several times faster than the briefing
  // said, so the student watched the patient crash on arrival. The warm-up runs
  // the cardiovascular and respiratory adaptation with the disease progression
  // paused, so what settles is the model, not the illness.
  // A case whose patient opens drowsy must open drowsy: the ceiling is set
  // before the warm-up so the settled numbers include it, instead of the
  // conscious level starting at 15 and dropping on the first tick after the
  // student has already read the screen.
  if (p.neuroCeilingBase !== undefined) p.neuroCeiling = p.neuroCeilingBase;
  // A case that carries a fetal heart opens with it already beating: the student
  // should hear a number the first time they listen, not a blank.
  if (p.fetalBase !== undefined) p.fetalHr = p.fetalBase;
  p.warmup = true;
  for (let i = 0; i < 600; i += 1) step(state, 1);
  p.warmup = false;
  // The congestion a case opens with is the congestion its own volume implies:
  // without this the oedema starts at nothing and builds over the first minutes,
  // which is the transient this warm-up exists to remove.
  if (p.oedemaRisk) p.oedema = clamp((p.vol - 1.03) / 0.12, 0, 1);
  p.t = 0;
  p.log = [];
  state.tickCount = 0;
  recompute(state);
  return state;
}

/** Derived haemodynamics from the parameter set. */
function haemodynamics(p, preloadFactor = 1) {
  const preload = clamp(p.vol, 0.35, 1.2);
  // Frank-Starling: stroke volume rises with preload, then flattens.
  let sv = 70 * (p.svScale ?? 1) * p.contractility * Math.pow(preload, 1.15) * (1 - 0.25 * Math.max(0, preload - 1.05)) * clamp(preloadFactor, 0.4, 1.1);
  const hrEff = clamp(p.hr, 30, 200);
  // Atrial fibrillation loses the atrial kick and shortens filling time, so the
  // stroke volume falls as the rate climbs. Without this a fast AF patient looks
  // healthier than a slow one, which is the opposite of the bedside.
  if (p.rhythm === 'af') sv = sv * clamp(1 - 0.012 * (hrEff - 90), 0.55, 1);
  const co = (hrEff * sv) / 1000; // L/min
  const svrAbs = 18.6 * p.svr; // mmHg * min / L
  const map = clamp(co * svrAbs, 15, 180);
  const pp = clamp(sv / p.artCompliance, 8, 110);
  const sbp = clamp(map + 0.66 * pp, 30, 260);
  const dbp = clamp(map - 0.34 * pp, 10, 160);
  return { sv, co, map, sbp, dbp, pp };
}

/** Tissue perfusion index 0..1.2, the shared driver of organ effects. */
function perfusionIndex(p, h) {
  const pressure = clamp((h.map - 35) / 40, 0, 1.05);
  const flow = clamp(h.co / 4.2, 0, 1.1);
  const oxygen = clamp((p.pao2 - 35) / 45, 0.05, 1);
  const anaemiaish = 1;
  return clamp(pressure * flow * oxygen * anaemiaish, 0, 1.2);
}

/** Recompute the observable vitals from the parameters. Call after every tick. */
export function recompute(state) {
  const p = state.p;
  const vent = p.vent;
  let shuntEff = p.shunt;
  let preloadFactor = 1;
  if (vent && vent.on) {
    if (!vent.d) vent.d = ventDerived(p, vent);
    // The ventilator owns the inspired oxygen and recruits (or overdistends) lung.
    p.fio2 = vent.fio2;
    shuntEff = clamp(p.shunt * vent.d.shuntFactor, 0.01, 0.6);
    preloadFactor = vent.d.preloadFactor;
  }
  const h = haemodynamics(p, preloadFactor);

  // Gas exchange
  const pH = pHFrom({ hco3: p.hco3, paco2: p.paco2 });
  p.pao2 = pao2From({ fio2: p.fio2, paco2: p.paco2, shunt: shuntEff, hb: p.hb });
  const spo2 = spo2FromPao2Safe(p.pao2, pH, p.temp);
  const perf = perfusionIndex(p, h);

  // Consciousness: driven by cerebral perfusion, oxygenation, glucose, fever.
  let cTarget = p.adultNeuro === false ? 1 : consciousnessTarget(p, h, spo2);
  // A case can hold the conscious level down and let it fall: a stroke in
  // evolution is drowsy at the start and worse later, and the perfusion model
  // alone would have him fully alert because his pressure and saturation are
  // holding. The ceiling comes from the case and is keyed to its id.
  if (p.neuroCeiling !== undefined && p.neuroCeiling !== null) cTarget = Math.min(cTarget, p.neuroCeiling);
  if (p.sedated) cTarget = Math.min(cTarget, 0.35); // sedation, not the patient's own level of alertness
  // An opioid holds the patient down whatever the perfusion and the oxygen say:
  // a man who is breathing badly is also not fully awake, and the sedation does
  // not lift by itself.
  const opioidForSedation = clamp(p.opioidDrive ?? 0, 0, 0.9);
  if (opioidForSedation > 0) cTarget = Math.min(cTarget, 1 - 0.62 * opioidForSedation);
  p.consciousness = p.consciousness + (cTarget - p.consciousness) * 0.06;
  // Carbon dioxide narcosis, for the one case built around it: once the CO2 is
  // high the drowsiness deepens whatever the saturation says.
  if (!p.warmup && state.scenarioId === 'er-copd') {
    const narcosis = clamp(((p.paco2 ?? 56) - 68) / 30, 0, 0.5);
    if (narcosis > 0) p.consciousness = Math.min(p.consciousness, 1 - narcosis);
  }

  // Urine output falls with renal hypoperfusion.
  const renal = clamp((h.map - 50) / 30, 0, 1) * clamp(h.co / 4.0, 0, 1);
  p.urineRate = clamp(1.0 * renal, 0, 2.5);

  const noise = (amp) => (state.rng() - 0.5) * 2 * amp;

  state.v = {
    hr: Math.round(clamp(p.hr + noise(1.2), 20, 220)),
    // The fetal heart, only for a case that carries one. It is a reading the
    // student has to take, so it lives on the state and not in the handover.
    fetalHr: p.fetalHr === undefined ? null : Math.round(clamp(p.fetalHr, 60, 220)),
    sbp: Math.round(clamp(h.sbp + noise(1.5), 30, 260)),
    dbp: Math.round(clamp(h.dbp + noise(1.2), 10, 150)),
    map: Math.round(clamp(h.map + noise(1.2), 15, 180)),
    rr: Math.round(clamp(p.rr + noise(0.4), 4, 60)),
    spo2: Math.round(clamp(spo2 + noise(0.6), 40, 100)),
    temp: Math.round((p.temp + noise(0.05)) * 10) / 10,
    co: Math.round(h.co * 10) / 10,
    sv: Math.round(h.sv),
    pao2: Math.round(p.pao2),
    paco2: Math.round(p.paco2),
    ph: Math.round(pH * 100) / 100,
    lactate: Math.round(p.lactate * 10) / 10,
    glucose: Math.round(p.glucose * 10) / 10,
    potassium: Math.round(p.potassium * 10) / 10,
    urineRate: Math.round(p.urineRate * 100) / 100,
    consciousness: Math.round(p.consciousness * 100) / 100,
    avpu: p.sedated ? 'sedated' : avpuFrom(p.consciousness),
    gcs: gcsFrom(p.consciousness),
    capRefill: Math.round(capRefillSeconds(p, h) * 10) / 10,
    perfusion: Math.round(perf * 100) / 100,
    rhythm: p.rhythm,
    workOfBreathing: Math.round(workOfBreathing(p, spo2) * 100) / 100,
  };
  return state.v;
}

function spo2FromPao2Safe(pao2, pH, temp) {
  return spo2FromPao2(pao2, pH, temp);
}

function consciousnessTarget(p, h, spo2) {
  let target = 1;
  if (h.map < 60) target -= (60 - h.map) / 45;
  if (spo2 < 90) target -= (90 - spo2) / 45;
  if (p.paco2 > 60) target -= (p.paco2 - 60) / 60;
  if (p.glucose < 3.5) target -= (3.5 - p.glucose) / 3;
  if (p.temp > 39.5) target -= (p.temp - 39.5) / 4;
  target -= clamp(p.sepsisDrive, 0, 1) * 0.22; // sepsis-associated encephalopathy
  return clamp(target, 0, 1);
}

export function avpuFrom(c) {
  if (c > 0.85) return 'A';
  if (c > 0.6) return 'V';
  if (c > 0.35) return 'P';
  return 'U';
}

/** AVPU as it is written for a sedated patient: the score is the drug, not the brain. */
export function avpuLabel(state) {
  return state && state.p && state.p.sedated ? 'sedated' : avpuFrom(state && state.p ? state.p.consciousness : 1);
}

export function gcsFrom(c) {
  // Teaching approximation: GCS 15 down to 3, monotonic with consciousness.
  return Math.round(clamp(3 + 12 * c, 3, 15));
}

function capRefillSeconds(p, h) {
  let s = 2.0;
  s += clamp((70 - h.map) / 12, 0, 4);
  s += clamp((4.2 - h.co) * 0.9, 0, 3);
  if (p.temp < 36) s += (36 - p.temp) * 0.6;
  return clamp(s, 1, 9);
}

function workOfBreathing(p, spo2) {
  // 0..1 scale: effort the patient is visibly making.
  const rrPart = clamp((p.rr - 18) / 22, 0, 1);
  const compliancePart = clamp((1 - p.compliance) * 1.2, 0, 1);
  const oxyPart = clamp((94 - spo2) / 12, 0, 1);
  return clamp(0.5 * rrPart + 0.3 * compliancePart + 0.4 * oxyPart, 0, 1);
}

/**
 * Advance the model by dt seconds.
 * Disease progression, baroreflex, gas exchange and metabolism all move here.
 */
export function step(state, dt) {
  const p = state.p;
  if (state.p.ended) return state;
  dt = clamp(dt, 0, 1);
  p.t += dt;
  state.tickCount += 1;

  // ---- Infection / sepsis drive -------------------------------------------
  // Untreated infection worsens; antibiotics reduce it over minutes.
  if (!p.warmup && p.infection > 0) {
    const ramp = p.sepsisRamp ?? 1;
    const growth = p.antibioticActive ? -0.02 : 0.004 * (0.4 + p.infection) * ramp;
    p.infection = clamp(p.infection + growth * dt, 0, 1);
    p.sepsisDrive = clamp(p.sepsisDrive + (p.infection - p.sepsisDrive) * 0.02 * ramp * dt, 0, 1);
    // Consolidation and oedema worsen gas exchange as the infection grows.
    p.shunt = clamp(p.shuntBase * (1 + 0.55 * p.infection), 0, 0.55);
    // Fever follows the infection, capped, and is blunted late in shock.
    const feverTarget = 36.8 + 2.4 * p.infection * (1 - 0.35 * clamp(p.sepsisDrive, 0, 1));
    p.temp += (feverTarget - p.temp) * 0.01 * dt * 60 / 60;
  }

  // ---- Untreated fast atrial fibrillation ------------------------------------
  // A fast AF heart has lost its atrial kick and its filling time, so it works
  // against a rising demand on a falling stroke volume. Left untreated the
  // contractility fades and the pressure goes with it; controlling the rate is
  // what stops that, not time. Reference: Resuscitation Council UK - an unstable
  // tachyarrhythmia is corrected, not watched.
  if (!p.warmup && p.rhythm === 'af' && p.afDecompensates && !p.rateControlled) {
    p.contractility = clamp(p.contractility - 0.0006 * dt, 0.55, 1.2);
  }

  // ---- Postpartum bleeding --------------------------------------------------
  // Loss is taken off the circulating volume as it happens: 500 mL is about 0.05
  // of the relative volume this model works in, which is why a woman can look
  // well while the pads keep filling.
  if (!p.warmup && p.bleedingRate > 0) {
    const ml = p.bleedingRate * (dt / 60);
    p.bloodLossMl = (p.bloodLossMl || 0) + ml;
    p.vol = clamp(p.vol - (ml / 500) * 0.05, 0.4, 1.3);
  }

  // ---- Ultrafiltration -----------------------------------------------------
  // A dialysis session removes volume at the set rate. The machine reports its
  // own numbers happily while the patient's pressure falls, which is the whole
  // point of the dialysis case: p.ufRate is mL/hour.
  if (!p.warmup && p.ufRate > 0) {
    // 0.1 of relative volume per litre removed, which is the scale the
    // haemodynamic model uses: two litres off is about 0.2.
    const litresPerSecond = p.ufRate / 3600000;
    p.vol = clamp(p.vol - litresPerSecond * dt * 0.1, 0.4, 1.3);
    p.ufRemoved = (p.ufRemoved || 0) + (p.ufRate / 3600) * dt;
  }

  // ---- Dialysis: the patient who fails while the machine reports success ------
  // The dialysis case is about a woman whose pressure falls while the machine
  // says the session is going perfectly. Without a clock of its own the crisis
  // only arrived if the student had already chosen the fast rate, which rewards
  // luck rather than recognition: at 500 mL an hour she simply drifted to 118
  // systolic and nothing happened. Now the volume taken off past a small buffer
  // makes her intolerant - vasovagal dilation, yawning, pallor, a steeper fall -
  // and the faster it comes off the sooner and harder it bites. It recovers when
  // the ultrafiltration stops and fluid goes back in, which is what the rescue
  // criterion is for. Keyed to the case id so no other case can see it.
  if (!p.warmup && state.scenarioId === 'dialysis-hypotension') {
    const deficit = Math.max(0, 0.96 - p.vol);
    const speed = clamp((p.ufRate ?? 0) / 500, 0, 4); // 1 at the tolerated rate
    const target = clamp(deficit * 9 * (0.55 + 0.45 * speed), 0, 1);
    const before = p.ufIntolerance ?? 0;
    p.ufIntolerance = clamp(before + (target - before) * clamp(0.02 * dt, 0, 1), 0, 1);
    if (p.ufIntolerance >= 0.3 && !p.flags.ufSymptomatic) {
      p.flags.ufSymptomatic = true;
      logEvent(state, 'system', 'deterioration', 'She has gone pale and is yawning, and says she feels light-headed. The machine still reports the session is on target.');
    } else if (p.ufIntolerance < 0.2 && p.flags.ufSymptomatic) {
      p.flags.ufSymptomatic = false;
    }
  }

  // ---- Airway secretions ---------------------------------------------------
  // Retained secretions narrow the airway and add shunt until they are cleared.
  // Both effects are recomputed every tick, so clearing them recovers the
  // patient rather than leaving a permanent mark.
  if (p.secretions > 0.01) {
    // Recomputed every tick from the base resistance, so clearing the secretions
    // recovers the patient. The shunt accumulation is a per-tick add and is
    // frozen during the warm-up, or the settling loop drives it to its ceiling
    // before the case has even opened.
    p.airwayResistance = clamp(p.baseResistance * (1 + 0.9 * p.secretions), 0.5, 4);
    if (!p.warmup) p.shunt = clamp(p.shunt + 0.3 * p.secretions, 0.01, 0.6);
  }
  // ---- Pulmonary oedema ------------------------------------------------------
  // Left-sided failure is a pressure problem before it is a gas problem: the
  // fluid a patient is carrying over their dry weight backs up into the lung,
  // the shunt climbs and the lung stiffens. Sitting upright takes some of it off
  // the bases, lying flat puts it back, and a diuretic removes the volume the
  // pressure is made of. Case-level and default off: a case declares
  // `oedemaRisk` and nothing else in the simulation can see this code.
  if (!p.warmup && p.oedemaRisk) {
    const overload = clamp((p.vol - 1.03) / 0.12, 0, 1);
    p.oedema = clamp((p.oedema ?? 0) + (overload - (p.oedema ?? 0)) * clamp(0.02 * dt, 0, 1), 0, 1);
    const upright = p.flags && p.flags.posture === 'upright' ? 0.65 : 1;
    const flat = p.flags && p.flags.posture === 'supine' ? 1.15 : 1;
    const congestion = clamp((p.oedema ?? 0) * upright * flat, 0, 1);
    p.shunt = clamp((p.shuntBase ?? 0.04) + 0.30 * congestion, 0.01, 0.5);
    p.compliance = clamp((p.complianceBase ?? 1) * (1 - 0.45 * congestion), 0.25, 1.4);
  }

  // ---- Myocardial ischaemia --------------------------------------------------
  // Supply and demand, not a script. Demand is the rate-pressure product: how
  // hard the heart is working. Supply is the oxygen it is actually getting, so
  // anaemia and hypoxaemia make the same workload ischaemic that would not be
  // otherwise. A case declares `ischaemiaRisk` and its own threshold; resting
  // him, oxygen and a nitrate all lower the product, which is why they work.
  if (!p.warmup && p.ischaemiaRisk) {
    const rpp = (p.hr * (p.sbp ?? 120)) / 1000;
    const supply = clamp(((p.spo2 ?? 97) / 100) * ((p.hb ?? 15) / 15), 0.4, 1.2);
    const threshold = (p.ischaemiaThreshold ?? 12) * supply;
    const target = clamp((rpp - threshold) / Math.max(1, threshold * 0.45), 0, 1);
    p.ischaemia = clamp((p.ischaemia ?? 0) + (target - (p.ischaemia ?? 0)) * clamp(0.03 * dt, 0, 1), 0, 1);
    if ((p.ischaemia ?? 0) > 0.15) {
      // In an ischaemic patient the pain is the ischaemia: it tracks the state in
      // both directions, so relieving the muscle relieves the pain on the screen.
      p.painScore = Math.round(2 + 7 * p.ischaemia);
      p.flags.ischaemiaPain = true;
      if (!p.flags.ischaemiaNoted) {
        p.flags.ischaemiaNoted = true;
        logEvent(state, 'system', 'finding', 'He has central chest tightness and the trace has changed: the ST segment is down in the lateral leads.');
      }
    } else if ((p.ischaemia ?? 0) < 0.08) {
      // The pain was the muscle complaining: when the muscle is being served
      // again the complaint eases, which is what the student should see.
      if (p.flags.ischaemiaPain) p.painScore = Math.min(p.painScore ?? 0, 2);
      p.flags.ischaemiaPain = false;
      p.flags.ischaemiaNoted = false;
    }
  }

  // ---- Untreated pain after surgery ----------------------------------------
  // Shallow breathing from unrelieved pain lets the bases collapse: the shunt
  // creeps up while the pain is high and recovers when it is treated. This is
  // the post-operative case's own clock, keyed to its id, so no other case can
  // drift because of it. Rate chosen so the saturation falls about a point a
  // minute while the pain score is six or more.
  if (!p.warmup && state.scenarioId === 'surg-postop') {
    const pain = p.painScore ?? 0;
    if (pain >= 6) p.atelectasis = clamp((p.atelectasis ?? 0) + 0.00022 * dt, 0, 0.18);
    else if (pain <= 5) p.atelectasis = clamp((p.atelectasis ?? 0) - 0.0003 * dt, 0, 0.18);
    p.shunt = clamp(p.shuntBase * (1 + 0.55 * p.infection) + (p.atelectasis ?? 0), 0, 0.55);
  }

  // ---- COPD: the oxygen that removes the drive -------------------------------
  // The COPD case is titled after the thing that makes it dangerous: oxygen in a
  // patient who retains carbon dioxide removes his hypoxic drive and the CO2
  // climbs while the saturation looks better than it ever has. Without this the
  // case taught a target range but never showed why the top of it matters.
  if (!p.warmup && state.scenarioId === 'er-copd') {
    // The mechanism is the drive, not the number: high-flow oxygen takes away
    // the hypoxic drive, the breathing slows, and the CO2 climbs on its own
    // through the ordinary gas-exchange model. Turn the oxygen back down and the
    // drive returns.
    const highFlow = (p.fio2 ?? 0.21) >= 0.35;
    p.respDriveExtra = highFlow ? -11 : 0;
  }

  // ---- Labour: the fetal heart ---------------------------------------------
  // The fetal heart is not a number in the handover: it is something the student
  // has to listen to, and it answers what they do. It starts tachycardic in this
  // case and settles when the uterus is rested, the mother is off her back and
  // she has oxygen. Keyed to the case id, so no other case carries a fetal heart.
  if (!p.warmup && state.scenarioId === 'obgyn-labour') {
    const base = p.fetalBase ?? 172;
    let target = base;
    if (p.flags.oxytocinStopped) target -= 10;
    if (p.flags.leftLateral) target -= 6;
    if ((p.fio2 ?? 0.21) > 0.28) target -= 4;
    // Decelerations while the uterus is still being stimulated: the contraction
    // cuts the blood supply to a placenta that is already struggling.
    const contracting = p.flags.oxytocinStopped ? 0 : 1;
    const decel = contracting ? Math.max(0, Math.sin(p.t / 7) * 18) : 0;
    p.fetalHrTarget = clamp(target - decel, 90, 200);
    p.fetalHr = p.fetalHr === undefined ? p.fetalHrTarget : p.fetalHr + (p.fetalHrTarget - p.fetalHr) * clamp(dt / 6, 0, 1);
  }

  // ---- The cold newborn ------------------------------------------------------
  // A newborn who is cold does not warm up by himself: he is cold because he
  // cannot feed, and he cannot feed because he is cold. Without this the model
  // brought him up to 36.8 within ten minutes and the teaching evaporated. The
  // temperature holds until the student warms him, and then it comes up.
  if (!p.warmup && state.scenarioId === 'obgyn-newborn' && !p.flags.warmed) {
    p.temp = Math.min(p.temp, 36.15);
  }

  // ---- Postoperative bleeding: the drain keeps filling -----------------------
  // A patient who is bleeding does not hold her pressure while the notes are
  // written. The volume falls with the clock, keyed to this case's id, so the
  // pressure follows the loss instead of the student being told about it. A
  // fluid bolus raises the volume, and the bleeding takes it back down: the
  // pulse stays fast until the surgeon stops the source, which is the teaching.
  if (!p.warmup && state.scenarioId === 'surg-bleed') {
    p.vol = clamp(p.vol - 0.00018 * dt, 0.45, 1.2);
  }

  // ---- Stroke: the brain that is being lost ---------------------------------
  // A clot does not wait for the notes to be written. His conscious level falls
  // with the clock from the moment the case starts, keyed to this case's id so
  // no other case can drift. That is what makes recording the GCS twice worth
  // anything: the second set shows him worse than the first. Nothing here
  // touches the pressure - the case's own rule scores what happens if the
  // student treats it down.
  if (!p.warmup && state.scenarioId === 'ward-stroke') {
    // Set as a ceiling, not as a subtraction: the tick pulls the conscious level
    // back towards its target, so a one-off subtraction is erased within seconds.
    const ceiling = (p.neuroCeilingBase ?? 0.82) - 0.00035 * p.t;
    p.neuroCeiling = clamp(ceiling, 0.35, 1);
  }

  // ---- Untreated bronchospasm ----------------------------------------------
  // The asthma cases say what happens if the wheeze is not treated: the patient
  // tires, the rate falls and the chest goes quiet. That belongs to the model,
  // not to the browser - it used to live in app.js, which meant a headless walk
  // never saw it and the paediatric case never had it at all. Bronchodilator
  // administration clears the flag (see meds.js).
  if (!p.warmup && (state.scenarioId === 'er-asthma' || state.scenarioId === 'peds-asthma')) {
    const onset = state.scenarioId === 'peds-asthma' ? 180 : 300;
    if (!p.flags.bronchodilatorGiven && p.t >= onset && !p.flags.fatigue) {
      p.flags.fatigue = true;
      p.flags.silentChest = true;
      p.compliance = Math.min(p.compliance, 0.5);
      p.shunt = clamp(p.shunt + 0.03, 0.01, 0.55);
      logEvent(state, 'system', 'deterioration', 'The work of breathing is falling and the chest is quieter. This is exhaustion, not improvement.');
    }
  }

  // A suction pass taken without pre-oxygenation leaves a desaturation that
  // decays over about ninety seconds: the student sees it on the monitor.
  if (p.hypoxiaPenalty > 0) {
    p.hypoxiaPenalty = clamp(p.hypoxiaPenalty - dt / 120, 0, 1);
    p.shunt = clamp(p.shunt + 0.28 * p.hypoxiaPenalty, 0.01, 0.75);
  }

  // ---- Cardiovascular ------------------------------------------------------
  // Baroreflex: heart rate rises as MAP falls; sepsis adds sympathetic drive.
  const mapNow = haemodynamics(p).map;
  const baro = clamp((88 - mapNow) * 1.0, -22, 52);
  const feverDrive = clamp((p.temp - 37) * 6, 0, 22);
  const painDrive = p.painScore * 1.5;
  const sepsisHR = p.sepsisDrive * 18;
  // Hypovolaemia drives the rate before the pressure falls: that compensation is
  // exactly what makes a bleeding patient look reassuring on the monitor.
  // Case-level, because how hard a patient compensates is a property of the
  // patient: a fit woman after delivery is not the same as an elderly septic one.
  const volumeDrive = clamp((1 - p.vol) * (p.volumeHrDrive || 0), 0, 45);
  const hrTarget = clamp(p.hrSet + baro + feverDrive + painDrive + sepsisHR + volumeDrive, 40, 165);
  p.hr += (hrTarget - p.hr) * clamp(dt / 12, 0, 1);

  // Sepsis: vasodilation and capillary leak.
  // The dialysis case's vasovagal response is folded in here: the same woman
  // holds her pressure on paper and loses it in the chair.
  const ufVasodilation = 1 - 0.35 * clamp(p.ufIntolerance ?? 0, 0, 1);
  // A nitrate's vasodilation is a state, not an instant: without this the
  // resistance drifts straight back to its baseline and the drug appears to do
  // nothing a minute later.
  if (p.nitrateEffect > 0) p.nitrateEffect = clamp(p.nitrateEffect - 0.00012 * dt, 0, 0.35);
  const nitrateVasodilation = 1 - clamp(p.nitrateEffect ?? 0, 0, 0.35);
  const svrTarget = clamp(p.svrBase * (1 - 0.65 * p.sepsisDrive) * ufVasodilation * nitrateVasodilation, 0.25, 3.2);
  p.svr += (svrTarget - p.svr) * clamp(dt / 30, 0, 1);
  if (!p.warmup && p.sepsisDrive > 0.2) {
    p.vol = clamp(p.vol - 0.00035 * p.sepsisDrive * dt, 0.4, 1.3);
  }

  // ---- Respiratory ---------------------------------------------------------
  // Respiratory drive from hypoxaemia, hypercapnia and acidosis.
  const spo2Now = spo2FromPao2(p.pao2, pHFrom({ hco3: p.hco3, paco2: p.paco2 }), p.temp);
  const hypoxicDrive = clamp((94 - spo2Now) * 1.1, 0, 22);
  // Increased work of breathing from stiff lungs raises the rate.
  const workDrive = clamp((1 - p.compliance) * 40, 0, 16);
  // The opioid blunts the ventilatory response to CO2, so the CO2 climbs without
  // driving the rate up the way it would in anyone else. The hypoxic drive is
  // left alone on purpose: it is the last reflex he has, and it only fires once
  // the saturation is already going.
  const opioidBlunt = clamp(p.opioidDrive ?? 0, 0, 0.9);
  const co2Drive = clamp((p.paco2 - 40) * 0.45, 0, 14) * (1 - opioidBlunt);
  // The acid drive is blunted by the opioid for the same reason the CO2 drive is:
  // both are the same central chemoreceptor, and it is the thing the drug quietens.
  const acidDrive = clamp((7.35 - pHFrom({ hco3: p.hco3, paco2: p.paco2 })) * 40, 0, 10) * (1 - opioidBlunt);
  // Exhaustion lowers the achievable respiratory rate (see the asthma script beat).
  const fatigueFactor = p.flags && p.flags.fatigue ? 0.55 : 1;
  // A case can add a respiratory drive of its own (default 0): a septic patient
  // breathes fast without hypoxaemia and before the CO2 has had time to rise,
  // which this engine otherwise cannot produce.
  const rrTargetBase = clamp((13 + (p.respDriveExtra ?? 0) + hypoxicDrive + co2Drive + acidDrive + workDrive) * fatigueFactor, 6, 44);
  // A tiring patient cannot hold a fast rate however loud the drive gets: the
  // rate falls as the muscles give out, which is why a falling rate in asthma is
  // a warning and not an improvement. Without this cap the hypoxic drive keeps
  // pushing the rate up while the patient is supposed to be exhausted.
  const fatigued = Boolean(p.flags && p.flags.fatigue);
  const rrCeiling = fatigued ? (state.scenarioId === 'peds-asthma' ? 34 : 30) : 44;
  const rrTargetCapped = Math.min(rrTargetBase, rrCeiling);
  // Opioid effect (case-level, default off). The drive is blunted, so the rate
  // falls while the CO2 climbs, and a saturation held up by oxygen is not
  // reassurance: the problem is the breathing, not the oxygen.
  const opioidDrive = clamp(p.opioidDrive ?? 0, 0, 0.9);
  // Pain and anxiety drive the rate up in a way the CO2 loop cannot see: a
  // case can add breaths of its own (default 0), which is how a burned man in
  // pain is tachypnoeic with a normal CO2 rather than breathing 14.
  const rrDrive = p.rrDrive ?? 0;
  const rrTarget = Math.max(3, rrTargetCapped * (1 - opioidDrive) + rrDrive);
  if (p.apnoea) {
    // Apnoea of prematurity: the drive is there, the breath is not. The rate
    // falls to nothing, the saturation follows it down, and a neonate answers
    // that with bradycardia rather than tachycardia. Stimulation or support is
    // what ends it; oxygen alone does not.
    p.rr += (0 - p.rr) * clamp(dt / 1.5, 0, 1);
    p.hrSet = clamp((p.hrSet ?? p.hr) - 0.6 * dt, 40, 200);
    p.hr = clamp(p.hr - 0.6 * dt, 40, 200);
  } else {
    p.rr += (rrTarget - p.rr) * clamp(dt / 10, 0, 1);
  }

  // Tidal volume falls as compliance falls and as rate climbs (shallow breathing).
  const vtTarget = clamp(480 * p.vtScale * p.compliance * (1 - 0.15 * clamp((p.rr - 20) / 26, 0, 1)) * (1 - 0.35 * opioidDrive), 120 * p.vtScale, 700 * p.vtScale);
  p.vt += (vtTarget - p.vt) * clamp(dt / 20, 0, 1);

  // Alveolar ventilation and CO2 balance.
  let va = Math.max(0.6 * p.vtScale, (p.rr * (p.vt - p.deadSpace)) / 1000); // L/min
  if (p.vent && p.vent.on) {
    // Ventilation is delivered by the machine (plus whatever the patient triggers).
    p.vent.d = ventDerived(p, p.vent);
    va = Math.max(0.3, p.vent.d.va);
    p.vent.minutesOn += dt / 60;
    if (p.vent.fio2 > 0.6) {
      p.vent.highFio2Minutes += dt / 60;
      // Sustained high inspired oxygen slowly causes absorption atelectasis.
      if (p.vent.highFio2Minutes > 20) p.shuntBase = clamp(p.shuntBase + 0.00001 * dt, 0, 0.5);
    } else {
      p.vent.highFio2Minutes = 0;
    }
  }
  const vco2 = 0.22 * p.vco2Scale * (1 + 0.25 * p.sepsisDrive + 0.1 * clamp((p.temp - 37) / 2, 0, 1));
  const paco2Target = clamp((0.863 * vco2 * 1000) / va, 18, 110);
  // The warm-up settles the circulation, not the blood gas: a case authored with
  // a CO2 of 58 must still open with a CO2 of 58, or the screen contradicts the
  // briefing one level further down.
  if (!p.warmup) p.paco2 += (paco2Target - p.paco2) * clamp(dt / 45, 0, 1);

  // ---- Acid-base and lactate ----------------------------------------------
  const perf = perfusionIndex(p, haemodynamics(p));
  const lactateProd = perf < 0.9 ? (0.9 - perf) * 0.012 : 0;
  const lactateClear = p.lactate > 2 && perf > 0.95 ? 0.003 : 0;
  if (!p.warmup) p.lactate = clamp(p.lactate + (lactateProd - lactateClear) * dt, 0.4, 20);
  // Bicarbonate: renal compensation is slow, metabolic acidosis is faster.
  const hco3Target = clamp(24 - 0.55 * (p.lactate - 1), 6, 30);
  if (!p.warmup) p.hco3 += (hco3Target - p.hco3) * clamp(dt / 120, 0, 1);

  // ---- Rhythm triggers -----------------------------------------------------
  rhythmTick(state, dt);

  // ---- Glucose drift under stress -----------------------------------------
  if (p.sepsisDrive > 0.3 || p.infection > 0.5) {
    // A case can drain glucose (default 0): too much insulin and no food keeps
    // taking it down, which is why the reading is not a snapshot but a slope.
    p.glucose = clamp(p.glucose + (0.004 - (p.glucoseDrain ?? 0)) * dt, 1.2, 20);
  }

  // ---- Plasma leaking through a burn --------------------------------------
  // A burn over a quarter of the body weeps plasma into the tissue at a rate the
  // case sets (default 0, so no other patient loses volume this way). Without
  // the Parkland fluid replacing it the pressure falls, which is the teaching.
  // The warm-up is the model settling, not the burn weeping: he opens at the
  // numbers his handover gives and starts losing from there.
  // Oral rehydration, when it is running, replaces volume slowly: this is the
  // mechanism that makes oral fluid a treatment rather than a line in the notes.
  if (p.flags && p.flags.oralFluid) {
    p.vol = clamp(p.vol + 0.000018 * dt, 0.3, 1.45);
  }

  if ((p.burnLoss ?? 0) > 0 && !p.warmup) {
    p.vol = clamp(p.vol - p.burnLoss * dt, 0.3, 1.45);
  }

  recompute(state);
  return state;
}

/**
 * Rhythm evolution. Sinus rate follows the heart rate; triggers can switch the
 * patient into atrial fibrillation (hypoxia + sepsis) or ectopy.
 */
function rhythmTick(state, dt) {
  const p = state.p;
  if (p.rhythm === 'sinus') {
    p.rhythmRate = p.hr;
    // Only cases that declare an arrhythmia risk flip into AF on their own; a
    // case that does not teach AF should not wander into it.
    // 0.002 per MINUTE, not per tick: `0.002 * dt * 60` with dt = 1 is a 12 per
    // cent chance every second, which flipped the septic case into fast AF inside
    // the first minute of every run and made it look as though the pressure
    // collapsed for no reason. A case that teaches sepsis must not be quietly
    // teaching AF instead.
    if (p.afRisk && !p.flags.af && (p.pao2 < 62 && p.sepsisDrive > 0.35) && state.rng() < (0.002 * dt) / 60) {
      p.rhythm = 'af';
      p.flags.af = true;
      p.irregularity = 0.35;
      logEvent(state, 'system', 'rhythm', 'Cardiac rhythm changed to atrial fibrillation');
    }
  }
  if (p.rhythm === 'af') {
    // In AF the ventricular rate is the heart rate: the monitor, the strip and
    // the record must all agree on one number.
    p.rhythmRate = clamp(p.hr, 60, 190);
    p.irregularity = 0.35;
  }
}

export function logEvent(state, source, kind, text, extra = {}) {
  state.p.log.push({ t: Math.round(state.p.t), source, kind, text, ...extra });
}

/**
 * Apply a clinical intervention. Returns a result object the UI can report.
 * Every intervention is a deliberate clinical act with an observable effect.
 */
export function applyIntervention(state, action) {
  const p = state.p;
  const out = { ok: true, message: '' };
  switch (action.type) {
    case 'oxygen': {
      const { device, flow } = action;
      const table = {
        nasal: { fio2: (l) => 0.24 + 0.04 * clamp(l, 1, 6), label: 'nasal cannula' },
        mask: { fio2: (l) => 0.28 + 0.035 * clamp(l, 5, 10), label: 'simple face mask' },
        rebreather: { fio2: (l) => 0.6 + 0.03 * clamp(l, 10, 15), label: 'non-rebreather mask' },
        venturi: { fio2: () => 0.4, label: 'Venturi mask 40%' },
      };
      const t = table[device];
      if (!t) return { ok: false, message: 'Unknown oxygen device.' };
      p.oxygenDevice = device;
      p.fio2 = clamp(t.fio2(flow), 0.21, 0.95);
      out.message = `Applied ${t.label} at ${flow} L/min (FiO2 about ${Math.round(p.fio2 * 100)}%).`;
      logEvent(state, 'trainee', 'intervention', out.message);
      break;
    }
    case 'fluid': {
      const ml = action.ml ?? 500;
      // 500 mL in an adult raises relative volume by about 0.06.
      p.vol = clamp(p.vol + ml / 8000, 0.3, 1.45);
      out.message = `Infused ${ml} mL crystalloid.`;
      logEvent(state, 'trainee', 'intervention', out.message);
      break;
    }
    case 'antibiotic': {
      p.antibioticActive = true;
      out.message = 'Antibiotic administered.';
      logEvent(state, 'trainee', 'medication', out.message);
      break;
    }
    case 'position': {
      if (action.position === 'upright') {
        p.compliance = clamp(p.compliance + 0.06, 0.4, 1.4);
        p.flags.posture = 'upright';
        out.message = 'Patient sat upright; work of breathing reduced.';
      } else if (action.position === 'supine') {
        p.compliance = clamp(p.compliance - 0.03, 0.4, 1.4);
        p.flags.posture = 'supine';
        out.message = 'Patient laid supine.';
      }
      logEvent(state, 'trainee', 'intervention', out.message);
      break;
    }
    case 'analgesia': {
      p.painScore = clamp(p.painScore - 4, 0, 10);
      out.message = 'Analgesia given; pain score reduced.';
      logEvent(state, 'trainee', 'medication', out.message);
      break;
    }
    default:
      return { ok: false, message: 'Unsupported intervention.' };
  }
  recompute(state);
  return out;
}

/** Convenience: run the model forward n seconds in fixed steps (tests, previews). */
export function advance(state, seconds, dt = 0.25) {
  let left = seconds;
  while (left > 1e-9) {
    const d = Math.min(dt, left);
    step(state, d);
    left -= d;
  }
  return state;
}
