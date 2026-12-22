Feature: Teacher home, analytics, more and profile
  # Web lane (bd-hnhlgn.8): `npm run e2e:web -- teacher-home`. Covers: portal/src/portal/teacher/TeacherPage.tsx + pages/, PortalDashboard.tsx.
  # Runs on the local stack with the demo school network (password Demo2026). Each page must be HEALTHY: it settles
  # where expected (not bounced to /portal/login), throws no page error, gets no 5xx from the API, shows no error
  # screen, and renders its own heading/content.

  @TH01
  Scenario: Teacher app v2: her home greets her by name
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher
    Then her home greets her: "Salaam, Ayesha …"

  @TH02
  Scenario: Teacher app v2: More, My profile and Analytics open
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/more
    Then More opens
    When she opens /portal/teacher/profile
    Then My profile opens
    When she opens /portal/teacher/analytics
    Then Analytics opens

  @TH03
  Scenario: Classic portal: her dashboard greets her by name
    Given the teacher app v2 and the coach app v2 are off
    And demo teacher 03000000911 is signed in
    When she opens /portal/dashboard
    Then her dashboard greets her: "Salaam, Ayesha"

  # 810b3bae2 (30 Oct 2026, mockup v6 option B): the look's header is the kit's HomeGreeting (the mark and NIETE, the
  # small language pill, the greeting, today's date, her school), the features are the kit's tiles three per row, and
  # there is no "All features" label and no question line (operator: "this is not a chat app").
  @TH04
  Scenario: Teacher app v2, new Home look: on a card day the band, the lesson card, the progress strip and the features come in order
    Given the teacher app v2 is on and the coach app v2 is off
    And the Home card is on, and the new Home look is on for demo teacher 03000000911 only
    And the demo teacher is named "Ayesha Testwala"
    And today's Home answer is a lesson card on "Fractions" and a coach score of 29/38
    And demo teacher 03000000911 is signed in on a 412 px phone
    When the teacher opens /portal/teacher
    Then the navy band greets "Salaam, Ayesha Testwala!" over today's date and her school
    And the band's language pill reads "اردو"
    And the lesson card shows "Quiz from your last lesson:" with the topic "Fractions"
    And the card has one primary button "Quiz this" with "Open the plan" beside it
    And the progress strip shows "Your progress" and the chip "Coach 29/38"
    And the 8 feature tiles are drawn three per row, with no "All features" label and no question line
    And the band, the card, the strip and the tiles come in that order down the page
    And no page error or 5xx happened

  @TH05
  Scenario: Teacher app v2, new Home look: on a no-card day the two score chips come straight after the band, then the features
    Given the teacher app v2 is on and the coach app v2 is off
    And the Home card is on, and the new Home look is on for demo teacher 03000000911 only
    And today's Home answer has no card, a coach score of 29/38 and an observation score of 31/40
    And demo teacher 03000000911 is signed in
    When the teacher opens /portal/teacher
    Then no card is drawn
    And the progress strip shows both chips, "29/38" and "31/40", without the "Your progress" label
    And the 8 feature tiles follow the strip, with no question line between them
    And no page error or 5xx happened

  @TH06
  Scenario: Teacher app v2, new Home look: the language pill switches the Home to Urdu and the "!" stays inside the name
    Given the teacher app v2 is on and the coach app v2 is off
    And the Home card is on, and the new Home look is on for demo teacher 03000000911 only
    And the demo teacher is named "Ayesha Testwala"
    And today's Home answer has no card
    And demo teacher 03000000911 is signed in with English as their language
    When the teacher opens /portal/teacher and taps the "اردو" pill in the band
    Then the band greets "السلام علیکم، Ayesha Testwala!" with the "!" inside the name's isolate, right after "Testwala"
    And the pill now reads "English"
    And today's date in the band is written in Urdu
    And the teacher's saved language is Urdu
    When the teacher taps the "English" pill
    Then the band greets "Salaam, …" again
    And no page error or 5xx happened

  @TH07 @obsolete
  Scenario: Teacher app v2, new Home look: on a 320 px phone the band is one row and drops the date line
    Given the teacher app v2 is on and the coach app v2 is off
    And the Home card is on, and the new Home look is on for demo teacher 03000000911 only
    And the demo teacher is named "Ayesha Testwala"
    And today's Home answer is a lesson card on "Fractions"
    And demo teacher 03000000911 is signed in on a 320 px phone
    When the teacher opens /portal/teacher
    Then the band is the one-row band: the mark, "Salaam, Ayesha Testwala!" and the language pill on one row
    And the date and school line is not drawn
    And the page does not scroll sideways, and the lesson card is still shown
    And no page error or 5xx happened
    # OBSOLETE 2026-11-18 (bd-j7czk9.1): 810b3bae2 (30 Oct 2026) removed the look's own band (HomeBand, bandShape): the
    # header is the kit's HomeGreeting at every width, so there is no one-row band and the date line is never dropped.
    # What still holds at 320 px is TH10.

  @TH08
  Scenario: Teacher app v2: with the new Home look off, or on without the Home card, the Home is the one before
    Given the teacher app v2 is on and the coach app v2 is off
    And the Home card is on and the new Home look is off
    And the demo teacher is named "Ayesha Testwala"
    And demo teacher 03000000911 is signed in
    When the teacher opens /portal/teacher
    Then the Home greets "Salaam, Ayesha Testwala!" in today's greeting band, with no new band
    And the 8 feature tiles are shown
    Given the Home card is off and the new Home look is on for demo teacher 03000000911 only
    When the teacher signs in again and opens /portal/teacher
    Then there is no new band, because the look only rides with the Home card
    And the 8 feature tiles are shown
    And no page error or 5xx happened

  @TH09
  Scenario: Teacher app v2: with the Quizzes tile on, Quizzes is the 2nd tile, right after Lesson plans, and opens my quiz home
    Given the teacher app v2 is on and the coach app v2 is off
    And the Home card is on, and the Quizzes tile is on for demo teacher 03000000911 only
    And the bot gives demo teacher 03000000911 a quiz home
    And demo teacher 03000000911 is signed in on a 360 px phone
    When the teacher opens /portal/teacher
    Then the feature grid has 9 tiles: Lesson plans, then "Quizzes" (Urdu «کوئز», to the left of Lesson plans in Urdu), then the other 7 in today's order
    And the 9th tile spans both columns
    When the teacher taps "Quizzes"
    Then the page goes to /quiz/teacher/<token>
    Given the Quizzes tile is off
    When the teacher signs in again and opens /portal/teacher
    Then the 8 feature tiles are shown in today's order, none spanning both columns
    And no page error or 5xx happened
    # UPDATED 2026-10-27 (COS ruling, the operator: "figure out the best place for it"): the tile moved from a full-width
    # bar under the eight into the grid as the 2nd tile (7-day reach: Lesson plans 2,179 > coaching 1,578 > training
    # 1,353 ...; a quiz follows a lesson). app_settings portal_teacher_home_quiz_tile (true / "teachers" / a list; default
    # off). GET /me/home answers quizTile:true only with a quiz home (never a coach); the tap logs home_card.tap quiz_tile.
    # Unit: tests/portal/portal-teacher-home.quiz-tile.test.js, portal/src/portal/teacher/home/QuizTile.test.tsx.

  # TH10 replaces TH07's narrow-phone check for the kit header (810b3bae2): nothing is dropped, nothing scrolls sideways.
  @TH10
  Scenario: Teacher app v2, new Home look: on a 320 px phone the whole header and the lesson card fit without sideways scroll
    Given the teacher app v2 is on and the coach app v2 is off
    And the Home card is on, and the new Home look is on for demo teacher 03000000911 only
    And the demo teacher is named "Ayesha Testwala"
    And today's Home answer is a lesson card on "Fractions"
    And demo teacher 03000000911 is signed in on a 320 px phone
    When the teacher opens /portal/teacher
    Then the band greets "Salaam, Ayesha Testwala!" with the language pill, today's date and her school
    And the lesson card is shown
    And the page does not scroll sideways
    And no page error or 5xx happened

  # bd-96f69c (queue #153): Home's Last 30 days block (portal_teacher_home_activity, with portal_teacher_home_card)
  # and My journey (portal_teacher_journey). The numbers are counted twice a day by the worker into Redis; opening
  # Home reads only that stored value. Unit: tests/portal/teacher-activity-store.test.js, home/activity/*.test.tsx.
  @TH11
  Scenario: Teacher app v2: with Home activity on and her numbers counted, Home shows her last 30 days and My journey
    Given the teacher app v2 is on, the Home card is on, and Home activity and My journey are on for the demo teacher only
    And her counted numbers are stored: 14 plans opened, 3 taught in class, 2 DC observations, 4 quizzes and 1 paper
    And the demo teacher is signed in on a 360 px phone
    When the teacher opens /portal/teacher
    # UPDATED 2026-11-22 (bd-96f69c.18, design review #2/#4): the quiz tile names each number ("4 Quizzes", "1 Paper")
    # with no summed pill, and the change pill says its words ("▲ 5 more", "● Same").
    Then a "Last 30 days" block shows "Updated today" and the tiles Plans opened 14, Taught in class 3, DC observations and the quiz tile
    And the quiz tile reads "4 Quizzes" and "1 Paper", each number beside its own word, with no "Quizzes · Papers" label
    And the change pills say their words: Plans opened "5 more", DC observations "Same"
    And a "My journey" row is under the tiles
    And on a day her lesson card is the slim one, the block comes right after that card, never above it
    And the page does not scroll sideways, and no page error or 5xx happened

  @TH12
  Scenario: Teacher app v2: with Home activity on in Urdu, the block and My journey read in Urdu
    Given Home activity and My journey are on for the demo teacher, her numbers are stored, and her language is Urdu
    When the teacher opens /portal/teacher and then /portal/teacher/journey
    Then the block is headed "پچھلے 30 دن" with a "میرا سفر" row
    And My journey lists "لیسن پلان کھولا" and "کلاس میں پڑھایا"
    And no page error or 5xx happened

  @TH13
  Scenario: Teacher app v2: My journey lists her stored steps newest first, with the updated line
    Given Home activity and My journey are on for the demo teacher, and her stored steps are a plan opened, a lesson taught and a DC observation
    When the teacher taps "My journey" on her Home
    Then /portal/teacher/journey lists Opened a lesson plan, Taught in class and DC observation, newest first
    And it says "Updated today …"
    And Home is the lit item in the menu

  @TH14
  Scenario: Teacher app v2: with Home activity on but no numbers counted yet, Home loads with no numbers and no error
    Given Home activity is on for the demo teacher and nothing is stored for her
    When the teacher opens /portal/teacher
    Then no number tiles are drawn
    And the rest of Home loads with no page error or 5xx

  @TH15
  Scenario: Teacher app v2: with Home activity and My journey off, Home has no Last 30 days block, even with numbers stored
    Given Home activity and My journey are off, and numbers are stored for the demo teacher
    When the teacher opens /portal/teacher
    Then there is no "Last 30 days" block

  # bd-pdwwk4.2: when the bot skips today's 15:00 lesson-plan quiz offer (or the lesson-plan coaching ask) because the
  # teacher's WhatsApp window was shut, Home's "Ready for you" lists ONE quiz card (app_settings
  # quiz_offer_closed_window, key app_card; missing or any other shape = off, today's list). The skipped offer is a
  # real teacher_nudges row on the run's database. The card's switch has its own 30 s cache, so the driver polls Home.
  # Unit: tests/portal/qfix-offers-app-quiz-card.test.js, portal/src/portal/teacher/notices/ReadyForYou.quizOffer.test.tsx.
  # The card opens the quiz home, so it is drawn only once Home's own read (/me/home) gives one: that needs the Home card
  # (portal_teacher_home_card) and the bot's quiz home (quiz_teacher_home) on too (ReadyForYou.tsx; bd-q8wt5e.9).
  @TH16
  Scenario: Teacher app v2: when today's WhatsApp quiz offer could not reach the teacher, Home lists "Make today's quiz" and its tap opens the quiz home
    Given the teacher app v2 is on, the Home card and the quiz home are on, and the quiz card is on
    And today's 15:00 quiz offer for the demo teacher was skipped because the WhatsApp window was shut, for the lesson "Comparing fractions"
    And the demo teacher is signed in on a 360 px phone
    When the teacher opens /portal/teacher
    Then "Ready for you" lists "Make today's quiz" with "Quiz · Comparing fractions"
    When the teacher taps it
    Then the page goes to /quiz/teacher/<token>
    And the offer row is stamped as opened from the app, and keeps its status and reason
    And the card is no longer on Home
    And no page error or 5xx happened

  @TH17
  Scenario: Teacher app v2: the quiz card reads in Urdu for a teacher whose language is Urdu
    Given the Home card, the quiz home and the quiz card are on, today's quiz offer was skipped for a shut window, and the teacher's language is Urdu
    When the teacher opens /portal/teacher
    Then "Ready for you" lists «آج کا کوئز بنائیں» with «کوئز»
    And no page error or 5xx happened

  @TH18
  Scenario: Teacher app v2: with the quiz card switch off, a skipped quiz offer adds nothing to Home
    Given the Home card and the quiz home are on, the quiz card is off, and today's quiz offer was skipped for a shut window
    When the teacher opens /portal/teacher
    Then Home lists no quiz card

  # The class link card on Home (app_settings web_quiz_class_link with web_quiz_challenge_v2 and web_quiz_challenge, and for tonight's
  # line web_quiz_evening_round; all off by default, the bot decides). Home asks GET /api/portal/class-link and draws nothing for a 404.
  # One block per class the teacher teaches. The card sits after the evening reminder card, on the Home and on the new Home look.
  # Unit: bot/tests/qfix-class-link/class-link-app.test.js, dashboard/tests/portal-teacher-class-link.service.test.js,
  # portal/src/portal/teacher/notices/ClassLinkCard.test.tsx and ClassLinkCard.mount.test.tsx.
  @TH19
  Scenario: Teacher app v2: with the class link on, Home shows "Your class link" with each class, its link, "Send to class group" and "Copy"
    Given the teacher app v2 is on and the class link is on
    And the demo teacher teaches Class 3 A and Class 5, which has no section, and both classes have children enrolled
    And the demo teacher is signed in on a 360 px phone
    When the teacher opens /portal/teacher
    Then a "Your class link" card comes after the evening reminder card, with one block per class, headed "Class 3 A" and "Class 5"
    And each block shows that class's link for the term, without "https://", with "Send to class group" and "Copy" at least 56 px tall
    And the sentence "One link for this term. Send it once to your class group." is shown once, in the first class still to send
    When the teacher taps "Send to class group"
    Then WhatsApp's share opens in a new tab with the class link alone as the text, marked ?f=1: no count and no name
    When the teacher taps "Copy"
    Then the whole link is on the clipboard and the button says "Copied"
    And each tap is logged as the report's Forward and Copy are, and Home sends no message itself

  @TH20
  Scenario: Teacher app v2: once a class's link was sent this term, its block folds to "Class link sent" with "Send again"
    Given the class link is on and the demo teacher teaches Class 3 A and Class 5
    When the teacher taps "Send to class group" on Class 3 A
    Then that block folds to one row: "Class 3 A", "Class link sent" and "Send again", which carries the same share link
    And its link, "Copy" and the sentence are gone from that block, and Class 5 keeps its full block
    When the teacher opens Home again later in the term
    Then Class 3 A is still the folded row
    When Class 5's link is sent with Forward, or copied, from the class tab of the teacher's WhatsApp report
    Then Home shows Class 5 folded too
    And in the next term every class is a full block again

  @TH21
  Scenario: Teacher app v2: tonight's line shows only when the class's round is ready, then how many children played, never who
    Given the class link and the evening round are on, and the demo teacher teaches Class 3 A, whose link was sent this term
    When no round is ready for Class 3 A yet
    Then the block has no round line, and promises no time
    When tonight's round is ready, written from the lesson "Adding two-digit numbers"
    Then the block says "Tonight's class quiz is ready, from today's lesson: Adding two-digit numbers. It is on your class link: nothing to send."
    And a round with no lesson title says "Tonight's class quiz is ready, from today's lesson. It is on your class link: nothing to send."
    When 14 children of the class have finished it
    Then the line becomes "14 children played tonight's quiz" (one child: "1 child played tonight's quiz"), with "See evening rounds" under it
    And "See evening rounds" opens the Evening rounds of the class tab of the teacher's report in a new tab
    And a child is counted once however often they played, and no child's name is on Home
    But with the evening round off the block has no round line, even with a round written

  @TH22
  Scenario: Teacher app v2: with the class link off, Home is the Home before; a class outside the canary, or another teacher's class, gets no card
    Given the teacher app v2 is on and the class link is off
    When the teacher opens /portal/teacher
    Then Home draws no class link card, the request for it is answered not found, and no link is minted
    Given the class link is on and app_settings web_quiz_class_link_canary lists classes, schools or sectors that do not include Class 3 A
    When the teacher opens /portal/teacher
    Then no block is drawn for Class 3 A, no link is minted for it, and a class inside the canary is drawn
    And a canary that cannot be read leaves every class out
    And a teacher with no class, or a malformed answer, sees no card and no error
    And a teacher is only ever shown their own classes: the signed-in session decides who they are, and a Send tap on another teacher's class is answered not found, with nothing logged or folded

  @TH23
  Scenario: Teacher app v2: the class link card reads in Urdu for a teacher whose language is Urdu
    Given the class link and the evening round are on, the link of Class 3 A is not sent yet, tonight's round is ready for it, and the teacher's language is Urdu
    When the teacher opens /portal/teacher
    Then the card is headed «آپ کا کلاس لنک», with «کلاس 3 A» in Western digits like the rest of the teacher app
    And its buttons read «کلاس گروپ میں بھیجیں» and «کاپی کریں»
    When the teacher taps «کلاس گروپ میں بھیجیں»
    Then the block folds to «کلاس 3 A» with «کلاس لنک بھیجا گیا» and «دوبارہ بھیجیں»
    And tonight's line reads «آج شام کا کلاس کوئز تیار ہے، آج کے سبق سے: …» with the lesson title kept as written
    When children of the class finish the round and the teacher opens Home again
    Then the count reads «… بچوں نے آج شام کا کوئز کھیلا» above «شام کے راؤنڈ دیکھیں»
    And no page error or 5xx happened

  # "Share with your class" (bd-pdwwk4.6.20; app_settings web_quiz_class_link_share, off by default, effective only with the class link
  # on). Teachers forwarded the class link 3 times since 26 Nov and never for any of the 25 evening-round classes: the card sat last on
  # Home and the quiz home had no link. Unit: bot/tests/qfix-class-link/class-link-share.test.js,
  # portal/src/portal/teacher/notices/ClassLinkCard.share.test.tsx, dashboard/tests/quiz-teacher-edge.service.test.js.
  @TH24
  Scenario: Teacher app v2: with "Share with your class" on, the class link card sits above the tiles while a link is unsent
    Given the teacher app v2, the class link and "Share with your class" are on
    And the demo teacher teaches Class 3 A, whose link was not sent this term, and tonight's round is ready from the lesson "Adding two-digit numbers"
    And the demo teacher is signed in on a 360 px phone
    When the teacher opens /portal/teacher
    Then the "Your class link" card comes before the feature tiles, and no class link card is drawn after them
    And Home asked for the class link once
    And tonight's line says "Tonight's class quiz is ready, from today's lesson: Adding two-digit numbers. Send your class link once so the children can play it."
    When the teacher taps "Send to class group"
    Then the block folds in place to "Class link sent" with "Send again", and the card stays above the tiles
    When every class's link was sent this term and the teacher opens Home again
    Then the card is back after the evening reminder card, as with "Share with your class" off
    But with "Share with your class" off the card is after the evening reminder card, as before

  @TH25
  Scenario: Quiz home: with "Share with your class" on, the teacher's quiz home shows each class's link with one tap to the class group
    Given the class link and "Share with your class" are on, and the demo teacher teaches Class 3 A and Class 5
    And the demo teacher opens their quiz home /quiz/teacher/<token> on a 360 px phone
    Then a "Share with your class" card comes right under the top card, saying "Children play the class quiz at home from this link. Send it once to your class group."
    And it lists "Class 3 A" and "Class 5", each with its link without "https://" and "Send to class group" at least 48 px tall
    When the teacher taps "Send to class group" on Class 3 A
    Then WhatsApp's share opens with the class link alone as the text, marked ?f=1: no count and no name
    And the tap is logged as the class link's forward and Class 3 A shows "Class link sent" with "Send again" the next time the page opens
    And the teacher app's Home card shows Class 3 A folded too
    But with "Share with your class" off the quiz home is the page before, with no class link card
    And a "Send to class group" link for a class that is not the teacher's opens the error page, with nothing logged

  # The foot of the teacher's quiz home (moved from whatsapp/niete/training.feature, bd-q8wt5e.42): the quiz home is a page the
  # bot serves through the portal, so it is opened on the web lane; driver .claude/qa/web/flows/teacher-quiz-home-foot.cjs.
  @T709 @quiz @config-gated @P2
  Scenario: The teacher's quiz home has a way to the portal Home
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given app_settings "quiz_teacher_home_portal_link" is true
    And I am a registered teacher who opened my quiz home from WhatsApp ("quiz", then "Open my quiz home")
    Then the foot of my quiz home has "Open my portal" (Urdu «اپنا پورٹل کھولیں»)
    When I tap "Open my portal"
    Then the portal opens already signed in as me, on my Home
    And a teacher who opened the quiz home from the portal's own card gets no such link (the browser's back is the way)
    # ADDED 2026-10-27: teacher-home.routes.js portalHref = PORTAL_URL/go/<app-login-link 'menu'>, the /portal
    # command's own 24 h link, minted on the server; the switch rides the page read (PAGE_KEYS). Off: the page and its
    # JSON are today's byte for byte. Unit: bot/tests/first-touch/teacher-home.portal-link.test.js.

  # @T995 was @T1176 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T995 @web @quiz @config-gated @P1
  Scenario: With web_quiz_practice_play on, every teacher's quiz home offers "Try it as a student"
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given app_settings "web_quiz_practice_play" is true
    When a teacher who is not a coach opens their quiz home
    Then the foot offers "Try it as a student", the grade-only practice join that writes nothing
    And the home's open event says whose home it is, coach or teacher, and never a name
    But with the switch off or absent only a coach or a leader is offered it, as before
    # teacher-home.routes.js practiceUrl (the switch read beside the user read) and roleTag.
    # Unit: bot/tests/first-touch/teacher-home.routes.test.js ("Try it as a student" for every teacher). @wip.

  # queue #499 (8b68137d): Taleemabad Wrapped, the teacher's own 2026 in counts (portal_teacher_wrapped, off by default;
  # needs the teacher app v2). Counts only, first name only, no score or percentage. The public share page
  # (portal_wrapped_public) is a separate switch, left off here, so no share link is handed out. The Home row lives in
  # HomeActivity, which draws only with the Home card on (portal_teacher_home_card): with the card off there is no row.
  # Unit: tests/portal/portal-teacher-wrapped.routes.test.js, teacher-wrapped.service.test.js, wrapped/*.test.tsx.
  @TH26
  Scenario: Teacher app v2: with Wrapped on, Home has "My 2026 Wrapped" and it opens her own year in counts
    Given the teacher app v2, the Home card and Wrapped are on, and the public share page is off
    And demo teacher 03000000911 is signed in
    When she taps "My 2026 Wrapped" on Home
    Then her Wrapped opens, addressed to her by her first name only
    And it shows her own counts, with no percentage anywhere
    And no link to a public share page is offered

  @TH27
  Scenario: Teacher app v2: with Wrapped off, Home has no Wrapped row and her Wrapped is not served
    Given the teacher app v2 and the Home card are on, and Wrapped is off
    And demo teacher 03000000911 is signed in
    When she opens Home
    Then there is no "My 2026 Wrapped" row
    And asking for her Wrapped gets "not found"
