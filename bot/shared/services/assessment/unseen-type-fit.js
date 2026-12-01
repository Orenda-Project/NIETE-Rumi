'use strict';
/**
 * bd-gwk7wf.1 / bd-dl0c2y — the Unseen half of a G1-5 paper carries the types she asked for, at her counts.
 *
 * The model follows the system prompt's own habits over her request: "2 passages" for Listening,
 * Speaking and Reading, its example key "Story Writing" for a G1 Story Completion, the objective
 * "Rewrite Sentences" for a G1 Rewriting, and sometimes no MCQs at all (sandbox 18 Nov, bd-gwk7wf).
 *
 *   fitUnseen     files a synonym under the type she asked for (only when she did not ask for the
 *                 synonym too), moves an asked type into the category she asked it in, caps every
 *                 asked type at her count, and returns the asked types still missing.
 *   mergeMissing  takes just those missing types from a second, narrower reply.
 *
 * A type she did not ask for is never wiped outright: it only fills what the asked types left
 * short of her total, the rule SeenTypes.trim keeps for the Seen half.
 */

const { key } = require('./seen-types');

// Each group names one kind of question the model writes under more than one name.
const SYNONYMS = [
  ['Rewriting', 'Rewrite Sentences', 'Rewrite sentences/words', 'Rewrite'],
  ['Story Completion', 'Story Composition', 'Story Writing', 'Complete the Story'],
  ['MCQs', 'Multiple Choice Questions', 'Multiple Choice', 'Choose the Correct Option'],
  ['Brief Answers', 'Short Answers', 'Brief Answer Questions'],
  ['Comprehension Passage', 'Comprehension', 'Reading Comprehension'],
  ['Match the Column', 'Match Columns', 'Match Column A with Column B'],
  ['Mental Math (Viva)', 'Mental Math', 'Mental Maths'],
];
const GROUP = new Map();
SYNONYMS.forEach((names, i) => names.forEach((n) => GROUP.set(key(n), i)));

/** True when two type names are the same type, spelled loosely ('Fill in the blanks', 'MCQ'). */
function sameType(a, b) {
  return key(a) === key(b);
}

const CATS = ['objective', 'subjective'];
const itemsIn = (entry) => (Array.isArray(entry) ? entry.length
  : Object.values(entry || {}).reduce((s, l) => s + (Array.isArray(l) ? l.length : 0), 0));

function _asked(askedTypes) {
  return (askedTypes || []).filter((t) => t && t.id).map((t) => ({
    id: t.id, count: Math.max(1, parseInt(t.count, 10) || 1),
    category: t.category === 'objective' ? 'objective' : 'subjective',
  }));
}

/** The asked type a returned key belongs to: by its own name, else by its synonym group. */
function _match(type, asked) {
  const own = asked.find((t) => sameType(t.id, type));
  if (own) return { target: own, relabel: false };
  const g = GROUP.get(key(type));
  if (g === undefined) return null;
  const inGroup = asked.filter((t) => GROUP.get(key(t.id)) === g);
  return inGroup.length === 1 ? { target: inGroup[0], relabel: true } : null;
}

function _cap(entry, limit) {
  let n = Math.max(0, limit);
  let removed = 0;
  const take = (list) => { const keep = list.slice(0, n); n -= keep.length; removed += list.length - keep.length; return keep; };
  let out = entry;
  if (Array.isArray(entry)) out = take(entry);
  else if (entry && typeof entry === 'object') {
    for (const [sub, list] of Object.entries(entry)) if (Array.isArray(list)) entry[sub] = take(list);
  }
  return { out, kept: limit - n, removed };
}

function fitUnseen(examJson, askedTypes) {
  const result = { relabelled: [], removed: 0, missing: [] };
  const branch = examJson && examJson.unseen;
  const asked = _asked(askedTypes);
  if (!branch || typeof branch !== 'object' || !asked.length) return result;
  CATS.forEach((c) => { if (!branch[c] || typeof branch[c] !== 'object') branch[c] = {}; });

  // 1. File each returned key under the asked type it belongs to, in her category.
  const unmatched = [];
  for (const cat of CATS) {
    for (const type of Object.keys(branch[cat])) {
      const entry = branch[cat][type];
      if (!itemsIn(entry)) continue;
      const m = _match(type, asked);
      if (!m) { unmatched.push([cat, type]); continue; }
      const name = m.relabel ? m.target.id : type;
      if (m.relabel) result.relabelled.push({ from: type, to: name });
      if (name === type && cat === m.target.category) continue;
      delete branch[cat][type];
      const dest = branch[m.target.category];
      const prev = dest[name];
      dest[name] = Array.isArray(prev) && Array.isArray(entry) ? prev.concat(entry) : (prev || entry);
    }
  }

  // 2. Cap each asked type at her count; what is left of her total goes to unasked keys.
  let room = asked.reduce((s, t) => s + t.count, 0);
  const left = new Map(asked.map((t) => [t.id, t.count]));
  for (const cat of CATS) {
    for (const type of Object.keys(branch[cat])) {
      const t = asked.find((a) => sameType(a.id, type));
      if (!t) continue;
      const { out, kept, removed } = _cap(branch[cat][type], left.get(t.id));
      branch[cat][type] = out;
      left.set(t.id, left.get(t.id) - kept);
      room -= kept;
      result.removed += removed;
    }
  }
  for (const [cat, type] of unmatched) {
    const { out, kept, removed } = _cap(branch[cat][type], room);
    branch[cat][type] = out;
    room -= kept;
    result.removed += removed;
  }

  result.missing = asked.filter((t) => left.get(t.id) === t.count);
  return result;
}

/** Copy the missing types out of a second reply into the paper. Returns how many questions it added. */
function mergeMissing(examJson, reply, missing) {
  const from = reply && reply.unseen;
  if (!examJson || !examJson.unseen || !from || typeof from !== 'object') return 0;
  const second = { unseen: from };
  fitUnseen(second, missing);
  let added = 0;
  for (const t of missing) {
    const list = (second.unseen[t.category] || {})[t.id];
    if (!Array.isArray(list) || !list.length) continue;
    const dest = examJson.unseen[t.category] || (examJson.unseen[t.category] = {});
    dest[t.id] = list.slice(0, t.count);
    added += dest[t.id].length;
  }
  return added;
}

module.exports = { fitUnseen, mergeMissing, sameType, SYNONYMS };
