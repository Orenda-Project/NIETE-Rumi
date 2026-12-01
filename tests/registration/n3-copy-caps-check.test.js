'use strict';
/**
 * bd-apnnh2.28.2: the "check" wording of "Is this you?" (an account in use is asked about; a Yes goes to a person, so
 * the screen never promises a link). Same limits and direction rules as n3-copy-caps.test.js: measured in code
 * points; heading 80, radio label 30, each option 30, footer 35, body 4096; in Urdu the name and school are isolated
 * with FSI..PDI and the two digits with LRI..PDI; fewer than two digits picks the body with no digits.
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
jest.mock('../../bot/shared/services/cache/railway-redis.service', () => ({ get: jest.fn(), set: jest.fn() }));
jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn() }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({}));
jest.mock('../../bot/shared/services/conversation-state.service', () => ({}));
jest.mock('../../bot/shared/services/reading/passage-generation.service', () => ({}));
jest.mock('../../bot/shared/services/reading/auto-level-orchestrator.service', () => ({}));

const { screenCopy } = require('../../bot/shared/routes/registration-endpoint');
const { UX_STRINGS } = require('../../bot/shared/config/ux-strings');

const cp = (s) => [...String(s)].length;
const FSI = '⁨';
const LRI = '⁦';
const PDI = '⁩';
const LONG = { en: { name: 'Aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', school: 'Bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
  ur: { name: 'عائشہعائشہعائشہعائشہعائشہعائشہ', school: 'سکولسکولسکولسکولسکولسکولسکولسک' } };

test.each(['en', 'ur'])('CK1: the check wording fits its field in %s, with a 30-character name and school', (lang) => {
  const c = screenCopy('IS_THIS_YOU', lang, { ...LONG[lang], last2: '47', check: true });
  expect(cp(c.t_body)).toBeLessThanOrEqual(4096);
  expect(cp(c.t_heading)).toBeLessThanOrEqual(80);
  for (const a of c.answers) expect(cp(a.title)).toBeLessThanOrEqual(30);
});

test('CK2: English: the check wording asks for a link, never promises one', () => {
  const c = screenCopy('IS_THIS_YOU', 'en', { name: 'Ayesha', school: 'IMSG G-9/1', last2: '47', check: true });
  expect(c.t_body).toBe('There’s already an account for Ayesha at IMSG G-9/1, made with a number ending in 47. Is it yours? If it is, I’ll ask for it to be linked to this number.');
  expect(c.t_body).not.toMatch(/I’ll link it/);
});

test('CK3: Urdu: the check wording isolates name and school (FSI..PDI) and the digits (LRI..PDI), and differs only in its last sentence', () => {
  const c = screenCopy('IS_THIS_YOU', 'ur', { name: 'عائشہ', school: 'IMSG G-9/1', last2: '47', check: true });
  expect(c.t_body).toContain(`${FSI}عائشہ${PDI}`);
  expect(c.t_body).toContain(`${FSI}IMSG G-9/1${PDI}`);
  expect(c.t_body).toContain(`${LRI}47${PDI}`);
  const link = UX_STRINGS.regFormItuBody.ur;
  const check = UX_STRINGS.regFormItuBodyCheck.ur;
  const lastSentence = (s) => s.slice(s.lastIndexOf('؟') + 1);
  expect(check.slice(0, check.lastIndexOf('؟'))).toBe(link.slice(0, link.lastIndexOf('؟')));
  expect(lastSentence(check)).not.toBe(lastSentence(link));
  expect(c.t_body).not.toBe(screenCopy('IS_THIS_YOU', 'ur', { name: 'عائشہ', school: 'IMSG G-9/1', last2: '47' }).t_body);
});

test.each([[null], ['7'], ['abc']])('CK4: last2 %p picks the check wording with no digits', (last2) => {
  for (const lang of ['en', 'ur']) {
    const c = screenCopy('IS_THIS_YOU', lang, { name: 'Ayesha', school: 'IMSG Shahzad Town', last2, check: true });
    expect(c.t_body).toBe(screenCopy('IS_THIS_YOU', lang, { name: 'Ayesha', school: 'IMSG Shahzad Town', last2: null, check: true }).t_body);
    expect(c.t_body).not.toMatch(/\d/);
    expect(c.t_body).not.toContain(LRI);
  }
});

test('CK5: without check the wording is exactly today\'s (the link wording)', () => {
  for (const lang of ['en', 'ur']) {
    const today = screenCopy('IS_THIS_YOU', lang, { name: 'Ayesha', school: 'IMSG G-9/1', last2: '47' }).t_body;
    expect(screenCopy('IS_THIS_YOU', lang, { name: 'Ayesha', school: 'IMSG G-9/1', last2: '47', check: false }).t_body).toBe(today);
  }
});

test('CK6: the two new strings exist in both languages, with no em or en dash', () => {
  for (const k of ['regFormItuBodyCheck', 'regFormItuBodyCheckNoDigits']) {
    for (const lang of ['en', 'ur']) {
      expect(typeof (UX_STRINGS[k] && UX_STRINGS[k][lang])).toBe('string');
      expect(UX_STRINGS[k][lang]).not.toMatch(/[–—]/);
    }
  }
});
