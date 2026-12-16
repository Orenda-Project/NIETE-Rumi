-- V1.10.21 — prompt_versions / prompt_labels / prompt_label_changes: the Digital Coach's prompts as versioned rows (q484). Migration.
-- Applied per environment, in order, from infrastructure/supabase/migrations. Rollback: ROLLBACK_V1.10.21__prompt_store.sql
--
-- WHAT. Three tables. prompt_versions holds every prompt text ever stored, one row per (key, version), immutable: a trigger
-- refuses UPDATE and DELETE, so "who wrote what, when" can never be rewritten. prompt_labels says which version a label
-- ('production', 'candidate', 'draft') points at for a key; moving a label is an UPDATE of one row. prompt_label_changes
-- is written by a trigger on every move of a label, never by hand, and is append-only too (the audit trail and the rollback
-- record). The bot (bot/shared/services/prompts/prompt-store.js) reads a label's version through a cache and falls back to
-- the prompt in code on any problem; the Prompt Workbench writes drafts here.
--
-- WHY NEW TABLES (checked against the live schema, 15 Dec 2026). No table holds prompt text: app_settings holds one
-- JSON switch per key (it chooses WHICH code prompt runs, never the words) and has no version, author or label;
-- tde_config_versions has no text column. A prompt version must be immutable and carry its author, which a settings row
-- is not. Langfuse was compared and not chosen (plan q484): the same shape (key, version, labels, {{slots}}) is used so a
-- later move is an export.
--
-- SAFETY. Nothing reads these tables unless app_settings.dc_prompt_source is 'candidate' or 'production' for the
-- caller; the default is 'code', so every user keeps the prompts in code. Putting a version on the 'production' label is
-- the operator's own action. The seed (bot/scripts/seed-dc-prompts.js) inserts byte-identical copies of the code prompts.
--
-- DATA CLASSIFICATION (D6): '[Internal]'. Prompt text and who changed it; no teacher, student, phone or transcript data.
-- OWNER (D7): NIETE-Rumi platform (the operator owns the words). LOAD: a few rows a month. IDEMPOTENT.
-- SECURITY: RLS on, no policy: service role only. IMMUTABLE (D9 soft-delete does not apply: rows are never deleted).
-- ORDER: safe either side of the code; nothing writes here until the seed or the Workbench does.
-- One RPC call from the migration runner = one transaction; no BEGIN/COMMIT.

CREATE TABLE IF NOT EXISTS prompt_versions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key         TEXT NOT NULL CHECK (key ~ '^[a-z0-9][a-z0-9_.-]{1,80}$'),
  version     INTEGER NOT NULL CHECK (version >= 1),
  body        TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 200000),
  slots       JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(slots) = 'array'),
  sha256      TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  code_stamp  TEXT,
  rubric_sha8 TEXT,
  note        TEXT CHECK (length(note) <= 1000),
  created_by  TEXT NOT NULL CHECK (length(created_by) BETWEEN 1 AND 120),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT prompt_versions_key_version_uniq UNIQUE (key, version)
);

CREATE TABLE IF NOT EXISTS prompt_labels (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key         TEXT NOT NULL,
  label       TEXT NOT NULL CHECK (label IN ('production', 'candidate', 'draft')),
  version     INTEGER NOT NULL,
  updated_by  TEXT NOT NULL CHECK (length(updated_by) BETWEEN 1 AND 120),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT prompt_labels_key_label_uniq UNIQUE (key, label),
  CONSTRAINT prompt_labels_version_fk FOREIGN KEY (key, version) REFERENCES prompt_versions (key, version)
);

CREATE TABLE IF NOT EXISTS prompt_label_changes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key           TEXT NOT NULL,
  label         TEXT NOT NULL,
  from_version  INTEGER,
  to_version    INTEGER,
  action        TEXT NOT NULL CHECK (action IN ('set', 'move', 'remove')),
  changed_by    TEXT NOT NULL,
  changed_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS prompt_label_changes_key_idx ON prompt_label_changes (key, changed_at DESC);

-- Immutable: a stored version and a history row are never changed or removed.
CREATE OR REPLACE FUNCTION prompt_store_refuse_change() RETURNS trigger AS $fn$
BEGIN
  RAISE EXCEPTION '% is append-only: % refused', TG_TABLE_NAME, TG_OP USING ERRCODE = 'restrict_violation';
END;
$fn$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS prompt_versions_immutable ON prompt_versions;
CREATE TRIGGER prompt_versions_immutable BEFORE UPDATE OR DELETE ON prompt_versions
  FOR EACH ROW EXECUTE FUNCTION prompt_store_refuse_change();

DROP TRIGGER IF EXISTS prompt_label_changes_immutable ON prompt_label_changes;
CREATE TRIGGER prompt_label_changes_immutable BEFORE UPDATE OR DELETE ON prompt_label_changes
  FOR EACH ROW EXECUTE FUNCTION prompt_store_refuse_change();

-- Every move of a label writes its history row, in the same transaction, under the name the writer gave.
CREATE OR REPLACE FUNCTION prompt_labels_record_change() RETURNS trigger AS $fn$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO prompt_label_changes (key, label, from_version, to_version, action, changed_by)
    VALUES (NEW.key, NEW.label, NULL, NEW.version, 'set', NEW.updated_by);
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.version IS DISTINCT FROM OLD.version THEN
      INSERT INTO prompt_label_changes (key, label, from_version, to_version, action, changed_by)
      VALUES (NEW.key, NEW.label, OLD.version, NEW.version, 'move', NEW.updated_by);
    END IF;
    RETURN NEW;
  ELSE
    INSERT INTO prompt_label_changes (key, label, from_version, to_version, action, changed_by)
    VALUES (OLD.key, OLD.label, OLD.version, NULL, 'remove', OLD.updated_by);
    RETURN OLD;
  END IF;
END;
$fn$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS prompt_labels_change_log ON prompt_labels;
CREATE TRIGGER prompt_labels_change_log AFTER INSERT OR UPDATE OR DELETE ON prompt_labels
  FOR EACH ROW EXECUTE FUNCTION prompt_labels_record_change();

ALTER TABLE prompt_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE prompt_labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE prompt_label_changes ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE prompt_versions IS
  'q484: every Digital Coach prompt text, one immutable row per (key, version). body may hold {{slot}} placeholders filled in code. Internal. UPDATE and DELETE are refused by trigger. | owner: NIETE-Rumi platform | steward: Hataf Atif | sensitivity: Internal';
COMMENT ON TABLE prompt_labels IS
  'q484: which version a label (production | candidate | draft) points at, per prompt key. Only app_settings.dc_prompt_source candidate/production makes the bot read a label; the default is the code prompt. Moving production is the operator''s own action. | owner: NIETE-Rumi platform | steward: Hataf Atif | sensitivity: Internal';
COMMENT ON TABLE prompt_label_changes IS
  'q484: append-only record of every label move (written by trigger): who moved which label from which version to which, and when. The audit trail and the rollback record. | owner: NIETE-Rumi platform | steward: Hataf Atif | sensitivity: Internal';

COMMENT ON COLUMN prompt_versions.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN prompt_versions.key IS '[Internal] Prompt key, e.g. dc.v6.dc11 (lowercase, dots and dashes).';
COMMENT ON COLUMN prompt_versions.version IS '[Internal] Version number of this key: 1, 2, 3 ... never reused.';
COMMENT ON COLUMN prompt_versions.body IS '[Internal] The prompt text, with {{slot}} placeholders where code fills in a value. Contains no teacher or student data.';
COMMENT ON COLUMN prompt_versions.slots IS '[Internal] The slot names the body uses, as a JSON array.';
COMMENT ON COLUMN prompt_versions.sha256 IS '[Internal] sha256 of body (hex): the store refuses a row whose text does not match it.';
COMMENT ON COLUMN prompt_versions.code_stamp IS '[Internal] The prompt_version stamp the code prompt carried when this was seeded (null for a Workbench draft).';
COMMENT ON COLUMN prompt_versions.rubric_sha8 IS '[Internal] Hash (8 hex) of the rubric data the text was rendered from; the store refuses a row whose hash differs from the code''s.';
COMMENT ON COLUMN prompt_versions.note IS '[Internal] Free-text note from the writer: why this version exists.';
COMMENT ON COLUMN prompt_versions.created_by IS '[Internal] Who wrote this version: a person''s name or a script name (the seed). Not a user id or phone.';
COMMENT ON COLUMN prompt_versions.created_at IS '[Internal] Row created (UTC).';
COMMENT ON COLUMN prompt_labels.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN prompt_labels.key IS '[Internal] Prompt key.';
COMMENT ON COLUMN prompt_labels.label IS '[Internal] production | candidate | draft.';
COMMENT ON COLUMN prompt_labels.version IS '[Internal] The prompt_versions.version this label points at.';
COMMENT ON COLUMN prompt_labels.updated_by IS '[Internal] Who last moved this label (a person''s name or a script name).';
COMMENT ON COLUMN prompt_labels.updated_at IS '[Internal] Label last moved (UTC).';
COMMENT ON COLUMN prompt_label_changes.id IS '[Internal] Row id (uuid v4).';
COMMENT ON COLUMN prompt_label_changes.key IS '[Internal] Prompt key.';
COMMENT ON COLUMN prompt_label_changes.label IS '[Internal] The label that moved.';
COMMENT ON COLUMN prompt_label_changes.from_version IS '[Internal] Version before the move (null when the label was first set).';
COMMENT ON COLUMN prompt_label_changes.to_version IS '[Internal] Version after the move (null when the label was removed).';
COMMENT ON COLUMN prompt_label_changes.action IS '[Internal] set | move | remove.';
COMMENT ON COLUMN prompt_label_changes.changed_by IS '[Internal] Who moved the label.';
COMMENT ON COLUMN prompt_label_changes.changed_at IS '[Internal] When it moved (UTC).';

NOTIFY pgrst, 'reload schema';

-- post-flight: SELECT count(*) FROM prompt_versions;  -- 0 until the seed runs
