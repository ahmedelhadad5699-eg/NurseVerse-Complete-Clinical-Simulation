# Known limitations and unfinished features

Build 56. This is the list a reader should see before they trust anything else in these
documents.

## The one that matters most

**No clinician has reviewed the clinical content.** Every number, dose, threshold and priority
in this simulation is a teaching approximation written by an engineer from published guidance.
`CLINICAL-REFERENCES.md` lists the sources each case leans on, and every case carries the line
that its content requires review by a qualified clinician. Until that review happens, this is
a demonstration of a mechanism, not a validated teaching tool.

## Not built

- **The visual patient.** No 3D body, no animation, no facial expression, no eye movement, no
  breathing animation on a human figure. The patient is a photographic room, a bedside view, a
  body map and a monitor.
- **Twenty-five of the thirty-five procedures** in the directive.
- **Twenty-four of the roughly forty-two cases** in the directive. See `FEATURE-INVENTORY.md`.
- **Equipment**: defibrillator, infusion and syringe pumps, a standalone ECG machine, emergency
  trolley, blood gas analyser, imaging of any kind.
- **Documentation**: fluid balance charts, care plans, wound charts, medication charts.
- **Modes**: instructor-controlled, learner-led and separate assessment modes. There is one
  mode: play the case and be scored.
- **Persistence**: nothing is saved between sessions. Close the tab and the case is gone.
- **Accounts, classes, reporting**: none. No backend of any kind.
- **Language**: English only. No Arabic interface or content.
- **Accessibility**: no screen-reader labels, no keyboard navigation, no contrast audit.

## Limited by design or by device

- **Single live ECG lead.** Twelve leads are generated, but the live trace is one lead, and
  lead-off and motion artifact are not simulated.
- **Simplified physiology.** Lumped-parameter, not compartmental. It produces the right
  direction and a defensible magnitude, not a research-grade waveform. Baroreflex, shunt and
  acid-base are deliberately simple.
- **Time is real time.** One simulated second per second, no fast-forward. A ninety-minute
  dialysis event therefore cannot be watched in a demonstration; it is verified in the engine
  walk and the tests instead.
- **Performance on the target phone is not measured.** Frame rate, memory, battery and thermal
  behaviour were not measured on a physical device. The phone-width pass checked layout by
  measurement, not speed on a phone.
- **No offline installation.** It runs from the network on first load; there is no service
  worker, so it needs a connection to open.

## Known rough edges

- The header at 390 shows the patient and the department; the case title lives on the list card
  and in the handover. Deliberate, and noted here so nobody reports it as a bug.
- The dialysis case's machine panel keeps reporting a good session while the patient becomes
  symptomatic, which is the lesson of the case and can look like a defect to a reader who does
  not know that.
- A few of the room photographs are generated images rather than photographs; the credit for
  each case says which.
- Module cache tokens must be bumped together on every deploy. A mixed-version page is the
  most likely way for this application to look clinically wrong when it is not.
