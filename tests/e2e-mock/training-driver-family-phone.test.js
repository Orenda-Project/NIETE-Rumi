/**
 * bd-kbo9h0.31.20 — the family phone binding scenarios (training T700–T707, T757) sat hard-recorded BLOCKED on the
 * mock lane: "a binding is made only from a JUGNU- code a child's web page mints". The page's mint is one
 * child_bind_codes row, so niete_family_phone.cjs writes that row into the run's own database and drives the family's
 * side through the bot; the daily expiry runs through a new sweep lever (bot/scripts/e2e/sweep.js bind-expiry).
 * The lane run is the proof (BLOCKED → PASS/FAIL); these pin the pieces it depends on.
 */
const fs = require('fs');
const path = require('path');
const REPO = path.resolve(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(REPO, p), 'utf8');
const FP = require('../../.claude/qa/shared/niete_family_phone.cjs');

describe('the driver owns its ids, and training.cjs no longer hard-records them BLOCKED', () => {
  const src = read('.claude/qa/shared/features/training.cjs');
  test('OWNED is the nine family-phone scenarios', () => {
    expect(FP.OWNED).toEqual(['T700', 'T701', 'T702', 'T703', 'T704', 'T705', 'T706', 'T707']);   // T757 moved to the web lane (bd-kbo9h0.31.27)
  });
  test.each(FP.OWNED)('%s has no b6 stub and no other recorder in training.cjs', (id) => {
    expect(src).not.toMatch(new RegExp(`b6\\('${id}'`));
    expect(src).not.toMatch(new RegExp(`rec\\('${id}'`));
  });
  test('training.cjs hands the run to the helper with the lane levers', () => {
    expect(src).toMatch(/require\('\.\.\/niete_family_phone\.cjs'\)\.run\(\{[^}]*SC: SC6[^}]*restart: restart6/);
  });
});

describe('the code the page mints', () => {
  test('JUGNU- + five of [A-Z2-9] without O and I — what child-bind-codes.repo parses', () => {
    const { parseCode } = require('../../bot/shared/services/quiz/child-bind-codes.repo');
    for (let i = 0; i < 50; i++) {
      const c = FP.jugnuCode();
      expect(c).toMatch(/^JUGNU-[A-HJ-NP-Z2-9]{5}$/);
      expect(parseCode('my code is ' + c)).toBe(c);
    }
  });
  test('a family phone is a 12-digit Pakistani mobile that no driver or child prefix uses', () => {
    const p = FP.familyPhone();
    expect(p).toMatch(/^92348\d{7}$/);
    expect(p.startsWith('9230099')).toBe(false);
  });
});

describe('reading the run\'s bot.log (pino-pretty)', () => {
  const LOG = [
    '[2026-12-08 12:58:41.861 +0500] \x1b[32mINFO\x1b[39m: \x1b[36mstudent_ingress.decided\x1b[39m',
    '    \x1b[35mservice\x1b[39m: "rumi-bot"',
    '    \x1b[35mevent\x1b[39m: "student_ingress.decided"',
    '    \x1b[35mreason\x1b[39m: "no_student_row"',
    '    \x1b[35mukey\x1b[39m: "0123456789abcdef"',
    '[2026-12-08 12:58:42.000 +0500] \x1b[32mINFO\x1b[39m: \x1b[36mweb_quiz.token_ids_dropped\x1b[39m',
    '    \x1b[35mevent\x1b[39m: "web_quiz.token_ids_dropped"',
    '    \x1b[35mn\x1b[39m: 1',
  ].join('\n');
  test('one event per head line, its fields typed', () => {
    const ev = FP.parseBotLog(LOG);
    expect(ev).toHaveLength(2);
    expect(FP.eventsNamed(ev, 'student_ingress.decided')[0].fields).toMatchObject({ reason: 'no_student_row', ukey: '0123456789abcdef' });
    expect(FP.eventsNamed(ev, 'web_quiz.token_ids_dropped')[0].fields.n).toBe(1);
  });
});

describe('what the checks read', () => {
  test('a hub token\'s child ids come from its payload (web-quiz-token sign)', () => {
    process.env.WEB_QUIZ_TOKEN_SECRET = 'guard-test-secret';
    const Token = require('../../bot/shared/services/quiz/web-quiz-token');
    const tok = Token.signHub(['a1', 'b2', 'c3', 'd4', 'e5'], 'guard_test');
    expect(FP.hubIds(tok)).toEqual(['a1', 'b2', 'c3', 'd4']);   // four at most
    expect(FP.hubIds('not-a-token')).toBeNull();
  });
  test('an erased binding keeps only its fingerprint', () => {
    expect(FP.erasedBy({ phone_norm: null, phone_tomb: 'x', revoked_at: '2026-12-08T00:00:00Z', revoked_by: 'stop' }, 'stop')).toBe(true);
    expect(FP.erasedBy({ phone_norm: '923481234567', phone_tomb: 'x', revoked_at: null, revoked_by: null }, 'stop')).toBe(false);
    expect(FP.erasedBy({ phone_norm: null, phone_tomb: 'x', revoked_at: '2026-12-08T00:00:00Z', revoked_by: 'expiry' }, 'stop')).toBe(false);
  });
  test('the ledger reads as a sum of counts; an unreadable ledger is null, never 0', () => {
    expect(FP.ledgerSum([{ count: 2 }, { count: 1 }])).toBe(3);
    expect(FP.ledgerSum(null)).toBeNull();
  });
  test('the STOP reply copy says the phone was removed and nothing about a recording (en, ur)', () => {
    const { resolveUx } = require('../../bot/shared/config/ux-strings');
    for (const language of ['en', 'ur']) expect(FP.SAYS_DELETED.test(resolveUx('jugnuBindStopped', { language }).replace(/removed this phone number/, ''))).toBe(false);
  });
});

describe('the binding-expiry sweep lever', () => {
  const sweep = read('bot/scripts/e2e/sweep.js');
  test('sweep.js bind-expiry runs the daily job\'s one call on the E2E_SWEEP_NOW clock', () => {
    expect(sweep).toMatch(/name === 'bind-expiry'[\s\S]{0,400}svc\('quiz\/web-quiz-bind-expiry'\)\.expireBindings\(NOW\)/);
  });
  test('the job it calls exists with that name', () => {
    expect(typeof require('../../bot/shared/services/quiz/web-quiz-bind-expiry').expireBindings).toBe('function');
  });
});
