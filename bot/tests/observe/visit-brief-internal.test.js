/**
 * bd-jphyet (queue #474) — POST /api/internal/observe/brief: the coach app's pre-visit brief, built by the SAME builder
 * as the WhatsApp Flow's BRIEF screen (LeaderSource.buildBrief + buildBriefViewModel), served portal → bot.
 */
const express = require('express');
const http = require('http');

jest.mock('../../shared/config/supabase', () => ({}));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn() }));
const mockBuildBrief = jest.fn();
jest.mock('../../shared/services/observe/assignment/leader-source', () => ({ buildBrief: (...a) => mockBuildBrief(...a) }));
const mockReadFocus = jest.fn();
jest.mock('../../shared/services/observe/observe-brief-focus', () => ({ readBriefFocus: (...a) => mockReadFocus(...a) }));

const LEADER = '11111111-1111-4111-8111-111111111111';

function call(body, key = 'k') {
  process.env.INTERNAL_API_KEY = 'k';
  const app = express();
  app.use('/api/internal/observe', require('../../shared/routes/observe-brief-internal.routes'));
  return new Promise((resolve) => {
    const srv = app.listen(0, () => {
      const data = JSON.stringify(body);
      const req = http.request({ port: srv.address().port, path: '/api/internal/observe/brief', method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'content-length': Buffer.byteLength(data) } }, (res) => {
        let buf = '';
        res.on('data', (c) => { buf += c; });
        res.on('end', () => { srv.close(); resolve({ status: res.statusCode, json: buf ? JSON.parse(buf) : null }); });
      });
      req.end(data);
    });
  });
}

const BRIEF = {
  teacher: { teacher_name: 'Abid', school_name: 'GPS Dhok', preferred_language: 'en', grade: 2, user_id: 'tu1' },
  strengthLabel: 'Student engagement', growthLabel: 'Questioning', trend: [{ pct: 20 }, { pct: 50 }, { pct: 80 }],
  moves: [{ areaKey: 'a', text: 'Watch who answers.' }, { areaKey: 'b', text: 'Ask one why.' }], noData: false,
};

beforeEach(() => { mockBuildBrief.mockReset(); mockReadFocus.mockReset(); });

test('refuses a call without the internal key', async () => {
  const r = await call({ leaderUserId: LEADER, teacherExtId: 't', schoolExtId: 's' }, 'wrong');
  expect(r.status).toBe(401);
  expect(mockBuildBrief).not.toHaveBeenCalled();
});

test('400 when the leader id is not a uuid or the teacher is missing; nothing is built', async () => {
  expect((await call({ leaderUserId: 'x', teacherExtId: 't' })).status).toBe(400);
  expect((await call({ leaderUserId: LEADER })).status).toBe(400);
  expect(mockBuildBrief).not.toHaveBeenCalled();
});

test('an ordinary teacher: the Flow view model, no focus line, never a number', async () => {
  mockBuildBrief.mockResolvedValue(BRIEF);
  mockReadFocus.mockResolvedValue(null);
  const r = await call({ leaderUserId: LEADER, teacherExtId: 't', schoolExtId: 's' });
  expect(r.status).toBe(200);
  expect(mockBuildBrief).toHaveBeenCalledWith(LEADER, 't', 's');
  const b = r.json.brief;
  expect(b.focus_text).toBe('');
  expect(b.strength_text).toMatch(/Student engagement/);
  expect(b.growth_text).toMatch(/Questioning/);
  expect(b.moves).toEqual(['Watch who answers.', 'Ask one why.']);
  expect(b.trend_text).toMatch(/→/);
  expect(b.guidance_text.length).toBeGreaterThan(0);
  expect(JSON.stringify(b)).not.toMatch(/\d+\s?%/);
});

test('the feedback-uptake loop rides through exactly as in the Flow (same builder inputs)', async () => {
  mockBuildBrief.mockResolvedValue({ ...BRIEF, loop: { target_name: 'Wait time', asked: 'Count to five', attempt: 2, last_status: 'unknown', hand_over: false } });
  mockReadFocus.mockResolvedValue(null);
  const r = await call({ leaderUserId: LEADER, teacherExtId: 't', schoolExtId: 's' });
  expect(r.json.brief.growth_text).toMatch(/Wait time/);
  expect(r.json.brief.trend_text).toMatch(/Count to five/);
});

test('a teacher on the TDE focus: the focus line replaces the growth line; the focus object rides along', async () => {
  mockBuildBrief.mockResolvedValue(BRIEF);
  mockReadFocus.mockResolvedValue({ skillName: 'Children Questioning', since: '2026-12-11', source: 'tde', indicator: 'D5' });
  const r = await call({ leaderUserId: LEADER, teacherExtId: 't', schoolExtId: 's' });
  expect(mockReadFocus).toHaveBeenCalledWith(expect.anything(), 'tu1');
  expect(r.json.brief.focus_text).toBe('Working on Children Questioning since 11 Dec');
  expect(r.json.brief.growth_text).toBe('🎯 Working on Children Questioning since 11 Dec');
  expect(r.json.brief.growth_text).not.toMatch(/Questioning\b.*support/i);
  expect(r.json.brief.focus).toEqual({ indicator: 'D5', source: 'tde' });
});

test('buildBrief never throws by contract, but if it does the route answers 500 and no brief', async () => {
  mockBuildBrief.mockRejectedValue(new Error('x'));
  const r = await call({ leaderUserId: LEADER, teacherExtId: 't', schoolExtId: 's' });
  expect(r.status).toBe(500);
  expect(r.json.brief).toBeUndefined();
});
