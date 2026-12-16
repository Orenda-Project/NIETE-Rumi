'use strict';
/**
 * Queue #491 (TDE v2 part 3) — the plumbing: the engine's coach view reaches the notes builder and the debrief judge's builders
 * ONLY when app_settings tde_debrief_pack says so, and the PROMPT TEXT IS UNCHANGED either way (the prompts are the operator's:
 * a builder that does not read the view produces the same bytes with or without it). The view never lands in a stored guide.
 */
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-key';
process.env.OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || 'test-key';
process.env.OBSERVE_FRAMEWORK = 'fico';
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logEvent: jest.fn() }));

const U = '60530046-7ac3-4ea3-a976-b43c37c23213';
const VIEW = { focus: { name: 'Ask, listen and respond', since: '2026-12-11' }, skills: [{ name: 'Ask, listen and respond', trend: 'up', latest_source: 'dc', latest_at: '2026-12-10', readings: 3 }], last_hitl_at: '2026-12-01', last_dc_at: '2026-12-10', last_actions: { debrief: { action: 'wait five seconds', at: '2026-12-01' }, dc: null }, visit_reason: null };
const FOCUS = { indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1', since: '2026-12-11', sinceSource: 'tde' };
const GOOD = {
  intro: 'Notes.', went_well: ['Waiting: you gave Ali time.'],
  work_on_first: { title: 'Open questions', seen: 'Closed questions.', next_step: 'Ask one open question.' },
  moment: null,
  conversation: ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `You did ${x} and Ali answered.`),
  outro: 'One question tomorrow.',
};

function dc11Analysis(c1 = 2) {
  const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
  const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
  const lv = {};
  for (const c of v6.DC_CODES) lv[c] = { result: c === 'C1' ? c1 : 3, because: 'closed questions', evidence: [{ time: '00:15', quote: 'Ali, what is half of ten?' }] };
  return { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false), framework: 'fico17_v6' };
}

describe('the notes: buildDebriefGuide', () => {
  let prompts; let packed; let focus; let focusGuideArgs;
  const run = async (analysis) => {
    jest.resetModules();
    prompts = [];
    focusGuideArgs = null;
    jest.doMock('../../bot/shared/config/supabase', () => ({ from: jest.fn(() => { const b = { select: () => b, eq: () => b, in: () => b, order: () => b, limit: () => b, maybeSingle: async () => ({ data: null }), single: async () => ({ data: null }), then: (r) => r({ data: [], error: null }) }; return b; }) }));
    jest.doMock('../../bot/shared/services/whatsapp.service', () => ({}));
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: async (p) => { prompts.push(p); return { result: GOOD }; } }));
    jest.doMock('../../bot/shared/services/teacher-development/debrief-pack', () => ({
      visitFocus: async () => focus,
      packFor: async () => packed,
      judgeContext: async () => null,
    }));
    jest.doMock('../../bot/shared/services/observe/focus-debrief', () => ({
      buildFocusGuide: async (...a) => { focusGuideArgs = a; return { ...GOOD, focus: { indicator: 'C1', prompt_id: 'x' } }; },
    }));
    const { buildDebriefGuide } = require('../../bot/shared/services/observe/observe-debrief.service');
    return buildDebriefGuide({ id: 's1', user_id: U, transcript_text: 'x', analysis_data: analysis || dc11Analysis(2) }, 'en');
  };

  test('switch on with notes: the focused notes builder is handed the coach view', async () => {
    focus = FOCUS; packed = { pack: { skills: [] }, view: VIEW, notes: true, judge: false };
    await run();
    expect(focusGuideArgs[2]).toBe(FOCUS);
    expect(focusGuideArgs[3]).toEqual({ context: VIEW });
  });
  test('computed but notes off: the builder gets no context at all', async () => {
    focus = FOCUS; packed = { pack: { skills: [] }, view: VIEW, notes: false, judge: false };
    await run();
    expect(focusGuideArgs[3]).toBeUndefined();
  });
  test('no pack (switch off or another teacher): the builder gets no context', async () => {
    focus = FOCUS; packed = null;
    await run();
    expect(focusGuideArgs[3]).toBeUndefined();
  });
  test('no focus, notes on: the live notes prompt is BYTE FOR BYTE what it was, and the builder got the view', async () => {
    focus = null; packed = { pack: {}, view: VIEW, notes: true, judge: false };
    const a = dc11Analysis(2);
    const g = require('../../bot/shared/services/observe/observe-debrief-guide');
    const spy = jest.spyOn(g, 'buildGuidePrompt');
    await run(a);
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toBe(require('../../bot/shared/services/observe/observe-debrief-guide').buildGuidePrompt(a, { language: 'en', previousFocus: null }));
    spy.mockRestore();
  });
  test('the coach view is never stored in the guide', async () => {
    focus = null; packed = { pack: { skills: [{ mean_level: 3.5 }] }, view: VIEW, notes: true, judge: true };
    const guide = await run();
    expect(JSON.stringify(guide)).not.toMatch(/mean_level|trend|latest_source|context/);
  });
});

describe('the focused notes builder: the prompt text is unchanged', () => {
  const session = { id: 's1', user_id: U, transcript_text: 'x', analysis_data: dc11Analysis(2) };
  const promptWith = async (opts) => {
    jest.resetModules();
    jest.dontMock('../../bot/shared/services/observe/focus-debrief'); // an earlier describe mocked it (doMock outlives resetModules)
    const calls = [];
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: async (p) => { calls.push(p); return { result: GOOD }; } }));
    const versions = require('../../bot/shared/services/observe/focus-debrief/versions');
    const build = jest.spyOn(versions.versionFor('v1').prompt, 'buildFocusDebriefPrompt');
    const { buildFocusGuide } = require('../../bot/shared/services/observe/focus-debrief');
    const guide = await buildFocusGuide(session, 'en', { indicator: 'C1', debriefVersion: 'v1' }, opts);
    return { prompt: calls[0], arg: build.mock.calls[0] && build.mock.calls[0][0], guide };
  };
  test('with the view the builder receives it as `context`; the bytes sent to the model are identical', async () => {
    const without = await promptWith(undefined);
    const withCtx = await promptWith({ context: VIEW });
    expect(withCtx.arg.context).toEqual(VIEW);
    expect(without.arg.context).toBeUndefined();
    expect(withCtx.prompt).toBe(without.prompt);
    expect(withCtx.guide.conversation).toEqual(without.guide.conversation);
  });
  test('the stored guide carries no view', async () => {
    const { guide } = await promptWith({ context: VIEW });
    expect(JSON.stringify(guide)).not.toMatch(/trend|latest_source|last_actions/);
  });
});

describe('the judge: withFocus and the coach-feedback builder', () => {
  const J = require('../../bot/shared/services/observe/focus-debrief/judge');
  const P = "intro\nTRANSCRIPT OF THE OFFICER'S DEBRIEF:\nx";
  test('withFocus with a view: the same bytes as without', () => {
    expect(J.withFocus(P, { indicator: 'C1' }, { context: VIEW })).toBe(J.withFocus(P, { indicator: 'C1' }));
    expect(J.focusJudgeBlock('C1', { context: VIEW })).toBe(J.focusJudgeBlock('C1'));
  });
  test('the coach-feedback prompt is byte-identical with a context in its options', () => {
    const F = require('../../bot/shared/services/observe/observe-coach-feedback');
    expect(F.buildCoachFeedbackPromptI18n('T'.repeat(200), { foName: 'Ali', context: VIEW }, 'en')).toBe(F.buildCoachFeedbackPromptI18n('T'.repeat(200), { foName: 'Ali' }, 'en'));
  });
});

describe('the judge, through processDebriefRecording', () => {
  const SID = 'obs-pack-judge-1';
  const COACH = { id: 'coach-1', name: 'Coach Ayesha', phone_number: '923000000001', preferred_language: 'en' };
  const TEACHER = { id: U, phone_number: '923000000009', preferred_language: 'en' };
  const TRANSCRIPT = 'Coach: how did the lesson feel to you? Teacher: it was fine. '.repeat(12);
  const FEEDBACK = { rubric: { disparaged_teacher: false, moves_not_teacher: true, opened_with_specific_praise: true }, praise_line: 'x', wins: [{ behaviour: 'a', evidence: 'b' }], try: { move: 'm', evidence: 'e', instead: 'i' }, reflection_question: 'q' };
  const row = (snap) => ({ id: SID, status: 'observer_review_complete', user_id: U, observer_user_id: COACH.id, observation_type: 'leader_observation', debrief_status: 'pending', analysis_data: { framework: 'fico', observer_debrief: { audio_id: 'media-1', transcript: TRANSCRIPT, guide_snapshot: snap } }, users: { name: 'T', phone_number: TEACHER.phone_number, preferred_language: 'en' } });
  const db = (session) => ({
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
  });
  async function judge(snap, ctx) {
    jest.resetModules();
    const prompts = []; const builderOpts = [];
    jest.doMock('../../bot/shared/config/supabase', () => db(row(snap)));
    jest.doMock('../../bot/shared/services/whatsapp.service', () => ({ sendMessage: jest.fn(async () => true), sendImageFromBuffer: jest.fn(async () => true), sendInteractiveButtons: jest.fn(async () => true), downloadMedia: jest.fn(async () => Buffer.from('x')) }));
    jest.doMock('../../bot/shared/services/observe/observe-coach-card', () => ({ renderCoachCard: jest.fn(async () => Buffer.from('png')) }));
    jest.doMock('../../bot/shared/services/observe/observe-state.service', () => ({ getState: jest.fn(async () => null), setState: jest.fn(async () => true), clearState: jest.fn(async () => true) }));
    jest.doMock('../../bot/shared/services/observe/observe-completion', () => ({ maybeCompleteObservation: jest.fn(async () => true) }));
    jest.doMock('../../bot/shared/services/gpt5-mini.service', () => ({ completeJson: jest.fn(async (p) => { prompts.push(p); return { result: FEEDBACK }; }) }));
    jest.doMock('../../bot/shared/services/teacher-development/debrief-pack', () => ({ visitFocus: async () => null, packFor: async () => null, judgeContext: async () => ctx }));
    const F = require('../../bot/shared/services/observe/observe-coach-feedback');
    const real = F.buildCoachFeedbackPromptI18n;
    F.buildCoachFeedbackPromptI18n = (t, o, l) => { builderOpts.push(o); return real(t, o, l); };
    const J = require('../../bot/shared/services/observe/focus-debrief/judge');
    const realWith = J.withFocus; const withOpts = [];
    J.withFocus = (p, f, o) => { withOpts.push(o); return realWith(p, f, o); };
    await require('../../bot/shared/services/observe/observe-debrief.service').processDebriefRecording(SID, { from: COACH.phone_number });
    F.buildCoachFeedbackPromptI18n = real; J.withFocus = realWith;
    return { prompts, builderOpts, withOpts };
  }
  test('judge on: both builders are handed the view, and the prompt is the same bytes as with none', async () => {
    const on = await judge({ intro: 'x', focus: { indicator: 'C1', prompt_id: 'sd_focus_debrief_v1' } }, VIEW);
    const off = await judge({ intro: 'x', focus: { indicator: 'C1', prompt_id: 'sd_focus_debrief_v1' } }, null);
    expect(on.builderOpts[0].context).toEqual(VIEW);
    expect(on.withOpts[0]).toEqual({ context: VIEW });
    expect('context' in off.builderOpts[0]).toBe(false);
    expect(off.withOpts[0]).toBeUndefined();
    expect(on.prompts[0]).toBe(off.prompts[0]);
  });
  test('judge on, an untargeted guide: the coach-feedback builder is handed the view; bytes identical', async () => {
    const on = await judge({ intro: 'x' }, VIEW);
    const off = await judge({ intro: 'x' }, null);
    expect(on.builderOpts[0].context).toEqual(VIEW);
    expect(on.prompts[0]).toBe(off.prompts[0]);
  });
});
