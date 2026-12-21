# NurseVerse Complete Clinical Simulation

An independent, patient-centred hospital simulation for nursing education. Built as a
separate project from NurseVerse V3; nothing here touches the existing platform.

**Live preview:** https://ahmedelhadad5699-eg.github.io/NurseVerse-Complete-Clinical-Simulation/

> Educational simulation. Not a medical device, not clinical advice, and not a validated
> assessment. Clinical content is flagged for review by a qualified clinician.

## What this is

One shared clinical foundation - a physiology engine, a physical-examination layer, an
interactive procedure layer, a live monitor with ECG capture, documentation, and an
evaluation engine - and a department registry that every hospital department plugs into.

This stage ships **one department done properly: the Emergency Department**, with two
patients:

1. **Breathless and confused: pneumonia with sepsis** (68-year-old man)
2. **Acute severe asthma in a young adult** (24-year-old woman)

## What actually works

| Capability | Status |
| --- | --- |
| Physiology engine (cardiovascular, respiratory, gas exchange, acid-base, neuro, renal, temperature) | Implemented and tested |
| Live ECG generated from the same state as the vital signs (sinus, tachy, brady, AF, VT, VF, asystole) | Implemented and tested |
| Monitor with attachable ECG / SpO2 / NIBP, alarms, freeze, ECG capture and event record | Implemented |
| Freeze is display-only: the patient keeps evolving while you document | Implemented and tested |
| Physical examination on a body map (inspect / palpate / percuss / auscultate) with findings derived from state | Implemented and tested |
| Auscultation procedure (tool, chest piece, two sites, recorded finding) with synthesised heart and lung sounds | Implemented and tested |
| IV cannulation procedure (identification, hand hygiene, supplies, gloves, tourniquet, site choice, asepsis, angle and depth to flashback, secure, document) | Implemented and tested |
| Oxygen therapy procedure (device, flow, apply) with the saturation responding over time | Implemented and tested |
| Nebulised bronchodilator procedure (asthma scenario) | Implemented |
| Clinical actions: fluid bolus, antibiotic (with allergy gate), positioning, analgesia | Implemented |
| Documentation: timeline, vital-signs chart, nursing note, SBAR, ECG events, MAR | Implemented and tested |
| Evaluation with domain scores, explained mistakes and critical safety flags | Implemented and tested |
| Synthesised audio (heart, breath, crackles, wheeze, bowel, alarms) | Implemented, device-dependent |
| 3D patient model, camera movement, first-person view | **Not implemented** (see ARCHITECTURE.md for why) |
| 17 other departments | **Planned** - declared in the registry, not playable |
| Medication reference, laboratory panels, imaging, ventilator, defibrillator, CPR | **Planned** |
| Instructor-led / assessment modes, multi-user, persistence | **Planned** |

Full detail, including what is mocked or blocked: [FEATURE-INVENTORY.md](FEATURE-INVENTORY.md).

## Run it

The app is plain ES modules with no build step and no dependencies.

```bash
cd NurseVerse-Complete-Clinical-Simulation
python3 -m http.server 8080     # then open http://localhost:8080
node tests.mjs                  # 18 automated tests over the clinical core
```

## Repository layout

```
index.html            app shell
styles.css            mobile-first styling
app.js                screens, simulation clock, wiring
engine.js             central physiology engine (pure, deterministic)
ecg.js                ECG synthesis from the engine state
patient.js            department registry, patient profiles, scenario data
findings.js           examination findings derived from state
procedures.js         step-machine procedures with validation
docs.js               clinical record (timeline, chart, notes, SBAR)
evaluate.js           evaluation engine
audio.js              Web Audio synthesis
ui.js                 rendering helpers
tests.mjs             automated tests (node --test)
ARCHITECTURE.md       module boundaries, data flow, how to add a department
CLINICAL-REFERENCES.md sources and what still needs clinician review
FEATURE-INVENTORY.md  honest per-feature status
PERFORMANCE.md        measured sizes and device targets
INTEGRATION.md        how this would plug into NurseVerse V3, and rollback
CHANGELOG.md          version history
```

## Device target

Built for a phone with 4 GB of RAM on a metered connection: no framework, no CDN, no
external fonts, no images beyond one SVG icon. Everything is served from the repository
itself. See [PERFORMANCE.md](PERFORMANCE.md).

## Licence

Not licensed for redistribution. Clinical content is educational and unvalidated.
