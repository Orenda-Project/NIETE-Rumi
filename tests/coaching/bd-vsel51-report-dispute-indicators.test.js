'use strict';
/**
 * q377 / bd-vsel51: what a teacher can dispute. v6 reports: the DC's own 11 levelled indicators (never the six
 * combined ones, which carry no DC level); V3 reports: the four sections; a rubric of its own with no teacher
 * report: nothing to pick, only "the whole report".
 */
const ind = require('../../dashboard/services/report-dispute-indicators');
const reasons = require('../../dashboard/services/report-dispute-reasons');

const v6 = (levels) => ({ rubric: 'fico17_v6', levels, scores: { rubric: 'fico17_v6' } });

describe('indicatorsFor: FICO17 v6', () => {
  const a = v6({
    C1: { result: 3, because: 'asked open questions', evidence: '0:42 "how did you work it out?"' },
    C2: { result: 'NA' },
    C4: { result: 1 },
    C3: { result: 2 }, // a combined indicator: no DC level, never offered
    D1: { result: 'IE' },
    F1: { result: '4' },
  });
  test('only DC-set indicators that carry a 1-4 level, in rubric order, with the level she was given', () => {
    const out = ind.indicatorsFor(a, 'en');
    expect(out.rubric).toBe('fico17_v6');
    expect(out.items.map((i) => [i.code, i.given])).toEqual([['C1', 3], ['C4', 1], ['F1', 4]]);
  });
  test('names and level words come in her language (Urdu draft with English fallback)', () => {
    const en = ind.indicatorsFor(a, 'en').items[0];
    const ur = ind.indicatorsFor(a, 'ur').items[0];
    expect(en.name).toBe('Quality of Questions Asked by the Teacher');
    expect(en.givenLabel).toBe('Proficient');
    expect(ur.name).toMatch(/[؀-ۿ]/);
    expect(ur.givenLabel).toMatch(/[؀-ۿ]/);
    expect(en.scale).toBe('level4');
    expect(en.options.map((o) => o.value)).toEqual([1, 2, 3, 4]);
  });
  test('the DC quote for the level is carried so she can point at the same moment', () => {
    expect(ind.indicatorsFor(a, 'en').items[0].evidence).toBe('0:42 "how did you work it out?"');
    expect(ind.indicatorsFor(a, 'en').items[1].evidence).toBeNull();
  });
});

describe('indicatorsFor: V3 and others', () => {
  test('a V3 report offers its assessed sections, higher or lower', () => {
    const a = { scores: {}, domains: {
      lesson_plan_fidelity: { assessed: false },
      high_leverage_practices: { domain_score: 20, domain_max: 40 },
      student_engagement: { domain_score: 9, domain_max: 12 },
    } };
    const out = ind.indicatorsFor(a, 'en');
    expect(out.rubric).toBe('fico');
    expect(out.items.map((i) => [i.code, i.given, i.scale])).toEqual([
      ['high_leverage_practices', '20/40', 'direction'], ['student_engagement', '9/12', 'direction']]);
    expect(out.items[0].options.map((o) => o.value)).toEqual(['higher', 'lower']);
  });
  test('an obs612 / FICO-S visit (no teacher report) and an empty analysis offer nothing', () => {
    expect(ind.indicatorsFor({ rubric: 'fico_s_v1_2' }, 'en').items).toEqual([]);
    expect(ind.indicatorsFor({}, 'en').items).toEqual([]);
    expect(ind.indicatorsFor(null, 'ur').items).toEqual([]);
  });
});

describe('reasons', () => {
  test('known codes only; unknown or empty is null; every reason has en and ur words', () => {
    expect(reasons.cleanReason('missed')).toBe('missed');
    expect(reasons.cleanReason('made-up')).toBeNull();
    expect(reasons.cleanReason(['missed', 'other'])).toBe('missed');
    expect(reasons.cleanReason(undefined)).toBeNull();
    for (const c of reasons.CODES) {
      expect(reasons.REASONS[c].en).toBeTruthy();
      expect(reasons.REASONS[c].ur).toMatch(/[؀-ۿ]/);
    }
  });
});
