'use strict';
/**
 * bd-ehz254.66: since production moved (29 Dec 2026) an nginx stands before the database's REST API, and it refuses a
 * request line over 8 KB with "414 Request-URI Too Large". A UUID in a `.in()` list takes 39 bytes of it (the comma is
 * sent as %2C), so a list of 300 ids (11.7 KB) fails: the teacher home's Videos section came back empty and the quiz
 * maker page errored. Here the real supabase-js client builds the requests and the network answers as that nginx does.
 */
process.env.INTERNAL_API_KEY = 'unit-internal-key-not-a-secret';
jest.mock('../../shared/config/supabase', () => ({}));
jest.mock('../../shared/services/cache/railway-redis.service', () => require('./_ingress-mocks').redisMock(jest));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn() }));
jest.mock('../../shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
jest.mock('../../shared/services/whatsapp.service', () => require('./_ingress-mocks').whatsappMock(jest));

const fs = require('fs');
const path = require('path');
const { createClient } = jest.requireActual('@supabase/supabase-js');
const supabase = require('../../shared/config/supabase');
const Bank = require('../../shared/services/first-touch/maker.bank');
const Home = require('../../shared/services/first-touch/teacher-home.data');

const NGINX_LINE = 8192;
const PER_ID = 39;
const uuid = (p, n) => `${p}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const UID = uuid('a', 1);
const N = 450;

/** The REST API behind nginx: `tables[name](searchParams)` → rows; a request line over 8 KB → nginx's own 414 page. */
function restBehindNginx(tables) {
  const lines = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    const line = `${init.method || 'GET'} ${u.pathname}${u.search} HTTP/1.1`;
    lines.push(line.length);
    if (line.length > NGINX_LINE) return new Response('<html><title>414 Request-URI Too Large</title></html>', { status: 414 });
    const rows = tables[u.pathname.split('/').pop()](u.searchParams);
    return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient('http://db.test', 'anon', { global: { fetch }, auth: { persistSession: false, autoRefreshToken: false } });
  supabase.from = client.from.bind(client);
  return lines;
}
const idsIn = (v) => String(v || '').replace(/^in\.\(|\)$/g, '').split(',').filter(Boolean);

beforeEach(() => Bank._resetCache());

test.each([[false], [true]])('the video bank loads with 450 quizzes that have no language (quick: %s)', async (quick) => {
  const asked = [];
  const lines = restBehindNginx({
    quizzes: () => Array.from({ length: N }, (_, i) => ({ id: uuid('c', i), video_id: uuid('b', i), grade: '4', subject: 'Maths', topic: `Topic ${i}`, language: null })),
    student_videos: () => Array.from({ length: N }, (_, i) => ({ id: uuid('b', i), created_at: '2026-02-01' })),
    quiz_questions: (q) => { const ids = idsIn(q.get('quiz_id')); asked.push(...ids); return ids.map((id, i) => ({ id: uuid('d', i), quiz_id: id, question_text: 'How many?', option_a: 'Two' })); },
  });
  const tree = await Bank.chipTree(Date.now(), { quick });
  expect(tree[4].maths).toHaveLength(N);
  expect(new Set(asked).size).toBe(N);
  expect(Math.max(...lines)).toBeLessThanOrEqual(NGINX_LINE);
});

test('a teacher with 450 own quizzes: every one is still read', async () => {
  const quizIds = Array.from({ length: N }, (_, i) => uuid('c', i));
  restBehindNginx({
    quizzes: (q) => idsIn(q.get('id')).map((id) => ({ id, status: 'sent', meta: { student_message: 'hi', share_code_id: id.replace(/^c/, 'e') } })),
    quiz_share_codes: (q) => idsIn(q.get('id')).map((id) => ({ id, active: true, expires_at: null, teacher_user_id: UID })),
  });
  expect((await Home.sendableOwn(UID, quizIds, {})).size).toBe(N);
});

test('no id list in the bot is cut into pieces that overflow the request line', () => {
  const root = path.join(__dirname, '../../shared');
  const max = Math.floor(NGINX_LINE / PER_ID);
  const bad = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); return; }
    if (!e.name.endsWith('.js')) return;
    const src = fs.readFileSync(p, 'utf8');
    const named = new Map([...src.matchAll(/const ([A-Z_]*CHUNK) = (\d+)/g)].map((m) => [m[1], Number(m[2])]));
    for (const m of src.matchAll(/\.in\([^\n]*\.slice\(i, i \+ (\w+)\)|(?:chunks?|chunkRead)\([^\n]*?,? ?(?:i \+ )?([A-Z_]*CHUNK)\)/g)) {
      const size = Number(m[1] || NaN) || named.get(m[1] || m[2]);
      if (size > max) bad.push(`${path.relative(root, p)}: ${size}`);
    }
    for (const [k, v] of named) if (/^(IN|COUNT)_CHUNK$/.test(k) && v > max) bad.push(`${path.relative(root, p)}: ${k} ${v}`);
  });
  walk(root);
  expect([...new Set(bad)]).toEqual([]);
});
