import { Platform } from 'react-native';

export const DEFAULT_API_URL = 'https://engibot-n8e6.onrender.com';
export const DEFAULT_WEB_URL = 'https://engibot.pages.dev';
export const MOBILE_DEEP_LINK_SCHEME = 'engibot';
export const LOCAL_WIFI_URL = 'http://192.168.1.35:8000';
export const EMULATOR_API_URL = 'http://10.0.2.2:8000';
export const LOCALHOST_API_URL = 'http://127.0.0.1:8000';

export const MONO_FONT = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

export const MODEL_OPTIONS = [
  {
    id: 'auto',
    name: 'Auto (Smart Route)',
    shortName: 'Auto Route',
    subtitle: 'Intelligent multi-model cascade',
    badge: '✨ Recommended',
    color: '#a855f7',
    icon: 'sparkles',
    desc: 'Auto-detects problem type. Routes calculations to Groq 120B and deep proofs to Qwen / Nemotron.',
  },
  {
    id: 'groq',
    name: 'Groq 120B Flagship',
    shortName: 'Groq 120B',
    subtitle: 'Flagship • openai/gpt-oss-120b',
    badge: '⚡ 120B Ultra-Fast',
    color: '#f59e0b',
    icon: 'flash',
    desc: '120-Billion parameter engine. Sub-second speed, best for rapid calculations, formulas & code.',
  },
  {
    id: 'qwen',
    name: 'Qwen 3.8 27B Reasoning',
    shortName: 'Qwen 3.8 27B',
    subtitle: 'Groq Engine • qwen/qwen3.8-27b',
    badge: '🧠 Deep Math & Logic',
    color: '#ec4899',
    icon: 'hardware-chip',
    desc: 'Latest Qwen 3.8 27B mathematical, algorithmic, and structural derivation model.',
  },
  {
    id: 'gemma',
    name: 'Google Gemma 4 (Edge Core)',
    shortName: 'Gemma Edge',
    subtitle: 'AI Edge Gallery • Gemma 4 / 3 API',
    badge: '📱 Edge Gallery Core',
    color: '#0ea5e9',
    icon: 'layers',
    desc: 'Cloud API bridge for Google AI Edge Gallery Gemma 4 / 3 models — matches your offline .litertlm edge exports.',
  },
  {
    id: 'nemotron-omni',
    name: 'Nemotron 30B Omni Reasoning',
    shortName: 'Nemotron 30B',
    subtitle: 'OpenRouter • Chain-of-Thought',
    badge: '🔬 Step-by-Step Logic',
    color: '#06b6d4',
    icon: 'git-network',
    desc: 'Chain-of-thought logic engine. Great for circuit theory, proofs & analysis.',
  },
  {
    id: 'nemotron-ultra',
    name: 'Nemotron 550B Ultra',
    shortName: 'Nemotron 550B',
    subtitle: 'OpenRouter • Large Scale Reasoning',
    badge: '🏛️ Flagship Scale',
    color: '#10b981',
    icon: 'planet',
    desc: 'Large open-weights model for comprehensive engineering textbooks & systems.',
  },
  {
    id: 'cohere-code',
    name: 'Meta Muse Ember 1.1 Code',
    shortName: 'Muse Code',
    subtitle: 'OpenRouter • meta/muse-ember-1.1:free',
    badge: '💻 Algorithms & Code',
    color: '#8b5cf6',
    icon: 'code-slash',
    desc: '1M-context free coding & agentic engine for Python, C++, Java, MATLAB, Verilog, and SQL.',
  },
  {
    id: 'openrouter',
    name: 'Nemotron 3.5 Cloud',
    shortName: 'Nemotron 3.5',
    subtitle: 'OpenRouter • Lightning / Super VL',
    badge: '🌐 Cloud Throughput',
    color: '#3b82f6',
    icon: 'globe',
    desc: 'Latest Nemotron 3.5 Lightning & Super VL cloud backup for explanations & Q&A.',
  },
  {
    id: 'ollama',
    name: 'EngiBot Custom (Local Ollama)',
    shortName: 'Custom Local',
    subtitle: 'Ollama • Fine-Tuned .gguf',
    badge: '🛠️ Custom Trained',
    color: '#14b8a6',
    icon: 'server',
    desc: 'Runs your locally trained engibot-model (.gguf) via Ollama with cloud fallback.',
  },
];

export const DISCIPLINES = [
  {
    id: 'general',
    name: 'General Engineering',
    short: 'General',
    icon: 'chatbubbles-outline',
    color: '#6366f1',
    prompt: 'You are an expert engineering assistant.',
  },
  {
    id: 'cse',
    name: 'Computer Science (CSE)',
    short: 'CSE',
    icon: 'hardware-chip-outline',
    color: '#3b82f6',
    prompt: 'You are an expert Computer Science Engineer. Help with programming, algorithms, system design, and software engineering.',
  },
  {
    id: 'civil',
    name: 'Civil Engineering',
    short: 'Civil',
    icon: 'construct-outline',
    color: '#f59e0b',
    prompt: 'You are an expert Civil Engineer. Help with structural design, construction materials, fluid mechanics, and surveying.',
  },
  {
    id: 'ece',
    name: 'Electronics (ECE)',
    short: 'ECE',
    icon: 'radio-outline',
    color: '#ec4899',
    prompt: 'You are an expert Electronics and Communication Engineer. Help with circuits, signals & systems, microprocessors, and communication theory.',
  },
  {
    id: 'eee',
    name: 'Electrical (EEE)',
    short: 'EEE',
    icon: 'flash-outline',
    color: '#eab308',
    prompt: 'You are an expert Electrical Engineer. Help with power systems, electrical machines, control systems, and power electronics.',
  },
  {
    id: 'mech',
    name: 'Mechanical (Mech)',
    short: 'Mech',
    icon: 'settings-outline',
    color: '#10b981',
    prompt: 'You are an expert Mechanical Engineer. Help with thermodynamics, solid mechanics, manufacturing, and machine design.',
  },
];

export const LANGUAGES = [
  { id: 'en', short: 'EN', name: 'English' },
  { id: 'hi', short: 'HI', name: 'हिंदी' },
  { id: 'od', short: 'OD', name: 'ଓଡ଼ିଆ' },
  { id: 'te', short: 'TE', name: 'తెలుగు' },
];

export const SUGGESTIONS = [
  {
    id: '1',
    title: 'Cantilever Beam Bending',
    desc: 'Max moment, shear & critical section (IS 456)',
    branch: 'civil',
    prompt: 'Calculate the maximum bending moment and shear force for a 4m cantilever steel beam with a 25 kN point load at the free end.',
  },
  {
    id: '2',
    title: '3-Phase Motor Cable Sizing',
    desc: 'IS 7098 / IEC 60364 ampacity & voltage drop',
    branch: 'eee',
    prompt: 'Calculate cable size for a 3-phase 415V 45 kW motor with 0.85 power factor, 120m run length, allowing max 3% voltage drop.',
  },
  {
    id: '3',
    title: 'B-Tree & Sorting Complexity',
    desc: 'Algorithm analysis, split steps & Big-O bounds',
    branch: 'cse',
    prompt: 'Explain the algorithm and time complexity for inserting a key into a B-Tree of order m with split logic and trace an example.',
  },
  {
    id: '4',
    title: 'Series RLC Resonance',
    desc: 'Impedance, phase angle, Q-factor & frequency',
    branch: 'ece',
    prompt: 'Find resonant frequency, inductive reactance, quality factor Q, and RMS current for a series RLC circuit with R=50 ohm, L=100 mH, C=10 uF at 230V 50Hz.',
  },
  {
    id: '5',
    title: 'Tensile Stress & Safety Factor',
    desc: 'ASME axial load evaluation & FOS check',
    branch: 'mech',
    prompt: 'Compute tensile stress and factor of safety for a 20mm diameter rod carrying an 80 kN axial tensile load with 250 MPa yield strength.',
  },
  {
    id: '6',
    title: 'SI Unit & Dimensional Check',
    desc: 'Pressure, force & energy engineering conversion',
    branch: 'general',
    prompt: 'Explain the dimensional analysis and engineering conversion between bar, MPa, psi, and atm with practical pressure vessel examples.',
  },
];

export const DIAGRAM_STYLES = [
  { id: 'schematic', label: 'Schematic' },
  { id: 'cad3d', label: '3D CAD' },
  { id: 'circuit', label: 'Circuit' },
  { id: 'civil', label: 'Structural' },
  { id: 'flowchart', label: 'Flowchart' },
  { id: 'concept', label: 'Concept' },
];

export const UNIT_CONVERTER_TABLES = {
  pressure: ['pa', 'kpa', 'mpa', 'gpa', 'bar', 'psi', 'n/mm2', 'kgf/cm2', 'atm'],
  force: ['n', 'kn', 'mn', 'lbf', 'kgf', 'dyne'],
  energy: ['j', 'kj', 'mj', 'kwh', 'cal', 'kcal', 'btu', 'ev'],
  power: ['w', 'kw', 'mw', 'hp', 'btu/hr'],
  length: ['m', 'mm', 'cm', 'km', 'in', 'ft', 'yd', 'mile'],
};

export const getPalette = (isDark) => ({
  // Aligned cleanly with Web theme tokens (src/index.css & src/App.css)
  bg: isDark ? '#0f172a' : '#f8fafc',
  surface: isDark ? '#1e293b' : '#ffffff',
  surfaceAlt: isDark ? '#162032' : '#f1f5f9',
  surfaceElevated: isDark ? '#243247' : '#ffffff',
  border: isDark ? '#334155' : '#e2e8f0',
  text: isDark ? '#f8fafc' : '#0f172a',
  textSecondary: isDark ? '#cbd5e1' : '#475569',
  textMuted: isDark ? '#94a3b8' : '#64748b',
  primary: '#3b82f6',
  primaryText: '#ffffff',
  accent: isDark ? '#60a5fa' : '#3b82f6',
  accentSecondary: '#8b5cf6',
  accentSoft: isDark ? 'rgba(59, 130, 246, 0.18)' : 'rgba(59, 130, 246, 0.12)',
  accentBorder: isDark ? 'rgba(96, 165, 250, 0.4)' : 'rgba(59, 130, 246, 0.35)',
  workBg: isDark ? 'rgba(245, 158, 11, 0.18)' : 'rgba(245, 158, 11, 0.15)',
  workText: isDark ? '#fbbf24' : '#d97706',
  workBorder: isDark ? 'rgba(245, 158, 11, 0.42)' : 'rgba(245, 158, 11, 0.4)',
  userBubble: isDark ? '#2563eb' : '#3b82f6',
  userBubbleText: '#ffffff',
  success: isDark ? '#34d399' : '#10b981',
  successSoft: isDark ? 'rgba(16, 185, 129, 0.18)' : 'rgba(16, 185, 129, 0.12)',
  warning: isDark ? '#fbbf24' : '#f59e0b',
  warningSoft: isDark ? 'rgba(245, 158, 11, 0.18)' : 'rgba(245, 158, 11, 0.15)',
  danger: isDark ? '#f87171' : '#ef4444',
  dangerSoft: isDark ? 'rgba(239, 68, 68, 0.18)' : 'rgba(239, 68, 68, 0.12)',
});

export const resolveAttachmentUrl = (apiUrl, url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const base = String(apiUrl || DEFAULT_API_URL).replace(/\/$/, '');
  return url.startsWith('/') ? `${base}${url}` : `${base}/${url}`;
};
