# Drafts — NOT submitted to Meta

The WhatsApp templates here are **drafts**. They live in `drafts/` on purpose: `../publish-templates.sh` submits every
`*.json` in the folder ABOVE this one, so nothing here can be sent to Meta by running it. Submitting any of them (and
sending any real message) needs the operator's explicit go, per WABA: sandbox, staging and production each need their
own submission and approval.

## `coach_report_ready_v1` (en, ur) — the coach's report link when her 24-hour window is closed

Coach reports in the app: a coach's debrief report (and, later, her weekly report) is a page in the coach app. If she
neither opens it nor closes its Home card, ONE WhatsApp message follows with a link straight to it. Inside her 24-hour
window that is a free-form `cta_url` button and needs no template; outside it, this UTILITY template is the only way:
no header, a fixed body with no variables (it names neither the teacher nor the report's contents: messages get
forwarded), the footer "NIETE Digital Coach", and one URL button ("Open my report" / «میری رپورٹ کھولیں») on
`https://portal.niete.edu.pk/go/{{1}}`, where `{{1}}` is a one-tap app link token (`app-login-link.js`, the door every
coach link on staging and production uses), its target naming ONE report (`coach-report-target.js`: `coach_report:<id>`
or `coach_week:<Monday>`). The body says "coaching report", so one template serves both reports. Measured in code points
and held by `tests/portal/coach-report-template.test.js`. Per WABA: staging's button base is the staging portal, not
portal.niete.edu.pk; change the URL in the staging submission. (Sandbox's submission, 7 Nov, uses sandbox's own
`/t/{{1}}` door, which staging and production do not have.)

It is sent only when `app_settings.coach_report_template_enabled` is `true` (absent = off) AND the coach is on
`app_settings.coach_reports_app`; until then a closed window means no message (the Home card still shows the report).
Submitting it and switching it on need the operator's go, per environment. Template name override: env
`COACH_REPORT_TEMPLATE` on the bot services.

## `document_ready_v1` (en, ur) — a quiz sheet or attendance register held back by a closed 24-hour window (bd-t9mxp.1)

Outside the window Meta accepts a free-form document and refuses it later (131047), so the quiz hand-out sheet and the
attendance register were filed as sent and never arrived (queue #457: 417 sheets + 37 registers in the week to 30 Nov).
`bot/shared/services/document-window-guard.js` now checks the window first; when it is closed it sends this UTILITY
template instead: no header, one body variable `{{1}}` = what is ready (`docReadyQuizSheet` / `docReadyRegister` in
`ux-strings.js`, e.g. "Quiz sheet — Fractions"), the footer "NIETE Digital Coach", and one QUICK_REPLY ("Send it" /
«بھیج دیں») whose payload, set at send time, is `doc_ready_<kind>_<ref>`. Her tap reopens the window and
`doc-ready-tap.js` re-runs that delivery to her (the quiz resend; the portal's register send, with its own access checks).
No variable at either end of the body; one example. Body and footer are fixed except `{{1}}`, held to one line of at most
200 code points by the guard.

It is sent only when `app_settings.document_ready_window_template` names it (absent = off). Off, a closed window sends
NOTHING: the register answers `window_closed` (the portal no longer says "Sent on WhatsApp"), the quiz row records
`meta.window_closed`, and the teacher can still open or resend it from the app or `/quiz`.
**Not submitted to any WABA**: submitting it (per environment), and switching it on, needs the operator's explicit go.
