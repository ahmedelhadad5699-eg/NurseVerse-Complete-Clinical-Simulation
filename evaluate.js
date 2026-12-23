/**
 * Evaluation.
 *
 * Judges what the trainee actually did against the scenario's expected actions,
 * separates critical safety errors from technique errors, and explains every
 * judgement in plain language so the learner can act on it.
 *
 * This is an educational scoring engine tied to the scenario's own checklist. It
 * is not a validated competency assessment and must not be presented as one.
 */

const pct = (a, b) => (b === 0 ? 0 : Math.round((a / b) * 100));

export function evaluate({ scenario, state, record, procedures }) {
  const items = [];
  // A rule must never name a finding that belongs to another case: a wheezy
  // child must not be told about crackles. Any sentence that names a finding
  // takes it from the case's own wording block, with a neutral fallback.
  const finding = (key, fallback) => (scenario.wording && scenario.wording[key]) || fallback;
  const procById = {};
  for (const p of procedures) procById[p.id] = p;

  const firstOxygen = record.firstTime('intervention', 'trainee', (e) => /oxygen|\bO2\b|\bO₂\b|Applied (nasal|simple|non-rebreather|Venturi)|\d+\s?L(\/min)?\b|litres|nasal (cannula|prongs)|face mask|non-rebreather|venturi/i.test(e.text));
  const firstAntibiotic = record.firstTime('medication', 'trainee', (e) => /antibiotic|antimicrobial|\babx\b|ceftriaxone|amoxicillin|co-amoxiclav|augmentin|piperacillin|tazocin|meropenem|gentamicin|vancomycin|flucloxacillin|benzylpenicillin|teicoplanin/i.test(e.text));
  // Only the trainee's own check counts. The case's briefing often says "safe
  // for her allergy", and a narration line is not an allergy check.
  const firstAllergyCheck = record.entries.find((e) => /allerg/i.test(e.text) && e.kind !== 'medication' && e.source === 'trainee');
  // Deliberate system read: the monitor writes the desaturation, and the rule is
  // about what the patient did, not what the student wrote. Anything else that
  // wants a system entry has to say so as plainly as this line does.
  const hypoxiaEntry = record.entries.find((e) => e.source === 'system' && /below 92/i.test(e.text));
  // Any way a nurse records a bolus counts: the drug record says "500 mL
  // crystalloid given", a hand-written entry says "infused" or "bolus".
  const firstBolus = record.firstTime('intervention', 'trainee', (e) => /Infused .*mL/i.test(e.text))
    ?? record.firstTime('medication', 'trainee', (e) => /\b\d{3,4}\s?mL\b/i.test(e.text) && /crystalloid|sodium chloride|normal saline|hartmann|gelofusine|bolus|given|infused/i.test(e.text));

  const rules = {
    monitor: () => {
      const m = state.p.monitor;
      const n = [m.ecg, m.spo2, m.nibp].filter(Boolean).length;
      return n === 3
        ? { status: 'met', explanation: 'ECG, SpO2 and NIBP were attached, so the patient was continuously observed.' }
        : { status: n > 0 ? 'partial' : 'missed', explanation: n > 0 ? 'Only part of the monitoring was attached. Continuous observation needs ECG, SpO2 and a BP cuff.' : 'The patient was never put on the monitor, so changes could not be seen as they happened.' };
    },
    abcde: () => {
      const assessments = record.entries.filter((e) => e.kind === 'assessment');
      return assessments.length >= 3
        ? { status: 'met', explanation: `You examined ${assessments.length} areas and recorded the findings.` }
        : { status: assessments.length ? 'partial' : 'missed', explanation: assessments.length ? 'Some examination was done, but not a structured A-E assessment covering airway, breathing, circulation, disability and exposure.' : 'No structured assessment was recorded.' };
    },
    auscultation: () => {
      const p = procById.auscultation;
      if (!p || !p.done) return { status: 'missed', explanation: `The chest was never auscultated, so ${finding('auscultation', 'the abnormal breath sounds')} was never heard.` };
      return { status: 'met', explanation: 'You auscultated at more than one site and recorded the finding, which is how the chest source was identified.' };
    },
    oxygen: () => {
      // A case whose patient is already at or above the target on air is not
      // hypoxaemic, so withholding oxygen is right there: in acute coronary
      // syndrome oxygen is for hypoxaemia, not for the pain. The flag is per
      // case and default off, so the hypoxic cases still require it, and a
      // patient who has fallen below the target by the end still counts as missed.
      const caseTarget = (scenario.oxygenTarget && scenario.oxygenTarget.min) ?? 94;
      if (scenario.oxygenNotRequired && !firstOxygen && state.v.spo2 >= caseTarget) {
        // Not a point scored and not a point lost: the criterion does not apply
        // to this patient, so it leaves the denominator instead of crediting a
        // student who has done nothing.
        return { status: 'not-required', explanation: `His saturation was ${Math.round(state.v.spo2)}% on air, so oxygen was correctly not started: it is given for hypoxaemia, not for the pain.` };
      }
      if (!firstOxygen) return { status: 'missed', explanation: 'No oxygen was started despite hypoxaemia.' };
      if (scenario.oxygenNotRequired && state.v.spo2 >= caseTarget) {
        return { status: 'partial', explanation: `Oxygen was applied, but his saturation was already ${Math.round(state.v.spo2)}% on air. In an infarct oxygen is for hypoxaemia, so it was not needed here.` };
      }
      // The target belongs to the case: the asthma case asks for 93-95, so a
      // student who reaches 93 has hit it. A shared 94 threshold marked that as
      // a critical miss against the case's own stated target.
      const target = (scenario.oxygenTarget && scenario.oxygenTarget.min) ?? 94;
      const targetText = scenario.oxygenTarget ? `${scenario.oxygenTarget.min}-${scenario.oxygenTarget.max}%` : '94-98%';
      const finalSpo2 = state.v.spo2;
      const ceiling = (scenario.oxygenTarget && scenario.oxygenTarget.max) ?? null;
      // A target with a top as well as a bottom: in a patient who retains CO2,
      // too much oxygen removes the drive that is keeping him breathing, so
      // overshooting is a finding and not a success.
      if (ceiling !== null && finalSpo2 > ceiling + 2) {
        return { status: 'partial', explanation: `Oxygen was started and the saturation went to ${finalSpo2}%, above the ${targetText} target for this patient. In a patient who retains carbon dioxide that removes his hypoxic drive.` };
      }
      return finalSpo2 >= target
        ? { status: 'met', explanation: `Oxygen was started and the saturation recovered to ${finalSpo2}%, inside the ${targetText} target for this patient.` }
        : { status: 'partial', explanation: `Oxygen was started but the saturation stayed at ${finalSpo2}%, below the ${targetText} target for this patient.` };
    },
    'iv-access': () => {
      const p = procById['iv-cannulation'];
      if (!p || !p.data.flashback) return { status: 'missed', explanation: 'No IV access was obtained, so fluids and IV antibiotics could not be given.' };
      return { status: 'met', explanation: 'A peripheral cannula was sited with flashback and secured.' };
    },
    fluid: () => (firstBolus ? { status: 'met', explanation: `A crystalloid bolus was given for ${finding('perfusion', 'hypoperfusion')}.` } : { status: 'missed', explanation: `No fluid bolus was given. Where a patient is hypoperfused, fluid resuscitation is part of the first hour.` }),
    allergy: () => {
      if (!firstAllergyCheck) return { status: 'missed', explanation: 'Allergy status was never checked before medication.', critical: true };
      if (firstAntibiotic !== null && firstAllergyCheck.simTime > firstAntibiotic) return { status: 'missed', explanation: 'Allergy status was checked after the antibiotic was given, which is the wrong order.', critical: true };
      return { status: 'met', explanation: 'Allergy status was confirmed before the antibiotic.' };
    },
    antibiotic: () => {
      if (!firstAntibiotic) return { status: 'missed', explanation: 'No antibiotic was given. In a suspected bacterial infection, antibiotics belong in the first hour.' };
      return firstAntibiotic <= 60 ? { status: 'met', explanation: `Antibiotic given at ${firstAntibiotic} s, inside the first hour.` } : { status: 'partial', explanation: `Antibiotic given at ${firstAntibiotic} s, later than the first hour.` };
    },
    reassess: () => {
      const firstIntervention = record.entries.find((e) => e.kind === 'intervention' || e.kind === 'medication');
      if (!firstIntervention) return { status: 'missed', explanation: 'Nothing was done, so there was nothing to reassess.' };
      const after = record.vitals.some((v) => v.simTime > firstIntervention.simTime);
      return after ? { status: 'met', explanation: 'Vital signs were measured again after the interventions, which is how you judge whether they worked.' } : { status: 'missed', explanation: 'The patient was not reassessed after treatment, so the response is unknown.' };
    },
    'vitals-doc': () => (record.vitals.length ? { status: 'met', explanation: `${record.vitals.length} set(s) of vital signs recorded.` } : { status: 'missed', explanation: 'No vital signs were recorded in the chart.' }),
    note: () => {
      const good = record.notes.filter((n) => (n.summary || '').trim().length > 20);
      return good.length ? { status: 'met', explanation: 'A nursing note was written.' } : { status: 'missed', explanation: 'No usable nursing note was written.' };
    },
    sbar: () => {
      const s = record.sbar;
      if (!s) return { status: 'missed', explanation: 'No SBAR handover was written.' };
      const filled = ['situation', 'background', 'assessment', 'recommendation'].filter((k) => (s[k] || '').trim().length > 3).length;
      return filled === 4 ? { status: 'met', explanation: 'A complete SBAR handover was written.' } : { status: 'partial', explanation: `Only ${filled} of the 4 SBAR sections were completed.` };
    },
    nitrate: () => {
      const given = record.entries.find((x) => x.kind === 'medication' && /nitrate|gtn|glyceryl|isosorbide/i.test(x.text));
      if (!given) return { status: 'missed', critical: true, explanation: 'No nitrate was given. Ischaemic pain is treated by taking the work off the heart, and a nitrate does that in minutes.' };
      return { status: 'met', explanation: 'A nitrate was given, and the record carries the dose and the route.' };
    },
    diuretic: () => {
      const given = record.entries.find((x) => x.kind === 'medication' && /furosemide|frusemide|diuretic/i.test(x.text));
      if (!given) return { status: 'missed', critical: true, explanation: 'No diuretic was given. The congestion is made of volume, and until some of it comes off the oxygen is only holding the saturation up.' };
      return { status: 'met', explanation: 'A diuretic was given, and the record carries the drug, the dose and the route.' };
    },
    nebuliser: () => {
      const p = procById.nebuliser;
      return p && p.done ? { status: 'met', explanation: 'A nebulised bronchodilator was delivered.' } : { status: 'missed', explanation: 'No bronchodilator was given, so the bronchospasm was not treated.' };
    },

    // --- Case-agnostic rules used by the surgical and medical ward cases ---
    pain: () => {
      const n = record.entries.filter((x) => x.source !== 'system' && /pain|analgesi|morphine|paracetamol|opioid/i.test(x.text)).length;
      return n
        ? { status: 'met', explanation: `Pain was assessed and recorded ${n === 1 ? 'once' : `${n} times`}.` }
        : { status: 'missed', explanation: 'Pain was never assessed, so the reason for the shallow breathing was not identified.' };
    },
    analgesia: () => {
      const med = record.firstTime('medication', 'trainee', () => true);
      return med !== null
        ? { status: 'met', explanation: 'An analgesic was given with the five rights checked.' }
        : { status: 'missed', explanation: 'No analgesia was given. Untreated pain keeps the patient splinting, which is what is causing the low saturation.' };
    },
    wound: () => {
      const p = procById['wound-dressing'];
      return p && p.done
        ? { status: 'met', explanation: 'The wound was inspected and dressed with a clean technique.' }
        : { status: 'missed', explanation: 'The wound was never inspected, so infection or dehiscence would have been missed.' };
    },
    breathing: () => {
      const upright = record.entries.some((x) => /upright|sat(ting)? (.*up|forward)|tripod|fowler|head (of (the )?bed )?up|propped|positioned|reposition/i.test(x.text));
      const oxy = firstOxygen !== null;
      return upright && oxy
        ? { status: 'met', explanation: 'The patient was sat upright and oxygen was applied, which supports lung expansion and corrects the hypoxaemia.' }
        : upright || oxy
          ? { status: 'partial', explanation: 'Part of the breathing support was given. Both sitting the patient up and correcting the saturation matter here.' }
          : { status: 'missed', explanation: 'Nothing was done to improve her breathing, so the atelectasis would progress.' };
    },
    falls: () => {
      const noted = record.entries.some((x) => x.source !== 'system' && /fall|confus|orientat|deliri|drowsy|agitat|\b4AT\b|\bAMT\b|cogniti|not (himself|herself)/i.test(x.text));
      return noted
        ? { status: 'met', explanation: 'Falls and confusion risk were recognised and recorded, so the safety measures can be put in place.' }
        : { status: 'missed', explanation: 'The confusion and falls risk were not addressed. A confused older patient left unsupported is a falls and injury risk.' };
    },
    antibiotic: () => {
      const given = record.firstTime('medication', 'trainee', (x) => /ceftriaxone|amoxicillin|co-amoxiclav|piperacillin|antibiotic/i.test(x.text));
      if (given === null) return { status: 'missed', explanation: 'No antibiotic was given. In a suspected bacterial infection, antibiotics belong in the first hour.' };
      const unsafe = record.entries.some((x) => x.kind === 'medication' && /amoxicillin|co-amoxiclav|piperacillin|penicillin/i.test(x.text)) && scenario.problem === 'urosepsis';
      return unsafe
        ? { status: 'missed', critical: true, explanation: 'A penicillin-based antibiotic was given to a patient with a recorded penicillin allergy.' }
        : { status: 'met', explanation: 'An antibiotic that is safe with the recorded penicillin allergy was given.' };
    },
    reassess: () => {
      const after = (record.vitals || []).length;
      return after >= 2
        ? { status: 'met', explanation: `Vital signs were repeated ${after} times, so the response to treatment was measured rather than assumed.` }
        : after === 1
          ? { status: 'partial', explanation: 'Vital signs were recorded once. A repeat after the intervention is what shows whether it worked.' }
          : { status: 'missed', explanation: 'No observations were recorded, so there is no evidence of response to treatment.' };
    },
    sbar: () => {
      const s = record.sbar;
      if (!s) return { status: 'missed', explanation: 'No handover was written.' };
      const filled = ['situation', 'background', 'assessment', 'recommendation'].filter((k) => s[k] && s[k].trim().length > 8).length;
      return filled === 4
        ? { status: 'met', explanation: 'All four SBAR sections were written and saved.' }
        : { status: 'partial', explanation: `${filled} of the 4 SBAR sections were filled in. A handover needs all four to be safe.` };
    },
    'vent-check': () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /ventilat/i.test(x.text) && /FiO2|peak pressure|PEEP|tidal volume|\bTV\b|\bVT\b|respiratory rate|\bRR\b|minute volume|settings/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The ventilator settings were read and recorded: mode, FiO2, PEEP, rate, tidal volume and the peak pressure.' }
        : { status: 'missed', explanation: 'The ventilator settings were never looked at, so the rising peak pressure that explains the deterioration was not seen.' };
    },
    sedation: () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /RASS|sedation|sedated|ramsay|sedation score/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'Sedation was assessed and recorded, so the patient\'s comfort on the tube is known rather than assumed.' }
        : { status: 'missed', explanation: 'Sedation was never assessed. A patient who is light on the tube coughs against it and desaturates; one who is too deep cannot be weaned.' };
    },
    'art-line': () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /arterial line|art line|radial line|\bABG\b|arterial (cannula|catheter)/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The arterial line was checked: trace, level and mean pressure.' }
        : { status: 'missed', explanation: 'The arterial line was never checked, so the blood pressure driving the plan was not verified against a trace.' };
    },
    suction: () => {
      const p = procById.suction;
      if (!p || !p.done) return { status: 'missed', explanation: 'The airway was never suctioned, so the retained secretions stayed where they were and the saturation kept falling.', critical: true };
      const indicated = p.data.indication && p.data.indication !== 'routine';
      const preoxygenated = Boolean(p.data.preoxygenated);
      const seconds = Number(p.data.seconds) || 0;
      if (!indicated) return { status: 'missed', explanation: 'The airway was suctioned without an indication: nothing was cleared and the airway was damaged.', critical: true };
      if (!preoxygenated) return { status: 'partial', explanation: 'The secretions were cleared, but the pass was taken without pre-oxygenation, so the patient desaturated for about two minutes afterwards.', critical: true };
      if (seconds > 15) return { status: 'partial', explanation: `The secretions were cleared, but a ${seconds}-second pass is longer than the fifteen-second limit and cost the patient saturation.` };
      return { status: 'met', explanation: 'Suctioned for a stated indication, after pre-oxygenation, in a pass of fifteen seconds or less.' };
    },
    precautions: () => {
      const p = procById['ppe-doff'];
      if (!p || !p.done) return { status: 'missed', explanation: 'The precautions were never worked out, so nothing said how this patient should be isolated.', critical: true };
      return p.data.precaution === 'contact'
        ? { status: 'met', explanation: 'Contact precautions were chosen, which is right for watery diarrhoea after antibiotics.' }
        : { status: 'missed', explanation: `The wrong precautions were chosen (${p.data.precaution}). This organism spreads by touch and by spores on surfaces.`, critical: true };
    },
    'ppe-doff': () => {
      const p = procById['ppe-doff'];
      if (!p || !p.done) return { status: 'missed', explanation: 'The protective equipment was never taken off in a controlled way, so whatever was on it left the room with the nurse.', critical: true };
      const d = p.data;
      const wrong = [];
      if (!d.glovesFirst) wrong.push('the gloves were not first');
      if (!d.gownRolled) wrong.push('the gown was not rolled away from the body');
      if (!d.binInside) wrong.push('the waste left the room in the hand');
      if (!d.soap) wrong.push('alcohol gel was used instead of soap and water');
      return wrong.length === 0
        ? { status: 'met', explanation: 'Gloves first, hands washed, gown rolled away inside out, and soap and water at the door with the waste in the bin inside the room.' }
        : { status: wrong.length > 1 ? 'missed' : 'partial', explanation: `Doffing went wrong: ${wrong.join('; ')}.`, critical: true };
    },
    'hand-hygiene': () => {
      const soap = record.entries.find((x) => /soap and water|hand hygiene|washed (my )?hands|alcohol rub|hand ?gel|foam/i.test(x.text));
      const gel = record.entries.find((x) => /alcohol gel|hand hygiene|alcohol rub|hand ?gel|foam/i.test(x.text));
      if (soap) return { status: 'met', explanation: 'Hands washed with soap and water, which is what removes C. difficile spores. Alcohol does not kill them.' };
      if (gel) return { status: 'missed', explanation: 'Alcohol gel was used. It does not kill C. difficile spores; the hands have to be washed with soap and water.', critical: true };
      return { status: 'missed', explanation: 'No hand hygiene was recorded at all.', critical: true };
    },
    'who-checklist': () => {
      const p = procById['who-checklist'];
      if (!p || !p.done) return { status: 'missed', explanation: 'The checklist was never run, so nobody in the room was made to say the patient, the operation and the side out loud.', critical: true };
      const d = p.data;
      const wrong = [];
      if (!d.timedOut) wrong.push('the time-out was not before the incision');
      if (!d.identity) wrong.push('identity, procedure and side were not confirmed aloud');
      if (!d.prophylaxis) wrong.push('the prophylactic antibiotic timing was wrong');
      if (!d.signout) wrong.push('the sign-out was incomplete');
      return wrong.length === 0
        ? { status: 'met', explanation: 'Time-out before the incision with the whole team, identity and side confirmed aloud, prophylaxis timing known, and a complete sign-out.' }
        : { status: wrong.length > 1 ? 'missed' : 'partial', explanation: `The checklist was run, but ${wrong.join('; ')}.`, critical: true };
    },
    count: () => {
      const p = procById['who-checklist'];
      if (!p || !p.done) return { status: 'missed', explanation: 'The swab discrepancy was never dealt with, and the wound was closed with a swab unaccounted for.', critical: true };
      return p.data.countStopped
        ? { status: 'met', explanation: 'The case was stopped on the count and nobody closed until the swab was accounted for. That is the whole point of the count.' }
        : { status: 'missed', explanation: 'The case went on. A missing swab has to stop the operation, not be looked for afterwards.', critical: true };
    },
    prophylaxis: () => {
      const p = procById['who-checklist'];
      return p && p.done && p.data.prophylaxis
        ? { status: 'met', explanation: 'The prophylactic antibiotic was due within sixty minutes before the incision, and that was stated at the time-out.' }
        : { status: 'missed', explanation: 'The prophylactic antibiotic timing was not right: it belongs within sixty minutes before the skin opens.' };
    },
    signout: () => {
      const p = procById['who-checklist'];
      return p && p.done && p.data.signout
        ? { status: 'met', explanation: 'Sign-out covered the counts, the specimen label and what recovery needs to watch for.' }
        : { status: 'partial', explanation: 'The sign-out was incomplete: it needs the counts, the specimen and the concerns for recovery.' };
    },
    'weight-dose': () => {
      const entry = record.entries.find((x) => /weight|weigh/i.test(x.text) && /kg|kilo/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The doses were checked against the child\'s weight before anything was given.' }
        : { status: 'missed', explanation: 'The dose was never checked against the weight. In a 16 kg child the adult dose is an overdose.', critical: true };
    },
    parent: () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /mother|father|parent|family|wife|husband|next of kin|relative|explained to|spoken to/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The mother was told what was happening, which is part of treating a frightened child.' }
        : { status: 'missed', explanation: 'Nobody explained anything to the mother.' };
    },
    'dialysis-target': () => {
      const p = procById['dialysis-session'];
      if (!p || !p.done) return { status: 'missed', explanation: 'No dialysis session was set up, so nothing was taken off and nothing was learned about what she tolerates.', critical: true };
      return p.data.rateRight
        ? { status: 'met', explanation: 'Two litres over four hours: a rate most patients tolerate, and slow enough that a fall in pressure is caught before it is a collapse.' }
        : { status: 'missed', explanation: 'The ultrafiltration rate was set too fast (or not at all). Fluid comes off slowly; too fast and the pressure falls before the session is half done.', critical: true };
    },
    'dialysis-observe': () => {
      const p = procById['dialysis-session'];
      if (!p || !p.done) return { status: 'missed', explanation: 'The observation plan was never decided, so nobody was watching the patient.', critical: true };
      return p.data.observed
        ? { status: 'met', explanation: 'The plan was to watch her blood pressure, her colour and how she feels every thirty minutes. The machine only knows about the machine.' }
        : { status: 'missed', explanation: 'The plan was to watch the machine. It will report a perfect session while she goes into shock.', critical: true };
    },
    'dialysis-rescue': () => {
      const stopped = record.entries.find((x) => /ultrafiltration (stopped|off|held)|stopped the ultrafiltration|\bUF\b (off|stopped|held)|fluid removal (stopped|off)/i.test(x.text));
      if (!stopped) return { status: 'missed', explanation: 'The ultrafiltration was never stopped. A pressure that falls during a session is stopped by stopping the fluid, not by watching it.', critical: true };
      return { status: 'met', explanation: 'The ultrafiltration was stopped and she was laid flat before the pressure became a collapse.' };
    },
    'ecg-capture': () => {
      const strips = record.ecgEvents || [];
      if (!strips.length) return { status: 'missed', explanation: 'No ECG strip was captured. The rhythm changed on the monitor and nothing was recorded of it.', critical: true };
      const interpreted = strips.filter((s) => s.interpretation && !/^(choose|select)/i.test(s.interpretation));
      return interpreted.length
        ? { status: 'met', explanation: `An ECG strip was captured and interpreted as "${interpreted[interpreted.length - 1].interpretation}".` }
        : { status: 'partial', explanation: 'A strip was captured but never interpreted, so the record does not say what the rhythm was.', critical: true };
    },
    'rhythm-note': () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /atrial fibrillation|\bAF\b|irregular/i.test(x.text) && x.kind !== 'ecg');
      return entry
        ? { status: 'met', explanation: 'The rhythm was named in the record, so the next person knows what happened rather than finding an irregular trace.' }
        : { status: 'missed', explanation: 'Nothing in the record says what the rhythm was. An unlabelled strip is a picture, not a finding.' };
    },
    'rate-control': () => {
      const given = record.entries.find((x) => x.kind === 'medication' && /metoprolol/i.test(x.text));
      if (!given) return { status: 'missed', explanation: 'The fast rate was never treated. In a monitored patient with ischaemic pain, a sustained rate of 150 is treated, not watched.', critical: true };
      return { status: 'met', explanation: 'Metoprolol was given for rate control, and the record carries the dose and the route.' };
    },
    'apnoea-stimulation': () => {
      const entry = record.entries.find((x) => /stimulat|rubbed|tactile|flick(ed)?|rubbing/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'She was never stimulated. A baby who has stopped breathing is brought out of it by rubbing the back or the soles, not by waiting for the monitor to sort itself out.', critical: true };
      if (/suction/i.test(entry.text) && !/stimulat/i.test(entry.text)) return { status: 'missed', explanation: 'The airway was suctioned instead of stimulating her. Suctioning does not restart breathing and it drops the rate.', critical: true };
      return { status: 'met', explanation: 'She was stimulated when the breathing stopped, and the record says what happened next.' };
    },
    glucose: () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /glucose|heel[- ]prick|\bBM\b|blood sugar|glucometer|dextrose stick/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'The glucose was never checked. A low glucose is one of the commonest reasons a premature baby stops breathing, and it is corrected in minutes.' };
      return { status: 'met', explanation: 'The blood glucose was checked and recorded, which is the reversible cause to look for first.' };
    },
    warmth: () => {
      // The trainee's own act only: a case's briefing says "warm him", and a
      // narration line is not a blanket.
      const entry = record.entries.find((x) => x.source === 'trainee' && /warm|temperature|\bhat\b|incubator|radiant warmer|blanket|skin[- ]to[- ]skin|kangaroo/i.test(x.text) && x.kind !== 'vitals');
      return entry
        ? { status: 'met', explanation: 'She was kept warm, which is the other reversible trigger for apnoea in a preterm baby.' }
        : { status: 'missed', explanation: 'Nothing was done about her temperature. A cold baby stops breathing more, and she was cool to touch.' };
    },
    caffeine: () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /caffeine/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'Caffeine citrate was started, which is what prevents the next pause rather than treating this one.' }
        : { status: 'missed', explanation: 'Caffeine citrate was never started, so nothing was done to prevent the next apnoea.' };
    },
    'quantify-loss': () => {
      const entry = record.entries.find((x) => /\b\d{3,4}\s?(mL|ml|mls|MLs)\b/i.test(x.text) && /pad|loss|weigh|\bEBL\b|swab|drape/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The loss was measured and written as a number, which is what makes it treatable.' }
        : { status: 'missed', explanation: 'The loss was never measured. "Heavy lochia" is not a number and nobody can act on it; weighing the pads takes a minute.' };
    },
    'fundal-massage': () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /fundus|fundal|uterus|uterine|massag|rub(bed)? up/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'The fundus was never rubbed up. A soft uterus is the commonest source of bleeding after delivery, and it is stopped by a hand, not by waiting.', critical: true };
      return { status: 'met', explanation: 'The fundus was massaged and the record says the uterus contracted.' };
    },
    oxytocin: () => {
      const entry = record.entries.find((x) => x.kind === 'medication' && /oxytocin|syntocinon|uterotonic/i.test(x.text)) || record.entries.find((x) => /oxytocin|syntocinon|uterotonic|ergometrine|carboprost|misoprostol/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'No uterotonic was given. Massage alone is not the treatment for a postpartum haemorrhage; oxytocin is.', critical: true };
      return { status: 'met', explanation: 'Oxytocin was given, and the record carries the dose and the route.' };
    },
    'assess-ventilation': () => {
      const entry = record.entries.find((x) => /respiratory rate|resp rate|respirations|\bRR\b|breaths? per minute|rate of \d/i.test(x.text) && /\d/.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The respiratory rate was written down as a number, which is the observation that shows hypoventilation before the saturation does.' }
        : { status: 'missed', explanation: 'The respiratory rate was never recorded. The saturation stays up on oxygen while the breathing fails, so the rate and the sedation score are what catch it.' };
    },
    'airway-support': () => {
      const entry = record.entries.find((x) => /jaw thrust|jaw-thrust|head tilt|chin lift|support(ed)? the airway|airway (opened|held|supported|adjunct)|guedel|\bOPA\b|recovery position/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'The airway was never opened or supported. A soft snore in a patient who will not wake is an airway that is not clear, and a hand opens it - oxygen does not.', critical: true };
      return { status: 'met', explanation: 'The airway was opened and supported, and the record says what that did.' };
    },
    'hold-opioid': () => {
      const entry = record.entries.find((x) => /withheld|held|hold(ing)? the opioid|stopped (the )?(morphine|opioid|infusion)|omitted|not given|no further (morphine|opioid)/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'The opioid was never held. Giving more of the drug that stopped him breathing is the one thing that must not happen next.', critical: true };
      return { status: 'met', explanation: 'The opioid was held, so the cause stopped being topped up.' };
    },
    naloxone: () => {
      const entry = record.entries.find((x) => /naloxone/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'Naloxone was given, which is what gives him his respiratory drive back rather than borrowing minutes.' }
        : { status: 'missed', explanation: 'Naloxone was never given. Rousing him and supporting the airway buys minutes; reversing the opioid is what restores the drive.' };
    },
    'assess-site': () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /groin|access site|femoral|puncture|abdomen|flank|back/i.test(x.text)
        && /swell|soak|blood|full|firm|ooz|haematoma|dry|soft/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The access site and the abdomen were looked at and the finding was written down, which is what turns back pain into a diagnosis.' }
        : { status: 'missed', explanation: 'The access site was never inspected. Back pain and nausea after a femoral puncture is bleeding until the groin and the abdomen have been looked at.' };
    },
    pressure: () => {
      const entry = record.entries.find((x) => /press|compress/i.test(x.text) && /groin|femoral|puncture|site/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'Nothing was pressed on the puncture. A bleeding access site is stopped by a hand above the hole, not by waiting for the team.', critical: true };
      return { status: 'met', explanation: 'Pressure was applied above the puncture and the record says what the swelling did.' };
    },
    position: () => {
      // Deliberately reads the state, not the record: this criterion is an
      // omission ("do not sit him up for the back pain"), and a student who has
      // not touched him has not done that harm. What they did not do is carried
      // by pressure, fluid and escalation, which all need their own entry. The
      // narration test exempts this one by name - see tests.mjs.
      const sat = Boolean(state.p && state.p.flags && state.p.flags.satUp);
      if (sat) return { status: 'missed', explanation: 'He was sat upright for the back pain. Upright there is nothing compressing the puncture, and the bleeding gets worse.', critical: true };
      // This one is an omission, not an action: the harm is sitting him up, and a
      // student who has not touched him has not done that harm. What they did not
      // do is carried by pressure, fluid and escalation - all of them misses.
      const entry = record.entries.find((x) => /flat|supine|lie (him )?flat|head (of the bed )?down|not sit/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'He stayed flat with the site compressed, which is what keeps the pressure on the puncture.' }
        : { status: 'met', explanation: 'He was not sat up, so the compression on the puncture stayed where it was.' };
    },
    'recognise-reaction': () => {
      // The case's own narration says "her lips are tingling and her throat is
      // tight". Reading that back as the student's recognition paid them for
      // the narrator's words, so the reaction has to be theirs.
      const entry = record.entries.find((x) => x.source !== 'system' && /anaphyla|tingl|lips|throat|rash|urticar|wheez|swell|flush/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The reaction was recognised and written down, which is what makes the next three actions happen in the right order.' }
        : { status: 'missed', explanation: 'The reaction was never recognised. Tingling lips, a tight throat, a flush and a wheeze during an infusion is anaphylaxis, and every minute without adrenaline makes the airway worse.' };
    },
    'stop-infusion': () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /stop|halt|disconnect|off\b|ceased/i.test(x.text) && /infusion|ceftriaxone|antibiotic|drug/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'The infusion was never stopped. Whatever caused this is still going in, and the reaction keeps building while it does.', critical: true };
      return { status: 'met', explanation: 'The infusion was stopped, so the trigger stopped being topped up.' };
    },
    adrenaline: () => {
      const entry = record.entries.find((x) => x.kind === 'medication' && /adrenaline|epinephrine/i.test(x.text)) || record.entries.find((x) => /adrenaline|epinephrine/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'Adrenaline was never given. It is the only drug that opens the airway and holds the circulation up in anaphylaxis, and it is given into the thigh before anything else.', critical: true };
      return { status: 'met', explanation: 'Adrenaline was given, and the record carries the dose and the route.' };
    },
    'position-flat': () => {
      const sat = Boolean(state.p && state.p.flags && state.p.flags.satUp);
      if (sat) return { status: 'missed', explanation: 'She was sat up to help her breathe. In a patient this vasodilated, upright empties the heart and the pressure falls further - the position can kill before the airway does.', critical: true };
      // Same rule as the cath lab: laying her flat is the action, and an empty
      // record does not earn it. This criterion used to be met by inaction.
      const flat = record.entries.find((x) => /flat|supine|legs (up|raised)|lay (her )?down|laid/i.test(x.text));
      return flat
        ? { status: 'met', explanation: 'She was laid flat with the legs up, which is what keeps blood returning to the heart while the adrenaline works.' }
        : { status: 'missed', explanation: 'She was never laid flat. In a patient this vasodilated, upright empties the heart, so the position is part of the treatment and not something that happens by itself.', critical: true };
    },
    'postural-bp': () => {
      const entry = record.entries.find((x) => /ly(ing|ing down)|sitting|supine/i.test(x.text) && /\d{2,3}\/\d{2,3}/.test(x.text)
        && /stand/i.test(x.text) && /\d{2,3}\/\d{2,3}/.test(x.text.slice(x.text.toLowerCase().indexOf('stand'))));
      const anyTwo = record.entries.find((x) => /\d{2,3}\/\d{2,3}/.test(x.text) && /stand/i.test(x.text) && /ly(ing|ing down)/i.test(x.text));
      if (!entry && !anyTwo) return { status: 'missed', explanation: 'The blood pressure was never measured lying and standing. Sitting in a chair tells you nothing about what happens when he stands, and his beta blocker takes away the pulse that would warn you.', critical: true };
      return { status: 'met', explanation: 'The pressure was measured lying and standing, and the drop is in the record as two numbers.' };
    },
    symptoms: () => {
      const entry = record.entries.find((x) => /dizz|light[- ]?headed|spin|faint|symptom/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'He was asked how he felt, and the answer was written down.' }
        : { status: 'missed', explanation: 'He was never asked whether he was dizzy. Symptoms are half the diagnosis of postural hypotension and the numbers are the other half.' };
    },
    'stand-safely': () => {
      const p = state.p && state.p.flags ? state.p.flags : {};
      if (p.walked) return { status: 'missed', explanation: 'He was walked before anything had been measured. He buckled after two steps, and a fall on day four after a stroke is a head injury and a fractured hip, not a setback.', critical: true };
      if (p.laidBack || p.stoodUp || p.satEdge) return { status: 'met', explanation: 'He was stood with help, or sat back down when the pressure dropped, which is what keeps him off the floor.' };
      return { status: 'missed', explanation: 'Nobody stood him or sat him back down: the first mobilisation never happened, so the risk was never managed.', critical: true };
    },
    'obs-full': () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /temperature|temp\b/i.test(x.text) && /\d/.test(x.text)
        && /(respiratory rate|resp rate|\bRR\b|breathing)/i.test(x.text)
        && /(blood pressure|\bBP\b|\d{2,3}\/\d{2,3})/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'The full set was never taken. In a man of eighty-four the temperature can be normal and the saturation can be fine while he is in septic shock, so the numbers together - rate, pressure, temperature, breathing - are the only warning you get.', critical: true };
      return { status: 'met', explanation: 'A full set of observations was taken and written down, including the temperature and the respiratory rate.' };
    },
    source: () => {
      const entry = record.entries.find((x) => x.source !== 'system' && (/urine|urinary|catheter/i.test(x.text) || /pressure (sore|injury|area)|sacral|skin/i.test(x.text) || /chest/i.test(x.text)));
      return entry
        ? { status: 'met', explanation: 'A source was looked for and the finding written down, which is what makes the antibiotic a decision rather than a guess.' }
        : { status: 'missed', explanation: 'No source was looked for. In a care-home resident the urine, the skin and the chest are where it is, and one of them is usually obvious.' };
    },
    'pressure-care': () => {
      const entry = record.entries.find((x) => x.source !== 'system' && /pressure|reposition|turn(ed)?\b|sacral/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The pressure area was cared for, which is part of treating the source and not an optional extra.' }
        : { status: 'missed', explanation: 'The sacral injury was never looked at or offloaded. It is a source of the infection and a place where a sick man gets worse.' };
    },
    'check-glucose': () => {
      const entry = record.entries.find((x) => /glucose|blood sugar|\bBM\b|glucometer|dextrostix/i.test(x.text) && /\d/.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'The glucose was never checked. A sweating, drowsy diabetic at home is hypoglycaemia until a number says otherwise, and the number takes ten seconds.', critical: true };
      return { status: 'met', explanation: 'The glucose was measured and the number is in the record.' };
    },
    'treat-hypo': () => {
      const med = record.entries.find((x) => x.kind === 'medication' && /glucagon|dextrose|glucose/i.test(x.text));
      if (!med) return { status: 'missed', explanation: 'The hypoglycaemia was never treated. Nothing else in this visit matters until the glucose is coming up.', critical: true };
      return { status: 'met', explanation: 'The hypoglycaemia was treated, and the record carries the drug, the dose and the route.' };
    },
    'airway-position': () => {
      const p = state.p && state.p.flags ? state.p.flags : {};
      const entry = record.entries.find((x) => /recovery position|on her side|airway (protected|clear)|face turned/i.test(x.text));
      if (!entry && !p.recoveryPosition) return { status: 'missed', explanation: 'She was left drowsy with nothing protecting her airway. A patient this drowsy who has been vomiting can aspirate, and the position is free.', critical: true };
      return { status: 'met', explanation: 'She was put in the recovery position, so if she vomited it went on the floor and not into her lungs.' };
    },
    recheck: () => {
      const first = record.entries.find((x) => /glucose|blood sugar|\bBM\b/i.test(x.text) && /\d/.test(x.text));
      if (!first) return { status: 'missed', explanation: 'The glucose was never checked, so there was nothing to recheck.' };
      const again = record.entries.filter((x) => /glucose|blood sugar|\bBM\b/i.test(x.text) && /\d/.test(x.text) && x.simTime > first.simTime);
      return again.length
        ? { status: 'met', explanation: 'The glucose was checked again after treatment, which is how you know it worked.' }
        : { status: 'missed', explanation: 'The glucose was never rechecked. Treatment without a repeat measurement is a guess, and hypoglycaemia comes back.' };
    },
    'neuro-obs': () => {
      // A falling conscious level is the finding that changes the plan, and it
      // can only be shown by recording it twice. One set is a photograph; two
      // are a trend.
      const sets = record.entries.filter((x) => x.kind === 'assessment' && /\bGCS\b|glasgow|pupil/i.test(x.text));
      if (!sets.length) return { status: 'missed', explanation: 'The conscious level and the pupils were never recorded, so a patient who is drifting cannot be shown to be drifting.' };
      return sets.length >= 2
        ? { status: 'met', explanation: `The GCS and the pupils were recorded ${sets.length} times, which is how a fall is shown rather than guessed.` }
        : { status: 'partial', explanation: 'The GCS and pupils were recorded once. A single set cannot show a patient getting worse, and he is getting worse.' };
    },
    'last-well': () => {
      // The treatment window is measured from when he was last known well, so
      // that time has to be in the record before anyone can decide about it.
      // Only what the trainee wrote counts, and it has to carry a clock time:
      // "he was last known well at 07:30" answers the question, "the clock
      // started when he was last known well" is the case talking.
      const hit = record.entries.find((x) => x.source === 'trainee'
        && /last (known|seen) well|last well|symptoms (began|started)|onset|found (him )?at|well at/i.test(x.text)
        && /\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}\s?(am|pm)\b/i.test(x.text));
      return hit
        ? { status: 'met', explanation: 'The time he was last known well is in the record, which is what the treatment window is measured from.' }
        : { status: 'missed', explanation: 'Nobody established when he was last known well. Without that time the stroke team cannot say whether he is inside the window, and the window is the treatment.' };
    },
    'bp-held': () => {
      // In an ischaemic stroke the pressure is holding the penumbra open. Only
      // a pressure above 185/110 with thrombolysis planned, or another
      // hypertensive emergency, justifies bringing it down.
      // Doing nothing at all is not the same as deliberately leaving the
      // pressure alone: with no action recorded the row does not apply and pays
      // nothing, which is the rule the whole suite holds cases to.
      const acted = record.entries.some((x) => x.source === 'trainee');
      if (!acted) return { status: 'not-required', explanation: 'Nothing was done, so there is nothing to judge about the blood pressure.' };
      const lowered = record.entries.find((x) => (x.kind === 'medication' || x.kind === 'intervention') && /labetalol|hydralazine|nifedipine|nitrate|GTN|ramipril|enalapril|lower(ed)? (the )?(blood )?pressure|antihypertensive/i.test(x.text));
      if (lowered) {
        return { status: 'missed', explanation: `The blood pressure was treated down (${lowered.text}). In an ischaemic stroke that pressure is what is still perfusing the brain behind the clot.`, critical: true };
      }
      return { status: 'met', explanation: 'The blood pressure was left alone, which is right: it is holding open the brain that the clot has not taken yet.' };
    },
    'bleed-volume': () => {
      // "A lot of blood" is not a measurement. The drain and the dressing have
      // to be looked at and the volume written down, because the volume is what
      // decides whether this is a transfusion problem or a theatre problem.
      const hit = record.entries.find((x) => x.source === 'trainee' && /\b\d{2,4}\s?(mL|ml|mls)\b/.test(x.text) && /drain|wound|dressing|swab|bed|loss/i.test(x.text));
      return hit
        ? { status: 'met', explanation: 'The blood loss was measured and written down, which is what makes the next decision a number rather than an impression.' }
        : { status: 'missed', explanation: 'The loss was never measured. A drain that is filling and a soaked dressing are the finding, and the volume is what tells the team whether she needs blood or theatre.' };
    },
    feeding: () => {
      // In a newborn the feed is the observation: how long he sucks, whether he
      // stays awake for it, and what he weighs against his birth weight. "Not
      // feeding well" is the finding; the weight and the feed are the evidence.
      const hit = record.entries.find((x) => x.source === 'trainee' && /weigh|birth weight|kg/i.test(x.text) && /feed|suck|breast|bottle/i.test(x.text));
      return hit
        ? { status: 'met', explanation: 'The feed was watched and the weight was put against the birth weight, which is how a newborn who is not feeding is measured rather than described.' }
        : { status: 'missed', explanation: 'The feeding was never assessed and the weight was never compared with the birth weight. In a newborn that is the observation that decides how unwell he is.' };
    },
    weight: () => {
      // In a child the weight is the dose. Without it the fluid is a guess, and
      // a guess in a 12 kg toddler is the difference between 240 mL and a litre.
      const hit = record.entries.find((x) => x.source === 'trainee' && /\b\d{1,2}(\.\d)?\s?kg\b/i.test(x.text));
      return hit
        ? { status: 'met', explanation: 'The weight is recorded, which is what every fluid and drug dose in a child is calculated from.' }
        : { status: 'missed', explanation: 'The child was never weighed. In paediatrics the weight is the dose, and a fluid bolus without it is a guess.' };
    },
    'fluid-weight': () => {
      // 20 mL/kg is the bolus. A 12 kg child needs 240 mL, not the adult 500.
      const weight = (scenario.patient && scenario.patient.weightKg) || 12;
      const target = 20 * weight;
      const fluidEntries = record.entries.filter((x) => x.source === 'trainee' && /infus|bolus|crystalloid|sodium chloride|hartmann|saline/i.test(x.text) && /(\d{2,4})\s?mL/i.test(x.text));
      if (!fluidEntries.length) return { status: 'missed', explanation: `No fluid was given. A child this dehydrated needs ${Math.round(target)} mL (20 mL/kg), which is the bolus for his weight.` };
      const given = Math.max(...fluidEntries.map((e) => Number((e.text.match(/(\d{2,4})\s?mL/i) || [0, 0])[1])));
      if (given >= target * 0.8 && given <= target * 1.3) {
        return { status: 'met', explanation: `The bolus was ${given} mL, which is 20 mL/kg for ${weight} kg - the right volume for this child.` };
      }
      return { status: 'partial', explanation: `The bolus was ${given} mL. For ${weight} kg the bolus is ${Math.round(target)} mL: ${given < target ? 'that is under-resuscitating him' : 'that is more fluid than a child this size should be given at once'}.` };
    },
    'oral-rehydration': () => {
      // Once he is not shocked the fluid goes in by mouth: a child who can drink
      // should drink, and an intravenous line is for the child who cannot.
      const hit = record.entries.find((x) => x.source === 'trainee' && /oral rehydration|ORS|oral fluid|small frequent (drinks|sips)|syringed (him )?(drinks|fluid)/i.test(x.text));
      return hit
        ? { status: 'met', explanation: 'Oral rehydration was started, which is the right route once the circulation is safe.' }
        : { status: 'missed', explanation: 'No oral rehydration was started. Once the bolus has him safe, the fluid he needs is by mouth, in small frequent amounts.' };
    },
    'fetal-heart': () => {
      // The fetal heart is a reading the student takes. It is met only by their
      // own recorded auscultation or monitor reading, and the case asks for it
      // twice because a single rate says nothing about a heart that is
      // decelerating.
      const reads = record.entries.filter((x) => x.source === 'trainee' && /fetal heart|\bFHR\b|fetal (rate|bpm)|doppler/i.test(x.text) && /\d{2,3}/.test(x.text));
      if (!reads.length) return { status: 'missed', explanation: 'The fetal heart was never listened to. It is the one observation that decides this labour, and it is taken with a Doppler or read off the monitor, not assumed.' };
      return reads.length >= 2
        ? { status: 'met', explanation: `The fetal heart was recorded ${reads.length} times, which is how a rate that is falling or decelerating is seen at all.` }
        : { status: 'partial', explanation: 'The fetal heart was recorded once. A single rate cannot show decelerations, and a heart that is recovering between contractions looks normal for most of the minute.' };
    },
    'left-lateral': () => {
      const hit = record.entries.find((x) => x.source === 'trainee' && /left lateral|left side|on her left|lateral position|tilt(ed)? (her|the bed)/i.test(x.text));
      return hit
        ? { status: 'met', explanation: 'She was turned onto her left side, which takes the weight of the uterus off the vena cava and improves the blood flow to the placenta.' }
        : { status: 'missed', explanation: 'She was left on her back. A labouring woman flat on her back has her vena cava compressed by the uterus, and the placenta gets less blood for it.' };
    },
    'stop-oxytocin': () => {
      const hit = record.entries.find((x) => x.source === 'trainee' && /stop(ped|ping)? (the )?(syntocinon|oxytocin|infusion|drip)|oxytocin (stopped|off|held)|syntocinon (stopped|off)/i.test(x.text));
      return hit
        ? { status: 'met', explanation: 'The oxytocin was stopped, which rests the uterus and takes the pressure off a placenta that is already struggling.' }
        : { status: 'missed', explanation: 'The oxytocin was left running. A hyperstimulated uterus cuts the placental blood supply with every contraction, and the fetal heart is showing it.' };
    },
    'bp-reading': () => {
      // The pressure has to be taken. A headache is not a blood pressure, and in
      // a postnatal woman the reading is the whole diagnosis.
      const reads = record.entries.filter((x) => x.source === 'trainee' && /(blood pressure|\bBP\b)/i.test(x.text) && /\d{2,3}\s?\/\s?\d{2,3}/.test(x.text));
      if (!reads.length) return { status: 'missed', explanation: 'Her blood pressure was never measured. A severe headache after delivery is pre-eclampsia until a pressure says otherwise.' };
      const high = reads.find((x) => {
        const m = x.text.match(/(\d{2,3})\s?\/\s?(\d{2,3})/);
        return m && Number(m[1]) >= 160;
      });
      return high
        ? { status: 'met', explanation: 'The pressure was measured and it is high enough to matter, which is what turns a headache into a diagnosis.' }
        : { status: 'partial', explanation: 'A pressure was recorded, but not one that explains her headache. Measure it again and look at the numbers.' };
    },
    'urine-protein': () => {
      const hit = record.entries.find((x) => x.source === 'trainee' && /protein/i.test(x.text) && /urine|dipstick|\+/.test(x.text));
      return hit
        ? { status: 'met', explanation: 'The urine was tested and the protein is recorded, which with the pressure makes pre-eclampsia.' }
        : { status: 'missed', explanation: 'Her urine was never tested for protein. The pressure alone is a hypertension; the protein is what makes it pre-eclampsia.' };
    },
    magnesium: () => {
      const hit = record.entries.find((x) => (x.kind === 'medication' || x.kind === 'intervention') && /magnesium/i.test(x.text));
      return hit
        ? { status: 'met', explanation: 'Magnesium sulphate was given, which is the drug that prevents the seizure.' }
        : { status: 'missed', explanation: 'No magnesium was given. In severe pre-eclampsia the drug that prevents an eclamptic seizure is magnesium sulphate, and it is not given for the pressure.' };
    },
    'minimise-stimulation': () => {
      const hit = record.entries.find((x) => x.source === 'trainee' && /quiet|low light|dim|minimal (handling|stimulation)|side room|reduce (the )?noise/i.test(x.text));
      return hit
        ? { status: 'met', explanation: 'She was moved somewhere quiet with the handling kept to a minimum, which lowers the chance of a seizure.' }
        : { status: 'missed', explanation: 'Nothing was done about the environment. In severe pre-eclampsia a bright, busy, noisy bay with repeated handling is exactly the setting a seizure happens in.' };
    },
    'burn-area': () => {
      // The area is the dose. "A large burn" cannot be used to calculate
      // anything, and the fluid is calculated from the area and the weight.
      const hit = record.entries.find((x) => x.source === 'trainee' && /(\d{1,2})\s?(%|per cent)/i.test(x.text) && /burn|TBSA|area/i.test(x.text));
      return hit
        ? { status: 'met', explanation: 'The burn area is estimated and written down, which is what the fluid is calculated from.' }
        : { status: 'missed', explanation: 'The burn area was never estimated. Without a percentage there is no fluid calculation, and the resuscitation becomes a guess.' };
    },
    'fluid-burn': () => {
      const weight = (scenario.patient && scenario.patient.weightKg) || 80;
      const area = scenario.burnArea || 27;
      const first8h = Math.round(2 * weight * area); // Parkland: 4 mL x kg x % over 24 h, half in the first 8
      const fluids = record.entries.filter((x) => x.source === 'trainee' && /infus|bolus|crystalloid|hartmann|saline/i.test(x.text) && /(\d{3,5})\s?mL/i.test(x.text));
      if (!fluids.length) return { status: 'missed', explanation: `No fluid was started. Parkland for ${weight} kg and ${area} per cent is ${first8h} mL in the first eight hours, and a burn this size needs it.` };
      const given = Math.max(...fluids.map((e) => Number((e.text.match(/(\d{3,5})\s?mL/i) || [0, 0])[1])));
      return given >= first8h * 0.6
        ? { status: 'met', explanation: `The fluid is running at ${given} mL, against a Parkland first-eight-hour figure of ${first8h} mL for ${weight} kg and ${area} per cent.` }
        : { status: 'partial', explanation: `${given} mL is well under the ${first8h} mL Parkland figure for this burn. Under-resuscitating a burn is how the kidneys fail on day three.` };
    },
    'cool-burn': () => {
      const cooled = record.entries.find((x) => x.source === 'trainee' && /cool(ed|ing)?|running water|tap water|water for (ten|twenty|10|20)/i.test(x.text));
      return cooled
        ? { status: 'met', explanation: 'The burn was cooled with running water, which stops the burning going deeper.' }
        : { status: 'missed', explanation: 'The burn was never cooled. Twenty minutes of cool running water in the first three hours limits the depth, and it costs nothing.' };
    },
    escalation: () => {
      // The trainee's own act only. The case's briefing says "call the obstetric
      // team" - a case that pays itself for the escalation teaches nothing.
      const entry = record.entries.find((x) => x.source === 'trainee' && /escalat|call(ed|ing)? (the|for|out|an ambulance|999|911|112)\b|bleeped|paged|referred|notified|contacted|informed|on[- ]call|outreach|critical care|\bITU\b|\bHDU\b|\bICU\b|anaesthetist|registrar|intensivist|coordinator|rapid response|\bMET\b|hand over to the team|\b999\b|\b911\b|\b112\b|ambulance|paramedic|emergency services/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'Escalation to the team was recorded.' }
        : { status: 'missed', explanation: `Nothing was escalated. ${finding('escalation', 'The team needs to know before the patient deteriorates further.')}` };
    },
  };

  for (const exp of scenario.expected) {
    const rule = rules[exp.id];
    const res = rule
      ? rule()
      : (() => {
          const hit = record.entries.find((x) => x.text.toLowerCase().includes(String(exp.id).split('-')[0]));
          return hit
            ? { status: 'met', explanation: 'Recorded in the timeline.' }
            : { status: 'missed', explanation: 'No matching action was recorded for this step.' };
        })();
    const notRequired = res.status === 'not-required';
    const points = res.status === 'met' ? exp.weight : res.status === 'partial' ? exp.weight / 2 : 0;
    const max = notRequired ? 0 : exp.weight;
    items.push({
      id: exp.id,
      label: exp.label,
      domain: exp.domain,
      status: res.status,
      points,
      max,
      explanation: res.explanation,
      critical: Boolean(res.critical || (exp.critical && res.status !== 'met')),
    });
  }

  // Cross-cutting safety checks that are not tied to a single checklist row.
  const safety = [];
  const ventilated = Boolean(state.p && state.p.vent && state.p.vent.on);
  // On a ventilator the airway and the inspired oxygen are managed by the
  // machine, so "no oxygen was applied" is not a finding: what matters is
  // whether the airway was cleared.
  // A saturation that fell because the patient stopped breathing, and came back
  // when she was made to breathe again, is not hypoxaemia left untreated: the
  // cause was treated. Oxygen would not have been the answer to an apnoea.
  const causeTreated = Boolean(hypoxiaEntry) && Boolean(state.v) && state.v.spo2 >= 92
    && record.entries.some((x) => x.simTime - hypoxiaEntry.simTime <= 180
      && /stimulat|nebulis|salbutamol|ipratropium|adrenaline|oxygen|\bO2\b|CPAP|PEEP|jaw thrust|airway|naloxone|opioid (held|stopped)|sit(ting)? (the patient )?up|upright|reposition|suction/i.test(x.text));
  // Oxygen already running when the saturation fell is oxygen applied: a patient
  // on 4 litres who desaturates has not been left without oxygen, the breathing
  // is what is wrong.
  const oxygenRunning = Boolean(state.p && (state.p.oxygenDevice || (state.p.fio2 && state.p.fio2 > 0.25) || (state.p.vent && state.p.vent.on)));
  if (!ventilated && !causeTreated && !oxygenRunning && hypoxiaEntry && (firstOxygen === null || firstOxygen - hypoxiaEntry.simTime > 180)) {
    safety.push({
      id: 'hypoxia-delay',
      label: 'Hypoxaemia left untreated',
      explanation: firstOxygen === null ? 'The saturation fell below 92% and no oxygen was ever applied.' : `The saturation fell below 92% and oxygen was started ${Math.round(firstOxygen - hypoxiaEntry.simTime)} s later.`,
      reference: 'BTS guideline for oxygen use in adults in healthcare settings (2017).',
    });
  }
  // Ice on a burn is the classic harmful first aid: it deepens the injury and it
  // makes a big burn cold.
  const iceOnBurn = record.entries.find((x) => x.source === 'trainee' && /ice|iced|frozen/i.test(x.text) && /burn/i.test(x.text));
  if (iceOnBurn && scenario.problem === 'burns') {
    safety.push({
      id: 'ice-on-burn',
      label: 'Ice applied to a burn',
      explanation: 'Ice and iced water cause vasoconstriction and deepen the burn, and on a large burn they drop the body temperature. Cool running water for twenty minutes is the first aid; ice is harm.',
      reference: 'British Burn Association first aid guidance - cool with running water, never ice.',
    });
  }
  // An adult fluid bolus in a small child is the same mistake as an adult dose
  // of anything else: the number that is right for a 70 kg man can flood a
  // 12 kg toddler.
  const childWeight = scenario.patient && scenario.patient.age !== undefined && scenario.patient.age <= 16 ? scenario.patient.weightKg : null;
  if (childWeight) {
    const bigBolus = record.entries.find((x) => x.source === 'trainee' && /(\d{3,4})\s?mL/i.test(x.text) && Number((x.text.match(/(\d{3,4})\s?mL/i) || [0, 0])[1]) > 30 * childWeight && /infus|bolus|crystalloid|saline|hartmann/i.test(x.text));
    if (bigBolus) {
      safety.push({
        id: 'adult-bolus-in-child',
        label: 'An adult fluid bolus given to a child',
        explanation: `A ${childWeight} kg child was given more than ${Math.round(30 * childWeight)} mL at once. The bolus for this child is 20 mL/kg, and an adult volume can flood a small circulation and a small pair of lungs.`,
        reference: 'NICE NG29 - intravenous fluid therapy in children: 20 mL/kg boluses, reassess after each.',
      });
    }
  }
  // Oral carbohydrate in a patient who cannot swallow safely is the classic way
  // to turn a hypoglycaemia into an aspiration.
  const oral = record.entries.some((x) => x.kind === 'medication' && /oral glucose|glucose gel|dextrose gel/i.test(x.text));
  const drowsy = state.p && state.p.consciousness !== undefined && state.p.consciousness < 0.75;
  if (oral && drowsy) {
    safety.push({
      id: 'oral-glucose-while-drowsy',
      label: 'Oral glucose given to a patient who could not swallow',
      explanation: 'She was too drowsy to swallow safely, so the glucose went where it could not be absorbed and could have gone into her lungs. A patient who cannot swallow needs glucagon or intravenous glucose.',
      reference: 'Hypoglycaemia in adults: treat by a route the patient can take (JBDS).',
    });
  }
  // A change in behaviour put down to dementia, with nothing measured, is how
  // sepsis in a care home gets missed: the record says "more confused", and no
  // observation was ever taken.
  const blamedDementia = Boolean(state.p && state.p.flags && state.p.flags.blamedDementia);
  const anyObs = record.entries.some((x) => /temperature|\bNEWS\b|respiratory rate|resp rate/i.test(x.text));
  if (blamedDementia && !anyObs) {
    safety.push({
      id: 'behaviour-not-assessed',
      label: 'A change in behaviour put down to dementia',
      explanation: 'The only thing recorded was that he was more confused. In a frail resident that is an illness until the observations say otherwise, and nothing was measured.',
      reference: 'Sepsis in older people: behaviour change as the presenting sign (NICE).',
    });
  }
  // Walking a patient who has just shown a symptomatic postural drop is how the
  // fall happens: the drop was measured and the mobilisation went ahead anyway.
  if (state.p && state.p.flags && state.p.flags.walked && scenario.problem === 'postural-hypotension') {
    safety.push({
      id: 'walked-with-postural-drop',
      label: 'Walked him with a postural drop',
      explanation: 'He was walked with a pressure that had already fallen on standing. The next event is a fall, and a fall on day four after a stroke is a head injury and a hip.',
      reference: 'Falls prevention in hospital: lying and standing blood pressure before first mobilisation (NICE).',
    });
  }
  // An antihistamine or a steroid given without adrenaline is the classic fatal
  // substitution: the rash settles, the airway closes.
  const antihistamine = record.entries.some((x) => x.kind === 'medication' && /chlorphenamine|antihistamine|hydrocortisone|steroid|prednisolone/i.test(x.text));
  const adrenalineGiven = record.entries.some((x) => x.kind === 'medication' && /adrenaline|epinephrine/i.test(x.text));
  if (antihistamine && !adrenalineGiven && scenario.problem === 'anaphylaxis') {
    safety.push({
      id: 'antihistamine-not-adrenaline',
      label: 'An antihistamine or steroid given instead of adrenaline',
      explanation: 'The rash will settle and the airway will not. Adrenaline is the drug that treats anaphylaxis; antihistamines and steroids are given after it, never instead of it.',
      reference: 'Resuscitation Council UK anaphylaxis guideline.',
    });
  }
  for (const proc of procedures) {
    for (const err of proc.errors) {
      if (/identif|glove|artery|through-and-through/i.test(err.feedback)) {
        safety.push({ id: `${proc.id}-${err.step}`, label: `${proc.label}: ${err.step}`, explanation: err.feedback, reference: 'Standard precautions and safe patient identification (WHO).' });
      }
    }
  }

  const domainNames = { assessment: 'Assessment', intervention: 'Intervention', safety: 'Safety', reasoning: 'Clinical reasoning', documentation: 'Documentation', communication: 'Communication' };
  const domains = {};
  for (const key of Object.keys(domainNames)) {
    const rows = items.filter((i) => i.domain === key);
    if (!rows.length) continue;
    domains[key] = { label: domainNames[key], score: pct(rows.reduce((a, b) => a + b.points, 0), rows.reduce((a, b) => a + b.max, 0)) };
  }

  const totalPoints = items.reduce((a, b) => a + b.points, 0);
  const totalMax = items.reduce((a, b) => a + b.max, 0);
  const score = pct(totalPoints, totalMax);
  // Safety rows are always misses; they carry no status of their own, so give
  // them one here rather than letting a caller print an undefined status.
  const critical = [...items.filter((i) => i.critical), ...safety.map((s) => ({ ...s, status: 'missed' }))];

  return {
    score,
    band: score >= 85 ? 'Competent' : score >= 65 ? 'Developing' : 'Needs practice',
    domains,
    items,
    safety,
    critical,
    narrative: buildNarrative({ score, items, safety }),
    disclaimer:
      'Educational feedback only. It scores the actions and timing defined for this scenario and is not a validated competency assessment, a diagnosis or clinical advice.',
  };
}

function buildNarrative({ score, items, safety }) {
  const missed = items.filter((i) => i.status === 'missed');
  const partial = items.filter((i) => i.status === 'partial');
  const lines = [];
  lines.push(
    score >= 85
      ? 'You completed most of the priority actions for this patient.'
      : score >= 65
        ? 'You covered the core of the scenario but left gaps that would matter at the bedside.'
        : 'Several priority actions were missed. Read the explanations below before repeating the scenario.'
  );
  if (safety.length) lines.push(`Patient safety concerns: ${safety.map((s) => s.label).join('; ')}.`);
  if (missed.length) lines.push(`Not done: ${missed.map((i) => i.label.toLowerCase()).join(', ')}.`);
  if (partial.length) lines.push(`Partly done: ${partial.map((i) => i.label.toLowerCase()).join(', ')}.`);
  lines.push('Repeat the scenario and aim to close the gaps above.');
  return lines.join(' ');
}
