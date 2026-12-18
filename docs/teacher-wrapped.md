# Taleemabad Wrapped (teacher app)

A teacher's own year in Rumi as a story: hello, a slide per count she has data for, her busiest month, (a teacher like
her), and a share card. Counts only, never a score; her first name only. Queue #499, after Haroon's "Teacher Wrapped and
Connect" mockup. **Everything is behind switches and OFF.**

| Switch (`app_settings`) | Scope | On means |
|---|---|---|
| `portal_teacher_wrapped` | per user (`true`, a list of `users.id`, or `"teachers"`) | `GET /api/portal/me/wrapped`, the page `/portal/teacher/wrapped`, Home's "My 2026 Wrapped" row (`features.teacherWrapped`, rides with the teacher app) |
| `portal_wrapped_public` | one app-wide row | the share link `/w/<token>` (her first name + three counts on a public page, "Try Rumi" button). Off: no link, the card shares plain text |

- Data: `dashboard/services/teacher-wrapped.service.js`, read live for the session's user, Pakistan calendar year. Same
  count rules as Home's "Last 30 days" (docs/teacher-activity-store.md): plans, taught, DC observations, quizzes, papers.
  No new table, column or migration.
- Peer connect: `peerFor()` returns `null` until the pairing rule is decided; the page draws the slide only when the server
  sends a peer.
- Share link: `dashboard/services/wrapped-share-token.js`, a signed token that carries the first name and three counts
  (no database row); 90 days. Public page: `dashboard/routes/wrapped-public.routes.js`.
- Portal: `portal/src/portal/teacher/wrapped/` (copy EN + UR, the Urdu machine-drafted: needs a human read before live).
- Sending the link to teachers (a template, marketing cost) is a separate decision and is not built here.
