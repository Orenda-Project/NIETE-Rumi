-- 2026-12-11-tde-live-seed.down.sql  Rollback of 2026-12-11-tde-live-seed.sql, without a hard delete (D9): switch TDE OFF and retire the enrolments.
-- The seeded config rows (config version live-1, skill S1, the D5 -> S1 map row) are inert data: nothing reads them while tde_live is off, so they stay.
-- Order: run this, then 2026-12-11-tde-enrolments.down.sql if the table itself should go too.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
UPDATE app_settings SET value = jsonb_set(COALESCE(value, '{}'::jsonb), '{on}', 'false'::jsonb) WHERE key = 'tde_live';
UPDATE tde_enrolments SET is_active = false, note = COALESCE(note || ' | ', '') || 'retired by 2026-12-11-tde-live-seed.down.sql' WHERE config_version = 'live-1' AND is_active;
COMMIT;
