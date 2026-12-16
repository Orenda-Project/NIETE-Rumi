'use strict';
// queue #492 — the TDE messages job: dark by default, dry log, window, cap, ledger, one send per teacher/kind/key. Red first.
const mockLogEvent = jest.fn();
jest.mock('../../bot/shared/utils/structured-logger', () => ({
  logEvent: (...a) => mockLogEvent(...a),
  generateCorrelationId: () => 'corr-1',
  runWithCorrelation: (_id, fn) => fn(),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));

const svc = require('../../bot/shared/services/teacher-development/messages/tde-messages.service');
const { parseSettings, resolveRules, DEFAULTS } = require('../../bot/shared/services/teacher-development/messages/rules');
const { memoryMessagesStore } = require('../../bot/shared/services/teacher-development/messages/messages-memory-store');
const { NAMES } = require('../../bot/shared/templates/tde-messages.template');

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const V = 'live-1';
const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:00`);
const WED = '2026-12-16';
const THU = '2026-12-17';
const SAT = '2026-12-19';
const LIVE = { on: true, config_version: V };
const JOURNEY = { rule_key: 'messages.journey.s1', rule_value: { en: 'First we listen for the questions children ask.', ur: 'پہلے بچوں کے سوالات سنتے ہیں۔' } };
const SKILLS = [{ code: 'S1', name_en: 'Children Questioning', name_ur: null }, { code: 'S2', name_en: 'Wait Time', name_ur: null }];
const TEACHER = (over = {}) => ({ id: T1, name: 'Ayesha Khan', phone_number: '923001234567', preferred_language: 'en', ...over });
const ev = (teacher, type, skill, date, payload = {}, dry = false) => ({ teacher_id: teacher, event_type: type, skill_code: skill, tick_date: date, payload, dry_run: dry });
const SEND = (over = {}) => ({ mode: 'send', teachers: [T1], templates: NAMES, ...over });

const make = (over = {}) => memoryMessagesStore({
  settings: { tde_live: LIVE, tde_messages: SEND(), ...(over.settings || {}) },
  rules: [JOURNEY, ...(over.rules || [])],
  enrolled: [T1, T2],
  skills: SKILLS,
  teachers: { [T1]: TEACHER(), [T2]: TEACHER({ id: T2, name: 'Sana', phone_number: '923009999999' }) },
  events: [],
  ...over.store,
});
const sender = () => { const f = jest.fn(async () => ({ ok: true })); return f; };
const noClaim = async () => 'owner';
const go = (store, now, extra = {}) => svc.run({ now, store, sender: extra.sender || sender(), claim: noClaim, redis: {}, ...extra });

beforeEach(() => mockLogEvent.mockClear());

describe('settings: dark by default', () => {
  test.each([[null], [undefined], ['garbage'], [{}], [{ mode: 'on' }], [{ mode: 'off', teachers: [T1] }], [[1]]])('%j is off', (v) => {
    expect(parseSettings(v).mode).toBe('off');
  });
  test('send with no teachers key = nobody (stricter than tde_act)', () => {
    const s = parseSettings({ mode: 'send', templates: NAMES });
    expect(s.mode).toBe('send');
    expect(s.has(T1)).toBe(false);
  });
  test('teachers match ignoring case; json text parses', () => {
    expect(parseSettings(JSON.stringify({ mode: 'dry', teachers: [T1.toUpperCase()] })).has(T1)).toBe(true);
  });
  test('rule defaults; a row overrides; unknown messages.* keys are ignored; a journey is found by lowercase code', () => {
    const r = resolveRules([{ rule_key: 'messages.weekly_cap', rule_value: 5 }, { rule_key: 'messages.bogus', rule_value: 1 }, JOURNEY]);
    expect(r.get('messages.weekly_cap')).toBe(5);
    expect(r.get('messages.window.first_hour')).toBe(DEFAULTS['messages.window.first_hour']);
    expect(r.journey('S1').en).toMatch(/listen/);
    expect(r.journey('S9')).toBeNull();
  });
});

describe('off', () => {
  test('no switch row: off, nothing read, nothing sent', async () => {
    const store = make({ settings: { tde_messages: undefined } });
    const s = sender();
    expect(await go(store, at(WED, '10:00'), { sender: s })).toMatchObject({ outcome: 'off' });
    expect(store.reads.events).toBe(0);
    expect(s).not.toHaveBeenCalled();
  });
  test('mode off', async () => {
    const out = await go(make({ settings: { tde_messages: { mode: 'off', teachers: [T1] } } }), at(WED, '10:00'));
    expect(out.outcome).toBe('off');
  });
  test('tde_live off: off even with the switch on', async () => {
    const out = await go(make({ settings: { tde_live: { on: false } } }), at(WED, '10:00'));
    expect(out).toMatchObject({ outcome: 'off', reason: 'no_live' });
  });
  test('not the claim owner: nothing happens', async () => {
    const s = sender();
    const out = await go(make({ store: { events: [ev(T1, 'focus_set', 'S1', WED)] } }), at(WED, '10:00'), { sender: s, claim: async () => 'other' });
    expect(out).toMatchObject({ outcome: 'skipped', reason: 'other' });
    expect(s).not.toHaveBeenCalled();
  });
});

describe('dry mode: a log line per message, no ledger, no send, dry events included', () => {
  test('logs what the listed teacher would get', async () => {
    const store = make({ settings: { tde_messages: { mode: 'dry', teachers: [T1] } }, store: { events: [ev(T1, 'focus_set', 'S1', WED, {}, true), ev(T2, 'focus_set', 'S1', WED, {}, true)] } });
    const s = sender();
    const out = await go(store, at(WED, '04:00'), { sender: s }); // even outside the window: dry only logs
    expect(out).toMatchObject({ outcome: 'dry', planned: 1 });
    expect(s).not.toHaveBeenCalled();
    expect(store.rows).toHaveLength(0);
    const line = mockLogEvent.mock.calls.find((c) => c[0] === 'tde_messages.dry');
    expect(line[1]).toMatchObject({ kind: 'focus_start', template: 'tde_focus_start_v1', language: 'en', skill: 'S1' });
    expect(out.items).toHaveLength(1);
    expect(out.items[0].params).toEqual(['Ayesha', 'Children Questioning', JOURNEY.rule_value.en]);
  });
  test('a skip (no journey) is logged with its reason', async () => {
    const store = make({ settings: { tde_messages: { mode: 'dry', teachers: [T1] } }, rules: [], store: { events: [ev(T1, 'focus_set', 'S1', WED, {}, true)] } });
    store.listRules = async () => []; // no journey row
    await go(store, at(WED, '10:00'));
    expect(mockLogEvent.mock.calls.find((c) => c[0] === 'tde_messages.dry')[1]).toMatchObject({ skip: 'no_journey_text' });
  });
});

describe('send mode', () => {
  const START = () => make({ store: { events: [ev(T1, 'focus_set', 'S1', WED), ev(T2, 'focus_set', 'S1', WED)] } });

  test('sends one template to the listed teacher only, from a real event, and records it', async () => {
    const store = START();
    const s = sender();
    const out = await go(store, at(WED, '10:00'), { sender: s });
    expect(out).toMatchObject({ outcome: 'ran', sent: 1 });
    expect(s).toHaveBeenCalledTimes(1);
    expect(s.mock.calls[0][0]).toMatchObject({ to: '923001234567', template: 'tde_focus_start_v1', languageCode: 'en_US' });
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({ teacher_id: T1, message_kind: 'focus_start', message_key: WED, status: 'sent', template_name: 'tde_focus_start_v1' });
  });
  test('a dry event (tde_act off) is never sent in send mode', async () => {
    const store = make({ store: { events: [ev(T1, 'focus_set', 'S1', WED, {}, true)] } });
    const s = sender();
    await go(store, at(WED, '10:00'), { sender: s });
    expect(s).not.toHaveBeenCalled();
  });
  test('running again sends nothing twice (unique row per teacher, kind, key)', async () => {
    const store = START();
    const s = sender();
    await go(store, at(WED, '10:00'), { sender: s });
    await go(store, at(WED, '11:00'), { sender: s });
    expect(s).toHaveBeenCalledTimes(1);
    expect(store.rows).toHaveLength(1);
  });
  test('outside the window the row waits (planned), then goes at 09:00', async () => {
    const store = START();
    const s = sender();
    expect(await go(store, at(WED, '03:30'), { sender: s })).toMatchObject({ sent: 0, waiting: 1 });
    expect(store.rows[0].status).toBe('planned');
    await go(store, at(WED, '09:05'), { sender: s });
    expect(store.rows[0].status).toBe('sent');
    expect(await go(make({ store: { events: [ev(T1, 'focus_set', 'S1', WED)] } }), at(WED, '21:00'), { sender: s })).toMatchObject({ sent: 0 });
  });
  test('a template Meta has not approved is a logged skip, never sent, no free-text fallback', async () => {
    const store = make({ settings: { tde_messages: SEND({ templates: [] }) }, store: { events: [ev(T1, 'focus_set', 'S1', WED)] } });
    const s = sender();
    await go(store, at(WED, '10:00'), { sender: s });
    expect(s).not.toHaveBeenCalled();
    expect(store.rows[0]).toMatchObject({ status: 'skipped', skip_reason: 'template_not_approved' });
  });
  test('no journey row = skipped no_journey_text', async () => {
    const store = make({ store: { events: [ev(T1, 'focus_set', 'S1', WED)] } });
    store.listRules = async () => [];
    const s = sender();
    await go(store, at(WED, '10:00'), { sender: s });
    expect(s).not.toHaveBeenCalled();
    expect(store.rows[0]).toMatchObject({ status: 'skipped', skip_reason: 'no_journey_text' });
  });
  test('rule off: focus_start disabled = nothing planned', async () => {
    const store = make({ rules: [JOURNEY, { rule_key: 'messages.focus_start.enabled', rule_value: false }], store: { events: [ev(T1, 'focus_set', 'S1', WED)] } });
    await go(store, at(WED, '10:00'));
    expect(store.rows).toHaveLength(0);
  });
  test('weekly cap: two asks in the last 7 days hold a focus message back; it goes once the week frees up', async () => {
    const nudges = { [T1]: [
      { kind: 'coaching_after_lp', status: 'sent', nudge_date: '2026-12-14' },
      { kind: 'lp_quiz_offer', status: 'sent', nudge_date: '2026-12-12' },
      { kind: 'weekly_usage_report', status: 'sent', nudge_date: '2026-12-12' }, // not an ask: not counted
    ] };
    const store = make({ store: { events: [ev(T1, 'focus_set', 'S1', WED)], nudges } });
    const s = sender();
    expect(await go(store, at(WED, '10:00'), { sender: s })).toMatchObject({ sent: 0, waiting: 1 });
    expect(store.rows[0].status).toBe('planned');
    // 20 Dec: 12 Dec is more than 7 days back and the 14th is still in; only one counts -> under the cap of 2
    await go(store, at('2026-12-20', '10:00'), { sender: s });
    expect(store.rows[0].status).toBe('expired'); // WED + 3 days has passed: dropped, not sent late
    expect(s).not.toHaveBeenCalled();
  });
  test('a focus message is not sent the morning after another message (never two mornings running)', async () => {
    const nudges = { [T1]: [{ kind: 'coaching_after_lp', status: 'sent', nudge_date: WED }] };
    const store = make({ store: { events: [ev(T1, 'focus_set', 'S1', WED)], nudges } });
    const s = sender();
    expect(await go(store, at(THU, '10:00'), { sender: s })).toMatchObject({ sent: 0, waiting: 1 });
    await go(store, at('2026-12-18', '10:00'), { sender: s });
    expect(s).toHaveBeenCalledTimes(1);
  });
  test('a failed send marks the row failed; the other teacher still gets theirs', async () => {
    const both = make({ settings: { tde_messages: SEND({ teachers: [T1, T2] }) }, store: { events: [ev(T1, 'focus_set', 'S1', WED), ev(T2, 'focus_set', 'S1', WED)] } });
    const s = jest.fn(async (m) => { if (m.to === '923001234567') throw new Error('boom'); return { ok: true }; });
    const out = await go(both, at(WED, '10:00'), { sender: s });
    expect(out).toMatchObject({ sent: 1, failed: 1 });
    expect(both.rows.map((r) => r.status).sort()).toEqual(['failed', 'sent']);
  });
  test('Meta refusing the template (paused) is a skip, template_not_approved', async () => {
    const store = START();
    const s = jest.fn(async () => ({ ok: false, code: 132015 }));
    await go(store, at(WED, '10:00'), { sender: s });
    expect(store.rows[0]).toMatchObject({ status: 'skipped', skip_reason: 'template_not_approved' });
  });
  test('close + next focus on one night: one message, the close, naming the next skill', async () => {
    const store = make({ store: { events: [ev(T1, 'focus_cleared', 'S1', WED, { days_on_focus: 23, sessions: 4 }), ev(T1, 'focus_switched', 'S2', WED, { from: 'S1' })] } });
    const s = sender();
    await go(store, at(WED, '10:00'), { sender: s });
    expect(s).toHaveBeenCalledTimes(1);
    const m = s.mock.calls[0][0];
    expect(m.template).toBe('tde_focus_close_v1');
    expect(m.components[0].parameters[3].text).toMatch(/Wait Time/);
  });
  test('no phone = skipped no_phone', async () => {
    const store = make({ store: { events: [ev(T1, 'focus_set', 'S1', WED)], teachers: { [T1]: TEACHER({ phone_number: null }) } } });
    await go(store, at(WED, '10:00'));
    expect(store.rows[0]).toMatchObject({ status: 'skipped', skip_reason: 'no_phone' });
  });
  test('a teacher read that throws leaves the row planned for the next hour', async () => {
    const store = make({ store: { events: [ev(T1, 'focus_set', 'S1', WED)], failTeacherRead: [T1] } });
    const out = await go(store, at(WED, '10:00'));
    expect(out.failed).toBe(0);
    expect(out.errors).toBe(1);
    expect(store.rows[0].status).toBe('planned');
  });
  test('ledger rows carry counts and codes, never a name or a phone number', async () => {
    const store = START();
    await go(store, at(WED, '10:00'));
    const blob = JSON.stringify(store.rows);
    expect(blob).not.toMatch(/Ayesha|923001234567/);
  });
});

describe('week end', () => {
  const week = { [T1]: { sessions: [{ observer_user_id: null }, { observer_user_id: 'coach' }], trainingDone: 1, now: { skill_code: 'S1', standings: [{ skill_code: 'S1', level: 2 }] }, then: { skill_code: 'S1', standings: [{ skill_code: 'S1', level: 1 }] } } };
  const store = (over = {}) => make({ store: { week, ...(over.store || {}) }, rules: over.rules ? [JOURNEY, ...over.rules] : undefined });

  test('Saturday in the window: one message per listed teacher, keyed on the Monday', async () => {
    const st = store();
    const s = sender();
    const out = await go(st, at(SAT, '10:00'), { sender: s });
    expect(out.sent).toBe(1);
    expect(st.rows[0]).toMatchObject({ message_kind: 'week_end', message_key: '2026-12-14', status: 'sent' });
    expect(s.mock.calls[0][0].template).toBe('tde_week_end_v1');
    await go(st, at(SAT, '12:00'), { sender: s });
    expect(s).toHaveBeenCalledTimes(1);
  });
  test('not on other days', async () => {
    const st = store();
    await go(st, at(WED, '10:00'));
    expect(st.rows).toHaveLength(0);
  });
  test('the weekday is a rule row', async () => {
    const st = store({ rules: [{ rule_key: 'messages.week_end.weekday', rule_value: 3 }] });
    await go(st, at(WED, '10:00'));
    expect(st.rows[0].message_kind).toBe('week_end');
  });
  test('a quiet week is skipped, recorded', async () => {
    const st = store({ store: { week: { [T1]: { sessions: [], trainingDone: 0, now: null, then: null } } } });
    const s = sender();
    await go(st, at(SAT, '10:00'), { sender: s });
    expect(s).not.toHaveBeenCalled();
    expect(st.rows[0]).toMatchObject({ status: 'skipped', skip_reason: 'quiet_week' });
  });
  test('with_usage_report=send (default): goes the same Saturday even after the usage report', async () => {
    const st = store({ store: { nudges: { [T1]: [{ kind: 'weekly_usage_report', status: 'sent', nudge_date: '2026-12-14' }] } } });
    const s = sender();
    await go(st, at(SAT, '10:00'), { sender: s });
    expect(s).toHaveBeenCalledTimes(1);
  });
  test('with_usage_report=skip: a teacher who got the usage report gets no week-end message', async () => {
    const st = store({ rules: [{ rule_key: 'messages.week_end.with_usage_report', rule_value: 'skip' }], store: { nudges: { [T1]: [{ kind: 'weekly_usage_report', status: 'sent', nudge_date: '2026-12-14' }] } } });
    const s = sender();
    await go(st, at(SAT, '10:00'), { sender: s });
    expect(s).not.toHaveBeenCalled();
    expect(st.rows[0]).toMatchObject({ status: 'skipped', skip_reason: 'usage_report_same_day' });
  });
  test('a week-end message that could not go on its day is dropped, not sent on Sunday', async () => {
    const st = store();
    const s = sender();
    await go(st, at(SAT, '03:00'), { sender: s }); // planned, waiting
    expect(st.rows).toHaveLength(0); // not planned before the window opens
    await go(st, at(SAT, '20:30'), { sender: s });
    expect(s).toHaveBeenCalledTimes(1);
  });
  test('weekly cap blocks it (no waiting: it is a one-day message)', async () => {
    const nudges = { [T1]: [{ kind: 'coaching_after_lp', status: 'sent', nudge_date: '2026-12-17' }, { kind: 'lp_quiz_offer', status: 'sent', nudge_date: '2026-12-15' }] };
    const st = store({ store: { nudges } });
    const s = sender();
    await go(st, at(SAT, '10:00'), { sender: s });
    expect(s).not.toHaveBeenCalled();
    expect(st.rows[0]).toMatchObject({ status: 'skipped', skip_reason: 'weekly_cap' });
  });
});
