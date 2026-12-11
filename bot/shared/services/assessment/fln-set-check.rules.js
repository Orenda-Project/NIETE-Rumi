'use strict';
/**
 * Spec 9.8 checks of the FLN set validator. Pure: strings in, problem codes out;
 * fln-set-check.js decides where each applies and prefixes the location.
 *   r4PairProblems       U2: two adjacent letters in an Urdu R4 row, joined in reading order, must not spell a
 *                        word (spec 10.1: a child reads first-then-next; both directions has no valid order).
 *   r4GridProblems       U2: a row may not open with ا or ب, put two letters of one dot family side by side, or
 *                        put an aspirate next to its own plain letter (spec 10.6).
 *   practiceR4Problems   a practice R4 piece: U2 per line (Urdu), and at most 1 letter shared with any form R4 row.
 *   mathsIsolateProblems an operator or blank run next to a digit, outside a U+2066..U+2069 isolate (same line).
 *                        Also two bare numbers split only by spaces (bd-zf49au.9).
 *   r3ReuseProblems      an Urdu R3 word that also appears in the same form's R1 passage or R1/R2 items: the child
 *                        has just read it, so it no longer tests word reading (bd-zf49au.8).
 *   r4CrossFormRunProblems no two forms of a band share a 4-letter R4 run, in any round: a child re-tested on
 *                        the next form must not meet the same row (bd-zf49au.8).
 */
const U = require('./fln-set-check.urdu');

// Real two-letter (and letter + aspirate) words a child could read off adjacent R4 letters. The first line is
// the ruling's minimum; the rest are common words added for the same reason. Exact strings, no folding.
const U2_WORDS = new Set([
  ...'تم من کس سن تر رش کش کی جپ نم سب اب تب جب کب دم ہم دن رس بس گم نر پر سر در کر مت تک نک لب رب اس ان پل دل مل چل کل گل'.split(' '),
  ...'شک بر بل بن تن جن گن چن کم غم جم ڈر گر مر چپ گپ سچ بچ دب شب کے سے نے ہے کو تو جو دو رو سو یہ وہ نہ جا لا با پا آپ'.split(' '),
  ...'بھی کھا پھر گھر تھا تھی دھن ہر کہ رہ دس جس رک رن سم'.split(' '),
]);

function r4PairProblems(letters) {
  const out = [];
  for (let i = 1; i < letters.length; i += 1) {
    const w = letters[i - 1] + letters[i];
    const p = `r4-pair-spells-word:${w}`;
    if (U2_WORDS.has(w) && !out.includes(p)) out.push(p);
  }
  return out;
}

const FAMILIES = ['ب پ ت ٹ ث', 'ج چ ح خ', 'د ڈ ذ', 'ر ڑ ز ژ', 'س ش', 'ص ض', 'ط ظ', 'ع غ', 'ف ق'].map((f) => f.split(' '));
const plain = (x) => (x.length > 1 && x.endsWith('ھ') ? x.slice(0, -1) : null);
function r4GridProblems(letters) {
  const out = [];
  if (['ا', 'ب'].includes(letters[0])) out.push(`r4-starts-with:${letters[0]}`);
  for (let i = 1; i < letters.length; i += 1) {
    const [a, b] = [letters[i - 1], letters[i]];
    if (a !== b && FAMILIES.some((f) => f.includes(a) && f.includes(b))) out.push(`r4-same-family-adjacent:${a} ${b}`);
    if (plain(a) === b || plain(b) === a) out.push(`r4-aspirate-next-to-own-letter:${a} ${b}`);
  }
  return out;
}

function practiceR4Problems(piece, { lang, formR4Rows = [] } = {}) {
  if (!piece || piece.rung !== 'R4') return [];
  const text = String(piece.child_text || '');
  // The reading-order pair rules are Urdu rules; an English piece starts with none.
  const out = [];
  if (lang === 'ur') out.push(...new Set(text.split('\n').flatMap((line) => r4PairProblems(U.tokens(line)))));
  const mine = [...new Set(U.tokens(text))];
  formR4Rows.forEach((row, i) => {
    const shared = mine.filter((l) => row.includes(l));
    if (shared.length > 1) out.push(`r4-shares-letters-with-form-row-${i + 1}:${shared.join(' ')}`);
  });
  return out;
}

const OPS = '+-−×÷=<>';
const DIGIT = /[0-9۰-۹]/;
function mathsIsolateProblems(text) {
  const out = [];
  const add = (p) => { if (!out.includes(p)) out.push(p); };
  for (const line of String(text ?? '').split('\n')) {
    const cells = []; let depth = 0;
    for (const ch of line) {
      if (ch === '⁦' || ch === '⁧' || ch === '⁨') depth += 1;
      else if (ch === '⁩') depth = Math.max(0, depth - 1);
      else cells.push({ ch, free: depth === 0 });
    }
    // A run of free operators, blanks and spaces; it fails when a digit sits right before or after it.
    for (let i = 0; i < cells.length; i += 1) {
      if (!cells[i].free || !(OPS + '_ \t').includes(cells[i].ch)) continue;
      let j = i; while (j < cells.length && cells[j].free && (OPS + '_ \t').includes(cells[j].ch)) j += 1;
      const run = cells.slice(i, j).map((c) => c.ch).join('');
      if (DIGIT.test((cells[i - 1] || {}).ch || '') || DIGIT.test((cells[j] || {}).ch || '')) {
        for (const ch of run) if (OPS.includes(ch)) add(`operator-outside-isolate:${ch}`);
        if (run.includes('_')) add('blank-outside-isolate');
        // Only spaces between two bare numbers: the two numbers swap places in a right-to-left line.
        const prev = cells[i - 1]; const next = cells[j];
        if (!/[^ \t]/.test(run) && prev && next && prev.free && next.free && DIGIT.test(prev.ch) && DIGIT.test(next.ch)) {
          add('digits-split-outside-isolate');
        }
      }
      i = j - 1;
    }
  }
  return out;
}

/** Two forms of one round share no adjacent R4 pair, in either order (bd-zf49au.8). Shown in the first form's order. */
function r4CrossFormPairProblems(sets) {
  const pairs = (s) => {
    const c = s.examJson?._oral?.content?.find((x) => x.rung === 'R4');
    const l = (c?.items || []).map((i) => i.ask);
    const m = new Map();
    for (let i = 1; i < l.length; i += 1) {
      const k = [l[i - 1], l[i]].sort().join(' ');
      if (!m.has(k)) m.set(k, `${l[i - 1]} ${l[i]}`);
    }
    return m;
  };
  const out = [];
  for (let i = 0; i < sets.length; i += 1) {
    for (let j = i + 1; j < sets.length; j += 1) {
      if (sets[i].round !== sets[j].round) continue;
      const b = pairs(sets[j]);
      for (const [k, shown] of pairs(sets[i])) if (b.has(k)) out.push(`r4-forms-share-pair:${sets[i].form},${sets[j].form}:${shown}`);
    }
  }
  return out;
}

/** No two forms of a band share a 4-letter R4 run, in any round: a child re-tested on the next form must not meet the same row (bd-zf49au.8). */
function r4CrossFormRunProblems(sets) {
  const runs = (s) => {
    const c = s.examJson?._oral?.content?.find((x) => x.rung === 'R4');
    const l = (c?.items || []).map((i) => i.ask);
    const r = new Set();
    for (let i = 3; i < l.length; i += 1) r.add(l.slice(i - 3, i + 1).join(' '));
    return r;
  };
  const out = [];
  for (let i = 0; i < sets.length; i += 1) {
    for (let j = i + 1; j < sets.length; j += 1) {
      const b = runs(sets[j]);
      for (const k of runs(sets[i])) {
        const p = `r4-forms-share-run:${sets[i].form},${sets[j].form}:${k}`;
        if (b.has(k) && !out.includes(p)) out.push(p);
      }
    }
  }
  return out;
}

function r3ReuseProblems(content) {
  const seen = new Set();
  const add = (v) => [].concat(v || []).forEach((t) => String(t).match(/[\u0600-\u06FF]+/g)?.forEach((w) => seen.add(w)));
  for (const c of content || []) {
    if (c.rung !== 'R1' && c.rung !== 'R2') continue;
    add(c.script);
    for (const i of c.items || []) { add(i.ask); add(i.answer); add(i.accept); }
  }
  const r3 = (content || []).find((c) => c.rung === 'R3');
  return r3 ? (r3.items || []).map((i) => i.ask).filter((w) => seen.has(w)).map((w) => `r3-word-in-form:${w}`) : [];
}

module.exports = { U2_WORDS, r3ReuseProblems, r4PairProblems, r4GridProblems, r4CrossFormPairProblems, r4CrossFormRunProblems, practiceR4Problems, mathsIsolateProblems };
