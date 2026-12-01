'use strict';
/**
 * bd-0kkp3i (queue #338, operator 1 Dec) — Education and Tarjuma-tul-Quran for Grades 11-12: the names, the scope and the
 * promise that NO book is implied. Names are FBISE's HSSC scheme (see bot/shared/config/no-book-subjects.js for the source).
 */
const fs = require('fs');
const path = require('path');
const NoBook = require('../../bot/shared/config/no-book-subjects');
const O = require('../../bot/shared/services/coaching/frameworks/obs612');
const { SUBJECT_LABELS } = require('../../bot/shared/services/observe/obs612/strings');
const V = require('../../dashboard/services/subject-vocabulary.service');
const UX = require('../../bot/shared/config/ux-strings');
const cp = (s) => [...String(s)].length;

describe('the two subjects, as FBISE names them', () => {
  test('exact names, both languages, grades 11-12 only', () => {
    expect(NoBook.NO_BOOK_SUBJECTS.map((s) => [s.key, s.en, s.grades])).toEqual([
      ['education', 'Education', [11, 12]],
      ['tarjuma_tul_quran', 'Tarjuma-tul-Quran', [11, 12]],
    ]);
    expect(NoBook.nameOf('education', 'ur')).toBe('تعلیم');
    expect(NoBook.nameOf('tarjuma_tul_quran', 'ur')).toBe('ترجمۃ القرآن');
    expect(NoBook.nameOf('maths')).toBeNull();
    expect(NoBook.byGrade()).toEqual({ 11: ['education', 'tarjuma_tul_quran'], 12: ['education', 'tarjuma_tul_quran'] });
  });

  test('every picker subject has a label in both languages that fits a list row (24) and a Flow option (30)', () => {
    for (const lang of ['en', 'ur']) {
      for (const s of O.SUBJECTS) {
        expect(SUBJECT_LABELS[lang][s.key]).toBeTruthy();
        expect(cp(SUBJECT_LABELS[lang][s.key])).toBeLessThanOrEqual(24);
      }
    }
  });
});

describe('Digital Coaching: the name reads as a subject, in her language, and has no book', () => {
  test('subjectKey folds every spelling to one key; subjectName gives the exact name', () => {
    for (const raw of ['Education', 'education', 'تعلیم']) expect(V.subjectKey(raw)).toBe('education');
    for (const raw of ['Tarjuma-tul-Quran', 'tarjuma tul quran', 'tarjuma_tul_quran', 'ترجمۃ القرآن']) expect(V.subjectKey(raw)).toBe('tarjuma_tul_quran');
    expect(V.subjectName('education', 'en')).toBe('Education');
    expect(V.subjectName('tarjuma_tul_quran', 'en')).toBe('Tarjuma-tul-Quran');
    expect(V.subjectName('education', 'ur')).toBe('تعلیم');
    expect(V.subjectName('tarjuma_tul_quran', 'ur')).toBe('ترجمۃ القرآن');
  });

  test('NO BOOK: no lesson-plan or assessment catalogue entry matches them (the picker draws such a pair as unavailable)', () => {
    const lp612 = [{ key: 'physics', name: 'Physics' }, { key: 'islamiat', name: 'Islamiat' }, { key: 'x', name: 'Health & Physical Education' }];
    expect(V.matchCatalogue('education', lp612)).toBeNull();
    expect(V.matchCatalogue('tarjuma_tul_quran', lp612)).toBeNull();
  });

  test('"Islamic Education" is still Islamiat-shaped, never Education', () => {
    expect(V.subjectKey('Islamic Education')).not.toBe('education');
  });
});

describe('nothing that lists books or classes reads them', () => {
  test('the class catalogue (SUBJECT_LABELS) and the exam generator are untouched', () => {
    expect(Object.keys(UX.SUBJECT_LABELS).sort()).toEqual(['english', 'general_knowledge', 'maths', 'science', 'social_studies', 'urdu']);
    const { SUBJECTS_11_12 } = (() => { try { return require('../../bot/shared/services/assessment/subject-config/11_12'); } catch (_) { return {}; } })();
    const cfg = JSON.stringify(SUBJECTS_11_12 || fs.readFileSync(path.join(__dirname, '../../bot/shared/services/assessment/subject-config/11_12.js'), 'utf8'));
    expect(cfg).not.toMatch(/tarjuma_tul_quran/);
  });

  test('the modules that list books, lesson plans and papers never read the file', () => {
    const root = path.join(__dirname, '..', '..');
    for (const f of [
      'bot/shared/services/lp612-browse.service.js', 'bot/shared/services/lp-v8-browse.service.js',
      'bot/shared/services/gb-k5-browse.service.js', 'bot/shared/services/assessment/assessment-browse.service.js',
      'bot/shared/services/assessment/assessment-vocabulary.js', 'dashboard/services/lp612.service.js',
      'dashboard/services/lp-catalogue.service.js', 'bot/shared/config/lp612-subject-order.js',
    ]) {
      expect(fs.readFileSync(path.join(root, f), 'utf8')).not.toMatch(/no-book-subjects/);
    }
  });
});
