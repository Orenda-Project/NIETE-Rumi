'use strict';
/**
 * Queue #444 (bd-edo026) — the skill-focus build must leave every live prompt byte-identical for everyone else.
 *
 * The golden below was recorded from the sandbox code BEFORE any focus code existed
 * (GOLDEN_WRITE=1 node tests/run.js tests/teacher-development/focus-isolation.test.js). It hashes the narrative prompt
 * (v6 DC and V3 shapes, en + ur) and the debrief-guide prompt (ur, en; sw is not deterministic and NIETE never uses it) the live path builds today. If a later
 * change edits any existing prompt text, this fails; a new focus prompt lives in its own file and never touches them.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

jest.mock('../../bot/shared/config/supabase', () => ({
  from: jest.fn(() => {
    const b = { select: () => b, eq: () => b, neq: () => b, in: () => b, then: (r) => r({ data: [], count: 0, error: null }) };
    return b;
  }),
}));
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn(), logEvent: jest.fn() }));
jest.mock('jsonrepair', () => ({ jsonrepair: (s) => s }), { virtual: true });
jest.mock('dotenv', () => ({ config: () => ({}) }), { virtual: true });

const fw = require('../../bot/shared/services/coaching/frameworks/fico17-v6-framework');
const v6 = require('../../bot/shared/services/coaching/frameworks/fico17-v6');
const { buildPrompt } = require('../../bot/shared/services/coaching/report-v2/narrative.service');
const { resolveTarget } = require('../../bot/shared/services/coaching/target-resolver');
const { buildGuidePrompt } = require('../../bot/shared/services/observe/observe-debrief-guide');
const { TRANSCRIPT, reviewedV6 } = require('../fixtures/fico17-v6-reviewed');

const GOLDEN = path.join(__dirname, 'fixtures', 'focus-isolation.golden.json');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function dc11Analysis() {
  const lv = {};
  for (const c of v6.DC_CODES) lv[c] = { result: c === 'C1' ? 2 : 3, because: `because ${c}`, evidence: [{ time: '00:15', quote: 'Five.' }] };
  const a = fw.dc11Variant().computeScores({ levels: lv, topic: 'Halves', subject: 'maths' }, false);
  return { ...a, framework: 'fico17_v6' };
}

function current() {
  const dc = dc11Analysis();
  const rv = reviewedV6();
  const out = {};
  for (const language of ['en', 'ur']) {
    out[`narrative.dc11.${language}`] = sha(buildPrompt(dc, { transcript: TRANSCRIPT, language, teacherName: 'Rabia', target: resolveTarget(dc) }));
    out[`narrative.v6.${language}`] = sha(buildPrompt(rv, { transcript: TRANSCRIPT, language, teacherName: 'Rabia', target: resolveTarget(rv) }));
  }
  for (const language of ['en', 'ur']) {
    out[`guide.v6.${language}`] = sha(buildGuidePrompt(rv, { language }));
    out[`guide.v6.prev.${language}`] = sha(buildGuidePrompt(rv, { language, previousFocus: { title: 'Questions', try_this_tomorrow: 'Wait', attempt: 2, status: 'partial' } }));
  }
  return out;
}

describe('every live prompt is byte-identical to the pre-focus golden', () => {
  test('narrative and debrief-guide prompts', () => {
    const now = current();
    if (process.env.GOLDEN_WRITE === '1') { fs.writeFileSync(GOLDEN, `${JSON.stringify(now, null, 1)}\n`); return; }
    const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
    expect(now).toEqual(golden);
    expect(Object.keys(golden).length).toBe(8);
  });
});
