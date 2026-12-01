'use strict';
/**
 * bd-ilfwxy.4 — «ایک نبی» ("a prophet") is not the Prophet ﷺ.
 *
 * ﷺ belongs to the Prophet Muhammad alone. After an indefinite or
 * quantifying word — «ایک نبی» (a prophet), «کوئی نبی» (no / any prophet),
 * «ہر نبی» (every prophet), «کسی نبی» (some prophet) — «نبی» is the common
 * noun, and demanding ﷺ there asks the author to write something wrong.
 *
 * Production 1 Dec 2026, Islamiyat recording quiz 2c40e9b9 (Urdu run):
 * «… نام ہے جو ایک نبی ہیں۔» and «… ایک نبی کو صرف ایک مرتبہ …» were refused as
 * "prophet mention without ﷺ" on the last attempt and on both salvage passes.
 * Nov 2026 niete-logs: 15 such complaints on 6 quizzes, several of this shape
 * (also «… کے بعد کوئی نبی نہیں آئے گا»).
 *
 * Fixtures are synthetic.
 */
const RM = require('../../bot/shared/services/quiz/religious-marks');

describe('a prophet, not the Prophet', () => {
  test('«ایک نبی» takes no ﷺ', () => {
    expect(RM.checkReligiousMarks('حضرت عیسیٰ علیہ السلام ایک نبی ہیں')).toEqual([]);
  });

  test('«کوئی نبی» takes no ﷺ', () => {
    expect(RM.checkReligiousMarks('حضرت محمد ﷺ کے بعد کوئی نبی نہیں آئے گا')).toEqual([]);
  });

  test('«ہر نبی» and «کسی نبی» take no ﷺ', () => {
    expect(RM.checkReligiousMarks('ہر نبی نے توحید کی دعوت دی')).toEqual([]);
    expect(RM.checkReligiousMarks('کسی نبی کی توہین گناہ ہے')).toEqual([]);
  });

  test('a generic mention does not hide a bare mention of the Prophet later in the same text', () => {
    expect(RM.checkReligiousMarks('ہر نبی نے توحید کی دعوت دی اور نبی کریم نے فرمایا')).toEqual(
      expect.arrayContaining([expect.stringContaining('prophet mention without')]),
    );
  });

  test('REGRESSION — «نبی» on its own, and «پیارے نبی», still demand ﷺ', () => {
    expect(RM.checkReligiousMarks('نبی نے فرمایا')).toEqual(
      expect.arrayContaining([expect.stringContaining('prophet mention without')]),
    );
    expect(RM.checkReligiousMarks('ہمارے پیارے نبی نے فرمایا')).toEqual(
      expect.arrayContaining([expect.stringContaining('prophet mention without')]),
    );
  });

  test('REGRESSION — a title after «ایک» is still the Prophet: «ایک دن نبی کریم» needs ﷺ', () => {
    expect(RM.checkReligiousMarks('ایک دن نبی کریم نے فرمایا')).toEqual(
      expect.arrayContaining([expect.stringContaining('prophet mention without')]),
    );
  });
});
