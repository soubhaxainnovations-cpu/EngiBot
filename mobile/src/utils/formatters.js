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
