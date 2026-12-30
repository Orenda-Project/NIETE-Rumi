/**
 * Web quiz page voice: "does this phone have a voice?" asks about the QUIZ's voice language, not the page's
 * (public/wq/wq.js hasVoice and its callers).
 *
 * Runs the page's OWN voice block, cut from the shipped file between its markers, in a vm with the browser's audio
 * boundary faked (as web-quiz-voice-v2.service.test.js does), so each test executes the real speak().
 *
 * The bug (Nov 2026): hasVoice() tested the page language (LANG) while the phone voice speaks the quiz's voice
 * language (VLANG). An Urdu quiz on an English page, on a phone with an English voice and no Urdu one, was handed to the
 * phone as an ur-PK utterance it cannot read: no big words, no tap, a silent line. Every caller is covered here:
 * noteMissing (a part with no clip), speakTts (a clip that errors), phoneReads (the 5 s give-up, and the v2 hold).
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'wq', 'wq.js'), 'utf8');
const START = SRC.indexOf('  var player = null;');
const END = SRC.indexOf('  /* ---------------- tiny DOM helpers');

const UR_CLIP = 'https://acct0123.r2.cloudflarestorage.com/digital-coach-audio/quiz-audio/production/0b8f0c39-5d3c-4a7e-9a55-2d1f9e0a1b2c/ur/7d1e2c3b-4a5f-4e6d-8c7b-9a8b7c6d5e4f/q-sara-1a2b3c4d.ogg?X-Amz-Signature=abc';
const EN_VOICE = { lang: 'en-US' };
const UR_VOICE = { lang: 'ur-PK' };
const STEM = 'پودا پانی کہاں سے لیتا ہے؟';

// Production switches today: one_voice on, voice_gap_phone on, voice_gap_slow on, voice_v2 off.
function harness({ lang, vlang, voices, v2 = false }) {
  const events = [];
  const timers = [];
  const clips = [];
  const utts = [];
  const cls = new Set();
  const docListeners = {};
  let inGesture = false;
  class FakeAudio {
    constructor(url) { this.url = url; this.paused = true; this.listeners = {}; clips.push(this); }
    set src(v) { this.url = v; }
    get src() { return this.url; }
    addEventListener(name, fn) { (this.listeners[name] = this.listeners[name] || []).push(fn); }
    play() { this.paused = false; return new Promise(() => {}); }
    start() { (this.listeners.playing || []).forEach((f) => f()); if (this.onplaying) this.onplaying(); }
    pause() { this.paused = true; }
  }
  const ctx = {
    LANG: lang, VLANG: vlang, SOUND: true,
    ONE_VOICE: true, GAP_PHONE: true, GAP_SLOW: true,
    B: { voice_v2: v2 },
    ROOT: { classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c) } },
    speakable: (t) => /[A-Za-z0-9؀-ۿ]/.test(String(t || '')),
    ev: (name, data) => events.push({ name, data }),
    document: {
      visibilityState: 'visible',
      createElement: () => ({ canPlayType: () => 'probably' }),
      addEventListener: (n, fn) => { (docListeners[n] = docListeners[n] || []).push(fn); },
      removeEventListener: (n, fn) => { docListeners[n] = (docListeners[n] || []).filter((f) => f !== fn); },
    },
    location: { origin: 'https://quiz.example.test' },
    navigator: { connection: { effectiveType: '3g' } },
    Date: { now: () => 1000 },
    URL,
    Audio: FakeAudio,
    SpeechSynthesisUtterance: function SpeechSynthesisUtterance(text) { this.text = text; },
    speechSynthesis: { speak: (u) => utts.push(u), cancel: () => {}, getVoices: () => voices },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(`${SRC.slice(START, END)}\nthis.speak = speak;`, ctx);
  const runTimers = (ms) => timers.filter((t) => t.ms === ms && !t.ran).forEach((t) => { t.ran = true; t.fn(); });
  const tap = () => {
    inGesture = true;
    ['pointerdown', 'click'].forEach((n) => (docListeners[n] || []).slice().forEach((fn) => fn({ target: {} })));
    inGesture = false;
    runTimers(0);
  };
  const giveUps = () => timers.filter((t) => t.ms === 5000 || t.ms === 8000).map((t) => t.ms);
  return { ctx, events, clips, utts, cls, runTimers, tap, giveUps };
}
const META = { qid: 'q1aaaaaaaa', part: 'q' };

describe('noteMissing: a part with no clip shows big words when the phone has no voice for the QUIZ language', () => {
  test('Urdu quiz, English page, phone voices [en-US]: big words, no ur-PK utterance', () => {
    const h = harness({ lang: 'en', vlang: 'ur', voices: [EN_VOICE] });
    h.ctx.speak(STEM, null, null, META);
    expect(h.events.filter((e) => e.name === 'audio_missing')).toHaveLength(1);
    expect(h.cls.has('wq-novoice')).toBe(true);
    expect(h.utts.map((u) => u.lang)).toEqual([]);
  });
});

describe('speakTts: a clip that errors goes to the phone only when the phone has a voice for the QUIZ language', () => {
  test('Urdu quiz, English page, phone voices [en-US]: big words, no ur-PK utterance (production switches)', () => {
    const h = harness({ lang: 'en', vlang: 'ur', voices: [EN_VOICE] });
    h.ctx.speak(STEM, UR_CLIP, null, META);
    h.clips[0].error = { code: 2 };
    h.clips[0].onerror();
    expect(h.cls.has('wq-novoice')).toBe(true);
    expect(h.cls.has('wq-phonevoice')).toBe(false);
    expect(h.utts.map((u) => u.lang)).toEqual([]);
  });

  test('English quiz, Urdu page, phone voices [en-US]: the phone reads it in English, no big words', () => {
    const h = harness({ lang: 'ur', vlang: 'en', voices: [EN_VOICE] });
    h.ctx.speak('Where does a plant take in water?', UR_CLIP.replace('/ur/', '/en/'), null, META);
    h.clips[0].error = { code: 2 };
    h.clips[0].onerror();
    expect(h.cls.has('wq-novoice')).toBe(false);
    expect(h.utts.map((u) => u.lang)).toEqual(['en-US']);
  });

  test('control: Urdu quiz, English page, phone voices [en-US, ur-PK]: the phone still reads it in Urdu', () => {
    const h = harness({ lang: 'en', vlang: 'ur', voices: [EN_VOICE, UR_VOICE] });
    h.ctx.speak(STEM, UR_CLIP, null, META);
    h.clips[0].error = { code: 2 };
    h.clips[0].onerror();
    expect(h.cls.has('wq-novoice')).toBe(false);
    expect(h.utts.map((u) => u.lang)).toEqual(['ur-PK']);
  });
});

// The 5 s give-up asks phoneReads() only where a slow clip on a phone with no voice keeps the full 8 s; a page without
// that rule gives up at 5 s on every phone, so its two tests below have nothing to ask and are skipped.
const QUICK_ASKS_PHONE = /GAP_SLOW && phoneReads\(\)/.test(SRC.slice(START, END));

describe('phoneReads: the 5 s give-up and the v2 hold ask about the QUIZ language', () => {
  (QUICK_ASKS_PHONE ? test : test.skip)('v2 off: an Urdu clip on an English page, phone voices [en-US], keeps the full 8 s (no phone voice to hand it to)', () => {
    const h = harness({ lang: 'en', vlang: 'ur', voices: [EN_VOICE] });
    h.ctx.speak(STEM, UR_CLIP, null, META);
    expect(h.giveUps()).toEqual([8000]); // the give-up at 8 s; no 5 s hand-off to a phone with no Urdu voice
  });

  (QUICK_ASKS_PHONE ? test : test.skip)('control, v2 off: phone voices [en-US, ur-PK] still hands a slow Urdu clip to the phone at 5 s', () => {
    const h = harness({ lang: 'en', vlang: 'ur', voices: [EN_VOICE, UR_VOICE] });
    h.ctx.speak(STEM, UR_CLIP, null, META);
    expect(h.giveUps()).toContain(5000);
  });

  test('v2 on: a stalled Urdu clip on an English page, phone voices [en-US], is held for a tap and retried', () => {
    const h = harness({ lang: 'en', vlang: 'ur', voices: [EN_VOICE], v2: true });
    h.ctx.speak(STEM, UR_CLIP, null, META);
    h.runTimers(5000); // the give-up, at 5 s or 8 s
    h.runTimers(8000);
    expect(h.cls.has('wq-tap')).toBe(true);
    expect(h.utts.map((u) => u.lang)).toEqual([]);
    h.tap();
    expect(h.clips).toHaveLength(2);
    h.clips[1].start();
    expect(h.events.filter((e) => e.name === 'audio_retry').map((e) => e.data.ok)).toEqual([true]);
  });
});
