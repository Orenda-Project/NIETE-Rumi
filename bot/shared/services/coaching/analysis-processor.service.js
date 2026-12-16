// KNOWN DESIGN DEBT (Nov 2026): lesson plans are spread over ~20 tables, one set per product generation
// (K-5 v8/v9, 6-12, GB, legacy). Do NOT add another per-region or per-generation LP table, cache or env
// flag: extend the existing table with the book as the separator, say so in the PR, and ask the operator
// (Hataf) before any new LP table.
// Why, target model, follow-up (audit planned): docs/lesson-plan-data-model-debt.md
/**
 * Analysis Processor Service
 * Handles pedagogical analysis of classroom observations
 *
 * Responsibilities:
 * - Orchestrate GPT-5 mini analysis
 * - Send progress updates with animations
 * - Store analysis results
 * - Handle analysis errors with notifications
 * - Trigger reflective conversation
 *
 * Extracted from coaching.service.js as part of Phase 3 refactoring
 */

const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const GPT5MiniService = require('../gpt5-mini.service');
const WhatsAppService = require('../whatsapp.service');
const CoachingSessionService = require('./coaching-session.service');
const { PEDAGOGICAL_ANALYSIS_MEDIA_ID } = require('../../utils/constants');
const { selectFrameworkWithReason } = require('./frameworks/framework-selector');
const { getCoachingMessage } = require('../../config/coaching-messages');
const { isUptakeLoopEnabled } = require('../../config/uptake-loop-flags');
const { clampLanguage } = require('../../config/ux-strings');
const { offerDefaultLanguage } = require('../../config/languages');
const AppOpens = require('../quiz/lp-app-opens.store');

/** Tier 3's read cap per surface (downloads; app opens). */
const RECENT_PLANS_MAX = 50;
// bd-3itk00: where a row can be when a run of the same message finds its saved analysis and the hand-off may not have
// happened yet ('analysis_complete': cut off after the save; 'analyzing'/'failed': a later run that died or failed
// after it). Any other status means the hand-off already ran, or the session is over.
const RESUMABLE_AFTER_SAVE = new Set(['analysis_complete', 'analyzing', 'failed']);

/**
 * Look up the teacher's preferred language for a coaching session.
 *
 * The transcript language used to sit here as candidate 2, which meant a
 * teacher who had never chosen was walked through her session in whatever
 * language the transcriber attached to her lesson. A recording is evidence
 * about a classroom, never a statement about which language to address her in.
 *
 * The floor is the language the deployment offers FIRST, not the emergency
 * floor: this path only runs when we have a session in hand, so "nothing can be
 * determined" is not the situation. Total by construction — an unreadable row
 * still returns something renderable rather than throwing mid-pipeline.
 */
async function _resolveSessionLanguage(coachingSessionId) {
  try {
    const { data } = await supabase
      .from('coaching_sessions')
      .select('users(name, preferred_language), transcript_language')
      .eq('id', coachingSessionId)
      .maybeSingle();
    return clampLanguage(data?.users?.preferred_language || offerDefaultLanguage());
  } catch (_err) {
    return offerDefaultLanguage();
  }
}

class AnalysisProcessorService {
  /**
   * Resolve this lesson's subject, consulting recent lesson-plan downloads only
   * when the plan signals on the row itself miss.
   *
   * The downloads read is deliberately last and deliberately narrow: it covers
   * about 15% of sessions, it is a statement about which plan she fetched rather
   * than about this lesson, and it must never be able to fail the coaching job —
   * a query error simply leaves the chain at "not confirmed".
   *
   * APP OPENS. Most K-5 plans are now read in the teacher app and never delivered
   * on WhatsApp, so her recent app opens, viewer or hand-off (lp-app-opens.store, the
   * one app-open source) join her downloads in the same window: one entry per lesson,
   * newest first, the WhatsApp row kept when a lesson is on both surfaces. No switch
   * (bd-2wgr3d.22.1): the app link is the only on/off. A failed opens read costs only
   * the app lessons.
   *
   * @param {object} session coaching_sessions row
   * @returns {Promise<object>} see subject-resolution.resolveLessonSubject
   */
  static async resolveSessionSubject(session) {
    const { resolveLessonSubject, DOWNLOAD_WINDOW_HOURS } = require('./subject-resolution');

    const fromRow = resolveLessonSubject(session);
    if (fromRow.confidence !== 'none' || fromRow.source !== 'no_signal') return fromRow;
    if (!session || !session.user_id) return fromRow;

    const since = new Date(Date.now() - DOWNLOAD_WINDOW_HOURS * 3600 * 1000).toISOString();
    let downloads = null;
    try {
      const { data } = await supabase
        .from('niete_lp_downloads')
        .select('lesson_id, subject, grade, created_at')
        .eq('user_id', session.user_id)
        .eq('status', 'sent')
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(RECENT_PLANS_MAX);
      downloads = data || null;
    } catch (err) {
      logToFile('[subject] recent-download lookup failed (non-blocking)', { error: err.message });
      return fromRow;
    }
    let opened = [];
    try {
      opened = await AppOpens.teacherViewerOpens(session.user_id, since, RECENT_PLANS_MAX);
    } catch (err) {
      logToFile('[subject] recent app-open lookup failed (non-blocking) — downloads only', { error: err.message }, 'error');
    }
    if (opened.length) downloads = AppOpens.mergeByLesson(downloads || [], opened);
    if (!downloads || !downloads.length) return fromRow;
    return resolveLessonSubject(session, { downloads });
  }

  /**
   * Process analysis job (called by background worker)
   * @param {string} coachingSessionId - Coaching session UUID
   * @param {object} payload - Job payload
   * @param {{messageId?: string, receiveCount?: number}} [job] - the queue delivery running this (bd-3itk00):
   *   its message id stamps the saved analysis so a later run of the SAME message carries on from it, and its
   *   receive count says whether a run cut off mid-call may be handed back instead of failing
   * @returns {Promise<void>}
   */
  static async processAnalysis(coachingSessionId, payload, job = {}) {
    try {
      logToFile('🔄 Starting pedagogical analysis', { coachingSessionId });

      // Get session data
      const { data: loaded, error: sessionError } = await supabase
        .from('coaching_sessions')
        .select('*, users!inner(name, phone_number)')
        .eq('id', coachingSessionId)
        .single();

      if (sessionError || !loaded) {
        logToFile('❌ Session query error', { sessionError, coachingSessionId });
        throw new Error('Coaching session not found');
      }

      // bd-809g50 — a portal plan still being read: wait for it (bounded), so Section B is graded with it.
      const session = await this._awaitPortalPlan(coachingSessionId, loaded);

      const from = payload.from || session.users.phone_number;

      // bd-pni007: an FDE (obs612) coach visit is scored by the coach on FDE's own form, never by a model. Nothing
      // queues its analysis (transcription stops at observe/obs612/visit.afterTranscription); this guards a retry
      // or a watchdog that does.
      // Queue #184: a FICO 6-12 visit stamped for the Digital Coach (obs612/fico-s-dc.js) IS analysed, as a v6 visit.
      const ficoSDc = require('../observe/obs612/fico-s-dc').isDcVisit(session);
      if (!ficoSDc && require('../observe/obs612/visit').isObs612Form({ rubric_version: session.framework })) {
        logToFile('🚫 analysis skipped — an FDE (obs612) visit is scored by the coach', { coachingSessionId, framework: session.framework }, 'warn');
        return { skipped: 'obs612' };
      }

      // bd-r2uzg1.18.9 (HITL row 186): a coach's recording is analysed ONCE, also when its analysis starts late (a
      // failed job retried after she re-sent the recording; two sends of the same file a second apart). The same
      // check the transcription worker runs (bd-erpvf), asked again here. Fails OPEN like it.
      // bd-r2uzg1.18.15: a teacher's own recording too — a copy re-sent while the first was in flight.
      if (await this._refuseIfAlreadyAnalysed(session, from)) return { skipped: 'duplicate' };

      // bd-3itk00: this message already produced a saved analysis (a deploy, or a dropped connection, cut the run
      // off after the save). Carry on from it: no second model call, and the row is never put back to 'analyzing'.
      const resumed = await this._resumeFromSavedAnalysis(coachingSessionId, session, payload, from, job);
      if (resumed) return resumed;

      // Update status
      await CoachingSessionService.updateStatus(coachingSessionId, 'analyzing', {
        analysis_started_at: new Date().toISOString()
      });

      // Send progress update.
      //
      // bd-jbjrx — this call used to pass no language, so the parameter default
      // ('en') addressed every teacher in English while step 3 below resolved
      // hers three hundred lines later in the same file. `_resolveSessionLanguage`
      // is that same resolver: no new one is introduced here, because a second
      // resolver is a second thing to forget.
      //
      // Meta bill cut:
      //   NO1 (N2-O02) a leader observation: the line is the teacher's ("Analyzing
      //                your teaching…"), resolved from the observed teacher's row,
      //                and the coach's next message — the pre-filled form — arrives
      //                minutes later anyway. Nothing rides on it there: NC3 defers the
      //                LP outcome only on a teacher's own session (lp-outcome-ack
      //                isSelfServeSession), so a coach got that line already.
      //   NC5 (N2-C05) a photo-gate recovery whose notice already said "I'm putting
      //                together your coaching report…" skips Step 2/5 (set only when
      //                that notice actually went out);
      //   NC3 (N2-C02) the LP step's outcome line ("✅ Lesson plan linked!…") opens
      //                Step 2/5 instead of arriving as its own text seconds earlier.
      // bd-5rz1v.6.9 — see the same skip on Step 1/5 in transcription-processor.
      if (require('./portal-coaching.service').isPortalObservation(session)) {
        logToFile('🔕 Step 2/5 not sent — a portal observation (the portal shows its progress)', { coachingSessionId });
      } else if (require('./portal-coaching.service').isPortalTeacherSession(session)) {
        // bd-s7c31y: her own portal recording — the portal shows the progress.
        logToFile('🔕 Step 2/5 not sent — a portal recording (the portal shows its progress)', { coachingSessionId });
      } else if (session.observation_type === 'leader_observation') {
        logToFile('🔕 Step 2/5 not sent — a leader observation (the pre-filled form is next)', { coachingSessionId });
      } else if (payload.skipReflection && payload.progressNoticeSent) {
        logToFile('🔕 Step 2/5 not sent — the recovery notice already said it', { coachingSessionId });
      } else {
        const step2Lang = await _resolveSessionLanguage(coachingSessionId);
        const { leadForStep2 } = require('./lp-coaching/lp-outcome-ack.service');
        const lead = await leadForStep2(coachingSessionId, payload, step2Lang);
        await this.sendProgressUpdate(from, 2, step2Lang, lead);
      }

      // Fetch and compress prior feedback
      const ReportGeneratorService = require('./report-generator.service');
      const priorFeedbackData = await ReportGeneratorService.fetchAndCompressPriorFeedback(
        session.user_id,
        coachingSessionId
      );

      // Format prior feedback for prompt
      let priorFeedbackText = null;
      if (priorFeedbackData.exists) {
        if (priorFeedbackData.compressed) {
          // 4+ sessions: use compressed summary
          priorFeedbackText = priorFeedbackData.summary;
        } else {
          // 1-3 sessions: format verbatim sessions with dates
          priorFeedbackText = priorFeedbackData.summary.map(s => {
            const growthAreasText = s.growth_areas.map(ga => ga.area || ga.observation || 'N/A').join(', ');
            const recommendationsText = s.recommendations.join(', ');
            return `Observation ${s.date}:\nGrowth Areas: ${growthAreasText}\nRecommendations: ${recommendationsText}`;
          }).join('\n\n');
        }

        logToFile('Prior feedback fetched and formatted', {
          sessionCount: priorFeedbackData.sessionCount,
          compressed: priorFeedbackData.compressed,
          feedbackLength: priorFeedbackText?.length || 0
        });
      }

      // The language the analysis is WRITTEN in is the teacher's, resolved
      // through the one coaching resolver (preference → clamp). What the
      // transcriber HEARD travels beside it as context the prompt may quote, and
      // is never allowed to choose the language she is addressed in.
      const CoachingHelpersService = require('./coaching-helpers.service');
      const outputLanguage = await CoachingHelpersService.determineOutputLanguage(
        session.user_id,
        coachingSessionId,
        session.transcript_language,
      );
      logToFile('🈯 analysis output language resolved', {
        coachingSessionId,
        outputLanguage,
        transcriptLanguage: session.transcript_language || null,
      });

      // Which subject was this lesson? FICO's Section F tags F5/F6/F7 by subject and
      // at most one applies, but nothing here ever passed one: the object below
      // carried `lessonPlanSubject` while every framework's prompt builder
      // destructures `subject`, so the `- Subject:` line never emitted and the
      // subject-conditional rule ran on the model's own reading of the transcript.
      // A Grade-1 Urdu lesson was told in writing that it was not a literacy lesson
      // while "Urdu" sat on the row, correctly extracted, unread.
      //
      // The resolver reports a CONFIDENCE, not a subject: the plan signals cover
      // about half of sessions, and on the rest the honest output is "not confirmed"
      // — which the report then says, instead of implying a subject she did not teach.
      const subjectResolution = await this.resolveSessionSubject(session);
      logToFile('[subject] resolved', {
        coachingSessionId,
        code: subjectResolution.code,
        confidence: subjectResolution.confidence,
        source: subjectResolution.source,
        group: subjectResolution.group,
      });

      // Run GPT-5 mini analysis with prior feedback
      const metadata = {
        coachingSessionId, // names the session on the coaching.analysis.sections event; no prompt reads it
        duration: session.audio_duration_seconds,
        language: outputLanguage,
        transcriptLanguage: session.transcript_language || null,
        teacherFirstName: session.users.name,
        priorFeedback: priorFeedbackText,
        lessonPlanExcerpt: session.lesson_plan_excerpt || null,
        lessonPlanStatus: session.lesson_plan_extraction_status || null,
        lessonPlanSubject: session.lesson_plan_structured?.subject || null,
        lessonPlanTopic: session.lesson_plan_structured?.topic || null,
        // Additive: every framework's buildAnalysisPrompt destructures only the keys
        // it names, so oecd/hots/teach/mewaka are unaffected by these three.
        subject: subjectResolution.code,
        grade: subjectResolution.grade,
        subjectConfidence: subjectResolution.confidence,
        // bd-s192t.12: was the recording split into teacher vs children? null while UNSPLIT_SPEAKER_NOTE is off.
        speakerSplit: require('./speaker-split').speakerSplitFor(session),
      };
      // Queue #184: a FICO 6-12 visit's lesson is the one the observer named (the form's grade and subject).
      if (ficoSDc) {
        const named = await require('../observe/obs612/fico-s-dc').lessonOf(coachingSessionId);
        if (named.grade) metadata.grade = named.grade;
        if (named.subject) metadata.subject = named.subject;
      }

      // Feedback-uptake loop (flag-gated): the teacher's prior action record
      // rides into the scoring prompt so the model tallies uptake of the ONE
      // thing she was asked to try — inside this same call, no extra LLM call.
      // The lookup never throws; null means "no prior" and the prompt is
      // byte-identical to the flag-off prompt.
      metadata.priorAction = null;
      if (isUptakeLoopEnabled()) {
        const { loadPriorAction } = require('./coaching-trend.service');
        metadata.priorAction = await loadPriorAction(session.user_id, { excludeSessionId: coachingSessionId });
      }

      logToFile('Analysis metadata', metadata);

      // Resolve pedagogical framework for this user, capturing the selection
      // path so it can be persisted for later audit / dashboards.
      let {
        framework,
        frameworkKey,
        reason: frameworkSelectionReason,
      } = await selectFrameworkWithReason(session.user_id);
      // bd-ra8xu.38 — an /observe visit stamped FICO17 v6 at creation (observe-capture, coach switch) is analysed
      // with v6, whatever the switch says now. Unstamped sessions (every one while the switch is off) are unchanged.
      const stampedV6 = require('../observe/observe-fico17-v6').frameworkKeyForSession(session);
      if (stampedV6) {
        // Queue #184: in starred mode (app_settings.fico_v6_starred for the observer) the six are never sent.
        framework = await require('../observe/observe-fico17-v6').v6FrameworkFor(session);
        frameworkKey = stampedV6;
        frameworkSelectionReason = 'coach_rubric_stamp';
      }
      // Queue #184: FICO 6-12 for the Digital Coach (starred indicators never asked); the stamp's reason is kept.
      if (ficoSDc) {
        // Queue #218: on the key the visit was stamped with (v1.2 from now on; a v1.1 visit in flight keeps v1.1's id).
        frameworkKey = session.framework;
        framework = require('./frameworks/framework-registry').getFramework(frameworkKey);
        // q484: the stored FICO-S prompt for this observer when dc_prompt_source says so (the same scorer when off).
        framework = await require('../prompts/prompt-store').applyToScorer(framework, { userId: session.observer_user_id || session.user_id });
        frameworkSelectionReason = require('../observe/obs612/fico-s-dc').REASON;
      }
      logToFile('Framework resolved', {
        userId: session.user_id,
        framework: framework.name,
        frameworkKey,
        reason: frameworkSelectionReason,
      });

      // bd-gr48y → bd-8s2xb: the photo channel. Every submitted photo (was: the first two —
      // the board shot is usually #3) gets the vision description; in the image modes it is
      // ALSO downscaled and handed to the scoring call as an image part. The mode comes from
      // COACHING_PHOTO_MODE:
      //   note  (default) — today's prompt: description stored, scorer told photos exist, shown nothing
      //   off   — no photo channel at all
      //   text  — the description is inserted into the prompt
      //   image — the photos are attached to the scoring call
      //   both  — description inserted AND photos attached (the bd-drg79 target)
      // Degrade, never fail: a photo that cannot be fetched/encoded is skipped; no usable image
      // → 'text'; no description → 'off'. The EFFECTIVE mode is what gets persisted.
      const PHOTO_MODE = String(process.env.COACHING_PHOTO_MODE || 'note').toLowerCase();
      metadata.photoAnalysis = null;
      metadata.photo = { mode: 'off', text: null, count: 0, images: [] };
      try {
        const photos = (Array.isArray(session.classroom_photos) ? session.classroom_photos : []).filter((p) => p && p.url);
        if (photos.length && PHOTO_MODE !== 'off') {
          const { processClassroomPhoto, analyzeClassroomPhotoV2 } = require('./classroom-photo/photo-analysis.service');
          const { downloadFromR2, extractKeyFromUrl } = require('../../storage/r2');
          const wantImages = PHOTO_MODE === 'image' || PHOTO_MODE === 'both';
          const parts = [];
          const images = [];
          // bd-b3pop.15 / .17 (D34): COACHING_PHOTO_VISION=v2 reads every photo ONCE for both scorers — the FICO
          // description and the fidelity evidence — on FICO sessions only, since the v2 description is written for FICO.
          // Unset = today's pass. How each photo was read is recorded in photo_reads:
          //   read            described from the v2 reading
          //   excluded        not a classroom photo, or writing addressed to a grader: kept away from both scorers and
          //                   not framed in the report
          //   fallback_v1     the v2 answer was unusable, so today's pass described the photo
          //   failed          the v2 call itself failed: no second call, and the photo is still attached in the image modes
          //   skipped_budget  not started within PHOTO_READ_BUDGET_MS of the first reading
          const visionV2 = frameworkKey === 'fico'
            && String(process.env.COACHING_PHOTO_VISION || '').trim().toLowerCase() === 'v2';
          const PHOTO_READ_BUDGET_MS = 90000;
          const evidence = [];
          const reads = [];
          const readingStartedAt = Date.now();
          for (const [photoIndex, p] of photos.entries()) {
            // bd-1mcpe: keep the photo's ORIGINAL position — the report captions each framed photo
            // from "Classroom photo N", so a skipped photo must not renumber the ones after it.
            const n = photoIndex + 1;
            if (visionV2 && Date.now() - readingStartedAt > PHOTO_READ_BUDGET_MS) {
              reads.push({ n, status: 'skipped_budget' });
              logToFile('[photo-vision] photo reading budget spent — photo skipped', { coachingSessionId, photo: n });
              continue;
            }
            let buf;
            try {
              buf = await downloadFromR2(extractKeyFromUrl(p.url));
              const mime = p.mime_type || 'image/jpeg';
              let text = null;
              if (visionV2) {
                const read = await analyzeClassroomPhotoV2(buf, mime, { coachingSessionId, photo: n });
                if (read.ok && read.exclude) {
                  reads.push({ n, status: 'excluded', kind: read.kind, reason: read.exclude });
                  continue;
                }
                if (read.ok) {
                  text = read.description || await processClassroomPhoto(buf, mime, frameworkKey);
                  if (read.evidence) evidence.push({ n, ...read.evidence });
                  reads.push({ n, status: 'read', kind: read.kind });
                } else if (read.reason === 'call_failed') {
                  reads.push({ n, status: 'failed', reason: read.reason });
                } else {
                  text = await processClassroomPhoto(buf, mime, frameworkKey);
                  reads.push({ n, status: 'fallback_v1', reason: read.reason });
                }
              } else {
                text = await processClassroomPhoto(buf, mime, frameworkKey);
              }
              if (text) parts.push({ n, text });
            } catch (perr) {
              if (visionV2) reads.push({ n, status: 'failed', reason: 'error' });
              logToFile('[photo-vision] one photo failed (non-blocking)', { coachingSessionId, photo: n, error: perr.message });
              continue;
            }
            if (wantImages) {
              try {
                const { encodeForScorer } = require('./classroom-photo/scorer-image.js');
                images.push(await encodeForScorer(buf));
              } catch (encErr) {
                logToFile('[photo-vision] one photo could not be encoded for the scorer (non-blocking)', { coachingSessionId, error: encErr.message });
              }
            }
          }
          const text = parts.length
            ? parts.map(({ n, text: t }) => `Classroom photo ${n} (submitted by the teacher): ${t}`).join('\n\n')
            : null;
          metadata.photoAnalysis = text; // persisted as analysis_data.photo_analysis (unchanged contract)
          let effective = PHOTO_MODE;
          if (wantImages && !images.length) effective = text ? 'text' : 'off';
          if ((effective === 'text' || effective === 'note') && !text) effective = 'off';
          // count = the photos the scoring prompt is told about ("N submitted by the teacher"); an excluded or skipped
          // photo is not one of them. submitted = every photo sent, persisted as photo_count_analysed (unchanged).
          const setAside = reads.filter((r) => r.status === 'excluded' || r.status === 'skipped_budget').length;
          metadata.photo = {
            mode: effective, text, count: photos.length - setAside, submitted: photos.length, images: wantImages ? images : [],
            ...(visionV2 ? { vision: 'v2', evidence, reads } : {}),
          };
          logToFile('[photo-vision] photo channel', {
            coachingSessionId, flag: PHOTO_MODE, effectiveMode: effective,
            photos: photos.length, described: parts.length, images: images.length,
            vision: visionV2 ? 'v2' : 'v1', evidence: evidence.length, reads: reads.map((r) => r.status),
            bytes: images.reduce((a, b) => a + (b.bytes || 0), 0),
          });
        }
      } catch (verr) {
        logToFile('[photo-vision] vision pass failed (non-blocking)', { coachingSessionId, error: verr.message });
      }

      // The pedagogy analysis and the v12 reflective corpus extraction run CONCURRENTLY.
      // allSettled (NOT all) keeps the corpus extraction NON-BLOCKING — if it rejects, the
      // critical-path analysis persist still proceeds and the report falls back gracefully
      // (the rest of the coaching flow doesn't depend on the corpus being present).
      // The corpus is quoted back to the teacher in the reflective question, so
      // it is written in HER language. The verbatim words she spoke are still
      // verbatim — that is a property of the quote, not of the prompt.
      const langCode = outputLanguage;

      // LP fidelity (FICO Section B) — a SEPARATE gpt-5.6-luna call sharing the transcript, run in the
      // same allSettled so it is NON-BLOCKING (a fidelity failure never fails the coaching job). Flag-gated
      // OFF by default (LP_FIDELITY_ENABLED); computeLpFidelity is itself internally non-throwing. The
      // corpus move-list is resolved from the LP version the teacher downloaded (stashed by the linker as
      // lesson_plan_structured._fidelity_ref) or extracted from her uploaded LP text.
      const { isFidelityEnabled, computeLpFidelity, resolveFidelitySources } = require('./fidelity/fidelity-orchestrator');
      const { corpusKey, uploadedText, meta: fidelityMeta } = resolveFidelitySources(session);
      const fidelityTask = isFidelityEnabled()
        ? computeLpFidelity({
            corpusKey,
            uploadedText,
            transcript: session.transcript_text,
            // bd-b3pop: the recording's length for the pre-flight facts, and the vision pass's reading of the photos
            // (the orchestrator hands it to the grader only under LP_FIDELITY_PHOTO).
            audioDurationSeconds: session.audio_duration_seconds,
            photoEvidence: (metadata.photo && metadata.photo.evidence) || [],
            meta: fidelityMeta,
            // bd-ra8xu.53 — a linked lesson with no move list reads "could not be measured" on a FICO17 v6 visit only.
            distinguishUnscorable: frameworkKey === 'fico17_v6',
          })
        : Promise.resolve(null);

      // bd-ra8xu.38 — FICO17 v6 in the background, beside V3, only when the fico_dc_rubric switch says so (default
      // 'v3': resolves to null, no model call, and the write below is unchanged). Never rejects; V3 drives everything
      // the teacher sees either way. See frameworks/fico17-v6/shadow.js.
      const ficoV6Shadow = require('./frameworks/fico17-v6/shadow');
      const v6ShadowTask = ficoV6Shadow.start({ session, metadata, frameworkKey, transcript: session.transcript_text });

      // A DC self-recording is read by v6 alone: no V3 analysis call (it cost about $0.045 a report and nothing it
      // scored was shown). Everything else (a coach visit, another framework) keeps its one analysis call.
      const v6Alone = frameworkKey === 'fico' && (await ficoV6Shadow.modeFor(session, frameworkKey)) === 'v6';
      const [analysisSettled, corpusSettled, fidelitySettled] = await Promise.allSettled([
        v6Alone ? Promise.resolve(null) : GPT5MiniService.analyzePedagogy(
          session.transcript_text,
          metadata,
          session.lesson_plan_structured || null,
          framework,
        ),
        GPT5MiniService.extractReflectiveCorpus(session.transcript_text, langCode),
        fidelityTask,
      ]);
      if (analysisSettled.status === 'rejected') throw analysisSettled.reason;
      const analysisResult = analysisSettled.value;
      const lpFidelity = fidelitySettled.status === 'fulfilled' ? fidelitySettled.value : null;
      // Queue #184: a FICO 6-12 reply is checked against the transcript (quotes not in it dropped; a starred level, a
      // missing indicator or a misplaced N/A noted) before it pre-fills the observer's form. The check is stored with it.
      if (ficoSDc && analysisResult && analysisResult.analysis) {
        try {
          const chk = framework.validate(analysisResult.analysis, session.transcript_text || '');
          analysisResult.analysis.dc_check = { ok: chk.ok, errors: chk.errors.slice(0, 20), dropped: chk.dropped, warnings: chk.warnings.slice(0, 20) };
          framework.computeScores(analysisResult.analysis);
          logToFile('[fico-s dc] reply checked', { coachingSessionId, ok: chk.ok, errors: chk.errors.length, dropped: chk.dropped });
        } catch (chkErr) {
          logToFile('[fico-s dc] reply check failed (the reply is kept as returned)', { coachingSessionId, error: chkErr.message }, 'warn');
        }
      }
      if (fidelitySettled.status === 'rejected') {
        logToFile('[lp-fidelity] failed (non-blocking)', {
          coachingSessionId,
          error: fidelitySettled.reason && fidelitySettled.reason.message,
        });
      } else if (lpFidelity && lpFidelity.status) {
        logToFile('[lp-fidelity] computed', { coachingSessionId, status: lpFidelity.status, source: lpFidelity.source, pct: lpFidelity.fidelity_pct });
      }

      // P4.1 (bd-wmfsp.9, D27) — when the FICO framework is active and the fidelity engine
      // produced a USABLE score, Section B (Lesson Plan Fidelity) is DERIVED from the measured
      // executed÷prescribed fidelity (→/40) instead of the 10 legacy B indicators, and the overall
      // is recomputed. Applied here (post-settle, pre-persist) so a fidelity failure leaves the
      // legacy proxy intact. applyLpFidelity self-guards on status/pct and is a no-op otherwise.
      // Called for EVERY fico analysis, not only the measured ones. The status gate
      // used to sit here, which meant the other branch — no plan, or the engine did
      // not run — never reached the framework at all, and Section B silently kept a
      // score that was never a measurement. applyLpFidelity owns both outcomes now:
      // measured, or marked not-assessed and out of the total.
      if (analysisResult && analysisResult.analysis && analysisResult.analysis.framework === 'fico') {
        try {
          framework.applyLpFidelity(analysisResult.analysis, lpFidelity);
          const measured = !!lpFidelity && lpFidelity.status === 'ok' && lpFidelity.fidelity_pct != null;
          logToFile(measured
            ? '[lp-fidelity] Section B derived from measured fidelity'
            : '[lp-fidelity] Section B NOT assessed — excluded from the total', {
            coachingSessionId,
            not_assessed_reason: measured ? undefined : ((lpFidelity && lpFidelity.status) || 'lp_absent'),
            fidelity_pct: lpFidelity && lpFidelity.fidelity_pct,
            section_b_marks: analysisResult.analysis.domains
              && analysisResult.analysis.domains.lesson_plan_fidelity
              && analysisResult.analysis.domains.lesson_plan_fidelity.domain_score,
            overall_marks: analysisResult.analysis.scores && analysisResult.analysis.scores.overall_marks,
          });
        } catch (fbErr) {
          logToFile('[lp-fidelity] Section B resolution failed (non-blocking, proxy stands)', {
            coachingSessionId, error: fbErr.message,
          });
        }
      }

      let reflectiveCorpus = null;
      if (corpusSettled.status === 'fulfilled' && corpusSettled.value) {
        reflectiveCorpus = corpusSettled.value.corpus;
        logToFile('[refl-q] corpus persisted to analysis_data', {
          coachingSessionId,
          model_used: corpusSettled.value.model_used,
        });
      } else if (corpusSettled.status === 'rejected') {
        logToFile('[refl-q] corpus extraction failed (non-blocking)', {
          coachingSessionId,
          error: corpusSettled.reason && corpusSettled.reason.message,
        });
      }

      if (analysisResult) {
        logToFile('Analysis completed', {
          coachingSessionId,
          inputTokens: analysisResult.usage.input_tokens,
          outputTokens: analysisResult.usage.output_tokens,
          cachedTokens: analysisResult.usage.cached_tokens,
          cost: analysisResult.usage.cost,
          hasReflectiveCorpus: !!reflectiveCorpus,
        });
      }

      // bd-fmf24g.9: her pick stands — an INDEPENDENT signal that strongly disagrees (her own uploaded
      // plan, or the analysis' own inferred subject) is made visible, never allowed to overrule.
      // logToFile carries the correlationId of the worker job (runWithCorrelation in the SQS worker).
      try {
        const { subjectDisagreement } = require('./subject-resolution');
        const disagreement = subjectDisagreement(session, subjectResolution, {
          inferredSubject: analysisResult && analysisResult.analysis && analysisResult.analysis.subject,
        });
        if (disagreement) {
          logToFile('[subject] teacher class disagrees with an independent signal — her pick stands', {
            coachingSessionId, ...disagreement,
          }, 'warn');
        }
      } catch (disagreeErr) {
        logToFile('[subject] disagreement check failed (non-blocking)', { coachingSessionId, error: disagreeErr.message }, 'warn');
      }

      // Update database — merge reflective_corpus into analysis_data when present.
      // Also persist the framework provenance (which key + why it was chosen)
      // so downstream analytics can audit selection paths without re-computing.
      // bd-n9832: the analysis job outlives a cancel. observe's arming write
      // got this predicate in #1008; the ordinary coaching analysis write did
      // not, so a cancelled session was reopened at 'analysis_complete'.
      const { TERMINAL_IN_FILTER } = require('./session-terminal');
      // bd-v0toag.31: this write replaces the whole blob, so keep the live moves record the upload stored
      // (and any taps since) — re-read just before writing, as report-generator does for its own merge.
      const { data: fresh } = await supabase
        .from('coaching_sessions').select('analysis_data').eq('id', coachingSessionId).single();
      const liveMoves = fresh && fresh.analysis_data && fresh.analysis_data.live_moves;
      // bd-ra8xu.38: null (switch off) adds nothing; otherwise analysis_data.shadow.fico17_v6 ('shadow', never sent) or
      // analysis_data.dc.fico17_v6 ('v6'). 'v6' waits longer: the report is built from it.
      const v6Shadow = await ficoV6Shadow.settle(v6ShadowTask, ficoV6Shadow.graceFor(v6ShadowTask));
      // bd-ra8xu.52 (operator 14 Nov ~01:10): fico_dc_rubric 'v6' + an ok v6 read → the teacher's DC report is built
      // from the v6 analysis (framework 'fico17_v6'), V3 kept whole under v3_fico. Anything else → null: V3, as before.
      // Operator 16 Dec: v6 is self-sufficient. With no V3 analysis the lesson facts the report carries (has_lesson_plan, the
      // plan's topic, the teacher's own subject) come from the row and her pick, and the topic from the v6 read itself.
      const v6Report = ficoV6Shadow.teacherFacing(
        v6Shadow,
        analysisResult ? analysisResult.analysis : ficoV6Shadow.lessonFactsOf(session, subjectResolution),
        session.transcript_text,
      );
      const reportAnalysis = v6Report
        ? { ...v6Report, ...(analysisResult ? { v3_fico: analysisResult.analysis } : {}) }
        : analysisResult && analysisResult.analysis;
      // What the analysis cost: the V3 call's usage, or the v6 read's when V3 did not run.
      const usage = (analysisResult && analysisResult.usage) || (v6Shadow && v6Shadow.usage) || {};
      if (!analysisResult && v6Report) {
        logToFile('Analysis completed', {
          coachingSessionId, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens,
          cachedTokens: usage.cached_tokens, cost: usage.cost, v6Only: true, hasReflectiveCorpus: !!reflectiveCorpus,
        });
      }
      if (v6Report) {
        logToFile('[fico17-v6] DC report on FICO17 v6 for this teacher (fico_dc_rubric v6)', {
          coachingSessionId, overall: v6Report.scores && v6Report.scores.overall_marks, max: v6Report.scores && v6Report.scores.overall_max_marks,
        });
      } else if ((v6Shadow && v6Shadow.mode === 'v6') || (await ficoV6Shadow.modeFor(session, frameworkKey)) === 'v6') {
        // bd-zjj69d (operator, 11 Dec: "never send v3. only v6. no fallback to v3."): a DC self-recording that reaches
        // here with no v6 report is never written as V3, whatever the switch or the read said, even with no read at all
        // (v6Shadow null): the same hand-back / failure below.
        // (operator, 10 Dec: "it should have been retired") V3 is no longer a teacher's DC report. A v6 read
        // that is still not ok after its own retry is a failed analysis, not a V3 report: nothing is written, and
        // handleAnalysisError hands the job back while the queue has attempts left, else fails it as any analysis fails.
        logToFile('[fico17-v6] fico_dc_rubric is v6 but the v6 read is not ok — no V3 report is sent; the analysis is retried or failed', { coachingSessionId, status: v6Shadow.status, errors: (v6Shadow.errors || []).slice(0, 5) }, 'warn');
        throw ficoV6Shadow.notOkError(v6Shadow);
      }
      // The model still writes the odd Hindi-script word into its Urdu (evidence, focus area, corpus,
      // v6 read, photo read). analysis_data is what the coach's review form is pre-filled from and every report
      // re-reads, so this write is stored in Urdu script: the transcript's own converter, run over every string once,
      // here. The other columns (status, timestamps, costs, framework key) never hold Devanagari and pass unchanged.
      const { urduScriptOnly } = require('./urdu-script-only');
      const { data: analysisArmed } = await supabase
        .from('coaching_sessions')
        .update(urduScriptOnly({
          analysis_data: {
            ...reportAnalysis,
            ...(liveMoves ? { live_moves: liveMoves } : {}),
            // bd-ra8xu.60: Observation Notes typed while Rumi listened (and the review stamp, the informed scoring)
            // are on the row before this lands: kept from the same fresh read, as live_moves is.
            ...require('../observe/observation-notes').carry(fresh && fresh.analysis_data),
            ...(reflectiveCorpus ? { reflective_corpus: reflectiveCorpus } : {}),
            // bd-gr48y: persist the photo read so report transformers can flag
            // photo-aware indicators (hasPhotoAnalysis) and the report can show it.
            ...(metadata.photoAnalysis ? { photo_analysis: metadata.photoAnalysis } : {}),
            // bd-8s2xb: which photo channel actually RAN (not the flag) + how many were submitted,
            // so the 48h watch can split score/citation rates by mode. Never the image bytes.
            photo_mode: metadata.photo.mode,
            photo_count_analysed: metadata.photo.submitted != null ? metadata.photo.submitted : metadata.photo.count,
            // bd-b3pop.15 / .17 (D34): only when the v2 pass ran — how each photo was read; and, only while the grader may
            // use it (LP_FIDELITY_PHOTO), the fidelity evidence the late-LP recompute and the backfill re-read.
            ...(metadata.photo.vision === 'v2'
              ? {
                photo_vision: 'v2',
                photo_reads: metadata.photo.reads,
                ...(require('./fidelity/fidelity-orchestrator').isPhotoEvidenceOn() ? { photo_evidence: metadata.photo.evidence } : {}),
              }
              : {}),
            // What was decided about the subject, and on what evidence. Persisted so
            // the population is a column read rather than a regex over prose: how many
            // sessions we could not name a subject for is the number that decides
            // whether capturing it at submission is worth building.
            subject_resolution: {
              ...subjectResolution,
              subject_unconfirmed: subjectResolution.confidence === 'none',
            },
            // LP fidelity (FICO Section B) analysis blob — pct + band + per-move verdicts/evidence +
            // narrative + moderators. Only when the feature is on and a move-list resolved (D20).
            // bd-5knlj: non-ok statuses persist too — lp_absent vs
            // fidelity_unavailable vs never-ran were indistinguishable before.
            // bd-3itk00: which queue message produced this analysis. This write is the checkpoint: a later run of
            // the same message finds it here and carries on from it (_resumeFromSavedAnalysis).
            ...(job && job.messageId ? { analysis_job: { message_id: String(job.messageId) } } : {}),
            ...require('./fidelity/fidelity-orchestrator').fidelityPatch(lpFidelity),
            ...ficoV6Shadow.patch(v6Shadow),
          },
          status: 'analysis_complete',
          analysis_completed_at: new Date().toISOString(),
          analysis_cost: usage.cost,
          gpt5_input_tokens: usage.input_tokens,
          gpt5_output_tokens: usage.output_tokens,
          gpt5_cached_tokens: usage.cached_tokens,
          framework: v6Report ? v6Report.framework : frameworkKey,
          framework_selection_reason: v6Report ? 'dc_rubric_v6' : frameworkSelectionReason,
        }, 'analysis', { coachingSessionId }))
        .eq('id', coachingSessionId)
        .not('status', 'in', TERMINAL_IN_FILTER)
        .select('id');
      // Refuse only on an explicit "no rows matched" (#1008's rule): an error,
      // or a client that hands back no list, must not cost a live session its
      // analysis.
      if (Array.isArray(analysisArmed) && analysisArmed.length === 0) {
        logToFile('🚫 analysis finished but the session is over — not reopened', { coachingSessionId });
        return;
      }
      // FICO6 fix-shadow: a v6 read slower than the grace was stored as 'timeout'; when it lands it takes that place.
      ficoV6Shadow.storeLate(v6ShadowTask, v6Shadow, coachingSessionId).catch(() => null);

      await this._afterAnalysisSaved(coachingSessionId, session, payload, from);
    } catch (error) {
      await this.handleAnalysisError(coachingSessionId, error, payload.from, job);
      throw error;
    }
  }

  /**
   * Everything after the analysis is saved: the topic nudge, then the hand-off (the observer's pre-filled form, the
   * report-only recovery, or the reflective debrief). One copy, shared by a fresh run and a resumed one (bd-3itk00).
   */
  static async _afterAnalysisSaved(coachingSessionId, session, payload, from) {
    // bd-pw1ccr.11: her own recording of a topic's end books the topic-end nudge (the module skips observations).
    try {
      await require('../nudges/topic-end-recording').onRecording({ session });
    } catch (nudgeErr) {
      logToFile('topic nudge (recording) failed (non-blocking)', { coachingSessionId, error: nudgeErr.message }, 'warn');
    }

    // Ported from the main bot — leader
    // observations NEVER auto-flow to the reflective conversation or the teacher
    // report. Instead: freeze v1 (autofill_analysis_data) and send the observer
    // the editable pre-filled FICO Flow. The report renders later, from the
    // observer-edited v2, at send-to-teacher time. Row-derived, not payload-derived.
    if (session.observation_type === 'leader_observation') {
      const ObserveDraft = require('../observe/observe-draft.service');
      await ObserveDraft.onAnalysisReady(coachingSessionId, from);
      await this._recomputeIfPlanLanded(coachingSessionId, session);
      logToFile('✅ Analysis processing complete (observe path — draft flow sent)', { coachingSessionId });
      return;
    }

    // bd-1sddt: report-only recovery. When the analysis job is enqueued with
    // skipReflection (recovering a session stranded at the photo/LP gate — bd-flx1r),
    // generate the report DIRECTLY and do NOT start the reflective conversation. The
    // FICO report is derived from the classroom audio (+ the corpus extracted here), so
    // it is complete on the scoring side; the reflection is skipped by design. This is
    // NEVER set in the normal live flow — new observations leave skipReflection unset and
    // still get the reflective question below.
    if (payload.skipReflection) {
      const CoachingJobQueueService = require('./coaching-job-queue.service');
      await CoachingJobQueueService.queueReport(coachingSessionId, {
        from, partial: true, suppressPartialBanner: true,
        // Meta bill cut NC5 (N2-C05): the recovery notice also covers Step 4/5.
        ...(payload.progressNoticeSent ? { progressNoticeSent: true } : {}),
      });
      logToFile('✅ Analysis complete — report queued, reflection skipped (bd-1sddt recovery)', { coachingSessionId });
      return;
    }

    await this._handOffToReflection(session, coachingSessionId, from);

    logToFile('✅ Analysis processing complete', { coachingSessionId });
  }

  /**
   * bd-3itk00 — NIETE production, 24 Nov 2026: a worker deploy handed two in-flight analyses back to SQS, one 0.1 s
   * after its model reply, one ~2 s into the hand-off after its analysis was saved. The next replica ran each from
   * zero: a second model call, ~2 more minutes, and on one of them a dropped connection that told the teacher her
   * analysis had failed (SQS ran it again 15 minutes later and she got her report).
   *
   * The saved analysis carries the id of the message that produced it (analysis_data.analysis_job). A later run of
   * the SAME message (a hand-back, a redelivery) finds it here:
   *   - the row still says 'analysis_complete' (or 'analyzing'/'failed', a run cut off after the save): carry on
   *     from the hand-off, with the row put back to 'analysis_complete'. No model call.
   *   - the row has moved on (the hand-off happened; or the session is over): nothing to do.
   * A different message, no message id (a direct call), or no saved analysis (the manual retry clears it) → null,
   * and the analysis runs as it always has.
   *
   * @returns {Promise<object|null>} what was done, or null to analyse normally
   */
  static async _resumeFromSavedAnalysis(coachingSessionId, session, payload, from, job = {}) {
    const messageId = job && job.messageId;
    const stamp = session && session.analysis_data && session.analysis_data.analysis_job;
    if (!messageId || !stamp || String(stamp.message_id) !== String(messageId) || !session.analysis_completed_at) {
      return null;
    }
    const where = { coachingSessionId, messageId, status: session.status, receiveCount: (job && job.receiveCount) || null };
    if (!RESUMABLE_AFTER_SAVE.has(session.status)) {
      logToFile('♻️ analysis already saved and handed on by an earlier run of this message — nothing to do', where);
      return { skipped: 'already_analysed' };
    }
    logToFile('♻️ analysis already saved by an earlier run of this message — carrying on from it, no second model call', where);
    if (session.status !== 'analysis_complete') {
      await CoachingSessionService.updateStatus(coachingSessionId, 'analysis_complete');
    }
    await this._afterAnalysisSaved(coachingSessionId, session, payload, from);
    return { resumed: true };
  }

  /**
   * bd-r2uzg1.18.9 — audio-hash-cache.refuseIfAlreadyAnalysed, wired exactly like the transcription worker's check
   * (TranscriptionProcessorService.observeRefusalDeps: one wiring, the same message, the same /observe2 form release).
   * bd-r2uzg1.18.15 — and a teacher's own recording (DC), wired with TranscriptionProcessorService.dcDuplicateDeps.
   * @returns {Promise<boolean>} true when the observation was closed as a duplicate and must not be analysed
   */
  static async _refuseIfAlreadyAnalysed(session, from) {
    if (!session) return false;
    const dc = !session.observation_type;
    if (!dc && session.observation_type !== 'leader_observation') return false;
    try {
      const Cache = require('./audio-hash-cache');
      const TranscriptionProcessorService = require('./transcription-processor.service');
      // bd-r2uzg1.18.15 — her own recording: the same hook, her copies (the later-created of two copies in flight
      // yields; an earlier completed copy is reused). The transcription worker's DC wiring, one copy of it.
      if (dc) {
        return await Cache.refuseIfAlreadyAnalysed(session, {
          ...TranscriptionProcessorService.dcDuplicateDeps(session, from),
          quiet: require('./portal-coaching.service').isPortalTeacherSession(session),
        });
      }
      return await Cache.refuseIfAlreadyAnalysed(session, {
        ...TranscriptionProcessorService.observeRefusalDeps(session, session.id),
        from,
        findPrior: (opts) => Cache.findPriorLeaderObservation(supabase, opts),
        skipsCheck: (uid) => require('./duplicate-check-switch').skipsCheck(uid),
      });
    } catch (err) {
      // Class N — degraded, not terminal: the analysis goes ahead, and the monitor still sees it.
      // bd-r2uzg1.23.5: the file's own logToFile at 'warn' (the same line, the same level), not a second require — a
      // logger stub without logWarn turned this degraded path into a thrown error (the 18.4 Devanagari write test).
      logToFile('⚠️ observe duplicate check at analysis failed — analysing normally (non-fatal)', {
        coachingSessionId: session.id, error: err && err.message,
      }, 'warn');
      return false;
    }
  }

  /**
   * bd-809g50 — ICT feedback (IAB Experience View, row 12): a plan she uploaded in the PORTAL never reached her report.
   * After transcription the portal queues the plan's extraction and this analysis back to back; both sit in the
   * session's FIFO group, but the worker receives them in one batch and runs a batch concurrently, so both start
   * together and this analysis graded Section B from the row it loaded before the plan was saved (lp_absent). The
   * late-plan recompute below only covers coach visits. Production: 7 of 7 portal file uploads since 29 Sep.
   *
   * So a PORTAL row whose plan is still 'pending' waits (up to 3 min) for the read to finish — completed or failed — then the row
   * is reloaded and graded with the plan. Bounded: past maxWaitMs it carries on as before (never stuck). WhatsApp
   * rows are untouched. Never throws into the analysis job.
   *
   * @param {string} coachingSessionId
   * @param {object} session  the row as loaded
   * @param {{readStatus?, reload?, sleep?, now?, maxWaitMs?, everyMs?}} [deps] test seams
   * @returns {Promise<object>} the row to analyse (reloaded when the plan landed)
   */
  static async _awaitPortalPlan(coachingSessionId, session, deps = {}) {
    const { isPortalSession } = require('./portal-coaching.service');
    if (!session || !session.has_lesson_plan || session.lesson_plan_extraction_status !== 'pending'
      || !isPortalSession(session)) return session;

    const readStatus = deps.readStatus || (async (id) => {
      const { data } = await supabase.from('coaching_sessions').select('lesson_plan_extraction_status').eq('id', id).maybeSingle();
      return data ? data.lesson_plan_extraction_status : null;
    });
    const reload = deps.reload || (async (id) => {
      const { data } = await supabase.from('coaching_sessions').select('*, users!inner(name, phone_number)').eq('id', id).single();
      return data;
    });
    const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const now = deps.now || Date.now;
    // bd-cdxv3a — 3 min: 30 days of production plan reads ran p50 15 s / p99 75 s; 0.38% took over 2 min, 0.30% over
    // 3 min. The wait ends as soon as the read does, so only a slow or stuck read ever reaches this.
    const maxWaitMs = deps.maxWaitMs || 180_000;
    const everyMs = deps.everyMs || 3_000;

    try {
      const started = now();
      for (;;) {
        const status = await readStatus(coachingSessionId);
        if (status !== 'pending') {
          const fresh = await reload(coachingSessionId);
          logToFile('[lp-fidelity] portal plan read before grading', { coachingSessionId, status, waitedMs: now() - started });
          return fresh || session;
        }
        if (now() - started >= maxWaitMs) {
          logToFile('[lp-fidelity] portal plan still being read — grading without it', { coachingSessionId, waitedMs: now() - started }, 'warn');
          return session;
        }
        await sleep(everyMs);
      }
    } catch (error) {
      logToFile('⚠️ waiting for the portal plan failed (non-blocking)', { coachingSessionId, error: error && error.message }, 'warn');
      return session;
    }
  }

  /**
   * bd-fmf24g.66 — a plan the coach attached is read by a job that runs AT THE SAME TIME as this analysis. When it was still
   * 'pending' when this analysis loaded the session, Section B was graded without it (lp_absent); the extraction's own
   * late-plan recompute, if it finished while this analysis was running, found the status 'analyzing' and did nothing.
   * So once the result is written and the draft handed over (status now recomputable), look at the plan again: completed
   * since, recompute Section B (the same function the extraction calls); still pending, the extraction's recompute will run.
   * Narrow read (one status column, never lesson_plan_text); never throws into the analysis job.
   */
  static async _recomputeIfPlanLanded(coachingSessionId, session) {
    if (!session || session.lesson_plan_extraction_status !== 'pending') return { recomputed: false, reason: 'not_pending_at_load' };
    try {
      const { data } = await supabase
        .from('coaching_sessions')
        .select('lesson_plan_extraction_status')
        .eq('id', coachingSessionId)
        .maybeSingle();
      if (!data || data.lesson_plan_extraction_status !== 'completed') return { recomputed: false, reason: 'still_pending' };
      const { recomputeFidelityForSession } = require('./fidelity/fidelity-recompute.service');
      const out = await recomputeFidelityForSession(coachingSessionId);
      logToFile('[lp-fidelity] plan landed during the analysis — Section B recomputed', { coachingSessionId, recomputed: !!(out && out.recomputed), reason: (out && out.reason) || null });
      return out;
    } catch (error) {
      logToFile('⚠️ late-plan recompute after analysis failed (non-blocking)', { coachingSessionId, error: error && error.message }, 'warn');
      return { recomputed: false, reason: 'error' };
    }
  }

  /**
   * Hand a finished analysis to the reflective debrief.
   *
   * A WhatsApp row runs exactly the three steps that used to sit inline in
   * processAnalysis: "Step 3/5: Let's reflect" to her chat, a one-second pause,
   * then the question as a voice note.
   *
   * bd-lfzoz: a PORTAL row (isPortalSession — its R2 key) keeps its debrief off WhatsApp
   * (operator). The question is generated and stored by the same engine in
   * silent mode, and she answers it in the portal. The Step 3 message is not
   * sent either — it announces a question that would never arrive in her chat.
   * Row-derived, like the leader_observation fork above, so a requeue that
   * rebuilds the payload cannot lose it.
   *
   * @param {object} session  the coaching_sessions row (select '*')
   * @param {string} coachingSessionId
   * @param {string} from     her WhatsApp number
   * @param {{pauseMs?: number}} [opts] test seam for the pause
   */
  static async _handOffToReflection(session, coachingSessionId, from, opts = {}) {
    const ReflectiveConversationService = require('./reflective-conversation.service');
    const { isPortalSession } = require('./portal-coaching.service');

    if (isPortalSession(session)) {
      await ReflectiveConversationService.conductReflectiveConversation(coachingSessionId, from, 1, { silent: true });
      logToFile('🖥️ Portal session — reflective question stored for the portal, nothing sent to WhatsApp', {
        coachingSessionId,
      });
      return;
    }

    // Send progress update - Step 3
    const lang3 = await this._resolveSessionLanguage(coachingSessionId);
    await WhatsAppService.sendMessage(from, getCoachingMessage('step3_reflecting', lang3));

    // Brief pause before first question
    const pauseMs = opts.pauseMs === undefined ? 1000 : opts.pauseMs;
    await new Promise(resolve => setTimeout(resolve, pauseMs));

    // Start reflective conversation
    await ReflectiveConversationService.conductReflectiveConversation(coachingSessionId, from);
  }

  /**
   * Send progress update to user
   * @param {string} phoneNumber - User's phone number
   * @param {number} step - Current step (1-5)
   * @returns {Promise<void>}
   */
  static async sendProgressUpdate(phoneNumber, step, languageCode = offerDefaultLanguage(), lead = null) {
    try {
      // Step 2 catalog string carries the canonical "2/5" — we tolerate
      // callers passing other step numbers (e.g. legacy callers) and
      // substitute via simple string replacement to preserve message
      // localisation while still letting callers control the step counter.
      const base = getCoachingMessage('step2_analyzing', languageCode);
      const stepText = step === 2 ? base : base.replace('2/5', `${step}/5`);
      // Meta bill cut NC3: an optional line that opens the same bubble.
      const text = lead ? `${lead}\n\n${stepText}` : stepText;
      await WhatsAppService.sendMessage(phoneNumber, text);

      // Send pedagogical analysis animation if available
      if (PEDAGOGICAL_ANALYSIS_MEDIA_ID) {
        await WhatsAppService.sendSticker(phoneNumber, PEDAGOGICAL_ANALYSIS_MEDIA_ID);
      }
    } catch (error) {
      logToFile('⚠️  Failed to send progress update (non-critical)', {
        error: error.message,
        phoneNumber
      });
    }
  }

  /**
   * Handle analysis error
   * @param {string} coachingSessionId - Coaching session UUID
   * @param {Error} error - Error object
   * @param {string} phoneNumber - User's phone number (optional)
   * @returns {Promise<void>}
   */
  static async handleAnalysisError(coachingSessionId, error, phoneNumber, job = {}) {
    try {
      // bd-3itk00: a run cut off from outside — a dropped connection while the queue still has attempts left, or
      // anything cut off while this worker shuts down — is not a failed analysis. The row is left as it is, nothing
      // is sent, and the worker hands the message straight back (error.retryable). The last attempt fails as before.
      const retryReason = require('../../utils/job-interruption').retryReason(error, job || {});
      if (retryReason && error && typeof error === 'object') {
        error.retryable = true;
        error.retryReason = retryReason;
        logToFile('⏸️ analysis cut off — handed back for another attempt; not marked failed, nothing sent', {
          coachingSessionId, reason: retryReason, receiveCount: (job && job.receiveCount) || null, error: error.message,
        }, 'warn');
        return;
      }

      logToFile('❌ Error in processAnalysis', {
        error: error.message,
        stack: error.stack,
        coachingSessionId
      }, 'error');

      // Get user phone number if not provided
      let from = phoneNumber;
      if (!from) {
        try {
          const { data: session } = await supabase
            .from('coaching_sessions')
            .select('users!inner(name, phone_number)')
            .eq('id', coachingSessionId)
            .single();
          from = session?.users?.phone_number;
        } catch (e) {
          logToFile('⚠️  Could not get user phone for error notification', { error: e.message });
        }
      }

      // Update session with error
      await CoachingSessionService.markAsFailed(coachingSessionId, 'analysis', error.message);

      // A coach's portal observation is followed in the portal: the row says it
      // failed, and nothing is sent to her WhatsApp.
      const { isPortalObservationId } = require('./portal-observe-marker');
      if (from && await isPortalObservationId(supabase, coachingSessionId)) {
        logToFile('🖥️ Analysis failed on a portal observation — the portal shows it, nothing sent', { coachingSessionId });
        return;
      }

      // Notify user (bilingual)
      if (from) {
        const errorMessage = "معذرت، آپ کی کلاس کا تجزیہ کرتے وقت خرابی آ گئی۔ براہ کرم دوبارہ کوشش کریں۔\n\nSorry, there was an error analyzing your classroom. Please try again.";
        await WhatsAppService.sendMessage(from, errorMessage);
      }
    } catch (handlerError) {
      logToFile('❌ Error in handleAnalysisError', {
        error: handlerError.message,
        coachingSessionId
      }, 'error');
    }
  }
}

// Exposed so the language resolver can be driven directly by a test rather than
// through the whole analysis job. Not part of the service's public surface.
AnalysisProcessorService._resolveSessionLanguage = _resolveSessionLanguage;

module.exports = AnalysisProcessorService;
