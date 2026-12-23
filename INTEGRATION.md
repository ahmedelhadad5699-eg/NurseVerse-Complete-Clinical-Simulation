# Integration specification

Build 56. Nothing here has been executed. NurseVerse V3 has not been read beyond its public
shape, has not been modified, and no branch, database or Supabase project has been touched.

## Two different integrations, and one gap

The directive asks for an integration specification for "Muse Meta" (section 21, deliverable
12) and separately for integration with NurseVerse V3 (section 20). The directive defines
NurseVerse V3; it names "Muse Meta" once, in the deliverables list, and defines it nowhere.

So this document specifies the V3 integration in full and describes, in the last section, the
interface any such "Muse Meta" integration would need. **What Muse Meta is has to come from the
owner before anything is designed.** A specification written on a guess about the target
platform is worse than none.

## What this simulation exposes

A stable, dependency-free interface. No DOM, no storage, no network.

```js
import { createState, step } from './engine.js';
import { SCENARIOS, scenarioById } from './patient.js';
import { evaluate } from './evaluate.js';
import { ClinicalRecord } from './docs.js';

const scenario = scenarioById('er-sepsis-pneumonia');
const state = createState(scenario.patient.profile, seed, scenario.id); // opens at equilibrium
step(state, 1);                     // advance one simulated second
state.v                             // { hr, sbp, dbp, spo2, rr, temp, ... }
const record = new ClinicalRecord(scenario);
evaluate({ scenario, state, record, procedures: [] }); // { score, band, items, critical, safety }
```

The contract, in words:

- `createState(profile, seed, id)` returns a deterministic state. The same three arguments
  always produce the same patient.
- `step(state, dt)` advances time. `dt` is clamped to one second. The function is pure with
  respect to everything except the state object.
- `state.v` is the only place vitals are read from. Nothing else is authoritative.
- `evaluate()` reads a state, a record and a list of completed procedures, and returns a score
  with per-criterion explanations. It never reads the screen.
- Scenario data is plain objects. A host application can carry them as JSON without change.

## Integration with NurseVerse V3

V3 today: Expo SDK 52 / React Native 0.76 / TypeScript, exported for web with
`expo export --platform web` and served from GitHub Pages; Android APK built by GitHub Actions;
AsyncStorage for local state; Supabase for auth and community data; content delivered as JSON
chunks behind a service worker.

### Recommended approach: WebView, then native only if the WebView is not enough

1. **WebView first.** Ship this application as a static bundle inside V3's web export and open
   it in a WebView screen. It is already a self-contained ES-module application with no
   backend, so it needs nothing from V3 except a URL and a way back.
2. **Message bridge.** Two messages only, both small:
   - host to simulation: `{ type: 'launch', scenarioId, seed, mode }`
   - simulation to host: `{ type: 'completed', scenarioId, score, band, criteria, at }`
   Anything richer is a new design, not an integration.
3. **Native only if the WebView cannot hold 60 fps on the target device.** Porting the engine
   is trivial - it is plain JavaScript with no DOM - but the renderer would have to be
   rewritten in React Native views, which is a different project.

### Why not native first

The engine is portable in an afternoon; the rendering is not. A native port would duplicate
the renderer, and two renderers diverge. The WebView keeps one implementation of both.

### Dependencies

None for the simulation. On the V3 side: the existing WebView support in Expo, a route to the
screen, and a place to put the bundle. No new packages are required for the recommended path.

### Performance and device compatibility

The application is 155 KB gzipped and costs about 10 ms of engine work per simulated minute.
A WebView that can render a page can run this. The risk is the WebView's canvas performance on
a low-end Android device, which has not been measured; that measurement is the first task of
any integration, not the last.

## The "Muse Meta" interface, if it is to be built

Any client - glasses, headset, another app - would need exactly the four things above: create a
state, step it, read `state.v`, and submit a record for evaluation. What cannot be specified
without the owner is:

- what Muse Meta is and which platform it runs on;
- whether it renders the patient, or only reads and speaks;
- what interaction model it has (voice, gaze, gesture, touch);
- what it is allowed to send back.

## What must not happen

- No change to V3's database, Supabase project or branches as part of an integration.
- No integration without the owner's explicit approval of a written plan.
- No scenario content shipped into V3 that has not passed this repository's tests.
