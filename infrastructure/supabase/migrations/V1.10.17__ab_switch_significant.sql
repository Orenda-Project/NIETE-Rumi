-- V1.10.17 — the A/B switch moves to the winner by itself, but only on a significant call (bd-9nb6s0.24, epic
-- bd-9nb6s0). Needs V1.10.13. Replaces ab_ledger_switch() only: no table, no column.
--
-- WHY. V1.10.13 flipped EVERY concluded test once app_settings ab_switch_auto was true: ties, guard failures and
-- bandits included. Operator decision 1 Dec: a test moves by itself only when all of these hold, else it waits as
-- pending with its SQL for a person, exactly as before:
--   1. the global flag auto_switch_significant_enabled is JSON true. This migration does not create it: absent = off.
--      Turning it on is a production setting and needs the A/B infra owner's go. ab_switch_auto is no longer read.
--   2. the test is not a bandit (3+ distinct arms assigned, or an ab_bandit:<test_id> weights row).
--   3. the call crossed the band: roll_out, roll_out_learning_unproven or b_worse.
--   4. on b_worse, the winner is the default arm the card declared at freeze (everyone goes back to A).
--   5. the card opted in: auto_switch: yes on the card writes app_settings ab_auto_switch:<test_id> = true.
-- DRY RUN. While the flag is off, a test that passes 2-5 is held with why = auto_off and would_switch = true, so the
-- cron tells its owner "this would have switched"; nobody moves.
-- OWNER NOTICE. Every moved test and every newly held test comes back with owner, test, winner, call, why and, for a
-- move, undo_sql: it sets the switch_key back to its value before the move (JSON null when there was none; the
-- serving code reads a null value as no switch). It is never executed here. The cron logs one owner notice per move
-- and per dry run.
-- Returns {flipped, pending, auto, flipped_tests, held}; held lists only tests that became pending in this run.
-- WRITES (15 s): ab_card_lock (switch columns) and app_settings (the switch_key row, only on a move).
-- DATA CLASSIFICATION (D6): '[Internal]'. owner is a role or team label, never a phone or email.
-- SECURITY. service_role only; function SECURITY INVOKER.
-- IDEMPOTENT. CREATE OR REPLACE. Rollback: ROLLBACK_V1.10.17__ab_switch_significant.sql (V1.10.13's function back).
-- One RPC call from the migration runner = one transaction; no BEGIN/COMMIT.

CREATE OR REPLACE FUNCTION public.ab_ledger_switch() RETURNS jsonb
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET statement_timeout = '15s'
  AS $$
DECLARE
  v_auto boolean;
  v_opt boolean;
  v_arms integer;
  v_bandit boolean;
  v_sig boolean;
  v_default_ok boolean;
  v_would boolean;
  v_why text;
  v_prev jsonb;
  v_undo text;
  v_value jsonb;
  v_sql text;
  v_flipped integer := 0;
  v_pending integer := 0;
  v_flipped_tests jsonb := '[]'::jsonb;
  v_held jsonb := '[]'::jsonb;
  v_n integer;
  r record;
BEGIN
  SELECT (s.value = 'true'::jsonb) INTO v_auto FROM public.app_settings s WHERE s.key = 'auto_switch_significant_enabled';
  v_auto := coalesce(v_auto, false);

  FOR r IN SELECT c.test_id, c.switch_key, c.winner, c.call, c.owner, c.default_arm
             FROM public.ab_card_lock c
            WHERE c.status = 'concluded' AND c.switch_key is not null AND c.winner is not null
              AND c.switch_state is distinct from 'flipped'
            ORDER BY c.test_id
  LOOP
    SELECT count(distinct a.arm) INTO v_arms FROM public.ab_assignment a WHERE a.test_id = r.test_id;
    v_bandit := v_arms >= 3 OR EXISTS (SELECT 1 FROM public.app_settings s WHERE s.key = 'ab_bandit:' || r.test_id);
    v_sig := coalesce(r.call in ('roll_out', 'roll_out_learning_unproven', 'b_worse'), false);
    v_default_ok := NOT coalesce(r.call = 'b_worse' and r.winner is distinct from r.default_arm, false);
    v_opt := NULL;
    SELECT (s.value = 'true'::jsonb) INTO v_opt FROM public.app_settings s WHERE s.key = 'ab_auto_switch:' || r.test_id;
    v_opt := coalesce(v_opt, false);
    v_would := NOT v_bandit AND v_sig AND v_default_ok AND v_opt;

    v_why := CASE WHEN NOT v_auto THEN 'auto_off'
                  WHEN v_bandit THEN 'bandit'
                  WHEN NOT v_sig THEN 'not_significant'
                  WHEN NOT v_default_ok THEN 'winner_not_default'
                  WHEN NOT v_opt THEN 'not_opted_in'
                  ELSE NULL END;

    v_value := jsonb_build_object('winner', r.winner, 'test_id', r.test_id);
    v_sql := format('INSERT INTO public.app_settings (key, value, description) VALUES (%L, %L::jsonb, %L) '
                    'ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();',
                    r.switch_key, v_value::text, 'A/B switch: ' || r.test_id || ' concluded; its winner serves everyone.');

    IF v_why is null THEN
      v_prev := NULL;
      SELECT s.value INTO v_prev FROM public.app_settings s WHERE s.key = r.switch_key;
      v_undo := format('UPDATE public.app_settings SET value = %L::jsonb, updated_at = now() WHERE key = %L;',
                       coalesce(v_prev, 'null'::jsonb)::text, r.switch_key);
      EXECUTE v_sql;
      UPDATE public.ab_card_lock AS c
         SET switch_state = 'flipped', switch_sql = v_sql, switched_at = now(), updated_at = now()
       WHERE c.test_id = r.test_id;
      v_flipped := v_flipped + 1;
      v_flipped_tests := v_flipped_tests || jsonb_build_object('test_id', r.test_id, 'owner', r.owner,
        'switch_key', r.switch_key, 'winner', r.winner, 'call', r.call, 'undo_sql', v_undo);
    ELSE
      UPDATE public.ab_card_lock AS c
         SET switch_state = 'pending', switch_sql = v_sql, updated_at = now()
       WHERE c.test_id = r.test_id AND c.switch_state IS NULL;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      v_pending := v_pending + v_n;
      IF v_n > 0 THEN
        v_held := v_held || jsonb_build_object('test_id', r.test_id, 'owner', r.owner, 'switch_key', r.switch_key,
          'winner', r.winner, 'call', r.call, 'why', v_why, 'would_switch', v_would);
      END IF;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('flipped', v_flipped, 'pending', v_pending, 'auto', v_auto, 'flipped_tests', v_flipped_tests, 'held', v_held);
END;
$$;

REVOKE ALL ON FUNCTION public.ab_ledger_switch() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_ledger_switch() TO service_role;

NOTIFY pgrst, 'reload schema';
