/**
 * bd-g2fsng: a paper left `generating` or `queued` by a dead run must end, so the teacher sees it was
 * not made and can ask again. Prod 4 Dec: 13 `generating` and 78 `queued` generated papers older than
 * an hour (Sep to 2 Dec). Their messages are gone and the job payload is not stored, so nothing can
 * build them again; until now nothing ever failed them either, and the portal said "being made" for ever.
 *
 *   (2a) A takeover writes `generating` only if the row is still exactly what it read (status and
 *        updated_at). Two deliveries that read the same stale row no longer both build it; the one
 *        that loses is skipped.
 *   (2b) A hand-back that changed 0 rows reports success only when the row is finished (ready or
 *        failed) or absent. A row still `queued` is one this worker is mid-takeover on: its own
 *        `generating` write may land after the hand-back, so it is NOT reported handed back and the
 *        message waits out its visibility window (19 Oct, req d344774e).
 *   (3)  A sweep fails every generated paper `generating`/`queued` and silent for 30 minutes, with
 *        its own code STALLED. A live run touches its row every minute, so 30 minutes is a dead run.
 *        Nothing is sent to the teacher: the row says it, the portal shows it.
 */

const mockState = { rows: {}, onSelect: null, failUpdate: false };

function mockFakeDb() {
  function from(table) {
    const st = { op: 'select', payload: null, filters: [], limit: null };
    const rows = () => (mockState.rows[table] ||= []);
    const test = ([k, op, v], r) => {
      if (op === 'is') return v === null ? r[k] == null : r[k] === v;
      if (op === 'in') return v.includes(r[k]);
      if (op === 'lt') return Date.parse(r[k]) < Date.parse(v);
      return r[k] === v;
    };
    const match = (r) => st.filters.every((f) => test(f, r));
    const run = () => {
      if (st.op === 'update') {
        if (mockState.failUpdate) return { data: null, error: { message: 'db down' } };
        const hit = rows().filter(match);
        hit.forEach((r) => Object.assign(r, st.payload));
        return { data: hit.map((r) => ({ ...r })), error: null };
      }
      if (st.op === 'insert') {
        const clash = rows().find((r) => r.request_id === st.payload.request_id && r.edited_from == null);
        if (clash) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        const row = { id: 'paper-new', attempt: 1, edited_from: null, ...st.payload };
        rows().push(row);
        return { data: row, error: null };
      }
      let hit = rows().filter(match).map((r) => ({ ...r }));
      if (st.limit != null) hit = hit.slice(0, st.limit);
      if (mockState.onSelect) { const f = mockState.onSelect; mockState.onSelect = null; f(); }
      return { data: hit, error: null };
    };
    const b = {
      insert: (p) => { st.op = 'insert'; st.payload = p; return b; },
      update: (p) => { st.op = 'update'; st.payload = p; return b; },
      select: () => b,
      eq: (k, v) => { st.filters.push([k, 'eq', v]); return b; },
      is: (k, v) => { st.filters.push([k, 'is', v]); return b; },
      in: (k, v) => { st.filters.push([k, 'in', v]); return b; },
      lt: (k, v) => { st.filters.push([k, 'lt', v]); return b; },
      order: () => b,
      limit: (n) => { st.limit = n; return b; },
      single: async () => { const r = run(); const d = Array.isArray(r.data) ? r.data[0] : r.data; return { data: d || null, error: r.error || (d ? null : { message: 'no rows' }) }; },
      maybeSingle: async () => { const r = run(); const d = Array.isArray(r.data) ? r.data[0] : r.data; return { data: d || null, error: r.error || null }; },
      then: (ok, ko) => Promise.resolve(run()).then(ok, ko),
    };
    return b;
  }
  return { from };
}

jest.mock('../../bot/shared/config/supabase', () => mockFakeDb());
const mockLog = jest.fn();
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: (...a) => mockLog(...a) }));
const mockGenerateExam = jest.fn();
jest.mock('../../bot/shared/services/assessment/assessment-generation.service', () => ({
  generateExam: (...a) => mockGenerateExam(...a),
}));
jest.mock('../../bot/shared/services/assessment/book-content.service', () => ({
  loadChapterContent: async () => ({ content: '=== Page 12 ===\nFractions', pageReference: '12-20', chapterTitle: 'Fractions' }),
  loadPageRangeContent: async () => ({ content: '=== Page 12 ===\nFractions', pageReference: '12-20', chapterTitle: 'Fractions' }),
}));
jest.mock('../../bot/shared/services/whatsapp.service', () => ({ sendDocumentByLink: jest.fn(), sendMessage: jest.fn(), sendFlow: jest.fn() }));

const Orchestrator = require('../../bot/shared/services/assessment/assessment-orchestrator.service');
const StallSweep = require('../../bot/shared/services/assessment/paper-stall-sweep');

const minutesAgo = (m) => new Date(Date.now() - m * 60 * 1000).toISOString();
const papers = () => mockState.rows.assessment_papers;
const seed = (row) => papers().push({ attempt: 1, edited_from: null, created_at: minutesAgo(60), updated_at: minutesAgo(1), ...row });
const JOB = {
  userId: 'teacher-1', requestId: 'req-1', grade: 5, subject: 'maths', chapterNumber: 2,
  questionTypes: [{ id: 'MCQs', count: 2, category: 'objective' }], contentSource: 'unseen', outputFormat: 'pdf',
};

beforeEach(() => {
  mockState.rows = { assessment_papers: [], users: [{ id: 'teacher-1', phone_number: 'wa-1', preferred_language: 'en' }] };
  mockState.onSelect = null;
  mockState.failUpdate = false;
  jest.clearAllMocks();
  mockGenerateExam.mockRejectedValue(Object.assign(new Error('stop here'), { code: 'BAD_JSON' }));
});

describe('(2a) a takeover claims the row only as it read it', () => {
  test('another run took the row between the read and the write: this delivery is skipped, no model call', async () => {
    seed({ id: 'p1', request_id: 'req-1', status: 'queued', updated_at: minutesAgo(2) });
    // The duplicate read sees `queued`; straight after it, another worker takes the row over.
    mockState.onSelect = () => Object.assign(papers()[0], { status: 'generating', updated_at: new Date().toISOString() });
    const out = await Orchestrator.buildPaper(JOB, {});
    expect(out).toEqual(expect.objectContaining({ status: 'skipped', duplicate: true, paperId: 'p1' }));
    expect(mockGenerateExam).not.toHaveBeenCalled();
  });

  test('two runs that read the same stale `generating` row: only the first claims it', async () => {
    const stale = minutesAgo(10);
    seed({ id: 'p1', request_id: 'req-1', status: 'generating', updated_at: stale });
    mockState.onSelect = () => Object.assign(papers()[0], { updated_at: new Date().toISOString() });
    const out = await Orchestrator.buildPaper(JOB, {});
    expect(out.status).toBe('skipped');
    expect(mockGenerateExam).not.toHaveBeenCalled();
  });

  test('a row nobody else touched is still taken over and built', async () => {
    seed({ id: 'p1', request_id: 'req-1', status: 'queued', updated_at: minutesAgo(2) });
    const out = await Orchestrator.buildPaper(JOB, {});
    expect(mockGenerateExam).toHaveBeenCalledTimes(1);
    expect(out.paperId).toBe('p1');
  });
});

describe('(2b) a hand-back that changed nothing', () => {
  test('a `generating` row is handed back: true, row `queued`', async () => {
    seed({ id: 'p1', request_id: 'req-1', status: 'generating' });
    await expect(Orchestrator.releasePaperForTakeover('req-1')).resolves.toBe(true);
    expect(papers()[0].status).toBe('queued');
  });

  test('a row still `queued` (mid-takeover) is NOT reported handed back', async () => {
    seed({ id: 'p1', request_id: 'req-1', status: 'queued' });
    await expect(Orchestrator.releasePaperForTakeover('req-1')).resolves.toBe(false);
  });

  test.each(['ready', 'failed'])('a %s row is left as it is and reported fine', async (status) => {
    seed({ id: 'p1', request_id: 'req-1', status });
    await expect(Orchestrator.releasePaperForTakeover('req-1')).resolves.toBe(true);
    expect(papers()[0].status).toBe(status);
  });

  test('no row yet: reported fine (a redelivery builds it fresh)', async () => {
    await expect(Orchestrator.releasePaperForTakeover('req-1')).resolves.toBe(true);
  });

  test('the database refuses: false', async () => {
    seed({ id: 'p1', request_id: 'req-1', status: 'generating' });
    mockState.failUpdate = true;
    await expect(Orchestrator.releasePaperForTakeover('req-1')).resolves.toBe(false);
  });
});

describe('(3) the stalled-paper sweep', () => {
  test('fails generated papers silent 30+ minutes in generating or queued, with STALLED; leaves the rest', async () => {
    seed({ id: 'gen-old', request_id: 'r1', status: 'generating', updated_at: minutesAgo(31) });
    seed({ id: 'q-old', request_id: 'r2', status: 'queued', updated_at: minutesAgo(60 * 24 * 40) });
    seed({ id: 'gen-live', request_id: 'r3', status: 'generating', updated_at: minutesAgo(1) });
    seed({ id: 'q-fresh', request_id: 'r4', status: 'queued', updated_at: minutesAgo(16) });
    seed({ id: 'ready-old', request_id: 'r5', status: 'ready', updated_at: minutesAgo(90) });
    seed({ id: 'edit-old', request_id: 'r6', status: 'generating', updated_at: minutesAgo(90), edited_from: 'p0' });

    const res = await StallSweep.failStalledPapers();

    expect(res).toEqual({ failed: 2, ids: expect.arrayContaining(['gen-old', 'q-old']) });
    const by = Object.fromEntries(papers().map((p) => [p.id, p]));
    expect(by['gen-old']).toEqual(expect.objectContaining({ status: 'failed', error_code: 'STALLED' }));
    expect(by['q-old']).toEqual(expect.objectContaining({ status: 'failed', error_code: 'STALLED' }));
    expect(by['gen-old'].error_detail).toMatch(/generating/);
    expect(by['q-old'].error_detail).toMatch(/queued/);
    expect(by['gen-live'].status).toBe('generating');
    expect(by['q-fresh'].status).toBe('queued');
    expect(by['ready-old'].status).toBe('ready');
    expect(by['edit-old'].status).toBe('generating');
  });

  test('a database error is logged and returned, never thrown', async () => {
    seed({ id: 'gen-old', request_id: 'r1', status: 'generating', updated_at: minutesAgo(31) });
    mockState.failUpdate = true;
    await expect(StallSweep.failStalledPapers()).resolves.toEqual({ failed: 0, ids: [], error: 'db down' });
  });

  test('PAPER_STALL_SWEEP=off switches it off', async () => {
    seed({ id: 'gen-old', request_id: 'r1', status: 'generating', updated_at: minutesAgo(31) });
    process.env.PAPER_STALL_SWEEP = 'off';
    try {
      await expect(StallSweep.failStalledPapers()).resolves.toEqual({ failed: 0, ids: [], off: true });
      expect(papers()[0].status).toBe('generating');
    } finally {
      delete process.env.PAPER_STALL_SWEEP;
    }
  });

  test('the teacher-facing copy names the state', () => {
    expect(Orchestrator.TEACHER_MESSAGE.STALLED).toMatch(/stopped before it finished/i);
  });
});
