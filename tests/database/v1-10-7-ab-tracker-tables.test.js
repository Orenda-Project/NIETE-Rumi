'use strict';
/**
 * V1.10.7 — the A/B tracker's own small tables and functions. SQL-text contract test (no database).
 *   Tables (all `ab_`, all in public, RLS on with no policy = service_role only, unit ids only):
 *     ab_card_lock, ab_assignment, ab_refresh_log, ab_rollup_unit_period, ab_stop_state
 *   Reads (run by the nightly job on the READ REPLICA; STABLE, 30 s): ab_tracker_live_tests, ab_tracker_metric_rows
 *   Writes (run on the primary; 15 s; touch ab_ tables only): ab_tracker_refresh_open, ab_tracker_upsert_rollup,
 *     ab_tracker_refresh_close
 * The tracker never references, triggers on or writes an app table; it only reads them (docs/ab-tracker-store.md).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const DIR = path.join(ROOT, 'infrastructure/supabase/migrations');
const flat = (s) => s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();
const read = (f) => flat(fs.readFileSync(path.join(DIR, f), 'utf8'));
const UP = read('V1.10.7__ab_tracker_tables.sql');
const DOWN = read('ROLLBACK_V1.10.7__ab_tracker_tables.sql');
const BASELINE = flat(fs.readFileSync(path.join(ROOT, 'supabase/baseline/schema.sql'), 'utf8'));
const OBJECTS = fs.readFileSync(path.join(ROOT, 'supabase/baseline/schema.objects.txt'), 'utf8').split('\n');

const TABLES = ['ab_card_lock', 'ab_assignment', 'ab_refresh_log', 'ab_rollup_unit_period', 'ab_stop_state'];
const READS = ['ab_tracker_live_tests', 'ab_tracker_metric_rows'];
const HELPERS = ['ab_tracker_unit_teachers'];
const WRITES = ['ab_tracker_refresh_open', 'ab_tracker_upsert_rollup', 'ab_tracker_refresh_close'];

/** The body of one function, from its CREATE to the closing $$. */
function body(name) {
  const at = UP.indexOf(`create or replace function public.${name}(`);
  if (at < 0) return '';
  const open = UP.indexOf('$$', at);
  return UP.slice(at, UP.indexOf('$$', open + 2) + 2);
}

test('every table is new, ab_-prefixed, in public, with a uuid id and RLS on', () => {
  for (const t of TABLES) {
    expect(UP).toContain(`create table if not exists public.${t} ( id uuid primary key default gen_random_uuid()`);
    expect(UP).toContain(`alter table public.${t} enable row level security`);
    expect(UP).toContain(`revoke all on public.${t} from anon, authenticated`);
  }
  const created = [...UP.matchAll(/create table if not exists (?:public\.)?(\w+)/g)].map((m) => m[1]);
  expect(created.sort()).toEqual([...TABLES].sort());
  expect(UP).not.toMatch(/create policy/);
  expect(UP).not.toMatch(/create schema/);
});

test('no foreign key, trigger or write reaches an app table', () => {
  for (const m of UP.matchAll(/references (?:public\.)?(\w+)/g)) expect(m[1]).toMatch(/^ab_/);
  expect(UP).not.toMatch(/create trigger/);
  for (const m of UP.matchAll(/(?:insert into|(?<!do )update|delete from|alter table|truncate) (?:public\.)?(\w+)/g)) {
    expect(m[1]).toMatch(/^ab_/);
  }
});

test('unit ids only: no name, phone or free-text person column', () => {
  expect(UP).not.toMatch(/\b\w*(phone|name|email|cnic)\w* (text|varchar|character)/);
});

test('rollup grain is test x unit x metric x period kind x period, with n, sum, sum of squares', () => {
  expect(UP).toMatch(/unique \(test_id, unit_id, metric_id, period_kind, period\)/);
  expect(UP).toMatch(/period_kind text not null check \(period_kind in \('day', 'week'\)\)/);
  expect(UP).toMatch(/n bigint not null check \(n >= 0\), s double precision not null, ss double precision not null/);
});

test('reads are STABLE, security invoker, 30 s, and only read', () => {
  for (const f of READS) {
    const b = body(f);
    expect(b).toMatch(/language (sql|plpgsql) stable security invoker set statement_timeout = '30s'/);
    expect(b).not.toMatch(/\b(insert into|update \w+ set|delete from|truncate)\b/);
  }
});

test('the metric reader knows the four database measures and refuses any other', () => {
  const b = body('ab_tracker_metric_rows');
  for (const m of ['plan_fidelity', 'teachers_coming_back', 'child_quiz_objectives_secured', 'send_failures']) expect(b).toContain(`'${m}'`);
  expect(b).toMatch(/raise exception 'ab_tracker_metric_rows: unknown metric/);
  expect(b).toContain("at time zone 'asia/karachi'");
  expect(b).toContain('returns jsonb');
});

test('writes are 15 s and touch only ab_ tables; the upsert is batched and capped', () => {
  for (const f of WRITES) {
    const b = body(f);
    expect(b).toMatch(/language plpgsql volatile security invoker set statement_timeout = '15s'/);
    for (const m of b.matchAll(/(?:insert into|(?<!do )update|delete from) (?:public\.)?(\w+)/g)) expect(m[1]).toMatch(/^ab_/);
  }
  const up = body('ab_tracker_upsert_rollup');
  expect(up).toContain('jsonb_to_recordset(p_rows)');
  expect(up).toContain('on conflict (test_id, unit_id, metric_id, period_kind, period) do update');
  expect(up).toMatch(/jsonb_array_length\(p_rows\) > 2000/);
});

test('the teacher helper is plain STABLE sql with no SET, so it is inlined into each measure query', () => {
  const b = body('ab_tracker_unit_teachers');
  expect(b).toMatch(/language sql stable security invoker as \$\$/);
  expect(b).not.toMatch(/\bset \w+ =|insert into|delete from/);
});

test('only service_role may call any function', () => {
  for (const f of [...READS, ...WRITES, ...HELPERS]) {
    expect(UP).toMatch(new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon, authenticated`));
    expect(UP).toMatch(new RegExp(`grant execute on function public\\.${f}\\([^)]*\\) to service_role`));
  }
});

test('one transaction from the runner, PostgREST reloads, no BEGIN/COMMIT', () => {
  expect(UP).not.toMatch(/\bbegin;|\bcommit;/);
  expect(UP.trim().endsWith("notify pgrst, 'reload schema';")).toBe(true);
});

test('the rollback drops exactly what the migration made, functions first, and nothing else', () => {
  for (const f of [...READS, ...WRITES, ...HELPERS]) expect(DOWN).toContain(`drop function if exists public.${f}(`);
  for (const t of TABLES) expect(DOWN).toContain(`drop table if exists public.${t}`);
  for (const m of DOWN.matchAll(/drop (?:table|function) if exists (?:public\.)?(\w+)/g)) expect(m[1]).toMatch(/^ab_/);
  expect(DOWN.indexOf('drop function')).toBeLessThan(DOWN.indexOf('drop table'));
});

test('the mock-lane baseline carries the tables and functions', () => {
  for (const t of TABLES) {
    expect(BASELINE).toContain(`create table public.${t} (`);
    expect(OBJECTS).toContain(`${t}.id:uuid`);
  }
  for (const f of [...READS, ...WRITES, ...HELPERS]) expect(BASELINE).toContain(`create function public.${f}(`);
});

test('teachers_coming_back is a weekly share in points: n = roster, s = 100 x takers, every week kept (bd-3kshar.6.3)', () => {
  const branch = (sql) => {
    const at = sql.indexOf("elsif p_metric_id = 'teachers_coming_back' then");
    return sql.slice(at, sql.indexOf('elsif p_metric_id', at + 10));
  };
  for (const b of [branch(UP), branch(BASELINE)]) {
    expect(b).toContain('roster as ( select t.arm, t.unit_id, t.block, count(*) as teachers from t');
    expect(b).toContain("generate_series(date_trunc('week', p_from::timestamp), p_to::timestamp, interval '1 week')");
    expect(b).toContain('ro.teachers as n');
    expect(b).toContain('(100.0 * coalesce(h.takers, 0))::double precision as s');
    expect(b).toContain('from roster ro cross join weeks left join hit h');
    expect(b).not.toContain('1 as n');
  }
});

// --- V1.10.15: child_came_back_7d, the quiz-door test's deciding measure (bd-9nb6s0.24.3) ---------------------------
const has = (f) => fs.existsSync(path.join(DIR, f));
const UP15 = has('V1.10.15__ab_tracker_child_came_back_7d.sql') ? read('V1.10.15__ab_tracker_child_came_back_7d.sql') : '';
const DOWN15 = has('ROLLBACK_V1.10.15__ab_tracker_child_came_back_7d.sql')
  ? read('ROLLBACK_V1.10.15__ab_tracker_child_came_back_7d.sql') : '';
const lastBranch = (sql, id) => {
  const at = sql.indexOf(`elsif p_metric_id = '${id}' then`);
  return at < 0 ? '' : sql.slice(at, sql.indexOf(' else raise exception', at));
};

test('V1.10.15 replaces the metric reader with every earlier measure plus child_came_back_7d, same grants', () => {
  expect(UP15).toContain('create or replace function public.ab_tracker_metric_rows(p_test_id text, p_metric_id text, p_from date, p_to date)');
  expect(UP15).toMatch(/language plpgsql stable security invoker set statement_timeout = '30s'/);
  for (const m of ['plan_fidelity', 'teachers_coming_back', 'child_quiz_objectives_secured', 'send_failures', 'child_came_back_7d']) {
    expect(UP15).toContain(`elsif p_metric_id = '${m}' then`.replace(`elsif p_metric_id = 'plan_fidelity'`, "if p_metric_id = 'plan_fidelity'"));
  }
  expect(UP15).toMatch(/revoke all on function public\.ab_tracker_metric_rows\(text, text, date, date\) from public, anon, authenticated/);
  expect(UP15).toMatch(/grant execute on function public\.ab_tracker_metric_rows\(text, text, date, date\) to service_role/);
  expect(UP15).not.toMatch(/\bbegin;|\bcommit;|insert into|delete from|truncate/);
  expect(UP15.trim().endsWith("notify pgrst, 'reload schema';")).toBe(true);
});

test('child_came_back_7d: one row per phone group and first-finish day, in points, only once the 7 days are over', () => {
  for (const b of [lastBranch(UP15, 'child_came_back_7d'), lastBranch(BASELINE, 'child_came_back_7d')]) {
    expect(b).not.toBe('');
    expect(b).toContain("v_kind = 'phone_group'");
    expect(b).toContain('from public.ab_assignment x');
    expect(b).toContain("when x.block ~ '^pg:[0-9a-f]{32}$' then substr(x.block, 4)::uuid");
    expect(b).toContain("+ 7 < (now() at time zone 'asia/karachi')::date"); // no partial follow-up is ever returned
    expect(b).toContain("qs.completed_at >= ((a.d0 + 1)::timestamp at time zone 'asia/karachi')");
    expect(b).toContain("qs.completed_at < ((a.d0 + 8)::timestamp at time zone 'asia/karachi')");
    expect(b).toContain("coalesce(q.meta->>'kind', '') <> 'practice'");
    expect(b).toContain('qs.invited_by_student_id is null');
    expect(b).toContain('100.0 * sum(kid.v) as s, 10000.0 * sum(kid.v) as ss');
    expect(b).toContain('having count(distinct kid.arm) = 1');
  }
});

test('the V1.10.15 rollback puts back the reader without child_came_back_7d, same grants', () => {
  expect(DOWN15).toContain('create or replace function public.ab_tracker_metric_rows(p_test_id text, p_metric_id text, p_from date, p_to date)');
  expect(DOWN15).not.toContain('child_came_back_7d');
  expect(DOWN15).toContain("elsif p_metric_id = 'send_failures' then");
  expect(DOWN15).toMatch(/grant execute on function public\.ab_tracker_metric_rows\(text, text, date, date\) to service_role/);
  expect(DOWN15).not.toMatch(/drop (table|function)/);
});

// --- V1.10.16: child_quiz_objectives_secured for a phone_group test (bd-ek4vxb.3) -----------------------------------
// ab_tracker_unit_teachers gives a phone_group test no rows, so the guard read zero. V1.10.16 adds a phone_group path
// ahead of the school/teacher one, which stays byte for byte as it was.
const UP16 = has('V1.10.16__ab_tracker_objectives_phone_group.sql') ? read('V1.10.16__ab_tracker_objectives_phone_group.sql') : '';
const DOWN16 = has('ROLLBACK_V1.10.16__ab_tracker_objectives_phone_group.sql')
  ? read('ROLLBACK_V1.10.16__ab_tracker_objectives_phone_group.sql') : '';
const PG = "elsif p_metric_id = 'child_quiz_objectives_secured' and v_kind = 'phone_group' then";
const pgBranch = (sql) => {
  const at = sql.indexOf(PG);
  return at < 0 ? '' : sql.slice(at, sql.indexOf("elsif p_metric_id = 'child_quiz_objectives_secured' then", at));
};

test('V1.10.16 keeps every measure and the school/teacher objectives path unchanged, same grants', () => {
  expect(UP16).toContain('create or replace function public.ab_tracker_metric_rows(p_test_id text, p_metric_id text, p_from date, p_to date)');
  expect(UP16).toMatch(/language plpgsql stable security invoker set statement_timeout = '30s'/);
  for (const m of ['teachers_coming_back', 'child_quiz_objectives_secured', 'send_failures', 'child_came_back_7d']) {
    expect(UP16).toContain(`elsif p_metric_id = '${m}' then`);
  }
  expect(lastBranch(UP16, 'child_quiz_objectives_secured')).toBe(lastBranch(UP15, 'child_quiz_objectives_secured'));
  expect(lastBranch(UP16, 'child_came_back_7d')).toBe(lastBranch(UP15, 'child_came_back_7d'));
  expect(UP16).toMatch(/grant execute on function public\.ab_tracker_metric_rows\(text, text, date, date\) to service_role/);
  expect(UP16).not.toMatch(/\bbegin;|\bcommit;|insert into|delete from|truncate/);
  expect(UP16.trim().endsWith("notify pgrst, 'reload schema';")).toBe(true);
});

test('objectives secured, phone_group: assigned children, after assignment, no practice quizzes, per group in points', () => {
  for (const b of [pgBranch(UP16), pgBranch(BASELINE)]) {
    expect(b).not.toBe('');
    expect(b).not.toContain('ab_tracker_unit_teachers'); // the helper gives a phone_group test nothing
    expect(b).toContain('from public.ab_assignment x');
    expect(b).toContain('x.test_id = p_test_id');
    expect(b).toContain("when x.block ~ '^pg:[0-9a-f]{32}$' then substr(x.block, 4)::uuid");
    expect(b).toContain('qs.student_id = a.student_id');
    expect(b).toContain('qs.created_at > a.assigned_at'); // the first quiz is played before the arm exists
    expect(b).toContain('qs.created_at >= v_from and qs.created_at < v_to');
    expect(b).toContain("coalesce(q.meta->>'kind', '') <> 'practice'");
    expect(b).toContain('qs.invited_by_student_id is null');
    expect(b).toContain('(qs.user_id is null or qs.user_id <> q.teacher_id)');
    expect(b).toContain("qq.external_id like 'tq:%'");
    expect(b).toContain('100.0 * avg(case when obj.secured then 1.0 else 0.0 end)');
    expect(b).toContain('having count(distinct kid.arm) = 1');
  }
});

test('the V1.10.16 rollback puts back the V1.10.15 reader, same grants', () => {
  expect(DOWN16).toContain('create or replace function public.ab_tracker_metric_rows(p_test_id text, p_metric_id text, p_from date, p_to date)');
  expect(DOWN16).not.toContain(PG);
  expect(DOWN16).toContain("elsif p_metric_id = 'child_came_back_7d' then");
  expect(DOWN16).toMatch(/grant execute on function public\.ab_tracker_metric_rows\(text, text, date, date\) to service_role/);
  expect(DOWN16).not.toMatch(/drop (table|function)/);
});
