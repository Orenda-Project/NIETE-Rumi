/**
 * bd-lk7e3f.32.25.1: a recording whose transcript got stuck is cut into pieces with the real ffmpeg (the root suite stubs
 * fluent-ffmpeg on purpose). The pieces are WAV because theirs are exactly the lengths asked for: FLAC pieces carry wrong
 * lengths and MP3 pieces are padded, and every word's time in the lesson is counted from where its piece starts.
 *
 * Run: cd bot && npx jest tests/services/bd-lk7e3f.32.25.1-cut-recording
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const AudioService = require('../../shared/services/audio.service');

const SECONDS = 400;
const seconds = (file) => (fs.statSync(file).size - 44) / 32000; // 16 kHz, mono, 16 bits
let dir;

/** A tone of `length` seconds: 8 kHz, mono, 8 bits. */
function writeWav(file, length) {
  const rate = 8000; const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + length * rate, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(length * rate, 40);
  fs.writeFileSync(file, Buffer.concat([head, Buffer.from(Array.from({ length: length * rate }, (_, i) => (i % 20 < 10 ? 200 : 128)))]));
}

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cut-recording-')); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

test('cuts at the given seconds, in order, and loses nothing', async () => {
  const lesson = path.join(dir, 'lesson.wav'); writeWav(lesson, SECONDS);
  const pieces = path.join(dir, 'pieces'); fs.mkdirSync(pieces);
  const files = await AudioService._cutAudio(lesson, [150.5, 300], pieces);
  expect(files.map((f) => Math.round(seconds(f) * 10) / 10)).toEqual([150.5, 149.5, 100]);
  expect(files.reduce((n, f) => n + seconds(f), 0)).toBeCloseTo(SECONDS, 1);

  const more = await AudioService._cutAudio(files[2], [50], pieces); // a piece cut again, into the same folder
  expect(more.map((f) => Math.round(seconds(f)))).toEqual([50, 50]);
  expect(new Set([...files, ...more]).size).toBe(5);
  expect(files.every((f) => fs.existsSync(f))).toBe(true);
}, 30000);

test('a file that is not a recording is an error, not an empty list', async () => {
  const broken = path.join(dir, 'broken.ogg'); fs.writeFileSync(broken, 'not a recording');
  const pieces = path.join(dir, 'pieces'); fs.mkdirSync(pieces);
  await expect(AudioService._cutAudio(broken, [60], pieces)).rejects.toThrow();
}, 30000);
