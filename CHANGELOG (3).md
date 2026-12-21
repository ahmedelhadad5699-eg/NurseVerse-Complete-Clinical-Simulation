# Changelog

## 0.1.0 - 2026-12-22

First vertical slice. Emergency Department, two patients, shared clinical foundation.

**Added**

- Central physiology engine (`engine.js`): cardiovascular (preload, contractility, SVR,
  baroreflex), respiratory (drive, compliance, dead space, alveolar ventilation), gas
  exchange (alveolar gas equation, shunt, Hill curve with Bohr shift), acid-base
  (Henderson-Hasselbalch with lactate), neurological (consciousness to AVPU/GCS), renal
  (urine output), thermoregulation (fever curve), lactate production and clearance.
- Deterministic seeding so a scenario replays identically.
- ECG synthesis (`ecg.js`) from the engine state: sinus, sinus tachycardia, sinus
  bradycardia, atrial fibrillation, SVT, VT, VF, asystole, with respiratory baseline wander,
  noise, 25 mm/s grid rendering, strip capture.
- Live monitor with attachable ECG, SpO2 and NIBP; alarms; display freeze that does not
  stop the patient; ECG event record with interpretation and note; resume.
- Examination layer (`findings.js`): 15 sites, four techniques, findings derived from the
  live state, sounds specified for synthesis.
- Procedures (`procedures.js`): chest auscultation, peripheral IV cannulation, oxygen
  therapy, nebulised bronchodilator - each a validated step machine.
- Documentation (`docs.js`): timestamped timeline with separated sources, vital-signs chart,
  nursing note, SBAR handover, ECG events, medication record, text export.
- Evaluation (`evaluate.js`): per-action scoring with explanations, six domains, critical
  safety flags, narrative feedback, disclaimer.
- Audio (`audio.js`): synthesised heart, breath, crackle, wheeze, bowel and alarm sounds.
- Two Emergency Department scenarios: pneumonia with sepsis; acute severe asthma with a
  silent-chest deterioration path.
- Department registry declaring all 18 departments with honest status.
- 18 automated tests (`node tests.mjs`).
- Documentation: README, ARCHITECTURE, CLINICAL-REFERENCES, FEATURE-INVENTORY,
  PERFORMANCE, INTEGRATION.

**Known gaps**

- One department playable of eighteen; four procedures of thirty-five.
- No 3D patient, no voice, no imaging, no laboratory panels, no ventilator or defibrillator.
- No persistence between sessions.
- Clinical content has not been reviewed by a clinician.
