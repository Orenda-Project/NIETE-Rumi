@whatsapp @ict @profile:niete @feature:language @persona:teacher
Feature: NIETE (ICT) — Language: selection, the one-writer guarantee, and propagation across every flow
  # The language feature for the NIETE (ICT / Islamabad) WhatsApp bot, driven from a linked
  # WhatsApp Web session via Chrome MCP against the NIETE bot. ICT serves exactly TWO
  # languages: Urdu and English (Urdu is the offered default — ICT teaching is Urdu-medium;
  # English is the emergency floor).
  #
  # ─────────────────────────── GROUNDED ON `develop` (OPS-118) ───────────────────────────
  # This spec is code-grounded on the NIETE-Rumi `develop` branch @ 98bd9b2 — the Language
  # Unification workstream (OPS-118, promoted develop→main, live in prod 2026-08-10 14:54 UTC).
  # It SUPERSEDES the pre-unification language scenarios (the old /language picker offered 10
  # hardcoded languages incl. an "Auto-detect" row — finding F3 — both now REMOVED on develop).
  # These scenarios are NOT yet driven live on develop; drive them on the staging target
  # (923222482222) per the suite rule, then drop @wip/@draft and add a `Verified live` note.
  #
  # ─────────────────────────── The five design decisions (OPS-118) ──────────────────────
  #  D1 ONE WRITER   — setUserLanguage() (language-cache.js:127) is the ONLY path that may
  #                    change a stored language. It validates against the offer (isOffered
  #                    guard :142), sets the lock, busts both Redis keys. A voice note can no
  #                    longer overwrite a teacher's choice. (This is the headline — section B.)
  #  D2 ONE REGISTRY — the OFFER (what she may be shown) is exactly {ur,en} (languages.js
  #                    LANGUAGE_OFFER); RECOGNITION (what we can detect/transcribe) stays
  #                    broader on purpose so telemetry can record an off-market leak.
  #  D3 TWO TERRITORIES — content bound for her CLASSROOM (a lesson plan) freezes its language
  #                    at job-enqueue time; text addressed to HER (notification, caption,
  #                    prompt) reads the CURRENT preference at send time.
  #  D4 TWO FLOORS   — offerDefaultLanguage()='ur' (what a new teacher is offered first);
  #                    DEFAULT_LANGUAGE='en' (emergency floor when nothing is determinable).
  #  D5 ONE CLAMP    — clampLanguage(lang,offered) is the single funnel; it LOGS the original
  #                    alongside the clamped value so an off-market code stays visible.
  #
  # ─────────────────────────── Handling non-determinism (READ FIRST) ────────────────────
  # See ../../../.claude/qa/engine/bin/non-determinism-contract.md. FIXED strings (@copy) are
  # pinned exactly; the language a surface renders IN is asserted by SHAPE ("renders in Urdu /
  # RTL Perso-Arabic script"), never by pinning a full sentence copywriters may reword. Where a
  # scenario proves persistence, read state back from the DB (users.preferred_language /
  # users.language_locked), not just the reply. AI-reply language is model-driven → assert the
  # script/language, not the wording.
  #
  # Tags: @acceptance = a step of the OPS-118 15-minute acceptance plan · @copy = exact wording
  # · @edge · @negative · @known-issue = documents a real i18n gap (should PASS once fixed) ·
  # @config-gated · @defensive · @content-driven (answer resolved live) · @first-use · @coverage (static grep guard, not a live drive) ·
  # @slow · @wip @draft (code-grounded, not yet driven live on develop). @persona:* overrides
  # the feature default. @P1/@P2/@P3 = priority. @wip/@draft/@slow excluded from the safe run.

  # ══════════════════════════ A. SELECTION & PERSISTENCE (/language) ═════════════════════

  @e2e @acceptance @language @copy @P1 @LANG01
  Scenario: /language opens a bilingual picker offering EXACTLY Urdu and English (no Auto-detect)
    Given the NIETE bot chat is open
    When I send "/language"
    Then the picker actually sends (it is not silently dropped by Meta)
    And the picker header reads "Select Language / زبان منتخب کریں"
    And the list opener button is labelled "Languages"
    And the picker footer reads "/language — change anytime · کسی بھی وقت تبدیل کریں"
    When I open the "Languages" list
    Then the list shows exactly these rows:
      | اردو    |
      | English |
    And the list does NOT contain an "Auto-detect" row
    And the list does NOT contain any of: پنجابی, سنڌي, پښتو, بلوچی, தமிழ், العربية, Español
    # MERGED 2026-08-19: was two scenarios ("/language opens a picker offering EXACTLY..."
    # + "The picker chrome is bilingual and the send fits WhatsApp's field caps") repeating
    # the same /language trigger and state. Consolidated per the anti-redundancy rule.
    # OPS-118 acceptance step 1 ("get a menu offering اردو and English"). Rows built from the
    # registry: getOfferedLanguages().map(...) (whatsapp.service.js:1447) over LANGUAGE_OFFER
    # ['ur','en'] (languages.js:35), id lang_ur/lang_en, title languageTitle (اردو / English).
    # The old 10-row hardcoded list + Auto-detect row are REMOVED (whatsapp.service.js:1441-1451
    # comment; whatsapp-bot.js:1647 "no 'auto' branch any more"). This resolves finding F3.
    # Chrome via resolveUx: header languagePickerHeader (whatsapp.service.js:1428 / ux-strings.js:102),
    # footer languagePickerFooter (:1434 / ux-strings.js:89), button "Languages" (:1437). Chrome is
    # deliberately BILINGUAL — this is the screen a teacher reaches when her CURRENT language is the
    # wrong one. REGRESSION GUARD: the first bilingual footer was 87 chars → Meta #131009 ("Max
    # length: 60") → /language sent NOTHING for hours while every unit test passed. Footer/header
    # are on a 60-CODE-POINT cap (measured in code points, not UTF-16); tests/config/
    # ux-strings-whatsapp-limits.test.js enforces it. "The picker actually sends" is asserted
    # FIRST and deliberately: a picker that fails to arrive is a FAIL, not a copy nit.

  @e2e @acceptance @language @copy @P1 @LANG02
  Scenario: Selecting English confirms in English and persists the choice, locked
    Given the NIETE bot chat is open
    When I send "/language", open the "Languages" list, and select "English"
    Then the bot replies "✅ Language set to English. I will now respond in English."
    And the stored preference is English and locked (preferred_language='en', language_locked=true)
    And when I then send "hello" the reply is in English
    # OPS-118 acceptance step 2. Routing whatsapp-bot.js:1657 setUserLanguage(user.id,'en',true);
    # confirm :1669. Persistence language-cache.js:153-160 (writes BOTH fields) + Redis bust.

  @e2e @acceptance @language @copy @P1 @LANG03
  Scenario: Selecting Urdu confirms IN Urdu and persists the choice, locked
    Given the NIETE bot chat is open
    When I send "/language", open the "Languages" list, and select "اردو"
    Then the bot confirmation renders in Urdu (RTL Perso-Arabic script)
    And the stored preference is Urdu and locked (preferred_language='ur', language_locked=true)
    And when I then send "hello" the reply is in Urdu
    # OPS-118 acceptance step 3. Confirm whatsapp-bot.js:1668
    # "✅ زبان اردو میں تبدیل ہو گئی۔ اب میں اردو میں جواب دوں گی۔" — rendered IN the chosen language
    # ("the first message after a switch contradicting the switch is its own bug", :1665). Restore
    # to the pre-test language at scenario end.

  @e2e @language @edge @P3 @LANG04
  Scenario: /language is case-insensitive
    Given the NIETE bot chat is open
    When I send "/LANGUAGE"
    Then the "Languages" picker is shown
    # text-message.handler.js:1715 matches messageBody.toLowerCase() === '/language'.

  @e2e @language @negative @defensive @P2 @LANG05
  Scenario: A stale client replaying an off-offer row is rejected by the writer, not stored
    Given the NIETE bot chat is open
    And a stale client somehow replays an old row id (e.g. "lang_pa-PK")
    When that selection reaches the bot
    Then the bot replies "Sorry, there was an error updating your language preference. Please try again."
    And no off-offer language is written to my account (preferred_language unchanged)
    # D1+D2. setUserLanguage rejects anything not isOffered (language-cache.js:142 → returns false),
    # routing sends the error and returns (whatsapp-bot.js:1659-1663). The offer no longer surfaces
    # these rows, so this is only reachable via a stale/replayed client — @defensive, but it proves
    # the writer is the enforcement point, not the picker. Also the path a coaching recording used
    # to take to persist pa-PK/ar onto an ICT teacher (now blocked).

  # ══════════════════ B. THE ONE-WRITER GUARANTEE (D1 — the headline) ════════════════════

  @e2e @language @P2 @LANG06
  Scenario: The coaching transcription path cannot re-language a locked account
    Given the NIETE bot chat is open
    And my language is locked to Urdu
    When a coaching recording is transcribed as English
    Then my preferred_language remains 'ur' and locked
    # Same guarantee from the coaching side. transcription-processor.service.js resolves language
    # for the SESSION but any persist still routes through setUserLanguage → isOffered + the lock.
    # Driven on the mock lane (2026-10-06) with the same coaching upload as LANG18: after transcription
    # the account is still 'ur' and locked. Complements the voice-note scenario.

  @e2e @language @coverage @P3 @LANG07
  Scenario: No dead language-lock reader export exists (removed 2026-08-11, bd-2485)
    Given the language subsystem source
    Then language-cache.js exports no isUserLanguageLocked (nor any lock reader) unless it has >= 1 caller in bot/
    # CODE-HYGIENE GUARD (static grep, not a live drive). isUserLanguageLocked was a tested-but-uncalled
    # export ("the missing reader") — now REMOVED (language-cache.js tombstone; mock export + its
    # test suite dropped) because the one-writer guarantee is delivered by the audio-never-writes flag
    # (transcription-processor.service.js:127,146-156), so nothing needs to READ the lock. This guard
    # FAILS if a lock reader is reintroduced with zero callers — a dead export that looks like a guard
    # is worse than none. bd-2485.

  # ══════════════════════════════ C. REGISTRATION FLOW ══════════════════════════════════

  @e2e @language @P3 @LANG09
  Scenario: /register on an Urdu account answers in Urdu
    Given the NIETE bot chat is open
    And my language is set to Urdu
    When I send "/register"
    Then the registration bubble is in Urdu, with no English-only text
    # Inverted 2026-11-18 (bd-kbo9h0.7), as LANG14 was: this @known-issue asserted the English bubble,
    # and the registration invite is now localised (ux-strings.js registrationInvite*, en + ur). On an
    # account that is already registered the bubble is "اپنی تفصیلات درست کریں" (update your details).
    # History of the old bug:
    # text-message.handler.js:1659-1662 hardcoded English, no language read (same on the auto-onboard
    # path feature-registration.service.js:156-161). Minor: pre-language a new user has no stored
    # pref anyway, but a returning user re-registering in Urdu still gets the English bubble.

  @e2e @language @flow @P1 @LANG23
  Scenario: The registration Flow speaks the language she picks on its first screen
    Given the NIETE bot chat is open
    And I open the registration Flow
    When I choose "اردو" on the first screen and tap "Next / آگے"
    Then the role and school screen, the school list screen and the grades screen are in Urdu
    And my preferred_language is "ur", locked
    # v5 (docs/flows/registration-flow-v5.json): the first screen is static and bilingual — she has
    # not told us her language yet — and every later screen's words are served by the endpoint in
    # the language she picked (registration-endpoint.js screenCopy, ux-strings regForm* keys).
    # The choice is written through setUserLanguage, locked, as the first screen is submitted.

  @e2e @language @destructive @P1 @LANG24
  Scenario: The registration welcome and its portal button are in the language she chose
    Given the NIETE bot chat is open
    And I am a fresh test teacher who chose "اردو" on the registration Flow
    When I complete the registration Flow
    Then the welcome reads "رجسٹریشن کا شکریہ، <name>!"
    And its button reads "پورٹل کھولیں"
    # flow-response.handler.js sendRegistrationWelcome → resolveUx('regDoneChat' / 'regDonePortalButton')
    # in the language from the completion payload; a failed submission's one apology is catalog copy
    # too ('regFailed'). @destructive: registers the account.

  # ══════════════════════════════ D. /settings FLOW ═════════════════════════════════════

  # ═══════════════ E. PROPAGATION — does the choice reach each flow's surface? ═══════════
  # An Urdu account walks each feature; assert whether the surface renders in Urdu. Localized
  # flows are positive @e2e; flows that still hardcode English are @known-issue (flip to positive
  # once localized). Precondition for every scenario in this section: preferred_language='ur', locked.

  # ── E1. Localized correctly (positive) ──

  @e2e @language @content-driven @P1 @LANG25
  Scenario: A spoken question is answered with a voice message the teacher can speed up, in the teacher's language
    Given the NIETE bot chat is open
    And my language is set to English
    When I send a voice note asking a teaching question
    Then the bot answers with a voice message with a waveform, not an audio file
    And its playback-speed control steps 1× → 1.5× → 2×
    And the answer is spoken in English
    # ADDED 2026-09-30 from a real-client E2E (see coaching.feature COA57): spoken replies arrived as
    # audio FILES a teacher could not speed up — the send never said voice=true. Asserted by the
    # bubble (voice-note waveform + speed control), not by the audio bytes, which were right all along.

  @e2e @language @content-driven @P2 @LANG26
  Scenario: Saying "switch to Urdu" in a voice note switches the language, and the confirmation is itself an Urdu voice message
    Given the NIETE bot chat is open
    And my language is set to English
    When I send a voice note saying "switch to Urdu"
    Then the bot confirms the switch with a voice message in Urdu, not an audio file
    And its answer that follows is an Urdu voice message too
    And my stored language is now Urdu, and locked
    # The spoken command goes through the one writer (setUserLanguage), like /language. Known gap,
    # tracked separately: the reverse — "switch to English" spoken on an Urdu account — is transcribed
    # in Urdu script and does not match the command, so it is not asserted here.

  @e2e @language @content-driven @P2 @LANG10
  Scenario: Ask Anything answers an Urdu account in Urdu, and drift is logged
    Given the NIETE bot chat is open
    And my language is set to Urdu
    When I ask a teaching question in Urdu
    Then the AI reply renders in Urdu (RTL Perso-Arabic script)
    # The general-conversation path is language-aware end to end: responseLanguage flows into
    # handleGeneralConversation (text-message.handler.js:2280) → the LLM system prompt
    # (openai.service.js buildLanguagePrompt). A drift guard verifyOutputLanguage
    # (text-message.handler.js:2566) logs a `language_drift` event if the model answers in the
    # wrong language (advisory — the reply is still sent). @content-driven: model output varies.

  # Verified live on PROD 2026-08-11 (923206281951) with a SEEDED throwaway school+teacher,
  # driven end-to-end then torn down. Driver is role=principal (a LEADER_ROLE → /observe unlocked,
  # no flip needed). TWO-LAYER language result:
  #   - Localized (Urdu) ✅: the /observe entry + "Plan my visit" CTA, AND the Support-brief CONTENT
  #     (observeLang → preferred_language, observe-strings.js:378; leader-source areaLabel en/ur,
  #     leader-source.js:37-52). This is the positive — observe is NOT a menu/status-style leak.
  #   - NOT localized (English) ✗: the native WhatsApp Flow chrome — screens "Observe / Schedule new
  #     observation / Pick a school / Pick a teacher / Support brief / Date & time / Save schedule /
  #     Scheduled". Same Flow-JSON localization gap as the LP Pick-Class + Training inner flows.
  @e2e @persona:coach @language @config-gated @seeded @P2 @LANG11
  Scenario: /observe — the whole visit flow renders bot CONTENT in Urdu, but the Flow chrome stays English
    Given a leader/field officer whose language is Urdu
    And a seeded school "QA Test School" with one teacher on the leader's roster
      # Seed: INSERT leader_schools + leader_teachers keyed by leader_user_id (source='niete_ict');
      # set teacher_phone_e164 = the driver's OWN number so a later capture binds to the existing
      # user (no fake teacher user created). Teardown: DELETE those rows + the observation_schedules
      # row afterwards. Reversible; isolated to the throwaway leader — real teachers are untouched.
    When I send "/observe"
    Then the entry message and the "Plan my visit" CTA render in Urdu
    When I open the Flow, pick the school, then the teacher
    Then the Flow chrome (headings and buttons) renders in English
    And the Support brief CONTENT (what's going well / growth area / visit tips) renders in Urdu
    When I pick a date and time and save the schedule
    Then the visit is persisted to observation_schedules and the confirmation names the teacher and school
    # Audio-capture caveat: a raw lesson-audio upload from the composer routes to the GENERAL voice
    # assistant (short voice reply), NOT the observe debrief pipeline. The capture needs the in-flow
    # "start recording" state (observe-audio-router). The debrief/report language was therefore not
    # driven live here; per code it follows observeLang (Urdu), same as the brief content above.

  @e2e @language @P2 @LANG12
  Scenario: Lesson Plans via the natural-language path answers in the chosen language
    Given the NIETE bot chat is open
    And my language is set to Urdu
    When I ask for a lesson plan in free text (the NL/Gamma path)
    Then the "preparing" ack and result copy render in Urdu
    # handleLessonPlanRequest localizes via inline en/ur/ar/es maps keyed on responseLanguage
    # (text-message.handler.js:2301-2346). (Distinct from the Pick-Class Flow path — see E2.)

  @e2e @language @P3 @LANG13
  Scenario: Teacher Training ENTRY launcher is localized (entry only)
    # Verified on mock (2026-12-01, run 20261201-062807-12053e8-mock, commit 12053e8) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my language is set to Urdu
    When I send "/training"
    Then the training launch card body/button render in Urdu
    # Only the entry launcher localizes: training-entry.service.js:59-60 COPY.body[language]||en (real
    # Urdu at :23,:27). Everything INSIDE the Flow is English — see E2 (F-TRAIN-i18n).

  @e2e @language @copy @wip @draft @P2 @LANG27
  Scenario: An Urdu line that opens with a name in English letters still reads right to left
    Given the NIETE bot chat is open
    And my language is set to Urdu
    And my registered name is written in English letters
    When I make a class quiz for one of my lessons and receive the message to forward to my class
    Then the line that opens with my name reads right to left, starting with my name
    And the link keeps its own line and still opens the quiz
    # A phone lays out each paragraph from its first strong character; a leading U+200F only governs
    # the first paragraph. ux-strings resolveUx() keepDirection(): when the value that OPENS a paragraph
    # would turn it the wrong way, the value is isolated and the paragraph opens with U+200F (U+200E for
    # the English mirror case). Proven over every placeholder-led paragraph in the catalog by
    # tests/config/ux-strings-paragraph-direction.test.js. @wip.

  @e2e @language @quiz @config-gated @P2 @LANG28
  Scenario: The "try it yourself" line in my quiz caption is in my language
    # Verified on mock (2026-12-09, run 20261209-161455-102f8e9-mock, commit 102f8e9) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my language is set to Urdu
    And the web quiz is switched on for me
    When I make a class quiz for one of my lessons
    Then the PDF's caption tells me in Urdu to try the quiz page myself before forwarding it, with the link on the same line
    # ADDED 2026-10-05: ux-strings tqWebPreview (en/ur, دیکھیں = polite imperative, no gendered stem),
    # resolved in the teacher's language by transcript-quiz-handoff sendHandoff. @wip.

  # ── E2. Still leaks English on an Urdu account (@known-issue) ──

  @e2e @language @P1 @LANG14
  Scenario: /menu renders in Urdu on an Urdu account
    Given the NIETE bot chat is open
    And my language is set to Urdu
    When I send "/menu"
    Then the menu card, its button and every row are in Urdu
    # Was @known-issue "renders English (BUG)" until 6dc2cad6 ("menu: the front door speaks her
    # language"): MenuService.sendMenu resolves the teacher's language itself (menu.service.js:75-89)
    # and the list copy is localized. Inverted 2026-10-06 when the old assertion started failing.

  @e2e @language @P1 @LANG15
  Scenario: /status answers in Urdu on an Urdu account
    Given the NIETE bot chat is open
    And my language is set to Urdu
    When I send "/status"
    Then the reply is in Urdu — with nothing running, "اس وقت کچھ نہیں چل رہا۔ کچھ شروع کرنے کے لیے /menu بھیجیں۔"
    # WAS @known-issue "renders English": /status read no language at all. Fixed by the
    # probe-before-send rework (2026-09-08): the idle answer comes from the bilingual string
    # catalog and resolves per preferred_language. DRIVEN LIVE 2026-09-08 (staging, Urdu driver):
    # the reply above, in Urdu — the leak is gone. The "something running" surface is per
    # environment (Flow card on staging) and is asserted in status.feature.

  @e2e @language @known-issue @P2 @LANG16
  Scenario: Lesson Plans via the Pick-Class Flow speaks Urdu on an Urdu account
    Given the NIETE bot chat is open
    And my language is set to Urdu
    When I open Lesson Plans from /menu and drive the Pick-Class Flow
    Then the launch bubble, the Flow screens, and the "Sending…" pre-gen ack are in Urdu
    # Inverted 2026-11-18 (bd-kbo9h0.7): it asserted the English leak as the expected result, so it
    # passed while the bug lived and would fail once fixed. It now states the right behaviour and FAILS
    # until the Flow's grade list is localised. As of 2026-11-19 the launch bubble, its button and the
    # pre-gen ack are Urdu (seen on prod); the Flow's grade rows are not: pakistan-lp-endpoint.js gradeTitle
    # is `Grade ${g}` and the catalog rows say 'Tap to open'. Listed in known-findings.json until then.
    # History of the bug:
    # F-LP-i18n. Launch bubble only partially inline-localized (header hardcoded English,
    # text-message.handler.js:979). Pick-Class Flow screens all hardcoded English
    # (pakistan-lp-endpoint.js:34,144,186,236,280…). Pre-gen ack hardcoded English
    # (sendPreDeliveryAck :339-342) — it reads preferred_language only to pick the PDF R2 key, not to
    # localize the ack. Only the NL path (E1) and feedback survey localize.

  @e2e @language @content-driven @P2 @LANG17
  Scenario: A Grade 1-5 lesson plan is the lesson's own PDF, in its book's language
    Given the NIETE bot chat is open
    And my language is set to Urdu
    When I complete the Pick-Class Flow for Grade 1 English, Chapter 1, Day 1
    Then the delivered PDF is that lesson's plan, named "Grade 1 English — Ch1 Day 1 — …"
    And it is in the book's language (English), not re-languaged to my preference
    # Updated 2026-10-06. Grades 1-5 are served from the v8 corpus (FEAT-059 v3): one PDF per lesson,
    # in its BOOK's language; preferred_language only labels the survey (lp-v8-delivery.service.js).
    # The old contract — "row.pdf_r2_key_ur if present, else pdf_r2_key_en" (pakistan-lp-endpoint.js,
    # pre_generated_lps, 0/304 Urdu) — now applies only on the legacy fallback, reached when a grade
    # has no v8 assets.

  # Verified live on PROD 2026-08-11 (923206281951). PREREQUISITE: coaching only fires for a TEACHER —
  # a leader's audio routes to /observe first and "must NEVER fall into teacher coaching"
  # (voice-message.handler.js:65). Driver flipped principal→teacher (reversible) for the run, restored
  # after; the created coaching_sessions row was deleted. Threshold confirmed: the 16-min fixture
  # (≥900s) triggered detection; a 3.5-min clip did NOT. Observed EN chrome: "I detected a 16-minute
  # audio recording… Yes, Analyze / No", "Step 1/5: Transcribing…" → "Step 4/5: Generating your
  # comprehensive observation report…", "Great job, Mah!…". Observed UR interstitials: photo prompt
  # "کیا آپ اپنی کلاس روم کی تصویر شیئر کرنا چاہیں گے؟" and LP prompt "کیا آپ کے پاس اس کلاس کا سبق کا
  # منصوبہ ہے؟". Reflective step (Step 3/5) is delivered as VOICE notes.
  @e2e @language @slow @persona:teacher @P1 @LANG18
  Scenario: The coaching journey renders in Urdu on an Urdu account
    Given the NIETE bot chat is open as a TEACHER whose language is Urdu
    When I upload a classroom recording (≥ 15 min) and drive the coaching pipeline
    Then the detection/confirm prompt, the photo prompt, the lesson-plan question and the progress steps render Urdu
    And no text message in the journey is English
    And the reflective step (Step 3/5) is delivered as a voice note
    # Was @known-issue "Step 1–5/5 progress lines render English (BUG)" (bd-2479): the catalog keys
    # were __TODO_TRANSLATE__ sentinels. Driven 2026-10-06 on the mock lane: the detection card is
    # "مجھے 16 منٹ کی آڈیو ریکارڈنگ ملی ہے", the progress line is "مرحلہ 3/5", every text is Urdu.

  @e2e @language @config-gated @P1 @LANG29
  Scenario: A coach reads the observation flow in the COACH's language, not the observed teacher's
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given the NIETE bot chat is open as a COACH whose language is English
    And I am observing a teacher whose account language is Urdu
    When I drive the observation from recording through debrief to the finished report
    Then every line addressed to me — the lesson-plan acknowledgement, the draft-form wrapper, the praise line, the coach card and the report chrome — is in English
    And the report the TEACHER receives is in Urdu
    # observe stack languageFor('coach', session) reads observer_user_id (bd-6cttp, bd-f24d4).
    # On a bound observation the session's user_id is the TEACHER, so five coach-facing
    # surfaces used to follow the teacher's language. A teacher's own coaching session
    # still follows the teacher. Needs an Urdu teacher + an English coach; BLOCKED (state)
    # on the shared English driver.

  @e2e @language @negative @P2 @LANG30
  Scenario: A refusal for a cancelled session is worded in my language
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my account language is Urdu
    And a coaching session of mine was cancelled but its old buttons are still in the chat
    When I tap one of those buttons
    Then the bot replies "🚫 یہ سیشن منسوخ ہو چکا ہے، اس لیے یہ آگے نہیں بڑھ سکتا۔ ریکارڈنگ محفوظ ہے۔"
    # ux-strings coachingSessionCancelled resolved per preferred_language (bd-rw4so). The
    # confirm-tap refusal used to select the session without its users join, so
    # preferred_language was always undefined and the sentence floored to English.

  # ═══════════════ F. DESIGN-DECISION CONTRACTS (guard-style, from OPS-118) ══════════════

  @e2e @language @P2 @LANG31
  Scenario: A new teacher is offered Urdu first; English is only the emergency floor (D4)
    Given a brand-new teacher whose language is not yet known
    When the sign-up language choice is presented
    Then Urdu is the pre-selected / first-offered option (offerDefaultLanguage='ur')
    And English is used ONLY when no language can be determined at all (DEFAULT_LANGUAGE='en')
    # D4 — two floors, deliberately separate functions (languages.js offerDefaultLanguage :91 =
    # 'ur'; language-cache DEFAULT_LANGUAGE = 'en'). An early fix swapped a hardcoded 'ur' for
    # offerDefaultLanguage() (also 'ur') and shipped a no-op — so assert the OFFER default is Urdu,
    # not merely "a default exists". @first-use.

  @e2e @language @wip @draft @P2 @LANG20
  Scenario: A lesson plan keeps the language it was enqueued with, even if I switch mid-generation (D3)
    Given the NIETE bot chat is open
    And I request a lesson plan while my language is Urdu
    When I switch my language to English before the plan finishes generating
    Then the delivered lesson-plan CONTENT is still Urdu (frozen at enqueue)
    But any message addressed to ME after the switch (caption/notification) is English (read fresh at send)
    # D3 — two territories. Classroom content freezes its language into the job payload at enqueue;
    # teacher-addressed text reads the current preference at send time. Guarded by
    # tests/queue/job-language-territories.test.js. @slow: spans a generation job.

  @e2e @language @defensive @wip @draft @P3 @LANG21
  Scenario: An off-market language arriving from outside the offer is narrowed AND logged (D5)
    Given an inbound language value outside the offer reaches a render path
    When it passes through clampLanguage
    Then it is narrowed to an offered language (English floor) rather than throwing
    And the original value is logged alongside the clamped one (the leak stays visible)
    # D5 — one clamp. clampLanguage (ux-strings.js:47) is the single funnel; junk/null/non-strings
    # return the floor rather than failing closed on a render path. Telemetry visibility is the point:
    # collapsing offer and recognition would blind the instruments (D2). @defensive — unit-level, kept
    # here to document the contract.

  # ═══════════════════════════════ G. NEGATIVE ══════════════════════════════════════════

  @e2e @language @negative @edge @P3 @LANG22
  Scenario: A bare "language" (no slash) does not open the picker
    Given the NIETE bot chat is open
    When I send "language"
    Then the bot does NOT show the "Languages" picker (it replies conversationally / via the AI handler)
    # Only "/language" (case-insensitive) matches text-message.handler.js:1715. Bare "language"
    # falls through to the general/AI handler. Counterpart to menu.feature's bare-"menu" negative.

  @e2e @language @P2 @LANG32
  Scenario: The coaching ask after a lesson plan, and its recording instructions, arrive in my language
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given my account is set to Urdu
    When the coaching ask that follows my first lesson plan of the day is sent
    Then the question and both buttons read in Urdu
    When I tap the button that accepts
    Then the recording instructions read in Urdu and ask for 20 to 45 minutes
    And neither message addresses me with a gendered verb form
    And the same exchange on an English account reads in English
    # R8 D6/D7/D8. lpAsk* live in ux-strings.js in en+ur; the accept path reuses the menu's coaching
    # door, whose inline English/Urdu ternary moved into the catalogue with this change. Gender-neutral
    # is a standing operator rule, not a preference. @wip — driven and promoted by the sandbox E2E run.

  @e2e @language @P2 @LANG33
  Scenario: A lesson-plan-born quiz that cannot be written says so in the teacher's language
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given my account is set to Urdu
    And a quiz is being written from a lesson plan I was served
    When the lesson's slide script cannot be resolved for the exact version I hold
    Then the bot tells me in Urdu that it could not make a quiz from that lesson plan
    And the message does NOT say "recording" or "transcript" — no recording was involved
    And the same failure on an English account reads in English
    # R8 D4/D12. tqFailedLpSource / tqFailedLpDigest / tqFailedLpAuthor are en+ur in ux-strings.js and
    # are chosen by quizzes.quiz_source, so a lesson-plan quiz never inherits the recording copy
    # (transcript-quiz-generate.service.js failureCopyKey). Rule 24d: the copy names the state that
    # actually stopped. @wip — authored with the change, driven and promoted by the sandbox E2E run.

  @e2e @language @quiz @config-gated @P2 @LANG34
  Scenario: The afternoon quiz offer, and the list of classes it may show, arrive in my language
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given my account is set to Urdu
    And I planned lessons for two classes today
    When the afternoon quiz offer is sent
    Then the message, the list button and every class row read in Urdu
    And the row titles name the grade and subject in Urdu
    When I pick a class
    Then the confirmation that the quiz is being made reads in Urdu
    And the same exchange on an English account reads in English
    # R8 §5.2. lpQuizOffer* live in ux-strings.js in en+ur and are fitted to the WhatsApp caps in code
    # points (list row title 24, description 72). @wip — driven and promoted by the sandbox E2E run.

  # ══════════════════════ H. THE CHILD STUDY HELPER — REPLY LANGUAGE PER MESSAGE ══════════════════════
  # A child who joined a quiz and then chats is answered by the study helper. The reply language is decided
  # in code for EACH message (shared/utils/child-reply-language.js) and stated to the model right before the
  # child's message: Urdu script -> Urdu; Latin text that reads as English -> English; Latin text that reads as
  # Roman Urdu -> Urdu, in Urdu script; no clear language (a letter, a number, a name, one word) -> the
  # language the chat's last reply is actually in, else the language of the child's last quiz. Nothing is
  # written to the child's stored language. Both child entry points (the text path and student-ingress) reach
  # handleGeneralConversation, where the decision is made. Seed: the child-join method (a share code owned
  # by a test teacher, so the driver's handset joins as a child); restore the owner afterwards.

  @e2e @language @persona:student @seeded @P2 @LANG35
  Scenario: A child whose quiz was in English and who writes English is answered in English
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a child whose last quiz was in English
    And the study-helper chat has already drifted into Urdu
    When the child writes an English question
    Then the reply is in English

  @e2e @api @language @quiz @config-gated @P2 @LANG36
  Scenario: The web quiz's forwarded message is in the quiz's language and says only the name is asked
    # Verified on mock (2026-12-02, run 20261202-054944-4ec45e8-mock, commit 4ec45e8) — promoted by promote-auto
    Given the web quiz is on for a teacher, and the quiz is in Urdu or in English
    When the teacher gets the message to forward to the class
    Then it is wholly in the quiz's language and says the child will be asked their name first
    And the WhatsApp quiz's message is unchanged
    # ux-strings tqStudentMessageWeb (en + ur) beside tqStudentMessage. Unit: tests/quiz/web-quiz-forward-message.test.js. @wip.

  @e2e @language @persona:student @seeded @P2 @LANG37
  Scenario: A child whose quiz was in English and who writes Roman Urdu is answered in Urdu script
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a child whose last quiz was in English
    When the child writes a question in Roman Urdu
    Then the reply is in Urdu, in Urdu script (English subject terms may stay in English letters)
    And the reply is not Urdu written in English letters

  @e2e @language @persona:student @seeded @P2 @LANG38
  Scenario: A one-letter answer keeps the chat's language
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a child in a study-helper chat whose last reply was in Urdu
    When the child answers "b" to the helper's practice question
    Then the reply stays in Urdu, even if the child's last quiz was in English

  @e2e @language @persona:student @seeded @P2 @LANG39
  Scenario: A child whose quiz was in Urdu and who writes English is answered in English
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a child whose last quiz was in Urdu
    When the child writes an English question
    Then the reply is in English
    # Telemetry: a reply in a language other than the decided one logs "🈯 language_drift: chat reply" at warn,
    # with persona=student, messageScript, decidedLanguage, languageSource and quizLanguage.

  # ═══════ ADDED 2026-10-20 (bd-xw56ed) · the "not sure" line of the live-menu match (@wip) ═══════
  # A message that asks for a feature the classifier cannot tell gets ux-strings menuMatchUnsure, then the menu.
  # Unit: tests/menu-match/voice-routing.test.js (Urdu), tests/menu-match/fallthrough-routing.test.js (English).

  @e2e @language @P2 @LANG40
  Scenario: The "not sure" line before the menu is in my language
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given the NIETE bot chat is open
    And my language is Urdu
    When I send "/xyzzy"
    Then the bot reply is in Urdu
    And the bot then opens the menu (the "Open app" Home button, or the "See what I do" list)

  # ═══════ ADDED 2026-10-25 · a brand-new person's first message, plainly English (@wip, switch OFF by default) ═══════
  # Switch: env FIRST_REPLY_ENGLISH_EVIDENCE exactly "true". Off → every scenario below is today's (Urdu).
  # Rule (bot/shared/utils/first-reply-english-evidence.js): a row that has never sent a message and has not
  # locked a language; no Urdu script; at least three English words; every word English; no Roman-Urdu word.
  # It shapes THIS turn's reply only: nothing is stored (preferred_language and language_locked unchanged).
  # Unit: bot/tests/first-touch/first-reply-english.text-turn.test.js, first-reply-english-evidence.test.js.

  @e2e @language @P2 @LANG41
  Scenario: A brand-new person whose first message is plainly English is answered in English, with the switch on
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given FIRST_REPLY_ENGLISH_EVIDENCE is "true" on the target
    And a phone number that has never messaged the bot
    When I send "I need a lesson plan on fractions for class 4"
    Then the bot reply is in English
    And the registration offer that follows is in English
    And users.preferred_language is still "ur" and users.language_locked is still false

  @e2e @language @P2 @LANG42
  Scenario Outline: A brand-new person's first message without clear English evidence is answered in Urdu, as today
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given FIRST_REPLY_ENGLISH_EVIDENCE is "true" on the target
    And a phone number that has never messaged the bot
    When I send "<message>"
    Then the bot reply is in Urdu
    Examples:
      | message                    |
      | lesson plan chahiye        |
      | I need lesson plan chahiye |
      | aoa sir                    |
      | Hello                      |

  @e2e @language @P2 @LANG43
  Scenario: A person who has messaged before keeps their stored Urdu for an English sentence
    # Verified on mock (2026-12-09, run 20261208-112256-8d4a761-mock, commit 8d4a761) — promoted by promote-auto
    Given FIRST_REPLY_ENGLISH_EVIDENCE is "true" on the target
    And my language is Urdu and I have messaged the bot before
    When I send "I need a lesson plan on fractions for class 4"
    Then the bot reply is in Urdu

  @e2e @P1 @LANG44
  Scenario: A child answering an Urdu quiz wrong is told so in Urdu
    # Verified on mock (2026-12-04, run 20261204-065628-dfc52bc-mock, commit dfc52bc) — promoted by promote-auto
    Given a child is taking an Urdu quiz, either the parent roster quiz or a single-answer video quiz
    When the child picks a wrong answer
    Then "Not quite", the right answer line and "keep going" all arrive in Urdu, not English
    And the video quiz's "Listen, then choose", "Your options" and "tap the picture" lines are in Urdu too
    # bd-x0m19: this copy was English-only. Now catalogue keys qs* and vq* in ux-strings.js.
    # Unit: bot/tests/quiz/quiz-session-feedback-language.test.js, bot/tests/quiz/video-quiz-render-language.test.js.

  # bd-lk7e3f.32.25.1: the check a lesson gets (coaching.feature, COA151) covers a voice note of 300 words or more too. A
  # shorter one is left alone, and so are a child's test and reading.
  # @unit-only: the lane replays recorded transcripts, so no lane can make the speech model get stuck.
  # Unit: tests/coaching/bd-lk7e3f.32.25.1-stuck-transcript-audio-service.test.js
  @e2e @unit-only @language @P2 @LANG45
  Scenario: A long voice note the speech model got stuck on is heard again, and the answer is about what I said
    Given I have sent a long voice note
    And its transcript is mostly one phrase written over and over
    When the bot hears it again in short pieces
    Then the answer is about what I said
