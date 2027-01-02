@whatsapp @ict @profile:niete @feature:status @persona:teacher
Feature: NIETE (ICT) WhatsApp bot — /status (what's running + cancel)
  # Non-determinism: see .claude/qa/engine/bin/non-determinism-contract.md (assert contracts/shape; @content-driven answers resolved live).
  # ICT-region only. Driven from a linked WhatsApp Web session via Chrome MCP.
  # /status is a cross-feature snapshot: "what do I have in flight, and stop any of it."
  # In-flight work is probed by teacher-state.service.js: coaching (non-terminal, last hour),
  # lesson-plan (pending/processing/extracting), video, reading, and the conversation store
  # (registration / lesson-plan / attendance flows mid-way). Opening the menu is a GLANCE,
  # not work — it is never counted and never listed (PR #801, 2026-09-08).
  #
  # SINCE PR #801 (2026-09-08) THE COMMAND ASKS WHAT IS RUNNING BEFORE IT SENDS ANYTHING:
  #   nothing running   -> a plain chat reply, in the teacher's language, on EVERY environment,
  #                        whether or not the status Flow is published. Before this the Flow
  #                        flashed open and shut on its terminal screen and the chat said nothing.
  #   something running -> the surface is PER-ENVIRONMENT, as before — check which one you are on:
  #     PROD    (verified 2026-08-04): STATUS_FLOW_ID effectively UNSET -> plain-TEXT list
  #             "Running for you: • …". (The repo .env shows it set; the prod runtime differs —
  #             same template-vs-runtime gap as /portal, LP, registration.)
  #     STAGING (verified 2026-08-24, live drive): STATUS_FLOW_ID IS SET -> the Flow card
  #             "What's running / See everything you have in flight — and stop any of it. /
  #             Powered by NIETE" + an "Open status" CTA; the listing lives INSIDE the Flow.
  #   probe failed      -> never reported as "nothing running": the Flow opens anyway (or, with no
  #                        Flow published, "I couldn't check what's running just now…"). Not drivable
  #                        from WhatsApp — covered by tests/status/status-command.test.js.
  # Grouped POSITIVE · RULES · NEGATIVE · EDGE.

  # ═══════════════════════════ POSITIVE (happy path) ═══════════════════════════

  @e2e @P1 @STA01
  Scenario: /status lists the teacher's in-flight work
    Given the NIETE bot chat is open
    And I have a coaching analysis running
    When I send "/status"
    Then the bot shows what is running — where the status Flow is published, the "What's running" card whose list names the item; otherwise a text reply starting "Running for you:" that lists it
    And the currently-active job appears listed by role (a coaching/LP item), not as a fixed list or fixed count
    # Non-deterministic: WHICH in-flight items are listed and their counts depend on
    # what is actually running for this account (contract §"status": which in-flight
    # items · counts). Assert the surface + that the observed active job (identified by
    # role, e.g. coaching or lesson-plan) is present — never a pinned bullet list or a
    # fixed number of items.
    # Verified live on PROD (2026-08-04): with a coaching analysis in flight, /status
    # returned "Running for you: • Coaching session in progress." (text path). On STAGING
    # the same state opens the "What's running" Flow (verified 2026-08-24). Updated
    # 2026-09-08 (PR #801 sync): the Then used to name only the text template, which
    # could not pass on staging even when the feature worked.

  @e2e @P1 @copy @STA05
  Scenario: /status with nothing running answers in the chat and does not open the Flow
    Given the NIETE bot chat is open
    And I have nothing in flight
    When I send "/status"
    Then the bot replies in the chat "Nothing's running right now. Send /menu to start something."
    And no "What's running" card with an "Open status" button is sent
    # PR #801. The probe now runs BEFORE the Flow CTA, so an empty store is
    # answered in words on every environment. Before: the CTA went out unconditionally,
    # the Flow's INIT returned a terminal screen for an empty store and flashed shut, and
    # the chat stayed silent — "a tap, a flicker, and silence". The reply points at /menu
    # rather than naming features (the old inline copy advertised a reading assessment
    # NIETE does not offer).

  # ═══════════════════════ RULES · valid variations ════════════════════════════

  @e2e @P2 @copy @language @STA06
  Scenario: The nothing-running answer is in the teacher's language
    Given the NIETE bot chat is open
    And my account language is Urdu
    And I have nothing in flight
    When I send "/status"
    Then the bot replies in the chat "اس وقت کچھ نہیں چل رہا۔ کچھ شروع کرنے کے لیے /menu بھیجیں۔"
    # Same string catalog entry as the English reply, resolved per preferred_language.
    # Language is LOCKED once chosen (language.feature), so this needs an Urdu account;
    # the shared English driver reports BLOCKED (state), not FAIL.

  @e2e @P2 @STA07
  Scenario: Opening the menu is a glance, not work — /status right after /menu still says nothing is running
    Given the NIETE bot chat is open
    And I have nothing in flight
    When I send "/menu"
    And I send "/status"
    Then the bot replies in the chat "Nothing's running right now. Send /menu to start something."
    And nothing about the menu is listed as running or offered to be stopped
    # PR #801: the menu wait lasts an hour and used to count as work in flight — /status
    # said "You have 1 thing running" and offered to Stop something the teacher never
    # started. Both store questions ("is she busy?" / "what is running?") now read ONE
    # glance list so they cannot drift apart again.

  @e2e @P2 @STA08
  Scenario: An in-flight item is named in plain words, never as an internal identifier
    Given the NIETE bot chat is open as a principal
    And I am part-way through marking an attendance register
    When I send "/status"
    Then the running item is named in words (e.g. "attendance marking")
    And no identifier with underscores appears anywhere in the status reply
    # PR #801: flows outside the resumable set rendered their raw id — a principal
    # mid-register read "Continue: attendance_marking", the exact thing the resume
    # header forbids. The fallback is now a plain de-snaked title; proper bilingual
    # names come with the decision on whether those flows should be resumable at all.
    # Driven on the mock lane (2026-10-06): the driver becomes a principal linked to a seeded E2E
    # school and sends /attendance, which parks on `attendance_method` — not in TASK_LABEL, so de-snaked.

  # ═══════════════════════════════ NEGATIVE ═════════════════════════════════════

  @e2e @menu @negative @content-driven @P3 @STA03
  Scenario: A bare "status" (no slash) does not open the status surface
    Given the NIETE bot chat is open
    When I send "status"
    Then the bot does NOT show the status surface (assert shape: no "Running for you:" / "Nothing's running right now." / "What's running" card)
    And the reply is conversational AI free-text (resolved live — relevance/shape, not wording)
    # @content-driven: the fall-through reply is AI free-text, so assert the SHAPE
    # (the status surface is absent), never its wording. The /^\/status\b/i regex
    # requires the leading slash; a bare "status" falls through to the AI/general
    # handler (same contrast as bare "menu" vs "/menu").

  # ═══════════════════════════════ EDGE cases ══════════════════════════════════

  @e2e @edge @P3 @STA02
  Scenario: /status is case-insensitive and tolerates trailing text
    Given the NIETE bot chat is open
    When I send "/STATUS now"
    Then the bot replies with the same status surface as "/status"
    # The command matches /^\/status\b/i — case-insensitive, word-boundary, so
    # "/Status", "/STATUS", "/status now" all trigger it.

  @e2e @P3 @STA04
  Scenario: /status lists multiple concurrent items
    Given the NIETE bot chat is open
    And I have more than one kind of work in flight (e.g. a lesson plan AND a video)
    When I send "/status"
    Then every in-flight item is listed on the status surface (inside the Flow where it is published, under "Running for you:" otherwise)
    # teacher-state.service.js listActiveResources probes quizzes + coaching +
    # lesson-plan + the conversation store + reading (Redis) + training
    # independently, and lists all non-empty ones. There is no `video` probe —
    # that entry sat in this comment for a while and was never in the code.

  # ── Teacher training ───────────────────────────────────────────────────────
  # Training keeps its progress in its own table and never touched the
  # conversation store, so /status could not see a teacher part-way through a
  # quiz at all: the question she stopped on is recorded, and the surface built
  # to answer "what is running" said nothing.

  @e2e @training @P2 @STA09
  Scenario: A training quiz in progress is reported as running, in the chat
    Given the NIETE bot chat is open
    And I have answered at least one question of a training quiz and not finished it
    And I have nothing else in flight
    When I send "/status"
    Then the bot answers in the chat and names the training quiz
    And the line names the question I am on out of the total
    And no "What's running" card is sent
    # A training quiz cannot be stopped from /status, and the Flow's only verb is
    # Stop — so with nothing else running the Flow would open on a screen whose
    # one button is "Done — close". decideStatusReply routes an all-unstoppable
    # list to the chat instead. This is the common case, not a corner: every
    # teacher the probe surfaces has training as her only in-flight work.
    # teacher-state.service.js listActiveResources: training_assessment_attempts
    # where status='in_progress' AND completed_at IS NULL AND last_activity_at is
    # within six hours — the same TTL the coaching step uses for "stepped away,
    # may come back". Served by the existing partial index idx_taa_abandon_sweep.

  @e2e @training @P2 @STA10
  Scenario: Alongside stoppable work, the training quiz is shown but not offered as a row
    Given the NIETE bot chat is open
    And I have a training quiz in progress
    And I also have a classroom coaching session waiting, which CAN be stopped
    When I send "/status" and open the "What's running" card
    Then both are counted in the summary of what is running
    And rows are offered to continue or stop the coaching session
    But no row is offered for the training quiz, so I cannot stop it from here
    # The item carries `summaryOnly` and buildMainScreen filters those out of
    # `resources`. Stopping a half-finished quiz would discard her answers;
    # training is resumed with /training instead. Because no row id is emitted,
    # parseResourceId and cancelResource stay untouched — no tap can be dropped.

  @e2e @training @negative @P2 @STA11
  Scenario: A training quiz I have already finished is not reported as running
    Given the NIETE bot chat is open
    And I have just finished a training quiz
    And I have nothing else in flight
    When I send "/status"
    Then the bot replies in the chat that nothing is running
    # The probe requires status='in_progress' AND completed_at IS NULL. An attempt
    # keeps its last_activity_at when it finishes, so recency alone would report a
    # quiz she passed minutes ago as still running.

  @e2e @lesson-plan @P1 @STA12
  Scenario: A 6-12 lesson plan being prepared is reported as running
    Given the NIETE bot chat is open
    And I have asked for a grade 6-12 lesson plan and it is still being prepared
    And I have nothing else in flight
    When I send "/status"
    Then the bot answers in the chat and names the lesson I asked for
    And no row is offered to stop it
    # THE MOST COMMON WAIT THERE IS, AND /status COULD NOT SEE IT. The probe read
    # `lesson_plan_requests`; the 6-12 Flow picker never writes there. Seven days
    # of production: 18,196 rows written by the path a teacher uses against 25 in
    # the table /status was reading. listActiveResources now reads the 6-12 path's
    # own in-flight state instead of adding a second writer — a render row per
    # (segment, language, template version), 'authoring' until the PDF exists.
    # Named from the segment's menu_title, which is the same wording the picker
    # showed her; with no segment row it degrades to a bare "Lesson plan" rather
    # than rendering undefined.
    # Listed, never offered: one render serves every teacher queued on the same
    # lesson, so a Stop tap would discard work other teachers are waiting for. The
    # item carries `summaryOnly`, exactly as a training quiz does.

  @e2e @lesson-plan @negative @P2 @STA13
  Scenario: A lesson plan that has already arrived is not reported as running
    Given the NIETE bot chat is open
    And the grade 6-12 lesson plan I asked for has already been delivered to me
    And I have nothing else in flight
    When I send "/status"
    Then the bot replies in the chat that nothing is running
    # The render row survives delivery — that is the point of it, every teacher
    # after the first is served from it — so the probe is bounded on
    # status='authoring'. Without that clause "what is running" would become
    # "every lesson plan you have ever been sent". A render is also bounded to
    # thirty minutes: one still 'authoring' hours later is a stranded run the
    # sweeper has not reached, not work she is waiting on.

  @e2e @lesson-plan @negative @P1 @STA14
  Scenario: A lesson plan another teacher is waiting on is never reported as mine
    Given the NIETE bot chat is open
    And another teacher has a grade 6-12 lesson plan being prepared
    And I have nothing in flight myself
    When I send "/status"
    Then the bot replies in the chat that nothing is running
    And that teacher's lesson is not named to me
    # 'authoring' is a DEPLOYMENT-WIDE state, not a per-teacher one. The probe is
    # filtered on the render's `waiters` array containing my own user id, which is
    # what keeps one teacher's screen to her own work. `waiters` rather than
    # `requested_by` because a teacher who taps a lesson already being authored is
    # appended to that list and never becomes the requester, though she is waiting
    # just as much — and the claim path writes the requester into `waiters` too,
    # so one clause covers both.

  # ═══════════════════════ SCHEDULED REMINDERS (the recovery sweep) ═══════════════════════

  @e2e @config-gated @negative @P1 @STA15
  Scenario: A teacher who stops answering the reflection questions gets ONE reminder, not one per worker
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And the runtime has COACHING_REMINDER_MINUTES=2
    And my coaching analysis has asked me its reflection question
    When I do not answer for the reminder window and the recovery sweep runs
    Then I receive exactly one "You have an incomplete coaching session" message with "Continue Now" and "Get Report Now"
    And no second copy of it arrives on the next sweep
    # stale-session.worker.js runs inside every copy of sqs-worker.js (one per replica
    # plus the video worker), and their 15-minute ticks line up after a deploy. Each
    # copy used to read "not reminded yet", send, then write — so every copy that read
    # before the first write sent its own: a median of ten identical reminders per
    # teacher in production. Each row is now claimed with a conditional update before
    # anything is sent (same for the 12-hour auto-complete notice and the
    # confirmation-gate notice). Staging must run 2+ worker replicas for this to be a
    # real test; with one copy it passes either way.

  # ADDED 2027-01-02 (bd-ehz254.69): a lesson that died mid-processing counted as "active" for ever, so the sweep skipped every
  # later lesson of that teacher. The report half is coaching COA151. Unit: tests/workers/stale-session-dead-sibling.test.js.
  # parked: needs a row whose updated_at is more than a day old, which the mock lane has no step to seed; the unit test drives the sweep.
  @e2e @wip @draft @unit-only @config-gated @P2 @STA17
  Scenario: An old lesson that got stuck does not hold back the reminder on my newer lesson
    Given the NIETE bot chat is open
    And one of my lessons got stuck while it was being processed more than 24 hours ago
    And my newer lesson has asked me its reflection question
    When I do not answer for the reminder window and the recovery sweep runs
    Then I receive one "You have an incomplete coaching session" message for the newer lesson
    And the stuck lesson brings no message

  # ── The stuck-session watchdog and portal observations (bd-5rz1v.6) ────────

  @e2e @config-gated @negative @P2 @STA16
  Scenario: A stuck portal observation is retried and failed without a WhatsApp message to the coach
    Given a coach's observation started in the portal has stopped moving mid-analysis
    When the recovery sweep finds it a second time
    Then the observation is marked failed and shows as stopped in the portal
    And the coach receives no WhatsApp message about it
    But a stuck WhatsApp observation still tells the coach on WhatsApp
