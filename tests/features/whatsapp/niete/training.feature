@whatsapp @ict @profile:niete @feature:training @persona:teacher
Feature: NIETE (ICT) Teacher Training
  # What a TEACHER actually does in Teacher Training on WhatsApp. ICT region only, driven
  # from a linked WhatsApp Web session via Chrome MCP against the NIETE bot.
  #
  # STRUCTURE (2026-08-05): the happy path is ONE complete end-to-end flow scenario
  # (open → programme → level → module → quiz → pass → next unlocks) with every screen
  # asserted inline as a step — NOT split into a separate scenario per assertion. Only
  # genuinely-separate branches (different inputs, negative outcomes, other content types /
  # vendors / states) are their own scenarios. Internal-robustness checks that aren't a user
  # flow (concurrency/races, crafted-payload security, data-shape lints, fault injection,
  # format guards) live in unit/integration tests, not here.
  #
  # Teacher Training runs inside a native WhatsApp Flow. The click/snapshot mechanics live
  # in ../../../.claude/qa/engine/bin/whatsapp-interaction-map.md — steps stay in plain language.
  #
  # Tags: @flow (native Flow) · @quiz · @copy (exact wording) · @content-driven (answers
  # resolved LIVE) · @edge · @negative · @destructive (changes real progress) · @config-gated
  # · @wip @draft (code-grounded, not yet driven live). @P1/@P2/@P3 = priority.
  #
  # ─────────────────────── Handling non-determinism (READ FIRST) ───────────────────────
  # The quiz output is NON-DETERMINISTIC by design, so steps assert CONTRACTS, never fixed
  # content. Confirmed live 2026-08-05: retakes/other modules serve DIFFERENT questions and
  # the correct answer moves letters. What varies: which questions, how many, order, the
  # correct option's letter, the grand-quiz served set, progress counts, the "▶ Next up"
  # module, the certificate code.
  #  1. NEVER assert a fixed question/option-letter/exact-count/module-or-cert name. Assert
  #     the SHAPE/TEMPLATE ("<done>/<total> modules · <pct>%", "<n> questions … 100%").
  #  2. @content-driven "answer correctly" is resolved LIVE: read each question + options and
  #     pick the option whose TEXT matches the answer key (answer-keys.yaml training_quiz,
  #     substring) — never by position. A forced-wrong picks any option NOT matching the key.
  #  3. Identify levels/modules by ROLE/STATE ("in-progress level", "▶ Next-up module"), not
  #     by name; compare transitions against the OBSERVED pre-state.
  #  4. @copy pins exact wording of FIXED strings only (headings, buttons, templated lines).

  # ═════════════════════════════ POSITIVE — the complete flow ═════════════════════════════

  @e2e @flow @quiz @content-driven @P1 @T01
  Scenario: A teacher works through Teacher Training end to end — open, take a module check, pass, unlock the next
    Given the NIETE bot chat is open
    When I send "/training"
    Then the bot replies with the "Teacher Training" heading, the body "View your training progress and start your next level.", and an "Open" button
    When I tap "Open" (real MCP click — the native Flow won't open on a synthetic click)
    Then the Flow opens on "Choose a program" headed with my number and school, listing my enrolled programme in the shape "<name> · <levels> levels · <pct>% · <done>/<total> courses", with an "Open program" button
    When I open the "NIETE" programme
    Then the in-progress level is shown as "<done>/<total> courses · <pct>% done" and the later levels are 🔒 locked in order, each reading "Unlocks after Level <n> exam"
    When I open the in-progress level
    Then the level detail shows my module progress in the shape "<done>/<total> modules done · <pct>%"
    And the "Pick a module to watch" picker lists modules tagged "✓ Passed" / "▶ Next up" / "🔒 Locked", with exactly one "▶ Next up"
    And the grand quiz reads "🔒 Grand Quiz — Unlocks when all courses are complete." with a "🔒 Locked" button, and its exam caption states the real served size in the shape "<n> questions · <p>% required · 24h cooldown on fail" (not the whole bank)
    When I pick the "▶ Next up" module
    Then the Flow closes and the bot posts ONE module video card: "Watch the video, then tap 📝 Take quiz — passing it unlocks the next module.", the video link, then "Finished watching \"<module>\"?" — with "📝 Take quiz" and "⏸ Pause" buttons on that same message
    When I tap "📝 Take quiz"
    Then the bot serves Q1 as ONE message headed "Module check · Q1/<n>", opening with "Module check — \"<module>\"" and "<n> questions. You need 100% to unlock the next module — if you miss it you can retry straight away.", with an "Answer" button and the caption "100% required · tap an option"
    When I answer every served question with its correct option, resolved live (match the option TEXT to the answer key, never a fixed letter)
    Then each answer gets a ✅ reaction, and every question after Q1 is headed with the verdict on the one before it, in the shape "✅ Correct · Q<k>/<n>" (a wrong answer: "✗ Not correct · Q<k>/<n>") — no separate verdict message
    And the next module's card arrives as ONE message opening with "✅ *Correct*", then "Module check — passed" with a perfect score in the shape "<n>/<n> correct", then the next module's card and its "📝 Take quiz" / "⏸ Pause" buttons — and no "Loading the next module…" message
    And the module that was "▶ Next up" becomes "✓ Passed" and the following module becomes the new "▶ Next up"
    # UPDATED 2026-10-01 (bd-w2daa.8, fewer billed bubbles): module card + buttons, intro + Q1, verdict + next
    # question, and "passed" + next module card are each ONE message now; "Loading the next module…" is gone.
    # Same words, same order. Over a WhatsApp cap, each falls back to the old separate messages.
    # NIETE needs 100%. Verified live on PROD (2026-08-05) end-to-end (Auditory aids & Differentiated
    # reading materials driven 3/3 → next-up advanced); re-verified entry+Flow+ladder+level-detail on the
    # shared staging number 923222482222. Exam caption observed "20 questions" (prod) / "62 questions"
    # (staging 923222482222) for the same account — see the config-discrepancy note in _suite.md.

  @e2e @flow @copy @P1 @T02
  Scenario Outline: Teacher Training opens from any of its entry points
    Given the NIETE bot chat is open
    When I open training via "<entry>"
    Then the bot replies with the "Teacher Training" heading and an "Open" button
    Examples:
      | entry                            |
      | /training                        |
      | the /menu "Teacher Training" row |
      | /trainings                       |
      | show me training                |
      | open training                   |
      | training                         |
    # @copy. All six converge on the same card (menu row = same entry as the command). "training"
    # (no slash) DOES open it — unlike "menu". Verified live on PROD (2026-08-05).

  @e2e @certificates @copy @P2 @T03
  Scenario: A teacher with no certificates yet is pointed back to training
    Given the NIETE bot chat is open
    When I send "/certificates"
    Then the bot replies "You don't have any NIETE certifications yet." and tells me to complete a level and pass the grand quiz, and to type "/training"
    # @copy. Verified live on PROD & staging (2026-08-05).

  # ── other positive branches (separate because they need a different content type / state / vendor) ──

  @e2e @flow @P3 @T04
  Scenario: A PDF module arrives as a document
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I have opened a module whose content is a PDF, not a video
    Then the bot sends the module as a PDF document whose caption is the module card ("<course> — <i> of <N>", the module title, "Read the PDF, then tap …"), followed by its buttons — no separate caption message
    # content-delivery.service.js isPdfModule. @wip.

  @e2e @flow @quiz @destructive @P1 @T05
  Scenario: Finishing every module unlocks the level exam, and passing it certifies the level
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who has passed every module in a level
    When I open that level, start the now-unlocked grand quiz, and answer at least 80% correctly
    Then the bot sends the certificate PDF captioned with the congratulation and my certificate code — one message (plain text only when there is no PDF, or the PDF does not arrive)
    # loadGrandQuizState (unlocks once all modules done) + quiz-delivery grand-pass branch.
    # @destructive: certifies the level + unlocks the next. @wip — needs a fully-completed level.

  @e2e @certificates @destructive @P1 @T965
  Scenario: A NIETE level exam passed in the teacher app certifies the level, and /certificates lists it
    Given a teacher in a NIETE programme has just passed a level's exam in the teacher app
    When I send "/certificates"
    Then the bot lists that level under "NIETE Certifications" as "Level <n> · <level name>" with a certificate code
    # bd-r2uzg1.10: <n> is the number the certificate PDF prints (NIETE ladder 0-3, Skilled Practitioner = Level 2),
    # not order_index + 1; a partner programme (Beaconhouse, Oxbridge, I-SAPS) is listed by its name alone.
    # ADDED 2026-10-29 (bd-jtgjt8.1): the app's level-exam submit asks the bot's certify-level guard
    # (maybeIssueQuizScoreCertificate), which refused every chain vendor, so no NIETE L0-L3 exam passed in the
    # app was certified (158 passes by 125 teachers; none since 12 Oct). Unit test:
    # bot/tests/training/bd-jtgjt8-chain-level-exam-certifies.test.js. The pass happens in the portal, which this
    # lane does not drive, so the driver row is BLOCKED until a step seeds the pass through certify-level.

  @e2e @certificates @P2 @T06
  Scenario: Asking for a certificate by its code sends the PDF
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who holds a certificate
    When I send "/certificate <my certificate code>"
    Then the bot sends me that certificate as a PDF document
    # certificate-pdf.service.js (only my own certificates). @wip.

  @e2e @flow @quiz @P3 @T07
  Scenario: For a Beacon House programme the level exam is written answers, not multiple choice
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher in a Beacon House programme who has finished every module in a level
    When I start the level exam
    Then it asks open-ended questions I answer in my own words, marked out of 5
    And each answer's mark and feedback arrive in the same message as the next question (and, on the last answer, the result)
    # capstone-delivery.service.js (open-ended, model-scored, 70% to pass, no cooldown). @wip.

  @e2e @flow @P3 @T08
  Scenario: For an Oxbridge programme a level is certified from module scores, with no exam
    Given a teacher in an Oxbridge programme who has passed every module but the last with a best score of at least 70%
    When she opens the level
    Then the level detail offers no exam: no "Take exam" button and no line about a missing level exam
    And on passing the last module the bot sends the certificate PDF captioned with "Module check — passed", the congratulation "with 70%+ on each quiz" and a certificate code — no exam is ever shown
    # maybeIssueQuizScoreCertificate (QUIZ_CERT_PASS_PCT=0.7, vendor unlock_logic=all_modules, no capstone).
    # Verified live on PROD (2026-08-06): Oxbridge L17 (1 course · 7 modules SESSION#1-7 · no grand_quizzes).
    # Module bar is 70% ("10 questions. You need 70%…") vs NIETE 100%. Cert NIETE-20260805-YA5IU7 + PDF issued
    # off the final module pass — no exam step. See F-OXB-examcopy (post-completion still nudges "take the level exam").
    # UPDATED 2026-11-23 (bd-kbo9h0.11): 1a930fa24 (18 Sep, bd-60130) removed the "🎓 No level exam — finish all
    # sessions…" line: I-SAPS assesses per module, and narrating the missing exam read as breakage. An unfinished
    # no-exam level now shows a blank slot; a finished one "🏆 Level complete — you have finished every session."
    # with "✓ Complete". The step had kept the old line for two months; stale_text.py (engine 2.2.3) found it.

  @e2e @quiz @destructive @P1 @T26
  Scenario: For an I-SAPS programme passing the ninth module exam certifies the level
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher in the I-SAPS programme who has passed eight of the nine module exams
    And every session of the remaining module is passed
    When I take that module exam and pass it
    Then the bot sends the certificate PDF captioned "You have completed every module of Level 1: Novice." with my certificate code
    And the certificate reads "Level 1 (Basic Level) of Secondary School Teachers' Training"
    # UPDATED 2026-10-23 (bd-yef5iq): the level line is no longer a literal — it names the level certified
    # (Level 2: Intermediate prints "Level 2 (Intermediate Level) ..."). Level 2 is pinned by
    # tests/training/bd-yef5iq-isaps-level2-certificate.test.js; this run proves Level 1 kept its wording.
    # UPDATED 2026-10-01 (bd-vej4h): was "...whatever units are left". The certificate still waits on the
    # module exams ONLY, but a module exam now opens only after that module's sessions are passed, so
    # "units left" can no longer reach the exam. @wip — needs an I-SAPS level seeded 8/9 on the throwaway.

  @e2e @wip @draft @flow @P1 @T85
  Scenario: In I-SAPS, any module can be opened, but its sessions open one at a time
    Given the NIETE bot chat is open on a teacher in the I-SAPS programme with nothing completed
    When I open Module 5
    Then its first session is open and its second session is locked
    And Module 1's first session is open as well
    # bd-vej4h: module_unlock_logic = chain_per_course — one next-up session per module.

  @e2e @quiz @P1 @T86
  Scenario: An I-SAPS session's quick check needs 70% before the next session opens
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher in the I-SAPS programme partway through a module
    When I answer a 3-question quick check with 2 correct
    Then the bot says I did not clear the 70% bar and offers a retry
    And the next session stays locked until I pass
    # bd-vej4h: module_passing_pct = 70. On a 1-3 question check this means every answer correct.

  @e2e @quiz @P1 @T87
  Scenario: An I-SAPS module exam opens only once that module's sessions are passed
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher in the I-SAPS programme with 4 of 6 sessions of Module 1 passed
    When I open Module 1
    Then the module exam row says to finish 2 more sessions first, and cannot be started
    # bd-vej4h: buildModuleExamSlot closes the exam while unitsDone < unitsTotal.

  @e2e @quiz @destructive @P1 @T88
  Scenario: An I-SAPS module exam is 4 multiple-choice questions and 1 written answer, with two separate pass bars
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher in the I-SAPS programme with every session of Module 1 passed
    When I take the Module 1 exam and get 3 of the 4 multiple-choice questions right
    Then the bot says the multiple choice is cleared and my written answer is being graded
    And no written-answer mark or feedback is shown, and no certificate is issued
    # bd-vej4h: pass = MCQ >= 75% of those served AND CRQ >= 60%. Module 6 serves its 2 MCQs and needs both.
    # UPDATED 2026-10-01 (bd-hxm7a): while I-SAPS written-answer results are HELD, an exam with the MCQs
    # cleared is PENDING REVIEW (neither passed nor failed); fewer than 3 of 4 fails now and can be retaken.

  @e2e @quiz @P0 @T90
  Scenario: An I-SAPS written answer is graded but its mark is not shown while results are held
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher in the I-SAPS programme sitting a module exam
    When I type my written answer
    Then the bot says my written answer is being graded and will take some time
    And it shows no score and no feedback for it
    And the module exam cannot be started again while it is being graded
    # bd-hxm7a: graded against the I-SAPS rubric and stored; app_settings isaps_crq_results_released is the switch.

  @e2e @quiz @P2 @T89
  Scenario: A failed I-SAPS module exam can be retaken straight away
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a teacher in the I-SAPS programme has just failed the Module 1 exam
    When I open Module 1
    Then the module exam can be started again immediately, with a new random draw of questions
    # bd-vej4h: I-SAPS cooldown_hours = 0, and the exam cooldown now reads the vendor row (was a hardcoded 24h).

  @e2e @certificates @P2 @T27
  Scenario: An I-SAPS certificate on production carries no "not a real certificate" watermark
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a teacher in the I-SAPS programme has just been certified on production
    When the certificate PDF arrives
    Then it has no "NOT A REAL CERTIFICATE" watermark
    And a certificate issued on sandbox or staging still carries it
    # Updated at go-live (bd-vej4h, 2026-10-01): PILOT_WATERMARK_VENDORS is empty.

  # ═══════════════════════════════════ NEGATIVE ═══════════════════════════════════

  @e2e @flow @negative @known-issue @P2 @T09
  Scenario: A locked level is selectable but the server refuses to open it
    Given the NIETE bot chat is open and I have opened the "NIETE" programme
    When I select a locked level (e.g. Level 1) and tap "Open level"
    Then the "Open level" button turns on client-side (the Flow can't disable the row) but the bot replies "Pass Level 0's grand quiz first to unlock this level."
    # @known-issue: the real gate is server-side. Verified live on PROD (2026-08-05). Names the previous level.

  @e2e @flow @negative @known-issue @P2 @T10
  Scenario: A module further down the list can't be opened before the earlier ones
    Given the NIETE bot chat is open and I have opened a level with earlier modules unfinished
    When I pick a locked module lower down and try to open it
    Then the bot replies "Finish \"<the Next-up module>\" first — modules open one at a time."
    # @known-issue: locked rows stay tappable; the server enforces order. Verified live on PROD (2026-08-05).

  @e2e @flow @negative @P2 @T11
  Scenario: Tapping the locked exam link explains what to finish first
    Given the NIETE bot chat is open and the level still has modules to finish
    When I tap the "🔒 Locked" exam link in the level detail
    Then the bot replies "Finish every module in this level first — the exam unlocks once all 9 courses are complete."
    # Verified live on PROD (2026-08-05). Distinct wording from the locked-card caption in the main flow.

  @e2e @quiz @negative @content-driven @P2 @T12
  Scenario: Getting one question wrong fails the module check (NIETE needs 100%) and offers a retry
    Given the NIETE bot chat is open and I am taking a NIETE module check
    When I answer exactly one question with a deliberately-wrong option (not matching the key) and the rest correctly
    Then the bot replies in ONE message, opening with the verdict on my last answer: "Module check — not quite" with my score in the shape "<got>/<total> (<pct>%)", that I need 100% to move on, and "Ready to try the module check again?" — with "🔄 Try again" and "⏸ Pause" buttons on that same message
    # @content-driven. Verified live on PROD (2026-08-05): "Module check — not quite. You got 2/3 (67%).
    # You need 100% to move on…" All questions are asked FIRST, then graded. module_passing_pct=100 for
    # NIETE (TALEEMABAD); other partners 70%. Assert the shape, not "2/3".

  @e2e @certificates @negative @copy @P3 @T13
  Scenario: Asking for a certificate that isn't mine says it can't be found
    Given the NIETE bot chat is open
    When I send "/certificate NIETE-L0-20260101-ZZZZ"
    Then the bot replies "I could not find a certificate with the code" and points me to "/certificates"
    # Verified live on PROD (2026-08-05). Owner-scoped: not-yours and not-exist both → not found. Code must
    # be well-formed (CERT_CODE_RE), else it falls through to the list (see edge below).

  @e2e @certificates @negative @P3 @T14
  Scenario: A /certificate with a junk code just shows my certificates list
    Given the NIETE bot chat is open
    When I send "/certificate not-a-code"
    Then the bot shows my certificates list, or the no-certificates nudge
    # Verified live on PROD (2026-08-05): a junk argument is ignored → list/nudge mode.

  @e2e @edge @negative @P3 @T15 @obsolete
  Scenario: "/teacher training" (two words) is not a training command
    Given the NIETE bot chat is open
    When I send "/teacher training"
    Then the bot treats it as a normal question, not the Teacher Training Flow
    # Verified live on PROD (2026-08-05): AI reply, no card — the two-word phrase isn't a trigger.
    # OBSOLETE 2026-10-27 (bd-1r3k2h): since bd-xw56ed the intent classifier is offered her live menu rows and
    # opens the one she names (text-message.handler menu_match.row, door 'intent'); "/teacher training" is
    # classified as the Teacher Training row and the Flow opens — by design, on every mock run (bot.log:
    # "Intent detected" → "menu_match.row" → "Sent teacher-training flow"). Proposed for deletion — not deleted.

  @e2e @quiz @negative @destructive @P3 @T16
  Scenario: Failing the level exam starts a wait before I can retry
    Given the NIETE bot chat is open and I have just failed a level's grand quiz
    When I try to start the grand quiz again
    Then the bot tells me to try again in a few hours

  @e2e @flow @edge @P3 @T18
  Scenario: /training works even in the middle of something else
    Given the NIETE bot chat is open and I am part-way through another feature
    When I send "/training"
    Then the Teacher Training card is sent without my having to cancel first
    # Single, stateless entry point. Verified live on PROD (2026-08-05): opened from a pending register Welcome card.

  @e2e @quiz @edge @copy @P3 @T19
  Scenario: Pausing a module check saves my place
    Given the NIETE bot chat is open and a module check is offering "🔄 Try again" and "⏸ Pause"
    When I tap "⏸ Pause"
    Then the bot replies "⏸ Paused. Send /training when you want to pick up where you left off."
    # @copy. Verified live on PROD (2026-08-05).

  @e2e @quiz @edge @content-driven @P3 @T20
  Scenario: A module retake serves a fresh set of questions
    Given the NIETE bot chat is open and I have just missed a module check
    When I tap "🔄 Try again"
    Then the check restarts from Q1 and may serve different questions, in a different order, with the correct answer on a different letter
    # Verified live on PROD (2026-08-05): retry served different Q1-Q3, reshuffled. Assert the CONTRACT (restarts at Q1/<n>, still 100% to pass).

  @e2e @flow @quiz @P3 @T21
  Scenario: A half-finished module quiz picks up where I left off
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I started a module check and answered some questions
    When I re-open the module and tap "Take quiz" again
    Then the quiz continues at the next unanswered question, not from the beginning
    # quiz-delivery startTrainingQuiz resumes the same attempt. @wip.

  @e2e @flow @copy @P3 @T22
  Scenario: A module's button is named after what tapping it does
    Given the NIETE bot chat is open and I have opened a module
    Then a module with a quiz shows "Take quiz", a video module shows "Next video", and a PDF module shows "Next module"
    # @copy. The button label follows the content type. @wip.

  @e2e @quiz @edge @P3 @T23
  Scenario: A very long answer option is shown in full, not cut off
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open and a module question has an option longer than about 70 characters
    Then that option is written out as a lettered line and can still be chosen
    # sendQuestion long-option handling (OPTION_DESC_MAX=72). @wip.

  # ── the quiz written from a lesson PLAN (lp_v8) — PLAN_R8 §3.4/§3.5 ──────────────────────
  # A quiz made from the lesson plan a teacher was served (the 15:00 offer) has no coaching
  # recording behind it. It must still live in the ONE /quiz list, and its class report must
  # still carry the objectives to reteach. Needs an lp_v8 quiz on the driver number first
  # (answer "Make the quiz" on the afternoon offer, or seed one on sandbox). @wip until lane E
  # drives it.

  @e2e @quiz @P2 @T24
  Scenario: A quiz made from my lesson plan is listed in /quiz among my coaching lessons
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and a quiz was made from a lesson plan I was served on an earlier day
    And I also have a recorded coaching lesson
    When I send "/quiz"
    Then the list shows the lesson-plan quiz as a row "<date> · <subject>" with "From lesson plan · <topic> · <status>" beneath it
    And the rows are ordered newest lesson first, the lesson-plan quiz dated by the day it was planned for
    And the recorded coaching lesson is still in the list
    When I tap the lesson-plan quiz's row
    Then I am offered "Resend the link", the report, and a way back — and nothing offers to make the quiz again
    # transcript-quiz-list.service lessonItems + handleLpPick (row id tq_pick_lp_<quizId>); the /quiz Flow
    # lists it too (key lp_<quizId>) with Generate report / Resend link on its LESSON screen. @wip.

  @e2e @quiz @P1 @T63
  Scenario Outline: However I type "quiz", it opens my quiz menu
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I have a recorded coaching lesson or a lesson plan from the last 30 days
    When I send "<text>"
    Then my /quiz menu opens — the list of my lessons — and no chat answer about quizzes comes instead
    Examples:
      | text         |
      | quiz         |
      | Quiz?        |
      | quiz/        |
      | / quiz       |
      | quize        |
      | my quizzes   |
      | send me quiz |
      | mera quiz    |
      | کوئز         |
      | کویز         |
    # quiz-menu-request isQuizMenuRequest → the text handler's /quiz door → quiz-menu-entry openQuizMenu.
    # Production, 14 days to 24 Sep 2026: 54 of 351 such texts reached general AI chat instead. @wip.

  @e2e @quiz @P1 @T64
  Scenario: /quiz lists the lesson plans I took, says where each lesson came from, and makes nothing until I tap
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I took a Grade 1-5 lesson plan today and have a recorded coaching lesson
    And no quiz has been made from either
    When I send "quiz"
    Then my lessons are listed newest first, the lesson plan and the recording together
    And the lesson plan's row says "From lesson plan" and the recording's row says "From transcript"
    And no quiz is made by opening the list
    When I tap the lesson plan's row
    Then the bot asks which language the quiz should be in, or — for an Urdu or Islamiyat lesson — says it is making the quiz now
    And the quiz arrives with the PDF and the message to forward to the class
    When I send "/quiz" again
    Then that lesson plan is listed once, as its quiz with its status — never a second time as a lesson to make
    # lp-v8-lesson-provider list/start; row id tq_pick_lsn_lp_v8_<delivery id>, Flow key lsn_lp_v8_<delivery id>.
    # Only lessons whose served version has a slide script are listed (niete_lp_asset_sources). In Urdu the
    # labels read «سبق کے منصوبے سے» and «کلاس کی ریکارڈنگ سے». @wip.

  # ── a recording whose quiz is held for its subject (bd-37q6ye) ───────────────────────────
  # The offer skips a recording's quiz when its subject is not cleared for quizzes yet (Islamiat,
  # until the religious review clears it). Before the fix /quiz listed it as "no quiz yet" and a
  # tap re-made it with no subject check: 7 such quizzes reached children (6 Islamiat). Needs a
  # recorded Islamiat lesson on the driver number whose quiz the offer skipped. @wip until seeded.

  # @T966 was @T1182 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @wip @draft @P1 @T966
  Scenario: A recording held for its subject is listed as under review and tapping it makes no quiz
    Given the NIETE bot chat is open and I recorded an Islamiat lesson whose quiz was held back because the subject is still under review
    When I send "/quiz"
    Then that recording's row says "Under review", not that it has no quiz yet
    When I tap that recording's row
    Then the bot says quizzes for this subject are still being reviewed, so it can't make one from this recording yet, and to send /quiz for my other lessons
    And no quiz is made and nothing is sent to the class
    # transcript-quiz-list quizState 'held' (tqRowHeld) + handleListPick → tqRecordingHeld; claimForGeneration
    # refuses a held quiz on every door. Urdu: «زیرِ نظرثانی». A recording skipped for any other reason
    # (too short) is still offered to make, as before. tests/quiz/transcript-quiz-subject-held.test.js. @wip.

  # @T967 was @T1183 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @flow @wip @draft @P1 @T967
  Scenario: In the /quiz Flow a recording held for its subject offers nothing to make
    Given the NIETE bot chat is open and I recorded an Islamiat lesson whose quiz was held back because the subject is still under review
    When I open that lesson in the /quiz Flow
    Then its status reads "Under review" and there is no button to make the quiz in any language
    And the Flow closes telling me quizzes for this subject are still being reviewed and my other lessons are ready to quiz
    And no quiz is made
    # transcript-quiz-flow-endpoint actionsFor({state:'held'}) → [], flowStatus → tqFlowStatusHeld, DONE copy
    # tqFlowDoneHeldHead/Body; startTranscriptLesson via 'flow' returns outcome 'held'. @wip.

  # @T968 given 2026-11-27, bd-q8wt5e.6.4 (it had no id tag).
  @e2e @quiz @wip @draft @config-gated @P1 @T968
  Scenario: /quiz lists a lesson plan I read in the teacher app
    Given the NIETE bot chat is open on a teacher who read a Grade 1-5 lesson plan in the teacher app this week and never received it on WhatsApp
    When I send "quiz"
    Then that lesson plan is listed with "From lesson plan", like one delivered on WhatsApp
    When I tap its row
    Then its quiz is made exactly as for a delivered lesson plan
    # lp-v8-lesson-provider reads lp-app-opens.store (every app open, viewer or hand-off to another app; the
    # version served at the open — the same rule as the 15:00 offer); the row id carries the open's id. No switch
    # (bd-2wgr3d.22.1): the app link is the only on/off.

  @e2e @quiz @P1 @T65
  Scenario: Tapping the same lesson plan twice makes one quiz
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and /quiz lists a lesson plan with no quiz yet
    When I tap that lesson plan's row twice in quick succession
    Then exactly one quiz is made and one "making it now" arrives
    And the afternoon quiz offer never makes a second quiz for that lesson
    # lp-lesson-claim: a Redis SET NX per (teacher, lesson) around read → insert → re-read; the re-read keeps
    # the oldest row when Redis fails open. The 15:00 offer goes through the same claim. @wip.

  @e2e @quiz @P1 @T66
  Scenario: A lesson plan another teacher already made into a quiz comes back quickly, with my own name and link
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given another teacher on the same version of a lesson plan has already been sent its quiz
    And the NIETE bot chat is open and /quiz lists that lesson plan with no quiz yet
    When I tap that lesson plan's row
    Then the quiz arrives with the PDF and the message to forward to the class
    And the PDF and the forward message carry my name and my lesson date, and the link is a new one of my own
    And the questions are the same questions the other teacher's class was sent
    # lp-quiz-cache: key = (source, lesson id, version stamp, content hash, language); donor = the newest SENT quiz
    # of that key with every check passed, not itself a copy. quiz_funnel.generated carries cached:true and
    # donor_quiz_id; meta.cache_donor on the row. Pictures re-hosted under this quiz. QUIZ_LP_CACHE=off = author. @wip.

  @e2e @quiz @negative @P2 @T67
  Scenario: Past today's quiz limit I am told plainly and can make it tomorrow
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I have already had the day's limit of quizzes made today
    When I ask for one more quiz from /quiz
    Then the bot says today's limit for new quizzes is reached and that it can be made tomorrow from /quiz
    And no quiz is sent
    # quiz-daily-cap: QUIZ_DAILY_CAP (default 10) per teacher per PKT day, both streams, counted in the generate
    # step before any model call; failed / daily_cap; copy tqDailyCap. Needs Redis; off/0 = no cap. @wip.

  @e2e @quiz @P2 @T68
  Scenario: A child in the middle of a quiz who types "quiz" stays in the quiz
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a child on this phone is taking a class quiz and a question is waiting for an answer
    When the child sends "quiz"
    Then the bot replies, in the quiz's language, that a quiz is in progress: tap an answer above or type its letter, and STOP ends it
    And no lesson list or menu is sent over the question, and the waiting question can still be answered
    # quiz-menu-entry: the video-quiz state (currentQuestionId) is checked before the role. vqStillInQuiz. @wip.

  @e2e @quiz @P2 @T499
  Scenario: A child who has just joined from a class quiz link gets the child's /quiz, not the teacher's
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a phone the bot has never seen opens a class quiz from its link, sends a first message, and gives a name and a class
    And the child finishes the quiz
    When the child sends "/quiz" within the next ten minutes
    Then the child's own quiz menu opens (their quizzes and videos), never the teacher's list of lessons
    # student-identity remember() drops the door's cached verdict (student-ingress forget) once the students
    # row is written; the door no longer waits out a 10-minute "unknown". @wip: needs a fresh phone live.

  @e2e @quiz @P3 @T69
  Scenario: A coach who types "quiz" gets the coach menu
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a coach's number
    When I send "quiz"
    Then the coach menu opens, and nothing tells me to record a lesson for coaching first
    # A role that cannot self-coach has no quiz row in its menu (role-features LAYOUTS). @wip.

  @e2e @quiz @P2 @T35
  Scenario: A lesson-plan quiz still waiting for its language is asked again from /quiz, never "still being made"
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I said yes to the afternoon quiz offer on a maths, science or English lesson plan but never tapped a language
    When I send "/quiz"
    Then that lesson's row says "No quiz yet"
    When I tap that row
    Then the bot asks again which language the quiz should be in, with an Urdu and an English button, and does not say the quiz is still being made
    When I tap "English"
    Then the bot says it is making the quiz now, and the quiz arrives with the message to forward to the class
    And in the /quiz Flow, the same kind of lesson opens a lesson screen offering to make it in Urdu or in English — not a "still being made" screen
    # The row waits offered + meta.awaiting_language until a language is tapped; nothing is queued before.
    # handleLpPick re-sends the ask (sendLanguageAsk, tq_lang_ buttons); the Flow's actionsFor gives make_<lang>
    # for that state and stepAction hands it to startGenerating (atomic offered → generating, then the
    # lesson-plan quiz job) — the same path as answering the ask in chat. @wip.

  @e2e @quiz @P2 @T36
  Scenario: A lesson-plan quiz that could not be made opens in /quiz, says why, and can be made again
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and a quiz for one of my planned lessons could not be made because something went wrong while writing it
    When I open "/quiz" and tap that lesson
    Then the lesson screen opens — never "Something went wrong" — and says the problem was on the bot's side, not my lesson plan
    And it offers "Make it again" and "Done"
    When I choose "Make it again" and continue
    Then the Flow closes and the bot says it is making the quiz now
    But when the lesson plan itself had too little lesson in it, the screen says so and offers only "Done"
    # transcript-quiz-flow-endpoint: actionsFor never serves the LESSON screen an empty action list (its
    # RadioButtonsGroup is required over ${data.actions}); a failed lp_v8 row gets lpFailedActions — remake
    # where quiz-sources.lpRemakeable (model-side reason, lessons kept, < 2 remakes) — plus Done, and the
    # results name the reason (failureReasonOf). "Make it again" runs transcript-quiz-offer.remakeLpQuiz:
    # atomic failed → generating, then queueLpQuiz. Seen on staging: a failed lesson-plan quiz showed the Flow's
    # generic error. @wip — forcing a failure needs a seeded failed row.

  @e2e @quiz @P2 @T70
  Scenario: In the /quiz list message, a lesson-plan quiz that could not be made is made again on a tap
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and a quiz for one of my planned lessons could not be made because something went wrong while writing it
    When I open the /quiz list from the menu's Quiz item
    Then that lesson's row says "Failed — tap to retry", the way a failed quiz from a recording does
    When I tap that row
    Then the bot says it is making the quiz now, and the quiz arrives with the message to forward to the class
    But when the lesson plan itself had too little lesson in it, the row says "Didn't work" and a tap only says why
    # transcript-quiz-list statusLine + handleLpPick: a failed lp_v8 row reads tqRowFailed where
    # quiz-sources.lpRemakeable holds, and the tap runs transcript-quiz-offer.remakeLpQuiz (source 'list') —
    # the same remake as the Flow's "Make it again". Otherwise tqRowFailedLp and the persisted failure copy.
    # @wip — forcing a failure needs a seeded failed row.

  @e2e @quiz @P2 @T71
  Scenario: A Grades 6-12 lesson plan I received is in /quiz, and becomes a quiz only when I tap it
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open and the 6-12 quiz source is switched on
    And earlier today I took a Grade 8 maths lesson plan from the 6-12 menu
    When I send "/quiz"
    Then that lesson is listed "From lesson plan", with its date, subject and the lesson's own name, and no quiz has been made for it yet
    When I tap it
    Then the bot asks which language the quiz should be in, and after I choose, says it is making the quiz now
    And the quiz arrives as a PDF that says "What you planned" and "Made from your lesson plan", followed by the message to forward to the class
    And after children take it, /quiz offers Resend link and Generate report for it, and the class report and the children's cards arrive as for any quiz
    # quiz/providers/lp612.provider.js (list: niete_lp612_deliveries → newest delivery per lesson, not held, not an
    # assessment day, no quiz yet; start: the lp612 quiz row with meta.lessons[0] = the render's version triple);
    # quiz/lp612-quiz-source.js reads the exact stored lp_doc (R2 lp612/{tv}/{lang}/{segment}.lp.json) and adapts it
    # to the slide-script shape the LP digest reads. Needs V1.5.5 applied and the provider in the /quiz registry. @wip.

  @e2e @quiz @config-gated @P2 @T72
  Scenario: With the 6-12 quiz source switched off, no 6-12 lesson is offered and a quiz already made still works
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open, I have a sent quiz made from a 6-12 lesson plan, and QUIZ_LP612_SOURCE is off
    When I send "/quiz"
    Then no 6-12 lesson without a quiz is listed
    But my sent 6-12 quiz is still listed, and Resend link and Generate report still work for it
    # quiz-sources.lp612SourceOn (read at call time): the provider lists nothing and a tap is unavailable; the
    # generate step fails a queued lp612 quiz as source_off ("couldn't start it… try again from /quiz a little
    # later") and never stops one already made.
    # @config-gated: needs the env var flipped on a test environment. @wip.

  @e2e @quiz @config-gated @P2 @T73
  Scenario: A 6-12 lesson tapped in /quiz that could not be started says so honestly, and can be made again once it can be
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open, and the 6-12 quiz source is on where /quiz runs but off where quizzes are written
    When I tap a 6-12 lesson in /quiz and choose the quiz language
    Then the bot says it could not start that quiz, that the problem was on its side and not my lesson plan, and to try again from /quiz a little later
    And it never says "the next lessons you plan will get a new offer" — I asked for this quiz from the menu, not from an offer
    When the source is switched on where quizzes are written and I open that lesson in /quiz
    Then the lesson screen says the quiz could not be started on the bot's side and my lesson plan was not the problem, and offers "Make it again" and "Done"
    When I choose "Make it again" and continue
    Then the Flow closes and the bot says it is making the quiz now, and the quiz arrives with the message to forward
    # Staging E2E 25 Sep (quiz failed source_off: QUIZ_LP612_SOURCE was off on the service running the quiz queue).
    # quiz-sources failureCopyKey → startFailureCopyKey: the chat line is chosen by what can happen next —
    # lpQuizCouldNotStartRetry when lpRemakeable, lpQuizCouldNotStartLater while the source is off here,
    # otherwise lpQuizCouldNotStart (the 15:00 offer) or lpQuizCouldNotStartMenu (a /quiz tap). lpRemakeable:
    # source_off once lp612SourceOn() here; source_missing only when lp-source-check reads the plan again.
    # The Flow's LP_FLOW_FAILURE_RESULT.source_off = tqFlowResultsFailedLpStart (+ tqFlowResultsLater while off).
    # @config-gated: the switch has to be flipped on one service and not another. @wip.

  @e2e @quiz @negative @config-gated @wip @draft @P2 @T1257
  Scenario: With new quizzes switched off, mine is not started and I am told why; my earlier quiz still works, and I can make it once they are back on
    Given the NIETE bot chat is open, I have a quiz that was already sent, and new quizzes are switched off
    When I pick a recorded lesson without a quiz in /quiz
    Then the bot says it could not start the quiz, that the problem was on its side and not my recording, and to try again from /quiz a little later
    And no quiz is sent
    But my earlier quiz is still listed, and Resend link still works for it
    When new quizzes are switched back on and I pick the same lesson in /quiz
    Then the bot says it is making the quiz now, and the quiz arrives
    # app_settings quiz_new_builds = "off" (config/quiz-build-switch; no row, any other value or a failed read = on).
    # Checked in the generate step (every source, before the daily cap, the cache and any model call), in the recording
    # offer (its digest calls the model before any quiz job), in the retest sweep, and before the 15:00 lesson-plan offer
    # is sent (skipped as builds_off, so no one is offered a quiz that cannot be made). Fails as builds_off: a recording
    # says tqCouldNotStartLater, a lesson plan lpQuizCouldNotStartLater; evening rounds and untapped offers are silent.
    # A build already past the check finishes. A stopped one gives back its /quiz remake, page retry or round try.
    # tests/quiz/quiz-build-switch*.test.js. @config-gated: the setting has to be changed on a test environment. @wip.

  @e2e @quiz @copy @P2 @T74
  Scenario: The line after a quiz is sent says when the class report really comes
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I made a quiz for one of my lessons from /quiz
    When the quiz PDF and the message to forward to my class arrive
    Then the PDF's caption ends by saying the class report comes about 12 hours after the first student starts, or at 7 in the morning if that falls at night
    And it says that to get the report sooner I can send /quiz, pick the lesson and ask for its report
    And it never promises the report "sooner if everyone finishes"
    And the message to forward is the last thing I am sent — no line arrives after it
    # tqReportPromise (transcript-quiz-handoff, first send) closes the PDF caption — it was a third message
    # after the link until the Meta bill cut (bd-w2daa.7); only past the 1,024-code-point caption cap does it
    # still go on its own, after the link. When no PDF can be made, the text that stands in for it carries
    # it, ahead of "Forward THIS message". The schedule is video-quiz-report reportTargetUtc:
    # 12 h after the first join, 22:00-07:00 PKT moved to 07:00; the early "everyone finished" send was removed
    # (generate suppresses every follow_up), so nothing sends it sooner except the teacher's own request.
    # vqShareReportPromise, the video lesson's class link, says the same schedule. Proven against the real
    # scheduler in tests/quiz/report-promise-truth.test.js. @wip.

  # @no-mock-driver: the late check fires at the next 07:00 PKT through the scheduled report job; the mock lane
  # cannot move the clock. bot/tests/workers/video-quiz-report-late-finishers.test.js drives it through the worker.
  # @T969 was @T1196 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @config-gated @wip @draft @unit-only @P2 @T969
  Scenario: Children who finish after my class report reach me the next morning
    Given app_settings "video_quiz_late_report" is on with k 5
    And my class report for a quiz went out yesterday
    When 5 more children who had not finished it finish it after the report
    Then at 7 in the morning I get the class report again, with those children in it
    And I get it at most once that day, however many more finish
    # video-quiz-report scheduleForShareCode: a join on a reported code arms the next 07:00 PKT check
    # (armLateCheck), never a fresh 12 h chain; buildAndSend applies lateReportDecision (k children
    # first-finished since the last report, cap_per_day). Logs report_followup{n_late,k,mode} and
    # report_sent{trigger:'followup'}. @wip.

  # @unit-only: same 07:00 scheduled check as the scenario above. Unit: bot/tests/workers/video-quiz-report-late-finishers.test.js
  # @T970 was @T1197 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @config-gated @wip @draft @unit-only @P2 @T970
  Scenario: Fewer late finishers than the switch's k send nothing, and the switch off is today's one report
    Given my class report for a quiz went out yesterday
    And 4 children finished it after the report
    When app_settings "video_quiz_late_report" is on with k 5
    Then no second report comes, and those children are on the live report page the first report links to
    When the switch is false, missing or unreadable
    Then a quiz has exactly one automatic class report, as today
    # lateReportDecision why 'below_k'; while the quiz is still being played the next 07:00 is armed again,
    # a quiet quiz stops. Off: a join on a reported code queues nothing (report_schedule_skipped why
    # 'already_reported'); a scheduled run already queued is suppressed (already_reported). @wip.

  # @no-mock-driver: the ask is a WhatsApp Flow / list tap racing a scheduled job; executed in
  # bot/tests/workers/video-quiz-report-late-finishers.test.js and bot/tests/quiz/report-not-through.test.js.
  # @T971 was @T1198 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @wip @draft @unit-only @P2 @T971
  Scenario: Asking for the report from /quiz early does not cancel the automatic class report
    Given the NIETE bot chat is open and children have started my quiz
    When I ask for its report from /quiz before the 12 hours are up
    Then the report comes to my chat
    And the automatic class report still comes at its time, with the children who finished since
    # generate(force) stamps only the quiz row (markReportSent code:false); report_sent_at stays the automatic
    # report's, so the 12 h run is not suppressed and late finishers count from it. @wip.

  # @no-mock-driver: the review queue is written by the nightly key job and read when the class report is built (PDF);
  # the mock lane has neither. Executed in bot/tests/quiz/web-quiz/report-key-review.test.js through generate().
  # @T972 was @T1199 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @config-gated @wip @draft @unit-only @P2 @T972
  Scenario: A question whose answer key is under review is in my class report without a "right answer"
    Given app_settings "video_quiz_report_key_review" is on
    And most of my class got a question wrong whose answer key is waiting for a person to check it
    When my class report comes
    Then that question is still under "most missed" with how many got it wrong
    And instead of "most chose … correct answer …" it says the answer key is under review
    And the report's advice for tomorrow does not reteach an answer for it
    # hardestQuestions marks a question quiz-key-review heldQuestionIds holds (open, key_wrong, ambiguous) key_review;
    # the template prints qfix_report_key_review instead of the pills and the why lines; the reteach prompt is told the
    # key is under review. Off, a missing table or an empty queue: today's report byte for byte. @wip.

  @e2e @quiz @i18n @P2 @T75
  Scenario: An Urdu class quiz never guesses whether the child is a boy or a girl — "can", "are doing", "forgot" included
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I made an Urdu quiz for one of my lessons
    When a child takes it from the class link and reads every question, option, explanation and feedback line
    Then nothing speaks to the child with a masculine or a feminine verb — no «آپ … کر سکتے ہیں», «آپ … سمجھ رہی ہیں» or «آپ … بھول گئے»
    And the words say the same thing without a gender: «… کیا جا سکتا ہے», «شاید آپ نے … سمجھا», «… گننا رہ گیا»
    But a story character or a thing keeps its own verb — «فاطمہ جلد ٹھیک ہوں گی»، «آئس کریم پگھل گئی»
    # transcript-quiz-address (PEDAGOGY_GENDERED_CHILD): آپ + a gendered present/modal/progressive/future/perfect,
    # and now a perfective with no auxiliary closing its clause («آپ … بھول گئے»), not where the field names the
    # Prophet ﷺ or a companion, not after another subject. The validator's complaint names the neutral rewrite for
    # each form it found (modal, progressive, wish, perfect, habitual). Staging 25 Sep: «آپ … بڑھا سکتے ہیں» was
    # flagged, left by the last rewrite, and shipped as a recorded soft fault. Proven in
    # tests/quiz/transcript-quiz-child-address-forms.test.js. @wip — the author's wording cannot be forced live.

  @e2e @quiz @i18n @wip @draft @P2 @T76
  Scenario: An Urdu quiz on a lesson plan with an English title keeps the title in reading order
    Given the NIETE bot chat is open and I made an Urdu quiz on a maths or science lesson plan whose English title has a dash in it, like "Divisibility — apply the rules"
    When the quiz PDF arrives, and later the class report
    Then the English title reads left to right in one piece on both documents — "Divisibility — apply the rules", never "apply the rules — Divisibility"
    # latin-runs.js: "—", "–" and "→" between two Latin words join them into one left-to-right isolate, as
    # "&" and "·" already did. The lesson-plan quiz is named by the catalog title verbatim, and 330 of the
    # catalog's 1,390 English titles carry a dash or an arrow. The coaching hero report and card use the
    # same runs. @wip.

  @e2e @quiz @P2 @T37
  Scenario: /quiz never promises a report when no student has finished
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I have sent a class quiz that only my own test run has taken
    When I open "/quiz" and tap that lesson
    Then the lesson screen offers "Resend link" and "Done", and no "Generate report"
    When a student finishes the quiz and I open the lesson again
    Then "Generate report" is offered first, and choosing it brings the report to my chat
    # transcript-quiz-flow-endpoint baseActions: report only when a non-self-test session is completed (the
    # report service's own rule — it declines nothing_completed_yet otherwise). A stale Generate report tap
    # answers tqFlowResultsNothingToReport on the lesson screen, never the DONE "on its way"; a decline after
    # the screen was answered is told in chat (tqNoReportYet). @wip.

  @e2e @quiz @P1 @T38
  Scenario: A letter typed during a class quiz answers the question, and an unfinished quiz never takes over the chat
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a child has opened a class quiz from its link and a question with lettered answers is waiting
    When the child types "B" instead of tapping
    Then the answer the child saw as B is recorded and the feedback and the next question arrive, exactly as for a tap
    But when the child types a letter the question does not offer, it is not taken as an answer
    And a teacher who started their own quiz link and never finished it can still send "/menu" or tap "Lesson plan" and get the menu or a lesson plan, never "Tap one of the answer buttons above"
    # video-quiz.service answerTypedLetter (the letter mapped through the question's stored display order);
    # quiz-session._recoverFromDB now recovers only its own roster sessions, never past expires_at — before,
    # it adopted share_link / video_solo sessions (production, 14 days: 2,893 adoptions, 97% of them), and
    # the teacher's menu taps and commands were answered with the adaptive quiz's nudge. @wip.

  @e2e @quiz @P2 @T39
  Scenario: A child can type STOP to end a class quiz, and the teacher sees it stopped
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a child has opened a class quiz from its link and a question is waiting
    When the child types "stop"
    Then the child is told the quiz has stopped and can be started again later, in the quiz's language
    And a tap on the old question afterwards records nothing
    And in "/quiz" the teacher sees the child under "Stopped before the end", not as finished and not as still going
    And the class report lists the child as not finished
    But on an Urdu quiz "روکیں" stops it too, and the child is told in Urdu
    # video-quiz.service stopTyped: the words the adaptive quiz takes ("stop", "روکیں"), any case, a full stop
    # allowed, under the answer lock (a tap being graded finishes first and cannot bring the state back). The
    # session ends through endUnfinished: status incomplete, the answers so far counted, no score, no
    # scorecard, the state cleared, vqStopped sent. The /quiz Flow results list incomplete/expired/cancelled
    # sessions under tqFlowStopped, apart from tqFlowStillGoing. @wip.

  @e2e @quiz @P2 @T40
  Scenario: /quiz counts each child once, however many times they opened the quiz
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a child stopped a class quiz part-way, opened the link again and finished it
    And another child finished it, then took it again and did better
    When I open "/quiz" and tap that lesson
    Then each child is counted once in "started" and once in "finished", and each has one line
    And the average uses each child's latest finished attempt
    And the child who finished on the second go is not listed as still going or stopped
    And the lessons list, the lesson screen, the class report and the "only N have started" nudge give the same numbers
    # one-attempt-per-child.js oneAttemptPerChild (the class report's rule: the latest completed attempt, else
    # the latest row, grouped by student_id), now read by transcript-quiz-list countsFor (per quiz),
    # transcript-quiz-flow-endpoint loadStudents and the nudge's startedFor. @wip.

  @e2e @quiz @P2 @T41
  Scenario: A lesson-plan quiz that could not be started says so, and can be made again
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and a quiz for one of my planned lessons could not be started (the job never reached the queue)
    When I open "/quiz" and tap that lesson
    Then the lesson screen says the quiz could not be started on the bot's side and the lesson plan was not the problem
    And it offers "Make it again" and "Done", and "Make it again" makes the quiz
    # transcript-quiz-offer queueLpQuiz merges the failure into the row's meta (the lessons, class and lesson
    # date are kept); quiz-sources: queue_failed -> lpQuizCouldNotStart copy and a remakeable reason; the Flow
    # results read tqFlowResultsFailedLpStart. @wip — a queue refusal cannot be forced live.

  @e2e @quiz @P2 @T42
  Scenario: A question that cannot be sent is skipped, and the child is scored on the questions actually asked
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a class quiz one of whose questions cannot be sent to a child's phone
    When a child opens the quiz from its link and answers the questions before it
    Then the bot says it could not send that question and has skipped it, and the next question arrives
    When the child answers every question that arrives
    Then the child's score card counts only the questions that were asked, never full marks on a part of the quiz
    And the teacher's class report shows that child with the same score
    But when the questions stop getting through, or the child could be asked fewer than half of the quiz, the child is told the quiz has stopped and to try again later, no score card is sent, and the teacher's report lists the child as started but not finished
    # video-quiz.service sendNextQuestion: 3 tries per question, then skipQuestion (vqQuestionSkipped, the
    # "Question n of N" numbering left as it was); 5 failed pickers in a row across questions ends the session
    # `incomplete` (endUnfinished, vqTrouble), never finish() on the answered subset; finish() itself refuses
    # to score a child asked fewer than half the quiz (minAskedToScore). Same engine for video, transcript and
    # lesson-plan quizzes. Forceable on an environment whose bot cannot fetch the question cards; otherwise
    # proven in bot/tests/quiz/video-quiz-undeliverable-question.test.js. @wip.

  @e2e @quiz @P2 @T25
  Scenario: The class report of a quiz made from my lesson plan carries the objectives to reteach
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and children have finished a quiz that was made from my lesson plan
    When I ask for the report from that quiz's row in /quiz
    Then the class report arrives as a PDF
    And it names the lesson's learning objectives next to the questions the class found hard
    And afterwards that quiz's row in /quiz says the report was sent
    # video-quiz-report: isLessonQuiz gates the digest; markReportSent flips lp_v8 rows to report_sent. @wip.

  @e2e @quiz @P1 @T77
  Scenario: The class report arrives once, even when it is asked for while it is being made
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and children have finished a class quiz I shared, and its scheduled class report is being made right now
    When I ask for the report from that quiz's row in /quiz
    Then exactly one class report arrives
    And the bot does not tell me that no child has finished yet
    # video-quiz-report generate(): a Redis SET NX claim (vq:report:sending:<share code>) makes the send
    # single-flight; a caller that loses it stands down (report_suppressed why send_in_progress), and the
    # teacher's own ask (force) waits for the send in flight and answers true, so /quiz sends no tqNoReportYet.
    # Kill switch VIDEO_REPORT_SEND_CLAIM. Timing cannot be forced live; proven in
    # bot/tests/quiz/video-report-send-once.test.js. @wip.

  @e2e @quiz @P1 @T78
  Scenario: After the class report, children who join late do not trigger a second automatic report
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I already received the class report of a quiz I shared
    When more children join and finish that quiz more than a day after the first child
    Then no second class report arrives on its own
    But when I ask for the report from that quiz's row in /quiz, a fresh class report arrives with every child in it
    # video-quiz-report generate(): a scheduled run on a share code whose report_sent_at is set suppresses
    # (report_suppressed why already_reported) — one automatic report per quiz (operator, 15 Sep). force (the
    # /quiz ask) still sends. VIDEO_REPORT_SCHEDULED_FOLLOWUP=on restores the old follow-up send. @wip.

  @e2e @quiz @P2 @T43
  Scenario: The class report names the class once, the same way, however the children typed it
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and children of one class have finished a class quiz, typing their class in different ways such as "4", "Class 4", "grade 4" and "۴"
    When I ask for the report from that quiz's row in /quiz
    Then the report's header names one class — "Class 4" in an English report, "جماعت 4" in an Urdu one — never "4، ۴" as if there were two
    And the list of children does not repeat the class after every name
    But when the children are in more than one class, each child's line names their class, written the same way on every line
    And the quiz's lesson screen in /quiz follows the same rule: the class named once under the counts, and "(Class 5)" or "(جماعت 5)" beside a child only when the children are in more than one class
    # text-format parseClass/normaliseClasses/classLabel: Urdu and Arabic-Indic digits become ASCII, the grade
    # number is read out of the free text, children are grouped by it; the report template prints a roster
    # class only when the report spans more than one class. The text fallback and the /quiz Flow lesson
    # screen (transcript-quiz-flow-endpoint resultsText/studentLine) follow the same rule. @wip.

  @e2e @quiz @wip @draft @P3 @T44
  Scenario: The class report never calls me "your teacher"
    Given the NIETE bot chat is open and my account has no name on record, and children have finished a class quiz I shared
    When I ask for the report from that quiz's row in /quiz
    Then the report's header under the topic shows the class alone, such as "جماعت 4" or "Class 4"
    And nowhere does the report call me "آپ کے استاد" or "Your teacher"
    But the children who open my link are still greeted with "آپ کے استاد" / "Your teacher" in place of my name
    # video-quiz-report generate(): the header takes the teacher's own users.name; quiz_share_codes.teacher_name
    # holds the children's fallback (tqYourTeacher) and keeps serving the join greeting. @wip.

  @e2e @quiz @P2 @T45
  Scenario: The class report and the quiz PDF do not leave pages nearly empty
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and children have finished an Urdu class quiz with several questions worth reteaching
    When I ask for the report from that quiz's row in /quiz
    Then the report's first page carries the first question worth reteaching under its header, not the header alone
    And no page before the last ends with most of it blank
    And the last page carries more than the NIETE footer
    And the teacher's quiz PDF that came with the link also never ends on a page holding only its footer
    # video-quiz-report.template: a card and the guidance box break between their parts, the footer is kept with
    # the last guidance part; transcript-quiz-teacher.template: the last card and the footer are one unbreakable
    # tail. Assert on the received PDFs' pages, never on a fixed page count (content length varies). @wip.

  @e2e @quiz @P2 @T46
  Scenario: A quiz the model could not write from my lesson plan says the problem was on our side
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I have said yes to a quiz for a lesson I planned
    When the model gives no usable reply while that quiz is being written
    Then the bot apologises that something went wrong on its side and says the problem was not my lesson plan
    And it never says my lesson plan could not be read
    And tapping that quiz's row in /quiz later repeats the same sentence
    But when the lesson plan itself carries no lesson to write from, the bot says the lesson plan has too little in it instead
    # transcript-quiz-generate: a digest throw is source_unusable only when lp-quiz-digest finds no lesson
    # in the slide script (err.code SOURCE_UNUSABLE); any other digest throw, or no usable author reply on
    # any attempt, is model_failed (tqFailedLpModel). The reason is persisted as quizzes.meta.error and /quiz
    # (handleLpPick) repeats it. A model failure cannot be forced live on demand; the behaviour is proven
    # in tests/quiz/lp-quiz-failure-reasons.test.js. @wip.

  @e2e @quiz @P2 @T47
  Scenario: A quiz the model could not write from my coaching recording says the problem was on our side
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I have said yes to a quiz for a lesson I recorded for coaching
    When the model gives no usable reply while that quiz is being written
    Then the bot apologises that something went wrong on its side and says the problem was not my recording
    And it never says the transcript didn't carry enough of what was taught
    And it tells me I can send /quiz and pick this lesson to try again
    And the /quiz lesson screen for that lesson says the same, and still offers to make the quiz
    # transcript-quiz-generate: a recording's digest or author that gives nothing usable (empty, cut off or
    # not JSON after the retry, or a refused call) is model_failed → tqCouldNotMakeModel, persisted as
    # quizzes.meta.error; the Flow lesson screen reads it (tqFlowResultsFailedModel) above the Make choices.
    # tqCouldNotMake ("the transcript didn't carry enough") is sent ONLY for a transcript under
    # MIN_TRANSCRIPT_CHARS (source_unusable, checked before any model call — /quiz and the offer never list
    # one). The offer-time digest failure is skipped as model_failed and the teacher is told nothing. A model
    # failure cannot be forced live; proven in tests/quiz/transcript-quiz-failure-reasons.test.js. @wip.

  @e2e @quiz @P2 @T79
  Scenario: A quiz whose questions never passed our checks says the problem was on our side, and can be made again
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I have said yes to a quiz for a lesson I recorded for coaching
    When the questions written for that lesson never pass the quiz checks, after every attempt and repair
    Then the bot apologises that it could not write good enough questions from this lesson this time
    And it says the problem was on its side, not my recording
    And it never says the transcript didn't carry enough of what was taught
    And it tells me to send /quiz and pick this lesson to make it again, never to wait for my next lesson
    And the /quiz lesson screen for that lesson says the same, and still offers to make the quiz
    And a quiz held back because some of its answers were wrong or unclear also tells me I can pick this lesson to make it again
    # quiz-sources TRANSCRIPT_FAILURE_COPY: validator_failed (the author replied, nothing validated) and
    # key_conflict → tqCouldNotMakeAuthor; key_disagreement → tqFailedKeyDisagreement (tail: pick this lesson
    # to make it again); a reason with no sentence of its own → tqCouldNotMakeModel. The Flow lesson screen
    # (TRANSCRIPT_FLOW_FAILURE_RESULT): validator_failed / key_conflict / a row with no stored reason →
    # tqFlowResultsFailedAuthor; key_disagreement → tqFlowResultsFailedKeys. Production 1–24 Sep: 14 teachers
    # were told "the transcript didn't carry enough" for validator_failed. @wip — a validation failure cannot
    # be forced live on demand; proven in tests/quiz/transcript-quiz-failure-reasons.test.js and
    # bot/tests/quiz/transcript-quiz-flow-endpoint.test.js.

  @e2e @quiz @P1 @T28
  Scenario: A maths question with fractions reaches the child as a typeset card
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open and a class quiz was made from a maths lesson on comparing fractions
    When a child opens the quiz from its link and reaches a question about fractions
    Then the question arrives as a picture card with the fractions drawn stacked, the way a textbook prints them
    And the buttons under the card are the letters on the card, and tapping one answers the question
    And after answering, the verdict writes each fraction as plain text like "2/3", never with "$" or a backslash
    And the teacher's quiz PDF shows the same fractions drawn stacked
    # bd-mg9c7.159.19 part A. The author writes maths as inline TeX ($\frac{2}{9}$); needsQuestionCard
    # fires on it, so the question is a card (transcript-quiz-card, KaTeX via the 6-12 LP renderer's
    # rich()) and the child answers with the lettered buttons. Every WhatsApp TEXT — the stem when
    # sent as text, button and list titles, the verdict, the class report — passes through
    # quiz-math.mathForChat (tex-to-unicode), and inside Urdu each expression is a left-to-right
    # isolate. Same engine for transcript and lp_v8 quizzes. Content-driven: assert the SHAPE
    # (a card, stacked fractions, no TeX source in any text), never a fixed question. @wip.

  @e2e @quiz @i18n @P2 @T48
  Scenario: An Urdu class quiz speaks to the child in grammatical Urdu, and a picture question looks like the rest of the quiz
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and an Urdu class quiz with a picture question was made from a maths lesson
    When a child opens the quiz from its link and gives a name and the class "3"
    Then the greeting joins the name and the class with the Urdu comma "،", never with ","
    When the child reaches the picture question
    Then the picture carries "سوال <n> از <total>" and the NIETE mark, as the question cards do
    And the text under the picture does not print the question number a second time
    When the child finishes the quiz with one star
    Then the caption says "آپ کو 1 ستارہ ملا!" and the scorecard names the subject "ریاضی", never "maths"
    When the teacher's report goes out and the child shares a place with another child
    Then the class card says "مشترکہ <place> نمبر پر" with the place in its oblique form, for example "پہلے" or "پانچویں"
    And one hidden classmate reads "کلاس کا 1 اور بچہ", several read "کلاس کے <n> اور بچے"
    And an English topic on the Urdu card is cut at its own end with "…", never at its beginning
    # Figure frame: transcript-quiz-figure figureHtml (counter + mark in the 1080x565 header;
    # media.question_image_paints_counter drops the body counter; an older unframed figure keeps
    # it). Copy: ux-strings vqWhoNameClass / vqStarsEarned(One) / vqClassOthers(One); ordinals built
    # in video-quiz-leaderboard.template urduOrdinal (direct + oblique); subject via
    # transcript-quiz-language subjectLabel. Content-driven: which question has the picture, the
    # score and the place vary — assert the SHAPE of each line. Class cards need CLASS_CARD_ENABLED.
    # Proven in tests/quiz/child-copy-urdu-grammar.test.js, child-card-subject-and-topic.test.js and
    # transcript-quiz-figure-frame.test.js. @wip until driven live.

  @e2e @quiz @P2 @T49
  Scenario: A place-value question shows the bundles the class built, and never the number
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and a class quiz was made from a grade 1-3 maths lesson on tens and ones
    When a child opens the quiz from its link and reaches a question asking what number the picture shows
    Then the picture above the question has one headed column per place, bundles of ten sticks under the tens and loose sticks under the ones
    And no digit and no count is written anywhere in the picture
    And a place that holds nothing is an empty column under its heading
    And in an Urdu quiz the column headings are in Urdu
    # The base_ten figure type (vendor/lp-v9/diagrams/types/base_ten.js; SYNC.md §3.18); the headings
    # come from the string catalog (tqPlaceHundreds / tqPlaceTens / tqPlaceOnes). The counters and
    # tiles a counting lesson uses are drawn the same way, as the pictograms "counter" and "tile".
    # Content-driven: assert the SHAPE (headed columns, bundles, no digits), never a fixed number. @wip.

  @e2e @quiz @P2 @T50
  Scenario: A four-digit place-value question shows the thousands the class built
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and a class quiz was made from a grade 3 maths lesson plan on four-digit numbers
    When a child opens the quiz from its link and reaches a question asking what number the picture shows
    Then the picture has a thousands column to the left of the hundreds, with a cube (or a block of ten big bundles) for each thousand
    And a number with thousands and no hundreds, such as 2014, still shows an empty hundreds column under its heading
    And no digit and no count is written anywhere in the picture, and in an Urdu quiz the thousands heading reads "ہزار"
    # base_ten `thousands` (0-9), SYNC.md §3.20; heading tqPlaceThousands. The lesson-plan digest quotes a
    # four-digit worked example whole (lp-quiz-digest lessonDrewBlock). Content-driven: assert the SHAPE
    # (four headed columns, cubes or bundle blocks, no digits), never a fixed number. @wip.

  @e2e @quiz @P3 @T51
  Scenario: A counting question draws the lesson's own objects — sweets, dates, cookies, lilies, samosas, bangles
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and a class quiz was made from a grade 1-3 maths lesson plan that counted sweets or samosas
    When a child opens the quiz from its link and reaches a counting question with a picture
    Then the picture draws the objects the lesson counted, not plain round counters
    # Pictograms sweet, cookie and lily (OpenMoji candy, cookie, lotus) and date, samosa and bangle (drawn in
    # lib/pictogram.js), plus the lesson's words biscuit, candy, toffee, laddu and pebble; SYNC.md §3.20.
    # Proven in tests/quiz/pictograms-lesson-objects.test.js. Content-driven: which object appears depends on
    # the lesson. @wip.

  @e2e @quiz @P1 @T52
  Scenario: An Urdu quiz for a maths lesson full of English terms is made, with the terms in English letters
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I planned a maths lesson whose key terms are English, such as comparing unlike fractions
    When I say yes to a quiz for that lesson and choose اردو when asked for the quiz language
    Then the quiz arrives — the teacher PDF and the class link — instead of "I couldn't make a good quiz"
    And its questions and feedback are Urdu sentences that keep the lesson's terms in English letters, such as "numerator" and "common denominator"
    And on the teacher PDF and the class report an English phrase reads in its own order, left to right — a title such as "Comparing & ordering unlike fractions" and the heading's "quiz · forward" — never "ordering unlike & Comparing"
    # templates/latin-runs.js: an English phrase inside Urdu is ONE left-to-right isolate; "&", "·" and spaces
    # between two English words join it (both the teacher PDF and the class report use it).
    # transcript-quiz-validator urduShareByPart: the quiz-level Urdu check counts WORDS, not letters, and takes
    # the questions and the explanations + feedback separately (bar URDU_WORD_SHARE_MIN). Long English terms
    # used to pull a correct Urdu quiz under a letter bar of 0.6 on every attempt. A quiz written in English or
    # Roman Urdu, or with its questions in one language and its feedback in the other, is still refused and
    # re-authored — that cannot be forced live; it is proven in tests/quiz/transcript-quiz-urdu-script-share.test.js.
    # Content-driven: assert that a quiz arrives and its sentences are Urdu, never a fixed question. @wip.

  @e2e @quiz @P2 @T53
  Scenario: In an Urdu quiz, two English terms are never written side by side
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I planned a maths lesson whose terms are English, such as proper and improper fractions
    When I say yes to a quiz for that lesson and choose اردو when asked for the quiz language
    Then the quiz arrives, and no question, option or feedback puts two separate English terms next to each other — an Urdu word stands between them, as in «جب numerator کی قیمت denominator سے کم ہو»
    And a two-word English term such as "improper fraction" or "cross multiplication" still reads as one phrase, left to right
    # transcript-quiz-adjacent-terms + validator URDU_ADJACENT_TERMS: two separate English terms side by side are
    # one left-to-right run in a right-to-left line, so a reader meets the second first and the meaning turns
    # around («جب numerator denominator سے چھوٹا ہو»). The author and the targeted rewrite are told never to write
    # it; the validator names it per question as a SOFT fault, repaired in place by one targeted rewrite and shipped
    # whatever that leaves (never a re-roll, a dropped question or a failed quiz). The model's wording cannot be
    # forced live; the behaviour is proven in tests/quiz/transcript-quiz-adjacent-terms.test.js. Content-driven:
    # read every Urdu line of the quiz for two English words side by side that are two different things. @wip.

  @e2e @quiz @P1 @T54
  Scenario: A grade 1-5 maths quiz draws what the lesson drew, on at least three questions
    # Verified on mock (2026-12-02, run 20261202-054944-4ec45e8-mock, commit 4ec45e8) — promoted by promote-auto
    Given the NIETE bot chat is open and a class quiz was made from a grade 1-3 maths lesson plan that counted with counters
    When a child opens the quiz from its link and answers every question
    Then at least three of its questions arrive with a picture, and never more than half of them
    And the pictures draw the lesson's own objects, such as counters for a lesson that counted counters
    And a question that states its numbers may carry a picture of them, such as two fraction bars beside "which is larger", but no picture ever shows the answer
    And on a grade 4-5 fractions lesson taught as a method, such as cross multiplication, the pictures are questions read off fraction bars — what fraction of the bar is shaded, which bar shows a fraction — never a picture beside a step of the working
    And every fraction on the question cards and on my PDF is printed stacked, number over number, while the WhatsApp text of the question reads it as 2/3
    And a picture that names its parts calls them P, Q, R or 1, 2, 3 — never A, B or C, the letters of the answer buttons — in the picture, the options and the feedback alike, and those names are big enough to read on the phone
    And counters are drawn only where the child can count the answer from them, never beside a product or a common multiple they do not show
    And in an Urdu quiz a child's name from the lesson is written in Urdu script, in the question and in the picture
    And when a question still writes that name in English letters, it comes to me as the same question with the name in Urdu script — in the question, the answers, the explanation, the feedback and my notes — and the bar in its picture says the same name
    And each person from the lesson is written the same way in Urdu script on my page — my notes and the lesson summary included — whichever step of making the quiz wrote them
    And a matching picture names its rows P, Q, R, so its pairings read "P-2", never "A-2" beside the answer letter A
    And a bar named with a child's name keeps that name even when the question writes the name in English letters
    And an improper fraction or a mixed number is drawn as whole bars and a part bar, such as 17/4 as four whole bars and a quarter
    And a question about a part of a set, such as the coloured pencils, shows that part in its own colour or picture
    And an equation in a question, such as 7 × 4 = 28, reads in the order it was written — on the card, on my PDF and in the WhatsApp text — even inside an Urdu sentence, and never with a letter x as the times sign
    # Part names: transcript-quiz-figure relabelLetterParts, run by the validator (P/Q/R/S on bars, number
    # lines, shapes and circuits; 1/2/3/4 otherwise); fraction_bar and circuit font ceilings 2.4 / 2.0.
    # Counters: FIGURE_MISMATCH now covers count_objects. Names: NAMES ARE NOT TERMS in the Urdu style rule;
    # a name in English letters is URDU_NAME_LATIN, a soft in-place fault: one targeted rewrite returns the
    # name's Urdu spelling ("names") and a name-only question is kept as authored with the name swapped in,
    # picture labels included (spellNames); a spelling the quiz has learned is written by every later rewrite
    # (key check, blind solve) too; what still ships is recorded (transcript_quiz.latin_name).
    # A capitalised word the lesson or quiz also writes in lowercase ("Compare") is not a name.
    # People: the digest records each person in the lesson's material once, people [{latin, ur}] (never the
    # teacher, never a pupil called on); the author and every Urdu rewrite get the spellings up front, and the
    # validator writes them into every Urdu field and picture label (transcript-quiz-people). Name events log counts.
    # Match: the vendored engine takes `handleLetters` (SYNC.md 3.21); the quiz lane sets P/Q/R/S and renames
    # A-D in the stem, options and feedback. The label gate reads one name in two scripts as one word.
    # Improper fractions: one over-full bar is redrawn as whole bars + a part bar (expandImproperBar); an
    # over-full bar among several is refused with how to draw it; an unnamed bar in a named set is refused.
    # Equations: quiz-math spanEquations makes an equation written in prose ("7 x 4 = 28") one maths
    # expression — typeset in a left-to-right isolate on the card and PDF, one LRI…PDI in a WhatsApp text.
    # Author prompt: "at least three, never more than half", PLAN THE PICTURES FIRST, the read-off recipes
    # and "PICTURES, AGAIN" at the end, and figure_role "model" (grade 1-5 maths only). A step of a
    # procedure is a text question; a model picture beside one is still refused (FIGURE_MISMATCH).
    # lp-quiz-digest lessonDrewBlock: the slide script's token rows (never the exit options). Too few
    # pictures is a soft complaint (FIGURE_FEW): the add-pictures repair (transcript-quiz-rewrite
    # addPictures) may ADD a picture or REPLACE a question with a read-off one on the same objective; it
    # asks for one spare, runs a second round only when pictures were refused, is validated in full and
    # runs before the blind solve; the quiz ships either way, and transcript_quiz.figure_density logs
    # before/after/asked/rounds/added/replaced/reverted. Two options of the same amount under a bar
    # (2/8 and 1/4) are refused, and so is a bar of more than 24 parts. Stacked fractions: quiz-math
    # stackFractions ($2/3 -> \frac). Content-driven: count the pictures and look at them; never a fixed
    # question. @wip.

  @e2e @quiz @P1 @T29
  Scenario: A quiz never ships an answer key a blind solver disagrees with
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I have said yes to a quiz for a lesson I taught or planned
    When the quiz arrives
    Then every question on my PDF has exactly one answer marked correct, and that answer is right
    And no question offers two options that are both right, such as the same letters in a different order
    And the class report built on that quiz teaches the right answer back to me
    But when too few questions survive that check, I am told the quiz was held back because some answers were wrong or unclear, and nothing is sent to the class
    # transcript-quiz-generate runKeyVerify + transcript-quiz-key-verify.service: every lesson quiz (from a
    # coaching recording or a lesson plan, after the lp_v8 key check) is answered once by a solver that is not
    # shown the keys. A disagreement, a second right answer or no right answer is rewritten once, else dropped
    # (floor 6), else the quiz fails as key_disagreement (tqFailedKeyDisagreement / tqFailedLpKeyDisagreement).
    # A solver that itself fails ships the quiz as authored (fail-open). @wip — a wrong key cannot be forced
    # live on demand; the behaviour is proven in tests/quiz/transcript-quiz-key-verify.test.js.

  @e2e @quiz @P1 @T80
  Scenario: A quiz never keys a mistake made in class as the right answer
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I taught a lesson in which something was said that is not true by the subject, such as calling 4/8 not a proper fraction
    When I say yes to the quiz for that lesson and it arrives
    Then no question marks that mistake as the right answer, and every answer marked correct is right by the subject
    And no explanation gives "the teacher said so" as the reason, or says a fact holds "but in class" it was not accepted
    And a question that tested the mistake is asked about the correct fact instead, or left out
    # transcript-quiz-key-authority (validator KEY_BY_AUTHORITY: an explanation that concedes the fact and
    # sides with the class, repaired by the targeted rewrite with KEY_BY_AUTHORITY_RULE, else dropped);
    # transcript-quiz-contract (THE ANSWER IS TRUE BY THE SUBJECT, for the author and the rewrite); runKeyVerify
    # solves every item a second time without the lesson (key_verify_bare: no summary, no objectives), where no
    # right answer or two count at once and another answer only after a second look in another option order.
    # @wip — a class's mistake cannot be recorded on demand; proven in tests/quiz/transcript-quiz-key-truth.test.js.

  @e2e @quiz @config-gated @P1 @T81
  Scenario: The quiz sheet never presents a mistake made in class as what was taught
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I taught a lesson in which something was said that is not true by the subject, such as calling 4/8 not a proper fraction
    When I say yes to the quiz for that lesson and its PDF arrives
    Then the "What you taught" line, the "What this quiz checks" line and every question's objective describe the lesson without repeating that mistake as a fact
    And the sheet never says that I or the class got something wrong, and carries no correction note
    And with QUIZ_SUMMARY_TRUTH_FILTER=off the sheet is written exactly as before this change
    # Option B (operator, 24 Sep). transcript-quiz-summary-truth: after the blind solve, one call on the verify
    # model with nothing about the lesson checks every line the sheet prints (the one-liner, each summary sentence,
    # the checks line, each objective in both languages), with the blind solve's notes on the keys it disagreed
    # with as hints; a false line is replaced by a rewrite that code accepts (same script, similar length, no blame
    # word, no gendered teacher form) or dropped; a summary is never left empty (one-liner, then a topic-only line).
    # The digest, author and summary-rewrite prompts carry the same rule. Fail-open; recorded on meta.summary_truth
    # (counts only in the event). Kill switch QUIZ_SUMMARY_TRUTH_FILTER (read per job; off = every prompt and the sheet
    # as before). @wip — a class's mistake cannot be recorded on demand; proven in
    # tests/quiz/transcript-quiz-summary-truth.test.js.

  @e2e @quiz @P1 @T82
  Scenario: A quiz made from my recording never names or asks about a child in my class
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I recorded a lesson in which I called on children by name and used their names in example sentences
    When I say yes to the quiz for that lesson and it arrives
    Then no question, option, explanation or feedback names a child from my class
    And no question asks what a child said, answered or did in class
    And no option says anything about a named child's behaviour
    And a question that did any of these is written again about the lesson's idea, or left out — it is never sent to the class
    And a story or word-problem character the lesson itself uses, and a person from history, can still be named
    # transcript-quiz-pupils: the transcript digest keeps the lesson's characters in `people` and records the
    # children the recording names as one-way hashes only (`pupil_tokens`), scrubbing the names from the digest
    # and from the transcript excerpts the author reads; the author, the targeted rewrite and the picture repair
    # get PUPILS_RULE. The validator's PEDAGOGY_PUPIL_AS_SUBJECT (hard fault): a recorded child in a child-facing
    # field; a named person's meaning / answer / sentence / example, a named person's words with a class marker,
    # or the teacher asking a named person; a negative claim about a named person. A title or an honorific marks
    # a public figure. One targeted rewrite (PUPIL_REPAIR), else the salvage drops the question. The complaint and
    # the logs never carry a name. @wip — a named child cannot be recorded on demand; proven in
    # tests/quiz/transcript-quiz-pupils.test.js.

  @e2e @quiz @P2 @T83
  Scenario: A lesson quiz never asks the class the same question twice
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and I have said yes to a quiz for a lesson I taught or planned
    When the quiz arrives
    Then no two questions on my PDF ask the same thing and have the same answer, even with the options in another order
    And a question shown over a picture and the same question shown as text count as the same question
    And a fill-in-the-blank and a question on the same fact count as the same question, even when one answer ends in «سے» and the other does not
    And two questions that ask the same fact in other words, with the same answer, are caught by the solver that checks the answers and one of them is replaced
    And two questions that only look alike — the same question about another number, another word or another picture, or with another answer — both stay in the quiz
    And the quiz still arrives with all its questions when a repeated one could not be replaced
    # The model that writes the quiz, the targeted rewrite and the add-pictures repair are each told the
    # rule (transcript-quiz-contract DISTINCT_QUESTIONS_RULE): no two questions with the same answer on the
    # same fact; a question shape comes back only with different numbers or a different item.
    # transcript-quiz-duplicates, run once over the whole quiz by the validator: a LATER question with the
    # same answer, not two different pictures, the same numbers and quoted items, and a near-identical stem
    # is named DUPLICATE_QUESTION. transcript-quiz-generate replaces it with one targeted rewrite
    # (IN_PLACE_FAULT); a rewrite that does not take ships the quiz with the repeat recorded in
    # meta.soft_faults (SOFT_FAULT) — never a refusal, never a dropped question.
    # An Urdu answer is compared with and without a trailing postposition (never when the question is about
    # the postposition); a sentence with a blank (underscores, or the word «ڈیش») is compared with a question
    # by filling the blank with its answer and comparing content words. The blind solve
    # (transcript-quiz-key-verify) is also asked, in its one full call, which questions test the same fact
    # with the same answer ("same_fact"); a pair that also passes the contract in code (confirmsSameFact:
    # the same answer, the same numbers and quoted items) has its later question rewritten by the rewrite
    # the blind solve already makes, else ships recorded; any other pair is only logged. Counted on
    # transcript_quiz.duplicate_question: stage "author" for each author attempt that wrote one, stage
    # "solver" for the pairs the blind solve named (confirmed / unconfirmed), stage "shipped" when the
    # stored quiz still carries a word-for-word one, whichever step wrote it. Content-driven: read every
    # question on the PDF and compare them; never a fixed quiz. @wip — a repeat cannot be forced live on
    # demand; the behaviour is proven in tests/quiz/transcript-quiz-duplicate-questions.test.js and
    # tests/quiz/transcript-quiz-distinct-questions-rule.test.js and
    # tests/quiz/transcript-quiz-duplicates-blank-and-postposition.test.js and
    # tests/quiz/transcript-quiz-same-fact.test.js.

  @e2e @quiz @P2 @T84
  Scenario: A quiz with many questions to fix gets the worst ones fixed first, not none
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and the quiz for my lesson came back with more than five questions that need a fix, such as verbs that speak to the child as a boy or a girl
    When the quiz arrives
    Then no question speaks to the child as a boy or a girl, and no English terms sit side by side
    And a question whose answer was defended by the class against the fact is fixed before any of those
    And a picture question added after the quiz was written reads the same way — no English terms side by side, no gendered verb
    And a lesson that can be drawn gets its pictures even when the first draft's words also needed fixing
    # transcript-quiz-generate runFinalSoftRepair: a question written after the author's loop (the picture step, a
    # key rewrite) gets one in-place repair call before the rows are stored, text only (picture, key, options' order
    # kept), and the set is kept as it was when that does not work. Order: the first attempt's picture retry
    # (FIGURE_REQUIRED) runs before any in-place repair of its words, then the picture step, then the last repair.
    # transcript-quiz-rewrite rewriteTargets `partial`: more than five faulted questions → the worst five by harm
    # (KEY_* > PEDAGOGY_GENDERED_CHILD > URDU_ADJACENT_TERMS > URDU_NAME_LATIN > the rest), the merged set
    # validated again, ONE second batch for what is left (REPAIR_BATCHES = 2), the questions the first left out
    # first. More than five questions that need re-asking is still a re-roll on an early attempt. @wip — the
    # author's faults cannot be forced on demand; proven in tests/quiz/transcript-quiz-rewrite-overflow.test.js.

  @e2e @quiz @P2 @T55
  Scenario: A column subtraction reaches the child set out the way the textbook prints it
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and a class quiz was made from a grade 3 maths lesson on column subtraction
    When a child opens the quiz from its link and reaches a column subtraction
    Then the question arrives as a picture card with the numbers written one under the other, places lined up, the minus sign on the left and a line under them
    And after answering, every text about that question writes it on one line like "452 − 137 = ?", never with "$", "array" or a backslash
    And the teacher's quiz PDF shows the same column subtraction set out the same way
    # quiz-math: the author writes the sum as ONE KaTeX array (transcript-quiz-contract COLUMN_SUM_RULE);
    # the card and the PDF typeset it (.qm-col, its own centred line); mathToText / mathForChat flatten it
    # (columnSumText) for every WhatsApp text; MATH_TEX accepts the environment and names an array whose
    # rows ran together. Content-driven: assert the SHAPE, never a fixed sum. @wip.

  # ── a child reads the quiz's language from the link to the invite ──────────────────────
  # A child who opens a class quiz link meets the join screen (name + class) and, after the
  # quiz, can pass it to a friend. An Urdu quiz used to meet the child in English at both
  # ends. Needs an Urdu class quiz link and a phone that has never joined a class quiz (a
  # fresh driver number). @wip until driven.

  @e2e @quiz @flow @copy @P2 @T56
  Scenario: A child opening an Urdu quiz link is asked for name and class in Urdu
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given an Urdu class quiz link from a teacher, and a phone that has never joined a class quiz
    When the child sends the link's "QUIZ-<code>" text
    Then the greeting names the teacher and the topic in Urdu, and its button reads "شروع کریں"
    When the child taps "شروع کریں"
    Then the screen's title, heading, both field labels, both hints and its button are in Urdu, with no English word on it but "quiz"
    When the child fills in a name and a class and taps the button
    Then the quiz begins, in Urdu
    # video-quiz-share beginFromCode: STUDENT_JOIN_LOCALIZED_FLOW_ID opens docs/flows/student-join-flow-v2.json,
    # every word supplied as screen data from the vqJoin* catalog strings; flow_cta = vqJoinFlowButton. With only
    # the legacy STUDENT_JOIN_FLOW_ID set, only an English child gets that (English) screen and an Urdu child is
    # asked in Urdu chat — proven in bot/tests/quiz/student-join-language.test.js. @wip.

  # ── an old wa.me quiz link opens the WEB quiz ───────────────────────────────────────────
  # Switching the web quiz on changed only the links handed out from then on; a link a
  # teacher forwarded before it still arrives as "QUIZ-<code>" text and used to start the
  # ~46-message chat quiz. With app_settings web_quiz_old_link_redirect on, that text is
  # answered by ONE link button to the same code's web page and nothing starts in chat.
  # Needs a pre-switch class link (a code minted while the web quiz was off), the flag on,
  # a fresh driver number. @wip until driven on the sandbox number.

  @e2e @quiz @config-gated @wip @draft @P1 @T596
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

  @e2e @quiz @config-gated @P2 @T597
  Scenario: An old quiz link with the redirect off, or for a teacher whose web quiz is off, starts the chat quiz as before
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a class quiz link minted before the web quiz was switched on, and app_settings "web_quiz_old_link_redirect" is absent or false
    When the child sends the link's "QUIZ-<code>" text
    Then the chat join runs exactly as today: the greeting, then the name-and-class screen or question
    And no link button is sent
    # web-quiz-old-link redirectOn reads app_settings with a 30 s cache and answers false on a read error, so a
    # missing row, a bad value or a database blip all keep the chat quiz. @wip.

  # A child who reads the old link's button but TYPES instead (a name, a greeting: the old chat quiz's
  # next step) used to get an AI chat reply and never saw the button again. For ten minutes after a
  # child's redirect, the phone's next plain text gets the same button once.

  @e2e @quiz @config-gated @P1 @T690
  Scenario: A child who types after the old link's button gets the same button once, not a chat reply
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a child has just got the "Start quiz" button from an old quiz link, with app_settings "web_quiz_old_link_redirect" true
    And the page has not been opened on that code since the button
    When the child types their name within ten minutes instead of tapping
    Then exactly one message arrives: the same greeting and the same "Start quiz" (or "کوئز شروع کریں") button
    And no chat reply is sent
    When the child types again
    Then the bot answers as it answers any text today, and no further button is sent
    # web-quiz-old-link tryReoffer, from the text handler after the quiz intercepts: the button kept in Redis
    # for 10 minutes (children only), claimed once; logged web_quiz.old_link_reoffer {sent, wamid}.
    # Proven in bot/tests/quiz/old-link-reoffer.test.js through the real text handler. @wip.

  @e2e @quiz @config-gated @P2 @T691
  Scenario: No second button after ten minutes, mid chat quiz, once the page has opened, or for a slash command
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a child got the "Start quiz" button from an old quiz link
    When the child types more than ten minutes later, or while a chat quiz runs on the phone, or after the page opened on that code, or sends a "/" command
    Then no button is sent and the text is handled as it is today
    # tryReoffer skips: age > 600 s, video-quiz getActiveState, a page_open on the code after the button
    # (web-quiz.service events -> noteOpen), the redirect flag off; the teacher's own self-test is never kept. @wip.

  # A child's /quiz is their HOME page (app_settings web_quiz_child_quiz_home, with web_quiz_hub on): one
  # "🏠 Home" link button, and the page puts their last quiz first, then Videos and the Challenge. Who is a child
  # is the door's existing decision (student-ingress); every doubt is the teacher's /quiz, unchanged.

  @e2e @quiz @config-gated @P1 @T692
  Scenario: A child's /quiz sends one "Home" button that opens their home page with the last quiz on top
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a child on this phone has played a class quiz, with app_settings "web_quiz_hub" and "web_quiz_child_quiz_home" true
    When the child sends "/quiz" (or "quiz", "quizz", "mera quiz", «کوئز»)
    Then exactly one message arrives: a line saying the last quiz is at the top, then videos and the challenge, and one "🏠 Home" (or "🏠 ہوم") button
    And the message text carries no link, no code and no child's name
    When the child taps "Home"
    Then the page shows "Your last quiz" first — "Continue" when it is unfinished, the score and "Play again" when it is finished — then Videos and the Challenge
    # student-quiz.service open → sendHub {home}: sqHomeBody / sqHomeBtn (sqHomeBtnPlain if Meta refuses the emoji),
    # logged student_quiz.opened how=home; web-quiz-hub.js lastOf → payload last + home_v; hub.js lastCard.
    # Proven in bot/tests/quiz/child-quiz-home.test.js (real webhook) and web-quiz-hub.test.js. @wip.

  @e2e @quiz @config-gated @P0 @T693
  Scenario: A teacher's /quiz never opens the child's home page, even when children played on the teacher's phone
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a registered teacher whose phone was used by children for a class quiz, with "web_quiz_child_quiz_home" true
    When the teacher sends "/quiz" (or "quiz", «کوئز», "/quiz fractions")
    Then the teacher's own /quiz menu opens as today, and no "Home" button is sent
    # Identity (registration, a name, a school, coach/principal role) or activity (a quiz, a coaching session, a
    # lesson plan with a link, a class list, training, an assessment) always wins; a failed lookup is the teacher's
    # path. Every row of the adversarial list is executed in bot/tests/quiz/child-quiz-home.test.js. @wip.

  # @no-mock-driver: the registration Flow is not on the mock lane (registration.cjs is mock-capable but
  # excluded: the shared stack caches a registered teacher); bot/tests/quiz/child-quiz-home.test.js executes it.
  @e2e @quiz @registration @wip @draft @no-mock-driver @P1 @T694
  Scenario: An adult who registers on a phone a child used gets the teacher's /quiz straight away
    Given this phone was last answered as a child's
    When the adult completes registration in the registration form, without typing "register"
    And sends "/quiz" a minute later
    Then the teacher's /quiz menu opens, not the child's home page
    # flow-response.handler handleRegistrationFlow and feature-registration.service handleNameResponse drop the
    # handset's cached verdict (student-ingress forget). @wip.

  @e2e @quiz @config-gated @P2 @T695
  Scenario: With the home switch off, a child's /quiz is exactly today's
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given app_settings "web_quiz_child_quiz_home" is false, missing or unreadable
    When a child sends "/quiz"
    Then the message and its "Open" button are today's, word for word
    And in Urdu, each quiz's date in the list it opens and on the quiz's own screen is in Urdu digits («۲۵ نومبر»); English is unchanged
    # flags() fails closed: a read error is OFF. The date: student-quiz-flow-endpoint dateLabel converts it for ur.
    # Unit: bot/tests/qfix-forward/forward-urdu-flow-digits.test.js. @wip.

  @e2e @quiz @config-gated @P1 @T708
  Scenario Outline: A child's "portal" opens their home, the same one button as "quiz"
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a child on this phone has played a class quiz, with app_settings "web_quiz_hub" and "web_quiz_child_quiz_home" true
    When the child sends "<typed>"
    Then exactly one message arrives, the same as the child's "/quiz" answer: the line and its one button into their home page
    And the child is not told "That one isn't for students", and no tutor answer is sent
    Examples:
      | typed       |
      | portal      |
      | /portal     |
      | پورٹل       |
    # ADDED 2026-10-27: for a child the word can only mean the app. student-ingress.js route(): isPortalRequest →
    # openQuizzes, logged quiz_menu.requested route child_quizzes trigger portal. Before, "/portal" was refused
    # (studentTeacherOnly) and a bare "portal" went to the child tutor. A sentence ("what is a portal") is still the
    # tutor's. Kill switch PORTAL_KEYWORD_ROUTING. Unit: bot/tests/quiz/student-ingress-portal.test.js (real door).

  # @T973 was @T1178 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @quiz @config-gated @no-mock-driver @wip @draft @P1 @T973
  Scenario: "Create Quick Quiz" on a Digital Coach report makes the quiz for that lesson, not a list of past sessions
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
  @quiz @config-gated @no-mock-driver @wip @draft @P2 @T974
  Scenario: With the one-lesson switch off, the report's "Create Quick Quiz" opens the quiz home as before
    Given app_settings "quiz_teacher_home_one_lesson" is false
    And I am a registered teacher on the portal, on the ready report of a lesson I recorded
    When I tap "Create Quick Quiz"
    Then my quiz home opens with its list of my lessons, exactly as before, and no quiz is started on its own

  # @T975 was @T1180 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @quiz @config-gated @no-mock-driver @wip @draft @P2 @T975
  Scenario: A quiz-home link carrying another teacher's lesson makes nothing
    Given app_settings "quiz_teacher_home_one_lesson" is true
    And my quiz-home link carries the id of a lesson another teacher recorded
    When the page opens
    Then no quiz is made and nothing is written for that lesson
    And the page shows its error line with "Quiz this" to try again, and "See all my lessons"
    # The server decides whose lesson it is: quiz/make → the transcript provider's coaching_sessions read by the
    # token's teacher (user_id) → not_found → 404. Unit: teacher-home.one-lesson.test.js ("another teacher").

  # @T976 was @T1246 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @quiz @config-gated @no-mock-driver @wip @draft @P2 @T976
  Scenario: The quiz home opened for one lesson plan names that lesson under "Quiz from this lesson"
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

  @quiz @unit-only @P1 @T118
  Scenario: "Quiz this" on an Urdu lesson from an English home page makes an Urdu quiz
    Given I am a registered teacher whose home page is in English
    And a Grade 1 Urdu lesson plan was sent to me on WhatsApp
    When I tap "Quiz this" on that lesson on my home page
    Then the quiz is made without asking me which language
    And its questions are written in Urdu, about the Urdu letters and words the lesson taught
    And a Maths lesson tapped the same way is still made in English, the home page's language
    # ADDED 2026-11-30 (bd-ilfwxy, queue #456): teacher-home.send startQuiz passed the PAGE language as quizLanguage
    # for every subject; Urdu/Islamiyat are never asked (needsLanguageAsk) and are quizzed in Urdu (quizLanguageFor).
    # 16–30 Nov production: 84 Urdu lessons made in English from the home, 15 failed (the English-script check).
    # lp-v8-lesson-provider.start now takes the subject rule for unasked subjects. Unit:
    # tests/quiz/lp-quiz-home-urdu-language.test.js.

  @quiz @no-mock-driver @P3 @T710
  Scenario: A child refused at the join's last step is counted
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given app_settings "quiz_student_join" is true and "web_quiz_phone_bind" is not
    When a child on a family phone picks a grade, types a first name and taps the go button
    Then the page answers as today (the join is off), and the logs carry web_quiz.join_refused with reason bind_off
    # ADDED 2026-10-27: web-quiz-student-join.js join() / bindPick(); ids only. Not teacher-visible; the log is
    # read in Axiom. @no-mock-driver: a log line, not a chat or page answer. Unit:
    # bot/tests/quiz/web-quiz/web-quiz-student-join-off.test.js.

  @e2e @quiz @copy @P2 @T57
  Scenario: After an Urdu quiz, the message a child forwards to a friend is in Urdu
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a child has just finished an Urdu class quiz opened from its link
    When the child taps "دوست کو بھیجیں"
    Then the next message tells them in Urdu to forward the one after it
    And the message after it invites the friend in Urdu, names the child by first name only, names the topic, and carries a "QUIZ-<code>" link
    And the offer to watch more videos follows it
    # video-quiz-invite handleInviteButton: vqInviteForwardThis + vqInviteMessage in the quiz language
    # (the invite's own language, else its share code's). @wip.

  @e2e @quiz @copy @P2 @T58
  Scenario: A child who passed an Urdu quiz to a friend hears how the friend did, in Urdu
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a child sent an Urdu class quiz to a friend and has finished it themselves
    When the friend finishes the same quiz
    Then the first child is told in Urdu that the friend finished, with the friend's first name only
    And both scores are shown as "<out of> میں سے <score>", and the closing line never frames it as a loss
    # video-quiz.service finish() -> video-quiz-invite notifyInviter(session, state.language) ->
    # buildComparison: vqCompareMessage + vqCompareBehind/Ahead/Tie in the quiz language (quiz_sessions
    # carries no language; the session state does). English copy is byte-identical. @wip.

  @e2e @quiz @copy @P2 @T59
  Scenario: A video quiz sent to the class from an Urdu run forwards an Urdu message
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given I have just taken a video quiz in Urdu on my own
    When I tap "کلاس کو بھیجیں" on the offer to send it to my class
    Then I am told in Urdu to forward the next message to the class group
    And the message to forward is in Urdu, names the teacher and the topic, and carries a "QUIZ-<code>" link
    And a last message in Urdu says when the class report will arrive
    # video-quiz-share offerShare / handleShareButton / deliverClassLink: vqShareOffer, vqShareYes/No,
    # vqShareForwardThis, vqClassMessage, vqShareReportPromise, vqShareDeclined, vqShareLinkFailed in
    # the run's language. English copy is byte-identical. @wip.

  @e2e @quiz @copy @P2 @T60
  Scenario: A video quiz offered in Urdu answers every tap in Urdu, even after the offer or the quiz has ended
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given I picked a video from the library and was offered its quiz in Urdu
    When I tap "ابھی نہیں" on the offer
    Then I am told in Urdu to enjoy the video
    When I tap the offer again after it has lapsed
    Then I am told in Urdu that the offer has ended and to pick the video again
    And when I tap an answer on a quiz that has already finished, I am told in Urdu to pick another video
    # video-quiz.service handleOfferButton / startSession / handleAnswer: vqOfferDeclined, vqOfferExpired,
    # vqStartFailed, vqQuizFinished in the run's language. The two taps after the run's state is gone read the
    # phone's last run language (videoquiz:<phone>:lang, a week), written by sendOffer and startSession — a child
    # from a class link never saw an offer, so startSession writes it too. English copy is byte-identical. @wip.

  @e2e @quiz @copy @P2 @T61
  Scenario: The reminder about a quiet quiz reads naturally and keeps each quiz title whole
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given my language is English and I sent two class quizzes today whose titles are in Urdu
    And almost no child has started either of them
    When the quiet-quiz reminder arrives
    Then it names both quizzes, each title in bold and whole, separated by an English comma
    And a reminder about a single quiz says "No one has started", "One student has started" or "<n> students have started" — never "student(s)"
    # transcript-quiz-nudge process(): tqNudgeNone / tqNudgeOne / tqNudge by count; each title bold and
    # first-strong isolated (titled()), joined with the teacher language's list comma (vqLetterSep).
    # Proven in tests/quiz/transcript-quiz-nudge-copy.test.js. @wip.

  @e2e @quiz @copy @P3 @T62
  Scenario: The quiz caption names the lesson once, with a bracket only when the bracket says something new
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given my language is English and I asked for an Urdu quiz on a lesson named "Comparing & ordering unlike fractions"
    When the quiz PDF arrives
    Then its caption names the lesson once, with no bracketed copy of the same name
    And the same holds when the two names differ only by a plural, such as "Proper Fraction" and "Proper Fractions"
    And a bracket that only repeats part of the lesson's name, such as "Profit Calculation" under "Lemonade Stand Profit Calculation", is dropped too
    But for an Urdu lesson name, the caption still carries its English meaning in brackets
    # transcript-quiz-language lessonLabel(): the gloss shows only when it adds information — a translation or a
    # genuinely different name; sameTopic() treats "&"/"and"/"اور", punctuation, spacing, case and an English
    # word's plural (-s/-es/-ies + common irregulars) as the same.
    # UPDATED 2026-10-27 (bd-1r3k2h): subPhraseOf() — a gloss whose every word is already in the taught name is
    # dropped as well (mock run 20261026-2335-par captioned "… Lemonade Stand Profit Calculation (Profit Calculation)").
    # Proven in tests/quiz/transcript-quiz-language.test.js + transcript-quiz-teacher-language.test.js. @wip.

  # ══════════════════ ASSESSMENT GENERATOR — the paper she asks for ══════════════════
  # The generator is mapped to this feature (feature-map.yaml: training) because it sits
  # with the exam/quiz surfaces, but it had no scenarios until bd-60175. It is its own
  # native Flow. The teacher's words are Seen (from the book) and Unseen (outside the book):
  #   Seen   → QUESTIONS → SEEN_COUNT → CONFIRM
  #   Unseen → QUESTIONS → TYPES → COUNTS → CONFIRM
  #   Both   → QUESTIONS → SEEN_COUNT → TYPES → COUNTS → CONFIRM

  @e2e @flow @P1 @T30
  Scenario: For Unseen questions she sets how many of EACH type, not one total we split for her
    Given the NIETE bot chat is open and I have opened the assessment generator
    And I have chosen a class, a subject and the pages to cover
    When I choose "Unseen (outside the book)" and continue
    Then the next screen's heading says it is about Unseen questions
    When I tick "MCQs" and "Brief Answers" and continue
    Then I get one box per type I ticked, each labelled with that type's name
    When I ask for 10 MCQs and 2 Brief Answers
    Then the recap says "10 MCQs, 2 Brief Answers" and 12 in total, not 6 and 6
    # bd-60175. It used to ask for ONE total on the previous screen and spread it evenly over
    # the kinds ticked, so 10-and-2 came back 6-and-6. The count boxes are a fixed bank of 8
    # slots labelled and hidden by the server (a Flow cannot grow a component at runtime), so
    # assert one box PER TICKED KIND — never a fixed number of boxes.

  @e2e @flow @negative @P2 @T31
  Scenario Outline: A count she cannot have is refused on the screen, naming the type
    Given the NIETE bot chat is open and I have reached the Unseen "how many of each" screen with "MCQs" ticked
    When I put <value> against MCQs and continue
    Then I stay on that screen and the reason appears in red under the MCQs box, naming MCQs
    And the same reason is shown just above Continue
    # Refused, never clamped — quietly turning 60 into 50 hands her a paper she did not ask
    # for and never says so. The ceiling is checked on the SUM too: several kinds that are
    # each allowed can still add up to a paper the generator pads its way through.
    Examples:
      | value     |
      | nothing   |
      | "0"       |
      | "abc"     |
      | "60"      |

  @e2e @flow @P2 @T32
  Scenario: Seen questions ask one thing — how many Seen
    Given the NIETE bot chat is open and I have opened the assessment generator
    And I have chosen a class, a subject and the pages to cover
    When I choose "Seen (from the book)" and continue
    Then I am asked one thing, on a screen headed Seen — how many — with no type-picking
    When I ask for 12
    Then the recap says Seen and 12 questions
    # The book's own exercises carry their own kinds, so a choice of kinds there is a question
    # whose answer cannot be used — planCounts() discards types on the seen path. This is the
    # one path where a single total is still the right thing to ask for, and it is asked on
    # the same "how many" screen as the per-kind counts: when the total box first came off
    # QUESTIONS, the seen path was left demanding a number it had no box for.

  @e2e @flow @P1 @T33
  Scenario: Both asks the Seen number first, on its own screen, then the Unseen types and counts
    Given the NIETE bot chat is open and I have opened the assessment generator
    And I have chosen a class, a subject and the pages to cover
    When I choose "Both Seen and Unseen" and continue
    Then I am asked how many Seen questions, on a screen of its own
    When I ask for 5 Seen
    Then I am asked which Unseen types I want
    When I tick "MCQs" and "Brief Answers" and ask for 10 and 2
    Then the recap says Seen 5, Unseen "10 MCQs, 2 Brief Answers", and 17 in total
    # "Both" used to take per-type counts and then HALVE the total for Seen and re-spread the
    # types over the rest, so 10-and-2 came back as 3-and-3. The Seen number now travels on
    # its own, and her Unseen counts reach the model untouched. Kept on two screens on purpose
    # (operator: "I would rather it be clear"). The 50 ceiling counts Seen AND Unseen together.

  @e2e @flow @negative @P1 @T34
  Scenario: Going over 50 in total tells her why, where she can see it
    Given the NIETE bot chat is open and I have chosen "Both Seen and Unseen" and asked for 30 Seen
    And I have ticked "MCQs" and "Brief Answers"
    When I ask for 15 MCQs and 10 Brief Answers and continue
    Then I stay on the Unseen screen and just above Continue it says the paper would be 55 questions (30 Seen + 25 Unseen) and the most is 50
    # Operator, 23 Sep: "when you hit the limit, no error is displayed to the user so they can't
    # even tell what is happening" — the logs showed Continue tapped twice a second apart. The
    # reason used to sit at the TOP of the screen; it now sits under the offending box (a single
    # bad box) or above Continue (a total over 50, which belongs to no one box).

  @e2e @flow @draft @P2 @T696
  Scenario: The kinds of question that need a printed picture are not offered; the ones the child draws still are
    Given the NIETE bot chat is open and I have opened the assessment generator
    And I have chosen Grade 5, Science and the pages to cover
    When I choose "Unseen (outside the book)" and continue
    Then the kinds I can tick include "Mind Map" and "Flow Chart" but not "Label the Diagram"
    And for Grade 5 English the kinds include "Essay Writing" but not "Picture Description"
    # The paper prints no pictures, so these two printed "look at the picture" under an empty space.
    # Mind Map, Flow Chart and Graphs & Geometric Problems stay: the child draws them from text on the
    # answer sheet, and the prompt now says so when one is asked for. A paper made before still prints
    # its stored question. Unit: tests/assessment/picture-types-hidden.test.js, draw-it-prompt.test.js.

  # @no-mock-driver: needs a paper the model writes; the mock lane replays no assessment-generation
  # cassette. tests/assessment/drawn-items-picture.test.js executes the drop and the prompt.
  # @T977 was @T1245 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @flow @draft @unit-only @P2 @T977
  Scenario: On a paper from the book, a question that needs a picture comes with it or is left off
    Given the NIETE bot chat is open and I have opened the assessment generator
    And I have chosen Grade 5, Science and pages that have a labelled diagram
    When I choose "Seen (from the book)", tick "Label the Diagram" and "MCQs", and make the paper
    Then each "Label the Diagram" question on the paper prints with the picture whose parts it asks for
    And a "Label the Diagram", "Mind Map" or "Flow Chart" question that has nothing to draw from is left off the paper, never printed above an empty space
    But if leaving it off would leave the paper with no questions at all, it stays
    # bd-fjnrit: seen-only papers never passed these kinds into the prompt, so the model wrote them
    # with no diagram data and each one cost a paid picture call that could not draw anything.
  # @no-mock-driver: needs a paper the model writes. tests/assessment/mcq-answer-check.test.js
  # executes the check: an answer that is not one of its options is matched or the item dropped.
  # @T978 was @T1247 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @flow @draft @unit-only @P2 @T978
  Scenario: Each MCQ on a plain paper has one right option, and its answer is that option
    Given the NIETE bot chat is open and I have opened the assessment generator
    And I have chosen Grade 4, Science and the pages to cover
    When I tick "MCQs" and "Brief Answers" and make the paper
    Then every MCQ's answer in the answer key is exactly one of its printed options
    And the paper has no "select all that apply" question, since I did not ask for one

  # @no-mock-driver: needs a paper the model writes; the mock lane replays no assessment-generation
  # cassette. tests/assessment/answer-key-marks.test.js and the key goldens execute the renderer.
  @e2e @flow @draft @unit-only @P2 @T697
  Scenario: The answer key says what each question and each part of a passage is worth
    Given the NIETE bot chat is open and I have opened the assessment generator
    And I have chosen a class, a subject and the pages to cover
    When I make a paper with "MCQs" and "Comprehension Passage"
    Then the answer key that follows the paper shows "[1 mark]" beside each MCQ's answer
    And each part of the passage shows its own marks beside its answer
    And on an Urdu paper's key the marks read "[2 marks]", never "[marks 2]"
    # Marking forty copies from the key no longer needs the question paper open beside it.
    # Unit: tests/assessment/answer-key-marks.test.js and the key goldens in tests/assessment/fixtures/golden.

  # ─────────── app redirect (bd-onxyu) — Teacher Training moved to the NIETE app ───────────
  # One switch per feature (app_redirect_<feature>), off by default, so none of this is visible
  # until an operator turns Teacher Training's switch on. The quiet hour is per teacher and shared
  # by every switch. Unit: tests/app-redirect/ (service + every door, red-first).

  @e2e @config-gated @P1 @T92
  Scenario: With Teacher Training moved to the app, /training sends me to the Play Store instead
    Given the NIETE bot chat is open
    And Teacher Training has been switched to the NIETE app
    When I send "/training"
    Then I get one message telling me to use the NIETE app, with the NIETE Play Store link
    And no training Flow opens

  @e2e @config-gated @P1 @T93
  Scenario: Asking again within the hour gets no reply at all
    Given the NIETE bot chat is open
    And Teacher Training has been switched to the NIETE app
    And the bot sent me to the Play Store less than an hour ago
    When I send "/training"
    Then the bot does not reply
    # After the hour the next request gets the Play Store message again.

  # ─────────── fewer bubbles, same words (bd-w2daa.7 — the Meta bill cut, 1 Oct 2026) ───────────
  # Meta bills every message from 1 Oct 2026; a reaction is free. Each scenario below sends fewer
  # bubbles and loses no word, and keeps its order. Unit: tests/quiz/child-quiz-fewer-bubbles.test.js,
  # child-refusals-once-a-day.test.js, teacher-quiz-handoff-fewer-bubbles.test.js (red-first).

  @e2e @quiz @P1 @T94
  Scenario: A child's answer gets a ✅ or ❌ on the tap, and the verdict rides on the next question when that one starts with words
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a child has opened a class quiz from its link and a question with text answers is waiting
    When the child taps the right answer
    Then a ✅ appears on the child's own tap at once
    And the next message starts "✅ Correct! The answer is …", then "Question 2 of 8", then the question and its buttons — one message
    When the child taps a wrong answer
    Then a ❌ appears on the tap, and the next message starts with "❌ Not quite — the answer is …" and "Keep going, mistakes help you learn!" above the question
    But when the next question is a picture card, the verdict still comes as its own message first, then the card
    And the verdict on the last question still comes on its own, before the score card
    # video-quiz.service handleAnswer -> sendNextQuestion({ lead }) -> video-quiz-lead foldLead: only a
    # text-only verdict (no explanation picture or clip), only into a first bubble with nothing drawn above its
    # body (buttons with no image header, a list, the listen line), only within Meta's 1,024 cap. A verdict
    # under the next question's PICTURE is operator decision D1, not built. @wip.

  @e2e @quiz @P2 @T95
  Scenario: A double tap does not bring the same question twice
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a child has answered a question and the next one has arrived
    When the child taps the old answer again a few seconds later
    Then nothing new arrives, and the question on screen is still the one to answer
    But when the child taps it again long after (more than two minutes), the waiting question is sent again
    # video-quiz.service reconcileFromAnswers: a 23505 duplicate whose next question is the one already sent
    # (currentQuestionId, set only after its picker went out) within RESEND_WINDOW_MS sends nothing. @wip.

  @e2e @quiz @P1 @T96
  Scenario: A class quiz opens in one message when its first question starts with words
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a child the bot already knows taps a class quiz link
    When the quiz starts
    Then one message carries the greeting naming the teacher and the topic, "Good to see you again", "Here we go — 8 questions. Take your time!", "Question 1 of 8" and the first question with its buttons
    But when the first question is a picture card, the greeting and "Here we go" are one message, then the card
    And when the lesson video goes first, the greeting and "First, here is the lesson" are one message before the video, and "Here we go" rides on question 1
    And a child picking a video from the video library gets "First, here is the lesson" before it, and no "Sending your video" line
    # video-quiz-share passes the greeting / "let's begin" to startSession as its lead; sendLessonFirst sends
    # it with the lesson note; the opener rides on question 1 through the same foldLead. student-videos-endpoint
    # sendPreDeliveryAck skips a child's video that has a quiz (the Flow's SUCCESS screen says it is on its way). @wip.

  @e2e @quiz @P1 @T97
  Scenario: The score card is the picture on the "invite a friend" message
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a child is answering the last question of a class quiz
    When the child answers it
    Then the verdict arrives, then ONE message: the score card picture, "All done! You got … right", and "Want to send this quiz to a friend?" with "Invite a friend" and "No thanks"
    But when the teacher's class report is already out, the score card, the class card and the invite come as before, in that order
    # video-quiz.service finish -> scorecardForInvite -> video-quiz-invite offerInvite({ scorecard }) ->
    # WhatsAppService.sendImageBufferWithButtons; any failure sends the score card and the invite separately,
    # and the score card is never lost. Watch-more after the invite is unchanged (operator decision D2). @wip.

  @e2e @quiz @P2 @T98
  Scenario: A child who keeps sending voice notes hears the "please type" line once a day
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a child the bot knows as a student
    When the child sends a voice note
    Then the bot says it can only read typed messages
    When the child sends another voice note the same day
    Then a ✍️ appears on that voice note and no message is sent
    And a sticker gets no reply at all
    # student-ingress refuse(): each refusal line once per handset per 24 h (Redis set-if-absent); a repeat gets
    # a free reaction, and the line is said again whenever the reaction cannot be sent. @wip.

  @e2e @quiz @P2 @T99
  Scenario: "Not now" on the quiz offer is answered with a 👌
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open and I have been offered a quiz after a coaching session
    When I tap "Not now"
    Then a 👌 appears on my tap and no message is sent
    And the 👌 still appears when several messages have just reached me (it is never skipped for pacing)
    And the chat header does not show "typing…" before the 👌
    # ADDED 2026-10-02 (FX4, bd-w2daa.26): a reaction that is the only answer is sent as a sole ack.
    # FX1 (bd-w2daa.22): 👌, not 👍 — the webhook's automatic 👍 on every message would answer nothing.
    # transcript-quiz-offer handleOfferButton: the offer already ends "You can make one for any lesson
    # anytime by sending /quiz"; tqDeclined is sent only when the reaction cannot be. @wip.
    # UPDATED 2026-10-02 (FX7, bd-w2daa.31): handleOfferButton settles the turn as soon as it has found a live
    # offer, before the decline write (an expired offer still says so, in text). Unit: fx7-reaction-only-taps.test.js.

  # ── The quiz offer when my WhatsApp window has closed (ADDED 2026-11-22, bd-pdwwk4.2) ──
  # The free-form offer (lesson video + "Yes" / "Not now") is skipped when the teacher has not written to the bot
  # for 24 hours, because WhatsApp refuses a free-form message then (131047). The coaching report still reaches
  # that teacher, as the approved report template. Behind app_settings "quiz_offer_closed_window" (a JSON object;
  # missing, not an object or unreadable = off, today's behaviour exactly) the quiz rides on that same message,
  # and every skip leaves the lesson's quiz row.
  # @no-mock-driver (all four): the mock lane cannot age the teacher's last message past 24 hours, and the report
  # quiz template is not approved on any WABA yet. Executed with the network mocked in
  # tests/qfix-offers/closed-window-offer.test.js and tests/qfix-offers/report-quiz-tap-webhook.test.js.
  # @T979 was @T1240 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @config-gated @wip @draft @unit-only @P1 @T979
  Scenario: With my window closed, my coaching report carries "Make a quiz", and one tap makes the quiz
    Given app_settings "quiz_offer_closed_window" names an approved report quiz template
    And I recorded a lesson long enough for a quiz and have not written to the bot for more than 24 hours
    When my coaching report reaches me as the report template
    Then that one report message has a "Make a quiz" button, and no other message comes with it
    When I tap "Make a quiz"
    Then the bot goes on to my quiz as if I had said yes to the offer, without asking me a second time
    # report-window-send sendQuizTemplate -> share-send (kind dc, quiz option: one QUICK_REPLY, payload
    # tqr_<session>); whatsapp-bot -> transcript-quiz-offer handleReportQuizTap -> processOffer({accepted}) ->
    # handleOfferButton(yes): the language ask or straight to generating, as a "Yes" tap. The tap opens the
    # window, so neither the once-per-teacher rule nor the window check applies to it. @wip.

  # @T980 was @T1241 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @config-gated @wip @draft @unit-only @negative @P1 @T980
  Scenario: With the switch off, or the quiz template refused, my report is today's report template
    Given I recorded a lesson long enough for a quiz and have not written to the bot for more than 24 hours
    When app_settings "quiz_offer_closed_window" is missing, not an object or unreadable
    Then my report arrives as today's report template with no quiz button
    And the skipped offer leaves no quiz row, as before
    When the switch names a template that WhatsApp refuses, or sets "dry_run"
    Then my report still arrives once, as today's report template
    # Refused -> share_dc_report_v1 as before (coaching.report.quiz_template_not_sent). dry_run logs
    # share_send.dry_run with the button it would have sent and never calls Meta. A report that carries the lesson
    # clip keeps its own template and button, and gets no quiz button. @wip.

  # @T981 was @T1242 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @config-gated @wip @draft @unit-only @P2 @T981
  Scenario: A "Make a quiz" tap always gets a true answer
    Given my coaching report reached me as the report template with a "Make a quiz" button
    When I tap it after I already made that lesson's quiz from /quiz
    Then the bot tells me that quiz is already made or being made, and makes no second one
    When I tap it and that lesson cannot make a quiz
    Then the bot tells me why in the words /quiz uses, and never leaves me in silence
    And a "Make a quiz" tap from a number that is not that lesson's teacher gets no reply
    # answerTapOnExisting: offered -> the yes; generating/ready/sent/report_sent -> tqAlreadyMaking/tqAlreadySent;
    # declined, skipped for another reason or failed -> tqOfferExpired. processOffer skips (too short, subject not
    # allowed) -> failureCopyKey(reason, 'transcript'). handleReportQuizTap: transcript_quiz.report_tap
    # {outcome: not_owner} and nothing sent. @wip.

  # @T982 was @T1243 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @config-gated @wip @draft @unit-only @P1 @T982
  Scenario: A quiz offer held for a closed window is on record, and is taken up again when I come back
    Given app_settings "quiz_offer_closed_window" has "trace" on
    And I have not written to the bot for more than 24 hours when my lesson's quiz offer is due
    When the offer is skipped because my window is closed
    Then that lesson has one quiz row, skipped for window_closed, saying whether the report button reached me
    When I tap "Make a quiz", or a later offer for that lesson finds my window open
    Then that same row is taken up and the quiz goes ahead, never refused as already made
    And two taps in a row take it up once: the second is answered as a second "Yes" is today, with the language question again or "Already on it"
    # closed-window-offer recordHeld: quizzes {status 'skipped', meta.skip_reason 'window_closed', meta.held_path
    # 'template' | 'none'}; the one-transcript-quiz-per-session unique index makes it the row a claim would make.
    # reviveHeld moves only a row still skipped for that reason (atomic filter). Events transcript_quiz.skipped
    # {held_path}, transcript_quiz.held_revived. @wip.

  # ── The quiz-page template, named per language (ADDED 2026-11-27, bd-4i9es6) ──
  # "quiz_offer_closed_window".quiz_page_template is a name or a map {en?, ur?}. The teacher's language is the one
  # the share template goes in (users.preferred_language, else en). Meta filed the Urdu URL-button versions as
  # MARKETING, so the production map names en only. Executed with Meta mocked in
  # tests/qfix-offers/report-page-send.test.js (describe 'quiz_page_template per language').
  @e2e @quiz @config-gated @wip @draft @unit-only @P1 @T112
  Scenario: With my window closed, the report that opens the quiz page comes only in a language that has its template
    Given app_settings "quiz_offer_closed_window" has "report_page" on and names the quiz-page template for English only
    And I recorded a lesson long enough for a quiz and have not written to the bot for more than 24 hours
    When my coaching report reaches me and my language is English, or I have none set
    Then I get one report message whose button opens my report page, where "Make a quiz" is
    When my language is Urdu instead
    Then I get today's report template, once, with no quiz-page button, and no quiz row is held for it
    And if my language cannot be read, I get today's report template, never a template my language may not have
    # report-page-quiz templateFor(pageTemplate, userId); a plain string keeps its meaning (every language).
    # The C/D link template (share_dc_report_link_v1) never reads the map. @wip.

  # ── The quiz made in the page: when it fails, and when it has closed (ADDED 2026-11-27, bd-pdwwk4.2.8) ──
  # The page the closed-window report opens (/cq, and the block on /cr) makes the quiz with no WhatsApp message at any
  # step. Behind app_settings "quiz_offer_closed_window".report_page (missing = off: the routes 404).
  # @no-mock-driver: the page is a portal route over the bot's /api/internal/rq/*, and a model fault cannot be forced
  # on the mock lane. Executed with the bot route and the portal wired together in
  # tests/qfix-offers/report-page-make.test.js (describes 'failure words', 'a closed quiz is shown as closed',
  # 'the edit form and an Urdu quiz on an English page').
  @e2e @quiz @web @config-gated @wip @draft @no-mock-driver @P1 @T113
  Scenario: When making my quiz in the page fails for a fault on our side, I can try again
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

  @e2e @quiz @web @config-gated @wip @draft @no-mock-driver @negative @P1 @T114
  Scenario: After two more tries, or when the lesson itself is the reason, the page offers no "Try again"
    Given I made my quiz in the page and it failed for a fault on our side after I had already tried again twice
    When I open the page
    Then it says it tried a few times and could not make a quiz from this lesson
    And it points me to /quiz on WhatsApp for another lesson, with the same "Open WhatsApp" button
    And it has no "Try again" button
    When instead making it failed because of the lesson, such as a subject we do not make quizzes for
    Then the page says so and points me to /quiz on WhatsApp for another lesson, with no "Try again"
    # capped: meta.page_remakes >= 2, the /quiz door as for a lesson cause (bd-kjpdq1). Lesson causes (subject_not_allowed, transcript too short, ...) keep
    # qfix_offers_cq_failed_subject / qfix_offers_cq_failed and the /quiz door.

  @e2e @quiz @web @config-gated @wip @draft @no-mock-driver @P2 @T115
  Scenario: A quiz whose children's code has closed is shown as closed, with its questions and PDF kept
    Given I made a quiz in the page and its children's code has since been switched off or has expired
    When I open the page
    Then it says the quiz is now closed to children and its questions are below
    And I can still read the questions and download the PDF
    But there is no Copy, no "Send it to your class on WhatsApp" and no "Try it as a student"
    And it tells me to send /quiz to make a new quiz
    And opening the old "Try it as a student" link answers "not found"
    # stateOf ready + quiz_share_codes.active false or expires_at past -> closed: true; /cq/:t/try 404s when closed.
    # A failed read of the code counts as open, as before.

  @e2e @quiz @web @config-gated @wip @draft @no-mock-driver @P3 @T116
  Scenario: An Urdu quiz on an English page reads in Nastaliq, and each answer row is one large tap target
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
  @e2e @quiz @web @config-gated @wip @draft @no-mock-driver @P1 @T117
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

  # ─────────────────────── The web child quiz: the bot API (ADDED 2026-10-05) ───────────────────────
  # Children play the class quiz on a web page; the portal forwards to the bot's /api/internal/wq/*
  # (x-api-key). These scenarios are the API contract the page relies on.
  # @no-mock-driver: the page and its /api/internal/wq/* calls are a browser's, and the mock lane drives inbound
  # WhatsApp only. The web quiz is live on sandbox and the web lane drives the page (tests/features/web/web-quiz-*.feature);
  # a scenario it fully proves names its web id below. Unit: bot/tests/quiz/web-quiz/*.test.js (fake Supabase, real
  # scoring, real one-attempt and self-test rules, real report scheduler).

  # @T983 was @T100 (duplicate of @T100 (line 2106 keeps it)); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @api @quiz @web @P1 @T983 @no-mock-driver
  Scenario: A returning child plays the class quiz on the web and the teacher's report is scheduled
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a teacher's class code whose children have played before
    When the page asks for the quiz by its code
    Then it gets the questions with their options, the right option, the "why", and picture links
    And it gets one name button per child of that teacher (first name and an animal), never a phone or a full name
    When the child taps their name and the page starts a session
    Then a share-link session is stored with no phone and a per-browser device reference
    And the code's use count goes up by one
    And the teacher's 12-hour class report is scheduled exactly as when a child joins in WhatsApp, once per code
    And no WhatsApp message is sent to anyone
    # web-quiz.service startSession -> increment_share_code_uses + video-quiz-report scheduleForShareCode. @wip.

  @api @quiz @web @P1 @T101 @no-mock-driver
  Scenario: A new child types their name, answers offline, and finishes with a score card
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a class code
    When a new child types a first name that matches a child already in the class
    Then the page is asked "is this you?" with that child's name button
    When the child says they are a different child
    Then a new student is stored with no phone, filed under the teacher
    When the page sends the answers in one batch, and then sends the same batch again
    Then each answer is stored once and the second batch is reported as already recorded
    When the page finishes the quiz
    Then the score is "N out of M" from the stored answers, with one star per right answer
    And the review lists each question, the child's pick, the right option and why
    And the child gets a challenge code to send a friend, the same code every time they finish
    But a child who answered fewer than half the questions is told the quiz is not finished
    # web-quiz.service recordAnswers (unique session+question) and finishSession (today's floors). @wip.

  @api @quiz @web @P1 @T106 @no-mock-driver
  Scenario: A child remembered on a phone plays the same teacher's next quiz in one tap
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a child finished one of the teacher's quiz links on this phone
    And the teacher sends a new quiz with a new code
    When the child taps "Play as" their name on the new quiz's page
    Then a session starts for the same child, with no phone and no name typed
    And the page is given the child's name button for the new code
    But a name button from a child the teacher never had is still unknown
    # web-quiz.service classChips accepts the chip minted on any of the child's earlier codes of this teacher. @wip.

  @api @quiz @web @P1 @T102 @no-mock-driver
  Scenario: The first finished attempt counts; a replay on another phone is practice
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a child who has finished the class quiz once
    When the same child starts it again on another phone
    Then the page is told the run will not count because it was finished elsewhere
    And on the same phone the page is told it was already finished
    And the class league table and the teacher's report keep the first finished score for a web quiz
    # one-attempt-per-child rule 'first_completed', chosen per class code by attemptRuleFor (the code's own web sessions). @wip.

  @api @quiz @web @P1 @T103 @no-mock-driver
  Scenario: The class league table
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given several children have finished, two with the same score, and the teacher has tried their own link
    When the page asks for the league table with the child's session
    Then children are ranked by score, tied children share a place, first names only
    And only the top 7 are listed, then how many more finished
    And the class average is shown, and the child's own place and score
    And the teacher's own run and friends who came through a challenge code are not in the table
    # web-quiz.service board -> video-quiz-report loadClassRows (self-tests and invited friends out). @wip.

  # The class table and the school league with the child home on (app_settings web_quiz_class_doors, off by default).

  # @T984 was @T1171 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @api @quiz @web @config-gated @wip @draft @P1 @T984 @no-mock-driver
  Scenario: With the child home on, a class child's card still leads to the class table and the school league
    Given app_settings "web_quiz_home_v3" and "web_quiz_class_doors" are true
    And a child of my class finishes my class quiz on the web page
    Then the folded score card shows "See my class" and "School league" under Share, and the ranked Next tile stays the one primary
    And the results screen keeps "See my class"
    When the child taps "See my class" or "School league"
    Then the class table or the school league opens, with the same rows as the quiz page's own class and league views
    But a friend who came through a challenge code, the teacher's own test run and a child no teacher's quiz has reached get neither button
    And a run on the shared watch quiz, or on a video code under it, gets neither button: its table is not the child's class
    And on the league, "Play and add points for <school>" reads as one line and is the one primary, and a sector code like "ict" reads "ICT"
    And on the class table, "Share the class table" is the one primary
    And with web_quiz_class_doors off the card, the results, the class table and the league are exactly as they are today
    # web-quiz-hub-door foldField -> {class_doors: true} (web-quiz-class-doors-flag on + ownClass, never the watch root);
    # web-quiz.service board + web-quiz-schools board -> class_doors; wq.js classDoors on foldCard + results, board, drawSchools.
    # unit: bot/tests/quiz/web-quiz/web-quiz-class-doors.test.js, dashboard/tests/web-quiz-class-doors.service.test.js. @wip.

  # @T985 was @T1172 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @api @quiz @web @config-gated @wip @draft @P1 @T985 @no-mock-driver
  Scenario: A class child's home has "My class" and "My school" under the Next tile
    Given app_settings "web_quiz_home_v3" and "web_quiz_class_doors" are true
    And a child of my class has played one of my class quizzes
    When the child opens their home page
    Then "My class" and "My school" sit side by side under the Next tile
    And they open the class table and the school league of the child's newest class quiz from a teacher
    But a child who has only played a friend's challenge or a library lesson sees neither, and a practice home shows neither
    And a newer run on the shared watch quiz, or on a video code under it, never takes the place of the class quiz
    And with web_quiz_class_doors off the home page is exactly as it is today
    # web-quiz-hub-home homeField -> {class_doors: {class, schools}} (web-quiz-class-doors-flag linksOf with the watch root, the hub's own history);
    # wq-home.js socialHtml. unit: bot/tests/quiz/web-quiz/web-quiz-class-doors.test.js, dashboard/tests/web-quiz-class-doors.service.test.js. @wip.

  # @T986 was @T1173 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @api @quiz @web @config-gated @wip @draft @P1 @T986 @no-mock-driver
  Scenario: The class table and the school league open in the child's language, titled with the child's class
    Given app_settings "web_quiz_class_doors" is true
    And an Urdu child of my class has played one of my English class quizzes
    When the child taps "My class" or "My school" on their home
    Then the class table or the school league opens in Urdu, because the link carries the home's language
    And Play from that table opens the quiz page itself, in the quiz's own language
    And the class table is titled with the child's own class when every child on it is in that class, else "Your class"
    And a viewer the table does not know sees today's title
    And a class field that is not a grade number (a word, a name) never becomes the title: the child sees "Your class"
    And when the shared watch quiz's setting cannot be read, no "See my class" or "My class" opens onto it: the doors stay closed
    And the shared watch quiz, and any code under it, has no class table: its board answers not found, on the page and the api; when its setting cannot be read it is read once more, and if it still cannot be read the board answers not found
    And the class table's and the league's share links carry the language of the page they were shared from
    But a link with no language, or with a language other than English or Urdu, opens in the quiz's language as today
    And with web_quiz_class_doors off every page, answer and link is exactly as it is today
    # web-quiz-class-doors-flag linksOf(.., lang) + web-quiz-hub-home (out.lang); web-quiz.service getQuiz -> class_doors,
    # board -> my_class + one_class; web-quiz.routes uiLangOf -> payload.ui_lang; wq.js LANG/UI_SWAP/quizPage, board title.
    # unit: bot/tests/quiz/web-quiz/web-quiz.service.test.js, web-quiz-class-doors.test.js, dashboard/tests/web-quiz-class-doors.service.test.js. @wip.

  # @T987 was @T1174 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @api @quiz @web @config-gated @wip @draft @P1 @T987 @no-mock-driver
  Scenario: A class table of more than one class lets the child see their own class; Play opens the quiz in the child's language
    Given app_settings "web_quiz_class_doors" is true
    And my class quiz's table holds children of class 3 and class 4, and the child viewing it is in class 3
    When the child opens the class table
    Then two chips sit under the title, "All" (on) and "Only Class 3"
    And "Only Class 3" shows only class 3, re-ranked, with the child's own place and class 3's average
    And no row ever carries a child's class
    And when the table is shown in a language other than the quiz's and the teacher has the same lesson open in that language, Play opens that quiz
    And with web_quiz_class_doors off, or a table of one class, the table is exactly as it is today
    # web-quiz.service board -> only {rows, you, finishers_n, class_avg_pct, more_n} + twin; web-quiz-schools board -> twin;
    # web-quiz-class-twin (web-quiz-hub lessonRefs); wq.js drawBoard chips + quizPage(twin).
    # unit: bot/tests/quiz/web-quiz/web-quiz.service.test.js, web-quiz-schools.test.js, dashboard/tests/web-quiz-class-doors.service.test.js. @wip.

  # @T988 was @T1175 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @web @quiz @config-gated @wip @draft @P2 @T988 @no-mock-driver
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

  @api @quiz @web @P2 @T104 @no-mock-driver
  Scenario: The teacher's preview never counts as a child
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the teacher's signed preview link
    When the teacher plays it
    Then the run is stored as the teacher's own test run and is never in the roster, the average or the league table
    And a preview link signed for another teacher is refused
    # p token -> quiz_sessions.user_id = teacher (the self-test marker). @wip.

  @api @quiz @web @P2 @T105 @no-mock-driver
  Scenario: The web quiz API is closed without its key or secret, and an old code is friendly
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the bot has no internal key
    Then every web quiz call is refused
    And a call without the right key is refused
    And an expired or switched-off code answers "expired" with the quiz language, so the page can say "ask your teacher"
    # requireInternalKey; web-quiz-token fails closed with no secret (503 web_quiz_off). @wip.

  @api @quiz @web @P1 @T107 @no-mock-driver
  Scenario: The quiz page names the teacher and the class the way the teacher's own texts do
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a teacher whose stored name carries a title, and children who finished the quiz typed their class
    When the quiz is fetched for the page
    Then the teacher is named exactly as the forwarded class message names them ("Teacher <name>", in the quiz language)
    And the class is the heading the teacher's report uses for this code
    But before anyone has finished the class is empty, never a guess
    # ADDED 2026-10-05: web-quiz.service getQuiz -> quiz-teacher-label teacherLabel + report loadClassRows().className. @wip.

  @api @quiz @web @P1 @T108 @no-mock-driver
  Scenario: A web quiz's report counts each child's first finish, for my class only
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given my class code's children play on the web page
    Then my report counts each child's first finished score, as the class league table does
    And the quiz itself is not changed, so another teacher's WhatsApp class on the same lesson video keeps counting each child's latest finish
    But my own preview on the web does not make my WhatsApp class a web class
    # CHANGED 2026-10-05: the rule is chosen per class code from that code's sessions (attemptRuleFor: a child session with a device_ref), never stored on quizzes.meta (a video-bank quiz is one row shared by every teacher). Unit: bot/tests/quiz/web-quiz/report-web-arm-first-finish.test.js. @wip.

  @api @quiz @web @P1 @T109 @no-mock-driver
  Scenario: The quiz page lists the options in the one order every other surface uses
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a quiz question whose options carry a stored display order
    When the quiz is fetched for the page
    Then the options come in that display order, the order the WhatsApp quiz and the teacher's answer key use
    And each option keeps its own letter, so the right answer, the feedback and the pictures stay with it
    # ADDED 2026-10-05: web-quiz.service questionPayload -> inDisplayOrder (video-quiz-render displayOrder). @wip.

  @api @quiz @web @wip @draft @P1 @T145 @unit-only
  Scenario: The quiz page shows the lesson video when the video bank's rows name another bucket of ours
    Given a video-bank quiz whose lesson video row names a different bucket on our own R2 endpoint
    And the same video key exists in this deployment's bucket
    When the quiz is fetched for the page
    Then the page gets a signed link to this deployment's copy of the video, so the lesson video shows before question 1
    But when that key is missing from this deployment's bucket, or the row names a host that is not ours, there is no video and the quiz starts at question 1
    # ADDED 2026-10-05: web-quiz-media presignVideo -> videoKey (path after the bucket segment, HEAD in our bucket). @wip.

  # Identity v2 (app_settings web_quiz_identity = "v2"): a child says the name they are called by and is
  # matched inside the ONE class my hand-out was for. Server: web-quiz.service startSession / getQuiz /
  # whoPlayed / fixWho / whoClass, web-quiz-identity (matcher + class resolver), web-quiz-identity-roster
  # (roster read + nonAttempters). Unit: bot/tests/quiz/web-quiz/web-quiz-identity-session.test.js,
  # web-quiz-non-attempters.test.js, web-quiz-identity.test.js; tests/setup/web-quiz-v2-identity-migration.test.js.

  @api @quiz @web @config-gated @wip @draft @P1 @T410 @no-mock-driver
  Scenario: A child of my class finds themselves by name and is never offered another child
    Given identity v2 is on and my class code is for my class 4-A
    When a child types the name they are called by
    Then the page asks "Are you <first name>?" with exactly one card: the first name as my list spells it and their animal
    And never a surname, a father's name, a list number or a second child
    When the child taps "Yes, it's me"
    Then they play as that child of my list, and the session carries the class 4-A
    And a child of my other class, or a child merged away from my list, is never a match on a 4-A code

  @api @quiz @web @config-gated @wip @draft @P1 @T411 @no-mock-driver
  Scenario: Two children of my class share a name, so the child is asked about themselves, never shown the other
    Given my class has two Alis with different full names, two Sanas with different fathers, and two Hinas with nothing else on file
    When a child types "Ali"
    Then they are asked their full name, and the answer leads to one card
    When a child types "Sana"
    Then they are asked their father's name, then, if they do not know it, the number on my class list
    When a child types "Hina" and does not know the number
    Then the page asks whether that is how their name is written, and the child can still play
    And a child imported twice into my class with the same father is one child, with one card

  @api @quiz @web @config-gated @wip @draft @P1 @T412 @no-mock-driver
  Scenario: A child my list does not have plays as a new child of this quiz, and I can add them or say who they are
    Given a child types a name my class 4-A does not have and says "Yes, that's my name"
    Then they play at once as a new child of this quiz, labelled 4-A
    When I open "Who played?" on my preview link
    Then that child is listed as not on my list, beside my class's children who have not played yet
    And when the typed name is near exactly one child who has not played, that child is suggested
    When I choose "This is <name>" from my class's names
    Then their finish moves onto that child of my list
    When instead I choose "Add to 4-A"
    Then the child joins my class 4-A and my list, and next time they are found by name

  @api @quiz @web @config-gated @wip @draft @P1 @T497 @no-mock-driver
  Scenario: A typed child I add to my class gets the next number on my list
    Given my class 4-A has 10 children numbered 1 to 10 and a child typed a name my list does not have
    When I choose "Add to 4-A" on my report
    Then the child joins 4-A as number 11, on the class list and on the child's own record
    And on the next quiz, when the child is asked the number on my list, 11 finds them
    But if another child took number 11 a moment before, this child gets the next free number instead, never the same one and never none

  @api @quiz @web @config-gated @wip @draft @P1 @T498 @no-mock-driver
  Scenario: The typed name I say is a child of my list is closed, not left as a second child
    Given a child typed a name my list does not have and finished the quiz
    When I choose "This is <name>" on my report
    Then their finish moves onto that child of my list
    And the typed record is marked as merged into that child and is no longer active
    But a child of my list, or a child enrolled in any class, is never merged this way

  @api @quiz @web @config-gated @wip @draft @P1 @T413 @no-mock-driver
  Scenario: My report knows who in my class has not played yet
    Given my class code is for 4-A and some of my children have finished
    When my report asks who has not played
    Then it lists the children of 4-A with no finish, by first name and list number, and how many the class has
    And it counts each child once by my report's own rule (the first finish on a web code, the latest on a WhatsApp code), and leaves out my own preview runs and friends my children invited
    And it reads the class, the sessions and the children once each
    But when the code's class is not known, it lists every finish as off-list and offers my classes to choose from

  # Web lane: web-quiz-child-page @WQ043 (identity.cjs) and teacher-report @TR03 (teacher-report.cjs). Driven by .claude/qa/web/features/web-quiz-child-page.cjs and .claude/qa/web/features/teacher-report.cjs.
  @api @quiz @web @config-gated @wip @draft @P1 @T414 @no-mock-driver
  Scenario: A quiz I teach to two sections asks the child the class, until I say which class it was for
    Given I teach 4-A and 4-B and my code was sent without a class
    When a child opens it
    Then the page asks "Which class are you in?" with 4-A and 4-B, and "My class is not here"
    And a child who chooses 4-B is matched inside 4-B only, and their card names the class they chose
    When I say which class the code was for
    Then the code is bound to that class, and the next child is not asked the class

  @api @quiz @web @config-gated @negative @wip @draft @P1 @T415 @no-mock-driver
  Scenario: Identity v2 off, an invited friend, or a database without the new column changes nothing that works today
    Given identity v2 is not switched on
    Then a child joins my class code exactly as before
    And a friend my child invited only types a name and plays as a new child, never meeting my class list, even when identity v2 is on
    And on a database where the code's class column is not added yet, the class comes from my quiz, my only class or the quiz's grade

  @api @quiz @web @wip @draft @P1 @T195 @no-mock-driver
  Scenario: The things a child counts or matches on my web quiz are colour pictures
    Given my quiz asks "How many apples are in the picture?" with a drawing of 12 apples
    When a child plays it on the web page
    Then the apples are drawn as colour pictures a child can count on a small phone
    And the same question sent on WhatsApp keeps the picture it has today
    And a row the question coloured on purpose ("the red row and the blue row") keeps its colour
    # web-quiz-figure draw() withColour -> vendor pictogram withPainter + pictures/color_glyphs.json (Fluent Emoji Flat, MIT). Unit: bot/tests/quiz/web-quiz/web-quiz-pictures.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T196 @no-mock-driver
  Scenario: A picture question whose options are emoji shows big picture tiles on my web quiz
    Given my quiz asks "Look at the pictures. Which one is a LEAF?" with the options 🌸 🍃 🌰 🥕
    When a child plays it on the web page, in English or in Urdu
    Then each option is a large colour picture tile, with no word under it that gives the answer away
    And options that are signs such as "=", "<" and ">" stay as they are
    # web-quiz.service questionPayload (pictures.emojiNoun -> pic {kind:pictogram, unnamed}). Unit: bot/tests/quiz/web-quiz/web-quiz-pictures.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T197 @no-mock-driver
  Scenario: A question with picture options does not show the options twice on my web quiz
    Given my video quiz has a question whose two options are pictures
    And on WhatsApp the child also gets one collage of both pictures with their words written in
    When a child plays it on the web page
    Then the child sees the two picture options once, as the answer tiles, and no collage above them
    And a question that has its own picture to compare with ("Which picture goes with this one?") still shows that picture
    # web-quiz.service questionImageOf (grid never the question picture when option_images exist). Unit: bot/tests/quiz/web-quiz/web-quiz-pictures.test.js. @wip.

  @api @quiz @web @wip @draft @P2 @T198 @no-mock-driver
  Scenario: Pictures on my web quiz are big enough on a small phone
    Given my quiz has a one-bar fraction picture and a picture question with three options
    When a child plays it on a phone 360 pixels wide
    Then the fraction bar is drawn tall enough to count its parts
    And the third picture option sits in the middle of its row, with no empty space beside it
    And the button that makes a picture bigger is a small icon at the side of the picture, never covering it
    # web-quiz-figure forPage (fraction_bar barHeight); wq.js figureHtml zoom icon, wq.css .wq-pgrid odd tile. Unit: web-quiz-pictures.test.js, dashboard/tests/web-quiz-page-pictures.service.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T228 @no-mock-driver
  Scenario: Picture options that look almost the same are shown close up on my web quiz
    Given my video quiz asks "Which picture goes with this one?" with three pictures of the same grey bin
    And the bins differ only in what is piled on top: glass, food scraps, plastic bags
    When a child plays it on a phone 360 pixels wide
    Then each picture option shows only the part where the pictures differ, filling its tile
    And pictures that differ as wholes, and a question about size or how many, are shown whole
    # web-quiz-picture-zoom differenceBox/zoomFor/crop; web-quiz.service questionPayload (&z=1) + media(z); wq.js picHtml img.wq-z. Unit: bot/tests/quiz/web-quiz/web-quiz-picture-zoom.test.js, dashboard/tests/web-quiz-page-pictures.service.test.js. @wip.

  @api @quiz @web @wip @draft @P2 @T199 @no-mock-driver
  Scenario: Pictures on my web quiz wear my organisation's colours
    Given my organisation's web quiz is set to its own brand colours
    When a child plays a question with a drawn picture, such as a fraction bar or a clock
    Then the picture's main colour and its lines use the brand's colours, and the marks for right and not yet keep their usual colours
    # wq.css .wq-svg svg (--amber/--amber-soft/--navy -> --brand/--brand-l/--brand-ink, !important over the inline palette). Unit: dashboard/tests/web-quiz-page-figure-theme.service.test.js. @wip.
  @api @quiz @web @wip @draft @P2 @T201 @no-mock-driver
  Scenario: Graphs and place-value blocks on my web quiz are big enough for a child to read on a phone
    Given a quiz question with a drawn graph or a place-value mat of hundreds, tens and ones blocks
    When a child plays it on the web page on a phone
    Then the graph's numbers and labels are big enough to read without zooming
    And the place-value blocks are stacked so the tens rods are wide enough to count
    And the WhatsApp picture and the lesson plan drawing stay as they were
    # web-quiz-figure forPage (graph width 380; base_ten blocks stack:true, vendor SYNC.md 3.32), draw() falls back to the stored spec. Unit: bot/tests/quiz/web-quiz/web-quiz-figure-phone.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T202 @no-mock-driver
  Scenario: A matching question on my web quiz lets the child join each pair
    Given a quiz question that asks the child to match animals to their sounds, written for WhatsApp with answers like "A-1, B-2, C-3"
    When a child plays it on the web page
    Then the child sees each animal's picture with its letter and taps it, then taps its sound
    And the child is marked right only when every pair is joined correctly
    And the WhatsApp quiz still asks it with the lettered picture and the coded answers
    # web-quiz-figure matchItem (decodes the coded options + key from media.figure match); web-quiz-items webOf fallback (E2 + grader); figureFor null for it; wq.js left tile picture. Unit: bot/tests/quiz/web-quiz/web-quiz-match-codes.test.js, dashboard/tests/web-quiz-page-match-pictures.service.test.js. @wip.

  @api @quiz @web @wip @draft @P2 @T240 @no-mock-driver
  Scenario: English words inside my Urdu web quiz keep normal spacing
    Given an Urdu quiz whose "more videos" list has an English lesson title like "Life Cycle of a Hen"
    When a child opens the list, or types their name in English letters in the Urdu name box
    Then the English words sit at their usual distance apart, with no wide gaps between them
    And the Urdu words around them keep the wider Urdu spacing
    And a class label like "3-B" inside an Urdu line never shows as "B-3"
    # wq.js render() latinRuns (Urdu pages: a run of 2+ Latin words -> span.wq-lat lang=en) + latinBox (name box lang=en while Latin); wq.css html[lang=ur] .wq-lat / .wq-input[lang=en] sans + word-spacing normal; a digit+Latin atom (3-B) is marked too and .wq-lat is isolated ltr. Unit: dashboard/tests/web-quiz-urdu-latin.service.test.js. @wip.

  @api @quiz @web @wip @draft @P2 @T241 @no-mock-driver
  Scenario: Numbers on my Urdu web quiz are written one way, as on the class register
    Given an Urdu quiz for a class whose register lists roll numbers
    When a child types a roll number, and later sees question counters and the score
    Then the roll number keys, the typed number and every count and score use the digits 0-9, as the register does
    # wq.js digitsFor() returns 0-9 on every page (it was the only screen with Urdu digits). Unit: dashboard/tests/web-quiz-roll.service.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T242 @no-mock-driver
  Scenario: My Urdu web quiz names a child the same way on every screen
    Given an Urdu quiz for a class whose list has the child's name in Urdu as well as in English letters
    When the child confirms who they are, finishes, and opens the class league
    Then "Are you...?", the scorecard, the league and a friend's challenge all show the Urdu spelling from the list
    And an English quiz still shows the name in English letters
    # web-quiz.service shownNames (Roster.displayName: student_name_urdu on an Urdu quiz) on the session child (start + resume), E5 card, E6 rows, challengeOf. Unit: bot/tests/quiz/web-quiz/web-quiz-urdu-name.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T170 @no-mock-driver
  Scenario: The recorded "why" of a web quiz question is its reason, never praise
    Given a quiz question whose correct-answer feedback is only "Well done!" and whose explanation gives the reason
    When the read-aloud clips are published
    Then the "why" clip says the explanation, and no clip says "Well done!" or «شاباش!»
    And praise in front of a reason is cut off and the reason is kept
    And a web item's own why is voiced, not its praise line
    # ADDED 2026-10-05: web-quiz-publish.service whyText/withoutPraise; the page plays the why clip after a wrong answer too. @wip.

  @api @quiz @web @wip @draft @P1 @T171 @no-mock-driver
  Scenario: A web quiz records its clips on first open, including the feedback for each wrong option
    Given a web quiz whose read-aloud clips are missing or of an older voice version
    When its quiz page is first opened
    Then its clips are published once in the background, and the page is not kept waiting
    And the feedback for each wrong option is recorded on that option's slot
    And that feedback is recorded without option letters, "the correct answer is", praise, or a short cheer after the reason
    And a complete publish is stamped with the voice version so it is not redone, while a partial one is retried later
    # ADDED 2026-10-05: web-quiz-publish ensureQuizAudio (in-process dedupe, 15 min retry), PARTS_FB xa..xd, meta.web.audio_v; getQuiz calls it unawaited. @wip.

  @api @quiz @web @wip @draft @P2 @T172 @unit-only
  Scenario: A web quiz's clips are stored small, so a child's data goes further
    Given the voice vendor returns a clip at about 57 kbps
    When the read-aloud clips are published
    Then each clip is stored as mono Opus at 24 kbps (about 10 KB for a 3.5-second line), with the same words heard
    And a quiz recorded in the older format gets the small clips on its next open

  @api @quiz @web @wip @draft @P1 @T173 @unit-only
  Scenario: A web quiz's clips are recorded by the worker when the teacher is handed the web link
    Given the web quiz is on for a teacher
    When the teacher is handed a quiz's web link (after a lesson, or "send to my class" for a video quiz)
    Then a quiz_web_audio job is put on the quiz queue for that quiz, once per voice version
    And the worker records the quiz's clips several at a time and skips a quiz already recorded
    And opening the page asks for the same job (the backfill for older quizzes), never recording in the page's own process
    But if the queue cannot take the job, the clips are recorded where it was asked
    And at most 2 clip jobs run at once on a worker replica, so a teacher's quiz generation always has quiz slots free
    And a job whose clips failed is tried again after 2, 4, 8 and 15 minutes, and the quiz is never marked recorded while clips are missing
    # ADDED 2026-10-06: web-quiz-publish requestQuizAudio/runQuizAudioJob, CLIP_WORKERS 4; web-quiz-link quizLink({quizId}); sqs-worker case quiz_web_audio. @wip.
    # ADDED 2026-10-06: web-quiz-publish compactClip (bundled ffmpeg; original kept if it fails), CLIP_FORMAT in the key, AUDIO_VERSION 3. @wip.

  @e2e @quiz @wip @draft @config-gated @P1 @T100
  Scenario: With the web quiz switched on for me, the message I forward opens the quiz page instead of a WhatsApp chat
    Given the web quiz is switched on and I am one of the teachers it is on for
    When I make a class quiz for one of my lessons and receive the message to forward to my class
    Then the message is word for word the one I would get today, except that its link opens the quiz page (…/q/<code>)
    And the PDF's caption, which only I see, carries a link to try the quiz page myself before I forward it
    And a child who taps "Invite a friend" forwards the same kind of link
    But when the web quiz is off, or I am not on its list, every link is the WhatsApp one as before, and the caption has no preview line
    # ADDED 2026-10-05: web-quiz-link quizLink(code, {teacherUserId, whatsapp}) at the three link builders
    # (video-quiz-share deliverClassLink, transcript-quiz-handoff sendHandoff, video-quiz-invite
    # handleInviteButton). app_settings web_quiz_enabled + web_quiz_teachers ("all" or user ids), fail closed;
    # base = WEB_QUIZ_BASE_URL else PORTAL_URL. previewLink() adds tqWebPreview to the caption only when the
    # token module signs one. The code is the same in both channels, so QUIZ-<code> still works in WhatsApp.
    # Unit: tests/quiz/web-quiz-link.test.js. @wip.

  # @T989 was @T107 (duplicate of @T107 (line 1851 keeps it)); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @api @quiz @web @wip @draft @P1 @T989 @unit-only
  Scenario: A web-arm quiz carries web items written from its own source, and WhatsApp is unchanged
    Given the web quiz is switched on for me and app_settings "web_quiz_items_v2" is true
    When my class quiz is made from my lesson
    Then each question may carry a web item beside it (quiz_questions.media.web)
    And every web item names the moment of my lesson it tests, and that quote is found in my transcript or lesson plan
    And a web item whose quote is missing, off the question's topic, or fails the maths or Urdu address checks is not kept
    And the question's own WhatsApp fields are exactly what they would have been without the web item
    # web-quiz-items.js maybeAttach (one call after the quiz is final; never fails a quiz), wired in
    # transcript-quiz-generate process() before the insert. Flag absent = no call, no media.web.
    # Unit: bot/tests/quiz/web-quiz/web-quiz-items.test.js, tests/quiz/web-quiz-items-generate.test.js. @wip.

  # @T990 was @T108 (duplicate of @T108 (line 1860 keeps it)); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @api @quiz @web @wip @draft @P1 @T990 @no-mock-driver
  Scenario: A child plays picture, listen, order and match questions on the web
    Given a web quiz whose questions carry web items
    When the page loads the quiz
    Then each question shows its type, its own options (pictures with spoken names where it has them) and what the voice reads
    And the source of a question is named by its time or lesson section, never by the classroom words
    When the child puts the steps of an order question in the right order
    Then the answer is right only in that order, and the review shows the order
    # web-quiz.service questionPayload (WebItems.webPayload), recordAnswers (WebItems.isCorrect), finishSession (keyFor). @wip.

  @api @quiz @web @wip @draft @P2 @T178 @no-mock-driver
  Scenario: Jugnu comes alive only at the moments that matter, so a child's data goes on the quiz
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
  @api @quiz @web @wip @draft @P1 @T992 @no-mock-driver
  Scenario: No Urdu line sits on another on any quiz screen
    Given a web quiz in Urdu with long questions, numbers, fractions and English words in its questions and reasons
    When the child plays it to the end on a small phone and on a large phone
    Then no line of Urdu touches the line above or below it, and no letter, badge or animal spills out of its button, chip or card
    And there is a clear space between words
    # wq.css html[lang=ur] rules (word-spacing on body and buttons, line-heights, emoji/icon line boxes, feedback width).
    # Unit: dashboard/tests/web-quiz-urdu-font.service.test.js; screen-by-screen measure in the PR. @wip.

  @api @quiz @web @wip @draft @P2 @T161 @no-mock-driver
  Scenario: A tap anywhere on the lesson video starts it, and a video with no poster is not a dark box
    Given a web quiz with a lesson video
    When the child sees the video screen
    Then the video box shows Jugnu and a big play button when the video has no poster, or the poster when it has one
    When the child taps anywhere on the box
    Then the video starts, the cover goes away and the video's own controls take over
    # wq.js video() .wq-vcover. Unit: dashboard/tests/web-quiz-page-video.service.test.js. @wip.

  @api @quiz @web @wip @draft @P2 @T189 @no-mock-driver
  Scenario: The web quiz plays the lighter web copy of a lesson video when one exists
    Given a video-bank lesson has a web copy beside it (the same picture, its sound stored smaller)
    When a child opens that lesson's quiz on the web
    Then the page plays the web copy and the size the child sees is the web copy's size
    And a lesson with no web copy plays the original, and WhatsApp always sends the original
    # web-quiz-media presignVideo (<key>_web.mp4 preferred). Unit: bot/tests/quiz/web-quiz-publish.test.js. @wip.

  # Web lane: web-quiz-child-page @WQ190 (audio.cjs reads web_quiz.page_open iab from the bot log). Driven by .claude/qa/web/features/web-quiz-child-page.cjs.
  @api @quiz @web @P2 @T163 @no-mock-driver
  Scenario: The page records whether it was opened in WhatsApp's in-app browser
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a child opens the web quiz in WhatsApp's own browser, or in the phone's browser
    When the page reports that it opened
    Then the log keeps iab as 1 for WhatsApp's browser and 0 for the phone's browser
    # web-quiz.service cleanEvent. Unit: bot/tests/quiz/web-quiz/web-quiz.service.test.js (E8 iab). @wip.

  @api @quiz @web @wip @draft @config-gated @P1 @T164 @no-mock-driver
  Scenario: The message I forward for the web quiz says the child is asked only their name
    Given the web quiz is on for me
    When I get my class quiz and its message to forward
    Then the message carries the web link and says the child will be asked their name first, in the quiz's language
    And when the web quiz is off for me, the message carries the WhatsApp link and still says name and class, exactly as before
    # transcript-quiz-handoff: the link and the text are chosen together (tqStudentMessageWeb vs tqStudentMessage).
    # Unit: tests/quiz/web-quiz-forward-message.test.js, tests/quiz/web-quiz-link.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T190 @no-mock-driver
  Scenario: The phone's Back button inside WhatsApp's browser never throws a child out of the quiz by accident
    Given a child is playing the web quiz in WhatsApp's in-app browser
    When the child presses Back on a side screen (who is playing, the share screen, the league table, history, today)
    Then the page goes back to the screen the child came from
    When the child presses Back on a question
    Then the page stays, says the answers are saved, and a second Back leaves
    And on the landing, the results and the scorecard Back leaves the page as before
    # wq.js navArm/navBack (one history entry, added on a tap). Unit: dashboard/tests/web-quiz-page-inapp.service.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T191 @no-mock-driver
  Scenario: Sharing the scorecard to the class group keeps classmates in the teacher's report
    Given a child has finished the web quiz and sees the scorecard in a browser with no share menu
    When the child taps "Share to class group"
    Then WhatsApp opens with the score line and the CLASS link, in the same view
    When the child taps "Challenge a friend"
    Then WhatsApp opens with the child's own challenge link, and "Copy the message" is there if WhatsApp does not open
    # wq.js card() classUrl vs chalUrl. Unit: dashboard/tests/web-quiz-page-inapp.service.test.js. @wip.

  @api @quiz @web @wip @draft @P2 @T192 @no-mock-driver
  Scenario: A reload in the middle of the lesson video carries on where it was
    Given a child is watching the lesson video on the web quiz
    When the page reloads (or the child comes back to the link)
    Then "Continue" takes the child back to the video at the point it reached, with no name to pick again
    And a video the child skipped or finished does not come back; the questions do
    # wq.js video() S.vt/S.vdone + resume(). Unit: dashboard/tests/web-quiz-page-inapp.service.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T193 @no-mock-driver
  Scenario: After the quiz, a child watches another lesson video and takes its quiz without leaving the page
    Given a child has finished a web quiz whose class has a grade
    When the child taps "Watch another video" on the results, the scorecard or the "today" screen
    Then the page lists up to 8 lessons of the class's grade, the quiz's subject first, each with its title, minutes and size, a poster or a subject picture, and "Done" on lessons the child already finished
    When the child picks a lesson
    Then the same view opens that lesson's quiz, plays its video first and then its questions, as the same child with no name to pick
    And the score joins the child's history
    And Back on the list returns to the scorecard
    # web-quiz-videos.js list/start (E11/E12), wq.js moreVideos/pickVideo/handover. @wip.
    # Unit: bot/tests/quiz/web-quiz/web-quiz-videos.test.js, dashboard/tests/web-quiz-page-more.service.test.js.

  @api @quiz @web @wip @draft @P1 @T194 @no-mock-driver
  Scenario: A lesson picked from "Watch another video" keeps the teacher's name and sends the teacher no extra report
    Given a child of my class picks a lesson from "Watch another video"
    Then that lesson plays under ONE code for my class and that video, made the first time a child of my class picks it, carrying my name
    And every later child of my class who picks it plays under the same code, with its own league table
    And no 12-hour report is scheduled for that code, because I did not send it
    And a friend's challenge code still counts toward the class it came from, as before
    # web-quiz.service resolveCode (collapse only with an inviter) + startSession (from_st; no schedule for a "more videos" code). @wip.

  @api @quiz @wip @draft @config-gated @P1 @T130 @unit-only
  Scenario: With the author gates on, every quiz question carries the moment of my lesson that holds its answer
    Given app_settings "quiz_author_gates_v2" is true
    When my class quiz is made from my lesson (a recording, a K-5 lesson plan or a 6-12 lesson plan)
    Then every question is written with a quote of the moment in my lesson that carries its answer
    And a question is re-written on my lesson's own example when its quote is missing, is not in my lesson, is itself a question, shares no word or number with the answer, or quotes numbers that are neither the answer's nor the question's
    And a question the re-write still cannot ground is left out of the quiz, never sent as it was
    And how many questions were refused, re-written, left out or kept is recorded on the quiz
    And with the setting off, the quiz is made exactly as before
    # transcript-quiz-source-fidelity.js (the gates) + transcript-quiz-generate runSourceFidelity (one targeted
    # rewrite, then the salvage); counts in quizzes.meta.source_fidelity. Applies to the WhatsApp rows, so to both arms.
    # Unit: tests/quiz/quiz-source-fidelity.test.js, tests/quiz/quiz-source-fidelity-generate.test.js. @wip.

  @api @quiz @wip @draft @config-gated @P1 @T131 @unit-only
  Scenario: With the author gates on, a grade 1-2 question is short enough for a beginning reader
    Given app_settings "quiz_author_gates_v2" is true
    And my lesson is for grade 1 or 2
    When my class quiz is made
    Then no question is longer than 8 words, and a longer one is re-written shorter
    # STEM_TOO_LONG_G12 in transcript-quiz-source-fidelity.js; the web page voices the stem (read.stem). @wip.

  @api @quiz @wip @draft @config-gated @P2 @T132 @unit-only
  Scenario: With the author gates on, a slip in my lesson is not taught to the children
    Given app_settings "quiz_author_gates_v2" is true
    And something said in my lesson about a fact was wrong
    When my class quiz is made
    Then the question tests the correct fact and quotes the moment the correct fact was said
    And the slip is recorded on the quiz for my report to use later, and nothing in my report changes yet
    # teaching_error per question -> quizzes.meta.source_fidelity.teaching_errors [{question, said, correct, quote}]. @wip.

  @api @quiz @web @P1 @T110 @no-mock-driver
  Scenario: A question that sends the child to a picture it does not have is left out of my web quiz
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given my web quiz has four questions
    And one says "Look at the pictures. Which one is a leaf?" but has no picture, no figure and no picture options
    When a child opens the quiz from my link
    Then the child plays three questions, and the score and the "answered at least half" rule count three
    And a question that says "Look at the picture" and has its own picture is played with the picture
    # web-quiz.service loadQuestions (playable: quiz-picture-words pointsAtPicture + hasPicture). Unit: bot/tests/quiz/web-quiz/web-quiz.service.test.js, tests/quiz/quiz-picture-words.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T111 @no-mock-driver
  Scenario: The recorded voice on my web quiz says plain words, never maths code
    Given a question "What is $\frac{3}{4}$ of 8?" whose web item reads it as "What is three quarters of eight?"
    When the read-aloud clips for my quiz are recorded
    Then the question clip says "What is three quarters of eight?" and each option clip says that option's spoken words
    And a question with no web item is read from its own text with the maths written as words
    And when a question's words change, the next recording says the new words
    # web-quiz-publish.service partsFor (read.stem / read.opts, mathToText fallback), audioKey (hash of the words). Unit: tests/quiz/web-quiz-publish.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T165 @no-mock-driver
  Scenario: With my class list, my quiz children are the children on my list
    Given app_settings "web_quiz_roster_id" is true and I keep a class list with roll numbers
    When a child of my class opens my quiz link, types their roll number and confirms their first name
    Then the child plays as the child on my class list, not as a new name
    And my report shows the name and class from my class list, counting each child's first finished score
    And the quiz page never receives my class list: one roll number answers with at most three first names and their animals
    But with the switch off, or without a class list, children pick or type their names as before
    # ADDED 2026-10-05: web-quiz-roster.js (rosterOn, loadRoster, byRoll, byName, nearName); web-quiz.service getQuiz cls.roster + startSession body.roll / roster chips. Unit: bot/tests/quiz/web-quiz/web-quiz-roster.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T212 @no-mock-driver
  Scenario: A child of one of my classes is never offered as a child of my other class
    Given app_settings "web_quiz_roster_id" is true and I keep class lists "3-B" and "5-A"
    When I send a grade 3 quiz and a child types a roll number or a name only "5-A" has
    Then no "5-A" child is offered: the roll number is unknown and the typed name is a new child
    When I send a grade 2 quiz (no list matches the grade)
    Then the child first taps their class, or "My class is not here", and only that class is searched
    And "Is this you?" asks about one child at a time with "Yes, it's me" and "No, I'm someone else", never two "Yes" buttons
    And when two children of the class share a first name, each card shows that child's roll number
    # ADDED 2026-10-06: web-quiz-roster.js pickList / onlyList; web-quiz.service oneClass (quizzes.list_id, grade), which_class 409, body.list; wq.js whichClass + one-at-a-time isThisYou. Unit: bot/tests/quiz/web-quiz/web-quiz-roster.test.js, dashboard/tests/web-quiz-roll.service.test.js. @wip.

  @api @quiz @web @wip @draft @P1 @T210 @no-mock-driver
  Scenario: On my own preview link I see who played and can fix a child who typed a name not on my list
    Given app_settings "web_quiz_roster_id" is true, I keep a class list, and a child typed "Dansh" instead of giving a roll number
    When I open my preview link and tap "Who played?"
    Then I see each counted child by first name and roll number only, with "Dansh" first and marked "Not on your class list"
    When I tap "Set roll no." for "Dansh", type 12 and confirm "Is this Danish?"
    Then that play becomes Danish's, and my report shows Danish with the class list's name and class
    And if Danish had already finished, my report keeps Danish's first finish
    But nobody without my preview link can see or change the list
    # ADDED 2026-10-05: web-quiz.service whoPlayed / fixWho (E11, signed p token), routes /api/internal/wq/who + /who/fix. Unit: bot/tests/quiz/web-quiz/web-quiz-who-played.test.js. @wip.

  # Web lane: web-quiz-child-page @WQ051 and @WQ050 (teacher.cjs). Driven by .claude/qa/web/features/web-quiz-child-page.cjs.
  @api @quiz @web @wip @draft @P2 @T213 @no-mock-driver
  Scenario: My "Who played?" tells me first how my class did and who has not played
    Given app_settings "web_quiz_roster_id" is true and the quiz is for my class list of 30
    When 12 children have finished and I open "Who played?" on my preview link
    Then I see "12 of 30 played", the class average, and the question most children missed
    And I see who on my list has not played yet, by first name and roll number only
    And my preview link's pages say "FOR TEACHERS" and do not greet me like a child
    # ADDED 2026-10-06: web-quiz.service whoPlayed summary / not_played / hardestQuestion; wq.js teacherLanding + whoPlayed; web-quiz-brand subTeacher. Unit: bot/tests/quiz/web-quiz/web-quiz-who-played.test.js, dashboard/tests/web-quiz-who-played-page.service.test.js, dashboard/tests/web-quiz-teacher-landing.service.test.js. @wip.

  # Web lane: web-quiz-child-page @WQ052 (teacher.cjs) and @WQ047 (identity.cjs). Driven by .claude/qa/web/features/web-quiz-child-page.cjs.
  @api @quiz @web @wip @draft @P2 @T211 @no-mock-driver
  Scenario: A child's practice round never shows a score the class league does not keep
    Given a child already finished my quiz once
    When the child plays it again, on this phone or another, and finishes
    Then the child's card says it is a practice round and shows the first score, which is the one my report and the league keep
    And sharing the card shares the first score
    # ADDED 2026-10-05: web-quiz.service finishSession card.practice + card.kept; wq.js card(). Unit: web-quiz-roster.test.js, dashboard/tests/web-quiz-practice-card.service.test.js. @wip.
  @api @quiz @wip @draft @config-gated @P1 @T121 @unit-only
  Scenario: With the author gates on, a question that is wrong, unanswerable or about the teacher is rewritten, never sent
    Given app_settings "quiz_author_gates_v2" is true
    When my class quiz is made from my lesson
    Then a question whose sum the key does not answer, or whose explanation does a sum wrong, arrives at a wrong option, or claims a regroup no column needs, is rewritten before it is sent
    And a question that points at a picture (the picture, the clock, the bar, the box, تصویر, خانے) is sent only with that picture, and the picture carries every number the question uses
    And a question about what the teacher said, did or thought, or a letter question with a digit or an English letter among its options, is rewritten
    And a question whose explanation says the lesson never gave its answer is rewritten
    And a key that is only the closest option, not a fully correct answer, is flagged by the blind solve and rewritten
    And a web item whose read-aloud text starts with an option letter ("A: …") plays as its row instead
    And with the setting absent or false, the quiz is made exactly as before
    # quiz-author-gates-v2.js questionErrors, wired in transcript-quiz-validator validate() (q-named complaints -> the
    # existing targeted rewrite); STRICT_KEY_RULE in transcript-quiz-key-verify; readTextFaults in web-quiz-items normaliseItem.
    # Unit: tests/quiz/quiz-author-gates-v2.test.js. @wip.

  @api @quiz @wip @draft @config-gated @P1 @T220 @unit-only
  Scenario: With the author gates on, a question that is only too long or uses a word the class said in English letters never costs my class the quiz
    Given app_settings "quiz_author_gates_v2" is true
    And my lesson is for grade 2 and the quiz writer keeps a question longer than eight words
    When my class quiz is made from my lesson
    Then that question is shortened if it can be, and otherwise sent as it is and counted, never left out
    And in an Urdu quiz a technical word written in Urdu letters, or Urdu written in English letters, is named on its own question, repaired in place, and the quiz is sent whatever the repair leaves
    And with the setting absent or false, the quiz is made exactly as before
    # transcript-quiz-validator termScriptErrors (URDU_TRANSLITERATED / URDU_ROMAN), generate IN_PLACE_FAULT + isSoft,
    # runSourceFidelity kept_soft. Unit: tests/quiz/quiz-author-gates-translit-soft.test.js, quiz-author-gates-fail-soft.test.js. @wip.

  @api @quiz @wip @draft @config-gated @P1 @T221 @unit-only
  Scenario: With the author gates on, a wrong answer the quiz cannot afford to lose is replaced by a new question from my lesson
    Given app_settings "quiz_author_gates_v2" is true
    And the checks find more wrong answers than the quiz can leave out and still keep six questions
    When my class quiz is made from my lesson
    Then one call writes a new question for each of those places from another moment of my lesson
    And each new question is checked like every other before it is sent
    And my class gets the quiz; it is refused only when the new questions are wrong too, with that reason recorded
    And with the setting absent or false, the quiz fails exactly as before
    # transcript-quiz-generate replaceFromSource, used by runSourceFidelity, runKeyCheck and runKeyVerify; REPLACE_RULE in
    # transcript-quiz-rewrite. Unit: tests/quiz/quiz-author-gates-fail-soft.test.js. @wip.

  @api @quiz @wip @draft @config-gated @P2 @T222 @unit-only
  Scenario: With the author gates on, one question never gives away the answer to a later one
    Given app_settings "quiz_author_gates_v2" is true
    And something the child reads before a later question states its answer: an earlier question, its right option, its explanation, or the feedback on one of its wrong options
    When my class quiz is made from my lesson
    Then the later question is rewritten to ask about a different fact of my lesson, and the request names both questions
    And a number or a fraction counts when it is stated with the later question's own numbers ("19 - 7 = 12" before "Subtract 7 from 19")
    And the same question asked twice with the answer in other words counts too
    And once every step has written its questions, a give-away that is an aside in the earlier question's explanation or feedback is taken out, keeping both questions
    And a give-away still left gets one more rewrite, else the later question is left out while the quiz keeps at least six
    And at six questions it is still sent, with the give-away counted; the quiz is never refused for it
    And a wrong option, a word for a kind of thing named in passing ("a structural adaptation"), or a line that lists every option is not treated as a give-away
    And with the setting absent or false, the quiz is made exactly as before
    # transcript-quiz-answer-leaks answerLeakErrors (ANSWER_LEAK), wired in transcript-quiz-validator validate();
    # generate LEAK_FAULT (soft, re-asked in place) and finalLeakRepair (trimLeakAsides first) after the last repair (meta.answer_leaks);
    # LEAK_REPAIR in transcript-quiz-rewrite.
    # Unit: tests/quiz/quiz-author-gates-answer-leak.test.js, tests/quiz/quiz-author-gates-cross-item-leaks.test.js. @wip.

  @api @quiz @wip @draft @config-gated @P2 @T223 @unit-only
  Scenario: With the author gates on, a question asks about the idea, not about what the lesson said
    Given app_settings "quiz_author_gates_v2" is true
    And a question begins "The lesson mentioned that…" or asks "according to the lesson"
    When my class quiz is made from my lesson
    Then the same question is sent asking about the idea itself, with the same answer
    And if that repair does not take the quiz is still sent, with the fault counted
    And a word problem set in a class, a question about a story, or the moral of a story is left alone
    And with the setting absent or false, the quiz is made exactly as before
    # transcript-quiz-meta-stem metaStemError (META_STEM), wired in transcript-quiz-validator validate();
    # generate META_FAULT (soft, in place); META_REPAIR in transcript-quiz-rewrite.
    # Unit: tests/quiz/quiz-author-gates-meta-stem.test.js. @wip.

  @api @quiz @wip @draft @config-gated @P2 @T224 @unit-only
  Scenario: With the author gates on, a named character in my lesson keeps their own words
    Given app_settings "quiz_author_gates_v2" is true
    And my lesson plan says "Ahmed WAS WRITING his letter, the phone rang"
    When my class quiz is made from my lesson
    Then a question built on that sentence says "his letter", not "their letter"
    And a pronoun about me, the teacher, is still never sent ("She says…" becomes "The teacher says…")
    And with the setting absent or false, the quiz is made exactly as before
    # transcript-quiz-named-pronouns namedAntecedent; lp-quiz-digest degender/carry/lessonExcerpts { authorGates };
    # transcript-quiz-pedagogy genderedTeacherForms { authorGates }. Unit: tests/quiz/quiz-author-gates-named-pronouns.test.js. @wip.

  @api @quiz @wip @draft @config-gated @P2 @T225 @unit-only
  Scenario: With the author gates on, a "why" question's answer gives the lesson's own reason
    Given app_settings "quiz_author_gates_v2" is true
    And a question asks why or how, and its answer gives a reason whose words my lesson never says
    When my class quiz is made from my lesson
    Then that question is rewritten on what my lesson says, or left out, or replaced from another moment of my lesson
    And an answer in Urdu is not held to this word check
    And with the setting absent or false, the quiz is made exactly as before
    # transcript-quiz-source-fidelity inventedReason (SOURCE_QUOTE_NO_REASON) in questionFaults, run by runSourceFidelity.
    # Unit: tests/quiz/quiz-source-fidelity-reason.test.js. @wip.

  @api @quiz @wip @draft @config-gated @P2 @T226 @unit-only
  Scenario: With the author gates on, a question never offers two options of the same amount
    Given app_settings "quiz_author_gates_v2" is true
    And a question's right answer is "4/8" and one of its wrong options is "1/2"
    When my class quiz is made from my lesson
    Then that question is rewritten so every wrong option is a different amount
    And a question that asks for the lowest or simplest form keeps its equal fractions, because only one is in lowest form
    And with the setting absent or false, the quiz is made exactly as before
    # transcript-quiz-validator equalValueOption (q-named "duplicate options" -> the distinct-options rewrite).
    # Unit: tests/quiz/quiz-author-gates-equal-options.test.js. @wip.

  @api @quiz @wip @draft @config-gated @P1 @T227 @unit-only
  Scenario: With the author gates on, my class never loses the quiz because of faults that ship anyway
    Given app_settings "quiz_author_gates_v2" is true
    And the last attempt left one question with a real fault and four questions with only a soft fault, such as "He" in a word problem about a child in the story
    When my class quiz is made from my lesson
    Then only the question with the real fault is left out, and the other seven are sent with their soft faults counted
    And "Bunty has 20 toys. He lifts 7 onto the shelf." is not read as being about me, the teacher
    And with the setting absent or false, the quiz is made exactly as before
    # transcript-quiz-generate salvageWithoutBadFigures (isSoft skip, v2); transcript-quiz-named-pronouns lookback in
    # transcript-quiz-pedagogy. Unit: tests/quiz/quiz-author-gates-fail-soft.test.js, quiz-author-gates-named-pronouns.test.js. @wip.

  # @T993 was @T242 (duplicate of @T242 (line 2059 keeps it)); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @api @quiz @wip @draft @config-gated @P2 @T993 @unit-only
  Scenario: With the author gates on, a question never points at a picture my class cannot see
    Given app_settings "quiz_author_gates_v2" is true
    And a question supposes or describes a picture ("If a diagram shows…", "The image shows…", "according to the chart", "the shaded part") but carries none
    When my class quiz is made from my lesson
    Then that question is asked again without the picture, or left out while the quiz keeps at least six questions
    And a question that only uses a picture word ("What can a map show?") is left alone
    And with the setting absent or false, the quiz is made exactly as before
    # quiz-author-gates-v2 presupposesPicture (PICTURE_MISSING), wired in transcript-quiz-validator validate().
    # Unit: tests/quiz/quiz-author-gates-picture-phrasings.test.js. @wip.
  @api @quiz @wip @draft @config-gated @P2 @T243 @no-mock-driver
  Scenario: With the author gates on, my Urdu quiz page shows its title in Urdu
    Given app_settings "quiz_author_gates_v2" is true
    And I ask for my class quiz in Urdu from a lesson plan
    When a child opens the quiz link
    Then the first screen shows the lesson title in Urdu script, not the English or Roman catalog name
    And a quiz made before this, an English quiz, and my own messages keep the title they had
    # lp-quiz-digest title_ur (quiz-child-title cleanUrduTitle); web-quiz.service getQuiz pageTopic.
    # Unit: bot/tests/quiz/web-quiz/web-quiz-urdu-title.test.js, tests/quiz/lp-quiz-digest.test.js. @wip.
  # @T994 was @T241 (duplicate of @T241 (line 2052 keeps it)); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @api @quiz @wip @draft @config-gated @P2 @T994 @unit-only
  Scenario: With the author gates on, a young child hears reasons short enough to follow
    Given app_settings "quiz_author_gates_v2" is true
    And my class is in grade 1 to 5
    When my class quiz is made from my lesson
    Then each explanation and wrong-answer reason my class hears is short: one sentence of at most 12 words in grades 1-2, at most two sentences and 18 words in grades 3-5
    And the questions, the options and the right answers are exactly as they were written
    And if a reason cannot be made shorter the quiz is still sent, with the long reason counted
    And with the setting absent or false, or in grade 6 and above, the reasons are as before
    # transcript-quiz-child-reasons shortenReasons, called in transcript-quiz-generate before the rows are stored.
    # Unit: tests/quiz/quiz-author-gates-child-reasons.test.js. @wip.
  @api @quiz @wip @draft @config-gated @P2 @T244 @unit-only
  Scenario: With the author gates on, a question re-asked because another gave its answer away is built on a line of my lesson
    Given app_settings "quiz_author_gates_v2" is true
    And one question of my quiz gives away the answer of a later one
    When the later question is written again
    Then it is shown lines of my lesson that no question uses yet, and quotes one of them
    So the source check keeps it instead of dropping it, and my class keeps more of its questions
    And with the setting absent or false, the quiz is made exactly as before
    # transcript-quiz-generate withLessonMoments, applied to every rewrite call with the gates on.
    # Unit: tests/quiz/quiz-author-gates-leak-moments.test.js. @wip.

  @api @quiz @wip @draft @config-gated @P2 @T246 @unit-only
  Scenario: With the author gates on, my class quiz is topped back up to seven questions from my lesson
    Given app_settings "quiz_author_gates_v2" is true
    And the checks after the author leave my quiz with fewer than seven questions
    When my class quiz is made from my lesson
    Then one more call writes two candidates for each missing question, each quoting a line of my lesson that no question uses yet and that is not itself a question
    And candidates are tried in order and no more are added than are missing
    And each new question is checked like any other, and one that repeats, gives away or is given away by another question is left out
    And my quiz never ends up with fewer questions than it had, and no question it had is changed
    And with the setting absent or false, the quiz is made exactly as before
    # transcript-quiz-generate runTopUp (replaceFromSource on appended slots), after the final leak step; meta.top_up.
    # Unit: tests/quiz/quiz-author-gates-top-up.test.js. @wip.

  # ─────────────── Training on the web, opened from WhatsApp (app_settings web_training_*) ───────────────
  # A template's link button is what WhatsApp opens in its own browser, so with the switch on,
  # Training is sent as the training_open_v1 template whose button logs THIS teacher into the
  # portal's training pages. The Flow is the kill switch: anything else is today's Flow.

  @e2e @web @config-gated @wip @draft @P1 @T248
  Scenario: With web training on for me, Training opens the portal's training pages inside WhatsApp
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

  @e2e @web @config-gated @negative @P1 @T249
  Scenario: With web training off, not listed, or the template failing, Training is the Flow as before
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given "web_training_enabled" is false or absent, or "web_training_teachers" does not include me, or the template send fails
    When I open Teacher Training
    Then I get the Teacher Training Flow exactly as before, and no template

  @e2e @web @negative @wip @draft @P2 @T250
  Scenario: An expired or altered training link starts nothing and tells me how to get a new one
    Given a training link older than 24 hours, or one that was altered
    When I open it
    Then no portal session is started
    And the page says, in English and Urdu, that the link has expired and to open Training again in WhatsApp
    And when my session from a link runs out mid-way, I land on that same page, never on a password login

  @api @quiz @wip @draft @P1 @T270 @unit-only
  Scenario: A quiz from a v9 lesson plan is written from that lesson plan, the version I was given
    Given I was sent a K-5 lesson plan from the v9 renders (a version stamped after v8, such as "ch37_2Oct")
    And the HTML of that exact version has been ingested as its quiz source
    When my class quiz is made from that lesson, from /quiz or from the 3 pm offer
    Then the lesson is offered as a quiz, and its questions come from that lesson plan's outcome, explanation, worked example and practice
    And no answer from the plan's practice, warm-up or exit ticket is handed to the question writer
    And it is never written from an older version of the same lesson
    # lp-v9-html-source toSlideScript (answers and .exit dropped before any text is read); stored by
    # bot/scripts/ingest-lp-v9-html.js under the served (lesson_id, version_stamp, content_hash), verified 'v9_html',
    # proven by sha1(shipped PDF) == niete_lp_assets.source_sha1. Read unchanged by resolveSlideScript / resolvableVersions.
    # Unit: tests/quiz/lp-v9-html-source.test.js, tests/quiz/lp-quiz-generate-v9-source.test.js,
    # bot/tests/lp-v8/ingest-lp-v9-html.test.js. @wip — needs a v9 delivery on the driver number.

  @api @quiz @negative @wip @draft @P2 @T271 @unit-only
  Scenario: A lesson-plan quiz whose source is missing says which source, and never borrows another version
    Given a quiz for one of my lessons is being made and no source is stored for the version I was given
    When the quiz cannot be made
    Then it fails as "source_missing" exactly as before, with the teacher message unchanged
    And the quiz row and the log name which source was missing: "v9_html_missing" for a v9 version, "v8_script_missing" for a v8 one
    And no quiz is written from a different version of that lesson
    # transcript-quiz-generate sourceMissing → logEvent lp_quiz.source_missing (ids only) + meta.source_reason.
    # Unit: tests/quiz/lp-quiz-generate-v9-source.test.js. @wip.
  @e2e @web @api @negative @P1 @T262
  Scenario: A portal module-exam question with nothing to pick from is answered in writing and saves
    Given a module exam question has no options (and no option images), even if it still carries an answer key
    When I open that exam in the portal and type a sentence longer than 32 characters
    Then the page shows a text box and my sentence autosaves and submits as my written answer, not as a picked option
    And the question is not marked against the stray key, and the paper submits without a "value too long" error
    # Server: isOpenEndedQuestion (nothing to pick from = written); submitModuleExamPaper / saveModuleExamDraft store answer_text.
    # Portal: TrainingModuleExam isWritten(). Unit: tests/training/portal-exam-no-options-is-written.test.js,
    # portal TrainingModuleExam.test.tsx.

  # ── Which class is this hand-out for? (handout-class.service.js) ──────────────────────────────────
  # A share code is bound to a class (quiz_share_codes.class_id, web_quiz_v2_identity.sql) so the web quiz
  # matches a child against THAT class's roster and the report lists who has not played. The class comes
  # from web-quiz-identity resolveQuizClass: known → bound at mint, silently; ambiguous → the hand-out goes
  # out exactly as before (unbound), THEN one question, and a tap binds that code late; none → as before.
  # The hand-out never waits on the question. One question for every source (video share, lesson /
  # coaching quiz first send). Unit: bot/tests/quiz/handout-class-binding.test.js,
  # bot/tests/quiz/handout-class-real-resolver.test.js, tests/quiz/handoff-class-binding.test.js.

  @e2e @quiz @P1 @T400
  Scenario: A teacher with one class matching the quiz gets the class link with no extra question
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I teach one class, 4-A, and the quiz I am sending is for grade 4 or has no grade
    When I send the quiz to my class
    Then I get the two class messages exactly as before, and no question about the class
    And the class link is bound to 4-A, so the children who open it are matched against the 4-A list
    # resolveQuizClass state 'known' → mintCode({classId}) writes quiz_share_codes.class_id.

  @e2e @quiz @P1 @T401
  Scenario: A teacher with two sections gets the link first, then one question about the class
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I teach 4-A and 4-B and the quiz I am sending is for grade 4
    When I send the quiz to my class
    Then I get the two class messages exactly as before
    And after them I am asked "Which class is this quiz for?" with the buttons "4-A", "4-B" and "All / not sure"
    When I tap "4-B"
    Then I am told "Got it — this quiz is for 4-B." and the link I already have is now bound to 4-B
    # ≤2 classes → reply buttons; ids vq_wc_<share code id>_<class id> / vq_wc_<share code id>_any
    # (never the vq_<x>_<digits> answer shape), so a tap always binds the code it was asked about.

  @e2e @quiz @P2 @T402
  Scenario: Three or more matching classes are offered as a list, and "All / not sure" leaves the link unbound
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I teach 4-A, 4-B and 5-A and the quiz I am sending is for grades 3-5
    When I send the quiz to my class
    Then after the class messages I get a list "Choose class" with 4-A, 4-B, 5-A and "All / not sure"
    When I choose "All / not sure"
    Then I get one line "Okay — the report will show everyone who plays.", and the children are asked their class on the quiz page
    # Meta caps reply buttons at 3 (two classes + Any) and list rows at 10 (nine classes + Any).

  @e2e @quiz @P2 @T403
  Scenario: A teacher whose only class is outside the quiz's grade is asked rather than bound to the wrong class
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I teach only 3-B and the quiz I am sending is for grade 5
    When I send the quiz to my class
    Then I get the class messages, then "Which class is this quiz for?" with the buttons "3-B" and "All / not sure"

  @e2e @quiz @P1 @T404
  Scenario: Two hand-outs in a row each keep their own answer, and an old question binds nothing after a week
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I sent two quizzes to my classes and was asked about each
    When I tap "4-A" on the first question
    Then only the first quiz's link is bound to 4-A, and the second question is still open
    And a tap on a question more than a week old changes nothing
    # The offered classes are kept per share code in Redis for 7 days (videoquiz:whichclass:<code id>).

  @e2e @quiz @P1 @T405
  Scenario: A lesson or coaching quiz gets its PDF and link first, then the same one question
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I teach 4-A and 4-B and my quiz from a recorded lesson has just been written
    When it is sent to me
    Then the PDF and the class link arrive exactly as before, and then "Which class is this quiz for?"
    When I tap "4-A"
    Then I am told "Got it — this quiz is for 4-A." and that link is bound to 4-A
    And a quiz that had no grade now carries grade 4, so it shows under grade 4 in the children's library
    # transcript-quiz-handoff sendHandoff asks after the link on a first mint only (a resend reuses the code
    # and asks nothing). Grade fill: quizzes.grade only when NULL, only the teacher's own non-video quiz.

  @e2e @quiz @negative @P2 @T406
  Scenario: An environment without the class column still hands every quiz out
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the quiz_share_codes table has no class_id column yet on this environment
    When a teacher whose class is known sends a quiz to the class
    Then the class link is minted and sent as before, unbound
    And "web_quiz.class_bind_unavailable" is logged once
    # mintCode retries the insert without class_id on 42703 / PGRST204; a 23503 (not a classes row) too.


  # ─────────────── The teacher's /quiz home and "My quiz reports" (W37 M3a; app_settings teacher_report_*) ───────────────
  # /quiz for a teacher that `teacher_report_teachers` covers ("all" or a list of ids) opens a home of three
  # reply buttons. Absent or not covering the teacher, /quiz is exactly the Flow-or-list it was.
  # The report link is the portal's /r/<token> (the training login link owns /t/).

  # ── the Challenge's content draw and monthly record (web_quiz_challenge_v2 / _period / _pool) ──
  @e2e @quiz @config-gated @wip @draft @P2 @T810
  Scenario: With web_quiz_challenge_v2 and web_quiz_challenge_period on, a child's first play of a stop this month is the record
    Given web_quiz_challenge and web_quiz_challenge_v2 and web_quiz_challenge_period are on
    When a child opens a stop of the Challenge for the first time this month
    Then the run is written when it is served, saying it is this month's record
    And a second play of the same stop this month is practice and never the record
    But with web_quiz_challenge_v2 off the Challenge serves, records and logs exactly as before
    # web-quiz-challenge.js serveV2; web-quiz-challenge-draw.js recordAtServe. Unit: challenge-serve-v2.test.js. @wip.

  @e2e @quiz @config-gated @wip @draft @P2 @T811
  Scenario: With web_quiz_challenge_pool on, a child reads a story they have never met, or is told a new one is on its way
    Given web_quiz_challenge_v2 and web_quiz_challenge_pool are on
    When a child opens the read stop
    Then the story is drawn at the child's level from the stories they have never read or heard
    And when every story at that level and the one below has been met, the child sees "A new story is on its way." and nothing is recorded
    # web-quiz-challenge-draw.js drawPassage; each draw logged in challenge_draws. Unit: challenge-draw.test.js. @wip.

  @e2e @quiz @config-gated @wip @draft @P2 @T855
  Scenario: With web_quiz_challenge_story on, a story tapped on the Story Time shelf is the story the child plays
    Given web_quiz_challenge_v2 and web_quiz_challenge_pool and web_quiz_challenge_story are on
    When a child taps a story on the Story Time shelf
    Then that story is served to read or to hear, as practice, and this month's record is left for the Trail
    And a story the shelf could not have shown this child is refused and nothing is written
    But with web_quiz_challenge_story off the stop serves exactly as before
    # web-quiz-internal.routes.js room/pid; web-quiz-challenge.js serveV2; draw storyPassageFor. Unit: challenge-story-serve.test.js. @wip.

  @e2e @quiz @config-gated @P1 @T330
  Scenario: With the teacher report on for me, /quiz opens a home with three choices
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given app_settings "teacher_report_teachers" is "all" or lists me
    When I send "/quiz"
    Then I get one message in my language with three buttons: "Make a quiz", "My quiz reports" and "Class progress"
    When I tap "Make a quiz"
    Then I get the /quiz Flow of my lessons, the same one /quiz sent before the home existed
    # quiz-menu-entry openQuizMenu → teacher-quiz-home sendHome (tqh_make/tqh_reports/tqh_class);
    # whatsapp-bot.js tqh_ branch → handleHomeButton → openMakeQuiz. Events quiz_menu.home_shown, quiz_menu.choice.
    # Unit: bot/tests/quiz/teacher-quiz-menu/teacher-quiz-home.test.js, teacher-quiz-routing.test.js. @wip.

  @e2e @quiz @config-gated @negative @P1 @T331
  Scenario: With the teacher report off or not listing me, /quiz is exactly what it was
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given "teacher_report_teachers" is absent, unreadable, or does not include me
    When I send "/quiz"
    Then I get the /quiz Flow of my lessons, or the lessons list when the Flow is off, and no home buttons

  @e2e @quiz @config-gated @wip @draft @P1 @T332
  Scenario: "My quiz reports" lists my sent quizzes with who played, and a tap sends that quiz's live report
    Given the teacher report is on for me and I have sent quizzes to my class
    When I tap "My quiz reports"
    Then I get a list of my sent quizzes, newest first, each titled with its date and subject
    And each row says the topic, how many children played (out of my class when the quiz's class is known) and their average
    And a quiz nobody has played yet says "no one yet"
    And with more than nine quizzes the last row is "Older quizzes…", which shows the next ones
    When I tap a quiz
    Then I get a link to that quiz's report on the portal, in my language, saying how many played ("12 of 31 played · 19 still to play" when the class is known)
    And the link opens inside WhatsApp when the approved template "teacher_report_template" is set, otherwise in my browser
    # teacher-report-list showReports/handleReportsPick (tqr_<quizId>, tqr_page_<n>; counts by teacher-report.data);
    # teacher-report-link sendTeacherReportLink (template body {{1}} topic, URL button = token; text fallback).
    # Event teacher_report.link_sent {userId, quizId, scope, how}. Unit: teacher-report-list.test.js. @wip.

  @e2e @quiz @config-gated @P2 @T333
  Scenario: "Class progress" sends the link to the report of all my classes
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the teacher report is on for me
    When I tap "Class progress"
    Then I get a link to the report of all my classes, by class and subject, in my language

  @e2e @quiz @negative @P2 @T334
  Scenario: A report row for a quiz that is not mine sends no link
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a "My quiz reports" row id naming another teacher's quiz
    When it reaches the bot from my phone
    Then I am told the quiz could not be found, and no report link is sent

  @e2e @quiz @config-gated @wip @draft @P2 @T698
  Scenario: With web_quiz_identity_canon on, a child merged into a class-list child is known by that child's id
    Given web_quiz_hub and web_quiz_identity_canon are on
    And a loose child record was merged into a class-list child
    When the server folds the ids a hub link or a session carries
    Then the merged record's id becomes the class-list child's id, following one merge only
    But with web_quiz_identity_canon off every id folds exactly as before

  @e2e @quiz @config-gated @wip @draft @P2 @T699
  Scenario: With web_quiz_identity_canon on, a new name typed again on the same phone for the same teacher is the same child
    Given web_quiz_hub and web_quiz_identity_canon are on and identity v2 is on
    And a child typed a name that is not on the class list on one phone for one of my codes
    When the same phone types the same name on another of my codes
    Then the quiz is recorded for the same child, and no second child record is made
    But another phone, another teacher's code, or two matching records make a new record as today

  @e2e @quiz @config-gated @P2 @T700
  Scenario: A family phone binding is erased, never kept, when it is undone, stopped or expires
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a child's binding to a family phone exists
    When it is undone on the page, stopped, or expires
    Then the phone number is erased from the binding and only a salted fingerprint stays, so a later re-bind is recognised as one
    And with no fingerprint salt configured no binding is written at all
    And a "JUGNU-" code in a message is recognised only as the message's last word, and never as a quiz share code

  @e2e @quiz @config-gated @P2 @T701
  Scenario: With web_quiz_phone_bind on, a family's "JUGNU-" message saves the child's place and gets one reply
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given web_quiz_hub, web_quiz_identity_canon and web_quiz_phone_bind are on
    And a child's page made a "JUGNU-" code less than an hour ago
    When the family sends that code from a phone that is not a teacher's
    Then the child's place is saved on that phone and the code cannot be used again
    And the family gets one message with the child's first name and an "Open my page" button to the phone's children's page
    And the reply is counted once on the send ledger
    And the phone's next /quiz within ten minutes is answered as that child's phone

  @e2e @quiz @config-gated @P2 @T702
  Scenario: With web_quiz_phone_bind on, a code is refused for a teacher's phone, a full phone, or a stale code
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given web_quiz_phone_bind is on
    When a teacher's phone sends a "JUGNU-" code
    Then nothing is saved and the teacher gets one line saying a child's place cannot be saved on a teacher's number
    When a phone that already holds four children sends a code for a fifth child
    Then nothing is saved and the family gets one line saying the phone already keeps four children's places
    When the code is unknown, already used, more than an hour old, for a child no longer on record, or the child is already on three phones
    Then nothing is saved and no message is sent

  @e2e @quiz @config-gated @P2 @T703
  Scenario: With web_quiz_phone_bind on, STOP removes every child's place from the phone and gets one reply
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given web_quiz_phone_bind is on
    When a phone sends exactly "stop", "بند", "سٹاپ" or "اسٹاپ" as the whole message
    Then every child's place saved on that phone is erased and the phone gets one "Done" reply
    And a phone with nothing saved gets one "Nothing was saved for this phone" reply
    But a teacher's phone with nothing saved that sends "stop" is answered exactly as before
    And a child in the middle of a quiz who sends "stop" ends the quiz as before, and nothing saved is erased

  @e2e @quiz @config-gated @P2 @T704
  Scenario: With web_quiz_phone_bind on, /quiz opens the same children the door counts
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given web_quiz_phone_bind is on
    And a phone holds one saved child and four children who joined by chat
    When the phone sends /quiz
    Then the home button opens a page for the phone's children, four at most, and the dropped child is logged
    But with web_quiz_phone_bind off the /quiz reply is exactly as before

  @e2e @quiz @config-gated @wip @draft @P2 @T705
  Scenario: With web_quiz_phone_bind on, a family phone gets at most 8 service replies in one Pakistan day
    Given web_quiz_phone_bind is on
    And a phone has already been sent 8 binder replies today
    When the phone sends "stop" or a JUGNU- code again
    Then the binder does its work but sends no reply, and the capped reply is logged without the phone
    But when the number of replies allowed today cannot be counted, the reply is still sent

  @e2e @quiz @config-gated @P2 @T706
  Scenario: With web_quiz_phone_bind on, the STOP reply says only that the phone was removed
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given web_quiz_phone_bind is on
    And a phone holds a child's saved place
    When the phone sends "stop"
    Then the one "Done" reply says the phone number was removed from the children's names
    And it never says that any recording was deleted, in English or in Urdu

  @e2e @quiz @config-gated @P2 @T707
  Scenario: With web_quiz_phone_bind on, a JUGNU- code or STOP from an unknown phone keeps the phone key off the decision log
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given web_quiz_phone_bind is on
    And a phone that is not known to Rumi
    When the phone sends a JUGNU- code or "stop"
    Then the door's decision log line carries no phone key
    But the same phone sending /quiz is logged exactly as before
  @e2e @quiz @config-gated @P2 @T754
  Scenario: With web_quiz_identity_canon on, my "same child?" queue pairs a chat child with one child on my class list
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given web_quiz_hub and web_quiz_identity_canon are on
    And a child who played from a family phone is not on my class list, but one child on my list has the same name or every word of it
    When my queue is computed
    Then the pair shows first names, the grade and the class only, never a phone, a surname or a device
    And a same-name record of mine on another phone or device stops the automatic join and puts the pair in my queue instead
    But a kind of pair whose checked accuracy has not passed is not shown to me, and with the switch off my queue is empty

  @e2e @quiz @config-gated @P2 @T755
  Scenario: Only my tap joins a child, once, and I can undo it
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given web_quiz_hub and web_quiz_identity_canon are on and a pair is in my queue
    When I tap "Same child"
    Then the chat child's record is joined to the class-list child and my decision is logged
    And tapping again writes nothing more, and "Undo" separates them again
    But a child on another teacher's class list is refused and nothing is written

  @e2e @quiz @config-gated @P2 @T756
  Scenario: "Link this class's quiz codes" binds only my unbound codes to my own class
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given web_quiz_hub and web_quiz_identity_canon are on
    When I link my quiz codes to one of my classes
    Then each of my codes with no class gets that class, and a second tap links none
    But a code that already has a class, another teacher's code, or a class that is not mine is never changed

  @e2e @quiz @config-gated @wip @draft @P2 @T938
  Scenario: A tap in my "same child?" queue answers from my kept queue, without working the queue out again
    Given web_quiz_hub and web_quiz_identity_canon are on and two pairs are in my queue
    When I tap "No" on one pair
    Then that pair is gone from my queue at once and my next tap answers just as fast
    And "Same child" takes every pair of that chat child out of my queue
    And "Undo" puts the pair back in my queue at once
    But a pair that changed meanwhile and is refused clears my kept queue, and it is worked out afresh on my next visit
    # web-quiz-join-queue.js removeFromQueue/restoreToQueue; unit: teacher-join-queue-cache-filter.test.js

  @e2e @quiz @config-gated @P1 @T939
  Scenario: The automatic join never undoes my "Different", and a child I joined still holds back their look-alike
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given web_quiz_hub and web_quiz_identity_canon are on
    And one child on my class list has two look-alikes from two different family phones, both in my queue
    When I tap "Same child" on one of them
    Then the other look-alike stays in my queue and the automatic join leaves them alone
    When I tap "Different" on a pair
    Then the automatic join never joins that pair, and its count shows it as refused by the teacher
    And "Undo" on my "Same child" brings that child back as a look-alike, and neither is joined automatically
    # web-quiz-join-queue.js teacherLoose blockers / runBackwardJoin refused_by_teacher; unit: teacher-join-queue-backward-no.test.js

  @e2e @quiz @config-gated @wip @draft @P2 @T940
  Scenario: While my "same child?" tab is open, my kept queue stays ready for my next tap, for up to an hour
    Given web_quiz_hub and web_quiz_identity_canon are on and my queue has been worked out
    When I keep reading the tab for more than ten minutes and then tap "Same child"
    Then my tap answers from my kept queue without working it out again
    But an hour after my queue was worked out, my next visit works it out afresh once
    # web-quiz-join-queue.js cachedCompute slide + QUEUE_MAX_AGE_S; unit: teacher-join-queue-cache-slide.test.js

  @e2e @quiz @config-gated @wip @draft @P2 @T941
  Scenario: My kept "same child?" queue waits half an hour for my tap, and a configured test teacher's taps never hold a tier
    Given web_quiz_hub and web_quiz_identity_canon are on and my queue has been worked out
    When I read the tab for 25 minutes without reloading it and then tap "Different"
    Then my tap answers from my kept queue without working it out again
    And the tier's teacher-accepted share counts only the taps of teachers not listed in web_quiz_fixture_rule
    But with web_quiz_fixture_rule absent or malformed every teacher's taps count, as before
    And the tier's result says how many of its taps came from the configured test teachers (excluded_n; unit: teacher-join-queue-excluded-count.test.js)
    # web-quiz-join-queue.js QUEUE_TTL_S + precisionByTier decider filter; unit: teacher-join-queue-decider-filter.test.js

  @e2e @quiz @config-gated @wip @draft @P2 @T964
  Scenario: The hub's lantern names the story of the tile under it
    Given app_settings "web_quiz_challenge_v2" and "web_quiz_challenge_story" are true
    And this week's read story and a newer listen story are both new to me
    When I open my hub
    Then the lantern says "A new story is here:" with this week's read story, the story on the tile just under it
    And the listen story keeps its NEW mark on its own tile
    When I have already opened this week's read story
    Then the lantern names no other story and shows its numbers or next-day line instead
    And a game waiting on my Trail still comes first in the lantern
    # web-quiz-hub-play.js playFor (ownTile, newestOf) + shelfOf; unit: web-quiz-hub-lantern-tile.test.js, web-quiz-hub-play.test.js

  # ── Challenge clip warm job (app_settings web_quiz_challenge_clip_warm, off by default) ──────────────────

  @e2e @quiz @config-gated @wip @draft @P2 @T850
  Scenario: With web_quiz_challenge_clip_warm off, the queue service's sweep tick records no clip
    Given web_quiz_challenge_clip_warm is off
    When the queue service's hourly sweep tick runs
    Then no passage is read and no clip is recorded
    And the tick does exactly what it did before, apart from reading the one switch

  @e2e @quiz @config-gated @wip @draft @P2 @T851
  Scenario: With web_quiz_challenge_v2 off, the clip warm switch alone does nothing
    Given web_quiz_challenge_clip_warm is on
    But web_quiz_challenge_v2 is off
    When the clip warm job runs
    Then no passage is read and no clip is recorded

  @e2e @quiz @config-gated @wip @draft @P2 @T852
  Scenario: With web_quiz_challenge_clip_warm on, released passages and next week's are ready before a child taps
    Given web_quiz_challenge_clip_warm and web_quiz_challenge_v2 are on
    And two passages are released, one is released in three days and one in thirty days
    When the first sweep tick after boot runs
    Then the story, question and option clips of the first three passages are recorded under the keys the page asks for
    And the passage released in thirty days is left for later
    And one clip warm count is logged with the clips asked for and the clips still missing

  @e2e @quiz @config-gated @wip @draft @P2 @T853
  Scenario: With web_quiz_challenge_clip_warm on, a clip already in the store is not made again
    Given web_quiz_challenge_clip_warm and web_quiz_challenge_v2 are on
    And a passage's story clip is already in the store
    When the clip warm job runs, and runs again
    Then that story is never sent to the voice again
    And a second run on the same Pakistan day from the sweep tick does nothing

  @e2e @quiz @config-gated @wip @draft @P2 @T854
  Scenario: With web_quiz_challenge_clip_warm on, the job never records more than a child's first taps could
    Given web_quiz_challenge_clip_warm and web_quiz_challenge_v2 are on
    And more passages are coming than the process may record clips for
    When the clip warm job runs
    Then it stops recording at the same limit a child's first tap has
    And the clips it did not record are counted as missing
  @e2e @quiz @config-gated @wip @draft @P2 @T757
  Scenario: A saved place on a family phone ends on the 31 March that closes its school year
    Given a child's place is saved on a family phone until 31 March, 23:59:59 Pakistan time
    When the daily job runs one second before that moment
    Then the place is still saved and the phone's /quiz still opens the child's page
    When the daily job runs after that moment
    Then the phone number is erased from the place and only a salted fingerprint stays
    And the phone's next /quiz is decided afresh, not from a remembered answer
    And a place erased more than thirteen months ago is deleted for good
    And a stop finished as that child on that phone keeps the place until the next 31 March

  @e2e @quiz @config-gated @P2 @T758
  Scenario: With web_quiz_guest_home on, /quiz from a phone the bot does not know gets one guest reply
    # Verified on mock (2026-12-02, run 20261202-100844-a42734c-mock, commit a42734c) — promoted by promote-auto
    Given web_quiz_hub, web_quiz_identity_canon, web_quiz_phone_bind and web_quiz_guest_home are on
    And a phone that is not a teacher's has no child on it
    When the phone sends /quiz
    Then the phone gets one message with a button to a guest page link that carries no phone number
    And the reply is counted once on the send ledger as a guest reply
    And no child, no saved place and no result is written
    When the phone sends /quiz a third time
    Then it gets the usual "no quizzes yet" line instead of a third guest reply
    But any other message from that phone, such as a registration, is answered exactly as before
    And a teacher's phone that sends /quiz is answered as a teacher
    And with web_quiz_guest_home off an unknown phone's /quiz is answered exactly as before

  @e2e @quiz @config-gated @wip @draft @P1 @T839
  Scenario: A child called in the class round plays the tap games as themself, and the runs say so
    Given app_settings "web_quiz_class_round", "web_quiz_challenge_v2" and "web_quiz_challenge" are true
    And my class was drawn for this term's class round and I have started it on my phone
    When I hold "Hold to call the next child" and the child called taps their turn
    Then the child gets "Which is bigger?" (and "Missing number" when it is on), never the read-aloud
    And each run they play is stored as theirs by the Challenge's serve, with via "class_round", my class, and mode "class_round" for the first ten positions or "practice" after
    And their game screens carry no practice banner and say "Not sure? That's fine. Tap the arrow." under every item
    And once their round games are stored they are ticked "Done ✓" and their identity is confirmed by the class round
    # web-quiz-class-round.js entryOf/claimFor/gameStored; web-quiz-challenge.js round claim (cr); unit: class-round-challenge.test.js

  @e2e @quiz @config-gated @negative @wip @draft @P1 @T840
  Scenario: Outside an open round turn a round link or claim stores nothing, and my phone stays practice
    Given the class round is off, not started, finished, or the turn on the phone is another child's or closed
    When a round turn link or a challenge token carrying a round claim is used
    Then the Challenge refuses it and no run is stored
    And a quiz or hub link on my phone plays as today, with no round column on its runs

  @e2e @quiz @config-gated @wip @draft @P2 @T856
  Scenario: A paused class round's card on my class tab says where it stopped
    Given app_settings "web_quiz_class_round" is true
    And my class's round is paused with 3 of its 9 positions played
    When I open my class tab
    Then the round card shows "3 of 9 played. Continue another day." above its one button, with no child's name
    And under it the card says 'To carry on, tap "Continue". The list stays as it is.' and "Until then, the children see nothing about the round."
    And its one button reads "Continue" and carries the round on in one tap, never "Start the round"
    And with the round not started, running, resumed or closed the card is exactly as before
    # web-quiz-class-round.js cardFor/pausedOf; class-round.page.js renderCard/pausedLine; unit: class-round-paused-card.test.js, class-round-paused-continue.test.js

  @e2e @quiz @config-gated @wip @draft @P2 @T962
  Scenario: My Urdu round list keeps each name whole, and a round turn is never counted, even across a restart
    Given app_settings "web_quiz_class_round" and "web_quiz_challenge_v2" are true
    And my class's round lists two children who share a first name, shown as "Bilal T." and "Bilal A."
    When I open the round in Urdu
    Then each name reads with its initial's full stop on its own side, and the count is in Urdu digits
    And a child's round turn that was served before the bot restarted and finished after it is stored as not counted
    And a child's own check that straddled the same restart is still its record
    # class-round.page.js renderRound (Urdu name isolate); web-quiz-challenge.js provenance + submit (the served row's mode); unit: class-round-paused-continue.test.js, challenge-counted-meta.test.js
  @e2e @quiz @config-gated @wip @draft @P2 @T923
  Scenario: A run that comes by the class link inside my class's open week is stored in the class-week sample
    Given app_settings "web_quiz_class_week", "web_quiz_class_round", "web_quiz_class_link", "web_quiz_challenge_v2" and "web_quiz_challenge" are true
    And my class has this term's class week open now
    When a child of my class opens a challenge game from the class link
    Then the run is stored with admin_mode "self_run" and sample_arm "class_week", on the v2 serve and the grade-1 form alike
    And a run outside the week, a run from another door, or any of those switches off is stored with no sample arm, exactly as today
    And a class round turn is still stored as "teacher_present" in the "class_round" sample
    # web-quiz-class-week.js openWindowFor → teacher-class-week.js openWeek; web-quiz-challenge-draw.js adminFields; unit: challenge-serve-v2.test.js, challenge-grade1.test.js
  @e2e @quiz @config-gated @negative @wip @draft @P1 @T921
  Scenario: The term's class round draw is refused when the school break list is missing or a class week falls in a break
    Given app_settings "web_quiz_class_round" is true and the operator runs this term's draw with its plan and round window
    When app_settings "web_quiz_term_breaks" is absent or unreadable, or the round window or either order's class week overlaps a stored break, or an order's class week cannot be placed in the term
    Then no class is drawn and nothing is written, and the refusal is logged once with its dates and counted
    And a draw whose window and both class weeks are clear of every break draws exactly as before
    # web-quiz-class-round-sampler.js runTermDraw/termBreaks; unit: class-round-draw-breaks.test.js

  @e2e @quiz @config-gated @negative @wip @draft @P1 @T922
  Scenario: A drawn class's teacher invitation needs the operator's dated go for this term
    Given my class was drawn for this term's class round
    When app_settings "web_quiz_class_round_go" is absent, dated after today, for another term, or for another template or category
    Then no invitation is sent and nothing is counted on the send ledger
    And with a valid go an invitation is sent only after the send ledger counted it, and never more than the go's limit in a term
    # web-quiz-class-round-sampler.js inviteTeacher/readGo; unit: class-round-draw-breaks.test.js

  # ── Events v2: the teacher's Undo of a saved place (app_settings web_quiz_events_v2, off by default) ──────

  @e2e @quiz @config-gated @wip @draft @P3 @T937
  Scenario: With web_quiz_events_v2 on, my Undo of a child's saved place is counted like the family's own undo
    Given web_quiz_hub and web_quiz_events_v2 are on and a child on my class list has a place saved on a phone
    When I tap "Undo" beside "Saved on WhatsApp ✓"
    Then one web_quiz.bind_undo per child is logged with via "teacher", the event version, the key label and the child's keyed key, never a phone
    But with web_quiz_events_v2 off the event is exactly today's
    # web-quiz-kid.js emit (one home for the v2 rule; the binder, the page and the hub door use it too); teacher-jugnu-internal.routes.js afterErase. Unit: web-quiz-kid-emit.test.js. @wip.

  @e2e @quiz @config-gated @wip @draft @P1 @T870
  Scenario: A child's round game ends with the phone handed back, and a resumed turn shows the game played done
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

  @e2e @quiz @config-gated @wip @draft @P2 @T963
  Scenario: A read that was not a reading earns no sticker on my card and nothing in my Book
    Given app_settings "web_quiz_challenge_v2" and "web_quiz_challenge_book" are true
    And my reading check this month heard no reading at all (a silent room, a tone or a fan), so it is scored with its record lost
    When the read result card shows
    Then it says "You tried a whole new story!" with no "A sticker went into your Book." line under it
    And the result I am given carries sticker false, on the first reply and on every poll
    And my Book keeps no story sticker and lights no day for that read, and my class's lights do not count it
    And an ordinary read, or a real read of the wrong story, keeps its sticker line, its story sticker and its day as before
    # web-quiz-challenge.js submit + runState (noiseRun); web-quiz-book.js storyIdsOf, daysOf, lightsOf (noiseRow); wq-trail.js endCard;
    # unit: challenge-read-quality.test.js, web-quiz-book-noise.test.js, dashboard web-quiz-trail-noise-sticker.service.test.js

  # ── the class preview that plays (app_settings web_quiz_practice_play) ──

  # @T996 was @T1177 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @web @quiz @config-gated @wip @draft @P1 @T996 @no-mock-driver
  Scenario: With web_quiz_practice_play on, a registered teacher who taps "I want to play" plays the class's grade
    Given app_settings "web_quiz_practice_play" is true
    And I am a registered teacher
    When I send "quiz", open the link and tap "I want to play"
    Then the child home of my class's grade opens as a class preview, with no child named and nothing written
    And its "Back" returns to my quiz home
    But with the switch off the server's answer still wins and my quiz home opens, as before
    # go.routes.js teacherPlays: the maker prefill's grade (Grade 2 when none), one_door.practice{grade}.
    # Unit: bot/tests/first-touch/one-door-go-routes.test.js. @wip.

  # @T997 was @T1185 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @web @quiz @config-gated @wip @draft @P1 @T997 @no-mock-driver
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

  # @T998 was @T1181 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @P2 @T998
  Scenario: A child who sends the class quiz code again mid-quiz gets the same quiz back, not a new one
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a child on a known handset has joined a class quiz from its link and answered question 1
    When more than a minute later the child sends the same QUIZ code again
    Then the bot sends question 2 again, with the same numbering
    And no new quiz session is started for that child and that link, so the teacher's report counts one child
    And "video_quiz.session_reused" is logged with the open session
    # bd-l9fr2 (prod 5 Oct: 48 phones opened 84 sessions). video-quiz.service.js startSession reuses a share_link
    # run only when quiz, link and child all match (video-quiz-open-run.js). Unit: tests/quiz/video-quiz-reuse-open-run.test.js.

  # @T999 given 2026-11-27, bd-q8wt5e.6.4 (it had no id tag).
  @e2e @P1 @T999
  Scenario: A text I send while the exam checker is waiting always gets a reply
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I am part-way through checking students' exam papers
    When I type a message instead of sending a photo or tapping a button
    Then the bot answers with the current step, as reply buttons when the step has buttons
    And the chat never goes silent on my message
    # bd-97daxo.8.12: button-bearing step replies went to the list sender and were dropped.
    # exam-checker.handler.js. Unit: bot/tests/handlers/exam-checker-text-reply.test.js.

  # @T942 was @T1184 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @wip @draft @P1 @T942
  Scenario: A class quiz is pitched at the grade the teacher saved on their profile
    Given the NIETE bot chat is open and my profile says I teach grade 5
    When I make a class quiz from one of my recorded lessons
    Then the quiz is pitched at grade 5, and its record says the grade came from my profile
    But a profile that names only a level, like "Primary", falls back to my lesson-plan download, then to the lesson itself
    # bd-e1qvrf: users.grades_taught is VARCHAR, so the database returns '["grade_5"]' as text. resolveGrade
    # checked Array.isArray and skipped every saved grade; it now reads text, arrays and lists (taughtOf).
    # Observable as meta.grade_source = 'profile' on the quiz row. Unit: bot/tests/quiz/transcript-quiz-digest-grade.test.js.
    # @wip: driving it needs a recorded lesson's transcript and digest call the mock cassettes do not hold.

  # @T943 was @T1190 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @config-gated @wip @draft @P1 @T943
  Scenario: With the one-tap send on, the quiz I am handed carries one tap to my class group
    Given the NIETE bot chat is open and "quiz_forward_button" is on
    When my quiz PDF and the message to forward to my class arrive, or a library quiz's class message, or the six-hour "nobody has started" message
    Then the teacher's line ends with "Send it to your class group in one tap" (Urdu «ایک ٹیپ میں کلاس گروپ کو بھیجیں») and a link
    And tapping the link opens WhatsApp's chat picker with the class message already typed in
    And the message to forward is still the last thing I am sent, alone and unchanged
    And with the switch off every message is as it is today
    # quiz-forward.js: GET /quiz/teacher/<qf>/fwd logs quiz_forward_tap and answers 302 to wa.me/?text= (whatsapp://send?text=
    # inside WhatsApp's own browser). The line rides the hand-out caption, the library share line and the nudge; no new
    # message. @config-gated: the switch is one app_settings row. Unit: bot/tests/qfix-forward/forward-messages.test.js,
    # forward-route.test.js.

  # @T944 was @T1191 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @copy @wip @draft @P2 @T944
  Scenario: In Urdu, the message my class reads says کوئز, never a Latin word
    Given the NIETE bot chat is open and I make a quiz in Urdu, or send a library quiz in Urdu
    When the message to forward to my class arrives
    Then it opens «کوئز کا وقت!», says «… پر کوئز بھیجا ہے» and «یہاں دبائیں», with the link the only Latin in it
    And the library quiz's message says «تقریباً ۱۰ منٹ» in Urdu digits
    And the lesson's date is in Urdu digits too («۲۵ نومبر», next to «۵ منٹ»), so the link is the only place with 0–9
    And the English message is unchanged
    # ux-strings.js tqStudentMessage, tqStudentMessageWeb, vqClassMessage (ur). A quiz made earlier keeps the message
    # stored with it. The date: studentMessage converts it; formatLessonDate keeps 0–9 for its teacher callers.
    # Unit: bot/tests/qfix-forward/forward-urdu-words.test.js, forward-urdu-digits.test.js, forward-messages.test.js.

  # @T945 was @T1244 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @e2e @quiz @copy @wip @draft @P2 @T945
  Scenario: The quiz message I send again from my quiz home is in one language, the quiz's
    Given the NIETE bot chat is open, my quiz home is in Urdu, and I made a quiz in English
    When I send that quiz again to my class from my quiz home, or tap its one-tap link from a WhatsApp message
    Then the whole message my class reads is in English, including its last line "Any day: send “quiz” to this number"
    And a quiz made in Urdu sent from an English home ends with the Urdu line «کسی بھی دن اس نمبر پر ”کوئز“ لکھ کر بھیجیں»
    And a quiz with no recorded language ends with the line in my home's language, as before
    # teacher-home.send.js againOf: the return line follows quizzes.language (the language the stored message was written
    # in), not the home's. Unit: bot/tests/qfix-forward/forward-route.test.js ("the return line follows the class
    # message's language").

  # @no-mock-driver: the day-3 retest is made by the quiz_retest sweep on a timer and authored by the model in the
  # worker; the mock lane drives inbound WhatsApp only. Executed in tests/quiz/quiz-anchors*.test.js.
  # @T946 was @T1248 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @quiz @config-gated @unit-only @wip @draft @P2 @T946
  Scenario: My class's day-3 quiz asks two questions from its first quiz again, word for word
    Given app_settings "quiz_anchor_items" is true
    And my class played the quiz I made from a lesson three days ago
    When the day-3 follow-up quiz for that lesson is made
    Then its last two questions are two of the first quiz's questions, same words, same answers, one per skill where it can
    And the quiz has as many questions as it would have had without them, and no question appears twice
    And a question with a picture or with more than one right answer is never one of the two
    # ADDED 2026-11-24 (bd-chz35n.10.3): quiz-retest-sweep.js anchorIds → meta.anchor_from; the generate step's
    # quiz-anchors.carry appends the copies and records meta.anchor_items [{key, external_id, from_question_id}], so a
    # class's change on a skill is compared on the same item. Unit: tests/quiz/quiz-anchors*.test.js.

  # @T947 was @T1249 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @quiz @config-gated @unit-only @wip @draft @P2 @T947
  Scenario: With the repeat-question switch off, the day-3 quiz is made exactly as before
    Given app_settings "quiz_anchor_items" is false, missing, or anything but JSON true
    When the day-3 follow-up quiz for my lesson is made
    Then none of its questions is a copy of the first quiz's, and nothing about the quiz is recorded as repeated

  # ── every finished web quiz try is kept (quiz_attempts) ─────────────────────────────────
  # So a score change can be told apart from a marking change: each finished try keeps its
  # answers, score, the answer key and question set that marked it, and which quiz maker made
  # it. Behind app_settings web_quiz_keep_attempts (only JSON true is on). Nothing a child or
  # teacher sees changes; proven in bot/tests/quiz/web-quiz/quiz-attempt-log-finish.test.js.

  # ── practice for the child's test (A/B test ict-quiz-practice-door-r2, arm B; restarted 1 Dec 2026) ─────────────
  # After a G1-5 English lesson-plan quiz from a teacher's link, arm B's finish screen offers
  # "Practise for your test": rounds of 5 fresh questions, missed skills first, then topics the
  # child picks, worked answers from the lesson plan only. Behind app_settings
  # ab_quiz_practice_door (JSON true or {"on":true,"force_b":[student ids]}); OFF by default.
  # No WhatsApp message is sent to anyone and nothing a teacher sees changes.
  # @no-mock-driver: the door lives on the child's web quiz page (/q/<code>); the mock lane
  # drives inbound WhatsApp only. Web runs: tests/features/web/web-quiz-child-page.feature WQ287-WQ290.
  # @T950 was @T1252 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  # Web lane: web-quiz-child-page @WQ287 (practicedoor.cjs). Driven by .claude/qa/web/features/web-quiz-child-page.cjs.
  # @no-mock-driver: the door lives on the child's web quiz page; the mock lane drives inbound WhatsApp only.
  @quiz @config-gated @no-mock-driver @P2 @T950
  Scenario: With the practice door switch off, finishing a lesson quiz is exactly as before
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given app_settings "ab_quiz_practice_door" is false, missing, or anything but JSON true or {"on":true}
    When a child finishes a grade 3 English lesson-plan quiz from a teacher's link
    Then the result screen is exactly today's, with no "Practise for your test" door
    And asking the page for a practice round gets "not found"
    # ADDED 2026-11-27 (bd-ek4vxb.1): finish response byte-identical with the switch off. Unit:
    # bot/tests/quiz/test-practice/practice-routes.test.js, dashboard/tests/web-quiz-practice-door-page.service.test.js.

  # @T951 was @T1253 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @quiz @config-gated @no-mock-driver @wip @draft @P2 @T951
  Scenario: With the switch on, a child in arm A sees no door
    Given app_settings "ab_quiz_practice_door" is true
    And the child's phone group is drawn into arm A of "ict-quiz-practice-door-r2"
    When the child finishes a grade 3 English lesson-plan quiz from a teacher's link
    Then the result screen is today's, with no "Practise for your test" door
    And a maths or science quiz, a grade 6 quiz or a friend's challenge never shows the door either
    # ADDED 2026-11-27 (bd-ek4vxb.1). Unit: bot/tests/quiz/test-practice/arm.test.js, door-seam.test.js.

  # @T952 was @T1254 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @quiz @config-gated @no-mock-driver @data @wip @draft @P2 @T952
  Scenario: With the switch on, a child in arm B practises five fresh questions for the test
    Given app_settings "ab_quiz_practice_door" is {"on":true,"force_b":["<the child's id>"]}
    When the child finishes a grade 3 English lesson-plan quiz from a teacher's link
    Then the result screen shows "Practise for your test" and how many practice rounds are left today
    When the child taps it, picks up to 3 topics and starts
    Then 5 questions come, skills the child missed first, none of them a past paper's or the textbook's own exercise
    And after the fifth answer the round's result shows the score and the lesson plan's worked answer for each miss
    And the round is saved as a quiz for that child marked as a practice round, with the child's answers and score
    And after 3 rounds that day the door says there are no rounds left
    # ADDED 2026-11-27 (bd-ek4vxb.1): data — a quizzes row with meta.kind 'practice' (insert at start, update at
    # finish). Unit: bot/tests/quiz/test-practice/service-seam.test.js, freshness-cap.test.js, round.test.js.

  # @T953 was @T1255 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @quiz @config-gated @no-mock-driver @data @wip @draft @P2 @T953
  Scenario: Two phones that share a child get the same practice arm
    Given app_settings "ab_quiz_practice_door" is true and "ict-quiz-practice-door-r2" is in the A/B registry
    And a child plays on her mother's phone and on her father's phone, both bound to her
    When she finishes a lesson quiz on either phone
    Then both phones show the same arm, because the arm is drawn for the phone group, not the phone
    And the arm is recorded once for that phone group
    And a child with no phone bound to her is grouped by the phone she plays the quiz on, so two siblings
      sharing one unbound phone get the same arm and the second sibling is not drawn again
    And a child who already has an arm keeps it
    But until the test is in the registry, only children named in force_b get arm B and nothing is recorded
    # ADDED 2026-11-27 (bd-ek4vxb.1): phone_group unit (bd-d68a8k); data — one ab_assignment row per group.
    # UPDATED 2026-12-01 (bd-ek4vxb.4): none of the first 63 draws had a binding, so each child was drawn alone;
    # the group key is now binding -> quiz_sessions.device_ref -> child id. Unit: bot/tests/quiz/test-practice/arm.test.js.
    # Unit: bot/tests/quiz/test-practice/arm.test.js, door-seam.test.js.

  # @T954 was @T1256 (four-digit tag no reader accepts); renumbered 2026-11-27, bd-q8wt5e.6.4.
  @quiz @config-gated @no-mock-driver @wip @draft @P2 @T954
  Scenario: A child's practice round never counts as a quiz the teacher gave
    Given a child in arm B has played two practice rounds
    When the teacher opens the quiz list, the class report or the app's home
    Then neither practice round appears and no score in them moves
    And no day-3 follow-up quiz is made from a practice round
    # ADDED 2026-11-27 (bd-ek4vxb.1): practice rows carry status 'skipped', which every teacher view and the
    # retest sweep filter out. Unit: bot/tests/quiz/test-practice/pool-ledger.test.js.

  @quiz @config-gated @no-mock-driver @data @wip @draft @P2 @T955
  Scenario: After the restart, a child's arm from the first run is never reused
    Given a child was drawn into arm B of "ict-quiz-practice-door" between 28 Nov and 1 Dec 2026
    And app_settings "ab_quiz_practice_door" is true and only "ict-quiz-practice-door-r2" is in the A/B registry
    When the child finishes a grade 3 English lesson-plan quiz from a teacher's link
    Then the child is drawn again under "ict-quiz-practice-door-r2" and sees the door only if that draw is B
    And the first-run row stays in the ledger, untouched, and is never read
    But while the registry still names only "ict-quiz-practice-door", no child sees the door and nothing is recorded
    # ADDED 2026-12-01 (bd-ek4vxb.5.3): restart with a new test id and salt (ict-quiz-practice-door-r2:2026-12:v1)
    # because the first run broke the frozen plan. Unit: bot/tests/quiz/test-practice/door-seam.test.js, arm.test.js.
