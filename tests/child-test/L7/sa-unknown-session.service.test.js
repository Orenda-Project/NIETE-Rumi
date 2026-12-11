/**
 * A sink call (batch, presign, register, status…) on a session the server refuses says why, so the phone can tell
 * "the server never made this session" (its Present was refused or never arrived: re-send it) from "this session is
 * not yours". Prod 8-11 Dec: 16 phone ids with no server row got a bare 404 on every call, for days; 2 more matched an
 * old row by phone id and were refused with no reason.
 *   unknown_session  no row by that id, nor by the phone's own id for it
 *   not_yours        a row exists, but another coach's, a coach-recorded one, or outside a practice-only coach's schools;
 *                    the server logs which (child_test.sa.session_refused), the phone is told only not_yours
 */

const SVC = '../../../bot/shared/services/child-test/app/sa-api.service';

const COACH = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const SCHOOL = '44444444-4444-4444-8444-444444444444';
const SESSION = '55555555-5555-4555-8555-555555555555';
const PLAIN = '66666666-6666-4666-8666-666666666666';
const CLIENT = '77777777-7777-4777-8777-777777777777';
const STRANGER = '99999999-0000-4000-8000-000000000000';

function makeDeps(over = {}) {
  const sessions = {
    [SESSION]: { id: SESSION, coach_user_id: COACH, school_id: SCHOOL, grade: 3, form: 'A', status: 'in_progress', item_bank_version: 'sa-battery' },
    [PLAIN]: { id: PLAIN, coach_user_id: COACH, school_id: SCHOOL, grade: 3, form: 'A', status: 'in_progress', item_bank_version: 'v1' },
  };
  return {
    store: { getSession: jest.fn(async (id) => ({ ok: true, session: sessions[id] || null })) },
    saStore: {
      findByClient: jest.fn(async (id) => ({ ok: true, sessionId: id === CLIENT ? SESSION : null })),
      summary: jest.fn(async () => ({ ok: true, block: null, lastSeq: 1, tasksDone: [], audio: [], audioWaiting: [] })),
      markSynced: jest.fn(async () => ({ ok: true })),
    },
    r2: { getPresignedUploadUrl: jest.fn(async () => 'https://r2.example/x') },
    bank: null,
    env: 'sandbox',
    now: () => new Date('2026-12-09T09:00:00Z'),
    enabled: () => true,
    log: jest.fn(),
    logError: jest.fn(),
    ...over,
  };
}

const batch = (sessionId) => ({ sessionId, seqFrom: 0, seqTo: 0, events: [], results: [] });

let Svc;
beforeEach(() => {
  jest.resetModules();
  Svc = require(SVC);
});

test('a phone id the server never made a session for is unknown_session, on every sink call', async () => {
  const deps = makeDeps();
  expect(await Svc.saBatch({ userId: COACH, ...batch(STRANGER) }, deps)).toEqual({ status: 'not_found', reason: 'unknown_session' });
  expect(await Svc.saPresign({ userId: COACH, sessionId: STRANGER, taskId: 'ur.letters', mime: 'audio/webm' }, deps))
    .toEqual({ status: 'not_found', reason: 'unknown_session' });
  expect(await Svc.saStatus({ userId: COACH, sessionId: STRANGER }, deps)).toEqual({ status: 'not_found', reason: 'unknown_session' });
  expect(deps.saStore.markSynced).not.toHaveBeenCalled();
  expect(deps.r2.getPresignedUploadUrl).not.toHaveBeenCalled();
});

test("another coach's session is not_yours, and the server logs why", async () => {
  const deps = makeDeps();
  expect(await Svc.saBatch({ userId: OTHER, ...batch(SESSION) }, deps)).toEqual({ status: 'not_found', reason: 'not_yours' });
  expect(deps.log).toHaveBeenCalledWith('child_test.sa.session_refused', { userId: OTHER, sessionId: '55555555', why: 'other_coach' });
});

test("another coach's session reached by the phone's own id is not_yours too", async () => {
  const deps = makeDeps();
  expect(await Svc.saStatus({ userId: OTHER, sessionId: CLIENT }, deps)).toEqual({ status: 'not_found', reason: 'not_yours' });
  expect(deps.log).toHaveBeenCalledWith('child_test.sa.session_refused', expect.objectContaining({ why: 'other_coach' }));
});

test("a coach-recorded session is not_yours (why not_sa)", async () => {
  const deps = makeDeps();
  expect(await Svc.saBatch({ userId: COACH, ...batch(PLAIN) }, deps)).toEqual({ status: 'not_found', reason: 'not_yours' });
  expect(deps.log).toHaveBeenCalledWith('child_test.sa.session_refused', expect.objectContaining({ why: 'not_sa' }));
});

test("the coach's own session by the phone's id still goes through", async () => {
  const deps = makeDeps();
  expect(await Svc.saBatch({ userId: COACH, ...batch(CLIENT) }, deps)).toEqual({ status: 'ok', ackedTo: 0 });
  expect(deps.saStore.markSynced).toHaveBeenCalledWith(SESSION, expect.anything());
});
