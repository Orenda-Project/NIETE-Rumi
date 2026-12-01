'use strict';
/**
 * A question's own wording must ask for the number the paper's pattern prints and marks. The writer model
 * sometimes asks for a different count inside the stem: "Pick five nouns… Three of them will be marked." under
 * a pattern of three nouns and three verbs, or "Write the four pairs of rhyming words (two pairs)." under a
 * pattern of FOUR rhyming words. A child cannot tell which number to follow, and a judge reads it as a
 * contradiction. The count comes from the layout; the stem is rewritten to it.
 *
 * Pure: exam JSON in, { examJson, notes } out. Never throws on an item it cannot read.
 */

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const NUM = `(\\d+|${WORDS.join('|')})`;
const toNum = (s) => (/^\d+$/.test(s) ? Number(s) : WORDS.indexOf(String(s).toLowerCase()));

const layoutSlots = (examJson) => ((examJson._layout && Array.isArray(examJson._layout.sections))
  ? examJson._layout.sections.flatMap((s) => (s && Array.isArray(s.slots) ? s.slots : [])).filter(Boolean)
  : []);

// "Pick five nouns …" → the pattern's noun count; any "N of them will be marked." sentence goes.
function fixPick(text, counts) {
  if (typeof text !== 'string') return text;
  let out = text.replace(new RegExp(`\\b(pick|choose|write)\\s+${NUM}\\s+(nouns?|verbs?|adjectives?|adverbs?)\\b`, 'gi'),
    (m, verb, n, kind) => {
      const key = Object.keys(counts).find((k) => k.toLowerCase().replace(/s$/, '') === kind.toLowerCase().replace(/s$/, ''));
      const want = key ? counts[key] : null;
      return (want && WORDS[want] && toNum(n) !== want) ? `${verb} ${WORDS[want]} ${kind}` : m;
    });
  out = out.replace(new RegExp(`\\s*\\b${NUM}\\s+of them will be marked\\.?`, 'gi'), '');
  return out;
}

// "Write the four pairs … (two pairs)." → the pairs the instruction's word count makes, said once.
function fixPairs(text, pairs) {
  if (typeof text !== 'string') return text;
  return text
    .replace(new RegExp(`\\s*\\(${NUM}\\s+pairs?\\)`, 'gi'), '')
    .replace(new RegExp(`\\b${NUM}\\s+pairs\\b`, 'gi'), (m, n) => (toNum(n) === pairs ? m : `${WORDS[pairs]} pairs`));
}

function stemCounts(examJson) {
  const notes = [];
  if (!examJson || typeof examJson !== 'object') return { examJson, notes };
  const pickBySlot = new Map();
  const pairsBySlot = new Map();
  layoutSlots(examJson).forEach((s) => {
    const spec = Array.isArray(s.parts_spec) ? s.parts_spec.find((p) => p && p.key === 'pick' && p.pick) : null;
    if (spec) pickBySlot.set(s.slot, spec.pick);
    const m = typeof s.instruction_en === 'string' && s.instruction_en.match(new RegExp(`\\b${NUM}\\s+rhyming words\\b`, 'i'));
    const w = m ? toNum(m[1]) : -1;
    if (w > 0 && w % 2 === 0 && WORDS[w / 2]) pairsBySlot.set(s.slot, w / 2);
  });
  if (!pickBySlot.size && !pairsBySlot.size) return { examJson, notes };

  const note = (slot, from, to) => { if (from !== to) notes.push({ slot, from, to }); };
  const fixItem = (q) => {
    if (!q || typeof q !== 'object') return q;
    let item = q;
    if (pickBySlot.has(q.slot) && Array.isArray(q.parts)) {
      const spec = pickBySlot.get(q.slot);
      item = { ...item, parts: q.parts.map((p) => {
        if (!p || p.key !== 'pick' || !Array.isArray(p.questions)) return p;
        const counts = Object.fromEntries(Object.entries(spec).map(([k, v]) => [k, Array.isArray(v) ? v.length : Number(v)]));
        return { ...p, questions: p.questions.map((sub) => {
          if (!sub || typeof sub.question !== 'string') return sub;
          const fixed = fixPick(sub.question, counts);
          note(q.slot, sub.question, fixed);
          return fixed === sub.question ? sub : { ...sub, question: fixed };
        }) };
      }) };
    }
    if (pairsBySlot.has(q.slot) && typeof q.main_question === 'string') {
      const fixed = fixPairs(q.main_question, pairsBySlot.get(q.slot));
      note(q.slot, q.main_question, fixed);
      if (fixed !== q.main_question) item = { ...item, main_question: fixed };
    }
    return item;
  };
  const unseen = Object.fromEntries(Object.entries(examJson.unseen || {}).map(([cat, byType]) => [cat,
    (byType && typeof byType === 'object')
      ? Object.fromEntries(Object.entries(byType).map(([type, list]) => [type, Array.isArray(list) ? list.map(fixItem) : list]))
      : byType]));
  return { examJson: { ...examJson, unseen }, notes };
}

module.exports = { stemCounts };
