/**
 * Which databases the test tools may touch: this computer's, the sandbox's, staging's. Every other address counts as
 * the real one.
 *
 * The tools used to know production by its project name and refuse only that name. Real data served from any other
 * address was then just a name nobody knew, and every check answered "go on". So the list is now what is allowed.
 */
const { testDatabase, TEST_PROJECTS } = require('../../bot/shared/config/known-test-databases');

const TEST = { NODE_ENV: 'test' };
const SANDBOX = 'olvritwoqujtjvwfulbh';
const STAGING = 'rpqkekcfvumypldbejhp';
const PRODUCTION_PROJECT = 'ihzciabopbttygxxgrkm';
const POOLER = 'aws-0-ap-southeast-1.pooler.supabase.com:6543';

describe('testDatabase names the test database behind an address', () => {
  test.each([
    ['http://127.0.0.1:54321', 'local'],
    ['http://localhost', 'local'],
    ['http://LOCALHOST:54321', 'local'],
    ['http://[::1]:54321/', 'local'],
    ['postgresql://e2e@127.0.0.1:54329/run_1', 'local'],
    [`https://${SANDBOX}.supabase.co`, 'sandbox'],
    [`https://${SANDBOX}.supabase.co/rest/v1/`, 'sandbox'],
    [`  https://${SANDBOX}.supabase.co\n`, 'sandbox'],
    [`postgres://u@db.${SANDBOX}.supabase.co:5432/postgres`, 'sandbox'],
    [`postgresql://postgres.${SANDBOX}@${POOLER}/postgres`, 'sandbox'],
    [`https://${STAGING}.supabase.co`, 'staging'],
  ])('%s', (address, name) => {
    expect(testDatabase(address, TEST)).toBe(name);
  });

  test('the two projects are the ones the database tooling calls sandbox and staging', () => {
    const fs = require('fs');
    const path = require('path');
    const py = fs.readFileSync(path.resolve(__dirname, '../../.claude/qa/shared/niete_training_db.py'), 'utf8');
    const refs = /ENV_REFS = \{(.*)\}/.exec(py)[1];
    expect(refs).toContain(`"sandbox": "${TEST_PROJECTS.sandbox}"`);
    expect(refs).toContain(`"staging": "${TEST_PROJECTS.staging}"`);
    expect(Object.keys(TEST_PROJECTS).sort()).toEqual(['sandbox', 'staging']);
  });
});

describe('anything else is the real one', () => {
  test.each([
    ['an address nobody listed', 'https://db.example.org'],
    ['the same with a port and a path', 'https://data.example.org:8443/api'],
    ['an address on a private network', 'http://10.0.0.5:8000'],
    ['a bare public number', 'http://192.0.2.7'],
    ['the NIETE production project', `https://${PRODUCTION_PROJECT}.supabase.co`],
    ['its read copy', `https://${PRODUCTION_PROJECT}-rr-ap-south-1-abcde.supabase.co`],
    ['another Supabase project', 'https://jlpenspfdcwxkopaidys.supabase.co'],
    ['another project behind the same pooler', `postgresql://postgres.${PRODUCTION_PROJECT}@${POOLER}/postgres`],
    ['a name that only begins like a test project', `https://${SANDBOX}.supabase.co.example.org`],
    ['a test project named in the path', `https://db.example.org/${SANDBOX}.supabase.co`],
    ['a test project named in the query', `https://db.example.org/?u=https://${SANDBOX}.supabase.co`],
    ['a test project as the user name of another address', `https://${SANDBOX}.supabase.co@db.example.org`],
    ['a test project as the pooler user of another address', `postgresql://postgres.${SANDBOX}@db.example.org/postgres`],
    ['a name that only begins with localhost', 'http://localhost.example.org'],
    ['a name that only ends with localhost', 'http://notlocalhost'],
    ['a project name with no address around it', SANDBOX],
    ['a word', 'sandbox'],
    ['empty', ''],
    ['blank', '   '],
    ['missing', undefined],
    ['null', null],
  ])('%s', (_label, address) => {
    expect(testDatabase(address, TEST)).toBeNull();
  });
});

describe('this computer counts only where the process is not production', () => {
  // A server may reach its own database at 127.0.0.1. There, that address is the real one.
  test.each(['production', ' Production '])('NODE_ENV %j: a local address is not a test database', (NODE_ENV) => {
    expect(testDatabase('http://127.0.0.1:8000', { NODE_ENV })).toBeNull();
    expect(testDatabase('postgresql://u@localhost/niete', { NODE_ENV })).toBeNull();
  });
  test.each([undefined, '', 'test', 'development', 'staging'])('NODE_ENV %j: it is', (NODE_ENV) => {
    expect(testDatabase('http://127.0.0.1:54321', { NODE_ENV })).toBe('local');
  });
  test('the sandbox and staging projects are test databases whatever NODE_ENV says', () => {
    expect(testDatabase(`https://${SANDBOX}.supabase.co`, { NODE_ENV: 'production' })).toBe('sandbox');
    expect(testDatabase(`https://${STAGING}.supabase.co`, { NODE_ENV: 'production' })).toBe('staging');
  });
  test('without an environment handed in it reads the process\'s own', () => {
    const was = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      expect(testDatabase('http://127.0.0.1:54321')).toBeNull();
      process.env.NODE_ENV = 'test';
      expect(testDatabase('http://127.0.0.1:54321')).toBe('local');
    } finally { process.env.NODE_ENV = was; }
  });
});
