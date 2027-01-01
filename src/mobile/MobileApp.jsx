import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  AudioLines,
  Bot,
  Calculator,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileText,
  GraduationCap,
  Image as ImageIcon,
  Menu,
  Mic,
  MicOff,
  Monitor,
  Moon,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Square,
  Sun,
  ThumbsDown,
  ThumbsUp,
  User,
  Video,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import ChatMessageMarkdown from '../components/ChatMessageMarkdown';
import VoiceConversationModal from '../components/VoiceConversationModal';
import MobileAuthScreen from './MobileAuthScreen';
import MobileDrawer from './MobileDrawer';
import {
  AccountDataSheet,
  AttachToolsSheet,
  AuditLogsSheet,
  CalculatorsSheet,
  DiagramStudioSheet,
  ExamPrepSheet,
  ImageLightbox,
  ModelPickerSheet,
} from './MobileSheets';
import {
  API_BASE,
  BRANCH_QUICK_PROMPTS,
  DISCIPLINES,
  MODEL_OPTIONS,
  enforceHttpsIfNeeded,
  formatFileSize,
  getAuthHeadersFromUser,
  resolveAttachmentUrl,
} from '../shared/engibotConstants';
import { switchToDesktopSite } from '../shared/deviceRouting';
import { prepareAttachmentFile } from '../shared/mediaHelpers';
import {
  collectSpeechTranscript,
  formatTextForSpeech,
  formatVoiceCaption,
  mergeTranscriptWithBase,
  pickPreferredVoice,
  resolveRecognitionLanguage,
  splitSpeechChunks,
} from '../shared/voiceAssistant';
import './MobileApp.css';

enforceHttpsIfNeeded();

export default function MobileApp() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('engibot_mobile_theme') || 'light';
    } catch {
      return 'light';
    }
  });

  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('chat_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  const [activeDiscipline, setActiveDiscipline] = useState(() => {
    try {
      const saved = localStorage.getItem('chat_user');
      if (saved) {
        const u = JSON.parse(saved);
        const found = DISCIPLINES.find((d) => d.id === u?.discipline);
        if (found) return found;
      }
    } catch {
      // ignore parse errors
    }
    return DISCIPLINES[0];
  });

  const [activeMode, setActiveMode] = useState(() => {
    try {
      const savedUser = localStorage.getItem('chat_user');
      if (savedUser) {
        const parsed = JSON.parse(savedUser);
        if (parsed?.preferred_mode === 'work') return 'work';
      }
      return localStorage.getItem('engibot_mode') || 'learn';
    } catch {
      return 'learn';
    }
  });

  const [selectedModel, setSelectedModel] = useState(() => {
    try {
      const saved = localStorage.getItem('engibot_selected_model');
      if (saved && MODEL_OPTIONS.some((m) => m.id === saved)) return saved;
    } catch {
      // ignore
    }
    return 'auto';
  });

  const [platformConfig, setPlatformConfig] = useState(null);
  const [isServerOffline, setIsServerOffline] = useState(false);

  const [conversations, setConversations] = useState([]);
  const [currentConversationId, setCurrentConversationId] = useState(null);
  const [messages, setMessages] = useState([]);

  const [input, setInput] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState(null);
  const [copiedMsgIdx, setCopiedMsgIdx] = useState(null);

  // Drawers & sheets
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [modelSheetOpen, setModelSheetOpen] = useState(false);
  const [toolsSheetOpen, setToolsSheetOpen] = useState(false);
  const [calcSheetOpen, setCalcSheetOpen] = useState(false);
  const [examSheetOpen, setExamSheetOpen] = useState(false);
  const [diagramSheetOpen, setDiagramSheetOpen] = useState(false);
  const [logsSheetOpen, setLogsSheetOpen] = useState(false);
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState(null);

  const [calculationLogs, setCalculationLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [accountSummary, setAccountSummary] = useState(null);

  const [fileAccept, setFileAccept] = useState('*/*');
  const [fileCapture, setFileCapture] = useState(undefined);

  const fileInputRef = useRef(null);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const dictationBaseRef = useRef('');
  const streamAbortRef = useRef(null);
  const streamTimerRef = useRef(null);
  const activeStreamKeyRef = useRef(null);
  const pendingConvSelectRef = useRef(null);
  const lastSyncVersionRef = useRef('');

  const isWorkMode = activeMode === 'work' || user?.preferred_mode === 'work';
  const currentModelConfig = MODEL_OPTIONS.find((m) => m.id === selectedModel) || MODEL_OPTIONS[0];
  const ModelIcon = currentModelConfig.icon;
  const BranchIcon = activeDiscipline.icon;

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('engibot_mobile_theme', next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  const scrollToBottom = (behavior = 'smooth') => {
    messagesEndRef.current?.scrollIntoView({ behavior });
  };

  const clearStreamTimers = () => {
    if (streamTimerRef.current) {
      clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    if (streamAbortRef.current) {
      try {
        streamAbortRef.current.abort();
      } catch {
        // ignore
      }
      streamAbortRef.current = null;
    }
  };

  useEffect(() => {
    document.title = 'EngiBot Mobile • AI Engineering Assistant';
    return () => {
      clearStreamTimers();
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const applyAuthenticatedSession = (data) => {
    setUser(data);
    try {
      localStorage.setItem('chat_user', JSON.stringify(data));
    } catch {
      // ignore
    }
    if (data?.discipline) {
      const found = DISCIPLINES.find((d) => d.id === data.discipline);
      if (found) setActiveDiscipline(found);
    }
    const nextMode = data?.preferred_mode === 'work' ? 'work' : 'learn';
    setActiveMode(nextMode);
    try {
      localStorage.setItem('engibot_mode', nextMode);
    } catch {
      // ignore
    }
    setIsServerOffline(false);
  };

  // Platform config + ?handoff / ?conv handling on mount
  useEffect(() => {
    fetch(`${API_BASE}/api/platform/config`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setPlatformConfig(data);
      })
      .catch(() => {});

    if (typeof window !== 'undefined' && window.location.search) {
      const params = new URLSearchParams(window.location.search);
      const handoff = (params.get('handoff') || '').trim();
      const rawConv = (params.get('conv') || '').trim();
      const convNum = /^\d+$/.test(rawConv) ? Number.parseInt(rawConv, 10) : null;

      if (handoff) {
        fetch(`${API_BASE}/api/auth/handoff/exchange`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: handoff }),
        })
          .then(async (res) => {
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data?.detail || 'Handoff failed');
            const targetConvId = data.conversation_id ?? convNum ?? null;
            if (targetConvId != null) pendingConvSelectRef.current = targetConvId;
            applyAuthenticatedSession(data);
            window.history?.replaceState?.({}, document.title, window.location.pathname);
          })
          .catch(() => {});
      } else if (convNum != null) {
        pendingConvSelectRef.current = convNum;
        window.history?.replaceState?.({}, document.title, window.location.pathname);
      }
    }
  }, []);

  const handleSelectConversation = async (conv) => {
    if (!conv?.id) return;
    clearStreamTimers();
    activeStreamKeyRef.current = null;
    setIsLoading(false);
    setCurrentConversationId(conv.id);
    if (conv.discipline) {
      const found = DISCIPLINES.find((d) => d.id === conv.discipline);
      if (found) setActiveDiscipline(found);
    }
    try {
      const res = await fetch(`${API_BASE}/api/conversations/${conv.id}/messages`, {
        headers: { ...getAuthHeadersFromUser(user) },
      });
      if (res.ok) {
        const data = await res.json();
        setMessages(data);
        setTimeout(() => scrollToBottom('auto'), 60);
      }
    } catch {
      // keep silent on network hiccup
    }
  };

  const fetchConversations = async (autoSelectFirst = false) => {
    if (!user?.id) return;
    try {
      const res = await fetch(`${API_BASE}/api/conversations/${user.id}`, {
        headers: { ...getAuthHeadersFromUser(user) },
      });
      if (res.ok) {
        const data = await res.json();
        setConversations(data);
        if (pendingConvSelectRef.current != null) {
          const reqId = pendingConvSelectRef.current;
          pendingConvSelectRef.current = null;
          const target = data.find((c) => c.id === reqId) || { id: reqId, discipline: user.discipline || activeDiscipline.id };
          handleSelectConversation(target);
        } else if (autoSelectFirst && data.length > 0 && !currentConversationId) {
          handleSelectConversation(data[0]);
        }
      }
    } catch {
      // silent
    }
  };

  useEffect(() => {
    if (!user?.id) return;
    lastSyncVersionRef.current = '';
    fetchConversations(true);
    fetch(`${API_BASE}/api/user/profile/${user.id}`, {
      headers: { ...getAuthHeadersFromUser(user) },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.preferred_model && MODEL_OPTIONS.some((m) => m.id === data.preferred_model)) {
          setSelectedModel(data.preferred_model);
          try {
            localStorage.setItem('engibot_selected_model', data.preferred_model);
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Cross-device real-time mirror sync
  useEffect(() => {
    if (!user?.id) return undefined;
    let cancelled = false;

    const checkSync = async () => {
      if (cancelled || isLoading || isServerOffline || document.visibilityState !== 'visible') return;
      try {
        const qs = currentConversationId ? `?conversation_id=${encodeURIComponent(currentConversationId)}` : '';
        const res = await fetch(`${API_BASE}/api/sync/state/${user.id}${qs}`, {
          headers: { ...getAuthHeadersFromUser(user) },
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
          if (currentConversationId && state.active_conv_exists !== false) {
            const msgRes = await fetch(`${API_BASE}/api/conversations/${currentConversationId}/messages`, {
              headers: { ...getAuthHeadersFromUser(user) },
            });
            if (msgRes.ok && !cancelled) {
              setMessages(await msgRes.json());
            }
          }
        }
      } catch {
        // ignore transient sync errors
      }
    };

    const timer = setInterval(checkSync, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, currentConversationId, isLoading, isServerOffline]);

  const handleSelectModel = (modelId) => {
    setSelectedModel(modelId);
    try {
      localStorage.setItem('engibot_selected_model', modelId);
    } catch {
      // ignore
    }
    if (user?.id) {
      fetch(`${API_BASE}/api/user/profile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeadersFromUser(user) },
        body: JSON.stringify({ user_id: user.id, preferred_model: modelId }),
      }).catch(() => {});
    }
  };

  const handleNewChat = () => {
    clearStreamTimers();
    activeStreamKeyRef.current = null;
    setIsLoading(false);
    setCurrentConversationId(null);
    setMessages([]);
    setInput('');
    setSelectedFile(null);
  };

  const handleRenameConversation = async (convId, newTitle) => {
    try {
      const res = await fetch(`${API_BASE}/api/conversations/${convId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeadersFromUser(user) },
        body: JSON.stringify({ title: newTitle }),
      });
      if (res.ok) {
        setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, title: newTitle } : c)));
      }
    } catch {
      // ignore
    }
  };

  const handleDeleteConversation = async (convId) => {
    try {
      const res = await fetch(`${API_BASE}/api/conversations/${convId}`, {
        method: 'DELETE',
        headers: { ...getAuthHeadersFromUser(user) },
      });
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c.id !== convId));
        if (currentConversationId === convId) handleNewChat();
      }
    } catch {
      // ignore
    }
  };

  const triggerFilePicker = (accept, capture) => {
    setFileAccept(accept);
    setFileCapture(capture);
    setTimeout(() => fileInputRef.current?.click(), 50);
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    try {
      const prepared = await prepareAttachmentFile(file);
      setSelectedFile(prepared);
    } catch (err) {
      alert(err?.message || 'Could not process selected file.');
    }
  };

  const toggleListening = () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Voice dictation is unavailable in this browser. Try Chrome or Safari.');
      return;
    }
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }
    try {
      dictationBaseRef.current = input.trim();
      const rec = new SpeechRec();
      rec.lang = resolveRecognitionLanguage();
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.onstart = () => setIsListening(true);
      rec.onresult = (event) => {
        const { combined } = collectSpeechTranscript(event.results);
        if (combined) {
          setInput(mergeTranscriptWithBase(dictationBaseRef.current, combined));
        }
      };
      rec.onerror = (event) => {
        setIsListening(false);
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          alert('Microphone access was blocked. Allow microphone permission in browser settings.');
        }
      };
      rec.onend = () => {
        recognitionRef.current = null;
        setIsListening(false);
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const speakMessage = (text, idx) => {
    if (!('speechSynthesis' in window)) return;
    if (speakingIndex === idx) {
      window.speechSynthesis.cancel();
      setSpeakingIndex(null);
      return;
    }
    window.speechSynthesis.cancel();
    const clean = formatTextForSpeech(text);
    const chunks = splitSpeechChunks(clean, 210);
    if (chunks.length === 0) return;
    const preferredVoice = pickPreferredVoice(window.speechSynthesis.getVoices());
    let stopped = false;

    const speakNext = (idxChunk) => {
      if (stopped || idxChunk >= chunks.length) {
        setSpeakingIndex(null);
        return;
      }
      const utt = new SpeechSynthesisUtterance(chunks[idxChunk]);
      if (preferredVoice) utt.voice = preferredVoice;
      utt.onend = () => speakNext(idxChunk + 1);
      utt.onerror = () => {
        stopped = true;
        setSpeakingIndex(null);
      };
      window.speechSynthesis.speak(utt);
    };

    setSpeakingIndex(idx);
    speakNext(0);
  };

  const handleCopyMessage = async (content, idx) => {
    try {
      await navigator.clipboard.writeText(content || '');
      setCopiedMsgIdx(idx);
      setTimeout(() => setCopiedMsgIdx(null), 1600);
    } catch {
      setCopiedMsgIdx(null);
    }
  };

  const handleMessageFeedback = async (msgId, idx, rating) => {
    if (!msgId || !user?.id) return;
    const prevRating = messages[idx]?.feedback || 0;
    const nextRating = prevRating === rating ? 0 : rating;
    setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, feedback: nextRating } : m)));
    try {
      const res = await fetch(`${API_BASE}/api/messages/${msgId}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeadersFromUser(user) },
        body: JSON.stringify({ user_id: user.id, feedback: nextRating }),
      });
      if (!res.ok) throw new Error('Feedback failed');
    } catch {
      setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, feedback: prevRating } : m)));
    }
  };

  const handleStopGeneration = () => {
    clearStreamTimers();
    activeStreamKeyRef.current = null;
    setIsLoading(false);
    setMessages((prev) => prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m)));
  };

  const handleSendMessage = async (e, options = {}) => {
    e?.preventDefault();
    const overridePrompt = typeof options.overridePrompt === 'string' ? options.overridePrompt.trim() : '';
    const effectiveModel = options.overrideModel || selectedModel;

    if (isLoading || isUploading) {
      options.onStreamError?.('Still finishing the previous reply. Please wait a moment and try again.');
      return;
    }
    if (!input.trim() && !selectedFile && !overridePrompt) {
      options.onStreamError?.('Please enter or speak a question first.');
      return;
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
    }

    let fileUrl = null;
    let fileName = null;
    let fileType = null;
    let fileSize = null;
    let fileText = null;
    let mediaDataUrls = null;

    if (selectedFile && !overridePrompt) {
      setIsUploading(true);
      try {
        const upRes = await fetch(`${API_BASE}/api/upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeadersFromUser(user) },
          body: JSON.stringify({
            file_name: selectedFile.name,
            file_type: selectedFile.type,
            mime_type: selectedFile.mimeType,
            data_base64: selectedFile.dataBase64,
            user_id: user.id,
            video_frames: selectedFile.videoFrames || undefined,
          }),
        });
        if (!upRes.ok) {
          const err = await upRes.json().catch(() => ({}));
          throw new Error(err?.detail || 'Upload failed');
        }
        const upData = await upRes.json();
        fileUrl = upData.file_url || upData.attachment_url;
        fileName = upData.file_name;
        fileType = upData.file_type || upData.attachment_type;
        fileSize = upData.file_size;
        fileText = upData.extracted_text || selectedFile.textContent || null;
        mediaDataUrls = upData.media_data_urls?.length ? upData.media_data_urls : selectedFile.videoFrames || null;
      } catch (err) {
        setIsUploading(false);
        setMessages((prev) => [...prev, { role: 'ai', content: `File Upload Error: ${err.message}` }]);
        return;
      } finally {
        setIsUploading(false);
      }
    }

    const sentText = overridePrompt || input.trim() || (selectedFile ? `Shared ${selectedFile.type}: ${selectedFile.name}` : '');
    const userMsg = {
      role: 'user',
      content: sentText,
      attachment_url: fileUrl,
      attachment_type: fileType,
      file_name: fileName,
      file_size: fileSize,
    };
    const streamKey = `mstream-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const aiPlaceholder = {
      id: null,
      clientKey: streamKey,
      role: 'ai',
      content: '',
      isStreaming: true,
      feedback: 0,
    };

    clearStreamTimers();
    activeStreamKeyRef.current = streamKey;
    const abortCtrl = new AbortController();
    streamAbortRef.current = abortCtrl;

    setMessages((prev) => [...prev, userMsg, aiPlaceholder]);
    if (!overridePrompt) {
      setInput('');
      setSelectedFile(null);
    }
    setIsLoading(true);
    setTimeout(() => scrollToBottom('smooth'), 40);

    const isVoiceTurn = Boolean(options.voiceMode);
    const payload = {
      user_id: user.id,
      conversation_id: currentConversationId,
      message: sentText,
      discipline: activeDiscipline.id,
      system_instruction: typeof options.systemInstruction === 'string' ? options.systemInstruction : '',
      voice_mode: isVoiceTurn,
      mode: activeMode,
      language: 'en',
      attachment_url: fileUrl,
      attachment_type: fileType,
      file_name: fileName,
      file_size: fileSize,
      file_text: fileText,
      media_data_urls: mediaDataUrls,
      model_provider: effectiveModel,
    };

    let targetText = '';
    let shownLen = 0;
    let streamDone = false;
    let donePayload = null;
    let metaAtt = null;

    const finalize = (finalMeta, finalContent) => {
      if (activeStreamKeyRef.current !== streamKey) return;
      activeStreamKeyRef.current = null;
      const cid = finalMeta?.conversation_id ?? currentConversationId;
      if (finalMeta?.conversation_id && !currentConversationId) {
        setCurrentConversationId(finalMeta.conversation_id);
      }
      const hasContent = Boolean((finalContent || '').trim());
      const cleanedVoiceContent = hasContent && isVoiceTurn
        ? (formatVoiceCaption(finalContent) || finalContent)
        : finalContent;
      const safeContent = hasContent
        ? cleanedVoiceContent
        : 'Error: No response was received from the AI service. Please tap Retry or switch models.';
      setMessages((prev) =>
        prev.map((m) =>
          m.clientKey === streamKey
            ? {
                ...m,
                id: finalMeta?.ai_message_id ?? m.id,
                content: safeContent,
                model_used: finalMeta?.model_used ?? m.model_used,
                attachment_url: finalMeta?.attachment_url ?? metaAtt?.attachment_url ?? m.attachment_url,
                attachment_type: finalMeta?.attachment_type ?? metaAtt?.attachment_type ?? m.attachment_type,
                file_name: finalMeta?.file_name ?? metaAtt?.file_name ?? m.file_name,
                file_size: finalMeta?.file_size ?? metaAtt?.file_size ?? m.file_size,
                isStreaming: false,
              }
            : m
        )
      );
      setIsLoading(false);
      setIsServerOffline(false);
      if ((finalContent || '').trim()) {
        options.onStreamComplete?.(safeContent);
      } else {
        options.onStreamError?.('No reply text was returned by the server. Tap Retry or try another model.');
      }
      fetchConversations(false);
      if (cid) {
        lastSyncVersionRef.current = '';
      }
      setTimeout(() => scrollToBottom('smooth'), 40);
    };

    let resolveDrain;
    const drainPromise = new Promise((res) => { resolveDrain = res; });

    streamTimerRef.current = setInterval(() => {
      if (activeStreamKeyRef.current !== streamKey) {
        clearInterval(streamTimerRef.current);
        streamTimerRef.current = null;
        resolveDrain();
        return;
      }
      const remaining = targetText.length - shownLen;
      if (remaining > 0) {
        const step = streamDone ? Math.max(4, Math.ceil(remaining / 5)) : Math.max(1, Math.min(8, Math.ceil(remaining / 6)));
        shownLen = Math.min(targetText.length, shownLen + step);
        const partial = targetText.slice(0, shownLen);
        setMessages((prev) => prev.map((m) => (m.clientKey === streamKey ? { ...m, content: partial } : m)));
        scrollToBottom('auto');
      } else if (streamDone) {
        clearInterval(streamTimerRef.current);
        streamTimerRef.current = null;
        finalize(donePayload, donePayload?.response ?? targetText);
        resolveDrain();
      }
    }, 16);

    try {
      const reqInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeadersFromUser(user) },
        body: JSON.stringify(payload),
        signal: abortCtrl.signal,
      };
      const sendWithWakeRetry = async (url) => {
        let res = await fetch(url, reqInit);
        if ([502, 503, 504].includes(res.status) && !abortCtrl.signal.aborted) {
          await new Promise((r) => setTimeout(r, 1800));
          res = await fetch(url, reqInit);
        }
        return res;
      };

      const streamRes = await sendWithWakeRetry(`${API_BASE}/api/chat/stream`);
      const contentType = streamRes.headers.get('content-type') || '';

      if (streamRes.status === 404 || streamRes.status === 405 || (streamRes.ok && !contentType.includes('text/event-stream'))) {
        if (streamRes.ok && contentType.includes('text/html')) {
          throw new Error('Backend proxy returned an HTML page instead of chat API JSON.');
        }
        const fbRes = streamRes.ok ? streamRes : await sendWithWakeRetry(`${API_BASE}/api/chat`);
        if (!fbRes.ok) {
          if (fbRes.status === 429) {
            setIsServerOffline(true);
            throw new Error('Backend returned HTTP 429 (Render Free Tier rate limit/cooldown). Wait ~30-60s and retry.');
          }
          const err = await fbRes.json().catch(() => ({}));
          throw new Error(err?.detail || `Server status ${fbRes.status}`);
        }
        const data = await fbRes.json();
        donePayload = data;
        targetText = data.response || '';
        options.onStreamDelta?.(targetText);
      } else if (!streamRes.ok) {
        if (streamRes.status === 429) {
          setIsServerOffline(true);
          throw new Error('Backend returned HTTP 429 (Render Free Tier rate limit/cooldown). Wait ~30-60s and retry.');
        }
        const err = await streamRes.json().catch(() => ({}));
        throw new Error(err?.detail || `Server status ${streamRes.status}`);
      } else if (streamRes.body?.getReader) {
        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let sseBuf = '';

        const consumeChunk = (chunk) => {
          sseBuf += chunk;
          const blocks = sseBuf.split(/\r?\n\r?\n/);
          sseBuf = blocks.pop() || '';
          for (const block of blocks) {
            for (const line of block.split(/\r?\n/)) {
              const tr = line.trim();
              if (!tr.startsWith('data:')) continue;
              const raw = tr.slice(5).trim();
              if (!raw || raw === '[DONE]') continue;
              let ev;
              try {
                ev = JSON.parse(raw);
              } catch {
                continue;
              }
              if (ev.type === 'meta') {
                if (ev.conversation_id && !currentConversationId) {
                  setCurrentConversationId(ev.conversation_id);
                }
                if (ev.attachment_url) {
                  metaAtt = ev;
                  setMessages((prev) =>
                    prev.map((m) =>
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
                  );
                }
              } else if (ev.type === 'delta' && ev.content) {
                targetText += ev.content;
                options.onStreamDelta?.(targetText);
              } else if (ev.type === 'done') {
                donePayload = ev;
                targetText = ev.response ?? targetText;
                options.onStreamDelta?.(targetText);
              } else if (ev.type === 'error') {
                throw new Error(ev.detail || 'Error generating response.');
              }
            }
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          consumeChunk(decoder.decode(value, { stream: true }));
        }
        consumeChunk(`${decoder.decode()}\n\n`);
      }

      streamDone = true;
      await drainPromise;
    } catch (err) {
      if (streamTimerRef.current) {
        clearInterval(streamTimerRef.current);
        streamTimerRef.current = null;
      }
      resolveDrain();
      if (err.name === 'AbortError') return;
      const isConn = err.message === 'Failed to fetch' || err.message?.includes('NetworkError') || err.name === 'TypeError';
      if (isConn) setIsServerOffline(true);
      const errText = isConn
        ? 'Cannot connect to backend server. Please verify your internet connection or retry.'
        : err.message || 'Something went wrong.';
      options.onStreamError?.(errText);
      setMessages((prev) =>
        prev.map((m) => (m.clientKey === streamKey ? { ...m, content: `Error: ${errText}`, isStreaming: false } : m))
      );
      setIsLoading(false);
    }
  };

  const openLogs = async () => {
    setLogsSheetOpen(true);
    if (!user?.id) return;
    setLogsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/calculation-logs/${user.id}`, {
        headers: { ...getAuthHeadersFromUser(user) },
      });
      if (res.ok) setCalculationLogs(await res.json());
    } catch {
      // ignore
    } finally {
      setLogsLoading(false);
    }
  };

  const openAccount = async () => {
    setAccountSheetOpen(true);
    if (!user?.id) return;
    try {
      const res = await fetch(`${API_BASE}/api/user/data/summary/${user.id}`, {
        headers: { ...getAuthHeadersFromUser(user) },
      });
      if (res.ok) setAccountSummary(await res.json());
    } catch {
      // ignore
    }
  };

  const handleOpenTool = (tool) => {
    if (tool === 'calc') setCalcSheetOpen(true);
    else if (tool === 'exam' && !isWorkMode) setExamSheetOpen(true);
    else if (tool === 'diagram') setDiagramSheetOpen(true);
    else if (tool === 'logs') openLogs();
  };

  const handleLogout = () => {
    if (user?.token) {
      fetch(`${API_BASE}/api/auth/logout`, {
        method: 'POST',
        headers: { ...getAuthHeadersFromUser(user) },
      }).catch(() => {});
    }
    clearStreamTimers();
    setUser(null);
    setConversations([]);
    setMessages([]);
    setCurrentConversationId(null);
    setDrawerOpen(false);
    setAccountSheetOpen(false);
    try {
      localStorage.removeItem('chat_user');
      localStorage.removeItem('engibot_mode');
    } catch {
      // ignore
    }
  };

  const activeConvTitle =
    (currentConversationId && conversations.find((c) => c.id === currentConversationId)?.title) ||
    `${activeDiscipline.shortName} Expert`;

  const starterPrompts = BRANCH_QUICK_PROMPTS[activeDiscipline.id] || BRANCH_QUICK_PROMPTS.general;

  return (
    <div className="m-stage" data-theme={theme}>
      <div className="m-desktop-inspect-bar">
        <span className="m-inspect-label">
          <Smartphone size={14} color="var(--m-accent)" />
          <span>EngiBot Mobile Browser View</span>
        </span>
        <button type="button" className="m-inspect-switch-btn" onClick={() => switchToDesktopSite()}>
          <Monitor size={13} />
          <span>Desktop Site</span>
        </button>
      </div>

      <div className="m-phone-shell">
        {!user ? (
          <MobileAuthScreen
            apiBase={API_BASE}
            onAuthenticated={applyAuthenticatedSession}
            onServerOffline={setIsServerOffline}
            theme={theme}
            onToggleTheme={toggleTheme}
            onSwitchDesktop={() => switchToDesktopSite()}
          />
        ) : (
          <>
            <header className="m-header">
              <button
                type="button"
                className="m-icon-btn"
                onClick={() => setDrawerOpen(true)}
                aria-label="Open chats and navigation"
              >
                <Menu size={20} />
              </button>

              <div className="m-header-center">
                <div className="m-header-title-row">
                  <img src="/logo.png" alt="EngiBot" className="m-header-logo" />
                  <h1 className="m-header-title">{activeConvTitle}</h1>
                </div>
                <div className="m-header-meta-row">
                  <span className="m-branch-chip">
                    <BranchIcon size={11} />
                    <span>{activeDiscipline.shortName}</span>
                    <ShieldCheck size={10} />
                  </span>
                  <span className={`m-mode-chip ${isWorkMode ? 'work' : 'learn'}`}>
                    {isWorkMode ? 'Work' : 'Learn'}
                  </span>
                </div>
              </div>

              <div className="m-header-right">
                <button
                  type="button"
                  className="m-icon-btn"
                  onClick={toggleTheme}
                  aria-label="Toggle theme"
                  title="Light / Dark theme"
                >
                  {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
                </button>
                <button
                  type="button"
                  className="m-icon-btn"
                  onClick={handleNewChat}
                  aria-label="New chat"
                  title="New chat"
                >
                  <Plus size={19} />
                </button>
                <button
                  type="button"
                  className="m-icon-btn"
                  onClick={() => setToolsSheetOpen(true)}
                  aria-label="Engineering tools"
                  title="Tools & attachments"
                >
                  <SlidersHorizontal size={18} />
                </button>
              </div>
            </header>

            {platformConfig?.maintenance_mode && (
              <div className="m-banner warning" role="alert">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <AlertTriangle size={14} /> Maintenance mode active
                </span>
              </div>
            )}

            {isServerOffline && (
              <div className="m-banner offline">
                <span>Backend connection interrupted</span>
                <button
                  type="button"
                  className="m-mini-btn"
                  style={{ height: 26 }}
                  onClick={() => setIsServerOffline(false)}
                >
                  Dismiss
                </button>
              </div>
            )}

            <main className="m-messages-scroll">
              {messages.length === 0 ? (
                <div className="m-welcome">
                  <div className="m-welcome-badge">
                    <BranchIcon size={28} />
                  </div>
                  <h2>Hi {user.name?.split(' ')[0] || user.username}</h2>
                  <p>
                    {platformConfig?.custom_greeting?.trim() ||
                      `Your mobile ${activeDiscipline.name} copilot. Ask questions, upload photos/videos/PDFs, or launch calculators.`}
                  </p>

                  <div className="m-quick-tools-strip">
                    <button type="button" className="m-quick-tool-tile" onClick={() => setCalcSheetOpen(true)}>
                      <Calculator size={18} color="var(--m-accent)" />
                      <span>Calculators</span>
                    </button>
                    {!isWorkMode ? (
                      <button type="button" className="m-quick-tool-tile" onClick={() => setExamSheetOpen(true)}>
                        <GraduationCap size={18} color="#f59e0b" />
                        <span>Exam Prep</span>
                      </button>
                    ) : (
                      <button type="button" className="m-quick-tool-tile" onClick={openLogs}>
                        <FileText size={18} color="#10b981" />
                        <span>Audit Logs</span>
                      </button>
                    )}
                    <button type="button" className="m-quick-tool-tile" onClick={() => setDiagramSheetOpen(true)}>
                      <Sparkles size={18} color="#8b5cf6" />
                      <span>AI Diagram</span>
                    </button>
                  </div>

                  <div className="m-quick-prompts">
                    {starterPrompts.map((p, i) => (
                      <button
                        key={i}
                        type="button"
                        className="m-quick-prompt-btn"
                        onClick={() => handleSendMessage(null, { overridePrompt: p })}
                      >
                        <span>{p}</span>
                        <ArrowUpRight size={16} color="var(--m-accent)" style={{ flexShrink: 0 }} />
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg, idx) => (
                  <div key={msg.clientKey || msg.id || idx} className={`m-msg-row ${msg.role}`}>
                    <div className="m-msg-sender">
                      {msg.role === 'user' ? <User size={12} /> : <Bot size={12} />}
                      <span>{msg.role === 'user' ? (user.name?.split(' ')[0] || 'You') : 'EngiBot'}</span>
                    </div>

                    <div className="m-msg-bubble">
                      {msg.attachment_url && (
                        <div className="m-attachment-box">
                          {msg.attachment_type === 'image' && (
                            <img
                              src={resolveAttachmentUrl(msg.attachment_url)}
                              alt={msg.file_name || 'Attached visual'}
                              className="m-chat-image"
                              onClick={() =>
                                setLightboxImage({
                                  url: resolveAttachmentUrl(msg.attachment_url),
                                  name: msg.file_name || 'attachment.png',
                                })
                              }
                            />
                          )}

                          {msg.attachment_type === 'video' && (
                            <video
                              controls
                              playsInline
                              preload="metadata"
                              src={resolveAttachmentUrl(msg.attachment_url)}
                              className="m-chat-video"
                            />
                          )}

                          {msg.attachment_type === 'file' && (
                            <a
                              href={resolveAttachmentUrl(msg.attachment_url)}
                              download={msg.file_name || 'attachment'}
                              target="_blank"
                              rel="noreferrer"
                              className="m-file-card"
                            >
                              <FileText size={18} />
                              <div className="m-file-card-meta">
                                <span className="m-file-card-name">{msg.file_name || 'Attachment'}</span>
                                <span className="m-file-card-sub">{formatFileSize(msg.file_size)} • Tap to download</span>
                              </div>
                              <Download size={16} />
                            </a>
                          )}
                        </div>
                      )}

                      {msg.role === 'ai' && msg.isStreaming && !msg.content && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div className="m-typing-dots">
                            <span />
                            <span />
                            <span />
                          </div>
                          <span style={{ fontSize: '0.8rem', color: 'var(--m-muted)' }}>
                            Thinking with {currentModelConfig.shortName}...
                          </span>
                        </div>
                      )}

                      {msg.content && (
                        msg.role === 'ai' ? (
                          <ChatMessageMarkdown content={msg.content} />
                        ) : (
                          <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                        )
                      )}

                      {msg.role === 'ai' && !msg.isStreaming && (msg.model_used || '').startsWith('Notice (Google Gemma 4') && (() => {
                        const prevPrompt = messages.slice(0, idx).reverse().find((m) => m.role === 'user')?.content;
                        if (!prevPrompt) return null;
                        return (
                          <div className="m-gemma-recovery">
                            <button
                              type="button"
                              className="m-recovery-btn primary"
                              onClick={() => {
                                handleSelectModel('gemma');
                                handleSendMessage(null, { overridePrompt: prevPrompt, overrideModel: 'gemma' });
                              }}
                            >
                              <RefreshCw size={12} /> Retry Gemma 4
                            </button>
                            <button
                              type="button"
                              className="m-recovery-btn"
                              onClick={() => {
                                handleSelectModel('auto');
                                handleSendMessage(null, { overridePrompt: prevPrompt, overrideModel: 'auto' });
                              }}
                            >
                              <Zap size={12} /> Auto Route
                            </button>
                          </div>
                        );
                      })()}
                    </div>

                    {msg.role === 'ai' && !msg.isStreaming && msg.content && (
                      <div className="m-msg-actions">
                        <button
                          type="button"
                          className={`m-mini-btn ${speakingIndex === idx ? 'active' : ''}`}
                          onClick={() => speakMessage(msg.content, idx)}
                        >
                          {speakingIndex === idx ? <VolumeX size={13} /> : <Volume2 size={13} />}
                          <span>{speakingIndex === idx ? 'Stop' : 'Listen'}</span>
                        </button>
                        <button
                          type="button"
                          className={`m-mini-btn ${copiedMsgIdx === idx ? 'positive' : ''}`}
                          onClick={() => handleCopyMessage(msg.content, idx)}
                        >
                          {copiedMsgIdx === idx ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copiedMsgIdx === idx ? 'Copied' : 'Copy'}</span>
                        </button>
                        {msg.id && (
                          <>
                            <button
                              type="button"
                              className={`m-mini-btn ${msg.feedback === 1 ? 'positive' : ''}`}
                              onClick={() => handleMessageFeedback(msg.id, idx, 1)}
                              aria-label="Helpful"
                            >
                              <ThumbsUp size={13} />
                            </button>
                            <button
                              type="button"
                              className={`m-mini-btn ${msg.feedback === -1 ? 'negative' : ''}`}
                              onClick={() => handleMessageFeedback(msg.id, idx, -1)}
                              aria-label="Needs improvement"
                            >
                              <ThumbsDown size={13} />
                            </button>
                          </>
                        )}
                        {(msg.model_used || msg.model) && (
                          <span className="m-model-chip">
                            <Zap size={11} color="#f59e0b" />
                            <span>{msg.model_used || msg.model}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
              <div ref={messagesEndRef} />
            </main>

            <footer className="m-composer-wrap">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                style={{ display: 'none' }}
                accept={fileAccept}
                capture={fileCapture}
              />

              {selectedFile && (
                <div className="m-attach-preview">
                  <div className="m-attach-preview-left">
                    {selectedFile.type === 'image' ? (
                      <img src={selectedFile.previewUrl} alt="Preview" className="m-preview-thumb" />
                    ) : (
                      <div className="m-icon-btn" style={{ width: 36, height: 36, minWidth: 36 }}>
                        {selectedFile.type === 'video' ? <Video size={17} /> : <FileText size={17} />}
                      </div>
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {selectedFile.name}
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--m-muted)' }}>
                        {formatFileSize(selectedFile.size)} • Ready
                      </div>
                    </div>
                  </div>
                  <button type="button" className="m-mini-btn" onClick={() => setSelectedFile(null)} aria-label="Remove attachment">
                    <X size={14} />
                  </button>
                </div>
              )}

              {isListening && (
                <div className="m-voice-pill">
                  <span>Listening... speak your question</span>
                  <button type="button" className="m-mini-btn negative" style={{ height: 28 }} onClick={toggleListening}>
                    Stop
                  </button>
                </div>
              )}

              <div className="m-composer-controls-row">
                <button type="button" className="m-model-trigger" onClick={() => setModelSheetOpen(true)}>
                  <ModelIcon size={13} color={currentModelConfig.color} />
                  <span>{currentModelConfig.shortName}</span>
                  <ChevronDown size={12} />
                </button>

                <div className="m-quick-chips-row">
                  <button type="button" className="m-composer-chip-btn" onClick={() => triggerFilePicker('image/*')} disabled={isLoading || isUploading}>
                    <ImageIcon size={14} />
                    <span>Photo</span>
                  </button>
                  <button type="button" className="m-composer-chip-btn" onClick={() => triggerFilePicker('video/*')} disabled={isLoading || isUploading}>
                    <Video size={14} />
                    <span>Video</span>
                  </button>
                  <button type="button" className="m-composer-chip-btn" onClick={toggleListening} aria-label="Voice dictation">
                    {isListening ? <MicOff size={14} color="var(--m-danger)" /> : <Mic size={14} />}
                  </button>
                  <button
                    type="button"
                    className="m-composer-chip-btn"
                    style={{ background: 'var(--m-accent-soft)', color: 'var(--m-accent)', borderColor: 'var(--m-accent)' }}
                    onClick={() => setVoiceModalOpen(true)}
                    aria-label="Live voice call"
                  >
                    <AudioLines size={14} />
                    <span>Talk</span>
                  </button>
                </div>
              </div>

              <form className="m-composer-input-row" onSubmit={handleSendMessage}>
                <button
                  type="button"
                  className="m-attach-plus-btn"
                  onClick={() => setToolsSheetOpen(true)}
                  aria-label="Open attachments and engineering tools"
                >
                  <Paperclip size={18} />
                </button>

                <textarea
                  className="m-textarea"
                  rows={1}
                  placeholder={`Ask ${activeDiscipline.shortName} Expert...`}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage(e);
                    }
                  }}
                />

                {isLoading ? (
                  <button type="button" className="m-send-btn stop" onClick={handleStopGeneration} aria-label="Stop generation">
                    <Square size={16} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="m-send-btn"
                    disabled={isUploading || (!input.trim() && !selectedFile)}
                    aria-label="Send message"
                  >
                    {isUploading ? <RefreshCw size={17} className="m-spinner" /> : <Send size={17} />}
                  </button>
                )}
              </form>
            </footer>

            <MobileDrawer
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              user={user}
              activeDiscipline={activeDiscipline}
              isWorkMode={isWorkMode}
              conversations={conversations}
              currentConversationId={currentConversationId}
              onNewChat={handleNewChat}
              onSelectConversation={handleSelectConversation}
              onRenameConversation={handleRenameConversation}
              onDeleteConversation={handleDeleteConversation}
              onOpenTool={handleOpenTool}
              onOpenAccount={openAccount}
              onSwitchDesktop={() => switchToDesktopSite()}
              onLogout={handleLogout}
              theme={theme}
              onToggleTheme={toggleTheme}
            />

            <ModelPickerSheet
              open={modelSheetOpen}
              selectedModel={selectedModel}
              onSelect={handleSelectModel}
              onClose={() => setModelSheetOpen(false)}
            />

            <AttachToolsSheet
              open={toolsSheetOpen}
              isWorkMode={isWorkMode}
              onPickAccept={triggerFilePicker}
              onOpenTool={handleOpenTool}
              onSwitchDesktop={() => switchToDesktopSite()}
              onClose={() => setToolsSheetOpen(false)}
            />

            <CalculatorsSheet
              open={calcSheetOpen}
              apiBase={API_BASE}
              user={user}
              activeDisciplineId={activeDiscipline.id}
              conversationId={currentConversationId}
              onInsertIntoChat={(txt) => setInput(txt)}
              onClose={() => setCalcSheetOpen(false)}
            />

            {!isWorkMode && (
              <ExamPrepSheet
                open={examSheetOpen}
                apiBase={API_BASE}
                user={user}
                activeDiscipline={activeDiscipline}
                onInsertIntoChat={(txt) => setInput(txt)}
                onClose={() => setExamSheetOpen(false)}
              />
            )}

            <DiagramStudioSheet
              open={diagramSheetOpen}
              apiBase={API_BASE}
              user={user}
              activeDiscipline={activeDiscipline}
              conversationId={currentConversationId}
              onDiagramGenerated={(data) => {
                const dossier = data.research_dossier || {};
                setMessages((prev) => [
                  ...prev,
                  {
                    role: 'ai',
                    content: `### AI Engineering Schematic\n\n**${dossier.title || data.prompt}**\n\nStandard: \`${data.standard_cited || 'IEEE/ASME'}\``,
                    model_used: `AI Visual (${data.researched_by || 'Engine'})`,
                    attachment_url: data.image_url,
                    attachment_type: 'image',
                    file_name: data.file_name,
                    file_size: data.file_size,
                  },
                ]);
              }}
              onClose={() => setDiagramSheetOpen(false)}
            />

            <AuditLogsSheet
              open={logsSheetOpen}
              logs={calculationLogs}
              loading={logsLoading}
              onClose={() => setLogsSheetOpen(false)}
            />

            <AccountDataSheet
              open={accountSheetOpen}
              apiBase={API_BASE}
              user={user}
              summary={accountSummary}
              onUserUpdated={(updated) => {
                setUser(updated);
                try {
                  localStorage.setItem('chat_user', JSON.stringify(updated));
                } catch {
                  // ignore
                }
              }}
              onSwitchDesktop={() => switchToDesktopSite()}
              onLogout={handleLogout}
              onClose={() => setAccountSheetOpen(false)}
            />

            <ImageLightbox image={lightboxImage} onClose={() => setLightboxImage(null)} />

            <VoiceConversationModal
              open={voiceModalOpen}
              onClose={() => setVoiceModalOpen(false)}
              onSendVoiceMessage={(spokenPrompt, callbacks) =>
                handleSendMessage(null, {
                  overridePrompt: spokenPrompt,
                  ...callbacks,
                })
              }
              onStopGeneration={handleStopGeneration}
              disciplineName={activeDiscipline.shortName}
              modelName={currentModelConfig.shortName}
            />
          </>
        )}
      </div>
    </div>
  );
}
