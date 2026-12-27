import { useState } from 'react';
import {
  AlertCircle,
  Calculator,
  Camera,
  Check,
  Download,
  FileCheck,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  LogOut,
  Monitor,
  Paperclip,
  RefreshCw,
  Send,
  Shield,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import ChatMessageMarkdown from '../components/ChatMessageMarkdown';
import {
  IMAGE_SIZE_PRESETS,
  MODEL_OPTIONS,
  formatFileSize,
  getAuthHeadersFromUser,
  resolveAttachmentUrl,
} from '../shared/engibotConstants';
import {
  calculateAlgoComplexityLocal,
  calculateBeamBendingLocal,
  calculateCableSizingLocal,
  calculateCircuitAnalysisLocal,
  calculateStressStrainLocal,
  calculateUnitConversionLocal,
} from '../shared/offlineCalculators';

function SheetFrame({ title, onClose, children }) {
  return (
    <div className="m-sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="m-sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="m-sheet-handle" />
        <div className="m-sheet-header">
          <h3>{title}</h3>
          <button type="button" className="m-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="m-sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function ModelPickerSheet({ open, selectedModel, onSelect, onClose }) {
  if (!open) return null;
  return (
    <SheetFrame title={`Select AI Model (${MODEL_OPTIONS.length})`} onClose={onClose}>
      {MODEL_OPTIONS.map((opt) => {
        const Icon = opt.icon;
        const active = selectedModel === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            className={`m-model-card ${active ? 'selected' : ''}`}
            onClick={() => {
              onSelect(opt.id);
              onClose();
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Icon size={16} color={opt.color} />
                <strong style={{ fontSize: '0.9rem' }}>{opt.name}</strong>
              </div>
              {active && <Check size={16} color="var(--m-accent)" />}
            </div>
            <div style={{ fontSize: '0.73rem', color: 'var(--m-subtle)' }}>{opt.subtitle} • {opt.badge}</div>
            <div style={{ fontSize: '0.78rem', color: 'var(--m-muted)', lineHeight: 1.4 }}>{opt.description}</div>
          </button>
        );
      })}
    </SheetFrame>
  );
}

export function AttachToolsSheet({ open, isWorkMode, onPickAccept, onOpenTool, onSwitchDesktop, onClose }) {
  if (!open) return null;
  return (
    <SheetFrame title="Attach & Engineering Tools" onClose={onClose}>
      <div className="m-tools-grid">
        <button type="button" className="m-tool-card" onClick={() => { onClose(); onPickAccept('image/*', 'environment'); }}>
          <Camera size={20} color="var(--m-accent)" />
          <strong>Camera Photo</strong>
          <span>Capture notes or circuit</span>
        </button>
        <button type="button" className="m-tool-card" onClick={() => { onClose(); onPickAccept('image/*'); }}>
          <ImageIcon size={20} color="#0ea5e9" />
          <strong>Upload Image</strong>
          <span>PNG, JPG, schematics</span>
        </button>
        <button type="button" className="m-tool-card" onClick={() => { onClose(); onPickAccept('video/*'); }}>
          <Video size={20} color="#ec4899" />
          <strong>Upload Video</strong>
          <span>MP4/WebM frame analysis</span>
        </button>
        <button
          type="button"
          className="m-tool-card"
          onClick={() => {
            onClose();
            onPickAccept('.pdf,.docx,.xlsx,.pptx,.txt,.csv,.json,.py,.java,.c,.cpp,.h,.hpp,.sql,.js,.ts,.md');
          }}
        >
          <FileText size={20} color="#10b981" />
          <strong>Docs &amp; Code</strong>
          <span>PDF, DOCX, Python, C++</span>
        </button>
        <button type="button" className="m-tool-card" onClick={() => { onClose(); onPickAccept('*/*'); }}>
          <Paperclip size={20} color="#f59e0b" />
          <strong>Any File</strong>
          <span>Up to 25 MB upload</span>
        </button>
        <button type="button" className="m-tool-card" onClick={() => { onClose(); onOpenTool('diagram'); }}>
          <Sparkles size={20} color="#8b5cf6" />
          <strong>AI Diagram Studio</strong>
          <span>Generate schematics &amp; CAD</span>
        </button>
        <button type="button" className="m-tool-card" onClick={() => { onClose(); onOpenTool('calc'); }}>
          <Calculator size={20} color="var(--m-accent)" />
          <strong>Calculators</strong>
          <span>IS, IEC, IEEE, ASME</span>
        </button>
        {!isWorkMode && (
          <button type="button" className="m-tool-card" onClick={() => { onClose(); onOpenTool('exam'); }}>
            <GraduationCap size={20} color="#f59e0b" />
            <strong>Exam Prep</strong>
            <span>PYQs, Quiz, Flashcards</span>
          </button>
        )}
        <button type="button" className="m-tool-card" onClick={() => { onClose(); onOpenTool('logs'); }}>
          <FileCheck size={20} color="#14b8a6" />
          <strong>Audit Logs</strong>
          <span>Verified calc records</span>
        </button>
        <button type="button" className="m-tool-card" onClick={() => { onClose(); onSwitchDesktop(); }}>
          <Monitor size={20} color="var(--m-muted)" />
          <strong>Desktop Site</strong>
          <span>Open full desktop workspace</span>
        </button>
      </div>
    </SheetFrame>
  );
}

export function CalculatorsSheet({
  open,
  apiBase,
  user,
  activeDisciplineId,
  conversationId,
  onInsertIntoChat,
  onClose,
}) {
  const initialTab = ['civil', 'eee', 'ece', 'cse', 'mech'].includes(activeDisciplineId)
    ? activeDisciplineId
    : 'general';
  const [tab, setTab] = useState(initialTab);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [offlineUsed, setOfflineUsed] = useState(false);
  const [error, setError] = useState('');

  // Inputs aligned with backend/calculators.py & localCalculators.js
  const [beamType, setBeamType] = useState('ssb');
  const [beamLoadType, setBeamLoadType] = useState('udl');
  const [beamSpan, setBeamSpan] = useState('6');
  const [beamLoad, setBeamLoad] = useState('25');
  const [beamLoadPos, setBeamLoadPos] = useState('3');

  const [cablePower, setCablePower] = useState('45');
  const [cableVoltage, setCableVoltage] = useState('415');
  const [cableLength, setCableLength] = useState('85');
  const [cablePf, setCablePf] = useState('0.85');
  const [cableCond, setCableCond] = useState('aluminum');
  const [cableInsul, setCableInsul] = useState('xlpe');

  const [circMode, setCircMode] = useState('series_rlc');
  const [circR, setCircR] = useState('50');
  const [circL, setCircL] = useState('120');
  const [circC, setCircC] = useState('22');
  const [circF, setCircF] = useState('50');
  const [circV, setCircV] = useState('230');

  const [algoType, setAlgoType] = useState('bubble_sort');
  const [algoArray, setAlgoArray] = useState('64, 34, 25, 12, 22, 11, 90');

  const [stressForce, setStressForce] = useState('120');
  const [stressShape, setStressShape] = useState('circular');
  const [stressDim1, setStressDim1] = useState('28');
  const [stressDim2, setStressDim2] = useState('20');
  const [stressYield, setStressYield] = useState('250');

  const [unitCat, setUnitCat] = useState('force');
  const [unitVal, setUnitVal] = useState('10');
  const [unitFrom, setUnitFrom] = useState('kn');
  const [unitTo, setUnitTo] = useState('n');

  if (!open) return null;

  const runCalc = async () => {
    setLoading(true);
    setError('');
    setOfflineUsed(false);

    let endpoint = '';
    let payload = { user_id: user?.id, conversation_id: conversationId };

    if (tab === 'civil') {
      endpoint = '/api/calculators/beam-bending';
      payload = {
        ...payload,
        beam_type: beamType,
        load_type: beamLoadType,
        span_m: parseFloat(beamSpan),
        load_val: parseFloat(beamLoad),
        load_pos_m: parseFloat(beamLoadPos),
      };
    } else if (tab === 'eee') {
      endpoint = '/api/calculators/cable-sizing';
      payload = {
        ...payload,
        power_kw: parseFloat(cablePower),
        voltage_v: parseFloat(cableVoltage),
        length_m: parseFloat(cableLength),
        power_factor: parseFloat(cablePf),
        is_three_phase: true,
        conductor: cableCond,
        insulation: cableInsul,
      };
    } else if (tab === 'ece') {
      endpoint = '/api/calculators/circuit-analysis';
      payload = {
        ...payload,
        circuit_mode: circMode,
        resistance_ohms: parseFloat(circR),
        inductance_mh: parseFloat(circL),
        capacitance_uf: parseFloat(circC),
        frequency_hz: parseFloat(circF),
        voltage_v: parseFloat(circV),
      };
    } else if (tab === 'cse') {
      endpoint = '/api/calculators/algo-complexity';
      const nums = algoArray.split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => !Number.isNaN(n));
      payload = { ...payload, algorithm: algoType, raw_array: nums.length ? nums : [64, 34, 25, 12, 22] };
    } else if (tab === 'mech') {
      endpoint = '/api/calculators/stress-strain';
      payload = {
        ...payload,
        force_kn: parseFloat(stressForce),
        shape: stressShape,
        dim1_mm: parseFloat(stressDim1),
        dim2_mm: parseFloat(stressDim2),
        orig_length_m: 1,
        delta_l_mm: 0.5,
        yield_strength_mpa: parseFloat(stressYield),
      };
    } else {
      endpoint = '/api/calculators/unit-converter';
      payload = {
        ...payload,
        category: unitCat,
        value: parseFloat(unitVal),
        from_unit: unitFrom,
        to_unit: unitTo,
      };
    }

    try {
      const res = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeadersFromUser(user) },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.detail || 'Server calculator error');
      }
      const data = await res.json();
      setResult(data);
    } catch (remoteErr) {
      try {
        let localRes = null;
        if (tab === 'civil') localRes = calculateBeamBendingLocal(payload);
        else if (tab === 'eee') localRes = calculateCableSizingLocal(payload);
        else if (tab === 'ece') localRes = calculateCircuitAnalysisLocal(payload);
        else if (tab === 'cse') localRes = calculateAlgoComplexityLocal(payload);
        else if (tab === 'mech') localRes = calculateStressStrainLocal(payload);
        else localRes = calculateUnitConversionLocal(payload);
        setResult(localRes);
        setOfflineUsed(true);
      } catch (localErr) {
        setError(localErr?.message || remoteErr?.message || 'Calculation failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const insertSummary = () => {
    if (!result) return;
    let text = `[ENGINEERING CALCULATION: ${result.title}]\n`;
    if (result.standard_cited) text += `Standard: ${result.standard_cited}\n`;
    text += `Inputs: ${JSON.stringify(result.inputs)}\n`;
    text += `Results: ${JSON.stringify(result.results)}\n`;
    text += 'Please analyze these verified results and highlight engineering checks.';
    onInsertIntoChat(text);
    onClose();
  };

  return (
    <SheetFrame title="Engineering Calculators" onClose={onClose}>
      <div className="m-pill-scroll">
        {[
          ['civil', 'Civil • Beam'],
          ['eee', 'EEE • Cable'],
          ['ece', 'ECE • Circuit'],
          ['cse', 'CSE • Algo'],
          ['mech', 'Mech • Stress'],
          ['general', 'Units'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`m-pill ${tab === id ? 'active' : ''}`}
            onClick={() => { setTab(id); setResult(null); setError(''); }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'civil' && (
        <div className="m-calc-grid">
          <div className="m-field">
            <label>Support</label>
            <select className="m-select" value={beamType} onChange={(e) => setBeamType(e.target.value)}>
              <option value="ssb">Simply Supported</option>
              <option value="cantilever">Cantilever</option>
            </select>
          </div>
          <div className="m-field">
            <label>Load Type</label>
            <select className="m-select" value={beamLoadType} onChange={(e) => setBeamLoadType(e.target.value)}>
              <option value="udl">UDL (kN/m)</option>
              <option value="point">Point Load (kN)</option>
            </select>
          </div>
          <div className="m-field">
            <label>Span L (m)</label>
            <input type="number" inputMode="decimal" className="m-input" value={beamSpan} onChange={(e) => setBeamSpan(e.target.value)} />
          </div>
          <div className="m-field">
            <label>Load ({beamLoadType === 'udl' ? 'kN/m' : 'kN'})</label>
            <input type="number" inputMode="decimal" className="m-input" value={beamLoad} onChange={(e) => setBeamLoad(e.target.value)} />
          </div>
          {beamType === 'ssb' && beamLoadType === 'point' && (
            <div className="m-field" style={{ gridColumn: 'span 2' }}>
              <label>Distance a from Left Support (m)</label>
              <input type="number" inputMode="decimal" className="m-input" value={beamLoadPos} onChange={(e) => setBeamLoadPos(e.target.value)} />
            </div>
          )}
        </div>
      )}

      {tab === 'eee' && (
        <div className="m-calc-grid">
          <div className="m-field">
            <label>Power (kW)</label>
            <input type="number" inputMode="decimal" className="m-input" value={cablePower} onChange={(e) => setCablePower(e.target.value)} />
          </div>
          <div className="m-field">
            <label>Voltage (V)</label>
            <input type="number" inputMode="decimal" className="m-input" value={cableVoltage} onChange={(e) => setCableVoltage(e.target.value)} />
          </div>
          <div className="m-field">
            <label>Length (m)</label>
            <input type="number" inputMode="decimal" className="m-input" value={cableLength} onChange={(e) => setCableLength(e.target.value)} />
          </div>
          <div className="m-field">
            <label>Power Factor</label>
            <input type="number" step="0.01" inputMode="decimal" className="m-input" value={cablePf} onChange={(e) => setCablePf(e.target.value)} />
          </div>
          <div className="m-field">
            <label>Conductor</label>
            <select className="m-select" value={cableCond} onChange={(e) => setCableCond(e.target.value)}>
              <option value="aluminum">Aluminum</option>
              <option value="copper">Copper</option>
            </select>
          </div>
          <div className="m-field">
            <label>Insulation</label>
            <select className="m-select" value={cableInsul} onChange={(e) => setCableInsul(e.target.value)}>
              <option value="xlpe">XLPE (90C)</option>
              <option value="pvc">PVC (70C)</option>
            </select>
          </div>
        </div>
      )}

      {tab === 'ece' && (
        <div className="m-calc-grid">
          <div className="m-field" style={{ gridColumn: 'span 2' }}>
            <label>Circuit Mode</label>
            <select className="m-select" value={circMode} onChange={(e) => setCircMode(e.target.value)}>
              <option value="series_rlc">AC Series RLC</option>
              <option value="parallel_rlc">AC Parallel RLC</option>
              <option value="ohms_dc">DC Ohm&apos;s Law</option>
            </select>
          </div>
          <div className="m-field">
            <label>Resistance (Ohm)</label>
            <input type="number" inputMode="decimal" className="m-input" value={circR} onChange={(e) => setCircR(e.target.value)} />
          </div>
          <div className="m-field">
            <label>Voltage (V)</label>
            <input type="number" inputMode="decimal" className="m-input" value={circV} onChange={(e) => setCircV(e.target.value)} />
          </div>
          {circMode !== 'ohms_dc' && (
            <>
              <div className="m-field">
                <label>Inductance (mH)</label>
                <input type="number" inputMode="decimal" className="m-input" value={circL} onChange={(e) => setCircL(e.target.value)} />
              </div>
              <div className="m-field">
                <label>Capacitance (uF)</label>
                <input type="number" inputMode="decimal" className="m-input" value={circC} onChange={(e) => setCircC(e.target.value)} />
              </div>
              <div className="m-field" style={{ gridColumn: 'span 2' }}>
                <label>Frequency (Hz)</label>
                <input type="number" inputMode="decimal" className="m-input" value={circF} onChange={(e) => setCircF(e.target.value)} />
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'cse' && (
        <div className="m-calc-grid">
          <div className="m-field" style={{ gridColumn: 'span 2' }}>
            <label>Algorithm</label>
            <select className="m-select" value={algoType} onChange={(e) => setAlgoType(e.target.value)}>
              <option value="bubble_sort">Bubble Sort</option>
              <option value="selection_sort">Selection Sort</option>
              <option value="insertion_sort">Insertion Sort</option>
            </select>
          </div>
          <div className="m-field" style={{ gridColumn: 'span 2' }}>
            <label>Input Numbers (comma separated)</label>
            <input type="text" className="m-input" value={algoArray} onChange={(e) => setAlgoArray(e.target.value)} />
          </div>
        </div>
      )}

      {tab === 'mech' && (
        <div className="m-calc-grid">
          <div className="m-field">
            <label>Axial Force (kN)</label>
            <input type="number" inputMode="decimal" className="m-input" value={stressForce} onChange={(e) => setStressForce(e.target.value)} />
          </div>
          <div className="m-field">
            <label>Shape</label>
            <select className="m-select" value={stressShape} onChange={(e) => setStressShape(e.target.value)}>
              <option value="circular">Circular</option>
              <option value="rectangular">Rectangular</option>
            </select>
          </div>
          <div className="m-field">
            <label>{stressShape === 'circular' ? 'Diameter (mm)' : 'Width (mm)'}</label>
            <input type="number" inputMode="decimal" className="m-input" value={stressDim1} onChange={(e) => setStressDim1(e.target.value)} />
          </div>
          {stressShape === 'rectangular' && (
            <div className="m-field">
              <label>Thickness (mm)</label>
              <input type="number" inputMode="decimal" className="m-input" value={stressDim2} onChange={(e) => setStressDim2(e.target.value)} />
            </div>
          )}
          <div className="m-field" style={{ gridColumn: 'span 2' }}>
            <label>Yield Strength Sy (MPa)</label>
            <input type="number" inputMode="decimal" className="m-input" value={stressYield} onChange={(e) => setStressYield(e.target.value)} />
          </div>
        </div>
      )}

      {tab === 'general' && (
        <div className="m-calc-grid">
          <div className="m-field">
            <label>Category</label>
            <select
              className="m-select"
              value={unitCat}
              onChange={(e) => {
                const cat = e.target.value;
                setUnitCat(cat);
                if (cat === 'force') { setUnitFrom('kn'); setUnitTo('n'); }
                else if (cat === 'pressure') { setUnitFrom('mpa'); setUnitTo('bar'); }
                else if (cat === 'energy') { setUnitFrom('kwh'); setUnitTo('j'); }
                else if (cat === 'power') { setUnitFrom('kw'); setUnitTo('hp'); }
                else { setUnitFrom('m'); setUnitTo('ft'); }
              }}
            >
              <option value="force">Force</option>
              <option value="pressure">Pressure</option>
              <option value="energy">Energy</option>
              <option value="power">Power</option>
              <option value="length">Length</option>
            </select>
          </div>
          <div className="m-field">
            <label>Value</label>
            <input type="number" inputMode="decimal" className="m-input" value={unitVal} onChange={(e) => setUnitVal(e.target.value)} />
          </div>
          <div className="m-field">
            <label>From</label>
            <input type="text" className="m-input" value={unitFrom} onChange={(e) => setUnitFrom(e.target.value)} />
          </div>
          <div className="m-field">
            <label>To</label>
            <input type="text" className="m-input" value={unitTo} onChange={(e) => setUnitTo(e.target.value)} />
          </div>
        </div>
      )}

      <button type="button" className="m-primary-btn" onClick={runCalc} disabled={loading}>
        {loading ? <RefreshCw size={16} className="m-spinner" /> : <Calculator size={16} />}
        <span>{loading ? 'Calculating...' : 'Run Deterministic Calculation'}</span>
      </button>

      {error && (
        <div className="m-alert error">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="m-calc-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
            <strong style={{ fontSize: '0.92rem' }}>{result.title}</strong>
            {offlineUsed && <span className="m-branch-chip">Offline Formula</span>}
          </div>
          {result.standard_cited && (
            <div style={{ fontSize: '0.74rem', color: 'var(--m-accent)', fontWeight: 600 }}>{result.standard_cited}</div>
          )}
          <div>
            {Object.entries(result.results || {}).map(([k, v]) => (
              <div key={k} className="m-stat-row">
                <span style={{ color: 'var(--m-muted)', textTransform: 'capitalize' }}>{k.replace(/_/g, ' ')}</span>
                <strong style={{ textAlign: 'right' }}>
                  {Array.isArray(v) ? `${v.length} steps` : typeof v === 'object' ? JSON.stringify(v) : String(v)}
                </strong>
              </div>
            ))}
          </div>
          <button type="button" className="m-primary-btn" onClick={insertSummary}>
            <Send size={15} />
            <span>Insert Result into Chat</span>
          </button>
        </div>
      )}
    </SheetFrame>
  );
}

export function ExamPrepSheet({ open, apiBase, user, activeDiscipline, onInsertIntoChat, onClose }) {
  const [examTab, setExamTab] = useState('pyq');
  const [topic, setTopic] = useState('');
  const [loading, setLoading] = useState(false);
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');

  if (!open) return null;

  const generate = async () => {
    setLoading(true);
    setError('');
    setOutput('');
    try {
      const endpoint = examTab === 'pyq' ? '/api/exam/pyq' : examTab === 'quiz' ? '/api/exam/quiz' : '/api/exam/flashcards';
      const payload = examTab === 'pyq'
        ? { discipline: activeDiscipline.id, university: 'Technical University', semester: 5, subject: topic || activeDiscipline.name }
        : { discipline: activeDiscipline.id, topic: topic || activeDiscipline.name };

      const res = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeadersFromUser(user) },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || 'Exam tool error');
      setOutput(data.pyq_content || data.quiz_content || data.flashcards_content || '');
    } catch (err) {
      setError(err?.message || 'Could not generate exam material.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SheetFrame title={`Exam Prep • ${activeDiscipline.shortName}`} onClose={onClose}>
      <div className="m-pill-scroll">
        {[
          ['pyq', 'Previous Year Qs'],
          ['quiz', '5-Q Quiz'],
          ['flashcards', 'Formula Cards'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`m-pill ${examTab === id ? 'active' : ''}`}
            onClick={() => { setExamTab(id); setOutput(''); }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="m-field">
        <label>Topic / Subject / Module</label>
        <input
          type="text"
          className="m-input"
          placeholder={`e.g. ${activeDiscipline.shortName} Unit 1 or Shear Force`}
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
        />
      </div>

      <button type="button" className="m-primary-btn" onClick={generate} disabled={loading}>
        {loading ? <RefreshCw size={16} className="m-spinner" /> : <GraduationCap size={16} />}
        <span>{loading ? 'Generating...' : `Generate ${examTab.toUpperCase()}`}</span>
      </button>

      {error && (
        <div className="m-alert error">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {output && (
        <div className="m-calc-card">
          <div className="m-msg-bubble" style={{ width: '100%', padding: 0, border: 'none', background: 'transparent' }}>
            <ChatMessageMarkdown content={output} />
          </div>
          <button
            type="button"
            className="m-primary-btn"
            onClick={() => {
              onInsertIntoChat(`[EXAM PREP: ${examTab.toUpperCase()}]\n${output}`);
              onClose();
            }}
          >
            <Send size={15} />
            <span>Send to Chat</span>
          </button>
        </div>
      )}
    </SheetFrame>
  );
}

export function DiagramStudioSheet({
  open,
  apiBase,
  user,
  activeDiscipline,
  conversationId,
  onDiagramGenerated,
  onClose,
}) {
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState('schematic');
  const [aspect, setAspect] = useState('landscape');
  const [preset, setPreset] = useState('hd');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  if (!open) return null;

  const generate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError('');
    try {
      const [width, height] = IMAGE_SIZE_PRESETS[aspect]?.[preset] || [1408, 792];
      const res = await fetch(`${apiBase}/api/image/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeadersFromUser(user) },
        body: JSON.stringify({
          prompt: prompt.trim(),
          style,
          discipline: activeDiscipline.id,
          width,
          height,
          research_model: 'auto',
          conversation_id: conversationId,
          user_id: user?.id,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || 'Diagram generation failed.');
      setResult(data);
    } catch (err) {
      setError(err?.message || 'Failed to generate engineering diagram.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SheetFrame title="AI Engineering Diagram Studio" onClose={onClose}>
      <div className="m-field">
        <label>Schematic / Blueprint Prompt</label>
        <textarea
          className="m-modal-textarea"
          rows={3}
          placeholder="e.g. Series RLC circuit resonance diagram or RCC beam reinforcement detail"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
      </div>

      <div className="m-calc-grid">
        <div className="m-field">
          <label>Style</label>
          <select className="m-select" value={style} onChange={(e) => setStyle(e.target.value)}>
            <option value="schematic">Schematic / CAD</option>
            <option value="cad3d">3D CAD Render</option>
            <option value="circuit">Circuit Schematic</option>
            <option value="civil">Structural Drawing</option>
            <option value="flowchart">System Flowchart</option>
          </select>
        </div>
        <div className="m-field">
          <label>Aspect Ratio</label>
          <select className="m-select" value={aspect} onChange={(e) => setAspect(e.target.value)}>
            <option value="landscape">16:9 Landscape</option>
            <option value="square">1:1 Square</option>
            <option value="portrait">9:16 Portrait</option>
            <option value="cad">CAD Sheet</option>
          </select>
        </div>
      </div>

      <div className="m-pill-scroll">
        {['standard', 'hd', 'uhd'].map((p) => (
          <button key={p} type="button" className={`m-pill ${preset === p ? 'active' : ''}`} onClick={() => setPreset(p)}>
            {p === 'standard' ? 'Standard' : p === 'hd' ? 'HD' : 'Full HD'}
          </button>
        ))}
      </div>

      <button type="button" className="m-primary-btn" onClick={generate} disabled={loading || !prompt.trim()}>
        {loading ? <RefreshCw size={16} className="m-spinner" /> : <Sparkles size={16} />}
        <span>{loading ? 'Researching & Rendering...' : 'Generate Engineering Visual'}</span>
      </button>

      {error && (
        <div className="m-alert error">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="m-calc-card">
          <img
            src={resolveAttachmentUrl(result.image_url)}
            alt={result.prompt || 'Generated engineering diagram'}
            className="m-chat-image"
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <a
              href={resolveAttachmentUrl(result.image_url)}
              download={result.file_name || 'diagram.png'}
              target="_blank"
              rel="noreferrer"
              className="m-secondary-btn"
              style={{ textDecoration: 'none' }}
            >
              <Download size={15} /> PNG
            </a>
            <button
              type="button"
              className="m-primary-btn"
              onClick={() => {
                onDiagramGenerated(result);
                onClose();
              }}
            >
              <Send size={15} /> Add to Chat
            </button>
          </div>
        </div>
      )}
    </SheetFrame>
  );
}

export function AuditLogsSheet({ open, logs, loading, onClose }) {
  if (!open) return null;
  return (
    <SheetFrame title="Calculation Audit Logs" onClose={onClose}>
      {loading ? (
        <div style={{ textAlign: 'center', padding: 24, color: 'var(--m-muted)' }}>Loading audit logs...</div>
      ) : logs.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 24, color: 'var(--m-muted)', fontSize: '0.86rem' }}>
          No calculations logged yet. Run a calculator to create an immutable record.
        </div>
      ) : (
        logs.map((log) => (
          <div key={log.id} className="m-calc-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: '0.88rem' }}>{log.title}</strong>
              <span style={{ fontSize: '0.7rem', color: 'var(--m-subtle)' }}>{log.timestamp}</span>
            </div>
            {log.standard_cited && (
              <div style={{ fontSize: '0.72rem', color: 'var(--m-accent)', fontWeight: 600 }}>{log.standard_cited}</div>
            )}
            <div style={{ fontSize: '0.78rem', color: 'var(--m-muted)', wordBreak: 'break-word' }}>
              {JSON.stringify(log.results)}
            </div>
          </div>
        ))
      )}
    </SheetFrame>
  );
}

export function AccountDataSheet({
  open,
  apiBase,
  user,
  summary,
  onUserUpdated,
  onSwitchDesktop,
  onLogout,
  onClose,
}) {
  const [tab, setTab] = useState('profile');
  const [name, setName] = useState(user?.name || user?.username || '');
  const [semester, setSemester] = useState(String(user?.semester ?? 5));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const [exporting, setExporting] = useState(false);

  if (!open || !user) return null;
  const stats = summary?.stats || {};

  const saveProfile = async (e) => {
    e?.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch(`${apiBase}/api/user/account`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeadersFromUser(user) },
        body: JSON.stringify({
          user_id: user.id,
          name: name.trim(),
          semester: Number(semester) || 5,
          allow_model_improvement: user.allow_model_improvement !== false,
          save_calc_logs: user.save_calc_logs !== false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.detail || 'Save failed');
      onUserUpdated({ ...user, name: name.trim(), semester: Number(semester) || 5 });
      setNotice({ type: 'success', text: 'Profile updated.' });
    } catch (err) {
      setNotice({ type: 'error', text: err?.message || 'Could not save changes.' });
    } finally {
      setSaving(false);
    }
  };

  const exportData = async () => {
    setExporting(true);
    try {
      const res = await fetch(`${apiBase}/api/user/data/export/${user.id}`, {
        headers: { ...getAuthHeadersFromUser(user) },
      });
      if (!res.ok) throw new Error('Export failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `engibot-data-${user.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice({ type: 'success', text: 'JSON export downloaded.' });
    } catch (err) {
      setNotice({ type: 'error', text: err?.message || 'Export error.' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <SheetFrame title="Account & Your Data" onClose={onClose}>
      <div className="m-seg-tabs">
        <button type="button" className={`m-seg-tab ${tab === 'profile' ? 'active' : ''}`} onClick={() => setTab('profile')}>Profile</button>
        <button type="button" className={`m-seg-tab ${tab === 'data' ? 'active' : ''}`} onClick={() => setTab('data')}>Data</button>
        <button type="button" className={`m-seg-tab ${tab === 'device' ? 'active' : ''}`} onClick={() => setTab('device')}>Session</button>
      </div>

      {notice && (
        <div className={`m-alert ${notice.type}`}>
          <span>{notice.text}</span>
        </div>
      )}

      {tab === 'profile' && (
        <form onSubmit={saveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
          <div className="m-field">
            <label>Display Name</label>
            <input type="text" className="m-input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="m-field">
            <label>Semester (1–8)</label>
            <input type="number" min="1" max="8" className="m-input" value={semester} onChange={(e) => setSemester(e.target.value)} />
          </div>
          <button type="submit" className="m-primary-btn" disabled={saving}>
            {saving ? 'Saving...' : 'Save Profile'}
          </button>
        </form>
      )}

      {tab === 'data' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="m-calc-card">
            <div className="m-stat-row"><span>Chats Saved</span><strong>{stats.conversations_count ?? '—'}</strong></div>
            <div className="m-stat-row"><span>Messages</span><strong>{stats.messages_count ?? '—'}</strong></div>
            <div className="m-stat-row"><span>Files</span><strong>{stats.attachments_count ?? 0} ({formatFileSize(stats.attachment_bytes ?? 0) || '0 B'})</strong></div>
            <div className="m-stat-row"><span>Audit Logs</span><strong>{stats.calculation_logs_count ?? '—'}</strong></div>
          </div>
          <button type="button" className="m-primary-btn" onClick={exportData} disabled={exporting}>
            <Download size={15} />
            <span>{exporting ? 'Preparing JSON...' : 'Export My Data (JSON)'}</span>
          </button>
        </div>
      )}

      {tab === 'device' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="m-calc-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem' }}>
              <Shield size={16} color="var(--m-accent)" />
              <span>Signed in as <strong>{user.email || user.username}</strong></span>
            </div>
          </div>
          <button type="button" className="m-secondary-btn" onClick={onSwitchDesktop}>
            <Monitor size={15} /> Switch to Desktop Website
          </button>
          <button type="button" className="m-secondary-btn" style={{ color: 'var(--m-danger)' }} onClick={onLogout}>
            <LogOut size={15} /> Sign Out
          </button>
        </div>
      )}
    </SheetFrame>
  );
}

export function ImageLightbox({ image, onClose }) {
  if (!image?.url) return null;
  return (
    <div className="m-lightbox" onClick={onClose}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <span style={{ color: '#f8fafc', fontSize: '0.84rem', fontWeight: 600 }}>{image.name || 'Preview'}</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <a
            href={image.url}
            download={image.name || 'engibot-image.png'}
            target="_blank"
            rel="noreferrer"
            className="m-mini-btn"
            style={{ textDecoration: 'none' }}
            onClick={(e) => e.stopPropagation()}
          >
            <Download size={14} /> Save
          </a>
          <button type="button" className="m-icon-btn" onClick={onClose} aria-label="Close preview">
            <X size={18} />
          </button>
        </div>
      </div>
      <img src={image.url} alt={image.name || 'Attachment'} className="m-lightbox-img" onClick={(e) => e.stopPropagation()} />
    </div>
  );
}
