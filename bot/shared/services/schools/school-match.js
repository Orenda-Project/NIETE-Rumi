'use strict';
/**
 * Is this typed school name the same school as that row? (bd-d2bdah)
 *
 * Pure, no I/O. The registration Flow's duplicate gate stands on it: a second teacher at a school her colleague already
 * added must be offered that school, not be let to add a copy. So it is tuned to say "same" when the words are the same
 * school spelled another way, and "different" when they are two schools that share words (IMSB and IMSG at one sector,
 * G-7/2 and G-9/1, a primary and a high school of the same name). A wrong "same" costs her one tap (she may still say
 * hers is different); a wrong "different" is the duplicate this exists to stop.
 *
 *   - Urdu letters fold to one spelling (Arabic yeh/kaf/heh variants, harakat, tatweel, zero-width marks).
 *   - School words are made one word each (govt, gov't, government; scool, school; girl, girls).
 *   - A token is also compared by its SKELETON (consonants only, vowels dropped, Urdu letters mapped to the Latin
 *     consonant they stand for), so Noor, Nur and نور are one token and kmnt is both community and کمیونٹی.
 *   - A gender, a level, or a sector number that DIFFERS makes two names different schools at once.
 */

// Urdu / Arabic letter variants → the one letter used here.
const LETTER_FOLD = {
  'ي': 'ی', 'ى': 'ی', 'ې': 'ی', 'ۍ': 'ی', 'ئ': 'ی',
  'ك': 'ک', 'ڭ': 'ک',
  'ه': 'ہ', 'ة': 'ہ', 'ۃ': 'ہ', 'ھ': 'ہ',
  'ۓ': 'ے', 'ﮯ': 'ے',
  'أ': 'ا', 'إ': 'ا', 'ٱ': 'ا', 'آ': 'ا',
  'ؤ': 'و',
  'ڵ': 'ل',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};
const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;   // harakat, tatweel, zero-width and bidi controls

/** Lowercase, accents and Urdu marks dropped, letter variants merged, brackets and commas made spaces. */
function fold(s) {
  let t = String(s == null ? '' : s).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(MARKS, '');
  t = [...t].map((c) => LETTER_FOLD[c] || c).join('').toLowerCase();
  return t.replace(/[()[\]{},;:'"“”‘’!?،؛]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Whole-word spellings made one word. Keys are folded already.
const WORD = {
  govt: 'government', gov: 'government', goverment: 'government', gvt: 'government', gov: 'government',
  skool: 'school', scool: 'school', schol: 'school', schools: 'school', sch: 'school', 'سکول': 'school', 'اسکول': 'school', 'مدرسہ': 'school',
  girl: 'girls', gals: 'girls', 'گرلز': 'girls', 'لڑکیاں': 'girls', 'بچیاں': 'girls',
  boy: 'boys', 'بوائز': 'boys', 'لڑکے': 'boys',
  prim: 'primary', 'پرائمری': 'primary', mid: 'middle', 'مڈل': 'middle', 'ہائی': 'high', 'ہائر': 'higher', sec: 'secondary', 'سیکنڈری': 'secondary',
  'گورنمنٹ': 'government', 'سرکاری': 'government', 'ماڈل': 'model', 'کالج': 'college', 'کمیونٹی': 'community', 'ایلیمنٹری': 'elementary',
  center: 'centre', centre: 'centre', 'سنٹر': 'centre', 'مرکز': 'centre',
};
// The ICT prefixes, spelled out, so "IMSG G-9/1" and "Islamabad Model School for Girls G-9/1" meet.
const PREFIX = {
  imsg: 'islamabad model school girls', imsb: 'islamabad model school boys', ims: 'islamabad model school',
  imcg: 'islamabad model college girls', imcb: 'islamabad model college boys', ghs: 'government high school',
  gps: 'government primary school', ggps: 'government girls primary school', gbps: 'government boys primary school',
  ghss: 'government higher secondary school',
};
const STOP = new Set(['the', 'of', 'for', 'and', 'in', 'at', 'no', 'number', 'a']);
const GENDER = new Set(['boys', 'girls']);
const LEVEL = new Set(['primary', 'middle', 'high', 'higher', 'secondary', 'elementary', 'college']);
// Words that do not tell one school from another on their own.
const GENERIC = new Set(['school', 'government', 'model', 'public', 'boys', 'girls', 'primary', 'middle', 'high', 'higher', 'secondary', 'elementary', 'college', 'centre', 'islamabad', 'federal', 'education', 'educational']);

/** The words of a school name as comparable tokens. */
function tokens(name) {
  let t = fold(name).replace(/\(\s*[ivxlc]+\s*-\s*[ivxlc]+\s*\)/g, ' ').replace(/\b[ivxlc]+\s*-\s*[ivxlc]+\b/g, ' ');
  // The sector or street number: g-9/1, g 9/1, g9/1 are one token.
  t = t.replace(/\b([a-z])\s*-?\s*(\d+)\s*[-/]\s*(\d+)\b/g, '$1$2$3').replace(/\b([a-z])\s*-\s*(\d+)\b/g, '$1$2');
  const raw = t.replace(/[-/\\.]/g, ' ').split(/\s+/).filter(Boolean);
  const out = [];
  for (const w0 of raw) {
    let w = w0.replace(/[^\p{L}\p{N}]/gu, '');
    if (!w) continue;
    w = WORD[w] || w;
    const expanded = PREFIX[w];
    for (const x of (expanded ? expanded.split(' ') : [w])) if (!STOP.has(x)) out.push(WORD[x] || x);
  }
  // "g" then "91" typed apart → g91
  const merged = [];
  for (let i = 0; i < out.length; i++) {
    if (/^[a-z]$/.test(out[i]) && /^\d+$/.test(out[i + 1] || '')) { merged.push(out[i] + out[i + 1]); i += 1; } else merged.push(out[i]);
  }
  return merged;
}

// Urdu letter → the Latin consonant it stands for ('' = a vowel or a mark).
const URDU = {
  'ب': 'b', 'پ': 'p', 'ت': 't', 'ٹ': 't', 'ث': 's', 'ج': 'j', 'چ': 'k', 'ح': 'h', 'خ': 'k', 'د': 'd', 'ڈ': 'd', 'ذ': 's', 'ر': 'r', 'ڑ': 'r',
  'ز': 's', 'ژ': 's', 'س': 's', 'ش': 's', 'ص': 's', 'ض': 's', 'ط': 't', 'ظ': 's', 'ع': '', 'غ': 'g', 'ف': 'f', 'ق': 'k', 'ک': 'k', 'گ': 'g',
  'ل': 'l', 'م': 'm', 'ن': 'n', 'ں': 'n', 'و': '', 'ہ': 'h', 'ی': '', 'ے': '', 'ا': '', 'ء': '',
};

/** Consonants only, one letter per sound: noor, nur and نور are all "nr". Tokens with a digit are returned as they are. */
function skeleton(word) {
  const w = fold(word).replace(/[^\p{L}\p{N}]/gu, '');
  if (/\d/.test(w)) return w;
  let s = '';
  const chars = [...w];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (URDU[c] !== undefined) { s += URDU[c]; continue; }
    const two = c + (chars[i + 1] || '');
    if (['ph'].includes(two)) { s += 'f'; i += 1; continue; }
    if (['sh', 'th', 'dh', 'gh', 'kh', 'bh', 'jh', 'ch'].includes(two)) { s += two === 'sh' ? 's' : two === 'ch' ? 'k' : two[0]; i += 1; continue; }
    if ('aeiouywv'.includes(c)) continue;
    if (c === 'q' || c === 'c') s += 'k';
    else if (c === 'z') s += 's';
    else if (/[a-z]/.test(c)) s += c;
  }
  return s.replace(/(.)\1+/g, '$1');
}

function editDistance(a, b, cap) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}

const hasDigit = (w) => /\d/.test(w);

/** Do two tokens read as one word? Exact, a slip of one or two letters, or the same consonants. */
function tokenMatch(x, y) {
  if (x === y) return true;
  if (hasDigit(x) || hasDigit(y)) return false;                       // sector numbers match exactly or not at all
  const cap = Math.min(x.length, y.length) >= 8 ? 2 : Math.min(x.length, y.length) >= 5 ? 1 : 0;
  if (cap && editDistance(x, y, cap) <= cap) return true;
  const sx = skeleton(x); const sy = skeleton(y);
  if (sx.length >= 2 && sx === sy) return true;
  if (sx.length >= 4 && sy.length >= 4 && editDistance(sx, sy, 1) <= 1) return true;
  return false;
}

/**
 * How alike two names are, and whether they are the same school.
 * @returns {{similar: boolean, score: number, why: string}}
 */
function similarity(a, b) {
  const A = tokens(a); const B = tokens(b);
  if (A.join('').length < 2 || B.join('').length < 2) return { similar: false, score: 0, why: 'empty' };
  const ca = A.join(''); const cb = B.join('');
  if (ca === cb) return { similar: true, score: 1, why: 'same' };

  // Things that make two names two schools at once.
  const gA = A.filter((w) => GENDER.has(w)); const gB = B.filter((w) => GENDER.has(w));
  if (gA.length && gB.length && !gA.some((w) => gB.includes(w))) return { similar: false, score: 0, why: 'gender' };
  const lA = A.filter((w) => LEVEL.has(w)); const lB = B.filter((w) => LEVEL.has(w));
  if (lA.length && lB.length && !lA.some((w) => lB.includes(w))) return { similar: false, score: 0, why: 'level' };
  const dA = A.filter(hasDigit); const dB = B.filter(hasDigit);
  if (dA.length && dB.length && !dA.some((w) => dB.includes(w))) return { similar: false, score: 0, why: 'number' };

  const [small, big] = A.length <= B.length ? [A, B] : [B, A];
  const used = new Set();
  let matched = 0; let distinctive = 0;
  for (const w of small) {
    const j = big.findIndex((x, i) => !used.has(i) && tokenMatch(w, x));
    if (j >= 0) { used.add(j); matched += 1; if (!GENERIC.has(w) || hasDigit(w)) distinctive += 1; }
  }
  const dice = (2 * matched) / (A.length + B.length);
  const score = Math.round(dice * 100) / 100;
  // Whole names a letter or two apart, however they were split into words.
  const closeAsText = Math.min(ca.length, cb.length) >= 8 && editDistance(ca, cb, 2) <= 2;
  if (closeAsText && distinctive >= 1) return { similar: true, score: Math.max(score, 0.9), why: 'text' };
  if (distinctive < 1) return { similar: false, score, why: 'generic' };
  if (matched === small.length && small.length >= 2 && dice >= 0.5) return { similar: true, score, why: 'contained' };
  if (matched === small.length && small.length === 1 && big.length <= 2 && !GENERIC.has(small[0]) && small[0].length >= 4) return { similar: true, score, why: 'single' };
  if (dice >= 0.75) return { similar: true, score, why: 'dice' };
  return { similar: false, score, why: 'low' };
}

const digitsOf = (e) => String(e == null ? '' : e).replace(/\D/g, '');

/**
 * The school a typed one most likely is, among rows already narrowed to her area.
 * 'emis' = the same EMIS (a hard stop); 'similar' = a name that reads as the same school; 'none'.
 * @param {Array<{id:string,name:string,emis?:?string}>} rows
 * @param {{name:string, emis?:string}} typed
 */
function findDuplicate(rows, typed) {
  const emis = digitsOf(typed && typed.emis);
  if (emis) {
    const hit = (rows || []).find((r) => digitsOf(r.emis) === emis);
    if (hit) return { kind: 'emis', school: hit };
  }
  const scored = (rows || [])
    .map((r) => ({ r, ...similarity(typed && typed.name, r.name) }))
    .filter((x) => x.similar)
    .sort((x, y) => y.score - x.score);
  if (!scored.length) return { kind: 'none' };
  return { kind: 'similar', school: scored[0].r, score: scored[0].score, others: scored.slice(1, 4).map((x) => x.r) };
}

module.exports = { fold, tokens, skeleton, similarity, findDuplicate, tokenMatch, editDistance, digitsOf };
