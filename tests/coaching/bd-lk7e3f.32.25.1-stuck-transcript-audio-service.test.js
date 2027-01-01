/**
 * bd-lk7e3f.32.25.1: AudioService.transcribe never returns a transcript in which the model got stuck.
 *
 * The rules live in stuck-transcript.js (its own test). Here the real chain runs: transcribe → _transcribeOnce → the
 * suppliers in turn → the pieces. Only the network and the ffmpeg process are faked; the real ffmpeg is covered by
 * bot/tests/services/bd-lk7e3f.32.25.1-cut-recording.test.js.
 */

const mockCuts = []; // every cut: {input, at}
jest.mock('../../bot/shared/utils/constants', () => {
  const nodeFs = require('fs'); const nodeOs = require('os'); const nodePath = require('path');
  return {
    ...jest.requireActual('../../bot/shared/utils/constants'),
    TEMP_DIR: nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'stuck-transcript-')),
  };
});
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), LOGS_DIR: '/tmp' }));
jest.mock('form-data', () => class { append(_name, stream) { this.path = stream.path; stream.on('error', () => {}); } getHeaders() { return {}; } });
// An ffmpeg that "cuts": a file holds the seconds it covers ("0-400"), and so does every piece of it.
jest.mock('fluent-ffmpeg', () => {
  const nodeFs = require('fs');
  const ffmpeg = jest.fn((input) => {
    const on = {}; let at = [];
    const c = { noVideo: () => c, audioFrequency: () => c, audioChannels: () => c, on: (ev, fn) => { on[ev] = fn; return c; } };
    c.outputOptions = (list) => { at = list[list.indexOf('-segment_times') + 1].split(',').map(Number); return c; };
    c.save = (pattern) => {
      mockCuts.push({ input, at });
      const [from, to] = nodeFs.readFileSync(input, 'utf8').split('-').map(Number); const edges = [0, ...at, to - from];
      for (let i = 0; i + 1 < edges.length; i += 1) nodeFs.writeFileSync(pattern.replace('%03d', String(i).padStart(3, '0')), `${from + edges[i]}-${from + edges[i + 1]}`);
      setImmediate(() => on.end());
      return c;
    };
    return c;
  });
  ffmpeg.setFfmpegPath = jest.fn(); ffmpeg.setFfprobePath = jest.fn();
  ffmpeg.ffprobe = jest.fn((file, cb) => { const [from, to] = nodeFs.readFileSync(file, 'utf8').split('-').map(Number); cb(null, { format: { duration: to - from } }); });
  return ffmpeg;
});

const fs = require('fs');
const path = require('path');
const axios = require('axios'); // tests/__mocks__/axios.js
const { TEMP_DIR } = require('../../bot/shared/utils/constants');
const { logToFile } = require('../../bot/shared/utils/logger');
const { DEBRIEF_ROLES } = require('../../bot/shared/services/speaker-roles');
const AudioService = require('../../bot/shared/services/audio.service');
const childTest = require('../../bot/shared/services/child-test/scoring/stt');
const Reading = require('../../bot/shared/services/reading/transcription.service');

const lessonFile = path.join(TEMP_DIR, 'lesson.ogg'); // 400 s: two pieces of 200 s, then three of 67 s from each
const say = (words, { at = 0, rate = 2, speaker = '1' } = {}) => words.map((w, i) => ({
  text: `${w} `, start_ms: Math.round((at + i / rate) * 1000), end_ms: Math.round((at + (i + 0.9) / rate) * 1000), speaker, language: 'ur', confidence: 0.98,
}));
const words = (n, name) => Array.from({ length: n }, (_, i) => `${name}${i}`);
const heard = (tokens) => ({ text: tokens.map((t) => t.text).join(''), language: 'ur', tokens });
const loop = heard(say(Array(400).fill('fi')));
const healthy = (name) => heard([...say(words(60, name)), ...say(words(20, `${name}bacha`), { at: 40, speaker: '2' })]);

let uploads; // every file sent to Soniox, in order: {id, span}
let attempt; // what Soniox answers: (span, {model, diarization, language, roles}) => answer, or a throw
const left = () => fs.readdirSync(TEMP_DIR).filter((f) => f.startsWith('stuck-'));

beforeAll(() => fs.writeFileSync(lessonFile, '0-400'));
afterAll(() => { jest.restoreAllMocks(); fs.rmSync(TEMP_DIR, { recursive: true, force: true }); });
beforeEach(() => {
  jest.clearAllMocks(); uploads = []; mockCuts.length = 0;
  axios.delete.mockResolvedValue({ data: {} });
  axios.post.mockImplementation(async (url, form) => {
    const id = `file-${uploads.length + 1}`; uploads.push({ id, span: fs.readFileSync(form.path, 'utf8') });
    return { data: { id } };
  });
  jest.spyOn(AudioService, '_attemptTranscription').mockImplementation(async (fileId, model, timeout, diarization, language, roles) => (
    attempt(uploads.find((u) => u.id === fileId).span, { model, diarization, language, roles })));
  jest.spyOn(AudioService, '_transcribeWithWhisper').mockRejectedValue(new Error('not expected'));
});
const spans = () => uploads.map((u) => u.span.split('-').map(Math.round).join('-'));

test('a healthy transcript comes back as the very same object: one upload, nothing cut', async () => {
  const first = healthy('sabaq'); attempt = async () => first;
  await expect(AudioService.transcribe(lessonFile, true)).resolves.toBe(first);
  expect(spans()).toEqual(['0-400']); expect(mockCuts).toEqual([]);
});

test('a stuck transcript is replaced by what the pieces say, with speakers and times of the whole lesson', async () => {
  attempt = async (span) => ({ '0-400': loop, '0-200': healthy('pehla'), '200-400': healthy('doosra') }[span]);
  const got = await AudioService.transcribe(lessonFile, true);
  expect(spans()).toEqual(['0-400', '0-200', '200-400']);
  expect(got.text).not.toMatch(/\bfi\b/);
  expect(got.text).toMatch(/^\[00:00\] Teacher \(UR\): pehla0 pehla1/);
  expect(got.text).toMatch(/\[03:20\] Teacher \(UR\): doosra0/);
  expect(got.text).toMatch(/\[04:00\] Student \(UR\): doosrabacha0/);
  expect(got.tokens).toHaveLength(160);
  expect(got.tokens.find((t) => t.text.trim() === 'doosra0').start_ms).toBe(200000);
  expect(typeof got.language).toBe('string');
});

test('nothing is left behind: every upload is deleted at Soniox, and the pieces on the disk are removed', async () => {
  attempt = async (span) => (span === '0-400' ? loop : healthy('a'));
  await AudioService.transcribe(lessonFile, true);
  expect(uploads).toHaveLength(3);
  expect(axios.delete.mock.calls.map(([url]) => url.split('/').pop()).sort()).toEqual(['file-1', 'file-2', 'file-3']);
  expect(left()).toEqual([]); expect(fs.existsSync(lessonFile)).toBe(true);
});

test('the speakers of a debrief stay neutral: two adults cannot be told apart from one piece to the next', async () => {
  const asked = []; attempt = async (span, options) => { asked.push(options); return span === '0-400' ? loop : healthy('baat'); };
  const got = await AudioService.transcribe(lessonFile, true, null, DEBRIEF_ROLES);
  expect(asked).toHaveLength(3); // the pieces are asked for exactly as the debrief was
  for (const o of asked) expect(o).toMatchObject({ diarization: true, language: null, roles: DEBRIEF_ROLES });
  expect(got.text).toMatch(/Speaker 1 \(UR\): baat0/); expect(got.text).toMatch(/Speaker 2 \(UR\): baatbacha0/);
  expect(got.text).not.toMatch(/Coach|Teacher|Student/);
});

test('Whisper hears only what Soniox still gets stuck on, or does not answer, in one-minute pieces', async () => {
  const whisper = []; const text = words(50, 'akhir').join(' ');
  AudioService._transcribeWithWhisper.mockImplementation(async (file) => { whisper.push(fs.readFileSync(file, 'utf8')); return { text, language: 'ur', tokens: [], source: 'whisper' }; });
  attempt = async (span) => {
    if (span === '0-400' || span === '0-200') return loop;
    if (span === '200-400') throw new Error('busy');
    return span.startsWith('0-') ? loop : healthy(`p${span.split('.')[0]}x`);
  };
  const got = await AudioService.transcribe(lessonFile, true);
  expect(new Set(spans())).toEqual(new Set(['0-400', '0-200', '200-400', '0-67', '67-133', '133-200', '200-267', '267-333', '333-400']));
  expect(whisper.map((s) => s.split('-').map(Math.round).join('-'))).toEqual(['0-67']);
  expect(got.tokens.filter((t) => t.text.includes('akhir'))).toHaveLength(50);
  expect(got.text).not.toMatch(/\bfi\b/);
});

test('when nothing helps the transcription fails, and no piece is left on the disk', async () => {
  attempt = async () => loop;
  const err = await AudioService.transcribe(lessonFile, true).catch((e) => e);
  expect(err.code).toBe('TRANSCRIPT_STUCK');
  expect(err.message).not.toMatch(/timeout|took too long|network|connection/); // the words the coaching code picks its message by
  expect(left()).toEqual([]);
});

test('a rescued transcript in Devanagari still goes through the forced-Urdu retry', async () => {
  attempt = async (span, { language }) => {
    if (language === 'ur') return healthy('theek');
    return span === '0-400' ? loop : heard(say(words(60, 'नमस्ते')));
  };
  const got = await AudioService.transcribe(lessonFile, true);
  expect(got.devanagariRetried).toBe(true); expect(got.text).toMatch(/theek0/);
});

test('without speaker labels the answer is plain text, as it is today', async () => {
  const plain = (name) => heard(say(words(60, name)).map(({ speaker, ...t }) => t));
  attempt = async (span) => ({ '0-400': loop, '0-200': plain('pehla'), '200-400': plain('doosra') }[span]);
  const got = await AudioService.transcribe(lessonFile, false);
  expect(got.text.split(/\s+/).slice(59, 61)).toEqual(['pehla59', 'doosra0']);
  expect(got.text).not.toMatch(/Teacher|\[/);
});

test('a long voice note goes the same way', async () => {
  attempt = async (span) => ({ '0-400': loop, '0-200': heard(say(words(60, 'pehla'))), '200-400': heard(say(words(60, 'doosra'))) }[span]);
  const got = await AudioService.transcribeWithLanguagePreference(lessonFile, 'ur');
  expect(got.engine).toBe('soniox'); expect(got.text).toMatch(/pehla0/); expect(got.text).toMatch(/doosra59/); expect(got.text).not.toMatch(/\bfi\b/);
});

// A child is marked from each word's time and speaker. Pieces can swap the speakers, and Whisper's words have no times.
describe('a child is marked from what the supplier wrote, stuck or not', () => {
  const asHeard = () => { expect(spans()).toEqual(['0-400']); expect(mockCuts).toEqual([]); expect(AudioService._transcribeWithWhisper).not.toHaveBeenCalled(); };
  beforeEach(() => { attempt = async () => loop; });

  test('a block of the child test', async () => {
    const block = await childTest.transcribe(lessonFile, 'ur', 400);
    expect(block.tokens).toBe(loop.tokens); asHeard();
  });

  test('a reading', async () => {
    const copy = path.join(TEMP_DIR, 'reading.ogg'); fs.writeFileSync(copy, '0-400'); // it deletes its own copy
    jest.spyOn(Reading, 'downloadAudio').mockResolvedValue(copy);
    const process = jest.spyOn(Reading, 'processTranscription').mockResolvedValue({});
    await Reading.transcribeReading('reading-1', 'https://files.example/reading.ogg', 'ur');
    expect(process.mock.calls[0][0]).toBe(loop); asHeard();
  });
});

test('a lesson that only Whisper can hear keeps the shape of a Whisper answer', async () => {
  attempt = async (span) => { if (span === '0-400') return loop; throw new Error('down'); };
  AudioService._transcribeWithWhisper.mockImplementation(async () => ({ text: 'acha bachon', language: 'ur', tokens: [], source: 'whisper' }));
  await expect(AudioService.transcribe(lessonFile, true)).resolves.toEqual({ text: Array(6).fill('acha bachon').join(' '), language: 'ur', tokens: [], source: 'whisper' });
});

test('each step leaves one line in the log, with its level and numbers', async () => {
  attempt = async (span) => (span === '0-400' ? loop : healthy('a'));
  await AudioService.transcribe(lessonFile, true);
  const lines = logToFile.mock.calls.filter(([, data]) => String(data && data.event).startsWith('transcription.stuck.'));
  expect(lines.map(([, data, level]) => [level, data.event])).toEqual([['warn', 'transcription.stuck.found'], ['info', 'transcription.stuck.rescued']]);
  expect(lines[0][1]).toMatchObject({ words: 400, sharePct: 100, seconds: 400 });
  expect(lines[1][1]).toMatchObject({ pieces: 2, lastResort: 0, sharePct: 0 });
});
