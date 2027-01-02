Feature: Teacher lesson plans
  # Web lane (bd-hnhlgn.8): `npm run e2e:web -- teacher-lessons`. Covers: portal/src/portal/teacher/lessons/**, PortalCurriculum.tsx, PortalLessonPlans.tsx.
  # Runs on the local stack with the demo school network (password Demo2026). Each page must be HEALTHY: it settles
  # where expected (not bounced to /portal/login), throws no page error, gets no 5xx from the API, shows no error
  # screen, and renders its own heading/content.

  @TL01
  Scenario: Teacher app v2: Lesson Plans lists her recent lesson plans
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/lessons
    Then Lesson Plans shows "Recent Lesson Plans" with at least one

  @TL02
  Scenario: Classic portal: the curriculum opens, and the old /portal/lesson-plans link lands there
    Given the teacher app v2 and the coach app v2 are off
    And demo teacher 03000000911 is signed in
    When she opens /portal/curriculum
    Then the curriculum page "Lesson Plans" opens
    When she opens /portal/lesson-plans
    Then /portal/lesson-plans settles on /portal/curriculum

  # FLN Reading Hour + Numeracy (bd-t7zk3t.11, SPEC_v2 §8; m-app owns FLN01/02/05/07/08, m-links FLN03/04/06).
  # Behind app_settings `portal_fln_lessons` (missing = OFF). Written by hand AFTER the generated TL scenarios: these
  # are not page-health rows, so gen_page_features.py cannot express them and the web driver has no code for them yet
  # (@draft). Re-running the generator rewrites this file — carry this block over when it does.

  @FLN01 @config-gated
  Scenario: FLN switch on: the New lesson plan page shows the FLN band; switch off: the page is unchanged
    # Verified on web (2026-12-08, run 20261208-051329-ceda0e7-mock-web, commit ceda0e7) — promoted by promote-auto
    Given the teacher app v2 is on and the coach app v2 is off
    And portal_fln_lessons is true
    And the demo teacher is signed in
    When they open /portal/teacher/lessons/new
    Then under the grade and subject picker a band lists Reading Hour English, Reading Hour Urdu and Numeracy
    And each row shows its lesson count and level and links to /portal/fln/list/<subject>?grade=<grade>
    When portal_fln_lessons is removed
    And they open /portal/teacher/lessons/new again
    Then no FLN band is shown and the page is the same as before the FLN release
    And the catalogue answers 404; /me says lessons:false

  @FLN02 @config-gated
  Scenario: A signed-in teacher opens an FLN plan from a deep link
    # Verified on web (2026-12-08, run 20261208-051329-ceda0e7-mock-web, commit ceda0e7) — promoted by promote-auto
    Given the teacher app v2 is on and the coach app v2 is off
    And portal_fln_lessons is true
    And the demo teacher is signed in
    When they open /portal/teacher/lessons/open?plan=fln:<id of a Reading Hour English grade 1 plan>
    Then the page settles on /portal/fln/p/<that id> and the open page is not left in the history
    And the plan's title, its minutes and its section bands are shown
    And one open is recorded for the plan with kind fln

  # UPDATED 2026-12-11 (bd-kbo9h0.31.36): a tap on the sound that is playing stops it, and the next tap plays it from the start
  # (FlnPlayer.toggle; portal/src/portal/fln/tests/player.test.ts "toggle while playing stops it", "a new tap restarts from 0").
  @FLN05 @draft @config-gated
  Scenario: A sound plays on tap, one at a time; tapping it again stops it, and the next tap plays it from the start
    Given portal_fln_lessons is true
    And the demo teacher is signed in
    And they are on the plan page of a Reading Hour English grade 1 plan with a sound grid
    When they tap the first sound
    Then that sound plays and its tile shows it is playing
    When they tap the second sound while the first is playing
    Then the first sound stops and only the second plays
    When they tap the second sound again while it plays
    Then it stops and no sound plays
    When they tap it once more
    Then it plays from the start, and still only one sound plays

  @FLN07 @config-gated
  Scenario: The plan opens with every section closed; a tap opens one in place
    # Verified on web (2026-12-08, run 20261208-051329-ceda0e7-mock-web, commit ceda0e7) — promoted by promote-auto
    Given portal_fln_lessons is true
    And the demo teacher is signed in
    When they open the plan page of a Reading Hour English grade 1 plan
    Then the sound grid is visible before any tap
    And every section band is closed, showing its title, minutes and first move
    When they tap the second section band
    Then that section opens in place with its moves, its band reads expanded, and the page does not scroll
    And every other section stays closed
    When they tap the same band again
    Then it closes

  # FLN08 (bd-elc1qz, 19 Oct 2026): FLN is for Grades 1–5 only — the team: "they should only be available up to
  # Grade 5". Covers portal/src/portal/fln/FlnBandBody.tsx, FlnRoutes.tsx and the catalogue route's 400 above grade 5.
  # Since FLN09 (bd-4tsjcr) a teacher who teaches only Grades 6–12 sees no band, so the Grade 1 landing is shown
  # here with a teacher who has no classes.
  @FLN08 @config-gated
  Scenario: The FLN band offers Grades 1–5 only, and a teacher with no classes lands on Grade 1
    # Verified on web (2026-12-08, run 20261208-051329-ceda0e7-mock-web, commit ceda0e7) — promoted by promote-auto
    Given portal_fln_lessons is true
    And the demo teacher is signed in and has no classes
    When they open /portal/teacher/lessons/new
    Then the band's grade chips are Grade 1, 2, 3, 4 and 5, and no other grade
    And Grade 1 is selected and the band's line reads "Foundational reading and maths · Grades 1–5"
    And every row links to /portal/fln/list/<subject>?grade=1
    When they open an old link /portal/fln/list/rh-en?grade=8
    Then the page settles on /portal/fln/list/rh-en?grade=1, the Grade 1 lesson list
    And GET /api/portal/fln/catalogue?grade=8&subject=rh-en answers 400

  # FLN09 (bd-4tsjcr, 20 Oct 2026): asked whether a teacher whose classes are all Grades 6–12 should see the band at
  # Grade 1 or not at all, the operator answered "not at all". Hidden only when the teacher's classes read succeeded,
  # at least one CLASS has a known grade and every known class grade is above 5; no classes, only unknown grades or
  # a failed read (or one with no answer within 8 s) → Grade 1, as before. Lesson-plan history (what the read gives
  # when they have no class) never hides it. Leaders always see it, and plan links keep opening.
  # Covers portal/src/portal/fln/FlnBand.tsx and FlnBandBody.tsx (bandGrade, bandGradeForPairs, the 8 s deadline).
  @FLN09 @config-gated
  Scenario: A teacher who teaches only Grades 6–12 sees no FLN band; a Grade 3 class or a coach still gets it
    # Verified on web (2026-12-08, run 20261208-051329-ceda0e7-mock-web, commit ceda0e7) — promoted by promote-auto
    Given portal_fln_lessons is true
    And the demo teacher is signed in and teaches only Grade 8
    When they open /portal/teacher/lessons/new
    Then no FLN band is shown: no heading, no grade chips, no rows and no gap under the grade and subject picker
    And the rest of the page is the same as when portal_fln_lessons is off
    And no GET /api/portal/fln/catalogue is made
    When they open a plan link /portal/fln/p/<id of a Reading Hour English grade 1 plan> that a coach sent them
    Then the plan opens
    When the demo teacher teaches Grades 7 and 3
    And they open /portal/teacher/lessons/new again
    Then the FLN band is shown with Grade 3 selected
    And every row links to /portal/fln/list/<subject>?grade=3
    When the demo teacher has no classes and their only lesson-plan history is Grade 7
    And they open /portal/teacher/lessons/new again
    Then the FLN band is shown with Grade 1 selected
    When a demo coach whose only class is Grade 8 is signed in
    And they open /portal/teacher/lessons/new
    Then the FLN band is shown with Grade 1 selected

  # FLN03 (PR-D, m-links): a shared plan link opened signed out → sign-in → back on the plan (next=, replace).
  # Covers portal/src/portal/fln/lib/safeNext.ts, fln/login/FlnLoginBanner.tsx, TeacherGate.tsx:29, PortalLogin.tsx.
  @FLN03
  Scenario: A signed-out teacher opens a shared Reading Hour link, signs in, and lands on that plan
    Given portal_fln_lessons is on for the demo teacher
    And the demo teacher is signed out
    When the teacher opens /portal/fln/p/11156
    Then the sign-in page shows the plan's title with "Sign in to open" and «کھولنے کے لیے سائن اِن کریں»
    When the teacher signs in with a code
    Then /portal/fln/p/11156 opens
    And Back from the plan does not return to the sign-in page
    And a sign-in link whose next= points at another site lands on the teacher's home instead

  # FLN04 (PR-D, m-links): Share is for leaders only, and the builder makes a plain link.
  # Covers dashboard/routes/portal-fln-links.routes.js, fln/share/*, fln/send/SendPage.tsx, FlnSendCard, FlnSendTile.
  @FLN04
  Scenario: A coach sees Share on a plan and finds a plan in the link builder; a teacher sees neither
    Given portal_fln_lessons and portal_fln_share are on for the demo coach and the demo teacher
    And lp_whatsapp_pdf_off does not list the demo coach's programme
    And the demo coach is signed in
    When the coach opens /portal/fln/p/11156
    Then a bar with "Send to teacher" and "Share link" sits at the bottom of the plan
    When the coach taps "Share link"
    Then the sheet offers "Send on WhatsApp" and "Copy link"
    And the message names the plan and its level, never a grade, with the link alone on its last line
    When the coach opens "Send a lesson plan" from My Patch
    And picks Grade 1, Reading Hour English
    Then each row shows its position in the level, with Copy and WhatsApp buttons
    When the demo teacher signs in and opens /portal/fln/p/11156
    Then there is no Share bar
    And GET /api/portal/fln/links answers 404 for the teacher

  # FLN10 (bd-s0ccn5.1): the Share sheet follows the K-5 WhatsApp switch (features.lpWhatsappSend).
  # Covers portal/src/portal/fln/share/ShareSheet.tsx (useLpWhatsappSend from teacher/lessons/viewerFlags).
  @FLN10 @config-gated
  Scenario: With WhatsApp sending off for her programme, the Share sheet keeps Copy link and drops Send on WhatsApp
    # Verified on web (2026-12-08, run 20261208-051329-ceda0e7-mock-web, commit ceda0e7) — promoted by promote-auto
    Given portal_fln_lessons and portal_fln_share are on for the demo coach
    And lp_whatsapp_pdf_off lists the demo coach's programme
    And the demo coach is signed in
    When the coach opens /portal/fln/p/11156 and taps "Share link"
    Then the sheet shows the plan's link and "Copy link"
    And there is no "Send on WhatsApp"
    When the settings read fails
    Then "Send on WhatsApp" shows, as it did before the switch

  # FLN06 (PR-E, m-links): Send to teacher. Leader → bot message → the teacher's OWN /go → the FLN plan, signed in.
  # Covers dashboard/routes/portal-fln-send.routes.js, bot/shared/services/fln-send.service.js,
  # bot/shared/services/fln-go-target.js and the /go landing hook. Sandbox test accounts only; never a real teacher.
  @FLN06
  Scenario: A coach sends a Reading Hour plan to an assigned teacher, and the teacher's own link opens it signed in
    Given portal_fln_lessons and portal_fln_share are on for the demo coach and the demo teacher
    And the demo teacher is in the demo coach's school assignments
    And the demo coach is signed in
    When the coach opens Send to teacher on Reading Hour plan 11156
    Then the teacher picker lists the demo teacher by name, with no phone number on screen
    And a teacher outside the coach's schools is not in the list
    When the coach picks the demo teacher and taps Send
    Then the sheet shows "Sent ✓" for 1 teacher
    And the demo teacher's WhatsApp message carries a button to that teacher's own /go link
    When the demo teacher taps the button
    Then /portal/fln/p/11156 opens signed in as the demo teacher, with no Share bar
    And a send to a teacher key outside the coach's scope is refused with 403 and nothing is sent

  # bd-4joiqz — "why can't a coach see LPs in their IAB? Shouldnt we make them available?" (operator, 22 Oct 2026).
  # The leader family (coach, principal off the teacher app, AEO, supervisor, school leader) READS the same Lesson
  # Plans pages a teacher uses. Written by hand like the FLN block above; the web driver has no code for them yet
  # (@draft). Re-running the generator rewrites this file — carry this block over when it does.

  @LDR01
  Scenario: A coach on the coach app opens Lesson Plans from the menu and reads a grade 1–5 plan
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in
    When they open /portal/coach/training
    Then the menu shows Training Library, Lesson Plans and More
    When they tap Lesson Plans
    Then /portal/teacher/lessons opens with New lesson plan and no Recent Lesson Plans, and it has no Back
    When they tap New lesson plan and pick Grade 4, a subject, a chapter and a lesson
    Then the plan opens in the viewer at /portal/teacher/lessons/plan, not on the Training Library
    And the viewer has Download PDF, and the answer key only when that lesson has one (bd-83qvad.1)
    And the viewer has no Start DC observation, no Thing to try and no Send on WhatsApp
    And Lesson Plans is the current menu item on each of these pages

  # Verified on web (2026-12-10, run 20261210-095135-teacher-lessons, with the bd-kbo9h0.31.30 drivers in this change) — promoted by hand, bd-kbo9h0.31.30
  @LDR02
  Scenario: A principal off the teacher app finds Lesson Plans in the leader menu and reads a grade 6–12 plan
    Given the teacher app v2 and the coach app v2 are off
    And demo principal 03000000902 is signed in
    When they open /portal/leader
    Then the leader menu has Lesson Plans, on the phone's bottom bar too
    When they tap Lesson Plans
    Then /portal/teacher/lessons opens and stays open (not sent back to /portal/leader)
    When they open a grade 9 plan
    Then the plan opens in the viewer, with no Start DC observation and no Send on WhatsApp

  @LDR03
  Scenario: A teacher's Lesson Plans, and a principal's on the teacher app, are unchanged
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When they open /portal/teacher/lessons
    Then it shows "Recent Lesson Plans" under Home, as before
    When they open a grade 1–5 plan
    Then the viewer has Start DC observation and Download PDF (bd-zrdvmi.70), and no Send on WhatsApp (bd-ain69z)
    And All Lesson Plans opens for them and is still turned away for a coach

  @LDR04 @draft
  Scenario: A leader's open is not a teacher's: no open row, no survey, one lp.leader_open event
    Given demo coach 03000000901 is signed in
    When they open a grade 1–5 plan, a grade 6–12 plan and an FLN plan in the viewer
    Then no niete_lp_opens row is written for the coach
    And no "was this plan useful?" survey is requested
    And the grade 1–5 PDF is asked for without naming the coach, so no lifecycle row and no A/B group
    And their grade 6–12 request is marked opened, so the ready message never chases it
    And one lp.leader_open event is logged per open, with the coach's id, role coach, the plan kind, its ref and the source
    When demo teacher 03000000911 opens the same grade 1–5 plan
    Then one niete_lp_opens row and one survey request are recorded, as before

  @LDR05 @config-gated
  Scenario: A leader's way back from an FLN page is their Lesson Plans tab
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given portal_fln_lessons is true
    And the coach app v2 is on
    And demo coach 03000000901 is signed in
    When they open /portal/teacher/lessons
    Then the Reading Hour & Numeracy band is on the page
    When they open an FLN list from the band and tap Back
    Then they land on /portal/teacher/lessons/new, not on the Training Library
    When they open /portal/fln/p/999999999
    And they tap the link under "This lesson isn't available"
    Then they land on /portal/teacher/lessons

  @LDR06 @config-gated
  Scenario: Send a lesson plan: each row has View, which opens that plan's page
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given portal_fln_lessons and portal_fln_share are true
    And demo coach 03000000901 is signed in
    When they open /portal/fln/send and pick Grade 3 and Numeracy
    Then each row has View, Send to teacher and Share link
    When they tap View on a row
    Then /portal/fln/p/<that plan's id>?grade=3 opens
    And Send to teacher and Share link work as before

  # bd-t7zk3t.36 — a filter chosen for one grade or subject is dropped when she picks another, so the new list is
  # not empty only because of the old filter. Component proof: fln/send/SendPage.test.tsx.
  @LDR09 @config-gated
  Scenario: Send a lesson plan: picking another grade or subject clears the filters
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given portal_fln_lessons and portal_fln_share are true
    And demo coach 03000000901 is signed in
    When they open /portal/fln/send, pick Grade 1 and Reading Hour English, and turn on "Has sounds"
    And they pick Grade 3
    Then "Has sounds" is off and the list shows Grade 3's plans
    When they turn on "Has sounds" and tap Grade 3 again
    Then "Has sounds" stays on
    When they pick Numeracy
    Then "Has sounds" is off and the list shows Grade 3 Numeracy plans

  # bd-5rz1v.29 — classic Lesson Plans page (new UI off): a grade 1-5 answer key that is not there yet names the
  # answer key, not the lesson. Component proof: pages/PortalCurriculum.viewer.test.tsx.
  @CUR01 @config-gated
  Scenario: Classic portal: an answer key that is not ready says the answer key is not ready
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the teacher app v2 and the coach app v2 are off
    And demo teacher 03000000911 is signed in
    When she opens /portal/curriculum and picks a grade 1-5 lesson whose answer key is not there yet
    And she taps Answer key
    Then a message says "Not ready yet" and that this lesson's answer key isn't ready yet
    And it does not say the lesson has not been published
    And the viewer closes and the lesson is still chosen

  # bd-s0ccn5.2 — FLN plans download as a PDF (text and pictures, no sound), like the other LPs, instead of WhatsApp.
  # Covers dashboard/routes/portal-fln-pdf.routes.js, dashboard/services/fln-pdf-sign.js, fln/plan/DownloadPdf.tsx.
  # @draft: needs scripts/fln-pdf/render.js run against the sandbox bucket for the live corpus version first.
  # Pinned by tests/portal/fln-pdf-route.test.js (root) and downloadPdf.test.tsx (portal).
  # @TL03 was @FLNPDF01 (bd-q8wt5e.6.6: an @ID the lane's matchers read is two letters and digits)
  @TL03 @draft @config-gated
  Scenario: FLN plan page: Download PDF saves the plan, and the button is hidden when no PDF exists
    Given portal_fln_lessons is on for demo teacher 03000000911
    And the plan's PDF was rendered to the bucket for the live corpus version
    When she opens that FLN plan's page
    Then a "Download PDF" button is on the page
    When she taps it
    Then a PDF named "FLN lesson <id>.pdf" downloads and the plan page stays open
    And no open is recorded and no lp_feedback or lesson_plans row is written
    When she opens an FLN plan whose PDF was never rendered
    Then there is no "Download PDF" button and the plan reads as before

  # bd-m8zwt1.23.2 (queue #377) — a grades 1-5 plan is cut for a phone since q372, so on paper it printed as a narrow
  # column. Print opens the plan's A4 copy (R2 key with .paper.pdf; the plan itself when none was uploaded).
  # Covers ViewerPage.tsx (both layouts), lib/lessonPlanOpen.ts, portal.routes /curriculum/lp/:id/pdf?paper=1,
  # lp-catalogue.service, internal-api /lp/v8/pdf, lp-v8-browse.service paperKey. Pinned by ViewerPage.print.test.tsx
  # (portal) and tests/lp-v8/bd-m8zwt1.23.2-paper-copy.test.js (root).
  # Verified on web (2026-12-10, run 20261210-095135-teacher-lessons, with the bd-kbo9h0.31.30 drivers in this change) — promoted by hand, bd-kbo9h0.31.30
  @PRINT01
  Scenario: A grades 1–5 plan's Print opens its A4 paper copy; Download still saves the phone copy
    Given demo teacher 03000000911 is signed in at phone size (360 x 740)
    When she opens a grade 4 English plan from chapter 6 in the viewer
    Then the viewer shows the plan in phone-width pages, and a "Print" button beside Download
    When she taps Print
    Then a PDF of A4 pages opens, its text across the full width of the sheet, with the same words as the plan
    When she taps Download
    Then the phone-width plan is saved, as before
    When she opens a grade 9 plan
    Then there is no Print button

  @OWN01 @config-gated
  Scenario: Make my own for grades 1–5: she sees the day's book pages and can add the next day's
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given Make my own is on for demo teacher 03000000911
    And she is signed in
    When she opens Make my own on a grade 1–5 chapter and picks a day whose list shows "p.3-4"
    Then the From page and To page boxes read 3 and 4
    When she taps "Add the next day's pages"
    Then To page reads the next day's last page and OK is enabled
    When she types a To page before the From page
    Then "Check the pages" shows and OK is disabled
    When she sets the pages back to a valid range, answers the rest and reaches the check screen
    Then the check screen shows the day with her pages, and the plan she gets names those pages in its header

  # bd-9ebg86 — 27-29 Nov re-prints (phone pages) became a day's current version with no stored plan script, so Make my
  # own answered 404 and the portal showed the could-not-make screen. Written by hand like the blocks above (@draft:
  # the demo stack cannot turn portal_lp_make_own on). Pinned by tests/lp612/own-k5-source.test.js.
  @OWN17 @config-gated
  Scenario: Make my own for grades 1–5 works on a day whose ready plan was re-printed for phones
    # Verified on web (2026-12-11, run 20261211-194604-teacher-lessons, commit 433a1c9) — promoted by promote-auto
    Given Make my own is on for demo teacher 03000000911
    And she is signed in
    And a grade 1–5 day's current ready plan is a phone re-print with no stored plan script, and an older version has one
    When she opens Make my own on that day, answers the steps and reaches the check screen
    Then her request is accepted and the waiting screen shows, not the could-not-make screen
    And her plan is written from the day's older stored plan
    When she opens Make my own on a day where no version has a stored plan script
    Then the could-not-make screen shows, as before

  # bd-zrdvmi.135 (ICT feedback sheet, Lesson Plan row 858) — a Computer Science teacher in the computer lab could not say
  # so, and the plan was written with no computer in it. Pinned by computerLab.test.tsx (portal) and
  # tests/lp612/own-computer-lab.test.js.
  # parked: the web driver has no code for it yet, and lessons-seed.cjs has no Computer Science chapter.
  @OWN20 @draft @config-gated
  Scenario: Make my own for grades 6–12 Computer Science: she can say her class is in the computer lab
    Given Make my own is on for demo teacher 03000000911
    And she is signed in
    When she opens Make my own on a Grade 6 Computer Science lesson and reaches "What you have"
    Then "Computers (computer lab)" is offered, not ticked
    When she ticks it, answers the rest and reaches the check screen
    Then the check screen lists Computers under what she has, and her request is accepted
    And her plan has the students using the computers in We do, sharing, with a line for a power cut
    When she opens Make my own on a Grade 7 General Science lesson and reaches "What you have"
    Then no computers are offered

  # bd-snkn32.39 — testers (13 Nov): "the first screen should clearly separate ready-made lesson plans from Make my
  # own". Written by hand like the blocks above; the web driver has no code for it yet (@draft): the demo stack cannot
  # turn portal_lp_make_own on. Pinned by StartChoice.test.tsx (portal). Carry this block over on a regenerate.

  @OWN02 @config-gated
  Scenario: The Lesson Plans first screen offers ready-made plans and Make my own as two separate choices
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given portal_teacher_v2 and portal_lp_make_own are true
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/lessons
    Then the first screen shows "Ready-made lesson plans" with "Open a plan already written for your chapter"
    And below it a separate card "Make my own" with "Make a plan for your own class, in about 1 minute"
    When she taps "Ready-made lesson plans"
    Then the grade and subject steps open, as "New lesson plan" did before
    When she goes back and taps "Make my own"
    Then the Make my own steps open
    And with portal_lp_make_own false, or for a coach, the screen shows the single "New lesson plan" card as before

  # bd-snkn32.61 — operator, 20 Nov: "doesnt make sense to show chapters, we can focus on FLN related skills and if
  # teachers want something else, they are free to add those". Written by hand like the blocks above (@draft): the demo
  # stack cannot turn portal_lp_own_goal_start on. Pinned by GoalStep.test.tsx (portal) and tests/lp612/own-goal*.test.js.

  @OWN05 @draft @config-gated
  Scenario: The learning-goal start shows skills only, never a chapter name, and lets her add her own goal
    Given portal_lp_make_own and portal_lp_own_goal_start are on for demo teacher 03000000911
    And she is signed in
    When she opens Make my own, taps "From a learning goal" and picks Grade 3 Math
    Then the goals are grouped by skill such as "Adding and subtracting", with no chapter name under any goal
    When she types "multiply" in "Search goals"
    Then the matching goals show with no chapter name
    When she taps "Add my own goal", types "Adding money at the shop" and taps "Check my goal"
    Then "Use my words" shows with "Did you mean" goals below it, none naming a chapter
    When she taps "Use my words"
    Then the next step opens and the check screen shows her own words as the learning goal
    And a typed goal with a blocked word gets a calm refusal and nothing to use

  @OWN06 @draft @config-gated
  Scenario: A Grades 6–12 learning-goal list is one list with no chapter headings
    Given portal_lp_make_own and portal_lp_own_goal_start are on for demo teacher 03000000911
    And she is signed in
    When she opens Make my own, taps "From a learning goal" and picks Grade 7 General Science
    Then her grade's learning goals show as one list, with no chapter name as a heading or under any goal
    And "Search goals" still narrows the list as she types

  # bd-2zopnc — operator, 16 Nov: Make my own and the "Made by a teacher" shelf are not live for GB. Pinned by
  # tests/portal/lp612-own-route.test.js, lp612-shelf-route.test.js, lp612-own-shelf-config-flag.test.js.
  @OWN03 @config-gated @negative
  Scenario: A GB teacher gets neither Make my own nor the shelf, even with both switches on for teachers
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given portal_teacher_v2 is on and portal_lp_make_own and portal_lp_own_shelf are "teachers"
    And a GB teacher is signed in
    When she opens /portal/teacher/lessons
    Then the screen shows the single "New lesson plan" card as before, with no "Make my own" and no shelf
    And a direct call to Make my own or the shelf answers 404

  # bd-snkn32.13 — "Make my own" for grades 6–12: what the lesson is for, the band's teaching ways, and (Grade 9–12, a
  # lesson whose FBISE SLOs mix Summative and Formative) which outcomes come first. Written by hand like the blocks
  # above; the web driver has no code for them yet (@draft): the demo stack carries no 6–12 catalogue to walk.
  # Pinned by OwnPage.test.tsx (portal) and tests/lp612/own-ways.test.js (bot). Carry this block over on a regenerate.

  # UPDATED 2026-12-11 (bd-kbo9h0.31.36): "Teach new" comes picked, so OK is on at once (469f47ea40, the one Make my own flow, 10 Nov).
  @MKO01 @config-gated
  Scenario: A Grade 8 teacher says what the lesson is for, and gets ways for a subject lesson
    # Verified on web (2026-12-11, run 20261211-184317-teacher-lessons, commit 8e577fc) — promoted by promote-auto
    Given portal_teacher_v2 and portal_lp_make_own are true
    And demo teacher 03000000911 is signed in
    When she opens Make my own on a Grade 8 Science chapter and answers pages, children, what she has and her class
    Then "What is this lesson for?" offers Teach new, Revise and Re-teach, and no Board exam practice
    And Teach new comes picked, so OK is on at once
    When she picks Revise
    Then the teaching ways start with "Demonstration or practical", marked suggested
    And none of the grades 1–5 ways is offered (Teach at each child's level, Things → pictures → numbers, Sounds first)
    When she keeps the suggestion and taps Make my plan
    Then POST /lp612/own carries way practical and purpose revise, and Preparing opens on her plan

  @MKO02 @config-gated
  Scenario: A Grade 10 teacher preparing for the board exam is suggested past-paper practice
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given portal_teacher_v2 and portal_lp_make_own are true
    And demo teacher 03000000911 is signed in
    When she opens Make my own on a Grade 10 Chemistry lesson and reaches "What is this lesson for?"
    Then Board exam practice is offered
    When she picks Board exam practice
    Then "Past-paper practice" is the first teaching way, marked suggested

  # UPDATED 2026-12-11 (bd-kbo9h0.31.36): the outcomes step follows what the lesson is for and counts each side's outcomes (469f47ea40, 10 Nov).
  @MKO03 @config-gated
  Scenario: A Grade 10 lesson whose SLOs are mixed asks which outcomes come first; one that is not mixed does not
    # Verified on web (2026-12-11, run 20261211-184317-teacher-lessons, commit 8e577fc) — promoted by promote-auto
    Given portal_teacher_v2 and portal_lp_make_own are true
    And demo teacher 03000000911 is signed in
    And GET /lp612/own/slo/<segment> says the lesson mixes Summative and Formative SLOs
    When she answers her pages and what the lesson is for and taps OK
    Then "Which outcomes first?" comes next, offering Board exam (Summative) and Classroom (Formative), each with how many outcomes it holds
    When she picks Board exam (Summative) and taps Make my plan
    Then POST /lp612/own carries focus summative
    When she makes her own plan on a lesson that is not mixed
    Then OK on the teaching way goes straight to "Your plan"

  # UPDATED 2026-11-20 (bd-snkn32.63): Grades 1–5 now ask what the lesson is for too (operator, 20 Nov), never exam practice.
  @MKO04 @config-gated
  Scenario: A Grade 1–5 teacher says what the lesson is for, from a book day or a learning goal, with no exam practice
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given portal_teacher_v2 and portal_lp_make_own are true
    And demo teacher 03000000911 is signed in
    When she opens Make my own on a Grade 4 Math chapter, picks a day and taps OK
    Then "What is this lesson for?" offers Teach new, Revise and Re-teach, with Teach new already picked
    And Revise says "Practise what they already learned", and there is no Board exam practice and no outcomes step
    When she picks Re-teach and answers through the teaching way
    Then "Your plan" shows "Lesson for: Re-teach" and the teaching ways are the grades 1–5 ones, as before
    And POST /lp612/own carries purpose reteach
    When she starts again from a learning goal on Grade 3 Math and picks a goal
    Then the next screen is "What is this lesson for?" with the same three choices

  # Make my own, Grades 6–12: "Add the next lesson's pages" (bd-snkn32.14). Behind app_settings `portal_lp_make_own`.
  # Hand-written after the generated TL scenarios, like the FLN block: not page-health rows, so gen_page_features.py
  # cannot express them and the web driver has no code for them yet (@draft). The component-level proof is
  # portal/src/portal/teacher/lessons/own/OwnExtend.test.tsx; the server-side refusal is tests/lp612/own-extend.test.js.
  # Re-running the generator rewrites this file — carry this block over when it does.

  # @OWN15 was a second @OWN02 (bd-q8wt5e.6.6: ids are never reused)
  # UPDATED 2026-12-11 (bd-kbo9h0.31.36): the offer and the check screen name the next lesson by its pages, and there is no "No, just these pages" choice: the two ways show once her pages reach the next lesson (469f47ea40, 10 Nov).
  @OWN15 @config-gated
  Scenario: Make my own offers the next lesson's pages, and the plan she asks for covers both lessons
    # Verified on web (2026-12-11, run 20261211-184317-teacher-lessons, commit 8e577fc) — promoted by promote-auto
    Given portal_lp_make_own is on for demo teacher 03000000911
    And she opens Make my own on a Grades 6–12 chapter and picks a lesson that is not the chapter's last
    Then "Add the next lesson's pages" is shown under her lesson with the next lesson's pages
    When she taps it
    Then it offers "Cover more in one period" and "Double period"
    When she picks "Double period" and answers the rest
    Then the check screen shows "Next lesson" as "Double period" with the next lesson's pages
    When she makes the plan
    Then her plan is made from both lessons' pages, at two periods' length

  # @OWN16 was a second @OWN03 (bd-q8wt5e.6.6: ids are never reused)
  @OWN16 @config-gated
  Scenario: On the last lesson of a chapter there is no next lesson to add
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given portal_lp_make_own is on for demo teacher 03000000911
    When she opens Make my own on a Grades 6–12 chapter and picks its last lesson
    Then "Add the next lesson's pages" is not shown, and the plan she makes covers that lesson's pages only

  # UPDATED 2026-12-11 (bd-kbo9h0.31.36): there is no "No, just these pages" choice since the one Make my own flow (469f47ea40, 10 Nov); the two ways show only once her pages reach the next lesson.
  @OWN04 @config-gated
  Scenario: Changing the lesson clears the next-lesson choice
    # Verified on web (2026-12-11, run 20261211-184317-teacher-lessons, commit 8e577fc) — promoted by promote-auto
    Given portal_lp_make_own is on for demo teacher 03000000911
    And she has picked a lesson and "Cover more in one period"
    When she picks a different lesson
    Then the two ways are gone and nothing of the choice is carried, so a choice made for one lesson never rides on another

  # bd-snkn32.42 — "Made by a teacher": a teacher's own plan is listed for others when the AI reviewer passed it
  # (bd-snkn32.46: app_settings `lp_own_library_rule`, default 'ai'; a person can still Reject, which takes it off;
  # 'ai_and_person' brings back the approval step). Behind app_settings `portal_lp_own_shelf` (the shelf) and `portal_lp_own_reviewers` (a
  # list of user ids who may approve). Hand-written like the blocks above (@draft: the demo stack cannot set either key).
  # Proof: portal/src/portal/teacher/lessons/shelf/*.test.tsx, tests/lp612/own-approval.test.js,
  # tests/portal/lp612-shelf-route.test.js, tests/lp612/own-library-rule.test.js. Carry this block over on a regenerate.

  @SHF04 @config-gated
  Scenario: An AI-passed plan is listed with no person's approval
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given portal_lp_own_shelf is on for demo teacher 03000000939 and lp_own_library_rule is unset
    And a teacher's own plan on a chapter's lesson passed the AI reviewer and nobody has approved or rejected it
    When she opens that chapter's lesson plans
    Then the plan is listed under "Made by a teacher" by its lesson, never by who made it

  @SHF01 @config-gated
  Scenario: A reviewer approves an AI-passed plan, and it appears under "Made by a teacher"
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given portal_lp_own_reviewers lists demo teacher 03000000939 and portal_lp_own_shelf is on for her
    And a teacher's own plan on a chapter's lesson passed the AI reviewer
    When she opens /portal/teacher/lessons/check
    Then the plan shows its lesson, its score, the checks rated below 3, the checks not assessed at its grade, and Open the PDF
    When she taps Approve
    Then the card reads "Approved"
    When she opens that chapter's lesson plans
    Then "Made by a teacher" follows the ready plans and lists the plan by its lesson, never by who made it
    When she taps it
    Then it opens on Preparing and then the viewer, as her own plans do

  @SHF02 @config-gated
  Scenario: A rejection needs a reason, and a rejected plan is never listed
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given portal_lp_own_reviewers lists demo teacher 03000000939
    When she opens /portal/teacher/lessons/check and taps Reject on a plan
    Then "Reject this plan" is disabled until she writes a reason
    When she writes a reason and sends it
    Then the card reads "Rejected" and the plan does not appear under "Made by a teacher"

  @SHF03 @config-gated
  Scenario: Someone not listed cannot reach the check
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given portal_lp_own_reviewers does not list demo teacher 03000000911
    When she opens /portal/teacher/lessons/check
    Then she is redirected to Lesson Plans, and the review API answers status 404

  # bd-zrdvmi.21 (18 Nov) — ICT Feedback sheet, GB tab rows 2-3 (14 Nov, portal).
  @GBS01 @draft @config-gated @obsolete
  Scenario: A GB teacher sends a Gilgit-Baltistan plan she opened in the app to her WhatsApp
    # OBSOLETE 2026-11-23 (bd-ain69z): plan-screen Send on WhatsApp removed for ICT and GB (operator, 22 Nov); see GBS04.
    Given the teacher app v2 is on, LP_GB_K5_ENABLED is on and a lesson-plan share template is set
    And a GB teacher is signed in
    When she opens a ready GB grade 1 Urdu plan from Lesson Plans
    And she taps Send on WhatsApp
    Then the button says the plan was sent, not "Not available yet"
    And the bot logs share_send.sent with an itemRef naming the GB segment

  # bd-ain69z (23 Nov) — Send on WhatsApp removed for ICT and GB; GB still showed a grey one.
  @GBS04 @negative
  Scenario: A GB or ICT teacher's plan screen has no Send on WhatsApp, grey or green
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the teacher app v2 is on
    And a GB teacher is signed in
    When she opens a ready GB grade 1 Urdu plan from Lesson Plans
    Then the plan screen offers Download PDF
    And there is no "Send on WhatsApp" and no "Not available yet" anywhere on it
    And the same holds for an ICT teacher opening a grade 1-5 plan

  @GBS02 @negative
  Scenario: When the reader cannot show a plan, it says which step failed in the logs
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the teacher app v2 is on
    And demo teacher 03000000911 is signed in
    And the plan's file request fails or the plan cannot be drawn on her phone
    When she opens a plan
    Then the viewer shows "Can't show it here" with Open in another app
    And the portal logs one lp_viewer.failed with the step, the lane and the file's size, and no plan name

  # bd-snkn32.11, queue #134 C (18 Nov) — her rating of her own plan. Component proof: RateCard.test.tsx,
  # OwnSections.test.tsx; server: tests/lp612/own-rating.test.js, tests/portal/lp612-own-rating-route.test.js.
  @RATE01 @config-gated
  Scenario: Her own plan asks how good it was and saves her rating
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given the teacher app v2 and "portal_lp_make_own" are on for her
    And her own plan has just opened from its waiting screen
    Then under the plan she sees "How good was this plan?" with five choices, 1 to 5, and "What was confusing?" marked optional
    When she taps 4, types what was confusing and taps Send
    Then she sees "Thank you. Your rating is saved."
    And her own plan's row holds rating 4, her words and when she rated it

  @RATE02 @config-gated @negative
  Scenario: A shelf plan or a ready-made plan has no rating card
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given the teacher app v2 and "portal_lp_make_own" are on for her
    When she opens a ready-made plan, or another teacher's plan from the shelf
    Then none of them shows a "How good was this plan?" card

  # bd-snkn32.2 (q462, 30 Nov) — a tester asked how to change her plan from the plan itself: "Change this plan" existed but
  # went away once the section cards loaded. Component proof: OwnSections.test.tsx ("keeps Change this plan first").
  @OWNCH01 @config-gated
  Scenario: Her own plan shows "Change this plan" first, marked out, above the section cards
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the teacher app v2 and "portal_lp_make_own" are on for her
    And she has a finished plan of her own with 2 changes left
    When it opens from its waiting screen
    Then the first thing under the action row is an indigo card "Change this plan (2 left)"
    And the section cards follow it, each with "Change this section (2 left)"

  # bd-snkn32.22 (q462) — the same plan reopened by its key or from a lesson row carries what the viewer needs, as Home's
  # card does (bd-snkn32.21). Component proof: own/openOwn.test.tsx.
  @OWNCH02 @config-gated
  Scenario: Her own plan reopened from Recent or a lesson row still offers "Change this plan"
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given the teacher app v2 and "portal_lp_make_own" are on for her
    And she has a finished plan of her own with 1 change left
    When she taps it in Recent Lesson Plans, or in its lesson's row
    Then the viewer shows "Change this plan (1 left)"
    When she opens an ordinary ready-made plan the same way
    Then no "Change this plan" is shown

  # bd-25gsco (q462) — the app's Urdu name for Make my own is the bot's «اپنا پلان بنائیں» in the app's vocabulary
  # (plan is «لیسن پلان» on every screen). Component proof: own/copy.test.ts.
  @OWNCH03 @config-gated
  Scenario: In Urdu, Make my own is named «اپنا لیسن پلان بنائیں»
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the teacher app v2 and "portal_lp_make_own" are on for her and her app is in Urdu
    When she opens Lesson Plans
    Then the Make my own card and its first screen's heading read «اپنا لیسن پلان بنائیں»

  # bd-m8zwt1.14 (q462) — testers saw a "not found" answer on every plan open (slow 3G noise). A plan with nothing to
  # mark is now a plain yes. Server proof: tests/portal/bd-fmf24g.15-teacher-notices.test.js.
  # Verified on web (2026-12-10, run 20261210-095135-teacher-lessons, with the bd-kbo9h0.31.30 drivers in this change) — promoted by hand, bd-kbo9h0.31.30
  @OWNCH04 @config-gated
  Scenario: Opening a plan never gets a "not found" answer from the notices
    Given the teacher app v2 is on for her
    When she opens her own plan, a cached ready-made plan, or a plan she got on WhatsApp
    Then the app's "she opened it" call is answered yes, never "not found"

  # bd-snkn32.55 (q469): live 16-30 Nov, 60 teachers opened "Change this plan" 90 times and sent 4 changes. At 360 px
  # the box for her words sat under the grey button, and the button never said why it was grey. The parts are now
  # chips, the button always answers, and picking a part puts the cursor in the box.
  # Unit: portal/src/portal/teacher/lessons/own/ChangePage.test.tsx.
  @OWNCH05 @config-gated
  Scenario: Change this plan fits above the button and says what is missing
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the teacher app v2 is on and Make my own is on for her
    And she is on "Change this plan" for her own plan on a 360 px phone
    Then the parts, the box for her words and the Change my plan button are all on the first screen
    When she taps Change my plan before selecting a part
    Then she is told "First select the part to change." and nothing is sent
    When she selects We do
    Then the cursor is in the box for her words

  # bd-snkn32.55 — the second silent stop: a part picked, too few words. Unit: ChangePage.test.tsx ("a part but no words").
  @OWNCH06 @config-gated
  Scenario: Change this plan with too few words asks for more and sends nothing
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the teacher app v2 is on and Make my own is on for her
    And she is on "Change this plan" for her own plan on a 360 px phone
    And she has selected We do
    When she types "more games" and taps Change my plan
    Then she is told "Please say a little more about what should change."
    And the cursor is in the box for her words
    And no change is sent and her changes left stay the same

  # bd-snkn32.55 — "Change this section" on a section card, grades 6-12 (six parts, the longest list).
  @OWNCH07 @config-gated
  Scenario: A grades 6-12 section card opens Change this plan with its part selected and the box on screen
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the teacher app v2 is on and Make my own is on for her
    And her own grades 6-12 plan is open in the viewer on a 360 px phone
    When she taps "Change this section" on the Activity card
    Then Activity is selected
    And the box for her words and the Change my plan button are on the first screen

  # bd-2q8l2u (operator, sandbox 19 Nov: Make my own "shows only chapters 4 onwards"). The app kept one window scroll
  # across screens, so a chapter list opened part-way down when she had scrolled Grade and subject to reach her subject.
  # TeacherPage now opens every new page at its top. Unit: portal/src/portal/teacher/TeacherPage.scroll.test.tsx.
  # Hand-written (@draft): the web driver has no scroll step yet.
  # @TL04 was @OWNSCROLL01 (bd-q8wt5e.6.6: an @ID the lane's matchers read is two letters and digits)
  @TL04
  Scenario: Make my own: after scrolling down Grade and subject, the chapter list opens at chapter 1
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the teacher app v2 is on and Make my own is on for demo teacher 03000000911
    And demo teacher 03000000911 is signed in on a 360 px phone
    When she opens /portal/teacher/lessons/new?pick=own
    And she scrolls down the page and taps a Grades 1-5 subject
    Then the chapter list opens at its top with chapter 1 the first row in view
    When she picks a chapter and moves through the Make my own steps
    Then each step keeps the page where it is
    And no page error or 5xx happened
  # bd-snkn32.56, queue #151 (#134 E) — Make my own from a learning goal or topic, no textbook in class (grades 6–12).
  # Behind the LIST-ONLY app_settings key `portal_lp_own_goal_start` (a list of user ids). Component proof:
  # OwnPage.goal.test.tsx, GoalStep.test.tsx, state.goal.test.ts; server: tests/lp612/own-goal*.test.js,
  # tests/portal/lp612-own-goal-route.test.js, tests/portal/lp612-own-goal-config-flag.test.js.
  @GOAL01 @config-gated
  Scenario: A listed teacher starts a plan from a learning goal and it is made with no textbook
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she opens Make my own on a Grades 6–12 chapter
    Then step 1 offers "Start from a learning goal or topic"
    When she taps it and selects one of her grade's learning goals
    And she answers the rest of the steps and taps Make my plan
    Then her answers carry her goal and the lesson under it, with no textbook and no book pages
    And the Preparing page opens on her plan's id

  @GOAL02 @config-gated
  Scenario: A typed topic with no lesson behind it is said plainly
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she types a topic no lesson of her grade shares a word with and taps Find
    Then she sees "Not found in your grade’s lessons. Try other words, or select a learning goal."
    And OK stays disabled

  @GOAL03 @config-gated @negative
  Scenario: A teacher not on the list never sees the goal start
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the teacher app v2 and "portal_lp_make_own" are on for her, but she is not on "portal_lp_own_goal_start"
    When she opens Make my own on a Grades 6–12 chapter
    Then step 1 has no "Start from a learning goal or topic"
    And a goal address sends her back to the book pages, and the server answers 404 to the goal reads

  @GOAL04 @config-gated
  Scenario: A listed teacher starts a Grades 1–5 plan from an official learning outcome
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she opens Make my own on a Grades 1–5 Urdu, English or Maths chapter
    Then step 1 offers "Start from a learning goal or topic"
    When she taps it
    Then she sees her grade and subject's official learning outcomes, in the book's language
    When she selects one and answers the rest of the steps and taps Make my plan
    Then her answers carry her goal and the day under it, with no textbook and no book pages
    And the Preparing page opens on her plan's id

  # bd-snkn32.58.1, queue #155 A (Amena 19 Nov: "wrong flow, From textbook chapter OR Start from a learning goal").
  # Same LIST-ONLY switch. Component proof: OwnTwoStarts.test.tsx, GoalStep.test.tsx; server: tests/lp612/own-goal-skills.test.js.
  @GOAL05 @config-gated
  Scenario: Make my own opens on two equal starts, and the goal start needs no chapter
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she taps "Make my own" on the Lesson Plans main page
    Then she sees two equal cards "From a textbook chapter" and "From a learning goal", and no class picker yet
    When she taps "From a learning goal" and selects Grade 3 Maths
    Then the learning goal step opens for Grade 3 Maths with no chapter screen in between

  @GOAL06 @config-gated
  Scenario: Grades 1–5 learning goals are skill-sized and grouped by skill
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she reaches the learning goal step for Grade 3 Maths
    Then she sees skill groups such as "Multiplying and dividing", each with its number of goals
    When she taps "Multiplying and dividing"
    Then she sees one goal per official outcome, such as "Multiply 2 digit numbers by 1 digit number mentally and in written form."
    And no "[DERIVED" page note is listed as a goal
    When she types "multiply" in "Search goals"
    Then only goals with that word are listed

  @GOAL07 @config-gated @negative
  Scenario: With the goal switch off, Make my own's first screen is unchanged
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the teacher app v2 and "portal_lp_make_own" are on for her, but she is not on "portal_lp_own_goal_start"
    When she taps "Make my own" on the Lesson Plans main page
    Then she sees Grade and subject, as before, with no "From a learning goal" card

  # bd-snkn32.58.2, queue #155 B — guardrails for a typed topic. Component proof: GoalStep.test.tsx, OwnPage.goal.test.tsx;
  # server: tests/lp612/own-goal-guard.test.js, own-goal-note-guard.test.js, tests/portal/lp612-own-goal-route.test.js.
  @GOAL08 @draft @config-gated
  Scenario: A misspelt or Roman Urdu topic offers "Did you mean" goals, and nothing is picked until she taps one
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she reaches the learning goal step for Grade 3 Maths, types "multiplcation by 2" and taps Find
    Then she sees "Did you mean" with up to 3 of her grade's goals, the first about multiplying a 2-digit number
    And OK stays disabled until she selects one
    When she types "jama 2 hindsay" and taps Find
    Then the first suggestion is about adding numbers

  @GOAL09 @config-gated
  Scenario: A goal of another grade is named
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she reaches the learning goal step for Grade 3 Maths, types "add unlike fractions" and taps Find
    Then she sees "This is a Grade 4 goal" with "Use it anyway" and "See my grade’s goals"

  @GOAL10 @config-gated @negative
  Scenario: A topic off the curriculum, or with a blocked word, is refused
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she reaches the learning goal step for Grade 3 Maths, types "cricket world cup" and taps Find
    Then she sees "Not found in your grade’s lessons. Try other words, or select a learning goal." and nothing is picked
    When she types a blocked word and taps Find
    Then she sees "This is not a school topic. Select a learning goal." and nothing is picked

  # bd-snkn32.58.3, queue #155 C — a goal plan is checked (facts + goal) before it is shown; one fix, then refused.
  # Component proof: PreparingPage.goal.test.tsx; worker: tests/lp612/own-goal-check.test.js (seeded wrong fact fixed / refused).
  @GOAL11 @config-gated
  Scenario: A goal plan says it is being checked, and opens with her goal at the top
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she picks a Grade 3 Maths learning goal and makes a plan from it
    Then the Preparing page says "Checking it matches your goal…"
    And when it is ready the plan opens with her official goal at the top

  @GOAL12 @config-gated @negative
  Scenario: A goal plan the check refuses shows a calm refusal, not Try again
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given a goal plan whose check found problems the one fix did not clear
    When the Preparing page learns it failed with OWN_GOAL_UNSURE
    Then she sees "We could not make a plan we are sure of for this goal." with "Select another goal" and "From a textbook chapter"
    And nothing on the page offers "Try again"

  # bd-m8zwt1.1 (queue #164 testing): every grades 1-5 goal plan whose first check failed crashed on its one fix
  # ("k5EditMessages: unknown part undefined") and ended "Couldn't make it". Pinned by tests/lp612/own-goal-k5-fix.test.js.
  @GOAL13 @config-gated
  Scenario: A grades 1-5 goal plan the check asks to fix gets its one fix, and ends ready or with the calm refusal
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given a Grade 3 Maths goal plan whose first goal check found a problem
    When the worker makes its one fix
    Then the plan's status ends ready with her goal at the top, or with "We could not make a plan we are sure of for this goal."
    And she never sees "Couldn't make it" for that reason

  # bd-snkn32.58.9 (queue #365): live 24-26 Nov, 15 of 35 goal plans refused. A formal-letter goal was written over the
  # Survival Haiku day and stayed a haiku lesson; the check also refused on the book day's labels and on lines it called
  # "not an error". Pinned by tests/lp612/own-goal-refusals.test.js.
  @GOAL17 @config-gated
  Scenario: A Grade 5 English writing goal gets a plan about that goal, not the book day beside it
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she makes a plan from the Grade 5 English goal "Draft and write a formal letter/email, application, complaint."
    Then the plan opens with her goal at the top and teaches writing a formal letter
    And it does not teach a haiku
    And she does not see "We could not make a plan we are sure of for this goal."

  # bd-snkn32.58.17 (queue #381): a goal over a book day teaching another skill (G3 English vowels over a dictionary
  # day) kept the book day's skill, and the checker refused an accurate subtraction plan over one tip. Pinned by
  # tests/lp612/own-goal-still-refused.test.js; phone runs in the bd-snkn32.58.9 work folder (outputs/q381-phone).
  @GOAL18 @config-gated
  Scenario: A Grade 3 English vowel-sounds goal gets a plan about vowel sounds, not the dictionary day it sits on
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she makes a plan from the Grade 3 English goal about the five major vowels
    Then the plan opens with her goal at the top and teaches vowel sounds and their letters
    And it does not teach the 3-step dictionary method
    And she does not see "We could not make a plan we are sure of for this goal."

  @GOAL19 @config-gated
  Scenario: A Grade 3 Maths subtraction goal is not refused over a small tip
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    When she picks and makes a plan from the Grade 3 Maths goal "Subtract up to 4-digit numbers with and without regrouping in written form."
    Then the plan opens with her goal at the top and teaches subtraction
    And she does not see "We could not make a plan we are sure of for this goal."

  # bd-snkn32.58.17 (queue #381, staging 27 Nov): a plan for a class with no board said so ("بورڈ دستیاب نہیں") and the
  # board gate read that as a board use. Pinned by tests/lp612/own-board-negation.test.js.
  @GOAL20 @config-gated
  Scenario: A Grade 4 Urdu goal plan that says the board is not there is not refused for using a board
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given the teacher app v2, "portal_lp_make_own" and "portal_lp_own_goal_start" are on for her
    And she has not ticked Board in her resources
    When she picks the Grade 4 Urdu goal about hard everyday words and makes a plan from it
    Then the plan opens with her goal at the top
    And she does not see "لیسن پلان بار بار بورڈ استعمال کرتا رہا۔"

  # bd-m8zwt1.2: the check screen printed the subject KEY from the class picker ("Grade 3 · math").
  @GOAL14 @config-gated
  Scenario: Make my own's check screen names the subject, not its key
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given the demo teacher is in Make my own
    When she picks Grade 3 Maths and a learning goal and reaches "Your plan"
    Then the line under her goal reads "Grade 3 · Math", never "math"
    And in Urdu it reads "ریاضی"

  # bd-m8zwt1.8 / bd-m8zwt1.9 (queue #164 testing), pinned by PreparingPage.retry.test.tsx and Check.test.tsx.
  @GOAL15 @config-gated
  Scenario: Try again after her own plan failed takes her back to her own answers
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given the demo teacher's own plan failed while it was being made
    When she taps "Try again" on the Preparing page
    Then she is on "Your plan" with the answers she gave
    And she is not shown the ready-made plan of that lesson

  @GOAL16 @draft @config-gated @negative
  Scenario: The daily limit is said where she can see it
    Given the demo teacher has made today's last allowed own plan
    When she taps "Make my plan" again
    Then the refusal is the first thing on "Your plan" and is scrolled into view, not hidden behind the button

  # bd-96f69c (queue #153): the survey bar at the end of a grades 1-5 plan, ICT or GB (portal_lp_feedback_bar; GB grades 1-5
  # plans open on the 6-12 lane, so the plan's grade decides, bd-m8zwt1.16), written by hand.
  # @draft: the web lane's demo data has no lesson-plan PDF in its local file store, so the viewer never reaches its
  # last page here. Covered by portal/src/portal/teacher/lessons/FeedbackBar.test.tsx + ViewerPage tests (vitest) and
  # tests/portal/lp-feedback-route.test.js, tests/feedback/lp-in-app-feedback*.test.js (one row per teacher per plan,
  # trigger_mode 'in_app', the grades 1-5 column). Checked by hand on sandbox with a test teacher.
  # @TL05 was @LPBAR01 (bd-q8wt5e.6.6: an @ID the lane's matchers read is two letters and digits)
  @TL05 @config-gated
  Scenario: Teacher app v2: with the survey bar on, a grades 1-5 plan ends with "This plan · Useful · Not useful", and Useful asks In class
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the teacher app v2 is on and the survey bar is on for the demo teacher
    And she opens one of her grades 1-5 lesson plans in the viewer
    When she reaches the end of the plan and taps "Useful"
    Then "In class" asks "Taught it today · Planning to · Not yet" in the same place, never as a pop-up
    And tapping "Taught it today" shows "Thanks" and saves one answer for her and this plan

  # @TL06 was @LPBAR02 (bd-q8wt5e.6.6: an @ID the lane's matchers read is two letters and digits)
  @TL06 @config-gated @negative
  Scenario: Teacher app v2: a plan she already answered, in the app or on WhatsApp, shows no survey bar
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the survey bar is on for the demo teacher and she has already answered this grades 1-5 plan
    When she opens the plan and reaches its end
    Then no survey bar is drawn

  # bd-m8zwt1.15 / bd-m8zwt1.16 (queue #164 testing), pinned by FeedbackBar.test.tsx and ViewerPage.feedback.test.tsx.
  # bd-96f69c.16 (21 Nov): grades 6-12 plans get the bar too, so the grades 7 line now expects it.
  # @TL07 was @LPBAR03 (bd-q8wt5e.6.6: an @ID the lane's matchers read is two letters and digits)
  @TL07 @config-gated
  Scenario: Teacher app v2: a GB plan ends with the survey bar, grades 3 or grades 7
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the survey bar is on for a GB teacher
    When she opens a grades 3 plan and reaches its end
    Then "This plan · Useful · Not useful" is drawn
    And a grades 7 plan ends with the same survey bar

  # @TL08 was @LPBAR04 (bd-q8wt5e.6.6: an @ID the lane's matchers read is two letters and digits)
  @TL08 @config-gated @negative
  Scenario: Teacher app v2: the same plan open in two tabs follows the answer already saved
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given she answered "Useful" for a plan in one tab
    When she taps "Not useful" for the same plan in a second tab
    Then the second tab shows what is saved ("In class"), never the "What was wrong" box

  # bd-96f69c.16 (21 Nov): the survey bar on grades 6-12 plans, asked per render (kind g612). Opening one tells the bot the
  # survey is in the app, so it sends no WhatsApp survey for that open. Pinned by ViewerPage.feedback.test.tsx,
  # lessonPlansApi.test.ts, own/ChangePage.test.tsx (portal) and tests/portal/lp-feedback-bar-open-survey.test.js.
  # @TL09 was @LPBAR05 (bd-q8wt5e.6.6: an @ID the lane's matchers read is two letters and digits)
  # Verified on web (2026-12-10, run 20261210-095135-teacher-lessons, with the bd-kbo9h0.31.30 drivers in this change) — promoted by hand, bd-kbo9h0.31.30
  @TL09 @config-gated
  Scenario: Teacher app v2: a grades 6-12 plan ends with the survey bar, and no WhatsApp survey follows the open
    Given the teacher app v2 is on and the survey bar is on for an ICT grades 9 teacher
    When she opens one of her grades 9 lesson plans and reaches its end
    Then "This plan · Useful · Not useful" is drawn, asked for this plan's render
    And her open is recorded as surveyed in the app, so the bot sends her no WhatsApp survey for it

  # @TL10 was @LPBAR06 (bd-q8wt5e.6.6: an @ID the lane's matchers read is two letters and digits)
  @TL10 @config-gated @negative
  Scenario: Teacher app v2: a grades 6-12 shelf plan or her own made plan shows no survey bar
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the survey bar is on for an ICT grades 9 teacher
    When she opens another teacher's plan from the shelf, or a plan she made herself
    Then no survey bar is drawn, and nothing is asked of the survey

  # bd-83qvad.1 (queue #504) — Answer key was offered on every grades 1-5 plan, but only some have one (prod 4 Dec: 233 of
  # 3,289); 66 of 69 'not found' plan-file answers in 48h were taps on a key that did not exist. The lesson list now
  # says which plans have a key. Pinned by teacher/lessons/ViewerPage.answerKey.test.tsx (portal) and
  # tests/lp-v8/bd-83qvad.1-answer-key-listed.test.js. @draft: the demo corpus has no answer key assets yet.
  @TL11 @negative
  Scenario: Teacher app v2: a grades 1-5 plan with no answer key shows no Answer key button
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the teacher app v2 is on
    And demo teacher 03000000911 is signed in
    When she opens a grade 1-5 lesson that has no answer key from New lesson plan
    Then the plan screen has no Answer key button, in either layout
    And Thing to try still shows when she has one
    When she opens a grade 1-5 lesson that has an answer key
    Then Answer key is on the plan screen and opens the key in the same viewer

  # bd-snkn32.59.1 (queue #165) — Make my own → A whole unit (grades 1–5, from her book's chapters), behind the list-only
  # portal_lp_own_unit. Written by hand like the blocks above (@draft): the demo stack cannot turn the switch on.
  # Pinned by own/Unit.test.tsx and own/unitEdit.test.ts (portal), tests/lp612/own-unit-*.test.js and
  # tests/portal/lp-own-unit-route.test.js.
  @OWN07 @config-gated
  Scenario: A whole unit: chapters, period and pace give a day-by-day outline she can change and save
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given portal_lp_make_own and portal_lp_own_unit are on for demo teacher 03000000911
    And she is signed in
    When she opens Make my own and taps "A whole unit", then picks Grade 3 Math
    And she taps chapter 2 then chapter 3 and picks "35 min"
    Then the paces read "Recommended · 21 days", "Slower · 25 days" and "Faster · 17 days"
    When she taps "See the days"
    Then "Your days" shows 21 days, with each chapter's review and test days marked
    When she taps ⋯ on Day 1 and "Join with next day"
    Then the outline shows 20 days and "Undo" is on screen
    When she taps "Save unit" and reopens the unit from "My units"
    Then the same 20 days show, and a new unit for Grade 3 Math starts with "35 min" chosen

  @OWN08 @config-gated
  Scenario: A unit day's plan is made only when she opens it; a review day opens the book's own day
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given demo teacher 03000000911 has a saved Grade 3 Math unit and has picked her class size and level
    When she taps "Open plan" on a lesson day
    Then exactly one plan is made for that day and Preparing opens
    When she taps "Open plan" on a review day
    Then the book's own review day opens and no plan is made

  @OWN09 @config-gated @negative
  Scenario: With the unit switch off, Make my own is unchanged
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given portal_lp_own_unit does not name demo teacher 03000000911
    When she opens Make my own
    Then there is no "A whole unit" card
    And opening a unit address takes her back, and the unit calls answer 404

  @OWN10 @config-gated
  Scenario: A whole unit from learning goals has no textbook: her goals become days, review and check days included
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given portal_lp_make_own, portal_lp_own_unit and portal_lp_own_goal_start are on for demo teacher 03000000911
    And she is signed in
    When she opens Make my own, taps "A whole unit", picks Grade 3 Math and taps "Learning goals"
    Then no chapter is asked for or shown
    When she selects two goals from the skill list and adds her own goal "Telling the time" with "Add my own goal" and "Use my words"
    Then "Your goals" lists the three goals in the order she added them
    And the paces read "Recommended · 5 days" and "Slower · 8 days", with no faster pace
    When she taps "See the days"
    Then "Your days" shows a day for each goal, then a review of "Goals 1–3" and an "All goals" check day
    When she opens the check day after picking her class
    Then one plan is made from her three goals alone, with no book page in it

  @OWN11 @config-gated @negative
  Scenario: A goal with a blocked word is refused and a unit needs at least two goals
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given demo teacher 03000000911 is on the "Learning goals" screen of a new unit
    When she adds her own goal with a word that is not a school topic
    Then she is told it is not a school topic and nothing is added
    And "See the days" stays off until she has two goals

  @OWN12 @draft @config-gated
  Scenario: A book-path note with an everyday lesson word is kept; only a goal start drops a blocked-word note
    Given portal_lp_make_own is on for demo teacher 03000000911
    And she is signed in
    When she makes her own plan from a Grade 8 Science book lesson with the note "observe the moon with the naked eye"
    Then no "note was not used" message shows and her plan follows her note
    When portal_lp_own_goal_start is on and she starts from a learning goal with a note holding a blocked word
    Then the plan is still made and a message says her note was not used
    # bd-cyadk0: #5129's note drop ran on every own plan; the blocked list holds ordinary lesson words
    # ("naked", "alcohol", "kill"). Unit: tests/lp612/own-goal-note-guard.test.js.

  # bd-dp9ipc: an own or shelf grades 1-5 plan is opened through the 6-12 status/file routes, which recorded it as a
  # 6-12 open with the grades 1-5 lesson id; reopened from Recent it asked the 6-12 catalogue and got 404 "That lesson
  # is not in the catalogue" (live 16-22 Nov 2026). Unit (real SQL, rolled back): tests/portal/bd-dp9ipc-k5-open-band.db.test.js.
  @RLP01
  Scenario: A grades 1-5 plan of her own, opened in the app, reopens from Recent Lesson Plans as a grades 1-5 plan
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given the teacher app v2 is on and the coach app v2 is off
    And the demo teacher is signed in
    And she has opened her own grades 1-5 plan made from a catalogue lesson
    When she opens /portal/teacher/lessons
    Then Recent Lesson Plans lists that lesson as a grades 1-5 plan
    When she taps it
    Then the grades 1-5 plan opens and no "not in the catalogue" message shows

  @OWN13 @config-gated @negative
  Scenario: A Grades 1-5 change keeps You Do alone, and a note asking to skip a part or to cram is not used
    # Verified on web (2026-12-07, run 20261207-165132-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given portal_lp_make_own is on for demo teacher 03000000911
    And she has made her own plan for a Grade 3 Math day with no board and a class over 70
    When she asks "Change this plan" for You Do with "Let children do You Do in pairs"
    Then the changed plan's You Do has each child working alone in her book, with no pairs, board or slates
    When she makes her own plan for another Grade 3 day with the note "Skip the I do part, there is no time"
    Then the plan is still made with I Do, We Do and You Do, and a message says her note was not used
    When she makes one with the note "They can't memorize tables, use objects"
    Then no "note was not used" message shows
    # bd-snkn32.70: a change gated with {lang} only; make-time notes were unscreened; "can't" read as a rote ask.
    # Unit: tests/lp612/bd-snkn32-70-change-checks.test.js.

  # bd-snkn32.77 (queue #296): on live, 9-24 Nov, 112 grades 1-5 Make my own tries were refused by word checks, most
  # misreading lines where each child works alone. A plan still refused after its repair round now fails with a code
  # naming the rule, and the waiting page says what to change. Component proof: PreparingPage.refusal.test.tsx;
  # worker: tests/lp612/bd-snkn32-77-wrongful-refusals.test.js. Hand-written (@draft): carry over on regeneration.
  # Verified on web (2026-12-10, run 20261209-155941-teacher-lessons, with the bd-kbo9h0.31.30 drivers in this change) — promoted by hand, bd-kbo9h0.31.30
  @OWN14 @config-gated @negative
  Scenario: A grades 1-5 own plan still refused tells her what to change
    Given portal_lp_make_own is on and her grades 1-5 own plan kept using a board she did not tick
    When the Preparing page learns it failed with OWN_NEEDS_BOARD
    Then she sees "The lesson plan kept using a board. If you have one, tick Board in your answers. Or select another teaching way."
    And the same page in Urdu shows the Urdu line, and a failure with any other code shows the old message

  # bd-ehz254.22 (sweep 30 Nov): on live, 3 own plans on a road-signs lesson were refused OWN_NEEDS_BOARD because the
  # plan named the book's "ہدایتی بورڈ" (sign board). Unit: tests/lp612/bd-ehz254-22-urdu-sign-board.test.js.
  # Hand-written (@draft): carry over on regeneration.
  @OWN18 @draft @config-gated
  Scenario: A grades 1-5 own plan about road signs is not refused as a board use
    Given portal_lp_make_own is on and she did not tick Board in her answers
    When she makes her own Urdu plan for a lesson about road signs and the plan names "ہدایتی بورڈ" from the book
    Then the plan is made and is not refused with OWN_NEEDS_BOARD
    And a plan that says "بورڈ پر لکھیں" is still refused

  # bd-ehz254.26 (1 Dec) — prod refused an own plan on "looks at the price board picture" (p.107): a shop's price
  # board in the book is not her board. Unit proof: tests/lp612/bd-ehz254-26-price-board.test.js.
  # parked: same as OWN18 — the web lane has no driver for a model-written own plan; unit proof covers the gate.
  @OWN19 @draft @config-gated
  Scenario: A grades 1-5 own plan that reads a price board in the book picture is not refused as a board use
    Given portal_lp_make_own is on and she did not tick Board in her answers
    When she makes her own plan for a lesson whose book picture shows a shop's price board
    Then the plan is made and is not refused with OWN_NEEDS_BOARD
    And a plan that says "write the total on the board" is still refused

  # bd-zrdvmi.70 (25 Nov) — ICT feedback sheet rows 986 and 984: no copy of a plan to read without internet once
  # WhatsApp PDFs were switched off for ICT and GB (21 Nov). The plan screen's button saves the PDF on her phone.
  # Component proof: ViewerPage.download.test.tsx, lessonPlanOpen.test.ts; server: tests/portal/bd-zrdvmi.70-download-pdf.test.js.
  @OFF01 @draft
  Scenario: Download PDF keeps a plan on her phone to open without internet
    Given the teacher app v2 is on
    And demo teacher 03000000911 is signed in
    When she opens a grade 1-5 plan, its answer key, or a grades 6-12 or GB plan
    Then the plan screen's button reads "Download PDF" ("PDF ڈاؤن لوڈ کریں" in Urdu)
    When she taps it
    Then the phone saves the plan as a PDF file named for the lesson, rather than only showing it
    And with the internet off she can open that file from her phone's downloads
    And while a lesson is recording there is no Download PDF

  # A plan opened in the teacher app and its WhatsApp survey (moved from whatsapp/niete/lesson-plan.feature, bd-q8wt5e.42).
  # They need the portal and the bot together, so they run on the web lane (driver .claude/qa/web/flows/
  # teacher-lessons-app-survey.cjs). The open is the viewer's /pdf read: the demo stack has no plan PDFs, so the viewer
  # falls back to it, and that read records the open and tells the bot.
  @L71 @e2e @config-gated @slow @P1
  Scenario: A plan I read in the teacher app gets the same "Was it useful?" survey on WhatsApp
    Given the NIETE bot chat is open on a teacher with "Open in app" on for Lesson Plans
    And I messaged the bot within the last 24 hours to ask for a Grades 1–5 lesson plan
    And that lesson plan has not been delivered to me on WhatsApp
    When I open it from the "Open in app" button and the plan opens in the teacher app
    Then about 30 seconds later the chat receives the same "Was it useful?" survey, with the same "👍 Yes, useful" and "👎 Not really" buttons, that a WhatsApp-delivered plan gets
    And tapping 👍 is acknowledged by a 🙏 reaction on my tap, and my answer is stored against that lesson plan
    # bd-qvevax.2: since 12 Oct the app link replaced the WhatsApp delivery, and only deliveries asked
    # the survey (lp_feedback 613/day → 49/day). The portal tells the bot an open happened — its viewer, or a
    # hand-off to another app, which only ever starts inside the app (bd-2wgr3d.22.1)
    # (POST /api/internal/lp/open-survey); the bot hands over to the SAME survey services. Grades 6–12
    # behave the same (survey keyed by segment + language). Needs the portal AND a teacher-app session,
    # so it cannot run on the WhatsApp-only mock lane or the Chrome lane alone.
    # Unit: tests/lp-v8/app-open-survey.test.js, tests/portal/lp-open-survey-trigger.test.js.
    # The same open also books the coaching ask a WhatsApp-delivered Grades 1–5 plan books (coaching.feature
    # @COA80/@COA81; tests/lp-v8/lp-coaching-ask-app-open.test.js).

  @L91 @e2e @config-gated @negative @P1
  Scenario: Opening the same plan in the app a second time asks nothing
    Given the NIETE bot chat is open on a teacher with "Open in app" on for Lesson Plans
    And I opened a lesson plan in the teacher app and its "Was it useful?" survey has arrived
    When I open the same lesson plan in the teacher app again an hour later
    Then no second "Was it useful?" survey arrives for it
    # One survey per teacher per plan: an earlier open of the plan, viewer or hand-off (either language for
    # 6–12), is the guard (skip reason earlier_open). Another plan is still surveyed.

  @L92 @e2e @config-gated @negative @P1
  Scenario: A plan that was already delivered to me on WhatsApp is not asked about again when I open it in the app
    Given the NIETE bot chat is open on a teacher with "Open in app" on for Lesson Plans
    And a lesson plan was delivered to me on WhatsApp and its survey was asked there
    When I open that same lesson plan in the teacher app
    Then no "Was it useful?" survey arrives for it
    # Skip reason delivered_on_whatsapp (niete_lp_downloads 'sent' / niete_lp612_deliveries surface 'whatsapp').

  @L93 @e2e @config-gated @negative @P1
  Scenario: Outside my 24-hour WhatsApp window a plan opened in the app sends nothing, not even a template
    Given the NIETE bot chat is open on a teacher who has not messaged the bot for more than 24 hours
    When I open a lesson plan in the teacher app
    Then the chat receives no "Was it useful?" survey and no template message
    # Skip reason window_closed: a survey is never worth a paid template to someone who has not spoken
    # for a day. She normally IS inside the window, because she asked for the link on WhatsApp.

  # parked: no web driver yet for the per-teacher used state; promote once sandbox is verified
  @LPN01 @config-gated
  Scenario: New lesson-plan kinds stay marked "New" until she has used them, then the highlight dims
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given the teacher app v2 is on and portal_fln_lessons is true
    And portal_lp_new_tags lists the demo teacher
    And the demo teacher has never opened an FLN lesson plan and has never made her own plan
    When they open /portal/teacher/lessons/new
    Then the FLN band has the green "New" look with a "New" tag beside its heading
    And the Make my own card has a green border with a "New" chip beside its title
    When she opens an FLN lesson plan
    And they open /portal/teacher/lessons/new again
    Then the FLN band is still shown but plain white with no "New" tag
    When she makes her own plan and it does not fail
    And they open /portal/teacher/lessons/new again
    Then the Make my own card is still shown but plain, with no "New" chip
    # Used = a niete_lp_opens row of hers with plan_kind fln; a niete_lp612_own_plans row of hers not failed.

  # parked: no web driver yet for the per-teacher used state; promote once sandbox is verified
  @LPN02 @config-gated @negative
  Scenario: With portal_lp_new_tags off the lesson plan page looks exactly as before
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given portal_lp_new_tags does not list the demo teacher
    When they open /portal/teacher/lessons/new
    Then neither the FLN band nor the Make my own card shows a "New" tag
    And GET /api/portal/lp/new-tags answers 404

  # bd-zrdvmi.108 (ICT sheet, Lesson Plan row 1009): a Grade 9 English teacher asked for the plan in Urdu.
  # parked: the web driver has no Grade 6-12 render on the demo stack; covered by NewLessonPlans.test.tsx until then
  @LPU01 @config-gated
  Scenario: With portal_lp612_urdu_open on, a Grade 6-12 lesson page opens the same plan in Urdu
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given portal_lp612_urdu_open lists the demo teacher
    When they open a Grade 9 lesson's page under Lesson Plans
    Then beside Open there is a second button "اردو"
    When she taps "اردو"
    Then the app asks POST /api/portal/lp612/request for that lesson with lang "ur"
    And the plan opens, or the Preparing page shows until the Urdu plan is ready

  @LPU02 @config-gated @negative
  Scenario: Without portal_lp612_urdu_open, or on a Grade 1-5 lesson, there is no Urdu button
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given portal_lp612_urdu_open does not list the demo teacher
    When they open a Grade 9 lesson's page under Lesson Plans
    Then only Open is shown, and it asks for the plan with lang "en"
    Given portal_lp612_urdu_open lists the demo teacher
    When they open a Grade 4 lesson's page under Lesson Plans
    Then there is no "اردو" button

  # bd-4b0l9b (ICT review, 7 Dec): FLN is also a subject in the one picker; the separate box stays (operator 11 Dec, bd-zuz9oz).
  # covered by portal/src/portal/fln/tests/onePicker.page.test.tsx until a web driver exists
  # bd-4b0l9b.5 (prod, Mon 14 Dec vs 7 Dec: fewer reached an FLN list): FLN leads a Grade 1–5 tray; the card opens on her lowest Grade 1–5.
  @LPF01 @config-gated
  Scenario: With portal_lp_fln_picker on, Reading Hour and Numeracy sit inside the one Grade and subject picker
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given portal_lp_fln_picker lists the demo teacher and FLN lessons are on for her
    When they open /portal/teacher/lessons/new
    Then the separate Reading Hour & Numeracy band is still under the picker
    When she opens the picker and taps Grade 2
    Then before the usual subjects she sees Reading Hour · English, Reading Hour · Urdu and Numeracy, each tagged "New"
    When she taps Numeracy
    Then the Numeracy lesson list for Grade 2 opens with its levels

  @LPF02 @config-gated
  Scenario: With portal_lp_fln_picker on, Lessons home has a Reading Hour & Numeracy card into the picker
    # Verified on web (2026-12-08, run 20261208-101204-4d6a8f6-mock-web, commit 4d6a8f6) — promoted by promote-auto
    Given portal_lp_fln_picker lists the demo teacher and FLN lessons are on for her
    When they open /portal/teacher/lessons
    Then a Reading Hour & Numeracy card with a "New" tag shows under New lesson plan
    When she taps it
    Then New lesson plan opens with the Grade and subject picker already open on her lowest Grade 1–5
    And the Reading Hour · English, Reading Hour · Urdu and Numeracy links for that grade show with no grade tap

  @LPF03 @config-gated @negative
  Scenario: With portal_lp_fln_picker off the lesson plan pages look exactly as before
    # Verified on web (2026-12-11, run 20261211-182604-teacher-lessons, commit a9621fb) — promoted by promote-auto
    Given portal_lp_fln_picker does not list the demo teacher
    When they open /portal/teacher/lessons/new and tap "Select grade and subject"
    Then the Reading Hour & Numeracy band shows under the picker and the picker has no FLN subjects
