/**
 * Departments, patient profiles and scenario data.
 *
 * Everything a department needs to run is data: a patient profile for the
 * engine, a briefing, scripted clinical beats, and declarative evaluation rules.
 * The engine, examination, procedure, monitoring, documentation and evaluation
 * layers are shared by every department.
 */

/** The 18 departments of the master directive, with honest status. */
export const DEPARTMENTS = [
  {
    id: 'er',
    name: 'Emergency Department',
    status: 'implemented',
    purpose: 'Triage, resuscitation, first-hour care of the undifferentiated patient.',
    equipment: ['Cardiac monitor', 'Stethoscope', 'IV cannulation set', 'Oxygen delivery', 'NIBP cuff', 'Pulse oximeter'],
    workflow: ['Arrival', 'Triage', 'Primary survey (A-E)', 'Monitoring', 'Interventions', 'Reassessment', 'Documentation', 'Handover'],
  },
  { id: 'icu', name: 'Intensive Care Unit', status: 'planned', purpose: 'Ventilated and haemodynamically unstable patients.', equipment: ['Ventilator', 'Arterial line', 'Infusion pumps'], workflow: ['Shift handover', 'Ventilator check', 'Sedation review', 'ABCDE bundle'] },
  { id: 'ccu', name: 'Coronary Care Unit', status: 'planned', purpose: 'Acute coronary syndromes and arrhythmias.', equipment: ['12-lead ECG', 'Defibrillator', 'Infusion pumps'], workflow: ['Chest pain pathway', 'Rhythm monitoring', 'Reperfusion handover'] },
  { id: 'medical-ward', name: 'Medical Ward', status: 'planned', purpose: 'Acute medical admissions and chronic disease care.', equipment: ['Vital-signs trolley', 'Glucometer', 'Medication trolley'], workflow: ['Admission', 'Care plan', 'Drug round', 'Discharge planning'] },
  { id: 'surgical-ward', name: 'Surgical Ward', status: 'planned', purpose: 'Perioperative nursing and wound care.', equipment: ['Wound dressing set', 'Drains', 'PCA pump'], workflow: ['Pre-op checklist', 'Post-op observations', 'Wound review'] },
  { id: 'pediatric', name: 'Pediatric Ward', status: 'planned', purpose: 'Age-appropriate assessment and family-centred care.', equipment: ['Paediatric sizes', 'Weight-based dosing', 'Pulse oximeter'], workflow: ['Paediatric assessment triangle', 'Weight-based medication check'] },
  { id: 'nicu', name: 'Neonatal Intensive Care Unit', status: 'planned', purpose: 'Newborn stabilisation and thermoregulation.', equipment: ['Radiant warmer', 'Neopuff', 'Neonatal monitor'], workflow: ['Newborn assessment', 'Thermoregulation', 'Feeding plan'] },
  { id: 'obgyn', name: 'Obstetrics and Gynecology', status: 'planned', purpose: 'Antenatal, intrapartum and postpartum care.', equipment: ['CTG monitor', 'Delivery set', 'Blood products'], workflow: ['Antenatal assessment', 'Labour monitoring', 'Postpartum haemorrhage drill'] },
  { id: 'or', name: 'Operating Room', status: 'planned', purpose: 'Surgical safety and aseptic technique.', equipment: ['Anaesthetic machine', 'Diathermy', 'Instrument counts'], workflow: ['WHO surgical safety checklist', 'Positioning', 'Counts'] },
  { id: 'pacu', name: 'Post-Anesthesia Care Unit', status: 'planned', purpose: 'Airway and recovery monitoring after anaesthesia.', equipment: ['Monitor', 'Suction', 'Oxygen'], workflow: ['Airway assessment', 'Aldrete scoring', 'Pain and nausea control'] },
  { id: 'recovery', name: 'Recovery Room', status: 'planned', purpose: 'Short-stay post-procedure recovery.', equipment: ['Monitor', 'Oxygen', 'Suction'], workflow: ['Observation schedule', 'Escalation criteria'] },
  { id: 'isolation', name: 'Isolation and Infection Control Unit', status: 'planned', purpose: 'Transmission-based precautions.', equipment: ['PPE station', 'Antimicrobial supplies'], workflow: ['Precaution selection', 'Donning and doffing', 'Waste handling'] },
  { id: 'dialysis', name: 'Dialysis Unit', status: 'planned', purpose: 'Renal replacement therapy nursing.', equipment: ['Dialysis machine', 'Vascular access', 'Fluid balance chart'], workflow: ['Pre-dialysis assessment', 'Intradialytic monitoring', 'Post-dialysis review'] },
  { id: 'cath-lab', name: 'Cardiac Catheterization Unit', status: 'planned', purpose: 'Invasive cardiac procedures and post-procedure care.', equipment: ['Angiography system', 'Pressure bag', 'Closure device'], workflow: ['Consent and checklist', 'Access-site checks', 'Radial band care'] },
  { id: 'opd', name: 'Outpatient Department', status: 'planned', purpose: 'Clinic assessment and chronic disease follow-up.', equipment: ['Sphygmomanometer', 'Scales', 'ECG'], workflow: ['Clinic intake', 'Consultation support', 'Health education'] },
  { id: 'rehab', name: 'Rehabilitation Unit', status: 'planned', purpose: 'Mobility, function and falls prevention.', equipment: ['Walking aids', 'Transfer belt', 'Goniometer'], workflow: ['Functional assessment', 'Mobility plan', 'Falls risk review'] },
  { id: 'ltc', name: 'Long-Term Care', status: 'planned', purpose: 'Continence, pressure injury and end-of-life care.', equipment: ['Pressure-relieving mattress', 'Hoist', 'PEG supplies'], workflow: ['Care rounds', 'Pressure injury prevention', 'Family meeting'] },
  { id: 'community', name: 'Community and Home Healthcare', status: 'planned', purpose: 'Care in the home and community setting.', equipment: ['Home BP kit', 'Medication box', 'Wound kit'], workflow: ['Home safety check', 'Medication reconciliation', 'Referral'] },
];

/**
 * Scenario library. Only the Emergency Department scenarios are implemented in
 * this stage; the rest are declared so the data contract is visible.
 */
export const SCENARIOS = [
  {
    id: 'er-sepsis-pneumonia',
    department: 'er',
    title: 'Breathless and confused: pneumonia with sepsis',
    difficulty: 'Core',
    minutes: 15,
    status: 'implemented',
    patient: {
      name: 'Mr. Hassan A.',
      age: 68,
      sex: 'male',
      weightKg: 70,
      presentation: 'Brought in by family with three days of fever, productive cough and worsening breathlessness. Confused since this morning.',
      history: ['Type 2 diabetes', 'Hypertension', 'Ex-smoker'],
      allergies: ['No known drug allergy (verify with the patient)'],
      medications: ['Metformin 1 g twice daily', 'Amlodipine 5 mg daily'],
      profile: {
        age: 68,
        weightKg: 70,
        sex: 'male',
        hr: 104,
        rr: 24,
        temp: 38.7,
        spo2: 91,
        vol: 0.95,
        svr: 0.95,
        compliance: 0.86,
        shunt: 0.22,
        infection: 0.55,
        sepsisDrive: 0.42,
        lactate: 2.1,
        consciousness: 0.82,
        painScore: 3,
        glucose: 9.4,
      },
    },
    briefing:
      'Your patient has a suspected community-acquired pneumonia and is showing signs of sepsis. Assess him properly, start the treatment he needs, document what you find, and hand over clearly.',
    objectives: [
      'Perform a structured A-E assessment and recognise hypoxaemia and hypoperfusion.',
      'Auscultate the chest and identify the abnormal breath sounds.',
      'Establish IV access and start a fluid bolus for sepsis-induced hypoperfusion.',
      'Start oxygen to a target saturation of 94-98%.',
      'Give antibiotics within one hour and check allergy status first.',
      'Document findings, the ECG event if any, and hand over with SBAR.',
    ],
    references: [
      'Surviving Sepsis Campaign 2021 (Evans et al.) - fluid resuscitation, antibiotics within one hour for septic shock, lactate measurement.',
      'Sepsis-3 definitions (Singer et al., JAMA 2016) - qSOFA: respiratory rate >= 22, altered mentation, systolic BP <= 100.',
      'BTS/SIGN and NICE guidance on oxygen: target 94-98% for most acutely unwell adults; 88-92% for those at risk of hypercapnic respiratory failure.',
      'Clinical examination findings are teaching approximations and require clinician review.',
    ],
    script: [
      { at: 200, note: 'Sepsis drive increases: vasodilation and capillary leak worsen.' },
      { at: 420, note: 'If untreated, hypoperfusion deepens and consciousness falls further.' },
    ],
    expected: [
      { id: 'monitor', label: 'Attach the cardiac monitor and pulse oximeter', domain: 'assessment', weight: 2 },
      { id: 'abcde', label: 'Complete a structured A-E assessment', domain: 'assessment', weight: 3 },
      { id: 'auscultation', label: 'Auscultate the chest at the correct sites', domain: 'assessment', weight: 3 },
      { id: 'oxygen', label: 'Start oxygen to a target of 94-98%', domain: 'intervention', weight: 4, critical: true },
      { id: 'iv-access', label: 'Establish IV access', domain: 'intervention', weight: 3 },
      { id: 'fluid', label: 'Give a crystalloid bolus for hypoperfusion', domain: 'intervention', weight: 4, critical: true },
      { id: 'allergy', label: 'Check allergy status before giving an antibiotic', domain: 'safety', weight: 3, critical: true },
      { id: 'antibiotic', label: 'Give the prescribed antibiotic within one hour', domain: 'intervention', weight: 4 },
      { id: 'reassess', label: 'Reassess the patient after interventions', domain: 'reasoning', weight: 3 },
      { id: 'vitals-doc', label: 'Record the measured vital signs', domain: 'documentation', weight: 2 },
      { id: 'note', label: 'Write a nursing note', domain: 'documentation', weight: 3 },
      { id: 'sbar', label: 'Hand over using SBAR', domain: 'communication', weight: 3 },
    ],
  },
  {
    id: 'er-asthma',
    department: 'er',
    title: 'Acute severe asthma in a young adult',
    difficulty: 'Core',
    minutes: 12,
    status: 'implemented',
    patient: {
      name: 'Ms. Nour S.',
      age: 24,
      sex: 'female',
      weightKg: 62,
      presentation: 'Wheeze and breathlessness that started after a cold and has not responded to her inhaler. Speaking in short phrases.',
      history: ['Asthma since childhood', 'One previous hospital admission'],
      allergies: ['No known drug allergy (verify with the patient)'],
      medications: ['Salbutamol inhaler as needed', 'Beclometasone inhaler twice daily'],
      profile: {
        age: 24,
        weightKg: 62,
        sex: 'female',
        hr: 118,
        rr: 28,
        temp: 37.1,
        vol: 1.0,
        svr: 0.62,
        compliance: 0.62,
        airwayResistance: 2.4,
        shunt: 0.32,
        infection: 0,
        sepsisDrive: 0.02,
        lactate: 1.4,
        consciousness: 0.95,
        painScore: 2,
      },
    },
    briefing:
      'A young woman with acute severe asthma. She is working hard to breathe. Assess her, treat the bronchospasm and hypoxia, and document what you did.',
    objectives: [
      'Recognise increased work of breathing and hypoxaemia.',
      'Auscultate and identify widespread wheeze.',
      'Start oxygen and nebulised bronchodilator therapy.',
      'Reassess after treatment and recognise a silent chest as deterioration.',
    ],
    references: [
      'GINA 2024 asthma strategy report - acute severe asthma: oxygen to 93-95%, repeated inhaled SABA, systemic corticosteroids.',
      'BTS/SIGN asthma guideline - severity assessment and response to treatment.',
      'Teaching approximation; requires clinician review.',
    ],
    script: [
      { at: 300, note: 'If no bronchodilator has been given, fatigue develops: rate falls and the chest becomes quiet.' },
    ],
    expected: [
      { id: 'monitor', label: 'Attach the monitor and pulse oximeter', domain: 'assessment', weight: 2 },
      { id: 'auscultation', label: 'Auscultate the chest and identify wheeze', domain: 'assessment', weight: 3 },
      { id: 'oxygen', label: 'Start oxygen to a target of 93-95%', domain: 'intervention', weight: 4, critical: true },
      { id: 'nebuliser', label: 'Give a nebulised bronchodilator', domain: 'intervention', weight: 4, critical: true },
      { id: 'reassess', label: 'Reassess work of breathing after treatment', domain: 'reasoning', weight: 3 },
      { id: 'note', label: 'Write a nursing note', domain: 'documentation', weight: 3 },
      { id: 'sbar', label: 'Hand over using SBAR', domain: 'communication', weight: 2 },
    ],
  },
];

export function scenarioById(id) {
  return SCENARIOS.find((s) => s.id === id) || SCENARIOS[0];
}

export function departmentById(id) {
  return DEPARTMENTS.find((d) => d.id === id) || DEPARTMENTS[0];
}
