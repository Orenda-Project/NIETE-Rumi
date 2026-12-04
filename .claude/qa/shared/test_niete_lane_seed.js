#!/usr/bin/env node
/* test_niete_lane_seed.js — the lane seeds behind OBS16/17/76/95/103/104, COA49/66/67 (bd-kbo9h0.31.7, .31.9).
 *
 * Run: node .claude/qa/shared/test_niete_lane_seed.js
 *
 * Pins what the scenarios' Givens depend on: the client writes only to the run's own local database; each row
 * carries the columns the product reads and the table's CHECKs accept (supabase/baseline/schema.sql); aging a
 * stale session moves every clock the stale sweep reads. Red-first: fails before niete_lane_seed.cjs exists.
 */
const assert = require('assert');
const path = require('path');
const S = require(path.join(__dirname, 'niete_lane_seed.cjs'));

let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log('  ok  ' + name); };
const dbt = (creds) => ({ dbCreds: () => creds });

(async () => {
  await t('refuses a shared database', () => {
    const c = S.laneClient({}, () => { throw new Error('no call expected'); }, dbt({ kind: 'shared', url: 'https://x.supabase.co', key: 'k' }));
    assert.ok(c.refused && /local database/.test(c.refused));
  });
  await t('refuses a local target with no credentials', () => {
    assert.ok(S.laneClient({}, null, dbt({ kind: 'local', url: null, key: null })).refused);
  });
  await t('writes to the local PostgREST with representation and throws on an HTTP error', async () => {
    const calls = [];
    const fake = async (url, o) => { calls.push({ url, o }); return { ok: !/bad/.test(url), status: /bad/.test(url) ? 409 : 201, text: async () => '[{"id":"x"}]' }; };
    const c = S.laneClient({}, fake, dbt({ kind: 'local', url: 'http://127.0.0.1:54330', key: 'k' }));
    assert.deepStrictEqual(await c.insert('users', [{ a: 1 }]), [{ id: 'x' }]);
    assert.strictEqual(calls[0].url, 'http://127.0.0.1:54330/rest/v1/users');
    assert.strictEqual(calls[0].o.method, 'POST');
    assert.strictEqual(calls[0].o.headers.Prefer, 'return=representation');
    await assert.rejects(() => c.del('bad?id=eq.1'), /409/);
  });
  await t('a merged twin is retired the way a fold retires it', () => {
    const r = S.mergedTwinRow({ name: 'Ayesha Khan (E2E)', schoolId: 's1', at: Date.UTC(2026, 11, 1) });
    assert.strictEqual(r.phone_number, 'merged:' + r.id);
    assert.ok(r.deleted_at && r.school_id === 's1' && r.role === 'teacher' && r.name === 'Ayesha Khan (E2E)');
  });
  await t('extra teachers: distinct numbers, never a fixture teacher\'s 92399 prefix', () => {
    const rows = S.extraTeacherRows({ driver: '923001234567', schoolId: 's1', n: 18 });
    assert.strictEqual(rows.length, 18);
    assert.strictEqual(new Set(rows.map((r) => r.phone_number)).size, 18);
    assert.ok(rows.every((r) => r.phone_number.startsWith('92398234567') && r.school_id === 's1' && r.role === 'teacher'));
  });
  await t('own plans: ready has a PDF under lp612/, failed and authoring have none (the table CHECKs)', () => {
    const ready = S.ownPlanRow({ userId: 'u', lessonId: 'grade_4_math_ch5_seg1' });
    assert.ok(/^lp612\//.test(ready.r2_key) && ready.status === 'ready' && ready.lesson_id && ready.answers);
    for (const st of ['failed', 'authoring']) assert.strictEqual(S.ownPlanRow({ userId: 'u', lessonId: 'l', status: st }).r2_key, null);
    assert.ok(['en', 'ur'].includes(ready.lang) && ready.template_version);
  });
  await t('a survey lesson plan has no voice note, so 👍 is thanked rather than asked the usage question', () => {
    const lp = S.lessonPlanRow({ userId: 'u' });
    assert.strictEqual(lp.content.trigger_mode, 'after_pdf_only');
    assert.ok(lp.topic && lp.user_id === 'u');
  });
  await t('stale sessions wait at the reflective step, idle as asked, none reminded', () => {
    const now = Date.UTC(2026, 11, 3, 12);
    const rows = S.staleSessionRows({ userId: 'u', hoursAgo: [5, 4, 3], now });
    assert.deepStrictEqual(rows.map((r) => (now - Date.parse(r.conversation_state.last_interaction)) / 3600000), [5, 4, 3]);
    assert.ok(rows.every((r) => r.status === 'conducting_conversation' && !r.reminder_sent_at && r.lesson_plan_excerpt === S.MARK));
  });
  await t('aging moves created_at, the last interaction and the reminder back together', () => {
    const row = { created_at: '2026-12-03T10:00:00.000Z', reminder_sent_at: '2026-12-03T11:00:00.000Z',
      conversation_state: { last_interaction: '2026-12-03T10:00:00.000Z', reminder_sent_at: '2026-12-03T11:00:00.000Z', questions_answered: 0 } };
    const a = S.agedBy(row, 15 * 60000);
    assert.strictEqual(a.created_at, '2026-12-03T09:45:00.000Z');
    assert.strictEqual(a.reminder_sent_at, '2026-12-03T10:45:00.000Z');
    assert.strictEqual(a.conversation_state.last_interaction, '2026-12-03T09:45:00.000Z');
    assert.strictEqual(a.conversation_state.reminder_sent_at, '2026-12-03T10:45:00.000Z');
    assert.strictEqual(a.conversation_state.questions_answered, 0);
    assert.strictEqual(S.agedBy({ created_at: row.created_at, conversation_state: {} }, 1000).reminder_sent_at, undefined);
  });
  await t('a prior commitment is a yes the reminder reads (teacher_response + action)', () => {
    const r = S.priorCommitmentRow({ userId: 'u', action: 'Ask two children to explain' });
    assert.strictEqual(r.prioritized_action.teacher_response, 'yes');
    assert.strictEqual(r.prioritized_action.action, 'Ask two children to explain');
  });
  await t('a bare copy is unbound, unsent and never a duplicate of its source', () => {
    const src = { id: 'a', created_at: 'x', audio_hash: 'h', user_id: 'teacher', observer_user_id: 'coach', status: 'debriefed',
      analysis_data: { scores: { t: 1 }, teacher_delivery: { status: 'sent' } } };
    const c = S.bareObservationCopy(src, 'coach');
    assert.strictEqual(c.user_id, 'coach'); assert.strictEqual(c.observer_user_id, 'coach');
    assert.ok(!('id' in c) && !('audio_hash' in c) && !('created_at' in c));
    assert.ok(!c.analysis_data.teacher_delivery && c.analysis_data.scores);
    assert.ok(src.analysis_data.teacher_delivery, 'the source is not modified');
  });
  console.log(`test_niete_lane_seed: ${n} passed`);
})().catch((e) => { console.error('FAIL', e && e.stack || e); process.exit(1); });
