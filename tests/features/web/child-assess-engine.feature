Feature: The child's assessment page (the battery engine, /sa/play.html)
  The coach's Learning assessment hands the phone to a child: the battery engine runs the reading and maths parts on the
  child's page, offline-first, with Jugnu's recorded voice, the microphone for spoken answers, and the tapped parts
  (the letter-sound picker, the story questions) scored on the phone.
  # Web lane: `npm run e2e:web -- child-assess-engine` drives every @CTnnn here (driver
  # .claude/qa/web/features/child-assess-engine.cjs, code in child-assess-engine/*.cjs). The page is opened as the coach
  # page opens it (same origin, sa_engine on, the served battery with the app_settings switches the scenario names) in a
  # phone-sized Chromium with a fake microphone (--use-fake-device-for-media-stream, a fixture WAV for speech or silence);
  # offline is context.setOffline, a hidden page is a real visibilitychange. What this lane cannot make (a real phone's
  # loudspeaker, an in-app browser's own rules) is reported BLOCKED with the reason, never passed.
  # These ids moved here from tests/features/whatsapp/niete/child-test.feature (bd-q8wt5e.41), where they were
  # @no-mock-driver: the WhatsApp mock lane never opens the child's page. Every scenario stays @wip @draft until it is
  # promoted on its own decision.
  # Covers: dashboard/sa/** (sa-core, sa-ui, sa-engine, sa-page, sa-voice, sa-rec, sa-mic, sa-offline, sw.js),
  # dashboard/routes/sa-engine.routes.js, dashboard/routes/sa-battery-switches.js.

  # From child-test.feature, where it was @no-mock-driver: hiding the page and the phone's browser pausing or refusing a clip happen in the child's browser;
  # the mock lane drives the bot over WhatsApp and never runs the assessment page. Covered at unit level by
  # dashboard/tests/sa-voice-tabswitch.service.test.js (the real voice engine and page engine, a fake Audio element).
  @CT107 @e2e @wip @draft @P1
  Scenario: Leaving the page mid-instruction and coming back carries on in Jugnu's voice
    Given a part's instructions are playing in RDF auto or coach-led
    When the phone switches to another tab or app and then comes back
    Then Jugnu's instruction plays on, and Next works when it ends
    And the phone's own speech voice never says Jugnu's lines
    And if the clip will not play again, the words stay on screen and Next works within a few seconds

  # From child-test.feature, where it was @no-mock-driver: the rule runs on the child's page (a browser, not the WhatsApp bot the mock lane drives).
  # Covered by dashboard/tests/sa-r13-oral-rule.service.test.js (the real engine, runner and UI on jsdom).
  @CT173 @e2e @wip @draft @config-gated @P1
  Scenario Outline: A spoken part ends the subject only after N unanswered questions in a row
    Given sa_r13_oral_rule is 2 and a child is taking the Whole battery or RDF auto
    When on "<part>" the questions run out with nobody pressing "I've answered" in the pattern "<pattern>"
    Then <outcome>
    And the stored answers still read "spoken"
    Examples:
      | part                | pattern                                      | outcome                                                                                       |
      | Urdu listening      | one unanswered, then answered                | the part finishes and the next Urdu part starts; no incomplete_move_on event                  |
      | Urdu listening      | two unanswered in a row                      | the part ends there and English starts; one incomplete_move_on event with in_a_row 2          |
      | Urdu listening      | unanswered, answered, unanswered             | the part finishes and the next Urdu part starts                                               |
      | Urdu listening      | the last two unanswered                      | the part finishes and the rest of Urdu is skipped                                             |
      | the story questions | two unanswered in a row after the story ran out of time | the rest of Urdu is skipped and English starts                                     |
      | a one-question part | its only question unanswered                 | the part finishes and the subject goes on                                                     |

  # From child-test.feature, where it was @no-mock-driver: the events come from the child's page (a browser, not the WhatsApp bot the mock lane drives).
  # Covered at unit level by bot/tests/child-test/sa-device-events.test.js and on the browser lane by the throttle runs.
  @CT120 @e2e @P1
  Scenario: The phone's readiness is kept on the session
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given a child's test page has prepared its clips
    When it logs device_ready (ready, voice, clips_total, clips_cached, persisted), and any voice_not_ready or voice_retry
    Then those events are kept on the session's events with their values, for reading a slow or refused start afterwards
    And the browser's offline / online events are not kept (device.offline already says it)

  # From child-test.feature, where it was @no-mock-driver: a service worker and a dropped network are a real browser's; the mock lane has neither. Covered at
  # unit level by dashboard/tests/sa-r8-offline-prep.service.test.js and portal LeaderAssess.r8offline.test.tsx, and on
  # the browser lane by the throttle runs (offline after the first item).
  @CT121 @e2e @config-gated @P1
  Scenario: A test that starts with everything on the phone never asks for the network (sa_r8_offline_first)
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r8_offline_first is on and the coach page put the child's whole battery on the phone before Start
    When the phone loses the network at any point after the first item
    Then every instruction, item, picture and clip still plays from the phone, and answers and recordings wait on the phone and sync later
    And "The voice is not ready yet" does not appear

  @CT140 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the counts are a served-battery shape (dashboard/tests/sa-r8-counts.service.test.js); the screens are checked on a phone.
  Scenario: With sa_r8_counts on, each RDF subsection has the practice and scored items the content owner asked for
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r8_counts is on and a child takes the Learning assessment in RDF auto
    Then Urdu letter sounds has 1 practice and 5 letters, Urdu familiar words 2 practice and 5 words
    And English letter names and letter sounds have 1 practice and 5 letters each, English familiar words 2 practice and 5 words
    And which is bigger asks 3, addition 5, subtraction 5 and multiplication 4
    And number identification, missing number and quick sums are as today

  @CT141 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: a timer on the child's screen (dashboard/tests/sa-r8-counts.service.test.js runs the real runner).
  Scenario: With sa_r8_counts on, a story question waits 15 seconds, one replay, and Next moves on sooner
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r8_counts is on and a child reaches the story questions in RDF auto
    Then each question waits 15 seconds before it moves on, with one replay
    And the child can press Next to move on before the 15 seconds are up

  @CT142 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the switch-off form is asserted byte for byte on every coach battery (dashboard/tests/sa-r8-counts.service.test.js).
  Scenario: With sa_r8_counts off, every RDF subsection is as today
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r8_counts is off
    Then every RDF subsection has today's practice and scored items, and a story question waits 10 seconds

  @CT150 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the mock browser has no loudspeaker or call mode. The recorder opening and closing the microphone per
  # recording is asserted in dashboard/tests/sa-r9-audio.service.test.js; the loudness itself needs a real phone.
  Scenario: With sa_r9_audio on, Jugnu speaks with no microphone open, so a phone plays him at full media volume
    Given sa_r9_audio is on and a child runs a battery with spoken answers on a phone
    When Jugnu says a line between two recordings
    Then no microphone is open while he speaks
    And the microphone opens when a recording starts and closes when it ends

  @CT151 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the switch-off recorder is asserted in dashboard/tests/sa-r9-audio.service.test.js.
  Scenario: With sa_r9_audio off, the microphone stays open for the whole battery as today
    # Verified on web (2026-12-11, run 20261211-162939-child-assess-engine, commit d6d460c) — promoted by promote-auto
    Given sa_r9_audio is off
    When a child records two parts in a row and presses Next after each
    Then the microphone is asked for once and kept open until the battery ends

  @CT171 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the mock browser plays every clip. The Android in-app browser's rule (a new clip only inside a tap) is
  # modelled in dashboard/tests/sa-r10-audio.service.test.js; that the instruction is heard needs a real phone.
  Scenario: With sa_r10_bigger_audio on, an instruction reached with no tap is still heard ("Which is bigger")
    Given sa_r10_bigger_audio is on and a child runs RDF auto on a phone's in-app browser
    And the child has tapped at least once since the test began
    When a part ends by itself and the next part's instruction starts with no tap behind it
    Then Jugnu says the instruction
    And a clip the browser still refuses is kept on the session as voice_held "refused"

  @CT172 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: preloading and the browser's start delay are not visible to the mock. Asserted in
  # dashboard/tests/sa-r10-audio.service.test.js; smoothness to the ear needs a real phone.
  Scenario: With sa_r10_practice_gap on, the practice answer follows "The answer is:" without a break
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given sa_r10_practice_gap is on and a practice item models its answer as "The answer is:" then the answer
    When Jugnu says "The answer is:"
    Then the answer clip is already loaded and starts as soon as "The answer is:" ends

  @CT174 @e2e @config-gated @P1
  Scenario: With sa_r10_bigger_audio and sa_r10_practice_gap off, every clip plays on a new element as today
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r10_bigger_audio and sa_r10_practice_gap are off
    Then the served battery has neither r10_bigger_audio nor r10_practice_gap

  # section in RDF auto too (sa_r20_auto_end_section). @no-mock-driver: the rule runs on the child's page, not the WhatsApp bot.
  # Covered by dashboard/tests/sa-r20-auto-stop.service.test.js (the real runner and engine) and AssessEngineSlot.r20.test.tsx.
  @CT180 @e2e @config-gated @P1
  Scenario Outline: RDF auto, silent letter or word parts in a row end the subject
    # Verified on web (2026-12-11, run 20261211-161940-child-assess-engine, commit 7917746) — promoted by promote-auto
    Given sa_r20_silence_stop is <n>, sa_silence_repeat and sa_incomplete_move_on are on, and a child is taking RDF auto with a working microphone
    When the Urdu letter and word parts run in the pattern "<pattern>" (each silent part after its one reminder and repeat)
    Then <outcome>
    Examples:
      | n | pattern                    | outcome                                                                                                                 |
      | 2 | silent, silent             | the rest of Urdu is skipped (skipped_incomplete), English starts, and one incomplete_move_on event says reason silence, in a row 2 |
      | 2 | silent, voice, silent      | every Urdu part runs and no incomplete_move_on event is kept                                                              |
      | 1 | silent                     | the rest of Urdu is skipped after that one part, with in a row 1                                                          |
      | 2 | voice heard, then time up  | the part is finished and the subject goes on (time-up stays finished)                                                     |

  @CT184 @e2e @wip @draft @negative @config-gated @P1
  Scenario: The silence stop never fires without evidence, in RDF manual, or with the switch off
    Given a child is taking RDF auto
    When the phone's ear could not listen, or the test is coach-led (RDF manual), or sa_r20_silence_stop has no row
    Then no part is counted as silent and every part runs as today

  @CT302 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the level a quiet phone's microphone reads cannot be made in the mock browser.
  # Asserted in dashboard/tests/sa-rec-stop-floor.service.test.js (the real recorder, a synthetic level series).
  Scenario: The silence stop hears a child who answers quietly
    Given a child is answering a recorded part on a phone that records them quietly (about -37 to -44 dBFS)
    When the child answers within the 20 seconds
    Then the part is not stopped as "no answer" at 20 seconds, and in RDF auto the subject is not ended by a silence stop
    And a recording with no voice in it is still offered the reminder at 12 seconds and stopped at 20 seconds, as before
    And the story's reading position and the one-at-a-time pacing hear a voice exactly as before

  @CT181 @e2e @config-gated @P1
  Scenario: The coach ends a section in RDF auto
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given sa_end_section and sa_r20_auto_end_section are on and a child is taking RDF auto
    When the coach taps "End this section" and confirms
    Then the part on show ends as end_section, the rest of its subject is skipped (skipped_end_section), and the test goes on at the next subject
    And one end_section event is kept with by coach
    And that session's Results say, under "How it ended", "Ended by the coach" for the part ended and "Skipped" for the parts after it, never the code
    And with sa_r20_auto_end_section off, RDF auto shows no End this section button, as today

  @CT204 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the battery route serves a JSON file to the child's page, not a chat. Asserted in
  # dashboard/tests/sa-r28-off-identity.service.test.js and sa-r28-switches.service.test.js.
  Scenario: With every sa_r28_* switch off, the battery a phone receives is exactly today's
    Given the built battery carries the listen-and-tap letter sounds, the spoken MCQ and the extension items
    And sa_r28_letter_pick, sa_r28_mcq and sa_r28_ceiling are all off
    When a phone fetches any coach form battery
    Then it receives today's battery byte for byte: no new task, no extension item, no round-28 line, no round-28 flag
    And a scripted child through the Urdu and the English RDF auto forms produces today's events and results

  @CT205 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT204. Asserted in dashboard/tests/sa-r28-switches.service.test.js.
  Scenario: With sa_r28_letter_pick on, the listen-and-tap letter sounds take the place of the read-aloud ones
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on
    When a phone fetches a coach form battery
    Then the RDF auto and RDF manual lists name the listen-and-tap letter-sound task where the read-aloud one was
    And the read-aloud letter-sound task is not in the battery
    And the battery carries the round-28 lines for that task and the flag the engine reads
    And with sa_r28_mcq on, the spoken MCQ takes the place of the spoken story questions the same way, keeping its gate

  @CT206 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT204. Asserted in dashboard/tests/sa-r28-switches.service.test.js.
  Scenario: With sa_r28_ceiling on, a timed task's grid runs past today's first items
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_ceiling is on
    When a phone fetches a coach form battery
    Then every timed letter, word, number and quick-sum task carries its extension items after today's first ones
    And its grid lists every item in order, and the task says how many of them are today's
    And with the switch off those items are sliced away and the task is exactly today's

  @CT199 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the extension is the phone's battery engine and the scoring sweep, not the chat.
  # Asserted in dashboard/tests/sa-r28-ceiling-core.service.test.js.
  Scenario: With sa_r28_ceiling on, a fast child keeps getting new words until the minute ends
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given sa_r28_ceiling is on
    And a child has read all of today's words before the minute is over
    When the child moves on from the last of today's words
    Then the next word of the longer published list is shown
    And the task ends only when the minute ends, or when the whole list has been read
    And with sa_r28_ceiling off the task has today's words only

  @CT200 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT199. Asserted in dashboard/tests/sa-r28-ceiling-core.service.test.js and
  # bot/tests/child-test/sa-r28-ceiling.test.js.
  Scenario: With sa_r28_ceiling on, an item shown for under half a second at the end of the minute is not counted as tried
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given sa_r28_ceiling is on
    When the minute ends less than half a second after an item came up
    Then that item is still listed as shown, with how long it was on show
    And it is not counted among the items the child tried
    And an item on show for longer than half a second is marked from the recording as today

  @CT189 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the picker runs on the child's phone screen (the battery engine), not in the chat.
  # Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js.
  Scenario: With sa_r28_letter_pick on, the letter-sound picker plays a sound and is scored on the phone by the letter tapped
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_letter_pick is on and a child's battery has the letter-sound picker
    When an item shows five letter cards and Jugnu plays its sound
    And the child taps a card, during the sound or after it
    Then the tap counts once for that item, right when it is the letter for the sound, wrong otherwise
    And the answer keeps how many times the child played the sound again and how long after the sound the tap came
    And no right or wrong is shown on a scored item
    And with sa_r28_letter_pick off the battery runs exactly as before

  @CT190 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js.
  Scenario: With sa_r28_letter_pick on, the big speaker plays the sound again and a child who never taps is not stuck
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_letter_pick is on and an item of the letter-sound picker is on show
    When the child taps the big speaker under the cards
    Then only the item's sound plays again, never the instruction, and the replay is recorded
    And with no tap 10 seconds after the sound ends Jugnu plays it once more by itself
    And at 15 seconds Next is offered, and an item passed with Next is scored wrong

  @CT191 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js.
  Scenario: With sa_r28_letter_pick on, the first practice is shown by Jugnu and the second is the child's try
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on and the letter-sound picker's practice is on show
    When the first practice item shows
    Then the right card is lit, no card can be tapped, and once the part's sounds are loaded (or after 5 seconds) Jugnu plays the sound and says the model line
    And Next then appears, and in RDF auto the practice moves on by itself 2 seconds later
    When the child gets the second practice item wrong twice
    Then the child is asked to try again once, and then the right card is shown

  @CT192 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js.
  Scenario: With sa_r28_letter_pick on, a sound that cannot play leaves out that item only and is never said by the phone's voice
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_letter_pick is on and the sound of one letter-sound item cannot play, even after one more try
    When that item shows
    Then that item is left out: not attempted, not wrong, and the next item shows
    And the answers given before it are kept
    And a replay that cannot play leaves the item open, and the cards still take a tap
    And with fewer than 6 items whose sound played, the part runs to its end and is not rated
    And the phone's own voice never says the letter

  @CT193 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js.
  Scenario: With sa_r28_letter_pick on, coach-led, Jugnu still plays the sound and the coach sees the answer folded
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on and the battery is coach-led (RDF manual)
    When an item of the letter-sound picker shows
    Then Jugnu plays the sound from the phone, the coach does not say it
    And the coach's screen shows the sound and its letter folded away, not in the open

  @CT247 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js
  # ("a tap at speech_start + 100 ms is logged …", "two pre-sound taps …", "no timing entry …", "practice (P2) …").
  Scenario: With sa_r28_letter_pick on, a tap before the sound starts is logged and never scored
    Given sa_r28_letter_pick is on and the sound's timing is known
    When the child taps a card before the sound has started
    Then that tap is not the child's answer and the item stays on screen while the sound plays on
    And the next tap after the sound has started is the answer, with the early taps counted beside it
    And in practice the early tap gets no feedback; without the sound's timing every tap answers as before

  @CT248 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js and
  # dashboard/tests/sa-r28-mcq.service.test.js ("Next per mode …", "r9 ON, coach-led …", "r9 ON, RDF auto …").
  Scenario: With sa_r28_letter_pick or sa_r28_mcq on, Next comes after 15 s coach-led and 30 s on the child's own
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given the picker or the story questions are on, with longer question time on
    When an item waits for the child's tap
    Then coach-led Next is offered 15 s after the sound ends, and on the child's own 30 s after
    And the older maths tap parts keep their own waits

  @CT249 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js
  # ("a child replay at 8 s …", "a child replay 8 s after the first play …").
  Scenario: With sa_r28_letter_pick on, a replay restarts the wait for the auto replay and Next
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on
    When the child presses the sound button 8 s after the sound ended
    Then neither the auto replay nor Next comes while that sound plays
    And both count again from the end of that replay

  @CT250 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js
  # ("coach-led: the coach line …", "coach line: English …", "the folded target …", "sa.css: the replay pill …").
  Scenario: With sa_r28_letter_pick on, coach-led, the coach is told not to say the sound
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on and the battery is coach-led (RDF manual)
    When any picker screen shows, practice included
    Then a line above the coach's fold asks the coach not to say the sound and to press the sound button instead
    And the fold opens only when the coach taps it and is folded again on the next item
    And on the child's own run there is no such line

  @CT260 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js ("round 28 A5: …": "ur/en:
  # the open fold on every live item …", "served batteries …", "practice P2: the glyph may show …").
  Scenario: With sa_r28_letter_pick on, coach-led, the open fold never shows the letter being asked for
    # Verified on web (2026-12-11, run 20261211-162939-child-assess-engine, commit d6d460c) — promoted by promote-auto
    Given sa_r28_letter_pick is on and the battery is coach-led (RDF manual)
    When the coach taps to open the fold on a scored letter-sound item
    Then the fold shows the sound button and no letter, so the child never sees the answer's shape before choosing
    And on the practice item the fold still shows the sound and its letter

  @CT261 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js ("round 28 A5: modal: …",
  # "the item's sound never starts while the fold is open …", "the fold's own replay button …", "RDF auto: no fold …").
  Scenario: With sa_r28_letter_pick on, coach-led, the open fold takes the next tap and is logged
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on, the battery is coach-led and the coach has opened the fold on an item
    When anyone taps a letter card, the big sound button or the coach's Next
    Then that tap only closes the fold: no answer is recorded, no sound plays and the item stays
    And the next tap answers, plays the sound or moves on as usual
    And the item's sound never starts while the fold is open; it starts once the fold is closed
    And the run logs one fold_open and one fold_close for the item, the close saying whether the coach folded it or a tap closed it and which card was under that tap
    And the child's own run has no fold and logs neither

  @CT262 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js ("the picker, coach-led on a
  # 360×640 phone: …"; real browser, skipped where none is installed).
  Scenario: With sa_r28_letter_pick on, coach-led, the letter-sound screen fits a small phone in every state
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on, the battery is coach-led and the phone is 360 by 640 with the usual Urdu layout settings
    When the item is playing, has played, has a card chosen, offers Next, or has the fold open
    Then the five letter cards and the big sound button are whole on screen without scrolling and never move
    And every letter's ink sits inside its card

  @CT263 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js ("round 28 A6: scored item:
  # fold open → …", "the summary close arms the guard too …", "practice P2: the same guard …", "RDF auto (no fold) …").
  Scenario: With sa_r28_letter_pick on, coach-led, a double tap that closes the fold never also answers
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on, the battery is coach-led and the coach has opened the fold on an item
    When a tap closes the fold and a second tap lands on a letter card within 300 ms
    Then the second tap records no answer and no card is pressed, and it is logged once as a ghost tap with its card
    And a tap on a card after 300 ms answers as usual, on scored and practice items alike
    And without the fold (RDF auto) no tap is ever logged as a ghost tap

  @CT264 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js ("round 28 A6: the fold's own
  # replay …", "a fold opened in the 400 ms press window …", "the modal reads the fold's live state …", "a fold no longer
  # on the screen …").
  Scenario: With sa_r28_letter_pick on, coach-led, every opening of the fold has its closing in the log
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on and the battery is coach-led
    When the coach closes the fold with its own sound button
    Then the log shows the fold closed by that button, then the replay
    And when the coach opens the fold just after an answer, the next item logs the old fold's closing and starts folded
    And a card tapped in the same instant as the fold is opened only closes it

  @CT265 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js ("ur/en, the coach line
  # (A6): …"; real browser, skipped where none is installed).
  Scenario: With sa_r28_letter_pick on, coach-led, the coach's line keeps whole lines on a small phone
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on, the battery is coach-led and the phone is 360 by 640 with the usual Urdu layout settings
    When the coach's line shows above the fold
    Then its lines do not run into each other and its last line is whole, never under the fold

  @CT270 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js ("ur/en, the served
  # practice (A7): …"; real browser, skipped where none is installed).
  Scenario: With sa_r28_letter_pick on, coach-led, every practice screen fits a small phone with all five cards reachable
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on, the battery is coach-led and the phone is 360 by 640 with the usual layout settings
    When the practice example is modelled with its Next showing, with the coach's fold open or closed
    And the practice item is answered wrong, tried again, and answered, with the coach's fold open or closed
    Then the screen never scrolls, all five letter cards can be tapped, and the replay button does not move
    And the feedback line shows whole beside the practice label, and the fold still shows the sound and its letter

  @CT271 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js ("ur/en, the served
  # practice with the coach's Skip (A8): …" and the tablet row; real browser, skipped where none is installed).
  Scenario: With sa_r28_letter_pick and the coach's Skip instructions on, coach-led, the Skip shares the practice head row on a small phone
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick and sa_r9_skip_instructions are on, the battery is coach-led and the phone is 360 by 640
    When the practice example is modelled and the practice item is heard, answered and tried again, with the fold open or closed
    Then the Skip instructions button shows on one line at its usual size, in the same place in the head row on every practice screen
    And Jugnu, the practice label and the Skip button all sit whole on the screen and can each be tapped
    And the cards, the replay button, the Next button and the fold are where they are without the Skip button

  @CT272 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT189. Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js ("… (A8): …").
  Scenario: With sa_r28_letter_pick and the coach's Skip instructions on, coach-led, the try-again line takes the label's place
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given sa_r28_letter_pick and sa_r9_skip_instructions are on, the battery is coach-led and the phone is 360 by 640
    When the child taps a wrong card on the practice item and Jugnu asks them to try again
    Then the feedback line shows whole beside Jugnu in place of the practice label, and the Skip button is not drawn
    And when the item is shown again the practice label and the Skip button come back in the same place
    And on a tablet the same moment keeps all five cards on screen with nothing scrolling

  @CT255 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("modal fold …").
  Scenario: With sa_r28_mcq on, coach-led, the open coach fold is modal and every opening has its close
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on, the run is coach-led and the coach has opened the fold on a story question
    When the child taps a card, the replay, Jugnu, the Next or anywhere else on the screen
    Then that first tap only closes the fold and the four cards show at once; no answer, no replay, no skip
    And a second tap within 300 ms of the close is ignored and logged as a ghost tap, never scored
    And the next tap after that answers as usual, and the read-out is never interrupted by the fold
    And the screen logs fold_open and fold_close with the task and question, the close saying whether the summary, a tap (and on which card) or the question changing closed it
    And RDF auto never shows the fold, and a card tap there answers at once

  @CT256 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js (the round 5 browser rows).
  Scenario: With sa_r28_mcq on, coach-led on a 360x640 phone, the coach's Urdu answer list keeps every line whole
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and a coach-led phone shows any served Urdu story question
    When the coach opens the fold
    Then no line of the answer list touches the next, at least 2 px of clear space between their ink on every served set
    And the open fold stays on the screen, and the English list keeps its own line height

  @CT257 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js (the round 5 browser rows).
  Scenario: With sa_r28_mcq on, coach-led on a 360x640 phone, the question card keeps its descenders and the coach's line stays whole
    Given sa_r28_mcq is on and a coach-led phone shows any served question
    Then the question card's last line keeps its descenders inside the card and no Urdu question runs past two lines
    And a one-line question keeps its first line's ascenders inside the card
    And the coach's line ends above the fold's box
    And the four answer cards stay 56 px tall and on the screen, nothing scrolls

  @CT258 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("the coach's Next is in the coach's register …").
  Scenario: With sa_r28_mcq on, coach-led, the coach's Next looks like the coach's and stands away from the child's replay
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on, the run is coach-led and the Next is offered
    Then the Next is a dashed box with no fill, never a pill like the child's replay
    And it stands at least 48 px from the replay on a 360 px phone

  @CT259 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("?probe=1 …", "chosen_at_option 0 …").
  Scenario: With sa_r28_mcq on, the question itself counts as option 0
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and the debug probe is on
    When Jugnu reads the question
    Then the probe logs hl 0 when the question's clip starts and ends, and no card lights for it
    And a choice made while a replayed question is read, or before the first answer lights, records chosen_at_option 0
    And a tap during the first reading of the question is still ignored

  @CT266 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("sa_r28_mcq round 6: the task title …",
  # "ur: every served question and answer set …", "… listening, speaking, chosen, Next offered, fold open …", "modal fold: a double tap …").
  Scenario: With sa_r28_mcq on, the coach-led phone question screen has no task title and every Urdu question is whole
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and a coach runs the battery on a 360x640 phone
    When any story question is on screen
    Then the task title is not shown (the coach's line names the task and Jugnu says it)
    And no stroke of the Urdu question is cut at the top or bottom of its card, on every served question
    And the lowest answer card's ring ends at least 8 px above the bottom of the screen in every coach state
    And in RDF auto, and on a tablet in either mode, the task title is still shown
    And closing the coach's fold with its own label logs fold_close with card null

  @CT267 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("ur, the layout switches on: the coach's line keeps ≥ 2 px of ink between its lines …",
  # "en, the layout switches on: the coach's line keeps ≥ 2 px of ink between its lines …").
  Scenario: With sa_r28_mcq on, the coach's Urdu line on the coach-led phone question screen keeps its lines apart and inside its box
    Given sa_r28_mcq is on and a coach runs the battery on a 360x640 phone with the Urdu layout switches
    When a story question is on screen, in any coach state (listening, an answer read, an answer chosen, Next offered, the fold open)
    Then every line of the coach's Urdu line is at least 2 px of ink away from the next one
    And the last line's ink stays inside the coach's line box
    And the coach's line keeps its 13 px size, and the lowest answer card's ring still ends at least 8 px above the bottom of the screen
    And the English coach's line is as it was

  @CT273 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("ur: every practice state — the head row whole on the phone with the Skip on one line …",
  # "en: every practice state — the head row whole on the phone with the Skip on one line …").
  Scenario: With sa_r28_mcq on, the coach's Skip instructions sits whole in the practice question's top row on a phone
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq and the coach's Skip instructions are on and a coach runs the practice story question on a 360x640 phone
    When the practice question is on screen, in any practice state (the question read, an answer lit, the answers over, an answer chosen, the feedback shown, the coach's fold open or closed)
    Then Jugnu, the replay button and the Skip instructions button sit in one row inside the screen, each whole and tappable at its centre
    And the Skip instructions button shows its label on one line at its usual size and stays in the same place in every practice state
    And the Practice label gives its place to the Skip instructions button
    And the replay button and the Skip instructions button are at least 24 px apart
    And the question and the answer cards keep their distance from the top row
    And with the coach's fold open, a tap on Skip instructions only closes the fold
    And with the fold closed, a tap on Skip instructions goes to the part's Ready screen and nothing more is read or lit

  @CT274 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("row 31 (coach-led): the passage step …",
  # "row 31 (RDF auto): the passage step …", "row 31: the child's replay in the passage step …", "row 31 (coach-led, no Skip drawn): the coach's Next …").
  Scenario: With sa_r28_mcq on, the practice story is its own step before the practice question
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and the practice question has a practice story with its recording
    When the practice question begins, coach-led or on the child's own run
    Then Jugnu reads the practice story with the story on screen and no answer cards
    And a tap on the story does not move on
    And the child's replay button plays the story again and nothing else
    And the question follows when the story's recording ends and a moment has passed, or when the coach taps Next
    And the question screen then shows no story, and the coach's fold shows only the question and the four answers
    And Jugnu reads the question and the four answers as in the scored questions
    And a second try at the practice question does not read the story again
    And the story step is logged once with how long it took

  @CT275 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("row 31 guard (coach-led): a passage with NO clip key …",
  # "row 31 guard (RDF auto): …", "row 31 guard (…): the passage clip lost at play time …").
  Scenario: With sa_r28_mcq on, a practice story without a recording never shows on its own
    Given sa_r28_mcq is on and the practice story has no recording, or its recording fails to play
    When the practice question begins, coach-led or on the child's own run
    Then the practice question shows at once and Jugnu reads the question and its answers
    And the story never shows with the answer cards and nothing waits for a tap
    And the story step is logged once as having no recording

  @CT276 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("ur, with the Skip: the passage step whole with no cards, then all eleven practice question frames …",
  # and the same for "ur, without the Skip", "en, with the Skip", "en, without the Skip").
  Scenario: With sa_r28_mcq on, the practice question fits a coach's phone in Urdu and English
    Given sa_r28_mcq and the production screen settings are on and a coach runs the practice story question on a 360x640 phone, with or without Skip instructions
    When the practice story or the practice question is on screen, in any practice state (the story read, the question read, an answer lit, the answers over, an answer chosen, the feedback shown, the right answer shown, the coach's fold open or closed)
    Then the screen does not scroll and the story shows whole on its own step
    And all four answer cards are whole and tappable at their centres, the lowest card's ring at least 8 px above the bottom
    And the top row is the same height in every state, so the question and the cards never move
    And the feedback line shows under the cards without pushing them
    And the coach's open fold stays on the screen

  @CT277 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("row 32 (coach-led, round 11): …",
  # the "[prod] ur …" browser rows of the coach-led phone (scored states, the per-question sweep with the fold's scroll and summary, the practice frames)).
  Scenario: With sa_r28_mcq on, the coach's fold on a phone's Urdu question screens holds the question and answers and never scrolls
    Given sa_r28_mcq and the production screen settings are on and a coach runs the story questions in Urdu on a 360x640 phone inside the coach page, with a session syncing
    When a practice or scored question is on screen
    Then the coach's fold holds the question and the four answers, the question first
    And its folded title «جگنو پوچھے گا — یہ آپ نہ پڑھیں:» is the coach's visible line, whole, with the fold closed and open
    And the open fold's body never scrolls (its scroll height equals its height) and ends on the screen
    And the coach's line «جگنو سوال اور چاروں جواب خود پڑھے گا۔ …» shows above the fold on the practice story's own step, before any question
    And on a tablet, or in English, the coach's line stays above the fold as before

  @CT278 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js (every "[prod] …" and "[prod_notoggle] …" browser row: the coach page's frame, the sync dot, the language switch drawn or not).
  Scenario: With sa_r28_mcq on, the story questions fit a coach's phone inside the coach page while a session syncs
    Given sa_r28_mcq and the production screen settings are on and a coach runs the story questions on a 360x640 phone inside the coach page, with a session syncing, with or without the other language ready
    When a practice or scored question is on screen in any state, in Urdu or English
    Then the screen does not scroll and no scroll cue shows
    And all four answer cards are whole and tappable at their centres, the lowest card's ring at least 8 px above the bottom
    And the practice feedback line shows on the screen under the cards
    And nothing the child or the coach taps lies under the coach page's own buttons or the sync dot
    And the same holds on the page without the coach page's frame

  @CT252 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-skip-wait.service.test.js.
  Scenario: With sa_r28_letter_pick or sa_r28_mcq on, a skipped item says how long the child had
    Given sa_r28_letter_pick or sa_r28_mcq is on and an item's sound (or the fourth option) has finished playing
    When the item is skipped with Next, the child's own run or the coach's
    Then the answer is recorded as skipped, not right
    And it carries wait_ms, the time from the end of the last play to the skip
    And a stuck child on the child's own run reads 30 seconds or more, a coach's quick Next a few seconds
    And every other tapped task records a skipped item exactly as today

  @CT194 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the story's questions run on the child's assessment page, not in the chat.
  # Asserted in dashboard/tests/sa-r28-mcq.service.test.js.
  Scenario: With sa_r28_mcq on, Jugnu reads the question and then each of the four answers with its card lit
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and a child has read the story
    When a story question shows
    Then Jugnu reads the question while the four answer cards are dimmed and taps do nothing
    And Jugnu then reads the four answers in order, each card lit only while its own recording plays
    And after the last answer every card is ready, no card is lit and the replay button works
    And with sa_r28_mcq off the story's questions are asked aloud and answered aloud as before

  @CT195 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js.
  Scenario: With sa_r28_mcq on, a tap while the answers are read is held and the reading goes on
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and a story question is being read
    When the child taps an answer card while Jugnu is reading the answers
    Then that card stays chosen and Jugnu still reads every remaining answer
    And the chosen card is filled in the battery's colour, the brightest card on the screen, while the card being read has only a ring around it
    And a tap on another card before the choice stands moves the choice and is counted as a change
    And the choice stands 600 ms after the last answer has been read, and only then is it scored
    And a child who has not tapped by then can tap a card, which stands 600 ms later

  @CT196 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js.
  Scenario: With sa_r28_mcq on, the replay reads the question and all four answers again and keeps the choice
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and Jugnu has finished reading a question and its answers
    When the child presses the replay button or taps Jugnu
    Then Jugnu reads the question and the four answers again, each card lit in turn
    And the replay button cannot be pressed while that reading runs
    And a card the child had chosen stays chosen
    And the cards are never greyed out during the replay: a tap, even while the question is read again, is a choice that stands 600 ms after the reading ends
    And only the first reading of a question keeps the cards grey and ignores taps
    And neither Next nor the automatic replay comes during the replay: both wait their full time again from the end of the replay

  @CT197 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js.
  Scenario: With sa_r28_mcq on, the phone scores each answer and asks the same questions as before
    Given sa_r28_mcq is on
    When the child's story reading allows some of its questions
    Then the same questions are asked as the spoken questions would have been
    And each answer is scored on the phone as right or wrong, with which answer was playing at the first tap, how many times the choice changed and how many replays there were
    And a question the child does not answer offers Next after the wait, and Next counts it as wrong
    And a child who read fewer than 10 words, or stopped on the story's first line, is asked no question, coach-led too
    And a question whose recording cannot be played is left out: not asked, not wrong, and the next question shows
    And when fewer than 4 questions could be played the part is kept but not rated

  @CT198 @e2e @config-gated @P2
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js.
  Scenario: With sa_r28_mcq on, a coach-led test still has Jugnu read the questions and answers
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and the test is coach-led
    When a story question shows
    Then Jugnu reads the question and the four answers from the phone
    And the coach's screen shows the question and the answers folded away, without marking the right one

  @CT253 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js (the coach-led phone fit runs in a
  # real browser when playwright-core is present).
  Scenario: With sa_r28_mcq on, a coach-led story question fits a 360x640 phone in every coach state
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on, the test is coach-led on a 360x640 phone and the question is the bank's longest
    When Jugnu reads the question, then each answer, the child holds an answer, the Next is offered, and the coach opens the fold
    Then the four answer cards and the replay are whole on the screen and stay in the same place in every one of those states, with nothing to scroll
    And the coach's Next shows in the row with the replay, never below the cards, and the open fold lies over the screen without pushing the cards
    And the coach's line reads "Jugnu reads the question and all four answers. Do not read, translate or give the answer. Let the child tap the answer." and in Urdu «جگنو سوال اور چاروں جواب خود پڑھے گا۔ آپ نہ پڑھیں، نہ ترجمہ کریں، نہ جواب بتائیں۔ بچے کو خود جواب دبانے دیں۔»
    And with sa_r28_mcq off neither that line nor the old one shows

  @CT254 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT194. Asserted in dashboard/tests/sa-r28-mcq.service.test.js.
  Scenario: With sa_r28_mcq on, every story and story-question result names the version of the story the child had
    # Verified on web (2026-12-11, run 20261211-123707-child-assess-engine, commit 6b06ae0) — promoted by promote-auto
    Given sa_r28_mcq is on and the battery rotates between versions of the story
    When a child reads the story and answers its questions
    Then the story's result and the questions' result both name the version this phone showed, the same one
    And with no rotation both results say no version (null), never leave it out

  @CT279 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the coach's fold and the picker run on the phone screen (the battery engine), not in the chat.
  # Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js ("since_fold_ms: ...").
  Scenario: With sa_r28_letter_pick on, each scored letter answer says how long after the coach's fold closed it came
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_letter_pick is on and the test is coach-led
    When the coach opens and closes the fold on an item and the child taps a letter 400 ms later
    Then that answer keeps since_fold_ms 400
    And a tap within the ghost window after the close writes no answer at all
    And an answer on an item where no fold closed keeps since_fold_ms null, as does every answer in RDF auto
    And practice answers do not carry it, and with sa_r28_letter_pick off the answer has no since_fold_ms

  @CT280 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: as @CT279. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("since_fold_ms: ...").
  Scenario: With sa_r28_mcq on, each scored story-question answer says how long after the coach's fold closed it came
    # Verified on web (2026-12-11, run 20261211-123707-child-assess-engine, commit 6b06ae0) — promoted by promote-auto
    Given sa_r28_mcq is on and the test is coach-led
    When the coach closes the fold on a question and the child's answer that stands is tapped about 400 ms later
    Then that answer keeps since_fold_ms of about 400
    And an answer on a question where no fold closed keeps since_fold_ms null
    And with sa_r28_mcq off the answer has no since_fold_ms

  @CT281 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: needs real pixels on a 360x640 phone. Asserted in dashboard/tests/sa-r28-pick-back.service.test.js.
  Scenario: With sa_r28_letter_pick or sa_r28_mcq on, their item screens have no Back, so a phone keeps every card and the replay in reach
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_back_button is on, with every switch the tier serves
    And sa_r28_letter_pick and sa_r28_mcq are on
    When a child on a 360x640 phone reaches the second letter-sound item, or the second story question, coach-led or RDF auto
    Then no Back button is drawn on that screen
    And all five letter cards and the replay button can be tapped without scrolling, on every item from the first to the tenth
    And every other task keeps its Back, and with both switches off the Back is drawn as before

  @CT282 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: needs real pixels on a 360x640 phone. Asserted in dashboard/tests/sa-audio-check-fit.service.test.js.
  Scenario: With sa_r28_check_fit on, the Urdu sound check fits a 360x640 phone, both pictures tappable without scrolling
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_ur_fit and sa_r8_layout are on, with every switch the tier serves
    And sa_r28_check_fit is on
    When a child on a 360x640 phone in the coach page's frame reaches the Urdu sound check, coach-led or RDF auto
    Then both picture tiles, the replay button and "I can't hear" are whole on screen and can be tapped without scrolling
    And no scroll cue is drawn
    And with sa_r28_check_fit off the screen is as today, and the English phone and the tablet are unchanged either way

  @CT283 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: needs real pixels on a 360x640 phone. Asserted in dashboard/tests/sa-r28-pick-auto-practice.service.test.js.
  Scenario: With sa_r28_letter_pick on, the letter-sound practice example in RDF auto fits a 360x640 phone without scrolling
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_letter_pick is on, with every switch the tier serves
    When a child alone (RDF auto) on a 360x640 phone sees the letter-sound practice example, modelled with the pointing hand, and then tries one
    Then nothing scrolls on any practice screen, all five letter cards are whole and can be tapped, and the replay and Next are in reach
    And no scroll cue is drawn, and the tablet reads the same

  @CT284 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: needs real pixels on a 360x640 phone. Asserted in dashboard/tests/sa-r28-pick-auto-offer.service.test.js and sa-r28-mcq-auto-phone.service.test.js.
  Scenario: With sa_r28_letter_pick or sa_r28_mcq on, a child alone (RDF auto) sees Next in the head row, and nothing on the screen moves when it is offered
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_letter_pick and sa_r28_mcq are on, with every switch the tier serves
    When a child alone on a 360x640 phone leaves a letter-sound item, or a story question, unanswered until Next is offered
    Then Next is drawn in the head row beside Jugnu, in a place held for it since the item opened, never at the foot
    And every letter card, every option, the replay and Next can be tapped without scrolling, and no scroll cue is drawn
    And nothing else on the screen changes its place when Next appears, in Urdu and in English

  @CT291 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: needs real pixels on a 360x640 phone. Asserted in dashboard/tests/sa-r28-mcq.service.test.js ("RDF auto on a 360x640 Urdu phone").
  Scenario: With sa_r28_mcq on, the Urdu story question's card holds both lines of a two-line question in RDF auto on a phone
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on, with every switch the tier serves
    When a child alone (RDF auto) on a 360x640 phone reaches an Urdu story question that runs to two lines
    Then both lines of the question are drawn inside the question's card, while Jugnu reads it, after the read-out and once Next is offered
    And no part of the question's writing runs into the gap above the first answer
    And the four answer cards are whole and can be tapped without scrolling while the question is read and answered
    And coach-led, English and the tablet are unchanged, and with sa_r28_mcq off the screen is as today

  @CT287 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the practice runs on the child's phone screen (the battery engine), not in the chat.
  # Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js and sa-r28-mcq.service.test.js.
  Scenario: With sa_r28_letter_pick on, Jugnu says the practice feedback in coach-led as in RDF auto
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_letter_pick is on and a coach-led child is on the letter-sound picker's practice
    When the child taps a wrong card
    Then Jugnu says "try again" and the line also shows on the screen
    And after a second wrong tap Jugnu says the line naming the sound and the right card is shown
    And after a right tap Jugnu says the right line
    And the feedback stays on the screen until Jugnu's line ends, and never less than 1.2 seconds
    And with sa_r28_mcq on the spoken MCQ's practice feedback is said by Jugnu in coach-led the same way
    And today's tap practice in coach-led stays silent, its feedback read by the coach from the screen
    And with sa_r28_letter_pick and sa_r28_mcq off the battery runs exactly as before

  @CT288 @e2e @wip @draft @P2
  # From child-test.feature, where it was @no-mock-driver: the service worker's offline copy runs on the phone (the battery engine), not in the chat.
  # Asserted in dashboard/tests/sa-r28-timings-index.service.test.js and sa-r28-prompt-timings-offline.service.test.js.
  Scenario: A session page asks only for the word-timing files that exist, and the letter picker's prompt timings first
    Given the battery's clips are served from sa/v4 and its letter-sound prompts from sa/v5
    When the child's page, or the coach's Get ready, prepares the session for offline
    Then sa/v5/prompt_timings.json is asked for before any clip
    And the v4 word-timing files asked for are exactly those dashboard/sa/timings.index.json lists, none beside a clip that has none
    And when the index cannot be read, no v4 word-timing file is asked for and prompt_timings.json still is
    And no screen and no score changes

  @CT289 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the instruction is said on the child's phone screen (the battery engine), not in the chat.
  # Asserted in dashboard/tests/sa-r28-letter-pick.service.test.js and sa-r28-mcq.service.test.js.
  Scenario: With sa_r28_letter_pick on, Jugnu says the picker's instruction in coach-led as in RDF auto
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_letter_pick is on and a coach-led child reaches the letter-sound picker
    When the coach's screen for the picker shows
    Then Jugnu says the picker's instruction with its example sound, instead of saying that the coach will instruct
    And the coach's own line is still drawn on the coach's screen
    And on the ready screen Jugnu says the ready lines as in RDF auto
    And with sa_r28_mcq on the spoken MCQ's instruction and ready lines are said by Jugnu in coach-led the same way
    And every other task's instruction in coach-led stays the coach's to read, Jugnu saying only that the coach will instruct
    And with sa_r28_letter_pick and sa_r28_mcq off the battery runs exactly as before

  @CT290 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the practice runs on the child's phone screen (the battery engine), not in the chat.
  # Asserted in bot/tests/child-test/sa-r28-bank.test.js and dashboard/tests/sa-r28-letter-pick.service.test.js.
  Scenario: With sa_r28_letter_pick on, the picker's practice names the sound after a second wrong tap
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_letter_pick is on and a child is on the letter-sound picker's practice, coach-led or alone
    When the child taps a wrong card twice
    Then Jugnu says "The sound of this letter is:" and then the same sound the child just heard, and the right card is shown
    And the sound is never a letter's name
    And in Urdu Jugnu says «اس حرف کی آواز ہے:» and then the sound the same way
    And when the child taps the right card Jugnu says the right line as today, without repeating the sound
    And with sa_r28_letter_pick off the battery runs exactly as before

  @CT293 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the coach's press-and-hold menu inside the engine page. Asserted in
  # dashboard/tests/sa-r28-end-task-copy.service.test.js (the switch, the route's read and the menu's label).
  Scenario: With sa_r28_end_task_copy on, the coach's hold menu says End this task in Urdu in words of its own
    # Verified on web (2026-12-01, run 20261201-114955-d36f292-mock-web, commit d36f292) — promoted by promote-auto
    Given sa_r28_end_task_copy is on and a coach runs the test in Urdu
    When the coach presses and holds the corner on any coach-led screen
    Then the menu's button that ends the test reads «یہ کام ختم کریں»
    And it no longer reads «یہ حصہ ختم کریں», the words of the portal's End this section button, which is unchanged
    And in English the button reads "End this task", with the switch on or off
    And with sa_r28_end_task_copy off, or its row holding anything but true, the Urdu button reads «یہ حصہ ختم کریں» as before

  @CT295 @e2e @config-gated @P2
  # From child-test.feature, where it was @no-mock-driver: the spoken MCQ screen inside the engine page. Asserted in
  # dashboard/tests/sa-r28-mcq-nowrap.service.test.js.
  Scenario: With sa_r28_mcq on, a name or paired phrase in an Urdu story question or answer never splits across two lines
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and a child takes the Urdu story questions on a phone
    When the question «بلال کس کے ساتھ دریائے جہلم گیا؟» is shown and Jugnu reads it
    Then «دریائے جہلم» sits on one line, before Jugnu starts and after he has said «جہلم»
    And an answer such as «رنگ برنگے پھول» keeps «رنگ برنگے» on one line
    And the coach's folded copy of the question and answers keeps the same words together
    And two words that are not on the list, such as «گئے» and the word after it, can still break as before
    And the words shown, and so the clip Jugnu plays, are exactly the same as before
    And the story passage the child reads is unchanged
    And with sa_r28_mcq off the battery runs exactly as before

  @CT296 @e2e @config-gated @P2
  # From child-test.feature, where it was @no-mock-driver: the engine page's layout on a phone. Asserted in dashboard/tests/sa-r28-mcq.service.test.js
  # (real Chromium, 360×640 at DPR 3 and 2, the coach page's frame, both tiers' switches).
  Scenario: With sa_r28_mcq on, a two-line Urdu story question in RDF auto keeps its two lines apart on a phone
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and a child answers the Urdu story questions alone (RDF auto) on a 360×640 phone
    When a question that takes two lines is on the screen, such as «بلال کس کے ساتھ دریائے جہلم گیا؟»
    Then the second line's letters start below the first line's and never run into them
    And the four answers, the replay and the Next offered later are all on the screen and tappable, with nothing to scroll
    And the coach-led phone and the tablet show the question exactly as before
    And with sa_r28_mcq off there is no story question screen and nothing changes

  @CT297 @e2e @wip @draft @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: a weak link that starts a clip and then stops feeding it. Asserted in
  # dashboard/tests/sa-r28-clip-stall.service.test.js (the real voice with a stub audio, and the picker and MCQ screens).
  Scenario: A picker sound or a story question whose clip starts and then stalls is given up, not scored as heard
    Given sa_r28_letter_pick or sa_r28_mcq is on and the phone's link is weak
    When an item's sound or a question's read-out starts and then makes no progress for 5 seconds
    Then Jugnu tries the clip once more from the start
    And if it stalls again the item is set aside as unavailable within about 11 seconds: not asked, not counted, never wrong
    And a tap the child makes while that first play is stalled is dropped, never held or scored
    And a clip that plays slowly but keeps moving, or pauses for 3 seconds and then plays on, is heard as before
    And a stall on a replay the child asked for only ends that replay: the item stays open and the next tap scores
    And a line not marked clip-only still waits up to 60 seconds as before

  @CT299 @e2e @config-gated @P1
  # From child-test.feature, where it was @no-mock-driver: the engine page's layout on a phone. Asserted in
  # dashboard/tests/sa-r28-mcq-auto-practice.service.test.js (real Chromium, 360×640 at DPR 3 and 2, the coach page's
  # frame, both tiers' switches; the tablet as the control).
  Scenario: With sa_r28_mcq on, the Urdu story questions' practice in RDF auto fits a phone like the scored questions
    # Verified on web (2026-12-08, run 20261207-172513-f2e46b1-mock-web, commit f2e46b1) — promoted by promote-auto
    Given sa_r28_mcq is on and a child answers the Urdu story questions alone (RDF auto) on a 360×640 phone
    When the practice question is read out, waits for a tap, takes the child's answer and gives its feedback
    Then all four answers are whole on the screen and tappable, with nothing to scroll and no scroll cue
    And the head row (Jugnu, the practice chip, the replay) is no taller than on the scored questions
    And the four answers stay 56 px tall and at least 8 px apart, on the practice and on the scored questions
    And English, the coach-led phone and the tablet show these screens as before
    And with sa_r28_mcq off there is no story question screen and nothing changes

  @CT330 @e2e @config-gated @P1
  # The battery route serves a JSON file to the child's page. Asserted in dashboard/tests/sa-r28-mcq-practice-first.service.test.js
  # (every coach battery served ON and OFF, and a scripted child through RDF auto and RDF manual on the real engine and
  # page: the example's taps all come before the story starts, and its result is never stored). Driven on the web lane over
  # HTTP: child-assess-engine/practice-first.cjs.
  Scenario: With sa_r28_mcq_practice_first on, the story questions' practice example comes before the story
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_r28_mcq and sa_rdf_w3_forms are on, as on sandbox, and sa_r28_mcq_practice_first is on
    When a phone asks for each coach battery, in Urdu and in English
    Then the RDF auto and the RDF manual lists run the practice example, then the story, then the story questions
    And the story questions open with no practice item of their own, so nothing after the story brings a story of its own
    And the example is the story questions' own practice item, its one-line story and its question unchanged
    And Jugnu says how to answer before the example and leads into the story after it, in the battery's language, never calling it a test, each line with its recorded clip on the server
    And every other part of every battery is served as with the switch off

  @CT331 @e2e @wip @draft @negative @config-gated @P1
  # As @CT330. With the switch off (false, or no row at all) the route never calls the change, so the served battery is
  # today's byte for byte; an absent row and false are compared form by form.
  Scenario: With sa_r28_mcq_practice_first off, the story questions keep their practice example after the story, as today
    Given sa_r28_mcq and sa_rdf_w3_forms are on, as on sandbox
    And sa_r28_mcq_practice_first is off
    When a phone asks for each coach battery, in Urdu and in English
    Then no battery has a practice example part, and the RDF lists run the story, then its questions
    And the story questions still open with their practice item, its own one-line story and its question
    And each battery is the same as with the switch not set at all

  @CT317 @e2e @config-gated @P1
  # From child-test.feature: the battery route serves a JSON file to the child's page, not a chat. Asserted in
  # dashboard/tests/sa-letter-lists.service.test.js (all 16 served batteries byte for byte, every other switch off and the
  # sandbox's usual switches on). Driven on the web lane over HTTP: child-assess-engine/page-letter-lists.cjs.
  Scenario: With sa_letter_lists_v1 and sa_letters_plain_hamza off, every battery is served exactly as today
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given sa_rdf_w3_forms is on, as on sandbox, so the five-letter letter-name task is served
    And sa_letter_lists_v1 and sa_letters_plain_hamza are off
    When a phone asks for each coach battery, in Urdu and in English
    Then each battery is the same as with neither switch set at all, with today's five-letter letter-name task in its place
    And no battery holds the new letter-name lists, a repeat, a list version or a plain-letter marker
    And the Urdu Letters activity still shows waw-hamza (ؤ) and ye-hamza (ئ) where it does today

  @CT318 @e2e @config-gated @P1
  # From child-test.feature: the child's assessment page, not a chat. Asserted in dashboard/tests/sa-letter-lists.service.test.js
  # (the served battery, and the runner's passes and Back). Driven on the web lane: child-assess-engine/page-letter-lists.cjs.
  Scenario: With sa_letter_lists_v1 on, the letter names show every letter once, and start again only while the minute runs
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given sa_letter_lists_v1 is on
    When a child takes the letter-name part in English or in Urdu
    Then English shows the 26 letters A to Z once each, 13 capital and 13 small, in a mixed order, not alphabetical
    And Urdu shows 38 letters once each in a mixed order: the 36 plain letters with noon ghunna (ں) and do-chashmi he (ھ), and no hamza or madda form
    And the part is a new task (en.letter_names26, ur.letter_names38) in the place the five-letter task had, in the auto and the coach-led lists
    And a child who passes the last card with time left sees the first card again, and the list goes on until the minute ends
    And a child whom the minute stops before the last card sees no repeat
    And Back during a repeat undoes only that repeat's card, never a card of the first pass
    And the child's result says where the first pass ended and how many cards came after it

  @CT320 @e2e @config-gated @P2
  # From child-test.feature: the battery route serves a JSON file to the child's page, not a chat. Asserted in
  # dashboard/tests/sa-letter-lists.service.test.js. Driven on the web lane over HTTP: child-assess-engine/page-letter-lists.cjs.
  Scenario: With sa_letters_plain_hamza on, the Urdu letter activities show plain waw and ye
    # Verified on web (2026-12-03, run 20261203-044857-c53f59f-mock-web, commit c53f59f) — promoted by promote-auto
    Given sa_letters_plain_hamza is on
    When a phone asks for an Urdu coach battery
    Then the Urdu Letters part (hear a letter, tap it) and the Urdu letter-sounds card show plain waw (و) for waw-hamza (ؤ) and plain ye (ی) for ye-hamza (ئ), in the card grid, the options and the letter asked for
    And the Urdu letter-name part (the first part of RDF auto and RDF manual) shows plain waw and ye at its cards 31 and 32, each expecting the plain letter's name
    And Jugnu asks for the plain letter with that letter's own recording, and no item ends up with two identical options
    And each changed part carries the plain-letter marker, so its result says what the child was shown
    And every English part is unchanged

  # ── Round 7b (27 Oct tester list): every skip and stop is recorded ─────────────────────────────────────────
  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT100 @e2e @config-gated @P1
  Scenario: Every skip and stop is one event record on the session
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given a coach's Learning assessment session is running
    When the child or the coach goes Back, ends a section, ends the test, restarts the child, or the app repeats a silent section or moves a child on under 20%
    Then the session keeps one event of that type (back, end_section, end_test, restart, silence_repeat, under20_move_on) with its subtask and time
    And no such event is ever dropped by the kept-events cap

  # ── Round 7b · A · the child's screens (back, audio-gated Next, story arrow, instructions, tick prompt, T) ──
  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT108 @e2e @config-gated @P1
  Scenario: Back on the item screens, in RDF auto and RDF manual, replaces the answer
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_back_button is on and a child is on the second letter of a part shown one at a time
    When the child presses Back
    Then the letter before shows again, the part's clock keeps running, and its new pass replaces the old one
    And the session keeps one back event with its subtask, who pressed it, and from and to
    And there is no Back on the first letter, on the story, or into another part

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT110 @e2e @config-gated @P1
  Scenario: Next waits until Jugnu has finished the instructions
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_audio_gated_next is on and a part's instructions are playing in RDF auto
    Then Next (and Go on the Ready screen) cannot be pressed until Jugnu stops
    And if the voice never ends, Next works after 30 seconds

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT103 @e2e @wip @draft @config-gated @P1
  Scenario: The instructions say "say it, then press Next" (or Done), in Urdu and English
    Given sa_say_then_next is on
    Then a part read one at a time says and shows "Say each one out loud, then press Next" after its own instructions
    And the story questions say and show "Say your answer out loud, then press Done"
    And the same words stay under the item while the child answers

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT104 @e2e @config-gated @P1
  Scenario: The story shows a down arrow while more of it is below
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_story_scroll is on and the story is longer than the phone's screen
    Then the story's instructions tell the child to slide the page up to read all of it
    And an arrow under the story shows while more is below, and goes at the end

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT105 @e2e @config-gated @P1
  Scenario: Missing number (typed): the instructions say to press the tick
    # Verified on web (2026-12-11, run 20261211-162939-child-assess-engine, commit d6d460c) — promoted by promote-auto
    Given sa_tick_prompt is on and a Grade 4 or 5 child reaches the missing-number part
    When Jugnu plays the part's instruction
    Then the instructions say and show "Type the number, then press the tick ✓"

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT106 @e2e @config-gated @P1
  Scenario: The English letter sound of T is "ta"
    # Verified on web (2026-12-11, run 20261211-162939-child-assess-engine, commit d6d460c) — promoted by promote-auto
    Given sa_t_sound_ta is on
    When the child taps the letter Jugnu says on each English letter sound until T is asked
    Then Jugnu says "ta" for T in the English letter sounds, on the English and the Urdu page

  # ── Round 7b · B · the coach's controls and the auto stop-checks ─────────────────────────────────────────
  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT109 @e2e @config-gated @P1
  Scenario: The coach's End test is a tap and a question, and the ended child can be restarted
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_end_test_restart is on and a child is taking the Learning assessment (RDF auto or RDF manual)
    When the coach taps "End test (coach)" in the corner
    Then a question asks to end the child's test, with "End test" and "Keep going"
    When the coach taps "End test"
    Then the coach is back on the list, the child reads "Stopped" with a "Restart test" button, and one end_test event is kept
    When the coach taps "Restart test" and starts again
    Then a new attempt opens for the same child with a new phone id, the ended attempt is set aside (never scored, never on Results), and one restart event is kept

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT111 @e2e @config-gated @P1
  Scenario: Coach-led End this section skips to the next section
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_end_section is on and a child is taking RDF manual
    When the coach taps "End this section" and confirms
    Then the part on show ends as end_section, the rest of its section is skipped (skipped_end_section), and the test goes on at the next section (Urdu, then English, then maths)
    And one end_section event is kept
    And that session's Results say, under "How it ended", "Ended by the coach" for the part ended and "Skipped" for the parts after it, never the code

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT112 @e2e @config-gated @P1
  Scenario: RDF auto, no voice heard on a read-aloud part: a reminder and one repeat
    # Verified on web (2026-12-10, run parallel-20261209-221909, commit 102f8e9) — promoted by promote-auto
    Given sa_silence_repeat is on and a child is taking RDF auto with a working microphone
    When a read-aloud part ends with no voice heard
    Then Jugnu says (and the screen shows) to say each answer out loud, with "Try again"
    And the part runs once more from its start; the silent recording is never uploaded; one silence_repeat event is kept
    And a second silent attempt ends as before

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT113 @e2e @wip @draft @config-gated @P1
  Scenario Outline: RDF auto, a part the child does not finish: move on to the next subject
    Given sa_incomplete_move_on is on and a child is taking RDF auto
    When the child leaves "<part>" unfinished because <why>
    Then the rest of that subject is skipped (skipped_incomplete, shown as not taken) and the next subject starts (Urdu, then English, then maths); after maths the test ends
    And one incomplete_move_on event is kept with the subject, the reason "<reason>", how far the child got and the part's length
    Examples:
      | part                       | why                                               | reason          |
      | letter names (one at a time) | the time ran out before Next past the last letter | time_up         |
      | familiar words             | "I'm done" was pressed before the last word         | stopped_early   |
      | the story                  | the time ran out                                    | time_up         |
      | the story                  | the last word tapped is before the end              | last_word_early |
      | the story                  | no voice was heard for 20 seconds                   | silence         |
      | addition                   | the time ran out before the last sum                | time_up         |
      | number identification      | EGMA's stop rule ended it                           | stop_rule       |
      | maths spoken questions     | a question ran out of time with no answer           | time_up         |

  # From child-test.feature (bd-kbo9h0.31.25): moved, id, tags and text unchanged (the id leads the tags, as on this lane); the mock lane never opens this page.
  @CT114 @e2e @negative @config-gated @P1
  Scenario: RDF auto, a finished part, a coach's stop, or the switch off: no move-on
    # Verified on web (2026-12-11, run 20261211-123707-child-assess-engine, commit 6b06ae0) — promoted by promote-auto
    Given a child is taking RDF auto
    When a part is finished (every item reached, right or wrong; or "I'm done" on the story with no last-word step)
    Then the next part of the same subject follows and no incomplete_move_on event is kept
    And the last part of a subject left unfinished moves on as usual, with no event (nothing is skipped)
    And the coach's End test or End this section is never this rule
    And with sa_incomplete_move_on off, or in RDF manual, the runner moves on as before

  @CT322 @e2e @wip @draft @config-gated @P1
  # The story's read-on after its fluency minute (sa_r29_story_read_on). The child's page, not a chat. Asserted in
  # dashboard/tests/sa-r29-story-read-on.service.test.js (the runner, the served battery, the route, and the real engine
  # and screens on jsdom) and bot/tests/child-test/sa-r29-story-read-on.test.js (the minute's score, ON against OFF).
  Scenario: With sa_r29_story_read_on on, the child reads on past the minute, unrecorded, then the questions start
    Given sa_r29_story_read_on is 180
    And a child is reading the Urdu Grade 3 story in RDF auto, with its questions after it
    When the minute ends while the child is still reading
    Then the recording stops at the minute, and the story's words-correct-per-minute is the same as with the switch off
    And the story stays on screen where the child had scrolled it, with "کہانی آخر تک پڑھتے رہیں" in place of the clock, and Jugnu does not say «رک جائیں»
    And the questions start when the child taps Done, the coach taps End, or 180 seconds have passed since the story started
    And one read_on event is kept for the story, with how long the child read on and what ended it
    And in coach-led, the last-word screen follows the read-on and asks the coach for the last word read in the first minute

  @CT323 @e2e @wip @draft @negative @config-gated @P1
  # As @CT322. Asserted in dashboard/tests/sa-r29-story-read-on.service.test.js ("OFF is today", "the value") and
  # dashboard/tests/sa-r28-off-identity.service.test.js (the served batteries with the round-29 switch off).
  Scenario: With sa_r29_story_read_on off or unreadable, the story ends at the minute exactly as today
    Given sa_r29_story_read_on is off, or holds a value that is not true or a whole number of seconds from 61 to 600
    When a phone fetches a coach form battery and a child is still reading the story when the minute ends
    Then the battery is today's, with no read-on setting
    And the story ends at the minute: Jugnu says «رک جائیں۔ کوشش کرنے پر شاباش۔» in RDF auto, the coach-led last-word screen shows at once, and the questions follow as today
    And no read_on event is kept

  @CT324 @e2e @wip @draft @config-gated @P2
  # As @CT322. Asserted in dashboard/tests/sa-r29-story-read-on.service.test.js (the runner: ON).
  Scenario: With sa_r29_story_read_on on, there is no read-on where no questions follow the story
    Given sa_r29_story_read_on is 180
    When a child finishes the story inside the minute, or reads nothing aloud so the questions are skipped, or takes the game, or taps their own last word
    Then the story ends as it does with the switch off, with no read-on and no read_on event

  @CT332 @e2e @wip @draft @config-gated @P1
  # As @CT322 with @CT330 on too (both on, as on staging). Asserted in dashboard/tests/sa-r29-story-read-on.service.test.js
  # ("with the practice example ON too": the served Urdu Grade 3 coach form, a scripted child through RDF auto and RDF manual).
  Scenario: With the practice example and the read-on both on, the example comes first, then the story's minute and its read-on, then the questions
    Given sa_r28_mcq_practice_first is on and sa_r29_story_read_on is 180, with the other story switches on as on staging
    And a child is taking the Urdu Grade 3 coach form, in RDF auto or in RDF manual
    When the child does the practice example, then is still reading the story when 180 seconds have passed since it started
    Then in each subject the practice example comes before the story, and none of its answers come after the story starts
    And the story is scored on its minute as with the read-on off, and the read-on ends at 180 seconds with one read_on event
    And the story questions start only after the read-on, and in coach-led only after the last-word screen
