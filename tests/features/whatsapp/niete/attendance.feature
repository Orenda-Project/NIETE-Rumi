@whatsapp @ict @profile:niete @feature:attendance @persona:teacher
Feature: NIETE (ICT) WhatsApp bot — Attendance (teacher student-marking + principal teacher-marking)
  # Non-determinism: see .claude/qa/engine/bin/non-determinism-contract.md (assert contracts/shape; @content-driven answers resolved live).
  # ═══════════════════════════════════════════════════════════════════════════
  # STATUS: DRAFT (2026-08-04). Grounded in CODE (file:line from a full deep-map
  # of the attendance domain) but NOT driven live. Confirm exact bot copy via a
  # linked WhatsApp Web drive before dropping @wip @draft. Excluded from the
  # /niete-e2e safe subset by @wip until then.
  # ═══════════════════════════════════════════════════════════════════════════
  #
  # WHAT THIS IS. Two personas share the word "attendance", split by a ROLE FORK
  # (attendance-router.service.js, brand-new merge 118194a):
  #   • TEACHER  → marks STUDENT attendance (conversational / voice roll-call /
  #                tap-Flow) → a monthly Excel register (attendance-conversation +
  #                voice-attendance + attendance-flow + attendance-delivery).
  #   • PRINCIPAL→ marks TEACHER attendance (text roster, brand-new channel:
  #                teacher-attendance-conversation.service.js). The web Portal and
  #                WhatsApp both call the SAME saveAttendance() → identical Presence.
  # The @new tag marks the principal channel (shipped last week). None of this is
  # covered by the existing 55-scenario teacher suite.
  #
  # THE ROLE FORK (attendance-router.service.js, wired text-message.handler.js:2097):
  #   resolveAttendanceActor(user,{hasStudentClasses}) →
  #     PRINCIPAL_MARKS_TEACHERS  (principal, NO student classes)
  #     ASK                       (principal who ALSO owns student classes → ask)
  #     TEACHER_MARKS_STUDENTS    (teacher / any non-principal / unset role — safe default)
  #   SAFETY INVARIANT: a principal is NEVER silently routed into the student flow.
  #
  # GATING: role-based only (NOT feature-flagged). The tap-Flow and setup/edit
  # Flows are env-gated: ATTENDANCE_MARKING_FLOW_ID, ATTENDANCE_SETUP_FLOW_ID,
  # EDIT_CLASS_FLOW_ID (absent → text fallback). Two Redis session NAMESPACES that
  # must never collide: attendance:session:<uid> (student) vs
  # teacher-attendance:session:<uid> (principal).
  #
  # TEST ACCOUNTS: a throwaway TEACHER (with ≥1 student class) AND a throwaway
  # PRINCIPAL (users.role='principal' + users.school_id + teachers in the school).
  # @destructive scenarios write real attendance_sessions / teacher_attendance_records.
  #
  # DRIVING: tap-Flow = native Flow (real MCP click). Voice roll-call = a VOICE
  # note while AWAITING_VOICE_INPUT. Setup/edit rosters via Document/Flow.
  #
  # Scenarios grouped POSITIVE · EDGE · NEGATIVE. Tags: @flow · @voice · @new
  # (principal channel) · @role-fork · @excel · @config-gated · @destructive ·
  # @out-of-band (web convergence) · @wip @draft (all — pending a live drive).

  # ═══════════════════════════ POSITIVE — student marking (teacher) ═══════════════════════════

  @e2e @role-fork @P1 @ATT01
  Scenario: A teacher saying "attendance" enters the student-marking flow
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given the NIETE bot chat is open on a TEACHER account with a class
    When I send "attendance"
    Then the bot starts the student attendance flow (class / date / marking method)
    # attendance-detector.service.js:92 detectAttendanceIntent → role fork
    # (text-message.handler.js:2097) → TEACHER_MARKS_STUDENTS →
    # attendance-conversation.service.js:344 startAttendanceSession.

  @e2e @flow @P2 @ATT02
  Scenario: A teacher with no classes is sent the class-setup Flow
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given the NIETE bot chat is open on a TEACHER account with NO classes
    When I send "attendance"
    Then the bot sends the class-setup Flow ("Class Setup")
    # attendance-conversation.service.js — no classes → SEND_SETUP_FLOW (header
    # "Class Setup"), gated on ATTENDANCE_SETUP_FLOW_ID.

  @e2e @P2 @ATT03
  Scenario: A teacher with exactly one class goes straight to the marking method
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given the NIETE bot chat is open on a TEACHER account with one class
    When I send "attendance"
    Then the bot asks how I want to mark (voice / tap / everyone present)
    # attendance-conversation.service.js — one class → AWAITING_MARKING_METHOD.

  @e2e @content-driven @P2 @ATT04
  Scenario: A teacher with several classes is asked which class
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given the NIETE bot chat is open on a TEACHER account with multiple classes
    When I send "attendance"
    Then the bot lists the classes (roster contents resolved live) and I can pick one by number or by name
    # AWAITING_CLASS_SELECTION; handleClassSelection:620 (numeric OR fuzzy name).

  @e2e @excel @destructive @content-driven @P1 @ATT05
  Scenario: "Everyone present" produces the monthly register
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a teacher is at the marking-method step for a class
    When I choose "everyone present"
    Then the bot marks all students present and a monthly attendance register document is delivered (not asserting exact cell values / counts / dates)
    # handleEveryonePresent:765 ("everyone present"/"سب حاضر"/3) → GENERATE_ATTENDANCE
    # → attendance-delivery.service.js:37 processAndDeliver (cumulative monthly
    # register → R2 → WhatsApp document).

  @e2e @flow @excel @destructive @content-driven @P1 @new @ATT40
  Scenario: The register message names the children marked absent and on leave
    # @ATT40 was @ATT06b: an id with a letter suffix is not read as an id (check-scenario-coverage E-NOID), bd-kbo9h0.36.
    # Verified on mock (2026-12-30, run 20261230-1903-attendance-s17, commit ) — promoted by promote-auto
    Given a teacher chose the tap marking method for a class
    When I mark at least one student absent in the Flow and submit
    Then the register document's message says "Absent today:" followed by the names of the students I marked absent
    # ADDED 2026-12-04 (bd-zrdvmi.105, ICT Feedback sheet Attendance row 2): teachers forward this
    # message to parents; it carried counts only. attendance-register-delivery.service buildCaption +
    # attendance-caption-names.js; unit cover tests/attendance/register-caption-names.test.js.

  @e2e @flow @excel @destructive @content-driven @P1 @ATT06
  Scenario: Tap-to-mark marks the absentees and delivers the register
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a teacher chose the tap marking method for a class
    When I mark the absent students in the Flow and submit
    Then the bot confirms and a monthly Excel register document is delivered (not asserting exact cell values / counts / dates)
    And after the Flow closes the chat gets NOTHING else — in particular never "Thanks for your response! Type /menu to see what I can help you with."
    # UPDATED 2026-10-01 (Meta bill cut, NO3 / N2-O08): 1,461 saves a week were followed by that
    # English catch-all. The completion carries only what the PUBLISHED asset's SAVED Footer asks
    # for; production's asset predates the attendance_action tag, so the completion arrives as
    # { flow_token } alone and a teacher's bare "<userId>" token matched no rule. The teacher's
    # token is now "<userId>:student" (flow-type-detector reads it), which works whatever asset a
    # WABA holds. The in-Flow SAVED screen and the register document are the confirmation.
    # flow-response.handler.js:579 handleAttendanceMarkingFlow →
    # attendance-flow.handler.js:278 handleMarkingFlowSubmission (absent set vs all)
    # → processAndDeliver markingMethod:'tap'. Flow gated on ATTENDANCE_MARKING_FLOW_ID.

  @e2e @voice @destructive @content-driven @P1 @ATT07
  Scenario: A voice roll-call is transcribed into an attendance draft
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a teacher chose the voice marking method (AWAITING_VOICE_INPUT)
    When I send a voice note naming who is absent
    Then the bot produces an attendance draft to verify — a verification summary marking the named students absent (assert the draft's shape, not a fixed transcription)
    # voice-message.handler.js:132-192 → voice-attendance.service.js:54
    # processVoiceAttendance (Soniox transcription → GPT-4o-mini extraction →
    # generateAttendanceRecords; unmentioned students default present) →
    # AWAITING_VERIFICATION.

  @e2e @destructive @content-driven @P2 @ATT08
  Scenario: Confirming the verification delivers the register
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a teacher is at the attendance verification step
    When I reply "yes"
    Then the bot generates and a monthly register document is delivered (not asserting exact cell values / counts / dates)
    # handleVerificationResponse:963 — yes/confirm/ہاں → GENERATE_ATTENDANCE.

  @e2e @flow @P2 @ATT09
  Scenario: /add-class opens the class-setup Flow even when classes exist
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given the NIETE bot chat is open on a TEACHER account with existing classes
    When I send "add class"
    Then the bot opens the "Add New Class" setup Flow
    # attendance-detector.service.js:171 detectAddClassIntent →
    # text-message.handler.js:2066 (header "Add New Class", always fires).

  @e2e @flow @P2 @ATT10
  Scenario: Saving in the class manager (/class) is answered by its own screen, not the /menu catch-all
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a teacher opened the class manager with /class
    When I add a class and the Flow closes on its saved screen
    Then the chat gets no "Thanks for your response! Type /menu to see what I can help you with."
    # UPDATED 2026-10-01 (Meta bill cut, NO3 / N2-O08): the class manager's SAVED Footer completes
    # with an empty payload on every WABA, so its completion fell to the catch-all (89 a week). Every
    # sender now builds the token "<userId>:classes" (class-entry.service.js classManagerFlowToken);
    # flow-type-detector names it class_manager and the webhook only logs it.

  @unit-only @e2e @wip @flow @P1 @ATT11
  Scenario: A second paste that overlaps a longer paste on the same class still enrols every child
    # @unit-only: needs two devices saving overlapping pastes into one class at the same moment; the lane drives one Flow at a time. Unit: tests/classes/add-students-long-race.test.js
    Given a teacher's class is part-way through a 20-child paste saved from another device
    When the teacher saves a second paste of 5 children in the class manager (/class)
    Then all 5 children are enrolled with roll numbers no other child holds
    And no list number is left empty between them
    And no inactive students rows are left behind by the clash retries
    # class.service.js addParsedStudents: a roll clash re-tries the ENROLMENT only (one students
    # row per child): a 50-300 ms jitter, a re-read, max roll + 1 again, up to 20 tries per child
    # and 3 s of waiting per paste (Flow data_exchange times out at ~10 s). Only past that does a
    # child leap (max + 2, + 4 ...), so contention alone never fails a paste. Nothing is renumbered.
    # Mock: tests/classes/add-students-long-race.test.js. Flow screens are emulated on the mock lane.

  @unit-only @e2e @wip @flow @P1 @ATT12
  Scenario: A paste that could not be added is named on the saved screen, never "nothing changed"
    # @unit-only: needs an enrolment that fails part-way (a roll clash past every retry); nothing on the lane can force that inside the class-manager save. Unit: tests/classes/roster-add-failure-named.test.js
    Given a teacher saves a paste in the class manager (/class) and some children could not be enrolled
    When the Flow lands on its saved screen
    Then the heading says not everything was saved
    And the detail names how many children could not be added and asks the teacher to paste them again, in the teacher's language
    # class-manager-endpoint.js ROSTER save: classStudentsNotAdded / classStudentsAddFailed and
    # classStudentsNotAddedHeading (en + ur) on the existing SAVED fields; classNoChanges only when
    # nothing was asked for. Mock: tests/classes/roster-add-failure-named.test.js.

  @obsolete @e2e @wip @flow @P2 @ATT13
  Scenario: /edit-class opens the roster editor
    # OBSOLETE 2026-12-01 (bd-kbo9h0.20): no "edit class" trigger exists any more (edit-class-trigger.js is gone); the roster is edited inside /class. Kept (not deleted) for the audit trail.
    Given the NIETE bot chat is open on a TEACHER account with a class
    When I send "edit class"
    Then the bot opens the roster editor for that class (or asks which class if several)
    # edit-class-trigger.js → text-message.handler.js:1740 (one class → Flow;
    # multiple → buttons edit_class_<id>, resolved whatsapp-bot.js:1018). Gated on
    # EDIT_CLASS_FLOW_ID. edit-class-endpoint.js ROSTER_VIEW → add/remove/edit.

  # ═══════════════════════ POSITIVE — teacher marking (PRINCIPAL, NEW) ═══════════════════════

  @e2e @new @role-fork @content-driven @P1 @ATT14
  Scenario: A principal without student classes marks teacher attendance
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given the NIETE bot chat is open on a PRINCIPAL account (no student classes) whose school has teachers
    When I send "attendance"
    Then the bot shows the school's numbered teacher roster to mark (roster contents resolved live; identify teachers by index/role, not by name)
    # attendance-router.service.js resolveAttendanceActor → PRINCIPAL_MARKS_TEACHERS
    # → teacher-attendance-conversation.service.js:126 startSession
    # (generateMarkingMessage, numbered roster, EN/UR). Redis namespace
    # teacher-attendance:session:<uid> (never collides with the student flow).

  @e2e @new @P2 @ATT15
  Scenario: A principal marks everyone present
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a principal is at the teacher-marking step
    When I reply "all"
    Then all teachers are marked present and the bot asks me to verify
    # parseMarkingInput:103 — all/0/سب حاضر = everyone present → AWAITING_VERIFICATION.

  @e2e @new @P1 @ATT16
  Scenario: A principal marks specific teachers absent
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a principal is at the teacher-marking step with a numbered roster
    When I reply "2,5"
    Then teachers 2 and 5 are marked absent and the bot asks me to verify
    # parseMarkingInput:103 — comma indices = absent → handleMarkingInput:169.

  @obsolete @e2e @wip @new @P1 @ATT17
  Scenario: A principal marks a teacher on leave and picks the leave type
    # OBSOLETE 2026-12-01 (bd-kbo9h0.20): the leave TYPE step was removed on purpose (bd-2729: Present / Absent / Leave only; leave_type is written NULL). Kept (not deleted) for the audit trail.
    Given a principal is at the teacher-marking step
    When I reply "3L"
    Then the bot asks the leave type for teacher 3 (casual / sick / official)
    And picking a type records it against that teacher
    # parseMarkingInput — "3L" queues a leave → AWAITING_LEAVE_TYPE per teacher;
    # handleLeaveTypeInput:215 (casual/sick/official via 1/2/3 or names);
    # teacher-attendance.service.js:67 parseLeaveType. Leave requires a type
    # (re-validated in the repo — never silently dropped).

  @e2e @new @destructive @P1 @ATT18
  Scenario: Confirming persists teacher attendance (one upsert per teacher)
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a principal has marked the teacher roster and reached verification
    When I reply "yes"
    Then the bot persists the attendance and confirms
    # handleVerification:275 yes/confirm/ہاں → persist;
    # teacher-attendance.service.js:89 persistMarkedAttendance — ONE
    # repository.saveAttendance() upsert per teacher (UNIQUE teacher_id,date).

  @e2e @new @out-of-band @P2 @ATT19
  Scenario: WhatsApp and the web Portal show the same teacher presence
    # Verified on mock (2026-12-30, run 20261230-1903-attendance-s17, commit ) — promoted by promote-auto
    Given a principal has marked teacher attendance via WhatsApp
    When the same school's presence is read from the Portal attendance API
    Then the Presence numbers match exactly
    # Both channels call the SAME saveAttendance() + computePresence
    # (dashboard/services/attendance-repository.service.js); asserted by
    # teacher-attendance-convergence.test.js. @out-of-band: verify via the portal API / DB.

  # ═══════════════════════════════ EDGE cases ══════════════════════════════════

  @e2e @role-fork @edge @P2 @ATT20
  Scenario: Roman-Urdu and Urdu attendance keywords all trigger
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given the NIETE bot chat is open on a TEACHER account
    When I send "hazri" (and, separately, "حاضری" / "roll call" / "/attendance")
    Then each opens the attendance flow
    # attendance-detector.service.js:92 high-confidence: attendance, roll call,
    # /attendance, حاضری, hazri/haazri/haziri/hajri (substring, case-insensitive).

  # RESYNCED 2026-10-02 — the three scenarios below are the CURRENT shape. The
  # "teachers or students?" question described here used to be the FIRST thing a
  # principal was asked (Redis attendance:actor-choice, numbered "1. Teachers /
  # 2. Students"); bd-43520 removed it entirely and sent every principal to the
  # staff register. It is back, for principals who OWN an active class only, as
  # the SECOND of two reply-button questions — because /roster can now name a
  # principal the class teacher of a class, and the old fork made its "the class
  # teacher can see them in their attendance now" a false promise.
  #
  # Order is load-bearing: tap-or-voice is asked FIRST because it is the question
  # people answer by typing ("voice"), and the register answer travels in the
  # second question's own button ids (att_register_<staff|class>_<tap|voice>).

  @e2e @new @role-fork @edge @P1 @ATT21
  Scenario: A principal who also owns a class is asked tap-or-voice WITHOUT a register named
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given the NIETE bot chat is open on a PRINCIPAL account that ALSO owns an active class
    When I send "attendance"
    Then the bot asks how I want to mark — by tapping or by voice note — and does NOT call it teacher attendance
    # attendance-router.service.js route() → loadClasses() non-empty →
    # askMethod('either') → ASK_METHOD, copy key attendanceAskMethodEither.
    # A principal who owns NO class still gets attendanceAskMethodTeacher.

  @e2e @new @role-fork @edge @P1 @ATT22
  Scenario: Answering tap-or-voice then asks WHICH register
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a principal who owns a class was asked how to mark
    When I tap "Mark by tapping"
    Then the bot asks whose register it is, offering "My teachers" and "My class"
    # resolveMethodChoice → loadClasses() non-empty → askRegister('tap') →
    # ASK_REGISTER with att_register_staff_tap / att_register_class_tap.

  @e2e @new @role-fork @edge @P1 @ATT23
  Scenario: Choosing "My class" opens the student register for the principal
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a principal who owns a class was asked whose register it is
    When I tap "My class"
    Then the bot opens the attendance marking Flow on the class picker, exactly as a teacher gets it
    # resolveRegisterChoice → OPEN_REGISTER, flowToken "<userId>:student".
    # "My teachers" is unchanged: MARK_TEACHERS, "<userId>:teacher:<schoolId>".

  @obsolete @e2e @wip @new @role-fork @edge @P3 @ATT24
  Scenario: The role fork tolerates casing and whitespace
    # OBSOLETE 2026-12-01 (bd-kbo9h0.20): its precondition cannot exist: users_role_check admits only teacher | principal | coach | unregistered, so a padded or mixed-case role is refused at write. Kept (not deleted) for the audit trail.
    Given a principal whose users.role is stored as " PRINCIPAL " (mixed case, padded)
    When I send "attendance"
    Then I am still forked to the teacher-marking channel (not the student flow)
    # attendance-router.service.js:34 isPrincipal — role.trim().toLowerCase()==='principal'.

  @obsolete @e2e @wip @edge @P3 @ATT25
  Scenario: A teacher can resume a recent unfinished attendance session
    # OBSOLETE 2026-12-01 (bd-kbo9h0.20): there is no session recovery any more: "attendance" asks the method question again; the marking Flow keeps its own state for 30 min. Kept (not deleted) for the audit trail.
    Given a teacher started but did not finish an attendance session under 30 minutes ago
    When I send "attendance" again
    Then the bot offers to resume the session or start fresh
    # attendance-conversation.service.js:203 handleSessionRecovery (<30min, not completed).

  @e2e @wip @voice @edge @content-driven @P3 @ATT26
  Scenario: Voice roll-call understands "everyone except" phrasing
    Given a teacher is at the voice marking step
    When my voice note says everyone is present except two named students
    Then only those two are marked absent (assert the relationship in the draft, not a fixed transcription)
    # voice-attendance.service.js extraction + generateAttendanceRecords:356
    # (unmentioned default present); parseAttendanceKeyword:308 checks absent
    # BEFORE present ("غیر حاضر" contains "حاضر").

  @e2e @excel @edge @P2 @ATT27
  Scenario: Recording the same class/date/session twice is caught
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a teacher already recorded attendance for a class on a date+session
    When the same session is submitted again
    Then the bot says it is already recorded rather than duplicating it
    # attendance-delivery.service.js checkExistingSession (list+date+sessionType)
    # → friendly "already recorded".

  @unit-only @e2e @wip @excel @new @edge @destructive @P1 @ATT28
  Scenario: Two registers with the same file name, delivered at once, each reach their own school
    # @unit-only: needs two principals at different schools saving in the same second so their same-named registers race on disk. Unit: tests/attendance/register-delivery-temp-race.test.js
    Given two principals at different schools whose monthly registers carry the same file name
    When both save attendance within the same second
    Then each principal receives the register of their own school — never the other school's names or marks
    # ADDED 2026-10-05 (bd-c00np). formatMonthlyFileName carries no school
    # ("Attendance_Grade_5_A_September_2026.xlsx"; a staff register is named for the school's NAME),
    # and sendDocument's upload reads the temp file lazily, after the connection is up. Written to
    # TEMP_DIR/<fileName>, the second delivery overwrote the first one's file before it was read and
    # the first principal got the other school's register, both logging success (production: 9 same-name
    # deliveries to different recipients within 1 s, Sept 2026). attendance-register-delivery.service.js
    # deliverRegister now writes into its own fs.mkdtempSync(TEMP_DIR/reg-) per delivery. Live check:
    # the "✅ Register delivered" log carries bufferSha256 + fileSha256 — equal on every row.
    # Racing two real principals to the second is not drivable by hand; the proof is jest —
    # tests/attendance/register-delivery-temp-race.test.js (real deliverRegister + real sendDocument,
    # Graph API faked to read the upload stream 200 ms late).

  @obsolete @e2e @wip @edge @P3 @ATT29
  Scenario: "Edit" at verification returns to marking
    # OBSOLETE 2026-12-01 (bd-kbo9h0.20): verification is the Flow's CONFIRM screen; there is no typed "edit" step (going back is the client's back arrow). Kept (not deleted) for the audit trail.
    Given a teacher (or principal) is at the verification step
    When I reply "edit"
    Then the bot returns me to the marking step with my current marks
    # student: handleVerificationResponse:963 'edit' → re-send marking Flow with
    # prefilledAbsent. principal: handleVerification:275 'edit' → back to marking.

  @e2e @new @edge @destructive @P2 @ATT30
  Scenario: A teacher whose old account was merged appears once on my staff register
    # Verified on mock (2026-12-30, run 20261230-1903-attendance-s17, commit ) — promoted by promote-auto
    Given the NIETE bot chat is open on a PRINCIPAL account whose school has teachers
    And a teacher at my school had her old account merged into her current one
    When I open my staff register and save it with everyone present
    Then she appears once on the register
    And her attendance is saved once, on her current account
    # ADDED 2026-11-10 (bd-apnnh2.15). The rule of observe.feature @OBS76: a merged account is in nobody's list.
    # The retired account (users.deleted_at set, its number merged:<id>) keeps its school and role, so the staff
    # register (attendance-write loadStaffRoster) listed it as a second copy of her, and because marking is by
    # exception, saving the register marked that copy present too. The same list feeds the voice roll-call and
    # the monthly register. The other lists of a school's teachers skip it as well: the class-teacher picker on
    # /roster (roster-flow-endpoint teachersFor) and the principal's teacher attendance on the portal
    # (attendance-repository getTeachersBySchool). Unit: tests/identity/bd-apnnh2.15-lists-skip-retired.test.js.
    # No driver: attendance has none yet (every scenario here is @wip @draft), so it is hand-driven by name.

  # ═════════════════════════════════ NEGATIVE ══════════════════════════════════

  @obsolete @e2e @wip @voice @negative @P2 @ATT31
  Scenario: Text sent while awaiting a voice roll-call is redirected
    # OBSOLETE 2026-12-01 (bd-kbo9h0.20): text is no longer intercepted while the voice wait is armed; it goes on to the general handlers and the wait stays armed. Kept (not deleted) for the audit trail.
    Given a teacher is at the voice marking step (AWAITING_VOICE_INPUT)
    When I send a text message instead of a voice note
    Then the bot asks me to send a voice note (or reply "2" to switch to tap)
    # text-message.handler.js:1899 — text in AWAITING_VOICE_INPUT → prompt.

  @e2e @wip @flow @negative @config-gated @P2 @ATT32
  Scenario: Tap marking falls back to text when the marking Flow is unset
    Given ATTENDANCE_MARKING_FLOW_ID is unset on the runtime
    When a teacher chooses the tap marking method
    Then the bot falls back to text and tells the teacher to use voice
    # attendance-flow / flow-type-detector: empty ATTENDANCE_MARKING_FLOW_ID → text fallback.

  @e2e @wip @negative @destructive @P2 @ATT33
  Scenario: A class deleted mid-flow is reported, not silently dropped
    Given a teacher is mid-attendance for a class that is then deleted
    When the marking is submitted
    Then the bot says the class no longer exists
    # attendance-flow.handler.js validates the listId still exists (class-deleted
    # guard) before delivery → session cleared, told loudly.

  @e2e @new @negative @P2 @ATT34
  Scenario: A principal with no school on file is told setup is needed
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given the NIETE bot chat is open on a PRINCIPAL account with no school_id
    When I send "attendance"
    Then the bot reports that no school is set up for teacher attendance
    # teacher-attendance-conversation.service.js:126 startSession guards NO_SCHOOL
    # (no user.school_id).

  @e2e @new @negative @P2 @ATT35
  Scenario: A principal whose school has no teachers is told there is nothing to mark
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a PRINCIPAL account whose school has no teachers on file
    When I send "attendance"
    Then the bot reports there are no teachers to mark
    # startSession guards NO_TEACHERS (repository.getTeachersBySchool empty).

  @e2e @wip @new @negative @P3 @ATT36
  Scenario: An out-of-range teacher number is rejected, not misapplied
    Given a principal is at the teacher-marking step with N teachers
    When I reply with an index greater than N (e.g. "99")
    Then the bot surfaces a parse/range error and re-asks
    # parseMarkingInput:103 — range/parse errors surfaced (not silently applied).

  @e2e @new @role-fork @negative @P1 @ATT37
  Scenario: A principal is never silently marked into the student flow
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given the NIETE bot chat is open on a PRINCIPAL account
    When I send "attendance"
    Then I am routed to teacher-marking or asked whose register it is — never straight into student marking
    # attendance-router.service.js safety invariant (exhaustively unit-tested):
    # a principal reaches MARK_TEACHERS / AWAIT_VOICE(teacher), or ASK_REGISTER
    # when they own a class. Never OPEN_REGISTER without having said "My class".

  @e2e @new @role-fork @negative @P2 @ATT38
  Scenario: A class-register button tapped after the class is gone falls back to staff
    # Verified on mock (2026-12-08, run 20261208-051329-ceda0e7-mock, commit ceda0e7) — promoted by hand, bd-kbo9h0.31.18 (the feature was parked as a whole)
    Given a principal was offered "My class" and the class has since been handed to someone else
    When I tap "My class"
    Then the bot opens the staff register rather than a class register that is no longer mine
    # resolveRegisterChoice re-reads the user AND the classes: a reply button is a
    # durable artifact on a handset, so the id is never trusted on its own.

  @unit-only @e2e @wip @flow @negative @P2 @ATT39
  Scenario: A register photo is still read when the usual reader is unavailable
    # parked: held by the unit test below; no lane can make the AI supplier refuse one model and serve another
    # @unit-only: needs the AI supplier to refuse one model and serve another in the same read; the lane replays recorded answers and cannot force that. Unit: tests/roster/roster-extraction-backup.test.js
    Given a coach has sent a clear photo of a class register in the class list Flow (/roster)
    And the AI model that usually reads it is withdrawn, down or rate limited
    When the photo is read
    Then the children's names from the page are shown for review, read by the backup model
    And the coach is not told "That photo could not be read"
    # ADDED 2026-12-28 (bd-lk7e3f.32.18.1). Until then roster.extract had no working backup: the registry named one
    # and roster-extraction.service.js never passed it, so a withdrawn model sent the coach to retake a photo that was
    # fine. An answer the reader cannot parse is NOT handed to the backup; it is still reported on that page.
