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
  # issued. It now follows the account name on the next view or download (certificate-pdf.service.js), and the name
  # it was issued with is kept once (teacher_name_issued, V1.10.20). UPDATED 2026-12-22 (bd-kbo9h0.31.41.7): driven on
  # the web lane; the certificate is seeded on the run's own database as issuing leaves it (the demo stack holds none).
  # Unit: tests/training/certificate-name-correction.test.js
  @TT05 @data
  Scenario: Teacher app v2: after her name is corrected, a certificate she already holds opens with the corrected name
    Given demo teacher 03000000911 holds a certificate issued as "Aysha Khan"
    And her account name has since been corrected to "Ayesha Khan"
    When she opens that certificate from her Certificates
    Then the certificate is saved with "Ayesha Khan" as its name, with the same certificate code, level and date
    And "Aysha Khan", the name it was issued with, is kept on file with the time of the correction
    When her name is corrected again and she opens it again
    Then the certificate takes the newer name and "Aysha Khan" is still the name kept on file

  # TT06 and TT07 are driven on the web lane (.claude/qa/web/flows/teacher-training-weak-signal.cjs): the browser loses the
  # reply, then the line. Unit: portal/src/portal/newui/training/quizSend.test.ts
  @TT06
  Scenario: Teacher app v2: on a weak signal a quick-check answer is sent again, and "Not sent" comes within a minute
    Given demo teacher 03000000911 is taking a module quick check on a connection that drops
    When she picks an answer and taps Check and the first send gets no reply within 20 seconds
    Then the answer is sent again and marked, and the next question follows
    When no send gets through after three tries
    Then the screen says "Not sent" and Check can be tapped again

  # TT07: a quick check marked on the phone (switch training_quiz_phone_marking, OFF until switched on). Start then
  # sends each question's key; Check marks at once and the answer is saved on the server in the background, in
  # order, kept on the phone until it is; the server marks it again and its verdict stands.
  # Unit: portal/src/portal/newui/training/TrainingQuiz.test.tsx ("marked on the phone"),
  # portal/src/portal/newui/training/quickCheckMarking.test.ts, tests/training/portal-quiz-phone-marking.test.js
  @TT07
  Scenario: Teacher app v2: with phone marking on, a quick check is marked at once and finishes when the signal returns
    Given training_quiz_phone_marking is on for demo teacher 03000000911
    And she is taking a module quick check on a connection that drops
    When she picks an answer and taps Check
    Then "Correct" or "Not correct" shows at once and she can go to the next question
    When she answers the last question and taps Submit with no signal
    Then the screen says "Saved · sends when online"
    When the signal returns
    Then her answers are saved in order, the server marks each one, and her result shows

  # TT08 (queue #203, 17 Dec 2026): GB teachers on weak signal get a part's ideas as a few no-sound cards (~0.4 MB) before
  # the video. Behind app_settings.training_flashcards, which names regions, teachers and modules and fails closed; an ICT
  # teacher's part page is unchanged. Covers TrainingFlashcards.tsx, TrainingPart.tsx, PartPage.tsx and the module route.
  # Driven on the web lane (.claude/qa/web/flows/teacher-training-flashcards.cjs): the run's own database gets the row,
  # makes the demo teacher a GB teacher and marks the parts before 16 passed (a level opens one part at a time), then puts
  # all of it back. Unit: tests/training/portal-module-flashcards.test.js,
  # tests/dashboard/training-flashcards.test.js, portal/src/portal/components/TrainingFlashcards.test.tsx
  @TT08
  Scenario: A GB teacher sees a part's flashcards first and the video only on request; an ICT teacher's part is unchanged
    Given app_settings.training_flashcards names region GB, module 16 and the part after it
    And a GB teacher who has passed the parts before it is signed in
    When she opens part 16
    Then she sees its cards first, one at a time, with "1 / 8" and previous and next buttons
    And the video waits behind "Watch the full video" (uses more data)
    And the quick check still decides whether the part is done
    When she has passed it, goes to the last card, opens the video and taps Up next
    Then the next part starts on its own first card, with its video closed
    When an ICT teacher opens part 16
    Then the page is exactly as it was without the switch
