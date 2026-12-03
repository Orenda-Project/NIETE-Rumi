'use strict';
/**
 * Words a Class 1-2 Urdu paper must never print (bd-5jmnfj.4.51.1). v23 G1 Urdu Q1 ix offered the
 * split "چھ + ٹٹی" for چھٹی: ٹٹی alone is crude. Every printed string of an item is read as whole
 * words (diacritics and labels ignored); a hit is a shortfall the writer is re-asked for.
 *
 * Pure: no I/O, never throws.
 */

const BANNED_URDU = Object.freeze(['ٹٹی', 'پاخانہ', 'حرامی', 'کمینہ']);

const MARKS = /[ً-ٰٟۖ-ۭ]/g;
const norm = (s) => String(s).replace(MARKS, '').normalize('NFC');
const BANNED = new Map(BANNED_URDU.map((w) => [norm(w), w]));

function strings(v, out) {
  if (typeof v === 'string') out.push(v);
  else if (typeof v === 'number') out.push(String(v));
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (k !== 'picture' && k !== 'checked') strings(x, out);
    }
  }
  return out;
}

/** [{word, where}] for each banned word in an item's printed text. */
function bannedHits(item) {
  const hits = [];
  for (const text of strings(item, [])) {
    for (const token of norm(text).split(/[^\p{L}\p{N}]+/u)) {
      if (BANNED.has(token)) hits.push({ word: BANNED.get(token), where: text });
    }
  }
  return hits;
}

/** `{slot, reason:'banned', items}` per slot with a hit ("question → word"). */
function bannedShortfall(examJson) {
  const out = new Map();
  for (const branch of ['seen', 'unseen']) {
    for (const types of Object.values((examJson && examJson[branch]) || {})) {
      for (const list of Object.values(types || {})) {
        if (!Array.isArray(list)) continue;
        for (const q of list) {
          if (!q || typeof q !== 'object') continue;
          const hits = bannedHits(q);
          if (!hits.length) continue;
          const r = out.get(q.slot) || { slot: q.slot, reason: 'banned', items: [] };
          r.items.push(`${String(q.question || '').trim()} → ${[...new Set(hits.map((h) => h.word))].join(', ')}`);
          out.set(q.slot, r);
        }
      }
    }
  }
  return [...out.values()];
}

// Pig and pork words are allowed but kept rare (bd-5jmnfj.4.61; Amena 1 Dec: no ban, "just make sure there arent too
// many of it all over"). Sandbox, Sep-Nov: 14 of 57 G1 English papers carried one; 10 of 14 Word Families picked "pig".
const RARE_EN = /^(pigs?|piglets?|pork|hogs?|swine|bacon)$/i;
const RARE_UR = new Set(['سور', 'سؤر', 'خنزیر'].map(norm));
const RARE_RULE = ' Pig and pork words and pictures stay rare: at most one item on a paper uses one, and for an -ig word pick big, dig, fig or wig first.';
const isRare = (t) => RARE_EN.test(t) || RARE_UR.has(t);
const rareIn = (q) => [...new Set(strings(q, q.picture && q.picture.name ? [q.picture.name] : [])
  .flatMap((text) => norm(text).split(/[^\p{L}\p{N}]+/u).filter(isRare).map((t) => t.toLowerCase())))];

/** `{slot, reason:'rare', items}` for every item after the first that carries a pig/pork word (text or picture name). */
function rareShortfall(examJson) {
  const out = new Map();
  let seen = 0;
  for (const branch of ['seen', 'unseen']) {
    for (const types of Object.values((examJson && examJson[branch]) || {})) {
      for (const list of Object.values(types || {})) {
        if (!Array.isArray(list)) continue;
        for (const q of list) {
          const words = q && typeof q === 'object' ? rareIn(q) : [];
          if (!words.length || seen++ === 0) continue;
          const r = out.get(q.slot) || { slot: q.slot, reason: 'rare', items: [] };
          r.items.push(`${String(q.question || '').trim()} → ${words.join(', ')}`);
          out.set(q.slot, r);
        }
      }
    }
  }
  return [...out.values()];
}

/** Re-ask notes for 'banned' and 'rare' rows, given the pattern's slots by id. */
function wordNotes(shortfall, slots) {
  return shortfall.filter((f) => (f.reason === 'banned' || f.reason === 'rare') && slots.has(f.slot)).map((f) => {
    const sl = slots.get(f.slot);
    const label = sl.label_en || f.slot;
    const list = f.items.map((i) => `- ${i}`).join('\n');
    return f.reason === 'banned'
      ? `${label} printed a rude word in these items (question → word):\n${list}\n`
        + `Write ${label} again with no rude or crude word anywhere, and never split a word into parts that form a rude word. ${sl.prompt_rule}`
      : `${label} used a pig or pork word that another item of this paper already uses (question → word):\n${list}\n`
        + `Write ${label} again with other words: for an -ig word use big, dig, fig or wig. ${sl.prompt_rule}`;
  });
}

module.exports = { BANNED_URDU, RARE_RULE, bannedHits, bannedShortfall, rareShortfall, wordNotes };
