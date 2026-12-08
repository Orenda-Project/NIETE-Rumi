/**
 * bd-lk7e3f.32.1 — five backups behind NIETE's Claude moves leave the models OpenAI retires on 14 Jan 2027;
 * bd-lk7e3f.32.2 — and so does coaching.priorFeedback's own model;
 * bd-lk7e3f.32.5 — and so does chat.respond's backup, by the user's decision on 8 Dec 2026, with its bar missed.
 *
 * Each of these jobs runs on Claude through the `llm_per_job` settings row; when Claude fails, the job's own registry
 * model answers instead (the hand-back), and the kill switch puts every job back on it. Those models were gpt-4.1-mini
 * and gpt-4o-mini, which OpenAI retires on 14 Jan 2027, so the registry default itself moves. Checked offline on 7 Dec
 * 2026 (v87: real production inputs, each request built by production's own code and handed back by its own switch,
 * only the model id changed on the wire):
 *
 *   chat.intent            gpt-5.4-mini   gpt-6-luna came back empty on 28 of 29 (it thinks through a 10-token limit)
 *   lang.detect            gpt-5.4-mini   gpt-6-luna empty on 20 of 20 (15 tokens)
 *   coaching.inferTopic    gpt-5.4-mini   gpt-6-luna empty on 12 of 15 (20 tokens)
 *   coaching.inferSubject  gpt-5.4-mini   gpt-6-luna empty on 11 of 15 (10 tokens)
 *   coaching.classCheck    gpt-6-luna     passes with its 300-token JSON reply
 *
 * coaching.priorFeedback (v88, 7 Dec 2026) runs on its own model today, no row moves it: gpt-5.4-mini delivered 25 of 25
 * summaries; gpt-6-luna was cut off on 12 of 25 at the call's 500-token limit. It is also the model a Claude Haiku 5.5
 * row would keep behind the job, if one is approved later.
 *
 * chat.respond (bd-lk7e3f.32.5) moves to gpt-5.4-mini although it missed v87's bar: on 15 of the longest voice replies
 * it cut off 5, gpt-4.1-mini 3, and the rule allowed 4. The user's decision, 8 Dec 2026: a cut-off voice reply still
 * reaches the teacher, and once gpt-4.1-mini is gone a hand-back with nothing behind it ends in the bot's apology.
 *
 * Not moved: vision.analyse (not checked: its inputs are photos), and the moved jobs that made no call in two weeks
 * (chat.topic, chat.completion, lp.editIntent, helper.*).
 *
 * Everything below the network is real: the call sites, the client and the switch. Only OpenRouter's SDK and the
 * settings table are stubbed. Pinned: each job's request reaches OpenRouter as `openai/<new model>` and differs from
 * what the retiring model was sent in the model id alone; a job a settings row moved to Claude is handed back to its new
 * model with the call site's own request; the kill switch sends it there too; the jobs left alone are left alone.
 */

const MINI54 = 'gpt-5.4-mini';
const LUNA = 'gpt-6-luna';
const MOVED = {
  'chat.intent': { model: MINI54, was: 'gpt-4.1-mini' },
  'lang.detect': { model: MINI54, was: 'gpt-4o-mini' },
  'coaching.inferTopic': { model: MINI54, was: 'gpt-4o-mini' },
  'coaching.inferSubject': { model: MINI54, was: 'gpt-4o-mini' },
  'coaching.classCheck': { model: LUNA, was: 'gpt-4.1-mini' },
  'coaching.priorFeedback': { model: MINI54, was: 'gpt-4o-mini' }, // bd-lk7e3f.32.2
  'chat.respond': { model: MINI54, was: 'gpt-4.1-mini' }, // bd-lk7e3f.32.5: the user's decision, v87's bar missed by one
};
// Left where they are on purpose (above).
const UNMOVED = {
  'vision.analyse': 'gpt-4.1-mini',
  'chat.topic': 'gpt-4.1-mini',
  'chat.completion': 'gpt-4o-mini',
  'lp.editIntent': 'openai/gpt-4.1-mini',
};
const REGISTRY = '../../bot/shared/config/model-registry';
const CLAUDE = 'anthropic/claude-haiku-4-5';

const mockState = { or: [], rows: [] };

// OpenRouter, behind the OpenAI SDK the client wraps. A moved Claude call is cut off at its limit, so the switch hands
// the job back; every other call answers the way its caller reads it.
jest.mock('openai', () => function OpenAI() {
  return {
    chat: { completions: { create: async (params) => {
      mockState.or.push(params);
      const claude = /^anthropic\//.test(String(params.model));
      const text = JSON.stringify(params.messages);
      let content = 'ok';
      if (claude) content = '{"cut": "off';
      else if (params.response_format) content = '{"is_lesson": true, "confidence": "high", "kind": "lesson", "reason": "A lesson."}';
      else if (text.includes('intent classifier')) content = 'general';
      else if (text.includes('language identification expert')) content = 'ur';
      else if (text.includes('main lesson topic')) content = 'Fractions';
      else if (text.includes('academic subject')) content = 'Mathematics';
      return {
        id: 'chatcmpl-test', object: 'chat.completion', created: 0, model: params.model,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: claude ? 'length' : 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12, cost: 0.0001 },
      };
    } } },
  };
});
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: () => {}, logError: () => {}, logWarn: () => {}, LOGS_DIR: '' }));
jest.mock('../../bot/shared/services/e2e-cassette', () => ({ mode: () => 'off', wrapChatCompletions: () => {} }));

/** The settings table, read by model-settings. */
function supabaseDouble() {
  const q = {
    from: () => q, select: () => q, eq: () => q, update: () => q, order: () => q, limit: () => q,
    in: async () => ({ data: mockState.rows, error: null }),
    single: async () => ({ data: null, error: null }),
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return q;
}

const SCRUBBED = ['OPENROUTER_API_KEY', 'OPENROUTER_API_KEY_FALLBACK', 'OPENAI_API_KEY', 'OPENAI_BASE_URL',
  'LLM_PROVIDER', 'LLM_MODEL', 'LLM_JOB_MODELS', 'LLM_FALLBACK_OFF', 'E2E_CASSETTE', 'VISION_MODEL', 'LP612_EDIT_INTENT_MODEL'];
const OLD_ENV = { ...process.env };
afterEach(() => { process.env = { ...OLD_ENV }; });

/**
 * A fresh module graph. `retired`: the registry answers the retiring model for the five jobs, i.e. what their call
 * sites sent before this change. `rows`: the app_settings rows in force.
 */
async function load({ rows = [], retired = false } = {}) {
  jest.resetModules();
  for (const k of SCRUBBED) delete process.env[k];
  Object.assign(process.env, {
    OPENROUTER_API_KEY: 'or-test-not-a-key',
    SUPABASE_URL: 'http://127.0.0.1:1/backups-off-retiring-models-test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-not-a-key',
  });
  mockState.or = [];
  mockState.rows = rows;
  jest.doMock('../../bot/shared/config/supabase', () => supabaseDouble());
  if (retired) {
    jest.doMock(REGISTRY, () => {
      const real = jest.requireActual(REGISTRY);
      return { ...real, modelFor: (job, ctx) => (MOVED[job] ? MOVED[job].was : real.modelFor(job, ctx)) };
    });
  } else {
    jest.dontMock(REGISTRY);
  }
  // eslint-disable-next-line global-require
  await require('../../bot/shared/config/model-settings').refresh();
}

// ---- the call sites, each driven as production calls it --------------------------------------------------------------
/* eslint-disable global-require */
const gpt5 = () => require('../../bot/shared/services/gpt5-mini.service');
const SITES = {
  // openai.service.js detectIntent, as the text and voice handlers call it (no menu rows here)
  intent: {
    job: 'chat.intent', mark: 'intent classifier', keys: ['max_tokens', 'messages', 'model', 'temperature'],
    drive: () => require('../../bot/shared/services/openai.service').detectIntent('Please help me plan a lesson on plants', '', []),
  },
  // language-detector.service.js detectLanguageWithGPT, on a voice note's transcription
  lang: {
    job: 'lang.detect', mark: 'language identification expert', keys: ['max_tokens', 'messages', 'model', 'temperature'],
    drive: () => require('../../bot/shared/services/language-detector.service').detectLanguageWithGPT('آج ہم نے پودوں کے بارے میں پڑھا'),
  },
  // gpt5-mini.service.js inferLessonTopic, as the report generator calls it
  topic: {
    job: 'coaching.inferTopic', mark: 'main lesson topic', keys: ['max_completion_tokens', 'messages', 'model', 'temperature'],
    drive: () => gpt5().inferLessonTopic('[00:00] Teacher: Today we learn fractions.', null),
  },
  // gpt5-mini.service.js inferLessonSubject, the same
  subject: {
    job: 'coaching.inferSubject', mark: 'academic subject', keys: ['max_completion_tokens', 'messages', 'model', 'temperature'],
    drive: () => gpt5().inferLessonSubject('[00:00] Teacher: Today we learn fractions.', null),
  },
  // coaching/portal-class-check.js judgeRecording, through completeJson's `job` option
  classCheck: {
    job: 'coaching.classCheck', mark: 'You check audio transcripts', keys: ['max_completion_tokens', 'messages', 'model', 'response_format'],
    drive: () => require('../../bot/shared/services/coaching/portal-class-check')
      .judgeRecording('[00:00] Teacher: Open your books to page ten.', { llm: gpt5() }),
  },
  // gpt5-mini.service.js summarizePriorFeedback, as the report generator calls it for a teacher's 4+ earlier sessions
  priorFeedback: {
    job: 'coaching.priorFeedback', mark: 'Summarize the key growth areas', keys: ['max_completion_tokens', 'messages', 'model', 'temperature'],
    drive: () => gpt5().summarizePriorFeedback([1, 2, 3, 4].map((i) => ({
      created_at: `2026-11-0${i}T08:00:00Z`,
      analysis_data: { growth_opportunities: [{ area: `Wait time ${i}` }], recommendations: [`Pause after each question (${i})`] },
    }))),
  },
  // openai.service.js getResponseWithFormat, as the voice-note handler calls it for an Urdu teacher (its 400-token cap,
  // where v87's cut-offs were)
  respond: {
    job: 'chat.respond', mark: 'NIETE Teaching Assistant', keys: ['max_tokens', 'messages', 'model', 'temperature'],
    drive: () => require('../../bot/shared/services/openai.service')
      .getResponseWithFormat('آج کے سبق کے لیے ایک سرگرمی بتائیں', 'backups-test-teacher', 'voice', 'ur'),
  },
};
/* eslint-enable global-require */

/** The requests one drive of a site sent to OpenRouter, in order. */
async function sent(site, opts) {
  await load(opts);
  await SITES[site].drive();
  return mockState.or.filter((p) => JSON.stringify(p.messages).includes(SITES[site].mark));
}

// ---------------------------------------------------------------------------------------------------------------------
describe('the registry', () => {
  test.each(Object.entries(MOVED).map(([job, m]) => [job, m.model]))('%s defaults to %s, a model id a settings row can also name', (job, model) => {
    jest.resetModules();
    jest.dontMock(REGISTRY);
    const { modelFor, JOBS, isModel } = require(REGISTRY); // eslint-disable-line global-require
    expect(modelFor(job)).toBe(model);
    expect(JOBS[job].default).toBe(model);
    expect(isModel(model)).toBe(true);
  });

  test('nothing behind a moved job names a model OpenAI retires on 14 Jan 2027', () => {
    jest.resetModules();
    jest.dontMock(REGISTRY);
    const { fallbackForJob, JOBS } = require(REGISTRY); // eslint-disable-line global-require
    for (const job of Object.keys(MOVED)) {
      expect(String(JOBS[job].default)).not.toMatch(/gpt-4\.1-mini|gpt-4o/);
      expect(String(fallbackForJob(job))).not.toMatch(/gpt-4\.1-mini|gpt-4o/);
    }
  });

  test.each(Object.entries(UNMOVED))('%s is left on %s', (job, model) => {
    for (const k of SCRUBBED) delete process.env[k];
    jest.resetModules();
    jest.dontMock(REGISTRY);
    const { modelFor } = require(REGISTRY); // eslint-disable-line global-require
    expect(modelFor(job)).toBe(model);
  });
});

describe('on the wire, the request each call site sends', () => {
  test.each(Object.keys(SITES))('%s: openai/<its new model>, and only the model id differs from what the retiring model was sent', async (site) => {
    const { job, keys } = SITES[site];
    const before = await sent(site, { retired: true });
    const now = await sent(site);
    expect(before.map((p) => p.model)).toEqual([`openai/${MOVED[job].was}`]);
    expect(now.map((p) => p.model)).toEqual([`openai/${MOVED[job].model}`]);
    expect({ ...now[0], model: null }).toEqual({ ...before[0], model: null });
    // The call site's own fields and no others: nothing added for the new model.
    expect(Object.keys(now[0]).sort()).toEqual(keys);
  });
});

describe('the switch', () => {
  test.each(Object.keys(SITES))('%s moved to Claude by a settings row: a cut-off answer is handed back to its new model, the request untouched', async (site) => {
    const { job } = SITES[site];
    const unmoved = await sent(site);
    const moved = await sent(site, { rows: [{ key: 'llm_per_job', value: { [job]: CLAUDE } }] });
    expect(moved.map((p) => p.model)).toEqual([CLAUDE, `openai/${MOVED[job].model}`]);
    expect(moved[1]).toEqual(unmoved[0]);
  });

  test.each([['intent', 'chat.intent'], ['respond', 'chat.respond']])('the kill switch puts %s (%s) back on its new registry model, never on a retiring one', async (site, job) => {
    const rows = [{ key: 'llm_per_job', value: { [job]: CLAUDE } }, { key: 'llm_kill_switch', value: true }];
    expect((await sent(site, { rows })).map((p) => p.model)).toEqual([`openai/${MINI54}`]);
  });
});
