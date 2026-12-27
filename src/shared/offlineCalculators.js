// Deterministic offline engineering calculators matching backend/calculators.py

export function calculateBeamBendingLocal({
  beam_type = 'cantilever',
  load_type = 'point',
  span_m,
  load_val,
  load_pos_m = 0,
}) {
  if (!(span_m > 0)) throw new Error('Span length must be positive.');
  if (!(load_val > 0)) throw new Error('Load value must be positive.');

  const bType = String(beam_type || 'cantilever').toLowerCase();
  const lType = String(load_type || 'point').toLowerCase();

  let ra = 0;
  let rb = 0;
  let maxMoment = 0;
  let maxShear = 0;
  let formulaM = '';
  let formulaV = '';
  let critLoc = 0;
  let title = '';

  if (bType === 'ssb') {
    if (lType === 'point') {
      const a = load_pos_m > 0 && load_pos_m < span_m ? load_pos_m : span_m / 2;
      const b = span_m - a;
      ra = (load_val * b) / span_m;
      rb = (load_val * a) / span_m;
      maxMoment = (load_val * a * b) / span_m;
      maxShear = Math.max(ra, rb);
      formulaM = a !== b ? 'M_max = (P * a * b) / L' : 'M_max = (P * L) / 4';
      formulaV = 'V_max = max(R_A, R_B)';
      critLoc = a;
    } else {
      ra = (load_val * span_m) / 2;
      rb = ra;
      maxMoment = (load_val * span_m * span_m) / 8;
      maxShear = ra;
      formulaM = 'M_max = (w * L^2) / 8';
      formulaV = 'V_max = (w * L) / 2';
      critLoc = span_m / 2;
    }
    title = `Simply Supported Beam (${lType.toUpperCase()})`;
  } else if (bType === 'cantilever') {
    if (lType === 'point') {
      ra = load_val;
      rb = 0;
      maxMoment = load_val * span_m;
      maxShear = load_val;
      formulaM = 'M_max = P * L (at fixed support)';
      formulaV = 'V_max = P';
      critLoc = 0;
    } else {
      ra = load_val * span_m;
      rb = 0;
      maxMoment = (load_val * span_m * span_m) / 2;
      maxShear = ra;
      formulaM = 'M_max = (w * L^2) / 2 (at fixed support)';
      formulaV = 'V_max = w * L';
      critLoc = 0;
    }
    title = `Cantilever Beam (${lType.toUpperCase()})`;
  } else {
    throw new Error(`Unsupported beam type: ${beam_type}`);
  }

  return {
    calculator: 'beam_bending',
    title,
    standard_cited: 'IS 456:2000 Cl. 22 / IS 800:2007 (Limit State Structural Design)',
    inputs: { beam_type: bType, load_type: lType, span_m, load_val, load_pos_m },
    results: {
      reaction_A_kN: Number(ra.toFixed(3)),
      reaction_B_kN: Number(rb.toFixed(3)),
      max_shear_force_kN: Number(maxShear.toFixed(3)),
      max_bending_moment_kNm: Number(maxMoment.toFixed(3)),
      critical_section_m: Number(critLoc.toFixed(3)),
      moment_formula: formulaM,
      shear_formula: formulaV,
    },
    safety_disclaimer: 'Preliminary structural assessment only. Verify final detailing per IS 456 / IS 800.',
  };
}

export function calculateCableSizingLocal({
  power_kw,
  voltage_v,
  length_m,
  power_factor = 0.85,
  is_three_phase = true,
  conductor = 'aluminum',
  insulation = 'xlpe',
  max_drop_pct = 3.0,
}) {
  if (!(power_kw > 0) || !(voltage_v > 0) || !(length_m > 0)) {
    throw new Error('Power, voltage, and length must be positive numbers.');
  }
  const pf = power_factor >= 0.5 && power_factor <= 1.0 ? power_factor : 0.85;
  const flc = is_three_phase
    ? (power_kw * 1000) / (Math.sqrt(3) * voltage_v * pf)
    : (power_kw * 1000) / (voltage_v * pf);
  const designCurrent = flc * 1.25;

  const standardSizes = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300, 400];
  const condKey = String(conductor || 'aluminum').toLowerCase() === 'copper' ? 'copper' : 'aluminum';
  const insKey = String(insulation || 'xlpe').toLowerCase() === 'pvc' ? 'pvc' : 'xlpe';
  const rho = condKey === 'copper' ? 0.0175 : 0.0282;
  const rhoEff = rho * (insKey === 'xlpe' ? 1.28 : 1.2);

  const ampacity = {
    copper: { 1.5: 18, 2.5: 24, 4: 32, 6: 41, 10: 57, 16: 76, 25: 101, 35: 125, 50: 151, 70: 192, 95: 232, 120: 269, 150: 300, 185: 341, 240: 400, 300: 456, 400: 521 },
    aluminum: { 1.5: 14, 2.5: 18, 4: 25, 6: 32, 10: 44, 16: 59, 25: 78, 35: 96, 50: 117, 70: 150, 95: 183, 120: 212, 150: 238, 185: 272, 240: 321, 300: 368, 400: 424 },
  }[condKey];

  const sinPhi = Math.sqrt(Math.max(0, 1 - pf * pf));
  let selectedSize = standardSizes[standardSizes.length - 1];
  let selectedDropV = 0;
  let selectedDropPct = 0;

  for (const size of standardSizes) {
    if ((ampacity[size] || 0) >= designCurrent) {
      const rPerKm = (rhoEff / size) * 1000;
      const zEff = rPerKm * pf + 0.08 * sinPhi;
      const vDrop = (is_three_phase ? Math.sqrt(3) : 2) * flc * (length_m / 1000) * zEff;
      const dropPct = (vDrop / voltage_v) * 100;
      selectedSize = size;
      selectedDropV = vDrop;
      selectedDropPct = dropPct;
      if (dropPct <= max_drop_pct) break;
    }
  }

  if (selectedDropV === 0) {
    const rPerKm = (rhoEff / selectedSize) * 1000;
    const zEff = rPerKm * pf + 0.08 * sinPhi;
    selectedDropV = (is_three_phase ? Math.sqrt(3) : 2) * flc * (length_m / 1000) * zEff;
    selectedDropPct = (selectedDropV / voltage_v) * 100;
  }

  const compliant = selectedDropPct <= max_drop_pct;
  return {
    calculator: 'cable_sizing',
    title: `Cable Sizing & Voltage Drop (${is_three_phase ? '3-Phase' : '1-Phase'}, ${condKey === 'copper' ? 'Copper' : 'Aluminum'} ${insKey.toUpperCase()})`,
    standard_cited: 'IS 7098 (Part 1/2) / IS 1255 / IEC 60364-5-52 / NEC Table 310.16',
    inputs: { power_kw, voltage_v, length_m, power_factor: pf, is_three_phase, conductor: condKey, insulation: insKey },
    results: {
      full_load_current_A: Number(flc.toFixed(2)),
      design_current_A: Number(designCurrent.toFixed(2)),
      recommended_cable_size_sqmm: selectedSize,
      voltage_drop_V: Number(selectedDropV.toFixed(2)),
      voltage_drop_pct: Number(selectedDropPct.toFixed(2)),
      max_allowable_drop_pct: max_drop_pct,
      status: compliant ? 'PASS (COMPLIANT)' : 'WARNING (EXCEEDS PERMISSIBLE DROP)',
    },
    safety_disclaimer: 'Verify grouping de-rating, soil thermal resistivity, and short-circuit withstand in field conditions.',
  };
}

export function calculateCircuitAnalysisLocal({
  circuit_mode = 'series_rlc',
  resistance_ohms,
  inductance_mh = 0,
  capacitance_uf = 0,
  frequency_hz = 50,
  voltage_v = 230,
}) {
  const mode = String(circuit_mode || 'series_rlc').toLowerCase();
  if (!(resistance_ohms > 0)) throw new Error('Resistance must be greater than zero.');

  if (mode === 'ohms_dc') {
    const i = voltage_v / resistance_ohms;
    const p = voltage_v * i;
    return {
      calculator: 'circuit_analysis',
      title: "DC Ohm's Law & Power Solver",
      standard_cited: "IEEE Standard Circuit Theory & Kirchhoff's Laws (KVL/KCL)",
      inputs: { mode, resistance_ohms, voltage_v },
      results: {
        current_A: Number(i.toFixed(4)),
        power_W: Number(p.toFixed(3)),
        resistance_ohms,
        voltage_V: voltage_v,
        formula: 'I = V / R; P = V * I = I^2 * R',
      },
      safety_disclaimer: 'Electronic prototyping formulas. Isolate high-voltage circuits before probing.',
    };
  }

  const f = Math.max(0.1, frequency_hz || 50);
  const omega = 2 * Math.PI * f;
  const lH = (inductance_mh || 0) / 1000;
  const cF = (capacitance_uf || 0) / 1000000;
  const xl = lH > 0 ? omega * lH : 0;
  const xc = cF > 0 && omega > 0 ? 1 / (omega * cF) : 0;
  const fRes = lH > 0 && cF > 0 ? 1 / (2 * Math.PI * Math.sqrt(lH * cF)) : 0;
  const qFactor = lH > 0 && cF > 0 ? (1 / resistance_ohms) * Math.sqrt(lH / cF) : 0;

  let z = 0;
  let phaseRad = 0;
  let iRms = 0;
  let title = 'AC Series RLC Circuit Analyzer';

  if (mode === 'series_rlc') {
    const xNet = xl - xc;
    z = Math.sqrt(resistance_ohms * resistance_ohms + xNet * xNet);
    phaseRad = Math.atan2(xNet, resistance_ohms);
    iRms = z > 0 ? voltage_v / z : 0;
  } else if (mode === 'parallel_rlc') {
    const yR = 1 / resistance_ohms;
    const yL = xl > 0 ? 1 / xl : 0;
    const yC = xc > 0 ? 1 / xc : 0;
    const bNet = yC - yL;
    const y = Math.sqrt(yR * yR + bNet * bNet);
    z = y > 0 ? 1 / y : 0;
    phaseRad = Math.atan2(bNet, yR);
    iRms = voltage_v * y;
    title = 'AC Parallel RLC Circuit Analyzer';
  } else {
    throw new Error(`Unsupported mode: ${circuit_mode}`);
  }

  const phaseDeg = (phaseRad * 180) / Math.PI;
  const pActive = voltage_v * iRms * Math.cos(phaseRad);

  return {
    calculator: 'circuit_analysis',
    title,
    standard_cited: "IEEE Standard Circuit Theory & Kirchhoff's Laws (KVL/KCL)",
    inputs: { mode, resistance_ohms, inductance_mh, capacitance_uf, frequency_hz: f, voltage_v },
    results: {
      frequency_Hz: f,
      inductive_reactance_Xl_ohms: Number(xl.toFixed(3)),
      capacitive_reactance_Xc_ohms: Number(xc.toFixed(3)),
      total_impedance_Z_ohms: Number(z.toFixed(3)),
      current_I_rms_A: Number(iRms.toFixed(4)),
      phase_angle_deg: Number(phaseDeg.toFixed(2)),
      resonant_frequency_Hz: Number(fRes.toFixed(2)),
      quality_factor_Q: Number(qFactor.toFixed(2)),
      active_power_W: Number(pActive.toFixed(3)),
      power_factor: Number(Math.cos(phaseRad).toFixed(3)),
    },
    safety_disclaimer: 'Electronic prototyping formulas. High-voltage AC circuits require isolation.',
  };
}

export function calculateAlgoComplexityLocal({ algorithm = 'bubble_sort', raw_array = [] }) {
  const algo = String(algorithm || 'bubble_sort').toLowerCase().trim();
  const arr = (raw_array || []).slice(0, 12);
  const n = arr.length;
  const temp = [...arr];
  const traces = [`Initial State: [${temp.join(', ')}]`];
  let comparisons = 0;
  let swaps = 0;
  let bigO = { best: 'O(n)', average: 'O(n^2)', worst: 'O(n^2)', space: 'O(1)' };
  let title = 'Bubble Sort Visualizer';

  if (algo === 'bubble_sort') {
    for (let i = 0; i < n; i += 1) {
      let swapped = false;
      for (let j = 0; j < n - i - 1; j += 1) {
        comparisons += 1;
        if (temp[j] > temp[j + 1]) {
          [temp[j], temp[j + 1]] = [temp[j + 1], temp[j]];
          swaps += 1;
          swapped = true;
        }
      }
      traces.push(`Pass ${i + 1}: [${temp.join(', ')}]`);
      if (!swapped) break;
    }
  } else if (algo === 'selection_sort') {
    title = 'Selection Sort Visualizer';
    bigO = { best: 'O(n^2)', average: 'O(n^2)', worst: 'O(n^2)', space: 'O(1)' };
    for (let i = 0; i < n; i += 1) {
      let minIdx = i;
      for (let j = i + 1; j < n; j += 1) {
        comparisons += 1;
        if (temp[j] < temp[minIdx]) minIdx = j;
      }
      if (minIdx !== i) {
        [temp[i], temp[minIdx]] = [temp[minIdx], temp[i]];
        swaps += 1;
      }
      traces.push(`Pass ${i + 1} (min=${temp[i]}): [${temp.join(', ')}]`);
    }
  } else if (algo === 'insertion_sort') {
    title = 'Insertion Sort Visualizer';
    for (let i = 1; i < n; i += 1) {
      const key = temp[i];
      let j = i - 1;
      while (j >= 0) {
        comparisons += 1;
        if (temp[j] > key) {
          temp[j + 1] = temp[j];
          swaps += 1;
          j -= 1;
        } else {
          break;
        }
      }
      temp[j + 1] = key;
      traces.push(`Step ${i} (insert ${key}): [${temp.join(', ')}]`);
    }
  } else {
    throw new Error(`Algorithm '${algorithm}' is not supported.`);
  }

  return {
    calculator: 'algo_complexity',
    title,
    standard_cited: 'Cormen, Leiserson, Rivest, Stein (CLRS) - Introduction to Algorithms',
    inputs: { algorithm: algo, input_array: arr, size: n },
    results: {
      sorted_array: temp,
      total_comparisons: comparisons,
      total_swaps_shifts: swaps,
      complexity: bigO,
      step_by_step_trace: traces,
    },
  };
}

export function calculateStressStrainLocal({
  force_kn,
  shape = 'circular',
  dim1_mm,
  dim2_mm = 0,
  yield_strength_mpa = 250,
}) {
  if (!(force_kn > 0) || !(dim1_mm > 0)) {
    throw new Error('Force and dimensions must be positive numbers.');
  }
  const shp = String(shape || 'circular').toLowerCase();
  let areaMm2 = 0;
  if (shp === 'circular') {
    areaMm2 = (Math.PI * dim1_mm * dim1_mm) / 4;
  } else {
    if (!(dim2_mm > 0)) throw new Error('Rectangular shape requires positive thickness.');
    areaMm2 = dim1_mm * dim2_mm;
  }

  const stressMpa = (force_kn * 1000) / areaMm2;
  const fos = stressMpa > 0 ? yield_strength_mpa / stressMpa : 0;
  const isSafe = fos >= 1.5;

  return {
    calculator: 'stress_strain',
    title: `Tensile Stress-Strain & Safety Factor (${shp === 'circular' ? 'Circular' : 'Rectangular'})`,
    standard_cited: 'ASME Sec VIII / ASTM E8 / IS 2062 (Steel Standards)',
    inputs: { force_kn, shape: shp, dim1_mm, dim2_mm, yield_strength_mpa },
    results: {
      area_mm2: Number(areaMm2.toFixed(2)),
      stress_MPa: Number(stressMpa.toFixed(2)),
      factor_of_safety: Number(fos.toFixed(2)),
      safety_verdict: isSafe ? 'SAFE (FOS >= 1.5)' : 'UNSAFE / HIGH RISK (FOS < 1.5)',
    },
    safety_disclaimer: 'Static uniaxial tensile check only. Fatigue and stress concentration (Kt) require full ASME review.',
  };
}

const UNIT_TABLES = {
  force: { n: 1, kn: 1000, mn: 1000000, lbf: 4.44822, kgf: 9.80665, dyne: 0.00001 },
  pressure: { pa: 1, kpa: 1000, mpa: 1000000, gpa: 1000000000, bar: 100000, psi: 6894.76, 'n/mm2': 1000000, 'kgf/cm2': 98066.5, atm: 101325 },
  energy: { j: 1, kj: 1000, mj: 1000000, kwh: 3600000, cal: 4.184, kcal: 4184, btu: 1055.06, ev: 1.60218e-19 },
  power: { w: 1, kw: 1000, mw: 1000000, hp: 745.7, 'btu/hr': 0.293071 },
  length: { m: 1, mm: 0.001, cm: 0.01, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mile: 1609.34 },
};

const DIM_FORMULAS = {
  force: 'M * L * T^-2',
  pressure: 'M * L^-1 * T^-2',
  energy: 'M * L^2 * T^-2',
  power: 'M * L^2 * T^-3',
  length: 'L',
};

export function calculateUnitConversionLocal({ category, value, from_unit, to_unit }) {
  const cat = String(category || '').toLowerCase().trim();
  const fU = String(from_unit || '').toLowerCase().trim();
  const tU = String(to_unit || '').toLowerCase().trim();
  const table = UNIT_TABLES[cat];
  if (!table) throw new Error(`Category '${category}' is not supported.`);
  if (!(fU in table) || !(tU in table)) throw new Error('Invalid unit selection.');

  const converted = (value * table[fU]) / table[tU];
  const factor = table[fU] / table[tU];

  return {
    calculator: 'unit_converter',
    title: `Unit Conversion: ${cat.charAt(0).toUpperCase() + cat.slice(1)}`,
    inputs: { value, from_unit, to_unit, category: cat },
    results: {
      converted_value: Number(converted.toFixed(6)),
      conversion_factor: Number(factor.toFixed(8)),
      dimensional_formula: DIM_FORMULAS[cat] || '',
    },
  };
}
