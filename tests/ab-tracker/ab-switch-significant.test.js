'use strict';
/**
 * bd-9nb6s0.24: the switch step runs under a correlation id and logs each test it moved to the winner, and each it
 * held for a person (with why), so a move in niete-logs traces back to one cron run.
 */
const mockLogToFile = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLogToFile(...a) }));

const { getCurrentCorrelationId } = require('../../bot/shared/utils/structured-logger');
const { flip } = require('../../bot/shared/services/ab-tracker/ab-ledger.service');

const db = (result) => ({ rpc: jest.fn(async () => result) });

describe('ab-ledger flip: correlation and per-test lines', () => {
  let seen;
  beforeEach(() => {
    seen = [];
    mockLogToFile.mockReset();
    mockLogToFile.mockImplementation((msg, data, level) => seen.push({ msg, data, level, cid: getCurrentCorrelationId() }));
  });

  it('logs one line per moved test and per held test, all under one correlation id', async () => {
    const data = {
      flipped: 1, pending: 2, auto: true,
      flipped_tests: [{ test_id: 'ict-a', winner: 'b', call: 'roll_out' }],
      held: [{ test_id: 'ict-b', call: 'guard_failed', why: 'not_significant' },
        { test_id: 'ict-c', call: 'roll_out', why: 'bandit' }],
    };
    const out = await flip({ writer: () => db({ data, error: null }) });
    expect(out).toMatchObject({ outcome: 'switched', flipped: 1, pending: 2, auto: true });

    const moved = seen.filter((l) => /moved to the winner/.test(l.msg));
    expect(moved).toHaveLength(1);
    expect(moved[0].data).toMatchObject({ testId: 'ict-a', winner: 'b', call: 'roll_out' });
    const held = seen.filter((l) => /held for a person/.test(l.msg));
    expect(held.map((l) => [l.data.testId, l.data.why])).toEqual([['ict-b', 'not_significant'], ['ict-c', 'bandit']]);

    const cids = new Set(seen.map((l) => l.cid));
    expect(cids.size).toBe(1);
    expect([...cids][0]).toEqual(expect.any(String));
    expect(getCurrentCorrelationId()).toBeUndefined();
  });

  it('a database still on V1.10.13 (no lists) logs nothing per test and still answers switched', async () => {
    const out = await flip({ writer: () => db({ data: { flipped: 0, pending: 1, auto: false }, error: null }) });
    expect(out).toEqual({ outcome: 'switched', flipped: 0, pending: 1, auto: false });
    expect(seen.filter((l) => /moved to the winner|held for a person/.test(l.msg))).toHaveLength(0);
  });

  it('a failure is logged under a correlation id too, and never throws', async () => {
    const out = await flip({ writer: () => { throw new Error('no client'); } });
    expect(out).toEqual({ outcome: 'failed', error: 'no client' });
    expect(seen[0].cid).toEqual(expect.any(String));
  });
});

describe('ab-ledger flip: owner notice (bd-9nb6s0.24, operator decision 1 Dec)', () => {
  const { ownerNotice } = require('../../bot/shared/services/ab-tracker/ab-ledger.service');
  const UNDO = 'the undo statement';

  it('a move names the test, what moved, why and how to undo, addressed to the card owner', () => {
    const n = ownerNotice({ test_id: 'ict-a', owner: 'NIETE content', winner: 'a', call: 'b_worse',
      switch_key: 'key-of-ict-a', undo_sql: UNDO }, 'moved');
    expect(n.owner).toBe('NIETE content');
    expect(n.text).toMatch(/ict-a/);
    expect(n.text).toMatch(/everyone now gets arm a/i);
    expect(n.text).toMatch(/b was worse/i);
    expect(n.text).toMatch(/to undo/i);
    expect(n.text).toContain(UNDO);
  });

  it('a dry run says it would have switched and that nobody moved', () => {
    const n = ownerNotice({ test_id: 'ict-b', owner: 'x', winner: 'b', call: 'roll_out', why: 'auto_off', would_switch: true }, 'held');
    expect(n.text).toMatch(/would have switched/i);
    expect(n.text).toMatch(/nobody moved/i);
  });

  it('flip logs one owner notice per moved test and per dry-run hold; plain holds get none', async () => {
    const seen = [];
    mockLogToFile.mockReset();
    mockLogToFile.mockImplementation((msg, data) => seen.push({ msg, data }));
    const data = { flipped: 1, pending: 2, auto: false,
      flipped_tests: [{ test_id: 'ict-a', owner: 'o', winner: 'b', call: 'roll_out', switch_key: 'k', undo_sql: UNDO }],
      held: [{ test_id: 'ict-b', owner: 'o', winner: 'b', call: 'roll_out', why: 'auto_off', would_switch: true },
        { test_id: 'ict-c', owner: 'o', winner: 'a', call: 'no_difference', why: 'auto_off', would_switch: false }] };
    await flip({ writer: () => db({ data, error: null }) });
    const notes = seen.filter((l) => /owner notice/.test(l.msg));
    expect(notes.map((l) => l.data.testId)).toEqual(['ict-a', 'ict-b']);
    expect(notes[0].data).toMatchObject({ owner: 'o', kind: 'moved' });
    expect(notes[1].data).toMatchObject({ kind: 'would_have_switched' });
  });
});
