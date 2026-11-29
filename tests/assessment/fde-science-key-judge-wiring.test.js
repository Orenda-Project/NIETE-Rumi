'use strict';
/**
 * bd-5jmnfj.34 (queue #442) — the G5 Science key judge inside a real paper run. With the switch on, one call of
 * another model family than the writer reads the written items' points; a point it flags sends its section back
 * once with the judge's note. With the switch off, no judge call is made and the paper is made as before.
 * Mocked at the boundary only: the vendor SDK, the book loader, the switch reader.
 */

const mockState = { logs: [], calls: [], on: false, judgeReply: { flags: [] } };

jest.mock('openai', () => function OpenAI() {
  return { chat: { completions: { create: async (params) => {
    mockState.calls.push(params);
    const user = params.messages[params.messages.length - 1].content;
    const judging = /You check the marking key/.test(user);
    if (judging && mockState.judgeReply === 'throw') throw new Error('judge down');
    const body = judging ? mockState.judgeReply : mockState.reply(user);
    return {
      choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(body) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1000, completion_tokens: 500, total_tokens: 1500, cost: 0.01 },
    };
  } } } };
});
jest.mock('@anthropic-ai/sdk', () => function Anthropic() { return { messages: { create: async () => { throw new Error('direct lane not used'); } } }; });
jest.mock('../../bot/shared/utils/model-cost', () => ({ recordModelCost: () => {} }));
jest.mock('../../bot/shared/config/supabase', () => ({ from: () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) }) }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: () => {} }));
jest.mock('../../bot/shared/config/feature-flags', () => ({
  ...jest.requireActual('../../bot/shared/config/feature-flags'),
  isFlagEnabled: async (key) => key === 'assessment_g5_science_key_judge_enabled' && mockState.on,
}));
// The stock science fixture predates the whole-paper and Science give-away checks (see fde-v24-giveaway-topup.test.js).
jest.mock('../../bot/shared/services/assessment/fde-g5-paper-giveaways', () => ({ paperGiveaways: () => [] }));
jest.mock('../../bot/shared/services/assessment/fde-science-giveaway-drop', () => ({ ...jest.requireActual('../../bot/shared/services/assessment/fde-science-giveaway-drop'), scienceGiverFlags: () => [] }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockState.logs.push(a) }));
jest.mock('../../bot/shared/services/e2e-cassette', () => ({ mode: () => 'off', wrapChatCompletions: () => {} }));
jest.mock('../../bot/shared/services/assessment/book-content.service', () => ({
  loadPageRangeContent: async ({ pageRanges }) => ({ content: '=== Page 10 ===\nPlants make food.', pageReference: String(pageRanges) }),
  loadChapterContent: async () => { throw new Error('not used'); },
}));

const fs = require('fs');
const path = require('path');

const science = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'fde', 'science.json'), 'utf8'));
mockState.reply = (prompt) => {
  const tree = { unseen: {} };
  for (const [category, types] of Object.entries(science.unseen)) {
    for (const [type, list] of Object.entries(types)) {
      const mine = JSON.parse(JSON.stringify(list.filter((q) => prompt.includes(`"slot": "${q.slot}"`))));
      if (mine.length) (tree.unseen[category] ||= {})[type] = mine;
    }
  }
  return tree;
};

const last = (p) => p.messages[p.messages.length - 1].content;
const isJudge = (p) => /You check the marking key/.test(last(p));
const NOTE = /A checker found these marking points/;
const family = (m) => String(m).split('/')[0];

async function run({ on, judgeReply = { flags: [] } }) {
  jest.resetModules();
  Object.assign(process.env, { OPENROUTER_API_KEY: 'or-key', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'test' });
  for (const k of ['LLM_PROVIDER', 'LLM_JOB_MODELS', 'LLM_FALLBACK_OFF', 'ASSESSMENT_GEN_MODEL', 'ASSESSMENT_GEN_MODEL_FDE', 'ASSESSMENT_REVIEW_MODEL']) delete process.env[k];
  Object.assign(mockState, { logs: [], calls: [], on, judgeReply });
  await require('../../bot/shared/config/model-settings').refresh();
  const Gen = require('../../bot/shared/services/assessment/assessment-generation.service');
  return Gen.generatePatternExam({ grade: 5, subject: 'science', pattern: 'fde_g5_2027',
    scope: { kind: 'fde', chapters: null, pages: null }, pageRanges: null, chapterNumber: null, requestId: 'req-key-judge' });
}

describe('G5 Science key judge in a paper run (bd-5jmnfj.34)', () => {
  test('switch off: no judge call, no judge note', async () => {
    const out = await run({ on: false });
    expect(out.examJson).toBeTruthy();
    expect(mockState.calls.filter(isJudge)).toHaveLength(0);
    expect(mockState.calls.some((p) => NOTE.test(last(p)))).toBe(false);
  });

  test('switch on: one judge call of another family; a flagged point sends its section back with the note', async () => {
    const out = await run({ on: true, judgeReply: { flags: [{ n: 1, point: 1, fault: 'vague', why: 'names nothing a child could state' }] } });
    expect(out.examJson).toBeTruthy();
    const judge = mockState.calls.filter(isJudge);
    expect(judge).toHaveLength(1);
    const writer = mockState.calls.find((p) => !isJudge(p)).model;
    expect(family(judge[0].model)).not.toBe(family(writer));
    const reasked = mockState.calls.filter((p) => NOTE.test(last(p)));
    expect(reasked.length).toBeGreaterThanOrEqual(1);
    expect(last(reasked[0])).toMatch(/too vague to mark/);
    expect(mockState.logs.some(([msg]) => msg === '[assessment] key judge flagged')).toBe(true);
  });

  test('switch on, judge finds nothing: no re-ask from it', async () => {
    await run({ on: true });
    expect(mockState.calls.filter(isJudge)).toHaveLength(1);
    expect(mockState.calls.some((p) => NOTE.test(last(p)))).toBe(false);
  });

  test('switch on, judge call fails: the paper is still made, nothing re-asked from it', async () => {
    const out = await run({ on: true, judgeReply: 'throw' });
    expect(out.examJson).toBeTruthy();
    expect(mockState.calls.some((p) => NOTE.test(last(p)))).toBe(false);
  });
});
