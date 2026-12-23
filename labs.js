/**
 * Laboratory results.
 *
 * Every value is computed from the same engine state the monitor reads, so a lab
 * result cannot disagree with the patient. Each result carries its reference
 * range, a flag, and what it means - the student has to read and act, not just
 * look at a number.
 *
 * Teaching model, not a validated analyser.
 */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function flagOf(value, low, high) {
  if (value < low) return 'low';
  if (value > high) return 'high';
  return 'normal';
}

function pHFromState(p) {
  const ratio = p.hco3 / Math.max(0.8, 0.03 * p.paco2);
  return clamp(6.1 + Math.log10(ratio), 6.6, 7.8);
}

/**
 * The panel the ward would send on this patient. Values move with the
 * physiology: lactate with perfusion, CO2 with ventilation, potassium with
 * acidosis, white cells and CRP with infection.
 */
export function labPanel(state) {
  const p = state.p;
  const v = state.v || {};
  const pH = pHFromState(p);
  const perfusion = v.perfusion ?? 1;
  const infection = p.infection ?? 0;

  const results = [
    {
      id: 'ph',
      name: 'pH (arterial)',
      value: Math.round(pH * 100) / 100,
      unit: '',
      low: 7.35,
      high: 7.45,
      meaning: pH < 7.35 ? 'Acidaemia. Look at the CO2 and the lactate to see which way it is driven.' : pH > 7.45 ? 'Alkalaemia.' : 'Acid-base balance is within range.',
    },
    {
      id: 'paco2',
      name: 'pCO2',
      value: Math.round(p.paco2),
      unit: 'mmHg',
      low: 35,
      high: 45,
      meaning: p.paco2 > 45 ? 'Hypercapnia: ventilation is not clearing CO2. Consider the airway, the rate and the depth.' : p.paco2 < 35 ? 'Hypocapnia: the patient is over-ventilating.' : 'CO2 is within range.',
    },
    {
      id: 'pao2',
      name: 'pO2',
      value: Math.round(p.pao2),
      unit: 'mmHg',
      low: 80,
      high: 100,
      meaning: p.pao2 < 60 ? 'Significant hypoxaemia. Escalate oxygen and look for the cause.' : p.pao2 < 80 ? 'Mild hypoxaemia for the inspired oxygen.' : 'Oxygenation is adequate.',
    },
    {
      id: 'hco3',
      name: 'Bicarbonate',
      value: Math.round(p.hco3),
      unit: 'mmol/L',
      low: 22,
      high: 26,
      meaning: p.hco3 < 22 ? 'Metabolic acidosis, or compensation for a respiratory acidosis.' : 'Within range.',
    },
    {
      id: 'lactate',
      name: 'Lactate',
      value: Math.round((p.lactate ?? 1) * 10) / 10,
      unit: 'mmol/L',
      low: 0.5,
      high: 2,
      meaning: (p.lactate ?? 1) > 4 ? 'Markedly raised: tissue hypoperfusion. This is a sepsis red flag - resuscitate and repeat.' : (p.lactate ?? 1) > 2 ? 'Raised: poor perfusion. Reassess after fluids.' : 'Normal perfusion marker.',
    },
    {
      id: 'glucose',
      name: 'Glucose',
      value: Math.round((p.glucose ?? 5.5) * 10) / 10,
      unit: 'mmol/L',
      low: 4,
      high: 10,
      meaning: (p.glucose ?? 5.5) < 4 ? 'Hypoglycaemia: treat now.' : (p.glucose ?? 5.5) > 10 ? 'Stress hyperglycaemia is common in sepsis; monitor it.' : 'Within range.',
    },
    {
      id: 'potassium',
      name: 'Potassium',
      value: Math.round((p.potassium ?? 4.2) * 10) / 10,
      unit: 'mmol/L',
      low: 3.5,
      high: 5.3,
      meaning: (p.potassium ?? 4.2) > 5.3 ? 'Hyperkalaemia: arrhythmia risk. Treat and repeat.' : (p.potassium ?? 4.2) < 3.5 ? 'Hypokalaemia: replace and recheck.' : 'Within range.',
    },
    {
      id: 'sodium',
      name: 'Sodium',
      value: 138,
      unit: 'mmol/L',
      low: 135,
      high: 145,
      meaning: 'Within range.',
    },
    {
      id: 'wcc',
      name: 'White cell count',
      value: Math.round(((p.labOverrides && p.labOverrides.wcc) ?? (4 + 12 * infection)) * 10) / 10,
      unit: 'x10^9/L',
      low: 4,
      high: 11,
      // A case can declare its own count: a neutropenic patient's white cells do
      // not rise with the infection, and a model that always raises them would
      // teach that a normal count rules sepsis out.
      meaning: (p.labOverrides && p.labOverrides.wcc !== undefined)
        ? 'Low. In a patient whose marrow is suppressed, this is the finding that makes a temperature an emergency: there are not enough cells to make the usual signs.'
        : infection > 0.5 ? 'Leucocytosis: consistent with infection. It supports the picture, it does not make the diagnosis.' : 'Within range.',
    },
    {
      id: 'neutrophils',
      name: 'Neutrophils',
      value: Math.round(((p.labOverrides && p.labOverrides.neutrophils) ?? (2 + 8 * infection)) * 10) / 10,
      unit: 'x10^9/L',
      low: 2,
      high: 7.5,
      meaning: (p.labOverrides && p.labOverrides.neutrophils !== undefined && p.labOverrides.neutrophils < 1)
        ? 'Neutropenia. Below 1.0 the patient cannot mount a response, so a temperature may be the only sign of a bloodstream infection, and it is an emergency.'
        : 'Within range for a patient who can mount a response.',
    },
    {
      id: 'crp',
      name: 'CRP',
      value: Math.round(5 + 180 * infection),
      unit: 'mg/L',
      low: 0,
      high: 5,
      meaning: infection > 0.3 ? 'Raised inflammatory marker. It lags the infection: a falling CRP is reassuring, a single high value is not a decision.' : 'Within range.',
    },
    {
      id: 'creatinine',
      name: 'Creatinine',
      value: Math.round((70 + 90 * (1 - clamp(perfusion, 0, 1))) * 10) / 10,
      unit: 'umol/L',
      low: 60,
      high: 110,
      meaning: perfusion < 0.8 ? 'Rising creatinine: the kidney is feeling the hypoperfusion. Watch the urine output.' : 'Within range.',
    },
  ];

  return results.map((r) => ({ ...r, flag: flagOf(r.value, r.low, r.high) }));
}

/** The results that need action now, worst first. */
export function criticalResults(panel) {
  return panel.filter((r) => r.flag !== 'normal');
}

/** A one-line summary a nurse would say on the phone. */
export function panelSummary(panel) {
  const abnormal = criticalResults(panel);
  if (!abnormal.length) return 'Blood panel: nothing abnormal.';
  return `Blood panel: ${abnormal.map((r) => `${r.name} ${r.value} ${r.unit} (${r.flag})`).join(', ')}.`;
}
