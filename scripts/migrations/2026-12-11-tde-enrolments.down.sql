-- 2026-12-11-tde-enrolments.down.sql  Rollback: drops ONLY tde_enrolments (no live table is touched). The gate then finds nobody enrolled... but tde_live
-- should be switched off first (app_settings key tde_live) because a missing table makes the gate fail closed (no focus) while tde_live is on.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DROP TABLE IF EXISTS tde_enrolments CASCADE;
COMMIT;
NOTIFY pgrst, 'reload schema';
