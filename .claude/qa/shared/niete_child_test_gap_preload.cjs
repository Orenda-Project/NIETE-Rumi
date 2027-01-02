'use strict';
/* niete_child_test_gap_preload.cjs — a --require preload for the mock lane's bot (bd-kbo9h0.31.25, CT55).
 * Started by `local-stack.sh restart bot <run> NODE_OPTIONS=…` (niete_child_test_faults.cjs gapNodeOptions) from the
 * run's source checkout (cwd). Hands bank-v3.js the commit's own item-bank.v3.json with the tasks in E2E_CT_GAP_TASKS
 * (comma list, e.g. ur.nonwords) marked { gap: true }, through bank-v3's own test seam (__setForTest). Only on a test
 * database (bot/shared/config/known-test-databases.js): anywhere else the bank stays as it is. Without E2E_CT_GAP_TASKS it
 * does nothing.
 */
const fs = require('fs');
const path = require('path');

const tasks = String(process.env.E2E_CT_GAP_TASKS || '').split(',').map((s) => s.trim()).filter(Boolean);
const { testDatabase } = require(path.join(__dirname, '..', '..', '..', 'bot', 'shared', 'config', 'known-test-databases'));
if (tasks.length && !testDatabase(process.env.SUPABASE_URL)) {
  process.stderr.write('[e2e] child-test gap bank NOT injected: SUPABASE_URL is not a test database\n');
} else if (tasks.length) {
  const src = process.cwd();
  const { gapBank } = require(path.join(__dirname, 'niete_child_test_faults.cjs'));
  const bank = JSON.parse(fs.readFileSync(path.join(src, 'bot', 'shared', 'data', 'child-test', 'item-bank.v3.json'), 'utf8'));
  require(path.join(src, 'bot', 'shared', 'services', 'child-test', 'conversation', 'bank-v3.js')).__setForTest(gapBank(bank, tasks));
  process.stderr.write('[e2e] child-test gap bank injected: ' + tasks.join(',') + '\n');
}
