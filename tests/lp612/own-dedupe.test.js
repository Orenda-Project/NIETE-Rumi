'use strict';
/**
 * bd-m8zwt1.18 (queue #431) — the server's guard against the same "Make my own" request twice. Sceptic #164: three
 * identical staging requests within 100 ms made three rows, and a teacher at a limit of 5 reached 6. The same teacher,
 * day and answers within a minute is ONE plan: the repeats get the first request's answer (same plan id), and nothing
 * else is written, queued or counted. Different answers, another day or another teacher are new requests.
 */
jest.mock('../../bot/shared/config/supabase', () => ({ from: () => ({}) }));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));

const { createOwnService } = require('../../bot/shared/services/lp612-own.service');
const { requestKey, createDedupe } = require('../../bot/shared/services/lp-own-dedupe');

const LESSON = 'grade_3_math_ch1_seg2';
const ANSWERS = { size: 'over70', resources: ['board'], level: 'behind', way: 'tarl', note: '' };

function service({ limit = 5, clock } = {}) {
  let n = 0;
  let made = 0;
  const t = clock || { at: 0 };
  const deps = {
    templateVersion: () => 'v9.1',
    k5Lesson: jest.fn(async () => ({ lessonId: LESSON, lang: 'en', grade: 3, subject: 'math' })),
    // the count is read before the row is written, as on the real database: the race the guard closes
    countToday: jest.fn(async () => { const c = made; await new Promise((r) => setTimeout(r, 5)); return c; }),
    insertOwn: jest.fn(async () => { made += 1; n += 1; return { id: `own-${n}` }; }),
    queueJob: jest.fn(async () => {}),
    patchOwn: jest.fn(),
    log: jest.fn(),
    now: () => t.at,
    env: { LP_OWN_DAILY_LIMIT: String(limit) },
  };
  return { svc: createOwnService(deps), deps, t };
}

describe('the duplicate guard on a make', () => {
  it('three identical requests at once make ONE plan, and all three get its id', async () => {
    const { svc, deps } = service();
    const ask = () => svc.requestOwn({ userId: 'u1', lessonId: LESSON, answers: { ...ANSWERS }, correlationId: 'c' });
    const outs = await Promise.all([ask(), ask(), ask()]);
    expect(outs).toEqual([1, 2, 3].map(() => ({ outcome: 'queued', ownId: 'own-1' })));
    expect(deps.insertOwn).toHaveBeenCalledTimes(1);
    expect(deps.queueJob).toHaveBeenCalledTimes(1);
  });

  it('the same answers in another key order are the same request', async () => {
    const { svc, deps } = service();
    const reordered = { note: '', way: 'tarl', level: 'behind', resources: ['board'], size: 'over70' };
    await Promise.all([
      svc.requestOwn({ userId: 'u1', lessonId: LESSON, answers: { ...ANSWERS } }),
      svc.requestOwn({ userId: 'u1', lessonId: LESSON, answers: reordered }),
    ]);
    expect(deps.insertOwn).toHaveBeenCalledTimes(1);
  });

  it('other answers, another day or another teacher are new plans', async () => {
    const { svc, deps } = service();
    await Promise.all([
      svc.requestOwn({ userId: 'u1', lessonId: LESSON, answers: { ...ANSWERS } }),
      svc.requestOwn({ userId: 'u1', lessonId: LESSON, answers: { ...ANSWERS, level: 'ahead' } }),
      svc.requestOwn({ userId: 'u1', lessonId: 'grade_3_math_ch1_seg3', answers: { ...ANSWERS } }),
      svc.requestOwn({ userId: 'u2', lessonId: LESSON, answers: { ...ANSWERS } }),
    ]);
    expect(deps.insertOwn).toHaveBeenCalledTimes(4);
  });

  it('after a minute the same request is a new plan', async () => {
    const { svc, deps, t } = service();
    await svc.requestOwn({ userId: 'u1', lessonId: LESSON, answers: { ...ANSWERS } });
    t.at = 61 * 1000;
    const out = await svc.requestOwn({ userId: 'u1', lessonId: LESSON, answers: { ...ANSWERS } });
    expect(out).toEqual({ outcome: 'queued', ownId: 'own-2' });
    expect(deps.insertOwn).toHaveBeenCalledTimes(2);
  });

  it('a request that was not queued (refused or failed) does not hold back a retry', async () => {
    const { svc, deps } = service();
    deps.k5Lesson.mockResolvedValueOnce(null);
    expect((await svc.requestOwn({ userId: 'u1', lessonId: LESSON, answers: { ...ANSWERS } })).outcome).toBe('not_found');
    expect((await svc.requestOwn({ userId: 'u1', lessonId: LESSON, answers: { ...ANSWERS } })).outcome).toBe('queued');
  });
});

describe('requestKey / createDedupe (pure)', () => {
  it('a key names the teacher, the day and the answers, whatever the key order', () => {
    const a = requestKey({ userId: 'u1', lessonId: 'L', answers: { b: 1, a: [2, { d: 1, c: 2 }] } });
    expect(requestKey({ userId: 'u1', lessonId: 'L', answers: { a: [2, { c: 2, d: 1 }], b: 1 } })).toBe(a);
    expect(requestKey({ userId: 'u2', lessonId: 'L', answers: { b: 1, a: [2, { d: 1, c: 2 }] } })).not.toBe(a);
    expect(requestKey({ userId: 'u1', segmentId: 'L', answers: { b: 1, a: [2, { d: 1, c: 2 }] } })).not.toBe(a);
  });

  it('a throw is passed on and does not hold the key', async () => {
    const once = createDedupe({ now: () => 0 });
    await expect(once('k', async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(await once('k', async () => ({ outcome: 'queued', ownId: 'o' }))).toEqual({ outcome: 'queued', ownId: 'o' });
  });
});
