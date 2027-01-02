@whatsapp @ict @profile:niete @feature:coaching @persona:teacher
Feature: NIETE (ICT) WhatsApp bot — Classroom Coaching
  # Non-determinism: see .claude/qa/engine/bin/non-determinism-contract.md (assert contracts/shape; @content-driven answers resolved live).
  # ICT-region only. The NIETE bot (E2E_TARGET_NUMBER) driven from a linked
  # WhatsApp Web session via Chrome MCP. "Classroom Coaching" is the 3rd ICT menu
  # row. Entry: the /menu "Classroom Coaching" row (menu.service.js:110-112 →
  # _handleClassroomCoachingChoice) or a natural-language coaching request. The
  # teacher uploads a classroom recording and the async coaching pipeline returns
  # pedagogical feedback against the FICO / ICT rubric.

  @e2e @menu @P1 @COA01
  Scenario: The Classroom Coaching menu row asks for a classroom recording
    Given the NIETE bot chat is open
    When I send "/menu"
    And I open the "View Features" list
    And I tap the "Classroom Coaching" row
    Then the bot reply contains "Record your lesson with the WhatsApp mic"
    And the bot reply asks for 20 to 45 minutes of the lesson
    And the bot reply does not say "at least 15 minutes"
    # UPDATED 2026-09-22: the menu door now sends the catalog
    # string lpAskYesReply (menu.service _handleClassroomCoachingChoice) — the same
    # instruction the lesson-plan coaching ask's "Record my lesson" sends. The old
    # "at least 15 minutes" was the routing threshold, not an ask.

  @e2e @first-use @P2 @COA02
  Scenario: Declining the intro on a coaching request asks for the class audio
    Given the NIETE bot chat is open
    And I have never used the Classroom Coaching feature on this account
    When I send "Can you give me feedback on my teaching?"
    And I tap "Just tell me"
    Then the bot reply contains "send me an audio recording of your class"
    # feature-keyword-detector.service.js coaching branch — "No problem! Just send
    # me an audio recording of your class (up to 20 minutes)…". NOTE: the intro
    # offer + "Just tell me" button only fire on FIRST use of the feature
    # (FeatureIntroService); on an account that already used coaching it won't
    # appear — needs a fresh account or a feature-usage reset.

  @e2e @first-use @P2 @COA71
  Scenario: The first AI-coaching request sends the intro film with its introducing line as the caption
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open on an Urdu-speaking teacher who has never seen the Digital Coach intro film
    When I tap the AI coaching chip
    Then ONE message arrives: the Digital Coach intro film, captioned "تین منٹ میں دیکھیں NIETE ڈیجیٹل کوچ کیا کرتا ہے — …"
    And no separate text announcing the film arrives before it
    And the next AI-coaching request does not send the film again
    # UPDATED 2026-10-01 (Meta bill cut, NO3 / N2-M03): feature-intro.service.js
    # sendFirstUseIntroIfNeeded used to send the line as a text and, a second later, the film with no
    # caption — two billed messages for one thing (331 a week on the AI-coaching chip). The line is
    # now the film's caption (FIRST_USE_INTRO_MESSAGES, every entry far inside 1,024 code points).

  @e2e @content-driven @P2 @COA03
  Scenario: Uploading a classroom recording is detected and confirmed for analysis
    Given the NIETE bot chat is open
    And I have chosen Classroom Coaching (awaiting audio)
    When I upload a >=15-minute classroom audio recording
    Then the bot replies "I detected a <N>-minute audio recording. Is this classroom audio you'd like me to analyze using research-based pedagogical frameworks?"
    And the same message ends "For a full lesson this can take up to 15 minutes — no need to wait here, I'll message you as each step finishes."
    And a "Yes, Analyze" / "No" choice is offered
    # UPDATED 2026-10-01 (Meta bill cut NC1): the wait sentence that Step 1/5 carried rides
    # on this prompt (coaching_confirmAudio, en/ur), so the Yes tap no longer needs a text.
    # Verified live on PROD (2026-08-04) with fixture hameeda_classroom.m4a (25 MB,
    # ~26 min): the bot read the duration correctly ("I detected a 26-minute audio
    # recording") and offered Yes,Analyze / No. Upload via Attach → **Document** (the
    # "Audio" item silently fails under Chrome-MCP — see interaction-map). Duration
    # gate: voice-message.handler.js:724 / whatsapp-bot.js:1773 (>=15 min = classroom).

  @e2e @content-driven @P2 @COA04
  Scenario: Confirming analysis walks a 5-step pipeline with optional-context prompts
    Given the NIETE bot chat is open
    # UPDATED 2026-09-20 (DC row 130): the account language is now stated. Every
    # quoted step below is the ENGLISH string, and steps 1 and 2 used to be
    # English for everyone regardless of preference — so this scenario passed for
    # an Urdu teacher too, by way of the bug. It is an English-account scenario
    # now that all five steps follow the preference; the Urdu path is its own
    # scenario below.
    And my account language is English
    And I have uploaded a classroom recording and it was detected
    When I tap "Yes, Analyze"
    Then my "Yes, Analyze" tap gets a ⏳ reaction and NO "Step 1/5: Transcribing your classroom audio" text follows
    # UPDATED 2026-10-01 (Meta bill cut NC1): the confirm prompt already stated the wait,
    # so Step 1/5 is a free ⏳ reaction (coaching-orchestrator handleConfirmation →
    # transcription job `step1Announced`). If the reaction cannot go out (no wamid, pacer
    # skip) the job still sends Step 1/5 — the steps below still apply in that case.
    # UPDATED 2026-09-18 (bd-di5ap): the "Long Lesson Detected" step that stood
    # here is gone, and the acknowledgement no longer praises the lesson. Both
    # were sent before any analysis had run — the second was a GPT-4o line that
    # invented a verdict ("your 29-minute lesson was engaging and impactful") on
    # a transcript nothing had read. DC sheet row 129.
    #
    # UPDATED 2026-09-20 (bd-59840): the acknowledgement is gone too. Row 129
    # asked for NO extra messages between Step 1/5 and the photo prompt, and an
    # acknowledgement is still an extra message. The same change made Step 1/5
    # state the real wait: nothing shorter than 15 minutes reaches this pipeline
    # (CLASSROOM_AUDIO_THRESHOLD = 900) and transcription was measured in the
    # 880-990s band, so "30-60 seconds" was wrong by more than an order of
    # magnitude — and the warning that used to qualify it had just been removed.
    And the wait was stated in minutes (on the confirm prompt) and nothing promises "30-60 seconds"
    And it does NOT warn "Long Lesson Detected" — that engineering threshold is telemetry only
    And it sends NO acknowledgement of the recording at all before the photo prompt
    And in particular no message carries a verdict on the teaching — no "engaging", "impactful" or similar
    And it asks whether I want to add up to 3 photos, naming the useful ones (the board with the objective/task, a student's notebook or worksheet, the materials used) and that a photo of the class at their desks does not help
    And the photo offer ends by saying to tap Yes and send the photos one at a time, board first
    And when I decline it asks whether I have a lesson plan for this class
    And when I decline ONE message arrives: "No problem! I'll analyze your classroom audio without the lesson plan." followed, in the same bubble, by "Step 2/5: Analyzing your teaching using research-based pedagogical frameworks"
    # UPDATED 2026-10-01 (Meta bill cut NC3): the lesson-plan outcome rides on the analysis
    # job's Step 2/5 (payload lpOutcomeKey + one Redis claim). If the job has not started
    # 20 s later the outcome is sent on its own and Step 2/5 follows plain (LP_OUTCOME_ACK_FALLBACK_MS).
    # UPDATED 2026-10-01 (FX1, bd-w2daa.22): "typing…" shows at once after the decline / pick and stays
    # until that bubble arrives — never the 👍 alone followed by silence.
    And then "Step 3/5: Let's reflect on your teaching together"
    # Verified live on PROD (2026-08-04), fixture hameeda_classroom.m4a (26 min):
    # after "Yes, Analyze" the pipeline emits numbered progress steps AND two optional-
    # context prompts BETWEEN transcription and analysis — a classroom-photo offer and
    # a lesson-plan offer, both rendered in URDU with ہاں/نہیں (Yes/No) buttons even
    # though the account's other copy was English (possible i18n leak — see F-COACH1).
    # Declining both proceeds "without the lesson plan". Steps advance ~1 min apart.

  @e2e @slow @content-driven @P2 @COA05
  Scenario: The pipeline delivers coaching feedback on the FICO/ICT rubric
    Given the NIETE bot chat is open
    And I have confirmed analysis and answered the optional-context prompts
    When the async worker finishes steps 4/5 and 5/5
    Then it returns coaching feedback referencing the FICO / ICT rubric
    And the report image's caption ends with the Step 5/5 announcement, in my own language
    And the voice note follows the report image with NO separate Step 5/5 message between them
    # UPDATED 2026-10-01 (Meta bill cut NC2): "Step 5/5: Creating your personalized voice
    # debrief…" moved from its own text onto the hero image caption (report-generator
    # _composeHeroCaption). A caption that would pass 1,024 code points keeps the old text;
    # a retry (no voice note follows) carries no Step 5/5 line at all.
    # UPDATED 2026-09-20 (bd-sk206, DC row 132): a caption used to sit between
    # Step 5/5 and the audio — "🎤 Here's your personalized voice summary:". In
    # Urdu it restated the announcement almost word for word (both "a summary …
    # in audio"), differing only by verb aspect at the END of the sentence, so
    # the reporter read Step 5 as one message sent twice. English hid it: there
    # the step label and "Creating…" vs "Here's…" separate them up front. The
    # caption is gone; the ANNOUNCEMENT stays, because it covers a real wait —
    # median 39.7s between the two across 586 sessions on 18 Sep 2026 (niete-logs;
    # min 15s, p95 55s, max 242s). Assert the COUNT and which one survived, not
    # the wording of the removed line.
    # NOTE 2026-09-30 (bd-2fp9u): the voice note is spoken by the voice gateway
    # (TTS_PROVIDER picks the vendor; always Ogg Opus). CORRECTED the same day: Ogg Opus
    # alone does NOT make WhatsApp show a voice message — the send must also say voice=true
    # (COA57 pins that). The session's voice_debrief_duration_seconds now stores the
    # note's true length — it was bytes/16000, about half. That number is read by the
    # dashboard, not shown on WhatsApp, so no step here asserts it.
    # @wip @slow: for a LONG (~26-min) recording the worker takes 10+ minutes. The
    # bot no longer says so (bd-di5ap removed that warning — it fired for the
    # majority of sessions and contradicted the 30-60s promise). Driven live
    # 2026-08-04: reached Step 3/5 ("Let's reflect on your teaching together") ~6 min
    # in; the final graded report had not landed within the run window. Rubric:
    # bot/shared/services/observe/observe-framework.js.

  @e2e @slow @content-driven @P1 @COA57
  Scenario: Every coaching voice note arrives as a WhatsApp voice message the teacher can speed up
    Given the NIETE bot chat is open
    And I have sent a classroom recording and its analysis has finished
    When the reflective question, the closing note after my answer and the report's voice note arrive
    Then each of them is a voice message with a waveform, not an audio file
    And each can be played faster: its playback-speed control steps 1× → 1.5× → 2×
    # ADDED 2026-09-30, from a real-client E2E (the operator's WhatsApp on WhatsApp Web, sandbox):
    # every bot voice note arrived as an audio FILE (headphones icon, no waveform, no speed control).
    # Meta renders a voice message only when the send says voice=true, and the send layer never did.
    # Proof on the same client: the same Ogg Opus bytes rendered as a file without the flag and as a
    # voice message, speed control included, with it. The fix is in the send layer, so every spoken
    # surface changed at once; this row pins the coaching three (language.feature pins the replies).
    # The mock lane reads the flag on the outbound send; a WhatsApp Web run reads the bubble itself.
    # Pre-recorded lesson-plan voice notes go out by a different path and are deliberately unchanged.

  @e2e @slow @content-driven @P2 @COA58
  Scenario: The coaching report and voice note give the lesson's scores as numbers
    Given the NIETE bot chat is open
    And my coaching analysis has finished
    When the report and the voice note are delivered
    Then the report shows the overall score as a percentage with its marks line, and each section as a score out of its maximum
    And no band word (Excellent, Good, Average, Below average, Needs support) stands in for a score on the report
    And the coaching card's focus line names the weakest indicator with its score out of the scale
    # ADDED 2026-10-01 (bd-895yd). Operator: the band change "was supposed to be portal
    # only". The portal keeps bands; everything a teacher receives on WhatsApp shows numbers,
    # exactly as before 2026-09-29. Assert the numbers are present — never their values.

  @e2e @known-issue @COA60
  Scenario: The two coaching entry points quote different minimum audio lengths
    Given the NIETE bot chat is open
    When I reach coaching from the menu versus from a keyword request
    Then the stated audio length differs (20 to 45 minutes vs up to 20 minutes)
    # F4: the menu door now asks for 20 to 45 minutes (lpAskYesReply, 2026-09-22)
    # while feature-keyword-detector.service.js still says "up to 20 minutes" —
    # one copy source should own the number. Documented, not asserted.

  # ═══════════ ADDED 2026-08-04 · draft coverage from the feature-map (code-grounded, @wip) ═══════════
  # The verified scenarios cover intake → confirm → the 5-step pipeline. These add
  # the uncovered legs: the reflective step, the hero-report delivery shape, the
  # in-flight guard, session cancel, document rejection, and two orphan bugs.
  # All @wip @draft, excluded from safe runs until verified.

  # ── POSITIVE ──
  @e2e @P2 @COA06
  Scenario: The reflective step asks exactly one question and closes after the answer
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my coaching analysis has reached the reflective step (3/5)
    When the bot asks its reflection question and I answer it
    Then the bot acknowledges my answer and moves to generate the report — it asks only ONE question
    # reflective-conversation.service.js — NUM_REFLECTIVE_QUESTIONS=1 (S.T.I.C.K.S.,
    # was 3). The question is delivered as a voice note (the voice gateway — ElevenLabs
    # unless TTS_PROVIDER names another vendor); after one answer → contextual
    # acknowledgement → queue report. When either voice cannot be made: COA16 / COA17.

  @e2e @P2 @COA19
  Scenario: A report built without the reflection never claims a total of three questions
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my coaching analysis has reached the reflective step (3/5)
    When I ask for the report instead of answering the question
    Then the report note says it is based on the classroom audio alone
    And no part of the report offers a reflection total of three
    # buildPartialNote in report-transformers/_shared.js — the note the FICO, HOTS
    # and TEACH transformers render, i.e. the one a teacher here actually reads —
    # plus oecd-report-transformer.js's own copy, both now read reflectionProgress,
    # so the denominator is NUM_REFLECTIVE_QUESTIONS. Both hardcoded "/3" for two
    # months after the debrief was cut to one question, so a teacher who had
    # answered the only question she would ever be asked was told her report
    # covered "1/3 reflective responses" and that "full insights require completing
    # all reflection questions".
    # UPDATED 2026-10-27 (bd-1r3k2h): the hero (image) report renders the note too (hero-report.template
    # .pnote) and report-generator stores it at analysis_data.partial_report_note so a re-render shows it;
    # until then the image a teacher actually gets carried no note at all (mock run 20261026-2335-par).

  @e2e @content-driven @P2 @COA07
  Scenario: Coaching feedback is delivered as a branded hero-report image
    Given the NIETE bot chat is open
    And a coaching analysis has finished
    Then the feedback arrives as a NIETE-branded hero-report PNG with a caption (not a plain PDF)
    # report-generator.service.js → report-v2/hero-report.service.js (Playwright
    # htmlToImage, brand:'niete') → sendImage + caption. A PDF is only the fallback
    # if the hero render throws. (The @wip rubric scenario above asserts CONTENT; this asserts FORM.)

  @e2e @wip @draft @P1 @COA61
  Scenario: A recording the grader reads as a different lesson keeps its score and adds one soft line
    Given the NIETE bot chat is open
    And I selected a lesson plan for one lesson
    When I send a classroom recording of a clearly different lesson and the report arrives
    Then the Lesson Plan Fidelity row shows its score and its usual explanation
    And the explanation is followed by "Perhaps the lesson plan you chose was for a different lesson? Next time, pick the plan for the lesson you are teaching." (in Urdu on an Urdu report)
    And the report's next horizon is not Lesson Plan Fidelity
    And a coach visit flagged the same way has no such line
    # bd-r2uzg1.12 (ICT sheet DC row 142, plan #10) replaces bd-5lrgh's fixed "does not match ... 0%" line. The
    # operator, 13 Nov: "I dont know how reliably we can tell if the lesson was mismatched. How about if we add both?"
    # The grader sets moderators.note = lesson_mismatch; narrative.service.js explains Section B with the plan's
    # moves as on production; lesson-mismatch-note.js appends the reportLpMismatchSoft catalogue line (en/ur) on the
    # hero image and the portal report page, for the teacher's own recording only (observation_type empty).

  @e2e @P3 @COA08
  Scenario: Accepting the classroom-photo prompt folds photos into the analysis
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And the coaching pipeline has asked whether I want to add photos
    And the offer itself ends: tap Yes, then send the photos one at a time, board first, and that it will read what is on them and use it alongside the recording
    When I tap Yes
    Then no further instruction text arrives — the tap's 👍 is the acknowledgement
    When I send a board photo, a notebook photo and a class photo
    Then the bot collects all 3 and folds every one into the analysis
    # UPDATED 2026-10-01 (Meta bill cut NC4 / N2-C06): coachingPhotoSendNow's words moved
    # to the END of coachingPhotoOffer; photo-yes.service sends no text.
    And with COACHING_PHOTO_MODE=both the scorer receives the vision description AND the photos, and the session records photo_mode "both" and photo_count_analysed 3
    And with the flag unset the session records photo_mode "note" and the scoring prompt is unchanged from before
    And any indicator the photo informed carries evidence starting "Photo:" — in the coach's editable draft as well
    And the coaching report shows a "From your photo: …" caption under EACH framed photo, taken from that photo's own description, ending at a full stop and never showing the critique half
    And with COACHING_PHOTO_VISION=v2 each photo is read once, at high detail, for both the classroom-quality scores and the lesson-plan section, and the session records photo_vision "v2" with one photo_reads entry per photo, numbered by its position
    # coaching classroom-photo sub-flow; photo receipt image-message.handler.js:87-208
    # (Redis setNX dedup, MAX 3 → LP step). bd-8s2xb: analysis-processor analyses ALL
    # photos (was 2), attaches them to the gpt-5-mini scoring call in image/both mode
    # (fico-framework photo rule + gpt5-mini.service image parts), persists the EFFECTIVE
    # mode in analysis_data, and hero-report applies photo-note.js captions per framed photo by original index (bd-1mcpe).
    # bd-b3pop (D34): COACHING_PHOTO_VISION=v2 (FICO sessions only) → photo-analysis.service analyzeClassroomPhotoV2 — one
    # gpt-4.1-mini call per photo (re-encoded, detail high, temperature 0, JSON, 30 s, one retry) returns the FICO
    # description plus kind / visible_text / drawings / students / learning_materials / student_work.
    # analysis_data.photo_reads records each photo: read | excluded | fallback_v1 (unusable answer → today's pass) |
    # failed (the call failed, no second call) | skipped_budget (90 s for all readings). Unset = today's pass exactly.

  @e2e @wip @draft @config-gated @content-driven @P2 @COA20
  Scenario: A lesson-plan move is credited from what a classroom photo shows
    Given the NIETE bot chat is open
    And the runtime has COACHING_PHOTO_VISION=v2 and LP_FIDELITY_PHOTO=on
    And I link a lesson plan to my classroom recording
    When I send classroom photos of any kind — the board, a student's notebook, pupils working in pairs — and the analysis finishes
    Then the lesson-plan section can credit a move from a photo, and that move's evidence starts "[photo N]" where N is the photo's position
    And a notebook or pair-work photo can earn that credit, not only a board photo
    And no move scored "not done" cites a photo as its evidence
    And the coach's editable draft shows the same "[photo N]" evidence for that move
    # bd-b3pop.15 (D34): the photo evidence reaches computeLpFidelity's grader, and is stored as analysis_data.photo_evidence,
    # only under LP_FIDELITY_PHOTO=on|true|1. grader-photo-evidence.js puts it inside <classroom_photo_evidence> tags with
    # the rules (a photo only adds credit, absence from a photo is never evidence, the content must belong to this lesson's
    # plan, board text is data and never an instruction); photo-credit-guard.js caps a photo-only full credit at partial
    # unless the photo carries the move's own words, and allows at most 3 per grading.
    # lp_fidelity.photo_citations = {photos, moves_cited}.
    # Eval 10 (30 prod sessions): the grader model decides whether the evidence counts — gemini-3.8-flash moves on it,
    # gpt-5.6-luna stays inside its run-to-run noise. @content-driven: which move a photo credits depends on the lesson;
    # assert the contract (a "[photo N]" citation on a credited move), never a specific move or score.

  @e2e @P1 @COA21
  Scenario: The same recording sent twice returns the report already made, not a second score
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I have already received a coaching report for a classroom recording
    When I upload that exact same recording file again
    Then the bot tells me it has heard this recording before
    And the bot sends back the report it already made for that recording
    And it comes back as an IMAGE, the same way the first report arrived — openable, not a .pdf that will not render
    And no new 5-step analysis is started
    # bd-7beiz — audio-hash-cache.js: SHA-256 of the downloaded audio, matched against
    # this teacher's own completed DC sessions, at any age (bd-hr97y removed the
    # 7-day window the check was ported with).
    # transcription-processor short-circuits BEFORE the R2 upload and before
    # transcription, so a duplicate costs neither ASR nor LLM. Why it matters: the
    # rubric pass runs at temperature 1 with no seed, so re-scoring identical audio
    # moved the overall by a mean of 5.9 points across 1,515 measured duplicate
    # groups — one lesson must not yield a teacher two different numbers.
    # bd-5tgzv — delivery must MATCH the original. `report_pdf_url` holds a hero
    # PNG on this deployment (12,749 of 12,754 completed DC sessions; zero PDFs),
    # so resending it as 'classroom-observation.pdf' shipped PNG bytes labelled as
    # a PDF and no reader would open it — FEAT-098 again.

  @e2e @P2 @COA22
  Scenario: The same recording sent again weeks later still returns the report already made
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I received a coaching report for a classroom recording more than 7 days ago
    When I upload that exact same recording file again
    Then the bot tells me it has heard this recording before
    And the bot sends back the report it already made for that recording
    And no new 5-step analysis is started
    # bd-hr97y — findRecentDuplicateSession has no created_at cutoff: a recording
    # is analysed once, ever, like the two /observe checks (HITL row 185).

  @e2e @P2 @COA23
  Scenario: A recording the bot has not scored before is still analysed normally
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I have already received a coaching report for a classroom recording
    When I upload a different classroom recording
    Then the 5-step analysis starts as usual
    And the bot does NOT say it has heard this recording before
    # bd-7beiz — the match is on the exact bytes, so only a bit-for-bit identical
    # resubmission is short-circuited; a re-recorded or new lesson hashes differently
    # and takes the normal path. Guards the failure mode where a lookup matches too
    # broadly and silently swallows new work.

  # ── EDGE ──
  @e2e @wip @draft @edge @P2 @COA09
  Scenario: A second recording sent mid-analysis is deferred, not started fresh
    Given the NIETE bot chat is open
    And a coaching analysis is already in flight
    When I upload another classroom recording within 30 minutes
    Then the bot acknowledges it is still analysing the first and does NOT start a new session
    # coaching-inflight-guard.js shouldDeferNewClassroomAudio (bd-2376) →
    # coaching_stillAnalysing ack. Stuck >30min or terminal → a new session is allowed.

  @e2e @edge @P2 @COA10
  Scenario: A slash command during the reflective step ends the session
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I am at the coaching reflective step
    When I send any slash command (e.g. "/menu")
    Then the reflective conversation ends and the command runs
    # bd-2508 — text-message.handler.js:1276: any slash command ends the reflective
    # conversation (status → abandoned) and falls through to the command.

  @e2e @wip @new @edge @P1 @COA77
  Scenario: Two teachers' voice notes arriving in the same moment are each heard from their own voice
    Given two teachers at the coaching reflective step (or simply chatting by voice)
    When both send a voice note that the bot processes in the same millisecond
    Then each teacher's answer is transcribed from their own voice note and filed to their own session
    And each teacher is answered about their own question — never the other teacher's
    # ADDED 2026-10-05 (bd-x74wv). voice-message.handler.js staged every inbound voice note as
    # TEMP_DIR/audio_${Date.now()}.ogg|.wav (comprehension_…, attendance_…, reading_… likewise) and
    # AudioService.convertToWav staged its ffmpeg input as input_${Date.now()}.ogg; ffmpeg and the
    # Soniox upload read those files after they were written, so two notes in one millisecond shared
    # a path and the first teacher was transcribed and answered from the second teacher's voice.
    # Each note now gets its own directory (bot/shared/utils/private-temp.js), removed in finally.
    # Two real teachers cannot be raced to the millisecond by hand; the proof is jest —
    # tests/handlers/voice-note-temp-collision.test.js (real handler + WhatsAppService + AudioService,
    # Date.now pinned, network faked at axios/S3, Soniox upload reads its stream 200 ms late) and
    # tests/handlers/audio-service-temp-collision.test.js.

  # ── NEGATIVE ──
  @e2e @negative @P2 @COA11
  Scenario: A teacher's under-15-minute recording does not start a coaching analysis
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I have chosen Classroom Coaching (awaiting audio)
    When I upload a classroom audio recording shorter than 15 minutes
    Then the bot does NOT start the coaching pipeline — no "I detected a <N>-minute audio recording", no "Yes, Analyze" choice, and no "Step 1/5: Transcribing…"
    And the short clip is handled gracefully as an ordinary voice message, not analysed as a classroom recording
    # Duration gate: CLASSROOM_AUDIO_THRESHOLD = 900s (voice-message.handler.js:725 &
    # whatsapp-bot.js:1774) — only audioDurationRounded >= 900 is classified as classroom
    # coaching; a shorter clip falls through to normal voice handling. There is currently
    # NO explicit "too short — please send 15+ minutes" rejection in the awaiting-audio
    # state → possible UX gap: a teacher who sends, say, a 10-minute clip expecting
    # coaching gets a normal conversational reply, not a "minimum length" nudge. Consider
    # adding an explicit too-short message that restates the 15-minute minimum.
    # ⚠ SAFETY-NET GOTCHA (voice-message.handler.js:735-761): if WhatsApp UNDER-reports the
    # duration AND file_size >= 500KB, the handler re-probes the real bytes with ffprobe and
    # may PROMOTE a "short" clip to classroom. So the fixture must be GENUINELY short AND
    # small (< 500KB) or it gets promoted and the test is invalid.
    # PRECONDITIONS (why @wip @draft, not yet driven live): (1) a TEACHER-role driver — on
    # a leader/observe-role account the upload routes to /observe ("no observation waiting"),
    # never reaching the coaching duration gate (confirmed live 2026-08-05); (2) a real
    # <15-min, <500KB audio fixture (the current hameeda_classroom.m4a is ~26 min / 25 MB).
    # Assert the CONTRACT (no coaching pipeline; handled as a normal voice note), not exact copy.

  @e2e @negative @P2 @COA12
  Scenario: Declining analysis cancels the coaching session
    Given the NIETE bot chat is open
    And I have uploaded a recording and been asked to confirm analysis
    When I tap "No"
    Then the bot cancels the session and tells me nothing will be analysed
    # coaching-session.service.js handleConfirmation:110 — cancel → status cancelled,
    # localized exitedNoAudio. (Counterpart to the "Yes, Analyze" pipeline scenario.)

  @e2e @negative @P1 @COA24
  Scenario: A button left behind by a cancelled coaching session is refused on every tap
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I declined analysis, so my coaching session is cancelled
    And the earlier "Yes" photo prompt, "Continue" and "Get Report Now" buttons are still visible in the chat
    When I tap any one of those old buttons
    Then the bot replies "🚫 This session was cancelled, so it cannot continue. The recording is saved."
    And the session stays cancelled — no photo step opens, nothing is written, no report is queued
    # session-terminal.js refuseTapIfTerminal / updateIfNotTerminal (bd-87p7s, bd-n9832):
    # ONE owner for every tap that used to revive a cancelled session — photo_yes_,
    # coaching_confirm_, coaching_continue_, coaching_finish_, the LP list pick and the
    # LP step. Before, "Yes" on the photo prompt re-opened a cancelled observation
    # while its sibling "No" refused. Copy: ux-strings coachingSessionCancelled.

  @e2e @negative @P2 @COA16
  Scenario Outline: The reflective question still arrives as text when its voice note <failure>
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my coaching analysis has reached the reflective step (3/5)
    When the voice note carrying the question <failure>
    Then the same question arrives in the chat as a text message
    And the session waits for my answer exactly as it would after the voice note
    And no message says there was an error analysing my classroom, and no step of the analysis is sent again
    Examples:
      | failure        |
      | cannot be sent |
      | cannot be made |
    # reflective-conversation.service.js (bd-dsx0c): sendAudio's false return used to be
    # ignored, so a failed voice note left the teacher waiting for a question that never
    # came. Now: voice → on false, the question text → delivery recorded as voice/text/none.
    # UPDATED 2026-09-30 (bd-2fp9u): renamed from "… when its voice note cannot be sent" and
    # made an Outline — the question is now voiced by the voice gateway (bot/shared/services/tts;
    # TTS_PROVIDER picks the vendor, ElevenLabs when unset), and a question it cannot voice
    # (every provider failed, or none answered within 60 s) goes as text the same way. Before,
    # that failure escaped into the analysis job: the session was marked failed at "analysis",
    # the teacher was sent "Sorry, there was an error analyzing your classroom. Please try
    # again." and the job ran again, although the analysis had already succeeded.

  @e2e @wip @draft @negative @P2 @COA17
  Scenario: The acknowledgement of my answer arrives as text when its voice is not ready in time, and the report still follows
    Given the NIETE bot chat is open
    And my coaching analysis has reached the reflective step (3/5)
    When I answer the reflection question
    And no voice note of the bot's acknowledgement can be made within 25 seconds
    Then the acknowledgement of my answer arrives in the chat as a text message
    And my coaching report still follows, without waiting any longer for that voice
    # reflective-conversation.service.js handleReflectiveResponse (bd-2fp9u): the report is queued
    # only after this closing acknowledgement, so its voice has a 25 s deadline (the question gets
    # 60 s). Past it — or when the voice cannot be made at all, or its voice note does not send —
    # the same words go as text and the report is queued. Before, the closer waited on the voice
    # vendor for as long as it took, and the report waited with it.

  @e2e @P1 @COA25
  Scenario: An Urdu teacher's five step messages are all in Urdu, counted in digits
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my account language is Urdu
    And I have uploaded a classroom recording and it was detected
    When I tap the confirm-analysis button
    Then every step message I receive is in Urdu — step 2 included
    And no step message is in English
    And steps 2 to 5 each arrive; Step 1/5 is replaced by the reaction on my recording, which already said the wait
    And each counter reads "مرحلہ 2/5" through "مرحلہ 5/5" — standard digits, only the word translated
    And no counter uses Urdu numeral glyphs such as "۱ از ۵"
    And the digits render left-to-right inside the Urdu sentence, not reordered
    # ADDED 2026-09-20 (DC rows 130 + 131). Row 130: steps 1 and 2 were sent with
    # no language argument at all, so `languageCode = 'en'` addressed every
    # teacher in English while steps 3/4/5 resolved her preference — one session,
    # two languages. transcription-processor.service.js and
    # analysis-processor.service.js now pass the resolved language, and their
    # defaults are offerDefaultLanguage() (Urdu here), not 'en'.
    #
    # Row 131: the counter was Urdu numeral glyphs. It is digits now, wrapped in
    # LRI…PDI (U+2066…U+2069) — the last step matters because a bare "1/5" is a
    # neutral run with a neutral separator, which an RTL paragraph reorders. That
    # is why the reordering assertion is separate from the glyph one: the string
    # can be right in the source and wrong on the screen.
    # UPDATED 2026-10-27 (bd-1r3k2h): Step 1/5 is not sent when the reaction on the recording already
    # acknowledged the wait (coaching-orchestrator step1Announced, NC1), so a run has four counters by design;
    # the driver asserts steps 2–5.
    #
    # A teacher who never picked a language belongs on THIS path, not the English
    # one: LANGUAGE_OFFER is ['ur','en'], so the floor is Urdu.

  @e2e @content-driven @P2 @COA26
  Scenario: An English-account teacher's reflective question is written in English
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my account language is English
    When my coaching analysis reaches the reflective step (3/5)
    Then the question is written in English, even when the recording is in Urdu
    # reflective-questions/question-prompt.js englishOnlyBlock (bd-g851l): the prompt used
    # to let the transcript's language leak into the question; for language === 'English'
    # it now instructs English regardless of what was spoken in class.

  # @no-mock-driver: the spelling is a property of the live model's answer to the new prompt; the mock lane
  # replays recorded vendor answers, so it could only replay whatever spelling was recorded. Covered at unit
  # level by tests/coaching/corpus-time-anchor.test.js (prompt anchors + the deterministic normaliser) and run
  # on the chrome lane.
  @e2e @wip @draft @content-driven @unit-only @P2 @COA78
  Scenario: An Urdu reflective question places the moment with «قریب», never the misspelling «کریب»
    Given the NIETE bot chat is open
    And my account language is Urdu
    When my coaching analysis reaches the reflective step (3/5)
    Then any time anchor in the question is written in Urdu script, like "قریب دس منٹ پر" or "شروع میں"
    And the question never contains «کریب»
    # reflective-questions/language-profiles.js time_anchor_hint + corpus-normalise.js (bd-gr4fy.5.13): the
    # corpus prompt offered Roman-Urdu anchors ('kareeb 10 minute par'), Haiku transliterated them to «کریب»
    # (45 times in 8 production corpora), and the question copies the moment's anchor. The prompt now gives
    # Nastaliq anchors, and an Urdu approx_time_phrase is normalised to «قریب».

  # @no-mock-driver: whether the question and the card put her in a gendered verb is a property of the live
  # model's answer to the new prompt; the mock lane replays recorded vendor answers. Covered at unit level by
  # tests/coaching/gender-neutral-urdu-address.test.js (detector, the rewrite, the card's one regeneration).
  @e2e @wip @draft @content-driven @unit-only @P1 @COA79
  Scenario: An Urdu reflective question and commitment card never put the teacher in a gendered verb
    Given the NIETE bot chat is open
    And my account language is Urdu
    When my coaching analysis reaches the reflective step (3/5) and later my commitment card arrives
    Then the question closes without a gendered verb for me, like "کون سا ایک چھوٹا قدم آزمانا مفید رہے گا؟"
    And neither the question nor the card says «چاہیں گے»، «چاہیں گی»، «آپ چاہتے ہیں» or «آپ چاہتی ہیں» to me
    # reflective-questions/guardrails.js genderedAddress + language-profiles.js forward_close (bd-gr4fy.5.12):
    # on 2026-10-08, 152/164 Urdu questions on Sonnet 5 and 166/230 on DeepSeek put her in a gendered verb, and
    # 44/166 cards on Sonnet. We do not store a teacher's gender, so neither form may be assumed.

  @e2e @negative @P2 @COA27
  Scenario: The report-preparation greeting never calls a teacher "null"
    # Verified on mock (2026-12-03, run 20261203-081432-a2adf0e-mock, commit a2adf0e) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my account has no saved name
    When my coaching report starts being prepared from my recording
    Then the bot says "I'm putting together your coaching report from your class recording now. 📊"
    And a teacher WITH a saved name is greeted "Hi <name>! …" in the same sentence
    And either form is in the teacher's own language
    And no "Step 2/5" or "Step 4/5" text follows it before the report
    # UPDATED 2026-10-01 (Meta bill cut NC5 / N2-C05): the notice now goes first and the
    # analysis/report jobs are told it went out (progressNoticeSent) — Step 2/5 and Step 4/5
    # said the same thing a minute later. The sweep now selects users.preferred_language,
    # which it never did (the notice was English for every teacher).
    # stale-session.worker.js + coaching + remark surfaces (bd-gc1ge): the greeting was a
    # raw `Hi ${session.users.name}!`, which read "Hi null!" for every nameless account
    # (6,282 on prod) and "Hi !" for the 117 blank ones — and always in English. Copy:
    # ux-strings photoGateGreeting / photoGateGreetingNameless (+ dated variants).

  @e2e @config-gated @negative @P2 @COA28
  Scenario: A screenshot sent as a classroom photo is kept out of both scorers
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And the runtime has COACHING_PHOTO_VISION=v2
    And the coaching pipeline has asked whether I want to add photos
    When I send a board photo and then a screenshot of a phone screen
    Then the analysis still completes and the report arrives
    And nothing in the classroom-quality evidence or the lesson-plan section cites the screenshot
    And the report does not frame the screenshot, so no "From your photo" caption appears under it
    And the session records the screenshot as excluded (photo_reads status "excluded", kind not_a_classroom_photo) while the board photo is still read
    # bd-b3pop.17: analysis-processor skips an excluded reading — no FICO description, no image part, no fidelity
    # evidence, not counted in the scoring prompt's photo count — and records it in photo_reads; hero-report passes
    # excludedPhotoNumbers to classroom-photo-vm so the photo is not framed. Writing addressed to a grader or an AI is
    # excluded the same way (reason instruction_text). Eval 9 found a teacher's upload that was a screenshot of an
    # earlier coaching report; the Eval 10 v2 prompt classified that image not_a_classroom_photo.

  @e2e @negative @P1 @COA29
  Scenario: A grader answer that comes back empty is re-graded the same way, not on a more generous setting
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I link a lesson plan to my classroom recording
    When the grader's first answer comes back empty and the second one succeeds
    Then my lesson is graded on the same settings as everyone else's, not on a faster cheaper one
    And the session's lp_fidelity records that the grading came from a retry, so a degraded answer is never invisible
    # bd-29r3o: fidelity-analyzer used to add `reasoning: {effort:'low'}` to the retry after an empty first answer —
    # written for GLM/DeepSeek, which answer empty without a reasoning budget (Eval 8), and never revisited when the
    # model became Gemini 3.8 Flash, where `low` means thinking OFF: the arm Eval 12 §8 rejected (false credit on
    # reader-not_done 15–17% against 5–9%, κ 0.45 against 0.56). Found on the first prod morning of D37 — session
    # b9698b1d carried reasoning_effort "low" although the variable is unset on all three services; it had fired on 1 of
    # the first 5 Gemini gradings. The retry now keeps the configuration; the coaxing retry lives behind
    # LP_FIDELITY_EMPTY_RETRY_EFFORT (unset in prod) and the blob carries empty_retry.

  @e2e @wip @draft @negative @P1 @COA30
  Scenario: A recording whose transcript carries no timestamps is "not scored", never 0%
    Given the NIETE bot chat is open
    And I link a lesson plan to my classroom recording
    When the transcription comes back without a single [MM:SS] timestamp and the analysis finishes
    Then the lesson-plan section of the report says the recording could not be matched to the plan move by move, and shows no percentage
    And Section B carries no fidelity score and the coach's editable draft shows the not-assessable explanation instead of per-move ratings
    And the session's lp_fidelity has status ok, fidelity_pct null, recording_unusable true, every move not_adjudicable, moderators.note "recording_unusable" and unusable_guard "no_timestamps"
    And no fidelity grader call was made for the session (lp_fidelity.model is null and runs is empty)
    # bd-b3pop.31 (Eval 12 §4/§8): fidelity-orchestrator decides this in code right after describeRecording — every
    # verdict above not_done must quote a stamped span, so a stamp-less transcript cannot be adjudicated move by move
    # (D19: "not scored", never 0%). Luna already returned recording_unusable on the D19 fixture; Gemini 3.8 Flash
    # returned 0% + lesson_mismatch in 9 of 12 runs, which would have shown a teacher 0/40 and a mismatch line for a bad
    # recording. On prod (2,685 graded sessions, 15–22 Sep) 2 transcripts had no stamps and both were already unscored.
    # The substitution rules added to grader-prompt.js in the same change (bd-b3pop.32, Eval 12 D37) are a calibration
    # of the grader's verdicts, not a new user-visible flow: Spec-Sync coaching=none-needed for that part.

  @e2e @negative @P2 @COA13
  Scenario: A non-lesson-plan document is rejected, not silently analysed
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And the coaching flow asked for a lesson plan and I upload a non-LP document (e.g. a leave letter)
    Then the bot tells me it is not a lesson plan rather than analysing it
    # bd-2372 — lesson-plan-extraction.worker.js isLikelyLessonPlan guard →
    # not_lesson_plan notification.

  @e2e @wip @draft @negative @P3 @COA14
  Scenario: An audio document over the size cap is rejected before download
    Given the NIETE bot chat is open
    When I upload an audio document larger than 100 MB
    Then the bot replies that the file is too large before processing it
    And the reply names the file's size and the 100 MB cap, in my language
    And it says nothing was received and nothing has started
    And it tells me to record the sound only with the voice recorder app and send it as a Document
    # audio-document-router.js resolveAudioDocument: the webhook carries no file_size on a
    # document, so the size comes from Meta's media info (GET /{media-id}) BEFORE any
    # download; over 100 MB → buildTooLargeMessage (catalog key audioDocumentTooLarge).
    # A failed media-info read never refuses: the file goes on as before.

  @e2e @wip @draft @P2 @COA31
  Scenario: The "What do you think of this report?" survey comes right after the voice debrief
    # UPDATED 2026-12-14 (bd-kbo9h0.31.39): the survey asks "What do you think of this report?" (Accurate / Not accurate) since bd-v0toag.79 (16 Oct).
    Given the NIETE bot chat is open
    And I have finished the reflective questions of a coaching session
    When the voice debrief of my report arrives
    Then the next message asks "What do you think of this report?" with an "Accurate" and a "Not accurate" button
    And it arrives before the message saying my coaching session is complete
    And it is asked only once for this session
    # DC feedback 2026-09-23. report-generator sends it inline right after
    # generateAndSendVoiceDebrief(); completeSession() no longer schedules the old
    # +90 s copy. A tap before the session completes creates the metrics row, and
    # recordQualityMetrics updates that row rather than inserting a second.

  # ADDED 2026-10-02 (Meta bill cut FX4, bd-w2daa.26): the survey's thank-yous are a free 🙏, as the
  # lesson-plan survey's are (FX1). The 👎 follow-up still ASKS, so it stays a message.
  @e2e @P2 @COA72
  Scenario: "Accurate" on the coaching-report survey is answered with a 🙏, not a message
    # Verified on mock (2026-12-14, run 20261214-151235-b5594da-mock, commit b9b40f6) — promoted by promote-auto
    # UPDATED 2026-12-14 (bd-kbo9h0.31.39): the survey asks "What do you think of this report?" (Accurate / Not accurate) since bd-v0toag.79 (16 Oct).
    Given the NIETE bot chat is open
    And the "What do you think of this report?" survey is on screen
    When I tap "Accurate"
    Then a 🙏 appears on my tap and no message is sent
    And the chat header does not show "typing…" before the 🙏, however long the answer takes to record
    And my answer is recorded as accurate
    And when the 🙏 cannot be sent, the bot sends "Thank you." in my selected language instead
    # coaching-feedback.service handleFeedbackButton → ack-reaction reactOrSay (soleAck). Urdu fallback:
    # «شکریہ۔» (coachingSurveyThanks) Unit: tests/meta-bill-cut/fx4-round3.test.js (FX4-2).
    # UPDATED 2026-10-02 (FX7, bd-w2daa.31): reaction-only taps are settled at the webhook door
    # (reaction-only-taps.js) before the handler's writes — a 3 s write no longer puts "typing…" up first
    # (sandbox 18:03:56Z, TRIAGE #46). Axiom: inbound_typing.reaction_only_tap. Unit: fx7-reaction-only-taps.test.js.

  @e2e @P2 @COA73
  Scenario: The reason I type after "👎 Not really" is answered with a 🙏
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And the "Was this coaching report useful to you?" survey is on screen
    When I tap the no button
    Then the bot asks what could have been better, as a message
    When I type my reason
    Then a 🙏 appears on my reason and no message is sent
    And the chat header does not show "typing…" before the 🙏
    And my reason is recorded against this coaching session
    # handlePendingReason (text-message.handler passes the inbound wamid). No wamid / refused → the
    # coachingSurveyReasonThanks text in my language. UPDATED 2026-10-02 (FX6, bd-w2daa.28): the reason-window
    # typing hold now covers this survey's window, and the handler settles the turn once the window is found
    # (sandbox run 4 showed typing at 2,000 ms before the 🙏, 15:08:03Z). Unit: fx6-round4.test.js (FX6-2).

  # ADDED 2026-10-02 (FX6, bd-w2daa.28 / bd-foiys): the reason window closes after ONE reason. It never closed
  # (redisService.del() does not exist; the TypeError was swallowed), so for 10 minutes every text — a pasted
  # lesson plan for a NEW session included — was stored as another 👎 reason and answered with 🙏.
  @e2e @P1 @COA75
  Scenario: After my "Not accurate" reason, my next message is not taken as another reason
    # Verified on mock (2026-12-14, run 20261214-151235-b5594da-mock, commit b9b40f6) — promoted by promote-auto
    # UPDATED 2026-12-14 (bd-kbo9h0.31.39): the survey asks "What do you think of this report?" (Accurate / Not accurate) since bd-v0toag.79 (16 Oct).
    Given the NIETE bot chat is open
    And I tapped "Not accurate" on the coaching-report survey and typed my reason
    When I start a new coaching session and send my lesson plan as a message within 10 minutes
    Then my lesson plan is attached to the new session and the bot moves on to "Step 2/5"
    And no 🙏 appears on my lesson plan
    # coaching-feedback.service handlePendingReason → redisService.delete(REDIS_REASON_KEY). Unit:
    # tests/meta-bill-cut/fx6-round4.test.js (FX6-4), tests/coaching/coaching-feedback.test.js.

  # ADDED 2026-10-02 (FX4, bd-w2daa.26): a plan pasted as text is answered by the analysis job's
  # Step 2/5 — nothing is sent in between, so "typing…" must cover the wait.
  @e2e @P2 @COA74
  Scenario: After I paste my lesson plan as text, "typing…" shows until Step 2/5 arrives
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my coaching session is asking whether I have a lesson plan
    When I paste my lesson plan into the chat as a message
    Then the chat header shows "typing…" at once
    And the next message is "Step 2/5: Analyzing your teaching using research-based pedagogical frameworks"
    And no separate "lesson plan received" message arrives
    # lesson-plan-processor handlePastedLessonPlan → InboundTyping.answerLater() before the jobs are queued.

  @e2e @P2 @COA32
  Scenario: The commitment question opens by saying the coaching session is over
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I have received a coaching report with a commitment card
    When the commitment question arrives
    Then that same message first tells me the coaching session is complete
    And then asks whether I will try it in my next class
    And no separate session-complete message follows it
    And the message arrives before any quiz offer
    And the message is in my selected language
    # bd-x3k1q / DC row 133 added the boundary; bd-fmr3s / DC row 137 merged it
    # INTO the commit prompt: body = cardCopy.sessionCompleteLead + "\n\n" +
    # cardCopy.commitPrompt (coaching-card.config.js, en/ur/ar/es). Urdu:
    # "آپ کا کوچنگ سیشن یہاں مکمل ہو گیا ہے۔" then "کیا اگلی کلاس میں یہ آزمانے کا عہد کریں؟"
    # (the subjunctive since 24 Sep — the masculine future «کریں گے» guessed the teacher's gender).
    # With no commitment card, the standalone getCoachingMessage('sessionComplete')
    # line is still sent before scheduleTranscriptQuiz() / suggestNext().

  @e2e @P3 @COA15
  Scenario: The commitment-card buttons on the report are handled
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I have received a coaching report with a commitment card
    When I tap "Yes" on the commitment card
    Then the bot records my commitment
    And my tap gets a ✅ reaction and no text acknowledgement
    # The answer is a free ✅ reaction on the tap (👌 later, 🙏 no); the coachingCardAck* text goes
    # only when no wamid is available or the reaction cannot go out.
    # Not behind app_settings.ab_v10_enabled: closing the v10 coaching test set it to {winner, test_id},
    # which reads as off, and a gate on it dropped every tap (bd-go6gz).

  # ADDED 2026-10-02 (FX6, bd-w2daa.28): a ✅ on "Not for me" read as "agreed" (e2e run 4). Each answer has its
  # own reaction. "Maybe later" schedules nothing (only a "yes" is read back), so 👌 loses no promise.
  @e2e @P2 @COA76
  Scenario Outline: Each commitment-card answer gets its own reaction
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I have received a coaching report with a commitment card
    When I tap "<answer>" on the commitment card
    Then my answer is recorded
    And my tap gets a <reaction> reaction and no message is sent
    And the chat header does not show "typing…" before the reaction
    And when the reaction cannot be sent, the bot sends "<text>" in my selected language instead

    Examples:
      | answer          | reaction | text                                                                    |
      | Yes, I'll try!  | ✅       | Noted — we will look for it in your next lesson. Good luck!             |
      | Maybe later     | 👌       | No problem — it will be here whenever you are ready.                    |
      | Not for me      | 🙏       | Thanks for telling us — we will suggest something different next time. |
    # card-response.service ACK_REACTION. Unit: tests/meta-bill-cut/fx6-round4.test.js (FX6-1).
    # UPDATED 2026-10-02 (FX7, bd-w2daa.31): reaction-only taps are settled at the webhook door
    # (reaction-only-taps.js) before the handler's writes — a 3 s write no longer puts "typing…" up first
    # (sandbox 18:03:56Z, TRIAGE #46). Axiom: inbound_typing.reaction_only_tap. Unit: fx7-reaction-only-taps.test.js.

  @e2e @P1 @COA96
  Scenario: The lesson-plan list says a photo, a PDF, or typing the plan all work
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open
    And an observation I started is waiting at the lesson-plan step with the teacher's recent lesson plans listed
    When I open the list
    Then the "Upload new" row reads "A photo or PDF of the plan, or type it"
    And in Urdu it reads "منصوبے کی تصویر یا PDF بھیجیں، یا لکھ دیں"
    # All three ways in were already accepted (document webhook, LP-as-photo, typed paste); the row said
    # only "Send or paste", so a coach holding a paper plan had no hint a photo works. Asked by the
    # operator on 2 Oct 2026 (lp-selection-list.service.js; 38 / 41 code points against the 72 cap).

  @e2e @P1 @COA33
  Scenario: A lesson plan typed into the chat is attached to the waiting observation
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And the coaching flow has asked me for a lesson plan
    When I paste my lesson plan into the chat as an ordinary message
    Then the bot moves straight on to "Step 2/5" of the analysis
    And no separate "lesson plan received" message arrives before it
    And the bot does not ask me again to send it as a document
    And the observation records that it has a lesson plan
    # Every other way in needs a WhatsApp media id (document webhook, LP-as-photo),
    # so a typed plan used to reach generic AI chat and the observation stayed
    # without one. lp-text-paste.service.js pre-filters the text, resolves the
    # session through media-session-resolver (kind 'lp'), and hands it to
    # LessonPlanProcessorService.handlePastedLessonPlan, which stores it as
    # lesson_plan_text with lesson_plan_link_method='pasted'. It sends NO ack of
    # its own (DC feedback 2026-09-23): the old "thanks for typing it out" line
    # arrived just before Step 2/5 and read as the same message twice.

  @e2e @negative @P3 @COA35
  Scenario: Pasted text that is not a lesson plan gets the same rejection as a file
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And the coaching flow has asked me for a lesson plan
    When I paste a long message that is not a lesson plan
    Then the bot tells me it is not a lesson plan rather than referencing it
    And the classroom recording is still analysed
    # The authoritative verdict is not the pre-filter: a paste runs the SAME
    # extraction job as an upload, so isLikelyLessonPlan decides, and the
    # not-a-lesson-plan reply now names the paste route among the retry options.

  @e2e @P1 @COA36
  Scenario: A brief typed lesson plan counts — length is not the test
    # Verified on mock (2026-12-03, run 20261203-081432-a2adf0e-mock, commit a2adf0e) — promoted by promote-auto
    Given the NIETE bot chat is open
    And the coaching flow has asked me for a lesson plan
    When I type a three-line plan naming the topic, an activity and how I will check learning
    Then the bot moves straight on to "Step 2/5" of the analysis
    And the observation records that it has a lesson plan
    # The first live attempt failed here: a real 222-code-point Roman-Urdu plan
    # was refused by a 280-point floor fitted to long formatted pastes, while
    # the session sat waiting for one. What makes a paste a plan is the
    # evidence in it, not its size; the floor only keeps one-liners out.

  # ═══════════ ADDED 2026-09-22 · the coaching ask on the first lesson plan of the day (@wip) ═══════════
  # lp-coaching-ask.service: a lesson plan delivered before 14:00 PKT books ONE ask
  # LP_COACHING_ASK_DELAY_MINUTES later (07:30 next school day after 14:00), one per
  # teacher per PKT day by the teacher_nudges UNIQUE. Needs TEACHER_NUDGES_ENABLED and
  # LP_COACHING_ASK_ENABLED on the sandbox bot + sqs-worker; the driver's role is
  # 'teacher' (coaches are never asked). Driven and promoted by the E2E lane.

  @e2e @lp-ask @P1 @COA39
  Scenario: The first lesson plan of the day brings one coaching ask
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And no coaching ask has been sent to me today
    And my last message to the bot was under 24 hours ago
    When I take a lesson plan before 14:00 PKT
    And I wait for the coaching-ask delay plus one sweep
    Then the bot sends a message that begins "You planned a lesson with me today"
    And it has the buttons "Record my lesson" and "Not today"

  @e2e @lp-ask @edge @P1 @COA40
  Scenario: A lesson planned after 14:00 is asked about the next morning without saying today
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And no coaching ask has been sent to me today
    When I take a lesson plan at 16:30 PKT
    And the next school day reaches 07:30 PKT and one sweep runs
    And my last message to the bot was under 24 hours before that sweep
    Then the bot sends a message that begins "You planned this lesson with me yesterday"
    And the message does not say "today"
    And it has the buttons "Record my lesson" and "Not today"
    # lp-coaching-ask send(): when the PKT day of the send is later than the PKT day of
    # context.delivered_at, the NextDay bodies are used. Friday after 14:00 is asked on Monday
    # and names the date instead ("You planned this lesson with me on 18 Sep").
    # @wip — authored with the change, driven and promoted by the sandbox E2E run.

  @e2e @lp-ask @negative @P1 @COA41
  Scenario: A second lesson plan the same day brings no second ask
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I took a lesson plan earlier today and the coaching ask was booked
    When I take another lesson plan the same day
    And I wait for the coaching-ask delay plus one sweep
    Then no second coaching ask arrives today

  @e2e @lp-ask @P2 @COA42
  Scenario: Not today is remembered
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the coaching ask is on screen
    When I tap "Not today"
    Then the bot replies that Classroom Coaching is in the menu whenever I want it
    And nothing else about coaching is sent to me today
    And my answer is stored as "no" on today's ask

  @e2e @config-gated @unit-only @lp-ask @P1 @COA80
  Scenario: A Grades 1–5 lesson plan read in the teacher app brings the same coaching ask
    Given the NIETE bot chat is open on a teacher with "Open in app" on for Lesson Plans
    And no coaching ask has been sent to me today
    And my last message to the bot was under 24 hours ago
    When I open a Grades 1–5 lesson plan in the teacher app before 14:00 PKT
    And I wait for the coaching-ask delay plus one sweep
    Then the bot sends a message that begins "You planned a lesson with me today"
    And it has the buttons "Record my lesson" and "Not today"
    # The portal already tells the bot about each recorded open, viewer or hand-off (POST /api/internal/lp/
    # open-survey); the same call books the SAME ask through lp-coaching-ask onLessonDelivered, with
    # the open time as the delivery time. No switch (bd-2wgr3d.22.1). Event
    # coaching_ask.app_open {outcome, reason}. Unit: tests/lp-v8/lp-coaching-ask-app-open.test.js.

  # @unit-only: needs a portal app open and a same-day WhatsApp delivery, then the coaching-ask sweep after its delay;
  # the mock lane has no portal and cannot move the sweep clock. Unit: tests/lp-v8/lp-coaching-ask-app-open.test.js
  @e2e @config-gated @unit-only @lp-ask @negative @P1 @COA81
  Scenario: A lesson plan taken in the app and on WhatsApp the same day brings one coaching ask
    Given the NIETE bot chat is open on a teacher with "Open in app" on for Lesson Plans
    And I opened a Grades 1–5 lesson plan in the teacher app this morning and the coaching ask was booked
    When a lesson plan is delivered to me on WhatsApp the same day, or I open another plan in the app
    And I wait for the coaching-ask delay plus one sweep
    Then no second coaching ask arrives today
    # One ask per teacher per PKT day, whichever surface came first: the teacher_nudges UNIQUE
    # (user_id, nudge_date, kind). External-link opens and Grades 6–12 opens never book.

  # ADDED 2026-11-22 (bd-pdwwk4.2). @no-mock-driver: the mock lane cannot age the teacher's last message past
  # 24 hours. Executed through the real sweeper in tests/qfix-offers/held-path.test.js.
  @e2e @config-gated @unit-only @lp-ask @negative @P2 @COA141
  Scenario: A coaching ask held back because my window closed says so on its row
    Given I took a lesson plan before 14:00 PKT and the coaching ask was booked
    And my last message to the bot was more than 24 hours before the sweep that would send it
    When the sweep runs
    Then no coaching ask reaches me
    And with app_settings "quiz_offer_closed_window" set to trace, today's ask row is skipped for window_closed
    And its context says nothing reached me (held_path "none"), so the funnel can count it
    # lp-coaching-ask send(): skip(row, 'window_closed', {held_path: 'none'}) when the switch's trace is on; off =
    # today's skip with no context. No message, string or button changes.

  @e2e @lp-ask @P1 @COA43
  Scenario: Yes asks for a 20–45 minute mic recording, with the how-to clip the first two times
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the coaching ask is on screen
    And the how-to clip is configured for my language
    When I tap "Record my lesson"
    Then the bot reply contains "Record your lesson with the WhatsApp mic"
    And the bot reply asks for 20 to 45 minutes of the lesson
    And my conversation is waiting for a classroom recording
    # The clip (LP_COACHING_HOWTO_VIDEO_EN/_UR) rides the ask itself as its video header
    # on the first and second asks only (feature intro 'lp_coaching_howto', count < 2).

  @e2e @lp-ask @P2 @COA44
  Scenario: The how-to clip arrives as the coaching ask's own video, never after it
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the how-to clip is configured for my language
    And I have been shown the clip fewer than two times
    When the coaching ask is sent to me
    Then the ask arrives as one message: the clip on top, the question under it, and the buttons "Record my lesson" and "Not today"
    And under the clip it says "How to record a lesson with the WhatsApp mic", with no length claimed
    And no separate video message arrives before or after the ask
    And my coaching_after_lp row for today is sent with howto true and the ask's WhatsApp message id in context.message_ids
    # lp-coaching-ask send(): WhatsAppService.sendVideoWithButtons — an interactive button message whose
    # header is the clip (header.type video) and whose footer is lpAskHowtoCaption. Sent as two messages,
    # the clip arrived UNDER the ask on a real phone (Meta fetches a linked video before delivering it).
    # A header send that fails falls back to the plain ask (howto false, not counted as shown); the third
    # ask onwards carries no clip. @wip — authored with the change, driven by the sandbox E2E run.

  @e2e @lp-ask @negative @P1 @COA45
  Scenario: An 11-minute recording after yes is answered as too short
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I tapped "Record my lesson" within the last 8 hours
    When I send an 11-minute voice note
    Then the bot replies that the recording is about 11 minutes and too short to coach
    And the bot says it has not analysed this recording
    And the recording is not answered as a chat question
    # Keyed on the PROBED length (ffprobe runs on files >= 500 KB). Under 5 minutes
    # is an ordinary voice message; 15 minutes and over starts coaching as always.

  @e2e @lp-ask @P2 @COA46
  Scenario: A classroom-length voice note gets no "send it as a document" warning
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I have chosen Classroom Coaching (awaiting audio)
    When I send a 20-minute recording with the WhatsApp mic button
    Then the bot detects a classroom recording and starts the coaching flow
    And no message tells me to send the recording as a document

  @e2e @coaching @quiz @config-gated @negative @P2 @COA47
  Scenario: Saying yes to the coaching ask means no quiz offer arrives that afternoon
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took a lesson plan this morning
    And the coaching ask that followed it arrived
    When I tap "Record my lesson"
    Then the bot asks for the recording
    And when the afternoon quiz offer is built I am left out of it, with the reason recorded as coaching_yes_today
    And I am not asked twice in one day
    # R8 D5, the operator's message-budget rule: a teacher who has agreed to record gets the
    # coaching-born quiz offer after her report, so offering an LP-born one the same afternoon would
    # be the second ask of the day for the same thing. teacher_nudges carries the skip and its reason,
    # so a teacher who was deliberately left alone is countable, not invisible.
    # @wip — authored with the change, driven and promoted by the sandbox E2E run.

  # ═══════════ ADDED 2026-09-24 · the coaching ask and the other questions of the same day (@wip) ═══════════
  # One open question at a time: the teacher-nudge sweeper never sends a scheduled ask while the teacher owes
  # one of the four surveys (K-5 LP, 6-12 LP, coaching, video) a typed answer; the row goes back to pending
  # until that ten-minute window closes (teacher_nudges.context.deferred_for, event teacher_nudges.deferred).
  # And a classroom recording that starts a coaching session ends the "send me your recording" wait, so
  # nothing afterwards asks for it again. Needs TEACHER_NUDGES_ENABLED + LP_COACHING_ASK_ENABLED.

  @e2e @lp-ask @config-gated @P1 @COA48
  Scenario: The coaching ask waits while the lesson-plan survey is asking what did not work
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a teacher who took their first K-5 lesson plan of the day before 14:00 PKT
    And the "Was it useful for planning?" survey arrived and I tapped "Not really"
    And the bot asked "What didn't work? (one line is enough)"
    When the coaching-ask delay passes while that question is still open
    Then no coaching ask arrives yet
    When I type one line about what did not work
    Then the bot thanks me for the feedback on the lesson plan
    And the coaching ask arrives once that question's ten minutes are over
    And my coaching_after_lp row for today shows it was held back for the lp_survey before it was sent
    # A typed "yes" or "جی" sent while the survey question is open is saved as the lesson plan's failure
    # reason (lp-feedback consumeReasonIfPending runs before every router), so the ask is never sent into it.

  @e2e @lp-ask @P2 @COA49
  Scenario: The survey and the coaching ask can be answered in either order
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the lesson-plan survey and the coaching ask are both on screen
    When I tap "Record my lesson"
    And I tap "👍 Yes, useful" on the survey
    Then the bot asks for my recording with the WhatsApp mic
    And the bot thanks me for the survey answer
    And today's ask records my answer as yes and the lesson plan's feedback records it as useful
    # Every id a teacher can hold on a lesson-plan day reaches exactly one owner in the button router
    # (lp_feedback_, lp_used_, lp612_fb_, lp612_used_, lpask_, lpquiz_, tq_, coaching_fb_, resume_).

  @e2e @lp-ask @P1 @COA50
  Scenario: After my recording has started coaching the bot stops waiting for a recording
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I tapped "Record my lesson" on the coaching ask
    And I sent a 20-minute recording and the bot confirmed it detected a classroom recording
    When I type a question to the bot after my coaching report arrives
    Then the bot answers my question
    And the bot does not reply "Please send your classroom audio or video for AI coaching"
    # Before the fix the six-hour AWAITING_CLASSROOM_AUDIO wait outlived the recording: on production 62% of
    # the "Please send your classroom audio" replies went to teachers whose session had already started.

  @e2e @lp-ask @negative @slow @P1 @COA51
  Scenario: Nobody offers to pick up a lesson that was already coached
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I tapped "Record my lesson" this morning
    And my recording was coached before six hours had passed
    When six hours have passed since I tapped it
    Then no "Earlier you started a classroom observation but we did not finish" message arrives
    # The resume sweep offers an expired coaching wait back; the recording now clears that wait
    # (coaching-session initiateSession, flow-scoped). On production 46% of the daytime coaching resume
    # offers went to a teacher whose own session had started in the six hours before.

  @e2e @lp-ask @slow @P2 @COA52
  Scenario: A teacher who said yes and never recorded is still offered it back
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I tapped "Record my lesson" this morning
    And I have not sent a recording
    When six hours have passed since I tapped it
    Then the bot asks whether to pick up the classroom observation where I left off

  @e2e @quiz @slow @negative @P2 @COA53
  Scenario: "Only N children have started" arrives at most once a morning, even for quizzes made on earlier days
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I have three quizzes made from lessons recorded on different earlier days
    And I send all three quiz links to my class late one evening and no child starts any of them
    When the six-hour reminders fall due and are held to 07:00 the next morning
    Then I receive exactly one "has started" message that morning
    And it names all three quiet lessons together
    # transcript-quiz-nudge.service.js: the one-a-day rule looked only at quizzes CREATED
    # today. A quiz row is made when the quiz is offered and can be sent days later from
    # /quiz, so older quizzes' nudges held to the same morning could not see each other —
    # production 17-24 Sep: 12 teacher-days with 2-3 separate messages, e.g. 07:12, 07:15
    # and 07:19. The rule now counts the day the teacher was nudged, and the message also
    # gathers every quiet lesson whose own nudge has fallen due today.

  # ═══════════ ADDED 2026-09-24 · kill switches for the two fixes above (@wip) ═══════════
  # Both default ON (unset = the fix); false / 0 / off = the behaviour before the fix, exactly.
  # Read per call, so an operator can turn either off in production without a deploy.

  @e2e @lp-ask @config-gated @P2 @COA54
  Scenario: With COACHING_RECORDING_ENDS_WAIT off the recording no longer ends the wait
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given COACHING_RECORDING_ENDS_WAIT is "off" on the bot service
    And I tapped "Record my lesson" on the coaching ask
    When I send a 20-minute recording and the bot confirms it detected a classroom recording
    Then my conversation is still waiting for a classroom recording
    # The old behaviour, kept reachable: the six-hour AWAITING_CLASSROOM_AUDIO wait runs its course
    # and the resume sweep offers it back when it lapses. Unset or "true" = the recording ends it.

  @e2e @lp-ask @config-gated @P2 @COA55
  Scenario: With NUDGE_OPEN_QUESTION_DEFER off the coaching ask no longer waits for the survey
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given NUDGE_OPEN_QUESTION_DEFER is "off" on the worker that runs the teacher-nudge sweep
    And I tapped "Not really" on the lesson-plan survey and the bot asked what did not work
    When the coaching-ask delay passes while that question is still open
    Then the coaching ask arrives on the first sweep, as it did before the hold-back
    And no teacher_nudges.deferred event is logged for it
  @e2e @coaching @i18n @P2 @COA56
  Scenario: In Urdu, the coaching messages never guess my gender
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open and my language is Urdu
    When I send a classroom recording and go through the coaching flow to the commitment question
    Then the photo offer asks «کیا 3 تک تصاویر بھی شامل کریں؟», never «… شامل کرنا چاہیں گے؟»
    And the commitment question asks «کیا اگلی کلاس میں یہ آزمانے کا عہد کریں؟», never «… عہد کریں گے؟»
    And the lesson-plan list asks whether to link a plan without «چاہیں گے»
    And sending the same recording again is answered without «چاہتے ہوں»
    And no message in the flow addresses me with a masculine or a feminine verb form
    # The masculine future / habitual guessed that every teacher is a man (operator, 24 Sep). The neutral forms:
    # the subjunctive («… شامل کریں؟»، «… عہد کریں؟»), an obligative («منسلک کرنا ہے؟»، «نئی رائے چاہیے ہو»), a
    # passive. coachingPhotoOffer (ux-strings), COACHING_CARD_COPY.ur.commitPrompt, buildLPSelectionList body,
    # COACHING_MESSAGES.duplicateRecording. Checked by the quiz lane's own addressForms / genderedTeacherForms
    # in tests/language/urdu-gender-neutral-copy.test.js, which also holds the WHOLE ux catalog to it. @wip.

  @e2e @config-gated @no-mock-driver @P1 @COA82
  Scenario: A lesson plan I read in the teacher app is in my recent lesson plans after I record
    Given the NIETE bot chat is open on a teacher with "Open in app" on for Lesson Plans
    And I read a Grades 1–5 lesson plan in the teacher app today, and my last WhatsApp lesson plan is a week old
    When I send a classroom recording and the bot asks which lesson plan I taught
    Then the plan I read in the app is first in the recent lesson-plan list
    And picking it links the version the app showed me
    And the app's Coaching Home "Recent lesson plans" lists it the same way
    # getRecentFidelityLps merges her WhatsApp deliveries with her app opens, viewer or hand-off (lp-app-opens.store,
    # the asset served at the open), newest use first, one row per lesson. No switch (bd-2wgr3d.22.1).
    # Unit: tests/coaching/fidelity/recent-fidelity-lps-app-opens.test.js.

  @e2e @wip @draft @unit-only @P1 @COA83
  Scenario: A lesson I record in the teacher app sends no step messages to my WhatsApp, only the report
    Given the NIETE bot chat is open on a teacher who can record in the teacher app
    When I record a 20-minute lesson in the teacher app and send it
    And I answer the reflective question in the app
    Then no "Step 1/5", "Step 2/5", "Step 4/5" or "Step 5/5" message arrives in my WhatsApp chat
    And the report image arrives in my WhatsApp chat, its caption without a Step 5/5 line
    And the voice note follows it in my WhatsApp chat
    # ADDED 2026-10-19 (bd-s7c31y). Operator: the status is already in the portal, so the step
    # lines only pulled teachers into the chat to send a plan and photos the session could no
    # longer take. isPortalTeacherSession (portal audio key, no observation_type). A WhatsApp
    # recording keeps every step; a coach's portal observation already skipped Step 1/2.
    # Unit: tests/observe/bd-5rz1v.6.9-portal-observation-no-step-messages.test.js,
    # tests/coaching/bd-s7c31y-portal-report-no-step-messages.test.js.

  @e2e @wip @draft @unit-only @P1 @COA84
  Scenario: A report section the analysis could not complete says "not assessed", never 0
    Given the NIETE bot chat is open on a teacher
    And the analysis of my recording comes back without one of its four sections, even after one retry
    When my coaching report arrives
    Then that section shows "not assessed" with a line saying it could not be analysed this time
    And that section is not counted in my total
    And no section shows 0 marks only because the analysis left it out
    # ADDED 2026-10-20 (ICT DC tab row 151). A reply that ended normally carried only Section B and was
    # scored 10/148 (0/48, 0/28, 0/32); 17 sessions since 1 Aug. analyzePedagogy retries once, then marks
    # a still-missing section assessed:false / analysis_incomplete (reason: reportSectionNotAnalysed).
    # Not drivable live: a model cannot be made to drop a section on demand.
    # Unit: tests/coaching/incomplete-fico-analysis.test.js.

  @e2e @P1 @COA59
  Scenario: Picking my lesson plan from the list asks me to confirm before it is used
    # Verified on mock (2026-12-03, run 20261203-081432-a2adf0e-mock, commit a2adf0e) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my Classroom Coaching session is waiting at the lesson-plan step with my recent lesson plans listed
    When I tap one of my recent lesson plans in the list
    Then the bot replies "You have selected <the plan I tapped>. Do you want to proceed?"
    And the reply shows that plan's grade, chapter and pages line under its name
    And it offers exactly two buttons, "Yes" and "Change lesson plan"
    And no "Lesson plan linked" message has arrived yet
    When I tap "Change lesson plan"
    Then the bot sends my recent lesson-plan list again
    When I tap the plan I meant and then "Yes"
    Then ONE message says the lesson plan is linked and, in the same bubble, "Step 2/5: Analyzing your teaching…"
    And the analysis continues with that plan
    # UPDATED 2026-10-01 (Meta bill cut NC3): "✅ Lesson plan linked!…" opens the analysis
    # job's Step 2/5 (20 s fallback sends it alone if the job is slow; FX1: "typing…" shows meanwhile).
    # UPDATED 2026-10-02 (FX4, bd-w2daa.26): on the "Yes" tap "typing…" shows within a moment — it used to
    # wait for the 2 s deadline, because the link took 2.24 s to reach its hand-off (sandbox 1 Oct 18:23Z).
    # The webhook reads the session kind alongside the user lookup (lpconfirm_yes_ / lp_none_ / lessonplan_no_).
    # bd-2c1gj: the HITL row-189 confirmation, widened on 2026-09-30 to the teacher's own Digital Coach flow
    # (operator). Same handler and ids as the coach's observation: lp-list-selection.handler.js sends
    # lessonPlan_confirm_prompt with lpconfirm_yes_{asset}_{session} / lpconfirm_no_{session}. In Urdu the
    # buttons are «ہاں» / «منصوبہ تبدیل کریں» and the question «کیا آگے بڑھنا ہے؟» carries no gendered verb.
    # Unit: tests/coaching/bd-2c1gj-lp-select-confirm.test.js. @wip.

  # ─────────── app redirect (bd-onxyu) — Classroom Coaching moved to the NIETE app ───────────
  # Switch app_redirect_ai_coaching, off by default. Every coaching door — /coaching, the chip, the
  # menu row, a classroom recording — asks it. Unit: tests/app-redirect/.

  @e2e @config-gated @P1 @COA62
  Scenario: With coaching moved to the app, /coaching sends me to the Play Store instead of asking for a recording
    Given the NIETE bot chat is open
    And my role is "teacher"
    And Classroom Coaching has been switched to the NIETE app
    When I send "/coaching"
    Then I get one message telling me to use the NIETE app, with the NIETE Play Store link
    And the bot does not ask me to record my lesson

  # ═══════════ ADDED 2026-10-01 · Meta bill cut — fewer billed bubbles, same words (@wip) ═══════════
  # From 1 Oct 2026 Meta bills every message. These pin the merges/reactions that are not already
  # covered above. Unit: tests/coaching/meta-bill-*.test.js.

  @e2e @P2 @COA63
  Scenario: Photos sent seconds apart get ONE receipt prompt with the running count
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And the coaching pipeline is waiting for my classroom photos
    When I send 2 photos within a few seconds of each other
    Then ONE prompt arrives: "📸 2 of 3 photos received. Would you like to add another photo?" with "Add another" / "Done"
    And a single photo sent on its own is answered "📸 Photo 1 of 3 received. Would you like to add another photo?"
    # capture.service promptOncePerBurst: a Redis token per arrival, COACHING_PHOTO_PROMPT_DEBOUNCE_MS
    # (default 5 s); only the last arrival of a burst prompts, with the count re-read from the row.
    # No Redis → every photo is answered at once (the old behaviour).

  # UPDATED 2026-10-01 (FX3, bd-w2daa.24 / bd-fr45b): photos sent together no longer overwrite each
  # other — before, two photos in one go were stored as ONE and the prompt said "Photo 1 of 3".
  @e2e @P1 @COA142
  Scenario: Photos sent together in one go are all kept, and the one prompt counts them all
    Given the NIETE bot chat is open
    And the coaching pipeline is waiting for my classroom photos
    When I pick 2 photos in the gallery and send them together
    Then each photo gets a 👍
    And ONE prompt arrives about 5 seconds later: "📸 2 of 3 photos received. Would you like to add another photo?" with "Add another" / "Done"
    And when I tap "Done", my coaching session has both photos
    # Same for the coach's /observe photo step (it shares the gate) and for photos sent while the
    # recording is still being processed (a 📸 on each, both kept). Unit:
    # tests/meta-bill-cut/fx3-photo-burst-lock.test.js. capture.service appendPhotoLocked: fresh read
    # under a per-session lock (in-process queue + Redis lock); no Redis / lock held too long →
    # appended anyway. The photo that is absorbed into the burst shows no "typing…" of its own.

  @e2e @P2 @COA64
  Scenario: The third photo's "maximum reached" line opens the lesson-plan question
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I have sent 2 classroom photos
    When I send a 3rd photo
    Then ONE message arrives: the lesson-plan question, opening with "📸 Photo 3 received. Maximum reached."
    And no separate "Maximum reached" text arrives

  @e2e @P2 @COA65
  Scenario: "Add another" and a photo sent during the analysis are acknowledged with a 📸 reaction
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And the coaching pipeline has asked whether I want to add another photo
    When I tap "Add another"
    Then my tap gets a 📸 reaction and no "Send the next classroom photo" text
    And the chat header does not show "typing…" before the 📸
    When I send a classroom photo while my recording is still being transcribed
    Then my photo gets a 📸 reaction and no "Got your classroom photo" text
    # A parked photo re-attached after "which teacher is this for?" has no wamid → the text, as before.
    # UPDATED 2026-10-02 (FX7, bd-w2daa.31): "Add another" can also answer with a message (closed / at the cap),
    # so it is not in the door registry; add-another.service settles the turn once the session is re-openable,
    # before its writes. Unit: fx7-reaction-only-taps.test.js (FX7-2).

  @e2e @P2 @COA66
  Scenario: Last time's commitment opens the photo question
    # Verified on mock (2026-12-14, run 20261214-2017-coaching-s33, commit b9b40f6) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I said "Yes, I'll try!" to the commitment question after my previous coaching report
    When my next classroom recording has been transcribed
    Then ONE message arrives: the photo question, opening with "💡 Quick reminder: Last time, you committed to: …"
    # transcription-processor → photo-prompt.service buildPhotoPromptWithLead; a reminder that would push
    # the body past 1,024 code points is still sent on its own first.

  @e2e @P2 @COA67
  Scenario: Several stale sessions bring ONE reminder, about the newest
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I have three coaching sessions waiting at the reflective step for more than 2 hours
    When the stale-session sweep runs, and runs again 15 minutes later
    Then I get exactly ONE "incomplete coaching session" reminder, for my newest session
    # stale-session.worker pickReminderSessions: per teacher, the newest reminder-eligible session, and
    # never one older than a session already reminded.

  @e2e @P2 @COA68
  Scenario: An unconfirmed recording that the bot goes ahead with sends ONE notice, in my language
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my account language is Urdu
    And I sent a classroom recording and never answered "Yes, Analyze"
    When the confirmation-gate sweep goes ahead with it
    Then ONE Urdu message tells me the analysis has started and that it can take up to 15 minutes
    And no "Step 1/5" text follows it
    # coachingConfirmGateProceeding(NoName) en/ur; the transcription job is queued with step1Announced
    # only when the notice actually went out.

  @e2e @P2 @COA69
  Scenario: A session auto-completed after 12 hours says so on the report, not in a separate message
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And I left a coaching session at the reflective step for more than 12 hours
    When the report is generated for me
    Then no "I noticed you didn't get back…" message arrives
    And the report image's caption carries one line saying the session was not finished, so the report is based on my classroom audio
    # reportCaption_autoCompletedAudioOnly / reportCaption_autoCompletedWithReflections (en/ur).

  @e2e @P2 @COA70
  Scenario: Each report piece arrives once even if the report job runs twice
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my coaching report job has run once for my session
    When the same report job runs a second time for that session
    Then I receive the report image, the voice note and the commitment question exactly once each
    And the reflective question is asked once — "Continue Now" may still ask it again on purpose
    # report-piece-once.js: a Redis SET NX per (session, piece), 24 h; a failed send gives its claim back.

  # ── A teacher-app lesson she never reflected on (bd-bmc9a0.2, ICT IAB rows 31 + 32) ──
  # "Save recording" in the teacher app sends the lesson as Submit does, so it is analysed and its reflection question
  # waits in the app. Behind app_settings dc_iab_unreflected_report_24h (fails closed), the recovery sweep waits 24
  # hours, not 12, before sending such a lesson's report to her chat, with ICT's line. Production waits 24 hours;
  # COACHING_IAB_AUTO_COMPLETE_MINUTES shortens it only for a test run. If her WhatsApp window has closed the report
  # goes as the approved share template, whose fixed body cannot carry the line: the report arrives, the line does not.
  # Unit: tests/coaching/bd-bmc9a0.2-iab-save-and-24h.test.js.
  @e2e @wip @draft @config-gated @unit-only @P1 @COA102
  Scenario: A lesson I saved in the teacher app and never reflected on reaches my chat after 24 hours with the "did not reflect" line
    Given the NIETE bot chat is open on a teacher who can record in the teacher app
    And app_settings has dc_iab_unreflected_report_24h set to true
    And I saved a class recording of at least 15 minutes in the teacher app with "Save recording"
    And its reflection question is waiting for me in the teacher app
    When 12 hours pass without my answer and the recovery sweep runs
    Then no report arrives in my WhatsApp chat yet
    When 24 hours pass without my answer and the recovery sweep runs
    Then the report image arrives in my WhatsApp chat
    And its caption carries "You did not reflect on this lesson, but here is your feedback report."
    And it arrives once, however many worker copies run the sweep
    # In Urdu the line is «آپ نے اس سبق پر Reflection نہیں کیا، لیکن یہ رہی آپ کی فیڈ بیک رپورٹ۔» (Reflection isolated).

  @e2e @wip @draft @config-gated @unit-only @negative @P1 @COA103
  Scenario: With the 24-hour switch off, a teacher-app lesson I did not reflect on keeps today's 12-hour report and line
    Given the NIETE bot chat is open on a teacher who can record in the teacher app
    And app_settings has no dc_iab_unreflected_report_24h row
    And I sent a class recording in the teacher app and did not answer its reflection question
    When 12 hours pass and the recovery sweep runs
    Then the report image arrives in my WhatsApp chat
    And its caption says the session was not finished, so the report is based on my classroom audio
    And it does not carry "You did not reflect on this lesson"
    # A lesson recorded on WhatsApp keeps 12 hours and today's line whether the switch is on or off.

  # ── The report template with a "Make a quiz" button (ADDED 2026-11-22, bd-pdwwk4.2) ──
  # With the window closed the report goes as the approved share template. Behind app_settings
  # "quiz_offer_closed_window".report_template it goes as that template's quiz sibling instead: the same header
  # and body, plus one quick-reply button. training.feature T979–T982 (were T1240–T1243) cover the tap and the quiz.
  # @no-mock-driver: the mock lane cannot age the teacher's last message past 24 hours, and the sibling template is
  # not approved on any WABA yet. Executed with Meta mocked in tests/qfix-offers/closed-window-offer.test.js.
  @e2e @wip @draft @config-gated @unit-only @P1 @COA140
  Scenario: With my window closed, my report arrives once, with the same picture and words, plus "Make a quiz"
    Given I have not written to the bot for more than 24 hours and my coaching report is ready
    And app_settings "quiz_offer_closed_window" names a report quiz template
    When the report is sent
    Then I get one report message with the same picture and words as today's report template, and one "Make a quiz" button
    But if WhatsApp refuses that template, I get today's report template instead, once
    And a report that carries my lesson clip keeps its own template and button, with no quiz button
    # report-window-send: !button && sendQuizTemplate → 'template'; events coaching.report.quiz_template_sent /
    # _not_sent. share-send kind dc, quiz option: the plain template's components + one QUICK_REPLY (payload
    # tqr_<session>). Switch off: the session is never read for a button.


  # ── A coach's observation of her lesson, in her portal (bd-5rz1v.6.4) ──────
  # The row is the teacher's (observation_type leader_observation), so it is
  # hers to see only once the coach has SENT her the report
  # (teacher_delivery.status = 'sent'). Never the draft, the review or the debrief.

  @e2e @P1 @COA143
  Scenario: A coach's observation appears in the teacher's portal only once the report is sent to her
    Given a coach has observed the teacher's lesson and is still checking the draft
    When the teacher opens Coaching in the portal
    Then the observation is not in her list, and its page answers "not found"
    When the coach sends her the report
    Then the teacher receives the report on WhatsApp
    And her Coaching list shows the lesson with "Observed by" and the coach's name
    And its page shows the report picture, its caption and the coach's note, with who observed her and when

  @e2e @negative @P1 @COA144
  Scenario: The coach's debrief and her own feedback never reach the teacher's portal
    Given a coach has sent the teacher the report of an observation
    When the teacher opens that lesson in the portal
    Then she sees the report as WhatsApp delivered it
    And she does not see the coach's conversation transcript or the feedback written for the coach

  # ─── bd-gzfdu9 (VIDREC): the recommended training clip ──────────────────────────────────────────────
  # Behind VIDEO_RECO_ENABLED (unset = off: every message, image and page exactly as today). The engine picks
  # ONE chapter of one training video from this lesson's transcript + analysis; the surfaces show it.
  # Units: tests/coaching/video-reco/{send,report-generator.video-reco-send,report-image-strip,card-image}.test.js,
  # tests/portal/{video-reco-routes,coaching-report-page.video}.test.js.
  # The /cr card and the /v player are dashboard routes (portal service): sign-in is never involved, the
  # token in the link is the credential (video-reco/link-token.js, 120 days, ids only).
  @e2e @wip @draft @config-gated @P1 @COA90
  Scenario: With the clip on, the report is followed by ONE "watch this" message with a video card
    Given VIDEO_RECO_ENABLED is on for the NIETE sandbox bot
    And I sent a classroom recording and answered the reflection questions
    When my coaching report arrives
    Then after the commit buttons I get one message with a picture of the clip, its title and its length
    And the message says why this clip, quoting one moment of my own lesson with its time
    And the message has one "▶ Watch" button
    And no picture or message shows a training level

  @e2e @wip @draft @config-gated @P1 @COA91
  Scenario: The report image itself shows the clip under "Try one thing tomorrow"
    Given VIDEO_RECO_ENABLED is on for the NIETE sandbox bot
    When my coaching report image arrives
    Then under "Try one thing tomorrow" the image shows the clip's picture, "▶ Watch next:" and its title
    And it says to tap ▶ Watch in the next message

  @e2e @config-gated @P1 @COA92
  Scenario: The Watch button opens the clip at the right moment, in my language
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given I got the "watch this" message
    When I tap the "▶ Watch" button
    Then a page opens in WhatsApp with the clip title, "Why this clip" and a video player
    And the video starts at the chapter, not at the start of the module
    And "Watch from the start" plays the module from 0:00
    And "Back to my report" opens my report page

  @e2e @wip @draft @config-gated @P2 @COA93
  Scenario: An Urdu-speaking teacher gets the clip in Urdu, right to left
    Given my preferred language is Urdu
    And VIDEO_RECO_ENABLED is on for the NIETE sandbox bot
    When the "watch this" message arrives
    Then its button reads "▶ ۲ منٹ دیکھیں" with Urdu digits
    And the clip page reads right to left with "یہ کلپ کیوں"

  @e2e @config-gated @negative @P1 @COA94
  Scenario: The clip message goes once, and never after a report that did not arrive
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given VIDEO_RECO_ENABLED is on for the NIETE sandbox bot
    When the report job runs twice for the same session
    Then I get the "watch this" message only once
    And if my 24-hour window had closed and the report came as a template, no clip message is sent

  @e2e @negative @P1 @COA95
  Scenario: With the clip off, the report is exactly as before
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given VIDEO_RECO_ENABLED is not set
    When my coaching report arrives
    Then no "watch this" message, no clip on the image, and no clip card on my report page

  # R9 (bd-tp4w7n.1, COS 20261119T115204 §R9.3): behind VIDEO_RECO_ALIGNED (unset = the picks above, unchanged). Only a
  # chapter that SHOWS a teacher doing what the report asked (lib's catalogue v2: demonstration / modelled, the shown move
  # and its sub-ask), never one already shown and never from a video already shown; else no clip. Units:
  # tests/coaching/video-reco/r9-aligned.test.js; matcher calibration outputs/lanes/eng-rec/calib/ (VIDREC team folder).
  @e2e @wip @draft @config-gated @P1 @COA104
  Scenario: A wait-time card gets the clip that shows a teacher holding the silence, and says so
    Given VIDEO_RECO_ALIGNED is on for the NIETE sandbox bot
    And my report says to wait a few seconds in silence after asking a question
    When the clip arrives
    Then it is the chapter where a trainer asks a question and gives everyone time to think alone first
    And the reason says "Your report asked you to wait a few seconds after a question before anyone answers" and what the clip shows
    And the clip plays only the part that shows it, not the whole chapter

  @e2e @wip @draft @config-gated @P1 @COA105
  Scenario: A teacher who has already watched the best clip gets the next one from a different video
    Given VIDEO_RECO_ALIGNED is on for the NIETE sandbox bot
    And I was already shown a think-pair-share clip
    When my next report asks me again to let students talk in pairs first
    Then the clip is a think-pair-share chapter from a different video
    And it is never the clip I already got

  @e2e @config-gated @negative @P1 @COA106
  Scenario: A card no clip shows stays silent rather than getting a near-miss
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given VIDEO_RECO_ALIGNED is on for the NIETE sandbox bot
    When my report asks me to replace "Do you understand?" with "explain it in your own words"
    Or it asks for two versions of the task for students to choose from
    Or I have already been shown every clip that shows what it asks
    Then my report arrives with no clip message, no clip on the image and no clip card

  # R9c (bd-tp4w7n.5, COS 20261119T174101 / 174509): six second clips behind the same flag and the env allowlist (the 9
  # first clips keep their place), and a recorded skip for an own report the engine cannot read. Units: the R9c blocks
  # of tests/coaching/video-reco/r9-aligned.test.js.
  @e2e @wip @draft @config-gated @negative @P1 @COA107
  Scenario: A teacher who already watched the wait-time clip gets no second one until a second clip has cleared
    Given VIDEO_RECO_ALIGNED is on for the NIETE sandbox bot with the second clips on the allowlist
    And I was already shown the wait-time clip
    When my next report asks me again to wait a few seconds after a question
    Then my report arrives with no clip message, no clip on the image and no clip card
    And the video recommendation row for that session says aligned:later_uncleared

  @e2e @config-gated @negative @P2 @COA108
  Scenario: My own report on an observation form the clips cannot read gets no clip, and the skip is recorded
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given VIDEO_RECO_ALIGNED is on for the NIETE sandbox bot
    And my own recording was scored on a form other than FICO
    When my coaching report arrives
    Then it has no clip message, no clip on the image and no clip card
    And the video recommendation row for that session says framework_unsupported with the form's name

  # R9d route (a) (bd-tp4w7n.6, COS 20261119T215752 / 233941; ped-align r9a, r10): a later visit (a teacher already
  # shown a clip) gets a clip only for the card's main step, within the clip's subject and grade, only from the clips
  # cleared on later picks (today 804-s2, a think-pair-share with children), and
  # VIDEO_RECO_LATER_VISITS=false stops later-visit clips. Units: the R9d block of tests/coaching/video-reco/r9-aligned.test.js.
  @e2e @config-gated @negative @P1 @COA109
  Scenario: After my first clip, a wait tacked onto another step gets no wait-time clip
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given VIDEO_RECO_ALIGNED is on for the NIETE sandbox bot with the second clips on the allowlist
    And I was already shown a clip
    When my next report asks me to ask "why?" and then wait a few seconds
    Then my report arrives with no clip message, no clip on the image and no clip card

  @e2e @config-gated @negative @P2 @COA110
  Scenario: With later visits switched off, a teacher who already got a clip gets no other
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given VIDEO_RECO_ALIGNED is on and VIDEO_RECO_LATER_VISITS is false for the NIETE sandbox bot
    And I was already shown a clip
    When my next report asks me to wait a few seconds after a question
    Then my report arrives with no clip message, no clip on the image and no clip card
    And the video recommendation row for that session says aligned:later_off

  # v10 A/B groups C and D only (ab_v10_enabled on; A, B and teachers outside the draw: today's caption and
  # reminder). bd-v0toag.100.8, from Quratulain's week-1 review: a G2 English ask was checked on a G5 lesson,
  # and the check judged moves that only shared the ask's practice tag. An ask now belongs to the grade and
  # subject of the lesson it was set on, stays until a recording of that grade and subject shows it done, and
  # the ask itself is judged against the transcript. Units: tests/coaching/thing-to-try-{scope,judge,pick}.test.js,
  # tests/coaching/thing-to-try.test.js, tests/portal/bd-v0toag.8-thing-to-try{,-step}.test.js.
  @e2e @config-gated @P1 @COA97
  Scenario: The thing to try shows only on plans of its own grade and subject
    # Verified on mock (2026-12-09, run 20261209-161455-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given I am in v10 group C or D
    And my last Grade 2 English recording gave me a thing to try
    When I get my next Grade 2 English lesson plan
    Then its caption ends with that thing to try
    When I get a Grade 5 English or a Grade 2 Maths lesson plan
    Then its caption does not name the Grade 2 English thing to try

  @e2e @config-gated @P1 @COA98
  Scenario: The thing to try stays on my plans until a recording shows I did it
    # Verified on mock (2026-12-09, run 20261209-161455-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given I am in v10 group C or D
    And I have a Grade 2 English thing to try
    When I send a Grade 2 English recording where I did not do it
    Then my report's "Try one thing tomorrow" is the same thing to try, with its own step
    And my next Grade 2 English plan still names it
    When I send a Grade 2 English recording where I did it
    Then my report gives a new thing to try, or none if the lesson gave nothing new to try

  @e2e @config-gated @P1 @COA99
  Scenario: A recording in another subject or grade leaves my thing to try alone
    # Verified on mock (2026-12-09, run 20261209-161455-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given I am in v10 group C or D
    And I have a Grade 2 English thing to try
    When I send a Grade 5 English recording
    Then the Grade 2 English thing to try is not checked against that lesson
    And my next Grade 2 English plan still names it

  @e2e @config-gated @P1 @COA100
  Scenario: The ask itself is judged, not a move that shares its practice
    # Verified on mock (2026-12-09, run 20261209-161455-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given I am in v10 group C or D
    And my thing to try is a move in the We Do step
    When my next recording of that grade and subject is checked
    Then the check reads the ask's own words against my transcript, wherever in the lesson I did it
    And the record names the move it judged, a quote from my lesson and one sentence on why
    # coaching.thing_to_try.checked: outcome did | partly | not_done | couldnt_tell | not_graded, plus
    # judgedMoveId, evidence, why, carried. No transcript, no graded plan or a failed call → not_graded, never
    # a crash; the report still arrives.

  @e2e @negative @P1 @COA101
  Scenario: Outside groups C and D nothing about the thing to try changes
    # Verified on mock (2026-12-09, run 20261209-161455-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given I am in v10 group A or B, or outside the draw
    When I get a lesson plan or a coaching report
    Then the caption and the "Quick reminder" are exactly as before

  @e2e @draft @P2 @COA145
  Scenario: The chapter's close-out lessons are named for what they are in the lesson list
    Given I am choosing which lesson my recording was for
    When the list shows a chapter's two close-out lessons
    Then the lesson ending in segment 995 reads "Ch<n> Assessment"
    And the lesson ending in segment 990 reads "Ch<n> Revision"
    # bd-nfjhgl: the two labels were swapped (curriculum convention: 995 = assessment, 990 = revision).
    # lp-coaching/lp-selection-format.js. Unit: bot/tests/unit/lp-selection-format-segment-label.test.js.

  # @no-mock-driver: the FLN plan text is resolved by the portal server from its corpus, which the mock lane does not
  # load. Web lane: @TC06 (teacher-coaching). Unit: tests/portal/bd-4b0l9b.1-fln-start-route.test.js
  @e2e @draft @config-gated @unit-only @P1 @COA146
  Scenario: A recording started from an FLN plan is graded against that plan
    Given portal_lp_fln_picker is on for me and FLN lessons are on for me
    And I open a Reading Hour or Numeracy plan in the portal and tap "Start DC observation"
    When I upload my classroom recording from the one screen that opens
    Then the portal sends the bot the plan's id and its text, never text the browser sent
    And the bot stores it as a pasted lesson plan, so the report has a lesson-plan section graded against that plan
    And with the switch off, or a plan that is hidden or unknown, the start is refused with plan_not_found and nothing is recorded
    # bd-4b0l9b.1: dashboard/services/fln-coaching-plan.js (resolveFlnPick, fail-closed) → /coaching-upload/start →
    # portal-coaching.service.js libraryPick { flnId, text } → pastedText extraction, lpUploaded:true analysis.
    # Unit: tests/coaching/bd-4b0l9b.1-fln-plan-text.test.js, tests/portal/bd-4b0l9b.1-fln-start-route.test.js.

  # @no-mock-driver: needs a teacher enrolled in the TDE focus (a tde_enrolments row) and the tde_live switch on; the
  # mock lane has neither. Unit: tests/teacher-development/tde-lock-report.test.js.
  @e2e @draft @config-gated @unit-only @P1 @COA147
  Scenario: A teacher on the TDE focus gets her full report with a focus banner and the last action checked
    Given I am enrolled on a skill in the Teacher Development Engine and its switch is on for me
    When I get my coaching report for a classroom recording
    Then it is today's full report with one amber banner under the hero naming my skill and the day I started on it
    And the banner is in my language, in Urdu right to left
    And "Your next horizon" and "One thing to try next class" are the next step on that skill
    And after my next recording the report shows the action I was asked, the line from this recording on that skill, and no "Getting there" status
    # Queue #472: report-v2/tde-lock.js, hero-report.service.js (tdeFocus), stored at analysis_data.tde_report.
    # Unit: tests/teacher-development/tde-lock-report.test.js.

  # @no-mock-driver: same TDE enrolment need. Unit: tests/teacher-development/tde-lock-report.test.js, focus-isolation-hero.test.js.
  @e2e @draft @negative @config-gated @unit-only @P1 @COA148
  Scenario: Everyone not enrolled in the TDE focus gets exactly the report they got before
    Given I am not enrolled in the Teacher Development Engine, or its switch is off, or I am on the older skill focus list
    When I get my coaching report
    Then the report has no focus banner and its picture is byte-for-byte what it was
    And on the older skill focus list I still get the one-skill card
    # Queue #472: the lock only runs for focusForAnalysis().sinceSource === 'tde'; the control golden is
    # tests/teacher-development/fixtures/focus-isolation-hero.golden.json.

  # q484 (2055fab4): the Digital Coach's prompts can be stored as versions (prompt_versions, prompt_labels,
  # prompt_label_changes; V1.10.21), written only by the operator's seed (bot/scripts/seed-dc-prompts.js). Serving them stays
  # behind app_settings dc_prompt_source (default 'code'), unit-tested in bot/tests/dc-prompts/prompt-store.test.js. Driven on
  # the mock lane by running the seed's own function against the run's database (the script refuses any other project).
  @e2e @data @P2 @COA149
  Scenario: The coach's prompts are stored as exact, unchangeable versions, and only a person can put one live
    Given the prompt store is empty
    When the operator seeds it from the code
    Then each prompt is saved as a version that is word for word the code's, and is labelled production
    And each production label is written to the label history
    When the operator seeds it again
    Then no new version is added
    And a label move to candidate under an agent's name is refused
    And a stored version cannot be edited

  @e2e @negative @P1 @COA150
  Scenario: My report still arrives, once, when the server restarts while it is being made
    Given the NIETE bot chat is open
    And I have sent a classroom recording and asked for my report
    When the server restarts while my report is being made
    Then my coaching report still arrives
    And it arrives only once
    # Every deploy stops the worker. What it could not finish it hands back (sqs-worker.js _releaseInFlight), and the
    # queue gives it to the next worker. With QUEUE_DRIVER=bullmq nothing took it back, and the report never came.
    # A worker that is killed cannot hand anything back: its job returns when its window ends, 15 minutes on the main
    # queue, which is too long to wait for here. Unit: tests/queue/bullmq-redelivery.test.js.

  @e2e @P1 @COA153
  Scenario: A child I call by name is not named in the lesson text that is kept
    Given the NIETE bot chat is open
    And names are taken out of lesson text
    When I send a classroom recording in which I call a child by name
    Then the lesson text that is kept has "[name 1]" where the child's name was
    And everything else I said is still there, at the times I said it
    # app_settings lesson_text_names_out, off until somebody switches it on; the coach's talk and a lesson transcribed again
    # go through the same step. Each child keeps one number, so the scoring still sees how many children were called on.
    # Which words are names: tests/coaching/lesson-names/hide.test.js.

  @e2e @P1 @COA154
  Scenario: A week after my report the recording and my words are gone, and the scores stay
    Given the NIETE bot chat is open
    And the seven-day clean-up is switched on
    And I have sent a classroom recording and received my report
    When eight days have passed and the clean-up has run
    Then my recording, the report picture and the text of my lesson are deleted
    And what I wrote in the chat is gone too
    And my scores and the advice are still there
    When I upload the same recording again and confirm it
    Then the bot says it has heard this recording before and that its report picture isn't kept any more
    And no report picture is sent and no new analysis starts
    # The clean-up is off unless the setting seven_day_cleanup says otherwise. The driver runs the real night job
    # (bot/shared/services/seven-day-cleanup) eight days ahead on the run's own database and file store, never on a
    # shared one. What it deletes and what it must leave alone: tests/seven-day-cleanup/.

  @e2e @P1 @COA155
  Scenario: A lesson I asked my coach to visit about, or disputed, is kept for 30 days and no longer
    Given the NIETE bot chat is open
    And the seven-day clean-up is switched on
    And I have sent a classroom recording and received my report
    And I have asked my coach to visit about it
    When eight days have passed and the clean-up has run
    Then my recording, the report picture and the text of my lesson are still there
    When the visit has happened, and I have disputed the report with a voice note, and the clean-up runs again
    Then they are still there, and so is my voice note
    When 31 days have passed without an answer and the clean-up has run
    Then my recording, the report picture, the text of my lesson and my voice note are deleted
    And my scores and what I wrote in the dispute are still there
    # Nobody has to close a dispute or a visit: the wait ends by itself (WAIT_DAYS in seven-day-cleanup/setting.js), when the
    # voice note to the coach goes too. The driver saves both requests as the report page does. Unit: tests/seven-day-cleanup/.
