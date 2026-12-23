# NurseVerse Complete Clinical Simulation

An independent, patient-centred hospital simulation for nursing education. A separate project
from NurseVerse V3; nothing here touches the existing platform.

**Live preview:** https://ahmedelhadad5699-eg.github.io/NurseVerse-Complete-Clinical-Simulation/

> Educational simulation. Not a medical device, not clinical advice, and not a validated
> assessment. **No clinician has reviewed the clinical content.** Every number is a teaching
> approximation; each case says so in its own references.

## What this is

One shared clinical foundation - a physiology engine, physical examination, interactive
procedures, a live monitor with ECG capture, documentation and an evaluation engine - with
eighteen departments plugged into it, one case each.

Build 56. Eighteen playable cases:

| Department | Case |
| --- | --- |
| Emergency | Pneumonia with sepsis; acute severe asthma |
| Medical ward | Urinary infection in an older woman |
| Surgical ward | Day one after surgery: pain and a chest that will not clear |
| Intensive care | Ventilated with retained secretions |
| Coronary care | New fast atrial fibrillation |
| Operating room | One swab short: the count before the close |
| Recovery | Opioid depression after surgery |
| Cath lab | Bleeding access site |
| Isolation | C. difficile and contact precautions |
| Dialysis | Two litres to lose: the pressure that falls before the machine notices |
| Paediatric | A four-year-old who cannot finish a sentence |
| Neonatal | Apnoea of prematurity |
| Obstetrics | Postpartum haemorrhage |
| Outpatients | Anaphylaxis during an infusion |
| Rehabilitation | Postural hypotension on the first stand |
| Care home | Atypical sepsis in a resident |
| Community | Hypoglycaemia on a home visit |

## What works

- **Physiology**: cardiovascular, respiratory, gas exchange, acid-base, neuro, renal,
  metabolic, rhythm and ventilator mechanics in one deterministic engine. Every case opens at
  the numbers its own handover gives, because each case is warmed to equilibrium at creation.
- **Per-case deterioration clocks**: sepsis, fast AF, postpartum bleeding, opioid depression,
  apnoea, dialysis intolerance, post-operative atelectasis and asthma exhaustion. Keyed to
  their own case, so no case moves another.
- **Examination**: fifteen sites, four modalities, findings derived from the state, auscultation
  with a stethoscope and a placement step.
- **Ten procedures as real step machines**: auscultation, IV cannulation, suction,
  catheterisation, wound dressing, oxygen therapy, PPE doffing, WHO checklist, dialysis session,
  nebulised bronchodilator. No "complete" button anywhere.
- **Ten medicines** with the five rights; **one laboratory panel** computed from the engine.
- **Monitor**: live ECG, SpO2, NIBP, respiratory rate, temperature, alarms, freeze, calipers,
  capture and event record, plus a generated twelve-lead view.
- **Documentation**: timeline, vital sets, nursing notes, structured SBAR, ECG events.
- **Evaluation**: weighted criteria per case, critical flags, cross-cutting safety findings and
  plain-language explanations. The narration cannot pay for the student: a criterion needs the
  student's own entry.
- **Phone layout** verified at 390 by 844 across all eighteen cases by measurement.

## What does not exist yet

The visual 3D patient, twenty-five of the thirty-five procedures, twenty-four of the roughly
forty-two cases, most of the equipment (defibrillator, infusion pumps, imaging), fluid balance
charts and care plans, instructor and assessment modes, saving between sessions, and Arabic.
`LIMITATIONS.md` is the full list and it is short on comfort on purpose.

## Documentation

- `ARCHITECTURE.md` - modules, boundaries, data flow, why there is no framework.
- `CLINICAL-MODULES.md` - what each clinical module does, case by case.
- `INSTALL.md` - run it, test it, deploy it.
- `TEST-RESULTS.md` - 94 tests, what they cover and what they do not.
- `PERFORMANCE.md` - payload, page load at phone width, engine cost.
- `FEATURE-INVENTORY.md` - the directive section by section, honestly.
- `LIMITATIONS.md` - known limitations and unfinished features.
- `INTEGRATION.md` - the interface, and the NurseVerse V3 integration specification.
- `ROLLBACK.md` - safe integration and rollback plan.
- `CHANGELOG.md` - version history.
- `CLINICAL-REFERENCES.md` - the sources each case leans on.

## Run it

```bash
git clone https://github.com/ahmedelhadad5699-eg/NurseVerse-Complete-Clinical-Simulation.git
cd NurseVerse-Complete-Clinical-Simulation
python3 -m http.server 8080
```

Open `http://localhost:8080/`. No build step, no dependencies, no backend.

Tests: `node tests.mjs` - 94 tests, all passing.

## Credits

Room photographs are Pexels images used under the Pexels licence, or images generated for this
project; the credit for each case is in its case data. No third-party code is bundled: the
application has no dependencies.
