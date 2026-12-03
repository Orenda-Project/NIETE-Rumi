/**
 * bd-lk7e3f.31.5 — five coaching jobs leave gpt-5-mini before OpenAI shuts it down on 11 Dec 2026.
 *
 * From that date a request naming gpt-5-mini fails, and a settings row cannot fix it: a moved job keeps its registry
 * model behind the row, and the kill switch puts every job back on that model. So the registry default itself moves.
 * Each job takes the cheaper of OpenAI's two named successors that passed the offline check of 26-30 Nov 2026 (real
 * inputs, each request built by production's own code, only the model id changed on the wire):
 *
 *   coaching.narrative        gpt-6.1-terra   gpt-6-luna wrote one English report in Urdu script
 *   coaching.enhance          gpt-6-luna      gpt-6.1-terra left two debrief criteria null on every lesson
 *   coaching.completeJson     gpt-6-luna      the teacher's debrief notes and the judge
 *   coaching.observeDebrief   gpt-6-luna      the coach's debrief guide, feedback card and lesson-plan checks
 *   coaching.acknowledgement  gpt-6-luna      NOT checked: no input could be shown to be production's request
 *
 * bd-lk7e3f.31.9 moves the last four, all to gpt-6-luna, NOT checked on these NIETE jobs (each runs only on a hand-back,
 * the kill switch or a removed row: 17 Nov-1 Dec the card ran 2,362 times on Claude Sonnet 5 with 1 hand-back, the
 * localisation 545 with 1, and the /observe2 moments and the video pick not at all); gpt-6-luna delivered the main
 * bot's commitment card 8/8 as a backup:
 *
 *   coaching.commitmentCard   gpt-6-luna      the teacher's commitment card
 *   coaching.cardLocalise     gpt-6-luna      the card moved into her language
 *   observe2.moments          gpt-6-luna      the /observe2 moments and their label check
 *   coaching.videoReco        gpt-6-luna      the training-video pick, at its own low reasoning effort
 *
 * coaching.pedagogy (bd-lk7e3f.31.7, a product decision): gpt-5.4-mini at low reasoning effort, the nearest of every arm
 * tried on lesson scoring (Claude included). It still moves the scores teachers see (about 2-3 points lower on 12
 * lessons, 3 bands down), so its scoring request asks for `reasoning: { effort: 'low' }` and the session's recorded cost
 * becomes what OpenRouter billed, not an estimate at gpt-5-mini's rates.
 *
 * Everything below the network is real: the call sites, the client and the switch. Only OpenRouter's SDK, the settings
 * table and (for the acknowledgement) the transport around the reflection are stubbed. Pinned: each job's request
 * reaches OpenRouter as `openai/<model>` and differs from what gpt-5-mini was sent in the model id alone; a job a
 * settings row moved to Claude is handed back to its new model with the call site's own request; the kill switch
 * sends it there too.
 */

const TERRA = 'gpt-6.1-terra';
const LUNA = 'gpt-6-luna';
const MINI54 = 'gpt-5.4-mini';
const RETIRED = 'gpt-5-mini-2025-08-07';
const MOVED_JOBS = {
  'coaching.pedagogy': MINI54,
  'coaching.narrative': TERRA,
  'coaching.enhance': LUNA,
  'coaching.completeJson': LUNA,
  'coaching.observeDebrief': LUNA,
  'coaching.acknowledgement': LUNA,
  'coaching.commitmentCard': LUNA,
  'coaching.cardLocalise': LUNA,
  'observe2.moments': LUNA,
  'coaching.videoReco': LUNA,
};
const REGISTRY = '../../bot/shared/config/model-registry';
const HAIKU = 'anthropic/claude-haiku-5.5';
const SONNET = 'anthropic/claude-sonnet-5';

const mockState = { or: [], rows: [], row: null };

// OpenRouter, behind the OpenAI SDK the client wraps. A moved Claude call is cut off at its limit, so the switch hands
// the job back; every other call answers: text where no JSON was asked for, else one object each caller here accepts.
jest.mock('openai', () => function OpenAI() {
  return {
    chat: { completions: { create: async (params) => {
      mockState.or.push(params);
      const claude = /^anthropic\//.test(String(params.model));
      let content = 'You gave the class time to think.';
      if (claude) content = '{"cut": "off';
      else if (params.response_format) {
        content = JSON.stringify({
          strength_name: 'Wait time', strength_note: 'You waited.', horizon_title: 'Name one moment',
          horizon_note: 'Quote it.', moments: [], domain_whys: { A: 'A line.' },
          commitment: 'I will wait five seconds after each question.', action: 'Count to five before naming anyone.',
        });
      } else if (params.max_completion_tokens === 16000) {
        content = JSON.stringify({ executive_summary: 'ok', domains: {} }); // the lesson-scoring call
      }
      // The commitment card comes back incomplete, so the card falls back to its rule-based English card, which
      // localisePair (coaching.cardLocalise) moves into an Urdu teacher's language: both call sites are reached.
      if (!claude && JSON.stringify(params.messages).includes('leave space for the children')) content = '{}';
      return {
        id: 'chatcmpl-test', object: 'chat.completion', created: 0, model: params.model,
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: claude ? 'length' : 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15, cost: 0.0001 },
      };
    } } },
  };
});
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: () => {}, logError: () => {}, logWarn: () => {}, LOGS_DIR: '' }));
jest.mock('../../bot/shared/services/e2e-cassette', () => ({ mode: () => 'off', wrapChatCompletions: () => {} }));

/** The settings table (read by model-settings) and the one coaching_sessions row the reflection reads. */
function supabaseDouble() {
  const q = {
    from: () => q, select: () => q, eq: () => q, update: () => q,
    in: async () => ({ data: mockState.rows, error: null }),
    single: async () => ({ data: mockState.row, error: null }),
    maybeSingle: async () => ({ data: mockState.row, error: null }),
  };
  return q;
}

const SCRUBBED = ['OPENROUTER_API_KEY', 'OPENROUTER_API_KEY_FALLBACK', 'OPENAI_API_KEY', 'OPENAI_BASE_URL',
  'LLM_PROVIDER', 'LLM_MODEL', 'LLM_JOB_MODELS', 'LLM_FALLBACK_OFF', 'E2E_CASSETTE', 'VIDEO_RECO_MODEL', 'VIDEO_RECO_REASONING'];
const OLD_ENV = { ...process.env };
afterEach(() => { process.env = { ...OLD_ENV }; });

/**
 * A fresh module graph. `retired`: the registry answers gpt-5-mini for the five jobs, i.e. what their call sites sent
 * before this change. `rows`: the app_settings rows in force.
 */
async function load({ rows = [], retired = false } = {}) {
  jest.resetModules();
  for (const k of SCRUBBED) delete process.env[k];
  Object.assign(process.env, {
    OPENROUTER_API_KEY: 'or-test-not-a-key',
    SUPABASE_URL: 'http://127.0.0.1:1/gpt5-mini-replacement-test',
    SUPABASE_SERVICE_ROLE_KEY: 'test-not-a-key',
  });
  mockState.or = [];
  mockState.rows = rows;
  jest.doMock('../../bot/shared/config/supabase', () => supabaseDouble());
  // The reflection's transport: nothing reaches WhatsApp, R2, the voice or the queue.
  jest.doMock('../../bot/shared/storage/r2', () => ({ uploadBuffer: async () => 'https://r2.test/closer.ogg' }));
  jest.doMock('../../bot/shared/services/whatsapp.service', () => ({
    sendAudio: async () => {}, sendMessage: async () => {}, downloadMedia: async () => null,
  }));
  jest.doMock('../../bot/shared/services/tts', () => ({ synthesize: async () => ({ audio: Buffer.from('spoken') }) }));
  jest.doMock('../../bot/shared/services/coaching/coaching-job-queue.service', () => ({
    queueReport: async () => {}, queueTranscription: async () => {}, queueAnalysis: async () => {},
  }));
  jest.doMock('../../bot/shared/services/coaching/coaching-session.service', () => ({
    updateConversationState: async () => {}, updateStatus: async () => {},
  }));
  jest.doMock('../../bot/shared/utils/language-cache', () => ({
    getUserLanguage: async () => 'en', setUserLanguage: async () => {}, isUserLanguageLocked: async () => false,
  }));
  if (retired) {
    jest.doMock(REGISTRY, () => {
      const real = jest.requireActual(REGISTRY);
      return { ...real, modelFor: (job, ctx) => (MOVED_JOBS[job] ? RETIRED : real.modelFor(job, ctx)) };
    });
  } else {
    jest.dontMock(REGISTRY);
  }
  // eslint-disable-next-line global-require
  await require('../../bot/shared/config/model-settings').refresh();
}

// ---- the call sites, each driven as production calls it --------------------------------------------------------------
const gpt5 = () => require('../../bot/shared/services/gpt5-mini.service'); // eslint-disable-line global-require
const narrative = () => require('../../bot/shared/services/coaching/report-v2/narrative.service'); // eslint-disable-line global-require

const SITES = {
  // report-v2/narrative.service.js narrativeAttempt
  narrative: {
    job: 'coaching.narrative', model: TERRA, mark: 'warm, perceptive instructional coach',
    keys: ['messages', 'model', 'response_format'],
    drive: () => narrative().generateReportNarrative({ framework: 'fico', scores: {} },
      { language: 'en', teacherName: 'Sana', transcript: '[00:00] Teacher: Good morning.' }),
  },
  // report-v2/narrative.service.js generateFicoSDomainWhys (the FICO 6-12 section lines, same job)
  sectionLines: {
    job: 'coaching.narrative', model: TERRA, mark: 'FICO 6-12 classroom rubric',
    keys: ['messages', 'model', 'response_format'],
    drive: () => narrative().generateFicoSDomainWhys({ sections: [], indicators: [] },
      { language: 'en', transcript: '[00:00] Teacher: Good morning.' }),
  },
  // gpt5-mini.service.js enhanceAnalysisWithReflections
  enhance: {
    job: 'coaching.enhance', model: LUNA, mark: 'enhancing a classroom observation report',
    keys: ['max_completion_tokens', 'messages', 'model', 'response_format'],
    drive: () => gpt5().enhanceAnalysisWithReflections({ framework: 'fico', executive_summary: 'x' },
      '[00:00] Teacher: Good morning.',
      { questions: [{ question_number: 1, question: 'What went well?', answer: 'The group work.' }] },
      { duration: 600 }, 'u1', 's1'),
  },
  // gpt5-mini.service.js completeJson with no job: the teacher's debrief notes and the judge
  notes: {
    job: 'coaching.completeJson', model: LUNA, mark: 'NOTES-PROMPT',
    keys: ['max_completion_tokens', 'messages', 'model', 'response_format'],
    drive: () => gpt5().completeJson('NOTES-PROMPT: write the notes as JSON.', { maxTokens: 2000, label: 'observeDebriefNotes' }),
  },
  // completeJson as the five observe sites call it (observe-debrief.service.js, lp-check.js): 6,000 and the job
  observeDebrief: {
    job: 'coaching.observeDebrief', model: LUNA, mark: 'FEEDBACK-PROMPT',
    keys: ['max_completion_tokens', 'messages', 'model', 'response_format'],
    drive: () => gpt5().completeJson('FEEDBACK-PROMPT: write the card as JSON.',
      { maxTokens: 6000, label: 'observeCoachFeedback', job: 'coaching.observeDebrief' }),
  },
  // coaching/reflective-conversation.service.js: the closing acknowledgement after her answer
  acknowledgement: {
    job: 'coaching.acknowledgement', model: LUNA, mark: 'I wanted her to finish her thought.',
    keys: ['messages', 'model'],
    drive: async () => {
      mockState.row = {
        user_id: 'u-1',
        conversation_state: {
          current_state: 'REFLECTIVE_QUESTION_1', conversation_language: 'en',
          questions: [{ question_number: 1, question: 'What were you weighing up when you paused?', answer: null }],
          questions_answered: 0,
        },
      };
      // eslint-disable-next-line global-require
      const Svc = require('../../bot/shared/services/coaching/reflective-conversation.service');
      await Svc.handleReflectiveResponse('cs-1', null, 'I wanted her to finish her thought.', 'text', 'en', { silent: true });
    },
  },
  // coaching-card/commitment-card.service.js generateCommitmentCard: the card, then (its words came back in English
  // for an Urdu teacher) localisePair, which moves them into her language
  card: {
    job: 'coaching.commitmentCard', model: LUNA, mark: 'leave space for the children',
    keys: ['messages', 'model', 'response_format'],
    drive: () => driveCard(),
  },
  localise: {
    job: 'coaching.cardLocalise', model: LUNA, mark: 'Translate the following two teacher-coaching messages',
    keys: ['messages', 'model', 'response_format'],
    drive: () => driveCard(),
  },
  // observe2/moments.js defaultLlm: completeJson under the moments' own job, at its 16,000 tokens
  moments: {
    job: 'observe2.moments', model: LUNA, mark: 'MOMENTS-PROMPT',
    keys: ['max_completion_tokens', 'messages', 'model', 'response_format'],
    drive: () => gpt5().completeJson('MOMENTS-PROMPT: list the moments as JSON.',
      { maxTokens: 16000, label: 'observe2.moments', job: 'observe2.moments' }),
  },
  // video-reco/select.js pick: completeJson at 4,000 with the job's own low reasoning effort
  videoReco: {
    job: 'coaching.videoReco', model: LUNA, mark: 'VIDEO-RECO-PROMPT',
    keys: ['max_completion_tokens', 'messages', 'model', 'reasoning', 'response_format'],
    drive: () => require('../../bot/shared/services/coaching/video-reco/select') // eslint-disable-line global-require
      .pick({ prompt: 'VIDEO-RECO-PROMPT: pick one clip as JSON.' }),
  },
};

function driveCard() {
  // eslint-disable-next-line global-require
  return require('../../bot/shared/services/coaching/coaching-card/commitment-card.service').generateCommitmentCard(
    { framework: 'oecd', strengths: [{ title: 'Warm tone' }],
      growth_opportunities: [{ area: 'Wait time', observation: 'She rephrased before the children finished', strategies: ['Pause after a question'] }] },
    { questions: [{ question_number: '3', question: 'What will you try?', answer: 'I want to leave space for the children to think first.' }] },
    'ur', { teacherName: 'Asha' },
  );
}

/** The requests one drive of a site sent to OpenRouter, in order. */
async function sent(site, opts) {
  await load(opts);
  await SITES[site].drive();
  return mockState.or.filter((p) => JSON.stringify(p.messages).includes(SITES[site].mark));
}

// ---------------------------------------------------------------------------------------------------------------------
describe('the registry', () => {
  test.each(Object.entries(MOVED_JOBS))('%s defaults to %s, a model id a settings row can also name', (job, model) => {
    delete process.env.VIDEO_RECO_MODEL; // coaching.videoReco's own variable still overrides its default
    jest.resetModules();
    jest.dontMock(REGISTRY);
    const { modelFor, JOBS, isModel } = require(REGISTRY); // eslint-disable-line global-require
    expect(modelFor(job)).toBe(model);
    expect(JOBS[job].default).toBe(model);
    expect(isModel(model)).toBe(true);
  });

  test('nothing behind a moved job names gpt-5-mini', () => {
    jest.resetModules();
    jest.dontMock(REGISTRY);
    const { fallbackForJob, JOBS } = require(REGISTRY); // eslint-disable-line global-require
    for (const job of Object.keys(MOVED_JOBS)) {
      expect(String(fallbackForJob(job))).not.toMatch(/gpt-5-mini/);
      expect(JOBS[job].default).not.toMatch(/gpt-5-mini/);
    }
  });

});

describe('lesson scoring (coaching.pedagogy, held for its own decision)', () => {
  const MARK = 'PEDAGOGY-TRANSCRIPT';
  // gpt5-mini.service.js analyzePedagogy, as analysis-processor calls it (a framework module, no plan)
  const score = () => gpt5().analyzePedagogy(`[00:00] Teacher: ${MARK} good morning.`, { language: 'en' }, null,
    require('../../bot/shared/services/coaching/frameworks/fico-framework')); // eslint-disable-line global-require
  const scoringCalls = () => mockState.or.filter((p) => JSON.stringify(p.messages).includes(MARK));

  test('goes out as openai/gpt-5.4-mini at low reasoning effort, with no other field added', async () => {
    await load();
    await score();
    const [req, ...more] = scoringCalls();
    expect(more).toHaveLength(0);
    expect(req.model).toBe(`openai/${MINI54}`);
    expect(req.reasoning).toEqual({ effort: 'low' });
    expect(req.max_completion_tokens).toBe(16000);
    expect(Object.keys(req).sort()).toEqual(['max_completion_tokens', 'messages', 'model', 'reasoning']);
  });

  test("moved to Claude by a settings row: the effort goes with it, and the hand-back is the call site's request", async () => {
    await load();
    await score();
    const unmoved = scoringCalls();
    await load({ rows: [{ key: 'llm_per_job', value: { 'coaching.pedagogy': HAIKU } }] });
    await score();
    const moved = scoringCalls();
    expect(moved.map((p) => p.model)).toEqual([HAIKU, `openai/${MINI54}`]);
    expect(moved[0].reasoning).toEqual({ effort: 'low' });
    expect(moved[1]).toEqual(unmoved[0]);
  });

  test("the session's recorded cost is what OpenRouter billed, not an estimate at gpt-5-mini's rates", async () => {
    await load();
    const res = await score();
    expect(res.usage.cost).toBe(0.0001); // the stub's billed usage.cost
    const { _calculateCost } = gpt5();
    expect(_calculateCost.call(gpt5(), { prompt_tokens: 1000000, completion_tokens: 1000000, cost: 1.23 })).toBe(1.23);
    // a lane that reports no billed cost keeps the old estimate
    expect(_calculateCost.call(gpt5(), { prompt_tokens: 1000000, completion_tokens: 0 })).toBe(0.25);
  });
});

describe('on the wire, the request each call site sends', () => {
  test.each(Object.keys(SITES))('%s: openai/<its new model>, and only the model id differs from what gpt-5-mini was sent', async (site) => {
    const { model, keys } = SITES[site];
    const before = await sent(site, { retired: true });
    const now = await sent(site);
    expect(before.map((p) => p.model)).toEqual([`openai/${RETIRED}`]);
    expect(now.map((p) => p.model)).toEqual([`openai/${model}`]);
    expect({ ...now[0], model: null }).toEqual({ ...before[0], model: null });
    // The call site's own fields and no others: no temperature, no reasoning, no limit it did not set.
    expect(Object.keys(now[0]).sort()).toEqual(keys);
  });
});

describe('the switch', () => {
  test.each([
    ['narrative', HAIKU], ['sectionLines', HAIKU], ['enhance', HAIKU],
    ['observeDebrief', SONNET], ['acknowledgement', SONNET], ['notes', SONNET],
    ['card', SONNET], ['localise', SONNET],
  ])('%s moved to %s by a settings row: a cut-off answer is handed back to its new model, the request untouched', async (site, claude) => {
    const { job, model } = SITES[site];
    const unmoved = await sent(site);
    const moved = await sent(site, { rows: [{ key: 'llm_per_job', value: { [job]: claude } }] });
    expect(moved.map((p) => p.model)).toEqual([claude, `openai/${model}`]);
    expect(moved[1]).toEqual(unmoved[0]);
  });

  test('the kill switch puts a moved job back on its new registry model, never on gpt-5-mini', async () => {
    const rows = [{ key: 'llm_per_job', value: { 'coaching.enhance': HAIKU } }, { key: 'llm_kill_switch', value: true }];
    expect((await sent('enhance', { rows })).map((p) => p.model)).toEqual([`openai/${LUNA}`]);
  });
});
