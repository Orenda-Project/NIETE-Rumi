Feature: Teacher training
  # Web lane (bd-hnhlgn.8): `npm run e2e:web -- teacher-training`. Covers: portal/src/portal/teacher/training/**, PortalTraining*.tsx, PortalVideo*.tsx.
  # Runs on the local stack with the demo school network (password Demo2026). Each page must be HEALTHY: it settles
  # where expected (not bounced to /portal/login), throws no page error, gets no 5xx from the API, shows no error
  # screen, and renders its own heading/content.

  @TT01
  Scenario: Teacher app v2: Training lists her courses
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/training
    Then Training shows "Courses" with at least one

  @TT02
  Scenario: Classic portal: Training opens
    Given the teacher app v2 and the coach app v2 are off
    And demo teacher 03000000911 is signed in
    When she opens /portal/training
    Then Training opens

  # TT03 (bd-te5lae, 19 Oct 2026): the written capstone exam submit used to answer 500 on the portal ("Cannot find
  # module 'dotenv'") and the teacher could never finish a level. Marking now goes to the bot over the internal API
  # inside a 90 s deadline, under a 120 s route budget. Covers TrainingLevelExam.tsx, trainingApi.ts and the capstone
  # attempts route in portal.routes.js.
  @TT03
  Scenario: A teacher submits the written capstone exam: it is marked and recorded, and a marking outage records nothing
    # Verified on web (2026-12-08, run 20261208-051329-ceda0e7-mock-web, commit ceda0e7) — promoted by promote-auto
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in and has unlocked a level with a written capstone exam
    When they answer every question and submit the exam
    Then the attempt is marked and recorded once, and the result shows their score
    When marking is unavailable and they submit the exam again
    Then the screen says "Not sent" with the server's words that nothing has been recorded
    And their answers are still in the form

  # TT04 (bd-yef5iq.6 + bd-gbf8ix, 26 Oct 2026): I-SAPS module pages lost their reading list when the vendor was
  # renamed (it was matched by name); it is now matched on the vendor key, and Level 2 has its own list.
  @TT04
  Scenario: An I-SAPS module page shows the partner's required reading, under the renamed programme
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in and can open an I-SAPS Module 1 course
    When she opens that course's module page
    Then it lists the partner's required reading, each with a link

  # TT05: a certificate froze the account name at issue, so a corrected name never reached certificates already
  # issued. It now follows the account name on the next view or download (certificate-pdf.service.js). @unit-only:
  # the demo stack has no certificate issued under an older name to correct. Unit:
  # tests/training/certificate-name-correction.test.js
  @TT05 @unit-only
  Scenario: Teacher app v2: after her name is corrected, a certificate she already holds opens with the corrected name
    Given demo teacher 03000000911 holds a certificate issued under an older spelling of her name
    And her account name has since been corrected
    When she opens Certificates and taps View or Download on that certificate
    Then the PDF prints her corrected name, with the same certificate code, level and date
    And the certificates list may show the old name until that first view or download

  # TT06: on a weak signal a quick-check Check could spin for minutes before the next question (GB, Dec 2026): the
  # portal's API client had no timeout. Start, Check and Submit now give each try 20 s and try again twice when the
  # server never answered or answered 502/503/504 (portal/src/portal/newui/training/quizSend.ts). @unit-only: the
  # demo stack cannot drop a connection mid-request. Unit: portal/src/portal/newui/training/quizSend.test.ts,
  # portal/src/portal/newui/training/TrainingQuiz.test.tsx
  @TT06 @unit-only
  Scenario: Teacher app v2: on a weak signal a quick-check answer is sent again, and "Not sent" comes within a minute
    Given demo teacher 03000000911 is taking a module quick check on a connection that drops
    When she picks an answer and taps Check and the first send gets no reply within 20 seconds
    Then the answer is sent again and marked, and the next question follows
    When no send gets through after three tries
    Then the screen says "Not sent" and Check can be tapped again

  # TT07: a quick check marked on the phone (switch training_quiz_phone_marking, OFF until switched on). Start then
  # sends each question's key; Check marks at once and the answer is saved on the server in the background, in
  # order, kept on the phone until it is; the server marks it again and its verdict stands. @unit-only: the demo
  # stack cannot drop the signal. Unit: portal/src/portal/newui/training/TrainingQuiz.test.tsx ("marked on the
  # phone"), portal/src/portal/newui/training/quickCheckMarking.test.ts, tests/training/portal-quiz-phone-marking.test.js
  @TT07 @unit-only
  Scenario: Teacher app v2: with phone marking on, a quick check is marked at once and finishes when the signal returns
    Given training_quiz_phone_marking is on for demo teacher 03000000911
    And she is taking a module quick check on a connection that drops
    When she picks an answer and taps Check
    Then "Correct" or "Not correct" shows at once and she can go to the next question
    When she answers the last question and taps Submit with no signal
    Then the screen says "Saved · sends when online"
    When the signal returns
    Then her answers are saved in order, the server marks each one, and her result shows
