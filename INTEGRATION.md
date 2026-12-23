# Integration specification

Build 56. Nothing here has been executed. NurseVerse V3 has not been modified: no branch, no
database, no Supabase project has been touched.

## Who this document is written for

**Muse.** Muse is Meta's Muse AI (موسى). The owner registered it on the channel email, and by
his own instruction Muse builds and runs the NurseVerse V3 platform and its database.

That makes this document unusual: the reader on the other side is an AI that will implement
the integration from written instructions and commit to the repository. So it is written as an
instruction, not as a proposal - what exists, what Muse has to add, what is guaranteed, and the
exact interface between the two. Anything not stated here should be asked about, not assumed.

The owner has not approved an integration yet. This document is the specification to approve.

## What the simulation is, from the platform's point of view

A self-contained static application: plain ES modules, no framework, no build step, no
dependencies, no backend, no storage, no network calls after load. 155 KB gzipped. It runs from
a URL and it needs nothing from the host except a place to live and a way back.

## What the simulation exposes

A stable interface with four entry points. All of it is plain JavaScript, and all of it is
portable to any JavaScript runtime without change.

```js
import { createState, step } from './engine.js';
import { SCENARIOS, scenarioById } from './patient.js';
import { evaluate } from './evaluate.js';
import { ClinicalRecord } from './docs.js';

const scenario = scenarioById('er-sepsis-pneumonia');
const state = createState(scenario.patient.profile, seed, scenario.id); // opens at equilibrium
step(state, 1);                    // advance one simulated second
state.v                            // { hr, sbp, dbp, spo2, rr, temp, ... }
const record = new ClinicalRecord(scenario);
evaluate({ scenario, state, record, procedures: [] });
// -> { score, band, items: [{ id, label, status, explanation, critical }], critical, safety }
```

The contract, in words:

- `createState(profile, seed, scenarioId)` is deterministic. The same three arguments always
  produce the same patient, so a case can be replayed exactly.
- `step(state, dt)` advances time; `dt` is clamped to one second. It mutates only the state.
- `state.v` is the only authoritative source of vital signs. Nothing else is.
- `evaluate()` reads a state, a record and the list of completed procedures, and returns a
  score with an explanation per criterion. It never reads the screen.
- Scenario data are plain objects. They can be carried as JSON without change.

## What Muse has to add on the platform side

1. **A route.** One screen in V3 that hosts the simulation, reachable from wherever the owner
   wants it, behind a feature flag that defaults to off.
2. **The bundle.** The simulation's files copied into V3's static assets under a versioned path
   (`/simulation/v1/`), byte-identical to the tagged build in its own repository.
3. **The bridge.** Two messages, in both directions, and nothing else:

```js
// host -> simulation, once, after the WebView loads
{ type: 'launch', scenarioId: 'er-sepsis-pneumonia', seed: 20261222, mode: 'practice' }

// simulation -> host, once, when the case is scored
{ type: 'completed', scenarioId, score, band, criteria: [{ id, status, critical }], at }
```

4. **A place to put the result.** If results are to be kept, that is V3's storage and V3's
   schema, designed by Muse, and it must not require a change to the simulation. The simulation
   will keep sending the same `completed` message whether or not anyone stores it.

## What the simulation guarantees, and what it does not

Guaranteed:

- Determinism for a given seed and scenario id.
- No network calls, no storage, no cookies, no analytics, no external requests of any kind.
- The engine's public functions do not touch the DOM, so they can be run in a worker, on a
  server, or inside a React Native host.
- The evaluation returns the same result for the same state and record.

Not guaranteed:

- Frame rate inside a WebView on a given Android device. This has not been measured and is the
  first thing to measure, not the last.
- Behaviour on a device without WebGL or Web Audio. The application degrades quietly, but the
  monitor's canvas and the audio have not been tested there.
- Any clinical validity. No clinician has reviewed the content. That caveat must travel with
  the simulation into V3, on screen, not only in a README.

## Recommended integration, in order

1. **WebView first.** Ship the bundle inside V3's web export and open it in a WebView screen.
   One implementation, one renderer, one set of bugs.
2. **Native only if the WebView cannot hold the frame rate** on the slowest device that
   matters. Porting the engine is trivial - it is plain JavaScript with no DOM - but the
   renderer would have to be rewritten in React Native views. That is a different project and
   should be a separate decision by the owner.
3. **Do not fork the clinical content.** If a case needs changing, it changes here, passes the
   tests here, and is copied across. Two copies of the case data will diverge within a week.

## Dependencies

None for the simulation. On the V3 side: the WebView support already in Expo, a route, and a
feature flag. No new packages are required for the recommended path.

## What must not happen

- No change to V3's database, Supabase project or branches as part of shipping the simulation.
- No integration without the owner's explicit approval of a written plan.
- No scenario content shipped into V3 that has not passed this repository's 94 tests.
- No version of the simulation in V3 that cannot be identified: the path carries the version.

The rollback plan is in `ROLLBACK.md`.
