'use strict';
/* niete_observe_report.cjs — reading what the observe report and the FICO form show, as text (bd-kbo9h0.31.22).
 *
 *   reportTotal(text)    the "marks / max" under the report's headline percentage, from the hero report's text
 *                        (stack-control.heroText: the SAME renderer the preview image came from, its HTML stripped)
 *   sectionBMoves(text, inputs)  the FICO form's Section B move lines (composeEditableFidelity: "k/N … — move",
 *                        its kind line, "Why: …") and each move's evidence box (fid_e_k / fe_k) as served
 *
 * Test: node .claude/qa/shared/test_niete_observe_report.js
 */

/** { marks, max } of the first "N/M" after the headline percentage, or null when the report draws no total. */
function reportTotal(text) {
  const s = String(text || '');
  const pct = s.search(/\d+(?:\.\d+)?\s*%/);
  if (pct < 0) return null;
  const m = s.slice(pct).match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+)/);
  return m ? { marks: Number(m[1]), max: Number(m[2]) } : null;
}

/** Section B's moves: one per "k/N" head line, with the "Why:" line that follows it before the next move, and its box. */
function sectionBMoves(text, inputs = []) {
  const lines = String(text || '').split('\n');
  const moves = [];
  for (const line of lines) {
    const h = line.match(/^(\d+)\/(\d+)\b.*—\s*(.+)$/);
    if (h) { moves.push({ k: Number(h[1]), of: Number(h[2]), move: h[3].trim(), why: null }); continue; }
    const cur = moves[moves.length - 1];
    const w = line.match(/^Why:\s*(.+)$/);
    if (cur && w && cur.why == null) cur.why = w[1].trim();
  }
  const box = (k) => (inputs || []).find((x) => x && (x.name === `fid_e_${k}` || x.name === `fe_${k}`));
  return moves.map((m) => { const b = box(m.k); return { ...m, evidenceBox: b ? b.name : null, evidence: b ? (b.value == null ? '' : String(b.value)) : null }; });
}

module.exports = { reportTotal, sectionBMoves };
