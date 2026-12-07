/**
 * bd-4b0l9b.1 — a portal recording whose lesson plan is an FLN (Reading Hour / Numeracy) plan.
 *
 * The bot does not hold the FLN corpus; the portal resolves the pick and sends { flnId, text }. The row is written
 * as a pasted plan (lesson-plan-processor's paste path), and after transcription the text is extracted, then the
 * lesson is analysed against it.
 */

const SERVICE = '../../bot/shared/services/coaching/portal-coaching.service';

const USER = '1ff9fc2e-9b4a-48d4-94f3-312ad52df81b';
const KEY = `classroom_audio/${USER}/2026-10/portal_abc123.webm`;
const ASSET = '6d1f2a3b-4c5d-4e6f-8a9b-0c1d2e3f4a5b';
const RENDER_KEY = 'lp612/renders/g7-sci-ch2-s3/ur/t4.pdf';

/** Records every insert/update in call order; select answers come from `rows`. */
function fakeSupabase(rows = {}, order = []) {
  const writes = { inserts: [], updates: [] };
  const from = (table) => {
    const q = { _table: table, _filters: {} };
    q.select = () => q;
    q.eq = (c, v) => { q._filters[c] = v; return q; };
    q.order = () => q;
    q.limit = () => q;
    q.insert = (row) => { writes.inserts.push({ table, row }); order.push(`insert:${table}`); q._inserted = row; return q; };
    q.update = (patch) => { writes.updates.push({ table, patch, filters: q._filters }); return q; };
    q.single = async () => {
      if (q._inserted) return { data: { id: 'cs-new', ...q._inserted }, error: null };
      const r = rows[table];
      const data = typeof r === 'function' ? r(q._filters) : (r ?? null);
      return { data, error: data ? null : { code: 'PGRST116' } };
    };
    q.maybeSingle = async () => {
      const r = rows[table];
      return { data: typeof r === 'function' ? r(q._filters) : (r ?? null), error: null };
    };
    q.then = (res, rej) => Promise.resolve({ data: null, error: null }).then(res, rej);
    return q;
  };
  return { from, writes };
}

function deps(overrides = {}) {
  const order = [];
  const supabase = fakeSupabase({
    users: { id: USER, phone_number: '923006657687' },
    coaching_sessions: null,
  }, order);
  const library = {
    resolveAsset: jest.fn().mockResolvedValue({ assetId: ASSET }),
    readyRender: jest.fn().mockResolvedValue({ r2Key: RENDER_KEY }),
    link: jest.fn(async (sessionId, assetId) => {
      order.push(`link:${sessionId}:${assetId}`);
      return { lesson_plan_link_method: 'selected_recent' };
    }),
    recent: jest.fn().mockResolvedValue([]),
    ...(overrides.library || {}),
  };
  return {
    order,
    supabase,
    library,
    log: jest.fn(),
    r2: {
      getPresignedUploadUrl: jest.fn(),
      headObject: jest.fn().mockResolvedValue({ exists: true, sizeBytes: 1_000_000 }),
      buildR2PublicUrl: (key) => `https://r2.example/bucket/${key}`,
    },
    queue: {
      queueTranscription: jest.fn(async () => { order.push('queue:transcription'); return 'msg-1'; }),
    },
    reflective: { handleReflectiveResponse: jest.fn() },
    getUserLanguage: jest.fn().mockResolvedValue('ur'),
    now: () => new Date('2026-10-02T10:00:00Z'),
    newId: () => 'abc123',
  };
}

const inserted = (d) => d.supabase.writes.inserts.find((w) => w.table === 'coaching_sessions');

const TEXT = '# Counting to 10 (40 min)\n## Opening (5 min)\n- Say: Count with me.';

describe('bd-4b0l9b.1 — startPortalSession with an FLN plan', () => {
  let Svc;
  beforeEach(() => { jest.resetModules(); Svc = require(SERVICE); });

  test('the text is written as a pasted plan, with no library lookup and no link', async () => {
    const d = deps();
    const out = await Svc.startPortalSession({ userId: USER, key: KEY, lessonPlan: { flnId: '10208', text: TEXT } }, d);
    expect(out).toEqual({ status: 'ok', coachingSessionId: 'cs-new' });
    expect(d.library.resolveAsset).not.toHaveBeenCalled();
    expect(d.library.readyRender).not.toHaveBeenCalled();
    expect(d.library.link).not.toHaveBeenCalled();
    expect(inserted(d).row).toMatchObject({
      has_lesson_plan: true,
      lesson_plan_text: TEXT,
      lesson_plan_format: 'text',
      lesson_plan_link_method: 'pasted',
      lesson_plan_extraction_status: 'pending',
      lesson_plan_extraction_error: null,
    });
    expect(inserted(d).row.lesson_plan_r2_key).toBeUndefined();
    expect(d.order).toEqual(['insert:coaching_sessions', 'queue:transcription']);
  });

  test.each([
    ['no text', { flnId: '10208' }],
    ['a non-numeric id', { flnId: 'abc', text: TEXT }],
    ['empty text', { flnId: '10208', text: '' }],
    ['text over 20,000 characters', { flnId: '10208', text: 'x'.repeat(20001) }],
    ['an extra key', { flnId: '10208', text: TEXT, lessonId: 'g4' }],
  ])('a malformed FLN pick (%s) is refused before anything is created', async (_label, lessonPlan) => {
    const d = deps();
    const out = await Svc.startPortalSession({ userId: USER, key: KEY, lessonPlan }, d);
    expect(out).toEqual({ status: 'invalid', reason: 'bad_lesson_plan' });
    expect(d.supabase.writes.inserts).toHaveLength(0);
  });
});

describe('bd-4b0l9b.1 — afterTranscription for a text plan', () => {
  let Svc;
  beforeEach(() => { jest.resetModules(); Svc = require(SERVICE); });

  test('the text is extracted as a pasted plan, then the lesson is analysed against it', async () => {
    const calls = [];
    const queue = {
      queueLessonPlanExtraction: jest.fn(async () => { calls.push('extract'); }),
      queueAnalysis: jest.fn(async () => { calls.push('analyse'); }),
    };
    const session = { user_id: USER, has_lesson_plan: true, lesson_plan_format: 'text', lesson_plan_text: TEXT };
    const out = await Svc.afterTranscription(session, 'cs-1', '923000000000', { queue });
    expect(out).toEqual({ action: 'lesson_plan_then_analysis' });
    expect(queue.queueLessonPlanExtraction).toHaveBeenCalledWith('cs-1', { pastedText: TEXT, fileType: 'text', userId: USER });
    expect(queue.queueAnalysis).toHaveBeenCalledWith('cs-1', { from: '923000000000', lpUploaded: true });
    expect(calls).toEqual(['extract', 'analyse']);
  });
});

describe('bd-4b0l9b.1 — "Yes, my class" on a paused FLN-plan session', () => {
  test('the plan text reaches afterTranscription, so the lesson is still graded against the plan', async () => {
    const Check = require('../../bot/shared/services/coaching/portal-class-check');
    const full = {
      id: 'cs-1', user_id: USER, audio_url: `https://r2.example/bucket/${KEY}`, observation_type: null,
      status: 'awaiting_class_confirm', has_lesson_plan: true, lesson_plan_r2_key: null,
      lesson_plan_format: 'text', lesson_plan_text: TEXT, lesson_plan_link_method: 'pasted', analysis_data: {},
    };
    // Returns only the columns asked for, as PostgREST does.
    const supabase = {
      from: (table) => {
        let cols = '*';
        let isUpdate = false;
        const pick = (row) => (cols === '*' ? row
          : Object.fromEntries(cols.split(',').map((c) => c.trim()).filter((c) => c in row).map((c) => [c, row[c]])));
        const chain = {
          select: (c) => { if (!isUpdate) cols = c; return chain; },
          eq: () => chain,
          update: () => { isUpdate = true; return chain; },
          maybeSingle: async () => ({ data: pick(full), error: null }),
          single: async () => ({ data: { id: USER, phone_number: '923000000000' }, error: null }),
          then: (res) => res({ data: isUpdate ? [{ id: 'cs-1' }] : [], error: null }),
        };
        return chain;
      },
    };
    const seen = [];
    const afterTranscription = jest.fn(async (row) => { seen.push(row); return { action: 'lesson_plan_then_analysis' }; });
    const r = await Check.answerClassCheck({ userId: USER, coachingSessionId: 'cs-1', answer: 'yes' }, { supabase, afterTranscription });
    expect(r).toEqual(expect.objectContaining({ status: 'ok', next: 'analysis' }));
    expect(seen[0]).toMatchObject({ has_lesson_plan: true, lesson_plan_format: 'text', lesson_plan_text: TEXT });
  });
});
