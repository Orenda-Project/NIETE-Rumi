/**
 * bd-lk7e3f.32.14.10 (v106 group 7): OpenAI's tts-1 leaves the voice gateway's chain before OpenAI shuts it down on
 * 6 Jan 2027 (the user, 14 Dec 2026: "we can move these jobs ourselves robustly and let the team/job owners know").
 *
 * In NIETE production the chain was Soniox, then ElevenLabs, then OpenAI (TTS_PROVIDER=soniox, the default fallback
 * behind it). Over 14 Nov-14 Dec OpenAI spoke no voice note: Soniox spoke all but one, ElevenLabs that one (Axiom,
 * niete-logs, tts.synthesize.*). Soniox then ElevenLabs stays; when both fail the call takes the existing no-voice path
 * (TtsUnavailableError, the caller sends the words as text).
 *
 * The old fallback default named OpenAI, and the env template suggested writing it out ("elevenlabs,openai"), so a
 * deployment may still carry it: a fallback that names the retired voice is skipped quietly, not reported on every
 * call as a typo. A primary set to it is reported, as any name that is no provider.
 */

const fs = require('fs');
const path = require('path');

process.env.ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY || 'test-dummy';
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-dummy';

jest.mock('axios');
const mockSpeechCreate = jest.fn();
jest.mock('openai', () => jest.fn().mockImplementation(() => ({ audio: { speech: { create: mockSpeechCreate } } })));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn(), getCurrentCorrelationId: () => 'corr-test-1' }));

const axios = require('axios');
const { resolveChain, USE_CASES, PROVIDERS } = require('../../bot/shared/services/tts/routing');
const tts = require('../../bot/shared/services/tts');

const ROOT = path.join(__dirname, '..', '..');
const TTS_DIR = path.join(ROOT, 'bot', 'shared', 'services', 'tts');
const OTHER_OGG = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'tts', 'libopus-sine-1s.ogg'));
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: Buffer.from('{"message":"x"}') } });

const ENV_KEYS = ['TTS_PROVIDER', 'TTS_PROVIDER_COACHING', 'TTS_FALLBACK', 'SONIOX_API_KEY', 'SONIOX_TTS_API_KEY',
  'E2E_CASSETTE', 'E2E_CASSETTE_DIR', 'SUPABASE_URL'];
let saved;
beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  axios.post.mockReset();
  mockSpeechCreate.mockReset();
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

describe('v106: the chain is Soniox then ElevenLabs, with no OpenAI voice behind them', () => {
  test("production's setting (TTS_PROVIDER=soniox): Soniox then ElevenLabs, for every use case", () => {
    for (const useCase of Object.keys(USE_CASES)) {
      expect(resolveChain({ useCase, env: { TTS_PROVIDER: 'soniox' } }).chain).toEqual(['soniox', 'elevenlabs']);
    }
  });

  test('nothing set: ElevenLabs alone', () => {
    for (const useCase of Object.keys(USE_CASES)) expect(resolveChain({ useCase, env: {} }).chain).toEqual(['elevenlabs']);
  });

  test('OpenAI is no longer a provider', () => {
    expect(PROVIDERS).not.toContain('openai');
  });

  test('a fallback still naming the retired OpenAI voice is skipped quietly', () => {
    const r = resolveChain({ useCase: 'coaching', env: { TTS_PROVIDER: 'soniox', TTS_FALLBACK: 'elevenlabs,openai' } });
    expect(r.chain).toEqual(['soniox', 'elevenlabs']);
    expect(r.ignored).toEqual([]);
  });

  test('a primary set to the retired OpenAI voice is reported and the next setting decides', () => {
    const r = resolveChain({ useCase: 'coaching', site: 'closer', env: { TTS_PROVIDER_COACHING_CLOSER: 'openai', TTS_PROVIDER: 'soniox' } });
    expect(r.chain).toEqual(['soniox', 'elevenlabs']);
    expect(r.source).toBe('TTS_PROVIDER');
    expect(r.ignored).toEqual(['TTS_PROVIDER_COACHING_CLOSER=openai']);
  });
});

describe('v106: the gateway never reaches tts-1', () => {
  test('Soniox and ElevenLabs both failing takes the no-voice path, and the OpenAI voice is never called', async () => {
    process.env.TTS_PROVIDER = 'soniox';
    process.env.SONIOX_API_KEY = 'sk-test';
    axios.post.mockImplementation(async () => { throw httpError(500); });
    mockSpeechCreate.mockResolvedValue({ arrayBuffer: async () => OTHER_OGG });
    await expect(tts.synthesize({ text: 'hello', language: 'en', useCase: 'reading', site: 'feedback' }))
      .rejects.toMatchObject({ name: 'TtsUnavailableError' });
    let failures;
    try { await tts.synthesize({ text: 'hello', language: 'en', useCase: 'reading', site: 'feedback' }); } catch (e) { failures = e.failures; }
    expect(failures.map((f) => f.provider)).toEqual(['soniox', 'elevenlabs']);
    expect(mockSpeechCreate).not.toHaveBeenCalled();
  });

  test('a call pinned to the OpenAI voice is refused', async () => {
    await expect(tts.synthesize({ text: 'hello', language: 'en', useCase: 'reading', site: 'feedback', provider: 'openai' }))
      .rejects.toThrow(/unknown provider "openai"/);
  });

  test('no file of the gateway names tts-1 or loads an OpenAI voice provider', () => {
    const files = [];
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js')) files.push(p);
    });
    walk(TTS_DIR);
    const named = files.filter((f) => /['"]tts-1(-hd)?['"]|openai\.provider/.test(fs.readFileSync(f, 'utf8')));
    expect(named.map((f) => path.relative(ROOT, f))).toEqual([]);
    expect(fs.existsSync(path.join(TTS_DIR, 'providers', 'openai.provider.js'))).toBe(false);
  });
});
