/**
 * The sandbox seed for the child-test simulation must never write to a production database, and
 * never write without being told to.
 */
const { assertSandbox, planSeed, SIM_PREFIX } = require('../../../scripts/child-test/seed-sandbox');

describe('assertSandbox', () => {
  const ok = { SUPABASE_URL: 'https://olvritwoqujtjvwfulbh.supabase.co', DATABASE_URL: 'postgres://x@db.olvritwoqujtjvwfulbh.supabase.co/postgres' };
  test.each([
    ['NIETE production in SUPABASE_URL', { ...ok, SUPABASE_URL: 'https://ihzciabopbttygxxgrkm.supabase.co' }],
    ['NIETE production in DATABASE_URL', { ...ok, DATABASE_URL: 'postgres://u@db.ihzciabopbttygxxgrkm.supabase.co/p' }],
    ['Rumi production', { ...ok, SUPABASE_URL: 'https://jlpenspfdcwxkopaidys.supabase.co' }],
    ['no SUPABASE_URL', { DATABASE_URL: ok.DATABASE_URL }],
    ['an address nobody listed in SUPABASE_URL', { ...ok, SUPABASE_URL: 'https://db.example.org' }],
    ['an address nobody listed in DATABASE_URL', { ...ok, DATABASE_URL: 'postgres://u@db.example.org/niete' }],
  ])('refuses %s', (_label, env) => {
    expect(() => assertSandbox(env, ['--yes-write'])).toThrow(/refus/i);
  });
  test('refuses without --yes-write', () => {
    expect(() => assertSandbox(ok, [])).toThrow(/--yes-write/);
  });
  test('accepts a run\'s own local database, with or without a DATABASE_URL', () => {
    const local = { SUPABASE_URL: 'http://127.0.0.1:54321' };
    expect(assertSandbox({ ...local, DATABASE_URL: '' }, ['--yes-write'])).toEqual({ ref: 'http://127.0.0.1:54321' });
    expect(() => assertSandbox({ ...local, DATABASE_URL: 'postgresql://e2e@127.0.0.1:54329/run_1' }, ['--yes-write'])).not.toThrow();
  });
  test('accepts sandbox with --yes-write and names the project', () => {
    expect(assertSandbox(ok, ['--yes-write'])).toEqual({ ref: 'olvritwoqujtjvwfulbh' });
  });
});

describe('planSeed', () => {
  test('a SIM school with Grade 3 and Grade 5 classes of 25, roll numbers 1-25, placeholder names', () => {
    const p = planSeed({ sessionCode: '2026-2027' });
    expect(p.school.name.startsWith(SIM_PREFIX)).toBe(true);
    expect(p.school.is_probable_test).toBe(true);
    expect(p.classes.map((c) => c.grade_code)).toEqual(['grade_3', 'grade_5']);
    for (const c of p.classes) {
      expect(c.children).toHaveLength(25);
      expect(c.children.map((k) => k.roll_number)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    }
    expect(p.classes[0].children[6].student_name).toBe('Child 3A-07');
    expect(p.classes[1].children[24].student_name).toBe('Child 5A-25');
    expect(p.coach).toMatchObject({ role: 'coach', is_test_user: true });
    // observe2's form: the coach's patch is leader_schools (school_ext_id 'niete:'||emis) x users.school_id.
    expect(p.schoolExtId).toBe(`niete:${p.school.emis}`);
    expect(p.teachers.map((t) => [t.grade_code, t.role, t.is_test_user])).toEqual([['grade_3', 'teacher', true], ['grade_5', 'teacher', true]]);
    expect(new Set([p.coach.phone_number, ...p.teachers.map((t) => t.phone_number)]).size).toBe(3);
  });
});
