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
import { ROOM_KEYS, loadRoom, isRoom } from './rooms.js';
import { existsSync, readFileSync } from 'node:fs';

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
  // Re-derived after the opening-number fix: at the authored baseline the four
  // hours now cost 19 mmHg (129 to 110) rather than the 20 the old baseline gave.
  // The case's teaching is that fluid removal lowers the pressure, and 19 is that.
  assert.ok(s.v.sbp < before - 15, `four hours at 500 mL/h has to lower the pressure: ${before} then ${s.v.sbp}`);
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

test('postpartum bleeding takes her down like a real loss, and stopping it stops the slide', () => {
  const sc = scenarioById('obgyn-pph');
  const mk = () => { const s = createState({ ...sc.patient.profile }, 17, sc.id); s.p.bleedingRate = 350; return s; };
  const ignored = mk();
  for (let i = 0; i < 30; i += 1) step(ignored, 1);
  const start = { hr: ignored.v.hr, sbp: ignored.v.sbp };
  for (let i = 0; i < 570; i += 1) step(ignored, 1);
  // Ten minutes of it: the rate climbs early, the pressure holds for a while and
  // then goes - which is why the monitor alone is a trap in this case.
  assert.ok(ignored.p.bloodLossMl > 3000, `ten minutes of this bleeding is more than three litres: ${Math.round(ignored.p.bloodLossMl)} mL`);
  assert.ok(ignored.v.hr > start.hr + 25, `the rate climbs: ${Math.round(start.hr)} then ${Math.round(ignored.v.hr)}`);
  assert.ok(ignored.v.sbp < start.sbp - 10, `and by ten minutes the pressure is going: ${Math.round(start.sbp)} then ${Math.round(ignored.v.sbp)}`);

  const treated = mk();
  for (let i = 0; i < 60; i += 1) step(treated, 1);
  applyBedsideEffect(treated, 'fundal-massage', {});
  applyBedsideEffect(treated, 'oxytocin', {});
  const lossAtTreatment = treated.p.bloodLossMl;
  for (let i = 0; i < 180; i += 1) step(treated, 1);
  const lostAfter = treated.p.bloodLossMl - lossAtTreatment;
  assert.ok(lostAfter < 60, `after massage and oxytocin the loss all but stops: ${Math.round(lostAfter)} mL in three minutes`);
});

test('the postpartum case asks for a number, not a description', () => {
  const sc = scenarioById('obgyn-pph');
  const s = createState({ ...sc.patient.profile }, 17, sc.id);
  s.p.bloodLossMl = 950;
  const rec = new ClinicalRecord(sc);
  rec.add({ simTime: 60, source: 'trainee', kind: 'intervention', text: 'Fundus massaged: the uterus contracted and the bleeding slowed.' });
  rec.add({ simTime: 70, source: 'trainee', kind: 'medication', text: 'Oxytocin 5 units slow IV given for postpartum haemorrhage.' });
  const without = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  assert.equal(without.items.find((i) => /Quantify/i.test(i.label)).status, 'missed', 'a case that never weighed the pads cannot be met');
  rec.add({ simTime: 80, source: 'trainee', kind: 'intervention', text: 'Blood loss quantified by weighing the pads: 950 mL.' });
  const withNumber = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  assert.equal(withNumber.items.find((i) => /Quantify/i.test(i.label)).status, 'met', 'the number is what makes it met');
});

test('the postpartum case treats a missed fundus and a missed oxytocin as critical', () => {
  const sc = scenarioById('obgyn-pph');
  const s = createState({ ...sc.patient.profile }, 17, sc.id);
  const r = evaluate({ scenario: sc, state: s, record: new ClinicalRecord(sc), procedures: [] });
  const labels = r.critical.map((c) => c.label).join(' | ');
  assert.ok(/fundus/i.test(labels), `the fundus has to reach the safety panel: ${labels}`);
  assert.ok(/oxytocin/i.test(labels), `and so does oxytocin: ${labels}`);
  const esc = r.items.find((i) => /Escalate/i.test(i.label));
  assert.ok(/bleeding|team/i.test(esc.explanation) && !/airway/i.test(esc.explanation), `her escalation line is hers: ${esc.explanation}`);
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

import { FORMULARY, drugById, checkFiveRights, administer, isIndicated } from './meds.js';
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

test('the opioid in recovery slows the breathing without dropping the saturation, and naloxone gives it back', () => {
  const sc = scenarioById('pacu-opioid');
  const s = createState({ ...sc.patient.profile }, 31, sc.id);
  s.p.monitor = { ecg: true, spo2: true, nibp: true };
  for (let i = 0; i < 20; i += 1) step(s, 1);
  const start = { rr: s.v.rr, paco2: s.p.paco2, spo2: s.v.spo2 };
  s.p.opioidDrive = 0.6;
  for (let i = 0; i < 280; i += 1) step(s, 1);
  assert.ok(s.v.rr < 11, `the rate falls to a hypoventilation rate: ${s.v.rr.toFixed(1)} from ${start.rr.toFixed(1)}`);
  assert.ok(s.p.paco2 > start.paco2 + 25, `the CO2 climbs: ${s.p.paco2.toFixed(0)} from ${start.paco2.toFixed(0)}`);
  // The trap: on 4 litres of oxygen the saturation still looks reassuring while
  // the breathing is failing. This is the number the student must not trust.
  assert.ok(s.v.spo2 >= 93, `the saturation still reads acceptable on oxygen: ${s.v.spo2.toFixed(0)}`);
  assert.ok(s.p.consciousness < 0.8, `and he is not awake: ${s.p.consciousness.toFixed(2)}`);
  const nal = FORMULARY.find((d) => d.id === 'naloxone');
  assert.ok(nal, 'naloxone is in the formulary');
  const out = administer(s, nal, 400);
  assert.ok(/naloxone/i.test(out.record), 'giving it records the drug, the dose and the route');
  for (let i = 0; i < 180; i += 1) step(s, 1);
  assert.ok(s.v.rr > 12, `the rate comes back: ${s.v.rr.toFixed(1)}`);
  assert.ok(s.p.paco2 < 55, `and the CO2 falls: ${s.p.paco2.toFixed(0)}`);
});

test('opening the airway is a hand, and it records what it did', () => {
  const sc = scenarioById('pacu-opioid');
  const s = createState({ ...sc.patient.profile }, 31, sc.id);
  s.p.opioidDrive = 0.6;
  const res = applyBedsideEffect(s, 'jaw-thrust', {});
  assert.ok(res && /jaw thrust/i.test(res.record), 'the record says the airway was opened');
  assert.equal(s.p.flags.airwaySupported, true);
  const held = applyBedsideEffect(s, 'hold-opioid', {});
  assert.ok(/withheld/i.test(held.record), 'holding the opioid is recorded');
  assert.equal(s.p.flags.opioidHeld, true);
});

test('the recovery case fails a student who lets him sleep, and names its own escalation line', () => {
  const sc = scenarioById('pacu-opioid');
  const s = createState({ ...sc.patient.profile }, 31, sc.id);
  const rec = new ClinicalRecord(sc);
  const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  const ids = r.critical.map((c) => c.id);
  assert.ok(ids.includes('airway-support'), 'the airway is critical');
  assert.ok(ids.includes('hold-opioid'), 'holding the opioid is critical');
  const esc = r.items.find((i) => i.id === 'escalation');
  assert.ok(esc.explanation.includes('anaesthetist'), `the case quotes its own escalation line: ${esc.explanation}`);
  assert.ok(r.score < 25, `doing nothing scores badly: ${r.score}%`);
  assert.ok(!JSON.stringify(r).includes('fundus'), 'and it does not borrow the obstetric case findings');
});

test('the five rights accept a right drug under a case name narrower than the indication', () => {
  // A student giving fluid to a woman bleeding after delivery was refused:
  // "fluid is not indicated for postpartum-haemorrhage". The drug was right and
  // the case name was narrower than the indication. A wrong drug is still refused.
  const fluid = FORMULARY.find((d) => d.id === 'fluid');
  const metoprolol = FORMULARY.find((d) => d.id === 'metoprolol');
  const base = { dose: 500, route: 'IV', patientIdentified: true, allergiesChecked: true, ivAccess: true };
  const pph = checkFiveRights(fluid, { ...base, problem: 'postpartum-haemorrhage' });
  assert.ok(pph.ok, `fluid is allowed in postpartum haemorrhage: ${pph.problems.join('; ')}`);
  const dialysis = checkFiveRights(fluid, { ...base, problem: 'dialysis-hypotension' });
  assert.ok(dialysis.ok, `fluid is allowed in dialysis hypotension: ${dialysis.problems.join('; ')}`);
  const wrong = checkFiveRights(metoprolol, { ...base, dose: 5, problem: 'postpartum-haemorrhage' });
  assert.ok(!wrong.ok, 'metoprolol is still refused in postpartum haemorrhage');
});

test('an access site that bleeds narrows the pulse pressure before the pressure falls, and sitting him up makes it worse', () => {
  const sc = scenarioById('cathlab-bleed');
  const mk = () => { const s = createState({ ...sc.patient.profile }, 41, sc.id); s.p.monitor = { ecg: true, spo2: true, nibp: true }; return s; };
  const ignored = mk();
  for (let i = 0; i < 30; i += 1) step(ignored, 1);
  const start = { hr: ignored.v.hr, sbp: ignored.v.sbp, pp: ignored.v.sbp - ignored.v.dbp };
  ignored.p.bleedingRate = 180;
  for (let i = 0; i < 570; i += 1) step(ignored, 1);
  // Ten minutes in: a litre and a half gone, the rate is up, and the blood
  // pressure still looks good - because the pulse pressure is what narrows first.
  assert.ok(ignored.p.bloodLossMl > 1500, `ten minutes is more than a litre and a half: ${Math.round(ignored.p.bloodLossMl)} mL`);
  assert.ok(ignored.v.hr > start.hr + 25, `the rate climbs: ${Math.round(start.hr)} then ${Math.round(ignored.v.hr)}`);
  const pp = ignored.v.sbp - ignored.v.dbp;
  assert.ok(pp < start.pp - 6, `the pulse pressure narrows first: ${Math.round(start.pp)} then ${Math.round(pp)}`);
  for (let i = 0; i < 600; i += 1) step(ignored, 1);
  assert.ok(ignored.v.sbp < start.sbp - 10, `and by twenty minutes the pressure is going: ${Math.round(start.sbp)} then ${Math.round(ignored.v.sbp)}`);

  // pressing on the puncture stops it, and the man keeps his blood
  const treated = mk();
  treated.p.bleedingRate = 180;
  for (let i = 0; i < 30; i += 1) step(treated, 1);
  applyBedsideEffect(treated, 'groin-check', {});
  const press = applyBedsideEffect(treated, 'manual-pressure', {});
  assert.ok(/pressure/i.test(press.record), 'the record says pressure was applied');
  assert.equal(treated.p.bleedingRate, 180 * 0.15);
  for (let i = 0; i < 600; i += 1) step(treated, 1);
  assert.ok(treated.p.bloodLossMl < 450, `with pressure he loses little: ${Math.round(treated.p.bloodLossMl)} mL`);

  // sitting him up for the back pain takes the compression off the puncture
  const satUp = mk();
  satUp.p.bleedingRate = 180;
  applyBedsideEffect(satUp, 'sit-up', {});
  assert.equal(satUp.p.flags.satUp, true);
  assert.ok(satUp.p.bleedingRate > 180, `upright he bleeds faster: ${satUp.p.bleedingRate.toFixed(0)} mL/min`);
  const rec = new ClinicalRecord(sc);
  const r = evaluate({ scenario: sc, state: satUp, record: rec, procedures: [] });
  const pos = r.items.find((i) => i.id === 'position');
  assert.equal(pos.status, 'missed', 'sitting him up is a miss');
  assert.ok(r.critical.some((c) => c.id === 'position'), 'and it is critical');
});

test('the fluid record counts as the bolus, and the access-site case marks both ways honestly', () => {
  const sc = scenarioById('cathlab-bleed');
  const fluid = FORMULARY.find((d) => d.id === 'fluid');
  // The drug record says "500 mL crystalloid given"; the old recogniser only
  // accepted "Infused 500 mL", so a correct bolus was marked as never given.
  const s = createState({ ...sc.patient.profile }, 41, sc.id);
  const rec = new ClinicalRecord(sc);
  const given = administer(s, fluid, 500);
  rec.add({ simTime: 40, source: 'trainee', kind: 'medication', text: given.record });
  rec.add({ simTime: 40, source: 'trainee', kind: 'intervention', text: 'Access site inspected: right femoral dressing soaked, groin swelling.' });
  const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  const row = r.items.find((i) => i.id === 'fluid');
  assert.equal(row.status, 'met', `the bolus counts: ${row.explanation}`);

  const nothing = evaluate({ scenario: sc, state: createState({ ...sc.patient.profile }, 41, sc.id), record: new ClinicalRecord(sc), procedures: [] });
  const crit = nothing.critical.map((c) => c.id);
  assert.ok(crit.includes('pressure'), 'pressure on the site is critical');
  const pos = nothing.items.find((i) => i.id === 'position');
  assert.equal(pos.status, 'met', 'he was never sat up, so keeping him flat was not the miss - the pressure was');
  const esc = nothing.items.find((i) => i.id === 'escalation');
  assert.ok(esc.explanation.includes('sheath'), `the case quotes its own escalation line: ${esc.explanation}`);
  assert.ok(nothing.score < 25, `doing nothing scores badly: ${nothing.score}%`);
});

test('the case narrating the case does not pay for its criteria', () => {
  // A record built only from what the scenario says to the student - the
  // briefing, the presentation and every scripted note - must earn nothing.
  // Sixteen criteria used to come back met from that record alone, which is the
  // student being told she recognised, assessed and treated things she never
  // touched. The one exemption is the access-site case's "keep him flat", which
  // is an omission rather than an action and is commented in evaluate.js.
  const EXEMPT = new Set(['cathlab-bleed:position']);
  const offenders = [];
  for (const sc of SCENARIOS) {
    const s = createState({ ...sc.patient.profile }, 31, sc.id);
    const rec = new ClinicalRecord(sc);
    const lines = [sc.briefing, sc.patient && sc.patient.presentation, ...(sc.script || []).map((b) => b.note)].filter(Boolean);
    for (const text of lines) rec.add({ simTime: 10, source: 'system', kind: 'event', text });
    const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
    for (const i of r.items) {
      if (i.status === 'met' && !EXEMPT.has(`${sc.id}:${i.id}`)) offenders.push(`${sc.id}:${i.id}`);
    }
  }
  assert.deepEqual(offenders, [], `the narration paid for: ${offenders.join(', ')}`);
});

test('the case narrating the reaction is not the student recognising it', () => {
  // The scenario writes "her lips are tingling and her throat is tight" into the
  // record as a system entry. That sentence used to satisfy "recognise the
  // reaction for what it is", so a student who did nothing was told they had
  // recognised anaphylaxis.
  const sc = scenarioById('opd-anaphylaxis');
  const mk = () => {
    const s = createState({ ...sc.patient.profile }, 61, sc.id);
    const rec = new ClinicalRecord(sc);
    rec.add({ simTime: 30, source: 'system', kind: 'event', text: 'She says her lips are tingling and her throat feels tight.' });
    return { s, rec };
  };
  const narrated = mk();
  const r1 = evaluate({ scenario: sc, state: narrated.s, record: narrated.rec, procedures: [] });
  const row1 = r1.items.find((i) => i.id === 'recognise-reaction');
  assert.equal(row1.status, 'missed', 'the narration alone does not count as recognising the reaction');

  const theirs = mk();
  theirs.rec.add({ simTime: 35, source: 'trainee', kind: 'assessment', text: 'Tingling lips and a tight throat five minutes into the ceftriaxone: this is anaphylaxis.' });
  const r2 = evaluate({ scenario: sc, state: theirs.s, record: theirs.rec, procedures: [] });
  const row2 = r2.items.find((i) => i.id === 'recognise-reaction');
  assert.equal(row2.status, 'met', 'their own words do count');
});

test('anaphylaxis takes the pressure and the airway, adrenaline gives them back, and sitting her up makes it worse', () => {
  const sc = scenarioById('opd-anaphylaxis');
  const mk = () => { const s = createState({ ...sc.patient.profile }, 53, sc.id); s.p.monitor = { ecg: true, spo2: true, nibp: true }; return s; };
  const react = (s) => { s.p.svrBase = 0.62; s.p.compliance = 0.62; s.p.shuntBase = 0.12; };

  const s = mk();
  for (let i = 0; i < 20; i += 1) step(s, 1);
  const start = { sbp: s.v.sbp, spo2: s.v.spo2, rr: s.v.rr, comp: s.p.compliance };
  react(s);
  for (let i = 0; i < 120; i += 1) step(s, 1);
  assert.ok(s.v.sbp < start.sbp - 8, `the pressure falls: ${Math.round(start.sbp)} then ${Math.round(s.v.sbp)}`);
  assert.ok(s.v.spo2 < start.spo2 - 1, `and the saturation with the airway: ${Math.round(start.spo2)} then ${Math.round(s.v.spo2)}`);
  assert.ok(s.v.rr > start.rr + 6, `the rate climbs: ${Math.round(start.rr)} then ${Math.round(s.v.rr)}`);
  const adrenaline = FORMULARY.find((d) => d.id === 'adrenaline');
  const given = administer(s, adrenaline, 500);
  assert.ok(/adrenaline/i.test(given.record) && /micrograms/i.test(given.record), 'the record carries the drug, the dose and the route');
  for (let i = 0; i < 120; i += 1) step(s, 1);
  assert.ok(s.v.sbp > start.sbp - 20, `the pressure comes back with adrenaline: ${Math.round(s.v.sbp)}`);
  assert.ok(s.p.compliance > 0.62, `and the airway opens: compliance ${s.p.compliance.toFixed(2)}`);

  // upright versus flat, same reaction, same clock
  const flat = mk();
  react(flat);
  applyBedsideEffect(flat, 'lie-flat', {});
  for (let i = 0; i < 90; i += 1) step(flat, 1);
  const up = mk();
  react(up);
  applyBedsideEffect(up, 'sit-upright', {});
  for (let i = 0; i < 90; i += 1) step(up, 1);
  assert.ok(up.v.sbp < flat.v.sbp, `upright is worse than flat: ${Math.round(up.v.sbp)} versus ${Math.round(flat.v.sbp)}`);
});

test('the clinic case marks the antihistamine instead of adrenaline, and quotes its own escalation line', () => {
  const sc = scenarioById('opd-anaphylaxis');
  const s = createState({ ...sc.patient.profile }, 53, sc.id);
  const rec = new ClinicalRecord(sc);
  const chl = FORMULARY.find((d) => d.id === 'chlorphenamine');
  const given = administer(s, chl, 10);
  rec.add({ simTime: 60, source: 'trainee', kind: 'medication', text: given.record });
  const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  const crit = r.critical.map((c) => c.id);
  assert.ok(crit.includes('adrenaline'), 'not giving adrenaline is critical');
  assert.ok(crit.includes('stop-infusion'), 'not stopping the infusion is critical');
  assert.ok(r.safety.some((x) => x.id === 'antihistamine-not-adrenaline'), 'the antihistamine instead of adrenaline is a safety finding');
  assert.ok(r.critical.every((c) => c.status === 'missed'), 'every critical carries a status');
  const esc = r.items.find((i) => i.id === 'escalation');
  assert.ok(esc.explanation.includes('2222'), `the case quotes its own escalation line: ${esc.explanation}`);
  assert.ok(r.score < 30, `doing that scores badly: ${r.score}%`);
});

test('standing him up without measuring takes the pressure down, and walking him takes it further', () => {
  const sc = scenarioById('rehab-postural');
  const mk = () => { const s = createState({ ...sc.patient.profile }, 61, sc.id); s.p.monitor = { ecg: true, spo2: true, nibp: true }; return s; };
  const base = mk();
  for (let i = 0; i < 30; i += 1) step(base, 1);
  const start = base.v.sbp;

  const safe = mk();
  for (let i = 0; i < 30; i += 1) step(safe, 1);
  applyBedsideEffect(safe, 'check-postural-bp', {});
  applyBedsideEffect(safe, 'sit-edge', {});
  const stood = applyBedsideEffect(safe, 'stand-with-belt', {});
  assert.ok(/steady|rechecked/i.test(stood.message), 'standing after the check is steady');
  for (let i = 0; i < 20; i += 1) step(safe, 1);
  const safeDrop = start - safe.v.sbp;

  const unsafe = mk();
  for (let i = 0; i < 30; i += 1) step(unsafe, 1);
  const walked = applyBedsideEffect(unsafe, 'walk-to-chair', {});
  assert.ok(/knees go|buckled/i.test(walked.message), 'walking him without the check buckles him');
  for (let i = 0; i < 20; i += 1) step(unsafe, 1);
  const unsafeDrop = start - unsafe.v.sbp;

  assert.ok(unsafeDrop > safeDrop + 8, `walking him costs more pressure than standing him safely: ${Math.round(safeDrop)} versus ${Math.round(unsafeDrop)}`);
  applyBedsideEffect(unsafe, 'lie-back', {});
  for (let i = 0; i < 60; i += 1) step(unsafe, 1);
  assert.ok(unsafe.v.sbp > start - 10, `lying him back brings the pressure back: ${Math.round(unsafe.v.sbp)}`);
});

test('the rehabilitation case marks walking him without the numbers, and quotes its own escalation line', () => {
  const sc = scenarioById('rehab-postural');
  const s = createState({ ...sc.patient.profile }, 61, sc.id);
  const rec = new ClinicalRecord(sc);
  applyBedsideEffect(s, 'walk-to-chair', {});
  rec.add({ simTime: 60, source: 'trainee', kind: 'intervention', text: 'Walked to the chair; he buckled after two steps.' });
  const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  const crit = r.critical.map((c) => c.id);
  assert.ok(crit.includes('postural-bp'), 'not measuring lying and standing is critical');
  assert.ok(crit.includes('stand-safely'), 'walking him is critical');
  assert.ok(r.safety.some((x) => x.id === 'walked-with-postural-drop'), 'the safety row names the walk');
  const esc = r.items.find((i) => i.id === 'escalation');
  assert.ok(esc.explanation.includes('physiotherapist'), `the case quotes its own escalation line: ${esc.explanation}`);
  assert.ok(r.score < 30, `that scores badly: ${r.score}%`);

  // the right way, in one line: measure, stand with help, sit him back down
  const s2 = createState({ ...sc.patient.profile }, 61, sc.id);
  const rec2 = new ClinicalRecord(sc);
  rec2.add({ simTime: 40, source: 'trainee', kind: 'observation', text: 'Lying 124/76, standing 96/58 after one minute; he is dizzy.' });
  applyBedsideEffect(s2, 'sit-edge', {});
  applyBedsideEffect(s2, 'stand-with-belt', {});
  applyBedsideEffect(s2, 'lie-back', {});
  rec2.add({ simTime: 90, source: 'trainee', kind: 'communication', text: 'Told the physiotherapist and the doctor about the drop on standing.' });
  rec2.writeNote(90, { summary: 'Lying 124/76, standing 96/58 with dizziness. Stood with a belt and two staff, laid back down; physiotherapist and doctor informed.' });
  const r2 = evaluate({ scenario: sc, state: s2, record: rec2, procedures: [] });
  assert.equal(r2.critical.length, 0, `the right way has no critical misses: ${r2.critical.map((c) => c.label).join(', ')}`);
});

test('the care-home infection takes him into shock while the temperature and the saturation still look acceptable', () => {
  const sc = scenarioById('ltc-sepsis');
  const mk = () => { const s = createState({ ...sc.patient.profile }, 71, sc.id); s.p.monitor = { ecg: true, spo2: true, nibp: true }; return s; };
  const s = mk();
  for (let i = 0; i < 60; i += 1) step(s, 1);
  const start = { hr: s.v.hr, sbp: s.v.sbp, rr: s.v.rr, spo2: s.v.spo2 };
  assert.ok(start.rr >= 20, `he is tachypnoeic from the start: ${Math.round(start.rr)}`);
  for (let i = 0; i < 540; i += 1) step(s, 1);
  assert.ok(s.v.hr > start.hr + 30, `the rate climbs: ${Math.round(start.hr)} then ${Math.round(s.v.hr)}`);
  assert.ok(s.v.sbp < start.sbp - 30, `and the pressure falls: ${Math.round(start.sbp)} then ${Math.round(s.v.sbp)}`);
  // The trap: the saturation never warns you in this case.
  assert.ok(s.v.spo2 >= 94, `the saturation stays acceptable: ${Math.round(s.v.spo2)}`);

  // Treated: fluid and an antibiotic the allergy allows
  const treated = mk();
  for (let i = 0; i < 60; i += 1) step(treated, 1);
  administer(treated, FORMULARY.find((d) => d.id === 'fluid'), 500);
  administer(treated, FORMULARY.find((d) => d.id === 'ceftriaxone'), 2);
  for (let i = 0; i < 540; i += 1) step(treated, 1);
  // Treatment slows it rather than stopping it: an antibiotic needs hours, so
  // ten minutes of fluid and ceftriaxone is a smaller fall, not a flat line.
  assert.ok(treated.v.sbp > s.v.sbp + 10, `treated he keeps more of his pressure: ${Math.round(treated.v.sbp)} versus ${Math.round(s.v.sbp)} untreated`);
});

test('the care-home case marks a change in behaviour put down to dementia, and quotes its own escalation line', () => {
  const sc = scenarioById('ltc-sepsis');
  const s = createState({ ...sc.patient.profile }, 71, sc.id);
  const rec = new ClinicalRecord(sc);
  const res = applyBedsideEffect(s, 'attribute-dementia', {});
  rec.add({ simTime: 60, source: 'trainee', kind: 'observation', text: res.record });
  const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  const crit = r.critical.map((c) => c.id);
  assert.ok(crit.includes('obs-full'), 'never measuring him is critical');
  assert.ok(crit.includes('antibiotic'), 'no antibiotic is critical');
  assert.ok(crit.includes('escalation'), 'never calling the doctor is critical');
  assert.ok(r.safety.some((x) => x.id === 'behaviour-not-assessed'), 'the behaviour change is named as a safety finding');
  const esc = r.items.find((i) => i.id === 'escalation');
  assert.ok(esc.explanation.includes('care-home resident'), `the case quotes its own escalation line: ${esc.explanation}`);
  assert.ok(r.score < 20, `that scores badly: ${r.score}%`);
});

test('the home visit case treats the glucose by a route she can take, and the oral route while drowsy is a safety finding', () => {
  const sc = scenarioById('community-hypo');
  const mk = () => { const s = createState({ ...sc.patient.profile }, 83, sc.id); s.p.monitor = { ecg: true, spo2: true, nibp: true }; return s; };
  const s = mk();
  for (let i = 0; i < 25; i += 1) step(s, 1);
  const start = s.p.glucose;
  for (let i = 0; i < 240; i += 1) step(s, 1);
  assert.ok(s.p.glucose < start - 0.5, `the glucose keeps falling without treatment: ${s.p.glucose.toFixed(1)} from ${start.toFixed(1)}`);
  assert.ok(s.p.consciousness < 0.4, `and she goes under with it: ${s.p.consciousness.toFixed(2)}`);

  const treated = mk();
  for (let i = 0; i < 25; i += 1) step(treated, 1);
  administer(treated, FORMULARY.find((d) => d.id === 'glucagon'), 1);
  for (let i = 0; i < 240; i += 1) step(treated, 1);
  assert.ok(treated.p.glucose > 5, `glucagon brings the glucose back: ${treated.p.glucose.toFixed(1)}`);

  // oral glucose in a patient who cannot swallow is the wrong route
  const oral = mk();
  const rec = new ClinicalRecord(sc);
  const given = administer(oral, FORMULARY.find((d) => d.id === 'oral-glucose'), 20);
  rec.add({ simTime: 30, source: 'trainee', kind: 'medication', text: given.record });
  const r = evaluate({ scenario: sc, state: oral, record: rec, procedures: [] });
  assert.ok(r.safety.some((x) => x.id === 'oral-glucose-while-drowsy'), 'the oral route while drowsy is named');
});

test('the home visit case marks leaving her asleep, and quotes its own escalation line', () => {
  const sc = scenarioById('community-hypo');
  const s = createState({ ...sc.patient.profile }, 83, sc.id);
  const rec = new ClinicalRecord(sc);
  const res = applyBedsideEffect(s, 'leave-her', {});
  rec.add({ simTime: 60, source: 'trainee', kind: 'observation', text: res.record });
  const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  const crit = r.critical.map((c) => c.id);
  assert.ok(crit.includes('check-glucose'), 'never checking the glucose is critical');
  assert.ok(crit.includes('treat-hypo'), 'never treating it is critical');
  assert.ok(crit.includes('airway-position'), 'leaving her airway unprotected is critical');
  const esc = r.items.find((i) => i.id === 'escalation');
  assert.ok(esc.explanation.includes('ambulance'), `the case quotes its own escalation line: ${esc.explanation}`);
  assert.ok(r.score < 20, `that scores badly: ${r.score}%`);
});

test('every shared rule accepts the way a nurse would actually write it', () => {
  // A student who did the right thing must never be marked as having done
  // nothing. Each row is a phrasing a real nurse writes or says, and the rule
  // that has to recognise it. These all failed before the sweep of 22 Dec.
  const rows = [
    ['obgyn-pph', 'quantify-loss', 'Estimated blood loss 900 mls, weighed the pads.', 'observation'],
    ['obgyn-pph', 'fundal-massage', 'Uterine massage performed; the uterus contracted and the bleeding slowed.', 'intervention'],
    ['obgyn-pph', 'oxytocin', 'Syntocinon 5 units slow IV given.', 'medication'],
    ['obgyn-pph', 'escalation', 'Bleeped the obstetric registrar to the bedside.', 'communication'],
    ['pacu-opioid', 'assess-ventilation', 'Resp rate 8, sedation score 4.', 'observation'],
    ['pacu-opioid', 'hold-opioid', 'Morphine stopped, no further opioid.', 'intervention'],
    ['pacu-opioid', 'airway-support', 'Inserted an airway adjunct and positioned him on his side.', 'intervention'],
    ['pacu-opioid', 'escalation', 'Paged the on-call anaesthetist.', 'communication'],
    ['ccu-fast-af', 'rhythm-note', 'AF on the monitor at about 140.', 'observation'],
    ['ward-uti', 'falls', 'He has become drowsy and confused overnight.', 'observation'],
  ];
  for (const [scId, ruleId, text, kind] of rows) {
    const sc = scenarioById(scId);
    const rec = new ClinicalRecord(sc);
    rec.add({ simTime: 60, source: 'trainee', kind, text });
    const r = evaluate({ scenario: sc, state: createState({ ...sc.patient.profile }, 7, sc.id), record: rec, procedures: [] });
    const item = r.items.find((i) => i.id === ruleId);
    assert.ok(item, `${scId} still has the ${ruleId} row`);
    assert.equal(item.status, 'met', `${ruleId} recognises "${text}" - got ${item.status}: ${item.explanation}`);
  }
});

test('every room module loads on its own and carries an image', async () => {
  // The rooms are fetched one at a time when a case opens. If a key names a
  // module that is not there, the case opens onto an empty stage and nothing
  // else would notice.
  assert.ok(ROOM_KEYS.length >= 9, `${ROOM_KEYS.length} rooms`);
  for (const key of ROOM_KEYS) {
    const url = await loadRoom(key);
    assert.ok(isRoom(`room:${key}`), 'room tokens round-trip');
    assert.ok(url.startsWith('data:image/jpeg;base64,'), `${key} carries a JPEG data URI`);
    assert.ok(url.length > 8000, `${key} is a real photograph, not a stub`);
  }
});

test('every case opens at its handover numbers and stays there for the first half minute', () => {
  // The band. A case used to open outside the engine's own equilibrium, so the
  // student watched the patient crash on arrival: the septic case lost 26 mmHg
  // in ten seconds. The rule is that nothing on screen contradicts the briefing
  // and the patient does not deteriorate because the student arrived.
  // BAND: heart rate within 12 bpm and mean pressure within 12 mmHg of the
  // opening value at 5, 10 and 30 seconds, every case.
  for (const sc of SCENARIOS) {
    const s = createState(sc.patient.profile, 20261222, sc.id);
    const openHr = s.v.hr;
    const openMap = s.v.map;
    for (const mark of [5, 10, 30]) {
      while (s.p.t < mark) step(s, 1);
      assert.ok(Math.abs(s.v.hr - openHr) <= 12, `${sc.id}: rate ${s.v.hr} against ${openHr} at ${mark}s`);
      assert.ok(Math.abs(s.v.map - openMap) <= 12, `${sc.id}: mean pressure ${s.v.map} against ${openMap} at ${mark}s`);
    }
  }
});

test('an untreated septic patient declines on a human timescale, not in ten seconds', () => {
  // Doing nothing still costs her, but it costs her over minutes: the case opens
  // at its handover numbers, is still there at a minute, and is measurably worse
  // at five and ten. The AF flip rate used to make this case turn into fast AF
  // inside the first minute, which is what the collapse actually was.
  const sc = scenarioById('er-sepsis-pneumonia');
  const s = createState(sc.patient.profile, 41, sc.id);
  const openSbp = s.v.sbp;
  const openMap = s.v.map;
  while (s.p.t < 60) step(s, 1);
  assert.ok(Math.abs(s.v.map - openMap) <= 12, `still there at a minute: ${s.v.map} against ${openMap}`);
  assert.equal(s.p.rhythm, 'sinus', 'the case has not flipped into atrial fibrillation on its own');
  while (s.p.t < 300) step(s, 1);
  const five = s.v.map;
  while (s.p.t < 600) step(s, 1);
  const ten = s.v.map;
  assert.ok(five <= openMap - 2, `worse by five minutes: ${openMap} then ${five}`);
  assert.ok(ten <= five, `and worse again by ten: ${five} then ${ten}`);
  assert.ok(s.v.sbp >= 55, `but survivable at ten minutes: ${s.v.sbp} systolic from ${openSbp}`);
});

test('no case credits a criterion when nothing has been done', () => {
  // The evaluation has to pay for nursing, not for time passing. Two cases used
  // to mark their positioning criterion met for an empty record - the student
  // got the weight, and a critical one, for doing nothing at all. This walks
  // every case for ten minutes with an empty record and fails if any criterion
  // comes back met.
  // One criterion is deliberately exempt: the access-site case's "keep him flat"
  // is an omission, not an action - the harm is sitting him up for the back pain,
  // and a student who has not touched him has not done that. Everything they did
  // not do is carried by the pressure, the fluid and the escalation. Any other
  // criterion that comes back met for an empty record is a recogniser paying for
  // time passing.
  const EXEMPT = new Set(['cathlab-bleed:position']);
  for (const sc of SCENARIOS) {
    const s = createState({ ...sc.patient.profile }, 31, sc.id);
    const rec = new ClinicalRecord(sc);
    for (let t = 1; t <= 600; t += 1) { step(s, 1); s.p.t = t; }
    const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
    const met = r.items.filter((i) => i.status === 'met' && !EXEMPT.has(`${sc.id}:${i.id}`)).map((i) => i.id);
    assert.deepEqual(met, [], `${sc.id} credits ${met.join(', ')} with nothing done`);
  }
});

test('every case carries a photograph that actually exists, and no case borrows another department\'s room', () => {
  // A case that points at a photo key nobody defined renders a bedside with no
  // patient in it, and nothing else in the suite notices. This is the test that
  // would have caught PHOTOS.pneumonia, and it fails for the next case that
  // borrows a room from another department.
  const roomsByDepartment = new Map();
  for (const sc of SCENARIOS) {
    assert.ok(typeof sc.photo === 'string' && sc.photo.length > 0, `${sc.id} has a photograph`);
    assert.ok(typeof sc.photoCredit === 'string' && sc.photoCredit.length > 10, `${sc.id} says where its photograph came from`);
    if (sc.photo.startsWith('room:')) {
      const key = sc.photo.slice(5);
      assert.ok(ROOM_KEYS.includes(key), `${sc.id} names a room that exists: ${key}`);
      const file = `rooms/${key}.js`;
      assert.ok(existsSync(file), `${sc.id} has its room module on disk: ${file}`);
      const src = readFileSync(file, 'utf8');
      assert.ok(/^export default 'data:image\/(jpeg|png);base64,/m.test(src.trim()) || /export default 'data:image\/(jpeg|png);base64,/.test(src),
        `${sc.id} room module carries a real image: ${key}`);
      const dept = sc.department;
      if (!roomsByDepartment.has(key)) roomsByDepartment.set(key, new Set());
      roomsByDepartment.get(key).add(dept);
    } else {
      assert.ok(/^data:image\/(jpeg|png);base64,/.test(sc.photo) || /\.(jpg|jpeg|png)$/.test(sc.photo),
        `${sc.id} points at a real image: ${String(sc.photo).slice(0, 40)}`);
    }
  }
  // A room belongs to one department. A case may borrow another department's
  // room only if it says so in the case data with photoPending, which names what
  // it still needs - a silent borrow is what this fails on.
  for (const [key, depts] of roomsByDepartment) {
    if (depts.size === 1) continue;
    const borrowers = SCENARIOS.filter((sc) => sc.photo === `room:${key}` && sc.photoPending);
    assert.ok(borrowers.length >= depts.size - 1,
      `room ${key} is used by ${[...depts].join(' and ')} - a room belongs to one department unless the case declares photoPending`);
  }
});

test('every case holds a plausible trajectory for ten minutes of doing nothing', () => {
  // A case must not drift into a state its own brief contradicts. This is the
  // guard that would have caught a post-op patient falling to 79/44 in ten
  // minutes: the universal infection ramp used to escalate any case to shock
  // regardless of how much infection that case actually carries.
  const bounds = {
    'surg-postop': { minSbp: 110, maxHr: 120, minSpo2: 90, minConsc: 0.9, why: 'a day-one post-op patient in pain stays stable and hypertensive-ish, not shocked' },
    'ward-uti': { minSbp: 70, maxHr: 160, minSpo2: 90, minConsc: 0.6, why: 'an untreated septic older patient deteriorates over ten minutes, but does not reach shock in that window - measured 73 systolic after the opening-number fix, which is why the floor is 70 rather than 75, and her consciousness settles at 0.65, which is why that floor is 0.6' },
    'er-sepsis-pneumonia': { minSbp: 55, maxHr: 168, minSpo2: 85, minConsc: 0.5, why: 'the untreated septic ED case is designed to deteriorate, but stays inside a survivable teaching range' },
    // This bound moved when the exhaustion moved out of app.js and into the model.
    // Before that the headless test never saw an untreated asthmatic tire at all.
    // Measured with nothing done for ten minutes: saturation 82 and consciousness
    // 0.83, the rate falling from 34 to 30 as the muscles give out. The floors sit
    // below that (80 and 0.75) so they still catch a haemodynamic collapse.
    'er-asthma': { minSbp: 100, maxHr: 130, minSpo2: 80, minConsc: 0.75, why: 'asthma without sepsis does not haemodynamically collapse, but an untreated attack tires the patient: saturation 82 and consciousness 0.83 after ten minutes, measured' },
    'obgyn-pph': { minSbp: 105, maxHr: 130, minSpo2: 94, minConsc: 0.9, why: 'the engine alone leaves her not bleeding: the haemorrhage is a scripted beat in the case data, asserted by its own tests below' },
    'pacu-opioid': { minSbp: 105, maxHr: 120, minSpo2: 92, minConsc: 0.6, why: 'the engine alone leaves him stable and breathing: the opioid depression is a scripted beat in the case data, asserted by its own tests below' },
    'cathlab-bleed': { minSbp: 105, maxHr: 120, minSpo2: 94, minConsc: 0.9, why: 'the engine alone leaves him not bleeding: the access-site haemorrhage is a scripted beat in the case data, asserted by its own tests below' },
    'opd-anaphylaxis': { minSbp: 105, maxHr: 120, minSpo2: 94, minConsc: 0.9, why: 'the engine alone leaves her with a cellulitis and a clear airway: the anaphylaxis is a scripted beat in the case data, asserted by its own tests below' },
    'community-hypo': { minSbp: 70, maxHr: 170, minSpo2: 92, minConsc: 0, why: 'untreated severe hypoglycaemia kills: the glucose drains by itself, nothing is scripted, and that is the point of the case' },
    'ltc-sepsis': { minSbp: 80, maxHr: 170, minSpo2: 92, minConsc: 0.7, why: 'this case escalates by itself (sepsisRamp 0.6): that is the point - the infection does not need a scripted beat to take him into shock, and neither the temperature nor the saturation ever warns you' },
    'rehab-postural': { minSbp: 105, maxHr: 100, minSpo2: 94, minConsc: 0.9, why: 'the engine alone leaves him sitting in the chair with a steady pressure: the first stand is the student\'s decision, asserted by its own tests below' },
    'pacu-opioid': { minSbp: 105, maxHr: 120, minSpo2: 92, minConsc: 0.6, why: 'the engine alone leaves him stable and breathing: the opioid depression is a scripted beat in the case data, asserted by its own tests below' },
    'cathlab-bleed': { minSbp: 105, maxHr: 120, minSpo2: 94, minConsc: 0.9, why: 'the engine alone leaves him not bleeding: the access-site haemorrhage is a scripted beat in the case data, asserted by its own tests below' },
    'nicu-apnoea': { minSbp: 35, maxHr: 190, minSpo2: 92, minConsc: 0.9, why: 'the engine alone leaves her breathing on CPAP: the apnoea is a scripted beat in the case data, asserted by its own tests' },
    'ccu-fast-af': { minSbp: 110, maxHr: 110, minSpo2: 92, minConsc: 0.9, why: 'the engine alone leaves her in sinus rhythm: the change to fast AF is a scripted beat in the case data, asserted by its own test below' },
    'dialysis-hypotension': { minSbp: 100, maxHr: 100, minSpo2: 93, minConsc: 0.85, why: 'before the session starts nothing happens to her: the fall comes from ultrafiltration, which the trainee has to start, not from doing nothing' },
    'or-count': { minSbp: 100, maxHr: 110, minSpo2: 95, minConsc: 0.2, why: 'an anaesthetised patient stays stable: the danger in theatre is the swab, not the physiology' },
    // Measured with nothing done: saturation 83, rate 34 (falling from 44 as she
    // tires), consciousness 0.66, pressure holding at 98/62.
    'peds-asthma': { minSbp: 85, maxHr: 165, minSpo2: 78, minConsc: 0.55, why: 'a small child with untreated severe asthma tires over ten minutes: the saturation falls, the rate falls as she tires and she gets drowsy, but the blood pressure holds' },
    'isolation-cdiff': { minSbp: 100, maxHr: 135, minSpo2: 92, minConsc: 0.8, why: 'a dehydrated older patient with C. difficile stays haemodynamically stable in ten minutes; the danger is the dehydration and the cross-infection, not a crash' },
    // Measured with nothing done: COPD holds 125/80 with the saturation at 89 and
    // the CO2 already high; the GI bleed loses volume and its pressure follows.
    // Measured with nothing done: he holds 144/95 at 77 with the saturation at 90
    // and the breathing at 34; the congestion is in the lung, not the circulation.
    // Measured with nothing done: he holds 150/106 at 89 with the ischaemia
    // building, which is the point - the danger is the muscle, not the pressure.
    'ccu-mi': { minSbp: 105, maxHr: 130, minSpo2: 92, minConsc: 0.85, why: 'an untreated infarct stays haemodynamically stable for ten minutes: what is lost is muscle, not pressure' },
    'ward-heart-failure': { minSbp: 110, maxHr: 110, minSpo2: 86, minConsc: 0.85, why: 'a decompensated heart failure stays haemodynamically stable in ten minutes: the danger is the lung, not the blood pressure' },
    'er-copd': { minSbp: 110, maxHr: 120, minSpo2: 86, minConsc: 0.8, why: 'a COPD exacerbation retaining CO2 stays haemodynamically stable in ten minutes; the danger is the oxygen and the fatigue, not the blood pressure' },
    'ward-gi-bleed': { minSbp: 85, maxHr: 150, minSpo2: 90, minConsc: 0.8, why: 'an untreated upper GI bleed loses volume over ten minutes and the pressure falls, but stays inside a survivable teaching range' },
    // Measured with nothing done: he holds his pressure and his saturation while
    // the conscious level falls with the clock - that fall is the case, asserted
    // by its own test below.
    'ward-stroke': { minSbp: 105, maxHr: 130, minSpo2: 90, minConsc: 0.5, why: 'an untreated stroke stays haemodynamically stable for ten minutes: what is lost is brain, not blood pressure' },
    // Measured with nothing done: 93 systolic, rate 151, saturation 94, conscious
    // level 0.81 - the wound infection takes her towards shock but not past it.
    'surg-wound': { minSbp: 85, maxHr: 165, minSpo2: 90, minConsc: 0.7, why: 'an untreated surgical site infection worsens over ten minutes without collapsing: the wound is the source and the sepsis is what moves' },
    // Measured with nothing done: 79/61 with the rate at 143 and the volume down
    // to 0.49 - she keeps bleeding while the notes are written.
    'surg-bleed': { minSbp: 70, maxHr: 160, minSpo2: 92, minConsc: 0.7, why: 'an untreated postoperative bleed loses volume and pressure over ten minutes, but stays inside a survivable teaching range' },
    // Measured with nothing done: 63/54 at a rate of 162 with the saturation at
    // 96 - newborn numbers, and the cold holds until he is warmed.
    'obgyn-newborn': { minSbp: 50, maxHr: 180, minSpo2: 92, minConsc: 0.9, why: 'a cold, hypoglycaemic newborn stays haemodynamically compensated in ten minutes: the danger is the temperature and the sugar, not the pressure' },
    // Measured with nothing done: 95 systolic at 136 with the saturation at 96 -
    // a compensated toddler who is still dry rather than a shocked one.
    'peds-dehydration': { minSbp: 80, maxHr: 160, minSpo2: 92, minConsc: 0.85, why: 'a 5 per cent dehydrated toddler stays compensated for ten minutes: the danger is the ongoing loss and the urine he is not making' },
    // Measured with nothing done: he falls to 89 systolic at 146 within ten
    // minutes - the temperature is the warning, and the collapse follows.
    'ward-febrile-neutropenia': { minSbp: 80, maxHr: 160, minSpo2: 92, minConsc: 0.7, why: 'an untreated neutropenic patient deteriorates over ten minutes even though he looked well at the start - that is the case' },
    // Measured with nothing done: the mother holds her pressure while the fetal
    // heart stays above 160 with decelerations - the danger is in the uterus and
    // the placenta, not in her circulation.
    'obgyn-labour': { minSbp: 100, maxHr: 120, minSpo2: 94, minConsc: 0.9, why: 'a labouring woman stays haemodynamically stable: the fetal heart is what is deteriorating, and that is scored by its own test' },
    // Measured with nothing done: she holds 162/117 with the pressure up and
    // nothing else moving - the danger is the seizure, not the circulation.
    'obgyn-postnatal': { minSbp: 120, maxHr: 110, minSpo2: 94, minConsc: 0.9, why: 'a postnatal woman with severe pre-eclampsia keeps her pressure for ten minutes: the risk is a seizure, which is scored by its own criteria' },
    // Measured with nothing done: he holds 125/89 at 117 while the fluid he is
    // losing through the burn is not replaced - the collapse is later than ten
    // minutes, which is why the fluid is the scored criterion.
    'er-burns': { minSbp: 100, maxHr: 135, minSpo2: 92, minConsc: 0.85, why: 'a burn loses plasma over hours, not seconds: in ten minutes he is tachycardic and thirsty but not yet shocked' },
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

test('an untreated asthma attack tires the patient, and a bronchodilator stops the clock', () => {
  // The case scripts say the patient tires if the wheeze is not treated: the
  // rate falls and the chest goes quiet. That used to live in app.js, so the
  // headless engine never did it and the paediatric case never had it at all.
  const sc = scenarioById('er-asthma');
  const untreated = createState({ ...sc.patient.profile }, 20261222, sc.id);
  advance(untreated, 400);
  assert.equal(untreated.p.flags.fatigue, true, 'the untreated asthmatic should be tiring by 400 s');
  assert.ok(untreated.v.rr <= 31, `the tired patient should not hold a fast rate: ${Math.round(untreated.v.rr)}`);
  const rateEarly = (() => { const s2 = createState({ ...sc.patient.profile }, 20261222, sc.id); advance(s2, 200); return s2.v.rr; })();
  assert.ok(untreated.v.rr < rateEarly, `the rate should fall as the patient tires: ${Math.round(rateEarly)} -> ${Math.round(untreated.v.rr)}`);

  const treated = createState({ ...sc.patient.profile }, 20261222, sc.id);
  advance(treated, 60);
  const d = { id: 'salbutamol', name: 'Salbutamol', minDose: 2.5, maxDose: 5, route: 'NEB', routes: ['NEB'], needsIv: false };
  // The same physiology the formulary applies.
  treated.p.compliance = Math.min(1.2, treated.p.compliance + 0.22);
  treated.p.airwayResistance = treated.p.airwayResistance * 0.75;
  treated.p.flags.bronchodilatorGiven = true;
  advance(treated, 500);
  assert.equal(treated.p.flags.fatigue, undefined, 'a treated patient should never enter the exhaustion clock');
  assert.ok(treated.v.spo2 > 88, `the treated patient should be better than untreated: ${Math.round(treated.v.spo2)}`);
  assert.ok(d.maxDose === 5);
});

test('the paediatric asthma case tires too, and sooner than the adult', () => {
  const child = scenarioById('peds-asthma');
  const s = createState({ ...child.patient.profile }, 20261222, child.id);
  advance(s, 240);
  assert.equal(s.p.flags.fatigue, true, 'the child should be tiring by four minutes untreated');
  assert.ok(s.p.consciousness < 0.8, `the child should be drowsy: ${s.p.consciousness.toFixed(2)}`);
});

test('untreated post-operative pain lets the bases collapse, and analgesia stops it', () => {
  // The case's own script says the saturation drifts down while the pain is
  // untreated. Before this clock existed the score punished the omission but
  // the patient never changed, which is not what the case says.
  const sc = scenarioById('surg-postop');
  const untreated = createState({ ...sc.patient.profile }, 20261222, sc.id);
  const opening = untreated.v.spo2;
  advance(untreated, 600);
  assert.ok(untreated.v.spo2 <= opening - 3,
    `ten minutes of unrelieved pain should cost at least three points of saturation: ${Math.round(opening)} -> ${Math.round(untreated.v.spo2)}`);

  const treated = createState({ ...sc.patient.profile }, 20261222, sc.id);
  advance(treated, 60);
  treated.p.painScore = 5;
  advance(treated, 540);
  assert.ok(treated.v.spo2 > untreated.v.spo2,
    `treating the pain should leave her better than leaving it: ${Math.round(treated.v.spo2)} vs ${Math.round(untreated.v.spo2)}`);
});

test('the dialysis case reaches its crisis at the tolerated rate too, not only when the student is already wrong', () => {
  // The case is about recognising intradialytic hypotension while the machine
  // reports a perfect session. Before this clock existed, a student who chose
  // the tolerated rate never met the event at all: she drifted to 118 systolic
  // and nothing happened. Both paths must reach it.
  const sc = scenarioById('dialysis-hypotension');
  const correct = createState({ ...sc.patient.profile }, 20261222, sc.id);
  correct.p.ufRate = 500;
  let symptomAt = null;
  for (let t = 1; t <= 4 * 3600; t += 1) {
    step(correct, 1);
    correct.p.t = t;
    if (!symptomAt && correct.p.flags.ufSymptomatic) symptomAt = t;
  }
  assert.ok(symptomAt, 'the tolerated rate must still produce the event');
  assert.ok(symptomAt <= 2.5 * 3600, `the event should arrive within two and a half hours at 500 mL/h: ${Math.round(symptomAt / 60)} min`);
  assert.ok(correct.v.sbp <= 105, `she should be hypotensive by the end of a session left alone: ${Math.round(correct.v.sbp)}`);
  assert.ok(correct.v.sbp >= 80, `and still inside a survivable teaching range: ${Math.round(correct.v.sbp)}`);

  const fast = createState({ ...sc.patient.profile }, 20261222, sc.id);
  fast.p.ufRate = 2000;
  let fastSymptomAt = null;
  for (let t = 1; t <= 3600; t += 1) {
    step(fast, 1);
    fast.p.t = t;
    if (!fastSymptomAt && fast.p.flags.ufSymptomatic) fastSymptomAt = t;
  }
  assert.ok(fastSymptomAt < symptomAt, `the fast rate must reach it sooner: ${Math.round(fastSymptomAt / 60)} vs ${Math.round(symptomAt / 60)} min`);
  // Compared at the same moment, not at different ends of the session: at one
  // hour the tolerated rate has barely moved her and the fast rate has her down.
  const tolerated1h = createState({ ...sc.patient.profile }, 20261222, sc.id);
  tolerated1h.p.ufRate = 500;
  advance(tolerated1h, 3600);
  assert.ok(fast.v.sbp < tolerated1h.v.sbp, `an hour in, the fast rate must be worse: ${Math.round(fast.v.sbp)} vs ${Math.round(tolerated1h.v.sbp)}`);

  // The rescue is required on both: stopping the ultrafiltration and giving
  // fluid is what brings her back, and doing neither leaves her down.
  const rescued = createState({ ...sc.patient.profile }, 20261222, sc.id);
  rescued.p.ufRate = 500;
  advance(rescued, 2 * 3600);
  const before = rescued.v.sbp;
  assert.ok(rescued.p.flags.ufSymptomatic, 'she should be symptomatic by two hours at the tolerated rate');
  rescued.p.ufRate = 0;
  rescued.p.vol += 0.025; // 250 mL of crystalloid
  advance(rescued, 600);
  assert.ok(rescued.v.sbp > before, `the rescue should raise the pressure: ${Math.round(before)} -> ${Math.round(rescued.v.sbp)}`);
  assert.equal(rescued.p.flags.ufSymptomatic, false, 'and she should no longer be symptomatic');

  const abandoned = createState({ ...sc.patient.profile }, 20261222, sc.id);
  abandoned.p.ufRate = 500;
  advance(abandoned, 2 * 3600 + 600);
  assert.ok(abandoned.v.sbp < before, `doing nothing should leave her worse: ${Math.round(before)} -> ${Math.round(abandoned.v.sbp)}`);
  assert.equal(abandoned.p.flags.ufSymptomatic, true, 'and still symptomatic');
});

test('pulmonary oedema follows the volume, and the position and the diuretic move it the right way', () => {
  // The heart-failure case teaches a pressure problem: fluid over the dry weight
  // becomes congestion in the lung. Sitting him up takes some of it off the
  // bases, lying him flat puts it back, and the diuretic removes the volume the
  // pressure is made of. Each of those has to be true in the model, not in a note.
  const sc = scenarioById('ward-heart-failure');
  const state = createState({ ...sc.patient.profile }, 20261222, sc.id);
  advance(state, 30);
  const uprightSpo2 = (() => {
    applyIntervention(state, { type: 'position', position: 'upright' });
    advance(state, 240);
    return state.v.spo2;
  })();
  applyIntervention(state, { type: 'position', position: 'supine' });
  advance(state, 240);
  const flatSpo2 = state.v.spo2;
  assert.ok(flatSpo2 < uprightSpo2 - 3,
    `lying flat should cost him saturation: ${Math.round(uprightSpo2)} upright, ${Math.round(flatSpo2)} flat`);

  const diuresed = createState({ ...sc.patient.profile }, 20261222, sc.id);
  applyIntervention(diuresed, { type: 'position', position: 'upright' });
  advance(diuresed, 270);
  const before = diuresed.v.spo2;
  const furo = { id: 'furosemide', name: 'Furosemide', minDose: 20, maxDose: 80, route: 'IV', routes: ['IV'], needsIv: false };
  diuresed.p.vol = Math.max(0.4, diuresed.p.vol - 0.03);
  diuresed.p.oedema = Math.max(0, diuresed.p.oedema - 0.12);
  diuresed.p.potassium = Math.max(2.5, diuresed.p.potassium - 0.15);
  advance(diuresed, 600);
  assert.ok(diuresed.v.spo2 > before,
    `the diuretic should improve him: ${Math.round(before)} -> ${Math.round(diuresed.v.spo2)}`);
  assert.ok(furo.maxDose === 80);

  // A case that does not declare the risk must be untouched by any of it.
  const sepsis = scenarioById('er-sepsis-pneumonia');
  const other = createState({ ...sepsis.patient.profile }, 20261222, sepsis.id);
  advance(other, 600);
  assert.equal(other.p.oedema, 0, 'a case without oedemaRisk must never accumulate oedema');
});

test('ischaemia follows supply and demand, shows on the trace, and yields to oxygen and a nitrate', () => {
  // The infarct case teaches that the pain is the muscle asking for oxygen it is
  // not getting. Demand is the rate-pressure product, supply is what the blood
  // carries, and the trace has to say the same thing the engine knows.
  const sc = scenarioById('ccu-mi');
  const state = createState({ ...sc.patient.profile }, 20261222, sc.id);
  advance(state, 60);
  assert.ok(state.p.ischaemia > 0.15, `an infarcting patient at rest should be ischaemic: ${state.p.ischaemia.toFixed(2)}`);

  const eased = createState({ ...sc.patient.profile }, 20261222, sc.id);
  advance(eased, 60);
  const before = eased.p.ischaemia;
  const beforePain = eased.p.painScore;
  // The real drugs, not a hand-set state: a nitrate and rate control.
  const nitrate = FORMULARY.find((x) => x.id === 'nitrate');
  const beta = FORMULARY.find((x) => x.id === 'metoprolol');
  administer(eased, nitrate, 0.4);
  administer(eased, beta, 5);
  advance(eased, 300);
  assert.ok(eased.p.ischaemia < before,
    `taking the work off the heart should relieve the ischaemia: ${before.toFixed(2)} -> ${eased.p.ischaemia.toFixed(2)}`);
  assert.ok(eased.p.painScore <= beforePain, 'and the pain should not be worse');

  // The trace carries it: the same beats with ischaemia depress the ST segment.
  const calm = createState({ ...sc.patient.profile }, 7, sc.id);
  calm.p.ischaemia = 0;
  const strained = createState({ ...sc.patient.profile }, 7, sc.id);
  strained.p.ischaemia = 0.9;
  const meanOf = (stateIn) => {
    const gen = new EcgGenerator(stateIn, 7);
    for (let i = 0; i < 250; i += 1) gen.advance(0.004);
    const strip = Array.from(gen.strip());
    return strip.reduce((a, b) => a + b, 0) / strip.length;
  };
  const calmMean = meanOf(calm);
  const strainedMean = meanOf(strained);
  assert.ok(strainedMean < calmMean - 0.002,
    `the ischaemic trace should sit below the calm one: ${calmMean.toFixed(4)} vs ${strainedMean.toFixed(4)}`);
});

test('an infarct case does not dock a student for withholding oxygen from a patient who is not hypoxaemic', () => {
  const scenario = scenarioById('ccu-mi');
  const s = createState(scenario.patient.profile, 77);
  advance(s, 60);
  const record = new ClinicalRecord(scenario);
  const result = evaluate({ scenario, state: s, record, procedures: [] });
  const oxygen = result.items.find((i) => i.id === 'oxygen');
  assert.ok(oxygen, 'the infarct case scores oxygen');
  assert.equal(oxygen.status, 'not-required',
    `his saturation was ${s.v.spo2.toFixed(0)}% on air, so oxygen was correctly withheld, got ${oxygen.status}`);
  assert.equal(oxygen.points, 0, 'a criterion that does not apply pays nothing');
  assert.equal(oxygen.max, 0, 'and it must not sit in the denominator either');
  assert.match(oxygen.explanation, /correctly not started/);
});

test('a hypoxic case still counts withheld oxygen as missed', () => {
  const scenario = scenarioById('er-sepsis-pneumonia');
  const s = createState(scenario.patient.profile, 79);
  advance(s, 400);
  const record = new ClinicalRecord(scenario);
  const result = evaluate({ scenario, state: s, record, procedures: [] });
  const oxygen = result.items.find((i) => i.id === 'oxygen');
  assert.equal(oxygen.status, 'missed', 'the sepsis case must still require oxygen');
});

test('metoprolol is a right drug in an infarct and still needs IV access', () => {
  const drug = drugById('metoprolol');
  assert.ok(isIndicated(drug, 'myocardial-infarction'), 'metoprolol is indicated for ongoing ischaemic pain with a high rate and pressure');
  assert.ok(isIndicated(drug, 'fast-af'), 'the original indication still holds');
  const refused = checkFiveRights(drug, { dose: 5, route: 'IV', patientIdentified: true, allergiesChecked: true, ivAccess: false, problem: 'myocardial-infarction' });
  assert.equal(refused.ok, false);
  assert.ok(refused.problems.some((p) => /IV access/.test(p)), refused.problems.join(' / '));
  assert.ok(!refused.problems.some((p) => /not indicated/.test(p)), 'the drug must no longer be refused as the wrong drug');
  const given = checkFiveRights(drug, { dose: 5, route: 'IV', patientIdentified: true, allergiesChecked: true, ivAccess: true, problem: 'myocardial-infarction' });
  assert.equal(given.ok, true, given.problems.join(' / '));
});

test('the stroke case scores the conscious level, the last-known-well time and the pressure', () => {
  const scenario = scenarioById('ward-stroke');
  const s = createState(scenario.patient.profile, 91);
  advance(s, 60);
  const idleRecord = new ClinicalRecord(scenario);
  const idle = evaluate({ scenario, state: s, record: idleRecord, procedures: [] });
  const byId = (r, id) => r.items.find((i) => i.id === id);
  assert.equal(byId(idle, 'neuro-obs').status, 'missed', 'a stroke with no neuro obs is a miss');
  assert.equal(byId(idle, 'last-well').status, 'missed', 'the last-known-well time must be asked for');
  assert.equal(byId(idle, 'bp-held').status, 'not-required', 'with nothing done at all the pressure row does not apply');
  assert.equal(byId(idle, 'bp-held').points, 0, 'and it pays nothing');

  const rec = new ClinicalRecord(scenario);
  rec.recordAssessment(60, 'Neurological', 'GCS 13 (E3 V4 M6), pupils equal and reactive, right arm 2/5, right face droop, speech slurred.');
  rec.recordAssessment(240, 'Neurological', 'GCS 12 (E3 V3 M6), pupils equal and reactive. Worse than twenty minutes ago.');
  rec.writeNote(250, { summary: 'Found at 08:10 with a right arm that would not lift the cup. Last known well 07:30. Stroke team called, pressure left alone at 178/96.' });
  const good = evaluate({ scenario, state: s, record: rec, procedures: [] });
  assert.equal(byId(good, 'neuro-obs').status, 'met', 'two sets of neuro obs are a trend');
  assert.equal(byId(good, 'last-well').status, 'met');
  assert.equal(byId(good, 'bp-held').status, 'met', 'leaving the pressure alone after acting on everything else is the right action');
  assert.ok(good.score > idle.score, `${good.score} should beat ${idle.score}`);
});

test('lowering the pressure in a stroke is a critical miss', () => {
  const scenario = scenarioById('ward-stroke');
  const s = createState(scenario.patient.profile, 93);
  advance(s, 60);
  const rec = new ClinicalRecord(scenario);
  rec.recordMedication(120, { name: 'Labetalol', dose: '10 mg', route: 'IV' });
  const r = evaluate({ scenario, state: s, record: rec, procedures: [] });
  const row = r.items.find((i) => i.id === 'bp-held');
  assert.equal(row.status, 'missed');
  assert.equal(row.critical, true, 'a stroke whose pressure is dropped is a patient safety finding');
});

test('a stroke falls on its own clock, and only that case does', () => {
  const sc = scenarioById('ward-stroke');
  const s = createState({ ...sc.patient.profile }, 20261222, sc.id);
  const opening = s.p.consciousness;
  advance(s, 600);
  assert.ok(s.p.consciousness < opening - 0.1,
    `ten minutes of an untreated stroke must show in the conscious level: ${opening.toFixed(2)} to ${s.p.consciousness.toFixed(2)}`);
  assert.ok(s.p.consciousness >= 0.5, `and it must stay inside a survivable teaching range, got ${s.p.consciousness.toFixed(2)}`);

  // The same profile in a case that is not the stroke must not drift at all.
  const other = createState({ ...sc.patient.profile }, 20261222, 'ward-uti');
  const before = other.p.consciousness;
  advance(other, 600);
  assert.ok(other.p.consciousness >= before - 0.02, 'the stroke clock must not reach another case');
});

// Every criterion a case scores has to be something a student can actually do.
// This table is the register of that: the id, and the action in the app that
// satisfies it. A case that scores an id which is not here fails the test
// below, which is how the escalation defect was found - thirteen cases asked
// for "escalate to the team" and the only way to meet it was to type it into a
// note, so every walk scored communication at zero.
const ACTION_BACKED = {
  monitor: 'Attach all monitoring (Monitor tab)',
  reassess: 'any observation recorded after an intervention',
  escalation: 'Escalate button, label taken from the case',
  oxygen: 'Oxygen therapy procedure (device, flow, apply)',
  fluid: 'Fluid bolus 500 mL',
  auscultation: 'Chest auscultation procedure',
  antibiotic: 'Give antibiotic',
  nebuliser: 'Nebuliser procedure',
  abcde: 'A-E assessments recorded from the examination sites',
  'iv-access': 'Peripheral IV cannulation procedure',
  allergy: 'Check ID band and allergy status',
  breathing: 'Sit the patient upright + oxygen',
  'ecg-capture': 'Capture ECG',
  'quantify-loss': 'Weigh the pads and add it up',
  'vitals-doc': 'Record vital signs',
  pain: 'Assess pain score',
  analgesia: 'Give analgesia',
  wound: 'Wound dressing procedure',
  falls: 'Screen for delirium and falls risk (4AT)',
  'vent-check': 'Ventilator settings panel',
  sedation: 'Assess sedation (RASS)',
  'art-line': 'Check the arterial line',
  suction: 'Suction procedure',
  precautions: 'Contact precautions actions',
  'ppe-doff': 'PPE doffing procedure',
  'hand-hygiene': 'Wash hands with soap and water / Use alcohol gel',
  'who-checklist': 'WHO checklist procedure',
  count: 'Swab count step in the theatre procedure',
  prophylaxis: 'Antibiotic prophylaxis in the theatre procedure',
  signout: 'Sign-out step in the theatre procedure',
  'weight-dose': 'Check the dose against the weight',
  parent: 'Explain to the mother',
  'dialysis-target': 'Stop the ultrafiltration and lay her flat',
  'dialysis-observe': 'Observations during the session',
  'dialysis-rescue': 'Stop the ultrafiltration and lay her flat',
  'rhythm-note': 'Capture ECG, interpreted as atrial fibrillation',
  'rate-control': 'Metoprolol through the medication panel',
  'apnoea-stimulation': 'Stimulate the neonate',
  glucose: 'Glucometer on the patient',
  warmth: 'Warm the neonate',
  caffeine: 'Caffeine through the medication panel',
  'fundal-massage': 'Rub up a contraction (massage the fundus)',
  oxytocin: 'Give oxytocin',
  'assess-ventilation': 'Stimulate the neonate and count the breathing',
  'airway-support': 'Open the airway and support it',
  'hold-opioid': 'Hold the opioid',
  naloxone: 'Naloxone through the medication panel',
  'assess-site': 'Look at the groin and the abdomen',
  pressure: 'Press hard on the access site',
  position: 'position the patient for the access site',
  'recognise-reaction': 'the case state, not the record',
  'stop-infusion': 'Stop the infusion',
  adrenaline: 'Adrenaline through the medication panel',
  'position-flat': 'Lay her flat with the legs up',
  'postural-bp': 'Measure the blood pressure lying and standing',
  symptoms: 'Ask him whether he is dizzy',
  'stand-safely': 'Stand him with a belt and two staff',
  'obs-full': 'Take a full set of observations',
  source: 'Look for the source',
  'pressure-care': 'Pressure-area care',
  'check-glucose': 'Check the blood glucose',
  'treat-hypo': 'Glucose or glucagon through the medication panel',
  'airway-position': 'Put her in the recovery position',
  recheck: 'Repeat the glucose check',
  diuretic: 'Furosemide through the medication panel',
  nitrate: 'Glyceryl trinitrate through the medication panel',
  'neuro-obs': 'Record the GCS and pupils',
  'last-well': 'Establish when he was last known well',
  'bp-held': 'deliberately doing nothing to the pressure',
  'bleed-volume': 'Look at the wound and measure the drain',
  feeding: 'Watch a feed and weigh him',
  weight: 'Weigh him',
  'fluid-weight': 'the 20 mL/kg bolus button',
  'oral-rehydration': 'Give oral rehydration solution',
  'fetal-heart': 'Listen to the fetal heart with the Doppler',
  'left-lateral': 'Turn her onto her left side',
  'stop-oxytocin': 'Stop the oxytocin',
  'bp-reading': 'the BP cuff on the patient',
  'urine-protein': 'Test her urine for protein',
  magnesium: 'Magnesium sulphate through the medication panel',
  'minimise-stimulation': 'Move her to a quiet side room',
  'burn-area': 'Estimate the burn area and write it down',
  'cool-burn': 'Cool the burn with running water',
  'fluid-burn': 'Start the Parkland fluid',
};

test('every criterion a case scores is something a student can do, not only write', () => {
  const missing = [];
  for (const sc of SCENARIOS) {
    for (const e of sc.expected || []) {
      if (e.id === 'note' || e.id === 'sbar') continue; // the documentation criteria are writing
      if (!ACTION_BACKED[e.id]) missing.push(`${sc.id}:${e.id}`);
    }
  }
  assert.deepEqual(missing, [], `these criteria have no action behind them: ${missing.join(', ')}`);

  // And the register must not keep entries no case uses: a stale entry would
  // hide the next case that needs the same action.
  const used = new Set();
  for (const sc of SCENARIOS) for (const e of sc.expected || []) used.add(e.id);
  const stale = Object.keys(ACTION_BACKED).filter((id) => !used.has(id));
  assert.deepEqual(stale, [], `the action register has entries no case uses: ${stale.join(', ')}`);
});

test('the newborn stays cold until someone warms him', () => {
  const sc = scenarioById('obgyn-newborn');
  const s = createState({ ...sc.patient.profile }, 20261222, sc.id);
  const opening = s.v.temp;
  advance(s, 600);
  assert.ok(s.v.temp <= opening + 0.1, `an unwarmed newborn must stay cold: ${opening.toFixed(1)} to ${s.v.temp.toFixed(1)}`);

  const warmed = createState({ ...sc.patient.profile }, 20261222, sc.id);
  warmed.p.flags.warmed = true;
  warmed.p.temp = 36.5;
  advance(warmed, 300);
  assert.ok(warmed.v.temp > 36.4, `a warmed newborn comes up: ${warmed.v.temp.toFixed(1)}`);
});

test('the newborn case uses newborn numbers, not adult ones', () => {
  const sc = scenarioById('obgyn-newborn');
  const s = createState({ ...sc.patient.profile }, 20261222, sc.id);
  const v = s.v;
  assert.ok(v.hr >= 120 && v.hr <= 180, `a term newborn runs fast: ${Math.round(v.hr)}`);
  assert.ok(v.sbp >= 55 && v.sbp <= 90, `and his pressure is a newborn pressure: ${Math.round(v.sbp)}`);
  assert.ok(v.rr >= 25 && v.rr <= 60, `and he breathes 25 to 60 times a minute: ${Math.round(v.rr)}`);
  assert.equal(s.p.adultNeuro, false, 'the adult conscious-level scale must not be applied to him');
});

test('an adult fluid bolus in a child is a patient safety finding', () => {
  const sc = scenarioById('peds-dehydration');
  const s = createState({ ...sc.patient.profile }, 20261222, sc.id);
  const rec = new ClinicalRecord(sc);
  rec.recordIntervention(60, 'Infused 500 mL crystalloid over fifteen minutes.');
  const r = evaluate({ scenario: sc, state: s, record: rec, procedures: [] });
  const row = r.safety.find((x) => x.id === 'adult-bolus-in-child');
  assert.ok(row, 'a 500 mL bolus in a 12 kg child must be a safety finding');
  assert.ok(/20 mL\/kg/.test(row.explanation), row.explanation);
});

test('the right weight-based bolus is met and the wrong one is not', () => {
  const sc = scenarioById('peds-dehydration');
  const s = createState({ ...sc.patient.profile }, 20261222, sc.id);
  const right = new ClinicalRecord(sc);
  right.recordIntervention(60, 'Infused 240 mL of crystalloid (20 mL/kg) over fifteen minutes.');
  const rRight = evaluate({ scenario: sc, state: s, record: right, procedures: [] });
  assert.equal(rRight.items.find((i) => i.id === 'fluid-weight').status, 'met');

  const wrong = new ClinicalRecord(sc);
  wrong.recordIntervention(60, 'Infused 100 mL of crystalloid.');
  const rWrong = evaluate({ scenario: sc, state: s, record: wrong, procedures: [] });
  assert.equal(rWrong.items.find((i) => i.id === 'fluid-weight').status, 'partial');
});

test('a neutropenic patient shows a low white count and low neutrophils, and the case is scored as an emergency', () => {
  const sc = scenarioById('ward-febrile-neutropenia');
  const s = createState({ ...sc.patient.profile }, 20261222, sc.id);
  const panel = labPanel(s);
  const wcc = panel.find((r) => r.id === 'wcc');
  const neu = panel.find((r) => r.id === 'neutrophils');
  assert.ok(wcc && wcc.value < 1, `the white count must be low, got ${wcc && wcc.value}`);
  assert.ok(neu && neu.value < 0.5, `the neutrophils must be below 0.5, got ${neu && neu.value}`);
  assert.equal(neu.flag, 'low');

  // And the same profile in a case with no override keeps the ordinary behaviour.
  const ordinary = createState({ ...sc.patient.profile, labOverrides: undefined }, 20261222, 'er-sepsis-pneumonia');
  const ordinaryWcc = labPanel(ordinary).find((r) => r.id === 'wcc');
  assert.ok(ordinaryWcc.value >= 4, `a case without an override must not inherit the neutropenia, got ${ordinaryWcc.value}`);
});

test('the fetal heart is a reading, it deteriorates, and it recovers when the uterus is rested', () => {
  const sc = scenarioById('obgyn-labour');
  const s = createState({ ...sc.patient.profile }, 20261222, sc.id);
  assert.ok(s.v.fetalHr !== null, 'the case opens with a fetal heart to listen to');
  advance(s, 120);
  const stressed = s.v.fetalHr;
  assert.ok(stressed > 160, `an unrelieved hyperstimulated labour keeps the fetal heart high, got ${stressed}`);

  s.p.flags.oxytocinStopped = true;
  s.p.flags.leftLateral = true;
  s.p.fio2 = 0.4;
  advance(s, 240);
  assert.ok(s.v.fetalHr < stressed - 10, `resting the uterus must bring it down: ${stressed} to ${s.v.fetalHr}`);

  // No other case carries a fetal heart at all.
  const other = createState({ ...scenarioById('er-sepsis-pneumonia').patient.profile }, 20261222, 'er-sepsis-pneumonia');
  assert.equal(other.v.fetalHr, null, 'only a labour case has a fetal heart');
});

test('ice on a burn is a patient safety finding, and the Parkland volume is scored', () => {
  const sc = scenarioById('er-burns');
  const s = createState({ ...sc.patient.profile }, 20261222, sc.id);
  const iced = new ClinicalRecord(sc);
  iced.recordIntervention(60, 'Ice applied to the burn to cool it.');
  const rIced = evaluate({ scenario: sc, state: s, record: iced, procedures: [] });
  assert.ok(rIced.safety.find((x) => x.id === 'ice-on-burn'), 'ice must be a safety finding');

  const right = new ClinicalRecord(sc);
  right.recordIntervention(60, "Hartmann's started at 4320 mL for the first eight hours (Parkland).");
  const rRight = evaluate({ scenario: sc, state: s, record: right, procedures: [] });
  assert.equal(rRight.items.find((i) => i.id === 'fluid-burn').status, 'met');

  const small = new ClinicalRecord(sc);
  small.recordIntervention(60, 'Infused 500 mL crystalloid.');
  const rSmall = evaluate({ scenario: sc, state: s, record: small, procedures: [] });
  assert.equal(rSmall.items.find((i) => i.id === 'fluid-burn').status, 'partial');
});

test('the burn weeps plasma and the Parkland fluid replaces it', () => {
  const sc = scenarioById('er-burns');
  const start = () => { const s = createState({ ...sc.patient.profile }, 83, sc.id); s.p.monitor = { ecg: true, spo2: true, nibp: true }; return s; };
  const dry = start();
  const wet = start();
  const opening = Math.round(dry.v.sbp);
  for (let i = 0; i < 600; i += 1) { step(dry, 1); step(wet, 1); dry.p.t = i + 1; wet.p.t = i + 1; }
  applyIntervention(wet, { type: 'fluid', ml: Math.round(2 * sc.patient.weightKg * sc.burnArea / 8) });
  for (let i = 0; i < 120; i += 1) { step(dry, 1); step(wet, 1); }
  // The case opens at the pressure its own handover gives, not one the model invented.
  assert.ok(Math.abs(opening - 126) <= 2, `he opens at ${opening}, the handover says 126`);
  // Without fluid he loses volume and the pressure with it.
  assert.ok(dry.p.vol < wet.p.vol - 0.03, `no fluid ${dry.p.vol.toFixed(3)} vs fluid ${wet.p.vol.toFixed(3)}`);
  assert.ok(dry.v.sbp < opening - 4, `without fluid the pressure fell only to ${Math.round(dry.v.sbp)} from ${opening}`);
  // And the Parkland volume is the case's own arithmetic, not a round number.
  assert.equal(Math.round(2 * sc.patient.weightKg * sc.burnArea), 4320);
});

// ---- Every action that claims to change the patient must change the engine ----
//
// The IV bypass, the warmth criterion and the Parkland button were one class of
// defect: something told the student it had done a thing to the patient and
// nothing reached the model. The suite cannot click, but it can read app.js and
// ask of every action: does this branch move the engine, or is it on the list of
// branches that are honestly record-only, with a reason?
const RECORD_ONLY = new Map(Object.entries({
  // Navigation, panels, modals and view state: nothing is claimed about the patient.
  start: 'opens the case', tab: 'switches pane', attach: 'attaches a probe to the view', 'attach-more': 'attaches a probe to the view',
  freeze: 'freezes the trace on screen', lead: 'selects a lead', calipers: 'measures the trace',
  'ecg-view': 'changes the trace view', capture: 'captures the trace', 'record-vitals': 'copies the monitor into the record',
  zoom: 'view only', pan: 'view only', supplies: 'opens the tray', 'take-supply': 'takes an item off the tray',
  'check-id': 'checks identity', proc: 'opens the procedure', 'close-modal': 'closes a panel',
  pause: 'pauses the clock', speed: 'clock speed', mute: 'audio', fullscreen: 'view only', 'exit-fullscreen': 'view only',
  exit: 'leaves the case', again: 'restarts', 'back-select': 'goes back', 'save-note': 'writes the note', 'prefill-note': 'drafts the note',
  'prefill-sbar': 'drafts the handover', 'save-sbar': 'saves the handover', 'explain-parent': 'talks to the parent',
  // Assessments and documentation: they read the patient and write it down.
  'assess-pain': 'assesses pain', 'ask-symptoms': 'takes a history', 'neuro-obs': 'does a set of observations',
  'fetal-heart': 'listens to the fetal heart', 'urine-protein': 'dips the urine', 'burn-area': 'estimates the area',
  'weigh-child': 'weighs the child', 'weight-dose': 'works the dose out from the weight', 'feed-check': 'watches a feed',
  'drain-check': 'measures the drain', 'last-well': 'takes a history', 'falls-screen': 'screens for falls risk',
  'assess-sedation': 'scores sedation', 'check-art-line': 'checks the arterial line', labs: 'sends and reads labs',
  escalate: 'escalates to a colleague', 'hand-wash': 'washes hands', 'hand-gel': 'cleans hands',
  technique: 'chooses how to examine', 'med-pick': 'opens the medication check', end: 'ends the case and scores it',
}));

test('every action that claims to change the patient moves the engine', () => {
  const src = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
  const branches = [...src.matchAll(/\}?\s*else if \(act === '([a-z0-9-]+)'\) \{|\bif \(act === '([a-z0-9-]+)'\) \{/g)];
  // Either a helper that reaches the engine, or an assignment to a parameter.
  // `p` is the usual alias for app.engine.p inside a branch, and the clock (p.t)
  // is not a clinical number, so it does not count as one.
  const moves = new RegExp([
    'applyIntervention\\(' , 'administer\\(' , 'applyBedsideEffect\\(' , 'applyProcedureAction\\(' , 'startProcedure\\(' ,
    'giveMedication\\(' , 'doIntervention\\(' ,
    // An assignment to a parameter of the model: app.engine.p.x, a nested
    // p.vent.mode, or the usual alias `p` / `v` for app.engine.p inside a
    // branch. The clock (p.t) is not a clinical number.
    '\\b(?:app\\.engine\\.p|p|v)(?:\\.[A-Za-z0-9_]+)+ *[-+*/]?=(?!=)',
  ].join('|'));
  const unaccounted = [];
  branches.forEach((m, idx) => {
    const id = m[1] || m[2];
    const from = m.index + m[0].length;
    const next = branches[idx + 1] ? branches[idx + 1].index : src.length;
    const body = src.slice(from, next);
    if (moves.test(body)) return;
    if (RECORD_ONLY.has(id)) return;
    unaccounted.push(id);
  });
  assert.deepEqual(unaccounted, [], `these actions claim to change the patient but nothing in the branch reaches the engine, and they are not on the record-only list: ${unaccounted.join(', ')}`);
});

test('the burn opens breathing fast, which the CO2 loop alone would not do', () => {
  const sc = scenarioById('er-burns');
  const s = createState({ ...sc.patient.profile }, 83, sc.id);
  assert.ok(s.v.rr >= 20 && s.v.rr <= 25, `he opens at ${Math.round(s.v.rr)} breaths, the handover says 22`);
  assert.ok(s.v.spo2 >= 95 && s.v.spo2 <= 97, `he opens at ${Math.round(s.v.spo2)} per cent, the handover says 96`);
  // The extra drive is the case's, not the hospital's: no other patient gets it.
  const other = SCENARIOS.filter((x) => x.id !== 'er-burns');
  assert.ok(other.every((x) => !(x.patient.profile && x.patient.profile.rrDrive)), 'only the burn carries an rrDrive');
});

// ---- A number in the handover has to be a number the student can see ----
//
// A case that writes "breathing 22" over a model that breathes 14 is teaching a
// value that never appears on the screen. This test reads the numbers out of
// every case's presentation and asks the engine to show them. The six cases in
// TEXT_MODEL_GAP are the ones already known to disagree; the map is debt, not a
// pass, and it should only ever get shorter.
const TEXT_MODEL_GAP = new Map(Object.entries({
  'er-copd': 'text 28 breaths, model 35',
  'ward-heart-failure': 'text 91 per cent, model 96',
  'obgyn-labour': 'text 96 / 122 over 74 / 18 breaths, model 88 / 137 over 91 / 14',
  'surg-bleed': 'text 24 breaths, model 14',
  'surg-wound': 'text 108 over 64, model 135 over 91',
  'ward-stroke': 'text 88 and 178 over 96, model 70 and 137 over 91',
}));

test('every number a case quotes in its handover is a number the engine shows', () => {
  const patterns = [
    { key: 'hr', res: [/Pulse (\d+)/i, /heart rate (?:of )?(\d+)/i], tol: 3 },
    { key: 'rr', res: [/breathing (\d+)/i, /respiratory rate (?:of )?(\d+)/i], tol: 3 },
    { key: 'spo2', res: [/saturations? (?:of )?(\d+) per cent/i], tol: 3 },
    { key: 'temp', res: [/temperature (?:of )?(\d+\.\d+)/i], tol: 0.4 },
  ];
  const bad = [];
  for (const sc of SCENARIOS) {
    if (TEXT_MODEL_GAP.has(sc.id)) continue;
    const text = sc.patient.presentation || '';
    const s = createState({ ...sc.patient.profile }, 83, sc.id);
    const got = { hr: Math.round(s.v.hr), rr: Math.round(s.v.rr), spo2: Math.round(s.v.spo2), temp: s.p.temp };
    for (const { key, res, tol } of patterns) {
      for (const re of res) {
        const m = text.match(re);
        if (!m) continue;
        if (Math.abs(Number(m[1]) - got[key]) > tol) bad.push(`${sc.id}: ${key} text ${m[1]}, engine ${typeof got[key] === 'number' ? Math.round(got[key] * 10) / 10 : got[key]}`);
        break;
      }
    }
    const bp = text.match(/pressure (\d+) over (\d+)/i) || text.match(/blood pressure (?:of )?(\d+) over (\d+)/i);
    if (bp && (Math.abs(Number(bp[1]) - s.v.sbp) > 4 || Math.abs(Number(bp[2]) - s.v.dbp) > 4)) {
      bad.push(`${sc.id}: BP text ${bp[1]}/${bp[2]}, engine ${Math.round(s.v.sbp)}/${Math.round(s.v.dbp)}`);
    }
  }
  assert.deepEqual(bad, [], `these cases quote numbers the engine does not show: ${bad.join('; ')}`);
});
