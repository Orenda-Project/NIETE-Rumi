'use strict';
/**
 * /api/portal/user-admin/* — the Admin role's one feature, User management (docs/features/user-management.md).
 *
 * Who: a signed-in user whose users.role is 'admin', read fresh on every call, while app_settings.portal_user_management
 * is true. Switch off = 404; any other role = 403; a role that cannot be read = 500, never allowed.
 * Reads are services/user-admin.service; writes are the bot's. The acting admin is ALWAYS the session's user.
 * A refusal is 200 { ok: false, reason }: the screen has the words. Nothing here logs a name or a number.
 */
const express = require('express');
const supabase = require('../config/supabase');
const pool = require('../config/database');
const { isFlagEnabled, PORTAL_USER_MANAGEMENT_KEY } = require('../lib/feature-flags');
const { requirePortalAuth } = require('../lib/portal-auth');
const Reads = require('../services/user-admin.service');
const { userAdmin } = require('../services/user-admin.client');

const root = express.Router();
const router = express.Router();
root.use('/user-admin', router);

const query = (sql, params) => pool.query(sql, params);
const UUID_RX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refuse = (res, status, reason) => res.status(status).json({ ok: false, reason });
const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 80) : '');
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o && o[k] !== undefined).map((k) => [k, o[k]]));

async function requireAdmin(req, res, next) {
  if (!(await isFlagEnabled(supabase, PORTAL_USER_MANAGEMENT_KEY))) return refuse(res, 404, 'off');
  try {
    const { data, error } = await supabase.from('users').select('role, deleted_at').eq('id', req.session.portalUserId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data || data.deleted_at || data.role !== 'admin') return refuse(res, 403, 'not_admin');
  } catch (err) {
    console.error('user-admin: role lookup failed:', err && err.message);
    return refuse(res, 500, 'failed');
  }
  res.set('Cache-Control', 'private, no-store');
  return next();
}
router.use(requirePortalAuth, requireAdmin);
router.param('id', (req, res, next, id) => (UUID_RX.test(id) ? next() : refuse(res, 400, 'bad_request')));

const read = (name, fn) => async (req, res) => {
  try {
    return await fn(req, res);
  } catch (err) {
    console.error(`user-admin: ${name} failed:`, err && err.message);
    return refuse(res, 500, 'failed');
  }
};

/** Runs one of the bot's actions as the session's admin; `args` never carries an actor from the request. */
const act = (action, args) => async (req, res) => {
  const { status, data } = await userAdmin(action, { ...args(req), actorUserId: req.session.portalUserId });
  if (status === 200 && data) return res.json(data);
  return refuse(res, 502, 'failed');
};

const pageOf = (req) => Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 1000);

router.get('/users', read('users', async (req, res) => {
  const { role, schoolId } = req.query;
  if ((role && !Reads.ROLES.includes(role)) || (schoolId && !UUID_RX.test(String(schoolId)))) return refuse(res, 400, 'bad_request');
  return res.json({ ok: true, ...(await Reads.listUsers(query, { q: text(req.query.q), role, schoolId, page: pageOf(req) })) });
}));
router.get('/users/:id', read('user', async (req, res) => {
  const user = await Reads.getUser(query, req.params.id);
  return user ? res.json({ ok: true, user }) : refuse(res, 404, 'not_found');
}));
router.get('/schools', read('schools', async (req, res) => {
  const status = ['active', 'inactive'].includes(req.query.status) ? req.query.status : null;
  return res.json({ ok: true, ...(await Reads.listSchools(query, { q: text(req.query.q), status, page: pageOf(req) })) });
}));
router.get('/schools/:id', read('school', async (req, res) => {
  const [school] = (await Reads.listSchools(query, { id: req.params.id })).schools;
  return school ? res.json({ ok: true, school }) : refuse(res, 404, 'not_found');
}));
router.get('/areas', act('schools/areas', () => ({})));

router.post('/users/check', act('users/check', (req) => pick(req.body, ['role', 'phone', 'schoolIds'])));
router.post('/users', act('users/add', (req) => pick(req.body, ['role', 'phone', 'name', 'schoolIds', 'levels'])));
router.post('/users/:id/edit', act('users/edit', (req) => ({
  userId: req.params.id, changes: pick(req.body && req.body.changes, ['name', 'phone', 'role', 'schoolIds', 'levels']),
})));
router.post('/users/:id/remove', act('users/remove', (req) => ({ userId: req.params.id, ...pick(req.body, ['reason']) })));
router.post('/schools', act('schools/create', (req) => pick(req.body, ['name', 'emis', 'areaId', 'confirmSimilar'])));
router.post('/schools/:id/edit', act('schools/edit', (req) => ({
  schoolId: req.params.id, changes: pick(req.body && req.body.changes, ['name', 'emis', 'areaId']),
})));
router.post('/schools/:id/active', act('schools/active', (req) => ({ schoolId: req.params.id, active: (req.body || {}).active === true })));

module.exports = root;
