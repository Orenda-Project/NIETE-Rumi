'use strict';
/**
 * Queue #444 (bd-edo026) — the targeted HITL debrief, design v1 (prompt id sd_focus_debrief_v1): the coach's debrief
 * notes about ONE skill, for a teacher on the skill-focus switch. Same JSON contract and the same gates as the live notes
 * (validateGuide), so the coach's screen and the WhatsApp message render it unchanged. The live notes prompt is not edited
 * (focus-isolation.test.js pins it); the hook in buildDebriefGuide reaches this path only for a focused teacher.
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logEvent: jest.fn() }));
jest.mock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
jest.mock('dotenv', () => ({ config: () => ({}) }), { virtual: true });

const U = '60530046-7ac3-4ea3-a976-b43c37c23213';
const DIR = '../../bot/shared/services/observe/focus-debrief';

const GOOD = {
  intro: 'Notes for the talk about questions.',
  went_well: ['Waiting: you gave Ali time before the next question.'],
  work_on_first: { title: 'Open questions', seen: 'Most questions were answered with one word.', next_step: 'Ask one open question and wait for the answer.' },
  moment: { time: null, text: 'You asked "what is half of ten?" and Ali said "five".', answer: 'right' },
  conversation: [
    'You waited for Ali after your question, and that gave him room.',
    'When you asked what half of ten was, Ali answered in one word.',
    'What did you notice about the answers to that question?',
    'The area to look at is the kind of question you ask.',
    'What could you ask next time so a child needs more than one word?',
    'Say that question aloud now, as you would in class.',
  ],
  outro: 'One question, tried tomorrow.',
};

function dc11Analysis(c1 = 2) {
  const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
  const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
  const lv = {};
  for (const c of v6.DC_CODES) lv[c] = { result: c === 'C1' ? c1 : 3, because: 'asked mostly closed questions', evidence: [{ time: '00:15', quote: 'Ali, what is half of ten?' }] };
  return { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false), framework: 'fico17_v6' };
}
const OTHERS = () => {
  const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
  return v6.DC_CODES.filter((c) => c !== 'C1').map((c) => v6.indicator(c).name);
};

beforeEach(() => jest.resetModules());

describe('the v1 prompt', () => {
  const build = (language = 'en', c1 = 2) => {
    const { buildFocusDebriefPrompt } = require(`${DIR}/prompt.v1`);
    const { buildFocusView } = require('../../bot/shared/services/coaching/report-v2/focus-report/view');
    return buildFocusDebriefPrompt({ view: buildFocusView(dc11Analysis(c1), 'C1', language), transcript: '[00:10] Teacher (ur): Ali, what is half of ten?', language });
  };

  test('has its own id', () => { expect(require(`${DIR}/prompt.v1`).PROMPT_ID).toBe('sd_focus_debrief_v1'); });

  test('is about the focus skill only: no other indicator, no code, no number', () => {
    const p = build();
    expect(p).toContain('Quality of Questions Asked by the Teacher');
    for (const name of OTHERS()) expect(p).not.toContain(name);
    expect(p).not.toMatch(/\b[CDF][1-8]\b/);
    expect(p).not.toMatch(/\d+\s*%/);
  });

  test('keeps the live notes\' contract: the same six conversation lines and JSON keys', () => {
    const p = build();
    for (const k of ['"intro"', '"went_well"', '"work_on_first"', '"moment"', '"conversation"', '"outro"']) expect(p).toContain(k);
    expect(p).toMatch(/exactly 6 lines/);
    expect(p).toContain('Teacher asks at least two open questions and waits for students to answer.'); // the next step up
  });

  test('Urdu names the language and the gender rule', () => {
    expect(build('ur')).toMatch(/Urdu/);
    expect(build('ur')).toMatch(/آپ/);
  });
});

describe('buildFocusGuide', () => {
  const session = { id: 's1', user_id: U, transcript_text: 'x', analysis_data: dc11Analysis(2) };
  const S = () => require('../../bot/shared/services/observe/observe-strings').observeStrings('en');

  test('a good model answer becomes the guide and passes the live gates', async () => {
    const calls = [];
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: async (prompt, opts) => { calls.push({ prompt, opts }); return { result: GOOD }; } }));
    const { buildFocusGuide } = require(`${DIR}`);
    const guide = await buildFocusGuide(session, 'en', { indicator: 'C1', debriefVersion: 'v1' });
    expect(guide.conversation).toHaveLength(6);
    expect(guide.focus).toEqual({ indicator: 'C1', prompt_id: 'sd_focus_debrief_v1' });
    expect(require('../../bot/shared/services/observe/observe-debrief-guide').validateGuide(guide, S(), 'en')).toBe(true);
    expect(calls[0].prompt).toContain('Quality of Questions Asked by the Teacher');
    expect(calls[0].opts).toMatchObject({ job: 'coaching.observeDebrief' });
  });

  test('a model that fails, or leaks a score, gets the rubric-built guide, which also passes the gates', async () => {
    for (const fail of [() => { throw new Error('down'); }, () => ({ result: { ...GOOD, outro: 'You scored 40/75.' } })]) {
      jest.resetModules();
      jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: async () => fail() }));
      const { buildFocusGuide } = require(`${DIR}`);
      const guide = await buildFocusGuide(session, 'en', { indicator: 'C1', debriefVersion: 'v1' });
      expect(guide.conversation).toHaveLength(6);
      expect(guide.work_on_first.title).toBe('Quality of Questions Asked by the Teacher');
      expect(require('../../bot/shared/services/observe/observe-debrief-guide').validateGuide(guide, S(), 'en')).toBe(true);
    }
  });

  test('the fallback in Urdu passes the gates too', async () => {
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: async () => { throw new Error('down'); } }));
    const { buildFocusGuide } = require(`${DIR}`);
    const guide = await buildFocusGuide(session, 'ur', { indicator: 'C1', debriefVersion: 'v1' });
    expect(require('../../bot/shared/services/observe/observe-debrief-guide').validateGuide(guide, require('../../bot/shared/services/observe/observe-strings').observeStrings('ur'), 'ur')).toBe(true);
  });
});

describe('the moment time of the targeted notes (operator 11 Dec: "(00:00)" for a moment at about 0:10)', () => {
  // The record holds the C1 line at 00:10, and "00:00" elsewhere in it (a section's first moment, a range start): the live
  // check (groundMomentTime) only asks whether the string appears ANYWHERE in the record, so the model's "00:00" passed it.
  const analysis = () => {
    const a = dc11Analysis(2);
    a.domains.v6_teacher.indicators.find((r) => r.id === 'C1').evidence_items = [{ time: '00:10', quote: 'So unit number 7: pattern. What is a pattern? Can someone tell me' }];
    a.moments_range = { start: '00:00', end: '16:30' };
    return a;
  };
  const guideWith = async (moment) => {
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: async () => ({ result: { ...GOOD, moment } }) }));
    const { buildFocusGuide } = require(`${DIR}`);
    return buildFocusGuide({ id: 's1', user_id: U, transcript_text: 'x', analysis_data: analysis() }, 'en', { indicator: 'C1', debriefVersion: 'v1' });
  };
  const text = 'You asked "what is a pattern? Can someone tell me" and a child answered.';

  test('00:00, which sits elsewhere in the record, is replaced by the time of the line the moment quotes', async () => {
    const guide = await guideWith({ time: '00:00', text, answer: 'right' });
    expect(guide.moment.time).toBe('00:10');
    const { renderGuideMessage } = require('../../bot/shared/services/observe/observe-debrief-guide');
    expect(renderGuideMessage(guide, require('../../bot/shared/services/observe/observe-strings').observeStrings('en'))).toMatch(/\(00:10\)/);
  });

  test('a start-of-lesson 00:00 about a moment the record does not time is dropped, never shown', async () => {
    const guide = await guideWith({ time: '00:00', text: 'You asked a question and Ali answered.', answer: 'right' });
    expect(guide.moment.time).toBeNull();
  });

  test('a time that is the time of a recorded line stays; an invented one goes', async () => {
    expect((await guideWith({ time: '00:10', text, answer: 'right' })).moment.time).toBe('00:10');
    jest.resetModules();
    expect((await guideWith({ time: '09:41', text: 'A different moment altogether happened.', answer: 'right' })).moment.time).toBeNull();
  });

  test('the live notes still ground by the live rule (unchanged)', () => {
    const { groundMomentTime } = require('../../bot/shared/services/observe/observe-debrief-guide');
    const g = { moment: { time: '00:00', text: 'x' } };
    expect(groundMomentTime(g, analysis())).toBe(g); // still passes: the live rule is not edited
  });
});

describe('the notes open with who is working on what, since when (operator 11 Dec)', () => {
  const NAME = 'Quality of Questions Asked by the Teacher';
  const session = { id: 's1', user_id: U, transcript_text: 'x', analysis_data: dc11Analysis(2) };
  const run = async (language, focus, model = GOOD) => {
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: async () => { if (model === 'fail') throw new Error('down'); return { result: model }; } }));
    const { buildFocusGuide } = require(`${DIR}`);
    return buildFocusGuide(session, language, { indicator: 'C1', debriefVersion: 'v1', ...focus });
  };
  const SINCE = { since: '2026-12-09', sinceSource: 'row_created' };

  test('English: the first line the coach reads is "<Skill> since <date>", whatever the model wrote', async () => {
    const guide = await run('en', SINCE);
    expect(guide.intro).toBe(`This teacher has been working on ${NAME} since 9 Dec 2026.`);
    const S = require('../../bot/shared/services/observe/observe-strings').observeStrings('en');
    expect(require('../../bot/shared/services/observe/observe-debrief-guide').renderGuideMessage(guide, S)).toContain(`🌱 This teacher has been working on ${NAME} since 9 Dec 2026.`);
    expect(guide.focus).toEqual({ indicator: 'C1', prompt_id: 'sd_focus_debrief_v1', since: '2026-12-09', since_source: 'row_created' });
  });

  test('Urdu: the same line in Urdu, naming the skill and the date, passing the live gates', async () => {
    const guide = await run('ur', SINCE, 'fail'); // the rubric-built notes in Urdu
    const urName = require('../../bot/shared/services/coaching/frameworks/fico17-v6').indicatorText('C1', 'ur').name;
    expect(guide.intro).toContain(urName);
    expect(guide.intro).toContain('2026');
    expect(guide.intro).toMatch(/ٹیچر/);
    const S = require('../../bot/shared/services/observe/observe-strings').observeStrings('ur');
    expect(require('../../bot/shared/services/observe/observe-debrief-guide').validateGuide(guide, S, 'ur')).toBe(true);
  });

  test('the rubric-built notes (model down) open the same way', async () => {
    const guide = await run('en', SINCE, 'fail');
    expect(guide.intro).toBe(`This teacher has been working on ${NAME} since 9 Dec 2026.`);
  });

  test('with no date known the line still names the skill, and invents no date', async () => {
    const guide = await run('en', {});
    expect(guide.intro).toBe(`This teacher is working on ${NAME}.`);
    expect(guide.focus).toEqual({ indicator: 'C1', prompt_id: 'sd_focus_debrief_v1' });
  });

  test('through buildDebriefGuide: the date is the sd_focus row\'s created_at when the entry has none; the entry\'s own "since" wins', async () => {
    jest.resetModules();
    const rowsWith = (value) => [{ key: 'sd_focus', value, created_at: '2026-12-09T13:30:14.498382+00:00' }];
    const build = async (value) => {
      jest.resetModules();
      jest.doMock('../../bot/shared/config/supabase', () => ({
        from: jest.fn(() => { const b = { select: () => b, eq: () => b, in: () => b, order: () => b, limit: () => b, maybeSingle: async () => ({ data: null }), single: async () => ({ data: null }), then: (r) => r({ data: rowsWith(value), error: null }) }; return b; }),
      }));
      jest.doMock('../../bot/shared/services/whatsapp.service', () => ({}));
      jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: async () => ({ result: GOOD }) }));
      const { buildDebriefGuide } = require('../../bot/shared/services/observe/observe-debrief.service');
      return buildDebriefGuide({ id: 's1', user_id: U, transcript_text: 'x', analysis_data: dc11Analysis(2) }, 'en');
    };
    expect((await build({ [`user:${U}`]: true })).intro).toBe(`This teacher has been working on ${NAME} since 9 Dec 2026.`);
    expect((await build({ [`user:${U}`]: { indicator: 'C1', since: '2026-12-01' } })).focus).toMatchObject({ since: '2026-12-01', since_source: 'entry' });
  });
});

describe('buildDebriefGuide and the skill-focus switch', () => {
  let rows; let prompts;
  beforeEach(() => {
    rows = [{ key: 'sd_focus', value: { [`user:${U}`]: true } }];
    prompts = [];
    jest.doMock('../../bot/shared/config/supabase', () => ({
      from: jest.fn(() => { const b = { select: () => b, eq: () => b, in: () => b, order: () => b, limit: () => b, maybeSingle: async () => ({ data: null }), single: async () => ({ data: null }), then: (r) => r({ data: rows, error: null }) }; return b; }),
    }));
    jest.doMock('../../bot/shared/services/whatsapp.service', () => ({}));
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: async (prompt) => { prompts.push(prompt); return { result: GOOD }; } }));
  });
  const sess = (uid) => ({ id: 's1', user_id: uid, transcript_text: 'x', analysis_data: dc11Analysis(2) });

  test('a focused teacher\'s notes come from the focus prompt', async () => {
    const { buildDebriefGuide } = require('../../bot/shared/services/observe/observe-debrief.service');
    const guide = await buildDebriefGuide(sess(U), 'en');
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('THE SKILL');
    expect(guide.focus).toEqual({ indicator: 'C1', prompt_id: 'sd_focus_debrief_v1' });
  });

  test('everyone else gets the live prompt, byte for byte', async () => {
    const { buildDebriefGuide } = require('../../bot/shared/services/observe/observe-debrief.service');
    const { buildGuidePrompt } = require('../../bot/shared/services/observe/observe-debrief-guide');
    const guide = await buildDebriefGuide(sess('someone-else'), 'en');
    expect(prompts).toEqual([buildGuidePrompt(dc11Analysis(2), { language: 'en', previousFocus: null })]);
    expect(guide.focus).toBeUndefined();
  });

  test('a focused teacher whose focus guide throws falls back to the live notes', async () => {
    jest.doMock('../../bot/shared/services/observe/focus-debrief', () => ({ buildFocusGuide: async () => { throw new Error('boom'); } }));
    const { buildDebriefGuide } = require('../../bot/shared/services/observe/observe-debrief.service');
    await buildDebriefGuide(sess(U), 'en');
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatch(/preparing a school officer/);
  });
});
