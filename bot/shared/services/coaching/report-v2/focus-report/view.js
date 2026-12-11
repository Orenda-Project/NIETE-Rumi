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
const { isCoachVisit } = require('../../../teacher-development/focus-parse');

function rowOf(analysis, code) {
  const domain = v6.DOMAIN_OF[code];
  const rows = (((analysis || {}).domains || {})[domain] || {}).indicators;
  return (Array.isArray(rows) ? rows : []).find((r) => r && String(r.id) === code) || null;
}

const clean = (s) => (typeof s === 'string' ? s.trim() : '');

// A row of ANY /observe2 section, by code (its sections are the V3-shaped ones, not the v6 domains).
function anyRow(analysis, code) {
  for (const d of Object.values((analysis && analysis.domains) || {})) {
    const hit = ((d && d.indicators) || []).find((r) => r && String(r.id) === code);
    if (hit) return hit;
  }
  return null;
}

/** "Heard: 04:10 "quote"; "quote"" at the end of an /observe2 row's text → [{time, quote}] and the text before it. */
function splitHeard(shown) {
  const text = clean(shown);
  const at = text.indexOf('Heard: ');
  if (at < 0) return { before: text, items: [] };
  const items = [];
  let rest = text.slice(at + 'Heard: '.length);
  for (let m = /^(?:(\d{1,3}:\d{2}) )?"([^"]*)"(?:; )?/.exec(rest); m; m = /^(?:(\d{1,3}:\d{2}) )?"([^"]*)"(?:; )?/.exec(rest)) {
    if (m[2]) items.push({ time: m[1] || '', quote: m[2] });
    rest = rest.slice(m[0].length);
  }
  return { before: text.slice(0, at).replace(/[\s.]+$/, ''), items };
}

/**
 * The view of a COACH visit (HITL): the level is the coach's final one and the words are what the coach submitted, never
 * Rumi's own evidence (operator 11 Nov, bd-ra8xu.46: the teacher reads what the coach submitted).
 *   /observe  — the row's final `result`, the text the coach submitted (evidence_sw), the coach's reason when the coach set
 *               the level, and the lines the coach kept (row.evidence_review.items, not the removed ones)
 *   /observe2 — observe2.final_levels, the row's text (the coach's reason first, then what the coach confirmed), and the
 *               moments the coach confirmed or added
 */
function coachVisitView(analysis, code, lang, text) {
  const o2 = Boolean(analysis.observe2);
  const row = o2 ? anyRow(analysis, code) : rowOf(analysis, code);
  const raw = o2 ? (analysis.observe2.final_levels || {})[code] : (row ? (row.result !== undefined && row.result !== null ? row.result : row.score) : null);
  const n = v6.normLevel(raw);
  const level = typeof n === 'number' ? n : null;
  let because = '';
  let evidence = [];
  if (row && level !== null) {
    if (o2) {
      const split = splitHeard(row.evidence_summary || row.evidence);
      because = split.before;
      evidence = split.items;
    } else {
      const reason = row.set_by === 'coach' ? clean(row.because) : '';
      // The box is pre-filled "<what Rumi saw> · 00:10 "<quote>"": the words are the part before the quote (a line, with its time, is shown from evidence_review).
      const submitted = (clean(row.evidence_sw) || clean(row.evidence_summary) || clean(row.evidence)).replace(/\s*·\s*\d{1,3}:\d{2}\s*".*$/s, '').trim();
      because = [reason, submitted].filter((p, i, all) => p && all.indexOf(p) === i).join(' ');
      const kept = row.evidence_review && Array.isArray(row.evidence_review.items) ? row.evidence_review.items : [];
      evidence = kept.filter((i) => i && i.quote && i.status !== 'removed').map((i) => ({ time: String(i.time || ''), quote: String(i.quote) }));
    }
  }
  const nextText = level !== null && level < 4 && text.levels[level] ? String(text.levels[level]).replace(/^Beyond level \d+,\s*/i, '') : null;
  const nextLevel = nextText && lang !== 'ur' ? nextText.charAt(0).toUpperCase() + nextText.slice(1) : nextText;
  return {
    code,
    name: text.name,
    definition: text.definition,
    status: level !== null ? 'levelled' : 'not_covered',
    level,
    levelName: level ? v6.levelName(level, lang) : null,
    nextLevel,
    evidence: evidence.slice(0, 3),
    because,
    source: 'coach',
    ladder: [1, 2, 3, 4].map((k) => ({ n: k, name: v6.levelName(k, lang), here: level === k })),
  };
}

function buildFocusView(analysis, code, language = 'en') {
  const lang = v6.langOf(language);
  const text = v6.indicatorText(code, lang) || { name: code, definition: '', levels: [] };
  if (isCoachVisit(analysis)) return coachVisitView(analysis, code, lang, text);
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
