-- 2026-12-16-tde-messages.down.sql  Rollback of the TDE teacher messages (queue #492). Set app_settings tde_messages to {"mode":"off"} first.
-- Drops the ledger table (the messages' own output). NOT undone on purpose (config rows are kept): the messages.* rule rows in tde_engine_rules and the
-- app_settings row tde_messages are inert once the code is gone; remove them by hand if wanted.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- destructive: reviewed (rollback) the ledger is this feature's own output; it records what was sent and nothing else reads it
DROP TABLE IF EXISTS tde_teacher_messages CASCADE;
COMMIT;
NOTIFY pgrst, 'reload schema';
