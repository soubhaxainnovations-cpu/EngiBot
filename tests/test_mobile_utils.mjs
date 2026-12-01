import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatLatexToUnicode,
  getAuthHeaders,
  parseIntArray,
  parseNumberField,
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
