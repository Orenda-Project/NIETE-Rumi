'use strict';
/**
 * One session, shaped for a screen that is not WhatsApp.
 *
 * WHY THIS IS NOT IN THE PORTAL
 * -----------------------------
 * The portal built its own score breakdown from six hardcoded OECD goal names
 * reading `scores.goal1_total…goal5_total`. Every NIETE region is configured
 * for FICO, and a FICO session contains none of those keys — 30 of 30 recent
 * completed sessions on production. A `|| 0` on each read is what made it
 * silent: five bars at zero, under labels her framework has never used, and
 * "Strongest Area" chosen by sorting that empty list.
 *
 * The bot already solved this. `buildScoreViewModel` dispatches to five
 * adapters (fico · oecd · hots · teach · mewaka) and returns one normalised
 * shape — it is what renders the report image she receives in chat. So the
 * portal must hold NO framework logic at all: it asks here and renders the
 * answer, and a sixth framework never requires a portal change.
 *
 * WHAT THIS ADDS ON TOP OF THE ADAPTER
 * ------------------------------------
 * The adapter returns section-level groups, which is right for a 1080px
 * report image. A browser has room for the level below it — the indicators,
 * each carrying the quoted evidence from her own lesson that justifies its
 * score. That is the most useful thing in the payload and it has never been
 * visible on any surface.
 */

const { buildScoreViewModel } = require('./report-v2/score-adapter.service');
const { resolveReportLanguage } = require('./report-v2/report-language');
const { logToFile } = require('../../utils/logger');
const { visibleIndicators } = require('./frameworks/fico-v3-retired-rows');

/**
 * Domain display order.
 *
 * Strongest first, weakest last, so the page can open the weakest section by
 * default without the caller re-sorting and without the ORDER carrying an
 * implied judgement of its own. The section letters (B/C/D/F) travel with each
 * group, so a trainer cross-referencing the printed rubric still can.
 */
function byStrength(groups) {
  // A not-assessed section has no percentage, so it cannot be ranked. Left in the
  // sort its null reads as 0 and it lands LAST — the slot the page opens by
  // default and calls the weakest area, which would make the section that was
  // never measured the thing the teacher is told to work on. It is ordered ahead
  // of the scored sections instead, where it carries no judgement either way.
  const scored = groups.filter((g) => !g.notAssessed);
  const unscored = groups.filter((g) => g.notAssessed);
  return [...unscored, ...scored.sort((a, b) => (b.pct || 0) - (a.pct || 0))];
}

/**
 * The indicators under one domain, with their evidence.
 *
 * `applicable: false` is meaningful rather than missing — FICO gates seven
 * Section F indicators on the subject, so a maths lesson is scored out of 42
 * and a literacy lesson out of 44. An indicator that did not apply is not a
 * zero she lost; it is a question that was never asked, and the UI has to be
 * able to tell those apart.
 */
/**
 * A domain the framework does not list, shaped like one that is.
 *
 * The score adapter iterates the FRAMEWORK's canonical domains, which is right
 * for the WhatsApp report image — a fixed four-row scorecard. But 17 of 172
 * completed sessions were scored on a five-domain vocabulary
 * (classroom_climate, lesson_structure, instructional_quality,
 * assessment_feedback, student_engagement). For those the adapter matches one
 * key, reports the other three canonical ones as 0/0, and the session's own
 * three real domains never appear at all.
 *
 * That is the same defect this whole change exists to remove — a reader asking
 * for keys the data does not have and rendering zeros instead of saying so —
 * so the browser, which has no fixed row count to honour, shows what is there.
 *
 * `key` is empty rather than invented: the section letters (B/C/D/F) are the
 * printed rubric's, and giving an unlisted domain a made-up letter would send
 * a trainer looking for a row that does not exist.
 */
function extraGroup(domainKey, d) {
  const score = d.domain_score ?? d.area_score ?? 0;
  const max = d.domain_max ?? d.area_max ?? 0;
  return {
    key: '',
    domainKey,
    // snake_case -> Title Case. The framework owns display names for the
    // domains it lists; for one it does not, the key itself is the only
    // honest source.
    name: domainKey.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' '),
    score,
    max,
    pct: max > 0 ? Math.round((score / max) * 100) : 0,
  };
}

function indicatorsFor(domain, analysis, domainKey) {
  // bd-zjj69d: the retired V3 rows (C10, B7, B8) are never listed, on a stored V3 report.
  return visibleIndicators(analysis, domainKey, domain.indicators).map((i) => ({
    id: i.id || null,
    name: i.name || null,
    score: typeof i.score === 'number' ? i.score : null,
    // Both are stored; the summary is the short form, `evidence` the full
    // quote with its timestamps. Send both and let the surface choose.
    evidence: i.evidence || null,
    evidence_summary: i.evidence_summary || null,
    applicable: i.applicable !== false,
  }));
}

/**
 * A session's scores, ready to render.
 *
 * Returns null when there is nothing scored yet — a caller must be able to
 * tell "not analysed" from "analysed and scored zero", which is precisely the
 * distinction `|| 0` destroyed.
 */
function buildBreakdown(analysisData, language = 'en') {
  if (!analysisData || typeof analysisData !== 'object') return null;

  let vm;
  try {
    // bd-inzpzl — ICT feedback (IAB Experience View, row 11): buildScoreViewModel reads { language }. Handed the
    // bare string it saw no language and built EVERY portal breakdown in English (section names, the code-written
    // Section B why) for Urdu teachers too. Clamped to the offer, as the WhatsApp report's own call is.
    vm = buildScoreViewModel(analysisData, { language: resolveReportLanguage({ language }, analysisData, null) });
  } catch (err) {
    logToFile('[coaching-breakdown] score adapter failed', { error: err.message });
    return null;
  }
  if (!vm) return null;

  const domains = analysisData.domains || analysisData.areas || {};

  // Everything the adapter produced, MINUS the canonical domains this session
  // was not actually scored on — those come back as 0/0 and are noise, not
  // information. Then plus the domains it WAS scored on that the framework
  // does not list.
  //
  // Queue #282 / bd-ra8xu.64.2: a group the adapter marks outsideTotal is kept although the session has no domain under
  // its key. That is FICO17 v6's Section B (the plan steps followed, from lp_fidelity, domainKey lesson_plan_fidelity):
  // a v6 analysis keeps no such domain, so the plan row vanished from the portal while her WhatsApp image showed it.
  // It never joins the sums below. A v6 section with no levelled row comes from the adapter as notAssessed (with its
  // words) and is passed through as it is, never 0/0.
  const adapted = (vm.groups || []).filter((g) => domains[g.domainKey] || g.outsideTotal);
  const known = new Set(adapted.map((g) => g.domainKey));
  const extra = Object.keys(domains)
    .filter((k) => !known.has(k))
    .map((k) => extraGroup(k, domains[k] || {}));
  const groups = [...adapted, ...extra];

  // The adapter derives `overall` from ITS OWN groups when the session carries
  // no overall_percentage. For a five-domain session those groups are the four
  // canonical ones — one matched, three at 0/0 — so it computed 13/58 = 22%
  // for a lesson actually scored 73/84 = 87%. Having just replaced the groups,
  // we have to recompute the headline from the ones being rendered, or it
  // contradicts the bars directly beneath it.
  //
  // A stored overall_percentage still wins: it is the bot's own recorded
  // figure and the same value that went out on her WhatsApp report.
  const storedPct = parseFloat(analysisData.scores?.overall_percentage);
  const inTotal = groups.filter((g) => !g.outsideTotal);
  const sumScore = inTotal.reduce((t, g) => t + (Number(g.score) || 0), 0);
  const sumMax = inTotal.reduce((t, g) => t + (Number(g.max) || 0), 0);
  const overall = Number.isFinite(storedPct)
    ? Math.round(storedPct)
    : (sumMax > 0 ? Math.round((sumScore / sumMax) * 100) : (vm.overall ?? null));

  // The scale an INDICATOR is scored on, so a surface can band a raw 1 of 2
  // instead of printing it (operator, 2026-09-29: no observation score is shown
  // as a number). Only FICO is known here; anything else stays null and the
  // surface hides the raw score rather than guessing its scale.
  const fw = String(vm.framework || analysisData.framework || '').toLowerCase();
  const scaleMax = fw === 'fico'
    ? require('./frameworks/fico-framework').getScoringConstants().scaleMax
    : null;

  return {
    framework: vm.framework || null,
    scaleMax,
    language: vm.language || language,
    overall,
    marks: vm.marks ?? (sumMax > 0 ? sumScore : null),
    max: vm.max ?? (sumMax > 0 ? sumMax : null),
    // notAssessed / notAssessedWords / why travel with the group via the spread
    // below, so the surface can print the words instead of a bar.
    // Strongest first. The caller opens the last one.
    groups: byStrength(groups).map((g) => ({
      ...g,
      indicators: indicatorsFor(domains[g.domainKey] || {}, analysisData, g.domainKey),
    })),
  };
}

module.exports = { buildBreakdown, byStrength };
