'use strict';
// Test helpers for the teacher development engine (bd-epxj54.3). Not a test file.
// fixtures/config_v1.json is a byte copy of the config T1 exports (bd-epxj54.1, outputs/generated/config_v1.json).
// Refresh it with `cp`, never by hand.
const cfg = require('./fixtures/config_v1.json');

// FICO levels are integers 1-4. With every indicator of a skill at the same value the reading is that value,
// and the band follows the v1 rule: < 2 Focus area (1), 2..3 Developing (2), > 3 Strong (3).
const LOW = 1; // reading 1  -> band 1 (Focus area)
const MID = 2; // reading 2  -> band 2 (Developing)
const HIGH = 4; // reading 4  -> band 3 (Strong)

const DAY0 = Date.UTC(2026, 9, 1, 8, 0, 0); // 1 Oct 2026 08:00 UTC
const iso = (day) => new Date(DAY0 + day * 86400000).toISOString();

let seq = 0;
// rep(day, {E: LOW}) -> a FICO v6 report on `day` (days after 1 Oct). Skills not named are HIGH (strong),
// except F and G, which no v6 indicator feeds. `opts.rubric` picks another rubric; `opts.source` dc|hitl.
function rep(day, skills = {}, opts = {}) {
  const rubric = opts.rubric || 'fico_v6';
  const levels = {};
  for (const m of cfg.indicator_skill_map) {
    if (m.rubric !== rubric) continue;
    const v = Object.prototype.hasOwnProperty.call(skills, m.skill_code) ? skills[m.skill_code] : HIGH;
    levels[m.indicator] = v;
  }
  if (opts.levels) Object.assign(levels, opts.levels);
  seq += 1;
  return { report_id: opts.id || `r${seq}`, source: opts.source || 'dc', rubric, report_at: iso(day), levels };
}

function withRules(overrides) {
  const c = JSON.parse(JSON.stringify(cfg));
  for (const [k, v] of Object.entries(overrides)) {
    const row = c.engine_rules.find((r) => r.rule_key === k);
    if (!row) throw new Error(`no such rule ${k}`);
    row.value = v;
  }
  return c;
}

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

const types = (events) => events.map((e) => e.event_type);

module.exports = { cfg, rep, withRules, deepFreeze, types, iso, LOW, MID, HIGH };
