'use strict';
/**
 * q377 / bd-vsel51: parse and store a teacher's dispute. Detail is required (level she thinks right + a reason per
 * indicator; words or a voice note for the whole report); the DC's level is read from the session, never from the
 * form; one dispute per report; no score column is ever written.
 */
const svc = require('../../dashboard/services/report-dispute');

const S = '0b6f3c7e-2a41-4d8e-9a55-3f1c2d4e5f60';
const U = '60530046-7ac3-4ea3-a976-b43c37c23213';
const ANALYSIS = {
  rubric: 'fico17_v6',
  levels: { C1: { result: 3, evidence: '0:42 "why?"' }, C4: { result: 1 }, F1: { result: 4 } },
};

function supa({ conflict = false, session = { id: S, analysis_data: ANALYSIS }, user = { school_id: 'sch1', preferred_language: 'en' } } = {}) {
  const ops = [];
  const from = (t) => {
    const c = {
      select: () => c,
      eq: () => c,
      maybeSingle: async () => ({ data: t === 'coaching_sessions' ? session : user, error: null }),
      insert: async (r) => { ops.push([t, 'insert', r]); return conflict ? { error: { code: '23505', message: 'dup' } } : { error: null }; },
      update: (p) => { ops.push([t, 'update', p]); return c; },
    };
    return c;
  };
  return { from, ops };
}
const items = () => svc.itemsFor(ANALYSIS, 'en');

describe('parseSubmission', () => {
  const avail = () => items();
  test('an indicator needs the level she thinks and a reason; the DC level comes from the session', () => {
    const r = svc.parseSubmission({ pick: ['C1'], thinks_C1: '4', reason_C1: 'missed', note_C1: ' I asked why twice ', at_C1: '1:05', given_C1: '1' }, avail());
    expect(r.ok).toBe(true);
    expect(r.scope).toBe('indicators');
    expect(r.items).toEqual([{ code: 'C1', name: 'Quality of Questions Asked by the Teacher', given: 3, thinks: 4, reason: 'missed', note: 'I asked why twice', at: 65 }]);
  });
  test('one picked indicator as a plain string works; two come out in rubric order', () => {
    expect(svc.parseSubmission({ pick: 'C4', thinks_C4: '2', reason_C4: 'wrong_level' }, avail()).items.map((i) => i.code)).toEqual(['C4']);
    expect(svc.parseSubmission({ pick: ['F1', 'C1'], thinks_F1: '3', reason_F1: 'missed', thinks_C1: '4', reason_C1: 'missed' }, avail()).items.map((i) => i.code)).toEqual(['C1', 'F1']);
  });
  test('missing the level, the reason, or the words for "something else" is refused', () => {
    expect(svc.parseSubmission({ pick: ['C1'], reason_C1: 'missed' }, avail())).toMatchObject({ ok: false, error: 'detail' });
    expect(svc.parseSubmission({ pick: ['C1'], thinks_C1: '4' }, avail())).toMatchObject({ ok: false, error: 'detail' });
    expect(svc.parseSubmission({ pick: ['C1'], thinks_C1: '4', reason_C1: 'other' }, avail())).toMatchObject({ ok: false, error: 'detail' });
    expect(svc.parseSubmission({ pick: ['C1'], thinks_C1: '4', reason_C1: 'other', note_C1: 'it was a group task' }, avail()).ok).toBe(true);
  });
  test('a level outside the scale, an indicator she was not given, or a pick of nothing is refused', () => {
    expect(svc.parseSubmission({ pick: ['C1'], thinks_C1: '9', reason_C1: 'missed' }, avail()).ok).toBe(false);
    expect(svc.parseSubmission({ pick: ['C2'], thinks_C2: '2', reason_C2: 'missed' }, avail()).ok).toBe(false);
    expect(svc.parseSubmission({}, avail())).toMatchObject({ ok: false, error: 'empty' });
  });
  test('a bad moment is dropped, not refused; long words are cut', () => {
    const r = svc.parseSubmission({ pick: ['C1'], thinks_C1: '4', reason_C1: 'other', note_C1: 'x'.repeat(900), at_C1: 'soon' }, avail());
    expect(r.items[0].at).toBeNull();
    expect(r.items[0].note).toHaveLength(500);
    expect(svc.parseSubmission({ pick: ['C1'], thinks_C1: '4', reason_C1: 'missed', at_C1: '90' }, avail()).items[0].at).toBe(90);
    expect(svc.parseSubmission({ pick: ['C1'], thinks_C1: '4', reason_C1: 'missed', at_C1: '1:02:03' }, avail()).items[0].at).toBe(3723);
  });
  test('the whole report: her words or a voice note; with indicators too it is both', () => {
    expect(svc.parseSubmission({ whole: '1' }, avail())).toMatchObject({ ok: false, error: 'detail' });
    expect(svc.parseSubmission({ whole: '1', reason_text: ' the lesson was a revision day ' }, avail())).toMatchObject({ ok: true, scope: 'report', items: [], reasonText: 'the lesson was a revision day' });
    expect(svc.parseSubmission({ whole: '1' }, avail(), { hasNote: true })).toMatchObject({ ok: true, scope: 'report' });
    const both = svc.parseSubmission({ whole: '1', reason_text: 'also this', pick: ['C4'], thinks_C4: '2', reason_C4: 'wrong_level' }, avail());
    expect(both).toMatchObject({ ok: true, scope: 'indicators', reasonText: 'also this' });
  });
  test('a V3 section takes higher or lower', () => {
    const v3 = [{ code: 'student_engagement', name: 'Student Engagement', given: '9/12', scale: 'direction', options: [{ value: 'higher' }, { value: 'lower' }] }];
    expect(svc.parseSubmission({ pick: 'student_engagement', thinks_student_engagement: 'higher', reason_student_engagement: 'missed' }, v3).items[0])
      .toMatchObject({ code: 'student_engagement', given: '9/12', thinks: 'higher' });
    expect(svc.parseSubmission({ pick: 'student_engagement', thinks_student_engagement: '3', reason_student_engagement: 'missed' }, v3).ok).toBe(false);
  });
});

describe('submit', () => {
  const body = { pick: ['C1'], thinks_C1: '4', reason_C1: 'missed', note_C1: 'I asked why', at_C1: '0:42' };
  test('stores one row for her own report: ids, detail, language, her school; nothing else is written', async () => {
    const db = supa();
    const out = await svc.submit(db, { sessionId: S, userId: U, body }, { newId: () => 'id-1' });
    expect(out).toEqual({ status: 'saved', id: 'id-1' });
    expect(db.ops).toHaveLength(1);
    const [table, op, row] = db.ops[0];
    expect([table, op]).toEqual(['report_disputes', 'insert']);
    expect(row).toMatchObject({ id: 'id-1', coaching_session_id: S, teacher_user_id: U, school_id: 'sch1', scope: 'indicators', rubric: 'fico17_v6', language: 'en', voice_note_key: null, reason_text: null });
    expect(row.items).toEqual([expect.objectContaining({ code: 'C1', given: 3, thinks: 4, reason: 'missed', note: 'I asked why', at: 42 })]);
  });
  test('NO SCORE COLUMN IS WRITTEN: only report_disputes (and R2) is touched', async () => {
    const db = supa();
    await svc.submit(db, { sessionId: S, userId: U, body }, { newId: () => 'id-1' });
    expect(db.ops.every(([t]) => t === 'report_disputes')).toBe(true);
  });
  test('a voice note goes to R2 under the dispute id and its key is kept; a failed upload still saves the dispute', async () => {
    const put = jest.fn(async () => {});
    const db = supa();
    const note = { buffer: Buffer.from('abc'), type: 'audio/webm' };
    expect((await svc.submit(db, { sessionId: S, userId: U, body, note }, { newId: () => 'id-2', put })).status).toBe('saved');
    expect(put).toHaveBeenCalledWith(note.buffer, 'report-dispute-notes/id-2.webm', 'audio/webm');
    expect(db.ops[0][2].voice_note_key).toBe('report-dispute-notes/id-2.webm');
    const db2 = supa();
    const bad = jest.fn(async () => { throw new Error('no bucket'); });
    expect((await svc.submit(db2, { sessionId: S, userId: U, body, note }, { newId: () => 'id-3', put: bad })).status).toBe('saved');
    expect(db2.ops[0][2].voice_note_key).toBeNull();
  });
  test('a second dispute for the same report is "already"; a note uploaded for it is removed', async () => {
    const del = jest.fn(async () => {});
    const out = await svc.submit(supa({ conflict: true }), { sessionId: S, userId: U, body, note: { buffer: Buffer.from('a'), type: 'audio/mp4' } },
      { newId: () => 'id-4', put: async () => {}, del });
    expect(out.status).toBe('already');
    expect(del).toHaveBeenCalledWith('report-dispute-notes/id-4.m4a');
  });
  test('not her report, a refused form, or a database failure never throws', async () => {
    expect((await svc.submit(supa({ session: null }), { sessionId: S, userId: U, body })).status).toBe('invalid');
    expect((await svc.submit(supa(), { sessionId: S, userId: U, body: {} })).status).toBe('invalid');
    const boom = { from: () => { throw new Error('down'); } };
    expect((await svc.submit(boom, { sessionId: S, userId: U, body })).status).toBe('failed');
  });
});

describe('existing', () => {
  test('true when a dispute row exists for the report', async () => {
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'x' }, error: null }) }) }) }) };
    expect(await svc.existing(db, S)).toBe(true);
    const none = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) };
    expect(await svc.existing(none, S)).toBe(false);
    const down = { from: () => { throw new Error('x'); } };
    expect(await svc.existing(down, S)).toBe(false);
  });
});
