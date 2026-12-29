'use strict';
/**
 * The coach School Card API (services/coach-school-card.service.js). Every route runs the guards it is given —
 * the coach app v2 chain and requireSchoolCard, from portal.routes — so with app_settings.portal_coach_school_card
 * off for her, each one is a 404, the same as a route that does not exist. Inputs are checked before any read.
 *
 *   GET /coach/school/:emis/card?period=                    one of her schools for the period
 *   GET /coach/school/:emis/feature/:feature?period=        lp | dc | training | papers, a row per teacher
 *   GET /coach/school/:emis/scores/:kind?period=            dc | coach: the school's scores by teacher
 *   GET /coach/teacher/:ext/card?period=                    one teacher in her patch
 *   GET /coach/teacher/:ext/items/:feature?period=          lp | papers | training
 *   GET /coach/teacher/:ext/scores/:kind?period=            dc | coach: her scores, every practice averaged, her reports
 *   GET /coach/session/:id                                  one DC report or coach observation of a teacher in her patch
 *   GET /coach/teacher/:ext/where?period=                   Where to coach (coach only): Rifat's engine for one teacher
 *   GET /coach/school/:emis/first?period=                   Who to coach first (coach only): her school by group
 *                                                           (both bd-17v39c.4.14, where-to-coach.service.js; no period =
 *                                                           This month, Rifat's review pick 1B)
 *
 * level = primary | middle | high on the three school routes: that level's teachers only (bd-ewbzns.1).
 * period = today | week | month (default week), Pakistan days; anything else is 400. ?today=YYYY-MM-DD is taken
 * only within one day of the Pakistan date (for a page that shows its own day, and for tests).
 */
const express = require('express');
const Card = require('../services/coach-school-card.service');
const Where = require('../services/where-to-coach.service');
const { parsePeriodKey, addDays } = require('../lib/school-card-period');
const { karachiToday } = require('../lib/visit-time');

// bd-97daxo.22: up to 64 — a GB school without an EMIS is keyed by its name (40 characters).
const EMIS_RX = /^[A-Za-z0-9-]{1,64}$/;
const EXT_RX = /^\d{6,15}$/;
const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_RX = /^\d{4}-\d{2}-\d{2}$/;

const notFound = (res) => res.status(404).json({ success: false, error: 'Not found' });
const failed = (res, where, err) => {
  console.error(`coach/school-card ${where} error:`, err && err.message);
  return res.status(500).json({ success: false, error: 'Could not load this page.' });
};

/** The Pakistan day, or the page's own ?today= when it is a real date within a day of it. */
function todayOf(req, now) {
  const pk = karachiToday(now ? now() : undefined);
  const asked = req.query && req.query.today;
  if (typeof asked !== 'string' || !DAY_RX.test(asked)) return pk;
  if (new Date(`${asked}T00:00:00Z`).toISOString().slice(0, 10) !== asked) return pk;
  return asked === pk || asked === addDays(pk, -1) || asked === addDays(pk, 1) ? asked : pk;
}

/**
 * @param {{ guards?: Function[], query: Function, memo?: object, now?: () => Date, levelStates?: (userId: string) => Promise<Array>, principalRegions?: () => Promise<string[]>, visiblePrincipalRegions?: () => Promise<string[]> }} deps
 *   levelStates: the bot's training level states for a teacher (bd-hl4a4y: her Training page's "Level N of M").
 *   principalRegions: the regions whose principals count as teachers (bd-e6gbqj, coach_card_principals_teach_regions);
 *   a failed read or anything but a list is none, which is the card as it was.
 *   visiblePrincipalRegions: the regions whose card lists the observations principals made (principals_visible_regions),
 *   read the same way. Every page with coach observations takes it, so none of them counts those visits as a coach's.
 */
function createCoachSchoolCardRouter(deps) {
  const { guards = [], query, memo, now, levelStates, recordingRepairOn, principalRegions, visiblePrincipalRegions } = deps;
  const router = express.Router();

  const optsOf = (req, res) => {
    const period = parsePeriodKey(req.query && req.query.period);
    if (!period) {
      res.status(400).json({ success: false, error: 'Unknown period: use today, week or month' });
      return null;
    }
    res.set('Cache-Control', 'private, no-store');
    // bd-ewbzns.1 — ?level=primary|middle|high: a school's pages for the teachers of that level (the service reads
    // it, and anything else is the whole school).
    const level = req.query && typeof req.query.level === 'string' ? req.query.level : null;
    return { period, today: todayOf(req, now), ...(level ? { level } : {}), ...(memo ? { memo } : {}) };
  };
  const coach = (req) => req.session.portalUserId;
  // bd-e6gbqj: the school pages count the principals of a switched-on region as teachers. opts unchanged when none is on.
  const withList = async (opts, name, reader) => {
    if (!reader) return opts;
    const list = await Promise.resolve(reader()).then((v) => (Array.isArray(v) ? v.filter((r) => typeof r === 'string' && r.trim()) : []), () => []);
    return list.length ? { ...opts, [name]: list } : opts;
  };
  const withRegions = (opts) => withList(opts, 'principalRegions', principalRegions);
  const withApart = (opts) => withList(opts, 'visiblePrincipalRegions', visiblePrincipalRegions);
  const answer = async (res, where, load) => {
    try {
      const out = await load();
      if (!out) return notFound(res);
      return res.json({ success: true, ...out });
    } catch (err) {
      return failed(res, where, err);
    }
  };

  router.get('/coach/school/:emis/card', ...guards, async (req, res) => {
    const emis = String(req.params.emis || '');
    if (!EMIS_RX.test(emis)) return notFound(res);
    const opts = optsOf(req, res);
    if (!opts) return undefined;
    return answer(res, 'school', async () => Card.getSchoolCard(query, coach(req), emis,
      await withApart(await withRegions(opts))));
  });

  router.get('/coach/school/:emis/feature/:feature', ...guards, async (req, res) => {
    const emis = String(req.params.emis || '');
    const feature = String(req.params.feature || '');
    if (!EMIS_RX.test(emis) || !Card.FEATURES.includes(feature)) return notFound(res);
    const opts = optsOf(req, res);
    if (!opts) return undefined;
    return answer(res, 'feature', async () => Card.getSchoolFeature(query, coach(req), emis, feature, await withRegions(opts)));
  });

  router.get('/coach/school/:emis/scores/:kind', ...guards, async (req, res) => {
    const emis = String(req.params.emis || '');
    const kind = String(req.params.kind || '');
    if (!EMIS_RX.test(emis) || !Card.SCORE_KINDS.includes(kind)) return notFound(res);
    const opts = optsOf(req, res);
    if (!opts) return undefined;
    return answer(res, 'school-scores', async () => Card.getSchoolScores(query, coach(req), emis, kind, await withApart(await withRegions(opts))));
  });

  router.get('/coach/teacher/:ext/scores/:kind', ...guards, async (req, res) => {
    const ext = String(req.params.ext || '');
    const kind = String(req.params.kind || '');
    if (!EXT_RX.test(ext) || !Card.SCORE_KINDS.includes(kind)) return notFound(res);
    const opts = optsOf(req, res);
    if (!opts) return undefined;
    return answer(res, 'teacher-scores', async () => Card.getTeacherScores(query, coach(req), ext, kind, await withApart(opts)));
  });

  router.get('/coach/teacher/:ext/card', ...guards, async (req, res) => {
    const ext = String(req.params.ext || '');
    if (!EXT_RX.test(ext)) return notFound(res);
    const opts = optsOf(req, res);
    if (!opts) return undefined;
    return answer(res, 'teacher', async () => {
      // bd-8sr958: recording_repair on → the card lists her damaged-audio lessons (no score). Fail-closed.
      const on = recordingRepairOn ? await Promise.resolve(recordingRepairOn()).then((v) => v === true, () => false) : false;
      return Card.getTeacherCard(query, coach(req), ext, { ...await withApart(opts), recordingRepair: on });
    });
  });

  router.get('/coach/teacher/:ext/items/:feature', ...guards, async (req, res) => {
    const ext = String(req.params.ext || '');
    const feature = String(req.params.feature || '');
    if (!EXT_RX.test(ext) || !Card.ITEM_FEATURES.includes(feature)) return notFound(res);
    const opts = optsOf(req, res);
    if (!opts) return undefined;
    return answer(res, 'items', () => Card.getTeacherItems(query, coach(req), ext, feature, { ...opts, ...(levelStates ? { levelStates } : {}) }));
  });

  // bd-17v39c.4.14 — Where to coach and Who to coach first open on This month unless a period is asked (Rifat, 5 Nov:
  // her rules need 2+ sessions, which most teachers have in a month and a third do not have in a week).
  const monthFirst = (req) => (req.query && req.query.period != null && req.query.period !== '' ? req : { ...req, query: { ...req.query, period: 'month' } });

  router.get('/coach/teacher/:ext/where', ...guards, async (req, res) => {
    const ext = String(req.params.ext || '');
    if (!EXT_RX.test(ext)) return notFound(res);
    const opts = optsOf(monthFirst(req), res);
    if (!opts) return undefined;
    return answer(res, 'where', async () => Where.getWhereToCoach(query, coach(req), ext, await withApart(await withRegions(opts))));
  });

  router.get('/coach/school/:emis/first', ...guards, async (req, res) => {
    const emis = String(req.params.emis || '');
    if (!EMIS_RX.test(emis)) return notFound(res);
    const opts = optsOf(monthFirst(req), res);
    if (!opts) return undefined;
    return answer(res, 'first', async () => Where.getCoachFirst(query, coach(req), emis, await withApart(await withRegions(opts))));
  });

  router.get('/coach/session/:id', ...guards, async (req, res) => {
    const id = String(req.params.id || '');
    if (!UUID_RX.test(id)) return notFound(res);
    const opts = optsOf(req, res);
    if (!opts) return undefined;
    return answer(res, 'session', () => Card.getSession(query, coach(req), id, opts));
  });

  return router;
}

module.exports = { createCoachSchoolCardRouter, todayOf };
