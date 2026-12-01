/**
 * bd-zrdvmi.77.3.4 — the served plan as plain text for the chat's lesson block.
 *
 * Real case (staging phone check 29 Nov): G5 Maths ch3 day 1 opened in the app; asked "what is the opening question
 * about?", the bot said "recalling multiplication facts". The plan's opening is Bunty's 10,000 balloons at Rs. 4, p.43.
 * The fixture is that day's authored v9 HTML (styles, fonts and drawings removed; toK5Script reads it identically).
 */
const fs = require('fs');
const path = require('path');
const { createPlanText, renderScript, clipLines } = require('../../shared/services/lp-context-plan-text');

const HTML = fs.readFileSync(path.join(__dirname, '../fixtures/lp-context/g5_ch3_Maths_seg1.v9.html'), 'utf8');
const ENTRY = { lesson_id: 'g5_ch3_Maths_seg1', version_stamp: 'ch37_2Oct', content_hash: 'b5f6bf584244' };
const V9_DIGEST = { meta: { source: 'v9_html', topic: 'Multiply 5-digit by 1-digit' }, goal: 'Multiply each place.', iDo: { keyFact: 'Zeros hold empty places.' } };

function deps(over = {}) {
  const calls = { resolve: [], read: [], log: [] };
  return {
    calls,
    d: {
      resolveSlideScript: async (key) => { calls.resolve.push(key); return over.src === undefined ? { slideScript: V9_DIGEST, verified: 'v9_html', sourceUrl: 'lp/v9/html/grade_5_math_ch3_seg1/b5f6bf584244.html' } : over.src; },
      readHtml: async (key) => { calls.read.push(key); if (over.readErr) throw over.readErr; return HTML; },
      log: (msg) => calls.log.push(msg),
    },
  };
}

describe('planTextFor — the exact served version, read in full', () => {
  test('a v9 day is read from its own HTML: the opening, the book page and the steps are in the text', async () => {
    const { d, calls } = deps();
    const text = await createPlanText(d).planTextFor(ENTRY, { maxChars: 2400 });
    expect(calls.resolve).toEqual([{ lessonId: 'g5_ch3_Maths_seg1', versionStamp: 'ch37_2Oct', contentHash: 'b5f6bf584244' }]);
    expect(calls.read).toEqual(['lp/v9/html/grade_5_math_ch3_seg1/b5f6bf584244.html']);
    expect(text).toMatch(/Bunty needs 10,000 balloons/);
    expect(text).toMatch(/Rs\. 4/);
    expect(text).toMatch(/p\.43/);
    expect(text).toMatch(/Learning goal: When multiplying a number such as 10,000/);
    expect(text).toMatch(/^Opening \(6 min\):/m);
    expect(text).toMatch(/^I Do \(8 min\):/m);
    expect(text.length).toBeLessThanOrEqual(2400);
  });

  test('a v8 stored script is the full plan and is used as stored (no download)', async () => {
    const v8 = {
      goal: 'Say the matching word for each picture clue.',
      iDo: { minutes: 6, steps: [{ n: 1, action: "Point to Pinky's name badge on p.2.", say: "Listen first: 'name'." }] },
      youDo: { problems: [{ n: 1, prompt: 'Which word matches the cupcake?', answer: 'age' }] },
    };
    const { d, calls } = deps({ src: { slideScript: v8, verified: 'backfill:link', sourceUrl: 'lp/x.pdf' } });
    const text = await createPlanText(d).planTextFor(ENTRY, { maxChars: 2400 });
    expect(calls.read).toEqual([]);
    expect(text).toContain("1. Point to Pinky's name badge on p.2. — Say: “Listen first: 'name'.”");
    expect(text).toContain('Practice 1: Which word matches the cupcake? (answer: age)');
  });

  test('HTML unreadable → the stored digest still gives the goal and key idea', async () => {
    const { d, calls } = deps({ readErr: new Error('R2 timeout') });
    const text = await createPlanText(d).planTextFor(ENTRY, { maxChars: 2400 });
    expect(text).toContain('Learning goal: Multiply each place.');
    expect(text).toContain('Key idea: Zeros hold empty places.');
    expect(calls.log.length).toBe(1);
  });

  test('no stored plan for that version, or no version at all → null (the move list stays the fallback)', async () => {
    expect(await createPlanText(deps({ src: null }).d).planTextFor(ENTRY, { maxChars: 2400 })).toBeNull();
    const { d, calls } = deps();
    expect(await createPlanText(d).planTextFor({ lesson_id: 'g5_ch3_Maths_seg1' }, { maxChars: 2400 })).toBeNull();
    expect(calls.resolve).toEqual([]); // never "latest for this lesson"
  });

  test('a DB error is soft: null, logged, never thrown', async () => {
    const d = { resolveSlideScript: async () => { throw new Error('boom'); }, readHtml: async () => HTML, log: jest.fn() };
    await expect(createPlanText(d).planTextFor(ENTRY, { maxChars: 2400 })).resolves.toBeNull();
    expect(d.log).toHaveBeenCalled();
  });

  test('a logger that itself throws still ends in null, never a thrown error (it would cost the whole block)', async () => {
    const d = { resolveSlideScript: async () => { throw new Error('boom'); }, readHtml: async () => HTML, log: () => { throw new TypeError('logWarn is not a function'); } };
    await expect(createPlanText(d).planTextFor(ENTRY, { maxChars: 2400 })).resolves.toBeNull();
  });
});

describe('renderScript / clipLines', () => {
  test('a topic alone renders one line (the caller treats that as nothing)', () => {
    expect(renderScript({ meta: { topic: 'X' } })).toEqual(['Topic: X']);
    expect(renderScript(null)).toEqual([]);
  });

  test('clipLines keeps whole lines and marks the cut', () => {
    expect(clipLines(['aaaa', 'bbbb', 'cccc'], 10)).toBe('aaaa\nbbbb\n…');
    expect(clipLines(['abcdefghijkl'], 5)).toBe('abcd…');
    expect(clipLines(['ab', 'cd'], 10)).toBe('ab\ncd');
  });
});
