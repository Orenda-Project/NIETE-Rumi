/**
 * Report Generator Service
 * Handles comprehensive observation report generation and delivery
 *
 * Responsibilities:
 * - Enhance analysis with teacher reflections
 * - Generate Gamma report with visualizations
 * - Generate and send PDF report
 * - Generate voice debrief (optional)
 * - Calculate total costs
 * - Record quality metrics
 * - Handle report generation errors with notifications
 *
 * Extracted from coaching.service.js as part of Phase 3 refactoring
 */

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const supabase = require('../../config/supabase');
const { logToFile, logWarn } = require('../../utils/logger');
const { reflectionProgress } = require('./reflection-progress');
const GPT5MiniService = require('../gpt5-mini.service');
const tts = require('../tts');
const WhatsAppService = require('../whatsapp.service');
const CoachingSessionService = require('./coaching-session.service');
const CoachingHelpersService = require('./coaching-helpers.service');
const PDFReportService = require('../pdf-report.service');
const FeatureLinkerService = require('../feature-linker.service');
const { uploadVoiceDebrief, uploadReportPDF, uploadReportImage } = require('../../storage/r2');
const { TEMP_DIR } = require('../../utils/constants');
const { getCoachingMessage } = require('../../config/coaching-messages');
const { coachRoleLabelForRegion } = require('../../config/region-config');
const { isUptakeLoopEnabled } = require('../../config/uptake-loop-flags');
const { clampLanguage } = require('../../config/ux-strings');
const { persistReportNarrative } = require('./report-v2/narrative-store');
const { offerDefaultLanguage } = require('../../config/languages');
const { createReportTracker } = require('./report-tracking');
const { v10Enabled } = require('./ab-v10-switch');

/**
 * The language the coaching STEP messages are sent in.
 *
 * No transcript-language leak: the recording never decides how she is
 * addressed. The floor is the language the deployment offers FIRST rather than
 * the emergency floor — we have a session in hand here, so "nothing can be
 * determined" is not the situation, and English was wrong for almost everyone.
 */
function _languageFromSession(session) {
  return clampLanguage(session?.users?.preferred_language || offerDefaultLanguage());
}

// The voice prompt JSON-dumps the whole analysis, so a flag saying "do not
// mention Section B" is not enough — the model can still read the legacy proxy
// score and its ten indicators straight out of the dump. When the section was
// not assessed it is REPLACED by the fact that it was not, and the separate
// legacy whole-plan estimate goes with it. Returns a shallow projection; the
// caller's analysis is never mutated, because it is the object that gets stored.
// What the voice is allowed to say about lesson-plan adherence, taken from the
// SAME measurement the report card shows. It used to read
// `fidelity_analysis.score` — a separate model's estimate of whole-plan adherence
// that sits at 85 on the overwhelming majority of sessions — so a teacher whose
// card said 15 of 40 was told in her own language that she had followed about 85%
// of her plan. Both halves of that complaint were these two fields on one session.
//
// The band travels with the number because the percentage comes from a single
// temperature-0 call and carries real wobble; a band is the honest thing to say
// out loud. A plan the grader judged to be a different lesson entirely is flagged
// rather than spoken as a bad score.
function _voiceFidelity(analysis, notAssessed) {
  if (notAssessed) return { pct: null, band: null, lessonMismatch: false };
  const lp = (analysis && analysis.lp_fidelity) || null;
  const raw = lp ? Number(lp.fidelity_pct) : NaN;
  const measured = !!lp && lp.status === 'ok' && lp.fidelity_pct != null && !Number.isNaN(raw);
  return {
    pct: measured ? raw : null,
    band: measured ? (lp.band || null) : null,
    lessonMismatch: !!(lp && lp.moderators && lp.moderators.note === 'lesson_mismatch'),
  };
}

/**
 * Queue #282 — a FICO17 v6 report's voice note: the model sees the v6 analysis only (never v3_fico or the raw read,
 * GPT5MiniService.modelView), and is told the strength and the next step the image names (target-resolver), so the
 * voice cannot pick a V3 strength or focus that contradicts the image. Null for any other analysis.
 */
function _v6VoiceFocus(analysis) {
  const { resolveTarget, resolveStrength, v6NextLevel } = require('./target-resolver');
  const target = resolveTarget(analysis);
  if (!target || target.rubric !== 'fico17_v6') return null;
  const strength = resolveStrength(analysis, target);
  const next = v6NextLevel(target);
  return {
    strength: strength ? `${strength.name} (level ${strength.rung} of 4)${strength.rationale ? `: ${strength.rationale}` : ''}` : null,
    next_step: `${target.name} (level ${target.rung} of 4)${next ? `. The next level asks: ${next}` : ''}`,
    rule: 'Take the strength and the growth area from voice_focus: they are the ones the report image names.',
  };
}

function _projectAnalysisForVoice(rawAnalysis) {
  // bd-b3pop: the grading's runs, spread and photo readings stay on the stored analysis for the watch; the voice never
  // sees them, or it could speak a run's percentage beside the card's.
  const stripped = require('./fidelity/fidelity-telemetry').stripFidelityTelemetry(rawAnalysis);
  const viewed = require('./frameworks/fico17-v6/model-view').modelView(stripped);
  const focus = viewed !== stripped ? _v6VoiceFocus(viewed) : null;
  const analysis = focus ? { ...viewed, voice_focus: focus } : viewed;
  const sectionB = analysis && analysis.domains && analysis.domains.lesson_plan_fidelity;
  const measuresOwnFidelity = !!(analysis && analysis.lp_fidelity);

  if (!sectionB || sectionB.assessed !== false) {
    // The legacy whole-plan estimate leaves the dump whenever a real measurement
    // exists, measured or not. Suppressing the scalar we pass is not enough: the
    // prompt serialises the entire analysis, so leaving the field in place lets
    // the model read that number out and speak it against the card. Stored
    // sessions still carry it, which is why this is not just "stop writing it".
    if (measuresOwnFidelity && analysis.fidelity_analysis) {
      const projected = { ...analysis };
      delete projected.fidelity_analysis;
      return { analysis: projected, notAssessed: false };
    }
    return { analysis, notAssessed: false };
  }
  // The legacy whole-plan estimate goes with the section: it is a separate model's
  // guess at adherence, it reads 85 on the overwhelming majority of sessions, and
  // it is exactly what the voice used to quote.
  //
  const projected = {
    ...analysis,
    domains: {
      ...analysis.domains,
      lesson_plan_fidelity: {
        assessed: false,
        not_assessed_reason: sectionB.not_assessed_reason || 'lp_absent',
      },
    },
  };
  delete projected.fidelity_analysis;
  return { analysis: projected, notAssessed: true };
}
const {
  CLASSROOM_MARKS_BASE,
  CLASSROOM_MARKS_WITH_LP
} = require('../../constants/scoring.constants');
const { getReportTransformer } = require('./report-transformers/report-transformer-dispatch');

class ReportGeneratorService {
  /**
   * Generate comprehensive observation report (called by background worker)
   * @param {string} coachingSessionId - Coaching session UUID
   * @param {object} payload - Job payload (may include partial, autoCompleted, userRequestedEarly flags)
   * @returns {Promise<void>}
   */
  static async generateReport(coachingSessionId, payload = {}) {
    try {
      // Check for partial report flags
      const isPartialReport = payload.partial || false;
      const isAutoCompleted = payload.autoCompleted || false;
      const isUserRequestedEarly = payload.userRequestedEarly || false;

      logToFile('🔄 Starting report generation', {
        coachingSessionId,
        isPartialReport,
        isAutoCompleted,
        isUserRequestedEarly
      });

      // Get complete session data
      const { data: session, error: sessionError } = await supabase
        .from('coaching_sessions')
        .select('*, users!inner(name, phone_number, preferred_language)')
        .eq('id', coachingSessionId)
        .single();

      if (sessionError || !session) {
        logToFile('❌ Session query error', { sessionError, coachingSessionId });
        throw new Error('Coaching session not found');
      }

      const from = payload.from || session.users.phone_number;
      // v10 test (bd-v0toag.12): logs each part sent with its wamid; a no-op while the switch is off.
      const track = createReportTracker({ coachingSessionId, userId: session.user_id });
      // Filter Boolean protects against a null last_name concatenating literally
      // as "First null" and against both names being null (renders as empty
      // string that hero-report.service.js maps to 'Teacher' fallback).
      const teacherName = (session.users.name || '').trim();
      const isRetry = payload.attempt && payload.attempt > 1;

      // bd-3b0co: resolve the teacher-facing output language ONCE, through the SAME
      // resolver the voice debrief uses (determineOutputLanguage → preferred_language,
      // floor 'en') — so the written report/card and the voice can never disagree.
      // Previously the report fell back to the audio-detected transcript_language while
      // the voice floored to 'en', producing e.g. an English voice + an Urdu report on
      // the same session (R50/R51/R52). A recording never sets her language; only her
      // stored preference does.
      const outputLanguage = await CoachingHelpersService.determineOutputLanguage(
        session.user_id, coachingSessionId, session.transcript_language
      );

      // Guardrail: report generation should never run before analysis is available.
      // If analysis is missing, re-queue analysis and exit gracefully.
      const hasAnalysisData = !!(session.analysis_data && typeof session.analysis_data === 'object');
      if (!hasAnalysisData) {
        logToFile('⚠️ Report generation invoked without analysis_data; re-queueing analysis', {
          coachingSessionId,
          status: session.status,
          trigger: payload.trigger || null
        });

        await CoachingSessionService.updateStatus(coachingSessionId, 'analysis_started');
        const CoachingJobQueueService = require('./coaching-job-queue.service');
        await CoachingJobQueueService.queueAnalysis(coachingSessionId, {
          from,
          trigger: 'report_guard_missing_analysis',
          sourceJob: 'report_generation'
        });

        if (!isRetry) {
          await WhatsAppService.sendMessage(from, getCoachingMessage('reportInProgress', _languageFromSession(session)));
        }

        return;
      }

      // bd-8hhqhf R7v: the video recommendation's reads (history, ladder, roster, v10 group, stored row) start now and run
      // alongside the reflections, topic, subject and card work below; the pick later waits only for what is still in
      // flight. Fire and forget; nothing when the flag is off or the analysis is not FICO.
      try {
        require('./video-reco/engine').prefetchReads({ session, coachingSessionId, analysis: session.analysis_data });
      } catch (e) { /* the pick reads for itself */ }

      // Store partial report flags in session for PDF generation
      session._isPartialReport = isPartialReport;
      session._isAutoCompleted = isAutoCompleted;
      session._isUserRequestedEarly = isUserRequestedEarly;
      // bd-1sddt: recovery reports (skipReflection path) are "partial" only in the
      // technical sense that no reflection was collected — but the teacher never saw a
      // reflective conversation to leave incomplete, so the "N/3 responses / auto-completed"
      // note would be confusing. Suppress the banner on this path; the report is otherwise
      // whole (FICO from the audio).
      session._suppressPartialBanner = payload.suppressPartialBanner || false;
      session._questionsAtCompletion = session.conversation_state?.questions_at_completion ||
        session.conversation_state?.questions_answered || 0;

      // Send progress update (only on first attempt).
      //
      // Meta bill cut NC5 (N2-C05): a photo-gate recovery already told them "I'm
      // putting together your coaching report from your class recording now"
      // (stale-session sweeper), and Step 4/5 a minute later said the same thing.
      // `progressNoticeSent` is set only when that notice actually went out.
      //
      // FX1 (bd-w2daa.22): once per session, like the other report pieces (NC5
      // N1-13) — a redelivered job used to say Step 4/5 again. A send that did not
      // go out gives the claim back.
      // bd-s7c31y: her own portal recording — the portal shows the progress, so no Step 4/5.
      const portalTeacher = require('./portal-coaching.service').isPortalTeacherSession(session);
      if (portalTeacher) {
        logToFile('🔕 Step 4/5 not sent — a portal recording (the portal shows its progress)', { coachingSessionId });
      } else if (!isRetry && !payload.progressNoticeSent) {
        const { claimPiece, releasePiece } = require('./report-piece-once');
        if (await claimPiece(coachingSessionId, 'step4')) {
          const step4Sent = await WhatsAppService.sendMessage(from, getCoachingMessage('step4_generatingReport', _languageFromSession(session)));
          if (step4Sent === false) await releasePiece(coachingSessionId, 'step4');
        }
      }

      // Enhance analysis with teacher reflections
      const enhancedAnalysis = await this.enhanceAnalysisWithReflections(session);

      // Always infer lesson topic and subject from transcript (even if they exist in analysis)
      // This ensures topic and subject are always populated from actual lesson content
      const inferredTopic = await GPT5MiniService.inferLessonTopic(
        session.transcript_text,
        session.lesson_plan_excerpt
      );

      const inferredSubject = await GPT5MiniService.inferLessonSubject(
        session.transcript_text,
        session.lesson_plan_excerpt
      );

      let updated = false;

      if (inferredTopic && inferredTopic !== 'N/A') {
        enhancedAnalysis.topic = inferredTopic;
        logToFile('Lesson topic inferred from transcript', { topic: inferredTopic });
        updated = true;
      }

      if (inferredSubject && inferredSubject !== 'N/A') {
        enhancedAnalysis.subject = inferredSubject;
        logToFile('Lesson subject inferred from transcript', { subject: inferredSubject });
        updated = true;
      }

      // Update database with inferred topic and subject
      if (updated) {
        await supabase
          .from('coaching_sessions')
          .update({
            analysis_data: enhancedAnalysis
          })
          .eq('id', coachingSessionId);
      }

      // Pre-compute the commitment-card content BEFORE the hero PNG renders,
      // so the hero's "one thing to try next class" callout can display the
      // SAME lesson-rooted action the standalone commitment card will show.
      // Phase 3 below reuses this result (never generates twice — one LLM call
      // per session). If pre-computation fails, hero renders without tryNext
      // (graceful degradation), and Phase 3 will still attempt its own generation.
      //
      // Language resolution rule for the whole coaching flow:
      //   1. The teacher's explicit preferred_language wins (they chose it in UI).
      //   2. If unset, fall back to what the analysis pass emitted.
      //   3. If still unset, use the transcript's language (auto-detected from audio).
      //   4. Default to English.
      // This matches the _resolveSessionLanguage helper used by the progress
      // ticker and the LP prompt, so a teacher whose UI is English but who
      // just taught in Urdu gets ALL messages in English (no jarring mix).
      const heroLanguage = outputLanguage; // bd-3b0co: unified resolver (was preferred || analysis || transcript || en)

      // Feedback-uptake loop (flag-gated, FICO only): grade the PRIOR action
      // from this lesson's tally, advance the state. `loop` then feeds the
      // commitment card (the target + attempt + angle), the hero renderer (the
      // uptake block) and the record written below. Never fatal — a failure
      // here means the report ships exactly as it does with the flag off.
      let loop = null;
      if (isUptakeLoopEnabled() && String(enhancedAnalysis.framework || '').toLowerCase() === 'fico') {
        try {
          const { loadPriorAction, loadRecentSectionBModes, loadRecentFidelity } = require('./coaching-trend.service');
          const { deriveUptakeStatus, nextTarget, choosePhaseTarget, sectionBIsProxy } = require('./uptake-loop.service');
          const prior = await loadPriorAction(session.user_id, { excludeSessionId: coachingSessionId });
          // Section B is only coachable when it is the PROXY measurement. If her
          // recent lessons all came with a plan, a fresh B target would sit
          // bridged almost every time — prefer C/D/F for her.
          //
          // Its OWN try/catch on purpose: this is a preference, not an input. A
          // failure here must degrade to "no preference", never fall through to
          // the outer catch and silently switch the whole loop off.
          let recentModes = [];
          try {
            recentModes = await loadRecentSectionBModes(session.user_id, { excludeSessionId: coachingSessionId });
          } catch (modeErr) {
            logToFile('[uptake-loop] section-B mode history unavailable — proceeding with no preference', {
              coachingSessionId, error: modeErr.message,
            });
          }
          // The fidelity half: when THIS lesson was graded against her plan, the
          // carryable unit is the plan PHASE she repeatedly fails to execute.
          // Skipped entirely on a lesson with no usable plan — there is nothing
          // to grade a phase against, and the query would be wasted.
          let phaseTarget = null;
          if (!sectionBIsProxy(enhancedAnalysis)) {
            try {
              const fidelityHistory = await loadRecentFidelity(session.user_id, { excludeSessionId: coachingSessionId });
              phaseTarget = choosePhaseTarget(fidelityHistory);
            } catch (phErr) {
              logToFile('[uptake-loop] phase-target selection unavailable — indicator loop stands', {
                coachingSessionId, error: phErr.message,
              });
            }
          }

          const status = deriveUptakeStatus(enhancedAnalysis.uptake, prior, enhancedAnalysis);
          const state = nextTarget(prior, status, enhancedAnalysis, { recentModes, phaseTarget });
          loop = { prior, status, state };
          logToFile('[uptake-loop] carry step', {
            coachingSessionId,
            prior_session: prior && prior.session_id,
            prior_target: prior && prior.target && prior.target.indicator,
            uptake_status: status,
            section_b_modes: recentModes.join(',') || 'none',
            phase_target: phaseTarget && phaseTarget.phase,
            next_target: state.target && state.target.indicator,
            attempt: state.attempt,
            angle: state.angle,
            reason: state.reason,
          });
        } catch (loopErr) {
          logToFile('[uptake-loop] carry step failed (non-fatal; report proceeds without the loop)', {
            coachingSessionId, error: loopErr.message,
          });
          loop = null;
        }
      }

      // bd-v0toag.1.5: ONE next step, chosen once — the horizon, the card and the stored focus all read it.
      // While the v10 test is on it is part of the new report, so only groups C and D get it (Amena,
      // 16 Oct); A, B and undrawn schools get today's report — target null, the card chooses its own
      // area, the scorer's focus is left as written. With the test off, every teacher gets it.
      const { selectNextStep, focusPatch } = require('./next-step');
      let oneStep = true;
      if (await v10Enabled().catch(() => false)) {
        const v10 = await require('./ab-v10-arms').groupFor(session.user_id);
        oneStep = !!(v10 && v10.report === 'new');
      }
      // Queue #444 (bd-edo026): a teacher on the skill-focus switch (app_settings sd_focus) is told about her focus skill, in
      // every surface: the step follows it whatever the v10 test says. No row / not dc11 / not covered: selectNextStep as before.
      const sdFocus = await require('../teacher-development/focus-config').focusForAnalysis(session.user_id, enhancedAnalysis).catch(() => null);
      if (sdFocus) oneStep = true;
      const nextStep = oneStep
        ? ((sdFocus && require('./next-step').selectFocusStep(enhancedAnalysis, sdFocus.indicator)) || selectNextStep(enhancedAnalysis, loop))
        : { target: null };
      const stepId = nextStep.target && nextStep.target.indicator;
      if (nextStep.fallback) {
        logToFile('[next-step] fallback — no valid loop target or focus_area; the weakest scored row is the step', {
          coachingSessionId, reason: nextStep.reason, scorer_indicator: nextStep.scorerIndicator, indicator: stepId || null,
        });
      }
      const stepFocus = oneStep ? focusPatch(enhancedAnalysis, nextStep.target) : null;
      if (stepFocus) {
        Object.assign(enhancedAnalysis, stepFocus);
        await require('./next-step-store').persistNextStepFocus(coachingSessionId, stepFocus);
      }
      const logRuleCard = (card) => {
        if (oneStep && card && card._source === 'fallback') logToFile('[next-step] commitment card is the rule-based fallback', { coachingSessionId, indicator: stepId || null, card_indicator: card.indicator });
      };

      let precomputedCommitment = null;
      try {
        const { generateCommitmentCard } = require('./coaching-card/commitment-card.service');
        const { cardPriorAction } = require('./thing-to-try');
        const cardLanguage = heroLanguage;
        const { data: priorSessionsForCard } = await supabase
          .from('coaching_sessions')
          .select('prioritized_action')
          .eq('user_id', session.user_id)
          .not('prioritized_action', 'is', null)
          .neq('id', coachingSessionId)
          .order('created_at', { ascending: false })
          .limit(1);
        const priorActionForCard = priorSessionsForCard?.[0]?.prioritized_action || null;
        const teacherFirstNameForCard = session.users?.name || 'Teacher';
        precomputedCommitment = await generateCommitmentCard(
          enhancedAnalysis,
          session.conversation_state,
          cardLanguage,
          { teacherName: teacherFirstNameForCard, priorAction: await cardPriorAction(session.user_id, priorActionForCard), target: nextStep.target, ...(loop ? { loop } : {}) }
        );
        logRuleCard(precomputedCommitment);
      } catch (e) {
        logToFile('⚠️  Pre-compute commitment card failed (non-fatal; hero renders without tryNext)', {
          error: e.message,
          coachingSessionId,
        });
      }

      // bd-gzfdu9: the recommended video clip (one row per session). STARTED here, awaited only by the sender after the
      // report has gone, so it adds no delay; a promise of the row|null that never rejects. Flag off → null, nothing runs.
      const videoReco = require('./video-reco/engine').recommendForReport({
        session, analysis: enhancedAnalysis, nextStep, loop, card: precomputedCommitment, coachingSessionId, isRetry,
      });

      // Generate report via the per-framework transformer + PDFReportService.
      // Return shape is EITHER a Buffer (PDFKit/HTML renderers) OR
      // `{ png, caption }` (hero renderer — currently FICO on NIETE, plus
      // OECD/HOTS/TEACH/MEWAKA once they're wired). Delivery path branches
      // on the shape.
      // bd-gzfdu9 §4.9: the recommended clip on the report image — waits ≤ strip.stripWaitMs() (shadow 0, card 1.5 s, llm 5 s); null when off or slower.
      const videoStrip = await require('./video-reco/strip').stripFor({ coachingSessionId, language: outputLanguage, row: videoReco, phone: from, userId: session.user_id }).catch(() => null);
      const reportResult = await this.generatePDFReport(session, teacherName, enhancedAnalysis, precomputedCommitment, loop, nextStep, videoStrip);
      const isHeroImage = !Buffer.isBuffer(reportResult) && reportResult && reportResult.png;
      // bd-v0toag.1.3 — voice-note seconds (from the session row, never decoded here) + report text length.
      const ReportEvents = require('./report-events');
      const reportFormat = isHeroImage ? 'image' : 'pdf';
      ReportEvents.reportGenerated({
        userId: session.user_id, sessionId: coachingSessionId, format: reportFormat,
        audioDurationSeconds: session.audio_duration_seconds,
        caption: isHeroImage ? reportResult.caption : undefined,
        narrative: isHeroImage ? reportResult.narrative : undefined,
      });

      // Upload report to R2 for portal access.
      // Hero renderer returns a PNG → store it as `_report.png` with
      // ContentType image/png. Storing PNG bytes under a `.pdf` key made every
      // PDF reader reject the file as corrupt (reported from ICT 2026-07-20).
      // PDFKit/HTML renderers still return a real PDF → uploadReportPDF.
      let reportPdfUrl = null;
      try {
        reportPdfUrl = isHeroImage
          ? await uploadReportImage(reportResult.png, session.user_id, coachingSessionId)
          : await uploadReportPDF(reportResult, session.user_id, coachingSessionId);
        logToFile('✅ Report uploaded to R2', { reportPdfUrl, isHeroImage });

        // Store URL in database
        await supabase
          .from('coaching_sessions')
          .update({ report_pdf_url: reportPdfUrl })
          .eq('id', coachingSessionId);
        logToFile('✅ Report URL stored in database');
      } catch (error) {
        logToFile('⚠️ Failed to upload report to R2', { error: error.message });
        // Don't fail entire process if R2 upload fails
      }

      // Deliver to WhatsApp — image+caption path (hero renderer) or document
      // path (PDFKit/HTML renderers).
      //
      // Meta bill cut: the lines that used to be their own billed texts ride on
      // the report image's caption instead —
      //   NC5 (N2-U02) the auto-complete line (was the sweeper's English notice);
      //   NC2 (N2-C03) "🔄 Step 5/5: Creating your personalized voice debrief…"
      //                (was a text between the image and the voice note) — only
      //                when a voice note follows, i.e. not on a retry.
      // A line that would push the caption past 1,024 code points keeps its own
      // text, exactly as before.
      const captionLang = _languageFromSession(session);
      const extraLines = this._heroCaptionLines(session, { isAutoCompleted, isRetry, language: captionLang });
      let voiceStepAnnounced = false;
      let followUps = true;
      let videoClipAfter = false; // bd-gzfdu9: the clip goes last, only after a report that arrived in an open window
      // bd-gzfdu9 R7p-b (COS 20261026T044621): how the report went, on the session's recommendation row (every status),
      // after it went. Not awaited: it waits for the engine's row, and the follow-ups never wait for that.
      const recordReportPath = (via) => {
        require('./video-reco/report-via').recordReportPath({
          coachingSessionId, row: videoReco, reportVia: via, imageStrip: via !== 'pdf' && Boolean(videoStrip),
        }).catch(() => null);
      };
      if (isHeroImage) {
        // bd-9dbhh0.1 (COS 20261028T151950 §1.2): the clip's /v link at the END of the caption, for a 'shown' row, when the
        // clip message is off (the default). The extra lines leave it room (one that does not fit keeps its own text, as
        // before); no row, not 'shown', or the message on → null, and the caption is exactly as before.
        const CaptionLink = require('./video-reco/caption-link');
        const clipLink = await CaptionLink.linkBlock({ row: videoReco, language: outputLanguage, coachingSessionId }).catch(() => null);
        const composed = this._composeHeroCaption(reportResult.caption || '', extraLines, 1024 - CaptionLink.reserveFor(clipLink));
        const { fitted, overflow } = composed;
        const caption = clipLink ? CaptionLink.withLink(composed.caption, clipLink) : composed.caption;
        for (const line of overflow) {
          if (line.key !== 'step5') await WhatsAppService.sendMessage(from, line.text);
        }
        let heroPng = reportResult.slimPng || reportResult.png; // bd-v0toag.57: C/D get the slim image; R2 keeps the full one
        // bd-22gf7p (COS 20261031T144349 §2): window closed + row 'shown' + VIDEO_RECO_CLIP_TEMPLATE set → the report template
        // carries a "Watch the clip" button. Env unset → null without waiting, and the send is exactly as before.
        const clip = await this._clipForSend({ videoReco, videoStrip, reportResult, session, coachingSessionId, onSwap: (png) => { heroPng = png; } });
        let heroSent;
        try {
          heroSent = await this.sendHeroImageReport(
            from,
            coachingSessionId,
            heroPng,
            caption,
            session.users.name,
            session.created_at,
            { ...track.opts('image'), userId: session.user_id, ...(clip ? { clip } : {}) }
          );
        } catch (error) {
          await track.record('image', false, error);
          throw error;
        }
        if (heroSent !== false) await track.record('image', true);
        // bd-9dbhh0.1: the caption that went carried the clip's link (never on the template: its text is Meta's)
        if (clipLink && heroSent !== false && heroSent !== 'template' && caption.endsWith(clipLink.url)) {
          require('./video-reco/store').markSent(coachingSessionId, { sent_via: 'caption', wamid: null, image_strip: Boolean(videoStrip) }).catch(() => null);
        }
        if (heroSent !== false) recordReportPath(heroSent === 'template' ? 'template' : (reportResult.slimPng ? 'slim' : 'image'));
        // bd-v0toag.106 — window closed: the report went as the share template; the free-form follow-ups would be refused.
        followUps = require('./report-window-send').followUpsAllowed(heroSent);
        // v10 coaching test (bd-v0toag.19): C and D get the link to their report page. Off or
        // undrawn, or A and B: nothing is sent. Never throws.
        if (followUps) {
          await require('./report-link-send').sendReportLinkIfNew({
            coachingSessionId, userId: session.user_id, phone: from, language: outputLanguage, track,
          });
          videoClipAfter = heroSent !== false;
        }
        voiceStepAnnounced = heroSent !== false && fitted.some((l) => l.key === 'step5');
        if (heroSent !== false) ReportEvents.reportSent({ userId: session.user_id, sessionId: coachingSessionId, format: reportFormat });
      } else {
        for (const line of extraLines) {
          if (line.key !== 'step5') await WhatsAppService.sendMessage(from, line.text);
        }
        await this.sendPDFReport(from, coachingSessionId, reportResult, session.users.name, session.created_at);
        recordReportPath('pdf');
        ReportEvents.reportSent({ userId: session.user_id, sessionId: coachingSessionId, format: reportFormat });
      }

      // Generate and send voice debrief (optional, won't fail entire process)
      if (!isRetry && followUps) {
        await this.generateAndSendVoiceDebrief(session, from, coachingSessionId, enhancedAnalysis, { stepAnnounced: voiceStepAnnounced, track });
      }

      // "Was this coaching report useful to you?" — RIGHT after the voice debrief, before
      // the session-complete line and the commitment question (DC feedback, 2026-09-23). It
      // used to be scheduled 90 s after completeSession(), so it arrived after the bot had
      // already declared the session over. Awaited so it cannot overtake the commit prompt;
      // sent from this ONE place, so it cannot go out twice. Never fatal.
      //
      // A tap can now land BEFORE completeSession() writes the metrics row. The survey
      // creates that row on demand, and recordQualityMetrics updates it instead of inserting
      // a second. The quiz offer a tap brings forward is refused until the session is
      // 'completed', which happens after the commit prompt.
      //
      // FX1 (bd-w2daa.22): "sent from this ONE place" was not enough — a job that
      // runs twice reached this place twice. Once per session (report-piece-once);
      // a prompt that did not go out gives the claim back.
      try {
        const { claimPiece, releasePiece } = require('./report-piece-once');
        if (followUps && await claimPiece(coachingSessionId, 'survey')) {
          const CoachingFeedbackService = require('./coaching-feedback.service');
          let surveySent = false;
          try {
            // v10 coaching test (bd-v0toag.49): while ab_v10_enabled is on, only groups A and B
            // are asked here (C and D answer on the report page) — askIfInTest. Switch off:
            // every teacher, as before.
            const ask = { coachingSessionId, userId: session.user_id, phone: from, language: outputLanguage };
            surveySent = (await v10Enabled().catch(() => false))
              ? await CoachingFeedbackService.askIfInTest(ask)
              : await CoachingFeedbackService.sendFeedbackPrompt(ask);
          } finally {
            if (surveySent === false) await releasePiece(coachingSessionId, 'survey');
          }
        }
      } catch (surveyErr) {
        logWarn('⚠️ Coaching survey failed to send (non-fatal)', {
          coachingSessionId, error: surveyErr.message,
        });
      }

      // Phase 3: Commitment Card — Q3-derived commitment + lesson-rooted action.
      //
      // The commitment-card path replaces (does NOT stack on top of) the legacy
      // rule-based prioritized-action card. When `actionData._source === 'llm'`
      // the LLM produced a Q3-anchored commitment + lesson-rooted action and we
      // render via Playwright (HTML → PNG); when `_source === 'fallback'`
      // (Q3 absent or LLM failure) the commitment-card service internally maps
      // a generatePrioritizedAction result into the same { commitment, action }
      // shape so the visual stays consistent — we still render via the new
      // Playwright template, so the teacher always sees the same card design.
      //
      // Delivery order: report PNG (above) → voice debrief (above) → commitment
      // card here → response buttons → (optional follow-ups below).
      //
      // bd-fmr3s (DC row 137): the session-complete line LEADS the commit-prompt
      // body — one message, completion first, then the closing question. When it
      // rode along, the standalone boundary line below is skipped.
      let completionAnnounced = false;
      try {
        const { generateCommitmentCard } = require('./coaching-card/commitment-card.service');
        const { cardPriorAction } = require('./thing-to-try');
        const { getCoachingCardCopy } = require('../../config/coaching-card.config');
        // card-image render + R2 upload are no longer needed here — the standalone
        // commitment-card image is no longer sent (the action lives inside the hero
        // feedback card, so shipping it again as its own image was a duplicate).

        // Language for card copy (same resolution used elsewhere).
        const cardLanguage = outputLanguage; // bd-3b0co: unified resolver
        // Region drives the coach-role footer label (e.g. "Human Coach" on
        // ICT / NIETE, "Rumi Digital Coach" as the default). Fed through
        // getCoachingCardCopy so the returned cardCopy.cardFooter and any
        // downstream canvas render (generateCardImage below) both honour it.
        const cardRegion = session.users?.region || '';
        const cardCopy = getCoachingCardCopy(cardLanguage, cardRegion);

        const teacherFirstName = session.users?.name || 'Teacher';

        // Reuse the commitment-card content already computed for the hero PNG.
        // If pre-computation failed (precomputedCommitment is null), do a fresh
        // generation here so the standalone card message still ships.
        let actionData = precomputedCommitment;
        if (!actionData) {
          const { data: priorSessions } = await supabase
            .from('coaching_sessions')
            .select('prioritized_action')
            .eq('user_id', session.user_id)
            .not('prioritized_action', 'is', null)
            .neq('id', coachingSessionId)
            .order('created_at', { ascending: false })
            .limit(1);
          const priorAction = priorSessions?.[0]?.prioritized_action || null;
          actionData = await generateCommitmentCard(
            enhancedAnalysis,
            session.conversation_state,
            cardLanguage,
            { teacherName: teacherFirstName, priorAction: await cardPriorAction(session.user_id, priorAction), target: nextStep.target, ...(loop ? { loop } : {}) }
          );
          logRuleCard(actionData);
        }

        // bd-v0toag.20: v10 test only (ab_v10_enabled), otherwise actionData comes back as it was.
        const { withThingToTry } = require('./thing-to-try-pick');
        actionData = await withThingToTry({
          userId: session.user_id,
          coachingSessionId,
          lpFidelity: (enhancedAnalysis && enhancedAnalysis.lp_fidelity) || (session.analysis_data && session.analysis_data.lp_fidelity) || null,
          actionData,
        });

        if (actionData) {
          // The "one thing to try next class" action already renders INSIDE the
          // hero feedback card (hero-report.template `tryNext` callout). We used
          // to ALSO ship it as a second, standalone commitment-card image here —
          // the same action twice, once in the report card and once as its own
          // message. The action belongs in the card ONLY, so that standalone
          // render + send is removed. We KEEP the commit-prompt buttons and the
          // prioritized_action DB write below — they drive the follow-up flow.

          // Response buttons follow regardless of which renderer ran.
          //
          // Meta bill cut NC5 (N1-13): once per session. A second run of this job
          // skips the send — and counts the completion as announced, because the
          // first run's prompt already said it (no standalone boundary line either).
          // bd-v0toag.124: skipped when the report went as the share template (window closed).
          completionAnnounced = await require('./report-commit-prompt').sendCommitPrompt({
            followUps, phone: from, coachingSessionId, cardCopy, track,
          });

          // Feedback-uptake loop: the record extends the card in place — the
          // target, the attempt and angle, the baseline for the NEXT verdict,
          // the lineage, and this lesson's verdict on the prior action.
          if (loop) {
            const { buildRecord } = require('./uptake-loop.service');
            actionData = buildRecord(loop.state, {
              prior: loop.prior, analysis: enhancedAnalysis, card: actionData,
              instrument: 'self', uptake: enhancedAnalysis.uptake, uptakeStatus: loop.status,
            });
          }

          await supabase
            .from('coaching_sessions')
            .update({ prioritized_action: actionData })
            .eq('id', coachingSessionId);

          logToFile('✅ Commitment card sent', {
            coachingSessionId,
            source: actionData._source,
            language: actionData.language,
          });
        } else {
          logToFile('⚠️ No commitment card generated (no Q3 + fallback returned null)', { coachingSessionId });
        }
      } catch (cardError) {
        logToFile('⚠️ Commitment card generation failed (non-critical)', {
          coachingSessionId,
          error: cardError.message,
        });
        // Don't fail the session — card is optional.
      }

      // bd-gzfdu9: the recommended clip, the LAST follow-up (lead 18:48Z: the engine's wait overlaps the voice
      // note, survey and commit prompt). Nothing unless VIDEO_RECO_ENABLED and the row is 'shown'; never throws.
      if (videoClipAfter) {
        await require('./video-reco/send').sendAfterReport({
          coachingSessionId, phone: from, language: outputLanguage, track, imageStrip: Boolean(videoStrip), row: videoReco,
        }).catch(() => null);
      }

      // Mark session as completed
      await this.completeSession(session, coachingSessionId);

      logToFile('✅ Report generation complete', { coachingSessionId });

      // bd-x3k1q (DC row 133): close the session OUT LOUD before the next
      // feature speaks. Everything below this point — the transcript-quiz offer,
      // the feature linker — belongs to a different feature, and without a
      // spoken boundary teachers and coaches read the quiz as step 6 of the
      // coaching session. In her language via the unified resolver. Never
      // fatal: a failed boundary line must not fail a completed session.
      // bd-fmr3s (DC row 137): only when the commit prompt did NOT already open
      // with the completion line — never two completion messages back-to-back.
      try {
        if (followUps && !completionAnnounced) {
          await WhatsAppService.sendMessage(from, getCoachingMessage('sessionComplete', outputLanguage));
        }
      } catch (error) {
        // Class N: degraded-but-recovered — the session IS complete, she just
        // did not get the line saying so. logWarn, not a bare info logToFile.
        logWarn('⚠️ Session-complete boundary line failed to send (non-fatal)', {
          coachingSessionId,
          error: error.message,
        });
      }

      // Transcript quiz: schedule the offer AFTER the survey's reply window.
      // Replaces the dead "Trigger 3" (it needed a lesson plan, a class and
      // parents' phone numbers, and its buttons were never routed).
      // Framework-independent — reads the transcript, never enhancedAnalysis.
      const skipFeatureLink = await this.scheduleTranscriptQuiz(session, coachingSessionId, from, outputLanguage);

      // Suggest next feature after coaching completion — unless a quiz offer
      // is on its way: one ask at a time, so the offer is the only ask.
      if (!skipFeatureLink) {
        try {
          const language = outputLanguage; // unified resolver
          await FeatureLinkerService.suggestNext(
            'coaching',
            session.user_id,
            from,
            language,
            { coachingSessionId }
          );
        } catch (error) {
          logToFile('⚠️ Error in feature linker after coaching', { error: error.message });
        }
      }
    } catch (error) {
      await this.handleReportError(coachingSessionId, error, payload?.from);
      throw error;
    }
  }

  /**
   * Enhance analysis with teacher reflections
   * @param {object} session - Session data
   * @returns {Promise<object>} Enhanced analysis
   * @private
   */
  static async enhanceAnalysisWithReflections(session) {
    logToFile('🔍 Starting reflection enhancement', {
      coachingSessionId: session.id,
      hasQuestions: !!session.conversation_state?.questions,
      questionCount: session.conversation_state?.questions?.length || 0,
      answeredQuestionCount: session.conversation_state?.questions?.filter(q => q.answer).length || 0
    });

    // This pass rewrites the whole analysis the report image, PDF and report page are built from, so
    // a Hindi-script word the model writes here is converted to Urdu script before it is stored or rendered.
    const { urduScriptOnly } = require('./urdu-script-only');
    const enhancedAnalysis = urduScriptOnly(await GPT5MiniService.enhanceAnalysisWithReflections(
      session.analysis_data,
      session.transcript_text,
      session.conversation_state,
      {
        duration: session.audio_duration_seconds
      },
      session.user_id,  // Pass userId to enable prior sessions check
      session.id        // Pass currentSessionId to exclude from prior check
    ), 'reflection_pass', { coachingSessionId: session.id });

    if (!enhancedAnalysis || typeof enhancedAnalysis !== 'object') {
      throw new Error('Reflection enhancement returned empty analysis payload');
    }

    // Validate that debrief_reflection was generated
    if (!enhancedAnalysis.debrief_reflection) {
      logToFile('⚠️  WARNING: Debrief reflection not generated', {
        coachingSessionId: session.id,
        enhancedAnalysisKeys: Object.keys(enhancedAnalysis),
        questionsAnswered: session.conversation_state?.questions?.filter(q => q.answer).length || 0,
        rawEnhancedAnalysisPreview: JSON.stringify(enhancedAnalysis).substring(0, 500)
      });
    } else {
      logToFile('✅ Debrief reflection generated successfully', {
        coachingSessionId: session.id,
        criteriaCount: Object.keys(enhancedAnalysis.debrief_reflection).length
      });
    }

    // Update database with enhanced analysis
    await supabase
      .from('coaching_sessions')
      .update({
        analysis_data: enhancedAnalysis
      })
      .eq('id', session.id);

    logToFile('Analysis enhanced and saved', { coachingSessionId: session.id });

    return enhancedAnalysis;
  }

  /**
   * Fetch and compress prior coaching feedback for the teacher
   * Implements context compression: 1-3 sessions verbatim, 4+ sessions summarized
   * @param {string} userId - User ID
   * @param {string} currentSessionId - Current session ID (to exclude)
   * @returns {Promise<object>} Prior feedback data with compression
   * @private
   */
  static async fetchAndCompressPriorFeedback(userId, currentSessionId) {
    try {
      logToFile('Fetching prior coaching sessions with compression', { userId, currentSessionId });

      const { data: priorSessions, error } = await supabase
        .from('coaching_sessions')
        .select('id, created_at, analysis_data')
        .eq('user_id', userId)
        .eq('status', 'completed')
        .neq('id', currentSessionId)
        .order('created_at', { ascending: false });

      if (error || !priorSessions || priorSessions.length === 0) {
        logToFile('No prior coaching sessions found', { userId });
        return {
          exists: false,
          summary: null,
          sessionCount: 0
        };
      }

      logToFile(`Found ${priorSessions.length} prior session(s)`, { userId });

      // If 1-3 sessions, include all verbatim with dates
      if (priorSessions.length <= 3) {
        const verbatimSessions = priorSessions.map(s => ({
          date: new Date(s.created_at).toLocaleDateString('en-US', {
            month: 'numeric',
            day: 'numeric',
            year: 'numeric'
          }),
          growth_areas: s.analysis_data?.growth_opportunities || [],
          recommendations: s.analysis_data?.recommendations || []
        }));

        logToFile('Using verbatim prior feedback (1-3 sessions)', {
          sessionCount: priorSessions.length
        });

        return {
          exists: true,
          summary: verbatimSessions,
          sessionCount: priorSessions.length,
          compressed: false
        };
      }

      // If 4+ sessions, summarize using GPT-4o-mini
      logToFile('Compressing prior feedback (4+ sessions)', {
        sessionCount: priorSessions.length
      });

      const compressedSummary = await GPT5MiniService.summarizePriorFeedback(priorSessions);

      return {
        exists: true,
        summary: compressedSummary,
        sessionCount: priorSessions.length,
        compressed: true
      };
    } catch (error) {
      logToFile('Error fetching prior sessions', { error: error.message });
      return {
        exists: false,
        summary: null,
        sessionCount: 0
      };
    }
  }

  /**
   * Legacy method - Fetch prior coaching session for the teacher (DEPRECATED)
   * Use fetchAndCompressPriorFeedback() instead
   * @deprecated
   * @param {string} userId - User ID
   * @param {string} currentSessionId - Current session ID (to exclude)
   * @returns {Promise<object|null>} Prior session data or null
   * @private
   */
  static async fetchPriorSession(userId, currentSessionId) {
    try {
      logToFile('⚠️  Using deprecated fetchPriorSession() - use fetchAndCompressPriorFeedback() instead', { userId });

      const { data: priorSession, error } = await supabase
        .from('coaching_sessions')
        .select('id, created_at, analysis_data')
        .eq('user_id', userId)
        .eq('status', 'completed')
        .neq('id', currentSessionId)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (error || !priorSession) {
        logToFile('No prior coaching session found', { userId });
        return null;
      }

      logToFile('Prior coaching session found', {
        priorSessionId: priorSession.id,
        priorSessionDate: priorSession.created_at
      });

      return priorSession;
    } catch (error) {
      logToFile('Error fetching prior session', { error: error.message });
      return null;
    }
  }

  /**
   * Extract growth areas from prior session analysis
   * @param {object} priorAnalysis - Prior session's analysis data
   * @returns {string} Formatted growth areas text
   * @private
   */
  static extractGrowthAreas(priorAnalysis) {
    const growthAreas = [];

    // Extract from growth_areas array if it exists
    if (priorAnalysis.growth_areas && Array.isArray(priorAnalysis.growth_areas)) {
      priorAnalysis.growth_areas.forEach(area => {
        if (area.area || area.description) {
          growthAreas.push(area.area || area.description);
        }
      });
    }

    // Extract from recommendations if growth_areas doesn't exist
    if (growthAreas.length === 0 && priorAnalysis.recommendations) {
      if (Array.isArray(priorAnalysis.recommendations)) {
        priorAnalysis.recommendations.forEach(rec => {
          if (rec.recommendation || rec.description) {
            growthAreas.push(rec.recommendation || rec.description);
          }
        });
      }
    }

    // Fallback to extracting from executive summary
    if (growthAreas.length === 0 && priorAnalysis.executive_summary) {
      return `Previous feedback: ${priorAnalysis.executive_summary}`;
    }

    return growthAreas.length > 0
      ? `Prior growth areas identified: ${growthAreas.join('; ')}`
      : 'No specific growth areas identified in prior session';
  }

  /**
   * Generate PDF report via the per-framework transformer + PDFReportService
   * @param {object} session - Session data
   * @param {string} teacherName - Teacher's full name
   * @param {object} enhancedAnalysis - Enhanced analysis data
   * @param {object} [precomputedCommitment] - the commitment card already generated
   * @param {object} [nextStep] - next-step.selectNextStep result (bd-v0toag.1.5); its target pins the horizon
   * @returns {Promise<Buffer>} PDF buffer
   * @private
   */
  static async generatePDFReport(session, teacherName, enhancedAnalysis, precomputedCommitment = null, loop = null, nextStep = null, videoStrip = null) {
    logToFile('Generating PDF report', { coachingSessionId: session.id });

    // Resolve framework and dispatch to correct transformer
    // Prefer framework from enhanced payload, then persisted analysis_data, then OECD fallback.
    const frameworkKey = enhancedAnalysis.framework || session.analysis_data?.framework || 'oecd';
    const transformer = getReportTransformer(frameworkKey);

    // Check if user has prior completed sessions (needed by OECD transformer)
    let hasPriorSessions = false;
    try {
      const { count, error: countError } = await supabase
        .from('coaching_sessions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', session.user_id)
        .eq('status', 'completed')
        .neq('id', session.id);
      if (!countError) hasPriorSessions = (count || 0) > 0;
    } catch (e) {
      logToFile('⚠️  Error checking prior sessions for report', { error: e.message });
    }

    // /For HOTS, enhanceAnalysisWithReflections reshapes analysis
    // into OECD-style goal keys (goal1_..., goal2_...) which destroys the HOTS
    // "areas" structure. Use the raw analysis_data (which has areas) for the
    // HOTS transformer, merging in subject/topic from enhanced analysis.
    let analysisForTransformer = enhancedAnalysis;
    if (frameworkKey === 'hots' && session.analysis_data?.areas && !enhancedAnalysis.areas) {
      analysisForTransformer = {
        ...session.analysis_data,
        subject: enhancedAnalysis.subject || session.analysis_data.subject,
        topic: enhancedAnalysis.topic || session.analysis_data.topic,
      };
      logToFile('HOTS: Using raw analysis_data (has areas) for transformer', {
        areaCount: Object.keys(session.analysis_data.areas).length
      });
    }

    logToFile('Report transformer dispatched', { frameworkKey, hasPriorSessions });
    const reportData = transformer(session, teacherName, analysisForTransformer, hasPriorSessions);

    // Attach the inputs the hero renderer needs so it can reach them off
    // reportData (the PDFKit / HTML renderers ignore these). Kept as
    // underscored fields to make the side-channel intent explicit.
    // bd-gfsja: her stored preference leads the chain; when it is unset the
    // resolver falls through to offered candidates and lands on the offer
    // default — never a hard 'en' floor, which (being offered) used to win
    // the chain for every teacher because the session join omitted the column.
    const { resolveReportLanguage } = require('./report-v2/report-language');
    const { resolveTarget } = require('./target-resolver');
    const language = resolveReportLanguage(
      { language: session?.users?.preferred_language }, analysisForTransformer, session
    );
    const commitmentAction = (precomputedCommitment && precomputedCommitment.action) || '';
    // bd-v0toag.57: C and D are sent a slim image (null for everyone else, and the report renders as today).
    const slim = await require('./slim-report').slimReportFor({
      userId: session.user_id,
      sessionId: session.id,
      lpFidelity: (enhancedAnalysis && enhancedAnalysis.lp_fidelity) || (session.analysis_data && session.analysis_data.lp_fidelity) || null,
      commitmentAction,
    });

    reportData._heroInput = {
      session,
      analysis: analysisForTransformer,
      opts: {
        teacherName,
        language,
        slim, // bd-v0toag.57: C/D slim image; null renders as today
        // Passed in from the caller: the pre-computed commitment-card action
        // (single source of next-step truth). Empty string → hero omits the
        // tryNext callout gracefully (template guards on truthiness).
        commitmentAction,
        // The ONE indicator this report is about — the same resolver the
        // commitment card used, on the same analysis, so the narrative's
        // horizon and the green box name the same thing. With the loop on,
        // the sticky loop target wins (the card and the record use it too).
        // bd-v0toag.1.5: the caller's selected step (the card got the same object) comes first.
        target: (nextStep && nextStep.target) || (loop && loop.state && loop.state.target) || resolveTarget(analysisForTransformer),
        // Feedback-uptake loop state ({ prior, status, state }) — the hero's
        // uptake block reads it; null when the loop is off.
        loop,
        ...(videoStrip ? { videoStrip } : {}), // bd-gzfdu9 §4.9: the clip strip; absent → the hero opts as today
      },
    };

    // The PDFKit fallback path needs the same signals so the "one thing to
    // try next" block renders in production too — not just via the sample
    // script. Same source of truth as the hero renderer above.
    reportData.language = language;
    reportData.commitmentAction = commitmentAction;

    // Generate report through the renderer registry. The hero renderer returns
    // { png, caption } (image+caption delivery via WhatsAppService); the PDFKit
    // and HTML renderers return a Buffer. The caller (generateReport) detects
    // the shape and dispatches to sendImage vs sendDocument accordingly.
    //
    // 2026-07-17: previously this method flattened the hero return
    // into a bare buffer named `pdfBuffer` and the caller sent it as
    // application/pdf — WhatsApp delivered a PDF that WAS actually PNG bytes,
    // so every PDF reader rejected it as corrupt. Fix: preserve the shape and
    // let the caller branch on it.
    const rendered = await PDFReportService.generateClassroomObservationReport(reportData);
    const isHeroImage = !Buffer.isBuffer(rendered) && rendered && rendered.png;

    // Update database with generation timestamp (same regardless of shape).
    await supabase
      .from('coaching_sessions')
      .update({
        report_generated_at: new Date().toISOString()
      })
      .eq('id', session.id);

    if (isHeroImage) {
      logToFile('Hero report generated (PNG)', {
        coachingSessionId: session.id,
        pngSizeKB: Math.round(rendered.png.length / 1024),
        hasCaption: !!rendered.caption,
      });
      // bd-fmf24g.10: keep the narrative this image was written from, for the app's report page.
      // Non-fatal and logged at warn inside; awaited so the row is written before delivery moves on.
      // bd-1r3k2h: the partial note the image carries goes with it, so a re-render (the app's report page,
      // hero-text) shows the same report.
      // Queue #472: the focused report's banner and "last asked" line go with it (only a TDE-focus report has them).
      const lockExtra = {
        ...(rendered.partialNote ? { partial_report_note: rendered.partialNote } : {}),
        ...(rendered.tdeReport ? { tde_report: rendered.tdeReport } : {}),
      };
      await persistReportNarrative(session.id, rendered.narrative,
        Object.keys(lockExtra).length ? { extra: lockExtra } : {});
      return rendered; // { png, caption, narrative, partialNote } — caller detects this shape
    }

    const pdfBuffer = rendered;
    logToFile('PDF report generated', {
      coachingSessionId: session.id,
      pdfSizeKB: Math.round(pdfBuffer.length / 1024)
    });

    return pdfBuffer;
  }

  /**
   * Transform enhanced analysis into report data format
   * @param {object} session - Session data
   * @param {string} teacherName - Teacher's full name
   * @param {object} enhancedAnalysis - Enhanced analysis data
   * @returns {Promise<object>} Report data
   * @private
   */
  static async transformAnalysisToReportData(session, teacherName, enhancedAnalysis) {
    // Extract observation details from analysis
    const observationDate = new Date(session.created_at).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });

    const goals = [];

    // GOAL 1: FORMATIVE ASSESSMENT AND FEEDBACK (22 marks total)
    if (enhancedAnalysis.goal1_formative_assessment) {
      const goal1Data = enhancedAnalysis.goal1_formative_assessment;
      goals.push({
        title: 'Goal 1: Formative Assessment and Feedback',
        score: enhancedAnalysis.scores?.goal1_total || 0,
        maxScore: 22,
        criteria: [
          {
            name: 'SMART Objectives',
            score: goal1Data.smart_objectives?.computed_marks || 0,
            max: goal1Data.smart_objectives?.max_marks || 4,
            evidence: goal1Data.smart_objectives?.evidence || 'No evidence provided',
            timestamp: goal1Data.smart_objectives?.timestamp || null
          },
          {
            name: "Teacher's Role",
            score: goal1Data.teachers_role?.computed_marks || 0,
            max: goal1Data.teachers_role?.max_marks || 4,
            evidence: goal1Data.teachers_role?.evidence || 'No evidence provided',
            timestamp: goal1Data.teachers_role?.timestamp || null
          },
          {
            name: 'Assessment',
            score: goal1Data.assessment?.computed_marks || 0,
            max: goal1Data.assessment?.max_marks || 9,
            evidence: goal1Data.assessment?.evidence || 'No evidence provided',
            timestamp: goal1Data.assessment?.timestamp || null
          }
        ]
      });
    }

    // GOAL 2: STUDENT ENGAGEMENT (22 marks total)
    if (enhancedAnalysis.goal2_student_engagement) {
      const goal2Data = enhancedAnalysis.goal2_student_engagement;
      goals.push({
        title: 'Goal 2: Student Engagement',
        score: enhancedAnalysis.scores?.goal2_total || 0,
        maxScore: 22,
        criteria: [
          {
            name: 'Cognitive Rigor',
            score: goal2Data.cognitive_rigor?.computed_marks || 0,
            max: goal2Data.cognitive_rigor?.max_marks || 9,
            evidence: goal2Data.cognitive_rigor?.evidence || 'No evidence provided',
            timestamp: goal2Data.cognitive_rigor?.timestamp || null
          },
          {
            name: 'Real World Connections',
            score: goal2Data.real_world_connections?.computed_marks || 0,
            max: goal2Data.real_world_connections?.max_marks || 4,
            evidence: goal2Data.real_world_connections?.evidence || 'No evidence provided',
            timestamp: goal2Data.real_world_connections?.timestamp || null
          },
          {
            name: 'Multimodality',
            score: goal2Data.multimodality?.computed_marks || 0,
            max: goal2Data.multimodality?.max_marks || 5,
            evidence: goal2Data.multimodality?.evidence || 'No evidence provided',
            timestamp: goal2Data.multimodality?.timestamp || null
          },
          {
            name: 'Addressing Misconceptions',
            score: goal2Data.misconceptions?.computed_marks || 0,
            max: goal2Data.misconceptions?.max_marks || 4,
            evidence: goal2Data.misconceptions?.evidence || 'No evidence provided',
            timestamp: goal2Data.misconceptions?.timestamp || null
          }
        ]
      });
    }

    // GOAL 3: QUALITY SUBJECT CONTENT (dynamic marks)
    if (enhancedAnalysis.goal3_quality_content) {
      const goal3Data = enhancedAnalysis.goal3_quality_content;
      const goal3Criteria = [
        {
          name: 'Prior Knowledge',
          score: goal3Data.prior_knowledge?.computed_marks || 0,
          max: goal3Data.prior_knowledge?.max_marks || 4,
          evidence: goal3Data.prior_knowledge?.evidence || 'No evidence provided',
          timestamp: goal3Data.prior_knowledge?.timestamp || null
        },
        {
          name: 'Prior Knowledge Activation',
          score: goal3Data.prior_knowledge_activation?.computed_marks || 0,
          max: goal3Data.prior_knowledge_activation?.max_marks || 4,
          evidence: goal3Data.prior_knowledge_activation?.evidence || 'No evidence provided',
          timestamp: goal3Data.prior_knowledge_activation?.timestamp || null
        },
        {
          name: 'Content Coverage',
          score: goal3Data.content_coverage_accuracy?.computed_marks || 0,
          max: goal3Data.content_coverage_accuracy?.max_marks || 11,
          evidence: goal3Data.content_coverage_accuracy?.evidence || 'No evidence provided',
          timestamp: goal3Data.content_coverage_accuracy?.timestamp || null
        },
        {
          name: 'Organization',
          score: goal3Data.content_organization?.computed_marks || 0,
          max: goal3Data.content_organization?.max_marks || 7,
          evidence: goal3Data.content_organization?.evidence || 'No evidence provided',
          timestamp: goal3Data.content_organization?.timestamp || null
        },
        {
          name: 'Verbal Questioning',
          score: goal3Data.verbal_questioning?.computed_marks || 0,
          max: goal3Data.verbal_questioning?.max_marks || 4,
          evidence: goal3Data.verbal_questioning?.evidence || 'No evidence provided',
          timestamp: goal3Data.verbal_questioning?.timestamp || null
        },
        {
          name: 'Coherence and Transitions',
          score: goal3Data.coherence_transitions?.computed_marks || 0,
          max: goal3Data.coherence_transitions?.max_marks || 4,
          evidence: goal3Data.coherence_transitions?.evidence || 'No evidence provided',
          timestamp: goal3Data.coherence_transitions?.timestamp || null
        }
      ];

      const goal3Max = goal3Criteria.reduce((sum, criterion) => sum + (criterion.max || 0), 0);

      goals.push({
        title: 'Goal 3: Quality Subject Content',
        score: enhancedAnalysis.scores?.goal3_total || 0,
        maxScore: goal3Max,
        criteria: goal3Criteria
      });
    }

    // GOAL 4: CLASSROOM INTERACTION (5 marks total)
    if (enhancedAnalysis.goal4_classroom_interaction) {
      const goal4Data = enhancedAnalysis.goal4_classroom_interaction;
      goals.push({
        title: 'Goal 4: Classroom Interaction',
        score: enhancedAnalysis.scores?.goal4_total || 0,
        maxScore: 5,
        criteria: [
          {
            name: 'Peer and Group Interactions',
            score: goal4Data.peer_group_interactions?.computed_marks || 0,
            max: goal4Data.peer_group_interactions?.max_marks || 5,
            evidence: goal4Data.peer_group_interactions?.evidence || 'No evidence provided',
            timestamp: goal4Data.peer_group_interactions?.timestamp || null
          }
        ]
      });
    }

    // GOAL 5: CLASSROOM MANAGEMENT (24 marks total)
    if (enhancedAnalysis.goal5_classroom_management) {
      const goal5Data = enhancedAnalysis.goal5_classroom_management;
      goals.push({
        title: 'Goal 5: Classroom Management',
        score: enhancedAnalysis.scores?.goal5_total || 0,
        maxScore: 24,
        criteria: [
          {
            name: 'Classroom Management',
            score: goal5Data.classroom_management?.computed_marks || 0,
            max: goal5Data.classroom_management?.max_marks || 9,
            evidence: goal5Data.classroom_management?.evidence || 'No evidence provided',
            timestamp: goal5Data.classroom_management?.timestamp || null
          },
          {
            name: 'Visibility',
            score: goal5Data.visibility_materials?.computed_marks || 0,
            max: goal5Data.visibility_materials?.max_marks || 3,
            evidence: goal5Data.visibility_materials?.evidence || 'No evidence provided',
            timestamp: goal5Data.visibility_materials?.timestamp || null
          },
          {
            name: 'Culture of Learning',
            score: goal5Data.classroom_culture?.computed_marks || 0,
            max: goal5Data.classroom_culture?.max_marks || 9,
            evidence: goal5Data.classroom_culture?.evidence || 'No evidence provided',
            timestamp: goal5Data.classroom_culture?.timestamp || null
          },
          {
            name: 'Materials and Resources',
            score: goal5Data.teaching_learning_materials?.computed_marks || 0,
            max: goal5Data.teaching_learning_materials?.max_marks || 3,
            evidence: goal5Data.teaching_learning_materials?.evidence || 'No evidence provided',
            timestamp: goal5Data.teaching_learning_materials?.timestamp || null
          }
        ]
      });
    }

    // PRIOR FEEDBACK (separate from 5 main goals, 5 marks total)
    // Check if user has prior completed sessions
    let hasPriorSessions = false;
    const { count, error: countError } = await supabase
      .from('coaching_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', session.user_id)
      .eq('status', 'completed')
      .neq('id', session.id);

    if (countError) {
      logToFile('⚠️  Error checking prior sessions', { error: countError, userId: session.user_id });
    }

    hasPriorSessions = (count || 0) > 0;

    // Extract incorporation_of_feedback from goal1 data
    let priorFeedback = null;
    if (enhancedAnalysis.goal1_formative_assessment?.incorporation_of_feedback) {
      const priorData = enhancedAnalysis.goal1_formative_assessment.incorporation_of_feedback;

      if (hasPriorSessions) {
        // Has prior sessions - normal scoring
        priorFeedback = {
          score: priorData.computed_marks || 0,
          maxScore: 5,
          evidence: priorData.evidence || '',
          timestamp: priorData.timestamp || 'N/A',
          isFirstObservation: false
        };
      } else {
        // First observation - exclude from scoring
        priorFeedback = {
          score: 0,
          maxScore: 0, // Indicates N/A
          evidence: "This is the teacher's first classroom observation with NIETE. This section will be populated once the first observation is completed.",
          timestamp: 'N/A',
          isFirstObservation: true
        };
      }
    }

    // DEBRIEF & REFLECTION SECTION (separate from 5 main goals, 15 marks total)
    let debriefReflection = null;
    if (enhancedAnalysis.debrief_reflection) {
      const debriefData = enhancedAnalysis.debrief_reflection;
      debriefReflection = {
        score: debriefData.total || 0,
        maxScore: debriefData.max_total || 15,
        criteria: [
          {
            name: 'Reflection Quality',
            score: debriefData.reflection_quality?.computed_marks || 0,
            max: debriefData.reflection_quality?.max_marks || 4,
            evidence: debriefData.reflection_quality?.evidence || 'Debrief conversation not yet completed',
            justification: debriefData.reflection_quality?.justification || ''
          },
          {
            name: 'Connecting to Specific Incidents',
            score: debriefData.connecting_to_incidents?.computed_marks || 0,
            max: debriefData.connecting_to_incidents?.max_marks || 4,
            evidence: debriefData.connecting_to_incidents?.evidence || 'Debrief conversation not yet completed',
            justification: debriefData.connecting_to_incidents?.justification || ''
          },
          {
            name: 'Uptake of Observer Feedback',
            score: debriefData.uptake_of_feedback?.computed_marks || 0,
            max: debriefData.uptake_of_feedback?.max_marks || 4,
            evidence: debriefData.uptake_of_feedback?.evidence || 'Debrief conversation not yet completed',
            justification: debriefData.uptake_of_feedback?.justification || ''
          },
          {
            name: 'Openness During Debrief',
            score: debriefData.openness_during_debrief?.computed_marks || 0,
            max: debriefData.openness_during_debrief?.max_marks || 3,
            evidence: debriefData.openness_during_debrief?.evidence || 'Debrief conversation not yet completed',
            justification: debriefData.openness_during_debrief?.justification || ''
          }
        ]
      };
    }

    const hasLessonPlanData = !!(session.lesson_plan_structured || enhancedAnalysis.has_lesson_plan);

    let fidelitySection = enhancedAnalysis.fidelity_analysis ? {
      score: enhancedAnalysis.fidelity_analysis.score || 0,
      maxScore: enhancedAnalysis.fidelity_analysis.max_score || 100,
      note: enhancedAnalysis.fidelity_analysis.note || 'Informational only',
      commentary: enhancedAnalysis.fidelity_analysis.overall_commentary || enhancedAnalysis.fidelity_analysis.note || '',
      evidence: enhancedAnalysis.fidelity_analysis.evidence || [],
      strengths: enhancedAnalysis.fidelity_analysis.strengths || [],
      gaps: enhancedAnalysis.fidelity_analysis.gaps || []
    } : null;

    if (hasLessonPlanData && !fidelitySection) {
      logToFile('⚠️ Fidelity analysis missing despite lesson plan', {
        coachingSessionId: session.id
      });
      fidelitySection = {
        score: 0,
        maxScore: 100,
        note: 'Lesson plan submitted, fidelity analysis unavailable',
        commentary: 'Lesson plan was provided but fidelity insights were not generated. Please rerun analysis after resolving extraction issues.',
        evidence: [],
        strengths: [],
        gaps: []
      };
    }

    const classroomScore = enhancedAnalysis.scores?.overall_marks || 0;
    const debriefScore = debriefReflection?.score || 0;
    const priorScore = priorFeedback && !priorFeedback.isFirstObservation ? priorFeedback.score : 0;
    const totalScore = classroomScore + debriefScore + priorScore;

    const classroomMax = hasLessonPlanData
      ? CLASSROOM_MARKS_WITH_LP
      : CLASSROOM_MARKS_BASE;
    const debriefMax = debriefReflection?.maxScore || 0;
    const priorMax = hasPriorSessions ? 5 : 0;
    const maxPossibleMarks = classroomMax + debriefMax + priorMax;

    this._applyLessonPlanEvidenceToCriteria(goals, session.lesson_plan_structured, teacherName);

    // Build partial report note if applicable
    let partialReportNote = null;
    if (session._isPartialReport && !session._suppressPartialBanner) {
      // The denominator is NUM_REFLECTIVE_QUESTIONS, not a literal 3.
      // The debrief was cut from three questions to one, so this note told a
      // teacher who had answered the only question she was ever going to be
      // asked that her report covered "1/3 reflective responses" and that
      // "full insights require completing all reflection questions".
      const progress = reflectionProgress(session._questionsAtCompletion);
      const questionsCompleted = progress.answered;
      if (session._isAutoCompleted) {
        partialReportNote = questionsCompleted > 0
          ? `Note: This report includes ${progress.label} reflective responses. The session was auto-completed after 12 hours of inactivity. Full insights require completing all reflection questions.`
          : `Note: This report is based on classroom audio analysis only. The reflective conversation was not completed (auto-completed after 12 hours of inactivity).`;
      } else if (session._isUserRequestedEarly) {
        partialReportNote = questionsCompleted > 0
          ? `Note: This report includes ${progress.label} reflective responses. You requested early completion. Full insights require completing all reflection questions.`
          : `Note: This report is based on classroom audio analysis only. The reflective conversation was skipped at your request.`;
      }

      logToFile('📝 Partial report note added', {
        coachingSessionId: session.id,
        questionsCompleted,
        isAutoCompleted: session._isAutoCompleted,
        isUserRequestedEarly: session._isUserRequestedEarly
      });
    }

    // Build report data structure matching our PDF template
    return {
      teacherName,
      observationDate,
      subject: session.lesson_plan_structured?.subject || enhancedAnalysis.subject || 'N/A',
      topic: session.lesson_plan_structured?.topic || enhancedAnalysis.topic || 'N/A',
      // Region-routed observer label (see region-config.js). ICT / NIETE
      // renders "Human Coach"; other regions fall back to the default.
      observerName: coachRoleLabelForRegion(session.users?.region),
      hasLessonPlan: hasLessonPlanData,
      totalScore,
      maxScore: maxPossibleMarks,
      priorFeedback,
      goals,
      debriefReflection,
      fidelitySection,
      feedback: enhancedAnalysis.executive_summary || enhancedAnalysis.summary || 'Analysis complete.',
      // Partial report metadata
      isPartialReport: session._isPartialReport || false,
      partialReportNote
    };
  }

  /**
   * Inject "From Lesson Plan / From Classroom" structure into targeted criteria
   * @private
   */
  static _applyLessonPlanEvidenceToCriteria(goals, lessonPlanStructured, teacherName) {
    if (!lessonPlanStructured || !Array.isArray(goals)) {
      return;
    }

    const snippets = this._buildLessonPlanSnippets(lessonPlanStructured, teacherName);

    const enhanceCriterion = (goalPredicate, criterionName, snippetKey) => {
      const snippet = snippets[snippetKey];
      if (!snippet) {
        return;
      }
      const goal = goals.find((g) => goalPredicate(g.title || ''));
      if (!goal || !Array.isArray(goal.criteria)) {
        return;
      }
      const criterion = goal.criteria.find((c) => c.name === criterionName);
      if (!criterion || !criterion.evidence) {
        return;
      }
      const timestampSuffix = criterion.timestamp
        ? ` (Timestamp: ${criterion.timestamp})`
        : '';
      const planLines = [];
      const baseLine = snippet.narrative
        ? `From Lesson Plan: ${snippet.narrative}`
        : 'From Lesson Plan:';
      planLines.push(baseLine.trim());
      if (snippet.quote) {
        planLines.push(`Quote: ${snippet.quote}`);
      }
      const classroomLine = `From Classroom: ${criterion.evidence}${timestampSuffix}`;
      criterion.evidence = `${planLines.join('\n')}\n${classroomLine}`;
    };

    const isGoal = {
      formative: (title = '') => title.toLowerCase().includes('formative assessment'),
      subject: (title = '') => title.toLowerCase().includes('quality subject content'),
      management: (title = '') => title.toLowerCase().includes('classroom management')
    };

    enhanceCriterion(isGoal.formative, 'SMART Objectives', 'smartObjectives');
    enhanceCriterion(isGoal.subject, 'Prior Knowledge', 'priorKnowledge');
    enhanceCriterion(isGoal.formative, 'Assessment', 'assessment');
    enhanceCriterion(isGoal.management, 'Materials and Resources', 'materials');
  }

  /**
   * Build natural-language snippets from structured lesson plan data
   * @private
   */
  static _buildLessonPlanSnippets(plan, teacherName) {
    const snippets = {};
    const teacherLabel = (teacherName || 'The teacher').trim();
    const teacherShort = teacherLabel.split(' ')[0] || teacherLabel;
    const formatExcerpt = (items = [], limit = 3) => {
      if (!Array.isArray(items) || !items.length) {
        return null;
      }
      const cleaned = items
        .map((item) => (typeof item === 'string' ? item.trim() : item))
        .filter(Boolean);
      if (!cleaned.length) {
        return null;
      }
      const selected = cleaned.slice(0, limit).map((value) => value.toString().trim());
      const remainder = cleaned.length - selected.length;
      return remainder > 0 ? `${selected.join('; ')} (+${remainder} more)` : selected.join('; ');
    };

    const buildListNarrative = (items = [], opts = {}) => {
      if (!Array.isArray(items) || !items.length) {
        return null;
      }
      const selected = items.slice(0, opts.limit || 2);
      if (!selected.length) {
        return null;
      }
      const summary = selected.join('; ');
      if (items.length > selected.length) {
        return `${summary} (+${items.length - selected.length} more)`;
      }
      return summary;
    };

    if (plan.objectives?.length) {
      const objectiveSummary = buildListNarrative(plan.objectives, { limit: 2 });
      snippets.smartObjectives = {
        narrative: objectiveSummary
          ? `${teacherShort} framed explicit outcomes such as ${objectiveSummary}, giving students a clear target for the lesson.`
          : `${teacherShort} framed explicit outcomes so students knew what success looked like before practice began.`,
        quote: formatExcerpt(plan.objectives, 2)
      };
    }

    if (plan.prior_knowledge?.length) {
      const priorSummary = buildListNarrative(plan.prior_knowledge, { limit: 3 });
      snippets.priorKnowledge = {
        narrative: priorSummary
          ? `${teacherShort} expected learners to already understand ${priorSummary}, so the lesson could build directly on that base.`
          : `${teacherShort} anticipated key prerequisite knowledge before introducing new material.`,
        quote: formatExcerpt(plan.prior_knowledge, 3)
      };
    }

    const assessmentPieces = [];
    if (plan.assessment_sequences?.length) {
      assessmentPieces.push(
        ...plan.assessment_sequences.map((sequence) => {
          const steps = sequence.steps?.length ? `Steps: ${sequence.steps.join(' › ')}` : '';
          return `${sequence.title || 'Assessment'}${steps ? ` (${steps})` : ''}`.trim();
        })
      );
    }
    if (plan.assessment_methods?.length) {
      assessmentPieces.push(...plan.assessment_methods);
    }
    if (plan.planned_questions?.length) {
      assessmentPieces.push(...plan.planned_questions.map((question) => question.question || '').filter(Boolean));
    }
    if (assessmentPieces.length) {
      snippets.assessment = {
        narrative: `${teacherShort} mapped formative checkpoints (group demonstrations, notebook work, and targeted oral questions) to gather evidence beyond whole-class recall.`,
        quote: formatExcerpt(assessmentPieces, 3)
      };
    }

    const materialEntries = [];
    if (plan.materials?.length) {
      materialEntries.push(...plan.materials);
    }
    if (plan.resources_detail?.length) {
      materialEntries.push(
        ...plan.resources_detail.map((resource) => {
          const reference = resource.reference ? ` (${resource.reference})` : '';
          return `${resource.name || 'Resource'}${reference}`;
        })
      );
    }
    if (plan.textbook_references?.length) {
      materialEntries.push(
        ...plan.textbook_references.map(
          (ref) => `${ref.title || 'Textbook'} p.${ref.page || '?'}${ref.usage ? ` – ${ref.usage}` : ''}`
        )
      );
    }
    if (plan.resource_pages?.length) {
      materialEntries.push(
        ...plan.resource_pages.map(
          (page) =>
            `${page.name || 'Resource'} (page ${page.page || '?'})${page.description ? ` – ${page.description}` : ''}`
        )
      );
    }
    if (materialEntries.length) {
      const materialSummary = buildListNarrative(materialEntries, { limit: 3 });
      snippets.materials = {
        narrative: materialSummary
          ? `${teacherShort} prepared resources such as ${materialSummary} so students could access the concept in multiple ways.`
          : `${teacherShort} stocked the required teaching materials in advance.`,
        quote: formatExcerpt(materialEntries, 3)
      };
    }

    return snippets;
  }

  /**
   * Send PDF report to user with formatted filename
   * @param {string} phoneNumber - User's phone number
   * @param {string} coachingSessionId - Coaching session UUID
   * @param {Buffer} pdfBuffer - PDF buffer from report generator
   * @param {string} teacherFirstName - Teacher's first name for filename
   * @param {string} observationDate - Observation date (ISO string)
   * @returns {Promise<void>}
   * @private
   */
  /**
   * Send the hero renderer's PNG output as a WhatsApp image with
   * caption. Companion to sendPDFReport() for the image-return renderer path.
   *
   * The hero renderer builds a single tall PNG (the visual report) plus a
   * short caption. WhatsApp's image API takes a media upload + a caption in
   * one message, which is the correct delivery for this shape — sending it
   * as a document with a `.pdf` filename produces a corrupted-file experience
   * (the original hero-report bug).
   *
   * @param {string} phoneNumber - Recipient phone (E.164, digits only)
   * @param {string} coachingSessionId - Coaching session UUID (for logging)
   * @param {Buffer} pngBuffer - PNG bytes from the hero renderer
   * @param {string} caption - Caption text (from the hero renderer)
   * @param {string} teacherFirstName - Teacher's first name (for temp filename)
   * @param {string} observationDate - Observation date (for temp filename)
   * @returns {Promise<void>}
   * @private
   */
  /**
   * bd-22gf7p — the clip button for the closed-window template (report-window-send `clip`), or null. `promised` when the
   * image's strip says "tap the button under this picture"; useFallbackImage() stores the hero's app-hint copy in R2 (the
   * plain template's header) and returns it (null when there is none). A strip that promised the button when no button can
   * go (the env changed under the render) swaps the image at once, through onSwap. Never throws.
   * @private
   */
  static async _clipForSend({ videoReco, videoStrip, reportResult, session, coachingSessionId, onSwap }) {
    try {
      const promised = !!videoStrip && videoStrip.where === 'button';
      const useFallbackImage = async () => {
        const png = reportResult && reportResult.fallbackPng;
        if (!Buffer.isBuffer(png)) return null;
        await uploadReportImage(png, session.user_id, coachingSessionId);
        return png;
      };
      const button = await require('./video-reco/clip-button').buttonFor({ row: videoReco, coachingSessionId });
      if (!button) {
        const png = promised ? await useFallbackImage().catch(() => null) : null;
        if (png) onSwap(png);
        else if (promised) {
          logToFile('❌ strip promised the clip button but none can go, and the app-hint image could not be stored', { coachingSessionId }, 'error');
        }
        return null;
      }
      return { ...button, promised, imageStrip: Boolean(videoStrip), useFallbackImage };
    } catch (err) {
      logToFile('⚠️ clip button skipped (non-fatal)', { coachingSessionId, error: err && err.message }, 'warn');
      return null;
    }
  }

  static async sendHeroImageReport(phoneNumber, coachingSessionId, pngBuffer, caption, teacherFirstName = 'Teacher', observationDate = null, { userId, clip, ...sendOpts } = {}) {
    // Meta bill cut NC5 (N1-13): once per session. Returns false (no throw) when
    // this run is a duplicate; a failed send gives the claim back below so the
    // retry can still deliver the report.
    const { claimPiece, releasePiece } = require('./report-piece-once');
    if (!(await claimPiece(coachingSessionId, 'hero_report'))) return false;
    // bd-v0toag.106 — outside her 24 h window a free-form image is refused (131047): send the share template.
    const { sendReportByTemplateIfWindowClosed } = require('./report-window-send');
    // bd-22gf7p: the clip button rides on the template; a refused button template puts the app-hint image in place
    // (R2 for the plain template, and this send's own image should it go free-form after all).
    const windowReq = { phone: phoneNumber, userId, sessionId: coachingSessionId };
    if (clip) {
      windowReq.clip = { ...clip, useFallbackImage: async () => {
        const png = typeof clip.useFallbackImage === 'function' ? await clip.useFallbackImage() : null;
        if (Buffer.isBuffer(png)) pngBuffer = png;
        return png;
      } };
    }
    if (await sendReportByTemplateIfWindowClosed(windowReq) === 'template') {
      return 'template';
    }
    let tempImagePath = null;
    try {
      // Ensure temp directory exists
      if (!fs.existsSync(TEMP_DIR)) {
        fs.mkdirSync(TEMP_DIR, { recursive: true });
      }

      // Write PNG buffer to temp file (WhatsAppService.sendImage takes a
      // file path — the file extension drives its Content-Type detection,
      // so .png is required to upload as image/png, not image/jpeg).
      tempImagePath = path.join(TEMP_DIR, `report_${coachingSessionId}_${Date.now()}.png`);
      fs.writeFileSync(tempImagePath, pngBuffer);

      logToFile('Hero image saved to temp file, sending to user', {
        coachingSessionId,
        pngSize: pngBuffer.length,
        captionLength: caption ? caption.length : 0,
        teacherFirstName,
        observationDate,
      });

      // sendImage handles the Meta media upload + the messages send.
      const ok = await WhatsAppService.sendImage(phoneNumber, tempImagePath, caption, sendOpts);
      if (!ok) {
        // sendImage returns false on failure and swallows the error internally;
        // treat that as a hard failure here — report delivery IS critical.
        throw new Error('WhatsAppService.sendImage returned false');
      }

      logToFile('✅ Hero image report sent', { coachingSessionId, phoneNumber });
      return true;
    } catch (error) {
      logToFile('❌ Failed to send hero image report', {
        coachingSessionId,
        error: error.message,
      });
      await releasePiece(coachingSessionId, 'hero_report');
      throw error;
    } finally {
      // Clean up temp file even on error
      if (tempImagePath && fs.existsSync(tempImagePath)) {
        try { fs.unlinkSync(tempImagePath); } catch (_) { /* best effort */ }
      }
    }
  }

  /**
   * Meta bill cut — the lines that ride on the report image's caption instead of
   * going out as their own billed texts, in caption order.
   *   autoComplete  (NC5 / N2-U02) — the 12-hour auto-complete notice, now one line
   *   step5         (NC2 / N2-C03) — "Step 5/5: Creating your personalized voice
   *                  debrief…", only when a voice note follows (not on a retry)
   * @returns {Array<{ key: string, text: string }>}
   */
  static _heroCaptionLines(session, { isAutoCompleted, isRetry, language }) {
    const lines = [];
    if (isAutoCompleted) {
      const answered = reflectionProgress(session && session._questionsAtCompletion).answered;
      // bd-bmc9a0.2 (ICT IAB row 32): her teacher-app lesson, sent after 24 hours with no reflection — ICT's line.
      const iabNotReflected = answered === 0
        && !!session && !!session.conversation_state && session.conversation_state.auto_completed_via === 'iab_24h';
      lines.push({
        key: 'autoComplete',
        text: getCoachingMessage(iabNotReflected ? 'reportCaption_notReflected'
          : answered > 0 ? 'reportCaption_autoCompletedWithReflections'
            : 'reportCaption_autoCompletedAudioOnly', language),
      });
    }
    // bd-s7c31y: no Step 5/5 line for her own portal recording — the portal shows the progress.
    const portalTeacher = require('./portal-coaching.service').isPortalTeacherSession(session);
    if (!isRetry && !portalTeacher) lines.push({ key: 'step5', text: getCoachingMessage('step5_voiceDebrief', language) });
    return lines;
  }

  /**
   * Append lines to the report caption while the whole caption stays within
   * WhatsApp's 1,024 CODE POINT caption cap. A line that does not fit is returned
   * in `overflow`, and its caller sends it as its own text — today's behaviour.
   * @returns {{ caption: string, fitted: Array, overflow: Array }}
   */
  static _composeHeroCaption(base, lines, cap = 1024) {
    let caption = base || '';
    const fitted = [];
    const overflow = [];
    for (const line of lines) {
      const next = caption ? `${caption}\n${line.text}` : line.text;
      if ([...next].length <= cap) {
        caption = next;
        fitted.push(line);
      } else {
        overflow.push(line);
      }
    }
    return { caption, fitted, overflow };
  }

  static async sendPDFReport(phoneNumber, coachingSessionId, pdfBuffer, teacherFirstName = 'Teacher', observationDate = null, languageCode = 'en') {
    try {
      await WhatsAppService.sendMessage(phoneNumber, getCoachingMessage('reportReady', languageCode));

      const tempPdfPath = path.join(TEMP_DIR, `report_${coachingSessionId}_${Date.now()}.pdf`);

      // Ensure temp directory exists
      if (!fs.existsSync(TEMP_DIR)) {
        fs.mkdirSync(TEMP_DIR, { recursive: true });
      }

      // Write PDF buffer to temp file
      fs.writeFileSync(tempPdfPath, pdfBuffer);

      // Format filename: "Classroom Observation_FirstName_DDMMYYYY.pdf"
      const dateObj = observationDate ? new Date(observationDate) : new Date();
      const day = String(dateObj.getDate()).padStart(2, '0');
      const month = String(dateObj.getMonth() + 1).padStart(2, '0');
      const year = dateObj.getFullYear();
      const formattedDate = `${day}${month}${year}`;
      const filename = `Classroom Observation_${teacherFirstName}_${formattedDate}.pdf`;

      logToFile('PDF saved to temp file, sending to user', {
        coachingSessionId,
        pdfSize: pdfBuffer.length,
        filename
      });

      // Send document with formatted filename
      await WhatsAppService.sendDocument(phoneNumber, tempPdfPath, filename);

      // Clean up temp file
      if (fs.existsSync(tempPdfPath)) {
        fs.unlinkSync(tempPdfPath);
      }

      logToFile('PDF report sent', { coachingSessionId });
    } catch (error) {
      logToFile('Warning: Failed to send PDF', {
        coachingSessionId,
        error: error.message
      });
      throw error; // PDF delivery is critical, fail if it doesn't work
    }
  }

  /**
   * Generate and send voice debrief (non-critical, won't fail main process)
   * @param {object} session - Session data
   * @param {string} phoneNumber - User's phone number
   * @param {string} coachingSessionId - Coaching session UUID
   * @param {object} enhancedAnalysis - Enhanced analysis data
   * @returns {Promise<void>}
   * @private
   */
  static async generateAndSendVoiceDebrief(session, phoneNumber, coachingSessionId, enhancedAnalysis, opts = {}) {
    // Meta bill cut NC5 (N1-13): one voice debrief per session — a second run of
    // the report job sends neither the Step 5/5 line nor a second voice note.
    // Claimed up front (the generation is ~40 s of LLM + TTS); not released on a
    // failure, because the failure branch below still tells them (fallback text).
    const { claimPiece } = require('./report-piece-once');
    if (!(await claimPiece(coachingSessionId, 'voice_debrief'))) return;
    try {
      const lang = _languageFromSession(session);
      // Meta bill cut NC2 (N2-C03): when the report image's caption already
      // carried "Step 5/5: Creating your personalized voice debrief…", the
      // separate text would repeat it seconds later.
      // bd-s7c31y: nor for her own portal recording — the voice note itself still goes.
      if (!opts.stepAnnounced && !require('./portal-coaching.service').isPortalTeacherSession(session)) {
        await WhatsAppService.sendMessage(phoneNumber, getCoachingMessage('step5_voiceDebrief', lang));
      }

      const outputLanguage = await CoachingHelpersService.determineOutputLanguage(
        session.user_id,
        session.session_id,
        session.transcript_language
      );

      const voice = _projectAnalysisForVoice(enhancedAnalysis);
      const fidelity = _voiceFidelity(enhancedAnalysis, voice.notAssessed);

      // Queue #444 (bd-edo026): a teacher on the skill focus hears a voice note about that skill only, the focused report's
      // content. Null for everyone else (and on any lookup failure): the live voice note below, untouched.
      const voiceScript = (await require('./report-v2/focus-report/voice').focusVoiceScript({
        userId: session.user_id, coachingSessionId, analysis: enhancedAnalysis, transcript: session.transcript_text, language: outputLanguage,
      })) || await GPT5MiniService.summarizeForVoiceDebrief(
        {
          analysis: voice.analysis,
          conversation: session.conversation_state,
          // Nothing was measured against a plan, so as far as this script is
          // concerned there is no plan to talk about following.
          hasLessonPlan: voice.notAssessed ? false : !!enhancedAnalysis.has_lesson_plan,
          fidelityScore: fidelity.pct,
          fidelityBand: fidelity.band,
          lessonMismatch: fidelity.lessonMismatch,
          sectionBNotAssessed: voice.notAssessed
        },
        outputLanguage,
        // bd-r2uzg1.18.10: the script's examples must come from her own recording, and are checked against it.
        { transcript: session.transcript_text }
      );

      logToFile('Voice debrief script generated', {
        coachingSessionId,
        language: outputLanguage,
        scriptLength: voiceScript.length
      });

      // Validate script
      if (!voiceScript || voiceScript.trim().length === 0) {
        throw new Error('Voice debrief script generation returned empty content');
      }

      // Generate audio from script
      const spoken = await tts.synthesize({
        text: voiceScript,
        language: outputLanguage,
        useCase: 'coaching',
        site: 'report_voicenote',
      });

      // Upload voice debrief to R2
      const voiceUrl = await uploadVoiceDebrief(
        spoken.audio,
        session.user_id,
        coachingSessionId,
        outputLanguage
      );

      logToFile('Voice debrief uploaded', { coachingSessionId, voiceUrl });

      // Update database
      await supabase
        .from('coaching_sessions')
        .update({
          voice_debrief_url: voiceUrl,
          voice_debrief_language: outputLanguage,
          // The audio's own length. `bytes / 16000` assumed 128 kbps; voice notes
          // are 64 kbps Ogg Opus, so it recorded about half the real duration.
          voice_debrief_duration_seconds: Math.round(spoken.durationSec)
        })
        .eq('id', coachingSessionId);

      // Record what she was actually TOLD. Only the audio URL was kept, so a
      // question like "did the voice note quote the wrong figure?" could be
      // answered for a handful of hand-transcribed debriefs and for nothing else —
      // the last finding could prove only that the wrong number was supplied to
      // the model, never that it was spoken aloud. A JSONB key, so no migration.
      // Re-read at write time and merge, because this is a whole-blob write and
      // the worker may have merged its own keys in since the analysis was built.
      try {
        const { data: fresh } = await supabase.from('coaching_sessions')
          .select('analysis_data').eq('id', coachingSessionId).single();
        const merged = { ...(fresh && fresh.analysis_data) || {}, voice_debrief_script: voiceScript };
        await supabase.from('coaching_sessions')
          .update({ analysis_data: merged })
          .eq('id', coachingSessionId);
      } catch (scriptErr) {
        // Non-fatal: the teacher already has her voice note. Losing the record
        // costs us the next investigation, not her debrief.
        logToFile('voice debrief script not recorded (non-fatal)', {
          coachingSessionId, error: scriptErr.message,
        });
      }

      // Send voice debrief.
      //
      // bd-sk206 (feedback row 132) — NO caption precedes the audio. There used
      // to be one (`voiceSummaryReady`), and in Urdu it restated the Step 5/5
      // announcement above almost word for word: both read "a summary has been /
      // is being prepared for you in audio", differing only in verb aspect
      // (تیار کیا گیا ہے vs تیار کیا جا رہا ہے) at the END of the sentence. The
      // reporter read them as one message sent twice. English hid it — there the
      // step label and "Creating…" vs "Here's…" carry the distinction up front.
      //
      // The ANNOUNCEMENT is the half that stays: production sits a median 39.7s
      // between the two (586 sessions, 18 Sep 2026; p95 55s, max 242s), so
      // dropping it instead would leave the teacher waiting in silence. The audio
      // arriving after it needs no caption.
      const voiceSent = await WhatsAppService.sendAudioFromUrl(phoneNumber, voiceUrl, opts.track ? opts.track.opts('voice') : undefined);
      if (opts.track) await opts.track.record('voice', voiceSent !== false);

      logToFile('✅ Voice debrief sent successfully', { coachingSessionId });
    } catch (voiceError) {
      logToFile('⚠️  Voice debrief generation failed, but PDF was already sent', {
        coachingSessionId,
        error: voiceError.message
      });
      await WhatsAppService.sendMessage(phoneNumber, getCoachingMessage('voiceSummaryFallback', _languageFromSession(session)));
    }
  }

  /**
   * Complete session and record metrics
   * @param {object} session - Session data
   * @param {string} coachingSessionId - Coaching session UUID
   * @returns {Promise<void>}
   * @private
   */
  static async completeSession(session, coachingSessionId) {
    // Mark session as completed
    await CoachingSessionService.markAsCompleted(coachingSessionId, {
      completed_at: new Date().toISOString()
    });

    // Calculate total cost
    const totalCost = CoachingHelpersService.calculateTotalCost(
      session.transcription_cost || 0,
      session.analysis_cost || 0,
      0, // report cost
      0  // voice cost
    );

    await supabase
      .from('coaching_sessions')
      .update({ total_cost: totalCost })
      .eq('id', coachingSessionId);

    // Record quality metrics
    const updatedSession = await CoachingSessionService.getSession(coachingSessionId);
    await CoachingHelpersService.recordQualityMetrics(updatedSession);

    // The "was this useful?" survey is no longer scheduled here — generateReport sends it
    // straight after the voice debrief (DC feedback, 2026-09-23). Scheduling it here as well
    // would send it twice.
  }

  /**
   * Handle report generation error
   * @param {string} coachingSessionId - Coaching session UUID
   * @param {Error} error - Error object
   * @param {string} phoneNumber - User's phone number (optional)
   * @returns {Promise<void>}
   */
  static async handleReportError(coachingSessionId, error, phoneNumber) {
    try {
      logToFile('❌ Error in generateReport', {
        error: error.message,
        stack: error.stack,
        coachingSessionId
      });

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
      await CoachingSessionService.markAsFailed(coachingSessionId, 'report_generation', error.message);

      // Notify user (bilingual)
      if (from) {
        const errorMessage = "معذرت، آپ کی رپورٹ بناتے وقت خرابی آ گئی۔ براہ کرم دوبارہ کوشش کریں۔\n\nSorry, there was an error generating your report. Please try again.";
        await WhatsAppService.sendMessage(from, errorMessage);
      }
    } catch (handlerError) {
      logToFile('❌ Error in handleReportError', {
        error: handlerError.message,
        coachingSessionId
      });
    }
  }

  /**
   * Transcript quiz: hand the finished self-coaching session to the offer
   * service, which decides (flag, once-per-teacher, transcript length) and
   * enqueues the delayed offer. Returns true when an offer WILL go out, so
   * the caller suppresses the feature-link ask — one ask at a time.
   *
   * Never throws into the report: a quiz offer is not worth failing a
   * session over.
   *
   * @param {object} session           coaching_sessions row (with users join)
   * @param {string} coachingSessionId
   * @param {string} from              teacher phone
   * @param {string} outputLanguage    the report's language
   * @returns {Promise<boolean>}
   */
  static async scheduleTranscriptQuiz(session, coachingSessionId, from, outputLanguage) {
    try {
      const TranscriptQuizOffer = require('../quiz/transcript-quiz-offer.service');
      const scheduled = await TranscriptQuizOffer.scheduleOffer({
        coachingSessionId,
        userId: session.user_id,
        phone: from || session?.users?.phone_number,
        language: outputLanguage,
        transcriptChars: String(session.transcript_text || '').length,
        source: 'self',
      });
      return Boolean(scheduled);
    } catch (error) {
      logToFile('⚠️ transcript quiz: offer scheduling failed (non-fatal)', {
        coachingSessionId, error: error.message,
      });
      return false;
    }
  }
}

// Exposed so the step-message language resolver can be driven directly by a
// test instead of through a whole report render. Not part of the public surface.
ReportGeneratorService._languageFromSession = _languageFromSession;
// Same reason: the voice projection is tested directly (bd-b3pop telemetry strip).
ReportGeneratorService._projectAnalysisForVoice = _projectAnalysisForVoice;

module.exports = ReportGeneratorService;
