/**
 * bd-lk7e3f.32.1 — five backups behind NIETE's Claude moves leave the models OpenAI retires on 14 Jan 2027;
 * bd-lk7e3f.32.2 — and so does coaching.priorFeedback's own model;
 * bd-lk7e3f.32.5 — and so does chat.respond's backup, by the user's decision on 8 Dec 2026, with its bar missed;
 * bd-lk7e3f.32.6 — and so do six of the seven left, checked the same way on 8 Dec 2026 (v93).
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
 * bd-lk7e3f.32.6 (v93, 8 Dec 2026): the seven left, on real production inputs (the photos read from storage), the
 * same way and by the same rule:
 *
 *   vision.analyse             gpt-6-luna     every gate on 19 photos, its JSON reading (v2) and its description (v1)
 *   lp.editIntent              gpt-6-luna     its request turns thinking off; agrees with production as often as today
 *   helper.capabilityDetect    gpt-6-luna
 *   helper.capabilityGuidance  gpt-6-luna
 *   helper.capabilityDefault   gpt-6-luna
 *   chat.topic                 gpt-5.4-mini   gpt-6-luna came back empty or cut off on 9 of 12 (a 50-token limit)
 *
 * vision.analyse's frozen supplier fallback (FALLBACK) named the same retiring model, and moves with its default.
 *
 * Not moved: chat.completion (the video topic read). gpt-6-luna was cut off with no text on 3 of 12, and gpt-5.4-mini
 * agreed with production on 9 of 12 against today's model's 11, one short of v93's bar; it stays for the user's decision.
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
  'vision.analyse': { model: LUNA, was: 'gpt-4.1-mini' }, // bd-lk7e3f.32.6 (v93), and the rest below
  'lp.editIntent': { model: `openai/${LUNA}`, was: 'openai/gpt-4.1-mini' }, // this job's ids carry the prefix
  'helper.capabilityDetect': { model: LUNA, was: 'gpt-4o-mini' },
  'helper.capabilityGuidance': { model: LUNA, was: 'gpt-4o-mini' },
  'helper.capabilityDefault': { model: LUNA, was: 'gpt-4o-mini' },
  'chat.topic': { model: MINI54, was: 'gpt-4.1-mini' },
};
// Left where they are on purpose (above).
const UNMOVED = {
  'chat.completion': 'gpt-4o-mini', // bd-lk7e3f.32.6: v93's bar missed by one; the user's decision
};
const REGISTRY = '../../bot/shared/config/model-registry';
const CLAUDE = 'anthropic/claude-haiku-4-5';
// What the client sends for a registry id: a bare OpenAI id gets the `openai/` prefix; a prefixed one goes as it is.
const onWire = (m) => (String(m).includes('/') ? String(m) : `openai/${m}`);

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
      return {
        ...real,
        modelFor: (job, ctx) => (MOVED[job] ? MOVED[job].was : real.modelFor(job, ctx)),
        // vision.analyse picks its model at the call site (settingsAtSite): the same, wherever nothing moved it.
        resolveModelForJob: (job, ctx) => {
          const r = real.resolveModelForJob(job, ctx);
          return MOVED[job] && r && r.model === MOVED[job].model ? { ...r, model: MOVED[job].was } : r;
        },
      };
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
  // bd-lk7e3f.32.6. vision.service.js analyzeImage, as the coaching photo pass calls it (a low-detail description)
  vision: {
    job: 'vision.analyse', mark: 'v93 classroom photo', keys: ['max_tokens', 'messages', 'model', 'temperature'],
    drive: () => require('../../bot/shared/services/vision.service')
      .analyzeImage(Buffer.from('a photo'), 'image/jpeg', { prompt: 'Describe this v93 classroom photo.', detail: 'low' }),
  },
  // lp612-edit-intent.service.js classifyEditIntent, on a teacher's reply to her plan
  editIntent: {
    job: 'lp.editIntent', mark: 'You label a teacher', keys: ['max_tokens', 'messages', 'model', 'reasoning', 'temperature'],
    drive: () => require('../../bot/shared/services/lp612-edit-intent.service')
      .classifyEditIntent({ text: 'Please add a group activity at the start', language: 'en' }),
  },
  // helper-agent.service.js: a capability question, the guidance for one capability, and the default list
  capDetect: {
    job: 'helper.capabilityDetect', mark: 'capability detection assistant', keys: ['max_tokens', 'messages', 'model', 'temperature'],
    drive: () => require('../../bot/shared/services/helper-agent.service').detectCapabilityInquiry('What can you help with today?', 'en'),
  },
  capGuidance: {
    job: 'helper.capabilityGuidance', mark: 'how do I use', keys: ['max_tokens', 'messages', 'model', 'temperature'],
    drive: () => require('../../bot/shared/services/helper-agent.service')._getSpecificCapabilityGuidance(
      require('../../bot/shared/config/capabilities.config').capabilities.find((c) => c.id === 'lesson_plans'), 'ur'),
  },
  capDefault: {
    job: 'helper.capabilityDefault', mark: 'lists all your capabilities', keys: ['max_tokens', 'messages', 'model', 'temperature'],
    drive: () => require('../../bot/shared/services/helper-agent.service')._getDefaultCapabilityMessage('ur'),
  },
  // openai.service.js extractTopic, as the video request flow calls it
  chatTopic: {
    job: 'chat.topic', mark: 'Extract the main topic from the user message', keys: ['max_tokens', 'messages', 'model', 'temperature'],
    drive: () => require('../../bot/shared/services/openai.service').extractTopic('Please make a video about the water cycle'),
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
    expect(before.map((p) => p.model)).toEqual([onWire(MOVED[job].was)]);
    expect(now.map((p) => p.model)).toEqual([onWire(MOVED[job].model)]);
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
    expect(moved.map((p) => p.model)).toEqual([CLAUDE, onWire(MOVED[job].model)]);
    expect(moved[1]).toEqual(unmoved[0]);
  });

  test.each([['intent', 'chat.intent'], ['respond', 'chat.respond'], ['vision', 'vision.analyse'], ['editIntent', 'lp.editIntent'],
    ['capDetect', 'helper.capabilityDetect'], ['chatTopic', 'chat.topic']])('the kill switch puts %s (%s) back on its new registry model, never on a retiring one', async (site, job) => {
    const rows = [{ key: 'llm_per_job', value: { [job]: CLAUDE } }, { key: 'llm_kill_switch', value: true }];
    expect((await sent(site, { rows })).map((p) => p.model)).toEqual([onWire(MOVED[job].model)]);
  });
});
