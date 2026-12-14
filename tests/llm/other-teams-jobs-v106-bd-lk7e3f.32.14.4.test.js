/**
 * bd-lk7e3f.32.14.4 (v106 group 6) — the other teams' NIETE text jobs leave gpt-4o, gpt-4o-mini and the dated gpt-4o
 * family, which OpenAI retires on 14 Jan 2027 (the user, 14 Dec 2026: "we can move these jobs ourselves robustly and
 * let the team/job owners know about it accordingly").
 *
 * The rules (v104 RESULTS.md, checked on the main bot's twins against today's model): a message a teacher reads or
 * hears, a verdict, or generation from a fixed passage -> gpt-6-luna with room (the call's limit plus 4,000 for its
 * reasoning); generation from a teacher's free text, and extraction to JSON at temperature 0 to 0.1 -> gpt-5.4-mini.
 * Every NIETE job here is UNCHECKED on its own inputs (no traffic, or nothing stored to rebuild); each moves by its
 * main-bot twin's evidence. On OpenAI's own API (the quiz lane, the transcript enhancer, call memory, the portal)
 * the field is max_completion_tokens and luna takes no temperature; through OpenRouter (llm-client) max_tokens stays
 * and the temperature is ignored for luna, as on the jobs already moved (fidelity backup, lp.extractText).
 *
 * Where a luna reply reaches a teacher as text, an empty reply now takes the call's existing failure path instead of
 * sending a blank message (as the main bot's encouragement line, #2842).
 *
 * Out of scope, and so allowed below: chat.completion's registry default (bd-lk7e3f.32.16, re-checked 13-15 Jan), the
 * platform default LLM_MODEL and its client fallback (a Railway setting, named for the user), an offline render
 * script, a stored label in the portal (no call), and the photo-to-plan files (stripped on sandbox; their staging and
 * main copies move in the staging step).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const RETIRING = /['"`](?:openai\/)?gpt-(?:4o(?:-mini)?|4\.1(?:-mini)?)(?:-\d{4}-\d{2}-\d{2})?['"`]/;

// Lines that may still name a retiring model, each with its reason.
const ALLOWED = [
  { file: 'bot/shared/config/model-registry.js', re: /'chat\.completion'/, why: 'bd-lk7e3f.32.16: re-checked 13-15 Jan' },
  { file: 'bot/shared/config/model-registry.js', re: /env: 'LLM_MODEL', default: 'openai\/gpt-4o'/, why: 'the platform default; a Railway setting' },
  { file: 'bot/shared/services/llm-client.js', re: /DEFAULT_MODEL = process\.env\.LLM_MODEL \|\| 'openai\/gpt-4o'/, why: 'the platform default fallback' },
  { file: 'dashboard/index.js', re: /modelUsed: 'gpt-4o-mini'/, why: 'a stored label; the AMA service makes no call' },
  { file: 'bot/scripts/render/render-v7-lp.js', re: /model: 'openai\/gpt-4o'/, why: 'an offline render script' },
  { file: 'bot/shared/services/pic-to-lp/classifier.service.js', re: /PIC_LP_CLASSIFIER_MODEL/, why: 'stripped on sandbox; staging and main move in the staging step' },
  { file: 'bot/shared/services/pic-to-lp/metadata-extractor.service.js', re: /PIC_LP_EXTRACTOR_MODEL/, why: 'stripped on sandbox; staging and main move in the staging step' },
];

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) { if (!/^(tests?|__tests__)$/.test(name)) walk(p, out); }
    else if (/\.js$/.test(name) && !/\.test\.js$/.test(name)) out.push(p);
  }
  return out;
}

// The call object (from its `.create({` line to the closing brace) that contains the first line `matcher` picks;
// a number picks the n-th `.create({` call in the file instead (for calls with no job label).
function callObject(rel, matcher) {
  const lines = read(rel).split('\n');
  let at = -1;
  if (typeof matcher === 'number') {
    let seen = 0;
    at = lines.findIndex((l) => /\.create\(\{\s*$/.test(l) && seen++ === matcher);
  } else at = lines.findIndex((l) => matcher(l));
  if (at < 0) throw new Error(`${rel}: no line matching ${matcher}`);
  let s = at; while (s > 0 && !/\.create\(\{\s*$/.test(lines[s])) s--;
  let depth = 0; let e = s;
  for (; e < lines.length; e++) {
    for (const ch of lines[e].replace(/\/\/.*$/, '')) { if (ch === '{') depth++; else if (ch === '}') depth--; }
    if (depth <= 0 && e > s) break;
  }
  const body = lines.slice(s, e + 1).map((l) => l.replace(/\/\/.*$/, '')).join('\n');
  return { body, end: e, lines };
}
const field = (body, name) => { const m = body.match(new RegExp(`\\b${name}:\\s*([^,\\n]+)`)); return m ? m[1].trim() : null; };

const S = 'bot/shared/services/';
// [file, job label, model, kind]  kind: 'luna-or' (OpenRouter, limit +4000 or none), 'mini' (gpt-5.4-mini)
const OPENROUTER_SITES = [
  [S + 'reading-assessment.service.js', 'reading.assessLanguage', 'gpt-6-luna', 'luna-or', 4100],
  [S + 'reading-assessment.service.js', 'reading.assessGrade', 'gpt-6-luna', 'luna-or', 4080],
  [S + 'reading-assessment.service.js', 'reading.assessAudio', 'gpt-6-luna', 'luna-or', 4100],
  [S + 'reading/analysis.service.js', 'reading.analyse', 'gpt-6-luna', 'luna-or', 4150],
  [S + 'reading/analysis.service.js', 'reading.diagnosticSummary', 'gpt-6-luna', 'luna-or', 4300],
  [S + 'reading/analysis.service.js', 'reading.report', 'gpt-6-luna', 'luna-or', 4100],
  [S + 'reading/analysis.service.js', 'reading.reportEnhance', 'gpt-6-luna', 'luna-or', 4400],
  [S + 'reading/analysis.service.js', 'reading.sendResults', 'gpt-6-luna', 'luna-or', 4200],
  [S + 'reading/analysis.service.js', 'reading.comprehensionStart', 'gpt-6-luna', 'luna-or', 4100],
  [S + 'reading/analysis.service.js', 'reading.combinedReport', 'gpt-6-luna', 'luna-or', 4100],
  [S + 'reading/auto-level-orchestrator.service.js', 'reading.levelWelcome', 'gpt-6-luna', 'luna-or', 4250],
  [S + 'reading/auto-level-orchestrator.service.js', 'reading.levelPassed', 'gpt-6-luna', 'luna-or', 4200],
  [S + 'reading/auto-level-orchestrator.service.js', 'reading.levelRetry', 'gpt-6-luna', 'luna-or', 4150],
  [S + 'reading/auto-level-orchestrator.service.js', 'reading.levelTransition', 'gpt-6-luna', 'luna-or', 4180],
  [S + 'reading/auto-level-orchestrator.service.js', 'reading.levelLowest', 'gpt-6-luna', 'luna-or', 4180],
  [S + 'reading/comprehension.service.js', 'reading.comprehensionQuestions', 'gpt-6-luna', 'luna-or', null],
  [S + 'reading/comprehension.service.js', 'reading.evaluateText', 'gpt-6-luna', 'luna-or', null],
  [S + 'reading/comprehension.service.js', 'reading.evaluateAnswer', 'gpt-6-luna', 'luna-or', null],
  [S + 'reading/comprehension.service.js', 'reading.comprehensionGuidance', 'gpt-6-luna', 'luna-or', 4300],
  [S + 'reading/comprehension.service.js', 'reading.wordCategories', 'gpt-5.4-mini', 'mini', null],
  [S + 'reading/fluency.service.js', 'reading.fluencyMatch', 'gpt-6-luna', 'luna-or', 4500],
  [S + 'reading/passage-generation.service.js', 'reading.passageText', 'gpt-6-luna', 'luna-or', 'wordCount * 4 + 4000'],
  [S + 'reading/report.service.js', 'reading.translate', 'gpt-6-luna', 'luna-or', 4100],
  [S + 'reading/voice-feedback.service.js', 'reading.voiceFeedback', 'gpt-6-luna', 'luna-or', 4500],
  ['bot/shared/utils/word-grid-generator.js', 'reading.wordGrid', 'gpt-6-luna', 'luna-or', 4500],
  [S + 'exam-checker/grading.service.js', 'exam.grade', 'gpt-6-luna', 'luna-or', 4500],
];

describe('v106: no NIETE line still names a retiring text model (bd-lk7e3f.32.14.4)', () => {
  test('every remaining mention is on the allowed list, with its reason', () => {
    const offenders = [];
    for (const top of ['bot', 'dashboard']) {
      for (const abs of walk(path.join(ROOT, top))) {
        const rel = path.relative(ROOT, abs).split(path.sep).join('/');
        fs.readFileSync(abs, 'utf8').split('\n').forEach((line, i) => {
          if (/^\s*(\/\/|\*)/.test(line) || !RETIRING.test(line)) return;
          if (ALLOWED.some((a) => a.file === rel && a.re.test(line))) return;
          offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
        });
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('v106: the registry gives each job its own model (no known job rides LLM_MODEL)', () => {
  const OLD = process.env.HCP_FEEDBACK_MODEL;
  beforeAll(() => { delete process.env.HCP_FEEDBACK_MODEL; jest.resetModules(); });
  afterAll(() => { if (OLD !== undefined) process.env.HCP_FEEDBACK_MODEL = OLD; });
  test.each([
    ['attendance.voiceExtract', 'gpt-5.4-mini'],
    ['hcp.feedback', 'gpt-6-luna'],
    ['quiz.generate', 'gpt-5.4-mini'],
    ['quiz.insight', 'gpt-6-luna'],
    ['quiz.session', 'gpt-6-luna'],
  ])('%s -> %s', (job, model) => {
    const { modelFor } = require('../../bot/shared/config/model-registry');
    expect(modelFor(job)).toBe(model);
  });
  test('the HCP feedback route reads its own registry line, not the platform default', () => {
    const { body } = callObject('dashboard/routes/hcp.routes.js', (l) => l.includes('llmResponse = await client.chat.completions.create({'));
    expect(body).toMatch(/modelFor\('hcp\.feedback'\)/);
    expect(body).not.toMatch(/getDefaultModel\(\)/);
    expect(field(body, 'max_tokens')).toBe('6000');
  });
});

describe('v106: each OpenRouter call names its new model, with room for luna', () => {
  test.each(OPENROUTER_SITES)('%s %s -> %s', (rel, job, model, kind, limit) => {
    const { body } = callObject(rel, (l) => l.includes(`job: '${job}'`));
    expect(field(body, 'model')).toBe(`'${model}'`);
    if (kind === 'luna-or' && limit !== null) expect(field(body, 'max_tokens')).toBe(String(limit));
    if (kind === 'luna-or' && limit === null) expect(field(body, 'max_tokens')).toBeNull();
  });
});

describe('v106: calls on OpenAI\'s own API take max_completion_tokens, and luna no temperature', () => {
  test.each([
    [S + 'quiz/quiz-report.service.js', (l) => l.includes("job: 'quiz.insight'"), '4150', false],
    [S + 'quiz/quiz-session.service.js', (l) => l.includes("job: 'quiz.session'"), '4250', false],
    [S + 'coaching/transcript-enhancer.service.js', 0, 'maxTokens + 4000', false],
    ['bot/shared/calls/call-memory.service.js', 0, '4500', false],
    ['dashboard/services/transcript-processor.service.js', 0, '16384', true],
  ])('%s', (rel, matcher, limit, keepsTemperature) => {
    const { body } = callObject(rel, matcher);
    expect(field(body, 'max_tokens')).toBeNull();
    expect(field(body, 'max_completion_tokens')).toBe(limit);
    if (keepsTemperature) expect(field(body, 'temperature')).not.toBeNull();
    else expect(body).not.toMatch(/\btemperature\b/);
  });
  test('call memory defaults to gpt-6-luna; name extraction and the portal parse to gpt-5.4-mini', () => {
    expect(read('bot/shared/calls/call-memory.service.js')).toMatch(/CALLS_MEMORY_MODEL \|\| 'gpt-6-luna'/);
    const n = callObject(S + 'name-extractor.service.js', 0);
    expect(field(n.body, 'model')).toBe("'gpt-5.4-mini'");
    expect(field(n.body, 'max_completion_tokens')).toBe('2000');
    expect(field(n.body, 'temperature')).toBe('0.1');
    const portal = read('dashboard/services/transcript-processor.service.js');
    expect((portal.match(/model: 'gpt-5\.4-mini'/g) || []).length).toBe(2);
  });
});

describe('v106: an empty luna reply takes the failure path, not a blank message', () => {
  afterEach(() => { jest.resetModules(); jest.dontMock('../../bot/shared/services/llm-client'); jest.dontMock('openai'); });
  function stubClient(content) {
    const client = { chat: { completions: { create: async () => ({ choices: [{ message: { content } }] }) } } };
    jest.doMock('../../bot/shared/services/llm-client', () => ({ getClient: () => client, withSpendRecording: (c) => c }));
    jest.doMock('openai', () => function OpenAI() { return client; });
  }
  test('the level welcome message rejects on an empty reply and passes a real one through', async () => {
    stubClient('   ');
    let Svc = require('../../bot/shared/services/reading/auto-level-orchestrator.service');
    await expect(Svc.generateWelcomeMessage('en')).rejects.toThrow(/reading\.levelWelcome: empty reply/);
    jest.resetModules(); stubClient(' Welcome! ');
    Svc = require('../../bot/shared/services/reading/auto-level-orchestrator.service');
    await expect(Svc.generateWelcomeMessage('en')).resolves.toBe('Welcome!');
  });
  test('the report translation gives its existing placeholder on an empty reply, and passes a real one through', async () => {
    stubClient('');
    let Svc = require('../../bot/shared/services/reading/report.service');
    await expect(Svc._translateToEnglish('kuch')).resolves.toBe('[Non-Latin text: 4 chars]');
    jest.resetModules(); stubClient(' something ');
    Svc = require('../../bot/shared/services/reading/report.service');
    await expect(Svc._translateToEnglish('kuch')).resolves.toBe('something');
  });
});

// Every other guard whose function can be called on its own: an empty reply rejects with the job's own error (the caller's
// existing catch handles it), or, where the function already had a failure value, returns that value. The remaining
// guards sit inside WhatsApp handlers and are covered by the static checks above.
describe('v106: each guarded reading and quiz function fails on an empty reply instead of returning blank text', () => {
  afterEach(() => { jest.resetModules(); jest.dontMock('../../bot/shared/services/llm-client'); jest.dontMock('openai'); });
  function stubClient(content) {
    const client = { chat: { completions: { create: async () => ({ choices: [{ message: { content } }] }) } } };
    jest.doMock('../../bot/shared/services/llm-client', () => ({ getClient: () => client, withSpendRecording: (c) => c }));
    jest.doMock('openai', () => function OpenAI() { return client; });
  }
  const R = '../../bot/shared/services/reading/';
  const CASES = [
    ['reading.levelPassed', R + 'auto-level-orchestrator.service', (m) => m.generatePassedMessage(2, 95, 'en')],
    ['reading.levelRetry', R + 'auto-level-orchestrator.service', (m) => m.generateRetryMessage(2, 60, 1, 3, 'en')],
    ['reading.levelTransition', R + 'auto-level-orchestrator.service', (m) => m.generateTransitionMessage(2, 1, 40, 'en')],
    ['reading.levelLowest', R + 'auto-level-orchestrator.service', (m) => m.generateLowestLevelMessage(1, 30, 'en')],
    ['reading.diagnosticSummary', R + 'analysis.service', (m) => m.generateDiagnosticSummary(
      { grade_level: 3, language: 'en' }, { wcpm: 50, wordAccuracy: 90, pronunciationAccuracy: 85 }, {},
      { benchmarkMin: 40, benchmarkMax: 60, status: 'on_track', percentile: 50 }, 'en')],
    ['reading.comprehensionGuidance', R + 'comprehension.service', (m) => m.generateComprehensionGuidance(
      { correctAnswers: 2, totalQuestions: 3, benchmarkStatus: { label: 'Developing' }, answers: [] }, 'en')],
    ['reading.voiceFeedback', R + 'voice-feedback.service', (m) => m.generateFeedbackScript(
      { grade_level: 3, wcpm: 50, accuracy_percentage: 90, grade_benchmark_min: 40, grade_benchmark_max: 60, on_track: true,
        language: 'en', comprehension_score: null }, 'Ayesha', 'Ali', 'en')],
    ['reading.passageText', R + 'passage-generation.service', (m) => m.generatePassageText('en', 'letters', 20, 1)],
    ['reading.wordGrid', '../../bot/shared/utils/word-grid-generator', (m) => m.generateRandomWords(14, 1, 'en')],
  ];
  test.each(CASES)('%s rejects with its own error on an empty reply', async (job, mod, call) => {
    stubClient('   ');
    const m = require(mod);
    await expect(call(m)).rejects.toThrow(new RegExp(`${job.replace('.', '\\.')}: empty reply`));
  });
  test('the quiz insight returns its existing null on an empty reply, and the tip on a real one', async () => {
    stubClient('');
    let Q = require('../../bot/shared/services/quiz/quiz-report.service');
    const quiz = { topic: 'Plants', grade: 'Class 3' };
    const stats = { avgScore: 70, masteredCount: 5, needsPracticeCount: 3 };
    await expect(Q._generateInsightBody(quiz, stats, 'en')).resolves.toBeNull();
    jest.resetModules(); stubClient(' Group the plants by need. ');
    Q = require('../../bot/shared/services/quiz/quiz-report.service');
    await expect(Q._generateInsightBody(quiz, stats, 'en')).resolves.toBe('Group the plants by need.');
  });
});
