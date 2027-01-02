/**
 * The operator scripts that take --env or --target settle which database they are about to touch before anything
 * connects: scripts/lib/target-database.js, and scripts/lib/target_database.py for the ones that open Postgres directly.
 *
 * sandbox and staging are told by their address. prod is not written down anywhere in this repo, so the operator types
 * the host they mean (--confirm-host) and it has to be the host in the env file. An env file with an address that is
 * closed is refused whatever is typed: a write there would report success and change nothing for anyone.
 *
 * Every script is started for real, as its own process, from an empty folder. No run can reach a database: a Node
 * process stops at its first name lookup and a Python one at psycopg2.connect, and each says which host it was about to
 * open.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const { targetDatabase, ENV_FILES } = require('../../scripts/lib/target-database');

const SANDBOX = 'olvritwoqujtjvwfulbh';
const STAGING = 'rpqkekcfvumypldbejhp';
const CLOSED = 'ihzciabopbttygxxgrkm';
const HOST = 'db.example.invalid';
const rest = (ref) => `https://${ref}.supabase.co`;
/** A service key that says which project it was made for, as Supabase's do. */
const keyOf = (ref) => `h.${Buffer.from(JSON.stringify({ ref, role: 'service_role' })).toString('base64url')}.s`;

describe('targetDatabase', () => {
  const at = (env, address, confirmHost, more = {}) => targetDatabase(env, { SUPABASE_URL: address, NODE_ENV: 'production', ...more }, confirmHost);

  test('sandbox and staging are told by their address, and nothing has to be typed', () => {
    expect(at('sandbox', rest(SANDBOX))).toBe(`${SANDBOX}.supabase.co`);
    expect(at('staging', `${rest(STAGING)}/`)).toBe(`${STAGING}.supabase.co`);
  });
  test.each([
    ['sandbox', rest(STAGING), /you named sandbox, but SUPABASE_URL is the staging database/],
    ['staging', rest(SANDBOX), /you named staging, but SUPABASE_URL is the sandbox database/],
    ['sandbox', `https://${HOST}`, /you named sandbox, but SUPABASE_URL is db\.example\.invalid/],
    ['staging', `https://${STAGING}.example.invalid`, /you named staging, but SUPABASE_URL is rpq/],
  ])('%s with another address is refused, and the message says which: %s', (env, address, why) => {
    expect(() => at(env, address)).toThrow(why);
    expect(() => at(env, address, new URL(address).host)).toThrow(why);
  });

  test('prod: the host the operator typed has to be the host in the env file', () => {
    expect(at('prod', `https://${HOST}`, HOST)).toBe(HOST);
    expect(at('prod', `https://${HOST}/rest/v1`, ` ${HOST.toUpperCase()} `)).toBe(HOST);
    expect(at('prod', `http://${HOST}:8000`, HOST)).toBe(`${HOST}:8000`);
    expect(at('prod', `http://${HOST}:8000`, `${HOST}:8000`)).toBe(`${HOST}:8000`);
    expect(() => at('prod', `https://${HOST}`, 'db.example.org')).toThrow(/you typed db\.example\.org, the env file has db\.example\.invalid/);
    expect(() => at('prod', `http://${HOST}:8000`, `${HOST}:9000`)).toThrow(/you typed/);
    expect(() => at('prod', `https://${HOST}`, 'example.invalid')).toThrow(/you typed/);
  });
  test.each([[undefined], [null], [''], ['  ']])('prod without a typed host (%p) is refused, and the message says what the env file has', (typed) => {
    expect(() => at('prod', `https://${HOST}`, typed)).toThrow(/--confirm-host[\s\S]*db\.example\.invalid/);
  });
  test.each([
    [rest(SANDBOX), 'the sandbox database'],
    [rest(STAGING), 'the staging database'],
  ])('a test database under the name prod is refused even when its host is typed: %s', (address, is) => {
    expect(() => at('prod', address, new URL(address).host)).toThrow(`you named prod, but SUPABASE_URL is ${is}`);
  });
  test('this computer is prod only in a production process: a server may reach its own database there', () => {
    expect(at('prod', 'http://127.0.0.1:8000', '127.0.0.1')).toBe('127.0.0.1:8000');
    for (const NODE_ENV of ['test', 'development', undefined]) {
      expect(() => at('prod', 'http://127.0.0.1:8000', '127.0.0.1', { NODE_ENV })).toThrow(/you named prod, but SUPABASE_URL is this computer's database/);
    }
  });

  test.each(Object.keys(ENV_FILES))('%s: an env file with the closed address is out of date, whatever is typed', (env) => {
    for (const address of [rest(CLOSED), rest(CLOSED).toUpperCase(), `https://${CLOSED}.supabase.co.invalid`]) {
      expect(() => at(env, address, new URL(address).host)).toThrow(/this env file is out of date/);
    }
  });
  test.each([[undefined], [''], ['not an address'], [`${HOST}`]])('no address to tell by (%p) is refused', (address) => {
    for (const env of Object.keys(ENV_FILES)) expect(() => at(env, address, HOST)).toThrow(/SUPABASE_URL is missing or is not an address/);
  });
  test('a name that is not one of the three is refused', () => {
    for (const env of ['local', 'production', '', undefined, 'constructor']) {
      expect(() => at(env, rest(SANDBOX), HOST)).toThrow(/sandbox, staging or prod/);
    }
  });

  test('the service key has to be for the same database, as far as it says', () => {
    const key = (ref) => ({ SUPABASE_SERVICE_ROLE_KEY: keyOf(ref) });
    expect(() => at('sandbox', rest(SANDBOX), null, key(STAGING))).toThrow(/the service key is for the staging database/);
    expect(() => at('sandbox', rest(SANDBOX), null, key(CLOSED))).toThrow(/the service key is for another project/);
    expect(() => at('prod', `https://${HOST}`, HOST, key(SANDBOX))).toThrow(/the service key is for the sandbox database/);
    expect(at('sandbox', rest(SANDBOX), null, key(SANDBOX))).toBe(`${SANDBOX}.supabase.co`);
    // prod: a key may keep the name of the project it was first made for. The server judges it, not this check.
    expect(at('prod', `https://${HOST}`, HOST, key(CLOSED))).toBe(HOST);
    for (const silent of ['sb_secret_x', 'a.b.c', '', undefined]) {
      expect(at('prod', `https://${HOST}`, HOST, { SUPABASE_SERVICE_ROLE_KEY: silent })).toBe(HOST);
    }
  });
  test('a refusal never repeats the key or what else the address carries', () => {
    const said = (f) => { try { f(); } catch (e) { return e.message; } return ''; };
    const all = [
      said(() => at('prod', `https://someone@${HOST}/?part=inner`, 'x')),
      said(() => at('sandbox', `https://someone@${HOST}/?part=inner`)),
      said(() => at('prod', `https://${HOST}`, HOST, { SUPABASE_SERVICE_ROLE_KEY: keyOf(SANDBOX) })),
    ];
    expect(all.every(Boolean)).toBe(true);
    expect(all.join('\n')).not.toMatch(/someone|inner|eyJ/);
  });
});

// ── the scripts themselves ──────────────────────────────────────────────────

let dir;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'operator-scripts-'));
  fs.writeFileSync(path.join(dir, 'empty.json'), '{}');
  fs.writeFileSync(path.join(dir, 'no-network.js'), `require('dns').lookup = (host) => {
  require('fs').writeSync(1, 'OPENS ' + host + '\\n');
  process.exit(9);
};
`);
  fs.mkdirSync(path.join(dir, 'python', 'psycopg2'), { recursive: true });
  const py = (name, text) => fs.writeFileSync(path.join(dir, 'python', 'psycopg2', name), text);
  py('__init__.py', [
    'import sys', 'class Error(Exception):', '    pass', 'from . import extensions, extras, sql',
    'def connect(dsn=None, cursor_factory=None, **kw):', '    at = {**(extensions.parse_dsn(dsn) if dsn else {}), **kw}',
    '    sys.exit("OPENS " + str(at["host"]) + " AS " + str(at.get("user")))', ''].join('\n'));
  py('extras.py', 'RealDictCursor = Json = object\n');
  py('sql.py', 'class SQL(str):\n    pass\nIdentifier = Literal = Placeholder = Composed = SQL\n');
  py('extensions.py', [
    'from urllib.parse import urlsplit', 'from . import Error', 'def parse_dsn(dsn):',
    '    if "://" not in dsn:', '        return dict(part.split("=", 1) for part in dsn.split())',
    '    u = urlsplit(dsn)', '    if "%" in u.netloc:', '        raise Error("invalid percent-encoded token: " + u.netloc)',
    '    found = {"host": u.hostname, "port": str(u.port) if u.port else None, "user": u.username}',
    '    return {k: v for k, v in found.items() if v}', ''].join('\n'));
});
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

let files = 0;
function envFile(settings) {
  const f = path.join(dir, `env-${files += 1}`);
  fs.writeFileSync(f, Object.entries(settings).map(([k, v]) => `${k}=${v}\n`).join(''));
  return f;
}
/** Nothing is inherited: no key, no address, no log shipping. */
function start(script, name, settings, args = []) {
  const python = script.file.endsWith('.py');
  const r = spawnSync(python ? 'python3' : process.execPath, [
    path.join(ROOT, script.file), script.flag, name, ...(script.reads === 'shell' ? [] : ['--env-file', envFile(settings)]), ...script.args(), ...args,
  ], {
    cwd: dir, encoding: 'utf8', timeout: 60000,
    env: {
      PATH: process.env.PATH, HOME: dir, NODE_OPTIONS: `--require=${path.join(dir, 'no-network.js')}`,
      PYTHONPATH: path.join(dir, 'python'), PYTHONDONTWRITEBYTECODE: '1',
      ...(script.reads === 'shell' ? settings : {}),
    },
  });
  return { status: r.status, said: `${r.stdout}${r.stderr}` };
}

const JS = [
  { file: 'scripts/create-analytics-user.js', flag: '--env', args: () => ['--name', 'fde-test', '--display', 'Test', '--organization', 'niete'] },
  { file: 'scripts/create-admin-user.js', flag: '--env', args: () => ['--name', 'niete-admin', '--display', 'Test'] },
  { file: 'scripts/load-analytics-lists.js', flag: '--env', args: () => ['--schools', path.join(dir, 'empty.json'), '--alloc', path.join(dir, 'empty.json')] },
  { file: 'scripts/load-school-districts.js', flag: '--env', args: () => [] },
  { file: 'scripts/settle-certificates.js', flag: '--target', args: () => [] },
  { file: 'scripts/release-isaps-held-attempts.js', flag: '--target', args: () => [] },
  { file: 'bot/scripts/seed-dc-prompts.js', flag: '--target', args: () => ['--allow-prod'], reads: 'shell' },
  { file: 'bot/scripts/sync-sheet-lps.js', flag: '--env', args: () => ['--retire', 'gb_test', '--prod-go', 'go'] },
].map((s) => ({
  ...s,
  at: (address) => ({ SUPABASE_URL: address, SUPABASE_SERVICE_ROLE_KEY: 'not-a-key', NODE_ENV: 'production' }),
}));
const PY = [
  { file: 'scripts/mark-test-users.py', args: () => ['--out', dir] },
  { file: 'scripts/merge-duplicate-accounts.py', args: () => ['--out', dir, '--private-dir', dir, '--repoint'] },
  { file: 'scripts/set-organization.py', args: () => ['--out', dir] },
  { file: 'scripts/schema-ledger-audit.py', args: () => [] },
].map((s) => ({
  ...s,
  flag: '--target',
  // a Postgres address, and the REST address of the same database beside it
  at: (address) => {
    const ref = /^https:\/\/([a-z0-9]{20})\.supabase\.co$/.exec(address);
    return { SUPABASE_URL: address, DATABASE_URL: ref ? `postgresql://postgres@db.${ref[1]}.supabase.co:5432/postgres` : `postgresql://postgres@${new URL(address).host}/postgres`, NODE_ENV: 'production' };
  },
}));

describe.each([...JS, ...PY].map((s) => [s.file, s]))('%s', (_file, script) => {
  const refused = (r, why) => {
    expect(r.said).toMatch(why);
    expect(r.said).not.toMatch(/OPENS/);
    expect(r.status).not.toBe(0);
  };
  test('prod: an env file with the closed address is refused as out of date, whatever is typed', () => {
    refused(start(script, 'prod', script.at(rest(CLOSED)), ['--confirm-host', `${CLOSED}.supabase.co`]), /this env file is out of date/);
  });
  test('prod: without the host typed it stops and says which host the env file has', () => {
    refused(start(script, 'prod', script.at(`https://${HOST}`)), /--confirm-host[\s\S]*db\.example\.invalid/);
  });
  test('prod: another host typed is refused', () => {
    refused(start(script, 'prod', script.at(`https://${HOST}`), ['--confirm-host', 'db.example.org']), /you typed db\.example\.org/);
  });
  test('prod: the sandbox\'s env file is refused', () => {
    refused(start(script, 'prod', script.at(rest(SANDBOX)), ['--confirm-host', `${SANDBOX}.supabase.co`]), /the sandbox database/);
  });
  test('sandbox: any other env file is refused', () => {
    refused(start(script, 'sandbox', script.at(rest(STAGING))), /the staging database/);
    refused(start(script, 'sandbox', script.at(`https://${HOST}`)), /you named sandbox/);
  });
  test('prod: the host in the env file, typed: that is the host it opens', () => {
    expect(start(script, 'prod', script.at(`https://${HOST}`), ['--confirm-host', HOST]).said).toMatch(`OPENS ${HOST}`);
  });
  test('sandbox: its own env file is enough, nothing is typed', () => {
    expect(start(script, 'sandbox', { ...script.at(rest(SANDBOX)), NODE_ENV: 'test' }).said).toMatch(new RegExp(`OPENS (db\\.)?${SANDBOX}\\.supabase\\.co`));
  });
});

describe('the Python scripts on sandbox and staging: the connection is the one it always was', () => {
  test.each(PY.map((s) => [s.file, s]))('%s', (_file, script) => {
    const beside = { SUPABASE_DB_PASSWORD: 'x' };
    // no DATABASE_URL: the shared pooler, as the project's own user
    expect(start(script, 'sandbox', { SUPABASE_URL: rest(SANDBOX), ...beside }).said).toMatch(`OPENS aws-0-ap-southeast-1.pooler.supabase.com AS postgres.${SANDBOX}`);
    expect(start(script, 'staging', { SUPABASE_URL: rest(STAGING), ...beside }).said).toMatch(`OPENS aws-1-ap-south-1.pooler.supabase.com AS postgres.${STAGING}`);
    // DATABASE_URL wins, and has to name the same project
    const pooled = `postgresql://postgres.${SANDBOX}@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres`;
    expect(start(script, 'sandbox', { SUPABASE_URL: rest(SANDBOX), DATABASE_URL: pooled }).said).toMatch(`AS postgres.${SANDBOX}`);
    for (const elsewhere of [`postgresql://postgres@${HOST}/postgres`, `postgresql://postgres.${SANDBOX}@${HOST}/postgres`, `postgresql://postgres@${HOST}/${SANDBOX}`]) {
      const r = start(script, 'sandbox', { SUPABASE_URL: rest(SANDBOX), DATABASE_URL: elsewhere });
      expect(r.said).toMatch(/REFUSED: you named sandbox, but DATABASE_URL is not its database/);
      expect(r.said).not.toMatch(/OPENS/);
    }
  });
});

describe('target_database.py: DATABASE_URL is what opens, so it is what is read', () => {
  const python = (name, settings, typed) => start(PY[0], name, { NODE_ENV: 'production', ...settings }, typed ? ['--confirm-host', typed] : []).said;
  const POOLER = 'aws-1-ap-south-1.pooler.supabase.com';   // one host for many projects: only the user says which

  test.each([
    `postgresql://postgres.${CLOSED}@${POOLER}:6543/postgres`,
    `host=${POOLER} user=postgres.${CLOSED} dbname=postgres`,
  ])('the closed project behind a shared host is out of date, with that host typed: %s', (dsn) => {
    const said = python('prod', { DATABASE_URL: dsn }, POOLER);
    expect(said).toMatch(/this env file is out of date/);
    expect(said).not.toMatch(/OPENS/);
  });
  test('a test database under the name prod is refused in either address, with its host typed', () => {
    expect(python('prod', { DATABASE_URL: `host=${POOLER} user=postgres.${STAGING}` }, POOLER)).toMatch(/REFUSED: you named prod, but the env file has the staging database/);
    expect(python('prod', { SUPABASE_URL: rest(SANDBOX), DATABASE_URL: `postgresql://postgres@${HOST}/postgres` }, HOST)).toMatch(/REFUSED: you named prod, but the env file has the sandbox database/);
  });
  test('an env file that names two databases is refused, whichever of the two is meant', () => {
    const settings = { SUPABASE_URL: rest(SANDBOX), DATABASE_URL: `postgresql://postgres@db.${STAGING}.supabase.co/postgres` };
    for (const name of ['sandbox', 'staging']) expect(python(name, settings)).toMatch(/REFUSED: [\s\S]*the sandbox database and the staging database/);
  });
  test('prod: part of the host is not enough', () => {
    expect(python('prod', { DATABASE_URL: `postgresql://postgres@${HOST}/postgres` }, 'example.invalid')).toMatch(/REFUSED: you typed example\.invalid, the env file has db\.example\.invalid/);
  });
  test('prod: the port may be typed too, and has to be the right one', () => {
    const settings = { DATABASE_URL: `postgresql://postgres@${HOST}:6000/postgres` };
    expect(python('prod', settings, `${HOST.toUpperCase()}:6000`)).toMatch(`OPENS ${HOST}`);
    expect(python('prod', settings, `${HOST}:5432`)).toMatch(/REFUSED: you typed db\.example\.invalid:5432, the env file has db\.example\.invalid:6000/);
  });
  test('prod: this computer only when the env file says production', () => {
    const settings = { DATABASE_URL: 'postgresql://postgres@127.0.0.1:5432/postgres' };
    expect(python('prod', settings, '127.0.0.1')).toMatch('OPENS 127.0.0.1');
    for (const NODE_ENV of ['test', '']) expect(python('prod', { ...settings, NODE_ENV }, '127.0.0.1')).toMatch(/REFUSED: you named prod, but DATABASE_URL is this computer's database/);
  });
  test.each([
    [{}, /REFUSED: prod needs DATABASE_URL/],
    [{ DATABASE_URL: 'dbname=postgres' }, /REFUSED: DATABASE_URL names no host/],
    [{ DATABASE_URL: `postgresql://inner%zz@${HOST}/postgres` }, /REFUSED: DATABASE_URL cannot be read as an address/],
  ])('prod: nothing to tell by is refused: %p', (settings, why) => {
    const said = python('prod', { SUPABASE_URL: `https://${HOST}`, ...settings }, HOST);
    expect(said).toMatch(why);
    expect(said).not.toMatch(/OPENS|inner/);
  });
});

describe('no script in use knows prod by an address', () => {
  test.each([...JS, ...PY].map((s) => [s.file]))('%s', (file) => {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const ref of [SANDBOX, STAGING, CLOSED]) expect(text).not.toContain(ref);
  });
  test('the Python helper and the JavaScript one name the same projects', () => {
    const py = fs.readFileSync(path.join(ROOT, 'scripts/lib/target_database.py'), 'utf8');
    for (const ref of [SANDBOX, STAGING, CLOSED]) expect(py).toContain(ref);
  });
});
