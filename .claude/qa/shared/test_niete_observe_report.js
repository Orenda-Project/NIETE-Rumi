#!/usr/bin/env node
/* test_niete_observe_report.js — reading the observe report total (OBS31) and Section B's move lines (OBS98).
 *
 * Run: node .claude/qa/shared/test_niete_observe_report.js
 * Red-first: fails before niete_observe_report.cjs exists.
 */
const assert = require('assert');
const path = require('path');
const R = require(path.join(__dirname, 'niete_observe_report.cjs'));

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };

// the hero report's text as hero-text.js strips it (a coaching run, 8 Dec: "68% 19/28 نمبر … 50% 4/8")
const HERO = 'A celebration of your teaching 68% 19/28 نمبر E2E Driver · Classroom Observation · 2026-12-08 Your scores · this lesson 68% Lesson Plan Fidelity High-Leverage Practices 50% 4/8 Student Engagement 90% 9/10';
t('the total is the first marks/max after the headline percentage', () => {
  assert.deepStrictEqual(R.reportTotal(HERO), { marks: 19, max: 28 });
  assert.deepStrictEqual(R.reportTotal('A celebration 74% 110/148 marks'), { marks: 110, max: 148 });
  assert.deepStrictEqual(R.reportTotal('Report 70% 73 / 104'), { marks: 73, max: 104 });
});
t('a report with no headline percentage, or none under it, has no total', () => {
  assert.strictEqual(R.reportTotal('Classroom Observation 2026-12-08 · 3/5 moves'), null);
  assert.strictEqual(R.reportTotal('A celebration 74% no marks drawn'), null);
  assert.strictEqual(R.reportTotal(''), null);
});

// composeEditableFidelity's slot text (observe-draft.service.js): head, kind line, "Why: …"
const SECTION_B = [
  'Measured lesson-plan fidelity: 60% (MEDIUM) · 5 counted moves',
  'Below is each prescribed move, why the AI rated it the way it did, what the recording showed, and the credit it gave.',
  '1/3 · Opening — Recall halves with paper strips',
  'Counts toward the score',
  'Why: The teacher asked students to fold strips at 02:10 and checked two pairs.',
  '2/3 · Main — Pairs find three fractions equal to 1/2',
  'Counts toward the score',
  'Why: No pair work was heard; the teacher explained on the board.',
  '3/3 — Exit ticket',
  'Optional — not counted',
].join('\n');
t('every move head is read with its Why line, and a move with none has why null', () => {
  const m = R.sectionBMoves(SECTION_B, [{ kind: 'input', name: 'fid_e_1', value: '[02:10] "Fold it in half"' }, { kind: 'input', name: 'fid_e_2', value: '' }]);
  assert.strictEqual(m.length, 3);
  assert.deepStrictEqual(m.map((x) => [x.k, x.of]), [[1, 3], [2, 3], [3, 3]]);
  assert.strictEqual(m[0].move, 'Recall halves with paper strips');
  assert.ok(/fold strips/.test(m[0].why));
  assert.ok(/No pair work/.test(m[1].why));
  assert.strictEqual(m[2].why, null);
  assert.strictEqual(m[0].evidence, '[02:10] "Fold it in half"');
  assert.strictEqual(m[1].evidence, '');
  assert.strictEqual(m[2].evidenceBox, null);
});
t('the header and instruction lines are not moves', () => {
  assert.deepStrictEqual(R.sectionBMoves('Measured lesson-plan fidelity: 60%\nWhy: stray'), []);
});
// OBS135's debrief (niete_observe2_check.cjs): the respectful debrief's speech in its own bytes, made with
//   ffmpeg -i debrief_respectful.ogg -c copy -metadata title="E2E observe2 debrief (same speech, own bytes)" debrief_respectful_obs2.ogg
// The chain has already sent debrief_respectful.ogg for this coach, and the debrief guard refuses the same bytes twice.
t('the observe2 debrief is an Ogg recording of the same speech with bytes of its own', () => {
  const fs = require('fs'); const crypto = require('crypto');
  const D = path.resolve(__dirname, '..', 'fixtures', 'whatsapp', 'niete', 'media', 'debrief');
  const a = fs.readFileSync(path.join(D, 'debrief_respectful.ogg')); const b = fs.readFileSync(path.join(D, 'debrief_respectful_obs2.ogg'));
  assert.strictEqual(b.slice(0, 4).toString('latin1'), 'OggS');
  const h = (x) => crypto.createHash('sha256').update(x).digest('hex');
  assert.notStrictEqual(h(a), h(b));
  assert.ok(Math.abs(a.length - b.length) < a.length * 0.01, 'same stream copied, only the tags differ');
});
console.log(`test_niete_observe_report: ${n} passed`);
