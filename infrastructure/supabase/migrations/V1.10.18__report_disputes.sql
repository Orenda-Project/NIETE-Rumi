-- V1.10.18 — report_disputes: a teacher's detailed dispute of her coaching report (q377, bd-vsel51). Migration.
-- Applied per environment, in order, from infrastructure/supabase/migrations. Rollback: ROLLBACK_V1.10.18__report_disputes.sql
--
-- WHAT. One row per coaching report (UNIQUE coaching_session_id): the teacher says the report is wrong, either on
-- named indicators (items: [{code, name, given, thinks, reason, note, at}]: the level the DC gave, the level she
-- thinks is right, a reason code, her words, the moment in the lesson she points to in seconds) or on the whole report
-- (scope 'report'). reason_text is the whole-report words, voice_note_key her recording in R2. Written by the portal
-- (dashboard/services/report-dispute.js) behind app_settings.report_dispute; read by the internal dashboard
-- (niete-internal-dashboard, a Disputes tab) over the read replica. No coach is told; nothing is routed.
--
-- WHY A NEW TABLE (checked against the live schema, 3 Dec 2026). coach_visit_requests is the C/D coach ping: it
-- needs a coach and a group (ab_group NOT NULL CHECK C/D), its status is the ping's delivery, and the v10 tracker
-- counts its rows by group, so a dispute row there would be miscounted. coaching_quality_metrics holds the one-line
-- thumb and reason, not per-indicator detail. feature_suggestions and cta_clicks carry no session or indicator.
-- Disputes are DATA: no path writes a score, rubric or prompt.
--
-- DATA CLASSIFICATION (D6): '[Internal]'. Ids, codes, levels and seconds; reason_text and items[].note are the
-- teacher's own words (free text, may name a child by accident: shown to the internal team only, never logged).
-- No phone and no name column. LOAD: a few rows a day at most (one per report, switch-gated). IDEMPOTENT.
-- ORDER: safe either side of the code; nothing writes here unless report_dispute is on for the teacher.

CREATE TABLE IF NOT EXISTS report_disputes (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  coaching_session_id  UUID NOT NULL UNIQUE REFERENCES coaching_sessions (id),
  teacher_user_id      UUID NOT NULL REFERENCES users (id),
  school_id            UUID REFERENCES schools (id),
  scope                TEXT NOT NULL CHECK (scope IN ('indicators', 'report')),
  rubric               TEXT,
  items                JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array'),
  reason_text          TEXT CHECK (length(reason_text) <= 1000),
  voice_note_key       TEXT,
  language             TEXT CHECK (language IN ('en', 'ur')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at           TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS report_disputes_created_idx ON report_disputes (created_at);
CREATE INDEX IF NOT EXISTS report_disputes_teacher_idx ON report_disputes (teacher_user_id);

ALTER TABLE report_disputes ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE report_disputes IS
  'q377: a teacher''s detailed dispute of her coaching report, one row per report. items = per indicator {code, name, given, thinks, reason, note, at}. Internal. Read by the internal dashboard; no coach routing; writes no score.';
COMMENT ON COLUMN report_disputes.items IS
  'q377: [{code, name, given, thinks, reason, note, at}]: DC level given, level she thinks right (1-4, or higher/lower on a V3 section), reason code, her words, lesson second. Internal; free text.';

COMMENT ON COLUMN report_disputes.deleted_at IS
  'Soft delete (D9): set when a dispute is withdrawn or removed for a reason; every read ignores a row with this set. Nothing sets it yet.';

NOTIFY pgrst, 'reload schema';
