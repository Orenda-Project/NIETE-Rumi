'use strict';
/**
 * A session the server does not know (bd-ehz254.37). Prod 8-11 Dec: 16 phone-minted session ids whose Present the
 * server never turned into a session; every round the phone sent the batch (404) and then one presign per recording
 * (404 each), every few minutes for days: up to 1,369 presign refusals a day.
 *
 * When the server answers unknown_session (404 + reason, sa-api.service onSession), nothing else in that round can
 * succeed, so the round's recordings are not tried; the sync's status says unknown, and the drain passes it on to the
 * coach page, which can then re-send the child's Present. The data stays on the phone. Any other 404 (a route
 * switched off) is today's: a failure retried with everything.
 */
const storeMod = require('../sa/sa-store');
const syncMod = require('../sa/sa-sync');
const { drain } = require('../sa/sa-page');

const timers = { set: () => 0, clear() {} };

async function phone(id = 's1') {
  const s = await storeMod.open({ idb: null });
  await s.putSession({ session_id: id, mode: 'proctored', battery_id: 'b' });
  await s.appendEvent({ session_id: id, seq: 1, type: 'tap' });
  await s.putResult(id, { task_id: 'ur.letters', correct: 1 });
  for (const t of ['ur.letters', 'ur.story', 'ma.fluency1m']) {
    // eslint-disable-next-line no-await-in-loop
    await s.putChunk(id, t, 0, 'AB', { mime: 'audio/webm' });
    // eslint-disable-next-line no-await-in-loop
    await s.putChunk(id, t, 1, null, { final: true, duration_ms: 1000 });
  }
  return s;
}

function refusal(status, reason) {
  const e = new Error('coach sink /batch ' + status);
  e.status = status;
  if (reason) e.reason = reason;
  return e;
}

function sinkAnswering(err, calls) {
  return {
    putBatch: async () => { calls.push('batch'); throw err; },
    presignAudio: async (a) => { calls.push('presign ' + a.task_id); throw refusal(404, err.reason); },
    registerAudio: async () => { calls.push('register'); return { ok: true }; },
  };
}

test('unknown_session on the batch: no presign that round, status unknown, everything kept on the phone', async () => {
  const s = await phone();
  const calls = [];
  const sy = syncMod.create({ store: s, sink: sinkAnswering(refusal(404, 'unknown_session'), calls), session_id: 's1', online: () => true, timers, join: (c) => c.map((x) => x.blob).join('') });
  const st = await sy.flush();
  expect(calls).toEqual(['batch']);
  expect(st.state).toBe('error');
  expect(st.unknown).toBe(true);
  expect((await s.pending('s1')).events.length).toBe(1);
  expect((await s.chunks('s1')).length).toBe(6);
});

test('a 404 with no reason (a route switched off) is today\'s: every recording is still tried, status not unknown', async () => {
  const s = await phone();
  const calls = [];
  const sy = syncMod.create({ store: s, sink: sinkAnswering(refusal(404), calls), session_id: 's1', online: () => true, timers, join: (c) => c.map((x) => x.blob).join('') });
  const st = await sy.flush();
  expect(calls.filter((c) => c.startsWith('presign')).length).toBe(3);
  expect(st.unknown).toBeFalsy();
});

test('recordings only (no rows left): the first presign answering unknown_session stops the rest of the round', async () => {
  const s = await storeMod.open({ idb: null });
  await s.putSession({ session_id: 's1', mode: 'proctored', battery_id: 'b' });
  for (const t of ['ur.letters', 'ur.story']) {
    // eslint-disable-next-line no-await-in-loop
    await s.putChunk('s1', t, 0, 'AB', { mime: 'audio/webm' });
    // eslint-disable-next-line no-await-in-loop
    await s.putChunk('s1', t, 1, null, { final: true, duration_ms: 1000 });
  }
  const calls = [];
  const sy = syncMod.create({ store: s, sink: sinkAnswering(refusal(404, 'unknown_session'), calls), session_id: 's1', online: () => true, timers, join: (c) => c.map((x) => x.blob).join('') });
  const st = await sy.flush();
  expect(calls).toEqual(['presign ur.letters']);
  expect(st.unknown).toBe(true);
});

test('once the server knows the session, unknown clears', async () => {
  const s = await phone();
  let known = false;
  const sink = {
    putBatch: async (b) => { if (!known) throw refusal(404, 'unknown_session'); return { ok: true, acked_to: b.seq_to }; },
    presignAudio: async (a) => ({ url: 'https://r2/u', key: 'k/' + a.task_id }),
    registerAudio: async () => ({ ok: true }),
  };
  const sy = syncMod.create({ store: s, sink, session_id: 's1', online: () => true, timers, put: async () => {}, join: (c) => c.map((x) => x.blob).join('') });
  expect((await sy.flush()).unknown).toBe(true);
  known = true;
  const st = await sy.flush();
  expect(st.state).toBe('synced');
  expect(st.unknown).toBeFalsy();
});

test('the drain reports which sessions the server does not know', async () => {
  const s = await phone('s1');
  await s.putSession({ session_id: 's2', mode: 'proctored', battery_id: 'b' });
  await s.appendEvent({ session_id: 's2', seq: 1, type: 'tap' });
  const out = await drain({
    store: s, sync: syncMod, timers, online: () => true,
    sink: (id) => (id === 's1'
      ? sinkAnswering(refusal(404, 'unknown_session'), [])
      : { putBatch: async (b) => ({ ok: true, acked_to: b.seq_to }), presignAudio: async () => ({ skip: true }), registerAudio: async () => ({}) }),
  });
  const by = Object.fromEntries(out.map((x) => [x.s, x]));
  expect(by.s1.unknown).toBe(true);
  expect(by.s2.unknown).toBeUndefined();
});
