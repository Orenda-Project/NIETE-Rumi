Feature: Coach app
  # Web lane (bd-hnhlgn.8): `npm run e2e:web -- coach-portal`. Covers: portal/src/portal/coach/**.
  # Runs on the local stack with the demo school network (password Demo2026). Each page must be HEALTHY: it settles
  # where expected (not bounced to /portal/login), throws no page error, gets no 5xx from the API, shows no error
  # screen, and renders its own heading/content.

  @CP01
  Scenario: Coach app v2: her home sends her to the Training Library
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in
    When she opens /portal/coach
    Then /portal/coach settles on /portal/coach/training, with "Training Library"

  @CP02
  Scenario: Coach app v2: My schools opens; My schedule and Team schedule send her to the Training Library
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in
    When she opens /portal/coach/people
    Then My schools opens on "Schools & teachers"
    When she opens /portal/coach/schedule
    Then /portal/coach/schedule settles on /portal/coach/training
    When she opens /portal/coach/team
    Then /portal/coach/team settles on /portal/coach/training

  @CP03
  Scenario: Coach app v2: Reports and Analytics send her to the Training Library
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in
    When she opens /portal/coach/reports
    Then /portal/coach/reports settles on /portal/coach/training
    When she opens /portal/coach/analytics
    Then /portal/coach/analytics settles on /portal/coach/training

  @CP04
  Scenario: Coach app v2: Observe sends her to the Training Library; More and My profile open
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in
    When she opens /portal/coach/observe
    Then /portal/coach/observe settles on /portal/coach/training
    When she opens /portal/coach/more
    Then More opens
    When she opens /portal/coach/profile
    Then My profile opens

  @CP05
  Scenario: Coach app v2: a teacher's disagreement opens as the card, and The teacher was right flags the report
    Given the teacher app v2 is off and the coach app v2 is on
    And the coach disagreement card is on
    And demo teacher 03000000911 disagrees with her latest DC report because of her score
    And demo coach 03000000901 is signed in
    When she opens /portal/coach/disagreements
    Then the teacher's request is on the To do list
    When she opens it
    Then the score reason is one line ending "Details in B."
    And the card shows "Is this a pattern?" and the coaching suggestion
    When she taps "The teacher was right"
    Then it says the report was sent to the DC team for review
    And the request is flagged for the DC team
    And no page error or 5xx happened

  @CP06
  Scenario: Coach app v2: a disagreement added to her next visit shows at the top of her disagreements list and opens its card
    Given the teacher app v2 is off and the coach app v2 is on
    And the coach disagreement card is on
    And demo teacher 03000000911 disagrees with her latest DC report because of her score
    And the coach added it to her next visit
    And demo coach 03000000901 is signed in
    When she opens /portal/coach/disagreements
    Then For your next visit lists the teacher's request
    When she opens it
    Then the teacher's card opens
    And no page error or 5xx happened

  # The School card, with its switch (portal_coach_school_card) on and off. The driver waits for /config to agree
  # with the switch (the dashboard caches it 30 s) and puts it back OFF after every scenario.
  # bd-rlxkkt.2 (3 Nov 2026): Coach Training joined the slim Home's tiles (card/switchOn.test.tsx). bd-39qx8x (operator,
  # 18 Nov 2026): the tiles are in her order, My schools, Coach Training, then Training Library (SlimHome.tsx).
  @CP07
  Scenario: Coach app v2 with the School card on: her home is the slim Coach Home, the menu is Home, Lesson Plans and More, and the hidden pages land on Home
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is on
    And demo coach 03000000901 is signed in
    When she opens /portal/coach
    Then it is the slim Coach Home with exactly three tiles, in order My schools, Coach Training and Training Library
    And the menu is Home, Lesson Plans and More
    When she opens Schedule, My schedule, Team schedule, New visit, Observe, Reports, Analytics or Insights
    Then each settles on /portal/coach
    And no page error or 5xx happened

  # bd-17v39c.4.13.4 (5 Nov 2026): the School card became the School view — an overview of five boxes and a teacher
  # table; the score and Activity tiles left the card, and a box's details page leads with its chart. Since
  # bd-dgfkgs.1 (30 Oct 2026) a by-teacher row opens her list of that feature, not her Teacher page.
  @CP08
  Scenario: Coach app v2 with the School card on: a school opens as its School view; This month, a feature's details, her list and a teacher's page open from it
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is on
    And demo coach 03000000901 is signed in
    When she opens /portal/coach/school/DEMO-001
    Then it shows the period chips Today, This week and This month, the overview boxes Lesson plans, Training, Assessments, Digital Coaching and Coach observations, the teacher table, and the Manage group
    And there is no Share with principal and no Schedule a visit
    When she taps "This month"
    And she taps the Lesson plans box
    Then "Lesson plans by teacher" opens for This month, led by one bar per week from "Wk 1", with a row per teacher and the School row
    When she taps a teacher's row
    Then that teacher's own Lesson plans list opens for This month
    When she taps a teacher in the School view's teacher table
    Then her Teacher page opens with the Digital Coaching and Coach observations tiles first
    When she taps her Digital Coaching tile
    Then her Digital Coaching page opens for This month
    And no page error or 5xx happened

  @CP09
  Scenario: Coach app v2 with the School card on: a teacher's DC report opens in the coach's view, with no transcript
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is on
    And a teacher at one of demo coach 03000000901's schools has a completed DC report
    And demo coach 03000000901 is signed in
    When she opens that report at /portal/coach/session/<its id>
    Then "Report" opens with the overall AI score and the "Coach view" chip
    And it shows no transcript and no "Focus here"
    And no page error or 5xx happened

  @CP10
  Scenario: Coach app v2 with the School card off: her home is the Training Library, a school opens as before, and the School card's own pages do not open
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is off
    And demo coach 03000000901 is signed in
    When she opens /portal/coach
    Then /portal/coach settles on /portal/coach/training
    When she opens a School card DC report address, /portal/coach/session/<id>
    Then it settles on /portal/coach/training
    When she opens /portal/coach/school/DEMO-001
    Then it is today's school page, with "Visits · last 3 months" and no School card
    And the menu has no Home
    And no page error or 5xx happened

  @CP11
  Scenario: Coach app v2 with the School card on: Digital Coaching by teacher opens a teacher's Digital Coaching page, whose report opens in the coach's view, and her old addresses open her pages
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is on
    And a teacher at one of demo coach 03000000901's schools has a scored DC report this month
    And demo coach 03000000901 is signed in
    When she opens Digital Coaching by teacher for that teacher's school, This month
    Then that teacher's row shows her observations and her average
    When she taps that teacher's row
    Then her Digital Coaching page opens with the average, the graph, "Average by practice" and "Her reports"
    When she taps her first report
    Then that DC report opens in the coach's view
    When she opens /portal/coach/teacher/<her number>/observations?period=month
    Then her Coach observations page opens
    When she opens /portal/coach/teacher/<her number>/reports
    Then it settles on her Digital Coaching page
    And no page error or 5xx happened

  @CP12
  Scenario: Coach app v2 with the School card on: a teacher's reviewed coach observation opens in the coach's report view with its Coach score
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is on
    And a teacher at one of demo coach 03000000901's schools has a reviewed coach observation
    And demo coach 03000000901 is signed in
    When she opens that observation at /portal/coach/session/<its id>
    Then "Report" opens with the Coach score and the "Coach view" chip
    And it shows no transcript and no "Focus here"
    And no page error or 5xx happened

  # bd-4joiqz — the coach app's Lesson Plans tab: the teacher Lesson Plans pages, read as a leader. Written by hand; the
  # web driver has no code for it yet (@draft). The full journey is teacher-lessons LDR01.
  @LDR07
  Scenario: Coach app v2: Lesson Plans is in their menu and opens the Lesson Plans pages; their other pages still land on the Training Library
    # Verified on web (2026-12-08, run 20261208-051329-ceda0e7-mock-web, commit ceda0e7) — promoted by promote-auto
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in
    When they open /portal/coach/training
    Then the menu is Training Library, Lesson Plans and More
    When they open /portal/teacher/lessons/new
    Then it opens healthy and stays on /portal/teacher/lessons/new
    When they open /portal/teacher/coaching
    Then /portal/teacher/coaching settles on /portal/coach/training
    When they open /portal/teacher/lessons/all
    Then /portal/teacher/lessons/all does not open for them

  # bd-o15qnr.55 (queue #363) — Needs you stops growing. Written by hand; the web driver has no code for the dated
  # states yet (@draft). The rules: a Form leaves Needs you, the banner and the Home count 7 calendar days after the
  # visit (History keeps it); a recording with no visit leaves them after 3 days but stays under "On this phone".
  @NYU01 @draft
  Scenario: Coach app v2: a Form left unfinished for more than 7 days after its visit leaves Needs you, the banner and the Home count; History keeps it
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 has a visit with a Form not sent, 8 days ago, and another 6 days ago
    And demo coach 03000000901 is signed in
    When she opens /portal/coach
    Then the Home count and the Needs you banner count only the Form from 6 days ago
    When she opens her Observe page
    Then Needs you lists the Form from 6 days ago and not the Form from 8 days ago
    When she opens her History
    Then both Forms are listed
    And no page error or 5xx happened

  @NYU02 @draft
  Scenario: Coach app v2: a recording with no teacher, 3 days old, leaves Needs you and Home but stays listed under On this phone
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 has two recordings kept on this phone that belong to no visit, one 4 days old and one 1 day old
    And demo coach 03000000901 is signed in
    When she opens her Observe page
    Then Needs you lists the 1 day old "Recording, no teacher" and not the 4 days old one
    And "On this phone" lists both, saying the older one is saved for the Rumi team
    And the Home count does not include the 4 days old recording
    And no page error or 5xx happened

  @NYU03 @draft
  Scenario: Coach app v2: the old Observations pages send her to her own Observe, so no new recording is made without a visit
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in
    When she opens /portal/leader/observations
    Then /portal/leader/observations settles on /portal/coach
    When she opens /portal/leader/observe/new
    Then /portal/leader/observe/new settles on /portal/coach
    And no page error or 5xx happened

  @CPB01 @draft
  Scenario: Coach app v2: the visit page shows the pre-visit brief before she records (bd-jphyet, queue #474)
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in and has a visit booked for today
    When she opens that visit
    Then "Before you go in" shows what is working, where her support helps most, the moves to watch and the band trend
    And the brief shows bands and never a number
    And "Start recording" is still on the page
    And no page error or 5xx happened

  @CPB02 @draft
  Scenario: Coach app v2: for a teacher on the focus the brief's amber line replaces "Where your support helps most" (queue #472)
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in and her booked teacher is enrolled in the Teacher Development Engine with a live focus
    When she opens that teacher's visit
    Then "Before you go in" shows an amber line "Working on <Skill> since <Date>" where "Where your support helps most" would be
    And the skill and the date are the enrolment's, the same skill and day the teacher's focus report names
    And "Where your support helps most" is not on the card
    And another teacher's brief has no such line and still shows "Where your support helps most"

  @CPB04 @draft
  Scenario: Coach app v2: a teacher on the sd_focus setting who is not enrolled keeps the line from that setting (queue #472)
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in and her booked teacher is named in the sd_focus setting but is not enrolled in the Teacher Development Engine
    When she opens that teacher's visit
    Then "Before you go in" shows the amber line "Working on <Skill> since <Date>" from the sd_focus setting
    And a teacher who is both enrolled and named in sd_focus shows the enrolment's skill and date, never the sd_focus ones

  @CPB03 @draft
  Scenario: Coach app v2: a brief that cannot be loaded draws no card and the visit still works
    Given the teacher app v2 is off and the coach app v2 is on
    And demo coach 03000000901 is signed in and the bot's brief answers an error
    When she opens a booked visit
    Then there is no "Before you go in" card
    And "Start recording" and "Upload recording" are on the page

  @CPB05 @draft
  Scenario: Coach app: a ten-behaviour debrief report shows four parts, grey boxes and New tags; an older debrief keeps its eight (queue #498)
    Given the ten-behaviour judge switch is on and demo coach 03000000901 is signed in with a debrief judged on the ten behaviours
    When she opens that report
    Then the behaviours are in four parts (Connect, Strength, One improvement, Next step) and "All through"
    And a first-visit or one-way box is grey and not counted, and the New behaviours carry a "New" tag and are not counted
    And "Lesson plan check" and "Classroom management" sit under "Not scored", and no talk time is shown
    And an older debrief opened afterwards still shows the eight behaviours with "8-behaviour version"

  @CPB06 @data
  Scenario: Coach app: the same debrief recording sent twice keeps the first send's outcome; a new recording starts fresh (queue #477)
    Given demo coach 03000000901 has a saved visit waiting for its debrief
    And she sent her debrief recording and it came back "too short"
    When the same recording is sent again for that visit
    Then the send is taken without starting a new debrief
    And the visit still says the recording was too short, with the same time
    When she sends a different recording for that visit
    Then it starts a fresh debrief and the "too short" mark is cleared
    And the visit now holds the new recording
    # c1b38d53 (queue #477): startTalk remembers the sent recording (analysis_data.observer_debrief.talk_key); a repeat of
    # the same key is a no-op. Before it, the repeat wiped the outcome and the queue dropped the job as a duplicate, so
    # the visit sat on "Debrief: analysing" for good. Driven at the bot's /coaching/observe/talk/start, as the portal calls it.

  # queue #490 (PR #6956, TDE v2 part 2): the TDE's recommended HITL visits. The nightly tick keeps one open row per teacher in
  # tde_visit_recommendations (why, due); the coach app shows her patch's rows as "Visits recommended" on Home and puts those
  # teachers first in her lists. Dark by default: app_settings tde_visits names the leaders who see it, and tde_live must be on.
  # The row is seeded as the tick leaves it; the tick's six reasons are unit-tested (tests/teacher-development/*visit*).
  @CPV01
  Scenario: Coach app v2: with visit recommendations on for her, Home lists the teacher the TDE recommends, with the reason and due date
    Given visit recommendations are on for demo coach 03000000901
    And the TDE recommends a visit to a teacher in her schools because she has not been visited lately
    When the coach opens Home
    Then "Visits recommended" lists that teacher with "Not visited lately" and the day the visit is due
    And her teacher lists put that teacher first

  @CPV02
  Scenario: Coach app v2: a recommended visit leaves Home once a coach observation of that teacher lands
    Given visit recommendations are on for demo coach 03000000901 and the TDE recommends a visit to a teacher in her schools
    And a coach observation of that teacher has started since the visit was recommended
    When the coach opens Home
    Then that teacher is no longer in "Visits recommended"

  @CPV03
  Scenario: Coach app v2: with visit recommendations not on for her, Home shows no Visits recommended and her lists keep their order
    Given visit recommendations are on only for another coach, and the TDE recommends a visit to a teacher in demo coach 03000000901's schools
    When the coach opens Home
    Then there is no "Visits recommended" section
    And her teacher lists come back in their usual order, with no recommendation

  # PR #7026 — principals on the coach's screens. Two app_settings region lists, both off by default:
  # principals_visible_regions adds the School card's "Observations by principals" list, and those observations are then
  # not coach observations (nor a principal's recording of their own class a visit); no teacher count moves;
  # coach_card_principals_teach_regions counts a principal as a teacher, on the School card and now on My schools and Home
  # too. Written by hand, driven by .claude/qa/web/flows/coach-principals.cjs. The rules are unit-tested
  # (tests/portal/coach-school-card-service, bd-o15qnr-coach-v2-service; coach/card/principalsTeach.test.tsx).
  # Verified on web (2026-12-28, run 20261228-102600-2194b0b-mock-web-coach-portal): CPP01 to CPP04, promoted by hand.
  @CPP01
  Scenario: Coach app v2 with the School card on: a school in a listed region shows the observations its principal made, finished and not finished
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is on
    And principals_visible_regions lists the region of a school of demo coach 03000000901
    And that school's principal has made one finished and one unfinished observation of its teachers this month
    And demo coach 03000000901 is signed in
    When she opens that school and taps "This month"
    Then "Observations by principals" says "1 finished · 1 not finished"
    And each row names the teacher observed, the principal who observed and the day, and shows no score
    When she taps the row marked "Finished"
    Then that observation's report opens in the coach's view
    And the row marked "Not finished" opens nothing
    And no page error or 5xx happened

  @CPP02
  Scenario: Coach app v2 with the School card on: a listed school with no observations by its principal says so
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is on
    And principals_visible_regions lists the region of a school of demo coach 03000000901
    And that school's principal has made no observation this week
    And demo coach 03000000901 is signed in
    When she opens that school for This week
    Then "Observations by principals" says "No observations by principals this week"

  @CPP03
  Scenario: Coach app v2 with the School card on: with principals_visible_regions off, the School card has no Observations by principals
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is on
    And principals_visible_regions is not set
    And the principal of a school of demo coach 03000000901 has made a finished observation this week
    And demo coach 03000000901 is signed in
    When she opens that school
    Then there is no "Observations by principals" section
    And that observation counts as a coach observation, as before
    And the rest of the School card is the same as with the list on

  @CPP04
  Scenario: Coach app v2: where principals teach, My schools and Home count the principal as a teacher, as the School card does
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is on
    And demo coach 03000000901 has a school with 3 teachers and 1 principal
    And coach_card_principals_teach_regions lists that school's region
    And demo coach 03000000901 is signed in
    When she opens /portal/coach/people
    Then that school says 4 teachers
    And the Teachers tab's number and the Home teacher count include the principal
    When coach_card_principals_teach_regions is not set and she opens /portal/coach/people again
    Then that school says 3 teachers, and the principal is still listed on the Teachers tab

  # PR #7042. Written by hand (@draft): not run on web yet.
  @CPP05 @draft
  Scenario: Coach app v2: where principals are shown apart, a teacher's row names the principal's visit beside the coach's
    Given the teacher app v2 is off and the coach app v2 is on
    And the School card is on
    And principals_visible_regions lists the region of a school of demo coach 03000000901
    And that school's principal has made a finished observation of one of its teachers
    And demo coach 03000000901 is signed in
    When she opens the Teachers tab of /portal/coach/people
    Then that teacher's row says "Principal visit 0d" after the coach's visit, or after "No coach visits yet"
    When principals_visible_regions is not set and she opens the Teachers tab again
    Then that teacher's row says "Last visit 0d"

  # The principal app reads one observation on the coach's page. Written by hand, driven by
  # .claude/qa/web/flows/coach-principals.cjs; the rule is unit-tested in tests/portal/principal-observation-own.test.js.
  @CPP06
  Scenario: Principal app: an observation they made opens; one a coach made of the same teacher does not
    Given the teacher app v2 and the principal app are on
    And demo principal 03000000902 has made an observation of a teacher at their school
    And demo coach 03000000901 has made an observation of the same teacher
    And demo principal 03000000902 is signed in
    When they open the observation they made
    Then it opens under that teacher's name
    When they open the coach's observation by its address
    Then the page says "Could not load" and names no teacher
    And no page error or 5xx happened

  # A lesson's recording is kept for a short time only (the seven-day clean-up, off by default). Written by hand; the rule
  # is unit-tested in tests/coaching/coach-card-recording-gone.test.js and in the card's own tests (disagreements/).
  # parked: driven by .claude/qa/web/flows/coach-disagreement.cjs, not run in a browser yet.
  @CP13 @draft
  Scenario: Coach app v2: the card of a lesson whose recording is not kept any more opens with its scores, says so, and offers nothing to play
    Given the teacher app v2 is off and the coach app v2 is on
    And the coach disagreement card is on
    And demo teacher 03000000911 disagreed with a DC report whose recording is not kept any more
    And demo coach 03000000901 is signed in
    When they open that request
    Then the card opens with its scores, its sections and its lesson plan moves
    And "Where to look" and the coaching suggestion say "The recording is not kept any more"
    And there is no Listen button on it
    And no page error or 5xx happened
