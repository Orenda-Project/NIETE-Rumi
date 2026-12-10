'use strict';
/**
 * attendance.feature ATT19 on the mock lane (bd-kbo9h0.31.30): WhatsApp and the Portal show the same teacher presence.
 *
 * The mock lane runs no portal server, so the driver reads the Portal's numbers through the class the Portal's
 * /api/portal/attendance/presence route answers from (dashboard/services/attendance-repository.service.js
 * RealAttendanceRepository.getPresence), on the run's own database. Pinned here (no stack, so CI runs it):
 *   1. parseTally reads the staff register's SAVED line, and refuses text without one;
 *   2. portalPresence sums the REAL repository's per-teacher rows for one school and one day (the Supabase client is
 *      the network boundary, faked here; the repository and computePresence are the product's own);
 *   3. a retired (merged) teacher is not counted, because getTeachersBySchool filters deleted_at;
 *   4. compareTallies matches only when every count is equal.
 */
const P = require('../../.claude/qa/shared/attendance-portal-presence.cjs');
const { RealAttendanceRepository } = require('../../dashboard/services/attendance-repository.service');

// A minimal PostgREST-shaped client over two tables: the filters the repository uses (eq, is, gte, lte, order).
function fakeClient(tables) {
  return {
    from(name) {
      let rows = (tables[name] || []).slice();
      const q = {
        select() { return q; },
        eq(k, v) { rows = rows.filter((r) => r[k] === v); return q; },
        is(k, v) { rows = rows.filter((r) => (r[k] === undefined ? null : r[k]) === v); return q; },
        gte(k, v) { rows = rows.filter((r) => String(r[k]) >= v); return q; },
        lte(k, v) { rows = rows.filter((r) => String(r[k]) <= v); return q; },
        order() { return q; },
        then(res, rej) { return Promise.resolve({ data: rows, error: null }).then(res, rej); },
      };
      return q;
    },
  };
}

describe('mock lane: ATT19 Portal presence (bd-kbo9h0.31.30)', () => {
  test('parseTally reads the SAVED line and refuses text without one', () => {
    expect(P.parseTally('Saved · 2 present · 0 absent · 1 on leave')).toEqual({ present: 2, absent: 0, leave: 1 });
    expect(P.parseTally('Saved')).toBeNull();
  });

  test('portalPresence sums the real repository\'s rows for that school and day, skipping a retired account', async () => {
    const S = 'school-1', D = '2026-12-06';
    const repo = new RealAttendanceRepository(fakeClient({
      users: [
        { id: 't1', school_id: S, role: 'teacher', deleted_at: null },
        { id: 't2', school_id: S, role: 'teacher', deleted_at: null },
        { id: 't3', school_id: S, role: 'teacher', deleted_at: null },
        { id: 'old', school_id: S, role: 'teacher', deleted_at: '2026-12-01T00:00:00Z' },
        { id: 'x', school_id: 'other', role: 'teacher', deleted_at: null },
      ],
      teacher_attendance_records: [
        { teacher_id: 't1', school_id: S, date: D, status: 'present' },
        { teacher_id: 't2', school_id: S, date: D, status: 'absent' },
        { teacher_id: 't3', school_id: S, date: D, status: 'leave' },
        { teacher_id: 't1', school_id: S, date: '2026-12-05', status: 'absent' },   // another day: not counted
      ],
    }));
    const p = await P.portalPresence(repo, S, D);
    expect({ present: p.present, absent: p.absent, leave: p.leave, teachers: p.teachers }).toEqual({ present: 1, absent: 1, leave: 1, teachers: 3 });
  });

  test('compareTallies matches only on equal counts', () => {
    expect(P.compareTallies({ present: 1, absent: 1, leave: 1 }, { present: 1, absent: 1, leave: 1 }).match).toBe(true);
    const off = P.compareTallies({ present: 2, absent: 0, leave: 1 }, { present: 1, absent: 1, leave: 1 });
    expect(off.match).toBe(false);
    expect(off.diffs).toEqual(['present: WhatsApp 2 vs Portal 1', 'absent: WhatsApp 0 vs Portal 1']);
    expect(P.compareTallies(null, { present: 0, absent: 0, leave: 0 }).match).toBe(false);
  });
});
