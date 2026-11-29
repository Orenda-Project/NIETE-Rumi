// KNOWN DESIGN DEBT (Nov 2026): lesson plans are spread over ~20 tables, one set per product generation
// (K-5 v8/v9, 6-12, GB, legacy). Do NOT add another per-region or per-generation LP table, cache or env
// flag: extend the existing table with the book as the separator, say so in the PR, and ask the operator
// (Hataf) before any new LP table.
// Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
/**
 * bd-snkn32 — "Make my own" lesson plan: the request, and the status read.
 *
 * WHAT IT IS. A teacher's five answers about her class rewrite the chapter's 6-12 plan for her room. The rewrite is
 * the existing edit lane (lp612-author reviseLessonPlan) applied to the STORED shared document, and the result is a
 * FORK under lp612/{tv}/{lang}/edits/ — the shared render, which has no user dimension, is never written. Her row in
 * niete_lp612_own_plans says she holds it.
 *
 * THE SHARED PLAN COMES FIRST. A fork needs the shared document to start from. When it has not been written yet, it
 * is asked for exactly as her tapping that plan would ask (Serving.requestLesson, surface portal), and her job waits
 * for it (lp612-own.worker). No new step for her.
 *
 * ENGLISH ONLY in this phase: the fork starts from the English document, because an Urdu document carries an overlay
 * the rewrite would leave stale. Urdu is a follow-up.
 *
 * STATUS RIDES THE 6-12 POLL. Her fork's id is answered by the same /lp612/status and /lp612/file the portal already
 * uses (lp612-browse renderStatus falls back here on a miss), so the waiting page, the viewer and the PDF relay need
 * no second path. The read is by id AND her user id, so nobody else's fork is ever answered.
 *
 * GRADES 1–5 (bd-snkn32.4). A `lessonId` (a grades 1–5 day) instead of a segment: the parent is that day's own stored
 * plan (its slide script), so nothing is asked for first, and the row carries `lesson_id` and the BOOK's language (an
 * Urdu book's plan is rewritten in Urdu). Same table (V1.9.7 widens it), same job type, same status poll.
 *
 * Dependencies are injected (createOwnService) so the rules are testable without Supabase, R2 or a queue.
 */

const { parseOwnAnswers } = require('./lp612-own-instruction');
const { dailyLimit, karachiDayStart, changesLeft, bandOf } = require('./lp-own-edit-guard');
const { parseExtend, isAdjacentNext } = require('./lp612-own-extend');
const { parseK5Pages } = require('./lp-k5-own-pages');
const { check612Pages } = require('./lp612-own-pages');
const { requestKey, createDedupe } = require('./lp-own-dedupe');

const OWN_TABLE = 'niete_lp612_own_plans';
const OWN_JOB_TYPE = 'lp612_own';
const OWN_LANG = 'en';
/** The template of a grades 1–5 fork: the stored slide script, rewritten (lp-k5-own) and printed (lp-k5-own-render). */
const K5_TV = 'k5_own_v1';
/** Her status read. Plus the AI reviewer's library verdict (V1.9.9) and her change chain's root (V1.9.8). */
const OWN_READ = 'id, user_id, segment_id, lesson_id, status, r2_key, error_code, lang, started_at, completed_at, '
  + 'parent_own_id, library_eligible, review_score, answers'; // answers: a goal-unit day's band (bd-snkn32.59.4), never sent out

/** Queue her row's job; a queue that fails marks the row failed, so it never counts (shared with lp612-own-change). */
async function queueOwn(d, row, key, correlationId) {
    try {
      await d.queueJob(key, OWN_JOB_TYPE, { ownId: row.id, correlationId }, {
        // Volatile parts first, as lp612-serving's enqueue does: the clock keeps a retry from deduping away.
        deduplicationId: `${Date.now()}-${OWN_JOB_TYPE}-${row.id}`.slice(0, 128),
      });
    } catch (err) {
      d.log('LP 6-12 own: could not enqueue', { ownId: row.id, key, error: err.message, correlationId });
      await d.patchOwn(row.id, {
        status: 'failed', error_code: 'ENQUEUE_FAILED', error_detail: err.message, completed_at: new Date().toISOString(),
      });
      return { outcome: 'error' };
    }
    return { outcome: 'queued', ownId: row.id };
}

function createOwnService(deps) {
  const d = deps;
  const queue = (row, key, correlationId) => queueOwn(d, row, key, correlationId);
  const now = () => (d.now ? d.now() : Date.now());

  /** bd-snkn32.4 — a grades 1–5 day: its own stored plan is the parent, in its book's language. */
  async function requestK5({ userId, lessonId, answers, pages, correlationId }) {
    const lesson = await d.k5Lesson(lessonId);
    if (!lesson) return { outcome: 'not_found' };
    // bd-snkn32.17 — her own page range, checked against the day's pages; kept in her answers (JSONB, no new column).
    const p = parseK5Pages(pages, lesson.pages || null);
    if (!p.ok) return { outcome: 'bad_request', error: p.error };
    if (p.pages) answers = { ...answers, pages: p.pages };
    const row = await d.insertOwn({
      user_id: userId,
      lesson_id: lessonId,
      lang: lesson.lang, // already clamped to the book's language (lp-k5-own-source)
      template_version: K5_TV,
      status: 'authoring',
      answers,
      correlation_id: correlationId,
    });
    if (!row || !row.id) return { outcome: 'error' };
    return queue(row, lessonId, correlationId);
  }

  /**
   * bd-snkn32.14 — "Add the next lesson's pages": the next lesson must be the ADJACENT one in the SAME book and chapter
   * (the book's order), checked here before anything is written. Its shared plan is asked for like hers. null = fine.
   */
  async function checkExtend({ segmentId, extend, userId, tv, correlationId }) {
    const first = await d.loadSegment(segmentId);
    const rows = first ? await d.chapterSegments(first) : [];
    if (!isAdjacentNext(first, extend.next, rows)) {
      return { outcome: 'bad_request', error: 'extend.next is not the next lesson of this chapter' };
    }
    const doc = await d.readStoredDoc({ segmentId: extend.next, lang: OWN_LANG, tv, correlationId });
    if (doc) return null;
    const asked = await d.requestParent({ segmentId: extend.next, userId, lang: OWN_LANG, surface: 'portal', correlationId });
    const outcome = asked && asked.outcome;
    if (outcome === 'held' || outcome === 'not_found') return { outcome };
    if (outcome === 'error' || outcome === 'deliver_failed') return { outcome: 'error' };
    return null;
  }

  // bd-m8zwt1.18 — the same teacher, day and answers within a minute is one plan: repeats get the first one's id.
  const once = createDedupe({ now });
  async function requestOwn(args = {}) {
    if (!args.userId) return makeOwn(args);
    return once(requestKey(args), () => makeOwn(args));
  }

  async function makeOwn({ userId, segmentId, lessonId, answers, correlationId = null } = {}) {
    if (userId && !segmentId && !lessonId && answers && answers.unit && answers.unit.start === 'goals') {
      // bd-snkn32.59.4 (queue #165) — a day of her GOAL unit: no segment, no book day (lp-own-unit-request).
      return require('./lp-own-unit-request').requestGoalUnitDay({ ...d, now }, queue, { userId, answers, correlationId, tv: K5_TV });
    }
    if (!userId || (!segmentId === !lessonId)) {
      return { outcome: 'bad_request', error: 'userId and one of segmentId or lessonId are required' };
    }
    // bd-snkn32.13: a 6–12 segment's answers are checked against its grade band's ways (a 1–5 day: the primary ones).
    const parsed = parseOwnAnswers(answers, lessonId ? { lessonId } : { segmentId });
    if (!parsed.ok) return { outcome: 'bad_request', error: parsed.error };
    const ext = parseExtend(answers.extend);
    if (!ext.ok) return { outcome: 'bad_request', error: ext.error };
    if (ext.extend && lessonId) return { outcome: 'bad_request', error: 'extend is for a grades 6-12 lesson' };
    // bd-snkn32.15: five makes + changes per Pakistan day, checked before anything is written or asked for.
    if ((await d.countToday(userId, karachiDayStart(now()))) >= dailyLimit(d.env || process.env)) return { outcome: 'daily_limit' };
    if (parsed.answers.goal) {
      // bd-snkn32.56 — a goal start: off for everyone but portal_lp_own_goal_start's list (checked here, fail-closed),
      // and it is the book-less path, so no book pages and no next lesson ride with it.
      let on = false;
      try { on = !!d.goalStartOn && (await d.goalStartOn(userId)) === true; } catch (_) { on = false; }
      if (!on) return { outcome: 'not_found' };
      if (answers.pages != null || answers.extend != null) return { outcome: 'bad_request', error: 'a goal start takes no pages or next lesson' };
    }
    // bd-snkn32.58.2 — a note dropped for a blocked word is said back to her (the app shows one line).
    const told = (out) => (parsed.answers.noteDropped && out && out.outcome === 'queued' ? { ...out, noteDropped: true } : out);
    if (lessonId) return told(await requestK5({ userId, lessonId, answers: parsed.answers, pages: answers.pages, correlationId }));
    if (!(await d.segmentExists(segmentId))) return { outcome: 'not_found' };

    const tv = d.templateVersion();
    if (ext.extend) {
      const refused = await checkExtend({ segmentId, extend: ext.extend, userId, tv, correlationId });
      if (refused) return refused;
    }
    const pg = await check612Pages(d, { segmentId, pages: answers.pages, extend: ext.extend }); // item 14
    if (!pg.ok) return { outcome: 'bad_request', error: pg.error };
    const parent = await d.readStoredDoc({ segmentId, lang: OWN_LANG, tv, correlationId });
    if (!parent) {
      const asked = await d.requestParent({ segmentId, userId, lang: OWN_LANG, surface: 'portal', correlationId });
      const outcome = asked && asked.outcome;
      if (outcome === 'held' || outcome === 'not_found') return { outcome };
      if (outcome === 'error' || outcome === 'deliver_failed') return { outcome: 'error' };
    }

    const row = await d.insertOwn({
      user_id: userId,
      segment_id: segmentId,
      lang: OWN_LANG,
      template_version: tv,
      status: 'authoring',
      answers: { ...parsed.answers, ...(ext.extend ? { extend: ext.extend } : {}), ...(pg.pages ? { pages: pg.pages } : {}) },
      correlation_id: correlationId,
    });
    if (!row || !row.id) return { outcome: 'error' };

    return told(await queue(row, segmentId, correlationId));
  }

  /** Her fork in the render row's shape (renderStatus), or null — never someone else's, never a throw. */
  async function ownStatus(ownId, userId) {
    if (!ownId || !userId) return null;
    let r;
    try {
      r = await d.selectOwn(ownId, userId);
    } catch (err) {
      d.log('LP 6-12 own: status read failed', { ownId, error: err.message });
      return null;
    }
    if (!r || r.user_id !== userId) return null;
    const out = {
      id: r.id,
      segment_id: r.segment_id || r.lesson_id || null, // bd-snkn32.4: a grades 1–5 fork names its day
      status: r.status,
      r2_key: r.r2_key,
      one_screen: null,
      error_code: r.error_code,
      lang: r.lang,
      started_at: r.started_at,
      completed_at: r.completed_at,
      library_eligible: r.library_eligible === true, // library only; never gates her plan
      review_score: r.review_score ?? null,
    };
    if (r.status !== 'ready') return out;
    // bd-snkn32.15: how many of her two changes are left, counted on the root's whole chain.
    try {
      const chain = await d.listChain(r.parent_own_id || r.id, userId);
      return { ...out, changes_left: changesLeft(chain), own_band: bandOf(r) };
    } catch (err) {
      d.log('LP 6-12 own: chain read failed', { ownId, error: err.message });
      return out;
    }
  }

  return { requestOwn, ownStatus };
}

function logInsertFailed(log, row, err) {
  log('LP 6-12 own: insert failed', { segment: row.segment_id, reason: err.message });
}

/** Is this segment in the catalogue? (A plain function: the schema guards read `.from()` calls written this way.) */
async function segmentExists(supabase, segmentId) {
  const { data, error } = await supabase
    .from('niete_lp612_segments')
    .select('segment_id')
    .eq('segment_id', segmentId)
    .maybeSingle();
  return !error && !!data;
}

/** bd-snkn32.15 — the root plan and every change row under it, hers only. */
async function listChain(supabase, rootId, userId) {
  const { data, error } = await supabase
    .from('niete_lp612_own_plans')
    .select('id, user_id, parent_own_id, edit_round, edit_request, status, r2_key, segment_id, lesson_id, lang, template_version, answers')
    .or(`id.eq.${rootId},parent_own_id.eq.${rootId}`)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
  return data || [];
}

/** bd-snkn32.15 — her makes + changes since `since` (her Pakistan midnight); failed rows never count. */
async function countToday(supabase, userId, since) {
  const { count, error } = await supabase
    .from('niete_lp612_own_plans')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId).gte('created_at', since).neq('status', 'failed');
  if (error) throw new Error(error.message);
  return count || 0;
}

/** The real wiring. Lazy requires: the queue pulls the AWS SDK, and root suites run before bot/ npm ci. */
function liveDeps() {
  const supabase = require('../config/supabase');
  const { logToFile } = require('../utils/logger');
  const Serving = require('./lp612-serving.service');
  const { templateVersion } = require('../config/lp612-flags');
  return {
    templateVersion,
    segmentExists: (segmentId) => segmentExists(supabase, segmentId),
    loadSegment: (segmentId) => require('./lp612-own-extend.store').loadSegment(supabase, segmentId),
    chapterSegments: (seg) => require('./lp612-own-extend.store').chapterSegments(supabase, seg),
    readStoredDoc: (args) => Serving.readStoredDoc(args),
    k5Lesson: (lessonId) => require('./lp-k5-own-source').k5Lesson(lessonId),
    requestParent: (args) => Serving.requestLesson(args),
    insertOwn: async (row) => {
      const out = await supabase.from('niete_lp612_own_plans').insert(row).select('id').single();
      if (out.error) logInsertFailed(logToFile, row, out.error);
      return out.error ? null : out.data;
    },
    patchOwn: async (id, fields) => {
      await supabase.from('niete_lp612_own_plans').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id);
    },
    queueJob: (...args) => require('./queue').queueJob(...args),
    selectOwn: async (id, userId) => {
      const { data, error } = await supabase
        .from('niete_lp612_own_plans')
        .select(OWN_READ)
        .eq('id', id).eq('user_id', userId).maybeSingle();
      if (error) throw new Error(error.message);
      return data || null;
    },
    listChain: (rootId, userId) => listChain(supabase, rootId, userId),
    countToday: (userId, since) => countToday(supabase, userId, since),
    goalStartOn: (userId) => require('./lp612-own-goal.store').goalStartOn(supabase, userId),
    unitOn: (userId) => require('./lp-own-unit.store').unitOn(supabase, userId), // bd-snkn32.59.4
    log: (msg, meta) => logToFile(msg, meta),
  };
}

let live = null;
const service = () => { live = live || createOwnService(liveDeps()); return live; };

module.exports = {
  createOwnService,
  queueOwn,
  liveDeps,
  listChain,
  requestOwn: (args) => service().requestOwn(args),
  ownStatus: (id, userId) => service().ownStatus(id, userId),
  OWN_TABLE,
  OWN_JOB_TYPE,
  OWN_LANG,
  K5_TV,
  OWN_READ,
};
