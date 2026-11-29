/**
 * bd-97daxo.18 — the K-5 "which lessons exist" read must page in a FIXED order.
 *
 * availableLessonIds reads niete_lp_assets in windows of 1000 (postgrest-paged). Postgres gives no row
 * order without ORDER BY, so two windows of the same query can overlap and skip rows. Seen on sandbox
 * 5 and 6 Nov: 3,770 of 4,655 lessons came back, and the missing ones vanished from the lesson menus.
 *
 * The fake server below hands back a different row order on every request unless the query is ordered,
 * which is what an unordered scan is allowed to do.
 */

const mockCalls = [];
let mockRows = [];

function mockBuilder() {
  const state = { orders: [] };
  const b = {
    select: () => b,
    eq: () => b,
    order: (col) => { state.orders.push(col); return b; },
    range: (from, to) => {
      mockCalls.push({ orders: [...state.orders], from, to });
      let rows = mockRows;
      if (!state.orders.length) {
        // A new, arbitrary order per request: rotate by the call number.
        const k = (mockCalls.length * 997) % rows.length;
        rows = rows.slice(k).concat(rows.slice(0, k));
      }
      return Promise.resolve({ data: rows.slice(from, Math.min(to, from + 999) + 1), error: null });
    },
  };
  return b;
}

jest.mock('../../bot/shared/config/supabase', () => ({ from: jest.fn(() => mockBuilder()) }));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));

const V8Delivery = require('../../bot/shared/services/lp-v8-delivery.service');

beforeEach(() => {
  mockCalls.length = 0;
  mockRows = Array.from({ length: 4655 }, (_, i) => ({ lesson_id: `g${(i % 5) + 1}_l${String(i).padStart(5, '0')}` }))
    .sort((a, b) => a.lesson_id.localeCompare(b.lesson_id));
});

test('every current lesson comes back across five pages', async () => {
  const ids = await V8Delivery.availableLessonIds();
  expect(ids.size).toBe(4655);
});

test('the read is ordered by lesson_id, with the row id as a tie-break', async () => {
  await V8Delivery.availableLessonIds();
  expect(mockCalls.length).toBeGreaterThan(1);
  for (const c of mockCalls) expect(c.orders).toEqual(['lesson_id', 'id']);
});
