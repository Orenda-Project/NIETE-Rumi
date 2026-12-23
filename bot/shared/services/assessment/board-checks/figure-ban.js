'use strict';
/**
 * N20 figure-ban (contract 8 part 2 section 1). No G6-12 paper prints a figure (DESIGN R9), so a reference
 * to one is always a defect. Reads only what the child sees; never answer, scheme, tag, calc.
 *   Tier A  hard FIGURE_REF   a reference to something the paper does not print
 *   Tier A  soft FIGURE_TASK  the same, or a bare figure noun, after a task verb in its sentence
 *   Tier B  soft FIGURE_WORD  a bare figure noun
 *   hard FIGURE_KEY           a leftover image/diagram key on an item
 *   soft GRAPH_FROM_DATA      a Tier A graph reference where the student is told to draw/plot that graph and its data
 *                             (a table or 3+ values) is printed in the item or its passage (round 7 ruling); a graph
 *                             someone in the passage draws, or one with no printed data, stays hard FIGURE_REF
 *   printed in words (bd-ml33lr.2)  "in the circuit" when the item or its passage describes the circuit in words, and
 *                             "the table" when the passage prints the table, are not missing figures: no hard
 *                             issue (the circuit still gets the soft Tier B note). "the circuit shown", a graph or a chart stays Tier A.
 * Urdu tokens are draft: needs fluent-Urdu review. Pure.
 */
const { walk } = require('./_walk-local');
const { childFields } = require('./_child-view');
const { issue, excerpt, str } = require('./_text-norm');

const ID = 'N20';
const AR = '[\\u0600-\\u06FF]';
const ub = (body) => new RegExp(`(?<!${AR})(?:${body})(?!${AR})`, 'u');
const NOUN = 'شکل|تصویر|خاکہ|نقشہ|نقشے|گراف';
const DEICTIC = 'اوپر|نیچے|درج\\s*ذیل|مندرجہ\\s*ذیل|دی\\s*گئی|دیے\\s*گئے|دیئے\\s*گئے|مذکورہ';
const FIG_EN = '(?:figure|diagram|picture|graph|map|image|circuit|chart)';

const TIER_A = [
  /\bfig(?:ure|\.)?\s*\d/i,
  /\blabel the\b/i,
  /\bshown (?:below|above|here|alongside)\b/i,
  new RegExp(`\\b(?:given|following|accompanying|attached|above|below) (?:${FIG_EN}|illustration)\\b`, 'i'),
  new RegExp(`\\b${FIG_EN} (?:shown|given|above|below|alongside|attached)\\b`, 'i'),
  /\b(?:in|from|using|on) the (?:figure|diagram|picture|image|map|graph)\b/i,
  /\bsee the (?:map|figure|diagram|picture)\b/i,
  /\bgraph shown\b/i,
  /\bgiven graph\b/i,
  ub(`(?:${DEICTIC})\\s*(?:${NOUN})`),
  new RegExp(`(?<!${AR})(?:${NOUN})(?!${AR})\\s*(?:(?:میں|سے)\\s*)?(?:دیکھ|ملاحظہ|دکھا)\\S*`, 'u'),
  ub('نقشہ\\s*دیکھ'),
  ub('شکل\\s*نمبر'),
];
// "use the curve" needs inline data to be answerable (r2-studio F8): a `|` table or a list of 3+ numbers
const CURVE = /\b(?:use|from|study|read|on|in) the (?:curve|graph|table|chart|plot)\b/i;
const INLINE_DATA = /\||\d[\d.]*\s*[,;]\s*\d[\d.]*\s*[,;]\s*\d/;
// bd-ml33lr.2: "the circuit" / "the table" the paper prints in words (prod 22 Nov-22 Dec: clears N20 on 15 of 17 failed papers)
const CIRCUIT_REF = /\b(?:in|from|using|on) the circuit\b/i;
const CIRCUIT_TEXT = new RegExp([
  '\\b(?:in series|in parallel|connect(?:s|ed)?|join(?:s|ed)?)\\b[^.?!]*\\b(?:resistors?|battery|cell|supply|lamps?|bulbs?|load|thermistor|LDR|wire)\\b',
  '\\b(?:battery|cell|supply)\\b[^.?!]*\\d\\s*(?:V|volts?)\\b',
].join('|'), 'i');
const TABLE_REF = /\b(?:use|from|study|read|on|in) the table\b/i;
const TABLE_TEXT = [
  INLINE_DATA,
  /(?:[^;\n]*\d[^;\n]*;){2}[^;\n]*\d/, // a; b; c with a number in each
  /(?:^[^\n:]{1,40}:[^\n]+(?:\n|$)){3}/m, // three "Name: facts" lines
];
const printed = (re, ctx) => (Array.isArray(re) ? re.some((r) => r.test(ctx)) : re.test(ctx));
const TIER_B = [/\b(?:figure|diagram|picture|graph|map|circuit|image|chart|sketch|flowchart)s?\b/i, ub(NOUN)];
const TASK = /\b(?:draw|sketch|construct|plot|make|describe|explain|define|state|write|name)\b/i;
const GRAPHY = /\b(?:graph|curve|chart|plot)\b/i;
const DRAW = /\b(?:draw|plot|sketch|construct)\b[^.?!\n]*\b(?:graph|curve|chart)\b/i;
const drawnFromData = (node, own) => {
  const all = `${own}\n${str(node.stimulusText)}`;
  return DRAW.test(all) && INLINE_DATA.test(all);
};
const KEYS = ['image', 'image_description', 'picture', 'diagram', 'figure'];

function firstHit(text, ctx = text) {
  let best = null;
  const consider = (m) => { if (m && (best === null || m.index < best.index)) best = m; };
  TIER_A.forEach((re) => consider(re.exec(text)));
  if (!printed(CIRCUIT_TEXT, ctx)) consider(CIRCUIT_REF.exec(text));
  if (!INLINE_DATA.test(text)) {
    consider([...text.matchAll(new RegExp(CURVE.source, 'gi'))]
      .find((c) => !(TABLE_REF.test(c[0]) && printed(TABLE_TEXT, ctx))));
  }
  return best;
}

const taskBefore = (text, idx) => {
  const head = text.slice(0, idx);
  const cut = Math.max(head.lastIndexOf('\n'), ...'.?!۔؟'.split('').map((c) => head.lastIndexOf(c)));
  return TASK.test(head.slice(cut + 1));
};

function checkNode(node) {
  const out = [];
  const seen = new Set();
  const add = (code, hard, field, text, at) => {
    if (seen.has(code)) return;
    seen.add(code);
    out.push(issue(ID, code, node.ref, `${field} "${excerpt(text.slice(Math.max(0, at - 10)))}"`, hard));
  };
  const fields = childFields(node, { inherit: false });
  const own = fields.map((f) => f.text).join('\n');
  const ctx = `${own}\n${str(node.stimulusText)}`;
  fields.forEach(({ field, text }) => {
    const a = firstHit(text, ctx);
    if (a) {
      const task = taskBefore(text, a.index);
      if (!task && GRAPHY.test(a[0]) && drawnFromData(node, own)) add('GRAPH_FROM_DATA', false, field, text, a.index);
      else add(task ? 'FIGURE_TASK' : 'FIGURE_REF', !task, field, text, a.index);
      return;
    }
    for (const re of TIER_B) {
      const b = re.exec(text);
      if (b) { add(taskBefore(text, b.index) ? 'FIGURE_TASK' : 'FIGURE_WORD', false, field, text, b.index); break; }
    }
  });
  KEYS.forEach((k) => {
    const v = node.item[k];
    const present = typeof v === 'object' ? v !== null && Object.keys(v).length > 0 : v != null && v !== '';
    if (present) add('FIGURE_KEY', true, `key ${k}`, str(v), 0);
  });
  return out;
}

function run(examJson) {
  const issues = [];
  walk(examJson).forEach((node) => issues.push(...checkNode(node)));
  return { ok: !issues.some((i) => i.hard), issues };
}

module.exports = { id: ID, name: 'figure-ban', hard: true, modes: ['free', 'board'], LIMITS: {}, run };
