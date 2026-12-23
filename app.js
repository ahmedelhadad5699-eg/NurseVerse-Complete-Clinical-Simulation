/**
 * Application shell: state, screens, wiring.
 *
 * This layer owns the simulation clock and connects the physiology engine to the
 * monitor, the examination, the procedures, the record and the evaluation. It
 * contains no clinical rules of its own.
 */

import { createState, step, applyIntervention, logEvent, advance } from './engine.js?v=80';
import { EcgGenerator, rhythmMetrics, qrsWidth, caliperMs, LEADS } from './ecg.js?v=80';
import { SCENARIOS, DEPARTMENTS, scenarioById, departmentById } from './patient.js?v=80';
import { examine, siteById } from './findings.js?v=80';
import { PROCEDURES, SUPPLY_TRAY, startProcedure, applyProcedureAction, currentStep } from './procedures.js?v=80';
import { ClinicalRecord, formatSimTime } from './docs.js?v=80';
import { evaluate } from './evaluate.js?v=80';
import { ClinicalAudio } from './audio.js?v=80';
import { drawEcg, drawTwelveLead, drawVentTraces, bodyMapHtml, vitalsHtml, toast } from './ui.js?v=80';
import { PHOTOS } from './photos.js?v=80';
import { loadRoom, isRoom } from './rooms.js?v=80';
import { VENT_MODES, ventAlarms, ventWaveforms, defaultVent } from './vent.js?v=80';
import { BEDSIDE_EFFECTS, hasEquipment, missingEquipment, applyBedsideEffect } from './effects.js?v=80';
import { PROCEDURE_RECORDS } from './procedure-records.js?v=80';
import { FORMULARY, drugById, checkFiveRights, administer, isIndicated } from './meds.js?v=80';
import { labPanel, panelSummary, criticalResults } from './labs.js?v=80';
import { renderBedside, updateBedside, zoneFromPoint, auscultateAt, PHOTO_URL } from './bedside.js?v=80';
import { enterFullscreen, exitFullscreen, isFullscreen, canFullscreen, watchFullscreen } from './fullscreen.js?v=80';
import { SUPPLY_CATEGORIES, supplyById, ALL_SUPPLIES } from './supplies.js?v=80';

const TICK_MS = 200;
const SIM_DT = 0.25;

const app = {
  photo: '',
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
  held: {},
  equipment: { iv: false, oxygen: null, suction: false, catheter: false, wound: false },
  procSheet: false,
  bedsideReading: null,
  labResult: null,
  medDraft: null,
  allergiesChecked: false,
  flags: { hypoxiaLogged: false, lowGcsLogged: false },
  scriptDone: [],
  lastVitals: null,
  raf: 0,
  timer: 0,
  tool: 'stethoscope',
  zoom: 1.12,
  lead: 'II',
  calipers: false,
  caliperA: null,
  caliperB: null,
  panY: 34,
  placement: { nx: 0.36, ny: 0.56 },
  hitZone: null,
};

const $ = (sel, root = document) => root.querySelector(sel);
const root = () => $('#app');

/* ------------------------------------------------------------------ screens */

/** Fullscreen is a mode: the tap asks for it, and everything keeps working if it is refused. */
async function toggleFullscreen() {
  const btn = document.querySelector('[data-act="fullscreen"]');
  if (!canFullscreen()) {
    toast($('#toast-host'), 'This browser will not go fullscreen. The simulation still works like this.', 'warn');
    return;
  }
  if (isFullscreen()) {
    const left = await exitFullscreen();
    if (left && app.screen === 'sim') render();
    if (!left) toast($('#toast-host'), 'Use the browser back gesture to leave fullscreen.', 'warn');
    return;
  }
  // A history entry so the Android back gesture leaves fullscreen first instead
  // of leaving the page. Where the browser does not allow it, the Exit button is
  // the way out and nothing here pretends otherwise.
  try {
    if (!history.state || !history.state.fs) history.pushState({ fs: true }, '');
  } catch (err) { /* no history API: the button is still there */ }
  const entered = await enterFullscreen(document.documentElement);
  if (!entered) {
    toast($('#toast-host'), 'The browser refused fullscreen. The simulation still works like this.', 'warn');
    return;
  }
  // The layout has to settle before anything is measured or drawn.
  if (app.screen === 'sim') render();
  requestAnimationFrame(() => {
    if (btn) btn.setAttribute('aria-label', 'Leave fullscreen');
  });
}

function syncFullscreenButton() {
  const btn = document.querySelector('.tb-right [data-act="fullscreen"]');
  if (!btn) return;
  btn.innerHTML = isFullscreen() ? '&#10539;' : '&#9974;';
  btn.setAttribute('aria-label', isFullscreen() ? 'Leave fullscreen' : 'Fullscreen');
}

function onViewportChange() {
  // Orientation change or a resize: redraw what is on screen, keep the case state.
  syncFullscreenButton();
  if (app.screen === 'sim') {
    renderMonitorPane();
    renderPatientPane();
  }
}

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
        <p class="muted">One shared patient engine powers every department. ${SCENARIOS.length} cases are built across ${new Set(SCENARIOS.map((c) => c.department)).size} of the ${DEPARTMENTS.length} departments; the rest are declared with what they still need.</p>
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
        ${isFullscreen() ? '<button class="icon-btn fs-back" data-act="exit-fullscreen" aria-label="Leave fullscreen and go back to the simulation">Exit</button>' : ''}
        <button class="icon-btn" data-act="exit" aria-label="Leave scenario">&#8592;</button>
        <div>
          <h1>${(window.innerWidth <= 430 ? s.patient.name.replace(/^(Mr|Mrs|Ms|Miss|Dr)\.\s+/, '') : s.patient.name)} - ${s.patient.age}${s.patient.sex === 'male' ? 'M' : 'F'}</h1>
          <p class="sub">${window.innerWidth <= 430 ? dept.name : `${dept.name} - ${s.title}`}</p>
        </div>
      </div>
      <div class="tb-right">
        <span class="clock" id="clock">00:00</span>
        <button class="icon-btn" id="btn-pause" data-act="pause" aria-label="Pause">${app.running ? 'II' : '>'}</button>
        <button class="icon-btn" data-act="speed" aria-label="Speed">${app.speed}x</button>
        <button class="icon-btn" data-act="mute" aria-label="Sound">${app.audio.muted ? 'muted' : 'sound'}</button>
        <button class="icon-btn fs-btn" data-act="fullscreen" aria-label="${isFullscreen() ? 'Leave fullscreen' : 'Fullscreen'}">${isFullscreen() ? '&#10539;' : '&#9974;'}</button>
      </div>
    </header>
    <div id="toast-host"></div>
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
    <div id="modal-host"></div>`;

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
  // Panes hold live data, so switching to one has to rebuild it. Without this
  // the chart kept showing whatever it had at scenario start - an ECG saved a
  // minute ago never appeared.
  if (tab === 'chart') renderChartPane();
  else if (tab === 'monitor') renderMonitorPane();
  else if (tab === 'patient') renderPatientPane();
  if (tab === 'monitor' || tab === 'patient') startRaf();
}

/* --------------------------------------------------------------- patient tab */

function renderPatientPane() {
  const s = app.scenario;
  const p = s.patient;
  const pane = $('[data-pane="patient"]');
  if (!pane) return;
  pane.innerHTML = `
    <section class="panel bedside-panel">
      ${renderBedside(app.engine, { held: app.held, photo: app.photo })}
      <div class="bs-controls">
        <button class="bs-ctl" data-act="zoom" data-dir="in" aria-label="Zoom in">+</button>
        <button class="bs-ctl" data-act="zoom" data-dir="out" aria-label="Zoom out">&#8722;</button>
        <button class="bs-ctl" data-act="pan" data-dir="up" aria-label="Look up">&#9650;</button>
        <button class="bs-ctl" data-act="pan" data-dir="down" aria-label="Look down">&#9660;</button>
        <button class="bs-ctl wide" data-act="supplies">Supplies</button>
      </div>
      <div id="bs-sheet" class="bs-sheet"></div>
    </section>
    <section class="panel">
      <h2>Handover</h2>
      <p>${s.briefing}</p>
      <dl class="facts">
        <div><dt>Presenting</dt><dd>${p.presentation}</dd></div>
        <div><dt>History</dt><dd>${p.history.join(', ')}</dd></div>
        <div><dt>Allergies</dt><dd>${p.allergies.join(', ')}</dd></div>
      </dl>
      <button class="btn btn-line" data-act="check-id">Check ID band and allergy status</button>
    </section>
    <section class="panel">
      <h2>Findings</h2>
      <div id="finding-list" class="finding-list">${app.findings.length ? app.findings.map((f) => `<p><strong>${f.site}</strong> - ${escapeHtml(f.text)}</p>`).join('') : '<p class="muted">Nothing recorded yet. Touch the patient with an instrument.</p>'}</div>
    </section>`;
  wireBedside();
  updateBedside($('#bedside'), app.engine, app.engine.p.t, { placement: app.placement, hitZone: app.hitZone, tool: app.tool, equipment: app.equipment });
  restoreReading();
}

/* ------------------------------------------------------------- bedside view */

/**
 * The last thing an instrument said, kept across re-renders so a reading does
 * not vanish the moment the pane is rebuilt.
 */
function setReading(html, className = 'bs-reading') {
  app.bedsideReading = { html, className };
  restoreReading();
}

function restoreReading() {
  const el = $('#bs-reading');
  if (!el) return;
  if (app.bedsideReading) {
    el.className = app.bedsideReading.className;
    el.innerHTML = app.bedsideReading.html;
  }
}

function wireBedside() {
  const stage = $('#bs-stage');
  if (!stage) return;

  const point = (ev) => {
    const r = stage.getBoundingClientRect();
    const nx = (ev.clientX - r.left) / r.width;
    const ny = (ev.clientY - r.top) / r.height;
    return { nx: Math.min(1, Math.max(0, nx)), ny: Math.min(1, Math.max(0, ny)) };
  };

  const move = (ev) => {
    app.placement = point(ev);
    const zone = zoneFromPoint(app.placement.nx, app.placement.ny);
    app.hitZone = zone;
    updateBedside($('#bedside'), app.engine, app.engine.p.t, { placement: app.placement, hitZone: zone, tool: app.tool, equipment: app.equipment });
  };

  stage.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    move(ev);
    stage.setPointerCapture?.(ev.pointerId);
  });
  stage.addEventListener('pointermove', (ev) => {
    if (ev.buttons === 1 || ev.pointerType === 'touch') move(ev);
  });
  stage.addEventListener('pointerup', (ev) => {
    move(ev);
    applyToolAt(app.placement, app.hitZone);
  });

  document.querySelectorAll('[data-tool]').forEach((b) => {
    b.addEventListener('click', () => {
      app.tool = b.dataset.tool;
      document.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('is-on', x === b));
      const chip = $('#bs-chip');
      if (chip) {
        chip.textContent =
          app.tool === 'stethoscope'
            ? 'Touch the chest where you listen'
            : app.tool === 'thermometer'
              ? 'Touch the patient to take a temperature'
              : app.tool === 'glucometer'
                ? 'Touch a fingertip to check blood glucose'
                : 'Touch the arm to cycle the blood pressure cuff';
      }
      updateBedside($('#bedside'), app.engine, app.engine.p.t, { placement: app.placement, hitZone: app.hitZone, tool: app.tool, equipment: app.equipment });
    });
  });
}

function applyToolAt(placement, zone) {
  const reading = $('#bs-reading');
  const v = app.engine.v;
  if (app.tool === 'stethoscope') {
    const res = auscultateAt(app.engine, zone, { examine });
    if (reading) {
      setReading(`<b>${res.label || 'Not a listening site'}</b><span>${escapeHtml(res.text)}</span>`,
        `bs-reading ${res.tone === 'abnormal' ? 'is-abnormal' : res.tone === 'error' ? 'is-error' : ''}`);
    }
    if (res.ok) {
      app.record.recordAssessment(app.engine.p.t, `Auscultation ${res.label}`, res.text);
      app.findings.push({ site: res.label, text: res.text, t: app.engine.p.t });
      app.audio.init();
      if (res.sound) app.audio.playLung(res.sound.type, v.rr, res.sound.intensity ?? 1, 4);
      const list = $('#finding-list');
      if (list) list.innerHTML = app.findings.map((f) => `<p><strong>${f.site}</strong> - ${escapeHtml(f.text)}</p>`).join('');
    }
    return;
  }
  if (app.tool === 'thermometer') {
    app.record.recordVitals(app.engine.p.t, { hr: v.hr, sbp: v.sbp, dbp: v.dbp, rr: v.rr, spo2: v.spo2, temp: v.temp });
    if (reading) setReading(`<b>Temperature</b><span>${v.temp} C</span>`);
    toast($('#toast-host'), `Temperature ${v.temp} C recorded`, 'ok');
    return;
  }
  if (app.tool === 'glucometer') {
    if (reading) setReading(`<b>Blood glucose</b><span>${v.glucose} mmol/L</span>`);
    app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'observation', text: `Capillary blood glucose ${v.glucose} mmol/L.` });
    return;
  }
  if (app.tool === 'nibp') {
    app.engine.p.monitor.nibp = true;
    if (reading) setReading(`<b>Blood pressure</b><span>${v.sbp}/${v.dbp} mmHg (MAP ${v.map})</span>`);
    app.record.recordVitals(app.engine.p.t, { hr: v.hr, sbp: v.sbp, dbp: v.dbp, rr: v.rr, spo2: v.spo2, temp: v.temp });
    return;
  }
}

/* --------------------------------------------------------------- monitor tab */

/** The numbers as a bedside monitor prints them: one line, big, colour-coded. */
function monitorNumbersHtml(v, m) {
  const cell = (label, value, unit, cls) => `
    <div class="scr-num ${cls}">
      <span class="scr-label">${label}</span>
      <b>${value}</b>
      <span class="scr-unit">${unit}</span>
    </div>`;
  const hr = m.ecg ? Math.round(v.hr) : '--';
  const spo2 = m.spo2 ? Math.round(v.spo2) : '--';
  const bp = m.nibp ? `${Math.round(v.sbp)}/${Math.round(v.dbp)}` : '--/--';
  const rr = Math.round(v.rr);
  return `${cell('HR', hr, 'bpm', 'scr-hr')}${cell('SpO2', spo2, '%', 'scr-spo2')}${cell('NIBP', bp, 'mmHg', 'scr-bp')}${cell('RR', rr, '/min', 'scr-rr')}`;
}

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
      <div class="machine" style="background-image:url('${PHOTOS.monitorPlate}')">
        <div class="machine-screen">
          <div class="scr-top">
            <span class="scr-rhythm" id="rhythm">--</span>
            <span class="scr-state" id="mon-state"></span>
          </div>
          <canvas id="ecg" class="ecg" height="130"></canvas>
          <canvas id="ecg12" class="ecg12" height="300" style="display:none"></canvas>
          <div class="scr-nums" id="scr-nums">${monitorNumbersHtml(app.engine.v, m)}</div>
        </div>
      </div>
      <div class="lead-row">
        <button class="lead-btn is-on" data-act="lead" data-lead="II">II</button>
        <button class="lead-btn" data-act="lead" data-lead="V1">V1</button>
        <button class="lead-btn" data-act="lead" data-lead="12">12-lead</button>
        <button class="lead-btn" data-act="calipers">Calipers</button>
      </div>
      <div class="caliper-read" id="caliper-read"></div>
      <div class="mon-controls">
        <button class="btn btn-sm ${app.frozen ? 'btn-ghost' : ''}" data-act="freeze">${app.frozen ? 'Resume live' : 'Freeze'}</button>
        <button class="btn btn-sm" data-act="capture">Capture ECG</button>
      </div>
      <div class="btn-row">
        <button class="btn btn-sm" data-act="record-vitals">Record vital signs</button>
        <button class="btn btn-sm btn-line" data-act="attach-more">Attach remaining</button>
      </div>
    </section>
    ${ventPanelHtml()}
    <section class="panel">
      <h2>Other observations</h2>
      <div class="obs-grid" id="obs-grid"></div>
    </section>`;
  wireCalipers();
  updateMonitor();
}

const VENT_SETTINGS = [
  { key: 'fio2', label: 'FiO2', min: 0.21, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'peep', label: 'PEEP', min: 0, max: 20, step: 1, fmt: (v) => `${v} cmH2O` },
  { key: 'vt', label: 'Tidal volume', min: 200, max: 850, step: 25, fmt: (v) => `${v} mL` },
  { key: 'rate', label: 'Set rate', min: 4, max: 35, step: 1, fmt: (v) => `${v} /min` },
  { key: 'ie', label: 'I:E', min: 1, max: 4, step: 1, fmt: (v) => `1:${v}` },
  { key: 'ps', label: 'Pressure support', min: 0, max: 25, step: 2, fmt: (v) => `${v} cmH2O` },
  { key: 'flow', label: 'Insp. flow', min: 20, max: 80, step: 5, fmt: (v) => `${v} L/min` },
];

function ventMeasHtml(v) {
  if (!v.on) return '<p class="muted">Ventilator on standby. Settings do nothing until it is running.</p>';
  const d = v.d || {};
  const row = (label, value) => `<div class="obs"><span>${label}</span><strong>${value}</strong></div>`;
  return row('Peak pressure', `${d.pip ?? '--'} cmH2O`)
    + row('Plateau pressure', `${d.pplat ?? '--'} cmH2O`)
    + row('Mean pressure', `${d.pmean ?? '--'} cmH2O`)
    + row('Exhaled Vt', `${d.vtEff ?? '--'} mL (${d.mlPerKg ?? '--'} mL/kg)`)
    + row('Minute volume', `${d.ve ?? '--'} L/min`)
    + row('Compliance', `${d.compliance ?? '--'} mL/cmH2O`)
    + row('Auto-PEEP', `${d.autoPeep ?? 0} cmH2O`)
    + row('Patient effort', `${Math.round((d.patientWork || 0) * 100)}%`);
}

function ventAlarmHtml(v) {
  const alarms = ventAlarms(v, v.d || {}, app.engine.p);
  if (!alarms.length) return v.on ? '<span class="alarm alarm-ok">No ventilator alarms</span>' : '';
  return alarms.map((a) => `<span class="alarm alarm-${a.level}">${escapeHtml(a.text)}</span>`).join('');
}

function ventPanelHtml() {
  const v = app.engine.p.vent || defaultVent();
  const mode = VENT_MODES.find((m) => m.id === v.mode) || VENT_MODES[0];
  return `
    <section class="panel vent-panel">
      <div class="mon-head">
        <span class="rhythm">Ventilator</span>
        <span class="mon-state ${v.on ? 'is-alarm' : ''}" id="vent-state">${v.on ? `${mode.label} - running` : 'Standby'}</span>
      </div>
      ${v.tube ? '' : `<p class="muted">No airway secured. The ventilator cannot ventilate a patient without a tube.</p>
        <button class="btn" data-act="vent-intubate">Secure the airway (intubate)</button>`}
      <div class="vent-alarms" id="vent-alarms">${ventAlarmHtml(v)}</div>
      <canvas id="vent-wave" class="vent-wave" height="150"></canvas>
      <div class="vent-legend"><span class="lg lg-p">Pressure cmH2O</span><span class="lg lg-f">Flow L/s</span><span class="lg lg-v">Volume mL</span></div>
      <div class="lead-row vent-modes">
        ${VENT_MODES.map((m) => `<button class="lead-btn ${v.mode === m.id ? 'is-on' : ''}" data-act="vent-mode" data-mode="${m.id}">${m.label}</button>`).join('')}
      </div>
      <p class="muted vent-desc">${escapeHtml(mode.desc)}</p>
      <div class="vent-settings">
        ${VENT_SETTINGS.map((st) => `
          <div class="vent-row">
            <span class="vent-lbl">${st.label}</span>
            <button class="step-btn" data-act="vent-set" data-key="${st.key}" data-dir="-1" aria-label="decrease ${st.label}">-</button>
            <span class="vent-val" id="vent-val-${st.key}">${st.fmt(v[st.key])}</span>
            <button class="step-btn" data-act="vent-set" data-key="${st.key}" data-dir="1" aria-label="increase ${st.label}">+</button>
          </div>`).join('')}
      </div>
      <div class="obs-grid" id="vent-meas">${ventMeasHtml(v)}</div>
      <button class="btn ${v.on ? 'btn-line' : ''}" data-act="vent-toggle">${v.on ? 'Stop ventilation' : 'Start ventilation'}</button>
    </section>`;
}

function updateVent() {
  const p = app.engine.p;
  if (!p.vent) return;
  const meas = $('#vent-meas');
  if (meas) meas.innerHTML = ventMeasHtml(p.vent);
  const alarms = $('#vent-alarms');
  if (alarms) alarms.innerHTML = ventAlarmHtml(p.vent);
  const state = $('#vent-state');
  if (state && p.vent.on) {
    const mode = VENT_MODES.find((m) => m.id === p.vent.mode) || VENT_MODES[0];
    state.textContent = `${mode.label} - running`;
  }
}

function wireCalipers() {
  const bind = (canvas, secondsFor) => {
    if (!canvas) return;
    canvas.addEventListener('click', (ev) => {
      if (!app.calipers) return;
      const r = canvas.getBoundingClientRect();
      const seconds = secondsFor(r);
      const x = ev.clientX - r.left;
      if (app.caliperA === null || app.caliperB !== null) {
        app.caliperA = x;
        app.caliperB = null;
      } else {
        app.caliperB = x;
      }
      const read = $('#caliper-read');
      if (app.caliperA !== null && app.caliperB !== null && read) {
        const ms = caliperMs(app.caliperA, app.caliperB, r.width, seconds);
        const bpm = ms > 0 ? Math.round(60000 / ms) : 0;
        read.textContent = `Interval ${ms} ms${ms > 250 ? ` (${bpm} bpm if this is RR)` : ''}`;
      } else if (read) {
        read.textContent = 'First point set. Tap the second point.';
      }
    });
  };
  // Single-lead strip: the whole width is `seconds` of paper.
  bind($('#ecg'), () => 6);
  // Twelve-lead grid: each of the four columns is one lead, and one column is
  // 2.5 s of paper. Measuring inside a column is what a student actually does.
  bind($('#ecg12'), (r) => 2.5 * (r.width > 0 ? 4 : 4));
}

function updateMonitor() {
  const v = app.engine.v;
  const m = app.engine.p.monitor;
  const vit = $('#scr-nums');
  if (vit) vit.innerHTML = monitorNumbersHtml(v, m);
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
  // The procedures a case needs come from the case, not from a fixed list:
  // a post-op patient needs the wound dressed, a catheterised patient needs the
  // catheter, and the asthma case needs the nebuliser.
  const procIds = ['auscultation', 'iv-cannulation', 'oxygen']
    .concat(app.scenario.problem === 'asthma' ? ['nebuliser'] : [])
    .concat((app.scenario.expected || []).some((e) => e.id === 'wound') ? ['wound-dressing'] : [])
    .concat(app.scenario.problem === 'urosepsis' ? ['catheterisation'] : [])
    .concat(['pneumonia', 'retained-secretions'].includes(app.scenario.problem) ? ['suction'] : [])
    .concat(app.scenario.problem === 'cdiff' ? ['ppe-doff'] : [])
    .concat(app.scenario.problem === 'theatre-count' ? ['who-checklist'] : [])
    .concat(app.scenario.problem === 'dialysis-hypotension' ? ['dialysis-session'] : [])
    .filter((id) => PROCEDURES[id]);
  const procCards = procIds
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

  // A 1.4 kg baby is not given a 500 mL fluid bolus or sat upright like an
  // adult: the adult actions only appear on the cases that are adults.
  const adultCase = app.scenario.problem !== 'apnoea';
  const actions = `
    ${adultCase ? '<button class="btn btn-line" data-act="intervention" data-kind="fluid">Fluid bolus 500 mL</button>' : ''}
    ${adultCase ? '<button class="btn btn-line" data-act="intervention" data-kind="antibiotic">Give antibiotic</button>' : ''}
    ${adultCase ? '<button class="btn btn-line" data-act="intervention" data-kind="position">Sit the patient upright</button>' : ''}
    ${adultCase ? '<button class="btn btn-line" data-act="assess-pain">Assess pain score</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'neuro-obs') ? '<button class="btn btn-line" data-act="neuro-obs">Record the GCS and pupils</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'escalation') ? `<button class="btn btn-line" data-act="escalate">${escapeHtml(app.scenario.escalationLabel || 'Escalate to the team')}</button>` : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'last-well') ? '<button class="btn btn-line" data-act="last-well">Establish when he was last known well</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'falls') ? '<button class="btn btn-line" data-act="falls-screen">Screen for delirium and falls risk (4AT)</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'symptoms') ? '<button class="btn btn-line" data-act="ask-symptoms">Ask him whether he is dizzy</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'bleed-volume') ? '<button class="btn btn-line" data-act="drain-check">Look at the wound and measure the drain</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'feeding') ? '<button class="btn btn-line" data-act="feed-check">Watch a feed and weigh him</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'weight') ? '<button class="btn btn-line" data-act="weigh-child">Weigh him</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'fluid-weight') ? `<button class="btn btn-line" data-act="weight-bolus">Give ${Math.round(20 * (app.scenario.patient.weightKg || 12))} mL (20 mL/kg) of crystalloid</button>` : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'oral-rehydration') ? '<button class="btn btn-line" data-act="oral-fluid">Give oral rehydration solution in small sips</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'fetal-heart') ? '<button class="btn btn-line" data-act="fetal-heart">Listen to the fetal heart with the Doppler</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'left-lateral') ? '<button class="btn btn-line" data-act="left-lateral">Turn her onto her left side</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'stop-oxytocin') ? '<button class="btn btn-line" data-act="stop-oxytocin">Stop the oxytocin</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'urine-protein') ? '<button class="btn btn-line" data-act="urine-protein">Test her urine for protein</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'minimise-stimulation') ? '<button class="btn btn-line" data-act="quiet-room">Move her to a quiet side room and keep handling to a minimum</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'burn-area') ? '<button class="btn btn-line" data-act="burn-area">Estimate the burn area and write it down</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'cool-burn') ? '<button class="btn btn-line" data-act="cool-burn">Cool the burn with running water for twenty minutes</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'fluid-burn') ? '<button class="btn btn-line" data-act="burn-fluid">Start the Parkland fluid</button>' : ''}
    ${app.scenario.problem === 'burns' ? '<button class="btn btn-line" data-act="ice-burn">Put ice on the burn</button>' : ''}
    ${adultCase ? '<button class="btn btn-line" data-act="intervention" data-kind="analgesia">Give analgesia</button>' : ''}
    ${app.engine.p.vent && app.engine.p.vent.on ? '<button class="btn btn-line" data-act="assess-sedation">Assess sedation (RASS)</button><button class="btn btn-line" data-act="check-art-line">Check the arterial line</button>' : ''}
    ${app.scenario.problem === 'cdiff' ? '<button class="btn btn-line" data-act="hand-wash">Wash hands with soap and water</button><button class="btn btn-line" data-act="hand-gel">Use alcohol gel</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'weight-dose') ? '<button class="btn btn-line" data-act="weight-dose">Check the dose against the weight</button>' : ''}
    ${app.scenario.problem === 'dialysis-hypotension' ? '<button class="btn btn-line" data-act="stop-uf">Stop the ultrafiltration and lay her flat</button>' : ''}
    ${app.scenario.problem === 'postpartum-haemorrhage' ? '<button class="btn btn-line" data-act="intervention" data-kind="fundal-massage">Rub up a contraction (massage the fundus)</button><button class="btn btn-line" data-act="intervention" data-kind="weigh-pads">Weigh the pads and add it up</button><button class="btn btn-line" data-act="intervention" data-kind="oxytocin">Give oxytocin</button><button class="btn btn-line" data-act="intervention" data-kind="catheterise">Empty the bladder</button>' : ''}
    ${app.scenario.problem === 'opioid-respiratory-depression' ? '<button class="btn btn-line" data-act="intervention" data-kind="rouse">Call him and rouse him</button><button class="btn btn-line" data-act="intervention" data-kind="jaw-thrust">Open the airway and support it</button><button class="btn btn-line" data-act="intervention" data-kind="hold-opioid">Hold the opioid</button>' : ''}
    ${app.scenario.problem === 'post-pci-bleeding' ? '<button class="btn btn-line" data-act="intervention" data-kind="groin-check">Look at the groin and the abdomen</button><button class="btn btn-line" data-act="intervention" data-kind="manual-pressure">Press hard on the access site</button><button class="btn btn-line" data-act="intervention" data-kind="sit-up">Sit him up to ease his back</button>' : ''}
    ${app.scenario.problem === 'anaphylaxis' ? '<button class="btn btn-line" data-act="intervention" data-kind="stop-infusion">Stop the infusion</button><button class="btn btn-line" data-act="intervention" data-kind="lie-flat">Lay her flat with the legs up</button><button class="btn btn-line" data-act="intervention" data-kind="sit-upright">Sit her up to help her breathe</button>' : ''}
    ${app.scenario.problem === 'postural-hypotension' ? '<button class="btn btn-line" data-act="intervention" data-kind="check-postural-bp">Measure the blood pressure lying and standing</button><button class="btn btn-line" data-act="intervention" data-kind="sit-edge">Sit him on the edge first</button><button class="btn btn-line" data-act="intervention" data-kind="stand-with-belt">Stand him with a belt and two staff</button><button class="btn btn-line" data-act="intervention" data-kind="walk-to-chair">Walk him to the chair</button><button class="btn btn-line" data-act="intervention" data-kind="lie-back">Lay him back down</button>' : ''}
    ${app.scenario.problem === 'sepsis' && app.scenario.department === 'ltc' ? '<button class="btn btn-line" data-act="intervention" data-kind="full-obs">Take a full set of observations</button><button class="btn btn-line" data-act="intervention" data-kind="look-for-source">Look for the source</button><button class="btn btn-line" data-act="intervention" data-kind="pressure-care">Pressure-area care</button><button class="btn btn-line" data-act="intervention" data-kind="attribute-dementia">Put it down to his dementia</button>' : ''}
    ${app.scenario.problem === 'hypoglycaemia' ? '<button class="btn btn-line" data-act="intervention" data-kind="check-glucose">Check the blood glucose</button><button class="btn btn-line" data-act="intervention" data-kind="recovery-position">Put her in the recovery position</button><button class="btn btn-line" data-act="intervention" data-kind="leave-her">Leave her to sleep it off</button>' : ''}
    ${app.scenario.problem === 'apnoea' ? '<button class="btn btn-line" data-act="intervention" data-kind="stimulate">Stimulate her (rub her back)</button><button class="btn btn-line" data-act="intervention" data-kind="glucose-check">Check blood glucose</button><button class="btn btn-line" data-act="intervention" data-kind="warm">Keep her warm</button><button class="btn btn-line" data-act="intervention" data-kind="caffeine">Give caffeine citrate</button><button class="btn btn-line" data-act="intervention" data-kind="suction-neonate">Suction the airway</button>' : ''}
    ${(app.scenario.expected || []).some((e) => e.id === 'parent') ? '<button class="btn btn-line" data-act="explain-parent">Explain to the parent</button>' : ''}`;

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
  // The archive reads from the generator's own capture list: that is the object
  // that actually made the strip, so a saved strip can never go missing between
  // the capture and the list.
  const strips = (app.ecg && app.ecg.captured && app.ecg.captured.length) ? app.ecg.captured : r.ecgEvents;
  const ecgRows = strips
    .slice()
    .reverse()
    .map((e) => `<li class="ecg-row"><span class="tl-t">${formatSimTime(e.simTime)}</span> <span>${escapeHtml(e.interpretation || e.label)}</span> <span class="muted">lead ${escapeHtml(e.lead || 'II')}, ${e.hr} bpm</span>${e.samples ? ` <button class="btn btn-sm btn-line" data-act="ecg-view" data-id="${escapeHtml(e.id || '')}">View strip</button>` : ''}</li>`)
    .join('');

  pane.innerHTML = `
    <section class="panel">
      <h2>Nursing note</h2>
      <label class="lbl" for="note-summary">What you found, what you did, and how the patient responded</label>
      <textarea id="note-summary" rows="4" placeholder="Example: Hypoxic and tachycardic on arrival. Started 4 L nasal oxygen, sited 20G cannula in right forearm, 500 mL crystalloid running..."></textarea>
      <div class="btn-row">
        <button class="btn ghost" data-act="prefill-note">Draft from what I did and found</button>
        <button class="btn" data-act="save-note">Save nursing note</button>
      </div>
    </section>
    <section class="panel">
      <h2>SBAR handover</h2>
      <label class="lbl">Situation<textarea id="sbar-s" rows="2"></textarea></label>
      <label class="lbl">Background<textarea id="sbar-b" rows="2"></textarea></label>
      <label class="lbl">Assessment<textarea id="sbar-a" rows="2"></textarea></label>
      <label class="lbl">Recommendation<textarea id="sbar-r" rows="2"></textarea></label>
      <button class="btn ghost" data-act="prefill-sbar">Fill from what I did and found</button>
      <button class="btn" data-act="save-sbar">Save handover</button>
    </section>
    <section class="panel">
      <h2>Vital signs chart</h2>
      ${r.vitals.length ? `<table class="vtable"><thead><tr><th>Time</th><th>HR</th><th>BP</th><th>RR</th><th>SpO2</th><th>Temp</th></tr></thead><tbody>${vitalsRows}</tbody></table>` : '<p class="muted">No vital signs recorded yet.</p>'}
    </section>
    <section class="panel">
      <h2>Blood results</h2>
      ${app.labResult ? `
        <table class="vtable"><thead><tr><th>Test</th><th>Value</th><th>Range</th><th>Flag</th></tr></thead><tbody>
          ${app.labResult.map((r) => `<tr class="${r.flag !== 'normal' ? 'is-abn' : ''}"><td>${escapeHtml(r.name)}</td><td>${r.value} ${escapeHtml(r.unit)}</td><td>${r.low}-${r.high}</td><td>${r.flag.toUpperCase()}</td></tr>`).join('')}
        </tbody></table>
        <ul class="plain">${app.labResult.filter((r) => r.flag !== 'normal').map((r) => `<li><strong>${escapeHtml(r.name)}</strong> - ${escapeHtml(r.meaning)}</li>`).join('') || '<li class="muted">Nothing abnormal on this panel.</li>'}</ul>
        <button class="btn btn-line btn-sm" data-act="labs">Repeat panel</button>
      ` : `<p class="muted">No blood results requested yet.</p><button class="btn" data-act="labs">Request blood panel</button>`}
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
  app.record.add({ simTime: 0, source: 'system', kind: 'event', text: `Patient arrived in ${departmentById(scenario.department).name}: ${scenario.patient.presentation}` });
  // The room arrives as its own module, so the case pays for one photograph and
  // not the whole hospital. Until it lands the stage is the plain dark backdrop.
  app.photo = isRoom(scenario.photo) ? '' : (scenario.photo || '');
  if (isRoom(scenario.photo)) {
    loadRoom(scenario.photo.slice(5))
      .then((url) => {
        if (app.scenario !== scenario) return;
        app.photo = url;
        if (app.screen === 'sim' && app.tab === 'patient') renderPatientPane();
      })
      .catch(() => {});
  }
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
    updateVent();
  }, TICK_MS);
}

function runScript() {
  const t = app.engine.p.t;
  app.scenario.script.forEach((beat, i) => {
    if (app.scriptDone.includes(i) || t < beat.at) return;
    app.scriptDone.push(i);
    // The exhaustion itself is the engine's (see the bronchospasm clock in
    // engine.js, which covers both asthma cases and can be tested headlessly).
    // What belongs here is telling the student: one record entry and one alert,
    // once, when the engine says the patient has started to tire.
    if (app.scenario.id === 'er-asthma' || app.scenario.id === 'peds-asthma') {
      if (app.engine.p.flags.fatigue && !app.flags.fatigueNoted) {
        app.flags.fatigueNoted = true;
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'The chest has become quiet and the patient is tiring. This is a deterioration, not an improvement.' });
        toast($('#toast-host'), 'The patient is tiring. Reassess now.', 'bad');
      }
      return;
    }
    if (app.scenario.id === 'community-hypo') {
      if (beat.drowsy && !app.flags.hypoDrowsy) {
        app.flags.hypoDrowsy = true;
        app.engine.p.consciousness = Math.min(app.engine.p.consciousness, 0.45);
        logEvent(app.engine, 'system', 'deterioration', 'She is harder to rouse and the sweating is worse.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'She is harder to rouse than when you arrived and the sweating is worse. She cannot tell you her name.' });
        toast($('#toast-host'), 'She is getting drowsier. Check her sugar.', 'bad');
      }
      return;
    }
    if (app.scenario.id === 'ltc-sepsis') {
      if (beat.noticed && !app.flags.ltcNoticed) {
        app.flags.ltcNoticed = true;
        logEvent(app.engine, 'system', 'event', 'He has not eaten or drunk since the fall and is difficult to rouse.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'The care assistant says he has not eaten or drunk since the fall and is hard to rouse. He was not like this yesterday.' });
        toast($('#toast-host'), 'He is not himself today. Measure him.', 'warn');
      }
      return;
    }
    if (app.scenario.id === 'rehab-postural') {
      if (beat.ready && !app.flags.rehabReady) {
        app.flags.rehabReady = true;
        logEvent(app.engine, 'system', 'event', 'The physiotherapist is ready to stand him.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'The physiotherapist is at the bedside with the transfer belt and wants to stand him for the first time.' });
        toast($('#toast-host'), 'He is about to stand. Is it safe?', 'warn');
      }
      return;
    }
    if (app.scenario.id === 'opd-anaphylaxis') {
      const p = app.engine.p;
      if (beat.reaction && !p.flags.anaphylaxis) {
        p.flags.anaphylaxis = true;
        p.svrBase = 0.62;
        p.compliance = 0.62;
        p.shuntBase = 0.12;
        p.consciousness = Math.min(p.consciousness, 0.85);
        logEvent(app.engine, 'system', 'deterioration', 'Her lips are swelling and her chest is wheezing.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'Her lips are swelling, her voice has changed and her chest is wheezing. The infusion is still running.' });
        toast($('#toast-host'), 'This is anaphylaxis. Stop the infusion.', 'bad');
      }
      if (beat.deepening && !p.flags.anaphylaxisWorse) {
        p.flags.anaphylaxisWorse = true;
        if (!p.flags.adrenalineGiven) {
          p.svrBase = Math.max(0.32, p.svrBase - 0.16);
          p.compliance = Math.max(0.4, p.compliance - 0.1);
          p.shuntBase = Math.min(0.3, p.shuntBase + 0.06);
          p.consciousness = Math.min(p.consciousness, 0.7);
          logEvent(app.engine, 'system', 'deterioration', 'The wheeze is louder and the pressure is falling.');
          app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'The wheeze is louder, her voice is going and the blood pressure is falling. She has had no adrenaline.' });
          toast($('#toast-host'), 'She has had no adrenaline. She needs it now.', 'bad');
        }
      }
      return;
    }
    if (app.scenario.id === 'cathlab-bleed') {
      const p = app.engine.p;
      if (beat.bleeding && !p.flags.accessBleeding) {
        p.flags.accessBleeding = true;
        p.bleedingRate = 180;
        logEvent(app.engine, 'system', 'deterioration', 'The groin dressing is soaked through.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'The dressing over the right groin is soaked through and the groin is swelling. He says his back hurts and he feels sick.' });
        toast($('#toast-host'), 'The groin is swelling. Go to him.', 'bad');
      }
      return;
    }
    if (app.scenario.id === 'pacu-opioid') {
      const p = app.engine.p;
      if (beat.depression && !p.flags.opioidDeepened) {
        p.flags.opioidDeepened = true;
        p.opioidDrive = 0.6;
        p.consciousness = Math.min(p.consciousness, 0.45);
        p.flags.airwayNoisy = true;
        logEvent(app.engine, 'system', 'deterioration', 'He has stopped answering and the breathing is shallow.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'He has stopped answering. The breathing is shallow at about eight a minute with a soft snore, and the saturation still reads 94% on the cannula. Look at the breathing, not the saturation.' });
        toast($('#toast-host'), 'He is not rousing. Look at his breathing.', 'bad');
      }
      if (beat.deepening && !p.flags.opioidCrisis) {
        p.flags.opioidCrisis = true;
        if (!p.flags.airwaySupported) {
          p.opioidDrive = Math.min(0.86, (p.opioidDrive || 0) + 0.12);
          p.shunt = Math.min(0.22, p.shunt + 0.06);
          p.consciousness = Math.min(p.consciousness, 0.3);
          logEvent(app.engine, 'system', 'deterioration', 'The saturation is falling now.');
          app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'The saturation has started to fall and he does not respond to his name. This is not sleep after an anaesthetic.' });
          toast($('#toast-host'), 'The saturation is falling. He needs help now.', 'bad');
        }
      }
      return;
    }
    if (app.scenario.id === 'obgyn-pph') {
      const p = app.engine.p;
      if (beat.bleeding && !p.flags.pphStarted) {
        p.flags.pphStarted = true;
        p.bleedingRate = 350;
        logEvent(app.engine, 'system', 'deterioration', 'Postpartum bleeding: the pad is soaked through.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'The pad under her is soaked through and the bleeding has not stopped. Look at her, not only at the monitor.' });
        toast($('#toast-host'), 'She is bleeding. Go to her.', 'bad');
      }
      return;
    }
    if (app.scenario.id === 'nicu-apnoea') {
      const p = app.engine.p;
      if (beat.apnoea && !p.flags.caffeine) {
        p.apnoea = true;
        logEvent(app.engine, 'system', 'deterioration', 'The chest has stopped moving.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'Her chest has stopped moving and the saturation is falling. Look at her, not at the monitor.' });
        toast($('#toast-host'), 'She has stopped breathing. Go to her.', 'bad');
      }
      return;
    }
    if (app.scenario.id === 'ccu-fast-af') {
      const p = app.engine.p;
      if (beat.rhythm === 'af' && !p.flags.afStarted) {
        p.flags.afStarted = true;
        p.rhythm = 'af';
        p.irregularity = 0.45;
        p.hr = 152;
        p.hrSet = 150; // the rate has to hold, not be pulled back by the baroreflex
        p.rhythmRate = 152;
        logEvent(app.engine, 'system', 'rhythm', 'Cardiac rhythm changed: irregular and fast.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'The rhythm on the monitor has changed: it is now irregular and fast, and she says she feels odd. Capture it and work out what it is.' });
        toast($('#toast-host'), 'The rhythm has changed. Look at the monitor.', 'bad');
        return;
      }
      if (beat.at >= 240 && !p.flags.afTreated) {
        p.vol = Math.max(0.5, p.vol - 0.05);
        p.svr = Math.max(0.6, p.svr - 0.08);
        logEvent(app.engine, 'system', 'deterioration', 'Fast atrial fibrillation is not being treated: the pressure is falling.');
        app.record.add({ simTime: t, source: 'system', kind: 'event', text: 'She is still fast and now her pressure is falling. An untreated tachyarrhythmia in a patient with ischaemic pain is an emergency.' });
        toast($('#toast-host'), 'Her pressure is falling: treat the rate now.', 'bad');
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
  // A sedated patient is not a deteriorating one: the low GCS is the drug, so
  // it is not reported as a fall in consciousness.
  if (!app.flags.lowGcsLogged && v.gcs <= 13 && !app.engine.p.sedated) {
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
      if (app.lead === '12') {
        const twelve = $('#ecg12');
        if (twelve) drawTwelveLead(twelve, app.ecg.twelveLead(2.5), { seconds: 2.5 });
      }
      const wave = $('#vent-wave');
      if (wave && app.engine.p.vent) {
        const v = app.engine.p.vent;
        if (v.on) {
          const offset = (performance.now() / 1000) % Math.max(1, 60 / Math.max(4, (v.d && v.d.rateEff) || v.rate || 12));
          drawVentTraces(wave, ventWaveforms(v, app.engine.p, v.d, 6, 60, offset), v);
        } else {
          drawVentTraces(wave, null, v);
        }
      }
    }
    if (app.screen === 'sim' && app.tab === 'patient') {
      updateBedside($('#bedside'), app.engine, app.engine.p.t, { placement: app.placement, hitZone: app.hitZone, tool: app.tool, equipment: app.equipment });
    }
    app.raf = requestAnimationFrame(loop);
  };
  app.raf = requestAnimationFrame(loop);
}

/* -------------------------------------------------------------- procedures */

function openProcedure(id, opts = {}) {
  // A crashed earlier run must never poison the list: drop anything empty first.
  app.procedureRuns = app.procedureRuns.filter(Boolean);
  let run = app.procedureRuns.find((p) => p && p.id === id);
  if (!run) {
    run = startProcedure(id);
    if (!run) {
      toast($('#toast-host'), 'That procedure is not available', 'bad');
      return;
    }
    app.procedureRuns.push(run);
  }
  app.activeProcId = id;
  app.procSheet = !!opts.sheet;
  document.body.classList.toggle('has-sheet', app.procSheet);
  renderProcedureModal();
}

/**
 * Start a procedure at the bedside. The equipment has to be in your hand: the
 * tray only offers what you have taken, and this refuses with the missing item
 * named rather than pretending the procedure ran.
 */
function openBedsideProcedure(kind) {
  const def = BEDSIDE_EFFECTS[kind];
  if (!def) return;
  if (!hasEquipment(app.held, kind)) {
    const missing = missingEquipment(app.held, kind);
    toast($('#toast-host'), `Take ${missing.join(' or ')} from the supplies menu first`, 'bad');
    return;
  }
  const procId = { iv: 'iv-cannulation', oxygen: 'oxygen', suction: 'suction', catheter: 'catheterisation', wound: 'wound-dressing' }[kind] || kind;
  app.bedsideProc = kind;
  openProcedure(procId, { sheet: true });
}

function renderProcedureModal() {
  const host = app.procSheet ? $('#bs-sheet') : $('#modal-host');
  const run = app.procedureRuns.find((p) => p.id === app.activeProcId);
  if (!host || !run) return;
  const def = PROCEDURES[run.id];
  if (run.done) {
    host.innerHTML = `<div class="${app.procSheet ? 'sheet-back' : 'modal-back'}"><div class="modal">
      <h2>${def.label}</h2>
      <p class="ok-line">Procedure complete.</p>
      ${run.errors.length ? `<p class="warn-line">${run.errors.length} step(s) needed correction along the way.</p>` : ''}
      <button class="btn" data-act="close-modal">Close</button>
    </div></div>`;
    return;
  }
  const stepDef = currentStep(run);
  const body = stepBody(run, stepDef);
  host.innerHTML = `<div class="${app.procSheet ? 'sheet-back' : 'modal-back'}"><div class="modal">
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
    case 'range': {
      const unit = stepDef.unit || 'L/min';
      const mid = Math.round((stepDef.options.min + stepDef.options.max) / 2);
      const confirmLabel = stepDef.confirmLabel || `Confirm ${unit}`;
      return `<input type="range" id="proc-range" min="${stepDef.options.min}" max="${stepDef.options.max}" value="${mid}" class="range">
        <div class="range-val"><span id="range-val">${mid}</span> ${unit}</div>
        <button class="btn" data-proc-range>${confirmLabel}</button>`;
    }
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
  // The same step machine drives the modal in the care tab and the sheet at the
  // bedside, so it has to look in whichever host is currently showing.
  const host = app.procSheet ? $('#bs-sheet') : $('#modal-host');
  const feedback = $('#proc-feedback', host);

  const apply = (choice) => {
    const res = applyProcedureAction(run, choice);
    if (!res || !res.proc) return;
    const idx = app.procedureRuns.findIndex((p) => p && p.id === run.id);
    if (idx >= 0) app.procedureRuns[idx] = res.proc;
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
      const before = advanceValue;
      apply({ angle: Number(angleSlider.value), advance: advanceValue });
      // If the step was refused the needle is withdrawn and the counter goes
      // back to zero, so an overshoot costs a retry, not the whole procedure.
      if (advanceValue === before && before > 0 && $('#advance-val')) {
        advanceValue = 0;
        valEl.textContent = '0';
        const fb = $('#proc-feedback');
        if (fb && fb.className.includes('bad')) {
          fb.textContent += ' The needle has been withdrawn: press and hold again to re-advance.';
        }
      }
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

/**
 * Reading the ventilator settings is a clinical act: the student has to go and
 * look. The first time they open the monitor on a ventilated patient, the
 * settings they would have read are recorded for them.
 */
function noteVentRead() {
  const p = app.engine.p;
  const v = p.vent;
  if (!v || !v.on || p.flags.ventRead) return;
  p.flags.ventRead = true;
  const d = v.d || {};
  const mode = (VENT_MODES.find((m) => m.id === v.mode) || VENT_MODES[0]).label;
  app.record.recordAssessment(p.t, 'Ventilator', `${mode}, FiO2 ${Math.round(v.fio2 * 100)}%, PEEP ${v.peep} cmH2O, rate ${v.rate}/min, tidal volume ${v.vt} mL. Peak pressure ${Math.round(d.pip ?? 0)} cmH2O, plateau ${Math.round(d.pplat ?? 0)}.`);
}

function onProcedureFinished(run) {
  // One registry says how each procedure records itself (see procedure-records.js):
  // an effect on the patient, a written entry, or a custom handler below.
  const spec = PROCEDURE_RECORDS[run.id] || null;
  const kindFor = {
    'iv-cannulation': 'iv',
    oxygen: spec && spec.effect,
    suction: spec && spec.effect,
    catheterisation: spec && spec.effect,
    'wound-dressing': spec && spec.effect,
    'dialysis-session': spec && spec.effect,
  };
  // A procedure records the same thing whether it was started from the bedside
  // sheet or from the care tab: the effect, the equipment and the timeline entry
  // belong to the procedure, not to the route the student took to reach it.
  const kind = kindFor[run.id] || null;
  if (kind) {
    const res = applyBedsideEffect(app.engine, kind, run.data || {});
    if (res) {
      app.equipment[res.equipment] = res.equipmentDetail || true;
      if (kind === 'iv') app.ivAccess = true;
      app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'procedure', text: res.record });
      toast($('#toast-host'), res.message, 'ok');
      setReading(`<b>${BEDSIDE_EFFECTS[kind].label}</b><span>${escapeHtml(res.message)}</span>`);
      renderPatientPane();
    }
    app.bedsideProc = null;
  }
  if (app.tab === 'procedures') renderCarePane();
  // Procedures that change nothing physiological still have to be recorded, or
  // the timeline claims nothing happened while the evaluation says it did.
  if (!kind && spec && spec.record) {
    app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'procedure', text: spec.record });
  }
  if (!kind && run.id === 'iv-cannulation' && run.data.flashback) {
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

// Equipment taken to the bedside is handled by delegation: the tray is rebuilt
// on every pane render, so a listener bound to the button itself can be lost.
document.addEventListener('click', (ev) => {
  const bed = ev.target.closest('[data-bs-proc]');
  if (bed) openBedsideProcedure(bed.dataset.bsProc);
  const med = ev.target.closest('[data-bs-med]');
  if (med) openMedication();
});

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (act === 'start') startScenario(el.dataset.id);
  else if (act === 'tab') {
    setTab(el.dataset.tab);
    if (el.dataset.tab === 'monitor') noteVentRead();
  }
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
  } else if (act === 'lead') {
    app.lead = el.dataset.lead;
    app.ecg.lead = app.lead === '12' ? 'II' : app.lead;
    document.querySelectorAll('[data-act="lead"]').forEach((b) => b.classList.toggle('is-on', b === el));
    const single = $('#ecg');
    const twelve = $('#ecg12');
    if (single && twelve) {
      single.style.display = app.lead === '12' ? 'none' : 'block';
      twelve.style.display = app.lead === '12' ? 'block' : 'none';
    }
  } else if (act === 'calipers') {
    app.calipers = !app.calipers;
    app.caliperA = null;
    app.caliperB = null;
    el.classList.toggle('is-on', app.calipers);
    const read = $('#caliper-read');
    if (read) read.textContent = app.calipers ? 'Calipers on: tap two points on the trace.' : '';
  } else if (act === 'vent-intubate') {
    app.engine.p.vent.tube = true;
    logEvent(app.engine, 'trainee', 'airway', 'Airway secured and ventilation prepared.');
    app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'airway', text: 'Airway secured (intubated).' });
    toast($('#toast-host'), 'Airway secured', 'ok');
    renderMonitorPane();
  } else if (act === 'vent-toggle') {
    const v = app.engine.p.vent;
    if (!v.tube) {
      toast($('#toast-host'), 'Secure the airway before starting the ventilator', 'bad');
    } else {
      v.on = !v.on;
      v.d = null;
      logEvent(app.engine, 'trainee', 'ventilation', v.on ? 'Ventilation started.' : 'Ventilation stopped.');
      renderMonitorPane();
    }
  } else if (act === 'vent-mode') {
    app.engine.p.vent.mode = el.dataset.mode;
    app.engine.p.vent.d = null;
    renderMonitorPane();
  } else if (act === 'vent-set') {
    const def = VENT_SETTINGS.find((st) => st.key === el.dataset.key);
    const v = app.engine.p.vent;
    if (def && v) {
      const dir = Number(el.dataset.dir) >= 0 ? 1 : -1;
      const next = Math.min(def.max, Math.max(def.min, v[def.key] + dir * def.step));
      v[def.key] = Math.round(next * 100) / 100;
      v.d = null;
      const val = $('#vent-val-' + def.key);
      if (val) val.textContent = def.fmt(v[def.key]);
      updateVent();
    }
  } else if (act === 'med-pick') {
    openMedicationCheck(el.dataset.id);
  } else if (act === 'med-give') {
    giveMedication(el.dataset.id);
  } else if (act === 'labs') {
    requestLabs();
  } else if (act === 'ecg-view') {
    openEcgViewer(el.dataset.id);
  } else if (act === 'capture') {
    openCapture();
  } else if (act === 'record-vitals') {
    recordVitals();
  } else if (act === 'zoom') {
    app.zoom = Math.min(2.2, Math.max(0.9, app.zoom + (el.dataset.dir === 'in' ? 0.12 : -0.12)));
    applyView();
  } else if (act === 'pan') {
    app.panY = Math.min(70, Math.max(0, app.panY + (el.dataset.dir === 'down' ? 6 : -6)));
    applyView();
  } else if (act === 'supplies') {
    openSupplies();
  } else if (act === 'take-supply') {
    takeSupply(el.dataset.id);
  } else if (act === 'check-id') {
    app.allergiesChecked = true;
    app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'observation', text: `ID band checked. Allergy status: ${app.scenario.patient.allergies.join('; ')}.` });
    toast($('#toast-host'), 'Identity and allergy status recorded', 'ok');
  } else if (act === 'proc') {
    openProcedure(el.dataset.id);
  } else if (act === 'close-modal') {
    $('#modal-host').innerHTML = '';
    const sheet = $('#bs-sheet');
    if (sheet) sheet.innerHTML = '';
    app.procSheet = false;
    document.body.classList.remove('has-sheet');
    app.activeProcId = null;
  } else if (act === 'intervention') {
    doIntervention(el.dataset.kind);
  } else if (act === 'assess-pain') {
    const score = Math.round(app.engine.p.painScore ?? 0);
    app.record.recordAssessment(app.engine.p.t, 'Pain score', `${score}/10 at rest, on a 0-10 verbal scale.`);
    toast($('#toast-host'), `Pain assessed at ${score}/10 and recorded`, 'ok');
    renderCarePane();
  } else if (act === 'escalate') {
    // The escalation is the student's own act, so it is recorded as one: a
    // criterion that could only be met by typing it into a note was not a
    // criterion the app could score. The label comes from the case, so it says
    // the team that actually needs to come.
    const p = app.engine.p;
    const label = app.scenario.escalationLabel || 'Escalate to the team';
    app.record.add({ simTime: p.t, source: 'trainee', kind: 'intervention', text: `${label}. The findings and the observations so far were handed over with it.` });
    toast($('#toast-host'), 'Escalation recorded', 'ok');
    renderCarePane();
  } else if (act === 'last-well') {
    const p = app.engine.p;
    const when = app.scenario.lastWellTime || 'this morning';
    app.record.add({ simTime: p.t, source: 'trainee', kind: 'assessment', text: `Last known well at ${when}, established from the notes and from the family.` });
    toast($('#toast-host'), `Last known well: ${when}`, 'ok');
    renderCarePane();
  } else if (act === 'falls-screen') {
    const p = app.engine.p;
    const confused = (p.consciousness ?? 1) < 0.9;
    app.record.recordAssessment(p.t, 'Delirium and falls', `4AT screen: ${confused ? '7/12 - attention and orientation impaired, likely delirium' : '1/12 - alert and orientated'}. Falls risk: ${confused ? 'high - needs a bed at the lowest height, the call bell in reach and one-to-one supervision' : 'standard precautions'}.`);
    toast($('#toast-host'), 'Delirium and falls screen recorded', 'ok');
    renderCarePane();
  } else if (act === 'weigh-child') {
    const p = app.engine.p;
    const w = app.scenario.patient.weightKg || 12;
    const before = app.scenario.weightLastWeek || Math.round(w * 1.05 * 10) / 10;
    const loss = Math.round(((before - w) / before) * 100);
    app.record.recordAssessment(p.t, 'Weight', `Weighed ${w} kg against ${before} kg last week: ${loss} per cent lost, which is the dehydration measured rather than estimated.`);
    toast($('#toast-host'), `${w} kg, ${loss}% down on last week`, 'ok');
    renderCarePane();
  } else if (act === 'burn-area') {
    const p = app.engine.p;
    const area = app.scenario.burnArea || 27;
    const weight = app.scenario.patient.weightKg || 80;
    app.record.recordAssessment(p.t, 'Burn', `Burn to the right arm, right side of the chest and the right thigh. Estimated ${area} per cent TBSA by the palmar method, partial thickness with some white areas that do not blanch.`);
    toast($('#toast-host'), `Burn estimated at ${area} per cent`, 'warn');
    renderCarePane();
  } else if (act === 'cool-burn') {
    const p = app.engine.p;
    // Cooling earns its place on the monitor as well as in the record: it takes
    // the heat and the pain down, which is why it is done.
    p.painScore = Math.max(0, (p.painScore ?? 0) - 2);
    p.temp = Math.max(35, p.temp - 0.2);
    app.record.recordIntervention(p.t, 'Burn cooled with cool running water for twenty minutes, then covered with cling film. He was kept warm everywhere else while it was done.');
    toast($('#toast-host'), 'Burn cooled', 'ok');
    renderCarePane();
  } else if (act === 'burn-fluid') {
    const p = app.engine.p;
    const area = app.scenario.burnArea || 27;
    const weight = app.scenario.patient.weightKg || 80;
    const first8 = Math.round(2 * weight * area);
    if (!app.ivAccess) {
      toast($('#toast-host'), 'No IV access. Site a cannula first.', 'bad');
      return;
    }
    // The fluid has to reach the engine, not only the record: the first hour's
    // share of the Parkland volume goes in now, and the pressure answers it.
    const firstHour = Math.round(first8 / 8);
    applyIntervention(app.engine, { type: 'fluid', ml: firstHour });
    app.record.recordIntervention(p.t, `Hartmann's started at ${first8} mL for the first eight hours (Parkland: 4 mL x ${weight} kg x ${area} per cent, half in the first eight hours). The first hour's share, ${firstHour} mL, is running now.`);
    toast($('#toast-host'), `Parkland fluid running: ${first8} mL in eight hours`, 'ok');
    renderCarePane();
  } else if (act === 'ice-burn') {
    const p = app.engine.p;
    // The harm is physiological, so it shows: ice constricts the skin and drops
    // the body temperature, and on a big burn that is a real injury.
    p.svr = Math.min(1.6, p.svr + 0.06);
    p.temp = Math.max(34.5, p.temp - 0.5);
    app.record.recordIntervention(p.t, 'Ice applied to the burn to cool it.');
    toast($('#toast-host'), 'Ice applied to the burn', 'bad');
    renderCarePane();
  } else if (act === 'urine-protein') {
    const p = app.engine.p;
    app.record.recordAssessment(p.t, 'Urine', 'Urine dipstick: protein 3+, no blood, no nitrites. The sample is being sent.');
    toast($('#toast-host'), 'Urine protein 3+', 'warn');
    renderCarePane();
  } else if (act === 'quiet-room') {
    const p = app.engine.p;
    // Less handling is less sympathetic drive: the pressure comes down a little,
    // which is the point of doing it.
    p.svr = Math.max(0.5, p.svr - 0.03);
    app.record.recordIntervention(p.t, 'Moved to a quiet side room with the lights low and handling kept to a minimum. Observations are being done in one go rather than repeatedly.');
    toast($('#toast-host'), 'Quiet room, minimal handling', 'ok');
    renderCarePane();
  } else if (act === 'fetal-heart') {
    const p = app.engine.p;
    const fhr = app.engine.v.fetalHr ?? 0;
    const note = fhr > 160 ? 'above the normal range of 110 to 160' : fhr < 110 ? 'below the normal range of 110 to 160' : 'within the normal range';
    app.record.recordAssessment(p.t, 'Fetal heart', `Fetal heart heard with the Doppler: ${fhr} beats per minute, ${note}.`);
    toast($('#toast-host'), `Fetal heart ${fhr} bpm`, fhr > 160 || fhr < 110 ? 'warn' : 'ok');
    renderCarePane();
  } else if (act === 'left-lateral') {
    const p = app.engine.p;
    p.flags.leftLateral = true;
    app.record.recordIntervention(p.t, 'Turned onto her left side, with a wedge under the hip. The fetal heart is being listened to again after the change.');
    toast($('#toast-host'), 'Left lateral position', 'ok');
    renderCarePane();
  } else if (act === 'stop-oxytocin') {
    const p = app.engine.p;
    p.flags.oxytocinStopped = true;
    app.record.recordIntervention(p.t, 'Oxytocin infusion stopped. The uterus is being rested and the fetal heart is being watched.');
    toast($('#toast-host'), 'Oxytocin stopped', 'ok');
    renderCarePane();
  } else if (act === 'oral-fluid') {
    const p = app.engine.p;
    // Oral fluid works over hours, not in a bolus: the engine drips it in while
    // the case runs rather than pretending 5 mL by syringe is a fluid challenge.
    p.flags.oralFluid = true;
    app.record.recordIntervention(p.t, 'Oral rehydration solution started: 5 mL by syringe every two minutes, with his mother giving it, and the amount written down.');
    toast($('#toast-host'), 'Oral rehydration started', 'ok');
    renderCarePane();
  } else if (act === 'weight-bolus') {
    const p = app.engine.p;
    if (!app.ivAccess) {
      toast($('#toast-host'), 'No IV access. Site a cannula first.', 'bad');
      return;
    }
    const ml = Math.round(20 * (app.scenario.patient.weightKg || 12));
    applyIntervention(app.engine, { type: 'fluid', ml });
    app.record.recordIntervention(p.t, `Infused ${ml} mL of crystalloid (20 mL/kg) over fifteen minutes.`);
    toast($('#toast-host'), `${ml} mL bolus given`, 'ok');
    renderCarePane();
  } else if (act === 'feed-check') {
    const p = app.engine.p;
    const birth = app.scenario.birthWeightKg || 3.5;
    const now = Math.round((p.weightKg || birth) * 100) / 100;
    const loss = Math.round(((birth - now) / birth) * 100);
    app.record.recordAssessment(p.t, 'Feeding and weight', `Weighed ${now} kg against a birth weight of ${birth} kg, ${loss} per cent down. Watched a feed: he takes a few sucks, stops, and falls asleep on the breast.`);
    toast($('#toast-host'), `Weight ${now} kg, ${loss}% below birth weight`, 'warn');
    renderCarePane();
  } else if (act === 'drain-check') {
    const p = app.engine.p;
    const vol = app.scenario.drainVolume || 320;
    app.record.recordAssessment(p.t, 'Wound and drain', `Wound dressing soaked through with blood. Drain has ${vol} mL of blood in the last hour, and it is still running.`);
    toast($('#toast-host'), `Drain ${vol} mL, dressing soaked`, 'warn');
    renderCarePane();
  } else if (act === 'ask-symptoms') {
    const p = app.engine.p;
    app.record.recordAssessment(p.t, 'Symptoms', 'He says he feels dizzy and light-headed when he stands up, and that the room spins for a moment.');
    toast($('#toast-host'), 'Symptoms recorded', 'ok');
    renderCarePane();
  } else if (act === 'neuro-obs') {
    // A conscious level is an observation, not a number on a screen: the case
    // asks for it to be recorded, and recorded again, because a fall is only
    // visible as a trend.
    const v = app.engine.v;
    const p = app.engine.p;
    const pupils = v.consciousness < 0.5 ? 'pupils equal and sluggish to light' : 'pupils equal and reactive to light';
    const deficit = app.scenario.neuroDeficit ? ` ${app.scenario.neuroDeficit}.` : '';
    app.record.recordAssessment(p.t, 'Neurological', `GCS ${v.gcs} (AVPU ${v.avpu}), ${pupils}.${deficit}`);
    toast($('#toast-host'), `GCS ${v.gcs} and pupils recorded`, 'ok');
    renderCarePane();
  } else if (act === 'stop-uf') {
    const p = app.engine.p;
    const wasRunning = p.ufRate > 0;
    p.ufRate = 0;
    p.flags.ufStopped = true;
    app.record.add({ simTime: p.t, source: 'trainee', kind: 'procedure', text: `Ultrafiltration stopped at ${Math.round(p.ufRemoved || 0)} mL removed. Patient laid flat with her legs up.` });
    toast($('#toast-host'), wasRunning ? 'Ultrafiltration stopped, patient laid flat' : 'Ultrafiltration was not running', wasRunning ? 'ok' : 'warn');
    renderCarePane();
  } else if (act === 'weight-dose') {
    const kg = app.engine.p.weightKg || 0;
    const salbutamol = kg < 25 ? '2.5 mg' : '5 mg';
    const paracetamol = Math.round(15 * kg) + ' mg';
    app.record.recordAssessment(app.engine.p.t, 'Weight-based dose', `Weight ${kg} kg. Nebulised salbutamol ${salbutamol} (weight-appropriate, not the adult 5 mg). Paracetamol ${paracetamol} at 15 mg/kg if needed.`);
    toast($('#toast-host'), `Doses checked against ${kg} kg`, 'ok');
    renderCarePane();
  } else if (act === 'explain-parent') {
    app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'communication', text: 'Explained to the mother what is happening: the wheeze, the treatment, and what to watch for.' });
    toast($('#toast-host'), 'Explained to the parent', 'ok');
    renderCarePane();
  } else if (act === 'hand-wash') {
    app.flags.handWash = true;
    app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'procedure', text: 'Hands washed with soap and water for twenty seconds, then dried with paper towels.' });
    toast($('#toast-host'), 'Hands washed with soap and water', 'ok');
    renderCarePane();
  } else if (act === 'hand-gel') {
    app.flags.handGel = true;
    app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'procedure', text: 'Alcohol gel used on the hands.' });
    toast($('#toast-host'), 'Alcohol gel used', 'warn');
    renderCarePane();
  } else if (act === 'assess-sedation') {
    const p = app.engine.p;
    // A rough RASS from the model's consciousness, for a sedated patient.
    const rass = p.sedated ? (p.consciousness < 0.2 ? -5 : p.consciousness < 0.3 ? -4 : -3) : p.consciousness > 0.9 ? 0 : -1;
    app.record.recordAssessment(p.t, 'Sedation (RASS)', `RASS ${rass}. ${rass <= -4 ? 'Deeply sedated, not rousable to voice.' : rass === -3 ? 'Responds to voice, not to touch alone.' : 'Calm and cooperative.'} Comfort on the tube checked; no biting, no coughing against the ventilator.`);
    toast($('#toast-host'), `Sedation assessed: RASS ${rass}, recorded`, 'ok');
    renderCarePane();
  } else if (act === 'check-art-line') {
    const p = app.engine.p;
    const map = Math.round(app.engine.v.map ?? 0);
    app.record.recordAssessment(p.t, 'Arterial line', `Right radial arterial line: trace present and square, mean pressure ${map} mmHg. Line is level at the phlebostatic axis and the transducer is zeroed.`);
    toast($('#toast-host'), `Arterial line checked: mean pressure ${map} mmHg`, 'ok');
    renderCarePane();
  } else if (act === 'save-note') {
    saveNote();
  } else if (act === 'prefill-note') {
    // The note is the trainee's own words, so this only drafts from what they
    // actually did: the findings they recorded and the actions they took, in
    // the order they took them. Nothing is invented and nothing is saved.
    const el = $('#note-summary');
    if (!el) return;
    if (!el.value.trim()) el.value = buildNoteDraft();
    toast($('#toast-host'), 'Draft note built from your timeline - check and edit it', 'ok');
  } else if (act === 'prefill-sbar') {
    const draft = buildSbarDraft();
    const set = (id, v) => { const el = $(id); if (el && !el.value.trim()) el.value = v; };
    set('#sbar-s', draft.situation);
    set('#sbar-b', draft.background);
    set('#sbar-a', draft.assessment);
    set('#sbar-r', draft.recommendation);
    toast($('#toast-host'), 'Draft handover built from your timeline - check and edit it', 'ok');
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
  } else if (act === 'fullscreen') {
    toggleFullscreen();
  } else if (act === 'exit-fullscreen') {
    // The back control inside the fullscreen view: it leaves the mode and keeps
    // the case exactly where it was.
    exitFullscreen().then((left) => {
      if (left && app.screen === 'sim') render();
    });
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
    const capture = app.ecg.capture({ interpretation: interp, note, lead: app.lead === '12' ? '12-lead' : app.lead });
    app.record.recordEcg(app.engine.p.t, capture);
    $('#modal-host').innerHTML = '';
    toast($('#toast-host'), 'ECG event saved to the record', 'ok');
  });
}

/**
 * Medication at the bedside. The five rights are checked against what the trainee
 * has actually done, and a wrong right refuses the dose with the reason.
 */
function openMedication() {
  const sheet = $('#bs-sheet');
  if (!sheet) return;
  app.procSheet = true;
  document.body.classList.add('has-sheet');
  sheet.innerHTML = `<div class="sheet-back"><div class="modal">
    <div class="modal-head"><h2>Medication</h2><button class="icon-btn" data-act="close-modal" aria-label="Close">x</button></div>
    <p class="muted">Choose the drug, then confirm the five rights before you give it.</p>
    <div class="btn-col">
      ${FORMULARY.map((d) => `<button class="btn btn-line" data-act="med-pick" data-id="${d.id}">${d.name} ${d.strength} - ${d.route}</button>`).join('')}
    </div>
  </div></div>`;
}



function problemOf(scenario) {
  return (scenario && scenario.problem) || 'pneumonia';
}

function buildSbarDraft() {
  const sc = app.scenario;
  const p = app.engine.v;
  const s = sc.patient;
  const done = app.record.entries.filter((e) => e.source === 'trainee' && e.kind !== 'vitals');
  const meds = done.filter((e) => e.kind === 'medication').map((e) => e.text);
  const acts = done.filter((e) => e.kind === 'intervention' || e.kind === 'procedure').map((e) => e.text);
  const finds = app.record.entries.filter((e) => e.kind === 'assessment').map((e) => e.text);
  const situation = `${s.name}, ${s.age}, ${sc.department === 'er' ? 'in the emergency department' : 'on the ward'}. ${sc.title.split(':')[0]}. Currently HR ${Math.round(p.hr)}, BP ${Math.round(p.sbp)}/${Math.round(p.dbp)}, RR ${Math.round(p.rr)}, SpO2 ${Math.round(p.spo2)}%, temperature ${p.temp.toFixed(1)} C.`;
  const background = `${s.presentation} History: ${s.history.join('; ')}. Allergies: ${s.allergies.join('; ')}. Regular medication: ${s.medications.join('; ')}.`;
  const taken = [...acts, ...meds];
  const assessment = finds.length || taken.length
    ? `Findings: ${finds.length ? finds.join(' ') : 'no structured findings recorded'}. Actions taken: ${taken.length ? taken.join(' ').replace(/\.\./g, '.') : 'none recorded'}. Observations: HR ${Math.round(p.hr)}, BP ${Math.round(p.sbp)}/${Math.round(p.dbp)}, RR ${Math.round(p.rr)}, SpO2 ${Math.round(p.spo2)}%, temperature ${p.temp.toFixed(1)} C.`
    : 'Nothing recorded yet - no assessment or action to hand over.';
  const recommendation = sc.objectives && sc.objectives.length
    ? `Please review. Still needed: ${sc.objectives.slice(2).join(' ')}`
    : 'Please review the patient and the plan.';
  return { situation, background, assessment, recommendation };
}

function buildNoteDraft() {
  const sc = app.scenario;
  const p = app.engine.v;
  const finds = app.record.entries.filter((e) => e.kind === 'assessment');
  const acts = app.record.entries.filter((e) => e.source === 'trainee' && (e.kind === 'intervention' || e.kind === 'procedure' || e.kind === 'medication'));
  const obs = app.record.vitals.length
    ? `Observations: HR ${Math.round(p.hr)}, BP ${Math.round(p.sbp)}/${Math.round(p.dbp)}, RR ${Math.round(p.rr)}, SpO2 ${Math.round(p.spo2)}%, temperature ${p.temp.toFixed(1)} C.`
    : 'Observations: none recorded.';
  if (!finds.length && !acts.length) return `${obs} Nothing else recorded yet.`;
  const found = finds.length ? `Found: ${finds.map((e) => e.text.replace(/^[^:]*:\s*/, '')).join(' ')}` : 'Found: nothing recorded.';
  const did = acts.length ? `Did: ${acts.map((e) => e.text).join(' ').replace(/\.\./g, '.')}` : 'Did: nothing recorded.';
  return `${sc.patient.name}, ${sc.patient.age}. ${found} ${did} ${obs}`;
}

function openMedicationCheck(id) {
  const drug = drugById(id);
  const sheet = $('#bs-sheet');
  if (!drug || !sheet) return;
  app.medDraft = { id, dose: drug.maxDose, route: drug.route };
  const problem = app.scenario.problem || 'pneumonia';
  sheet.innerHTML = `<div class="sheet-back"><div class="modal">
    <div class="modal-head"><h2>${drug.name} ${drug.strength}</h2><button class="icon-btn" data-act="close-modal" aria-label="Close">x</button></div>
    <p class="muted">${drug.note}</p>
    <label class="lbl">Dose (${drug.unit}, safe range ${drug.minDose}-${drug.maxDose})
      <input id="med-dose" type="number" step="0.5" value="${drug.maxDose}" class="med-input">
    </label>
    <label class="lbl">Route
      <select id="med-route">${drug.routes.map((r) => `<option value="${r}" ${r === drug.route ? 'selected' : ''}>${r}</option>`).join('')}</select>
    </label>
    <div class="btn-col">
      <button class="btn" data-act="med-give" data-id="${drug.id}">Check the five rights and give</button>
    </div>
    <div id="med-feedback" class="proc-feedback"></div>
    <p class="muted">Treating: ${problem}. IV access: ${app.ivAccess ? 'in place' : 'not established'}. Allergies: ${app.allergiesChecked ? 'checked' : 'not checked'}.</p>
  </div></div>`;
}

function giveMedication(id) {
  const drug = drugById(id);
  const doseEl = $('#med-dose');
  const routeEl = $('#med-route');
  const fb = $('#med-feedback');
  if (!drug) return;
  const problem = app.scenario.problem || 'pneumonia';
  const check = checkFiveRights(drug, {
    dose: doseEl ? doseEl.value : drug.maxDose,
    route: routeEl ? routeEl.value : drug.route,
    patientIdentified: !!app.allergiesChecked,
    allergiesChecked: !!app.allergiesChecked,
    ivAccess: !!app.ivAccess,
    problem,
  });
  if (!check.ok) {
    if (fb) {
      fb.className = 'proc-feedback bad';
      fb.innerHTML = check.problems.map((p) => `<div>${escapeHtml(p)}</div>`).join('');
    }
    app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'near-miss', text: `Medication stopped at the five rights check: ${check.problems.join(' ')}` });
    return;
  }
  const res = administer(app.engine, drug, doseEl ? doseEl.value : drug.maxDose);
  if (/metoprolol/i.test(drug.name)) app.engine.p.flags.afTreated = true;
  app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'medication', text: res.record });
  setReading(`<b>${drug.name}</b><span>${escapeHtml(res.message)}</span>`);
  toast($('#toast-host'), res.record, 'ok');
  const sheet = $('#bs-sheet');
  if (sheet) {
    sheet.innerHTML = `<div class="sheet-back"><div class="modal">
      <div class="modal-head"><h2>${drug.name} given</h2><button class="icon-btn" data-act="close-modal">x</button></div>
      <p>${escapeHtml(res.message)}</p>
      <button class="btn" data-act="close-modal">Close</button>
    </div></div>`;
  }
}

/** Request the blood panel and read it. */
function requestLabs() {
  const panel = labPanel(app.engine);
  app.labResult = panel;
  app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'investigation', text: panelSummary(panel) });
  renderChartPane();
}

function openEcgViewer(id) {
  const archive = (app.ecg && app.ecg.captured && app.ecg.captured.length) ? app.ecg.captured : app.record.ecgEvents;
  const row = archive.slice().reverse().find((e) => String(e.id) === String(id)) || archive[archive.length - 1];
  if (!row || !row.samples) {
    toast($('#toast-host'), 'That strip has no stored trace', 'warn');
    return;
  }
  const host = $('#modal-host');
  host.innerHTML = `<div class="modal-back"><div class="modal">
    <div class="modal-head"><h2>ECG archive - ${formatSimTime(row.simTime)}</h2><button class="icon-btn" data-act="close-modal">x</button></div>
    <p class="muted">${escapeHtml(row.interpretation || row.label)} - recorded ${formatSimTime(row.simTime)}, lead ${escapeHtml(row.lead || 'II')}, ${row.hr} bpm.</p>
    <canvas id="ecg-archive" class="ecg" height="150"></canvas>
    ${row.note ? `<p class="muted">Note: ${escapeHtml(row.note)}</p>` : ''}
  </div></div>`;
  const canvas = $('#ecg-archive');
  if (canvas) drawEcg(canvas, row.samples, { frozen: true, seconds: 6 });
}

function doIntervention(kind) {
  if (['stimulate', 'glucose-check', 'warm', 'caffeine', 'suction-neonate', 'fundal-massage', 'weigh-pads', 'oxytocin', 'catheterise', 'rouse', 'jaw-thrust', 'hold-opioid', 'groin-check', 'manual-pressure', 'sit-up', 'stop-infusion', 'lie-flat', 'sit-upright', 'check-postural-bp', 'sit-edge', 'stand-with-belt', 'walk-to-chair', 'lie-back', 'full-obs', 'look-for-source', 'pressure-care', 'attribute-dementia', 'check-glucose', 'recovery-position', 'leave-her'].includes(kind) && BEDSIDE_EFFECTS[kind]) {
    const res = applyBedsideEffect(app.engine, kind, {});
    if (res) {
      app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'intervention', text: res.record });
      toast($('#toast-host'), res.message, kind === 'suction-neonate' ? 'bad' : 'ok');
      renderCarePane();
    }
    return;
  }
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
    const ANTIBIOTIC = {
      'er-asthma': { name: 'Hydrocortisone', dose: '100 mg' },
      'er-sepsis-pneumonia': { name: 'Ceftriaxone', dose: '2 g' },
      'surg-postop': { name: 'Co-amoxiclav', dose: '1.2 g' },
      'ward-uti': { name: 'Ceftriaxone', dose: '2 g' },
    };
    const pick = ANTIBIOTIC[app.scenario.id] || { name: 'Ceftriaxone', dose: '2 g' };
    const name = pick.name;
    const dose = pick.dose;
    applyIntervention(app.engine, { type: 'antibiotic' });
    app.record.recordMedication(app.engine.p.t, { name, dose, route: app.ivAccess ? 'IV' : 'IM' });
    if (/metoprolol/i.test(name)) app.engine.p.flags.afTreated = true;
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
    const analgesic = FORMULARY.find((d) => isIndicated(d, problemOf(app.scenario)) && /paracetamol|morphine|ibuprofen|analges/i.test(d.name));
    if (analgesic) {
      openMedicationCheck(analgesic.id);
      return;
    }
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
      <div class="ev-top"><strong>${i.label}</strong><span class="ev-badge">${({ met: 'MET', partial: 'PARTLY MET', missed: 'MISSED', 'not-required': 'NOT REQUIRED HERE' })[i.status] || i.status}</span></div>
      <p>${i.explanation}</p>
    </li>`)
    .join('');
  const domainRows = Object.values(r.domains)
    .map((d) => `<div class="dom"><span>${d.label}</span><div class="bar"><i style="width:${d.score}%"></i></div><b>${d.score}%</b></div>`)
    .join('');
  // The panel has to carry the critical checklist misses as well as the
  // procedure errors: a student who documented the rhythm and never treated it
  // was being told that no critical safety error had happened.
  const safety = r.critical.length
    ? r.critical.map((s) => `<li><strong>${s.label}</strong> - ${s.status ? `${s.status.toUpperCase()}: ` : ''}${s.explanation}</li>`).join('')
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

function applyView() {
  const photo = $('#bs-photo');
  if (photo) {
    photo.style.backgroundSize = `${app.zoom * 100}% auto`;
    photo.style.backgroundPosition = `46% ${app.panY}%`;
  }
}

function openSupplies() {
  const host = $('#modal-host');
  if (!host) return;
  const cats = SUPPLY_CATEGORIES.map((c) => `
    <div class="sup-cat">
      <h3>${c.label}</h3>
      <div class="sup-grid">
        ${c.items.map((i) => `<button class="sup-item${i.implemented ? '' : ' is-planned'}${app.held[i.id] ? ' is-taken' : ''}" data-act="take-supply" data-id="${i.id}">
          <span>${i.label}</span><small>${app.held[i.id] ? 'taken' : i.implemented ? 'ready' : 'planned'}</small></button>`).join('')}
      </div>
    </div>`).join('');
  host.innerHTML = `<div class="modal-back"><div class="modal">
    <div class="modal-head"><h2>Supplies and equipment</h2><button class="icon-btn" data-act="close-modal">x</button></div>
    <p class="muted">In the order you work: hygiene and PPE, monitoring, access, oxygen and airway, medication, elimination. Items marked planned are not built yet and will say so. The sheet stays open while you collect, and anything already taken is marked.</p>
    ${cats}
  </div></div>`;
}

function takeSupply(id) {
  const item = supplyById(id);
  if (!item) return;
  if (!item.implemented) {
    toast($('#toast-host'), `${item.label}: not built yet`, 'warn');
    return;
  }
  // The sheet stays open for every kind of item so a set is collected in one go;
  // anything taken is marked, and the student closes the sheet when done.
  app.held[id] = true;
  let openedElsewhere = false;

  if (item.kind === 'tool') {
    app.tool = id === 'nibp' ? 'nibp' : id;
    document.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('is-on', x.dataset.tool === app.tool));
    toast($('#toast-host'), `${item.label} ready - touch the patient`, 'ok');
  } else if (item.kind === 'monitor') {
    if (id === 'spo2') { app.engine.p.monitor.spo2 = true; toast($('#toast-host'), 'Pulse oximeter attached', 'ok'); }
    if (id === 'ecg-leads') { app.engine.p.monitor.ecg = true; toast($('#toast-host'), 'ECG leads attached', 'ok'); }
    renderMonitorPane();
  } else if (item.kind === 'oxygen') {
    openedElsewhere = true;
    if (app.tab === 'patient') openBedsideProcedure('oxygen');
    else openProcedure('oxygen');
  } else if (item.kind === 'nebuliser') {
    openedElsewhere = true;
    if (app.scenario.id === 'er-asthma') openProcedure('nebuliser');
    else { toast($('#toast-host'), 'Nebuliser is for the asthma patient in this build', 'warn'); openedElsewhere = false; }
  } else if (item.kind === 'drug') {
    openedElsewhere = true;
    doIntervention('antibiotic');
  } else if (item.kind === 'procedure' && item.procedure) {
    openedElsewhere = true;
    openProcedure(item.procedure);
  } else if (id === 'hand-rub' || item.kind === 'ppe') {
    app.record.add({ simTime: app.engine.p.t, source: 'trainee', kind: 'event', text: `${item.label} used before patient contact.` });
    toast($('#toast-host'), `${item.label} - recorded`, 'ok');
  } else {
    toast($('#toast-host'), `${item.label} taken to the bedside`, 'ok');
  }

  if (!openedElsewhere) openSupplies();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Fullscreen has to survive the browser deciding to leave it on its own, and the
// layout has to be rebuilt when the phone turns over without losing the case.
watchFullscreen(() => {
  // The top bar itself changes with the mode (the Exit control only exists in
  // fullscreen), so the screen is rebuilt; the case state lives in app, not in
  // the DOM, so nothing is lost.
  if (app.screen === 'sim') render();
  else syncFullscreenButton();
});
window.addEventListener('popstate', () => {
  if (isFullscreen()) {
    exitFullscreen();
    try { history.pushState({ fs: true }, ''); } catch (err) { /* ignore */ }
  }
});

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(onViewportChange, 150);
});
window.addEventListener('orientationchange', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(onViewportChange, 250);
});

render();
