'use strict';
/**
 * V1.10.17 — the A/B switch moves to the winner by itself, but only on a significant call (bd-9nb6s0.24).
 * SQL-text contract test (no database). V1.10.13's ab_ledger_switch flipped EVERY concluded test once app_settings
 * ab_switch_auto was true: ties, guard failures and bandits included. V1.10.17 replaces it: the move is automatic only
 * when the NEW flag auto_switch_significant_enabled is JSON true (absent = off), the call crossed the band
 * (roll_out, roll_out_learning_unproven, b_worse) and the test is not a bandit (3+ arms, or an ab_bandit:<test> row).
 * Everything else waits as pending with its SQL, as before.
 */
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '../../infrastructure/supabase/migrations');
const flat = (s) => s.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();
const read = (f) => flat(fs.readFileSync(path.join(DIR, f), 'utf8'));
const UP = read('V1.10.17__ab_switch_significant.sql');
const DOWN = read('ROLLBACK_V1.10.17__ab_switch_significant.sql');
const V13 = read('V1.10.13__ab_switch.sql');

function body(sql, name) {
  const at = sql.indexOf(`create or replace function public.${name}(`);
  if (at < 0) return '';
  const open = sql.indexOf('$$', at);
  return sql.slice(at, sql.indexOf('$$', open + 2) + 2);
}
const SW = body(UP, 'ab_ledger_switch');

test('replaces only ab_ledger_switch: no table, no column, no other function', () => {
  expect(SW).not.toBe('');
  expect(UP).not.toMatch(/create table|alter table|drop /);
  expect([...UP.matchAll(/create or replace function public\.(\w+)/g)].map((m) => m[1])).toEqual(['ab_ledger_switch']);
});

test('a 15 s write that touches only ab_card_lock and app_settings, never deletes', () => {
  expect(SW).toMatch(/returns jsonb language plpgsql volatile security invoker set statement_timeout = '15s'/);
  for (const m of SW.matchAll(/(?:insert into|(?<!do )update|delete from) (?:public\.)?(\w+)/g)) {
    expect(['ab_card_lock', 'app_settings']).toContain(m[1]);
  }
  expect(SW).not.toMatch(/delete from/);
});

test('the auto move reads the NEW flag, JSON true only, absent = off; the old ab_switch_auto is no longer read', () => {
  expect(SW).toContain("s.key = 'auto_switch_significant_enabled'");
  expect(SW).toContain("'true'::jsonb");
  expect(SW).toContain('coalesce(v_auto, false)');
  expect(SW).not.toContain("'ab_switch_auto'");
  expect(UP).not.toMatch(/insert into (public\.)?app_settings[^;]*'auto_switch_significant_enabled'/);
});

test('moves only on a significant call: roll_out, roll_out_learning_unproven or b_worse', () => {
  expect(SW).toMatch(/r\.call in \('roll_out', 'roll_out_learning_unproven', 'b_worse'\)/);
  for (const notSig of ['guard_failed', 'no_bar', 'no_difference', 'hold', 'keep_going']) {
    expect(SW).not.toContain(`'${notSig}'`);
  }
});

test('never moves a bandit: 3+ distinct arms, or an ab_bandit:<test_id> weights row', () => {
  expect(SW).toMatch(/count\(distinct a\.arm\)/);
  expect(SW).toContain('from public.ab_assignment a where a.test_id = r.test_id');
  expect(SW).toMatch(/v_arms >= 3/);
  expect(SW).toContain("'ab_bandit:' || r.test_id");
});

test('the order of refusals: flag off, then bandit, then not significant; each is a held reason', () => {
  const off = SW.indexOf("'auto_off'");
  const bandit = SW.indexOf("'bandit'");
  const notSig = SW.indexOf("'not_significant'");
  expect(off).toBeGreaterThan(0);
  expect(bandit).toBeGreaterThan(off);
  expect(notSig).toBeGreaterThan(bandit);
});

test('still: concluded tests with a switch key and a winner, never one already flipped; pending keeps its SQL', () => {
  for (const s of ["c.status = 'concluded'", 'c.switch_key is not null', 'c.winner is not null',
    "c.switch_state is distinct from 'flipped'", "switch_state = 'pending'", "switch_state = 'flipped'",
    'switch_sql = v_sql', "c.switch_state is null"]) expect(SW).toContain(s);
  expect(SW).toMatch(/jsonb_build_object\('winner', r\.winner, 'test_id', r\.test_id\)/);
});

test('returns what moved and what was held (newly), so the cron can log each test', () => {
  expect(SW).toMatch(/jsonb_build_object\('flipped', v_flipped, 'pending', v_pending, 'auto', v_auto, 'flipped_tests', v_flipped_tests, 'held', v_held\)/);
});

test('only service_role may call it; one transaction; PostgREST reloads', () => {
  expect(UP).toMatch(/revoke all on function public\.ab_ledger_switch\(\) from public, anon, authenticated/);
  expect(UP).toMatch(/grant execute on function public\.ab_ledger_switch\(\) to service_role/);
  expect(UP).not.toMatch(/\bbegin;|\bcommit;/);
  expect(UP.trim().endsWith("notify pgrst, 'reload schema';")).toBe(true);
});

test('the rollback puts V1.10.13 ab_ledger_switch back exactly, and touches nothing else', () => {
  expect(body(DOWN, 'ab_ledger_switch')).toBe(body(V13, 'ab_ledger_switch'));
  // outside the function (whose body carries V1.10.13's switch_sql format string) the rollback writes nothing
  expect(DOWN.replace(body(DOWN, 'ab_ledger_switch'), '')).not.toMatch(/drop table|drop column|delete from|insert into/);
  expect(DOWN).toMatch(/grant execute on function public\.ab_ledger_switch\(\) to service_role/);
  expect(DOWN.trim().endsWith("notify pgrst, 'reload schema';")).toBe(true);
});

// Operator decision 1 Dec (bd-9nb6s0.24): per-test opt-in, a dry run while the flag is off, an owner notice on each.
test('a test moves only when its card opted in: the ab_auto_switch:<test_id> row is JSON true', () => {
  expect(SW).toContain("'ab_auto_switch:' || r.test_id");
  expect(SW).toContain("'not_opted_in'");
  expect(SW.indexOf("'not_opted_in'")).toBeGreaterThan(SW.indexOf("'not_significant'"));
});

test('b_worse moves only to the default arm the card declared before the read', () => {
  expect(SW).toMatch(/r\.call = 'b_worse' and r\.winner is distinct from r\.default_arm/);
  expect(SW).toContain("'winner_not_default'");
});

test('dry run: with the flag off, a test that would have moved is held with would_switch true, nobody moves', () => {
  expect(SW).toMatch(/'would_switch', v_would/);
  const at = SW.indexOf('if v_why is null then');
  expect(at).toBeGreaterThan(0);
  expect(SW.slice(0, at)).not.toContain('execute v_sql');
});

test('each moved or held test carries the owner notice: owner, test, what moved, why, how to undo', () => {
  for (const k of ["'owner', r.owner", "'switch_key', r.switch_key", "'winner', r.winner", "'call', r.call",
    "'undo_sql', v_undo"]) expect(SW).toContain(k);
  expect(SW).toMatch(/v_undo := (case|format)/);
});
