'use strict';
/**
 * A QUESTION ABOUT A SENTENCE THE CHILD NEVER SEES (quiz_author_gates_v2).
 *
 * «اس جملے میں وجہ کون سی ہے؟» ("which is the reason in THIS sentence?"), «بریانی کے جملے میں دوسرا حصہ کیا ہے؟»
 * ("the second part of the biryani sentence"), "Complete the sentence:" — each reached the child's page with no
 * sentence on it (20 G1-5 lesson quizzes made on the test site, 4-5 Dec 2026: 3 such stems in 2 quizzes). The child
 * at home was not in class for that sentence. PICTURE_MISSING is the same fault for a picture; this one is for a
 * sentence, word, story, poem or line. The fix keeps the question and puts the text it points at into the stem.
 *
 * Not named: a stem that carries its text (quoted, or after a colon), a stem that asks for a sentence among the
 * options ("Which sentence…?", «مکمل جملہ کون سا ہے؟»), and a question whose picture holds the word (word_blank).
 */

const NOUN_EN = '(?:sentence|word|story|poem|passage|line|paragraph|verse)';
const NOUN_UR = '(?:جملے|جملہ|جملوں|لفظ|الفاظ|کہانی|نظم|عبارت|شعر|مصرعے|مصرع|پیراگراف)';
// "this/that/the above/the following <noun>", "in the <noun>"; "complete the sentence" with nothing after it
const EN = new RegExp(`\\b(?:this|that|these|the above|the following)\\s+${NOUN_EN}s?\\b|\\bin the ${NOUN_EN}\\b|^\\s*complete the ${NOUN_EN}\\s*[:.]?\\s*$`, 'i');
// «اس جملے», «ان الفاظ», «درج ذیل/مندرجہ ذیل جملے», «<word> کے جملے میں» (a named sentence), «جملہ مکمل کریں» with nothing after it
const UR = new RegExp(`(?:^|\\s)(?:اس|ان|درج ذیل|مندرجہ ذیل|اوپر دیے گئے|نیچے دیے گئے)\\s+${NOUN_UR}|\\S+\\s+کے\\s+جملے\\s+میں|^\\s*جملہ\\s+مکمل\\s+کریں\\s*[:۔]?\\s*$`);
// the text is in the stem: quoted, or something after a colon / dash
const CARRIES = /["'“”‘’«»]|[:：]\s*\S|—\s*\S/;

function hasTextFigure(q) {
  const f = q && q.figure;
  return Boolean(f && typeof f === 'object' && (f.word || f.text || f.sentence || f.lines));
}

/**
 * @param {object} q a question ({ question, figure? })
 * @param {number} i its index
 * @returns {string|null} `qN: TEXT_MISSING — …`, or null
 */
function unseenTextError(q, i) {
  const stem = String((q && q.question) || '');
  if (!stem || hasTextFigure(q)) return null;
  const hit = (EN.exec(stem) || UR.exec(stem) || [])[0];
  if (!hit) return null;
  const complete = /complete|مکمل/i.test(hit);
  if (!complete && CARRIES.test(stem)) return null;
  return `q${i}: TEXT_MISSING — the question points at a ${/[a-z]/i.test(hit) ? 'text' : 'جملہ/لفظ'} ("${hit.trim()}") that the child never sees; keep the same question and answer and write that sentence, word or line into the question itself (quoted), so a child who was not in class can answer it`;
}

module.exports = { unseenTextError };
