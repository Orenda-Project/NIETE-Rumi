// coach-disagreement — the hand-written coach-portal scenario (bd-tbprit.10/.11/.14): a teacher's disagreement reaches her
// coach, he opens the card, reads Rifat's one-line score reason, "Is this a pattern?" and the coaching suggestion, and taps
// "The teacher was right", which flags the report for the DC team on the request row. Joined to the generated
// coach-portal driver by .claude/qa/web/gen_page_features.py (EXTRA), so spec and driver still come from one place.
'use strict';
const { DEMO, expect, asRole, watch } = require('../lib.cjs');

const e164 = (p) => '92' + p.slice(1);
const q = (s) => "'" + s + "'";

async function seed(ctx) {
  const [coach, teacher, school, session] = (await ctx.sql(
    'select c.id, t.id, t.school_id, (select s.id from coaching_sessions s where s.user_id = t.id and s.status = ' + q('completed')
    + ' and s.analysis_data is not null order by s.created_at desc limit 1) from users c, users t where c.phone_number = '
    + q(e164(DEMO.coach)) + ' and t.phone_number = ' + q(e164(DEMO.teacher)))).split('|');
  expect(session, 'the demo teacher has no completed DC report to disagree with');
  await ctx.sql('delete from coach_visit_requests where coaching_session_id = ' + q(session));
  const id = await ctx.sql('insert into coach_visit_requests (coaching_session_id, teacher_user_id, coach_user_id, school_id, ab_group, status, reasons) '
    + 'values (' + [session, teacher, coach].map(q).join(', ') + ', ' + (school ? q(school) : 'null') + ", 'C', 'sent', '{score}') returning id");
  return id.split('\n')[0];
}

async function text(page, testId) {
  const el = page.getByTestId(testId);
  await el.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('no ' + testId + ' on the card'); });
  return (await el.innerText()).replace(/\s+/g, ' ').trim();
}

const scenarios = [
  { id: 'CP05', title: "Coach app v2: a teacher's disagreement opens as the card, and The teacher was right flags the report", run: async (page, ctx) => {
    await ctx.sql("insert into app_settings (key, value) values ('coach_disagreement_card', 'true'::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()");
    const id = await seed(ctx);
    try {
      await asRole(page, ctx, 'coach', 'coachV2');
      const w = watch(page);
      w.errors.length = 0; w.fivexx.length = 0;
      await page.goto(ctx.baseUrl + '/portal/coach/disagreements', { waitUntil: 'domcontentloaded' });
      const row = page.locator('a[href="/portal/coach/disagreements/' + id + '"]');
      await row.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('her request is not on the To do list'); });
      await row.click();
      const score = await text(page, 'reason-score');
      // b55b259388 (20 Nov, operator: never him or her): the line is "Score the teacher questions" (disagreements/copy.ts scoreSub).
      expect(/Score the teacher questions/.test(score) && /Details in B\./.test(score), 'the score reason is not the one line: ' + score.slice(0, 160));
      const pattern = await text(page, 'pattern');
      expect(/Is this a pattern\?/.test(pattern), 'no "Is this a pattern?" section');
      const box = await text(page, 'coaching-box');
      expect(/Coaching suggestion/.test(box), 'no coaching suggestion box');
      await page.getByTestId('coaching-box').getByRole('button', { name: /The teacher was right/ }).click();
      await page.getByText('✓ Report sent to the DC team for review.').waitFor({ state: 'visible', timeout: 15000 })
        .catch(() => { throw new Error('no "Report sent to the DC team" after The teacher was right'); });
      let flagged = '';
      for (let i = 0; i < 20 && flagged !== 't'; i++) {
        flagged = await ctx.sql("select coalesce((coach_plan->>'flagged')::boolean, false) from coach_visit_requests where id = " + q(id));
        if (flagged !== 't') await page.waitForTimeout(250);
      }
      expect(flagged === 't', 'the request row was not flagged (coach_plan.flagged = ' + flagged + ')');
      expect(!w.errors.length, 'uncaught page error — ' + w.errors[0]);
      expect(!w.fivexx.length, 'API returned ' + [...new Set(w.fivexx)].join(', '));
      return { request: id, score, flagged: true };
    } finally {
      await ctx.sql('delete from coach_visit_requests where id = ' + q(id));
    }
  } },
  // bd-tbprit.16 — "Add to my next visit" (coach_plan.addedToVisitAt) puts the request on the coach Home.
  { id: 'CP06', title: 'Coach app v2: a disagreement added to her next visit shows at the top of her disagreements list and opens its card', run: async (page, ctx) => {
    await ctx.sql("insert into app_settings (key, value) values ('coach_disagreement_card', 'true'::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()");
    const id = await seed(ctx);
    try {
      await ctx.sql("update coach_visit_requests set coach_plan = jsonb_build_object('addedToVisitAt', now()) where id = " + q(id));
      await asRole(page, ctx, 'coach', 'coachV2');
      const w = watch(page);
      w.errors.length = 0; w.fivexx.length = 0;
      await page.goto(ctx.baseUrl + '/portal/coach/disagreements', { waitUntil: 'domcontentloaded' });
      const box = await text(page, 'next-visit');
      expect(/For your next visit/.test(box), 'no "For your next visit" heading: ' + box.slice(0, 160));
      const row = page.getByTestId('next-visit').locator('a[href="/portal/coach/disagreements/' + id + '"]');
      await row.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('her request is not under For your next visit'); });
      await row.click();
      await page.waitForURL('**/portal/coach/disagreements/' + id, { timeout: 15000 });
      const score = await text(page, 'reason-score');
      expect(!w.errors.length, 'uncaught page error — ' + w.errors[0]);
      expect(!w.fivexx.length, 'API returned ' + [...new Set(w.fivexx)].join(', '));
      return { request: id, list: box, card: score.slice(0, 60) };
    } finally {
      await ctx.sql('delete from coach_visit_requests where id = ' + q(id));
    }
  } },
  // The seven-day clean-up took this lesson's recording (audio_url is empty): the card says so, and has nothing to play even
  // with every section open. Not run in a browser yet (@draft in the spec).
  { id: 'CP13', title: 'Coach app v2: the card of a lesson whose recording is not kept any more opens with its scores, says so, and offers nothing to play', run: async (page, ctx) => {
    await ctx.sql("insert into app_settings (key, value) values ('coach_disagreement_card', 'true'::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()");
    const id = await seed(ctx);
    const session = await ctx.sql('select coaching_session_id from coach_visit_requests where id = ' + q(id));
    const audio = await ctx.sql("select coalesce(audio_url, '') from coaching_sessions where id = " + q(session));
    try {
      await ctx.sql('update coaching_sessions set audio_url = null where id = ' + q(session));
      await asRole(page, ctx, 'coach', 'coachV2');
      const w = watch(page);
      w.errors.length = 0; w.fivexx.length = 0;
      await page.goto(ctx.baseUrl + '/portal/coach/disagreements/' + id, { waitUntil: 'domcontentloaded' });
      const gone = /The recording is not kept any more/;
      const where = await text(page, 'where-to-look');
      expect(gone.test(where) && /Performance by section/.test(where), '"Where to look" does not say that the recording is gone, or lost its sections: ' + where.slice(0, 200));
      const box = await text(page, 'coaching-box');
      expect(gone.test(box) && !/Listen to the whole lesson/.test(box), 'the coaching suggestion still sends the coach to the recording: ' + box.slice(0, 200));
      const sections = page.locator('[data-testid^="section-"] > button');
      const open = await sections.count();
      expect(open > 0, 'no sections on the card');
      for (let i = 0; i < open; i++) await sections.nth(i).click();
      const listen = await page.getByRole('button', { name: /Listen/ }).count();
      expect(listen === 0, 'the card still offers ' + listen + ' Listen button(s)');
      expect(!w.errors.length, 'uncaught page error — ' + w.errors[0]);
      expect(!w.fivexx.length, 'API returned ' + [...new Set(w.fivexx)].join(', '));
      return { request: id, sections: open, listen };
    } finally {
      if (audio) await ctx.sql('update coaching_sessions set audio_url = ' + q(audio.replace(/'/g, "''")) + ' where id = ' + q(session));
      await ctx.sql('delete from coach_visit_requests where id = ' + q(id));
    }
  } },
];

module.exports = scenarios;
