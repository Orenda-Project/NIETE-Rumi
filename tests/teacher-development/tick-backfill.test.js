'use strict';
// queue #489 — the backfill: 100 teachers' history driven through the REAL tick service night by night (in-memory store) must equal the
// reference replay (replayDaily, which calls the engine directly). Same events, same final state, same tde_focus row. Red first.
const fs = require('fs');
const path = require('path');
const replay = require('../../bot/shared/services/teacher-development/replay');
const backfill = require('../../bot/shared/services/teacher-development/tick-backfill');
const { LIVE_RULES } = require('../../bot/shared/services/teacher-development/tde-tick-defaults');
const { cfg, rep } = require('./helpers');

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// 100 synthetic teachers, 80 days: skills A-E learn with practice and sometimes slip; some go quiet for weeks; some are coached by a HITL visit.
function history(seed = 7) {
  const rand = mulberry32(seed);
  const byTeacher = {};
  for (let t = 0; t < 100; t += 1) {
    const id = `T${String(t + 1).padStart(3, '0')}`;
    const skill = { A: 0.2 + rand() * 0.5, B: 0.2 + rand() * 0.6, C: 0.3 + rand() * 0.5, D: 0.2 + rand() * 0.7, E: 0.1 + rand() * 0.5 };
    const quiet = rand() < 0.3 ? [20 + Math.floor(rand() * 20), 25 + Math.floor(rand() * 30)] : null;
    const list = [];
    for (let day = 0; day < 80; day += 1 + Math.floor(rand() * 4)) {
      if (quiet && day >= quiet[0] && day <= quiet[1] + 12) continue;
      const levels = {};
      for (const k of Object.keys(skill)) {
        skill[k] = Math.min(0.95, Math.max(0.05, skill[k] + (rand() - 0.42) * 0.12));
        levels[k] = skill[k] > 0.72 ? 4 : skill[k] > 0.4 ? 2 : 1;
      }
      list.push(rep(day, levels, { id: `${id}-${day}`, source: rand() < 0.15 ? 'hitl' : 'dc' }));
    }
    byTeacher[id] = list;
  }
  return byTeacher;
}

const withLive = (base) => ({ ...base, engine_rules: base.engine_rules.concat(Object.entries(LIVE_RULES).map(([rule_key, value]) => ({ rule_key, value }))) });
const OPTS = { from: '2026-10-02', to: '2026-12-25', historySince: '2026-09-01' };

describe('LIVE_RULES is the migration, row for row', () => {
  test('every live-1 rule the migration adds is in tde-tick-defaults, with the same value', () => {
    const sql = fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'migrations', '2026-12-16-tde-tick.sql'), 'utf8');
    const rows = {};
    for (const m of sql.matchAll(/\('live-1', '([a-z_.]+)', '((?:[^']|'')*)'::jsonb,/g)) rows[m[1]] = JSON.parse(m[2].replace(/''/g, "'"));
    expect(Object.keys(rows).length).toBeGreaterThanOrEqual(17);
    expect(rows).toEqual(LIVE_RULES);
  });
});

jest.setTimeout(600000); // a hundred teachers over 85 nights, four times over

describe('backfill == replay on 100 teachers', () => {
  const h = history(7);
  const config = withLive(cfg);
  const first20 = Object.fromEntries(Object.entries(h).slice(0, 20));
  let ref; let dry; let act; let twice;
  beforeAll(async () => {
    ref = replay.replayDaily(config, h, OPTS);
    dry = await backfill.run({ config, byTeacher: h, ...OPTS, act: false });
    act = await backfill.run({ config, byTeacher: h, ...OPTS, act: true });
    twice = await backfill.run({ config, byTeacher: first20, ...OPTS, act: true, repeatEachNight: true });
  });

  test('the reference is deterministic and pure over its input', () => {
    const small = Object.fromEntries(Object.entries(h).slice(0, 10));
    expect(replay.replayDaily(config, small, OPTS)).toEqual(replay.replayDaily(config, small, OPTS));
  });

  test('dry (tde_act off): same final state and same events for every teacher, no tde_focus', () => {
    expect(Object.keys(dry.teachers)).toHaveLength(100);
    expect(backfill.compare(ref, dry)).toEqual({ equal: true, teachers: 100, differing: [] });
    expect(dry.focusRows).toBe(0);
  });

  test('acting: same again (events differ only in the dry flag), and tde_focus holds each teacher\'s final focus', () => {
    const refAct = replay.replayDaily(config, h, { ...OPTS, act: true });
    expect(backfill.compare(refAct, act).equal).toBe(true);
    expect(act.focusRows).toBe(100);
    for (const [id, r] of Object.entries(ref)) expect(act.focus[id].skill_code).toBe(r.state.focus ? r.state.focus.skill : null);
  });

  test('a night run twice changes nothing (idempotent): the pass that repeats every night is identical', () => {
    const once = Object.fromEntries(Object.entries(act.asReplay).filter(([id]) => id in first20));
    expect(backfill.compare(once, twice).equal).toBe(true);
    expect(twice.snapshots).toBe(Object.keys(first20).length * 85);
  });

  test('the history is rich enough to be a test: every rule fires somewhere', () => {
    const seen = new Set(Object.values(ref).flatMap((r) => r.events.map((e) => e.event_type)));
    for (const t of ['focus_set', 'focus_hold', 'focus_cleared', 'regression_queued', 'nudge_training', 'escalate_coach', 'inactive', 'coach_window_opened']) expect([...seen]).toContain(t);
  });

  test('the compare notices a difference', () => {
    const broken = JSON.parse(JSON.stringify(dry));
    broken.teachers.T001.state.n_reports += 1;
    expect(backfill.compare(ref, broken)).toMatchObject({ equal: false, differing: ['T001'] });
  });
});
