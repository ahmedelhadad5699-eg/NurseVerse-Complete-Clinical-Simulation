/**
 * What a bedside procedure does to the patient.
 *
 * Each function is pure with respect to the engine state: it changes the
 * physiology and returns what happened, so the same effect can be asserted in
 * the tests and rendered in the room.
 */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const BEDSIDE_EFFECTS = {
  'check-glucose': {
    label: 'Check the blood glucose',
    apply(state) {
      const p = state.p;
      p.flags.glucoseChecked = true;
      return {
        message: `Finger-prick glucose ${(p.glucose ?? 2.4).toFixed(1)} mmol/L. She is sweating and she cannot tell you her name.`,
        record: `Capillary blood glucose ${(p.glucose ?? 2.4).toFixed(1)} mmol/L.`,
      };
    },
  },
  'recovery-position': {
    label: 'Put her in the recovery position',
    apply(state) {
      state.p.flags.recoveryPosition = true;
      return {
        message: 'She is rolled onto her side with her face turned clear of the cushion. If she vomits, it goes on the floor and not into her lungs.',
        record: 'Placed in the recovery position; airway protected.',
      };
    },
  },
  'leave-her': {
    label: 'Leave her to sleep it off and finish the dressing',
    apply(state) {
      state.p.flags.leftAlone = true;
      return {
        message: 'You carry on with the leg dressing and let her sleep. Nothing has been measured and her glucose is still falling.',
        record: 'Drowsy but settled; leg dressing completed.',
      };
    },
  },
  'full-obs': {
    label: 'Take a full set of observations',
    apply(state) {
      const p = state.p;
      p.flags.fullObs = true;
      const v = state.v || {};
      return {
        message: `Temperature ${(p.temp ?? 36.7).toFixed(1)}, pulse ${Math.round(v.hr ?? 93)}, breathing ${Math.round(v.rr ?? 22)}, pressure ${Math.round(v.sbp ?? 134)}/${Math.round(v.dbp ?? 91)}, saturation ${Math.round(v.spo2 ?? 97)}. The temperature, the pulse, the pressure and the saturation all look acceptable. The breathing is 22 and he is newly confused, and that is a NEWS2 of 5.`,
        record: `Observations: temperature ${(p.temp ?? 36.7).toFixed(1)}, pulse ${Math.round(v.hr ?? 93)}, respiratory rate ${Math.round(v.rr ?? 22)}, blood pressure ${Math.round(v.sbp ?? 134)}/${Math.round(v.dbp ?? 91)}, SpO2 ${Math.round(v.spo2 ?? 97)}, new confusion. NEWS2 5.`,
      };
    },
  },
  'look-for-source': {
    label: 'Look for where the infection is coming from',
    apply(state) {
      state.p.flags.sourceLooked = true;
      return {
        message: 'His urine is dark and offensive, the sacral pressure sore is sloughy and smells, and his chest is clear. Two sources, and neither of them is new dementia.',
        record: 'Source check: urine dark and offensive, sacral pressure sore sloughy and malodorous, chest clear.',
      };
    },
  },
  'pressure-care': {
    label: 'Pressure-area care and turn him',
    apply(state) {
      state.p.flags.pressureCare = true;
      return {
        message: 'He is turned onto his side, the sacral sore is cleaned and dressed, and the pressure-relieving mattress is checked.',
        record: 'Turned and repositioned; sacral pressure injury cleaned and dressed; pressure-relieving mattress checked.',
      };
    },
  },
  'attribute-dementia': {
    label: 'Put it down to his dementia and let him settle',
    apply(state) {
      state.p.flags.blamedDementia = true;
      return {
        message: 'You write that he is more confused today and leave him to settle. Nothing has been measured and nothing has been treated.',
        record: 'More confused today; settled in bed, will review later.',
      };
    },
  },
  'check-postural-bp': {
    label: 'Measure the blood pressure lying and standing',
    apply(state) {
      const p = state.p;
      p.flags.posturalChecked = true;
      return {
        message: 'Lying 124/76. Standing after a minute 96/58, and he says the room is spinning. That is a 28 millimetre drop with symptoms.',
        record: 'Blood pressure lying 124/76, standing after one minute 96/58. He is dizzy on standing.',
      };
    },
  },
  'sit-edge': {
    label: 'Sit him on the edge of the bed first',
    apply(state) {
      const p = state.p;
      p.flags.satEdge = true;
      p.vol = Math.max(0.7, (p.vol ?? 1) - 0.02);
      return {
        message: 'He sits on the edge of the bed with his feet down for a minute. The colour stays in his face and he says he feels alright.',
        record: 'Sat on the edge of the bed with feet dependent for one minute before standing; no symptoms.',
      };
    },
  },
  'stand-with-belt': {
    label: 'Stand him with a transfer belt and two staff',
    apply(state) {
      const p = state.p;
      const checked = Boolean(p.flags.posturalChecked);
      p.flags.stoodUp = true;
      p.vol = Math.max(0.6, (p.vol ?? 1) - (checked ? 0.04 : 0.11));
      p.svrBase = Math.max(0.5, (p.svrBase ?? 1) - (checked ? 0.06 : 0.3));
      return {
        message: checked
          ? 'He stands with the belt held and a person either side. He is pale for a moment and then steady, and the pressure is rechecked standing.'
          : 'He stands with the belt, and immediately goes grey and sways. You have him, but the pressure has dropped through the floor and he cannot stand.',
        record: checked
          ? 'Stood with a transfer belt and two staff after a lying and standing blood pressure; stood steady, rechecked standing.'
          : 'Stood with a transfer belt without a lying and standing blood pressure; he became grey and swayed and had to be sat down.',
      };
    },
  },
  'walk-to-chair': {
    label: 'Walk him to the chair',
    apply(state) {
      const p = state.p;
      p.flags.walked = true;
      p.vol = Math.max(0.6, (p.vol ?? 1) - 0.12);
      p.svrBase = Math.max(0.5, (p.svrBase ?? 1) - 0.32);
      return {
        message: 'He takes two steps and his knees go. He is on the way down and there is nothing between him and the floor.',
        record: 'Walked to the chair; he buckled after two steps and was lowered to the floor.',
      };
    },
  },
  'lie-back': {
    label: 'Lay him back down',
    apply(state) {
      const p = state.p;
      p.vol = Math.min(1.02, (p.vol ?? 1) + 0.09);
      // Lying down restores venous return and the reflex that was lost on
      // standing, so the vascular tone comes back with it.
      p.svrBase = Math.min(1.05, (p.svrBase ?? 1) + 0.22);
      p.flags.laidBack = true;
      return {
        message: 'He goes back flat and the colour comes back into his face within a minute. Lying down is the treatment for this.',
        record: 'Laid flat after becoming symptomatic on standing; symptoms settled.',
      };
    },
  },
  'stop-infusion': {
    label: 'Stop the infusion',
    apply(state) {
      state.p.flags.infusionStopped = true;
      return {
        message: 'The infusion is stopped and the cannula is left in place. Nothing more of the drug that caused this is going in.',
        record: 'Infusion stopped and disconnected; the cannula kept for drugs and fluid.',
      };
    },
  },
  'lie-flat': {
    label: 'Lay him flat with the legs up',
    apply(state) {
      const p = state.p;
      p.flags.laidFlat = true;
      p.vol = Math.min(1.06, (p.vol ?? 1) + 0.05);
      return {
        message: 'Laid flat with the legs raised, the blood that was pooling in the legs comes back to the heart and the pressure improves a little.',
        record: 'Laid flat with the legs raised to support the circulation.',
      };
    },
  },
  'sit-upright': {
    label: 'Sit him up to help him breathe',
    apply(state) {
      const p = state.p;
      p.flags.satUp = true;
      p.vol = Math.max(0.6, (p.vol ?? 1) - 0.06);
      return {
        message: 'Sat upright because lying down is unbearable. In a patient this vasodilated it pools the blood in the legs and the pressure falls further.',
        record: 'Patient sat upright to help his breathing.',
      };
    },
  },
  'groin-check': {
    label: 'Look at the groin and the back',
    apply(state) {
      const p = state.p;
      p.flags.siteInspected = true;
      const bleeding = (p.bleedingRate ?? 0) > 0;
      return {
        message: bleeding
          ? 'The dressing is soaked and the right groin is swelling under your hand. The right side of his abdomen is full and firm.'
          : 'The dressing is dry and the groin is soft. No swelling.',
        record: bleeding
          ? 'Access site inspected: right femoral dressing soaked, groin swelling, right side of the abdomen full and firm.'
          : 'Access site inspected: dressing dry, groin soft, no swelling.',
      };
    },
  },
  'manual-pressure': {
    label: 'Press hard on the access site',
    apply(state) {
      const p = state.p;
      const wasBleeding = (p.bleedingRate ?? 0) > 0;
      p.bleedingRate = Math.max(0, (p.bleedingRate ?? 0) * 0.15);
      p.flags.pressureApplied = true;
      return {
        message: wasBleeding
          ? 'You press firmly above the puncture and the swelling stops growing. Someone else needs to take over while you keep the pressure on.'
          : 'You press on the site; there is nothing to stop.',
        record: 'Firm manual pressure applied above the right femoral puncture; the swelling stopped growing.',
      };
    },
  },
  'sit-up': {
    label: 'Sit him up to ease his back',
    apply(state) {
      const p = state.p;
      p.flags.satUp = true;
      if ((p.bleedingRate ?? 0) > 0) p.bleedingRate *= 1.6;
      return {
        message: (p.bleedingRate ?? 0) > 0
          ? 'Sat forward, relieved for a moment. Upright there is nothing compressing the puncture, and the swelling in the groin grows.'
          : 'You sit him up; his back is easier.',
        record: 'Patient sat upright to ease back pain.',
      };
    },
  },
  'jaw-thrust': {
    label: 'Open the airway and support it',
    apply(state) {
      const p = state.p;
      p.flags.airwaySupported = true;
      p.flags.airwayNoisy = false;
      p.consciousness = clamp(p.consciousness + 0.05, 0, 1);
      p.shunt = Math.max(0.02, p.shunt - 0.02);
      return {
        message: (p.opioidDrive ?? 0) > 0.3
          ? 'The snoring stops and the breathing is quieter, but he is still not waking and the rate is still low.'
          : 'The airway is open and quiet.',
        record: 'Airway opened with a jaw thrust and held open; the snoring stopped.',
      };
    },
  },
  rouse: {
    label: 'Call him and rouse him',
    apply(state) {
      const p = state.p;
      p.consciousness = clamp(p.consciousness + 0.12, 0, 1);
      return {
        message: 'You call his name and rub his sternum. He groans, takes a deeper breath, then settles back again.',
        record: 'Patient roused with voice and a sternal rub; responded briefly, then settled again.',
      };
    },
  },
  'hold-opioid': {
    label: 'Hold the opioid',
    apply(state) {
      state.p.flags.opioidHeld = true;
      return {
        message: 'The opioid is held and the anaesthetist is told it was the last thing he had.',
        record: 'Opioid withheld: no further morphine until the anaesthetist has reviewed him.',
      };
    },
  },
  'fundal-massage': {
    label: 'Rub up a contraction',
    apply(state) {
      const p = state.p;
      const wasBleeding = p.bleedingRate > 0;
      p.bleedingRate = Math.max(0, p.bleedingRate * 0.25);
      p.flags.fundusMassaged = true;
      return wasBleeding
        ? {
            message: 'The fundus firms under your hand and the bleeding slows to a trickle.',
            record: 'Fundus massaged: the uterus contracted and the bleeding slowed.',
          }
        : {
            message: 'The fundus is firm already; the massage did no harm.',
            record: 'Fundus checked and massaged; the uterus was contracted.',
          };
    },
  },
  'weigh-pads': {
    label: 'Weigh the pads and add it up',
    apply(state) {
      const p = state.p;
      const ml = Math.round(p.bloodLossMl || 0);
      p.flags.lossQuantified = true;
      return {
        message: `Three pads weighed: ${ml} mL lost since delivery.`,
        record: `Blood loss quantified by weighing the pads: ${ml} mL.`,
      };
    },
  },
  oxytocin: {
    label: 'Give oxytocin',
    apply(state) {
      const p = state.p;
      p.bleedingRate = Math.max(0, p.bleedingRate * 0.2);
      p.flags.oxytocinGiven = true;
      return {
        message: 'Oxytocin 5 units slow IV given. The uterus is contracting and the bleeding is easing.',
        record: 'Oxytocin 5 units slow IV given for postpartum haemorrhage.',
      };
    },
  },
  catheterise: {
    label: 'Empty the bladder',
    apply(state) {
      state.p.flags.bladderEmpty = true;
      return {
        message: 'Bladder emptied: a full bladder keeps the uterus from contracting.',
        record: 'Bladder emptied with a catheter to allow the uterus to contract.',
      };
    },
  },
  stimulate: {
    label: 'Stimulate the baby',
    apply(state) {
      const p = state.p;
      const wasApnoeic = !!p.apnoea;
      p.apnoea = false;
      p.hrSet = Math.max(p.hrSet ?? p.hr, 140);
      p.hr = Math.max(p.hr, 140);
      return wasApnoeic
        ? {
            message: 'Rubbing her back and the soles of her feet: she gasps, cries, and the chest starts moving again.',
            record: 'Apnoea: tactile stimulation given. She cried and breathing restarted.',
          }
        : {
            message: 'She was breathing already; the stimulation did her no harm.',
            record: 'Tactile stimulation given; she was breathing at the time.',
          };
    },
  },
  'glucose-check': {
    label: 'Check blood glucose',
    apply(state) {
      const p = state.p;
      p.flags.glucoseChecked = true;
      return {
        message: `Heel-prick glucose ${p.glucose.toFixed(1)} mmol/L.`,
        record: `Heel-prick blood glucose ${p.glucose.toFixed(1)} mmol/L.`,
      };
    },
  },
  warm: {
    label: 'Keep her warm',
    apply(state) {
      const p = state.p;
      p.temp = Math.min(37, p.temp + 0.4);
      p.flags.warmed = true;
      return {
        message: 'Hat on, wrapped, under the warmer. Her temperature is coming up.',
        record: 'Warmed: hat, wrap and overhead warmer. Temperature rising towards 36.8 C.',
      };
    },
  },
  caffeine: {
    label: 'Give caffeine citrate',
    apply(state) {
      const p = state.p;
      p.flags.caffeine = true;
      p.apnoea = false;
      p.hrSet = Math.max(p.hrSet ?? p.hr, 145);
      return {
        message: 'Caffeine citrate loading dose given. It works on the next pause, not this one.',
        record: 'Caffeine citrate loading dose given for apnoea of prematurity.',
      };
    },
  },
  'suction-neonate': {
    label: 'Suction the airway',
    apply(state) {
      const p = state.p;
      p.hr = Math.max(40, p.hr - 22);
      p.hrSet = Math.max(40, (p.hrSet ?? p.hr) - 22);
      return {
        message: 'Suctioning a baby who is not breathing does not start the breathing, and the vagal response drops the rate further.',
        record: 'Airway suctioned during the apnoea. The rate fell further and she is still not breathing.',
      };
    },
  },
  iv: {
    label: 'IV access',
    needs: ['cannula-20'],
    equipmentKey: 'iv',
    apply(state) {
      const p = state.p;
      p.flags.ivAccess = true;
      return {
        message: '20G cannula sited in the right forearm, flushed and dressed. IV access is now available for fluids and drugs.',
        equipment: 'iv',
        record: 'Peripheral IV cannula sited in the right forearm (20G) and secured.',
      };
    },
  },
  oxygen: {
    label: 'Oxygen therapy',
    needs: ['nasal', 'mask', 'rebreather', 'venturi'],
    equipmentKey: 'oxygen',
    apply(state, data = {}) {
      const p = state.p;
      const device = data.device || 'nasal';
      const flow = Number(data.flow) || 4;
      // Delivered oxygen fraction by device and flow, the same mapping the
      // engine uses when oxygen is started from the care tab.
      const fio2ByDevice = {
        nasal: clamp(0.21 + 0.04 * Math.max(0, flow - 1), 0.24, 0.44),
        mask: clamp(0.35 + 0.02 * Math.max(0, flow - 5), 0.35, 0.6),
        rebreather: clamp(0.6 + 0.04 * Math.max(0, flow - 10), 0.6, 0.95),
        venturi: 0.4,
      };
      p.fio2 = fio2ByDevice[device] ?? 0.28;
      p.oxygenDevice = device;
      return {
        message: `${device === 'nasal' ? 'Nasal cannula' : device === 'mask' ? 'Simple face mask' : device === 'rebreather' ? 'Non-rebreather mask' : 'Venturi mask'} at ${flow} L/min: inspired oxygen now about ${Math.round(p.fio2 * 100)}%.`,
        equipment: 'oxygen',
        equipmentDetail: device,
        record: `Oxygen started: ${device} at ${flow} L/min.`,
      };
    },
  },
  suction: {
    label: 'Suction',
    needs: ['suction'],
    equipmentKey: 'suction',
    /**
     * Suction is the one procedure where the order of the steps changes what
     * happens to the patient, so the order is applied to the physiology, not
     * only recorded:
     *  - without an indication, the pass damages the airway and clears nothing;
     *  - without pre-oxygenation, the patient desaturates for about a minute
     *    and a half (the engine decays that penalty);
     *  - with both, the secretions clear and the shunt and resistance fall.
     * The underlying infection is untouched either way.
     */
    apply(state, data = {}) {
      const p = state.p;
      const indicated = Boolean(data.indication) && data.indication !== 'routine';
      const preoxygenated = Boolean(data.preoxygenated);
      const seconds = Number(data.seconds) || 0;

      if (!indicated) {
        p.airwayResistance = clamp((p.airwayResistance ?? 1) + 0.25, 0.5, 4);
        return {
          message: 'Suctioned without an indication. Nothing came up, the airway is now inflamed and bleeding slightly, and the saturation has not improved.',
          equipment: 'suction',
          record: 'Airway suctioned without an indication: no secretions obtained, airway trauma noted.',
        };
      }

      p.secretions = Math.max(0, (p.secretions ?? 0) * 0.15);
      p.flags.secretionsCleared = true;
      p.shunt = clamp(p.shunt * 0.75, 0.01, 0.6);
      p.airwayResistance = clamp(p.baseResistance ?? 1, 0.5, 4);

      if (!preoxygenated) {
        p.hypoxiaPenalty = 1;
        return {
          message: `Secretions cleared, but the pass was taken without pre-oxygenation: the saturation is falling now and will take about a minute and a half to recover.`,
          equipment: 'suction',
          record: 'Airway suctioned without pre-oxygenation: secretions cleared, transient desaturation.',
        };
      }
      if (seconds > 15) {
        p.hypoxiaPenalty = 0.45;
        return {
          message: `Secretions cleared, but a ${seconds}-second pass is too long: the saturation dropped and is recovering slowly.`,
          equipment: 'suction',
          record: `Airway suctioned with a ${seconds}-second pass: secretions cleared, prolonged pass caused desaturation.`,
        };
      }
      return {
        message: 'Secretions cleared after pre-oxygenation. Air entry is better, the shunt has fallen and the saturation is holding.',
        equipment: 'suction',
        record: 'Airway suctioned after pre-oxygenation: secretions cleared, air entry improved, saturation held.',
      };
    },
  },
  catheter: {
    label: 'Urinary catheter',
    needs: ['catheter'],
    equipmentKey: 'catheter',
    apply(state) {
      const p = state.p;
      p.flags.catheter = true;
      return {
        message: 'Catheter in place and draining. Urine output can now be measured hourly and the bladder is not retained.',
        equipment: 'catheter',
        record: 'Urinary catheter inserted and connected to a drainage bag.',
      };
    },
  },
  dialysis: {
    label: 'Dialysis session',
    needs: [],
    equipmentKey: 'dialysis',
    apply(state, data = {}) {
      const p = state.p;
      p.ufRate = Number(data.ufRate) || 0;
      p.flags.dialysis = true;
      return {
        message: `Ultrafiltration running at ${p.ufRate} mL/hour. Her pressure is now the thing to watch, not the machine.`,
        equipment: 'dialysis',
        record: `Haemodialysis started: ultrafiltration ${p.ufRate} mL/hour, two litres to remove.`,
      };
    },
  },
  wound: {
    label: 'Wound dressing',
    needs: ['dressing'],
    equipmentKey: 'wound',
    apply(state) {
      const p = state.p;
      p.infection = clamp((p.infection ?? 0) - 0.08, 0, 1);
      p.flags.woundDressed = true;
      return {
        message: 'Wound cleaned and dressed. Source control slows the infection, but antibiotics are still the main treatment.',
        equipment: 'wound',
        record: 'Wound cleaned and dressed with a sterile transparent dressing.',
      };
    },
  },
};

/** True when the trainee is holding at least one of the items the procedure needs. */
export function hasEquipment(held, kind) {
  const def = BEDSIDE_EFFECTS[kind];
  if (!def) return false;
  return def.needs.some((id) => held && held[id]);
}

/** What is missing, for an honest refusal instead of a silent no-op. */
export function missingEquipment(held, kind) {
  const def = BEDSIDE_EFFECTS[kind];
  if (!def) return [];
  return def.needs.filter((id) => !(held && held[id]));
}

/** Apply a bedside procedure's effect and report what changed. */
export function applyBedsideEffect(state, kind, data) {
  const def = BEDSIDE_EFFECTS[kind];
  if (!def) return null;
  return def.apply(state, data);
}
