#!/usr/bin/env node
/**
 * make-sample-child-marks.js — hand-written scorer answers for the synthetic child (bd-kbo9h0.36).
 *
 * The transcripts (make-sample-child-cassettes.js) are one half; this is the other: the model calls the child-test
 * scorer makes once a block is transcribed. It reads a mock run's dumped misses
 * (<run dir>/cassette-miss-requests/llm-*.json, written because the lane sets E2E_CASSETTE_MISS_DUMP), recognises
 * each child-test scoring prompt and writes the answer the sample child earns, keyed on the miss, as a cassette.
 * The marks mirror the transcripts: the story with one word skipped, comprehension right except the unsure third
 * question, one first sound and one made-up word wrong, the strip with one sum wrong. A prompt it does not know is
 * listed and left alone, so a new scorer call shows up as a miss rather than a made-up answer.
 *
 *   node .claude/qa/fixtures/whatsapp/niete/media/child-test/make-sample-child-marks.js <run dir> [<run dir> …]
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..', '..', '..', '..', '..');
const GRADES = require(path.join(ROOT, 'bot/shared/data/child-test/item-bank.v1.json')).grades;
const BANK = GRADES['3'].forms.A;
const OUT = path.join(ROOT, '.claude', 'qa', 'fixtures', 'cassettes');

const READ_UPTO = 60;                                 // printed words the sample child got through (the v1 story)
const SKIPPED = new Set(['slowly', 'کنارے']);         // the word each story transcript leaves out
const MISREAD = new Set(['ٹھنڈی']);                    // one Urdu word marked wrong (a story chip to tick); English stays
                                                      // above its count bar so the check message has numbers to state (CT61)

const textOf = (req) => (req.messages || []).map((m) => (typeof m.content === 'string' ? m.content
  : (m.content || []).map((c) => c.text || '').join(' '))).join('\n');
// The block's language from the phrase that names it — never a bare "Urdu" (English rubrics say "an answer in Urdu or
// English is accepted").
const langOf = (t) => {
  const m = t.match(/test in (Urdu|English)\b|printed (Urdu|English) text|short (Urdu|English) tasks|\((urdu|english|maths) block\)/i);
  return m ? (m[1] || m[2] || m[3] || m[4]).toLowerCase() : 'maths';
};

function story(t) {
  const block = BANK[langOf(t)];
  const printed = [...t.matchAll(/(\d+):(\S+)/g)].map((m) => ({ i: Number(m[1]), w: m[2] }));
  // The sample child reads the v1 card's story (its first READ_UPTO printed words); a longer card (v2/v3) is cut off there.
  // Past READ_UPTO every word is marked WRONG, not skipped — as a real model does for words it did not hear — and the
  // scorer's own cap (story.js capAttempted: the words heard from the child, + 2) cuts it to how far this child read.
  const words = printed.map(({ i, w }) => ({ i, w, v: i > READ_UPTO ? 'wrong' : SKIPPED.has(w) ? 'skipped' : MISREAD.has(w) ? 'wrong' : 'correct' }));
  const correct = words.filter((x) => x.v === 'correct').length;
  if (!block) return null;
  return { words, words_correct: correct, words_attempted: words.length, notes: 'read steadily, misread one word and left one out' };
}

// Each question's verdict from what the child said after it in the transcript: an accepted answer is right and sure;
// child 01's English Q3 ("because he did good work", not word for word in the bank) is right but unsure; anything
// else is wrong. A question the coach never asked is not asked.
const ALL_Q = new Map(Object.values(GRADES).flatMap((g) => Object.values(g.forms)).flatMap((f) => [...f.urdu.questions, ...f.english.questions]).map((q) => [q.id, q]));
function comprehension(t) {
  const lines = [...t.matchAll(/^\[(\d+)s\] (spk\d): (.*)$/gm)].map((m) => ({ spk: m[2], txt: m[3] }));
  const ids = [...t.matchAll(/^\d+\. \[([^\]]+)\]/gm)].map((m) => m[1]);
  const lang = langOf(t);
  return { questions: (ids.length ? ids : BANK[lang].questions.map((q) => q.id)).map((id) => {
    const q = ALL_Q.get(id);
    const at = q ? lines.findIndex((l) => l.spk === 'spk1' && l.txt.includes(q.prompt)) : -1;
    const ans = at >= 0 ? (lines.slice(at + 1).find((l) => l.spk === 'spk2') || {}).txt : null;
    if (!ans) return { id, asked: at >= 0, answer: '', verdict: 'no_answer', confidence: 0.9 };
    if ((q.accept || []).includes(ans.trim())) return { id, asked: true, answer: ans, verdict: 'correct', confidence: 0.95 };
    if (/because he did good work/.test(ans)) return { id, asked: true, answer: ans, verdict: 'correct', confidence: 0.55 };
    return { id, asked: true, answer: ans, verdict: 'wrong', confidence: 0.6 };
  }) };
}

function phonics(t) {
  const b = BANK[langOf(t)];
  return {
    first_sounds: (b.first_sounds || []).map((f, n) => (n === 3
      ? { id: f.id, heard: 'ر', verdict: 'wrong', confidence: 0.5 }
      : { id: f.id, heard: f.sound, verdict: 'correct', confidence: 0.93 })),
    nonwords: (b.nonwords || []).map((w, n) => (n === 1 && langOf(t) === 'english'
      ? { id: w.id, heard: 'jag', verdict: 'wrong', confidence: 0.6 }
      : { id: w.id, heard: w.text, verdict: 'correct', confidence: 0.9 })),
  };
}

// Sections: each asked-for section from the coach's cue line to the next coach line; null when no cue is in the note.
const CUES = { nonwords: /الفاظ|words/i, quick_sums: /جمع تفریق|sums/i, numbers: /نمبر پڑھیں|numbers/i, first_sounds: /مچھلی/ };
function sections(t) {
  const asked = [...(t.match(/Return ONLY JSON:\s*(\{[\s\S]*?\}\}\})/) || [, ''])[1].matchAll(/"(\w+)":\{"start_s"/g)].map((m) => m[1]);
  const lines = [...t.matchAll(/^\[(\d+)s\] (spk\d): (.*)$/gm)].map((m) => ({ s: Number(m[1]), spk: m[2], txt: m[3] }));
  const out = {};
  for (const name of asked) {
    const cue = CUES[name];
    const at = cue ? lines.findIndex((l) => l.spk === 'spk1' && cue.test(l.txt)) : -1;
    if (at < 0) { out[name] = null; continue; }
    const next = lines.slice(at + 1).findIndex((l) => l.spk === 'spk1' && !(name === 'first_sounds'));
    const end = next < 0 ? lines[lines.length - 1].s + 4 : lines[at + 1 + next].s - 1;
    out[name] = { start_s: lines[at].s, end_s: end, confidence: 0.9 };
  }
  return { sections: out };
}

function strip() {
  const m = BANK.maths;
  return { form_code: m.strip_code, child_no: 1, child_no_confidence: 0.95,
    items: [...m.written.map((w, n) => ({ id: w.id, read: String(n === 3 ? 35 : w.answer), status: 'written', confidence: n === 3 ? 0.5 : 0.93 })),
      { id: m.word_problem.id, read: String(m.word_problem.answer), status: 'written', confidence: 0.9 }] };
}

function wordProblem(t) {
  const answer = (t.match(/The correct answer is (\d+)/) || [])[1];
  return answer ? { answer, verdict: 'correct', confidence: 0.9 } : null;
}

// v3 tasks (scoring/tasks/prompts.js): one shape for all — {"found", "items": [{i, heard, v, conf}]}, plus
// last_attempted / <x>_correct on the timed ones. The sample child gets every item right; on the five untimed tasks
// that go to the coach's review (number ID, harder subtraction, which is bigger, missing number, word problems)
// item 2 got no audible answer ("n": unsettled, scoring/tasks/common.js untimedRows) — 5 per child, 25 over a
// five-child visit (CT58). Timed tasks are provisional, never
// reviewed, and all sure.
// not harder addition (child 2 skips it, CT54) and not listening (provisional, never reviewed): the visit's total stays
// 5 x 5 = 25. Number ID's item 2 is heard right but under its 0.65 bar (common.js CONF_BAR); the others got no answer.
const V3_UNSURE = /SUBTRACTION \(level 2\)|NUMBER DISCRIMINATION|MISSING NUMBER|WORD PROBLEMS/;
const V3_LOWCONF = /NUMBER IDENTIFICATION/;
function v3task(t) {
  // the letters card's second variant, row by row (letters.js: two variants must agree): rows 1-6 read, all right — the
  // same 60 letters as the per-position variant
  const rows = t.match(/For EVERY row 1-(\d+)/);
  if (rows) {
    const cards = [...t.matchAll(/^Row (\d+): (.*)$/gm)].map((m) => ({ row: Number(m[1]), letters: m[2].split(/\s+(?=\S+\()/).map((x) => x.replace(/\(.*$/, '')) }));
    return { found: true, rows: Array.from({ length: Number(rows[1]) }, (_, k) => {
      const card = cards.find((c) => c.row === k + 1);
      const read = k < 6;
      return { row: k + 1, heard: read && card ? card.letters.join(' ') : '', v: Array(10).fill(read ? 'c' : 's'), conf: 0.92 };
    }) };
  }
  const n = Number((t.match(/(?:question number 1-|EVERY position 1-|EVERY number 1-|EVERY word 1-|EVERY item 1-)(\d+)/) || [])[1])
    || [...t.matchAll(/^(\d+)\. /gm)].length;
  if (!n) return null;
  const answers = Object.fromEntries([...t.matchAll(/^(\d+)\. .*-> (\S+)\s*$/gm)].map((m) => [Number(m[1]), m[2]]));
  const listed = Object.fromEntries([...t.matchAll(/(?:^|\s)(\d+): (\S+)/g)].map((m) => [Number(m[1]), m[2]]));   // letters / words cards
  for (const m of t.matchAll(/^(\d+)\. (\S+)\s*$/gm)) listed[Number(m[1])] = m[2];                                    // a numbers card ("2. 9")
  const timed = /\btimed\b/i.test(t);
  const reached = timed ? Math.min(n, n > 50 ? 60 : n) : n;
  const unsure = V3_UNSURE.test(t);
  const items = Array.from({ length: n }, (_, k) => {
    const i = k + 1;
    if (i > reached) return { i, heard: '', v: 's', conf: 0.9 };
    if (unsure && i === 2) return { i, heard: '', v: 'n', conf: 0.5 };
    if (V3_LOWCONF.test(t) && i === 2) return { i, heard: String(answers[i] || listed[i] || i), v: 'c', conf: 0.5 };
    return { i, heard: String(answers[i] || listed[i] || i), v: 'c', conf: 0.92 };
  });
  const body = { found: true, items };
  if (/"last_attempted"/.test(t)) body.last_attempted = reached;
  for (const f of ['letters_correct', 'sums_correct', 'words_correct', 'numbers_correct']) if (t.includes(`"${f}"`)) body[f] = reached;
  return body;
}

const KINDS = [
  ['v3task', /is doing the (?:timed )?\S.* task|LISTENING-comprehension test/, v3task],
  ['story', /is reading aloud from a printed .* text for 60 seconds/, story],
  ['comprehension', /marking an oral reading-comprehension test/, comprehension],
  ['phonics', /doing two short .* tasks with a coach/, phonics],
  ['sections', /Find where each of these sections starts and ends/, sections],
  ['strip', /photo of a printed maths answer strip/, strip],
  ['word_problem', /A coach read this maths word problem/, wordProblem],
];

function completion(model, body) {
  return { id: 'gen-handwritten-sample-child', object: 'chat.completion', created: 0, model, provider: 'handwritten',
    choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(body) } }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, cost: 0 } };
}

let wrote = 0;
const unknown = [];
for (const dir of process.argv.slice(2)) {
  const dd = path.join(dir, 'cassette-miss-requests');
  for (const f of fs.existsSync(dd) ? fs.readdirSync(dd).filter((x) => x.startsWith('llm-')) : []) {
    const key = f.replace(/\.json$/, '');
    const req = JSON.parse(fs.readFileSync(path.join(dd, f), 'utf8'));
    const t = textOf(req);
    const kind = KINDS.find(([, rx]) => rx.test(t));
    const body = kind && kind[2](t);
    if (!body) { unknown.push(key + '  ' + t.slice(0, 100).replace(/\s+/g, ' ')); continue; }
    const record = { kind: 'llm', key, recordedAt: '2026-12-29T00:00:00.000Z', liveMs: 0, handWritten: 'make-sample-child-marks.js:' + kind[0], request: req, value: completion(req.model, body) };
    fs.writeFileSync(path.join(OUT, key + '.json'), JSON.stringify(record));
    wrote += 1;
    console.log('wrote', kind[0].padEnd(14), key);
  }
}
console.log(`${wrote} written` + (unknown.length ? `; not a child-test scoring prompt, left alone:\n  ${unknown.join('\n  ')}` : ''));
