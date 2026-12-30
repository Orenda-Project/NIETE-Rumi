/**
 * One place to choose a model, for this deployment. bd-isn68.
 *
 * WHY. Choosing a model here is already a settings change rather than a deploy, which puts
 * this fork ahead of the main bot. But it got invented TWELVE times: `LP_AUTHOR_MODEL`,
 * `LP_AUTHOR_MODEL_MATHS_PHYSICS`, `LP_FIDELITY_MODEL`, `LP_EXTRACTION_VISION_MODEL`,
 * `VISION_MODEL`, `ROSTER_VISION_MODEL`, `TRANSCRIPT_QUIZ_MODEL`, `HCP_FEEDBACK_MODEL`,
 * `CALLS_TRANSCRIBE_MODEL`, `OPENAI_REALTIME_MODEL`, `LLM_MODEL` and
 * `LLM_DIRECT_FALLBACK_MODEL`, with four different idioms for the fallback: a literal, a
 * file constant, another function's return value, and an empty string plus logic elsewhere.
 * Nothing is wrong with any one of them. Together they mean there is no answer to "which
 * models are we running", no way to move one job for a slice of teachers, and no single
 * switch to put everything back.
 *
 * This table is that answer. Every job keeps its OWN env var and its OWN default, so with no
 * new settings written nothing changes: there is a test per job asserting the resolved model
 * equals today's expression exactly.
 *
 * HOW TO CHANGE A MODEL (bd-gr4fy.8). Every job in the Anthropic swap's scope is in JOBS below, and
 * its call site asks for `modelFor(job)` instead of writing a model of its own, so:
 *
 *   for good, in code     edit the job's `default` here, one line; its call site follows
 *   now, with no deploy   app_settings `llm_per_job` = {"<job>": "<model id>"}: tried first, with
 *                         this table's model behind it on any failure (llm-client.js)
 *   every job back        app_settings `llm_kill_switch` = true, within about a minute, no restart
 *   no settings table     env LLM_JOB_MODELS = '{"<job>": "<model id>"}', same behaviour
 *
 * A job's own env var, where it already had one, still sits between its default and the settings.
 *
 * WHAT IS ALREADY TRUE AND WORTH SAYING OUT LOUD. This deployment is already multi-vendor.
 * Lesson-plan authoring defaults to `anthropic/claude-sonnet-5`; vision, roster extraction
 * and transcript quizzes default to Google models; fidelity to an OpenAI one. The first
 * Claude swap did not need doing here, it already happened.
 */

/**
 * job -> { env, default, note, settingsAtSite }
 *   env      the variable that already overrides this job, kept for compatibility
 *   default  what it falls back to today, read out of the shipping code
 *   settingsAtSite  the call site resolves its model through `resolveModelForJob` WITH the
 *            settings, so the whole chain (per job, per language, rollout, kill switch) has been
 *            applied by the time the request reaches llm-client. The per-job override there must
 *            not apply the row a second time, over a finer choice; it only stands the job's own
 *            model behind whatever the site chose (bd-gr4fy.6).
 *
 * Verified against develop on 9 Sep 2026, file and line in `site`.
 */
const JOBS = {
  'lp.author': {
    env: 'LP_AUTHOR_MODEL', default: 'anthropic/claude-sonnet-5',
    site: 'shared/config/lp612-flags.js:79',
    note: 'a maths request checks LP_AUTHOR_MODEL_MATHS_PHYSICS first; see familyEnv',
    familyEnv: { maths: 'LP_AUTHOR_MODEL_MATHS_PHYSICS' },
  },
  'lp.fidelity': {
    env: 'LP_FIDELITY_MODEL', default: 'openai/gpt-5.6-luna',
    site: 'shared/services/coaching/fidelity/fidelity-analyzer.js',
  },
  'lp.extractVision': {
    env: 'LP_EXTRACTION_VISION_MODEL', default: 'google/gemini-3.1-flash-lite', // bd-0wxqmc: 2.5-flash withdrawn 1 Dec; matches prod llm_per_job
    site: 'shared/services/lp-vision-ocr.service.js:21',
  },
  // bd-lk7e3f.32.6 (v93): OpenAI retires the old model on 14 Jan 2027. gpt-6-luna passed every gate on 19 real photos
  // (the v2 JSON reading and the v1 description); gpt-5.4-mini passed too and copied more of each photo's text,
  // but the rule takes luna first (v93 RESULTS.md).
  'vision.analyse': {
    env: 'VISION_MODEL', default: 'gpt-6-luna',
    site: 'shared/services/vision.service.js',
    settingsAtSite: true,
  },
  'roster.extract': {
    env: 'ROSTER_VISION_MODEL', default: 'google/gemini-3.1-flash-lite', // bd-lk7e3f.32.18.1: the preview's last day is 28 Dec; matches prod llm_per_job
    site: 'shared/services/roster/roster-extraction.service.js:35',
  },
  'quiz.transcript': {
    env: 'TRANSCRIPT_QUIZ_MODEL', default: 'google/gemini-3.8-flash', // bd-lk7e3f.32.21: 3.7-flash's last day is 28 Jan 2027; matches prod llm_per_job
    site: 'shared/services/quiz/transcript-quiz-llm.js:22',
  },
  'quiz.keyVerify': {
    // The blind solve: every lesson quiz (transcript and lp_v8) is answered once by a model
    // that is NOT shown the keys, before a row is stored. It checks the author's work, so it
    // runs on a DIFFERENT and stronger model than quiz.transcript by default -- a solver that
    // shares the author's blind spots agrees with the author's mistakes. Claude Sonnet 5 is
    // already served to this deployment through the same OpenRouter client (lp.author).
    env: 'TRANSCRIPT_QUIZ_VERIFY_MODEL', default: 'anthropic/claude-sonnet-5',
    site: 'shared/services/quiz/transcript-quiz-key-verify.service.js',
  },
  'assessment.generate': {
    // bd-jntcx. Found from the first production spend data, not by reading the code: at
    // $11.34/day this is the second largest line in NIETE, behind only lp.author — and it was
    // not in this table at all. Picked the way vision.analyse used to be, from a constant
    // evaluated once at import, so no settings row, changed variable or incident could move it.
    //
    // BOTH language variables live in familyEnv, and `env` is a THIRD name that nothing sets
    // today. The service reads ASSESSMENT_GEN_MODEL_ENG for English and
    // ASSESSMENT_GEN_MODEL_URDU for Urdu, each falling back to the literal and NEVER to each
    // other. Naming one of them as `env` would make it the other's fallback, so setting
    // English alone would silently move Urdu too. Pointing `env` at a new, unset name keeps
    // that exactness and earns a useful level: ASSESSMENT_GEN_MODEL moves BOTH languages at
    // once, while either family variable still overrides it.
    env: 'ASSESSMENT_GEN_MODEL', default: 'google/gemini-3.1-pro-preview',
    site: 'shared/services/assessment/assessment-generation.service.js:29',
    familyEnv: { eng: 'ASSESSMENT_GEN_MODEL_ENG', urdu: 'ASSESSMENT_GEN_MODEL_URDU' },
    settingsAtSite: true,
  },
  'assessment.generate.fde': {
    // Board-pattern papers, one call per section. A bake-off found a different model writes them
    // better for less, so they can be moved on their own, both languages at once, without moving
    // plain papers. With its variable unset it INHERITS assessment.generate, family variables and
    // all, so a pattern paper resolves exactly as it did before this job existed; the call site
    // then uses assessment.generate's own resolution, settings rows included.
    // `default` is assessment.generate's literal, for readers of this table; `inherits` is
    // consulted first, so it is reached only through that job.
    env: 'ASSESSMENT_GEN_MODEL_FDE', default: 'google/gemini-3.1-pro-preview', inherits: 'assessment.generate',
    site: 'shared/services/assessment/assessment-generation.service.js',
    settingsAtSite: true,
  },
  'assessment.generate.secondary': {
    // bd-t8eevw. G6-8 plain papers (free-secondary.service.js), so they can move on their own: the
    // round-4 eval (bd-rzjnjp) passed Haiku there and nowhere else. G9-12 stay on assessment.generate.
    // Unset, it INHERITS assessment.generate exactly, as the board-pattern job does.
    env: 'ASSESSMENT_GEN_MODEL_SECONDARY', default: 'google/gemini-3.1-pro-preview', inherits: 'assessment.generate',
    site: 'shared/services/assessment/free-secondary.service.js',
    settingsAtSite: true,
  },
  'assessment.generate.objective': {
    // bd-rzjnjp.6. G1-5 objective-only and maths plain papers (not topic papers), so they can move on
    // their own: the round-8 eval (bd-rzjnjp) passed Flash there. Unset, it INHERITS assessment.generate.
    env: 'ASSESSMENT_GEN_MODEL_OBJECTIVE', default: 'google/gemini-3.1-pro-preview', inherits: 'assessment.generate',
    site: 'shared/services/assessment/assessment-generation.service.js',
    settingsAtSite: true,
  },
  'assessment.review': {
    // bd-5jmnfj.38.31, approved by Amena 2026-11-06. The check of a generated paper's MCQs (its
    // distractors, two defensible options, an odd-one-out key) by a model that did NOT write it, so it
    // does not share the writer's blind spots. Its default is of another family than
    // assessment.generate's; the call site still compares families on the models in force and takes
    // FALLBACK['assessment.review'] when this one is the writer's family. Board papers reuse it.
    env: 'ASSESSMENT_REVIEW_MODEL', default: 'anthropic/claude-sonnet-5',
    site: 'shared/services/assessment/free-secondary.service.js',
  },
  'hcp.feedback': {
    // v106 (bd-lk7e3f.32.14.4): it rode the platform default (LLM_MODEL, openai/gpt-4o, retiring 14 Jan 2027); now a
    // default of its own, gpt-6-luna, with room to reason in its call (the site)
    env: 'HCP_FEEDBACK_MODEL', default: 'gpt-6-luna',
    site: 'dashboard/routes/hcp.routes.js',
  },
  // bd-s1oo0.5 — the child test's AI marking (EGRA/EGMA, ICT). The May 2026 study stack,
  // HARNESS_RESULTS §8: every default here is the model that study measured for that job.
  'childTest.counts': {
    env: 'CHILD_TEST_MODEL_COUNTS', default: 'google/gemini-3.8-flash',
    site: 'shared/services/child-test/scoring/story.js',
  },
  'childTest.labeller': {
    env: 'CHILD_TEST_MODEL_LABELLER', default: 'google/gemini-3-flash-preview',
    site: 'shared/services/child-test/scoring/labeller.js',
  },
  'childTest.comprehension': {
    env: 'CHILD_TEST_MODEL_COMPREHENSION', default: 'google/gemini-3-flash-preview',
    site: 'shared/services/child-test/scoring/comprehension.js',
  },
  'childTest.phonics': {
    env: 'CHILD_TEST_MODEL_PHONICS', default: 'google/gemini-3.8-flash',
    site: 'shared/services/child-test/scoring/phonics.js',
  },
  'childTest.wordProblem': {
    env: 'CHILD_TEST_MODEL_WORD_PROBLEM', default: 'google/gemini-3-flash-preview',
    site: 'shared/services/child-test/scoring/maths.js',
  },
  'childTest.vision': {
    env: 'CHILD_TEST_MODEL_VISION', default: 'google/gemini-3.1-pro-preview',
    site: 'shared/services/child-test/scoring/maths-photo.js',
  },
  // bd-s1oo0.38 (L20): the child number off a strip photo, read at receipt (bounded, one attempt).
  'childTest.childNo': {
    env: 'CHILD_TEST_MODEL_CHILD_NO', default: 'google/gemini-3.8-flash',
    site: 'shared/services/child-test/scoring/child-no.js',
  },

  // ---- bd-gr4fy.8: every other job in the Anthropic swap's scope, promoted from TELEMETRY_ONLY_JOBS.
  // Each default is EXACTLY what its call site sent before (pinned in tests/llm/single-source-guard),
  // and the call site now asks for it with modelFor(job), so this table is the one place a job's own
  // model is written. `env: null` = the job never had a variable of its own, and none is invented:
  // the `llm_per_job` settings row (or LLM_JOB_MODELS) moves it with no deploy, with this model
  // behind it, and `llm_kill_switch` puts it back.
  // bd-lk7e3f.32.5 (v87, the user's decision 8 Dec 2026): OpenAI retires the old model on 14 Jan 2027. gpt-5.4-mini missed
  // v87's bar by one (it cut off 5 of 15 long voice replies, gpt-4.1-mini 3, the rule allowed 4); moved anyway, written down.
  'chat.respond': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/openai.service.js' },
  // bd-lk7e3f.32.1 (v87): OpenAI retires the old model on 14 Jan 2027; gpt-6-luna came back empty at this small limit, so gpt-5.4-mini.
  'chat.intent': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/openai.service.js' },
  // bd-lk7e3f.32.6 (v93): OpenAI retires the old model on 14 Jan 2027; gpt-6-luna came back empty or cut off on 9 of 12
  // at this 50-token limit, so gpt-5.4-mini.
  'chat.topic': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/openai.service.js' },
  // createChatCompletion's default: video slides and the two video topic prompts.
  'chat.completion': { env: null, default: 'gpt-4o-mini', site: 'shared/services/openai.service.js' },
  // bd-lk7e3f.32.1 (v87): OpenAI retires the old model on 14 Jan 2027; gpt-6-luna came back empty at this small limit, so gpt-5.4-mini.
  'lang.detect': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/language-detector.service.js' },
  // bd-lk7e3f.32.6 (v93): OpenAI retires the old model on 14 Jan 2027; its request turns thinking off, and gpt-6-luna
  // passed every gate there.
  'lp.editIntent': {
    env: 'LP612_EDIT_INTENT_MODEL', default: 'openai/gpt-6-luna',
    site: 'shared/services/lp612-edit-intent.service.js',
  },
  // bd-lk7e3f.32.13.4 (v101): OpenAI retires gpt-4o-mini on 14 Jan 2027. On 24 real uploaded plans, gpt-6-luna with the
  // call's limit raised to 4,000 (it reasons first; at 1,200 it was cut off on 20 of 24) passed T1-T4 and T6 but missed
  // T5, word overlap with production's own gpt-4o-mini parse (0.41 against 0.67), and the blind read was inconclusive;
  // after unblinding, the cited omissions that held were 1 for luna against 27 for gpt-4o-mini. Moved with those bars
  // written down (the user, 11 Dec 2026: "all nine"). Its call gives it the room (the site; 12,000 since bd-lk7e3f.32.22).
  'lp.extractText': { env: null, default: 'gpt-6-luna', site: 'workers/lesson-plan-extraction.worker.js' },
  // v106 (bd-lk7e3f.32.14.4): it ran getDefaultModel(), the platform default; now a default of its own, gpt-5.4-mini
  // (extraction to JSON at temperature 0).
  'attendance.voiceExtract': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/voice-attendance.service.js' },
  // bd-lk7e3f.32.12.2 (v100): capstone marking rode the platform default (LLM_MODEL, openai/gpt-4o in production), which
  // OpenAI retires on 14 Jan 2027. On 200 real marked answers x 2 runs no candidate cleared every gate; gpt-6-luna with
  // room to think ("lunaroom") is the only one that passed every safety gate and stayed steady. Moved with its missed bars
  // written down (the user, 11 Dec 2026): Q1 the stored mark equals production's on 56.5% (bar 76.3) and false passes
  // 30.8% of the answers production failed (bar 15.4; weighted to production's mix the pass rate moves -0.6 to -1.0
  // points, the changes running both ways). Its own default now, so a change of LLM_MODEL no longer moves it. Its call
  // gives it the room (the site).
  'training.capstoneScore': { env: null, default: 'gpt-6-luna', site: 'shared/services/training/capstone-delivery.service.js' },
  // bd-lk7e3f.32.6 (v93): OpenAI retires the old model on 14 Jan 2027; gpt-6-luna passed every gate on all three.
  'helper.capabilityDetect': { env: null, default: 'gpt-6-luna', site: 'shared/services/helper-agent.service.js' },
  'helper.capabilityGuidance': { env: null, default: 'gpt-6-luna', site: 'shared/services/helper-agent.service.js' },
  'helper.capabilityDefault': { env: null, default: 'gpt-6-luna', site: 'shared/services/helper-agent.service.js' },
  // bd-lk7e3f.32.13.8: off gpt-4o / gpt-4o-mini, which OpenAI retires on 14 Jan 2027. No call in the 60 days to
  // 10 Dec 2026, so none was checked on its own inputs: moved by analogy with the main bot's helpers, with that bar
  // written down. gpt-5.4-mini, not gpt-6-luna: luna reasons inside the call's limit and was empty at limits this
  // small; gpt-5.4-mini spends none by default and takes the call's temperature, so each request is unchanged.
  'helper.guidance': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/helper-agent.service.js' },
  'helper.stuckRecovery': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/helper-agent.service.js' },
  // bd-lk7e3f.31.5: OpenAI shuts gpt-5-mini down on 11 Dec 2026, and a settings row cannot save a job from that: a moved
  // job keeps this default behind the row, and the kill switch puts every job back on it. So five defaults below move
  // (completeJson, observeDebrief, enhance, acknowledgement, narrative), each to the cheaper of OpenAI's two named
  // successors that did as well as gpt-5-mini on real inputs (offline, 26-30 Nov 2026: each request built by this code,
  // only the model id changed): delivered, in shape and in the report's language. The client sends a bare id as
  // `openai/<id>`, as before; no field of any request changes. OpenRouter's price on OpenAI's endpoint, read from
  // openrouter.ai/api/v1/models on 1 Dec 2026, $ per million tokens (input / output / cache read / cache write):
  // gpt-6-luna 0.10 / 0.50 / 0.01 / 0.125 and gpt-6.1-terra 1.00 / 5.00 / 0.05 / 1.25, both twice that above 272,000
  // prompt tokens; gpt-5-mini 0.25 / 2.00 / 0.025. For reading only: spend is what OpenRouter bills (usage.cost,
  // utils/model-cost.js), never a table.
  // bd-lk7e3f.31.9: the last four on gpt-5-mini (observe2.moments, coaching.videoReco, coaching.commitmentCard,
  // coaching.cardLocalise) move to gpt-6-luna, NOT CHECKED on these jobs. Each runs only on a hand-back, the kill switch
  // or a removed row: 17 Nov-1 Dec the card ran 2,362 times on Claude Sonnet 5 with 1 hand-back, the localisation 545
  // with 1, the moments and the video pick not at all. gpt-6-luna delivered the main bot's commitment card 8/8 as a
  // backup (offline, 26 Nov 2026). Their requests are unchanged but the id, the video pick's low effort included.
  // bd-lk7e3f.31.7 (a product decision): no successor kept the lesson scores teachers see. gpt-5.4-mini at low reasoning
  // effort was the nearest of every arm tried on 12 lessons (offline, 26 Nov-2 Dec 2026; Claude Haiku 5.5 and Sonnet 5.5
  // at set efforts included, 8-11 points lower): delivered 12/12, overall gap 3.0-3.3 (limit 4.2), but exact indicator
  // agreement 77.4-77.8% against a 77.9% floor and 3 band changes against a limit of 2; scores 1.8-3.2 points lower on
  // average. Without the Urdu-script sentence in the FICO focus-area directive (fico-framework.js) it wrote the focus area
  // outside Urdu on 5 of 9 Urdu lessons; with it, 0 of 9. OpenRouter, OpenAI endpoint, 2 Dec 2026: 0.75 / 4.50 / 0.075 (no
  // cache write), about $391-399 a month against gpt-5-mini's $230. The effort is on the scoring request
  // (gpt5-mini.service.js analyzePedagogy), where a moved call takes it too.
  'coaching.pedagogy': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/gpt5-mini.service.js' },
  // gpt-6-luna: the teacher's debrief notes and the judge, valid and in her language 8/8 and 8/8 (gpt-5-mini 7/8, 5/8).
  'coaching.completeJson': { env: null, default: 'gpt-6-luna', site: 'shared/services/gpt5-mini.service.js' },
  // bd-gr4fy.15: the coach's /observe debrief guide and feedback card (and its repair), through completeJson's
  // `job` option under their own name, so they and its other consumers can run on different models.
  // gpt-6-luna: the feedback card 19/20 (gpt-5-mini 7/20). Its evidence comes back in English where gpt-5-mini quoted
  // the officer's Urdu word for word (found in the transcript 1 of 58, gpt-5-mini 28 of 57).
  'coaching.observeDebrief': {
    env: null, default: 'gpt-6-luna', site: 'shared/services/observe/observe-debrief.service.js',
  },
  // bd-08qvls.1: the /observe2 moments call and its label check, through completeJson's `job` option under their
  // own name, so they can run on Claude Sonnet 5.5 (16 Oct eval) without moving the other completeJson consumers.
  'observe2.moments': { env: null, default: 'gpt-6-luna', site: 'shared/services/observe/observe2/moments.js' }, // NOT CHECKED (31.9)
  // bd-aqotzx: "does this portal recording sound like a class being taught?" — one small call after transcription,
  // through completeJson's `job` option. gpt-4.1-mini is the model the 4,760-session dry run measured.
  // bd-lk7e3f.32.1 (v87): OpenAI retires gpt-4.1-mini on 14 Jan 2027; gpt-6-luna answered all 14 checks as gpt-4.1-mini did.
  'coaching.classCheck': { env: null, default: 'gpt-6-luna', site: 'shared/services/coaching/portal-class-check.js' },
  // bd-k10vyi (queue #423): who is the coach in a debrief, named from what is said, behind app_settings debrief_role_pass.
  // gpt-6-luna with the always-guess prompt named the coach right in 39 of 40 (the word-count rule 16 of 40, 15 swapped);
  // Claude Haiku 5.5 behind it did the same, 39 of 40. Both ran through completeJson's `job` option.
  'coaching.debriefRolePass': { env: null, default: 'gpt-6-luna', site: 'shared/services/observe/debrief-role-pass.js' },
  'coaching.debriefRolePassFallback': { env: null, default: 'anthropic/claude-haiku-5.5', site: 'shared/services/observe/debrief-role-pass.js' },
  // bd-gzfdu9: the training-video picker (one call per coaching report, behind VIDEO_RECO_ENABLED), through
  // completeJson's `job` option under its own name, so it can be moved or priced apart from the other consumers.
  // `reasoning`: a 6-way choice with a fixed quote needs no long hidden reasoning (evals 18:47Z: 2,000–2,800 tokens, 22–33 s at the default).
  'coaching.videoReco': {
    // gpt-6-luna, NOT CHECKED (bd-lk7e3f.31.9, above); VIDEO_RECO_MODEL still overrides it.
    env: 'VIDEO_RECO_MODEL', default: 'gpt-6-luna', site: 'shared/services/coaching/video-reco/select.js',
    reasoning: { env: 'VIDEO_RECO_REASONING', default: 'low' },
  },
  // bd-lk7e3f.32.12.1 (v100): OpenAI retires gpt-4o-mini on 14 Jan 2027. On 30 real sessions x 2, gpt-6-luna with the
  // call's limit raised to 4,000 cleared every gate (F1 no shape failure, F2 evidence complete on all, F3 non-English 10
  // of 60 against gpt-4o-mini's 17) at $0.00051 a call against $0.00077, never cut off at 4,000. Its estimate sits about
  // 33 points below production's stored one; it is shown only when the engine's own measurement is missing, which was
  // the case for none of the 30 sessions. Its call gives it room to think (the site).
  'coaching.fidelityFallback': { env: null, default: 'gpt-6-luna', site: 'shared/services/gpt5-mini.service.js' },
  // gpt-6-luna: as good as gpt-5-mini on every count; gpt-6.1-terra left two debrief criteria null on every lesson.
  'coaching.enhance': { env: null, default: 'gpt-6-luna', site: 'shared/services/gpt5-mini.service.js' },
  // bd-lk7e3f.32.13.8: off gpt-4o (retires 14 Jan 2027); no call in 60 days, unchecked on own inputs (see helper.guidance).
  'coaching.reflectiveQuestion': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/gpt5-mini.service.js' },
  // bd-lk7e3f.32.1 (v87): OpenAI retires the old model on 14 Jan 2027; gpt-6-luna came back empty at this small limit, so gpt-5.4-mini.
  'coaching.inferTopic': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/gpt5-mini.service.js' },
  // bd-lk7e3f.32.1 (v87): OpenAI retires the old model on 14 Jan 2027; gpt-6-luna came back empty at this small limit, so gpt-5.4-mini.
  'coaching.inferSubject': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/gpt5-mini.service.js' },
  // bd-lk7e3f.32.2 (v88): OpenAI retires gpt-4o-mini on 14 Jan 2027; gpt-5.4-mini delivered 25 of 25 summaries, gpt-6-luna was cut
  // off on 12 of 25 at the call's 500-token limit. The job's own model, and the one a Claude Haiku 5.5 row would keep behind it.
  'coaching.priorFeedback': { env: null, default: 'gpt-5.4-mini', site: 'shared/services/gpt5-mini.service.js' },
  // bd-lk7e3f.32.15 (v97): OpenAI retires gpt-4o on 14 Jan 2027. gpt-6-luna passed every gate on 32 real debriefs x 2 but
  // one, by one script (Urdu scripts with a digit, 4 against gpt-4o's 3, each the plan figure this prompt asks for
  // exactly); moved by the user's decision, 10 Dec 2026, with that bar missed. Its call gives it room to think (the site).
  'coaching.voiceDebrief': { env: null, default: 'gpt-6-luna', site: 'shared/services/gpt5-mini.service.js' },
  // gpt-6-luna, NOT CHECKED. In the week looked at (19-26 Nov 2026) this ran once on gpt-5-mini, a hand-back with no
  // correlation or user id, so no input could be shown to be this site's own request and nothing was run on it. Chosen
  // as the cheaper successor; watch its hand-backs after the move.
  'coaching.acknowledgement': {
    env: null, default: 'gpt-6-luna', site: 'shared/services/coaching/reflective-conversation.service.js',
  },
  // gpt-6.1-terra: delivered, in shape and in the report's language 8/8; gpt-6-luna wrote one English report in Urdu.
  'coaching.narrative': {
    env: null, default: 'gpt-6.1-terra', site: 'shared/services/coaching/report-v2/narrative.service.js',
  },
  // gpt-6-luna, NOT CHECKED on NIETE (bd-lk7e3f.31.9, above): the backup behind Claude Sonnet 5 for both.
  'coaching.commitmentCard': {
    env: null, default: 'gpt-6-luna', site: 'shared/services/coaching/coaching-card/commitment-card.service.js',
  },
  'coaching.cardLocalise': {
    env: null, default: 'gpt-6-luna', site: 'shared/services/coaching/coaching-card/commitment-card.service.js',
  },
  // Its own OpenRouter client and ladder: this model twice, then FALLBACK['coaching.questionRouter'].
  'coaching.questionRouter': {
    env: null, default: 'deepseek/deepseek-v3.2', site: 'shared/services/coaching/reflective-questions/llm-router.service.js',
  },
  // bd-gr4fy.12: the corpus of moments the reflective question is built from, on the same ladder (this
  // model twice, then its FALLBACK) under its own name, so it and the question can run on different models.
  'coaching.reflectiveCorpus': {
    env: null, default: 'deepseek/deepseek-v3.2', site: 'shared/services/coaching/reflective-questions/llm-router.service.js',
  },
  // Shares lp.fidelity's variable, exactly as the extractor always did.
  'lp.extractUpload': {
    env: 'LP_FIDELITY_MODEL', default: 'openai/gpt-5.6-luna', site: 'shared/services/coaching/fidelity/lp-upload-extractor.js',
  },
  // GB K-5 v10 card written on request (bd-rj6w0n.14.16.6): the moves read, then the card itself.
  'lp.v10moves': { env: 'LP_V10_MOVES_MODEL', default: 'anthropic/claude-sonnet-5', site: 'shared/services/lp-v10-card/moves.js' },
  'lp.v10card': { env: 'LP_V10_CARD_MODEL', default: 'anthropic/claude-sonnet-5', site: 'shared/services/lp-v10-card/author.js' },
  // Make my own, grades 1–5 (bd-snkn32.4): a day's slide script rewritten for one teacher's class. No env var of its own
  // (no new LP flag); the per-job override moves it.
  'lp.k5own': { env: null, default: 'anthropic/claude-sonnet-5', site: 'shared/services/lp-k5-own-author.js' },
  // Make my own AI reviewer: scores a finished own plan against gate v2 for shared-library eligibility
  // only. A cheaper model than the author; no env var of its own, the per-job override moves it.
  'lp.ownReview': { env: null, default: 'anthropic/claude-haiku-4-5', site: 'shared/services/lp612-own-reviewer.js' },
  // Make my own from a goal or topic (bd-snkn32.56): the content-accuracy check of a book-less plan, for the shelf only.
  'lp.ownAccuracy': { env: null, default: 'anthropic/claude-sonnet-5', site: 'shared/services/lp612-own-accuracy.js' },
  // These four call api.openai.com directly on their own client, so their model must be one it serves:
  // a bare OpenAI id and no env var. Only the per-job override (which routes it) moves them elsewhere.
  // v106 (bd-lk7e3f.32.14.4): the quiz jobs off the 14 Jan models; generation from a teacher's free text on gpt-5.4-mini
  // (v104: gpt-6-luna asked back on 2 of 20), the insight and the post-quiz chat on gpt-6-luna with room.
  'quiz.generate': { env: null, default: 'gpt-5.4-mini', lane: 'openai-direct', site: 'shared/services/quiz/quiz-generation.service.js' },
  'quiz.insight': { env: null, default: 'gpt-6-luna', lane: 'openai-direct', site: 'shared/services/quiz/quiz-report.service.js' },
  'quiz.session': { env: null, default: 'gpt-6-luna', lane: 'openai-direct', site: 'shared/services/quiz/quiz-session.service.js' },
  'quiz.videoReport': {
    env: null, default: 'gpt-5.4-mini', lane: 'openai-direct', site: 'shared/services/quiz/video-quiz-report.service.js',
  },

  'platform.default': {
    env: 'LLM_MODEL', default: 'openai/gpt-4o',
    site: 'shared/services/llm-client.js:34',
  },
};


/**
 * WHAT EACH JOB FALLS BACK TO, frozen at what it runs today. bd-4uw7n.
 *
 * The fallback is the model the job ALREADY WORKS WITH. Move a job to Anthropic later and this
 * still names what it used to run, which is the only model anybody has validated for it.
 *
 * An earlier cut of this sent every non-OpenAI model to a blanket `openai/gpt-4o`, on the
 * reasoning that a fallback answers "this supplier cannot serve us", a fact about the supplier
 * rather than the job. Half right. WHETHER to fall back is about the supplier; WHAT to fall
 * back to is entirely about the job. Concretely, that blanket would have failed roster
 * extraction over from a model chosen for being cheap to one around 17x the price, swapped the
 * model the transcript-quiz pipeline was validated against, and pointed lesson-plan authoring
 * at something no rubric has ever been run against. One of them only worked by luck, because
 * gpt-4o happens to do vision.
 *
 * FROZEN, NOT DERIVED. Reading it off the current primary would mean that setting
 * LP_AUTHOR_MODEL=anthropic/claude-opus-5 makes the "fallback" resolve to claude-sonnet-5:
 * still Anthropic, and useless when Anthropic is the thing that is down.
 *
 * `null` means no fallback, and that is a real answer, not a gap to fill later:
 *   - the job already runs OpenAI, so it IS the floor and has nothing behind it
 *   - or it already runs Anthropic with no OpenAI predecessor anybody validated. Naming one
 *     would be a guess dressed as a decision.
 */
const FALLBACK = {
  'lp.author':        null,  // already Anthropic; no validated OpenAI predecessor
  'lp.fidelity':      null,  // already OpenAI, the floor
  'lp.extractVision': 'google/gemini-3.5-flash-lite',  // bd-0wxqmc: 2.5-flash withdrawn; differs from the default on purpose
  'vision.analyse':   'openai/gpt-6-luna',  // bd-lk7e3f.32.6: its new default; gpt-4.1-mini retires on 14 Jan 2027
  'roster.extract':   'google/gemini-3.5-flash-lite',  // bd-lk7e3f.32.18.1: the preview's last day is 28 Dec; differs from the default on purpose
  'quiz.transcript':  'google/gemini-3.5-flash-lite',  // bd-0wxqmc: 2.5-flash withdrawn; differs from the default on purpose
  // New job, no validated predecessor: a supplier outage fails the solve, and the solve
  // FAILS OPEN (the quiz ships as authored, recorded as meta.key_verify.status 'error').
  // Falling back to the author's own model would verify the author with itself.
  'quiz.keyVerify':   null,
  'assessment.generate': 'google/gemini-3.1-pro-preview',  // what it already runs
  // The call site names the paper's own model (per language) as its fallback; this is the floor.
  'assessment.generate.fde': 'google/gemini-3.1-pro-preview',
  'assessment.generate.secondary': 'google/gemini-3.1-pro-preview',
  'assessment.generate.objective': 'google/gemini-3.1-pro-preview',
  // The alternative the call site takes when the writer is on assessment.review's own family.
  'assessment.review': 'google/gemini-3.1-pro-preview',
  'hcp.feedback':     null,  // falls through to the platform default, which is the floor
  // bd-s1oo0.5: no validated alternative for any child-test job. A supplier outage leaves that
  // section's marks empty with confidence 0 (ai_status 'partial') and the coach marks it.
  'childTest.counts':        null,
  'childTest.labeller':      null,
  'childTest.comprehension': null,
  'childTest.phonics':       null,
  'childTest.wordProblem':   null,
  'childTest.vision':        null,
  'platform.default': null,  // the floor
  // bd-gr4fy.8: the question router's own ladder already retried on this model; it now reads it here.
  'coaching.questionRouter': 'openai/gpt-5.4',
  // bd-gr4fy.12: the corpus step shares that ladder, so the same retry model.
  'coaching.reflectiveCorpus': 'openai/gpt-5.4',
};

/**
 * Jobs that are LABELLED BUT NOT ROUTED. bd-jntcx.
 *
 * These names exist so spend can be attributed; they are deliberately NOT in `JOBS`, and that
 * distinction is the whole point. A name in `JOBS` is a promise that setting its env var or a
 * settings row changes which model runs. These call sites still carry their own model literal
 * and do not consult the registry, so making that promise here would be exactly the
 * "defined is not working" trap: an operator sets COACHING_PEDAGOGY_MODEL, nothing happens,
 * and nothing says why.
 *
 * What they DO buy, today: the first production day showed $85.76 of $173.97 spent with no
 * `job` at all, $54.35 of it on gpt-5-mini from this one cluster. A name turns that into a
 * line you can read.
 *
 * Promoting one is a separate, deliberate change: move the call site onto
 * getClientForModel(model, { job }) or resolveModelForJob(), add it to JOBS with its current
 * model as the default and to FALLBACK with that same model frozen, and drop it from here.
 * Until then the label is telemetry and nothing else -- `fallbackForJob` still rejects these
 * names, which is correct: an unrouted job has no fallback to arm.
 */
const TELEMETRY_ONLY_JOBS = Object.freeze([
  // bd-gr4fy.8 promoted every job in the Anthropic swap's scope out of this list and into JOBS
  // (the coaching cluster, chat, helper, the quiz services, the router, language detection, LP
  // extraction and edit intent, attendance, capstone scoring). What is left was outside that scope:
  // no NIETE production traffic in the week before (6 Oct 2026), and each call site still writes
  // its own model. Promote one the same way when it needs to move.
  'exam.grade',                  // exam-checker/grading
  'reading.analyse',
  'reading.diagnosticSummary',
  'reading.report',
  'reading.reportEnhance',       // the second pass inside generateReport
  'reading.sendResults',
  'reading.comprehensionStart',
  'reading.combinedReport',
  'reading.comprehensionQuestions',
  'reading.evaluateText',
  'reading.evaluateAnswer',
  'reading.comprehensionGuidance',
  'reading.wordCategories',
  'reading.levelWelcome',
  'reading.levelPassed',
  'reading.levelRetry',
  'reading.levelTransition',
  'reading.levelLowest',
  'reading.passageSend',         // two sites, one job: same send on two branches
  'reading.passageText',
  'reading.fluencyMatch',
  'reading.voiceFeedback',
  'reading.translate',           // reading/report _translateToEnglish
  'reading.assessLanguage',
  'reading.assessGrade',
  'reading.assessAudio',
  'reading.wordGrid',            // utils/word-grid-generator
]);

/**
 * Jobs whose caller parses JSON out of the reply WITHOUT asking for JSON mode. bd-gr4fy.6.
 *
 * The prompt asks for JSON and the code parses it, but the request sets no `response_format`, so
 * nothing on the wire says JSON is wanted. llm-client reads this when a job is moved to another
 * model: an answer with no complete value of this shape is a failure, and the job's own model
 * answers instead. Without it, several of these substitute a default on a parse failure and say
 * nothing: a capstone answer scores 0, a voice register finds "no names", a pedagogy reply that
 * is not an object scores 0%.
 *
 * Found by reading every moved job's call site (6 Oct 2026), with the parse named per job. A job
 * that sets `response_format` is NOT listed: the request already says so.
 */
const JSON_REPLY_JOBS = Object.freeze({
  'coaching.pedagogy': 'object',          // gpt5-mini.service.js _safeJsonParse; an array scores 0%
  'coaching.fidelityFallback': 'object',  // gpt5-mini.service.js: {..} span, then _safeJsonParse
  'lp.editIntent': 'object',              // lp612-edit-intent.service.js parseKind: {..} span
  'lp.extractText': 'object',             // workers/lesson-plan-extraction.worker.js: {..} span
  'attendance.voiceExtract': 'object',    // voice-attendance.service.js parseExtraction: {..} span
  'roster.extract': 'object',             // roster-extraction.service.js parseModelJson
  'quiz.videoReport': 'object',           // quiz/video-quiz-report.service.js parseGuidanceJson
  'training.capstoneScore': 'object',     // training/capstone-delivery.service.js: JSON.parse
});

/**
 * Jobs whose caller REPAIRS the JSON it parses (jsonrepair), and what it repairs. bd-gr4fy.7.
 *
 * Such a caller reads an answer a strict parse would refuse (a trailing comma, a raw newline in a
 * string), so a moved job's answer is checked the way its caller parses it: an answer the caller
 * would turn into an object is accepted, untouched; one it would turn into anything else (prose
 * becomes a string, two objects an array) still puts the job back on its own model.
 *
 *   whole  JSON.parse(reply), then jsonrepair(reply)
 *   span   the first `{` to the last `}` of the reply, then the same
 */
const JSON_REPAIRED_BY_CALLER = Object.freeze({
  'coaching.pedagogy': 'whole',          // gpt5-mini.service.js _safeJsonParse(rawContent)
  'coaching.completeJson': 'whole',      // gpt5-mini.service.js _safeJsonParse(content)
  'coaching.observeDebrief': 'whole',    // gpt5-mini.service.js completeJson: _safeJsonParse(content)
  'observe2.moments': 'whole',           // gpt5-mini.service.js completeJson: _safeJsonParse(content)
  'coaching.classCheck': 'whole',        // gpt5-mini.service.js completeJson: _safeJsonParse(content)
  'coaching.videoReco': 'whole',         // gpt5-mini.service.js completeJson: _safeJsonParse(content) (bd-gzfdu9)
  'coaching.debriefRolePass': 'whole',          // gpt5-mini.service.js completeJson: _safeJsonParse(content) (bd-k10vyi)
  'coaching.debriefRolePassFallback': 'whole',  // same (bd-k10vyi)
  'coaching.questionRouter': 'whole',    // gpt5-mini.service.js _generateReflectiveQuestionV12: _safeJsonParse(content)
  'coaching.reflectiveCorpus': 'whole',  // gpt5-mini.service.js extractReflectiveCorpus: _safeJsonParse(content)
  'lp.extractUpload': 'whole',           // coaching/fidelity/lp-upload-extractor.js safeJsonParse
  'lp.v10moves': 'whole',                // lp-v10-card/moves.js safeJsonParse
  'lp.v10card': 'whole',                 // lp-v10-card/author.js safeJsonParse
  'lp.k5own': 'whole',                   // lp-k5-own.js parseK5Reply: JSON.parse, then jsonrepair
  'lp.fidelity': 'whole',                // coaching/fidelity/fidelity-analyzer.js safeJsonParse
  'vision.analyse': 'whole',             // classroom-photo/photo-analysis.service.js parseJsonObject: JSON.parse, then jsonrepair (bd-gr4fy.5.7)
  'coaching.fidelityFallback': 'span',   // gpt5-mini.service.js: /\{[\s\S]*\}/, then _safeJsonParse
  'lp.extractText': 'span',              // workers/lesson-plan-extraction.worker.js: same span, then repair
  'assessment.generate.fde': 'span',     // assessment-generation.service.js _writeSection: extractJsonFromResponse (Amena 2026-11-06)
  'assessment.generate': 'span',         // same writer, same extractJsonFromResponse
  'assessment.generate.objective': 'span', // same writer (bd-rzjnjp.6)
});

/**
 * Jobs whose caller reads a LABEL at the start of the reply, and what it reads. bd-gr4fy.5.15.
 *
 * chat.intent asks for one word. On a bare "Yes", Haiku writes more than the word, reaches the output
 * limit, and the cut-off sent the call back to the old model every time (116 calls, 7-9 Oct 2026).
 * A label can carry a MARKER after it: chat.intent's "general" may be followed by "lp_ref" (the
 * teacher is talking about a lesson they already have), which the caller also reads. So a cut-off reply is the
 * answer only when its DECISION is complete: a label that carries no marker, or a label whose marker
 * is already there. A cut-off "general" with no marker may have been about to add one, and still goes
 * back. The caller reads the label and the marker with leadingLabel(), so the two cannot disagree.
 */
const LP_REF_MARKER = /^[\s,;:.()[\]*_"'`–—-]*lp_ref\b/; // punctuation, brackets, quotes or markdown between; no words
// bd-xw56ed: chat.intent answers with a menu row's label (role-features FEATURE_ROW_LABELS — every row
// any user can have, since the registry cannot know whose menu it is), `menu`, `unsure`, or `general`.
const { FEATURE_ROW_LABELS } = require('./role-features');
const LABEL_REPLY_JOBS = Object.freeze({
  'chat.intent': Object.freeze({ // openai.service.js detectIntent
    labels: Object.freeze([
      'lesson_plan', 'lesson plan',
      ...FEATURE_ROW_LABELS.filter((label) => label !== 'lesson_plan'),
      'menu', 'unsure', 'general',
    ]),
    markers: Object.freeze({ general: LP_REF_MARKER }),
  }),
});

/**
 * bd-lk7e3f.6.3: the effort a job asks of a Claude model that thinks by default, when the switch sends it there.
 * Every job not listed keeps what the switch decides from its output limit alone (llm-client adaptForTarget), and a
 * call that says what it wants about thinking or effort keeps that. Haiku 4.5 does not think unless asked and
 * rejects effort, and no OpenRouter model is sent the field, so an entry changes nothing until a row moves its job
 * to such a model.
 *
 * coaching.reflectiveCorpus: at Haiku 5.5's default (medium) its thinking ran past the 6,000-token limit on 12 of 235
 * calls in one morning, each handed back; on 30 real lessons and the 13 that had failed it was never cut off at low
 * (86 calls), and no worse to two blind readers than the model it replaces.
 */
const JOB_EFFORT = Object.freeze({
  'coaching.reflectiveCorpus': 'low',
});

/**
 * bd-lk7e3f.26: the output limit a job's moved call gets on a Claude model, where the switch's usual allowance is too
 * small (llm-client adaptForTarget: twice the call site's limit, but at most ALLOWANCE_CAP, 4,096, more). It only ever
 * raises the limit, only for a Claude model answering a moved call, and never above the switch's MAX_OUTPUT_TOKENS;
 * the job's own model, the hand-back to it, and the call's thinking and effort are untouched. An entry changes nothing
 * until a row moves its job to a Claude model.
 *
 * coaching.enhance: its reply rewrites the whole analysis (median 11,355 output tokens on Haiku 5.5) after its
 * thinking, and at 16,000 + 4,096 = 20,096 it was cut off and handed back on 21 of its first 707 calls on Haiku 5.5
 * (22-25 Nov). Haiku 5.5 writes up to 128,000; at about 220 tokens a second, 32,000 finishes inside the direct lane's
 * 180 s request timeout, and the lane's explicit timeout is what lets the SDK send a non-streaming request this long.
 */
const JOB_OUTPUT_LIMIT = Object.freeze({
  'coaching.enhance': 32000,
});

/**
 * The label a reply to this job starts with, whether its marker follows (for a label that can carry
 * one), and the rest of the reply; or null. Case, leading spaces, quotes and markdown emphasis are
 * ignored; the label must end where a word ends, so "generally" is not "general".
 */
function leadingLabel(job, text) {
  const spec = LABEL_REPLY_JOBS[job];
  if (!spec || typeof text !== 'string') return null;
  const head = text.toLowerCase().replace(/^[\s"'`*_]+/, '');
  for (const label of spec.labels) {
    if (head.startsWith(label) && !/[a-z0-9]/.test(head.charAt(label.length))) {
      const rest = head.slice(label.length);
      const marker = spec.markers[label] || null;
      return { label, rest, canCarryMarker: Boolean(marker), marker: Boolean(marker && marker.test(rest)) };
    }
  }
  return null;
}

/** Whether a reply's decision is all there: its label, and its marker if the label can carry one. */
function labelDecisionComplete(job, text) {
  const head = leadingLabel(job, text);
  return Boolean(head) && (!head.canCarryMarker || head.marker);
}

/** The model this job is known to work with, or null when it has nothing behind it. */
function fallbackForJob(job) {
  if (!JOBS[job]) throw new Error(`unknown job: ${job}`);
  const fb = FALLBACK[job];
  if (!fb) return null;
  // The client prefixes a bare id before sending, so record what would actually go out.
  return fb.includes('/') ? fb : `openai/${fb}`;
}


/** A model id, not arbitrary text: this is the only value from settings sent to a third party. */
const MODEL_RE = /^[a-z0-9]+(?:[/.-][a-z0-9]+)*$/;
const isModel = (v) => typeof v === 'string' && v.length <= 80 && MODEL_RE.test(v);

/**
 * A 32-bit hash, stable across processes and restarts, mixing the job in.
 *
 * Deterministic on purpose: a rollout keyed on anything random would give the same teacher a
 * different model on every message. Job-mixed on purpose: rolling every job out to the same
 * slice would make one group of teachers carry every risk at once.
 */
function bucketOf(userId, job) {
  let h = 2166136261;
  const key = `${job}:${userId}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100;
}

/** What this job resolves to today, from its own env var and its own default. */
function todaysModel(job, ctx = {}) {
  const spec = JOBS[job];
  if (!spec) throw new Error(`unknown job: ${job}`);
  if (spec.familyEnv && ctx.family && spec.familyEnv[ctx.family]) {
    const pilot = (process.env[spec.familyEnv[ctx.family]] || '').trim();
    if (pilot) return pilot;
  }
  const own = spec.env ? (process.env[spec.env] || '').trim() : '';
  if (own) return own;
  if (spec.inherits) return todaysModel(spec.inherits, ctx);
  if (spec.default) return spec.default;
  // hcp.feedback and anything else with no literal fall through to the platform default
  return (process.env[JOBS['platform.default'].env] || '').trim()
    || JOBS['platform.default'].default;
}

/**
 * THE CHAIN. Six levels, first match wins, because any one call needs one answer.
 *
 *   1  kill switch   everything back to today's model with no deploy
 *   2  rollout       a stable slice of teachers, per job
 *   3  per language  beats region, because it is the finer fact
 *   4  per region    this deployment is one region today, kept for symmetry with the main bot
 *   5  per job       a settings row, else the job's own env var, which already exists
 *   6  platform      LLM_MODEL, which already exists
 *
 * `cfg` is PASSED IN, never read here: this runs on every request and must stay synchronous,
 * so a settings round trip inside it would put latency on the conversation path.
 */
function resolveModelForJob(job, ctx = {}) {
  const cfg = ctx.cfg || {};
  let model = todaysModel(job, ctx);
  let source = 'today';

  const pick = (m, why) => { if (isModel(m)) { model = m; source = why; return true; } return false; };

  // 5: per job. The header calls the job's own env var this level, and on a laptop it is. On
  // Railway it is not: changing a variable there restarts the service, which is a deploy by
  // another name and is the thing this table exists to avoid. A settings row moves one job
  // now. The env var stays exactly as it is and still decides when no row is written.
  pick(cfg.perJob && cfg.perJob[job], 'per-job');

  if (ctx.region) pick(cfg.perRegion && cfg.perRegion[ctx.region], 'per-region');

  if (ctx.language && cfg.perLanguage) {
    const base = String(ctx.language).split('-')[0];
    for (const k of [`${job}:${ctx.language}`, `${job}:${base}`, ctx.language, base]) {
      if (cfg.perLanguage[k] && pick(cfg.perLanguage[k], 'per-language')) break;
    }
  }

  const ro = cfg.rollout;
  if (ro && ro.model && ctx.userId && Number(ro.pct) > 0
      && bucketOf(ctx.userId, job) < Number(ro.pct)) {
    pick(ro.model, 'rollout');
  }

  if (ctx.model) pick(ctx.model, 'explicit');

  // last, so nothing can beat it
  if (cfg.killSwitch) { model = todaysModel(job, ctx); source = 'kill-switch'; }

  // Whether the answer is the inherited job's, unmoved: nothing set or written for this job
  // itself. Such a call site asks the inherited job instead, so that job's settings still apply.
  const spec = JOBS[job];
  const inherited = Boolean(spec.inherits) && source === 'today'
    && !(spec.env && (process.env[spec.env] || '').trim());
  return { job, model, source, env: spec.env, site: spec.site, ...(inherited ? { inherited: spec.inherits } : {}) };
}

/**
 * The model a call site sends for its job (bd-gr4fy.8): the job's own env var where it has one,
 * else its default here. What a call site asks INSTEAD of writing a model of its own, so this
 * table is the one place a job's model is written. The per-job override (llm-client) and the kill
 * switch act on top of it, on the wire, with this model behind any override.
 */
function modelFor(job, ctx = {}) {
  return todaysModel(job, ctx);
}

module.exports = {
  modelFor,
  JOBS, FALLBACK, TELEMETRY_ONLY_JOBS, JSON_REPLY_JOBS, JSON_REPAIRED_BY_CALLER, LABEL_REPLY_JOBS, JOB_EFFORT, JOB_OUTPUT_LIMIT,
  fallbackForJob, resolveModelForJob, todaysModel, bucketOf, isModel, leadingLabel, labelDecisionComplete,
};
