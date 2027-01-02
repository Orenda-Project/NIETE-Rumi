# User management (the Admin role): design and plan

## What it is
An **Admin** signs in to the portal and sees one thing: User management. An Admin has no assigned schools; every
school is open to them. They add, edit and remove teachers, principals and coaches at any school, and add, edit,
deactivate and reactivate schools.

**Goals.** One place to fix who is at which school. Every change attributed to the person who made it.
**Non-goals.** Admins creating other admins (a script does it). Deleting accounts or schools. Any change for coaches.
**Hard rule.** The coach app does not change: no file under `portal/src/portal/coach/`, `dashboard/services/coach-*`,
or `bot/shared/services/observe/` is modified.

## Approaches considered
1. **A new admin section that reuses the /observe writers through their injectable `db` port** (chosen). Same
   decisions as a coach's add and remove; only "which school may this person touch" differs.
2. Let the coach routes accept admins. Rejected: it edits the coach's own guard.
3. The `/observability` dashboard accounts. Rejected: separate logins, and they are not `users` rows, so changes could
   not be attributed (`leader_roster_audit.actor_user_id`, `record_history`).

## How it works
- **Role:** `users.role = 'admin'` (migration V1.10.22 widens `users_role_check`). Not in the leader family.
- **Sign-in:** a phone and password, or an account name and password (`users.phone_number = 'admin:<name>'`).
- **Switch:** `app_settings.portal_user_management`; off or missing = every route is 404.
- **Gate, twice:** the portal checks switch + role from the session; the bot checks the actor's role again.
- **Writes** run in the bot: `POST /api/internal/user-admin/*`. **Reads** are the portal's own SQL.
- **History:** `leader_roster_audit` for people (`detail.via = 'admin_portal'`); `record_history` for schools.

## Rules
| Case | What happens |
|---|---|
| Number is new | A name is asked for and the account is created |
| Number belongs to a teacher or principal | Shown with their school, then moved; never duplicated |
| Number belongs to a coach, adding a teacher | Refused: change the role from Edit |
| Number belongs to an admin or a closed account | Refused |
| New number on Edit belongs to anyone with a role, a school or history, or to a dashboard (analytics) account | Refused, never merged: a mistyped number must not close a working account |
| Teacher becomes a coach | Leaves the school, open visits cancelled, takes the chosen schools |
| Coach becomes a teacher or principal | Leaves all coach schools, takes the one chosen school |
| Remove | Off the school(s); account and history stay |
| Teaching level changed in the last 48 hours | Refused with the hours left (the existing rule) |
| Deactivate a school with people attached | Refused, with the counts |
| EMIS already set, or a coach holds the school | EMIS cannot change (coach records are keyed on it) |

## Tasks (red first)
1. Migration V1.10.22 + rollback + schema mirror; `registration-roles` never overwrites an admin.
2. Bot: `user-admin/` services and internal routes.
3. Portal API: gate, reads, routes, admin account-name login.
4. Portal app: `portal/admin/`, home route and guard.
5. `scripts/create-admin-user.js`.

## Turning it on
1. Apply V1.10.22. 2. Deploy bot and portal. 3. `app_settings.portal_user_management = true`.
4. `node scripts/create-admin-user.js --env sandbox --name <account> --display "<Name>" --commit`.
   On prod: `--env prod --confirm-host <host>`, the host you mean, typed; it has to be the one in the env file.

The internal staff tool carries no learning measure, so it is not an A/B test.
