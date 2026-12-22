/**
 * Automated tests for the clinical core.
 *
 * Run with: node tests.mjs
 * They cover the relationships the simulation claims to model, the procedure
 * validators, the documentation separation and the evaluation rules. They do not
 * and cannot validate the clinical content itself.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { createState, advance, step, applyIntervention, spo2FromPao2, pao2From, pHFrom } from './engine.js';
import { EcgGenerator } from './ecg.js';
import { examine } from './findings.js';
import { SCENARIOS, scenarioById, DEPARTMENTS } from './patient.js';
import { startProcedure, applyProcedureAction, PROCEDURES } from './procedures.js';
import { ClinicalRecord } from './docs.js';
import { evaluate } from './evaluate.js';
import { PROCEDURE_RECORDS } from './procedure-records.js';

const healthy = { age: 30, weightKg: 70, hr: 72, rr: 14, temp: 36.9, vol: 1, svr: 1, compliance: 1, shunt: 0.03, infection: 0 };

test('baseline vitals sit in physiological ranges for a healthy adult', () => {
  const s = createState(healthy, 1);
  advance(s, 30);
  assert.ok(s.v.hr >= 55 && s.v.hr <= 95, `hr ${s.v.hr}`);
  assert.ok(s.v.sbp >= 100 && s.v.sbp <= 140, `sbp ${s.v.sbp}`);
  assert.ok(s.v.spo2 >= 96, `spo2 ${s.v.spo2}`);
  assert.ok(s.v.rr >= 10 && s.v.rr <= 20, `rr ${s.v.rr}`);
  assert.ok(s.v.temp >= 36.4 && s.v.temp <= 37.4, `temp ${s.v.temp}`);
});

test('the same seed replays the same patient exactly', () => {
  const a = createState(healthy, 42);
  const b = createState(healthy, 42);
  for (let i = 0; i < 200; i += 1) {
    step(a, 0.25);
    step(b, 0.25);
  }
  assert.equal(a.v.hr, b.v.hr);
  assert.equal(a.v.spo2, b.v.spo2);
  assert.equal(a.v.sbp, b.v.sbp);
  assert.equal(a.p.t, b.p.t);
});

test('oxygen-haemoglobin curve behaves like the dissociation curve', () => {
  assert.ok(spo2FromPao2(100) > 97);
  assert.ok(spo2FromPao2(60) < 92);
  assert.ok(spo2FromPao2(40) < 80);
  // Acidosis shifts the curve right, so saturation is lower at the same PaO2.
  assert.ok(spo2FromPao2(60, 7.2) < spo2FromPao2(60, 7.4));
});

test('the shunt equation matches a hand calculation', () => {
  // Hand calculation at FiO2 0.40, PaCO2 40, Hb 15 g/dL, SvO2 0.70, PvO2 40:
  //   PAO2   = 0.40 x (760 - 47) - 40 / 0.8            = 235.2 mmHg
  //   CcO2   = 1.34 x 15 x 1.0 + 0.003 x 235.2         = 20.81 mL/dL
  //   CvO2   = 1.34 x 15 x 0.70 + 0.003 x 40           = 14.19 mL/dL
  //   Qs 0.30: CaO2 = 0.70 x 20.81 + 0.30 x 14.19      = 18.82 -> PaO2 ~ 67 mmHg
  //   Qs 0.50: CaO2 = 0.50 x 20.81 + 0.50 x 14.19      = 17.50 -> PaO2 ~ 52 mmHg
  const arterial = (shunt) => pao2From({ fio2: 0.4, paco2: 40, shunt, hb: 15, svo2: 0.7, pvo2: 40 });
  assert.ok(Math.abs(arterial(0.3) - 67) < 3, `shunt 0.30 gave ${arterial(0.3).toFixed(1)}, hand calculation says 67`);
  assert.ok(Math.abs(arterial(0.5) - 52) < 3, `shunt 0.50 gave ${arterial(0.5).toFixed(1)}, hand calculation says 52`);
  // And the saturation has to follow it: this is the property the ICU case needs.
  const sat = (shunt) => spo2FromPao2(arterial(shunt));
  assert.ok(sat(0.1) > 97, `shunt 0.10 should be well saturated, got ${sat(0.1).toFixed(1)}`);
  assert.ok(sat(0.3) < 95, `shunt 0.30 should be hypoxaemic, got ${sat(0.3).toFixed(1)}`);
  assert.ok(sat(0.5) < 90, `shunt 0.50 should be clearly hypoxaemic, got ${sat(0.5).toFixed(1)}`);
  assert.ok(sat(0.6) < sat(0.5), 'more shunt is worse, always');
  // Pushing the inspired oxygen up cannot fix a large shunt: that is the point.
  const highFio2 = spo2FromPao2(pao2From({ fio2: 1.0, paco2: 40, shunt: 0.5, hb: 15 }));
  assert.ok(highFio2 < 96, `100 percent oxygen with a 50 percent shunt still leaves hypoxaemia, got ${highFio2.toFixed(1)}`);
});

test('pH falls with rising CO2 and with falling bicarbonate', () => {
  assert.ok(pHFrom({ hco3: 24, paco2: 40 }) > 7.35);
  assert.ok(pHFrom({ hco3: 24, paco2: 70 }) < 7.3);
  assert.ok(pHFrom({ hco3: 12, paco2: 40 }) < 7.25);
});

test('untreated sepsis causes hypoxaemia, hypotension, rising lactate and oliguria', () => {
  const s = createState(scenarioById('er-sepsis-pneumonia').patient.profile, 7, 'er-sepsis-pneumonia');
  const mapStart = s.v.map;
  const lactateStart = s.v.lactate;
  advance(s, 900);
  assert.ok(s.v.spo2 < 95, `spo2 ${s.v.spo2}`);
  assert.ok(s.v.map < mapStart, `map ${mapStart} -> ${s.v.map}`);
  assert.ok(s.v.lactate > lactateStart, `lactate ${lactateStart} -> ${s.v.lactate}`);
  assert.ok(s.v.urineRate < 0.9, `urine ${s.v.urineRate}`);
  assert.ok(s.v.hr > 100, `hr ${s.v.hr}`);
});

test('oxygen corrects hypoxaemia within three minutes, if the device is big enough', () => {
  // With a real shunt equation the device matters: a simple face mask improves
  // a shunted patient without reaching the target, and the non-rebreather does.
  const s = createState(scenarioById('er-sepsis-pneumonia').patient.profile, 9, 'er-sepsis-pneumonia');
  advance(s, 120);
  const before = s.v.spo2;
  assert.ok(before < 95, `expected hypoxaemia before oxygen, got ${before}`);
  applyIntervention(s, { type: 'oxygen', device: 'mask', flow: 8 });
  advance(s, 180);
  const onMask = s.v.spo2;
  assert.ok(onMask > before, `a mask should improve the saturation: ${before} then ${onMask}`);
  applyIntervention(s, { type: 'oxygen', device: 'rebreather', flow: 15 });
  advance(s, 180);
  assert.ok(s.v.spo2 >= 94, `spo2 after a non-rebreather ${s.v.spo2}`);
});

test('a fluid bolus raises blood pressure in a hypovolaemic patient', () => {
  const s = createState({ ...healthy, vol: 0.7, svr: 0.8 }, 11);
  advance(s, 60);
  const before = s.v.map;
  applyIntervention(s, { type: 'fluid', ml: 500 });
  advance(s, 30);
  assert.ok(s.v.map > before, `map ${before} -> ${s.v.map}`);
});

test('the model stays finite over twenty simulated minutes', () => {
  const s = createState(scenarioById('er-asthma').patient.profile, 13, 'er-asthma');
  advance(s, 1200);
  for (const [k, v] of Object.entries(s.v)) {
    if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} is not finite`);
  }
  assert.ok(s.v.hr > 20 && s.v.hr < 220);
  assert.ok(s.v.spo2 >= 40 && s.v.spo2 <= 100);
});

test('ECG samples come from the patient: VF is chaotic, asystole is flat', () => {
  const s = createState(healthy, 3);
  const gen = new EcgGenerator(s, 5);
  gen.advance(6);
  const sinus = gen.strip();
  assert.ok(sinus.every(Number.isFinite));
  let min = Infinity;
  let max = -Infinity;
  for (const v of sinus) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  assert.ok(max - min > 0.5, 'sinus strip should show QRS complexes');

  s.p.rhythm = 'asystole';
  const flat = new EcgGenerator(s, 5);
  flat.advance(6);
  const flatStrip = flat.strip();
  let fmin = Infinity;
  let fmax = -Infinity;
  for (const v of flatStrip) {
    if (v < fmin) fmin = v;
    if (v > fmax) fmax = v;
  }
  assert.ok(fmax - fmin < 0.15, 'asystole should be nearly flat');
});

test('capturing an ECG strip does not change the patient state', () => {
  const s = createState(healthy, 17);
  const gen = new EcgGenerator(s, 19);
  advance(s, 60);
  gen.advance(6);
  const tBefore = s.p.t;
  const hrBefore = s.p.hr;
  const capture = gen.capture({ interpretation: 'Sinus rhythm' });
  assert.equal(s.p.t, tBefore);
  assert.equal(s.p.hr, hrBefore);
  assert.equal(capture.samples.length, gen.buffer.length);
  assert.equal(capture.interpretation, 'Sinus rhythm');
});

test('pneumonia produces crackles at the right base and clear sounds elsewhere', () => {
  const s = createState(scenarioById('er-sepsis-pneumonia').patient.profile, 21, 'er-sepsis-pneumonia');
  advance(s, 60);
  const rightBase = examine(s, 'chest-r-lower', 'auscultate');
  const leftUpper = examine(s, 'chest-l-upper', 'auscultate');
  assert.match(rightBase.text, /crackles/i);
  assert.match(leftUpper.text, /clear/i);
  const wrongTechnique = examine(s, 'head-eyes', 'auscultate');
  assert.equal(wrongTechnique.ok, false);
});

test('asthma produces wheeze, and a silent chest after fatigue', () => {
  const s = createState(scenarioById('er-asthma').patient.profile, 23, 'er-asthma');
  advance(s, 60);
  assert.match(examine(s, 'chest-l-lower', 'auscultate').text, /wheeze/i);
  s.p.flags.silentChest = true;
  assert.match(examine(s, 'chest-l-lower', 'auscultate').text, /quiet|barely/i);
});

test('auscultation procedure requires two sites and a recorded finding', () => {
  let run = startProcedure('auscultation');
  const act = (choice) => {
    const res = applyProcedureAction(run, choice);
    run = res.proc;
    return res;
  };
  assert.equal(act('thermometer').ok, false, 'wrong tool must be rejected');
  assert.equal(act('stethoscope').ok, true);
  assert.equal(act('diaphragm').ok, true);
  const first = act('chest-r-lower');
  assert.equal(first.ok, true);
  assert.equal(first.proc.done, false, 'one site is not enough');
  const second = act('chest-l-upper');
  assert.equal(second.proc.stepIndex, 3, 'two sites should reach the record step');
  const rec = act('record-finding');
  assert.equal(rec.finished, true);
  assert.equal(rec.proc.data.recorded, true);
});

test('IV cannulation blocks skipped identification and arterial puncture', () => {
  let run = startProcedure('iv-cannulation');
  const act = (choice) => {
    const res = applyProcedureAction(run, choice);
    run = res.proc;
    return res;
  };
  const skipped = act('skip');
  assert.equal(skipped.ok, false);
  assert.equal(skipped.proc.errors.length, 1);
  assert.equal(act('check-id-band').ok, true);
  assert.equal(act(true).ok, true, 'hand hygiene');
  const gathered = act(['gloves', 'chlorhexidine', 'cannula-20', 'tourniquet', 'dressing', 'flush']);
  assert.equal(gathered.ok, true);
  assert.equal(act(true).ok, true, 'gloves');
  assert.equal(act('forearm').ok, true, 'tourniquet');
  const artery = act('right-wrist-radial');
  assert.equal(artery.ok, false, 'arterial site must be rejected');
  assert.equal(act('right-forearm-cephalic').ok, true);
  assert.equal(act(true).ok, true, 'cleanse');
  const shallow = act({ angle: 20, advance: 0.5 });
  assert.equal(shallow.ok, false, 'no flashback at that depth');
  const through = act({ angle: 20, advance: 2.9 });
  assert.equal(through.ok, false, 'through-and-through is a failure');
  const good = act({ angle: 20, advance: 1.2 });
  assert.equal(good.ok, true);
  assert.equal(act(true).ok, true, 'secure');
  const finished = act(true);
  assert.equal(finished.finished, true);
  assert.equal(finished.proc.data.flashback, true);
});

test('the record keeps system events and trainee entries apart', () => {
  const scenario = scenarioById('er-sepsis-pneumonia');
  const s = createState(scenario.patient.profile, 31);
  const record = new ClinicalRecord(scenario);
  record.add({ simTime: 0, source: 'system', kind: 'event', text: 'Patient arrived.' });
  record.recordVitals(30, { hr: 104, sbp: 110, dbp: 66, rr: 24, spo2: 91, temp: 38.7 });
  record.recordIntervention(60, 'Applied nasal cannula at 4 L/min.');
  assert.equal(record.entries.filter((e) => e.source === 'system').length, 1);
  assert.equal(record.entries.filter((e) => e.source === 'trainee').length, 2);
  assert.equal(record.vitals.length, 1);
  assert.match(record.toText(), /Applied nasal cannula/);
});

test('evaluation penalises doing nothing and rewards the priority actions', () => {
  const scenario = scenarioById('er-sepsis-pneumonia');

  // Case 1: trainee does nothing.
  const idle = createState(scenario.patient.profile, 41);
  advance(idle, 400);
  const idleRecord = new ClinicalRecord(scenario);
  idleRecord.add({ simTime: 5, source: 'system', kind: 'event', text: 'SpO2 fell below 92% (89%).' });
  const idleResult = evaluate({ scenario, state: idle, record: idleRecord, procedures: [] });
  assert.ok(idleResult.score < 30, `idle score ${idleResult.score}`);
  assert.ok(idleResult.critical.length >= 1, 'untreated hypoxia must be flagged');

  // Case 2: the priority actions done.
  const good = createState(scenario.patient.profile, 43);
  advance(good, 30);
  good.p.monitor = { ecg: true, spo2: true, nibp: true };
  applyIntervention(good, { type: 'oxygen', device: 'mask', flow: 8 });
  applyIntervention(good, { type: 'fluid', ml: 500 });
  applyIntervention(good, { type: 'antibiotic' });
  advance(good, 120);
  const rec = new ClinicalRecord(scenario);
  rec.add({ simTime: 1, source: 'system', kind: 'event', text: 'Patient arrived.' });
  rec.add({ simTime: 2, source: 'trainee', kind: 'observation', text: 'ID band checked. Allergy status: no known drug allergy.' });
  rec.recordAssessment(3, 'Right lower chest', 'Fine inspiratory crackles.');
  rec.recordAssessment(4, 'General', 'Alert but tachypnoeic.');
  rec.recordAssessment(5, 'Skin', 'Capillary refill 3 s.');
  rec.recordIntervention(6, 'Applied simple face mask at 8 L/min.');
  rec.recordIntervention(7, 'Infused 500 mL crystalloid.');
  rec.recordMedication(8, { name: 'Ceftriaxone', dose: '2 g', route: 'IV' });
  rec.recordVitals(9, { hr: 104, sbp: 112, dbp: 68, rr: 24, spo2: 93, temp: 38.6 });
  rec.recordVitals(140, { hr: 96, sbp: 118, dbp: 72, rr: 20, spo2: 96, temp: 38.2 });
  rec.writeNote(150, { summary: 'Hypoxic on arrival; oxygen, fluids and antibiotic given; saturations improved to 96%.' });
  rec.writeSbar(151, { situation: 'Sepsis with pneumonia', background: 'Three days of fever and cough', assessment: 'Improving on oxygen', recommendation: 'Continue antibiotics and monitor' });
  let ausc = startProcedure('auscultation');
  for (const choice of ['stethoscope', 'diaphragm', 'chest-r-lower', 'chest-l-upper', 'record-finding']) {
    ausc = applyProcedureAction(ausc, choice).proc;
  }
  let iv = startProcedure('iv-cannulation');
  for (const choice of ['check-id-band', true, ['gloves', 'chlorhexidine', 'cannula-20', 'tourniquet', 'dressing', 'flush'], true, 'forearm', 'right-forearm-cephalic', true, { angle: 20, advance: 1.2 }, true, true]) {
    iv = applyProcedureAction(iv, choice).proc;
  }
  const goodResult = evaluate({ scenario, state: good, record: rec, procedures: [ausc, iv] });
  assert.ok(goodResult.score > 70, `good score ${goodResult.score}`);
  assert.ok(goodResult.score > idleResult.score);
});

test('the ICU evaluation punishes the order, not only the omission', () => {
  const sc = scenarioById('icu-ventilated');
  const run = (data) => {
    const s = createState(sc.patient.profile, 4, sc.id);
    const rec = new ClinicalRecord();
    const proc = { ...startProcedure('suction'), done: true, data };
    return evaluate({ scenario: sc, state: s, record: rec, procedures: [proc] });
  };
  const item = (r) => r.items.find((i) => i.id === 'suction');
  const proper = item(run({ indication: 'coarse-secretions', preoxygenated: true, seconds: 10 }));
  const noPreoxy = item(run({ indication: 'coarse-secretions', preoxygenated: false, seconds: 10 }));
  const noIndication = item(run({ indication: 'routine', preoxygenated: true, seconds: 10 }));
  assert.equal(proper.status, 'met', 'a pass done in the right order is met');
  assert.equal(noPreoxy.status, 'partial', 'a pass without pre-oxygenation is only partly right');
  assert.equal(noPreoxy.critical, true, 'and it is flagged as a safety issue');
  assert.equal(noIndication.status, 'missed', 'a routine pass clears nothing and is not met');
  assert.equal(noIndication.critical, true);
});

test('the isolation evaluation punishes contaminated hands, not just omissions', () => {
  const sc = scenarioById('isolation-cdiff');
  const run = (data) => {
    const s = createState(sc.patient.profile, 4, sc.id);
    const rec = new ClinicalRecord();
    const proc = { ...startProcedure('ppe-doff'), done: true, data };
    return evaluate({ scenario: sc, state: s, record: rec, procedures: [proc] });
  };
  const item = (r, id) => r.items.find((i) => i.id === id);
  const proper = run({ precaution: 'contact', glovesFirst: true, gownRolled: true, soap: true, binInside: true });
  assert.equal(item(proper, 'ppe-doff').status, 'met');
  assert.equal(item(proper, 'precautions').status, 'met');

  const maskFirst = run({ precaution: 'contact', glovesFirst: false, gownRolled: true, soap: true, binInside: true });
  assert.notEqual(item(maskFirst, 'ppe-doff').status, 'met');
  assert.equal(item(maskFirst, 'ppe-doff').critical, true, 'taking the mask off in contaminated gloves is a safety error');

  const gelOnly = run({ precaution: 'contact', glovesFirst: true, gownRolled: true, soap: false, binInside: true });
  assert.equal(item(gelOnly, 'ppe-doff').status, 'partial', 'one wrong step is partial, not met');

  const wrongPrecaution = run({ precaution: 'standard', glovesFirst: true, gownRolled: true, soap: true, binInside: true });
  assert.equal(item(wrongPrecaution, 'precautions').status, 'missed');
  assert.equal(item(wrongPrecaution, 'precautions').critical, true);
});

test('theatre and paediatrics punish the wrong order too', () => {
  const runProc = (scenarioId, procId, data) => {
    const sc = scenarioById(scenarioId);
    const s = createState(sc.patient.profile, 4, sc.id);
    const rec = new ClinicalRecord();
    const proc = { ...startProcedure(procId), done: true, data };
    return evaluate({ scenario: sc, state: s, record: rec, procedures: [proc] });
  };
  const item = (r, id) => r.items.find((i) => i.id === id);

  const proper = runProc('or-count', 'who-checklist', { timedOut: true, identity: true, prophylaxis: true, countStopped: true, signout: true });
  assert.equal(item(proper, 'who-checklist').status, 'met');
  assert.equal(item(proper, 'count').status, 'met');

  const closedAnyway = runProc('or-count', 'who-checklist', { timedOut: true, identity: true, prophylaxis: true, countStopped: false, signout: true });
  assert.equal(item(closedAnyway, 'count').status, 'missed', 'closing with a swab unaccounted for is a miss');
  assert.equal(item(closedAnyway, 'count').critical, true);

  const lateTimeout = runProc('or-count', 'who-checklist', { timedOut: false, identity: true, prophylaxis: true, countStopped: true, signout: true });
  assert.notEqual(item(lateTimeout, 'who-checklist').status, 'met');
  assert.equal(item(lateTimeout, 'who-checklist').critical, true);

  const noWeight = runProc('peds-asthma', 'nebuliser', { dose: 'salbutamol-5mg', flow: 7, delivered: true });
  assert.equal(item(noWeight, 'weight-dose').status, 'missed', 'the weight check is a critical miss when it is skipped');
  assert.equal(item(noWeight, 'weight-dose').critical, true);
});

test('no rule names a finding that belongs to another case', () => {
  // The bug this guards: a wheezy child being told about crackles because the
  // auscultation rule was written for the pneumonia case. Every scenario is
  // evaluated with nothing done, and the whole result is searched for findings
  // that only make sense in another case.
  const foreign = {
    'peds-asthma': ['crackles', 'sepsis'],
    'er-asthma': ['crackles', 'sepsis'],
    'er-sepsis-pneumonia': ['wheeze'],
    'or-count': ['crackles', 'wheeze', 'sepsis'],
    'icu-ventilated': ['crackles', 'wheeze'],
  };
  for (const sc of SCENARIOS) {
    const s = createState(sc.patient.profile, 21, sc.id);
    const result = evaluate({ scenario: sc, state: s, record: new ClinicalRecord(), procedures: [] });
    const text = JSON.stringify(result).toLowerCase();
    for (const word of foreign[sc.id] || []) {
      assert.ok(!text.includes(word), `${sc.id} should not mention "${word}" in its evaluation`);
    }
  }
});

test('the dialysis case makes the fluid, not the machine, the thing that moves', () => {
  const sc = scenarioById('dialysis-hypotension');
  const s = createState(sc.patient.profile, 6, sc.id);
  const before = s.v.sbp;
  // Start the session at the correct rate and run it.
  applyBedsideEffect(s, 'dialysis', { ufRate: 500 });
  for (let i = 0; i < 4 * 3600; i++) step(s, 1);
  assert.ok(s.v.sbp < before - 20, `four hours at 500 mL/h has to lower the pressure: ${before} then ${s.v.sbp}`);
  assert.ok(s.p.vol < 0.85, `volume comes off: ${s.p.vol}`);

  // The same two litres in an hour collapses her.
  const fast = createState(sc.patient.profile, 7, sc.id);
  applyBedsideEffect(fast, 'dialysis', { ufRate: 2000 });
  for (let i = 0; i < 3600; i++) step(fast, 1);
  const hourOne = fast.v.sbp;
  for (let i = 0; i < 3600; i++) step(fast, 1);
  assert.ok(hourOne < 115, `an hour at 2000 mL/h already costs her pressure: ${hourOne}`);
  assert.ok(fast.v.sbp < hourOne - 20, `and the second hour is worse: ${hourOne} then ${fast.v.sbp}`);

  // Stopping it holds the pressure where it is.
  const stopped = createState(sc.patient.profile, 8, sc.id);
  applyBedsideEffect(stopped, 'dialysis', { ufRate: 500 });
  for (let i = 0; i < 2 * 3600; i++) step(stopped, 1);
  const atStop = stopped.v.sbp;
  stopped.p.ufRate = 0;
  for (let i = 0; i < 1800; i++) step(stopped, 1);
  assert.ok(Math.abs(stopped.v.sbp - atStop) < 8, `stopping the ultrafiltration stops the fall: ${atStop} then ${stopped.v.sbp}`);
});

test('every procedure says how it records itself, so none completes silently', () => {
  // The defect this guards: a procedure finishes, the evaluation marks it done,
  // and the timeline says nothing happened - which makes the whole record
  // untrustworthy. A procedure must either have an effect on the patient, a
  // written entry, or a custom handler.
  for (const id of Object.keys(PROCEDURES)) {
    const spec = PROCEDURE_RECORDS[id];
    assert.ok(spec, `${id} has no entry in PROCEDURE_RECORDS`);
    const hasMechanism = spec.custom || spec.record || spec.effect;
    assert.ok(hasMechanism, `${id} does not say how it records itself`);
    if (spec.effect) {
      assert.ok(BEDSIDE_EFFECTS[spec.effect], `${id} points at an effect that does not exist: ${spec.effect}`);
    }
    if (spec.record) assert.ok(spec.record.length > 40, `${id} needs a real sentence, not a stub`);
  }
  // And every effect the registry names must actually write a record and a message.
  for (const [id, spec] of Object.entries(PROCEDURE_RECORDS)) {
    if (!spec.effect) continue;
    const s = createState(healthy, 30);
    const res = applyBedsideEffect(s, spec.effect, {});
    assert.ok(res && res.record && res.record.length > 20, `${id} effect wrote no record`);
  }
});

test('the coronary care case declares a rhythm change, and treating it works', () => {
  const sc = scenarioById('ccu-fast-af');
  // The case data has to carry the beat that changes the rhythm, or the monitor
  // never changes and the case teaches nothing.
  const beat = (sc.script || []).find((b) => b.rhythm === 'af');
  assert.ok(beat, 'the case must declare a rhythm change');
  assert.ok(beat.at > 0 && beat.at < 300, 'the change has to happen while the student is still there');

  // Fast AF costs pressure compared with the same patient in sinus rhythm.
  const sinus = createState({ ...sc.patient.profile, hr: 152 }, 31);
  const fast = createState({ ...sc.patient.profile, hr: 152, rhythm: 'af' }, 31);
  for (let i = 0; i < 120; i++) { step(sinus, 1); step(fast, 1); }
  assert.ok(fast.v.sbp <= sinus.v.sbp, `fast AF should not raise the pressure: ${fast.v.sbp} vs ${sinus.v.sbp}`);

  // Metoprolol slows the rate and lowers the afterload, which is why it is not
  // free in a patient who is already hypotensive.
  const before = { hr: fast.p.hr, svr: fast.p.svr, sbp: fast.v.sbp };
  administer(fast, drugById('metoprolol'), 5);
  assert.ok(fast.p.hr < before.hr - 15, `the rate comes down: ${before.hr} then ${fast.p.hr}`);
  assert.ok(fast.p.svr < before.svr, 'and the afterload falls with it');
  // Against an untreated twin at the same moment: controlling the rate stops the
  // slide, it does not give back the contractility the fast rhythm already cost.
  const twin = createState({ ...sc.patient.profile, hr: 152, rhythm: 'af' }, 31);
  for (let i = 0; i < 480; i++) { step(fast, 1); step(twin, 1); }
  assert.ok(fast.v.sbp > twin.v.sbp, `controlling the rate holds the pressure: treated ${Math.round(fast.v.sbp)} against untreated ${Math.round(twin.v.sbp)}`);
});

test('the strip captured in fast AF reports the rate the monitor is showing', async () => {
  const { EcgGenerator } = await import('./ecg.js');
  const sc = scenarioById('ccu-fast-af');
  const s = createState({ ...sc.patient.profile }, 41);
  // the scripted beat, exactly as the case data plays it
  s.p.rhythm = 'af';
  s.p.hr = 152;
  s.p.hrSet = 150;
  s.p.rhythmRate = 152;
  for (let i = 0; i < 120; i += 1) step(s, 1);
  const monitor = Math.round(s.v.hr);
  assert.ok(monitor >= 130, `the monitor still shows a fast rhythm two minutes after the change: ${monitor}`);
  assert.ok(s.v.sbp < 135, `and her pressure falls with it: ${Math.round(s.v.sbp)}`);
  const g = new EcgGenerator(s, 11);
  for (let i = 0; i < 32; i += 1) g.advance(0.25);
  const rec = g.capture({ lead: 'II' });
  assert.ok(Math.abs(rec.hr - monitor) <= 2, `the strip says ${rec.hr} bpm while the monitor says ${monitor}`);
});

test('the neonatal case behaves like a neonate, not like a small adult', () => {
  const sc = scenarioById('nicu-apnoea');
  const s = createState({ ...sc.patient.profile }, 13, sc.id);
  for (let i = 0; i < 20; i += 1) step(s, 1);
  assert.ok(s.v.sbp > 30 && s.v.sbp < 75, `a 1.4 kg baby has a systolic in the forties to sixties, got ${Math.round(s.v.sbp)}`);
  assert.ok(s.v.map > 25 && s.v.map < 65, `and a mean pressure in the thirties to fifties, got ${Math.round(s.v.map)}`);
  assert.ok(s.v.hr > 120 && s.v.hr < 190, `and a neonatal rate, got ${Math.round(s.v.hr)}`);
  assert.ok(s.p.paco2 > 28 && s.p.paco2 < 60, `and a carbon dioxide a premature baby can live with, got ${Math.round(s.p.paco2)}`);
});

test('an apnoea takes her down and stimulation brings her back', () => {
  const sc = scenarioById('nicu-apnoea');
  const mk = () => createState({ ...sc.patient.profile }, 13, sc.id);
  const ignored = mk();
  for (let i = 0; i < 20; i += 1) step(ignored, 1);
  const startSpo2 = ignored.v.spo2;
  ignored.p.apnoea = true;
  for (let i = 0; i < 90; i += 1) step(ignored, 1);
  assert.ok(ignored.v.rr <= 6, `the chest stops moving, rate ${Math.round(ignored.v.rr)}`);
  assert.ok(ignored.v.spo2 < startSpo2 - 8, `the saturation falls with it: ${Math.round(startSpo2)} then ${Math.round(ignored.v.spo2)}`);
  assert.ok(ignored.v.hr < 160, `and a neonate answers with bradycardia rather than tachycardia: ${Math.round(ignored.v.hr)}`);
  assert.ok(ignored.p.paco2 > 60, `the carbon dioxide climbs: ${Math.round(ignored.p.paco2)}`);

  const rescued = mk();
  for (let i = 0; i < 20; i += 1) step(rescued, 1);
  rescued.p.apnoea = true;
  for (let i = 0; i < 60; i += 1) step(rescued, 1);
  applyBedsideEffect(rescued, 'stimulate', {});
  for (let i = 0; i < 120; i += 1) step(rescued, 1);
  assert.ok(rescued.v.rr > 20, `stimulation restarts the breathing: ${Math.round(rescued.v.rr)}`);
  assert.ok(rescued.v.spo2 > 92, `and the saturation comes back: ${Math.round(rescued.v.spo2)}`);
});

test('suctioning a baby who is not breathing makes her worse, and the case says so', () => {
  const sc = scenarioById('nicu-apnoea');
  const s = createState({ ...sc.patient.profile }, 13, sc.id);
  for (let i = 0; i < 20; i += 1) step(s, 1);
  s.p.apnoea = true;
  for (let i = 0; i < 40; i += 1) step(s, 1);
  const before = { hr: s.v.hr, spo2: s.v.spo2 };
  const res = applyBedsideEffect(s, 'suction-neonate', {});
  assert.ok(/does not start the breathing/i.test(res.message), 'the feedback says what suction does and does not do');
  for (let i = 0; i < 30; i += 1) step(s, 1);
  assert.ok(s.v.hr < before.hr, `the rate falls further: ${Math.round(before.hr)} then ${Math.round(s.v.hr)}`);
  assert.ok(s.v.spo2 < before.spo2, `and so does the saturation: ${Math.round(before.spo2)} then ${Math.round(s.v.spo2)}`);
  assert.ok(s.p.apnoea, 'and she is still not breathing');
});

test('a desaturation that came back when she was stimulated is not hypoxaemia left untreated', () => {
  const sc = scenarioById('nicu-apnoea');
  const s = createState({ ...sc.patient.profile }, 13, sc.id);
  s.p.monitor = { ecg: true, spo2: true, nibp: true };
  const rec = new ClinicalRecord(sc);
  rec.add({ simTime: 60, source: 'system', kind: 'event', text: 'SpO2 fell below 92% (89%).' });
  rec.add({ simTime: 75, source: 'trainee', kind: 'intervention', text: 'Apnoea: tactile stimulation given. She cried and breathing restarted.' });
  const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  assert.ok(!r.safety.some((x) => x.id === 'hypoxia-delay'), 'the safety panel must not accuse the student of leaving hypoxaemia untreated');

  const idle = new ClinicalRecord(sc);
  idle.add({ simTime: 60, source: 'system', kind: 'event', text: 'SpO2 fell below 92% (89%).' });
  const s2 = createState({ ...sc.patient.profile }, 13, sc.id);
  s2.v.spo2 = 88;
  const r2 = evaluate({ scenario: sc, state: s2, record: idle, procedures: [] });
  assert.ok(r2.safety.some((x) => x.id === 'hypoxia-delay'), 'but a saturation that is still low at the end is still a safety finding');
});

test('the neonatal evaluation treats a missed stimulation and a missed caffeine as critical', () => {
  const sc = scenarioById('nicu-apnoea');
  const s = createState({ ...sc.patient.profile }, 13, sc.id);
  const rec = new ClinicalRecord(sc);
  const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  const labels = r.critical.map((c) => c.label).join(' | ');
  assert.ok(/stimulate/i.test(labels), `stimulation has to reach the safety panel: ${labels}`);
  assert.ok(/caffeine/i.test(labels), `and so does caffeine: ${labels}`);
  const esc = r.items.find((i) => /Escalate/i.test(i.label));
  assert.ok(/pause|breathing/i.test(esc.explanation), `the escalation sentence is hers: ${esc.explanation}`);
  assert.ok(!/airway/i.test(esc.explanation), 'and it is not the airway sentence');
});

test('the page is built to be filled: no bars, safe areas, no rubber-banding', async () => {
  const fs = await import('node:fs/promises');
  const read = (f) => fs.readFile(new URL(`./${f}`, import.meta.url), 'utf8');
  const html = await read('index.html');
  assert.match(html, /viewport-fit=cover/, 'the page has to reach into the notch');
  assert.match(html, /mobile-web-app-capable/, 'and be installable without browser chrome');
  const css = await read('styles.css');
  assert.match(css, /body\.is-fullscreen \{[^}]*overflow: hidden/, 'the page itself must not scroll in fullscreen');
  assert.match(css, /env\(safe-area-inset-top\)/, 'the top has to clear the notch');
  assert.match(css, /overscroll-behavior: none/, 'dragging must not rubber-band the page');
  const js = await read('app.js');
  assert.match(js, /data-act="fullscreen"/, 'there has to be a visible way in and out');
});

test('fullscreen degrades quietly where the browser has no API', async () => {
  const { canFullscreen, isFullscreen, enterFullscreen, exitFullscreen } = await import('./fullscreen.js');
  assert.equal(canFullscreen(), false, 'no API here, so the page must not pretend otherwise');
  assert.equal(isFullscreen(), false);
  assert.equal(await enterFullscreen(), false);
  assert.equal(await exitFullscreen(), false);
});

test('the escalation sentence belongs to the case, not to the airway', () => {
  for (const sc of SCENARIOS) {
    const s = createState({ ...sc.patient.profile }, 71);
    const rec = new ClinicalRecord(sc);
    const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
    const esc = r.items.find((i) => /Escalate/i.test(i.label));
    if (!esc) continue;
    if (sc.id === 'icu-ventilated') continue;
    assert.ok(!/airway/i.test(esc.explanation), `${sc.id} is being told about an airway it does not have: ${esc.explanation}`);
  }
});

test('documenting the rhythm and not treating it is reported as a critical miss', () => {
  const sc = scenarioById('ccu-fast-af');
  const s = createState({ ...sc.patient.profile }, 61);
  const rec = new ClinicalRecord(sc);
  rec.recordEcg(150, { label: 'ECG', hr: 150, interpretation: 'Atrial fibrillation', note: 'Irregular, no P waves', lead: 'II' });
  const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  const labels = r.critical.map((c) => c.label).join(' | ');
  assert.ok(/metoprolol/i.test(labels), `the untreated rate has to reach the safety panel, got: ${labels}`);
  assert.ok(r.critical.some((c) => c.status === 'missed'), 'and it has to read as missed, not as a technique note');
});

test('the coronary care evaluation needs the strip, the name and the drug', () => {
  const sc = scenarioById('ccu-fast-af');
  const run = ({ ecg, note, metoprolol }) => {
    const s = createState(sc.patient.profile, 32, sc.id);
    s.p.rhythm = 'af';
    const rec = new ClinicalRecord();
    if (ecg) rec.recordEcg(80, { label: 'ECG', hr: 150, interpretation: 'Atrial fibrillation', note: 'Irregular, no P waves', lead: 'II' });
    if (note) rec.add({ simTime: 90, source: 'trainee', kind: 'assessment', text: 'Rhythm is irregular and fast: atrial fibrillation.' });
    if (metoprolol) rec.recordMedication(120, { name: 'Metoprolol', dose: '5 mg', route: 'IV' });
    return evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  };
  const item = (r, id) => r.items.find((i) => i.id === id);
  const good = run({ ecg: true, note: true, metoprolol: true });
  assert.equal(item(good, 'ecg-capture').status, 'met');
  assert.equal(item(good, 'rhythm-note').status, 'met');
  assert.equal(item(good, 'rate-control').status, 'met');

  const watchedIt = run({ ecg: false, note: false, metoprolol: false });
  assert.equal(item(watchedIt, 'ecg-capture').status, 'missed');
  assert.equal(item(watchedIt, 'ecg-capture').critical, true);
  assert.equal(item(watchedIt, 'rate-control').status, 'missed');
  assert.equal(item(watchedIt, 'rate-control').critical, true);

  const stripOnly = run({ ecg: true, note: false, metoprolol: true });
  assert.equal(item(stripOnly, 'rhythm-note').status, 'missed', 'an unlabelled strip is not a finding');
});

test('every declared department has a purpose and an honest status', () => {
  assert.equal(DEPARTMENTS.length, 18);
  for (const d of DEPARTMENTS) {
    assert.ok(d.name && d.purpose && d.status);
    assert.ok(['implemented', 'partial', 'planned'].includes(d.status));
  }
  const implemented = DEPARTMENTS.filter((d) => d.status === 'implemented');
  const withCases = new Set(SCENARIOS.filter((s) => s.status === 'implemented').map((s) => s.department));
  assert.equal(implemented.length, withCases.size);
  for (const id of withCases) assert.ok(implemented.some((d) => d.id === id), `${id} has a case but is not marked implemented`);
});

test('every department carries a room, staffing, handover and equipment', () => {
  for (const d of DEPARTMENTS) {
    assert.ok(d.room && d.room.length > 60, `${d.id} has no room description`);
    assert.ok(Array.isArray(d.staffing) && d.staffing.length >= 2, `${d.id} has no staffing`);
    assert.ok(d.handover && d.handover.length > 40, `${d.id} has no handover`);
    assert.ok(Array.isArray(d.equipment) && d.equipment.length >= 3, `${d.id} has no equipment`);
    assert.ok(Array.isArray(d.workflow) && d.workflow.length >= 3, `${d.id} has no workflow`);
  }
  for (const d of DEPARTMENTS.filter((x) => x.status !== 'implemented')) {
    assert.ok(d.needs, `${d.id} is declared but does not say what it still needs`);
  }
});

test('both emergency scenarios run for ten minutes without breaking', () => {
  for (const scenario of SCENARIOS.filter((s) => s.status === 'implemented')) {
    const s = createState(scenario.patient.profile, 55);
    advance(s, 600);
    assert.ok(Number.isFinite(s.v.hr));
    assert.ok(s.v.gcs >= 3 && s.v.gcs <= 15);
  }
});

test('bedside: a touch maps to a side and intercostal space, and off-chest is rejected', async () => {
  const { zoneFromPoint, alarmsFrom, auscultateAt } = await import('./bedside.js');
  const { createState } = await import('./engine.js');
  const { scenarioById } = await import('./patient.js');
  const findings = await import('./findings.js');
  const s = createState(scenarioById('er-sepsis-pneumonia').patient.profile, 3, 'er-sepsis-pneumonia');
  advance(s, 60);

  const rightBase = zoneFromPoint(0.2, 0.8);
  assert.equal(rightBase.side, 'R');
  assert.ok(rightBase.ics >= 4, `ics ${rightBase.ics}`);

  const leftUpper = zoneFromPoint(0.55, 0.35);
  assert.equal(leftUpper.side, 'L');
  assert.ok(leftUpper.ics <= 3);

  assert.equal(zoneFromPoint(0.95, 0.05), null, 'off the chest must be rejected');

  const hit = auscultateAt(s, rightBase, findings);
  assert.match(hit.text, /crackles/i);
  const clear = auscultateAt(s, leftUpper, findings);
  assert.match(clear.text, /clear/i);

  const alarms = alarmsFrom(s);
  assert.ok(Array.isArray(alarms));
  assert.ok(alarms.some((a) => a.key === 'spo2'), 'hypoxaemia must raise an SpO2 alarm');
});

test('supplies are ordered the way a nurse works, and every ready item maps to a real action', async () => {
  const { SUPPLY_CATEGORIES, ALL_SUPPLIES, supplyById, implementedCount } = await import('./supplies.js');
  assert.equal(SUPPLY_CATEGORIES[0].id, 'hygiene', 'hygiene and PPE come first');
  assert.equal(SUPPLY_CATEGORIES[1].id, 'monitoring');
  assert.equal(SUPPLY_CATEGORIES[2].id, 'access');
  assert.equal(SUPPLY_CATEGORIES[3].id, 'oxygen');
  assert.equal(SUPPLY_CATEGORIES[4].id, 'medication');
  assert.ok(ALL_SUPPLIES.length >= 25);
  assert.ok(implementedCount() >= 15);
  for (const item of ALL_SUPPLIES) {
    assert.ok(item.id && item.label && item.kind, 'every item has an id, label and kind');
    assert.equal(typeof item.implemented, 'boolean');
  }
  assert.equal(supplyById('stethoscope').kind, 'tool');
  assert.equal(supplyById('nasal').kind, 'oxygen');
  assert.equal(supplyById('nope'), null);
});

test('every monitored rhythm is generated with its own morphology and measured rate', async () => {
  const { EcgGenerator, rhythmMetrics, qrsWidth } = await import('./ecg.js');
  const { createState } = await import('./engine.js');

  const run = (rhythm, rate, seconds = 8) => {
    const s = createState({ hr: rate, rr: 14, temp: 37, vol: 1, svr: 1, compliance: 1, shunt: 0.03, infection: 0 }, 5);
    s.p.rhythm = rhythm;
    s.p.rhythmRate = rate;
    s.p.hr = rate;
    s.p.flags = s.p.flags || {};
    const g = new EcgGenerator(s, 9);
    // let the beat schedule settle, then measure the last 6 seconds
    for (let i = 0; i < seconds * 4; i += 1) g.advance(0.25);
    const strip = g.strip();
    return { g, strip, metrics: rhythmMetrics(strip), width: qrsWidth(strip) };
  };

  const sinus = run('sinus', 72);
  assert.ok(Math.abs(sinus.metrics.rate - 72) <= 8, `sinus rate ${sinus.metrics.rate}`);
  assert.ok(sinus.width !== null && sinus.width < 130, `narrow QRS expected, got ${sinus.width}`);

  const tachy = run('sinus', 140);
  assert.ok(tachy.metrics.rate > 115, `tachy rate ${tachy.metrics.rate}`);

  const brady = run('sinus', 45);
  assert.ok(brady.metrics.rate < 60, `brady rate ${brady.metrics.rate}`);

  const af = run('af', 120);
  assert.ok(af.metrics.irregular, `AF must be irregular, sd ${af.metrics.rrSd}`);

  const flutter = run('flutter', 150);
  assert.ok(flutter.metrics.rate > 100, `flutter rate ${flutter.metrics.rate}`);

  const svt = run('svt', 180);
  assert.ok(svt.metrics.rate > 140, `svt rate ${svt.metrics.rate}`);

  const junctional = run('junctional', 50);
  assert.ok(junctional.metrics.rate < 65, `junctional rate ${junctional.metrics.rate}`);

  const vt = run('vt', 170);
  assert.ok(vt.metrics.rate > 130, `vt rate ${vt.metrics.rate}`);
  assert.ok(vt.width !== null && vt.width > sinus.width + 15, `VT (${vt.width} ms) must be wider than sinus (${sinus.width} ms)`);

  const vf = run('vf', 0);
  assert.ok(vf.metrics.peaks.length === 0 || vf.metrics.irregular, 'VF must show no organised rate');

  const asys = run('asystole', 0);
  assert.equal(asys.metrics.peaks.length, 0, 'asystole has no peaks');
  let maxAbs = 0;
  for (const v of asys.strip) maxAbs = Math.max(maxAbs, Math.abs(v));
  assert.ok(maxAbs < 0.08, `asystole must be flat, max ${maxAbs}`);

  const pea = run('pea', 70);
  assert.ok(pea.metrics.rate > 55, 'PEA keeps an organised rhythm');
  assert.match(pea.g.rhythmLabel(), /PEA/);
});

test('twelve leads are generated from the same beats with precordial progression', async () => {
  const { EcgGenerator, LEADS } = await import('./ecg.js');
  const { createState } = await import('./engine.js');
  const s = createState({ hr: 75, rr: 14, temp: 37, vol: 1, svr: 1, compliance: 1, shunt: 0.03, infection: 0 }, 7);
  const g = new EcgGenerator(s, 11);
  for (let i = 0; i < 24; i += 1) g.advance(0.25);
  const leads = g.twelveLead(2.5);
  assert.equal(Object.keys(leads).length, 12);
  for (const lead of LEADS) {
    assert.ok(leads[lead].length > 100);
    assert.ok(leads[lead].every(Number.isFinite));
  }
  const amp = (arr) => Math.max(...arr) - Math.min(...arr);
  assert.ok(amp(leads.V1) > 0.1 && amp(leads.V5) > 0.1);
  assert.ok(Math.min(...leads.aVR) < 0, 'aVR should be predominantly negative');
});

/* ----------------------------------------------------------------- ventilator */

import { defaultVent, ventDerived, ventAlarms, ventWaveforms, VENT_MODES } from './vent.js';

function vented(overrides = {}, patient = {}) {
  const s = createState({ ...healthy, compliance: 0.5, shunt: 0.18, ...patient }, 7);
  s.p.vent = { ...defaultVent(), tube: true, on: true, ...overrides };
  s.p.vent.d = ventDerived(s.p, s.p.vent);
  return s;
}

test('the ventilator does nothing until it is switched on', () => {
  const s = createState({ ...healthy, compliance: 0.5, shunt: 0.2 }, 7);
  s.p.vent = defaultVent();
  advance(s, 60);
  assert.equal(s.p.vent.on, false);
  assert.equal(s.p.vent.d, null);
  assert.equal(s.p.fio2, 0.21);
});

test('PEEP raises oxygenation and lowers blood pressure', () => {
  const low = vented({ peep: 3, fio2: 0.26 });
  const high = vented({ peep: 14, fio2: 0.26 });
  advance(low, 90);
  advance(high, 90);
  assert.ok(high.v.spo2 > low.v.spo2, `spo2 peep14 ${high.v.spo2} vs peep3 ${low.v.spo2}`);
  assert.ok(high.v.pao2 > low.v.pao2, `pao2 ${high.v.pao2} vs ${low.v.pao2}`);
  assert.ok(high.v.sbp < low.v.sbp, `sbp ${high.v.sbp} vs ${low.v.sbp}`);
  assert.ok(high.p.vent.d.pip > low.p.vent.d.pip, 'peak pressure should follow PEEP');
});

test('rate moves CO2 the way it should', () => {
  const slow = vented({ rate: 8, vt: 400 });
  const fast = vented({ rate: 24, vt: 400 });
  advance(slow, 240);
  advance(fast, 240);
  assert.ok(fast.v.paco2 < slow.v.paco2, `paco2 fast ${fast.v.paco2} vs slow ${slow.v.paco2}`);
  assert.ok(slow.v.ph < fast.v.ph, 'slower ventilation should be more acidotic');
});

test('FiO2 moves saturation', () => {
  const air = vented({ fio2: 0.21, peep: 8 });
  const rich = vented({ fio2: 0.9, peep: 8 });
  advance(air, 120);
  advance(rich, 120);
  assert.ok(rich.v.spo2 > air.v.spo2, `spo2 ${rich.v.spo2} vs ${air.v.spo2}`);
});

test('tidal volume moves the pressures and the minute volume', () => {
  const small = vented({ vt: 350, peep: 5 });
  const large = vented({ vt: 750, peep: 5 });
  advance(small, 30);
  advance(large, 30);
  assert.ok(large.p.vent.d.pip > small.p.vent.d.pip + 3, 'bigger tidal volume must raise peak pressure');
  assert.ok(large.p.vent.d.pplat > small.p.vent.d.pplat, 'plateau follows tidal volume over compliance');
  assert.ok(large.p.vent.d.ve > small.p.vent.d.ve, 'minute volume follows tidal volume');
  assert.ok(large.p.vent.d.mlPerKg > 8, 'and the mL/kg alarm threshold should be reachable');
});

test('a driving patient triggers breaths above the set rate in volume control', () => {
  const s = vented({ rate: 8, mode: 'ac-vc' }, { compliance: 0.45, shunt: 0.3 });
  s.p.paco2 = 65;
  s.p.hco3 = 22;
  advance(s, 60);
  assert.ok(s.p.vent.d.patientTriggered > 0, `patient triggered ${s.p.vent.d.patientTriggered}`);
  assert.ok(s.p.vent.d.patientWork > 0, 'patient effort should be visible');
  const alarms = ventAlarms(s.p.vent, s.p.vent.d, s.p);
  assert.ok(alarms.some((a) => /triggering/i.test(a.text)), 'dyssynchrony should be reported');
});

test('pressure support modes hand the work back to the patient', () => {
  const psv = vented({ mode: 'psv', ps: 14, rate: 4 }, { compliance: 0.5, shunt: 0.15 });
  const vc = vented({ mode: 'ac-vc', rate: 14 }, { compliance: 0.5, shunt: 0.15 });
  advance(psv, 20);
  advance(vc, 20);
  assert.ok(psv.p.vent.d.patientWork > 0.4, 'PSV leaves the work with the patient');
  assert.equal(psv.p.vent.d.rateEff, Math.round(psv.p.rr * 10) / 10, 'rate in PSV is the patient\'s own');
  // Pressure support is what the patient gets on top of their own effort:
  // take it away and the delivered volume falls.
  const noSupport = vented({ mode: 'psv', ps: 0, rate: 4 }, { compliance: 0.5, shunt: 0.15 });
  advance(noSupport, 20);
  assert.ok(psv.p.vent.d.vtEff > noSupport.p.vent.d.vtEff, 'pressure support must add volume');
});

test('alarms fire on real thresholds', () => {
  const noAirway = vented({ tube: false });
  assert.ok(ventAlarms(noAirway.p.vent, noAirway.p.vent.d, noAirway.p).some((a) => /airway/i.test(a.text)));

  const strained = vented({ vt: 850, peep: 12 }, { compliance: 0.15 });
  strained.p.vent.d = ventDerived(strained.p, strained.p.vent);
  const strainedAlarms = ventAlarms(strained.p.vent, strained.p.vent.d, strained.p);
  assert.ok(strainedAlarms.some((a) => /pressure/i.test(a.text)), 'high pressure should alarm');

  const starving = vented({ rate: 4, vt: 200 });
  starving.p.vent.d = ventDerived(starving.p, starving.p.vent);
  assert.ok(ventAlarms(starving.p.vent, starving.p.vent.d, starving.p).some((a) => /minute volume/i.test(a.text)));

  const apnoea = vented({ mode: 'cpap' }, { rr: 0 });
  apnoea.p.rr = 0;
  apnoea.p.vent.d = ventDerived(apnoea.p, apnoea.p.vent);
  assert.ok(ventAlarms(apnoea.p.vent, apnoea.p.vent.d, apnoea.p).some((a) => /apnoea/i.test(a.text)));
});

test('breath stacking raises auto-PEEP when the lung cannot empty', () => {
  const fast = vented({ rate: 30, ie: 1, peep: 6 }, { compliance: 0.4, airwayResistance: 3 });
  fast.p.vent.d = ventDerived(fast.p, fast.p.vent);
  assert.ok(fast.p.vent.d.autoPeep > 1, `autoPEEP ${fast.p.vent.d.autoPeep}`);
  assert.ok(fast.p.vent.d.pplat > fast.p.vent.peep + fast.p.vent.d.autoPeep - 0.5);
});

test('the traces are generated from the settings, not stored', () => {
  const s = vented({ vt: 450, rate: 12, peep: 6, fio2: 0.5 }, { compliance: 0.5 });
  s.p.vent.d = ventDerived(s.p, s.p.vent);
  const w = ventWaveforms(s.p.vent, s.p, s.p.vent.d, 6, 60, 0);
  assert.equal(w.pressure.length, 360);
  assert.ok(w.pressure.every(Number.isFinite) && w.flow.every(Number.isFinite) && w.volume.every(Number.isFinite));
  assert.ok(Math.max(...w.pressure) > 10, 'pressure trace should reach airway pressure');
  assert.ok(Math.max(...w.volume) > 300, 'volume trace should reach the tidal volume');
  assert.ok(Math.min(...w.flow) < 0, 'flow should reverse in expiration');
  // A different tidal volume must change the trace, not just the label.
  const bigger = vented({ vt: 750, rate: 12, peep: 6 }, { compliance: 0.5 });
  bigger.p.vent.d = ventDerived(bigger.p, bigger.p.vent);
  const w2 = ventWaveforms(bigger.p.vent, bigger.p, bigger.p.vent.d, 6, 60, 0);
  assert.ok(Math.max(...w2.volume) > Math.max(...w.volume) + 200);
  // Offset moves the phase.
  const w3 = ventWaveforms(s.p.vent, s.p, s.p.vent.d, 6, 60, 1.3);
  assert.notDeepEqual(w3.pressure.slice(0, 20), w.pressure.slice(0, 20));
});

test('every ventilator mode produces a coherent breath', () => {
  for (const mode of VENT_MODES) {
    const s = vented({ mode: mode.id, rate: 14, ps: 12 }, { compliance: 0.5, shunt: 0.15 });
    s.p.vent.d = ventDerived(s.p, s.p.vent);
    const d = s.p.vent.d;
    assert.ok(d.rateEff > 0, `${mode.id} rate`);
    assert.ok(d.vtEff > 60, `${mode.id} volume`);
    assert.ok(d.pip >= d.pplat - 0.5, `${mode.id} peak vs plateau`);
    assert.ok(d.ve > 0, `${mode.id} minute volume`);
    const w = ventWaveforms(s.p.vent, s.p, d, 6);
    assert.ok(w.pressure.some((v) => v > 1), `${mode.id} pressure trace`);
  }
});

/* ------------------------------------------------- bedside equipment + effects */

import { BEDSIDE_EFFECTS, hasEquipment, missingEquipment, applyBedsideEffect } from './effects.js';
import { equipmentButtons } from './bedside.js';

test('a procedure refuses to start without the equipment in hand', () => {
  assert.equal(hasEquipment({}, 'iv'), false);
  assert.deepEqual(missingEquipment({}, 'iv'), ['cannula-20']);
  assert.equal(hasEquipment({ 'cannula-20': true }, 'iv'), true);
  assert.equal(hasEquipment({ gloves: true }, 'suction'), false);
  assert.equal(hasEquipment({ suction: true }, 'suction'), true);
  // Oxygen accepts any one delivery device.
  assert.equal(hasEquipment({ rebreather: true }, 'oxygen'), true);
  // The tray only offers what was taken.
  assert.equal(equipmentButtons({}), '');
  assert.match(equipmentButtons({ 'cannula-20': true }), /data-bs-proc="iv"/);
  assert.doesNotMatch(equipmentButtons({ 'cannula-20': true }), /data-bs-proc="suction"/);
});

test('IV access changes the patient state', () => {
  const s = createState(healthy, 3);
  const res = applyBedsideEffect(s, 'iv');
  assert.equal(s.p.flags.ivAccess, true);
  assert.equal(res.equipment, 'iv');
  assert.match(res.record, /cannula/i);
});

test('oxygen devices deliver different fractions', () => {
  const low = createState(healthy, 4);
  const high = createState(healthy, 4);
  applyBedsideEffect(low, 'oxygen', { device: 'nasal', flow: 2 });
  applyBedsideEffect(high, 'oxygen', { device: 'rebreather', flow: 15 });
  assert.ok(high.p.fio2 > low.p.fio2, `fio2 ${high.p.fio2} vs ${low.p.fio2}`);
  assert.ok(low.p.fio2 >= 0.24 && low.p.fio2 <= 0.44);
  assert.equal(high.p.oxygenDevice, 'rebreather');
});

test('suction clears the shunt only when it is indicated and pre-oxygenated', () => {
  const s = createState({ ...healthy, shunt: 0.2, infection: 0.8 }, 5);
  const before = s.p.shunt;
  const beforeInfection = s.p.infection;
  applyBedsideEffect(s, 'suction', { indication: 'coarse-secretions', preoxygenated: true, seconds: 10 });
  assert.ok(s.p.shunt < before, `shunt ${s.p.shunt} vs ${before}`);
  assert.equal(s.p.infection, beforeInfection, 'suction does not treat the pneumonia');
  assert.equal(s.p.flags.secretionsCleared, true);
  assert.equal(s.p.hypoxiaPenalty, 0, 'a pre-oxygenated pass costs the patient nothing');
});

test('suction taken in the wrong order costs the patient something they can see', () => {
  // No indication: nothing is cleared and the airway is damaged.
  const a = createState({ ...healthy, shunt: 0.2, infection: 0.5 }, 6);
  const resistanceBefore = a.p.airwayResistance;
  applyBedsideEffect(a, 'suction', { indication: 'routine' });
  assert.ok(a.p.airwayResistance > resistanceBefore, 'a routine pass damages the airway');
  assert.ok(a.p.shunt >= 0.2, 'and clears nothing');

  // No pre-oxygenation: a desaturation that the engine decays over about 90 s.
  const b = createState({ ...healthy, shunt: 0.22, infection: 0.5, secretions: 0.6 }, 7);
  applyBedsideEffect(b, 'suction', { indication: 'falling-saturation', preoxygenated: false, seconds: 10 });
  assert.equal(b.p.hypoxiaPenalty, 1);
  const satBefore = b.v.spo2;
  for (let i = 0; i < 20; i++) step(b, 1);
  const satDipped = b.v.spo2;
  assert.ok(satDipped < satBefore - 2, `the saturation has to dip where the student can see it: ${satBefore} then ${satDipped}`);
  for (let i = 0; i < 150; i++) step(b, 1);
  assert.ok(b.p.hypoxiaPenalty < 0.02, 'the penalty decays within about two minutes');
  assert.ok(b.v.spo2 > satDipped, `and the saturation recovers: ${satDipped} then ${b.v.spo2}`);

  // A pass longer than fifteen seconds costs the patient even when pre-oxygenated.
  const c = createState({ ...healthy, shunt: 0.22, infection: 0.5, secretions: 0.6 }, 8);
  applyBedsideEffect(c, 'suction', { indication: 'coarse-secretions', preoxygenated: true, seconds: 25 });
  assert.ok(c.p.hypoxiaPenalty > 0, 'a 25-second pass is punished');
});

test('retained secretions keep the resistance and the shunt up until they are cleared', () => {
  const s = createState({ ...healthy, shunt: 0.12, infection: 0.3, secretions: 0.7 }, 9);
  step(s, 5);
  assert.ok(s.p.airwayResistance > 1.4, `resistance ${s.p.airwayResistance}`);
  assert.ok(s.p.shunt > 0.2, `shunt ${s.p.shunt}`);
  applyBedsideEffect(s, 'suction', { indication: 'coarse-secretions', preoxygenated: true, seconds: 10 });
  step(s, 5);
  assert.ok(s.p.secretions < 0.15, 'the secretions are gone');
  assert.ok(s.p.airwayResistance < 1.2, `resistance after ${s.p.airwayResistance}`);
});

test('catheterisation and wound dressing change what the nurse can measure', () => {
  const s = createState({ ...healthy, infection: 0.6 }, 6);
  applyBedsideEffect(s, 'catheter');
  assert.equal(s.p.flags.catheter, true);
  const before = s.p.infection;
  applyBedsideEffect(s, 'wound');
  assert.ok(s.p.infection < before, 'source control should slow the infection');
  assert.equal(s.p.flags.woundDressed, true);
});

test('the new bedside procedures are real step machines that reject unsafe choices', () => {
  for (const id of ['suction', 'catheterisation', 'wound-dressing']) {
    assert.ok(PROCEDURES[id], `${id} should exist`);
    assert.ok(PROCEDURES[id].steps.length >= 3, `${id} should have real steps`);
  }
  // Routine suction is not an indication.
  const suction = PROCEDURES.suction.steps[0];
  assert.equal(suction.accept('routine').ok, false);
  assert.equal(suction.accept('coarse-secretions').ok, true);
  // A 30 second pass is too long.
  const pass = PROCEDURES.suction.steps[2];
  assert.equal(pass.accept(30).ok, false);
  assert.equal(pass.accept(10).ok, true);
  // Alcohol in an open wound is wrong.
  assert.equal(PROCEDURES['wound-dressing'].steps[1].accept('alcohol').ok, false);
  assert.equal(PROCEDURES['wound-dressing'].steps[1].accept('saline').ok, true);
  // Over-inflating the catheter balloon is wrong.
  assert.equal(PROCEDURES.catheterisation.steps[3].accept('balloon-30').ok, false);
  assert.equal(PROCEDURES.catheterisation.steps[3].accept('balloon-10').ok, true);
});

/* ------------------------------------------------------ medication and labs */

import { FORMULARY, drugById, checkFiveRights, administer } from './meds.js';
import { labPanel, criticalResults, panelSummary } from './labs.js';

test('the five rights refuse a wrong drug, dose, route or a missing check', () => {
  const ceft = drugById('ceftriaxone');
  const good = { dose: 2, route: 'IV', patientIdentified: true, allergiesChecked: true, ivAccess: true, problem: 'pneumonia' };
  assert.equal(checkFiveRights(ceft, good).ok, true);

  // wrong drug for the problem
  const wrongDrug = checkFiveRights(ceft, { ...good, problem: 'asthma' });
  assert.equal(wrongDrug.ok, false);
  assert.ok(wrongDrug.problems.some((p) => /not indicated/i.test(p)));

  // dose out of range
  const wrongDose = checkFiveRights(ceft, { ...good, dose: 6 });
  assert.equal(wrongDose.ok, false);
  assert.ok(wrongDose.problems.some((p) => /outside the safe range/i.test(p)));

  // route the drug is not given by
  const wrongRoute = checkFiveRights(ceft, { ...good, route: 'PO' });
  assert.equal(wrongRoute.ok, false);
  assert.ok(wrongRoute.problems.some((p) => /Right route/i.test(p)));

  // IV drug with no access
  const noAccess = checkFiveRights(ceft, { ...good, ivAccess: false });
  assert.equal(noAccess.ok, false);
  assert.ok(noAccess.problems.some((p) => /no IV access/i.test(p)));

  // nothing given without the patient identified and allergies checked
  const unchecked = checkFiveRights(ceft, { ...good, patientIdentified: false, allergiesChecked: false });
  assert.equal(unchecked.ok, false);
  assert.ok(unchecked.problems.length >= 2);
});

test('drugs move the physiology in the direction they should', () => {
  const septic = () => createState({ ...healthy, infection: 0.8, sepsisDrive: 0.7, lactate: 4 }, 11);

  const withAntibiotic = septic();
  const beforeInfection = withAntibiotic.p.infection;
  administer(withAntibiotic, drugById('ceftriaxone'), 2);
  assert.ok(withAntibiotic.p.infection < beforeInfection, 'antibiotic must lower the source load');
  assert.ok(withAntibiotic.p.sepsisDrive < 0.7);

  const withFluid = septic();
  const beforeVol = withFluid.p.vol;
  administer(withFluid, drugById('fluid'), 500);
  assert.ok(withFluid.p.vol > beforeVol, 'fluid must raise preload');

  const wheezy = createState({ ...healthy, compliance: 0.4, airwayResistance: 2 }, 12);
  const beforeCompliance = wheezy.p.compliance;
  administer(wheezy, drugById('salbutamol'), 5);
  assert.ok(wheezy.p.compliance > beforeCompliance, 'salbutamol must improve compliance');

  const febrile = createState({ ...healthy, temp: 39.2 }, 13);
  administer(febrile, drugById('paracetamol'), 1);
  assert.ok(febrile.p.temp < 39.2, 'paracetamol must lower the temperature');
});

test('the lab panel comes from the engine and flags what is abnormal', () => {
  const sick = createState({ ...healthy, infection: 0.9, sepsisDrive: 0.8, lactate: 5, paco2: 58, hco3: 20 }, 14);
  advance(sick, 10);
  const panel = labPanel(sick);
  const byId = (id) => panel.find((r) => r.id === id);

  assert.ok(byId('lactate').value > 2, 'lactate should reflect the hypoperfusion');
  assert.equal(byId('lactate').flag, 'high');
  assert.ok(byId('wcc').value > 11, 'white cells should rise with infection');
  assert.ok(byId('crp').value > 5);
  assert.equal(byId('paco2').flag, 'high');
  assert.ok(criticalResults(panel).length >= 3);
  assert.match(panelSummary(panel), /Blood panel:/);
  for (const r of panel) {
    assert.ok(Number.isFinite(r.value), `${r.name} should be numeric`);
    assert.ok(typeof r.meaning === 'string' && r.meaning.length > 10, `${r.name} should explain itself`);
  }

  // A well patient should have far fewer abnormal results.
  const well = createState(healthy, 15);
  advance(well, 30);
  assert.ok(criticalResults(labPanel(well)).length < criticalResults(panel).length);
});

test('every case holds a plausible trajectory for ten minutes of doing nothing', () => {
  // A case must not drift into a state its own brief contradicts. This is the
  // guard that would have caught a post-op patient falling to 79/44 in ten
  // minutes: the universal infection ramp used to escalate any case to shock
  // regardless of how much infection that case actually carries.
  const bounds = {
    'surg-postop': { minSbp: 110, maxHr: 120, minSpo2: 90, minConsc: 0.9, why: 'a day-one post-op patient in pain stays stable and hypertensive-ish, not shocked' },
    'ward-uti': { minSbp: 75, maxHr: 160, minSpo2: 90, minConsc: 0.7, why: 'an untreated septic older patient deteriorates over ten minutes, but does not reach shock in that window' },
    'er-sepsis-pneumonia': { minSbp: 55, maxHr: 168, minSpo2: 85, minConsc: 0.5, why: 'the untreated septic ED case is designed to deteriorate, but stays inside a survivable teaching range' },
    'er-asthma': { minSbp: 100, maxHr: 130, minSpo2: 88, minConsc: 0.95, why: 'asthma without sepsis should not haemodynamically collapse' },
    'nicu-apnoea': { minSbp: 35, maxHr: 190, minSpo2: 92, minConsc: 0.9, why: 'the engine alone leaves her breathing on CPAP: the apnoea is a scripted beat in the case data, asserted by its own tests' },
    'ccu-fast-af': { minSbp: 110, maxHr: 110, minSpo2: 92, minConsc: 0.9, why: 'the engine alone leaves her in sinus rhythm: the change to fast AF is a scripted beat in the case data, asserted by its own test below' },
    'dialysis-hypotension': { minSbp: 100, maxHr: 100, minSpo2: 93, minConsc: 0.85, why: 'before the session starts nothing happens to her: the fall comes from ultrafiltration, which the trainee has to start, not from doing nothing' },
    'or-count': { minSbp: 100, maxHr: 110, minSpo2: 95, minConsc: 0.2, why: 'an anaesthetised patient stays stable: the danger in theatre is the swab, not the physiology' },
    'peds-asthma': { minSbp: 85, maxHr: 165, minSpo2: 78, minConsc: 0.6, why: 'a small child with untreated severe asthma tires over ten minutes: the saturation falls, the rate climbs and she gets drowsy, but the blood pressure holds' },
    'isolation-cdiff': { minSbp: 100, maxHr: 135, minSpo2: 92, minConsc: 0.8, why: 'a dehydrated older patient with C. difficile stays haemodynamically stable in ten minutes; the danger is the dehydration and the cross-infection, not a crash' },
    'icu-ventilated': { minSbp: 95, maxHr: 145, minSpo2: 80, minConsc: 0.2, why: 'a ventilated patient with retained secretions desaturates and becomes tachycardic over ten minutes, but is sedated and does not arrest' },
  };
  for (const sc of SCENARIOS) {
    const b = bounds[sc.id];
    assert.ok(b, `${sc.id} needs a trajectory bound in this test`);
    const state = createState(sc.patient.profile, 20261222, sc.id);
    advance(state, 600);
    const v = state.v;
    assert.ok(v.sbp >= b.minSbp, `${sc.id}: systolic ${Math.round(v.sbp)} fell below ${b.minSbp} after ten minutes - ${b.why}`);
    assert.ok(v.hr <= b.maxHr, `${sc.id}: heart rate ${Math.round(v.hr)} rose above ${b.maxHr} after ten minutes - ${b.why}`);
    assert.ok(v.spo2 >= b.minSpo2, `${sc.id}: saturation ${Math.round(v.spo2)} fell below ${b.minSpo2} after ten minutes`);
    assert.ok(state.p.consciousness >= b.minConsc, `${sc.id}: consciousness ${state.p.consciousness.toFixed(2)} fell below ${b.minConsc} after ten minutes`);
  }
});
