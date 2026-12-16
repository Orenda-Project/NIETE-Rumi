/**
 * bd-ehz254.42 — observe sends lost for good to a WhatsApp (Meta) outage. Red first.
 *
 * 14 Dec 2026, 04:00–08:10Z, Meta answered 131000 (HTTP 500) and then #2 "Service temporarily unavailable"
 * (is_transient: true). Outside the teacher_nudges sweeper nothing tried again:
 *   - observe-teacher-notice "send rejected" x8: the teacher never heard her visit was booked;
 *   - coach_report_whatsapp "Meta refused the report link — not retried" x3: the claim stayed, so never again.
 * Both are safe to repeat later (a notice about a visit that has not changed; one link to one report), so each now
 * gets later tries 10, 30 and 90 minutes on (send-retry.LATER_MIN, about two hours in all), and only for a send that
 * never connected or an outage answer. A plain refusal is not retried. A visit moved or cancelled meanwhile is not
 * announced with the old details. Kill switches: NUDGE_META_RETRY=off / NUDGE_NET_RETRY=off.
 */

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';

const { tableDouble } = require('../helpers/table-double');

const metaError = (status, error) => Object.assign(new Error(`Request failed with status code ${status}`),
  { response: { status, data: { error } } });
const outage500 = () => metaError(500, { message: 'Something went wrong', code: 131000 });
const transient = () => metaError(400, { message: 'Service temporarily unavailable', code: 2, is_transient: true });
const refused = () => metaError(400, { message: 'Invalid parameter', code: 100 });
const MIN = 60 * 1000;

/** A WhatsApp sender stub: each call fails with the next maker (reported through opts.onError), then succeeds. */
function failThen(fn, optsAt, ...makers) {
  let i = 0;
  return jest.fn(async (...args) => {
    const make = makers[i++];
    if (!make) return true;
    const opts = args[optsAt];
    if (opts && typeof opts.onError === 'function') opts.onError(make());
    return false;
  });
}

afterEach(() => {
  jest.useRealTimers();
  delete process.env.NUDGE_META_RETRY;
  delete process.env.NUDGE_NET_RETRY;
});

/* ── WhatsApp service: the two senders these paths use hand the failure to `onError` ──────────────────────────── */

describe('WhatsAppService: sendTemplate and sendCtaUrl report the failure to onError', () => {
  let axios;
  let WA;
  beforeEach(() => {
    jest.resetModules();
    jest.doMock('axios', () => ({ post: jest.fn() }));
    axios = require('axios');
    WA = require('../../shared/services/whatsapp.service');
  });
  afterEach(() => jest.dontMock('axios'));

  test('sendTemplate: the error goes to onError, the return stays false', async () => {
    const err = outage500();
    axios.post.mockRejectedValue(err);
    const onError = jest.fn();
    expect(await WA.sendTemplate('920000000001', 'observation_visit_scheduled', 'en_US', [], { onError })).toBe(false);
    expect(onError).toHaveBeenCalledWith(err);
  });

  test('sendCtaUrl: the error goes to onError, the return stays false', async () => {
    const err = transient();
    axios.post.mockRejectedValue(err);
    const onError = jest.fn();
    const ok = await WA.sendCtaUrl('920000000001', { body: 'b', buttonText: 'Open', url: 'https://x.example/t/a' }, { onError });
    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledWith(err);
  });
});

/* ── the teacher's visit notice ───────────────────────────────────────────────────────────────────────────────── */

describe('the teacher\'s visit notice during a Meta outage', () => {
  let schedules;
  let wa;
  let Notice;

  const visit = (over = {}) => ({
    id: 'sch-1', leader_user_id: 'coach-1', teacher_ext_id: '923001234567', teacher_name: 'Ayesha Khan',
    school_name: 'IMSG I-8/1', scheduled_for: '2026-12-18', scheduled_slot: '09:30', status: 'upcoming', ...over,
  });

  function load(sendTemplate) {
    jest.resetModules();
    jest.useFakeTimers();
    process.env.OBSERVE_TEACHER_NOTIFY_ENABLED = 'true';
    wa = { sendTemplate };
    jest.doMock('../../shared/services/whatsapp.service', () => wa);
    jest.doMock('../../shared/services/observe/observe-framework', () => ({ getObservePack: () => ({ key: 'fico' }) }));
    const people = { '923001234567': { name: 'Ayesha Khan', preferred_language: 'en' } };
    jest.doMock('../../shared/config/supabase', () => ({
      from: jest.fn((table) => {
        const f = {};
        const chain = {
          select: () => chain,
          eq: (c, v) => { f[c] = v; return chain; },
          maybeSingle: async () => {
            if (table === 'observation_schedules') return { data: schedules[f.id] || null, error: null };
            if (f.phone_number !== undefined) return { data: people[f.phone_number] || null, error: null };
            return { data: f.id === 'coach-1' ? { name: 'Sana Iqbal' } : null, error: null };
          },
        };
        return chain;
      }),
    }));
    Notice = require('../../shared/services/observe/observe-teacher-notice.service');
  }
  const after = (mins) => jest.advanceTimersByTimeAsync(mins * MIN);

  beforeEach(() => { schedules = { 'sch-1': visit() }; });
  afterAll(() => { delete process.env.OBSERVE_TEACHER_NOTIFY_ENABLED; });

  test.each([['131000 / 500', outage500], ['#2 is_transient', transient]])(
    '%s → still false now, tried again 10 minutes later, and it goes', async (_, make) => {
      load(failThen('sendTemplate', 4, make));
      expect(await Notice.notifyTeacher('scheduled', schedules['sch-1'])).toBe(false);
      expect(wa.sendTemplate).toHaveBeenCalledTimes(1);
      await after(9);
      expect(wa.sendTemplate).toHaveBeenCalledTimes(1);
      await after(1);
      expect(wa.sendTemplate).toHaveBeenCalledTimes(2);
      expect(wa.sendTemplate.mock.calls[1].slice(0, 4)).toEqual(wa.sendTemplate.mock.calls[0].slice(0, 4));
      await after(200);
      expect(wa.sendTemplate).toHaveBeenCalledTimes(2);
    });

  test('outage on every try → 10, 30 and 90 minutes on, then no more (bounded)', async () => {
    load(failThen('sendTemplate', 4, outage500, outage500, outage500, outage500, outage500));
    await Notice.notifyTeacher('scheduled', schedules['sch-1']);
    await after(10);
    expect(wa.sendTemplate).toHaveBeenCalledTimes(2);
    await after(30);
    expect(wa.sendTemplate).toHaveBeenCalledTimes(3);
    await after(90);
    expect(wa.sendTemplate).toHaveBeenCalledTimes(4);
    await after(600);
    expect(wa.sendTemplate).toHaveBeenCalledTimes(4);
  });

  test('the visit moved meanwhile → the old notice is not sent again', async () => {
    load(failThen('sendTemplate', 4, outage500));
    await Notice.notifyTeacher('scheduled', schedules['sch-1']);
    schedules['sch-1'] = visit({ scheduled_for: '2026-12-19' });
    await after(10);
    expect(wa.sendTemplate).toHaveBeenCalledTimes(1);
  });

  test('the visit was cancelled meanwhile → the booking notice is not sent again', async () => {
    load(failThen('sendTemplate', 4, outage500));
    await Notice.notifyTeacher('scheduled', schedules['sch-1']);
    schedules['sch-1'] = visit({ status: 'cancelled' });
    await after(10);
    expect(wa.sendTemplate).toHaveBeenCalledTimes(1);
  });

  test('a cancel notice is retried while the visit stays cancelled', async () => {
    schedules = { 'sch-1': visit({ status: 'cancelled' }) };
    load(failThen('sendTemplate', 4, outage500));
    await Notice.notifyTeacher('cancelled', schedules['sch-1']);
    await after(10);
    expect(wa.sendTemplate).toHaveBeenCalledTimes(2);
  });

  test('a plain refusal → not retried, as before', async () => {
    load(failThen('sendTemplate', 4, refused));
    await Notice.notifyTeacher('scheduled', schedules['sch-1']);
    await after(200);
    expect(wa.sendTemplate).toHaveBeenCalledTimes(1);
  });

  test('kill switch NUDGE_META_RETRY=off → not retried', async () => {
    process.env.NUDGE_META_RETRY = 'off';
    load(failThen('sendTemplate', 4, outage500));
    await Notice.notifyTeacher('scheduled', schedules['sch-1']);
    await after(200);
    expect(wa.sendTemplate).toHaveBeenCalledTimes(1);
  });
});

/* ── the coach's report link (the sweep) ──────────────────────────────────────────────────────────────────────── */

describe('the coach report link sweep during a Meta outage', () => {
  const COACH = '11111111-1111-4111-8111-111111111111';
  const ID = '33333333-3333-4333-8333-333333333333';
  const NOW = Date.parse('2026-12-14T05:00:00Z');
  let db;
  let wa;
  let S;

  function load(sendCtaUrl) {
    jest.resetModules();
    jest.doMock('../../shared/config/supabase', () => db);
    wa = { sendCtaUrl, sendTemplate: jest.fn(async () => true), sendMessage: jest.fn(async () => true) };
    jest.doMock('../../shared/services/whatsapp.service', () => wa);
    S = require('../../shared/services/observe/coach-report-whatsapp.service');
  }
  const sweep = (mins = 0) => S.runSweep({ now: NOW + mins * MIN, windowOpen: async () => true });
  const row = () => db.tables.coaching_sessions[0];

  beforeEach(() => {
    process.env.WEB_TRAINING_TOKEN_SECRET = 'test-secret';
    process.env.PORTAL_URL = 'https://portal-sandbox.example';
    db = tableDouble({
      app_settings: [{ key: 'coach_reports_app', value: [COACH] }],
      users: [{ id: COACH, phone_number: '920000000001', preferred_language: 'en' }],
      coaching_sessions: [{
        id: ID, observer_user_id: COACH, observation_type: 'leader_observation', debrief_status: 'done',
        created_at: new Date(NOW - 60 * MIN).toISOString(), coach_report_opened_at: null, coach_report_seen_at: null,
        coach_report_whatsapp_at: null, done_at: new Date(NOW - 11 * MIN).toISOString(), talk_audio_id: null,
        talk_r2_key: 'observer_debrief/x.webm',
      }],
    });
  });

  test('131000 / 500 → the claim is given back, nothing sent before 10 minutes, then the link goes', async () => {
    load(failThen('sendCtaUrl', 2, outage500));
    await sweep(0);
    expect(row().coach_report_whatsapp_at).toBeNull();
    await sweep(5);
    expect(wa.sendCtaUrl).toHaveBeenCalledTimes(1);
    await sweep(10);
    expect(wa.sendCtaUrl).toHaveBeenCalledTimes(2);
    expect(row().coach_report_whatsapp_at).toBeTruthy();
    await sweep(60);
    expect(wa.sendCtaUrl).toHaveBeenCalledTimes(2);
  });

  test('outage on every try → 3 later tries, then the claim stays and nothing more (bounded)', async () => {
    load(failThen('sendCtaUrl', 2, outage500, outage500, outage500, outage500, outage500));
    await sweep(0);
    await sweep(10);
    await sweep(40);
    await sweep(130);
    expect(wa.sendCtaUrl).toHaveBeenCalledTimes(4);
    expect(row().coach_report_whatsapp_at).toBeTruthy();
    await sweep(400);
    expect(wa.sendCtaUrl).toHaveBeenCalledTimes(4);
  });

  test('a plain refusal → the claim stays, not retried, as before', async () => {
    load(failThen('sendCtaUrl', 2, refused));
    await sweep(0);
    expect(row().coach_report_whatsapp_at).toBeTruthy();
    await sweep(10);
    expect(wa.sendCtaUrl).toHaveBeenCalledTimes(1);
  });

  test('kill switch NUDGE_META_RETRY=off → the claim stays, as before', async () => {
    process.env.NUDGE_META_RETRY = 'off';
    load(failThen('sendCtaUrl', 2, outage500));
    await sweep(0);
    expect(row().coach_report_whatsapp_at).toBeTruthy();
  });
});
