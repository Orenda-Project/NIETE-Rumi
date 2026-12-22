'use strict';
/**
 * A FAMOUS NAME IS NEVER A CHILD IN THE ROOM (bd-b5auce).
 *
 * The pupil-name scrub (transcript-quiz-pupils) blanks every word that matches
 * a child the recording names. With a child called «محمد» in the class, NIETE
 * prod quizzes read «حکیم ایک بچہ سعید», «وزیراعظم ایک بچہ محمد علی» and
 * «حضرت ایک بچہ صلی اللہ علیہ وآلہ وسلم».
 *
 * A name word right after a title (حضرت, حکیم, وزیراعظم, قائد اعظم, Hazrat,
 * Hakim…), or right before an honorific (ﷺ, صلی اللہ, علیہ السلام, رضی اللہ,
 * PBUH, "(RA)"…), belongs to a public figure, and the name run is kept whole:
 * up to three words, never across a postposition («نے», «کو»…), punctuation, or
 * (in English letters) a lower-case word. A title that is itself a recorded
 * child's name shields nothing, so «حکیم علی، بیٹھ جائیں» is still scrubbed.
 * And a word that is never a child on its own («اللہ» from «عبد اللہ») is kept
 * unless another word of the child's name stands beside it.
 *
 * Pure: no I/O.
 */

const TITLES = [
  'حضرت', 'حکیم', 'علامہ', 'قائداعظم', 'اعظم', 'وزیراعظم', 'صدر', 'شہید', 'مولانا', 'سلطان', 'نواب', 'ڈاکٹر',
  'بیگم', 'شیخ', 'امام', 'خلیفہ', 'پیغمبر', 'نبی', 'سیدنا', 'ملت', 'سرسید',
  'hazrat', 'prophet', 'hakim', 'allama', 'quaid', 'quaid-e-azam', 'azam', 'president', 'minister', 'king', 'queen', 'sultan',
  'saint', 'maulana', 'sheikh', 'shaikh', 'imam', 'begum', 'nawab', 'caliph', 'dr',
];
// Not titles here: teachers call a pupil "Mr. X", «جناب X صاحب», «محترمہ X» (prod replay, 22 Dec).
const HONORIFICS = ['ﷺ', 'صلی', 'صلے', 'علیہ', 'علیہا', 'علیہم', 'رضی', 'رحمۃ', 'رحمتہ', 'رحمہ', 'pbuh'];
// short forms that are ordinary words ("saw", "as") count only inside brackets: "(SAW)", "(RA)"
const HONORIFICS_IN_BRACKETS = ['saw', 'sws', 'ra', 'as', 'rah', 'ص', 'ع', 'رض'];
// a famous name never runs across these
const STOP_UR = ['نے', 'کو', 'کا', 'کی', 'کے', 'سے', 'میں', 'پر', 'اور', 'بھی', 'ہی', 'تو', 'نہ', 'نہیں', 'ہے', 'ہیں',
  'تھا', 'تھی', 'تھے', 'کہ', 'جو', 'یہ', 'وہ', 'آپ', 'ہم'];
const WINDOW = 3;
// A word of a child's name that is never a child on its own: «اللہ» from «عبد اللہ»,
// «رسول» from «غلام رسول», a title the digest kept with a name. Blanked only beside
// another word of the name. Prod replay, 22 Dec: 27 of 588 recordings had «اللہ»
// recorded this way, so «اللہ تعالیٰ» and «صلی اللہ علیہ» were blanked.
const NEVER_A_CHILD_ALONE = ['اللہ', 'رسول', 'الدین', 'النبی', 'الرحمن', 'میڈم', 'ٹیچر', 'استاد', 'سر', 'مس', 'باجی',
  'allah', 'ullah', 'rasool', 'rasul', 'uddin', 'madam', 'teacher', 'sir', 'miss'];

let sets = null;
const setsFor = (norm) => sets || (sets = {
  titles: new Set(TITLES.map(norm)), honorifics: new Set(HONORIFICS.map(norm)),
  bracketed: new Set(HONORIFICS_IN_BRACKETS.map(norm)), stop: new Set(STOP_UR.map(norm)),
  alone: new Set(NEVER_A_CHILD_ALONE.map(norm)),
});

/**
 * The indices of `parts` (a text split into words and gaps) that are a word of
 * a public figure's name.
 * @param {string[]} parts
 * @param {{ norm: (w: string) => string, isPupil: (normalised: string) => boolean, isGap: (part: string) => boolean }} how
 * @returns {Set<number>}
 */
function famousNameParts(parts, { norm, isPupil, isGap }) {
  const S = setsFor(norm);
  const words = parts.map((p, i) => (isGap(p) ? -1 : i)).filter((i) => i >= 0);
  const joined = (a, b, brackets) => parts.slice(a + 1, b).every((p) => p === '' || /^\s+$/.test(p) || p === '.' || (brackets && p === '('));
  const nameLike = (i) => (/\p{Script=Arabic}/u.test(parts[i]) ? !S.stop.has(norm(parts[i])) : /^\p{Lu}/u.test(parts[i]));
  const keep = new Set();
  words.forEach((wi, k) => {
    const w = norm(parts[wi]);
    if (S.titles.has(w) && !isPupil(w)) {
      for (let j = k + 1; j <= k + WINDOW && j < words.length && joined(words[j - 1], words[j]) && nameLike(words[j]); j += 1) keep.add(words[j]);
    }
    const inBrackets = k > 0 && parts.slice(words[k - 1] + 1, wi).includes('(');
    if (S.honorifics.has(w) || (inBrackets && S.bracketed.has(w))) {
      for (let j = k - 1; j >= k - WINDOW && j >= 0 && joined(words[j], words[j + 1], true) && nameLike(words[j]); j -= 1) keep.add(words[j]);
    }
    if (S.alone.has(w)) {
      const nameBeside = (j) => j >= 0 && j < words.length && joined(Math.min(words[j], wi), Math.max(words[j], wi))
        && !S.alone.has(norm(parts[words[j]])) && isPupil(norm(parts[words[j]]));
      if (!nameBeside(k - 1) && !nameBeside(k + 1)) keep.add(wi);
    }
  });
  return keep;
}

module.exports = { famousNameParts };
