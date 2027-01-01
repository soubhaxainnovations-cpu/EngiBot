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
  extractReadySentences,
  formatTextForSpeech,
  getSpeechRecognitionConstructor,
  pickPreferredVoice,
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
  const recognitionRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const restartTimerRef = useRef(null);
  const committedDraftRef = useRef('');
  const latestDraftRef = useRef('');
  const lastPromptRef = useRef('');

  const speechQueueRef = useRef([]);
  const isUtteranceActiveRef = useRef(false);
  const streamDoneRef = useRef(false);
  const emittedRawIdxRef = useRef(0);
  const speechGenerationRef = useRef(0);

  const audioCtxRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const rafRef = useRef(null);
  const captionsEndRef = useRef(null);

  const hasSpeechRec = Boolean(getSpeechRecognitionConstructor());

  const setPhaseSynced = (next) => {
    phaseRef.current = next;
    setPhase(next);
  };

  useEffect(() => {
    handsFreeRef.current = handsFree;
  }, [handsFree]);

  useEffect(() => {
    mutedOutputRef.current = isMutedOutput;
  }, [isMutedOutput]);

  useEffect(() => {
    selectedVoiceRef.current = selectedVoiceURI;
  }, [selectedVoiceURI]);

  useEffect(() => {
    speechRateRef.current = speechRate;
  }, [speechRate]);

  // Load browser speech synthesis voices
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

  const stopRecognition = () => {
    stopSilenceTimer();
    stopRestartTimer();
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.abort?.();
        rec.stop?.();
      } catch {
        // ignore stop error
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

  const releaseAudioMonitor = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => {
        try { t.stop(); } catch { /* ignore */ }
      });
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      try { audioCtxRef.current.close(); } catch { /* ignore */ }
      audioCtxRef.current = null;
    }
    setOrbLevel(0);
  };

  const unlockBrowserTTS = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.resume();
    } catch {
      // ignore
    }
  };

  const startAudioVisualizer = async () => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    // Skip dual mic capture on Android/iOS mobile where SpeechRecognition requests exclusive audio hardware
    const ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return;
    if (!navigator.mediaDevices?.getUserMedia || audioCtxRef.current) return;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!isOpenRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      mediaStreamRef.current = stream;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      source.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!isOpenRef.current || !audioCtxRef.current) return;
        analyser.getByteTimeDomainData(buf);
        let sumSq = 0;
        for (let i = 0; i < buf.length; i += 1) {
          const centered = (buf[i] - 128) / 128;
          sumSq += centered * centered;
        }
        const rms = Math.sqrt(sumSq / buf.length);
        setOrbLevel(Math.min(1, rms * 3.8));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Visualizer gracefully degrades to CSS animations when mic permission isn't granted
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
          }, 360);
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
    committedDraftRef.current = '';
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
    streamDoneRef.current = false;

    const handleDelta = (fullTargetText) => {
      if (!isOpenRef.current) return;
      setTurns((prev) => prev.map((t) => (t.id === aiTurnId ? { ...t, text: fullTargetText } : t)));
      const { sentences, nextIndex } = extractReadySentences(fullTargetText, emittedRawIdxRef.current);
      if (nextIndex > emittedRawIdxRef.current) {
        emittedRawIdxRef.current = nextIndex;
      }
      for (const s of sentences) {
        enqueueReadableText(s);
      }
    };

    const handleComplete = (finalContent) => {
      if (!isOpenRef.current) return;
      const finalStr = String(finalContent || '');
      setTurns((prev) => prev.map((t) => (t.id === aiTurnId ? { ...t, text: finalStr } : t)));
      streamDoneRef.current = true;
      const tail = finalStr.slice(emittedRawIdxRef.current);
      emittedRawIdxRef.current = finalStr.length;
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
      systemInstruction: VOICE_SYSTEM_CONTEXT,
      onStreamDelta: handleDelta,
      onStreamComplete: handleComplete,
      onStreamError: handleErr,
    });
  };

  function startListeningTurn() {
    if (!isOpenRef.current) return;
    stopSpeechOutput();
    stopRecognition();
    unlockBrowserTTS();
    setVoiceError('');
    committedDraftRef.current = '';
    latestDraftRef.current = '';
    setLiveTranscript('');

    const SpeechRec = getSpeechRecognitionConstructor();
    if (!SpeechRec) {
      setShowManualInput(true);
      setPhaseSynced('paused');
      setVoiceError('Speech recognition is unavailable in this browser. Type below and EngiBot will reply by voice.');
      return;
    }

    setPhaseSynced('listening');

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = true;
      rec.continuous = true;

      rec.onresult = (event) => {
        if (!isOpenRef.current || phaseRef.current !== 'listening') return;
        let finalized = committedDraftRef.current;
        let interim = '';

        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalized = finalized ? `${finalized.trim()} ${piece.trim()}` : piece.trim();
          } else {
            interim = interim ? `${interim} ${piece}` : piece;
          }
        }
        committedDraftRef.current = finalized;
        const combined = [finalized.trim(), interim.trim()].filter(Boolean).join(' ').trim();
        latestDraftRef.current = combined;
        setLiveTranscript(combined);

        stopSilenceTimer();
        if (combined) {
          silenceTimerRef.current = setTimeout(() => {
            if (isOpenRef.current && phaseRef.current === 'listening' && latestDraftRef.current.trim()) {
              dispatchVoiceTurn(latestDraftRef.current.trim());
            }
          }, 1350);
        }
      };

      rec.onspeechstart = () => {
        setOrbLevel((lvl) => Math.max(lvl, 0.45));
      };

      rec.onerror = (event) => {
        const errCode = event?.error || '';
        if (errCode === 'aborted') return;
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          setVoiceError('Microphone access was blocked. Allow microphone permission or use the keyboard fallback below.');
          setShowManualInput(true);
          setPhaseSynced('paused');
          return;
        }
        if (errCode === 'no-speech' && isOpenRef.current && phaseRef.current === 'listening') {
          return;
        }
        if (errCode === 'audio-capture') {
          setVoiceError('No active microphone detected. Check your mic or type below.');
          setPhaseSynced('paused');
        }
      };

      rec.onend = () => {
        if (!isOpenRef.current || phaseRef.current !== 'listening') return;
        const pending = latestDraftRef.current.trim();
        if (pending) {
          dispatchVoiceTurn(pending);
        } else {
          // Some browsers close recognition cleanly after timeout; resume gently if still listening
          restartTimerRef.current = setTimeout(() => {
            if (isOpenRef.current && phaseRef.current === 'listening' && !recognitionRef.current) {
              startListeningTurn();
            }
          }, 220);
          recognitionRef.current = null;
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setVoiceError('Could not start speech recognition. Tap Talk or type below.');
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
      startAudioVisualizer();
      startListeningTurn();
    } else {
      isOpenRef.current = false;
      stopRecognition();
      stopSpeechOutput();
      releaseAudioMonitor();
    }
    return () => {
      isOpenRef.current = false;
      stopRecognition();
      stopSpeechOutput();
      releaseAudioMonitor();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleOrbClick = () => {
    unlockBrowserTTS();
    if (phase === 'speaking' || phase === 'thinking') {
      // ChatGPT-style instant barge-in / interrupt
      if (phase === 'thinking') {
        onStopGeneration?.();
      }
      startListeningTurn();
    } else if (phase === 'listening') {
      if (liveTranscript.trim()) {
        dispatchVoiceTurn(liveTranscript.trim());
      } else {
        stopRecognition();
        setPhaseSynced('paused');
      }
    } else {
      startListeningTurn();
    }
  };

  const handleHangUp = () => {
    if (phase === 'thinking') {
      onStopGeneration?.();
    }
    stopRecognition();
    stopSpeechOutput();
    releaseAudioMonitor();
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
        : 'EngiBot is listening hands-free',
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
      sub: 'Tap the orb or Start Speaking when ready',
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
            title="Voice persona, speed & hands-free settings"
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
            <label htmlFor="engibot-voice-select">Voice Persona</label>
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
            {turns.map((turn) => (
              <div key={turn.id} className={`voice-caption-turn ${turn.role}`}>
                <strong>{turn.role === 'user' ? 'You' : 'EngiBot'}</strong>
                <span>{turn.text || (turn.role === 'ai' ? '...' : '')}</span>
              </div>
            ))}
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
          <button type="button" className="voice-primary-pill" onClick={startListeningTurn}>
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
