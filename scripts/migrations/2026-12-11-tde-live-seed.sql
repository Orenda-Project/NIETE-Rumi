-- 2026-12-11-tde-live-seed.sql  Seed the LIVE TDE config (queue #382, bead bd-epxj54.5). Idempotent. Run after 2026-12-11-tde-enrolments.sql.
-- Adds a new config version `live-1` (NOT active: v1, its rows, the standings and the `active` flag are untouched) holding only:
--   skill S1 "Children Questioning" (rank 1, the operator's own list: is_proposal false), and the map  fico_v6 D5 -> S1.
-- And the kill switch, OFF: app_settings tde_live = {"on": false, "config_version": "live-1"}. Nobody is enrolled by this file.
-- Nothing is deleted or updated. The canonical A-G list of v1 is never read by the gate.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

INSERT INTO tde_config_versions (version, active, note) VALUES ('live-1', false, 'live-1: the skills enrolled teachers are focused on in production, set by the operator. S1 Children Questioning only; fico_v6 D5 -> S1. Read by the focus gate behind app_settings tde_live; never the engine''s v1 A-G proposal.') ON CONFLICT (version) DO NOTHING;
INSERT INTO tde_skills (config_version, code, name_en, name_ur, description, rank, parent_code, is_proposal) VALUES ('live-1', 'S1', 'Children Questioning', NULL, NULL, 1, NULL, false) ON CONFLICT (config_version, code) DO NOTHING;
INSERT INTO tde_indicator_skill_map (config_version, rubric, indicator, skill_code, weight, confidence, note) VALUES ('live-1', 'fico_v6', 'D5', 'S1', 1.0, 'H', 'operator 11 Dec: S1 Children Questioning is focused on FICO v6 D5') ON CONFLICT (config_version, rubric, indicator, skill_code) DO NOTHING;
INSERT INTO app_settings (key, value, description) VALUES ('tde_live', '{"on": false, "config_version": "live-1"}'::jsonb, 'Teacher Development Engine kill switch (queue #382). on=true: enrolled teachers (tde_enrolments) get their focus from TDE instead of sd_focus. Off or absent: sd_focus only.') ON CONFLICT (key) DO NOTHING;

COMMIT;
