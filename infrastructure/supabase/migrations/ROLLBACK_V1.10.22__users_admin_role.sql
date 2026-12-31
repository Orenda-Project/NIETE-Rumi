-- ROLLBACK V1.10.22 — users_admin_role (reverses migration V1.10.22).
-- Admin accounts become 'unregistered' (they keep their row and lose User management); then the old list returns.
-- One RPC call from the migration runner = one transaction; no BEGIN/COMMIT.
SET LOCAL lock_timeout = '3s';
UPDATE users SET role = 'unregistered' WHERE role = 'admin';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('teacher', 'principal', 'coach', 'unregistered')) NOT VALID;
