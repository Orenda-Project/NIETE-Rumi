Feature: Training's portal pages: the quiz home, the report page's quiz, the child's web quiz, web training and the class tab
  # Web lane: `npm run e2e:web -- training-portal` drives every @Tnnn here (driver .claude/qa/web/features/training-portal.cjs,
  # code in training-portal/*.cjs, one part per area). It runs on the local web stack (demo school network): the portal,
  # the bot it forwards to, the worker, Redis and the mock WhatsApp (Graph API stand-in), so a scenario with a WhatsApp
  # half sends it through the mock and reads the mock's outbox.
  # These ids moved here, ids, tags and text unchanged, from tests/features/whatsapp/niete/training.feature
  # (bd-kbo9h0.31.26), as child-test's browser scenarios did (#6340): their Then steps are on a portal page, a page the
  # bot serves through the portal, or a portal API route, and the WhatsApp mock lane runs no portal. In the web spec the
  # id is the first tag (W10 reads it), and the mock lane's @no-mock-driver tag is left behind with the mock lane.
  # Every scenario stays @wip @draft until it is promoted on its own decision.

  # ── The teacher's quiz home (/quiz/teacher/<token>, a page the bot serves through the portal) and the teacher app's lesson plans ────

  # @T968 given 2026-11-27, bd-q8wt5e.6.4 (it had no id tag).
  @T968 @e2e @quiz @wip @draft @config-gated @P1
  Scenario: /quiz lists a lesson plan I read in the teacher app
    Given the NIETE bot chat is open on a teacher who read a Grade 1-5 lesson plan in the teacher app this week and never received it on WhatsApp
    When I send "quiz"
    Then that lesson plan is listed with "From lesson plan", like one delivered on WhatsApp
    When I tap its row
    Then its quiz is made exactly as for a delivered lesson plan
    # lp-v8-lesson-provider reads lp-app-opens.store (every app open, viewer or hand-off to another app; the
    # version served at the open — the same rule as the 15:00 offer); the row id carries the open's id. No switch
    # (bd-2wgr3d.22.1): the app link is the only on/off.

  # @T973 was @T1178 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T973 @quiz @config-gated @P1
  Scenario: "Create Quick Quiz" on a Digital Coach report makes the quiz for that lesson, not a list of past sessions
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given app_settings "quiz_teacher_home_one_lesson" is true
    And I am a registered teacher on the portal, on the ready report of a lesson I recorded ("Plants")
    When I tap "Create Quick Quiz" (Urdu «فوری جانچ بنائیں»)
    Then my quiz home opens on that lesson alone: "Quiz from this lesson" (Urdu «اس سبق کا کوئز») and "Making your quiz…"
    And no list of my past lessons and no library is shown, only a quiet "See all my lessons" link
    When the quiz for "Plants" is ready
    Then the card shows "Plants" with "Send to my class", which opens the class message to copy and send
    # ADDED 2026-10-28 (bd-bmc9a0.3, ICT IAB row 35): LessonQuizButton sessionId → /quiz/teacher/<token>?session=<id>
    # (the portal edge forwards a UUID only); teacher-home.page ONE_SWAPS runs the row's own make() (POST
    # /api/th/quiz/make kind coaching) right after paint and never reads /api/th/home. A quiz already made for the
    # lesson shows at once. Unit: bot/tests/first-touch/teacher-home.one-lesson.test.js, teacher-home.page-run.test.js.

  # @T974 was @T1179 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T974 @quiz @config-gated @P2
  Scenario: With the one-lesson switch off, the report's "Create Quick Quiz" opens the quiz home as before
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given app_settings "quiz_teacher_home_one_lesson" is false
    And I am a registered teacher on the portal, on the ready report of a lesson I recorded
    When I tap "Create Quick Quiz"
    Then my quiz home opens with its list of my lessons, exactly as before, and no quiz is started on its own

  # @T975 was @T1180 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T975 @quiz @config-gated @P2
  Scenario: A quiz-home link carrying another teacher's lesson makes nothing
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given app_settings "quiz_teacher_home_one_lesson" is true
    And my quiz-home link carries the id of a lesson another teacher recorded
    When the page opens
    Then no quiz is made and nothing is written for that lesson
    And the page shows its error line with "Quiz this" to try again, and "See all my lessons"
    # The server decides whose lesson it is: quiz/make → the transcript provider's coaching_sessions read by the
    # token's teacher (user_id) → not_found → 404. Unit: teacher-home.one-lesson.test.js ("another teacher").

  # @T976 was @T1246 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T976 @quiz @config-gated @P2
  Scenario: The quiz home opened for one lesson plan names that lesson under "Quiz from this lesson"
    # Verified on web (2026-12-11, run 20261211-112103-training-portal, commit 63a0180) — promoted by promote-auto
    Given app_settings "quiz_teacher_home_one_lesson" is true
    And a lesson plan "All About Me: Key Words" was sent to me on WhatsApp, or I read it in the app
    When I open my quiz home from a link that carries that lesson plan
    Then the page says "Quiz from this lesson" (Urdu «اس سبق کا کوئز») and, on the line under it, "All About Me: Key Words"
    And the lesson's name is shown as the catalog names it, an Urdu lesson in Urdu script on an English page too
    And the name comes with the page, the same on a slow connection to the database as on a fast one
    And a link carrying another teacher's lesson plan, a lesson under religious review, or a name that cannot be read in
      time shows the page exactly as before, with no name line
    # ADDED 2026-11-23 (bd-pdwwk4.3.8, QFIX A74): teacher-home.send.js lessonTitleOf → the lp_v8 provider's nameOf(teacher,
    # ref): this teacher's sent delivery or K-5 app open, asked together in one round trip; catalog topic; 400 ms then no
    # name; the page's ONE_LESSON_TITLED_SCRIPT draws boot `ot` in a dir=auto <bdi>. Unit:
    # bot/tests/qfix-forward/forward-lesson-link.test.js, forward-page-run.test.js ("A74").
    # CHANGED 2026-11-23 (QF-F5): the name was the provider's whole make check (get: 5 reads in a row for an app read),
    # which overran 400 ms on every staging open (app and DB in different regions). It no longer asks whether a quiz can
    # be made: "Quiz this" asks that when tapped. Every read logs teacher_home.lesson_title {named, ms, reads}.

  # @T945 was @T1244 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T945 @e2e @quiz @copy @P2
  Scenario: The quiz message I send again from my quiz home is in one language, the quiz's
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given the NIETE bot chat is open, my quiz home is in Urdu, and I made a quiz in English
    When I send that quiz again to my class from my quiz home, or tap its one-tap link from a WhatsApp message
    Then the whole message my class reads is in English, including its last line "Any day: send “quiz” to this number"
    And a quiz made in Urdu sent from an English home ends with the Urdu line «کسی بھی دن اس نمبر پر ”کوئز“ لکھ کر بھیجیں»
    And a quiz with no recorded language ends with the line in my home's language, as before
    # teacher-home.send.js againOf: the return line follows quizzes.language (the language the stored message was written
    # in), not the home's. Unit: bot/tests/qfix-forward/forward-route.test.js ("the return line follows the class
    # message's language").

  # @T996 was @T1177 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T996 @web @quiz @config-gated @P1
  Scenario: With web_quiz_practice_play on, a registered teacher who taps "I want to play" plays the class's grade
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given app_settings "web_quiz_practice_play" is true
    And I am a registered teacher
    When I send "quiz", open the link and tap "I want to play"
    Then the child home of my class's grade opens as a class preview, with no child named and nothing written
    And its "Back" returns to my quiz home
    But with the switch off the server's answer still wins and my quiz home opens, as before
    # go.routes.js teacherPlays: the maker prefill's grade (Grade 2 when none), one_door.practice{grade}.
    # Unit: bot/tests/first-touch/one-door-go-routes.test.js. @wip.

  # @T997 was @T1185 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T997 @web @quiz @config-gated @wip @draft @P1
  Scenario: With web_quiz_practice_your_turn on, a teacher trying it as a student reads a storybook page aloud
    Given app_settings "web_quiz_practice_play" and "web_quiz_practice_your_turn" are true, and live reading is on
    And I opened "Try it as a student" from my quiz home
    When I open a storybook and tap "Your turn"
    Then the page listens and lights the words as I read, as it does for a child, and says how many words I read
    And the microphone notice says nothing is kept
    And the speech key is counted against my own day (app_settings "web_quiz_live_read_preview_keys_per_day", 40 when absent) and the day's read budget, never against a child
    And nothing is written under any child: no story event, no key row, no recording
    But with "web_quiz_practice_your_turn" off or absent the preview's book has no "Your turn" and its key is refused, as before
    # bd-21q0kr. web-quiz-stories.js practiceBook(turn); web-quiz-live-read-keys.js previewKey; web-quiz-live-read-preview.js
    # (Redis wq:lr:pv:<day>:<teacher>, one Lua add-and-check); web-quiz-challenge.js countAlso adds the preview keys.
    # Unit: bot/tests/quiz/web-quiz/practice-your-turn.test.js. Web lane: web-quiz-child-page @WQ262.

  # ── The quiz made in the coaching report's page (/cq) and on the report screen ────────────────────────────────────

  # ── The quiz made in the page: when it fails, and when it has closed (ADDED 2026-11-27, bd-pdwwk4.2.8) ──
  # The page the closed-window report opens (/cq, and the block on /cr) makes the quiz with no WhatsApp message at any
  # step. Behind app_settings "quiz_offer_closed_window".report_page (missing = off: the routes 404).
  # @no-mock-driver: the page is a portal route over the bot's /api/internal/rq/*, and a model fault cannot be forced
  # on the mock lane. Executed with the bot route and the portal wired together in
  # tests/qfix-offers/report-page-make.test.js (describes 'failure words', 'a closed quiz is shown as closed',
  # 'the edit form and an Urdu quiz on an English page').
  @T113 @e2e @quiz @web @config-gated @P1
  Scenario: When making my quiz in the page fails for a fault on our side, I can try again
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given I tapped "Make a quiz" in the page my coaching report opens
    And making it failed because the model or a check on its answers failed
    When I open the page again
    Then it says the quiz could not be made this time and to tap "Try again" to make it once more, with a "Try again" button
    When I tap "Try again"
    Then the page says the quiz is being made, and no WhatsApp message comes
    And the quiz is saved as being made again, with this try counted
    And two quick taps make it once
    When that try fails too and I open the page again
    Then it says that try did not work either and to tap "Try again" once more, for the last time
    # report-page-quiz stateOf: failed + reason in RETRY_REASONS + meta.page_remakes < 2 -> retry; retryFromPage
    # moves the row back to held only while its status is unchanged, queues quiz_offer {page, remakes}, and
    # processOffer carries page_remakes onto the revived row. Event transcript_quiz.page_make_tap {retry: true}.

  @T114 @e2e @quiz @web @config-gated @negative @P1
  Scenario: After two more tries, or when the lesson itself is the reason, the page offers no "Try again"
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given I made my quiz in the page and it failed for a fault on our side after I had already tried again twice
    When I open the page
    Then it says it tried a few times and could not make a quiz from this lesson
    And it points me to /quiz on WhatsApp for another lesson, with the same "Open WhatsApp" button
    And it has no "Try again" button
    When instead making it failed because of the lesson, such as a subject we do not make quizzes for
    Then the page says so and points me to /quiz on WhatsApp for another lesson, with no "Try again"
    # capped: meta.page_remakes >= 2, the /quiz door as for a lesson cause (bd-kjpdq1). Lesson causes (subject_not_allowed, transcript too short, ...) keep
    # qfix_offers_cq_failed_subject / qfix_offers_cq_failed and the /quiz door.

  @T115 @e2e @quiz @web @config-gated @P2
  Scenario: A quiz whose children's code has closed is shown as closed, with its questions and PDF kept
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given I made a quiz in the page and its children's code has since been switched off or has expired
    When I open the page
    Then it says the quiz is now closed to children and its questions are below
    And I can still read the questions and download the PDF
    But there is no Copy, no "Send it to your class on WhatsApp" and no "Try it as a student"
    And it tells me to send /quiz to make a new quiz
    And opening the old "Try it as a student" link answers "not found"
    # stateOf ready + quiz_share_codes.active false or expires_at past -> closed: true; /cq/:t/try 404s when closed.
    # A failed read of the code counts as open, as before.

  @T116 @e2e @quiz @web @config-gated @P3
  Scenario: An Urdu quiz on an English page reads in Nastaliq, and each answer row is one large tap target
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given my page is in English and the quiz I made is in Urdu
    When I open the quiz's questions, or its edit form
    Then the class message and the questions are marked as Urdu and shown in Nastaliq
    And in the edit form each answer's whole row selects it, at least 48 pixels tall
    And a long answer's field grows to show all of its words
    # report-quiz-page renderQuizBlock: lang="ur" on .qmsg and details.qq when the quiz is ur and the page is not;
    # label.qeopt wraps the radio; textarea.qopttext auto-height.

  # ── The same block on the teacher's coaching report screen in the portal / app (ADDED 2026-11-28, bd-kcv8s5) ──
  # Behind app_settings quiz_portal_report_block (off) and the report page switch. Executed with the portal route, the
  # bot route and the offer service wired together in tests/qfix-offers/report-portal-block.test.js.
  @T117 @e2e @quiz @web @config-gated @wip @draft @P1
  Scenario: One quiz per lesson, whether I make it on my report screen or answer the WhatsApp offer
    Given the quiz block is on and my lesson has a ready report and no quiz yet
    When I tap "Make a quiz" on my report screen
    Then the quiz is made with no WhatsApp message, and the screen shows each step
    And when the WhatsApp offer for the same lesson comes due, no second quiz is made
    # report-page-quiz freshForPortal: no row + quizEligibleSession -> held on the portal surface only; the make is
    # the accepted page offer job; a second offer job meets the claim (23505) and makes nothing.
    # The tap's 303 carries ?tap=<ms>: for a minute the portal reads held / none as making and polls, so the screen shows
    # "Making your quiz…" before the job writes its row (QF-PB1).
    # Page mode (bd-qdhadt, A204): the screen's card is drawn before the quiz's state is known, so it says
    # "Quiz this lesson" / «اس سبق کا کوئز», never "Make a quiz" or «کوئز بنائیں»; its tap opens the quiz page, which shows the real state.

  # ── The child's web quiz (/q/<code>, wq.js) ───────────────────────────────────────────────────────────────────────

  @T596 @e2e @quiz @config-gated @wip @draft @P1
  Scenario: An old quiz link, with the redirect on, opens the web quiz with one button and starts nothing in chat
    Given a class quiz link minted before the web quiz was switched on, and app_settings "web_quiz_old_link_redirect" is true for this environment
    And the child's phone has no quiz running in chat
    When the child sends the link's "QUIZ-<code>" text
    Then exactly one message arrives: the greeting naming the teacher and the topic in the quiz's language, and a button reading "Start quiz" (or "کوئز شروع کریں")
    And no join screen, name question or question 1 follows in chat
    When the child taps the button
    Then the web quiz page for that code opens inside WhatsApp and asks who is playing, as a new web link would
    And after the child finishes, the teacher's class report lists them exactly as it lists a chat result
    # video-quiz-share beginFromCode -> web-quiz-old-link tryRedirect: the flag (fail closed), the teacher's web
    # quiz being on (web-quiz-link webQuizOn), no running chat quiz (video-quiz getActiveState) and an accepted
    # cta_url send; any gate failing runs today's chat join. The teacher's own link opens the signed preview (?p=).
    # Proven in bot/tests/quiz/old-link-redirect.test.js through the real text handler. @wip.

  # @T988 was @T1175 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T988 @web @quiz @config-gated @wip @draft @P2
  Scenario: The class table opens at once from the card, and tells the child how they moved since last time
    Given app_settings "web_quiz_class_doors" is true
    And a class child's folded card or results show "See my class"
    When the phone is idle on that screen, on a line that is not saveData or 2g (a 3g reading is warmed)
    Then the class table is asked for once, kept for 60 seconds, and the tap opens it from that answer without a second ask
    And a failed or older answer is never shown: the tap asks again, as today
    And the child's place on that table is kept on the phone, a number per quiz and child, never a name
    And with the adventure look on, the next visit shows one line over the table: moved up, the same place, or a lower place because more friends played
    And the Urdu lines use Urdu digits and words that are the same for every child
    But with web_quiz_class_doors off nothing is asked early and nothing is kept
    And a class table that is not there (a friend's challenge code, the shared watch quiz) says "This table opens for a class quiz" with Home for a child on the page or Play for a visitor, never "no internet" and a retry
    And on an English quiz's table or league shown in Urdu, the class label is in Urdu words and digits, the league's Play stays on screen at the bottom, and every chip and fold row is at least 48 px
    # wq.js warmBoard/boardGet/moveLine; T.movedUp/movedNow/samePlace. unit: dashboard/tests/web-quiz-class-doors.service.test.js. @wip.

  @T195 @api @quiz @web @P1
  Scenario: The things a child counts or matches on my web quiz are colour pictures
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given my quiz asks "How many apples are in the picture?" with a drawing of 12 apples
    When a child plays it on the web page
    Then the apples are drawn as colour pictures a child can count on a small phone
    And the same question sent on WhatsApp keeps the picture it has today
    And a row the question coloured on purpose ("the red row and the blue row") keeps its colour
    # web-quiz-figure draw() withColour -> vendor pictogram withPainter + pictures/color_glyphs.json (Fluent Emoji Flat, MIT). Unit: bot/tests/quiz/web-quiz/web-quiz-pictures.test.js. @wip.

  @T196 @api @quiz @web @P1
  Scenario: A picture question whose options are emoji shows big picture tiles on my web quiz
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given my quiz asks "Look at the pictures. Which one is a LEAF?" with the options 🌸 🍃 🌰 🥕
    When a child plays it on the web page, in English or in Urdu
    Then each option is a large colour picture tile, with no word under it that gives the answer away
    And options that are signs such as "=", "<" and ">" stay as they are
    # web-quiz.service questionPayload (pictures.emojiNoun -> pic {kind:pictogram, unnamed}). Unit: bot/tests/quiz/web-quiz/web-quiz-pictures.test.js. @wip.

  @T197 @api @quiz @web @P1
  Scenario: A question with picture options does not show the options twice on my web quiz
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given my video quiz has a question whose two options are pictures
    And on WhatsApp the child also gets one collage of both pictures with their words written in
    When a child plays it on the web page
    Then the child sees the two picture options once, as the answer tiles, and no collage above them
    And a question that has its own picture to compare with ("Which picture goes with this one?") still shows that picture
    # web-quiz.service questionImageOf (grid never the question picture when option_images exist). Unit: bot/tests/quiz/web-quiz/web-quiz-pictures.test.js. @wip.

  @T198 @api @quiz @web @P2
  Scenario: Pictures on my web quiz are big enough on a small phone
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given my quiz has a one-bar fraction picture and a picture question with three options
    When a child plays it on a phone 360 pixels wide
    Then the fraction bar is drawn tall enough to count its parts
    And the third picture option sits in the middle of its row, with no empty space beside it
    And the button that makes a picture bigger is a small icon at the side of the picture, never covering it
    # web-quiz-figure forPage (fraction_bar barHeight); wq.js figureHtml zoom icon, wq.css .wq-pgrid odd tile. Unit: web-quiz-pictures.test.js, dashboard/tests/web-quiz-page-pictures.service.test.js. @wip.

  @T228 @api @quiz @web @P1
  Scenario: Picture options that look almost the same are shown close up on my web quiz
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given my video quiz asks "Which picture goes with this one?" with three pictures of the same grey bin
    And the bins differ only in what is piled on top: glass, food scraps, plastic bags
    When a child plays it on a phone 360 pixels wide
    Then each picture option shows only the part where the pictures differ, filling its tile
    And pictures that differ as wholes, and a question about size or how many, are shown whole
    # web-quiz-picture-zoom differenceBox/zoomFor/crop; web-quiz.service questionPayload (&z=1) + media(z); wq.js picHtml img.wq-z. Unit: bot/tests/quiz/web-quiz/web-quiz-picture-zoom.test.js, dashboard/tests/web-quiz-page-pictures.service.test.js. @wip.

  @T199 @api @quiz @web @P2
  Scenario: Pictures on my web quiz wear my organisation's colours
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given my organisation's web quiz is set to its own brand colours
    When a child plays a question with a drawn picture, such as a fraction bar or a clock
    Then the picture's main colour and its lines use the brand's colours, and the marks for right and not yet keep their usual colours
    # wq.css .wq-svg svg (--amber/--amber-soft/--navy -> --brand/--brand-l/--brand-ink, !important over the inline palette). Unit: dashboard/tests/web-quiz-page-figure-theme.service.test.js. @wip.

  @T201 @api @quiz @web @P2
  Scenario: Graphs and place-value blocks on my web quiz are big enough for a child to read on a phone
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a quiz question with a drawn graph or a place-value mat of hundreds, tens and ones blocks
    When a child plays it on the web page on a phone
    Then the graph's numbers and labels are big enough to read without zooming
    And the place-value blocks are stacked so the tens rods are wide enough to count
    And the WhatsApp picture and the lesson plan drawing stay as they were
    # web-quiz-figure forPage (graph width 380; base_ten blocks stack:true, vendor SYNC.md 3.32), draw() falls back to the stored spec. Unit: bot/tests/quiz/web-quiz/web-quiz-figure-phone.test.js. @wip.

  @T202 @api @quiz @web @P1
  Scenario: A matching question on my web quiz lets the child join each pair
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a quiz question that asks the child to match animals to their sounds, written for WhatsApp with answers like "A-1, B-2, C-3"
    When a child plays it on the web page
    Then the child sees each animal's picture with its letter and taps it, then taps its sound
    And the child is marked right only when every pair is joined correctly
    And the WhatsApp quiz still asks it with the lettered picture and the coded answers
    # web-quiz-figure matchItem (decodes the coded options + key from media.figure match); web-quiz-items webOf fallback (E2 + grader); figureFor null for it; wq.js left tile picture. Unit: bot/tests/quiz/web-quiz/web-quiz-match-codes.test.js, dashboard/tests/web-quiz-page-match-pictures.service.test.js. @wip.

  @T240 @api @quiz @web @P2
  Scenario: English words inside my Urdu web quiz keep normal spacing
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given an Urdu quiz whose "more videos" list has an English lesson title like "Life Cycle of a Hen"
    When a child opens the list, or types their name in English letters in the Urdu name box
    Then the English words sit at their usual distance apart, with no wide gaps between them
    And the Urdu words around them keep the wider Urdu spacing
    And a class label like "3-B" inside an Urdu line never shows as "B-3"
    # wq.js render() latinRuns (Urdu pages: a run of 2+ Latin words -> span.wq-lat lang=en) + latinBox (name box lang=en while Latin); wq.css html[lang=ur] .wq-lat / .wq-input[lang=en] sans + word-spacing normal; a digit+Latin atom (3-B) is marked too and .wq-lat is isolated ltr. Unit: dashboard/tests/web-quiz-urdu-latin.service.test.js. @wip.

  @T241 @api @quiz @web @wip @draft @P2
  Scenario: Numbers on my Urdu web quiz are written one way, as on the class register
    Given an Urdu quiz for a class whose register lists roll numbers
    When a child types a roll number, and later sees question counters and the score
    Then the roll number keys, the typed number and every count and score use the digits 0-9, as the register does
    # wq.js digitsFor() returns 0-9 on every page (it was the only screen with Urdu digits). Unit: dashboard/tests/web-quiz-roll.service.test.js. @wip.

  @T242 @api @quiz @web @P1
  Scenario: My Urdu web quiz names a child the same way on every screen
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given an Urdu quiz for a class whose list has the child's name in Urdu as well as in English letters
    When the child confirms who they are, finishes, and opens the class league
    Then "Are you...?", the scorecard, the league and a friend's challenge all show the Urdu spelling from the list
    And an English quiz still shows the name in English letters
    # web-quiz.service shownNames (Roster.displayName: student_name_urdu on an Urdu quiz) on the session child (start + resume), E5 card, E6 rows, challengeOf. Unit: bot/tests/quiz/web-quiz/web-quiz-urdu-name.test.js. @wip.

  # @T990 was @T108 (duplicate of @T108 (line 1860 keeps it)); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T990 @api @quiz @web @P1
  Scenario: A child plays picture, listen, order and match questions on the web
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a web quiz whose questions carry web items
    When the page loads the quiz
    Then each question shows its type, its own options (pictures with spoken names where it has them) and what the voice reads
    And the source of a question is named by its time or lesson section, never by the classroom words
    When the child puts the steps of an order question in the right order
    Then the answer is right only in that order, and the review shows the order
    # web-quiz.service questionPayload (WebItems.webPayload), recordAnswers (WebItems.isCorrect), finishSession (keyFor). @wip.

  @T178 @api @quiz @web @P2
  Scenario: Jugnu comes alive only at the moments that matter, so a child's data goes on the quiz
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a web quiz open on a child's phone
    When the landing hello, the child's first right answer or the results celebration appears
    Then Jugnu's still pose shows at once and a short looping animation of that pose takes over about a second later
    And every other screen with Jugnu (whose turn, other answers, see you tomorrow) shows only the still pose
    And no animation starts before the page has loaded, so the first question never waits or shares the line with one
    And a pose plays the same animation all day, so a second quiz on the same phone downloads no new animation
    When the phone asks for reduced motion, saves data or is on 3G or slower
    Then Jugnu stays as the still pose and no animation is downloaded
    When the phone is an iPhone (no light video format for it)
    Then only the results celebration is animated
    When the page is hidden or the in-app browser is closed
    Then the animation stops with the sounds, and it starts again when the child comes back
    # wq.js mascot block (jugImg loop flag, jugPick by day, jugSoon, JUG_WEBP_LOOPS); assets dashboard/public/wq/jugnu/<pose>_<k>.webm|.webp.
    # Unit: dashboard/tests/web-quiz-mascot.service.test.js, dashboard/tests/web-quiz-page-mascot-diet.service.test.js. @wip.

  # @T992 was @T202 (duplicate of @T202 (line 2034 keeps it)); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @T992 @api @quiz @web @P1
  Scenario: No Urdu line sits on another on any quiz screen
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a web quiz in Urdu with long questions, numbers, fractions and English words in its questions and reasons
    When the child plays it to the end on a small phone and on a large phone
    Then no line of Urdu touches the line above or below it, and no letter, badge or animal spills out of its button, chip or card
    And there is a clear space between words
    # wq.css html[lang=ur] rules (word-spacing on body and buttons, line-heights, emoji/icon line boxes, feedback width).
    # Unit: dashboard/tests/web-quiz-urdu-font.service.test.js; screen-by-screen measure in the PR. @wip.

  @T161 @api @quiz @web @P2
  Scenario: A tap anywhere on the lesson video starts it, and a video with no poster is not a dark box
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a web quiz with a lesson video
    When the child sees the video screen
    Then the video box shows Jugnu and a big play button when the video has no poster, or the poster when it has one
    When the child taps anywhere on the box
    Then the video starts, the cover goes away and the video's own controls take over
    # wq.js video() .wq-vcover. Unit: dashboard/tests/web-quiz-page-video.service.test.js. @wip.

  @T190 @api @quiz @web @P1
  Scenario: The phone's Back button inside WhatsApp's browser never throws a child out of the quiz by accident
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a child is playing the web quiz in WhatsApp's in-app browser
    When the child presses Back on a side screen (who is playing, the share screen, the league table, history, today)
    Then the page goes back to the screen the child came from
    When the child presses Back on a question
    Then the page stays, says the answers are saved, and a second Back leaves
    And on the landing, the results and the scorecard Back leaves the page as before
    # wq.js navArm/navBack (one history entry, added on a tap). Unit: dashboard/tests/web-quiz-page-inapp.service.test.js. @wip.

  @T191 @api @quiz @web @P1
  Scenario: Sharing the scorecard to the class group keeps classmates in the teacher's report
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a child has finished the web quiz and sees the scorecard in a browser with no share menu
    When the child taps "Share to class group"
    Then WhatsApp opens with the score line and the CLASS link, in the same view
    When the child taps "Challenge a friend"
    Then WhatsApp opens with the child's own challenge link, and "Copy the message" is there if WhatsApp does not open
    # wq.js card() classUrl vs chalUrl. Unit: dashboard/tests/web-quiz-page-inapp.service.test.js. @wip.

  @T192 @api @quiz @web @P2
  Scenario: A reload in the middle of the lesson video carries on where it was
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a child is watching the lesson video on the web quiz
    When the page reloads (or the child comes back to the link)
    Then "Continue" takes the child back to the video at the point it reached, with no name to pick again
    And a video the child skipped or finished does not come back; the questions do
    # wq.js video() S.vt/S.vdone + resume(). Unit: dashboard/tests/web-quiz-page-inapp.service.test.js. @wip.

  @T193 @api @quiz @web @P1
  Scenario: After the quiz, a child watches another lesson video and takes its quiz without leaving the page
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a child has finished a web quiz whose class has a grade
    When the child taps "Watch another video" on the results, the scorecard or the "today" screen
    Then the page lists up to 8 lessons of the class's grade, the quiz's subject first, each with its title, minutes and size, a poster or a subject picture, and "Done" on lessons the child already finished
    When the child picks a lesson
    Then the same view opens that lesson's quiz, plays its video first and then its questions, as the same child with no name to pick
    And the score joins the child's history
    And Back on the list returns to the scorecard
    # web-quiz-videos.js list/start (E11/E12), wq.js moreVideos/pickVideo/handover. @wip.
    # Unit: bot/tests/quiz/web-quiz/web-quiz-videos.test.js, dashboard/tests/web-quiz-page-more.service.test.js.

  # Web lane: web-quiz-child-page @WQ052 (teacher.cjs) and @WQ047 (identity.cjs). Driven by .claude/qa/web/features/web-quiz-child-page.cjs.
  @T211 @api @quiz @web @P2
  Scenario: A child's practice round never shows a score the class league does not keep
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a child already finished my quiz once
    When the child plays it again, on this phone or another, and finishes
    Then the child's card says it is a practice round and shows the first score, which is the one my report and the league keep
    And sharing the card shares the first score
    # ADDED 2026-10-05: web-quiz.service finishSession card.practice + card.kept; wq.js card(). Unit: web-quiz-roster.test.js, dashboard/tests/web-quiz-practice-card.service.test.js. @wip.

  # ── Training on the web, opened from WhatsApp (/t/<token>) ────────────────────────────────────────────────────────

  @T248 @e2e @web @config-gated @P1
  Scenario: With web training on for me, Training opens the portal's training pages inside WhatsApp
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given app_settings "web_training_enabled" is true and "web_training_teachers" lists me or is "all"
    When I open Teacher Training from the menu or with /training
    Then I get the "training_open_v1" template in my language, with an "Open training" button, instead of the Flow
    When I tap "Open training"
    Then the portal's training page opens signed in as me, with no navigation to any other part of the portal
    And any other portal page I reach sends me back to training
    And the link works for 24 hours, and only as a way into training: my coaching, lesson plans, classes and school stay closed to it
    # training-entry.service -> training-web-link -> portal-web-link (app_settings switch, template send) + portal-link-token (24 h, own key).
    # Portal: dashboard/routes/portal-link.routes.js (/t/:token, portalLinkScope); PortalLayout link-only mode.
    # Unit: tests/training/web-training-link.test.js, tests/training/web-training-portal-link.test.js,
    # portal PortalLayout.trainingLink.test.tsx. Log: web_link.open (area, ua, x-requested-with, iab). @wip.

  @T250 @e2e @web @negative @P2
  Scenario: An expired or altered training link starts nothing and tells me how to get a new one
    # Verified on web (2026-12-11, run 20261211-102357-training-portal, commit a25a873) — promoted by promote-auto
    Given a training link older than 24 hours, or one that was altered
    When I open it
    Then no portal session is started
    And the page says, in English and Urdu, that the link has expired and to open Training again in WhatsApp
    And when my session from a link runs out mid-way, I land on that same page, never on a password login

  # ── The class tab: the "same child?" queue and the class round ────────────────────────────────────────────────────

  @T938 @e2e @quiz @config-gated @wip @draft @P2
  Scenario: A tap in my "same child?" queue answers from my kept queue, without working the queue out again
    Given web_quiz_hub and web_quiz_identity_canon are on and two pairs are in my queue
    When I tap "No" on one pair
    Then that pair is gone from my queue at once and my next tap answers just as fast
    And "Same child" takes every pair of that chat child out of my queue
    And "Undo" puts the pair back in my queue at once
    But a pair that changed meanwhile and is refused clears my kept queue, and it is worked out afresh on my next visit
    # web-quiz-join-queue.js removeFromQueue/restoreToQueue; unit: teacher-join-queue-cache-filter.test.js

  @T940 @e2e @quiz @config-gated @wip @draft @P2
  Scenario: While my "same child?" tab is open, my kept queue stays ready for my next tap, for up to an hour
    Given web_quiz_hub and web_quiz_identity_canon are on and my queue has been worked out
    When I keep reading the tab for more than ten minutes and then tap "Same child"
    Then my tap answers from my kept queue without working it out again
    But an hour after my queue was worked out, my next visit works it out afresh once
    # web-quiz-join-queue.js cachedCompute slide + QUEUE_MAX_AGE_S; unit: teacher-join-queue-cache-slide.test.js

  @T941 @e2e @quiz @config-gated @wip @draft @P2
  Scenario: My kept "same child?" queue waits half an hour for my tap, and a configured test teacher's taps never hold a tier
    Given web_quiz_hub and web_quiz_identity_canon are on and my queue has been worked out
    When I read the tab for 25 minutes without reloading it and then tap "Different"
    Then my tap answers from my kept queue without working it out again
    And the tier's teacher-accepted share counts only the taps of teachers not listed in web_quiz_fixture_rule
    But with web_quiz_fixture_rule absent or malformed every teacher's taps count, as before
    And the tier's result says how many of its taps came from the configured test teachers (excluded_n; unit: teacher-join-queue-excluded-count.test.js)
    # web-quiz-join-queue.js QUEUE_TTL_S + precisionByTier decider filter; unit: teacher-join-queue-decider-filter.test.js

  @T839 @e2e @quiz @config-gated @wip @draft @P1
  Scenario: A child called in the class round plays the tap games as themself, and the runs say so
    Given app_settings "web_quiz_class_round", "web_quiz_challenge_v2" and "web_quiz_challenge" are true
    And my class was drawn for this term's class round and I have started it on my phone
    When I hold "Hold to call the next child" and the child called taps their turn
    Then the child gets "Which is bigger?" (and "Missing number" when it is on), never the read-aloud
    And each run they play is stored as theirs by the Challenge's serve, with via "class_round", my class, and mode "class_round" for the first ten positions or "practice" after
    And their game screens carry no practice banner and say "Not sure? That's fine. Tap the arrow." under every item
    And once their round games are stored they are ticked "Done ✓" and their identity is confirmed by the class round
    # web-quiz-class-round.js entryOf/claimFor/gameStored; web-quiz-challenge.js round claim (cr); unit: class-round-challenge.test.js

  @T856 @e2e @quiz @config-gated @P2
  Scenario: A paused class round's card on my class tab says where it stopped
    # Verified on web (2026-12-11, run 20261211-112103-training-portal, commit 63a0180) — promoted by promote-auto
    Given app_settings "web_quiz_class_round" is true
    And my class's round is paused with 3 of its 9 positions played
    When I open my class tab
    Then the round card shows "3 of 9 played. Continue another day." above its one button, with no child's name
    And under it the card says 'To carry on, tap "Continue". The list stays as it is.' and "Until then, the children see nothing about the round."
    And its one button reads "Continue" and carries the round on in one tap, never "Start the round"
    And with the round not started, running, resumed or closed the card is exactly as before
    # web-quiz-class-round.js cardFor/pausedOf; class-round.page.js renderCard/pausedLine; unit: class-round-paused-card.test.js, class-round-paused-continue.test.js

  @T962 @e2e @quiz @config-gated @P2
  Scenario: My Urdu round list keeps each name whole, and a round turn is never counted, even across a restart
    # Verified on web (2026-12-11, run 20261211-113548-training-portal, commit badc7b4) — promoted by promote-auto
    Given app_settings "web_quiz_class_round" and "web_quiz_challenge_v2" are true
    And my class's round lists two children who share a first name, shown as "Bilal T." and "Bilal A."
    When I open the round in Urdu
    Then each name reads with its initial's full stop on its own side, and the count is in Urdu digits
    And a child's round turn that was served before the bot restarted and finished after it is stored as not counted
    And a child's own check that straddled the same restart is still its record
    # class-round.page.js renderRound (Urdu name isolate); web-quiz-challenge.js provenance + submit (the served row's mode); unit: class-round-paused-continue.test.js, challenge-counted-meta.test.js

  @T870 @e2e @quiz @config-gated @P1
  Scenario: A child's round game ends with the phone handed back, and a resumed turn shows the game played done
    # Verified on web (2026-12-11, run 20261211-113548-training-portal, commit badc7b4) — promoted by promote-auto
    Given app_settings "web_quiz_class_round", "web_quiz_challenge_v2" and "web_quiz_challenge" are true
    And I have opened the class round on my phone and called the next child
    When the child finishes or stops their first round game
    Then the end card has no sticker line and one button, "Thanks for playing! Hand the phone to your teacher."
    And that button opens my class round page again on this phone (the turn link never holds my report link), with no Home button on the card
    When I hand the phone back to the same child before their second game
    Then their trail shows the first game done, tapping it starts nothing, and the second game is next
    But a child's own check run outside the round still ends with "A sticker went into your Book." and Home
    # web-quiz-challenge.js roundPayload round_turn/round_back, menu done from the turn's stored games; wq-trail.js endCard;
    # unit: class-round-endcard.test.js, dashboard class-round-endcard-page.service.test.js
