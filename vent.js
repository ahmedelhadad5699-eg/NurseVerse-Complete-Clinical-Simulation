/**
 * Mechanical ventilation.
 *
 * The ventilator is not a display: every setting changes the patient's state.
 * PEEP recruits collapsed lung (oxygenation up, preload and blood pressure
 * down), rate and tidal volume set alveolar ventilation (CO2 down as minute
 * volume rises), FiO2 sets the alveolar oxygen fraction, and the patient's own
 * respiratory drive keeps fighting the set rate. Pressure and flow traces are
 * generated from the same settings, so a change on screen moves the numbers
 * and the waveform together.
 *
 * Teaching model, not a clinical device. Numbers are approximations.
 */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const VENT_MODES = [
  { id: 'ac-vc', label: 'AC/VC', desc: 'Volume control: every breath gets the set volume, patient can trigger extra breaths' },
  { id: 'simv', label: 'SIMV', desc: 'Set breaths plus the patient\'s own supported breaths between them' },
  { id: 'psv', label: 'PSV', desc: 'Patient triggers every breath, the ventilator adds pressure support' },
  { id: 'cpap', label: 'CPAP', desc: 'Continuous positive pressure only, the patient does all the work' },
];

export function defaultVent() {
  return {
    on: false,
    tube: false,          // an airway has to be secured before ventilation
    mode: 'ac-vc',
    fio2: 0.40,
    peep: 5,
    vt: 450,
    rate: 14,
    ie: 2,                // 1:2
    flow: 50,             // L/min inspiratory flow in volume control
    ps: 12,               // pressure support, cmH2O
    trigger: -1.5,        // cmH2O
    minutesOn: 0,
    highFio2Minutes: 0,
    d: null,              // last derived measurements
  };
}

/** Anatomical dead space, ~2.2 mL/kg. */
function deadSpace(p) {
  return clamp(2.2 * (p.weightKg ?? 70), 90, 220);
}

/** Absolute respiratory system compliance, mL/cmH2O. p.compliance is relative (1 = normal). */
export function complianceAbs(p) {
  return clamp(60 * (p.compliance ?? 1), 8, 90);
}

/** Airway resistance, cmH2O/(L/s). */
function resistanceAbs(p) {
  return clamp(6 * (p.airwayResistance ?? 1), 3, 30);
}

/**
 * Work out what the ventilator is actually delivering and what that does to
 * the patient. Called every engine tick while ventilation is running.
 */
export function ventDerived(p, vent) {
  const C = complianceAbs(p);
  const R = resistanceAbs(p);
  const dead = deadSpace(p);
  const patientRate = clamp(p.rr ?? 14, 0, 45);
  const patientVt = clamp(p.vt ?? 450, 80, 800);
  const support = clamp((vent.ps ?? 0) / 20, 0, 1.2);

  let rateEff = vent.rate;
  let vtEff = vent.vt;
  let patientTriggered = 0;
  let patientWork = 0;

  if (vent.mode === 'ac-vc') {
    // Every patient effort gets a full set breath, so the total rate is
    // whichever is higher. A driving patient "overbreathes" the set rate.
    rateEff = Math.max(vent.rate, Math.min(patientRate, vent.rate * 2.2));
    vtEff = vent.vt;
    patientTriggered = Math.max(0, rateEff - vent.rate);
    patientWork = clamp(patientTriggered / 8, 0, 1);
  } else if (vent.mode === 'simv') {
    const spontaneous = Math.max(0, patientRate - vent.rate);
    rateEff = vent.rate + spontaneous;
    vtEff = (vent.rate * vent.vt + spontaneous * patientVt * (1 + support)) / Math.max(1, rateEff);
    patientTriggered = spontaneous;
    patientWork = clamp(spontaneous / Math.max(1, rateEff), 0, 1);
  } else if (vent.mode === 'psv') {
    rateEff = patientRate;
    vtEff = patientVt * (1 + support * 1.1);
    patientTriggered = rateEff;
    patientWork = 0.55;
  } else {
    // CPAP: no support at all, the patient does everything.
    rateEff = patientRate;
    vtEff = patientVt;
    patientTriggered = rateEff;
    patientWork = 1;
  }

  vtEff = clamp(vtEff, 60, 950);
  rateEff = clamp(rateEff, 0, 45);

  const ve = (rateEff * vtEff) / 1000;                       // L/min, exhaled minute volume
  const va = Math.max(0.3, (rateEff * Math.max(20, vtEff - dead)) / 1000); // L/min alveolar

  // ---- Pressures -----------------------------------------------------------
  const cycle = rateEff > 0 ? 60 / rateEff : 60;
  const ti = cycle / (1 + clamp(vent.ie ?? 2, 1, 4));
  const te = cycle - ti;
  // Expiratory time constant: how fast the lung empties (tau = R * C).
  const tau = R * (C / 1000);
  const trapped = clamp((3 * tau - te) / Math.max(0.2, 3 * tau), 0, 1);
  const autoPeep = clamp(trapped * 6 * clamp(rateEff / 16, 0.4, 1.6), 0, 10);

  const resistive = ((vent.flow ?? 50) / 60) * R;
  const elastic = vtEff / C;
  const pplat = vent.peep + autoPeep + elastic;
  const pip = pplat + (vent.mode === 'ac-vc' ? resistive : 0);
  const pmean = vent.peep + 0.45 * (pip - vent.peep) + 0.15 * autoPeep;

  // ---- What it does to the lung -------------------------------------------
  // PEEP recruits collapsed alveoli; below 5 cmH2O the lung derecruits again,
  // and above ~15 cmH2O overdistension starts to hurt gas exchange.
  const recruit = clamp((vent.peep - 5) / 10, 0, 1);
  let shuntFactor = 1 - 0.55 * recruit;
  if (vent.peep < 5) shuntFactor += 0.12 * (5 - vent.peep);
  if (vent.peep > 15) shuntFactor += 0.05 * (vent.peep - 15);

  // Positive pressure squeezes the vena cava: preload, and so blood pressure, falls.
  const preloadFactor = clamp(1 - 0.010 * Math.max(0, vent.peep - 8) - 0.006 * autoPeep, 0.55, 1);

  // Barotrauma / volutrauma risk rises with plateau pressure and tidal volume per kg.
  const mlPerKg = vtEff / Math.max(30, p.weightKg ?? 70);
  const lungStress = clamp((pplat - 28) / 12, 0, 1) * 0.6 + clamp((mlPerKg - 6) / 4, 0, 1) * 0.4;

  return {
    rateEff: Math.round(rateEff * 10) / 10,
    vtEff: Math.round(vtEff),
    ve: Math.round(ve * 10) / 10,
    va: Math.round(va * 100) / 100,
    pip: Math.round(pip),
    pplat: Math.round(pplat),
    pmean: Math.round(pmean),
    autoPeep: Math.round(autoPeep * 10) / 10,
    compliance: Math.round(C),
    resistance: Math.round(R),
    mlPerKg: Math.round(mlPerKg * 10) / 10,
    deadSpace: Math.round(dead),
    shuntFactor: Math.round(shuntFactor * 1000) / 1000,
    preloadFactor: Math.round(preloadFactor * 1000) / 1000,
    lungStress: Math.round(lungStress * 100) / 100,
    patientTriggered: Math.round(patientTriggered * 10) / 10,
    patientWork: Math.round(patientWork * 100) / 100,
    ti: Math.round(ti * 100) / 100,
    te: Math.round(te * 100) / 100,
    tau: Math.round(tau * 100) / 100,
    trapped: Math.round(trapped * 100) / 100,
  };
}

/** Alarms raised by the current state. Each is a real threshold on a real value. */
export function ventAlarms(vent, d, p) {
  const out = [];
  if (!vent.on) return out;
  if (!vent.tube) { out.push({ level: 'red', text: 'No airway - ventilation not reaching the patient' }); return out; }
  if (d.pip >= 40) out.push({ level: 'red', text: `High airway pressure ${d.pip} cmH2O` });
  else if (d.pip >= 32) out.push({ level: 'amber', text: `Airway pressure rising ${d.pip} cmH2O` });
  if (d.ve < 4) out.push({ level: 'red', text: `Low minute volume ${d.ve} L/min` });
  if (vent.mode === 'psv' || vent.mode === 'cpap') {
    if ((p.rr ?? 0) < 4) out.push({ level: 'red', text: 'Apnoea - no spontaneous effort' });
  }
  if (d.autoPeep >= 3) out.push({ level: 'amber', text: `Auto-PEEP ${d.autoPeep} cmH2O - breath stacking` });
  if (d.mlPerKg > 8) out.push({ level: 'amber', text: `Tidal volume ${d.mlPerKg} mL/kg - above lung-protective range` });
  if (vent.fio2 > 0.6) out.push({ level: 'amber', text: `FiO2 ${Math.round(vent.fio2 * 100)}% - absorption atelectasis risk` });
  if (vent.mode === 'ac-vc' && d.patientTriggered >= 4) {
    out.push({ level: 'amber', text: `Patient triggering ${d.patientTriggered} breaths/min above the set rate - consider sedation or a different mode` });
  }
  return out;
}

/**
 * Pressure, flow and volume traces over `seconds`, generated from the current
 * settings and the patient's own effort. Nothing here is a stored picture.
 */
export function ventWaveforms(vent, p, d, seconds = 6, hz = 60, phaseOffset = 0) {
  const n = Math.round(seconds * hz);
  const pressure = new Array(n);
  const flow = new Array(n);
  const volume = new Array(n);
  if (!vent.on || !d) {
    for (let i = 0; i < n; i += 1) { pressure[i] = 0; flow[i] = 0; volume[i] = 0; }
    return { pressure, flow, volume, seconds, hz, pip: 0, peep: 0 };
  }
  const rr = Math.max(4, d.rateEff || vent.rate || 12);
  const cycle = 60 / rr;
  const ti = Math.max(0.25, d.ti || cycle / 3);
  const te = Math.max(0.2, cycle - ti);
  const tau = Math.max(0.12, d.tau || 0.4);
  const peep = vent.peep;
  const peak = Math.max(peep + 2, d.pip);
  const supportPeak = peep + (vent.mode === 'psv' || vent.mode === 'simv' ? vent.ps : 0);
  const spontaneous = vent.mode === 'psv' || vent.mode === 'cpap';
  // A short negative deflection before a patient-triggered breath.
  const effortDip = spontaneous ? 1.2 : d.patientTriggered > 0 ? 0.8 : 0;

  for (let i = 0; i < n; i += 1) {
    const t = i / hz + phaseOffset;
    const phase = t % cycle;
    if (phase < ti) {
      const frac = phase / ti;
      // Volume control: constant flow. Pressure support: fast rise then plateau.
      flow[i] = vent.mode === 'ac-vc' ? vent.flow / 60 : (vent.flow / 60) * (1 - frac) * 1.4;
      volume[i] = d.vtEff * (vent.mode === 'ac-vc' ? frac : 1 - Math.pow(1 - frac, 2));
      const rise = Math.min(1, phase / 0.06);
      const target = vent.mode === 'ac-vc' ? peak : Math.max(peak, supportPeak);
      pressure[i] = peep + (target - peep) * rise - (frac < 0.06 ? effortDip : 0);
    } else {
      const x = phase - ti;
      const decay = Math.exp(-x / tau);
      flow[i] = -(vent.flow / 60) * decay;
      volume[i] = d.vtEff * decay;
      pressure[i] = peep - (x < 0.08 ? effortDip : 0) + (d.autoPeep ? d.autoPeep * (1 - decay) : 0);
    }
  }
  return { pressure, flow, volume, seconds, hz, pip: peak, peep };
}
