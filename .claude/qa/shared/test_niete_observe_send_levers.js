#!/usr/bin/env node
/* test_niete_observe_send_levers.js — the lane pieces behind OBS28 / OBS159 / OBS160 (bd-kbo9h0.31.22).
 *
 * Run: node .claude/qa/shared/test_niete_observe_send_levers.js
 *
 * Pins what the walks depend on: the copy is a fresh, still-bound observation of the same teacher with the same
 * analysis and NO delivery (so "Send report" previews it again and replays the chain's cassettes); the refusal lever
 * is reached at the mock's /refuse and never throws. Red-first: fails before niete_observe_send_levers.cjs exists.
 */
const assert = require('assert');
const path = require('path');
const L = require(path.join(__dirname, 'niete_observe_send_levers.cjs'));
const { MARK } = require(path.join(__dirname, 'niete_lane_seed.cjs'));

let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('  ok  ' + name); };

(async () => {
  const src = { id: 's1', created_at: 'x', updated_at: 'y', audio_hash: 'h', duplicate_of_session_id: 'd', reminder_sent_at: 'r',
    user_id: 'bilal', observer_user_id: 'coach', observation_type: 'leader_observation', status: 'observer_review_complete',
    analysis_data: { framework: 'fico', scores: { overall_max_marks: 148 }, teacher_delivery: { status: 'sent', teacher_phone: '92399' } } };
  await t('the copy keeps the teacher, the observer and the analysis, and drops the identity and the delivery', () => {
    const c = L.boundObservationCopy(src);
    for (const k of ['id', 'created_at', 'updated_at', 'audio_hash', 'duplicate_of_session_id', 'reminder_sent_at']) assert.ok(!(k in c), k);
    assert.strictEqual(c.user_id, 'bilal');
    assert.strictEqual(c.observer_user_id, 'coach');
    assert.strictEqual(c.observation_type, 'leader_observation');
    assert.deepStrictEqual(c.analysis_data.scores, { overall_max_marks: 148 });
    assert.ok(!('teacher_delivery' in c.analysis_data));
    assert.strictEqual(c.lesson_plan_excerpt, MARK);
    assert.ok(src.analysis_data.teacher_delivery, 'the source is not mutated');
  });
  await t('a refusal rule is POSTed to the mock\'s /refuse as JSON', async () => {
    const calls = [];
    const fake = async (url, o) => { calls.push({ url, o }); return { ok: true, status: 200, json: async () => ({ ok: true, rules: 1 }) }; };
    const r = await L.mockRefuse(4010, { kind: 'message', to: '92399', times: 2 }, fake);
    assert.deepStrictEqual(r, { ok: true, status: 200, body: { ok: true, rules: 1 } });
    assert.strictEqual(calls[0].url, 'http://127.0.0.1:4010/refuse');
    assert.strictEqual(calls[0].o.method, 'POST');
    assert.deepStrictEqual(JSON.parse(calls[0].o.body), { kind: 'message', to: '92399', times: 2 });
  });
  await t('the lever never throws: no port, a network error and an HTTP refusal all come back as data', async () => {
    assert.strictEqual((await L.mockRefuse(null, {})).ok, false);
    assert.strictEqual((await L.mockRefuse(4010, {}, async () => { throw new Error('ECONNREFUSED'); })).ok, false);
    const r = await L.mockRefuse(4010, {}, async () => ({ ok: false, status: 404, json: async () => { throw new Error('html'); } }));
    assert.deepStrictEqual(r, { ok: false, status: 404, body: null });
  });
  await t('the new teacher is on no roster and is typed as one message', () => {
    assert.ok(/^92397\d{7}$/.test(L.NEW_TEACHER.phone));
    assert.ok(L.NEW_TEACHER.typed.startsWith(L.NEW_TEACHER.name + ', 0'));
  });
  console.log(`test_niete_observe_send_levers: ${n} passed`);
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
