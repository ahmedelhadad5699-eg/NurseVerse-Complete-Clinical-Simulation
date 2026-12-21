# Clinical references and review status

Every clinical claim in this build is meant to trace to a named source. This file lists
what was used, what the model simplifies, and what still needs a clinician's signature.

> **Review status: NOT clinically reviewed.** The content was drafted from the guideline
> summaries below and needs review by a qualified nurse educator or clinician before it is
> used for teaching or assessment. Nothing here has been validated against real patients.

## Sources used

| Area | Source | What was taken from it |
| --- | --- | --- |
| Sepsis recognition | Singer M et al., "The Third International Consensus Definitions for Sepsis and Septic Shock (Sepsis-3)", JAMA 2016 | qSOFA items: respiratory rate >= 22/min, altered mentation, systolic BP <= 100 mmHg |
| Sepsis treatment | Evans L et al., "Surviving Sepsis Campaign: International Guidelines for Management of Sepsis and Septic Shock 2021" | Crystalloid resuscitation for sepsis-induced hypoperfusion; antimicrobials within one hour for septic shock; lactate measurement; MAP target 65 mmHg |
| Sepsis pathway (UK) | NICE NG51, "Sepsis: recognition, diagnosis and early management" | Structured assessment, early warning, escalation language |
| Oxygen therapy | O'Driscoll BR et al., "BTS guideline for oxygen use in adults in healthcare and emergency settings", Thorax 2017 | Target saturation 94-98% for most acutely unwell adults; 88-92% for those at risk of hypercapnic respiratory failure; device and flow ranges |
| Asthma | Global Initiative for Asthma (GINA), Global Strategy for Asthma Management and Prevention, 2024 update | Acute severe asthma: titrate oxygen to 93-95%, repeated inhaled short-acting beta-2 agonist, systemic corticosteroids, reassess response |
| Asthma (UK) | BTS/SIGN British guideline on the management of asthma (SIGN 158) | Severity assessment, silent chest as a sign of life-threatening deterioration |
| Peripheral IV therapy | Infusion Nurses Society, Infusion Therapy Standards of Practice (2021) | Skin antisepsis, site selection, cannula fixation, documentation elements |
| Infection prevention | WHO Guidelines on Hand Hygiene in Health Care; WHO standard precautions | Hand hygiene before patient contact and before an aseptic procedure; gloves for exposure risk |
| Patient identification | WHO Patient Safety Solutions: patient identification | Two identifiers before procedures and medication administration |

## What the physiology model simplifies (deliberately)

The engine is a teaching model, not a patient. These are known simplifications, stated so
nobody mistakes the numbers for physiology:

- **Single-compartment cardiovascular model.** Stroke volume comes from a Frank-Starling
  curve on relative volume, contractility and heart rate; MAP is cardiac output times a
  relative systemic vascular resistance. There is no beat-to-beat waveform physiology, no
  ventricular interdependence and no pulmonary artery pressure.
- **Gas exchange by shunt fraction.** Alveolar gas equation plus a fixed shunt and a Hill
  curve for saturation. No V/Q distribution across lung zones, no diffusion capacity, no
  oxygen extraction ratio.
- **Acid-base by Henderson-Hasselbalch with one bicarbonate pool.** No renal compensation
  curve, no anion gap breakdown, no mixed disorders.
- **Consciousness as a single scalar** mapped to AVPU and an approximate GCS. Not a real
  neurological examination; pupils and reflexes are text-level only.
- **No vasopressor, ventilator, transfusion or renal replacement support** in this stage.
  A patient in late shock cannot be rescued here, which is realistic for a ward-level
  first hour but a real limitation of the scenario.
- **Rhythm generation** produces teaching morphologies (sinus, atrial fibrillation, SVT, VT,
  VF, asystole) on one monitored lead. It is not a 12-lead system and not diagnostic.
- **Paediatric and neonatal physiology is not modelled yet.** The engine assumes an adult.

## What needs a clinician's review before use

1. Every scenario's expected actions and their weights.
2. The drug names, doses and routes used in the scenarios (ceftriaxone 2 g, hydrocortisone
   100 mg, salbutamol 5 mg nebulised, 500 mL crystalloid bolus).
3. The target saturations per scenario and the oxygen device/flow table.
4. The examination findings wording, especially the crackles/wheeze descriptions.
5. The evaluation rules, particularly which errors are treated as critical.
6. The "silent chest" deterioration script in the asthma scenario.

Each scenario carries its own reference list in `patient.js`, shown to the learner on the
evaluation screen.
