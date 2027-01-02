'use strict';
/**
 * Everything the bot, its workers and the portal write to a log goes through log-privacy once LOG_PRIVACY is on, and is
 * untouched while it is off. Each test starts a real process; only the network and the log file are caught.
 */
const { execFileSync, spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const NUMBER = '923001234567';
const CATCH = `
  const out = []; const real = process.stdout.write.bind(process.stdout);
  process.stdout.write = (c) => { out.push(String(c)); return true; };
  const sent = []; const written = [];
  require('https').request = () => ({ on() {}, setTimeout() {}, destroy() {}, end() {}, write(b) { sent.push(String(b)); } });
  require('fs').appendFileSync = (_f, text) => { written.push(String(text)); };
  const done = () => { real(JSON.stringify({ out: out.join(''), sent: sent.join(''), written: written.join('') })); process.exit(0); };
`;
const run = (body, env = {}) => JSON.parse(execFileSync(process.execPath, ['-e', CATCH + body], {
  cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production', AXIOM_DATASET: 'd', AXIOM_TOKEN: 't', WEB_QUIZ_KID_KEY: 'k'.repeat(40), ...env },
}));

const BOT = `
  const S = require('./bot/shared/utils/structured-logger'); const L = require('./bot/shared/utils/logger');
  L.logToFile('Message received from ${NUMBER}', { fullMessage: { from: '${NUMBER}', text: { body: 'hello there' } } });
  L.logError('failed', { err: new Error('no answer from ${NUMBER}') });
  S.logEvent('coaching.session.completed', { phone: '${NUMBER}', durationMs: 5 });
  console.warn('plain ${NUMBER}');
  setTimeout(() => { S.axiomBatcher.flush(); done(); }, 50);
`;

describe('the bot and its workers', () => {
  test('on: the console line, the log store and the log file are clean, and still tell the same story', () => {
    const r = run(BOT, { LOG_PRIVACY: 'on' });
    for (const where of ['out', 'sent', 'written']) {
      expect(r[where]).not.toMatch(/3001234567|hello there/);
      expect(r[where]).toMatch(/Message received from ph_[0-9a-f]{12}/);
      expect(r[where]).toContain('[11 characters]');
    }
    const stored = r.sent.split('\n').map((l) => JSON.parse(l)).find((l) => l.event === 'coaching.session.completed');
    expect(stored).toMatchObject({ level: 'info', durationMs: 5, phone: expect.stringMatching(/^ph_[0-9a-f]{12}$/) });
    expect(r.out.trim().split('\n').map((l) => JSON.parse(l).msg)).toHaveLength(4);
  });
  test('off: as before', () => {
    const r = run(BOT);
    for (const where of ['out', 'sent', 'written']) { expect(r[where]).toContain(`Message received from ${NUMBER}`); expect(r[where]).toContain('hello there'); }
    expect(r.out).not.toMatch(/ph_/);
  });
});

describe('looking somebody up: bot/scripts/log-ref.js', () => {
  const ask = (args, env = {}) => { const r = spawnSync(process.execPath, ['bot/scripts/log-ref.js', ...args], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } }); return { code: r.status, said: r.stdout.trim(), why: r.stderr.trim() }; };
  test('gives the reference the log lines have, however the number is written', () => {
    const line = run(BOT, { LOG_PRIVACY: 'on' }).sent.match(/ph_[0-9a-f]{12}/)[0];
    for (const n of [NUMBER, '0300-1234567', '+92 300 1234567']) expect(ask([n], { WEB_QUIZ_KID_KEY: 'k'.repeat(40) })).toEqual({ code: 0, said: line, why: '' });
  });
  test('says what is missing: the number, or the key', () => {
    for (const args of [[], ['zarneen'], ['12345']]) expect(ask(args, { WEB_QUIZ_KID_KEY: 'k'.repeat(40) })).toMatchObject({ code: 1, said: '', why: expect.stringContaining('usage: node bot/scripts/log-ref.js') });
    expect(ask([NUMBER])).toMatchObject({ code: 1, said: '', why: expect.stringContaining('WEB_QUIZ_KID_KEY') });
  });
});

describe('sentences of our own that hold what somebody typed', () => {
  // The real functions, stopped at the line itself.
  const DB = { SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_KEY: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_SERVICE_KEY: 'x', SUPABASE_ANON_KEY: 'x', OPENAI_API_KEY: 'x', WHATSAPP_TOKEN: 'x', PHONE_NUMBER_ID: '1' };
  const typed = `
    const T = require('./bot/shared/handlers/text-message.handler');
    T.handleTextMessage({ id: 'm1' }, '${NUMBER}', 'Zarneen Testwala', { id: 'u1' }).catch(() => {}); done();`;
  const planned = `
    const db = require('./bot/shared/config/supabase'); let asked = 0; const row = {};
    for (const m of ['select', 'eq', 'gte', 'limit', 'insert']) row[m] = () => row;
    row.single = async () => (asked++ ? { data: { id: 'p1' }, error: null } : { data: null, error: null });
    db.from = () => row; require('./bot/shared/database/bot-helpers').storeLessonPlan('u1', 'Zarneen Testwala', 'lesson_plan', null).then(done, done);`;
  test.each([['a message', typed, 'Processing TEXT message: '], ['the topic of a lesson plan', planned, 'Lesson plan stored: ']])('%s', (_what, body, sentence) => {
    const on = run(body, { ...DB, LOG_PRIVACY: 'on' }).out;
    expect(on).toContain(`${sentence}[16 characters]`);
    expect(on).not.toContain('Zarneen');
    expect(run(body, DB).out).toContain(`${sentence}Zarneen Testwala`);
  });
});

describe('the portal', () => {
  test('a password reset: its token is never in the log, whatever LOG_PRIVACY says', () => {
    const reset = `
      const M = require('module'); const load = M._load; let token = null;
      const db = { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { id: 'u1', username: 'someone', email: 'someone@example.com' }, error: null }) }) }),
        update: (row) => { token = row.password_reset_token; return { eq: async () => ({ error: null }) }; } }) };
      M._load = function (name, ...a) {
        if (name === './config/supabase') return db;
        if (name === './services/resend-email.service') return () => ({ sendPasswordReset: async () => ({ success: true }) }); // no mail leaves a test
        const real = load.call(this, name, ...a);
        if (name !== 'express') return real;
        return Object.assign((...x) => { const app = real(...x); const post = app.post.bind(app);
          app.post = (route, ...h) => { if (route === '/observability/forgot-password') setImmediate(async () => {
            out.length = 0; let page = null; await h[h.length - 1]({ body: { email: 'someone@example.com' } }, { render: (name, data) => { page = data; } });
            console.log('TOKEN SEEN BY THE DATABASE', typeof token, String(token).length, 'IN THE LOG', out.join('').includes(token), 'PAGE', Boolean(page.success)); done(); }); return post(route, ...h); };
          return app; }, real);
      };
      require('./dashboard/index.js');`;
    for (const LOG_PRIVACY of ['on', 'off']) {
      const { out } = run(reset, { SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_SERVICE_KEY: 'x', SUPABASE_KEY: 'x', SUPABASE_ANON_KEY: 'x', SESSION_SECRET: 's'.repeat(40), DATABASE_URL: 'postgres://x@127.0.0.1:1/x', PORT: '0', LOG_PRIVACY });
      expect(out).toMatch(/TOKEN SEEN BY THE DATABASE string 64 IN THE LOG false PAGE true/);
      expect(out).toMatch(/Password reset/);
    }
  });
  // The program is stopped at its first own require; by then its console must be covered.
  const start = (file) => `
    const M = require('module'); const load = M._load;
    M._load = function (name, ...a) { if (name === 'express' || name === '@aws-sdk/client-sqs' || name === './services/auth.service' || name.startsWith('../services/')) {
      console.log('code sent to ${NUMBER}', { phoneNumber: '${NUMBER}' }); console.error('failed', new Error('no account for ${NUMBER}'));
      const T = load.call(this, '${ROOT}/dashboard/services/telemetry.service', module); T.logEvent('portal.login', { phone: '${NUMBER}', route: '/portal/home' }); T.flush(); done(); } return load.call(this, name, ...a); };
    process.stderr.write = process.stdout.write; require(${JSON.stringify(file)});`;
  test('events', () => {
    expect(run(start('./dashboard/index.js'), { LOG_PRIVACY: 'on' }).sent).toMatch(/"phone":"ph_[0-9a-f]{12}","route":"\/portal\/home"/);
    expect(run(start('./dashboard/index.js')).sent).toContain(`"phone":"${NUMBER}"`);
  });
  test.each(['./dashboard/index.js', './dashboard/workers/portal-sqs-worker.js'])('console lines of %s', (file) => {
    const on = run(start(file), { LOG_PRIVACY: 'on' }).out;
    expect(on).toMatch(/code sent to ph_[0-9a-f]{12} \{ phoneNumber: 'ph_/);
    expect(on).toMatch(/no account for ph_/);
    expect(on).not.toContain('3001234567');
    expect(run(start(file)).out).toContain(`code sent to ${NUMBER}`);
  });
});
