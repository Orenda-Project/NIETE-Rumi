# scripts — Operator scripts: migrate, fresh-DB bootstrap, connection test, staging env

<!-- kg:meta repo=NIETE-Rumi dir=infrastructure/scripts kg=3b4acae96bf3 gen=e8545619ed21 overflow=0 rendered=2026-12-07 kg.py=1.1.0 -->

## Entry points
- `migrate.js` — applies pending V*.sql; refuses when the ledger is behind
- `bootstrap-db.js` — fresh install: schema, RLS, seed in order
<!-- read: map-read-niete-bot 2026-10-29 -->

## Children (generated)
| path | purpose |
|---|---|
| `staging/` | → (no door; 1 files) |
| `migrate.js` | MigrationRunner: applies pending V*.sql via exec_sql RPC using the schema_versions ledger; refuses a lagging ledger |
| `bootstrap-db.js` | DatabaseBootstrapper: applies 00_complete-schema, 01_rls-policies, 02_seed-data in order for a fresh install |
| `ab-ledger-backfill.sql` | (unmapped) |
| `sync-from-internal.sh` | Generates a patch from the internal repo to the public platform repo using infrastructure/sync/manifest.json rules |
| `test-connections.js` | Connectivity check script for Supabase, Redis and other required services before running the bot |

## Who reads this (generated)
- table `ab_assignment` (written by `ab-ledger-backfill.sql`) ← read by `bot/shared/services/ab-local-arm.js:29:9a8c85b9`? · `bot/shared/services/ab-sticky.service.js:22:37cacfa6`? (+1)
- table `ab_card_lock` (written by `ab-ledger-backfill.sql`) ← read by `bot/shared/services/ab-bandit/ab-bandit.service.js:34:6878953c`?
- table `schema_versions` (written by `migrate.js`) ← read by `scripts/schema-ledger-audit.py:233:da94d967`?
- env read here: `LLM_PROVIDER` · `OPENAI_API_KEY` · `OPENROUTER_API_KEY` · `REDIS_URL` · `SUPABASE_SERVICE_ROLE_KEY` · `SUPABASE_URL`

## Never (human)
- migrate.js applies exactly one pending migration and stops if more are pending (migrate.js:26)
- sync-from-internal.sh takes its path mappings from infrastructure/sync/manifest.json (sync-from-internal.sh:30)
<!-- read: map-read-niete-bot 2026-10-29 -->

## Tests (generated)
- `tests/database/ab-ledger-backfill.test.js`? (ab-ledger-backfill.sql)
- `tests/region/region-registry.test.js` (migrate.js)
- `tests/setup/bootstrap-db.test.js` (bootstrap-db.js)
- `tests/setup/migrate.test.js` (migrate.js)
- `tests/setup/teacher-nudges-migration.test.js` (migrate.js)

## Related (generated)
- docs: `docs/ab-tracker-store.md`? · `infrastructure/CLAUDE.md`? · `infrastructure/sync/README.md`? · `tests/BASELINE.md`?
