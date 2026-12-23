# Automated test results

Build 56. Command: `node tests.mjs`. Result: **94 tests, 94 pass, 0 fail** (2.9 s on the
development machine, Node 22).

These are engineering tests. They check that the model behaves as claimed and that the
evaluation does what it says. They are not a clinical validation and no clinician has
reviewed the content; see `LIMITATIONS.md`.

## What is covered

**The physiology model** - baseline ranges for a healthy adult; determinism from a seed; the
oxygen-haemoglobin curve; a hand-calculated shunt; pH against CO2 and bicarbonate; sepsis
producing hypoxaemia, hypotension, lactate and oliguria; oxygen correcting hypoxaemia in three
minutes; a fluid bolus raising pressure in a hypovolaemic patient; the model staying finite
over twenty simulated minutes.

**The ECG** - morphologies per rhythm, a measured rate that matches what the monitor shows, a
twelve-lead set generated from the same beats, and a captured strip that does not change the
patient.

**Examination and procedures** - crackles at the right base and clear sounds elsewhere; wheeze,
and a silent chest after fatigue; auscultation requiring two sites; cannulation refusing
skipped identification and arterial puncture; a procedure refusing to start without its
equipment; every procedure declaring how it records itself; the five rights refusing a wrong
drug, dose or route.

**The case clocks** - the untreated septic patient declining on a human timescale; an untreated
asthma attack tiring with the rate falling, and a bronchodilator stopping that clock; the
paediatric case tiring sooner; untreated post-operative pain collapsing the bases and analgesia
stopping it; the dialysis case reaching its crisis at the tolerated rate, faster and worse at
the fast rate, with the rescue required on both.

**Evaluation honesty** - doing nothing scores nothing on every case; the narration-only record
scores nothing; no rule names another case's findings; the order of actions is punished, not
only the omission (ICU, isolation, theatre, paediatric, coronary care, recovery, cath lab,
anaphylaxis, rehabilitation, care home, community); every case opens at its handover numbers
and holds for the first half minute; every case stays inside a named survivable band for ten
minutes of doing nothing.

**The shell** - every declared department has a purpose, a room, staffing, handover and
equipment; every case carries a photograph that exists and no case borrows another
department's room; the page is built to be filled with no rubber-banding; fullscreen degrades
quietly where the API is absent.

## What is not covered

- Anything requiring a clinician's judgement: whether a dose is right, whether a value is
  realistic for that patient, whether the priorities are the ones a ward would set.
- Real-time rendering: the tests do not measure frame rate or the appearance of the screen.
  The phone-width pass was done separately in a browser and is described in `PERFORMANCE.md`.
- Accessibility: no screen reader, contrast or keyboard-navigation tests.
- Anything about the phone itself: battery, thermal throttling, touch accuracy.
