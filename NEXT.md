# Next

## Deliberate, not pending

- `patient-view.js` sits on an older commit carrying only an older version string. Its code is unchanged, so the missing bump changes nothing. It gets updated the next time that file's code actually changes. Do not spend a run on it.

## Where build 17 stands

Fixed and deployed: case-driven procedures (wound dressing now reachable on the post-op case), pain assessment action wired, SBAR draft reading assessments, actions, medication and observations, per-case sepsis ramps with a ten-minute trajectory test per case, supplies sheet staying open for every item kind, IV right enforced for every IV route, analgesia routed through the drug sheet, real case location in the timeline.

Owed: live walks of the post-op case (wound dressing, SBAR draft, evaluation) and the ward case in a fresh browser session; then breadth into the other departments.

## Deploy rule (learned the hard way)

`index.html` carries the version number in its script tag. Bumping without deploying `index.html` leaves the live page pointing at an old `app.js?v=N` URL, and GitHub Pages serves that URL from cache - so the new code is on main but not in the browser, and a walk looks like the fix failed. Always deploy `index.html` with the bump and confirm the script URL with `performance.getEntriesByType('resource')` before believing a walk.

## Parked: the 3D patient body (22 Dec, parent decision)

The orbit and the depth-map body are parked as a local experiment. Nothing of it ships. The live site stays on the clinical build.

Why: with a photograph the body exists only where the photograph has pixels. The cut-out ends at the chest, so above the blanket there is a head and shoulders. A head on a blanket is not a patient, and a fake body in a fake room costs more than the orbit is worth. A real scanned body needs money he has said he will not spend.

What is built and worth keeping, for whenever a real mesh arrives:
- The depth pipeline: a 27 MB Depth-Anything V2 Small ONNX model turns the approved photograph into a depth map, the photograph is segmented to a cut-out, and only the patient inside the mask is displaced. The scene is about 90 KB of photograph plus 20 KB of depth map, generated in the browser. Files: `/downloads/concept/depth.onnx`, `patient_rgba.png`, `mask.png`, `depth.png`, `ward.html`.
- The room: a hospital room in three.js with a Poly Haven studio HDRI, plain painted plaster wall, vinyl floor, hospital bed with frame and rails, draped blanket with folds and a turned-down sheet, bedside cabinet, IV pole, monitor on an arm, and a window with daylight. About 400 KB of textures.
- The orbit clamps at about 25 degrees each way, which is all a single photograph supports without inventing the far side of the patient.
So if a real mesh ever arrives (a scan, a paid asset, a working free image-to-3D), the body drops into a room that already exists.
