'use strict';
// queue #492 — TDE teacher messages: the three template calls (focus start, week end, focus close). Pure. Red first.
const { compose, weekFacts, paramsOk } = require('../../bot/shared/services/teacher-development/messages/compose');
const T = require('../../bot/shared/templates/tde-messages.template');

const S1 = { code: 'S1', name_en: 'Children Questioning', name_ur: null };
const teacher = (over = {}) => ({ id: 't1', name: 'Ayesha Khan', phone_number: '923001234567', preferred_language: 'en', ...over });
const JOURNEY = { en: 'First we listen for the questions children ask.', ur: 'پہلے ہم بچوں کے سوالات سنتے ہیں۔' };
const texts = (m) => m.components[0].parameters.map((p) => p.text);

describe('templates are defined once, en_US + ur, with a parameter in every body slot', () => {
  test('three names, versioned, never reused', () => {
    expect(T.NAMES).toEqual(['tde_focus_start_v1', 'tde_week_end_v1', 'tde_focus_close_v1']);
  });
  test.each(Object.entries(T.TEMPLATES))('%s: examples fill every {{n}} in both languages', (_kind, t) => {
    for (const code of ['en_US', 'ur']) {
      const slots = [...new Set((t.bodies[code].match(/\{\{(\d+)\}\}/g) || []))].length;
      expect(slots).toBeGreaterThan(0);
      expect(t.examples[code]).toHaveLength(slots);
      expect([...t.bodies[code]].length).toBeLessThanOrEqual(1024);
    }
  });
  test('a body never starts or ends with a parameter (Meta rule)', () => {
    for (const t of Object.values(T.TEMPLATES)) for (const b of Object.values(t.bodies)) {
      expect(b.startsWith('{{')).toBe(false);
      expect(b.trimEnd().endsWith('}}')).toBe(false);
    }
  });
  test('Urdu bodies carry no gendered verb endings for the reader', () => {
    for (const t of Object.values(T.TEMPLATES)) expect(t.bodies.ur).not.toMatch(/(رہے|رہی|چاہتے|چاہتی|آئے|آئی)\s+(ہیں|ہو|ہے)/);
  });
});

describe('focus start', () => {
  test('English: name, skill name, journey; template + en_US', () => {
    const m = compose({ kind: 'focus_start', teacher: teacher(), facts: { skill: S1, journey: JOURNEY } });
    expect(m.template).toBe('tde_focus_start_v1');
    expect(m.languageCode).toBe('en_US');
    expect(texts(m)).toEqual(['Ayesha', 'Children Questioning', JOURNEY.en]);
  });
  test('Urdu: the Urdu journey; a skill with no Urdu name keeps its English name', () => {
    const m = compose({ kind: 'focus_start', teacher: teacher({ preferred_language: 'ur' }), facts: { skill: S1, journey: JOURNEY } });
    expect(m.languageCode).toBe('ur');
    expect(texts(m)).toEqual(['Ayesha', 'Children Questioning', JOURNEY.ur]);
  });
  test('Urdu uses name_ur when the skill has one', () => {
    const m = compose({ kind: 'focus_start', teacher: teacher({ preferred_language: 'ur' }), facts: { skill: { ...S1, name_ur: 'بچوں سے سوال' }, journey: JOURNEY } });
    expect(texts(m)[1]).toBe('بچوں سے سوال');
  });
  test('no journey text for the language = skip, never a half message', () => {
    expect(compose({ kind: 'focus_start', teacher: teacher(), facts: { skill: S1, journey: null } })).toEqual({ skip: 'no_journey_text' });
    expect(compose({ kind: 'focus_start', teacher: teacher({ preferred_language: 'ur' }), facts: { skill: S1, journey: { en: 'x', ur: '  ' } } })).toEqual({ skip: 'no_journey_text' });
  });
  test('language outside the offer falls to English', () => {
    const m = compose({ kind: 'focus_start', teacher: teacher({ preferred_language: 'sw' }), facts: { skill: S1, journey: JOURNEY } });
    expect(m.language).toBe('en');
  });
  test('no first name = "Teacher" / "استاد"', () => {
    expect(texts(compose({ kind: 'focus_start', teacher: teacher({ name: '' }), facts: { skill: S1, journey: JOURNEY } }))[0]).toBe('Teacher');
    expect(texts(compose({ kind: 'focus_start', teacher: teacher({ name: null, preferred_language: 'ur' }), facts: { skill: S1, journey: JOURNEY } }))[0]).toBe('استاد');
  });
  test('parameters are one line: newlines and runs of spaces are flattened (Meta rejects them)', () => {
    const m = compose({ kind: 'focus_start', teacher: teacher(), facts: { skill: S1, journey: { en: 'Step one.\n\nStep   two.    Done', ur: 'x' } } });
    expect(texts(m)[2]).toBe('Step one. Step two. Done');
    expect(paramsOk(m)).toBe(true);
  });
  test('a journey over 600 characters is skipped, not cut mid-sentence', () => {
    expect(compose({ kind: 'focus_start', teacher: teacher(), facts: { skill: S1, journey: { en: 'a'.repeat(601), ur: 'x' } } })).toEqual({ skip: 'text_too_long' });
  });
});

describe('focus close', () => {
  const base = { skill: S1, outcome: 'cleared', days: 23, reports: 4, next: null };
  test('cleared with a next skill names it, no numbers beyond days/observations', () => {
    const m = compose({ kind: 'focus_close', teacher: teacher(), facts: { ...base, next: { code: 'S2', name_en: 'Wait Time', name_ur: null } } });
    expect(m.template).toBe('tde_focus_close_v1');
    const p = texts(m);
    expect(p[0]).toBe('Ayesha');
    expect(p[1]).toBe('Children Questioning');
    expect(p[2]).toMatch(/moved up/i);
    expect(p[3]).toMatch(/Wait Time/);
  });
  test('rested says it is paused, not failed', () => {
    const p = texts(compose({ kind: 'focus_close', teacher: teacher(), facts: { ...base, outcome: 'rested' } }));
    expect(p[2]).toMatch(/paus/i);
    expect(p[2]).not.toMatch(/fail/i);
  });
  test('no next skill = a steady-skills line', () => {
    expect(texts(compose({ kind: 'focus_close', teacher: teacher(), facts: base }))[3]).toMatch(/steady/i);
  });
  test('Urdu close uses Urdu digits for days', () => {
    const p = texts(compose({ kind: 'focus_close', teacher: teacher({ preferred_language: 'ur' }), facts: base }));
    expect(p[2]).toMatch(/[۰-۹]/);
    expect(p[2]).not.toMatch(/[0-9]/);
  });
});

describe('week end', () => {
  const week = { weekStart: '2026-12-14', lastDay: '2026-12-18' };
  const facts = (over = {}) => ({ week, skill: S1, counts: { dc: 2, hitl: 1, training: 0 }, progress: 'up', ...over });
  test('lists only what happened, a progress phrase in words, the week label', () => {
    const m = compose({ kind: 'week_end', teacher: teacher(), facts: facts() });
    expect(m.template).toBe('tde_week_end_v1');
    const p = texts(m);
    expect(p[1]).toBe('14–18 Dec');
    expect(p[2]).toMatch(/2/);
    expect(p[2]).toMatch(/coach visit/i);
    expect(p[2]).not.toMatch(/training/i);
    expect(p[3]).toMatch(/Children Questioning/);
    expect(p[3]).toMatch(/moving up/i);
  });
  test('never a band or a score in the text', () => {
    for (const progress of ['up', 'steady', 'flat', 'none', 'maintenance']) {
      const p = texts(compose({ kind: 'week_end', teacher: teacher(), facts: facts({ progress, skill: progress === 'maintenance' ? null : S1 }) }));
      expect(p[3]).not.toMatch(/band|level|score|focus area|developing|strong/i);
    }
  });
  test('quiet week (nothing counted) with skipQuiet = skip', () => {
    expect(compose({ kind: 'week_end', teacher: teacher(), facts: facts({ counts: { dc: 0, hitl: 0, training: 0 } }), skipQuiet: true })).toEqual({ skip: 'quiet_week' });
  });
  test('no focus = the steady line', () => {
    expect(texts(compose({ kind: 'week_end', teacher: teacher(), facts: facts({ skill: null, progress: 'maintenance' }) }))[3]).toMatch(/steady/i);
  });
  test('Urdu week label', () => {
    expect(texts(compose({ kind: 'week_end', teacher: teacher({ preferred_language: 'ur' }), facts: facts() }))[1]).toBe('14 تا 18 دسمبر');
  });
});

describe('weekFacts (pure): the week in counts and a progress word', () => {
  const sess = (observer) => ({ observer_user_id: observer });
  test('DC = no observer, HITL = an observer; training = rows', () => {
    const f = weekFacts({ sessions: [sess(null), sess(null), sess('coach')], trainingDone: 3, now: { skill_code: 'S1', standings: [{ skill_code: 'S1', level: 2 }] }, then: { skill_code: 'S1', standings: [{ skill_code: 'S1', level: 1 }] } });
    expect(f.counts).toEqual({ dc: 2, hitl: 1, training: 3 });
    expect(f.skill_code).toBe('S1');
    expect(f.progress).toBe('up');
  });
  test('same band = steady; lower = flat ("still building"); no focus = maintenance; no snapshot = none', () => {
    const mk = (a, b, focus = 'S1') => weekFacts({ sessions: [], trainingDone: 0, now: { skill_code: focus, standings: [{ skill_code: 'S1', level: a }] }, then: { skill_code: 'S1', standings: [{ skill_code: 'S1', level: b }] } }).progress;
    expect(mk(2, 2)).toBe('steady');
    expect(mk(1, 2)).toBe('flat');
    expect(mk(2, 2, null)).toBe('maintenance');
    expect(weekFacts({ sessions: [], trainingDone: 0, now: null, then: null }).progress).toBe('none');
  });
});
