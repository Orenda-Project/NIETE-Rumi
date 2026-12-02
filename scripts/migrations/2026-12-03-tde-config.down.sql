-- 2026-12-03-tde-config.down.sql  Rollback: drops ONLY the tde_ tables this migration created (no live table is touched). Generated.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
DROP TABLE IF EXISTS tde_engine_events CASCADE;
DROP TABLE IF EXISTS tde_focus CASCADE;
DROP TABLE IF EXISTS tde_skill_standing CASCADE;
DROP TABLE IF EXISTS tde_skill_readings CASCADE;
DROP TABLE IF EXISTS tde_engine_rules CASCADE;
DROP TABLE IF EXISTS tde_source_weights CASCADE;
DROP TABLE IF EXISTS tde_level_bands CASCADE;
DROP TABLE IF EXISTS tde_training_skill_map CASCADE;
DROP TABLE IF EXISTS tde_indicator_skill_map CASCADE;
DROP TABLE IF EXISTS tde_skills CASCADE;
DROP TABLE IF EXISTS tde_config_versions CASCADE;
COMMIT;
NOTIFY pgrst, 'reload schema';
