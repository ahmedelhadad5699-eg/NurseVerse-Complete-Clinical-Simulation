# Performance report

Build 56. Measured on 2026-12-23.

## Payload

Sizes from the repository; gzip level 9, which is what GitHub Pages serves a phone.

| Group | Raw | Gzip |
| --- | ---: | ---: |
| `app.js` | 94,077 | 25,986 |
| `patient.js` (18 cases) | 88,684 | 22,096 |
| `evaluate.js` | 51,438 | 14,003 |
| `engine.js` | 32,262 | 11,339 |
| `photos.js` (case photographs) | 30,747 | 23,063 |
| `styles.css` | 27,622 | 7,140 |
| `procedures.js` | 26,709 | 7,495 |
| `effects.js` | 21,674 | 6,109 |
| `patient-view.js`, `bedside.js`, `ui.js` | 36,673 | 12,444 |
| `meds.js`, `labs.js`, `vent.js`, `ecg.js` | 37,403 | 13,173 |
| `departments.js`, `rooms.js`, `rooms/*.js`, `supplies.js` | ~11,000 | ~4,600 |
| `docs.js`, `findings.js`, `audio.js`, `fullscreen.js`, `procedure-records.js` | 25,848 | 8,325 |
| `index.html`, `manifest`, `icon` | ~2,100 | ~1,000 |
| **Total** | **~482 KB** | **~155 KB** |

`photos.js` is the largest single item after gzip because it carries the room photographs. It
is the first thing to move behind a lazy load if the payload ever needs to shrink.

## Page load at phone width

Measured on the live site at 390 by 844 with the mobile viewport preset, HTTP cache warm:

| Metric | Value |
| --- | ---: |
| Time to first byte | 422 ms |
| DOM content loaded | 462 ms |
| Load event | 485 ms |
| Requests | 27 |
| Decoded bytes | 583 KB |

A cold first visit adds the 155 KB gzip transfer above. The first byte dominates; parsing and
execution of 583 KB of modules costs about 40 ms on the server-side browser used for the
measurement.

## Simulation cost

Measured in Node on the development machine, all eighteen cases:

| Workload | Cost |
| --- | ---: |
| 600 simulated seconds, per case | mean 9.7 ms, worst 20.9 ms |
| One simulated second | about 0.016 ms |
| 6,000 steps at dt = 0.1 (ten minutes at 10 Hz) | 70 ms |

The engine costs a fraction of one percent of a phone's frame budget at the 1 Hz clock the
application actually uses. Rendering, not physiology, is the cost.

## What this does not measure

- Frame rate on the target phone. The renderer was exercised in a desktop browser with a phone
  viewport, which is not the same as a phone GPU.
- Memory on the target phone.
- Battery and thermal behaviour over a long session.
- Behaviour on a slow or lossy connection beyond the gzip figure.

Those are the numbers a real device would have to produce, and they are not in this report
because they have not been measured.
