Feature: Teacher digital coaching and coach visits
  # Web lane (bd-hnhlgn.8): `npm run e2e:web -- teacher-coaching`. Covers: portal/src/portal/teacher/coaching/**, teacher/observations/**, PortalCoaching*.tsx.
  # Runs on the local stack with the demo school network (password Demo2026). Each page must be HEALTHY: it settles
  # where expected (not bounced to /portal/login), throws no page error, gets no 5xx from the API, shows no error
  # screen, and renders its own heading/content.

  @TC01
  Scenario: Teacher app v2: Digital Coaching lists her recent observations
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/coaching
    Then Digital Coaching opens on Start DC observation and Summary
    When she opens /portal/teacher/coaching/all
    Then Summary shows "Recent DC Observations"

  @TC02
  Scenario: Teacher app v2: coach visits (Observations) open
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/observations
    Then Observations opens

  @TC03
  Scenario: Classic portal: Coaching opens
    Given the teacher app v2 and the coach app v2 are off
    And demo teacher 03000000911 is signed in
    When she opens /portal/coaching
    Then Coaching opens

  @TC04
  Scenario: Teacher app v2: Start DC observation opens its one screen
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/coaching/new
    Then the one screen opens on "Start DC observation"

  @TC05
  Scenario: Teacher app v2: the link for a recording kept from WhatsApp opens the one screen
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/coaching/new?recording=whatsapp
    Then the one screen opens on "Start DC observation"

  @TC06
  Scenario: Teacher app v2: an FLN plan opens Start DC observation with the plan attached
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/coaching/new?grade=2&plan=fln:10208&subjectName=Numeracy&title=Counting%20to%2010
    Then the one screen opens on "Start DC observation"
    And the plan "Counting to 10" is already attached

  @TC07
  Scenario: Teacher app v2: an FLN plan she opened is listed in the Lesson plan tray
    Given the teacher app v2 is on and the coach app v2 is off
    And the FLN lesson-plan switch is on
    And demo teacher 03000000911 is signed in
    When she opens the FLN plan /portal/fln/p/10208
    And she opens /portal/teacher/coaching/new?grade=2&subjectName=Numeracy
    And she taps Lesson plan
    Then the tray lists that FLN plan under her recent plans

  @TC08
  Scenario: Teacher app v2: an FLN lesson she never opened can be picked from the library
    Given the teacher app v2 is on and the coach app v2 is off
    And the FLN lesson-plan switch is on
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/coaching/new?grade=2&subjectName=Numeracy
    And she taps Lesson plan, then From the library
    Then the Numeracy lesson list for grade 2 opens
    When she taps a lesson
    Then she is back on Start DC observation with that lesson attached

  # bd-o15qnr.55 (queue #363) — a teacher's Digital Coaching take recorded on a COACH's phone now starts tied to a
  # Digital Coaching visit, so it is never listed as a recording with no teacher. Written by hand (@draft): the web
  # driver cannot hold a recording on the phone yet.
  @NYU04 @draft
  Scenario: Coach phone: a teacher's Digital Coaching take is kept as a Digital Coaching recording, not as one with no teacher
    Given the teacher app v2 is on and the coach app v2 is on for this phone's owner
    And demo coach 03000000901 is signed in
    When a teacher's Digital Coaching take is recorded on her phone and stopped before it is sent
    Then the kept copy on the phone is tied to a Digital Coaching visit
    And her Observe page does not list it as "Recording, no teacher"

  # Queue #472 — hand-written (@draft): needs a teacher enrolled in the TDE focus and a focused report stored for her,
  # which the web driver cannot set up yet. Unit: tests/portal/bd-z3cadk-report-extras.test.js,
  # portal/src/portal/teacher/ui/ReportBody.test.tsx
  @TC09 @draft
  Scenario: A focused report's page shows the focus banner and last time's action without a status pill
    Given the teacher app v2 is on and the teacher is enrolled in the Teacher Development Engine
    And her report was written as the focused report
    When she opens the report page
    Then one amber banner under the heading names her focus skill and the day she started on it
    And "Last time we asked" shows the earlier action and the line from this recording, with no status pill
    And for any other teacher the page has no banner and is unchanged
