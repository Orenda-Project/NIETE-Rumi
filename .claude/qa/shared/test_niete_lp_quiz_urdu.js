#!/usr/bin/env node
/* test_niete_lp_quiz_urdu.js — the readers behind lesson-plan L118 L119 L121 L122 L125 and language LANG27 LANG28 in
 * lp-quiz-offer-case.cjs (bd-kbo9h0.31.29), on the product's own strings (ux-strings resolveUx), no database.
 *
 * Run: node .claude/qa/shared/test_niete_lp_quiz_urdu.js
 * Red-first: fails before lp-quiz-offer-case.cjs exports these readers and drives those ids.
 */
const assert = require('assert');
const path = require('path');
const C = require(path.join(__dirname, 'lp-quiz-offer-case.cjs'));
const REPO = path.resolve(__dirname, '..', '..', '..');
const { resolveUx } = require(path.join(REPO, 'bot/shared/config/ux-strings.js'));

let n = 0;
const t = (name, fn) => { fn(); n++; process.stdout.write('  ok  ' + name + '\n'); };

t('the drive owns the eight ids, each with its spec title', () => {
  for (const id of ['L106', 'L118', 'L119', 'L121', 'L122', 'L125', 'LANG27', 'LANG28']) assert.ok(C.NAMES[id], id);
  assert.strictEqual(C.NAMES.L121, "An Urdu LP-born quiz is called by the lesson's own name, never a clipped sentence");
});
t('askExamples reads the Urdu line of the product\'s language question, in either language', () => {
  const FSI = '⁨', PDI = '⁩';
  const en = resolveUx('tqAskLanguage', { language: 'en', params: { examples: FSI + 'photosynthesis' + PDI + ', ' + FSI + 'cell' + PDI } });
  const ur = resolveUx('tqAskLanguage', { language: 'ur', params: { examples: FSI + 'fraction' + PDI + '، ' + FSI + 'numerator' + PDI } });
  assert.deepStrictEqual(C.askExamples(en), ['photosynthesis', 'cell']);
  assert.deepStrictEqual(C.askExamples(ur), ['fraction', 'numerator']);
  assert.strictEqual(C.askExamples(resolveUx('tqAskLanguagePlain', { language: 'en' })), null);
});
t('nameParagraph: the product\'s Urdu forwardable opens the name line with U+200F and the name', () => {
  const msg = resolveUx('tqStudentMessage', { language: 'ur', params: { teacher: 'E2E Offer Teacher 3', topic: 'واحد اور جمع', date: '۹ دسمبر', link: 'https://wa.me/923000000000?text=QUIZ-ABCD1234' } });
  const np = C.nameParagraph(msg, 'E2E Offer Teacher 3');
  assert.ok(np.found && np.nameFirst, JSON.stringify(np));
  assert.strictEqual(np.rlmFirst, true, 'keepDirection should open the paragraph with U+200F: ' + JSON.stringify(np.para));
  assert.deepStrictEqual(C.nameParagraph('E2E Offer Teacher 3 نے آپ کو', 'E2E Offer Teacher 3').rlmFirst, false);
  assert.strictEqual(C.nameParagraph('no name here', 'X').found, false);
});
t('linkLine / waText: the link alone on its line, and what it makes the child send', () => {
  const msg = resolveUx('tqStudentMessage', { language: 'ur', params: { teacher: 'A', topic: 'B', date: 'C', link: 'https://wa.me/923000000000?text=QUIZ-ABCD1234' } });
  const ll = C.linkLine(msg);
  assert.deepStrictEqual(ll, { link: 'https://wa.me/923000000000?text=QUIZ-ABCD1234', alone: true });
  assert.strictEqual(C.waText(ll.link), 'QUIZ-ABCD1234');
  assert.strictEqual(C.linkLine('tap https://x.test/q/1 now').alone, false);
  assert.strictEqual(C.waText('https://portal.example.test/q/ABC'), null);
});
t('previewLineOf finds the product\'s Urdu tqWebPreview line, link on the same line', () => {
  const line = resolveUx('tqWebPreview', { language: 'ur', params: { link: 'https://portal.example.test/q/ABCD?p=tok' } });
  const cap = 'intro\n\n' + line + '\n\nmore';
  assert.strictEqual(C.previewLineOf(cap), line);
  assert.ok(/آگے بھیجنے سے پہلے quiz کا صفحہ خود دیکھیں: https:\/\/portal\.example\.test\/q\/\S+\?p=\S+/.test(C.stripBidi(line)));
  assert.strictEqual(C.previewLineOf('no preview'), null);
});
t('misKeyedBahar flags a بہار plural keyed "does not change", and only that', () => {
  const bad = { question_text: "'بہار' کی جمع کیا ہوگی؟", option_a: 'بہاریں', option_b: 'اس کی شکل نہیں بدلے گی', option_c: 'بہاروں', correct_option: 'B' };
  const good = { ...bad, correct_option: 'A' };
  const other = { question_text: "'کتاب' کی جمع؟", option_a: 'کتابیں', option_b: 'اس کی شکل نہیں بدلے گی', correct_option: 'B' };
  assert.deepStrictEqual(C.misKeyedBahar([bad, good, other]), [bad]);
  assert.deepStrictEqual(C.keyedText({ option_a: 'x', option_c: 'z', correct_option: 'A,C' }), ['x', 'z']);
});
t('TAUGHT catches the recorded-lesson wording, not the planned one', () => {
  assert.ok(C.TAUGHT.test(resolveUx('tqHandoffIntro', { language: 'en', params: { lesson: 'L', n: 8 } }) || 'what you taught'));
  assert.ok(!C.TAUGHT.test(resolveUx('tqHandoffIntroLp', { language: 'en', params: { lesson: 'L', n: 8 } })));
  assert.ok(!C.TAUGHT.test(resolveUx('tqHandoffIntroLp', { language: 'ur', params: { lesson: 'L', n: 8 } })));
});
process.stdout.write(n + ' passed\n');
