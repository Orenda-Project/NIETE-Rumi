// leader-observation-quotes — LP41: a coach opens a finished visit after the seven-day clean-up. The clean-up empties what
// was said in the debrief ({ evidence: '' } under each strength) and leaves the strengths, so the page shows them with no
// pair of empty quotation marks (pages/LeaderObservation.tsx). The visit is put on THIS run's database as the clean-up
// leaves one (bot/shared/services/seven-day-cleanup/lessons.js), beside one that still has its words, and both are removed.
'use strict';
const { DEMO, expect, asRole, visit } = require('../lib.cjs');
const { e164, q } = require('./lessons-lib.cjs');

const STRENGTH = 'You asked the teacher what she would change';
const SAID = 'what would you do differently next time';

async function seed(ctx, coachId, teacherId, evidence) {
  const analysis = { topic: 'Fractions', teacher_delivery: { status: 'sent' },
    observer_debrief: { audio_r2_key: 'observe_debrief_audio/demo.m4a', recorded_at: new Date().toISOString(),
      feedback: { praise_line: 'A kind talk.', wins: [{ behaviour: STRENGTH, evidence }] } } };
  return (await ctx.sql('insert into coaching_sessions (user_id, observer_user_id, observation_type, status, debrief_status, analysis_data, created_at, updated_at) values ('
    + [teacherId, coachId, 'leader_observation', 'completed', 'done'].map(q).join(', ') + ', ' + q(JSON.stringify(analysis)) + '::jsonb, now(), now()) returning id')).split('\n')[0];
}

async function card(page, ctx, id) {
  await visit(page, ctx, '/portal/leader/observe/' + id, { heading: /^Observation$/ });
  await page.locator('details > summary').first().click();
  const el = page.getByTestId('coach-feedback').first();
  await el.waitFor({ state: 'visible', timeout: 15000 }).catch(() => { throw new Error('the visit shows no "Your feedback" card'); });
  return (await el.innerText()).replace(/\s+/g, ' ').trim();
}

module.exports = [
  { id: 'LP41', title: 'Classic portal: a visit whose quotes were cleaned up still shows what went well, with no empty quotation marks', run: async (page, ctx) => {
    const coachId = (await ctx.sql('select id from users where phone_number = ' + q(e164(DEMO.coach)))).split('\n')[0];
    const teacherId = (await ctx.sql('select id from users where phone_number = ' + q(e164(DEMO.teacher)))).split('\n')[0];
    expect(coachId && teacherId, 'the demo coach or teacher is not in the run database');
    const ids = [];
    try {
      const kept = await seed(ctx, coachId, teacherId, SAID); ids.push(kept);
      const cleaned = await seed(ctx, coachId, teacherId, ''); ids.push(cleaned);
      await asRole(page, ctx, 'coach', 'classic');
      const before = await card(page, ctx, kept);
      expect(before.includes(STRENGTH) && before.includes('“' + SAID + '”'), 'a visit that still has its words does not show them: ' + before.slice(0, 200));
      const after = await card(page, ctx, cleaned);
      expect(after.includes(STRENGTH), 'the strength is gone with its quote: ' + after.slice(0, 200));
      expect(!/“\s*”/.test(after), 'the page draws an empty pair of quotation marks: ' + after.slice(0, 200));
      return { kept: before, cleaned: after };
    } finally {
      for (const id of ids) await ctx.sql('delete from coaching_sessions where id = ' + q(id)).catch(() => {});
    }
  } },
];
