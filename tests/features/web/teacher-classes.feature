Feature: Teacher classes and attendance
  # Web lane (bd-hnhlgn.8): `npm run e2e:web -- teacher-classes`. Covers: portal/src/portal/teacher/classes/**, teacher/attendance/**, PortalClasses.tsx.
  # Runs on the local stack with the demo school network (password Demo2026). Each page must be HEALTHY: it settles
  # where expected (not bounced to /portal/login), throws no page error, gets no 5xx from the API, shows no error
  # screen, and renders its own heading/content.

  @TK01
  Scenario: Teacher app v2: My Classes lists her class, and Attendance opens
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/classes
    Then My Classes shows "Classes" with at least one
    When she opens /portal/teacher/attendance
    Then Attendance opens

  @TK02
  Scenario: Classic portal: My classes opens, and /portal/attendance lands on her analytics
    Given the teacher app v2 and the coach app v2 are off
    And demo teacher 03000000911 is signed in
    When she opens /portal/classes
    Then My classes opens
    When she opens /portal/attendance
    Then /portal/attendance settles on /portal/coaching/analytics, with Attendance

  @TK03
  Scenario: Teacher app v2: Remove class asks first; Keep leaves it, Remove takes it off My Classes
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    And she has added a class she was not already on
    When she opens that class and taps "Remove class"
    Then a tray asks first, with "Keep" and "Remove"
    When she taps "Keep"
    Then the tray closes and the class is still on her list
    When she taps "Remove class" again and then "Remove"
    Then she is back on My Classes with one class fewer, and that class is not listed
    And no page error or 5xx happened

  @TK04 @data
  Scenario: Teacher app v2: Add students is rows, numbered from 1, and saves each name as typed
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    And she has added a class she was not already on, with no students
    When she opens that class and taps "Add students"
    Then a page opens with two empty rows, roll 1 and roll 2, and no paste box
    When she types "Ayesha" in roll 1 and "Khan, Bilal" in roll 2
    And she taps "Add student" and types "Hira" in roll 3
    And she taps "Save 3 students"
    Then it says "3 students added"
    And the class roster is Ayesha, "Khan, Bilal" and Hira as rolls 1, 2 and 3, each name exactly as typed
    And the three children are saved on that class as rolls 1, 2 and 3, active, each name exactly as typed
    And no other class or student list is added, changed or removed
    And no child is on the class twice
    And no page error or 5xx happened

  @TK05
  Scenario: Teacher app v2: tapping a child opens Edit student; Save fixes the name and keeps the roll no
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    And she has added a class she was not already on, with one student "Fatma" as roll 1
    When she opens that class and taps the row for "Fatma"
    Then the Edit student tray opens with the name box focused and holding "Fatma"
    And "Save" is off until the name changes
    When she changes the name to "Fatima" and taps "Save"
    Then the tray closes and it says "Name saved"
    And the class roster is Fatima as roll 1, the same child, with no other student
    And the row has no bin; "Remove student" is inside the tray
    And no page error or 5xx happened

  @TK06
  Scenario: Teacher app v2: Add a class asks only class, section and shift; a class she is already on is not saved again
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    And she has added a class she was not already on
    When she opens Add a class
    Then there is no Subjects field, the year is shown on top, and the Section note says "No sections: select A"
    And "Save class" is off until a class, a section and a shift are all chosen
    When she chooses that same class, section and shift and taps "Save class"
    Then it says "Already on your list" with that class, and no class is posted
    When she taps "Open class"
    Then that class's page opens
    And no page error or 5xx happened

  # bd-ehz254.32 — Send on WhatsApp for the register when her chat has been quiet a day: the bot holds the file back
  # (bd-t9mxp.1) and the page said only "Not sent" (prod 4 Dec: 9 taps, 3 teachers). @unit-only: a shut 24 h
  # WhatsApp window cannot be staged on the local demo stack (no WhatsApp). Unit: portal/src/portal/teacher/attendance/register-send.test.tsx
  # and tests/portal/bd-fmf24g.7-teacher-attendance.test.js
  @unit-only
  Scenario: Teacher app v2: a register held back by a quiet WhatsApp chat tells her to message us first
    Given her WhatsApp chat with us has been quiet for more than a day
    And she is on Download register for her class
    When she taps Send on WhatsApp
    Then the page says "WhatsApp us first", not a bare "Not sent"
    And the server answers 409 with the reason, never a 5xx
    And when our tap-to-get message went out instead, the page says "Tap our WhatsApp message"

  # bd-ehz254.60 — one add-pupils row over 200 letters (prod 22 Dec: a whole list typed on one line) failed the save
  # with "Could not add the students. Please try again.", which can never work. @unit-only: the refusal is a server
  # answer the unit suite covers end to end (service, bot route, portal route): tests/classes/add-students-name-too-long.test.js
  @unit-only
  Scenario: Teacher app v2: a pupil name over 100 letters is refused with a reason, not "try again"
    Given she is on Add students for her class
    When she types a row longer than 100 letters and taps Save
    Then the page says to put one child on each line, up to 100 letters each
    And the server answers 400 with name_too_long, never a 5xx
    And no child from that save is added to the class
