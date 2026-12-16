-- ROLLBACK V1.10.20 — certificate_name_correction (reverses migration V1.10.20).
-- destructive: reviewed — drops only the two nullable columns V1.10.20 added. The corrected names stay in
-- teacher_name_snapshot and the PDFs; only the record of each certificate's earlier name and the correction time go.
-- Revert the code first: the download path writes teacher_name_issued best-effort, so it keeps working without them.
-- One RPC call from the migration runner = one transaction; no BEGIN/COMMIT.
SET LOCAL lock_timeout = '3s';
ALTER TABLE training_certificates DROP COLUMN IF EXISTS teacher_name_corrected_at;
ALTER TABLE training_certificates DROP COLUMN IF EXISTS teacher_name_issued;
