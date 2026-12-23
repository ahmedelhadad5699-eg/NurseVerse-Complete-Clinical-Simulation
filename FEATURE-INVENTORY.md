# Verified feature inventory

Build 56. Every line below is true of this build as it stands. "Implemented" means it runs and
is covered by a test or was exercised in the browser; "partial" means it works with a named
gap; "planned" means it is not built.

| Directive section | Requirement | Status | What is actually there |
| --- | --- | --- | --- |
| 2 | 18 hospital departments | **Implemented** | Eighteen departments declared with purpose, room, staffing, handover and equipment, each with one playable case. |
| 3 | Living patient engine | **Partial** | Physiology, deterioration, recovery, pain and breathing drive everything. The visible patient is a photographic room, a bedside view and a body map with findings, not an animated 3D human. No facial expression or body animation. |
| 3 | Age-appropriate models | **Partial** | Adult, a four-year-old and a neonate, with scaled stroke volume, dead space and CO2 production. No age-specific appearance or examination. |
| 3 | Privacy, draping, consent, exposure | **Planned** | Not built. |
| 4 | Complete physical examination | **Partial** | Fifteen sites with inspection, palpation, percussion and auscultation; findings derived from the state. Not covered: musculoskeletal, breast, obstetric, neonatal and peripheral vascular scoring. |
| 4 | Auscultation with tool, chest piece, placement, correct and incorrect sites | **Implemented** | Stethoscope selection, site validation, synthesised sounds per site and condition. |
| 5 | 35 nursing procedures | **Partial** | Ten are real step machines: auscultation, IV cannulation, suction, catheterisation, wound dressing, oxygen therapy, PPE doffing, WHO checklist, dialysis session, nebulised bronchodilator. Twenty-five are not built. |
| 5 | No single "procedure complete" button | **Implemented** | Every procedure validates each step and refuses unsafe choices; every procedure declares how it records itself, and a test walks all of them. |
| 6 | Interactive medical equipment | **Partial** | Monitor (ECG, SpO2, NIBP), stethoscope, oxygen devices, nebuliser, suction, urinary catheter, dialysis machine and ventilator are functional. Defibrillator, infusion pump, syringe driver, ECG machine as a separate device and emergency trolley are not built. |
| 7 | Live monitoring | **Partial** | Live ECG with grid at 25 mm/s, heart rate, SpO2, NIBP, respiratory rate, temperature, alarms, freeze, capture, event record and resume all work, plus a generated twelve-lead view. Live trace is a single lead; lead-off detection, motion artifact and monitor enlargement are not built. |
| 7.1 | ECG freeze and documentation | **Implemented** | Freeze, calipers, capture, interpretation and the event record. |
| 8 | Central physiology engine | **Implemented** | Cardiovascular, respiratory, gas exchange, acid-base, neuro, renal, metabolic, rhythm, ventilator mechanics; deterministic per seed; 600-step warm-up so every case opens at equilibrium. |
| 9 | Medication simulation | **Partial** | Ten drugs with indication, dose range, route, five rights and physiological effect. No infusion devices, no drug interactions, no cumulative dose tracking. |
| 10 | Laboratory and diagnostics | **Partial** | One blood panel computed from the engine with reference-range flags. No trending over time, no imaging, no cultures. |
| 11 | Clinical scenario engine | **Partial** | Eighteen of the roughly forty-two cases named in the directive, one per department, with difficulty labels, evolving conditions and per-case clocks. No instructor mode, no learner-led mode, no separate assessment mode. |
| 12 | Complete nursing workflow | **Partial** | Assessment, monitoring, procedures, medicines, documentation, SBAR and escalation are one continuous flow. No shift handover continuity and no medicine round. |
| 13 | Nursing documentation | **Partial** | Timeline, vital-sign sets, nursing notes, structured SBAR and ECG events. No fluid balance chart, no care plan, no wound chart. |
| 14 | Audio and communication | **Partial** | Monitor tones and alarms synthesised with Web Audio, and synthesised breath sounds. No patient voice and no spoken handover. |
| 15 | Clinical evaluation | **Implemented** | Weighted criteria per case, critical flags, cross-cutting safety findings, plain-language explanations and score bands. Not a validated competency assessment and must not be presented as one. |
| 16 | User experience and interaction | **Implemented** | Touch-first, no bars or rubber-banding, safe areas, fullscreen where supported, one page, no install. Verified at 390 by 844 across all eighteen cases. |
| 17 | Technical architecture | **Implemented** | Modular ES modules with enforced boundaries; documented in `ARCHITECTURE.md`. React, TypeScript and Three.js were evaluated and rejected for this device and this build. |
| 18 | Development strategy and quality control | **Implemented** | 94 automated tests, headless walks for every case with a right and a wrong path, a do-nothing audit across all cases and a narration-only audit. |
| 19 | Protection of the existing platform | **Implemented** | Separate repository, no branch, database or Supabase access, and NurseVerse V3 unmodified. |
| 20 | Future integration | **Specification only** | `INTEGRATION.md` and `ROLLBACK.md`. Nothing is integrated and nothing in V3 has been touched. |
| 21 | Final deliverables | **Implemented** | This file and the nine documents beside it. |

## Cases

Eighteen playable cases, listed in `CLINICAL-MODULES.md`. The directive names about forty-two;
twenty-four of those are not built.

## The honest summary

What exists is a working clinical simulator with a real physiology engine, eighteen cases, ten
procedures, ten drugs, one laboratory panel, a monitor, an evaluation that cannot be fooled by
narration, and a phone layout verified by measurement. What does not exist is the visual
patient, the remaining procedures, the remaining cases, the remaining equipment, and any
clinical review of the numbers.
