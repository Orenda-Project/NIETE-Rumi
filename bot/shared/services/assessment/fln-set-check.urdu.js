'use strict';
/**
 * The Urdu text rules of the FLN set validator: SPEC-urdu-text U3 and U6 (shipped text
 * must already be clean), the exposure normalisation (U6), and the Urdu maths paper rules (SPEC-numeracy F5a).
 * Pure: strings in, problem strings out ('<code>' or '<code>:<detail>'). fln-set-check.js decides where each
 * rule applies.
 */

const LETTER = '[\\u0621-\\u063A\\u0641-\\u064A\\u066E-\\u06D3\\u06FA-\\u06FC]';
const LETTER_RE = new RegExp(LETTER);
const SPLIT = /[\s⁦-⁩۔،؟!?.,:;"'()\-«»/]+/;
const hex = (ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;

// Arabic look-alikes: kaf, yeh, alef maksura, heh, heh-goal with hamza, teh marbuta.
const BANNED = new Set(['ك', 'ي', 'ى', 'ه', 'ۀ', 'ة']);
// Banned in R1-R3 and word lists (U3); the two function words are fine in R1/R2 sentences.
const HOMOGRAPHS = new Set(['ملک', 'علم', 'قدر', 'حکم', 'عرض', 'شعر', 'کل', 'گل', 'بل', 'اس', 'ان', 'بنا', 'ملا', 'مل', 'پل', 'کھلا', 'سنا', 'دکھ']);
const FUNCTION_WORDS = new Set(['اس', 'ان']);
// Bare words that read two ways with no sentence around them (ہنس: laugh / swan). Word lists only; passages fix the meaning.
const WORDLIST_HOMOGRAPHS = new Set(['ہنس']);
// The rejected variants of the pinned-spelling table (U3), plus the joined compound verbs.
const REJECTED_SPELLING = ['کیونکہ', 'کیلئے', 'کے لئے', 'اسلئے', 'انہیں', 'تمہیں', 'تمہارا', 'ذمہداری','توتا'];
const JOINED_PAIRS = new Set(['کھالیا', 'چلاگیا', 'دیکھلیا']);
// Words whose gol-he must not be written as do-chashmi (U6), and the real aspirate words that look like them.
const GOL_HE = new Set(['کہا', 'کہانی', 'یہ', 'وہ', 'کہاں', 'یہاں', 'وہاں', 'پہلے', 'کہنا', 'رہنا', 'بہت', 'مہینہ', 'شہر', 'دوپہر']);
const ASPIRATE_OK = new Set(['بھائی', 'پھول', 'تھا', 'کھانا', 'کھا', 'گھر', 'دھوپ', 'چھت', 'انھیں', 'تمھیں', 'تمھارا']);
// Maths words outside the textbook glossary (F5a), for review.
const LOAN_TERMS = ['پلس', 'مائنس', 'فریکشن', 'ڈیوائڈ', 'ڈیوائیڈ', 'سبٹریکٹ', 'ایڈ', 'ملٹی پلائی', 'پلیس ویلیو'];

const tokens = (s) => String(s).split(SPLIT).filter(Boolean);

/** One letter = one base letter; an aspirate (letter + U+06BE) is one (U3). */
function letterCount(word) {
  return [...word].filter((c) => LETTER_RE.test(c) && c !== 'ھ').length;
}

function urduProblems(text, { izafat = true, homographs = true, functionWords = false } = {}) {
  const s = String(text ?? '');
  const out = [];
  const add = (p) => { if (!out.includes(p)) out.push(p); };
  for (const ch of s) if (BANNED.has(ch)) add(`banned-codepoint:${hex(ch)}`);
  if (/[٠-٩]/.test(s)) add('arabic-indic-digit');
  if (/[ً-ٰٟ]/.test(s)) add('diacritic');
  if (/[‌‍]/.test(s)) add('joiner');
  if (/آ/.test(s)) add('decomposed-madda');
  if (/یٔ/.test(s)) add('decomposed-hamza');
  if (izafat && /ۂ/.test(s)) add('izafat-hamza');
  if (new RegExp(`\\u06BA(?=${LETTER})`).test(s)) add('medial-noon-ghunna');
  const flat = s.replace(/\s+/g, ' ');
  for (const bad of REJECTED_SPELLING) if (flat.includes(bad)) add(`rejected-spelling:${bad}`);
  for (const t of tokens(s)) {
    if (letterCount(t) > 10) add(`run-on:${t}`);
    if (JOINED_PAIRS.has(t)) add(`run-on-pair:${t}`);
    if (homographs && HOMOGRAPHS.has(t) && !(functionWords && FUNCTION_WORDS.has(t))) add(`homograph:${t}`);
    if (t.includes('ھ') && !ASPIRATE_OK.has(t) && GOL_HE.has(t.replace(/ھ/g, 'ہ'))) add(`gol-he-as-aspirate:${t}`);
  }
  return out;
}

/** An R4 aspirate item: exactly one letter and U+06BE. */
function isAspirate(s) {
  return new RegExp(`^${LETTER}\\u06BE$`).test(s) && s[0] !== 'ھ';
}

const golHeListProblems = (list) => list.filter((w) => w.includes('ھ')).map((w) => `gol-he-has-do-chashmi:${w}`);
const aspirateListProblems = (list) => list.filter((w) => !w.includes('ھ')).map((w) => `aspirate-missing-do-chashmi:${w}`);

/** The exposure-check fold, in the U6 order (the madda fold must come before diacritics go). */
function normalise(s) {
  return String(s ?? '')
    .replace(/آ/g, 'آ')
    .replace(/ك/g, 'ک')
    .replace(/[يى]/g, 'ی')
    .replace(/[هۀ]/g, 'ہ')
    .replace(/ة/g, 'ۃ')
    .replace(/یٔ/g, 'ئ')
    .replace(/ۂ/g, 'ہ').replace(/ۓ/g, 'ے')
    .replace(/ھ/g, 'ہ')
    .replace(/[‌‍]/g, '')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) - (d.charCodeAt(0) >= 0x06F0 ? 0x06F0 : 0x0660)))
    .replace(/[\s ]+/g, ' ').trim();
}

const grams = (s, n = 4) => {
  const t = tokens(normalise(s));
  return Array.from({ length: Math.max(0, t.length - n + 1) }, (_, i) => t.slice(i, i + n).join(' '));
};

/** From the texts and words of the exposure corpora (read by the caller, never copied into the repo). */
function buildBlocklist(texts = [], words = []) {
  return { grams: new Set(texts.flatMap((t) => grams(t))), words: new Set(words.map(normalise)) };
}

function exposureProblems(text, block) {
  const out = grams(text).filter((g) => block.grams.has(g)).map((g) => `exposure-4gram:${g}`);
  for (const t of tokens(normalise(text))) if (block.words.has(t)) out.push(`exposure-word:${t}`);
  return out;
}

/** Urdu maths paper: every digit inside an LTR isolate, Urdu numerals, no separators, no typed fractions. */
function mathsBidiProblems(text) {
  const s = String(text ?? '').replace(/<span dir="ltr">/g, '⁦').replace(/<\/span>/g, '⁩');
  const out = [];
  if (/[٠-٩]/.test(s)) out.push('arabic-indic-digit');
  if (/[\d۰-۹][٬,،][\d۰-۹]/.test(s)) out.push('thousands-separator');
  if (/[\d۰-۹]\s*\/\s*[\d۰-۹]/.test(s)) out.push('typed-fraction');
  let depth = 0;
  for (const ch of s) {
    if (ch === '⁦') depth += 1;
    else if (ch === '⁩') depth = Math.max(0, depth - 1);
    else if (depth === 0 && /[\d۰-۹]/.test(ch)) { out.push('unisolated-digits'); break; }
  }
  return out;
}

function mathsTermProblems(text) {
  const s = String(text ?? '');
  const t = new Set(tokens(s));
  return LOAN_TERMS.filter((w) => (w.includes(' ') ? s.includes(w) : t.has(w))).map((w) => `non-glossary-term:${w}`);
}

module.exports = { urduProblems, letterCount, isAspirate, golHeListProblems, aspirateListProblems, normalise, buildBlocklist, exposureProblems, mathsBidiProblems, mathsTermProblems, tokens, GOL_HE, ASPIRATE_OK, WORDLIST_HOMOGRAPHS };
