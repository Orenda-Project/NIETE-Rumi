-- ROLLBACK V1.10.18 — report_disputes (reverses migration V1.10.18).
-- destructive: reviewed — drops only what V1.10.18 added: the dispute table. Export the table first if the team
-- has not taken what it needs from the internal dashboard.
-- One RPC call from the migration runner = one transaction; no BEGIN/COMMIT.
DROP TABLE IF EXISTS report_disputes;
