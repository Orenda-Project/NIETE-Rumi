-- V1.10.19 — a teacher adds her own school in the registration Flow, and invites her peers (bd-d2bdah, q467).
-- Applied per environment, in order, from infrastructure/supabase/migrations. Rollback: ROLLBACK_V1.10.19__school_create_in_flow.sql
--
-- WHAT. (1) schools gets five NULLABLE columns, no default, no rewrite: school_type ('nfe' | 'formal' | NULL = not known),
-- created_by_user_id (the teacher who added the row; NULL on every roster row), reviewed_at (a reviewer confirmed it),
-- merged_into_id (set when a reviewer merged it into another row), possible_duplicate_of (set when the duplicate gate was
-- overridden). (2) school_invites: one code per inviter and school. (3) school_invite_joins: who joined by which code.
-- (4) school_merges: what a merge moved, so it can be undone. The three NFE stand-in rows get school_type = 'nfe'.
--
-- WHY NEW COLUMNS AND TABLES (checked against the live schema, 11 Dec 2026). schools has no type, no author and no review
-- state; source_system is reused for provenance ('teacher_created'), is_active and is_probable_test are reused as they are.
-- No existing table holds a join code (video_quiz_shares are quiz codes for children, a different shape and lifetime).
--
-- NO FOREIGN KEYS ONTO BIG LIVE TABLES. created_by_user_id, inviter_user_id, user_id and the merge log's moved-id arrays
-- carry no REFERENCES: a foreign key onto users needs a lock on a large live table and a check on every later write to it
-- (the 10 Nov incident). The new tables reference only tables this file creates (school_invite_joins.invite_id) and schools
-- (489 rows, quiet): school_invites.school_id and school_merges.from_school_id / into_school_id. schools itself takes no
-- new foreign key, only nullable columns.
--
-- LOCKS. Every ALTER below is a nullable ADD COLUMN IF NOT EXISTS (metadata only, no rewrite) under a 3 s lock_timeout: if
-- schools is busy the statement gives up and the file is re-run; nothing waits behind it. The one UPDATE touches three rows.
--
-- DATA CLASSIFICATION (D6): '[Internal]'. Ids, codes, a school name and a type. No phone number, no name of a person. A
-- code is not a secret: it reveals only a school's name and sector to whoever holds it. LOAD: a handful of rows a day,
-- switch-gated (app_settings school_create_in_flow). IDEMPOTENT. ORDER: safe either side of the code; nothing writes
-- the new columns or tables unless the switch is on for the teacher.

SET LOCAL lock_timeout = '3s';

ALTER TABLE schools ADD COLUMN IF NOT EXISTS school_type            TEXT CHECK (school_type IN ('nfe', 'formal'));
ALTER TABLE schools ADD COLUMN IF NOT EXISTS created_by_user_id     UUID;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS reviewed_at            TIMESTAMPTZ;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS merged_into_id         UUID;
ALTER TABLE schools ADD COLUMN IF NOT EXISTS possible_duplicate_of  UUID;

COMMENT ON COLUMN schools.school_type IS
  'bd-d2bdah: nfe (Non-formal Education centre), formal, or NULL = not known / not asked. Set by the registration Flow when a teacher adds the school; backfilled for the three NFE stand-in rows. Internal.';
COMMENT ON COLUMN schools.created_by_user_id IS
  'bd-d2bdah: the teacher who added this school in the registration Flow; NULL for every school that came from a roster. No foreign key on purpose (users is large and live). Internal.';
COMMENT ON COLUMN schools.reviewed_at IS
  'bd-d2bdah: when a reviewer confirmed a teacher-created school; NULL = still in the review queue.';
COMMENT ON COLUMN schools.merged_into_id IS
  'bd-d2bdah: set when a reviewer merged this row into another; the row is then inactive and no search offers it.';
COMMENT ON COLUMN schools.possible_duplicate_of IS
  'bd-d2bdah: the school the duplicate gate offered her instead, when she said hers is a different one anyway; a reviewer looks at these first.';

CREATE TABLE IF NOT EXISTS school_invites (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code             TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  school_id        UUID NOT NULL REFERENCES schools (id),
  inviter_user_id  UUID NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at       TIMESTAMPTZ NOT NULL,
  max_uses         INTEGER NOT NULL DEFAULT 40 CHECK (max_uses > 0),
  revoked_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS school_invites_school_idx ON school_invites (school_id);
CREATE INDEX IF NOT EXISTS school_invites_inviter_idx ON school_invites (inviter_user_id);
ALTER TABLE school_invites ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS school_invite_joins (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_id  UUID NOT NULL REFERENCES school_invites (id),
  user_id    UUID NOT NULL,
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (invite_id, user_id)
);
CREATE INDEX IF NOT EXISTS school_invite_joins_user_idx ON school_invite_joins (user_id, joined_at);
ALTER TABLE school_invite_joins ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS school_merges (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_school_id     UUID NOT NULL REFERENCES schools (id),
  into_school_id     UUID NOT NULL REFERENCES schools (id),
  moved_user_ids     UUID[] NOT NULL DEFAULT '{}',
  moved_leader_ids   UUID[] NOT NULL DEFAULT '{}',
  moved_invite_ids   UUID[] NOT NULL DEFAULT '{}',
  merged_by          TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  reverted_at        TIMESTAMPTZ
);
ALTER TABLE school_merges ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE school_invites IS
  'bd-d2bdah: a join code a registered teacher forwards to peers (JOIN <code> to the bot). One per inviter and school. Reveals a school name and sector only. Internal.';
COMMENT ON TABLE school_invite_joins IS
  'bd-d2bdah: who joined a school through which code; counts joins per inviter and per school. Ids only.';
COMMENT ON TABLE school_merges IS
  'bd-d2bdah: what a reviewer''s merge of two schools moved (users, coach links, invite codes), so it can be reversed.';

-- The three stand-in schools the NFE roster import created are NFE by name. Three rows, exact names.
UPDATE schools SET school_type = 'nfe'
 WHERE name IN ('NFE - BECS', 'NFE - NCHD', 'NFE - NEF') AND school_type IS NULL;

NOTIFY pgrst, 'reload schema';
