/**
 * How each procedure records itself.
 *
 * Every procedure has to leave a trace: an effect on the patient, a line in the
 * timeline, or a custom handler in the app. The bug this file prevents is a
 * procedure that completes silently - the evaluation says the student did it,
 * the record says nothing happened, and the whole record stops being
 * trustworthy. The suite asserts that every procedure in PROCEDURES has an
 * entry here, so a new procedure cannot be added without deciding how it
 * records itself.
 *
 * effect: the key in BEDSIDE_EFFECTS that changes the patient and writes the entry
 * record: the sentence written to the timeline when there is no physiological effect
 * custom: the app has its own handler (auscultation findings, medication, IV flashback)
 */
export const PROCEDURE_RECORDS = {
  auscultation: { custom: true },
  'iv-cannulation': { custom: true },
  nebuliser: { custom: true },
  oxygen: { effect: 'oxygen' },
  suction: { effect: 'suction' },
  catheterisation: { effect: 'catheter' },
  'wound-dressing': { effect: 'wound' },
  'dialysis-session': { effect: 'dialysis' },
  'ppe-doff': { record: 'Left the isolation room: protective equipment removed in order, hands washed with soap and water, waste left in the bin inside the room.' },
  'who-checklist': { record: 'WHO surgical safety checklist completed: time-out before the incision, prophylaxis timing, counts reconciled and sign-out given.' },
};
