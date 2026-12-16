'use strict';
// queue #490 — the WhatsApp notice to a coach about a recommended visit. Built DARK: in-app only tonight. Nothing is sent unless tde_visit_notice is on
// AND names a template; no template has been submitted to Meta. Never throws, never sends twice (notified_at), never sends to a principal.
const mockLog = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLog(...a) }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn(), generateCorrelationId: () => 'c', runWithCorrelation: (_i, f) => f() }));

const notice = require('../../bot/shared/services/teacher-development/tde-visit-notice.service');

const COACH = '33333333-3333-4333-8333-333333333333';
const T1 = '11111111-1111-4111-8111-111111111111';
const ROW = { id: 'v1', teacher_id: T1, primary_reason: 'escalate_coach', due_on: '2026-12-20' };

function store(over = {}) {
  const s = {
    settings: { tde_visit_notice: { on: true, template: 'tde_visit_x', coaches: [COACH] }, tde_live: { on: true, config_version: 'live-1' }, ...(over.settings || {}) },
    reads: 0,
    marked: [],
    async getSetting(k) { s.reads += 1; return Object.prototype.hasOwnProperty.call(s.settings, k) ? s.settings[k] : null; },
    async listUnnoticed() { s.reads += 1; return over.rows || [ROW]; },
    async coachesOf() { return over.coaches || [{ id: COACH, name: 'Sana', phone: '923001234567', language: 'en' }]; },
    async teacherName() { return 'Hina Tariq'; },
    async markNotified(id, at) { s.marked.push([id, at]); },
  };
  return s;
}
const NOW = new Date('2026-12-17T05:00:00Z');

describe('dark by default', () => {
  test.each([[undefined], [{ on: false }], [{ on: false, template: 'tde_visit_x' }]])('switch %j: off, one read, no send', async (v) => {
    const s = store({ settings: { tde_visit_notice: v } });
    const send = jest.fn();
    expect(await notice.sendNotices({ store: s, send, now: NOW })).toMatchObject({ outcome: 'off', sent: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(s.reads).toBe(1);
  });

  test('on but no template named (none is submitted yet): nothing is sent, nothing is marked, and it says why', async () => {
    const s = store({ settings: { tde_visit_notice: { on: true } } });
    const send = jest.fn();
    expect(await notice.sendNotices({ store: s, send, now: NOW })).toMatchObject({ outcome: 'no_template', sent: 0 });
    expect(send).not.toHaveBeenCalled();
    expect(s.marked).toEqual([]);
  });
});

describe('on with a template', () => {
  test('one template message to the coach, in her language, with the teacher, the reason and the due day; the row is marked notified', async () => {
    const s = store();
    const send = jest.fn(async () => true);
    const out = await notice.sendNotices({ store: s, send, now: NOW });
    expect(out).toMatchObject({ outcome: 'ran', sent: 1, failed: 0 });
    const [phone, template, code, components] = send.mock.calls[0];
    expect(phone).toBe('923001234567');
    expect(template).toBe('tde_visit_x');
    expect(code).toBe('en_US');
    expect(components[0].parameters.map((p) => p.text)).toEqual(['Sana', 'Hina Tariq', 'Needs coach help', '20 Dec']);
    expect(s.marked).toEqual([['v1', NOW.toISOString()]]);
  });

  test('a coach the switch does not list gets nothing, and the row stays unmarked', async () => {
    const s = store({ settings: { tde_visit_notice: { on: true, template: 'tde_visit_x', coaches: ['someone-else'] } } });
    const send = jest.fn();
    const out = await notice.sendNotices({ store: s, send, now: NOW });
    expect(send).not.toHaveBeenCalled();
    expect(out.sent).toBe(0);
    expect(s.marked).toEqual([]);
  });

  test('a rejected send is counted, the row is NOT marked (the next run may try again), and nothing throws', async () => {
    const s = store();
    const out = await notice.sendNotices({ store: s, send: async () => false, now: NOW });
    expect(out).toMatchObject({ sent: 0, failed: 1 });
    expect(s.marked).toEqual([]);
  });

  test('a send that throws is a failure, not a crash', async () => {
    const out = await notice.sendNotices({ store: store(), send: async () => { throw new Error('meta'); }, now: NOW });
    expect(out).toMatchObject({ outcome: 'ran', failed: 1 });
  });

  test('a coach with no phone is skipped', async () => {
    const s = store({ coaches: [{ id: COACH, name: 'Sana', phone: null, language: 'en' }] });
    const send = jest.fn();
    await notice.sendNotices({ store: s, send, now: NOW });
    expect(send).not.toHaveBeenCalled();
  });

  test('Urdu for a coach who reads Urdu', async () => {
    const s = store({ coaches: [{ id: COACH, name: 'Sana', phone: '923001234567', language: 'ur' }] });
    const send = jest.fn(async () => true);
    await notice.sendNotices({ store: s, send, now: NOW });
    expect(send.mock.calls[0][2]).toBe('ur');
    expect(send.mock.calls[0][3][0].parameters[2].text).toMatch(/[؀-ۿ]/);
  });

  test('the per-run cap holds', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ ...ROW, id: `v${i}` }));
    const s = store({ rows });
    const send = jest.fn(async () => true);
    const out = await notice.sendNotices({ store: s, send, now: NOW, limit: 2 });
    expect(out.sent).toBeLessThanOrEqual(2);
  });

  test('a store that cannot be read ends quietly', async () => {
    const s = store();
    s.listUnnoticed = async () => { throw new Error('db'); };
    expect(await notice.sendNotices({ store: s, send: jest.fn(), now: NOW })).toMatchObject({ outcome: 'error' });
  });
});
