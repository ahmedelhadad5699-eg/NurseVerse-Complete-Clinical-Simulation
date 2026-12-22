# Feature inventory

Honest status for everything the master directive asks for. "Implemented" means it runs and
is covered by a test or was exercised in the browser; "partial" means it works but with a
named gap; "mocked" means it looks real but is not; "planned" means not built.

## Directive section by section

| # | Directive requirement | Status | Notes |
| --- | --- | --- | --- |
| 2 | 18 hospital departments | **Partial** | All 18 are declared in the department registry with purpose, equipment and workflow. **One (Emergency) is playable.** The rest are planned. |
| 3 | Living patient engine (appearance, breathing, expression, pain, deterioration) | **Partial** | Physiology, deterioration and recovery are implemented and drive everything. Visible patient is a body map with findings and state, not an animated 3D human; no facial expression, eye tracking or body animation. |
| 3 | Age-appropriate models (adult, child, infant, newborn) | **Planned** | Adult only. Paediatric physiology is not modelled. |
| 3 | Privacy, draping, consent, exposure controls | **Planned** | No exposure mechanics yet. |
| 4 | Complete physical examination (general, respiratory, cardiovascular, abdominal, neuro, other) | **Partial** | 15 examination sites with inspect/palpate/percuss/auscultate and findings derived from state. Heart and lung auscultation, percussion, abdominal palpation and general/skin/neuro findings are implemented. Musculoskeletal, peripheral vascular scoring, wound, breast, obstetric, paediatric and neonatal assessment are not. |
| 4 | Auscultation with tool, chest piece, placement and correct/incorrect sites | **Implemented** | Stethoscope selection, diaphragm/bell, site validation, synthesised sounds per site and condition. |
| 5 | 35 nursing procedures | **Partial** | 4 implemented as real step machines: chest auscultation, peripheral IV cannulation, oxygen therapy, nebulised bronchodilator. Hand hygiene and patient identification are enforced steps inside procedures. The other 31 are planned. |
| 5 | No single "procedure complete" button | **Implemented** | Every procedure validates each step and rejects wrong tools, skipped identification, arterial puncture, wrong angle/depth and missing supplies. |
| 6 | Interactive equipment | **Partial** | Monitor (ECG/SpO2/NIBP), stethoscope, oxygen devices and nebuliser are functional and connected to the patient. Defibrillator, ventilator, infusion pump, suction, glucometer, ECG machine and emergency trolley are not built. |
| 7 | Live monitoring (ECG, HR, SpO2, RR, NIBP, temperature, alarms, lead-off, artifact, enlargement, freeze, strip capture, review, resume) | **Partial** | Live ECG at 25 mm/s with grid, HR/SpO2/NIBP/RR/temp, alarms, freeze, capture, event record and resume all work. **Single monitored lead.** Lead-off detection, motion artifact simulation and monitor enlargement are not implemented. |
| 7.1 | ECG freeze and documentation | **Implemented** | Freeze is display-only; the patient keeps evolving; strip capture stores the trace, interpretation, note and event time in the timeline; resume returns to live. A test asserts capture does not alter the patient state. |
| 8 | Central physiology engine across nine systems | **Partial** | Cardiovascular, respiratory, gas exchange, acid-base, neurological, renal, thermoregulatory and haematological-ish (oxygen carriage) interactions are modelled and coherent. Gastrointestinal, endocrine (beyond glucose drift), immune and musculoskeletal systems are not. |
| 9 | Medication and pharmacology simulation | **Partial** | Four medications with route and monitoring: oxygen, crystalloid, ceftriaxone/hydrocortisone, salbutamol, plus analgesia. Allergy checking is enforced. **No medication reference database, no dose calculation exercise, no interaction checking, no adverse-reaction engine.** |
| 10 | Laboratory and diagnostic interpretation | **Partial** | Live values for lactate, glucose, pH, PaO2, PaCO2, potassium, urine output, with reference ranges shown. **No CBC, U&E, LFT, coagulation, cultures, urinalysis, imaging (CXR/CT/MRI/ultrasound/echo) or 12-lead ECG interpretation.** |
| 11 | Clinical scenario engine with a broad library | **Partial** | The engine is data-driven: profile, script beats, expected actions, references. **Two scenarios** (pneumonia with sepsis, acute severe asthma). The other 40+ listed scenarios are planned. |
| 12 | Complete nursing workflow with SBAR | **Partial** | Arrival, assessment, monitoring, intervention, reassessment, documentation and SBAR handover are implemented. Triage scoring, care planning and discharge/transfer are not. |
| 13 | Nursing documentation | **Partial** | Timeline with separated sources, vital-signs chart, nursing note, SBAR, ECG event record, medication record. **No care plan builder, wound chart, intake/output chart or incident report.** |
| 14 | Audio and communication | **Partial** | Synthesised heart sounds, breath sounds (normal, crackles, wheeze, silent), bowel sounds and monitor alarms, all driven by the patient state. **No patient voice, no staff communication, no hospital ambience, no Arabic audio.** |
| 15 | Clinical evaluation with explained mistakes | **Implemented** | Domain scores, per-action explanation, critical safety flags, narrative feedback, scenario references, explicit disclaimer. **Not a validated competency assessment.** |
| 16 | UX: first/third person, camera, zoom, accessibility | **Partial** | Touch-first single-column layout, large targets, contextual actions, clear feedback, pause and speed. No 3D view, camera or zoom. Accessibility: semantic buttons, ARIA labels on the body map, high contrast; no screen-reader walkthrough of the monitor. |
| 17 | Technical architecture | **Implemented** | Modular ES modules with stable boundaries, no framework, deterministic engine, tests, documented platform limits. |
| 18 | Staged development, tests, changelog | **Implemented** | `node tests.mjs` (18 tests), CHANGELOG.md, this inventory. |
| 19 | New independent repository, V3 untouched | **Implemented** | New public repository; the existing platform was only read. |
| 20 | Integration guide and rollback | **Implemented (document only)** | See INTEGRATION.md. No integration performed. |
| 21 | Deliverables 1-14 | **Partial** | App, preview, source, repository, architecture, clinical module docs, install instructions, test results, performance report, inventory, limitations, integration spec and rollback plan, changelog all exist. Performance is measured on paper, not on the target phone. |
| 22 | Approval rules | **Implemented** | No paid services, no credentials, no changes to the existing platform. |

## Explicitly mocked or absent (do not present as working)

- No 3D patient, no facial animation, no voice.
- No defibrillator, ventilator, infusion pump or suction machine.
- No CPR, BLS or ACLS.
- No laboratory panels or imaging.
- No paediatric, neonatal or obstetric physiology.
- No persistence between sessions: closing the tab discards the run.
- No instructor mode, no multi-user, no backend, no accounts.
