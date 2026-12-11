-- ROLLBACK V1.10.19 — school_create_in_flow (reverses migration V1.10.19).
-- destructive: reviewed — drops only what V1.10.19 added: three small tables and five nullable schools columns. Teacher-created
-- schools stay as rows (their name, region and emis are the old columns); only the author, type and review marks go.
-- Turn the switch off first (app_settings school_create_in_flow = false) so nothing writes while this runs.
-- One RPC call from the migration runner = one transaction; no BEGIN/COMMIT.
SET LOCAL lock_timeout = '3s';
DROP TABLE IF EXISTS school_merges;
DROP TABLE IF EXISTS school_invite_joins;
DROP TABLE IF EXISTS school_invites;
ALTER TABLE schools DROP COLUMN IF EXISTS possible_duplicate_of;
ALTER TABLE schools DROP COLUMN IF EXISTS merged_into_id;
ALTER TABLE schools DROP COLUMN IF EXISTS reviewed_at;
ALTER TABLE schools DROP COLUMN IF EXISTS created_by_user_id;
ALTER TABLE schools DROP COLUMN IF EXISTS school_type;
