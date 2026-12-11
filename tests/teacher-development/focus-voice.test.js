'use strict';
/**
 * Queue #444 (bd-edo026), operator 11 Dec: "Voice Note should also align on the focus, that goes without saying."
 * For a teacher named in app_settings.sd_focus the report's voice note speaks about the focus skill only, with the same
 * content as the focused report (where she is on the ladder, what was heard, the one step), through the same model job,
 * TTS and language as the live voice note. Everyone else's voice note is the live one, untouched.
 *
 * Real path: generateAndSendVoiceDebrief, the real switch reader (app_settings mocked) and the real focus voice;
 * mocked at the boundaries (llm-client, tts, whatsapp, r2, supabase) like bd-r2uzg1-18-10.
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
const mockCreate = jest.fn();
jest.mock('../../bot/shared/services/llm-client', () => ({ getClient: () => ({ chat: { completions: { create: (...a) => mockCreate(...a) } } }) }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({ sendMessage: jest.fn().mockResolvedValue(true), sendAudioFromUrl: jest.fn().mockResolvedValue(true) }));
jest.mock('../../bot/shared/storage/r2', () => ({ uploadVoiceDebrief: jest.fn().mockResolvedValue('https://r2.example/voice.mp3'), uploadReportImage: jest.fn(), uploadReportPDF: jest.fn() }));
jest.mock('../../bot/shared/services/tts', () => ({ synthesize: jest.fn().mockResolvedValue({ audio: Buffer.alloc(32000), mimeType: 'audio/ogg', extension: 'ogg', durationSec: 2 }) }));
let mockLang = 'en';
jest.mock('../../bot/shared/services/coaching/coaching-helpers.service', () => ({ determineOutputLanguage: jest.fn(async () => mockLang) }));
let mockRows;
let mockStored;
jest.mock('../../bot/shared/config/supabase', () => ({
  from: jest.fn((table) => {
    const chain = {
      update: jest.fn(() => chain), select: jest.fn(() => chain), eq: jest.fn(() => chain),
      single: jest.fn(() => Promise.resolve({ data: { analysis_data: mockStored }, error: null })),
      then: (resolve) => resolve({ data: table === 'app_settings' ? mockRows : null, error: null }),
    };
    return chain;
  }),
}));

const GPT5MiniService = require('../../bot/shared/services/gpt5-mini.service');
const U = '60530046-7ac3-4ea3-a976-b43c37c23213';
const V6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');

const TRANSCRIPT = '[00:10] Teacher (EN): What is half of ten? Who can tell me?\n[00:14] Student (EN): Five.';
const parts = (o) => ({ choices: [{ message: { content: JSON.stringify(o) } }], usage: { completion_tokens: 50 } });
const FOCUS_SCRIPT = { greeting: 'Hello, thank you for your lesson.', strength: 'On asking questions you are at Developing: you asked what half of ten is and Ali answered.', growth: 'Next time, ask one why question after an answer and wait.', closing: 'One step at a time. Well done.' };

function dc11(c1 = 2) {
  const lv = {};
  for (const c of V6.DC_CODES) lv[c] = { result: c === 'C1' ? c1 : 3, because: 'asked mostly closed questions', evidence: [{ time: '00:10', quote: 'What is half of ten?' }] };
  return { ...fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false), framework: 'fico17_v6' };
}
const OTHERS = () => V6.DC_CODES.filter((c) => c !== 'C1').map((c) => V6.indicator(c).name);
const session = (uid) => ({ user_id: uid, session_id: 's1', transcript_language: 'en', transcript_text: TRANSCRIPT, conversation_state: {}, users: { preferred_language: 'en' } });

let ReportGenerator; let tts; let focusCache;
beforeEach(() => {
  jest.clearAllMocks();
  mockLang = 'en';
  mockRows = [{ key: 'sd_focus', value: { [`user:${U}`]: true } }];
  mockStored = { sd_focus_report: { content: { heard: 'You asked what half of ten is and Ali answered in one word.', try_this: 'Ask one why question and wait for the answer.' } } };
  ReportGenerator = require('../../bot/shared/services/coaching/report-generator.service');
  tts = require('../../bot/shared/services/tts');
  focusCache = require('../../bot/shared/services/teacher-development/focus-config')._cache;
  if (focusCache && focusCache.reset) focusCache.reset();
});

describe('the report voice note of a teacher on the skill focus', () => {
  test('is written from the focus skill only: the model is shown that skill, its ladder step, what was heard and the one step', async () => {
    mockCreate.mockResolvedValueOnce(parts(FOCUS_SCRIPT));
    const live = jest.spyOn(GPT5MiniService, 'summarizeForVoiceDebrief');
    await ReportGenerator.generateAndSendVoiceDebrief(session(U), '920000000000', 'cs-1', dc11(2));
    expect(live).not.toHaveBeenCalled();
    expect(mockCreate).toHaveBeenCalledTimes(1);
    const req = mockCreate.mock.calls[0][0];
    const prompt = req.messages[0].content;
    expect(req.job).toBe('coaching.voiceDebrief');
    expect(prompt).toContain('Quality of Questions Asked by the Teacher');
    expect(prompt).toContain('Developing');
    expect(prompt).toContain('You asked what half of ten is and Ali answered in one word.'); // what the report said it heard
    expect(prompt).toContain('Ask one why question and wait for the answer.'); // the report's one step
    for (const n of OTHERS()) expect(prompt).not.toContain(n);
    expect(prompt).not.toMatch(/\b[CDF][1-8]\b/);
    expect(prompt).not.toMatch(/\d+\s*%/);
    live.mockRestore();
  });

  test('what is spoken is that script, through the same TTS call as the live note, and it is sent', async () => {
    mockCreate.mockResolvedValueOnce(parts(FOCUS_SCRIPT));
    const whatsapp = require('../../bot/shared/services/whatsapp.service');
    await ReportGenerator.generateAndSendVoiceDebrief(session(U), '920000000000', 'cs-1', dc11(2));
    expect(tts.synthesize).toHaveBeenCalledTimes(1);
    expect(tts.synthesize.mock.calls[0][0]).toMatchObject({ language: 'en', useCase: 'coaching', site: 'report_voicenote' });
    expect(tts.synthesize.mock.calls[0][0].text).toContain('ask one why question');
    expect(whatsapp.sendAudioFromUrl).toHaveBeenCalledTimes(1);
  });

  test('Urdu: the same, in Urdu, with the live voice rules (female first person, gender-neutral to the teacher)', async () => {
    mockLang = 'ur';
    mockCreate.mockResolvedValueOnce(parts({ greeting: 'السلام علیکم۔', strength: 'سوال پوچھنے میں آپ ابھی Developing پر ہیں۔', growth: 'اگلی بار ایک why سوال پوچھیں۔', closing: 'شاباش۔' }));
    await ReportGenerator.generateAndSendVoiceDebrief(session(U), '920000000000', 'cs-1', dc11(2));
    const prompt = mockCreate.mock.calls[0][0].messages[0].content;
    expect(prompt).toMatch(/Urdu/);
    expect(prompt).toContain(V6.indicatorText('C1', 'ur').name);
    expect(prompt).toContain('کر رہی ہوں');
    expect(tts.synthesize.mock.calls[0][0].language).toBe('ur');
  });

  test('a model that fails still gives a focus-only voice note, from the rubric words, never the all-skills one', async () => {
    mockCreate.mockRejectedValue(new Error('down'));
    const live = jest.spyOn(GPT5MiniService, 'summarizeForVoiceDebrief');
    await ReportGenerator.generateAndSendVoiceDebrief(session(U), '920000000000', 'cs-1', dc11(2));
    expect(live).not.toHaveBeenCalled();
    const spoken = tts.synthesize.mock.calls[0][0].text;
    expect(spoken).toContain('Quality of Questions Asked by the Teacher');
    for (const n of OTHERS()) expect(spoken).not.toContain(n);
    live.mockRestore();
  });

  test('the report image and the voice agree: no score or percentage is spoken', async () => {
    mockCreate.mockResolvedValueOnce(parts(FOCUS_SCRIPT));
    await ReportGenerator.generateAndSendVoiceDebrief(session(U), '920000000000', 'cs-1', dc11(2));
    expect(tts.synthesize.mock.calls[0][0].text).not.toMatch(/\d+\s*(%|percent|out of)/i);
  });
});

describe('everyone else\'s voice note is the live one', () => {
  test('another teacher: the live summarizeForVoiceDebrief runs, with the live prompt (no focus text), and no focus voice is built', async () => {
    mockCreate.mockResolvedValueOnce(parts(FOCUS_SCRIPT));
    const live = jest.spyOn(GPT5MiniService, 'summarizeForVoiceDebrief');
    await ReportGenerator.generateAndSendVoiceDebrief(session('someone-else'), '920000000000', 'cs-1', dc11(2));
    expect(live).toHaveBeenCalledTimes(1);
    const prompt = mockCreate.mock.calls[0][0].messages[0].content;
    expect(prompt).toMatch(/Create a 90-second voice message script summarizing this classroom observation/);
    expect(prompt).not.toMatch(/ONE skill/);
    live.mockRestore();
  });

  test('no sd_focus row: the live voice note for everyone', async () => {
    mockRows = [];
    if (focusCache && focusCache.reset) focusCache.reset();
    mockCreate.mockResolvedValueOnce(parts(FOCUS_SCRIPT));
    const live = jest.spyOn(GPT5MiniService, 'summarizeForVoiceDebrief');
    await ReportGenerator.generateAndSendVoiceDebrief(session(U), '920000000000', 'cs-1', dc11(2));
    expect(live).toHaveBeenCalledTimes(1);
    live.mockRestore();
  });

  test('the live voice prompt is byte-identical with and without the sd_focus row for another teacher', async () => {
    const run = async () => {
      mockCreate.mockClear(); mockCreate.mockResolvedValueOnce(parts(FOCUS_SCRIPT));
      await ReportGenerator.generateAndSendVoiceDebrief(session('someone-else'), '920000000000', 'cs-1', dc11(2));
      return mockCreate.mock.calls[0][0].messages[0].content;
    };
    const withRow = await run();
    mockRows = []; if (focusCache && focusCache.reset) focusCache.reset();
    const without = await run();
    expect(withRow).toBe(without);
  });
});

describe('on a branch without voice-grounding (staging and main until it is promoted)', () => {
  test('the focus voice still builds its script, with no grounding check', async () => {
    jest.resetModules();
    jest.doMock('../../bot/shared/services/coaching/voice-grounding', () => { throw new Error("Cannot find module '../../voice-grounding'"); }, { virtual: true });
    const { focusVoiceScript } = require('../../bot/shared/services/coaching/report-v2/focus-report/voice');
    mockCreate.mockResolvedValueOnce(parts(FOCUS_SCRIPT));
    const script = await focusVoiceScript({ userId: U, coachingSessionId: 'cs-1', analysis: dc11(2), transcript: TRANSCRIPT, language: 'en' });
    expect(script).toContain('ask one why question');
    expect(script.split('\n\n')).toHaveLength(4);
    jest.dontMock('../../bot/shared/services/coaching/voice-grounding');
  });
});
