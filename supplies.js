/**
 * Supplies and equipment.
 *
 * One catalogue, in the order a nurse actually works: hand hygiene and PPE before
 * touching the patient, monitoring before access, access before drugs, airway
 * before everything when the patient is crashing. The menu the trainee opens is
 * this list; items marked implemented do something real, the rest say so.
 */

export const SUPPLY_CATEGORIES = [
  {
    id: 'hygiene',
    label: 'Hand hygiene and PPE',
    items: [
      { id: 'hand-rub', label: 'Alcohol hand rub', kind: 'action', implemented: true, note: 'Hand hygiene before patient contact' },
      { id: 'gloves', label: 'Examination gloves', kind: 'ppe', implemented: true },
      { id: 'apron', label: 'Disposable apron', kind: 'ppe', implemented: false },
      { id: 'mask', label: 'Surgical mask', kind: 'ppe', implemented: false },
    ],
  },
  {
    id: 'monitoring',
    label: 'Monitoring',
    items: [
      { id: 'stethoscope', label: 'Stethoscope', kind: 'tool', implemented: true },
      { id: 'thermometer', label: 'Thermometer', kind: 'tool', implemented: true },
      { id: 'glucometer', label: 'Blood glucometer', kind: 'tool', implemented: true },
      { id: 'nibp', label: 'Blood pressure cuff', kind: 'tool', implemented: true },
      { id: 'spo2', label: 'Pulse oximeter probe', kind: 'monitor', implemented: true },
      { id: 'ecg-leads', label: 'ECG leads (3-lead)', kind: 'monitor', implemented: true },
      { id: 'temp-probe', label: 'Continuous temperature probe', kind: 'monitor', implemented: false },
    ],
  },
  {
    id: 'access',
    label: 'Vascular access',
    items: [
      { id: 'tourniquet', label: 'Tourniquet', kind: 'consumable', implemented: true },
      { id: 'cannula-20', label: 'IV cannula 20G', kind: 'consumable', implemented: true },
      { id: 'chlorhexidine', label: 'Chlorhexidine 2%', kind: 'consumable', implemented: true },
      { id: 'dressing', label: 'Sterile transparent dressing', kind: 'consumable', implemented: true },
      { id: 'flush', label: 'Sodium chloride 0.9% flush', kind: 'consumable', implemented: true },
      { id: 'blood-culture', label: 'Blood culture bottles', kind: 'consumable', implemented: false },
    ],
  },
  {
    id: 'oxygen',
    label: 'Oxygen and airway',
    items: [
      { id: 'nasal', label: 'Nasal cannula', kind: 'oxygen', implemented: true },
      { id: 'mask', label: 'Simple face mask', kind: 'oxygen', implemented: true },
      { id: 'rebreather', label: 'Non-rebreather mask', kind: 'oxygen', implemented: true },
      { id: 'venturi', label: 'Venturi mask 40%', kind: 'oxygen', implemented: true },
      { id: 'nebuliser', label: 'Nebuliser chamber', kind: 'nebuliser', implemented: true },
      { id: 'suction', label: 'Suction catheter', kind: 'airway', implemented: false },
      { id: 'airway-adjunct', label: 'Oropharyngeal airway', kind: 'airway', implemented: false },
      { id: 'bag-valve', label: 'Bag-valve mask', kind: 'airway', implemented: false },
    ],
  },
  {
    id: 'medication',
    label: 'Medication',
    items: [
      { id: 'antibiotic', label: 'Ceftriaxone 2 g', kind: 'drug', implemented: true },
      { id: 'hydrocortisone', label: 'Hydrocortisone 100 mg', kind: 'drug', implemented: true },
      { id: 'salbutamol', label: 'Salbutamol 5 mg nebule', kind: 'drug', implemented: true },
      { id: 'paracetamol', label: 'Paracetamol 1 g IV', kind: 'drug', implemented: false },
      { id: 'noradrenaline', label: 'Noradrenaline infusion', kind: 'drug', implemented: false },
    ],
  },
  {
    id: 'elimination',
    label: 'Elimination and nutrition',
    items: [
      { id: 'catheter', label: 'Urinary catheter set', kind: 'procedure', implemented: false },
      { id: 'ng-tube', label: 'Nasogastric tube', kind: 'procedure', implemented: false },
      { id: 'fluid-chart', label: 'Intake and output chart', kind: 'chart', implemented: false },
    ],
  },
];

/** Flatten for lookups. */
export const ALL_SUPPLIES = SUPPLY_CATEGORIES.flatMap((c) => c.items.map((i) => ({ ...i, category: c.id, categoryLabel: c.label })));

export function supplyById(id) {
  return ALL_SUPPLIES.find((s) => s.id === id) || null;
}

export function implementedCount() {
  return ALL_SUPPLIES.filter((s) => s.implemented).length;
}
