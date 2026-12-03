/**
 * bd-ehz254.28 — the quiz page never leaves AudioContext.resume()'s promise unhandled.
 *
 * Production (niete-logs, 1-3 Dec 2026): web_quiz.error err 'Failed to start the audio device', src 'rej' (the
 * page's unhandledrejection listener), 62 times on 53 sittings. WebKit rejects resume() with that message when the
 * phone cannot start audio. wq.js called resume() bare in two places: waWake() (the Web Audio voice, voice_wa) and
 * sfx() (the right/wrong sounds). The page already copes with a context that stays suspended (playWa fails 'ctx'
 * and the child gets the words); only the promise was left loose.
 *
 * Runs the page's OWN sound + voice block, cut from the shipped file between its markers, in a vm with the audio
 * boundaries faked, and listens for unhandled rejections on the process.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'wq', 'wq.js'), 'utf8');
const START = SRC.indexOf('  /* ---------------- sound (off by default) + read-aloud');
const END = SRC.indexOf('  /* ---------------- tiny DOM helpers');
const CLIP = 'https://acct0123.r2.cloudflarestorage.com/b/quiz-audio/production/q-1.ogg?X-Amz-Signature=abc';
const DEVICE = 'Failed to start the audio device';

function harness() {
  const events = [];
  const clips = [];
  const ctxs = [];
  const listeners = {};
  const cls = new Set();
  class FakeAudio {
    constructor(url) { this.url = url; this.listeners = {}; clips.push(this); }
    set src(v) { this.url = v; }
    get src() { return this.url; }
    addEventListener(n, fn) { (this.listeners[n] = this.listeners[n] || []).push(fn); }
    play() { return new Promise(() => {}); }
    pause() {}
  }
  // A phone that cannot start its audio device: the context stays suspended and resume() rejects.
  class DeadCtx {
    constructor() { this.state = 'suspended'; this.destination = {}; this.currentTime = 0; ctxs.push(this); }
    resume() { return Promise.reject(new Error(DEVICE)); }
    decodeAudioData(buf, ok) { Promise.resolve({ duration: 1 }).then((b) => ok && ok(b)); }
    createBufferSource() { return { connect() {}, start() {}, stop() {} }; }
    createOscillator() { return { frequency: {}, connect() { return this; }, start() {}, stop() {} }; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() { return this; } }; }
  }
  const ctx = {
    LANG: 'en', VLANG: 'en', SOUND: true, ONE_VOICE: true, GAP_PHONE: false, GAP_SLOW: false,
    B: { voice_v2: false, voice_wa: true },
    ROOT: { classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c) } },
    speakable: () => true,
    ev: (name, data) => events.push({ name, data }),
    document: {
      visibilityState: 'visible',
      createElement: () => ({ canPlayType: () => 'probably' }),
      addEventListener: (n, fn) => { (listeners[n] = listeners[n] || []).push(fn); },
      removeEventListener: () => {},
    },
    location: { origin: 'https://quiz.example.test' },
    navigator: { connection: { effectiveType: '4g' } },
    Date: { now: () => 1000 },
    URL,
    Audio: FakeAudio,
    SpeechSynthesisUtterance: function SpeechSynthesisUtterance(t) { this.text = t; },
    speechSynthesis: { speak: () => {}, cancel: () => {}, getVoices: () => [] },
    setTimeout: () => 1,
    clearTimeout: () => {},
    fetch: (url, opts) => (opts && opts.headers && opts.headers.Range
      ? Promise.resolve({ status: 206, ok: true, headers: { get: () => 'audio/ogg' } })
      : Promise.resolve({ status: 200, ok: true, headers: { get: () => 'audio/ogg' }, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) })),
    AudioContext: DeadCtx,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(`${SRC.slice(START, END)}\nthis.speak = speak; this.sfx = sfx;`, ctx);
  const tap = () => (listeners.pointerdown || []).forEach((fn) => fn({}));
  return { ctx, events, clips, ctxs, cls, tap };
}

const flush = async () => { for (let i = 0; i < 8; i += 1) await new Promise((r) => setImmediate(r)); };

let loose;
const onLoose = (reason) => { loose.push(String((reason && reason.message) || reason)); };
beforeEach(() => { loose = []; process.on('unhandledRejection', onLoose); });
afterEach(() => { process.removeListener('unhandledRejection', onLoose); });

test('the cut covers both callers of resume()', () => {
  expect(START).toBeGreaterThan(0);
  expect(END).toBeGreaterThan(START);
  const block = SRC.slice(START, END);
  expect(block).toMatch(/function sfx\(/);
  expect(block).toMatch(/function waWake\(/);
});

test('voice_wa: a clip refused by the element, on a phone whose audio device will not start — no unhandled rejection', async () => {
  const h = harness();
  h.ctx.speak('Which part of a plant takes in water?', CLIP, null, { qid: 'q1aaaaaaaa', part: 'q' });
  h.clips[0].error = { code: 4 };
  h.clips[0].onerror();
  await flush();
  h.tap(); // the child's tap tries to wake the context again
  await flush();
  expect(h.ctxs.length).toBeGreaterThan(0);
  expect(loose).toEqual([]);
  // the page still copes as before: the clip is reported as not played through Web Audio
  const wa = h.events.filter((e) => e.name === 'audio_wa');
  expect(wa.length).toBeGreaterThan(0);
  expect(wa[0].data.ok).toBe(false);
});

test('sfx: the right-answer sound on a phone whose audio device will not start — no unhandled rejection, no throw', async () => {
  const h = harness();
  expect(() => h.ctx.sfx('right')).not.toThrow();
  await flush();
  expect(loose).toEqual([]);
});
