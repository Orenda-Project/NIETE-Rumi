'use strict';
/**
 * bd-mkrqoe — a Both paper (her book's own questions plus new ones) whose book part came back short.
 *
 * The prompt asks for "at most N" book questions and says to "add unseen questions instead so the
 * total below is still met" when the pages hold fewer. The model often stops at the book questions it
 * found and does not add the rest: staging 4 Dec, G3 Maths, 10 of 20 book questions, a 40-question
 * paper for a teacher who asked for 50; live, 130 of 679 Both papers in 7 days came back short.
 *
 *   gapTypes    the gap, spread over her Unseen types (as planCounts spreads them), or [] when nothing
 *               is short or the paper is not a plain Both paper (typed Seen counts keep their own rule).
 *   avoidLine   the questions already on the paper, so the extra ones do not repeat them.
 *   mergeExtra  appends the extra questions under the type keys the paper already uses.
 *
 * Pure: no I/O. The one extra model call is made by the generator.
 */

const UnseenFit = require('./unseen-type-fit');

const MAX_LISTED = 60;

function _spread(types, target) {
  if (!types.length || target <= 0) return [];
  const base = Math.floor(target / types.length);
  let spare = target - base * types.length;
  return types.map((t) => {
    const count = base + (spare > 0 ? 1 : 0);
    if (spare > 0) spare -= 1;
    return { ...t, count };
  }).filter((t) => t.count > 0);
}

function gapTypes({ plan, contentSource, examJson, count }) {
  if (contentSource !== 'both' || !plan || plan.seenTypes || !(plan.questionTypes || []).length) return [];
  const seen = count({ seen: (examJson && examJson.seen) || {} });
  return _spread(plan.questionTypes, (plan.seenTarget || 0) - seen);
}

function avoidLine(texts) {
  const list = (texts || []).filter(Boolean).slice(0, MAX_LISTED).map((t) => `- ${String(t).slice(0, 160)}`);
  if (!list.length) return '';
  return ['', '', 'These questions are already on the paper. Write new ones: do not repeat any of them.', ...list].join('\n');
}

/** Append the extra questions to the paper's Unseen part. Returns how many it added. */
function mergeExtra(examJson, reply, extra) {
  const from = reply && reply.unseen;
  if (!examJson || !from || typeof from !== 'object') return 0;
  const second = { unseen: from };
  UnseenFit.fitUnseen(second, extra);
  const unseen = examJson.unseen || (examJson.unseen = {});
  let added = 0;
  for (const t of extra) {
    const list = (second.unseen[t.category] || {})[t.id];
    if (!Array.isArray(list) || !list.length) continue;
    const dest = unseen[t.category] || (unseen[t.category] = {});
    const name = Object.keys(dest).find((k) => UnseenFit.sameType(k, t.id)) || t.id;
    const take = list.slice(0, t.count);
    dest[name] = (Array.isArray(dest[name]) ? dest[name] : []).concat(take);
    added += take.length;
  }
  return added;
}

module.exports = { gapTypes, avoidLine, mergeExtra };
