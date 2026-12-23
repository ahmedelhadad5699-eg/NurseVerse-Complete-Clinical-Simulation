# Architecture

Build 56. What the code is, why it is shaped this way, and where the boundaries are.

## Principle

The patient is the single source of truth. One physiology state drives the vital signs, the
ECG, the examination findings, the sounds, the scenario clocks, the documentation timeline
and the evaluation. Nothing renders a number it did not read from the engine.

Clinical rules never live in the rendering layer and rendering never lives in the engine.
That separation is what let eighteen departments reuse one clinical core, and it is what
makes the engine testable without a browser at all: the whole suite runs in Node.

## Modules

| Module | Role | Depends on |
| --- | --- | --- |
| `engine.js` | Pure physiology and pharmacology mechanics. No DOM, no I/O, deterministic given a seed. | `vent.js` |
| `patient.js` | Scenario data: profiles, briefing, objectives, expected criteria, wording, script beats. | none |
| `departments.js` | The eighteen departments: purpose, room, staffing, handover, equipment. | none |
| `findings.js` | Examination: fifteen sites, inspection/palpation/percussion/auscultation, findings derived from state. | `engine.js` |
| `procedures.js` | Ten step machines that validate each step and reject unsafe choices. | none |
| `procedure-records.js` | How each procedure records itself, in one place, so none can complete silently. | none |
| `effects.js` | Bedside actions that change the patient (oxygen, suction, positioning, dialysis, wound). | `engine.js` |
| `meds.js` | Ten-drug formulary, five rights, administration effects. | `engine.js` |
| `labs.js` | Blood panel derived from the engine state, with abnormal flags. | `engine.js` |
| `vent.js` | Ventilator modes, waveforms, derived pressures, alarms. | none |
| `ecg.js` | Rhythm generation and twelve-lead synthesis from the same beats. | none |
| `docs.js` | Clinical record: timeline, vital sets, notes, structured SBAR. | none |
| `evaluate.js` | Scoring: per-case criteria, criticals, safety findings, narration guard. | none |
| `audio.js` | Synthesised monitor tones and alarms through Web Audio. | none |
| `ui.js`, `patient-view.js`, `bedside.js` | Rendering: monitor, bedside, body map, panels. | engine outputs only |
| `rooms.js`, `rooms/*.js`, `photos.js` | Room definition and the photograph for each case. | none |
| `app.js` | Composition: wires the engine to the UI, runs the clock, drives the script beats. | everything |
| `styles.css`, `index.html` | Presentation and the single page shell. | none |

## Data flow

```
scenario profile -> createState() -> 600-step warm-up -> equilibrium
                          |
                          v
        step(state, dt)  (one simulated second per tick, 1 Hz clock)
                          |
        +-----------------+------------------+-------------------+
        |                 |                  |                   |
   vitals/ECG        examination        labs, meds         case clocks
        |                 |                  |                   |
        +----------> record, monitor, bedside <-----------------+
                          |
                     evaluate()
```

## Determinism

Every case is created from a fixed seed, so the same case replays identically: the same
numbers, the same ECG morphology, the same random events. That is what lets a test assert a
ten-minute trajectory and what lets a walk be reproduced from its output alone.

## The case clock

Each case owns its own deterioration, keyed to its id inside `step()`, so nothing a case
does can move another case:

- `er-sepsis-pneumonia`, `ward-uti`, `ltc-sepsis` - infection growth and a sepsis drive.
- `ccu-fast-af` - a declared rhythm change, and decompensation while the rate is uncontrolled.
- `obgyn-pph` - blood loss off the circulating volume.
- `pacu-opioid` - opioid respiratory depression.
- `nicu-apnoea` - apnoea with bradycardia.
- `dialysis-hypotension` - ultrafiltration intolerance past a set volume, faster and harder
  the faster the fluid comes off.
- `surg-postop` - atelectasis while the pain score stays high.
- `er-asthma`, `peds-asthma` - exhaustion if no bronchodilator is given.

## Boundaries that are enforced

- `engine.js` never touches the DOM, never reads a file, never calls a clock. Time is passed in.
- `evaluate.js` reads the record and the state, never the screen.
- A rule that names a clinical finding takes it from the case's own `wording` block, so one
  case can never be told about another case's findings (a test asserts this).
- The narration is not the student: a rule that scores an action requires an entry the
  trainee made, and the two deliberate exceptions are marked in the code.

## Technology choices

Plain ES modules, no framework, no build step, no dependencies. The reasons:

- The target device is a phone with 4 GB of RAM on a metered connection: 155 KB gzipped of
  application code, no framework runtime, no bundler.
- The simulation must run offline once loaded, and it does: static files, no backend.
- Nothing to install, nothing to upgrade, nothing to break in a year.

Three.js and WebGL were considered for a 3D patient and rejected for this device and this
build: the honest ceiling is a photographic room, a body map and a bedside view, not an
animated human. See `LIMITATIONS.md`.
