-- V1.10.20 — a corrected teacher name reaches certificates already issued, and the issued name is kept.
-- Applied per environment, in order, from infrastructure/supabase/migrations. Rollback: ROLLBACK_V1.10.20__certificate_name_correction.sql
--
-- WHAT. training_certificates gets two NULLABLE columns, no default, no rewrite:
--   teacher_name_issued       the name the certificate was first issued with. Written ONCE, the first time the
--                             certificate is re-rendered with a corrected account name; never overwritten after.
--   teacher_name_corrected_at when that first correction happened.
-- NULL in both = the certificate still prints the name it was issued with. No backfill.
--
-- WHY. Issuance freezes users.name into teacher_name_snapshot and the cached PDF prints it. A misspelled or first-name-only
-- name stayed on the certificate after the account was corrected, so support fixed certificates by hand. The download path
-- (certificate-pdf.service.js) now re-renders with the corrected account name; these columns keep what the certificate
-- said before, so a corrected certificate is never rewritten without a trace. Checked against the live schema: no
-- existing column or table holds a certificate's earlier name (training_content_change_events is for course content).
--
-- LOCKS. Two nullable ADD COLUMN IF NOT EXISTS (metadata only, no rewrite) under a 3 s lock_timeout: if the table is busy
-- the statement gives up and the file is re-run; nothing waits behind it.
--
-- DATA CLASSIFICATION (D6): teacher_name_issued is '[Confidential]' — a teacher's name, the same class as
-- teacher_name_snapshot beside it, served by the data gate only under the same rule. teacher_name_corrected_at is
-- '[Internal]'. LOAD: a handful of writes a day (one per corrected certificate). IDEMPOTENT.
-- ORDER: safe either side of the code. The code writes these columns in a separate best-effort UPDATE, so a database
-- without them still gets the corrected name (the earlier name is then not recorded until this file is applied).

SET LOCAL lock_timeout = '3s';

ALTER TABLE training_certificates ADD COLUMN IF NOT EXISTS teacher_name_issued       VARCHAR(200);
ALTER TABLE training_certificates ADD COLUMN IF NOT EXISTS teacher_name_corrected_at TIMESTAMPTZ;

COMMENT ON COLUMN training_certificates.teacher_name_issued IS
  'The name this certificate was first issued with, kept when the certificate is re-rendered with a corrected account name. Written once, never overwritten. NULL = never corrected. [Confidential] teacher name.';
COMMENT ON COLUMN training_certificates.teacher_name_corrected_at IS
  'When the certificate was first re-rendered with a corrected account name. NULL = never corrected. [Internal].';
