#!/usr/bin/env node
/**
 * lane-term-base.js — the CHILD_TEST_TERM_SET_BASE under which the run's quarter reads card set A (bd-kbo9h0.36).
 *
 * Card sets alternate by quarter (shared/services/child-test/draw/term-set.js). The mock lane's scorer answers are
 * Form A's and are found by the whole request, the card's items included, so the lane pins every quarter to A.
 * local-stack.sh writes the answer into the bot's settings; the child-test driver reads the same base.
 *
 *   node bot/scripts/e2e/lane-term-base.js   → A or B
 */
'use strict';
const { termSet } = require('../../shared/services/child-test/draw/term-set.js');
const { cycleFor } = require('../../shared/services/child-test/draw/cycle.js');

function laneTermBase(now = new Date()) {
  const keep = process.env.CHILD_TEST_TERM_SET_BASE;
  delete process.env.CHILD_TEST_TERM_SET_BASE;
  try { return termSet(cycleFor(now)) === 'A' ? 'A' : 'B'; } finally { if (keep !== undefined) process.env.CHILD_TEST_TERM_SET_BASE = keep; }
}

if (require.main === module) process.stdout.write(laneTermBase() + '\n');
module.exports = { laneTermBase };
