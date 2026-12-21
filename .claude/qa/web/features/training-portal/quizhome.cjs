// training-portal/quizhome — the teacher's quiz home (/quiz/teacher/<token>, a page the bot serves through the portal) and
// the report's "Create Quick Quiz" that opens it (moved from training.feature @T973 @T974 @T975 @T945 @T996). The home is
// opened with a token the run's bot signs (teacher-home.token.js, the run's own tree and key), from the door it names.
'use strict';
const base = require('../../lib.cjs');
const { L, expect, botModule } = require('./lib.cjs');
const runs = {};
const e164 = (p) => '92' + p.slice(1);
const SWITCH_WAIT_MS = 50000;

async function withKeys(ctx, set, body) {
  const keys = Object.keys(set);
  const prev = {};
  for (const k of keys) prev[k] = await L.one(ctx, 'select value::text from app_settings where key = ' + L.q(k));
  try {
    for (const [k, v] of Object.entries(set)) { if (v === null) await ctx.sql('delete from app_settings where key = ' + L.q(k)); else await base.setSetting(ctx, k, JSON.stringify(v)); }
    return await body();
  } finally {
    for (const k of keys) { if (prev[k]) await base.setSetting(ctx, k, prev[k]); else await ctx.sql('delete from app_settings where key = ' + L.q(k)); }
  }
}
function homeToken(ctx, uid, via, lang) {
  const saved = process.env.WEB_QUIZ_TOKEN_SECRET; delete process.env.WEB_QUIZ_TOKEN_SECRET;
  process.env.INTERNAL_API_KEY = ctx.internalKey;
  try { return botModule(ctx, 'shared/services/first-touch/teacher-home.token.js').signTeacherHome({ uid, lang: lang || 'en', via }); }
  finally { if (saved !== undefined) process.env.WEB_QUIZ_TOKEN_SECRET = saved; }
}
const uidOf = (ctx, local) => L.one(ctx, 'select id from users where phone_number = ' + L.q(e164(local)));
// The page, as drawn: { kind of the top card, its text, links, the list/library shown, the make calls seen }.
async function home(page, ctx, path, { untilKind, wait = 30000 } = {}) {
  const makes = [];
  const onReq = (r) => { if (/\/api\/th\/quiz\/make$/.test(new URL(r.url()).pathname) && r.method() === 'POST') makes.push(r); };
  page.on('request', onReq);
  const t0 = Date.now(); let seen = null;
  for (;;) {
    await page.goto(ctx.baseUrl + path, { waitUntil: 'domcontentloaded' });
    await page.locator('#th-main[data-ready]').waitFor({ timeout: 30000 });
    await L.sleep(1500);
    seen = await page.evaluate(() => {
      const top = document.getElementById('th-top');
      const shown = (sel) => [...document.querySelectorAll(sel)].some((e) => e.offsetParent !== null);
      return { kind: top && top.getAttribute('data-kind'), top: top ? top.innerText.replace(/\s+/g, ' ').trim() : '',
        all: (document.getElementById('th-one-all') || {}).innerText || null, list: shown('#th-rows li, .th-row'), library: shown('#th-library, .th-lib'),
        body: document.body.innerText.replace(/\s+/g, ' ').slice(0, 400) };
    });
    if (!untilKind || seen.kind === untilKind || Date.now() - t0 > SWITCH_WAIT_MS) break;
    await L.sleep(3000);   // the bot's 30 s settings cache
  }
  page.off('request', onReq);
  return { ...seen, makes: makes.length };
}

// @T975 — a quiz-home link carrying another teacher's lesson: no quiz is made or written; the error line with "Quiz this" to
// try again, and "See all my lessons".
runs.T975 = async (page, ctx) => withKeys(ctx, { quiz_teacher_home: true, quiz_teacher_home_one_lesson: true }, async () => {
  const me = await uidOf(ctx, base.DEMO.teacher);
  const other = await L.one(ctx, "select cs.id from coaching_sessions cs join users u on u.id = cs.user_id where u.phone_number <> " + L.q(e164(base.DEMO.teacher)) + " and cs.status = 'completed' order by cs.created_at desc limit 1");
  expect(other, 'no other teacher\'s recorded lesson in the seed');
  const before = await L.one(ctx, 'select count(*) from quizzes where meta::text like ' + L.q('%' + other + '%') + ' or teacher_id = ' + L.q(me));
  const answers = [];
  page.on('response', (r) => { if (/\/api\/th\/quiz\/make$/.test(new URL(r.url()).pathname)) answers.push(r.status()); });
  const seen = await home(page, ctx, '/quiz/teacher/' + encodeURIComponent(homeToken(ctx, me, 'portal')) + '?session=' + other, { untilKind: 'one' });
  expect(seen.kind === 'one', 'the page did not open on the one lesson (top card: ' + seen.kind + ')');
  await page.waitForFunction(() => /could not|couldn|try again|نہیں/i.test(document.getElementById('th-top').innerText), null, { timeout: 20000 }).catch(() => {});
  const top = await page.$eval('#th-top', (e) => ({ text: e.innerText.replace(/\s+/g, ' ').trim(), go: [...e.querySelectorAll('button, a')].map((b) => b.innerText.trim()) }));
  expect(answers.length && answers.every((s) => s === 404), 'the make for another teacher\'s lesson answered ' + JSON.stringify(answers) + ', not 404');
  expect(top.go.includes('Quiz this'), 'no "Quiz this" to try again: ' + JSON.stringify(top));
  expect(seen.all === 'See all my lessons', 'no "See all my lessons" link: ' + seen.all);
  await L.sleep(2000);
  const after = await L.one(ctx, 'select count(*) from quizzes where meta::text like ' + L.q('%' + other + '%') + ' or teacher_id = ' + L.q(me));
  expect(after === before, 'a quiz row was written (' + before + ' -> ' + after + ')');
  return { make: answers, card: top.text.slice(0, 160), buttons: top.go, all: seen.all, quizzes: before + ' -> ' + after };
});

// @T974 — with the one-lesson switch off, the report's "Create Quick Quiz" opens the quiz home with its list, and no quiz is
// started on its own. The tap is the teacher app's own (the report screen, signed in as the demo teacher).
runs.T974 = async (page, ctx) => withKeys(ctx, { quiz_teacher_home: true, quiz_teacher_home_one_lesson: false, portal_teacher_v2: true, portal_coach_v2: false, portal_teacher_home_card: true }, async () => {
  const me = await uidOf(ctx, base.DEMO.teacher);
  const sid = await readyLesson(ctx, me);
  // the bot reads the switch through a 30 s cache: wait until a lesson link opens the plain home (a lesson that is no
  // one's, so nothing can be made while the old value is still cached)
  const probe = '/quiz/teacher/' + encodeURIComponent(homeToken(ctx, me, 'portal')) + '?session=' + require('crypto').randomUUID();
  for (const end = Date.now() + SWITCH_WAIT_MS; ;) {
    const seen = await home(page, ctx, probe);
    if (seen.kind !== 'one') break;
    if (Date.now() > end) throw new Error('the bot still serves the one-lesson page ' + SWITCH_WAIT_MS / 1000 + ' s after the switch went off');
    await L.sleep(3000);
  }
  await base.asRole(page, ctx, 'teacher');
  const makes = [];
  page.on('request', (r) => { if (/\/api\/th\/quiz\/make$/.test(new URL(r.url()).pathname)) makes.push(r.url()); });
  const target = await tapQuickQuiz(page, ctx, sid);
  expect(/\/quiz\/teacher\/[^/?]+\?session=/.test(target), 'the report\'s button does not carry the lesson: ' + target.replace(/teacher\/[^/?]+/, 'teacher/<token>'));
  await page.locator('#th-main[data-ready]').waitFor({ timeout: 30000 });
  await L.sleep(3000);
  const seen = await page.evaluate(() => ({ kind: (document.getElementById('th-top') || {}).getAttribute && document.getElementById('th-top').getAttribute('data-kind'),
    one: Boolean(document.getElementById('th-one-all')), body: document.body.innerText.replace(/\s+/g, ' ').slice(0, 300) }));
  expect(seen.kind !== 'one' && !seen.one, 'the switch is off but the page opened on the one lesson');
  expect(!/Quiz from this lesson/.test(seen.body), 'the one-lesson heading shows with the switch off');
  expect(!makes.length, 'a quiz was started on its own: ' + makes.length + ' make call(s)');
  return { tapped: 'Create Quick Quiz', home: seen.kind, makes: makes.length, page: seen.body.slice(0, 140) };
});

// @T973 — with the switch on, the report's "Create Quick Quiz" opens the quiz home on that lesson alone, making its quiz;
// no list, no library, a quiet "See all my lessons"; the ready quiz shows its topic with "Send to my class".
runs.T973 = async (page, ctx) => withKeys(ctx, { quiz_teacher_home: true, quiz_teacher_home_one_lesson: true, portal_teacher_v2: true, portal_coach_v2: false, portal_teacher_home_card: true }, async () => {
  const me = await uidOf(ctx, base.DEMO.teacher);
  const sid = await readyLesson(ctx, me);
  await base.asRole(page, ctx, 'teacher');
  const target = await tapQuickQuiz(page, ctx, sid);
  expect(target.includes('?session=' + sid), 'the button does not open the quiz home for that lesson');
  await page.locator('#th-main[data-ready]').waitFor({ timeout: 30000 });
  // the bot's 30 s cache of the one-lesson switch: reload until the page is the one-lesson page
  const t0 = Date.now();
  while ((await page.$eval('#th-top', (e) => e.getAttribute('data-kind')).catch(() => null)) !== 'one' && Date.now() - t0 < SWITCH_WAIT_MS) { await L.sleep(3000); await page.reload(); await page.locator('#th-main[data-ready]').waitFor({ timeout: 30000 }); }
  // the page starts the lesson's make right after paint; its card says so once the make is accepted
  await page.waitForFunction(() => /Making your quiz/i.test(document.getElementById('th-top').innerText), null, { timeout: 20000 }).catch(() => {});
  const first = await page.evaluate(() => ({ top: document.getElementById('th-top').innerText.replace(/\s+/g, ' '), all: (document.getElementById('th-one-all') || {}).innerText || null,
    list: [...document.querySelectorAll('#th-rows li, .th-row, #th-library, .th-lib')].some((e) => e.offsetParent !== null) }));
  expect(/Quiz from this lesson/.test(first.top), 'no "Quiz from this lesson": ' + first.top);
  expect(/Making your quiz/i.test(first.top), 'the quiz is not being made: ' + first.top);
  expect(!first.list && first.all === 'See all my lessons', 'the page shows a list or library, or no "See all my lessons": ' + JSON.stringify(first));
  // the quiz is made by the worker (the transcript quiz job, its model call replayed from the run's cassettes)
  await page.waitForFunction(() => /Send to my class/.test(document.getElementById('th-top').innerText) || /could not|try again/i.test(document.getElementById('th-top').innerText), null, { timeout: 240000 });
  const ready = await page.$eval('#th-top', (e) => e.innerText.replace(/\s+/g, ' ').trim());
  expect(/Send to my class/.test(ready), 'the quiz was not made: ' + ready.slice(0, 200));
  expect(/plant/i.test(ready), 'the ready card does not name the lesson ("Plants"): ' + ready.slice(0, 200));
  await page.click('#th-top >> text=Send to my class');
  await page.waitForSelector('#th-sheet:not([hidden])', { timeout: 15000 });
  const msg = await page.$eval('#th-msg', (m) => m.value);
  expect(/https?:\/\/\S+\/q\//.test(msg), 'the class message to copy and send has no quiz link: ' + msg.slice(0, 160));
  return { first: first.top.slice(0, 120), ready: ready.slice(0, 120), message: msg.slice(0, 120) };
});

// A ready Digital Coach report of the teacher's own: one of her recorded lessons, marked completed with a transcript about
// plants (the seed's sessions carry no transcript). Restored by the caller's run database being its own.
async function readyLesson(ctx, uid, extra) {
  // a copy, for her, of a completed Digital Coach observation of the seed (its analysis is what the report screen draws)
  const from = await L.one(ctx, "select id from coaching_sessions where status = 'completed' and analysis_data is not null order by created_at desc limit 1");
  expect(from, 'the seed has no completed Digital Coach observation to copy');
  const cols = (await ctx.sql("select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name = 'coaching_sessions' "
    + "and column_name not in ('id', 'user_id', 'session_id', 'transcript_text', 'transcript_language', 'created_at', 'duplicate_of_session_id', 'audio_hash')")).trim();
  // a Grade 4 science lesson on plants, over MIN_TRANSCRIPT_CHARS (1500): the quiz job's source check reads its length
  const T = [
    '[00:00] Teacher: Assalam o alaikum class. Today our lesson is Plants. Open your science books to the chapter on the parts of a plant.',
    '[00:25] Teacher: Every plant has roots, a stem, leaves and flowers. Who can tell me where the roots are? Yes, Ali.',
    '[00:40] Student: The roots are under the ground, Miss.',
    '[00:46] Teacher: Very good. The roots hold the plant firmly in the soil and they take in water and minerals from the soil.',
    '[01:10] Teacher: Now look at the stem. The stem holds the plant up straight. It carries water from the roots up to the leaves, like a pipe.',
    '[01:40] Teacher: Next, the leaves. Leaves are usually green and flat. The leaves make food for the whole plant using sunlight, air and water. This is called photosynthesis.',
    '[02:15] Student: Miss, why are leaves green?',
    '[02:20] Teacher: Leaves are green because they have a green colour called chlorophyll. Chlorophyll helps the leaf catch sunlight to make food.',
    '[02:50] Teacher: Then we have the flower. The flower is the most colourful part. The flower makes seeds, and from a seed a new plant grows.',
    '[03:20] Teacher: So remember the order: a seed is planted, it grows roots and a small shoot, the shoot becomes a young plant, and the grown plant makes flowers and then seeds again.',
    '[03:55] Teacher: What do plants need to grow? Let us count together: water, sunlight, air and good soil. If a plant gets no water it will dry and die.',
    '[04:30] Student: Do all plants have flowers?',
    '[04:35] Teacher: Most plants have flowers, but some, like ferns, do not. Today we will learn about plants that have flowers.',
    '[05:00] Teacher: Now, in your groups, draw a plant and label the roots, stem, leaves and flower. Write one job of each part under its label.',
    '[05:40] Teacher: Well done everyone. Tomorrow we will plant bean seeds in cups and watch them grow every day.',
  ].join(' ');
  const sid = await L.one(ctx, 'insert into coaching_sessions (user_id, transcript_text, transcript_language, created_at, ' + cols + ') select ' + L.q(uid) + ', ' + L.q((extra ? extra + ' ' : '') + T) + ", 'en', now(), " + cols
    + ' from coaching_sessions where id = ' + L.q(from) + ' returning id');
  expect(sid, 'could not copy the observation for the demo teacher');
  // her own Digital Coach recording (not a coach's observation awaiting its send), report ready
  await ctx.sql("update coaching_sessions set observer_user_id = null, observation_type = null, status = 'completed', report_generated_at = coalesce(report_generated_at, now()) where id = " + L.q(sid));
  return sid;
}
// The report screen's "Create Quick Quiz" (LessonQuizButton from="coach"): tap it, return the address it opened.
async function tapQuickQuiz(page, ctx, sid) {
  await page.goto(ctx.baseUrl + '/portal/teacher/coaching/report/' + sid, { waitUntil: 'domcontentloaded' });
  await base.bootIdle(page);
  const btn = page.locator('[data-lp-quiz]');
  await btn.waitFor({ state: 'visible', timeout: 30000 });
  const label = (await btn.innerText()).trim();
  await Promise.all([page.waitForURL(/\/quiz\/teacher\//, { timeout: 30000 }), btn.click()]);
  expect(label.length > 0, 'the button has no label');
  return page.url();
}

// @T945 — the message sent again from my quiz home is in the quiz's language, its last line too; the one-tap link from a
// WhatsApp message is the same message; a quiz with no language follows the home's.
runs.T945 = async (page, ctx) => withKeys(ctx, { quiz_teacher_home: true }, async () => {
  // the return line names the bot's own number (video-quiz-share botNumber: WHATSAPP_BOT_NUMBER), which the lane's bot is
  // started without: it is restarted once with this stack's fictional number (the portal's own, e2e-web.sh)
  await botWith(ctx, { WHATSAPP_BOT_NUMBER: '15550100000' });
  const me = await uidOf(ctx, base.DEMO.teacher);
  const mk = async (lang, topic, msg) => {
    const sc = await L.one(ctx, "insert into quiz_share_codes (code, quiz_id, teacher_user_id, teacher_name, topic, language, active, uses_count, created_at) "
      + "select " + L.q('SA' + Math.random().toString(36).slice(2, 8).toUpperCase()) + ", quiz_id, " + L.q(me) + ", teacher_name, " + L.q(topic) + ", " + L.q(lang || 'en') + ", true, 0, now() from quiz_share_codes where code = 'AB12CD' returning id");
    const qid = await L.one(ctx, "insert into quizzes (teacher_id, quiz_source, topic, grade, subject, status, language, total_students_sent, meta) values ("
      + [L.q(me), "'transcript'", L.q(topic), "'4'", "'science'", "'sent'", lang ? L.q(lang) : 'null', '0', L.q(JSON.stringify({ student_message: msg, share_code_id: sc })) + '::jsonb'].join(', ') + ') returning id');
    await ctx.sql('update quiz_share_codes set quiz_id = ' + L.q(qid) + ' where id = ' + L.q(sc));
    return qid;
  };
  const EN = 'Quiz time! Your teacher has sent a quiz on Plants. Tap here: https://example.test/q/AB';
  const UR = 'کوئز کا وقت! آپ کے استاد نے پودوں پر کوئز بھیجا ہے۔ یہاں دبائیں: https://example.test/q/AB';
  const enQ = await mk('en', 'Plants (send again)', EN), urQ = await mk('ur', 'پودے (دوبارہ)', UR), noQ = await mk(null, 'Seeds (no language)', EN);
  const send = async (homeLang, quizId) => {
    const r = await page.request.post(ctx.baseUrl + '/api/th/send', { data: { t: homeToken(ctx, me, 'menu', homeLang), kind: 'again', id: quizId, lang: homeLang } });
    const j = await r.json().catch(() => ({}));
    expect(r.status() === 200 && typeof j.message === 'string', 'send again -> ' + r.status() + ' ' + JSON.stringify(j).slice(0, 120));
    return j.message;
  };
  await L.sleep(500);
  const enFromUr = await send('ur', enQ);
  const last = enFromUr.trim().split('\n').pop();
  expect(/^Any day: send “quiz” to this number/.test(last), 'an English quiz sent from an Urdu home ends with "' + last + '"');
  expect(!/[؀-ۿ]/.test(enFromUr), 'the English quiz\'s message carries Urdu: ' + enFromUr);
  const urFromEn = await send('en', urQ);
  const lastUr = urFromEn.trim().split('\n').pop();
  expect(lastUr.startsWith('کسی بھی دن اس نمبر پر ”کوئز“ لکھ کر بھیجیں'), 'an Urdu quiz sent from an English home ends with "' + lastUr + '"');
  const none = await send('ur', noQ);
  expect(none.trim().split('\n').pop().startsWith('کسی بھی دن'), 'a quiz with no language does not follow the Urdu home: ' + none.trim().split('\n').pop());
  // the page itself: the Urdu home's "Send again" sheet for the English quiz
  await page.goto(ctx.baseUrl + '/quiz/teacher/' + encodeURIComponent(homeToken(ctx, me, 'menu', 'ur')), { waitUntil: 'domcontentloaded' });
  await page.locator('#th-main[data-ready]').waitFor({ timeout: 30000 });
  // the one tap from a WhatsApp message: /quiz/teacher/<qf>/fwd → wa.me with the same message
  delete process.env.WEB_QUIZ_TOKEN_SECRET; process.env.INTERNAL_API_KEY = ctx.internalKey;
  const qf = botModule(ctx, 'shared/services/first-touch/quiz-forward.js');
  const surface = 'wa_handout';
  const tok = qf.signForward({ quizId: enQ, surface, lang: 'ur' });
  expect(tok, 'could not sign a one-tap link (surface ' + surface + ')');
  const r = await page.request.get(ctx.baseUrl + '/quiz/teacher/' + tok + '/fwd', { maxRedirects: 0 });
  const loc = r.headers().location || '';
  const text = decodeURIComponent((/[?&]text=([^&]*)/.exec(loc) || [])[1] || '');
  expect(r.status() === 302 && text.trim().split('\n').pop().startsWith('Any day: send “quiz” to this number'), 'the one-tap link opens "' + text.slice(-80) + '" (' + r.status() + ')');
  return { englishFromUrduHome: last, urduFromEnglishHome: lastUr, noLanguage: none.trim().split('\n').pop().slice(0, 40), oneTap: text.trim().split('\n').pop().slice(0, 60) };
});

// @T968 — "quiz" on WhatsApp lists a Grade 1-5 plan the teacher READ in the teacher app this week (a niete_lp_opens row,
// never delivered) with "From lesson plan", like a delivered one; its row's tap makes its quiz exactly as a delivered
// plan's: the two picked from the same list, side by side (quiz source, how it was made, its path to sent).
runs.T968 = async (page, ctx) => withKeys(ctx, { quiz_one_door: false, quiz_teacher_home: false }, async () => {
  const phone = e164(base.DEMO.teacher);
  const me = await uidOf(ctx, base.DEMO.teacher);
  // two Grade 1-5 lessons that can take a quiz: an ingested slide script (niete_lp_asset_sources) and a lesson asset at that
  // exact version — added to this run's own database when the seed's current asset is a later version than its script
  const srcs = await L.rows(ctx, "select lesson_id, version_stamp, content_hash from niete_lp_asset_sources where lesson_id ~ '^grade_[1-5]_' and lesson_id !~ '^grade_[1-5]_urdu_ch[1-3]_' and lesson_id !~ 'islamiat' order by lesson_id limit 2");
  if (srcs.length < 2) return { blocked: 'the run database has fewer than two Grade 1-5 lessons with an ingested slide script (niete_lp_asset_sources: ' + srcs.length + ')' };
  const pairs = [];
  for (const [lessonId, vs, ch] of srcs) {
    const at = [L.q(lessonId), L.q(vs), L.q(ch)];
    let id = await L.one(ctx, "select id from niete_lp_assets where asset_kind = 'lesson' and lesson_id = " + at[0] + ' and version_stamp = ' + at[1] + ' and content_hash = ' + at[2] + ' limit 1');
    await ctx.sql("update niete_lp_assets set is_current = false where asset_kind = 'lesson' and lesson_id = " + at[0] + (id ? ' and id <> ' + L.q(id) : ''));
    if (!id) id = await L.one(ctx, "insert into niete_lp_assets (lesson_id, version_stamp, content_hash, r2_key, bytes, asset_kind, is_current, created_at) values (" + at.join(', ') + ", " + L.q('e2e/' + lessonId + '.pdf') + ", 1, 'lesson', true, now() - interval '2 hours') returning id");
    else await ctx.sql("update niete_lp_assets set created_at = now() - interval '2 hours', is_current = true where id = " + L.q(id));
    pairs.push([lessonId, id, vs, ch]);
  }
  const [readRow, sentRow] = pairs;
  await ctx.sql("delete from quizzes where teacher_id = " + L.q(me) + " and quiz_source = 'lp_v8'");
  const openId = await L.one(ctx, "insert into niete_lp_opens (user_id, plan_kind, plan_ref, lang, source, opened_at) values (" + [L.q(me), "'k5'", L.q(readRow[0]), "'en'", "'viewer'", "now() - interval '1 hour'"].join(', ') + ') returning id');
  const g = (id) => Number((/^grade_(\d)/.exec(id) || [])[1]);
  await ctx.sql("insert into niete_lp_downloads (user_id, lesson_id, asset_id, version_stamp, content_hash, status, grade, created_at) values ("
    + [L.q(me), L.q(sentRow[0]), L.q(sentRow[1]), L.q(sentRow[2]), L.q(sentRow[3]), "'sent'", String(g(sentRow[0])), "now() - interval '1 hour'"].join(', ') + ')');
  const list = async () => {
    for (const end = Date.now() + 60000; Date.now() < end;) {
      const { last } = await base.mock(ctx, 'GET', '/outbox?to=' + phone);
      await base.mock(ctx, 'POST', '/inject', { kind: 'text', from: phone, text: 'quiz' });
      for (const until = Date.now() + 10000; Date.now() < until;) {
        const { items } = await base.mock(ctx, 'GET', '/outbox?to=' + phone + '&after=' + last);
        const it = (items || []).find((x) => x.interactive && x.interactive.type === 'list');
        if (it) return it;
        await L.sleep(500);
      }
    }
    throw new Error('"quiz" brought no list');
  };
  const rowsOf = (it) => [].concat(...((it.interactive.action || {}).sections || []).map((s) => s.rows || []));
  const it = await list();
  const rows = rowsOf(it);
  const readKey = 'lsn_lp_v8_' + openId;
  const readListed = rows.find((r) => String(r.id).endsWith(readKey) || String(r.id).includes(openId));
  const sentListed = rows.find((r) => r !== readListed && /From lesson plan/.test(r.description || '') && !String(r.id).includes(openId));
  expect(readListed, 'the plan read in the app is not listed: ' + JSON.stringify(rows.map((r) => [r.id, r.title, r.description])));
  expect(/From lesson plan/.test(readListed.description || ''), 'the app-read plan\'s row does not say "From lesson plan": ' + JSON.stringify(readListed));
  expect(sentListed, 'the delivered plan is not listed beside it: ' + JSON.stringify(rows.map((r) => [r.id, r.title, r.description])));
  // each row tapped; each quiz followed to the end of its making
  const made = async (row, lessonId) => {
    const { last } = await base.mock(ctx, 'GET', '/outbox?to=' + phone);
    await base.mock(ctx, 'POST', '/inject', { kind: 'list', from: phone, id: row.id, title: row.title });
    const qid = await (async () => { for (const end = Date.now() + 30000; Date.now() < end;) { const q = await L.one(ctx, "select id from quizzes where teacher_id = " + L.q(me) + " and quiz_source = 'lp_v8' and meta::text like " + L.q('%' + lessonId + '%') + ' order by created_at desc limit 1'); if (q) return q; await L.sleep(1000); } return null; })();
    expect(qid, 'the tap on "' + row.title + '" made no quiz');
    let r = null;
    for (const end = Date.now() + 240000; Date.now() < end;) {
      // a language question first: answered with the first button, as a teacher would
      const { items } = await base.mock(ctx, 'GET', '/outbox?to=' + phone + '&after=' + last);
      const ask = (items || []).find((x) => x.interactive && x.interactive.type === 'button' && !x._answered);
      if (ask) { ask._answered = true; const b = ask.interactive.action.buttons[0].reply; await base.mock(ctx, 'POST', '/inject', { kind: 'button', from: phone, id: b.id, title: b.title }); }
      const [[status, src, how]] = await L.rows(ctx, "select status, quiz_source, coalesce(meta->>'source','') from quizzes where id = " + L.q(qid));
      r = { status, src, how };
      if (['sent', 'failed', 'skipped'].includes(status)) break;
      await L.sleep(3000);
    }
    return r;
  };
  const viaRead = await made(readListed, readRow[0]);
  const viaSent = await made(sentListed, sentRow[0]);
  expect(viaRead.src === 'lp_v8' && viaRead.src === viaSent.src && viaRead.how === viaSent.how && viaRead.status === viaSent.status,
    'the app-read plan\'s quiz is not made as the delivered one\'s: ' + JSON.stringify({ read: viaRead, delivered: viaSent }));
  expect(viaRead.status === 'sent', 'the quiz was not made: ' + JSON.stringify(viaRead));
  return { listed: { read: [readListed.title, readListed.description], delivered: [sentListed.title, sentListed.description] }, read: viaRead, delivered: viaSent };
});

// @T976 — the one-lesson page opened for a lesson PLAN (?lesson=lsn_lp_v8_<delivery id>) names it under "Quiz from this
// lesson", as the K-5 catalog names it, in the boot the page arrives with. Another teacher's lesson, one under religious review
// (Islamiyat) and a name read slower than the page's 400 ms wait (the delivery table held by a lock from a second session)
// leave the page as it was, with no name line.
runs.T976 = async (page, ctx) => withKeys(ctx, { quiz_teacher_home: true, quiz_teacher_home_one_lesson: true }, async () => {
  const me = await uidOf(ctx, base.DEMO.teacher);
  const other = await L.one(ctx, 'select id from users where id <> ' + L.q(me) + ' and deleted_at is null order by created_at limit 1');
  const asset = await L.one(ctx, 'select id from niete_lp_assets limit 1');
  if (!asset) return { blocked: 'the run database has no niete_lp_assets row for a sent delivery to point at' };
  const sent = (uid, lessonId, subject, grade) => L.one(ctx, 'insert into niete_lp_downloads (user_id, lesson_id, asset_id, status, grade, subject) values ('
    + [L.q(uid), L.q(lessonId), L.q(asset), "'sent'", String(grade), L.q(subject)].join(', ') + ') returning id');
  const key = (id) => 'lsn_lp_v8_' + id;
  const EN_NAME = 'All About Me: Key Words', UR_NAME = 'اپنا تعارف — نام، عمر اور جماعت';
  const mine = await sent(me, 'grade_1_english_ch1_seg1', 'english', 1);
  const urdu = await sent(me, 'grade_1_general_knowledge_ch1_seg1', 'general_knowledge', 1);
  const held = await sent(me, 'grade_1_islamiat_ch2_seg1', 'islamiat', 1);
  const theirs = await sent(other, 'grade_1_english_ch1_seg1', 'english', 1);
  const open = async (lang, lessonKey) => {
    const path = '/quiz/teacher/' + encodeURIComponent(homeToken(ctx, me, 'menu', lang)) + '?lesson=' + encodeURIComponent(lessonKey);
    const html = await (await page.request.get(ctx.baseUrl + path)).text();
    const seen = await home(page, ctx, path, { untilKind: 'one' });
    const lines = await page.evaluate(() => {
      const say = document.querySelector('#th-top .th-say');
      const sub = say && say.nextElementSibling && say.nextElementSibling.classList.contains('th-sub') ? say.nextElementSibling : null;
      return { say: say ? say.innerText.trim() : null, sub: sub ? sub.innerText.trim() : null };
    });
    return { ...seen, ...lines, html };
  };
  // a lock on the delivery table from a second session: the bot's name read waits it out (or not) behind it
  const holdTable = (ms) => new Promise((resolve) => {
    const { spawn } = require('child_process');
    const p = spawn(process.env.WEB_PSQL || 'psql', ['-h', '127.0.0.1', '-p', process.env.WEB_PG_PORT, '-U', 'postgres', '-d', process.env.WEB_DB_NAME, '-qAtc',
      'begin; lock table niete_lp_downloads in access exclusive mode; select pg_sleep(' + (ms / 1000) + '); commit;'], { stdio: 'ignore' });
    setTimeout(() => resolve(p), 150);   // the lock is taken before the page is asked for
  });

  const en = await open('en', key(mine));
  expect(en.kind === 'one', 'the page did not open on the one lesson (top card: ' + en.kind + ')');
  expect(en.say === 'Quiz from this lesson', 'no "Quiz from this lesson": ' + en.say);
  expect(en.sub === EN_NAME, 'the line under it is not the lesson\'s name: ' + JSON.stringify(en.sub));
  expect(en.html.includes(JSON.stringify(EN_NAME).slice(1, -1)), 'the name is not in the page as it arrives (it was fetched after)');
  const ur = await open('ur', key(mine));
  expect(ur.say === 'اس سبق کا کوئز' && ur.sub === EN_NAME, 'the Urdu page does not say «اس سبق کا کوئز» over the name: ' + JSON.stringify([ur.say, ur.sub]));
  const urOnEn = await open('en', key(urdu));
  expect(urOnEn.sub === UR_NAME, 'an Urdu lesson on an English page is not named in Urdu script: ' + JSON.stringify(urOnEn.sub));
  // a slow database, still inside the wait: the name comes with the page all the same
  const lockShort = await holdTable(250);
  const slow = await open('en', key(mine));
  lockShort.kill();
  expect(slow.sub === EN_NAME, 'on a slower database the name did not come with the page: ' + JSON.stringify(slow.sub));
  // as before, with no name line: another teacher's lesson, a lesson under religious review, a name read too late
  const plain = {};
  for (const [label, k] of [['another teacher', key(theirs)], ['religious review', key(held)]]) {
    const s = await open('en', k);
    expect(s.sub === null, label + '\'s lesson is named: ' + JSON.stringify(s.sub));
    plain[label] = s.say;
  }
  const lockLong = await holdTable(3000);
  const late = await open('en', key(mine));
  lockLong.kill();
  expect(late.sub === null, 'a name read slower than the wait still shows: ' + JSON.stringify(late.sub));
  return { en: [en.say, en.sub], ur: [ur.say, ur.sub], urduLessonOnEnglishPage: urOnEn.sub, slowWithinWait: slow.sub, noNameLine: { ...plain, tooLate: late.say } };
});

// @T996 — with web_quiz_practice_play on, a registered teacher who sends "quiz", opens the link and taps "I want to play"
// gets the child home of her class's grade as a class preview (no child named, nothing written), whose Back returns to her
// quiz home; with the switch off the server's answer wins and her quiz home opens.
// The child home is web_quiz_home_v3's (web-quiz-hub-home practiceHub answers a preview only with it on), so it is on here.
runs.T996 = async (page, ctx) => withKeys(ctx, { quiz_one_door: true, quiz_teacher_home: true, web_quiz_practice_play: true, web_quiz_home_v3: true }, async () => {
  const phone = e164(base.DEMO.teacher);
  const me = await uidOf(ctx, base.DEMO.teacher);
  const counts = () => L.one(ctx, "select (select count(*) from students) || '/' || (select count(*) from quiz_sessions) || '/' || (select count(*) from web_quiz_bindings)").catch(() => L.one(ctx, "select (select count(*) from students) || '/' || (select count(*) from quiz_sessions)"));
  const roleBefore = await L.one(ctx, 'select role from users where id = ' + L.q(me));
  // "quiz" on WhatsApp → the one link (the bot's switch cache: re-sent until the link comes)
  const { url } = await base.sendUntilLink(ctx, phone, 'quiz', /https?:\/\/[^\s"]+\/quiz\/go\/[A-Za-z0-9._-]+/, 75000);
  const link = url.replace(/^https?:\/\/[^/]+/, ctx.baseUrl);
  const play = async () => {
    const before = await counts();
    await page.goto(link, { waitUntil: 'domcontentloaded' });
    await page.locator('#th-main[data-ready]').waitFor({ timeout: 30000 });
    // "Not a teacher? Change" → the one question → "I want to play"
    await Promise.all([page.waitForURL(/\/quiz\/go\//, { timeout: 20000 }), page.click('#th-change-go')]);
    await page.waitForSelector('[data-side="child"]', { state: 'visible', timeout: 20000 });
    const label = (await page.$eval('[data-side="child"]', (e) => e.innerText.replace(/\s+/g, ' ').trim()));
    await Promise.all([page.waitForURL((u) => !/\/quiz\/go\//.test(u.pathname), { timeout: 30000 }), page.click('[data-side="child"]')]);
    await L.sleep(2500);
    return { label, at: new URL(page.url()), before, after: await counts(), body: (await L.text(page)).replace(/\s+/g, ' ').slice(0, 300) };
  };
  const on = await play();
  expect(/I want to play/.test(on.label), 'the child tile reads "' + on.label + '"');
  expect(on.at.pathname.startsWith('/h/'), '"I want to play" opened ' + on.at.pathname + ', not the child home');
  const tok = on.at.pathname.split('/h/')[1];
  const pl = (() => { try { return JSON.parse(Buffer.from(tok.split('.')[0], 'base64url').toString()); } catch (_) { return {}; } })();
  expect(pl.pr === 1 && (!pl.ids || !pl.ids.length) && pl.g >= 1 && pl.g <= 5, 'the child home is not a class preview of a grade: ' + JSON.stringify({ pr: pl.pr, ids: pl.ids, g: pl.g }));
  expect(on.before === on.after, 'something was written under a child (' + on.before + ' -> ' + on.after + ')');
  // its Back returns to the quiz home
  const back = await page.$('#wq-back, [data-back], a[href^="/quiz/teacher/"], .wqh-back');
  expect(back, 'the preview has no Back: ' + on.body);
  await Promise.all([page.waitForURL(/\/quiz\/teacher\//, { timeout: 20000 }), back.click()]);
  // off: the server's answer wins, the quiz home opens
  await ctx.sql("delete from app_settings where key = 'web_quiz_practice_play'");
  let off = null;
  for (const until = Date.now() + 50000; Date.now() < until;) { off = await play(); if (off.at.pathname.startsWith('/quiz/teacher/')) break; await L.sleep(4000); }
  expect(off.at.pathname.startsWith('/quiz/teacher/'), 'with the switch off "I want to play" opened ' + off.at.pathname + ', not the quiz home');
  const roleAfter = await L.one(ctx, 'select role from users where id = ' + L.q(me));
  expect(roleAfter === roleBefore, 'her role changed: ' + roleBefore + ' -> ' + roleAfter);
  return { on: { opened: '/h/<preview>', grade: pl.g, written: on.before + ' -> ' + on.after, back: 'quiz home' }, off: off.at.pathname.replace(/teacher\/[^/]+/, 'teacher/<token>'), role: roleAfter };
});

// Restart the run's bot with extra env on top of its own (local-stack.sh restart, as leader-assess.cjs does). Once per run.
let botEnv = null;
async function botWith(ctx, extra) {
  const key = JSON.stringify(extra);
  if (botEnv === key) return;
  const path = require('path'); const { execFile } = require('child_process');
  const port = new URL(ctx.baseUrl).port;
  const env = ['INTERNAL_API_KEY=' + ctx.internalKey, 'PORTAL_URL=http://localhost:' + port, 'WEB_QUIZ_BASE_URL=https://localhost:' + port,
    ...Object.entries(extra).map(([k, v]) => k + '=' + v)];
  const r = await new Promise((res) => execFile('bash', [path.join(ctx.runDir, 'src', 'bot/scripts/e2e/local-stack.sh'), 'restart', 'bot', ctx.runDir, ...env],
    { timeout: 180000 }, (err, so, se) => res({ ok: !err, out: String(so || '') + String(se || '') })));
  if (!r.ok) throw new Error('could not restart the run\'s bot: ' + r.out.split(ctx.internalKey).join('<key>').slice(-200));
  await L.sleep(1500);
  botEnv = key;
}

module.exports = { runs, homeToken, withKeys, uidOf, botWith, readyLesson };
