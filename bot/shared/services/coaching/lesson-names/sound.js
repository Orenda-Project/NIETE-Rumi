'use strict';
/**
 * One sound key for a name in either script, so "Ayesha" on a class list meets «عائشہ» in the lesson.
 *
 * Class lists are typed in English letters and lessons come back in Urdu script, so comparing spellings finds almost
 * nobody. Here the consonants must agree, in order, and the vowels only must not contradict each other: Urdu leaves the
 * short ones out, and English spells the long ones in several ways (Umar, Umer; Aisha, Ayesha).
 *
 * Pure: no I/O. `index(list)` files a list by its consonants once; `meets(word, index)` returns the spellings it fits.
 */

const URDU = {
  ب: 'b', پ: 'p', ت: 't', ٹ: 't', ث: 's', ج: 'j', چ: 'c', ح: 'h', خ: 'x', د: 'd', ڈ: 'd', ذ: 'z', ر: 'r', ڑ: 'r', ز: 'z', ژ: 'z',
  س: 's', ش: 'S', ص: 's', ض: 'z', ط: 't', ظ: 'z', غ: 'g', ف: 'f', ق: 'k', ک: 'k', گ: 'g', ل: 'l', م: 'm', ن: 'n', ں: 'n', ہ: 'h', ۃ: 'h',
  و: 'V', ؤ: 'V', ع: 'A', ا: 'A', آ: 'A', ی: 'Y', ے: 'Y', ئ: 'Y', // ھ only breathes on the letter before it: left out
};
const VOWEL = /[AYVaeiou]/;

/** Consonants in order (a doubled one counts once), with the vowels heard before, between and after them. */
function parts(letters) {
  const c = [];
  const v = [''];
  for (const x of letters) {
    if (VOWEL.test(x)) v[v.length - 1] += x;
    else if (!(c.length && c[c.length - 1] === x && v[v.length - 1] === '')) { c.push(x); v.push(''); }
  }
  return { c: c.join(''), v };
}

const urduParts = (w) => parts([...w].map((x) => URDU[x]).filter(Boolean));
/** A closing ہ is usually the vowel a («رابعہ» Rabia); sometimes it is heard (Fatimah), so both are tried. */
const urduForms = (w) => (/[ہۃ]$/.test(w) ? [urduParts(w), urduParts(`${w.slice(0, -1)}ا`)] : [urduParts(w)]);

const PAIRS = [['kh', 'x'], ['sh', 'S'], ['ch', 'c'], ['ph', 'f'], ['gh', 'g'], ['th', 't'], ['dh', 'd'], ['bh', 'b'], ['jh', 'j'], ['zh', 'z']];
/** English letters: "bh" can be one sound or two («سبحان» Subhan, «اسحاق» Ishaq), so both readings are kept. */
function latinForms(name) {
  const w = name.toLowerCase().replace(/[^a-z]/g, '').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/c(?!h)/g, 'k')
    .replace(/[wv]/g, 'V').replace(/y/g, 'Y');
  const one = PAIRS.reduce((s, [a, b]) => s.split(a).join(b), w);
  const two = w.split('kh').join('x').split('ch').join('c');
  return [...new Set([one, two])].map((s) => parts([...s]));
}

const HEARD_AS = { Y: /[ieY]/, V: /[ouV]/ };
/** Can these vowels be one and the same? `u` in Urdu, `l` in English letters, `at` first | middle | last in the word. */
function vowelsFit(u, l, at) {
  const long = u.replace(/A/g, '');
  if (at === 'first' && !l !== !u) return false;
  if (at === 'last') {
    if (!u) return !l || l === 'e';
    if (!long && !/a/.test(l)) return false;
  }
  if (!u) return !/V.|Y.|ee|oo|aa|ii|uu/.test(l);
  if (!l) return false;
  return [...long].every((x) => HEARD_AS[x].test(l));
}

function fits(urdu, latin) {
  const end = urdu.v.length - 1;
  return Boolean(urdu.c) && urdu.c === latin.c
    && urdu.v.every((u, i) => vowelsFit(u, latin.v[i], i === 0 ? 'first' : (i === end && 'last') || 'middle'));
}

/** @param {Iterable<string>} names in English letters */
function index(names) {
  const byConsonants = new Map();
  for (const name of new Set(names)) {
    for (const form of latinForms(name)) {
      if (!form.c) continue;
      if (!byConsonants.has(form.c)) byConsonants.set(form.c, []);
      byConsonants.get(form.c).push({ name, form });
    }
  }
  return byConsonants;
}

/** The names of an index that an Urdu word sounds like. */
function meets(word, byConsonants) {
  const out = new Set();
  for (const u of urduForms(String(word || ''))) {
    for (const { name, form } of byConsonants.get(u.c) || []) if (fits(u, form)) out.add(name);
  }
  return [...out];
}

/** How many consonants an Urdu word has: the more, the less it sounds like a name by accident. */
const consonants = (word) => urduParts(String(word || '')).c.length;

/** Two spellings in English letters of one name: Ayesha, Aysha, Aisha. */
function sameLatin(a, b) {
  if (a.toLowerCase() === b.toLowerCase()) return true;
  const B = latinForms(b);
  return latinForms(a).some((x) => x.c.length >= 2 && B.some((y) => x.c === y.c && x.v.every((v, i) => !v === !y.v[i]
    && (i < x.v.length - 1 || !v || v.slice(-1) === y.v[i].slice(-1)))));
}

module.exports = { index, meets, sameLatin, consonants };
