/**
 * Web quiz page: a result waiting to send whose sitting the server refuses (bd-ehz254.58, queue #661).
 *
 * Production, 28 Nov - 21 Dec: one computer on class YN7UTQ reopened the quiz page on "waiting to send your result"
 * (M9-pending) for a sitting the server refused (answers 401), and retried every minute for up to 40 minutes a day.
 * It never logged stale_sitting. The page must drop that sitting and start the child fresh, never retry it.
 * Runs the whole shipped page in the harness's vm.
 */
const { page, flush } = require('./wq-page-harness');

const settle = async () => { for (let i = 0; i < 12; i += 1) await flush(); };
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (expS) => `${b64u({ k: 's', sid: 'sess-1', d: 'dev', sc: 'sc1', exp: expS })}.sig0123456789abcdefghij`;
const nowS = () => Math.floor(Date.now() / 1000);
const CHILD = { first: 'Zara', chip: 'c1', animal: 'owl' };
const Q2 = [1, 2].map((n) => ({ qid: `q${n}`, text: `Q${n}?`, options: [{ slot: 'A', text: 'x' }, { slot: 'B', text: 'y' }], correct_slot: 'A' }));
const pending = (st) => ({
  wq_s_TEST: {
    st, child: CHILD, answers: { q1: { slot: 'A', ok: true }, q2: { slot: 'B', ok: false } },
    queue: [{ qid: 'q1', slot: 'A', ms: 900, seq: 1 }, { qid: 'q2', slot: 'B', ms: 800, seq: 2 }],
    seq: 2, wrong: [], result: null, pending: 1, pendingAt: Date.now() - 3600000, fixed: 0,
  },
});
const REFUSED = { '/api/wq/answers': { __status: 401, error: 'bad_token' }, '/api/wq/finish': { __status: 401, error: 'bad_token' } };
const calls = (p, u) => p.fetches.filter((f) => f.url === u).length;
const saved = (p) => JSON.parse(p.ls.get('wq_s_TEST'));

// Every way the page can hold such a sitting: a token whose expiry it reads as live (the server refused it for
// another reason), and one it cannot read at all.
for (const [name, st] of [['a token that reads as live', tok(nowS() + 3 * 86400)], ['a token the page cannot read', 's1']]) {
  test(`a result waiting to send, refused (401), ${name}: the sitting is dropped and the child starts fresh`, async () => {
    const p = page({ lang: 'en', questions: Q2, store: pending(st), api: REFUSED });
    await settle();
    expect(p.moment()).not.toBe('M9-pending');
    expect(saved(p).st).toBeNull();
    expect(saved(p).pending).toBeFalsy();
    expect(saved(p).queue).toEqual([]);
  });

  test(`a result waiting to send, refused (401), ${name}: nothing is retried, on the timer or on "online"`, async () => {
    const p = page({ lang: 'en', questions: Q2, store: pending(st), api: REFUSED });
    await settle();
    const sent = calls(p, '/api/wq/answers') + calls(p, '/api/wq/finish');
    for (let i = 0; i < 5; i += 1) { p.runTimers(60000); await settle(); }
    p.fire('online');
    p.fireDoc('visibilitychange');
    await settle();
    expect(calls(p, '/api/wq/answers') + calls(p, '/api/wq/finish')).toBe(sent);
  });
}
