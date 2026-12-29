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
const GRADES = require(path.join(ROOT, 'bot/shared/data/child-test/item-bank.v1.json')).grades;
const BANK = GRADES['3'].forms.A;
const G5 = GRADES['5'].forms.A;
const REAL = path.join(__dirname, 'sample', 'real');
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

// ── Grade 5 (the v2 visit, children 02-06) ─────────────────────────────────────────────────────────────────────
// They read the story's first 60 words (so the later questions are not reached) and answer the reached question
// right; the oral maths follows the coach's script (item bank maths.oral.script) so every item is found. `doubt`
// lists the maths items the scorer is left unsure of (under the 0.7 bar, scoring/maths-oral.js CONF): 'os<n>' a
// wrong sum (sumWrong 0.65), 'owp<n>' silence with no «اگلا» from the coach (noneSilent 0.6).
// `read`: printed words the child gets through (60 by default: the first question's lines only); `ask`: which
// questions the coach asks (all three by default). Children 03-05's Urdu are the reach cases (CT95-CT97).
function g5Story(block, grade = '5', { read = 60, ask = [0, 1, 2] } = {}) {
  const b = GRADES[grade].forms.A[block];
  return [
    ...(b.script.greet ? [coach(b.script.greet), child('جی')] : []),
    coach(b.script.start), child(b.story.tokens.slice(0, read).join(' '), 0.95, 1500), coach(b.script.stop),
    coach(b.script.questions_intro),
    ...ask.flatMap((n) => [coach(b.questions[n].prompt), child(b.questions[n].accept[0])]),
  ];
}
const REACH = {   // Urdu, Grade 5: ② needs 85 words read, ③ needs 148 (item bank story.lines)
  '03': { read: 176 },                   // CT95: the whole story, all three asked
  '04': { read: 110, ask: [0, 1] },      // CT96: stops before ③'s line, ① and ② asked
  '05': { read: 110 },                   // CT97: stops before ③'s line, all three asked anyway
};
function g5Maths(doubt, grade = '5') {
  const o = GRADES[grade].forms.A.maths.oral;
  const sc = o.script;
  const turns = [coach(sc.start)];
  for (const c of o.compare) {
    const id = c.id.split('-')[1];
    turns.push(coach(`${c.label}. ${sc.compare}`), child(String(doubt.includes(id) ? Math.min(c.a, c.b) : c.answer), doubt.includes(id) ? 0.5 : 0.95));
  }
  for (const c of o.sums) {
    const id = c.id.split('-')[1];
    turns.push(coach(`${c.label}. ${sc.sum}`), child(String(doubt.includes(id) ? c.answer + 10 : c.answer), doubt.includes(id) ? 0.5 : 0.95));
  }
  turns.push(coach(sc.wp_intro));
  for (const w of o.word_problems) {
    const id = w.id.split('-')[1];
    turns.push(coach(w.prompt_ur, 5000));
    if (!doubt.includes(id)) turns.push(child(String(w.answer)));
  }
  turns.push(coach(sc.stop));
  return turns;
}

const KIDS = {
  'e2e-child-01': { english: ['en', english], urdu: ['ur', urdu], maths: ['ur', maths] },
  // 02-06: one visit, 3 answers under their bars (CT90). 07-11: none (CT93). 12-16: 4+4+4+3+3 = 18 (CT94).
  ...Object.fromEntries([['02', ['os3', 'os4', 'owp2']], ['03', []], ['04', []], ['05', []], ['06', []],
    ['07', []], ['08', []], ['09', []], ['10', []], ['11', []],
    ['12', ['os1', 'os2', 'os3', 'os4']], ['13', ['os1', 'os2', 'os3', 'os4']], ['14', ['os2', 'os3', 'owp1', 'owp2']],
    ['15', ['os3', 'os4', 'owp2']], ['16', ['os1', 'os4', 'owp1']],
    // Grade 3 twins of 07-11 and 12-16
    ['17', [], '3'], ['18', [], '3'], ['19', [], '3'], ['20', [], '3'], ['21', [], '3'],
    ['22', ['os1', 'os2', 'os3', 'os4'], '3'], ['23', ['os1', 'os2', 'os3', 'os4'], '3'], ['24', ['os2', 'os3', 'owp1', 'owp2'], '3'],
    ['25', ['os3', 'os4', 'owp2'], '3'], ['26', ['os1', 'os4', 'owp1'], '3']].map(([n, doubt, grade = '5']) => [`e2e-child-${n}`,
    { english: ['en', () => g5Story('english', grade)], urdu: ['ur', () => g5Story('urdu', grade, REACH[n])], maths: ['ur', () => g5Maths(doubt, grade)] }])),
};

fs.mkdirSync(OUT, { recursive: true });
for (const [dir, blocks] of Object.entries(KIDS)) {
  for (const [block, [lang, build]] of Object.entries(blocks)) {
    const file = path.join(REAL, dir, block + '.ogg');
    if (!fs.existsSync(file)) { console.log(dir, block, 'no note — run make-sample-child-fixtures.sh'); continue; }
    const keyParts = cassette.audioKey(file, { enableDiarization: true, language: lang, roles: null });
    const key = cassette.keyFor('asr', keyParts);
    const tokens = tokensFor(build(), lang);
    const value = { text: tokens.map((t) => t.text).join(''), language: lang, tokens };
    const record = { kind: 'asr', key, recordedAt: '2026-12-29T00:00:00.000Z', liveMs: 0, handWritten: 'make-sample-child-cassettes.js', request: keyParts, value };
    fs.writeFileSync(path.join(OUT, key + '.json'), JSON.stringify(record));
    console.log(dir, block, key.slice(0, 16), tokens.length + ' tokens', Math.round(tokens[tokens.length - 1].end_ms / 1000) + 's');
  }
}
