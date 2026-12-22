/**
 * What a bedside procedure does to the patient.
 *
 * Each function is pure with respect to the engine state: it changes the
 * physiology and returns what happened, so the same effect can be asserted in
 * the tests and rendered in the room.
 */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const BEDSIDE_EFFECTS = {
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
