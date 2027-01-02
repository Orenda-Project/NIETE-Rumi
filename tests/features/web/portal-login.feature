Feature: Portal sign-in
  # The teacher + coach portal's login page (portal/src/portal/pages/PortalLogin.tsx), driven in a real browser
  # by the web lane: `npm run e2e:web -- portal-login` (scripts/qa/e2e-web.sh, bd-hnhlgn.5).
  # Runs on the local stack with the demo school network (bot/scripts/e2e/portal-demo-seed.js, password Demo2026).
  # Server statuses → messages: portal/src/portal/auth/errors.ts (401 wrongPw, 400 checkNum; bd-xxi78f: 403 → Forgot
  # password titled "Set password", her number carried; 404 → "Register on WhatsApp" — never "No password yet" /
  # "No account found"). bd-xxi78f: the page is the number and the password; the WhatsApp-code sign-in is gone.

  Background:
    Given the portal is open at /portal/login

  # Where a sign-in LANDS depends on the app switches (app_settings portal_teacher_v2 / portal_coach_v2), so every
  # home scenario sets them first, on the run's own database. "Lands on" = where the URL settles, not its first stop:
  # login goes /portal/dashboard -> /portal/leader (a leader) -> /portal/teacher (teacher app v2).

  @PL01
  Scenario: Classic portal: a teacher signs in and lands on her dashboard
    Given the teacher app v2 and the coach app v2 are off
    When she enters demo teacher 03000000911 and the password Demo2026
    And she taps Log in
    Then she is on /portal/dashboard

  @PL02
  Scenario: Classic portal: a principal signs in and lands on the leader portal
    Given the teacher app v2 and the coach app v2 are off
    When he enters demo principal 03000000902 and the password Demo2026
    And he taps Log in
    Then he is on /portal/leader

  @PL03
  Scenario: A wrong password is named under the password box
    When she enters demo teacher 03000000911 and the password not-her-password
    And she taps Log in
    Then the password box is marked invalid and says "Wrong password"
    And she is still on /portal/login

  @PL04
  Scenario: A number that is not registered is offered Register on WhatsApp, never "No account found"
    When she enters 03009999999 and any password
    And she taps Log in
    Then a "Register on WhatsApp" button opens the bot's chat with /register typed
    And the page never says "No account found"

  @PL05
  Scenario: A malformed number is stopped before it is sent
    When she enters 12345 and any password
    And she taps Log in
    Then the phone box is marked invalid and says "Check the number"
    And no /login request was sent

  @PL06
  Scenario: An account with no password yet is sent to set one, not shown an error page
    # bd-vdstfr / NIETE #2048: this answered 500 before the fix; now 403 PASSWORD_NOT_SET (bd-xxi78f: → set a password).
    Given demo teacher 03000000919 is activated but has no password saved
    When she enters 03000000919 and any password
    And she taps Log in
    Then she is on /portal/reset-password, titled "Set password", with 03000000919 filled in

  @PL07
  Scenario: Forgot password opens the reset page with her number carried over
    When she enters demo teacher 03000000911
    And she taps Forgot password
    Then she is on /portal/reset-password

  @PL08
  Scenario: Teacher app v2: a teacher signs in and lands on the teacher home
    Given the teacher app v2 is on and the coach app v2 is off
    When she enters demo teacher 03000000911 and the password Demo2026
    And she taps Log in
    Then she settles on /portal/teacher

  @PL09
  Scenario: Teacher app v2: a principal lands on the teacher home too (the teacher app plus her school)
    Given the teacher app v2 is on and the coach app v2 is off
    When he enters demo principal 03000000902 and the password Demo2026
    And he taps Log in
    Then he settles on /portal/teacher

  @PL10
  Scenario: Coach app v2: a coach signs in and lands on the coach home
    Given the teacher app v2 is off and the coach app v2 is on
    When she enters demo coach 03000000901 and the password Demo2026
    And she taps Log in
    Then she settles on /portal/coach

  @PL11
  Scenario: One-tap sign-in from WhatsApp: /menu sends a link that opens her teacher home, signed in
    # The whole round trip on one local stack (bd-hnhlgn.7): the bot behind the mock WhatsApp (Graph API), the portal,
    # one database. Link: bot/shared/services/app-redirect.service.js sendAppLink → <PORTAL_URL>/go/<token>;
    # consumed by dashboard/routes/app-login.routes.js GET /go/:token (session, then 303 to her home).
    Given "Open the NIETE app" from /menu is on for teachers (app_redirect_menu = "teachers")
    And the teacher app v2 is on
    When demo teacher 923000000911 sends /menu on the mock WhatsApp
    Then the bot replies with a link to this run's portal at /go/<token>
    When she opens that link in the browser
    Then she settles on /portal/teacher, signed in, without typing a password

  @PL12 @obsolete
  Scenario: A code on WhatsApp signs her in: number, Send code, the code, her dashboard — no password
    Given the teacher app v2 and the coach app v2 are off
    When she enters demo teacher 03000000911
    And she taps Send code
    Then the code step opens, saying it was sent on WhatsApp
    When she enters the code
    And she taps Log in
    Then she is on /portal/dashboard
    # OBSOLETE 2026-10-20 (bd-xxi78f): the operator took the WhatsApp-code sign-in off the login page; the page is the
    # number and the password, and a code on WhatsApp is only Forgot password's (PL07). The server routes
    # /request-code and /verify-code stay one release (bd-pm4blf). Proposed for deletion — not deleted. The web-lane
    # driver reports it as blocked.

  @PL13
  Scenario: One-tap sign-in from a Send to teacher message lands on the FLN plan, whatever the teacher-app switch says
    # PR-E (m-links): a /go token whose feature is fln:<id> (bot/shared/services/fln-go-target.js) is signable
    # (app-login-link.js linkable) and lands on /portal/fln/p/<id>?src=send (app-login.routes.js landing line).
    # Every other /go feature lands exactly where it did before (PL11 unchanged).
    Given the bot minted a /go link for the demo teacher with the target fln:11156
    And the teacher app v2 is off for the demo teacher
    When the demo teacher opens that link in the browser
    Then the teacher settles on /portal/fln/p/11156, signed in, without typing a password
    When the link is altered by one character
    Then the "get a new link" page opens and nobody is signed in

  # Run on sandbox by the QA agent: nothing in the bot mints this link yet (the report button's sender will call
  # signAppLink(userId, 'assessment_report', journeyId, {grade, subject, chapter})), so the run mints it by hand.
  @PL20 @sandbox
  Scenario: One-tap sign-in from the class report's Make a test button opens the paper maker with the class filled in
    # app-login-link.js: the assessment_report token may carry {grade, subject, chapter}; app-login.routes.js lands on
    # /portal/teacher/assessment/new/class?origin=report&grade=&subject=&chapter= (bd-pw1ccr.2). Every other /go
    # feature lands exactly where it did before (PL11, PL13 unchanged).
    Given a /go link for the demo teacher with the target assessment_report, Grade 3, English, chapter 4
    And the teacher app v2 is on for the demo teacher
    When the demo teacher opens that link in the browser
    Then she is signed in without typing a password
    And the paper maker shows Grade 3, English, chapter 4 chosen, on the step after Class
    When the same link is opened by a teacher who is not on the teacher app v2
    Then she lands on today's portal home

  @PL14
  Scenario: The analytics accounts' own sign-in asks for an account name and a password only, and a refused name stays on it
    # portal/src/portal/auth/AnalyticsLogin.tsx at /portal/analytics/login: no phone, no Send code, no "Use … instead",
    # no Forgot password. The server answers a wrong name and a wrong password with one 401 (loginByAccountName), so
    # the page says "Couldn't log in"; the API client's 401 handler leaves her on this page, never /portal/login.
    When she opens /portal/analytics/login
    Then it asks for an account name and a password, with one Log in button
    And it offers no phone number, no Send code, no "Use … instead" and no Forgot password
    When she enters the account name no_such_account and any password
    And she taps Log in
    Then the page says "Couldn't log in"
    And she is still on /portal/analytics/login

  @PL15
  Scenario: Admin login opens the account-name sign-in
    # bd-xxi78f: name accounts (analytics) no longer type a name into the phone field; the login has one button to
    # their own page (portal/src/portal/auth/AnalyticsLogin.tsx).
    When she taps Admin login
    Then she is on /portal/analytics/login, asked for an account name and a password
    And the page is titled "NIETE Admin" with an "Admin" badge above the title

  @PL16
  Scenario: Back on the Admin sign-in returns to the regular login
    # bd-xxi78f.5: the band's Back arrow (lib/useBack): one step back when she came from the login, the login itself
    # when nothing of the app is behind the page (the old ICT dashboard's redirect).
    When she taps Admin login
    And she taps Back
    Then she is on /portal/login, asked for a phone number and a password
    When she opens /portal/analytics/login directly
    And she taps Back
    Then she is on /portal/login

  @PL17
  Scenario: Register on WhatsApp opens this deployment's own bot, or is not shown when none is configured
    # The portal is one build served by every tier, so it names no bot number. The number comes from the server at
    # runtime: GET /api/portal/config answers `bot` (WHATSAPP_BOT_NUMBER, else REFERRAL_BOT_NUMBER, else null).
    # The server's own chat link wins; without one, `bot`; without either, no WhatsApp button (never another tier's
    # bot). The same rule drives the landing page's Meet Rumi buttons and the dashboard's Open WhatsApp.
    When she enters a number that is not registered and any password
    And she taps Log in
    Then the "Register on WhatsApp" button opens a wa.me chat with the bot number /api/portal/config answers as bot
    When /api/portal/config answers no bot number and the server sends no chat link with its answer
    And she enters that number and any password again and taps Log in
    Then no WhatsApp button is shown
    And the page still says "Not registered yet", never "No account found"

  @PL18
  Scenario: Ten wrong passwords on one number stop its password sign-in for a while, even with the right password
    # bd-e0dqwz: dashboard/lib/auth-rate-limits.js — 10 wrong passwords on one account in 15 minutes, from any device,
    # and the next try is refused (429) until the window ends; a right password never counts toward it. The page shows
    # its own "Too many tries" for any 429 (portal/src/portal/auth/errors.ts). Demo teacher 03000000917 is one no other
    # scenario signs in as, so the lock reaches nothing else in the run.
    When she enters demo teacher 03000000917 and a wrong password, and taps Log in, 10 times
    Then every one of those is answered "Wrong password" under the password box
    When she enters 03000000917 and the password Demo2026
    And she taps Log in
    Then the page says "Too many tries"
    And she is still on /portal/login

  # bd-zrdvmi.28 (operator, 19 Nov: "Links last 7 days"). The run mints the links by hand with this run's signAppLink,
  # its clock set back, since a real 7-day wait is not a test (driver: .claude/qa/web/features/portal-login.cjs PL19).
  @PL19
  Scenario: A one-tap link works for 7 days; after that it opens the get-a-new-link page with its button
    # app-login-link.js TTL_S = 7 days (was 24 h); app-login.routes.js renders the en+ur page with a wa.me button
    # that types /portal to this deployment's bot. Unit proof: tests/app-redirect/app-link-seven-days.test.js.
    Given a /go link for the demo teacher with the target lesson_plan, minted 6 days ago
    And the teacher app v2 is on for the demo teacher
    When the demo teacher opens that link in the browser
    Then she settles on /portal/teacher/lessons, signed in, without typing a password
    Given a /go link for the demo teacher with the target lesson_plan, minted 7 days and 1 minute ago
    When the demo teacher opens that link in the browser
    Then the "get a new link" page opens and nobody is signed in
    And it says "Links last 7 days." in English and "لنک ۷ دن تک چلتا ہے۔" in Urdu
    And its "Get a new link" button opens WhatsApp to this deployment's bot with /portal typed

  @PL21
  Scenario: An Admin signs in on the account-name page; a wrong password there reads the same as an unknown name
    # dashboard/routes/portal.routes.js loginByAccountName: after the analytics accounts, a live users.role 'admin' who
    # holds the name. One refusal for a wrong name and a wrong password (PL14), so the page never tells a name exists.
    # Where an Admin lands: portal/src/portal/lib/homeRoute.ts. The screen itself: user-management.feature.
    Given User management is switched on and there is an admin account with a name of its own
    When the admin opens /portal/analytics/login and enters that name and a wrong password
    And taps Log in
    Then the page says "Couldn't log in"
    And the admin is still on /portal/analytics/login, signed out
    When the admin enters the right password
    And taps Log in
    Then the admin settles on /portal/admin/users
