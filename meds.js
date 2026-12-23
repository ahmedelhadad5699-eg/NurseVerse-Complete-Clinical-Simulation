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
    id: 'glucagon',
    name: 'Glucagon',
    strength: '1 mg',
    unit: 'mg',
    minDose: 1,
    maxDose: 1,
    route: 'IM',
    routes: ['IM'],
    needsIv: false,
    indications: ['hypoglycaemia', 'severe-hypoglycaemia'],
    timing: 'As soon as severe hypoglycaemia is recognised and the patient cannot swallow safely',
    note: 'Raises the blood glucose by emptying the liver store. It works in about ten minutes and it needs carbohydrate to follow it.',
    apply(state, dose) {
      const p = state.p;
      p.glucose = clamp(p.glucose + 4.5 * dose, 1.2, 25);
      p.glucoseDrain = Math.max(0, (p.glucoseDrain ?? 0) * 0.2);
      p.flags.glucagonGiven = true;
      return {
        message: `Glucagon ${dose} mg IM given. The glucose comes up over about ten minutes; when she can swallow she needs a proper carbohydrate meal, and the reason she dropped needs finding.`,
        record: `Glucagon ${dose} mg IM given for severe hypoglycaemia.`,
      };
    },
  },
  {
    id: 'oral-glucose',
    name: 'Oral glucose gel',
    strength: '20 g',
    unit: 'g',
    minDose: 15,
    maxDose: 20,
    route: 'PO',
    routes: ['PO'],
    needsIv: false,
    indications: ['hypoglycaemia'],
    timing: 'Only in a patient who is awake enough to swallow',
    note: 'Fast, cheap and the first choice in a patient who can swallow. In a drowsy patient it goes into the lungs.',
    apply(state, dose) {
      const p = state.p;
      p.glucose = clamp(p.glucose + 1.6 * (dose / 15), 1.2, 25);
      p.flags.oralGlucoseGiven = true;
      return {
        message: `Oral glucose ${dose} g given. The glucose rises within ten minutes - if she is awake enough to swallow it.`,
        record: `Oral glucose ${dose} g given.`,
      };
    },
  },
  {
    id: 'adrenaline',
    name: 'Adrenaline (epinephrine)',
    strength: '1 mg in 1 mL ampoule',
    unit: 'micrograms',
    minDose: 300,
    maxDose: 500,
    route: 'IM',
    routes: ['IM'],
    needsIv: false,
    indications: ['anaphylaxis', 'anaphylactic-shock', 'stridor'],
    timing: 'Immediately, into the anterolateral thigh, and repeated after five minutes if there is no improvement',
    note: 'The only drug that reverses anaphylaxis. It opens the airway, supports the circulation and stops the mast cells emptying.',
    apply(state, dose) {
      const p = state.p;
      const share = dose / 500;
      p.svrBase = clamp((p.svrBase ?? 1) + 0.55 * share, 0.4, 2.0);
      p.compliance = clamp(p.compliance + 0.25 * share, 0.35, 1.4);
      p.shuntBase = clamp((p.shuntBase ?? 0.03) - 0.05 * share, 0.01, 0.6);
      p.flags.adrenalineGiven = true;
      return {
        message: `Adrenaline ${dose} micrograms IM into the thigh. Within a minute the wheeze is quieter and the blood pressure is coming up. The heart will race and the hands will shake, and that is the drug working.`,
        record: `Adrenaline ${dose} micrograms IM given into the anterolateral thigh for anaphylaxis.`,
      };
    },
  },
  {
    id: 'chlorphenamine',
    name: 'Chlorphenamine',
    strength: '10 mg',
    unit: 'mg',
    minDose: 10,
    maxDose: 10,
    route: 'IV',
    routes: ['IV', 'IM'],
    needsIv: true,
    indications: ['anaphylaxis', 'allergy', 'urticaria'],
    timing: 'After adrenaline, never instead of it',
    note: 'An antihistamine. It settles the rash and does nothing for the airway or the blood pressure, which is why it is not the first drug.',
    apply(state, dose) {
      const p = state.p;
      p.flags.antihistamineGiven = true;
      return {
        message: `Chlorphenamine ${dose} mg given. The rash will settle, and the airway and the blood pressure are exactly as they were - the drug that matters has not been given.`,
        record: `Chlorphenamine ${dose} mg given.`,
      };
    },
  },
  {
    id: 'naloxone',
    name: 'Naloxone',
    strength: '400 micrograms',
    unit: 'micrograms',
    minDose: 100,
    maxDose: 400,
    route: 'IV',
    routes: ['IV', 'IM'],
    needsIv: true,
    indications: ['opioid-respiratory-depression'],
    timing: 'As soon as opioid-induced respiratory depression is recognised, after the airway is supported',
    note: 'Reverses the opioid, and with it the analgesia: the pain comes back hard and he may wake abruptly.',
    apply(state, dose) {
      const p = state.p;
      const before = p.opioidDrive ?? 0;
      p.opioidDrive = clamp(before - 1.1 * (dose / 400), 0, 1);
      p.consciousness = clamp(p.consciousness + 0.18 * (dose / 400), 0, 1);
      return {
        message: `Naloxone ${dose} micrograms IV given. The breathing deepens within a minute and he starts to rouse; the pain will come back with it.`,
        record: `Naloxone ${dose} micrograms IV given for opioid-induced respiratory depression.`,
      };
    },
  },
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
    indications: ['sepsis', 'hypotension', 'tachycardia', 'urosepsis', 'postop', 'haemorrhage', 'hemorrhage', 'bleeding', 'hypovolaemia', 'volume-loss'],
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
      // Treating the bronchospasm stops the exhaustion clock in the engine: a
      // patient who has had a bronchodilator is not the one who tires untreated.
      p.flags.bronchodilatorGiven = true;
      p.flags.fatigue = false;
      p.flags.silentChest = false;
      return {
        message: `Salbutamol ${dose} mg nebulised. The airways are opening: compliance is up and resistance down, with a small rise in heart rate.`,
        record: `Salbutamol ${dose} mg nebulised.`,
      };
    },
  },
  {
    id: 'magnesium',
    name: 'Magnesium sulphate',
    strength: '4 g in 100 mL over 20 minutes',
    unit: 'g',
    minDose: 4,
    maxDose: 4,
    route: 'IV',
    routes: ['IV'],
    needsIv: true,
    indications: ['pre-eclampsia'],
    timing: 'Loading dose over twenty minutes, then a maintenance infusion',
    note: 'The drug that prevents and treats an eclamptic seizure. It is not a blood pressure drug: it is given for the seizure risk, and the loading dose runs over twenty minutes with the reflexes, the breathing and the urine output watched.',
    apply(state, dose) {
      const p = state.p;
      p.flags.magnesiumGiven = true;
      p.svr = Math.max(0.6, p.svr * 0.94);
      return { message: 'Magnesium sulphate loading dose running over twenty minutes.', note: 'Seizure prophylaxis started.' };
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
    indications: ['fast-af', 'myocardial-infarction'],
    timing: 'Give slowly and watch the rate and the pressure together',
    note: 'Slows the ventricular rate in fast atrial fibrillation and takes rate and contractility down in an infarct that is still painful with a high pressure. It also lowers the blood pressure, so it must not be given to a hypotensive, bradycardic or shocked patient.',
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
    id: 'nitrate',
    name: 'Glyceryl trinitrate',
    strength: '0.4 mg sublingual',
    unit: 'mg',
    minDose: 0.3,
    maxDose: 0.8,
    route: 'SL',
    routes: ['SL', 'IV'],
    needsIv: false,
    indications: ['ischaemic-chest-pain', 'myocardial-infarction', 'pulmonary-oedema'],
    timing: 'Repeat every five minutes while the pain persists, with the pressure checked before each dose',
    note: 'Opens the veins and takes the work off the heart, which is why it relieves ischaemic pain. It also lowers the pressure, so a patient who is already hypotensive must not be given it.',
    apply(state, dose) {
      const p = state.p;
      const f = clamp(dose / 0.4, 0.5, 2);
      p.nitrateEffect = clamp((p.nitrateEffect ?? 0) + 0.09 * f, 0, 0.32);
      p.svr = clamp(p.svr - 0.06 * f, 0.5, 1.6);
      p.vol = clamp(p.vol - 0.01 * f, 0.4, 1.3);
      return {
        message: `GTN ${dose} mg sublingual. The veins open, the work of the heart falls and the pain should ease within a few minutes. Check the pressure before the next dose.`,
        record: `Glyceryl trinitrate ${dose} mg sublingual for ischaemic chest pain.`,
      };
    },
  },
  {
    id: 'furosemide',
    name: 'Furosemide',
    strength: '40 mg in 4 mL',
    unit: 'mg',
    minDose: 20,
    maxDose: 80,
    route: 'IV',
    routes: ['IV'],
    needsIv: false,
    indications: ['pulmonary-oedema', 'fluid-overload', 'heart-failure'],
    timing: 'Given slowly, and it works over the next half hour, not in the next minute',
    note: 'Takes the volume off that the congestion is made of. It does not open the airway, so oxygen still matters while it works.',
    apply(state, dose) {
      const p = state.p;
      const f = dose / 40;
      p.vol = clamp(p.vol - 0.03 * f, 0.4, 1.3);
      if (p.oedemaRisk) p.oedema = clamp((p.oedema ?? 0) - 0.12 * f, 0, 1);
      p.potassium = clamp((p.potassium ?? 4.2) - 0.15 * f, 2.5, 6);
      return {
        message: `Furosemide ${dose} mg given. The volume comes off over the next half hour; the oxygen is still doing the work until then.`,
        record: `Furosemide ${dose} mg intravenously.`,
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
      const fevered = p.temp >= 37.8;
      p.temp = clamp(p.temp - 1.0 * (dose / 1), 34.5, 41);
      if (p.painScore > 2) p.painScore = clamp(p.painScore - 2, 0, 10);
      return {
        message: fevered
          ? `Paracetamol ${dose} g given. The temperature should fall over the next twenty minutes; the infection behind it is unchanged.`
          : `Paracetamol ${dose} g given for pain. It takes the edge off over about half an hour; it does nothing about the cause of the pain.`,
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
/**
 * Is this drug indicated for this problem?
 *
 * The case's problem is often narrower than the indication ("dialysis-hypotension"
 * is a hypotension; a woman bleeding after delivery is a haemorrhage), so the
 * match is on the problem containing the indication as well as on equality.
 */
export function isIndicated(drug, problem) {
  if (!drug || !Array.isArray(drug.indications)) return false;
  const problemText = String(problem || '').toLowerCase();
  return drug.indications.some((ind) => problemText === ind || problemText.includes(ind) || ind.includes(problemText));
}

export function checkFiveRights(drug, { dose, route, patientIdentified, allergiesChecked, ivAccess, problem }) {
  const problems = [];
  if (!drug) return { ok: false, problems: ['No drug selected.'] };

  if (!patientIdentified) problems.push('Right patient: identify the patient against the ID band before giving anything.');

  // Indications match the problem, and also match inside it: a case whose problem
  // is "dialysis-hypotension" is a hypotension, and a woman bleeding after
  // delivery is a haemorrhage. Matching the whole string only meant a student
  // was refused the right drug because the case name was narrower than the
  // indication.
  if (!isIndicated(drug, problem)) {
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
