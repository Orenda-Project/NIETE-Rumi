@whatsapp @ict @profile:niete @feature:observe @persona:coach
Feature: NIETE (ICT) WhatsApp bot — Classroom Observation (/observe, coach/officer)
  # Non-determinism: see .claude/qa/engine/bin/non-determinism-contract.md (assert contracts/shape; @content-driven answers resolved live).
  # ═══════════════════════════════════════════════════════════════════════════
  # STATUS: PARTIALLY PROMOTED (2026-08-04). The entry + scheduling path was driven
  # LIVE on niete-prod (923206281951) from a coach account (role flipped to 'coach'
  # via the registration "Your Role" picker — the product-native way, no DB write):
  # DENY(teacher) · onboarding · visit entry · scheduling menu · school→teacher→brief
  # · schedule-a-visit · long-audio-no-state — all now carry a "Verified live on PROD
  # (2026-08-04)" note and have dropped @wip @draft. The CAPTURE → FICO form → debrief
  # → send-report scenarios remain @wip @draft (NOT driven — they fabricate a real
  # observation record against a real teacher + message a real teacher; need a
  # throwaway test teacher, never a real ICT roster teacher). Exact copy for the
  # promoted set is in answer-keys.yaml (observe.*). @config-gated is retained on all
  # (the feature needs OBSERVE_MEWAKA_FLOW_ID — CONFIRMED SET on niete-prod).
  # OBSERVE FINDING (2026-08-04): the WhatsApp Flow has NO cancel/delete affordance
  # for a scheduled visit — see the @known-issue EDGE scenario below.
  # ═══════════════════════════════════════════════════════════════════════════
  #
  # WHAT THIS IS. /observe is the COACH / OFFICER product — a school-leader,
  # coach, AEO, principal or supervisor records ANOTHER teacher's lesson, scores
  # it on the FICO rubric (37 indicators, scale 1–4), is coached on their own
  # debrief, then sends a report to the teacher. This is a different persona from
  # the teacher self-serve suite; the existing 55 scenarios do NOT touch it.
  #
  # GATING (verified in code, observe-gate.js:56-70):
  #   1. process.env.OBSERVE_MEWAKA_FLOW_ID must be set  → else the gate returns
  #      {match:false} and the message falls through (a teacher is unaffected).
  #      So the WHOLE feature is @config-gated on that env var at runtime.
  #   2. user.role ∈ LEADER_ROLES = school_leader | supervisor | coach | principal
  #      | aeo (observe-gate.js:25). A teacher role → deny_role.
  #   There is NO region check in the gate — on NIETE, OBSERVE_FRAMEWORK=fico
  #   makes a leader observation FICO-shaped (observe-gate.js:74-91). The
  #   endpoint/env keep the legacy "mewaka" name (Tanzania FEAT-053 origin).
  #
  # TEST ACCOUNT: needs a throwaway LEADER account (users.role='coach' + school
  # allocations in leader_schools/leader_teachers) — a teacher account CANNOT
  # reach any positive path here. Several scenarios mutate real observation state
  # (@destructive). Never on a personal number.
  #
  # DRIVING: two native Flows — the VISIT PICKER (OBSERVE_VISIT_FLOW_ID,
  # observe-visit-flow.json, 10 screens) and the EDITABLE FICO FORM
  # (OBSERVE_MEWAKA_FLOW_ID, observe-fico-flow.json, 4 domain screens + SUCCESS).
  # Both need a real MCP click on the CTA; picker chrome is Latin-only (bd-2331:
  # Meta list/dropdown secondary text drops Urdu). Inject #main{display:none} for
  # lean Flow snapshots. Audio is uploaded as a Document (Attach → Document; the
  # "Audio" item silently fails under Chrome-MCP).
  #
  # Scenarios grouped POSITIVE · EDGE · NEGATIVE. Tags: @flow (native Flow) ·
  # @audio · @debrief · @harm-gate · @scheduling (OBSERVE_SCHEDULING_UI v2) ·
  # @config-gated · @destructive (mutates observation/debrief state) · @known-fail
  # · @wip @draft (all — pending a live drive).

  # ═══════════════════════════ POSITIVE (happy path) ═══════════════════════════

  @e2e @config-gated @P1 @OBS01
  Scenario: A leader's /observe opens the capture/visit entry point
    Given the NIETE bot chat is open on a LEADER account
    When I send "/observe"
    Then the bot responds with the visit entry "Let's plan your visit. Pick a school, then a teacher — I'll brief you before you walk in." and a "Plan my visit" CTA
    And it does NOT reply with a teacher menu
    # Verified live on PROD (2026-08-04): coach account → visit entry + "Plan my visit".
    # observe-gate.js:70 action 'capture'; observe-command.handler.js:121-177.

  @e2e @first-use @config-gated @P2 @OBS02
  Scenario: First-ever /observe shows the one-time onboarding
    Given the NIETE bot chat is open on a LEADER account that has never used /observe
    When I send "/observe"
    Then the bot sends the 3-step how-it-works onboarding "Welcome to /observe! Here is how it works: 1️⃣ Go to the classroom and record the lesson (audio) 2️⃣ I will send you a pre-filled FICO form — review and edit it 3️⃣ Later: a guided debrief with the teacher, and a summary for them"
    And a follow-up moves me into the visit picker
    # Verified live on PROD (2026-08-04): 'functional' arm (3-step how-it-works),
    # immediately followed by the "Let's plan your visit" entry.
    # observe-command.handler.js action 'onboard'; arm from
    # preferences.observe_onboarding_arm; markOnboarded runs FIRST (idempotent).

  # Unit: tests/observe/bd-k8nwp5-roster-keeps-preferences.test.js — the mock lane cannot press the portal's
  # "Preview report" (a portal API call), so the guarantee is proved where it lives: a roster save from the
  # portal's coach row, and markOnboarded from a stale user, keep observe_onboarded and every other key.
  @e2e @data @portal @config-gated @unit-only @P1 @OBS163
  Scenario: A leader who sent a report from the portal is not onboarded to /observe again
    Given the NIETE bot chat is open on a LEADER account that has already been through the /observe onboarding
    And that leader has since used "Preview report" on an observation in the portal
    When I send "/observe"
    Then the bot responds with the visit entry "Let's plan your visit. Pick a school, then a teacher — I'll brief you before you walk in."
    And it does NOT send the "Welcome to /observe!" onboarding again
    # bd-k8nwp5 (prod, 26 Nov 2026): portal previewReport gave observe-roster a coach row selected
    # without `preferences`; the roster save wrote { observe_teachers } alone and erased
    # observe_onboarded (and Coach Training progress), so the next /observe re-onboarded her.
    # observe-roster.js and markOnboarded now merge onto the STORED preferences (user-preferences.js).

  @e2e @content-driven @flow @config-gated @P1 @OBS03
  Scenario: The visit picker walks school → teacher → brief
    Given the NIETE bot chat is open on a LEADER account with school allocations
    When I open the observation visit Flow via "Plan my visit"
    And I pick a school from the school list (assert the list is POPULATED, ≥1 row — do not name a specific school)
    And I pick a teacher for that school (assert the teacher list is POPULATED, ≥1 row — do not name a specific teacher)
    Then a "Support brief" card for that teacher is shown with per-teacher guidance PRESENT (wording resolved live, not asserted) and the FIXED scaffold line "This is guidance to support your visit — not a grade or a ranking."
    And the brief offers "Pick date & time" (schedule) or "Start observation"
    # Verified live on PROD (2026-08-04): school list populated with real ICT schools
    # + rosters (e.g. IMSG(I-V)TUMIAR, 4 teachers); teacher rows "Not yet visited";
    # brief header = teacher + school, "ℹ️ No coaching data for this teacher yet —
    # use this visit to spot it." + 4 "During your visit:" moves. (v2 scheduling UI:
    # the brief leads to Pick-date&time, not straight to audio.)
    # observe-visit-flow.handler.js: INIT → SELECT_SCHOOL → SELECT_TEACHER (18/page,
    # bd-2431) → BRIEF. Data from observe/assignment/leader-source.js.

  @e2e @flow @config-gated @P1 @OBS97
  Scenario: /observe's Start asks for the recording and says a recorder-app file goes as a Document
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I opened the visit planner from /observe and picked a school and a teacher
    When I tap "Start observation" in the brief
    Then the bot names the teacher and asks me to record the lesson and send the audio
    And it says a recording from the phone's recorder app goes as a Document (📎 → Document), not as audio
    And it says why: WhatsApp refuses audio over 16 MB
    # observe-strings.js buildVisitCapturePrompt (VISIT_CAPTURE_TEMPLATES + SEND_AS_DOCUMENT), en and ur.
    # Pilot sheet R2 (12 Oct): shared as audio, a lesson from a recorder app never reaches the bot.

  @e2e @flow @scheduling @config-gated @P2 @OBS04
  Scenario: The scheduling menu shows live pending-debrief and upcoming counts
    Given the NIETE bot chat is open on a LEADER account
    And OBSERVE_SCHEDULING_UI is enabled
    When I open the observation visit Flow via "Plan my visit"
    Then the MENU shows "Complete debriefs" with a pending count, "My schedule" with an upcoming count, and "Schedule new observation — Pick a school and teacher"
    # Verified live on PROD (2026-08-04): rows "Complete debriefs / No pending debriefs",
    # "My schedule / N upcoming" (went 0→1 after scheduling), "Schedule new observation
    # / Pick a school and teacher". observe-visit-flow.handler.js (v2) MENU live counts.

  @e2e @flow @scheduling @destructive @config-gated @P2 @OBS05
  Scenario: A leader schedules a future observation visit
    Given the NIETE bot chat is open on a LEADER account with OBSERVE_SCHEDULING_UI enabled
    When I open the visit Flow and choose "Schedule new observation"
    And I pick a school, a teacher, a weekday and a time slot
    And I tap "Save schedule"
    Then the Flow shows "Scheduled — <teacher> - <Day DD Mon> at <HH:MM> - <school>"
    And the bot posts "✅ Observation scheduled for <teacher> on <DD Mon> at <HH:MM>. Tap /observe anytime to see your schedule."
    # Verified live on PROD (2026-08-04): TUMIAR → RUBINA BIBI → brief → "Pick date &
    # time" → CalendarPicker (weekends disabled) + Time dropdown (07:30–13:30, 30-min)
    # → Save schedule → "Scheduled" + chat ack. "My schedule" then shows 1 upcoming.
    # @destructive: writes an observation_schedules 'upcoming' row (bd cleanup: no
    # user-facing cancel — see @known-issue below). observe-schedule.service.js saveSchedule.

  @e2e @audio @destructive @config-gated @P1 @OBS06
  Scenario: A leader's recording is captured without a Yes/No confirmation
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a LEADER account with a teacher bound (awaiting_audio)
    When I upload a classroom recording (Document, ≥ 15 min)
    Then the bot replies that the audio was received and is being analysed
    And it does NOT ask a Yes/No "analyse this?" confirmation
    And it sends the coach NO teacher-coaching progress lines — no "Step 1/5: Transcribing…" and no "Step 2/5: Analyzing your teaching…"
    # UPDATED 2026-10-01 (Meta bill cut, NO1 / N2-O01, N2-O02): the transcription and analysis jobs
    # are shared with a teacher's own coaching, and both opened with the TEACHER's progress line,
    # in the observed teacher's language, sent to the coach right after "Got the recording … 2–5
    # minutes" (449 + 440 a week). Skipped when observation_type = 'leader_observation'; the
    # teacher's own coaching session still gets both.
    # observe-capture.service.js:56 startFromAudio — inserts a row status
    # 'confirmed' directly (no Yes/No, bd-16), observation_type='leader_observation',
    # debrief_status='pending', queues transcription, arms 'analyzing', sends
    # audio_received. Contrast with teacher coaching, which DOES confirm.

  @e2e @audio @destructive @config-gated @P1 @OBS37
  Scenario: A classroom recording the coach already had analysed is not analysed again
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a LEADER account
    And a recording I sent earlier has already been analysed as an observation
    When I send that exact same recording file again
    Then the bot replies "This classroom recording has already been analyzed. Please submit a new recording."
    And no new FICO form or analysis arrives for it
    # bd-erpvf (HITL row 185) — transcription-processor, leader branch: the SHA-256
    # of the downloaded bytes is matched against this coach's own leader
    # observations (observer_user_id — a bound row's user_id is the teacher). A hit
    # closes the new row (cancelled, duplicate_of_session_id = prior) before the R2
    # upload and transcription. No time window. Unlike DC, no prior report is resent.

  @e2e @audio @i18n @destructive @config-gated @P2 @OBS38
  Scenario: The already-analysed reply is in the coach's own language, not the teacher's
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a LEADER account whose language is Urdu
    And a teacher whose language is English is bound to the observation
    And a recording I sent earlier has already been analysed as an observation
    When I send that exact same recording file again
    Then the bot replies "اس کلاس روم ریکارڈنگ کا تجزیہ پہلے ہی کیا جا چکا ہے۔ براہ کرم نئی ریکارڈنگ بھیجیں۔"
    # audio-hash-cache.js refuseDuplicateObservation — language is read for
    # observer_user_id, never the row's user_id.

  @e2e @audio @negative @destructive @config-gated @P2 @OBS39
  Scenario: A recording whose earlier observation was cancelled is analysed normally
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a LEADER account
    And I cancelled the observation for a recording I sent earlier
    When I send that exact same recording file again
    Then the bot replies that the audio was received and is being analysed
    And it does NOT say the recording has already been analysed
    # findPriorLeaderObservation excludes cancelled / abandoned / failed priors —
    # a recording that never produced an analysis must not be refused.

  @e2e @content-driven @flow @destructive @config-gated @P1 @OBS07
  Scenario: When analysis is ready the editable FICO form opens pre-filled
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a leader observation has finished analysis
    When the bot delivers the observer review
    Then it opens the FICO form PRE-FILLED (the model's draft ratings and evidence are populated — assert the form is pre-filled, not the specific scores/values)
    # observe-draft.service.js:115 onAnalysisReady — freezes v1
    # (autofill_analysis_data) ONCE, status awaiting_observer_review, arms
    # awaiting_form, sends the FICO Flow (OBSERVE_MEWAKA_FLOW_ID, flowToken
    # observerId:sessionId). buildScreenPrefill:87 binds s_/e_/i_ per domain screen.

  @e2e @content-driven @flow @destructive @config-gated @P1 @OBS98
  Scenario: Every Section B move on the form says why the grader rated it that way
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a leader observation has finished analysis with a measured Section B
    When the observer opens the FICO form's Section B screen
    Then each move's read-only line carries the grader's one-sentence reason under the prescribed move, whether the move was executed, partial or not done
    And the editable evidence box below it still holds the timestamped quote (or the reason alone when nothing was heard)
    And leaving the evidence box untouched and submitting does not count as an edit
    # observe-draft.service.js composeEditableFidelity — the reason (rationale) rides on the
    # mv_k TextBody line above the fid_e_k box; rescoreFidelityFromEdits compares the box
    # against the same prefill it served, so an untouched box is never an "edit".

  @e2e @flow @destructive @config-gated @P1 @OBS08
  Scenario: The observer edits ratings then submits the FICO form
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the FICO form is open with the draft pre-filled
    When I adjust a rating and an evidence note on a domain screen
    And I advance through every domain screen and submit
    Then the bot acknowledges the submission and offers "Debrief now" / "Debrief later" in ONE buttons message — the "saved" line first, then the debrief question
    # UPDATED 2026-10-01 (Meta bill cut, NO1 / N2-O03): these were a text and then the buttons
    # (422 a week each). observe-debrief.service.js acknowledgeFormSubmitted joins them when the body
    # fits 1,024 code points; if the buttons are refused, the "saved" line is still sent alone.
    # observe-mewaka-endpoint.js: data_exchange buffers r_/ev_/imp_ edits in Redis
    # (observe:edits:<sessionId>, 2h); LAST screen → applyObserverEdits
    # (observe-draft.service.js:164, merge → v2, computeScores, observer_edit_summary
    # v1→v2 diff, status observer_review_complete) → SUCCESS observe_action:'submitted'.
    # Ack: whatsapp-bot.js:1303-1326 → buildDebriefChoiceButtons (Now/Later).

  @e2e @wip @debrief @destructive @config-gated @P1 @OBS09
  Scenario: "Debrief now" delivers the 6-step debrief guide
    Given a submitted FICO observation offering the debrief choice
    When I tap "Debrief now"
    Then the bot sends a 6-step debrief guide and an instruction to record the debrief, as ONE message — the instruction is its last paragraph
    # UPDATED 2026-10-01 (Meta bill cut, NO1 / N2-O04): two texts before (455 a week each). The
    # guide is budgeted to 2,200 code points, so the pair fits 4,096; over it they stay two messages.
    And the guide contains NO numeric scores
    # observe-debrief.service.js:282 startDebrief → observe-debrief-guide.js 6 steps
    # (intent → evidence-praise → question+silence → ONE improvement → if-then
    # commitment → agree return), hard _redactScores, validateGuide, per-lang
    # buildFallbackGuide → static scaffold. Arms awaiting_debrief_audio.

  @e2e @content-driven @debrief @harm-gate @audio @destructive @config-gated @P1 @OBS10
  Scenario: A respectful debrief recording yields two wins and one improvement
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a debrief is armed (awaiting_debrief_audio) for an observation
    When I upload a respectful debrief recording (Document)
    Then the coach-the-coach feedback follows the "two wins + one try" STRUCTURE (exactly two wins, each with evidence, and one "try" — wording/quotes resolved live, not asserted verbatim)
    And the praise line arrives as the caption of the coach card, above the card's closing line — not as a separate message before it
    # UPDATED 2026-10-01 (Meta bill cut, NO1 / N2-O05): praise text + card image were two messages
    # (412 a week). A harmful debrief has no card and keeps its two texts; a card the render or
    # WhatsApp refuses falls back to the praise text + text card.
    And no numeric score is put on the officer
    # observe-debrief.service.js:402 startDebriefFromAudio (clears stale transcript
    # bd-56, queues observe_debrief, NOT queueTranscription) → :498
    # processDebriefRecording (worker) → observe-coach-feedback.js: respectful →
    # 2 wins (verbatim quote each) + 1 'try' targeting a rubric key judged FALSE
    # (no-resuggest, bd-2408). Card via observe-coach-card.js (Playwright PNG, niete brand).

  @e2e @destructive @config-gated @P1 @OBS11
  Scenario: The observer sends the finished report to the teacher
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given an observation with completed observer review and debrief
    When I tap "Send report" and pick the teacher from the roster
    Then a preview is shown and, on confirm, the NIETE-branded FICO report is delivered to the teacher
    And the preview and the teacher's copy are each ONE image whose caption carries the report caption and then the notes from the conversation
    And the "Send now" tap gets a 📨 reaction instead of a "Sending the report to the teacher now…" text, and the next message is the outcome
    And the 📨 still appears when several messages have just reached me (a reaction that is the only answer is never skipped for pacing)
    # ADDED 2026-10-02 (FX4, bd-w2daa.26): sendReaction(…, { soleAck: true }) waits for its pacing slot; only
    # a Meta refusal sends the "Sending the report…" text instead.
    # UPDATED 2026-10-01 (Meta bill cut, NO1 / N2-O06, N2-O07): report image + companion text were two
    # messages (preview and delivery alike); _sendPackage now captions the image with both (over 1,024
    # code points the companion stays its own text; nothing stored changes). The "sending now" text
    # (440 a week) preceded an outcome message that always follows; without the tap's message id, or
    # if the reaction is refused, the text is still sent.
    # observe-send.service.js: send_report → roster present → teacher-pick list
    # (observe_pickt_*) → preview job → awaiting_send_confirm → send_now →
    # processTeacherReport:544 generateHeroReport (brand heroBrandFor(fico)='niete',
    # teacher's market language) → R2 → deliver. FO sees exactly what the teacher gets (D33).

  @e2e @destructive @config-gated @P1 @OBS99
  Scenario: The send confirm names the teacher the report is going to
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given an observation with completed observer review and debrief
    When I tap "Send report" and the report preview arrives
    Then the confirm message right above the buttons names the recipient teacher and her number
    And when the account on that number has a school on file, the next line names the school
    And "Send now" sends it, "Someone else" takes me back to the teacher pick, and "Cancel" sends nothing
    # bd-zpyf0 (HITL row 190): fillConfirmBody in observe-send.service.js fills
    # send_confirm_body {name} ({phone}) from teacher_delivery; a nameless row shows
    # the number alone. Button ids observe_send_confirm_/other_/cancel_ unchanged.
    # Proven in bot/tests/observe/bd-zpyf0-confirm-names-recipient.test.js.
    # bd-r2uzg1.14 (ICT plan #13): {school_line} = send_confirm_school, filled from
    # users.school_name looked up by teacher_phone (observe-people schoolOfPhone);
    # none on file or a failed lookup leaves the line out. Name, number and school are
    # bidi-isolated for the Urdu RTL line. Proven in
    # bot/tests/observe/bd-r2uzg1-14-confirm-names-school.test.js.

  @e2e @content-driven @P2 @config-gated @OBS12
  Scenario: The FICO report to the teacher carries no score and no accusatory verdicts
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a completed observation is delivered to a teacher
    When the teacher opens the report
    Then it contains supportive notes (wording resolved live) and an optional commitment, with no numeric score (assert the no-score / supportive SHAPE, not the note text)
    # observe-teacher-report.js — teacher-facing companion notes: no score, no
    # accusatory verdicts, commitment null if not spoken. Teacher language via
    # resolveTeacherLang (teacher pref → coach → market fallback, clamped ur/en —
    # NEVER Swahili on NIETE, bd-2405).

  # ═══════════════════════════════ EDGE cases ══════════════════════════════════

  @e2e @wip @flow @edge @config-gated @P2 @OBS13
  Scenario: BACK on a FICO domain screen re-serves it without losing edits
    Given the FICO form is open past the first domain screen
    When I tap BACK
    Then the previous domain screen is re-served with my buffered edits intact
    # observe-mewaka-endpoint.js BACK re-serves; edits buffered in Redis
    # (observe:edits, 2h). Graceful loss → falls back to v1 values.

  @e2e @debrief @edge @config-gated @P2 @OBS14
  Scenario: A pending debrief is offered the next time the leader opens /observe
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a leader has a submitted observation whose debrief is still pending
    When I send "/observe"
    Then the visit Flow's menu offers "Complete debriefs" with the pending count, above "Schedule new observation"
    # Updated 2026-10-06: with the scheduling UI on (OBSERVE_SCHEDULING_UI, live in sandbox) an assigned coach's
    # /observe opens the visit Flow and its MENU carries the pending debriefs as a stage row (bd-2444, bd-tju8f;
    # observe-command.handler.js capture branch). The chat list it replaced (listPendingDebriefs →
    # observe_debrief_<id> rows) still serves a coach with no picker.

  @e2e @debrief @edge @config-gated @P3 @OBS15
  Scenario: Tapping "Debrief now" twice re-sends the same guide, no new analysis
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a debrief guide has already been sent for an observation
    When I tap "Debrief now" again
    Then the bot re-sends the stored guide without re-running the LLM
    And the guide and the recording instruction arrive as ONE message, as on the first tap
    # observe-debrief.service.js:282 startDebrief double-tap idempotency
    # (re-send stored guide, no new LLM call).

  @e2e @edge @config-gated @P3 @OBS16
  Scenario: A leader with no saved roster is asked for the teacher's name and number
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a leader is sending a report and has an empty teacher roster
    When the bot asks for the teacher's details
    And I reply with a name and a Pakistani phone number as free text
    Then the bot accepts it, previews the report, and asks me to confirm the send
    # observe-send.service.js ask-details path; parseTeacherDetails accepts TZ AND
    # PK numbers; roster stored in users.preferences.observe_teachers
    # (observe-roster.js, backfill-once, move-to-front, cap 25).

  @e2e @wip @edge @config-gated @P3 @OBS17
  Scenario: The teacher picker paginates when a school has many teachers
    Given a leader is on the SELECT_TEACHER screen for a large school
    Then teachers are shown 18 per page with a way to page through them
    # observe-visit-flow.handler.js SELECT_TEACHER pagination 18/page (bd-2431);
    # ordering via assignment/prioritise.js.

  @e2e @edge @destructive @config-gated @P2 @OBS18
  Scenario: A report send outside the 24h window goes via an approved template
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a completed observation whose teacher is outside the 24h WhatsApp window
    When the report is delivered
    Then it is sent as an approved UTILITY template, not a free-form message
    # observe-send.service.js processTeacherReport deliver: window-open → direct;
    # window-closed → UTILITY template (observe_report_* payload);
    # OBSERVE_REVIEW_MODE=operator reroutes to a review number first.

  @e2e @flow @scheduling @edge @config-gated @P3 @OBS19
  Scenario: A scheduled visit can be moved or cancelled from the WhatsApp Flow
    Given a LEADER account with one upcoming scheduled visit
    When I open the visit Flow and drill into "My schedule" → the scheduled visit
    Then the visit's action screen offers "Run the observation", "Change the date or time" and "Cancel this visit"
    # Was @known-issue "cannot be cancelled" (verified on PROD 2026-08-04: only "Start observation"). bd-88krt
    # added the VISIT_ACTION screen behind OBSERVE_OBS_ACTION (on in sandbox); driven on the mock lane 2026-10-06.
    # Moving and cancelling notify the teacher: OBS63.

  # ═════════════════════════════════ NEGATIVE ══════════════════════════════════

  @e2e @negative @config-gated @P1 @OBS20
  Scenario: /observe from a teacher account is denied (and the teacher is unaffected)
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a TEACHER account
    When I send "/observe"
    Then the bot does not open the observation product for me
    # observe-gate.js:64 !isSchoolLeader → action 'deny_role' → role_denied copy
    # (observe-command.handler.js). LEADER_ROLES excludes 'teacher'.

  @e2e @negative @config-gated @P2 @OBS21
  Scenario: /observe is inert when the observation Flow is not configured
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given OBSERVE_MEWAKA_FLOW_ID is unset on the runtime
    When any user sends "/observe"
    Then the trigger falls through and the bot handles the text as normal
    # observe-gate.js:62 — !OBSERVE_MEWAKA_FLOW_ID → {match:false}; dark-safe, a
    # PK teacher's normal behaviour is unchanged. This is the capability gate.

  @e2e @wip @negative @config-gated @P2 @OBS22
  Scenario: /observe before an account exists reports no account
    Given a WhatsApp number with no NIETE account
    When it sends "/observe" while OBSERVE_MEWAKA_FLOW_ID is set
    Then the bot replies that it could not find the account
    # observe-gate.js:63 !user → action 'deny_no_user' → no_account copy.

  @e2e @negative @harm-gate @destructive @config-gated @P1 @OBS23
  Scenario: A harmful debrief is gated — a concern, never praise, no card
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a debrief recording where the officer disparaged the teacher or gave the moves themselves
    When the coach-the-coach feedback is produced
    Then it returns a concern with no wins, no praise line, and no praise card
    # observe-coach-feedback.js isHarmfulDebrief: disparaged_teacher===true OR
    # moves_not_teacher===false → programmatic gate: wins MUST be empty, no
    # praise_line, concern required (never praise cruelty). Card → null → text.

  @e2e @wip @negative @flow @config-gated @P2 @OBS24
  Scenario: The FICO form refuses a session that is not the observer's own
    Given a FICO form token pointing at another leader's observation
    When it is submitted
    Then the endpoint refuses it
    # observe-mewaka-endpoint.js token load guards: invalid token / not found /
    # not leader_observation / not-owner all refuse (owner-scoped).

  @e2e @negative @audio @config-gated @P1 @OBS25
  Scenario: A leader's long audio with no active state never starts teacher coaching
    Given a LEADER account with no observe state armed
    When I upload a long classroom recording
    Then the bot replies "🎧 I received a long recording — but there's no observation waiting for you right now. If this was a lesson or debrief recording, type /observe first (and pick the right observation), then send it again." and does NOT open a teacher coaching session
    # Verified live on PROD (2026-08-04): 25 MB m4a uploaded as a coach with no armed
    # observation → the long_audio_no_state nudge (NOT a coaching-analysis confirm).
    # observe-audio-router.js routeLeaderAudio — INVARIANT (bd-2409 class): a leader's
    # long audio NEVER starts teacher coaching. routeLeaderAudio runs FIRST.

  @e2e @wip @negative @destructive @config-gated @P2 @OBS26
  Scenario: A capture whose DB write fails reports a capture failure, not "no account"
    Given a leader uploads a recording but the session row insert fails
    Then the bot reports that the capture failed
    # observe-capture.service.js startFromAudio DB failure → capture_failed
    # (bd-2136: must NOT surface as no_account).

  @e2e @negative @debrief @audio @config-gated @P3 @OBS27
  Scenario: A too-short debrief recording is refused and stays pending
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a debrief is armed for an observation
    When I upload a debrief recording shorter than the minimum
    Then the bot asks me to record a bit more and the debrief stays pending
    # observe-debrief.service.js processDebriefRecording — transcript < MIN →
    # re-arm awaiting_debrief_audio + debrief_too_short (stays pending).

  @e2e @debrief @audio @destructive @config-gated @P1 @OBS40
  Scenario: A debrief recording the coach was already coached on is not analysed again
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a debrief recording I sent for one observation has already been analysed
    And a debrief is armed for a different observation
    When I send that exact same debrief recording file
    Then the bot replies "This debrief recording has already been analyzed."
    And no new debrief feedback arrives
    And the debrief for this observation stays pending, ready for the right recording
    # bd-zq0ea (HITL row 185) — processDebriefRecording hashes the downloaded bytes
    # before transcription and matches this coach's analysed debriefs
    # (observer_debrief.audio_hash + feedback present), any observation, no time
    # window. The row keeps debrief_status 'pending', audio_id is cleared so the
    # retry sweep never re-queues it, and awaiting_debrief_audio is re-armed.

  @e2e @debrief @audio @i18n @destructive @config-gated @P2 @OBS41
  Scenario: The debrief already-analysed reply is in the coach's own language
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a LEADER account whose language is Urdu
    And a debrief recording I sent for one observation has already been analysed
    And a debrief is armed for a different observation
    When I send that exact same debrief recording file
    Then the bot replies "اس ڈی بریف ریکارڈنگ کا تجزیہ پہلے ہی کیا جا چکا ہے۔"

  @e2e @debrief @audio @negative @destructive @config-gated @P2 @OBS42
  Scenario: A debrief recording that was never coached is analysed normally when re-sent
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a debrief recording I sent earlier was too short to be coached
    And a debrief is armed for an observation
    When I send that exact same debrief recording file
    Then it does NOT say the recording has already been analysed
    # A prior only counts once observer_debrief.feedback exists — a too-short or
    # failed debrief never produced an analysis and must not block the coach.

  @e2e @negative @destructive @config-gated @P1 @OBS28
  Scenario: A failed report send is surfaced to the coach with a retry
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given a completed observation whose delivery to the teacher fails
    Then the bot tells the coach the send failed and offers a one-tap retry
    # observe-send.service.js _handleDeliverFailure (bd-2411): status send_failed,
    # tell the coach, one-tap retry via /observe. No silent drop.

  @e2e @negative @destructive @config-gated @P1 @OBS65
  Scenario: A report whose written feedback cannot be generated is held, and the coach is offered Regenerate
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given a completed observation whose report feedback fails to generate twice
    When I tap "Send report"
    Then no report image is sent to me or to the teacher
    And I get one message naming the teacher, saying the report could not be prepared, with a "Regenerate report" button
    # ADDED 2026-10-08 (bd-trksw9): prod 7 Oct, session 90073b76 — the narrative call hit 65,536
    # output tokens of invalid JSON and the preview went out with an empty strength, horizon and
    # moments. narrative.service.js now retries once; on a second failure generateHeroReport
    # ({requireNarrative:true}) throws NARRATIVE_UNAVAILABLE and observe-send.service.js
    # _handlePreviewUnavailable records send_failed / narrative_unavailable and sends
    # send_preview_failed_fo + button observe_send_retry_<sessionId>.

  @e2e @destructive @config-gated @P1 @OBS66
  Scenario: Tapping "Regenerate report" rebuilds the same observation's report preview
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the coach was offered "Regenerate report" for an observation
    When I tap "Regenerate report"
    Then I am told the report is being prepared for the same teacher
    And the report preview arrives with its scores unchanged and the strength and next step filled in
    # handleSendRetry (bd-trksw9): owner only; re-queues phase 'preview' with a retryNonce so the
    # 1h Redis / FIFO dedupe does not swallow it; the stored analysis is reused, nothing is re-scored.
    # A tap after the report was sent answers send_already_sent and queues nothing.

  @e2e @negative @config-gated @P1 @OBS29
  Scenario: A cancelled observation stays cancelled whichever old button is tapped
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I cancelled an observation after its recording was accepted
    And the photo "Yes", "Continue", "Get Report Now" and lesson-plan buttons from before the cancel are still in my chat
    When I tap any of them
    Then the bot tells me the session was cancelled and the recording is saved
    And the observation is not advanced, not re-opened and no report is queued
    # session-terminal.js (bd-87p7s → bd-n9832): the incident was photo_yes_ reviving a
    # cancelled observation that its sibling "No" had refused. Six paths now share one
    # guard; a status read precedes every write and the write itself excludes
    # cancelled/abandoned. Copy: ux-strings coachingSessionCancelled.

  @e2e @negative @config-gated @P1 @OBS30
  Scenario: Reopening a cancelled observation's form names the real reason, once
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given I cancelled an observation whose FICO form had already been sent to me
    When I open that form from the old message
    Then the Flow does not save anything
    And my chat receives "This observation was cancelled, so the form can no longer be submitted." in my language
    And opening it again within a few minutes does not repeat the sentence
    # observe-mewaka-endpoint.js (bd-rw4so): the refusal is now logged
    # ("observe-form: endpoint refused — the observation is over") and the catalogue sentence
    # observeStrings(lang).flow_terminal_refused is sent to the chat, send-once via a 300 s
    # Redis key. The Flow itself still shows Meta's generic "Something went wrong" until the
    # Flow JSON gains a terminal REFUSED screen and is re-published (scheduled on bd-rw4so).

  @e2e @wip @known-fail @config-gated @P2 @OBS31
  Scenario: The FICO report total reflects the real 148-point maximum
    Given a completed FICO observation (37 indicators, scale 1–4, max 148)
    When the report is rendered
    Then the reported maximum is 148, not the stale 104
    # ⚠ LIVE BUG: framework scores out of 148 but
    # report-transformers/fico-report-transformer.js:30,107 hardcodes 104 (stale
    # V2; header comment still says "26 indicators/104"). Expected to FAIL until fixed.

  # ══════ MENU ENTRY + the principal who also teaches (row 122, 2026-09-15) ══════
  # /observe gained a second door: the "Observe a Teacher" row on /menu, shown to
  # the roles that may observe. The row DELEGATES to handleObserveCommand(user,
  # from, '/observe') and changes nothing about the flow — onboarding, pending
  # debriefs, the visit picker and add/remove-school behave for a principal
  # exactly as they do for a coach.
  #
  # The other half is the bug the row exposed. observe-audio-router decided what
  # a leader's audio meant from role + duration + observe state ALONE, so a
  # principal who asked for HER OWN lesson to be coached had that request taken
  # from DC and turned into "Whose observation is this?" — her recording parked,
  # never analysed (row 122, Asifa Ayub, 14 Sep 2026; 544 users on the role
  # family; zero leader self-DC sessions in production since 2026-08-24).

  @e2e @observe @menu @config-gated @P1 @OBS32
  Scenario: The Observe a Teacher menu row opens the same /observe entry
    Given the NIETE bot chat is open
    And my role is "coach"
    When I send "/menu"
    And I open the "View Features" list
    And I tap the "Observe a Teacher" row
    Then I get the same entry I would get from sending "/observe"
    # Delegation, not a second implementation — menu.service.js case 'menu_observe'.

  @e2e @observe @coaching @config-gated @P1 @OBS33
  Scenario: A principal's OWN lesson recording reaches Digital Coach, not the binding list
    Given the NIETE bot chat is open
    And my role is "principal"
    And I have not started an observation
    When I tap "Classroom Coaching" on /menu
    And the bot asks me to send my classroom recording
    And I send a classroom recording longer than 15 minutes
    Then the bot does NOT ask "Whose observation is this?"
    And the recording is analysed as MY OWN lesson
    # Row 122. observe-audio-router now honours the declared DC intent
    # (conversation_state flow='coaching', step='AWAITING_CLASSROOM_AUDIO'),
    # in a branch placed after the armed-state checks and before park().

  @e2e @observe @config-gated @P1 @OBS34
  Scenario: A principal who HAS started an observation still captures it as an observation
    Given the NIETE bot chat is open
    And my role is "principal"
    And I have started an observation via "/observe" and picked a teacher
    When I send a classroom recording longer than 15 minutes
    Then it is captured as an OBSERVATION of that teacher, not as my own lesson
    # An armed observation is the more specific declaration and wins over a
    # stale DC intent — the two armed-state branches return above the new one.

  @e2e @observe @config-gated @P2 @OBS35
  Scenario: A leader recording with nothing declared is still asked whose it is
    Given the NIETE bot chat is open
    And my role is "coach"
    And I have not started an observation
    When I send a classroom recording longer than 15 minutes
    Then the bot asks "Whose observation is this?"
    # bd-tju8f's invariant, unchanged: an UNDECLARED school-leader classroom
    # recording never starts teacher coaching. This is the scenario that must
    # keep passing — it is what row 122's fix was carefully placed NOT to break.

  @e2e @observe @edge @config-gated @P3 @OBS36
  Scenario: A coach never reaches her own Digital Coach, even after tapping an old DC row
    Given the NIETE bot chat is open
    And my role is "coach"
    And I tapped a "Classroom Coaching" row from older scrollback and was refused
    When I send a classroom recording longer than 15 minutes
    Then the bot asks "Whose observation is this?"
    # canSelfCoach is false for a coach, so a DC intent can never be declared by
    # one — the refusal above does not write the state, and the router would
    # ignore it if it somehow existed.

  @e2e @observe @coaching @config-gated @P2 @OBS100
  Scenario: A principal's second recording after their own lesson was coached is asked whose it is
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my role is "principal"
    And I tapped "Classroom Coaching" on /menu and my first classroom recording started my own coaching
    When I send a second classroom recording longer than 15 minutes the same morning
    Then the bot asks "Whose observation is this?"
    And "My own lesson" is one of the choices
    # The recording now ends the Classroom Coaching wait (coaching-session initiateSession clears the
    # teacher's coaching state), so a later recording is no longer read as the same declared intent.
    # Before, the six-hour wait outlived the first recording and routed every later one to self-coaching.

  @e2e @observe @coaching @config-gated @P3 @OBS101
  Scenario: With COACHING_RECORDING_ENDS_WAIT off a principal's second recording goes straight to their own coaching again
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given COACHING_RECORDING_ENDS_WAIT is "off" on the bot service
    And my role is "principal"
    And I tapped "Classroom Coaching" on /menu and my first classroom recording started my own coaching
    When I send a second classroom recording longer than 15 minutes the same morning
    Then the bot does NOT ask "Whose observation is this?"
    And the recording is analysed as MY OWN lesson
    # The behaviour before the recording ended the wait: the six-hour Classroom Coaching intent
    # still stands, so observe-audio-router routes the second recording to self-coaching.
  @e2e @observe @i18n @wip @draft @P2 @OBS102
  Scenario: In Urdu, the observe messages never guess the coach's or the teacher's gender
    Given the NIETE bot chat is open as a coach whose language is Urdu
    When I register as a school leader, start an observation of a named teacher, and reach the debrief and send steps
    Then no message addresses me with a masculine or a feminine verb form (never «رجسٹر ہو گئے», «مشاہدہ کر رہے ہیں», «بات کریں گے», «خود دیکھیں گے»)
    And no message describes the teacher with one (never «استاد … دیکھیں گے» or «استاد … بھروسہ کرتے ہیں»)
    And the debrief guide and the coaching card I receive describe the teacher without «استاد چاہتے ہیں» or «استاد چاہتی ہیں»
    # observe-strings (ur): leader_registered_welcome, the visit-capture prompt, debrief_choice_body,
    # debrief_record_instruction, send_choice_body, onboard_why — rewritten to a noun agreement, a passive or a
    # subjunctive. The debrief-guide and coach-feedback prompts carried "refer to the teacher with the respectful
    # plural (استاد چاہتے ہیں)"; they now carry URDU_THIRD_PERSON_RULE (config/gender-neutral-address.js), and the
    # HOTS analysis prompt the same rule in Urdu. The model output is content-driven: assert no gendered form, never
    # a fixed sentence. Proven in tests/language/urdu-gender-neutral-copy.test.js and
    # bot/tests/observe/third-person-teacher.test.js. @wip.

  @e2e @observe @P1 @OBS103
  Scenario: Picking the teacher's lesson plan from the list asks me to confirm before it is used
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open as a coach
    And an observation I started is waiting at the lesson-plan step with the teacher's recent lesson plans listed
    When I tap one of the recent lesson plans in the list
    Then the bot replies "You have selected <the plan I tapped>. Do you want to proceed?"
    And the reply shows that plan's grade, chapter and pages line under its name
    And it offers exactly two buttons, "Yes" and "Change lesson plan"
    And no "Lesson plan linked" message has arrived yet
    When I tap "Yes"
    Then the bot says the lesson plan is linked
    And the analysis continues with that plan
    # ICT feedback sheet, HITL row 189 (bd-2c1gj): one slip in the list used to link the wrong plan and queue
    # the analysis at once. lp-list-selection.handler.js: on a leader_observation lp_select_ sends
    # lessonPlan_confirm_prompt with lpconfirm_yes_{asset}_{session} / lpconfirm_no_{session}; the Yes tap
    # re-enters the unchanged link path. Unit: tests/coaching/bd-2c1gj-lp-select-confirm.test.js. @wip.

  @e2e @observe @P1 @OBS104
  Scenario: Changing the lesson plan links nothing and returns to the lesson-plan list
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open as a coach
    And I tapped a recent lesson plan on an observation and was asked to confirm it
    When I tap "Change lesson plan"
    Then the bot sends the recent lesson-plan list again
    And no lesson plan has been linked to the observation
    And tapping a different plan asks me to confirm that one by name
    # resendLpList (lp-step.service.js) re-sends the menu and writes nothing, so a late "Change lesson plan"
    # cannot walk an already-analysed observation back to awaiting_lesson_plan.

  @e2e @observe @wip @draft @negative @P2 @obsolete
  Scenario: A teacher picking her own lesson plan is not asked to confirm
    Given the NIETE bot chat is open as a teacher
    And my own Classroom Coaching session is waiting at the lesson-plan step with my recent lesson plans listed
    When I tap one of my recent lesson plans in the list
    Then the bot says the lesson plan is linked straight away
    And no "Do you want to proceed?" confirmation is sent
    # The confirmation is for a coach choosing on someone else's behalf; self-serve keeps the one-tap pick.
    # OBSOLETE 2026-09-30 (bd-2c1gj): the operator widened the confirmation to the teacher's own Digital Coach
    # flow — the same list, the same slip. Replaced by coaching.feature "Picking my lesson plan from the list
    # asks me to confirm before it is used".

  # ═══════════════════ /observe2 — the FICO ICT field-form pilot ═══════════════════
  # /observe2 lets a coach fill a live form DURING the lesson (Part 1, Part 2, then the seal),
  # send the recording afterwards, and check the moments found in it before a brief comes back.
  # GATING (observe2/gate.js, FEATURE_GATES.observe2): OBSERVE2_FIELD_FORM_FLOW_ID,
  # OBSERVE2_CHECK_FLOW_ID and OBSERVE_VISIT_FLOW_ID must all be set, and the user must be in the
  # leader family; otherwise "/observe2" falls through like any text. Sandbox only for the pilot.
  # Copy: bot/shared/services/observe/observe2/strings.js. All @wip @draft until driven on sandbox.

  @e2e @flow @config-gated @P1 @OBS105
  Scenario: A coach's /observe2 opens the visit planner
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a LEADER account on sandbox
    When I send "/observe2"
    Then the bot responds with "Let's plan the /observe2 visit. Pick a school, then a teacher." and a "Plan my visit" CTA
    # observe2/start.js handleObserve2Command: the /observe visit Flow, token <userId>:observe2-visit.

  @e2e @flow @config-gated @P1 @OBS106
  Scenario: A visit scheduled from /observe2 points back to /observe2
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I opened the visit planner from /observe2
    When I schedule a visit and finish
    Then the bot confirms the visit and says to tap /observe2 to see my schedule

  @e2e @flow @config-gated @P1 @OBS107
  Scenario: After Start, the coach chooses the period length
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I opened the visit planner from /observe2 and picked a school and a teacher
    When I tap "Start observation" in the brief
    Then the bot asks "How long is this period?" naming the teacher
    And it offers a "Pick a period" list of exactly four rows: "25 minutes", "30 minutes", "35 minutes", "40 minutes"
    And no "record it and send me the audio" message is sent
    # flow-response.handler handleObserveVisitFlow: the observe2 marker → Observe2Start.afterStart
    # (record created in observation_field_forms; the teacher is bound exactly as for /observe).
    # A list, not buttons, since 25 joined (FICO pilot sheet R18, 14 Oct): WhatsApp allows three buttons.

  @e2e @flow @config-gated @P1 @OBS108
  Scenario: A Friday period of 25 minutes runs the form to minute 25
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I was asked how long the period is
    When I choose "25 minutes" from the list
    Then the bot sends a message starting "Before the lesson starts:" with an "Open the form" CTA
    And it says to carry on with Part 2 until minute 25
    # The ICT lead, 14 Oct: "classes on Fridays are conducted for 25 minutes". The list row arrives as a
    # list_reply with the same obs2_period:<form>:<minutes> id the buttons used; both branches route it.

  @e2e @flow @config-gated @P2 @OBS109
  Scenario: A period button sent before the list still opens the form
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given an older "How long is this period?" message with the three period buttons is in my chat
    When I tap "30 minutes" on it
    Then the bot sends the live form for a 30-minute period

  @e2e @flow @config-gated @P1 @OBS110
  Scenario: The period button sends the live form with the steps before the lesson
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given I was asked how long the period is
    When I tap "40 minutes"
    Then the bot sends a message starting "Before the lesson starts:" with an "Open the form" CTA
    And it tells me to start my phone's voice recorder app, not WhatsApp
    And it says why: the recorder app keeps recording while I take photos, and a WhatsApp voice note stops when the camera opens
    And it says Part 1 is up to and including guided practice, to save it when the children start independent practice, and to carry on with Part 2 until minute 40
    And it says to take photos with the phone's camera as I go and add them in the form with "Upload saved photos"
    And its last step says to send the recording here as a Document (📎 → Document), not as audio
    # Pilot sheet R2 (12 Oct): shared to WhatsApp as audio, a recorder-app lesson is refused on the
    # phone at 16 MB and never reaches the bot. A document can be up to 100 MB.

  @e2e @flow @config-gated @negative @P1 @OBS111
  Scenario: Part 1 refuses a number that cannot be right
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given the live form is open on Part 1
    When I type 32 children present and 40 children who spoke, and tap "Part 1 done"
    Then the form stays on Part 1 with "Can't be more than the 32 children present." under "Children who spoke"
    And nothing is saved

  @e2e @flow @config-gated @P1 @OBS112
  Scenario: A form reopened after Part 1 continues with Part 2
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given I saved Part 1 of the live form and closed it
    When I tap "Open the form" again
    Then the form opens on Part 2
    # WhatsApp restores a form reopened shortly after from the phone (no request reaches the bot; seen on
    # the sandbox E2E, 30 Sep). A form WhatsApp starts afresh opens on "Part 1 is saved" with "Carry on
    # with Part 2: independent practice and the wrap-up, to minute 40." and "Continue" opens Part 2.

  @e2e @flow @config-gated @P1 @OBS113
  Scenario: Part 1 is up to and including guided practice, and Part 2 is independent practice and the wrap-up
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given the live form is open on Part 1
    Then it says "Up to and including guided practice. When the children start independent practice, tap "Part 1 done""
    When I fill Part 1 and tap "Part 1 done"
    Then Part 2 is headed "Part 2: independent practice"
    And it says "Independent practice and the wrap-up"
    And it asks "Did each child have a task?" with "Every child had a task", "Only some children" and "No work on their own"
    And it does not ask who the teacher asked, about group work, or who used materials
    # FICO pilot sheet R4 (a coach) and R10 (the ICT lead), 14 Oct: both parts asked about group practice; the
    # 5-step plan is warm-up, explanation, guided practice, independent practice, wrap-up. Form version 5.

  @e2e @flow @config-gated @P1 @OBS114
  Scenario: With work of their own, Part 2 asks what the teacher did and what children did when stuck
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given the live form is open on Part 2
    When I choose "Every child had a task"
    Then it asks "While they worked, the teacher" with "Went round the room", "Looked at their work", "Asked children one by one", "Helped those who were stuck", "Re-explained a common mistake", "Gave more to early finishers" and "Stayed at the front"
    And it asks "When the work got hard" with "No one tried", "Tried only when sure", "2+ tried while unsure", "Tried unasked, kept going" and "Nobody got stuck"
    When I leave both unanswered and tap "Part 2 done"
    Then the form stays on Part 2 and asks for both
    When I choose "No work on their own" instead
    Then neither is asked, and "Part 2 done" saves the part
    # rules.js: "When the work got hard" is D4's level (the titles are PLAIN.D4); "Helped those who were
    # stuck" makes C2 at least 2. Both are named on the check's "because" lines and in the record.
    # "Asked children one by one" and "Re-explained a common mistake" since form version 6 (pilot sheet R4's
    # comment, round 7).

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS115
  Scenario: The teacher's checking moves during independent practice reach the levels they evidence
    Given the live form is open on Part 2
    When I choose "Every child had a task"
    And I tick "Asked children one by one" and "Re-explained a common mistake" under "While they worked, the teacher"
    And I finish Part 2, seal the form and send the recording
    And I open the "Check the moments" form and tap through to the levels
    Then "When an answer was wrong" is pre-set to "Marked wrong, little reason" at the least
    And its line names both moves: asked children one by one whether they understood or needed help, and re-explained a common mistake to the whole class
    And "Who got to answer" keeps the level from Part 1, and its line names asking children one by one
    # Pilot sheet R4's comment (round 7): the check for understanding and re-teaching a misconception during
    # independent practice. rules.js: re-explaining is a response to wrong answers (C2 level 2: "… or
    # re-explains"), so C2 is at least 2 and never more from it alone; asking each child is named on C2 and
    # C3 and sets no level. F1 and D5 are untouched; the 17 descriptors and the section sums are unchanged.

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS116
  Scenario: Part 1 asks what materials were used, and they are named, not scored
    Given the live form is open on Part 1
    When I choose "The children used them" under "Who used books or materials?"
    Then it asks "What was used?" with "Textbook or board", "Charts or pictures", "Objects or manipulatives" and "Materials the teacher made"
    When I tick "Charts or pictures" and "Materials the teacher made", fill the rest, seal and reach the levels in the check
    Then "Books and materials" is pre-filled with "Children used them", saying "Used: charts or pictures; materials the teacher made"
    # FICO pilot sheet R17 (the ICT lead, 14 Oct): a textbook-only lesson and one with the teacher's own aids
    # scored alike. C8's level is still who used them (its descriptors are the rubric owner's); the kinds
    # are named on the check, in the record (the teacher's portal) and in the brief.

  @e2e @flow @config-gated @wip @draft @P1 @OBS117
  Scenario: Part 2 asks what the children's work showed: repeating, or reasoning
    Given the live form is open on Part 2
    Then it asks "What children's work showed" with "Repeated or copied it", "Explained why or how", "Solved a new problem", "Asked a question about it" and "Their own example or link"
    When I tick nothing there and tap "Part 2 done"
    Then the form stays on Part 2 with "Tick what you saw, or "Repeated or copied it"." under it
    # FICO pilot sheet R16 (the ICT lead, 14 Oct): critical thinking was not explicit. No new scored indicator:
    # the ticks count toward D1 (reasoning) and D5 (own questions) as a confirmed moment does, and are
    # named on F3 and F4, which the coach picks.

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS118
  Scenario: The check and the brief group the thinking indicators as "Thinking"
    Given I ticked "Explained why or how" and "Asked a question about it" in Part 2 and sealed the record
    When I reach the levels in the check
    Then "Thinking: The teacher's questions", "Thinking: Children's reasoning", "Thinking: Trying when unsure", "Thinking: Children's own questions", "Thinking: Explaining why" and "Thinking: Links to real life" head their rows
    And "Children's own questions" is pre-filled with "A question about the content", saying I saw a child ask one
    When I submit the check
    Then the brief has a "Children's thinking:" block with what I saw, what the teacher did and what the children did

  @e2e @flow @config-gated @wip @draft @P2 @OBS119 @obsolete
  Scenario: A form opened before the parts changed keeps its own Part 2
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I opened the live form before form version 5 was published, and saved Part 1
    When I fill Part 2's older questions and tap "Part 2 done"
    Then the part is saved and the lesson plan screen opens
    # observe2-form-endpoint.js: a part posted with no fv keeps the older fields (FIELDS_V4) and checks.

  @e2e @flow @config-gated @wip @draft @P1 @OBS120
  Scenario: A reopened form shows the notes I typed
    Given I typed "8 min: board wiped" in Part 1's "Anything else", saved Part 1 and closed the form
    When WhatsApp starts the form afresh and it opens on "Part 1 is saved"
    Then the screen lists "Your notes, kept with the record:" with "Part 1: 8 min: board wiped"
    # Pilot sheet R13 (Riffat, 14 Oct): typed evidence "disappears after the form is saved". A reopened
    # form cannot go back to Part 1, so CONTINUE lists the notes by part (every form, old Flow or new).

  @e2e @flow @config-gated @P1 @OBS121
  Scenario: Going back to Part 1 does not empty Part 2
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given I saved Part 1 and Part 2 of the live form, with a note in Part 2's "Anything else"
    When I go back to Part 1 and tap "Part 1 done" again
    Then Part 2 opens with my choices, my ticks and my note already in it
    And I type the two counts again
    # Prod 6-15 Oct: 13 forms re-sent Part 1 and got an empty Part 2 each time; one filled Part 2 twice.
    # PART_TWO's init-values come from the saved answers, only for a form opened on the Flow that carries
    # the `prefill` marker; a form opened before it keeps today's screens. "Did each child have a task?",
    # "What children's work showed", the switch and "Anything else" come back. The counts do not: Meta
    # takes a number there and has no empty number (null fails, '' is a string, 0 is a wrong count); it
    # refused the string counts on 15 Oct. What sits inside an If ("While they worked, the teacher",
    # "When the work got hard", "How did the switch go?") is not pre-filled (it stays saved).

  @e2e @flow @config-gated @wip @draft @P1 @OBS122 @obsolete
  Scenario: After Part 2 the coach picks the lesson plan from the teacher's own plans
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I saved Part 2 of the live form
    Then the form shows "The lesson plan" with "Was there a lesson plan?"
    When I choose "Followed a lesson plan"
    Then a "Which plan?" list shows the teacher's plans from the app and WhatsApp, newest first, named as in the /observe plan list, and "Upload new" last
    And the screen says these are the teacher's plans from the app and WhatsApp, so there's no need to ask for the file
    When I tap "Next" without picking a plan
    Then the form stays with 'Pick the plan, or "Upload new".' at the bottom
    When I pick a plan and tap "Next"
    Then "Before you seal" names the plan I picked and says "To change it, go back."
    # Decided on the 2 Oct go-live call: the plan is picked inside the form, before the seal, and can be
    # changed until then. observe2-form-endpoint.js LESSON_PLAN; recent-fidelity-lps.service.js; the row
    # names come from lp-selection-format.js, as in /observe's list.

  @e2e @flow @config-gated @wip @draft @P1 @OBS123 @obsolete
  Scenario: A plan the teacher read in the app yesterday is in "Which plan?"
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given the teacher I am observing opened a lesson plan in the teacher app yesterday, and was never sent it on WhatsApp
    And I saved Part 2 of the live form
    When I choose "Followed a lesson plan"
    Then that plan is the first row of "Which plan?", named by its topic, with its grade, subject, chapter, day and "yesterday"
    When I pick it and tap "Next"
    Then "Before you seal" names that plan
    # Pilot sheet R6/R7 (13-14 Oct): the list read WhatsApp deliveries only, and since 12 Oct teachers read
    # their plans in the app, so the plan made the day before was missing. Fixed by 6bd482fa8 / 1212cf26f;
    # pinned at the form by tests/observe2/plan-list-app-plans.test.js (bd-eal7zn.2). The teacher is chosen
    # in the visit planner before the form, so the list is that teacher's own.

  @e2e @flow @config-gated @P1 @OBS124
  Scenario Outline: A plan the bot didn't give the teacher is added in the form as photos, a file, or typed text
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given I saved Part 2 of the live form
    When I choose "Followed a lesson plan", pick "Upload new" and choose "<how>" for "How will you add it?"
    And I tap "Next"
    Then the form shows "<screen heading>"
    When I add <what> and tap "Next"
    Then "Before you seal" says "<seal line>" and "To change it, go back."
    Examples:
      | how                      | screen heading            | what                         | seal line                   |
      | Photos of the paper plan | Photos of the lesson plan | two photos, one per page     | 2 photos of the plan        |
      | A PDF or Word file       | The lesson plan file      | a PDF of the plan            | the file you added          |
      | Type it                  | Type the lesson plan      | the plan's steps, typed      | the plan you typed          |
    # Asked by the operator on 2 Oct: the same ways in as /observe (photo, PDF or Word, typed). Photos and
    # files are stored after the reply; typed text under 40 characters is refused (the extractor's floor).

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS125 @obsolete
  Scenario: An added plan is read and its steps checked after the recording, as /observe does
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I added the lesson plan as photos before sealing, and sent the recording
    When the "Check the moments" form opens and I tap "Next" on the last moments screen
    Then the form shows "Did the lesson follow the plan?" with the steps read from the photos, each already rated
    # observe2/added-plan.js reads the files with the extraction worker /observe uses (text layer, Word,
    # vision read), applies the same "is this a lesson plan?" check, then the orchestrator's uploaded-plan
    # path grades it. The pages of several photos are read in order as one plan.

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS126 @obsolete
  Scenario: A PDF of the teacher's own Rumi plan is graded from that plan's own steps
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given the teacher's Urdu lesson plan PDF from Rumi is on my phone
    And I added it with "Upload new" and "A PDF or Word file" before sealing, and sent the recording
    When the "Check the moments" form opens and I tap "Next" on the last moments screen
    Then the form shows "Did the lesson follow the plan?" with that plan's own steps, each already rated
    And the brief gives how many of the plan's steps were done
    # Pilot sheet R6/R7 (13-14 Oct): an Urdu Rumi PDF's text layer reads as broken glyphs, so the "is this a
    # lesson plan?" check said no and the plan was never graded. The file's bytes name the plan
    # (niete_lp_assets.content_hash), so it is linked and graded like a pick, never read
    # (observe2/added-plan.js matchRumiPlan; bd-eal7zn.2).

  @e2e @flow @config-gated @wip @draft @P2 @OBS127 @obsolete
  Scenario Outline: An added plan that can't be read, or has no lesson steps, is named as such, with what to do next
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given <what happened>
    When I submit the check
    Then there is no "Did the lesson follow the plan?" screen
    And the brief says "<brief line>"
    And the brief says "Next time, pick the teacher's plan from the list in the form, or add a clear photo of each page."
    And the debrief form's lesson plan section says "<debrief line>", never "No lesson plan was provided"
    Examples:
      | what happened                                  | brief line                                                 | debrief line                                             |
      | the photos I added could not be read           | the file or photos you added couldn't be read              | A lesson plan was added, but its file or photos could not be read |
      | the file I added has no lesson steps in it     | no lesson steps were found in what you added               | A file was added as the lesson plan, but no lesson steps were found in it |
    # Pilot sheet R6/R7: coaches were told "didn't read as a lesson plan" (brief) and "No lesson plan was
    # provided" (debrief form, OBSERVE_FICO_FLOW_HAS_FIDELITY=editable). Both named the wrong state
    # (Rule 24d). observe2/brief.js plan_not_checked; observe-draft.service.js fidelityFallbackCopy.

  @e2e @flow @config-gated @P2 @OBS128
  Scenario: No lesson plan goes on to the photos, then the seal
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given I saved Part 2 of the live form
    When I choose "No plan for this lesson" and tap "Next"
    Then the form asks "How will you add photos?"
    When I choose "No photos" and tap "Next"
    Then "Before you seal" says there was no lesson plan for this lesson, and no photos

  @e2e @flow @config-gated @wip @draft @P1 @OBS129 @obsolete
  Scenario Outline: Classroom photos are taken now, or uploaded from the ones already on the phone
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I reached "How will you add photos?" in the live form
    Then the screen says the voice recorder app keeps recording when the camera opens, but a WhatsApp voice note pauses
    When I choose "<how>" and tap "Next"
    Then the form opens "<screen>"
    When I add 3 photos and tap "Next"
    Then "Before you seal" says "3 photos added"
    # 4 Oct (Riffat): coaches take photos at several moments of the lesson. A photo picker shows the
    # gallery only on a phone (WhatsApp Web and Desktop show "Take photo" alone and open nothing), so
    # saved photos go through a file picker (JPG or PNG), which opens a chooser on every client.
    # Stored before the seal as observe2/<record>/photo-N.jpg, up to ten. observe2-form-endpoint.js PHOTOS.
    # Pilot sheet R12 (14 Oct): about two in three /observe2 recordings are WhatsApp voice notes, which
    # stop when the camera opens; the photo step and the before-the-lesson steps now say so.

    Examples:
      | how                 | screen              |
      | Take photos now     | Take the photos     |
      | Upload saved photos | Upload saved photos |

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS130 @obsolete
  Scenario: Sealing locks the record and the chat says what to do with the recording
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I filled Part 1 and Part 2 of the live form
    When I pick what to work on first, tick the seal box and tap "Seal and send"
    Then the form shows "Sealed at" and the time
    And the bot says the record is sealed and to stop the recorder, then send the recording here as a Document
    And it gives the steps: 📎 → Document → the recording → Send, and on iPhone save it to Files first
    And it says why not as audio: WhatsApp refuses audio over 16 MB, and a document can be up to 100 MB
    And it never says to share the recording from the recorder app to WhatsApp
    And the sealed screen says to send the recording in the chat, as a document
    And tapping "Seal and send" again changes nothing
    # observe2-form-endpoint.js: seal is a compare-and-set; the database trigger refuses any later
    # change to what was sealed. The photos were added on the step before (2 Oct: up to ten, no cap of
    # three for coaches).

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS131 @obsolete
  Scenario: The coach picks one thing to work on first, up to two more, and can pick the plan's steps
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I filled Part 1 and Part 2 of the live form
    When I choose "Following the plan's steps" under "Work on first"
    And I choose "Real group work" under "Also work on" and leave "And also" as it is
    And I tick the seal box and tap "Seal and send"
    Then the form shows "Sealed at" and the time
    # FICO pilot sheet R14 (the ICT lead, 14 Oct): one pick only, and "Follow the Lesson Plan Structure" was
    # missing. One "Work on first" still drives the brief, the record and the teacher's report;
    # "Also work on" and "And also" are optional and include "Nothing else". The plan's steps are
    # Section B, not a C, D or F indicator (observe2/fico17.js PLAN_FOCUS).

  @e2e @flow @config-gated @negative @P2 @OBS132
  Scenario: The same thing cannot be picked twice
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given the live form is open on "Before you seal"
    When I choose "Real group work" under both "Work on first" and "Also work on", tick the seal box and tap "Seal and send"
    Then the form stays on "Before you seal" with "That is already your first pick. Choose another, or "Nothing else"." at the bottom
    And nothing is sealed

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS133 @obsolete
  Scenario: The check keeps all three picks, and the brief and the report follow the first
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I sealed with "Following the plan's steps" first and "Real group work" under "Also work on"
    And the "Check the moments" form is open
    When I tap through to "Work on first"
    Then "Work on first" shows "Following the plan's steps", "Also work on" shows "Real group work" and "And also" shows "Nothing else"
    When I tap "Submit"
    Then the brief says "Work on first: Following the plan's steps" and lists the plan's steps that were not done
    And the brief says "Also work on: Real group work"
    And the teacher's report names following the plan's steps as the next step, and nothing else as its focus
    # observe2-check-endpoint.js renderPriority (the check posts cv=2 from ADDED_TWO); a check opened on
    # the Flow published before this keeps its own screen. analysis.js focus_area for "plan" is Section B;
    # target-resolver.js resolves it for the report's one target.

  @e2e @flow @config-gated @P1 @OBS134
  Scenario: "Work on first" offers the coaching focus areas coaches asked for, and says what each choice means
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given the live form is open on "Before you seal"
    When I open "Work on first"
    Then it lists "Wait time after a question" after "Children asking questions"
    And it lists "Classroom management" and "Classroom rules" after "Smooth switches of activity"
    And it ends with "Following the plan's steps", "An engaging warm-up" and "Effective lesson closure"
    And "Following the plan's steps" says it is the whole 5-step lesson plan, lesson plan fidelity and classroom structure
    And "Real group work" says it is assigning and managing group work
    And "Also work on" and "And also" list the same choices after "Nothing else"
    # FICO pilot sheet R20 and R21 (two coaches, 16 Oct). The five are coaching focus areas, not scored
    # indicators (fico17.js COACHING_FOCUS): no level, no section sum. Each title fits 30 code points.

  @e2e @flow @config-gated @destructive @P1 @OBS135
  Scenario: A coaching focus area carries through the check, the brief and the teacher's report
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given I sealed with "Classroom management" first and "Wait time after a question" under "Also work on"
    And the "Check the moments" form is open
    When I tap through to "Work on first"
    Then "Work on first" shows "Classroom management" and "Also work on" shows "Wait time after a question"
    When I tap "Submit"
    Then the brief says "Work on first: Classroom management"
    And it says what I saw: how the class switched activity, and whether only some children had a task
    And it gives the next step: one signal for attention and one routine for switching tasks, used every time
    And it says "Also work on: Wait time after a question" with the teacher's questions and the children's answers I saw
    And the teacher's report names "Classroom management" as the next horizon
    And no level or section score changed because of the pick
    # The brief is in my language (en or ur); the next steps are written for both. In Urdu the English phrases
    # sit as isolates. The record's focus_area is {indicator: "manage", domain: "high_leverage_practices"},
    # and target-resolver.js resolves it to the pick, never to the weakest row.

  @e2e @flow @config-gated @destructive @wip @draft @P2 @OBS136 @obsolete
  Scenario: A check opened on the older Flow keeps a sealed coaching focus area it cannot show
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I sealed with "An engaging warm-up" first and "Classroom rules" under "Also work on"
    And the "Check the moments" message was sent before the check Flow was republished
    When I tap through to "Work on first"
    Then "Work on first" is empty and "Also work on" shows "Nothing else"
    When I choose "Smooth switches of activity" and tap "Submit"
    Then the brief says "Work on first: Smooth switches of activity"
    And it says "Also work on" for "An engaging warm-up" and "Classroom rules"
    # observe2-check-endpoint.js: each published check (no cv, cv 2, cv 3) is pre-filled only with what its
    # lists have; a sealed pick its lists could not show is kept, first, as "Also work on".

  @e2e @audio @config-gated @destructive @wip @draft @P1 @OBS137 @obsolete
  Scenario: The recording joins the sealed record and its moments come back to check
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given my /observe2 record is sealed
    When I send a 30-minute lesson recording of about 30 MB from the recorder app as a Document
    Then the bot says "Recording received" and that the moments come here to check
    And no photo or lesson-plan question is asked
    And a few minutes later a message with a "Check the moments" CTA arrives
    # capture-link.js links the recording to the open form; moments.js reads the timed transcript
    # (one model call) and opens the check because the record is sealed.

  @e2e @audio @config-gated @destructive @wip @draft @P1 @OBS138 @obsolete
  Scenario: Every moment's words are in the recording, at the minute they were said
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given my /observe2 record is sealed
    When I send the lesson recording and the moments come back to check
    Then each moment's words are found in the transcript, at the minute of the line they start in
    And no moment is a lone word, no moment repeats another's words, and no "child" moment quotes the teacher
    And if no moment is left, the message says no clear moment was found and the check still opens for the levels
    # Pilot sheet R5 (14 Oct). quote-check.js (bd-eal7zn.3): what was dropped, repaired or re-timed
    # is stored in rumi_moments.verified and logged as "[observe2] moments checked against the transcript".

  @e2e @audio @config-gated @destructive @wip @draft @P0 @OBS139 @obsolete
  Scenario: A recording sent while the form waits for it always reaches the form, never general chat
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given my /observe2 record is sealed and has no recording yet
    And the visit planner's Start was more than two hours ago
    When I send an 11-minute lesson recording from the recorder app as a file
    Then the bot says "Recording received" and that the moments come here to check
    And no voice note comes back
    When I send Rumi a 30-second voice note while the form waits
    Then it is answered as chat and the form keeps waiting for the lesson recording
    # 4 Oct (Riffat): with the observe state gone, an 11-minute recording was answered by general chat
    # with a voice note. observe-audio-router.js now finds the form waiting in the database; a recording
    # of 2 minutes or more (or one that looks like a classroom recording) is taken for it. A recording
    # started from /observe's own planner never joins an /observe2 form.

  @e2e @audio @config-gated @destructive @wip @draft @P1 @OBS140 @obsolete
  Scenario: A recording that was already analysed is refused and the form keeps waiting
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given my /observe2 record is sealed and has no recording yet
    When I send the recording of an earlier lesson that was already analysed
    Then the bot says this classroom recording has already been analysed, and that the form for this visit is still waiting for its recording
    When I send this lesson's recording
    Then the bot says "Recording received" and the moments come back to check
    # audio-hash-cache.refuseDuplicateObservation + capture-link.releaseRefusedRecording.

  @e2e @audio @config-gated @destructive @wip @draft @P1 @OBS141 @obsolete
  Scenario: A recording sent before the seal waits for it, and the plan attached afterwards is checked
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I started an /observe2 visit and sent the recording before filling the form
    When I attach the lesson plan and seal the record
    Then the Sealed screen says the recording is already in, and does not ask me to send it
    And the "Check the moments" message arrives with the plan's steps to check
    # moments.js: the plan is locked by the seal, so a recording that comes first leaves the grading to
    # onSealed (4 Oct: Riffat's PDF was attached after the recording and never checked).

  @e2e @audio @config-gated @destructive @wip @draft @P0 @OBS142 @obsolete
  Scenario: Record first: a lesson recording sent with no form open is saved as its own visit
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given my latest observation was an /observe2 visit
    And no /observe2 form is waiting for a recording
    When I send a 34-minute lesson recording from the recorder app as a file
    Then the bot says the 34-minute recording is saved as one visit with its own form, to fill whenever I'm ready
    And the message has a "Fill the form" button and a "Cancel observation" button
    And the bot asks which teacher I observed, with my teachers listed
    When I pick the teacher
    Then the bot says it noted the teacher
    # Pilot sheet R19 (the ICT lead, 14 Oct). observe-audio-router.js holds the recording instead of the
    # "whose observation is this?" list: observe2/capture-link.js holdRecording makes the visit's form
    # at capture (visit_context.recorded_first, period from the recording's length) and the capture
    # links it; the who-answer names the teacher on the form and as the observation's owner.

  @e2e @config-gated @destructive @wip @draft @P0 @OBS143 @obsolete
  Scenario: The teacher is not on "Which teacher did you observe?": the coach types the name
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given a lesson recording of mine was saved and the bot asked "Which teacher did you observe?"
    And the teacher I observed is not among the teachers listed
    When I tap "Someone else"
    Then the bot asks me to type the teacher's name, as it's written in English
    When I type the teacher's name, even with a title, extra spaces or another common spelling
    Then the bot says it noted that teacher
    And the visit is under that teacher in "Complete the form", and the form's lesson plan list is that teacher's
    # Round 6 E2E, 15 Oct: the list holds nine; every /observe2 coach has more than nine people in their
    # schools (median 122). observe-who.handleTypedTeacherName matches the derived roster
    # (patch-resolver) and records the match exactly as a tap (schedule row, the /observe2 form's
    # teacher, the observation's owner). The wait is its own Redis key, 15 minutes, never the observe state.

  @e2e @config-gated @destructive @wip @draft @P1 @OBS144
  Scenario: A typed name that fits more than one teacher, or none
    Given I tapped "Someone else" on "Which teacher did you observe?"
    When I type a first name that two teachers in my schools share
    Then the bot lists the teachers with that name, and "Someone else"
    When I pick one
    Then the bot says it noted that teacher
    Given I tapped "Someone else" again on another recording's list
    When I type a name that is not in my schools
    Then the bot says it couldn't find it and asks me to type it again
    When I type a name that is still not in my schools
    Then the bot says I can type the name when I send the report
    And my next message is answered as usual chat

  @e2e @config-gated @wip @draft @P1 @OBS145 @obsolete
  Scenario: A command typed while the bot waits for a name is not taken as a name
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I tapped "Someone else" on "Which teacher did you observe?"
    When I send "/observe2"
    Then the visit planner opens, as for any "/observe2"
    # The same list is asked after a classic /observe capture with no teacher, so classic /observe gets
    # the typed name too; a recording with no /observe2 form only gets the schedule row, as a tap does.

  @e2e @audio @config-gated @destructive @wip @draft @P0 @OBS146 @obsolete
  Scenario: Record first: two lessons back to back, each saved and named on its own
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given my latest observation was an /observe2 visit
    When I send the recording of my first lesson and then the recording of my second lesson
    Then each recording is saved as its own visit, each with its own "which teacher" list
    When I pick the first teacher on the first list and the second teacher on the second list
    Then each visit is under its own teacher in "Complete the form"
    # The who-list rows carry the recording's own session id: an exact link, never "the oldest first".

  @e2e @flow @config-gated @destructive @wip @draft @P0 @OBS147 @obsolete
  Scenario: Record first: the form is filled later, from the saved message or "Complete the form"
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given a lesson recording of mine is saved as a visit and its teacher is named
    When I send "/observe2" and open "Complete the form"
    Then the visit shows the teacher's name and "recorded lesson - fill the form"
    When I continue it
    Then the bot sends the field form, saying the lesson is recorded and the parts follow the lesson's steps
    And Part 1 says "The first part of the lesson: up to and including guided practice" with no minutes
    And Part 2 says "The second part of the lesson: independent practice and the wrap-up" with no minutes
    When I fill the form, attach the plan and seal it
    Then the Sealed screen says the recording is already in, as the chat message after it does
    And the "Check the moments" message arrives, and the debrief and the report follow as for any visit
    # observe-debrief.listUnfinished (resume kind observe2_form), observe-resume, observe2/start.js
    # handleFillButton and sendLiveForm afterLesson, observe2-form-endpoint.js afterLesson. Only screen
    # data changes, so a form opened on the published Flow keeps working (no FORM_VERSION change).

  @e2e @audio @config-gated @P1 @OBS148
  Scenario: Record first is for /observe2 coaches; a coach on classic /observe still gets "whose observation is this?"
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given my latest observation was a classic /observe one
    When I send a 30-minute lesson recording with nothing armed
    Then the bot asks "Whose observation is this?" with my scheduled teachers at the top, as before

  @e2e @flow @config-gated @destructive @P1 @OBS149
  Scenario: With a picked plan, the check shows each step of the plan pre-rated from the recording
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given I picked a lesson plan before sealing, and the "Check the moments" form is open
    When I answer the moments and tap "Next" on the last moments screen
    Then the form shows "Did the lesson follow the plan?" with how many steps the plan has, how many count toward the result, and how many were done, partly done and not done
    And each step shows its phase, the whole step, what the recording showed, and a pre-selected answer from "Done as planned", "Done another way, as good", "Done another way, better", "Partly done", "Not done", "Couldn't tell"
    And a step that does not count, such as homework, says "(not counted)"
    When I change a step I saw differently and tap "Add it all up"
    Then the result is re-scored from my answers and the levels follow
    # As /observe's Section B: the same move lists, grader and scorer (fidelity-orchestrator.js,
    # observe-draft.rescoreFidelityFromEdits). Without a graded plan, the levels come straight after the moments.

  @e2e @flow @audio @config-gated @destructive @wip @draft @P1 @OBS150 @obsolete
  Scenario: Each moment is evidence about the teaching, and says why it was picked
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given the "Check the moments" form is open for a lesson I recorded
    When I read the moments on each screen
    Then each one shows its minute, what it is, the words said and, under them, one sentence in my language on why Rumi picked it
    And a question moment shows the question with its answer
    And no moment is a name, a roll-call, discipline, admin, "understood?", a bid to answer or the class chanting together
    And an instruction to work in pairs or groups is not shown as "a real choice" or "children led a part"
    And a moment whose words don't show what its label says is relabelled or left out before I see it
    # bd-eal7zn.8: label-check.js, one call per visit on the moments call's own model; keep, relabel or drop,
    # enforced in code and counted in rumi_moments.verified.labels. A failed check leaves the moments as they were.
    # Pilot sheet R5, R15 (14 Oct). moments.js prompt observe2-moments-v2 (bd-eal7zn.3); the
    # why is in each slot's description (observe2-check-endpoint.js describe), within 300 code points.

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS151 @obsolete
  Scenario: A part of the lesson with no moment says so, never a blank question
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given the "Check the moments" form is open and Rumi found no moment for "When children work, what do they do?"
    When I reach that screen
    Then it says no clear moment for this question was found, that there is nothing to check here and that my own answers still count
    And every screen with moments opens by saying that what I confirm counts toward the levels and a "No" counts for nothing
    And the explaining screen says those moments are not added up for me
    # Pilot sheet R8, R9 (14 Oct): the screen showed the question over nothing, because every slot is
    # hidden when a part has no moment. observe2-check-endpoint.js HEARD_INTRO, bound to
    # ${data.<screen>_intro} in evidence-check.flow.js (live once the check Flow is republished).

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS152 @obsolete
  Scenario: The check pre-fills every level and Submit asks about the debrief, as /observe does
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given the "Check the moments" form is open
    When I answer each moment "Yes, this happened" or "No, or not like this" and tap through
    Then every level is pre-filled with what my sealed answers and the confirmed moments add up to, with the reason
    And no level found by the recording alone is shown
    When I keep or change the levels, keep my sealed pick and tap "Submit"
    Then the form shows "Saved at" and the time
    And the bot says the observation is saved and asks "Debrief now" or "Later", as after /observe's form
    # observe2-check-endpoint.js handOver: the session is saved as a submitted /observe form
    # (observer_review_complete, the FICO analysis from the 17 levels and the plan: observe2/analysis.js).

  @e2e @flow @audio @config-gated @destructive @wip @draft @P0 @OBS153 @obsolete
  Scenario: The visit ends as /observe's does: the debrief recording, the coach card, the teacher's report
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I submitted the check of my /observe2 visit
    When I tap "Debrief now"
    Then the bot sends the brief naming the teacher, questions to open with, what went well, how much of the lesson plan was done, the thing to work on first and one moment to bring up
    And it asks me to record my conversation with the teacher and send it here
    When I send the debrief recording
    Then the bot says the debrief recording was received
    And a few minutes later I get my coach card and the offer to send the report to the teacher
    When I send the report
    Then the teacher gets today's report, with the levels from my record, and the visit is complete
    # 4 Oct (Riffat): "after the coach submits, it should ask for the debrief recording; the flow stopped
    # here". From the check on, /observe's own code runs (observe-debrief, observe-send, observe-completion).
    # "Later" keeps the visit in /observe's list of debriefs to do.

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS154 @obsolete
  Scenario: The brief carries every note I typed, by part
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I typed notes in Part 1, Part 2 and "Not in the recording", and "Why you changed" at the check
    When I tap "Debrief now"
    Then the brief ends with "Your notes, as you wrote them:" and each note, word for word, under its part
    And the portal's view of this observation shows the same brief
    And the teacher's report does not show my notes
    # Pilot sheet R13. observe2/brief.js; each note clipped at 400 code points so the brief stays one
    # WhatsApp message. Notes stay out of the teacher's report: they are the coach's working notes and
    # can name a child or record an incident.

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS155 @obsolete
  Scenario: My notes come with the "Record sealed" message, before I talk with the teacher
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I typed notes in Part 1, Part 2 and "Not in the recording"
    When I tick the seal box and tap "Seal and send"
    Then the bot's "Record sealed" message ends with "Your notes, as you wrote them:" and each note, word for word, under its part
    And it is one message, in my language, with the recording steps above the notes
    # Pilot sheet R23 (16 Oct): "Notes that we take during observation ... should be visible to us before
    # debriefing the teacher". The brief carries them, but it comes after the check, and most debriefs start
    # before the check is submitted (30 of 47 on prod since 16 Oct). The seal always comes first.
    # observe2-form-endpoint.js sendSealed; the brief's own section (observe2/brief.js notesSection), each
    # note clipped at 400 code points so it stays one message. "Why you changed" is typed later, at the check.

  @e2e @flow @config-gated @destructive @P2 @OBS156
  Scenario: With no notes typed, the "Record sealed" message is unchanged
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by promote-auto
    Given I left every notes box empty
    When I tick the seal box and tap "Seal and send"
    Then the bot's "Record sealed" message has the recording steps and no notes section

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS157 @obsolete
  Scenario: The check's "Work on first" screen shows my notes, read-only, above the picks
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I typed notes in Part 1 and Part 2 of the live form and sealed the record
    And the "Check the moments" form is open
    When I tap through to "Work on first"
    Then above the picks it shows "Your notes, as you wrote them" with each note under "Part 1" and "Part 2"
    And with no notes typed, the screen shows no notes block
    # Pilot sheet R23: 24 of 47 debriefs on prod since 16 Oct ran while the check was open.
    # observe2-check-endpoint.js renderPriority (notesData, on the check that posts cv=2);
    # evidence-check.flow.js PRIORITY declares notes_v and notes_body. A check opened on the Flow published
    # before this ignores the two keys and keeps its own screen.

  @e2e @flow @config-gated @destructive @wip @draft @P1 @OBS158 @obsolete
  Scenario: The teacher's report names the thing I picked to work on first
    # OBSOLETE 2026-12-02 (bd-kbo9h0.26): /observe2 is retired — its switch has been on in production since 14 Nov
    # (bd-ta3lo6), so a coach's /observe2 opens /observe and no coach reaches this screen. Kept, never deleted;
    # drop @obsolete if /observe2 is switched back on.
    Given I picked "Real group work" to work on first and kept it at the check
    And my debrief brief said "Work on first: Real group work"
    When I send the report
    Then the report's "Your next horizon" is "Real group work"
    And "One thing to try next class" is what the teacher said in the debrief
    # Pilot sheet R3 (Areej, 12 Oct): the report named the lowest-scoring FICO section ("subject
    # vocabulary depth") instead of the coach's pick. coaching/report-v2/observe2-horizon.js sets the
    # title from the pick in code; a pick the coach couldn't judge (NA) still counts; a pick changed at
    # the check wins. Nothing in the debrief step records an area of its own.

  @e2e @flow @config-gated @destructive @P1 @OBS159
  Scenario: Choosing someone else after the report preview shows a new preview for that teacher
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given I tapped "Send report" and the preview for the observed teacher arrived
    When I tap "Someone else", choose to add a new teacher and type their name and number
    Then the bot says it is preparing the report
    And within a few minutes the preview for that teacher arrives with "Send now"
    # 4 Oct sandbox E2E: the second preview was dropped by the job queue's 1-hour duplicate guard
    # (one key per session and phase). coaching-job-queue.service.js queueObserveTeacherReport now
    # tells previews apart by the teacher's number; the same teacher twice is still one job.

  @e2e @flow @config-gated @destructive @negative @P1 @OBS160
  Scenario: When WhatsApp refuses the list of my teachers, I am asked to type the details instead
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given I tapped "Someone else" on the report preview
    And WhatsApp refuses the list of my teachers twice
    Then the bot asks me to type the teacher's name and number in one message
    When I type them
    Then the preview for that teacher arrives
    # Sandbox E2E 15 Oct: Meta answered the roster list with 500 #131000, the code logged "roster pick
    # offered", and nothing reached the coach for five minutes. observe-send.service.js
    # sendInteractiveChecked: one retry, then the text ask; the refusal is logged at error with Meta's code.
    # The same holds for "Send report"'s list, "More teachers…", the manage list and its buttons. Refused
    # Send buttons after the preview become a line saying the report is ready and to pick it from /observe;
    # a refused Regenerate button, the same news with the same way back.

  @e2e @config-gated @negative @P2 @OBS161
  Scenario: A teacher's /observe2 is refused
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot chat is open on a TEACHER account on sandbox
    When I send "/observe2"
    Then the bot responds with "/observe2 is for coaches and school leaders."
    And no Flow is sent

  @e2e @negative @P3 @OBS162
  Scenario: /observe2 is plain text where its Flows are not configured
    # Verified on mock (2026-12-01, run 20261201-063222-6143e87-mock, commit 6143e87) — promoted by promote-auto
    Given the NIETE bot runs without OBSERVE2_FIELD_FORM_FLOW_ID or OBSERVE2_CHECK_FLOW_ID
    When a coach sends "/observe2"
    Then the message is handled like any other text and no /observe2 Flow is sent

  # ── The teacher hears about her own visit ──────────────────────────────────
  # observe-teacher-notice.service sends an approved UTILITY template, gated by
  # OBSERVE_TEACHER_NOTIFY_ENABLED; the portal routes reach it through
  # POST /api/internal/observe/notify-teacher.

  @e2e @config-gated @P1 @OBS62
  Scenario: The teacher gets the date and time on WhatsApp when a coach books her visit
    Given OBSERVE_TEACHER_NOTIFY_ENABLED is on and the visit-notice templates are approved
    And a coach has a teacher with a WhatsApp number in her patch
    When the coach books a visit for that teacher on a date and time slot, in WhatsApp or on the portal
    Then the teacher receives a message naming the coach, her school, the date and the time
    And the message is in the teacher's own language, not the coach's

  @e2e @config-gated @P1 @OBS63
  Scenario: Moving or cancelling a visit tells the teacher
    Given a teacher has been told about an upcoming visit
    When the coach moves the visit to a different date or time
    Then the teacher receives a message with the new date and time
    When the coach cancels the visit
    Then the teacher receives a message that the visit is cancelled

  @e2e @config-gated @negative @P2 @OBS64
  Scenario: Re-saving a visit unchanged, or a teacher with no number, sends nothing
    Given a coach has an upcoming visit booked for a teacher
    When the coach saves the same visit again on the same date and time slot
    Then the teacher receives no new message
    And the coach's booking of a hand-added teacher with no WhatsApp number is saved without any message

  # ── The coach's calendar invite, from WhatsApp AND the portal (bd-dk6hy, bd-o15qnr.17)
  # observe-calendar.service: a Google Calendar event with the coach as the only
  # attendee (sendUpdates=all, so Google emails her), gated by
  # OBSERVE_CALENDAR_ENABLED and her coach_directory work_email. A portal booking,
  # move or cancel is announced through the same observe-schedule.service
  # announce as a WhatsApp one, via POST /api/internal/observe/notify-teacher.

  @e2e @config-gated @P1 @OBS77
  Scenario: A visit booked on the portal sends the coach the same invite and the teacher the same message as one booked in WhatsApp
    Given OBSERVE_CALENDAR_ENABLED covers the coach, she has a work email in the coach directory, and the teacher notice is on
    When the coach books a visit for a teacher in her patch on the portal for a future date
    Then the coach receives one calendar invite for that date and time, and no one else is invited
    And the teacher receives one WhatsApp message naming the coach, her school, the date and the time

  @e2e @config-gated @P1 @OBS78
  Scenario: Moving or cancelling a portal visit updates the invite and tells the teacher, as WhatsApp does
    Given a coach has a future visit booked on the portal and holds its calendar invite
    When the coach moves the visit to a new date or time on the portal
    Then the invite moves to the new date and time and the teacher receives the new date and time
    When the coach cancels the visit on the portal
    Then the invite is removed from the coach's calendar and the teacher receives a message that the visit is cancelled

  @e2e @config-gated @negative @P2 @OBS79
  Scenario: A portal visit booked or moved into the past sends nothing
    Given a coach is booking on the portal
    When the coach books a visit for a day that has passed, or moves a visit to a day that has passed
    Then the visit is saved, no calendar invite is sent or changed, and the teacher receives no message

  # ── An observation the coach runs from the PORTAL (bd-5rz1v.6) ─────────────
  # Dark behind app_settings.portal_coach_observation. The coach picks the
  # teacher, records or uploads the lesson, attaches HER lesson plan, then checks
  # the draft, records the talk and sends the report — all in the portal, through
  # the same functions WhatsApp uses (portal-observe.service.js). The row is the
  # WhatsApp capture's row; a portal row is recognised by its R2 key.

  @e2e @config-gated @P1 @OBS80
  Scenario: A lesson sent from the portal becomes a bound /observe observation
    Given a coach is in the portal_coach_observation pilot and the teacher is in her patch
    When the coach sends a recording of the teacher's lesson from the portal
    Then a leader observation is created, owned by the teacher, with the coach as observer
    And transcription and analysis run as for a WhatsApp /observe recording
    And the coach receives nothing on WhatsApp — no capture message, no "who did you observe?", no photo or lesson-plan prompt

  @e2e @config-gated @P1 @OBS81
  Scenario: The draft of a portal observation is checked in the portal, not in a WhatsApp form
    Given a portal observation whose analysis has finished
    When the coach opens the observation in the portal
    Then the draft report shows the same sections, ratings and notes the review form would show
    And no review form is sent to the coach's WhatsApp
    When the coach changes a rating and saves
    Then the observation is saved exactly as the review form's submit saves it

  @e2e @config-gated @P1 @OBS82
  Scenario: The talk with the teacher and the coach's own feedback happen in the portal
    Given the coach has saved the draft of a portal observation
    When the coach opens the talk, records her conversation with the teacher in the portal and sends it
    Then the guide she sees is the one WhatsApp would have sent
    And her feedback on the talk appears in the portal, and no feedback card or send buttons reach her WhatsApp
    And the report to the teacher can be prepared only after that feedback

  @e2e @config-gated @P1 @OBS83
  Scenario: The teacher's report is previewed and sent from the portal and reaches her WhatsApp
    Given the coach has her feedback on a portal observation
    When the coach previews the report in the portal and presses Send
    Then the teacher receives the report on WhatsApp — directly, or through the invite template when her window is closed
    And the coach receives no WhatsApp message about the send

  @e2e @config-gated @negative @P1 @OBS84
  Scenario: A WhatsApp /observe observation is unchanged
    Given a coach records an observation on WhatsApp with /observe
    When the analysis finishes
    Then the review form is sent to her WhatsApp as before
    And the debrief, her feedback card and the send-report steps all happen on WhatsApp as before

  @e2e @config-gated @negative @P2 @OBS85
  Scenario: A failed portal observation is shown in the portal, not announced on WhatsApp
    Given a portal observation whose transcription or analysis fails
    When the failure is recorded
    Then the observation shows as stopped in the portal
    And the coach receives no failure message on WhatsApp

  # ── Her WhatsApp observation, in the PORTAL (coach v2, bd-15y1pc, bd-gie5ep) ─
  # Dark behind app_settings.portal_coach_v2. Her observation is hers from either
  # side: she reads one she captured on WhatsApp in full in the portal, and
  # carries it on there through the same functions (portal-observe.service). When
  # the portal takes a step, a WhatsApp chat still waiting on that step of that
  # observation is released.
  # @no-mock-driver: the outcome is the portal page, which the WhatsApp mock lane
  # does not render. Covered at unit level by
  # tests/observe/bd-5rz1v.6-portal-observe.test.js and
  # portal/src/portal/coach/pages/CoachObservation.whatsapp.test.tsx.

  @e2e @config-gated @no-mock-driver @P1 @OBS67
  Scenario: A coach sees her finished WhatsApp observation in full in the portal
    Given a coach in the portal_coach_v2 pilot finished an observation of a teacher in her patch on WhatsApp with /observe
    When she opens that observation in the portal
    Then she sees its summary, the review form's answers, the debrief guide, her feedback on the talk and the report the teacher received
    And the portal offers her no step to act on it

  @e2e @config-gated @no-mock-driver @negative @P2 @OBS68
  Scenario: A WhatsApp observation whose report has not reached the teacher is not shown as sent
    Given a coach's WhatsApp observation whose debrief is done but whose report has not gone to the teacher
    When she opens that observation in the portal
    Then the send-report step is where it stands, and the steps before it open with what they hold
    And she can send the report from the portal

  @e2e @config-gated @unit-only @P1 @OBS69
  Scenario: A coach carries her WhatsApp observation on in the portal
    Given a coach in the portal_coach_v2 pilot recorded an observation on WhatsApp with /observe and its draft is ready
    When she checks the draft, records the talk with the teacher and sends the report, all in the portal
    Then each step is saved exactly as the same step on WhatsApp saves it
    And the teacher receives her report on WhatsApp
    And the coach receives nothing on WhatsApp about the steps she took in the portal

  @e2e @config-gated @unit-only @negative @P1 @OBS70
  Scenario: A WhatsApp prompt for a step the coach took in the portal no longer acts on it
    Given a coach tapped "debrief now" on WhatsApp for an observation, so WhatsApp is waiting for her voice note
    When she records that talk in the portal instead
    Then a voice note she sends on WhatsApp afterwards is not filed as that observation's talk
    And a WhatsApp prompt she has open for a different observation still works

  # ── Edit a teacher from the PORTAL (coach v2, bd-o15qnr.13) ─────────────────
  # Dark behind app_settings.portal_coach_v2. Name, teaching level, role and
  # phone save through main's /observe "Edit a teacher" path, ported to sandbox and staging
  # (teacher-edit.service.js planners + teacher-edit-commit.service.js writes),
  # reached by the portal through POST /api/internal/observe/teacher-edit, run
  # as the coach. School and Remove stay on commitAdd / commitRemovals.

  @e2e @config-gated @P1 @OBS86
  Scenario: A coach renames a teacher, sets her teaching levels and her role from the portal
    Given a coach is in the portal_coach_v2 pilot and the teacher is in her patch
    When the coach changes the teacher's name, ticks Primary and Middle, picks Principal and saves
    Then the teacher's name, teaching levels and role are saved as WhatsApp /observe's Edit a teacher saves them
    And each change is written to the roster audit with the coach as actor
    And the screen says a principal can observe teachers before she saves

  @e2e @config-gated @negative @P2 @OBS87
  Scenario: Teaching level is Primary, Middle or High, and cannot change twice within 48 hours
    Given a coach is editing a teacher in her patch from the portal
    Then the teaching levels offered are Primary, Middle and High, and Early years is not offered
    When the coach saves a teaching level less than 48 hours after the last change
    Then the change is refused and the screen shows the hours left

  @e2e @config-gated @P1 @OBS88
  Scenario: A teacher's new number is checked before it is changed
    Given a coach is editing a teacher in her patch from the portal
    When the coach enters a new number and checks it
    Then the screen says whether the number is free or belongs to an account with no history, and nothing is changed yet
    When the coach confirms the change
    Then the teacher's number is changed, her booked visits follow it, and an account with no history on that number is retired, not deleted

  @e2e @config-gated @negative @P1 @OBS89
  Scenario: A number that belongs to a teacher with history is refused
    Given a coach is editing a teacher in her patch from the portal
    When the coach checks a number whose account has certificates, attempts, training progress or coaching sessions
    Then the screen shows "Please wait while we fix your data" and no change can be confirmed
    And the refusal is written to the roster audit as edit_phone_escalated

  @e2e @config-gated @negative @P1 @OBS90
  Scenario: A teacher outside the coach's patch cannot be edited
    Given a coach is in the portal_coach_v2 pilot
    When the coach tries to edit a teacher who is not in her patch, or at a school that is not hers
    Then the edit is refused and nothing is saved

  # bd-fmf24g.66 — the teacher's own lesson plan, attached by the COACH on Check and send in the portal (behind app_settings.portal_coach_v2).
  # Unit: tests/observe/bd-5rz1v.6-portal-observe.test.js (observationView lessonPlan); portal CoachOwnPlan.test.tsx.
  @e2e @config-gated @P1 @OBS91
  Scenario: A coach attaches the teacher's own plan as a file and sees what became of it
    Given a coach in the portal_coach_v2 pilot is on Check and send for a visit
    When the coach picks "Their own plan" and chooses a PDF, a Word file or a photo up to 25 MB
    Then the file is attached and sent with the recording as the lesson plan, and the teacher is not messaged
    And the observation page shows a Lesson plan row that moves from Reading to Read with the topic found in the plan
    And the Feedback Form's lesson-plan part names "Their own plan" and scores each move from it

  @e2e @config-gated @negative @P1 @OBS92
  Scenario: A file that is not a lesson plan, or cannot be read, shows Couldn't read and messages no one
    Given a coach in the portal_coach_v2 pilot sent an observation with a leave letter or an unreadable file as the plan
    When the plan has been read
    Then the observation page shows "Couldn't read" and the lesson-plan part is not scored
    And no WhatsApp message goes to the observed teacher or to the coach about it

  @e2e @config-gated @negative @P2 @OBS93
  Scenario: The plan picker refuses what the reader cannot open
    Given a coach in the portal_coach_v2 pilot is on Check and send
    When the coach chooses a ".doc" file, an image type other than JPG or PNG, or a file over 25 MB
    Then the screen shows "Not a plan file" or "File too large" with what is accepted, and nothing is attached

  # bd-snkn32.41 — the teacher's own Make my own plans in "Their recent plans" on Check and send.
  # Unit: tests/observe/bd-snkn32.41-coach-own-plans.test.js; portal CoachCheckSend.ownPlans.test.tsx.
  @e2e @config-gated @P1 @OBS94
  Scenario: A coach sends the observation with a plan the teacher made herself
    Given a coach in the portal_coach_v2 pilot is on Check and send for a teacher who made a plan with Make my own
    When the coach opens "Their recent plans"
    Then the teacher's ready plan is listed beside her downloads as "Made by the teacher" (Urdu "ٹیچر کا بنایا ہوا") with its grade, subject and chapter
    And a plan of hers that failed or is still being written, or another teacher's plan, is not listed
    When the coach picks it and sends the observation
    Then her plan's PDF is the observation's lesson plan, read like an attached plan, and the lesson-plan part is scored from it

  # bd-snkn32.45 — the same own plans on the WhatsApp /observe lesson-plan list.
  # bd-4alcjx: each own row ends with when she made it, by the Pakistan day ("today 8:05 am", "yesterday 9:00 pm",
  # "12 Nov, 2:40 pm"), so two plans for one lesson differ. Unit: tests/coaching/bd-4alcjx-own-plan-time.test.js.
  # Unit: tests/coaching/bd-snkn32.45-whatsapp-own-plans.test.js (lp-own-plans, lp-own-selection.handler).
  @e2e @P1 @OBS95
  Scenario: A coach on WhatsApp picks the plan the teacher made with Make my own
    Given a coach observing on WhatsApp reaches the lesson-plan list for a teacher who made a plan with Make my own
    Then her ready plan is a row marked "Made by the teacher" (Urdu "ٹیچر کا بنایا ہوا") with its grade, subject and chapter, newest first among at most 8 plans
    And the row ends with the Pakistan day and time she made it, so two of her plans for the same lesson read differently
    And a plan of hers that failed or is still being written, or another teacher's plan, is not listed
    When the coach taps it and answers "Yes" to "Do you want to proceed?"
    Then her plan's PDF is the observation's lesson plan, read like an attached plan, and the analysis starts

  # bd-fmf24g.66 — the plan the coach attached is read by a job that runs at the same time as the analysis.
  # Unit: tests/coaching/bd-fmf24g.66-late-plan-recompute.test.js (analysis-processor _recomputeIfPlanLanded).
  @e2e @config-gated @P1 @OBS96
  Scenario: A plan that finishes being read while the analysis runs still scores the lesson-plan part
    Given a coach in the portal_coach_v2 pilot sent an observation with a PDF as the teacher's plan
    When the plan finishes being read before the analysis finishes
    Then the Feedback Form's lesson-plan part is scored from that plan, not marked "not scored"

  # bd-gzfdu9 (VIDREC): the recommended clip on the coach-observation path (hook B2, observe-send deliver/tap).
  # Unit: tests/coaching/video-reco/observe-send.video-reco-send.test.js.
  @e2e @wip @draft @config-gated @P1 @OBS71
  Scenario: The observed teacher gets the clip after the report the coach sent
    Given VIDEO_RECO_ENABLED is on for the NIETE sandbox bot
    And a coach sent an observation report to the teacher
    When the teacher's report is delivered (directly or after tapping the invite)
    Then the teacher gets one "watch this" message after the report image
    And the coach's preview never includes a clip message

  @e2e @config-gated @negative @P2 @OBS72
  Scenario: No clip when the report went only as an invite or to the review number
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given VIDEO_RECO_ENABLED is on for the NIETE sandbox bot
    When the teacher's window was closed and only the invite template went out, or review mode sent it to the operator
    Then no clip message is sent to anyone

  # ── /school card: the School card's WhatsApp door ────────────────────────────
  # A coach types "/school card" (or "school card"), optionally followed by an EMIS or a school name, and gets ONE
  # message with an Open button that signs her into the coach app: one of HER schools' page when the rest names exactly
  # one of them (an exact EMIS, or a single school-search match among her schools), else My schools. Never a list, a
  # menu or a Flow. Behind app_settings.portal_coach_school_card (true or a list of users.id) AND the coach app
  # (portal_coach_v2, users.role coach); anyone else gets today's handling. Unit: tests/app-redirect/
  # app-link-coach-school-card.test.js (switch, school pick, words, funnel), app-link-coach-school-card-door.test.js
  # (the real text handler), app-login-coach-school.test.js (the link's landing).
  @e2e @config-gated @P1 @OBS73
  Scenario: A coach on the School card gets one Open button for the school she names by EMIS
    Given the NIETE bot chat is open on a coach account on the coach app
    And the School card is on for her
    When I send "/school card" followed by the EMIS of one of my schools
    Then I get one message saying "School card for *<my school>* is ready." with an "Open" button
    And no list, menu or Flow opens
    And the button's link opens that school's page in the coach app, signed in
    # Urdu: «سکول کارڈ تیار ہے: *<my school>*» and «کھولیں». Axiom: app_funnel.command feature=school_card
    # audience=coach match=emis; app_link.open feature=coach_school:<EMIS>.

  @e2e @config-gated @P1 @OBS74
  Scenario: A coach who names none of her schools gets one Open button for My schools
    Given the NIETE bot chat is open on a coach account on the coach app
    And the School card is on for her
    When I send "/school card" with a name that matches none of my schools
    Then I get one message saying "Pick a school in My schools to see its card." with an "Open" button
    And no list of schools is offered on WhatsApp
    And the button's link opens My schools in the coach app, signed in
    # The same answer for "/school card" alone, and for a name that matches several of her schools (match=no_query /
    # several on the funnel row).

  @e2e @config-gated @negative @P1 @OBS75
  Scenario: With the School card off, "/school card" is answered exactly as any other message
    Given the NIETE bot chat is open on a coach account on the coach app
    And the School card is off for her
    When I send "/school card" followed by the EMIS of one of my schools
    Then I get no "Open" button and no School card line
    And the bot answers the message the way it answers any other text
    # A teacher, or a coach off the coach app, gets the same: the door answers only a coach the switch covers.

  # bd-apnnh2.11, 9 Nov 2026: a merged account is in nobody's list. When two accounts of one teacher are merged
  # (the coach's Edit teacher today; a WhatsApp number change and "Is this you?" later), the spare account is
  # retired (users.deleted_at set, its number becomes merged:<id>) but keeps its school and role. Every list of a
  # coach's teachers skips it: this picker (patch-resolver listPatchViaSupabase), a principal's own-school list on
  # the principal app (ownSchoolPatch), My Patch on the portal, and booking a visit on the portal.
  # Unit: tests/observe/bd-apnnh2.11-patch-skips-retired.test.js.
  # bd-apnnh2.15, 10 Nov 2026: every list of a school's teachers skips it too: a principal's teachers on /remark
  # (remark-cycle.repository listSchoolTeachers), the class-teacher picker on /roster, the staff attendance register
  # and the principal's teacher attendance on the portal (attendance.feature, "A teacher whose old account was
  # merged appears once on my staff register"). Unit: tests/identity/bd-apnnh2.15-lists-skip-retired.test.js.
  @e2e @destructive @P2 @OBS76
  Scenario: A teacher whose old account was merged appears once in my teacher list
    Given the NIETE bot chat is open on a coach account
    And a teacher at one of my schools had her old account merged into her current one
    When I open the list of teachers at that school to start an observation
    Then she appears once in the list
    And picking her starts the observation on her current account

  # Queue #472 (follow-up to bd-jphyet): the same focus line on the WhatsApp Flow's BRIEF screen as in the coach app. It goes in the
  # growth text, so the published Flow does not change. TDE enrolment first (skill name + enrolment day), the sd_focus setting only
  # for a teacher who is not enrolled.
  # Unit: bot/tests/observe/visit-brief-flow-focus.test.js and bot/tests/observe/visit-brief-focus.test.js — the mock lane emulates
  # Flow screens rather than rendering them and needs a TDE-enrolled teacher on its own database, so the screen's fields and the
  # source order are proved where they live: the handler's data exchange and the real TDE gate over a fake database.
  @e2e @config-gated @unit-only @P2 @OBS164
  Scenario: The BRIEF screen for a teacher on the focus says "Working on <Skill> since <Date>" where the support line was
    Given the NIETE bot chat is open on a coach account
    And the teacher I pick is enrolled in the Teacher Development Engine with a live focus
    When the visit picker reaches that teacher's brief
    Then the brief shows "🎯 Working on <Skill> since <Date>" in place of "Where your support helps most"
    And the skill and the date are the enrolment's, not the sd_focus setting's
    And a teacher with no focus gets the brief exactly as before

  # bd-ehz254.42 (queue #626): 14 Dec 2026 Meta outage (131000 / #2 is_transient), 8 visit notices and 3 report links lost
  # for good. @unit-only: the mock lane replays Meta and cannot produce a one-off outage answer.
  # Unit: bot/tests/observe/bd-ehz254-42-outage-retry.test.js
  @e2e @config-gated @unit-only @negative @P2 @OBS165
  Scenario: A visit notice WhatsApp could not take during an outage reaches the teacher later, unless the visit changed
    Given the NIETE bot chat is open on a coach account with the teacher visit notice on
    And WhatsApp answers the notice with an outage error
    When I book a visit for a teacher
    Then the visit is saved as usual
    And the teacher's notice is tried again 10, 30 and 90 minutes later until it goes
    And if I move or cancel the visit meanwhile, the old notice is not sent

  # Unit: bot/tests/observe/bd-ehz254-42-outage-retry.test.js
  # UPDATED 2026-12-22 (bd-kbo9h0.31.41.5): driven on the mock lane. Two app debriefs are seeded; the mock Graph API answers
  # the first report link with Meta's 14 Dec outage (HTTP 500, #131000) and the second with a plain refusal (HTTP 400).
  # The 10/30/90-minute tries wait on a clock this lane cannot move: bot/tests/observe/bd-ehz254-42-outage-retry.test.js.
  @e2e @config-gated @data @negative @P2 @OBS166
  Scenario: A report link WhatsApp could not take during an outage is given back for a later try; a plain refusal is not
    Given the NIETE bot chat is open on a coach account with coach reports in the app on
    And I recorded two debriefs in the app more than 10 minutes ago and have not opened their reports
    And WhatsApp answers the first report link with an outage error and the second with a plain refusal
    When the report sweep sends their links
    Then the first report is saved as not yet messaged, so its link is tried again later
    And the second report stays saved as messaged and is not tried again
    And no report link reaches my chat while WhatsApp refuses them

  # Queue #498 (phase 2 of #423, bd-2uujx8): Rifat's ten debrief behaviours, behind app_settings.debrief_judge_v10 (off = today's eight).
  # @unit-only: the judge is a model call on a live transcript and the report is a portal page; proved where they live.
  # Unit: bot/tests/observe/debrief-judge-v10-judge.test.js, debrief-judge-v10-wiring.test.js, debrief-judge-v10-card.test.js, debrief-judge-v10-rubric.test.js
  @e2e @config-gated @unit-only @debrief @P1 @OBS167
  Scenario: With the ten-behaviour switch on, a new debrief is judged on the ten behaviours in four parts
    Given the NIETE bot chat is open on a coach account with the ten-behaviour switch on
    And I recorded a debrief in Urdu or English
    When my debrief feedback is ready
    Then my report shows ten behaviours in four parts (Connect, Strength, One improvement, Next step) and "All through"
    And a behaviour not applicable (a first visit) or not shown (a one-way recording) is a grey box that is not counted
    And the three new behaviours carry a "New" tag and are not counted yet
    And no talk time is shown or scored anywhere
    And a quote the judge gives that is not in the recording does not earn the pass

  # Unit: tests/portal/q498-coach-report-v10.test.js and tests/portal/q498-coach-week-v10.test.js (the report and the weekly report read the version)
  @e2e @config-gated @unit-only @debrief @negative @P1 @OBS168
  Scenario: A debrief judged before the switch keeps its eight behaviours and is never re-scored
    Given the NIETE bot chat is open on a coach account
    And I have a debrief judged on the eight behaviours
    When the ten-behaviour switch is turned on and I open that report
    Then it still shows the eight behaviours, labelled as the 8-behaviour version
    And my weekly report counts each debrief on its own version, with a grey line for the older ones

  # Unit: bot/tests/observe/debrief-judge-v10-wiring.test.js
  @e2e @config-gated @unit-only @debrief @negative @P1 @OBS169
  Scenario: If the ten-behaviour judge fails, or the switch is off, the coach still gets her usual report
    Given the NIETE bot chat is open on a coach account
    And the ten-behaviour switch is off, or its judge fails on this recording
    When I record a debrief
    Then I get the eight-behaviour report exactly as before
    And a targeted debrief or a Swahili debrief is always judged on the eight behaviours

  # Unit: bot/tests/observe/debrief-judge-v10-switch.test.js, debrief-judge-v10-wiring.test.js
  @e2e @config-gated @unit-only @debrief @P1 @OBS170
  Scenario: The ten-behaviour switch can be on for named coaches only
    Given the ten-behaviour switch holds a list of coach accounts
    When a coach on the list records a debrief
    Then it is judged on the ten behaviours
    But a coach not on the list is judged on the eight behaviours as before

  # bd-lk7e3f.32.25.1: now and then the speech model writes one word or phrase over and over instead of what was said
  # (coaching.feature, COA150). A debrief is heard again in pieces too. Two adults cannot be told apart from one piece to
  # the next, so after that they stay "Speaker 1" and "Speaker 2" in the transcript.
  # @unit-only: the lane replays recorded transcripts, so no lane can make the speech model get stuck.
  # Unit: tests/coaching/bd-lk7e3f.32.25.1-stuck-transcript-audio-service.test.js
  @e2e @unit-only @debrief @P1 @OBS171
  Scenario: A debrief the speech model got stuck on is heard again in pieces, and my feedback is about what was said
    Given I have recorded a debrief with a teacher
    And its transcript is mostly one phrase written over and over
    When the bot hears the recording again in short pieces
    Then my feedback is built on what was said in the debrief
    And nobody in it is named as the coach or the teacher by guesswork

  # @unit-only: the lane replays recorded transcripts, so no lane can make the speech model get stuck.
  # Unit: tests/coaching/bd-lk7e3f.32.25.1-stuck-transcript-audio-service.test.js (it fails, with no transcript),
  # bot/tests/observe/bd-2kxxa3-debrief-transcription-failure.test.js (what I am told, and that it is tried again).
  @e2e @unit-only @debrief @negative @P2 @OBS172
  Scenario: When every try gives only a repeated phrase, I am told once that my debrief is not processed yet
    Given I have recorded a debrief with a teacher
    When every try gives one phrase written over and over
    Then I am told once that the recording could not be processed yet and that the bot keeps trying
    And I do not get feedback built on that transcript
