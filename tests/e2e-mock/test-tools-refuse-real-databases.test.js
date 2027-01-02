/**
 * Every test tool that opens a database stops, before it loads anything of the bot, unless the address is a test
 * database (bot/shared/config/known-test-databases.js: this computer, sandbox, staging).
 *
 * Each tool is run for real, as its own process, from an EMPTY folder that holds only a stand-in for dotenv: a tool that
 * got past its check finds none of the bot's modules there, so no run here can reach a database, a queue or a file store.
 * A tool that goes on ends with its usage line (exit 2) or with the first module it misses.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const UNKNOWN = 'https://db.example.org';
const PRODUCTION_PROJECT = 'https://ihzciabopbttygxxgrkm.supabase.co';
const LOCAL = 'http://127.0.0.1:1';
const SANDBOX = 'https://olvritwoqujtjvwfulbh.supabase.co';
const STAGING = 'https://rpqkekcfvumypldbejhp.supabase.co';

let tree;
beforeAll(() => {
  tree = fs.mkdtempSync(path.join(os.tmpdir(), 'test-tools-'));
  fs.mkdirSync(path.join(tree, 'bot', 'node_modules', 'dotenv'), { recursive: true });
  fs.writeFileSync(path.join(tree, 'bot', 'node_modules', 'dotenv', 'index.js'),
    `module.exports = require(${JSON.stringify(require.resolve('dotenv', { paths: [path.join(ROOT, 'bot')] }))});\n`);
});
afterEach(() => { fs.rmSync(path.join(tree, '.env'), { force: true }); });
afterAll(() => { fs.rmSync(tree, { recursive: true, force: true }); });

/** Nothing is inherited: no key, no log shipping, no address but the one under test. */
function run(args, env) {
  const r = spawnSync(process.execPath, args, {
    cwd: tree, encoding: 'utf8', timeout: 20000, env: { PATH: process.env.PATH, HOME: tree, NODE_ENV: 'test', ...env },
  });
  return { status: r.status, said: `${r.stdout}${r.stderr}` };
}
const tool = (name) => path.join(ROOT, 'bot', 'scripts', 'e2e', name);
const helper = (name) => path.join(ROOT, '.claude', 'qa', 'shared', name);
const withAddress = (url) => (url === undefined ? {} : { SUPABASE_URL: url });
/** The run's own .env, which is where a tool on the local stack finds the address. */
const settingsFile = (...lines) => fs.writeFileSync(path.join(tree, '.env'), lines.join('\n') + '\n');

const NOT_A_TEST_DATABASE = [
  ['an address nobody listed', UNKNOWN, {}],
  ['the NIETE production project', PRODUCTION_PROJECT, {}],
  ['no address at all', undefined, {}],
  ['this computer, in a production process', LOCAL, { NODE_ENV: 'production' }],
];
const TEST_DATABASES = [['this computer', LOCAL], ['sandbox', SANDBOX], ['staging', STAGING]];

// [what it is, its file, what it says when it goes on without the bot's modules]
const TOOLS = [
  ['sweep.js', tool('sweep.js'), /^usage: sweep\.js/m],
  ['page-get.js', tool('page-get.js'), /^usage: page-get\.js/m],
  ['hero-text.js', tool('hero-text.js'), /^usage: hero-text\.js/m],
  ['lp612-doc.js', tool('lp612-doc.js'), /^usage: lp612-doc\.js/m],
  ['report-job.js', tool('report-job.js'), /^usage: report-job\.js/m],
  ['quiz-job.js', tool('quiz-job.js'), /^usage: quiz-job\.js/m],
  ['niete_clipwarm_tick.cjs', helper('niete_clipwarm_tick.cjs'), /Cannot find module '[^']*services\/tts'/],
  ['niete_child_test_score_tick.cjs', helper('niete_child_test_score_tick.cjs'), /Cannot find module '[^']*conversation\/recovery\.js'/],
];

describe.each(TOOLS)('%s', (_name, file, goesOn) => {
  test.each(NOT_A_TEST_DATABASE)('%s: stops with exit 3 and says why', (_label, url, env) => {
    const r = run([file], { ...withAddress(url), ...env });
    expect(r.said).toMatch(/not a test database/);
    expect(r.said).not.toMatch(goesOn);
    expect(r.status).toBe(3);
  });
  test.each(TEST_DATABASES)('%s: goes on', (_label, url) => {
    const r = run([file], withAddress(url));
    expect(r.said).not.toMatch(/not a test database/);
    expect(r.said).toMatch(goesOn);
    expect(r.status).not.toBe(3);
  });
  test('an address in the run\'s .env file counts the same', () => {
    settingsFile(`SUPABASE_URL=${UNKNOWN}`);
    expect(run([file], {}).status).toBe(3);
    settingsFile(`SUPABASE_URL=${LOCAL}`);
    expect(run([file], {}).said).toMatch(goesOn);
  });
  test('the address it refused is not printed', () => {
    const r = run([file], withAddress('https://someone@db.example.org/?part=inner'));
    expect(r.status).toBe(3);
    expect(r.said).not.toMatch(/someone|example\.org|inner/);
  });
});

describe('lp-feedback-e2e.js reads its own env file, and writes lessons and feedback', () => {
  const withFile = (lines) => {
    const f = path.join(tree, 'lp-feedback.env');
    fs.writeFileSync(f, lines.join('\n') + '\n');
    return run([tool('lp-feedback-e2e.js')], { NIETE_ENV_PATH: f });
  };
  test.each([
    ['an address nobody listed', [`SUPABASE_URL=${UNKNOWN}`]],
    ['the NIETE production project', [`SUPABASE_URL="${PRODUCTION_PROJECT}"`]],
    ['no address at all', ['SOMETHING=else']],
    ['this computer, in a production process', [`SUPABASE_URL=${LOCAL}`, 'NODE_ENV=production']],
  ])('%s: stops with exit 3', (_label, lines) => {
    const r = withFile(lines);
    expect(r.said).toMatch(/not a test database/);
    expect(r.status).toBe(3);
  });
});

describe('the child test\'s gap preload (--require on the lane\'s bot)', () => {
  const started = (env) => run(['--require', helper('niete_child_test_gap_preload.cjs'), '-e', 'process.stdout.write("bot started")'], env);
  const TASKS = { E2E_CT_GAP_TASKS: 'ur.nonwords' };
  test.each(NOT_A_TEST_DATABASE)('%s: the question bank is left alone, and the log says so', (_label, url, env) => {
    const r = started({ ...TASKS, ...withAddress(url), ...env });
    expect(r.said).toMatch(/not a test database/);
    expect(r.said).not.toMatch(/item-bank|gap bank injected/);
    expect(r.said).toMatch(/bot started/);
  });
  test.each(TEST_DATABASES)('%s: it goes for the question bank', (_label, url) => {
    expect(started({ ...TASKS, ...withAddress(url) }).said).toMatch(/item-bank\.v3\.json/);
  });
  test('the bot reads its .env only after the preload: the address is taken from that file, a set variable wins', () => {
    settingsFile(`SUPABASE_URL=${LOCAL}`, 'NODE_ENV=test');
    expect(started(TASKS).said).toMatch(/item-bank\.v3\.json/);
    expect(started({ ...TASKS, SUPABASE_URL: UNKNOWN }).said).toMatch(/not a test database/);
    settingsFile(`SUPABASE_URL=${UNKNOWN}`);
    const r = started(TASKS);
    expect(r.said).toMatch(/not a test database/);
    expect(r.said).toMatch(/bot started/);
    expect(started({ ...TASKS, SUPABASE_URL: LOCAL }).said).toMatch(/item-bank\.v3\.json/);
  });
  test('without tasks it does nothing, whatever the address', () => {
    expect(started({ SUPABASE_URL: UNKNOWN })).toEqual({ status: 0, said: 'bot started' });
  });
});

describe('the evening round\'s "run a piece of the bot" (web lane)', () => {
  const { botRun } = require(path.join(ROOT, '.claude/qa/web/features/web-quiz-child-page/evening.cjs'));
  let runDir;
  // the run's own source tree; its .env is handed over by the stand-in for dotenv
  function laneWith(url) {
    runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evening-run-'));
    const bot = path.join(runDir, 'src', 'bot');
    fs.mkdirSync(path.join(bot, 'node_modules', 'dotenv'), { recursive: true });
    fs.writeFileSync(path.join(bot, 'node_modules', 'dotenv', 'index.js'),
      `module.exports = { config() { process.env.SUPABASE_URL = ${JSON.stringify(url)}; } };\n`);
    fs.mkdirSync(path.join(bot, 'shared', 'services', 'quiz'), { recursive: true });
    fs.writeFileSync(path.join(bot, 'shared', 'services', 'quiz', 'web-quiz-evening-round.js'), 'module.exports = { name: "the round" };\n');
    return { runDir };
  }
  afterEach(() => { if (runDir) fs.rmSync(runDir, { recursive: true, force: true }); });
  test.each([['an address nobody listed', UNKNOWN], ['the NIETE production project', PRODUCTION_PROJECT], ['no address at all', '']])(
    '%s: nothing of the bot runs', async (_label, url) => {
      await expect(botRun(laneWith(url), 'return { ran: R.name };')).rejects.toThrow(/said nothing/);
    });
  test.each(TEST_DATABASES)('%s: it runs', async (_label, url) => {
    await expect(botRun(laneWith(url), 'return { ran: R.name };')).resolves.toEqual({ ran: 'the round' });
  });
});

describe('no test tool knows production by a name', () => {
  test('none of them carries the NIETE production project: the list is what is allowed', () => {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (
      e.name === 'node_modules' || e.isSymbolicLink() ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const files = ['bot/scripts/e2e', '.claude/qa/shared', '.claude/qa/web', 'scripts/child-test'].flatMap((d) => walk(path.join(ROOT, d)))
      .filter((f) => /\.(js|cjs|sh)$/.test(f) && !/(^|\/)test_|\.test\.(js|sh)$/.test(f));
    expect(files.length).toBeGreaterThan(100);
    const naming = files.filter((f) => /ihzciabopbttygxxgrkm/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
    expect(naming).toEqual([]);
  });
});
