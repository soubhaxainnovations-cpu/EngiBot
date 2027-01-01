import {
  Bot,
  Cpu,
  FileText,
  Globe,
  HardHat,
  Layers,
  MessageSquare,
  Radio,
  Server,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react';

export const IMAGE_SIZE_PRESETS = {
  square: { standard: [768, 768], hd: [1080, 1080], uhd: [1440, 1440] },
  landscape: { standard: [1024, 576], hd: [1408, 792], uhd: [1920, 1080] },
  portrait: { standard: [576, 1024], hd: [792, 1408], uhd: [1080, 1920] },
  cad: { standard: [1200, 800], hd: [1400, 900], uhd: [1920, 1200] },
};

export const formatFileSize = (bytes) => {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const MODEL_OPTIONS = [
  {
    id: 'auto',
    name: 'Auto (Smart Route)',
    shortName: 'Auto Route',
    subtitle: 'Intelligent multi-model cascade',
    icon: Sparkles,
    color: '#a855f7',
    badge: 'Recommended',
    badgeClass: 'badge-auto',
    description: 'Auto-detects problem type. Routes calculations to Groq 120B and deep proofs to Qwen 27B / Nemotron.',
  },
  {
    id: 'groq',
    name: 'Groq 120B Flagship',
    shortName: 'Groq 120B',
    subtitle: 'Flagship • openai/gpt-oss-120b',
    icon: Zap,
    color: '#f59e0b',
    badge: '120B Ultra-Fast',
    badgeClass: 'badge-groq',
    description: '120-Billion parameter engine. Sub-second speed, best for rapid calculations, formulas & code.',
  },
  {
    id: 'qwen',
    name: 'Qwen 3.8 27B Deep Reasoning',
    shortName: 'Qwen 3.8 27B',
    subtitle: 'Groq Engine • qwen/qwen3.8-27b',
    icon: Cpu,
    color: '#ec4899',
    badge: 'Deep Math & Logic',
    badgeClass: 'badge-qwen',
    description: 'Latest Qwen 3.8 27B engine for mathematical, algorithmic, and structural derivations.',
  },
  {
    id: 'gemma',
    name: 'Google Gemma 4 (Edge Core)',
    shortName: 'Gemma Edge',
    subtitle: 'AI Edge Gallery • Gemma 4 / 3 API',
    icon: Layers,
    color: '#0ea5e9',
    badge: 'Edge Gallery Core',
    badgeClass: 'badge-gemma',
    description: 'Cloud API bridge for Google AI Edge Gallery Gemma 4 / 3 models — aligned with offline .litertlm exports across Web & Mobile.',
  },
  {
    id: 'nemotron-omni',
    name: 'Nemotron 30B Omni Reasoning',
    shortName: 'Nemotron 30B',
    subtitle: 'OpenRouter • Chain-of-Thought',
    icon: Cpu,
    color: '#06b6d4',
    badge: 'Step-by-Step Logic',
    badgeClass: 'badge-omni',
    description: 'Active free chain-of-thought logic engine. Great for circuit theory, proofs & analysis.',
  },
  {
    id: 'nemotron-ultra',
    name: 'Nemotron 550B Ultra',
    shortName: 'Nemotron 550B',
    subtitle: 'OpenRouter • 550-Billion Scale',
    icon: Bot,
    color: '#10b981',
    badge: '550B Flagship',
    badgeClass: 'badge-ultra',
    description: 'Massive 550-Billion parameter open-weights model for comprehensive engineering textbooks & systems.',
  },
  {
    id: 'cohere-code',
    name: 'GLM 5.3 & Nemotron Code',
    shortName: 'Code Engine',
    subtitle: 'OpenRouter • z-ai/glm-5.3:free + Ultra',
    icon: FileText,
    color: '#8b5cf6',
    badge: 'Algorithms & Code',
    badgeClass: 'badge-cohere',
    description: 'High-accuracy free coding & algorithm engine with Nemotron Ultra & Qwen fallback for Python, C++, Java, Verilog, and SQL.',
  },
  {
    id: 'openrouter',
    name: 'Nemotron 3.5 Cloud',
    shortName: 'Nemotron 3.5',
    subtitle: 'OpenRouter • Super VL / Ultra 550B',
    icon: Globe,
    color: '#3b82f6',
    badge: 'Cloud Throughput',
    badgeClass: 'badge-openrouter',
    description: 'Latest Nemotron 3.5 Super VL & Ultra 550B cloud models for multimodal & conceptual engineering Q&A.',
  },
  {
    id: 'ollama',
    name: 'EngiBot Custom (Local Ollama)',
    shortName: 'Custom Local',
    subtitle: 'Ollama • Fine-Tuned .gguf',
    icon: Server,
    color: '#14b8a6',
    badge: 'Custom Trained',
    badgeClass: 'badge-ultra',
    description: 'Runs your locally trained engibot-model (.gguf) via Ollama with automatic cloud fallback if offline.',
  },
];

export const DISCIPLINES = [
  {
    id: 'general',
    name: 'General Engineering',
    shortName: 'General',
    icon: MessageSquare,
    desc: 'First-year Math, Physics, Chemistry, Mechanics & Graphics',
    prompt: 'You are an expert engineering assistant.',
    bgUrl: 'https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?q=80&w=2070&auto=format&fit=crop',
  },
  {
    id: 'cse',
    name: 'Computer Science (CSE)',
    shortName: 'CSE',
    icon: Cpu,
    desc: 'Programming, Data Structures, Algorithms, Web/Cloud, DBMS, OS & AI/ML',
    prompt: 'You are an expert Computer Science Engineer. Help with programming, algorithms, system design, and software engineering.',
    bgUrl: 'https://images.unsplash.com/photo-1542831371-29b0f74f9713?q=80&w=2070&auto=format&fit=crop',
  },
  {
    id: 'civil',
    name: 'Civil Engineering',
    shortName: 'Civil',
    icon: HardHat,
    desc: 'Structures, RCC, Concrete, Soil Mechanics, Surveying & IS 456',
    prompt: 'You are an expert Civil Engineer. Help with structural design, construction materials, fluid mechanics, and surveying.',
    bgUrl: 'https://images.unsplash.com/photo-1590486803833-1c5dc8ddd4c8?q=80&w=2070&auto=format&fit=crop',
  },
  {
    id: 'ece',
    name: 'Electronics (ECE)',
    shortName: 'ECE',
    icon: Radio,
    desc: 'Circuits, VLSI, Embedded Systems, Microprocessors, Signals & Antennas',
    prompt: 'You are an expert Electronics and Communication Engineer. Help with circuits, signals & systems, microprocessors, and communication theory.',
    bgUrl: 'https://images.unsplash.com/photo-1518770660439-4636190af475?q=80&w=2070&auto=format&fit=crop',
  },
  {
    id: 'eee',
    name: 'Electrical (EEE)',
    shortName: 'EEE',
    icon: Zap,
    desc: 'Power Systems, Machines, Control Systems, Cable Sizing & IS 7098',
    prompt: 'You are an expert Electrical Engineer. Help with power systems, electrical machines, control systems, and power electronics.',
    bgUrl: 'https://images.unsplash.com/photo-1473341304170-971dccb5ac1e?q=80&w=2070&auto=format&fit=crop',
  },
  {
    id: 'mech',
    name: 'Mechanical (Mech)',
    shortName: 'Mechanical',
    icon: Wrench,
    desc: 'Thermodynamics, Strength of Materials, Design, Manufacturing & ASME',
    prompt: 'You are an expert Mechanical Engineer. Help with thermodynamics, solid mechanics, manufacturing, and machine design.',
    bgUrl: 'https://images.unsplash.com/photo-1581092334651-ddf26d9a09d0?q=80&w=2070&auto=format&fit=crop',
  },
];

export const BRANCH_QUICK_PROMPTS = {
  general: [
    'Solve the eigenvalues and eigenvectors of a 2x2 matrix step-by-step',
    'Explain dimensional analysis and Buckingham Pi theorem with an example',
    'Derive Bernoulli’s equation and state its assumptions',
  ],
  cse: [
    'Write and analyze Dijkstra’s shortest path algorithm with time complexity',
    'Explain acid properties, B+ tree indexing, and normalization up to BCNF',
    'Compare REST vs WebSockets vs Server-Sent Events for real-time apps',
  ],
  civil: [
    'Design steps for a singly reinforced beam per IS 456:2000 Limit State',
    'Explain Terzaghi bearing capacity theory and shear failure modes in soil',
    'Compare M25 concrete nominal mix vs design mix and water-cement ratio',
  ],
  ece: [
    'Analyze a Series RLC circuit at resonance and derive Q-factor and bandwidth',
    'Explain CMOS inverter VTC curve, noise margins, and dynamic power dissipation',
    'Compare Nyquist sampling theorem, aliasing, and anti-aliasing filters',
  ],
  eee: [
    'Explain 3-phase induction motor torque-slip characteristics and starting methods',
    'Calculate fault current and per-unit reactance in a power transmission bus',
    'Compare XLPE vs PVC insulated armored cables per IS 7098 voltage drop limits',
  ],
  mech: [
    'Derive efficiency of an Otto vs Diesel air-standard cycle with P-V diagram',
    'Explain Mohr’s circle for 2D principal stress and maximum shear stress',
    'Compare Rankine cycle reheat and regeneration improvements in power plants',
  ],
};

export const API_BASE = import.meta.env.VITE_API_URL || (
  typeof window !== 'undefined' && (
    import.meta.env.DEV ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
  )
    ? ''
    : 'https://engibot-n8e6.onrender.com'
);

export const resolveAttachmentUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
};

export const getAuthHeadersFromUser = (user) => {
  return user?.token ? { Authorization: `Bearer ${user.token}` } : {};
};

export const enforceHttpsIfNeeded = () => {
  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'http:' &&
    !['localhost', '127.0.0.1'].includes(window.location.hostname)
  ) {
    window.location.replace(`https://${window.location.host}${window.location.pathname}${window.location.search}`);
    return true;
  }
  return false;
};
