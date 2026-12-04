/**
 * bd-s8iuo6 (ICT sheet, Portal Issues row 13, 4 Dec 2026) — a recording queued while a deploy was
 * restarting the worker must not sit at status 'confirmed' for ever.
 *
 * Coach Mubasher's 3 Dec 11:16Z observation (02bcabf7…) was inserted as 'confirmed' and its transcription job
 * went to SQS at 11:16:21, two seconds after the worker was told SIGTERM by a deploy. No worker ever claimed it:
 * 20+ hours later the portal still said "Analysing". Every watchdog status starts at 'transcribing', so nothing
 * sweeps a row that never got that far (portal-coaching.service says so: "no sweep owns that status").
 *
 * Contract under test:
 *   1. a stale 'confirmed' row is classified like a dead 'transcribing' one: retry TRANSCRIPTION
 *   2. a fresh 'confirmed' row is left alone (the job is probably just queued)
 *   3. the sweep selects 'confirmed' rows and re-queues them to the COACH
 *   4. the retry carries a dedupNonce: the first enqueue left a Redis key (1 h) and an SQS FIFO dedup id (5 min) that
 *      would swallow an identical second enqueue, which is how bd-0h9ira's first retry was lost
 */
const { COLUMNS } = require('../quiz/web-quiz/strict-columns');

const HOURS = 3600 * 1000;
const now = Date.now();
const iso = (msAgo) => new Date(now - msAgo).toISOString();

// PostgREST select grammar, the parts this sweep uses: `a, alias:col->key, rel!inner(x, y)`.
function splitTop(sel) {
  const out = []; let depth = 0; let cur = '';
  for (const ch of String(sel)) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function unknownColumn(table, sel) {
  for (const item of splitTop(sel)) {
    const embed = /^(\w+)(?:!\w+)?\((.*)\)$/.exec(item);
    if (embed) {
      const bad = unknownColumn(embed[1], embed[2]);
      if (bad) return bad;
      continue;
    }
    const col = item.replace(/^\w+:/, '').split('->')[0].trim();
    if (col !== '*' && !COLUMNS[table].has(col)) return `${table}.${col}`;
  }
  return null;
}

const mockState = { rows: [], users: {}, updates: [], selects: [], filters: [] };

function mockBuilder(table) {
  const ctx = { table, filters: {}, op: null, payload: null, sel: null };
  const b = {
    select: (s) => { if (ctx.op !== 'update') ctx.sel = s; mockState.selects.push({ table, sel: s }); return b; },
    update: (payload) => { ctx.op = 'update'; ctx.payload = payload; return b; },
    eq: (k, v) => { ctx.filters[k] = v; return b; },
    in: (k, v) => { ctx.filters[`in:${k}`] = v; return b; },
    lt: (k, v) => { ctx.filters[`lt:${k}`] = v; return b; },
    gt: (k, v) => { ctx.filters[`gt:${k}`] = v; return b; },
    gte: (k, v) => { ctx.filters[`gt:${k}`] = v; return b; },
    order: () => b,
    limit: () => b,
    maybeSingle: async () => (ctx.table === 'users'
      ? { data: mockState.users[ctx.filters.id] || null, error: null }
      : { data: mockState.rows.find((r) => r.id === ctx.filters.id) || null, error: null }),
    then: (resolve) => {
      let out;
      const bad = ctx.sel && ctx.op !== 'update' ? unknownColumn(ctx.table, ctx.sel) : null;
      if (bad) {
        out = { data: null, error: { code: '42703', message: `column ${bad} does not exist` } };
      } else if (ctx.op === 'update') {
        mockState.updates.push({ table: ctx.table, payload: ctx.payload, filters: ctx.filters });
        const row = mockState.rows.find((r) => r.id === ctx.filters.id);
        const casOk = row && (ctx.filters.updated_at === undefined || ctx.filters.updated_at === row.updated_at);
        if (row && casOk) { Object.assign(row, ctx.payload); out = { data: [row], error: null }; } else out = { data: [], error: null };
      } else {
        mockState.filters.push(ctx.filters);
        const lt = ctx.filters['lt:updated_at'];
        const gt = ctx.filters['gt:updated_at'];
        const statuses = ctx.filters['in:status'];
        out = {
          data: mockState.rows.filter((r) => (!statuses || statuses.includes(r.status))
            && (!lt || r.updated_at < lt) && (!gt || r.updated_at > gt)),
          error: null,
        };
      }
      return Promise.resolve(out).then(resolve);
    },
  };
  return b;
}

jest.mock('../../shared/config/supabase', () => ({ from: (t) => mockBuilder(t) }));
const mockLogs = [];
jest.mock('../../shared/utils/logger', () => ({
  logToFile: jest.fn((msg, data, level) => { mockLogs.push({ msg, data, level }); }),
  logError: jest.fn((msg, data) => { mockLogs.push({ msg, data, level: 'error' }); }),
}));
const mockSent = [];
jest.mock('../../shared/services/whatsapp.service', () => ({
  sendMessage: jest.fn(async (to, msg) => { mockSent.push({ to, msg }); return true; }),
}));
const mockQueued = [];
jest.mock('../../shared/services/coaching/coaching-job-queue.service', () => ({
  queueTranscription: jest.fn(async (sid, meta) => { mockQueued.push({ q: 'transcription', sid, meta }); return 'm'; }),
  queueAnalysis: jest.fn(async (sid, meta) => { mockQueued.push({ q: 'analysis', sid, meta }); return 'm'; }),
  queueReport: jest.fn(async (sid, meta) => { mockQueued.push({ q: 'report', sid, meta }); return 'm'; }),
}));
jest.mock('../../shared/services/soniox-cleanup.service', () => ({ runSonioxCleanup: jest.fn(async () => ({})) }));

function hafizaRow(over = {}) {
  return {
    id: '96d75e26-obs',
    user_id: 'teacher-shazia',
    observer_user_id: 'coach-hafiza',
    observation_type: 'leader_observation',
    status: 'analysis_started',
    created_at: iso(2 * HOURS),
    updated_at: iso(1 * HOURS),
    audio_id: 'wa-media-1',
    audio_url: null,
    watchdog: null,
    users: { name: 'Shazia Faisal', phone_number: '92-TEACHER', preferred_language: 'ur' },
    ...over,
  };
}

let processStuckMidFlightSessions;
let MIDFLIGHT_MAX_AGE_MS;
beforeAll(() => {
  ({ processStuckMidFlightSessions } = require('../../workers/stale-session.worker'));
  ({ MIDFLIGHT_MAX_AGE_MS } = require('../../shared/services/coaching/coaching-stale-recovery'));
});
beforeEach(() => {
  Object.assign(mockState, { rows: [], users: {}, updates: [], selects: [], filters: [] });
  mockSent.length = 0; mockQueued.length = 0; mockLogs.length = 0;
  mockState.users['coach-hafiza'] = { phone_number: '92-COACH', preferred_language: 'ur', name: 'Hafiza Iqra' };
});

const { classifyStuckMidFlightSession, MIDFLIGHT_STUCK_AGE_MS } = require('../../shared/services/coaching/coaching-stale-recovery');

function confirmedObs(over = {}) {
  return hafizaRow({ id: '02bcabf7-obs', status: 'confirmed', audio_id: '3260025490873121', audio_url: null,
    created_at: iso(5 * HOURS), updated_at: iso(5 * HOURS), ...over });
}

describe('bd-s8iuo6 planner — a confirmed row that never reached the worker', () => {
  test('stale confirmed observation -> retry TRANSCRIPTION', () => {
    expect(classifyStuckMidFlightSession({ ...confirmedObs(), analysis_data: {} }, now))
      .toEqual({ action: 'retry', queue: 'transcription', reason: 'requeue_transcription' });
  });
  test('fresh confirmed row is left alone', () => {
    expect(classifyStuckMidFlightSession({ ...confirmedObs({ updated_at: iso(MIDFLIGHT_STUCK_AGE_MS / 2) }), analysis_data: {} }, now))
      .toEqual({ action: 'skip', reason: 'still_fresh' });
  });
  test('a portal row (audio in R2, no WhatsApp media id) is retried, not failed', () => {
    const portal = { ...confirmedObs({ audio_id: null, audio_url: 'https://x.r2.cloudflarestorage.com/digital-coach-audio/classroom_audio/c/2026-12/portal_1.ogg' }), analysis_data: {} };
    expect(classifyStuckMidFlightSession(portal, now)).toMatchObject({ action: 'retry', queue: 'transcription' });
  });
});

describe('bd-s8iuo6 sweep — confirmed rows are found and re-queued past the dedupe layers', () => {
  test('a stale confirmed observation is re-queued to transcription, to the coach, with a dedupNonce', async () => {
    mockState.rows = [confirmedObs()];
    const res = await processStuckMidFlightSessions();
    expect(res.total).toBe(1);
    expect(res.retried).toBe(1);
    expect(mockQueued).toEqual([expect.objectContaining({ q: 'transcription', sid: '02bcabf7-obs' })]);
    expect(mockQueued[0].meta.from).toBe('92-COACH');
    expect(mockQueued[0].meta.audioId).toBe('3260025490873121');
    expect(typeof mockQueued[0].meta.dedupNonce).toBe('string');
    expect(mockQueued[0].meta.dedupNonce.length).toBeGreaterThan(0);
  });
  test('the other watchdog retries carry a dedupNonce too (analysis)', async () => {
    mockState.rows = [hafizaRow()];
    await processStuckMidFlightSessions();
    expect(mockQueued[0].meta.dedupNonce).toBeTruthy();
  });
  test('a fresh confirmed row is not touched', async () => {
    mockState.rows = [confirmedObs({ updated_at: iso(5 * 60 * 1000) })];
    const res = await processStuckMidFlightSessions();
    expect(res.retried).toBe(0);
    expect(mockQueued).toHaveLength(0);
  });
});
