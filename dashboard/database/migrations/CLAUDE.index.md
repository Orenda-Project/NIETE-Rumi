# migrations — full index (generated)

<!-- kg:index repo=NIETE-Rumi dir=dashboard/database/migrations -->
Every row the door could not hold, ungrouped. Not auto-loaded; same hop as `CLAUDE.md`.

## Children (all, generated)
| path | purpose |
|---|---|
| `001_add_api_usage_tracking.sql` | Creates api_usage_log and api_health_snapshots tables for API-health dashboard usage and health-check tracking. |
| `001_add_media_urls_to_conversations.sql` | Adds media_url, media_id, mime_type columns to conversations for audio/PDF playback in the dashboard. |
| `001_create_funnel_tables.sql` | Creates website_visits, cta_clicks, chat_starts funnel tables (website to registration journey). |
| `002_add_user_funnel_columns.sql` | Adds source, session_id, first_message_at, registered_at to users plus indexes for funnel attribution. |
| `002_dashboard_users_rbac.sql` | Creates dashboard_users table (email, role, invite token) for dashboard role-based access control and invitations. |
| `007_retention_calculation_function.sql` | Defines calculate_retention() Postgres function returning weekly cohort retention rates by feature type. |
| `008_users_by_last_activity.sql` | Adds a DB function returning users sorted by most recent conversation so active users surface first in the users list. |
| `009_create_ama_tables.sql` | Creates ama_conversations, ama_messages and query audit-log tables for the dashboard Ask-Me-Anything chat. |
| `011_add_chart_image_url.sql` | Adds chart_image_url to ama_messages to store GPT-generated chart images. |
| `013_create_video_requests_table.sql` | Creates video_requests table tracking educational video generation status, steps, script and slide URLs. |
| `014_create_release_notes_table.sql` | Creates release_notes table (version, category, environment, published_at) for the public changelog feed. |
| `015_create_broadcast_tables.sql` | Creates broadcast_logs and per-recipient delivery tables for admin WhatsApp broadcasts with filters and audit info. |
| `016_add_byof_role_to_dashboard_users.sql` | Adds dashboard_users.byof_role (reporter/approver) with CHECK and index to gate Build-Your-Own-Feature access. |
| `017_create_byof_tables.sql` | Creates BYOF tables (sessions, messages, plans, pgvector duplicate detection) for conversational bug/feature reporting. |
| `018_partner_rbac_system.sql` | Partner RBAC/ABAC: access_scopes tables, helper functions and RLS isolating partner data by country/school/phone. |
| `019_rls_related_tables.sql` | Forces RLS on coaching_sessions, video_requests, lesson_plan_requests, reading_assessments; grants portal_app_user. |
| `020_invitations_and_scope_updates.sql` | Adds invitations table and access_scopes.updated_at trigger for partner invitations; superseded by the _fixed copy. |
| `020_invitations_and_scope_updates_fixed.sql` | Idempotent rewrite of migration 020 (invitations table, access_scopes updated_at trigger). |
| `021_fix_retention_use_created_at.sql` | Redefines calculate_retention() so cohorts use users.created_at (all users) instead of registration_completed_at. |
| `022_create_dashboard_materialized_views.sql` | Creates mv_dashboard_stats, mv_users_activity, mv_retention_cohorts and refresh function to cut dashboard load to <50ms. |
| `023_fix_mv_permissions.sql` | Grants SELECT on the dashboard materialized views to PUBLIC to fix permission-denied for the portal's DB role. |
| `024_add_scope_dimensions_to_mvs.sql` | Rebuilds mv_users_activity with country_code, school_name_lower, is_test_user indexed columns for partner reads. |
| `025_fix_mv_dashboard_stats_refresh.sql` | Fixes mv_dashboard_stats CONCURRENTLY refresh (bad unique index from 024) that left it stale since July; bd-ri5o9.7. |
| `add_lesson_plan_pdf_url.sql` | Adds lesson_plans.pdf_url (Gamma-generated PDF link) with a partial index. |
| `add_portal_authentication.sql` | Adds users.portal_password_hash, invite token/expiry, activation, last-login and reset-code columns for portal login. |
| `test_connection.sql` | One-off connectivity probe SELECT (database, user, version); not a schema change. |
| `test_migration_20251107.sql` | Throwaway test migration creating migration_test table to prove programmatic SQL execution works. |

## Who reads this (all, generated)
- column `access_scopes.dashboard_user_id` (written by `018_partner_rbac_system.sql`) ← read by `dashboard/services/auth.service.js:45:ab5cd5e1`
- column `api_usage_log.created_at` (written by `001_add_api_usage_tracking.sql`) ← read by `dashboard/services/api-health/soniox.service.js:47:a2e0be99` · `dashboard/services/api-health/uplift.service.js:47:a2e0be99`
- column `api_usage_log.estimated_cost` (written by `001_add_api_usage_tracking.sql`) ← read by `dashboard/services/api-health/soniox.service.js:45:d8d3ca8f` · `dashboard/services/api-health/uplift.service.js:45:d8d3ca8f`
- column `api_usage_log.service` (written by `001_add_api_usage_tracking.sql`) ← read by `dashboard/services/api-health/soniox.service.js:46:637ddbd5` · `dashboard/services/api-health/uplift.service.js:46:c18825f7`
- column `api_usage_log.units_consumed` (written by `001_add_api_usage_tracking.sql`) ← read by `dashboard/services/api-health/soniox.service.js:45:d8d3ca8f` · `dashboard/services/api-health/uplift.service.js:45:d8d3ca8f`
- column `broadcast_logs.admin_user_id` (written by `015_create_broadcast_tables.sql`) ← read by `dashboard/database/queries.js:1938:5f9dec7a`
- column `broadcast_logs.admin_username` (written by `015_create_broadcast_tables.sql`) ← read by `dashboard/database/queries.js:1911:df477af9`
- column `broadcast_logs.completed_at` (written by `015_create_broadcast_tables.sql`) ← read by `dashboard/database/queries.js:1960:cf8671c6`
- column `broadcast_logs.created_at` (written by `015_create_broadcast_tables.sql`) ← read by `dashboard/database/queries.js:1757:e8356999`
- column `broadcast_logs.filters` (written by `015_create_broadcast_tables.sql`) ← read by `dashboard/database/queries.js:1981:74f3f5ef`
- column `broadcast_logs.id` (written by `015_create_broadcast_tables.sql`) ← read by `bot/shared/services/fa-video/broadcast.js:96:bb1c0a61` · `dashboard/database/queries.js:1774:63b406ac`
- column `broadcast_logs.message_content` (written by `015_create_broadcast_tables.sql`) ← read by `dashboard/database/queries.js:1939:7c047fd6`
- column `broadcast_logs.status` (written by `015_create_broadcast_tables.sql`) ← read by `dashboard/database/queries.js:1911:df477af9`
- column `broadcast_logs.template_name` (written by `015_create_broadcast_tables.sql`) ← read by `bot/shared/services/fa-video/broadcast.js:96:bb1c0a61` · `dashboard/database/queries.js:1981:74f3f5ef`
- column `broadcast_messages.broadcast_id` (written by `015_create_broadcast_tables.sql`) ← read by `bot/shared/services/fa-video/broadcast.js:102:f5b2d92c` · `bot/whatsapp-bot.js:165:94ad840a` · `dashboard/database/queries.js:1875:d1becd29`
- column `broadcast_messages.id` (written by `015_create_broadcast_tables.sql`) ← read by `bot/shared/services/fa-video/broadcast.js:102:f5b2d92c` · `bot/whatsapp-bot.js:165:94ad840a` · `dashboard/database/queries.js:1894:ac337155`
- column `broadcast_messages.message_id` (written by `015_create_broadcast_tables.sql`) ← read by `bot/whatsapp-bot.js:166:8d350454`
- column `broadcast_messages.phone_number` (written by `015_create_broadcast_tables.sql`) ← read by `bot/shared/services/fa-video/broadcast.js:102:f5b2d92c` · `dashboard/database/queries.js:1894:ac337155`
- column `broadcast_messages.replied_at` (written by `015_create_broadcast_tables.sql`) ← read by `bot/whatsapp-bot.js:423:4580dbde`
- column `broadcast_messages.sent_at` (written by `015_create_broadcast_tables.sql`) ← read by `bot/whatsapp-bot.js:424:dcdfb840`
- column `broadcast_messages.status` (written by `015_create_broadcast_tables.sql`) ← read by `bot/shared/services/fa-video/broadcast.js:102:f5b2d92c` · `bot/whatsapp-bot.js:165:94ad840a` · `dashboard/database/queries.js:1896:f2fa95b2`
- column `broadcast_messages.user_id` (written by `015_create_broadcast_tables.sql`) ← read by `bot/shared/services/fa-video/broadcast.js:102:f5b2d92c` · `bot/whatsapp-bot.js:421:219f5683` · `dashboard/database/queries.js:1876:9437903a`
- column `byof_approval_log.action` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:1022:e179198b`
- column `byof_approval_log.created_at` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:1022:e179198b`
- column `byof_approval_log.id` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:1022:e179198b`
- column `byof_approval_log.reason` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:1022:e179198b`
- column `byof_messages.created_at` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:133:142e8c51`
- column `byof_messages.session_id` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:132:dfe28e20`
- column `byof_plans.completed_at` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:1136:d461162a`
- column `byof_plans.created_at` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:442:e8356999`
- column `byof_plans.id` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:476:11b7281c`
- column `byof_plans.pr_url` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:654:c696fba0`
- column `byof_plans.session_id` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:441:dfe28e20`
- column `byof_plans.status` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:954:f8063afa`
- column `byof_sessions.created_at` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:944:5a0aae23`
- column `byof_sessions.id` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:120:a617a545`
- column `byof_sessions.status` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:944:5a0aae23`
- column `byof_sessions.title` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:1007:e9615765`
- column `byof_sessions.type` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:944:5a0aae23`
- column `byof_sessions.updated_at` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:165:60514017`
- column `byof_sessions.user_id` (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:164:219f5683`
- column `dashboard_users.byof_role` (written by `016_add_byof_role_to_dashboard_users.sql`) ← read by `dashboard/services/byof.service.js:359:3df8e978`
- column `dashboard_users.created_at` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/services/auth.service.js:231:19a724f0` · `dashboard/services/byof.service.js:920:6bc37086`
- column `dashboard_users.email` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/index.js:545:f2112f9b` · `dashboard/services/auth.service.js:231:19a724f0` · `dashboard/services/byof.service.js:359:3df8e978`
- column `dashboard_users.id` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/index.js:545:f2112f9b` · `dashboard/services/auth.service.js:37:a353bfba` · `dashboard/services/byof.service.js:336:8a647cbc` · `dashboard/test-rls-with-supabase-client.js:90:d498458b`
- column `dashboard_users.invite_expires_at` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/services/auth.service.js:117:e76eca16`
- column `dashboard_users.invite_token` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/services/auth.service.js:116:f91bcd01`
- column `dashboard_users.is_active` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/services/auth.service.js:21:f8c426e2` · `dashboard/services/byof.service.js:359:3df8e978`
- column `dashboard_users.last_login` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/services/auth.service.js:231:19a724f0`
- column `dashboard_users.password_hash` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/services/auth.service.js:190:7a1021df`
- column `dashboard_users.password_reset_expires_at` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/index.js:621:11311af9`
- column `dashboard_users.password_reset_token` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/index.js:622:a0112b9d`
- column `dashboard_users.role` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/services/auth.service.js:231:19a724f0` · `dashboard/services/byof.service.js:359:3df8e978`
- column `dashboard_users.username` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/index.js:545:f2112f9b` · `dashboard/services/auth.service.js:20:824c5b0f` · `dashboard/services/byof.service.js:359:3df8e978`
- column `lesson_plans.pdf_url` (written by `add_lesson_plan_pdf_url.sql`) ← read by `bot/shared/database/bot-helpers.js:419:5950c690` · `dashboard/routes/portal.routes.js:2971:bfdc3284`
- column `release_notes.category` (written by `014_create_release_notes_table.sql`) ← read by `dashboard/database/queries.js:1397:5084f150`
- column `release_notes.created_at` (written by `014_create_release_notes_table.sql`) ← read by `dashboard/database/queries.js:1397:5084f150`
- column `release_notes.environment` (written by `014_create_release_notes_table.sql`) ← read by `dashboard/database/queries.js:1398:c4f4a3e6`
- column `release_notes.icon` (written by `014_create_release_notes_table.sql`) ← read by `dashboard/database/queries.js:1397:5084f150`
- column `release_notes.id` (written by `014_create_release_notes_table.sql`) ← read by `dashboard/database/queries.js:1397:5084f150`
- column `release_notes.title` (written by `014_create_release_notes_table.sql`) ← read by `dashboard/database/queries.js:1397:5084f150`
- column `release_notes.version` (written by `014_create_release_notes_table.sql`) ← read by `dashboard/database/queries.js:1397:5084f150`
- column `users.first_message_at` (written by `001_create_funnel_tables.sql`, `002_add_user_funnel_columns.sql`) ← read by `dashboard/database/verify-funnel-migration.js:50:680bf0db`
- column `users.password_reset_code` (written by `add_portal_authentication.sql`) ← read by `dashboard/services/password-reset.service.js:207:b1bad50a`
- column `users.password_reset_expires_at` (written by `add_portal_authentication.sql`) ← read by `dashboard/services/password-reset.service.js:207:b1bad50a`
- column `users.portal_activated` (written by `add_portal_authentication.sql`) ← read by `bot/shared/services/portal-invite.service.js:203:d17654ef` · `bot/shared/services/quiz/web-quiz-student-join.js:264:4a7f1445` · `dashboard/routes/portal.routes.js:390:af8b00f9` · `bot/scripts/deployment/get-portal-test-tokens.js:46:0cecdbb4`
- column `users.portal_invite_expires_at` (written by `add_portal_authentication.sql`) ← read by `bot/shared/services/portal-invite.service.js:203:d17654ef` · `dashboard/routes/portal.routes.js:465:74e8e3d0`
- column `users.portal_invite_token` (written by `add_portal_authentication.sql`) ← read by `bot/shared/services/portal-invite.service.js:204:53285ac9` · `dashboard/routes/portal.routes.js:466:53285ac9`
- column `users.portal_password_hash` (written by `add_portal_authentication.sql`) ← read by `dashboard/routes/portal.routes.js:390:af8b00f9`
- column `users.registered_at` (written by `001_create_funnel_tables.sql`, `002_add_user_funnel_columns.sql`) ← read by `dashboard/database/verify-funnel-migration.js:50:680bf0db`
- column `users.session_id` (written by `001_create_funnel_tables.sql`, `002_add_user_funnel_columns.sql`) ← read by `dashboard/database/verify-funnel-migration.js:50:680bf0db`
- column `users.source` (written by `001_create_funnel_tables.sql`, `002_add_user_funnel_columns.sql`) ← read by `bot/shared/services/book-curriculum.service.js:78:2bc893ed` · `bot/shared/services/lp-own-gb.js:22:c25b95b0` · `dashboard/services/teacher-region.service.js:23:233b851e` · `dashboard/database/verify-funnel-migration.js:50:680bf0db`
- column `video_requests.completed_at` (written by `013_create_video_requests_table.sql`) ← read by `dashboard/routes/portal.routes.js:9447:0b0b6afb`
- column `video_requests.created_at` (written by `013_create_video_requests_table.sql`) ← read by `bot/shared/services/context.service.js:190:e8356999` · `dashboard/database/queries.js:748:06c5e28d` · `dashboard/routes/portal.routes.js:9447:0b0b6afb`
- column `video_requests.current_step` (written by `013_create_video_requests_table.sql`) ← read by `bot/workers/video-generation.worker.js:73:790c0376`
- column `video_requests.generation_time_seconds` (written by `013_create_video_requests_table.sql`) ← read by `dashboard/routes/portal.routes.js:9447:0b0b6afb`
- column `video_requests.id` (written by `013_create_video_requests_table.sql`) ← read by `bot/shared/services/context.service.js:328:8460890c` · `bot/shared/services/video/video-animation.service.js:363:df7f7cbf` · `bot/shared/services/video/video-assembly.service.js:212:df7f7cbf` · `bot/shared/services/video/video-image.service.js:432:df7f7cbf` (+5: `python3 kg/kg.py who-reads video_requests.id`)
- column `video_requests.language` (written by `013_create_video_requests_table.sql`) ← read by `bot/workers/sqs-worker.js:1620:0df645b0` · `dashboard/routes/portal.routes.js:9447:0b0b6afb`
- column `video_requests.pdf_url` (written by `013_create_video_requests_table.sql`) ← read by `bot/workers/video-generation.worker.js:73:790c0376` · `dashboard/routes/portal.routes.js:9447:0b0b6afb`
- column `video_requests.retry_count` (written by `013_create_video_requests_table.sql`) ← read by `bot/workers/sqs-worker.js:1620:0df645b0` · `bot/workers/video-generation.worker.js:360:d2f49837`
- column `video_requests.script_data` (written by `013_create_video_requests_table.sql`) ← read by `bot/workers/video-generation.worker.js:73:790c0376`
- column `video_requests.session_id` (written by `013_create_video_requests_table.sql`) ← read by `bot/workers/sqs-worker.js:1620:0df645b0`
- column `video_requests.slide_urls` (written by `013_create_video_requests_table.sql`) ← read by `bot/workers/video-generation.worker.js:73:790c0376` · `dashboard/routes/portal.routes.js:9447:0b0b6afb`
- column `video_requests.started_at` (written by `013_create_video_requests_table.sql`) ← read by `bot/workers/sqs-worker.js:1622:96ebd749`
- column `video_requests.status` (written by `013_create_video_requests_table.sql`) ← read by `bot/shared/services/context.service.js:189:a69ef692` · `bot/shared/services/feature-registration.service.js:160:abb6a119` · `bot/workers/sqs-worker.js:1621:184894e4` · `bot/workers/video-generation.worker.js:53:1099729a` (+2: `python3 kg/kg.py who-reads video_requests.status`)
- column `video_requests.topic` (written by `013_create_video_requests_table.sql`) ← read by `bot/shared/services/context.service.js:328:8460890c` · `bot/workers/sqs-worker.js:1620:0df645b0` · `dashboard/routes/portal.routes.js:9447:0b0b6afb`
- column `video_requests.user_id` (written by `013_create_video_requests_table.sql`) ← read by `bot/shared/services/context.service.js:188:219f5683` · `bot/shared/services/feature-registration.service.js:159:219f5683` · `bot/workers/sqs-worker.js:1620:0df645b0` · `dashboard/database/queries.js:823:31232ece` (+1: `python3 kg/kg.py who-reads video_requests.user_id`)
- column `video_requests.video_segment_urls` (written by `013_create_video_requests_table.sql`) ← read by `bot/workers/video-generation.worker.js:73:790c0376`
- column `video_requests.video_url` (written by `013_create_video_requests_table.sql`) ← read by `dashboard/routes/portal.routes.js:9447:0b0b6afb`
- column `website_visits.id` (written by `001_create_funnel_tables.sql`) ← read by `dashboard/routes/funnel-tracking.routes.js:84:c4cc30e2`
- column `website_visits.session_id` (written by `001_create_funnel_tables.sql`) ← read by `dashboard/routes/funnel-tracking.routes.js:85:3a858213`
- table `access_scopes` whole row (`*`) (written by `018_partner_rbac_system.sql`, `020_invitations_and_scope_updates.sql`, `020_invitations_and_scope_updates_fixed.sql`) ← read by `dashboard/services/auth.service.js:44:d2b02c3e`?
- table `broadcast_logs` whole row (`*`) (written by `015_create_broadcast_tables.sql`) ← read by `dashboard/database/queries.js:1756:d2b02c3e`?
- table `byof_approval_log` whole row (`*`) (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:1266:4d7ce3c1`?
- table `byof_messages` whole row (`*`) (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:131:d2b02c3e`?
- table `byof_plans` whole row (`*`) (written by `017_create_byof_tables.sql`) ← read by `dashboard/services/byof.service.js:440:d2b02c3e`?
- table `conversations` whole row (`*`) (written by `001_add_media_urls_to_conversations.sql`) ← read by `bot/shared/database/bot-helpers.js:316:d2b02c3e`? · `bot/shared/database/queries.js:26:7a0c163a`? · `dashboard/database/queries.js:699:7a0c163a`?
- table `dashboard_users` whole row (`*`) (written by `002_dashboard_users_rbac.sql`, `016_add_byof_role_to_dashboard_users.sql`, `018_partner_rbac_system.sql`) ← read by `dashboard/services/auth.service.js:19:d2b02c3e`?
- table `lesson_plans` whole row (`*`) (written by `add_lesson_plan_pdf_url.sql`) ← read by `bot/shared/services/feature-registration.service.js:140:7a0c163a`? · `dashboard/database/queries.js:722:7a0c163a`?
- table `release_notes` whole row (`*`) (written by `014_create_release_notes_table.sql`) ← read by `dashboard/database/queries.js:1418:d2b02c3e`?
- table `users` whole row (`*`) (written by `001_create_funnel_tables.sql`, `002_add_user_funnel_columns.sql`, `add_portal_authentication.sql`) ← read by `bot/shared/database/bot-helpers.js:33:2ebcf687`? · `bot/shared/database/queries.js:14:77bc023b`? · `dashboard/database/queries.js:692:7a0c163a`? · `dashboard/routes/portal.routes.js:294:d2b02c3e`? (+1: `python3 kg/kg.py who-reads users`)
- table `video_requests` whole row (`*`) (written by `013_create_video_requests_table.sql`) ← read by `bot/shared/services/feature-registration.service.js:158:7a0c163a`? · `bot/shared/services/video/video-session.service.js:145:3a0a473e`? · `dashboard/database/queries.js:746:7a0c163a`? · `dashboard/routes/portal.routes.js:9506:d2b02c3e`?
- table `dashboard_users` (written by `002_dashboard_users_rbac.sql`) ← read by `dashboard/index.js:544:36baffc0`? · `dashboard/middleware/auth.js:76:9a69d293`? · `dashboard/middleware/rbac/feature-access.js:53:9a69d293`? · `dashboard/middleware/rbac/rbac.js:49:9a69d293`? (+5: `python3 kg/kg.py who-reads dashboard_users`)
- table `feature_permissions` (written by `018_partner_rbac_system.sql`) ← read by `dashboard/middleware/rbac/feature-access.js:71:650ab5c2`?
- table `release_notes` (written by `014_create_release_notes_table.sql`) ← read by `dashboard/database/queries.js:1396:fd8949a0`?

## Tests (all, generated)
- (none)

## Related (all, generated)
- docs: `dashboard/database/CLAUDE.md`?
