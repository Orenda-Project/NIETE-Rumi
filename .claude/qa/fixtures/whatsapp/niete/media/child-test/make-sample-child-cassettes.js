#!/usr/bin/env node
/**
 * make-sample-child-cassettes.js — hand-written transcription answers for the synthetic child's three voice notes
 * (sample/real/e2e-child-01/*.ogg, made by make-sample-child-fixtures.sh), so the child-test scenarios that need
 * marks run on the mock lane with no live vendor call (bd-kbo9h0.36).
 *
 * What the "child" says is built from the Grade 3 Form A items in bot/shared/data/child-test/item-bank.v1.json:
 * the coach (speaker 1) reads the block's script and items, the child (speaker 2) reads the story with one skipped
 * word, gets most answers right, one wrong and one unsure (low confidence) — enough for results, doubtful answers
 * and the review to have something to show. Timings are laid out inside each note's padded length.
 *
 * The answers are keyed exactly as AudioService._transcribeOnce asks (cassette.audioKey: the file's bytes, diarized,
 * the block's language), so regenerating the .ogg files means re-running this.
 *
 *   node .claude/qa/fixtures/whatsapp/niete/media/child-test/make-sample-child-cassettes.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..', '..', '..', '..', '..');
const cassette = require(path.join(ROOT, 'bot/shared/services/e2e-cassette.js'));
const BANK = require(path.join(ROOT, 'bot/shared/data/child-test/item-bank.v1.json')).grades['3'].forms.A;
const KID = path.join(__dirname, 'sample', 'real', 'e2e-child-01');
const OUT = path.join(ROOT, '.claude', 'qa', 'fixtures', 'cassettes');

// One block's turns → Soniox-shaped tokens: one token per word, a leading space after the first, ~380 ms a word.
function tokensFor(turns, lang) {
  const tokens = [];
  let t = 1500;
  for (const turn of turns) {
    const words = String(turn.say).split(/\s+/).filter(Boolean);
    for (const w of words) {
      const dur = 300;
      tokens.push({
        text: (tokens.length ? ' ' : '') + w, start_ms: t, end_ms: t + dur,
        confidence: turn.confidence != null ? turn.confidence : 0.96, speaker: turn.speaker,
        language: turn.lang || lang, is_audio_event: null, translation_status: null,
      });
      t += dur + 80;
    }
    t += turn.pauseMs != null ? turn.pauseMs : 1200;
  }
  return tokens;
}

const coach = (say, pauseMs) => ({ speaker: '1', say, pauseMs });
const child = (say, confidence, pauseMs) => ({ speaker: '2', say, confidence, pauseMs });

function english() {
  const b = BANK.english;
  const story = b.story.tokens.filter((w) => w !== 'slowly').join(' ');           // one word skipped
  const [q1, q2, q3] = b.questions;
  const nw = b.nonwords.map((n) => n.text);
  nw[1] = 'jag';                                                                   // one made-up word misread
  return [
    coach(b.script.start), child(story, 0.95, 1500), coach(b.script.stop),
    coach(b.script.questions_intro),
    coach(q1.prompt), child('trees'),
    coach(q2.prompt), child('a small plant'),
    coach(q3.prompt), child('because he did good work', 0.42),                     // unsure
    coach('Read these words'), child(nw.join(' '), 0.9),
  ];
}

function urdu() {
  const b = BANK.urdu;
  const story = b.story.tokens.filter((w, i) => i !== 9).join(' ');               // one word skipped
  const [q1, q2, q3] = b.questions;
  return [
    coach(b.script.greet), child('جی'),
    coach(b.script.start), child(story, 0.94, 1500), coach(b.script.stop),
    coach(b.script.questions_intro),
    coach(q1.prompt), child('اپنے والد کے ساتھ'),
    coach(q2.prompt), child('کشتی'),
    coach(q3.prompt), child('پتہ نہیں', 0.45),                                     // unsure / wrong
    ...b.first_sounds.map((f, i) => [coach(f.word), child(i === 3 ? 'ر' : f.sound, i === 3 ? 0.5 : 0.93)]).flat(),
    coach('یہ الفاظ پڑھیں'), child(b.nonwords.map((n) => n.text).join(' '), 0.9),
  ];
}

function maths() {
  const m = BANK.maths;
  const nums = m.numbers.map((n) => n.say_ur);
  const qs = m.quick_sums.slice(0, 20).map((q, i) => child(String(i === 6 ? q.answer + 1 : q.answer), 0.93, 300));
  const o = m.oral;
  return [
    coach('یہ نمبر پڑھیں'), child(nums.join(' '), 0.92),
    coach('اب یہ جمع تفریق جلدی جلدی بتائیں'), ...qs,
    ...o.compare.map((c) => [coach(`${c.a} اور ${c.b} میں سے بڑا کون سا ہے`), child(String(c.answer))]).flat(),
    ...o.sums.map((s, i) => [coach(s.prompt), child(String(i === 3 ? 112 : s.answer), i === 3 ? 0.48 : 0.93)]).flat(),
    ...o.word_problems.map((w) => [coach(w.prompt_ur), child(String(w.answer))]).flat(),
  ];
}

const BLOCKS = { english: ['en', english], urdu: ['ur', urdu], maths: ['ur', maths] };

fs.mkdirSync(OUT, { recursive: true });
for (const [block, [lang, build]] of Object.entries(BLOCKS)) {
  const file = path.join(KID, block + '.ogg');
  const keyParts = cassette.audioKey(file, { enableDiarization: true, language: lang, roles: null });
  const key = cassette.keyFor('asr', keyParts);
  const tokens = tokensFor(build(), lang);
  const value = { text: tokens.map((t) => t.text).join(''), language: lang, tokens };
  const record = { kind: 'asr', key, recordedAt: '2026-12-29T00:00:00.000Z', liveMs: 0, handWritten: 'make-sample-child-cassettes.js', request: keyParts, value };
  fs.writeFileSync(path.join(OUT, key + '.json'), JSON.stringify(record));
  console.log(block, key, tokens.length + ' tokens', Math.round(tokens[tokens.length - 1].end_ms / 1000) + 's');
}
