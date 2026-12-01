/**
 * bd-ylyr8f (queue #473) — the picture upload, app → app server → bot.
 * The photo travels as its own bytes (Content-Type image/*), never as JSON: both servers' JSON
 * parsers stop at 100 KB and a photo is bigger, and an image body passes them by untouched.
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
const mockEditor = { savePicture: jest.fn() };
jest.mock('../../bot/shared/services/assessment/assessment-editor.service', () => mockEditor);
jest.mock('axios', () => ({ post: jest.fn() }));
const axios = require('axios');
const fs = require('fs');
const path = require('path');

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 1)]);

beforeEach(() => {
  jest.clearAllMocks();
  process.env.MAIN_BOT_URL = 'https://bot.test';
  process.env.INTERNAL_API_KEY = 'k';
});

describe('bot route POST /assessment/edit/picture', () => {
  const router = require('../../bot/shared/routes/internal-assessment-edit.routes');
  const layer = () => router.stack.find((l) => l.route && l.route.path === '/assessment/edit/picture' && l.route.methods.post);

  async function call(req) {
    const handlers = layer().route.stack.map((s) => s.handle);
    let statusCode = 200; let payload;
    const res = { status(c) { statusCode = c; return this; }, json(b) { payload = b; return this; } };
    await handlers[handlers.length - 1]({ headers: {}, ...req }, res);
    return { statusCode, payload };
  }

  test('is guarded by the internal key and reads the body as raw picture bytes', () => {
    const names = layer().route.stack.map((s) => s.handle.name);
    expect(names[0]).toBe('requireInternalKey');
    expect(names).toContain('rawParser');
  });

  test('hands the bytes, the teacher and the paper to the editor; 200 with the key and link', async () => {
    mockEditor.savePicture.mockResolvedValue({ key: 'assessment-pictures/u/p/x.jpg', url: 'https://r2/x?s' });
    const out = await call({ body: JPEG, query: { userId: 'u', paperId: 'p' } });
    expect(mockEditor.savePicture).toHaveBeenCalledWith({ userId: 'u', paperId: 'p', buffer: JPEG });
    expect(out).toEqual({ statusCode: 200, payload: { success: true, key: 'assessment-pictures/u/p/x.jpg', url: 'https://r2/x?s' } });
  });

  test.each([
    ['PICTURES_DISABLED', 403, 'Adding pictures is not available right now.'],
    ['NOT_A_PICTURE', 400, 'That file is not a picture. Please choose a photo.'],
    ['PICTURE_TOO_BIG', 400, 'That picture is too big. Please choose a smaller one.'],
    ['NOT_FOUND', 404, undefined],
  ])('%s → %i with words she can read', async (code, status, error) => {
    mockEditor.savePicture.mockResolvedValue({ code });
    const out = await call({ body: JPEG, query: { userId: 'u', paperId: 'p' } });
    expect(out.statusCode).toBe(status);
    expect(out.payload).toMatchObject({ success: false, code, ...(error ? { error } : {}) });
  });

  test('no teacher, or no bytes → 400 without calling the editor', async () => {
    expect((await call({ body: JPEG, query: { paperId: 'p' } })).statusCode).toBe(400);
    expect((await call({ body: {}, query: { userId: 'u', paperId: 'p' } })).statusCode).toBe(400);
    expect(mockEditor.savePicture).not.toHaveBeenCalled();
  });
});

describe('app server', () => {
  const Client = () => require('../../dashboard/services/assessment.service');

  test('editPicture sends the bytes as an image to the bot, naming her and the paper', async () => {
    axios.post.mockResolvedValue({ status: 200, data: { success: true, key: 'k1', url: 'u1' } });
    const out = await Client().editPicture({ paperId: 'p 1', userId: 'u1', buffer: JPEG, contentType: 'image/jpeg' });
    const [url, body, opts] = axios.post.mock.calls[0];
    expect(url).toBe('https://bot.test/api/internal/assessment/edit/picture?userId=u1&paperId=p%201');
    expect(body).toBe(JPEG);
    expect(opts.headers).toMatchObject({ 'x-api-key': 'k', 'Content-Type': 'image/jpeg' });
    expect(out).toMatchObject({ key: 'k1', url: 'u1' });
  });

  test('a bot refusal passes through with its code', async () => {
    axios.post.mockResolvedValue({ status: 400, data: { success: false, code: 'NOT_A_PICTURE', error: 'x' } });
    await expect(Client().editPicture({ paperId: 'p', userId: 'u', buffer: JPEG, contentType: 'image/jpeg' }))
      .rejects.toMatchObject({ status: 400, body: { code: 'NOT_A_PICTURE' } });
  });

  test('the portal route reads the picture as raw bytes (up to 2 MB), behind the teacher login', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'dashboard', 'routes', 'portal.routes.js'), 'utf8');
    expect(src).toMatch(/router\.post\('\/assessment\/edit\/:paper_id\/picture', requirePortalAuth, express\.raw\(\{ type: 'image\/\*', limit: '2mb' \}\)/);
    expect(src).toMatch(/Assessment\.editPicture\(\{/);
  });
});
