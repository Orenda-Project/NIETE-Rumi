#!/usr/bin/env node
// niete_clipwarm_tick — the web lane's lever for the Challenge clip warm job (T850-T854, web-quiz-child-page/clipwarm.cjs). Run with cwd = a
// run's bot tree (RUN_DIR/src), it loads that tree's .env (the run's own database and file store, as
// bot/scripts/e2e/sweep.js does) and makes exactly the call the queue service's sweep tick makes
// (sqs-worker.js scheduleChallengeVoiceSweep): `if (await ClipWarm.switchOn()) await ClipWarm.daily({ now })`,
// `--ticks n` times in ONE process (one boot: the first tick after boot, then the same Pakistan day again).
//
// The voice: the lane holds no recording of these clips (cassettes are replay-strict) and no voice key, so the TTS
// seam (bot/shared/services/tts synthesize) answers with a 1 KB stand-in and records every text it was asked for.
// Everything else is the run's: the settings, challenge_passages, the item bank's passage files, the clip keys, the
// local R2 store the page's presign reads. Reads of the database are counted per table (supabase.from spy).
//
//   node niete_clipwarm_tick.cjs [--ticks n] [--now ISO] [--seed-key key]... [--keys passage_id,...]
// prints one line: {"ok":true,"ticks":[...],"asked":[{text,lang}],"reads":{table:n},"stored":{key:bool},"keysOf":{pid:[keys]}}
'use strict';
const path = require('path');
const fs = require('fs');

const root = process.cwd();
const argv = process.argv.slice(2);
const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const all = (k) => argv.reduce((a, x, i) => (x === k ? a.concat(argv[i + 1]) : a), []);
require(path.join(root, 'bot', 'node_modules', 'dotenv')).config({ path: path.join(root, '.env') });
// only on a test database: this computer, sandbox, staging
const { testDatabase, REFUSAL } = require(path.join(__dirname, '..', '..', '..', 'bot', 'shared', 'config', 'known-test-databases'));
if (!testDatabase(process.env.SUPABASE_URL)) { console.log(JSON.stringify({ ok: false, err: REFUSAL })); process.exit(3); }
const P = (rel) => path.join(root, 'bot', 'shared', rel);

// the voice stand-in, in the module cache before anything loads tts
const asked = [];
const ttsPath = require.resolve(P('services/tts'));
require.cache[ttsPath] = { id: ttsPath, filename: ttsPath, loaded: true, exports: {
  synthesize: async ({ text, language, provider, voice }) => { asked.push({ text, lang: language }); return { audio: Buffer.alloc(1024, 1), durationSec: 1, provider: provider || 'stand-in', voice: voice || 'stand-in' }; },
} };
// count the database reads per table
const supabase = require(P('config/supabase'));
const reads = {};
const from0 = supabase.from.bind(supabase);
supabase.from = (t) => { reads[t] = (reads[t] || 0) + 1; return from0(t); };

(async () => {
  const r2 = require(P('storage/r2'));
  const AudioStore = require(P('services/quiz/web-quiz-audio-store'));
  const bucket = { bucket: AudioStore.quizAudioBucket() };
  for (const k of all('--seed-key')) await r2.uploadBuffer(Buffer.alloc(512, 2), k, 'audio/ogg', bucket);
  const ClipWarm = require(P('services/quiz/web-quiz-challenge-clip-warm'));
  const Ch = require(P('services/quiz/web-quiz-challenge'));
  const now = arg('--now') ? Date.parse(arg('--now')) : Date.now();
  const n = Number(arg('--ticks') || 1);
  const ticks = [];
  for (let i = 0; i < n; i++) {
    const before = Object.assign({}, reads); const asked0 = asked.length;
    const on = await ClipWarm.switchOn();
    const out = on ? await ClipWarm.daily({ now }) : null;
    ticks.push({ on, out, askedThisTick: asked.length - asked0, readsThisTick: Object.fromEntries(Object.entries(reads).map(([t, c]) => [t, c - (before[t] || 0)]).filter(([, c]) => c)) });
  }
  // the keys the PAGE asks for, per passage: the serve's own key function (web-quiz-challenge.js clipKey) over the
  // passage file's story, each tap question's prompt and, with option audio on, each listening option
  const Bank = require(P('services/child-test/item-bank'));
  const optAudio = await Ch.optionAudioOn();
  const keysOf = {}, stored = {}, storyOf = {};
  for (const pid of String(arg('--keys') || '').split(',').filter(Boolean)) {
    const p = Bank.getPassage(pid);
    if (!p) { keysOf[pid] = null; continue; }
    const ks = [];
    storyOf[pid] = p.text || null;
    if (p.kind === 'listen' && p.text) ks.push(Ch.clipKey('listen', 'story', p.lang, p.text));
    for (const q of p.questions || []) {
      const t = Ch.tapOptions(q, p.lang, 'clip-warm-check');
      if (!t) continue;
      const k = q.id.split('.').pop();
      ks.push(Ch.clipKey(p.kind, k, p.lang, q.prompt));
      if (p.kind === 'listen' && optAudio) t.options.forEach((o) => ks.push(Ch.clipKey('listen', `${k}-opt`, p.lang, o)));
    }
    keysOf[pid] = ks;
    for (const k of ks) { try { stored[k] = Boolean((await r2.headObject(k, bucket)).exists); } catch (_) { stored[k] = false; } }
  }
  console.log('CLIPWARM ' + JSON.stringify({ ok: true, ticks, asked, reads, keysOf, stored, storyOf, optAudio, max: { perRun: ClipWarm.WARM_MAX_PER_RUN, headroom: ClipWarm.SERVE_HEADROOM, process: Ch.MAX_CLIP_RECORDINGS, left: Ch.clipsLeft(now) } }));
  process.exit(0);
})().catch((e) => { console.log('CLIPWARM ' + JSON.stringify({ ok: false, err: String((e && e.stack) || e).slice(0, 600) })); process.exit(1); });
