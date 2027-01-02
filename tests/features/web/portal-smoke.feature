Feature: Portal-wide smoke — every main page, every role
  # Web lane (bd-hnhlgn.8): `npm run e2e:web -- portal-smoke`. Covers: the web lane's SAFE subset: selected for shared plumbing (App.tsx, api.ts, the UI kit) and any portal file no area claims.
  # Runs on the local stack with the demo school network (password Demo2026). Each page must be HEALTHY: it settles
  # where expected (not bounced to /portal/login), throws no page error, gets no 5xx from the API, shows no error
  # screen, and renders its own heading/content.

  @PS01
  Scenario: Teacher app v2: every main page opens healthy
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher
    Then it opens healthy
    When she opens /portal/teacher/lessons
    Then it opens healthy
    When she opens /portal/teacher/coaching
    Then it opens healthy
    When she opens /portal/teacher/observations
    Then it opens healthy
    When she opens /portal/teacher/training
    Then it opens healthy
    When she opens /portal/teacher/assessment
    Then it opens healthy
    When she opens /portal/teacher/attendance
    Then it opens healthy
    When she opens /portal/teacher/classes
    Then it opens healthy
    When she opens /portal/teacher/analytics
    Then it opens healthy
    When she opens /portal/teacher/more
    Then it opens healthy
    When she opens /portal/teacher/profile
    Then it opens healthy

  @PS02
  Scenario: Classic portal (teacher): every main page opens healthy
    Given the teacher app v2 and the coach app v2 are off
    And demo teacher 03000000911 is signed in
    When she opens /portal/dashboard
    Then it opens healthy
    When she opens /portal/curriculum
    Then it opens healthy
    When she opens /portal/coaching
    Then it opens healthy
    When she opens /portal/training
    Then it opens healthy
    When she opens /portal/classes
    Then it opens healthy
    When she opens /portal/assessment
    Then it opens healthy
    When she opens /portal/account
    Then it opens healthy

  @PS03
  Scenario: Coach app v2: the Training Library, My schools and her account open healthy, every other coach page lands on the Training Library
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in
    When she opens /portal/coach/training
    Then it opens healthy
    When she opens /portal/coach/people
    Then it opens healthy
    When she opens /portal/coach
    Then it opens healthy (settles on /portal/coach/training)
    When she opens /portal/coach/schedule
    Then it opens healthy (settles on /portal/coach/training)
    When she opens /portal/coach/team
    Then it opens healthy (settles on /portal/coach/training)
    When she opens /portal/coach/reports
    Then it opens healthy (settles on /portal/coach/training)
    When she opens /portal/coach/analytics
    Then it opens healthy (settles on /portal/coach/training)
    When she opens /portal/coach/observe
    Then it opens healthy (settles on /portal/coach/training)
    When she opens /portal/coach/more
    Then it opens healthy
    When she opens /portal/coach/profile
    Then it opens healthy

  @PS04
  Scenario: Leader portal: every main page opens healthy
    Given the teacher app v2 and the coach app v2 are off
    And demo principal 03000000902 is signed in
    When she opens /portal/leader
    Then it opens healthy
    When she opens /portal/leader/teachers
    Then it opens healthy
    When she opens /portal/leader/observations
    Then it opens healthy
    When she opens /portal/leader/school-analytics
    Then it opens healthy
    When she opens /portal/leader/lessons
    Then it opens healthy
    When she opens /portal/leader/child-test
    Then it opens healthy

  @PS05
  Scenario: Signed out: login, password reset, privacy and delete-account open healthy
    Given nobody is signed in
    When she opens /portal/login
    Then it opens healthy
    When she opens /portal/reset-password
    Then it opens healthy
    When she opens /portal/privacy
    Then it opens healthy
    When she opens /portal/delete-account
    Then it opens healthy

  # bd-ehz254.70, bd-aye7st.6 — WhatsApp's browser on Android downloads the page icon again each time the page's size changes
  # (its bar slides as she scrolls), so the icon is inside the page and there is nothing to download.
  # Written by hand; driven by .claude/qa/web/flows/portal-smoke-page-icon.cjs. Unit: tests/portal/bd-ehz254.70-small-page-icon.test.js.
  @PS06
  Scenario: The page icon is inside the page, so a phone never downloads it
    Given nobody is signed in
    When she opens /portal/login
    And the page grows taller and shorter again in small steps, as it does when WhatsApp's bar slides
    Then it opens healthy
    And the page names one icon for the browser tab
    And that icon is a PNG picture under 2 KB carried in the page itself
    And the portal is never asked for an icon

  # bd-4joiqz — the leader family on the Lesson Plans pages. Written by hand; driven by
  # .claude/qa/web/flows/portal-smoke-leader-lessons.cjs (bd-q8wt5e.6.5).
  @LDR08 @draft
  Scenario: Leader family: the Lesson Plans pages open healthy for a coach and a principal off the teacher app
    Given the teacher app v2 and the coach app v2 are off
    And demo principal 03000000902 is signed in
    When they open /portal/teacher/lessons
    Then it opens healthy
    When they open /portal/teacher/lessons/new
    Then it opens healthy
    Given the coach app v2 is on
    And demo coach 03000000901 is signed in
    When they open /portal/teacher/lessons
    Then it opens healthy
    When they open /portal/teacher/lessons/new
    Then it opens healthy

  # bd-tuv2vc — a GB grade 1-5 plan's first page (the v10 card) links its "Full details ›" to the plan's own
  # section pages inside the same PDF. The viewer draws pages on a canvas, so each in-file link needs its own box.
  # Unit cover: portal/src/portal/components/LessonPlanPage.jump.test.tsx. Not driven yet (no GB plan in DATA=demo).
  @LPV01 @draft
  Scenario: A GB plan's Full details link takes her to that section's page in the viewer
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens a GB grade 1 English plan from /portal/teacher/lessons
    Then it opens healthy
    When she taps "Full details ›" beside We Do on the plan's first page
    Then the viewer scrolls to the page where We Do starts
    And no new tab or app opens
