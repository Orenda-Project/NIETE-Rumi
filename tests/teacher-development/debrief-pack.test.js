'use strict';
/**
 * Queue #491 — the switch and the orchestrator behind the debrief context pack.
 *   app_settings tde_debrief_pack = { on, teachers: [users.id], notes, judge }   (default: absent = off)
 *   on + teacher listed  → the pack is computed for her (and only her); no `teachers` key = nobody (narrower than tde_act on purpose)
 *   notes / judge        → the coach view is also HANDED to the notes builder / the judge (their prompt text is the operator's)
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
const dp = require('../../bot/shared/services/teacher-development/debrief-pack');
const { cfg, rep, LOW, HIGH } = require('./helpers');

const U = '60530046-7ac3-4ea3-a976-b43c37c23213';
const V = '4ceac397-e3d3-40d4-8339-c2e5a354331d';

describe('parseSwitch', () => {
  test('absent, junk, off and on:"true" are all off', () => {
    for (const v of [null, undefined, '', 'x', 5, [], { on: 'true' }, { on: false, teachers: [U] }]) expect(dp.parseSwitch(v).computesFor(U)).toBe(false);
  });
  test('on without a teachers list computes for nobody', () => {
    expect(dp.parseSwitch({ on: true }).computesFor(U)).toBe(false);
    expect(dp.parseSwitch({ on: true, teachers: [] }).computesFor(U)).toBe(false);
  });
  test('on with a list computes for exactly those teachers (case-insensitive); a JSON string works too', () => {
    const s = dp.parseSwitch(JSON.stringify({ on: true, teachers: [U.toUpperCase()] }));
    expect(s.computesFor(U)).toBe(true);
    expect(s.computesFor(V)).toBe(false);
  });
  test('notes and judge default off and need a real true', () => {
    const s = dp.parseSwitch({ on: true, teachers: [U], notes: 'yes', judge: 1 });
    expect(s.notes).toBe(false);
    expect(s.judge).toBe(false);
    const t = dp.parseSwitch({ on: true, teachers: [U], notes: true, judge: true });
    expect([t.notes, t.judge]).toEqual([true, true]);
  });
});

function deps(over = {}) {
  const calls = { loads: 0 };
  return {
    calls,
    getSwitch: async () => ({ on: true, teachers: [U], notes: true, judge: true }),
    load: async (teacherId, o) => { calls.loads += 1; calls.lastOpts = o; return { config: cfg, reports: [rep(1, { C: LOW }), rep(3, { C: HIGH })], lastActions: { debrief: null, dc: null }, focus: { skill_code: 'C', since: '2026-10-03' } }; },
    now: () => '2026-10-20T00:00:00.000Z',
    ...over,
  };
}

describe('packFor', () => {
  const session = { id: 's1', user_id: U, created_at: '2026-10-19T08:00:00Z' };
  test('switch off: null and nothing is read', async () => {
    const d = deps({ getSwitch: async () => null });
    expect(await dp.packFor(session, d)).toBeNull();
    expect(d.calls.loads).toBe(0);
  });
  test('another teacher: null and nothing is read (the prod scoping)', async () => {
    const d = deps();
    expect(await dp.packFor({ ...session, user_id: V }, d)).toBeNull();
    expect(d.calls.loads).toBe(0);
  });
  test('her: the raw pack, the coach view, and which consumers may see it', async () => {
    const d = deps();
    const r = await dp.packFor(session, d);
    expect(r.pack.teacher_id).toBe(U);
    expect(r.view.skills.length).toBeGreaterThan(0);
    expect(r.notes).toBe(true);
    expect(r.judge).toBe(true);
    expect(d.calls.lastOpts).toMatchObject({ excludeSessionId: 's1', beforeIso: '2026-10-19T08:00:00Z' });
  });
  test('computed but not handed on: notes and judge false', async () => {
    const r = await dp.packFor(session, deps({ getSwitch: async () => ({ on: true, teachers: [U] }) }));
    expect(r.pack).toBeTruthy();
    expect(r.notes).toBe(false);
    expect(r.judge).toBe(false);
  });
  test('any failure is null (fail closed): the debrief goes on as it was', async () => {
    expect(await dp.packFor(session, deps({ load: async () => { throw new Error('db down'); } }))).toBeNull();
    expect(await dp.packFor(session, deps({ getSwitch: async () => { throw new Error('x'); } }))).toBeNull();
  });
  test('the log line carries counts only, never an id', async () => {
    const { logToFile } = require('../../bot/shared/utils/logger');
    logToFile.mockClear();
    await dp.packFor(session, deps());
    const line = JSON.stringify(logToFile.mock.calls);
    expect(line).toMatch(/tde_debrief_pack/);
    expect(line).not.toContain(U);
  });
});

describe('the pack never leaks through a session without a user', () => {
  test('no user_id is null', async () => { expect(await dp.packFor({ id: 's' }, deps())).toBeNull(); });
});

describe('visitFocus: a focus that changes between the visit and the debrief — the debrief keeps the visit\'s focus', () => {
  const NOW = { indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1', since: '2026-12-15', sinceSource: 'tde' };
  const session = (extra = {}) => ({ id: 's1', user_id: U, created_at: '2026-12-14T08:00:00Z', analysis_data: {}, ...extra });
  const d = (over = {}) => ({
    focusFor: async () => NOW,
    skillFor: async () => ({ skill: 'S2', since: '2026-12-15', source: 'tde_focus', version: 'live-1' }),
    snapshotAt: async () => null,
    focusForSkill: async (skill, since) => ({ indicator: skill === 'S1' ? 'D5' : 'C1', reportVersion: 'v1', debriefVersion: 'v1', since: String(since).slice(0, 10), sinceSource: 'tde' }),
    ...over,
  });

  test('no change: today\'s answer, the very same object', async () => {
    expect(await dp.visitFocus(session(), d())).toBe(NOW);
  });
  test('the notes were already written for D5: a rebuild keeps D5 although the engine has moved on to C1', async () => {
    const s = session({ analysis_data: { observer_debrief: { guide_snapshot: { focus: { indicator: 'D5', prompt_id: 'sd_focus_debrief_v1', since: '2026-12-11', since_source: 'tde' } } } } });
    expect(await dp.visitFocus(s, d())).toEqual({ indicator: 'D5', reportVersion: 'v1', debriefVersion: 'v1', since: '2026-12-11', sinceSource: 'tde' });
  });
  test('first notes after the visit: the focus the engine held on the visit day wins over a later change', async () => {
    const snapshotAt = jest.fn(async () => ({ tick_date: '2026-12-14', state: { focus: { skill: 'S1', since: '2026-12-11T00:00:00Z' } } }));
    const f = await dp.visitFocus(session(), d({ snapshotAt }));
    expect(f).toMatchObject({ indicator: 'D5', since: '2026-12-11', sinceSource: 'tde' });
    expect(snapshotAt).toHaveBeenCalledWith(expect.anything(), '2026-12-15'); // newest snapshot up to and including the visit day
  });
  test('the snapshot names the same skill: nothing to pin', async () => {
    const snapshotAt = async () => ({ tick_date: '2026-12-14', state: { focus: { skill: 'S2', since: '2026-12-15' } } });
    expect(await dp.visitFocus(session(), d({ snapshotAt }))).toBe(NOW);
  });
  test('the snapshot had no focus on that day: today\'s answer stands (a pin never invents one)', async () => {
    const snapshotAt = async () => ({ tick_date: '2026-12-14', state: { focus: null } });
    expect(await dp.visitFocus(session(), d({ snapshotAt }))).toBe(NOW);
  });
  test('a pin never turns a focus ON: today\'s answer null (kill switch, no focus) stays null', async () => {
    const s = session({ analysis_data: { observer_debrief: { guide_snapshot: { focus: { indicator: 'D5' } } } } });
    expect(await dp.visitFocus(s, d({ focusFor: async () => null }))).toBeNull();
  });
  test('an sd_focus teacher (not TDE\'s) is untouched, byte for byte', async () => {
    const sd = { indicator: 'C1', reportVersion: 'v1', debriefVersion: 'v1', since: '2026-12-09', sinceSource: 'entry' };
    const s = session({ analysis_data: { observer_debrief: { guide_snapshot: { focus: { indicator: 'D5' } } } } });
    expect(await dp.visitFocus(s, d({ focusFor: async () => sd }))).toBe(sd);
  });
  test('a failed snapshot read never blocks the debrief: today\'s answer', async () => {
    expect(await dp.visitFocus(session(), d({ snapshotAt: async () => { throw new Error('down'); } }))).toBe(NOW);
  });
  test('an enrolment-sourced focus (tde_act off) is not pinned to a snapshot', async () => {
    const snapshotAt = jest.fn();
    await dp.visitFocus(session(), d({ skillFor: async () => ({ skill: 'S1', since: '2026-12-11', source: 'enrolment', version: 'live-1' }), snapshotAt }));
    expect(snapshotAt).not.toHaveBeenCalled();
  });
});

describe('loadLastActions: the previous debrief commitment and the DC commitment card', () => {
  const T0 = '60530046-7ac3-4ea3-a976-b43c37c23213';
  const fakeClient = (rows) => {
    const seen = {};
    const b = {
      select: (c) => { seen.select = c; return b; },
      eq: (c, v) => { seen[`eq:${c}`] = v; return b; },
      in: (c, v) => { seen[`in:${c}`] = v; return b; },
      lt: (c, v) => { seen[`lt:${c}`] = v; return b; },
      order: () => b,
      limit: () => Promise.resolve({ data: rows, error: null }),
    };
    return { seen, from: (t) => { seen.table = t; return b; } };
  };
  const rows = [
    { id: 'now', created_at: '2026-12-14T08:00:00Z', observer_user_id: 'c1', prioritized_action: null, delivery_notes: { commitment_sw: 'THIS visit, must be skipped' } },
    { id: 'dc2', created_at: '2026-12-12T08:00:00Z', observer_user_id: null, prioritized_action: { action: 'Ask one open question', indicator: 'C1' }, delivery_notes: null },
    { id: 'h1', created_at: '2026-12-10T08:00:00Z', observer_user_id: 'c1', prioritized_action: null, delivery_notes: { commitment_sw: '  I will wait five seconds  ', discussed_sw: 'x' } },
    { id: 'h0', created_at: '2026-12-05T08:00:00Z', observer_user_id: 'c1', prioritized_action: null, delivery_notes: { commitment_sw: 'older' } },
  ];
  test('the newest of each kind before this visit, the visit itself excluded, text trimmed', async () => {
    const c = fakeClient(rows);
    const out = await dp.loadLastActions(c, T0, { excludeSessionId: 'now', beforeIso: '2026-12-14T08:00:00Z' });
    expect(out.debrief).toEqual({ action: 'I will wait five seconds', at: '2026-12-10', session_id: 'h1' });
    expect(out.dc).toEqual({ action: 'Ask one open question', at: '2026-12-12', session_id: 'dc2', indicator: 'C1' });
    expect(c.seen).toMatchObject({ table: 'coaching_sessions', 'eq:user_id': T0, 'lt:created_at': '2026-12-14T08:00:00Z' });
    expect(c.seen.select).toContain('analysis_data->teacher_delivery->notes');
  });
  test('a visit with no commitment said and a card with no action are null, not empty strings', async () => {
    const out = await dp.loadLastActions(fakeClient([{ id: 'a', created_at: '2026-12-01T08:00:00Z', observer_user_id: 'c1', prioritized_action: { target: {} }, delivery_notes: { commitment_sw: ' ' } }]), T0, {});
    expect(out).toEqual({ debrief: null, dc: null });
  });
  test('a read error throws (packFor turns it into null)', async () => {
    const bad = { from: () => { const b = { select: () => b, eq: () => b, in: () => b, lt: () => b, order: () => b, limit: () => Promise.resolve({ data: null, error: { message: 'x' } }) }; return b; } };
    await expect(dp.loadLastActions(bad, T0, {})).rejects.toThrow(/read failed/);
  });
});
