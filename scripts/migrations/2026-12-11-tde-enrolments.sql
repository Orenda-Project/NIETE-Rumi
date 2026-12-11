-- 2026-12-11-tde-enrolments.sql  Teacher Development Engine (TDE) enrolment: which teacher is on which skill, since when (queue #382, bead bd-epxj54.5).
--
-- WHAT: ONE new table, tde_enrolments. Additive only: no live table, column, function, policy or code path is touched; the 11 tde_ tables of
--   2026-12-03-tde-config.sql are not altered (the config version `live-1` is seeded by 2026-12-11-tde-live-seed.sql).
-- NO foreign key into a live table: teacher_id is a soft reference to users.id (the same decision as tde_skill_readings, 2 Dec), so the
--   migration takes no lock on users and a live write never checks a tde_ row. The only FK is tde_ to tde_ (config_version, skill_code).
-- WHY: before the Digital Coach and the coach-visit (HITL) report send a focused prompt they ask TDE: teacher -> skill -> its FICO indicator.
--   Phase 1 enrols only the operator's own test account. Gate: bot/shared/services/teacher-development/tde-gate.js, behind app_settings `tde_live`.
-- DATA STANDARDS: D1 uuid pk, D2 CHECKs, D3 FK + NOT NULL, D4/D6 sensitivity label per column (COMMENT), D5 created_at/updated_at timestamptz,
--   D7 owner + steward in the table COMMENT, D8 file in scripts/migrations, D17 companion .down.sql. Teachers are keyed by users.id only: no name, no phone.
-- SAFETY: RLS on, no policies: only the service role reads or writes. Re-runnable (IF NOT EXISTS). lock_timeout 3s.
-- AFTER: notify pgrst, 'reload schema';

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS tde_enrolments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL,
  config_version text NOT NULL,
  skill_code text NOT NULL,
  since date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Karachi')::date),
  is_active boolean NOT NULL DEFAULT true,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (config_version, skill_code) REFERENCES tde_skills (config_version, code)
);
CREATE UNIQUE INDEX IF NOT EXISTS tde_enrolments_one_active_per_teacher ON tde_enrolments (teacher_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS tde_enrolments_version_active ON tde_enrolments (config_version) WHERE is_active;
ALTER TABLE tde_enrolments ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE tde_enrolments IS 'Which teacher is enrolled in the Teacher Development Engine, on which skill, since when (one active row per teacher). | owner: ICT / Teacher development (Rumi team) | steward: Hataf Atif | sensitivity: Internal';
COMMENT ON COLUMN tde_enrolments.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN tde_enrolments.teacher_id IS '[Internal] users.id of the teacher (soft reference, no FK: no lock on users, nothing live checks this table).';
COMMENT ON COLUMN tde_enrolments.config_version IS '[Internal] Config version the skill belongs to (e.g. live-1); the gate reads the one named by app_settings tde_live.';
COMMENT ON COLUMN tde_enrolments.skill_code IS '[Internal] The skill the teacher is working on (FK with config_version to tde_skills).';
COMMENT ON COLUMN tde_enrolments.since IS '[Internal] The day the teacher began the skill (Asia/Karachi day by default); shown to the teacher as "since <date>".';
COMMENT ON COLUMN tde_enrolments.is_active IS '[Internal] False = not enrolled any more (kept for the record, never deleted).';
COMMENT ON COLUMN tde_enrolments.note IS '[Internal] Why, who enrolled, which experiment arm.';
COMMENT ON COLUMN tde_enrolments.created_at IS '[Internal] Row created (UTC).';
COMMENT ON COLUMN tde_enrolments.updated_at IS '[Internal] Row last updated (UTC).';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'update_updated_at_column') AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tde_enrolments_set_updated_at') THEN CREATE TRIGGER tde_enrolments_set_updated_at BEFORE UPDATE ON tde_enrolments FOR EACH ROW EXECUTE FUNCTION update_updated_at_column(); END IF; END $$;

COMMIT;
NOTIFY pgrst, 'reload schema';
