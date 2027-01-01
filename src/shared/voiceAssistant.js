export const VOICE_SYSTEM_CONTEXT =
  '[LIVE VOICE CONVERSATION MODE] You are communicating directly with the user in a real-time spoken ChatGPT-style voice call. ' +
  'Respond naturally, warmly, and concisely in conversational English prose (typically 2 to 5 clear spoken sentences unless the user asks for an in-depth lecture or derivation). ' +
  'Avoid raw ASCII tables, decorative markdown clutter, or long walls of dense symbols; instead pronounce key formulas clearly in plain words (e.g., "sigma equals force divided by area"). ' +
  'If code is essential, explain the core idea aloud briefly and refer to code shown on screen.';

export const getSpeechRecognitionConstructor = () => {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
};

export const resolveRecognitionLanguage = (preferredLang = 'auto') => {
  if (preferredLang && preferredLang !== 'auto') {
    return preferredLang;
  }
  if (typeof Intl !== 'undefined') {
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta') {
        return 'en-IN';
      }
    } catch {
      // ignore Intl errors
    }
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    if (navigator.language.toLowerCase().startsWith('en')) {
      return navigator.language;
    }
  }
  return 'en-US';
};

/**
 * Rebuilds clean non-duplicated final + interim text from a SpeechRecognitionResultList.
 * Handles Android Chrome's repeated final segment bug cleanly.
 */
export const collectSpeechTranscript = (results = []) => {
  const finalParts = [];
  const interimParts = [];
  const len = results?.length || 0;

  for (let i = 0; i < len; i += 1) {
    const res = results[i];
    const piece = String(res?.[0]?.transcript || '').trim();
    if (!piece) continue;

    if (res?.isFinal) {
      const prev = finalParts[finalParts.length - 1] || '';
      const prevLow = prev.toLowerCase();
      const pieceLow = piece.toLowerCase();
      if (prevLow && pieceLow === prevLow) {
        continue;
      }
      if (prevLow && pieceLow.startsWith(prevLow) && pieceLow.length > prevLow.length) {
        // Android Chrome occasionally re-emits accumulated text inside the next final result
        finalParts[finalParts.length - 1] = piece;
      } else {
        finalParts.push(piece);
      }
    } else {
      interimParts.push(piece);
    }
  }

  const finalText = finalParts.join(' ').trim();
  const interimText = interimParts.join(' ').trim();
  const combined = [finalText, interimText].filter(Boolean).join(' ').trim();
  return { finalText, interimText, combined };
};

export const mergeTranscriptWithBase = (baseText = '', segmentText = '') => {
  const base = String(baseText || '').trim();
  const seg = String(segmentText || '').trim();
  if (!base) return seg;
  if (!seg) return base;
  const baseLow = base.toLowerCase();
  const segLow = seg.toLowerCase();
  if (baseLow.endsWith(segLow)) return base;
  return `${base} ${seg}`;
};

export const formatVoiceCaption = (rawText) => {
  if (!rawText) return '';
  let text = String(rawText)
    .replace(/\r\n/g, '\n')
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/<think>[\s\S]*$/gi, ' ')
    // Strip markdown table border rows (| --- | --- |) and horizontal rules (---, ***, ___, ===)
    .replace(/^\s*\|?[\s:=-]*-{2,}[\s|:= -]*$/gm, '')
    .replace(/^\s*[-*_=~]{2,}\s*$/gm, '')
    // Replace completed or unclosed triple-backtick blocks with clean caption note
    .replace(/```[\s\S]*?```/g, '\n[Code shown in chat]\n')
    .replace(/```[\s\S]*$/g, '\n[Code shown in chat]\n')
    // Markdown links & images
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Headings & blockquotes
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/^\s*>\s?/gm, '')
    // List bullet hyphens/stars at start of line -> clean dot bullet
    .replace(/^\s*[-*]\s+/gm, '• ')
    // Remove bold/underline/strikethrough/code markers cleanly (even mid-stream)
    .replace(/\*\*+/g, '')
    .replace(/__+/g, '')
    .replace(/~~+/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/`/g, '')
    // Clean table column pipes on rows
    .replace(/^\s*\|/gm, '')
    .replace(/\|\s*$/gm, '')
    .replace(/\s*\|\s*/g, ' • ')
    // Readable Unicode math & LaTeX cleanup
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\sqrt\{([^{}]+)\}/g, '√($1)')
    .replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/\\times/g, '×')
    .replace(/\\div/g, '÷')
    .replace(/\\cdot/g, '·')
    .replace(/\\pm/g, '±')
    .replace(/\\approx/g, '≈')
    .replace(/\\neq/g, '≠')
    .replace(/\\leq/g, '≤')
    .replace(/\\geq/g, '≥')
    .replace(/\^2\b/g, '²')
    .replace(/\^3\b/g, '³')
    .replace(/\$\$+/g, '')
    .replace(/\\\(|\\\)|\\\[|\\\]/g, '')
    .replace(/\$([^$\n]+)\$/g, '$1')
    // Clean italic single asterisks (*word*) while preserving spaces
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,!?;:]|$)/g, '$1$2')
    .replace(/\*/g, '')
    // Replace multi-dash impurities (-- or ---) cleanly
    .replace(/\s*--+\s*/g, ' - ')
    .replace(/[\u0080-\u009F\uFFFD]/g, '');

  // Collapse excess blank lines cleanly
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
};

export const formatTextForSpeech = (rawText) => {
  if (!rawText) return '';
  return String(rawText)
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/<think>[\s\S]*$/gi, ' ')
    .replace(/^\s*\|?[\s:=-]*-{2,}[\s|:= -]*$/gm, ' ')
    .replace(/```[\s\S]*?```/g, ' Code snippet is shown on your screen. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1 over $2')
    .replace(/\\sqrt\{([^{}]+)\}/g, 'square root of $1')
    .replace(/\\times/g, ' times ')
    .replace(/\\div/g, ' divided by ')
    .replace(/\\cdot/g, ' dot ')
    .replace(/\\pm/g, ' plus or minus ')
    .replace(/\\approx/g, ' approximately ')
    .replace(/\\neq/g, ' not equal to ')
    .replace(/\\leq/g, ' less than or equal to ')
    .replace(/\\geq/g, ' greater than or equal to ')
    .replace(/\^2\b/g, ' squared')
    .replace(/\^3\b/g, ' cubed')
    .replace(/\$\$?([^$]+)\$\$?/g, '$1')
    .replace(/<=/g, ' less than or equal to ')
    .replace(/>=/g, ' greater than or equal to ')
    .replace(/->|=>/g, ' to ')
    .replace(/\s*--+\s*/g, ', ')
    .replace(/[*#_~>\\{}|]/g, ' ')
    .replace(/[\u0080-\u009F\uFFFD]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

export const splitSpeechChunks = (text, maxChunkLen = 210) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const rawSentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks = [];
  let current = '';

  const pushPiece = (piece) => {
    if (!piece) return;
    if (piece.length <= maxChunkLen) {
      chunks.push(piece);
      return;
    }
    const words = piece.split(/\s+/);
    let line = '';
    for (const w of words) {
      if (line && line.length + 1 + w.length > maxChunkLen) {
        chunks.push(line);
        line = w;
      } else {
        line = line ? `${line} ${w}` : w;
      }
    }
    if (line) chunks.push(line);
  };

  for (const s of rawSentences) {
    if (s.length > maxChunkLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushPiece(s);
    } else if (current && current.length + 1 + s.length > maxChunkLen) {
      chunks.push(current);
      current = s;
    } else {
      current = current ? `${current} ${s}` : s;
    }
  }
  if (current) chunks.push(current);
  return chunks;
};

/**
 * Extracts newly finished sentences/paragraphs from growing streamed markdown text
 * without cutting inside unclosed triple-backtick code fences.
 */
export const extractReadySentences = (fullText, emittedIndex = 0) => {
  const src = String(fullText || '');
  if (src.length <= emittedIndex) {
    return { sentences: [], nextIndex: emittedIndex };
  }

  // Do not cut mid-way inside an unclosed ``` code fence
  const fenceMatches = src.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    return { sentences: [], nextIndex: emittedIndex };
  }

  const tail = src.slice(emittedIndex);
  const sentences = [];
  let cursor = 0;
  const boundaryRe = /([.!?](?=\s+|$)|\n{2,})/g;
  let match;

  while ((match = boundaryRe.exec(tail)) !== null) {
    const endPos = match.index + match[0].length;
    const candidate = tail.slice(cursor, endPos).trim();
    if (candidate.length >= 24) {
      sentences.push(candidate);
      cursor = endPos;
    }
  }

  return {
    sentences,
    nextIndex: emittedIndex + cursor,
  };
};

export const pickPreferredVoice = (voices = [], preferredVoiceURI = '') => {
  if (!Array.isArray(voices) || voices.length === 0) return null;
  if (preferredVoiceURI) {
    const exact = voices.find((v) => v.voiceURI === preferredVoiceURI);
    if (exact) return exact;
  }

  const scoreVoice = (v) => {
    const lang = String(v.lang || '').toLowerCase();
    const name = String(v.name || '').toLowerCase();
    let score = 0;
    if (lang.startsWith('en')) score += 50;
    if (lang === 'en-us' || lang === 'en-gb' || lang === 'en-in') score += 10;
    if (name.includes('natural')) score += 40;
    if (name.includes('neural')) score += 35;
    if (name.includes('google')) score += 28;
    if (name.includes('aria') || name.includes('guy') || name.includes('jenny') || name.includes('samantha') || name.includes('daniel')) score += 20;
    if (v.localService === false) score += 8;
    return score;
  };

  return [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || voices[0];
};
