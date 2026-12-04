'use strict';
/**
 * bd-1353.1 (NIETE port of bd-1353, PROJ-025 Phase 0) — the Urdu reflective-questions prompt spoke as a
 * MAN ('کر رہے ہیں') through a female TTS voice, and its example questions
 * addressed the teacher in the masculine ('چاہتے تھے', 'کریں گے').
 *
 * Two rules, both from rumi-voice: Rumi's own voice is female; the teacher is
 * addressed gender-agnostically (teachers are men and women), so the examples
 * use neither masculine nor feminine second-person verb stems.
 */

const { getLanguageConfig } = require('../../bot/shared/config/language-config');

const ur = getLanguageConfig('ur').reflectiveQuestions;
const examples = Object.values(ur.examples).map((q) => q.example).join('\n');

describe('bd-1353 Urdu reflective questions — gender', () => {
  it('the mentor (Rumi) describes herself in the feminine', () => {
    expect(ur.systemPrompt).toContain('کر رہی ہیں');
    expect(ur.systemPrompt).not.toContain('کر رہے ہیں');
  });

  it('tells the model to keep its own voice feminine (مؤنث)', () => {
    expect(ur.systemPrompt).toContain('مؤنث');
  });

  it('tells the model to address the teacher without gendered verbs', () => {
    expect(ur.systemPrompt).toMatch(/صنفی طور پر غیر جانبدار/);
  });

  it('example questions use no masculine second-person forms', () => {
    expect(examples).not.toMatch(/چاہتے تھے|کریں گے|رہے ہیں/);
  });

  it('example questions use no feminine second-person forms either', () => {
    expect(examples).not.toMatch(/چاہتی تھیں|کریں گی|رہی ہیں/);
  });
});
