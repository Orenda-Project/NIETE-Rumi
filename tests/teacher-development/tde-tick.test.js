'use strict';
// queue #489 — the TDE tick service: the nightly run (tde-tick.service) and one teacher's tick (tickTeacher). Red first.
// Same shape as the teacher_activity job: one claim, one run marker per Pakistan date, a due window, batches, an Axiom outcome.
const mockLogEvent = jest.fn();
jest.mock('../../bot/shared/utils/structured-logger', () => ({
  logEvent: (...a) => mockLogEvent(...a),
  generateCorrelationId: () => 'corr-1',
  runWithCorrelation: (_id, fn) => fn(),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));

const svc = require('../../bot/shared/services/teacher-development/tde-tick.service');
const { cfg, rep, LOW, HIGH } = require('./helpers');
const { fakeStore, fakeRedis } = require('./tick-fakes');

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const V = cfg.version;
const tickAt = (date, hhmm = '03:00') => new Date(`${date}T${hhmm}:00+05:00`);
const lows = (n, start = 0) => Array.from({ length: n }, (_, i) => rep(start + i * 2, { E: LOW }, { id: `s${start}-${i}` }));
const LIVE = { tde_live: { on: true, config_version: V } };

beforeEach(() => mockLogEvent.mockClear());

describe('tickTeacher: one teacher, one night', () => {
  const base = (over = {}) => ({ version: V, teacherId: T1, now: tickAt('2026-10-12'), act: false, runId: 'run-1', historySince: '2026-01-01', ...over });

  test('act off: events are marked dry, tde_focus is NOT written, readings and standings are NOT written; the snapshot is', async () => {
    const store = fakeStore({ reports: { [T1]: lows(4) } });
    const out = await svc.tickTeacher({ store, config: cfg, ...base() });
    expect(out.acted).toBe(false);
    const events = [...store.db.events.values()];
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) expect(e).toMatchObject({ dry_run: true, run_id: 'run-1', tick_date: '2026-10-12' });
    expect(store.db.focus.size).toBe(0);
    expect(store.db.readings.size).toBe(0);
    expect(store.db.standings.size).toBe(0);
    const snap = store.db.snapshots.get(`${V}|${T1}|2026-10-12`);
    expect(snap.state.focus).toMatchObject({ skill: 'E' });
    expect(snap).toMatchObject({ skill_code: 'E', is_dry_run: true });
  });

  test('act on: events are real (dry_run false), tde_focus, readings and standings are written', async () => {
    const store = fakeStore({ reports: { [T1]: lows(4) } });
    const out = await svc.tickTeacher({ store, config: cfg, ...base({ act: true }) });
    expect(out.acted).toBe(true);
    for (const e of store.db.events.values()) expect(e.dry_run).toBe(false);
    const focus = store.db.focus.get(`${V}|${T1}`);
    expect(focus).toMatchObject({ skill_code: 'E', level_at_start: 1, run_id: 'run-1' });
    expect(focus.state.focus.skill).toBe('E');
    expect(focus.return_queue).toEqual([]);
    expect(store.db.readings.size).toBeGreaterThan(0);
    expect([...store.db.readings.values()][0]).toMatchObject({ teacher_id: T1, source: 'dc', rubric: 'fico_v6' });
    expect(store.db.standings.size).toBe(7);
  });

  test('every event row carries the upsert key: tick_date and rule_key (teacher, version, date, rule, skill)', async () => {
    const store = fakeStore({ reports: { [T1]: lows(4) } });
    await svc.tickTeacher({ store, config: cfg, ...base() });
    for (const e of store.db.events.values()) {
      expect(e.tick_date).toBe('2026-10-12');
      expect(typeof e.rule_key).toBe('string');
    }
    expect([...store.db.events.values()].find((e) => e.event_type === 'focus_set')).toMatchObject({ rule_key: 'focus.pick', skill_code: 'E' });
  });

  test('re-running the same night changes nothing (idempotent): same events, same snapshot, same focus', async () => {
    const store = fakeStore({ reports: { [T1]: lows(4) } });
    await svc.tickTeacher({ store, config: cfg, ...base({ act: true }) });
    const snap = () => JSON.stringify([[...store.db.snapshots.values()], [...store.db.events.values()], [...store.db.focus.values()], [...store.db.readings.values()]]);
    const first = snap();
    await svc.tickTeacher({ store, config: cfg, ...base({ act: true }) });
    expect(snap()).toBe(first);
  });

  test('tomorrow continues from tonight: only new reports are read, state carries over', async () => {
    const reports = { [T1]: lows(3).concat([rep(30, { E: LOW }, { id: 'late' })]) };
    const store = fakeStore({ reports });
    const a = await svc.tickTeacher({ store, config: cfg, ...base({ now: tickAt('2026-10-06') }) });
    expect(a.reports).toBe(3);
    const b = await svc.tickTeacher({ store, config: cfg, ...base({ now: tickAt('2026-10-07') }) });
    expect(b.reports).toBe(0);
    const c = await svc.tickTeacher({ store, config: cfg, ...base({ now: tickAt('2026-11-01') }) });
    expect(c.reports).toBe(1);
    expect(store.db.snapshots.get(`${V}|${T1}|2026-11-01`).state.n_reports).toBe(4);
  });

  test('time rules fire with no new report: a stuck focus is escalated on a night with nothing new', async () => {
    const store = fakeStore({ reports: { [T1]: lows(3) } });
    await svc.tickTeacher({ store, config: cfg, ...base({ now: tickAt('2026-10-06') }) });
    const quiet = await svc.tickTeacher({ store, config: cfg, ...base({ now: tickAt('2026-10-20') }) });
    expect(quiet.events.map((e) => e.event_type)).toEqual([]);
    const later = await svc.tickTeacher({ store, config: cfg, ...base({ now: tickAt('2026-11-10') }) });
    expect(later.reports).toBe(0);
    expect(later.events.map((e) => e.event_type)).toContain('escalate_coach');
    expect([...store.db.events.values()].find((e) => e.event_type === 'escalate_coach')).toMatchObject({ tick_date: '2026-11-10', rule_key: 'stuck', skill_code: 'E' });
  });

  test('a late report older than the last one is skipped, not fatal', async () => {
    const store = fakeStore({ reports: { [T1]: lows(3) } });
    await svc.tickTeacher({ store, config: cfg, ...base({ now: tickAt('2026-10-06') }) });
    store.late = true;
    const out = await svc.tickTeacher({ store: Object.assign(store, { async fetchReports() { return [rep(1, { E: LOW }, { id: 'old' })]; } }), config: cfg, ...base({ now: tickAt('2026-10-07') }) });
    expect(out.reports).toBe(0);
  });

  test('a teacher with no snapshot under this version but one under another is carried (recalibration), with the grace', async () => {
    const store = fakeStore({ reports: { [T1]: lows(3) } });
    await svc.tickTeacher({ store, config: cfg, ...base({ version: 'old', now: tickAt('2026-10-06') }) });
    const out = await svc.tickTeacher({ store, config: cfg, ...base({ now: tickAt('2026-10-07') }) });
    expect(out.events.map((e) => e.event_type)).toContain('recalibrated');
    const state = store.db.snapshots.get(`${V}|${T1}|2026-10-07`).state;
    expect(state.carried_from).toBe('old');
    expect(state.focus).toMatchObject({ skill: 'E' });
  });
});

describe('run: the nightly job', () => {
  const deps = (over = {}) => {
    const store = over.store || fakeStore({ settings: LIVE, enrolled: [T1, T2], reports: { [T1]: lows(4), [T2]: lows(4) } });
    return { now: tickAt('2026-10-12', '03:10'), redis: fakeRedis(), store, sleep: jest.fn(async () => {}), batchSize: 500, pauseMs: 0, ...over, store };
  };

  test('tde_live not on: off, nothing read, nothing written', async () => {
    const d = deps({ store: fakeStore({ settings: {}, enrolled: [T1] }) });
    expect(await svc.run(d)).toMatchObject({ outcome: 'off', reason: 'no_live' });
    expect(d.store.reads.enrolled).toBe(0);
    const off = deps({ store: fakeStore({ settings: { tde_live: { on: false } }, enrolled: [T1] }) });
    expect(await svc.run(off)).toMatchObject({ outcome: 'off' });
  });

  test('outside the 03:00 PKT window: not_due', async () => {
    expect(await svc.run(deps({ now: tickAt('2026-10-12', '12:00') }))).toMatchObject({ outcome: 'not_due' });
    expect(await svc.run(deps({ now: tickAt('2026-10-12', '02:59') }))).toMatchObject({ outcome: 'not_due' });
    expect(await svc.run(deps({ now: tickAt('2026-10-12', '04:29') }))).toMatchObject({ outcome: 'ran' });
    expect(await svc.run(deps({ now: tickAt('2026-10-12', '04:30') }))).toMatchObject({ outcome: 'not_due' });
  });

  test('the time is a config row (tick.time_pkt): 05:00 moves the window', async () => {
    const store = fakeStore({ settings: LIVE, enrolled: [T1], config: { ...cfg, engine_rules: cfg.engine_rules.concat([{ rule_key: 'tick.time_pkt', value: '05:00' }]) } });
    expect(await svc.run(deps({ store, now: tickAt('2026-10-12', '03:10') }))).toMatchObject({ outcome: 'not_due' });
    expect(await svc.run(deps({ store, now: tickAt('2026-10-12', '05:10') }))).toMatchObject({ outcome: 'ran' });
  });

  test('a run ticks every enrolled teacher, marks the date, logs tde_tick.run.ran with counts only', async () => {
    const d = deps();
    const out = await svc.run(d);
    expect(out).toMatchObject({ outcome: 'ran', teachers: 2, failed: 0 });
    expect(d.store.db.snapshots.size).toBe(2);
    expect(d.redis.m.get(svc.runMarkerKey('2026-10-12'))).toBeTruthy();
    const call = mockLogEvent.mock.calls.find((c) => c[0] === 'tde_tick.run.ran');
    expect(call).toBeTruthy();
    expect(JSON.stringify(call[1])).not.toMatch(new RegExp(`${T1}|${T2}`));
  });

  test('the same Pakistan date twice: the second is done_already', async () => {
    const d = deps();
    await svc.run(d);
    d.redis.m.delete(svc.TICK_KEY); // the claim lapses after ~an hour: the next hourly tick is the owner again
    expect(await svc.run({ ...d, now: tickAt('2026-10-12', '04:10') })).toMatchObject({ outcome: 'done_already' });
  });

  test('another worker holds the claim: skipped', async () => {
    const d = deps();
    await d.redis.setNX(svc.TICK_KEY, 'someone-else');
    expect(await svc.run(d)).toMatchObject({ outcome: 'skipped', reason: 'other' });
  });

  test('tde_act off or absent: every teacher is dry; on with a teacher list: only those act', async () => {
    const off = deps();
    await svc.run(off);
    expect(off.store.db.focus.size).toBe(0);
    for (const e of off.store.db.events.values()) expect(e.dry_run).toBe(true);

    const some = deps({ store: fakeStore({ settings: { ...LIVE, tde_act: { on: true, teachers: [T1] } }, enrolled: [T1, T2], reports: { [T1]: lows(4), [T2]: lows(4) } }) });
    const out = await svc.run(some);
    expect(out.acted).toBe(1);
    expect([...some.store.db.focus.values()].map((f) => f.teacher_id)).toEqual([T1]);
    const byTeacher = (t) => [...some.store.db.events.values()].filter((e) => e.teacher_id === t);
    expect(byTeacher(T1).every((e) => e.dry_run === false)).toBe(true);
    expect(byTeacher(T2).length).toBeGreaterThan(0);
    expect(byTeacher(T2).every((e) => e.dry_run === true)).toBe(true);
  });

  test('one teacher failing does not stop the others; the date is NOT marked, so the next tick in the window retries', async () => {
    const store = fakeStore({ settings: LIVE, enrolled: [T1, T2], reports: { [T1]: lows(4), [T2]: lows(4) }, failFetchFor: [T1] });
    const d = deps({ store });
    const out = await svc.run(d);
    expect(out).toMatchObject({ outcome: 'partial', failed: 1, teachers: 2 });
    expect(store.db.snapshots.has(`${V}|${T2}|2026-10-12`)).toBe(true);
    expect(d.redis.m.get(svc.runMarkerKey('2026-10-12'))).toBeFalsy();
  });

  test('batches with a pause between them', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e'].map((x) => x.repeat(8) + '-1111-4111-8111-111111111111');
    const store = fakeStore({ settings: LIVE, enrolled: ids, reports: {} });
    const d = deps({ store, batchSize: 2, pauseMs: 7 });
    const out = await svc.run(d);
    expect(out).toMatchObject({ outcome: 'ran', batches: 3, teachers: 5 });
    expect(d.sleep).toHaveBeenCalledTimes(2);
    expect(d.sleep).toHaveBeenCalledWith(7);
  });

  test('an enrolment list that cannot be read: read_failed, nothing written', async () => {
    const store = fakeStore({ settings: LIVE });
    store.listEnrolled = async () => { throw new Error('boom'); };
    expect(await svc.run(deps({ store }))).toMatchObject({ outcome: 'read_failed' });
  });
});

describe('parseAct: the tde_act switch', () => {
  test('default off; on needs {"on": true}; a teacher list scopes it', () => {
    expect(svc.parseAct(null).on).toBe(false);
    expect(svc.parseAct({ on: false, teachers: [T1] }).on).toBe(false);
    expect(svc.parseAct('{"on": true}').on).toBe(true);
    expect(svc.parseAct({ on: 'true' }).on).toBe(false); // only a real true turns it on
    const scoped = svc.parseAct({ on: true, teachers: [T1.toUpperCase()] });
    expect(scoped.actsFor(T1)).toBe(true);
    expect(scoped.actsFor(T2)).toBe(false);
    expect(svc.parseAct({ on: true }).actsFor(T2)).toBe(true); // no list = every enrolled teacher
    expect(svc.parseAct({ on: true, teachers: [] }).actsFor(T1)).toBe(false); // an empty list = nobody
    expect(svc.parseAct(undefined).actsFor(T1)).toBe(false);
  });
});
