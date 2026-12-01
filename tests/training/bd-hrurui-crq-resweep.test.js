/**
 * bd-hrurui — an I-SAPS module exam whose written answer failed to mark must not stay "being graded" forever.
 *
 * ICT sheet "Middle and High TT" row 79 (27 Nov): a teacher finished Level 2 but the exams of modules 2 and 3
 * showed "exam to do" / "Being Graded" for days, with no way to sit them again.
 *
 * Cause (prod, 30 Nov): the portal marks the written answer (CRQ) in the BACKGROUND after the MCQ half is
 * committed and the attempt is parked 'pending_review' (quiz-delivery submitModuleExamPaper). When the model call
 * fails — on 25 Nov 05:05-05:44Z the key's lifetime cap ran out ("403 Key limit exceeded") — the error is only
 * logged. Nothing ever marks it again: 18 attempts (14 teachers) have sat pending_review with answer_score null
 * since 7 Nov.
 *
 * The fix, proved here:
 *   (a) markModuleExamCrq(attemptId): marks one such attempt's written answer through the SAME grader and settles
 *       its verdict through gradeAttempt, writing the mark only if nobody else has (first writer wins);
 *   (b) resweepUnmarkedModuleExamCrqs: finds pending_review attempts whose written answer has text but no mark,
 *       old enough that the original background call is long over, and marks them; one bad attempt never stops
 *       the others, and an attempt that keeps failing is given up on for this process after a few tries;
 *   (c) scheduleCrqResweep: a main-queue-only timer that runs it, wired into the worker's periodic checks.
 */
const fs = require('fs');
const path = require('path');

// ── a small in-memory Supabase ──────────────────────────────────────────────
function makeDb(tables) {
  const writes = [];
  function from(name) {
    if (!tables[name]) tables[name] = [];
    const q = { filters: [], op: 'select', payload: null, order: null, lim: null, wantRows: false, cols: null };
    const rowsNow = () => {
      let out = tables[name].filter(r => q.filters.every(f => f(r)));
      if (q.order) {
        const { col, asc } = q.order;
        out = [...out].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (asc ? 1 : -1));
      }
      if (q.lim !== null) out = out.slice(0, q.lim);
      return out;
    };
    const project = r => {
      if (!q.cols || q.cols === '*') return { ...r };
      const o = {};
      q.cols.forEach(c => { if (c in r) o[c] = r[c]; });
      return o;
    };
    const exec = async () => {
      if (q.op === 'update') {
        const hit = tables[name].filter(r => q.filters.every(f => f(r)));
        hit.forEach(r => Object.assign(r, q.payload));
        writes.push({ table: name, op: 'update', payload: q.payload, n: hit.length });
        return { data: q.wantRows ? hit.map(project) : null, error: null };
      }
      if (q.op === 'upsert' || q.op === 'insert') {
        (Array.isArray(q.payload) ? q.payload : [q.payload]).forEach(p => tables[name].push({ ...p }));
        writes.push({ table: name, op: q.op, payload: q.payload });
        return { data: null, error: null };
      }
      return { data: rowsNow().map(project), error: null };
    };
    const api = {
      select(cols) {
        if (q.op === 'update') q.wantRows = true;
        else q.cols = typeof cols === 'string' ? cols.split(',').map(s => s.trim()) : null;
        return api;
      },
      eq(k, v) { q.filters.push(r => r[k] === v); return api; },
      in(k, v) { q.filters.push(r => v.includes(r[k])); return api; },
      is(k, v) { q.filters.push(r => (v === null ? (r[k] === null || r[k] === undefined) : r[k] === v)); return api; },
      gte(k, v) { q.filters.push(r => r[k] >= v); return api; },
      lte(k, v) { q.filters.push(r => r[k] <= v); return api; },
      ilike(k, v) {
        const re = new RegExp(`^${String(v).replace(/%/g, '.*')}$`, 'i');
        q.filters.push(r => re.test(String(r[k] || '')));
        return api;
      },
      order(col, o) { q.order = { col, asc: !(o && o.ascending === false) }; return api; },
      limit(n) { q.lim = n; return api; },
      update(p) { q.op = 'update'; q.payload = p; return api; },
      insert(p) { q.op = 'insert'; q.payload = p; return api; },
      upsert(p) { q.op = 'upsert'; q.payload = p; return api; },
      maybeSingle: async () => { const r = await exec(); return { data: (r.data || [])[0] || null, error: r.error }; },
      single: async () => { const r = await exec(); return { data: (r.data || [])[0] || null, error: r.error }; },
      then: (res, rej) => exec().then(res, rej),
    };
    return api;
  }
  return { from, rpc: jest.fn(), writes };
}

const NOW = Date.parse('2026-11-30T08:00:00Z');
const min = n => n * 60 * 1000;
const iso = ms => new Date(ms).toISOString();

describe('bd-hrurui (b) — the re-sweep finds exams whose written answer was never marked', () => {
  let Sweep;
  beforeEach(() => {
    jest.resetModules();
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
    Sweep = require('../../bot/shared/services/training/module-exam-crq-resweep.service');
  });

  const attempt = (id, over = {}) => ({
    id, status: 'pending_review', quiz_kind: 'grand', completed_at: iso(NOW - min(60)), ...over,
  });
  const crq = (attemptId, over = {}) => ({
    attempt_id: attemptId, question_index: 4, answer_text: 'my written answer', answer_score: null, ...over,
  });
  const mcq = attemptId => ({
    attempt_id: attemptId, question_index: 0, answer_text: null, answer_score: null, is_correct: true,
  });

  test('marks a pending_review attempt whose written answer has text and no mark', async () => {
    const db = makeDb({
      training_assessment_attempts: [attempt('a1')],
      training_assessment_answers: [mcq('a1'), crq('a1')],
    });
    const remark = jest.fn(async () => true);
    const res = await Sweep.resweepUnmarkedModuleExamCrqs({ supabase: db, remark, now: NOW, failures: new Map() });
    expect(remark).toHaveBeenCalledTimes(1);
    expect(remark).toHaveBeenCalledWith('a1');
    expect(res).toMatchObject({ candidates: 1, remarked: 1, failed: 0 });
  });

  test('leaves alone: a marked written answer, an MCQ-only paper, a fresh submit, one over 30 days, another status; reaches a 23-day-old one', async () => {
    const db = makeDb({
      training_assessment_attempts: [
        attempt('scored'),
        attempt('mcq-only'),
        attempt('fresh', { completed_at: iso(NOW - min(2)) }),
        attempt('ancient', { completed_at: iso(NOW - 45 * 24 * 60 * 60 * 1000) }),
        attempt('three-weeks', { completed_at: iso(NOW - 23 * 24 * 60 * 60 * 1000) }),
        attempt('passed', { status: 'passed' }),
        attempt('in-progress', { status: 'in_progress', completed_at: null }),
      ],
      training_assessment_answers: [
        crq('scored', { answer_score: 6 }),
        mcq('mcq-only'),
        crq('fresh'), crq('ancient'), crq('passed'), crq('in-progress'), crq('three-weeks'),
      ],
    });
    const remark = jest.fn(async () => true);
    const res = await Sweep.resweepUnmarkedModuleExamCrqs({ supabase: db, remark, now: NOW, failures: new Map() });
    // the 23-day-old one (stuck since 7 Nov on prod) IS reached; everything else is left alone
    expect(remark.mock.calls.map(c => c[0])).toEqual(['three-weeks']);
    expect(res.candidates).toBe(1);
  });

  test('a written answer that is only whitespace is not a candidate', async () => {
    const db = makeDb({
      training_assessment_attempts: [attempt('blank')],
      training_assessment_answers: [crq('blank', { answer_text: '   ' })],
    });
    const remark = jest.fn(async () => true);
    await Sweep.resweepUnmarkedModuleExamCrqs({ supabase: db, remark, now: NOW, failures: new Map() });
    expect(remark).not.toHaveBeenCalled();
  });

  test('one attempt that throws does not stop the others, and it is counted', async () => {
    const db = makeDb({
      training_assessment_attempts: [attempt('bad', { completed_at: iso(NOW - min(90)) }), attempt('good')],
      training_assessment_answers: [crq('bad'), crq('good')],
    });
    const remark = jest.fn(async id => { if (id === 'bad') throw new Error('403 Key limit exceeded'); return true; });
    const res = await Sweep.resweepUnmarkedModuleExamCrqs({ supabase: db, remark, now: NOW, failures: new Map() });
    expect(remark).toHaveBeenCalledTimes(2);
    expect(res).toMatchObject({ candidates: 2, remarked: 1, failed: 1 });
  });

  test('an attempt that keeps failing is given up on after MAX_FAILURES, so it cannot burn a call every tick', async () => {
    const db = makeDb({
      training_assessment_attempts: [attempt('stuck')],
      training_assessment_answers: [crq('stuck')],
    });
    const remark = jest.fn(async () => { throw new Error('boom'); });
    const failures = new Map();
    for (let i = 0; i < Sweep.MAX_FAILURES + 2; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await Sweep.resweepUnmarkedModuleExamCrqs({ supabase: db, remark, now: NOW, failures });
    }
    expect(remark).toHaveBeenCalledTimes(Sweep.MAX_FAILURES);
  });

  test('at most PER_TICK attempts are marked in one tick, oldest first', async () => {
    const ids = Array.from({ length: Sweep.PER_TICK + 5 }, (_, i) => `x${String(i).padStart(2, '0')}`);
    const db = makeDb({
      training_assessment_attempts: ids.map((id, i) => attempt(id, { completed_at: iso(NOW - min(600) + i * 1000) })),
      training_assessment_answers: ids.map(id => crq(id)),
    });
    const remark = jest.fn(async () => true);
    await Sweep.resweepUnmarkedModuleExamCrqs({ supabase: db, remark, now: NOW, failures: new Map() });
    expect(remark).toHaveBeenCalledTimes(Sweep.PER_TICK);
    expect(remark.mock.calls[0][0]).toBe('x00');
  });
});

describe('bd-hrurui (a) — markModuleExamCrq marks the written answer and settles the verdict', () => {
  let svc;
  let tables;
  let db;
  let llmCalls;
  let llmReply;

  const RUBRIC = { total_marks: 10, criteria: [{ name: 'A', marks: 10, bands: { 10: 'full', 0: 'none' } }] };

  beforeEach(() => {
    jest.resetModules();
    llmCalls = [];
    llmReply = { criteria: [{ n: 1, marks: 8 }], total: 8, feedback: 'Marked against the rubric.' };
    tables = {
      app_settings: [{ key: 'isaps_crq_results_released', value: true }],
      training_assessment_attempts: [{
        id: 'att-1', user_id: 'u-1', level_id: 31, program_id: 'p-1', grand_quiz_id: 58, quiz_kind: 'grand',
        training_module_id: null, total_questions: 5, status: 'pending_review', is_passed: null, score: 4,
        completed_at: iso(NOW - min(120)),
      }],
      training_assessment_answers: [
        { attempt_id: 'att-1', question_index: 0, question_id: 1, is_correct: true, answer_text: null, answer_score: null },
        { attempt_id: 'att-1', question_index: 1, question_id: 2, is_correct: true, answer_text: null, answer_score: null },
        { attempt_id: 'att-1', question_index: 2, question_id: 3, is_correct: true, answer_text: null, answer_score: null },
        { attempt_id: 'att-1', question_index: 3, question_id: 4, is_correct: true, answer_text: null, answer_score: null },
        { attempt_id: 'att-1', question_index: 4, question_id: 99, is_correct: null, answer_text: 'Imposing rules often fails because students see them as yours.', answer_score: null },
      ],
      training_questions: [
        { id: 99, question_text: 'Explain classroom management.', options: [], correct_option: '', option_images: null, rubric: RUBRIC },
      ],
      training_grand_quizzes: [{ id: 58, level_id: 31, source_quiz_id: 902, quiz_type: 'grand_quiz', is_active: true }],
      training_levels: [{ id: 31, vendor_id: 'v-isaps' }],
      training_vendors: [{ id: 'v-isaps', key: 'ISAPS', capstone_points_per_question: 10, cooldown_hours: 0 }],
      training_courses: [{ id: 143, level_id: 31, title: 'Module 2 - Affective Development', order_index: 2 }],
    };
    db = makeDb(tables);
    jest.doMock('../../bot/shared/config/supabase', () => db);
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
    jest.doMock('../../bot/shared/utils/structured-logger', () => ({
      logEvent: jest.fn(), getCurrentCorrelationId: () => null,
      logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
    }));
    jest.doMock('../../bot/shared/services/whatsapp.service', () => ({
      sendMessage: jest.fn(), sendInteractiveMessage: jest.fn(), sendInteractiveButtons: jest.fn(),
      sendImageFromUrl: jest.fn(), sendFlow: jest.fn(),
    }));
    jest.doMock('../../bot/shared/services/training/certificate.service', () => ({
      maybeIssueQuizScoreCertificate: jest.fn(async () => ({ issued: false })),
    }));
    jest.doMock('../../bot/shared/services/llm-client', () => ({
      getClient: () => ({
        chat: { completions: { create: async payload => { llmCalls.push(payload); return { choices: [{ message: { content: JSON.stringify(llmReply) } }] }; } } },
      }),
      getDefaultModel: () => 'test-model',
    }));
    jest.doMock('dotenv', () => ({ config: () => ({ parsed: {} }) }), { virtual: true });
    jest.doMock('pdfkit', () => jest.fn(), { virtual: true });
    svc = require('../../bot/shared/services/training/quiz-delivery.service');
  });

  const attemptRow = () => tables.training_assessment_attempts[0];
  const crqRow = () => tables.training_assessment_answers.find(r => r.question_index === 4);

  test('is exported', () => {
    expect(typeof svc.markModuleExamCrq).toBe('function');
  });

  test('marks the written answer against its rubric and the exam leaves pending_review', async () => {
    await svc.markModuleExamCrq('att-1');
    expect(llmCalls).toHaveLength(1);
    expect(JSON.stringify(llmCalls[0].messages)).toContain('Explain classroom management.');
    expect(crqRow().answer_score).toBe(8);
    expect(crqRow().feedback_text).toBe('Marked against the rubric.');
    expect(attemptRow().status).not.toBe('pending_review');
    // 4 of 4 MCQs and 8/10 on the written answer: both bars cleared.
    expect(attemptRow().status).toBe('passed');
    expect(attemptRow().is_passed).toBe(true);
  });

  test('a weak written answer settles as failed with a retry, never stays pending', async () => {
    llmReply = { criteria: [{ n: 1, marks: 2 }], total: 2, feedback: 'Thin.' };
    await svc.markModuleExamCrq('att-1');
    expect(attemptRow().status).toBe('failed');
    expect(attemptRow().is_passed).toBe(false);
  });

  test('propagates a failed model call, so the sweep can count it and try again later', async () => {
    jest.resetModules();
    jest.doMock('../../bot/shared/services/llm-client', () => ({
      getClient: () => ({ chat: { completions: { create: async () => { throw new Error('403 Key limit exceeded (total limit)'); } } } }),
      getDefaultModel: () => 'test-model',
    }));
    jest.doMock('../../bot/shared/config/supabase', () => db);
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
    jest.doMock('../../bot/shared/utils/structured-logger', () => ({
      logEvent: jest.fn(), getCurrentCorrelationId: () => null,
      logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
    }));
    jest.doMock('../../bot/shared/services/whatsapp.service', () => ({
      sendMessage: jest.fn(), sendInteractiveMessage: jest.fn(), sendInteractiveButtons: jest.fn(), sendImageFromUrl: jest.fn(), sendFlow: jest.fn(),
    }));
    jest.doMock('dotenv', () => ({ config: () => ({ parsed: {} }) }), { virtual: true });
    jest.doMock('pdfkit', () => jest.fn(), { virtual: true });
    const svc2 = require('../../bot/shared/services/training/quiz-delivery.service');
    await expect(svc2.markModuleExamCrq('att-1')).rejects.toThrow(/Key limit exceeded/);
    expect(crqRow().answer_score).toBeNull();
    expect(attemptRow().status).toBe('pending_review');
  });

  test('first writer wins: a mark already stored is not overwritten and the model is not paid for twice', async () => {
    crqRow().answer_score = 7;
    const res = await svc.markModuleExamCrq('att-1');
    expect(llmCalls).toHaveLength(0);
    expect(crqRow().answer_score).toBe(7);
    expect(res).toMatchObject({ outcome: 'nothing_to_mark' });
  });

  test('sends nothing to anyone', async () => {
    const wa = require('../../bot/shared/services/whatsapp.service');
    await svc.markModuleExamCrq('att-1');
    expect(wa.sendMessage).not.toHaveBeenCalled();
    expect(wa.sendInteractiveButtons).not.toHaveBeenCalled();
  });
});

describe('bd-hrurui (c) — the sweep is scheduled on main-queue replicas only, and wired into the worker', () => {
  test('scheduleCrqResweep: no timer without the main queue; a boot run then a repeating tick with it', () => {
    jest.resetModules();
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
    const { scheduleCrqResweep, FIRST_MS, TICK_MS } = require('../../bot/workers/crq-resweep-schedule');
    const setIntervalFn = jest.fn(() => ({ unref() {} }));
    const setTimeoutFn = jest.fn((fn) => { setTimeoutFn.fn = fn; return { unref() {} }; });
    expect(scheduleCrqResweep({ hasMainQueue: false, setIntervalFn, setTimeoutFn })).toBeNull();
    expect(setTimeoutFn).not.toHaveBeenCalled();

    const sweep = jest.fn(async () => ({ candidates: 0 }));
    const s = scheduleCrqResweep({ hasMainQueue: true, setIntervalFn, setTimeoutFn, sweep });
    expect(s).not.toBeNull();
    expect(setTimeoutFn).toHaveBeenCalledWith(expect.any(Function), FIRST_MS);
    setTimeoutFn.fn();
    expect(setIntervalFn).toHaveBeenCalledWith(expect.any(Function), TICK_MS);
    expect(sweep).toHaveBeenCalledTimes(1);
  });

  test('a tick skips while the worker is shutting down and never throws', async () => {
    jest.resetModules();
    jest.doMock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn(), logError: jest.fn(), logWarn: jest.fn() }));
    const { scheduleCrqResweep } = require('../../bot/workers/crq-resweep-schedule');
    const sweep = jest.fn(async () => { throw new Error('db down'); });
    const s = scheduleCrqResweep({
      worker: { isShuttingDown: true }, hasMainQueue: true, sweep,
      setIntervalFn: () => ({ unref() {} }), setTimeoutFn: () => ({ unref() {} }),
    });
    await s.tick();
    expect(sweep).not.toHaveBeenCalled();
    const s2 = scheduleCrqResweep({
      worker: { isShuttingDown: false }, hasMainQueue: true, sweep,
      setIntervalFn: () => ({ unref() {} }), setTimeoutFn: () => ({ unref() {} }),
    });
    await expect(s2.tick()).resolves.toBeNull();
  });

  test('schedulePeriodicChecks in the worker starts it', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../bot/workers/sqs-worker.js'), 'utf8');
    expect(src).toMatch(/require\('\.\/crq-resweep-schedule'\)\.scheduleCrqResweep/);
  });
});
