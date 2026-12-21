/**
 * Application shell: state, screens, wiring.
 *
 * This layer owns the simulation clock and connects the physiology engine to the
 * monitor, the examination, the procedures, the record and the evaluation. It
 * contains no clinical rules of its own.
 */

import { createState, step, applyIntervention, logEvent, advance } from './engine.js';
import { EcgGenerator } from './ecg.js';
import { SCENARIOS, DEPARTMENTS, scenarioById, departmentById } from './patient.js';
import { examine, siteById } from './findings.js';
import { PROCEDURES, SUPPLY_TRAY, startProcedure, applyProcedureAction, currentStep } from './procedures.js';
import { ClinicalRecord, formatSimTime } from './docs.js';
import { evaluate } from './evaluate.js';
import { ClinicalAudio } from './audio.js';
import { drawEcg, bodyMapHtml, vitalsHtml, toast } from './ui.js';

const TICK_MS = 200;
const SIM_DT = 0.25;

const app = {
  screen: 'select',
  tab: 'patient',
  scenario: null,
  engine: null,
  ecg: null,
  audio: new ClinicalAudio(),
  record: null,
  running: false,
  speed: 1,
  frozen: false,
  procedureRuns: [],
  activeProcId: null,
  examTechnique: 'auscultate',
  findings: [],
  ivAccess: false,
  allergiesChecked: false,
  flags: { hypoxiaLogged: false, lowGcsLogged: false },
  scriptDone: [],
  lastVitals: null,
  raf: 0,
  timer: 0,
};

const $ = (sel, root = document) => root.querySelector(sel);
const root = () => $('#app');

/* ------------------------------------------------------------------ screens */

function render() {
  if (app.screen === 'select') renderSelect();
  else if (app.screen === 'sim') renderSim();
  else renderEval();
}

function renderSelect() {
  const cards = SCENARIOS.map((s) => {
    const dept = departmentById(s.department);
    return `<button class="card scenario-card" data-act="start" data-id="${s.id}">
      <div class="sc-top"><span class="pill">${dept.name}</span><span class="pill pill-dim">${s.difficulty}</span></div>
      <h3>${s.title}</h3>
      <p>${s.patient.name}, ${s.patient.age} - ${s.patient.presentation}</p>
      <span class="sc-go">Start scenario</span>
    </button>`;
  }).join('');

  const deptRows = DEPARTMENTS.map(
    (d) => `<li class="${d.status === 'implemented' ? 'dept-on' : 'dept-off'}"><strong>${d.name}</strong><span>${d.status === 'implemented' ? 'Playable now' : 'Planned'}</span></li>`
  ).join('');

  root().innerHTML = `
    <header class="topbar">
      <div>
        <h1>NurseVerse Clinical Simulation</h1>
        <p class="sub">Independent hospital training environment - Emergency Department stage</p>
      </div>
    </header>
    <main class="screen">
      <section class="panel">
        <h2>Choose a patient</h2>
        <div class="cards">${cards}</div>
      </section>
      <section class="panel">
        <h2>Hospital departments</h2>
        <p class="muted">One shared patient engine powers every department. This build ships the Emergency Department; the other seventeen are declared in the department registry and are not playable yet.</p>
        <ul class="dept-list">${deptRows}</ul>
      </section>
      <section class="panel warn-panel">
        <h2>Educational use only</h2>
        <p>This is a training simulation. It is not a medical device, it does not give clinical advice, and its physiology is a deliberately simplified teaching model. Clinical content needs review by a qualified clinician before it is used for assessment.</p>
      </section>
    </main>`;
}

function renderSim() {
  const s = app.scenario;
  const dept = departmentById(s.department);
  root().innerHTML = `
    <header class="topbar sim-top">
      <div class="tb-left">
        <button class="icon-btn" data-act="exit" aria-label="Leave scenario">&#8592;</button>
        <div>
          <h1>${s.patient.name} - ${s.patient.age}${s.patient.sex === 'male' ? 'M' : 'F'}</h1>
          <p class="sub">${dept.name} - ${s.title}</p>
        </div>
      </div>
      <div class="tb-right">
        <span class="clock" id="clock">00:00</span>
        <button class="icon-btn" id="btn-pause" data-act="pause" aria-label="Pause">${app.running ? 'II' : '>'}</button>
        <button class="icon-btn" data-act="speed" aria-label="Speed">${app.speed}x</button>
        <button class="icon-btn" data-act="mute" aria-label="Sound">${app.audio.muted ? 'muted' : 'sound'}</button>
      </div>
    </header>
    <main class="screen" id="screen-body">
      <section class="tabpane" data-pane="patient"></section>
      <section class="tabpane" data-pane="monitor"></section>
      <section class="tabpane" data-pane="procedures"></section>
      <section class="tabpane" data-pane="chart"></section>
    </main>
    <nav class="tabbar">
      <button data-act="tab" data-tab="patient">Patient</button>
      <button data-act="tab" data-tab="monitor">Monitor</button>
      <button data-act="tab" data-tab="procedures">Care</button>
      <button data-act="tab" data-tab="chart">Record</button>
    </nav>
    <div id="modal-host"></div>
    <div id="toast-host"></div>`;

  renderPatientPane();
  renderMonitorPane();
  renderCarePane();
  renderChartPane();
  setTab(app.tab);
}

function setTab(tab) {
  app.tab = tab;
  document.querySelectorAll('.tabpane').forEach((p) => {
    p.classList.toggle('is-on', p.dataset.pane === tab);
  });
  document.querySelectorAll('.tabbar button').forEach((b) => {
    b.classList.toggle('is-on', b.dataset.tab === tab);
  });
  if (tab === 'monitor') startRaf();
}

/* --------------------------------------------------------------- patient tab */

function renderPatientPane() {
  const s = app.scenario;
  const p = s.patient;
  const pane = $('[data-pane="patient"]');
  if (!pane) return;
  pane.innerHTML = `
    <section class="panel">
      <h2>Handover</h2>
      <p>${s.briefing}</p>
      <dl class="facts">
        <div><dt>Presenting</dt><dd>${p.presentation}</dd></div>
        <div><dt>History</dt><dd>${p.history.join(', ')}</dd></div>
        <div><dt>Allergies</dt><dd id="allergy-line">${p.allergies.join(', ')}</dd></div>
        <div><dt>Medications</dt><dd>${p.medications.join(', ')}</dd></div>
      </dl>
      <button class="btn btn-line" data-act="check-id">Check ID band and allergy status</button>
    </section>
    <section class="panel">
      <h2>Examination</h2>
      <div class="seg" role="group" aria-label="Technique">
        ${['inspect', 'palpate', 'percuss', 'auscultate']
          .map((t) => `<button data-act="technique" data-t="${t}" class="${app.examTechnique === t ? 'is-on' : ''}">${t}</button>`)
          .join('')}
      </div>
      <p class="muted">Choose a technique, then tap a region of the patient.</p>
      <div class="bodymap-wrap" id="bodymap">${bodyMapHtml(null, { showLabels: true })}</div>
      <div id="exam-result" class="exam-result"></div>
      <div id="finding-list" class="finding-list"></div>
    </section>`;
}

/* --------------------------------------------------------------- monitor tab */

function renderMonitorPane() {
  const pane = $('[data-pane="monitor"]');
  if (!pane) return;
  const m = app.engine.p.monitor;
  if (!m.ecg && !m.spo2 && !m.nibp) {
    pane.innerHTML = `
      <section class="panel">
        <h2>Monitoring is not attached</h2>
        <p class="muted">Attach each piece of monitoring to see the patient's numbers. A monitor you have not attached cannot show you anything.</p>
        <div class="btn-col">
          <button class="btn" data-act="attach" data-dev="ecg">Attach ECG leads</button>
          <button class="btn" data-act="attach" data-dev="spo2">Attach SpO2 probe</button>
          <button class="btn" data-act="attach" data-dev="nibp">Attach NIBP cuff</button>
          <button class="btn btn-line" data-act="attach" data-dev="all">Attach all monitoring</button>
        </div>
      </section>`;
    return;
  }
  pane.innerHTML = `
    <section class="panel monitor-panel">
      <div class="mon-head">
        <span class="rhythm" id="rhythm">--</span>
        <span class="mon-state" id="mon-state"></span>
      </div>
      <canvas id="ecg" class="ecg" height="130"></canvas>
      <div class="mon-controls">
        <button class="btn btn-sm ${app.frozen ? 'btn-ghost' : ''}" data-act="freeze">${app.frozen ? 'Resume live' : 'Freeze'}</button>
        <button class="btn btn-sm" data-act="capture">Capture ECG</button>
      </div>
      <div class="vitals" id="vitals">${vitalsHtml(app.engine.v, m)}</div>
      <div class="btn-row">
        <button class="btn btn-sm" data-act="record-vitals">Record vital signs</button>
        <button class="btn btn-sm btn-line" data-act="attach-more">Attach remaining</button>
      </div>
    </section>
    <section class="panel">
      <h2>Other observations</h2>
      <div class="obs-grid" id="obs-grid"></div>
    </section>`;
  updateMonitor();
}

function updateMonitor() {
  const v = app.engine.v;
  const m = app.engine.p.monitor;
  const vit = $('#vitals');
  if (vit) vit.innerHTML = vitalsHtml(v, m);
  const rhythm = $('#rhythm');
  if (rhythm) rhythm.textContent = app.ecg.rhythmLabel();
  const state = $('#mon-state');
  if (state) {
    const alerts = [];
    if (m.spo2 && v.spo2 < 90) alerts.push('SpO2 low');
    if (m.ecg && (v.hr > 130 || v.hr < 50)) alerts.push('HR alarm');
    if (m.nibp && v.sbp < 90) alerts.push('BP low');
    state.textContent = alerts.join(' - ');
    state.classList.toggle('is-alarm', alerts.length > 0);
  }
  const obs = $('#obs-grid');
  if (obs) {
    obs.innerHTML = `
      <div class="obs"><span>Consciousness</span><strong>AVPU ${v.avpu} - GCS ${v.gcs}</strong></div>
      <div class="obs"><span>Capillary refill</span><strong>${v.capRefill} s</strong></div>
      <div class="obs"><span>Urine output</span><strong>${v.urineRate} mL/kg/h</strong></div>
      <div class="obs"><span>Work of breathing</span><strong>${Math.round(v.workOfBreathing * 100)}%</strong></div>
      <div class="obs"><span>Lactate (lab)</span><strong>${v.lactate} mmol/L</strong></div>
      <div class="obs"><span>Glucose</span><strong>${v.glucose} mmol/L</strong></div>`;
  }
}

/* ------------------------------------------------------------------ care tab */

function renderCarePane() {
  const pane = $('[data-pane="procedures"]');
  if (!pane) return;
  const procCards = ['auscultation', 'iv-cannulation', 'oxygen']
    .concat(app.scenario.id === 'er-asthma' ? ['nebuliser'] : [])
    .map((id) => {
      const run = app.procedureRuns.find((p) => p.id === id);
      const state = !run ? 'Not started' : run.done ? 'Completed' : `Step ${run.stepIndex + 1} of ${PROCEDURES[id].steps.length}`;
      return `<button class="card proc-card" data-act="proc" data-id="${id}">
        <strong>${PROCEDURES[id].label}</strong>
        <span class="muted">${PROCEDURES[id].intent}</span>
        <span class="pill ${run && run.done ? 'pill-ok' : ''}">${state}</span>
      </button>`;
    })
    .join('');

  const actions = `
    <button class="btn btn-line" data-act="intervention" data-kind="fluid">Fluid bolus 500 mL</button>
    <button class="btn btn-line" data-act="intervention" data-kind="antibiotic">Give antibiotic</button>
    <button class="btn btn-line" data-act="intervention" data-kind="position">Sit the patient upright</button>
    <button class="btn btn-line" data-act="intervention" data-kind="analgesia">Give analgesia</button>`;

  pane.innerHTML = `
    <section class="panel">
      <h2>Procedures</h2>
      <p class="muted">Each procedure is performed step by step. Nothing is recorded as done until you do it.</p>
      <div class="cards">${procCards}</div>
    </section>
    <section class="panel">
      <h2>Clinical actions</h2>
      <div class="btn-col">${actions}</div>
      <p class="muted" id="iv-state">${app.ivAccess ? 'IV access: in place.' : 'IV access: not established.'}</p>
    </section>
    <section class="panel">
      <h2>Finish</h2>
      <button class="btn btn-danger" data-act="end">End scenario and evaluate</button>
    </section>`;
}

/* ----------------------------------------------------------------- chart tab */

function renderChartPane() {
  const pane = $('[data-pane="chart"]');
  if (!pane) return;
  const r = app.record;
  const timeline = r.entries
    .slice()
    .reverse()
    .map((e) => `<li class="tl tl-${e.source}"><span class="tl-t">${formatSimTime(e.simTime)}</span><span class="tl-b">${escapeHtml(e.text)}</span><span class="tl-s">${e.source}</span></li>`)
    .join('');
  const vitalsRows = r.vitals
    .slice()
    .reverse()
    .map((v) => `<tr><td>${formatSimTime(v.simTime)}</td><td>${v.hr}</td><td>${v.sbp}/${v.dbp}</td><td>${v.rr}</td><td>${v.spo2}</td><td>${v.temp}</td></tr>`)
    .join('');
  const ecgRows = r.ecgEvents.map((e) => `<li>${formatSimTime(e.simTime)} - ${escapeHtml(e.interpretation || e.label)}</li>`).join('');

  pane.innerHTML = `
    <section class="panel">
      <h2>Nursing note</h2>
      <label class="lbl" for="note-summary">What you found, what you did, and how the patient responded</label>
      <textarea id="note-summary" rows="4" placeholder="Example: Hypoxic and tachycardic on arrival. Started 4 L nasal oxygen, sited 20G cannula in right forearm, 500 mL crystalloid running..."></textarea>
      <button class="btn" data-act="save-note">Save nursing note</button>
    </section>
    <section class="panel">
      <h2>SBAR handover</h2>
      <label class="lbl">Situation<textarea id="sbar-s" rows="2"></textarea></label>
      <label class="lbl">Background<textarea id="sbar-b" rows="2"></textarea></label>
      <label class="lbl">Assessment<textarea id="sbar-a" rows="2"></textarea></label>
      <label class="lbl">Recommendation<textarea id="sbar-r" rows="2"></textarea></label>
      <button class="btn" data-act="save-sbar">Save handover</button>
    </section>
    <section class="panel">
      <h2>Vital signs chart</h2>
      ${r.vitals.length ? `<table class="vtable"><thead><tr><th>Time</th><th>HR</th><th>BP</th><th>RR</th><th>SpO2</th><th>Temp</th></tr></thead><tbody>${vitalsRows}</tbody></table>` : '<p class="muted">No vital signs recorded yet.</p>'}
    </section>
    <section class="panel">
      <h2>ECG events</h2>
      ${ecgRows ? `<ul class="plain">${ecgRows}</ul>` : '<p class="muted">No ECG strips captured.</p>'}
    </section>
    <section class="panel">
      <h2>Clinical timeline</h2>
      <ul class="timeline">${timeline || '<li class="muted">Nothing recorded yet.</li>'}</ul>
    </section>`;
  const note = $('#note-summary');
  if (note && r.notes.length) note.value = r.notes[r.notes.length - 1].summary || '';
  if (r.sbar) {
    for (const k of ['situation', 'background', 'assessment', 'recommendation']) {
      const el = $(`#sbar-${k[0]}`);
      if (el) el.value = r.sbar[k] || '';
    }
  }
}

/* ------------------------------------------------------------------ scenario */

function startScenario(id) {
  const scenario = scenarioById(id);
  app.scenario = scenario;
  app.engine = createState({ ...scenario.patient.profile }, hashSeed(id));
  app.engine.scenarioId = id;
  app.ecg = new EcgGenerator(app.engine, hashSeed(id) + 11);
  app.record = new ClinicalRecord(scenario);
  app.procedureRuns = [];
  app.activeProcId = null;
  app.findings = [];
  app.ivAccess = false;
  app.allergiesChecked = false;
  app.flags = { hypoxiaLogged: false, lowGcsLogged: false };
  app.scriptDone = [];
  app.frozen = false;
  app.running = true;
  app.speed = 1;
  app.screen = 'sim';
  app.tab = 'patient';
  app.record.add({ simTime: 0, source: 'system', kind: 'event', text: `Patient arrived in the Emergency Department: ${scenario.patient.presentation}` });
  render();
  startClock();
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function startClock() {
  clearInterval(app.timer);
  app.timer = setInterval(() => {
    if (!app.running || app.screen !== 'sim') return;
    const engine = app.engine;
    step(engine, SIM_DT * app.speed);
    app.ecg.advance(SIM_DT * app.speed);
    runScript();
    watchCrossings();
    const clock = $('#clock');
    if (clock) clock.textContent = formatSimTime(engine.p.t);
    updateMonitor();
  }, TICK_MS);
}

function runScript() {
  const t = app.engine.p.t;
  app.scenario.script.forEach((beat, i) => {
    if (app.scriptDone.includes(i) || t < beat.at) return;
    app.scriptDone.push(i);
    if (app.scenario.id === 'er-asthma') {
      const nebulised = app.procedureRuns.some((p) => p.id === 'nebuliser' && p.done);
      if (!nebulised && beat.at >= 300) {
        app.engine.p.flags.silentChest = true;
        app.engine.p.flags.fatigue = true;
        app.engine.p.compliance = Math.min(app.engine.p.compliance, 0.45);
        app.engine.p.shunt = Math.min(0.35, app.engine.p.shunt + 0.08);
        logEvent(app.engine, 'system', 'deterioration', 'Respiratory effort is falling and the chest is quieter.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'The chest has become quiet and the patient is tiring. This is a deterioration, not an improvement.' });
        toast($('#toast-host'), 'The patient is tiring. Reassess now.', 'bad');
      }
      return;
    }
    if (app.scenario.id === 'er-sepsis-pneumonia') {
      app.engine.p.sepsisDrive = Math.min(1, app.engine.p.sepsisDrive + 0.06);
      app.engine.p.infection = Math.min(1, app.engine.p.infection + 0.05);
      app.record.add({ simTime: t, source: 'system', kind: 'event', text: beat.note });
    }
  });
}

function watchCrossings() {
  const v = app.engine.v;
  if (!app.flags.hypoxiaLogged && v.spo2 < 92) {
    app.flags.hypoxiaLogged = true;
    app.record.add({ simTime: app.engine.p.t, source: 'system', kind: 'event', text: `SpO2 fell below 92% (${v.spo2}%).` });
    toast($('#toast-host'), `SpO2 ${v.spo2}% - hypoxia`, 'warn');
  }
  if (!app.flags.lowGcsLogged && v.gcs <= 13) {
    app.flags.lowGcsLogged = true;
    app.record.add({ simTime: app.engine.p.t, source: 'system', kind: 'event', text: `Consciousness has fallen: AVPU ${v.avpu}, GCS ${v.gcs}.` });
    toast($('#toast-host'), `Consciousness falling (GCS ${v.gcs})`, 'warn');
  }
}

/* -------------------------------------------------------------------- ECG */

function startRaf() {
  cancelAnimationFrame(app.raf);
  const loop = () => {
    const canvas = $('#ecg');
    if (canvas && app.screen === 'sim') {
      drawEcg(canvas, app.ecg.strip(), { frozen: app.frozen, seconds: 6 });
    }
    app.raf = requestAnimationFrame(loop);
  };
  app.raf = requestAnimationFrame(loop);
}

/* -------------------------------------------------------------- procedures */

function openProcedure(id) {
  let run = app.procedureRuns.find((p) => p.id === id);
  if (!run) {
    run = startProcedure(id);
    app.procedureRuns.push(run);
  }
  app.activeProcId = id;
  renderProcedureModal();
}

function renderProcedureModal() {
  const host = $('#modal-host');
  const run = app.procedureRuns.find((p) => p.id === app.activeProcId);
  if (!host || !run) return;
  const def = PROCEDURES[run.id];
  if (run.done) {
    host.innerHTML = `<div class="modal-back"><div class="modal">
      <h2>${def.label}</h2>
      <p class="ok-line">Procedure complete.</p>
      ${run.errors.length ? `<p class="warn-line">${run.errors.length} step(s) needed correction along the way.</p>` : ''}
      <button class="btn" data-act="close-modal">Close</button>
    </div></div>`;
    return;
  }
  const stepDef = currentStep(run);
  const body = stepBody(run, stepDef);
  host.innerHTML = `<div class="modal-back"><div class="modal">
    <div class="modal-head"><h2>${def.label}</h2><button class="icon-btn" data-act="close-modal" aria-label="Close">x</button></div>
    <p class="muted">Step ${run.stepIndex + 1} of ${def.steps.length}</p>
    <p class="prompt">${stepDef.prompt}</p>
    ${body}
    <div id="proc-feedback" class="proc-feedback"></div>
  </div></div>`;
  wireStep(run, stepDef);
}

function stepBody(run, stepDef) {
  switch (stepDef.kind) {
    case 'choose':
      return `<div class="btn-col">${stepDef.options
        .map((o) => `<button class="btn btn-line" data-proc-choice="${o}">${prettyChoice(o)}</button>`)
        .join('')}</div>`;
    case 'multi':
      return `<div class="btn-col">${stepDef.options
        .map((o) => `<label class="chk"><input type="checkbox" value="${o}"> ${SUPPLY_TRAY.find((s) => s.id === o)?.label || o}</label>`)
        .join('')}</div><button class="btn" data-proc-multi>Confirm selection</button>`;
    case 'action':
      return `<button class="btn" data-proc-action>Perform this step</button>`;
    case 'range':
      return `<input type="range" id="proc-range" min="${stepDef.options.min}" max="${stepDef.options.max}" value="${Math.round((stepDef.options.min + stepDef.options.max) / 2)}" class="range">
        <div class="range-val"><span id="range-val">${Math.round((stepDef.options.min + stepDef.options.max) / 2)}</span> L/min</div>
        <button class="btn" data-proc-range>Confirm flow</button>`;
    case 'site':
      return `<div class="bodymap-wrap modal-map">${bodyMapHtml(null, { showLabels: false })}</div>
        <p class="muted">Tap a listening site on the chest.</p>`;
    case 'insert':
      return `<label class="lbl">Insertion angle: <strong id="angle-val">20</strong> degrees
        <input type="range" id="proc-angle" min="5" max="45" value="20" class="range"></label>
        <button class="btn btn-hold" id="btn-advance" data-hold="advance">Press and hold to advance</button>
        <div class="range-val">Advanced: <span id="advance-val">0</span></div>
        <button class="btn" data-proc-insert>Confirm insertion</button>`;
    default:
      return '';
  }
}

function prettyChoice(id) {
  return id
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace('Mg', 'mg')
    .replace('Salbutamol 5mg', 'Salbutamol 5 mg');
}

function wireStep(run, stepDef) {
  const host = $('#modal-host');
  const feedback = $('#proc-feedback', host);

  const apply = (choice) => {
    const res = applyProcedureAction(run, choice);
    const idx = app.procedureRuns.findIndex((p) => p.id === run.id);
    app.procedureRuns[idx] = res.proc;
    if (res.ok) {
      onProcedureProgress(res.proc, stepDef, choice);
      if (res.finished) onProcedureFinished(res.proc);
      renderProcedureModal();
      const fb = $('#proc-feedback');
      if (fb) {
        fb.textContent = res.feedback;
        fb.className = 'proc-feedback ok';
      }
    } else {
      const fb = $('#proc-feedback');
      if (fb) {
        fb.textContent = res.feedback;
        fb.className = 'proc-feedback bad';
      }
    }
  };

  host.querySelectorAll('[data-proc-choice]').forEach((b) => {
    b.addEventListener('click', () => apply(b.dataset.procChoice));
  });
  const multi = host.querySelector('[data-proc-multi]');
  if (multi) {
    multi.addEventListener('click', () => {
      const picked = [...host.querySelectorAll('input[type=checkbox]:checked')].map((c) => c.value);
      apply(picked);
    });
  }
  const action = host.querySelector('[data-proc-action]');
  if (action) action.addEventListener('click', () => apply(true));
  const rangeBtn = host.querySelector('[data-proc-range]');
  if (rangeBtn) {
    const slider = $('#proc-range');
    const val = $('#range-val');
    slider.addEventListener('input', () => {
      val.textContent = slider.value;
    });
    rangeBtn.addEventListener('click', () => apply(Number(slider.value)));
  }
  const angleSlider = $('#proc-angle');
  if (angleSlider) {
    angleSlider.addEventListener('input', () => {
      $('#angle-val').textContent = angleSlider.value;
    });
  }
  const hold = host.querySelector('[data-hold]');
  if (hold) {
    let advanceValue = 0;
    let timer = null;
    const valEl = $('#advance-val');
    const start = (e) => {
      e.preventDefault();
      clearInterval(timer);
      timer = setInterval(() => {
        advanceValue = Math.min(4, advanceValue + 0.12);
        if (valEl) valEl.textContent = advanceValue.toFixed(1);
        if (advanceValue > 0.9 && advanceValue < 1.4) {
          const fb = $('#proc-feedback');
          if (fb) {
            fb.textContent = 'Flashback of dark blood in the chamber.';
            fb.className = 'proc-feedback ok';
          }
        }
      }, 90);
    };
    const stop = () => clearInterval(timer);
    hold.addEventListener('pointerdown', start);
    hold.addEventListener('pointerup', stop);
    hold.addEventListener('pointerleave', stop);
    const confirm = host.querySelector('[data-proc-insert]');
    confirm.addEventListener('click', () => {
      stop();
      apply({ angle: Number(angleSlider.value), advance: advanceValue });
    });
  }
  // Site taps (body map inside the modal)
  host.querySelectorAll('.bm-hot').forEach((g) => {
    g.addEventListener('click', () => apply(g.dataset.site));
  });
}

function onProcedureProgress(run, stepDef, choice) {
  if (run.id === 'iv-cannulation') {
    if (stepDef.id === 'identify' && choice === 'check-id-band') {
      app.allergiesChecked = true;
      app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'observation', text: `Patient identified against the ID band. Allergy status checked: ${app.scenario.patient.allergies.join('; ')}.` });
    }
  }
  if (run.id === 'oxygen' && stepDef.id === 'apply') {
    const flow = run.data.flow || 4;
    const res = applyIntervention(app.engine, { type: 'oxygen', device: run.data.device, flow });
    app.record.recordIntervention(app.engine.p.t, res.message);
  }
  if (run.id === 'nebuliser' && stepDef.id === 'deliver') {
    app.engine.p.compliance = Math.min(1.2, app.engine.p.compliance + 0.22);
    app.engine.p.hr = Math.max(80, app.engine.p.hr - 12);
    logEvent(app.engine, 'trainee', 'medication', 'Nebulised salbutamol delivered');
    app.record.recordMedication(app.engine.p.t, { name: 'Salbutamol', dose: run.data.dose === 'salbutamol-2.5mg' ? '2.5 mg' : '5 mg', route: 'nebulised' });
  }
}

function onProcedureFinished(run) {
  if (run.id === 'iv-cannulation' && run.data.flashback) {
    app.ivAccess = true;
    app.record.recordIntervention(app.engine.p.t, 'Peripheral IV cannula sited in the right forearm (20G) and secured.');
  }
  if (run.id === 'auscultation' && run.data.recorded) {
    const sites = (run.data.sitesHeard || []).map((id) => siteById(id).label).join(', ');
    const findings = (run.data.sitesHeard || [])
      .map((id) => {
        const f = examine(app.engine, id, 'auscultate');
        return `${siteById(id).label}: ${f.text}`;
      })
      .join(' ');
    app.record.recordAssessment(app.engine.p.t, 'Auscultation', `${findings}`);
    app.findings.push({ site: sites, text: findings, t: app.engine.p.t });
    toast($('#toast-host'), 'Auscultation finding recorded', 'ok');
  }
}

/* --------------------------------------------------------------- interactions */

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (act === 'start') startScenario(el.dataset.id);
  else if (act === 'tab') setTab(el.dataset.tab);
  else if (act === 'technique') {
    app.examTechnique = el.dataset.t;
    document.querySelectorAll('[data-act="technique"]').forEach((b) => b.classList.toggle('is-on', b.dataset.t === app.examTechnique));
  } else if (act === 'attach') {
    attachMonitoring(el.dataset.dev);
  } else if (act === 'attach-more') {
    attachMonitoring('all');
  } else if (act === 'freeze') {
    app.frozen = !app.frozen;
    renderMonitorPane();
  } else if (act === 'capture') {
    openCapture();
  } else if (act === 'record-vitals') {
    recordVitals();
  } else if (act === 'check-id') {
    app.allergiesChecked = true;
    app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'observation', text: `ID band checked. Allergy status: ${app.scenario.patient.allergies.join('; ')}.` });
    toast($('#toast-host'), 'Identity and allergy status recorded', 'ok');
  } else if (act === 'proc') {
    openProcedure(el.dataset.id);
  } else if (act === 'close-modal') {
    $('#modal-host').innerHTML = '';
    app.activeProcId = null;
  } else if (act === 'intervention') {
    doIntervention(el.dataset.kind);
  } else if (act === 'save-note') {
    saveNote();
  } else if (act === 'save-sbar') {
    saveSbar();
  } else if (act === 'end') {
    endScenario();
  } else if (act === 'pause') {
    app.running = !app.running;
    el.textContent = app.running ? 'II' : '>';
  } else if (act === 'speed') {
    app.speed = app.speed === 1 ? 2 : app.speed === 2 ? 4 : 1;
    el.textContent = `${app.speed}x`;
  } else if (act === 'mute') {
    app.audio.init();
    app.audio.setMuted(!app.audio.muted);
    el.textContent = app.audio.muted ? 'muted' : 'sound';
  } else if (act === 'exit') {
    clearInterval(app.timer);
    cancelAnimationFrame(app.raf);
    app.screen = 'select';
    render();
  } else if (act === 'again') {
    startScenario(app.scenario.id);
  } else if (act === 'back-select') {
    app.screen = 'select';
    render();
  }
});

document.addEventListener('click', (ev) => {
  const hot = ev.target.closest('#bodymap .bm-hot');
  if (!hot || !app.engine) return;
  const siteId = hot.dataset.site;
  const technique = app.examTechnique;
  const res = examine(app.engine, siteId, technique);
  const out = $('#exam-result');
  if (!out) return;
  out.className = `exam-result ${res.tone === 'abnormal' ? 'is-abnormal' : res.tone === 'error' ? 'is-error' : ''}`;
  out.innerHTML = `<strong>${siteById(siteId).label} - ${technique}</strong><p>${res.text}</p>`;
  if (res.ok) {
    app.record.recordAssessment(app.engine.p.t, `${siteById(siteId).label} (${technique})`, res.text);
    if (res.sound) {
      app.audio.init();
      if (res.sound.type === 'heart') app.audio.playHeart(res.sound.rate, res.sound.rhythm === 'irregular', 5);
      else if (res.sound.type === 'bowel') app.audio.playBowel(4);
      else app.audio.playLung(res.sound.type, app.engine.v.rr, res.sound.intensity ?? 1, 5);
    }
  }
});

function attachMonitoring(dev) {
  const m = app.engine.p.monitor;
  const attach = (d) => {
    if (m[d]) return;
    m[d] = true;
    app.record.recordIntervention(app.engine.p.t, `Monitoring attached: ${d === 'ecg' ? 'ECG leads' : d === 'spo2' ? 'SpO2 probe' : 'NIBP cuff'}.`);
  };
  if (dev === 'all') ['ecg', 'spo2', 'nibp'].forEach(attach);
  else attach(dev);
  renderMonitorPane();
  startRaf();
  updateMonitor();
}

function recordVitals() {
  const v = app.engine.v;
  app.record.recordVitals(app.engine.p.t, { hr: v.hr, sbp: v.sbp, dbp: v.dbp, rr: v.rr, spo2: v.spo2, temp: v.temp });
  toast($('#toast-host'), 'Vital signs recorded in the chart', 'ok');
}

function openCapture() {
  const host = $('#modal-host');
  const options = ['Sinus rhythm', 'Sinus tachycardia', 'Sinus bradycardia', 'Atrial fibrillation', 'SVT', 'Ventricular tachycardia', 'Ventricular fibrillation', 'Asystole'];
  host.innerHTML = `<div class="modal-back"><div class="modal">
    <div class="modal-head"><h2>ECG event record</h2><button class="icon-btn" data-act="close-modal">x</button></div>
    <p class="muted">Strip captured at ${formatSimTime(app.engine.p.t)}. The patient keeps evolving while you document.</p>
    <label class="lbl">Your interpretation
      <select id="ecg-interp">${options.map((o) => `<option>${o}</option>`).join('')}</select>
    </label>
    <label class="lbl">Clinical note<textarea id="ecg-note" rows="2" placeholder="What did you see and what did you do?"></textarea></label>
    <button class="btn" data-act="save-ecg">Save ECG event</button>
  </div></div>`;
  $('#modal-host').querySelector('[data-act="save-ecg"]').addEventListener('click', () => {
    const interp = $('#ecg-interp').value;
    const note = $('#ecg-note').value;
    const capture = app.ecg.capture({ interpretation: interp, note });
    app.record.recordEcg(app.engine.p.t, capture);
    $('#modal-host').innerHTML = '';
    toast($('#toast-host'), 'ECG event saved to the record', 'ok');
  });
}

function doIntervention(kind) {
  if (kind === 'fluid') {
    if (!app.ivAccess) {
      toast($('#toast-host'), 'No IV access. Site a cannula first.', 'bad');
      return;
    }
    const res = applyIntervention(app.engine, { type: 'fluid', ml: 500 });
    app.record.recordIntervention(app.engine.p.t, res.message);
    toast($('#toast-host'), '500 mL crystalloid running', 'ok');
    return;
  }
  if (kind === 'antibiotic') {
    if (!app.allergiesChecked) {
      const proceed = window.confirm('You have not checked the allergy status. Give the antibiotic anyway?');
      if (!proceed) return;
      app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'event', text: 'Antibiotic given without checking allergy status.' });
    }
    if (!app.ivAccess) {
      toast($('#toast-host'), 'No IV access. Give it IM or site a cannula first.', 'warn');
    }
    const name = app.scenario.id === 'er-asthma' ? 'Hydrocortisone' : 'Ceftriaxone';
    const dose = app.scenario.id === 'er-asthma' ? '100 mg' : '2 g';
    applyIntervention(app.engine, { type: 'antibiotic' });
    app.record.recordMedication(app.engine.p.t, { name, dose, route: app.ivAccess ? 'IV' : 'IM' });
    toast($('#toast-host'), `${name} given`, 'ok');
    return;
  }
  if (kind === 'position') {
    const res = applyIntervention(app.engine, { type: 'position', position: 'upright' });
    app.record.recordIntervention(app.engine.p.t, res.message);
    toast($('#toast-host'), 'Patient sat upright', 'ok');
    return;
  }
  if (kind === 'analgesia') {
    const res = applyIntervention(app.engine, { type: 'analgesia' });
    app.record.recordIntervention(app.engine.p.t, res.message);
    toast($('#toast-host'), 'Analgesia given', 'ok');
  }
}

function saveNote() {
  const summary = $('#note-summary').value.trim();
  if (summary.length < 5) {
    toast($('#toast-host'), 'Write the note first.', 'bad');
    return;
  }
  app.record.writeNote(app.engine.p.t, { summary });
  toast($('#toast-host'), 'Nursing note saved', 'ok');
  renderChartPane();
}

function saveSbar() {
  const sbar = {
    situation: $('#sbar-s').value.trim(),
    background: $('#sbar-b').value.trim(),
    assessment: $('#sbar-a').value.trim(),
    recommendation: $('#sbar-r').value.trim(),
  };
  if (!sbar.situation || !sbar.recommendation) {
    toast($('#toast-host'), 'Situation and recommendation are the minimum for a handover.', 'bad');
    return;
  }
  app.record.writeSbar(app.engine.p.t, sbar);
  toast($('#toast-host'), 'Handover saved', 'ok');
  renderChartPane();
}

/* --------------------------------------------------------------- evaluation */

function endScenario() {
  clearInterval(app.timer);
  cancelAnimationFrame(app.raf);
  app.running = false;
  const result = evaluate({ scenario: app.scenario, state: app.engine, record: app.record, procedures: app.procedureRuns });
  app.result = result;
  app.screen = 'eval';
  render();
}

function renderEval() {
  const r = app.result;
  const itemRows = r.items
    .map((i) => `<li class="ev ev-${i.status}">
      <div class="ev-top"><strong>${i.label}</strong><span class="ev-badge">${i.status}</span></div>
      <p>${i.explanation}</p>
    </li>`)
    .join('');
  const domainRows = Object.values(r.domains)
    .map((d) => `<div class="dom"><span>${d.label}</span><div class="bar"><i style="width:${d.score}%"></i></div><b>${d.score}%</b></div>`)
    .join('');
  const safety = r.safety.length
    ? r.safety.map((s) => `<li><strong>${s.label}</strong> - ${s.explanation}</li>`).join('')
    : '<li>No critical safety errors detected.</li>';

  root().innerHTML = `
    <header class="topbar"><h1>Evaluation</h1></header>
    <main class="screen">
      <section class="panel score-panel">
        <div class="score"><span>${r.score}%</span><small>${r.band}</small></div>
        <p>${r.narrative}</p>
      </section>
      <section class="panel">
        <h2>Domains</h2>
        ${domainRows}
      </section>
      <section class="panel">
        <h2>Patient safety</h2>
        <ul class="plain">${safety}</ul>
      </section>
      <section class="panel">
        <h2>Every action, explained</h2>
        <ul class="evlist">${itemRows}</ul>
      </section>
      <section class="panel">
        <h2>References used for this scenario</h2>
        <ul class="plain">${app.scenario.references.map((x) => `<li>${x}</li>`).join('')}</ul>
        <p class="muted">${r.disclaimer}</p>
      </section>
      <section class="panel btn-row">
        <button class="btn" data-act="again">Repeat this scenario</button>
        <button class="btn btn-line" data-act="back-select">Choose another patient</button>
      </section>
    </main>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

render();
