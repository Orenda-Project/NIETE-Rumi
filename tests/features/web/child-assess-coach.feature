Feature: The coach app's Learning assessment and its Results (portal pages)
  The coach (or principal) opens the Learning assessment in the NIETE app, picks a school and a grade, gets the day's
  list, and later reads each child's Results and the results dashboard.
  # Web lane: `npm run e2e:web -- child-assess-coach` drives every @CTnnn here (driver
  # .claude/qa/web/features/child-assess-coach.cjs, code in child-assess-coach/*.cjs) on the demo seed's coach, with
  # the run's bot restarted with the child test on (as leader-portal's LP05-LP34 do). Results are read from sessions
  # the scenario writes into the run's own database; a Gilgit-Baltistan school is added to the run's database for the
  # scenario that needs one.
  # These ids moved here from tests/features/whatsapp/niete/child-test.feature (bd-q8wt5e.41), where they were
  # @no-mock-driver: the WhatsApp mock lane never opens the coach app. Every scenario stays @wip @draft until it is
  # promoted on its own decision.
  # Covers: portal/src/portal/pages/LeaderAssess*.tsx, portal/src/portal/components/assess/**,
  # bot/shared/services/child-test/app/sa-api.service.js, bot/shared/services/child-test/app/story-read-on-switch.js,
  # bot/shared/services/child-test/sa/egra-comp.js, bot/shared/services/child-test/draw/**.

  @CT175 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the draw runs against the database. Asserted in tests/child-test/L3/draw-per-visit.test.js,
  # bot/tests/child-test/sa-per-visit.test.js and portal/src/portal/pages/LeaderAssess.perVisit.test.tsx.
  Scenario: With sa_per_visit at 3, a new visit lists 3 children and 2 alternates
    Given sa_per_visit is 3
    When I open today's list at a school in the coach app
    Then the list has 3 children to test and 2 alternates, and the visit bar reads "Children done 0/3"
    When I mark a child absent
    Then the first alternate moves onto the list and the alternates are topped up to 2

  @CT176 @e2e @negative @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT175.
  Scenario: A list drawn before sa_per_visit changes keeps its size, and without the switch nothing changes
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given a visit's list was drawn with 5 children
    When sa_per_visit is set to 3 and I open that visit's list again
    Then the same 5 children and alternates are listed
    And with sa_per_visit absent a new visit lists 5 children and 2 alternates, as today

  @CT177 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT175. Asserted in portal/src/portal/components/assess/AssessVisitBar.test.tsx and
  # portal/src/portal/pages/LeaderAssess.perVisit.test.tsx.
  Scenario: The visit clock is 20 minutes a child on a list drawn at 3, and 45 minutes on any other list
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_per_visit is 3
    When I open today's list at a school in the coach app
    Then the visit bar shows "Time for the whole visit (3 children)" over a large "00:00 / 60:00"
    And the clock turns red only after 60 minutes
    And a list drawn at 5, or before the switch, reads "Time for the whole visit (5 children)" over "/ 45:00" as today
    And in Urdu the label reads «پورے دورے کا وقت (۳ بچوں کے لیے)» over "00:00 / 60:00" in English digits, left to right

  @CT178 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT175.
  Scenario: With sa_r19_practice_first on, the practice school comes first in the coach's school lists
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r19_practice_first is on and the coach is linked to the SIM practice school and to two of their own schools
    When I send /egra with no visit today
    Then the school picker lists the SIM practice school first, then the coach's schools by name
    And the coach app's Learning assessment lists the SIM school first, marked practice, above today's visit
    And with the switch absent both lists are in today's order: today's visit first, then by name

  @CT182 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the results read the database. Asserted in bot/tests/child-test/sa-r20-level.test.js and
  # portal/src/portal/pages/LeaderAssessResults.test.tsx.
  Scenario: A session's Results show, per subject, where the child reached, the level, and why the subject stopped
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r20_level is on and a child finished an RDF auto battery
    When the coach opens that session's Results
    Then above the task cards each subject (Urdu, English, Maths) reads "Reached: <the last part the child did>" and "Level: <level>"
    And a spoken part not scored yet reads "Waiting for scores", or the level so far with "more to come"
    And a subject a silence stop ended reads "Stopped: no answer", and one the coach ended reads "Stopped by the coach"
    And in Urdu the same lines are in Urdu script, with the approved Urdu words: "ٹیسٹ کہاں تک پہنچا" for Reached, "ٹیسٹ رک گیا: کوئی جواب نہیں" for a silence stop, and "اعداد کی پہچان" for the maths Numbers level
    And with sa_r20_level off the Results are exactly as before

  @CT183 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT182. Asserted in bot/tests/child-test/sa-r20-level.test.js and
  # portal/src/portal/pages/LeaderAssessDashboard.test.tsx.
  Scenario: The results dashboard's sub-region and school table gains a Level column per subject
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r20_level is on and the live results dashboard is on
    When the user opens the results dashboard
    Then the sub-region table has an "Urdu level", "English level" and "Maths level" column with each row's typical level
    And a row of fewer than 5 children shows "–" in those columns
    And with sa_r20_level off the table has no level columns

  @CT251 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("every rotated variant …"),
  # bot/tests/child-test/sa-r28-mcq-of-all.test.js, portal cohortStats.r28.test.ts and LeaderAssessResults.r28.test.tsx.
  Scenario: With sa_r28_mcq on, a child served a 5-question story is read out of 5, never 6
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and the phone rotated the child to a story variant with 5 questions
    When the child answers 4 of the 5 questions right
    Then the result records of_all 5, the questions of the served variant before any lost clip
    And the child meets the comprehension rung and counts in the 80%+ share
    And Results reads the guessing floor on 4 of 5
    And the 5-question variant is never padded to 6

  @CT286 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in bot/tests/child-test/sa-r28-mcq-readers.test.js, sa-r28-mcq-gate.test.js,
  # portal LeaderAssessResults.r28.test.tsx and copy.stops.test.ts.
  Scenario: With sa_r28_mcq on, a tapped MCQ the reading floor withheld reads "Not counted" on Results, with no guessing line
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_mcq is on and the child's passage read stopped on its first line
    And the child tapped all 6 story questions on the phone
    When the coach opens Results for that child
    Then the MCQ row keeps Attempted 6, Correct 0, Options 4 and Chance-corrected 0
    And How it ended reads "Not counted: the reading stopped early (EGRA's rule). Scored 0." and in Urdu "نمبر نہیں گنے گئے: پڑھائی پہلے ہی رک گئی تھی (EGRA کا اصول)۔ نمبر: ۰"
    And no "By guessing alone" line is shown beside it
    And the spoken story questions withheld the same way still read "Questions not asked: the reading stopped early. Scored 0."
    And the child's taps are kept by the server and never shown on the page
    And with sa_r28_mcq off no tapped row ever carries the reading floor's stop

  @CT208 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the portal reads the server's results. Asserted in portal/src/portal/lib/assess/cohortStats.r28.test.ts,
  # portal/src/portal/pages/LeaderAssessDashboard.r28.test.tsx, portal/src/portal/pages/LeaderAssessResults.r28.test.tsx
  # and bot/tests/child-test/sa-r28-results-detail.test.js.
  Scenario: the round-28 tapped tasks carry their own labels and rows on Results and the dashboard, never merged with the old ones
    Given sa_r28_letter_pick and sa_r28_mcq are on and some children took the tapped letter-sounds and story-question tasks
    When a coach opens the results dashboard and a child's Results
    Then the tapped tasks show as "Letter sounds (listen and tap)" and "Story questions (listen and tap)" in English, and in Urdu «حروف کی آوازیں (سن کر چُنیں)» and «کہانی کے سوال (سن کر چُنیں)»
    And the old spoken tasks keep their titles and their own rows, and a tapped task's card shows only when a child in view has a score for it
    And a tapped task the child heard too few items of says "not rated (too few items heard)" and shows no score
    And a timed task that ran past its first items shows "First N correct" beside its rate

  @CT243 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the portal reads the server's results. Asserted in portal/src/portal/lib/assess/cohortStats.r28.test.ts
  # and portal/src/portal/pages/LeaderAssessDashboard.r28.test.tsx.
  Scenario: the dashboard's "reading with comprehension" is reported per form, spoken and tapped, never one pooled share
    Given sa_r28_mcq is on and some children in view answered the spoken story questions and others the tapped ones
    When a coach opens the results dashboard
    Then the headline shows two numbers side by side, labelled "spoken" and "listen and tap" (Urdu «بول کر» and «سن کر چُنیں»)
    And each sub-region or school row shows the same two numbers, never one merged number
    And a cohort with only one form shows that one number in today's tile
    And a tapped task the child heard too few items of counts in neither number

  @CT244 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT243. Asserted in portal/src/portal/lib/assess/guessFloor.test.ts,
  # portal/src/portal/pages/LeaderAssessDashboard.r28.test.tsx, portal/src/portal/pages/LeaderAssessResults.r28.test.tsx
  # and bot/tests/child-test/sa-r28-results-detail.test.js.
  Scenario: every tapped score says how many children reach it by guessing alone, and the picker says how often children tapped before the sound
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given sa_r28_letter_pick and sa_r28_mcq are on and at least 5 children in view took the tapped tasks
    When a coach opens the results dashboard or a child's Results
    Then the story-questions card says "By guessing alone, 3.8% of children reach 4 of 6."
    And the letter-sounds card says how many reach 8 of 10 and 6 of 10 by guessing alone
    And the dashboard's letter-sounds card shows the share of taps made before the sound, and "read with care" above 10%
    And a child's Results shows that child's own count, as "Taps before the sound: 1 of 10"
    And no score, band or level changes, and a card hidden for fewer than 5 children shows neither line

  @CT305 @e2e @config-gated @destructive @P1
  # From child-test.feature, where it was @no-mock-driver: the coach app's Learning Assessment is a portal page. Asserted in
  # tests/child-test/L3/sa-add-child-empty-roster.test.js and portal/src/portal/pages/LeaderAssess.test.tsx.
  Scenario: At a Gilgit-Baltistan school with nobody on its roster, the coach adds the first child and the day's list opens with them
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given "Add a child" is on, and the coach is linked to a Gilgit-Baltistan school with no child on its roster in Grade 3
    And the coach opens the Learning Assessment at that school for Grade 3 and sees "This school has no class list for this grade yet."
    When I tap "Add a child", type the first name "Zara" and tap "Add to the list"
    Then today's list opens with Zara on it, as child 1, with "Present", "Absent" and "Refused"
    And Zara is saved on that school's roster, in a new Grade 3 class of the school (section A, morning), and nowhere else
    And opening the Learning Assessment again at that school and grade shows the same list, and a second child added joins it
    And marking Zara present starts her session as for any child on a list

  @CT313 @e2e @config-gated @destructive @P1
  # From child-test.feature, where it was @no-mock-driver: the coach app is a portal page. Asserted in tests/child-test/L3/sa-add-child-empty-roster.test.js
  # ("the second visit") and portal/src/portal/pages/LeaderAssess.test.tsx.
  Scenario: On the coach's second visit to a Gilgit-Baltistan school, "Add a child" opens the day's list again
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given yesterday the coach added two children at a Gilgit-Baltistan school with nobody else on its roster, and both were tested
    When I open the Learning Assessment there today for the same grade
    Then I see "Every child in this grade has been tested this term." with "Add a child" under it
    And adding "Sana" opens today's list with Sana on it, and Sana alone
    And at an ICT school in the same state the page shows only that message, with no "Add a child", exactly as before

  @CT315 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the coach app is a portal page. Asserted in tests/child-test/L3/sa-add-child-empty-roster.test.js ("an
  # ICT school is exactly sandbox") and portal/src/portal/pages/LeaderAssess.test.tsx.
  Scenario: At an ICT school with nobody on its roster in a grade, the Learning Assessment is exactly as before
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given "Add a child" is on, and the coach is linked to an ICT school with no child on its roster in Grade 3
    When I open the Learning Assessment at that school for Grade 3
    Then I see only "This school has no class list for this grade yet.", with no "Add a child"
    And the school's roster gets no new class, child, enrolment or list
    And the same holds with every grade off, for a grade missing beside others that have children, and for a child added before any list is drawn

  @CT311 @e2e @wip @draft @config-gated @P2
  # From child-test.feature, where it was @no-mock-driver: the coach app is a portal page. Asserted in tests/child-test/L3/sa-add-child-empty-roster.test.js and
  # portal/src/portal/pages/LeaderAssess.test.tsx.
  Scenario: A Gilgit-Baltistan school with children on its roster keeps the draw first: a 1-child list never replaces the drawn list
    Given "Add a child" is on, and the coach's Gilgit-Baltistan school has 12 children in Grade 5 and none in Grade 3, and the day's list is not drawn yet
    When a Grade 3 child is added before the list is opened
    Then the day's Grade 5 list is drawn as it would be, and the added child joins it, last
    And a list of the added child alone is never opened in its place
    And at an ICT school in the same state the add is refused and nothing is drawn or written, as before
    And at a school that is not the coach's the page shows only its message, with no "Add a child"
    And a day list for another school or another day is never opened from "Add a child"

  # bd-ycpeer.1 (Nilore/Tarnol principal rollout, plan step A0). @unit-only for now: the web lane's seed signs in the
  # demo coach only, with no principal whose own school is on their account. Unit: tests/child-test/L7/sa-api-principal-school.test.js
  @unit-only
  Scenario: A principal with no coach-school link sees their own school in the Learning assessment
    Given the Learning assessment is on for a principal whose own school is on their account and who has no coach-school link
    When the principal opens the Learning assessment in the coach app
    Then their own school is in the school list, once
    And they can open that school's day list
    And a coach's school list is exactly as before: their own school on their account is not added
    And a principal with no school on their account sees an empty list, with no error

  # ── Any school (app_settings sa_any_school, default OFF; JSON true or a list of users.id) ──
  # For the people who support the visits and have no schools of their own: the coach app's Learning assessment lists
  # every live programme school (active, not a probable test school) with its EMIS and sector, and opens at any of them.
  # services/child-test/app/any-school-switch.js, sa-api.service.js listSchools / visitFor.
  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT98 @e2e @config-gated @P1
  Scenario: A user on sa_any_school sees every live school with its EMIS and sector, and opens today's list at one they are not linked to
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_any_school names my user id and I have no schools of my own
    When I open Learning assessment in the coach app
    Then the school list holds every active school that is not a probable test school, each with its sector and EMIS under the name
    When I type an EMIS or a sector into the search box
    Then only the matching schools stay, and the count reads "<n> of <total>"
    When I pick a school I am not linked to
    Then today's children at that school are listed and I can mark them and start the test

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT99 @e2e @negative @config-gated @P1
  Scenario: Without sa_any_school, or at a test or closed school, nothing changes
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_any_school is off for my user id
    Then the school list holds only my own schools and today's observe visit
    And a list asked for at a school I am not linked to is not found
    Given sa_any_school names my user id
    Then a list asked for at a probable test school or a closed school is still not found
    And a practice-only coach still sees their practice schools only

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT101 @e2e @config-gated @P1
  Scenario: With sa_dash_filters on, the results dashboard's read carries each session's mode, coach and stops
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_dash_filters is on
    When the results dashboard reads the sessions
    Then each session says coach-led (RDF manual) or auto, its block, its coach's id and name, when it started, and its skips and stops
    And a session with a stop but no task yet comes back apart, for the stops view only
    And no child's name, student id or draw id is in the answer

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT102 @e2e @config-gated @P1
  Scenario: With sa_dash_filters on, each session says whether its child came from the random draw or was added
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_dash_filters is on
    When the results dashboard reads the sessions
    Then each session says drawn or added (a child added with "Add a child" has an on-the-spot draw), read once for all sessions
    And the stops include the completion rule's "incomplete_move_on" and any earlier "under20_move_on"
    And the draw ids never leave the bot

  @CT325 @e2e @wip @draft @config-gated @P1
  # The story's two comprehension scores (sa_r29_story_read_on). Asserted in bot/tests/child-test/sa-r29-story-read-on.test.js
  # (the EGRA score worked out on read, the own and admin Results and the sessions list) and
  # portal/src/portal/pages/LeaderAssessResults.r29.test.tsx (the rows and the note, English and Urdu).
  Scenario: With sa_r29_story_read_on on, a session's Results show the story questions scored two ways
    Given sa_r29_story_read_on is on
    And in the first minute a child read as far as the part 3 of a 6-question story's questions are about, and answered those 3 right and 1 more
    When the coach opens that session's Results
    Then the story reads "Comprehension (EGRA, first minute): 3 of 6" and "Comprehension (all questions): 4 of 6"
    And a note says "EGRA counts only the questions about what was read in the first minute (3 of 6 questions)."
    And in Urdu the rows read "کہانی کی سمجھ (EGRA، پہلا منٹ)" and "کہانی کی سمجھ (سب سوال)"
    And the words-correct-per-minute row is the first minute's, as before
    And nothing stored for the session changed: both scores are worked out when Results are read

  @CT326 @e2e @wip @draft @negative @config-gated @P1
  # As @CT325. Asserted in bot/tests/child-test/sa-r29-story-read-on.test.js (Results OFF) and
  # portal/src/portal/pages/LeaderAssessResults.r29.test.tsx (no EGRA rows without the score).
  Scenario: With sa_r29_story_read_on off, a session's Results show one comprehension score, as today
    Given sa_r29_story_read_on is off
    And a child answered the story's questions
    When the coach opens that session's Results
    Then the story shows today's single comprehension score, with no EGRA row and no EGRA note
