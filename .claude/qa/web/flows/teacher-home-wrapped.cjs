// teacher-home-wrapped — TH26/TH27 (queue #499, 8b68137d): Taleemabad Wrapped, the teacher's own 2026 in counts, behind
// portal_teacher_wrapped (off by default; the page also needs the teacher app v2). The switch is REAL (app_settings on
// this run's database), the counts are read live by GET /api/portal/me/wrapped for the signed-in teacher, and the switch
// is put back afterwards. The public share page (portal_wrapped_public) stays off, so no share link may be handed out.
// Gherkin by hand in tests/features/web/teacher-home.feature; joined to the generated driver by gen_page_features.py (EXTRA).
'use strict';
const { DEMO, expect, asRole, watch } = require('../lib.cjs');

const e164 = (p) => '92' + p.slice(1);
const q = (s) => (s === null || s === undefined ? 'null' : "'" + String(s).replace(/'/g, "''") + "'");
// Home draws the Wrapped row inside HomeActivity, which only renders with Home's data, i.e. with portal_teacher_home_card
// on (pages/Home.tsx useHomeData(sw.card)). With the card off the row never shows, whatever the Wrapped switch says.
const KEYS = ['portal_teacher_wrapped', 'portal_wrapped_public', 'portal_teacher_home_card'];

async function withWrapped(ctx, on, body) {
  const before = {};
  for (const k of KEYS) before[k] = await ctx.sql('select value::text from app_settings where key = ' + q(k));
  const set = (k, json) => ctx.sql('insert into app_settings (key, value) values (' + q(k) + ', ' + q(json) + "::jsonb) "
    + 'on conflict (key) do update set value = excluded.value, updated_at = now()');
  try {
    await set('portal_teacher_wrapped', on ? 'true' : 'false');
    await set('portal_wrapped_public', 'false');
    await set('portal_teacher_home_card', 'true');
    return await body();
  } finally {
    for (const k of KEYS) {
      if (before[k]) await set(k, before[k]);
      else await ctx.sql('delete from app_settings where key = ' + q(k));
    }
  }
}

const getJson = (page, url) => page.evaluate((u) => fetch(u, { credentials: 'include' }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })), url);
const healthy = (w) => { expect(!w.errors.length, 'page error: ' + w.errors.join(' | ')); expect(!w.fivexx.length, '5xx: ' + w.fivexx.join(' | ')); };

// /config says what the switch is now (the dashboard reads app_settings without a cache on this lane, but wait anyway)
async function configSays(page, want) {
  for (const end = Date.now() + 30000; Date.now() < end; await page.waitForTimeout(1000)) {
    const c = await getJson(page, '/api/portal/config');
    if (c.body && c.body.features && c.body.features.teacherWrapped === want) return;
  }
  throw new Error('/config never said teacherWrapped ' + want);
}

module.exports = [
  { id: 'TH26', title: 'Teacher app v2: with Wrapped on, Home has "My 2026 Wrapped" and it opens her own year in counts', run: (page, ctx) =>
    withWrapped(ctx, true, async () => {
      await asRole(page, ctx, 'teacher', 'teacherV2');
      await configSays(page, true);
      const name = (await ctx.sql('select name from users where phone_number = ' + q(e164(DEMO.teacher)))).split('\n')[0] || '';
      const first = name.trim().split(/\s+/)[0] || null;
      const w = watch(page);
      await page.goto(ctx.baseUrl + '/portal/teacher', { waitUntil: 'domcontentloaded' });
      const row = page.getByText('My 2026 Wrapped', { exact: true }).first();
      await row.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('Home has no "My 2026 Wrapped" row'); });
      await row.click();
      await page.waitForURL(/\/portal\/teacher\/wrapped$/, { timeout: 15000 });
      const shown = page.getByTestId('wrapped-story').or(page.getByTestId('wrapped-empty')).first();
      await shown.waitFor({ state: 'visible', timeout: 20000 }).catch(() => { throw new Error('the Wrapped page drew neither the story nor the empty state'); });
      const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      const api = await getJson(page, '/api/portal/me/wrapped');
      expect(api.status === 200 && api.body && api.body.success, 'GET /me/wrapped answered ' + api.status);
      expect(api.body.firstName === first, 'the page is not addressed to her first name: ' + JSON.stringify(api.body.firstName) + ' vs ' + JSON.stringify(first));
      expect(api.body.shareUrl == null, 'a share link was handed out with the public page switched off: ' + api.body.shareUrl);
      expect(!/%/.test(text), 'the Wrapped page shows a percentage: ' + text.slice(0, 300));
      if (!api.body.empty) expect(text.includes(first ? 'Hi ' + first : 'Hi'), 'the story does not greet her by her first name: ' + text.slice(0, 200));
      healthy(w);
      return { firstName: api.body.firstName, year: api.body.year, empty: !!api.body.empty, cards: (api.body.cards || []).map((c) => c.kind + ':' + c.n), shareUrl: api.body.shareUrl };
    }) },

  { id: 'TH27', title: 'Teacher app v2: with Wrapped off, Home has no Wrapped row and her Wrapped is not served', run: (page, ctx) =>
    withWrapped(ctx, false, async () => {
      await asRole(page, ctx, 'teacher', 'teacherV2');
      await configSays(page, false);
      const w = watch(page);
      await page.goto(ctx.baseUrl + '/portal/teacher', { waitUntil: 'domcontentloaded' });
      await page.getByTestId('home-activity').or(page.getByRole('navigation')).first().waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const rows = await page.getByText('My 2026 Wrapped', { exact: true }).count();
      expect(rows === 0, 'Home shows "My 2026 Wrapped" with the switch off');
      const api = await getJson(page, '/api/portal/me/wrapped');
      expect(api.status === 404, 'GET /me/wrapped answered ' + api.status + ' with the switch off, not 404');
      healthy(w);
      return { homeRow: rows, api: api.status };
    }) },
];
