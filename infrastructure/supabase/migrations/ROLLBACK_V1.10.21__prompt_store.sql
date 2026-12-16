-- ROLLBACK V1.10.21 — prompt store (reverses migration V1.10.21).
-- destructive: reviewed — drops only what V1.10.21 added: the three prompt tables and their trigger functions. Export
-- prompt_versions and prompt_label_changes first if the team wants to keep the words and who changed them. Turn
-- app_settings.dc_prompt_source back to 'code' (or delete it) first: with the tables gone the bot already falls back to the code prompts.
-- One RPC call from the migration runner = one transaction; no BEGIN/COMMIT.
DROP TABLE IF EXISTS prompt_label_changes;
DROP TABLE IF EXISTS prompt_labels;
DROP TABLE IF EXISTS prompt_versions;
DROP FUNCTION IF EXISTS prompt_labels_record_change();
DROP FUNCTION IF EXISTS prompt_store_refuse_change();
NOTIFY pgrst, 'reload schema';
