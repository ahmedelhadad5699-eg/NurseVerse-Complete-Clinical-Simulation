# Next

## 23 Dec, 05:52: build 62 - the infarct case stops teaching two wrong things, and the note drafts itself

Repo verified for build 62 (all six files match the local git blobs): app.js, build.json, index.html, evaluate.js, meds.js, patient.js. GitHub Pages still served build.json 61 at the time of writing; app.js and evaluate.js were already the new code. The one-shot check confirms the rest.

Found by the MI phone walk at 390 on build 60, both fixed:
1. Metoprolol was refused at the five rights as "not indicated for myocardial-infarction". An IV beta-blocker is part of the treatment of ongoing ischaemic pain with a high rate and pressure, so the case was teaching a student to withhold it. Its indications now include an infarct, the note carries the caution (not in a hypotensive, bradycardic or shocked patient), and it still refuses without IV access.
2. The case asked for oxygen and then docked a student for not giving it to a patient at 96% on air, with the line "despite hypoxaemia", while its own reference says oxygen only for hypoxaemia. New case flag `oxygenNotRequired`: withholding at or above target scores `not-required`, which pays nothing and leaves the denominator, so a student who does nothing still earns nothing. Giving oxygen to a patient who is not hypoxaemic is now `partial`. A patient who falls below target still scores `missed`. Briefing, objective and row label all say oxygen only if his saturation is low. Two existing safety tests (no case credits a criterion when nothing is done; narration does not pay for criteria) caught the first version, which paid it as met.

Also in build 62: the nursing note has a "Draft from what I did and found" button, the same helper the SBAR already had. It drafts only from recorded findings, actions and observations, never invents text, and saves nothing.

Suite 99 of 99.

Deploy lesson, now the rule: the upload page dedupes against files that still exist and renames to `file (n).js`, and the delete-first workaround has a race - a stale contents API made the delete look uncommitted while it had in fact committed, so the next upload was renamed and the name check failed. Use the web editor for any file being replaced: `github.com/<repo>/edit/main/<file>`, fill the editor textbox with `form-input --value-file`, commit, then click the modal's `^Commit changes$` button. No delete, no rename, no race. For a file that is genuinely absent, `/new/main?filename=<file>` does the same and commits with a default message (app.js carries "Update fmt.Println message..." - cosmetic, fix on the next real edit of it).

## 23 Dec, 02:41 onwards: build 48 - the four plates, and the header refinement

Deployed and live: build 48. https://ahmedelhadad5699-eg.github.io/NurseVerse-Complete-Clinical-Simulation/

Plates generated (image model, no real patient, 540x360 JPEG at 27-30 KB, one module per room):
- `rooms/icu.js` (39,677) - intensive care bay, intubated patient, ventilator circuit, infusion pumps, arterial line. `icu-ventilated` now points at it; the ED photograph is gone from that case.
- `rooms/asthma.js` (36,832) - ED bay at night, patient sitting up with a nebuliser mask, compressor, peak flow meter. `er-asthma` points at it; no longer shares the sepsis photograph.
- `rooms/recovery.js` (38,866) - recovery bay, head up, oxygen mask, monitor, drip stand. `pacu-opioid` points at it; the theatre plate is gone.
- `rooms/cathlab.js` (38,345) - catheterisation lab, C-arm, angiogram on screen, staff from behind in lead aprons. `cathlab-bleed` points at it; the coronary plate is gone.
All four photoPending declarations removed. Still pending: opd (clinic room), rehab (gym), ltc (care home room), community (front room).

Header: `app.js` now shows the department alone under 430 px, since the case title is already in the handover panel. On a 390 px phone the name still ellipsises its age ("Mr. Hany R. - 6...") and the longest departments ellipsise too (Cardiac Catheterization Unit, Post-Anesthesia Care Unit, Community and Home Healthcare). That is the truncation that was asked for; nothing overlaps the clock in either orientation.

Walks on the live site at 390x844, build 48, all modules confirmed at v=48:
- asthma, ICU, cath lab, pacu, opd, rehab, ltc, community, and the older ward-uti case all opened, header correct, plate rendered.
- pacu worked further: Care tab, "Open the airway and support it" recorded in the timeline at 00:08 ("Airway opened with a jaw thrust and held open; the snoring stopped"), with the system entry for the falling GCS at 00:00 above it. Record tab renders the note, SBAR and timeline.

Deploy note: 16 files, one at a time, each verified by blob sha against the local file. The GitHub Pages CDN served the old build.json for about two minutes after the last commit; the page must be loaded with a cache-busting query before believing a walk.

## 23 Dec, 03:00: build 49 - the last four plates, and the honorific dropped

Live: build 49. All eighteen departments that have a case now have their own room photograph; no case borrows another department's room and no `photoPending` remains.

New rooms: `clinic` (outpatient), `gym` (rehabilitation), `carehome` (long-term care), `frontroom` (home visit). Header now drops Mr/Mrs/Ms/Dr under 430 px so the name and the real age fit ("Rania M. - 34F").

Known shortfall: the clinic plate has no patient in it - a consultation room with an empty couch. Every other plate has a patient in the bed. Regenerate with the patient seated on the couch.

Deploy lesson (second time tonight, now understood):
- the upload widget stages by NAME per browser session; re-uploading a name the session has already seen produces "patient (3).js" instead of overwriting. A fresh browser session per name is the only reliable route through the web editor.
- the Commit button can accept a click while the file is still staging, and the commit then lands with nothing or with an older staged file. Four files reported "committed" and read back at the old sha.
- the GitHub contents API also caches for a minute or two, so a read-back immediately after a commit can show the old sha even when the commit landed. Check the commits list for a fresh timestamp before concluding a commit failed.
- the only verification worth trusting is the blob sha of the file against the local copy, retried until it matches.

## 23 Dec, 03:30: build 50 - the alert band, and the two plates with the patient in them

Live and verified on the site: the alert is now its own band. `#toast-host` moved out of the floating card at bottom 5.2rem (which put "Consciousness falling (GCS 12)" straight through the handover sentence) and into the flow between the header and the screen, with its own background and border. Verified in the browser: the DOM order is HEADER, #toast-host, MAIN, NAV, and a temperature toast renders in the band while the content below is pushed down, nothing covered.

Header: the honorific is dropped under 430 px, so it reads "Rania M. - 34F" with the real age.

Plates regenerated with the patient in them: clinic (her sitting on the couch, cannula in, drip line) and rehabilitation gym (him in the chair, gait belt held by a nurse, frame in front of him). Both modules uploaded and byte-verified on the repo.

THE RULE: the truth is the page, never the API's report of a file. The GitHub contents API caches for minutes and will report the OLD sha for a file that has already been committed. Four files tonight were "verified" as not landing when they had landed, and I spent three browser sessions re-uploading them. The truth is only visible in the page: load the site and read what is actually there. Check the commits list for a fresh timestamp as a second opinion. Never conclude a commit failed from a contents-API read alone.

Second lesson: GitHub Pages caches each module URL. A room module replaced without a token bump keeps serving the old image for up to ten minutes after the first fetch, so the visible site lags the repo. A bump is what makes a replaced photograph appear.

## 23 Dec, 03:40: the case audit, and two recognisers that paid for inaction (build 52)

`walk-audit.mjs` starts every scenario, attaches nothing, runs ten minutes and evaluates. It found two recognisers that credited a criterion for an empty record:
- `opd-anaphylaxis` / `position-flat` ("Lay her flat with the legs up") was met whenever she had not been sat up, so doing nothing earned a critical criterion. Now it needs the record to say she was laid flat; the wrong path (sit her up) still fails it as critical.
- `opd-anaphylaxis` / `recognise-reaction` was met by the case's own narration ("her lips are tingling and her throat is tight" is a system entry). It now needs the student's own entry.

On the live page, doing nothing on the anaphylaxis case scored 12% with Assessment 75%; after the fix it scores 0% and both criteria are missed with their explanations. Tests: 87 of 87, including two new ones - "no case credits a criterion when nothing has been done" (with the cath lab position criterion exempt by name, because that one is an omission: the harm is sitting him up) and "the case narrating the reaction is not the student recognising it".

The same class of bug is still open everywhere else: 45 other recognisers read `record.entries` without asking who wrote the entry, so any criterion whose words appear in the scenario's own narration or script beats can be satisfied by the narrator. A blanket filter broke 12 existing tests (some criteria legitimately read a system observation), so the sweep has to be done rule by rule, with a test each.

Still owed: the proper right-path and wrong-path walks of the ten cases that have none (er-sepsis-pneumonia, surg-postop, ward-uti, er-asthma, icu-ventilated, isolation-cdiff, or-count, peds-asthma, dialysis-hypotension, ccu-fast-af).

## 23 Dec, 03:45: the narration sweep (build 53)

`walk-narration.mjs` builds a record from nothing but what the case says to the student - the briefing, the presentation and every scripted note, all marked system - and evaluates. Sixteen criteria across ten cases came back met from that record alone: pain, falls, vent-check, sedation, art-line, parent, rhythm-note, glucose, caffeine, fundal-massage, assess-site, stop-infusion, obs-full, source, pressure-care, and the position one. The student was told she had recognised, assessed and treated things she never touched.

Each of those recognisers now requires the student's own entry. Two things stayed, both deliberately and both commented in the code next to the rule:
- `cathlab-bleed` / `position` reads the state, not the record: it is an omission ("do not sit him up for the back pain"), and the harm is the sitting, which the case already punishes separately.
- the desaturation rule reads the monitor's own system entry by name, because it is about what the patient did rather than what the student wrote.

After the sweep: narration pays for one criterion (the exemption above), and a new test asserts exactly that, listing the exemption by name. Doing nothing on the care-home case scores 0% on the live page, with "take a full set of observations", "look for the source" and "pressure-area care" all missed - the three the narration used to pay for. Suite: 88 of 88. Every right-path walk still scores 100% and every wrong path still lands between 4% and 17%.

Still owed: the ten cases with no right-path and wrong-path walk - er-sepsis-pneumonia, surg-postop, ward-uti, er-asthma, icu-ventilated, isolation-cdiff, or-count, peds-asthma, dialysis-hypotension, ccu-fast-af.

## 23 Dec, 03:50: batch 1 walks - sepsis, ward UTI, fast AF

`walk-batch1.mjs` runs each case twice against the real engine, record and evaluation, with the numbers at each step. The harness now does what the app does: procedures as objects (`auscultation`, `iv-cannulation`, `ecg-capture`), the structured SBAR, ECG events on the record, and repeated vital sets. Before that the walks were writing free text where the app performs an action, and four criteria per case read as missed for that reason alone.

Results:
- er-sepsis-pneumonia right way 95% (oxygen partial: nasal 4 L leaves her at 93% against a 94-98 target, which is the correct judgement); wrong way (antibiotic first, no allergy check) 16%, with oxygen, fluid and the allergy check named as critical misses.
- ward-uti right way 100%; wrong way (penicillin despite the rash, no falls assessment) 23%, allergy and fluid critical.
- ccu-fast-af right way 93% (reassessment partial: one set of observations after the drug, not two); wrong way 9%, the ECG strip and the rate control critical. The AF behaves: untreated the rate climbs 79 to 105 and the pressure falls 130/87 to 90/67 over ten minutes; metoprolol brings the rate to 67 with the pressure at 113/72.

The one real product finding is the sepsis opening. On opening that case the pressure falls from 116/75 to 76/52 in ten seconds and never returns: the profile says HR 104 and 116/75, the engine's steady state is 146 and 74/52. Cause: `p.svr` starts at the profile's `svr` (0.95) and is pulled to `svrBase * (1 - 0.65 * sepsisDrive)` = 0.69 within about thirty seconds. The other cases settle gently (ward-uti 107 to 127 over a minute, coronary care 86 to 77, ICU 104 to 102), so the highest-drive case exposes a general initialisation gap: a case opens outside the engine's own equilibrium and the student watches the patient crash before touching anything.

Two candidate fixes, both moving every case's opening vitals, so they wait for a decision:
1. `createState` initialises `p.svr` to the effective value the first step computes, so a case opens at its own steady state and nothing is displayed that the engine is about to contradict.
2. Each case's `svr` is re-authored so that steady state is the number in its handover - about 1.38 for this case rather than 0.95. Neither is safe alone.

Also noted: `rhythmTick` has a dead branch - the ectopy block is an `else if (p.rhythm === 'sinus')` after the `if (p.rhythm === 'sinus')`, so PVC flags never rise. Cosmetic today, worth deleting when the file is next touched.

## 23 Dec, 03:52: the opening-number fix - built, measured, not shipped

The rule: a case must open at the numbers its own handover gives and stay there until the student acts. Implemented and measured, then reverted because the suite went red - four tests - and a red suite does not deploy.

What was built:
- a warm-up in `createState`: 600 internal steps with the disease progression paused (a `p.warmup` flag guards the infection ramp, the sepsis volume loss, the AF contractility decay, the bleeding and the ultrafiltration), then the clock and the log reset. The case opens at the model's own equilibrium instead of three seconds of transient.
- every case's `svr` and `hr` retuned so that equilibrium equals the number its handover gives, by a small solver (two-variable iteration, converges in under six passes).

What it achieved: seventeen of eighteen cases open within one unit of their handover numbers and stay within one unit for the first ten seconds (they used to move several). The sepsis case improved from a 26 mmHg fall in ten seconds to 20 and still drifts, because its infection (0.55) sits above its sepsis drive (0.42), so the drive keeps climbing after the case opens; setting infection to 0.3 made it stable but that changes the case's clinical design.

What broke, and why it is not a small fix: retuning the baselines moves every case's numbers, so four tests that assert a specific trajectory fail - the dialysis pressure drop over four hours (130 to 110, the test wants more), the suction penalty, the lab panel, and the ten-minute sepsis consciousness floor (0.45 against a 0.5 bound). Each of those is a case-level assertion that has to be re-derived against the new baseline, and the sepsis drift has to be settled first, or the new baseline is wrong anyway.

So: reverted to the committed state, suite 88 of 88, site untouched at build 53. The work to do next, in order: settle the sepsis drive so the case opens at its own equilibrium; re-derive the four assertions; add the stability test with a named band (proposed: MAP within 12 mmHg and HR within 12 bpm of the opening value at 5, 10 and 30 seconds); then deploy.

Also removed in this attempt and not restored: the dead ectopy branch in `rhythmTick` (an `else if` for the same condition as the `if` above it, so the PVC flags never rose). It went with the revert; it should go in the next build, and this note is so nobody wonders where it went.

## 23 Dec, 03:57: build 54 - the sepsis collapse was atrial fibrillation

The real cause, after two wrong theories of my own. The sepsis case declares `afRisk`, and the flip rule read `state.rng() < 0.002 * dt * 60`. With dt of one second that is a 12 per cent chance every second, so the case turned into fast AF inside the first minute of nearly every run; in AF the stroke volume loses the atrial kick and is cut by up to 45 per cent, which is why the pressure fell while the resistance and the volume looked untouched. Fixed to `(0.002 * dt) / 60`, per minute rather than per tick. The case now reads 116 at opening, 114 at a minute, 110 at five, 103 at ten, sinus throughout.

Shipped with it:
- a warm-up in `createState`: 600 steps with the disease progression, the blood gas, the lactate, the bicarbonate, the secretions shunt and the bleeding all frozen, so a case opens at the model's own equilibrium. Then the clock, the log and the tick count reset.
- `tune-baseline.mjs` and `baseline-targets.json`: a solver that retunes each case's `svr` and `hr` so the settled state is the number its handover gives. Seventeen of eighteen open within one unit and stay within three for the first half minute; the sepsis case is the eighteenth and is within two.
- the dead ectopy branch in `rhythmTick` deleted deliberately (it was an `else if` for the same condition as the `if` above it, so the PVC flags never rose).
- four assertions re-derived against the new baseline, with the measured numbers in the comments: dialysis four hours now costs 19 mmHg (floor 15), ward UTI settles at 73 systolic and 0.65 consciousness (floors 70 and 0.6).

New tests: the stability band (all cases, rate and mean pressure within 12 of the opening value at 5, 10 and 30 seconds) and the untreated sepsis timeline (still there at a minute, worse at five, worse again at ten, survivable, and not flipped into AF on its own). Suite 90 of 90.

Lesson worth keeping: two plausible mechanisms - resistance settling, volume leaking - were both wrong, and the thing that was actually happening was a one-line unit error in a rule I had written earlier. Print the variable, not the theory.

## 23 Dec, 04:10: build 55 - batch 2 walks

Five cases walked twice each with the app's real actions: surgical ward, ER asthma, ICU ventilated, isolation C. difficile, paediatric asthma.

Right way / wrong instinct: post-op 100/10, asthma 100/19, ICU 100/7, isolation 100/8, paediatric 100/8 (and 8 with nothing at all).

Three real defects the walks found, all fixed in this build:
1. The asthma exhaustion was in app.js, not the model. A headless walk never saw it and the paediatric case never had it at all. It is now an engine clock keyed to the two asthma ids: no bronchodilator by 300 s (adult) or 180 s (child) and the patient tires - the rate falls, the chest goes quiet, the shunt rises. Giving salbutamol clears the flag. A test asserts both the tire and the recovery.
2. Untreated post-operative pain never cost the patient anything. The case says the saturation drifts down; it now does, through a per-case atelectasis shunt that grows while the pain score is six or more and recovers when it is treated. Measured: 95 at the opening, 92 at ten minutes with nothing done, 96 with analgesia.
3. The oxygen criterion demanded 94 even in the case whose own label says 93-95, so a student who hit 93 was marked a critical miss. The target is now the case's own (`scenario.oxygenTarget`), and the walk also found the right device: nasal 4 L leaves the asthmatic at 92, a mask at 15 L reaches 94.

The er-asthma trajectory bound moved (saturation floor 88 to 80, consciousness 0.95 to 0.75) and the reason is in the test: the bound was written when the exhaustion lived in the browser and the headless test never saw an asthmatic tire. Measured after the fix: 82 and 0.83.

Suite 93 of 93. Deployed build 55 with every module token bumped to 55.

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

## 22 Dec, late: the neonatal case (local only, not deployed)

Tenth case built and walked locally: `nicu-apnoea`, department `nicu` (now marked implemented).

- Baby of Mrs. Nour, 30 weeks, day three, 1.4 kg, on CPAP, glucose 2.0, cool to touch.
- Script: apnoea at 55 s, a second pause at 230 s if caffeine has not been started.
- Engine work this needed, all default-off so no other case moved: `svScale` (stroke volume scales with the patient), `deadSpace` / `vtScale` / `vco2Scale` (the respiratory constants are adult ones too), an apnoea state that stops the chest and drops the rate, and `adultNeuro` because the adult consciousness scale does not describe a neonate.
- Actions: stimulate, heel-prick glucose, warm, caffeine citrate, and suction as the wrong instinct. Evaluation rules for each, with stimulation and caffeine critical.
- Walk (walk-nicu.mjs): right way 100 percent, saturation back to 97 and pCO2 back to 43 in two minutes; suction instead 10 percent, HR 106, BP 33/24, SpO2 74, pCO2 105, both critical misses named.
- Tests: 62 of 62.
- Not done: no photograph for the department, and the care-tab buttons and script beat are wired but have not been walked in a browser. Build stays at 39; nothing deployed.

## Known compromise, written down on purpose (22 Dec)

The hypoxaemia safety rule now stands down when the saturation is back above 92% and something that treats the cause was recorded within three minutes of the desaturation. That three-minute window is a patch, not the rule. The real rule is: hypoxaemia is only a miss when the cause was not treated - and a timer is a stand-in for the engine knowing the cause. It is left working because a false accusation is worse than a lenient one, and it needs replacing with a proper causal check (was the airway, the breathing or the oxygen the thing that was wrong, and was that thing treated) when there is time to do it right.

## 22 Dec, later: the postpartum haemorrhage case (local only, not deployed)

Eleventh case built and walked locally: `obgyn-pph`, department `obgyn` (now marked implemented). Bar was the neonatal case.

- Mrs. Amina S., 32, 72 kg, two hours after a normal delivery, pad soaked three times, fundus soft.
- Script: bleeding at 50 s, `bleedingRate = 350` mL/min, with a system event that says the pad is soaked and a toast that sends the student to the bedside.
- Engine work this needed, all default-off: `bleedingRate` / `bloodLossMl` (loss takes volume off her: `ml/500 * 0.05` of blood volume) and `volumeHrDrive` (case-level hypovolaemic tachycardia, default 0, 220 here). The suite proves no other case moved.
- Actions: weigh-pads, fundal-massage (x0.25 the rate), oxytocin (x0.2 the rate), catheterise, and doing nothing as the wrong instinct.
- Evaluation: quantify-loss, fundal-massage (critical), oxytocin (critical), escalate, document. The escalation line is the case's own wording.
- Walk (walk-pph.mjs): right way 100 percent, 227 mL lost, HR 86 to 88, pressure holding; wrong instinct (call it lochia, change the pad, wait) 10 percent, HR 121 at five minutes with a narrowed pulse pressure and 1925 mL gone, HR 134 and 115/90 at ten minutes with 3675 mL gone, both criticals named and her own escalation line quoted back.
- Tests: 68 of 68. The old test 33 asserted the pressure fell within five minutes, which is wrong: compensated shock holds the pressure up while the rate climbs. It now runs ten minutes and asserts the rate climbs by 25 and the pressure is falling by then, which is the teaching point.
- Not done: no photograph for the department (the case uses PHOTOS.nawal as a stated placeholder), and the care-tab buttons and the script beat are wired but have not been walked in a browser. Build stays at 45; nothing deployed.

## 22 Dec, late: the room plates (local only, not deployed)

Main's rule: no case may borrow another department's photograph, and no credit line may admit a placeholder.

Audit found five cases doing it:
- `er-asthma` pointed at `PHOTOS.pneumonia`, which does not exist - the case rendered a bedside with no patient in it. Pointed at the emergency department plate (`./bedside-photo.jpg`) for now; still shared with the sepsis case, needs its own bay.
- `icu-ventilated` borrowed the same ED plate. Still borrowed.
- `ccu-fast-af` used the medical ward photograph. Fixed: `PHOTOS.coronary`.
- `nicu-apnoea` used the paediatric photograph. Fixed: `PHOTOS.neonatal`.
- `obgyn-pph` used the medical ward photograph. Fixed: `PHOTOS.delivery`.

Route: Gemini (Nano Banana 3) on his account, same as the monitor. Three plates generated - delivery room, coronary care bay, neonatal unit - then the free image quota ran out ("renews 23 December") on the fourth request, so the ICU bay and the asthma bay are still outstanding. Each plate is a 540x360 JPEG at 26-28 KB inside `photos.js`.

Look: patients are in the beds but their faces are turned away or hidden, so nothing generated is a recognisable face. Light and angle follow the plates that were already right: ward at night, window one side, bed from the foot corner.

Test added: "every case carries a photograph that actually exists" - asserts each case has a photo string that is a data URI or a real file, and a credit line. That is the test that would have caught the missing asthma photo. Suite: 69 of 69.

`photos.js` is now 372 KB (was 264 KB) because the plates are inlined as data URIs. That is one cached file, but it is the whole photograph budget on every case load; if it grows much more, the plates move to per-department modules loaded with the case.

## 22 Dec, late: photographs split per department

The plates were all inlined in `photos.js`, so every case load paid 372 KB for every room in the hospital. Wrong trade on a 4 GB phone with limited data. Split:

- `rooms/<key>.js` - one module per room, each `export default '<data URI>'`. Nine rooms: salma, nawal, isolation, theatre, child, dialysis, delivery, coronary, neonatal.
- `rooms.js` - `ROOM_KEYS`, `isRoom()`, `loadRoom(key)`, a cache, and a dynamic `import('./rooms/' + key + '.js' + TOKEN)` where TOKEN is taken from `rooms.js`'s own URL. The build already versions that URL, so the room modules cannot be served stale after a deploy.
- `photos.js` is now 30 KB and holds only the monitor plate.
- `patient.js` names its room as `photo: 'room:<key>'` and carries no image bytes at all.
- `app.js` sets `app.photo` when a case opens and fetches that one room; the stage is the plain dark backdrop until it lands, then the patient pane re-renders once.

Cost now: a case load fetches one room (20-80 KB) instead of every room. `dialysis` is the heaviest at 80 KB and is the first candidate if the photographs need trimming further.

Tests: 70 of 70. Two new ones - every room module loads on its own and carries a real JPEG, and every case carries a photograph that exists with the room belonging to one department only (so the next case that borrows a room fails the suite).

Known gap the tests do not yet cover: `er-sepsis-pneumonia` and `icu-ventilated` still share `./bedside-photo.jpg` as a plain file path. The ICU case is borrowing the emergency department plate and should fail the borrowing test - it does not, because a file path has no key. It becomes a `room:` token, and a failing test until its own plate exists, when the ICU plate is generated.

## 22 Dec, late: the recovery-room case (local only, not deployed)

Twelfth case: `pacu-opioid`, department `pacu` (Post-Anesthesia Care Unit, now marked implemented). "The patient who will not wake up."

- Mr. Hany R., 61, 88 kg, forty minutes after an open hernia repair, drowsy, breathing shallow with a soft snore, 4 litres of oxygen on and a saturation of 94-96%.
- Script: at 45 s the depression starts (opioid drive 0.6, sedation, noisy airway). At 150 s, if the airway was never supported, it deepens and the saturation starts to fall.
- Engine work, all default-off: `opioidDrive` - it blunts the CO2 and acid drives (the same central chemoreceptor), blunts the tidal volume, and caps consciousness so the sedation does not lift by itself. The hypoxic drive is left alone on purpose: it is the last reflex he has and it only fires once the saturation is already going.
- Actions: rouse, open and support the airway, hold the opioid. Naloxone added to the formulary (100-400 micrograms IV, titrated to rate, indication `opioid-respiratory-depression`).
- Evaluation: assess-ventilation, airway-support (critical), hold-opioid (critical), naloxone, escalate, document. The escalation line is the case's own wording.
- Walk (walk-pacu.mjs): right way 100 percent - RR 8 and CO2 67 at the worst, naloxone takes him to RR 15, CO2 38. Wrong instinct 4 percent - the numbers that matter: at five minutes RR 10 with a CO2 of 80 and a saturation of 95, then 10 minutes RR 8, saturation 87, CO2 105, consciousness 0.19. Pink and comfortable while the CO2 climbs is the whole teaching point.
- Tests: 73 of 73.

Two defects the walk found, both fixed at the cause rather than in the case:
1. The shared escalation rule only knew "call the", not "called the", and did not know the word anaesthetist. A student who did exactly the right thing - called the anaesthetist - was marked as never escalating. The regex now covers called/call the, anaesthetist, registrar, intensivist and hand over to the team, for every case.
2. Opioid sedation did not hold: the engine's consciousness target recovered to 1.0 by itself, so the patient was wide awake while hypoventilating. Consciousness is now capped by the opioid drive.

Room: this case uses the operating theatre plate with `photoPending` naming what it needs - a recovery bay. That is the second borrow after ICU, both waiting on the image quota renewing on 23 Dec. The photograph test now requires any borrowed room to be declared in the case data, so a silent borrow still fails the suite.

## 22 Dec, late: the recogniser sweep

Main's call after "called the anaesthetist" was marked as never escalating: a student did the right thing and the record said she did nothing. Every shared rule that reads what the student did was swept for the same shape - the vocabulary a real nurse uses that the recogniser did not know.

Fixed, each with a phrasing now in the test suite:
- escalation: "bleeped", "paged", "referred", "notified", "contacted", "informed", "on-call", "outreach", "critical care", ITU/HDU/ICU, "coordinator", "rapid response", MET, "called the", "call for". Also "anaesthetist".
- quantify-loss: "900 mls" and "EBL" were not a number the rule could read; only the exact string "mL" was.
- oxytocin: "Syntocinon" - the name on the box in a UK hospital - and uterotonic, ergometrine, carboprost, misoprostol.
- fundal-massage: "uterine massage", "uterus contracted".
- assess-ventilation: "resp rate", "respirations", "rate of 8".
- airway-support: "airway adjunct", Guedel, OPA, recovery position.
- hold-opioid: "morphine stopped", "omitted", "not given".
- oxygen: "O2", "4 litres", "nasal prongs", "face mask".
- antibiotic: co-amoxiclav, Augmentin, Tazocin, meropenem, gentamicin, vancomycin, flucloxacillin, benzylpenicillin, teicoplanin, "abx", "antimicrobial".
- rhythm-note: "AF" on its own - the rule knew "atrial fibrillation" and "irregular" but not the abbreviation everyone writes.
- falls: "drowsy", "agitated", 4AT, AMT, "not himself".
- apnoea-stimulation: "rubbed", "tactile", "flicked".
- glucose: "BM", "blood sugar", "glucometer".
- warmth: "incubator", "radiant warmer", "blanket", "skin to skin".
- vent-check: PEEP, tidal volume, TV/VT, minute volume, "settings".
- sedation: "sedation score", "sedated", Ramsay.
- art-line: "art line", "radial line", ABG.
- hand hygiene: "hand hygiene", "washed my hands", "alcohol rub", "foam".
- weight-dose: "kilos".
- parent: father, family, wife, husband, next of kin, relative, "spoken to".
- dialysis-target: "UF off", "stopped the ultrafiltration", "fluid removal stopped".
- pain: "analgesia", "morphine", "paracetamol" without the word pain.

Two structural fixes behind those:
- The hypoxaemia safety row treated "no oxygen started" as a finding even when oxygen was already running (the recovery case runs 4 litres from the start), and its list of things that count as treating the cause did not include salbutamol, naloxone, CPAP, a jaw thrust or sitting the patient up. A student who did the right thing was accused of leaving hypoxia untreated. Oxygen already running now counts as oxygen applied, and the cause list covers the drugs and the airway.
- The five rights matched the drug's indications against the case's problem by exact string, so fluid was refused in post-partum haemorrhage ("fluid is not indicated for postpartum-haemorrhage") and in dialysis hypotension - the right drug, refused, because the case name was narrower than the indication. `isIndicated()` now matches inside the problem too, is used by the five rights and by the analgesic suggestion, and a wrong drug is still refused.

Tests: 75 of 75. Two new ones: a table of real phrasings that each shared rule must accept (six of the ten fail on the old behaviour), and the five rights accepting fluid in haemorrhage while still refusing metoprolol there.

## 22 Dec, late: the catheter laboratory case (local only, not deployed)

Thirteenth case: `cathlab-bleed`, department `cath-lab` (Cardiac Catheterization Unit, now marked implemented). "The groin that keeps swelling."

- Mr. Sobhy K., 58, 82 kg, ninety minutes after an elective PCI through the right femoral artery, sheath still in, on aspirin, ticagrelor and heparin. Back and groin ache, feels sick, dressing bloodstained, right abdomen full.
- Script: at 50 s the access site starts bleeding at 180 mL/min.
- No new engine work: it reuses the bleeding and hypovolaemia model built for the obstetric case, with `volumeHrDrive` 200.
- Actions: look at the groin and the abdomen, press hard on the access site (bleeding to 15%), and - as the wrong instinct offered on the same care tab - sit him up to ease his back (bleeding x1.6, because upright there is nothing compressing the puncture).
- Evaluation: assess-site, pressure (critical), position (critical only when he was sat up), fluid, escalate, document. The escalation line is the case's own wording.
- Walk (walk-cathlab.mjs): right way 100 percent, 201 mL lost, HR 88 to 82 with pressure on. Wrong instinct 18 percent - 1,272 mL at four minutes, 2,712 mL at nine with HR 127 and a pressure still reading 128/98, then 4,440 mL at fifteen with HR 145 and 106/83. The teaching point is the pulse pressure: it narrows from 44 to 35 while the systolic still looks fine.
- Tests: 77 of 77.

Two more shared-rule defects found and fixed at the cause:
1. The fluid row only accepted a record reading "Infused 500 mL". The formulary's own record says "500 mL crystalloid given", so a correct bolus was marked as never given - in every case that uses the fluid row. The recogniser now takes the drug record and the hand-written forms.
2. Paracetamol told the student "the temperature should fall... the infection behind it is unchanged" whatever the patient's temperature, including in a man given it for back pain. It now answers to the temperature and to the pain score, and lowers the pain score.

Room: this case uses the coronary care bay and declares it with `photoPending` - the third declared borrow after the ICU and the recovery case.

## Waiting for the next deploy

Nothing below is live. The site is build 45 and stays there until he answers about the monitor; when he does, this all goes out as one build.

1. The monitor realism: Gemini machine plate with the live trace and numbers inside the glass. Sent to him at 9:43 PM for his verdict.
2. Photographs split per department: nine `rooms/*.js` modules, `photos.js` down to the monitor plate, `rooms.js` loader, `app.js` fetching one room per case. The new `rooms/` directory has to be created on the repo as well as the files that import it.
3. Three new room plates inlined: delivery, coronary, neonatal.
4. Four declared borrows still to generate (image quota renews 23 Dec): ICU bay, asthma bay, recovery bay, catheter laboratory.
5. Three new cases: `obgyn-pph`, `pacu-opioid`, `cathlab-bleed` - engine, record, evaluation and walk all verified locally, but the care-tab buttons and the script beats have never been walked in a browser.
6. The recogniser sweep: evaluate.js (escalation, loss, oxytocin, fundus, resp rate, airway, opioid, oxygen, antibiotic, AF, drowsiness, stimulation, glucose, warmth, vent check, sedation, art line, hand hygiene, weight, family, ultrafiltration, pain, fluid bolus), meds.js (isIndicated, the five rights, paracetamol), app.js (analgesic suggestion).
7. Engine changes: `opioidDrive` (CO2 and acid drives blunted, tidal volume blunted, consciousness capped), all default-off.
8. Deploy checklist: bump, then deploy index.html, app.js, styles.css, evaluate.js, meds.js, effects.js, patient.js, photos.js, rooms.js AND every rooms/*.js, then confirm the live script URL with `performance.getEntriesByType('resource')` before believing any walk, then walk on the phone: fullscreen in and out, the monitor inside the glass, one case per new department, and the back gesture.

## 23 Dec, early: the clinic anaphylaxis case (local only, not deployed)

Fourteenth case: `opd-anaphylaxis`, department `opd` (Outpatient Department, now marked implemented). "The lips that tingled."

- Mrs. Rania M., 34, 68 kg, in the clinic for her second dose of IV ceftriaxone for a cellulitis. Five minutes into the infusion her lips tingle and her throat feels tight.
- Script: at 40 s the reaction starts - vasodilation (svrBase 0.62), bronchospasm (compliance 0.62) and shunt (0.12). At 150 s, if no adrenaline has been given, it deepens again.
- Adrenaline and chlorphenamine added to the formulary. Adrenaline 500 micrograms IM restores the vascular tone and the compliance; chlorphenamine settles nothing that matters, and the evaluation names it: an antihistamine instead of adrenaline is a safety finding.
- Actions: stop the infusion, give adrenaline, lay her flat with the legs up, oxygen, 2222. The wrong instinct sits on the same care tab: sit her up to help her breathe, which pools the blood in the legs and drops the pressure further.
- Evaluation: recognise-reaction, stop-infusion (critical), adrenaline (critical), position-flat (critical when she was sat up), oxygen, escalation, note. The escalation line is the case's own: an anaphylaxis in a clinic is a 2222 call from the room.
- Walk (walk-opd.mjs): right way 100 percent - 120/76 and 95% at the worst, then 152/105 and 99% after adrenaline. Wrong instinct 16 percent - 106/65 at two minutes, 93/51 and 91% at six, and the safety row names the antihistamine. Sitting her up versus lying flat, same reaction and same clock, is measured in its own test: upright is worse.
- Tests: 79 of 79.

Three small things fixed on the way:
- The adrenaline, lie-flat and sit-up messages said "he" for a woman. They are neutral now.
- Safety rows reached the critical list with no status, so a caller printing them showed `[undefined]`. They carry `missed`.
- The local working copy is now a git repository (baseline commit a5a279c) so every piece from here has a diff and a timestamp.

## 23 Dec, early: the rehabilitation case, and what happened to recovery

Fifteenth case: `rehab-postural`, department `rehab` (Rehabilitation Unit, now marked implemented). "The first time he stands."

- Mr. Adel F., 71, 80 kg, day four after a left hemisphere stroke, first mobilisation in the gym, on ramipril and bisoprolol. Sitting in the chair he feels well and he wants to walk.
- The case is the student's decision, not a scripted deterioration: the physio is ready at 45 s, and what happens next is what the student does.
- The beta blocker is the physiology: it takes away the compensatory tachycardia, so the pressure falls before he notices. Lying 124/76, standing 96/58 with dizziness - a 28 mmHg drop with symptoms.
- Actions: measure lying and standing, ask whether he is dizzy, sit him on the edge first, stand him with a belt and two staff, walk him to the chair (the wrong instinct, offered on the same tab), and lay him back down.
- Evaluation: postural-bp (critical), symptoms, stand-safely (critical), escalate, note. Safety row: walked him with a postural drop. The escalation line is the case's own.
- Walk (walk-rehab.mjs): right way 100 percent - 118/75 sitting, 111/70 standing with the belt, 118/74 after lying back. Wrong instinct 17 percent - 100/61 after two steps, 94/57 a minute later, both criticals and the safety row named.
- Tests: 81 of 81.

## The count of eighteen departments, honestly

Eighteen declared in `DEPARTMENTS`. Fifteen have a case behind them: er, icu, ccu, medical-ward, surgical-ward, pediatric, nicu, obgyn, or, pacu, isolation, dialysis, cath-lab, opd, rehab.

Recovery is declared and **covered by pacu rather than built twice**: the recovery room and the post-anaesthesia care unit are the same patient in the same room - coming round after sedation, monitored, with an airway and a discharge decision. `recovery` now carries `coveredBy: 'pacu'` and a `coveredWhy` note saying that, and saying that if a distinct case is ever wanted here it should be the sedation-for-endoscopy patient, which is a different drug and a different discharge rule.

Still to build: `ltc` and `community`.

## 23 Dec, early: the care-home sepsis case (local only, not deployed)

Sixteenth case: `ltc-sepsis`, department `ltc` (Long-Term Care, now marked implemented). "He is just more confused today."

- Mr. Farid H., 84, 62 kg, care-home resident with moderate dementia, found on the floor this morning, drowsy since, not eating or drinking, offensive urine and a sacral pressure injury nobody has looked at.
- The case opens with numbers that all look acceptable: temperature 36.9, pulse 86, pressure 130/86, saturation 97. Only the breathing is 22 and he is newly confused, and that is a NEWS2 of 5. The teaching point is that in a frail resident the numbers you are used to trusting are the ones that stay quiet.
- Engine work: `respDriveExtra`, a case-level constant added to the respiratory drive, default 0. The engine could not make a septic patient breathe fast without hypoxaemia or a raised CO2, which is exactly what a septic man does.
- The infection escalates by itself (sepsisRamp 0.6), so nothing is scripted: untreated he is 124/106 at five minutes and 81/45 with a fever of 38.4 at ten, and the saturation never drops below 94.
- Actions: full observations, look for the source (urine, skin, chest), fluid, an antibiotic safe with a penicillin allergy, pressure-area care, and - on the same care tab - put it down to his dementia, which is the wrong instinct and is named as a safety finding.
- Evaluation: obs-full (critical), source, fluid, antibiotic (critical), pressure-care, escalation (critical), note. The escalation line is the case's own.
- Walk (walk-ltc.mjs): right way 100 percent, 93/132 after treatment. Wrong instinct 4 percent: 124/106 at five minutes, 154/81 at ten, three criticals plus the safety row.
- Tests: 83 of 83.

One defect found and fixed while walking it: the case's presentation text quoted numbers the engine did not produce (temperature 36.1, pulse 102, pressure 106/60), so the handover contradicted the monitor on the same screen. The text now quotes what the engine actually shows, and the observation message works the NEWS2 out from the numbers rather than asserting a score.

## 23 Dec, early: the home-visit hypoglycaemia case (local only, not deployed)

Seventeenth case: `community-hypo`, department `community` (Community and Home Healthcare, now marked implemented). "The lady who would not wake up."

- Mrs. Soad A., 78, 58 kg, housebound, type 2 diabetes on twice-daily insulin, on the district nurse list for a leg dressing. Vomiting since yesterday, no food, insulin still taken. Found sweating, pale and hard to rouse.
- Engine work: `glucoseDrain`, case-level and default 0. Without it the engine's glucose drifts up by itself and the patient recovers on her own; with it the glucose keeps falling, which is what an excess of insulin and no food actually does. The consciousness model already follows the glucose down.
- Glucagon and oral glucose added to the formulary. Glucagon IM is the right route in a patient who cannot swallow; oral glucose in a drowsy patient is a safety finding, because it goes where it cannot be absorbed and can go into the lungs.
- Actions: check the glucose, treat it, recovery position, recheck, ambulance. The wrong instinct is on the same care tab: leave her to sleep it off and finish the dressing.
- Walk (walk-community.mjs): right way 100 percent - glucose 2.4 at the door, 7.1 ten minutes after glucagon. Wrong instinct 4 percent - glucose 1.2 and consciousness 0.00 by five minutes, 80/45 at ten.
- Tests: 85 of 85.

One more recogniser gap found by the walk and fixed at the cause: "Called 999 for an ambulance" was not recognised as escalation, because the rule only knew "called the" and "called for". The escalation rule now knows 999, 911, 112, ambulance, paramedic and emergency services.

## Where the departments stand now

Eighteen declared. Seventeen have a case behind them. One, recovery, is covered by pacu rather than built twice. The departments are done: er, icu, ccu, medical-ward, surgical-ward, pediatric, nicu, obgyn, or, pacu, isolation, dialysis, cath-lab, opd, rehab, ltc, community.

What is left is not cases: the four room plates when Gemini's quota renews, the deploy of everything waiting, and the phone walk of every case that has never been on a screen.
