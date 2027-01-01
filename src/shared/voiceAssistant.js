export const VOICE_SYSTEM_CONTEXT =
  '[LIVE VOICE CONVERSATION MODE] You are communicating directly with the user in a real-time spoken ChatGPT-style voice call. ' +
  'Respond naturally, warmly, intelligently, and concisely in plain spoken English sentences (typically 2 to 5 clear sentences unless depth is requested). ' +
  'CRITICAL: Output ONLY clean spoken prose. Never output markdown bold asterisks, hashtag headings, pipe bars or ASCII tables, double slashes, backslashes, divider dashes, backticks, HTML tags, or dollar-sign LaTeX syntax. ' +
  'State formulas and physical units naturally in plain speech (for example, sigma equals force divided by area, in Pascals). ' +
  'If code is relevant, explain the core logic clearly aloud without dumping code symbols.';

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
    .replace(/\r\n?/g, '\n')
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/<think>[\s\S]*$/gi, ' ')
    .replace(/<\/?(?:br|hr|p|div)(?:\s[^>]*)?>/gi, '\n')
    .replace(/<\/?(?:span|b|strong|i|em|u|code|pre|sub|sup)(?:\s[^>]*)?>/gi, '')
    // Replace completed or unclosed triple-backtick code fences with clean caption note
    .replace(/```[\s\S]*?(?:```|$)/g, '\n[Code shown in chat]\n')
    // Strip markdown table divider rows (| --- | :---: |) and standalone symbol dividers (*****, ---, ===, ////, \\\\, ####)
    .replace(/^[ \t]*\|?(?:[ \t:]*[-_=]{2,}[ \t:]*\|?)+[ \t]*$/gm, '')
    .replace(/^[ \t]*(?:[-*_=~/\\|#][ \t]*){2,}$/gm, '')
    // Markdown links & images -> display label only
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Remove inline spaced stars (* * *), multi-asterisks (**, *****), underscores, strikethrough, backticks
    .replace(/\*[ \t]*(?:\*[ \t]*)+\*/g, ' ')
    .replace(/\*\*+/g, '')
    .replace(/__+/g, '')
    .replace(/~~+/g, '')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/`/g, '')
    // Strip hash heading impurities (####, ###, ##) anywhere & leading/trailing single # headings while preserving C# / #1
    .replace(/[ \t]*#{2,}[ \t]*/g, ' ')
    .replace(/^([ \t]*(?:[>•-]|\d+[.)])?[ \t]*)#[ \t]+/gm, '$1')
    .replace(/[ \t]+#(?=[ \t]*(?:\n|$))/gm, '')
    // Blockquotes & list bullets
    .replace(/^[ \t]*>+[ \t]*/gm, '')
    .replace(/[ \t]*>{2,}[ \t]*/g, ' ')
    .replace(/^[ \t]*[-*•][ \t]+/gm, '• ')
    .replace(/^•[ \t]+•[ \t]+/gm, '• ')
    // Strip double/multi pipes (||, |||, | |) and clean table column pipes
    .replace(/[ \t]*\|(?:[ \t]*\|)+[ \t]*/g, ' ')
    .replace(/^[ \t]*\|[ \t]*/gm, '')
    .replace(/[ \t]*\|[ \t]*$/gm, '')
    .replace(/[ \t]*\|[ \t]*/g, ' • ')
    // Strip double/repeated forward slashes (//, ///) while preserving http:// and https:// URLs
    .replace(/(https?:\/\/)|([ \t]*\/{2,}[ \t]*)/gi, (_, proto) => proto || ' ')
    // Clean italic pairs (*word*), convert operand * operand to ×, strip stray *
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,!?;:]|$)/g, '$1$2')
    .replace(/([0-9A-Za-z)])[ \t]+\*[ \t]+([0-9A-Za-z(])/g, '$1 × $2')
    .replace(/\*/g, '')
    // Readable Unicode math & full backslash/LaTeX removal (supporting \\ and \ prefixes)
    .replace(/\\+(?:begin|end)\{[^}]*\}/g, '\n')
    .replace(/\\+(?:left|right)(?:[()[\]|.]|\\+\|)?/g, '')
    .replace(/\\+(?:quad|qquad|,|;|:|!)/g, ' ')
    .replace(/\\+(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\+sqrt\{([^{}]+)\}/g, '√($1)')
    .replace(/\\+(?:text|mathrm|mathbf|mathit|mathsf|operatorname|boxed|boldsymbol)\{([^{}]*)\}/g, '$1')
    .replace(/\\+times\b/g, '×')
    .replace(/\\+div\b/g, '÷')
    .replace(/\\+cdot\b/g, '·')
    .replace(/\\+pm\b/g, '±')
    .replace(/\\+approx\b/g, '≈')
    .replace(/\\+neq?\b/g, '≠')
    .replace(/\\+leq?\b/g, '≤')
    .replace(/\\+geq?\b/g, '≥')
    .replace(/\\+(?:rightarrow|to)\b/g, '→')
    .replace(/\\+Rightarrow\b/g, '⇒')
    .replace(/\\+infty\b/g, '∞')
    .replace(/\^\{\\circ\}|\^\\circ|\\+circ\b|\\+degree\b/g, '°')
    .replace(/\\+Sigma\b/g, 'Σ')
    .replace(/\\+sigma\b/g, 'σ')
    .replace(/\\+tau\b/g, 'τ')
    .replace(/\\+Theta\b/g, 'Θ')
    .replace(/\\+theta\b/g, 'θ')
    .replace(/\\+Phi\b/g, 'Φ')
    .replace(/\\+phi\b/g, 'φ')
    .replace(/\\+Pi\b/g, 'Π')
    .replace(/\\+pi\b/g, 'π')
    .replace(/\\+Omega\b/g, 'Ω')
    .replace(/\\+omega\b/g, 'ω')
    .replace(/\\+mu\b/g, 'μ')
    .replace(/\\+Lambda\b/g, 'Λ')
    .replace(/\\+lambda\b/g, 'λ')
    .replace(/\\+eta\b/g, 'η')
    .replace(/\\+rho\b/g, 'ρ')
    .replace(/\\+alpha\b/g, 'α')
    .replace(/\\+beta\b/g, 'β')
    .replace(/\\+gamma\b/g, 'γ')
    .replace(/\\+Gamma\b/g, 'Γ')
    .replace(/\\+Delta\b/g, 'Δ')
    .replace(/\\+delta\b/g, 'δ')
    .replace(/\\+epsilon\b/g, 'ε')
    .replace(/\\+([%&_#{}$])/g, '$1')
    .replace(/\\+[()[\]]/g, '')
    .replace(/[ \t]*\\+(?=[ \t]*(?:\n|$))/gm, '')
    .replace(/[ \t]*\\+[ \t]*/g, ' ')
    // Clean exponents, dollar delimiters, multi-dashes, and stray control chars
    .replace(/\^2\b|\^\{2\}/g, '²')
    .replace(/\^3\b|\^\{3\}/g, '³')
    .replace(/\$\$+/g, '')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\$(?![0-9])/g, '')
    .replace(/[ \t]*--+[ \t]*/g, ' - ')
    .replace(/[\u0080-\u009F\uFFFD]/g, '');

  // Collapse excess horizontal spacing per line & excess blank lines cleanly
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
};

export const formatTextForSpeech = (rawText) => {
  if (!rawText) return '';
  return String(rawText)
    .replace(/\r\n?/g, '\n')
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/<think>[\s\S]*$/gi, ' ')
    .replace(/<\/?(?:br|hr|p|div)(?:\s[^>]*)?>/gi, '. ')
    .replace(/<\/?(?:span|b|strong|i|em|u|code|pre|sub|sup)(?:\s[^>]*)?>/gi, '')
    .replace(/```[\s\S]*?(?:```|$)/g, ' Code snippet is shown on your screen. ')
    .replace(/^[ \t]*\|?(?:[ \t:]*[-_=]{2,}[ \t:]*\|?)+[ \t]*$/gm, ' ')
    .replace(/^[ \t]*(?:[-*_=~/\\|#][ \t]*){2,}$/gm, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/`+/g, '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[ \t]*\/{2,}[ \t]*/g, ' ')
    .replace(/\\+(?:begin|end)\{[^}]*\}/g, ' ')
    .replace(/\\+(?:left|right)(?:[()[\]|.]|\\+\|)?/g, '')
    .replace(/\\+(?:quad|qquad|,|;|:|!)/g, ' ')
    .replace(/\\+(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1 over $2')
    .replace(/\\+sqrt\{([^{}]+)\}/g, 'square root of $1')
    .replace(/\\+(?:text|mathrm|mathbf|mathit|mathsf|operatorname|boxed|boldsymbol)\{([^{}]*)\}/g, '$1')
    .replace(/√\(([^)]+)\)/g, 'square root of $1')
    .replace(/\\+times\b|×/g, ' times ')
    .replace(/\\+div\b|÷/g, ' divided by ')
    .replace(/\\+cdot\b|·/g, ' dot ')
    .replace(/\\+pm\b|±/g, ' plus or minus ')
    .replace(/\\+approx\b|≈/g, ' approximately ')
    .replace(/\\+neq?\b|≠/g, ' not equal to ')
    .replace(/\\+leq?\b|<=/g, ' less than or equal to ')
    .replace(/\\+geq?\b|>=/g, ' greater than or equal to ')
    .replace(/≤/g, ' less than or equal to ')
    .replace(/≥/g, ' greater than or equal to ')
    .replace(/->|=>|→|⇒|\\+(?:rightarrow|to|Rightarrow)\b/g, ' to ')
    .replace(/\^\{\\circ\}|\^\\circ|\\+circ\b|\\+degree\b|°/g, ' degrees ')
    .replace(/\\+sigma\b|σ/gi, ' sigma ')
    .replace(/\\+tau\b|τ/g, ' tau ')
    .replace(/\\+theta\b|θ/gi, ' theta ')
    .replace(/\\+phi\b|φ/gi, ' phi ')
    .replace(/\\+pi\b|π/gi, ' pi ')
    .replace(/\\+Omega\b|Ω/g, ' ohms ')
    .replace(/\\+omega\b|ω/g, ' omega ')
    .replace(/\\+Delta\b|Δ/g, ' delta ')
    .replace(/\\+delta\b|δ/g, ' delta ')
    .replace(/\\+mu\b|μ/g, ' micro ')
    .replace(/\\+lambda\b|λ/gi, ' lambda ')
    .replace(/\\+alpha\b|α/g, ' alpha ')
    .replace(/\\+beta\b|β/g, ' beta ')
    .replace(/\\+gamma\b|γ/gi, ' gamma ')
    .replace(/\\+eta\b|η/g, ' eta ')
    .replace(/\\+rho\b|ρ/g, ' rho ')
    .replace(/\^2\b|\^\{2\}|²/g, ' squared')
    .replace(/\^3\b|\^\{3\}|³/g, ' cubed')
    .replace(/\$\$?([^$\n]+)\$\$?/g, '$1')
    .replace(/\$(?![0-9])/g, '')
    .replace(/[ \t]*--+[ \t]*/g, ', ')
    .replace(/^[ \t]*[-*•][ \t]+/gm, ' ')
    .replace(/[ \t]*\|{2,}[ \t]*/g, ', ')
    .replace(/^[ \t]*\|[ \t]*/gm, ' ')
    .replace(/[ \t]*\|[ \t]*$/gm, ' ')
    .replace(/[ \t]*\|[ \t]*/g, ', ')
    .replace(/[ \t]*#{2,}[ \t]*/g, ' ')
    .replace(/[*#_~>\\{}•]/g, ' ')
    .replace(/[\u0080-\u009F\uFFFD]/g, '')
    .replace(/([.!?])\s*,+/g, '$1')
    .replace(/,\s*,+/g, ',')
    .replace(/^[\s,]+|[\s,]+$/g, '')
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
