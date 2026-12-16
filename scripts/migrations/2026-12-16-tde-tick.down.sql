-- 2026-12-16-tde-tick.down.sql  Rollback of the TDE tick (queue #489). Switch tde_live (or the worker's tick) off first.
-- Drops the snapshot table and the three tick columns of tde_engine_events, and puts the two v1 CHECKs back.
-- NOT undone on purpose (no hard deletes): the live-1 config rows (bands, weights, rules) and the app_settings row tde_act are inert once the
-- tick code is gone; remove them by hand if wanted. The restored CHECKs are NOT VALID: they apply to every new row, and a row the tick
-- wrote (a new event type, or dry_run false) is tolerated, so the rollback never has to delete the tick's own output.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- destructive: reviewed (rollback) the snapshot table is the tick's own output; the engine rebuilds it from the reports
DROP TABLE IF EXISTS tde_tick_snapshots CASCADE;

DROP INDEX IF EXISTS tde_engine_events_tick_key;
ALTER TABLE tde_engine_events DROP CONSTRAINT IF EXISTS tde_engine_events_event_type_check;
ALTER TABLE tde_engine_events ADD CONSTRAINT tde_engine_events_event_type_check CHECK (event_type IN ('focus_set','focus_hold','focus_cleared','focus_switched','regression_queued','nudge_training','escalate_coach','no_focus')) NOT VALID;
ALTER TABLE tde_engine_events DROP CONSTRAINT IF EXISTS tde_engine_events_dry_run_only;
ALTER TABLE tde_engine_events ADD CONSTRAINT tde_engine_events_dry_run_only CHECK (dry_run) NOT VALID;

-- destructive: reviewed (rollback) these three columns exist only for the tick's upsert key
ALTER TABLE tde_engine_events DROP COLUMN IF EXISTS skill_key;
-- destructive: reviewed (rollback)
ALTER TABLE tde_engine_events DROP COLUMN IF EXISTS rule_key;
-- destructive: reviewed (rollback)
ALTER TABLE tde_engine_events DROP COLUMN IF EXISTS tick_date;
COMMIT;
NOTIFY pgrst, 'reload schema';
