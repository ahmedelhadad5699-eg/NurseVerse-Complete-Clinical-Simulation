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

import { createState, advance, step, applyIntervention, spo2FromPao2, pHFrom } from './engine.js';
import { EcgGenerator } from './ecg.js';
import { examine } from './findings.js';
import { SCENARIOS, scenarioById, DEPARTMENTS } from './patient.js';
import { startProcedure, applyProcedureAction, PROCEDURES } from './procedures.js';
import { ClinicalRecord } from './docs.js';
import { evaluate } from './evaluate.js';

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

test('oxygen corrects hypoxaemia within three minutes', () => {
  const s = createState(scenarioById('er-sepsis-pneumonia').patient.profile, 9, 'er-sepsis-pneumonia');
  advance(s, 120);
  const before = s.v.spo2;
  assert.ok(before < 95, `expected hypoxaemia before oxygen, got ${before}`);
  applyIntervention(s, { type: 'oxygen', device: 'mask', flow: 8 });
  advance(s, 180);
  assert.ok(s.v.spo2 >= 94, `spo2 after oxygen ${s.v.spo2}`);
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

test('every declared department has a purpose and an honest status', () => {
  assert.equal(DEPARTMENTS.length, 18);
  for (const d of DEPARTMENTS) {
    assert.ok(d.name && d.purpose && d.status);
    assert.ok(['implemented', 'partial', 'planned'].includes(d.status));
  }
  assert.equal(DEPARTMENTS.filter((d) => d.status === 'implemented').length, 1);
});

test('both emergency scenarios run for ten minutes without breaking', () => {
  for (const scenario of SCENARIOS.filter((s) => s.status === 'implemented')) {
    const s = createState(scenario.patient.profile, 55);
    advance(s, 600);
    assert.ok(Number.isFinite(s.v.hr));
    assert.ok(s.v.gcs >= 3 && s.v.gcs <= 15);
  }
});
