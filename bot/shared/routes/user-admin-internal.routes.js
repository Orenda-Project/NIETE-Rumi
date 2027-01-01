'use strict';
/**
 * /api/internal/user-admin/*, called only by the portal (x-api-key): User management's writes.
 * The portal passes its session user as actorUserId; each service checks again that they are a live admin.
 * A refusal is 200 { ok: false, reason }. Names and numbers are never logged.
 */
const express = require('express');
const { requireInternalKey } = require('../middleware/require-internal-key');
const { logToFile } = require('../utils/logger');
const Users = require('../services/user-admin/user-admin.service');
const Schools = require('../services/user-admin/school-admin.service');

const router = express.Router();
router.use(requireInternalKey);
router.use(express.json({ limit: '16kb' }));

const ACTIONS = {
  'users/check': Users.checkUser,
  'users/add': Users.addUser,
  'users/edit': Users.editUser,
  'users/remove': Users.removeUser,
  'schools/areas': Schools.listAreas,
  'schools/create': Schools.createSchool,
  'schools/edit': Schools.editSchool,
  'schools/active': Schools.setSchoolActive,
};
const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

for (const [action, run] of Object.entries(ACTIONS)) {
  router.post(`/${action}`, async (req, res) => {
    const body = req.body || {};
    const ids = [body.actorUserId, ...['userId', 'schoolId'].filter((k) => body[k] !== undefined).map((k) => body[k])];
    if (!ids.every((id) => UUID_RX.test(String(id || '')))) return res.status(400).json({ ok: false, reason: 'bad_request' });
    res.set('Cache-Control', 'private, no-store');
    try {
      const out = await run(body);
      logToFile('user admin', { event: 'user_admin.action', action, actorUserId: body.actorUserId, ok: out.ok, reason: out.reason || null, outcome: out.outcome || null });
      return res.json(out);
    } catch (err) {
      logToFile('user admin: action failed', { action, actorUserId: body.actorUserId, code: err.code || null, error: err.message }, 'error');
      return res.status(500).json({ ok: false, reason: 'failed' });
    }
  });
}

module.exports = router;
