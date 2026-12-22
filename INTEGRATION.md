# Integration with NurseVerse V3

**Status: specification only. Nothing has been integrated, and the existing platform has not
been modified.** Any integration needs the owner's explicit approval first.

## What exists today

- **NurseVerse V3**: Expo SDK 52 / React Native 0.76 / TypeScript app, exported to web with
  `expo export --platform web` and served from GitHub Pages at `/nurseverse-v3/`. Android
  APK built through GitHub Actions. State persisted with AsyncStorage; Supabase for auth and
  community data; content served from on-demand JSON chunks behind a service worker.
- **This simulation**: dependency-free ES modules served as static files, a deterministic
  physiology engine, scenario data, and an evaluation engine. No backend, no accounts, no
  storage.

## Recommended integration order

### 1. WebView embed (recommended first)

The simulation runs unmodified inside `react-native-webview` in the V3 app and inside an
`<iframe>` on the V3 web build.

- Ship the built simulation under `public/simulation/` in V3 so it is served from the same
  origin. Same-origin avoids cross-origin storage and audio restrictions.
- Pass the entry point as `simulation/index.html?scenario=er-sepsis-pneumonia&embed=1`.
  The `embed` flag is a small future addition that hides the top bar's exit button and
  reports results upward instead of navigating.
- Result handshake (to be implemented when integration is approved):
  `window.parent.postMessage({ type: 'nv-simulation-result', scenarioId, score, domains, critical, completedAt }, '*')`
  and a matching `postMessage` listener in the V3 screen that stores the result through the
  existing progress context.
- Cost: about one day of work in V3, no changes to the simulation's clinical core.

Trade-offs: a WebView cannot use native haptics or the native audio session, and the page
loads its own bundle (small: see PERFORMANCE.md). On a 4 GB phone this is the cheapest path
and the only one that requires no rewrite.

### 2. Native port (later, if the simulation becomes a core feature)

Port `engine.js`, `ecg.js`, `findings.js`, `procedures.js`, `docs.js` and `evaluate.js`
unchanged - they are pure modules with no DOM access. Only `ui.js` and `app.js` need
rewriting as React Native components. The interfaces below are the contract.

### 3. What must not happen

- Do not merge simulation code into the V3 repository's `main` while the platform is live.
- Do not reuse V3's Supabase project for simulation data without a separate schema review.
- Do not alter V3's lessons, questions, progress or auth to make room for this.

## Data contracts

### Scenario (input)

```js
{
  id: 'er-sepsis-pneumonia',
  department: 'er',
  title: string,
  difficulty: 'Core' | 'Advanced',
  status: 'implemented' | 'planned',
  patient: {
    name, age, sex, weightKg,
    presentation, history: string[], allergies: string[], medications: string[],
    profile: { hr, rr, temp, vol, svr, compliance, shunt, infection, sepsisDrive, lactate, consciousness, painScore, glucose }
  },
  briefing: string,
  objectives: string[],
  references: string[],
  script: [{ at: number, note: string }],
  expected: [{ id, label, domain, weight, critical? }]
}
```

### Result (output, for V3 progress)

```js
{
  scenarioId, score, band: 'Competent' | 'Developing' | 'Needs practice',
  domains: { assessment, intervention, safety, reasoning, documentation, communication },
  items: [{ id, label, status: 'met' | 'partial' | 'missed', points, max, explanation, critical }],
  safety: [{ id, label, explanation, reference }],
  narrative, disclaimer, completedAt
}
```

### Record (output, for an educator view later)

`record.toText()` returns the timestamped clinical record with each entry's source
(`system`, `device`, `trainee`). It is plain text by design so it can be stored, printed or
attached without a schema.

## Linking results to NurseVerse content (later)

The evaluation's `items[].id` values are stable strings (`oxygen`, `fluid`, `antibiotic`,
`allergy`, `sbar`...). A mapping table from item id to NurseVerse lesson id can be added on
the V3 side without touching this project. That satisfies the directive's requirement to
connect learning gaps to existing educational content **without modifying the library**.

## Rollback plan

1. The simulation lives in its own repository and its own URL path; removing the V3 entry
   point (a route and a menu item) fully disables it.
2. V3's data model is untouched: no new tables, no new columns, no migrations. Results are
   stored through the existing progress mechanism, or not at all.
3. If the WebView proves unstable on low-end devices, the fallback is to open the
   simulation URL in the system browser from the V3 screen, which needs no embedded runtime.
4. Because this project has no backend and no accounts, deleting its folder and route
   leaves no residue anywhere else.

## Performance and device notes for integration

- The whole simulation is a few hundred kilobytes of text; it loads in one request batch and
  needs no service-worker warm-up.
- It is designed for 360-412 px wide screens and works at desktop widths.
- Audio needs one user gesture before the Web Audio context starts; the first tap on any
  button satisfies that.
- No storage APIs are used, so it cannot collide with V3's AsyncStorage keys.
