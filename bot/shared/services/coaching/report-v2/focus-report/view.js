'use strict';
/**
 * Queue #444 (bd-edo026) — the focused report's view of ONE indicator, read from a Digital Coach FICO17 v6 analysis.
 * Pure. Everything about the teacher's other ten indicators stays out of it by construction: only the focus row is read.
 *
 * buildFocusView(analysis, code, language) →
 *   { code, name, definition, status: 'levelled'|'not_covered', level, levelName, nextLevel, evidence: [{time, quote}],
 *     because, ladder: [{n, name, here}] }
 */

const v6 = require('../../frameworks/fico17-v6');
const { resolveIndicator, v6NextLevel } = require('../../target-resolver');

function rowOf(analysis, code) {
  const domain = v6.DOMAIN_OF[code];
  const rows = (((analysis || {}).domains || {})[domain] || {}).indicators;
  return (Array.isArray(rows) ? rows : []).find((r) => r && String(r.id) === code) || null;
}

function buildFocusView(analysis, code, language = 'en') {
  const lang = v6.langOf(language);
  const text = v6.indicatorText(code, lang) || { name: code, definition: '', levels: [] };
  const target = resolveIndicator(analysis, code); // null: no numeric level (not covered / not applicable / not scored)
  const row = rowOf(analysis, code);
  const level = target ? Number(target.rung) : null;
  const evidence = row && Array.isArray(row.evidence_items)
    ? row.evidence_items.filter((i) => i && i.quote).slice(0, 3).map((i) => ({ time: String(i.time || ''), quote: String(i.quote) }))
    : [];
  const nextEn = target ? v6NextLevel(target) : null;
  // The next level in the report language when the Urdu rubric has it, else the English rubric text (inline, as elsewhere).
  const nextUr = target && lang === 'ur' && level < 4 && text.levels[level] ? String(text.levels[level]).replace(/^Beyond level \d+,\s*/i, '') : null;
  return {
    code,
    name: text.name,
    definition: text.definition,
    status: target ? 'levelled' : 'not_covered',
    level,
    levelName: level ? v6.levelName(level, lang) : null,
    nextLevel: nextUr || nextEn,
    evidence,
    because: row && typeof row.because === 'string' ? row.because : '',
    ladder: [1, 2, 3, 4].map((n) => ({ n, name: v6.levelName(n, lang), here: level === n })),
  };
}

module.exports = { buildFocusView };
