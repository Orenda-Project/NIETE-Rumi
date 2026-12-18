'use strict';
/**
 * The public Teacher Wrapped page (queue #499): what a teacher's shared card opens. Read-only, signs nobody in, reads
 * no database row: the signed token in the link carries the first name and three counts (services/wrapped-share-token.js).
 *
 *   GET /w/:token        the page (EN; ?lang=ur for Urdu). A bad or expired token: a short not-available page.
 *   GET /w/:token/try    302 -> wa.me chat with Rumi (this deployment's number), the tap counted without the token.
 *
 * DARK UNLESS app_settings `portal_wrapped_public` is on: off, every path here calls next() and the app answers as it
 * would for any unknown address. Putting a teacher's name and counts on a public page is the owner's call (queue #499).
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { verifyWrappedShare, SHARE_PATH } = require('../services/wrapped-share-token');
const { renderWrappedPage, renderNotFoundPage } = require('../services/wrapped-public-page');
const telemetry = require('../services/telemetry.service');

const PUBLIC_KEY = 'portal_wrapped_public';

function log(event, props) {
  try { telemetry.logEvent(event, props); } catch (_) { /* logging never decides the response */ }
}

const botDigits = () => String(process.env.WHATSAPP_BOT_NUMBER || process.env.REFERRAL_BOT_NUMBER || '').replace(/\D/g, '');

function createWrappedPublicRouter(opts = {}) {
  const isOn = opts.isOn || (async () => {
    const supabase = require('../config/supabase');
    return (await require('../lib/feature-flags').isFlagEnabled(supabase, PUBLIC_KEY)) === true;
  });
  const router = express.Router();
  const limiter = rateLimit({
    windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, validate: false,
    handler: (req, res) => res.status(429).type('html').send(renderNotFoundPage()),
  });
  const headers = (req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
    next();
  };
  const gate = async (req, res, next) => {
    let on = false;
    try { on = (await isOn()) === true; } catch (_) { on = false; }
    if (!on) return next('router');
    return next();
  };

  router.get(`${SHARE_PATH}/:token`, headers, limiter, gate, (req, res) => {
    const v = verifyWrappedShare(String(req.params.token || ''));
    if (!v.ok) return res.status(404).type('html').send(renderNotFoundPage());
    const self = `${SHARE_PATH}/${req.params.token}`;
    log('wrapped.public.open', { year: v.year, lang: req.query.lang === 'ur' ? 'ur' : 'en' });
    return res.status(200).type('html').send(renderWrappedPage({
      name: v.name, counts: v.counts, year: v.year, lang: req.query.lang, tryHref: `${self}/try`, selfHref: self,
    }));
  });

  router.get(`${SHARE_PATH}/:token/try`, headers, limiter, gate, (req, res) => {
    const v = verifyWrappedShare(String(req.params.token || ''));
    const bot = botDigits();
    if (!v.ok || !bot) return res.status(404).type('html').send(renderNotFoundPage());
    log('wrapped.public.try', { year: v.year });
    return res.redirect(302, `https://wa.me/${bot}?text=${encodeURIComponent('Hi')}`);
  });
  return router;
}

module.exports = { createWrappedPublicRouter, PUBLIC_KEY };
