'use strict';
/**
 * A SECOND RIGHT ANSWER — pointers for the blind solve, never a verdict (quiz_author_gates_v2, bd-65z2gk).
 *
 * Two G1-5 lesson quizzes on the NIETE test site (bd-abandx, 4 Dec 2026) each shipped an item a child who is right
 * is marked wrong, and the blind solve agreed with both keys:
 *   "Which letters complete 'b_ _t'?"  oa (key) · ee · oo — "beet" and "boot" are words too. The solver read the
 *   options as letter pairs and never spelled them into the word.
 *   "Which response shares real information in a full sentence?" — "My mother is a doctor." is a full sentence
 *   with real information as well; only the longer one was keyed. The solver picked the best, not every right one.
 *
 * Like the near-duplicate pointer (quiz-option-lexical), code here only says WHERE to look; the solver decides,
 * and an item it then finds two right answers in is `ambiguous` and goes back to the rewrite. Pure: no I/O.
 */

const { letters } = require('./quiz-option-lexical');

// A word with blanks, quoted: 'b_ _t', "c__t", «ک_ب». Letters and underscores, spaces only between underscores.
const QUOTED = /["'“‘«]([^"'”’»]*_[^"'”’»]*)["'”’»]/u;
const BLANK_WORD = /^\p{L}*(?:_\s*)+(?:\p{L}+(?:_\s*)*)*\p{L}*$/u;

/**
 * The words a letter-blank question's options spell, in authored order — or null when the stem has no quoted
 * word with blanks, the blanks hold a whole word ("I ___ to school"), or an option does not fit the blanks.
 * @param {string} stem
 * @param {string[]} options
 * @returns {string[]|null}
 */
function blankFills(stem, options) {
  const m = QUOTED.exec(String(stem || ''));
  if (!m) return null;
  const raw = m[1].trim();
  if (/\s/.test(raw.replace(/_\s+(?=_)/g, '_')) || !BLANK_WORD.test(raw)) return null;
  const tpl = [...raw.replace(/\s+/g, '')];
  const blanks = tpl.filter((ch) => ch === '_').length;
  if (!blanks || blanks === tpl.length) return null;
  const opts = (Array.isArray(options) ? options : []).map(letters);
  if (opts.length < 2 || opts.some((o) => [...o].length !== blanks)) return null;
  return opts.map((o) => {
    const fill = [...o];
    return tpl.map((ch) => (ch === '_' ? fill.shift() : ch)).join('').toLowerCase();
  });
}

// Asks for a rank or an exception: one option is meant to stand out, so the pointer would mislead.
const RANKED = /\b(most|best|better|more|less|least|longest|shortest|greatest|clearest|strongest|not|odd one|except|first|last)\b|سب سے|زیادہ|بہترین|بہتر|کم|نہیں/iu;
// "Which response/sentence/answer/option …" — a question about a quality of the option itself.
const CRITERION = /\bwhich\s+(?:\w+\s+)?(?:response|sentence|answer|reply|option|statement|one)s?\b|کون سا\s+(?:جملہ|جواب)|کون سی\s+بات/iu;
const SENTENCE_WORDS = 3;

/**
 * True when the stem asks which option HAS a quality (a full sentence, real information) — not the best, the most
 * or the one that is not — and two or more options are sentences that could both have it.
 * @param {string} stem
 * @param {string[]} options
 */
function criterionStem(stem, options) {
  const s = String(stem || '');
  if (!CRITERION.test(s) || RANKED.test(s)) return false;
  const sentences = (Array.isArray(options) ? options : [])
    .filter((o) => String(o || '').trim().split(/\s+/).length >= SENTENCE_WORDS);
  return sentences.length >= 2;
}

/**
 * The pointer lines for one solve item (`it` from itemFor: authored options + the shown order).
 * @returns {string}
 */
function secondAnswerLines(it) {
  const out = [];
  const fills = blankFills(it.question, it.options);
  if (fills) {
    const shown = it.order.map((authored, pos) => `[${pos}] "${fills[authored]}"`).join(' · ');
    out.push(`\n  check: put into the blanks, the options spell ${shown} — every option that spells a real word that fits the question is correct, not only the one the lesson used`);
  }
  if (criterionStem(it.question, it.options)) {
    out.push('\n  check: this asks which option HAS a quality, not which is best or most detailed — every option that has it is correct');
  }
  return out.join('');
}

module.exports = { blankFills, criterionStem, secondAnswerLines };
