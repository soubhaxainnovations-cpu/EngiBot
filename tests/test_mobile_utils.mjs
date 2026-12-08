import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildWebHandoffUrl,
  callGoogleGemmaDirect,
  classifyApiKeyProvider,
  formatLatexToUnicode,
  getAuthHeaders,
  isGemmaRegionNotice,
  isGoogleClientKey,
  isSafeExternalUrl,
  parseDeepLinkUrl,
  parseIntArray,
  parseNumberField,
  streamChatViaXHR,
} from '../mobile/src/utils/formatters.js';

test('parseNumberField parses decimals and validates positivity rules', () => {
  assert.equal(parseNumberField('0.85', 'Power Factor'), 0.85);
  assert.equal(parseNumberField(' 42.5 ', 'Span'), 42.5);
  assert.equal(parseNumberField('0', 'Offset', { allowZero: true }), 0);
  assert.equal(parseNumberField('-15', 'Temp', { allowNegative: true }), -15);
  assert.throws(() => parseNumberField('', 'Span'), /valid number/i);
  assert.throws(() => parseNumberField('0', 'Span'), /greater than zero/i);
  assert.throws(() => parseNumberField('-4', 'Span'), /cannot be negative/i);
});

test('parseIntArray converts comma-separated values to bounded int list', () => {
  assert.deepEqual(parseIntArray('64, 34, 25, 12'), [64, 34, 25, 12]);
  assert.deepEqual(parseIntArray('10 20 30').length, 3);
  assert.equal(parseIntArray('1,2,3,4,5,6,7,8,9,10,11,12,13,14').length, 12);
  assert.throws(() => parseIntArray('42'), /at least 2/i);
});

test('formatLatexToUnicode renders readable math notation', () => {
  assert.equal(formatLatexToUnicode('\\frac{F}{A}'), '(F)/(A)');
  assert.equal(formatLatexToUnicode('\\sigma = \\frac{M y}{I}'), 'σ = (M y)/(I)');
  assert.equal(formatLatexToUnicode('x^2 + y^{12} \\ge \\sqrt{z}'), 'x² + y¹² ≥ √(z)');
});

test('getAuthHeaders builds Bearer token only when present', () => {
  assert.deepEqual(getAuthHeaders({ id: 1, token: 'abc.123' }), { Authorization: 'Bearer abc.123' });
  assert.deepEqual(getAuthHeaders({ id: 1 }), {});
  assert.deepEqual(getAuthHeaders(null), {});
});

test('streamChatViaXHR parses split SSE chunks incrementally and signals 404 fallback', async () => {
  const OriginalXHR = globalThis.XMLHttpRequest;
  const instances = [];

  class MockXHR {
    constructor() {
      this.headers = {};
      this.status = 200;
      this.responseText = '';
      this.aborted = false;
      instances.push(this);
    }
    open(method, url) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(k, v) {
      this.headers[k] = v;
    }
    send(body) {
      this.sentBody = body;
    }
    abort() {
      this.aborted = true;
      if (this.onabort) this.onabort();
    }
  }

  globalThis.XMLHttpRequest = MockXHR;
  try {
    const metas = [];
    const deltas = [];
    const dones = [];

    const req = streamChatViaXHR('https://example.test/api/chat/stream', {
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hi' }),
      onMeta: (ev) => metas.push(ev),
      onDelta: (chunk) => deltas.push(chunk),
      onDone: (ev) => dones.push(ev),
    });

    const xhr = instances[0];
    assert.equal(xhr.method, 'POST');
    assert.equal(xhr.headers.Authorization, 'Bearer tok');

    // Deliver meta + partial delta split across two progress notifications
    xhr.responseText =
      'data: {"type":"meta","conversation_id":42}\n\n' +
      'data: {"type":"delta","content":"Hello ';
    xhr.onprogress();
    assert.deepEqual(metas, [{ type: 'meta', conversation_id: 42 }]);
    assert.deepEqual(deltas, []);

    xhr.responseText += 'world"}\n\ndata: {"type":"delta","content":"!"}\n\n';
    xhr.onprogress();
    assert.deepEqual(deltas, ['Hello world', '!']);

    xhr.responseText += 'data: {"type":"done","response":"Hello world!","model_used":"Groq"}\n\n';
    xhr.onload();

    const result = await req.promise;
    assert.deepEqual(result, { aborted: false });
    assert.deepEqual(dones, [{ type: 'done', response: 'Hello world!', model_used: 'Groq' }]);

    // Verify 404 triggers onFallbackNeeded and isStreamUnsupported error
    let fallbackTriggered = false;
    const req404 = streamChatViaXHR('https://example.test/api/chat/stream', {
      onFallbackNeeded: () => { fallbackTriggered = true; },
    });
    const xhr404 = instances[1];
    xhr404.status = 404;
    xhr404.onload();
    await assert.rejects(
      () => req404.promise,
      (err) => err.isStreamUnsupported === true
    );
    assert.equal(fallbackTriggered, true);

    // Verify abort resolves cleanly
    const reqAbort = streamChatViaXHR('https://example.test/api/chat/stream', {});
    reqAbort.abort();
    assert.deepEqual(await reqAbort.promise, { aborted: true });
  } finally {
    globalThis.XMLHttpRequest = OriginalXHR;
  }
});

test('parseDeepLinkUrl, buildWebHandoffUrl, and isSafeExternalUrl validate Web <-> Mobile security', () => {
  assert.deepEqual(
    parseDeepLinkUrl('engibot://open?handoff=handoff_tok_123456&conv=42'),
    { action: 'open', handoffCode: 'handoff_tok_123456', conversationId: 42 }
  );
  assert.deepEqual(
    parseDeepLinkUrl('engibot://open?handoff=bad<script>'),
    { action: 'open', handoffCode: '', conversationId: null }
  );
  assert.equal(parseDeepLinkUrl('https://engibot.pages.dev/?handoff=bad<script>'), null);
  assert.deepEqual(
    parseDeepLinkUrl('https://engibot.pages.dev/chat/99'),
    { action: 'chat', handoffCode: '', conversationId: 99 }
  );
  assert.equal(parseDeepLinkUrl('exp://192.168.1.35:8081'), null);

  assert.equal(isSafeExternalUrl('https://engibot.pages.dev'), true);
  assert.equal(isSafeExternalUrl('engibot://open?handoff=123456789012'), true);
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalUrl('data:text/html,<script>'), false);

  assert.equal(
    buildWebHandoffUrl('https://engibot.pages.dev/', { handoffCode: 'tok123456789012', conversationId: 42 }),
    'https://engibot.pages.dev/?handoff=tok123456789012&conv=42'
  );
  assert.equal(
    buildWebHandoffUrl('https://engibot.pages.dev'),
    'https://engibot.pages.dev/'
  );
});

test('isGoogleClientKey, isGemmaRegionNotice, and callGoogleGemmaDirect handle AQ/AIza direct fallback', async () => {
  assert.equal(classifyApiKeyProvider('1234567').valid, false);
  assert.equal(classifyApiKeyProvider('hf_TestToken1234567890').id, 'hf');
  assert.equal(classifyApiKeyProvider('nvapi-TestToken1234567890').id, 'nvidia');
  assert.equal(classifyApiKeyProvider('AQ.Ab8RN6TestKey1234567890').id, 'google');
  assert.equal(classifyApiKeyProvider('sk-or-v1-TestKey1234567890').id, 'openrouter');
  assert.equal(isGoogleClientKey('AQ.Ab8RN6TestKey1234567890'), true);
  assert.equal(isGoogleClientKey('AIzaTestKey123456789012345'), true);
  assert.equal(isGoogleClientKey('sk-or-abc'), false);
  assert.equal(
    isGemmaRegionNotice({ model_used: 'Notice (Google Gemma 4 Edge Core)', response: 'User location is not supported' }),
    true
  );
  assert.equal(isGemmaRegionNotice({ model_used: 'Gemma 4 31B (Edge Core)', response: 'Normal answer' }), false);

  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, headers: opts.headers, body: JSON.parse(opts.body) });
    if (url.includes('gemma-4-')) {
      return { ok: false, status: 503 };
    }
    return {
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Direct client Google Edge response' }] } }],
      }),
    };
  };

  const out = await callGoogleGemmaDirect({
    apiKey: 'AQ.Ab8RN6UserKey1234567890',
    prompt: 'State Gauss law',
    discipline: 'eee',
    mode: 'learn',
    fetchImpl: fakeFetch,
  });

  assert.equal(calls.length, 3);
  assert.equal(calls[0].headers['x-goog-api-key'], 'AQ.Ab8RN6UserKey1234567890');
  assert.ok(calls[0].body.contents[0].parts[0].text.includes('[System Instructions]'));
  assert.equal(out.text, 'Direct client Google Edge response');
  assert.equal(out.modelUsed, 'Google Gemini Edge (gemini-flash-lite-latest • Direct)');
});
