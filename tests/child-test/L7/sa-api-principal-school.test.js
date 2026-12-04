/**
 * bd-ycpeer.1 (plan step A0): a principal's own school (users.school_id) is one of their schools on the coach app's
 * Learning assessment, as it already is for observe (role-features observesOwnSchool). Before this, the list came
 * from leader_schools only, so a principal with no coach-school link saw an empty page and could open no day list.
 * A coach's list is unchanged: their users.school_id (if any) is not added.
 */

const SVC = '../../../bot/shared/services/child-test/app/sa-api.service';

const PRINCIPAL = '11111111-1111-4111-8111-111111111111';
const COACH = '22222222-2222-4222-8222-222222222222';
const OWN = '44444444-4444-4444-8444-444444444444';
const LINKED = '77777777-7777-4777-8777-777777777777';

function fakeSupabase(tables) {
  return {
    from(table) {
      const filters = [];
      let limitN = null;
      const chain = {
        select: () => chain,
        eq: (c, v) => { filters.push((r) => r[c] === v); return chain; },
        gte: (c, v) => { filters.push((r) => String(r[c]) >= String(v)); return chain; },
        in: (c, vs) => { filters.push((r) => vs.includes(r[c])); return chain; },
        order: () => chain,
        limit: (n) => { limitN = n; return chain; },
        then: (resolve) => {
          let rows = (tables[table] || []).filter((r) => filters.every((f) => f(r)));
          if (limitN != null) rows = rows.slice(0, limitN);
          return resolve({ data: rows, error: null });
        },
      };
      return chain;
    },
  };
}

function makeDeps(tables = {}) {
  const draw = {
    resolveVisitSchool: jest.fn(async () => ({ ok: false })),
    todaysList: jest.fn(async () => ({ ok: true, cycleId: 'ICT-2026-Q4', grade: 3, children: [], alternates: [] })),
  };
  return {
    draw,
    store: {
      getSessionByDraw: jest.fn(async () => ({ ok: true, session: null })),
      listSessionsForVisit: jest.fn(async () => ({ ok: true, sessions: [] })),
      listVisitDraws: jest.fn(async () => ({ ok: true, draws: [] })),
    },
    supabase: fakeSupabase({
      users: [
        { id: PRINCIPAL, role: 'principal', school_id: OWN },
        { id: COACH, role: 'coach', school_id: OWN },
      ],
      leader_schools: [],
      observation_field_forms: [],
      schools: [
        { id: OWN, name: 'Model School Tarnol', emis: '901', region: 'ict' },
        { id: LINKED, name: 'Linked School', emis: '902', region: 'ict' },
      ],
      app_settings: [],
      ...tables,
    }),
    now: () => new Date('2026-12-04T05:00:00Z'),
    enabled: () => true,
    log: jest.fn(),
    logError: jest.fn(),
  };
}

let Svc;
beforeEach(() => {
  jest.resetModules();
  Svc = require(SVC);
});

describe("a principal's own school", () => {
  test('a principal with no coach-school link sees their own school', async () => {
    const res = await Svc.listSchools({ userId: PRINCIPAL }, makeDeps());
    expect(res.status).toBe('ok');
    expect(res.schools.map((s) => s.schoolId)).toEqual([OWN]);
    expect(res.schools[0].name).toBe('Model School Tarnol');
  });

  test('a principal with a link too sees both, their own school once', async () => {
    const deps = makeDeps({
      leader_schools: [
        { leader_user_id: PRINCIPAL, school_id: LINKED, school_name: 'Linked School' },
        { leader_user_id: PRINCIPAL, school_id: OWN, school_name: 'Model School Tarnol' },
      ],
    });
    const res = await Svc.listSchools({ userId: PRINCIPAL }, deps);
    expect(res.schools.map((s) => s.schoolId).sort()).toEqual([LINKED, OWN].sort());
  });

  test("a principal may open their own school's day list", async () => {
    const deps = makeDeps();
    const res = await Svc.dayList({ userId: PRINCIPAL, schoolId: OWN }, deps);
    expect(res.status).toBe('ok');
    expect(deps.draw.todaysList).toHaveBeenCalled();
  });

  test("a coach's users.school_id is NOT added: their list is their links, as before", async () => {
    const res = await Svc.listSchools({ userId: COACH }, makeDeps());
    expect(res).toEqual({ status: 'ok', schools: [] });
  });

  test('a principal with no school on record gets an empty list, no error', async () => {
    const deps = makeDeps({ users: [{ id: PRINCIPAL, role: 'principal', school_id: null }] });
    expect(await Svc.listSchools({ userId: PRINCIPAL }, deps)).toEqual({ status: 'ok', schools: [] });
  });
});
