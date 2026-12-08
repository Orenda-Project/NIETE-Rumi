// lessons-own612 — the steps of the "Make my own" scenarios on a grades 6–12 chapter (MKO01–03, OWN04, OWN06, OWN12,
// OWN15, OWN16) and of those that need one of her own plans MADE (OWN01, OWN13, OWN14, RLP01, RATE01, SHF01/02/04)
// (bd-kbo9h0.31.14). Not a feature: teacher-lessons-own.cjs builds it with its own walk and wires each scenario to it.
//
// The chapters are the sandbox's own rows lessons-seed.cjs puts in (Grade 8 General Science c01, Grade 7 General
// Science c01, Grade 10 Chemistry c05). A plan is made by the run's worker with the model; its answer is a recorded
// cassette (.claude/qa/fixtures/cassettes). A Then the portal does not meet is collected and the scenario FAILS with
// every unmet Then named, after the rest has been checked.
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = function own612({ L, OWN, okBtn, makeBtn, walkToCheck, makePlan, madeOr, stepOf, T }) {
  const G8 = { grade: 8, subject: 'General Science', chapter: 'c01' };
  const G10 = { grade: 10, subject: 'Chemistry', chapter: 'c05' };
  const ownAt = (c, seg, extra = '') => OWN + '?grade=' + c.grade + '&subject=' + encodeURIComponent(c.subject) + '&chapter=' + c.chapter
    + (seg ? '&seg=' + encodeURIComponent(seg) : '') + extra;
  const G8_LESSON = 'grade_8_general_science.c01.p008-008'; // not the chapter's last: its next is p.9-11
  const G8_OTHER = 'grade_8_general_science.c01.p012-013';
  const G10_MIXED = 'grade_10_chemistry.c05.p068-068'; // FBISE SLOs: Summative and Formative
  const G10_PLAIN = 'grade_10_chemistry.c05.p063-064';
  const GRADES_1_5_WAYS = /Teach at each child.s level|Things → pictures → numbers|Sounds first/;

  // Then-collector: each unmet Then is named; the scenario fails once, with all of them, at the end.
  function thens() {
    const miss = [];
    return {
      check(ok, what) { if (!ok) miss.push(what); return ok; },
      done(result) { L.expect(!miss.length, miss.join(' · ')); return result; },
      miss,
    };
  }
  const segOf = async (ctx, id) => {
    const r = await ctx.sql('select menu_title, subtopic_title, printed_page_start, printed_page_end, next_segment_id from niete_lp612_segments where segment_id = ' + L.q(id));
    L.expect(r, id + ' is not in the run database (lessons-seed.cjs)');
    const [menu, sub, a, b, next] = r.split('|');
    return { menu, sub, a: Number(a), b: Number(b), next };
  };
  // the page is on step `target`; walk there from where it is, picking the first choice where none is picked
  async function walkTo(page, target, pick = {}) {
    const walked = [];
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(600);
      const step = stepOf(page);
      if (step === target) return walked;
      if (await makeBtn(page).count()) throw new Error('reached "Your plan" without passing step ' + target + ' (walked ' + walked.join(' → ') + ')');
      walked.push(step);
      const opts = page.locator('main [role="radio"], main [role="checkbox"]');
      if (pick[step]) await opts.filter({ hasText: pick[step] }).first().click();
      else if (await opts.count()) {
        const on = await page.locator('main [role="radio"][aria-checked="true"], main [role="checkbox"][aria-checked="true"]').count();
        if (!on) await opts.first().click();
      }
      await page.waitForTimeout(400);
      L.expect(!(await okBtn(page).isDisabled()), 'OK is off on step ' + step);
      await okBtn(page).click();
    }
    throw new Error('never reached step ' + target + ' (walked ' + walked.join(' → ') + ')');
  }
  const mainText = async (page) => page.locator('main').innerText();
  // each choice's words (a ticked row starts with its ✓ mark, which is not a word)
  const optionRows = async (page) => (await page.locator('main [role="radio"], main [role="checkbox"]').allInnerTexts()).map((x) => x.replace(/^[✓\s]+/, ''));
  const posted = (made) => (made.body && made.body.answers) || {};

  // Her newest own plan row since `since`.
  async function newestOwn(ctx, since) {
    const r = await ctx.sql('select id, status, coalesce(r2_key, \'\'), coalesce(error_code, \'\') from niete_lp612_own_plans where user_id = '
      + L.q(await T(ctx)) + ' and created_at >= ' + L.q(since) + '::timestamptz order by created_at desc limit 1');
    if (!r) return null;
    const [id, status, key, error] = r.split('|');
    return { id, status, key, error };
  }
  async function ownRow(ctx, id) {
    if (!/^[0-9a-f-]{36}$/.test(id)) return null;
    const r = await ctx.sql('select id, status, coalesce(r2_key, \'\'), coalesce(error_code, \'\') from niete_lp612_own_plans where id = ' + L.q(id));
    if (!r) return null;
    const [rid, status, key, error] = r.split('|');
    return { id: rid, status, key, error };
  }
  // The text of a stored plan file: the run's own file store (<run>/r2/objects/<bucket>/<key>), the bucket the bot uses.
  function storedFile(ctx, key) {
    const env = fs.readFileSync(path.join(ctx.runDir, 'src', '.env'), 'utf8');
    const bucket = ((env.match(/^R2_BUCKET_NAME=(.*)$/m) || [])[1] || '').replace(/["']/g, '').trim();
    const f = path.join(ctx.runDir, 'r2', 'objects', bucket, key);
    L.expect(fs.existsSync(f), 'her plan file ' + key + ' is not in the run\'s file store');
    return fs.readFileSync(f);
  }
  async function pdfText(ctx, key) {
    // pdf-parse is a bot dependency: this checkout's bot/node_modules, else the run's own bot (<run>/src/bot) — a worktree
    // that never ran `npm ci` in bot/ has none of its own (bd-kbo9h0.31.24)
    const pp = require(require.resolve('pdf-parse', { paths: [path.join(__dirname, '..', '..', '..', '..', 'bot'), path.join(ctx.runDir, 'src', 'bot')] }));
    const buf = storedFile(ctx, key);
    if (typeof pp === 'function') return (await pp(buf)).text;
    if (pp.PDFParse) return (await new pp.PDFParse({ data: buf }).getText()).text;
    return (await (pp.default || pp)(buf)).text;
  }
  const docJson = (ctx, key) => JSON.parse(storedFile(ctx, key.replace(/\.pdf$/, '.json')).toString('utf8'));
  // a 6–12 document's lesson id names the pages it was made from: grade_8_general_science.c01.p008-011 → [8, 11]
  const pagesOf = (id) => { const m = /\.p(\d+)-(\d+)$/.exec(String(id || '')); return m ? [Number(m[1]), Number(m[2])] : null; };
  const docJson612 = (ctx, key) => JSON.parse(storedFile(ctx, key.replace(/\.pdf$/, '.lp.json')).toString('utf8'));

  // Make her plan from "Your plan" and wait for it: { made, row, blocked } (blocked = the cassette explains a failure).
  async function makeAndWait(page, ctx, done) {
    const since = await ctx.sql('select now()::text');
    const mark = L.logMark(ctx, 'worker.log');
    // "Your note was not used." is a toast shown as Preparing opens: watched from the tap, not after the plan is made
    const dropped = page.getByText('Your note was not used.').first().waitFor({ timeout: 20000 }).then(() => true, () => false);
    const made = await makePlan(page);
    L.expect(made.preparing, 'Make my plan did not open Preparing: ' + made.at + ' (' + made.status + ')');
    made.noteDropped = await dropped;
    // her plan is the one Preparing opened on (render=<own id>); the same answers again open the plan she already has
    const rid = new URL(ctx.baseUrl + made.at).searchParams.get('render');
    const mine = async () => (rid && await ownRow(ctx, rid)) || newestOwn(ctx, since);
    let b;
    try { b = await madeOr(page, ctx, mark, done); } catch (e) {
      const r = await mine(); // a plan the product refused: say what its row says
      if (r && r.status === 'failed') e.message = 'her plan was not made: the worker refused it (' + (r.error || 'no code') + ') — ' + e.message;
      throw e;
    }
    const row = await mine();
    return { made, row, blocked: b && b.blocked };
  }

  // ---------------------------------------------------------------------------------------------------------------
  async function MKO01(page, ctx) {
    const t = thens();
    await L.goFor(page, ctx, ownAt(G8, G8_LESSON), /^\/api\/portal\/lp612\/lessons(\?|$)/, 'Make my own on Grade 8 General Science');
    await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
    await walkTo(page, 'purpose');
    const p = await L.seeText(page, /What is this lesson for\?/, 'the purpose step');
    const rows = (await optionRows(page)).map((x) => x.split('\n')[0].trim());
    t.check(['Teach new', 'Revise', 'Re-teach'].every((x) => rows.includes(x)), '"What is this lesson for?" does not offer Teach new, Revise and Re-teach (offers ' + JSON.stringify(rows) + ')');
    t.check(!/Board exam practice/.test(p), 'a Grade 8 lesson is offered Board exam practice');
    const picked = await page.locator('main [role="radio"][aria-checked="true"]').allInnerTexts();
    t.check(await okBtn(page).isDisabled(), 'OK is on before she picks a purpose (already picked: ' + JSON.stringify(picked.map((x) => x.split('\n')[0])) + ')');
    await page.getByTestId('own-opt-revise').click();
    await page.waitForTimeout(400);
    await okBtn(page).click();
    await walkTo(page, 'way');
    const ways = (await optionRows(page)).map((x) => x.trim());
    t.check(/^Demonstration or practical/.test(ways[0] || '') && /Suggested for your class/.test(ways[0] || ''),
      'the teaching ways do not start with "Demonstration or practical", marked suggested (first: ' + JSON.stringify(ways[0]) + ')');
    const k5Way = ways.join('\n').match(GRADES_1_5_WAYS);
    t.check(!k5Way, 'a grades 1–5 way is offered on Grade 8: ' + JSON.stringify(k5Way && k5Way[0]));
    await walkToCheck(page);
    const made = await makePlan(page);
    const a = posted(made);
    t.check(a.way === 'practical' && a.purpose === 'revise', 'POST /lp612/own carries way ' + a.way + ' and purpose ' + a.purpose + ', not practical / revise');
    t.check(made.preparing, 'Preparing did not open on her plan: ' + made.at + ' (' + made.status + ')');
    return t.done({ ways: ways.slice(0, 3), posted: { way: a.way, purpose: a.purpose }, at: made.at });
  }

  async function MKO02(page, ctx) {
    const t = thens();
    await L.goFor(page, ctx, ownAt(G10, G10_PLAIN), /^\/api\/portal\/lp612\/lessons(\?|$)/, 'Make my own on Grade 10 Chemistry');
    await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
    await walkTo(page, 'purpose');
    const rows = (await optionRows(page)).map((x) => x.split('\n')[0].trim());
    t.check(rows.includes('Board exam practice'), 'Board exam practice is not offered (offers ' + JSON.stringify(rows) + ')');
    if (rows.includes('Board exam practice')) {
      await page.getByTestId('own-opt-board').click();
      await page.waitForTimeout(400);
      await okBtn(page).click();
      await walkTo(page, 'way');
      const ways = (await optionRows(page)).map((x) => x.trim());
      t.check(/^Past-paper practice/.test(ways[0] || '') && /Suggested for your class/.test(ways[0] || ''),
        '"Past-paper practice" is not the first teaching way, marked suggested (first: ' + JSON.stringify(ways[0]) + ')');
      return t.done({ ways: ways.slice(0, 3) });
    }
    return t.done({});
  }

  async function MKO03(page, ctx) {
    const t = thens();
    const slo = await (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/slo/' + encodeURIComponent(G10_MIXED))).json();
    L.expect(slo && slo.mixed, 'GET /lp612/own/slo/' + G10_MIXED + ' does not say the lesson is mixed: ' + JSON.stringify(slo));
    await L.goFor(page, ctx, ownAt(G10, G10_MIXED), /^\/api\/portal\/lp612\/lessons(\?|$)/, 'Make my own on a mixed Grade 10 lesson');
    await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
    // she answers through the teaching way and taps OK; the outcomes question is wherever the page puts it
    const walked = await walkTo(page, 'focus');
    t.check(walked.includes('way'), '"Which outcomes first?" comes after ' + walked.join(' → ') + ', not after the teaching way');
    const f = await L.seeText(page, /Which outcomes first\?/, 'the outcomes step');
    const rows = (await optionRows(page)).map((x) => x.trim());
    const sum = rows.find((x) => /Board exam/.test(x)) || '';
    const form = rows.find((x) => /Classroom/.test(x)) || '';
    t.check(sum && form, '"Which outcomes first?" does not offer Board exam and Classroom (offers ' + JSON.stringify(rows) + ')');
    t.check((slo.summative || []).every((c) => sum.includes(c)) && (slo.formative || []).every((c) => form.includes(c)),
      'the choices do not carry their SLO codes (Summative ' + JSON.stringify(slo.summative) + ', Formative ' + JSON.stringify(slo.formative)
      + '; the step reads ' + JSON.stringify(f.match(/Which outcomes first\?[\s\S]{0,160}/)[0].replace(/\s+/g, ' ')) + ')');
    await page.getByTestId('own-opt-summative').click();
    await page.waitForTimeout(400);
    await okBtn(page).click();
    await walkToCheck(page);
    const made = await makePlan(page);
    t.check(posted(made).focus === 'summative', 'POST /lp612/own carries focus ' + JSON.stringify(posted(made).focus) + ', not summative');
    // a lesson that is not mixed: OK on the teaching way goes straight to "Your plan"
    await L.goFor(page, ctx, ownAt(G10, G10_PLAIN), /^\/api\/portal\/lp612\/lessons(\?|$)/, 'Make my own on a Grade 10 lesson that is not mixed');
    await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
    await walkTo(page, 'way');
    await okBtn(page).click();
    await page.waitForTimeout(1200);
    t.check(stepOf(page) === 'check' && await makeBtn(page).count(), 'OK on the teaching way of a lesson that is not mixed opened step ' + stepOf(page) + ', not "Your plan"');
    return t.done({ walked, focus: posted(made).focus });
  }

  // The next-lesson choice on step 1 (grades 6–12): what the page offers under her lesson.
  async function extendOffer(page) {
    const text = await mainText(page);
    const btn = page.getByTestId('own-pg-next');
    return { text, btn: (await btn.count()) ? (await btn.innerText()).trim() : null };
  }

  async function OWN15(page, ctx) {
    const t = thens();
    const me = await segOf(ctx, G8_LESSON);
    const nx = await segOf(ctx, me.next);
    await L.goFor(page, ctx, ownAt(G8, G8_LESSON), /^\/api\/portal\/lp612\/lessons(\?|$)/, 'Make my own on Grade 8 General Science');
    await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
    const o = await extendOffer(page);
    t.check(o.btn && /Add the next lesson.s pages/.test(o.btn), '"Add the next lesson\'s pages" is not shown under her lesson');
    t.check(o.text.includes(nx.menu) || o.text.includes(nx.sub), '"Add the next lesson\'s pages" does not name the next lesson ("' + nx.menu + '"; it reads ' + JSON.stringify(o.btn) + ')');
    t.check(/No, just these pages/.test(o.text), '"No, just these pages" is not shown, chosen or otherwise');
    if (o.btn) await page.getByTestId('own-pg-next').click();
    await page.waitForTimeout(800);
    const chips = await page.getByTestId('own-ext').innerText().catch(() => '');
    t.check(/Cover more in one period/.test(chips) && /Double period/.test(chips), 'it does not offer "Cover more in one period" and "Double period" (reads ' + JSON.stringify(chips) + ')');
    if (!/Double period/.test(chips)) return t.done({});
    await page.getByTestId('own-ext').getByText('Double period', { exact: true }).click();
    await page.waitForTimeout(600);
    await walkToCheck(page);
    const check = await L.seeText(page, /Your plan/, 'the check screen');
    const row = (check.match(/Next lesson\s*\n\s*([^\n]+)\s*\n\s*([^\n]+)/) || []);
    t.check(row[1] && /Double period/.test(row[1]), 'the check screen does not show Next lesson: Double period (' + JSON.stringify(row.slice(1)) + ')');
    t.check(row[2] && (row[2].includes(nx.menu) || row[2].includes(nx.sub)), 'the check screen\'s Next lesson does not name the next lesson "' + nx.menu + '" (reads ' + JSON.stringify(row[2]) + ')');
    const r = await makeAndWait(page, ctx, 'the next-lesson offer, its two shapes, Double period on the check screen');
    const ext = posted(r.made).extend || {};
    t.check(ext.shape === 'double' && ext.next === me.next, 'POST /lp612/own does not ask for the next lesson as a double period: ' + JSON.stringify(ext));
    if (r.blocked) return t.miss.length ? t.done({}) : { blocked: r.blocked };
    // her plan's document (stored beside its PDF): the pages it was made from and its length
    const doc = docJson612(ctx, r.row.key);
    const span = pagesOf(doc.lesson_id);
    t.check(span && span[0] === me.a && span[1] === nx.b, 'her plan is not made from both lessons\' pages p.' + me.a + '-' + nx.b + ' (it is ' + doc.lesson_id + ')');
    t.check(doc.period_minutes === 80, 'her plan is not two periods long: ' + doc.period_minutes + ' min');
    return t.done({ lesson: doc.lesson_id, minutes: doc.period_minutes, extend: ext });
  }

  async function OWN04(page, ctx) {
    const t = thens();
    await L.goFor(page, ctx, ownAt(G8, G8_LESSON), /^\/api\/portal\/lp612\/lessons(\?|$)/, 'Make my own on Grade 8 General Science');
    await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
    await page.getByTestId('own-pg-next').click();
    await page.getByTestId('own-ext').getByText('Cover more in one period', { exact: true }).click();
    await page.waitForTimeout(600);
    L.expect(/[?&]ext=one_period/.test(page.url()), '"Cover more in one period" was not taken: ' + L.pathOf(page));
    // she picks a different lesson
    await page.getByTestId('own-pg-change').click();
    await page.waitForTimeout(600);
    const other = await segOf(ctx, G8_OTHER);
    await page.locator('main [data-radio-key="' + G8_OTHER + '"]').click();
    await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
    await page.waitForTimeout(600);
    const at = L.pathOf(page);
    t.check(at.includes('seg=' + encodeURIComponent(G8_OTHER)), 'the other lesson was not picked: ' + at);
    t.check(!/[?&]ext=/.test(at) && !(await page.getByTestId('own-ext').count()), 'the next-lesson choice rides on the new lesson: ' + at);
    const no = page.locator('main [role="radio"][aria-checked="true"]').filter({ hasText: 'No, just these pages' });
    t.check(await no.count(), '"No, just these pages" is not chosen again (the page has no such choice: ' + JSON.stringify((await mainText(page)).replace(/\s+/g, ' ').slice(0, 200)) + ')');
    return t.done({ at });
  }

  async function OWN06(page, ctx) {
    const t = thens();
    await L.go(page, ctx, '/portal/teacher/lessons/new?pick=own');
    await page.getByText('From a learning goal').first().click();
    await page.getByText('Select grade and subject', { exact: true }).first().click();
    await page.getByText('Grade 7', { exact: true }).first().click();
    await page.getByText('General Science', { exact: true }).first().click();
    await page.waitForURL(/step=goal/, { timeout: 15000 });
    await page.getByTestId('own-goal-search').waitFor({ timeout: 15000 });
    await page.waitForTimeout(1500);
    const chapters = (await ctx.sql("select distinct chapter_title from niete_lp612_segments where is_current and grade = 7 and subject = 'General Science'")).split('\n').filter(Boolean);
    const body = await mainText(page);
    const goals = await page.locator('main [role="radio"]').allInnerTexts();
    t.check(goals.length > 1, 'her grade\'s learning goals are not listed (' + goals.length + ' rows)');
    t.check(!(await page.locator('[data-testid^="own-goal-group-"]').count()), 'the goals are grouped under headings');
    const named = chapters.filter((c) => body.includes(c));
    t.check(!named.length, 'a chapter name shows on the goal list: ' + JSON.stringify(named.map((c) => (body.split('\n').find((l) => l.includes(c)) || c).trim())));
    // "Search goals" narrows the list
    const word = (goals[0] || '').split(/\s+/).find((w) => w.length >= 5) || '';
    await page.getByTestId('own-goal-search').fill(word);
    await page.waitForTimeout(800);
    const hits = await page.locator('main [role="radio"]').allInnerTexts();
    t.check(hits.length >= 1 && hits.length < goals.length && hits.every((h) => h.toLowerCase().includes(word.toLowerCase())),
      '"Search goals" with ' + JSON.stringify(word) + ' did not narrow the list (' + goals.length + ' → ' + hits.length + ')');
    return t.done({ goals: goals.length, search: { word, hits: hits.length } });
  }

  async function OWN12(page, ctx) {
    const t = thens();
    const NOTE = 'observe the moon with the naked eye';
    await L.goFor(page, ctx, ownAt(G8, G8_LESSON), /^\/api\/portal\/lp612\/lessons(\?|$)/, 'Make my own on Grade 8 General Science');
    await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
    await walkToCheck(page);
    await page.getByTestId('own-note').fill(NOTE);
    const r = await makeAndWait(page, ctx, 'her book-path note is sent');
    t.check(r.made.body && JSON.stringify(r.made.body).includes(NOTE), 'POST /lp612/own does not carry her note');
    t.check(!r.made.noteDropped, 'a book-path note with an everyday lesson word shows "Your note was not used."');
    if (r.blocked) return t.miss.length ? t.done({}) : { blocked: r.blocked };
    const doc = JSON.stringify(docJson612(ctx, r.row.key)).toLowerCase();
    t.check(/moon/.test(doc) && /naked eye/.test(doc), 'her plan does not follow her note (no moon and naked-eye observing in it)');
    // a goal start, a note holding a blocked word: still made, and told her note was not used
    await L.withSettings(ctx, { portal_lp_own_goal_start: [await T(ctx)] }, async () => {
      await L.go(page, ctx, ownAt(G8, null));
      await page.getByText('Start from a learning goal or topic').first().click();
      await page.locator('main [role="radio"]').first().waitFor({ timeout: 15000 });
      await page.locator('main [role="radio"]').first().click();
      await page.waitForTimeout(600);
      await okBtn(page).click();
      await walkToCheck(page);
      await page.getByTestId('own-note').fill(NOTE);
      const since = await ctx.sql('select now()::text');
      const mark = L.logMark(ctx, 'worker.log');
      const made = await makePlan(page);
      const dropped = await page.getByText('Your note was not used.').first().waitFor({ timeout: 8000 }).then(() => true, () => false);
      t.check(made.preparing, 'a goal start with a blocked-word note did not open Preparing: ' + made.at + ' (' + made.status + ')');
      t.check(dropped, 'a goal start\'s blocked-word note did not say "Your note was not used."');
      const b = made.preparing ? await madeOr(page, ctx, mark, 'the goal start opens Preparing and says her note was not used') : null;
      const row = await newestOwn(ctx, since);
      if (b && b.blocked && !t.miss.length) throw Object.assign(new Error('__blocked__'), { blocked: b.blocked });
      t.check(row && row.status === 'ready', 'the goal-start plan was not made (' + JSON.stringify(row) + ')');
    }).catch((e) => { if (e.blocked) t.blockedWhy = e.blocked; else throw e; });
    if (t.blockedWhy) return { blocked: t.blockedWhy };
    return t.done({ book: r.row.id });
  }

  async function OWN16(page, ctx, { G9_SEG }) {
    const t = thens();
    await L.go(page, ctx, OWN + '?grade=9&subject=Biology&chapter=c05&seg=' + encodeURIComponent(G9_SEG));
    await L.seeText(page, /Mitosis/, 'Make my own on the chapter\'s only (last) lesson');
    await page.waitForTimeout(1000);
    t.check(!(await page.getByTestId('own-pg-next').count()) && !/Add the next lesson.s pages/.test(await mainText(page)), '"Add the next lesson\'s pages" shows on the chapter\'s last lesson');
    await walkToCheck(page);
    const r = await makeAndWait(page, ctx, 'no "Add the next lesson\'s pages" on the chapter\'s last lesson');
    t.check(!(r.made.body && (r.made.body.ext || posted(r.made).ext)), 'the plan asks for a next lesson: ' + JSON.stringify(r.made.body).slice(0, 200));
    if (r.blocked) return t.miss.length ? t.done({}) : { blocked: r.blocked };
    const me = await segOf(ctx, G9_SEG);
    const doc = docJson612(ctx, r.row.key);
    const span = pagesOf(doc.lesson_id);
    t.check(span && span[0] === me.a && span[1] === me.b, 'her plan does not cover that lesson\'s pages only (p.' + me.a + '-' + me.b + '; it is ' + doc.lesson_id + ')');
    t.check(doc.period_minutes === 40, 'her plan is not one period long: ' + doc.period_minutes + ' min');
    return t.done({ lesson: doc.lesson_id, minutes: doc.period_minutes });
  }

  // ---- grades 1–5 plans of her own -------------------------------------------------------------------------------
  // OWN01's last Then: the plan she gets names her pages in its header (the PDF's first line: "GRADE 4 · Math · … p.75-78").
  async function headerNames(ctx, row, f, last) {
    const head = (await pdfText(ctx, row.key)).trim().split('\n').slice(0, 2).join(' ');
    return { ok: new RegExp('p\\.\\s?' + f + '\\s?[-–]\\s?' + last + '\\b').test(head), head };
  }

  // Walk a grades 1–5 day to "Your plan" with these answers and make it; { made, row, blocked }.
  async function k5Plan(page, ctx, day, pick, note, done) {
    await L.go(page, ctx, day);
    await page.getByTestId('own-pg-from').waitFor({ timeout: 15000 });
    await walkToCheck(page, pick || {});
    if (note) await page.getByTestId('own-note').fill(note);
    return makeAndWait(page, ctx, done);
  }

  async function OWN13(page, ctx, { K5_DAYS }) {
    const t = thens();
    // a Grade 3 Math day, no board ticked, a class over 70
    const a = await k5Plan(page, ctx, K5_DAYS[0], { size: 'More than 70' }, null, 'her grade 3 day with a class over 70 reaches Preparing');
    if (a.blocked) return { blocked: a.blocked };
    const res = (posted(a.made).resources || []);
    L.expect(!res.includes('board') && posted(a.made).size === 'over70', 'her answers are not "no board, over 70": ' + JSON.stringify(posted(a.made)));
    // Change this plan: You do, "Let children do You Do in pairs"
    await page.getByTestId('own-change-entry').first().click();
    await page.getByTestId('own-change').waitFor({ timeout: 15000 });
    await page.getByTestId('own-part-you_do').click();
    await page.getByTestId('own-change-text').fill('Let children do You Do in pairs');
    const since = await ctx.sql('select now()::text');
    const mark = L.logMark(ctx, 'worker.log');
    await page.getByTestId('own-change-send').click();
    await page.waitForURL(/\/lessons\/preparing/, { timeout: 20000 }).catch(() => {});
    const refused = await page.getByRole('alert').allInnerTexts();
    if (/\/lessons\/preparing/.test(page.url())) {
      const b = await madeOr(page, ctx, mark, 'her first plan is made and the You do change is sent');
      if (b) return { blocked: b.blocked };
      const ch = await newestOwn(ctx, since);
      const you = JSON.stringify(docJson(ctx, ch.key).youDo || {});
      t.check(!/\bpairs?\b|partner|board|slate/i.test(you), 'the changed plan\'s You Do has ' + JSON.stringify((you.match(/[^.]{0,60}\b(pairs?|partner|board|slates?)\b[^.]{0,40}/i) || [''])[0]));
      t.check(/each child|on (her|his|their) own|alone|by (her|him|them)self|individual/i.test(you), 'the changed plan\'s You Do does not have each child working alone in her book');
    } else {
      t.check(false, 'the You do change was refused, not made: ' + JSON.stringify(refused));
    }
    // another Grade 3 day: a note asking to skip I do → still I Do/We Do/You Do, and "Your note was not used."
    const b = await k5Plan(page, ctx, K5_DAYS[1], {}, 'Skip the I do part, there is no time', 'a note asking to skip I do reaches Preparing');
    t.check(b.made.noteDropped, 'a note asking to skip a part did not say "Your note was not used."');
    if (b.blocked) return t.miss.length ? t.done({}) : { blocked: b.blocked };
    const doc = docJson(ctx, b.row.key);
    t.check(doc.iDo && doc.weDo && doc.youDo, 'the plan made with "Skip the I do part" lacks ' + ['iDo', 'weDo', 'youDo'].filter((k) => !doc[k]).join(', '));
    // a note that is not a cram ask: no "note was not used"
    const c = await k5Plan(page, ctx, K5_DAYS[0], {}, 'They can\'t memorize tables, use objects', 'a note about objects reaches Preparing');
    t.check(!c.made.noteDropped, '"They can\'t memorize tables, use objects" said "Your note was not used."');
    if (c.blocked) return t.miss.length ? t.done({}) : { blocked: c.blocked };
    return t.done({ first: a.row.id, skip: b.row.id, objects: c.row.id });
  }

  async function RLP01(page, ctx, { K5_DAYS }) {
    const t = thens();
    const r = await k5Plan(page, ctx, K5_DAYS[2], {}, null, 'her answers reach Make my plan and Preparing opens');
    if (r.blocked) return { blocked: r.blocked };
    const lesson = await ctx.sql('select lesson_id from niete_lp612_own_plans where id = ' + L.q(r.row.id));
    const title = (await L.bodyText(page)).split('\n').map((x) => x.trim()).find((x) => x && !/^(Home|Lesson Plans|Digital Coaching|Training|More)$/.test(x));
    await L.go(page, ctx, '/portal/teacher/lessons');
    const recent = await L.seeText(page, /Recent Lesson Plans/, 'Lesson Plans');
    const link = page.locator('main a').filter({ hasText: title }).first();
    t.check(await link.count(), 'Recent Lesson Plans does not list her plan "' + title + '": ' + JSON.stringify(recent.slice(0, 300)));
    if (!(await link.count())) return t.done({});
    const href = await link.getAttribute('href');
    t.check(!/[?&]segment=|grade_\d+_[a-z_]+\.c\d/.test(href || '') && /grade=5/.test(href || '') , 'the Recent row is not a grades 1–5 plan link: ' + href);
    await link.click();
    await page.waitForTimeout(4000);
    const body = await L.bodyText(page);
    t.check(!/not in the catalogue/i.test(body), 'reopening says "' + (body.match(/[^\n]*not in the catalogue[^\n]*/i) || [''])[0] + '"');
    t.check(/Download PDF|Change this plan/.test(body) && body.includes(title), 'the grades 1–5 plan did not open again (' + L.pathOf(page) + ')');
    return t.done({ lesson, href });
  }

  async function RATE01(page, ctx, { K5_DAYS }) {
    const t = thens();
    const r = await k5Plan(page, ctx, K5_DAYS[3], {}, null, 'her answers reach Make my plan and Preparing opens');
    if (r.blocked) return { blocked: r.blocked };
    const card = page.getByTestId('own-rate');
    await card.waitFor({ timeout: 15000 });
    const c = await card.innerText();
    t.check(/How good was this plan\?/.test(c), 'no "How good was this plan?" under her plan');
    const scale = card.locator('[role="radio"]');
    const nums = await scale.allInnerTexts();
    t.check(JSON.stringify(nums.map((x) => x.trim())) === '["1","2","3","4","5"]', 'the choices are not five, 1 to 5: ' + JSON.stringify(nums));
    t.check(/What was confusing\?[\s·]*optional/i.test(c), '"What was confusing?" is not marked optional');
    const WORDS = 'The We do part was long for my class';
    await scale.filter({ hasText: /^\s*4\s*$/ }).first().click();
    await page.getByTestId('own-rate-note').fill(WORDS);
    await page.getByTestId('own-rate-send').click();
    const thanks = await page.getByTestId('own-rate-thanks').innerText({ timeout: 10000 }).catch(() => '');
    t.check(/Thank you\. Your rating is saved\./.test(thanks), 'she does not see "Thank you. Your rating is saved." (' + JSON.stringify(thanks) + ')');
    const row = await ctx.sql('select teacher_rating, teacher_confusing, teacher_rated_at is not null from niete_lp612_own_plans where id = ' + L.q(r.row.id));
    t.check(row === '4|' + WORDS + '|t', 'her own plan\'s row holds ' + JSON.stringify(row) + ', not rating 4, her words and when');
    return t.done({ row });
  }

  // ---- "Made by a teacher" ----------------------------------------------------------------------------------------
  // A grades 1–5 plan of the demo teacher's own that the AI reviewer passed, made on this run, nobody decided: its row,
  // or BLOCKED with what the run made instead. Made through the product (k5Plan) with the recorded answers.
  async function passedPlan(page, ctx, day) {
    // one such plan serves SHF04, SHF01 and SHF02 (each puts its decision back): a second one made from the same recorded
    // answers would be its twin (same lesson, same score) on the check page, and could not be told from it
    const lessonId = new URL(ctx.baseUrl + day).searchParams.get('seg');
    const had = await ctx.sql('select id, review_score from niete_lp612_own_plans where user_id = ' + L.q(await T(ctx)) + ' and lesson_id = '
      + L.q(lessonId) + " and status = 'ready' and review_pass and library_decision is null and answers->'pages' is null order by created_at limit 1");
    if (had) { const [id, score] = had.split('|'); return { id, lesson: lessonId, score }; }
    const r = await k5Plan(page, ctx, day, {}, null, 'her plan reaches Preparing');
    if (r.blocked) return { blocked: r.blocked };
    let row = '';
    for (let i = 0; i < 60; i++) { // the reviewer runs after her row is ready
      row = await ctx.sql('select coalesce(review_pass::text, \'\'), coalesce(review_score::text, \'\'), lesson_id from niete_lp612_own_plans where id = ' + L.q(r.row.id));
      if (row.split('|')[0]) break;
      await page.waitForTimeout(2000);
    }
    const [pass, score, lesson] = row.split('|');
    if (pass !== 'true') {
      return { blocked: 'needs a teacher\'s own plan the AI reviewer passed: the plan made here (' + lesson + ', from the recorded answers) was reviewed '
        + (pass ? 'and not passed (score ' + score + ')' : 'not at all within 120 s') + ', so nothing can be listed or checked' };
    }
    return { id: r.row.id, lesson, score };
  }
  const SHF_DAY = OWN + '?grade=4&subject=math&chapter=5&seg=grade_4_math_ch5_seg1';
  const SHF_CHAPTER = '/portal/teacher/lessons/lessons?grade=4&subject=math&chapter=5';
  // the reviewer: another demo-network teacher with a portal password (the spec's reviewer is not in the demo network),
  // read from the run's database — the first by number after the demo teacher — and signed in in her own context
  const REVIEWER = 'reviewer';
  const reviewerPhone = async (ctx) => {
    const p = await ctx.sql("select phone_number from users where role = 'teacher' and portal_password_hash is not null and phone_number > "
      + L.q(L.e164(L.DEMO.teacher)) + " and phone_number like '9230000009%' order by phone_number limit 1");
    L.expect(p, 'the demo network has no second teacher with a portal password to review');
    return '0' + p.slice(2);
  };
  async function asOther(page, ctx, phone, body) {
    if (phone === REVIEWER) phone = await reviewerPhone(ctx);
    const { open, signIn, PASSWORD, settledPath } = require('../lib.cjs');
    const other = await page.context().browser().newContext({ viewport: { width: 412, height: 915 } });
    try {
      const p = await other.newPage();
      L.watch(p);
      await open(p, ctx);
      await signIn(p, phone, PASSWORD);
      L.expect(await settledPath(p, '/portal/login') !== '/portal/login', phone + ' could not sign in');
      return await body(p);
    } finally { await other.close(); }
  }
  // a decision the scenario made is taken back after it (the same answers open the same plan in the next scenario)
  const undecide = (ctx, id) => ctx.sql('update niete_lp612_own_plans set library_decision = null, library_decided_by = null, '
    + 'library_decided_at = null, library_reject_reason = null where id = ' + L.q(id));
  async function shelfRows(p, ctx) {
    await L.go(p, ctx, SHF_CHAPTER);
    await p.waitForTimeout(3000);
    const s = p.getByTestId('own-shelf');
    return (await s.count()) ? s.innerText() : '';
  }

  async function SHF04(page, ctx) {
    const t = thens();
    const plan = await passedPlan(page, ctx, SHF_DAY);
    if (plan.blocked) return plan;
    return L.withSettings(ctx, { portal_lp_own_shelf: true, lp_own_library_rule: null }, () => asOther(page, ctx, REVIEWER, async (p) => {
      const shelf = await shelfRows(p, ctx);
      t.check(/Made by a teacher/.test(shelf), '"Made by a teacher" is not on the chapter\'s lesson plans');
      const mine = p.locator('[data-testid="own-shelf"] a[href*="render=' + plan.id + '"]');
      t.check(await mine.count() && /^\s*Day 1\b/.test(await mine.innerText()), '"Made by a teacher" does not list the plan by its lesson (Day 1): ' + JSON.stringify(shelf.slice(0, 200)));
      t.check(!/Ayesha|Siddiqui/.test(shelf), '"Made by a teacher" names who made it');
      return t.done({ plan: plan.id, score: plan.score });
    }));
  }

  async function SHF01(page, ctx) {
    const t = thens();
    const plan = await passedPlan(page, ctx, SHF_DAY);
    if (plan.blocked) return plan;
    const rid = await ctx.sql('select id from users where phone_number = ' + L.q(L.e164(await reviewerPhone(ctx))));
    await undecide(ctx, plan.id);
    try {
    return await L.withSettings(ctx, { portal_lp_own_shelf: true, portal_lp_own_reviewers: [rid], lp_own_library_rule: null }, () => asOther(page, ctx, REVIEWER, async (p) => {
      await L.go(p, ctx, '/portal/teacher/lessons/check');
      // her plan's card (other passed plans of this run may be waiting too): it shows its lesson
      const card = p.getByTestId('own-review-card').filter({ hasText: new RegExp(plan.lesson + '|Day 1\\b') })
        .filter({ hasText: new RegExp('Score ' + String(Number(plan.score)).replace('.', '\\.') + '(?!\\d)') }).first(); // its score tells it from another plan of that lesson
      const shown = await card.waitFor({ timeout: 15000 }).then(() => true, () => false);
      t.check(shown, 'no check card shows her plan\'s lesson (' + plan.lesson + ') with its score ' + plan.score + ': ' + JSON.stringify((await p.locator('main').innerText()).slice(0, 300)));
      if (!shown) return t.done({});
      const c = await card.innerText();
      t.check(new RegExp('Score ' + Number(plan.score) + '\\b').test(c), 'the check card does not show its score ' + plan.score + ': ' + JSON.stringify(c.slice(0, 80)));
      t.check(/Checks below the standard|Every check met the standard/.test(c), 'the check card does not show the checks rated below 3');
      t.check(/Not checked at this grade/.test(c), 'the check card does not show the checks not assessed at its grade');
      t.check(/Open the PDF/.test(c), 'the check card has no Open the PDF');
      await card.getByRole('button', { name: 'Approve' }).click();
      t.check(/Approved/.test(await card.getByRole('status').innerText({ timeout: 10000 }).catch(() => '')), 'the card does not read "Approved"');
      const shelf = await shelfRows(p, ctx);
      const mine = p.locator('[data-testid="own-shelf"] a[href*="render=' + plan.id + '"]');
      t.check(/Made by a teacher/.test(shelf) && await mine.count() && /^\s*Day 1\b/.test(await mine.innerText()) && !/Ayesha|Siddiqui/.test(shelf),
        '"Made by a teacher" does not list the plan by its lesson only: ' + JSON.stringify(shelf.slice(0, 200)));
      // the shelf follows the chapter's ready plans: every lesson link outside it comes before it
      const order = await p.evaluate(() => {
        const shelf = document.querySelector('[data-testid="own-shelf"]');
        if (!shelf) return null;
        const links = [...document.querySelectorAll('main a')].filter((a) => !shelf.contains(a));
        return { before: links.filter((a) => shelf.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_PRECEDING).length,
          after: links.filter((a) => shelf.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING).length };
      });
      t.check(order && order.before > 0 && order.after === 0, '"Made by a teacher" does not follow the ready plans: ' + JSON.stringify(order));
      const row = mine.first();
      if (await row.count()) {
        await row.click();
        await p.waitForURL(/\/lessons\/(preparing|plan)/, { timeout: 20000 }).catch(() => {});
        const opened = await L.waitText(p, /Download PDF|Change this plan|How good was this plan/, 30000);
        t.check(/\/lessons\/(preparing|plan)/.test(p.url()) && /Download PDF|Proper fractions/.test(opened), 'the shelf plan did not open on Preparing and then the viewer (' + L.pathOf(p) + ')');
      }
      return t.done({ plan: plan.id });
    }));
    } finally { await undecide(ctx, plan.id); }
  }

  async function SHF02(page, ctx) {
    const t = thens();
    const plan = await passedPlan(page, ctx, SHF_DAY);
    if (plan.blocked) return plan;
    const rid = await ctx.sql('select id from users where phone_number = ' + L.q(L.e164(await reviewerPhone(ctx))));
    await undecide(ctx, plan.id);
    try {
    return await L.withSettings(ctx, { portal_lp_own_shelf: true, portal_lp_own_reviewers: [rid], lp_own_library_rule: null }, () => asOther(page, ctx, REVIEWER, async (p) => {
      await L.go(p, ctx, '/portal/teacher/lessons/check');
      const card = p.getByTestId('own-review-card').filter({ hasText: new RegExp(plan.lesson + '|Day 1\\b') })
        .filter({ hasText: new RegExp('Score ' + String(Number(plan.score)).replace('.', '\\.') + '(?!\\d)') }).first(); // its score tells it from another plan of that lesson
      await card.waitFor({ timeout: 15000 });
      await card.getByRole('button', { name: 'Reject' }).click();
      const send = card.getByRole('button', { name: 'Reject this plan' });
      t.check(await send.isDisabled(), '"Reject this plan" is on before she writes a reason');
      await card.locator('textarea').fill('The We do part does not match the book page');
      t.check(!(await send.isDisabled()), '"Reject this plan" stays off with a reason written');
      await send.click();
      t.check(/Rejected/.test(await card.getByRole('status').innerText({ timeout: 10000 }).catch(() => '')), 'the card does not read "Rejected"');
      await shelfRows(p, ctx);
      // other plans this run made may be listed; the rejected one (its own id is the row's render=) never is
      const listed = await p.locator('[data-testid="own-shelf"] a[href*="render=' + plan.id + '"]').count();
      const rows = await ctx.sql('select id, coalesce(library_decision, \'-\'), review_score from niete_lp612_own_plans where library_eligible order by created_at');
      t.check(!listed, 'the rejected plan appears under "Made by a teacher" (its row: ' + JSON.stringify(rows.split('\n').filter((r) => r.startsWith(plan.id))) + '; eligible rows: ' + JSON.stringify(rows.split('\n')) + ')');
      return t.done({ plan: plan.id });
    }));
    } finally { await undecide(ctx, plan.id); }
  }

  return { MKO01, MKO02, MKO03, OWN15, OWN04, OWN06, OWN12, OWN16, OWN13, RLP01, RATE01, SHF04, SHF01, SHF02, headerNames,
    // the made-plan steps, for the scenarios that need one of her plans first (teacher-lessons-ownch.cjs, bd-kbo9h0.31.24)
    k5Plan, makeAndWait, ownRow, docJson612, passedPlan, asOther, REVIEWER, SHF_DAY, SHF_CHAPTER };
};
