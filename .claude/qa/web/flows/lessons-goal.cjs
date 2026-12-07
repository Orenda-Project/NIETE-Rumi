// lessons-goal — the grades 1–5 learning-goal scenarios of Make my own (OWN05, OWN10, OWN11, MKO04's goal leg, GOAL04,
// GOAL06, GOAL08–GOAL14, GOAL17–GOAL20; bd-kbo9h0.31.14). Not a feature: teacher-lessons-own.cjs requires it and hands
// it its own step helpers (walkToCheck, makePlan, okBtn, outcomesOr), so the walk is the same as every other own plan.
//
// The outcomes are the sandbox's assessment_topics rows lessons-seed.cjs puts in the run's database; each scenario
// first checks they list (outcomesOr) and reports BLOCKED, naming the seed, on a stack without them.
// A plan made from a goal is written and checked by the worker with a model: on the lane that is the cassette; a miss
// is BLOCKED (L.cassetteMiss), never a pass.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// A grades 1–5 plan, from a goal too, is a rewrite of the goal's book day's stored plan script (bot lp-k5-own-source:
// niete_lp_asset_sources); the lane's seed keeps scripts for a few maths days only. The days under the goals GOAL17
// (Grade 5 English formal letter), GOAL18 (Grade 3 English vowels) and GOAL20 (Grade 4 Urdu hard words) name are the
// sandbox's own rows in SCRIPTS (`node lessons-goal.cjs pull`, read-only), inserted into the run's database once.
const SCRIPTS = path.join(__dirname, '..', '..', 'fixtures', 'web', 'niete', 'teacher-lessons', 'k5-goal-day-scripts.json');
const SCRIPT_DAYS = ['grade_5_english_ch13_seg7', 'grade_3_english_ch3_seg1', 'grade_4_urdu_ch6_seg1'];
// A v9/v10 day's script is a digest: the plan is read from its source document (lp/v9/html/<day>/<hash>.html) through the
// run's file store, which reads through to the content bucket. Only versions whose document that bucket holds (listed
// 2026-12-07) are kept, so the product falls back to one it can open (lp-k5-own-source: newest usable older version).
const SERVED_HTML = ['a732c226a8e3.html', 'dd03835c6611.html', '5193c909ed3c.html', '9be810f51071.html', '4a6aa6de79c3.html'];
const servable = (r) => r.verified !== 'v9_html' || SERVED_HTML.includes(String(r.source_url || '').split('/').pop());
const dollar = (x) => { let t = 'q'; while (x.includes('$' + t + '$')) t += 'q'; return '$' + t + '$' + x + '$' + t + '$'; };
/** The SQL that adds the fixture's scripts (a version the run already has, by id or by lesson+version, is left as it is). */
function scriptsSql(rows = JSON.parse(fs.readFileSync(SCRIPTS, 'utf8')).rows) {
  return 'insert into public.niete_lp_asset_sources select * from json_populate_recordset(null::public.niete_lp_asset_sources, '
    + dollar(JSON.stringify(rows)) + '::json) on conflict do nothing;\n';
}
let seeded = null;
function ensureScripts(env = process.env) {
  if (seeded === env.WEB_DB_NAME) return;
  if (!env.WEB_DB_NAME) throw new Error('no run database (WEB_DB_NAME): the day scripts are written only to the run\'s own database');
  const file = path.join(os.tmpdir(), 'lessons-goal-scripts-' + process.pid + '.sql');
  fs.writeFileSync(file, scriptsSql());
  try {
    execFileSync(env.WEB_PSQL || 'psql', ['-h', '127.0.0.1', '-p', env.WEB_PG_PORT || '54329', '-U', 'postgres', '-d', env.WEB_DB_NAME,
      '-v', 'ON_ERROR_STOP=1', '-q', '-f', file], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    throw new Error('the day scripts seed failed on the run database: ' + String((e.stderr && e.stderr.toString()) || e.message).trim().split('\n').slice(-2).join(' | '));
  } finally { fs.rmSync(file, { force: true }); }
  seeded = env.WEB_DB_NAME;
}
function pull() {
  const { sandboxUrl } = require('./lessons-seed.cjs');
  const rows = JSON.parse(execFileSync('psql', [sandboxUrl(), '-X', '-Atc', "select coalesce(json_agg(s order by lesson_id, version_stamp, content_hash), '[]') "
    + 'from public.niete_lp_asset_sources s where lesson_id in (' + SCRIPT_DAYS.map((d) => "'" + d + "'").join(', ') + ')'],
  { encoding: 'utf8', maxBuffer: 64 << 20, env: { ...process.env, PGOPTIONS: '-c default_transaction_read_only=on' } }).trim() || '[]').filter(servable);
  fs.writeFileSync(SCRIPTS, JSON.stringify({ _comment: 'The sandbox\'s niete_lp_asset_sources rows (every version) of ' + SCRIPT_DAYS.join(', ')
    + ': the book days under the goals GOAL17, GOAL18 and GOAL20 make a plan from (v9 versions only where the content bucket holds their source document). Read ' + new Date().toISOString().slice(0, 10)
    + ' by .claude/qa/web/flows/lessons-goal.cjs pull. Guard: tests/setup/web-lane-goal-day-scripts.test.js.', rows }, null, 1) + '\n');
  console.log('niete_lp_asset_sources ' + rows.length + ' rows → ' + path.relative(process.cwd(), SCRIPTS));
}

module.exports = function goalSteps({ L, OWN, okBtn, walkToCheck, makePlan, outcomesOr }) {
  const GOALS_READ = /^\/api\/portal\/lp612\/own\/goals\?/;
  const MATCH_READ = /^\/api\/portal\/lp612\/own\/goals\/match\?/;
  const goalUrl = (g, s) => OWN + '?grade=' + g + '&subject=' + s + '&step=goal&start=goal';
  const MATRIX = { math: 'maths', english: 'english', urdu: 'urdu' };
  const SUBJECT = { math: 'Math', english: 'English', urdu: 'Urdu' };
  const NO_MATCH = 'Not found in your grade’s lessons. Try other words, or select a learning goal.';
  const BLOCKED = 'This is not a school topic. Select a learning goal.';
  const UNSURE = 'We could not make a plan we are sure of for this goal.';
  const fold = (s) => String(s).normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
  const radios = (page, within = 'main') => page.locator(within + ' [role="radio"]').allInnerTexts().then((a) => a.map((x) => x.trim()));
  const gt = (page) => new URL(page.url()).searchParams.get('gt');

  // The chapter names of her grade+subject (assessment_topics.chapter_title): the goal path must never show one.
  async function chapterNames(ctx, g, s) {
    return (await ctx.sql('select distinct chapter_title from assessment_topics where is_current and grade = ' + g
      + ' and subject = ' + L.q(MATRIX[s]) + " and coalesce(chapter_title, '') <> ''")).split('\n').filter((x) => x.trim().length > 3);
  }
  async function noChapter(page, ctx, g, s, what) {
    const t = await L.bodyText(page);
    const hit = (await chapterNames(ctx, g, s)).find((c) => t.includes(c));
    L.expect(!hit, what + ' shows the chapter name ' + JSON.stringify(hit));
  }
  // the goal step for grade g subject s, by address, drawn once its goals have been read
  async function goalStep(page, ctx, g, s) {
    await L.goFor(page, ctx, goalUrl(g, s), GOALS_READ, 'the learning goal step');
    await page.getByTestId('own-goal-search').waitFor({ timeout: 15000 });
    await page.waitForTimeout(400);
  }
  // a word of the class picker, never the FLN band's grade chips below it (they carry the same "Grade N")
  const pickerText = (page, t) => page.locator('xpath=//*[normalize-space(text())="' + t + '"][not(ancestor-or-self::*[contains(@class,"fln-")])]').first();
  async function pickClass(page, g, s, after) {
    await page.getByText('Select grade and subject', { exact: true }).first().click();
    await pickerText(page, 'Grade ' + g).click();
    await (after ? after(() => pickerText(page, SUBJECT[s]).click()) : pickerText(page, SUBJECT[s]).click());
  }
  // "From a learning goal" → her class (grade + subject) from the Make my own start screen, as she taps it
  async function goalStartByTaps(page, ctx, g, s) {
    await L.go(page, ctx, '/portal/teacher/lessons/new?pick=own');
    await page.getByText('From a learning goal', { exact: true }).first().click();
    await pickClass(page, g, s, (tap) => L.afterRead(page, GOALS_READ, tap, 'the goal step'));
    await page.waitForURL(/step=goal/, { timeout: 15000 });
    await page.getByTestId('own-goal-search').waitFor({ timeout: 15000 });
  }
  // her own words through "Add my own goal" → "Check my goal" (the spec's Find); returns the guard's answer
  async function checkOwn(page, text) {
    if (await page.getByTestId('own-goal-add').count()) await page.getByTestId('own-goal-add').click();
    await page.getByTestId('own-goal-topic').fill(text);
    const got = page.waitForResponse((r) => MATCH_READ.test(new URL(r.url()).pathname + new URL(r.url()).search), { timeout: 20000 });
    await page.getByTestId('own-goal-find').click();
    const r = await got;
    await page.waitForTimeout(500);
    return r.json().catch(() => ({}));
  }
  const suggestions = (page) => radios(page, '[data-testid="own-goal-didyoumean"]');
  // pick a listed goal by its exact words (searched, then tapped)
  async function pickGoal(page, text) {
    await page.getByTestId('own-goal-search').fill(text);
    await page.waitForTimeout(400);
    await page.locator('main [role="radio"]').filter({ hasText: text }).first().click();
    await page.waitForTimeout(500);
    L.expect(gt(page) === text, 'tapping the goal did not pick it (address goal ' + JSON.stringify(gt(page)) + ')');
  }
  async function setLang(ctx, lang) {
    const p = L.q(L.e164(L.DEMO.teacher));
    const prev = await ctx.sql("select coalesce(preferred_language, '') from users where phone_number = " + p);
    await ctx.sql('update users set preferred_language = ' + (lang ? L.q(lang) : 'null') + ' where phone_number = ' + p);
    return prev || null;
  }

  // Make a plan from goal `text` of grade g subject s (the rest of the steps keep what is picked, else the first choice),
  // then wait for it to end: { ready, text } | { unsure } | { couldnt } | { blocked } (a cassette miss).
  async function goalPlan(page, ctx, { g, s, text, pick = {}, onPreparing }) {
    ensureScripts();
    await goalStep(page, ctx, g, s);
    await pickGoal(page, text);
    await okBtn(page).click();
    await walkToCheck(page, pick);
    const mark = L.logMark(ctx, 'worker.log');
    const made = await makePlan(page);
    L.expect(made.preparing, 'Make my plan did not open Preparing: ' + made.at + ' (' + made.status + ')');
    if (onPreparing) await onPreparing(made);
    const end = await L.waitText(page, /Download PDF|Answer key|We could not make a plan we are sure of|Couldn.t make it/, 240000);
    if (/Download PDF|Answer key/.test(end)) { await page.waitForTimeout(1500); return { made, ready: true, text: await L.bodyText(page) }; }
    if (end.includes(UNSURE)) return { made, unsure: true, text: end };
    L.expect(/Couldn.t make it/.test(end), 'her goal plan is still preparing after 240 s');
    await page.waitForTimeout(1500);
    const miss = L.cassetteMiss(ctx, mark);
    if (miss) return { made, blocked: miss };
    return { made, couldnt: true, text: end, log: L.logSince(ctx, 'worker.log', mark) };
  }
  // the worker's own_plan.check line for this plan (verdict pass|fixed|refused), from the worker log
  function checkVerdict(ctx, mark) {
    const t = L.logSince(ctx, 'worker.log', mark);
    // pino-pretty prints each field on its own line: `own_plan.check` then `result: "pass"` a few lines below
    const all = [...t.matchAll(/own_plan\.check[\s\S]{0,600}?result["':\s]+(\w+)/g)];
    return all.length ? all[all.length - 1][1] : null;
  }
  // her goal is at the top of the plan: on the screen, before any taught section
  function goalOnTop(text, goal) {
    const at = text.indexOf(goal);
    L.expect(at >= 0, 'the plan does not show her goal ' + JSON.stringify(goal.slice(0, 60)));
    const first = text.search(/\b(I Do|We Do|You Do|Hook|Warm[- ]up)\b/);
    L.expect(first < 0 || at < first, 'her goal is not at the top: it comes after the first section');
  }
  // a made goal plan's verdict for the scenarios that read its content: BLOCKED on a cassette miss, FAIL otherwise
  function endedReady(p, what) {
    if (p.blocked) return { blocked: 'checked: her goal reaches Make my plan and Preparing opens. Not provable here: ' + p.blocked };
    L.expect(!p.unsure, what + ': she sees "' + UNSURE + '"');
    L.expect(!p.couldnt, what + ': the plan ended "Couldn\'t make it"');
    return null;
  }

  // the first listed goal over book day `seg` (a day with a stored plan script, so a plan can be made from it)
  async function goalOver(page, ctx, g, s, seg) {
    const o = (await (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals?grade=' + g + '&subject=' + s)).json()).outcomes || [];
    const hit = o.find((x) => x.segmentId === seg);
    L.expect(hit, 'Grade ' + g + ' ' + s + ' lists no goal over ' + seg);
    return hit.text;
  }
  const G3_DAY = 'grade_3_math_ch1_seg1'; // a Grade 3 Maths day with a stored plan script in the seed

  const run = {};

  run.OWN05 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    await goalStartByTaps(page, ctx, 3, 'math');
    await L.seeText(page, /Adding and subtracting/, 'the goal step for Grade 3 Math');
    L.expect(await page.locator('[data-testid^="own-goal-group-"]').count() > 1, 'the goals are not grouped by skill');
    await page.getByTestId('own-goal-group-add_sub').click();
    await page.waitForTimeout(400);
    L.expect((await radios(page)).length > 0, '"Adding and subtracting" opens no goal');
    await noChapter(page, ctx, 3, 'math', 'the goal list');
    await page.getByTestId('own-goal-search').fill('multiply');
    await page.waitForTimeout(500);
    const hits = await radios(page);
    L.expect(hits.length && hits.every((h) => fold(h).includes('multiply')), 'searching "multiply" lists ' + JSON.stringify(hits.slice(0, 4)));
    await noChapter(page, ctx, 3, 'math', 'the search results');
    await page.getByTestId('own-goal-search').fill('');
    const mine = 'Adding money at the shop';
    const m = await checkOwn(page, mine);
    L.expect(await page.getByTestId('own-goal-mine').count(), '"Check my goal" on "' + mine + '" shows no "Use my words" (the guard answered '
      + JSON.stringify({ status: m.status, suggestions: (m.suggestions || []).length }) + ')');
    L.expect(await page.getByTestId('own-goal-didyoumean').count(), 'no "Did you mean" goals under "Use my words"');
    await noChapter(page, ctx, 3, 'math', '"Did you mean"');
    await page.getByTestId('own-goal-mine').getByRole('button', { name: 'Use my words' }).click();
    await page.waitForTimeout(500);
    L.expect(gt(page) === mine, '"Use my words" did not pick her words (goal ' + JSON.stringify(gt(page)) + ')');
    await okBtn(page).click();
    await page.waitForURL((u) => !/step=goal/.test(String(u)), { timeout: 15000 });
    await walkToCheck(page);
    await L.seeText(page, new RegExp('Learning goal\\s*\\n?\\s*' + mine), '"Your plan"');
    await goalStep(page, ctx, 3, 'math');
    const b = await checkOwn(page, 'gun');
    await L.seeText(page, new RegExp(BLOCKED.replace(/\./g, '\\.')), 'a typed goal with a blocked word');
    L.expect(!(await page.getByTestId('own-goal-mine').count()), 'a blocked word still offers "Use my words"');
    return { guard: m.status, refusedWord: b.status };
  };

  run.GOAL04 = async (page, ctx) => {
    await L.go(page, ctx, OWN + '?grade=4&subject=math&chapter=1');
    await L.seeText(page, /Start from a learning goal or topic/, 'step 1 on a grades 1–5 chapter');
    const gate = await outcomesOr(page, ctx, 4, 'math', 'step 1 offers "Start from a learning goal or topic"');
    if (gate) return gate;
    await L.afterRead(page, GOALS_READ, () => page.getByTestId('own-goal-start').click(), 'the goal step');
    await page.getByTestId('own-goal-search').waitFor({ timeout: 15000 });
    const api = await (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals?grade=4&subject=math')).json();
    // a goal over a day with a stored plan script (the seed's Grade 4 Maths chapter 5 day 1): the plan can be made
    const goal = api.outcomes.find((o) => o.segmentId === 'grade_4_math_ch5_seg1');
    L.expect(goal, 'Grade 4 Maths lists no goal over grade_4_math_ch5_seg1');
    // in the book's language: Grade 4 Maths is taught in English
    L.expect(/^[\x20-\x7E‐-’]+$/.test(goal.text), 'a Grade 4 Maths goal is not in English: ' + goal.text);
    await pickGoal(page, goal.text);
    await okBtn(page).click();
    await walkToCheck(page);
    const made = await makePlan(page);
    const a = (made.body && made.body.answers) || {};
    L.expect(a.goal && a.goal.text === goal.text, 'her answers carry no goal: ' + JSON.stringify(a).slice(0, 300));
    L.expect(made.body && made.body.segmentId === goal.segmentId || JSON.stringify(made.body).includes(goal.segmentId),
      'her answers do not carry the day under her goal (' + goal.segmentId + '): ' + JSON.stringify(made.body).slice(0, 300));
    L.expect(!(a.res || []).includes('textbook') && !a.pg, 'her answers carry the textbook or book pages: ' + JSON.stringify(a).slice(0, 300));
    L.expect(made.preparing && /render=[^&]+/.test(made.at), 'Preparing did not open on her plan\'s id: ' + made.at);
    return { goal: goal.text, at: made.at };
  };

  run.GOAL06 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    await goalStep(page, ctx, 3, 'math');
    const groups = await page.locator('[data-testid^="own-goal-group-"]').allInnerTexts();
    L.expect(groups.some((x) => /Multiplying and dividing/.test(x)), 'no "Multiplying and dividing" skill group: ' + JSON.stringify(groups));
    L.expect(groups.every((x) => /\b\d+ goals?\b/.test(x)), 'a skill group has no number of goals: ' + JSON.stringify(groups));
    const n = Number((groups.find((x) => /Multiplying and dividing/.test(x)).match(/(\d+) goals?/) || [])[1]);
    await page.getByTestId('own-goal-group-mul_div').click();
    await page.waitForTimeout(400);
    const rows = await radios(page);
    L.expect(rows.includes('Multiply 2 digit numbers by 1 digit number mentally and in written form.'), 'the group lacks the official goal "Multiply 2 digit numbers by 1 digit number…": ' + JSON.stringify(rows.slice(0, 4)));
    L.expect(rows.length === n, 'the group says ' + n + ' goals and lists ' + rows.length);
    const api = await (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals?grade=3&subject=math')).json();
    const codes = api.outcomes.filter((o) => o.group === 'mul_div').map((o) => o.code);
    L.expect(new Set(codes).size === codes.length && codes.every(Boolean), 'not one goal per official outcome: codes ' + JSON.stringify(codes));
    L.expect(!(await L.bodyText(page)).includes('[DERIVED'), 'a "[DERIVED" page note is listed');
    await page.getByTestId('own-goal-search').fill('multiply');
    await page.waitForTimeout(500);
    const hits = await radios(page);
    const want = api.outcomes.filter((o) => fold(o.text).includes('multiply')).length;
    L.expect(hits.length === want && hits.every((h) => fold(h).includes('multiply')), 'searching "multiply" lists ' + hits.length + ' (want ' + want + '): ' + JSON.stringify(hits.slice(0, 3)));
    return { groups: groups.length, mulDiv: n, multiply: hits.length };
  };

  run.GOAL08 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    await goalStep(page, ctx, 3, 'math');
    await checkOwn(page, 'multiplcation by 2');
    await L.seeText(page, /Did you mean/, 'a misspelt topic');
    const s = await suggestions(page);
    L.expect(s.length >= 1 && s.length <= 3, '"Did you mean" lists ' + s.length + ' goals');
    L.expect(!gt(page) && await okBtn(page).isDisabled(), 'something is picked before she taps a suggestion (goal ' + JSON.stringify(gt(page)) + ')');
    L.expect(/multipl/i.test(s[0]) && /\b2[- ]?digit/i.test(s[0]), 'the first "Did you mean" for "multiplcation by 2" is not about multiplying a 2-digit number: ' + JSON.stringify(s[0]));
    await checkOwn(page, 'jama 2 hindsay');
    const r = await suggestions(page);
    L.expect(r.length && /\badd/i.test(r[0]), 'the first suggestion for "jama 2 hindsay" is not about adding: ' + JSON.stringify(r[0]));
    await page.locator('[data-testid="own-goal-didyoumean"] [role="radio"]').first().click();
    await page.waitForTimeout(400);
    L.expect(gt(page) === r[0] && !(await okBtn(page).isDisabled()), 'tapping the suggestion did not pick it');
    return { misspelt: s, romanUrdu: r[0] };
  };

  run.GOAL09 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    await goalStep(page, ctx, 3, 'math');
    await checkOwn(page, 'add unlike fractions');
    const box = page.getByTestId('own-goal-grade');
    L.expect(await box.count(), 'no "This is a Grade N goal" for "add unlike fractions"');
    const t = await box.innerText();
    L.expect(/This is a Grade 4 goal/.test(t), 'it says ' + JSON.stringify(t.split('\n')[0]) + ', not "This is a Grade 4 goal"');
    L.expect(/Use it anyway/.test(t) && /See my grade’s goals/.test(t), 'no "Use it anyway" and "See my grade’s goals": ' + JSON.stringify(t));
    return { said: t.split('\n')[0] };
  };

  run.GOAL10 = async (page, ctx) => {
    const ask = async (q) => (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals/match?grade=3&subject=math&q=' + encodeURIComponent(q))).json();
    const off = await ask('cricket world cup');
    L.expect(off.status === 'none' && !off.match, '"cricket world cup" is answered ' + JSON.stringify(off).slice(0, 200));
    const bad = await ask('gun');
    L.expect(bad.status === 'blocked' && !bad.match, 'a blocked word is answered ' + JSON.stringify(bad).slice(0, 200));
    const gate = await outcomesOr(page, ctx, 3, 'math', 'the server refuses "cricket world cup" (none) and a blocked word (blocked), with nothing picked');
    if (gate) return gate;
    await goalStep(page, ctx, 3, 'math');
    await checkOwn(page, 'cricket world cup');
    const m1 = (await page.getByTestId('own-goal-nomatch').innerText().catch(() => '')).trim();
    L.expect(m1 === NO_MATCH, '"cricket world cup" says ' + JSON.stringify(m1));
    L.expect(!gt(page) && await okBtn(page).isDisabled(), 'something is picked after "cricket world cup"');
    await checkOwn(page, 'gun');
    const m2 = (await page.getByTestId('own-goal-nomatch').innerText().catch(() => '')).trim();
    L.expect(m2 === BLOCKED, 'a blocked word says ' + JSON.stringify(m2));
    L.expect(!gt(page) && await okBtn(page).isDisabled() && !(await page.getByTestId('own-goal-mine').count()), 'something is picked after a blocked word');
    return { off: m1, refused: m2 };
  };

  run.GOAL14 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    const prev = await setLang(ctx, 'en');
    try {
      await goalStartByTaps(page, ctx, 3, 'math');
      await pickGoal(page, 'Multiply 2 digit numbers by 1 digit number mentally and in written form.');
      await okBtn(page).click();
      await walkToCheck(page);
      const t = await L.seeText(page, /Your plan/, '"Your plan"');
      const line = (t.match(/Grade 3 · [^\n·]+/) || [''])[0].trim();
      L.expect(line === 'Grade 3 · Math', 'the line under her goal reads ' + JSON.stringify(line) + ', not "Grade 3 · Math"');
      L.expect(!/·\s*math\b/.test(t), '"Your plan" shows the subject key "math"');
      const at = L.pathOf(page);
      await setLang(ctx, 'ur');
      await L.go(page, ctx, at);
      await page.waitForTimeout(1600);
      const u = await L.seeText(page, /ریاضی/, '"Your plan" in Urdu');
      L.expect(!/\bmath\b/i.test(u.replace(/https?:\S+/g, '')), '"Your plan" in Urdu still shows "math"');
      return { en: line };
    } finally { await setLang(ctx, prev); }
  };

  // MKO04's goal leg: from a learning goal on Grade 3 Math, the screen after a goal is "What is this lesson for?"
  run.MKO04goal = async (page, ctx) => {
    await goalStep(page, ctx, 3, 'math');
    const api = await (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals?grade=3&subject=math')).json();
    await pickGoal(page, api.outcomes[0].text);
    await okBtn(page).click();
    await page.waitForURL(/step=purpose/, { timeout: 15000 });
    const t = await L.seeText(page, /What is this lesson for\?/, 'the step after a goal');
    const opts = await radios(page);
    L.expect(JSON.stringify(opts.map((o) => o.split('\n')[0])) === JSON.stringify(['Teach new', 'Revise', 'Re-teach']),
      'after a goal the choices are ' + JSON.stringify(opts) + ', not Teach new, Revise, Re-teach');
    L.expect(!/Board exam/.test(t), 'a grades 1–5 goal is offered Board exam practice');
  };

  // A goal plan, made and read: GOAL11, GOAL13, GOAL17–GOAL20
  const G3_SUB = 'Subtract up to 4-digit numbers with and without regrouping in written form.';

  run.GOAL11 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    let checking = false;
    // the subtraction goal over the seeded chapter 2 day (GOAL19's): GOAL12/13's "Count up to 9999" goal ends refused
    // on the lane's recorded answers, and this scenario is about a goal plan that ends ready
    const goal = G3_SUB;
    const p = await goalPlan(page, ctx, { g: 3, s: 'math', text: goal, onPreparing: async () => {
      checking = /Checking it matches your goal…/.test(await L.waitText(page, /Checking it matches your goal…|Download PDF|We could not make|Couldn.t make it/, 60000));
    } });
    L.expect(checking, 'the Preparing page never said "Checking it matches your goal…"');
    const no = endedReady(p, 'her Grade 3 Maths goal plan');
    if (no) return no;
    goalOnTop(p.text, goal);
    return { ready: true };
  };

  run.GOAL13 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    const mark = L.logMark(ctx, 'worker.log');
    const goal = await goalOver(page, ctx, 3, 'math', G3_DAY);
    const p = await goalPlan(page, ctx, { g: 3, s: 'math', text: goal });
    if (p.blocked) return { blocked: 'checked: her goal reaches Make my plan and Preparing opens. Not provable here: ' + p.blocked };
    const verdict = checkVerdict(ctx, mark);
    L.expect(!p.couldnt, 'her goal plan ended "Couldn\'t make it" (goal check ' + verdict + ')');
    if (verdict === 'pass') return { blocked: 'the Given needs a plan whose FIRST goal check found a problem; this lane\'s recorded check passed it first time (own_plan.check result pass), so the one fix never runs here' };
    L.expect(verdict === 'fixed' || verdict === 'refused', 'the worker logged no goal check for her plan (own_plan.check)');
    if (p.ready) goalOnTop(p.text, goal);
    else L.expect(p.unsure, 'the plan ended neither ready nor with "' + UNSURE + '"');
    return { verdict, ready: !!p.ready };
  };

  run.GOAL17 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 5, 'english', '');
    if (gate) return gate;
    const goal = 'Draft and write a formal letter/email, application, complaint.';
    const api = await (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals?grade=5&subject=english')).json();
    L.expect(api.outcomes.some((o) => o.text === goal), 'Grade 5 English lists no goal "' + goal + '"');
    const p = await goalPlan(page, ctx, { g: 5, s: 'english', text: goal });
    const no = endedReady(p, 'her Grade 5 English writing goal plan');
    if (no) return no;
    goalOnTop(p.text, goal);
    const body = p.text.slice(p.text.indexOf(goal) + goal.length);
    L.expect(/formal letter|letter|application|complaint/i.test(body), 'the plan does not teach writing a formal letter');
    L.expect(!/haiku/i.test(body), 'the plan teaches a haiku');
    return { ready: true };
  };

  run.GOAL18 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'english', '');
    if (gate) return gate;
    const api = await (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals?grade=3&subject=english')).json();
    const g = api.outcomes.find((o) => /five major vowels/i.test(o.text) && o.segmentId === 'grade_3_english_ch3_seg1');
    L.expect(g, 'Grade 3 English lists no goal about the five major vowels');
    const p = await goalPlan(page, ctx, { g: 3, s: 'english', text: g.text });
    const no = endedReady(p, 'her Grade 3 English vowel goal plan');
    if (no) return no;
    goalOnTop(p.text, g.text);
    const body = p.text.slice(p.text.indexOf(g.text) + g.text.length);
    L.expect(/vowel/i.test(body) && /\b[aeiou]\b/i.test(body), 'the plan does not teach vowel sounds and their letters');
    L.expect(!/dictionary/i.test(body), 'the plan teaches the dictionary method');
    return { goal: g.text };
  };

  run.GOAL19 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    const p = await goalPlan(page, ctx, { g: 3, s: 'math', text: G3_SUB });
    const no = endedReady(p, 'her Grade 3 Maths subtraction goal plan');
    if (no) return no;
    goalOnTop(p.text, G3_SUB);
    L.expect(/subtract/i.test(p.text.slice(p.text.indexOf(G3_SUB) + G3_SUB.length)), 'the plan does not teach subtraction');
    return { ready: true };
  };

  run.GOAL20 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 4, 'urdu', '');
    if (gate) return gate;
    const api = await (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals?grade=4&subject=urdu')).json();
    // "hard everyday words": the Grade 4 Urdu outcome on مشکل الفاظ (hard words) of everyday use
    const g = api.outcomes.find((o) => /مشکل/.test(o.text) && /الفاظ/.test(o.text) && o.segmentId === 'grade_4_urdu_ch6_seg1');
    L.expect(g, 'Grade 4 Urdu lists no goal about hard everyday words');
    // resources: Board NOT ticked (the step keeps what is ticked; a goal start ticks nothing)
    const p = await goalPlan(page, ctx, { g: 4, s: 'urdu', text: g.text });
    L.expect(!/(^|,)board(,|$)/.test(new URL(page.url()).searchParams.get('res') || '') && !(((p.made.body || {}).answers || {}).res || []).includes('board'),
      'Board is ticked in her resources: ' + JSON.stringify(((p.made.body || {}).answers || {}).res));
    const no = endedReady(p, 'her Grade 4 Urdu goal plan');
    if (no) return no;
    goalOnTop(p.text, g.text);
    L.expect(!p.text.includes('لیسن پلان بار بار بورڈ استعمال کرتا رہا۔'), 'she sees the board refusal');
    return { goal: g.text };
  };

  // --- whole units from learning goals (OWN10, OWN11) -------------------------------------------------------------------
  const UNIT_GOALS = '/portal/teacher/lessons/unit/goals?grade=3&subject=math';
  async function unitGoalsPage(page, ctx) {
    await L.goFor(page, ctx, UNIT_GOALS, GOALS_READ, 'the unit\'s Learning goals screen');
    await page.getByTestId('own-goal-search').waitFor({ timeout: 15000 });
  }
  // each row of "Your goals": its number, then the goal's words
  const picked = async (page) => (await page.getByTestId('unit-goals-picked').locator('li').allInnerTexts().catch(() => []))
    .map((x) => x.split('\n').map((l) => l.trim()).filter((l) => l && !/^\d+$/.test(l))[0] || '');

  run.OWN11 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    await unitGoalsPage(page, ctx);
    await checkOwn(page, 'gun');
    await L.seeText(page, new RegExp(BLOCKED.replace(/\./g, '\\.')), 'a unit goal with a blocked word');
    L.expect(!(await page.getByTestId('own-goal-mine').count()), 'a blocked word still offers "Use my words"');
    L.expect((await picked(page)).length === 0, 'a blocked goal was added: ' + JSON.stringify(await picked(page)));
    const see = page.getByTestId('unit-see-days');
    L.expect(await see.isDisabled(), '"See the days" is on with no goals');
    const api = await (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals?grade=3&subject=math')).json();
    await pickGoal(page, api.outcomes[0].text).catch(() => {}); // a unit adds the goal (the address carries none)
    await page.waitForTimeout(500);
    L.expect((await picked(page)).length === 1, 'one goal tapped, ' + (await picked(page)).length + ' listed');
    L.expect(await see.isDisabled(), '"See the days" is on with one goal');
    await page.getByTestId('own-goal-search').fill(api.outcomes[1].text);
    await page.waitForTimeout(400);
    await page.locator('main [role="radio"]').filter({ hasText: api.outcomes[1].text }).first().click();
    await page.waitForTimeout(1500);
    L.expect((await picked(page)).length === 2 && !(await see.isDisabled()), '"See the days" is still off with two goals');
    return { ok: true };
  };

  run.OWN10 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    const id = await L.userId(ctx, L.DEMO.teacher);
    const since = await ctx.sql('select now()::text');
    try {
      await L.go(page, ctx, '/portal/teacher/lessons/new?pick=own');
      await page.getByText('A whole unit', { exact: true }).first().click();
      await page.getByText('Select grade and subject', { exact: true }).first().waitFor({ timeout: 15000 });
      await pickClass(page, 3, 'math');
      await page.waitForURL(/\/lessons\/unit\/new\?/, { timeout: 15000 });
      L.expect(/grade=3/.test(page.url()) && /subject=math/.test(page.url()), 'the unit opened for ' + L.pathOf(page));
      await L.afterRead(page, GOALS_READ, () => page.getByText('Learning goals', { exact: true }).first().click(), 'the unit\'s Learning goals screen');
      await page.waitForURL(/\/unit\/goals\?/, { timeout: 15000 });
      L.expect(!/chapter=/.test(page.url()), 'the goals screen carries a chapter: ' + L.pathOf(page));
      await noChapter(page, ctx, 3, 'math', 'the unit\'s Learning goals screen');
      L.expect(!(await page.getByTestId('unit-chapters').count()), 'a chapter list is shown');
      const api = await (await page.request.get(ctx.baseUrl + '/api/portal/lp612/own/goals?grade=3&subject=math')).json();
      const a = api.outcomes.find((o) => o.group === 'add_sub').text;
      const b = api.outcomes.find((o) => o.group === 'mul_div').text;
      for (const t of [a, b]) {
        await page.getByTestId('own-goal-search').fill(t);
        await page.waitForTimeout(400);
        await page.locator('main [role="radio"]').filter({ hasText: t }).first().click();
        await page.waitForTimeout(500);
      }
      await page.getByTestId('own-goal-search').fill('');
      await checkOwn(page, 'Telling the time');
      L.expect(await page.getByTestId('own-goal-mine').count(), '"Telling the time" offers no "Use my words"');
      await page.getByTestId('own-goal-mine').getByRole('button', { name: 'Use my words' }).click();
      await page.waitForTimeout(1500);
      const goals = await picked(page);
      L.expect(JSON.stringify(goals) === JSON.stringify([a, b, 'Telling the time']), '"Your goals" lists ' + JSON.stringify(goals));
      const paces = await L.seeText(page, /Recommended · \d+ days/, 'the paces');
      L.expect(/Recommended · 5 days/.test(paces) && /Slower · 8 days/.test(paces), 'the paces read ' + JSON.stringify(paces.match(/(Recommended|Slower|Faster) · \d+ days/g)));
      L.expect(!/Faster · \d+ days/.test(paces), 'a faster pace is offered for three goals');
      await page.getByRole('button', { name: /See the days/ }).click();
      await page.waitForURL(/\/lessons\/unit\/[^/?]+/, { timeout: 20000 });
      await page.waitForSelector('[data-testid="unit-days"] [data-testid^="unit-day-"]', { timeout: 15000 });
      const days = await L.seeText(page, /Your days/, 'the outline');
      for (const t of [a, b, 'Telling the time']) L.expect(days.includes(t), 'no day for the goal ' + JSON.stringify(t.slice(0, 50)));
      L.expect(/Goals 1–3/.test(days), 'no review of "Goals 1–3"');
      L.expect(/All goals/.test(days), 'no "All goals" check day');
      // the check day: the last day of the outline
      const n = await page.locator('[data-testid^="unit-open-"]').count();
      L.expect(n > 0, 'no day can be opened');
      const posts = [];
      page.on('request', (r) => { if (r.method() === 'POST' && /\/api\/portal\/(lp612\/own$|lp\/own\/units\/[^/]+\/days\/\d+\/open)/.test(new URL(r.url()).pathname)) posts.push({ path: new URL(r.url()).pathname, body: r.postData() }); });
      const checkDay = page.locator('[data-testid^="unit-day-"]').filter({ hasText: 'All goals' }).last();
      const open = checkDay.locator('[data-testid^="unit-open-"]').first();
      L.expect(await open.count(), 'the "All goals" check day has no Open');
      // her class first (children and level, as OWN08), then the check day
      await page.getByText('Up to 30', { exact: true }).first().click();
      await page.getByText('On track', { exact: true }).first().click();
      await page.waitForTimeout(800);
      const mark = L.logMark(ctx, 'worker.log');
      await open.click();
      await page.waitForURL(/\/lessons\/preparing/, { timeout: 30000 });
      L.expect(posts.length === 1, 'opening the check day asked for ' + posts.length + ' plans');
      const row = (await ctx.sql('select answers::text from niete_lp612_own_plans where user_id = ' + L.q(id) + ' and created_at >= ' + L.q(since) + '::timestamptz order by created_at desc limit 1'));
      L.expect(row, 'opening the check day wrote no own-plan row');
      const ans = JSON.parse(row);
      const txt = JSON.stringify(ans);
      for (const t of [a, b, 'Telling the time']) L.expect(txt.includes(t), 'the check day\'s plan does not carry the goal ' + JSON.stringify(t.slice(0, 50)));
      L.expect(!ans.pg && !(ans.res || []).includes('textbook'), 'the check day\'s plan carries a book page or the textbook: ' + txt.slice(0, 300));
      const end = await L.waitText(page, /Download PDF|Answer key|We could not make|Couldn.t make it/, 240000);
      if (/Couldn.t make it|We could not make/.test(end)) {
        const miss = L.cassetteMiss(ctx, mark);
        if (miss) return { blocked: 'checked: no chapter, three goals in order, paces 5 / 8 days with no faster, the days with a "Goals 1–3" review and an "All goals" check, and the check day asks for one plan from her three goals with no book page. Not provable here: ' + miss };
        L.expect(false, 'the check day\'s plan ended ' + JSON.stringify((end.match(/Couldn.t make it|We could not make[^\n]*/) || [''])[0]));
      }
      L.expect(/Download PDF|Answer key/.test(end), 'the check day\'s plan is still preparing after 240 s');
      return { goals, posts: posts.length };
    } finally {
      await ctx.sql('delete from niete_lp_own_units where user_id = ' + L.q(id) + ' and created_at >= ' + L.q(since) + '::timestamptz');
    }
  };

  // GOAL12: the refusal screen needs a plan the worker REFUSED (OWN_GOAL_UNSURE: its check still failing after the one
  // fix). Made from GOAL13's goal, whose recorded answers are the lane's: when they end refused the screen is driven;
  // when they pass or are fixed, no refusal can be produced here without inventing a model answer → BLOCKED.
  run.GOAL12 = async (page, ctx) => {
    const gate = await outcomesOr(page, ctx, 3, 'math', '');
    if (gate) return gate;
    const mark = L.logMark(ctx, 'worker.log');
    const p = await goalPlan(page, ctx, { g: 3, s: 'math', text: await goalOver(page, ctx, 3, 'math', G3_DAY) });
    if (p.blocked) return { blocked: 'checked: her goal reaches Make my plan and Preparing opens. Not provable here: ' + p.blocked };
    const verdict = checkVerdict(ctx, mark);
    if (!p.unsure) return { blocked: 'needs a goal plan the check refuses after its one fix (OWN_GOAL_UNSURE); this lane\'s recorded answers end '
      + (p.ready ? 'ready' : 'otherwise') + ' (own_plan.check result ' + verdict + '), so the refusal cannot be produced without inventing a model answer' };
    const t = await L.bodyText(page);
    L.expect(/Select another goal/.test(t) && /From a textbook chapter/.test(t), 'the refusal offers no "Select another goal" and "From a textbook chapter"');
    L.expect(!/Try again/.test(t), 'the refusal offers "Try again"');
    return { verdict };
  };

  return run;
};
module.exports.SCRIPTS = SCRIPTS;
module.exports.SCRIPT_DAYS = SCRIPT_DAYS;
module.exports.SERVED_HTML = SERVED_HTML;
module.exports.scriptsSql = scriptsSql;
if (require.main === module) {
  if (process.argv[2] === 'pull') pull();
  else { console.error('usage: node .claude/qa/web/flows/lessons-goal.cjs pull   (refresh the day scripts from the sandbox, read-only)'); process.exit(2); }
}
