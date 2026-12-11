'use strict';
/**
 * bd-zjj69d (queue #465) — rows of the old FICO V3 rubric that are never shown again, on any stored report.
 *
 * Operator, 11 Dec: "we do not want somebody to get access or to see the indicators in V3". New DC reports are v6 and
 * carry none of these; this hides them on the V3 reports already stored (88 since 26 Nov, thousands before):
 *   B7  Use of Taleemabad Lesson Plan      B8  Use of Prescribed Resources      C10 Integration of Taleemabad Technology
 * Display only: the stored analysis_data, each section's stored score and the stored overall are not touched (the
 * operator may widen this to the section totals). A row is hidden when it is on a V3 report (framework 'fico') in
 * its V3 section with its V3 id AND its V3 name, so another rubric's B7 (FICO-S, a later 'fico' revision) never is.
 */
const RETIRED = {
  lesson_plan_fidelity: { B7: /taleemabad lesson plan/i, B8: /prescribed resources/i },
  high_leverage_practices: { C10: /taleemabad technology/i },
};

const isV3Report = (analysis) => !!analysis && String(analysis.framework || '').toLowerCase() === 'fico';

/** True for one indicator row of one section of an analysis. */
function isRetired(analysis, domainKey, indicator) {
  if (!isV3Report(analysis) || !indicator) return false;
  const rule = (RETIRED[domainKey] || {})[indicator.id];
  return !!rule && rule.test(String(indicator.name || ''));
}

/** The section's indicator rows without the retired ones; the input array is not changed. */
function visibleIndicators(analysis, domainKey, indicators) {
  const rows = Array.isArray(indicators) ? indicators : [];
  return isV3Report(analysis) ? rows.filter((i) => !isRetired(analysis, domainKey, i)) : rows;
}

module.exports = { RETIRED, isV3Report, isRetired, visibleIndicators };
