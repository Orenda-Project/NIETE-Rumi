'use strict';
/**
 * bd-ss99is round 2 (queue #459, operator 10 Dec: "6% is too high ... it should be less than 0.1%") — the v6 validator
 * SALVAGES a bad evidence time instead of rejecting the whole read.
 *
 * Evidence, NIETE prod 3-10 Dec: 53 reads failed validate(); every one of them for an evidence TIME ("time 59:59 outside
 * the lesson" 37, an unparseable time such as "13:xx" / "00:??" / "none" 15, both 1), never for a level, a missing
 * indicator or a drifted shape. One bad time among ~25 evidence items threw away a valid read and its 11 levels.
 *
 * The rule (levels are never touched; indicator rules are the operator's):
 *   an evidence item whose time is unparseable or outside the lesson is looked up by its QUOTE:
 *     found in the transcript  -> the item keeps its quote, its time becomes the time of the line that has it (repaired)
 *     not found                -> the item is dropped, as an unverified quote already is (dropped)
 *   a read still fails only for what cannot be salvaged: levels missing, a level that is not 1-4/NA/IE, a drifted six.
 *   a read with no bad time is byte-for-byte what it was (repaired 0).
 */

jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logEvent: jest.fn() }));
let mockReplies = [];
let mockCalls = 0;
jest.mock('../../bot/shared/services/gpt5-mini.service', () => ({
  analyzePedagogy: jest.fn(async () => {
    const r = mockReplies[Math.min(mockCalls++, mockReplies.length - 1)];
    return { analysis: JSON.parse(JSON.stringify(r)), usage: { cost: 0.01 } };
  }),
}));

const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
const shadow = require('../../bot/shared/services/coaching/frameworks/fico17-v6/shadow');

const TRANSCRIPT = [
  '[00:10] Teacher (ur): Ali, what is half of ten?',
  '[00:15] Student (ur): Five.',
  '[05:00] Teacher (ur): Good. Tell your partner why.',
  '[05:10] Student (ur): Because two fives make ten.',
  '[20:00] Student (ur): I agree.',
  '[30:00] Student (ur): Done.',
].join('\n');

const reply = (evidenceFor = {}) => {
  const levels = {};
  for (const c of v6.DC_CODES) levels[c] = { result: 3, because: 'seen', evidence: [{ time: '00:15', quote: 'Five.' }] };
  for (const [c, ev] of Object.entries(evidenceFor)) levels[c].evidence = ev;
  return { levels, combined_evidence: Object.fromEntries(['C3', 'C5', 'C7', 'D3', 'D4'].map((c) => [c, { result: null, items: [] }])) };
};
// The 11-only scorer (a self-recording) never gets an evidence part: the model is not asked for one.
const reply11 = (ev) => { const r = reply(ev); delete r.combined_evidence; return r; };
const json = (x) => JSON.parse(JSON.stringify(x));

describe('validate(): a bad evidence time is repaired from the quote, or the item is dropped', () => {
  test.each([
    ['outside the lesson', '59:59'],
    ['unparseable', '13:xx'],
    ['unparseable placeholder', '00:??'],
    ['not a time', 'none'],
    ['h:mm:ss', '00:06:44'],
  ])('%s (%s), quote in the transcript: ok, time becomes the quote\'s own line', (_n, bad) => {
    const a = reply({ C4: [{ time: bad, quote: 'Because two fives make ten.' }] });
    const res = fw.validate(a, TRANSCRIPT);
    expect(res.errors).toEqual([]);
    expect(res.ok).toBe(true);
    expect(res.repaired).toBe(1);
    expect(a.levels.C4.evidence).toEqual([{ time: '05:10', quote: 'Because two fives make ten.' }]);
    expect(a.levels.C4.result).toBe(3); // the level is never touched
  });

  test('quote not in the transcript: the item is dropped, the read stands, the level is kept with a warning', () => {
    const a = reply({ F3: [{ time: '59:59', quote: 'words nobody said' }] });
    const res = fw.validate(a, TRANSCRIPT);
    expect(res.ok).toBe(true);
    expect(res.repaired).toBe(0);
    expect(res.dropped).toBe(1);
    expect(a.levels.F3.evidence).toEqual([]);
    expect(a.levels.F3.result).toBe(3);
    expect(res.warnings.join(' ')).toMatch(/F3: level 3 with no evidence left/);
  });

  test('a null item and a missing time are salvaged the same way, never thrown', () => {
    const a = reply({ C1: [null, { quote: 'Five.' }, { time: '00:15', quote: 'Five.' }] });
    const res = fw.validate(a, TRANSCRIPT);
    expect(res.ok).toBe(true);
    expect(a.levels.C1.evidence.map((e) => e.time)).toEqual(['00:15', '00:15']);
  });

  test('several bad times across indicators: all counted, none fail the read', () => {
    const a = reply({
      C4: [{ time: '59:59', quote: 'Five.' }, { time: '13:xx', quote: 'I agree.' }],
      F4: [{ time: 'NA', quote: 'Done.' }],
    });
    const res = fw.validate(a, TRANSCRIPT);
    expect(res.ok).toBe(true);
    expect(res.repaired).toBe(3);
  });

  test('a read with no bad time is exactly what it was: nothing repaired, nothing changed', () => {
    const a = reply();
    const before = json(a);
    const res = fw.validate(a, TRANSCRIPT);
    expect(res.ok).toBe(true);
    expect(res.repaired).toBe(0);
    expect(json(a)).toEqual(before);
  });

  test('what cannot be salvaged still fails: a missing indicator, an invalid level', () => {
    const a = reply();
    delete a.levels.C1;
    a.levels.C2.result = 7;
    const res = fw.validate(a, TRANSCRIPT);
    expect(res.ok).toBe(false);
    expect(res.errors).toEqual(expect.arrayContaining(['C1: missing from levels', 'C2: invalid result 7']));
  });

  test('an unsalvageable error alongside a bad time: fails on the former only', () => {
    const a = reply({ C4: [{ time: '59:59', quote: 'Five.' }] });
    delete a.levels.C1;
    const res = fw.validate(a, TRANSCRIPT);
    expect(res.errors).toEqual(['C1: missing from levels']);
  });

  test("the 11-only validator (what a self-recording uses) passes the repair count through", () => {
    const dc = fw.dc11Variant();
    const a = reply11({ C4: [{ time: '59:59', quote: 'Five.' }] });
    const res = dc.validate(a, TRANSCRIPT);
    expect(res.ok).toBe(true);
    expect(res.repaired).toBe(1);
  });
});

describe('scoreV6: a read with bad evidence times is ok, stored with the repair count, and not asked for again', () => {
  test('ok blob, time_repaired recorded, one model call', async () => {
    mockCalls = 0;
    mockReplies = [reply11({ C4: [{ time: '59:59', quote: 'Five.' }], F4: [{ time: '13:xx', quote: 'Done.' }] })];
    const blob = await shadow.scoreV6(TRANSCRIPT, { coachingSessionId: 's1', duration: 1900 }, undefined, fw.dc11Variant());
    expect(blob.status).toBe('ok');
    expect(blob.time_repaired).toBe(2);
    expect(mockCalls).toBe(1);
  });

  test('a clean read carries no time_repaired key (the stored blob is unchanged)', async () => {
    mockCalls = 0;
    mockReplies = [reply11()];
    const blob = await shadow.scoreV6(TRANSCRIPT, { coachingSessionId: 's2', duration: 1900 }, undefined, fw.dc11Variant());
    expect(blob.status).toBe('ok');
    expect(blob).not.toHaveProperty('time_repaired');
  });

  test('an unsalvageable reply is still invalid (and the round-1 retry then applies)', async () => {
    mockCalls = 0;
    const bad = reply11();
    delete bad.levels.C1;
    mockReplies = [bad];
    const blob = await shadow.scoreV6(TRANSCRIPT, { coachingSessionId: 's3', duration: 1900 }, undefined, fw.dc11Variant());
    expect(blob.status).toBe('invalid');
  });
});
