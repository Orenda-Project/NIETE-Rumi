'use strict';
/**
 * The databases a test tool may touch: this computer's, the sandbox's, staging's. Every other address holds real
 * people's data.
 *
 * WHY THE LIST IS WHAT IS ALLOWED. A list of what is forbidden is only right while production stays where it is: at a
 * new address it is a name nobody listed, and a check that knows the old one says "go on". Here an unknown address is
 * refused, so a move can stop a test tool but never let it through. Nothing has to be added here for a move.
 *
 * THIS COMPUTER counts only in a process that is not production (NODE_ENV): a server may reach its own database at
 * 127.0.0.1, and there that address is the real one. The local stack runs with NODE_ENV=test.
 *
 * Used by: services/e2e-cassette.js (the recorder is off on real data), bot/scripts/e2e/* and .claude/qa (the test
 * tools), scripts/child-test/seed-sandbox.js, scripts/lib/certificate-issuing-env.js (real data there means real
 * certificates), scripts/lib/target-database.js (the operator scripts). Tested by tests/config/known-test-databases.test.js
 * and tests/e2e-mock/test-tools-refuse-real-databases.test.js.
 * No dependencies: a scenario helper loads it from its own checkout.
 */

/** The same two projects as ENV_REFS in .claude/qa/shared/niete_training_db.py (a test holds them together). */
const TEST_PROJECTS = Object.freeze({
  sandbox: 'olvritwoqujtjvwfulbh',
  staging: 'rpqkekcfvumypldbejhp',
});
const THIS_COMPUTER = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** The Supabase project an address belongs to: its REST address, its direct database address, or the shared pooler. */
function projectOf(url) {
  const own = /^(?:db\.)?([a-z0-9]+)\.supabase\.co$/.exec(url.hostname);
  if (own) return own[1];
  if (!url.hostname.endsWith('.pooler.supabase.com')) return null;
  const user = /^[^.]+\.([a-z0-9]+)$/.exec(url.username);
  return user ? user[1] : null;
}

/**
 * @param {string|null|undefined} address SUPABASE_URL or a postgres:// address
 * @param {{NODE_ENV?: string}} [env] the process's environment
 * @returns {'local'|'sandbox'|'staging'|null} null: not a test database, or no address to tell by
 */
function testDatabase(address, env = process.env) {
  let url;
  try { url = new URL(String(address || '').trim()); } catch (_) { return null; }
  if (THIS_COMPUTER.has(url.hostname.toLowerCase())) {
    return String(env.NODE_ENV || '').trim().toLowerCase() === 'production' ? null : 'local';
  }
  const project = projectOf(url);
  return Object.keys(TEST_PROJECTS).find((name) => TEST_PROJECTS[name] === project) || null;
}

const REFUSAL = 'refusing: SUPABASE_URL is not a test database (this computer, sandbox or staging)';

/** For a command-line tool: one line on stderr and exit 3, unless SUPABASE_URL is a test database. Never prints the address. */
function stopUnlessTestDatabase(tool) {
  if (testDatabase(process.env.SUPABASE_URL)) return;
  console.error(`${tool}: ${REFUSAL}`);
  process.exit(3);
}

module.exports = { testDatabase, stopUnlessTestDatabase, TEST_PROJECTS, REFUSAL };
