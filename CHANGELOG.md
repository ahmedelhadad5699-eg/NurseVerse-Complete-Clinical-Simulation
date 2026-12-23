# Changelog and version history

Dates are 2026. Version numbers are the `build.json` value the page reports.

## 0.7.0 - build 56 - 23 December

**Added**

- Dialysis intolerance clock: past a set volume the patient becomes symptomatic and her
  pressure falls faster, and the faster the fluid comes off the sooner and harder it bites.
  The machine keeps reporting a good session, which is the lesson of the case. Keyed to the
  case id, so no other case is affected.
- Three tests for it: the tolerated rate still reaches the crisis, the fast rate reaches it
  sooner and lower (compared at the same moment), and the rescue is required on both.

**Fixed**

- The dialysis case could only reach its crisis if the student had already chosen the wrong
  ultrafiltration rate. A student who chose the tolerated rate never met the event.

## 0.6.0 - build 55 - 23 December

**Added**

- Asthma exhaustion moved from the browser into the engine, keyed to the two asthma case ids:
  without a bronchodilator the patient tires, the rate falls, the chest quietens. Giving
  salbutamol stops the clock. The paediatric case never had this at all before.
- Post-operative atelectasis clock: untreated pain raises the shunt and the saturation drifts,
  and it recovers when the pain is treated.
- Per-case oxygen target, so a criterion cannot demand a number the case itself does not ask
  for.
- Tests for all three.

**Changed**

- The asthma ten-minute trajectory floor moved (saturation 88 to 80, consciousness 0.95 to 0.75)
  because the exhaustion was previously invisible to that test. The floors still sit below the
  measured values.
- Every module cache token bumped together, which fixes the mixed-version page.

## 0.5.0 - build 54 - 23 December

**Fixed**

- The septic case collapsing in its first minute. The cause was the atrial-fibrillation flip
  rule, which used a per-second probability of twelve per cent instead of a per-minute one.
  Corrected, the case opens at its handover numbers and declines over ten minutes.
- A dead ectopy branch in the rhythm tick, deleted deliberately.

**Added**

- A 600-step warm-up at case creation with disease progression frozen, so every case opens at
  the model's equilibrium instead of a transient.
- A solver (`tune-baseline.mjs`) that retunes each case's resistance and starting rate so its
  settled state equals the number in its own handover.
- A stability test: every case opens at its handover numbers and holds them for the first half
  minute.
- An untreated-sepsis timeline test.

## 0.4.0 - build 53 - 23 December

**Fixed**

- Sixteen criteria across ten cases could be satisfied by the case's own narration. Every one
  now requires the student's own entry, with two deliberate exceptions annotated in the code.
- A narration-only audit across all eighteen cases, so this cannot come back silently.

## 0.3.0 - builds 45-52 - 22-23 December

- The eighteen departments and one case each.
- Ten procedures as step machines, with a registry that says how each records itself.
- Ten medicines with the five rights; one laboratory panel.
- Monitor, twelve-lead synthesis, ventilator, dialysis machine.
- Evaluation with per-case criteria, criticals and safety findings; the order of actions
  punished, not only omissions.
- Every case carrying its own wording, its own room and its own photograph.
- Rooms, supplies, fullscreen, audio.

## 0.2.0 - 22 December

- The second and third departments; the case data model with expected criteria, weights,
  criticals and script beats.

## 0.1.0 - 22 December

- First vertical slice: the emergency department, two patients, and the shared clinical
  foundation: physiology engine, examination, one procedure, one medicine, documentation,
  evaluation.

## Version rules

- The build number lives in `build.json` and in the `?v=` tokens in `index.html` and in the
  imports of `app.js`. They must always agree.
- A deploy bumps all of them together. GitHub Pages caches each module URL for about ten
  minutes, so a stale token means a page that mixes two versions of the engine.
