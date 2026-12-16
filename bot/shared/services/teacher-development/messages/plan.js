'use strict';
/**
 * plan.js — which engine events become which teacher message (queue #492, TDE v2 part 4). Pure.
 *
 *   focus_set | focus_switched            -> focus_start  (the new skill)
 *   focus_cleared | skill_rested (rest)   -> focus_close  (what the work came to + the next skill of the SAME night's decision)
 * A close and the next focus on one night are ONE message: the close names the next skill, the start is dropped.
 * Every other event sends nothing. The key is the tick date: one message per teacher, kind and night (the ledger's UNIQUE key).
 */
const KINDS = ['focus_start', 'week_end', 'focus_close'];
const STARTS = new Set(['focus_set', 'focus_switched']);
const CLOSES = { focus_cleared: 'cleared', skill_rested: 'rested' };

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function planFromEvents(events) {
  const byNight = new Map(); // teacher|date -> events
  for (const e of events || []) {
    if (!e || !e.teacher_id || !e.tick_date) continue;
    const k = `${e.teacher_id}|${e.tick_date}`;
    if (!byNight.has(k)) byNight.set(k, []);
    byNight.get(k).push(e);
  }
  const out = [];
  for (const list of byNight.values()) {
    const { teacher_id: teacher, tick_date: key } = list[0];
    const starts = list.filter((e) => STARTS.has(e.event_type));
    const closes = list.filter((e) => CLOSES[e.event_type]);
    for (const c of closes) {
      const p = c.payload || {};
      const next = starts[0] ? starts[0].skill_code : null;
      out.push({
        teacher_id: teacher, kind: 'focus_close', key, skill_code: c.skill_code,
        context: {
          outcome: CLOSES[c.event_type],
          days: num(p.days_on_focus !== undefined ? p.days_on_focus : p.days),
          reports: num(p.sessions !== undefined ? p.sessions : p.reports),
          next_skill: next || null,
        },
      });
    }
    if (!closes.length) {
      for (const s of starts) out.push({ teacher_id: teacher, kind: 'focus_start', key, skill_code: s.skill_code, context: {} });
    }
  }
  return out;
}

module.exports = { KINDS, planFromEvents };
