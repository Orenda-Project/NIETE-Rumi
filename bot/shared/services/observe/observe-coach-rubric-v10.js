'use strict';
/**
 * Queue #498 (phase 2 of #423) — the coach-debrief rubric, version 10: Rifat's ten behaviours in four parts.
 *
 * Pure: no I/O. The marks are COMPUTED HERE from the judge's verdicts (feedback.judge10.behaviours[key].verdict),
 * never from anything the model wrote, exactly as observe-coach-rubric.js does for the old eight.
 *
 *   VERSIONS  A debrief carries the version it was judged on: feedback.rubric_version === 10 AND feedback.judge10.
 *             Older rows have neither and stay on the eight behaviours, never re-scored and never read as v10.
 *   PARTS     Connect / Strength / One improvement / Next step, then "all through" (the mockup's grouping).
 *   VERDICTS  pass = done, miss = missed. not_applicable (no previous step) and not_shown (a one-way recording) are
 *             neither: a grey box that is not counted.
 *   COUNTED   The three behaviours coaches are not trained on yet (NEW_UNCOUNTED) are shown with a "New" tag but do
 *             not count toward "x of y", the weekly focus or the next focus. When coaches are trained, empty that list
 *             (one line) and they count; nothing is re-scored.
 *   RESPECT   Not a mark: the gate (disparaged_teacher) on its own line. A debrief that disparaged the teacher, or
 *             missed moves_not_teacher, is the harm path: the concern only, no marks to celebrate.
 */

const VERSION = 10;

/** The four parts and "all through", in the report's order; each part's behaviours in the order shown. */
const GROUPS = Object.freeze([
  { key: 'connect', keys: ['teacher_own_reflection', 'reviewed_last_step'] },
  { key: 'strength', keys: ['specific_praise', 'anchored_in_real_moment'] },
  { key: 'improvement', keys: ['one_improvement_only', 'reached_the_cause'] },
  { key: 'next_step', keys: ['teacher_own_step', 'prepared_next_step'] },
  { key: 'all_through', keys: ['question_before_advice', 'moves_not_teacher'] },
].map((g) => Object.freeze({ key: g.key, keys: Object.freeze(g.keys) })));

const KEYS = Object.freeze(GROUPS.flatMap((g) => g.keys));

/** Shown with a "New" tag, not yet counted (coaches are not trained on them). */
const NEW_UNCOUNTED = Object.freeze(['teacher_own_reflection', 'reviewed_last_step', 'reached_the_cause']);

const GROUP_OF = Object.freeze(Object.fromEntries(GROUPS.flatMap((g) => g.keys.map((k) => [k, g.key]))));

/** Verdicts each behaviour may carry (Rifat's prompt: n/a only for the last step, not_shown only in the one-way case). */
const ONE_WAY_KEYS = Object.freeze(['teacher_own_reflection', 'teacher_own_step', 'prepared_next_step', 'question_before_advice']);
function allowedVerdicts(key) {
  const v = ['pass', 'miss'];
  if (key === 'reviewed_last_step') v.push('not_applicable');
  if (ONE_WAY_KEYS.includes(key)) v.push('not_shown');
  return v;
}

/** Is this stored feedback a version-10 one? */
function isV10(fb) {
  return !!(fb && fb.rubric_version === VERSION && fb.judge10 && typeof fb.judge10 === 'object' && fb.judge10.behaviours);
}

const verdictOf = (fb, key) => {
  const b = isV10(fb) && fb.judge10.behaviours[key];
  return b && typeof b.verdict === 'string' ? b.verdict : null;
};

/** The gate: true when the judge says the coach disparaged the teacher. */
function disparaged(fb) {
  const d = isV10(fb) && fb.judge10.disparaged_teacher;
  return !!(d && (d.value === true || d === true));
}

/** Harm path: the gate tripped, or the coach made it about the person (moves_not_teacher missed). */
function isHarmful(fb) {
  return isV10(fb) && (disparaged(fb) || verdictOf(fb, 'moves_not_teacher') === 'miss');
}

/**
 * @returns {{marks: {key, group, verdict, done: true|false|null, na: string|null, isNew: boolean, counted: boolean}[],
 *            done: number, total: number, respectHeld: boolean|null}}
 */
function marks(fb) {
  const list = [];
  for (const key of KEYS) {
    const verdict = verdictOf(fb, key);
    if (!verdict) continue; // a behaviour the judge never gave a verdict on is not a miss
    const done = verdict === 'pass' ? true : verdict === 'miss' ? false : null;
    const isNew = NEW_UNCOUNTED.includes(key);
    list.push({
      key, group: GROUP_OF[key], verdict, done,
      na: done === null ? verdict : null,
      isNew,
      counted: done !== null && !isNew,
    });
  }
  const counted = list.filter((m) => m.counted);
  return {
    marks: list,
    done: counted.filter((m) => m.done).length,
    total: counted.length,
    respectHeld: isV10(fb) ? !disparaged(fb) : null,
  };
}

/** The counted behaviours judged missed, in report order. */
function missedBehaviours(fb) {
  return marks(fb).marks.filter((m) => m.counted && m.done === false).map((m) => m.key);
}

/** The behaviour the next focus is about: the first counted miss; null when there is none. */
function nextFocusKey(fb) {
  return missedBehaviours(fb)[0] || null;
}

/**
 * The stored `rubric` booleans for a v10 row (what the weekly and progress counts read): pass = true, miss = false;
 * n/a and not-shown are left out (a key never judged is not a miss), plus the gate.
 */
function rubricBooleans(judge10) {
  const out = {};
  const b = (judge10 && judge10.behaviours) || {};
  for (const key of KEYS) {
    const v = b[key] && b[key].verdict;
    if (v === 'pass') out[key] = true;
    else if (v === 'miss') out[key] = false;
  }
  const d = judge10 && judge10.disparaged_teacher;
  out.disparaged_teacher = !!(d && (d.value === true || d === true));
  return out;
}

module.exports = {
  VERSION, GROUPS, KEYS, NEW_UNCOUNTED, GROUP_OF, ONE_WAY_KEYS,
  allowedVerdicts, isV10, verdictOf, disparaged, isHarmful, marks, missedBehaviours, nextFocusKey, rubricBooleans,
};
