'use strict';
const R = require('../../shared/services/observe/observe-coach-rubric-v10');
const J = require('../../shared/services/observe/debrief-judge-v10/judge');

const TRANSCRIPT = 'Speaker 1: آپ نے بچوں کو جوڑیوں میں کام دیا، یہ بہت اچھا تھا۔\nSpeaker 2: میں نے کل پانچ منٹ اضافی دیے تھے۔';
const beh = (verdict, over = {}) => ({ verdict, quote: 'آپ نے بچوں کو جوڑیوں میں کام دیا', time: '00:10', reason: 'r', confidence: 'high', ...over });
function reply(over = {}) {
  const b = {};
  for (const k of R.KEYS) b[k] = beh('pass');
  b.reviewed_last_step = beh('not_applicable', { quote: null });
  b.moves_not_teacher = beh('pass', { quote: null });
  return { speakers: { coach_label: 'Speaker 1' }, behaviours: { ...b, ...(over.behaviours || {}) }, disparaged_teacher: { value: false, quote: null }, lp_check: {}, crm_block: { discussed: true, respect_kept: true, quote: 'x' }, wins: ['w'], praise_line: 'You praised the pair work.', concern: null, one_question: 'q?', ...over, behaviours: { ...b, ...(over.behaviours || {}) } };
}

describe('quote check', () => {
  test('finds a verbatim quote, ignores punctuation and diacritics, accepts an elided one', () => {
    expect(J.quoteInTranscript('آپ نے بچوں کو جوڑیوں میں کام دیا', TRANSCRIPT)).toBe(true);
    expect(J.quoteInTranscript('آپ نے، بچوں کو جوڑیوں میں … بہت اچھا تھا', TRANSCRIPT)).toBe(true);
    expect(J.quoteInTranscript('آپ نے بورڈ پر مثال لکھی تھی اور پھر سوال پوچھا', TRANSCRIPT)).toBe(false);
    expect(J.quoteInTranscript('', TRANSCRIPT)).toBe(false);
  });
});

describe('check', () => {
  test('keeps a pass whose quote is in the transcript; moves_not_teacher passes with no quote', () => {
    const j = J.check(reply(), { transcript: TRANSCRIPT });
    expect(j.behaviours.specific_praise.verdict).toBe('pass');
    expect(j.behaviours.moves_not_teacher.verdict).toBe('pass');
    expect(j.behaviours.reviewed_last_step.verdict).toBe('not_applicable');
  });
  test('her rule 5: a pass with no quote, or a quote not in the transcript, becomes a miss and says so', () => {
    const j = J.check(reply({ behaviours: { specific_praise: beh('pass', { quote: '' }), anchored_in_real_moment: beh('pass', { quote: 'یہ جملہ ریکارڈنگ میں کہیں نہیں ہے بالکل بھی' }) } }), { transcript: TRANSCRIPT });
    expect(j.behaviours.specific_praise).toMatchObject({ verdict: 'miss', downgraded: 'no_quote', downgraded_from: 'pass' });
    expect(j.behaviours.anchored_in_real_moment).toMatchObject({ verdict: 'miss', downgraded: 'quote_not_found' });
  });
  test('a miss is never touched by the quote check', () => {
    const j = J.check(reply({ behaviours: { prepared_next_step: beh('miss', { quote: null }) } }), { transcript: TRANSCRIPT });
    expect(j.behaviours.prepared_next_step.verdict).toBe('miss');
    expect(j.behaviours.prepared_next_step.downgraded).toBeUndefined();
  });
  test('a verdict the definition does not allow, or a missing behaviour, throws', () => {
    expect(() => J.check(reply({ behaviours: { specific_praise: beh('not_applicable') } }), { transcript: TRANSCRIPT })).toThrow(/not allowed/);
    expect(() => J.check(reply({ behaviours: { moves_not_teacher: beh('not_shown') } }), { transcript: TRANSCRIPT })).toThrow(/not allowed/);
    const r = reply(); delete r.behaviours.question_before_advice;
    expect(() => J.check(r, { transcript: TRANSCRIPT })).toThrow(/question_before_advice missing/);
    expect(() => J.check(null, { transcript: TRANSCRIPT })).toThrow();
  });
  test('not_shown is allowed for the four one-way behaviours', () => {
    const j = J.check(reply({ behaviours: { teacher_own_step: beh('not_shown', { quote: null }) } }), { transcript: TRANSCRIPT });
    expect(j.behaviours.teacher_own_step.verdict).toBe('not_shown');
  });
});

describe('toFeedback', () => {
  const fbOf = (r) => J.toFeedback(J.check(r, { transcript: TRANSCRIPT }), { transcript: TRANSCRIPT, model: 'm', previousStep: null });
  test('a normal debrief: stamped v10, stored booleans, did lines are the coach’s own quotes, a focus from a counted miss', () => {
    const fb = fbOf(reply({ behaviours: { teacher_own_step: beh('miss', { quote: null }) } }));
    expect(fb.rubric_version).toBe(10);
    expect(R.isV10(fb)).toBe(true);
    expect(fb.judge10.prompt_sha256).toBe(J.PROMPT_SHA256);
    expect(fb.rubric.specific_praise).toBe(true);
    expect(fb.rubric.teacher_own_step).toBe(false);
    expect('reviewed_last_step' in fb.rubric).toBe(false);
    expect(fb.did.specific_praise).toMatch(/^“آپ نے/);
    expect(fb.focus).toBe('teacher_own_step');
    expect(fb.praise_line).toBe('You praised the pair work.');
    expect(fb.concern).toBeNull();
    expect(fb.wins).toEqual([]);
  });
  test('harm path: moves_not_teacher missed -> no praise, a concern, no focus', () => {
    const fb = fbOf(reply({ behaviours: { moves_not_teacher: beh('miss', { quote: 'آپ سست ہیں' }) }, concern: 'You called her lazy.' }));
    expect(fb.praise_line).toBeNull();
    expect(fb.wins).toEqual([]);
    expect(fb.concern.what_happened).toBe('You called her lazy.');
    expect(fb.focus).toBeNull();
    expect(fb.rubric.disparaged_teacher).toBe(false);
    expect(fb.rubric.moves_not_teacher).toBe(false);
  });
  test('harm path with the gate tripped and no concern written: the quote is what happened', () => {
    const fb = fbOf(reply({ disparaged_teacher: { value: true, quote: 'آپ کو پڑھانا نہیں آتا' } }));
    expect(fb.concern.what_happened).toBe('آپ کو پڑھانا نہیں آتا');
    expect(fb.praise_line).toBeNull();
    expect(fb.rubric.disparaged_teacher).toBe(true);
  });
  test('a praise line carrying a score the coach did not say is dropped', () => {
    expect(fbOf(reply({ praise_line: 'You scored 80% today' })).praise_line).toBeNull();
  });
});

describe('judge', () => {
  test('calls the model on observeDebrief with keepScript and 8000 tokens, returns the feedback', async () => {
    const completeJson = jest.fn().mockResolvedValue({ result: reply(), finishReason: 'stop', usage: {} });
    const fb = await J.judge({ transcript: TRANSCRIPT, completeJson });
    const [prompt, opts] = completeJson.mock.calls[0];
    expect(prompt).toContain('PREVIOUS_STEP: none');
    expect(opts).toMatchObject({ job: 'coaching.observeDebrief', keepScript: true, maxTokens: 8000 });
    expect(R.isV10(fb)).toBe(true);
  });
  test('a truncated reply or a bad shape throws (the caller keeps the eight-behaviour judge)', async () => {
    await expect(J.judge({ transcript: TRANSCRIPT, completeJson: jest.fn().mockResolvedValue({ result: reply(), finishReason: 'length' }) })).rejects.toThrow(/truncated/);
    await expect(J.judge({ transcript: TRANSCRIPT, completeJson: jest.fn().mockResolvedValue({ result: { behaviours: {} }, finishReason: 'stop' }) })).rejects.toThrow();
  });
});
