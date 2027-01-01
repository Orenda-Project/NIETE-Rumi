/**
 * Mock lane: every child-test card the lane draws is Form A, whatever quarter the run falls in (bd-kbo9h0.36).
 *
 * The card set alternates by quarter (draw/term-set.js: A in ICT-2026-Q4, B in ICT-2027-Q1, …). The lane's recorded and
 * hand-written scorer answers are keyed on the whole request, the card's passage and items included, and they are Form
 * A's. On 1 Jan 2027 the lane's draws turned to Form B and 63 scorer requests found no answer. local-stack.sh now sets
 * CHILD_TEST_TERM_SET_BASE, from lane-term-base.js, to the base under which the run's quarter reads A.
 *
 * Red-first: fails without lane-term-base.js, and without local-stack.sh writing its answer into the bot's settings.
 */
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(REPO, 'bot', 'scripts', 'e2e', 'lane-term-base.js');
const term = require('../../bot/shared/services/child-test/draw/term-set.js');
const { cycleFor } = require('../../bot/shared/services/child-test/draw/cycle.js');

describe('mock lane child-test card set', () => {
  const keep = process.env.CHILD_TEST_TERM_SET_BASE;
  afterEach(() => { if (keep === undefined) delete process.env.CHILD_TEST_TERM_SET_BASE; else process.env.CHILD_TEST_TERM_SET_BASE = keep; });

  it.each([
    ['2026-11-15T06:00:00Z'],   // ICT-2026-Q4: A by default
    ['2027-01-01T06:00:00Z'],   // ICT-2027-Q1: B by default
    ['2027-05-20T06:00:00Z'],   // ICT-2027-Q2: A by default
    ['2027-08-01T06:00:00Z'],   // ICT-2027-Q3: B by default
  ])('the base chosen for %s makes that quarter read Form A', (iso) => {
    const { laneTermBase } = require(SCRIPT);
    const now = new Date(iso);
    process.env.CHILD_TEST_TERM_SET_BASE = laneTermBase(now);
    expect(term.termSet(cycleFor(now))).toBe('A');
  });

  it('local-stack.sh writes it into the bot\'s settings', () => {
    const sh = fs.readFileSync(path.join(REPO, 'bot', 'scripts', 'e2e', 'local-stack.sh'), 'utf8');
    expect(sh).toMatch(/CHILD_TEST_TERM_SET_BASE=.*lane-term-base\.js/);
  });
});
