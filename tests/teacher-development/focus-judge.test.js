'use strict';
/**
 * Queue #444 (bd-edo026) — the debrief judge for a TARGETED debrief, through the real chain: processDebriefRecording builds
 * the coach-feedback prompt and hands it to the model. A guide that carries `focus` adds ONE block, about that one skill,
 * before the transcript; any other guide gets the live prompt unchanged (compared with the live builder, byte for byte).
 */
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key';
process.env.OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || 'test-key';
process.env.OBSERVE_FRAMEWORK = 'fico';

const SID = 'obs-focus-judge-1';
const COACH = { id: 'coach-1', name: 'Coach Ayesha', phone_number: '923000000001', preferred_language: 'en' };
const TEACHER = { id: 'teacher-1', phone_number: '923000000009', preferred_language: 'en' };
const TRANSCRIPT = 'Coach: how did the lesson feel to you? Teacher: it was fine. '.repeat(12);
const FEEDBACK = () => ({
  rubric: { disparaged_teacher: false, moves_not_teacher: true, opened_with_specific_praise: true },
  praise_line: 'You opened with a real moment.',
  wins: [{ behaviour: 'Named a moment', evidence: 'the cake example' }],
  try: { move: 'Ask before telling', evidence: 'you gave the rule', instead: 'Wait three seconds.' },
  reflection_question: 'What would you notice first next time?',
});

function sessionRow(guideSnapshot) {
  return {
    id: SID, status: 'observer_review_complete', user_id: TEACHER.id, observer_user_id: COACH.id,
    observation_type: 'leader_observation', debrief_status: 'pending',
    analysis_data: { framework: 'fico', observer_debrief: { audio_id: 'media-1', transcript: TRANSCRIPT, guide_snapshot: guideSnapshot } },
    users: { name: 'Teacher Row', phone_number: TEACHER.phone_number, preferred_language: 'en' },
  };
}

function db(session) {
  return {
    from(table) {
      const b = { filters: {} };
      ['select', 'order', 'limit', 'in', 'not', 'or', 'is'].forEach((m) => { b[m] = () => b; });
      b.eq = (c, v) => { b.filters[c] = v; return b; };
      b.update = () => b;
      const rows = () => {
        if (table === 'coaching_sessions') return { data: session, error: null };
        if (table === 'users') { const [[c, v] = []] = Object.entries(b.filters); return { data: [COACH, TEACHER].find((u) => u[c] === v) || null, error: null }; }
        return { data: null, error: null };
      };
      b.single = async () => rows(); b.maybeSingle = async () => rows();
      b.then = (ok, ko) => Promise.resolve(rows()).then(ok, ko);
      return b;
    },
  };
}

async function runDebrief(guideSnapshot) {
  jest.resetModules();
  const prompts = [];
  jest.doMock('../../bot/shared/config/supabase', () => db(sessionRow(guideSnapshot)));
  jest.doMock('../../bot/shared/services/whatsapp.service', () => ({
    sendMessage: jest.fn(async () => true), sendImageFromBuffer: jest.fn(async () => true),
    sendInteractiveButtons: jest.fn(async () => true), downloadMedia: jest.fn(async () => Buffer.from('x')),
  }));
  jest.doMock('../../bot/shared/services/observe/observe-coach-card', () => ({ renderCoachCard: jest.fn(async () => Buffer.from('png')) }));
  jest.doMock('../../bot/shared/services/observe/observe-state.service', () => ({
    getState: jest.fn(async () => null), setState: jest.fn(async () => true), clearState: jest.fn(async () => true),
  }));
  jest.doMock('../../bot/shared/services/observe/observe-completion', () => ({ maybeCompleteObservation: jest.fn(async () => true) }));
  jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({
    completeJson: jest.fn(async (prompt) => { prompts.push(prompt); return { result: FEEDBACK() }; }),
  }));
  const Debrief = require('../../bot/shared/services/observe/observe-debrief.service');
  await Debrief.processDebriefRecording(SID, { from: COACH.phone_number });
  const { buildCoachFeedbackPromptI18n } = require('../../bot/shared/services/observe/observe-coach-feedback');
  return { prompts, live: buildCoachFeedbackPromptI18n(TRANSCRIPT, { foName: COACH.name }, 'en') };
}

describe('the debrief judge, through processDebriefRecording', () => {
  test('a targeted guide: the judge is told the debrief was about ONE skill, named, before the transcript', async () => {
    const { prompts, live } = await runDebrief({ intro: 'x', focus: { indicator: 'C1', prompt_id: 'sd_focus_debrief_v1' } });
    expect(prompts.length).toBeGreaterThan(0);
    const p = prompts[0];
    expect(p).toContain('ABOUT ONE SKILL ONLY: "Quality of Questions Asked by the Teacher"');
    expect(p.indexOf('ABOUT ONE SKILL ONLY')).toBeLessThan(p.indexOf("TRANSCRIPT OF THE OFFICER'S DEBRIEF:"));
    // the live prompt is all still there: the only difference is the one block
    const block = p.slice(p.indexOf('THIS DEBRIEF WAS MEANT'), p.indexOf("TRANSCRIPT OF THE OFFICER'S DEBRIEF:"));
    expect(p.replace(block, '')).toBe(live);
  });

  test('any other guide: the judge prompt is the live prompt, byte for byte', async () => {
    const { prompts, live } = await runDebrief({ intro: 'x' });
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts[0]).toBe(live);
  });

  test('a guide whose focus is not a Digital Coach indicator: unchanged too', async () => {
    const { prompts, live } = await runDebrief({ intro: 'x', focus: { indicator: 'ZZ9', prompt_id: 'x' } });
    expect(prompts[0]).toBe(live);
  });
});

describe('focusJudgeBlock / withFocus', () => {
  const J = require('../../bot/shared/services/observe/focus-debrief/judge');
  test('no marker, no indicator or a bad prompt: returned as it was', () => {
    expect(J.withFocus('no transcript marker here', { indicator: 'C1' })).toBe('no transcript marker here');
    expect(J.withFocus('p', null)).toBe('p');
    expect(J.withFocus(undefined, { indicator: 'C1' })).toBeUndefined();
  });
  test('it forbids praise or coaching on any other skill and keeps the rubric keys out of it', () => {
    const b = J.focusJudgeBlock('C1');
    expect(b).toMatch(/Never praise or coach the officer for talking about a different skill/);
    expect(b).not.toMatch(/rehearsed_the_step|opened_with_specific_praise/);
  });
});
