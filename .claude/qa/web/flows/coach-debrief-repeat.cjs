// coach-debrief-repeat — CPB06 (queue #477, c1b38d53): the coach app's debrief send (portal /talk → the bot's
// POST /api/internal/coaching/observe/talk/start, exactly as the portal relays it). The same recording sent again keeps
// the outcome the first send left on the visit; a different recording is a fresh debrief. The visit is seeded on THIS
// run's database as the first send would have left it (talk_key = the recording, too_short_at set), and both recordings
// are put in the run's own file store, which startTalk checks before anything else.
'use strict';
const { DEMO, expect, storeBase, q } = require('./lessons-lib.cjs');

const e164 = (p) => '92' + p.slice(1);
const ym = () => new Date().toISOString().slice(0, 7);

async function talk(ctx, body) {
  expect(ctx.botUrl && ctx.internalKey, 'the run has no bot URL or internal key (WEB_BOT_URL / WEB_INTERNAL_KEY)');
  const r = await fetch(ctx.botUrl + '/api/internal/coaching/observe/talk/start', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': ctx.internalKey }, body: JSON.stringify(body) });
  return { http: r.status, body: await r.json().catch(() => null) };
}

const debrief = async (ctx, id) => JSON.parse((await ctx.sql("select coalesce(analysis_data->'observer_debrief', '{}'::jsonb)::text from coaching_sessions where id = " + q(id))) || '{}');

module.exports = [
  { id: 'CPB06', title: "Coach app: the same debrief recording sent twice keeps the first send's outcome; a new recording starts fresh (queue #477)", run: async (page, ctx) => {
    const coachId = (await ctx.sql('select id from users where phone_number = ' + q(e164(DEMO.coach)))).split('\n')[0];
    expect(coachId, 'the demo coach is not in the run database');
    const teacher = (await ctx.sql("select u.id from leader_schools l join schools s on l.school_id = s.id or 'niete:' || s.emis = l.school_ext_id"
      + " join users u on u.school_id = s.id and u.role = 'teacher' and u.deleted_at is null where l.leader_user_id = " + q(coachId) + ' order by u.id limit 1')).split('\n')[0];
    expect(teacher, 'the demo coach has no teacher in her patch');
    const tag = Date.now().toString(36);
    const first = 'classroom_audio/' + coachId + '/' + ym() + '/portal_cpb06a' + tag + '.m4a';
    const second = 'classroom_audio/' + coachId + '/' + ym() + '/portal_cpb06b' + tag + '.m4a';
    const base = storeBase(ctx);
    for (const k of [first, second]) {
      const r = await fetch(base + k, { method: 'PUT', headers: { 'content-type': 'audio/mp4' }, body: Buffer.alloc(4096, 1) });
      expect(r.ok, 'the run\'s file store refused ' + k + ': ' + r.status);
    }
    const tooShortAt = new Date(Date.now() - 60000).toISOString();
    const seeded = { talk_key: first, audio_r2_key: first, too_short_at: tooShortAt };
    const id = (await ctx.sql("insert into coaching_sessions (user_id, observer_user_id, observation_type, status, debrief_status, analysis_data, created_at, updated_at) values ("
      + q(teacher) + ', ' + q(coachId) + ", 'leader_observation', 'observer_review_complete', 'pending', "
      + q(JSON.stringify({ observer_debrief: seeded })) + '::jsonb, now(), now()) returning id')).split('\n')[0];
    try {
      const again = await talk(ctx, { userId: coachId, coachingSessionId: id, key: first });
      expect(again.http === 200 && again.body && again.body.status === 'ok', 'the same recording sent again was not taken: ' + JSON.stringify(again));
      const kept = await debrief(ctx, id);
      expect(kept.too_short_at === tooShortAt, 'the repeat wiped the first send\'s "too short" (now ' + JSON.stringify(kept.too_short_at) + ')', { data: { kept } });
      expect(kept.talk_key === first, 'the visit no longer holds the first recording: ' + JSON.stringify(kept.talk_key));
      const fresh = await talk(ctx, { userId: coachId, coachingSessionId: id, key: second });
      expect(fresh.http < 500 && fresh.body && ['ok', 'queue_failed'].includes(fresh.body.status), 'a different recording was refused: ' + JSON.stringify(fresh));
      const now = await debrief(ctx, id);
      expect(now.too_short_at == null, 'a new recording kept the old "too short" mark: ' + JSON.stringify(now.too_short_at), { data: { now } });
      expect(now.audio_r2_key === second, 'the visit does not hold the new recording: ' + JSON.stringify(now.audio_r2_key));
      return { visit: id, repeat: again.body.status, keptTooShortAt: kept.too_short_at, fresh: fresh.body.status, nowKey: now.audio_r2_key,
        data: { checked: 3, rows: { kept: { too_short_at: kept.too_short_at, talk_key: kept.talk_key }, now: { too_short_at: now.too_short_at || null, audio_r2_key: now.audio_r2_key } } } };
    } finally {
      await ctx.sql('delete from coaching_sessions where id = ' + q(id)).catch(() => {});
    }
  } },
];
