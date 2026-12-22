/**
 * Procedures.
 *
 * A procedure is a step machine with validation, not a completion button. Each
 * step checks what the trainee actually did and returns educational feedback.
 * Errors have consequences: a missed vein, a breach of aseptic technique, an
 * unverified patient. The engine records every step so evaluation can judge it.
 */

export const SUPPLY_TRAY = [
  { id: 'gloves', label: 'Clean gloves' },
  { id: 'chlorhexidine', label: 'Chlorhexidine 2% skin prep' },
  { id: 'cannula-20', label: 'IV cannula 20G' },
  { id: 'tourniquet', label: 'Tourniquet' },
  { id: 'dressing', label: 'Sterile transparent dressing' },
  { id: 'flush', label: 'Sodium chloride 0.9% flush' },
  { id: 'stethoscope', label: 'Stethoscope' },
  { id: 'thermometer', label: 'Thermometer' },
];

const ok = (feedback, advance = true, data = {}) => ({ ok: true, feedback, advance, data });
const bad = (feedback, data = {}) => ({ ok: false, feedback, advance: false, data });

export const PROCEDURES = {
  auscultation: {
    id: 'auscultation',
    label: 'Chest auscultation',
    intent: 'Listen to heart and lung sounds at anatomically correct sites.',
    steps: [
      {
        id: 'tool',
        prompt: 'Pick the tool you need from the tray.',
        kind: 'choose',
        options: ['stethoscope', 'thermometer', 'glucometer', 'bp-cuff'],
        accept: (choice) =>
          choice === 'stethoscope'
            ? ok('Stethoscope in hand.')
            : bad('That is not the instrument for auscultation. Choose the stethoscope.'),
      },
      {
        id: 'chestpiece',
        prompt: 'Choose the chest piece.',
        kind: 'choose',
        options: ['diaphragm', 'bell'],
        accept: (choice) =>
          choice === 'diaphragm' || choice === 'bell'
            ? ok(
                choice === 'diaphragm'
                  ? 'Diaphragm selected: best for breath sounds and most heart sounds.'
                  : 'Bell selected: best for low-pitched sounds such as mitral stenosis. Lung sounds will be muffled.'
              )
            : bad('Choose either the diaphragm or the bell.'),
      },
      {
        id: 'place',
        prompt: 'Place the chest piece on the patient. Tap a listening site.',
        kind: 'site',
        options: ['chest-r-upper', 'chest-r-mid', 'chest-r-lower', 'chest-l-upper', 'chest-l-mid', 'chest-l-lower', 'heart-aortic', 'heart-pulmonic', 'heart-tricuspid', 'heart-mitral', 'abdomen'],
        accept: (choice, ctx) => {
          if (choice === 'abdomen') return bad('That is the abdomen, not a chest listening site. Move the chest piece to the chest.');
          const listening = ctx.data.sitesHeard || [];
          if (listening.includes(choice)) return bad('You have already listened at that site. Move to a different one to compare.');
          const next = { ...ctx.data, sitesHeard: [...listening, choice] };
          const enough = next.sitesHeard.length >= 2;
          return {
            ok: true,
            feedback: enough
              ? `Listened at ${next.sitesHeard.length} sites. You have enough to record a finding.`
              : 'Sound heard. Listen at one more site so you can compare.',
            advance: enough,
            data: next,
          };
        },
      },
      {
        id: 'record',
        prompt: 'Record what you heard.',
        kind: 'choose',
        options: ['record-finding', 'skip'],
        accept: (choice) =>
          choice === 'record-finding'
            ? ok('Finding recorded in the assessment.', true, { recorded: true })
            : bad('A finding you do not record cannot be acted on or handed over.'),
      },
    ],
  },

  'iv-cannulation': {
    id: 'iv-cannulation',
    label: 'Peripheral IV cannulation',
    intent: 'Insert a peripheral cannula with correct identification, asepsis and technique.',
    steps: [
      {
        id: 'identify',
        prompt: 'Identify the patient before you start.',
        kind: 'choose',
        options: ['check-id-band', 'ask-name', 'skip'],
        accept: (choice) =>
          choice === 'check-id-band'
            ? ok('Identity confirmed against the ID band and the request.')
            : choice === 'ask-name'
              ? ok('Name confirmed verbally. Also check the ID band when one is present.', true, { partial: true })
              : bad('Patient identification cannot be skipped. Check the ID band.', { skipped: true }),
      },
      {
        id: 'hand-hygiene',
        prompt: 'Clean your hands.',
        kind: 'action',
        accept: () => ok('Hands cleaned before the procedure.'),
      },
      {
        id: 'gather',
        prompt: 'Gather the supplies you need.',
        kind: 'multi',
        options: ['gloves', 'chlorhexidine', 'cannula-20', 'tourniquet', 'dressing', 'flush'],
        accept: (choice) => {
          if (choice.length < 6) {
            const missing = ['gloves', 'chlorhexidine', 'cannula-20', 'tourniquet', 'dressing', 'flush'].filter((x) => !choice.includes(x));
            return bad(`You are missing: ${missing.join(', ')}.`);
          }
          return ok('All supplies ready: gloves, skin prep, 20G cannula, tourniquet, dressing and flush.');
        },
      },
      {
        id: 'gloves',
        prompt: 'Put on the gloves.',
        kind: 'action',
        accept: (_, ctx) => (ctx.data.gather || []).includes('gloves') ? ok('Gloves on.') : bad('No gloves: this breaks standard precautions.'),
      },
      {
        id: 'tourniquet',
        prompt: 'Apply the tourniquet above the intended site.',
        kind: 'choose',
        options: ['forearm', 'upper-arm', 'wrist'],
        accept: (choice) =>
          choice === 'forearm' || choice === 'upper-arm'
            ? ok('Tourniquet applied; veins distend.')
            : bad('A wrist tourniquet does not distend the forearm veins well. Move it proximally.'),
      },
      {
        id: 'site',
        prompt: 'Palpate and choose a vein.',
        kind: 'choose',
        options: ['right-forearm-cephalic', 'right-hand-dorsum', 'right-wrist-radial', 'left-anticubital'],
        accept: (choice) => {
          if (choice === 'right-wrist-radial') return bad('That is the radial artery: do not cannulate an artery. Choose a vein.');
          if (choice === 'right-forearm-cephalic') return ok('Cephalic vein in the right forearm: large, straight and suitable for a 20G cannula.');
          if (choice === 'left-anticubital') return ok('Antecubital vein: acceptable, but restrict movement and watch for infiltration.');
          return ok('Hand vein: small and fragile. Acceptable if nothing better, but higher risk of failure.', true, { fragile: true });
        },
      },
      {
        id: 'cleanse',
        prompt: 'Clean the skin with chlorhexidine and let it dry.',
        kind: 'action',
        accept: () => ok('Skin cleaned and allowed to dry.'),
      },
      {
        id: 'insert',
        prompt: 'Insert the cannula: set the angle, then advance until flashback.',
        kind: 'insert',
        options: { angleRange: [10, 35], idealAngle: [15, 30], maxAdvance: 3 },
        accept: (input, ctx) => {
          const angle = Number(input.angle);
          const advance = Number(input.advance);
          if (!Number.isFinite(angle) || !Number.isFinite(advance)) return bad('Set an insertion angle and advance the needle.');
          if (advance < 1) return bad('Advance the needle further: no flashback yet.');
          if (advance > 2.4) return bad('Advanced too far: the vein is likely through-and-through. Withdraw and start again.', { infiltrated: true });
          if (angle < 15 || angle > 30) return bad('The angle is outside the usual 15-30 degrees for a superficial forearm vein.');
          if (ctx.data.site === 'right-hand-dorsum' && advance > 1.6) return bad('The small hand vein blew. Choose a larger vein.', { infiltrated: true });
          return ok('Flashback of dark blood: the cannula is in the vein.', true, { flashback: true });
        },
      },
      {
        id: 'secure',
        prompt: 'Release the tourniquet, connect the cap, secure and flush.',
        kind: 'action',
        accept: () => ok('Tourniquet released, cannula secured with a sterile dressing and flushed without resistance.'),
      },
      {
        id: 'document',
        prompt: 'Document the procedure.',
        kind: 'action',
        accept: () => ok('Cannulation documented: site, gauge, date, time and your name.', true, { documented: true }),
      },
    ],
  },

  suction: {
    id: 'suction',
    label: 'Airway suction',
    intent: 'Clear secretions from the airway when the patient cannot, without causing hypoxia.',
    steps: [
      {
        id: 'indication',
        prompt: 'Is there an indication to suction?',
        kind: 'choose',
        options: ['coarse-secretions', 'falling-saturation', 'routine'],
        accept: (choice) =>
          choice === 'coarse-secretions' || choice === 'falling-saturation'
            ? ok('Correct: suction for retained secretions or a falling saturation, not as a routine.')
            : bad('Suctioning routinely damages the airway and causes hypoxia. Wait for an indication.'),
      },
      {
        id: 'preoxygenate',
        prompt: 'Pre-oxygenate and explain the procedure.',
        kind: 'action',
        accept: () => ok('Pre-oxygenated. Desaturation during the pass is now less likely.', true, { preoxygenated: true }),
      },
      {
        id: 'pass',
        prompt: 'How long will the suction pass last, in seconds?',
        kind: 'range',
        unit: 'seconds',
        confirmLabel: 'Confirm duration',
        options: { min: 1, max: 30 },
        accept: (value) => {
          const secs = Number(value);
          if (secs <= 15) return ok(`A ${secs}-second pass stays within the safe limit.`, true, { seconds: secs });
          return bad(`${secs} seconds is too long: keep each pass to 15 seconds or less.`, false, { seconds: secs });
        },
      },
      {
        id: 'reassess',
        prompt: 'Reassess air entry and saturation.',
        kind: 'action',
        accept: () => ok('Reassessed: air entry and saturation checked after the pass.'),
      },
    ],
  },
  catheterisation: {
    id: 'catheterisation',
    label: 'Urinary catheterisation',
    intent: 'Insert an indwelling catheter with asepsis, the correct balloon volume and a closed drainage system.',
    steps: [
      {
        id: 'identify',
        prompt: 'Confirm the patient and the indication.',
        kind: 'choose',
        options: ['check-id-band', 'skip'],
        accept: (choice) =>
          choice === 'check-id-band'
            ? ok('Identity confirmed against the ID band and the indication recorded.')
            : bad('Identify the patient before an invasive procedure.'),
      },
      {
        id: 'gather',
        prompt: 'Gather what you need.',
        kind: 'multi',
        options: ['gloves', 'chlorhexidine', 'catheter', 'dressing'],
        accept: (choice) => {
          const need = ['gloves', 'chlorhexidine', 'catheter', 'dressing'];
          const missing = need.filter((x) => !(choice || []).includes(x));
          return missing.length ? bad(`You are missing: ${missing.join(', ')}.`) : ok('Catheter set, asepsis and securement ready.');
        },
      },
      {
        id: 'asepsis',
        prompt: 'Clean the meatus and maintain asepsis.',
        kind: 'action',
        accept: () => ok('Asepsis maintained throughout insertion.'),
      },
      {
        id: 'balloon',
        prompt: 'Inflate the balloon and connect the closed drainage system.',
        kind: 'choose',
        options: ['balloon-10', 'balloon-30', 'no-balloon'],
        accept: (choice) =>
          choice === 'balloon-10'
            ? ok('10 mL in the balloon, drainage bag connected and secured below bladder level.')
            : choice === 'balloon-30'
              ? bad('30 mL over-inflates the balloon and injures the bladder neck.')
              : bad('Without the balloon the catheter will fall out.'),
      },
    ],
  },
  'wound-dressing': {
    id: 'wound-dressing',
    label: 'Wound dressing',
    intent: 'Clean and dress a wound without introducing infection.',
    steps: [
      {
        id: 'hygiene',
        prompt: 'Clean your hands and put on gloves.',
        kind: 'action',
        accept: () => ok('Hands cleaned and gloves on.'),
      },
      {
        id: 'clean',
        prompt: 'Choose how to clean the wound.',
        kind: 'choose',
        options: ['saline', 'alcohol', 'dry'],
        accept: (choice) =>
          choice === 'saline'
            ? ok('Saline cleaning: correct for an open wound.')
            : choice === 'alcohol'
              ? bad('Alcohol in an open wound damages tissue and hurts. Use saline.')
              : bad('A dry wipe leaves contamination behind. Clean with saline.'),
      },
      {
        id: 'gather',
        prompt: 'Gather the dressing.',
        kind: 'multi',
        options: ['gloves', 'dressing'],
        accept: (choice) => {
          const missing = ['gloves', 'dressing'].filter((x) => !(choice || []).includes(x));
          return missing.length ? bad(`You are missing: ${missing.join(', ')}.`) : ok('Sterile dressing ready.');
        },
      },
      {
        id: 'document',
        prompt: 'Document the wound and the dressing used.',
        kind: 'action',
        accept: () => ok('Wound and dressing documented.'),
      },
    ],
  },
  oxygen: {
    id: 'oxygen',
    label: 'Oxygen therapy',
    intent: 'Choose a delivery device and flow that reaches the target saturation.',
    steps: [
      {
        id: 'device',
        prompt: 'Choose the delivery device.',
        kind: 'choose',
        options: ['nasal', 'mask', 'rebreather', 'venturi'],
        accept: (choice) =>
          choice
            ? ok(
                choice === 'nasal'
                  ? 'Nasal cannula: comfortable, 1-6 L/min, low to moderate FiO2.'
                  : choice === 'mask'
                    ? 'Simple face mask: 5-10 L/min, moderate FiO2.'
                    : choice === 'rebreather'
                      ? 'Non-rebreather: 10-15 L/min, high FiO2 for severe hypoxaemia.'
                      : 'Venturi mask: fixed FiO2, useful when you need control.'
              )
            : bad('Choose a device.'),
      },
      {
        id: 'flow',
        prompt: 'Set the flow rate.',
        kind: 'range',
        options: { min: 1, max: 15 },
        accept: (flow, ctx) => {
          const f = Number(flow);
          const device = ctx.data.device;
          if (!Number.isFinite(f)) return bad('Set a flow rate.');
          const limits = { nasal: [1, 6], mask: [5, 10], rebreather: [10, 15], venturi: [4, 15] };
          const [lo, hi] = limits[device] || [1, 15];
          if (f < lo || f > hi) return bad(`For this device the flow should be ${lo}-${hi} L/min.`);
          return ok(`Flow set to ${f} L/min.`, true, { flow: f });
        },
      },
      {
        id: 'apply',
        prompt: 'Apply the device to the patient and check the saturation response.',
        kind: 'action',
        accept: () => ok('Device applied. Watch the saturation over the next few minutes: it will not correct instantly.', true, { applied: true }),
      },
    ],
  },

  'ppe-doff': {
    id: 'ppe-doff',
    label: 'Leaving the room: doffing PPE',
    intent: 'Take off contaminated protective equipment without taking the organism with you.',
    steps: [
      {
        id: 'precaution',
        prompt: 'Which precautions does this patient need?',
        kind: 'choose',
        options: ['contact', 'droplet', 'airborne', 'standard'],
        accept: (choice) =>
          choice === 'contact'
            ? ok('Contact precautions: the organism spreads by touch and by spores on surfaces. Gown and gloves for every entry, dedicated equipment, and soap and water at the door.', true, { precaution: choice })
            : bad('Not this one. Watery diarrhoea in a patient on antibiotics is contact spread, and the spores survive on surfaces and on hands.', false, { precaution: choice }),
      },
      {
        id: 'gloves',
        prompt: 'Which comes off first, the gloves or the mask?',
        kind: 'choose',
        options: ['gloves-first', 'mask-first', 'gown-first'],
        accept: (choice) =>
          choice === 'gloves-first'
            ? ok('Gloves first: they are the most contaminated thing on you, and peeling them off inside out keeps what is on them away from your skin.', true, { glovesFirst: true })
            : bad('The gloves come off first. Taking the mask or the gown off while still wearing contaminated gloves puts the organism on your face or your clothes.', false, { glovesFirst: false }),
      },
      {
        id: 'hand-hygiene-1',
        prompt: 'Hand hygiene after the gloves.',
        kind: 'action',
        accept: () => ok('Hands washed with soap and water after the gloves came off.', true, { washedAfterGloves: true }),
      },
      {
        id: 'gown',
        prompt: 'How do you take the gown off?',
        kind: 'choose',
        options: ['roll-away', 'pull-over-head', 'untie-and-drop'],
        accept: (choice) =>
          choice === 'roll-away'
            ? ok('Gown unfastened at the front and rolled away from the body, inside out, touching only the inside.', true, { gownRolled: true })
            : bad('The gown comes off rolled away from the body, inside out. Pulling it over the head drags the contaminated outside across your face.', false, { gownRolled: false }),
      },
      {
        id: 'hand-hygiene-2',
        prompt: 'Hand hygiene at the door, and the waste goes where?',
        kind: 'choose',
        options: ['soap-then-bin-inside', 'gel-then-bin-inside', 'soap-then-bin-outside'],
        accept: (choice) =>
          choice === 'soap-then-bin-inside'
            ? ok('Soap and water, not alcohol gel: alcohol does not kill C. difficile spores, and washing physically removes them. Waste goes in the bin inside the room before you leave.', true, { soap: true, binInside: true })
            : choice === 'gel-then-bin-inside'
              ? bad('Alcohol gel does not kill C. difficile spores. Soap and water, and rub for the full twenty seconds.', false, { soap: false, binInside: true })
              : bad('The waste leaves the room in the bin, not in your hand: it is contaminated on the outside.', false, { soap: choice.startsWith('soap'), binInside: false }),
      },
    ],
  },

  'who-checklist': {
    id: 'who-checklist',
    label: 'Theatre: the WHO surgical safety checklist',
    intent: 'Run the checklist at the right moments, and stop the case when the count does not add up.',
    steps: [
      {
        id: 'timing',
        prompt: 'When does the time-out happen?',
        kind: 'choose',
        options: ['before-induction', 'before-incision', 'after-incision'],
        accept: (choice) =>
          choice === 'before-incision'
            ? ok('Before the incision, with the whole team present: that is the moment everyone can still stop.', true, { timedOut: true })
            : bad('The time-out is before the incision. Before induction nobody who matters is in the room yet, and after the incision the harm is already possible.', false, { timedOut: false }),
      },
      {
        id: 'identity',
        prompt: 'Confirm aloud: who the patient is, what the operation is, and which side.',
        kind: 'action',
        accept: () => ok('Name, procedure and side confirmed aloud with the team, against the notes and the consent form.', true, { identity: true }),
      },
      {
        id: 'prophylaxis',
        prompt: 'When should the prophylactic antibiotic have been given?',
        kind: 'choose',
        options: ['within-60-before', 'after-incision', 'on-the-ward'],
        accept: (choice) =>
          choice === 'within-60-before'
            ? ok('Within sixty minutes before the incision, so the tissue level is at its peak when the skin opens.', true, { prophylaxis: true })
            : bad('Prophylaxis belongs within sixty minutes before the incision. Given after it, the wound is already exposed.', false, { prophylaxis: false }),
      },
      {
        id: 'count',
        prompt: 'The swab count is one short. What happens now?',
        kind: 'choose',
        options: ['stop-and-search', 'close-then-recount', 'ask-the-surgeon-to-look'],
        accept: (choice) =>
          choice === 'stop-and-search'
            ? ok('The case stops. Nobody closes until the swab is found and the count reconciles: search the field, the drapes and the bin, and image the patient if it is still missing.', true, { countStopped: true })
            : bad('A missing swab stops the case. Closing and recounting afterwards means a swab stays inside the patient.', false, { countStopped: false }),
      },
      {
        id: 'signout',
        prompt: 'Sign-out before the patient leaves: what has to be said out loud?',
        kind: 'choose',
        options: ['counts-specimen-concerns', 'counts-only', 'nothing'],
        accept: (choice) =>
          choice === 'counts-specimen-concerns'
            ? ok('Counts reconciled, specimen labelled with the patient identifiers, and the concerns for recovery named to the receiving nurse.', true, { signout: true })
            : bad('Sign-out covers three things: the counts, the specimen label, and what recovery needs to watch for.', false, { signout: false }),
      },
    ],
  },

  'dialysis-session': {
    id: 'dialysis-session',
    label: 'Dialysis: start the session',
    intent: 'Set a rate the patient can tolerate, and know what you are watching during it.',
    steps: [
      {
        id: 'target',
        prompt: 'She has two litres to lose. How will you take them off?',
        kind: 'choose',
        options: ['2l-over-4h', '2l-over-1h', 'none'],
        accept: (choice) =>
          choice === '2l-over-4h'
            ? ok('Two litres over four hours, about 500 mL an hour. That is a rate most patients tolerate.', true, { ufRate: 500, rateRight: true })
            : choice === '2l-over-1h'
              ? bad('Two litres in an hour will drop her pressure and cramp her. Fluid comes off slowly: this is not a tap.', false, { ufRate: 2000, rateRight: false })
              : bad('The fluid has to come off. Leaving it on means she comes back next session overloaded and breathless.', false, { ufRate: 0, rateRight: false }),
      },
      {
        id: 'before',
        prompt: 'Before the needles go in: weight, lying and standing blood pressure, access check, and what she takes.',
        kind: 'action',
        accept: () => ok('Weight and blood pressure recorded, fistula checked for thrill and bruit, and her dry weight confirmed against the chart.', true, { assessed: true }),
      },
      {
        id: 'observe',
        prompt: 'What will you watch during the session?',
        kind: 'choose',
        options: ['bp-and-symptoms', 'machine-numbers', 'nothing-unless-she-calls'],
        accept: (choice) =>
          choice === 'bp-and-symptoms'
            ? ok('Her blood pressure, her colour and how she feels, every thirty minutes. The machine will tell you the machine is fine; only she can tell you she is not.', true, { observed: true })
            : bad('The machine reports its own numbers perfectly while the patient goes into shock. The observation that saves her is the one on the patient.', false, { observed: false }),
      },
      {
        id: 'start',
        prompt: 'Connect, prime, and start the pump.',
        kind: 'action',
        accept: () => ok('Circuit primed and connected, pump started at the set rate, and the session clock running.', true, { started: true }),
      },
    ],
  },

  nebuliser: {
    id: 'nebuliser',
    label: 'Nebulised bronchodilator',
    intent: 'Deliver a nebulised beta-2 agonist safely.',
    steps: [
      {
        id: 'dose',
        prompt: 'Select the dose.',
        kind: 'choose',
        options: ['salbutamol-2.5mg', 'salbutamol-5mg', 'saline-only'],
        accept: (choice) =>
          choice === 'salbutamol-5mg'
            ? ok('Salbutamol 5 mg nebulised: appropriate for acute severe asthma.')
            : choice === 'salbutamol-2.5mg'
              ? ok('Salbutamol 2.5 mg: a smaller dose; reassess sooner.', true, { partial: true })
              : bad('Saline alone will not treat bronchospasm.'),
      },
      {
        id: 'setup',
        prompt: 'Assemble the nebuliser chamber and mask, and set the gas flow.',
        kind: 'range',
        options: { min: 4, max: 10 },
        accept: (flow) => {
          const f = Number(flow);
          if (!(f >= 6 && f <= 8)) return bad('A driving flow of 6-8 L/min produces a usable mist.');
          return ok(`Nebuliser running at ${f} L/min: fine mist visible.`, true, { flow: f });
        },
      },
      {
        id: 'deliver',
        prompt: 'Apply the mask and let the patient breathe the mist.',
        kind: 'action',
        accept: () => ok('Nebuliser delivered with the patient sitting upright.', true, { delivered: true }),
      },
    ],
  },
};

export function startProcedure(id) {
  const def = PROCEDURES[id];
  if (!def) return null;
  return {
    id,
    label: def.label,
    stepIndex: 0,
    done: false,
    data: {},
    history: [],
    errors: [],
  };
}

export function currentStep(proc) {
  const def = PROCEDURES[proc.id];
  if (!def) return null;
  return def.steps[proc.stepIndex] || null;
}

/**
 * Apply one action to a running procedure.
 * Returns {ok, feedback, proc, finished}.
 */
export function applyProcedureAction(proc, choice) {
  const def = PROCEDURES[proc.id];
  const step = def.steps[proc.stepIndex];
  if (!step) return { ok: false, feedback: 'The procedure is already complete.', proc, finished: true };

  const result = step.accept(choice, proc);
  const history = [...proc.history, { step: step.id, choice, ok: result.ok, feedback: result.feedback, t: Date.now() }];
  const nextData = { ...proc.data, [step.id]: choice, ...(result.data || {}) };
  let nextIndex = proc.stepIndex;
  let done = proc.done;
  if (result.ok && result.advance) {
    nextIndex = proc.stepIndex + 1;
    if (nextIndex >= def.steps.length) {
      nextIndex = def.steps.length - 1;
      done = true;
    }
  }
  const errors = result.ok ? proc.errors : [...proc.errors, { step: step.id, feedback: result.feedback }];
  return {
    ok: result.ok,
    feedback: result.feedback,
    proc: { ...proc, stepIndex: nextIndex, data: nextData, history, errors, done },
    finished: done,
  };
}
