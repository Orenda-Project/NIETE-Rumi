'use strict';
/**
 * standing.js — readings and standings for the teacher development engine (bd-epxj54.3).
 * Pure: no I/O, no clock. Reads every parameter (maps, bands, weights, window) from the config object,
 * which is the shape of config_v1.json / the tde_* config tables. Contract: bd-epxj54 outputs/CONTRACT.md rules 2-4.
 * Mirrors T2's standing.py (outputs/t2/standing.py); the replay check compares the two on the snapshot.
 */

// Rules a config may not carry yet. Everything the operator tunes lives in tde_engine_rules; these are
// only fallbacks for keys added after v1 was seeded. A DB row always wins.
const RULE_DEFAULTS = Object.freeze({
  'nudge.courses_per_nudge': 3,
  // queue #489 (TDE v2 tick): rules added after v1. A missing row = today's v1 behaviour (null = rule off).
  'nudge.after_days_without_rise': null,
  'inactivity.days_without_dc': null,
  'inactivity.repeat_after_days': 7,
  'maintenance.enabled': false,
  'maintenance.slip_hold_reports': 2,
  'regression.min_skills_between': 1,
  'regression.severe_drop_bands': 2,
  'regression.severe_skips_spacing': true,
  'coach_window.enabled': false,
  'coach_window.reports': 2,
  'coach_window.days': 21,
  'coach_window.rest_skills_between': 2,
  'recalibration.grace_reports': 0,
  'recalibration.skill_map': null, // { old skill code: new skill code }; null = identity
  'ingest.history_since': '2026-10-06', // a teacher's first tick reads reports from this date (FICO v6 era)
  'ingest.lookback_days': 14, // later ticks read sessions created this long before the newest report (a late analysis)
  'tick.time_pkt': '03:00', // the nightly tick, Pakistan time
  // queue #491 (TDE v2 part 3, the debrief context pack): proposals, each a row in tde_engine_rules once he changes it
  'context.trend_delta': 0.25, // a skill is up/down when its newest reading differs from the mean of the earlier ones by this much
  'context.history_readings': 5, // readings per skill the pack carries (never more than standing.window_reports)
  'context.last_action_sources': 'both', // both | debrief | dc: which previous commitment the pack carries
});

const CONF_RANK = { H: 0, M: 1, L: 2 };

/**
 * Half-up rounding to 2 decimals on the shortest decimal form of the float (String(x) = Python's repr(x)), the
 * stored precision (numeric(4,2)). Same rule as T2's standing.py (Decimal(repr(x)) ROUND_HALF_UP), so the engine
 * and the stored standings agree to the last digit. Positive values.
 */
function round2(x) {
  if (x === null || x === undefined || Number.isNaN(x)) return null;
  let str = String(Number(x));
  if (/e/i.test(str)) str = Number(x).toFixed(10);
  const [i, f = ''] = str.split('.');
  const digits = (f + '000').slice(0, 3); // first three decimals
  const scaled = BigInt(i + digits.slice(0, 2)) * 10n + BigInt(digits[2]); // value * 1000
  return Number((scaled + 5n) / 10n) / 100; // half up at the 3rd decimal
}

/**
 * Normalise a config (config_v1.json shape) once: skills by rank, bands, source weights, rules, maps by rubric,
 * training courses by skill (home first, then confidence, then course number). Does not mutate its input.
 */
function prepareConfig(cfg) {
  if (cfg && cfg.__prepared) return cfg;
  const rules = {};
  for (const r of cfg.engine_rules || []) rules[r.rule_key] = r.value;
  const rule = (key) => {
    if (Object.prototype.hasOwnProperty.call(rules, key)) return rules[key];
    if (Object.prototype.hasOwnProperty.call(RULE_DEFAULTS, key)) return RULE_DEFAULTS[key];
    throw new Error(`engine rule missing from config: ${key}`);
  };
  if (rules['events.dry_run'] !== true) {
    throw new Error('events.dry_run must be true: v1 only logs decisions, it never sends (bd-epxj54)');
  }
  const skills = [...cfg.skills].sort((a, b) => a.rank - b.rank).map((s) => ({ code: s.code, rank: s.rank, name_en: s.name_en }));
  const mapByRubric = {};
  for (const m of cfg.indicator_skill_map) {
    (mapByRubric[m.rubric] = mapByRubric[m.rubric] || []).push({ indicator: m.indicator, skill_code: m.skill_code, weight: Number(m.weight) });
  }
  const weights = {};
  for (const w of cfg.source_weights) weights[w.source] = { weight: Number(w.weight), counted: !!w.counted };
  const training = {};
  for (const t of [...(cfg.training_skill_map || [])].sort((a, b) => (Number(b.is_home) - Number(a.is_home)) || (CONF_RANK[a.confidence] - CONF_RANK[b.confidence]) || (a.course_no - b.course_no))) {
    (training[t.skill_code] = training[t.skill_code] || []).push(t.course_no);
  }
  const bands = [...cfg.level_bands].sort((a, b) => a.level - b.level).map((b) => ({
    level: b.level, name_en: b.name_en, lower_bound: b.lower_bound, lower_inclusive: !!b.lower_inclusive, upper_bound: b.upper_bound, upper_inclusive: !!b.upper_inclusive,
  }));
  return {
    __prepared: true,
    version: cfg.version,
    skills,
    rank: Object.fromEntries(skills.map((s) => [s.code, s.rank])),
    bands,
    maxLevel: Math.max(...bands.map((b) => b.level)),
    weights,
    rule,
    mapByRubric,
    training,
  };
}

function levelFor(bands, avg) {
  if (avg === null || avg === undefined) return null;
  for (const b of bands) {
    const lo = b.lower_bound;
    const hi = b.upper_bound;
    const okLo = lo === null || lo === undefined || (b.lower_inclusive ? avg >= lo : avg > lo);
    const okHi = hi === null || hi === undefined || (b.upper_inclusive ? avg <= hi : avg < hi);
    if (okLo && okHi) return b.level;
  }
  return null;
}

/** Per skill: weight-weighted mean of the mapped indicator levels this report scored. No scored indicator, no reading. */
function readingsForReport(C, report) {
  const skip1 = C.rule('standing.level1_policy') === 'skip';
  const minN = C.rule('standing.min_indicators_per_reading');
  const bySkill = {};
  for (const m of C.mapByRubric[report.rubric] || []) {
    const lv = report.levels[m.indicator];
    if (lv === null || lv === undefined || (skip1 && Number(lv) === 1)) continue;
    (bySkill[m.skill_code] = bySkill[m.skill_code] || []).push([Number(lv), m.weight]);
  }
  const out = [];
  for (const skill of Object.keys(bySkill).sort()) {
    const vals = bySkill[skill];
    const wsum = vals.reduce((a, [, w]) => a + w, 0);
    if (vals.length < minN || wsum <= 0) continue;
    out.push({
      report_id: report.report_id,
      skill_code: skill,
      source: report.source,
      rubric: report.rubric,
      mean_level: round2(vals.reduce((a, [l, w]) => a + l * w, 0) / wsum),
      n_indicators: vals.length,
      read_at: report.report_at,
    });
  }
  return out;
}

/** Add a report's readings to a per-skill rolling window ({skill: [reading]}), keeping the newest `window`. In place on `readings`. */
function addReadings(C, readings, report) {
  const w = C.weights[report.source];
  if (!w || !w.counted || w.weight <= 0) return [];
  const window = Number(C.rule('standing.window_reports'));
  const added = readingsForReport(C, report);
  for (const rd of added) {
    const list = (readings[rd.skill_code] = readings[rd.skill_code] || []);
    list.push({ mean_level: rd.mean_level, weight: w.weight, rubric: rd.rubric, source: rd.source, read_at: rd.read_at, report_id: rd.report_id });
    if (list.length > window) list.splice(0, list.length - window);
  }
  return added;
}

/** Standing for every skill, rank order, from the rolling readings. */
function standingsFromReadings(C, readings) {
  const full = Number(C.rule('standing.confidence_full_at'));
  return C.skills.map((sk) => {
    const rds = readings[sk.code] || [];
    if (!rds.length) return { skill_code: sk.code, avg_level: null, level: null, n_reports: 0, n_v6: 0, confidence: 0 };
    const wsum = rds.reduce((a, r) => a + r.weight, 0);
    const avg = round2(rds.reduce((a, r) => a + r.mean_level * r.weight, 0) / wsum);
    return {
      skill_code: sk.code,
      avg_level: avg,
      level: levelFor(C.bands, avg),
      n_reports: rds.length,
      n_v6: rds.filter((r) => r.rubric === 'fico_v6').length,
      confidence: Math.min(rds.length, full) / full,
    };
  });
}

/** Standings from a whole history (any order): sorts by date, then folds. */
function computeStandings(C, reports) {
  const readings = {};
  const sorted = [...reports].sort((a, b) => (Date.parse(a.report_at) - Date.parse(b.report_at)) || String(a.report_id).localeCompare(String(b.report_id)));
  for (const r of sorted) addReadings(C, readings, r);
  return standingsFromReadings(C, readings);
}

module.exports = { prepareConfig, round2, levelFor, readingsForReport, addReadings, standingsFromReadings, computeStandings, RULE_DEFAULTS };
