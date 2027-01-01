import assert from 'node:assert/strict';
import {
  VOICE_SYSTEM_CONTEXT,
  collectSpeechTranscript,
  extractReadySentences,
  formatTextForSpeech,
  formatVoiceCaption,
  mergeTranscriptWithBase,
  pickPreferredVoice,
  splitSpeechChunks,
} from '../src/shared/voiceAssistant.js';

// 1. VOICE_SYSTEM_CONTEXT exceeds backend's legacy stub threshold so it passes cleanly as [SESSION CONTEXT]
assert.equal(VOICE_SYSTEM_CONTEXT.length > 220, true);
assert.match(VOICE_SYSTEM_CONTEXT, /LIVE VOICE CONVERSATION MODE/);

// 2. Speech normalization cleans code blocks, LaTeX, markdown, and URLs cleanly
const sampleMd =
  '### Bending Stress Formula\n' +
  'Stress is $\\sigma = \\frac{M}{Z}$ and `sigma <= 250 MPa`. See https://example.com\n' +
  '```python\nprint("hello")\n```\n' +
  'Also check $x^2 + y^3$.';
const spoken = formatTextForSpeech(sampleMd);
assert.equal(spoken.includes('```'), false);
assert.equal(spoken.includes('https://'), false);
assert.match(spoken, /Code snippet is shown on your screen/);
assert.match(spoken, /M over Z/);
assert.match(spoken, /less than or equal to/);
assert.match(spoken, /x squared/);
assert.match(spoken, /y cubed/);

// 3. Sentence chunking avoids cutting mid-word and keeps Chrome TTS chunks short
const longText =
  'First sentence explains Ohm law clearly. ' +
  'Second sentence compares series and parallel resistance in detail for practical engineering circuits. ' +
  'Third sentence covers safety limits.';
const chunks = splitSpeechChunks(longText, 95);
assert.equal(chunks.length >= 2, true);
assert.equal(chunks.every((c) => c.length <= 95), true);
assert.equal(chunks.join(' '), longText);

// 4. Streaming sentence extractor waits until sentences terminate and ignores unclosed code fences
const partial1 = 'Series resonance occurs when XL equals XC';
const res1 = extractReadySentences(partial1, 0);
assert.deepEqual(res1.sentences, []);
assert.equal(res1.nextIndex, 0);

const partial2 =
  'Series resonance occurs when XL equals XC. The quality factor determines bandwidth and selectivity. Next';
const res2 = extractReadySentences(partial2, 0);
assert.equal(res2.sentences.length, 2);
assert.equal(res2.sentences[0], 'Series resonance occurs when XL equals XC.');
assert.equal(res2.sentences[1], 'The quality factor determines bandwidth and selectivity.');
assert.equal(partial2.slice(res2.nextIndex).trim(), 'Next');

const unclosedFence = 'First complete sentence is ready.\n```python\nprint(1)';
const res3 = extractReadySentences(unclosedFence, 0);
assert.deepEqual(res3.sentences, []);

// 5. Voice preference picks selected URI or highest-ranked natural English voice
const mockVoices = [
  { name: 'Generic French', lang: 'fr-FR', voiceURI: 'fr-1', localService: true },
  { name: 'English Desktop', lang: 'en-US', voiceURI: 'en-basic', localService: true },
  { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US', voiceURI: 'aria-nat', localService: false },
];
assert.equal(pickPreferredVoice(mockVoices).voiceURI, 'aria-nat');
assert.equal(pickPreferredVoice(mockVoices, 'en-basic').voiceURI, 'en-basic');

// 6. Speech transcript collector never duplicates interim or Android Chrome overlapping final parts
const mockResults = [
  { isFinal: true, 0: { transcript: 'Calculate' } },
  { isFinal: true, 0: { transcript: 'Calculate beam bending' } },
  { isFinal: false, 0: { transcript: 'for SSB' } },
];
const collected = collectSpeechTranscript(mockResults);
assert.equal(collected.finalText, 'Calculate beam bending');
assert.equal(collected.interimText, 'for SSB');
assert.equal(collected.combined, 'Calculate beam bending for SSB');

// Repeated exact final item is skipped
const dupResults = [
  { isFinal: true, 0: { transcript: 'Hello' } },
  { isFinal: true, 0: { transcript: 'Hello' } },
];
assert.equal(collectSpeechTranscript(dupResults).finalText, 'Hello');

// Merging with base preserves existing composer draft cleanly
assert.equal(mergeTranscriptWithBase('Question:', 'explain Ohm law'), 'Question: explain Ohm law');
assert.equal(mergeTranscriptWithBase('Explain Ohm law', 'explain Ohm law'), 'Explain Ohm law');

console.log('ALL VOICE ASSISTANT TESTS PASSED!');

// 7. Voice caption formatter & speech cleaner strip raw markdown/symbol impurities like **, //, \\, ||, *****, ####, --, $
const dirtyMarkdown =
  '### **Stress Analysis**\n' +
  '---\n' +
  '*****\n' +
  '- **Normal Stress:** $\\sigma = \\frac{F}{A}$ -- Force over area\n' +
  '- ### Section Details\n' +
  '1. #### Step Two\n' +
  '**#### Hidden Header** // comment note || parallel bar \\\\ row break\n' +
  'Inline stars * * * and P = V * I with $\\theta$ and $\\pi$\n' +
  '| Metric | Value |\n| :--- | :---: |\n| Safety | 2.0 |\n' +
  'Use C# cleanly; visit https://engibot.pages.dev // end\n' +
  '**Unclosed bold mid-stream';
const cleanCaption = formatVoiceCaption(dirtyMarkdown);
for (const impurity of ['**', '*****', '####', '###', '--', '$', '||', '\\\\', '\\', '*']) {
  assert.equal(cleanCaption.includes(impurity), false, `Caption still contained ${impurity}: ${cleanCaption}`);
}
assert.equal(cleanCaption.includes('// comment'), false);
assert.equal(cleanCaption.includes('// end'), false);
assert.match(cleanCaption, /Stress Analysis/);
assert.match(cleanCaption, /• Normal Stress: σ = F\/A - Force over area/);
assert.match(cleanCaption, /• Section Details/);
assert.match(cleanCaption, /1\. Step Two/);
assert.match(cleanCaption, /Hidden Header comment note parallel bar row break/);
assert.match(cleanCaption, /P = V × I with θ and π/);
assert.match(cleanCaption, /Use C# cleanly; visit https:\/\/engibot\.pages\.dev end/);
assert.match(cleanCaption, /Unclosed bold mid-stream/);

const spokenDirty = formatTextForSpeech(dirtyMarkdown);
for (const impurity of ['**', '*****', '####', '###', '--', '$', '||', '|', '\\\\', '\\', '//', '*', 'https://']) {
  assert.equal(spokenDirty.includes(impurity), false, `Speech still contained ${impurity}: ${spokenDirty}`);
}
assert.match(spokenDirty, /F over A/);
assert.match(spokenDirty, /sigma/);
assert.match(spokenDirty, /theta/);
assert.match(spokenDirty, /pi/);

console.log('VOICE CAPTION IMPURITY TESTS PASSED!');
