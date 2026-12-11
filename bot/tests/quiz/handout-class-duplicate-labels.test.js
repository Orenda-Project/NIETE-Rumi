'use strict';
/**
 * bd-ehz254.38 — "Which class is this quiz for?" was never sent to a teacher who
 * keeps the same grade-section at two schools: both buttons read "2-A", and
 * WhatsApp refuses the whole message (131009 "Duplicate button title"). Prod,
 * 24 Nov–11 Dec: 5 refusals, 3 teachers (IMS(I-V) G-7/3-1 + IMSG (I-VIII) G-7/3-2).
 *
 * Now: clashing labels get the school name; still equal (same school, or the
 * name cut to the same text, or the lookup failed) → numbered. Unique labels
 * are sent exactly as before, with no extra read.
 */
jest.mock('../../shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../shared/services/cache/railway-redis.service', () => ({
  get: jest.fn(), set: jest.fn(), delete: jest.fn(), setNX: jest.fn(),
}));
jest.mock('../../shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn().mockResolvedValue(true),
  sendInteractiveButtons: jest.fn().mockResolvedValue(true),
  sendInteractiveMessage: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));

const supabase = require('../../shared/config/supabase');
const redis = require('../../shared/services/cache/railway-redis.service');
const WhatsAppService = require('../../shared/services/whatsapp.service');
const HandoutClass = require('../../shared/services/quiz/handout-class.service');
const { classTitles } = require('../../shared/services/quiz/handout-class-titles');

const PHONE = '923000000111';
const CTX = { shareCodeId: '11111111-1111-4111-8111-000000000001', quizId: 'q1', userId: 'u1', language: 'en' };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const cp = (s) => [...String(s)].length;
const SCHOOL = { s1: 'IMS(I-V) G-7/3-1', s2: 'IMSG (I-VIII) G-7/3-2', s3: 'IMS(I-V) No.1 E-8' };

let classSchool; let reads; let failSchools;
function fakeFrom(table) {
  const filters = [];
  const run = async () => {
    reads.push(table);
    if (failSchools) return { data: null, error: { message: 'statement timeout' } };
    const ids = (filters.find((f) => f[0] === 'id') || [])[1] || [];
    if (table === 'classes') return { data: ids.filter((i) => classSchool[i]).map((i) => ({ id: i, school_id: classSchool[i] })), error: null };
    if (table === 'schools') return { data: ids.filter((i) => SCHOOL[i]).map((i) => ({ id: i, name: SCHOOL[i] })), error: null };
    return { data: [], error: null };
  };
  const api = {
    select() { return api; },
    in(c, v) { filters.push([c, v]); return api; },
    eq() { return api; },
    then(res, rej) { return run().then(res, rej); },
  };
  return api;
}

beforeEach(() => {
  jest.clearAllMocks();
  classSchool = {}; reads = []; failSchools = false;
  supabase.from.mockImplementation(fakeFrom);
  redis.set.mockResolvedValue(true);
});

const buttonTitles = () => WhatsAppService.sendInteractiveButtons.mock.calls[0][1].buttons.map((b) => b.title);
const rowTitles = () => WhatsAppService.sendInteractiveMessage.mock.calls[0][1].action.sections[0].rows.map((r) => r.title);
const unique = (a) => new Set(a).size === a.length;

describe('the class question with two classes of the same name', () => {
  test('two "2-A" at two schools → buttons carry the school, unique and within 20', async () => {
    classSchool = { [id(1)]: 's1', [id(2)]: 's2' };
    const ok = await HandoutClass.askAfterHandout(PHONE, CTX, [{ id: id(1), label: '2-A' }, { id: id(2), label: '2-A' }]);
    expect(ok).toBe(true);
    const titles = buttonTitles();
    expect(unique(titles)).toBe(true);
    titles.forEach((t) => expect(cp(t)).toBeLessThanOrEqual(20));
    expect(titles[0]).toMatch(/^2-A /);
    expect(titles.slice(0, 2).some((t) => t.includes('IMS(I-V)'))).toBe(true);
    // the confirmation after a tap names the school too
    const asked = redis.set.mock.calls[0][1].classes.map((c) => c.label);
    expect(asked).toEqual(expect.arrayContaining(['2-A IMS(I-V) G-7/3-1', '2-A IMSG (I-VIII) G-7/3-2']));
  });

  test('same name at the SAME school → numbered', async () => {
    classSchool = { [id(1)]: 's1', [id(2)]: 's1' };
    await HandoutClass.askAfterHandout(PHONE, CTX, [{ id: id(1), label: '4-A' }, { id: id(2), label: '4-A' }]);
    const titles = buttonTitles();
    expect(unique(titles)).toBe(true);
    titles.forEach((t) => expect(cp(t)).toBeLessThanOrEqual(20));
  });

  test('the school read fails → still unique (numbered), and the question still goes out', async () => {
    failSchools = true;
    const ok = await HandoutClass.askAfterHandout(PHONE, CTX, [{ id: id(1), label: '2-A' }, { id: id(2), label: '2-A' }]);
    expect(ok).toBe(true);
    expect(unique(buttonTitles())).toBe(true);
  });

  test('a list (3+ classes) with a clash → rows unique and within 24', async () => {
    classSchool = { [id(1)]: 's3', [id(2)]: 's1', [id(3)]: 's1' };
    await HandoutClass.askAfterHandout(PHONE, CTX, [
      { id: id(1), label: '4-A' }, { id: id(2), label: '4-A' }, { id: id(3), label: '5-B' },
    ]);
    const rows = rowTitles();
    expect(unique(rows)).toBe(true);
    rows.forEach((t) => expect(cp(t)).toBeLessThanOrEqual(24));
    expect(rows).toContain('5-B');
  });
});

describe('unique names are untouched', () => {
  test('"4-A" and "4-B" → sent as before, no school read', async () => {
    await HandoutClass.askAfterHandout(PHONE, CTX, [{ id: id(1), label: '4-A' }, { id: id(2), label: '4-B' }]);
    expect(buttonTitles().slice(0, 2)).toEqual(['4-A', '4-B']);
    expect(reads).toEqual([]);
  });

  test('classTitles keeps order and labels when nothing clashes', async () => {
    const out = await classTitles([{ id: id(1), label: '5-A' }, { id: id(2), label: '3-C' }], 20);
    expect(out.map((c) => c.title)).toEqual(['5-A', '3-C']);
    expect(out.map((c) => c.label)).toEqual(['5-A', '3-C']);
  });
});
