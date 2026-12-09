/**
 * The teacher app's funnel, as seen from the app — bd-4r3rei.
 *
 * The WhatsApp half is the bot's (bot/shared/services/app-redirect.service.js: app_funnel.command / link_sent /
 * link_failed) and the open is app-login.routes.js (app_link.open). This file is the rest of the journey:
 *
 *   POST /api/portal/funnel/events   the pages report where she is (batched by the SPA, sendBeacon on pagehide):
 *                                    app_funnel.page_view / page_leave / page_resume
 *   actionLogger                     the key things she DOES, logged here from the server the moment the request
 *                                    succeeds: app_funnel.action (lesson plan opened, paper requested, attendance saved…)
 *
 * Both write structured events to Axiom (services/telemetry.service.js — the portal's own sink). No table, no column,
 * no change to any feature's route: Axiom is the home for this (workspace Rule 15).
 *
 * WHO SAYS WHO. The user, the journey and the session come from the portal SESSION — never from the request body. A
 * browser can say "I am on /portal/teacher/lessons" and nothing else about itself, so it cannot attribute events to
 * another teacher or another journey. The journey (set by /go from the link's token) counts for 24 hours from the tap
 * (the link itself lives 7 days: bd-zrdvmi.28); after that the same session logs journeyId null.
 *
 * WHAT IS NEVER LOGGED. Names, phones, free text, ids, query strings. Routes are normalised to their shape
 * ('/portal/coach/visit/:id/record'); `appSessionId` is a hash of the session id, never the id itself.
 *
 * It must not be the reason a page is slow or a request fails: every failure here is swallowed, the endpoint answers
 * 204 before anyone waits on Axiom, and a session that floods it is cut off (429).
 */
const crypto = require('crypto');
const express = require('express');
const { normaliseRoute, featureOfRoute, isJourneyId, JOURNEY_TTL_MS } = require('../../bot/shared/services/app-journey');
// The portal's OWN sink (the bot's loggers need pino, which this service does not install).
const telemetry = require('../services/telemetry.service');

const MAX_BODY = '8kb';
const MAX_EVENTS = 25;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_DWELL_MS = 6 * 60 * 60 * 1000;
const HOW = new Set(['nav', 'hidden', 'pagehide']);
const KINDS = { view: 'app_funnel.page_view', leave: 'app_funnel.page_leave', resume: 'app_funnel.page_resume' };
// bd-snkn32.51 (queue #134 A) — "Make my own" asks one question per screen on ONE route (the step is in the query, which
// page rows drop), so each screen reports itself: own_form.step, entered / left. Codes from these lists only.
const OWN_ROUTE = '/portal/teacher/lessons/own';
const OWN_STEPS = new Set(['pages', 'purpose', 'focus', 'size', 'level', 'resources', 'way', 'check']);
const OWN_PHASES = new Set(['enter', 'leave']);
const OWN_BANDS = new Set(['k5', 'g612']);

function emit(event, props) {
  try { telemetry.logEvent(event, props); } catch (_) { /* logging never decides the response */ }
}

/**
 * Which kind of browser this is, from the request itself — the page does not get to say it is "in WhatsApp"
 * (in-app-browser-whatsapp: classify server-side from the UA). WhatsApp's own browser carries `WA4A/<version>` on Android
 * (or announces itself in X-Requested-With), NOT `; wv)`: a bare WebView is another app's, so it is its own class. On an
 * iPhone it keeps Safari's tokens and adds `[WAiOS/<version>]`, so that tag is checked before the Safari token.
 * The only claim believed is the Android app's own 'native' — a label, not a permission. The user agent is read, never
 * stored: only the class is logged.
 */
function browserClass(req, claimed) {
  if (claimed === 'native') return 'native';
  const ua = String(req.get('user-agent') || '').slice(0, 300);
  const xrw = String(req.get('x-requested-with') || '').slice(0, 80);
  if (/WhatsApp|WA4A\/|WAiOS\//.test(ua) || /^com\.whatsapp/.test(xrw)) return 'whatsapp-iab';
  if (/Android/i.test(ua)) return /; wv\)/.test(ua) ? 'webview' : 'browser';
  if (/iPhone|iPad|iPod/i.test(ua)) {
    const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
    return !otherBrowser && !/Safari\//.test(ua) ? 'webview' : 'browser';
  }
  return 'browser';
}

/** A stable, non-reversible label for this session — the same on every row she makes until she signs in again. */
function appSessionId(session, req) {
  const id = (session && session.id) || (req && req.sessionID) || '';
  return crypto.createHash('sha256').update(`app-funnel\u0000${id}`).digest('hex').slice(0, 12);
}

/** The journey the link started, while the link is still good. */
function activeJourney(session, now) {
  const j = session && session.appJourney;
  if (!j || !isJourneyId(j.id) || !Number.isFinite(j.at)) return null;
  if (now - j.at >= JOURNEY_TTL_MS || j.at > now + 60 * 1000) return null;
  return j;
}

/** The fields every row of this session shares. */
function who(req, now) {
  const s = req.session;
  const journey = activeJourney(s, now);
  const scope = s.portalScope ? String(s.portalScope).replace(/[^a-z_]/gi, '').slice(0, 24) : '';
  return {
    userId: s.portalUserId,
    journeyId: journey ? journey.id : null,
    appSessionId: appSessionId(s, req),
    entry: scope ? `link:${scope}` : (journey ? 'app_link' : 'session'),
    ...(journey && journey.feature ? { linkFeature: String(journey.feature).slice(0, 32) } : {}),
  };
}

function requireSession(req, res, next) {
  const s = req.session;
  if (!s || !s.portalUserId) return res.status(401).end();
  return next();
}

/**
 * Per-session allowance (the IP when there is no session id): `maxRequests` calls and `maxEvents` events per window.
 * A teacher's phone sends one call every few seconds at the very most; this stops a loop, not a person.
 */
function createFunnelLimiter({ windowMs = 60 * 1000, maxRequests = 30, maxEvents = 200 } = {}) {
  const seen = new Map(); // key -> { resetAt, requests, events }
  return {
    /** → events this call may log (0 = refuse), consuming the allowance. */
    take(key, wanted, now = Date.now()) {
      if (seen.size > 5000) for (const [k, v] of seen) if (v.resetAt <= now) seen.delete(k);
      let h = seen.get(key);
      if (!h || h.resetAt <= now) { h = { resetAt: now + windowMs, requests: 0, events: 0 }; seen.set(key, h); }
      h.requests += 1;
      if (h.requests > maxRequests) return 0;
      const allowed = Math.max(0, Math.min(wanted, maxEvents - h.events));
      h.events += allowed;
      return allowed;
    },
  };
}

const clampInt = (v, max) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.floor(n), max);
};

/** A form screen of "Make my own" → ['own_form.step', props], or null. Grade, subject, band: a code or null. */
function toStepRow(ev, browser, base, now) {
  if (normaliseRoute(ev.r) !== OWN_ROUTE || !OWN_STEPS.has(ev.s) || !OWN_PHASES.has(ev.ph)) return null;
  const grade = Number.isInteger(ev.g) && ev.g >= 1 && ev.g <= 12 ? ev.g : null;
  const props = {
    _time: new Date(now - clampInt(ev.age, MAX_AGE_MS)).toISOString(),
    ...base,
    route: OWN_ROUTE,
    feature: 'lesson_plan',
    browser,
    step: ev.s,
    phase: ev.ph,
    grade,
    subject: typeof ev.sub === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(ev.sub) ? ev.sub : null,
    band: OWN_BANDS.has(ev.bd) ? ev.bd : null,
  };
  if (ev.ph === 'leave') {
    props.dwellMs = clampInt(ev.d, MAX_DWELL_MS);
    props.how = HOW.has(ev.why) ? ev.why : 'unknown';
  }
  return ['own_form.step', props];
}

/** One reported event → [eventName, props], or null when it is not something we log. */
function toRow(ev, browser, base, now) {
  if (ev && typeof ev === 'object' && ev.k === 'step') return toStepRow(ev, browser, base, now);
  if (!ev || typeof ev !== 'object' || typeof ev.k !== 'string' || !Object.prototype.hasOwnProperty.call(KINDS, ev.k)) return null;
  const route = normaliseRoute(ev.r);
  if (!route) return null;
  const props = {
    // Placed by how long ago it happened — the page's clock is never trusted, and a batch keeps its order.
    _time: new Date(now - clampInt(ev.age, MAX_AGE_MS)).toISOString(),
    ...base,
    route,
    feature: featureOfRoute(route),
    browser,
  };
  if (ev.k === 'view') props.prevRoute = normaliseRoute(ev.pr);
  if (ev.k === 'leave') {
    props.dwellMs = clampInt(ev.d, MAX_DWELL_MS);
    props.how = HOW.has(ev.why) ? ev.why : 'unknown';
  }
  return [KINDS[ev.k], props];
}

function createAppFunnelRouter({ limiter } = {}) {
  const router = express.Router();
  const limits = createFunnelLimiter(limiter || {});

  router.post(
    '/funnel/events',
    requireSession,
    (req, res, next) => {
      // Cheap refusal before any body is read: the call count only; events are counted once the batch is parsed.
      const key = appSessionId(req.session, req);
      req.funnelKey = key;
      return next();
    },
    express.text({ type: 'text/*', limit: MAX_BODY }),
    (req, res) => {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
      if (!body || typeof body !== 'object' || !Array.isArray(body.ev)) return res.status(400).end();

      const now = Date.now();
      const events = body.ev.slice(0, MAX_EVENTS);
      const allowed = limits.take(req.funnelKey, events.length, now);
      if (!allowed && events.length) return res.status(429).end();

      const browser = browserClass(req, body.b);
      const base = who(req, now);
      for (const ev of events.slice(0, allowed)) {
        const row = toRow(ev, browser, base, now);
        if (row) emit(row[0], row[1]);
      }
      return res.status(204).end();
    },
    // A body over the cap, or one the parser refuses: a quiet 4xx, never the app's error page.
    (err, _req, res, _next) => res.status(err && err.status === 413 ? 413 : 400).end(),
  );

  /**
   * bd-1d6g8o — ICT IAB row 19: a Digital Coach Submit that failed. The page said "No internet" and nothing recorded
   * which file failed or why (every request the server saw was a 200: the failure was in the phone, uploading straight
   * to storage). The page now says the step, the file (kind, its place, size, type) and the reason; this logs it as
   * dc_upload.failed with the teacher from the SESSION. Only known values pass; no names, no file names.
   */
  router.post(
    '/funnel/dc-upload-failed',
    requireSession,
    express.text({ type: 'text/*', limit: '2kb' }),
    (req, res) => {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).end();
      const now = Date.now();
      if (!limits.take(appSessionId(req.session, req), 1, now)) return res.status(429).end();
      const pick = (v, allowed) => (allowed.includes(v) ? v : 'unknown');
      const status = Number(body.status);
      const type = typeof body.type === 'string' && /^[a-z]+\/[a-z0-9.+-]{1,60}$/i.test(body.type) ? body.type.toLowerCase() : 'unknown';
      const { journeyId, ...base } = who(req, now);
      // bd-8sr958 (queue #320) — a recording the page found damaged (or empty) at the pick is NOT a failed upload: it is
      // counted on its own (recording.damaged_at_pick) and never adds to dc_upload.failed.
      if (body.reason === 'damaged' || body.reason === 'empty') {
        emit('recording.damaged_at_pick', {
          ...base, journeyId, feature: 'ai_coaching', browser: browserClass(req, body.b),
          kind: body.reason, sizeBytes: clampInt(body.sizeBytes, 2 * 1024 * 1024 * 1024), type,
          recorder: typeof body.recorder === 'string' && /^[A-Za-z0-9 =._-]{1,60}$/.test(body.recorder) ? body.recorder : null,
        });
        return res.status(204).end();
      }
      emit('dc_upload.failed', {
        ...base,
        journeyId,
        feature: 'ai_coaching',
        browser: browserClass(req, body.b),
        stage: pick(body.stage, DC_UPLOAD_STAGES),
        kind: pick(body.kind, DC_UPLOAD_KINDS),
        item: clampInt(body.item, 20),
        items: clampInt(body.items, 20),
        status: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
        reason: pick(body.reason, DC_UPLOAD_REASONS),
        sizeBytes: clampInt(body.sizeBytes, 2 * 1024 * 1024 * 1024),
        type,
        elapsedMs: clampInt(body.elapsedMs, 60 * 60 * 1000),
        // bd-bmc9a0.1 — ICT IAB rows 28-29: how much of the part left the phone, whether the phone said it was online,
        // and what was sent (an in-memory copy of a picked file, a slice of one, or the page's own Blob).
        sentBytes: clampInt(body.sentBytes, 2 * 1024 * 1024 * 1024),
        online: typeof body.online === 'boolean' ? body.online : null,
        sentAs: pick(body.sentAs, DC_UPLOAD_SENT_AS),
        // bd-r2uzg1.9 — ICT IAB row 29: the browser's own name for a failed read of a picked file, and what a picked
        // "photo" is from its first bytes. Absent stays null; anything not on the lists is 'unknown'.
        errName: body.errName == null ? null : pick(body.errName, DC_UPLOAD_ERR_NAMES),
        magic: body.magic == null ? null : pick(body.magic, DC_UPLOAD_MAGIC),
        // bd-q261rec (queue #261) — sent in pieces: the piece that failed (-1: asking our API), of how many, on which try.
        // Absent (a file sent whole) stays null.
        piece: body.piece == null ? null : (Number.isInteger(body.piece) && body.piece >= -1 && body.piece < 5000 ? body.piece : null),
        pieces: body.pieces == null ? null : clampInt(body.pieces, 5000),
        attempt: body.attempt == null ? null : clampInt(body.attempt, 1000),
      });
      return res.status(204).end();
    },
    (err, _req, res, _next) => res.status(err && err.status === 413 ? 413 : 400).end(),
  );

  /**
   * The coach's microphone check (portal lib/assess/micReport.ts), logged as sa_mic.check. A check that failed on a
   * coach's iPhone left no trace: it runs only on the phone. The page says what the phone did (the browser's reason for
   * a refused microphone, the recorder's type and bytes, the meter's loudest level, the AudioContext's state, a refused
   * play-back, the track's settings) and then what the coach answered. The user comes from the SESSION; the phone, its
   * major version and its browser are classed here from the user agent, which is never stored. Only known values pass.
   */
  /**
   * bd-zrdvmi.21 — ICT Feedback sheet, GB row 3: the lesson-plan reader's "Can't show it here" (components/
   * LessonPlanViewer via lib/lpViewerReport.ts). The server answered every file request with 200, so the failure is in
   * the phone: which step (download, loading the reader, reading the file, drawing page 1), the HTTP status or the
   * browser's reason, the file's size and page 1's shape, how long it ran, online or not. Teacher from the SESSION.
   */
  router.post(
    '/funnel/lp-viewer-failed',
    requireSession,
    express.text({ type: 'text/*', limit: '2kb' }),
    (req, res) => {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).end();
      const now = Date.now();
      if (!limits.take(appSessionId(req.session, req), 1, now)) return res.status(429).end();
      const pick = (v, allowed) => (allowed.includes(v) ? v : 'unknown');
      const status = Number(body.status);
      const { journeyId, ...base } = who(req, now);
      emit('lp_viewer.failed', {
        ...base,
        journeyId,
        feature: 'lesson_plan',
        browser: browserClass(req, body.b),
        stage: pick(body.stage, LP_VIEWER_STAGES),
        lane: pick(body.lane, LP_VIEWER_LANES),
        reason: pick(body.reason, LP_VIEWER_REASONS),
        status: body.status != null && Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
        errName: body.errName == null ? null : (typeof body.errName === 'string' && /^[A-Za-z]{1,40}$/.test(body.errName) ? body.errName : 'unknown'),
        sizeBytes: clampInt(body.sizeBytes, 200 * 1024 * 1024),
        pages: clampInt(body.pages, 10000),
        pageWidth: clampInt(body.pageWidth, 100000),
        pageHeight: clampInt(body.pageHeight, 100000),
        elapsedMs: clampInt(body.elapsedMs, 60 * 60 * 1000),
        online: typeof body.online === 'boolean' ? body.online : null,
      });
      return res.status(204).end();
    },
    (err, _req, res, _next) => res.status(err && err.status === 413 ? 413 : 400).end(),
  );

  router.post(
    '/funnel/mic-check',
    requireSession,
    express.text({ type: 'text/*', limit: '2kb' }),
    (req, res) => {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).end();
      const now = Date.now();
      if (!limits.take(appSessionId(req.session, req), 1, now)) return res.status(429).end();
      const pick = (v, allowed) => (allowed.includes(v) ? v : 'unknown');
      const word = (v) => (typeof v === 'string' && /^[A-Za-z_]{1,40}$/.test(v) ? v : 'unknown');
      const bool = (v) => (typeof v === 'boolean' ? v : null);
      const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(Math.max(v, 0), max) : null);
      const phase = pick(body.phase, MIC_PHASES);
      const { journeyId, ...base } = who(req, now);
      const props = { ...base, journeyId, feature: 'learning_assessment', browser: browserClass(req, body.b), ...micPhone(req), phase, iosMic: body.iosMic === true };
      if (phase === 'answer') props.answer = pick(body.answer, MIC_ANSWERS);
      else {
        Object.assign(props, {
          gum: word(body.gum),
          recorder: body.recorder === true,
          mimeType: typeof body.mimeType === 'string' && /^[a-z]+\/[a-z0-9.+-]{1,40}(;codecs=[a-z0-9.,"-]{1,30})?$/i.test(body.mimeType) ? body.mimeType.toLowerCase() : (body.mimeType === '' ? '' : 'unknown'),
          bytes: clampInt(body.bytes, 50 * 1024 * 1024),
          chunks: clampInt(body.chunks, 1000),
          peak: num(body.peak, 1) ?? 0,
          ctxStart: pick(body.ctxStart, MIC_CTX_STATES),
          ctxEnd: pick(body.ctxEnd, MIC_CTX_STATES),
          play: pick(body.play, MIC_PLAY),
          playError: body.playError === '' ? '' : word(body.playError),
          sampleRate: num(body.sampleRate, 384000),
          channelCount: num(body.channelCount, 32),
          echoCancellation: bool(body.echoCancellation),
          autoGainControl: bool(body.autoGainControl),
          noiseSuppression: bool(body.noiseSuppression),
        });
      }
      emit('sa_mic.check', props);
      return res.status(204).end();
    },
    (err, _req, res, _next) => res.status(err && err.status === 413 ? 413 : 400).end(),
  );

  /**
   * "Get ready for offline" and the class list on the coach's page (portal lib/assess/offlineReport.ts). Both ran only
   * on the phone: a Get ready that never finished, or a class list that never came, left no trace on our side. One
   * row per report, every field a flat top-level column (never a nested object), the user from the SESSION:
   *   sa_prep.result         Get ready ended (ready / partly / updating): counts, the engine's reason, up to 5 missing
   *                          paths (no query string), the two service workers' state
   *   sa_prep.still_waiting  Get ready still running 120 s after the tap (once per tap), and where it is
   *   sa_list.failed         the list read failed: the server's reason, a network failure or not, the HTTP status
   *   sa_list.slow           the list still not on screen 15 s after its step opened
   *   sa_list.late           a list that was slow did come, and when
   * Counts, known words and booleans only: no names, no ids, no children.
   */
  router.post(
    '/funnel/sa-offline',
    requireSession,
    express.text({ type: 'text/*', limit: '4kb' }),
    (req, res) => {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
      if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.prototype.hasOwnProperty.call(SA_OFFLINE_KINDS, body.k)) {
        return res.status(400).end();
      }
      const now = Date.now();
      if (!limits.take(appSessionId(req.session, req), 1, now)) return res.status(429).end();
      const pick = (v, allowed) => (allowed.includes(v) ? v : 'unknown');
      const bool = (v) => (typeof v === 'boolean' ? v : null);
      const ms = (v) => clampInt(v, 60 * 60 * 1000);
      const grade = (v) => (Number.isInteger(v) && v >= 1 && v <= 12 ? v : null);
      const { journeyId, ...base } = who(req, now);
      const props = { ...base, journeyId, feature: 'learning_assessment', browser: browserClass(req, body.b), ...micPhone(req), browserMajor: chromeMajor(req) };
      const k = body.k;
      if (k === 'prep' || k === 'prep_waiting' || k === 'list_slow') Object.assign(props, swState(body, bool));
      if (k === 'prep') {
        Object.assign(props, {
          outcome: pick(body.outcome, PREP_OUTCOMES),
          ok: body.ok === true,
          why: saWhy(body.why),
          total: clampInt(body.total, 100000),
          cached: clampInt(body.cached, 100000),
          missing: clampInt(body.missing, 100000),
          missingPaths: (Array.isArray(body.missingPaths) ? body.missingPaths : []).map(sitePath).filter(Boolean).slice(0, 5),
          missingForms: (Array.isArray(body.missingForms) ? body.missingForms : []).filter((f) => typeof f === 'string' && SA_FORM.test(f)).slice(0, 20),
          bytes: clampInt(body.bytes, 4 * 1024 * 1024 * 1024),
          forms: clampInt(body.forms, 100),
          schools: clampInt(body.schools, 500),
          listed: clampInt(body.listed, 500),
          grades: clampInt(body.grades, 12),
          elapsedMs: ms(body.elapsedMs),
          pageKept: bool(body.pageKept),
        });
      } else if (k === 'prep_waiting') {
        Object.assign(props, { phase: pick(body.phase, PREP_PHASES), done: clampInt(body.done, 100000), total: clampInt(body.total, 100000), elapsedMs: ms(body.elapsedMs) });
      } else if (k === 'list_failed') {
        const status = Number(body.status);
        Object.assign(props, {
          reason: body.reason == null ? 'none' : saWhy(body.reason),
          shown: pick(body.shown, LIST_SHOWN),
          network: bool(body.network),
          status: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null,
          elapsedMs: ms(body.elapsedMs),
          grade: grade(body.grade),
        });
      } else if (k === 'list_slow') {
        Object.assign(props, { elapsedMs: ms(body.elapsedMs), pending: bool(body.pending), grade: grade(body.grade) });
      } else {
        Object.assign(props, { elapsedMs: ms(body.elapsedMs), grade: grade(body.grade) });
      }
      emit(SA_OFFLINE_KINDS[k], props);
      return res.status(204).end();
    },
    (err, _req, res, _next) => res.status(err && err.status === 413 ? 413 : 400).end(),
  );

  /**
   * bd-9652yj (queue #166) — the coach app's way back to WhatsApp (portal coach/observe/ContinueOnWhatsApp.tsx): where
   * the app broke and where she left it. A tap on "Continue on WhatsApp" → app_funnel.trouble_tap { screen, kind } (kind
   * 'strip' for the slim strip, else the failure that turned it into a button); a screen that failed to load, upload or
   * send → app_funnel.page_error { screen, kind }. Coach and journey from the SESSION; only known values.
   */
  router.post(
    '/funnel/coach-trouble',
    requireSession,
    express.text({ type: 'text/*', limit: '1kb' }),
    (req, res) => {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
      if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.prototype.hasOwnProperty.call(COACH_TROUBLE_EVENTS, body.t)) {
        return res.status(400).end();
      }
      const now = Date.now();
      if (!limits.take(appSessionId(req.session, req), 1, now)) return res.status(429).end();
      const pick = (v, allowed) => (allowed.includes(v) ? v : 'unknown');
      const { journeyId, ...base } = who(req, now);
      emit(COACH_TROUBLE_EVENTS[body.t], {
        ...base,
        journeyId,
        feature: 'observe',
        browser: browserClass(req, body.b),
        screen: pick(body.screen, COACH_TROUBLE_SCREENS),
        kind: pick(body.kind, COACH_TROUBLE_KINDS),
        online: typeof body.online === 'boolean' ? body.online : null,
      });
      return res.status(204).end();
    },
    (err, _req, res, _next) => res.status(err && err.status === 413 ? 413 : 400).end(),
  );

  /**
   * bd-o15qnr.26 (queue #177) — the coach visit flow v2 (portal coach/flow/track.ts): what she does on the one Schedule
   * list, New visit's level chips and the Home's Today card → app_funnel.coach_flow { action, level }. Coach and journey
   * from the SESSION; only the actions below (anything else is a 400 and nothing is logged), level only from its list.
   */
  router.post(
    '/funnel/coach-flow',
    requireSession,
    express.text({ type: 'text/*', limit: '1kb' }),
    (req, res) => {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
      if (!body || typeof body !== 'object' || Array.isArray(body) || !COACH_FLOW_ACTIONS.includes(body.a)) {
        return res.status(400).end();
      }
      const now = Date.now();
      if (!limits.take(appSessionId(req.session, req), 1, now)) return res.status(429).end();
      const { journeyId, ...base } = who(req, now);
      emit('app_funnel.coach_flow', {
        ...base,
        journeyId,
        feature: 'schedule',
        browser: browserClass(req, body.b),
        action: body.a,
        level: body.a === 'new_visit.level' ? (COACH_FLOW_LEVELS.includes(body.level) ? body.level : 'unknown') : null,
      });
      return res.status(204).end();
    },
    (err, _req, res, _next) => res.status(err && err.status === 413 ? 413 : 400).end(),
  );

  /**
   * bd-ma9jiy (queue #262) — the recorder's heartbeat (portal lib/recordingBeat.ts), for the ONE lesson recorder (teacher
   * Digital Coaching 'dc', coach/principal observation 'obs', coach debrief 'dbrf'). The phone takes a sample on every save
   * of a piece (every second) and sends them in batches: columns once (`cols`), then one short row per sample (`rows`), and
   * events (`ev`). One batch → ONE `recording.beats` row (never one per second): per-recording numbers a reader filters
   * on, plus the samples as one compact string (`beats`: the cols joined by ',' per sample, samples by ';'). Each event →
   * its own `recording.event` row. Ids are checked shapes only; the user is the SESSION's. Query per recording:
   *   ["niete-logs"] | where ['event'] in ("recording.beats","recording.event") and recordingId == "<id>" | order by _time asc
   */
  router.post(
    '/funnel/recording',
    requireSession,
    express.text({ type: 'text/*', limit: '64kb' }),
    (req, res) => {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
      if (!body || typeof body !== 'object' || Array.isArray(body) || !REC_KINDS.includes(body.kind) || !REC_ID.test(String(body.rid || ''))) {
        return res.status(400).end();
      }
      const rows = Array.isArray(body.rows) ? body.rows.slice(0, 600) : [];
      const events = Array.isArray(body.ev) ? body.ev.slice(0, 50) : [];
      const cols = Array.isArray(body.cols) ? body.cols.map(String) : [];
      const now = Date.now();
      if (!limits.take(appSessionId(req.session, req), 1, now)) return res.status(429).end();
      const { journeyId, ...base } = who(req, now);
      const idOr = (v, rx) => (typeof v === 'string' && rx.test(v) ? v : null);
      const shared = {
        ...base,
        journeyId,
        feature: REC_FEATURE[body.kind],
        browser: browserClass(req, body.b),
        recordingId: body.rid,
        kind: body.kind,
        visitId: idOr(body.visitId, REC_ID),
        observationId: idOr(body.observationId, REC_ID),
        // bd-ma9jiy (queue #262, 26 Nov ~15:10): a teacher's DC attempt (made at Start) — what the recording belongs to.
        attemptId: idOr(body.attemptId, REC_ID),
        teacherExtId: idOr(body.teacherExtId, /^[A-Za-z0-9_.:-]{1,64}$/),
      };
      const t0 = Number.isFinite(Number(body.t0)) ? Number(body.t0) : now;
      // The phone's clock places the batch only when it is near ours (a wrong phone clock must not move rows by days).
      const base0 = Math.abs(now - t0) < 6 * 60 * 60 * 1000 ? t0 : now;
      if (rows.length) {
        const at = (r, k) => { const i = cols.indexOf(k); return i >= 0 && Array.isArray(r) ? r[i] : undefined; };
        const nums = (k) => rows.map((r) => Number(at(r, k))).filter((v) => Number.isFinite(v));
        const count = (k, v) => rows.filter((r) => at(r, k) === v).length;
        const words = (k) => [...new Set(rows.map((r) => at(r, k)).filter((v) => typeof v === 'string' && /^[A-Za-z0-9_/.-]{1,40}$/.test(v)))].join(',') || null;
        const min = (k) => { const v = nums(k); return v.length ? Math.min(...v) : null; };
        const max = (k) => { const v = nums(k); return v.length ? Math.max(...v) : null; };
        const charge = rows.map((r) => at(r, 'c')).filter((v) => v === 0 || v === 1);
        const clean = (v) => (v == null ? '' : String(v).replace(/[^A-Za-z0-9_/.-]/g, '').slice(0, 40));
        emit('recording.beats', {
          _time: new Date(base0).toISOString(),
          ...shared,
          final: body.final === true,
          samples: rows.length,
          seqFrom: min('s'),
          seqTo: max('s'),
          recordedMsFrom: min('ms'),
          recordedMsTo: max('ms'),
          spanS: rows.length ? Math.round(((max('dt') || 0) - (min('dt') || 0)) / 1000) : 0,
          kbTo: max('kb'),
          offlineSamples: count('on', 0),
          hiddenSamples: count('vis', 0),
          backgroundSamples: count('foc', 0),
          pausedSamples: count('st', 'p'),
          saveFailed: count('ok', 0),
          saveErrors: words('e'),
          storageMinMb: min('q'),
          batteryMin: min('b'),
          batteryMax: max('b'),
          charging: charge.length ? charge[charge.length - 1] === 1 : null,
          nets: words('n'),
          cols: cols.join(','),
          beats: rows.map((r) => (Array.isArray(r) ? r.slice(0, cols.length).map(clean).join(',') : '')).join(';').slice(0, 48_000),
        });
      }
      for (const ev of events) {
        if (!ev || typeof ev !== 'object' || typeof ev.k !== 'string' || !REC_EVENTS.includes(ev.k)) continue;
        // `recEvent`, never `event`: telemetry.logEvent spreads these over the row's own { event: 'recording.event' }.
        const props = { _time: new Date(base0 + (Number.isFinite(Number(ev.dt)) ? Number(ev.dt) : 0)).toISOString(), ...shared, recEvent: ev.k };
        for (const [k, v] of Object.entries(ev)) {
          if (k === 'k' || k === 'dt' || k === 'event' || k === 'recEvent' || !/^[A-Za-z][A-Za-z0-9]{0,23}$/.test(k)) continue;
          if (typeof v === 'number' && Number.isFinite(v)) props[k] = v;
          else if (typeof v === 'boolean' || v === null) props[k] = v;
          else if (typeof v === 'string') props[k] = v.replace(/[^A-Za-z0-9_/.;=:-]/g, '').slice(0, 60);
        }
        emit('recording.event', props);
      }
      return res.status(204).end();
    },
    (err, _req, res, _next) => res.status(err && err.status === 413 ? 413 : 400).end(),
  );

  /**
   * bd-o15qnr.55 (queue #363) — what the phone did with a recording that belongs to no visit (portal coach/observe/
   * unlinkedKeep.ts): uploaded to the server for later analysis → `recording.unlinked_uploaded`; removed from the phone
   * 30+ days after recording, only once the upload was confirmed → `recording.unlinked_deleted`; and, once per Needs you
   * load, how many copies the phone holds by state and age → `recording.kept_listed`. Ids, ages, sizes and the R2 key
   * only (no audio, no names). The user is the SESSION's; the R2 key is believed only when it is that user's own portal
   * key (classroom_audio/<user>/<yyyy-mm>/...), so one coach cannot log another's. No table: this log and the R2 key are
   * the record (workspace Rule 15).
   */
  router.post(
    '/funnel/recording-kept',
    requireSession,
    express.text({ type: 'text/*', limit: '2kb' }),
    (req, res) => {
      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = null; } }
      if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.prototype.hasOwnProperty.call(KEPT_EVENTS, body.k)) {
        return res.status(400).end();
      }
      const now = Date.now();
      if (!limits.take(appSessionId(req.session, req), 1, now)) return res.status(429).end();
      const { journeyId, ...base } = who(req, now);
      const props = { ...base, journeyId, feature: 'observe', browser: browserClass(req, body.b) };
      if (body.k === 'listed') {
        const n = (v) => clampInt(v, 100000);
        const age = body.age && typeof body.age === 'object' ? body.age : {};
        Object.assign(props, {
          total: n(body.total), linked: n(body.linked), unlinked: n(body.unlinked), paused: n(body.paused), notSent: n(body.notSent),
          onPhone: n(body.onPhone), unconfirmed: n(body.unconfirmed),
          ageD0to3: n(age.d0_3), ageD3to7: n(age.d3_7), ageD7to30: n(age.d7_30), ageD30plus: n(age.d30p),
        });
      } else {
        if (!REC_ID.test(String(body.rid || ''))) return res.status(400).end();
        const key = typeof body.key === 'string' ? body.key : '';
        const own = new RegExp(`^classroom_audio/${String(req.session.portalUserId).replace(/[^A-Za-z0-9_-]/g, '')}/\\d{4}-\\d{2}/[A-Za-z0-9_.-]{4,120}$`);
        if (!own.test(key)) return res.status(400).end();
        const link = body.link && typeof body.link === 'object' && !Array.isArray(body.link) ? body.link : {};
        const idOr = (v, rx) => (typeof v === 'string' && rx.test(v) ? v : null);
        Object.assign(props, {
          recordingId: body.rid,
          r2Key: key,
          ageDays: clampInt(body.ageDays, 36500),
          bytes: clampInt(body.bytes, 4 * 1024 * 1024 * 1024),
          elapsedMs: clampInt(body.ms, 24 * 60 * 60 * 1000),
          // `unknown`: a copy made before recordings said what they belong to (26 Nov), or by a teacher on a coach's phone.
          source: KEPT_SOURCES.includes(body.src) ? body.src : 'unknown',
          linkKind: REC_KINDS.includes(link.kind) ? link.kind : null,
          visitId: idOr(link.visitId, REC_ID),
          observationId: idOr(link.observationId, REC_ID),
          attemptId: idOr(link.attemptId, REC_ID),
          teacherExtId: idOr(link.teacherExtId, /^[A-Za-z0-9_.:-]{1,64}$/),
        });
      }
      emit(KEPT_EVENTS[body.k], props);
      return res.status(204).end();
    },
    (err, _req, res, _next) => res.status(err && err.status === 413 ? 413 : 400).end(),
  );

  return router;
}

// bd-o15qnr.55 (queue #363) — the unlinked-copy events (POST /funnel/recording-kept).
const KEPT_EVENTS = { uploaded: 'recording.unlinked_uploaded', deleted: 'recording.unlinked_deleted', listed: 'recording.kept_listed' };
const KEPT_SOURCES = ['unknown', 'old_recorder', 'teacher_take'];

// bd-ma9jiy — the recorder heartbeat's kinds, events and id shape.
// bd-ma9jiy.5: the teacher's spoken reflection answer is on the shared recorder too.
const REC_KINDS = ['dc', 'obs', 'dbrf', 'reflection'];
const REC_FEATURE = { dc: 'ai_coaching', obs: 'observe', dbrf: 'debrief', reflection: 'ai_coaching' };
// bd-91htd2 (queue #292): 'reopen' = a recording she had stopped, reopened (a 'cut' is one cut by a kill).
const REC_EVENTS = ['start', 'resume', 'pause', 'unpause', 'stop', 'discard', 'cut', 'reopen', 'save_failed', 'mic_blocked', 'kept_shown', 'kept_send',
  'save_to_phone', 'save_to_phone_failed', 'resend', 'send_failed', 'sent', 'join_failed',
  // bd-q261rec (queue #261): how the screen was held at the start (mode: native | wakelock | wakelock_refused | none).
  'keep_awake',
  // bd-ma9jiy.5: a take with no audio frame, thrown away instead of being sent.
  'empty'];
const REC_ID = /^[A-Za-z0-9_-]{6,64}$/;

// bd-o15qnr.26 Concept 1: observe.start = the Observe screen's "Start an observation".
// bd-o15qnr.27 (v6): observe.schedule = Observe's "Schedule an observation"; schedule.now_record / schedule.now_upload =
// "Schedule for Now"'s Start recording / Upload recording; schedule.later = "Schedule for Later"'s Schedule; home.focus =
// the Home Focus card's button; observe.booked_open = All booked opened on Observe.
const COACH_FLOW_ACTIONS = [
  'schedule.cancel_tap', 'schedule.cancel_confirm', 'schedule.start', 'new_visit.level', 'home.today_start', 'observe.start',
  'observe.schedule', 'schedule.now_record', 'schedule.now_upload', 'schedule.now_visit', 'schedule.later', 'home.focus', 'observe.booked_open',
  // bd-o15qnr.38 (queue #219): the v7 Feedback Form's save — no answer for a few seconds, a lost try sent once more,
  // both tries lost (portal coach/reports/saveTry.ts).
  'form.save_slow', 'form.save_retry', 'form.save_lost',
];
const COACH_FLOW_LEVELS = ['all', 'primary', 'middle', 'high'];

const COACH_TROUBLE_EVENTS = { tap: 'app_funnel.trouble_tap', error: 'app_funnel.page_error' };
const COACH_TROUBLE_SCREENS = require('../../bot/shared/services/coach-handoff-code').HANDOFF_SCREENS;
const COACH_TROUBLE_KINDS = ['strip', 'load', 'upload', 'send', 'mic'];

const SA_OFFLINE_KINDS = {
  prep: 'sa_prep.result', prep_waiting: 'sa_prep.still_waiting', list_failed: 'sa_list.failed', list_slow: 'sa_list.slow', list_late: 'sa_list.late',
};
const PREP_OUTCOMES = ['ready', 'partly', 'updating'];
const PREP_PHASES = ['page', 'lists', 'files'];
const LIST_SHOWN = ['problem', 'failed', 'saved_list'];
const SW_STATES = ['none', 'parsed', 'installing', 'installed', 'activating', 'activated', 'redundant'];
const SA_FORM = /^sa\.coach\.G\d{1,2}\.A\.(en|ur)$/;

/** An engine or server reason: a short snake_case word, else 'other' (a thrown message is never logged as text). */
function saWhy(v) {
  if (v == null || v === '') return null;
  return typeof v === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(v) ? v : 'other';
}

/** A same-site path without its query string (a school or visit id never reaches the log), or null. */
function sitePath(v) {
  if (typeof v !== 'string' || v[0] !== '/' || v[1] === '/') return null;
  const path = v.split(/[?#]/)[0];
  return /^\/[A-Za-z0-9._~/-]{0,160}$/.test(path) ? path : null;
}

/** The two service workers as the page saw them: the page's (/portal/leader/assess) and the engine's (/sa/). */
function swState(body, bool) {
  const script = (v) => (v === '' || v == null ? '' : (sitePath(v) || 'unknown'));
  return {
    pageSwControlled: bool(body.pageSwControlled),
    pageSwScript: script(body.pageSwScript),
    saSwScript: script(body.saSwScript),
    saSwActive: SW_STATES.includes(body.saSwActive) ? body.saSwActive : 'unknown',
    saSwWaiting: bool(body.saSwWaiting),
    saSwInstalling: bool(body.saSwInstalling),
    saSwUpdateFound: bool(body.saSwUpdateFound),
  };
}

/** Chrome's major version from the user agent (never stored), or null. */
function chromeMajor(req) {
  const m = String(req.get('user-agent') || '').slice(0, 300).match(/(?:Chrome|CriOS)\/(\d{2,3})\./);
  return m ? Number(m[1]) : null;
}

const MIC_PHASES = ['probe', 'answer'];
const MIC_ANSWERS = ['heard', 'again', 'skip', 'replay'];
const MIC_CTX_STATES = ['none', 'suspended', 'running', 'closed', 'interrupted'];
const MIC_PLAY = ['ok', 'blocked', 'error', 'none'];

/** The phone (ios / android / other), its major OS version and its browser, classed from the user agent (never stored). */
function micPhone(req) {
  const ua = String(req.get('user-agent') || '').slice(0, 300);
  const ios = ua.match(/(?:iPhone|iPad|iPod).*? OS (\d+)_/);
  const android = ua.match(/Android (\d+)/);
  const os = ios ? 'ios' : (android ? 'android' : 'other');
  const osMajor = Number((ios || android || [])[1]) || null;
  let engine = 'other';
  if (/WAiOS\/|WhatsApp|WA4A\//.test(ua)) engine = 'whatsapp';
  else if (/CriOS\//.test(ua)) engine = 'crios';
  else if (/FxiOS\//.test(ua)) engine = 'fxios';
  else if (/EdgiOS\/|EdgA\//.test(ua)) engine = 'edge';
  else if (ios && /Version\/[\d.]+.*Safari\//.test(ua)) engine = 'safari';
  else if (/Chrome\//.test(ua)) engine = /; wv\)/.test(ua) ? 'android_webview' : 'chrome';
  return { os, osMajor, engine };
}

// bd-zrdvmi.21 — the lesson-plan reader's failure steps (portal lib/lpViewerReport.ts).
const LP_VIEWER_STAGES = ['download', 'reader', 'read', 'draw'];
const LP_VIEWER_LANES = ['k5', 'g612', 'paper'];
const LP_VIEWER_REASONS = ['http', 'network', 'timeout', 'abort', 'unknown'];
// bd-bmc9a0.1: 'read' + 'unreadable' — a picked file the phone could not read, before any upload.
const DC_UPLOAD_STAGES = ['pick', 'read', 'presign', 'upload', 'start'];
const DC_UPLOAD_KINDS = ['audio', 'lesson_plan', 'photo'];
const DC_UPLOAD_REASONS = ['http', 'network', 'abort', 'unknown', 'unreadable', 'not_image'];
// bd-q261rec (queue #261): 'pieces' — the recording sent in pieces that resume (portal lib/pieceUpload).
const DC_UPLOAD_SENT_AS = ['copy', 'slice', 'blob', 'none', 'pieces'];
// bd-r2uzg1.9 — DOMException names a failed File read can carry (portal lib/pickedRead.ts errNameOf).
const DC_UPLOAD_ERR_NAMES = ['NotReadableError', 'NotFoundError', 'SecurityError', 'AbortError', 'InvalidStateError',
  'EncodingError', 'NotAllowedError', 'TypeError', 'Error'];
// bd-r2uzg1.9 — what a picked file is from its first bytes (portal lib/pickedRead.ts sniff).
const DC_UPLOAD_MAGIC = ['jpeg', 'png', 'webp', 'heic', 'gif', 'video', 'pdf', 'zip', 'other'];

// ─── the key actions ────────────────────────────────────────────────────────────────────────────────────────
//
// [method, path (under /api/portal), action, feature, extra props, optional predicate on the request].
// Matched against the path only, so no id ever reaches a log; only a 2xx/3xx answer counts.
const isOpenHint = (req) => ['1', 'true'].includes(String(req.query && req.query.open));
const ACTIONS = [
  // A lesson plan reaches her screen: the PDF went out (grades 1-5 and 6-12), or the "open in another app" hint.
  ['GET', /^\/curriculum\/lp\/[^/]+\/(?:file|pdf)$/, 'lesson_plan.opened', 'lesson_plan', { lane: 'k5' }],
  ['GET', /^\/lp612\/file\/[^/]+$/, 'lesson_plan.opened', 'lesson_plan', { lane: 'g612' }],
  ['GET', /^\/lp612\/status\/[^/]+$/, 'lesson_plan.opened', 'lesson_plan', { lane: 'g612' }, isOpenHint],
  ['GET', /^\/fln\/plan\/\d+$/, 'lesson_plan.opened', 'lesson_plan', { lane: 'fln' }],
  ['POST', /^\/lp612\/request$/, 'lesson_plan.requested', 'lesson_plan', { lane: 'g612' }],
  // bd-zcgpkx — a leader sent an FLN plan to their teachers: what a leader's lesson-plan journey is for.
  ['POST', /^\/fln\/send$/, 'fln.sent', 'lesson_plan', { lane: 'fln_send' }],
  // The assessment generator: a paper asked for (it is written in the background), and one she edited.
  ['POST', /^\/assessment\/generate$/, 'paper.requested', 'assessment_generator', {}],
  ['POST', /^\/assessment\/edit\/[^/]+\/save$/, 'paper.edited', 'assessment_generator', {}],
  // Attendance: a class marked, the register sent; the principal's own marking.
  ['POST', /^\/teacher\/attendance\/classes\/[^/]+\/mark$/, 'attendance.saved', 'attendance', {}],
  ['POST', /^\/teacher\/attendance\/classes\/[^/]+\/register\/send$/, 'attendance.register_sent', 'attendance', {}],
  ['POST', /^\/attendance\/mark$/, 'attendance.saved', 'attendance', {}],
  // Training.
  ['GET', /^\/training\/module\/[^/]+$/, 'training.module_opened', 'teacher_training', {}],
  ['POST', /^\/training\/module\/[^/]+\/quiz-attempts\/start$/, 'training.quiz_started', 'teacher_training', {}],
  ['POST', /^\/training\/module\/[^/]+\/quiz-attempts\/[^/]+\/finish$/, 'training.quiz_finished', 'teacher_training', {}],
  ['POST', /^\/training\/module\/[^/]+\/complete$/, 'training.module_completed', 'teacher_training', {}],
  ['POST', /^\/training\/level\/[^/]+\/certificate$/, 'training.certificate_issued', 'teacher_training', {}],
  // Classes.
  ['POST', /^\/classes$/, 'class.created', 'classes', {}],
  ['POST', /^\/classes\/[^/]+\/students$/, 'class.students_added', 'classes', {}],
  // Digital Coach: a classroom recording submitted, a reflection written.
  ['POST', /^\/coaching-upload\/start$/, 'coaching.recording_submitted', 'ai_coaching', {}],
  ['POST', /^\/coaching-session\/[^/]+\/reflection$/, 'coaching.reflection_saved', 'ai_coaching', {}],
  // Sharing to WhatsApp, the "she did something with it" step of every page that offers it.
  ['POST', /^\/share\/whatsapp$/, 'share.whatsapp', 'share', {}],
  // A coach's observation: started, the report sent.
  ['POST', /^\/leader\/observe\/start$/, 'observe.started', 'coach', {}],
  ['POST', /^\/leader\/observe\/[^/]+\/report\/send$/, 'observe.report_sent', 'coach', {}],
  // The "ready for you" strip.
  ['POST', /^\/me\/notices\/[^/]+\/opened$/, 'notice.opened', 'notice', {}],
  // The survey bar at the end of a lesson plan in the app: an answer saved (the route's body is never logged).
  ['POST', /^\/lp\/feedback$/, 'lp_feedback', 'lesson_plan', {}],
];

function matchAction(req) {
  const method = req.method;
  for (const [m, re, action, feature, extra, when] of ACTIONS) {
    if (m === method && re.test(req.path) && (!when || when(req))) return { action, feature, extra };
  }
  return null;
}

/** Mounted on /api/portal BEFORE the routers (index.js): logs a key action once its response has gone out with a 2xx/3xx. */
function actionLogger(req, res, next) {
  let hit = null;
  try { hit = matchAction(req); } catch (_) { hit = null; }
  if (!hit) return next();
  res.on('finish', () => {
    try {
      if (res.statusCode >= 400) return;
      const s = req.session;
      if (!s || !s.portalUserId) return;
      emit('app_funnel.action', {
        ...who(req, Date.now()), action: hit.action, feature: hit.feature, ...hit.extra, status: res.statusCode,
      });
    } catch (_) { /* never */ }
  });
  return next();
}

/**
 * bd-c5reix — a key action a route can only name once it has the bot's answer (actionLogger sees the request alone):
 * her waiting WhatsApp recordings shown, one sent, a repeat caught before an upload. The same row, the same who.
 */
function logAppAction(req, action, feature, extra = {}) {
  try {
    const s = req && req.session;
    if (!s || !s.portalUserId) return;
    emit('app_funnel.action', { ...who(req, Date.now()), action, feature, ...extra });
  } catch (_) { /* never */ }
}

// browserClass: bd-x1tl95, the app's Send feedback records which browser it came from the same way.
module.exports = { createAppFunnelRouter, actionLogger, logAppAction, browserClass };
