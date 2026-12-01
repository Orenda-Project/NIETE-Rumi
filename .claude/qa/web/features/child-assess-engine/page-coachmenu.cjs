// page-coachmenu — the coach's press-and-hold corner menu on the child's page (bd-q8wt5e.41.2): CT293.
'use strict';
const L = require('./lib.cjs');
const P = require('./_probe412.cjs');

const UR_NEW = 'یہ کام ختم کریں';
const UR_OLD = 'یہ حصہ ختم کریں';

// open the page coach-led (proctored, block rdf_manual cut to the Urdu letter names), get to a screen of the run, hold
// the corner 3 s with a real press, and read the menu's buttons
async function menuLabels(page, ctx, lang) {
  return L.phone(page, ctx, { mic: 'speech', init: P.probeInit() }, async (ph) => {
    const id = lang + '.letter_names5';
    await ph.open({ lang, block: 'rdf_manual', only: [id] });
    await P.drive(ph, (v) => ['instruction', 'practice', 'ready', 'running'].includes(v.phase), { what: 'a coach-led screen', ms: 90000 });
    const v = await ph.view();
    const zone = ph.page.locator('.sae-hold').first();
    await zone.waitFor({ state: 'visible', timeout: 10000 });
    const box = await zone.boundingBox();
    await ph.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await ph.page.mouse.down();
    await L.sleep(3400);
    await ph.page.mouse.up();
    const menu = ph.page.locator('.sae-coach-menu');
    await menu.waitFor({ state: 'visible', timeout: 5000 });
    const buttons = await menu.locator('button').allInnerTexts();
    await ph.shot('CT293-menu-' + lang);
    return { phase: v.phase, task: v.task && v.task.id, buttons: buttons.map((s) => s.trim()) };
  });
}

// the portal's own End this section (the coach page's button): its Urdu label in the copy the portal serves, found by
// walking the served bundle from the page's entry script through its chunks (LeaderAssess's copy)
async function portalEndSection(ctx) {
  const html = await (await fetch(ctx.baseUrl + '/portal/leader/assess')).text();
  const queue = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => new URL(m[1], ctx.baseUrl).href);
  const seen = new Set();
  while (queue.length && seen.size < 400) {
    const u = queue.shift();
    if (seen.has(u)) continue;
    seen.add(u);
    const js = await (await fetch(u)).text().catch(() => '');
    const m = /endSection:"([^"]*)"[^}]{0,200}?endSectionYes/.exec(js.replace(/endSection:"End this section"/, ''));
    if (js.includes('endSection:"' + UR_OLD + '"')) return { found: true, label: UR_OLD, in: new URL(u).pathname };
    for (const r of js.matchAll(/["'](\.\/[A-Za-z0-9_.-]+\.js|\/?assets\/[A-Za-z0-9_.-]+\.js)["']/g)) queue.push(/^\.\//.test(r[1]) ? new URL(r[1], u).href : new URL('/' + r[1].replace(/^\//, ''), ctx.baseUrl).href); // Vite: ./x.js beside the chunk, assets/x.js from the site root
    if (m && m[1] !== UR_OLD) return { found: false, label: m[1], in: new URL(u).pathname };
  }
  return { found: false, seen: seen.size };
}

const runs = {
  async CT293(page, ctx) {
    const onUr = await P.withSwitches(ctx, { sa_rdf_w3_forms: true, sa_rdf_manual: true, sa_r28_end_task_copy: true }, (b) => (b.ui || {}).r28_end_task_copy === true, () => menuLabels(page, ctx, 'ur'));
    L.expect(onUr.buttons.includes(UR_NEW), 'switch on, Urdu: the hold menu has no «' + UR_NEW + '»: ' + JSON.stringify(onUr.buttons));
    L.expect(!onUr.buttons.includes(UR_OLD), 'switch on, Urdu: the hold menu still reads «' + UR_OLD + '»: ' + JSON.stringify(onUr.buttons));
    const onEn = await P.withSwitches(ctx, { sa_rdf_w3_forms: true, sa_rdf_manual: true, sa_r28_end_task_copy: true }, (b) => (b.ui || {}).r28_end_task_copy === true, () => menuLabels(page, ctx, 'en'), { form: 'sa.coach.G3.A.en' });
    L.expect(onEn.buttons.includes('End this task'), 'switch on, English: no "End this task": ' + JSON.stringify(onEn.buttons));
    const portal = await portalEndSection(ctx);
    L.expect(portal.found, 'the portal\'s End this section does not read «' + UR_OLD + '»: ' + JSON.stringify(portal));
    // anything but JSON true is OFF ("true" the string), then no row at all
    const offStr = await P.withSwitches(ctx, { sa_rdf_w3_forms: true, sa_rdf_manual: true, sa_r28_end_task_copy: 'true' }, (b) => (b.ui || {}).r28_end_task_copy !== true, () => menuLabels(page, ctx, 'ur'));
    L.expect(offStr.buttons.includes(UR_OLD) && !offStr.buttons.includes(UR_NEW), 'row "true" (a string): the Urdu button is not «' + UR_OLD + '»: ' + JSON.stringify(offStr.buttons));
    const offEn = await P.withSwitches(ctx, { sa_rdf_w3_forms: true, sa_rdf_manual: true, sa_r28_end_task_copy: null }, (b) => (b.ui || {}).r28_end_task_copy !== true, () => menuLabels(page, ctx, 'en'), { form: 'sa.coach.G3.A.en' });
    L.expect(offEn.buttons.includes('End this task'), 'switch off, English: no "End this task": ' + JSON.stringify(offEn.buttons));
    const offUr = await P.withSwitches(ctx, { sa_rdf_w3_forms: true, sa_rdf_manual: true, sa_r28_end_task_copy: null }, (b) => (b.ui || {}).r28_end_task_copy !== true, () => menuLabels(page, ctx, 'ur'));
    L.expect(offUr.buttons.includes(UR_OLD) && !offUr.buttons.includes(UR_NEW), 'no row: the Urdu button is not «' + UR_OLD + '»: ' + JSON.stringify(offUr.buttons));
    return { on_ur: onUr, on_en: onEn.buttons, off_string_true_ur: offStr.buttons, off_no_row_ur: offUr.buttons, off_no_row_en: offEn.buttons, portal_end_section: portal };
  },
};

const order = { CT293: 20 };
module.exports = { runs, order };
