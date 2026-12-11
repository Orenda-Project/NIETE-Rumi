'use strict';
/**
 * The review queue for schools teachers add (bd-d2bdah), mounted by internal-api.routes at /api/internal/schools.
 * x-api-key like every internal route; the portal and scripts/school-review.js call it. Not reachable by a teacher.
 *
 *   GET  /review-queue            unreviewed teacher-created schools
 *   POST /:id/reviewed            { by }                          confirm
 *   POST /:id/edit                { name?, schoolType?, region?, district? }
 *   POST /merge                   { fromId, intoId, by }          → { logId, moved }
 *   POST /unmerge                 { logId }
 */
const express = require('express');
const { requireInternalKey } = require('../middleware/require-internal-key');
const { logToFile } = require('../utils/logger');
const Review = () => require('../services/schools/school-review.service');

const router = express.Router();
const HTTP = {
  not_found: 404, invalid_name: 400, invalid_type: 400, not_teacher_created: 409, same: 409, already_merged: 409,
  target_unavailable: 409, already_reverted: 409, error: 500,
};
const refuse = (res, reason) => res.status(HTTP[reason] || 500).json({ success: false, reason: reason || 'error' });
const str = (v) => (typeof v === 'string' ? v.trim() : '');

const guarded = (fn) => async (req, res) => {
  try { return await fn(req, res); } catch (e) {
    logToFile('❌ school review route failed', { path: req.path, error: e && e.message }, 'error');
    return refuse(res, 'error');
  }
};

router.get('/review-queue', requireInternalKey, guarded(async (_req, res) => {
  res.json({ success: true, schools: await Review().listQueue() });
}));

router.post('/merge', requireInternalKey, guarded(async (req, res) => {
  const fromId = str(req.body && req.body.fromId); const intoId = str(req.body && req.body.intoId);
  if (!fromId || !intoId) return res.status(400).json({ success: false, reason: 'missing_field' });
  const r = await Review().mergeSchool({ fromId, intoId, by: str(req.body.by) || undefined });
  return r.ok ? res.json({ success: true, logId: r.logId, moved: r.moved }) : refuse(res, r.reason);
}));

router.post('/unmerge', requireInternalKey, guarded(async (req, res) => {
  const logId = str(req.body && req.body.logId);
  if (!logId) return res.status(400).json({ success: false, reason: 'missing_field' });
  const r = await Review().unmerge(logId);
  return r.ok ? res.json({ success: true }) : refuse(res, r.reason);
}));

router.post('/:id/reviewed', requireInternalKey, guarded(async (req, res) => {
  const r = await Review().markReviewed(req.params.id, { by: str(req.body && req.body.by) || undefined });
  return r.ok ? res.json({ success: true }) : refuse(res, r.reason);
}));

router.post('/:id/edit', requireInternalKey, guarded(async (req, res) => {
  const b = req.body || {};
  const fields = {};
  for (const k of ['name', 'schoolType', 'region', 'district']) if (Object.prototype.hasOwnProperty.call(b, k)) fields[k] = b[k];
  const r = await Review().editSchool(req.params.id, fields);
  return r.ok ? res.json({ success: true, changed: r.changed !== false }) : refuse(res, r.reason);
}));

module.exports = router;
