'use strict';
/**
 * Maths a quiz voice would misread, written as the words a teacher says (bd-764qsf). Part of the publish step's
 * voiceText (web-quiz-publish.service.js): the page keeps the text, only the words given to the voice change, and a
 * clip's key is made from those words, so a line with none of these symbols keeps its clip.
 *
 * The #624 clip sweep heard "2 × (8 + 3)" as "2 times 8 plus 3" (the voice drops brackets), "3x − 9" as "3 times minus
 * 9", "|−8|" as "negative eight", "3³" as "three thirds". Recorded with the quiz voices (Soniox Grace, and Reyna, the
 * live one-voice plan) and transcribed (bd-764qsf work folder, outputs/), these words came back right: "open bracket …
 * close bracket", "the absolute value of", "squared", "cubed", "to the power of", and an English number word before the
 * letter, x as a capital ("three X"; "3x", "3 x" and, on Reyna, "three x" came back "three times"). The words come from
 * the catalog (ux-strings wqSay*), so Urdu has its own.
 *
 * mark() runs before the operator words: a grouping bracket becomes OPEN / CLOSE (private-use marks the operator
 * rules treat as brackets), and words() turns them into the catalog's words after.
 */
const { resolveUx } = require('../../config/ux-strings');

const OPEN = '\uE000';
const CLOSE = '\uE001';
const BIDI_MARKS = /[\u200e\u200f\u2066-\u2069]/g;
const word = (key, language, params) => resolveUx(key, { language, params }).replace(BIDI_MARKS, '').trim();
const isEnglish = (language) => String(language || 'en').trim().toLowerCase().split(/[-_]/)[0] === 'en';

// An operator between two operands, the way the quiz text writes a sum: + × ÷ − * with anything; a hyphen with
// spaces between numbers, or next to one letter (x - 3, 2x-3; a bare "30-39" is a range, "well-known" a word); and
// "plus", "minus", "times" written out between a number or one letter ("(x minus 4) (3x plus 2)").
const ONE = String.raw`(?<!\p{L})\p{L}(?!\p{L})`;
const BINARY = new RegExp([
  String.raw`[\p{L}\p{N})\]}²³]\s*[+×÷−*]\s*[\p{L}\p{N}([{−]`,
  String.raw`[\p{N})\]}]\s+-\s+[\p{N}([{]`,
  String.raw`(?:[\p{N})\]}]|${ONE})\s*-\s*(?:${ONE}|\p{N})`,
  String.raw`(?:[\p{N})\]}]|${ONE})\s+(?:plus|minus|times)\s+(?:[\p{N}([{]|${ONE})`,
].join('|'), 'u');
// A hyphen that is a minus beside one letter ("3x - y", "x - 3", "2x-3"), or a sign before a number ("= -6",
// "-4(x - 1)"): written "−", so the operator words say it.
const LETTER_MINUS = new RegExp([
  String.raw`(?<=(?:^|[^\p{L}])\p{L})\s*-\s*(?=\p{N}|[(\[{]|${ONE})`,
  String.raw`(?<=[\p{N})\]}])\s+-\s+(?=${ONE})`,
  String.raw`(?<=[²³⁰-⁹])\s+-\s+(?=[\p{N}(\[{]|${ONE})`,   // "6x² - 8x": the power becomes a word before the operators
].join('|'), 'gu');
// One term in brackets right beside another bracket, "(2x)(3x)": a product, so its brackets are said too.
const TERM = /^\s*[\p{N}a-zA-Z][\p{N}a-zA-Z²³.]{0,10}\s*$/u;
const SIGN_MINUS = /(?<=^|[\s=([{,:])-(?=\p{N})/gu;
const SIGNED = /^\s*([−+-])\s*(\p{N}[\p{N}.,]*)\s*$/u;
// A sign before a Greek letter or ∞ that opens a bracket, or follows "," or "=" ("[-(π)/2, (π)/2]", "= −π"): said as
// a word, there is no digit beside it for the voice to read it with (bd-ehz254.67).
const SIGN_GREEK = /(?<=(?:^|[=([{,:])\s*)[-−](?=\(?\d*[\p{Script=Greek}∞])/gu;
const PAIRS = { '(': ')', '[': ']', '{': '}' };

/** Brackets round a sum → OPEN … CLOSE; a lone signed number in brackets → "negative 15". Innermost first. */
function groups(text, language) {
  const out = [...text];
  const stack = [];
  for (let i = 0; i < out.length; i += 1) {
    const c = out[i];
    if (PAIRS[c]) { stack.push(i); continue; }
    if (c !== ')' && c !== ']' && c !== '}') continue;
    const at = stack.pop();
    if (at === undefined || PAIRS[out[at]] !== c) { stack.length = 0; continue; }   // unbalanced: leave the rest
    const inner = out.slice(at + 1, i).join('');
    const signed = SIGNED.exec(inner);
    if (signed) {
      const sign = word(signed[1] === '+' ? 'wqSayPositive' : 'wqSayNegative', language);
      // spaced from what it touches: "(2x)(−4)" is "(2x) negative 4", never "(2x)negative 4"
      const said = [...`${at > 0 && !/\s/.test(out[at - 1]) ? ' ' : ''}${sign} ${signed[2]}${out[i + 1] && !/[\s.,!?;:]/.test(out[i + 1]) ? ' ' : ''}`];
      out.splice(at, i - at + 1, ...said);
      i = at + said.length - 1;
    } else if ((inner.length <= 80 && BINARY.test(inner))
      || (TERM.test(inner) && (PAIRS[out[i + 1]] || out[at - 1] === CLOSE || out[at - 1] === ')'))) {
      out[at] = OPEN;
      out[i] = CLOSE;
    }
  }
  return out.join('');
}

// |a| with a number or one letter in it (never prose between two bars).
const ABS = /\|([\s\p{N}.,+\-−×÷*/()²³a-zA-Z]{1,40})\|/gu;
function absolute(text, language) {
  return text.replace(ABS, (whole, inner) => {
    const x = inner.trim();
    if (!x || /\p{L}{2}/u.test(x) || !/[\p{N}a-zA-Z]/u.test(x)) return whole;
    return word('wqSayAbsoluteValue', language, { x: BINARY.test(x) ? `(${x})` : x });
  });
}

// A power after a number, a closing bracket, or one letter standing alone (x², never cm² or m²: units the voice
// already says as "square centimetres").
const SUPER = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
const POWER = /(\p{N}|[)\]}]|(?<!\p{L})[a-ln-zA-Z])(?:([⁰¹²³⁴⁵⁶⁷⁸⁹]+)|\^(\d+))/gu;
function powers(text, language) {
  return text.replace(POWER, (whole, base, sup, caret) => {
    const n = sup ? [...sup].map((d) => SUPER[d]).join('') : caret;
    const said = n === '2' ? word('wqSaySquared', language) : n === '3' ? word('wqSayCubed', language)
      : word('wqSayToThePower', language, { n });
    return `${base} ${said}`;
  });
}

// After the operator words (so "40 - 2x" is still "40 minus …"): a whole number glued to one lowercase letter (3x,
// 12y, 4m, 2l) is said as a number word in English, which the voice reads as "three x". In the G6-8 quizzes a letter
// glued to a number is always a variable (a unit is spaced: "36 m"); "2s" (the plural), an ordinal (4th), a grid
// (5x5) and a decimal (0.5x) are left alone.
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function numberWords(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return n % 10 ? `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}` : TENS[n / 10];
  return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${numberWords(n % 100)}` : ''}`;
}
const COEFFICIENT = /(?<![\p{L}\p{N}.,])(\d{1,3})([a-rt-z])(?![\p{L}\p{N}])/gu;
function coefficients(text, language) {
  // Urdu: the Urdu voice's text step says a number standing alone as a word, so a space is enough ("6x" was "چھ گنا",
  // six times; "6 x" came back "six x", outputs/ur_coef.json).
  // English x as a capital: the live quiz voice (Soniox Reyna) said "two x" as "two times" or "two i's"; "two X" came
  // back "two x" in 16 of 16 takes across Reyna and Grace (outputs/stab_*.json; "ex" slipped once).
  return text.replace(COEFFICIENT, (whole, n, letter) => (isEnglish(language)
    ? `${numberWords(Number(n))} ${letter === 'x' ? 'X' : letter}` : `${n} ${letter}`));
}

/** Before the operator words: |a|, powers, grouping brackets (marked), signed numbers in brackets, a minus by a letter. */
function mark(text, language) {
  const t = String(text == null ? '' : text).replace(SIGN_GREEK, `${word('wqSayNegative', language)} `)
    .replace(SIGN_MINUS, '−').replace(LETTER_MINUS, ' − ');
  return groups(powers(absolute(t, language), language), language);
}

/** After the operator words: the bracket marks as the catalog's words, and 3x as "three x". */
function words(text, language) {
  const t = coefficients(text, language);
  if (!t.includes(OPEN) && !t.includes(CLOSE)) return t;
  return t
    .replace(/\s*\uE000\s*/g, ` ${word('wqSayOpenBracket', language)} `)
    .replace(/\s*\uE001/g, ` ${word('wqSayCloseBracket', language)}`)
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { mark, words, OPEN, CLOSE, numberWords };
