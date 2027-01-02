/**
 * bd-ehz254.69 — one dead coaching session must not silence every later one.
 *
 * Prod, 2 Jan 2027: 25 teachers each have a coaching_sessions row that died in a processing status between
 * 15 Sep and 23 Nov (bd-0h9ira leaves rows older than 24 h alone on purpose). checkUserActivity counted that row
 * as "another active session" with no age limit, so the 10 later lessons of 6 of those teachers were skipped on
 * every sweep: no reminder after 2 h, no automatic report after 12 h.
 *
 * Contract under test:
 *   1. a sibling row untouched for more than 24 h does not block the reminder or the automatic report
 *   2. a sibling row touched in the last 24 h still does
 *   3. a session idle for more than 7 days is neither reminded nor completed: the backlog this bug left must
 *      not turn into weeks-late messages on the first sweep after the fix
 */

const HOUR = 3600 * 1000;
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();

const mockState = { sessions: [], updates: [] };

function mockMatches(row, filters) {
  return filters.every(([op, k, v]) => {
    if (op === 'eq') return row[k] === v;
    if (op === 'is') return (row[k] ?? null) === v;
    if (op === 'in') return v.includes(row[k]);
    if (op === 'gt') return row[k] > v;
    if (op === 'gte') return row[k] >= v;
    if (op === 'lt') return row[k] < v;
    throw new Error(`filter ${op} is not faked`);
  });
}

function mockBuilder(table) {
  const filters = []; let payload = null;
  const run = () => {
    if (table !== 'coaching_sessions') return [];
    const hit = mockState.sessions.filter((r) => mockMatches(r, filters));
    if (payload) hit.forEach((r) => { mockState.updates.push({ id: r.id, payload }); Object.assign(r, payload); });
    return hit;
  };
  const b = { select: () => b, order: () => b, limit: () => b, update: (p) => { payload = p; return b; } };
  for (const op of ['eq', 'is', 'in', 'gt', 'gte', 'lt']) b[op] = (k, v) => { filters.push([op, k, v]); return b; };
  const one = async () => { const r = run(); return { data: r[0] || null, error: r[0] ? null : { code: 'PGRST116' } }; };
  b.single = one; b.maybeSingle = one;
  b.then = (resolve) => Promise.resolve({ data: run(), error: null }).then(resolve);
  return b;
}

jest.mock('../../shared/config/supabase', () => ({ from: (t) => mockBuilder(t) }));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
jest.mock('../../shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn(async () => true),
  sendInteractiveButtons: jest.fn(async () => true),
}));
jest.mock('../../shared/services/coaching/coaching-job-queue.service', () => ({ queueReport: jest.fn(async () => 'm') }));
jest.mock('../../shared/services/soniox-cleanup.service', () => ({ runSonioxCleanup: jest.fn(async () => ({})) }));
jest.mock('../../shared/services/coaching/iab-unreflected-switch', () => ({ on: jest.fn(async () => false) }));

const WhatsAppService = require('../../shared/services/whatsapp.service');
const CoachingJobQueueService = require('../../shared/services/coaching/coaching-job-queue.service');
const { processStaleCoachingSessions } = require('../../workers/stale-session.worker');

const waiting = (idleMs) => ({
  id: 'later-lesson', user_id: 'teacher-1', status: 'conducting_conversation',
  created_at: iso(idleMs), updated_at: iso(idleMs), reminder_sent_at: null,
  conversation_state: { questions_answered: 0, last_interaction: iso(idleMs) },
  users: { name: 'Sana Bibi', phone_number: '920000000001' },
});
const sibling = (status, untouchedMs) => ({
  id: 'old-lesson', user_id: 'teacher-1', status, created_at: iso(untouchedMs), updated_at: iso(untouchedMs),
});

beforeEach(() => {
  mockState.sessions = []; mockState.updates = [];
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { console.log.mockRestore(); });

describe('a sibling session that died long ago', () => {
  test.each(['generating_report', 'transcribing'])('%s, untouched for 60 days: the later lesson is reminded after 2 h', async (status) => {
    mockState.sessions = [sibling(status, 60 * 24 * HOUR), waiting(3 * HOUR)];
    const out = await processStaleCoachingSessions();
    expect(out).toMatchObject({ total: 1, reminders: 1, skipped: 0 });
    expect(WhatsAppService.sendInteractiveButtons).toHaveBeenCalledTimes(1);
  });

  test('the later lesson gets its automatic report after 12 h', async () => {
    mockState.sessions = [sibling('generating_report', 60 * 24 * HOUR), waiting(13 * HOUR)];
    const out = await processStaleCoachingSessions();
    expect(out).toMatchObject({ total: 1, autoCompleted: 1, skipped: 0 });
    expect(CoachingJobQueueService.queueReport).toHaveBeenCalledWith('later-lesson', expect.objectContaining({ autoCompleted: true }));
  });
});

describe('a sibling session that is really running', () => {
  test.each([[5 * 60 * 1000], [23 * HOUR]])('touched %i ms ago: the teacher is not interrupted', async (ms) => {
    mockState.sessions = [sibling('generating_report', ms), waiting(13 * HOUR)];
    const out = await processStaleCoachingSessions();
    expect(out).toMatchObject({ reminders: 0, autoCompleted: 0, skipped: 1 });
    expect(CoachingJobQueueService.queueReport).not.toHaveBeenCalled();
  });
});

describe('a lesson nobody touched for more than a week', () => {
  test('is left as it is: no reminder, no late report, no write', async () => {
    mockState.sessions = [sibling('generating_report', 60 * 24 * HOUR), waiting(8 * 24 * HOUR)];
    const out = await processStaleCoachingSessions();
    expect(out).toMatchObject({ reminders: 0, autoCompleted: 0, skipped: 1 });
    expect(mockState.updates).toEqual([]);
    expect(CoachingJobQueueService.queueReport).not.toHaveBeenCalled();
    expect(WhatsAppService.sendInteractiveButtons).not.toHaveBeenCalled();
  });

  test('a lesson idle for 6 days still gets its report', async () => {
    mockState.sessions = [waiting(6 * 24 * HOUR)];
    expect(await processStaleCoachingSessions()).toMatchObject({ autoCompleted: 1 });
  });
});
