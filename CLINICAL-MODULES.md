# Clinical modules

Build 56. What each clinical module actually does, and what it does not.

## Physiology engine (`engine.js`)

One state, stepped at one simulated second per tick.

- **Cardiovascular**: relative volume, systemic vascular resistance, contractility, arterial
  compliance, stroke volume scaled to body size, baroreflex, heart rate set point, mean and
  systolic/diastolic pressure, pulse pressure.
- **Respiratory**: respiratory drive from hypoxaemia, CO2 and acid, work of breathing and
  pain; compliance, airway resistance, dead space, tidal volume, minute ventilation.
- **Gas exchange**: alveolar gas equation, shunt fraction, oxygen-haemoglobin dissociation
  with Bohr shift for pH and temperature.
- **Acid-base**: Henderson-Hasselbalch with lactate and bicarbonate.
- **Neuro**: consciousness from cerebral perfusion and oxygenation, reported as AVPU and GCS.
- **Renal**: urine rate from perfusion and volume.
- **Metabolic**: temperature following infection, glucose with a per-case drain, potassium.
- **Rhythm**: sinus, atrial fibrillation, ventricular fibrillation, asystole, with a declared
  per-case risk and rate control.
- **Ventilator**: modes, PEEP, rate, tidal volume, FiO2, derived peak pressure, auto-PEEP,
  alarms (`vent.js`).
- **Warm-up**: every case is stepped 600 times at creation with disease progression, blood
  gas, lactate, secretions and bleeding frozen, then reset. A case therefore opens at the
  model's equilibrium, not at the transient. Every case's resistance and starting rate were
  solved (`tune-baseline.mjs`) so that equilibrium equals the number in its own handover.

## Scenarios (`patient.js`) - 18, one per department

| Case | Department | What it teaches |
| --- | --- | --- |
| er-sepsis-pneumonia | Emergency | Sepsis bundle, oxygen, fluids, antibiotic after the allergy check |
| er-asthma | Emergency | Severe asthma, nebuliser, oxygen target, tiring |
| ward-uti | Medical ward | Urosepsis in an older woman, falls, allergy |
| surg-postop | Surgical ward | Pain, splinting, atelectasis, wound, deep breathing |
| icu-ventilated | Intensive care | Ventilator settings, sedation, art line, suction in the right order |
| isolation-cdiff | Isolation | C. difficile, contact precautions, doffing, soap not gel |
| or-count | Operating room | WHO checklist, a swab count that must stop the case |
| peds-asthma | Paediatric | Weight-based dosing, oxygen target, tiring child, the mother |
| nicu-apnoea | Neonatal | Apnoea of prematurity, stimulation, glucose, warmth, caffeine |
| obgyn-pph | Obstetrics | Postpartum haemorrhage, quantified loss, fundus, oxytocin |
| dialysis-hypotension | Dialysis | Ultrafiltration rate, watching the patient not the machine |
| ccu-fast-af | Coronary care | New fast AF, strip capture, rate control |
| pacu-opioid | Recovery | Opioid depression, airway, naloxone, holding the opioid |
| cathlab-bleed | Cath lab | Retroperitoneal bleed, pressure, fluid, staying flat |
| opd-anaphylaxis | Outpatients | Anaphylaxis, stop the infusion, adrenaline, lying flat |
| rehab-postural | Rehabilitation | Postural blood pressure, standing safely |
| ltc-sepsis | Care home | Atypical sepsis in a care-home resident, full observations |
| community-hypo | Community | Hypoglycaemia, glucose, the route she can take, airway position |

Every case carries: a briefing, objectives, expected criteria with weights and criticals, a
`wording` block for its own findings, script beats, a room and a photograph.

## Examination (`findings.js`)

Fifteen sites: general, head and eyes, six chest zones, four heart areas, abdomen, skin, legs.
Each supports inspection, palpation, percussion and auscultation where it makes sense, and the
finding is derived from the state, not scripted. Auscultation through the stethoscope at a
site is a procedure with a placement step.

## Procedures (`procedures.js`) - ten

`auscultation`, `iv-cannulation`, `suction`, `catheterisation`, `wound-dressing`, `oxygen`,
`ppe-doff`, `who-checklist`, `dialysis-session`, `nebuliser`.

Each is a step machine: identification, hand hygiene, supplies, then the clinical steps, then
documentation. Wrong tools, skipped identification, arterial puncture, an unjustified suction
pass and a five-option doffing sequence are all refused with an explanation. There is no
"procedure complete" button anywhere.

## Medicines (`meds.js`) - ten

Glucagon, oral glucose gel, adrenaline, chlorphenamine, naloxone, ceftriaxone, sodium chloride
0.9%, salbutamol, metoprolol, paracetamol. Each carries indication, dose range, routes and the
effect it has on the physiology. The five rights are checked before administration.

## Laboratory (`labs.js`)

A blood panel computed from the engine: sodium, potassium, urea, creatinine, glucose,
haemoglobin, white cells, platelets, CRP, lactate, pH, CO2, bicarbonate, troponin. Values are
flagged against reference ranges, and the panel is the engine's own numbers rather than a
table of plausible ones.

## Documentation (`docs.js`)

One record with three kinds of entry kept apart: system events, trainee entries, and vital
sign sets. Nursing notes and a structured four-section SBAR handover are separate objects, so
the evaluation can tell what the student wrote from what the patient did.

## Evaluation (`evaluate.js`)

Per-case criteria with weights and critical flags; a set of shared safety checks (hypoxaemia
left untreated, oral carbohydrate in a patient who cannot swallow, and others); and a
narration guard. Two rules deliberately read something other than the student's words, both
annotated in the code: an omission (not sitting a bleeding patient up) and a desaturation the
monitor itself recorded.

## Audio (`audio.js`)

Monitor tones and alarms synthesised with Web Audio: no audio files, no downloads. Quiet by
default, started by a user gesture, and it degrades silently where the browser refuses.

## Rooms and photographs

Eighteen rooms, one per department, each a module carrying its own image. Photographs are
Pexels images under their licence or images generated for this project; the credit for each is
in the case data and repeated in `CLINICAL-REFERENCES.md`.
