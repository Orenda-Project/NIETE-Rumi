'use strict';
/**
 * bd-5jmnfj.34 (v42 W-SC3, queue #442) — G5 Science marking points that no word rule can judge: a point too vague to
 * mark against (Q3(a) "weather patterns"), a mark paid for a filler word the question never asks ("thoroughly"), a wrong
 * pairing (a needle and an iron nail called magnetic for the wrong reason) or a wrong mechanism (a vaccine "kills the
 * virus"). The off-stem word-overlap check flagged good points and was never shipped, so one model call of ANOTHER
 * family than the writer (the assessment.review job, as the 6-12 distractor review) reads every written item's points.
 *
 * Each flagged point sends its slot back once on the usual re-ask path: `{slot, reason: 'key_judge', items}`, with
 * `note` as its paragraph. Behind the app_settings switch SWITCH_KEY, off until switched on; a switch that cannot be
 * read is off. No I/O here: the service passes the model call in as `ask` and the switch reader as `isOn`. Never throws.
 */

const SWITCH_KEY = 'assessment_g5_science_key_judge_enabled';
const FAULTS = {
  wrong: 'is not correct science',
  vague: 'is too vague to mark a child against',
  filler: 'pays a mark for a word the question never asks for',
  off_question: 'does not answer the question asked',
};

const text = (s) => String(s == null ? '' : s).trim();
const pointsOf = (q) => (q && q.scheme && Array.isArray(q.scheme.points) ? q.scheme.points.map((p) => text(p && p.text)).filter(Boolean) : []);

/** Every Science written item with marking points, in paper order, numbered from 1. MCQs carry no points. */
function entries(examJson) {
  const out = [];
  const add = (slot, q) => {
    const points = pointsOf(q);
    if (points.length) out.push({ n: out.length + 1, slot, question: text(q.question), points, accept: (q.scheme.accept || []).map(text).filter(Boolean) });
  };
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    if (node.slot) {
      if (!/^science\./.test(node.slot)) return;
      add(node.slot, node);
      if (Array.isArray(node.questions)) node.questions.forEach((s) => add(node.slot, s));
      return;
    }
    Object.values(node).forEach(walk);
  };
  if (examJson) ['seen', 'unseen'].forEach((b) => walk(examJson[b]));
  return out;
}

/** The judge's prompt. */
function prompt(list) {
  const items = list.map((e) => [`${e.n}. ${e.question}`, ...e.points.map((p, i) => `   ${i + 1}) ${p}`),
    ...(e.accept.length ? [`   accept: ${e.accept.join('; ')}`] : [])].join('\n')).join('\n');
  return `You check the marking key of a Grade 5 Science exam (Pakistan, federal syllabus) before teachers mark with it.
Each item below is a question and its numbered marking points; each point is worth marks. Flag a point ONLY when it is:
- wrong: not correct science, or pairs an example with the wrong reason (e.g. "a vaccine kills the virus");
- vague: a teacher could not tell whether a child's answer earns it (e.g. "weather patterns" with no pattern named);
- filler: the mark is for a manner word or detail the question never asks for (e.g. a mark for "thoroughly");
- off_question: it does not answer what the question asks.
Points like "names one correct sense organ" with an accept list are fine. Simple, correct Grade 5 answers are fine. When unsure, do not flag.

${items}

Reply with JSON only: {"flags":[{"n":<item number>,"point":<point number>,"fault":"wrong|vague|filler|off_question","why":"<one short sentence>"}]}. No faults: {"flags":[]}.`;
}

/** The judge's reply as re-ask rows, one per slot. Flags naming no real item, point or fault are dropped. */
function rows(reply, list) {
  const flags = reply && Array.isArray(reply.flags) ? reply.flags : [];
  const by = new Map();
  for (const f of flags) {
    const e = list.find((x) => x.n === Number(f && f.n));
    const point = e && e.points[Number(f.point) - 1];
    if (!point || !FAULTS[f.fault]) continue;
    if (!by.has(e.slot)) by.set(e.slot, { slot: e.slot, reason: 'key_judge', items: [] });
    const why = text(f.why).slice(0, 160);
    by.get(e.slot).items.push(`${e.question.slice(0, 70)} (the point «${point.slice(0, 60)}» ${FAULTS[f.fault]}${why ? `: ${why}` : ''})`);
  }
  return [...by.values()];
}

/** One call; resolves to rows, never throws. */
async function judge({ examJson, ask, onError = () => {} }) {
  const list = entries(examJson);
  if (!list.length) return [];
  try {
    return rows(await ask(prompt(list)), list);
  } catch (err) {
    onError(err);
    return [];
  }
}

/** The re-ask paragraph, or null. */
function note(shortfall) {
  const lines = (Array.isArray(shortfall) ? shortfall : []).filter((r) => r && r.reason === 'key_judge').flatMap((r) => r.items || []);
  if (!lines.length) return null;
  return `A checker found these marking points that a teacher cannot mark with: ${lines.join('; ')}. Rewrite each one as a correct, specific point a Grade 5 child's answer either earns or does not, paying only what the question asks.`;
}

/** The service's entry: G5 Science only (Grade 3-4 and board papers carry g5_rules false), and only with the switch on. */
async function shortfall({ key, P, examJson, isOn, ask, onError }) {
  if (key !== 'science' || (P && P.g5_rules === false)) return [];
  let on = false;
  try { on = (await isOn()) === true; } catch (_) { on = false; }
  return on ? judge({ examJson, ask, onError }) : [];
}

/** The judge's model: the first candidate of another family than the writer's, else null. */
function reviewer(writerModel, candidates) {
  const fam = (m) => { const s = text(m).toLowerCase(); return s ? (s.includes('/') ? s.split('/')[0] : s) : null; };
  return (candidates || []).find((m) => fam(m) && fam(m) !== fam(writerModel)) || null;
}

module.exports = { SWITCH_KEY, entries, prompt, rows, judge, note, shortfall, reviewer };
