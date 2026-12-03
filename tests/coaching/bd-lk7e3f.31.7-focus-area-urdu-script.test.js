/**
 * bd-lk7e3f.31.7 — the Urdu focus area, in Urdu script.
 *
 * gpt-5.4-mini at low effort (this bead's model for coaching.pedagogy) wrote the four focus_area strings outside Urdu on
 * 5 of 9 Urdu lessons offline (v69 A1 round 3, 30 Nov 2026): English words in Latin letters mid-sentence, some titles
 * wholly English. The directive itself asks for that: its fourth sentence keeps pedagogical terms in English, in Latin
 * letters. ONE sentence added right after it, in the Urdu branch only, asks for every word of the four strings in Urdu
 * script. Offline (round 5, 2 Dec 2026, the same 12 lessons and the same request apart from this sentence) the focus
 * area was then in Urdu on 9 of 9 Urdu lessons, no title held a Latin letter, and the scores held (exact indicator
 * agreement 77.8% against round 3's 77.4%).
 *
 * Pinned: the Urdu directive carries the sentence once, right after the English-terms sentence, and is otherwise the
 * directive it was; every other language's directive is byte-identical to before; the scoring request is otherwise this
 * bead's own (gpt-5.4-mini, low effort, 16,000 tokens), and only an Urdu lesson's prompt carries the sentence.
 */
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
jest.mock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
jest.mock('dotenv', () => ({ config: () => ({}) }), { virtual: true });

const GPT5MiniService = require('../../bot/shared/services/gpt5-mini.service');
const fico = require('../../bot/shared/services/coaching/frameworks/fico-framework');
const { getLanguage } = require('../../bot/shared/config/languages');

const SENTENCE = 'In these four strings, spell those English terms in Urdu letters instead (e.g. اوپن اینڈڈ سوالات، سکیفولڈنگ، فونکس، بلوم) and write every other word in Urdu script too, so that the four strings contain no Latin (English-alphabet) letters at all.';
const ENGLISH_TERMS = "Keep pedagogical/technical terms in ENGLISH (Latin letters) inline (e.g. open-ended questions, scaffolding, phonics, Bloom's).";
// The two directives as they were before this change, byte for byte (fico-framework.js focusAreaLangDirective, the same
// text on sandbox 6e0ad7f1a2, staging and main 061a75de21).
const URDU_BEFORE = `FOCUS-AREA LANGUAGE — write the four focus_area strings (title, rationale, try_this_tomorrow, lever_question) in URDU (Nastaliq), warm and natural. Text is right-to-left. Use gender-neutral phrasing (verbal nouns / impersonal constructions), never gendered second-person verb forms. ${ENGLISH_TERMS} Keep "domain" and "indicator" as the EXACT English keys/ids listed above — do NOT translate them.`;
const otherBefore = (name) => `FOCUS-AREA LANGUAGE — write the four focus_area strings (title, rationale, try_this_tomorrow, lever_question) in ${name}. Keep "domain" and "indicator" as the EXACT English keys/ids listed above — do NOT translate them.`;
// the registry's name for a code, read the way the directive reads it (languageName in fico-framework.js)
const nameOf = (code) => { const row = getLanguage(code); return (row && row.languageDescription) || String(code); };

const count = (text, piece) => text.split(piece).length - 1;
const promptFor = (language) => fico.buildAnalysisPrompt('[00:01] Teacher: Good morning, class.', { language, grade: '3', subject: 'maths' }, null, null);
function directiveOf(prompt) {
  const lines = prompt.split('\n').filter((l) => l.startsWith('FOCUS-AREA LANGUAGE'));
  expect(lines).toHaveLength(1);
  return lines[0];
}

describe('bd-lk7e3f.31.7 — the Urdu focus-area directive asks for Urdu script throughout', () => {
  test('the Urdu directive carries the sentence once, right after the English-terms sentence', () => {
    const d = directiveOf(promptFor('ur'));
    expect(count(d, SENTENCE)).toBe(1);
    expect(d).toContain(`${ENGLISH_TERMS} ${SENTENCE} Keep "domain"`);
  });

  test('the whole Urdu prompt carries it once, nowhere else', () => {
    expect(count(promptFor('ur'), SENTENCE)).toBe(1);
  });

  test('with the sentence taken out, the Urdu directive is the directive it was, byte for byte', () => {
    expect(directiveOf(promptFor('ur')).split(` ${SENTENCE}`).join('')).toBe(URDU_BEFORE);
  });

  test.each(['en', 'sw', 'ar', 'pa-PK'])('the %s directive is byte-identical to before and has no sentence', (code) => {
    const p = promptFor(code);
    expect(directiveOf(p)).toBe(otherBefore(nameOf(code)));
    expect(count(p, SENTENCE)).toBe(0);
  });
});

describe('bd-lk7e3f.31.7 — the scoring request is otherwise this bead\'s own', () => {
  const real = GPT5MiniService.openai;
  afterAll(() => { GPT5MiniService.openai = real; });
  const CANNED = JSON.stringify({ executive_summary: 'ok', domains: {} });
  async function requestFor(language) {
    const calls = [];
    GPT5MiniService.openai = { chat: { completions: { create: async (req) => {
      calls.push(req);
      return { choices: [{ message: { content: CANNED }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
    } } } };
    await GPT5MiniService.analyzePedagogy('[00:01] Teacher: Good morning, class.', { language, teacherFirstName: 'Zeba' }, null, fico);
    expect(calls).toHaveLength(1);
    return calls[0];
  }
  const userText = (req) => { const u = req.messages.find((m) => m.role === 'user'); return typeof u.content === 'string' ? u.content : u.content.map((p) => p.text || '').join(''); };

  test.each(['ur', 'en'])('%s: gpt-5.4-mini, low effort, 16,000 tokens, and no other field', async (language) => {
    const req = await requestFor(language);
    expect(Object.keys(req).sort()).toEqual(['job', 'max_completion_tokens', 'messages', 'model', 'reasoning']);
    expect(req.model).toBe('gpt-5.4-mini');
    expect(req.job).toBe('coaching.pedagogy');
    expect(req.max_completion_tokens).toBe(16000);
    expect(req.reasoning).toEqual({ effort: 'low' });
  });

  test('only an Urdu lesson\'s prompt carries the sentence', async () => {
    expect(count(userText(await requestFor('ur')), SENTENCE)).toBe(1);
    expect(count(userText(await requestFor('en')), SENTENCE)).toBe(0);
  });
});
