import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Linking,
  Platform,
  RefreshControl,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';

import {
  DEFAULT_API_URL,
  DEFAULT_WEB_URL,
  DISCIPLINES,
  MODEL_OPTIONS,
  getPalette,
  resolveAttachmentUrl,
} from './src/constants/config';
import {
  apiRequest,
  buildWebHandoffUrl,
  getAuthHeaders,
  parseDeepLinkUrl,
  streamChatViaXHR,
} from './src/utils/formatters';
import { copyOrShareText } from './src/utils/share';
import FormattedAIMessage from './src/components/FormattedAIMessage';
import AuthScreen from './src/components/AuthScreen';
import DrawerModal from './src/components/DrawerModal';
import CalculatorsModal from './src/components/CalculatorsModal';
import ExamPrepModal from './src/components/ExamPrepModal';
import DiagramModal from './src/components/DiagramModal';
import AccountDataModal from './src/components/AccountDataModal';
import { ImagePreviewModal } from './src/components/ServerAndImageModals';
import { ModelPickerModal, ToolsSheetModal } from './src/components/PickerModals';

const TOP_INSET =
  Platform.OS === 'ios'
    ? 48
    : Platform.OS === 'android'
      ? (RNStatusBar.currentHeight || 28) + 6
      : 8;

function AutoSizedChatImage({ uri, initialWidth, initialHeight, style }) {
  const hasExplicit = Boolean(initialWidth && initialHeight && initialHeight > 0);
  const [fetchedRatio, setFetchedRatio] = useState(1400 / 900);

  useEffect(() => {
    if (hasExplicit || !uri) return;
    let active = true;
    Image.getSize(
      uri,
      (w, h) => {
        if (active && w > 0 && h > 0) setFetchedRatio(w / h);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [uri, hasExplicit]);

  const ratio = hasExplicit ? initialWidth / initialHeight : fetchedRatio;

  return (
    <Image
      source={{ uri }}
      style={[style, { aspectRatio: Math.max(0.45, Math.min(2.2, ratio)) }]}
      resizeMode="contain"
    />
  );
}

export default function App() {
  const apiUrl = DEFAULT_API_URL;
  const [user, setUser] = useState(null);
  const [isInitializing, setIsInitializing] = useState(true);

  const [theme, setTheme] = useState('light');
  const isDark = theme === 'dark';
  const palette = useMemo(() => getPalette(isDark), [isDark]);

  const [selectedModel, setSelectedModel] = useState('auto');
  const [activeDiscipline, setActiveDiscipline] = useState(DISCIPLINES[0]);
  const [mode, setMode] = useState('learn');
  const [platformConfig, setPlatformConfig] = useState({
    maintenance_mode: false,
    custom_greeting: '',
    web_url: DEFAULT_WEB_URL,
    mobile_scheme: 'engibot',
    mobile_download_url: '',
  });
  const [isServerOffline, setIsServerOffline] = useState(false);
  const handledHandoffRef = useRef(new Set());
  const pendingConvRef = useRef(null);
  const lastSyncVersionRef = useRef('');

  // Auth states
  const [authMode, setAuthMode] = useState('otp');
  const [otpStep, setOtpStep] = useState('enter-email');
  const [forgotStep, setForgotStep] = useState('request-otp');
  const [emailInput, setEmailInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [fullNameInput, setFullNameInput] = useState('');
  const [regDiscipline, setRegDiscipline] = useState('cse');
  const [regMode, setRegMode] = useState('learn');
  const [countdown, setCountdown] = useState(0);
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [authAlert, setAuthAlert] = useState(null);

  // Chat state
  const [messages, setMessages] = useState([]);
  const [inputMessage, setInputMessage] = useState('');
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [isRefreshingChat, setIsRefreshingChat] = useState(false);
  const [selectedAttachment, setSelectedAttachment] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  // Modals & navigation
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [refreshingDrawer, setRefreshingDrawer] = useState(false);
  const [modelPickerVisible, setModelPickerVisible] = useState(false);
  const [toolsModalVisible, setToolsModalVisible] = useState(false);
  const [calcModalVisible, setCalcModalVisible] = useState(false);
  const [examModalVisible, setExamModalVisible] = useState(false);
  const [diagramModalVisible, setDiagramModalVisible] = useState(false);
  const [accountModalVisible, setAccountModalVisible] = useState(false);
  const [previewImage, setPreviewImage] = useState(null);

  const [conversations, setConversations] = useState([]);
  const [currentConversationId, setCurrentConversationId] = useState(null);

  const flatListRef = useRef(null);
  const streamAbortRef = useRef(null);
  const streamTimerRef = useRef(null);
  const activeStreamKeyRef = useRef(null);

  const clearMobileStream = () => {
    if (streamTimerRef.current) {
      clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    if (streamAbortRef.current) {
      try { streamAbortRef.current(); } catch {}
      streamAbortRef.current = null;
    }
  };

  useEffect(() => () => clearMobileStream(), []);

  const handleStopGeneration = () => {
    const activeKey = activeStreamKeyRef.current;
    clearMobileStream();
    activeStreamKeyRef.current = null;
    if (activeKey) {
      setMessages((prev) =>
        prev.map((m) =>
          m.clientKey === activeKey
            ? { ...m, content: m.content || 'Generation stopped.', isStreaming: false }
            : m
        )
      );
    }
    setIsChatLoading(false);
  };

  // Initialize stored session & preferences
  useEffect(() => {
    (async () => {
      try {
        const [storedTheme, storedModel, storedMode, storedUser] = await Promise.all([
          AsyncStorage.getItem('engibot_theme'),
          AsyncStorage.getItem('engibot_selected_model'),
          AsyncStorage.getItem('engibot_mode'),
          AsyncStorage.getItem('chat_user'),
        ]);

        if (storedTheme) setTheme(storedTheme);
        if (storedModel) setSelectedModel(storedModel);
        if (storedMode) setMode(storedMode);
        if (storedUser) {
          const parsed = JSON.parse(storedUser);
          setUser(parsed);
          if (parsed.preferred_mode) setMode(parsed.preferred_mode);
          if (parsed.discipline) {
            const found = DISCIPLINES.find((d) => d.id === parsed.discipline);
            if (found) setActiveDiscipline(found);
          }
        }
      } catch (e) {
        console.error('Init error:', e);
      } finally {
        setIsInitializing(false);
      }
    })();
  }, []);

  // Fetch public platform config (maintenance_mode, custom_greeting)
  useEffect(() => {
    let active = true;
    apiRequest(`${apiUrl}/api/platform/config`, {}, 8000)
      .then((data) => {
        if (active && data) {
          setPlatformConfig(data);
          setIsServerOffline(false);
        }
      })
      .catch(() => {
        if (active) setIsServerOffline(true);
      });
    return () => {
      active = false;
    };
  }, [apiUrl]);

  // Handle incoming deep links (engibot://open?handoff=...&conv=... or https://engibot.pages.dev/...)
  const handleIncomingDeepLink = async (rawUrl) => {
    const parsed = parseDeepLinkUrl(rawUrl);
    if (!parsed) return;

    if (parsed.handoffCode && !handledHandoffRef.current.has(parsed.handoffCode)) {
      handledHandoffRef.current.add(parsed.handoffCode);
      try {
        const data = await apiRequest(`${apiUrl}/api/auth/handoff/exchange`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: parsed.handoffCode }),
        }, 12000);
        const targetConvId = data?.conversation_id ?? parsed.conversationId ?? null;
        await completeLoginSession(data, { initialConversationId: targetConvId });
        return;
      } catch (err) {
        Alert.alert('Handoff Link Failed', err.message || 'This transfer link has expired or was already used.');
      }
    }

    if (parsed.conversationId != null) {
      if (user) {
        clearMobileStream();
        activeStreamKeyRef.current = null;
        setIsChatLoading(false);
        setCurrentConversationId(parsed.conversationId);
      } else {
        pendingConvRef.current = parsed.conversationId;
      }
    }
  };

  useEffect(() => {
    let active = true;
    Linking.getInitialURL()
      .then((initialUrl) => {
        if (active && initialUrl) handleIncomingDeepLink(initialUrl);
      })
      .catch(() => {});

    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (url) handleIncomingDeepLink(url);
    });
    return () => {
      active = false;
      subscription?.remove?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiUrl, user?.id]);

  // Live real-time cloud sync (ChatGPT / Gemini parity): mirror chats, model & theme across Web and Mobile
  useEffect(() => {
    if (!user?.id) return undefined;
    let cancelled = false;
    let currentAppState = AppState.currentState;

    const checkCrossDeviceSync = async () => {
      if (cancelled || isChatLoading || currentAppState !== 'active') return;
      try {
        const qs = currentConversationId ? `?conversation_id=${encodeURIComponent(currentConversationId)}` : '';
        const state = await apiRequest(`${apiUrl}/api/sync/state/${user.id}${qs}`, {
          headers: { ...getAuthHeaders(user) },
        }, 8000);
        if (cancelled || !state?.sync_version) return;

        if (!lastSyncVersionRef.current) {
          lastSyncVersionRef.current = state.sync_version;
          return;
        }

        if (state.sync_version !== lastSyncVersionRef.current) {
          lastSyncVersionRef.current = state.sync_version;
          await fetchConversationsList();
          if (currentConversationId) {
            if (state.active_conv_exists === false) {
              setCurrentConversationId(null);
              setMessages([]);
            } else {
              await loadConversationMessages(currentConversationId);
            }
          }
          if (state.preferred_model && MODEL_OPTIONS.some((m) => m.id === state.preferred_model)) {
            setSelectedModel((prev) => (prev === state.preferred_model ? prev : state.preferred_model));
            await AsyncStorage.setItem('engibot_selected_model', state.preferred_model);
          }
          if (state.preferred_theme === 'light' || state.preferred_theme === 'dark') {
            setTheme((prev) => (prev === state.preferred_theme ? prev : state.preferred_theme));
            await AsyncStorage.setItem('engibot_theme', state.preferred_theme);
          }
        }
      } catch {
        // Silent background retry
      }
    };

    const timer = setInterval(checkCrossDeviceSync, 4000);
    const sub = AppState.addEventListener('change', (nextState) => {
      currentAppState = nextState;
      if (nextState === 'active') {
        checkCrossDeviceSync();
      }
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      sub?.remove?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, currentConversationId, isChatLoading, apiUrl]);

  // OTP countdown timer
  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = setInterval(() => {
      setCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  // Fetch user profile & conversations when logged in
  useEffect(() => {
    if (!user) return undefined;
    let mounted = true;
    lastSyncVersionRef.current = '';
    apiRequest(`${apiUrl}/api/user/profile/${user.id}`, {
      headers: { ...getAuthHeaders(user) },
    }, 10000)
      .then((profile) => {
        if (!mounted || !profile) return;
        if (profile.preferred_mode) setMode(profile.preferred_mode);
        if (profile.discipline) {
          const matched = DISCIPLINES.find((d) => d.id === profile.discipline);
          if (matched) setActiveDiscipline(matched);
        }
        if (profile.preferred_model && MODEL_OPTIONS.some((m) => m.id === profile.preferred_model)) {
          setSelectedModel(profile.preferred_model);
          AsyncStorage.setItem('engibot_selected_model', profile.preferred_model).catch(() => {});
        }
        if (profile.preferred_theme === 'light' || profile.preferred_theme === 'dark') {
          setTheme(profile.preferred_theme);
          AsyncStorage.setItem('engibot_theme', profile.preferred_theme).catch(() => {});
        }
      })
      .catch(() => {});

    fetchConversationsList();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, apiUrl]);

  // Load selected conversation messages properly (supports { conversation, messages } object)
  const loadConversationMessages = async (convId) => {
    if (!user || !convId) return;
    try {
      const data = await apiRequest(`${apiUrl}/api/conversations/${convId}/messages`, {
        headers: { ...getAuthHeaders(user) },
      });
      const loadedMsgs = Array.isArray(data) ? data : (data?.messages || []);
      setMessages((prev) => {
        if (prev.some((m) => m.isStreaming)) return prev;
        const prevLast = prev[prev.length - 1];
        const nextLast = loadedMsgs[loadedMsgs.length - 1];
        if (
          prev.length === loadedMsgs.length &&
          prevLast?.id === nextLast?.id &&
          prevLast?.content === nextLast?.content
        ) {
          return prev;
        }
        return loadedMsgs;
      });
      setIsServerOffline(false);
    } catch (err) {
      if (err.status === 404) {
        setCurrentConversationId(null);
        setMessages([]);
      } else if (err.isNetworkError) {
        setIsServerOffline(true);
      }
      console.warn('Could not load conversation messages:', err.message);
    }
  };

  useEffect(() => {
    if (user && currentConversationId) {
      loadConversationMessages(currentConversationId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentConversationId, user?.id, apiUrl]);

  const fetchConversationsList = async () => {
    if (!user) return;
    try {
      const data = await apiRequest(`${apiUrl}/api/conversations/${user.id}`, {
        headers: { ...getAuthHeaders(user) },
      }, 12000);
      if (Array.isArray(data)) {
        setConversations(data);
        setIsServerOffline(false);
      }
    } catch (err) {
      if (err.isNetworkError) setIsServerOffline(true);
      console.warn('Could not fetch conversations:', err.message);
    }
  };

  const completeLoginSession = async (userData, { initialConversationId = null } = {}) => {
    const nextConvId = initialConversationId ?? pendingConvRef.current ?? null;
    pendingConvRef.current = null;
    await AsyncStorage.setItem('chat_user', JSON.stringify(userData));
    setMessages([]);
    setConversations([]);
    setCurrentConversationId(nextConvId);
    setSelectedAttachment(null);
    setAuthAlert(null);
    const nextMode = userData?.preferred_mode === 'work' ? 'work' : 'learn';
    setMode(nextMode);
    if (nextMode === 'work') setExamModalVisible(false);
    await AsyncStorage.setItem('engibot_mode', nextMode);
    if (userData?.discipline) {
      const matched = DISCIPLINES.find((d) => d.id === userData.discipline);
      if (matched) setActiveDiscipline(matched);
    }
    setUser(userData);
    setIsServerOffline(false);
  };

  const handleOpenWebVersion = async () => {
    const webBase = platformConfig?.web_url || DEFAULT_WEB_URL;
    let targetUrl = buildWebHandoffUrl(webBase, {
      conversationId: user ? currentConversationId : null,
    });

    if (user?.id && user?.token) {
      try {
        const handoff = await apiRequest(`${apiUrl}/api/auth/handoff/create`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
          body: JSON.stringify({
            user_id: user.id,
            conversation_id: currentConversationId,
            target_platform: 'web',
          }),
        }, 8000);
        if (handoff?.web_link) targetUrl = handoff.web_link;
      } catch {
        // Fallback to direct web URL (still carrying active conversation id if logged in)
      }
    }

    try {
      await Linking.openURL(targetUrl);
    } catch {
      Alert.alert('Unable to Open Browser', `Please visit ${webBase} in your browser.`);
    }
  };

  const toggleTheme = async () => {
    const nextTheme = isDark ? 'light' : 'dark';
    setTheme(nextTheme);
    await AsyncStorage.setItem('engibot_theme', nextTheme);
    if (user?.id && user?.token) {
      apiRequest(`${apiUrl}/api/user/profile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
        body: JSON.stringify({ user_id: user.id, preferred_theme: nextTheme }),
      }, 8000).catch(() => {});
    }
  };

  const isExamPrepAvailable = mode !== 'work' && user?.preferred_mode !== 'work';

  const handleSelectModel = async (modelId) => {
    setSelectedModel(modelId);
    await AsyncStorage.setItem('engibot_selected_model', modelId);
    setModelPickerVisible(false);
    if (user?.id && user?.token) {
      apiRequest(`${apiUrl}/api/user/profile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
        body: JSON.stringify({ user_id: user.id, preferred_model: modelId }),
      }, 8000).catch(() => {});
    }
  };

  // ==========================================
  // AUTH ACTIONS
  // ==========================================
  const handleSendOtp = async () => {
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthAlert({ type: 'error', text: 'Please enter a valid email address.' });
      return;
    }
    setIsAuthLoading(true);
    setAuthAlert(null);
    try {
      const data = await apiRequest(`${apiUrl}/api/otp/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      }, 15000);

      setOtpStep('enter-code');
      setCountdown(45);
      if (data.demo_otp) {
        setOtpInput(data.demo_otp);
        setAuthAlert({ type: 'success', text: `Verification Code: ${data.demo_otp} (Auto-filled)` });
      } else {
        setOtpInput('');
        setAuthAlert({ type: 'success', text: `OTP code sent to ${cleanEmail}` });
      }
    } catch (err) {
      setAuthAlert({ type: 'error', text: err.message });
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    const cleanCode = otpInput.trim();
    if (cleanCode.length !== 6) {
      setAuthAlert({ type: 'error', text: 'Please enter the 6-digit verification code.' });
      return;
    }
    setIsAuthLoading(true);
    setAuthAlert(null);
    try {
      const data = await apiRequest(`${apiUrl}/api/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailInput.trim().toLowerCase(), otp_code: cleanCode }),
      }, 15000);
      await completeLoginSession(data);
    } catch (err) {
      setAuthAlert({ type: 'error', text: err.message });
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handlePasswordLogin = async () => {
    if (!usernameInput.trim() || !passwordInput.trim()) {
      setAuthAlert({ type: 'error', text: 'Please enter username and password.' });
      return;
    }
    setIsAuthLoading(true);
    setAuthAlert(null);
    try {
      const data = await apiRequest(`${apiUrl}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: usernameInput.trim(), password: passwordInput.trim() }),
      }, 15000);
      await completeLoginSession(data);
    } catch (err) {
      setAuthAlert({ type: 'error', text: err.message });
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!fullNameInput.trim() || !emailInput.trim() || !usernameInput.trim() || !passwordInput.trim()) {
      setAuthAlert({ type: 'error', text: 'Please fill out all required registration fields.' });
      return;
    }
    if (passwordInput.trim().length < 6) {
      setAuthAlert({ type: 'error', text: 'Password must be at least 6 characters.' });
      return;
    }
    setIsAuthLoading(true);
    setAuthAlert(null);
    try {
      const data = await apiRequest(`${apiUrl}/api/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fullNameInput.trim(),
          email: emailInput.trim().toLowerCase(),
          dob: '2001-01-01',
          username: usernameInput.trim(),
          password: passwordInput.trim(),
          discipline: regDiscipline,
          preferred_mode: regMode,
        }),
      }, 15000);
      await completeLoginSession(data);
    } catch (err) {
      setAuthAlert({ type: 'error', text: err.message });
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleForgotSendOtp = async () => {
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthAlert({ type: 'error', text: 'Enter registered email address.' });
      return;
    }
    setIsAuthLoading(true);
    setAuthAlert(null);
    try {
      const data = await apiRequest(`${apiUrl}/api/auth/forgot-password/send-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      }, 15000);
      setForgotStep('reset-password');
      setCountdown(45);
      if (data.demo_otp) {
        setOtpInput(data.demo_otp);
        setAuthAlert({ type: 'success', text: `Reset Code: ${data.demo_otp} (Auto-filled)` });
      } else {
        setOtpInput('');
        setAuthAlert({ type: 'success', text: `Reset OTP sent to ${cleanEmail}` });
      }
    } catch (err) {
      setAuthAlert({ type: 'error', text: err.message });
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleForgotReset = async () => {
    if (!otpInput.trim() || !newPasswordInput.trim()) {
      setAuthAlert({ type: 'error', text: 'Enter verification code and new password.' });
      return;
    }
    setIsAuthLoading(true);
    setAuthAlert(null);
    try {
      await apiRequest(`${apiUrl}/api/auth/forgot-password/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailInput.trim().toLowerCase(),
          otp_code: otpInput.trim(),
          new_password: newPasswordInput.trim(),
        }),
      }, 15000);
      setAuthAlert({ type: 'success', text: 'Password reset successful! Please sign in.' });
      setAuthMode('login');
      setPasswordInput(newPasswordInput);
    } catch (err) {
      setAuthAlert({ type: 'error', text: err.message });
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleLogout = () => {
    Alert.alert('Log out', 'Are you sure you want to log out of EngiBot?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          const authHdrs = getAuthHeaders(user);
          if (authHdrs.Authorization) {
            apiRequest(`${apiUrl}/api/auth/logout`, {
              method: 'POST',
              headers: { ...authHdrs },
            }, 6000).catch(() => {});
          }
          clearMobileStream();
          activeStreamKeyRef.current = null;
          setIsChatLoading(false);
          await Promise.all([
            AsyncStorage.removeItem('chat_user'),
            AsyncStorage.removeItem('engibot_mode'),
            AsyncStorage.removeItem('engibot_selected_model'),
          ]);
          setUser(null);
          setActiveDiscipline(DISCIPLINES[0]);
          setMode('learn');
          setExamModalVisible(false);
          setMessages([]);
          setConversations([]);
          setCurrentConversationId(null);
          setDrawerVisible(false);
          setOtpStep('enter-email');
          setOtpInput('');
          setAuthAlert(null);
        },
      },
    ]);
  };

  // ==========================================
  // CONVERSATION & CHAT ACTIONS
  // ==========================================
  const handleNewChat = () => {
    clearMobileStream();
    activeStreamKeyRef.current = null;
    setIsChatLoading(false);
    setMessages([]);
    setInputMessage('');
    setSelectedAttachment(null);
    setCurrentConversationId(null);
    setDrawerVisible(false);
  };

  const handleSelectConversation = (conv) => {
    if (!conv) return;
    clearMobileStream();
    activeStreamKeyRef.current = null;
    setIsChatLoading(false);
    setCurrentConversationId(conv.id);
    setDrawerVisible(false);
  };

  const handleRenameConversation = async (convId, nextTitle) => {
    const cleanTitle = String(nextTitle || '').trim();
    if (!convId || !cleanTitle || !user?.id) return;
    try {
      const res = await apiRequest(`${apiUrl}/api/conversations/${convId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
        body: JSON.stringify({ title: cleanTitle }),
      }, 12000);
      setConversations((prev) => prev.map((c) => (c.id === convId ? { ...c, title: res?.title || cleanTitle } : c)));
      lastSyncVersionRef.current = '';
    } catch (err) {
      Alert.alert('Rename Failed', err.message);
    }
  };

  const handleDeleteConversation = (conv) => {
    Alert.alert(
      'Delete Session',
      `Delete "${conv.title || 'Engineering Session'}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiRequest(`${apiUrl}/api/conversations/${conv.id}`, {
                method: 'DELETE',
                headers: { ...getAuthHeaders(user) },
              }, 12000);
              setConversations((prev) => prev.filter((item) => item.id !== conv.id));
              if (currentConversationId === conv.id) {
                handleNewChat();
              }
            } catch (err) {
              Alert.alert('Delete Failed', err.message);
            }
          },
        },
      ],
    );
  };

  const extractWebVideoKeyframes = async (file, maxFrames = 3) => {
    if (!file || typeof document === 'undefined' || typeof URL === 'undefined') return [];
    const objUrl = URL.createObjectURL(file);
    try {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.src = objUrl;
      await new Promise((resolve, reject) => {
        const tmr = setTimeout(() => reject(new Error('timeout')), 4000);
        video.onloadedmetadata = () => { clearTimeout(tmr); resolve(); };
        video.onerror = () => { clearTimeout(tmr); reject(new Error('video error')); };
      });
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1.0;
      const frames = [];
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 768 / Math.max(video.videoWidth || 640, video.videoHeight || 480, 1));
      canvas.width = Math.max(160, Math.round((video.videoWidth || 640) * scale));
      canvas.height = Math.max(120, Math.round((video.videoHeight || 480) * scale));
      const ctx = canvas.getContext('2d');
      for (const frac of [0.12, 0.5, 0.85].slice(0, maxFrames)) {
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

  const handlePickFileWeb = () => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*,video/*,.pdf,.docx,.xlsx,.pptx,.txt,.csv,.py,.js,.c,.cpp,.java,.json,.md';
      input.onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 25 * 1024 * 1024) {
          Alert.alert('File Too Large', 'Maximum upload size is 25MB.');
          return;
        }
        const lowName = (file.name || '').toLowerCase();
        let detectedType = 'file';
        if (file.type.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'].some((ext) => lowName.endsWith(ext))) detectedType = 'image';
        else if (file.type.startsWith('video/') || ['.mp4', '.webm', '.mov', '.m4v', '.avi', '.mkv'].some((ext) => lowName.endsWith(ext))) detectedType = 'video';

        const isText = file.type.startsWith('text/') ||
          ['.txt', '.py', '.c', '.cpp', '.h', '.java', '.js', '.ts', '.json', '.csv', '.md', '.sql'].some((ext) => lowName.endsWith(ext));

        const reader = new FileReader();
        reader.onload = async () => {
          const base64Data = reader.result;
          const videoFrames = detectedType === 'video' ? await extractWebVideoKeyframes(file, 3) : null;
          let textContent = '';
          if (isText) {
            try {
              textContent = (await file.text()).slice(0, 16000);
            } catch {
              textContent = '';
            }
          }
          setSelectedAttachment({
            name: file.name,
            type: detectedType,
            mimeType: file.type || 'application/octet-stream',
            size: file.size,
            dataBase64: base64Data,
            textContent,
            videoFrames,
          });
          setToolsModalVisible(false);
        };
        reader.readAsDataURL(file);
      };
      input.click();
    } else {
      setToolsModalVisible(false);
      Alert.alert(
        'File Upload',
        'Local file picker is supported on Mobile Web. On native iOS/Android, use AI CAD Schematic Studio or paste logs/formulas directly into chat.',
        [
          { text: 'Open CAD Studio', onPress: () => setDiagramModalVisible(true) },
          { text: 'OK', style: 'cancel' },
        ],
      );
    }
  };

  const scrollToEnd = () => {
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 80);
  };

  const handleSendMessage = async (customText = null, overrideDiscipline = null, overrideModel = null) => {
    const textToSend = typeof customText === 'string' ? customText : inputMessage;
    const text =
      textToSend.trim() ||
      (selectedAttachment ? `Attached ${selectedAttachment.type}: ${selectedAttachment.name}` : '');
    if ((!text && !selectedAttachment) || isChatLoading || isUploading) return;

    const targetDiscipline = overrideDiscipline || activeDiscipline;
    const effectiveModel = typeof overrideModel === 'string' && overrideModel ? overrideModel : selectedModel;

    let fileUrl = null;
    let fileName = null;
    let fileType = null;
    let fileSize = null;
    let fileText = null;
    let mediaDataUrls = null;

    if (selectedAttachment?.dataBase64) {
      setIsUploading(true);
      try {
        const upData = await apiRequest(`${apiUrl}/api/upload`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
          body: JSON.stringify({
            file_name: selectedAttachment.name,
            file_type: selectedAttachment.type,
            mime_type: selectedAttachment.mimeType,
            data_base64: selectedAttachment.dataBase64,
            user_id: user?.id,
            video_frames: selectedAttachment.videoFrames || undefined,
          }),
        }, 30000);
        fileUrl = upData.file_url || upData.attachment_url;
        fileName = upData.file_name;
        fileType = upData.file_type || upData.attachment_type;
        fileSize = upData.file_size;
        fileText = upData.extracted_text || selectedAttachment.textContent || null;
        mediaDataUrls = (upData.media_data_urls && upData.media_data_urls.length > 0)
          ? upData.media_data_urls
          : (selectedAttachment.videoFrames || null);
      } catch (err) {
        Alert.alert('Upload Failed', err.message || 'Could not upload file.');
        setIsUploading(false);
        return;
      } finally {
        setIsUploading(false);
      }
    }

    const userMsg = {
      role: 'user',
      content: text,
      attachment_url: fileUrl,
      attachment_type: fileType,
      file_name: fileName,
      file_size: fileSize,
    };

    const streamKey = `m-stream-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const aiPlaceholder = {
      id: null,
      clientKey: streamKey,
      role: 'ai',
      content: '',
      isStreaming: true,
      feedback: 0,
    };

    clearMobileStream();
    activeStreamKeyRef.current = streamKey;

    setMessages((prev) => [...prev, userMsg, aiPlaceholder]);
    if (typeof customText !== 'string') setInputMessage('');
    setSelectedAttachment(null);
    setIsChatLoading(true);
    scrollToEnd();

    const chatBody = {
      user_id: user?.id,
      conversation_id: currentConversationId,
      message: text,
      discipline: targetDiscipline.id,
      system_instruction: '',
      mode,
      language: 'en',
      model_provider: effectiveModel,
      attachment_url: fileUrl,
      attachment_type: fileType,
      file_name: fileName,
      file_size: fileSize,
      file_text: fileText,
      media_data_urls: mediaDataUrls,
    };

    let targetText = '';
    let displayedLen = 0;
    let streamFinished = false;
    let donePayload = null;
    let metaAttachment = null;
    let wasAborted = false;
    let resolveDrain;
    const drainPromise = new Promise((r) => { resolveDrain = r; });

    streamTimerRef.current = setInterval(() => {
      if (wasAborted) {
        clearInterval(streamTimerRef.current);
        streamTimerRef.current = null;
        resolveDrain();
        return;
      }
      if (displayedLen < targetText.length) {
        const remaining = targetText.length - displayedLen;
        const step = remaining > 240 ? Math.ceil(remaining / 7) : remaining > 60 ? 6 : remaining > 20 ? 3 : 2;
        displayedLen = Math.min(targetText.length, displayedLen + step);
        const visible = targetText.slice(0, displayedLen);
        setMessages((prev) => prev.map((m) => (m.clientKey === streamKey ? { ...m, content: visible } : m)));
      } else if (streamFinished) {
        clearInterval(streamTimerRef.current);
        streamTimerRef.current = null;
        const finalContent = donePayload?.response ?? targetText;
        setMessages((prev) =>
          prev.map((m) =>
            m.clientKey === streamKey
              ? {
                  ...m,
                  id: donePayload?.message_id ?? m.id,
                  content: finalContent,
                  model_used: donePayload?.model_used || m.model_used,
                  feedback: 0,
                  isStreaming: false,
                  attachment_url: donePayload?.attachment_url ?? metaAttachment?.attachment_url ?? m.attachment_url,
                  attachment_type: donePayload?.attachment_type ?? metaAttachment?.attachment_type ?? m.attachment_type,
                  file_name: donePayload?.file_name ?? metaAttachment?.file_name ?? m.file_name,
                }
              : m
          )
        );
        setIsServerOffline(false);
        if (donePayload?.conversation_id && !currentConversationId) {
          setCurrentConversationId(donePayload.conversation_id);
        }
        fetchConversationsList();
        scrollToEnd();
        resolveDrain();
      }
    }, 18);

    try {
      const streamTask = streamChatViaXHR(`${apiUrl}/api/chat/stream`, {
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
        body: JSON.stringify(chatBody),
        onMeta: (ev) => {
          if (ev.conversation_id && !currentConversationId) {
            setCurrentConversationId(ev.conversation_id);
          }
          if (ev.attachment_url) {
            metaAttachment = ev;
          }
        },
        onDelta: (chunk) => {
          targetText += chunk;
        },
        onDone: (ev) => {
          donePayload = ev;
          targetText = ev.response ?? targetText;
        },
      });
      streamAbortRef.current = () => {
        wasAborted = true;
        streamTask.abort();
        resolveDrain();
      };

      try {
        const res = await streamTask.promise;
        if (res?.aborted || wasAborted) return;
      } catch (streamErr) {
        if (!streamErr?.isStreamUnsupported) throw streamErr;
        // Fallback to /api/chat with smooth live typing reveal
        const data = await apiRequest(`${apiUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
          body: JSON.stringify(chatBody),
        }, 60000);
        donePayload = data;
        targetText = data.response || '';
      }

      streamFinished = true;

      await drainPromise;
    } catch (err) {
      if (wasAborted) return;
      clearMobileStream();
      resolveDrain();
      if (err.isNetworkError) setIsServerOffline(true);
      const errText = err.isNetworkError
        ? 'Could not reach the server. Please check your internet connection and try again.'
        : (err.message || 'Error generating response.');
      setMessages((prev) =>
        prev.map((m) =>
          m.clientKey === streamKey
            ? {
                ...m,
                content: `**Request Notice:** ${errText}`,
                isStreaming: false,
                isError: true,
                retryPrompt: text,
              }
            : m
        )
      );
      scrollToEnd();
    } finally {
      activeStreamKeyRef.current = null;
      streamAbortRef.current = null;
      setIsChatLoading(false);
    }
  };

  const handleCopyOrShare = async (text, index) => {
    try {
      const res = await copyOrShareText(text, 'EngiBot Answer');
      if (res.copied) {
        setCopiedId(index);
        setTimeout(() => setCopiedId(null), 2000);
      }
    } catch {
      // Dismissed share sheet
    }
  };

  const handleMessageFeedback = async (messageId, msgIndex, rating) => {
    const prevRating = messages[msgIndex]?.feedback || 0;
    const nextRating = prevRating === rating ? 0 : rating;
    setMessages((prev) => prev.map((m, idx) => (idx === msgIndex ? { ...m, feedback: nextRating } : m)));
    if (!messageId || !user?.id) {
      Alert.alert('Feedback', nextRating > 0 ? 'Thank you for rating this response!' : 'Feedback updated.');
      return;
    }
    try {
      await apiRequest(`${apiUrl}/api/messages/${messageId}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
        body: JSON.stringify({ user_id: user.id, feedback: nextRating }),
      }, 10000);
    } catch {
      setMessages((prev) => prev.map((m, idx) => (idx === msgIndex ? { ...m, feedback: prevRating } : m)));
    }
  };

  const currentModelConfig = MODEL_OPTIONS.find((m) => m.id === selectedModel) || MODEL_OPTIONS[0];

  if (isInitializing) {
    return (
      <View style={[styles.centerContainer, { backgroundColor: palette.bg }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ActivityIndicator size="large" color={palette.accent} />
      </View>
    );
  }

  if (!user) {
    return (
      <>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <AuthScreen
          isDark={isDark}
          topInset={TOP_INSET}
          authMode={authMode}
          setAuthMode={setAuthMode}
          otpStep={otpStep}
          setOtpStep={setOtpStep}
          forgotStep={forgotStep}
          setForgotStep={setForgotStep}
          emailInput={emailInput}
          setEmailInput={setEmailInput}
          otpInput={otpInput}
          setOtpInput={setOtpInput}
          usernameInput={usernameInput}
          setUsernameInput={setUsernameInput}
          passwordInput={passwordInput}
          setPasswordInput={setPasswordInput}
          newPasswordInput={newPasswordInput}
          setNewPasswordInput={setNewPasswordInput}
          fullNameInput={fullNameInput}
          setFullNameInput={setFullNameInput}
          regDiscipline={regDiscipline}
          setRegDiscipline={setRegDiscipline}
          regMode={regMode}
          setRegMode={setRegMode}
          countdown={countdown}
          isAuthLoading={isAuthLoading}
          authAlert={authAlert}
          setAuthAlert={setAuthAlert}
          onSendOtp={handleSendOtp}
          onVerifyOtp={handleVerifyOtp}
          onPasswordLogin={handlePasswordLogin}
          onRegister={handleRegister}
          onForgotSendOtp={handleForgotSendOtp}
          onForgotReset={handleForgotReset}
          onOpenWebApp={handleOpenWebVersion}
        />
      </>
    );
  }

  return (
    <View style={[styles.workspace, { backgroundColor: palette.bg, paddingTop: TOP_INSET }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      {/* Top Navigation Bar */}
      <View style={[styles.header, { borderBottomColor: palette.border, backgroundColor: palette.surface }]}>
        <TouchableOpacity
          style={styles.headerIconBtn}
          onPress={() => {
            fetchConversationsList();
            setDrawerVisible(true);
          }}
          accessibilityLabel="Open menu"
        >
          <Ionicons name="menu-outline" size={25} color={palette.text} />
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.modelPill, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}
          onPress={() => setModelPickerVisible(true)}
        >
          <Ionicons name={currentModelConfig.icon} size={14} color={currentModelConfig.color} />
          <Text style={[styles.modelPillTitle, { color: palette.text }]}>{currentModelConfig.shortName}</Text>
          <Ionicons name="chevron-down" size={14} color={palette.textSecondary} />
        </TouchableOpacity>

        <View
          style={[
            styles.modePill,
            {
              backgroundColor: mode === 'learn' ? palette.accentSoft : palette.workBg,
              borderColor: mode === 'learn' ? palette.accentBorder : palette.workBorder,
            },
          ]}
        >
          <Text style={[styles.modePillText, { color: mode === 'learn' ? palette.accent : palette.workText }]}>
            {mode === 'learn' ? '🎓 Learn' : '💼 Work'}
          </Text>
          <Ionicons name="shield-checkmark" size={12} color={mode === 'learn' ? palette.accent : palette.workText} />
        </View>

        <TouchableOpacity style={styles.headerIconBtn} onPress={handleNewChat} accessibilityLabel="New chat">
          <Ionicons name="create-outline" size={23} color={palette.text} />
        </TouchableOpacity>
      </View>

      {/* Compact Branch & Tools Strip */}
      <View style={[styles.subHeaderBar, { borderBottomColor: palette.border, backgroundColor: palette.surface }]}>
        <View
          style={[
            styles.branchPill,
            { backgroundColor: palette.surfaceAlt, borderWidth: 1, borderColor: palette.border },
          ]}
        >
          <Ionicons name={activeDiscipline.icon} size={14} color={activeDiscipline.color || palette.accent} />
          <Text style={[styles.branchPillText, { color: palette.text }]} numberOfLines={1}>
            {activeDiscipline.short}
          </Text>
          <Ionicons name="shield-checkmark" size={11} color="#2563eb" />
        </View>

        <View style={{ flexDirection: 'row', gap: 6 }}>
          <TouchableOpacity
            style={[styles.quickToolChip, { backgroundColor: palette.surfaceAlt }]}
            onPress={() => setCalcModalVisible(true)}
          >
            <Ionicons name="calculator-outline" size={13} color={palette.accent} />
            <Text style={[styles.quickToolText, { color: palette.text }]}>Calcs</Text>
          </TouchableOpacity>
          {isExamPrepAvailable && (
            <TouchableOpacity
              style={[styles.quickToolChip, { backgroundColor: palette.surfaceAlt }]}
              onPress={() => setExamModalVisible(true)}
            >
              <Ionicons name="school-outline" size={13} color={palette.warning} />
              <Text style={[styles.quickToolText, { color: palette.text }]}>Exam</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.quickToolChip, { backgroundColor: palette.surfaceAlt }]}
            onPress={() => setDiagramModalVisible(true)}
          >
            <Ionicons name="color-palette-outline" size={13} color="#a855f7" />
            <Text style={[styles.quickToolText, { color: palette.text }]}>CAD</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Maintenance / Offline Banners */}
      {platformConfig?.maintenance_mode && (
        <View style={[styles.statusBanner, { backgroundColor: palette.warningSoft, borderColor: palette.warning }]}>
          <Ionicons name="warning-outline" size={16} color={palette.warning} />
          <Text style={[styles.statusBannerText, { color: palette.warning }]}>
            Maintenance Mode Active: Responses may be restricted while updates run.
          </Text>
        </View>
      )}

      {isServerOffline && (
        <TouchableOpacity
          style={[styles.statusBanner, { backgroundColor: palette.dangerSoft, borderColor: palette.danger }]}
          onPress={() => {
            apiRequest(`${apiUrl}/api/platform/config`, {}, 8000)
              .then((data) => {
                if (data) setPlatformConfig(data);
                setIsServerOffline(false);
              })
              .catch(() => setIsServerOffline(true));
          }}
        >
          <Ionicons name="cloud-offline-outline" size={16} color={palette.danger} />
          <Text style={[styles.statusBannerText, { color: palette.danger }]}>
            Unable to connect. Check your internet connection and tap to retry.
          </Text>
        </TouchableOpacity>
      )}

      {/* Main Content Area with Keyboard Avoiding */}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 4 : 0}
        style={{ flex: 1 }}
      >
        <View style={{ flex: 1 }}>
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(item, index) => (item.clientKey || (item.id ? `msg-${item.id}` : `idx-${index}`))}
            contentContainerStyle={[styles.chatStream, messages.length === 0 && styles.chatStreamEmpty]}
            keyboardShouldPersistTaps="handled"
            onScroll={(e) => {
              const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
              const distFromBottom = contentSize.height - (layoutMeasurement.height + contentOffset.y);
              setShowScrollBottom(distFromBottom > 180 && messages.length > 0);
            }}
            scrollEventThrottle={100}
            refreshControl={
              currentConversationId ? (
                <RefreshControl
                  refreshing={isRefreshingChat}
                  onRefresh={async () => {
                    setIsRefreshingChat(true);
                    await loadConversationMessages(currentConversationId, { syncDiscipline: false });
                    setIsRefreshingChat(false);
                  }}
                  tintColor={palette.accent}
                />
              ) : undefined
            }
            ListEmptyComponent={
              <View style={styles.emptyWrap}>
                <View style={[styles.emptyCircle, { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder }]}>
                  <Ionicons name={activeDiscipline.icon} size={30} color={activeDiscipline.color || palette.accent} />
                </View>
                <Text style={[styles.emptyTitle, { color: palette.text }]}>{activeDiscipline.name}</Text>
                <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
                  {platformConfig?.custom_greeting?.trim()
                    ? platformConfig.custom_greeting
                    : `Running ${currentModelConfig.name} • ${mode === 'work' ? 'Work Mode' : 'Learn Mode'}`}
                </Text>
              </View>
            }
            renderItem={({ item, index }) => {
              const isUser = item.role === 'user';
              const fileUri = resolveAttachmentUrl(apiUrl, item.attachment_url);

              if (isUser) {
                return (
                  <View style={styles.userRow}>
                    <View style={[styles.userBubble, { backgroundColor: palette.userBubble }]}>
                      {item.attachment_url && item.attachment_type === 'image' && (
                        <TouchableOpacity
                          onPress={() => setPreviewImage({ uri: fileUri, fileName: item.file_name })}
                        >
                          <Image source={{ uri: fileUri }} style={styles.attachedImg} resizeMode="cover" />
                        </TouchableOpacity>
                      )}
                      {item.attachment_url && item.attachment_type !== 'image' && (
                        <View style={styles.fileBadge}>
                          <Ionicons name="document-text" size={16} color={palette.userBubbleText} />
                          <Text style={[styles.fileBadgeText, { color: palette.userBubbleText }]} numberOfLines={1}>
                            {item.file_name || 'Attached file'}
                          </Text>
                        </View>
                      )}
                      <Text selectable style={[styles.userMsgText, { color: palette.userBubbleText }]}>
                        {item.content}
                      </Text>
                    </View>
                  </View>
                );
              }

              const modelLabel = item.model_used || item.model;
              const previousUserMsg =
                messages
                  .slice(0, index)
                  .reverse()
                  .find((m) => m.role === 'user')?.content || '';

              return (
                <View
                  style={[
                    styles.aiRow,
                    item.isError
                      ? {
                          backgroundColor: palette.dangerSoft,
                          padding: 12,
                          borderRadius: 14,
                          borderWidth: 1,
                          borderColor: palette.danger,
                        }
                      : [
                          styles.aiCard,
                          {
                            backgroundColor: palette.surface,
                            borderColor: palette.border,
                          },
                        ],
                  ]}
                >
                  <View style={styles.aiHeader}>
                    <View
                      style={[
                        styles.aiAvatar,
                        item.isError
                          ? { backgroundColor: palette.surface, borderColor: palette.danger }
                          : { backgroundColor: palette.primary, borderColor: palette.primary },
                      ]}
                    >
                      <Ionicons
                        name={item.isError ? 'alert-circle' : 'sparkles'}
                        size={13}
                        color={item.isError ? palette.danger : '#ffffff'}
                      />
                    </View>
                    <Text style={[styles.aiSender, { color: palette.textSecondary }]}>
                      EngiBot{modelLabel ? ` • ${modelLabel}` : ''}
                    </Text>
                  </View>

                  {item.attachment_url && item.attachment_type === 'image' && (
                    <TouchableOpacity
                      style={{ width: '100%' }}
                      onPress={() => setPreviewImage({ uri: fileUri, fileName: item.file_name })}
                    >
                      <AutoSizedChatImage
                        uri={fileUri}
                        initialWidth={item.attachment_width}
                        initialHeight={item.attachment_height}
                        style={styles.aiImage}
                      />
                    </TouchableOpacity>
                  )}

                  {item.isStreaming && !item.content ? (
                    <View style={styles.thinkingRow}>
                      <ActivityIndicator size="small" color={palette.accent} />
                      <Text style={{ color: palette.textSecondary, fontSize: 13 }}>
                        Thinking with {currentModelConfig.shortName}...
                      </Text>
                    </View>
                  ) : (
                    <>
                      <FormattedAIMessage content={item.content} isDark={isDark} textStyle={styles.aiMsgText} />
                      {item.isStreaming && (
                        <Text style={{ color: palette.accent, fontSize: 14, fontWeight: '700', marginTop: 2 }}>▍</Text>
                      )}
                    </>
                  )}

                  {item.isStreaming ? null : item.isError && item.retryPrompt ? (
                    <TouchableOpacity
                      style={[styles.retryChip, { backgroundColor: palette.surface, borderColor: palette.border }]}
                      onPress={() => handleSendMessage(item.retryPrompt)}
                    >
                      <Ionicons name="refresh-outline" size={14} color={palette.accent} />
                      <Text style={{ color: palette.accent, fontSize: 12, fontWeight: '700' }}>Retry Prompt</Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={styles.aiActionRow}>
                      <TouchableOpacity
                        style={styles.aiActionBtn}
                        onPress={() => handleCopyOrShare(item.content, index)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons
                          name={copiedId === index ? 'checkmark-outline' : (Platform.OS === 'web' ? 'copy-outline' : 'share-outline')}
                          size={16}
                          color={copiedId === index ? palette.success : palette.textSecondary}
                        />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.aiActionBtn}
                        onPress={() => handleMessageFeedback(item.id, index, 1)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons
                          name={item.feedback === 1 ? 'thumbs-up' : 'thumbs-up-outline'}
                          size={16}
                          color={item.feedback === 1 ? palette.success : palette.textSecondary}
                        />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.aiActionBtn}
                        onPress={() => handleMessageFeedback(item.id, index, -1)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons
                          name={item.feedback === -1 ? 'thumbs-down' : 'thumbs-down-outline'}
                          size={16}
                          color={item.feedback === -1 ? palette.danger : palette.textSecondary}
                        />
                      </TouchableOpacity>
                      {Boolean(previousUserMsg) && (
                        <TouchableOpacity
                          style={styles.aiActionBtn}
                          onPress={() => handleSendMessage(`Elaborate further with step-by-step engineering details: ${previousUserMsg}`)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Ionicons name="reload-outline" size={16} color={palette.textSecondary} />
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                  {!item.isStreaming && String(modelLabel || '').startsWith('Notice (Google Gemma 4') && Boolean(previousUserMsg) && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                      <TouchableOpacity
                        style={[styles.retryChip, { marginTop: 0, backgroundColor: palette.primary, borderColor: palette.primary }]}
                        onPress={() => {
                          handleSelectModel('gemma');
                          handleSendMessage(previousUserMsg, null, 'gemma');
                        }}
                      >
                        <Ionicons name="refresh-outline" size={14} color="#ffffff" />
                        <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '700' }}>Retry Gemma 4</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.retryChip, { marginTop: 0, backgroundColor: palette.surface, borderColor: palette.border }]}
                        onPress={() => {
                          handleSelectModel('auto');
                          handleSendMessage(previousUserMsg, null, 'auto');
                        }}
                      >
                        <Ionicons name="flash-outline" size={14} color={palette.accent} />
                        <Text style={{ color: palette.accent, fontSize: 12, fontWeight: '700' }}>Retry Auto</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.retryChip, { marginTop: 0, backgroundColor: palette.surface, borderColor: palette.border }]}
                        onPress={() => {
                          handleSelectModel('groq');
                          handleSendMessage(previousUserMsg, null, 'groq');
                        }}
                      >
                        <Ionicons name="rocket-outline" size={14} color={palette.textPrimary} />
                        <Text style={{ color: palette.textPrimary, fontSize: 12, fontWeight: '700' }}>Retry Groq 120B</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            }}
            ListFooterComponent={
              isChatLoading && !messages.some((m) => m.isStreaming) ? (
                <View style={styles.thinkingRow}>
                  <View style={[styles.aiAvatar, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                    <Ionicons name="sparkles" size={13} color={palette.accent} />
                  </View>
                  <ActivityIndicator size="small" color={palette.accent} />
                  <Text style={{ color: palette.textSecondary, fontSize: 13 }}>
                    Thinking with {currentModelConfig.shortName}...
                  </Text>
                </View>
              ) : null
            }
          />

          {showScrollBottom && (
            <TouchableOpacity
              style={[styles.scrollBottomFab, { backgroundColor: palette.surface, borderColor: palette.border }]}
              onPress={scrollToEnd}
            >
              <Ionicons name="arrow-down" size={18} color={palette.text} />
            </TouchableOpacity>
          )}
        </View>

        {selectedAttachment && (
          <View style={[styles.previewPill, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Ionicons
              name={selectedAttachment.type === 'image' ? 'image' : 'document-text'}
              size={16}
              color={palette.accent}
            />
            <Text style={[styles.previewPillText, { color: palette.text }]} numberOfLines={1}>
              {selectedAttachment.name}
            </Text>
            <TouchableOpacity onPress={() => setSelectedAttachment(null)}>
              <Ionicons name="close-circle" size={18} color={palette.textMuted} />
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.bottomBar}>
          <View style={[styles.inputPill, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <TouchableOpacity style={styles.inputPlusBtn} onPress={() => setToolsModalVisible(true)}>
              <Ionicons name="add" size={24} color={palette.text} />
            </TouchableOpacity>

            <TextInput
              style={[styles.textInput, { color: palette.text }]}
              placeholder={`Ask ${activeDiscipline.short} (${mode})...`}
              placeholderTextColor={palette.textMuted}
              value={inputMessage}
              onChangeText={setInputMessage}
              multiline
            />

            {isChatLoading && !isUploading ? (
              <TouchableOpacity
                style={[styles.sendBtn, { backgroundColor: palette.danger }]}
                onPress={handleStopGeneration}
              >
                <Ionicons name="stop" size={16} color="#ffffff" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[
                  styles.sendBtn,
                  {
                    backgroundColor: (inputMessage.trim() || selectedAttachment) ? palette.primary : palette.surfaceAlt,
                  },
                ]}
                onPress={() => handleSendMessage()}
                disabled={(!inputMessage.trim() && !selectedAttachment) || isChatLoading || isUploading}
              >
                {isUploading ? (
                  <ActivityIndicator size="small" color={palette.primaryText} />
                ) : (
                  <Ionicons
                    name="arrow-up"
                    size={19}
                    color={(inputMessage.trim() || selectedAttachment) ? palette.primaryText : palette.textMuted}
                  />
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Modals */}
      <DrawerModal
        visible={drawerVisible}
        onClose={() => setDrawerVisible(false)}
        isDark={isDark}
        topInset={TOP_INSET}
        user={user}
        activeDiscipline={activeDiscipline}
        mode={mode}
        conversations={conversations}
        currentConversationId={currentConversationId}
        refreshing={refreshingDrawer}
        onRefresh={async () => {
          setRefreshingDrawer(true);
          await fetchConversationsList();
          setRefreshingDrawer(false);
        }}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
        onOpenWebApp={handleOpenWebVersion}
        onOpenAccount={() => setAccountModalVisible(true)}
      />

      <ModelPickerModal
        visible={modelPickerVisible}
        onClose={() => setModelPickerVisible(false)}
        isDark={isDark}
        selectedModel={selectedModel}
        onSelectModel={handleSelectModel}
      />

      <ToolsSheetModal
        visible={toolsModalVisible}
        onClose={() => setToolsModalVisible(false)}
        isDark={isDark}
        showExamPrep={isExamPrepAvailable}
        onOpenCalculators={() => {
          setToolsModalVisible(false);
          setCalcModalVisible(true);
        }}
        onOpenExamPrep={() => {
          setToolsModalVisible(false);
          if (isExamPrepAvailable) setExamModalVisible(true);
        }}
        onOpenDiagram={() => {
          setToolsModalVisible(false);
          setDiagramModalVisible(true);
        }}
        onPickFile={handlePickFileWeb}
      />

      <CalculatorsModal
        visible={calcModalVisible}
        onClose={() => setCalcModalVisible(false)}
        isDark={isDark}
        apiUrl={apiUrl}
        user={user}
        currentConversationId={currentConversationId}
        initialTab={activeDiscipline.id}
        onInsertToChat={(msg) => handleSendMessage(msg)}
      />

      <ExamPrepModal
        visible={examModalVisible && isExamPrepAvailable}
        onClose={() => setExamModalVisible(false)}
        isDark={isDark}
        apiUrl={apiUrl}
        user={user}
        activeDiscipline={activeDiscipline}
        onInsertToChat={(msg) => handleSendMessage(msg)}
      />

      <DiagramModal
        visible={diagramModalVisible}
        onClose={() => setDiagramModalVisible(false)}
        isDark={isDark}
        apiUrl={apiUrl}
        activeDiscipline={activeDiscipline}
        selectedModel={selectedModel}
        user={user}
        currentConversationId={currentConversationId}
        onDiagramGenerated={(aiMsg) => {
          setMessages((prev) => [...prev, aiMsg]);
          scrollToEnd();
        }}
      />

      <AccountDataModal
        visible={accountModalVisible}
        onClose={() => setAccountModalVisible(false)}
        isDark={isDark}
        apiUrl={apiUrl}
        user={user}
        activeDiscipline={activeDiscipline}
        mode={mode}
        conversationsCount={conversations.length}
        messagesCount={messages.length}
        onUserUpdated={async (updates) => {
          setUser((prev) => {
            if (!prev) return prev;
            const next = { ...prev, ...updates };
            AsyncStorage.setItem('chat_user', JSON.stringify(next)).catch(() => {});
            return next;
          });
        }}
        onLogout={handleLogout}
      />

      <ImagePreviewModal image={previewImage} onClose={() => setPreviewImage(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  workspace: { flex: 1 },
  header: {
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    borderBottomWidth: 1,
  },
  headerIconBtn: { width: 42, height: 42, justifyContent: 'center', alignItems: 'center', borderRadius: 21 },
  modelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
  },
  modelPillTitle: { fontSize: 13.5, fontWeight: '700' },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  modePillText: { fontSize: 11.5, fontWeight: '700' },
  subHeaderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderBottomWidth: 1,
  },
  branchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  branchPillText: { fontSize: 12, fontWeight: '700' },
  quickToolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  quickToolText: { fontSize: 11.5, fontWeight: '600' },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  statusBannerText: { fontSize: 12, fontWeight: '600', flex: 1 },
  chatStream: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 24 },
  chatStreamEmpty: { flexGrow: 1, justifyContent: 'center' },
  emptyWrap: { alignItems: 'center', paddingHorizontal: 10 },
  emptyCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 21, fontWeight: '700', textAlign: 'center', marginBottom: 4 },
  emptySub: { fontSize: 13, textAlign: 'center', marginBottom: 18, lineHeight: 19 },
  userRow: { flexDirection: 'row', justifyContent: 'flex-end', marginVertical: 8 },
  userBubble: { maxWidth: '84%', paddingVertical: 10, paddingHorizontal: 15, borderRadius: 16, borderTopRightRadius: 4 },
  userMsgText: { fontSize: 15, lineHeight: 22 },
  attachedImg: { width: 220, height: 150, borderRadius: 12, marginBottom: 8 },
  fileBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  fileBadgeText: { fontSize: 13, fontWeight: '600' },
  aiRow: { marginVertical: 8, alignItems: 'flex-start' },
  aiCard: { borderWidth: 1, borderRadius: 16, borderTopLeftRadius: 4, padding: 14 },
  aiHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  aiAvatar: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  aiSender: { fontSize: 12, fontWeight: '600' },
  aiMsgText: { fontSize: 15, lineHeight: 23 },
  aiImage: { width: '100%', maxHeight: 460, borderRadius: 12, marginVertical: 8, backgroundColor: '#070d1e' },
  aiActionRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 10 },
  aiActionBtn: { padding: 4 },
  retryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
  },
  thinkingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 10 },
  scrollBottomFab: {
    position: 'absolute',
    right: 16,
    bottom: 12,
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
  previewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginBottom: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  previewPillText: { fontSize: 12, maxWidth: 220 },
  bottomBar: { paddingHorizontal: 12, paddingBottom: Platform.OS === 'ios' ? 16 : 12, paddingTop: 4 },
  inputPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 26,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
    minHeight: 50,
  },
  inputPlusBtn: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  textInput: { flex: 1, fontSize: 15, paddingHorizontal: 8, paddingVertical: 6, maxHeight: 110 },
  sendBtn: { width: 34, height: 34, borderRadius: 17, justifyContent: 'center', alignItems: 'center', marginRight: 2 },
});
