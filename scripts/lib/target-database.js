'use strict';
/**
 * Which database an operator script is about to touch, settled before anything connects.
 *
 * sandbox and staging are told by their address. prod is not: its address is in no file of this repo, which is public,
 * and a check that knows one address is wrong the day it changes. So the operator types the host they mean
 * (--confirm-host) and it has to be the host in the env file. Refused whatever is typed: an env file with the closed
 * address, and a test database under the name prod.
 *
 * For every script that takes --env or --target: call it after the env file is loaded and before the first client, and
 * print the host it returns. scripts/lib/target_database.py is the same check for the scripts that open Postgres
 * directly. Tested by tests/scripts/operator-scripts-target.test.js, which starts each of them.
 */
const { testDatabase, TEST_PROJECTS } = require('../../bot/shared/config/known-test-databases');

/** The names an operator can give, and the env file each reads when none is given. */
const ENV_FILES = Object.freeze({ sandbox: '.env.sandbox', staging: '.env.stage', prod: '.env.prod' });

/** Closed: a write there reports success and changes nothing for anyone. */
const CLOSED_PROJECT = 'ihzciabopbttygxxgrkm';

const DATABASES = { local: "this computer's database", sandbox: 'the sandbox database', staging: 'the staging database' };

/** The Supabase project a service key was made for; null when the key does not say. */
function projectOfKey(key) {
  try { return JSON.parse(Buffer.from(String(key).split('.')[1], 'base64url').toString('utf8')).ref || null; } catch (_) { return null; }
}

/**
 * @param {string} env what the operator called it: sandbox, staging or prod
 * @param {{SUPABASE_URL?: string, SUPABASE_SERVICE_ROLE_KEY?: string, NODE_ENV?: string}} settings the env file, loaded
 * @param {string|null} [confirmHost] what the operator typed after --confirm-host; only prod needs it
 * @returns {string} the host. Throws REFUSED when it is not the database the operator named; the message never repeats
 *   the key, or anything of the address but its host.
 */
function targetDatabase(env, settings, confirmHost) {
  const refuse = (why) => { throw new Error(`REFUSED: ${why}. Nothing was read or written.`); };
  if (!Object.keys(ENV_FILES).includes(env)) refuse(`"${env}" is not sandbox, staging or prod`);
  let url;
  try { url = new URL(String(settings.SUPABASE_URL || '').trim()); } catch (_) { refuse('SUPABASE_URL is missing or is not an address'); }
  if (url.href.includes(CLOSED_PROJECT)) refuse('this env file is out of date: the database at its SUPABASE_URL is closed. Get the current file');

  const found = testDatabase(url.href, settings);
  const wrong = env === 'prod' ? found : found !== env;
  if (wrong) refuse(`you named ${env}, but SUPABASE_URL is ${DATABASES[found] || url.host}`);

  const keyProject = projectOfKey(settings.SUPABASE_SERVICE_ROLE_KEY);
  const keyFor = Object.keys(TEST_PROJECTS).find((name) => TEST_PROJECTS[name] === keyProject);
  if (env === 'prod' ? keyFor : keyProject && keyFor !== env) refuse(`you named ${env}, but the service key is for ${DATABASES[keyFor] || 'another project'}`);

  if (env === 'prod') {
    const typed = String(confirmHost || '').trim().toLowerCase();
    if (!typed) refuse(`for prod, type the host you mean as well: --confirm-host <host>. The env file has ${url.host}`);
    if (typed !== url.host && typed !== url.hostname) refuse(`you typed ${typed}, the env file has ${url.host}`);
  }
  return url.host;
}

module.exports = { targetDatabase, ENV_FILES };
