-- 2026-12-16-tde-messages.sql  TDE v2 part 4: the teacher messages (queue #492).
--
-- WHAT:
--   1. ONE new table, tde_teacher_messages: the ledger of the three teacher messages (focus_start, week_end, focus_close). UNIQUE per
--      (config_version, teacher_id, message_kind, message_key) so a restart or a second worker plans and sends nothing twice.
--      message_key = the tick date (focus messages) or the Monday of the week (week_end). Counts and codes only: no name, no phone, no text.
--   2. Message rules for the live version `live-1` in tde_engine_rules (PROPOSALS: the operator changes a row, never code):
--      the week-end weekday, quiet-week skip, how it sits beside the weekly usage report, the send window, the cap, the expiry.
--      The per-skill journey text (messages.journey.<skill code, lowercase>) is NOT seeded: its wording is the operator's.
--   3. app_settings tde_messages = {"mode": "off"}: the switch. off | dry | send; send reaches only the teachers it lists.
-- Additive only: no live (non-tde_) table, column, function, policy or code path is touched. Nothing is sent by this file.
-- DATA STANDARDS: D1 uuid pk, D2 CHECKs, D3 FK + NOT NULL on tde_ to tde_ links (teacher_id stays a soft reference to users.id), D4/D6 sensitivity label per column
--   (COMMENT), D5 created_at/updated_at timestamptz, D7 owner + steward in the table COMMENT, D8 file in scripts/migrations, D17 companion .down.sql.
-- SAFETY: RLS on, no policies (service role only). Re-runnable (IF NOT EXISTS / ON CONFLICT DO NOTHING). lock_timeout 3s.
-- AFTER: notify pgrst, 'reload schema';

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS tde_teacher_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  config_version text NOT NULL REFERENCES tde_config_versions(version) ON UPDATE CASCADE,
  teacher_id uuid NOT NULL,
  message_kind text NOT NULL CHECK (message_kind IN ('focus_start','week_end','focus_close')),
  message_key text NOT NULL CHECK (message_key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  skill_code text,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','sending','sent','skipped','failed','expired')),
  skip_reason text,
  template_name text,
  language text CHECK (language IS NULL OR language IN ('en','ur')),
  context jsonb NOT NULL DEFAULT '{}'::jsonb,
  planned_date date,
  sent_date date,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (config_version, teacher_id, message_kind, message_key),
  FOREIGN KEY (config_version, skill_code) REFERENCES tde_skills (config_version, code)
);
-- D9 soft delete (added 16 Dec after the table first shipped to sandbox and staging: a re-run adds it to those)
ALTER TABLE tde_teacher_messages ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE INDEX IF NOT EXISTS tde_teacher_messages_open ON tde_teacher_messages (config_version, status) WHERE status = 'planned';
CREATE INDEX IF NOT EXISTS tde_teacher_messages_teacher ON tde_teacher_messages (teacher_id, sent_date DESC);
ALTER TABLE tde_teacher_messages ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE tde_teacher_messages IS 'OUTPUT. The ledger of the TDE teacher messages (focus start, week end, focus close): one row per teacher, kind and key, planned then sent or skipped with a reason. | owner: ICT / Teacher development (Rumi team) | steward: Hataf Atif | sensitivity: PII (teacher_id)';
COMMENT ON COLUMN tde_teacher_messages.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN tde_teacher_messages.config_version IS '[Internal] Config version the message was planned under (e.g. live-1).';
COMMENT ON COLUMN tde_teacher_messages.teacher_id IS '[PII] users.id of the teacher (pseudonymous uuid; never a name or phone). Soft reference: no FK into users.';
COMMENT ON COLUMN tde_teacher_messages.message_kind IS '[Internal] focus_start, week_end or focus_close.';
COMMENT ON COLUMN tde_teacher_messages.message_key IS '[Internal] YYYY-MM-DD: the tick date (focus messages) or the Monday of the week (week_end). With the teacher and kind it makes the row unique.';
COMMENT ON COLUMN tde_teacher_messages.skill_code IS '[Internal] The skill the message is about; null for a week_end with no focus.';
COMMENT ON COLUMN tde_teacher_messages.status IS '[Internal] planned, sending, sent, skipped, failed or expired. A sending row is never sent again.';
COMMENT ON COLUMN tde_teacher_messages.skip_reason IS '[Internal] Why it was not sent (template_not_approved, quiet_week, weekly_cap, no_journey_text, no_phone, expired, ...) or what failed.';
COMMENT ON COLUMN tde_teacher_messages.template_name IS '[Internal] The WhatsApp template used or refused.';
COMMENT ON COLUMN tde_teacher_messages.language IS '[Internal] en or ur: the teacher''s language when composed.';
COMMENT ON COLUMN tde_teacher_messages.context IS '[Internal] Counts and codes only (outcome, days, reports, next skill, due date). Never a name, a phone number or message text.';
COMMENT ON COLUMN tde_teacher_messages.planned_date IS '[Internal] The Pakistan date the row was planned.';
COMMENT ON COLUMN tde_teacher_messages.sent_date IS '[Internal] The Pakistan date it was sent (the cap counts these).';
COMMENT ON COLUMN tde_teacher_messages.sent_at IS '[Internal] When it was sent (UTC).';
COMMENT ON COLUMN tde_teacher_messages.created_at IS '[Internal] Row created (UTC).';
COMMENT ON COLUMN tde_teacher_messages.updated_at IS '[Internal] Row last updated (UTC).';
COMMENT ON COLUMN tde_teacher_messages.deleted_at IS '[Internal] Soft delete (D9): null = live. A person removes a row by setting it; the messages job skips a row that has it set.';
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'update_updated_at_column') AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'tde_teacher_messages_set_updated_at') THEN CREATE TRIGGER tde_teacher_messages_set_updated_at BEFORE UPDATE ON tde_teacher_messages FOR EACH ROW EXECUTE FUNCTION update_updated_at_column(); END IF; END $$;

-- 2. the message rules of live-1 (PROPOSALS: change a row, not the code). Journey text rows are the operator's to write.
INSERT INTO tde_engine_rules (config_version, rule_key, rule_value, description) VALUES
  ('live-1', 'messages.focus_start.enabled', 'true'::jsonb, 'Send the focus-start message when a teacher gets a new focus (focus_set).'),
  ('live-1', 'messages.focus_close.enabled', 'true'::jsonb, 'Send the focus-close message when a focus is cleared or rests (focus_cleared, skill_rested); it names the next skill of the same night.'),
  ('live-1', 'messages.week_end.enabled', 'true'::jsonb, 'Send the end-of-week message (the week''s coaching reports, coach visits, training and focus progress in words).'),
  ('live-1', 'messages.week_end.weekday', '6'::jsonb, 'The weekday of the end-of-week message, 0 Sunday to 6 Saturday (proposal 6: the day of the weekly usage report). Sent inside the send window only.'),
  ('live-1', 'messages.week_end.skip_quiet_week', 'true'::jsonb, 'A week with no coaching report, coach visit or training module sends nothing (proposal: skip).'),
  ('live-1', 'messages.week_end.with_usage_report', '"send"'::jsonb, '"send": the end-of-week message goes in the same Saturday slot as the weekly usage report (one slot, two messages). "skip": a teacher who got the usage report that day gets no end-of-week message.'),
  ('live-1', 'messages.window.first_hour', '9'::jsonb, 'First PKT hour a TDE message may be sent (proposal 9, as the weekly usage report).'),
  ('live-1', 'messages.window.last_hour', '20'::jsonb, 'Last PKT hour a TDE message may be sent (20 = up to 20:59; quiet hours start at 21:00).'),
  ('live-1', 'messages.weekly_cap', '2'::jsonb, 'At most this many asks plus TDE messages reach a teacher in a rolling 7 days (proposal 2, the existing ask cap). A focus message over the cap waits; a week-end message is skipped.'),
  ('live-1', 'messages.cap_counts_kinds', '["coaching_after_lp","lp_quiz_offer"]'::jsonb, 'The teacher_nudges kinds that count toward the cap. The weekly usage report does not.'),
  ('live-1', 'messages.expire_after_days', '3'::jsonb, 'A focus message that could not go (window, cap, two mornings running) is dropped after this many days, never sent late.')
ON CONFLICT (config_version, rule_key) DO NOTHING;

-- 3. the switch, OFF
INSERT INTO app_settings (key, value, description) VALUES
  ('tde_messages', '{"mode": "off"}'::jsonb, 'TDE teacher messages switch (queue #492). off: nothing is read or sent. {"mode": "dry", "teachers": [users.id]}: composes and logs what those teachers would get, sends nothing, writes no ledger row. {"mode": "send", "teachers": [users.id], "templates": [approved template names]}: sends to those teachers only, only approved templates. No "teachers" key = nobody.')
ON CONFLICT (key) DO NOTHING;

COMMIT;
NOTIFY pgrst, 'reload schema';
