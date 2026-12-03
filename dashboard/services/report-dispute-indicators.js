'use strict';
/**
 * q377 / bd-vsel51 — what a teacher can dispute in her coaching report. Pure: the session's analysis_data and her
 * language in; the rows the dispute page offers out.
 *
 *   FICO17 v6   the DC's own indicators that carry a 1-4 level (the six combined ones carry no DC level and are never
 *               offered, DESIGN RULE in frameworks/fico17-v6/index.js); she picks the level she thinks is right.
 *   V3          the four sections that were assessed, with her score; she says higher or lower (V3 rows are not
 *               levelled 1-4 on her report).
 *   anything else (an obs612 / FICO-S visit, an empty analysis): no rows; she can still dispute "the whole report".
 *
 * Reads only the rubric JSON (node stdlib) from the bot's v6 module, so the portal needs nothing more.
 */
const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
const { isOwnRubric, isV6Scored } = require('./coaching-frameworks.service');

const SECTIONS = [
  ['lesson_plan_fidelity', 'Lesson Plan Fidelity', 'سبق کے منصوبے پر عمل'],
  ['high_leverage_practices', 'High-Leverage Practices', 'مؤثر تدریسی طریقے'],
  ['student_engagement', 'Student Engagement', 'طلبہ کی شمولیت'],
  ['teacher_subject_knowledge', 'Teacher Subject Knowledge', 'استاد کا مضمون سے متعلق علم'],
];
const DIRECTION = {
  higher: { en: 'It should be higher', ur: 'یہ زیادہ ہونا چاہیے' },
  lower: { en: 'It should be lower', ur: 'یہ کم ہونا چاہیے' },
};

const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const langOf = (l) => (l === 'ur' ? 'ur' : 'en');

function v6Items(a, l) {
  const levels = a.levels && typeof a.levels === 'object' ? a.levels : {};
  const out = [];
  for (const code of v6.DC_CODES) {
    const row = levels[code];
    const given = v6.normLevel(row && typeof row === 'object' ? row.result : row);
    if (typeof given !== 'number') continue; // NA, IE, or no level: nothing was given to dispute
    out.push({
      code,
      name: v6.indicatorText(code, l).name,
      given,
      givenLabel: v6.levelName(given, l),
      evidence: row && typeof row === 'object' ? text(row.evidence) : null,
      scale: 'level4',
      options: [1, 2, 3, 4].map((n) => ({ value: n, label: v6.levelName(n, l) })),
    });
  }
  return out;
}

function v3Items(a, l) {
  const domains = a.domains || a.areas;
  if (!domains || typeof domains !== 'object') return [];
  return SECTIONS.filter(([k]) => domains[k] && domains[k].assessed !== false).map(([k, en, ur]) => {
    const d = domains[k];
    const score = num(d.domain_score ?? d.area_score);
    const max = num(d.domain_max ?? d.area_max);
    return {
      code: k,
      name: l === 'ur' ? ur : en,
      given: score != null && max ? `${score}/${max}` : null,
      givenLabel: null,
      evidence: null,
      scale: 'direction',
      options: Object.keys(DIRECTION).map((value) => ({ value, label: DIRECTION[value][l] })),
    };
  }).filter((i) => i.given != null);
}

/** { rubric, items } for a session's analysis_data. rubric is 'fico17_v6', 'fico' (V3) or null. Never throws. */
function indicatorsFor(analysis, language) {
  const l = langOf(language);
  const a = analysis && typeof analysis === 'object' ? analysis : null;
  if (!a) return { rubric: null, items: [] };
  try {
    if (isV6Scored(a)) return { rubric: 'fico17_v6', items: v6Items(a, l) };
    if (isOwnRubric(a)) return { rubric: null, items: [] };
    const items = v3Items(a, l);
    return { rubric: items.length ? 'fico' : null, items };
  } catch (_) {
    return { rubric: null, items: [] };
  }
}

module.exports = { indicatorsFor, SECTIONS, DIRECTION };
