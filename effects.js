/**
 * What a bedside procedure does to the patient.
 *
 * Each function is pure with respect to the engine state: it changes the
 * physiology and returns what happened, so the same effect can be asserted in
 * the tests and rendered in the room.
 */

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export const BEDSIDE_EFFECTS = {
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
    apply(state) {
      const p = state.p;
      // Clearing secretions improves the shunt and the work of breathing; it
      // does not fix the underlying pneumonia.
      p.shunt = clamp(p.shunt * 0.75, 0.01, 0.6);
      p.flags.secretionsCleared = true;
      p.airwayResistance = clamp((p.airwayResistance ?? 1) * 0.9, 0.5, 3);
      return {
        message: 'Secretions cleared. Air entry is better and the shunt has fallen, but the underlying infection is unchanged.',
        equipment: 'suction',
        record: 'Airway suctioned: secretions cleared, air entry improved.',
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
