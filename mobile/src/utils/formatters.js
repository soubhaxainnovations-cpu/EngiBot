export const getAuthHeaders = (user) => (
  user?.token ? { Authorization: `Bearer ${user.token}` } : {}
);

export async function apiRequest(url, options = {}, timeoutMs = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    const rawText = await res.text();
    let data = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = { rawText };
      }
    }

    if (!res.ok) {
      const detail =
        (data && (data.detail || data.message || data.error)) ||
        (res.status >= 500
          ? `Server error (${res.status}). If using Render cloud, the server may be waking up—please retry.`
          : `Request failed with status ${res.status}`);
      const err = new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeoutErr = new Error('Request timed out. Check your internet connection or switch servers in Server Settings.');
      timeoutErr.isNetworkError = true;
      throw timeoutErr;
    }
    if (
      err.message?.includes('Network request failed') ||
      err.message?.includes('Failed to fetch') ||
      err.message?.includes('NoRouteToHostException')
    ) {
      err.isNetworkError = true;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Incrementally consumes SSE chunks via XMLHttpRequest (works on iOS, Android Hermes, and Web)
 * so responses stream and type live on screen like ChatGPT.
 */
export function streamChatViaXHR(url, { headers = {}, body = '', onMeta, onDelta, onDone, onFallbackNeeded } = {}) {
  const xhr = new XMLHttpRequest();
  let processedIndex = 0;
  let lineBuffer = '';
  let aborted = false;
  let settled = false;
  let resolveAborted = null;

  const parseChunkSlice = (rawSlice) => {
    lineBuffer += rawSlice;
    const parts = lineBuffer.split(/\r?\n\r?\n/);
    lineBuffer = parts.pop() || '';

    for (const block of parts) {
      const lines = block.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr || jsonStr === '[DONE]') continue;
        try {
          const ev = JSON.parse(jsonStr);
          if (ev.type === 'meta' && onMeta) onMeta(ev);
          else if (ev.type === 'delta' && ev.content && onDelta) onDelta(ev.content);
          else if (ev.type === 'done' && onDone) {
            settled = true;
            onDone(ev);
          } else if (ev.type === 'error') {
            throw new Error(ev.detail || 'Streaming error');
          }
        } catch (parseErr) {
          if (parseErr instanceof SyntaxError) continue;
          throw parseErr;
        }
      }
    }
  };

  const promise = new Promise((resolve, reject) => {
    resolveAborted = resolve;
    xhr.open('POST', url, true);
    Object.entries(headers).forEach(([k, v]) => {
      if (v != null) xhr.setRequestHeader(k, String(v));
    });
    xhr.timeout = 90000;

    xhr.onprogress = () => {
      if (aborted) return;
      if (xhr.status >= 400) return;
      const text = xhr.responseText || '';
      if (text.length > processedIndex) {
        const deltaSlice = text.slice(processedIndex);
        processedIndex = text.length;
        try {
          parseChunkSlice(deltaSlice);
        } catch (err) {
          reject(err);
        }
      }
    };

    xhr.onload = () => {
      if (aborted) return resolve({ aborted: true });
      if (xhr.status === 404 || xhr.status === 405) {
        if (onFallbackNeeded) onFallbackNeeded();
        const fbErr = new Error('STREAM_UNSUPPORTED');
        fbErr.isStreamUnsupported = true;
        return reject(fbErr);
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        let detail = `Server error (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          detail = parsed.detail || parsed.message || detail;
        } catch {}
        const err = new Error(detail);
        err.status = xhr.status;
        return reject(err);
      }

      const text = xhr.responseText || '';
      if (text.length > processedIndex) {
        try {
          parseChunkSlice(`${text.slice(processedIndex)}\n\n`);
        } catch (err) {
          return reject(err);
        }
      }
      if (!settled && lineBuffer.trim()) {
        try {
          parseChunkSlice('\n\n');
        } catch (err) {
          return reject(err);
        }
      }
      resolve({ aborted: false });
    };

    xhr.onerror = () => {
      if (aborted) return resolve({ aborted: true });
      const err = new Error('Network request failed');
      err.isNetworkError = true;
      reject(err);
    };

    xhr.ontimeout = () => {
      if (aborted) return resolve({ aborted: true });
      const err = new Error('Request timed out');
      err.isNetworkError = true;
      reject(err);
    };

    xhr.onabort = () => {
      resolve({ aborted: true });
    };

    xhr.send(body);
  });

  return {
    promise,
    abort: () => {
      aborted = true;
      if (resolveAborted) resolveAborted({ aborted: true });
      try {
        xhr.abort();
      } catch {}
    },
  };
}

export function parseNumberField(raw, label, { allowZero = false, allowNegative = false } = {}) {
  const num = Number(String(raw ?? '').trim());
  if (!Number.isFinite(num) || String(raw ?? '').trim() === '') {
    throw new Error(`Please enter a valid number for ${label}.`);
  }
  if (!allowNegative && num < 0) {
    throw new Error(`${label} cannot be negative.`);
  }
  if (!allowZero && num === 0) {
    throw new Error(`${label} must be greater than zero.`);
  }
  return num;
}

export function parseIntArray(raw) {
  const items = String(raw ?? '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Number.parseInt(s, 10))
    .filter((n) => Number.isFinite(n));

  if (items.length < 2) {
    throw new Error('Enter at least 2 comma-separated integers (e.g., 64, 34, 25, 12, 22).');
  }
  return items.slice(0, 12);
}

const GREEK_AND_SYMBOLS = [
  [/\\alpha\b/g, 'α'],
  [/\\beta\b/g, 'β'],
  [/\\gamma\b/g, 'γ'],
  [/\\Gamma\b/g, 'Γ'],
  [/\\delta\b/g, 'δ'],
  [/\\Delta\b/g, 'Δ'],
  [/\\epsilon\b|\\varepsilon\b/g, 'ε'],
  [/\\zeta\b/g, 'ζ'],
  [/\\eta\b/g, 'η'],
  [/\\theta\b|\\vartheta\b/g, 'θ'],
  [/\\Theta\b/g, 'Θ'],
  [/\\lambda\b/g, 'λ'],
  [/\\Lambda\b/g, 'Λ'],
  [/\\mu\b/g, 'μ'],
  [/\\nu\b/g, 'ν'],
  [/\\pi\b/g, 'π'],
  [/\\Pi\b/g, 'Π'],
  [/\\rho\b/g, 'ρ'],
  [/\\sigma\b/g, 'σ'],
  [/\\Sigma\b/g, 'Σ'],
  [/\\tau\b/g, 'τ'],
  [/\\phi\b|\\varphi\b/g, 'φ'],
  [/\\Phi\b/g, 'Φ'],
  [/\\omega\b/g, 'ω'],
  [/\\Omega\b/g, 'Ω'],
  [/\\times\b/g, '×'],
  [/\\cdot\b/g, '·'],
  [/\\div\b/g, '÷'],
  [/\\pm\b/g, '±'],
  [/\\mp\b/g, '∓'],
  [/\\approx\b/g, '≈'],
  [/\\equiv\b/g, '≡'],
  [/\\neq\b|\\ne\b/g, '≠'],
  [/\\leq\b|\\le\b/g, '≤'],
  [/\\geq\b|\\ge\b/g, '≥'],
  [/\\infty\b/g, '∞'],
  [/\\rightarrow\b|\\to\b/g, '→'],
  [/\\leftarrow\b/g, '←'],
  [/\\Rightarrow\b|\\implies\b/g, '⇒'],
  [/\\iff\b/g, '⇔'],
  [/\\degree\b|\^\\circ/g, '°'],
  [/\\partial\b/g, '∂'],
  [/\\nabla\b/g, '∇'],
  [/\\int\b/g, '∫'],
  [/\\sum\b/g, '∑'],
  [/\\prod\b/g, '∏'],
  [/\\propto\b/g, '∝'],
  [/\\in\b/g, '∈'],
  [/\\forall\b/g, '∀'],
  [/\\exists\b/g, '∃'],
];

const SUPERSCRIPTS = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻', '+': '⁺' };
const SUBSCRIPTS = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', 'n': 'ₙ', 'i': 'ᵢ', 'k': 'ₖ' };

export function formatLatexToUnicode(input) {
  let out = String(input || '');
  // Convert nested \frac{a}{b} (2 passes handles simple nested fractions cleanly)
  for (let i = 0; i < 2; i += 1) {
    out = out.replace(/\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)');
  }
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');
  out = out.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]+)\}/g, '$1');
  out = out.replace(/\\left|\\right/g, '');

  for (const [pattern, glyph] of GREEK_AND_SYMBOLS) {
    out = out.replace(pattern, glyph);
  }

  out = out.replace(/\^\{([0-9+-]+)\}/g, (_, chars) => chars.split('').map((c) => SUPERSCRIPTS[c] || c).join(''));
  out = out.replace(/\^([0-9])\b/g, (_, d) => SUPERSCRIPTS[d] || `^${d}`);
  out = out.replace(/_\{([0-9nik]+)\}/g, (_, chars) => chars.split('').map((c) => SUBSCRIPTS[c] || c).join(''));
  out = out.replace(/_([0-9nik])\b/g, (_, d) => SUBSCRIPTS[d] || `_${d}`);
  out = out.replace(/[{}]/g, '');
  return out.replace(/\s{2,}/g, ' ').trim();
}

export function parseDeepLinkUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return null;

  const qIndex = clean.indexOf('?');
  const basePart = qIndex === -1 ? clean : clean.slice(0, qIndex);
  const queryPart = qIndex === -1 ? '' : clean.slice(qIndex + 1).split('#')[0];

  const params = {};
  if (queryPart) {
    for (const pair of queryPart.split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      const rawKey = eq === -1 ? pair : pair.slice(0, eq);
      const rawVal = eq === -1 ? '' : pair.slice(eq + 1);
      try {
        const key = decodeURIComponent(rawKey).trim();
        const val = decodeURIComponent(rawVal).trim();
        if (key) params[key] = val;
      } catch {
        // Skip malformed percent sequences cleanly
      }
    }
  }

  let conversationId = null;
  if (params.conv && /^\d+$/.test(params.conv)) {
    conversationId = Number.parseInt(params.conv, 10);
  }
  const chatPathMatch = basePart.match(/\/chat\/(\d+)(?:\/|$)/i);
  if (conversationId == null && chatPathMatch) {
    conversationId = Number.parseInt(chatPathMatch[1], 10);
  }

  const rawHandoff = params.handoff || '';
  const handoffCode = /^[A-Za-z0-9_-]{12,128}$/.test(rawHandoff) ? rawHandoff : '';
  if (!handoffCode && conversationId == null && !/^engibot:\/\//i.test(clean)) {
    return null;
  }

  const isChatAction = Boolean(chatPathMatch) || /\/open/i.test(basePart) || Boolean(handoffCode);
  return {
    action: chatPathMatch ? 'chat' : (isChatAction ? 'open' : 'launch'),
    handoffCode,
    conversationId,
  };
}

export function isSafeExternalUrl(rawUrl) {
  const val = String(rawUrl || '').trim();
  if (!val) return false;
  return /^(?:https?:|mailto:|engibot:)\/\//i.test(val) || /^mailto:[^@\s]+@[^@\s]+\.[^@\s]+$/i.test(val);
}

export function buildWebHandoffUrl(baseUrl, { handoffCode = '', conversationId = null } = {}) {
  const root = String(baseUrl || 'https://engibot.pages.dev').trim().replace(/\/+$/, '');
  const query = [];
  if (handoffCode) query.push(`handoff=${encodeURIComponent(String(handoffCode).trim())}`);
  if (conversationId != null && Number.isFinite(Number(conversationId))) {
    query.push(`conv=${encodeURIComponent(String(conversationId))}`);
  }
  return query.length > 0 ? `${root}/?${query.join('&')}` : `${root}/`;
}

const DIRECT_GOOGLE_MODELS = [
  { id: 'gemma-4-26b-a4b-it', label: 'Google Gemma 4 Edge (gemma-4-26b-a4b-it • Direct)', timeoutMs: 8500 },
  { id: 'gemma-4-31b-it', label: 'Google Gemma 4 Edge (gemma-4-31b-it • Direct)', timeoutMs: 8500 },
  { id: 'gemini-flash-lite-latest', label: 'Google Gemini Edge (gemini-flash-lite-latest • Direct)', timeoutMs: 14000 },
  { id: 'gemini-3.5-flash-lite', label: 'Google Gemini Edge (gemini-3.5-flash-lite • Direct)', timeoutMs: 14000 },
];

export function classifyApiKeyProvider(key) {
  const clean = String(key || '').trim();
  if (!clean) return { id: 'empty', valid: false, label: '' };
  if (clean.startsWith('hf_') && clean.length >= 16) return { id: 'hf', valid: true, label: 'Hugging Face' };
  if (clean.startsWith('nvapi-') && clean.length >= 16) return { id: 'nvidia', valid: true, label: 'NVIDIA NIM' };
  if ((clean.startsWith('AIza') || clean.startsWith('AQ.')) && clean.length >= 20) {
    return { id: 'google', valid: true, label: 'Google AI (Direct Ready)' };
  }
  if (clean.startsWith('sk-or-') && clean.length >= 20) return { id: 'openrouter', valid: true, label: 'OpenRouter' };
  return { id: 'invalid', valid: false, label: 'Invalid key format' };
}

export function isGoogleClientKey(key) {
  return classifyApiKeyProvider(key).id === 'google';
}

export function isGemmaRegionNotice(payload, text) {
  const used = String(payload?.model_used || '');
  const body = String(payload?.response || text || '').toLowerCase();
  return used.includes('Notice (Google Gemma 4') && (body.includes('user location is not supported') || body.includes('upstream'));
}

export async function callGoogleGemmaDirect({
  apiKey,
  prompt,
  discipline = 'general',
  mode = 'learn',
  history = [],
  signal,
  fetchImpl = fetch,
}) {
  const cleanKey = String(apiKey || '').trim();
  if (!isGoogleClientKey(cleanKey)) return null;

  const sysText = `You are EngiBot (${String(discipline).toUpperCase()}, ${String(mode).toUpperCase()} mode). Deliver ChatGPT-grade engineering explanations with KaTeX math ($...$ / $$...$$), Markdown tables, SI units, and clear step-by-step derivations.`;
  const recent = (history || [])
    .filter((m) => m && m.content && !m.isStreaming && !m.isError)
    .slice(-8)
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: String(m.content) }],
    }));

  for (const m of DIRECT_GOOGLE_MODELS) {
    const isGemma = m.id.includes('gemma');
    const contents = [
      ...recent,
      {
        role: 'user',
        parts: [{ text: isGemma ? `[System Instructions]\n${sysText}\n\n[User Query]\n${prompt}` : String(prompt) }],
      },
    ];
    const body = {
      contents,
      generationConfig: { temperature: 0.25, topP: 0.9, maxOutputTokens: 3072 },
      ...(isGemma ? {} : { systemInstruction: { parts: [{ text: sysText }] } }),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), m.timeoutMs || 12000);
    const onAbort = () => controller.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    try {
      const res = await fetchImpl(
        `https://generativelanguage.googleapis.com/v1beta/models/${m.id}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cleanKey },
          body: JSON.stringify(body),
          signal: controller.signal,
        },
      );
      if (!res.ok) continue;
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts.filter((p) => !p.thought && p.text).map((p) => p.text).join('').trim();
      if (text) {
        return { text, modelUsed: m.label };
      }
    } catch (err) {
      if (signal?.aborted) throw err;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }
  return null;
}
