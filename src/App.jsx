import { useState, useRef, useEffect } from 'react'
import {
  Bot, User, Send, Key,
  Cpu, HardHat, Radio, Zap, Wrench, MessageSquare, LogOut,
  Mail, ShieldCheck, ArrowRight, ArrowLeft, RefreshCw, AlertCircle, CheckCircle2, Edit3, Sparkles, UserPlus,
  Plus, Trash2, Check, X, Layers, ChevronDown, Globe, Calendar,
  Paperclip, Mic, MicOff, Volume2, VolumeX, FileText, Image, Video, Download,
  BookOpen, Briefcase, Calculator, GraduationCap, FileCheck, Award,
  Shield, BarChart3, Users, Search, Power, Clock, TrendingUp, Lock,
  SlidersHorizontal, CreditCard, Server, QrCode, Copy, ThumbsUp, ThumbsDown, AlertTriangle, Square,
  Smartphone, ExternalLink, Menu, AudioLines
} from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import ChatMessageMarkdown from './components/ChatMessageMarkdown'
import VoiceConversationModal from './components/VoiceConversationModal'
import {
  collectSpeechTranscript,
  formatTextForSpeech,
  formatVoiceCaption,
  mergeTranscriptWithBase,
  pickPreferredVoice,
  resolveRecognitionLanguage,
  splitSpeechChunks,
} from './shared/voiceAssistant'
import './App.css'

const IMAGE_SIZE_PRESETS = {
  square: { standard: [768, 768], hd: [1080, 1080], uhd: [1440, 1440] },
  landscape: { standard: [1024, 576], hd: [1408, 792], uhd: [1920, 1080] },
  portrait: { standard: [576, 1024], hd: [792, 1408], uhd: [1080, 1920] },
  cad: { standard: [1200, 800], hd: [1400, 900], uhd: [1920, 1200] },
}

const formatFileSize = (bytes) => {
  if (!bytes && bytes !== 0) return ''
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

const MODEL_OPTIONS = [
  {
    id: 'auto',
    name: 'Auto (Smart Route)',
    shortName: 'Auto Route',
    subtitle: 'Intelligent multi-model cascade',
    icon: Sparkles,
    color: '#a855f7',
    badge: '✨ Recommended',
    badgeClass: 'badge-auto',
    description: 'Auto-detects problem type. Routes calculations to Groq 120B and deep proofs to Qwen 27B / Nemotron.'
  },
  {
    id: 'groq',
    name: 'Groq 120B Flagship',
    shortName: 'Groq 120B',
    subtitle: 'Flagship • openai/gpt-oss-120b',
    icon: Zap,
    color: '#f59e0b',
    badge: '⚡ 120B Ultra-Fast',
    badgeClass: 'badge-groq',
    description: '120-Billion parameter engine. Sub-second speed, best for rapid calculations, formulas & code.'
  },
  {
    id: 'qwen',
    name: 'Qwen 3.8 27B Deep Reasoning',
    shortName: 'Qwen 3.8 27B',
    subtitle: 'Groq Engine • qwen/qwen3.8-27b',
    icon: Cpu,
    color: '#ec4899',
    badge: '🧠 Deep Math & Logic',
    badgeClass: 'badge-qwen',
    description: 'Latest Qwen 3.8 27B engine for mathematical, algorithmic, and structural derivations.'
  },
  {
    id: 'gemma',
    name: 'Google Gemma 4 (Edge Core)',
    shortName: 'Gemma Edge',
    subtitle: 'AI Edge Gallery • Gemma 4 / 3 API',
    icon: Layers,
    color: '#0ea5e9',
    badge: '📱 Edge Gallery Core',
    badgeClass: 'badge-gemma',
    description: 'Cloud API bridge for Google AI Edge Gallery Gemma 4 / 3 models — aligned with offline .litertlm exports across Web & Mobile.'
  },
  {
    id: 'nemotron-omni',
    name: 'Nemotron 30B Omni Reasoning',
    shortName: 'Nemotron 30B',
    subtitle: 'OpenRouter • Chain-of-Thought',
    icon: Cpu,
    color: '#06b6d4',
    badge: '🔬 Step-by-Step Logic',
    badgeClass: 'badge-omni',
    description: 'Active free chain-of-thought logic engine. Great for circuit theory, proofs & analysis.'
  },
  {
    id: 'nemotron-ultra',
    name: 'Nemotron 550B Ultra',
    shortName: 'Nemotron 550B',
    subtitle: 'OpenRouter • 550-Billion Scale',
    icon: Bot,
    color: '#10b981',
    badge: '🏛️ 550B Flagship',
    badgeClass: 'badge-ultra',
    description: 'Massive 550-Billion parameter open-weights model for comprehensive engineering textbooks & systems.'
  },
  {
    id: 'cohere-code',
    name: 'Meta Muse Ember 1.1 Code',
    shortName: 'Muse Code',
    subtitle: 'OpenRouter • meta/muse-ember-1.1:free',
    icon: FileText,
    color: '#8b5cf6',
    badge: '💻 Algorithms & Code',
    badgeClass: 'badge-cohere',
    description: '1M-context free coding & agentic engine for Python, C++, Java, MATLAB, Verilog, and SQL.'
  },
  {
    id: 'openrouter',
    name: 'Nemotron 3.5 Cloud',
    shortName: 'Nemotron 3.5',
    subtitle: 'OpenRouter • Lightning / Super VL',
    icon: Globe,
    color: '#3b82f6',
    badge: '🌐 Cloud Throughput',
    badgeClass: 'badge-openrouter',
    description: 'Latest Nemotron 3.5 Lightning & Super VL cloud models for conceptual explanations & Q&A.'
  },
  {
    id: 'ollama',
    name: 'EngiBot Custom (Local Ollama)',
    shortName: 'Custom Local',
    subtitle: 'Ollama • Fine-Tuned .gguf',
    icon: Server,
    color: '#14b8a6',
    badge: '🛠️ Custom Trained',
    badgeClass: 'badge-ultra',
    description: 'Runs your locally trained engibot-model (.gguf) via Ollama with automatic cloud fallback if offline.'
  }
]

const DISCIPLINES = [
  { id: 'general', name: 'General Engineering', icon: MessageSquare, desc: 'First-year Math, Physics, Chemistry, Mechanics & Graphics', prompt: 'You are an expert engineering assistant.', bgUrl: 'https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?q=80&w=2070&auto=format&fit=crop' },
  { id: 'cse', name: 'Computer Science (CSE)', icon: Cpu, desc: 'Programming, Data Structures, Algorithms, Web/Cloud, DBMS, OS & AI/ML', prompt: 'You are an expert Computer Science Engineer. Help with programming, algorithms, system design, and software engineering.', bgUrl: 'https://images.unsplash.com/photo-1542831371-29b0f74f9713?q=80&w=2070&auto=format&fit=crop' },
  { id: 'civil', name: 'Civil Engineering', icon: HardHat, desc: 'Structures, RCC, Concrete, Soil Mechanics, Surveying & IS 456', prompt: 'You are an expert Civil Engineer. Help with structural design, construction materials, fluid mechanics, and surveying.', bgUrl: 'https://images.unsplash.com/photo-1590486803833-1c5dc8ddd4c8?q=80&w=2070&auto=format&fit=crop' },
  { id: 'ece', name: 'Electronics (ECE)', icon: Radio, desc: 'Circuits, VLSI, Embedded Systems, Microprocessors, Signals & Antennas', prompt: 'You are an expert Electronics and Communication Engineer. Help with circuits, signals & systems, microprocessors, and communication theory.', bgUrl: 'https://images.unsplash.com/photo-1518770660439-4636190af475?q=80&w=2070&auto=format&fit=crop' },
  { id: 'eee', name: 'Electrical (EEE)', icon: Zap, desc: 'Power Systems, Machines, Control Systems, Cable Sizing & IS 7098', prompt: 'You are an expert Electrical Engineer. Help with power systems, electrical machines, control systems, and power electronics.', bgUrl: 'https://images.unsplash.com/photo-1473341304170-971dccb5ac1e?q=80&w=2070&auto=format&fit=crop' },
  { id: 'mech', name: 'Mechanical (Mech)', icon: Wrench, desc: 'Thermodynamics, Strength of Materials, Design, Manufacturing & ASME', prompt: 'You are an expert Mechanical Engineer. Help with thermodynamics, solid mechanics, manufacturing, and machine design.', bgUrl: 'https://images.unsplash.com/photo-1581092334651-ddf26d9a09d0?q=80&w=2070&auto=format&fit=crop' },
]

const getBackgroundStyle = (bgUrl) => ({
  backgroundImage: `linear-gradient(rgba(255, 255, 255, 0.85), rgba(255, 255, 255, 0.92)), url(${bgUrl})`,
  backgroundSize: 'cover',
  backgroundPosition: 'center',
  backgroundRepeat: 'no-repeat',
  transition: 'background-image 0.5s ease-in-out'
});

const API_BASE = import.meta.env.VITE_API_URL || (
  typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? ''
    : 'https://engibot-n8e6.onrender.com'
);

const resolveAttachmentUrl = (url) => {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
};

// Enforce HTTPS when served on a non-localhost HTTP origin
if (
  typeof window !== 'undefined' &&
  window.location.protocol === 'http:' &&
  !['localhost', '127.0.0.1'].includes(window.location.hostname)
) {
  window.location.replace(`https://${window.location.host}${window.location.pathname}${window.location.search}`);
}

function App() {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('chat_user')
      return saved ? JSON.parse(saved) : null
    } catch (e) {
      console.error('Failed to parse chat_user from localStorage', e)
      localStorage.removeItem('chat_user')
      return null
    }
  })
  const [activeDiscipline, setActiveDiscipline] = useState(() => {
    try {
      const saved = localStorage.getItem('chat_user')
      if (saved) {
        const u = JSON.parse(saved)
        if (u.discipline) {
          const found = DISCIPLINES.find(d => d.id === u.discipline)
          if (found) return found
        }
      }
    } catch { }
    return DISCIPLINES[0]
  })
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  // Interactive Model Selection State
  const [selectedModel, setSelectedModel] = useState(() => {
    try {
      const saved = localStorage.getItem('engibot_selected_model')
      if (saved && saved !== 'custom') return saved
      return 'auto'
    } catch {
      return 'auto'
    }
  })
  const [isModelDropdownOpen, setIsModelDropdownOpen] = useState(false)
  const modelDropdownRef = useRef(null)

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (modelDropdownRef.current && !modelDropdownRef.current.contains(e.target)) {
        setIsModelDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleSelectModel = (modelId) => {
    setSelectedModel(modelId)
    try {
      localStorage.setItem('engibot_selected_model', modelId)
    } catch { }
    setIsModelDropdownOpen(false)
    if (user?.id && user?.token) {
      fetch(`${API_BASE}/api/user/profile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ user_id: user.id, preferred_model: modelId }),
      }).catch(() => { })
    }
  }

  const currentModelConfig = MODEL_OPTIONS.find(m => m.id === selectedModel) || MODEL_OPTIONS[0]
  const CurrentModelIcon = currentModelConfig.icon

  // ChatGPT-style Conversation History state
  const [conversations, setConversations] = useState([])
  const [currentConversationId, setCurrentConversationId] = useState(null)
  const [editingConvId, setEditingConvId] = useState(null)
  const [editingTitle, setEditingTitle] = useState('')
  const pendingConvSelectRef = useRef(null)
  const lastSyncVersionRef = useRef('')

  // Web <-> Mobile Interlinking & Cross-Device QR Handoff State
  const [showMobileModal, setShowMobileModal] = useState(false)
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false)

  // User Account & Data Management State
  const [showAccountModal, setShowAccountModal] = useState(false)
  const [accountTab, setAccountTab] = useState('profile')
  const [accountLoading, setAccountLoading] = useState(false)
  const [accountSaving, setAccountSaving] = useState(false)
  const [accountNotice, setAccountNotice] = useState(null)
  const [accountSummary, setAccountSummary] = useState(null)
  const [accountForm, setAccountForm] = useState({
    name: '',
    semester: 5,
    allow_model_improvement: true,
    save_calc_logs: true,
  })
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' })
  const [isExportingData, setIsExportingData] = useState(false)
  const [mobileQrMode, setMobileQrMode] = useState('universal')
  const [copiedMobileLink, setCopiedMobileLink] = useState(false)
  const [mobileHandoffState, setMobileHandoffState] = useState({
    loading: false,
    code: '',
    mobileLink: 'engibot://open',
    webLink: 'https://engibot.pages.dev/',
    qrLink: 'https://engibot.pages.dev/',
    conversationId: null,
    error: '',
  })
  const [appLaunchPrompt, setAppLaunchPrompt] = useState(null)

  // Branch & Mode Registration State
  const [registerBranch, setRegisterBranch] = useState('cse')
  const [registerMode, setRegisterMode] = useState('learn') // 'learn' | 'work'

  // File Upload & Attachment State
  const fileInputRef = useRef(null)
  const [selectedFile, setSelectedFile] = useState(null)
  const [isUploading, setIsUploading] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)
  const [fileAcceptType, setFileAcceptType] = useState('*/*')

  // Voice Interaction State
  const recognitionRef = useRef(null)
  const dictationBaseRef = useRef('')
  const [isListening, setIsListening] = useState(false)
  const [speakingIndex, setSpeakingIndex] = useState(null)
  const [showVoiceModal, setShowVoiceModal] = useState(false)

  // Auth state
  const [authMode, setAuthMode] = useState('otp') // 'otp' | 'login' | 'register' | 'forgot'
  const [otpStep, setOtpStep] = useState('enter-email') // 'enter-email' | 'enter-code'
  const [emailInput, setEmailInput] = useState('')
  const [otpInput, setOtpInput] = useState('')
  const [isSendingOtp, setIsSendingOtp] = useState(false)
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false)
  const [isAuthenticating, setIsAuthenticating] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [authAlert, setAuthAlert] = useState(null)
  const [isServerOffline, setIsServerOffline] = useState(false)
  const [serverStatusNote, setServerStatusNote] = useState('')

  // Forgot Password State
  const [forgotStep, setForgotStep] = useState('request-otp') // 'request-otp' | 'reset-password'
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotOtp, setForgotOtp] = useState('')
  const [forgotNewPassword, setForgotNewPassword] = useState('')
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('')
  const [isSendingForgotOtp, setIsSendingForgotOtp] = useState(false)
  const [isResettingPassword, setIsResettingPassword] = useState(false)
  const [forgotCountdown, setForgotCountdown] = useState(0)

  // Registration 2-Step OTP Verification State
  const [regStep, setRegStep] = useState('form') // 'form' | 'verify-otp'
  const [regFormData, setRegFormData] = useState({
    fullName: '',
    email: '',
    dob: '',
    username: '',
    password: '',
    discipline: 'cse',
    preferred_mode: 'learn'
  })
  const [regOtpInput, setRegOtpInput] = useState('')
  const [isSendingRegOtp, setIsSendingRegOtp] = useState(false)
  const [isVerifyingRegOtp, setIsVerifyingRegOtp] = useState(false)
  const [regCountdown, setRegCountdown] = useState(0)

  // User Profile & Permanent Operating Mode State (English is Compulsory)
  const language = 'en'
  const [activeMode, setActiveMode] = useState(() => {
    try {
      return localStorage.getItem('engibot_mode') || 'learn'
    } catch {
      return 'learn'
    }
  })

  // AI Image & Diagram Studio State
  const [showImageModal, setShowImageModal] = useState(false)
  const [imagePrompt, setImagePrompt] = useState('')
  const [imageStyle, setImageStyle] = useState('schematic')
  const [imageAspectRatio, setImageAspectRatio] = useState('landscape')
  const [imageSizePreset, setImageSizePreset] = useState('hd')
  const [imageResearchModel, setImageResearchModel] = useState('auto')
  const [showResearchDossier, setShowResearchDossier] = useState(true)
  const [isGeneratingImage, setIsGeneratingImage] = useState(false)
  const [generatedImageResult, setGeneratedImageResult] = useState(null)
  const [imageGenError, setImageGenError] = useState(null)

  // Engineering Calculator State
  const [showCalcModal, setShowCalcModal] = useState(false)
  const [calcTab, setCalcTab] = useState('civil') // 'civil' | 'eee' | 'ece' | 'cse' | 'mech' | 'general'
  const [calcResult, setCalcResult] = useState(null)
  const [calcLoading, setCalcLoading] = useState(false)

  // Civil: Beam Bending Inputs
  const [beamType, setBeamType] = useState('ssb')
  const [beamLoadType, setBeamLoadType] = useState('udl')
  const [beamSpan, setBeamSpan] = useState(6.0)
  const [beamLoad, setBeamLoad] = useState(15.0)
  const [beamLoadPos, setBeamLoadPos] = useState(3.0)

  // EEE: Cable Sizing Inputs
  const [cablePower, setCablePower] = useState(45.0)
  const [cableVoltage, setCableVoltage] = useState(415.0)
  const [cableLength, setCableLength] = useState(120.0)
  const [cablePf, setCablePf] = useState(0.85)
  const [cablePhase, setCablePhase] = useState(true)
  const [cableCond, setCableCond] = useState('aluminum')
  const [cableInsul, setCableInsul] = useState('xlpe')

  // ECE: Circuit Analysis Inputs
  const [circuitMode, setCircuitMode] = useState('series_rlc')
  const [circR, setCircR] = useState(100.0)
  const [circL, setCircL] = useState(50.0)
  const [circC, setCircC] = useState(10.0)
  const [circF, setCircF] = useState(50.0)
  const [circV, setCircV] = useState(230.0)

  // CSE: Algorithm Complexity Inputs
  const [algoType, setAlgoType] = useState('bubble_sort')
  const [algoArray, setAlgoArray] = useState('64, 34, 25, 12, 22, 11, 90')

  // Mech: Stress-Strain Inputs
  const [stressForce, setStressForce] = useState(50.0)
  const [stressShape, setStressShape] = useState('circular')
  const [stressDim1, setStressDim1] = useState(20.0)
  const [stressDim2, setStressDim2] = useState(10.0)
  const [stressLength, setStressLength] = useState(1.0)
  const [stressDeltaL, setStressDeltaL] = useState(0.5)
  const [stressYield, setStressYield] = useState(250.0)

  // General: Unit Converter Inputs
  const [unitCat, setUnitCat] = useState('force')
  const [unitVal, setUnitVal] = useState(100.0)
  const [unitFrom, setUnitFrom] = useState('kn')
  const [unitTo, setUnitTo] = useState('n')

  // Audit Logs State
  const [showLogsModal, setShowLogsModal] = useState(false)
  const [calculationLogs, setCalculationLogs] = useState([])

  // Exam Mode State
  const [showExamModal, setShowExamModal] = useState(false)
  const [examTab, setExamTab] = useState('pyq') // 'pyq' | 'quiz' | 'flashcards'
  const [examTopic, setExamTopic] = useState('')
  const [examResult, setExamResult] = useState(null)
  const [examLoading, setExamLoading] = useState(false)

  // ==========================================
  // Administrator Control Center & Dual-Factor Auth State
  // ==========================================
  const [showAdminModal, setShowAdminModal] = useState(false)
  const [adminToken, setAdminToken] = useState(() => {
    try { return localStorage.getItem('engibot_admin_token') || ''; } catch { return ''; }
  })
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false)
  const [adminAuthEmail, setAdminAuthEmail] = useState('')
  const [adminLoginStep, setAdminLoginStep] = useState('email') // 'email' | 'otp' | 'mfa'
  const [adminEmailInput, setAdminEmailInput] = useState('')
  const [adminOtpInput, setAdminOtpInput] = useState('')
  const [adminMfaToken, setAdminMfaToken] = useState('')
  const [adminTotpUri, setAdminTotpUri] = useState('')
  const [adminTotpSecret, setAdminTotpSecret] = useState('')
  const [copiedSecret, setCopiedSecret] = useState(false)
  const [adminMfaInput, setAdminMfaInput] = useState('')
  const [adminAuthLoading, setAdminAuthLoading] = useState(false)
  const [adminAuthAlert, setAdminAuthAlert] = useState(null)
  const [adminCountdown, setAdminCountdown] = useState(0)

  // Public Platform Config (Maintenance Mode + Custom Greeting)
  const [platformConfig, setPlatformConfig] = useState({
    maintenance_mode: false,
    custom_greeting: '',
    default_model: 'auto'
  })

  // Enterprise Admin Control Center Tabs & Modules Data
  const [adminTab, setAdminTab] = useState('analytics') // 'analytics' | 'config' | 'conversations' | 'users' | 'kb' | 'security' | 'billing'
  const [adminLoadingData, setAdminLoadingData] = useState(false)
  const [adminUsersData, setAdminUsersData] = useState(null)
  const [adminPerformanceData, setAdminPerformanceData] = useState(null)
  const [adminConfusionData, setAdminConfusionData] = useState(null)
  const [adminAnalyticsData, setAdminAnalyticsData] = useState(null)
  const [adminUserSearch, setAdminUserSearch] = useState('')
  const [adminBranchFilter, setAdminBranchFilter] = useState('all')
  const [adminActionNotice, setAdminActionNotice] = useState(null)

  // Module 2: Bot Configuration & Training State
  const [adminConfigData, setAdminConfigData] = useState(null)
  const [adminConfigForm, setAdminConfigForm] = useState({
    temperature: 0.2,
    max_tokens: 3072,
    top_p: 0.9,
    default_model: 'auto',
    fallback_message: '',
    custom_greeting: '',
    maintenance_mode: false,
    boundary_enforcement: true,
    pii_masking: true,
    content_moderation: true,
    prompts: {}
  })
  const [adminActivePromptBranch, setAdminActivePromptBranch] = useState('cse')
  const [adminConfigSaving, setAdminConfigSaving] = useState(false)

  // Module 3: Conversation Management, Transcripts & Escalated Doubts State
  const [adminConversationsData, setAdminConversationsData] = useState([])
  const [adminDoubtsData, setAdminDoubtsData] = useState([])
  const [adminSelectedTranscript, setAdminSelectedTranscript] = useState(null)
  const [adminTranscriptLoading, setAdminTranscriptLoading] = useState(false)
  const [adminConvSearch, setAdminConvSearch] = useState('')
  const [adminConvDiscipline, setAdminConvDiscipline] = useState('all')

  // Module 5: Knowledge Base & Standards State
  const [adminKbData, setAdminKbData] = useState(null)
  const [adminKbQuery, setAdminKbQuery] = useState('')
  const [adminKbQueryResult, setAdminKbQueryResult] = useState(null)

  // Module 6: Security & Audit Logs State
  const [adminAuditLogsData, setAdminAuditLogsData] = useState([])

  // Module 7: Billing & Usage State
  const [adminBillingData, setAdminBillingData] = useState(null)

  // Module 8: Automated Self-Learning & Training State
  const [adminAutoTrainData, setAdminAutoTrainData] = useState(null)
  const [adminAutoTrainRunning, setAdminAutoTrainRunning] = useState(false)
  const [adminAutoTrainSaving, setAdminAutoTrainSaving] = useState(false)

  // Countdown timer for Admin OTP resend
  useEffect(() => {
    let timer;
    if (adminCountdown > 0) {
      timer = setInterval(() => {
        setAdminCountdown(prev => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [adminCountdown]);

  const exchangeWebHandoffCode = async (code, explicitConvId = null) => {
    if (!code) return;
    setIsAuthenticating(true);
    try {
      const res = await fetch(`${API_BASE}/api/auth/handoff/exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Cross-device handoff link expired or already used.');
      }
      const targetConvId = data.conversation_id ?? explicitConvId ?? null;
      if (targetConvId != null) {
        pendingConvSelectRef.current = targetConvId;
      }
      applyAuthenticatedSession(data);
      setAppLaunchPrompt(null);
      if (typeof window !== 'undefined' && window.history?.replaceState) {
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    } catch (err) {
      setAppLaunchPrompt(null);
      setAuthAlert({ type: 'error', text: err.message || 'Could not complete device transfer.' });
    } finally {
      setIsAuthenticating(false);
    }
  };

  const openMobileHandoffModal = async () => {
    const scheme = platformConfig?.mobile_scheme || 'engibot';
    const webRoot = (platformConfig?.web_url || (typeof window !== 'undefined' ? window.location.origin : 'https://engibot.pages.dev')).replace(/\/+$/, '');
    const convQuery = currentConversationId ? `?conv=${encodeURIComponent(currentConversationId)}` : '';
    const fallbackSchemeLink = `${scheme}://open${convQuery}`;
    const fallbackWebLink = `${webRoot}/${convQuery}`;

    setCopiedMobileLink(false);
    setShowMobileModal(true);

    if (!user?.id || !user?.token) {
      setMobileHandoffState({
        loading: false,
        code: '',
        mobileLink: fallbackSchemeLink,
        webLink: fallbackWebLink,
        qrLink: fallbackWebLink,
        conversationId: null,
        error: '',
      });
      return;
    }

    setMobileHandoffState(prev => ({
      ...prev,
      loading: true,
      error: '',
      mobileLink: fallbackSchemeLink,
      qrLink: fallbackWebLink,
      conversationId: currentConversationId,
    }));

    try {
      const res = await fetch(`${API_BASE}/api/auth/handoff/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          user_id: user.id,
          conversation_id: currentConversationId,
          target_platform: 'mobile',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Could not generate transfer code.');
      }
      setMobileHandoffState({
        loading: false,
        code: data.code || '',
        mobileLink: data.mobile_link || fallbackSchemeLink,
        webLink: data.web_link || fallbackWebLink,
        qrLink: data.qr_link || data.web_link || fallbackWebLink,
        conversationId: data.conversation_id ?? currentConversationId,
        error: '',
      });
    } catch (err) {
      setMobileHandoffState({
        loading: false,
        code: '',
        mobileLink: fallbackSchemeLink,
        webLink: fallbackWebLink,
        qrLink: fallbackWebLink,
        conversationId: currentConversationId,
        error: err.message || 'Sign in again to generate a 1-tap session QR.',
      });
    }
  };

  // Fetch public platform config, check incoming handoff URL params, and verify persisted admin session on mount
  useEffect(() => {
    fetch(`${API_BASE}/api/platform/config`)
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (data) setPlatformConfig(data);
      })
      .catch(() => { });
    if (adminToken) {
      verifyAdminSession(adminToken);
    }

    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const handoff = (params.get('handoff') || '').trim();
      const rawConv = (params.get('conv') || '').trim();
      const convNum = /^\d+$/.test(rawConv) ? Number.parseInt(rawConv, 10) : null;
      const prefer = (params.get('prefer') || '').trim().toLowerCase();

      if (handoff) {
        if (prefer === 'app') {
          const scheme = 'engibot';
          const convQs = convNum != null ? `&conv=${convNum}` : '';
          setAppLaunchPrompt({
            handoffCode: handoff,
            convId: convNum,
            appLink: `${scheme}://open?handoff=${encodeURIComponent(handoff)}${convQs}`,
          });
        } else {
          exchangeWebHandoffCode(handoff, convNum);
        }
      } else if (convNum != null) {
        pendingConvSelectRef.current = convNum;
        if (window.history?.replaceState) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Session verification for active admin token
  const verifyAdminSession = async (token = adminToken) => {
    if (!token) {
      setIsAdminAuthenticated(false);
      return false;
    }
    try {
      const res = await fetch(`${API_BASE}/api/admin/verify-session`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        setIsAdminAuthenticated(true);
        setAdminAuthEmail(data.email || data.admin_email || 'Administrator');
        return true;
      } else {
        setIsAdminAuthenticated(false);
        try { localStorage.removeItem('engibot_admin_token'); } catch { }
        setAdminToken('');
        return false;
      }
    } catch (e) {
      console.error("Admin verify session error:", e);
      return false;
    }
  };

  const handleAdminAuthExpired = () => {
    setIsAdminAuthenticated(false);
    setAdminToken('');
    try { localStorage.removeItem('engibot_admin_token'); } catch { }
    setAdminLoginStep('email');
    setAdminAuthAlert({ type: 'error', message: 'Admin session expired. Please re-authenticate via Dual-Factor MFA.' });
  };

  // Fetch admin dashboard data based on active tab
  const fetchAdminData = async (tabToFetch = adminTab, token = adminToken, convSearchOverride = null, convDiscOverride = null) => {
    const activeTok = token || adminToken;
    if (!activeTok) return;
    setAdminLoadingData(true);
    setAdminActionNotice(null);
    try {
      const headers = { 'Authorization': `Bearer ${activeTok}` };
      const checkUnauthorized = (res) => {
        if (res && res.status === 401) {
          handleAdminAuthExpired();
          return true;
        }
        return false;
      };

      if (tabToFetch === 'analytics') {
        const [perfRes, cmRes, anaRes, usersRes, cfgRes] = await Promise.all([
          fetch(`${API_BASE}/api/admin/performance`, { headers }),
          fetch(`${API_BASE}/api/admin/confusion-matrix`, { headers }),
          fetch(`${API_BASE}/api/admin/analytics`, { headers }),
          fetch(`${API_BASE}/api/admin/users`, { headers }),
          fetch(`${API_BASE}/api/admin/config`, { headers })
        ]);
        if ([perfRes, cmRes, anaRes, usersRes, cfgRes].some(checkUnauthorized)) return;
        if (perfRes.ok) setAdminPerformanceData(await perfRes.json());
        if (cmRes.ok) setAdminConfusionData(await cmRes.json());
        if (anaRes.ok) setAdminAnalyticsData(await anaRes.json());
        if (usersRes.ok) setAdminUsersData(await usersRes.json());
        if (cfgRes.ok) {
          const cfgData = await cfgRes.json();
          setAdminConfigData(cfgData);
          if (cfgData.config) {
            setAdminConfigForm(prev => ({ ...prev, ...cfgData.config, prompts: cfgData.config.prompts || {} }));
          }
        }
      } else if (tabToFetch === 'config') {
        const res = await fetch(`${API_BASE}/api/admin/config`, { headers });
        if (checkUnauthorized(res)) return;
        if (res.ok) {
          const data = await res.json();
          setAdminConfigData(data);
          if (data.config) {
            setAdminConfigForm({
              temperature: data.config.temperature ?? 0.2,
              max_tokens: data.config.max_tokens ?? 3072,
              top_p: data.config.top_p ?? 0.9,
              default_model: data.config.default_model ?? 'auto',
              fallback_message: data.config.fallback_message ?? '',
              custom_greeting: data.config.custom_greeting ?? '',
              maintenance_mode: data.config.maintenance_mode ?? false,
              boundary_enforcement: data.config.boundary_enforcement ?? true,
              pii_masking: data.config.pii_masking ?? true,
              content_moderation: data.config.content_moderation ?? true,
              auto_training: data.config.auto_training || {},
              prompts: data.config.prompts || {}
            });
          }
        }
      } else if (tabToFetch === 'conversations') {
        const qVal = convSearchOverride !== null ? convSearchOverride : adminConvSearch;
        const dVal = convDiscOverride !== null ? convDiscOverride : adminConvDiscipline;
        let url = `${API_BASE}/api/admin/conversations?`;
        if (qVal) url += `q=${encodeURIComponent(qVal)}&`;
        if (dVal && dVal !== 'all') url += `discipline=${encodeURIComponent(dVal)}`;
        const [convRes, doubtsRes] = await Promise.all([
          fetch(url, { headers }),
          fetch(`${API_BASE}/api/admin/doubts`, { headers })
        ]);
        if (checkUnauthorized(convRes) || checkUnauthorized(doubtsRes)) return;
        if (convRes.ok) {
          const data = await convRes.json();
          setAdminConversationsData(data.conversations || []);
        }
        if (doubtsRes.ok) {
          const dData = await doubtsRes.json();
          setAdminDoubtsData(dData.doubts || []);
        }
      } else if (tabToFetch === 'users') {
        const res = await fetch(`${API_BASE}/api/admin/users`, { headers });
        if (checkUnauthorized(res)) return;
        if (res.ok) setAdminUsersData(await res.json());
      } else if (tabToFetch === 'kb') {
        const res = await fetch(`${API_BASE}/api/admin/knowledge-base`, { headers });
        if (checkUnauthorized(res)) return;
        if (res.ok) setAdminKbData(await res.json());
      } else if (tabToFetch === 'security') {
        const [logsRes, cfgRes] = await Promise.all([
          fetch(`${API_BASE}/api/admin/audit-logs`, { headers }),
          fetch(`${API_BASE}/api/admin/config`, { headers })
        ]);
        if (checkUnauthorized(logsRes) || checkUnauthorized(cfgRes)) return;
        if (logsRes.ok) {
          const data = await logsRes.json();
          setAdminAuditLogsData(data.logs || []);
        }
        if (cfgRes.ok) {
          const cfgData = await cfgRes.json();
          if (cfgData.config) {
            setAdminConfigForm(prev => ({ ...prev, ...cfgData.config, prompts: cfgData.config.prompts || {} }));
          }
        }
      } else if (tabToFetch === 'billing') {
        const [billRes, perfRes, cfgRes] = await Promise.all([
          fetch(`${API_BASE}/api/admin/billing`, { headers }),
          fetch(`${API_BASE}/api/admin/performance`, { headers }),
          fetch(`${API_BASE}/api/admin/config`, { headers })
        ]);
        if ([billRes, perfRes, cfgRes].some(checkUnauthorized)) return;
        if (billRes.ok) setAdminBillingData(await billRes.json());
        if (perfRes.ok) setAdminPerformanceData(await perfRes.json());
        if (cfgRes.ok) {
          const cfgData = await cfgRes.json();
          if (cfgData.config) {
            setAdminConfigForm(prev => ({ ...prev, ...cfgData.config, prompts: cfgData.config.prompts || {} }));
          }
        }
      } else if (tabToFetch === 'autotrain') {
        const res = await fetch(`${API_BASE}/api/admin/auto-training`, { headers });
        if (checkUnauthorized(res)) return;
        if (res.ok) setAdminAutoTrainData(await res.json());
      }
    } catch (err) {
      console.error("Failed to fetch admin data:", err);
      setAdminActionNotice({ type: 'error', message: 'Failed to load admin telemetry from server.' });
    } finally {
      setAdminLoadingData(false);
    }
  };

  const handleSwitchAdminTab = (tab) => {
    setAdminTab(tab);
    fetchAdminData(tab, adminToken);
  };

  const handleSaveConfig = async (e) => {
    if (e) e.preventDefault();
    setAdminConfigSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/admin/config`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify(adminConfigForm)
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      const data = await res.json();
      if (res.ok) {
        if (data.config) {
          setAdminConfigForm(prev => ({ ...prev, ...data.config, prompts: data.config.prompts || {} }));
          setPlatformConfig({
            maintenance_mode: !!data.config.maintenance_mode,
            custom_greeting: data.config.custom_greeting || '',
            default_model: data.config.default_model || 'auto',
          });
        }
        setAdminActionNotice({ type: 'success', message: data.message || 'Bot configuration & engineering prompt settings saved!' });
      } else {
        setAdminActionNotice({ type: 'error', message: data.detail || 'Failed to save configuration.' });
      }
    } catch {
      setAdminActionNotice({ type: 'error', message: 'Error saving configuration.' });
    } finally {
      setAdminConfigSaving(false);
    }
  };

  const handleRunAutoTrain = async (distill = false) => {
    setAdminAutoTrainRunning(true);
    setAdminActionNotice(null);
    try {
      const res = await fetch(`${API_BASE}/api/admin/auto-training/run`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ distill: !!distill, distill_per_topic: 1, sync_ollama: false })
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setAdminActionNotice({ type: 'success', message: data.summary || 'Auto-training cycle completed.' });
        await fetchAdminData('autotrain', adminToken);
      } else {
        setAdminActionNotice({ type: 'error', message: data.detail || 'Auto-training cycle failed.' });
      }
    } catch {
      setAdminActionNotice({ type: 'error', message: 'Network error running auto-training cycle.' });
    } finally {
      setAdminAutoTrainRunning(false);
    }
  };

  const handleSaveAutoTrainSettings = async () => {
    const cfg = adminAutoTrainData?.config || {};
    setAdminAutoTrainSaving(true);
    try {
      const res = await fetch(`${API_BASE}/api/admin/config`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ auto_training: cfg })
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setAdminActionNotice({ type: 'success', message: 'Auto-training settings saved.' });
        if (data.config?.auto_training) {
          setAdminAutoTrainData(prev => (prev ? { ...prev, config: data.config.auto_training } : prev));
        }
      } else {
        setAdminActionNotice({ type: 'error', message: data.detail || 'Failed to save auto-training settings.' });
      }
    } catch {
      setAdminActionNotice({ type: 'error', message: 'Error saving auto-training settings.' });
    } finally {
      setAdminAutoTrainSaving(false);
    }
  };

  const handleToggleAutoExample = async (exampleId, nextEnabled) => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/auto-training/examples/${exampleId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ enabled: !!nextEnabled })
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      if (res.ok) {
        await fetchAdminData('autotrain', adminToken);
      }
    } catch {
      setAdminActionNotice({ type: 'error', message: 'Failed to update example state.' });
    }
  };

  const handleDeleteAutoExample = async (exampleId) => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/auto-training/examples/${exampleId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      if (res.ok) {
        setAdminActionNotice({ type: 'success', message: `Deleted auto-trained example #${exampleId}.` });
        await fetchAdminData('autotrain', adminToken);
      }
    } catch {
      setAdminActionNotice({ type: 'error', message: 'Failed to delete auto-trained example.' });
    }
  };

  const handleDownloadAutoTrainJsonl = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/auto-training/export`, {
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      if (res.ok) {
        const text = await res.text();
        const blob = new Blob([text], { type: 'application/x-ndjson' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `engibot_auto_trained_${new Date().toISOString().slice(0, 10)}.jsonl`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        setAdminActionNotice({ type: 'success', message: 'Auto-trained ChatML JSONL dataset exported.' });
      }
    } catch {
      setAdminActionNotice({ type: 'error', message: 'Failed to export auto-trained JSONL dataset.' });
    }
  };

  const handleOpenTranscript = async (convId) => {
    setAdminTranscriptLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/admin/conversations/${convId}/transcript`, {
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setAdminSelectedTranscript(data);
      }
    } catch (err) {
      console.error("Failed to load transcript:", err);
    } finally {
      setAdminTranscriptLoading(false);
    }
  };

  const handleResolveDoubt = async (doubtId, nextStatus) => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/doubts/${doubtId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ status: nextStatus })
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      if (res.ok) {
        setAdminDoubtsData(prev => prev.map(d => (d.id === doubtId ? { ...d, status: nextStatus } : d)));
        setAdminActionNotice({ type: 'success', message: `Doubt ticket marked as ${nextStatus}.` });
      }
    } catch {
      setAdminActionNotice({ type: 'error', message: 'Failed to update escalated doubt status.' });
    }
  };

  const handleExportConversations = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/admin/export/conversations`, {
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        const jsonStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(data, null, 2));
        const downloadAnchor = document.createElement('a');
        downloadAnchor.setAttribute("href", jsonStr);
        downloadAnchor.setAttribute("download", `EngiBot_Conversations_Export_${new Date().toISOString().slice(0, 10)}.json`);
        document.body.appendChild(downloadAnchor);
        downloadAnchor.click();
        downloadAnchor.remove();
        setAdminActionNotice({ type: 'success', message: 'All conversation transcripts exported successfully (JSON).' });
      }
    } catch {
      setAdminActionNotice({ type: 'error', message: 'Failed to export conversations.' });
    }
  };

  const handleToggleMaintenanceMode = async () => {
    const newMode = !adminConfigForm.maintenance_mode;
    setAdminConfigForm(prev => ({ ...prev, maintenance_mode: newMode }));
    try {
      const res = await fetch(`${API_BASE}/api/admin/config`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ maintenance_mode: newMode })
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      if (res.ok) {
        setPlatformConfig(prev => ({ ...prev, maintenance_mode: newMode }));
        setAdminActionNotice({
          type: 'success',
          message: newMode ? 'System status switched to Maintenance Mode.' : 'Bot returned to Active Online Status.'
        });
      }
    } catch { }
  };

  const handleTestKbQuery = async (e) => {
    if (e) e.preventDefault();
    if (!adminKbQuery.trim()) return;
    try {
      const res = await fetch(`${API_BASE}/api/admin/knowledge-base/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ query: adminKbQuery.trim() })
      });
      if (res.status === 401) {
        handleAdminAuthExpired();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setAdminKbQueryResult({
          query: data.query,
          matchedStandard: data.matched_standard,
          clause: (data.matched_sections || []).join(' • '),
          snippet: data.directive_excerpt || 'Matched from active engineering directives.',
          confidence: data.confidence,
          liveCitations: data.live_db_citations ?? 0
        });
      }
    } catch {
      setAdminActionNotice({ type: 'error', message: 'Failed to query backend Knowledge Base.' });
    }
  };

  const handleAdminSendOtp = async (e) => {
    if (e) e.preventDefault();
    const cleanMail = adminEmailInput.trim().toLowerCase();
    if (cleanMail !== 'soubhaxainnovations@gmail.com') {
      setAdminAuthAlert({ type: 'error', message: 'Access Denied: Only the authorized administrator email is permitted.' });
      return;
    }
    setAdminAuthLoading(true);
    setAdminAuthAlert(null);
    try {
      const res = await fetch(`${API_BASE}/api/admin/login/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanMail })
      });
      const data = await res.json();
      if (res.ok) {
        setAdminLoginStep('otp');
        setAdminCountdown(60);
        setAdminAuthAlert({ type: 'success', message: '6-digit Admin OTP sent to your registered administrator email.' });
      } else {
        setAdminAuthAlert({ type: 'error', message: data.detail || 'Failed to dispatch admin OTP.' });
      }
    } catch (err) {
      setAdminAuthAlert({ type: 'error', message: 'Network error connecting to backend.' });
    } finally {
      setAdminAuthLoading(false);
    }
  };

  const handleAdminVerifyOtp = async (e) => {
    if (e) e.preventDefault();
    if (!adminOtpInput || adminOtpInput.length !== 6) {
      setAdminAuthAlert({ type: 'error', message: 'Please enter the valid 6-digit OTP code.' });
      return;
    }
    setAdminAuthLoading(true);
    setAdminAuthAlert(null);
    try {
      const res = await fetch(`${API_BASE}/api/admin/login/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: adminEmailInput.trim().toLowerCase(),
          otp_code: adminOtpInput.trim()
        })
      });
      const data = await res.json();
      if (res.ok && data.status === 'mfa_required') {
        setAdminMfaToken(data.mfa_token);
        setAdminTotpUri(data.totp_uri || '');
        setAdminTotpSecret(data.totp_secret || '');
        setAdminMfaInput('');
        setAdminLoginStep('mfa');
        setAdminAuthAlert(null);
      } else {
        setAdminAuthAlert({ type: 'error', message: data.detail || 'Invalid or expired OTP code.' });
      }
    } catch (err) {
      setAdminAuthAlert({ type: 'error', message: 'Network error verifying OTP code.' });
    } finally {
      setAdminAuthLoading(false);
    }
  };

  const handleAdminVerifyMfa = async (e) => {
    if (e) e.preventDefault();
    if (!adminMfaInput.trim()) {
      setAdminAuthAlert({ type: 'error', message: 'Please enter the 6-digit code from your Authenticator app.' });
      return;
    }
    setAdminAuthLoading(true);
    setAdminAuthAlert(null);
    try {
      const res = await fetch(`${API_BASE}/api/admin/login/verify-mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: adminEmailInput.trim().toLowerCase(),
          mfa_token: adminMfaToken,
          mfa_code: adminMfaInput.trim()
        })
      });
      const data = await res.json();
      if (res.ok && data.status === 'success') {
        const token = data.admin_token || data.token;
        setAdminToken(token);
        try { localStorage.setItem('engibot_admin_token', token); } catch { }
        setIsAdminAuthenticated(true);
        setAdminAuthEmail(data.admin?.email || data.email || data.admin_email || 'Administrator');
        setAdminAuthAlert(null);
        setAdminLoginStep('email');
        setAdminOtpInput('');
        setAdminMfaInput('');
        setAdminMfaToken('');
        setAdminTotpUri('');
        setAdminTotpSecret('');
        fetchAdminData(adminTab, token);
      } else {
        setAdminAuthAlert({ type: 'error', message: data.detail || 'Invalid Authenticator code. Check your Google Authenticator app and try again.' });
      }
    } catch (err) {
      setAdminAuthAlert({ type: 'error', message: 'Network error verifying MFA.' });
    } finally {
      setAdminAuthLoading(false);
    }
  };

  const handleAdminLogout = () => {
    try { localStorage.removeItem('engibot_admin_token'); } catch { }
    setAdminToken('');
    setIsAdminAuthenticated(false);
    setAdminLoginStep('email');
    setAdminOtpInput('');
    setAdminMfaInput('');
    setAdminMfaToken('');
    setAdminAuthAlert(null);
  };

  const handleMessageFeedback = async (messageId, msgIndex, rating) => {
    if (!messageId || !user?.id) return;
    const prevRating = messages[msgIndex]?.feedback || 0;
    const nextRating = prevRating === rating ? 0 : rating;
    setMessages(prev => prev.map((m, idx) => (idx === msgIndex ? { ...m, feedback: nextRating } : m)));
    try {
      const res = await fetch(`${API_BASE}/api/messages/${messageId}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ user_id: user.id, feedback: nextRating })
      });
      if (!res.ok) {
        setMessages(prev => prev.map((m, idx) => (idx === msgIndex ? { ...m, feedback: prevRating } : m)));
      }
    } catch (err) {
      console.error('Failed to submit feedback:', err);
      setMessages(prev => prev.map((m, idx) => (idx === msgIndex ? { ...m, feedback: prevRating } : m)));
    }
  };

  const handleToggleUserStatus = async (targetUser) => {
    if (targetUser.email === 'soubhaxainnovations@gmail.com') {
      alert("Administrator account cannot be suspended.");
      return;
    }
    const newStatus = targetUser.is_active === 1 ? 0 : 1;
    const confirmMsg = newStatus === 0
      ? `Are you sure you want to suspend user "${targetUser.name || targetUser.username}"?`
      : `Activate user "${targetUser.name || targetUser.username}"?`;
    if (!window.confirm(confirmMsg)) return;

    try {
      const res = await fetch(`${API_BASE}/api/admin/users/${targetUser.id}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${adminToken}`
        },
        body: JSON.stringify({ is_active: newStatus })
      });
      const data = await res.json();
      if (res.ok) {
        setAdminActionNotice({ type: 'success', message: data.message });
        fetchAdminData('users', adminToken);
      } else {
        setAdminActionNotice({ type: 'error', message: data.detail || 'Failed to update user status.' });
      }
    } catch (err) {
      setAdminActionNotice({ type: 'error', message: 'Error updating user status.' });
    }
  };

  const handleDeleteUser = async (targetUser) => {
    if (targetUser.email === 'soubhaxainnovations@gmail.com') {
      alert("Administrator account cannot be deleted.");
      return;
    }
    if (!window.confirm(`Permanently delete user "${targetUser.name || targetUser.username}" (${targetUser.email}) and all their chats/records? This action cannot be undone.`)) {
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/admin/users/${targetUser.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${adminToken}`
        }
      });
      const data = await res.json();
      if (res.ok) {
        setAdminActionNotice({ type: 'success', message: data.message });
        fetchAdminData('users', adminToken);
      } else {
        setAdminActionNotice({ type: 'error', message: data.detail || 'Failed to delete user.' });
      }
    } catch (err) {
      setAdminActionNotice({ type: 'error', message: 'Error deleting user.' });
    }
  };

  const messagesEndRef = useRef(null)
  const streamAbortRef = useRef(null)
  const streamTimerRef = useRef(null)
  const activeStreamKeyRef = useRef(null)
  const lastScrollTickRef = useRef(0)

  const scrollToBottom = (behavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior })
  }

  const clearStreamTimers = () => {
    if (streamTimerRef.current) {
      clearInterval(streamTimerRef.current)
      streamTimerRef.current = null
    }
    if (streamAbortRef.current) {
      try { streamAbortRef.current.abort() } catch { }
      streamAbortRef.current = null
    }
  }

  useEffect(() => {
    return () => clearStreamTimers()
  }, [])

  const handleStopGeneration = () => {
    const activeKey = activeStreamKeyRef.current
    clearStreamTimers()
    activeStreamKeyRef.current = null
    if (activeKey) {
      setMessages(prev =>
        prev.map(m =>
          m.clientKey === activeKey
            ? {
              ...m,
              content: m.content || 'Generation stopped.',
              isStreaming: false,
            }
            : m
        )
      )
    }
    setIsLoading(false)
  }

  // Check backend health cleanly on mount (avoids constant polling that exhausts Render Free Tier)
  const checkServerHealth = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/model/status`)
      if (res.status === 429) {
        setIsServerOffline(true)
        setServerStatusNote('Backend server (engibot-n8e6.onrender.com) returned HTTP 429 (Render Free Tier cooldown/rate limit). Wait ~30-60s and retry.')
        return false
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setIsServerOffline(false)
      setServerStatusNote('')
      return true
    } catch {
      setIsServerOffline(true)
      setServerStatusNote('Backend server is waking up or temporarily unreachable. Click Retry to reconnect.')
      return false
    }
  }

  useEffect(() => {
    checkServerHealth()
  }, [])

  // Helper to attach signed bearer session token to authenticated requests
  const getAuthHeaders = () => {
    return user?.token ? { 'Authorization': `Bearer ${user.token}` } : {};
  };

  const isWorkMode = activeMode === 'work' || user?.preferred_mode === 'work';

  useEffect(() => {
    if (isWorkMode && showExamModal) {
      setShowExamModal(false);
    }
  }, [isWorkMode, showExamModal]);

  const applyAuthenticatedSession = (data) => {
    setUser(data);
    localStorage.setItem('chat_user', JSON.stringify(data));
    if (data?.discipline) {
      const found = DISCIPLINES.find(d => d.id === data.discipline);
      if (found) setActiveDiscipline(found);
    }
    const nextMode = data?.preferred_mode === 'work' ? 'work' : 'learn';
    setActiveMode(nextMode);
    try { localStorage.setItem('engibot_mode', nextMode); } catch { }
    if (nextMode === 'work') {
      setShowExamModal(false);
    }
    setAuthAlert(null);
    setIsServerOffline(false);
  };

  // Select and load a conversation session
  const handleSelectConversation = async (conv) => {
    if (!conv) return;
    setIsMobileSidebarOpen(false);
    clearStreamTimers();
    activeStreamKeyRef.current = null;
    setCurrentConversationId(conv.id);
    const matched = DISCIPLINES.find(d => d.id === conv.discipline) || DISCIPLINES[0];
    setActiveDiscipline(matched);
    setIsLoading(true);

    try {
      const res = await fetch(`${API_BASE}/api/conversations/${conv.id}/messages`, {
        headers: { ...getAuthHeaders() }
      });
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
      }
    } catch (err) {
      console.error("Failed to load conversation messages:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchUserProfile = async (userId) => {
    if (!userId) return;
    try {
      const res = await fetch(`${API_BASE}/api/user/profile/${userId}`, {
        headers: { ...getAuthHeaders() }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.preferred_mode) {
          setActiveMode(data.preferred_mode);
          try { localStorage.setItem('engibot_mode', data.preferred_mode); } catch { }
        }
        if (data.discipline) {
          const matchedBranch = DISCIPLINES.find(d => d.id === data.discipline);
          if (matchedBranch) setActiveDiscipline(matchedBranch);
        }
        if (data.preferred_model && MODEL_OPTIONS.some(m => m.id === data.preferred_model)) {
          setSelectedModel(data.preferred_model);
          try { localStorage.setItem('engibot_selected_model', data.preferred_model); } catch { }
        }
      }
    } catch (e) {
      console.error("Failed to load user profile:", e);
    }
  };

  // Silently refresh active chat messages without interrupting typing/scroll when synced from Mobile
  const refreshActiveMessagesSilently = async (convId) => {
    if (!convId || isLoading) return;
    try {
      const res = await fetch(`${API_BASE}/api/conversations/${convId}/messages`, {
        headers: { ...getAuthHeaders() }
      });
      if (res.ok) {
        const data = await res.json();
        const remoteMsgs = data.messages || [];
        setMessages(prev => {
          if (prev.some(m => m.isStreaming)) return prev;
          const prevLast = prev[prev.length - 1];
          const nextLast = remoteMsgs[remoteMsgs.length - 1];
          if (
            prev.length === remoteMsgs.length &&
            prevLast?.id === nextLast?.id &&
            prevLast?.content === nextLast?.content
          ) {
            return prev;
          }
          return remoteMsgs;
        });
      }
    } catch {
      // Ignore background poll error cleanly
    }
  };

  // Load user conversation list
  const fetchConversations = async (autoSelectFirst = false) => {
    if (!user) return;
    try {
      const res = await fetch(`${API_BASE}/api/conversations/${user.id}`, {
        headers: { ...getAuthHeaders() }
      });
      if (res.ok) {
        const data = await res.json();
        setConversations(data);
        if (pendingConvSelectRef.current != null) {
          const requestedId = pendingConvSelectRef.current;
          pendingConvSelectRef.current = null;
          const target = data.find(c => c.id === requestedId) || {
            id: requestedId,
            discipline: user?.discipline || activeDiscipline.id,
          };
          handleSelectConversation(target);
        } else if (autoSelectFirst && data.length > 0 && !currentConversationId) {
          handleSelectConversation(data[0]);
        }
      }
    } catch (err) {
      console.error("Failed to load conversation history:", err);
    }
  };

  useEffect(() => {
    if (user) {
      lastSyncVersionRef.current = '';
      fetchConversations(true);
      fetchUserProfile(user.id);
    }
  }, [user]);

  // Live cross-device sync (ChatGPT / Gemini parity): mirror chats & model changes from Mobile in real time
  useEffect(() => {
    if (!user?.id) return undefined;
    let cancelled = false;

    const checkCrossDeviceSync = async () => {
      if (cancelled || isLoading || isServerOffline || document.visibilityState !== 'visible') return;
      try {
        const qs = currentConversationId ? `?conversation_id=${encodeURIComponent(currentConversationId)}` : '';
        const res = await fetch(`${API_BASE}/api/sync/state/${user.id}${qs}`, {
          headers: { ...getAuthHeaders() }
        });
        if (!res.ok || cancelled) return;
        const state = await res.json();
        if (!state?.sync_version) return;

        if (!lastSyncVersionRef.current) {
          lastSyncVersionRef.current = state.sync_version;
          return;
        }

        if (state.sync_version !== lastSyncVersionRef.current) {
          lastSyncVersionRef.current = state.sync_version;
          await fetchConversations(false);
          if (currentConversationId) {
            if (state.active_conv_exists === false) {
              setCurrentConversationId(null);
              setMessages([]);
            } else {
              await refreshActiveMessagesSilently(currentConversationId);
            }
          }
          if (state.preferred_model && MODEL_OPTIONS.some(m => m.id === state.preferred_model)) {
            setSelectedModel(prev => (prev === state.preferred_model ? prev : state.preferred_model));
            try { localStorage.setItem('engibot_selected_model', state.preferred_model); } catch { }
          }
        }
      } catch {
        // Silent retry on next interval
      }
    };

    const timer = setInterval(checkCrossDeviceSync, 30000);
    const handleTabReturn = () => {
      if (document.visibilityState === 'visible' && !isServerOffline) {
        checkCrossDeviceSync();
      }
    };
    window.addEventListener('focus', handleTabReturn);
    document.addEventListener('visibilitychange', handleTabReturn);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('focus', handleTabReturn);
      document.removeEventListener('visibilitychange', handleTabReturn);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, currentConversationId, isLoading, isServerOffline]);

  const handleRunCalculator = async (type = calcTab) => {
    setCalcLoading(true);
    setCalcResult(null);
    try {
      let endpoint = '';
      let payload = { user_id: user?.id, conversation_id: currentConversationId };
      if (type === 'civil') {
        endpoint = '/api/calculators/beam-bending';
        payload = { ...payload, beam_type: beamType, load_type: beamLoadType, span_m: parseFloat(beamSpan), load_val: parseFloat(beamLoad), load_pos_m: parseFloat(beamLoadPos) };
      } else if (type === 'eee') {
        endpoint = '/api/calculators/cable-sizing';
        payload = { ...payload, power_kw: parseFloat(cablePower), voltage_v: parseFloat(cableVoltage), length_m: parseFloat(cableLength), power_factor: parseFloat(cablePf), is_three_phase: cablePhase, conductor: cableCond, insulation: cableInsul };
      } else if (type === 'ece') {
        endpoint = '/api/calculators/circuit-analysis';
        payload = { ...payload, circuit_mode: circuitMode, resistance_ohms: parseFloat(circR), inductance_mh: parseFloat(circL), capacitance_uf: parseFloat(circC), frequency_hz: parseFloat(circF), voltage_v: parseFloat(circV) };
      } else if (type === 'cse') {
        endpoint = '/api/calculators/algo-complexity';
        const nums = algoArray.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
        payload = { ...payload, algorithm: algoType, raw_array: nums.length > 0 ? nums : [64, 34, 25, 12, 22] };
      } else if (type === 'mech') {
        endpoint = '/api/calculators/stress-strain';
        payload = { ...payload, force_kn: parseFloat(stressForce), shape: stressShape, dim1_mm: parseFloat(stressDim1), dim2_mm: parseFloat(stressDim2), orig_length_m: parseFloat(stressLength), delta_l_mm: parseFloat(stressDeltaL), yield_strength_mpa: parseFloat(stressYield) };
      } else if (type === 'general') {
        endpoint = '/api/calculators/unit-converter';
        payload = { ...payload, category: unitCat, value: parseFloat(unitVal), from_unit: unitFrom, to_unit: unitTo };
      }

      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.detail || 'Calculation error');
      }
      const data = await res.json();
      setCalcResult(data);
    } catch (e) {
      alert(`Calculation error: ${e.message}`);
    } finally {
      setCalcLoading(false);
    }
  };

  const insertCalcIntoChat = () => {
    if (!calcResult) return;
    let summaryText = `[ENGINEERING CALCULATION: ${calcResult.title}]\n`;
    if (calcResult.standard_cited) summaryText += `Standard: ${calcResult.standard_cited}\n`;
    summaryText += `Inputs: ${JSON.stringify(calcResult.inputs)}\n`;
    summaryText += `Results: ${JSON.stringify(calcResult.results)}\n`;
    summaryText += `Please analyze these verified results and suggest practical engineering considerations.`;
    setInput(summaryText);
    setShowCalcModal(false);
  };

  const fetchCalculationLogs = async () => {
    if (!user) return;
    try {
      const res = await fetch(`${API_BASE}/api/calculation-logs/${user.id}`, {
        headers: { ...getAuthHeaders() }
      });
      if (res.ok) {
        const data = await res.json();
        setCalculationLogs(data);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleRunExamTool = async () => {
    if (isWorkMode) {
      setShowExamModal(false);
      return;
    }
    setExamLoading(true);
    setExamResult(null);
    try {
      let endpoint = '';
      let payload = { discipline: activeDiscipline.id, topic: examTopic || activeDiscipline.name };
      if (examTab === 'pyq') {
        endpoint = '/api/exam/pyq';
        payload = { discipline: activeDiscipline.id, university: 'Technical University', semester: 5, subject: examTopic || activeDiscipline.name };
      } else if (examTab === 'quiz') {
        endpoint = '/api/exam/quiz';
      } else if (examTab === 'flashcards') {
        endpoint = '/api/exam/flashcards';
      }

      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        let errDetail = 'Failed to generate exam material';
        try {
          const errJson = await res.json();
          errDetail = errJson?.detail || errDetail;
        } catch { }
        throw new Error(errDetail);
      }
      const data = await res.json();
      setExamResult(data.pyq_content || data.quiz_content || data.flashcards_content);
    } catch (e) {
      alert(e.message);
    } finally {
      setExamLoading(false);
    }
  };

  const handleGenerateImage = async (customPrompt) => {
    const promptToUse = (customPrompt || imagePrompt).trim();
    if (!promptToUse) {
      setImageGenError("Please enter a prompt describing the diagram or image you want to generate.");
      return;
    }

    setIsGeneratingImage(true);
    setImageGenError(null);

    const [width, height] = IMAGE_SIZE_PRESETS[imageAspectRatio]?.[imageSizePreset] || [1408, 792];

    const payload = {
      prompt: promptToUse,
      style: imageStyle,
      discipline: activeDiscipline.id,
      width,
      height,
      research_model: imageResearchModel,
      conversation_id: currentConversationId,
      user_id: user?.id
    };

    let data = null;
    let lastError = null;

    // Auto-retry once if backend is waking up or was restarting
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await fetch(`${API_BASE}/api/image/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (!res.ok) {
          let errDetail = `Server returned ${res.status}`;
          try {
            const errData = await res.json();
            errDetail = errData.detail || errData.message || errDetail;
          } catch { }
          throw new Error(errDetail);
        }

        data = await res.json();
        break;
      } catch (err) {
        lastError = err;
        console.warn(`[Image Studio] Attempt ${attempt} error:`, err);
        if (attempt === 1 && (err.message?.toLowerCase().includes('fetch') || err.message?.toLowerCase().includes('network'))) {
          await new Promise(r => setTimeout(r, 2500));
        }
      }
    }

    if (!data) {
      setIsGeneratingImage(false);
      let userMsg = lastError?.message || "Failed to generate visual.";
      if (userMsg.toLowerCase().includes('failed to fetch') || userMsg.toLowerCase().includes('network')) {
        userMsg = "Connection to the backend was briefly interrupted (the server was waking up or reloading). Please click 'Research & Generate Visual' again.";
      }
      setImageGenError(userMsg);
      return;
    }

    try {
      setGeneratedImageResult(data);

      // If a chat conversation is active, also append directly into chat stream
      if (currentConversationId) {
        const dossier = data.research_dossier || {};
        const compsList = (dossier.components || []).slice(0, 4).map(c => `- **${c.name}** (\`${c.symbol || 'Part'}\`): ${c.spec}`).join('\n');
        const botMsg = {
          role: 'ai',
          content: `### AI Researched Engineering Schematic\n\n**Visual Title:** *${dossier.title || promptToUse}*\n\n🧠 **Research Brain:** ${data.researched_by || 'AI Model'} • 📜 **Standard:** \`${data.standard_cited || 'IEEE/ASME'}\`\n\n${compsList ? `**Key Researched Components:**\n${compsList}\n\n` : ''}*Generated natively by EngiBot Engineering Visual Engine.*`,
          model_used: `AI Visual (${data.researched_by || 'Engine'})`,
          attachment_url: data.image_url,
          attachment_type: 'image',
          file_name: data.file_name,
          file_size: data.file_size
        };
        setMessages(prev => [...prev, botMsg]);
      }
    } catch (err) {
      console.error("Image generation error:", err);
      setImageGenError(err.message || "Failed to generate image. Please try again.");
    } finally {
      setIsGeneratingImage(false);
    }
  };

  const handleSendImageToChat = () => {
    if (!generatedImageResult) return;
    const dossier = generatedImageResult.research_dossier || {};
    const compsList = (dossier.components || []).slice(0, 4).map(c => `- **${c.name}** (\`${c.symbol || 'Part'}\`): ${c.spec}`).join('\n');
    const botMsg = {
      role: 'ai',
      content: `### AI Researched Engineering Schematic\n\n**Visual Title:** *${dossier.title || generatedImageResult.prompt}*\n\n🧠 **Research Brain:** ${generatedImageResult.researched_by || 'AI Model'} • 📜 **Standard:** \`${generatedImageResult.standard_cited || 'IEEE/ASME'}\`\n\n${compsList ? `**Key Researched Components:**\n${compsList}\n\n` : ''}*Generated natively by EngiBot Engineering Visual Engine.*`,
      model_used: `AI Visual (${generatedImageResult.researched_by || 'Engine'})`,
      attachment_url: generatedImageResult.image_url,
      attachment_type: 'image',
      file_name: generatedImageResult.file_name,
      file_size: generatedImageResult.file_size
    };
    setMessages(prev => [...prev, botMsg]);
    setShowImageModal(false);
  };

  // Start a fresh chat
  const handleNewChat = (discipline = activeDiscipline) => {
    setIsMobileSidebarOpen(false);
    clearStreamTimers();
    activeStreamKeyRef.current = null;
    setIsLoading(false);
    setCurrentConversationId(null);
    setMessages([]);
    setActiveDiscipline(discipline);
    setInput('');
  };

  // Rename a conversation
  const handleRenameConversation = async (convId, e) => {
    e?.preventDefault();
    const cleanTitle = editingTitle.trim();
    if (!cleanTitle) {
      setEditingConvId(null);
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/api/conversations/${convId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ title: cleanTitle })
      });
      if (res.ok) {
        setConversations(prev => prev.map(c => c.id === convId ? { ...c, title: cleanTitle } : c));
      }
    } catch (err) {
      console.error("Failed to rename conversation:", err);
    } finally {
      setEditingConvId(null);
      setEditingTitle('');
    }
  };

  // Delete a conversation
  const handleDeleteConversation = async (convId, e) => {
    e?.stopPropagation();
    try {
      const res = await fetch(`${API_BASE}/api/conversations/${convId}`, {
        method: 'DELETE',
        headers: { ...getAuthHeaders() }
      });
      if (res.ok) {
        setConversations(prev => prev.filter(c => c.id !== convId));
        if (currentConversationId === convId) {
          handleNewChat();
        }
      }
    } catch (err) {
      console.error("Failed to delete conversation:", err);
    }
  };

  // Voice Interaction Handlers
  const toggleListening = () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      alert("Speech recognition is not supported in this browser. Please try Google Chrome, Microsoft Edge, or Android Chrome.");
      return;
    }

    if (isListening) {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch { /* ignore */ }
      }
      setIsListening(false);
      return;
    }

    try {
      dictationBaseRef.current = input.trim();
      const recognition = new SpeechRec();
      recognition.lang = resolveRecognitionLanguage();
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        const { combined } = collectSpeechTranscript(event.results);
        if (combined) {
          setInput(mergeTranscriptWithBase(dictationBaseRef.current, combined));
        }
      };

      recognition.onerror = (event) => {
        console.warn("Speech recognition error:", event.error);
        setIsListening(false);
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          alert("Microphone access was blocked. Allow microphone permission in your browser site settings.");
        } else if (event.error === 'network') {
          alert("Browser speech service hit a network error. Please check connectivity or try Chrome / typing directly.");
        } else if (event.error === 'audio-capture') {
          alert("No working microphone detected. Please check your microphone device.");
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      console.error("Speech recognition startup error:", err);
      setIsListening(false);
    }
  };

  const speakMessage = (text, index) => {
    if (!('speechSynthesis' in window)) {
      alert("Text-to-speech is not supported in this browser.");
      return;
    }

    if (speakingIndex === index) {
      window.speechSynthesis.cancel();
      setSpeakingIndex(null);
      return;
    }

    window.speechSynthesis.cancel();

    const clean = formatTextForSpeech(text);
    const chunks = splitSpeechChunks(clean, 210);
    if (chunks.length === 0) return;

    const voices = window.speechSynthesis.getVoices();
    const naturalVoice = pickPreferredVoice(voices);
    let cancelled = false;

    const speakChunk = (chunkIdx) => {
      if (cancelled || chunkIdx >= chunks.length) {
        setSpeakingIndex(null);
        return;
      }
      const utterance = new SpeechSynthesisUtterance(chunks[chunkIdx]);
      utterance.rate = 1.0;
      utterance.pitch = 1.0;
      if (naturalVoice) utterance.voice = naturalVoice;
      utterance.onend = () => speakChunk(chunkIdx + 1);
      utterance.onerror = () => {
        cancelled = true;
        setSpeakingIndex(null);
      };
      window.speechSynthesis.speak(utterance);
    };

    setSpeakingIndex(index);
    speakChunk(0);
  };

  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // File Upload Handlers
  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processSelectedFile(file);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const extractVideoKeyframes = async (file, maxFrames = 3) => {
    if (!file || typeof document === 'undefined' || typeof URL === 'undefined') return [];
    const objUrl = URL.createObjectURL(file);
    try {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.src = objUrl;

      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 4000);
        video.onloadedmetadata = () => { clearTimeout(timer); resolve(); };
        video.onerror = () => { clearTimeout(timer); reject(new Error('video error')); };
      });

      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1.0;
      const fractions = [0.12, 0.5, 0.85].slice(0, maxFrames);
      const frames = [];
      const canvas = document.createElement('canvas');
      const maxDim = 800;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth || 640, video.videoHeight || 480, 1));
      canvas.width = Math.max(160, Math.round((video.videoWidth || 640) * scale));
      canvas.height = Math.max(120, Math.round((video.videoHeight || 480) * scale));
      const ctx = canvas.getContext('2d');

      for (const frac of fractions) {
        const targetT = Math.min(Math.max(0.05, duration * frac), Math.max(0.05, duration - 0.05));
        await new Promise((resolve) => {
          const tmr = setTimeout(resolve, 1500);
          video.onseeked = () => { clearTimeout(tmr); resolve(); };
          try { video.currentTime = targetT; } catch { clearTimeout(tmr); resolve(); }
        });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          frames.push(canvas.toDataURL('image/jpeg', 0.78));
        }
      }
      return frames;
    } catch {
      return [];
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  };

  const processSelectedFile = (file) => {
    if (file.size > 25 * 1024 * 1024) {
      alert("File size exceeds 25MB limit.");
      return;
    }

    const lowName = (file.name || '').toLowerCase();
    let detectedType = 'file';
    if (file.type.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'].some(e => lowName.endsWith(e))) {
      detectedType = 'image';
    } else if (file.type.startsWith('video/') || ['.mp4', '.webm', '.mov', '.m4v', '.avi', '.mkv'].some(e => lowName.endsWith(e))) {
      detectedType = 'video';
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const base64Data = reader.result;
      const videoFrames = detectedType === 'video' ? await extractVideoKeyframes(file, 3) : null;

      const isText = file.type.startsWith('text/') ||
        ['.txt', '.py', '.c', '.cpp', '.cc', '.h', '.hpp', '.java', '.js', '.jsx', '.ts', '.tsx', '.html', '.css', '.md', '.json', '.csv', '.sql', '.xml', '.yaml', '.yml', '.log']
          .some(ext => lowName.endsWith(ext));

      if (isText) {
        const textReader = new FileReader();
        textReader.onload = () => {
          setSelectedFile({
            file,
            name: file.name,
            size: file.size,
            type: detectedType,
            mimeType: file.type || 'text/plain',
            previewUrl: detectedType === 'image' || detectedType === 'video' ? base64Data : null,
            dataBase64: base64Data,
            textContent: textReader.result?.slice(0, 16000) || '',
            videoFrames
          });
        };
        textReader.readAsText(file);
      } else {
        setSelectedFile({
          file,
          name: file.name,
          size: file.size,
          type: detectedType,
          mimeType: file.type || 'application/octet-stream',
          previewUrl: detectedType === 'image' || detectedType === 'video' ? base64Data : null,
          dataBase64: base64Data,
          textContent: '',
          videoFrames
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveFile = () => {
    setSelectedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  };

  // Countdown timer for OTP resend (Login OTP)
  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  // Countdown timer for Registration OTP resend
  useEffect(() => {
    if (regCountdown <= 0) return;
    const timer = setInterval(() => {
      setRegCountdown(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [regCountdown]);

  // Countdown timer for Forgot Password OTP resend
  useEffect(() => {
    if (forgotCountdown <= 0) return;
    const timer = setInterval(() => {
      setForgotCountdown(prev => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [forgotCountdown]);

  useEffect(() => {
    scrollToBottom()
  }, [messages, isLoading])

  // Handle Send OTP (Login OTP - for existing registered users only)
  const handleSendOtp = async (e) => {
    e?.preventDefault()
    const emailClean = emailInput.trim().toLowerCase()
    if (!emailClean) {
      setAuthAlert({ type: 'error', text: 'Please enter your Mail ID or Username.' })
      return
    }

    // Administrator manual email login trigger
    if (emailClean === 'soubhaxainnovations@gmail.com') {
      setIsSendingOtp(true)
      setAuthAlert(null)
      // Strictly enforce logged out state - never auto-open dashboard!
      setIsAdminAuthenticated(false)
      setAdminToken('')
      setAdminOtpInput('')
      setAdminMfaInput('')
      setAdminMfaToken('')
      try { localStorage.removeItem('engibot_admin_token'); } catch { }
      try {
        const res = await fetch(`${API_BASE}/api/admin/login/send-otp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: emailClean })
        })
        const data = await res.json()
        if (res.ok) {
          setAdminEmailInput(emailClean)
          setAdminLoginStep('otp')
          setAdminCountdown(60)
          setShowAdminModal(true)
          setAdminAuthAlert({ type: 'success', message: 'Administrator OTP sent to your registered email. Complete Dual-Factor authentication (OTP + MFA).' })
        } else {
          setAuthAlert({ type: 'error', text: data.detail || 'Failed to dispatch administrator OTP.' })
        }
      } catch (err) {
        setAuthAlert({ type: 'error', text: 'Error connecting to server.' })
      } finally {
        setIsSendingOtp(false)
      }
      return
    }

    setIsSendingOtp(true)
    setAuthAlert(null)

    try {
      const res = await fetch(`${API_BASE}/api/otp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailClean })
      })

      let data = null
      try {
        data = await res.json()
      } catch (e) { }

      if (!res.ok) {
        if (res.status === 404) {
          setAuthAlert({
            type: 'error',
            text: data?.detail || 'No account registered with this email address. Please click below to create your account.',
            isUnregistered: true
          })
          return
        }
        throw new Error(data?.detail || data?.message || `Failed to send verification code (${res.status})`)
      }

      setOtpStep('enter-code')
      setCountdown(45)
      setOtpInput(data?.demo_otp || '')
      setIsServerOffline(false)

      setAuthAlert({
        type: data?.demo_otp ? 'warning' : 'success',
        text: data?.message || `Verification code sent to ${emailClean}. Check your mail inbox.`
      })
    } catch (err) {
      console.error(err)
      const isConnectionErr = err.message === 'Failed to fetch' || err.message?.includes('NetworkError') || err.name === 'TypeError' || err.message?.includes('JSON');
      if (isConnectionErr) setIsServerOffline(true);
      const text = isConnectionErr
        ? 'Cannot connect to backend server. The cloud server may be waking up from sleep, please wait 15 seconds and try again.'
        : (err.message || 'Error connecting to server');
      setAuthAlert({ type: 'error', text })
    } finally {
      setIsSendingOtp(false)
    }
  }

  // Handle Verify OTP (Login OTP)
  const handleVerifyOtp = async (e) => {
    e?.preventDefault()
    const codeClean = otpInput.trim()
    if (codeClean.length !== 6) {
      setAuthAlert({ type: 'error', text: 'Please enter the 6-digit OTP code.' })
      return
    }

    const emailClean = emailInput.trim().toLowerCase()
    if (emailClean === 'soubhaxainnovations@gmail.com') {
      setIsVerifyingOtp(true)
      setAuthAlert(null)
      try {
        const res = await fetch(`${API_BASE}/api/admin/login/verify-otp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: emailClean, otp_code: codeClean })
        })
        const data = await res.json()
        if (res.ok && data.status === 'mfa_required') {
          setAdminEmailInput(emailClean)
          setAdminMfaToken(data.mfa_token)
          setAdminTotpUri(data.totp_uri || '')
          setAdminTotpSecret(data.totp_secret || '')
          setAdminLoginStep('mfa')
          setShowAdminModal(true)
          setAdminAuthAlert(null)
        } else {
          throw new Error(data.detail || 'Invalid or expired OTP code')
        }
      } catch (err) {
        setAuthAlert({ type: 'error', text: err.message || 'Error verifying OTP code.' })
      } finally {
        setIsVerifyingOtp(false)
      }
      return
    }

    setIsVerifyingOtp(true)
    setAuthAlert(null)

    try {
      const res = await fetch(`${API_BASE}/api/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailInput.trim().toLowerCase(),
          otp_code: codeClean
        })
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.detail || 'Invalid OTP code')
      }

      // Successful verification
      applyAuthenticatedSession(data)
    } catch (err) {
      console.error(err)
      const isConnectionErr = err.message === 'Failed to fetch' || err.message?.includes('NetworkError') || err.name === 'TypeError';
      if (isConnectionErr) setIsServerOffline(true);
      const text = isConnectionErr
        ? 'Cannot connect to backend server. Please verify your connection or try again in a moment.'
        : (err.message || 'Verification failed. Please try again.');
      setAuthAlert({ type: 'error', text })
    } finally {
      setIsVerifyingOtp(false)
    }
  }

  // Handle Registration Step 1: Send OTP to verify email
  const handleRegisterSendOtp = async (e) => {
    e?.preventDefault()
    setAuthAlert(null)

    const triggerAlert = (type, text) => {
      setAuthAlert({ type, text })
      setTimeout(() => {
        const bottomAlert = document.getElementById('register-bottom-alert') || document.querySelector('.auth-card')
        bottomAlert?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }, 50)
    }

    const highlightField = (elementId, message) => {
      triggerAlert('error', message)
      const el = document.getElementById(elementId) || document.querySelector(`input[name="${elementId}"]`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.focus()
        el.classList.add('input-error-highlight')
        setTimeout(() => el.classList.remove('input-error-highlight'), 2000)
      }
    }

    // Read directly from DOM to handle browser autofill desync
    const form = document.querySelector('.register-form-with-branch')
    const domFullName = form?.elements?.fullName?.value || document.getElementById('reg-fullName')?.value || ''
    const domEmail = form?.elements?.email?.value || document.getElementById('reg-email')?.value || ''
    const domDob = form?.elements?.dob?.value || document.getElementById('dob')?.value || ''
    const domUsername = form?.elements?.username?.value || document.getElementById('reg-username')?.value || ''
    const domPassword = form?.elements?.password?.value || document.getElementById('reg-password')?.value || ''

    const fullName = (regFormData.fullName || domFullName || '').trim()
    const email = (regFormData.email || domEmail || '').trim().toLowerCase()
    const dob = (regFormData.dob || domDob || '').trim()
    const username = (regFormData.username || domUsername || '').trim()
    const password = (regFormData.password || domPassword || '').trim()
    const discipline = registerBranch || regFormData.discipline || 'cse'
    const preferred_mode = registerMode || regFormData.preferred_mode || 'learn'

    // Sync any detected DOM values back into React state
    if (domFullName && !regFormData.fullName) {
      setRegFormData(prev => ({ ...prev, fullName: domFullName }))
    }

    if (!fullName) {
      highlightField('reg-fullName', 'Please enter your Full Name.')
      return
    }
    if (!email || !/\S+@\S+\.\S+/.test(email)) {
      highlightField('reg-email', 'Please enter a valid email address.')
      return
    }
    if (!dob) {
      highlightField('dob', 'Please select your Date of Birth.')
      return
    }

    // Client-side age validation (18+)
    const birthDate = new Date(dob)
    const today = new Date()
    let age = today.getFullYear() - birthDate.getFullYear()
    const m = today.getMonth() - birthDate.getMonth()
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
      age--
    }
    if (age < 18) {
      highlightField('dob', 'You must be at least 18 years old to register.')
      return
    }

    if (!username) {
      highlightField('reg-username', 'Please choose a Username.')
      return
    }
    if (!password || password.length < 4) {
      highlightField('reg-password', 'Password must be at least 4 characters long.')
      return
    }

    setIsSendingRegOtp(true)

    const payload = {
      name: fullName,
      dob,
      email,
      username,
      password,
      discipline,
      preferred_mode
    }

    try {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 35000)

      const res = await fetch(`${API_BASE}/api/register/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      })
      clearTimeout(timeoutId)

      let data = null
      try {
        data = await res.json()
      } catch (e) {
        // Non-JSON response (e.g., HTML 502/504 gateway timeout or offline)
      }

      if (!res.ok) {
        let msg = data?.detail || data?.message
        if (!msg) {
          if (res.status === 404) {
            msg = 'Backend registration endpoint not found (404). Please ensure the backend is deployed and running.'
          } else if (res.status === 502 || res.status === 503 || res.status === 504) {
            msg = 'Backend server is currently waking up from sleep (Render cold start takes ~30-45s). Please wait a moment and try again.'
          } else {
            msg = `Server returned status ${res.status}.`
          }
        }
        throw new Error(msg)
      }

      setRegStep('verify-otp')
      setRegCountdown(60)
      setRegOtpInput(data?.demo_otp || '')
      setIsServerOffline(false)

      setAuthAlert({
        type: data?.demo_otp ? 'warning' : 'success',
        text: data?.message || `Verification code sent to ${email}. Please check your mail inbox.`
      })
      setTimeout(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }, 50)
    } catch (err) {
      console.error(err)
      if (err.name === 'AbortError') {
        triggerAlert('error', 'Registration request timed out after 35 seconds. Render server may still be waking up. Please click again.')
        return
      }
      const isConnectionErr = err.message === 'Failed to fetch' || err.message?.includes('NetworkError') || err.name === 'TypeError' || err.message?.includes('JSON')
      if (isConnectionErr) setIsServerOffline(true)
      const text = isConnectionErr
        ? 'Cannot connect to backend server. The cloud server may be waking up from sleep (Render free tier cold start). Please wait 20-30 seconds and click again.'
        : (err.message || 'Error sending registration verification code.')
      triggerAlert('error', text)
    } finally {
      setIsSendingRegOtp(false)
    }
  }

  // Handle Registration Step 2: Verify OTP & Create User
  const handleRegisterVerifyOtp = async (e) => {
    e?.preventDefault()
    const codeClean = regOtpInput.trim()
    if (codeClean.length !== 6) {
      setAuthAlert({ type: 'error', text: 'Please enter the 6-digit verification code.' })
      return
    }

    setIsVerifyingRegOtp(true)
    setAuthAlert(null)

    const discipline = registerBranch || regFormData.discipline || 'cse'
    const preferred_mode = registerMode || regFormData.preferred_mode || 'learn'

    const payload = {
      name: (regFormData.fullName || '').trim(),
      dob: regFormData.dob,
      email: (regFormData.email || '').trim().toLowerCase(),
      username: (regFormData.username || '').trim(),
      password: (regFormData.password || '').trim(),
      discipline,
      preferred_mode,
      otp_code: codeClean
    }

    try {
      const res = await fetch(`${API_BASE}/api/register/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })

      let data = null
      try {
        data = await res.json()
      } catch (e) { }

      if (!res.ok) {
        throw new Error(data?.detail || data?.message || `Registration verification failed (${res.status})`)
      }

      // Successful registration & verification!
      applyAuthenticatedSession(data)
    } catch (err) {
      console.error(err)
      const isConnectionErr = err.message === 'Failed to fetch' || err.message?.includes('NetworkError') || err.name === 'TypeError' || err.message?.includes('JSON');
      if (isConnectionErr) setIsServerOffline(true);
      const text = isConnectionErr
        ? 'Cannot connect to backend server. Please make sure the backend is running.'
        : (err.message || 'Invalid or expired verification code.');
      setAuthAlert({ type: 'error', text })
    } finally {
      setIsVerifyingRegOtp(false)
    }
  }

  // Handle Password Login (Existing accounts only)
  const handlePasswordLogin = async (e) => {
    e.preventDefault()
    const form = e.target
    setIsAuthenticating(true)
    setAuthAlert(null)

    const payload = {
      username: form.username.value.trim(),
      password: form.password.value.trim()
    }

    try {
      const res = await fetch(`${API_BASE}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.detail || 'Authentication failed')
      }

      applyAuthenticatedSession(data)
    } catch (err) {
      console.error(err)
      const isConnectionErr = err.message === 'Failed to fetch' || err.message?.includes('NetworkError') || err.name === 'TypeError';
      if (isConnectionErr) setIsServerOffline(true);
      const text = isConnectionErr
        ? 'Cannot connect to backend server. Please verify your connection or try again in a moment.'
        : (err.message || 'Error connecting to server');
      setAuthAlert({ type: 'error', text })
    } finally {
      setIsAuthenticating(false)
    }
  }

  // Handle Forgot Password - Step 1: Send Reset OTP
  const handleForgotSendOtp = async (e) => {
    if (e) e.preventDefault();
    const cleanEmail = forgotEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setAuthAlert({ type: 'error', text: 'Please enter your registered email address.' });
      return;
    }
    setIsSendingForgotOtp(true);
    setAuthAlert(null);
    try {
      const res = await fetch(`${API_BASE}/api/auth/forgot-password/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      const data = await res.json();
      if (res.ok && data.status === 'success') {
        setForgotStep('reset-password');
        setForgotCountdown(60);
        setForgotOtp('');
        setForgotNewPassword('');
        setForgotConfirmPassword('');
        setAuthAlert({
          type: 'success',
          text: data.message || `Password reset code sent to ${cleanEmail}. Please check your inbox.`
        });
      } else {
        setAuthAlert({ type: 'error', text: data.detail || 'Failed to send password reset code.' });
      }
    } catch {
      setAuthAlert({ type: 'error', text: 'Cannot connect to backend server. Please verify your connection or try again in a moment.' });
    } finally {
      setIsSendingForgotOtp(false);
    }
  };

  // Handle Forgot Password - Step 2: Verify OTP & Reset Password
  const handleForgotResetPassword = async (e) => {
    if (e) e.preventDefault();
    const cleanEmail = forgotEmail.trim().toLowerCase();
    const cleanOtp = forgotOtp.trim();
    if (cleanOtp.length !== 6) {
      setAuthAlert({ type: 'error', text: 'Please enter the 6-digit verification code sent to your email.' });
      return;
    }
    if (forgotNewPassword.length < 6) {
      setAuthAlert({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setAuthAlert({ type: 'error', text: 'Passwords do not match. Please re-enter your new password.' });
      return;
    }

    setIsResettingPassword(true);
    setAuthAlert(null);
    try {
      const res = await fetch(`${API_BASE}/api/auth/forgot-password/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          otp_code: cleanOtp,
          new_password: forgotNewPassword
        })
      });
      const data = await res.json();
      if (res.ok && data.status === 'success') {
        const updatedUser = data.user;
        setUser(updatedUser);
        localStorage.setItem('chat_user', JSON.stringify(updatedUser));
        if (updatedUser.discipline) {
          const found = DISCIPLINES.find(d => d.id === updatedUser.discipline);
          if (found) setActiveDiscipline(found);
        }
        if (updatedUser.preferred_mode) {
          setActiveMode(updatedUser.preferred_mode);
        }
        setAuthAlert({ type: 'success', text: 'Password reset successful! You are now signed in.' });
      } else {
        setAuthAlert({ type: 'error', text: data.detail || 'Password reset failed. Please check the code.' });
      }
    } catch {
      setAuthAlert({ type: 'error', text: 'Cannot connect to server. Please try again in a moment.' });
    } finally {
      setIsResettingPassword(false);
    }
  };

  const fetchAccountDataSummary = async (targetUser = user) => {
    if (!targetUser?.id || !targetUser?.token) return;
    setAccountLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/user/data/summary/${targetUser.id}`, {
        headers: { Authorization: `Bearer ${targetUser.token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Could not load account data summary.');
      }
      setAccountSummary(data);
      const acct = data.account || {};
      const priv = data.privacy || {};
      setAccountForm({
        name: acct.name || targetUser.name || targetUser.username || '',
        semester: acct.semester ?? 5,
        allow_model_improvement: priv.allow_model_improvement !== false,
        save_calc_logs: priv.save_calc_logs !== false,
      });
    } catch (err) {
      setAccountNotice({ type: 'error', text: err.message || 'Unable to load account summary.' });
    } finally {
      setAccountLoading(false);
    }
  };

  const openAccountModal = (initialTab = 'profile') => {
    if (!user?.id) return;
    setAccountTab(initialTab);
    setAccountNotice(null);
    setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    setAccountForm({
      name: user.name || user.username || '',
      semester: user.semester ?? 5,
      allow_model_improvement: user.allow_model_improvement !== false,
      save_calc_logs: user.save_calc_logs !== false,
    });
    setShowAccountModal(true);
    setIsMobileSidebarOpen(false);
    fetchAccountDataSummary(user);
  };

  const handleSaveAccountPreferences = async (overrides = null) => {
    if (!user?.id) return;
    const nextForm = overrides ? { ...accountForm, ...overrides } : accountForm;
    if (!String(nextForm.name || '').trim()) {
      setAccountNotice({ type: 'error', text: 'Display name cannot be empty.' });
      return;
    }
    setAccountSaving(true);
    setAccountNotice(null);
    try {
      const res = await fetch(`${API_BASE}/api/user/account`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          user_id: user.id,
          name: String(nextForm.name).trim(),
          semester: Number(nextForm.semester) || 5,
          allow_model_improvement: Boolean(nextForm.allow_model_improvement),
          save_calc_logs: Boolean(nextForm.save_calc_logs),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Failed to update account settings.');
      }
      setAccountSummary(data);
      const acct = data.account || {};
      const priv = data.privacy || {};
      setAccountForm({
        name: acct.name || nextForm.name,
        semester: acct.semester ?? nextForm.semester,
        allow_model_improvement: priv.allow_model_improvement !== false,
        save_calc_logs: priv.save_calc_logs !== false,
      });
      setUser(prev => {
        if (!prev) return prev;
        const updated = {
          ...prev,
          name: acct.name || nextForm.name,
          semester: acct.semester ?? prev.semester,
          allow_model_improvement: priv.allow_model_improvement !== false,
          save_calc_logs: priv.save_calc_logs !== false,
        };
        try { localStorage.setItem('chat_user', JSON.stringify(updated)); } catch { }
        return updated;
      });
      setAccountNotice({ type: 'success', text: data.message || 'Account & data preferences saved.' });
    } catch (err) {
      setAccountNotice({ type: 'error', text: err.message || 'Failed to save changes.' });
    } finally {
      setAccountSaving(false);
    }
  };

  const handleChangeAccountPassword = async (e) => {
    e.preventDefault();
    if (!user?.id) return;
    if (!pwForm.currentPassword || !pwForm.newPassword) {
      setAccountNotice({ type: 'error', text: 'Please fill in your current and new passwords.' });
      return;
    }
    if (pwForm.newPassword.trim().length < 6) {
      setAccountNotice({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setAccountNotice({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }
    setAccountSaving(true);
    setAccountNotice(null);
    try {
      const res = await fetch(`${API_BASE}/api/user/account/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          user_id: user.id,
          current_password: pwForm.currentPassword,
          new_password: pwForm.newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'Could not update password.');
      }
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setAccountNotice({ type: 'success', text: data.message || 'Password updated successfully.' });
    } catch (err) {
      setAccountNotice({ type: 'error', text: err.message || 'Password update failed.' });
    } finally {
      setAccountSaving(false);
    }
  };

  const handleExportMyData = async () => {
    if (!user?.id) return;
    setIsExportingData(true);
    setAccountNotice(null);
    try {
      const res = await fetch(`${API_BASE}/api/user/data/export/${user.id}`, {
        headers: { ...getAuthHeaders() },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Failed to export your data.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `engibot-my-data-${user.id}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setAccountNotice({ type: 'success', text: 'Personal data export downloaded as JSON.' });
    } catch (err) {
      setAccountNotice({ type: 'error', text: err.message || 'Could not export personal data.' });
    } finally {
      setIsExportingData(false);
    }
  };

  const handleLogout = (skipRemote = false) => {
    if (!skipRemote) {
      const authHeaders = getAuthHeaders()
      if (authHeaders.Authorization) {
        fetch(`${API_BASE}/api/auth/logout`, {
          method: 'POST',
          headers: { ...authHeaders },
        }).catch(() => { })
      }
    }
    clearStreamTimers()
    activeStreamKeyRef.current = null
    setIsLoading(false)
    setShowAccountModal(false)
    setShowVoiceModal(false)
    setIsMobileSidebarOpen(false)
    setAccountSummary(null)
    setUser(null)
    localStorage.removeItem('chat_user')
    try { localStorage.removeItem('engibot_mode'); } catch { }
    setActiveMode('learn')
    setShowExamModal(false)
    setMessages([])
    setConversations([])
    setCurrentConversationId(null)
    setOtpStep('enter-email')
    setOtpInput('')
    setAuthAlert(null)
  }

  const handleSendMessage = async (e, options = {}) => {
    e?.preventDefault()
    const overridePrompt = typeof options?.overridePrompt === 'string' ? options.overridePrompt.trim() : ''
    const effectiveModel = typeof options?.overrideModel === 'string' && options.overrideModel ? options.overrideModel : selectedModel

    if (isLoading || isUploading) {
      options?.onStreamError?.('Still finishing the previous reply. Please wait a moment and try again.')
      return
    }
    if (!input.trim() && !selectedFile && !overridePrompt) {
      options?.onStreamError?.('Please enter or speak a question first.')
      return
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop()
      setIsListening(false)
    }

    let fileUrl = null
    let fileName = null
    let fileType = null
    let fileSize = null
    let fileText = null
    let mediaDataUrls = null

    if (selectedFile && !overridePrompt) {
      setIsUploading(true)
      try {
        const uploadRes = await fetch(`${API_BASE}/api/upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
          body: JSON.stringify({
            file_name: selectedFile.name,
            file_type: selectedFile.type,
            mime_type: selectedFile.mimeType,
            data_base64: selectedFile.dataBase64,
            user_id: user.id,
            video_frames: selectedFile.videoFrames || undefined
          })
        })
        if (!uploadRes.ok) {
          const errData = await uploadRes.json()
          throw new Error(errData.detail || 'Failed to upload file')
        }
        const uploadData = await uploadRes.json()
        fileUrl = uploadData.file_url || uploadData.attachment_url
        fileName = uploadData.file_name
        fileType = uploadData.file_type || uploadData.attachment_type
        fileSize = uploadData.file_size
        fileText = uploadData.extracted_text || selectedFile.textContent || null
        mediaDataUrls = (uploadData.media_data_urls && uploadData.media_data_urls.length > 0)
          ? uploadData.media_data_urls
          : (selectedFile.videoFrames || null)
      } catch (uploadErr) {
        console.error("Upload error:", uploadErr)
        setIsUploading(false)
        setMessages(prev => [...prev, { role: 'ai', content: `File Upload Error: ${uploadErr.message}` }])
        return
      } finally {
        setIsUploading(false)
      }
    }

    const sentMessage = overridePrompt || input.trim() || (selectedFile ? `Shared ${selectedFile.type}: ${selectedFile.name}` : '')
    const userMessage = {
      role: 'user',
      content: sentMessage,
      attachment_url: fileUrl,
      attachment_type: fileType,
      file_name: fileName,
      file_size: fileSize
    }
    const streamKey = `stream-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    const aiPlaceholder = {
      id: null,
      clientKey: streamKey,
      role: 'ai',
      content: '',
      isStreaming: true,
      feedback: 0,
    }

    clearStreamTimers()
    activeStreamKeyRef.current = streamKey
    const abortController = new AbortController()
    streamAbortRef.current = abortController

    setMessages(prev => [...prev, userMessage, aiPlaceholder])
    if (!overridePrompt) {
      setInput('')
      setSelectedFile(null)
    }
    setIsLoading(true)
    setTimeout(() => scrollToBottom('smooth'), 40)

    const isVoiceTurn = Boolean(options?.voiceMode)
    const chatPayload = {
      user_id: user.id,
      conversation_id: currentConversationId,
      message: sentMessage,
      discipline: activeDiscipline.id,
      system_instruction: typeof options?.systemInstruction === 'string' ? options.systemInstruction : '',
      voice_mode: isVoiceTurn,
      mode: activeMode,
      language: language,
      attachment_url: fileUrl,
      attachment_type: fileType,
      file_name: fileName,
      file_size: fileSize,
      file_text: fileText,
      media_data_urls: mediaDataUrls,
      model_provider: effectiveModel,
    }

    let targetText = ''
    let displayedLen = 0
    let streamFinished = false
    let donePayload = null
    let metaAttachment = null
    let resolveDrain
    const drainPromise = new Promise((resolve) => {
      resolveDrain = resolve
    })

    const finalizeStreamMessage = (finalData, finalContent) => {
      const hasContent = Boolean((finalContent || '').trim())
      const cleanedVoiceContent = hasContent && isVoiceTurn
        ? (formatVoiceCaption(finalContent) || finalContent)
        : finalContent
      const safeContent = hasContent
        ? cleanedVoiceContent
        : 'Error: No response was received from the AI service. Please tap Retry or switch models (e.g., Auto Route or Groq 120B).'
      setMessages(prev => prev.map((m) => {
        if (m.clientKey === streamKey) {
          return {
            ...m,
            id: finalData?.message_id ?? m.id,
            content: safeContent,
            model_used: finalData?.model_used || m.model_used,
            feedback: 0,
            isStreaming: false,
            attachment_url: finalData?.attachment_url ?? metaAttachment?.attachment_url ?? m.attachment_url,
            attachment_type: finalData?.attachment_type ?? metaAttachment?.attachment_type ?? m.attachment_type,
            file_name: finalData?.file_name ?? metaAttachment?.file_name ?? m.file_name,
            file_size: finalData?.file_size ?? metaAttachment?.file_size ?? m.file_size,
          }
        }
        return m
      }))
      setIsServerOffline(false)
      setServerStatusNote('')
      if (!currentConversationId && finalData?.conversation_id) {
        setCurrentConversationId(finalData.conversation_id)
      }
      if ((finalContent || '').trim()) {
        options?.onStreamComplete?.(safeContent)
      } else {
        options?.onStreamError?.('No reply text was returned by the server. Tap Retry or try another model.')
      }
      fetchConversations(false)
      setTimeout(() => scrollToBottom('smooth'), 60)
    }

    // Smooth adaptive typewriter interval (renders streamed tokens/chunks like ChatGPT)
    streamTimerRef.current = setInterval(() => {
      if (abortController.signal.aborted) {
        clearInterval(streamTimerRef.current)
        streamTimerRef.current = null
        resolveDrain()
        return
      }
      if (displayedLen < targetText.length) {
        const remaining = targetText.length - displayedLen
        const step = remaining > 260 ? Math.ceil(remaining / 7) : remaining > 80 ? 6 : remaining > 24 ? 3 : 2
        displayedLen = Math.min(targetText.length, displayedLen + step)
        const visible = targetText.slice(0, displayedLen)
        setMessages(prev =>
          prev.map(m => (m.clientKey === streamKey ? { ...m, content: visible } : m))
        )
        const nowTick = Date.now()
        if (nowTick - lastScrollTickRef.current > 180) {
          lastScrollTickRef.current = nowTick
          scrollToBottom('auto')
        }
      } else if (streamFinished) {
        clearInterval(streamTimerRef.current)
        streamTimerRef.current = null
        finalizeStreamMessage(donePayload, donePayload?.response ?? targetText)
        resolveDrain()
      }
    }, 16)

    try {
      const requestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(chatPayload),
        signal: abortController.signal,
      }

      const fetchWithColdStartRetry = async (url) => {
        let res = await fetch(url, requestInit)
        if ([502, 503, 504].includes(res.status) && !abortController.signal.aborted) {
          await new Promise(r => setTimeout(r, 1800))
          res = await fetch(url, requestInit)
        }
        return res
      }

      const extractHttpError = async (res) => {
        if (res.status === 429) {
          setIsServerOffline(true)
          const rateMsg = 'Backend server returned HTTP 429 (Render Free Tier rate limit / cooldown). Wait ~30-60 seconds or restart the backend service on Render.'
          setServerStatusNote(rateMsg)
          return rateMsg
        }
        let errMsg = `Server returned status ${res.status}`
        try {
          const ct = res.headers.get('content-type') || ''
          if (ct.includes('application/json')) {
            const err = await res.json()
            errMsg = err.detail || err.message || errMsg
          } else {
            errMsg = `Backend server error (${res.status}). Render may be waking up or rate-limited.`
          }
        } catch {
          errMsg = `Backend server unreachable (${res.status}). Please verify the backend is awake and retry.`
        }
        return errMsg
      }

      const streamRes = await fetchWithColdStartRetry(`${API_BASE}/api/chat/stream`)
      const contentType = streamRes.headers.get('content-type') || ''

      if (streamRes.status === 404 || streamRes.status === 405 || (streamRes.ok && !contentType.includes('text/event-stream'))) {
        if (streamRes.ok && contentType.includes('text/html')) {
          throw new Error('Backend proxy returned an HTML challenge or fallback page instead of chat API JSON.')
        }
        const fallbackRes = streamRes.ok
          ? streamRes
          : await fetchWithColdStartRetry(`${API_BASE}/api/chat`)
        if (!fallbackRes.ok) {
          throw new Error(await extractHttpError(fallbackRes))
        }
        const fbType = fallbackRes.headers.get('content-type') || ''
        if (!fbType.includes('application/json')) {
          throw new Error('Server returned an unexpected non-JSON response.')
        }
        const data = await fallbackRes.json()
        donePayload = data
        targetText = data.response || ''
        options?.onStreamDelta?.(targetText)
      } else if (!streamRes.ok) {
        throw new Error(await extractHttpError(streamRes))
      } else if (streamRes.body && typeof streamRes.body.getReader === 'function') {
        const reader = streamRes.body.getReader()
        const decoder = new TextDecoder('utf-8')
        let sseBuffer = ''

        const processSseChunk = (chunkText) => {
          sseBuffer += chunkText
          const blocks = sseBuffer.split(/\r?\n\r?\n/)
          sseBuffer = blocks.pop() || ''

          for (const block of blocks) {
            const lines = block.split(/\r?\n/)
            for (const line of lines) {
              const trimmed = line.trim()
              if (!trimmed.startsWith('data:')) continue
              const jsonStr = trimmed.slice(5).trim()
              if (!jsonStr || jsonStr === '[DONE]') continue
              let ev
              try {
                ev = JSON.parse(jsonStr)
              } catch {
                continue
              }
              if (ev.type === 'meta') {
                if (ev.conversation_id && !currentConversationId) {
                  setCurrentConversationId(ev.conversation_id)
                }
                if (ev.attachment_url) {
                  metaAttachment = ev
                  setMessages(prev =>
                    prev.map(m =>
                      m.clientKey === streamKey
                        ? {
                          ...m,
                          attachment_url: ev.attachment_url,
                          attachment_type: ev.attachment_type,
                          file_name: ev.file_name,
                          file_size: ev.file_size,
                        }
                        : m
                    )
                  )
                }
              } else if (ev.type === 'delta' && ev.content) {
                targetText += ev.content
                options?.onStreamDelta?.(targetText)
              } else if (ev.type === 'done') {
                donePayload = ev
                targetText = ev.response ?? targetText
                options?.onStreamDelta?.(targetText)
              } else if (ev.type === 'error') {
                throw new Error(ev.detail || 'Error generating response.')
              }
            }
          }
        }

        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          processSseChunk(decoder.decode(value, { stream: true }))
        }
        processSseChunk(decoder.decode() + '\n\n')
      }

      streamFinished = true

      await drainPromise
    } catch (error) {
      if (streamTimerRef.current) {
        clearInterval(streamTimerRef.current)
        streamTimerRef.current = null
      }
      resolveDrain()
      if (error.name === 'AbortError') {
        return
      }
      console.error('Error generating content:', error)
      const isConnectionErr = error.message === 'Failed to fetch' || error.message?.includes('NetworkError') || error.name === 'TypeError';
      if (isConnectionErr) {
        setIsServerOffline(true);
        setServerStatusNote('Cannot reach the cloud backend (engibot-n8e6.onrender.com). Render may be sleeping or rate-limited (HTTP 429).');
      }
      const msg = isConnectionErr
        ? 'Cannot reach EngiBot backend server (engibot-n8e6.onrender.com may be sleeping or temporarily rate-limited with HTTP 429). Wait a moment and tap Retry.'
        : (error.message || 'Something went wrong.');
      options?.onStreamError?.(msg)
      setMessages(prev =>
        prev.map(m =>
          m.clientKey === streamKey
            ? { ...m, content: `Error: ${msg}`, isStreaming: false }
            : m
        )
      )
    } finally {
      activeStreamKeyRef.current = null
      streamAbortRef.current = null
      setIsLoading(false)
    }
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSendMessage()
    }
  }

  // ========================================================
  // RENDER ADMINISTRATOR PORTAL MODAL (LOGIN & CONTROL CENTER)
  // ========================================================
  const renderAdminModal = () => {
    if (!showAdminModal) return null;

    return (
      <div
        className="modal-overlay admin-overlay"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setShowAdminModal(false);
          }
        }}
      >
        {!isAdminAuthenticated ? (
          /* ========================================================
             1. DUAL-FACTOR ADMIN LOGIN DIALOG (OTP & MFA)
             ======================================================== */
          <div className={`modal-content admin-login-dialog ${adminLoginStep === 'mfa' ? 'authenticator-step' : ''}`}>
            <button className="modal-close" onClick={() => {
              setShowAdminModal(false);
              setAdminLoginStep('email');
              setAdminOtpInput('');
              setAdminMfaInput('');
              setAdminMfaToken('');
              setAdminAuthAlert(null);
            }}>
              <X size={20} />
            </button>

            <div className="admin-login-header">
              <div className="admin-shield-icon">
                <ShieldCheck size={28} />
              </div>
              <h3>Administrator Portal</h3>
              <p>Dual-Factor Authentication Required (OTP & MFA)</p>
            </div>

            {adminAuthAlert && (
              <div className={`alert-banner ${adminAuthAlert.type === 'error' ? 'alert-error' : 'alert-success'}`}>
                {adminAuthAlert.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
                <span>{adminAuthAlert.message}</span>
              </div>
            )}

            {/* Step 1: Admin Email & Send OTP */}
            {adminLoginStep === 'email' && (
              <form onSubmit={handleAdminSendOtp} className="admin-step-form">
                <div className="admin-step-indicator">
                  <span className="step-tag active">Step 1: Email OTP</span>
                  <span className="step-tag">Step 2: Master MFA</span>
                </div>
                <p className="admin-step-desc">
                  Only the registered super-administrator email address is authorized for diagnostics & management.
                </p>
                <div className="input-group">
                  <label>Administrator Email Address</label>
                  <div className="input-with-icon">
                    <Mail size={16} />
                    <input
                      type="email"
                      value={adminEmailInput}
                      onChange={(e) => setAdminEmailInput(e.target.value)}
                      placeholder="Enter administrator email"
                      required
                    />
                  </div>
                </div>
                <button type="submit" className="primary-btn admin-action-btn" disabled={adminAuthLoading}>
                  {adminAuthLoading ? <RefreshCw size={16} className="spinner" /> : <Send size={16} />}
                  <span>Send Admin OTP</span>
                </button>
                <div className="admin-security-note">
                  <Lock size={12} />
                  <span>Secured with 256-bit ephemeral OTP & TOTP master MFA</span>
                </div>
              </form>
            )}

            {/* Step 2: Enter Email OTP */}
            {adminLoginStep === 'otp' && (
              <form onSubmit={handleAdminVerifyOtp} className="admin-step-form">
                <div className="admin-step-indicator">
                  <span className="step-tag active">Step 1: Enter OTP</span>
                  <span className="step-tag">Step 2: Master MFA</span>
                </div>
                <p className="admin-step-desc">
                  A 6-digit one-time code has been sent to your registered administrator email.
                </p>
                <div className="input-group">
                  <label>6-Digit Email Verification Code</label>
                  <div className="input-with-icon">
                    <Key size={16} />
                    <input
                      type="text"
                      maxLength={6}
                      value={adminOtpInput}
                      onChange={(e) => setAdminOtpInput(e.target.value.replace(/\D/g, ''))}
                      placeholder="123456"
                      className="admin-otp-input"
                      autoFocus
                      required
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="primary-btn admin-action-btn"
                  disabled={adminAuthLoading || adminOtpInput.length !== 6}
                >
                  {adminAuthLoading ? <RefreshCw size={16} className="spinner" /> : <ArrowRight size={16} />}
                  <span>Verify OTP & Proceed to MFA</span>
                </button>
                <div className="admin-form-actions">
                  <button
                    type="button"
                    className="text-btn admin-back-btn"
                    onClick={() => { setAdminLoginStep('email'); setAdminAuthAlert(null); }}
                  >
                    <ArrowLeft size={14} /> Back
                  </button>
                  <button
                    type="button"
                    className="resend-btn"
                    disabled={adminCountdown > 0 || adminAuthLoading}
                    onClick={handleAdminSendOtp}
                  >
                    <RefreshCw size={13} className={adminAuthLoading ? "spinner" : ""} />
                    {adminCountdown > 0 ? `Resend (${adminCountdown}s)` : 'Resend OTP'}
                  </button>
                </div>
              </form>
            )}

            {/* Step 2: Authenticator App (TOTP MFA with QR Code) */}
            {adminLoginStep === 'mfa' && (
              <form onSubmit={handleAdminVerifyMfa} className="admin-step-form admin-mfa-authenticator-form">
                <div className="admin-step-indicator">
                  <span className="step-tag completed">✓ 1. Email OTP Verified</span>
                  <span className="step-tag active">Step 2: Authenticator MFA</span>
                </div>

                <div className="mfa-authenticator-header">
                  <div className="mfa-auth-icon-badge">
                    <QrCode size={22} />
                  </div>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '1.02rem', color: 'var(--text-primary)', fontWeight: 700 }}>
                      Connect Authenticator App
                    </h4>
                    <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      Google Authenticator • Microsoft Authenticator • Apple Passwords
                    </p>
                  </div>
                </div>

                <div className="mfa-qr-section">
                  <div className="mfa-qr-canvas-box">
                    {adminTotpUri ? (
                      <QRCodeSVG
                        value={adminTotpUri}
                        size={170}
                        level="M"
                        includeMargin={true}
                      />
                    ) : (
                      <div className="mfa-qr-loading">
                        <RefreshCw size={24} className="spinner" />
                        <span>Generating QR Code...</span>
                      </div>
                    )}
                  </div>

                  <div className="mfa-setup-steps">
                    <div className="mfa-step-item">
                      <span className="mfa-step-num">1</span>
                      <span>Open <strong>Google Authenticator</strong> or <strong>Microsoft Authenticator</strong> on your phone.</span>
                    </div>
                    <div className="mfa-step-item">
                      <span className="mfa-step-num">2</span>
                      <span>Tap <strong>+</strong> and scan the QR code to add <strong>EngiBot SuperAdmin</strong>.</span>
                    </div>
                    <div className="mfa-step-item">
                      <span className="mfa-step-num">3</span>
                      <span>Enter the rolling 6-digit verification code below.</span>
                    </div>

                    {adminTotpSecret && (
                      <div className="mfa-manual-key-box">
                        <div className="mfa-manual-key-header">
                          <span className="mfa-manual-key-title">Manual Secret Key (if cannot scan):</span>
                          <button
                            type="button"
                            className="mfa-copy-key-btn"
                            onClick={() => {
                              try {
                                navigator.clipboard.writeText(adminTotpSecret);
                                setCopiedSecret(true);
                                setTimeout(() => setCopiedSecret(false), 2200);
                              } catch { }
                            }}
                          >
                            {copiedSecret ? <Check size={12} color="#10b981" /> : <Copy size={12} />}
                            <span>{copiedSecret ? 'Copied' : 'Copy Key'}</span>
                          </button>
                        </div>
                        <code className="mfa-secret-code">{adminTotpSecret}</code>
                      </div>
                    )}
                  </div>
                </div>

                <div className="input-group" style={{ marginTop: '0.75rem' }}>
                  <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>6-Digit Authenticator Code</span>
                    <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Changes every 30s</span>
                  </label>
                  <div className="input-with-icon">
                    <Lock size={16} />
                    <input
                      type="text"
                      className="admin-mfa-code-input"
                      value={adminMfaInput}
                      onChange={(e) => setAdminMfaInput(e.target.value.replace(/[^0-9A-Za-z-]/g, '').slice(0, 10))}
                      placeholder="••••••"
                      maxLength={10}
                      inputMode="numeric"
                      autoFocus
                      required
                    />
                  </div>
                  <span className="input-hint">
                    Enter the dynamic 6-digit rolling code shown in your Authenticator app.
                  </span>
                </div>

                <button
                  type="submit"
                  className="primary-btn admin-action-btn"
                  disabled={adminAuthLoading || !adminMfaInput.trim()}
                >
                  {adminAuthLoading ? <RefreshCw size={16} className="spinner" /> : <ShieldCheck size={16} />}
                  <span>Verify Authenticator & Enter Admin Console</span>
                </button>

                <div className="admin-form-actions">
                  <button
                    type="button"
                    className="text-btn admin-back-btn"
                    onClick={() => { setAdminLoginStep('otp'); setAdminAuthAlert(null); }}
                  >
                    <ArrowLeft size={14} /> Back to OTP
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          /* ========================================================
             2. FULL-FEATURED ADMINISTRATOR DASHBOARD (4 TABS)
             ======================================================== */
          <div className="modal-content admin-dashboard-dialog wide-dialog">
            {/* Dashboard Header */}
            <div className="admin-dash-header">
              <div className="admin-dash-title-group">
                <div className="admin-shield-badge">
                  <ShieldCheck size={24} />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h3 style={{ margin: 0, fontSize: '1.3rem' }}>EngiBot Administrator Control Center</h3>
                    <span className="admin-status-live-chip">● Live Production</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    Enterprise Diagnostics, Multi-Branch AI Routing Governance & User Audit Controls
                  </p>
                </div>
              </div>

              <div className="admin-dash-controls">
                <div className="admin-user-pill">
                  <span className="admin-dot pulse-green"></span>
                  <span className="admin-mail-text">{adminAuthEmail || 'Administrator'}</span>
                  <span className="admin-role-tag">Super Admin</span>
                </div>
                <button
                  type="button"
                  className="admin-dash-btn"
                  onClick={() => fetchAdminData(adminTab, adminToken)}
                  title="Refresh Data"
                >
                  <RefreshCw size={14} className={adminLoadingData ? "spinner" : ""} />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  className="admin-dash-btn logout"
                  onClick={handleAdminLogout}
                  title="Sign Out of Admin Portal"
                >
                  <LogOut size={14} />
                  <span>Logout</span>
                </button>
                <button className="modal-close" onClick={() => setShowAdminModal(false)}>
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Tab Navigation */}
            <div className="admin-tabs-nav">
              <button
                type="button"
                className={`admin-tab-item ${adminTab === 'analytics' ? 'active' : ''}`}
                onClick={() => handleSwitchAdminTab('analytics')}
              >
                <BarChart3 size={16} />
                <span>Dashboard & Analytics</span>
              </button>
              <button
                type="button"
                className={`admin-tab-item ${adminTab === 'config' ? 'active' : ''}`}
                onClick={() => handleSwitchAdminTab('config')}
              >
                <SlidersHorizontal size={16} />
                <span>Bot Config & Prompts</span>
              </button>
              <button
                type="button"
                className={`admin-tab-item ${adminTab === 'conversations' ? 'active' : ''}`}
                onClick={() => handleSwitchAdminTab('conversations')}
              >
                <MessageSquare size={16} />
                <span>Chat Transcripts</span>
              </button>
              <button
                type="button"
                className={`admin-tab-item ${adminTab === 'users' ? 'active' : ''}`}
                onClick={() => handleSwitchAdminTab('users')}
              >
                <Users size={16} />
                <span>User Management</span>
              </button>
              <button
                type="button"
                className={`admin-tab-item ${adminTab === 'kb' ? 'active' : ''}`}
                onClick={() => handleSwitchAdminTab('kb')}
              >
                <BookOpen size={16} />
                <span>Standards & KB</span>
              </button>
              <button
                type="button"
                className={`admin-tab-item ${adminTab === 'security' ? 'active' : ''}`}
                onClick={() => handleSwitchAdminTab('security')}
              >
                <Shield size={16} />
                <span>Security & Audit</span>
              </button>
              <button
                type="button"
                className={`admin-tab-item ${adminTab === 'billing' ? 'active' : ''}`}
                onClick={() => handleSwitchAdminTab('billing')}
              >
                <CreditCard size={16} />
                <span>Billing & System</span>
              </button>
              <button
                type="button"
                className={`admin-tab-item ${adminTab === 'autotrain' ? 'active' : ''}`}
                onClick={() => handleSwitchAdminTab('autotrain')}
              >
                <Sparkles size={16} />
                <span>Auto-Training</span>
              </button>
            </div>

            {/* Action Notice Toast */}
            {adminActionNotice && (
              <div className={`admin-notice ${adminActionNotice.type === 'error' ? 'notice-error' : 'notice-success'}`}>
                {adminActionNotice.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
                <span>{adminActionNotice.message}</span>
                <button onClick={() => setAdminActionNotice(null)} className="notice-dismiss"><X size={12} /></button>
              </div>
            )}

            {/* Loading Indicator */}
            {adminLoadingData && (
              <div className="admin-loading-bar">
                <RefreshCw size={14} className="spinner" />
                <span>Loading latest administrator analytics...</span>
              </div>
            )}

            {/* ========================================================
               TAB 1: DASHBOARD & ANALYTICS
               ======================================================== */}
            {adminTab === 'analytics' && (
              <div className="admin-tab-pane">
                {/* Executive KPI Cards */}
                <div className="admin-kpi-grid">
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Total Conversations</span>
                      <MessageSquare size={18} className="kpi-icon blue" />
                    </div>
                    <div className="admin-kpi-value">{adminPerformanceData?.total_conversations ?? adminPerformanceData?.metrics?.total_conversations ?? 0}</div>
                    <div className="admin-kpi-subtext">Engaged student & engineer sessions</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Total Messages Handled</span>
                      <Zap size={18} className="kpi-icon amber" />
                    </div>
                    <div className="admin-kpi-value">{adminPerformanceData?.total_messages ?? adminPerformanceData?.metrics?.total_messages ?? 0}</div>
                    <div className="admin-kpi-subtext">{adminPerformanceData?.metrics?.queries_processed ?? 0} user prompts • {adminPerformanceData?.metrics?.calculator_executions ?? 0} calcs</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Active Verified Users</span>
                      <Users size={18} className="kpi-icon green" />
                    </div>
                    <div className="admin-kpi-value">{adminUsersData?.active_users ?? 0}</div>
                    <div className="admin-kpi-subtext">Total registered: {adminUsersData?.total_users ?? 0}</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Query Resolution Rate</span>
                      <CheckCircle2 size={18} className="kpi-icon green" />
                    </div>
                    <div className="admin-kpi-value" style={{ color: '#16a34a' }}>
                      {adminPerformanceData?.resolution_rate_pct != null ? `${adminPerformanceData.resolution_rate_pct}%` : '—'}
                    </div>
                    <div className="admin-kpi-subtext">
                      Guard blocks: {adminPerformanceData?.blocked_queries_count ?? 0} • Errors: {adminPerformanceData?.metrics?.error_rate_pct ?? 0}%
                    </div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Avg Inference Latency</span>
                      <Clock size={18} className="kpi-icon purple" />
                    </div>
                    <div className="admin-kpi-value">
                      {adminPerformanceData?.avg_latency_ms > 0 ? `${adminPerformanceData.avg_latency_ms}ms` : 'No data yet'}
                    </div>
                    <div className="admin-kpi-subtext">{adminPerformanceData?.metrics?.tracked_requests ?? 0} tracked AI inference requests</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>User Satisfaction (CSAT)</span>
                      <Sparkles size={18} className="kpi-icon amber" />
                    </div>
                    <div className="admin-kpi-value" style={{ color: '#f59e0b' }}>
                      {adminPerformanceData?.csat_score != null ? `${adminPerformanceData.csat_score} / 5.0 ⭐` : 'No ratings yet'}
                    </div>
                    <div className="admin-kpi-subtext">
                      {adminPerformanceData?.feedback_count > 0
                        ? `${adminPerformanceData.positive_feedback_pct}% positive (${adminPerformanceData.feedback_count} rated)`
                        : 'Waiting for user 👍 / 👎 ratings'}
                    </div>
                  </div>
                </div>

                {/* Visual Analytics Graphs Grid */}
                <div className="admin-graphs-grid" style={{ marginTop: '1.5rem' }}>
                  {/* Graph 1: 24-Hour Query Load Curve */}
                  <div className="admin-graph-card">
                    <div className="admin-graph-card-header">
                      <div>
                        <h5>24-Hour Query Traffic Curve</h5>
                        <p>Hourly system query throughput and API requests</p>
                      </div>
                      <span className="graph-badge">Live Trend</span>
                    </div>

                    <div className="admin-svg-container">
                      {(() => {
                        const traffic = adminAnalyticsData?.hourly_traffic || [];
                        if (traffic.length === 0) {
                          return (
                            <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                              No hourly query traffic recorded yet.
                            </div>
                          );
                        }

                        const maxQ = Math.max(...traffic.map(t => t.queries), 10);
                        const width = 560;
                        const height = 180;
                        const padL = 40;
                        const padR = 20;
                        const padT = 20;
                        const padB = 30;
                        const chartW = width - padL - padR;
                        const chartH = height - padT - padB;

                        const points = traffic.map((t, i) => {
                          const x = padL + (i / Math.max(traffic.length - 1, 1)) * chartW;
                          const y = padT + chartH - (t.queries / maxQ) * chartH;
                          return { x, y, ...t };
                        });

                        const pathD = points.reduce((acc, p, i) => {
                          return i === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`;
                        }, '');

                        const areaD = `${pathD} L ${points[points.length - 1].x} ${padT + chartH} L ${points[0].x} ${padT + chartH} Z`;

                        return (
                          <svg viewBox={`0 0 ${width} ${height}`} className="admin-chart-svg">
                            <defs>
                              <linearGradient id="trafficGradAna" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.45" />
                                <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.0" />
                              </linearGradient>
                            </defs>
                            {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                              const y = padT + chartH * (1 - ratio);
                              return (
                                <g key={idx}>
                                  <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                                  <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#94a3b8">
                                    {Math.round(maxQ * ratio)}
                                  </text>
                                </g>
                              );
                            })}
                            <path d={areaD} fill="url(#trafficGradAna)" />
                            <path d={pathD} fill="none" stroke="#2563eb" strokeWidth="2.5" strokeLinecap="round" />
                            {points.map((p, idx) => (
                              <g key={idx}>
                                <circle cx={p.x} cy={p.y} r="4" fill="#ffffff" stroke="#2563eb" strokeWidth="2" />
                                <text x={p.x} y={height - 8} textAnchor="middle" fontSize="9" fill="#64748b">
                                  {p.hour}
                                </text>
                              </g>
                            ))}
                          </svg>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Graph 2: Model Latency Benchmark */}
                  <div className="admin-graph-card">
                    <div className="admin-graph-card-header">
                      <div>
                        <h5>Model Latency Benchmark (ms)</h5>
                        <p>Sub-second Groq 120B vs OpenRouter Cloud Backup</p>
                      </div>
                      <div className="graph-dual-legend">
                        <span className="legend-tag groq">● Groq 120B</span>
                        <span className="legend-tag openrouter">● OpenRouter</span>
                      </div>
                    </div>

                    <div className="admin-svg-container">
                      {(() => {
                        const latency = adminAnalyticsData?.latency_comparison || [];
                        const hasRealLatency = latency.some(d => (d.groq_ms || 0) > 0 || (d.openrouter_ms || 0) > 0);
                        if (!latency.length || !hasRealLatency) {
                          return (
                            <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                              No AI inference latency telemetry recorded yet. Send chat prompts to measure latency.
                            </div>
                          );
                        }

                        const maxMs = Math.max(...latency.map(d => Math.max(d.groq_ms || 0, d.openrouter_ms || 0)), 500);
                        const width = 560;
                        const height = 180;
                        const padL = 45;
                        const padR = 20;
                        const padT = 20;
                        const padB = 30;
                        const chartW = width - padL - padR;
                        const chartH = height - padT - padB;

                        const groqPoints = latency.map((d, i) => {
                          const x = padL + (i / Math.max(latency.length - 1, 1)) * chartW;
                          const y = padT + chartH - ((d.groq_ms || 0) / maxMs) * chartH;
                          return { x, y, val: d.groq_ms || 0 };
                        });

                        const orPoints = latency.map((d, i) => {
                          const x = padL + (i / Math.max(latency.length - 1, 1)) * chartW;
                          const y = padT + chartH - ((d.openrouter_ms || 0) / maxMs) * chartH;
                          return { x, y, val: d.openrouter_ms || 0 };
                        });

                        const groqD = groqPoints.reduce((acc, p, i) => i === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`, '');
                        const orD = orPoints.reduce((acc, p, i) => i === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`, '');

                        return (
                          <svg viewBox={`0 0 ${width} ${height}`} className="admin-chart-svg">
                            {[0, 0.25, 0.5, 0.75, 1].map((ratio, idx) => {
                              const ms = Math.round(maxMs * ratio);
                              const y = padT + chartH * (1 - ratio);
                              return (
                                <g key={idx}>
                                  <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                                  <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#94a3b8">
                                    {ms}ms
                                  </text>
                                </g>
                              );
                            })}
                            <path d={orD} fill="none" stroke="#3b82f6" strokeWidth="2.2" />
                            <path d={groqD} fill="none" stroke="#f59e0b" strokeWidth="2.5" />
                            {groqPoints.map((p, idx) => (
                              <circle key={idx} cx={p.x} cy={p.y} r="3.5" fill="#f59e0b" stroke="#ffffff" strokeWidth="1.5" />
                            ))}
                            {orPoints.map((p, idx) => (
                              <circle key={idx} cx={p.x} cy={p.y} r="3.5" fill="#3b82f6" stroke="#ffffff" strokeWidth="1.5" />
                            ))}
                            {latency.map((d, i) => {
                              const x = padL + (i / Math.max(latency.length - 1, 1)) * chartW;
                              return (
                                <text key={i} x={x} y={height - 8} textAnchor="middle" fontSize="9" fill="#64748b">
                                  #{d.sample}
                                </text>
                              );
                            })}
                          </svg>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Graph 3: Branch Query Distribution */}
                  <div className="admin-graph-card">
                    <div className="admin-graph-card-header">
                      <div>
                        <h5>Discipline Query Distribution Share</h5>
                        <p>Share of total engineering questions across departments</p>
                      </div>
                      <span className="graph-badge">6 Branches</span>
                    </div>

                    <div className="admin-branch-bars">
                      {(adminAnalyticsData?.branch_distribution || []).length === 0 ? (
                        <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                          No branch query distribution recorded yet.
                        </div>
                      ) : (
                        adminAnalyticsData.branch_distribution.map((b) => (
                          <div key={b.id} className="admin-branch-bar-item">
                            <div className="bar-labels">
                              <span className="bar-name">{b.label}</span>
                              <span className="bar-stat"><strong>{b.count}</strong> queries ({b.percentage}%)</span>
                            </div>
                            <div className="bar-track">
                              <div
                                className={`bar-fill branch-fill-${b.id}`}
                                style={{ width: `${b.percentage > 0 ? Math.max(b.percentage, 4) : 0}%` }}
                              ></div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Graph 4: Operating Mode Distribution */}
                  <div className="admin-graph-card">
                    <div className="admin-graph-card-header">
                      <div>
                        <h5>Operating Mode Engagement</h5>
                        <p>Distribution of Students vs Field Engineers</p>
                      </div>
                      <span className="graph-badge">Role Ratio</span>
                    </div>

                    <div className="mode-engagement-content">
                      <div className="mode-donut-wrap">
                        {(() => {
                          const mData = adminAnalyticsData?.mode_distribution || {
                            learn_pct: 0,
                            work_pct: 0,
                            learn_count: 0,
                            work_count: 0
                          };
                          const lPct = mData.learn_pct ?? 0;
                          const strokeDasharray = `${lPct} ${100 - lPct}`;
                          return (
                            <div className="donut-box">
                              <svg viewBox="0 0 36 36" className="donut-svg">
                                <path
                                  className="donut-bg"
                                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                  fill="none"
                                  stroke="#f59e0b"
                                  strokeWidth="3.5"
                                />
                                <path
                                  className="donut-ring"
                                  strokeDasharray={strokeDasharray}
                                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                  fill="none"
                                  stroke="#2563eb"
                                  strokeWidth="3.5"
                                  strokeLinecap="round"
                                />
                              </svg>
                              <div className="donut-center-label">
                                <strong>{lPct}%</strong>
                                <span>Students</span>
                              </div>
                            </div>
                          );
                        })()}
                      </div>

                      <div className="mode-legend-list">
                        <div className="mode-legend-row">
                          <div className="legend-box-color blue"></div>
                          <div>
                            <strong>Learn Mode (Step-by-step)</strong>
                            <p>Syllabus learning, exam prep & step-by-step tutoring</p>
                          </div>
                          <span className="mode-badge-pct">
                            {adminAnalyticsData?.mode_distribution?.learn_pct ?? 0}% ({adminAnalyticsData?.mode_distribution?.learn_count ?? 0})
                          </span>
                        </div>
                        <div className="mode-legend-row">
                          <div className="legend-box-color amber"></div>
                          <div>
                            <strong>Work Mode (Field Engineer)</strong>
                            <p>Fast calculations, code citations & deterministic logs</p>
                          </div>
                          <span className="mode-badge-pct">
                            {adminAnalyticsData?.mode_distribution?.work_pct ?? 0}% ({adminAnalyticsData?.mode_distribution?.work_count ?? 0})
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Confusion Matrix Section */}
                <h4 className="admin-section-heading" style={{ marginTop: '2rem' }}>
                  Branch Intent Classification & Domain Boundary Confusion Matrix
                </h4>
                <div className="cm-wrapper">
                  <div className="cm-matrix-card">
                    <div className="cm-table-responsive">
                      <table className="cm-table">
                        <thead>
                          <tr>
                            <th className="cm-corner-cell">
                              <span className="cm-corner-actual">Actual \</span>
                              <span className="cm-corner-pred">Predicted</span>
                            </th>
                            {(adminConfusionData?.classes || ['CSE', 'Civil', 'ECE', 'EEE', 'Mech', 'General']).map((cls, idx) => {
                              const clsId = adminConfusionData?.class_ids?.[idx] || cls.split(' ')[0].toLowerCase();
                              return (
                                <th key={idx} className="cm-col-header">
                                  <span className={`disc-pill disc-${clsId}`}>{clsId.toUpperCase()}</span>
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody>
                          {(() => {
                            const matrix = adminConfusionData?.matrix || [];
                            const classes = adminConfusionData?.classes || ['CSE', 'Civil', 'ECE', 'EEE', 'Mech', 'General'];

                            if (matrix.length === 0) {
                              return (
                                <tr>
                                  <td colSpan={classes.length + 1} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)' }}>
                                    No confusion matrix telemetry collected yet.
                                  </td>
                                </tr>
                              );
                            }

                            return matrix.map((row, rIdx) => (
                              <tr key={rIdx}>
                                <td className="cm-row-label">
                                  <strong>{classes[rIdx]}</strong>
                                </td>
                                {row.map((val, cIdx) => {
                                  const isDiagonal = rIdx === cIdx;
                                  return (
                                    <td
                                      key={cIdx}
                                      className={`cm-cell ${isDiagonal ? 'diagonal' : val > 0 ? 'mismatch' : 'zero'}`}
                                      title={`Actual: ${classes[rIdx]} | Predicted: ${classes[cIdx]} = ${val} queries`}
                                    >
                                      <div className="cm-cell-inner">
                                        <span className="cm-val">{val}</span>
                                        {isDiagonal && <span className="cm-check">✔</span>}
                                      </div>
                                    </td>
                                  );
                                })}
                              </tr>
                            ));
                          })()}
                        </tbody>
                      </table>
                    </div>

                    <div className="cm-legend">
                      <div className="cm-legend-item">
                        <span className="cm-legend-swatch diag"></span>
                        <span>Diagonal: True Positives (High Confidence Match)</span>
                      </div>
                      <div className="cm-legend-item">
                        <span className="cm-legend-swatch mismatch"></span>
                        <span>Off-Diagonal: Domain Boundary Enforcement Intercepts</span>
                      </div>
                    </div>
                  </div>

                  <div className="cm-metrics-card">
                    <h5>Per-Discipline Performance Breakdown</h5>
                    <table className="cm-class-table">
                      <thead>
                        <tr>
                          <th>Branch</th>
                          <th>Support</th>
                          <th>Precision</th>
                          <th>Recall</th>
                          <th>F1-Score</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(adminConfusionData?.per_class || []).length === 0 ? (
                          <tr>
                            <td colSpan={5} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)' }}>
                              No per-branch classification telemetry yet.
                            </td>
                          </tr>
                        ) : (
                          adminConfusionData.per_class.map((item, idx) => (
                            <tr key={idx}>
                              <td>
                                <span className={`disc-badge disc-${item.discipline_id}`}>
                                  {item.name}
                                </span>
                              </td>
                              <td>{item.support}</td>
                              <td>
                                <div className="cm-score-cell">
                                  <span>{item.precision}%</span>
                                  <div className="cm-bar"><div style={{ width: `${item.precision}%` }}></div></div>
                                </div>
                              </td>
                              <td>
                                <div className="cm-score-cell">
                                  <span>{item.recall}%</span>
                                  <div className="cm-bar"><div style={{ width: `${item.recall}%` }}></div></div>
                                </div>
                              </td>
                              <td>
                                <strong style={{ color: '#2563eb' }}>{item.f1_score}%</strong>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================
               TAB 2: BOT CONFIGURATION & PROMPT TRAINING
               ======================================================== */}
            {adminTab === 'config' && (
              <div className="admin-tab-pane">
                <form onSubmit={handleSaveConfig} className="admin-config-container">
                  <div className="admin-config-grid">
                    {/* Hyperparameters Card */}
                    <div className="admin-graph-card">
                      <div className="admin-graph-card-header">
                        <div>
                          <h5>Model & Generation Hyperparameters</h5>
                          <p>Runtime LLM parameters for deterministic engineering responses</p>
                        </div>
                        <SlidersHorizontal size={18} className="kpi-icon blue" />
                      </div>

                      <div className="admin-config-fields">
                        <div className="admin-field-row">
                          <label>Active Primary Model Engine</label>
                          <select
                            value={adminConfigForm.default_model}
                            onChange={(e) => setAdminConfigForm(prev => ({ ...prev, default_model: e.target.value }))}
                            className="admin-select-input"
                          >
                            {adminConfigData?.models_available?.length ? (
                              adminConfigData.models_available.map(m => (
                                <option key={m.id} value={m.id}>{m.name} ({m.provider})</option>
                              ))
                            ) : (
                              <>
                                <option value="auto">Auto-Select (Groq 120B Flagship with OpenRouter Backup)</option>
                                <option value="groq">Groq 120B (openai/gpt-oss-120b)</option>
                                <option value="qwen">Qwen 3.8 27B (Groq LPU)</option>
                                <option value="gemma">Google Gemma 4 (Edge Gallery Core)</option>
                                <option value="nemotron-ultra">NVIDIA Nemotron 3 Ultra 550B (OpenRouter)</option>
                                <option value="nemotron-omni">NVIDIA Nemotron 3 Nano Omni 30B (OpenRouter)</option>
                                <option value="cohere-code">Meta Muse Ember 1.1 Code (OpenRouter)</option>
                                <option value="openrouter">Nemotron 3.5 Cloud (Lightning / Super VL)</option>
                                <option value="ollama">EngiBot Custom (Ollama Local)</option>
                              </>
                            )}
                          </select>
                        </div>

                        <div className="admin-field-row" style={{ marginTop: '1rem' }}>
                          <div className="slider-label-row">
                            <label>Temperature (Sampling Randomness)</label>
                            <strong className="slider-val">{adminConfigForm.temperature}</strong>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.05"
                            value={adminConfigForm.temperature}
                            onChange={(e) => setAdminConfigForm(prev => ({ ...prev, temperature: parseFloat(e.target.value) }))}
                            className="admin-range-slider"
                          />
                          <span className="slider-subtext">0.1 - 0.3 recommended for deterministic calculations & IS/ASME codes</span>
                        </div>

                        <div className="admin-field-row" style={{ marginTop: '1rem' }}>
                          <div className="slider-label-row">
                            <label>Max Generation Tokens</label>
                            <strong className="slider-val">{adminConfigForm.max_tokens} tokens</strong>
                          </div>
                          <input
                            type="range"
                            min="512"
                            max="8192"
                            step="256"
                            value={adminConfigForm.max_tokens}
                            onChange={(e) => setAdminConfigForm(prev => ({ ...prev, max_tokens: parseInt(e.target.value) }))}
                            className="admin-range-slider"
                          />
                          <span className="slider-subtext">Limits output length for technical explanations and multi-step derivations</span>
                        </div>

                        <div className="admin-field-row" style={{ marginTop: '1rem' }}>
                          <div className="slider-label-row">
                            <label>Top-P (Nucleus Sampling)</label>
                            <strong className="slider-val">{adminConfigForm.top_p}</strong>
                          </div>
                          <input
                            type="range"
                            min="0.1"
                            max="1"
                            step="0.05"
                            value={adminConfigForm.top_p}
                            onChange={(e) => setAdminConfigForm(prev => ({ ...prev, top_p: parseFloat(e.target.value) }))}
                            className="admin-range-slider"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Safety, Boundary & Privacy Card */}
                    <div className="admin-graph-card">
                      <div className="admin-graph-card-header">
                        <div>
                          <h5>Safety, Boundary Guards & Compliance</h5>
                          <p>Policy enforcement and cross-discipline isolation</p>
                        </div>
                        <Shield size={18} className="kpi-icon green" />
                      </div>

                      <div className="admin-config-toggles">
                        <label className="admin-toggle-row">
                          <input
                            type="checkbox"
                            checked={adminConfigForm.boundary_enforcement}
                            onChange={(e) => setAdminConfigForm(prev => ({ ...prev, boundary_enforcement: e.target.checked }))}
                          />
                          <div>
                            <strong>Domain Boundary Enforcement</strong>
                            <p>Strictly isolates branches (e.g. intercepts Civil queries submitted in Computer Science branch).</p>
                          </div>
                        </label>

                        <label className="admin-toggle-row">
                          <input
                            type="checkbox"
                            checked={adminConfigForm.pii_masking}
                            onChange={(e) => setAdminConfigForm(prev => ({ ...prev, pii_masking: e.target.checked }))}
                          />
                          <div>
                            <strong>PII Masking & Privacy Anonymization</strong>
                            <p>Redacts personal emails, phone numbers, and student IDs from stored transcripts.</p>
                          </div>
                        </label>

                        <label className="admin-toggle-row">
                          <input
                            type="checkbox"
                            checked={adminConfigForm.content_moderation}
                            onChange={(e) => setAdminConfigForm(prev => ({ ...prev, content_moderation: e.target.checked }))}
                          />
                          <div>
                            <strong>Content Moderation & Anti-Injection</strong>
                            <p>Automated filter against jailbreaks, off-syllabus topics, and non-academic content.</p>
                          </div>
                        </label>
                      </div>

                      <div style={{ marginTop: '1.25rem' }}>
                        <div className="admin-field-row">
                          <label>Custom Welcome Greeting</label>
                          <input
                            type="text"
                            value={adminConfigForm.custom_greeting}
                            onChange={(e) => setAdminConfigForm(prev => ({ ...prev, custom_greeting: e.target.value }))}
                            placeholder="Welcome to EngiBot! How can I assist your engineering study or field calculations today?"
                            className="admin-text-input"
                          />
                        </div>

                        <div className="admin-field-row" style={{ marginTop: '0.75rem' }}>
                          <label>Fallback / 'Didn't Understand' Message</label>
                          <textarea
                            rows={2}
                            value={adminConfigForm.fallback_message}
                            onChange={(e) => setAdminConfigForm(prev => ({ ...prev, fallback_message: e.target.value }))}
                            placeholder="I apologize, but this topic appears outside your selected engineering branch..."
                            className="admin-textarea"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Discipline System Prompts Studio */}
                  <div className="admin-graph-card" style={{ marginTop: '1.25rem' }}>
                    <div className="admin-graph-card-header">
                      <div>
                        <h5>Discipline-Specific System Prompts Studio</h5>
                        <p>Fine-tune domain instructions, calculation constraints, and standards citations</p>
                      </div>
                      <span className="graph-badge">Hot-Reload Active</span>
                    </div>

                    <div className="admin-prompt-branch-nav">
                      {[
                        { id: 'cse', name: 'Computer Science (CSE)' },
                        { id: 'civil', name: 'Civil Engineering' },
                        { id: 'ece', name: 'Electronics (ECE)' },
                        { id: 'eee', name: 'Electrical (EEE)' },
                        { id: 'mech', name: 'Mechanical (Mech)' },
                        { id: 'general', name: 'General Engineering' }
                      ].map(b => (
                        <button
                          key={b.id}
                          type="button"
                          className={`prompt-branch-btn ${adminActivePromptBranch === b.id ? 'active' : ''}`}
                          onClick={() => setAdminActivePromptBranch(b.id)}
                        >
                          {b.name}
                        </button>
                      ))}
                    </div>

                    <div style={{ marginTop: '0.75rem' }}>
                      <textarea
                        rows={8}
                        className="admin-textarea prompt-editor"
                        value={adminConfigForm.prompts?.[adminActivePromptBranch] || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAdminConfigForm(prev => ({
                            ...prev,
                            prompts: {
                              ...prev.prompts,
                              [adminActivePromptBranch]: val
                            }
                          }));
                        }}
                        placeholder={`System instructions for ${adminActivePromptBranch.toUpperCase()} discipline...`}
                      />
                      <span className="slider-subtext">
                        Modifying instructions updates the system prompt immediately on the next inference turn across all users.
                      </span>
                    </div>
                  </div>

                  <div className="admin-config-actions" style={{ marginTop: '1.25rem', display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="submit"
                      disabled={adminConfigSaving}
                      className="btn-primary"
                      style={{ padding: '0.7rem 1.8rem', display: 'flex', alignItems: 'center', gap: '8px' }}
                    >
                      {adminConfigSaving ? <RefreshCw size={15} className="spinner" /> : <CheckCircle2 size={15} />}
                      <span>{adminConfigSaving ? 'Saving Configurations...' : 'Save Bot Configuration & Prompts'}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* ========================================================
               TAB 3: CONVERSATION MANAGEMENT & TRANSCRIPTS
               ======================================================== */}
            {adminTab === 'conversations' && (
              <div className="admin-tab-pane">
                <div className="admin-conv-toolbar">
                  <div className="admin-search-wrap">
                    <Search size={15} />
                    <input
                      type="text"
                      placeholder="Search transcripts by question, user name, or email (press Enter to query DB)..."
                      value={adminConvSearch}
                      onChange={(e) => setAdminConvSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          fetchAdminData('conversations', adminToken, e.target.value, adminConvDiscipline);
                        }
                      }}
                    />
                    {adminConvSearch && (
                      <button
                        className="search-clear-btn"
                        onClick={() => {
                          setAdminConvSearch('');
                          fetchAdminData('conversations', adminToken, '', adminConvDiscipline);
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  <div className="admin-filter-select-wrap">
                    <label>Branch:</label>
                    <select
                      value={adminConvDiscipline}
                      onChange={(e) => {
                        const nextDisc = e.target.value;
                        setAdminConvDiscipline(nextDisc);
                        fetchAdminData('conversations', adminToken, adminConvSearch, nextDisc);
                      }}
                    >
                      <option value="all">All Branches</option>
                      <option value="cse">Computer Science (CSE)</option>
                      <option value="civil">Civil Engineering</option>
                      <option value="ece">Electronics (ECE)</option>
                      <option value="eee">Electrical (EEE)</option>
                      <option value="mech">Mechanical (Mech)</option>
                      <option value="general">General Engineering</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    className="admin-btn-export"
                    onClick={handleExportConversations}
                    title="Export All Chat Transcripts as JSON"
                  >
                    <Download size={14} />
                    <span>Export JSON</span>
                  </button>
                </div>

                <div className="admin-table-container">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Subject / Snippet</th>
                        <th>User</th>
                        <th>Discipline</th>
                        <th>Mode</th>
                        <th style={{ textAlign: 'center' }}>Messages</th>
                        <th>Last Active</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const convs = (adminConversationsData || []).filter(c => {
                          const q = adminConvSearch.toLowerCase().trim();
                          const matchesQ = !q || (
                            (c.user_name && c.user_name.toLowerCase().includes(q)) ||
                            (c.user_email && c.user_email.toLowerCase().includes(q)) ||
                            (c.title && c.title.toLowerCase().includes(q)) ||
                            (c.id && c.id.toString().includes(q))
                          );
                          const matchesBranch = adminConvDiscipline === 'all' || c.discipline === adminConvDiscipline;
                          return matchesQ && matchesBranch;
                        });

                        if (convs.length === 0) {
                          return (
                            <tr>
                              <td colSpan={8} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
                                No conversation sessions found matching the filter criteria.
                              </td>
                            </tr>
                          );
                        }

                        return convs.map(c => {
                          const discMatch = DISCIPLINES.find(d => d.id === c.discipline) || DISCIPLINES[0];
                          const DiscIcon = discMatch.icon;
                          return (
                            <tr key={c.id}>
                              <td style={{ fontFamily: 'monospace', fontWeight: 600, color: '#64748b' }}>#{c.id}</td>
                              <td>
                                <strong style={{ color: 'var(--text-primary)', display: 'block', maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {c.title || 'Engineering Session'}
                                </strong>
                              </td>
                              <td>
                                <div style={{ fontSize: '0.85rem' }}>
                                  <div style={{ fontWeight: 600 }}>{c.user_name || 'Anonymous User'}</div>
                                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{c.user_email}</div>
                                </div>
                              </td>
                              <td>
                                <span className={`disc-badge disc-${c.discipline}`}>
                                  <DiscIcon size={12} />
                                  <span>{discMatch.name.split(' (')[0]}</span>
                                </span>
                              </td>
                              <td>
                                <span className="mode-badge-small">
                                  {c.operating_mode === 'work' ? '💼 Work' : '🎓 Learn'}
                                </span>
                              </td>
                              <td style={{ textAlign: 'center', fontWeight: 600 }}>{c.message_count ?? 0}</td>
                              <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                {c.updated_at ? new Date(c.updated_at).toLocaleString() : 'Recent'}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <button
                                  type="button"
                                  className="btn-table-action"
                                  style={{ background: 'rgba(37, 99, 235, 0.08)', color: '#2563eb', border: '1px solid rgba(37, 99, 235, 0.2)' }}
                                  onClick={() => handleOpenTranscript(c.id)}
                                >
                                  Inspect Transcript
                                </button>
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>

                {/* Selected Transcript Drawer */}
                {adminSelectedTranscript && (
                  <div className="transcript-drawer">
                    <div className="transcript-drawer-header">
                      <div>
                        <h5>Conversation #{adminSelectedTranscript.conversation?.id ?? adminSelectedTranscript.id} Transcript</h5>
                        <p>
                          User: <strong>{adminSelectedTranscript.conversation?.user_email ?? adminSelectedTranscript.user_email}</strong> • Discipline: <strong style={{ textTransform: 'uppercase' }}>{adminSelectedTranscript.conversation?.discipline ?? adminSelectedTranscript.discipline}</strong> • Messages: <strong>{adminSelectedTranscript.messages?.length || 0}</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        className="modal-close"
                        onClick={() => setAdminSelectedTranscript(null)}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div className="transcript-messages-scroll">
                      {(adminSelectedTranscript.messages || []).map((m, idx) => (
                        <div key={idx} className={`transcript-bubble ${m.role}`}>
                          <div className="bubble-meta">
                            <span className="bubble-role">
                              {m.role === 'user' ? '👤 User' : '🤖 EngiBot'}
                              {m.model && <span style={{ marginLeft: '6px', opacity: 0.7, fontSize: '0.75rem' }}>({m.model})</span>}
                              {m.feedback > 0 && <span style={{ marginLeft: '6px' }}>👍</span>}
                              {m.feedback < 0 && <span style={{ marginLeft: '6px' }}>👎</span>}
                            </span>
                            <span className="bubble-time">{m.timestamp ? new Date(m.timestamp).toLocaleTimeString() : ''}</span>
                          </div>
                          <div className="bubble-content">
                            {m.role === 'ai' ? <ChatMessageMarkdown content={m.content} /> : m.content}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Escalated Faculty / Mentor Doubt Queue */}
                <div style={{ marginTop: '2rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <h4 className="admin-section-heading" style={{ margin: 0 }}>
                      Escalated Doubts Queue ({adminDoubtsData.filter(d => d.status !== 'resolved').length} pending)
                    </h4>
                  </div>
                  <div className="admin-table-container">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Ticket</th>
                          <th>Student</th>
                          <th>Branch</th>
                          <th>Question Summary</th>
                          <th>Status</th>
                          <th style={{ textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adminDoubtsData.length === 0 ? (
                          <tr>
                            <td colSpan={6} style={{ textAlign: 'center', padding: '1.75rem', color: 'var(--text-secondary)' }}>
                              No escalated student doubts in the queue.
                            </td>
                          </tr>
                        ) : (
                          adminDoubtsData.map(d => (
                            <tr key={d.id}>
                              <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{d.ticket_id}</td>
                              <td>
                                <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{d.user_name}</div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{d.user_email}</div>
                              </td>
                              <td>
                                <span className={`disc-badge disc-${d.discipline}`}>{d.discipline?.toUpperCase()}</span>
                              </td>
                              <td style={{ maxWidth: '320px', fontSize: '0.85rem' }}>{d.question_summary}</td>
                              <td>
                                <span className={`status-pill ${d.status === 'resolved' ? 'active' : 'suspended'}`}>
                                  {d.status === 'resolved' ? '✔ Resolved' : d.status === 'in_review' ? '⏳ In Review' : '● Pending'}
                                </span>
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                                  {d.status === 'pending' && (
                                    <button
                                      type="button"
                                      className="btn-table-action"
                                      onClick={() => handleResolveDoubt(d.id, 'in_review')}
                                    >
                                      Review
                                    </button>
                                  )}
                                  {d.status !== 'resolved' ? (
                                    <button
                                      type="button"
                                      className="btn-table-action activate"
                                      onClick={() => handleResolveDoubt(d.id, 'resolved')}
                                    >
                                      Resolve
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      className="btn-table-action"
                                      onClick={() => handleResolveDoubt(d.id, 'pending')}
                                    >
                                      Reopen
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================
               TAB 4: MANAGE ALL USERS
               ======================================================== */}
            {adminTab === 'users' && (
              <div className="admin-tab-pane">
                {/* User Stats KPI Grid */}
                <div className="admin-kpi-grid">
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Total Registered Users</span>
                      <Users size={18} className="kpi-icon blue" />
                    </div>
                    <div className="admin-kpi-value">{adminUsersData?.total_users ?? 0}</div>
                    <div className="admin-kpi-subtext">Across all engineering disciplines</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Active Accounts</span>
                      <CheckCircle2 size={18} className="kpi-icon green" />
                    </div>
                    <div className="admin-kpi-value">{adminUsersData?.active_users ?? 0}</div>
                    <div className="admin-kpi-subtext">Verified & operational</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Suspended Accounts</span>
                      <AlertCircle size={18} className="kpi-icon red" />
                    </div>
                    <div className="admin-kpi-value">
                      {Math.max(0, (adminUsersData?.total_users ?? 0) - (adminUsersData?.active_users ?? 0))}
                    </div>
                    <div className="admin-kpi-subtext">Access restricted by admin</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Discipline Coverage</span>
                      <Layers size={18} className="kpi-icon purple" />
                    </div>
                    <div className="admin-kpi-value">6 Disciplines</div>
                    <div className="admin-kpi-subtext">CSE, Civil, ECE, EEE, Mech, Gen</div>
                  </div>
                </div>

                {/* Filter and Search Bar */}
                <div className="admin-filter-bar">
                  <div className="admin-search-wrap">
                    <Search size={15} />
                    <input
                      type="text"
                      placeholder="Search users by name, email, or username..."
                      value={adminUserSearch}
                      onChange={(e) => setAdminUserSearch(e.target.value)}
                    />
                    {adminUserSearch && (
                      <button className="search-clear-btn" onClick={() => setAdminUserSearch('')}>
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  <div className="admin-filter-select-wrap">
                    <label>Filter Branch:</label>
                    <select
                      value={adminBranchFilter}
                      onChange={(e) => setAdminBranchFilter(e.target.value)}
                    >
                      <option value="all">All Engineering Disciplines</option>
                      <option value="cse">Computer Science (CSE)</option>
                      <option value="civil">Civil Engineering</option>
                      <option value="ece">Electronics (ECE)</option>
                      <option value="eee">Electrical (EEE)</option>
                      <option value="mech">Mechanical (Mech)</option>
                      <option value="general">General Engineering</option>
                    </select>
                  </div>
                </div>

                {/* Users Table */}
                <div className="admin-table-container">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>User Profile</th>
                        <th>Email Address</th>
                        <th>Discipline</th>
                        <th>Operating Mode</th>
                        <th>Conversations</th>
                        <th>Messages</th>
                        <th>Status</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const allUsers = adminUsersData?.users || [];
                        const filtered = allUsers.filter(u => {
                          const q = adminUserSearch.toLowerCase().trim();
                          const matchesQ = !q || (
                            (u.name && u.name.toLowerCase().includes(q)) ||
                            (u.username && u.username.toLowerCase().includes(q)) ||
                            (u.email && u.email.toLowerCase().includes(q))
                          );
                          const matchesBranch = adminBranchFilter === 'all' || u.discipline === adminBranchFilter;
                          return matchesQ && matchesBranch;
                        });

                        if (filtered.length === 0) {
                          return (
                            <tr>
                              <td colSpan={8} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
                                No users match your search criteria.
                              </td>
                            </tr>
                          );
                        }

                        return filtered.map(u => {
                          const isSuperAdmin = u.email === 'soubhaxainnovations@gmail.com';
                          const discMatch = DISCIPLINES.find(d => d.id === u.discipline) || DISCIPLINES[0];
                          const DiscIcon = discMatch.icon;

                          return (
                            <tr key={u.id}>
                              <td>
                                <div className="admin-user-cell">
                                  <div className="admin-user-avatar">
                                    {(u.name || u.username || 'U')[0].toUpperCase()}
                                  </div>
                                  <div className="admin-user-names">
                                    <strong>{u.name || u.username}</strong>
                                    <span>@{u.username}</span>
                                    {isSuperAdmin && <span className="super-admin-tag">👑 Admin</span>}
                                  </div>
                                </div>
                              </td>
                              <td style={{ fontSize: '0.85rem' }}>{u.email}</td>
                              <td>
                                <span className={`disc-badge disc-${u.discipline}`}>
                                  <DiscIcon size={12} />
                                  <span>{discMatch.name.split(' (')[0]}</span>
                                </span>
                              </td>
                              <td>
                                <span className="mode-badge-small">
                                  {u.preferred_mode === 'work' ? '💼 Field Engineer' : '🎓 Student'}
                                </span>
                              </td>
                              <td style={{ textAlign: 'center', fontWeight: 600 }}>{u.conversation_count ?? 0}</td>
                              <td style={{ textAlign: 'center', fontWeight: 600 }}>{u.message_count ?? 0}</td>
                              <td>
                                <span className={`status-pill ${u.is_active === 1 ? 'active' : 'suspended'}`}>
                                  {u.is_active === 1 ? '● Active' : '● Suspended'}
                                </span>
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                {isSuperAdmin ? (
                                  <span className="protected-tag" title="Super Administrator is permanently protected">
                                    <ShieldCheck size={13} /> Protected
                                  </span>
                                ) : (
                                  <div className="admin-row-actions">
                                    <button
                                      type="button"
                                      className={`btn-table-action ${u.is_active === 1 ? 'suspend' : 'activate'}`}
                                      onClick={() => handleToggleUserStatus(u)}
                                      title={u.is_active === 1 ? "Suspend user access" : "Activate user"}
                                    >
                                      {u.is_active === 1 ? 'Suspend' : 'Activate'}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn-table-action delete"
                                      onClick={() => handleDeleteUser(u)}
                                      title="Permanently Delete User"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ========================================================
               TAB 5: KNOWLEDGE BASE & ENGINEERING STANDARDS
               ======================================================== */}
            {adminTab === 'kb' && (
              <div className="admin-tab-pane">
                <div className="admin-kpi-grid">
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Indexed Engineering Codes</span>
                      <BookOpen size={18} className="kpi-icon blue" />
                    </div>
                    <div className="admin-kpi-value">{adminKbData?.total_standards ?? 0} Standards</div>
                    <div className="admin-kpi-subtext">IS, ASME, IEEE, ACM indexed</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Total Dynamic Citations</span>
                      <Award size={18} className="kpi-icon amber" />
                    </div>
                    <div className="admin-kpi-value">{adminKbData?.total_citations ?? 0}</div>
                    <div className="admin-kpi-subtext">Citations matched in real chat & calc logs</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Vector Index Status</span>
                      <CheckCircle2 size={18} className="kpi-icon green" />
                    </div>
                    <div className="admin-kpi-value" style={{ fontSize: '1.15rem', color: '#16a34a' }}>
                      {adminKbData?.vector_index_status || adminKbData?.rag_indexing_status || 'Synchronized'}
                    </div>
                    <div className="admin-kpi-subtext">text-embedding-3-small (1536-dim)</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>RAG Context Window</span>
                      <Layers size={18} className="kpi-icon purple" />
                    </div>
                    <div className="admin-kpi-value">Top-3 Clauses</div>
                    <div className="admin-kpi-subtext">Cosine similarity cutoff: 0.82</div>
                  </div>
                </div>

                {/* Standards Grid */}
                <h4 className="admin-section-heading" style={{ marginTop: '1.5rem' }}>Indexed Engineering Standards Corpus</h4>
                <div className="admin-kb-grid">
                  {(adminKbData?.standards || []).length === 0 ? (
                    <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-secondary)', gridColumn: '1 / -1' }}>
                      Loading engineering standards index & live citation counts...
                    </div>
                  ) : (
                    adminKbData.standards.map((s, idx) => (
                      <div key={s.id || idx} className="admin-kb-card">
                        <div className="kb-card-header">
                          <span className="kb-code-badge">{s.code}</span>
                          <span className={`disc-badge disc-${s.discipline_id || 'general'}`}>
                            {s.discipline}
                          </span>
                        </div>
                        <h5>{s.title}</h5>
                        <div className="kb-sections-list">
                          {(s.sections || []).map((sec, secIdx) => (
                            <div key={secIdx} className="kb-section-pill">
                              <span>•</span> {sec}
                            </div>
                          ))}
                        </div>
                        <div className="kb-card-footer">
                          <span>Dynamic Citations: <strong>{s.citations ?? s.queries_cited ?? 0}</strong></span>
                          <span className="status-pill active">✔ {s.status || 'Active Vector Index'}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Interactive RAG Simulator */}
                <div className="admin-graph-card" style={{ marginTop: '1.75rem' }}>
                  <div className="admin-graph-card-header">
                    <div>
                      <h5>Interactive RAG Standards Query Simulator</h5>
                      <p>Simulate engineering standard clause lookup against the local vectorized index</p>
                    </div>
                    <Search size={18} className="kpi-icon blue" />
                  </div>

                  <form onSubmit={handleTestKbQuery} className="kb-test-sim-box">
                    <div className="admin-search-wrap" style={{ flex: 1 }}>
                      <Search size={15} />
                      <input
                        type="text"
                        placeholder="Test an engineering query (e.g. 'M20 minimum water cement ratio' or 'XLPE 11kV cable rating')..."
                        value={adminKbQuery}
                        onChange={(e) => setAdminKbQuery(e.target.value)}
                      />
                    </div>
                    <button type="submit" className="btn-primary" style={{ padding: '0.6rem 1.4rem' }}>
                      Test Standards Match
                    </button>
                  </form>

                  {adminKbQueryResult && (
                    <div className="kb-sim-result-card" style={{ marginTop: '1rem', padding: '1rem', background: 'rgba(37, 99, 235, 0.05)', borderRadius: '12px', border: '1px solid rgba(37, 99, 235, 0.2)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', gap: '8px', flexWrap: 'wrap' }}>
                        <span className="kb-code-badge">{adminKbQueryResult.matchedStandard?.code || 'IS Standard'}</span>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                          <span className="mode-badge-pct" style={{ background: '#e0f2fe', color: '#0369a1' }}>
                            Live DB Citations: {adminKbQueryResult.liveCitations ?? 0}
                          </span>
                          <span className="mode-badge-pct" style={{ background: '#dcfce7', color: '#16a34a' }}>
                            Confidence: {adminKbQueryResult.confidence}
                          </span>
                        </div>
                      </div>
                      <strong style={{ color: 'var(--text-primary)', display: 'block', marginBottom: '0.35rem' }}>
                        {adminKbQueryResult.clause}
                      </strong>
                      <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        {adminKbQueryResult.snippet}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ========================================================
               TAB 6: SECURITY & AUDIT LOGS
               ======================================================== */}
            {adminTab === 'security' && (
              <div className="admin-tab-pane">
                <div className="admin-kpi-grid">
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Dual-Factor MFA</span>
                      <ShieldCheck size={18} className="kpi-icon green" />
                    </div>
                    <div className="admin-kpi-value" style={{ color: '#16a34a' }}>Enforced</div>
                    <div className="admin-kpi-subtext">Email OTP + Authenticator App (TOTP)</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>PII Redaction Engine</span>
                      <Lock size={18} className="kpi-icon blue" />
                    </div>
                    <div className="admin-kpi-value" style={{ color: adminConfigForm.pii_masking ? '#2563eb' : '#d97706' }}>
                      {adminConfigForm.pii_masking ? 'Enforced' : 'Disabled'}
                    </div>
                    <div className="admin-kpi-subtext">Emails, phones & secrets masked in logs</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Content Moderation</span>
                      <Shield size={18} className="kpi-icon purple" />
                    </div>
                    <div className="admin-kpi-value" style={{ color: adminConfigForm.content_moderation ? '#7c3aed' : '#d97706' }}>
                      {adminConfigForm.content_moderation ? 'Active' : 'Paused'}
                    </div>
                    <div className="admin-kpi-subtext">Anti-injection & safety guard</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Admin Session TTL</span>
                      <Clock size={18} className="kpi-icon amber" />
                    </div>
                    <div className="admin-kpi-value">24 Hours</div>
                    <div className="admin-kpi-subtext">Cryptographic SHA-256 tokens</div>
                  </div>
                </div>

                <h4 className="admin-section-heading" style={{ marginTop: '1.5rem' }}>Administrative Action Audit Trail</h4>
                <div className="admin-table-container">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>Admin User</th>
                        <th>Action</th>
                        <th>Target</th>
                        <th>Details</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(adminAuditLogsData || []).length === 0 ? (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-secondary)' }}>
                            No administrative audit events recorded yet.
                          </td>
                        </tr>
                      ) : (
                        adminAuditLogsData.map((log, idx) => (
                          <tr key={idx}>
                            <td style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                              {log.timestamp ? new Date(log.timestamp).toLocaleString() : 'Just now'}
                            </td>
                            <td>
                              <strong style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                                {log.admin_user || 'Super Admin'}
                              </strong>
                            </td>
                            <td>
                              <span className={`audit-action-tag ${(log.action || '').toLowerCase().includes('login') ? 'login' : (log.action || '').toLowerCase().includes('delete') ? 'delete' : (log.action || '').toLowerCase().includes('export') ? 'export' : 'update'}`}>
                                {log.action}
                              </span>
                            </td>
                            <td style={{ fontSize: '0.85rem', fontFamily: 'monospace' }}>{log.target || 'System'}</td>
                            <td style={{ fontSize: '0.85rem' }}>{log.details}</td>
                            <td>
                              <span className="status-pill active">✔ SUCCESS</span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ========================================================
               TAB 7: BILLING & SYSTEM MAINTENANCE
               ======================================================== */}
            {adminTab === 'billing' && (
              <div className="admin-tab-pane">
                {/* Maintenance Mode Banner */}
                <div className="admin-maintenance-banner">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '0.35rem' }}>
                      <span className={`maintenance-status-badge ${adminConfigForm.maintenance_mode ? 'maintenance' : 'online'}`}>
                        {adminConfigForm.maintenance_mode ? '⚠️ Maintenance Mode Active' : '🟢 System Live & Operational'}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                      {adminConfigForm.maintenance_mode
                        ? 'Students and field engineers currently see a maintenance window notice. Only Super Admins have access.'
                        : 'EngiBot inference pipeline is open and serving all engineering disciplines without interruption.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleMaintenanceMode}
                    className={`btn-table-action ${adminConfigForm.maintenance_mode ? 'activate' : 'suspend'}`}
                    style={{ padding: '0.6rem 1.25rem', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '6px' }}
                  >
                    <Power size={14} />
                    <span>{adminConfigForm.maintenance_mode ? 'Bring System Online' : 'Enable Maintenance Mode'}</span>
                  </button>
                </div>

                {/* Token & Financial Metrics */}
                <div className="admin-kpi-grid">
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Total Tokens Processed</span>
                      <Zap size={18} className="kpi-icon blue" />
                    </div>
                    <div className="admin-kpi-value">
                      {(adminBillingData?.total_tokens_used ?? adminBillingData?.token_usage?.total_tokens ?? 0).toLocaleString()}
                    </div>
                    <div className="admin-kpi-subtext">
                      Prompt: {(adminBillingData?.token_usage?.prompt_tokens ?? 0).toLocaleString()} • Completion: {(adminBillingData?.token_usage?.completion_tokens ?? 0).toLocaleString()}
                    </div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Estimated Billing Cost</span>
                      <CreditCard size={18} className="kpi-icon green" />
                    </div>
                    <div className="admin-kpi-value" style={{ color: '#16a34a' }}>
                      ${adminBillingData?.total_cost_usd ?? (adminBillingData?.costs?.estimated_cost ?? '0.0000')}
                    </div>
                    <div className="admin-kpi-subtext">{adminBillingData?.billing_period || 'Current cycle'} ({adminBillingData?.tracked_requests ?? 0} tracked calls)</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Platform Quota Usage</span>
                      <TrendingUp size={18} className="kpi-icon amber" />
                    </div>
                    <div className="admin-kpi-value">{adminBillingData?.costs?.usage_percentage ?? 0}%</div>
                    <div className="admin-kpi-subtext">of 50M monthly hybrid token allocation</div>
                  </div>
                  <div className="admin-kpi-card">
                    <div className="admin-kpi-header">
                      <span>Active AI Mode</span>
                      <Server size={18} className="kpi-icon purple" />
                    </div>
                    <div className="admin-kpi-value" style={{ fontSize: '1.15rem' }}>
                      {adminConfigForm.maintenance_mode ? 'Maintenance' : (adminConfigForm.default_model || 'auto').toUpperCase()}
                    </div>
                    <div className="admin-kpi-subtext">Hybrid cloud + local GGUF routing</div>
                  </div>
                </div>

                {/* Model Pricing Breakdown */}
                <h4 className="admin-section-heading" style={{ marginTop: '1.5rem' }}>Model Cost & Usage Breakdown</h4>
                <div className="admin-table-container">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Engine Name</th>
                        <th>Model ID</th>
                        <th>Requests & Speed</th>
                        <th>Tokens Served</th>
                        <th>Est. Cost</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(adminPerformanceData?.models || []).length === 0 ? (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)' }}>
                            Loading live model telemetry...
                          </td>
                        </tr>
                      ) : (
                        adminPerformanceData.models.map((m) => {
                          const costVal = m.id === 'groq'
                            ? (adminBillingData?.costs?.groq_120b_cost ?? 0)
                            : m.id === 'openrouter'
                              ? (adminBillingData?.costs?.openrouter_cost ?? 0)
                              : 0;
                          return (
                            <tr key={m.id}>
                              <td><strong>{m.name}</strong></td>
                              <td style={{ fontFamily: 'monospace' }}>{m.model_identifier}</td>
                              <td>{m.requests} reqs ({m.avg_latency_ms}ms avg • {m.tps})</td>
                              <td>{(m.tokens_served ?? 0).toLocaleString()}</td>
                              <td>${Number(costVal).toFixed(4)}</td>
                              <td>
                                <span className={`status-pill ${m.status?.includes('Active') ? 'active' : 'suspended'}`}>
                                  {m.status}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* System Diagnostics */}
                <h4 className="admin-section-heading" style={{ marginTop: '1.5rem' }}>Host & Database Diagnostics</h4>
                <div className="admin-sys-grid">
                  <div className="admin-sys-item">
                    <span className="sys-label">Server Uptime</span>
                    <strong className="sys-value">{adminPerformanceData?.server_uptime_formatted || 'Online'}</strong>
                  </div>
                  <div className="admin-sys-item">
                    <span className="sys-label">Database Engine</span>
                    <strong className="sys-value">{adminPerformanceData?.database_engine || 'PostgreSQL'}</strong>
                  </div>
                  <div className="admin-sys-item">
                    <span className="sys-label">Tracked AI Requests</span>
                    <strong className="sys-value">{(adminPerformanceData?.metrics?.tracked_requests ?? 0).toLocaleString()}</strong>
                  </div>
                  <div className="admin-sys-item">
                    <span className="sys-label">Inference Error Rate</span>
                    <strong className="sys-value">{adminPerformanceData?.metrics?.error_rate_pct ?? 0}%</strong>
                  </div>
                </div>
              </div>
            )}

            {/* ========================================================
               TAB 8: AUTOMATED SELF-LEARNING & TRAINING CENTER
               ======================================================== */}
            {adminTab === 'autotrain' && (
              <div className="admin-tab-pane">
                <div className="admin-conv-toolbar" style={{ flexWrap: 'wrap', gap: '10px' }}>
                  <div>
                    <h4 className="admin-section-heading" style={{ margin: 0 }}>Automated Self-Learning & Training Center</h4>
                    <span style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      Continuously learns from verified thumbs-up responses & resolved doubts into live few-shot prompts and JSONL fine-tuning sets.
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginLeft: 'auto' }}>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={adminAutoTrainRunning}
                      onClick={() => handleRunAutoTrain(false)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '0.55rem 1rem' }}
                    >
                      <RefreshCw size={14} className={adminAutoTrainRunning ? 'spinner' : ''} />
                      <span>{adminAutoTrainRunning ? 'Training Sync Running...' : 'Run Auto-Train Sync'}</span>
                    </button>
                    <button
                      type="button"
                      className="admin-btn-export"
                      disabled={adminAutoTrainRunning}
                      onClick={() => handleRunAutoTrain(true)}
                    >
                      <Sparkles size={14} />
                      <span>Sync + Distill New Data</span>
                    </button>
                    <button
                      type="button"
                      className="admin-btn-export"
                      onClick={handleDownloadAutoTrainJsonl}
                    >
                      <Download size={14} />
                      <span>Export JSONL</span>
                    </button>
                  </div>
                </div>

                {/* Auto-Training Metrics */}
                <div className="admin-sys-grid" style={{ marginTop: '1rem' }}>
                  <div className="admin-sys-item">
                    <span className="sys-label">Auto-Learned Examples</span>
                    <strong className="sys-value">{adminAutoTrainData?.stats?.total_examples ?? 0}</strong>
                  </div>
                  <div className="admin-sys-item">
                    <span className="sys-label">Active for Few-Shot Injection</span>
                    <strong className="sys-value">{adminAutoTrainData?.stats?.enabled_examples ?? 0}</strong>
                  </div>
                  <div className="admin-sys-item">
                    <span className="sys-label">Merged Dataset Samples</span>
                    <strong className="sys-value">{adminAutoTrainData?.stats?.merged_dataset_samples ?? 0}</strong>
                  </div>
                  <div className="admin-sys-item">
                    <span className="sys-label">Positive Rated Messages</span>
                    <strong className="sys-value">{adminAutoTrainData?.stats?.positive_rated_messages ?? 0}</strong>
                  </div>
                </div>

                {/* Automated Learning Rules */}
                <div className="admin-graph-card" style={{ marginTop: '1.25rem' }}>
                  <div className="admin-graph-card-header">
                    <div>
                      <h5>Automated Training Pipeline Policy</h5>
                      <p>Controls real-time feedback harvesting, doubt promotion, and few-shot inference adaptation</p>
                    </div>
                    <Sparkles size={18} className="kpi-icon blue" />
                  </div>
                  <div className="admin-config-toggles">
                    {[
                      {
                        key: 'auto_train_enabled',
                        title: 'Enable Automated Self-Learning Pipeline',
                        desc: 'Master switch controlling automatic candidate extraction and dataset synchronization.'
                      },
                      {
                        key: 'auto_collect_positive_feedback',
                        title: 'Auto-Learn from Verified Thumbs-Up Responses',
                        desc: 'Promotes positively rated Q&A turns (respecting user model-improvement privacy opt-out); thumbs-down automatically deactivates stale entries.'
                      },
                      {
                        key: 'auto_learn_resolved_doubts',
                        title: 'Auto-Learn from Resolved Doubt Tickets',
                        desc: 'Captures administrator doubt resolutions into verified engineering training examples.'
                      },
                      {
                        key: 'inject_few_shot_examples',
                        title: 'Live In-Context Few-Shot Adaptation',
                        desc: 'Automatically ranks and attaches relevant verified examples to guide live inference quality.'
                      },
                    ].map(opt => (
                      <label key={opt.key} className="admin-toggle-row">
                        <input
                          type="checkbox"
                          checked={!!adminAutoTrainData?.config?.[opt.key]}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setAdminAutoTrainData(prev => ({
                              ...(prev || {}),
                              config: { ...(prev?.config || {}), [opt.key]: checked }
                            }));
                          }}
                        />
                        <div>
                          <strong>{opt.title}</strong>
                          <p>{opt.desc}</p>
                        </div>
                      </label>
                    ))}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.9rem' }}>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={adminAutoTrainSaving}
                      onClick={handleSaveAutoTrainSettings}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '0.55rem 1.2rem' }}
                    >
                      <CheckCircle2 size={14} />
                      <span>{adminAutoTrainSaving ? 'Saving Rules...' : 'Save Auto-Training Rules'}</span>
                    </button>
                  </div>
                </div>

                {/* Learned Examples Table */}
                <h4 className="admin-section-heading" style={{ marginTop: '1.35rem' }}>Auto-Learned Examples ({adminAutoTrainData?.examples?.length ?? 0})</h4>
                <div className="admin-table-container">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Branch / Source</th>
                        <th>Question &amp; Verified Solution</th>
                        <th>Score</th>
                        <th>Uses</th>
                        <th>Status</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!adminAutoTrainData?.examples?.length ? (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                            No auto-learned examples yet. Thumbs-up chat replies, resolved doubts, or clicking Run Auto-Train Sync will populate verified samples here.
                          </td>
                        </tr>
                      ) : (
                        adminAutoTrainData.examples.slice(0, 40).map(ex => (
                          <tr key={ex.id}>
                            <td>
                              <strong style={{ textTransform: 'uppercase', fontSize: '0.8rem' }}>{ex.discipline}</strong>
                              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{ex.source}</div>
                            </td>
                            <td style={{ maxWidth: '420px' }}>
                              <div style={{ fontWeight: 600, fontSize: '0.84rem' }}>{ex.question?.slice(0, 120)}</div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '3px' }}>
                                {ex.answer?.slice(0, 140)}...
                              </div>
                            </td>
                            <td>{Math.round((ex.quality_score || 0) * 100)}%</td>
                            <td>{ex.usage_count ?? 0}</td>
                            <td>
                              <span className={`status-pill ${ex.enabled ? 'active' : 'suspended'}`}>
                                {ex.enabled ? 'Active' : 'Paused'}
                              </span>
                            </td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <button
                                type="button"
                                className="admin-btn-export"
                                style={{ padding: '4px 8px', fontSize: '0.75rem', marginRight: '6px' }}
                                onClick={() => handleToggleAutoExample(ex.id, !ex.enabled)}
                              >
                                {ex.enabled ? 'Pause' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                className="admin-btn-export"
                                style={{ padding: '4px 8px', fontSize: '0.75rem', color: '#ef4444' }}
                                onClick={() => handleDeleteAutoExample(ex.id)}
                                title="Delete example"
                              >
                                <Trash2 size={12} />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Run History */}
                <h4 className="admin-section-heading" style={{ marginTop: '1.35rem' }}>Recent Auto-Training Runs</h4>
                <div className="admin-table-container">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Timestamp</th>
                        <th>Trigger</th>
                        <th>Collected</th>
                        <th>Distilled</th>
                        <th>Total Dataset</th>
                        <th>Summary</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!adminAutoTrainData?.runs?.length ? (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)' }}>
                            No training sync runs recorded yet.
                          </td>
                        </tr>
                      ) : (
                        adminAutoTrainData.runs.map(r => (
                          <tr key={r.id}>
                            <td style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                              {r.created_at ? new Date(r.created_at).toLocaleString() : 'Just now'}
                            </td>
                            <td><code>{r.trigger_type}</code></td>
                            <td>+{r.collected_count}</td>
                            <td>+{r.synthetic_added}</td>
                            <td>{r.total_dataset_size}</td>
                            <td style={{ fontSize: '0.8rem' }}>{r.summary}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // If user is not logged in, render the Auth View
  const renderAccountModal = () => {
    if (!showAccountModal || !user) return null;
    const acct = accountSummary?.account || user;
    const stats = accountSummary?.data_summary || {};
    const isAdminUser = user?.email?.toLowerCase() === 'soubhaxainnovations@gmail.com';
    const userInitial = (acct.name || acct.username || 'U').trim().charAt(0).toUpperCase();

    return (
      <div className="modal-overlay" onClick={() => setShowAccountModal(false)}>
        <div className="modal-content medium-dialog account-manager-dialog" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="modal-close" onClick={() => setShowAccountModal(false)} title="Close">
            <X size={20} />
          </button>

          <div className="account-modal-header">
            <div className="account-avatar-badge">{userInitial}</div>
            <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
              <h3 style={{ margin: 0, fontSize: '1.18rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Account &amp; Manage Your Data
              </h3>
              <p style={{ margin: '2px 0 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
                @{acct.username}{acct.email ? ` • ${acct.email}` : ''}
              </p>
            </div>
            <button
              type="button"
              className="account-refresh-btn"
              onClick={() => fetchAccountDataSummary(user)}
              disabled={accountLoading}
              title="Refresh data counts"
            >
              <RefreshCw size={14} className={accountLoading ? 'spinner' : ''} />
            </button>
          </div>

          <div className="account-tabs-row">
            {[
              { id: 'profile', label: 'Account Profile', icon: User },
              { id: 'data', label: 'Data Controls', icon: SlidersHorizontal },
              { id: 'security', label: 'Security & Privacy', icon: Lock },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`account-tab-btn ${accountTab === tab.id ? 'active' : ''}`}
                  onClick={() => {
                    setAccountTab(tab.id);
                    setAccountNotice(null);
                  }}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {accountNotice && (
            <div className={`account-notice ${accountNotice.type}`}>
              {accountNotice.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
              <span>{accountNotice.text}</span>
            </div>
          )}

          {accountTab === 'profile' && (
            <div className="account-section-stack">
              <div className="account-locked-banner">
                <ShieldCheck size={16} style={{ color: '#2563eb', flexShrink: 0 }} />
                <span>
                  Branch <strong>{activeDiscipline.name}</strong> and Mode <strong>{activeMode === 'learn' ? 'Learn Mode' : 'Work Mode'}</strong> are permanently locked to your account.
                </span>
              </div>

              <div className="account-form-grid">
                <div className="account-field">
                  <label>Display Name</label>
                  <input
                    type="text"
                    value={accountForm.name}
                    onChange={(e) => setAccountForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Your full name"
                  />
                </div>
                {!isWorkMode && (
                  <div className="account-field">
                    <label>Current Semester</label>
                    <input
                      type="number"
                      min={1}
                      max={12}
                      value={accountForm.semester}
                      onChange={(e) => setAccountForm(prev => ({ ...prev, semester: e.target.value }))}
                    />
                  </div>
                )}
              </div>

              <div className="account-actions-end">
                <button
                  type="button"
                  className="calc-btn primary"
                  disabled={accountSaving}
                  onClick={() => handleSaveAccountPreferences()}
                >
                  {accountSaving ? 'Saving...' : 'Save Account Details'}
                </button>
              </div>

              <form className="account-card-panel" onSubmit={handleChangeAccountPassword}>
                <div className="account-card-title">
                  <Key size={15} />
                  <span>Change Account Password</span>
                </div>
                <div className="account-form-grid">
                  <div className="account-field">
                    <label>Current Password</label>
                    <input
                      type="password"
                      value={pwForm.currentPassword}
                      onChange={(e) => setPwForm(prev => ({ ...prev, currentPassword: e.target.value }))}
                      placeholder="Current password"
                    />
                  </div>
                  <div className="account-field">
                    <label>New Password</label>
                    <input
                      type="password"
                      value={pwForm.newPassword}
                      onChange={(e) => setPwForm(prev => ({ ...prev, newPassword: e.target.value }))}
                      placeholder="Minimum 6 characters"
                    />
                  </div>
                  <div className="account-field">
                    <label>Confirm New Password</label>
                    <input
                      type="password"
                      value={pwForm.confirmPassword}
                      onChange={(e) => setPwForm(prev => ({ ...prev, confirmPassword: e.target.value }))}
                      placeholder="Re-enter new password"
                    />
                  </div>
                </div>
                <div className="account-actions-end">
                  <button type="submit" className="calc-btn secondary" disabled={accountSaving}>
                    Update Password
                  </button>
                </div>
              </form>
            </div>
          )}

          {accountTab === 'data' && (
            <div className="account-section-stack">
              <div className="account-stats-grid">
                <div className="account-stat-card">
                  <span className="account-stat-value">{stats.conversations_count ?? conversations.length}</span>
                  <span className="account-stat-label">Chats Saved</span>
                </div>
                <div className="account-stat-card">
                  <span className="account-stat-value">{stats.messages_count ?? messages.length}</span>
                  <span className="account-stat-label">Messages</span>
                </div>
                <div className="account-stat-card">
                  <span className="account-stat-value">{stats.attachments_count ?? 0}</span>
                  <span className="account-stat-label">
                    Files ({formatFileSize(stats.attachment_bytes ?? 0) || '0 B'})
                  </span>
                </div>
                <div className="account-stat-card">
                  <span className="account-stat-value">{stats.calculation_logs_count ?? calculationLogs.length}</span>
                  <span className="account-stat-label">Calc Audit Logs</span>
                </div>
              </div>

              <div className="account-card-panel">
                <div className="account-card-title">
                  <Shield size={15} />
                  <span>Privacy &amp; Data Usage Preferences</span>
                </div>

                <label className="account-toggle-row">
                  <div>
                    <div className="account-toggle-title">Improve EngiBot for everyone</div>
                    <div className="account-toggle-desc">
                      Allow your engineering queries and feedback ratings to be included in anonymized dataset exports. Turn off to opt out.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(accountForm.allow_model_improvement)}
                    disabled={accountSaving}
                    onChange={(e) => handleSaveAccountPreferences({ allow_model_improvement: e.target.checked })}
                  />
                </label>

                <label className="account-toggle-row">
                  <div>
                    <div className="account-toggle-title">Save Calculation Audit Logs</div>
                    <div className="account-toggle-desc">
                      Automatically archive engineering calculator formulas, inputs, and standards citations to your Logs history.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(accountForm.save_calc_logs)}
                    disabled={accountSaving}
                    onChange={(e) => handleSaveAccountPreferences({ save_calc_logs: e.target.checked })}
                  />
                </label>
              </div>

              <div className="account-card-panel">
                <div className="account-card-title">
                  <Download size={15} />
                  <span>Export Personal Data</span>
                </div>
                <p className="account-card-desc">
                  Download a complete portable JSON archive of your profile, saved chats, uploaded file metadata, and calculation logs.
                </p>
                <div className="account-actions-end">
                  <button
                    type="button"
                    className="calc-btn primary"
                    onClick={handleExportMyData}
                    disabled={isExportingData}
                  >
                    <Download size={14} />
                    <span>{isExportingData ? 'Preparing Export...' : 'Export My Data (JSON)'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {accountTab === 'security' && (
            <div className="account-section-stack">
              <div className="account-card-panel">
                <div className="account-card-title">
                  <Smartphone size={15} />
                  <span>Connected Devices &amp; Session</span>
                </div>
                <p className="account-card-desc">
                  Tokens used: <strong>{stats.ai_usage_count ?? 0}</strong> requests ({stats.total_tokens ?? 0} total tokens). Connect your phone with a one-time encrypted handoff QR or sign out cleanly.
                </p>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
                  <button
                    type="button"
                    className="calc-btn secondary"
                    onClick={() => {
                      setShowAccountModal(false);
                      openMobileHandoffModal();
                    }}
                  >
                    <Smartphone size={14} />
                    <span>Link Mobile App</span>
                  </button>
                  {isAdminUser && (
                    <button
                      type="button"
                      className="calc-btn secondary"
                      onClick={() => {
                        setShowAccountModal(false);
                        setShowAdminModal(true);
                      }}
                    >
                      <ShieldCheck size={14} />
                      <span>Open Admin Panel</span>
                    </button>
                  )}
                  <button type="button" className="calc-btn secondary" onClick={() => handleLogout(false)}>
                    <LogOut size={14} />
                    <span>Sign Out This Device</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderMobileBridgeModal = () => {
    const qrValue =
      mobileQrMode === 'scheme'
        ? mobileHandoffState.mobileLink
        : (mobileHandoffState.qrLink || mobileHandoffState.webLink);

    return (
      <>
        {appLaunchPrompt && (
          <div className="modal-overlay" style={{ zIndex: 1200 }}>
            <div className="modal-content medium-dialog mobile-bridge-dialog" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="modal-close"
                onClick={() => {
                  setAppLaunchPrompt(null);
                  if (typeof window !== 'undefined' && window.history?.replaceState) {
                    window.history.replaceState({}, document.title, window.location.pathname);
                  }
                }}
                title="Close"
              >
                <X size={20} />
              </button>
              <div className="mobile-bridge-header">
                <div className="mobile-bridge-icon">
                  <Smartphone size={22} />
                </div>
                <div>
                  <h3>Continue in EngiBot Mobile</h3>
                  <p>Open your synced session in the Android/iOS app or continue right here in Mobile Web.</p>
                </div>
              </div>
              <div className="mobile-launch-actions">
                <a href={appLaunchPrompt.appLink} className="mobile-primary-cta">
                  <Smartphone size={16} />
                  <span>Open EngiBot Mobile App</span>
                  <ExternalLink size={14} />
                </a>
                <button
                  type="button"
                  className="mobile-secondary-cta"
                  onClick={() => exchangeWebHandoffCode(appLaunchPrompt.handoffCode, appLaunchPrompt.convId)}
                >
                  <Globe size={16} />
                  <span>Sign In &amp; Continue on Web Browser</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {showMobileModal && (
          <div className="modal-overlay" onClick={() => setShowMobileModal(false)}>
            <div className="modal-content medium-dialog mobile-bridge-dialog" onClick={(e) => e.stopPropagation()}>
              <button type="button" className="modal-close" onClick={() => setShowMobileModal(false)} title="Close">
                <X size={20} />
              </button>
              <div className="mobile-bridge-header">
                <div className="mobile-bridge-icon">
                  <Smartphone size={22} />
                </div>
                <div>
                  <h3>EngiBot Web &harr; Mobile Link</h3>
                  <p>
                    {user
                      ? 'Scan from your phone to open this exact signed-in account and chat on Mobile.'
                      : 'Open EngiBot on Android or iOS with live account, branch, and chat history sync.'}
                  </p>
                </div>
              </div>

              <div className="mobile-sync-status">
                <CheckCircle2 size={14} />
                <span>Live Cloud Sync Active &bull; Backend: engibot-n8e6.onrender.com</span>
              </div>

              <div className="mobile-qr-mode-tabs">
                <button
                  type="button"
                  className={mobileQrMode === 'universal' ? 'active' : ''}
                  onClick={() => setMobileQrMode('universal')}
                >
                  <QrCode size={14} />
                  <span>Phone Camera QR (Recommended)</span>
                </button>
                <button
                  type="button"
                  className={mobileQrMode === 'scheme' ? 'active' : ''}
                  onClick={() => setMobileQrMode('scheme')}
                >
                  <Smartphone size={14} />
                  <span>App Deep Link (engibot://)</span>
                </button>
              </div>

              <div className="mobile-qr-stage">
                {mobileHandoffState.loading ? (
                  <div className="mobile-qr-loading">
                    <RefreshCw size={22} className="spinner" />
                    <span>Generating 5-min one-time transfer link...</span>
                  </div>
                ) : (
                  <div className="mobile-qr-card">
                    <QRCodeSVG value={qrValue || 'https://engibot.pages.dev/'} size={184} level="M" />
                  </div>
                )}
                {mobileHandoffState.error && (
                  <p className="mobile-bridge-warn">{mobileHandoffState.error}</p>
                )}
                <p className="mobile-qr-caption">
                  {user && mobileHandoffState.code
                    ? (mobileHandoffState.conversationId
                      ? `Single-use 5-minute QR transfer includes Session #${mobileHandoffState.conversationId}.`
                      : 'Single-use 5-minute QR logs your phone straight into your account.')
                    : `Scheme: ${platformConfig?.mobile_scheme || 'engibot'}://open • Package: ${platformConfig?.android_package || 'com.engibot.app'}`}
                </p>
              </div>

              <div className="mobile-bridge-actions">
                <a href={mobileHandoffState.mobileLink} className="mobile-primary-cta">
                  <Smartphone size={15} />
                  <span>Open in EngiBot App</span>
                </a>
                <button
                  type="button"
                  className="mobile-secondary-cta"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(qrValue);
                      setCopiedMobileLink(true);
                      setTimeout(() => setCopiedMobileLink(false), 2000);
                    } catch {
                      setCopiedMobileLink(false);
                    }
                  }}
                >
                  {copiedMobileLink ? <Check size={15} /> : <Copy size={15} />}
                  <span>{copiedMobileLink ? 'Copied!' : 'Copy Link'}</span>
                </button>
                {user && (
                  <button
                    type="button"
                    className="mobile-secondary-cta"
                    onClick={openMobileHandoffModal}
                    disabled={mobileHandoffState.loading}
                    title="Generate a fresh transfer QR code"
                  >
                    <RefreshCw size={15} className={mobileHandoffState.loading ? 'spinner' : ''} />
                    <span>New QR</span>
                  </button>
                )}
              </div>

              {platformConfig?.mobile_download_url && (
                <a
                  href={platformConfig.mobile_download_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mobile-apk-link"
                >
                  <Download size={14} />
                  <span>Download Android App Build (com.engibot.app)</span>
                  <ExternalLink size={13} />
                </a>
              )}
            </div>
          </div>
        )}
      </>
    );
  };

  if (!user) {
    return (
      <div className="app-container auth-container" style={getBackgroundStyle(DISCIPLINES[0].bgUrl)}>
        <div className={`auth-card glass-panel ${authMode === 'register' ? 'register-card' : ''}`}>
          <div className="brand-icon mx-auto">
            <img src="/logo.png" alt="EngiBot Logo" style={{ width: 'auto', height: '100%', objectFit: 'contain' }} />
          </div>

          {authMode === 'register' ? (
            regStep === 'verify-otp' ? (
              <>
                <h2>Verify Your Email</h2>
                <p>Enter the 6-digit verification code to activate your account</p>
              </>
            ) : (
              <>
                <h2>Create Your Account</h2>
                <p>Choose your engineering branch and verify your email</p>
              </>
            )
          ) : authMode === 'forgot' ? (
            <>
              <h2>Reset Password</h2>
              <p>Recover access to your EngiBot account</p>
            </>
          ) : (
            <>
              <h2>Welcome to EngiBot</h2>
              <p>Instant engineering intelligence & AI tutoring</p>
            </>
          )}

          {/* Auth Mode Switcher Tabs */}
          {authMode !== 'register' && authMode !== 'forgot' && (
            <div className="auth-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'otp'}
                className={`auth-tab-btn ${authMode === 'otp' ? 'active' : ''}`}
                onClick={() => { setAuthMode('otp'); setAuthAlert(null); }}
              >
                <Mail size={16} />
                <span>Email OTP</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'login'}
                className={`auth-tab-btn ${authMode === 'login' ? 'active' : ''}`}
                onClick={() => { setAuthMode('login'); setAuthAlert(null); }}
              >
                <Key size={16} />
                <span>Password</span>
              </button>
            </div>
          )}


          {/* Status / Alert Feedback */}
          {authAlert && (
            <div className={`auth-alert ${authAlert.type}`}>
              {authAlert.type === 'error' ? (
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
              ) : authAlert.type === 'success' ? (
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
              ) : (
                <Sparkles size={16} style={{ flexShrink: 0 }} />
              )}
              <div style={{ flex: 1 }}>
                <div>{authAlert.text}</div>
                {authAlert.isUnregistered && (
                  <div style={{ marginTop: '8px' }}>
                    <button
                      type="button"
                      className="save-btn"
                      style={{ padding: '6px 14px', fontSize: '0.82rem', width: 'auto', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      onClick={() => {
                        const cleanMail = emailInput.trim().toLowerCase();
                        const suggestedUser = cleanMail.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '');
                        setAuthMode('register');
                        setRegStep('form');
                        setRegFormData(prev => ({
                          ...prev,
                          email: cleanMail,
                          username: prev.username || suggestedUser
                        }));
                        setAuthAlert(null);
                        setTimeout(() => {
                          const nameInput = document.getElementById('reg-fullName') || document.querySelector('input[name="fullName"]');
                          nameInput?.focus();
                        }, 100);
                      }}
                    >
                      <UserPlus size={14} />
                      <span>Create New Account</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 1. EMAIL OTP LOGIN FLOW */}
          {authMode === 'otp' && otpStep === 'enter-email' && (
            <form onSubmit={handleSendOtp} className="auth-form">
              <div className="auth-badge-icon">
                <Mail size={24} />
              </div>
              <p style={{ margin: '0 0 1rem', fontSize: '0.92rem', color: 'var(--text-secondary)' }}>
                Sign in password-free with a one-time verification code sent directly to your mail ID.
              </p>

              <div className="input-with-icon">
                <Mail size={18} className="input-icon" />
                <input
                  name="email"
                  type="text"
                  placeholder="Enter your Mail ID or Username"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  required
                  autoFocus
                  autoComplete="username email"
                />
              </div>

              <button type="submit" className="save-btn" disabled={isSendingOtp}>
                {isSendingOtp ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <RefreshCw size={16} className="spinner" /> Sending OTP...
                  </span>
                ) : (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    Send Verification Code <ArrowRight size={16} />
                  </span>
                )}
              </button>
            </form>
          )}

          {authMode === 'otp' && otpStep === 'enter-code' && (
            <form onSubmit={handleVerifyOtp} className="auth-form">
              <div className="auth-badge-icon">
                <ShieldCheck size={24} />
              </div>

              <div className="otp-email-chip">
                <Mail size={14} />
                <span>{emailInput}</span>
                <button
                  type="button"
                  className="otp-edit-btn"
                  onClick={() => { setOtpStep('enter-email'); setAuthAlert(null); }}
                  title="Change email"
                >
                  <Edit3 size={12} /> Change
                </button>
              </div>

              <p style={{ margin: '0 0 1.25rem', fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                We've sent a 6-digit verification code to your mail ID. Please check your inbox (and spam folder) and enter it below.
              </p>

              <input
                name="otpCode"
                type="text"
                className="otp-code-input"
                placeholder="••••••"
                maxLength={6}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                value={otpInput}
                onChange={(e) => {
                  const val = e.target.value.replace(/[^0-9]/g, '').slice(0, 6)
                  setOtpInput(val)
                }}
                required
                autoFocus
              />

              <button
                type="submit"
                className="save-btn"
                disabled={isVerifyingOtp || otpInput.length < 6}
              >
                {isVerifyingOtp ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <RefreshCw size={16} className="spinner" /> Verifying...
                  </span>
                ) : (
                  'Verify & Sign In'
                )}
              </button>

              <div className="resend-row">
                {countdown > 0 ? (
                  <span>Resend code in <strong>{countdown}s</strong></span>
                ) : (
                  <button
                    type="button"
                    className="resend-btn"
                    onClick={handleSendOtp}
                    disabled={isSendingOtp}
                  >
                    <RefreshCw size={13} className={isSendingOtp ? "spinner" : ""} /> Resend OTP
                  </button>
                )}
              </div>
            </form>
          )}

          {/* 2. PASSWORD LOGIN FLOW */}
          {authMode === 'login' && (
            <form onSubmit={handlePasswordLogin} className="auth-form">
              <div className="input-with-icon">
                <User size={18} className="input-icon" />
                <input
                  name="username"
                  type="text"
                  placeholder="Username or Mail ID"
                  required
                  autoComplete="username"
                />
              </div>
              <div className="input-with-icon">
                <Key size={18} className="input-icon" />
                <input
                  name="password"
                  type="password"
                  placeholder="Password"
                  required
                  autoComplete="current-password"
                />
              </div>
              <div className="forgot-password-link-row">
                <button
                  type="button"
                  className="text-btn forgot-pwd-link"
                  onClick={() => {
                    setAuthMode('forgot');
                    setForgotStep('request-otp');
                    setForgotEmail('');
                    setAuthAlert(null);
                  }}
                >
                  Forgot Password?
                </button>
              </div>
              <button type="submit" className="save-btn" disabled={isAuthenticating}>
                {isAuthenticating ? 'Signing In...' : 'Sign In'}
              </button>
            </form>
          )}

          {/* 3. FORGOT PASSWORD FLOW */}
          {authMode === 'forgot' && forgotStep === 'request-otp' && (
            <form onSubmit={handleForgotSendOtp} className="auth-form">
              <div className="auth-badge-icon">
                <Key size={24} />
              </div>
              <p style={{ margin: '0 0 1.25rem', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                Enter your registered email address and we'll send you a 6-digit verification code to reset your password.
              </p>
              <div className="input-with-icon">
                <Mail size={18} className="input-icon" />
                <input
                  name="forgotEmail"
                  type="email"
                  placeholder="Registered Email Address"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  required
                  autoFocus
                />
              </div>
              <button type="submit" className="save-btn" disabled={isSendingForgotOtp}>
                {isSendingForgotOtp ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <RefreshCw size={16} className="spinner" /> Sending Reset Code...
                  </span>
                ) : (
                  'Send Reset Code'
                )}
              </button>
              <button
                type="button"
                className="text-btn"
                style={{ marginTop: '0.75rem', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}
                onClick={() => {
                  setAuthMode('login');
                  setAuthAlert(null);
                }}
              >
                <ArrowLeft size={13} /> Back to Sign In
              </button>
            </form>
          )}

          {authMode === 'forgot' && forgotStep === 'reset-password' && (
            <form onSubmit={handleForgotResetPassword} className="auth-form">
              <div className="auth-badge-icon">
                <ShieldCheck size={24} />
              </div>
              <div className="otp-email-chip">
                <Mail size={14} />
                <span>{forgotEmail}</span>
                <button
                  type="button"
                  className="otp-edit-btn"
                  onClick={() => { setForgotStep('request-otp'); setAuthAlert(null); }}
                  title="Change email"
                >
                  <Edit3 size={12} /> Edit
                </button>
              </div>
              <p style={{ margin: '0 0 1rem', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                Enter the 6-digit code sent to your email and choose your new password.
              </p>

              <div className="input-group" style={{ textAlign: 'left', marginBottom: '0.5rem' }}>
                <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px', display: 'block' }}>
                  6-Digit Verification Code
                </label>
                <input
                  name="forgotOtp"
                  type="text"
                  className="otp-code-input"
                  placeholder="••••••"
                  maxLength={6}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={forgotOtp}
                  onChange={(e) => setForgotOtp(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                  required
                  autoFocus
                />
              </div>

              <div className="input-with-icon">
                <Key size={18} className="input-icon" />
                <input
                  name="newPassword"
                  type="password"
                  placeholder="New Password (min. 6 chars)"
                  value={forgotNewPassword}
                  onChange={(e) => setForgotNewPassword(e.target.value)}
                  minLength={6}
                  required
                />
              </div>

              <div className="input-with-icon">
                <Lock size={18} className="input-icon" />
                <input
                  name="confirmPassword"
                  type="password"
                  placeholder="Confirm New Password"
                  value={forgotConfirmPassword}
                  onChange={(e) => setForgotConfirmPassword(e.target.value)}
                  minLength={6}
                  required
                />
              </div>

              <button type="submit" className="save-btn" disabled={isResettingPassword || forgotOtp.length < 6}>
                {isResettingPassword ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <RefreshCw size={16} className="spinner" /> Updating Password...
                  </span>
                ) : (
                  'Reset Password & Sign In'
                )}
              </button>

              <div className="resend-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className="resend-btn"
                  onClick={() => { setForgotStep('request-otp'); setAuthAlert(null); }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <ArrowLeft size={13} /> Back
                </button>
                {forgotCountdown > 0 ? (
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    Resend code in <strong>{forgotCountdown}s</strong>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="resend-btn"
                    onClick={handleForgotSendOtp}
                    disabled={isSendingForgotOtp}
                  >
                    <RefreshCw size={13} className={isSendingForgotOtp ? "spinner" : ""} /> Resend OTP
                  </button>
                )}
              </div>
            </form>
          )}

          {/* 3. REGISTRATION FLOW - STEP 1: FORM */}
          {authMode === 'register' && regStep === 'form' && (
            <form onSubmit={handleRegisterSendOtp} noValidate className="auth-form register-form-with-branch">
              <div className="input-group">
                <label htmlFor="reg-fullName" className="input-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <User size={14} /> Full Name <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <input
                  id="reg-fullName"
                  name="fullName"
                  type="text"
                  placeholder="Enter your Full Name"
                  value={regFormData.fullName}
                  onChange={(e) => setRegFormData(prev => ({ ...prev, fullName: e.target.value }))}
                  required
                  autoFocus
                  autoComplete="name"
                />
              </div>

              <div className="input-group">
                <label htmlFor="reg-email" className="input-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Mail size={14} /> Email Address <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <input
                  id="reg-email"
                  name="email"
                  type="email"
                  placeholder="name@example.com (for verification OTP)"
                  value={regFormData.email}
                  onChange={(e) => setRegFormData(prev => ({ ...prev, email: e.target.value }))}
                  required
                  autoComplete="email"
                />
              </div>

              <div className="input-group">
                <label htmlFor="dob" className="input-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Calendar size={14} /> Date of Birth <span style={{ color: '#ef4444' }}>* (Must be 18+)</span>
                </label>
                <input
                  name="dob"
                  id="dob"
                  type="date"
                  value={regFormData.dob}
                  onChange={(e) => setRegFormData(prev => ({ ...prev, dob: e.target.value }))}
                  required
                />
              </div>

              <div className="input-group">
                <label htmlFor="reg-username" className="input-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <User size={14} /> Choose Username <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <input
                  id="reg-username"
                  name="username"
                  type="text"
                  placeholder="Choose unique username"
                  value={regFormData.username}
                  onChange={(e) => setRegFormData(prev => ({ ...prev, username: e.target.value }))}
                  required
                  autoComplete="username"
                />
              </div>

              <div className="input-group">
                <label htmlFor="reg-password" className="input-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Key size={14} /> Choose Password <span style={{ color: '#ef4444' }}>* (min 4 chars)</span>
                </label>
                <input
                  id="reg-password"
                  name="password"
                  type="password"
                  placeholder="Choose a password (min 4 characters)"
                  value={regFormData.password}
                  onChange={(e) => setRegFormData(prev => ({ ...prev, password: e.target.value }))}
                  required
                  autoComplete="new-password"
                />
              </div>

              {/* Engineering Branch Selector */}
              <div className="auth-branch-section">
                <div className="auth-branch-header">
                  <Layers size={15} className="auth-branch-header-icon" />
                  <span className="auth-branch-title">Choose Your Engineering Branch</span>
                </div>
                <p className="auth-branch-subtext">
                  EngiBot will specialize its technical answers, calculations, and standards in this branch.
                </p>

                <div className="auth-branch-pills-grid">
                  {DISCIPLINES.map(d => {
                    const Icon = d.icon;
                    const isSelected = registerBranch === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        className={`auth-branch-pill-btn ${isSelected ? 'selected' : ''}`}
                        onClick={() => {
                          setRegisterBranch(d.id);
                          setRegFormData(prev => ({ ...prev, discipline: d.id }));
                        }}
                      >
                        <Icon size={15} className="branch-pill-btn-icon" />
                        <span className="branch-pill-btn-text">{d.name}</span>
                        {isSelected && <Check size={14} className="branch-pill-btn-check" />}
                      </button>
                    );
                  })}
                </div>
                <div className="auth-branch-footer-note">
                  Selected: <strong>{DISCIPLINES.find(d => d.id === registerBranch)?.name}</strong>
                </div>
              </div>

              {/* Default Operating Mode Selector */}
              <div className="auth-branch-section">
                <div className="auth-branch-header">
                  <BookOpen size={15} className="auth-branch-header-icon" />
                  <span className="auth-branch-title">Choose Default Operating Mode</span>
                </div>
                <p className="auth-branch-subtext">
                  Choose how EngiBot structures its explanations, calculations, and standards.
                </p>

                <div className="auth-mode-pills-grid">
                  <button
                    type="button"
                    className={`auth-mode-pill-btn ${registerMode === 'learn' ? 'selected' : ''}`}
                    onClick={() => {
                      setRegisterMode('learn');
                      setRegFormData(prev => ({ ...prev, preferred_mode: 'learn' }));
                    }}
                  >
                    <div className="mode-pill-header">
                      <BookOpen size={15} className="mode-pill-icon" />
                      <span className="mode-pill-name">Learn Mode</span>
                      {registerMode === 'learn' && <Check size={14} className="branch-pill-btn-check" />}
                    </div>
                    <span className="mode-pill-desc">Step-by-step guidance, formulas & exam prep concepts</span>
                  </button>

                  <button
                    type="button"
                    className={`auth-mode-pill-btn ${registerMode === 'work' ? 'selected' : ''}`}
                    onClick={() => {
                      setRegisterMode('work');
                      setRegFormData(prev => ({ ...prev, preferred_mode: 'work' }));
                    }}
                  >
                    <div className="mode-pill-header">
                      <Briefcase size={15} className="mode-pill-icon" />
                      <span className="mode-pill-name">Work Mode</span>
                      {registerMode === 'work' && <Check size={14} className="branch-pill-btn-check" />}
                    </div>
                    <span className="mode-pill-desc">Concise solutions, engineering standards & field codes</span>
                  </button>
                </div>

                <div className="auth-lock-notice">
                  <ShieldCheck size={14} />
                  <span>
                    <strong>Permanent Choice:</strong> Engineering Branch and Operating Mode cannot be changed after account creation.
                  </span>
                </div>
              </div>

              {/* Instant Visible Alert Feedback above button */}
              {authAlert && (
                <div id="register-bottom-alert" className={`auth-alert ${authAlert.type}`} style={{ marginBottom: '1rem', textAlign: 'left' }}>
                  {authAlert.type === 'error' ? (
                    <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  ) : authAlert.type === 'success' ? (
                    <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                  ) : (
                    <Sparkles size={16} style={{ flexShrink: 0 }} />
                  )}
                  <div style={{ flex: 1 }}>{authAlert.text}</div>
                </div>
              )}

              <button
                type="submit"
                className="save-btn"
                disabled={isSendingRegOtp}
                onClick={handleRegisterSendOtp}
              >
                {isSendingRegOtp ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <RefreshCw size={16} className="spinner" /> Sending Verification Code...
                  </span>
                ) : (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    Continue to Email Verification <ArrowRight size={16} />
                  </span>
                )}
              </button>
            </form>
          )}

          {/* 3. REGISTRATION FLOW - STEP 2: VERIFY OTP */}
          {authMode === 'register' && regStep === 'verify-otp' && (
            <form onSubmit={handleRegisterVerifyOtp} className="auth-form">
              <div className="auth-badge-icon">
                <ShieldCheck size={24} />
              </div>

              <div className="otp-email-chip">
                <Mail size={14} />
                <span>{regFormData.email}</span>
                <button
                  type="button"
                  className="otp-edit-btn"
                  onClick={() => { setRegStep('form'); setAuthAlert(null); }}
                  title="Edit details"
                >
                  <Edit3 size={12} /> Edit
                </button>
              </div>

              <div className="auth-branch-footer-note" style={{ textAlign: 'center', borderTop: 'none', padding: '0 0 8px' }}>
                Branch: <strong>{DISCIPLINES.find(d => d.id === (registerBranch || regFormData.discipline))?.name}</strong> • Mode: <strong>{registerMode === 'work' ? 'Work Mode' : 'Learn Mode'}</strong>
                <div style={{ fontSize: '0.69rem', color: '#64748b', marginTop: '2px' }}>
                  🔒 Both settings are permanently locked to your account upon creation.
                </div>
              </div>

              <p style={{ margin: '0 0 1.25rem', fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Enter the 6-digit verification code sent to your email to create and activate your account.
              </p>

              <input
                name="regOtpCode"
                type="text"
                className="otp-code-input"
                placeholder="••••••"
                maxLength={6}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                value={regOtpInput}
                onChange={(e) => {
                  const val = e.target.value.replace(/[^0-9]/g, '').slice(0, 6)
                  setRegOtpInput(val)
                }}
                required
                autoFocus
              />

              <button
                type="submit"
                className="save-btn"
                disabled={isVerifyingRegOtp || regOtpInput.length < 6}
              >
                {isVerifyingRegOtp ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    <RefreshCw size={16} className="spinner" /> Creating Account...
                  </span>
                ) : (
                  'Verify & Create Account'
                )}
              </button>

              <div className="resend-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.5rem' }}>
                <button
                  type="button"
                  className="resend-btn"
                  onClick={() => { setRegStep('form'); setAuthAlert(null); }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <ArrowLeft size={13} /> Back to Edit
                </button>

                {regCountdown > 0 ? (
                  <span>Resend code in <strong>{regCountdown}s</strong></span>
                ) : (
                  <button
                    type="button"
                    className="resend-btn"
                    onClick={handleRegisterSendOtp}
                    disabled={isSendingRegOtp}
                  >
                    <RefreshCw size={13} className={isSendingRegOtp ? "spinner" : ""} /> Resend OTP
                  </button>
                )}
              </div>
            </form>
          )}

          {/* Switch Footer */}
          <div className="auth-switch">
            {authMode === 'register' ? (
              <p>
                Already have an account?{' '}
                <button
                  className="text-btn"
                  type="button"
                  onClick={() => {
                    setAuthMode('otp');
                    setOtpStep('enter-email');
                    setRegStep('form');
                    setAuthAlert(null);
                  }}
                >
                  Login with Email OTP
                </button>
              </p>
            ) : authMode === 'forgot' ? (
              <p>
                Remember your password?{' '}
                <button
                  className="text-btn"
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthAlert(null);
                  }}
                >
                  Sign In
                </button>
              </p>
            ) : (
              <p>
                Don't have an account?{' '}
                <button
                  className="text-btn"
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setRegStep('form');
                    setAuthAlert(null);
                  }}
                >
                  Create one now
                </button>
              </p>
            )}
          </div>

          <div style={{ marginTop: '0.85rem', textAlign: 'center' }}>
            <button
              type="button"
              className="text-btn"
              onClick={openMobileHandoffModal}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem' }}
            >
              <Smartphone size={14} />
              <span>Open Mobile App / Phone Link</span>
            </button>
          </div>
        </div>

        {/* Mobile Bridge & Admin Modal */}
        {renderMobileBridgeModal()}
        {renderAdminModal()}
      </div>
    )
  }

  // Logged In Chat Workspace
  return (
    <div className="app-container" style={getBackgroundStyle(activeDiscipline.bgUrl)}>
      {isMobileSidebarOpen && (
        <div
          className="sidebar-mobile-backdrop"
          onClick={() => setIsMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside className={`sidebar ${isMobileSidebarOpen ? 'mobile-open' : ''}`}>
        <div className="brand">
          <div className="brand-icon">
            <img src="/logo.png" alt="EngiBot Logo" style={{ width: 'auto', height: '100%', objectFit: 'contain' }} />
          </div>
          <h1>EngiBot</h1>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={() => setIsMobileSidebarOpen(false)}
            aria-label="Close menu"
            title="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        {/* ChatGPT-style New Chat button */}
        <button className="new-chat-btn" onClick={() => handleNewChat()} title="Start a fresh conversation">
          <Plus size={18} />
          <span>New Chat</span>
        </button>

        {/* Conversation History Header */}
        <div className="history-header-row">
          <MessageSquare size={13} />
          <span>Recent Chats ({conversations.length})</span>
        </div>

        {/* Tab Content: History List (Always Active) */}
        <div className="history-list">
          {conversations.length === 0 ? (
            <div className="history-empty">
              <MessageSquare size={26} opacity={0.35} />
              <p>No chat history yet.<br />Ask your first question!</p>
            </div>
          ) : (
            conversations.map(conv => {
              const isActive = currentConversationId === conv.id;
              const isEditing = editingConvId === conv.id;

              return (
                <div
                  key={conv.id}
                  className={`history-item ${isActive ? 'active' : ''}`}
                  onClick={() => !isEditing && handleSelectConversation(conv)}
                >
                  <div className="history-item-icon">
                    <MessageSquare size={15} />
                  </div>

                  {isEditing ? (
                    <form
                      className="history-edit-form"
                      onSubmit={(e) => handleRenameConversation(conv.id, e)}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        className="history-edit-input"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditingConvId(null);
                        }}
                      />
                      <button type="submit" className="history-action-btn" title="Save title">
                        <Check size={13} color="#10b981" />
                      </button>
                      <button type="button" className="history-action-btn" onClick={() => setEditingConvId(null)} title="Cancel">
                        <X size={13} color="#ef4444" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="history-item-content">
                        <span className="history-item-title" title={conv.title}>
                          {conv.title}
                        </span>
                        <div className="history-item-meta">
                          <span className="history-item-badge">{conv.discipline || 'general'}</span>
                        </div>
                      </div>

                      <div className="history-item-actions">
                        <button
                          type="button"
                          className="history-action-btn"
                          title="Rename chat"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingConvId(conv.id);
                            setEditingTitle(conv.title);
                          }}
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="history-action-btn delete"
                          title="Delete chat"
                          onClick={(e) => handleDeleteConversation(conv.id, e)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="user-profile">
          <div
            className="user-info"
            onClick={() => openAccountModal('profile')}
            style={{ cursor: 'pointer', flex: 1, minWidth: 0 }}
            title="Manage Account & Your Data"
          >
            <User size={18} style={{ flexShrink: 0 }} />
            <div style={{ display: 'flex', flexDirection: 'column', textAlign: 'left', overflow: 'hidden', flex: 1 }}>
              <span style={{ fontWeight: 600, fontSize: '0.9rem', whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' }}>
                {user.name || user.username}
              </span>
              <div
                className="user-profile-branch-badge locked"
                title={`Engineering Branch: ${activeDiscipline.name} (Permanent)`}
              >
                <activeDiscipline.icon size={11} />
                <span>{activeDiscipline.name}</span>
                <ShieldCheck size={10} style={{ marginLeft: '3px', color: '#2563eb' }} />
              </div>
            </div>
          </div>
          <div className="user-profile-actions">
            {user?.email === 'soubhaxainnovations@gmail.com' && (
              <button
                type="button"
                className="account-settings-btn"
                onClick={() => {
                  setIsMobileSidebarOpen(false);
                  if (!isAdminAuthenticated) {
                    setAdminLoginStep('email');
                    setAdminEmailInput(user?.email || '');
                    setAdminOtpInput('');
                    setAdminMfaInput('');
                    setAdminMfaToken('');
                    setAdminAuthAlert(null);
                  } else {
                    fetchAdminData(adminTab, adminToken);
                  }
                  setShowAdminModal(true);
                }}
                title="Administrator Control Center"
              >
                <ShieldCheck size={16} />
              </button>
            )}
            <button
              type="button"
              className="account-settings-btn"
              onClick={() => openAccountModal('data')}
              title="Account & Manage Your Data"
            >
              <SlidersHorizontal size={16} />
            </button>
            <button type="button" className="logout-btn" onClick={() => handleLogout(false)} title="Logout">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Chat Area */}
      <main
        className={`chat-area ${isDragOver ? 'drag-over' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {isDragOver && (
          <div className="drag-overlay-banner">
            📁 Drop your image, video, or file to attach
          </div>
        )}

        <header className="chat-header">
          <div className="chat-header-main">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open menu and chat history"
              title="Menu & Chats"
            >
              <Menu size={20} />
            </button>
            <div className="header-info">
              <div className="header-title-row">
                <h2>
                  {currentConversationId ? (
                    conversations.find(c => c.id === currentConversationId)?.title || `${activeDiscipline.name} Expert`
                  ) : (
                    `${activeDiscipline.name} Expert`
                  )}
                </h2>
                <div
                  className="header-branch-pill locked"
                  title={`Engineering Branch: ${activeDiscipline.name} (Permanently locked to your account)`}
                >
                  {(() => {
                    const Icon = activeDiscipline.icon;
                    return <Icon size={14} className="branch-pill-icon" />;
                  })()}
                  <span>{activeDiscipline.name}</span>
                  <ShieldCheck size={12} className="branch-pill-lock" title="Branch is permanently locked" />
                </div>
              </div>
              <p>
                {currentConversationId ? (
                  <span>Branch: <strong>{activeDiscipline.name}</strong> • Specialized engineering assistant</span>
                ) : (
                  `Specialized ${activeDiscipline.name} problem-solving, standard citations & calculations`
                )}
              </p>
            </div>
            <button
              type="button"
              className="mobile-header-new-btn"
              onClick={() => handleNewChat()}
              aria-label="Start new chat"
              title="New Chat"
            >
              <Plus size={18} />
            </button>
          </div>
          <div className="header-actions">
            {/* Operating Mode Indicator (Permanent) */}
            <div
              className={`mode-toggle-btn locked ${activeMode}`}
              title={`Operating Mode: ${activeMode === 'learn' ? 'Learn Mode' : 'Work Mode'} (Permanently locked to your account)`}
            >
              {activeMode === 'learn' ? <BookOpen size={14} /> : <Briefcase size={14} />}
              <span>{activeMode === 'learn' ? 'Learn Mode' : 'Work Mode'}</span>
              <ShieldCheck size={12} className="mode-pill-lock" title="Operating mode is permanently locked" />
            </div>

            {/* Branch Calculators */}
            <button
              type="button"
              className="header-tool-btn"
              onClick={() => {
                if (['civil', 'eee', 'ece', 'cse', 'mech'].includes(activeDiscipline.id)) {
                  setCalcTab(activeDiscipline.id);
                } else {
                  setCalcTab('general');
                }
                setShowCalcModal(true);
              }}
              title="Engineering Calculators (Beam Bending, Cable Sizing, Circuit, Algorithm, Stress, Units)"
            >
              <Calculator size={14} />
              <span>Calculators</span>
            </button>

            {/* Exam Prep Mode (Student / Learn Mode only) */}
            {!isWorkMode && (
              <button
                type="button"
                className="header-tool-btn"
                onClick={() => setShowExamModal(true)}
                title="Exam Mode: University PYQs, Quizzes & Formula Flashcards"
              >
                <GraduationCap size={14} />
                <span>Exam Prep</span>
              </button>
            )}

            {/* Audit Logs */}
            <button
              type="button"
              className="header-tool-btn"
              onClick={() => {
                fetchCalculationLogs();
                setShowLogsModal(true);
              }}
              title="View Calculation Audit Logs"
            >
              <FileCheck size={14} />
              <span>Logs</span>
            </button>
          </div>
        </header>

        <div className="messages-container">
          {platformConfig?.maintenance_mode && (
            <div className="maintenance-banner" role="alert">
              <AlertTriangle size={16} />
              <span>
                <strong>Maintenance Mode Active:</strong> Chat responses are currently restricted to administrators while updates are underway.
              </span>
            </div>
          )}
          {isServerOffline && (
            <div className="server-offline-banner" role="status">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{serverStatusNote || 'Backend connection interrupted. Server may be waking up or cooling down.'}</span>
              </div>
              <button type="button" className="server-retry-btn" onClick={checkServerHealth}>
                <RefreshCw size={13} />
                <span>Retry</span>
              </button>
            </div>
          )}
          {messages.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">
                {(() => {
                  const ActiveIcon = activeDiscipline.icon;
                  return <ActiveIcon size={40} />;
                })()}
              </div>
              <h3>How can I help you today, {user.name?.split(' ')[0] || user.username}?</h3>
              <p>
                {platformConfig?.custom_greeting?.trim()
                  ? platformConfig.custom_greeting
                  : `I'm your ${activeDiscipline.name} assistant. Ask me to solve problems, explain concepts, analyze diagrams, or inspect documents.`}
              </p>
            </div>
          ) : (
            messages.map((msg, index) => (
              <div key={msg.clientKey || msg.id || index} className={`message ${msg.role}`}>
                <div className="avatar">
                  {msg.role === 'user' ? <User size={20} /> : <Bot size={20} />}
                </div>
                <div className="message-content">
                  {/* Attached media display */}
                  {msg.attachment_url && (
                    <div className="attachment-display">
                      {msg.attachment_type === 'image' && (
                        <div className="image-attachment-wrapper">
                          <img
                            src={resolveAttachmentUrl(msg.attachment_url)}
                            alt={msg.file_name || 'Attached image'}
                            className="chat-image-preview"
                            onClick={() => window.open(resolveAttachmentUrl(msg.attachment_url), '_blank')}
                            title="Click to view full image in new tab"
                          />
                          {msg.file_name && (
                            <span className="attachment-filename">
                              <Image size={12} /> {msg.file_name}
                            </span>
                          )}
                        </div>
                      )}

                      {msg.attachment_type === 'video' && (
                        <div className="video-attachment-wrapper">
                          <video
                            controls
                            src={resolveAttachmentUrl(msg.attachment_url)}
                            className="chat-video-player"
                            preload="metadata"
                          >
                            Your browser does not support the video tag.
                          </video>
                          {msg.file_name && (
                            <span className="attachment-filename">
                              <Video size={12} /> {msg.file_name}
                            </span>
                          )}
                        </div>
                      )}

                      {msg.attachment_type === 'file' && (
                        <a
                          href={resolveAttachmentUrl(msg.attachment_url)}
                          download={msg.file_name || 'attachment'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="file-attachment-card"
                          title={`Download ${msg.file_name || 'file'}`}
                        >
                          <div className="file-icon-badge">
                            <FileText size={18} />
                          </div>
                          <div className="file-card-details">
                            <span className="file-card-title">{msg.file_name || 'Download Attachment'}</span>
                            <span className="file-card-subtitle">{formatFileSize(msg.file_size)} • Click to download</span>
                          </div>
                          <Download size={16} className="file-download-btn-icon" />
                        </a>
                      )}
                    </div>
                  )}

                  {/* Message text */}
                  {msg.role === 'ai' && msg.isStreaming && !msg.content && (
                    <div className="streaming-status-row">
                      <div className="typing-indicator">
                        <span></span><span></span><span></span>
                      </div>
                      <span>Thinking with {currentModelConfig.shortName}...</span>
                    </div>
                  )}

                  {msg.content && (
                    <div className="message-text">
                      {msg.role === 'ai' ? (
                        <>
                          <ChatMessageMarkdown content={msg.content} />
                          {msg.isStreaming && (
                            <div className="streaming-cursor-bar" aria-label="Generating response">
                              <span className="streaming-cursor" />
                            </div>
                          )}
                        </>
                      ) : (
                        <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                      )}
                    </div>
                  )}

                  {/* Voice Read Aloud action and Faculty Escalation for AI responses */}
                  {msg.role === 'ai' && !msg.isStreaming && (
                    <div className="message-actions">
                      <button
                        type="button"
                        className={`speak-action-btn ${speakingIndex === index ? 'speaking' : ''}`}
                        onClick={() => speakMessage(msg.content, index)}
                        title={speakingIndex === index ? 'Stop speaking' : 'Read answer aloud'}
                      >
                        {speakingIndex === index ? <VolumeX size={13} /> : <Volume2 size={13} />}
                        <span>{speakingIndex === index ? 'Stop' : 'Listen'}</span>
                      </button>

                      {msg.id && (
                        <>
                          <button
                            type="button"
                            className={`speak-action-btn feedback-btn ${msg.feedback === 1 ? 'active-positive' : ''}`}
                            onClick={() => handleMessageFeedback(msg.id, index, 1)}
                            title="Helpful answer (records positive CSAT)"
                          >
                            <ThumbsUp size={13} />
                          </button>
                          <button
                            type="button"
                            className={`speak-action-btn feedback-btn ${msg.feedback === -1 ? 'active-negative' : ''}`}
                            onClick={() => handleMessageFeedback(msg.id, index, -1)}
                            title="Needs improvement (records negative CSAT)"
                          >
                            <ThumbsDown size={13} />
                          </button>
                        </>
                      )}

                      {(msg.model_used || msg.model) && (
                        <span className="msg-model-tag" title={`Generated via ${msg.model_used || msg.model}`}>
                          <Zap size={11} style={{ color: '#f59e0b' }} />
                          <span>{msg.model_used || msg.model}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {msg.role === 'ai' && !msg.isStreaming && (msg.model_used || '').startsWith('Notice (Google Gemma 4') && (() => {
                    const prevUserPrompt = messages.slice(0, index).reverse().find(m => m.role === 'user')?.content || '';
                    if (!prevUserPrompt) return null;
                    return (
                      <div className="gemma-notice-actions">
                        <button
                          type="button"
                          className="gemma-recovery-btn primary"
                          disabled={isLoading}
                          onClick={() => {
                            handleSelectModel('gemma');
                            handleSendMessage(null, { overridePrompt: prevUserPrompt, overrideModel: 'gemma' });
                          }}
                        >
                          <RefreshCw size={13} />
                          <span>Retry Gemma 4</span>
                        </button>
                        <button
                          type="button"
                          className="gemma-recovery-btn"
                          disabled={isLoading}
                          onClick={() => {
                            handleSelectModel('auto');
                            handleSendMessage(null, { overridePrompt: prevUserPrompt, overrideModel: 'auto' });
                          }}
                        >
                          <Zap size={13} />
                          <span>Retry with Auto Smart-Route</span>
                        </button>
                        <button
                          type="button"
                          className="gemma-recovery-btn"
                          disabled={isLoading}
                          onClick={() => {
                            handleSelectModel('groq');
                            handleSendMessage(null, { overridePrompt: prevUserPrompt, overrideModel: 'groq' });
                          }}
                        >
                          <Cpu size={13} />
                          <span>Retry with Groq 120B</span>
                        </button>
                      </div>
                    );
                  })()}

                  {msg.role === 'ai' && !msg.isStreaming && String(msg.content || '').startsWith('Error:') && (() => {
                    const prevUserPrompt = messages.slice(0, index).reverse().find(m => m.role === 'user')?.content || '';
                    if (!prevUserPrompt) return null;
                    return (
                      <div className="gemma-notice-actions">
                        <button
                          type="button"
                          className="gemma-recovery-btn primary"
                          disabled={isLoading}
                          onClick={() => handleSendMessage(null, { overridePrompt: prevUserPrompt })}
                        >
                          <RefreshCw size={13} />
                          <span>Retry Last Question</span>
                        </button>
                      </div>
                    );
                  })()}
                </div>
              </div>
            ))
          )}

          {isLoading && !messages.some(m => m.isStreaming) && (
            <div className="message ai">
              <div className="avatar">
                <Bot size={20} />
              </div>
              <div className="message-content">
                <div className="typing-indicator">
                  <span></span><span></span><span></span>
                </div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="input-area">
          {/* Attachment Preview Tray */}
          {selectedFile && (
            <div className="attachment-preview-bar">
              <div className="attachment-preview-content">
                {selectedFile.type === 'image' && (
                  <img src={selectedFile.previewUrl} alt="Preview" className="preview-thumb" />
                )}
                {selectedFile.type === 'video' && (
                  <div className="preview-icon video">
                    <Video size={18} />
                  </div>
                )}
                {selectedFile.type === 'file' && (
                  <div className="preview-icon file">
                    <FileText size={18} />
                  </div>
                )}
                <div className="preview-meta">
                  <span className="preview-name">{selectedFile.name}</span>
                  <span className="preview-size">{formatFileSize(selectedFile.size)} • {selectedFile.type.toUpperCase()} READY</span>
                </div>
              </div>
              <button type="button" className="preview-remove-btn" onClick={handleRemoveFile} title="Remove attachment">
                <X size={16} />
              </button>
            </div>
          )}

          {/* Voice Listening Indicator Banner */}
          {isListening && (
            <div className="voice-listening-banner">
              <span className="voice-pulse-dot"></span>
              <span>🎙️ Listening to your voice... Speak your engineering question now</span>
              <button type="button" className="voice-stop-btn" onClick={toggleListening}>
                Done
              </button>
            </div>
          )}

          <div className="composer-box">
            {/* Hidden file input */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileSelect}
              style={{ display: 'none' }}
              accept={fileAcceptType}
            />

            {/* Textarea */}
            <textarea
              className="chat-input"
              placeholder={
                isListening
                  ? 'Listening to your voice...'
                  : selectedFile
                    ? `Ask about ${selectedFile.name} (or click Send)...`
                    : `Ask ${activeDiscipline.name} Expert anything, or attach files below...`
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={2}
            />

            {/* Bottom Actions Toolbar */}
            <div className="composer-toolbar">
              <div className="toolbar-left">
                <button
                  type="button"
                  className="toolbar-action-btn upload-main-btn"
                  onClick={() => {
                    setFileAcceptType('*/*');
                    setTimeout(() => fileInputRef.current?.click(), 50);
                  }}
                  title="Upload any file (Image, Video, Document, Code)"
                  disabled={isLoading || isUploading}
                >
                  <Paperclip size={15} />
                  <span>Upload File</span>
                </button>

                <button
                  type="button"
                  className="toolbar-action-btn toolbar-pill-btn"
                  onClick={() => {
                    setFileAcceptType('image/*');
                    setTimeout(() => fileInputRef.current?.click(), 50);
                  }}
                  title="Upload Image (PNG, JPG, Schematics)"
                  disabled={isLoading || isUploading}
                >
                  <Image size={14} />
                  <span>Image</span>
                </button>

                <button
                  type="button"
                  className="toolbar-action-btn toolbar-pill-btn"
                  onClick={() => {
                    setFileAcceptType('video/*');
                    setTimeout(() => fileInputRef.current?.click(), 50);
                  }}
                  title="Upload Video (MP4, WebM, Labs)"
                  disabled={isLoading || isUploading}
                >
                  <Video size={14} />
                  <span>Video</span>
                </button>

                <button
                  type="button"
                  className="toolbar-action-btn toolbar-pill-btn"
                  onClick={() => {
                    setFileAcceptType('.pdf,.docx,.xlsx,.pptx,.txt,.csv,.json,.py,.java,.c,.cpp,.h,.hpp,.sql,.js,.ts,.md');
                    setTimeout(() => fileInputRef.current?.click(), 50);
                  }}
                  title="Upload Document / Code (.pdf, .txt, .py)"
                  disabled={isLoading || isUploading}
                >
                  <FileText size={14} />
                  <span>Doc/Code</span>
                </button>

                <button
                  type="button"
                  className="toolbar-action-btn toolbar-pill-btn"
                  onClick={() => setShowImageModal(true)}
                  title="Generate AI Engineering Diagram or Visual from Prompt"
                  disabled={isLoading || isUploading}
                >
                  <Sparkles size={14} />
                  <span>AI Diagram</span>
                </button>
              </div>

              <div className="toolbar-right">
                {/* Claude-Style Chatbox Model Switcher Pill */}
                <div className="model-selector-container chatbox-model-selector" ref={modelDropdownRef}>
                  <button
                    type="button"
                    className="chatbox-model-pill"
                    onClick={() => setIsModelDropdownOpen(!isModelDropdownOpen)}
                    title={`Active AI Model: ${currentModelConfig.name} (${currentModelConfig.subtitle}). Click to change model.`}
                  >
                    <CurrentModelIcon size={13} style={{ color: currentModelConfig.color }} />
                    <span>{currentModelConfig.shortName}</span>
                    <ChevronDown size={11} className={isModelDropdownOpen ? 'rotate' : ''} />
                  </button>

                  {isModelDropdownOpen && (
                    <div className="model-dropdown-menu glass-panel">
                      <div className="model-dropdown-header">
                        <span>Select AI Model</span>
                        <span className="model-count-tag">{MODEL_OPTIONS.length} Models Active</span>
                      </div>

                      <div className="model-options-list">
                        {MODEL_OPTIONS.map((opt) => {
                          const Icon = opt.icon;
                          const isSelected = selectedModel === opt.id;
                          return (
                            <div
                              key={opt.id}
                              className={`model-option-card ${isSelected ? 'selected' : ''}`}
                              onClick={() => handleSelectModel(opt.id)}
                            >
                              <div className="model-option-top">
                                <div className="model-option-title-group">
                                  <span className="model-icon-bubble" style={{ background: `${opt.color}1a`, color: opt.color }}>
                                    <Icon size={15} />
                                  </span>
                                  <div>
                                    <div className="model-option-name">{opt.name}</div>
                                    <div className="model-option-sub">{opt.subtitle}</div>
                                  </div>
                                </div>
                                <div className="model-option-badge-wrap">
                                  <span className={`model-pill-badge ${opt.badgeClass}`}>{opt.badge}</span>
                                  {isSelected && <Check size={16} className="model-check-icon" />}
                                </div>
                              </div>
                              <p className="model-option-desc">{opt.description}</p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className={`toolbar-action-btn voice-btn ${isListening ? 'listening' : ''}`}
                  onClick={toggleListening}
                  title={isListening ? 'Stop listening' : 'Voice Dictation (Speech to text)'}
                  disabled={isLoading || isUploading}
                >
                  {isListening ? <MicOff size={15} /> : <Mic size={15} />}
                  <span>{isListening ? 'Listening...' : 'Dictate'}</span>
                </button>

                <button
                  type="button"
                  className="toolbar-action-btn live-voice-btn"
                  onClick={() => setShowVoiceModal(true)}
                  title="Start Live Voice Conversation with EngiBot (Like ChatGPT)"
                  disabled={isUploading}
                >
                  <AudioLines size={15} />
                  <span>Voice Chat</span>
                </button>

                {isLoading && !isUploading ? (
                  <button
                    type="button"
                    className="toolbar-stop-btn"
                    onClick={handleStopGeneration}
                    title="Stop generating response"
                  >
                    <Square size={14} fill="currentColor" />
                    <span>Stop</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="toolbar-send-btn"
                    onClick={handleSendMessage}
                    disabled={(!input.trim() && !selectedFile) || isUploading}
                    title="Send message"
                  >
                    {isUploading ? (
                      <>
                        <RefreshCw size={15} className="animate-spin" />
                        <span>Uploading...</span>
                      </>
                    ) : (
                      <>
                        <Send size={15} />
                        <span>Send</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* 2. Engineering Calculators Modal */}
      {showCalcModal && (
        <div className="modal-overlay">
          <div className="modal-content wide-dialog">
            <button className="modal-close" onClick={() => setShowCalcModal(false)}>
              <X size={20} />
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '0.5rem' }}>
              <div style={{ width: 38, height: 38, borderRadius: 10, background: 'var(--accent-gradient)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Calculator size={20} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Deterministic Engineering Calculators</h3>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Verified code-based formulas. Zero hallucination.</p>
              </div>
            </div>

            {/* Calculator Tab Switcher */}
            <div className="calc-nav-tabs">
              <button className={`calc-tab-pill ${calcTab === 'civil' ? 'active' : ''}`} onClick={() => { setCalcTab('civil'); setCalcResult(null); }}>
                <HardHat size={14} /> Civil (Beam Bending)
              </button>
              <button className={`calc-tab-pill ${calcTab === 'eee' ? 'active' : ''}`} onClick={() => { setCalcTab('eee'); setCalcResult(null); }}>
                <Zap size={14} /> EEE (Cable Sizing)
              </button>
              <button className={`calc-tab-pill ${calcTab === 'ece' ? 'active' : ''}`} onClick={() => { setCalcTab('ece'); setCalcResult(null); }}>
                <Radio size={14} /> ECE (RLC Circuit)
              </button>
              <button className={`calc-tab-pill ${calcTab === 'cse' ? 'active' : ''}`} onClick={() => { setCalcTab('cse'); setCalcResult(null); }}>
                <Cpu size={14} /> CSE (Algorithm Visualizer)
              </button>
              <button className={`calc-tab-pill ${calcTab === 'mech' ? 'active' : ''}`} onClick={() => { setCalcTab('mech'); setCalcResult(null); }}>
                <Wrench size={14} /> Mech (Stress-Strain)
              </button>
              <button className={`calc-tab-pill ${calcTab === 'general' ? 'active' : ''}`} onClick={() => { setCalcTab('general'); setCalcResult(null); }}>
                <MessageSquare size={14} /> General (Units)
              </button>
            </div>

            {/* Active Calculator Form */}
            {calcTab === 'civil' && (
              <div>
                <div className="calc-form-grid">
                  <div className="calc-field">
                    <label>Support Type</label>
                    <select value={beamType} onChange={(e) => setBeamType(e.target.value)}>
                      <option value="ssb">Simply Supported Beam (SSB)</option>
                      <option value="cantilever">Cantilever Beam</option>
                    </select>
                  </div>
                  <div className="calc-field">
                    <label>Load Pattern</label>
                    <select value={beamLoadType} onChange={(e) => setBeamLoadType(e.target.value)}>
                      <option value="udl">Uniformly Distributed Load (UDL - kN/m)</option>
                      <option value="point">Point Load (Concentrated - kN)</option>
                    </select>
                  </div>
                  <div className="calc-field">
                    <label>Span Length L (meters)</label>
                    <input type="number" step="0.1" value={beamSpan} onChange={(e) => setBeamSpan(e.target.value)} />
                  </div>
                  <div className="calc-field">
                    <label>Load Intensity ({beamLoadType === 'udl' ? 'kN/m' : 'kN'})</label>
                    <input type="number" step="0.5" value={beamLoad} onChange={(e) => setBeamLoad(e.target.value)} />
                  </div>
                  {beamLoadType === 'point' && beamType === 'ssb' && (
                    <div className="calc-field">
                      <label>Distance from Left Support a (meters)</label>
                      <input type="number" step="0.1" value={beamLoadPos} onChange={(e) => setBeamLoadPos(e.target.value)} />
                    </div>
                  )}
                </div>
                <button type="button" className="save-btn" onClick={() => handleRunCalculator('civil')} disabled={calcLoading}>
                  {calcLoading ? 'Calculating...' : 'Calculate Bending Moment & Shear Force'}
                </button>
              </div>
            )}

            {calcTab === 'eee' && (
              <div>
                <div className="calc-form-grid">
                  <div className="calc-field">
                    <label>Connected Power (kW)</label>
                    <input type="number" step="0.5" value={cablePower} onChange={(e) => setCablePower(e.target.value)} />
                  </div>
                  <div className="calc-field">
                    <label>System Voltage (V)</label>
                    <input type="number" value={cableVoltage} onChange={(e) => setCableVoltage(e.target.value)} />
                  </div>
                  <div className="calc-field">
                    <label>One-Way Route Length (meters)</label>
                    <input type="number" value={cableLength} onChange={(e) => setCableLength(e.target.value)} />
                  </div>
                  <div className="calc-field">
                    <label>Power Factor (cos φ)</label>
                    <input type="number" step="0.01" min="0.5" max="1.0" value={cablePf} onChange={(e) => setCablePf(e.target.value)} />
                  </div>
                  <div className="calc-field">
                    <label>Conductor Material</label>
                    <select value={cableCond} onChange={(e) => setCableCond(e.target.value)}>
                      <option value="aluminum">Aluminum (Al)</option>
                      <option value="copper">Copper (Cu)</option>
                    </select>
                  </div>
                  <div className="calc-field">
                    <label>Insulation Grade</label>
                    <select value={cableInsul} onChange={(e) => setCableInsul(e.target.value)}>
                      <option value="xlpe">XLPE (90°C)</option>
                      <option value="pvc">PVC (70°C)</option>
                    </select>
                  </div>
                </div>
                <button type="button" className="save-btn" onClick={() => handleRunCalculator('eee')} disabled={calcLoading}>
                  {calcLoading ? 'Sizing Cable...' : 'Calculate Cable Size & Voltage Drop (IS 7098)'}
                </button>
              </div>
            )}

            {calcTab === 'ece' && (
              <div>
                <div className="calc-form-grid">
                  <div className="calc-field">
                    <label>Circuit Mode</label>
                    <select value={circuitMode} onChange={(e) => setCircuitMode(e.target.value)}>
                      <option value="series_rlc">AC Series RLC Circuit</option>
                      <option value="parallel_rlc">AC Parallel RLC Circuit</option>
                      <option value="ohms_dc">DC Ohm's Law & Power</option>
                    </select>
                  </div>
                  <div className="calc-field">
                    <label>Resistance R (Ω)</label>
                    <input type="number" step="0.5" value={circR} onChange={(e) => setCircR(e.target.value)} />
                  </div>
                  {circuitMode !== 'ohms_dc' && (
                    <>
                      <div className="calc-field">
                        <label>Inductance L (mH)</label>
                        <input type="number" step="0.1" value={circL} onChange={(e) => setCircL(e.target.value)} />
                      </div>
                      <div className="calc-field">
                        <label>Capacitance C (µF)</label>
                        <input type="number" step="0.1" value={circC} onChange={(e) => setCircC(e.target.value)} />
                      </div>
                      <div className="calc-field">
                        <label>Frequency f (Hz)</label>
                        <input type="number" value={circF} onChange={(e) => setCircF(e.target.value)} />
                      </div>
                    </>
                  )}
                  <div className="calc-field">
                    <label>Voltage V (V)</label>
                    <input type="number" value={circV} onChange={(e) => setCircV(e.target.value)} />
                  </div>
                </div>
                <button type="button" className="save-btn" onClick={() => handleRunCalculator('ece')} disabled={calcLoading}>
                  {calcLoading ? 'Analyzing...' : 'Analyze Circuit Impedance & Resonance'}
                </button>
              </div>
            )}

            {calcTab === 'cse' && (
              <div>
                <div className="calc-form-grid">
                  <div className="calc-field" style={{ gridColumn: 'span 2' }}>
                    <label>Algorithm Selection</label>
                    <select value={algoType} onChange={(e) => setAlgoType(e.target.value)}>
                      <option value="bubble_sort">Bubble Sort (O(n²) Comparison Sort)</option>
                      <option value="selection_sort">Selection Sort (O(n²) In-place Sort)</option>
                      <option value="insertion_sort">Insertion Sort (O(n²) Online Sort)</option>
                    </select>
                  </div>
                  <div className="calc-field" style={{ gridColumn: 'span 2' }}>
                    <label>Comma-Separated Input Array (up to 12 integers)</label>
                    <input type="text" value={algoArray} onChange={(e) => setAlgoArray(e.target.value)} placeholder="64, 34, 25, 12, 22, 11, 90" />
                  </div>
                </div>
                <button type="button" className="save-btn" onClick={() => handleRunCalculator('cse')} disabled={calcLoading}>
                  {calcLoading ? 'Profiling...' : 'Simulate Algorithm & Trace Steps'}
                </button>
              </div>
            )}

            {calcTab === 'mech' && (
              <div>
                <div className="calc-form-grid">
                  <div className="calc-field">
                    <label>Axial Tensile Force (kN)</label>
                    <input type="number" step="0.5" value={stressForce} onChange={(e) => setStressForce(e.target.value)} />
                  </div>
                  <div className="calc-field">
                    <label>Cross-Section Shape</label>
                    <select value={stressShape} onChange={(e) => setStressShape(e.target.value)}>
                      <option value="circular">Circular Bar (Diameter)</option>
                      <option value="rectangular">Rectangular Bar (Width x Thick)</option>
                    </select>
                  </div>
                  <div className="calc-field">
                    <label>{stressShape === 'circular' ? 'Diameter (mm)' : 'Width (mm)'}</label>
                    <input type="number" step="0.5" value={stressDim1} onChange={(e) => setStressDim1(e.target.value)} />
                  </div>
                  {stressShape === 'rectangular' && (
                    <div className="calc-field">
                      <label>Thickness (mm)</label>
                      <input type="number" step="0.5" value={stressDim2} onChange={(e) => setStressDim2(e.target.value)} />
                    </div>
                  )}
                  <div className="calc-field">
                    <label>Material Yield Strength Sy (MPa)</label>
                    <input type="number" value={stressYield} onChange={(e) => setStressYield(e.target.value)} />
                  </div>
                </div>
                <button type="button" className="save-btn" onClick={() => handleRunCalculator('mech')} disabled={calcLoading}>
                  {calcLoading ? 'Calculating...' : 'Calculate Stress, Strain & Factor of Safety'}
                </button>
              </div>
            )}

            {calcTab === 'general' && (
              <div>
                <div className="calc-form-grid">
                  <div className="calc-field">
                    <label>Physical Category</label>
                    <select value={unitCat} onChange={(e) => {
                      const cat = e.target.value;
                      setUnitCat(cat);
                      if (cat === 'force') { setUnitFrom('kn'); setUnitTo('n'); }
                      else if (cat === 'pressure') { setUnitFrom('mpa'); setUnitTo('bar'); }
                      else if (cat === 'energy') { setUnitFrom('kwh'); setUnitTo('j'); }
                      else if (cat === 'power') { setUnitFrom('kw'); setUnitTo('hp'); }
                      else if (cat === 'length') { setUnitFrom('m'); setUnitTo('ft'); }
                    }}>
                      <option value="force">Force</option>
                      <option value="pressure">Pressure & Stress</option>
                      <option value="energy">Energy & Work</option>
                      <option value="power">Power</option>
                      <option value="length">Length & Distance</option>
                    </select>
                  </div>
                  <div className="calc-field">
                    <label>Input Value</label>
                    <input type="number" step="any" value={unitVal} onChange={(e) => setUnitVal(e.target.value)} />
                  </div>
                  <div className="calc-field">
                    <label>From Unit</label>
                    <input type="text" value={unitFrom} onChange={(e) => setUnitFrom(e.target.value)} />
                  </div>
                  <div className="calc-field">
                    <label>To Unit</label>
                    <input type="text" value={unitTo} onChange={(e) => setUnitTo(e.target.value)} />
                  </div>
                </div>
                <button type="button" className="save-btn" onClick={() => handleRunCalculator('general')} disabled={calcLoading}>
                  {calcLoading ? 'Converting...' : 'Convert Engineering Units'}
                </button>
              </div>
            )}

            {/* Results Presentation Card */}
            {calcResult && (
              <div className="calc-result-card">
                <div className="calc-result-header">
                  <h4>{calcResult.title}</h4>
                  {calcResult.standard_cited && (
                    <span className="calc-standard-chip">{calcResult.standard_cited}</span>
                  )}
                </div>

                <div>
                  {Object.entries(calcResult.results || {}).map(([key, val]) => {
                    if (key === 'step_by_step_trace' && Array.isArray(val)) {
                      return (
                        <div key={key} style={{ marginTop: '0.75rem', padding: '0.5rem', background: '#f8fafc', borderRadius: 8 }}>
                          <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>Step Trace:</span>
                          <ul style={{ margin: '4px 0 0 1rem', fontSize: '0.82rem', fontFamily: 'monospace' }}>
                            {val.map((step, idx) => <li key={idx}>{step}</li>)}
                          </ul>
                        </div>
                      );
                    }
                    if (typeof val === 'object' && val !== null) {
                      return (
                        <div key={key} className="calc-stat-row">
                          <span className="calc-stat-label">{key.replace(/_/g, ' ')}</span>
                          <span className="calc-stat-value">{JSON.stringify(val)}</span>
                        </div>
                      );
                    }
                    return (
                      <div key={key} className="calc-stat-row">
                        <span className="calc-stat-label">{key.replace(/_/g, ' ')}</span>
                        <span className="calc-stat-value">{String(val)}</span>
                      </div>
                    );
                  })}
                </div>

                {calcResult.safety_disclaimer && (
                  <div className="calc-safety-badge">
                    {calcResult.safety_disclaimer}
                  </div>
                )}

                <div style={{ marginTop: '1rem', display: 'flex', gap: '8px' }}>
                  <button type="button" className="save-btn" style={{ padding: '0.65rem 1rem', fontSize: '0.85rem' }} onClick={insertCalcIntoChat}>
                    Insert Findings into Chat
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Exam Prep Modal (Student / Learn Mode only) */}
      {showExamModal && !isWorkMode && (
        <div className="modal-overlay">
          <div className="modal-content wide-dialog">
            <button className="modal-close" onClick={() => setShowExamModal(false)}>
              <X size={20} />
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '1rem' }}>
              <div style={{ width: 38, height: 38, borderRadius: 10, background: 'var(--accent-gradient)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <GraduationCap size={20} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Exam Mode & Syllabus Prep</h3>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Branch-aligned previous-year questions, quizzes, and revision cards for {activeDiscipline?.name || 'Engineering'}.</p>
              </div>
            </div>

            <div className="calc-nav-tabs">
              <button className={`calc-tab-pill ${examTab === 'pyq' ? 'active' : ''}`} onClick={() => { setExamTab('pyq'); setExamResult(null); }}>
                📚 Previous Year Questions (PYQ)
              </button>
              <button className={`calc-tab-pill ${examTab === 'quiz' ? 'active' : ''}`} onClick={() => { setExamTab('quiz'); setExamResult(null); }}>
                📝 5-Question Concept Quiz
              </button>
              <button className={`calc-tab-pill ${examTab === 'flashcards' ? 'active' : ''}`} onClick={() => { setExamTab('flashcards'); setExamResult(null); }}>
                🗂️ Formula Flashcards
              </button>
            </div>

            <div className="calc-field" style={{ marginBottom: '1rem' }}>
              <label>Topic / Subject / Unit Module</label>
              <input
                type="text"
                value={examTopic}
                onChange={(e) => setExamTopic(e.target.value)}
                placeholder={`e.g. ${activeDiscipline.name} Module 1, or specific topic like Shear Stress`}
              />
            </div>

            <button type="button" className="save-btn" onClick={handleRunExamTool} disabled={examLoading}>
              {examLoading ? 'Generating Exam Materials...' : `Generate ${examTab.toUpperCase()} for ${activeDiscipline.name}`}
            </button>

            {examResult && (
              <div className="exam-result-box">
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.4rem' }}>
                  <strong>{activeDiscipline.name} • {examTab.toUpperCase()} Output</strong>
                  <button
                    type="button"
                    className="speak-action-btn"
                    onClick={() => {
                      setInput(`[EXAM PREP: ${examTab.toUpperCase()}]\n${examResult}`);
                      setShowExamModal(false);
                    }}
                  >
                    Copy to Chat
                  </button>
                </div>
                <div className="exam-markdown-content">
                  <ChatMessageMarkdown content={examResult} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. Calculation Audit Logs Modal */}
      {showLogsModal && (
        <div className="modal-overlay">
          <div className="modal-content wide-dialog">
            <button className="modal-close" onClick={() => setShowLogsModal(false)}>
              <X size={20} />
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '1rem' }}>
              <div style={{ width: 38, height: 38, borderRadius: 10, background: 'var(--accent-gradient)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <FileCheck size={20} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <h3 style={{ margin: 0, fontSize: '1.25rem' }}>Calculation Audit Logs</h3>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Immutable history of your deterministic calculations and cited standards.</p>
              </div>
            </div>

            {calculationLogs.length === 0 ? (
              <p style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>No calculations logged yet. Run any calculator to record audit data.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '420px', overflowY: 'auto' }}>
                {calculationLogs.map((log) => (
                  <div key={log.id} style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: 10, padding: '0.85rem', textAlign: 'left' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                      <strong style={{ fontSize: '0.92rem' }}>{log.title}</strong>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{log.timestamp}</span>
                    </div>
                    {log.standard_cited && (
                      <span className="calc-standard-chip" style={{ display: 'inline-block', marginBottom: '6px' }}>{log.standard_cited}</span>
                    )}
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      <strong>Results:</strong> {JSON.stringify(log.results)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* AI Image & Diagram Studio Modal */}
      {showImageModal && (
        <div className="modal-overlay" onClick={() => setShowImageModal(false)}>
          <div className="modal-content medium-dialog image-studio-dialog" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowImageModal(false)} title="Close">
              <X size={20} />
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '1rem' }}>
              <div style={{ width: 42, height: 42, borderRadius: 12, background: 'linear-gradient(135deg, #3b82f6, #8b5cf6)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Sparkles size={22} />
              </div>
              <div style={{ textAlign: 'left' }}>
                <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700 }}>AI Engineering Image & Diagram Studio</h3>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Generate technical schematics, 3D CAD renders, circuit diagrams, and blueprints from user prompts.
                </p>
              </div>
            </div>

            {/* Prompt Quick Chips */}
            <div style={{ textAlign: 'left', marginBottom: '0.4rem' }}>
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Suggested Prompts for {activeDiscipline.name}:
              </span>
            </div>
            <div className="image-prompt-chips">
              {activeDiscipline.id === 'eee' ? (
                <>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Three-phase induction motor stator winding blueprint with magnetic flux lines')}>3-Phase Induction Stator</button>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Substation transformer one-line diagram with circuit breakers and busbars')}>Substation Single-Line</button>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Buck-boost DC-DC converter circuit diagram with MOSFET, inductor, and PWM gate signals')}>Buck-Boost DC-DC</button>
                </>
              ) : activeDiscipline.id === 'civil' ? (
                <>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Reinforced concrete cantilever retaining wall cross-section with rebar schedule')}>Retaining Wall Rebar</button>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Warren truss steel bridge isometric schematic with tension and compression vectors')}>Warren Truss Bridge</button>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Foundation deep pile cap structural elevation with soil stratigraphy')}>Pile Foundation</button>
                </>
              ) : activeDiscipline.id === 'mech' ? (
                <>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Four-stroke internal combustion engine cylinder cross-section with piston, crankshaft, valves')}>4-Stroke Engine Piston</button>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Planetary epicyclic gear train exploded 3D CAD schematic with sun, ring, planet gears')}>Planetary Gearbox</button>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Hydraulic axial piston pump cutaway diagram showing swashplate and pistons')}>Axial Piston Pump</button>
                </>
              ) : activeDiscipline.id === 'ece' ? (
                <>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('CMOS operational amplifier circuit schematic showing differential pair and current mirror')}>CMOS Op-Amp Circuit</button>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Microstrip patch antenna 2.4 GHz design layout with Smith chart impedance match')}>Patch Antenna Layout</button>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('FPGA state machine block architecture diagram with registers and ALU datapath')}>FPGA ALU Datapath</button>
                </>
              ) : (
                <>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('High-availability microservices distributed architecture diagram with Kubernetes cluster and API Gateway')}>Microservices Architecture</button>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('B-Tree indexing data structure node split flowchart and pointer linkages')}>B-Tree Node Structure</button>
                  <button type="button" className="image-chip-btn" onClick={() => setImagePrompt('Transformer neural network attention mechanism architecture with query, key, value matrix multiplication')}>Transformer Attention</button>
                </>
              )}
            </div>

            {/* Prompt Textarea */}
            <div style={{ marginTop: '0.75rem', textAlign: 'left' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '4px', color: 'var(--text-primary)' }}>
                Visual Prompt <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <textarea
                className="image-prompt-textarea"
                placeholder="e.g. Cutaway diagram of a gas turbine combustor with airflow streamlines, or Circuit diagram of 555 timer astable multivibrator..."
                value={imagePrompt}
                onChange={(e) => setImagePrompt(e.target.value)}
                rows={3}
              />
            </div>

            {/* AI Research Brain (Model Selector) */}
            <div style={{ marginTop: '0.85rem', textAlign: 'left' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
                  🧠 AI Research Brain (Topic & Standards Analysis)
                </label>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  Chooses best of your 4 models
                </span>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                {[
                  { id: 'auto', label: '⚡ Auto (Optimal)', desc: 'Automatically selects best model for branch' },
                  { id: 'groq', label: '⚡ Groq 120B Flagship', desc: '120B ultra-fast technical reasoning' },
                  { id: 'qwen', label: '🧠 Qwen 3.8 27B Reasoning', desc: 'Mathematical & logic derivations' },
                  { id: 'nemotron', label: '🌐 Nemotron 3.5 Cloud', desc: 'High-throughput cloud architecture' },
                ].map(m => (
                  <button
                    key={m.id}
                    type="button"
                    className={`aspect-pill ${imageResearchModel === m.id ? 'active' : ''}`}
                    onClick={() => setImageResearchModel(m.id)}
                    title={m.desc}
                    style={{ fontSize: '0.75rem', padding: '5px 12px' }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Visual Style Selection */}
            <div style={{ marginTop: '0.85rem', textAlign: 'left' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '6px', color: 'var(--text-primary)' }}>
                Visual Style
              </label>
              <div className="image-style-grid">
                {[
                  { id: 'schematic', title: 'Schematic / Blueprint', desc: 'Technical isometric CAD blueprint' },
                  { id: 'cad3d', title: '3D CAD Render', desc: 'SolidWorks/Autodesk photorealistic render' },
                  { id: 'circuit', title: 'Circuit Schematic', desc: 'IEEE/IEC electronic circuit diagram' },
                  { id: 'civil', title: 'Structural Blueprint', desc: 'Architectural structural section drawing' },
                  { id: 'flowchart', title: 'Flowchart / Block', desc: 'Clean system architecture diagram' },
                  { id: 'concept', title: 'Concept Art', desc: 'Futuristic high-tech engineering concept' },
                ].map(s => (
                  <div
                    key={s.id}
                    className={`image-style-card ${imageStyle === s.id ? 'active' : ''}`}
                    onClick={() => setImageStyle(s.id)}
                  >
                    <div style={{ fontWeight: 600, fontSize: '0.8rem', color: imageStyle === s.id ? '#2563eb' : 'var(--text-primary)' }}>{s.title}</div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '2px' }}>{s.desc}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Aspect Ratio & Output Size Selection */}
            <div style={{ marginTop: '0.85rem', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>Aspect Ratio:</span>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {[
                    { id: 'square', label: '1:1 Square' },
                    { id: 'landscape', label: '16:9 Landscape' },
                    { id: 'portrait', label: '9:16 Portrait' },
                    { id: 'cad', label: 'CAD Sheet' },
                  ].map(ar => (
                    <button
                      key={ar.id}
                      type="button"
                      className={`aspect-pill ${imageAspectRatio === ar.id ? 'active' : ''}`}
                      onClick={() => setImageAspectRatio(ar.id)}
                    >
                      {ar.label}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)' }}>Image Size:</span>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                  {[
                    { id: 'standard', label: 'Standard' },
                    { id: 'hd', label: 'HD' },
                    { id: 'uhd', label: 'Full HD' },
                  ].map(sz => (
                    <button
                      key={sz.id}
                      type="button"
                      className={`aspect-pill ${imageSizePreset === sz.id ? 'active' : ''}`}
                      onClick={() => setImageSizePreset(sz.id)}
                    >
                      {sz.label}
                    </button>
                  ))}
                  {(() => {
                    const [pw, ph] = IMAGE_SIZE_PRESETS[imageAspectRatio]?.[imageSizePreset] || [1408, 792];
                    return (
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#2563eb', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '3px 9px', borderRadius: 20 }}>
                        {pw} × {ph} px
                      </span>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Error Message */}
            {imageGenError && (
              <div style={{ marginTop: '0.75rem', padding: '8px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, color: '#dc2626', fontSize: '0.8rem', textAlign: 'left', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <AlertCircle size={14} style={{ flexShrink: 0 }} />
                <span>{imageGenError}</span>
              </div>
            )}

            {/* Action Buttons */}
            <div className="image-modal-footer">
              <button
                type="button"
                className="image-modal-cancel-btn"
                onClick={() => setShowImageModal(false)}
                disabled={isGeneratingImage}
              >
                Cancel
              </button>
              <button
                type="button"
                className="image-modal-generate-btn"
                onClick={() => handleGenerateImage()}
                disabled={isGeneratingImage || !imagePrompt.trim()}
                style={{
                  background: isGeneratingImage || !imagePrompt.trim()
                    ? 'linear-gradient(135deg, #94a3b8, #64748b)'
                    : 'linear-gradient(135deg, #2563eb 0%, #4f46e5 50%, #7c3aed 100%)',
                  border: 'none',
                  outline: 'none',
                  color: '#ffffff'
                }}
              >
                {isGeneratingImage ? (
                  <>
                    <RefreshCw size={16} className="spinner" />
                    <span>Researching & Rendering...</span>
                  </>
                ) : (
                  <>
                    <Sparkles size={16} />
                    <span>Research & Generate Visual</span>
                  </>
                )}
              </button>
            </div>

            {/* Generated Image Result Display */}
            {generatedImageResult && (
              <div className="generated-image-result-box">
                {/* Meta Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px', marginBottom: '10px', textAlign: 'left' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span className="user-profile-branch-badge locked" style={{ background: '#dbeafe', color: '#1e40af', padding: '3px 8px', borderRadius: 6, fontSize: '0.75rem', fontWeight: 600 }}>
                        🧠 {generatedImageResult.researched_by || 'AI Research Brain'}
                      </span>
                      {generatedImageResult.standard_cited && (
                        <span className="calc-standard-chip" style={{ fontSize: '0.72rem', padding: '3px 8px' }}>
                          📜 {generatedImageResult.standard_cited}
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '4px', display: 'block' }}>
                      {generatedImageResult.width && generatedImageResult.height ? `${generatedImageResult.width} × ${generatedImageResult.height} px` : ''}
                      {generatedImageResult.width && generatedImageResult.file_size ? ' • ' : ''}
                      {generatedImageResult.file_size ? formatFileSize(generatedImageResult.file_size) : ''}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <a
                      href={resolveAttachmentUrl(generatedImageResult.image_url)}
                      download={generatedImageResult.file_name || 'engineering-diagram.png'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="image-chip-btn"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'none', background: '#3b82f6', color: '#ffffff', borderColor: '#3b82f6' }}
                    >
                      <Download size={12} /> Download PNG
                    </a>
                    {generatedImageResult.svg_url && (
                      <a
                        href={resolveAttachmentUrl(generatedImageResult.svg_url)}
                        download={generatedImageResult.file_name?.replace('.png', '.svg') || 'engineering-diagram.svg'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="image-chip-btn"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'none', background: '#0284c7', color: '#ffffff', borderColor: '#0284c7' }}
                      >
                        <Download size={12} /> Vector SVG
                      </a>
                    )}
                    <button
                      type="button"
                      className="image-chip-btn"
                      onClick={handleSendImageToChat}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#10b981', color: '#ffffff', borderColor: '#10b981' }}
                    >
                      <Send size={12} /> Send to Chat
                    </button>
                  </div>
                </div>

                {/* Visual Preview */}
                <div
                  className="generated-image-preview-wrap"
                  onClick={() => window.open(resolveAttachmentUrl(generatedImageResult.image_url), '_blank')}
                  title="Click to view full-resolution image"
                >
                  <img
                    src={resolveAttachmentUrl(generatedImageResult.image_url)}
                    alt={generatedImageResult.prompt || "Generated Diagram"}
                    className="generated-image-preview"
                  />
                </div>

                {/* Researched Specifications Dossier */}
                {generatedImageResult.research_dossier && (
                  <div style={{ marginTop: '12px', textAlign: 'left', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 14px' }}>
                    <div
                      onClick={() => setShowResearchDossier(!showResearchDossier)}
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', userSelect: 'none' }}
                    >
                      <strong style={{ fontSize: '0.84rem', color: '#1e293b', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        📊 Research Dossier: {generatedImageResult.research_dossier.title || 'Technical Specifications'}
                      </strong>
                      <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                        {showResearchDossier ? 'Hide Details ▲' : 'Show Details ▼'}
                      </span>
                    </div>

                    {showResearchDossier && (
                      <div style={{ marginTop: '8px', paddingTop: '8px', borderTop: '1px solid #f1f5f9' }}>
                        {/* Researched Components */}
                        {generatedImageResult.research_dossier.components?.length > 0 && (
                          <div style={{ marginBottom: '8px' }}>
                            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569', textTransform: 'uppercase' }}>Researched Components & Specifications:</span>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '6px', marginTop: '4px' }}>
                              {generatedImageResult.research_dossier.components.map((c, i) => (
                                <div key={i} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: '6px 8px', fontSize: '0.74rem' }}>
                                  <div style={{ fontWeight: 600, color: '#0f172a' }}>
                                    <span style={{ background: '#e0f2fe', color: '#0369a1', padding: '1px 5px', borderRadius: 4, marginRight: '4px', fontSize: '0.68rem' }}>{c.symbol || `P${i + 1}`}</span>
                                    {c.name}
                                  </div>
                                  <div style={{ color: '#64748b', marginTop: '2px', fontSize: '0.7rem' }}>{c.spec}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Researched Stages */}
                        {generatedImageResult.research_dossier.stages?.length > 0 && (
                          <div>
                            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#475569', textTransform: 'uppercase' }}>System Interconnection Stages:</span>
                            <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', marginTop: '4px', paddingBottom: '4px' }}>
                              {generatedImageResult.research_dossier.stages.map((st, i) => (
                                <div key={i} style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, padding: '6px 8px', minWidth: '130px', flex: 1, fontSize: '0.72rem' }}>
                                  <strong style={{ color: '#166534', display: 'block' }}>Stage {i + 1}: {st.name}</strong>
                                  <span style={{ color: '#15803d', fontSize: '0.68rem' }}>{st.desc}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Account & Data Management, Web <-> Mobile Handoff, Voice Conversation, and Admin Control Center Modals */}
      <VoiceConversationModal
        open={showVoiceModal}
        onClose={() => setShowVoiceModal(false)}
        onSendVoiceMessage={(spokenPrompt, callbacks) =>
          handleSendMessage(null, {
            overridePrompt: spokenPrompt,
            ...callbacks,
          })
        }
        onStopGeneration={handleStopGeneration}
        disciplineName={activeDiscipline.name}
        modelName={currentModelConfig.shortName}
      />
      {renderAccountModal()}
      {renderMobileBridgeModal()}
      {renderAdminModal()}
    </div>
  )
}

export default App
