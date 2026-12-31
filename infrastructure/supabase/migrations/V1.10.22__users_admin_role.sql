-- V1.10.22 — users.role may be 'admin': the portal's User management account.
-- Applied per environment, in order, from infrastructure/supabase/migrations. Rollback: ROLLBACK_V1.10.22__users_admin_role.sql
--
-- WHAT. users_role_check is replaced by the same list plus 'admin'. No column, table or row changes. NULL stays allowed.
-- WHY. An admin adds, edits and removes teachers, principals and coaches at any school (docs/features/user-management.md).
--      It is a role of its own, outside the leader family, so every teacher and leader endpoint already refuses it.
-- LOCKS. Catalog change under a 3 s lock_timeout. NOT VALID skips the table scan: the old list is a subset of the new one,
--      so every existing row already satisfies it; every new write is checked.
-- DATA CLASSIFICATION (D6): users.role is unchanged, '[Internal]'. IDEMPOTENT: re-running gives the same constraint.
-- ORDER: before the first admin account is made. Code deployed earlier is harmless.

SET LOCAL lock_timeout = '3s';

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
  CHECK (role IN ('teacher', 'principal', 'coach', 'unregistered', 'admin')) NOT VALID;
