import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Keyboard,
  Mic,
  MicOff,
  PhoneOff,
  Send,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  VOICE_SYSTEM_CONTEXT,
  collectSpeechTranscript,
  extractReadySentences,
  formatTextForSpeech,
  formatVoiceCaption,
  getSpeechRecognitionConstructor,
  mergeTranscriptWithBase,
  pickPreferredVoice,
  resolveRecognitionLanguage,
  splitSpeechChunks,
} from '../shared/voiceAssistant';
import './VoiceConversationModal.css';

export default function VoiceConversationModal({
  open,
  onClose,
  onSendVoiceMessage,
  onStopGeneration,
  disciplineName,
  modelName,
}) {
  const [phase, setPhase] = useState('listening'); // 'listening' | 'thinking' | 'speaking' | 'paused'
  const [voices, setVoices] = useState([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState(() => {
    try {
      return localStorage.getItem('engibot_voice_uri') || '';
    } catch {
      return '';
    }
  });
  const [speechRate, setSpeechRate] = useState(() => {
    try {
      const saved = parseFloat(localStorage.getItem('engibot_voice_rate') || '1.0');
      return Number.isFinite(saved) && saved >= 0.7 && saved <= 1.5 ? saved : 1.0;
    } catch {
      return 1.0;
    }
  });
  const [speechLang, setSpeechLang] = useState(() => {
    try {
      return localStorage.getItem('engibot_voice_lang') || 'auto';
    } catch {
      return 'auto';
    }
  });
  const [pauseMs, setPauseMs] = useState(() => {
    try {
      const saved = parseInt(localStorage.getItem('engibot_voice_pause_ms') || '2000', 10);
      return Number.isFinite(saved) && saved >= 1000 && saved <= 4000 ? saved : 2000;
    } catch {
      return 2000;
    }
  });
  const [handsFree, setHandsFree] = useState(true);
  const [isMutedOutput, setIsMutedOutput] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [showManualInput, setShowManualInput] = useState(false);

  const [manualText, setManualText] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [turns, setTurns] = useState([]);
  const [voiceError, setVoiceError] = useState('');
  const [orbLevel, setOrbLevel] = useState(0);

  const isOpenRef = useRef(false);
  const phaseRef = useRef('listening');
  const handsFreeRef = useRef(true);
  const mutedOutputRef = useRef(false);
  const selectedVoiceRef = useRef(selectedVoiceURI);
  const speechRateRef = useRef(speechRate);
  const speechLangRef = useRef(speechLang);
  const pauseMsRef = useRef(pauseMs);
  const recognitionRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const restartTimerRef = useRef(null);
  const orbDecayTimerRef = useRef(null);
  const fatalSttErrorRef = useRef(false);
  const emptyCyclesRef = useRef(0);

  const priorSegmentBaseRef = useRef('');
  const latestDraftRef = useRef('');
  const lastPromptRef = useRef('');

  const speechQueueRef = useRef([]);
  const isUtteranceActiveRef = useRef(false);
  const streamDoneRef = useRef(false);
  const emittedRawIdxRef = useRef(0);
  const rawDeltaBufferRef = useRef('');
  const speechGenerationRef = useRef(0);

  const captionsEndRef = useRef(null);
  const hasSpeechRec = Boolean(getSpeechRecognitionConstructor());

  const setPhaseSynced = (next) => {
    phaseRef.current = next;
    setPhase(next);
  };

  useEffect(() => { handsFreeRef.current = handsFree; }, [handsFree]);
  useEffect(() => { mutedOutputRef.current = isMutedOutput; }, [isMutedOutput]);
  useEffect(() => { selectedVoiceRef.current = selectedVoiceURI; }, [selectedVoiceURI]);
  useEffect(() => { speechRateRef.current = speechRate; }, [speechRate]);
  useEffect(() => { speechLangRef.current = speechLang; }, [speechLang]);
  useEffect(() => { pauseMsRef.current = pauseMs; }, [pauseMs]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
    const refreshVoices = () => {
      const available = window.speechSynthesis.getVoices() || [];
      setVoices(available);
    };
    refreshVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices);
    };
  }, []);

  useEffect(() => {
    captionsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, liveTranscript]);

  const stopSilenceTimer = () => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  };

  const stopRestartTimer = () => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  const pulseOrb = (level = 0.6) => {
    setOrbLevel(level);
    if (orbDecayTimerRef.current) clearTimeout(orbDecayTimerRef.current);
    orbDecayTimerRef.current = setTimeout(() => {
      setOrbLevel(0.12);
    }, 280);
  };

  const stopRecognition = () => {
    stopSilenceTimer();
    stopRestartTimer();
    if (orbDecayTimerRef.current) {
      clearTimeout(orbDecayTimerRef.current);
      orbDecayTimerRef.current = null;
    }
    setOrbLevel(0);
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.onspeechstart = null;
        rec.onsoundstart = null;
        rec.abort?.();
        rec.stop?.();
      } catch {
        // ignore stop errors
      }
    }
  };

  const stopSpeechOutput = () => {
    speechGenerationRef.current += 1;
    speechQueueRef.current = [];
    isUtteranceActiveRef.current = false;
    streamDoneRef.current = false;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  };

  const unlockBrowserTTS = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.resume();
    } catch {
      // ignore
    }
  };

  const pumpSpeechQueue = () => {
    if (!isOpenRef.current) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (mutedOutputRef.current) {
      speechQueueRef.current = [];
      isUtteranceActiveRef.current = false;
      if (streamDoneRef.current) {
        setPhaseSynced('paused');
      }
      return;
    }
    if (isUtteranceActiveRef.current) return;

    const nextChunk = speechQueueRef.current.shift();
    if (!nextChunk) {
      if (streamDoneRef.current && phaseRef.current !== 'listening' && phaseRef.current !== 'paused') {
        if (handsFreeRef.current && hasSpeechRec) {
          restartTimerRef.current = setTimeout(() => {
            if (isOpenRef.current && phaseRef.current !== 'thinking') {
              startListeningTurn();
            }
          }, 380);
        } else {
          setPhaseSynced('paused');
        }
      }
      return;
    }

    const genAtQueue = speechGenerationRef.current;
    isUtteranceActiveRef.current = true;
    if (phaseRef.current !== 'speaking') {
      setPhaseSynced('speaking');
    }

    const utt = new SpeechSynthesisUtterance(nextChunk);
    const chosenVoice = pickPreferredVoice(window.speechSynthesis.getVoices() || voices, selectedVoiceRef.current);
    if (chosenVoice) utt.voice = chosenVoice;
    utt.rate = speechRateRef.current;
    utt.pitch = 1.0;

    utt.onend = () => {
      if (genAtQueue !== speechGenerationRef.current) return;
      isUtteranceActiveRef.current = false;
      pumpSpeechQueue();
    };
    utt.onerror = () => {
      if (genAtQueue !== speechGenerationRef.current) return;
      isUtteranceActiveRef.current = false;
      pumpSpeechQueue();
    };

    try {
      window.speechSynthesis.speak(utt);
    } catch {
      isUtteranceActiveRef.current = false;
      pumpSpeechQueue();
    }
  };

  const enqueueReadableText = (rawSentence) => {
    const clean = formatTextForSpeech(rawSentence);
    if (!clean) return;
    const chunks = splitSpeechChunks(clean, 200);
    if (chunks.length === 0) return;
    speechQueueRef.current.push(...chunks);
    pumpSpeechQueue();
  };

  const dispatchVoiceTurn = async (rawPromptText) => {
    const prompt = String(rawPromptText || '').trim();
    if (!prompt || !isOpenRef.current) return;

    lastPromptRef.current = prompt;
    stopRecognition();
    stopSpeechOutput();
    priorSegmentBaseRef.current = '';
    latestDraftRef.current = '';
    setLiveTranscript('');
    setVoiceError('');
    setPhaseSynced('thinking');

    const aiTurnId = `ai-${Date.now()}`;
    setTurns((prev) => [
      ...prev.slice(-10),
      { id: `u-${Date.now()}`, role: 'user', text: prompt },
      { id: aiTurnId, role: 'ai', text: '' },
    ]);

    emittedRawIdxRef.current = 0;
    rawDeltaBufferRef.current = '';
    streamDoneRef.current = false;

    const handleDelta = (fullTargetText) => {
      if (!isOpenRef.current) return;
      const incoming = String(fullTargetText || '');
      setTurns((prev) => prev.map((t) => (t.id === aiTurnId ? { ...t, text: incoming } : t)));
      if (!rawDeltaBufferRef.current || incoming.length >= rawDeltaBufferRef.current.length) {
        rawDeltaBufferRef.current = incoming;
        const { sentences, nextIndex } = extractReadySentences(incoming, emittedRawIdxRef.current);
        if (nextIndex > emittedRawIdxRef.current) {
          emittedRawIdxRef.current = nextIndex;
        }
        for (const s of sentences) {
          enqueueReadableText(s);
        }
      }
    };

    const handleComplete = (finalContent) => {
      if (!isOpenRef.current) return;
      const finalStr = String(finalContent || '');
      setTurns((prev) => prev.map((t) => (t.id === aiTurnId ? { ...t, text: finalStr } : t)));
      streamDoneRef.current = true;
      const speechSource =
        rawDeltaBufferRef.current && rawDeltaBufferRef.current.length >= emittedRawIdxRef.current
          ? rawDeltaBufferRef.current
          : finalStr;
      const tail = speechSource.slice(emittedRawIdxRef.current);
      emittedRawIdxRef.current = speechSource.length;
      if (tail.trim()) {
        enqueueReadableText(tail);
      } else {
        pumpSpeechQueue();
      }
      if (!isUtteranceActiveRef.current && speechQueueRef.current.length === 0) {
        if (handsFreeRef.current && hasSpeechRec && !mutedOutputRef.current) {
          restartTimerRef.current = setTimeout(() => {
            if (isOpenRef.current && phaseRef.current !== 'thinking') {
              startListeningTurn();
            }
          }, 420);
        } else {
          setPhaseSynced('paused');
        }
      }
    };

    const handleErr = (errMsg) => {
      if (!isOpenRef.current) return;
      streamDoneRef.current = true;
      setVoiceError(errMsg || 'Could not reach EngiBot.');
      setPhaseSynced('paused');
    };

    await onSendVoiceMessage(prompt, {
      voiceMode: true,
      systemInstruction: VOICE_SYSTEM_CONTEXT,
      onStreamDelta: handleDelta,
      onStreamComplete: handleComplete,
      onStreamError: handleErr,
    });
  };

  function startListeningTurn(keepPreviousDraft = false) {
    if (!isOpenRef.current) return;
    stopSpeechOutput();
    stopRecognition();
    unlockBrowserTTS();
    fatalSttErrorRef.current = false;
    setVoiceError('');

    if (!keepPreviousDraft) {
      priorSegmentBaseRef.current = '';
      latestDraftRef.current = '';
      setLiveTranscript('');
      emptyCyclesRef.current = 0;
    } else {
      priorSegmentBaseRef.current = latestDraftRef.current.trim();
    }

    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      setShowManualInput(true);
      setPhaseSynced('paused');
      setVoiceError('Speech recognition is unavailable in this browser. Type below and EngiBot will reply by voice.');
      return;
    }

    setPhaseSynced('listening');

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isMobileBrowser = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);

    try {
      const rec = new SpeechRec();
      rec.lang = resolveRecognitionLanguage(speechLangRef.current);
      rec.interimResults = true;
      // Avoid Android Chrome's duplicated transcript bug by keeping continuous=false on mobile
      rec.continuous = !isMobileBrowser;
      rec.maxAlternatives = 1;

      rec.onaudiostart = () => {
        setOrbLevel(0.25);
      };

      rec.onsoundstart = () => {
        pulseOrb(0.45);
      };

      rec.onspeechstart = () => {
        emptyCyclesRef.current = 0;
        pulseOrb(0.75);
      };

      rec.onresult = (event) => {
        if (!isOpenRef.current || phaseRef.current !== 'listening') return;
        emptyCyclesRef.current = 0;
        pulseOrb(0.8);

        const { combined } = collectSpeechTranscript(event.results);
        const fullDraft = mergeTranscriptWithBase(priorSegmentBaseRef.current, combined);

        latestDraftRef.current = fullDraft;
        setLiveTranscript(fullDraft);

        stopSilenceTimer();
        if (fullDraft) {
          silenceTimerRef.current = setTimeout(() => {
            if (isOpenRef.current && phaseRef.current === 'listening' && latestDraftRef.current.trim()) {
              dispatchVoiceTurn(latestDraftRef.current.trim());
            }
          }, pauseMsRef.current);
        }
      };

      rec.onerror = (event) => {
        const errCode = event?.error || '';
        if (errCode === 'aborted') return;

        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          fatalSttErrorRef.current = true;
          setVoiceError('Microphone access was blocked. Allow microphone permission in browser site settings, or type below.');
          setShowManualInput(true);
          setPhaseSynced('paused');
          return;
        }
        if (errCode === 'audio-capture') {
          fatalSttErrorRef.current = true;
          setVoiceError('No working microphone input detected (or another app holds the mic). Check audio input or type below.');
          setShowManualInput(true);
          setPhaseSynced('paused');
          return;
        }
        if (errCode === 'network') {
          fatalSttErrorRef.current = true;
          setVoiceError('Browser speech server unreachable ("network"). Try Chrome, check microphone/network access, or type below.');
          setShowManualInput(true);
          setPhaseSynced('paused');
          return;
        }
        if (errCode === 'language-not-supported' && speechLangRef.current !== 'en-US') {
          speechLangRef.current = 'en-US';
          setSpeechLang('en-US');
          return;
        }
        if (errCode === 'no-speech') {
          emptyCyclesRef.current += 1;
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (!isOpenRef.current || phaseRef.current !== 'listening' || fatalSttErrorRef.current) return;

        const pending = latestDraftRef.current.trim();
        if (pending) {
          // Wait briefly on mobile before auto-submitting so user can add another clause if needed
          stopSilenceTimer();
          silenceTimerRef.current = setTimeout(() => {
            if (isOpenRef.current && phaseRef.current === 'listening' && latestDraftRef.current.trim()) {
              dispatchVoiceTurn(latestDraftRef.current.trim());
            }
          }, isMobileBrowser ? Math.min(1100, pauseMsRef.current) : 450);
          return;
        }

        emptyCyclesRef.current += 1;
        if (emptyCyclesRef.current >= 4) {
          setPhaseSynced('paused');
          setVoiceError('No speech heard yet. Tap the orb when you are ready to speak.');
          return;
        }

        restartTimerRef.current = setTimeout(() => {
          if (isOpenRef.current && phaseRef.current === 'listening' && !fatalSttErrorRef.current) {
            startListeningTurn(true);
          }
        }, 320);
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      fatalSttErrorRef.current = true;
      setVoiceError('Could not start browser speech recognition. Tap Speak or use the keyboard input below.');
      setShowManualInput(true);
      setPhaseSynced('paused');
    }
  }

  useEffect(() => {
    if (open) {
      isOpenRef.current = true;
      setTurns([]);
      setVoiceError('');
      setLiveTranscript('');
      setShowSettings(false);
      startListeningTurn(false);
    } else {
      isOpenRef.current = false;
      stopRecognition();
      stopSpeechOutput();
    }
    return () => {
      isOpenRef.current = false;
      stopRecognition();
      stopSpeechOutput();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleOrbClick = () => {
    unlockBrowserTTS();
    if (phase === 'speaking' || phase === 'thinking') {
      if (phase === 'thinking') {
        onStopGeneration?.();
      }
      startListeningTurn(false);
    } else if (phase === 'listening') {
      if (liveTranscript.trim()) {
        dispatchVoiceTurn(liveTranscript.trim());
      } else {
        stopRecognition();
        setPhaseSynced('paused');
      }
    } else {
      startListeningTurn(false);
    }
  };

  const handleHangUp = () => {
    if (phase === 'thinking') {
      onStopGeneration?.();
    }
    stopRecognition();
    stopSpeechOutput();
    onClose();
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    if (!manualText.trim()) return;
    unlockBrowserTTS();
    const txt = manualText.trim();
    setManualText('');
    dispatchVoiceTurn(txt);
  };

  const statusMeta = {
    listening: {
      title: liveTranscript ? 'Listening...' : 'Speak now',
      sub: liveTranscript
        ? 'Pause briefly to send, or tap the orb to send immediately'
        : `Listening (${resolveRecognitionLanguage(speechLang)})`,
    },
    thinking: {
      title: 'Thinking...',
      sub: 'Preparing a spoken answer (tap orb to cancel)',
    },
    speaking: {
      title: 'EngiBot is speaking',
      sub: 'Tap the orb anytime to interrupt & reply',
    },
    paused: {
      title: 'Voice paused',
      sub: 'Tap the orb or Speak when ready',
    },
  }[phase];

  const englishVoices = voices.filter((v) => String(v.lang || '').toLowerCase().startsWith('en'));
  const voiceList = englishVoices.length > 0 ? englishVoices : voices;

  return (
    <div className="voice-modal-overlay" role="dialog" aria-modal="true" aria-label="Live Voice Conversation">
      <div className="voice-top-bar">
        <div className="voice-top-left">
          <span className="voice-top-pill">
            <AudioLines size={14} color="#38bdf8" />
            <span>Live Voice</span>
          </span>
          <span className="voice-top-pill">{disciplineName}</span>
          <span className="voice-top-pill">{modelName}</span>
        </div>

        <div className="voice-top-actions">
          <button
            type="button"
            className="voice-top-icon-btn"
            onClick={() => setShowSettings((v) => !v)}
            aria-label="Voice settings"
            title="Voice persona, accent, pause timing & hands-free settings"
          >
            <SlidersHorizontal size={17} />
          </button>
          <button
            type="button"
            className="voice-top-icon-btn"
            onClick={handleHangUp}
            aria-label="Close voice mode"
            title="Return to chat"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {showSettings && (
        <div className="voice-settings-popover">
          <div className="voice-setting-row">
            <label htmlFor="engibot-voice-lang">Listening Accent / Language</label>
            <select
              id="engibot-voice-lang"
              className="voice-setting-select"
              value={speechLang}
              onChange={(e) => {
                const next = e.target.value;
                setSpeechLang(next);
                speechLangRef.current = next;
                try { localStorage.setItem('engibot_voice_lang', next); } catch { /* ignore */ }
                if (phaseRef.current === 'listening') startListeningTurn(false);
              }}
            >
              <option value="auto">Auto Detect ({resolveRecognitionLanguage('auto')})</option>
              <option value="en-IN">English (India • en-IN)</option>
              <option value="en-US">English (US • en-US)</option>
              <option value="en-GB">English (UK • en-GB)</option>
            </select>
          </div>

          <div className="voice-setting-row">
            <label htmlFor="engibot-voice-pause">Auto-Send Pause Delay ({(pauseMs / 1000).toFixed(1)}s)</label>
            <select
              id="engibot-voice-pause"
              className="voice-setting-select"
              value={String(pauseMs)}
              onChange={(e) => {
                const next = parseInt(e.target.value, 10);
                setPauseMs(next);
                pauseMsRef.current = next;
                try { localStorage.setItem('engibot_voice_pause_ms', String(next)); } catch { /* ignore */ }
              }}
            >
              <option value="1400">1.4s (Fast)</option>
              <option value="2000">2.0s (Balanced)</option>
              <option value="3000">3.0s (Thoughtful Pauses)</option>
            </select>
          </div>

          <div className="voice-setting-row">
            <label htmlFor="engibot-voice-select">Reply Voice Persona</label>
            <select
              id="engibot-voice-select"
              className="voice-setting-select"
              value={selectedVoiceURI}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedVoiceURI(next);
                try { localStorage.setItem('engibot_voice_uri', next); } catch { /* ignore */ }
              }}
            >
              <option value="">Auto (Best Natural Voice)</option>
              {voiceList.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </div>

          <div className="voice-setting-row">
            <label htmlFor="engibot-voice-rate">Speaking Speed ({speechRate.toFixed(2)}x)</label>
            <select
              id="engibot-voice-rate"
              className="voice-setting-select"
              value={String(speechRate)}
              onChange={(e) => {
                const next = parseFloat(e.target.value);
                setSpeechRate(next);
                try { localStorage.setItem('engibot_voice_rate', String(next)); } catch { /* ignore */ }
              }}
            >
              <option value="0.85">0.85x (Clear &amp; Relaxed)</option>
              <option value="1">1.00x (Normal)</option>
              <option value="1.15">1.15x (Crisp &amp; Fast)</option>
              <option value="1.3">1.30x (Rapid Review)</option>
            </select>
          </div>

          <label className="voice-toggle-line">
            <span>Hands-free auto-listen after reply</span>
            <input
              type="checkbox"
              checked={handsFree}
              onChange={(e) => setHandsFree(e.target.checked)}
            />
          </label>
        </div>
      )}

      <div className="voice-center-stage">
        <button
          type="button"
          className={`voice-orb-btn ${phase}`}
          style={{ '--voice-level': orbLevel }}
          onClick={handleOrbClick}
          aria-label={statusMeta.title}
        >
          <span className="voice-orb-halo" />
          <span className="voice-orb-core">
            {phase === 'speaking' ? (
              <span className="voice-equalizer" aria-hidden="true">
                <span /><span /><span /><span /><span />
              </span>
            ) : phase === 'listening' ? (
              <Mic size={40} color="#ffffff" />
            ) : phase === 'paused' ? (
              <MicOff size={36} color="#e2e8f0" />
            ) : null}
          </span>
        </button>

        <div className="voice-status-text">
          <h2 className="voice-status-title">{statusMeta.title}</h2>
          <p className="voice-status-sub">{statusMeta.sub}</p>
        </div>

        {voiceError && (
          <div className="voice-error-chip">
            <div>{voiceError}</div>
            {lastPromptRef.current && (
              <button
                type="button"
                className="voice-retry-btn"
                onClick={() => dispatchVoiceTurn(lastPromptRef.current)}
              >
                Retry Last Question
              </button>
            )}
          </div>
        )}

        {liveTranscript && phase === 'listening' && (
          <div className="voice-caption-draft">&ldquo;{liveTranscript}&rdquo;</div>
        )}

        {showCaptions && turns.length > 0 && (
          <div className="voice-captions-box">
            {turns.map((turn) => {
              const displayText = turn.role === 'ai' ? formatVoiceCaption(turn.text) : turn.text;
              return (
                <div key={turn.id} className={`voice-caption-turn ${turn.role}`}>
                  <strong>{turn.role === 'user' ? 'You' : 'EngiBot'}</strong>
                  <span>{displayText || (turn.role === 'ai' ? '...' : '')}</span>
                </div>
              );
            })}
            <div ref={captionsEndRef} />
          </div>
        )}
      </div>

      {showManualInput && (
        <form className="voice-manual-bar" onSubmit={handleManualSubmit}>
          <input
            type="text"
            className="voice-manual-input"
            placeholder="Type to continue voice conversation..."
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
          />
          <button
            type="submit"
            className="voice-ctrl-btn active"
            disabled={!manualText.trim()}
            aria-label="Send message"
          >
            <Send size={18} />
          </button>
        </form>
      )}

      <div className="voice-bottom-bar">
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={`voice-ctrl-btn ${isMutedOutput ? 'active' : ''}`}
            onClick={() => {
              const next = !isMutedOutput;
              setIsMutedOutput(next);
              if (next) stopSpeechOutput();
            }}
            aria-label={isMutedOutput ? 'Unmute EngiBot voice' : 'Mute EngiBot voice'}
            title={isMutedOutput ? 'Unmute voice reply' : 'Mute voice reply'}
          >
            {isMutedOutput ? <VolumeX size={19} /> : <Volume2 size={19} />}
          </button>
          <button
            type="button"
            className={`voice-ctrl-btn ${showManualInput ? 'active' : ''}`}
            onClick={() => setShowManualInput((v) => !v)}
            aria-label="Toggle keyboard input"
            title="Type instead of speaking"
          >
            <Keyboard size={19} />
          </button>
          <button
            type="button"
            className={`voice-ctrl-btn ${showCaptions ? 'active' : ''}`}
            onClick={() => setShowCaptions((v) => !v)}
            aria-label="Toggle live captions"
            title="Show or hide live captions"
          >
            <AudioLines size={19} />
          </button>
        </div>

        {phase === 'speaking' || phase === 'thinking' ? (
          <button type="button" className="voice-primary-pill interrupt" onClick={handleOrbClick}>
            <Square size={15} fill="currentColor" />
            <span>{phase === 'thinking' ? 'Stop' : 'Interrupt'}</span>
          </button>
        ) : phase === 'listening' ? (
          <button type="button" className="voice-primary-pill listening" onClick={handleOrbClick}>
            {liveTranscript.trim() ? <Send size={16} /> : <MicOff size={16} />}
            <span>{liveTranscript.trim() ? 'Send Now' : 'Mute Mic'}</span>
          </button>
        ) : (
          <button type="button" className="voice-primary-pill" onClick={() => startListeningTurn(false)}>
            <Mic size={16} />
            <span>Speak</span>
          </button>
        )}

        <button
          type="button"
          className="voice-hangup-btn"
          onClick={handleHangUp}
          aria-label="End voice conversation"
          title="End voice call"
        >
          <PhoneOff size={20} />
        </button>
      </div>
    </div>
  );
}
