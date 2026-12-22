/**
 * Clinical documentation.
 *
 * The record keeps a timestamped timeline and keeps the sources apart:
 *   system    - the simulation generated it (deterioration, rhythm change)
 *   device    - a measurement came from equipment (monitor, glucometer)
 *   trainee   - the learner measured, did or wrote it
 * Nothing is recorded as done unless the learner did it.
 */

export class ClinicalRecord {
  constructor(scenario) {
    this.scenario = scenario;
    this.entries = [];
    this.vitals = [];
    this.mar = [];
    this.notes = [];
    this.ecgEvents = [];
    this.sbar = null;
    this.seq = 0;
  }

  add({ simTime, source, kind, text, meta = {} }) {
    this.seq += 1;
    const entry = {
      id: `e${this.seq}`,
      simTime: Math.round(simTime),
      wall: new Date().toISOString(),
      source,
      kind,
      text,
      meta,
    };
    this.entries.push(entry);
    return entry;
  }

  recordVitals(simTime, vitals, source = 'trainee') {
    const row = { simTime: Math.round(simTime), ...vitals };
    this.vitals.push(row);
    this.add({ simTime, source, kind: 'observation', text: `Vital signs recorded: HR ${vitals.hr}, BP ${vitals.sbp}/${vitals.dbp}, RR ${vitals.rr}, SpO2 ${vitals.spo2}%, temp ${vitals.temp} C.`, meta: row });
    return row;
  }

  recordAssessment(simTime, siteLabel, text) {
    this.add({ simTime, source: 'trainee', kind: 'assessment', text: `${siteLabel}: ${text}` });
  }

  recordIntervention(simTime, text, meta = {}) {
    this.add({ simTime, source: 'trainee', kind: 'intervention', text, meta });
  }

  recordMedication(simTime, { name, dose, route, time }) {
    const row = { simTime: Math.round(simTime), name, dose, route, givenAt: time || new Date().toISOString() };
    this.mar.push(row);
    this.add({ simTime, source: 'trainee', kind: 'medication', text: `${name} ${dose} ${route} given.`, meta: row });
    return row;
  }

  recordEcg(simTime, capture) {
    const row = { simTime: Math.round(simTime), label: capture.label, hr: capture.hr, interpretation: capture.interpretation || '', note: capture.note || '', lead: capture.lead || 'II', samples: capture.samples ? capture.samples.slice() : null, sampleRate: capture.sampleRate || null, amplitude: capture.amplitude || null };
    this.ecgEvents.push(row);
    this.add({
      simTime,
      source: 'trainee',
      kind: 'ecg',
      text: `ECG strip captured and recorded as "${row.interpretation || row.label}"${row.note ? ` - ${row.note}` : ''}.`,
      meta: row,
    });
    return row;
  }

  writeNote(simTime, fields) {
    const note = { simTime: Math.round(simTime), ...fields, writtenAt: new Date().toISOString() };
    this.notes.push(note);
    this.add({ simTime, source: 'trainee', kind: 'note', text: `Nursing note written: ${fields.summary || '(no summary)'}` , meta: note });
    return note;
  }

  writeSbar(simTime, sbar) {
    this.sbar = { simTime: Math.round(simTime), ...sbar, writtenAt: new Date().toISOString() };
    this.add({ simTime, source: 'trainee', kind: 'handover', text: `SBAR handover completed.`, meta: this.sbar });
    return this.sbar;
  }

  hasKind(kind, source) {
    return this.entries.some((e) => e.kind === kind && (!source || e.source === source));
  }

  firstTime(kind, source, predicate) {
    const hit = this.entries.find((e) => e.kind === kind && (!source || e.source === source) && (!predicate || predicate(e)));
    return hit ? hit.simTime : null;
  }

  /** Plain-text record for export or for the evaluator's explanation. */
  toText() {
    const lines = [];
    lines.push(`CLINICAL RECORD - ${this.scenario.patient.name} - ${this.scenario.title}`);
    lines.push('');
    for (const e of this.entries) {
      lines.push(`[${formatSimTime(e.simTime)}] (${e.source}) ${e.text}`);
    }
    if (this.sbar) {
      lines.push('');
      lines.push('SBAR HANDOVER');
      lines.push(`Situation: ${this.sbar.situation}`);
      lines.push(`Background: ${this.sbar.background}`);
      lines.push(`Assessment: ${this.sbar.assessment}`);
      lines.push(`Recommendation: ${this.sbar.recommendation}`);
    }
    return lines.join('\n');
  }
}

export function formatSimTime(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}
