# Architecture

## Principle

The patient is the single source of truth. One physiology state drives the vital signs,
the ECG, the examination findings, the sounds, the scenario triggers, the documentation
timeline and the evaluation. Nothing renders a number it did not read from the engine.

Clinical rules never live in the rendering layer, and rendering never lives in the
engine. That separation is what lets a new department reuse the whole clinical core.

## Modules and boundaries

```
                     +---------------------+
                     |   engine.js         |  pure physiology, deterministic
                     |  (no DOM, no I/O)   |
                     +----------+----------+
                                | state
        +-----------------------+------------------------+
        |                       |                        |
   ecg.js                 findings.js             evaluate.js
 (waveform from state)  (exam findings)         (judges the record)
        |                       |                        |
        +-----------+-----------+------------+-----------+
                    |                        |
                 audio.js                  docs.js
             (Web Audio synthesis)     (clinical record)
                    |                        |
                    +-----------+------------+
                                |
                          ui.js (draw only)
                                |
                          app.js (clock, screens, wiring)
```

| Module | Owns | Must not |
| --- | --- | --- |
| `engine.js` | Physiology state, disease progression, interventions, derived vitals | Touch the DOM, timers, audio or storage |
| `ecg.js` | Waveform synthesis and strip capture | Change the patient state |
| `findings.js` | Examination results per site and technique | Decide what the trainee has done |
| `procedures.js` | Step machines and validation | Apply physiological effects itself |
| `docs.js` | The clinical record and its sources | Invent entries the trainee did not make |
| `evaluate.js` | Scoring and feedback | Read the DOM |
| `audio.js` | Sound synthesis | Decide clinical state |
| `ui.js` | Drawing and HTML fragments | Hold clinical logic |
| `app.js` | Clock, screens, event wiring, persistence of UI state | Contain clinical rules |
| `patient.js` | Department registry, patient profiles, scenario data, expected actions | Contain physiology |

## Data flow per tick

1. `app.js` timer fires every 200 ms.
2. `engine.step(state, 0.25 * speed)` advances disease, baroreflex, gas exchange, acid-base,
   lactate, temperature, consciousness and rhythm.
3. `ecg.advance(dt)` appends samples generated from the same state.
4. Scenario script beats and crossing checks (first hypoxia, falling consciousness) write
   **system** entries into the record.
5. `ui.updateMonitor()` re-reads `state.v` and redraws. The ECG canvas is drawn on
   `requestAnimationFrame`.

## Freeze versus capture versus documentation

Four different things, deliberately kept apart:

- **Display freeze** stops drawing new samples on the canvas. The engine keeps stepping.
- **Capture** copies the current strip into an ECG event record with its interpretation,
  note and simulation time.
- **Documentation** writes the event into the clinical timeline.
- **Resume** returns the canvas to live drawing.

A test asserts that capturing does not change `state.p.t` or the heart rate.

## Adding a department

1. Add an entry to `DEPARTMENTS` in `patient.js` with purpose, equipment and workflow.
2. Add one or more scenarios to `SCENARIOS`: a patient profile (the engine fields),
   a briefing, objectives, references, scripted beats and the expected actions.
3. If the department needs new physiology, add it to `engine.js` as parameters with
   defaults, not as special cases in screens.
4. If it needs new procedures, add step machines to `procedures.js`.
5. If it needs new findings, add sites and rules to `findings.js`.
6. Add tests to `tests.mjs` for every new clinical relationship you claim.

No screen code changes are needed for a new scenario that reuses existing procedures.

## Rendering decisions and their reasons

- **2D body map, not a 3D model.** The target device is a 4 GB Android phone on limited
  data. A WebGL human model with anatomy, draping and touch-accurate auscultation points
  is achievable on a desktop but would dominate the download and the frame budget on that
  phone. The clinical value here is in the findings, not the mesh, so the body is a
  layered SVG with precise hit regions. A 3D view is a later, optional layer behind the
  same `findings.js` interface.
- **No framework.** Plain ES modules keep the payload small, remove the build step and let
  the same files be read and audited directly. The module boundaries above give the same
  separation a framework would.
- **Synthesised audio.** Recorded heart and lung sounds would add megabytes and could
  contradict the monitor. Synthesis keeps sound tied to the same numbers.

## Determinism and testing

`mulberry32` seeds every random draw, so a scenario replays identically from a seed.
`tests.mjs` runs 18 tests with `node --test` over the clinical core: physiology
relationships, the oxygen-haemoglobin curve, acid-base behaviour, deterioration,
treatment response, ECG generation, freeze/capture isolation, examination findings,
procedure validation, record separation and evaluation scoring.
