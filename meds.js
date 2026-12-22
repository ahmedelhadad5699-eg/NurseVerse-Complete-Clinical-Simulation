/**
 * Medication administration.
 *
 * Every drug carries the five rights and an effect on the engine. The checks are
 * real: a wrong dose, a route the patient has no access for, or a drug that does
 * not match the problem is refused with the reason, and nothing is given.
 *
 * Teaching model, not a prescribing reference.
 */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const FORMULARY = [
  {
    id: 'ceftriaxone',
    name: 'Ceftriaxone',
    strength: '2 g',
    unit: 'g',
    minDose: 1,
    maxDose: 2,
    route: 'IV',
    routes: ['IV'],
    needsIv: true,
    indications: ['sepsis', 'pneumonia', 'urosepsis'],
    timing: 'Within the first hour of recognising sepsis',
    note: 'Broad-spectrum antibiotic. The single most time-critical drug in sepsis.',
    apply(state, dose) {
      const p = state.p;
      p.infection = clamp(p.infection - 0.18 * (dose / 2), 0, 1);
      p.sepsisDrive = clamp(p.sepsisDrive - 0.12 * (dose / 2), 0, 1);
      return {
        message: `Ceftriaxone ${dose} g IV given. The source load and the septic drive are falling; the antibiotic needs time and source control to work.`,
        record: `Ceftriaxone ${dose} g IV administered.`,
      };
    },
  },
  {
    id: 'fluid',
    name: 'Sodium chloride 0.9%',
    strength: '500 mL',
    unit: 'mL',
    minDose: 250,
    maxDose: 1000,
    route: 'IV',
    routes: ['IV'],
    needsIv: true,
    indications: ['sepsis', 'hypotension', 'tachycardia', 'urosepsis', 'postop'],
    timing: 'Bolus over 15 minutes, reassess after each',
    note: 'A fluid bolus raises preload and blood pressure; it does not fix the infection.',
    apply(state, dose) {
      const p = state.p;
      const litres = dose / 1000;
      p.vol = clamp(p.vol + 0.16 * litres, 0.4, 1.35);
      return {
        message: `${dose} mL crystalloid given. Preload is up, so blood pressure and perfusion should follow over the next minutes.`,
        record: `${dose} mL sodium chloride 0.9% IV bolus given.`,
      };
    },
  },
  {
    id: 'salbutamol',
    name: 'Salbutamol',
    strength: '5 mg nebule',
    unit: 'mg',
    minDose: 2.5,
    maxDose: 5,
    route: 'NEB',
    routes: ['NEB'],
    needsIv: false,
    indications: ['asthma', 'wheeze', 'bronchospasm'],
    timing: 'Back to back in severe asthma, reassess after each dose',
    note: 'Relieves bronchospasm within minutes; it does not treat the underlying inflammation.',
    apply(state, dose) {
      const p = state.p;
      const f = dose / 5;
      p.compliance = clamp(p.compliance + 0.22 * f, 0.15, 1.2);
      p.airwayResistance = clamp((p.airwayResistance ?? 1) * (1 - 0.25 * f), 0.4, 3);
      p.hr = clamp(p.hr + 8 * f, 40, 190);
      return {
        message: `Salbutamol ${dose} mg nebulised. The airways are opening: compliance is up and resistance down, with a small rise in heart rate.`,
        record: `Salbutamol ${dose} mg nebulised.`,
      };
    },
  },
  {
    id: 'metoprolol',
    name: 'Metoprolol',
    strength: '5 mg in 5 mL',
    unit: 'mg',
    minDose: 2.5,
    maxDose: 5,
    route: 'IV',
    routes: ['IV'],
    needsIv: false,
    indications: ['fast-af'],
    timing: 'Give slowly and watch the rate and the pressure together',
    note: 'Slows the ventricular rate in fast atrial fibrillation. It also lowers the blood pressure, which matters in a patient who is already hypotensive.',
    apply(state, dose) {
      const p = state.p;
      const f = dose / 5;
      p.hr = clamp(p.hr - 26 * f, 40, 190);
      // The rate has to stay down: without moving the set point the baroreflex
      // pulls the patient straight back to the fast rate.
      p.hrSet = clamp((p.hrSet ?? p.hr) - 26 * f, 40, 190);
      if (p.rhythm === 'af') {
        p.rhythmRate = clamp(p.rhythmRate - 30 * f, 50, 190);
        // Rate control stops the slow loss of contractility the untreated
        // rhythm causes, which is what keeps her from drifting into shock.
        p.rateControlled = true;
      }
      p.svr = clamp(p.svr - 0.04 * f, 0.5, 1.6);
      return {
        message: `Metoprolol ${dose} mg given slowly. The rate should settle over the next few minutes; so will the blood pressure.`,
        record: `Metoprolol ${dose} mg intravenously for fast atrial fibrillation.`,
      };
    },
  },
  {
    id: 'paracetamol',
    name: 'Paracetamol',
    strength: '1 g',
    unit: 'g',
    minDose: 0.5,
    maxDose: 1,
    route: 'IV',
    routes: ['IV', 'PO'],
    needsIv: false,
    indications: ['fever', 'pain', 'postop'],
    timing: 'No more than 4 g in 24 hours from all sources',
    note: 'Brings the temperature down over about twenty minutes. It does not treat the cause of the fever.',
    apply(state, dose) {
      const p = state.p;
      p.temp = clamp(p.temp - 1.0 * (dose / 1), 34.5, 41);
      return {
        message: `Paracetamol ${dose} g given. The temperature should fall over the next twenty minutes; the infection behind it is unchanged.`,
        record: `Paracetamol ${dose} g administered.`,
      };
    },
  },
];

export function drugById(id) {
  return FORMULARY.find((d) => d.id === id) || null;
}

/**
 * Check the five rights before anything is given.
 * `ctx` carries what the trainee has actually done: patient identified, allergies
 * checked, IV access in place, and the problem being treated.
 */
export function checkFiveRights(drug, { dose, route, patientIdentified, allergiesChecked, ivAccess, problem }) {
  const problems = [];
  if (!drug) return { ok: false, problems: ['No drug selected.'] };

  if (!patientIdentified) problems.push('Right patient: identify the patient against the ID band before giving anything.');

  if (!drug.indications.includes(problem)) {
    problems.push(`Right drug: ${drug.name} is not indicated for ${problem}. Check what you are treating.`);
  }

  const d = Number(dose);
  if (!Number.isFinite(d) || d <= 0) problems.push('Right dose: enter a dose.');
  else if (d < drug.minDose || d > drug.maxDose) {
    problems.push(`Right dose: ${d} ${drug.unit} is outside the safe range for ${drug.name} (${drug.minDose}-${drug.maxDose} ${drug.unit}).`);
  }

  if (!drug.routes.includes(route)) {
    problems.push(`Right route: ${drug.name} is not given by ${route}.`);
  } else if ((drug.needsIv || route === 'IV') && !ivAccess) {
    problems.push('Right route: there is no IV access, so an IV drug cannot be given. Site a cannula first.');
  }

  if (!allergiesChecked) problems.push('Right patient: allergy status has not been checked.');

  return { ok: problems.length === 0, problems };
}

/** Give the drug: applies the effect and returns what to record. */
export function administer(state, drug, dose) {
  const result = drug.apply(state, Number(dose));
  return {
    drug: drug.id,
    dose: Number(dose),
    route: drug.route,
    message: result.message,
    record: result.record,
  };
}
