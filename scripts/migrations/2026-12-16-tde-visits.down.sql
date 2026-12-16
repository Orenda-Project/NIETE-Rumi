-- 2026-12-16-tde-visits.down.sql  Rollback of the TDE visit recommendations (queue #490). Switch tde_visits off first.
-- Drops the ledger table, which is the tick's own output (the engine rebuilds every row from the reports on the next night).
-- NOT undone on purpose (no hard deletes): the visit.* rule rows of live-1 and the two app_settings rows are inert once the code is gone;
-- remove them by hand if wanted.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- destructive: reviewed (rollback) the ledger is the tick's own output; the tick rebuilds it
DROP TABLE IF EXISTS tde_visit_recommendations CASCADE;
COMMIT;
NOTIFY pgrst, 'reload schema';
