-- ROLLBACK V1.10.17 — put V1.10.13's ab_ledger_switch() back (bd-9nb6s0.24). The switch then reads ab_switch_auto
-- again (absent on production = every concluded test waits as pending). No table, no column, no row is touched.
-- One RPC call from the migration runner = one transaction; no BEGIN/COMMIT.

CREATE OR REPLACE FUNCTION public.ab_ledger_switch() RETURNS jsonb
  LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET statement_timeout = '15s'
  AS $$
DECLARE
  v_auto boolean;
  v_value jsonb;
  v_sql text;
  v_flipped integer := 0;
  v_pending integer := 0;
  v_n integer;
  r record;
BEGIN
  SELECT (s.value = 'true'::jsonb) INTO v_auto FROM public.app_settings s WHERE s.key = 'ab_switch_auto';
  v_auto := coalesce(v_auto, false);

  FOR r IN SELECT c.test_id, c.switch_key, c.winner
             FROM public.ab_card_lock c
            WHERE c.status = 'concluded' AND c.switch_key is not null AND c.winner is not null
              AND c.switch_state is distinct from 'flipped'
            ORDER BY c.test_id  -- no row lock: the cron has one caller per slot, and each UPDATE below locks its row
  LOOP
    v_value := jsonb_build_object('winner', r.winner, 'test_id', r.test_id);
    v_sql := format('INSERT INTO public.app_settings (key, value, description) VALUES (%L, %L::jsonb, %L) '
                    'ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();',
                    r.switch_key, v_value::text, 'A/B switch: ' || r.test_id || ' concluded; its winner serves everyone.');
    IF v_auto THEN
      EXECUTE v_sql;
      UPDATE public.ab_card_lock AS c
         SET switch_state = 'flipped', switch_sql = v_sql, switched_at = now(), updated_at = now()
       WHERE c.test_id = r.test_id;
      v_flipped := v_flipped + 1;
    ELSE
      UPDATE public.ab_card_lock AS c
         SET switch_state = 'pending', switch_sql = v_sql, updated_at = now()
       WHERE c.test_id = r.test_id AND c.switch_state IS NULL;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      v_pending := v_pending + v_n;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('flipped', v_flipped, 'pending', v_pending, 'auto', v_auto);
END;
$$;

REVOKE ALL ON FUNCTION public.ab_ledger_switch() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_ledger_switch() TO service_role;

NOTIFY pgrst, 'reload schema';
