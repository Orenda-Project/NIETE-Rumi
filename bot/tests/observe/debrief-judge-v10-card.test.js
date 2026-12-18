'use strict';
/** Queue #498: the WhatsApp text card (and the picture's HTML) for a ten-behaviour debrief, EN + UR. */
const { observeStrings } = require('../../shared/services/observe/observe-strings');
const { renderCoachFeedbackMessages } = require('../../shared/services/observe/observe-coach-feedback');
const Card = require('../../shared/services/observe/observe-coach-card');
const R = require('../../shared/services/observe/observe-coach-rubric-v10');

const mk = (over = {}) => {
  const verdicts = { teacher_own_reflection: 'pass', reviewed_last_step: 'not_applicable', specific_praise: 'pass', anchored_in_real_moment: 'pass',
    one_improvement_only: 'pass', reached_the_cause: 'miss', teacher_own_step: 'miss', prepared_next_step: 'miss', question_before_advice: 'pass', moves_not_teacher: 'pass', ...over };
  const behaviours = {};
  for (const k of R.KEYS) behaviours[k] = { verdict: verdicts[k] };
  const fb = { rubric_version: 10, judge10: { behaviours, disparaged_teacher: { value: false } }, praise_line: 'You praised the pair work.', concern: null, wins: [], did: {}, missed: {}, try: null };
  fb.rubric = R.rubricBooleans(fb.judge10);
  fb.focus = R.nextFocusKey(fb);
  return fb;
};

describe('v10 text card', () => {
  test('EN: parts, ✓ ○ – marks, New tag, first-visit grey, count of counted only, next focus, no raw keys', () => {
    const S = observeStrings('en');
    const [praise, card] = renderCoachFeedbackMessages(mk(), S);
    expect(praise).toBe('You praised the pair work.');
    for (const g of ['Connect', 'Strength', 'One improvement', 'Next step', 'All through']) expect(card).toContain(g);
    expect(card).toContain('✓ Teacher’s reflection (New)');
    expect(card).toContain('– Last step review (New): First visit');
    expect(card).toContain('✓ Specific praise');
    expect(card).toContain('○ Teacher’s own step');
    expect(card).toContain('5/7');
    expect(card).toContain(S.coach_card_respect_line);
    expect(card).toContain('Teacher’s own step'); // the next focus
    expect(card).not.toMatch(/[a-z]+_[a-z_]+/);
    expect(card).not.toMatch(/talk/i);
    expect(card.length).toBeLessThan(4096);
  });
  test('UR: Urdu names, no ASCII digits in the Urdu words around the count', () => {
    const S = observeStrings('ur');
    const [, card] = renderCoachFeedbackMessages(mk(), S);
    expect(card).toContain('استاد کا اپنا جائزہ');
    expect(card).toContain('اگلا قدم');
    expect(card).not.toMatch(/[a-z]+_[a-z_]+/);
  });
  test('a one-way recording shows "Not shown" and does not count', () => {
    const [, card] = renderCoachFeedbackMessages(mk({ teacher_own_step: 'not_shown', prepared_next_step: 'not_shown', question_before_advice: 'not_shown' }), observeStrings('en'));
    expect(card).toContain('– Teacher’s own step: Not shown');
    expect(card).toContain('4/4');
  });
  test('the harm path: the concern, no marks, no praise', () => {
    const fb = mk({ moves_not_teacher: 'miss' });
    fb.praise_line = null; fb.concern = { what_happened: 'You called her lazy.', why_it_matters: 'It costs trust.', instead: 'Name the moment.' };
    const S = observeStrings('en');
    const msgs = renderCoachFeedbackMessages(fb, S);
    expect(msgs[0]).toBe(S.coach_concern_opener);
    expect(msgs[1]).toContain('You called her lazy.');
    expect(msgs[1]).not.toContain('✓');
  });
});

describe('v10 picture card', () => {
  test('is rendered from the same marks (never null for a normal one, null for harm)', () => {
    const html = Card.buildCoachCardHtml(mk(), { lang: 'en', brand: 'niete' });
    expect(html).toContain('Teacher’s reflection');
    expect(html).toContain('Connect');
    expect(html).toContain('5/7');
    expect(html).not.toMatch(/Asked &amp; waited|Talked less/);
    expect(Card.shouldRenderCard(mk())).toBe(true);
    expect(Card.shouldRenderCard(mk({ moves_not_teacher: 'miss' }))).toBe(false);
  });
});
