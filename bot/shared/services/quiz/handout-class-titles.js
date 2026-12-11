'use strict';
/**
 * Titles for the "Which class is this quiz for?" buttons / list rows, unique as
 * WhatsApp requires: two equal titles make it refuse the whole message (131009
 * "Duplicate button title"). That happened to teachers who keep the same
 * grade-section at two schools ("2-A" twice; bd-ehz254.38).
 *
 * Clashing labels get the school name; any still equal (same school, a name cut
 * to the same text, or a failed read) are numbered. Labels that do not clash are
 * returned as they are, with no read.
 */
const supabase = require('../../config/supabase');

const clampCp = (s, n) => [...String(s || '')].slice(0, n).join('');

/** class id → school name, for the given class ids. Throws on a read error. */
async function schoolNamesOf(classIds) {
  const { data: rows, error } = await supabase.from('classes').select('id, school_id').in('id', classIds);
  if (error) throw new Error(error.message);
  const schoolIds = [...new Set((rows || []).map((r) => r.school_id).filter(Boolean))];
  if (!schoolIds.length) return {};
  const { data: schools, error: e2 } = await supabase.from('schools').select('id, name').in('id', schoolIds);
  if (e2) throw new Error(e2.message);
  const name = new Map((schools || []).map((s) => [s.id, s.name]));
  return Object.fromEntries((rows || []).filter((r) => name.get(r.school_id)).map((r) => [r.id, name.get(r.school_id)]));
}

const clashes = (titles) => titles.map((t, i) => titles.some((o, j) => j !== i && o === t));

/**
 * @param {{id:string,label:string}[]} classes in display order
 * @param {number} max title length in code points
 * @returns {Promise<{id:string,label:string,title:string}[]>} same order; `label` names the school when it had to
 */
async function classTitles(classes, max, { logWarn } = {}) {
  let out = classes.map((c) => ({ ...c, title: clampCp(c.label, max) }));
  let clash = clashes(out.map((c) => c.title));
  if (!clash.some(Boolean)) return out;

  let names = {};
  try {
    names = await schoolNamesOf(out.filter((_, i) => clash[i]).map((c) => c.id));
  } catch (err) {
    if (logWarn) logWarn(err);
  }
  out = out.map((c, i) => {
    if (!clash[i] || !names[c.id]) return c;
    const label = `${c.label} ${names[c.id]}`;
    return { ...c, label, title: clampCp(label, max) };
  });

  clash = clashes(out.map((c) => c.title));
  const n = new Map();
  return out.map((c, i) => {
    if (!clash[i]) return c;
    const k = (n.get(c.title) || 0) + 1;
    n.set(c.title, k);
    const suffix = ` (${k})`;
    return { ...c, label: `${c.label}${suffix}`, title: clampCp(c.title, max - suffix.length) + suffix };
  });
}

module.exports = { classTitles };
