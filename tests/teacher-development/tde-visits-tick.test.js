'use strict';
// queue #490 — the nightly tick also decides needs_visit + reason per teacher and keeps the visit ledger. Red first.
// Dark by default (tde_visits off = nothing written, nothing extra read); scoped by the switch's teacher list; idempotent; closes on a HITL.
const mockLogEvent = jest.fn();
jest.mock('../../bot/shared/utils/structured-logger', () => ({
  logEvent: (...a) => mockLogEvent(...a),
  generateCorrelationId: () => 'corr-1',
  runWithCorrelation: (_id, fn) => fn(),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));

const svc = require('../../bot/shared/services/teacher-development/tde-tick.service');
const { cfg, rep, LOW } = require('./helpers');
const { fakeStore, fakeRedis } = require('./tick-fakes');

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const V = cfg.version;
const tickAt = (date, hhmm = '03:00') => new Date(`${date}T${hhmm}:00+05:00`);
const lows = (n) => Array.from({ length: n }, (_, i) => rep(i * 2, { E: LOW }, { id: `s-${i}` }));
const LIVE = { tde_live: { on: true, config_version: V } };
const ON = { tde_visits: { on: true } };
const night = (store, date, over = {}) => svc.tickTeacher({ store, config: cfg, version: V, teacherId: T1, now: tickAt(date), act: false, runId: `run-${date}`, historySince: '2026-01-01', visits: require('../../bot/shared/services/teacher-development/visit-switch').parseVisits(store.__settings.tde_visits), ...over });
const rows = (store) => [...store.db.visits.values()];
const withSettings = (opts) => { const s = fakeStore(opts); s.__settings = opts.settings || {}; return s; };

beforeEach(() => mockLogEvent.mockClear());

describe('tickTeacher: the visit ledger', () => {
  test('switch off (the default): no ledger row, and the HITL history is not even read', async () => {
    const store = withSettings({ reports: { [T1]: lows(4) } });
    await night(store, '2026-10-12');
    expect(rows(store)).toHaveLength(0);
    expect(store.reads.hitl).toBe(0);
  });

  test('switch on: a teacher who needs a visit gets one open row with who, why, due', async () => {
    const store = withSettings({ settings: ON, reports: { [T1]: lows(4) } });
    const out = await night(store, '2026-10-12');
    expect(rows(store)).toHaveLength(1);
    const r = rows(store)[0];
    expect(r).toMatchObject({ config_version: V, teacher_id: T1, status: 'open', opened_on: '2026-10-12' });
    expect(r.reasons.map((x) => x.code)).toEqual(expect.arrayContaining(['new_focus', 'no_hitl']));
    expect(r.primary_reason).toBe('new_focus');
    expect(r.due_on).toBe('2026-10-19');
    expect(out.visit).toMatchObject({ opened: 1 });
  });

  test('the ledger does not depend on tde_act: a dry teacher (act off) still gets her row; tde_focus stays unwritten', async () => {
    const store = withSettings({ settings: ON, reports: { [T1]: lows(4) } });
    await night(store, '2026-10-12', { act: false });
    expect(rows(store)).toHaveLength(1);
    expect(store.db.focus.size).toBe(0);
  });

  test('a teacher outside the switch\'s list gets nothing', async () => {
    const store = withSettings({ settings: { tde_visits: { on: true, teachers: [T2] } }, reports: { [T1]: lows(4) } });
    await night(store, '2026-10-12');
    expect(rows(store)).toHaveLength(0);
    expect(store.reads.hitl).toBe(0);
  });

  test('re-running the same night changes nothing (idempotent)', async () => {
    const store = withSettings({ settings: ON, reports: { [T1]: lows(4) } });
    await night(store, '2026-10-12');
    const first = JSON.stringify(rows(store));
    await night(store, '2026-10-12');
    expect(JSON.stringify(rows(store))).toBe(first);
  });

  test('a later night adds a new reason to the SAME open row (no second row)', async () => {
    const store = withSettings({ settings: ON, reports: { [T1]: lows(3) } });
    await night(store, '2026-10-06');
    await night(store, '2026-11-10'); // stuck: escalate_coach fires with no new report
    expect(rows(store)).toHaveLength(1);
    const r = rows(store)[0];
    expect(r.reasons.map((x) => x.code)).toContain('escalate_coach');
    expect(r.primary_reason).toBe('escalate_coach');
    expect(r.opened_on).toBe('2026-10-06');
    expect(r.last_seen_on).toBe('2026-11-10');
  });

  test('a HITL observation after the row was opened closes it', async () => {
    const hitl = { [T1]: [] };
    const store = withSettings({ settings: ON, reports: { [T1]: lows(4) }, hitl });
    await night(store, '2026-10-12');
    expect(rows(store)[0].status).toBe('open');
    hitl[T1].push({ at: '2026-10-14T06:00:00Z', session_id: 'sess-1' });
    const out = await night(store, '2026-10-15');
    const r = rows(store).find((x) => x.opened_on === '2026-10-12');
    expect(r).toMatchObject({ status: 'done', closed_by_session_id: 'sess-1' });
    expect(out.visit).toMatchObject({ closed: 1 });
    expect(rows(store).filter((x) => x.status === 'open')).toHaveLength(0); // the visit answered no_hitl and new_focus; nothing new tonight
  });

  test('a teacher who needs nothing gets no row (a recent HITL, no event tonight)', async () => {
    const store = withSettings({ settings: ON, reports: { [T1]: [] }, hitl: { [T1]: [{ at: '2026-10-11T06:00:00Z', session_id: 's' }] } });
    await night(store, '2026-10-12');
    expect(rows(store)).toHaveLength(0);
  });
});

describe('run: the nightly job and the ledger', () => {
  const deps = (settings, extra = {}) => {
    const store = withSettings({ settings: { ...LIVE, ...settings }, enrolled: [T1, T2], reports: { [T1]: lows(4), [T2]: lows(4) }, ...extra });
    return { now: tickAt('2026-10-12', '03:10'), redis: fakeRedis(), store, sleep: async () => {}, batchSize: 500, pauseMs: 0, notify: jest.fn(async () => ({ outcome: 'no_template' })), ...extra.deps };
  };

  test('off: the run writes no ledger rows and the summary counts none', async () => {
    const d = deps({});
    const out = await svc.run(d);
    expect(out.outcome).toBe('ran');
    expect(rows(d.store)).toHaveLength(0);
    expect(out.visits).toEqual({ opened: 0, closed: 0 });
  });

  test('on for one teacher only: that teacher alone gets a row, the summary counts it, the log line carries counts and no user id', async () => {
    const d = deps({ tde_visits: { on: true, teachers: [T1] } });
    const out = await svc.run(d);
    expect(rows(d.store).map((r) => r.teacher_id)).toEqual([T1]);
    expect(out.visits).toEqual({ opened: 1, closed: 0 });
    const logged = JSON.stringify(mockLogEvent.mock.calls);
    expect(logged).toContain('tde_tick.run.ran');
    expect(logged).not.toContain(T1);
  });

  test('the dark coach notice step runs only while the ledger is on, and its outcome is reported (no_template: nothing sent)', async () => {
    const off = deps({});
    await svc.run(off);
    expect(off.notify).not.toHaveBeenCalled();
    const on = deps({ tde_visits: { on: true, teachers: [T1] } });
    const out = await svc.run(on);
    expect(on.notify).toHaveBeenCalledTimes(1);
    expect(out.notice).toBe('no_template');
  });

  test('a notice step that throws does not fail the tick or its marker', async () => {
    const d = deps({ tde_visits: { on: true, teachers: [T1] } }, { deps: { notify: async () => { throw new Error('meta down'); } } });
    const out = await svc.run(d);
    expect(out.outcome).toBe('ran');
    expect(await d.redis.get('tde_tick:v1:run:2026-10-12')).toBeTruthy();
  });

  test('the tde_visits switch cannot be read: the tick still runs, the ledger stays off', async () => {
    const d = deps({ tde_visits: { on: true } });
    const real = d.store.getSetting;
    d.store.getSetting = async (k) => { if (k === 'tde_visits') throw new Error('boom'); return real(k); };
    const out = await svc.run(d);
    expect(out.outcome).toBe('ran');
    expect(rows(d.store)).toHaveLength(0);
  });
});
