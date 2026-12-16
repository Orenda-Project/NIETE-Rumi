-- 2026-12-16-tde-visits.sql  TDE v2 part 2: HITL visit recommendations (queue #490). Run after 2026-12-16-tde-tick.sql.
--
-- WHAT:
--   1. ONE new table, tde_visit_recommendations: the visit ledger. The nightly tick decides, per teacher, whether a HITL visit (coach or principal)
--      is needed and why; one OPEN row per teacher and config version holds who (teacher_id), why (primary_reason + every current reason), due date
--      and status. The row closes (status done) when a HITL observation of that teacher lands after it was opened. Routing to the coach (leader_schools)
--      or the principal (school) is done when the list is READ, not stored here.
--   2. Config rows for the live version `live-1`: the visit rules (which reasons are on, Y days without a HITL, the due days per reason, routing,
--      leader list order). Every number the operator has not decided is a PROPOSAL and a row, never a constant in code.
--   3. app_settings tde_visits = {"on": false} and tde_visit_notice = {"on": false}: both switches OFF. Nobody gets a row, sees a list or is messaged by this file.
-- Additive only: no live (non-tde_) table, column, function or policy is touched. Teachers are keyed by users.id only: no name, no phone.
-- DATA STANDARDS: D1 uuid pk, D2 CHECKs, D3 FK + NOT NULL on tde_ to tde_ links (teacher_id and closed_by_session_id stay soft references), D4/D6 sensitivity
--   label per column (COMMENT), D5 created_at/updated_at timestamptz, D7 owner + steward in the table COMMENT, D8 file in scripts/migrations, D17 companion .down.sql.
-- SAFETY: RLS on, no policies (service role only). Re-runnable (IF NOT EXISTS / ON CONFLICT DO NOTHING). lock_timeout 3s.
-- AFTER: notify pgrst, 'reload schema';

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS tde_visit_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_version text NOT NULL REFERENCES tde_config_versions(version) ON UPDATE CASCADE,
  teacher_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'cancelled')),
  primary_reason text NOT NULL CHECK (primary_reason IN ('escalate_coach', 'severe_slip', 'inactive', 'new_focus', 'no_hitl', 'low_confidence')),
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(reasons) = 'array'),
  due_on date NOT NULL,
  opened_on date NOT NULL,
  last_seen_on date NOT NULL,
  closed_at timestamptz,
  closed_by_session_id uuid,
  notified_at timestamptz,
  run_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tde_visit_recommendations_one_open ON tde_visit_recommendations (config_version, teacher_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS tde_visit_recommendations_open_due ON tde_visit_recommendations (status, due_on);
CREATE INDEX IF NOT EXISTS tde_visit_recommendations_teacher ON tde_visit_recommendations (teacher_id, created_at DESC);
ALTER TABLE tde_visit_recommendations ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE tde_visit_recommendations IS 'OUTPUT. The visit ledger: one open row per teacher saying a HITL visit (coach or principal) is recommended, why, and by when. Written by the nightly TDE tick; closed when a HITL observation lands. | owner: ICT / Teacher development (Rumi team) | steward: Hataf Atif | sensitivity: PII (teacher_id)';
COMMENT ON COLUMN tde_visit_recommendations.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN tde_visit_recommendations.config_version IS '[Internal] Config version the tick ran under (e.g. live-1).';
COMMENT ON COLUMN tde_visit_recommendations.teacher_id IS '[PII] users.id of the teacher to visit (pseudonymous uuid; never a name or phone). Soft reference: no FK into users.';
COMMENT ON COLUMN tde_visit_recommendations.status IS '[Internal] open = a visit is recommended; done = a HITL observation landed after the row was opened; cancelled = withdrawn by hand.';
COMMENT ON COLUMN tde_visit_recommendations.primary_reason IS '[Internal] The most urgent reason: escalate_coach, severe_slip, inactive, new_focus, no_hitl or low_confidence.';
COMMENT ON COLUMN tde_visit_recommendations.reasons IS '[Internal] Every current reason, most urgent first: [{code, skill_code, detail, first_seen_on}]. A later night adds reasons to the open row.';
COMMENT ON COLUMN tde_visit_recommendations.due_on IS '[Internal] Pakistan date the visit is due; the earliest due date of any reason kept on the row.';
COMMENT ON COLUMN tde_visit_recommendations.opened_on IS '[Internal] Pakistan date of the tick that opened the row.';
COMMENT ON COLUMN tde_visit_recommendations.last_seen_on IS '[Internal] Pakistan date of the last tick that still wanted the visit.';
COMMENT ON COLUMN tde_visit_recommendations.closed_at IS '[Internal] When the HITL observation that closed the row was created (UTC); null while open.';
COMMENT ON COLUMN tde_visit_recommendations.closed_by_session_id IS '[Internal] coaching_sessions.id of the HITL observation that closed the row. Soft reference.';
COMMENT ON COLUMN tde_visit_recommendations.notified_at IS '[Internal] When the coach was told on WhatsApp (UTC); null = never. Stays null while tde_visit_notice is off.';
COMMENT ON COLUMN tde_visit_recommendations.run_id IS '[Internal] The nightly run that last wrote it.';
COMMENT ON COLUMN tde_visit_recommendations.created_at IS '[Internal] Row created (UTC): the moment a HITL observation must follow to close it.';
COMMENT ON COLUMN tde_visit_recommendations.updated_at IS '[Internal] Row last updated (UTC).';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'update_updated_at_column') AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tde_visit_recommendations_set_updated_at') THEN CREATE TRIGGER tde_visit_recommendations_set_updated_at BEFORE UPDATE ON tde_visit_recommendations FOR EACH ROW EXECUTE FUNCTION update_updated_at_column(); END IF; END $$;

-- the visit rules of live-1 (PROPOSALS: change a row, not the code)
INSERT INTO tde_engine_rules (config_version, rule_key, rule_value, description) VALUES
  ('live-1', 'visit.enabled', 'true'::jsonb, 'The nightly tick decides needs_visit and a reason per teacher. false = nobody needs a visit.'),
  ('live-1', 'visit.reasons', '["escalate_coach","severe_slip","inactive","new_focus","no_hitl","low_confidence"]'::jsonb, 'Which of the six candidate reasons can flag a visit, most urgent first. Remove one to turn it off.'),
  ('live-1', 'visit.no_hitl_days', '21'::jsonb, 'No HITL visit (by any coach or principal) in this many days, or never visited, flags a visit (proposal Y = 21, the picker''s recent band).'),
  ('live-1', 'visit.low_confidence_below', '0.8'::jsonb, 'The standing of the focus skill (else the best-read skill) rests on too few readings when its confidence is below this (0.8 = fewer than 4 of 5 readings).'),
  ('live-1', 'visit.due_days', '{"escalate_coach":3,"severe_slip":3,"inactive":7,"new_focus":7,"no_hitl":7,"low_confidence":14,"default":7}'::jsonb, 'Days from the night the visit is recommended to its due date, per reason; the soonest of the reasons on the row wins.'),
  ('live-1', 'visit.routing', '"both"'::jsonb, 'Who sees a row when a school has a coach and a principal: both (default), coach, or principal.'),
  ('live-1', 'visit.leader_order', '"any_hitl"'::jsonb, 'The self-schedule list after the recommended visits: any_hitl = oldest last HITL observation by anyone first (never observed on top); own = oldest by this leader''s own visits.')
ON CONFLICT (config_version, rule_key) DO NOTHING;

-- the switches, OFF
INSERT INTO app_settings (key, value, description) VALUES
  ('tde_visits', '{"on": false}'::jsonb, 'TDE visit recommendations (queue #490). Off: no ledger rows are written, no coach or principal sees a list or a changed order. {"on": true, "teachers": [users.id], "coaches": [users.id]}: the tick writes rows for those teachers and only those leaders see them (no "teachers" key = every enrolled teacher; no "coaches" key = every leader; [] = nobody).'),
  ('tde_visit_notice', '{"on": false}'::jsonb, 'WhatsApp notice to a coach about a recommended visit (queue #490). Built dark: nothing is sent until on is true AND "template" names an approved template. No template has been submitted to Meta.')
ON CONFLICT (key) DO NOTHING;

COMMIT;
NOTIFY pgrst, 'reload schema';
