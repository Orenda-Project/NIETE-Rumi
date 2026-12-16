-- 2026-12-16-tde-tick.sql  TDE v2: the nightly tick (queue #489).
--
-- WHAT:
--   1. tde_engine_events (0 rows on prod when written): ADD tick_date, rule_key, skill_key and a UNIQUE key on
--      (config_version, teacher_id, tick_date, rule_key, skill_key) so a re-run of the same night upserts instead of piling up;
--      widen the event_type CHECK for the tick's five new decisions; DROP the dry_run-only CHECK (a teacher on tde_act acts, so her events are real).
--   2. ONE new table, tde_tick_snapshots: the engine state of one teacher after one nightly tick. The next night starts from the snapshot of an
--      EARLIER date (so a re-run is idempotent), and a teacher whose decisions are only dry (tde_act off) keeps her state here, because tde_focus is not written for her.
--   3. Config rows for the live version `live-1`: the v1 level bands, source weights and engine rules are COPIED (INSERT .. SELECT, v1 untouched),
--      then the tick's rules are added. Every number the operator has not decided is a PROPOSAL and a row here, never a constant in code.
--   4. app_settings tde_act = {"on": false}: the switch that lets a decision act. Nobody is enrolled or acted for by this file.
-- Additive only: no live (non-tde_) table, column, function, policy or code path is touched. Teachers are keyed by users.id only: no name, no phone.
-- DATA STANDARDS: D1 uuid pk, D2 CHECKs, D3 FK + NOT NULL on tde_ to tde_ links (teacher_id stays a soft reference to users.id), D4/D6 sensitivity label per column
--   (COMMENT), D5 created_at/updated_at timestamptz, D7 owner + steward in the table COMMENT, D8 file in scripts/migrations, D17 companion .down.sql.
-- SAFETY: RLS on, no policies (service role only). Re-runnable (IF NOT EXISTS / ON CONFLICT DO NOTHING). lock_timeout 3s.
-- AFTER: notify pgrst, 'reload schema';

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- 1. tde_engine_events: the upsert key and the new decisions
ALTER TABLE tde_engine_events ADD COLUMN IF NOT EXISTS tick_date date;
ALTER TABLE tde_engine_events ADD COLUMN IF NOT EXISTS rule_key text;
ALTER TABLE tde_engine_events ADD COLUMN IF NOT EXISTS skill_key text NOT NULL DEFAULT '';
COMMENT ON COLUMN tde_engine_events.tick_date IS '[Internal] The Pakistan date of the nightly tick that made this decision (null for rows written before the tick existed).';
COMMENT ON COLUMN tde_engine_events.rule_key IS '[Internal] The engine rule that made it (focus.pick, hold, regression, stuck, nudge, inactivity, maintenance, coach_window, recalibration).';
COMMENT ON COLUMN tde_engine_events.skill_key IS '[Internal] skill_code, or an empty string when the event is about no skill: part of the upsert key (a unique key cannot hold a null).';
ALTER TABLE tde_engine_events DROP CONSTRAINT IF EXISTS tde_engine_events_event_type_check;
ALTER TABLE tde_engine_events ADD CONSTRAINT tde_engine_events_event_type_check CHECK (event_type IN (
  'focus_set','focus_hold','focus_cleared','focus_switched','regression_queued','nudge_training','escalate_coach','no_focus',
  'inactive','maintenance_entered','coach_window_opened','skill_rested','recalibrated'));
ALTER TABLE tde_engine_events DROP CONSTRAINT IF EXISTS tde_engine_events_dry_run_only;
CREATE UNIQUE INDEX IF NOT EXISTS tde_engine_events_tick_key ON tde_engine_events (config_version, teacher_id, tick_date, rule_key, skill_key);

-- 2. tde_tick_snapshots: the engine state after each nightly tick
CREATE TABLE IF NOT EXISTS tde_tick_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_version text NOT NULL REFERENCES tde_config_versions(version) ON UPDATE CASCADE,
  teacher_id uuid NOT NULL,
  tick_date date NOT NULL,
  skill_code text,
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  standings jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_dry_run boolean NOT NULL DEFAULT true,
  run_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (config_version, teacher_id, tick_date),
  FOREIGN KEY (config_version, skill_code) REFERENCES tde_skills (config_version, code)
);
CREATE INDEX IF NOT EXISTS tde_tick_snapshots_teacher ON tde_tick_snapshots (teacher_id, tick_date DESC);
ALTER TABLE tde_tick_snapshots ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE tde_tick_snapshots IS 'OUTPUT. One teacher''s engine state after one nightly tick (focus, clocks, cleared marks, queue, standings). The next tick starts from the newest earlier one; a dry teacher keeps her state only here. | owner: ICT / Teacher development (Rumi team) | steward: Hataf Atif | sensitivity: PII (teacher_id)';
COMMENT ON COLUMN tde_tick_snapshots.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN tde_tick_snapshots.config_version IS '[Internal] Config version the tick ran under (e.g. live-1).';
COMMENT ON COLUMN tde_tick_snapshots.teacher_id IS '[PII] users.id of the teacher (pseudonymous uuid; never a name or phone). Soft reference: no FK into users.';
COMMENT ON COLUMN tde_tick_snapshots.tick_date IS '[Internal] The Pakistan date of the tick.';
COMMENT ON COLUMN tde_tick_snapshots.skill_code IS '[Internal] The focus skill after the tick; null = no focus.';
COMMENT ON COLUMN tde_tick_snapshots.state IS '[Internal] The engine state (plain JSON, see engine.js): readings window, focus, clocks, cleared marks, queue, rested, grace.';
COMMENT ON COLUMN tde_tick_snapshots.standings IS '[Internal] The teacher''s standing on every skill after the tick (avg, band, reports, confidence).';
COMMENT ON COLUMN tde_tick_snapshots.is_dry_run IS '[Internal] True when tde_act was off for this teacher: the decisions were only recorded, tde_focus was not written.';
COMMENT ON COLUMN tde_tick_snapshots.run_id IS '[Internal] The nightly run that wrote it.';
COMMENT ON COLUMN tde_tick_snapshots.created_at IS '[Internal] Row created (UTC).';
COMMENT ON COLUMN tde_tick_snapshots.updated_at IS '[Internal] Row last updated (UTC).';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'update_updated_at_column') AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tde_tick_snapshots_set_updated_at') THEN CREATE TRIGGER tde_tick_snapshots_set_updated_at BEFORE UPDATE ON tde_tick_snapshots FOR EACH ROW EXECUTE FUNCTION update_updated_at_column(); END IF; END $$;

-- 3. live-1 config: the v1 bands, weights and rules copied, then the tick's rules (PROPOSALS: change a row, not the code)
INSERT INTO tde_level_bands (config_version, level, name_en, lower_bound, lower_inclusive, upper_bound, upper_inclusive, note)
  SELECT 'live-1', level, name_en, lower_bound, lower_inclusive, upper_bound, upper_inclusive, note FROM tde_level_bands WHERE config_version = 'v1'
  ON CONFLICT (config_version, level) DO NOTHING;
INSERT INTO tde_source_weights (config_version, source, weight, counted, note)
  SELECT 'live-1', source, weight, counted, note FROM tde_source_weights WHERE config_version = 'v1'
  ON CONFLICT (config_version, source) DO NOTHING;
INSERT INTO tde_engine_rules (config_version, rule_key, rule_value, description)
  SELECT 'live-1', rule_key, rule_value, description FROM tde_engine_rules WHERE config_version = 'v1'
  ON CONFLICT (config_version, rule_key) DO NOTHING;

INSERT INTO tde_engine_rules (config_version, rule_key, rule_value, description) VALUES
  ('live-1', 'tick.time_pkt', '"03:00"'::jsonb, 'The nightly tick runs from this Pakistan time for 90 minutes (proposal: 03:00).'),
  ('live-1', 'ingest.history_since', '"2026-10-06"'::jsonb, 'A teacher''s first tick reads her FICO reports from this date (the FICO v6 era).'),
  ('live-1', 'ingest.lookback_days', '14'::jsonb, 'Later ticks also read sessions created this many days before her newest report (an analysis that finished late).'),
  ('live-1', 'inactivity.days_without_dc', '7'::jsonb, 'No AI coaching (DC) in this many days -> an inactive event (proposal X = 7). Coach (HITL) reports do not count as AI coaching. Remove the row to turn the rule off.'),
  ('live-1', 'inactivity.repeat_after_days', '7'::jsonb, 'An inactive teacher is flagged again after this many days, not every night.'),
  ('live-1', 'nudge.after_days_without_rise', '14'::jsonb, 'A nudge_training also fires once the focus has gone this many days without a rise (and since the last nudge), with no new report needed (proposal 14). Remove the row to nudge by reports only.'),
  ('live-1', 'maintenance.enabled', 'true'::jsonb, 'Every skill Strong: no focus, a maintenance state; every report is still graded and a slip is watched.'),
  ('live-1', 'maintenance.slip_hold_reports', '2'::jsonb, 'In maintenance a slip must hold this many reports before the skill becomes the focus again.'),
  ('live-1', 'regression.min_skills_between', '2'::jsonb, 'Spacing: a slipped skill waits until this many other skills have been focus since it cleared (proposal 2; 1 = right after the current focus, the v1 behaviour). Shrinks to what is available.'),
  ('live-1', 'regression.severe_drop_bands', '2'::jsonb, 'A slip of this many bands (to Focus area) skips the spacing, but still waits for the current focus to clear.'),
  ('live-1', 'regression.severe_skips_spacing', 'true'::jsonb, 'Whether a severe slip skips the spacing.'),
  ('live-1', 'coach_window.enabled', 'true'::jsonb, 'An escalate_coach opens a coach window (the coach''s visit and debrief count, the stuck clocks restart); flat after the window the skill rests.'),
  ('live-1', 'coach_window.reports', '2'::jsonb, 'The coach window closes after this many reports on the skill with no rise (proposal 2).'),
  ('live-1', 'coach_window.days', '21'::jsonb, 'The coach window closes after this many days with no rise, even with no report (proposal 21).'),
  ('live-1', 'coach_window.rest_skills_between', '2'::jsonb, 'A rested skill may come back after this many other skills have been focus (or at once if nothing else needs work).'),
  ('live-1', 'recalibration.grace_reports', '2'::jsonb, 'After the skill set or a map changes, the focus may not switch or clear for this many reports (proposal 2).'),
  ('live-1', 'recalibration.skill_map', '{}'::jsonb, 'Old skill code -> new skill code when a new config version is carried over; empty = every code keeps its name.')
ON CONFLICT (config_version, rule_key) DO NOTHING;

-- 4. the act switch, OFF
INSERT INTO app_settings (key, value, description) VALUES
  ('tde_act', '{"on": false}'::jsonb, 'TDE tick act switch (queue #489). Off: the nightly tick records its decisions as dry-run events and a snapshot only, tde_focus is not written. {"on": true, "teachers": [users.id, ...]}: those teachers act (no "teachers" key = every enrolled teacher; an empty list = nobody). The tick sends nothing to anyone either way.')
ON CONFLICT (key) DO NOTHING;

COMMIT;
NOTIFY pgrst, 'reload schema';
