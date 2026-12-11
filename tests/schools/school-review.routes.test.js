'use strict';
/**
 * bd-d2bdah — the review queue over HTTP (internal API, x-api-key). The portal / the data owner's script calls these.
 */
const express = require('express');
const mockReview = { listQueue: jest.fn(), markReviewed: jest.fn(), editSchool: jest.fn(), mergeSchool: jest.fn(), unmerge: jest.fn() };
jest.mock('../../bot/shared/services/schools/school-review.service', () => ({
  listQueue: (...a) => mockReview.listQueue(...a), markReviewed: (...a) => mockReview.markReviewed(...a),
  editSchool: (...a) => mockReview.editSchool(...a), mergeSchool: (...a) => mockReview.mergeSchool(...a), unmerge: (...a) => mockReview.unmerge(...a),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));

let server; let base;
beforeAll(async () => {
  process.env.INTERNAL_API_KEY = 'k';
  const app = express();
  app.use(express.json());
  app.use('/api/internal/schools', require('../../bot/shared/routes/school-review.routes'));
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api/internal/schools`;
});
afterAll(() => new Promise((r) => server.close(r)));
beforeEach(() => { jest.clearAllMocks(); Object.values(mockReview).forEach((f) => f.mockResolvedValue({ ok: true })); });

const call = (path, { method = 'GET', body, key = 'k' } = {}) => fetch(`${base}${path}`, {
  method, headers: { 'content-type': 'application/json', ...(key ? { 'x-api-key': key } : {}) }, body: body && method !== 'GET' ? JSON.stringify(body) : undefined,
}).then(async (r) => ({ status: r.status, body: await r.json() }));

test('R1: every route needs the internal key', async () => {
  for (const [p, m] of [['/review-queue', 'GET'], ['/s1/reviewed', 'POST'], ['/s1/edit', 'POST'], ['/merge', 'POST'], ['/unmerge', 'POST']]) {
    expect((await call(p, { method: m, key: null, body: {} })).status).toBe(401);
    expect((await call(p, { method: m, key: 'wrong', body: {} })).status).toBe(401);
  }
  expect(mockReview.listQueue).not.toHaveBeenCalled();
});

test('R2: the queue', async () => {
  mockReview.listQueue.mockResolvedValue([{ id: 'a' }]);
  expect(await call('/review-queue')).toEqual({ status: 200, body: { success: true, schools: [{ id: 'a' }] } });
});

test('R3: reviewed / edit pass the id and the reviewer', async () => {
  await call('/s1/reviewed', { method: 'POST', body: { by: 'owner' } });
  expect(mockReview.markReviewed).toHaveBeenCalledWith('s1', { by: 'owner' });
  await call('/s1/edit', { method: 'POST', body: { name: 'New', schoolType: 'nfe', region: 'Tarnol' } });
  expect(mockReview.editSchool).toHaveBeenCalledWith('s1', { name: 'New', schoolType: 'nfe', region: 'Tarnol' });
});

test('R4: merge and unmerge; a refusal is a 4xx with its reason, never a 500', async () => {
  mockReview.mergeSchool.mockResolvedValue({ ok: true, logId: 'L1', moved: { users: 2, leaders: 1, invites: 1 } });
  expect(await call('/merge', { method: 'POST', body: { fromId: 'a', intoId: 'b', by: 'owner' } })).toEqual({ status: 200, body: { success: true, logId: 'L1', moved: { users: 2, leaders: 1, invites: 1 } } });
  expect(mockReview.mergeSchool).toHaveBeenCalledWith({ fromId: 'a', intoId: 'b', by: 'owner' });
  mockReview.mergeSchool.mockResolvedValue({ ok: false, reason: 'same' });
  expect(await call('/merge', { method: 'POST', body: { fromId: 'a', intoId: 'a' } })).toEqual({ status: 409, body: { success: false, reason: 'same' } });
  mockReview.mergeSchool.mockResolvedValue({ ok: false, reason: 'not_found' });
  expect((await call('/merge', { method: 'POST', body: { fromId: 'a', intoId: 'z' } })).status).toBe(404);
  mockReview.unmerge.mockResolvedValue({ ok: true });
  expect((await call('/unmerge', { method: 'POST', body: { logId: 'L1' } })).body).toEqual({ success: true });
  expect((await call('/merge', { method: 'POST', body: {} })).status).toBe(400);
});
