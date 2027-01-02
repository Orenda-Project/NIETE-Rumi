# NIETE (ICT) Lesson Plans — WhatsApp E2E, driven via a linked WhatsApp Web session (Chrome-MCP).
# Target: staging 923222482222 (.claude/qa/config/whatsapp-targets.yaml). Values that vary by DB state
# (grades, subjects, chapters, filenames) resolve live from answer-keys.yaml → lesson_plan; assert shape,
# not exact wording. Non-determinism contract: .claude/qa/engine/bin/non-determinism-contract.md.
@whatsapp @ict @profile:niete @feature:lesson-plan @persona:teacher
Feature: NIETE (ICT) WhatsApp bot — Lesson Plans
  # Entry points: the "Lesson Plans" menu row, a keyword (lp | lesson plan | lesson-plan | /lp | لیسن پلان,
  #   exact match), the Meta ice-breaker, a natural-language request, or a voice note.
  # Delivery engines:
  #   (A) the "Pick Class" native Flow (Grade → Subject → Chapter → Topic → PDF), gated on
  #       PAKISTAN_LP_FLOW_ID. Grades 1–5 serve a pre-generated Pakistan PDF; grades 6–12 the Pakistan
  #       6-12 corpus (gated on LP_612_ENABLED, live per bd-mww73), with Oxbridge only as the fallback.
  #   (B) natural language / voice — since bd-2540 these NO LONGER generate a freeform plan; they return
  #       the curriculum fallback ("this isn't in our collection yet — type menu").
  # Flow driving: dropdown pickers (open dropdown → pick option → Next); final submit is "Send Lesson Plan".
  # Flow screens and acks are English-only regardless of language (see the @known-issue scenario).

  # ─────────────────────────── Positive / happy path ───────────────────────────

  @e2e @flow @P1 @L01
  Scenario: Completing the Pick Class Flow delivers the lesson-plan PDF
    Given the NIETE bot chat is open
    When I open the LP Flow and complete it for Grade 1 → English → "Ch 1: Hello World" → "Full Chapter Lesson Plan"
    Then the interim ack matches "📘 Sending your lesson plan: <grade> <subject> — <chapter>…"
    And a lesson-plan PDF is delivered to the chat within a few seconds (e.g. "Hello World — English.pdf")
    # Grades 1–5 = pre-generated Pakistan corpus. No feedback survey fires on the Flow path (by design).

  @e2e @flow @P2 @L02
  Scenario Outline: A recognised keyword opens the Lesson Plans Flow
    Given the NIETE bot chat is open
    When I send "<keyword>"
    Then the bot sends a "📘 Lesson Plans" card with a launch button
    Examples:
      | keyword     |
      | lp          |
      | lesson plan |
      | lesson-plan |
      | /lp         |
      | لیسن پلان   |
    # The Meta ice-breaker "Plan Lesson - Create PDF lesson plans instantly" opens the same Flow.

  @e2e @flow @content-driven @P2 @L03
  Scenario: A secondary grade delivers a Pakistan lesson plan, not an Oxbridge one
    Given the NIETE bot chat is open
    And I have opened the LP Flow
    When I complete it for a grade between 6 and 12
    Then the bot delivers a lesson plan from the Pakistan 6-12 corpus (PDF named "grade_<n>_<subject>_c<NN>_p<NN>_<lang>.pdf")
    And it does not fall back to an Oxbridge lesson plan
    # Grades 6-12 = the Pakistan 6-12 corpus, gated on LP_612_ENABLED (live per bd-mww73; sandbox DB seeded).
    # Oxbridge is only the fallback when the flag is off or a grade's books are not yet segmented — an
    # Oxbridge reply for a secondary grade is now the FAILURE the driver reports (oxbridge:true).

  @e2e @P1 @L67
  Scenario: Rating a 6-12 lesson plan useful asks whether I taught it
    Given the NIETE bot chat is open
    And a lesson plan from the Pakistan 6-12 corpus has just been delivered to the chat
    When the feedback survey arrives and I tap 👍
    Then the bot asks whether I got to use it in class
    And it offers exactly three replies — "Taught it today", "Planning to", "Not yet"
    And tapping one of them is acknowledged by the bot's own 🙏 reaction on my tap, with no further message
    # bd-b708h. Before this, 👍 ended the survey on a bare thank-you, so lp_feedback.used_in_class
    # was NULL on every 6-12 row — and it is the only signal this lane has that a PDF became a
    # lesson (a render row is a cache miss, not a delivery).
    # Meta bill cut NL1 (bd-w2daa.9): the "Thank you — that helps." text after the answer is gone —
    # the webhook's 👍 reaction on every inbound message is the receipt, and a reaction is not billed.
    # Since FX1 (bd-w2daa.22) the receipt on a usage answer is the bot's OWN 🙏 on her tap
    # (lp612-feedback.shared.js _thank), not the webhook's 👍 (bd-kbo9h0.7: the step said 👍).

  @e2e @P1 @L68
  Scenario: A survey answer that needs no follow-up is receipted by a reaction, not a message
    Given the NIETE bot chat is open
    And a Grades 1–5 lesson plan has just been delivered to the chat without a voice note
    When the feedback survey arrives and I tap 👍
    Then the bot reacts 🙏 to my tap
    And no "Thanks — glad it helped!" (or Urdu «شکریہ — خوشی ہے یہ مفید تھی!») message follows
    And the chat header does not show "typing…" before the 🙏
    # Meta bill cut NL1 (bd-w2daa.9). Same rule for: a repeat tap on the same survey, the
    # "Taught it today / Planning to / Not yet" answer (K-5 and 6-12), and the typed reason after 👎
    # — each used to get a thank-you text; each now gets only a 🙏 reaction (FX1, bd-w2daa.22: our own,
    # replacing the automatic 👍 every message gets; the text goes only if the reaction cannot). Anything that ASKS
    # something still goes: the 👎 "What didn't work?" line and the usage question.
    # Unit: tests/lp-v8/meta-bill-nl1-survey-acks.test.js.
    # UPDATED 2026-10-02 (FX7, bd-w2daa.31): no "typing…" before the 🙏 however slow the write. "Taught it today /
    # Planning to / Not yet" (lp_used_, lp612_used_) settle at the webhook door (reaction-only-taps.js); the 👍
    # with no voice note settles in lp-feedback.service once it has read the plan. Axiom:
    # inbound_typing.reaction_only_tap. Unit: tests/meta-bill-cut/fx7-reaction-only-taps.test.js.

  @e2e @flow @P1 @L69
  Scenario: Tapping the same lesson twice in the Pick Class Flow delivers it once
    Given the NIETE bot chat is open
    And I have opened the LP Flow and navigated to a Grades 1–5 chapter's lesson list
    When I tap the same lesson twice within a minute (re-opening the Flow for the second tap)
    Then both taps close the Flow on its "on its way" screen
    But the chat receives ONE "Preparing" line, ONE lesson-plan PDF and at most ONE voice note
    And ONE feedback survey follows about 30 seconds later
    # Meta bill cut NL2 (bd-w2daa.9): a (teacher, lesson) claim held for 2 minutes in the Flow
    # endpoint's lesson step. Production had 811 same-PDF double sends in 7 days, median gap 19.6 s.
    # After 2 minutes the same tap delivers again; a delivery that failed releases the claim.
    # Unit: tests/lp-v8/meta-bill-nl2-double-tap.test.js.

  @e2e @flow @P2 @L70
  Scenario: The same lesson delivered twice within ten minutes is surveyed once
    Given the NIETE bot chat is open
    And a Grades 1–5 lesson plan has been delivered and its feedback survey has arrived
    When I request the same lesson again three minutes later
    Then the lesson-plan PDF is delivered again
    But no second "Was it useful?" survey arrives for it
    # Meta bill cut NL4 / N2-L04 (bd-w2daa.9): one survey per (teacher, lesson) per 10 minutes,
    # checked when the survey is about to send. A different lesson is still surveyed; after 10
    # minutes the same lesson is surveyed again. Unit: tests/lp-v8/meta-bill-nl4-survey-dedupe.test.js.

  @e2e @config-gated @unit-only @slow @P1 @L72
  Scenario: My own Grades 1–5 plan read in the teacher app gets the Grades 1–5 survey, and my answer is kept
    Given the NIETE bot chat is open on a teacher with "Open in app" on for Lesson Plans
    And I messaged the bot within the last 24 hours
    And I made my own version of a Grades 1–5 lesson plan in the teacher app
    When I open that plan in the teacher app
    Then about 30 seconds later the chat receives the Grades 1–5 "Was it useful?" survey with "👍 Yes, useful" and "👎 Not really"
    And tapping 👍 stores my answer against that lesson plan, not lost
    # bd-h7nsmx: the app's 6-12 routes also serve own and shelf Grades 1–5 plans and record those opens as 'g612'
    # with a Grades 1–5 lesson id. The 6-12 survey's tap then broke a database link and the answer was lost
    # (~17 a day on live, 18 Nov 2026). The lesson id now decides which survey is asked.
    # Unit: tests/lp-v8/app-open-survey-k5-as-g612.test.js.

  # ─────────────────────── Business rules / valid variations ───────────────────────

  @e2e @i18n @P2 @L73
  Scenario: The use question is asked in my language, not the document's
    Given the NIETE bot chat is open on a teacher whose language is Urdu
    And an English 6-12 lesson plan has just been delivered to the chat
    When I tap 👍 on the feedback survey
    Then both the question and all three replies are in Urdu
    # The document's language and the bot's voice are separate territories: ordering an English
    # plan does not switch an Urdu-preference teacher into being spoken to in English.

  @e2e @content-driven @P1 @L74
  Scenario: An Urdu plan that uses ordinary religious vocabulary is delivered, not withheld
    Given the NIETE bot chat is open
    And I have opened the LP Flow
    When I complete it for an Urdu 6-12 segment whose text uses the common word "انبیاء"
    Then a lesson-plan PDF is delivered to the chat
    And the request does not end in silence
    # bd-kpqu6. RELIGIOUS_MARKS is a never-deliver gate: when it fires the teacher gets NOTHING,
    # not a degraded plan. `PROPHET_RE` had no word boundary — Arabic has no working \b — so the
    # bare token "نبی" matched INSIDE the ordinary plural "انبیاء" ("prophets"). Three teachers
    # asked for a lesson on 2026-09-16 between 02:33 and 02:37 and received nothing. The second
    # half of the same fix stops the gate scoring fields no teacher reads (/human_review_reason,
    # /slo/text_verbatim, video titles) — same observable outcome, so it is not a separate
    # scenario: see grade_7_urdu.c11.p062-064.tafheem, which is delivered only because the model's
    # internal routing note is not teacher-facing.

  @e2e @content-driven @P1 @L75
  Scenario: An Islamiat plan names and classifies its surahs correctly, even where the textbook page does not
    Given the NIETE bot chat is open
    And I have opened the LP Flow
    When I complete it for the Grade 11 Islamiat chapter 2 segment on pages 10-12, whose page 11 lists
      سورۃ الانعام and سورۃ الاعراف as Madani surahs
    Then a lesson-plan PDF is delivered to the chat
    And no surah in the plan is named by its opening letters, such as «سورۃ طٰسٓمٓ»
    And no Makki surah is given as a Madani example, and no Madani surah as a Makki one
    And the inheritance rulings are credited to سورۃ النساء, never to سورۃ المائدہ
    # bd-nnd27p. Amena ruled all three errors on the production plan for this segment (2026-10-07).
    # The third came straight off the page: the textbook itself prints Al-An'am and Al-A'raf, both
    # Makki, as Madani examples. RELIGIOUS_MARKS now checks every surah citation against a
    # 114-surah table and refuses the draft, so the ladder re-authors instead of delivering. The
    # teacher still gets a plan, a corrected one. Surahs whose classification is disputed, negations
    # («مدنی نہیں»), exceptions («کے علاوہ») and «مدنی معاشرہ» (Madinan society) are never judged.
    # A sweep of the 954 Islamiat page truths flagged only the book's two real errors.

  @e2e @content-driven @P1 @L76
  Scenario: A plan naming an ordinary person called محمد is delivered, because a reviewer cleared it
    Given the NIETE bot chat is open
    And I have opened the LP Flow
    When I complete it for the Grade 10 Urdu segment whose body names the poet "سیّد ولی محمد"
    Then a lesson-plan PDF is delivered to the chat
    And the plan is not sent back for a revision round
    # bd-zipoe. `محمد` is one of the commonest given names in Pakistan, and RELIGIOUS_MARKS
    # demanded ﷺ after every one — so grade_10_urdu.p2c05.p135-135.tafheem failed five times on
    # Nazeer Akbarabadi's real name, four of them on teacher-facing paths, and auto-repair answered
    # by attaching the Prophet's salutation to a man who is not the Prophet. What clears it is NOT
    # a rule: gate G5c forbids an automated check clearing religious content. It is the G5c
    # native-speaker review itself — 298 phrases decided by Amena Ahmed on 2026-09-17 — carried
    # into the repo as data (bot/vendor/lp-v9/g5c_cleared_names.json). A name the review did not
    # decide is still withheld, which is the scenario below.

  # @unit-only: the outcome hangs on the religious gate reading a model-written Urdu page; the mock lane replays no
  # such page. Unit: tests/lp612/religious-detection-compound-names.test.js
  @e2e @L25 @unit-only @content-driven @P1
  Scenario: A history plan naming Zahiruddin Muhammad Babur is delivered in Urdu, not swapped for English
    Given the NIETE bot chat is open on a teacher whose language is Urdu
    And I have opened the LP Flow
    When I complete it for "grade_7_history.c05.p081-082" (The Mughal Empire) and choose Urdu
    Then a lesson-plan PDF is delivered to the chat
    And the plan is in Urdu, with no note that it was sent in English instead
    # bd-9mc3nz. Production 2026-11-11: the Urdu page set Babur's name as «ظہیر الدین محمد بابر», the
    # religious gate's DETECTION counted that محمد as the Prophet, check 6 refused the page for lacking
    # the human-review hold, and the teacher got English. A محمد straight after an "-ud-din" title is a
    # ruler's laqab, never the Prophet; every real mention is still held (religious-detection-compound-
    # names.test.js pins the guards).

  @e2e @content-driven @P1 @L77
  Scenario: An English-medium plan naming the Quaid is delivered, because the same review cleared the Latin spelling
    Given the NIETE bot chat is open
    And the G5c review has decided "Muhammad Ali Jinnah" is an ordinary person, and the bare name "Muhammad" is the Prophet
    And I have opened the LP Flow
    When I complete it for an English 6-12 segment that carries religious content and whose body names
      "Quaid-e-Azam Muhammad Ali Jinnah" with no honorific after it
    Then a lesson-plan PDF is delivered to the chat
    And the plan is not sent back for a revision round
    # bd-5t71f. The scenario above gave the URDU lane its list; the Latin lane had none, so the same
    # man passed as محمد علی جناح and was refused as Muhammad Ali Jinnah — an English-medium Pakistan
    # Studies lesson naming the founder returned nothing at all. Measured on the Grades 6-12 corpus:
    # 436 unhonorified Latin occurrences on 192 pages across 33 books, grade_7_history alone 93.
    # What clears it is not a rule — gate G5c forbids an automated check clearing religious content —
    # but the same native-speaker review, 134 Latin phrases decided by Amena Ahmed on 2026-09-23
    # (119 ordinary people, 15 the Prophet), carried as data in bot/vendor/lp-v9/g5c_cleared_names_en.json.
    # THIS SCENARIO IS THE LONGEST-PHRASE RULE. Matching is on the word sequence, case-folded with
    # edge punctuation and an English possessive trimmed, and the longest decided phrase present
    # rules; on equal length the blocking mark wins. So the three-word "Muhammad Ali Jinnah" clears
    # even though the one-word "Muhammad" sitting inside it is marked as the Prophet — which is the
    # only reason the reviewer could mark that bare token PROPHET to fail safe without re-refusing
    # every ordinary person on her list. The segment must carry religious content or the gate is
    # never reached: the honorific checks in RELIGIOUS_MARKS run only inside a religious-scope
    # document, so an English maths lesson naming nobody religious would pass this proving nothing.
    # (The bd-nnd27p surah-fact check is the one part of the gate that runs on every plan.)

  @e2e @content-driven @P1 @L78
  Scenario: A chained Latin name the book saluted at the end of the chain is delivered
    Given the NIETE bot chat is open
    And the G5c review has decided the bare name "Muhammad" is the Prophet
    And I have opened the LP Flow
    When I complete it for an English 6-12 segment that carries religious content and whose body names
      "Hazrat Muhammad Rasulullah" with the Arabic salutation after the LAST word of that chain
    Then a lesson-plan PDF is delivered to the chat
    And the plan is not sent back for a revision round
    # bd-6ld74. A chained name carries ONE salutation and it sits at the END of the chain, but the
    # honorific test looked only immediately after the matched name token — so the gate demanded a
    # second stamp mid-chain and refused a line the book had already saluted correctly. This is the
    # single commonest shape left after bd-5t71f: of the 18 unresolved occurrences measured on the
    # Grades 6-12 corpus, 15 are this one, 14 of them one unit title repeated across three pages in
    # grade_8_english and 1 in grade_9_english. The Urdu lane was given this on the same G5c ruling;
    # the Latin lane never was, so the same sentence passed in Urdu and was refused in English.
    # THIS SCENARIO IS THE "WALK TO THE END OF THE CHAIN" RULE, and nothing more. It moves only
    # WHERE the stamp is looked for, never WHETHER one is required: the words the gate is allowed to
    # walk past are a closed list of romanised chain tokens, it walks at most four of them, and the
    # salutation itself ends the walk. A chain that runs out with no salutation is still withheld —
    # the outline below pins that, and it is the row that fails if this ever becomes a bypass.

  @e2e @content-driven @P1 @L79
  Scenario: A Latin honorific the book printed reaches the teacher as the Arabic stamp
    Given the NIETE bot chat is open
    And the G5c review has decided "Hazrat Muhammad PBUH" is the Prophet, correctly saluted
    And I have opened the LP Flow
    When I complete it for an English 6-12 segment that carries religious content and whose body names
      "Hazrat Muhammad" with the Latin honorific "(PBUH)" directly after it
    Then a lesson-plan PDF is delivered to the chat
    And the delivered plan carries the Arabic stamp after that name, not the Latin abbreviation
    # bd-b7txa, the gap the outline below used to declare open. Two occurrences in the whole Grades
    # 6-12 corpus — one "... SAW" in grade_9_mathematics and one "... PBUH" in
    # grade_10_pak_studies_english — where the BOOK saluted the Prophet in Latin and the gate, which
    # reads only the Arabic stamp, called the line unsaluted and withheld the lesson.
    # THE GATE DID NOT MOVE, and that is the whole design. Asked whether a Latin PBUH/SAW should
    # satisfy the gate, the G5c reviewer said it should; but the only way to do that INSIDE the gate
    # is to stop refusing PBUH/SAW on sight, which reverses her own "what the teacher reads must be
    # our stamp". So the fix sits ABOVE the gate: a normalisation pass rewrites the printed
    # abbreviation to the Arabic stamp before the gate runs, and the gate then passes the line on
    # its existing, unchanged rule. Both halves of her ruling survive — the salutation is no longer
    # called absent, and what the teacher receives is the stamp.
    # The second Then is the load-bearing half. If the plan were delivered still reading "(PBUH)",
    # this scenario would be green and the ruling broken.

  @e2e @content-driven @P1 @L80
  Scenario: An "Urdu" plan that is really English is refused, and the English lesson is delivered instead
    Given the NIETE bot chat is open on a teacher whose language is Urdu
    And I have opened the LP Flow
    When I complete it for a 6-12 segment from an English-medium book, and the overlay pass answers in
      English with its Urdu only inside the brackets — "Chapter 10 (کیمیائی توازن)"
    Then a lesson-plan PDF is still delivered to the chat — the refusal is not silence
    And what she receives is the English lesson, flagged by the honest caption
    And she is never handed a plan that presents itself as Urdu and reads as English
    # bd-htw51 / bd-y478d / bd-9a2sf. Two fixes to this gate each answered half the question and each
    # re-opened the other half, because ONE number cannot answer both. Measured on real deltas: a
    # genuine Urdu line carrying a bare English term of record — «باب 10 · Chemical Equilibrium» —
    # scores 0.371 Urdu, while an English line with an Urdu gloss — «Chapter 10 (کیمیائی توازن)» —
    # scores 0.439. The impostor scores HIGHER, so no threshold could separate them. What separates
    # them is WHERE the Urdu sits, so the gate now asks two questions: a FLOOR on the merged overlay
    # with all-Latin brackets discounted, and a CATEGORICAL check on THIS call's delta with every
    # bracket stripped — if no Urdu survives outside the brackets, the model answered in English.
    # Refusing is the kind outcome: the worker falls back to the English document it kept intact,
    # the row records overlay_dropped, and lp612.overlay.pass carries outcome=failed. The silent
    # alternative was an English page delivered under an Urdu claim, which is what 8 of the 23
    # attempted 6-12 repair rows were on 2026-09-18.

  @e2e @content-driven @P1 @L81
  Scenario: A سیرت lesson already held for review is delivered in Urdu when the overlay keeps the ﷺ
    Given the NIETE bot chat is open on a teacher whose language is Urdu
    And I have opened the LP Flow
    And the segment's English document already carries the G5c native-speaker review hold
    When I complete it for that Grade 9 Islamiyat segment from an English-medium book, and the overlay
      pass returns the topic title as "سیرت کا سبق: نبی کریم ﷺ کی زندگی"
    Then a lesson-plan PDF is delivered to the chat
    And what she receives is the Urdu page, not the English fallback
    # The overlay pass now lints the MERGED page before it is allowed out, and this is the scenario
    # that proves the hold DISCRIMINATES: same سیرت lesson, same Islamiyat chapter, same title — and
    # it is delivered, because the honorific is there and the document was already a review item.
    # The gate refuses the defect, not the subject. It is worth its own line because the failure it
    # guards is invisible: a future widening of RELIGIOUS_MARKS could kill every Urdu Islamiyat
    # overlay and nothing would say so — the fallback to English is silent by design, which is the
    # kind outcome the scenario above describes. The review hold in the Given is load-bearing: an
    # overlay that INTRODUCES religious content onto a document nobody flagged is refused even with
    # the honorific, because then the Urdu page would be the first anyone saw of it.

  @e2e @content-driven @language @P1 @L82
  Scenario: An Urdu 6-12 plan keeps the board in English and explains each board block in one Urdu line
    Given the NIETE bot chat is open on a teacher whose language is Urdu
    And I have opened the LP Flow
    When I complete it for a Grade 8 segment from an English-medium book
    Then a lesson-plan PDF is delivered to the chat
    And every board block on it is still in English, the words the class copies into their notebooks
    And under each board block sits one Urdu line, right to left, saying what that block is for
    # bd-oak77.42. A Grade 8 teacher asked for the lesson explained in Urdu, and the Urdu plan still
    # handed her whole English board blocks with no word of Urdu near them. The board stays English
    # because the book and the exam are English; the one Urdu line is for the teacher. Books whose
    # medium is Urdu already write the board in Urdu, so they get no extra line. A reused plan
    # missing the line is still delivered, and the top-up pass adds the line later.

  @e2e @content-driven @language @P2 @L83
  Scenario: An Urdu 6-12 plan numbers its sections and support pages in Urdu, not Latin letters
    Given the NIETE bot chat is open on a teacher whose language is Urdu
    And I have opened the LP Flow
    When I complete it for a 6-12 segment
    Then a lesson-plan PDF is delivered to the chat
    And the five section bands carry the badges ۱ to ۵, in lesson order
    And the support-page bands carry the badges الف، ب، ج in turn
    And the board-order list is numbered in Urdu digits
    And an English plan for the same segment still shows the badges A to E and A, B, C
    # bd-psa3u. The Urdu initials collide (تعارف and تدریس both start with ت), so the Urdu section
    # badge is the section's place, not its first letter. Renderer change in vendor/lp-v9
    # (lib/template.js, lib/overlay.js); English output is unchanged.

  @e2e @content-driven @language @P2 @L84
  Scenario: The common-mistakes box asks what pupils say or write, in both languages
    Given the NIETE bot chat is open on a teacher whose language is <language>
    And I have opened the LP Flow
    When I complete it for a 6-12 segment whose plan lists common mistakes
    Then a lesson-plan PDF is delivered to the chat
    And the mistakes box column is headed "<label>"

    Examples:
      | language | label                     |
      | English  | What pupils say or write  |
      | Urdu     | طلبہ کیا کہتے یا لکھتے ہیں |
    # bd-k3ry8. The column lists what a pupil actually says or writes when they get it wrong, so
    # the teacher can recognise the mistake in class.

  @e2e @content-driven @P2 @L85
  Scenario: Diagram labels on a 6-12 plan stay readable on a phone
    Given the NIETE bot chat is open on a teacher whose language is English
    And I have opened the LP Flow
    When I complete it for a Grade 9 Chemistry segment whose plan carries a labelled diagram
    Then a lesson-plan PDF is delivered to the chat
    And no diagram label on it is smaller than the diagram floor, about 8.7px on the phone page
    And a molecule figure's formula slot holds a formula, never a sentence
    And a long warm-up label sits on its own line instead of squeezing the warm-up text
    # bd-oak77.15 / .24 / .31. The floor is 14px on the A4 page the diagram engine draws, which the
    # phone page scales to about 8.74px. A figure that cannot fit its labels at that size is widened
    # or refused, never shrunk. Prose in the formula slot is moved to the name line and the linter
    # flags it as a blocking FIGURE defect.

  @e2e @content-driven @P2 @L86
  Scenario: A worked scenario never guesses the gender of an unnamed character
    Given the NIETE bot chat is open on a teacher whose language is English
    And I have opened the LP Flow
    When I complete it for a 6-12 segment whose worked example has a helper nobody names, such as "the shopkeeper"
    Then a lesson-plan PDF is delivered to the chat
    And that helper is given a name, or called they/them every time
    And each learning objective the plan invents a code for gets its own code, O1, O2, O3, never a repeat
    # bd-oak77.32. A Grade 8 plan called an unnamed lab assistant "she", then "he". The author brief's
    # gender-neutral rule now covers unnamed characters. Separately, subjects with no curriculum SLO
    # code invent O1-style codes, and a repeated one made homework tagged to the third objective read
    # as untaught; the author sanitizer now renumbers a repeat and leaves the first occurrence alone.

  @e2e @content-driven @P2 @L87
  Scenario: The last lesson of a chapter names no next lesson
    Given the NIETE bot chat is open on a teacher whose language is English
    And I have opened the LP Flow
    When I complete it for the last 6-12 segment of a chapter
    Then a lesson-plan PDF is delivered to the chat
    And the lesson strip on page 1 shows no "next" lesson
    # bd-oak77.38, the mirror of bd-oak77.33 (a first lesson printed an invented "previous").
    # The corpus marks a last lesson with an empty next_segment_id; the prompt tells the model
    # sequence.next must be null and the author sanitizer drops whatever it wrote anyway.

  @e2e @negative @content-driven @P1 @L88
  Scenario: An Urdu overlay that drops the honorific is refused, and the English lesson is delivered instead
    Given the NIETE bot chat is open on a teacher whose language is Urdu
    And I have opened the LP Flow
    When I complete it for a Grade 9 Islamiyat segment from an English-medium book, and the overlay
      pass returns the topic title as "سیرت کا سبق: نبی کریم کی زندگی" — the Prophet named, the ﷺ dropped
    Then a lesson-plan PDF is still delivered to the chat — the refusal is not silence
    And what she receives is the English lesson, flagged by the honest caption
    And she is never handed an Urdu page whose religious content no native speaker has cleared
    # Gate G5c, on the lane that never asked it. The authoring climb refuses a document still
    # carrying a RELIGIOUS_MARKS defect; the overlay pass had only two gates — is it Urdu, and does
    # it cover enough pointers — and the coverage gate's own checker emits exactly one code,
    # OVERLAY_MISSING. There was no religious code on this lane to trip. The strings the overlay
    # translates include the chapter and topic TITLES, which on Islamiyat, Urdu and Pak Studies are
    # exactly where a prophet or a companion gets named, so the model could put the Prophet on the
    # page without the honorific and nothing between its reply and delivery would look.
    # NOT a restatement of either scenario near it. "…is really English…" is the LANGUAGE gate — a
    # different trigger. "…is still withheld" is the AUTHORING climb — a different OUTCOME: there
    # she gets no PDF at all, here she gets the English one, because the worker keeps the English
    # document intact as its fallback and this refusal lands in that same catch.
    # An overlay that INTRODUCES religious content onto an unflagged document is held by the same
    # rule and looks identical to her, so it is not a separate scenario.

  @e2e @flow @P1 @L89
  Scenario: Under route-all, a typed lesson-plan request opens the Flow with the textbook line inside it
    Given the NIETE bot chat is open on a deployment with LP_612_ROUTE_ALL on
    When I send a free-text request like "make me a lesson plan on photosynthesis"
    Then the bot sends ONE message: the "📘 Lesson Plans" card with its "Pick Class" button
    And its body opens with "Lesson plans now come straight from your own textbook…" (Urdu: «اب سبق کے منصوبے آپ کی اپنی درسی کتاب سے بنتے ہیں۔…»)
    And the usual "Pick your class, subject and chapter…" line follows in the same body
    And no separate text bubble with that textbook line arrives before or after the card
    # Meta bill cut NL3 (bd-w2daa.9): the redirect line was its own billed text a second before the
    # Flow (99.3% followed within 15 s). The voice door and the drained-Gamma-job door do the same.
    # The menu tap, the bare "lp" keyword and the ice-breaker keep the plain body (no line).
    # Unit: tests/lp-v8/meta-bill-nl3-redirect-in-flow.test.js, bd-oak77-9-route-all.test.js.

  @e2e @content-driven @P2 @L04
  Scenario: A natural-language request returns the curriculum fallback, not a generated plan
    Given the NIETE bot chat is open
    When I send a free-text request like "make me a lesson plan for grade 4 science on the water cycle"
    Then the bot does not generate a freeform lesson plan
    And it replies with the curriculum fallback inviting me to type "menu"
    # bd-2540 removed the teacher-triggerable freeform (Gamma) generation.

  # No lane drives it end to end (the mock lane records it BLOCKED, lesson-plan.cjs says why): it needs the worker to stop mid-render (a deploy, a render
  # past the stale window), after which the stale-request recovery re-queues the ask. Before, the re-queued
  # job lost its curriculum row: dropped here, and generated as a freeform plan where freeform generation
  # still runs. Unit: tests/lesson-plan-lifecycle/requeue-grounded.test.js, stale-recovery-limit.test.js.
  @e2e @P2 @L90
  Scenario: A curriculum plan whose preparation was cut off is prepared again from the topic I asked for
    Given I asked for a lesson plan on a curriculum topic and it was being prepared
    And its preparation stopped before the plan was sent to me
    When the bot picks my request up again
    Then I am sent the plan for the curriculum topic I asked for
    And I am never sent a different, generated plan in its place

  @e2e @voice @P2 @L05
  Scenario: A voice lesson-plan request is transcribed and answered like the text path
    Given the NIETE bot chat is open
    When I send a voice note asking for a lesson plan
    Then the bot transcribes it and replies (by voice and/or text) without erroring
    And the outcome matches the text path — the curriculum fallback for an out-of-catalog request
    And the spoken reply does not promise a lesson plan it will not deliver

  # ─────────────────────────────── Negative ───────────────────────────────


  @e2e @negative @P2 @L94
  Scenario: A thumbs-down asks why, and never asks whether I taught it
    Given the NIETE bot chat is open
    And a lesson plan from the Pakistan 6-12 corpus has just been delivered to the chat
    When the feedback survey arrives and I tap 👎
    Then the bot asks me to say what was wrong, in my own words
    And it does not ask whether I got to use it in class
    # Asking a teacher who has just said the plan was no use whether she taught it reads as not
    # listening — the reason window is the only follow-up on this branch.

  @e2e @negative @content-driven @P1 @L95
  Scenario: A plan that names the Prophet without an honorific in teacher-facing text is still withheld
    Given the NIETE bot chat is open
    And I have opened the LP Flow
    When I complete it for a segment whose teacher-facing body names the Prophet with no honorific
    Then no lesson-plan PDF is delivered
    # The boundary fix narrows WHERE the gate looks, never WHETHER it holds. Gate G5c stands:
    # automated checks do not clear religious content, and native-speaker review remains a hard
    # hold before any teacher delivery. A plan that reaches this state is a review item, not a
    # delivery — bd-qzitp is the regression this pins.
    # bd-zipoe does not move this line: the cleared-name list only ever CLEARS, and only the exact
    # phrases the reviewer saw. An unreviewed name — even one shaped exactly like a cleared one —
    # is not cleared. Fail-closed, always.

  @e2e @negative @content-driven @P1 @L96
  Scenario Outline: A Latin name the G5c review did not clear still withholds the lesson
    Given the NIETE bot chat is open
    And I have opened the LP Flow
    When I complete it for an English 6-12 segment that carries religious content and whose body names
      "<name>" with no honorific after it
    Then no lesson-plan PDF is delivered
    Examples:
      | name                    | why the review does not clear it                                  |
      | Muhammad                | she ruled the bare token MIXED and marked it the Prophet to fail safe |
      | Muhammad Zubair Farooqi | she never saw this name, and an unreviewed name is not a cleared name |
    # bd-5t71f, the other direction of the scenario above, and the one that matters more. Only a
    # phrase the reviewer marked as an ordinary PERSON clears; a phrase she marked as the Prophet
    # never clears, and a name absent from her list is refused exactly as it was before this change.
    # Fail-closed, always. Row 2 is the protection that a shape is not a clearance: "Muhammad Zubair
    # Farooqi" is built like "Muhammad Ali Jinnah" and is still withheld, because the alternative —
    # deciding by grammar which Muhammad is which — is the automated clearance G5c forbids. If this
    # row ever delivers, the gate has started deciding on the reviewer's behalf.
    # The gap this outline used to declare open is now CLOSED: she marked "Hazrat Muhammad PBUH" /
    # "… SAW" as the Prophet, correctly, and a line the BOOK saluted in Latin no longer stays
    # withheld — it is rewritten to the Arabic stamp before the gate reads it and DELIVERS, which is
    # bd-b7txa and the scenario "A Latin honorific the book printed reaches the teacher as the
    # Arabic stamp" above. The honorific test itself is unchanged and still reads only ﷺ and the
    # Arabic form. Neither row here is touched by that: neither carries a salutation of any kind, in
    # any script, so neither is rewritten and both stay withheld.

  @e2e @negative @content-driven @P1 @L97
  Scenario Outline: A Latin salutation the gate cannot reach still withholds the lesson
    Given the NIETE bot chat is open
    And I have opened the LP Flow
    When I complete it for an English 6-12 segment that carries religious content and whose body reads
      "<body>"
    Then no lesson-plan PDF is delivered
    Examples:
      | body                                          | why it is still withheld                                                |
      | Hazrat Muhammad Rasulullah, the final Prophet | the chain runs out with no salutation at its end, so walking to the end finds nothing to read |
      | Hazrat Muhammad Rasulullah (PBUH)             | the Latin honorific is not against the name, so the rewrite never reaches it, and a Latin salutation is not the stamp |
      | Muhammad saw the crescent moon that evening   | a lower-case "saw" is ordinary English, never a salutation, so nothing is rewritten and the name stands unsaluted |
    # The fail-closed half of the two scenarios above, one row per control. Row 1 bounds the walk:
    # it may only find a salutation, never invent one. Row 2 bounds the rewrite: it fires only on an
    # honorific printed directly against the name, so a chain is not laundered by an abbreviation
    # sitting at the far end of it. Row 3 is the one a blind rewrite would get catastrophically
    # wrong — "saw" is also the past tense of "see", so a rewrite that matched it case-insensitively
    # would stamp scripture into an ordinary sentence about the sky. Bare "SAW" is excluded for the
    # same reason; only the enclosed forms and "SAWW" are read as honorifics.
    # If any row here ever delivers, the change has stopped being about WHERE the stamp is looked
    # for and has started clearing religious content on the reviewer's behalf, which G5c forbids.

  @e2e @negative @content-driven @coverage @P1 @L98
  Scenario: A cache repair that cannot clear its religious content leaves my lesson exactly as it was
    Given a 6-12 Urdu lesson I have already been served, stored and serving from the cache
    And the overlay repair job tops that stored lesson up with the pointers the current gate offers
    When the handful of strings it asks for come back clean, but the page they merge into still
      names the Prophet without the honorific
    Then nothing is written — the stored document and its PDF are left exactly as they are
    And the renders row is not patched, so every later cache hit serves me the lesson I already had
    And I am never quietly given a page whose religious content no native speaker has cleared
    # The REPAIR lane, not the request lane. The backfill walks the renders table, pulls each stored
    # document, tops its overlay up and writes back over the row's OWN R2 keys — so an uncleared
    # translation here replaces the lesson permanently, for every future hit, with no teacher action
    # to trigger it and nobody watching. Before this the whole chain mentioned religious content
    # nowhere.
    # What makes it its own scenario and not a restatement of the refusal above is WHERE the gate
    # measures: on the MERGED document, never on the delta this call asked for. Judged on the delta
    # alone the strings above are spotless and the repair ships with the defect still on the page.
    # And the assertion here is the ABSENCE OF A WRITE, not the presence of an error — a hold that
    # fires after the upload has already happened protects nobody.
    # @coverage, not a live WhatsApp drive: the trigger is the operator-run backfill script, so no
    # driver on this lane can reach it. Executed instead by the jest e2e over the real chain
    # (tests/lp612/overlay-topup-religious-gate.e2e.test.js), which doubles only supabase, R2, the
    # model and the renderer, and asserts the upload and row-update CALL COUNTS.

  @e2e @flow @content-driven @coverage @unit-only @P1 @L158
  Scenario: Every lesson a chapter has is listed, even though the whole catalogue is bigger than one read
    Given the Grades 1-5 catalogue holds more current lessons than the database returns in one read
    And the database may hand back an unordered read's rows in a different order each time
    When I open a chapter's lesson list in the LP Flow or the teacher app
    Then every lesson that chapter has is listed, none missing and none twice
    # bd-97daxo.18 (queue #437): sandbox 5-6 Nov listed 3,770 of 4,655 lessons and the rest vanished from
    # the menus. The availability read now pages in a fixed order (lesson_id, id), so its windows cannot
    # overlap or skip. @coverage, not a live drive: the fault needs the server to reorder rows between
    # pages, which no driver can force. Executed by tests/lp-v8/bd-97daxo.18-available-ids-ordered.test.js.
    # Companion (bd-mg0vld): an empty teacher-app list now logs lp.v8.lessons_empty with the branch that
    # emptied it; a log line only, nothing a teacher sees.

  @e2e @flow @negative @P2 @L06
  Scenario: A grade with no lesson plans shows a friendly message
    Given the NIETE bot chat is open
    And I have opened the LP Flow
    When I pick a grade that has no lesson plans yet
    Then the bot replies that no lesson plans are available for that grade yet
    # The picker only offers grades with content, so a tap cannot reach this; a stale client can. The
    # mock lane forges that client's data_exchange ({step: grade, grade: 0}) and reads the Flow error:
    # "No lesson plans available for Grade 0 yet. Try another class or check back soon."

  @e2e @flow @negative @P3 @L07
  Scenario: A subject with no chapters for that grade is refused politely
    Given the NIETE bot chat is open
    And I have opened the LP Flow and picked a grade
    When I pick a subject that has no lesson plans for that grade
    Then the bot replies that no lesson plans exist for that subject and grade yet
    # Driven the same way: {step: subject, grade: 1, subject: Astronomy} → "No Astronomy lesson plans
    # for Grade 1 yet." (pakistan-lp-endpoint.js selectSubject).

  @e2e @edge @negative @P3 @L08
  Scenario: "/lesson plan" is not a recognised keyword and falls through to natural language
    Given the NIETE bot chat is open
    When I send "/lesson plan"
    Then the bot does not open the Lesson Plans card
    And it handles the message as a natural-language request
    # Only "/lp" carries the slash; "/lesson plan" (slash + space) misses the keyword match.

  @e2e @negative @known-fail @P2 @L09
  Scenario: A photo gets no reply when pic-to-LP is disabled
    Given the NIETE bot chat is open
    And pic-to-LP is not enabled on this deployment
    When I send a photo of a textbook page
    Then the bot should still reply with something (at minimum its "text or voice only" fallback)
    But it currently sends no response at all — a silent dead-end (F-LP-PIC)

  # ─────────────────────────────── Known issue ───────────────────────────────

  @e2e @flow @i18n @known-issue @P3 @L10
  Scenario: The Pick Class Flow renders in English for an Urdu-preference teacher
    Given the NIETE bot chat is open on a teacher whose language is Urdu
    When I open the LP Flow
    Then the Flow screens and the "Sending…" ack are shown in English
    # English is the deliberate floor for this asset-poor surface (F-LP-i18n).

  @e2e @lesson-plan @coaching @P2 @L99
  Scenario: The first lesson plan of the day is followed by one coaching ask, and only the first
    # Verified on mock (2026-12-09, run 20261209-051024-e1d12bf-mock, commit e1d12bf) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who has taken no lesson plan today
    When I take a K-5 lesson plan before 14:00 PKT
    Then the PDF arrives exactly as it does today
    And a short while later the bot asks whether I would like that lesson recorded and coached
    And the ask offers "Record my lesson" and "Not today"
    When I take a second lesson plan the same day
    Then no second ask arrives
    # R8 §4.1. The ask is booked from lp-v8-delivery.service.js after the 'sent' download row, for
    # asset_kind='lesson' only (an answer key books nothing), and "first of the day" is not a counter:
    # it is teacher_nudges UNIQUE (user_id, nudge_date, kind), so the second booking collides and
    # inserts nothing. Nothing here costs the teacher her PDF — the hook is wrapped and non-fatal.
    # Gated on LP_COACHING_ASK_ENABLED; with the flag unset no row is written at all.
    # @wip — authored with the change, driven and promoted by the sandbox E2E run.
  # ──────────────── The 15:00 quiz offer on the lessons a teacher planned ───────────────
  # A quiz written from the slide script of the exact lesson version the teacher received —
  # no recording anywhere in it. Gated by LP_QUIZ_OFFER_ENABLED + TEACHER_NUDGES_ENABLED on
  # the worker that owns the `main` queue. On sandbox the send time can be moved
  # (LP_QUIZ_OFFER_SEND_HOUR_PKT / _MINUTE_PKT) so a run does not wait for 15:00.
  # The driver number must have users.role='teacher' and must have written to the bot
  # within 24 hours (the free-form window), or the offer is skipped as window_closed.

  @e2e @quiz @config-gated @P1 @L100
  Scenario: At the send hour a teacher who planned one lesson is offered a quiz
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took one K-5 lesson plan today before 14:00 PKT
    And the teacher has not recorded a lesson or made a quiz today
    When the send hour passes and the teacher-nudge sweep runs
    Then the bot says the teacher planned that lesson's topic today and offers a short quiz on it
    And the message has the buttons "Make the quiz" and "No thanks"
    And the message says "planned", never "taught" or "recorded"

  @e2e @quiz @config-gated @P1 @L101
  Scenario: A lesson plan read in the teacher app earns the same afternoon quiz offer as one received on WhatsApp
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who asked for a K-5 lesson plan today before 14:00 PKT and read it in the teacher app
    And the plan was NOT also delivered as a WhatsApp document
    And the teacher has not recorded a lesson or made a quiz today
    When the send hour passes and the teacher-nudge sweep runs
    Then the bot sends the same offer a WhatsApp-delivered plan gets: that lesson's topic, "Make the quiz" and "No thanks"
    And the teacher gets at most one offer today
    # An app open (niete_lp_opens, plan_kind k5, viewer or hand-off) counts as "took this plan" exactly like a
    # niete_lp_downloads 'sent' row (lp-app-opens.store, read by lp-quiz-offer downloadsFor). The version is the lesson
    # asset current when she opened it, and the same exact-version slide-script rule applies. A plan both delivered and
    # opened is one lesson. No switch (bd-2wgr3d.22.1). No new message, string or button.

  @e2e @quiz @config-gated @P2 @L102
  Scenario: A plan handed from the teacher app to another app earns the afternoon quiz offer too
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher whose only plan today was opened from the teacher app in another app (source external)
    When the send hour passes and the teacher-nudge sweep runs
    Then the bot sends the same offer a WhatsApp-delivered plan gets
    # A hand-off only ever starts inside the app, so it is a plan taken (operator, 14 Oct 2026; bd-2wgr3d.22.1).

  @e2e @lesson-plan @wip @draft @P2 @L103
  Scenario: A lesson read in the teacher app shows the received tick on both lesson lists
    Given the NIETE bot chat is open on a teacher who opened one K-5 lesson plan in the teacher app's viewer
    And that lesson was never delivered to the teacher as a WhatsApp document
    When the teacher opens the lesson plan Flow and picks that lesson's grade, subject and chapter
    Then that lesson's row starts with ✓ and the chapter's other untaken lessons start with ○
    And the teacher app's lesson list for that chapter marks the same lesson as received
    # The tick reads niete_lp_downloads 'sent' OR any K-5 niete_lp_opens row, viewer or hand-off (lp-v8-delivery
    # downloadedLessonIds -> lp-app-opens.store viewerOpenedLessonIds, one capped read per list). Any version counts.
    # An answer key opened in the viewer logs the assessment's own lesson id, as a WhatsApp delivery of the
    # assessment does. No switch (bd-2wgr3d.22.1). No new string; title lengths unchanged.

  @e2e @quiz @config-gated @P1 @L104
  Scenario: A lesson with no quiz source is not offered
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took one K-5 lesson plan today before 14:00 PKT
    And the version of that lesson the teacher received has no slide script in the lesson source store
    When the send hour passes and the teacher-nudge sweep runs
    Then the bot sends the teacher no afternoon quiz offer
    And the teacher's offer row for today is skipped with the reason "no_quiz_source", not "no_lesson"
    And the day's lp_quiz.cohort_built event counts that teacher under skipped.no_quiz_source
    # The cohort uses the same exact-version check /quiz uses (lp-asset-source.store resolvableVersions, which /quiz also calls:
    # lesson_id, version_stamp, content_hash). A script for an OLDER version of the same lesson does not
    # count — a quiz from it would ask about a page the teacher does not hold. A teacher with one lesson
    # that has a script and one that does not is still offered, for the lesson that has one.

  # ADDED 2026-11-22 (bd-pdwwk4.2). @no-mock-driver: the mock lane cannot age the teacher's last message past
  # 24 hours. Executed through the real sweeper in tests/qfix-offers/held-path.test.js.
  @e2e @quiz @wip @draft @config-gated @unit-only @negative @P2 @L60
  Scenario: An afternoon quiz offer held back because my window closed says on its row whether anything reached me
    Given the NIETE bot chat is open on a teacher who took one K-5 lesson plan today before 14:00 PKT
    And the teacher's last message to the bot was more than 24 hours before the send hour
    When the send hour passes and the teacher-nudge sweep runs
    Then the teacher gets no free-form quiz offer
    And with app_settings "quiz_offer_closed_window" set to trace, the offer row's context has held_path "template" when the reminder template reached the teacher, and "none" otherwise
    And with the switch missing, the row is skipped exactly as before, with no held_path
    # lp-quiz-offer send(): window_closed / window_closed_template carry {held_path} on the row context and on the
    # lp_quiz.offer_skipped event; a dry-run reminder template reached nobody, so it is "none". No message, string
    # or button changes.

  @e2e @quiz @config-gated @P1 @L105
  Scenario: An Islamiyat lesson plan, or an Urdu Hamd or Naat chapter, is never made into a quiz until its religious review
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took one Grade 5 Islamiyat lesson plan and one Grade 5 Maths lesson plan today before 14:00 PKT
    When the send hour passes and the teacher-nudge sweep runs
    Then the afternoon quiz offer names the Maths lesson and nothing from Islamiyat
    And typing /quiz lists the Maths lesson and no Islamiyat lesson
    And a teacher whose only lesson today was Islamiyat gets no offer, and their offer row is skipped with the reason "religious_review_pending", not "no_lesson"
    And the same holds for chapters 1-3 of every K-5 Urdu book (Hamd, Naat and the Prophet's life): a story chapter is offered, a Naat chapter is not
    # One predicate (quiz/lp-religious-hold) is read at every door into an lp_v8 quiz: the cohort build, a tap on a class
    # of an offer already out (answered "this lesson plan cannot be made into a quiz"), the /quiz provider and remake.
    # A code constant, so it holds with no setting changed; lifting it is a reviewed change. Unit: tests/quiz/lp-quiz-religious-hold.test.js.

  @e2e @quiz @config-gated @P2 @L106
  Scenario: A teacher in the A/B trial's August group is quizzed on the August plan the app showed them
    # Verified on mock (2026-12-10, run 20261210-050506-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given the lesson-plan A/B trial is on and my school is in the group that reads the August plans
    And the NIETE bot chat is open on that teacher, who read a Grade 1-5 chapter 3-8 lesson in the teacher app today before 14:00 PKT
    When the send hour passes and the teacher-nudge sweep runs
    Then the afternoon quiz offer names that lesson
    And when I tap "Make the quiz" the quiz is written from the August version of the lesson, the one the app showed me
    # lp-app-opens.store: the app's Open (lp-v8-browse lessonPdfUrl) serves group A the August asset
    # (lp-ab-ch310); an open resolves to the newest August row that existed when it was opened. Out-of-scope
    # chapters, group B and no group read the version current at the open, as before. The day's
    # lp_quiz_offer.cohort event counts teachers by surface: wa, app, both.

  @e2e @quiz @config-gated @P2 @L107
  Scenario: A teacher who planned lessons for two classes gets a list to pick from
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took lesson plans for Grade 4 Maths and Grade 5 Urdu today
    When the send hour passes and the teacher-nudge sweep runs
    Then the bot sends a list with a "Choose a class" button
    And the list has one row per class titled like "Grade 4 · Mathematics", each showing that class's lesson topics
    And the last row is "Not today"

  @e2e @quiz @config-gated @P2 @L108
  Scenario: A teacher's first afternoon offer carries the intro film in their language
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given LP_QUIZ_OFFER_INTRO_VIDEO_UR and LP_QUIZ_OFFER_INTRO_VIDEO_EN name films in the bucket
    And the NIETE bot chat is open on an English-speaking teacher who took one K-5 lesson plan today before 14:00 PKT
    And the teacher has never been shown the afternoon offer's film
    When the send hour passes and the teacher-nudge sweep runs
    Then the offer arrives with the English film as its video, above the same text and the buttons "Make the quiz" and "No thanks"
    And on the teacher's next afternoon offer there is no film
    # LP_QUIZ_OFFER_INTRO_VIDEO_SHOWS (default 1) showings per teacher, counted in user_feature_first_use under
    # 'lp_quiz_offer' — the coaching offer's film count is separate. A film that fails to send leaves plain buttons.

  @e2e @quiz @config-gated @P2 @L109
  Scenario: A two-class offer with the intro film is ONE message — the film above three buttons
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the offer films are configured
    And the NIETE bot chat is open on a teacher who planned lessons for two classes today and has never been shown the film
    When the send hour passes and the teacher-nudge sweep runs
    Then one message arrives: the film as its video, the list's text with one line per class naming that class's lesson topics, and the film's one-line caption as its footer
    And it has three buttons: one per class (titled like "Grade 4 · Maths") and "Not today"
    And tapping a class button makes the quiz for that class exactly as tapping its list row did
    # UPDATED 2026-10-01 (Meta bill cut, NO3 / N2-U01): a list message cannot carry a video header,
    # so this used to be the film as its own message and then the list. Three reply buttons hold two
    # classes and "Not today", and a buttons message CAN carry the film (lp-quiz-offer.service.js
    # twoClassFilmOffer). The button ids are the list rows' ids (lpquiz_pick_<nudge>_<class>,
    # lpquiz_none_<nudge>); handleButton routes them to handleListPick. Any class title over 20 code
    # points even with its short subject name, or a body over 1,024, keeps the film-then-list shape.

  @e2e @quiz @config-gated @P2 @L110
  Scenario: An offer for three or more classes sends the intro film first, then the list
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the offer films are configured
    And the NIETE bot chat is open on a teacher who planned lessons for three classes today and has never been shown the film
    When the send hour passes and the teacher-nudge sweep runs
    Then the film arrives first as its own video, with a one-line caption
    And the list of classes arrives after it
    # A list message cannot carry a video header, and three classes plus "Not today" do not fit
    # three reply buttons.

  @e2e @quiz @language @config-gated @P2 @L111
  Scenario: The Urdu afternoon offer writes its numbers in Western digits
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on an Urdu-speaking teacher who planned lessons for two classes today
    When the send hour passes and the teacher-nudge sweep runs
    Then the offer says "8 سوالوں" and the rows read like "جماعت 4 · ریاضی", with no Urdu digits
    # Same as the coaching offer and the quiz PDF. LP_QUIZ_OFFER_NATIVE_DIGITS=on brings back ۸ / ۴.

  @e2e @quiz @config-gated @negative @P2 @L112
  Scenario: A teacher coached today is not offered the afternoon quiz
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took a lesson plan today
    And the teacher sent a classroom recording for coaching today
    When the send hour passes and the teacher-nudge sweep runs
    Then no afternoon quiz offer arrives
    And the teacher's lp_quiz_offer row for today is skipped with reason coached_today

  @e2e @quiz @config-gated @edge @P2 @L113
  Scenario: A lesson planned after 14:00 is offered on the next school day
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took a lesson plan today at 16:00 PKT and none before 14:00
    When the send hour passes today
    Then no afternoon quiz offer arrives today
    And at the send hour on the next school day the offer names that lesson
    # Friday after 14:00 lands on Monday.

  @e2e @quiz @config-gated @negative @P3 @L114
  Scenario: An assessment day is not offered a quiz
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher whose only lesson plan today is an assessment segment
    When the send hour passes and the teacher-nudge sweep runs
    Then no afternoon quiz offer arrives
    And the teacher's lp_quiz_offer row for today is skipped with reason no_lesson

  @e2e @quiz @config-gated @slow @P1 @L115
  Scenario: Make the quiz produces an lp_v8 quiz with a share link
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open and the afternoon quiz offer has arrived
    When I tap "Make the quiz"
    And I tap "English" if the bot asks which language the quiz should be in
    Then the bot says the quiz is being made
    And a quiz arrives with a link to forward to the class
    And the quizzes row has quiz_source lp_v8, no coaching session, and meta.lessons carrying the served lesson's version
    And tapping "Make the quiz" again says the quiz is already on its way and makes no second quiz

  @e2e @quiz @config-gated @P1 @L116
  Scenario: The afternoon offer never makes a second quiz for a lesson already made into a quiz from /quiz
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open and I took one Grade 4 Urdu lesson plan today before 14:00 PKT
    And I already made its quiz from "/quiz"
    When the send hour passes and the teacher-nudge sweep runs
    Then no afternoon quiz offer names that lesson
    And if an offer for it had already arrived, tapping "Make the quiz" says I already have a quiz for this lesson and makes nothing new
    # lp-quiz-offer: the cohort drops lessons an lp_v8 quiz covers; accept() goes through lp-lesson-claim. @wip.

  # ADDED 2026-11-24 (bd-97daxo.34.6). @no-mock-driver: the mock lane cannot seed niete_lp612_deliveries rows.
  # Executed through the real cohort and tap in tests/quiz/lp-quiz-offer-612.test.js.
  @e2e @quiz @wip @draft @config-gated @unit-only @P1 @L62
  Scenario: A Grades 6-12 or GB teacher who took a lesson today is offered the afternoon quiz on it
    # RE-CONFIRMED 2026-11-24 (bd-97daxo.34.18, q250): ICT 6-12 and GB both, as on main (Amena 24 Nov).
    Given the NIETE bot chat is open on a teacher who took one Grades 6-12 or GB lesson plan today before 14:00 PKT, on WhatsApp or in the teacher app
    And the teacher has not made a quiz from that lesson
    When the send hour passes and the teacher-nudge sweep runs
    Then the bot offers a short quiz on that lesson's topic, with the buttons "Make the quiz" and "No thanks"
    When I tap "Make the quiz"
    Then the quiz is made from that lesson exactly as "/quiz" makes it, and the offer is tied to that quiz
    # bd-97daxo.34.15: a GB grade 1-5 lesson opened in the teacher app is a surface 'portal' row too (gb-lp-serving
    # portal hit, gb-lp-author app waiter); tests/lp612/gb-lp-serving.test.js + gb-lp-author-worker.test.js.
    # lp-quiz-offer-612 classesFor: niete_lp612_deliveries (every surface) on the cohort day, newest lesson per
    # class, never an assessment, a held lesson or one an lp612 quiz already covers; acceptLp612 starts the quiz
    # through lp612.provider with via lp_offer. Off with QUIZ_LP612_SOURCE. No new message, string or button.

  # ADDED 2026-11-24 (bd-97daxo.34.9, q250: Amena "GB only for now").
  # The LP_QUIZ_OFFER_ICT612 switch was reverted on sandbox/staging and never reached main. @L62 is live.
  @obsolete @no-mock-driver @negative @L65
  Scenario: An ICT Grades 6-12 teacher is not offered the afternoon quiz while ICT 6-12 is switched off
    # OBSOLETE 2026-11-24 (bd-97daxo.34.18): Amena keeps ICT 6-12 and GB both in the 15:00 offer; replaced by @L62. Kept (not deleted) for the audit trail.
    Given LP_QUIZ_OFFER_ICT612 is not on
    And the NIETE bot chat is open on a teacher who took one ICT Grades 6-12 lesson plan today before 14:00 PKT
    When the send hour passes and the teacher-nudge sweep runs
    Then no afternoon quiz offer arrives for that lesson
    And "/quiz" still lists that lesson when QUIZ_LP612_SOURCE is on

  # @unit-only: the afternoon offer is the 14:00 PKT teacher-nudge sweep; the mock lane cannot move the clock.
  # Unit: tests/quiz/lp-quiz-offer-612.test.js ("a lesson she already made a quiz from is not offered again").
  @e2e @quiz @wip @draft @config-gated @unit-only @negative @P2 @L63
  Scenario: A Grades 6-12 lesson already made into a quiz is not offered again
    Given the NIETE bot chat is open on a teacher who took one Grades 6-12 lesson plan today before 14:00 PKT
    And the teacher already made its quiz from "/quiz"
    When the send hour passes and the teacher-nudge sweep runs
    Then no afternoon quiz offer names that lesson
    And if an offer for it had already arrived, tapping "Make the quiz" says I already have a quiz for this lesson and makes nothing new

  # ADDED 2026-11-24 (bd-97daxo.34.10). Executed in tests/quiz/lp-quiz-offer-612.test.js (failed 6-12 read).
  @e2e @quiz @wip @draft @config-gated @unit-only @negative @P1 @L64
  Scenario: A failure reading Grades 6-12 lessons does not stop the Grades 1-5 afternoon offer
    Given the NIETE bot chat is open on a Grades 1-5 teacher who took a lesson plan today before 14:00 PKT
    And reading today's Grades 6-12 and GB lessons fails at the send hour
    When the send hour passes and the teacher-nudge sweep runs
    Then the bot still offers this teacher the afternoon quiz on that lesson
    # lp-quiz-offer-612 classesFor catches, logs lp_quiz_offer.cohort_612_failed and returns no 6-12 classes.

  @e2e @quiz @language @config-gated @P1 @L117
  Scenario: Make the quiz on a maths lesson asks which language the quiz is written in
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open and the afternoon quiz offer on a Grade 4 Maths lesson has arrived
    When I tap "Make the quiz"
    Then the bot asks which language the quiz should be in, with the buttons "اردو" and "English"
    And no "being made" message arrives and no quiz is generated before I answer
    And the quizzes row is offered and awaiting the language, with quiz_source lp_v8
    When I tap "English"
    Then the bot says the quiz is being made
    And a quiz arrives written in English, with a link to forward to the class
    And tapping "English" again says the quiz is already on its way and makes no second quiz
    # The same ask, buttons (tq_lang_<code>_<quizId>) and handler as the quiz born from a recording.
    # Every subject but Urdu and Islamiyat is asked; the subject rule's language is the first button.

  @e2e @quiz @language @copy @config-gated @P2 @L118
  Scenario: The quiz language question gives examples of English terms that fit the lesson's subject
    # Verified on mock (2026-12-10, run 20261210-050506-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given the NIETE bot chat is open and the afternoon quiz offer on a Grade 5 Science lesson has arrived
    When I tap "Make the quiz"
    Then the bot asks which language the quiz should be in
    And its Urdu line gives science terms as the examples of what stays in English letters, "(photosynthesis, cell)"
    And it never gives "fraction" or "numerator" as the examples
    # transcript-quiz-language languageAskBody: the digest's own English key terms (up to two, short) when the
    # lesson has them — a quiz born from a recording; a subject pair when it has none — a lesson-plan quiz is
    # asked before it is digested (maths: fraction, numerator · science: photosynthesis, cell · English: noun,
    # verb); no examples at all for a subject with no pair. Proven for the offer, /quiz and this offer in
    # tests/quiz/language-ask-examples.test.js and lp-quiz-language-ask.test.js. @wip until driven live.

  @e2e @quiz @language @config-gated @P2 @L119
  Scenario: Urdu and Islamiyat lessons are not asked the quiz language
    # Verified on mock (2026-12-10, run 20261210-050506-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given the NIETE bot chat is open and the afternoon quiz offer on a Grade 4 Urdu lesson has arrived
    When I tap "Make the quiz"
    Then the bot says the quiz is being made, with no language question first
    And a quiz arrives written in Urdu
    # Islamiyat follows the same rule, but no K-5 v8 lesson is Islamiyat, so only Urdu can be driven.

  @e2e @quiz @config-gated @P1 @L120
  Scenario: The quiz offer names the lesson the way its PDF caption does
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took the Grade 4 Maths chapter 5 lesson "Comparing & ordering unlike fractions" today before 14:00 PKT
    When the send hour passes and the teacher-nudge sweep runs
    Then the offer names the lesson "Comparing & ordering unlike fractions", exactly as the lesson PDF's caption does
    And the offer does not carry the catalog row's run-on sub-headings such as "Discovery / Skill Sharpener" or a trailing "…"
    # lp-quiz-offer catalogTopic(): the catalog's clean `topic` first, `topic_short` only as a fallback.
    # In a list, each row's description is the clean name clipped to 72 code points.
    # @wip — authored with the change, driven and promoted by the sandbox E2E run.

  @e2e @quiz @config-gated @slow @P1 @L121
  Scenario: An Urdu LP-born quiz is called by the lesson's own name, never a clipped sentence
    # Verified on mock (2026-12-10, run 20261210-050506-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took the Grade 3 Urdu lesson "واحد اور جمع" today before 14:00 PKT
    And the afternoon quiz offer has arrived
    When I tap "Make the quiz"
    Then the quiz arrives and the message to forward to the class says the quiz is on "واحد اور جمع"
    And no message names the quiz with a clipped objective such as "طالب علم واحد اور جمع کے فرق کو"
    And the quizzes row's topic is "واحد اور جمع"
    # lp-quiz-digest: topic_as_taught is set from the catalog lesson (meta.lessons[0]) after the model;
    # the model's English topic is kept for an English-language quiz.

  @e2e @quiz @config-gated @slow @P1 @L122
  Scenario: The PDF of an LP-born quiz says planned, never taught
    # Verified on mock (2026-12-10, run 20261210-050506-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher whose language is English
    And the afternoon quiz offer on a Grade 3 Urdu lesson has arrived
    When I tap "Make the quiz"
    Then the quiz PDF arrives with a caption that says "what you planned"
    And the caption never says "what you taught"
    And the lesson summary at the top of the PDF describes what today's lesson plans to teach, never "you taught"
    # An Urdu lesson is never asked the quiz language, so no question comes between the tap and the PDF.
    # In Urdu the caption says «آپ کے سبق کا منصوبہ». A quiz written from a coaching recording keeps
    # "what you taught" — that lesson was taught.

  @e2e @quiz @config-gated @P3 @L123
  Scenario: The afternoon offer's WhatsApp message id is kept on its nudge row
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took one K-5 lesson plan today before 14:00 PKT
    When the send hour passes and the teacher-nudge sweep runs
    Then the afternoon quiz offer arrives
    And the teacher's lp_quiz_offer row for today is sent with the offer's WhatsApp message id in context.message_ids, not an empty list
    # lp-quiz-offer send(): the button and list senders report Meta's id through onMessageId; the sweeper
    # writes it with markSent. The boolean the send returns is still the delivery verdict. @wip.

  @e2e @quiz @config-gated @P2 @L124
  Scenario: No thanks is remembered
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open and the afternoon quiz offer has arrived
    When I tap "No thanks"
    Then the bot replies that there is no quiz for today and that /quiz shows the teacher's quizzes
    And the teacher's lp_quiz_offer row records the choice no and no quiz is made

  @e2e @quiz @config-gated @slow @P1 @L125
  Scenario: A quiz never keys the lesson's own misconception as correct
    # Verified on mock (2026-12-10, run 20261210-050506-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took the Grade 3 Urdu lesson "واحد اور جمع" today before 14:00 PKT
    And the afternoon quiz offer has arrived
    When I tap "Make the quiz"
    Then the quiz arrives and no question about making the plural of "بہار" is keyed to "اس کی شکل نہیں بدلے گی"
    And every answer the quiz marks correct agrees with what the lesson plan teaches
    And the quizzes row's meta records the key check with how many answers were checked, contradicted, fixed and dropped
    # The lesson says بہار → بہاریں in its vocabulary, its homework answer and the We-Do check that plants
    # the mistake («احمد کہتا ہے کہ 'بہار' کی جمع 'بہار' ہی رہے گی…»). A contradicting item is re-authored once
    # and re-checked, then dropped if it still contradicts; a quiz left under six questions fails as
    # key_conflict and the teacher is told the quiz was held back — it is never sent with a wrong key.
    # The check fails open: if the checker itself errors, the quiz ships and meta.key_check.status is "error".

  # ═══════════ ADDED 2026-09-24 · the afternoon offer keeps the day's other questions and the night (@wip) ═══════════

  @e2e @quiz @config-gated @negative @P1 @L126
  Scenario: The afternoon quiz offer is never sent at night
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a teacher took a K-5 lesson plan today before 14:00 PKT
    And the teacher-nudge sweep did not run between 15:00 and 21:00 PKT
    When the sweep runs at 21:30 PKT and builds today's cohort
    Then no quiz offer is sent to the teacher tonight
    And the teacher's lp_quiz_offer row for today is skipped with the reason quiet_hours
    # prepare() builds the cohort on any tick from the send hour to midnight and books every row for the
    # send hour, so a late build is due at once. The likely way here is the switch going on in the evening.
    # The window is the shared one (NUDGE_QUIET_HOURS_PKT, default 21:00–07:00).

  @e2e @quiz @config-gated @P2 @L127
  Scenario: The afternoon quiz offer waits while a lesson-plan survey question is open
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a teacher took a K-5 lesson plan today before 14:00 PKT
    And at 14:58 PKT the teacher tapped "Not really" on another lesson plan's survey and was asked what did not work
    When the sweep reaches the send hour
    Then the quiz offer is not sent while that question is open
    And the quiz offer arrives once the question's ten minutes are over
    # Same rule as the coaching ask: one open question at a time (teacher-nudges.sweeper → nudges/open-question).

  @e2e @quiz @config-gated @P3 @L128
  Scenario: With NUDGE_OPEN_QUESTION_DEFER off the afternoon offer no longer waits for a survey question
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given NUDGE_OPEN_QUESTION_DEFER is "off" on the worker that runs the teacher-nudge sweep
    And a teacher took a K-5 lesson plan today before 14:00 PKT
    And at 14:58 PKT the teacher tapped "Not really" on another lesson plan's survey and was asked what did not work
    When the sweep reaches the send hour
    Then the quiz offer is sent on that sweep, as it was before the hold-back
    # Kill switch for the one-open-question rule (default on). The quiet-hours skip is not switched
    # separately: it stays under LP_QUIZ_OFFER_ENABLED.

  # ─────────── app redirect (bd-onxyu) — Lesson Plans moved to the NIETE app ───────────
  # Switch app_redirect_lesson_plan, off by default. Every lesson-plan door — "lesson plan" typed,
  # the chip, the menu row, an open request the classifier reads as a lesson plan, a voice note —
  # asks it. Unit: tests/app-redirect/.

  @e2e @config-gated @P1 @L11
  Scenario: With Lesson Plans moved to the app, asking for a lesson plan sends me to the Play Store instead
    Given the NIETE bot chat is open
    And Lesson Plans has been switched to the NIETE app
    When I send "make me a lesson plan on fractions for grade 4"
    Then I get one message telling me to use the NIETE app, with the NIETE Play Store link
    And no lesson-plan menu opens

  # ADDED 2026-10-27 (bd-1r3k2h): mock run 20261026-2335-par, L11 — with a Grades 6-12 lesson on the shelf the
  # edit classifier (lp612-edit-intent) filed "make me a lesson plan on …" under out_of_scope and the router
  # answered with the out-of-scope sentence, so neither the app notice nor the lesson-plan menu could open. The
  # classifier now has a new_request label and lp612-edit-router falls through on it to intent detection.
  @e2e @config-gated @P1 @L12
  Scenario: Asking for a new lesson plan after a 6-12 lesson is answered by the lesson-plan feature, not as an edit
    Given the NIETE bot chat is open
    And Lesson Plans has been switched to the NIETE app
    And the last thing I received is a Grades 6-12 lesson plan
    When I send "make me a lesson plan on fractions for grade 4"
    Then I get the "use the NIETE app" message, exactly as I would without the 6-12 lesson
    And I am not told that what I asked for is a different thing from editing my lesson

  # ADDED 2026-10-01 (FX3, bd-w2daa.24): inside the quiet hour the bot answers nothing — and must not
  # look as if it is about to (it used to show "typing…" for ~25 s over silence).
  @e2e @config-gated @P2 @L129
  Scenario: Asking again inside the hour gets no reply and no "typing…"
    Given the NIETE bot chat is open
    And Lesson Plans has been switched to the NIETE app
    And I got the "use the NIETE app" message less than an hour ago
    When I send "lp"
    Then my message gets a 👍 and blue ticks
    And no message arrives
    And the chat header does not show "typing…" in the next 10 seconds
    # inbound-typing expectSilence/nothingComing (app-redirect.service). Residual: the FIRST such
    # message after a bot restart can still show "typing…" (the quiet hour is remembered per
    # process); it is logged inbound_typing.done silentAfterTyping=true. Unit:
    # tests/meta-bill-cut/fx3-silent-turn-typing.test.js.

  # ADDED 2026-10-02 (FX4, bd-w2daa.26): a FREE-TEXT request is classified before the quiet hour can
  # silence it — 12.6 s on sandbox (1 Oct 18:39Z), longer than FX3's 3 s hold, so "typing…" showed.
  @e2e @config-gated @P2 @L130
  Scenario: A typed lesson-plan request inside the hour gets no reply and no "typing…", however long the bot takes to read it
    Given Lesson Plans has been moved to the NIETE app
    And the bot sent me the Play Store link less than an hour ago
    When I type "please make me a lesson plan for grade 4 maths fractions"
    Then no message arrives
    And the chat header does not show "typing…" in the next 30 seconds
    # text-message.handler calls InboundTyping.doorDeciding() as it STARTS (FX6, bd-w2daa.28 — before, it was
    # called just before detectIntent, which sandbox reached > 5 s in on 2 Oct 15:37:55Z, after the 3 s hold had
    # already shown typing); the held typing waits for the redirect door (backstop: WhatsApp's 25 s typing
    # lifetime). A message the door lets through shows "typing…" when the door decides. Axiom: one
    # inbound_typing.door_deciding line per door (where, msSinceInbound, scope, quietHeld).
    # Unit: tests/meta-bill-cut/fx4-round3.test.js (FX4-4), tests/meta-bill-cut/fx6-round4.test.js (FX6-3).

  # ADDED 2026-10-19 (bd-zcgpkx): a LEADER's lesson-plan request opens the app on Send a lesson plan (the Reading Hour
  # and Numeracy builder), like a teacher's opens the teacher app. Switch leader_app_lesson_plan (true = every leader,
  # or a list of users.id), off by default; only for the leader family (coach, principal, aeo, supervisor,
  # school_leader) with FLN share on. Operator, 19 Oct: "Send leaders straight into the app, the same as teachers",
  # accepting that leaders lose the WhatsApp picker. Unit: tests/app-redirect/app-link-leader-lesson-plan.test.js,
  # tests/routes/app-login-fln.test.js (fln:send lands /portal/fln/send).
  # UPDATED 2026-10-23 (bd-a73p5m): the link now opens the Lesson Plans tab (/portal/teacher/lessons), where a leader
  # reads the plans their teachers get (bd-4joiqz), and FLN share is no longer needed for it. The builder (Send a lesson
  # plan, /portal/fln/send) is not linked from the tab; inside it a leader can send only from a Reading Hour / Numeracy
  # plan's own page ("Send to teacher", shown only with FLN share). Operator, 23 Oct: "A coach who types 'lesson plan' on WhatsApp
  # still gets 'Send a lesson plan', not the new tab -- they can get new tab". Same switch, same doors, analytics-only
  # accounts still skipped. Unit: tests/app-redirect/app-link-leader-lesson-plan.test.js,
  # tests/app-redirect/app-link-leader-lessons-doors.test.js (each door, then /go), portal
  # src/portal/teacher/lessons/leaders.app.test.tsx (the tab opens for a coach on or off the coach app).
  @obsolete @config-gated @P1 @L131
  Scenario: A coach asking for a lesson plan gets one button that opens Send a lesson plan in the app
    # OBSOLETE 2026-10-23 (bd-a73p5m): the link opens the Lesson Plans tab now, with new words — replaced by "A coach asking for a lesson plan gets one button that opens the Lesson Plans tab in the app" below. Kept (not deleted) for the audit trail.
    Given the NIETE bot chat is open on a coach account
    And lesson plans for leaders open in the app (leader_app_lesson_plan is on)
    When I send "lesson plan"
    Then I get one message saying "Send Reading Hour and Numeracy lesson plans to your teachers." with a "Send a plan" button
    And no lesson-plan menu opens
    When I tap "Send a plan"
    Then the app opens on Send a lesson plan, signed in, without typing a password

  @e2e @config-gated @P1 @L132
  Scenario: A coach asking for a lesson plan gets one button that opens the Lesson Plans tab in the app
    Given the NIETE bot chat is open on a coach account
    And lesson plans for leaders open in the app (leader_app_lesson_plan is on)
    When I send "lesson plan"
    Then I get one message saying "Read the lesson plans your teachers get." with a "Lesson plans" button
    And no lesson-plan menu opens
    When I tap "Lesson plans"
    Then the app opens on the Lesson Plans tab, signed in, without typing a password
    And I can open a lesson plan my teachers get
    # In Urdu the line is «وہ لیسن پلان پڑھیں جو آپ کے اساتذہ کو ملتے ہیں۔» and the button «لیسن پلان». It promises reading
    # only: Grades 1-5 and 6-12 plans have no send button for a leader.
    # Axiom: app_funnel.command feature=lesson_plan audience=leader verdict=link; app_link.open feature=leader_lessons.

  @e2e @config-gated @P2 @L133
  Scenario: A coach off the coach app, or without FLN share, still lands on the Lesson Plans tab
    Given the NIETE bot chat is open on a coach account that is not on the coach app and has no FLN share
    And lesson plans for leaders open in the app (leader_app_lesson_plan is on)
    When I send "lesson plan"
    And I tap "Lesson plans"
    Then the app opens on the Lesson Plans tab, signed in
    # The classic leader menu has Lesson Plans, and TeacherGate lets the leader family read the tab (bd-4joiqz).

  @obsolete @config-gated @P2 @L134
  Scenario: A coach who names a topic keeps the WhatsApp lesson-plan path, switch on or off
    # OBSOLETE 2026-10-23 (bd-l6424d): a coach who names a topic gets the Lesson Plans tab too — replaced by "A coach who types a lesson-plan topic gets the Lesson Plans tab button, not the catalogue" and its voice and in-flight twins below. Kept (not deleted) for the audit trail.
    Given the NIETE bot chat is open on a coach account
    And lesson plans for leaders open in the app (leader_app_lesson_plan is on)
    When I send "make me a lesson plan on photosynthesis for grade 7"
    Then the bot answers on WhatsApp as before, not with the Lesson plans button
    # Only the plain doors (bare_command, chip, menu, menu_choice). UPDATED 2026-10-23 (bd-a73p5m): the button is
    # "Lesson plans" now (was "Send a plan"); a named topic still keeps today's path.

  # ADDED 2026-10-23 (bd-l6424d): a coach who NAMES A TOPIC gets the same tab. Asked whether a coach who names a topic in
  # a lesson-plan request ("lesson plan on fractions", typed or by voice) should also get the Lesson Plans tab, the
  # operator: "yes to topic requests too". The tab has every plan, a teacher's topic door already opens their app, and
  # no path carries the topic into the app. Same switch and words as the plain doors; principals under "coaches",
  # analytics-only accounts and teachers are unchanged. Doors (app-redirect.service LEADER_TOPIC_DOORS): intent,
  # lesson_plan_intent, voice_intent, voice_lesson_plan_intent, cutover_inflight_gamma. Unit:
  # tests/app-redirect/app-link-leader-lessons-doors.test.js (typed), app-link-leader-lessons-voice-topic.test.js
  # (voice), app-link-leader-lessons-rescue.test.js (in flight), app-link-leader-lesson-plan.test.js (each door).
  @e2e @config-gated @P1 @L135
  Scenario: A coach who types a lesson-plan topic gets the Lesson Plans tab button, not the catalogue
    Given the NIETE bot chat is open on a coach account
    And lesson plans for leaders open in the app for coaches (leader_app_lesson_plan is "coaches")
    When I send "make me a lesson plan on fractions"
    Then I get one message saying "Read the lesson plans your teachers get." with a "Lesson plans" button
    And no lesson-plan menu opens, and no "lesson plans now come from your textbook" line arrives
    When I tap "Lesson plans"
    Then the app opens on the Lesson Plans tab, signed in, without typing a password
    # The same one message when the menu asked me for a topic and I typed it, and when I tap the Oxbridge picker's
    # "Generate" button. Axiom: ONE app_funnel.command feature=lesson_plan audience=leader verdict=link door=intent
    # (door=lesson_plan_intent for those two), then app_funnel.link_sent; funnel.py reports it as lesson_plan@leader.

  @e2e @voice @config-gated @P1 @L136
  Scenario: A coach who asks for a lesson-plan topic in a voice note gets the Lesson Plans tab button, and nothing else
    Given the NIETE bot chat is open on a coach account
    And lesson plans for leaders open in the app for coaches (leader_app_lesson_plan is "coaches")
    When I send a short voice note asking for a lesson plan on fractions
    Then I get one message with the "Lesson plans" button, in the language I spoke
    And no spoken answer, no "preparing" sticker and no lesson-plan menu arrive
    When I tap "Lesson plans"
    Then the app opens on the Lesson Plans tab, signed in
    # In Urdu: «وہ لیسن پلان پڑھیں جو آپ کے اساتذہ کو ملتے ہیں۔» with «لیسن پلان». Before this a coach got the spoken
    # answer, the sticker and the catalogue Flow. Axiom: app_funnel.command door=voice_intent audience=leader verdict=link.

  # @unit-only: needs a free-form lesson-plan job queued before the cutover, which no lane can make any more.
  # Unit: bot/tests/lp-v8/bd-oak77-cutover-inflight.test.js
  @e2e @config-gated @unit-only @P2 @L137
  Scenario: A coach whose lesson-plan request was already being prepared at the cutover gets the Lesson Plans tab button, once
    # Not runnable on the mock lane: it needs a free-form lesson-plan job queued before the cutover.
    Given a coach's free-form lesson-plan request was still in the queue when free-form generation was retired
    And lesson plans for leaders open in the app for coaches (leader_app_lesson_plan is "coaches")
    When the lesson-plan worker drains that request
    Then the coach gets one message with the "Lesson plans" button, in the language they asked in
    And no lesson-plan menu, no "lesson plans now come from your textbook" line and no apology arrive
    # lesson-plan-generation.worker openLpBrowseFlowForCutover asks the switch (door cutover_inflight_gamma) and returns
    # once the link is sent. Otherwise the catalogue opens, whose own door asks the switch again. When the switch said no,
    # the second ask says no too and the Flow goes. When the switch said yes but the SEND failed (the button and its
    # plain-text fallback both refused), the second ask says yes again and tries the link once more (a second button, a
    # second plain-text attempt, a second app_funnel.command and link_failed row); only when that is refused too does the
    # Flow go. Every refused attempt delivered nothing, so the Flow is the one message the coach sees. The typed
    # (intent, then lesson_plan_intent) and voice (voice_intent, then voice_lesson_plan_intent) paths retry the same way.
    # Without LP_612_ROUTE_ALL the worker never asks: the not-in-catalogue line, for everyone, as before.

  @e2e @config-gated @P2 @L138
  Scenario: With the leader switch on "coaches", a principal who names a topic keeps the WhatsApp lesson-plan menu
    Given the NIETE bot chat is open on a principal account
    And lesson plans for leaders open in the app for coaches only (leader_app_lesson_plan is "coaches")
    When I send "make me a lesson plan on fractions"
    Then the lesson-plan menu opens on WhatsApp, as before, with no Lesson plans button
    # The same by voice, and for an analytics-only coach (the portal sends those to analytics, not the tab).

  @e2e @config-gated @P2 @L139
  Scenario: With the leader switch on "coaches", a principal keeps the WhatsApp lesson-plan menu
    Given the NIETE bot chat is open on a principal account
    And lesson plans for leaders open in the app for coaches only (leader_app_lesson_plan is "coaches")
    When I send "lesson plan"
    Then the lesson-plan menu opens on WhatsApp, as before

  @e2e @config-gated @P2 @L140
  Scenario: With the leader switch off, a coach keeps the WhatsApp lesson-plan menu
    Given the NIETE bot chat is open on a coach account
    And lesson plans for leaders do not open in the app (no leader_app_lesson_plan row)
    When I send "lesson plan"
    Then the lesson-plan menu opens on WhatsApp, as before
    # Axiom: app_funnel.command feature=lesson_plan verdict=whatsapp why=not_a_teacher (unchanged path).

  # ──────────────── Quiz pictures a child can use (quiz_author_gates_v2) ───────────────
  # Behind app_settings quiz_author_gates_v2, off by default (production authoring is unchanged
  # until it is turned on). With it on, the same rules hold for the WhatsApp row and the web item.
  # Unit: tests/quiz/quiz-author-gates-figures.test.js, tests/quiz/lp612-quiz-generate.test.js.

  @e2e @quiz @wip @draft @config-gated @P2 @L141
  Scenario: A Grades 6-12 quiz can draw the lesson's own diagram
    Given quiz_author_gates_v2 is on
    And the NIETE bot chat is open on a teacher who took a Grades 6-12 lesson plan with a diagram in it
    When the teacher asks for a quiz on that lesson
    Then the quiz author is shown that lesson's diagrams as drawable specs
    And a picture question about the lesson's diagram shows the drawing the class saw

  @e2e @quiz @wip @draft @config-gated @P2 @L142
  Scenario: Pictures a child cannot tell apart are never shipped
    Given quiz_author_gates_v2 is on
    When a quiz question offers pictures P, Q and R that are the same drawing in different colours
    And the question does not ask about colour
    Then that question is refused and written again or left out
    And no option names a picture label that is not drawn

  @e2e @quiz @wip @draft @config-gated @P2 @L143
  Scenario: A place-value picture does not print the answer, and a mark lesson shows its mark
    Given quiz_author_gates_v2 is on
    When a question asks which place a digit is in over a place-value mat
    Then the mat is drawn without its column names
    When a question about tashdeed shows a word with a missing letter
    Then the shadda is drawn on the empty box, or the question is written again when the word has no shadda

  # ─────────────── Lesson plans on the web, opened from WhatsApp (app_settings web_lessons_*) ───────────────
  # A template's link button is what WhatsApp opens in its own browser, so with the switch on, every
  # lesson-plan door sends the lesson_plans_open_v1 template whose button logs THIS teacher into the
  # portal's lesson plans only. The catalogue Flow is the kill switch: anything else is today's Flow.

  @e2e @web @config-gated @wip @draft @P1 @T251
  Scenario: With web lesson plans on for me, asking for a lesson plan opens the portal's lesson plans inside WhatsApp
    Given app_settings "web_lessons_enabled" is true and "web_lessons_teachers" lists me or is "all"
    When I ask for a lesson plan from the menu, with "lp", or by typing or saying what I want
    Then I get the "lesson_plans_open_v1" template in my language, with an "Open lesson plans" button, instead of the Flow
    And when I typed or said a topic, the line about lesson plans coming from my textbook arrives first, on its own
    When I tap "Open lesson plans"
    Then the portal's lesson plans open signed in as me, with no navigation to any other part of the portal
    And I can pick my class, subject and chapter and open the day's plan on the page
    And any other portal page I reach, training included, sends me back to lesson plans
    # lp-browse-entry.service -> lesson-plans-web-link -> portal-web-link (app_settings switch, template send)
    # + portal-link-token (area 'lessons', 24 h). Portal: dashboard/routes/portal-link.routes.js AREAS.lessons;
    # portal lib/linkSession.ts. Unit: tests/lp-v8/web-lessons-link.test.js, tests/lp-v8/web-lessons-portal-link.test.js,
    # portal PortalLayout.lessonsLink.test.tsx. Log: web_link.sent / web_link.open (area lessons). @wip.

  @e2e @web @config-gated @negative @P1 @T252
  Scenario: With web lesson plans off, not listed, or the template failing, lesson plans are the Flow as before
    # Verified on mock (2026-12-01, run 20261201-060009-d82b307-mock, commit d82b307) — promoted by promote-auto
    Given "web_lessons_enabled" is false or absent, or "web_lessons_teachers" does not include me, or the template send fails
    When I ask for a lesson plan
    Then I get the lesson-plan catalogue Flow exactly as before, and no template
    And when the template failed after the textbook line was sent, the line is not repeated in the Flow

  # bd-fmf24g.66 — extraction of a plan the COACH attached to an observation. The session's user is the observed teacher.
  # Unit: tests/observe/bd-fmf24g.66-coach-plan-no-teacher-whatsapp.test.js (lesson-plan-extraction.worker notify*).
  @e2e @config-gated @negative @P1 @L144
  Scenario: A plan a coach attached that is not a lesson plan, or is unreadable, never messages the teacher
    Given a coach observation of a teacher whose attached plan the extraction worker reads as not a lesson plan or as unreadable
    When the extraction worker finishes
    Then the session records not_lesson_plan or a failed status for the app to show
    And no "doesn't look like a lesson plan" or "couldn't read the file" message is sent to the teacher
    And a teacher who uploaded her own plan on WhatsApp is still told, as before

  # ─────────────── Make my own, a hand-off to the portal (bd-iceyyu, app_settings portal_lp_make_own) ───────────────
  # Operator, 9 Nov: WhatsApp messages cost money since 1 Oct, so the five questions are the portal's; the bot sends
  # ONE link. Unit: tests/lp612/bd-iceyyu-own-offer.test.js, bd-iceyyu-endpoint-own.test.js, bd-iceyyu-catalog-lead.test.js.
  # Flow screens render only on a real phone: sandbox, operator's number, flag on.

  @e2e @config-gated @flow @P1 @L145
  Scenario: With Make my own on for me, a Grades 6-12 chapter opens with Make my own first, and one tap sends one link
    Given "portal_lp_make_own" is true, "teachers", or lists me, and I am on the teacher app
    When I open the lesson-plan Flow and pick a Grade 6-12 grade, subject and chapter
    Then the first row on the chapter's lesson screen is "Make my own" ("اپنا پلان بنائیں" on an Urdu book), above the lessons
    And the screen never shows more than 20 rows, and every lesson is still reachable through "More lessons"
    When I tap "Make my own"
    Then the Flow closes saying the button is in the chat
    And I get exactly ONE message in my language with a "Make my own" button
    When I tap the button
    Then the portal's Make my own opens signed in, on that chapter, at its first question

  @e2e @config-gated @negative @flow @P1 @L146
  Scenario: With Make my own off or not for me, the chapter's lesson screen is exactly as before
    Given "portal_lp_make_own" is absent, false, or a list without me, or I am not on the teacher app
    When I open the lesson-plan Flow and pick a Grade 6-12 chapter
    Then the lesson screen shows the lessons exactly as before, with no "Make my own" row
    And a "Make my own" row left in my scrollback from before is refused and sends nothing

  # bd-zrdvmi.135 (ICT feedback sheet, Lesson Plan row 858) — a Computer Science teacher in the computer lab can say so.
  # The portal's half is teacher-lessons @OWN20 (parked, no driver yet).
  # parked: needs a real phone for the Flow and a model-written own plan.
  # @no-mock-driver: the mock lane never renders the Flow, and the choice itself is on the portal's screen, not in chat.
  # Unit: tests/lp612/own-computer-lab.test.js
  @e2e @config-gated @flow @draft @no-mock-driver @P2 @L165
  Scenario: From a Computer Science chapter, Make my own lets me say my class is in the computer lab
    Given "portal_lp_make_own" is true, "teachers", or lists me, and I am on the teacher app
    When I open the lesson-plan Flow, pick Grade 6 Computer Science and a chapter, and tap "Make my own"
    And I tap the button and reach "What you have"
    Then "Computers (computer lab)" is offered, not ticked
    When I tick it and make my plan
    Then the plan I get has the students sharing the computers in We do, with a line for a power cut
    When I do the same from a Grade 7 General Science chapter
    Then no computers are offered

  # bd-2zopnc — operator, 16 Nov: Make my own is not live for GB. "teachers" checks the role only, so the region is
  # checked too (users.source / users.region / school region); a failed region read is off. Unit: bd-iceyyu-own-offer.test.js.
  @e2e @config-gated @negative @flow @P1 @L147
  Scenario: A GB teacher never sees Make my own, even with the switch on for teachers
    Given "portal_lp_make_own" is "teachers" and I am a GB teacher on the teacher app
    When I open the lesson-plan Flow and pick a Grade 6-12 chapter
    Then the lesson screen shows the lessons exactly as before, with no "Make my own" row
    And an ICT teacher with the same switch still sees "Make my own" first

  @e2e @config-gated @P1 @L148
  Scenario: A Make my own plan for a class of more than 70 fits one period with less to do
    Given "portal_lp_make_own" is on for me and my Grades 1-5 day plan states its period in minutes
    When I make my own plan for a class of more than 70 with only the textbook
    Then the opening, I Do, We Do, You Do and the check each have minutes that add up to exactly that period
    And You Do is still each child working alone in the book, with at most 2 questions
    And there is at most one exit check and one homework task, and every check is whole-class, never child by child
    And the plan has no slates and no more words than my day plan, and keeps its diagrams
    # bd-snkn32.30 (G3 English tester: "cannot be covered in one class … large number of students").
    # Unit: tests/lp612/own-period.test.js, tests/lp612/own-fits-one-period.test.js.

  @e2e @L26 @unit-only @config-gated @P1
  Scenario: My own Grades 6-12 plan ends with a "Before they write" step
    Given "portal_lp_make_own" is on for me and I pick a Grades 6-12 lesson
    When I make my own plan for my class
    Then above the board question and exit ticket the plan shows "Before they write"
    And it tells me to read the success criteria aloud and have pupils show thumbs up, sideways or down
    And with the Urdu toggle the same step reads in Urdu
    And the plan has no more pages than before the step was added
    # bd-snkn32.48 (shelf reviewer 5D: success criteria + self-prediction). Unit: tests/lp612/own-close.test.js,
    # tests/lp612/own-worker-close.test.js.

  @e2e @L162 @unit-only @config-gated @P1
  Scenario: My own Grades 6-12 plan still arrives when the AI's rewrite comes back with a part missing or mis-shaped
    Given "portal_lp_make_own" is on for me and I pick a Grades 6-12 lesson
    When I make my own plan and the rewrite leaves out the lesson's book details, sends a book picture in the wrong shape, or sends "next lesson" as a list
    Then my own plan is ready, with my change in it
    And the parts the rewrite left out are the same as in the shared lesson
    And when the rewrite's first answer cannot be read at all, my request is asked again rather than treated as done
    But a rewrite that is missing the lesson itself is still refused, and I keep the shared lesson
    # bd-ehz254.45 (32 refusals for 16 teachers 1-15 Dec 2026, "the gates rejected the rewrite").
    # Unit: tests/lp612/edit-repair.test.js, tests/lp612/revise-repair.test.js, tests/lp612/own-worker.test.js.

  @e2e @L27 @unit-only @slow @P1
  Scenario: A ready-made Grades 6-12 plan ends with the same "Before they write" step
    Given a Grades 6-12 lesson that has not been made yet for this version
    When I ask for its ready-made plan and it arrives
    Then above the board question and exit ticket the plan shows "Before they write"
    And it tells me to read the success criteria aloud and have pupils show thumbs up, sideways or down
    And in Urdu the same step reads "لکھنے سے پہلے" with the Urdu success criteria
    And the plan stays within its page limit whenever it fitted without the step
    # bd-snkn32.50 (shelf reviewer 5D on ready-made anchors). Unit: tests/lp612/author-worker-close.test.js.

  @e2e @L30 @unit-only @slow @P1
  Scenario: A ready-made Grades 6-12 reading plan gives the reading its own minutes before any questions
    Given a Grades 6-12 reading lesson that has not been made yet for this version
    When I ask for its ready-made plan and it arrives
    Then before the first question step the plan has a reading step that says how many minutes the reading takes
    And that step says who reads, which pages, and one thing pupils look for while reading
    And in Urdu the same step gives the minutes in Urdu, for example "پڑھائی (۸ منٹ)"
    # ICT sheet row 528 (bd-zrdvmi.17, bd-zrdvmi.39): grade_6_urdu.c10.p051-054.tafheem had no reading time.
    # A plan without the minutes is sent back for a revision round (READING_TIME defect). Unit:
    # tests/lp612/reading-step-gate.test.js, tests/lp612/author-brief-reading-step.test.js.

  @e2e @L31 @unit-only @slow @P1
  Scenario: A ready-made Grades 6-12 poem plan paraphrases the poem in class, stanza by stanza
    Given a Grades 6-12 poem reading lesson that has not been made yet for this version
    When I ask for its ready-made plan and it arrives
    Then in the teaching step the teacher gives the poet's words and then the same idea in plain everyday words
    And in the class practice pupils paraphrase one stanza in their own words
    And a paraphrase only in homework, the support notes or the answer key does not count
    # ICT sheet row 728 (bd-zrdvmi.44.1): grade_9_english.c09.p116-118.reading_comprehension ('Travel') had
    # "No paraphrasing there". A poem plan without one is sent back for a revision round (POEM_PARAPHRASE
    # defect). Unit: tests/lp612/poem-paraphrase-gate.test.js.

  @e2e @L28 @unit-only @config-gated @P1
  Scenario: My own Grades 1-5 plan ends with a "Before they write" step
    Given "portal_lp_make_own" is on for me and I pick a Grades 1-5 day
    When I make my own plan for my class
    Then in the Check part, above the exit ticket, the plan shows "Before they write"
    And it tells me to read the day's learning outcome aloud and have pupils show thumbs up, sideways or down
    And a plan from an Urdu book shows the same step in Urdu, headed "لکھنے سے پہلے"
    And the exit ticket asks about the outcome in a setting the children have not seen in I Do or We Do
    # bd-snkn32.52, queue #134 B (shelf reviewer 5D: 146 of 276 grades 1-5 own plans scored 1-2). Unit:
    # tests/lp612/own-k5-close.test.js.

  @e2e @L61 @unit-only @config-gated @P2
  Scenario: My own plan shows real children: a girl's and a boy's name and places they know
    Given "portal_lp_make_own" is on for me
    When I make my own plan for a Grades 1-5 day
    Then the Opening starts with one line asking me to use a girl's and a boy's name from my class, a place the children know, and a child's own example
    And the examples in the plan use both a girl's and a boy's name
    When I make my own plan for a Grades 6-12 lesson
    Then its examples use both a girl's and a boy's name, and the plan has no extra printed line
    # bd-snkn32.53, queue #134 D (shelf reviewer 6B: 115 of 276 grades 1-5 own plans failed it). Unit:
    # tests/lp612/own-children.test.js.

  @e2e @L29 @unit-only @config-gated @P2
  Scenario: My own Grades 6-12 Science plan names each key word in Urdu too
    Given "portal_lp_make_own" is on for me and I pick a Grades 9 Physics lesson
    When I make my own plan for my class
    Then each key word shows its English word with its Urdu name in brackets
    And a History lesson I make my own of shows no Urdu key-word names added
    # bd-snkn32.48 (shelf reviewer 9B: bilingual concept glossary). Unit: tests/lp612/own-gloss.test.js.

  @e2e @P1 @L149
  Scenario: A Grades 1–5 lesson plan arrives with no voice note and no voice-note script lookup
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    When I take a Grades 1–5 lesson plan from the LP Flow
    Then the chat receives the "Preparing" line and the lesson-plan PDF
    And no lesson voice note follows it
    And a question I type about that plan is answered without reading a voice-note script
    # Product decision 11 Nov 2026 (bd-xxejb, bd-juo829, bd-hz6ez.12): K-5 v8 audio is not backfilled,
    # so every send and script lookup was failing. Code switch bot/shared/config/lp-v8-voicenote.js
    # (off; not an env flag). Unit: bot/tests/lp-v8/voicenote-off.test.js.

  @e2e @content-driven @unit-only @P2 @L150
  Scenario: A long Grades 6-12 plan that is still over its teaching pages keeps its homework in the support pages
    Given the NIETE bot chat is open
    And I take an English Grades 6-12 lesson whose teaching part is still over 4 pages after common mistakes and differentiation move to the support pages
    When the lesson-plan PDF is delivered to the chat
    Then the teaching part has no homework section, only one line pointing to "Homework, in full" in the support pages
    And every homework question is printed in "Homework, in full" with its answer and its textbook source, under the homework notes
    And a lesson that fits within its teaching pages still prints its homework questions in the teaching part, unchanged
    And when a move only trades a teaching page for a support page, the move is kept and the teaching part is a page shorter
    # bd-xkkw9.2 (queue #114, from bd-xkkw9.1): third paint in render_lp.js renderDoc, kept only when it
    # lowers the overage; a lesson whose homework is not fully answered in Reference is never moved.
    # bd-xkkw9.4 (queue #147): a tie on the overage goes to the layout with fewer TEACH pages
    # (render_lp.js `better`; SYNC.md §3.40). Unit: tests/lp612/over-cap-flow-groups.test.js too.
    # @no-mock-driver: the page count comes from real Chrome layout, which the mock lane does not run.
    # Unit: tests/lp612/over-cap-homework-reference.test.js.

  # ADDED 2026-11-28 (bd-xkkw9.5): the page check measures the real page, and a draft that fits is kept.
  @e2e @content-driven @unit-only @P2 @L155
  Scenario: A Grades 6-12 plan that fit its teaching pages while it was being written arrives within them
    Given the NIETE bot chat is open
    And I take an English Grades 6-12 lesson whose chapter pages carry textbook pictures
    When the lesson-plan PDF is delivered to the chat
    Then the textbook pictures are printed in the plan
    And the teaching part is no longer than the length the page check measured while the plan was written
    And a draft the page check found within the teaching pages is never swapped for a later, longer draft
    # niete-logs prod 19-28 Nov: 5 of 24 over-cap plans passed the check at 4 teaching pages and shipped at 5
    # (the check ran without the book pictures); 4 more held a draft that fit and kept a longer one.
    # @no-mock-driver: a fresh plan needs a live model call and real Chrome layout.
    # Unit: tests/lp612/gate-stages-figures.test.js, tests/lp612/ladder-keeps-page-fit.test.js.

  # ADDED 2026-11-22 (bd-zrdvmi.51): the cycle picture type.
  @e2e @content-driven @unit-only @P2 @L151
  Scenario: A Grades 6-12 lesson on a cycle draws the cycle as a closed ring, not a line
    Given the NIETE bot chat is open
    And I take a Grade 9 Biology lesson on the Krebs cycle
    When the lesson-plan PDF is delivered to the chat
    Then the cycle is drawn as a ring of stages joined by curved arrows, the last stage leading back to the first
    And what goes in or comes out at each step is written beside its arrow
    And no label in the picture overlaps another label, a box or an arrow
    And an Urdu plan draws the same ring running right to left, with its labels in Urdu
    # Sheet "Lesson Plans (6 - 12)" row 7: the Krebs board was a mind map and lines because the picture engine
    # had no cycle type, though the brief already showed the model one. Krebs, water, carbon, nitrogen and cell
    # cycles all use it; it counts as the Biology / General Science process picture (visual_check V6).
    # @no-mock-driver: a fresh plan needs a live model call; the mock lane replays no author run.
    # Unit: tests/lp612/diagram-cycle.test.js.

  # ADDED 2026-11-19 (bd-96f69c.8): per-programme WhatsApp switches. lp_whatsapp_pdf_off / lp_whatsapp_survey_off hold
  # a list of programmes ("ict", "gb"); a teacher's programme is "gb" when she is a GB teacher, else "ict". No row = today.
  # Unit: tests/lp-whatsapp-off/, tests/app-redirect/lp-pdf-off-door.test.js, tests/feedback/lp-whatsapp-off.test.js.
  @e2e @config-gated @P1 @L13
  Scenario: With lesson-plan PDFs off on WhatsApp for my programme, asking for a lesson plan sends me one app link
    Given the NIETE bot chat is open
    And lesson-plan PDFs on WhatsApp are switched off for the ICT programme
    When I send "/lp"
    Then I get one message with an "open in the app" button carrying my own sign-in link
    And no lesson-plan menu opens and no PDF arrives

  # ADDED 2026-11-24 (bd-zrdvmi.60, ICT sheet Lesson Plan row 983): a grades 1-5 plan tapped in the Flow while PDFs are
  # off sends a link that opens THAT plan (/portal/teacher/lessons/open?plan=k5:<lesson_id>), not Lesson Plans home.
  # Unit: tests/app-redirect/app-link-lp-open.test.js, tests/lp-whatsapp-off/v8-delivery-pdf-off.test.js.
  @e2e @config-gated @unit-only @P1 @L152
  Scenario: With lesson-plan PDFs off, tapping one grades 1-5 plan in the Flow sends a link that opens that plan
    Given the NIETE bot chat is open
    And lesson-plan PDFs on WhatsApp are switched off for the ICT programme
    When I tap one grades 1-5 lesson plan in the WhatsApp Flow
    Then I get one message with an "open in the app" button
    And tapping it opens that same lesson plan in the app, not the Lesson Plans home
    # @no-mock-driver: the tap arrives through the Flow's data exchange, which the mock lane does not drive.

  @e2e @config-gated @negative @P1 @L14
  Scenario: With lesson-plan PDFs off only for the GB programme, an ICT teacher's lesson-plan menu is unchanged
    Given the NIETE bot chat is open
    And lesson-plan PDFs on WhatsApp are switched off for the GB programme only
    When I send "/lp"
    Then the Lesson Plans card opens as before
    And no app link is sent

  @e2e @config-gated @unit-only @P2 @L15
  Scenario: With the WhatsApp survey off for my programme, a delivered lesson plan is not followed by "Was this useful?"
    Given the NIETE bot chat is open
    And the lesson-plan survey on WhatsApp is switched off for the ICT programme
    When a lesson plan is delivered to me
    Then no "Was this useful?" buttons follow it
    # @no-mock-driver: the survey is scheduled 30 s after a full PDF render; the mock lane does not render plans.
    # Unit: tests/feedback/lp-whatsapp-off.test.js (both sendFeedbackPrompt guards, ICT and GB).

  # ADDED 2026-11-19 (bd-96f69c.9, sceptic pass): one answer per plan across the app and WhatsApp.
  @e2e @config-gated @unit-only @P1 @L16
  Scenario: A lesson I already rated in the app is not rated a second time from WhatsApp
    Given the NIETE bot chat is open
    And I answered "Useful" for a grades 1-5 lesson in the teacher app
    When I tap "Not useful" on the WhatsApp survey that came with the same lesson's PDF
    Then the bot only thanks me
    And my answer stays the one I gave in the app, with no second answer saved
    # @no-mock-driver: the app answer needs the portal session and the survey's 30 s timer; the mock lane drives neither.
    # Unit: tests/feedback/lp-in-app-feedback.test.js ("an app answer counts for a later WhatsApp tap").

  @e2e @L66 @unit-only @config-gated @P1
  Scenario: With "lp_card_for_all" on, a Grades 1-5 teacher gets the one-page card first, the full plan one tap away
    Given "lp_card_for_all" is on and my school is not in the coaching test
    When I take a Grades 1-5 lesson plan for a day that has a one-page card
    Then the plan I get is the one-page card
    And each part of the card has "Full details ›", which opens that part of the full plan
    When I take a Grades 6-12 lesson plan, or a day with no card
    Then I get the full plan, as before
    And a teacher whose school is in the coaching test gets what her group gets, switch on or off
    # bd-zrdvmi.71, queue #343: 82+ "plan too long" rows on the ICT feedback sheet (decision bd-jrarr).
    # Off by default. Unit: tests/lp-v8/lp-card-for-all.test.js.

  @e2e @negative @content-driven @coverage @unit-only @P2 @L153
  Scenario: A lesson whose AI draft repeats one heading, once misspelled, still reaches me
    Given I ask for a Grades 1-12 lesson that is written for me on the spot
    When the AI's draft carries a page heading twice, the real one and a misspelled copy beside it
    Then the misspelled copy is dropped and the real heading, with its text, is kept
    And I get my lesson plan instead of being told it could not be made
    But a heading that is close to nothing the plan expects is still refused by the final check
    # bd-ehz254.17, live 27 Nov 2026 10:49Z: a Gilgit-Baltistan grade 3 Urdu plan failed all four
    # writing rounds on "coaching_lookfan" sitting beside a present "coaching_lookfor". The earlier
    # repair (bd-znzjqi) only renamed a misspelling when the real heading was MISSING, so it did nothing
    # and the teacher got no plan. The But row bounds it: only a near-miss of a heading that is present
    # is dropped, never an unknown one, so the schema gate still catches real drift.
    # @coverage, not a live WhatsApp drive: no driver on this lane can make the model misspell a key.
    # Executed by tests/lp612/key-repair.test.js ("the 27 Nov live case", "any stray near-miss").

  # ADDED 2026-11-28 (bd-zrdvmi.77.3, ICT feedback sheet Lesson Plan rows 936, 937, 942, 951).
  @e2e @L154 @unit-only @config-gated @P1
  Scenario: Right after a lesson plan, "give me this in text form" or "improve the lp" is answered from that plan
    Given "LP_CONTEXT_V2_ENABLED" is on
    And I have just been sent a Grades 1-5 lesson plan PDF
    When I type "Give me this lesson plan in text form"
    Then the reply writes that lesson's steps out as plain text, in my reply language
    And it does not answer from older chat, ask which lesson, or open the lesson-plan menu
    When I type "Can you improve the lp", or send a voice note "change something in the given LP"
    Then the reply is about the plan I was just sent
    When I type "New lp"
    Then the lesson-plan menu opens, as before
    # @no-mock-driver: the mock lane does not render or deliver plans, so there is no delivered plan to refer to.
    # Unit: tests/lp-v8/bd-zrdvmi77-sheet-rows.test.js, bd-wpupy-followup-context.test.js, bd-wpupy-context-position.test.js.

  # ADDED 2026-11-28 (bd-zrdvmi.77.3.3, staging phone check of rows 936, 937, 942, 951).
  @e2e @L156 @unit-only @config-gated @P1
  Scenario: A topic typed earlier does not outrank the plan I have just opened
    Given "LP_CONTEXT_V2_ENABLED" is on
    And I typed "Grade 5 Science, topic: transparent, translucent and opaque objects" a few minutes ago
    And I have just opened the Grade 5 Mathematics chapter 3 day 1 plan in the teacher app
    When I type "give me this lesson plan in text form"
    Then the reply writes out the Grade 5 Mathematics chapter 3 day 1 plan
    And it does not promise a science plan, or say "give me a moment" with nothing after it
    When I type "improve the lp"
    Then the reply improves that maths plan and keeps its steps, not a new general plan
    # @no-mock-driver: the mock lane does not open plans in the app, so there is no plan to refer to.
    # Unit: tests/lp-v8/bd-zrdvmi77-3-3-history-since.test.js.

  # ADDED 2026-11-29 (bd-zrdvmi.77.3.4, staging phone check 29 Nov: the plan's opening came back as a generic outline).
  @e2e @L157 @unit-only @P1
  Scenario: A question about the plan I have just opened is answered from that plan's own words
    Given I have just opened the Grade 5 Mathematics chapter 3 day 1 plan in the teacher app
    When I type "what is the opening question about?"
    Then the reply is about Bunty's 10,000 balloons at Rs. 4 on page 43
    And it does not give a general opening such as "recalling multiplication facts"
    When I type "give me this lesson plan in text form"
    Then the reply names that plan's own I Do, We Do and You Do work, not five general steps
    # @no-mock-driver: the mock lane does not open plans in the app, so there is no plan to refer to.
    # Unit: tests/lp-v8/lp-context-plan-text.test.js, bd-zrdvmi77-3-4-plan-text-in-block.test.js.

  @e2e @flow @coverage @unit-only @P2 @L159
  Scenario: A plan whose download drops once still opens in the teacher app
    Given my phone's connection drops while a lesson plan is downloading in the teacher app
    When the connection comes back within a moment
    Then the app tries the download once more by itself and the plan opens
    And a plan that is not ready yet, or a download that already waited 2 minutes, is not tried again
    # bd-zrdvmi.89 (ICT sheet, Lesson Plan row 868 "Open nhi ho rha"): lp_viewer.failed showed ~100 failures in
    # 14 days, nearly all mid-download (dropped connection, some 502s), none while drawing. @coverage, not a live
    # drive: no driver can drop a phone's connection mid-download. Executed by
    # portal/src/portal/lib/lessonPlanOpen.retry.test.ts.

  @e2e @negative @content-driven @coverage @unit-only @P2 @L160
  Scenario: A lesson whose AI draft labels one teaching box as the wrong kind is not scrambled by the repair
    Given I ask for a Grades 6-12 lesson that is written for me on the spot
    When the AI's draft labels a practice box as a worked example
    Then the box's own field names are left as they were, not swapped back and forth
    And the writing rounds fix the box as usual
    But a field name no box allows, one letter off a real one, is still corrected once
    # bd-ehz254.18, live 28 Nov 2026 17:40Z (grade 9 biology) and 10 more times 23-28 Nov: the repair renamed
    # items to steps and back for all five passes, because each pass saw only the box kinds that refused the
    # field. A field any box kind allows is now left for the final check. @coverage, not a live drive: no driver
    # can make the model mislabel a box. Executed by tests/lp612/key-repair-union.test.js (real ajv).

  # @unit-only: the plan's wording is a live AI answer; no lane can make the model write a gendered verb.
  # Unit: tests/lp612/own-neutral-address.test.js
  @e2e @content-driven @coverage @unit-only @P2 @L161
  Scenario: My own plan in Urdu speaks to me the same way whether I am a man or a woman
    Given I make my own version of a lesson plan from an Urdu book, in the teacher app
    When the plan is written for my class, or rewritten after I ask for a change
    Then every line that tells me what to do uses the polite آپ form, such as «پوچھیں» or «دکھائیں»
    And no line speaks to me only as a woman («پوچھ سکتی ہیں», «کریں گی») or only as a man («پوچھ سکتے ہیں», «کریں گے»)
    And the children in the lesson keep their own names and genders
    # bd-gz8uro (Amena, 1 Dec 2026: "neutral tones"). Every Make my own rewrite, Grades 1-5 and 6-12, make and
    # change, is told the rule (lp612-own-ways TEACHER_ADDRESS_LINE). @coverage, not a live drive: the wording is
    # the model's. Executed by tests/lp612/own-neutral-address.test.js.

  # A teacher's or a coach's own plan, sent with a recording, is read by lesson-plan-extraction.worker.js. bd-lk7e3f.32.22
  # (29 Dec 2026): the model that reads it thinks before it writes, inside the reply's own limit. On a long plan 4,000 tokens
  # could run out, and the plan was kept without its last parts. The limit is 12,000 now.
  # @unit-only: the lane replays recorded model answers, so no lane can make the model run out of room.
  # The reader itself does run in the lane, in the coaching scenarios that send a plan. Its two recorded answers are found by a
  # hash of the whole request: change the prompt or the limit and they need the new hash, or COA13 cannot be checked.
  # Unit: tests/llm/lp-extract-text-luna-bd-lk7e3f.32.13.4.test.js
  @e2e @content-driven @unit-only @P2 @L166
  Scenario: A long lesson plan sent with a recording is read to its end
    Given a teacher has sent a classroom recording with their own long lesson plan
    When the plan is read
    Then its activities and its assessment are kept along with its objectives
    And the reader still says whether the document is a lesson plan

  # @unit-only: the board steps are checked while the plan is written, before any message; no WhatsApp lane sees a refusal.
  # Unit: tests/lp612/labelact.test.js
  @e2e @content-driven @coverage @unit-only @P2 @L167
  Scenario: A Computer Science plan keeps board steps that say what to do on the computer
    Given a Grades 6-12 Computer Science plan whose board steps read "Press Delete", "Open the Recycle Bin" and "Choose Restore"
    When the plan is checked before it is sent
    Then those steps are accepted as instructions, so the plan is not rejected for them
    But a board line that only names a thing, such as "Loop = repeats" or "Type: integer", is still rejected
    # ICT feedback sheet, Lesson Plan row 858 (Grade 6 Computer Science, the Recycle Bin lesson), bd-zrdvmi.135.
    # @coverage, not a live drive. Executed by tests/lp612/labelact.test.js.

  # @unit-only: the board grid is drawn inside the plan PDF; no WhatsApp lane can read a figure in a PDF.
  # Unit: bot/tests/lp-v9/grid-word-cells-legend.test.js
  @e2e @content-driven @coverage @unit-only @P2 @L163
  Scenario: A Grades 6-12 plan's labelled table of words carries no fraction sum under it
    Given I open a Grades 6-12 science plan whose board table compares "Dilute — less solute" and "Concentrated — more solute"
    When the plan is drawn
    Then the table shows its words and its colours
    And no fraction line such as "1/2 = 50% = 0.5" is printed under it
    But a hundred square or an area model with numbers in it still shows its fraction, percent and decimal
    # ICT feedback sheet, Lesson Plans (6 - 12) row 10 (Grade 7 General Science p.84, "colour scheme is not
    # visible"), bd-zrdvmi.41.1. @coverage, not a live drive. Executed by bot/tests/lp-v9/grid-word-cells-legend.test.js.

  # bd-ehz254.42 (queue #626): 14 Dec 2026 Meta outage, 3 replies to the quiz offer lost. The reply answers a tap the teacher
  # just made, so it is retried in place a few seconds apart, never sent much later. @unit-only: the mock lane cannot
  # produce a one-off outage answer.
  # Unit: tests/qfix-offers/quiz-reply-outage-retry.test.js
  @e2e @config-gated @unit-only @negative @P2 @L164
  Scenario: My answer to the afternoon quiz offer still gets its reply when WhatsApp has a brief outage
    Given the NIETE bot chat is open on a teacher who got the afternoon quiz offer
    And WhatsApp answers the bot's next message with an outage error once
    When I tap "No" on the offer
    Then a few seconds later the chat receives the usual reply
    And it arrives once, not twice
