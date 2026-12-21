# Performance report

## Payload

Measured on 2026-12-22 from the repository contents, gzip level 9. GitHub Pages serves
these files with gzip or brotli, so the gzip column is what a phone actually downloads.

| File | Raw bytes | Gzip bytes |
| --- | ---: | ---: |
| index.html | 910 | 467 |
| styles.css | 12,576 | 3,220 |
| app.js | 37,047 | 10,213 |
| engine.js | 16,316 | 5,851 |
| ecg.js | 6,104 | 2,256 |
| patient.js | 12,275 | 4,194 |
| findings.js | 8,929 | 2,920 |
| procedures.js | 13,223 | 4,102 |
| docs.js | 4,189 | 1,464 |
| evaluate.js | 10,169 | 3,416 |
| audio.js | 6,222 | 1,717 |
| ui.js | 6,352 | 2,456 |
| icon.svg | 454 | 264 |
| manifest.webmanifest | 426 | 293 |
| **Total** | **135,192** | **42,833** |

For comparison, the existing NurseVerse V3 web entry bundle is about 2.9 MB raw / 0.83 MB
gzip before any lesson content loads. This simulation is roughly 1.5% of that on the wire.

There are **no third-party requests**: no CDN, no fonts, no analytics, no images beyond the
SVG icon. One origin, fourteen files.

## Frame and CPU behaviour

- The clinical engine steps four times per second (`SIM_DT = 0.25`), independent of the
  render rate.
- The ECG canvas is redrawn on `requestAnimationFrame`, but each frame only draws the
  pre-generated sample buffer: one polyline plus the grid. No per-frame clinical maths.
- The vitals panel re-renders six small cards four times per second.
- Memory: the ECG ring buffer is 1,500 floats (6 seconds at 250 Hz). Nothing grows over a
  session except the clinical record's text entries.

## Target device

The intended device is an OPPO A17 (4 GB RAM, MediaTek Helio G35, Android, metered mobile
data). Design decisions made for it:

- No framework and no build step, so the first paint does not wait for a hydration pass.
- 2D SVG body map instead of a WebGL model, which keeps the payload and the GPU load low.
- Audio synthesised with the Web Audio API instead of downloaded samples.
- Single-column layout from 320 px up, with 44 px minimum touch targets.

## What has and has not been measured

- **Measured:** payload sizes above; the app was loaded and exercised in a real browser
  session at the live URL, including the monitor, examination, procedures and evaluation.
- **Not measured:** frame rate and battery on the physical OPPO A17, and behaviour on a
  throttled 3G connection. Those need a session on the actual phone. Until then, treat the
  performance claims here as payload facts, not device benchmarks.

## Platform limits that are documented, not hidden

- Web Audio needs a user gesture to start; the first tap enables it.
- On iOS Safari, audio started from a `pointerdown` handler is reliable; autoplay is not
  attempted.
- The monitor is a single lead by design; no 12-lead rendering exists.
- Canvas uses device-pixel-ratio scaling capped at 2 to avoid overdrawing on high-density
  screens.
