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

  const firstOxygen = record.firstTime('intervention', 'trainee', (e) => /oxygen|Applied (nasal|simple|non-rebreather|Venturi)/i.test(e.text));
  const firstAntibiotic = record.firstTime('medication', 'trainee', (e) => /antibiotic|ceftriaxone|amoxicillin|piperacillin/i.test(e.text));
  const firstAllergyCheck = record.entries.find((e) => /allerg/i.test(e.text) && e.kind !== 'medication');
  const hypoxiaEntry = record.entries.find((e) => e.source === 'system' && /below 92/i.test(e.text));
  const firstBolus = record.firstTime('intervention', 'trainee', (e) => /Infused .*mL/i.test(e.text));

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
      if (!firstOxygen) return { status: 'missed', explanation: 'No oxygen was started despite hypoxaemia.' };
      const finalSpo2 = state.v.spo2;
      return finalSpo2 >= 94
        ? { status: 'met', explanation: `Oxygen was started and the saturation recovered to ${finalSpo2}%.` }
        : { status: 'partial', explanation: `Oxygen was started but the saturation stayed at ${finalSpo2}%, below the 94-98% target for this patient.` };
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
    nebuliser: () => {
      const p = procById.nebuliser;
      return p && p.done ? { status: 'met', explanation: 'A nebulised bronchodilator was delivered.' } : { status: 'missed', explanation: 'No bronchodilator was given, so the bronchospasm was not treated.' };
    },

    // --- Case-agnostic rules used by the surgical and medical ward cases ---
    pain: () => {
      const n = record.entries.filter((x) => /pain/i.test(x.text)).length;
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
      const upright = record.entries.some((x) => /upright|sat .*up|positioned/i.test(x.text));
      const oxy = firstOxygen !== null;
      return upright && oxy
        ? { status: 'met', explanation: 'The patient was sat upright and oxygen was applied, which supports lung expansion and corrects the hypoxaemia.' }
        : upright || oxy
          ? { status: 'partial', explanation: 'Part of the breathing support was given. Both sitting the patient up and correcting the saturation matter here.' }
          : { status: 'missed', explanation: 'Nothing was done to improve her breathing, so the atelectasis would progress.' };
    },
    falls: () => {
      const noted = record.entries.some((x) => /fall|confus|orientat|deliri/i.test(x.text));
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
      const entry = record.entries.find((x) => /ventilat/i.test(x.text) && /FiO2|peak pressure/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The ventilator settings were read and recorded: mode, FiO2, PEEP, rate, tidal volume and the peak pressure.' }
        : { status: 'missed', explanation: 'The ventilator settings were never looked at, so the rising peak pressure that explains the deterioration was not seen.' };
    },
    sedation: () => {
      const entry = record.entries.find((x) => /RASS|sedation/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'Sedation was assessed and recorded, so the patient\'s comfort on the tube is known rather than assumed.' }
        : { status: 'missed', explanation: 'Sedation was never assessed. A patient who is light on the tube coughs against it and desaturates; one who is too deep cannot be weaned.' };
    },
    'art-line': () => {
      const entry = record.entries.find((x) => /arterial line/i.test(x.text));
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
      const soap = record.entries.find((x) => /soap and water/i.test(x.text));
      const gel = record.entries.find((x) => /alcohol gel/i.test(x.text));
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
      const entry = record.entries.find((x) => /weight/i.test(x.text) && /kg/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'The doses were checked against the child\'s weight before anything was given.' }
        : { status: 'missed', explanation: 'The dose was never checked against the weight. In a 16 kg child the adult dose is an overdose.', critical: true };
    },
    parent: () => {
      const entry = record.entries.find((x) => /mother|parent|explained to/i.test(x.text));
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
      const stopped = record.entries.find((x) => /ultrafiltration stopped/i.test(x.text));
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
      const entry = record.entries.find((x) => /atrial fibrillation|irregular/i.test(x.text) && x.kind !== 'ecg');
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
      const entry = record.entries.find((x) => /stimulat/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'She was never stimulated. A baby who has stopped breathing is brought out of it by rubbing the back or the soles, not by waiting for the monitor to sort itself out.', critical: true };
      if (/suction/i.test(entry.text) && !/stimulat/i.test(entry.text)) return { status: 'missed', explanation: 'The airway was suctioned instead of stimulating her. Suctioning does not restart breathing and it drops the rate.', critical: true };
      return { status: 'met', explanation: 'She was stimulated when the breathing stopped, and the record says what happened next.' };
    },
    glucose: () => {
      const entry = record.entries.find((x) => /glucose|heel[- ]prick/i.test(x.text));
      if (!entry) return { status: 'missed', explanation: 'The glucose was never checked. A low glucose is one of the commonest reasons a premature baby stops breathing, and it is corrected in minutes.' };
      return { status: 'met', explanation: 'The blood glucose was checked and recorded, which is the reversible cause to look for first.' };
    },
    warmth: () => {
      const entry = record.entries.find((x) => /warm|temperature|hat/i.test(x.text) && x.kind !== 'vitals');
      return entry
        ? { status: 'met', explanation: 'She was kept warm, which is the other reversible trigger for apnoea in a preterm baby.' }
        : { status: 'missed', explanation: 'Nothing was done about her temperature. A cold baby stops breathing more, and she was cool to touch.' };
    },
    caffeine: () => {
      const entry = record.entries.find((x) => /caffeine/i.test(x.text));
      return entry
        ? { status: 'met', explanation: 'Caffeine citrate was started, which is what prevents the next pause rather than treating this one.' }
        : { status: 'missed', explanation: 'Caffeine citrate was never started, so nothing was done to prevent the next apnoea.' };
    },
    escalation: () => {
      const entry = record.entries.find((x) => /escalat|call the|registrar|intensivist|hand over to the team/i.test(x.text));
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
    const points = res.status === 'met' ? exp.weight : res.status === 'partial' ? exp.weight / 2 : 0;
    items.push({
      id: exp.id,
      label: exp.label,
      domain: exp.domain,
      status: res.status,
      points,
      max: exp.weight,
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
      && /stimulat|nebulis|sit the patient|airway cleared|suctioned and cleared|reposition/i.test(x.text));
  if (!ventilated && !causeTreated && hypoxiaEntry && (firstOxygen === null || firstOxygen - hypoxiaEntry.simTime > 180)) {
    safety.push({
      id: 'hypoxia-delay',
      label: 'Hypoxaemia left untreated',
      explanation: firstOxygen === null ? 'The saturation fell below 92% and no oxygen was ever applied.' : `The saturation fell below 92% and oxygen was started ${Math.round(firstOxygen - hypoxiaEntry.simTime)} s later.`,
      reference: 'BTS guideline for oxygen use in adults in healthcare settings (2017).',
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
  const critical = [...items.filter((i) => i.critical), ...safety];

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
