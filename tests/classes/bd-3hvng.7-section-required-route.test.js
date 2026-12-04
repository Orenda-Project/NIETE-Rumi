/**
 * bd-3hvng.7 — POST /api/internal/classes/create answers `section_required` as a
 * 400 carrying the sections to pick from, so the portal can ask instead of
 * forking a section-less duplicate of a sectioned grade.
 */
let router;
let createClass;

function findRoute(r, path) {
  const layer = r.stack.find(l => l.route && l.route.methods.post && l.route.path === path);
  return layer.route.stack.map(s => s.handle);
}

async function invoke(path, body) {
  const req = { headers: { 'x-api-key': 'k' }, body, ip: '127.0.0.1', method: 'POST', path };
  let statusCode = 200;
  let payload = null;
  const res = { status(c) { statusCode = c; return this; }, json(b) { payload = b; return this; } };
  for (const handler of findRoute(router, path)) {
    let advanced = false;
    // eslint-disable-next-line no-await-in-loop
    await handler(req, res, () => { advanced = true; });
    if (!advanced) break;
  }
  return { statusCode, payload };
}

beforeEach(() => {
  jest.resetModules();
  process.env.INTERNAL_API_KEY = 'k';
  createClass = jest.fn();
  jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
  jest.doMock('../../bot/shared/config/supabase', () => {
    const q = {
      select: () => q, eq: () => q,
      maybeSingle: async () => ({ data: { id: 'u1', school_id: 's1', preferred_language: 'en' }, error: null }),
    };
    return { from: () => q };
  });
  jest.doMock('../../bot/shared/routes/class-manager-endpoint', () => ({ currentSessionCode: async () => '2026-2027' }));
  jest.doMock('../../bot/shared/services/classes/class.service', () => ({ createClass, assignTeacher: jest.fn() }));
  router = require('../../bot/shared/routes/internal-api.routes');
});

test('section_required is a 400 that names the sections', async () => {
  createClass.mockResolvedValue({ error: 'section_required', sections: ['A', 'B'] });
  const { statusCode, payload } = await invoke('/classes/create', { userId: 'u1', gradeCode: 'grade_5' });
  expect(statusCode).toBe(400);
  expect(payload).toEqual({ success: false, error: 'section_required', sections: ['A', 'B'] });
});

test('other create errors keep their shape (no sections key)', async () => {
  createClass.mockResolvedValue({ error: 'unknown_grade' });
  const { statusCode, payload } = await invoke('/classes/create', { userId: 'u1', gradeCode: 'grade_x' });
  expect(statusCode).toBe(400);
  expect(payload).toEqual({ success: false, error: 'unknown_grade' });
});
