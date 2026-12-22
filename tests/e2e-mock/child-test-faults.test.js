/**
 * The child-test mock-lane levers of bd-kbo9h0.31.25 (.claude/qa/shared/niete_child_test_faults.cjs):
 *   CT25  the story card's image send refused by the mock (its /refuse lever) → the text fallback, logged at error, ids only
 *   CT26  the voice note's database write made to fail on the RUN'S OWN local database (a trigger, dropped after)
 *   CT55  the item bank with one v3 task marked { gap: true }, injected through bank-v3's own test seam by a preload
 *   CT18  the product's own score-recovery tick run on demand, so a run's backlog of stand-in retries clears in time
 * A lever that touched the wrong database, matched the wrong card, or judged an error line by its words alone would
 * make a PASS mean nothing, so these pin each one. Nothing here reaches a database or a stack: the commands are built
 * and handed to an injected runner.
 *
 * Red-first: fails before the module exists (Cannot find module).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const F = require(path.join(ROOT, '.claude/qa/shared/niete_child_test_faults.cjs'));

const SID = '1b7c2a52-6a8b-4d3e-9a51-0c2f3e4d5a6b';
const HEADER = '(The picture did not send. Here is the same text.)';
const STORY = 'آج بلال اپنے والد کے ساتھ دریائے جہلم کے کنارے گیا۔ وہاں ٹھنڈی ہوا چل رہی تھی اور پانی آہستہ بہہ رہا تھا۔';

describe('CT25: the story card falls back to its text', () => {
  test('the header, a blank line, then the start of the story: matched', () => {
    const items = [{ txt: 'Cards 1–3 of 7. Tap «No printed card» again for the next ones.' }, { txt: `${HEADER}\n\nآج بلال اپنے والد کے ساتھ دریائے جہلم` }];
    const r = F.cardFallback(items, STORY, HEADER);
    expect(r.ok).toBe(true);
    expect(r.matchesStory).toBe(true);
  });
  test('the header alone (the render-failure line) or another card\'s text is not the story fallback', () => {
    expect(F.cardFallback([{ txt: HEADER }], STORY, HEADER).ok).toBe(false);
    expect(F.cardFallback([{ txt: `${HEADER}\n\nسیب، کتاب، قلم` }], STORY, HEADER)).toEqual(expect.objectContaining({ ok: false, matchesStory: false }));
  });
  test('the error line is read from pino-pretty: level ERROR, the event, and only ids in its fields', () => {
    const log = [
      '\x1b[32m[2026-12-09 10:00:00.000 +0500] INFO: child_test.card_send_failed\x1b[39m',
      '[2026-12-09 10:00:01.000 +0500] ERROR: child_test.card_send_failed',
      '    service: "rumi-bot"',
      '    env: "development"',
      `    sessionId: "${SID}"`,
      '    block: "urdu"',
      '    part: "story"',
      '    index: 1',
    ].join('\n');
    const e = F.errorLines(log, 'child_test.card_send_failed');
    expect(e).toHaveLength(1);
    expect(F.idsOnly(e[0].fields, { forbid: ['923812345601', STORY.slice(0, 12)] })).toEqual({ ok: true, extra: [] });
    expect(F.idsOnly({ ...e[0].fields, text: STORY }, { forbid: [] }).ok).toBe(false);
    expect(F.idsOnly({ ...e[0].fields, to: '923812345601' }, { forbid: ['923812345601'] }).ok).toBe(false);
  });
});

describe('CT26: a failing write on the run\'s own database only', () => {
  test('the trigger names one session and one block; a bad id is refused before any SQL', () => {
    const sql = F.writeFaultSql(SID, 'urdu');
    expect(sql).toMatch(/create trigger e2e_ct_write_fault before update on child_test_blocks/i);
    expect(sql).toContain(`new.session_id = '${SID}'`);
    expect(sql).toContain("new.block = 'urdu'");
    expect(sql).toMatch(/new\.audio_r2_key is distinct from old\.audio_r2_key/);
    expect(F.clearWriteFaultSql()).toMatch(/drop trigger if exists e2e_ct_write_fault on child_test_blocks/i);
    expect(() => F.writeFaultSql("x'; drop table users; --", 'urdu')).toThrow(/session id/);
    expect(() => F.writeFaultSql(SID, 'urdu; --')).toThrow(/block/);
  });
  test('the connection is the run\'s db/db.env database on 127.0.0.1, and only when the run\'s database is local', () => {
    const run = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-faults-'));
    fs.mkdirSync(path.join(run, 'db'));
    fs.writeFileSync(path.join(run, 'db', 'db.env'), 'SUPABASE_URL=http://127.0.0.1:54501\nLOCAL_DB_NAME=e2e_run_abc\n');
    const c = F.runDb(run, { LOCAL_DB_PG_PORT: '54359', LOCAL_DB_PG_BIN: '/opt/pg/bin' }, { local: true });
    expect(c).toEqual({ ok: true, psql: '/opt/pg/bin/psql', port: '54359', db: 'e2e_run_abc', host: '127.0.0.1' });
    expect(F.runDb(run, {}, { local: false }).ok).toBe(false);
    expect(F.runDb(path.join(run, 'nope'), {}, { local: true }).ok).toBe(false);
  });
  test('arm and clear run psql with ON_ERROR_STOP on that database, and report a failure instead of throwing', async () => {
    const calls = [];
    const exec = async (bin, args) => { calls.push([bin, ...args]); return ''; };
    const conn = { ok: true, psql: 'psql', port: '54359', db: 'e2e_run_abc', host: '127.0.0.1' };
    expect(await F.armWriteFault(conn, SID, 'urdu', exec)).toEqual({ ok: true });
    expect(await F.clearWriteFault(conn, exec)).toEqual({ ok: true });
    expect(calls[0]).toEqual(expect.arrayContaining(['-h', '127.0.0.1', '-p', '54359', '-d', 'e2e_run_abc', '-v', 'ON_ERROR_STOP=1']));
    const bad = await F.armWriteFault(conn, SID, 'urdu', async () => { throw new Error('connection refused'); });
    expect(bad).toEqual(expect.objectContaining({ ok: false }));
  });
});

describe('CT55: one v3 task marked as a gap, through bank-v3\'s test seam', () => {
  test('the gap bank keeps every other task and the gap task\'s own title, and adds gap + reason', () => {
    const bank = JSON.parse(fs.readFileSync(path.join(ROOT, 'bot/shared/data/child-test/item-bank.v3.json'), 'utf8'));
    const g = F.gapBank(bank, ['ur.nonwords']);
    for (const set of Object.keys(bank.sets)) {
      const was = bank.sets[set].reading.ur.nonwords, now = g.sets[set].reading.ur.nonwords;
      expect(now).toEqual(expect.objectContaining({ gap: true }));
      expect(typeof now.reason).toBe('string');
      expect(now.title).toEqual(was.title);
      expect(g.sets[set].reading.ur.letters).toEqual(bank.sets[set].reading.ur.letters);
      expect(g.sets[set].reading.en.nonwords).toEqual(bank.sets[set].reading.en.nonwords);
    }
    expect(bank.sets.A.reading.ur.nonwords.gap).toBeUndefined();   // the bank itself is never changed
    expect(() => F.gapBank(bank, ['ur.nope'])).toThrow(/no task ur\.nope/);
  });
  test('NODE_OPTIONS keeps the stack\'s dns pin and adds the preload, both quoted (the workspace path has spaces)', () => {
    const o = F.gapNodeOptions('/a b/src', '/x y/niete_child_test_gap_preload.cjs');
    expect(o).toBe('--require "/a b/src/bot/scripts/e2e/dns-pin.js" --require "/x y/niete_child_test_gap_preload.cjs"');
  });
  test('the preload exists and injects through __setForTest', () => {
    const src = fs.readFileSync(path.join(ROOT, '.claude/qa/shared/niete_child_test_gap_preload.cjs'), 'utf8');
    expect(src).toMatch(/__setForTest/);
    expect(src).toMatch(/E2E_CT_GAP_TASKS/);
  });
});

describe('CT18: the product\'s own score-recovery tick, on demand', () => {
  test('the tick runs the stack\'s recovery module from the run\'s source with the child test on', async () => {
    const calls = [];
    const exec = async (bin, args, opts) => { calls.push({ bin, args, cwd: opts.cwd }); return '{"ok":true,"result":{"found":4,"recovered":0,"failed":4}}'; };
    const r = await F.scoreTick('/run', { CHILD_TEST_ENABLED: 'true' }, exec);
    expect(r).toEqual({ ok: true, result: { found: 4, recovered: 0, failed: 4 } });
    expect(calls[0].cwd).toBe(path.join('/run', 'src'));
    expect(calls[0].args[0]).toMatch(/niete_child_test_score_tick\.cjs$/);
    expect(calls[0].args).toContain('CHILD_TEST_ENABLED=true');
    expect((await F.scoreTick('', {}, exec)).ok).toBe(false);
  });
  test('the tick script refuses the production project and calls sweepOnce', () => {
    const src = fs.readFileSync(path.join(ROOT, '.claude/qa/shared/niete_child_test_score_tick.cjs'), 'utf8');
    expect(src).toMatch(/ihzciabopbttygxxgrkm/);
    expect(src).toMatch(/sweepOnce/);
  });
});
