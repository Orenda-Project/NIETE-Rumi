'use strict';
/**
 * Takes what was said in a lesson out of the data made from it, and leaves the scores, the advice and the shape.
 *
 * A text is emptied ('') when
 *   1. its field always holds what somebody said: a quote, evidence, a moment, an answer, a transcript (SAID); or
 *   2. it repeats five words in a row of the lesson, or a shorter piece of it stands in quotation marks; or
 *   3. it sums up evidence and quotes anybody: a translated quote is a quote, and no word of it is in the lesson text.
 * The fields alone are not enough: the report's own sentences repeat the lesson, and the model misspells field names.
 *
 * A text is emptied whole, never shortened, and no field is added or dropped. The database checks exactly that before it
 * accepts the change (seven_day_clear), so a mistake here cannot touch a score.
 *
 * Pure: no I/O. What it is given is not changed.
 */

const IN_A_ROW = 5;

const fieldName = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
// Fields of a report, an observation form or the chat about a lesson that hold what was said, written or seen in it.
const SAID = new RegExp(['quote', 'evidence(?!summary|review)', '^whath', '^transcript(?:text)?$', 'fromtranscript$', '^visibletext$', '^answer$',
  '^examples', '^moment$', '^teacherreflection', '^ev[a-f]\\d+$', '^fide\\d*$'].join('|'));
const SUMS_UP = /evidencesummary/;
// The name of a lesson is not a quote, even if the teacher read it out.
const NAMES_THE_LESSON = /topic$|^title$|^lessonlabel$|^subject$/;
// A quiz keeps what the class and the teacher get from it; what it was made from goes.
const QUIZ_SAID = /quote|^said$|^asspoken$|^examplesused$|^errors$|^people$|^pupiltokens$/;
const SECTION_CODE = /^[a-f]\d*$/; // evidence: { B2: '…' }

const QUOTATION = /["“«‘]([^"“”«»‘’]{3,})["”»’]/g;
const wordsIn = (s) => String(s || '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];

/** Everything that was heard, ready to be asked "was this said?" */
function ear(texts) {
  const runs = new Set();
  const all = texts.map((t) => {
    const w = wordsIn(t);
    for (let i = 0; i + IN_A_ROW <= w.length; i += 1) runs.add(w.slice(i, i + IN_A_ROW).join(' '));
    return ` ${w.join(' ')} `;
  });
  return {
    repeats(text) {
      const w = wordsIn(text);
      for (let i = 0; i + IN_A_ROW <= w.length; i += 1) if (runs.has(w.slice(i, i + IN_A_ROW).join(' '))) return true;
      return quotations(text).some((q) => all.some((t) => t.includes(` ${q.join(' ')} `)));
    },
  };
}

const quotations = (text) => [...String(text).matchAll(QUOTATION)].map((m) => wordsIn(m[1])).filter((w) => w.length >= 2);

/**
 * @param {*} value  report data, chat state, form answers: any JSON
 * @param {object} o
 * @param {string[]} [o.heard]  the lesson's text, the coach's talk, the teacher's spoken answers
 * @param {Set<string>} [o.gone] links and keys of files that are deleted: emptied wherever they stand
 * @param {'report'|'quiz'} [o.rules]
 * @returns {{ value: *, emptied: number }}
 */
function wordsOut(value, { heard = [], gone = new Set(), rules = 'report' } = {}) {
  const quiz = rules === 'quiz';
  const said = quiz ? QUIZ_SAID : SAID;
  const listen = ear(quiz ? [] : heard.filter(Boolean));
  let emptied = 0;

  const goes = (text, field, parent) => {
    if (gone.has(text) || said.test(field)) return true;
    if (quiz) return said.test(parent); // people: [{ ur, en }]
    if (field === 'text' && parent === 'moment') return true;
    if (NAMES_THE_LESSON.test(field)) return false;
    return listen.repeats(text) || (SUMS_UP.test(field) && quotations(text).length > 0);
  };
  const walk = (v, field, parent) => {
    if (typeof v === 'string') {
      if (!v || !goes(v, field, parent)) return v;
      emptied += 1;
      return '';
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, field, parent));
    if (!v || typeof v !== 'object') return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => {
      const name = fieldName(k);
      return [k, SECTION_CODE.test(name) && said.test(field) ? walk(x, field, parent) : walk(x, name, field)];
    }));
  };

  if (!value || typeof value !== 'object') return { value, emptied };
  const out = walk(value, '', '');
  return { value: out, emptied };
}

module.exports = { wordsOut };
