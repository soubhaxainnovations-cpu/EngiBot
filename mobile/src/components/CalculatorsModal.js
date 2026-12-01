import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { UNIT_CONVERTER_TABLES, getPalette } from '../constants/config';
import { apiRequest, getAuthHeaders, parseIntArray, parseNumberField } from '../utils/formatters';

function OptionChips({ label, options, value, onSelect, palette }) {
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {options.map((opt) => {
            const optId = typeof opt === 'string' ? opt : opt.id;
            const optLabel = typeof opt === 'string' ? opt.toUpperCase() : opt.label;
            const active = value === optId;
            return (
              <TouchableOpacity
                key={optId}
                style={[styles.chip, { backgroundColor: active ? palette.primary : palette.surfaceAlt }]}
                onPress={() => onSelect(optId)}
              >
                <Text style={[styles.chipText, { color: active ? palette.primaryText : palette.textSecondary }]}>
                  {optLabel}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

function formatResultLabel(key) {
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function CalculatorsModal({
  visible,
  onClose,
  isDark,
  apiUrl,
  user,
  currentConversationId,
  initialTab = 'civil',
  onInsertToChat,
}) {
  const palette = getPalette(isDark);
  const validInitialTab = ['civil', 'eee', 'ece', 'cse', 'mech', 'general'].includes(initialTab)
    ? initialTab
    : 'civil';
  const [calcTabOverride, setCalcTabOverride] = useState(null);
  const calcTab = calcTabOverride || validInitialTab;
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  // Civil
  const [beamType, setBeamType] = useState('cantilever');
  const [loadType, setLoadType] = useState('point');
  const [beamSpan, setBeamSpan] = useState('4.0');
  const [beamLoad, setBeamLoad] = useState('25.0');
  const [beamPos, setBeamPos] = useState('2.0');

  // EEE
  const [isThreePhase, setIsThreePhase] = useState('three');
  const [conductor, setConductor] = useState('aluminum');
  const [insulation, setInsulation] = useState('xlpe');
  const [cableKw, setCableKw] = useState('45.0');
  const [cableVolt, setCableVolt] = useState('415');
  const [cableLen, setCableLen] = useState('120');
  const [cablePf, setCablePf] = useState('0.85');

  // ECE
  const [circuitMode, setCircuitMode] = useState('series_rlc');
  const [circR, setCircR] = useState('50');
  const [circL, setCircL] = useState('100');
  const [circC, setCircC] = useState('10');
  const [circFreq, setCircFreq] = useState('50');
  const [circVolt, setCircVolt] = useState('230');

  // CSE
  const [algo, setAlgo] = useState('bubble_sort');
  const [algoArrayText, setAlgoArrayText] = useState('64, 34, 25, 12, 22, 11, 90');

  // Mech
  const [shape, setShape] = useState('circular');
  const [stressForce, setStressForce] = useState('80');
  const [stressDim1, setStressDim1] = useState('20');
  const [stressDim2, setStressDim2] = useState('10');
  const [stressYield, setStressYield] = useState('250');

  // General Unit Converter
  const [unitCat, setUnitCat] = useState('pressure');
  const [unitVal, setUnitVal] = useState('1.0');
  const [unitFrom, setUnitFrom] = useState('bar');
  const [unitTo, setUnitTo] = useState('psi');

  const handleClose = () => {
    setCalcTabOverride(null);
    setResult(null);
    onClose();
  };

  const handleSelectUnitCategory = (cat) => {
    setUnitCat(cat);
    const units = UNIT_CONVERTER_TABLES[cat] || [];
    setUnitFrom(units[0] || '');
    setUnitTo(units[1] || units[0] || '');
    setResult(null);
  };

  const fieldStyle = [
    styles.input,
    { backgroundColor: palette.surfaceAlt, color: palette.text, borderColor: palette.border },
  ];

  const handleRun = async () => {
    setLoading(true);
    setResult(null);
    try {
      let endpoint = '';
      let payload = { user_id: user?.id, conversation_id: currentConversationId };

      if (calcTab === 'civil') {
        endpoint = '/api/calculators/beam-bending';
        payload = {
          ...payload,
          beam_type: beamType,
          load_type: loadType,
          span_m: parseNumberField(beamSpan, 'Span Length'),
          load_val: parseNumberField(beamLoad, 'Load Value'),
          load_pos_m: beamType === 'ssb' && loadType === 'point'
            ? parseNumberField(beamPos, 'Load Position', { allowZero: true })
            : 0.0,
        };
      } else if (calcTab === 'eee') {
        endpoint = '/api/calculators/cable-sizing';
        payload = {
          ...payload,
          power_kw: parseNumberField(cableKw, 'Motor Power (kW)'),
          voltage_v: parseNumberField(cableVolt, 'Voltage (V)'),
          length_m: parseNumberField(cableLen, 'Length (m)'),
          power_factor: parseNumberField(cablePf, 'Power Factor'),
          is_three_phase: isThreePhase === 'three',
          conductor,
          insulation,
        };
      } else if (calcTab === 'ece') {
        endpoint = '/api/calculators/circuit-analysis';
        payload = {
          ...payload,
          circuit_mode: circuitMode,
          resistance_ohms: parseNumberField(circR, 'Resistance (Ω)'),
          inductance_mh: circuitMode === 'ohms_dc' ? 0 : parseNumberField(circL, 'Inductance (mH)', { allowZero: true }),
          capacitance_uf: circuitMode === 'ohms_dc' ? 0 : parseNumberField(circC, 'Capacitance (µF)', { allowZero: true }),
          frequency_hz: circuitMode === 'ohms_dc' ? 50 : parseNumberField(circFreq, 'Frequency (Hz)'),
          voltage_v: parseNumberField(circVolt, 'Voltage (V)'),
        };
      } else if (calcTab === 'cse') {
        endpoint = '/api/calculators/algo-complexity';
        payload = {
          ...payload,
          algorithm: algo,
          raw_array: parseIntArray(algoArrayText),
        };
      } else if (calcTab === 'mech') {
        endpoint = '/api/calculators/stress-strain';
        payload = {
          ...payload,
          force_kn: parseNumberField(stressForce, 'Axial Force (kN)'),
          shape,
          dim1_mm: parseNumberField(stressDim1, shape === 'circular' ? 'Diameter (mm)' : 'Width (mm)'),
          dim2_mm: shape === 'rectangular' ? parseNumberField(stressDim2, 'Thickness (mm)') : 0,
          yield_strength_mpa: parseNumberField(stressYield, 'Yield Strength (MPa)'),
        };
      } else {
        endpoint = '/api/calculators/unit-converter';
        payload = {
          category: unitCat,
          value: parseNumberField(unitVal, 'Value', { allowZero: true, allowNegative: true }),
          from_unit: unitFrom,
          to_unit: unitTo,
        };
      }

      const data = await apiRequest(`${apiUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
        body: JSON.stringify(payload),
      });
      setResult(data);
    } catch (err) {
      Alert.alert('Calculation Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleInsert = () => {
    if (!result) return;
    let summary = `[ENGINEERING CALCULATION: ${result.title || calcTab.toUpperCase()}]\n`;
    if (result.standard_cited) summary += `Standard: ${result.standard_cited}\n`;
    if (result.inputs) summary += `Inputs: ${JSON.stringify(result.inputs)}\n`;
    summary += `Results: ${JSON.stringify(result.results || result)}\n`;
    summary += 'Please analyze these verified results and suggest practical engineering considerations.';
    onInsertToChat(summary);
    handleClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.sheetBackdrop}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={handleClose} />
        <View style={[styles.sheetCard, { backgroundColor: palette.surface, maxHeight: '88%' }]}>
          <View style={styles.sheetHandle} />
          <Text style={[styles.sheetTitle, { color: palette.text }]}>Deterministic Calculators</Text>
          <Text style={[styles.sheetDesc, { color: palette.textSecondary }]}>
            Code-backed Python engineering calculations with zero LLM hallucination.
          </Text>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12, maxHeight: 36 }}>
            {['civil', 'eee', 'ece', 'cse', 'mech', 'general'].map((t) => {
              const active = calcTab === t;
              return (
                <TouchableOpacity
                  key={t}
                  style={[styles.chip, { backgroundColor: active ? palette.primary : palette.surfaceAlt, marginRight: 6 }]}
                  onPress={() => {
                    setCalcTabOverride(t);
                    setResult(null);
                  }}
                >
                  <Text style={[styles.chipText, { color: active ? palette.primaryText : palette.textSecondary }]}>
                    {t.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {calcTab === 'civil' && (
              <View>
                <OptionChips
                  label="Beam Support Type"
                  options={[
                    { id: 'cantilever', label: 'Cantilever' },
                    { id: 'ssb', label: 'Simply Supported' },
                  ]}
                  value={beamType}
                  onSelect={setBeamType}
                  palette={palette}
                />
                <OptionChips
                  label="Loading Pattern"
                  options={[
                    { id: 'point', label: 'Point Load (kN)' },
                    { id: 'udl', label: 'UDL (kN/m)' },
                  ]}
                  value={loadType}
                  onSelect={setLoadType}
                  palette={palette}
                />
                <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Span Length (m)</Text>
                <TextInput style={fieldStyle} value={beamSpan} onChangeText={setBeamSpan} keyboardType="decimal-pad" />
                <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                  {loadType === 'point' ? 'Point Load (kN)' : 'Uniform Load (kN/m)'}
                </Text>
                <TextInput style={fieldStyle} value={beamLoad} onChangeText={setBeamLoad} keyboardType="decimal-pad" />
                {beamType === 'ssb' && loadType === 'point' && (
                  <>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Load Position from Left (m, 0 = midspan)</Text>
                    <TextInput style={fieldStyle} value={beamPos} onChangeText={setBeamPos} keyboardType="decimal-pad" />
                  </>
                )}
              </View>
            )}

            {calcTab === 'eee' && (
              <View>
                <OptionChips
                  label="Phase System"
                  options={[
                    { id: 'three', label: '3-Phase AC' },
                    { id: 'single', label: '1-Phase AC' },
                  ]}
                  value={isThreePhase}
                  onSelect={setIsThreePhase}
                  palette={palette}
                />
                <OptionChips
                  label="Conductor & Insulation"
                  options={[
                    { id: 'aluminum', label: 'Aluminum' },
                    { id: 'copper', label: 'Copper' },
                  ]}
                  value={conductor}
                  onSelect={setConductor}
                  palette={palette}
                />
                <OptionChips
                  label="Insulation Type"
                  options={[
                    { id: 'xlpe', label: 'XLPE (90°C)' },
                    { id: 'pvc', label: 'PVC (70°C)' },
                  ]}
                  value={insulation}
                  onSelect={setInsulation}
                  palette={palette}
                />
                <View style={styles.rowTwo}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Power (kW)</Text>
                    <TextInput style={fieldStyle} value={cableKw} onChangeText={setCableKw} keyboardType="decimal-pad" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Voltage (V)</Text>
                    <TextInput style={fieldStyle} value={cableVolt} onChangeText={setCableVolt} keyboardType="decimal-pad" />
                  </View>
                </View>
                <View style={styles.rowTwo}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Length (m)</Text>
                    <TextInput style={fieldStyle} value={cableLen} onChangeText={setCableLen} keyboardType="decimal-pad" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Power Factor</Text>
                    <TextInput style={fieldStyle} value={cablePf} onChangeText={setCablePf} keyboardType="decimal-pad" />
                  </View>
                </View>
              </View>
            )}

            {calcTab === 'ece' && (
              <View>
                <OptionChips
                  label="Circuit Topology"
                  options={[
                    { id: 'series_rlc', label: 'Series RLC' },
                    { id: 'parallel_rlc', label: 'Parallel RLC' },
                    { id: 'ohms_dc', label: "DC Ohm's Law" },
                  ]}
                  value={circuitMode}
                  onSelect={setCircuitMode}
                  palette={palette}
                />
                <View style={styles.rowTwo}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Resistance (Ω)</Text>
                    <TextInput style={fieldStyle} value={circR} onChangeText={setCircR} keyboardType="decimal-pad" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Voltage (V)</Text>
                    <TextInput style={fieldStyle} value={circVolt} onChangeText={setCircVolt} keyboardType="decimal-pad" />
                  </View>
                </View>
                {circuitMode !== 'ohms_dc' && (
                  <>
                    <View style={styles.rowTwo}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Inductance (mH)</Text>
                        <TextInput style={fieldStyle} value={circL} onChangeText={setCircL} keyboardType="decimal-pad" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Capacitance (µF)</Text>
                        <TextInput style={fieldStyle} value={circC} onChangeText={setCircC} keyboardType="decimal-pad" />
                      </View>
                    </View>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Frequency (Hz)</Text>
                    <TextInput style={fieldStyle} value={circFreq} onChangeText={setCircFreq} keyboardType="decimal-pad" />
                  </>
                )}
              </View>
            )}

            {calcTab === 'cse' && (
              <View>
                <OptionChips
                  label="Sorting Algorithm"
                  options={[
                    { id: 'bubble_sort', label: 'Bubble Sort' },
                    { id: 'selection_sort', label: 'Selection Sort' },
                    { id: 'insertion_sort', label: 'Insertion Sort' },
                  ]}
                  value={algo}
                  onSelect={setAlgo}
                  palette={palette}
                />
                <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                  Input Integers (comma-separated, max 12 items)
                </Text>
                <TextInput
                  style={fieldStyle}
                  value={algoArrayText}
                  onChangeText={setAlgoArrayText}
                  placeholder="64, 34, 25, 12, 22, 11"
                  placeholderTextColor={palette.textMuted}
                />
              </View>
            )}

            {calcTab === 'mech' && (
              <View>
                <OptionChips
                  label="Cross-Section Geometry"
                  options={[
                    { id: 'circular', label: 'Circular Rod' },
                    { id: 'rectangular', label: 'Rectangular Bar' },
                  ]}
                  value={shape}
                  onSelect={setShape}
                  palette={palette}
                />
                <View style={styles.rowTwo}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Axial Force (kN)</Text>
                    <TextInput style={fieldStyle} value={stressForce} onChangeText={setStressForce} keyboardType="decimal-pad" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Yield Strength (MPa)</Text>
                    <TextInput style={fieldStyle} value={stressYield} onChangeText={setStressYield} keyboardType="decimal-pad" />
                  </View>
                </View>
                <View style={styles.rowTwo}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                      {shape === 'circular' ? 'Diameter (mm)' : 'Width (mm)'}
                    </Text>
                    <TextInput style={fieldStyle} value={stressDim1} onChangeText={setStressDim1} keyboardType="decimal-pad" />
                  </View>
                  {shape === 'rectangular' && (
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Thickness (mm)</Text>
                      <TextInput style={fieldStyle} value={stressDim2} onChangeText={setStressDim2} keyboardType="decimal-pad" />
                    </View>
                  )}
                </View>
              </View>
            )}

            {calcTab === 'general' && (
              <View>
                <OptionChips
                  label="Physical Quantity"
                  options={Object.keys(UNIT_CONVERTER_TABLES)}
                  value={unitCat}
                  onSelect={handleSelectUnitCategory}
                  palette={palette}
                />
                <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>Input Value</Text>
                <TextInput style={fieldStyle} value={unitVal} onChangeText={setUnitVal} keyboardType="numbers-and-punctuation" />
                <OptionChips
                  label="From Unit"
                  options={UNIT_CONVERTER_TABLES[unitCat] || []}
                  value={unitFrom}
                  onSelect={setUnitFrom}
                  palette={palette}
                />
                <OptionChips
                  label="To Unit"
                  options={UNIT_CONVERTER_TABLES[unitCat] || []}
                  value={unitTo}
                  onSelect={setUnitTo}
                  palette={palette}
                />
              </View>
            )}

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: palette.primary, marginTop: 6 }]}
              onPress={handleRun}
              disabled={loading}
            >
              {loading ? (
                <ActivityIndicator color={palette.primaryText} />
              ) : (
                <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>Run Calculation</Text>
              )}
            </TouchableOpacity>

            {result && (
              <View style={[styles.resultBox, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                <Text style={[styles.resultTitle, { color: palette.success }]}>
                  {result.title || 'Verified Calculation Result'}
                </Text>
                {result.standard_cited && (
                  <Text style={[styles.standardText, { color: palette.textSecondary }]}>
                    Standard: {result.standard_cited}
                  </Text>
                )}

                <View style={{ marginTop: 10, gap: 6 }}>
                  {Object.entries(result.results || {}).map(([k, v]) => {
                    if (k === 'step_by_step_trace' && Array.isArray(v)) {
                      return (
                        <View key={k} style={[styles.traceBox, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                          <Text style={[styles.traceHeader, { color: palette.text }]}>Step-by-Step Trace</Text>
                          {v.map((line, i) => (
                            <Text key={i} style={{ color: palette.textSecondary, fontSize: 12, marginTop: 2 }}>
                              {line}
                            </Text>
                          ))}
                        </View>
                      );
                    }
                    const displayVal = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
                    return (
                      <View key={k} style={[styles.resultRow, { borderBottomColor: palette.border }]}>
                        <Text style={[styles.resultKey, { color: palette.textSecondary }]}>{formatResultLabel(k)}</Text>
                        <Text selectable style={[styles.resultVal, { color: palette.text }]}>{displayVal}</Text>
                      </View>
                    );
                  })}
                </View>

                {result.safety_disclaimer && (
                  <Text style={{ color: palette.warning, fontSize: 11, marginTop: 10, lineHeight: 16 }}>
                    {result.safety_disclaimer}
                  </Text>
                )}

                <TouchableOpacity
                  style={[styles.chip, { backgroundColor: palette.accent, marginTop: 12, alignSelf: 'flex-start' }]}
                  onPress={handleInsert}
                >
                  <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '700' }}>Insert Result into Chat</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: Platform.OS === 'ios' ? 32 : 22 },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#6b7280', alignSelf: 'center', marginBottom: 14 },
  sheetTitle: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  sheetDesc: { fontSize: 12.5, marginBottom: 12 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16 },
  chipText: { fontSize: 12, fontWeight: '600' },
  fieldLabel: { fontSize: 12, fontWeight: '600', marginBottom: 4 },
  input: { height: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 14, marginBottom: 10 },
  rowTwo: { flexDirection: 'row', gap: 10 },
  primaryBtn: { height: 46, borderRadius: 23, justifyContent: 'center', alignItems: 'center' },
  primaryBtnText: { fontSize: 15, fontWeight: '700' },
  resultBox: { padding: 14, borderRadius: 14, marginTop: 14, borderWidth: 1 },
  resultTitle: { fontSize: 14, fontWeight: '700' },
  standardText: { fontSize: 11, marginTop: 3 },
  resultRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', borderBottomWidth: 0.5, paddingBottom: 5, gap: 8 },
  resultKey: { fontSize: 12.5, flex: 1 },
  resultVal: { fontSize: 13, fontWeight: '700', flex: 1, textAlign: 'right' },
  traceBox: { padding: 10, borderRadius: 8, borderWidth: 1, marginTop: 4 },
  traceHeader: { fontSize: 12, fontWeight: '700', marginBottom: 2 },
});
