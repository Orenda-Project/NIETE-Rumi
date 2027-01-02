/**
 * Transcription Processor Service
 * Handles audio transcription workflow for classroom observations
 *
 * Responsibilities:
 * - Download audio from WhatsApp
 * - Upload audio to R2 storage
 * - Transcribe with Soniox (speaker diarization)
 * - Send progress updates to user
 * - Handle transcription errors with notifications
 *
 * Extracted from coaching.service.js as part of Phase 2 refactoring
 */

const fs = require('fs');
const path = require('path');
const supabase = require('../../config/supabase');
const { logToFile, logWarn } = require('../../utils/logger');
const AudioService = require('../audio.service');
const WhatsAppService = require('../whatsapp.service');
const CoachingSessionService = require('./coaching-session.service');
const { uploadClassroomAudio } = require('../../storage/r2');
const { TEMP_DIR, LISTENING_ANIMATION_MEDIA_ID } = require('../../utils/constants');
const { getUserLanguage, setUserLanguage } = require('../../utils/language-cache');
const { analyzeLanguage } = require('../../utils/language-detector');
const { getCoachingMessage } = require('../../config/coaching-messages');
const ThingToTry = require('./thing-to-try');
const { clampLanguage } = require('../../config/ux-strings');
const { offerDefaultLanguage } = require('../../config/languages');
const { buildDiarizationFromTokens, detectSilences, assembleDiarizedTranscription } = require('./diarization-from-tokens');

class TranscriptionProcessorService {
  /**
   * bd-78i2k — fetch the recording's bytes, whatever transport delivered it.
   *
   * WhatsApp has always been the only source: a Graph media id, downloaded
   * through WhatsAppService. A PORTAL upload has no media id — the browser PUTs
   * the file straight into R2 and the start endpoint records the resulting URL
   * on `coaching_sessions.audio_url` before queueing this job.
   *
   * `audio_url` is an unambiguous signal rather than an overload: on a WhatsApp
   * session it is written only AFTER transcription (see the updateData block
   * below), so at fetch time it is always empty. Populated → already in R2.
   *
   * The WhatsApp branch is byte-for-byte what it was, including the error text.
   *
   * @param {object} session coaching_sessions row
   * @param {object} payload SQS job payload
   * @returns {Promise<Buffer>} the audio bytes
   */
  static async fetchAudioForSession(session, payload = {}) {
    const r2Url = session && session.audio_url;
    if (r2Url) {
      const { downloadFromR2, extractKeyFromUrl } = require('../../storage/r2');
      return await downloadFromR2(extractKeyFromUrl(r2Url));
    }

    // Download audio from WhatsApp
    const audioId = payload.audioId;
    if (!audioId) {
      throw new Error('Audio ID not found in payload');
    }

    return await WhatsAppService.downloadMedia(audioId);
  }

  /**
   * Process transcription job (called by background worker)
   * @param {string} coachingSessionId - Coaching session UUID
   * @param {object} payload - Job payload with metadata
   * @returns {Promise<void>}
   */
  static async processTranscription(coachingSessionId, payload) {
    let tempAudioPath = path.join(TEMP_DIR, `classroom_${coachingSessionId}_${Date.now()}.ogg`);
    // bd-8sr958: what the catch needs to report a damaged recording (the bytes the transcribers refused).
    const damageContext = { audioData: null };

    try {
      // Ensure temp directory exists
      if (!fs.existsSync(TEMP_DIR)) {
        fs.mkdirSync(TEMP_DIR, { recursive: true });
      }

      logToFile('🔄 Starting transcription processing', { coachingSessionId });

      // Get session data
      const { data: session, error: sessionError } = await supabase
        .from('coaching_sessions')
        // `preferred_language` is here so the Step 1/5 message below can be sent
        // in her language (bd-jbjrx). PostgREST embeds only what the select
        // names, so dropping it silently reverts that fix to English.
        .select('*, users!inner(phone_number, name, preferred_language)')
        .eq('id', coachingSessionId)
        .single();

      if (sessionError || !session) {
        throw new Error('Coaching session not found');
      }

      const from = payload.from || session.users.phone_number;

      // Update status
      await CoachingSessionService.updateStatus(coachingSessionId, 'transcribing', {
        transcription_started_at: new Date().toISOString()
      });

      // bd-fgj73x.7 — a teacher's PORTAL upload under 15 minutes gets no flow and no report: measured here,
      // BEFORE the Step 1/5 message, the transcription and the analysis (portal-short-recording.js). Only that
      // row is downloaded early; a WhatsApp recording and a coach's observation never enter this branch.
      const ShortGate = require('./portal-short-recording');
      let audioData = null;
      let repairRan = false;
      if (ShortGate.isPortalDc(session)) {
        audioData = await this.fetchAudioForSession(session, payload);
        // bd-8sr958: a damaged recording is rebuilt BEFORE the gate (which lets a file through when its duration probe
        // fails) and before the duplicate check; a hopeless one throws DamagedAudioError (one message, one alert).
        damageContext.audioData = audioData;
        const step = await require('./recording-repair/damaged-audio').repairBeforeTranscription({
          session, coachingSessionId, audioData, payload,
        });
        audioData = step.audioData;
        if (step.repaired) tempAudioPath = tempAudioPath.replace(/\.ogg$/, '.m4a');
        repairRan = true;
        const gate = await ShortGate.refuseShortPortalRecording({ session, coachingSessionId, from, audioData });
        if (gate.refused) return;
      }

      // Send progress update with listening animation.
      //
      // bd-jbjrx — this call used to pass no language, so the parameter default
      // ('en') addressed every teacher in English while steps 3/4/5 resolved
      // hers. One session, two languages. Same shape as
      // report-generator's `_languageFromSession`: her stored preference,
      // floored to what the deployment offers FIRST. We hold her row here, so
      // "nothing can be determined" is not the situation and the emergency
      // 'en' floor would be the wrong one.
      //
      // Meta bill cut, two reasons not to send it:
      //   NO1 (N2-O01) a leader observation. The line is written for a teacher about
      //       her own lesson, in the language of `session.users` — the OBSERVED
      //       teacher on a bound observation — yet it goes to the COACH, who has just
      //       been told the recording arrived and the form follows in 2–5 minutes, and
      //       whose next message is the photo question.
      //   NC1 (N2-C01 / N2-C18) `step1Announced` means the wait was already said — in
      //       the confirm prompt (and a ⏳ reaction landed on their Yes tap), or in the
      //       sweeper's localised "started analysing" notice — so the billed Step 1/5
      //       text would repeat it. Only those two callers set it; every retry without
      //       it is unchanged.
      // bd-5rz1v.6.9 — a coach's PORTAL observation is followed in the portal; the
      // explicit skip (rather than the leader-observation rule below) is what
      // staging and production carry, where that rule does not exist yet.
      if (require('./portal-coaching.service').isPortalObservation(session)) {
        logToFile('🔕 Step 1/5 not sent — a portal observation (the portal shows its progress)', { coachingSessionId });
      } else if (require('./portal-coaching.service').isPortalTeacherSession(session)) {
        // bd-s7c31y: her own portal recording — the portal shows the progress.
        logToFile('🔕 Step 1/5 not sent — a portal recording (the portal shows its progress)', { coachingSessionId });
      } else if (session.observation_type === 'leader_observation') {
        logToFile('🔕 Step 1/5 not sent — a leader observation (the coach was told the wait on capture)', { coachingSessionId });
      } else if (!payload.step1Announced) {
        await this.sendProgressUpdate(
          from,
          1,
          clampLanguage(session.users.preferred_language || offerDefaultLanguage())
        );
      } else {
        logToFile('🔕 Step 1/5 not re-sent — the wait was already announced', { coachingSessionId });
      }

      // bd-78i2k: the bytes may come from WhatsApp (a media id) or from R2 (a
      // portal upload). Everything below this line is identical either way.
      if (!audioData) audioData = await this.fetchAudioForSession(session, payload);
      if (!repairRan) {
        damageContext.audioData = audioData;
        const step = await require('./recording-repair/damaged-audio').repairBeforeTranscription({
          session, coachingSessionId, audioData, payload,
        });
        audioData = step.audioData;
        // repaired bytes are an m4a: name (and so upload) them as one
        if (step.repaired) tempAudioPath = tempAudioPath.replace(/\.ogg$/, '.m4a');
      }
      damageContext.audioData = audioData;
      fs.writeFileSync(tempAudioPath, audioData);

      logToFile('Audio downloaded', {
        coachingSessionId,
        fileSize: audioData.length,
        source: session.audio_url ? 'r2' : 'whatsapp'
      });

      // bd-7beiz — the same recording must score the same. The rubric pass runs
      // at temperature 1 with no seed, so re-submitting identical audio bought a
      // second, different opinion on one lesson: 1,515 duplicate groups / 3,515
      // DC sessions on production between 17 Aug and 20 Sep, mean overall spread
      // 5.9 points. Short-circuit BEFORE the R2 upload and the transcription, so
      // a duplicate costs neither ASR nor LLM.
      //
      // DC only. A leader observation drives a separate debrief state machine
      // and is never deduped — the lookup filters `observation_type IS NULL` and
      // this guard keeps the coach path out of the branch entirely.
      const {
        computeAudioHash, findRecentDuplicateSession, resolveDuplicateSubmission,
      } = require('./audio-hash-cache');
      // Stamped on EVERY session below, not only the deduped ones — a hash that
      // is only written on a hit can never produce one.
      const audioHash = computeAudioHash(audioData);

      if (!session.observation_type) {
        // Fail OPEN. Dedupe is an optimisation on top of a working pipeline: if
        // the lookup throws (column not yet migrated in this environment, a
        // PostgREST shape we did not expect), the teacher must still get her
        // lesson analysed. The cost of a miss is one duplicate analysis; the
        // cost of a throw here would be a lost session.
        let handled = false;
        try {
          // bd-c5reix: her own portal recording is followed in the app — nothing about it goes to WhatsApp.
          const quiet = require('./portal-coaching.service').isPortalTeacherSession(session);
          const dcDeps = TranscriptionProcessorService.dcDuplicateDeps(session, from);

          const duplicate = await findRecentDuplicateSession(supabase, {
            userId: session.user_id,
            audioHash,
            excludeSessionId: coachingSessionId,
          });

          if (duplicate) {
            handled = await resolveDuplicateSubmission(
              {
                coachingSessionId, from, userId: session.user_id, audioHash, duplicate, quiet,
              },
              dcDeps,
            );
          } else {
            // bd-r2uzg1.18.15 — an EARLIER copy of the same bytes still in flight (at the photo / lesson-plan step,
            // analysing, waiting for her reflection; recent, not failed): this copy is closed as its duplicate and she
            // is told once that the earlier one is being checked. Before the upload and the transcription.
            handled = await require('./audio-hash-cache').yieldToEarlierCopy(
              { id: coachingSessionId, user_id: session.user_id, created_at: session.created_at },
              { ...dcDeps, audioHash, quiet },
            );
          }
        } catch (dedupeErr) {
          // Class N — degraded, not terminal, but the monitor must still see it:
          // a dedupe that silently stops working costs money and reopens the bug.
          logWarn('⚠️ audio dedupe check failed — analysing normally (non-fatal)', {
            coachingSessionId, error: dedupeErr && dedupeErr.message,
          });
        }

        if (handled) {
          if (fs.existsSync(tempAudioPath)) fs.unlinkSync(tempAudioPath);
          return;
        }
      } else if (session.observation_type === 'leader_observation') {
        // bd-erpvf (HITL row 185) — a coach's recording is analysed ONCE. Same
        // bytes already analysed for this coach → close this observation and ask
        // for a new recording. Fails OPEN exactly like the DC branch above.
        let refused = false;
        try {
          const { findPriorLeaderObservation, refuseDuplicateObservation } = require('./audio-hash-cache');
          // bd-r98hph: a test account (app_settings.skip_recording_duplicate_check) may send the same recording again.
          const skip = await require('./duplicate-check-switch').skipsCheck(session.observer_user_id);
          if (skip) logToFile('🧪 observe: duplicate check skipped for this test account', { coachingSessionId });
          const prior = skip ? null : await findPriorLeaderObservation(supabase, {
            observerUserId: session.observer_user_id,
            audioHash,
            excludeSessionId: coachingSessionId,
          });
          if (prior) {
            refused = await refuseDuplicateObservation(
              { coachingSessionId, from, observerUserId: session.observer_user_id, audioHash, prior },
              TranscriptionProcessorService.observeRefusalDeps(session, coachingSessionId),
            );
          }
        } catch (dedupeErr) {
          logWarn('⚠️ observe audio dedupe check failed — analysing normally (non-fatal)', {
            coachingSessionId, error: dedupeErr && dedupeErr.message,
          });
        }

        if (refused) {
          if (fs.existsSync(tempAudioPath)) fs.unlinkSync(tempAudioPath);
          return;
        }
      }

      // Upload to R2 storage.
      // bd-78i2k: a portal upload is ALREADY in R2 — the browser PUT it there
      // and `audio_url` was set before this job was queued. Re-uploading the
      // same bytes under a second key would waste storage and overwrite the
      // URL the portal is already serving playback from, so reuse it.
      const r2Url = session.audio_url || await uploadClassroomAudio(
        tempAudioPath,
        session.user_id,
        coachingSessionId,
        {
          duration: session.audio_duration_seconds,
          language: 'unknown',
          format: 'ogg'
        }
      );

      logToFile('Audio uploaded to R2', { coachingSessionId, r2Url });

      // Transcribe with diarization
      let transcriptionResult = await this.transcribeWithDiarization(tempAudioPath);

      logToFile('Transcription completed', {
        coachingSessionId,
        transcriptLength: transcriptionResult.transcript.length,
        speakerCount: transcriptionResult.diarization.speakers.length,
        confidence: transcriptionResult.diarization.confidence,
        tokenCount: transcriptionResult.tokens?.length || 0,
        silenceCount: transcriptionResult.silences?.length || 0
      });

      // === PHASE 2: Language detection — OBSERVE ONLY ===
      //
      // Classroom audio no longer changes a teacher's stored language.
      //
      // This path was the mechanism behind every measured mismatch: 168 teachers
      // had been answered in a language that was not their stored preference,
      // because the language of a LESSON was being written to the teacher's
      // PROFILE. A recording is evidence about a classroom, not a request to
      // change an interface — and with only two languages and a working picker,
      // the upside of guessing was saving one tap.
      //
      // The explicit verbal override ("reply to me in Urdu") still works and
      // still writes; it is handled in the text and voice handlers, is already
      // clamped to the offer, and is a real statement of intent.
      //
      // Gated rather than deleted outright so rollback is a flag flip during the
      // soak. The flag defaults to OFF, so the safe behaviour is the default and
      // a missing or malformed value degrades to correct. Once the soak is clean,
      // this branch and the flag go, along with the now-unused write path in
      // language-detector.
      const AUDIO_MAY_WRITE_LANGUAGE = process.env.LANGUAGE_AUDIO_AUTOFLIP === 'true';

      const currentLanguage = await getUserLanguage(session.user_id);
      const languageAnalysis = analyzeLanguage(
        {
          transcript: transcriptionResult.transcript,
          tokens: transcriptionResult.tokens || []
        },
        currentLanguage
      );

      // Ported from the main bot: NEVER re-language a
      // school leader from the classroom they walked into. On a leader observation
      // the audio is SOMEONE ELSE'S lesson — the observer's own interface language
      // is their preference, not a function of the teacher they happened to observe.
      // Retained beneath the global gate: if the flag is ever turned back on, this
      // protection must not have quietly disappeared underneath it.
      const isLeaderObservation = session.observation_type === 'leader_observation';

      if (!AUDIO_MAY_WRITE_LANGUAGE) {
        // The normal path. Record what we heard so the telemetry can still show
        // lesson-vs-interface language divergence, then write nothing.
        logToFile('🈳 language_decision: audio-never-writes', {
          userId: session.user_id,
          keptLanguage: currentLanguage,
          detectedLessonLanguage: languageAnalysis.newLanguage || null,
          wouldHaveSwitched: !!languageAnalysis.shouldUpdate,
          reason: languageAnalysis.reason,
          rule: 'audio-never-writes'
        });
      } else if (isLeaderObservation && languageAnalysis.shouldUpdate) {
        logToFile('🔭 observe: language auto-switch SKIPPED for observer', {
          userId: session.user_id,
          keptLanguage: currentLanguage,
          lessonLanguage: languageAnalysis.newLanguage,
        });
      } else if (languageAnalysis.shouldUpdate && languageAnalysis.newLanguage) {
        const updateSuccess = await setUserLanguage(session.user_id, languageAnalysis.newLanguage);

        if (updateSuccess) {
          logToFile('✅ User language preference updated', {
            userId: session.user_id,
            previousLanguage: currentLanguage,
            newLanguage: languageAnalysis.newLanguage,
            reason: languageAnalysis.reason,
            confidence: languageAnalysis.details.confidence,
            rule: 'audio-autoflip-legacy'
          });
        }
      } else {
        logToFile('ℹ️  Language preference unchanged', {
          userId: session.user_id,
          currentLanguage,
          reason: languageAnalysis.reason
        });
      }

      // Validate transcript length and warn if potentially problematic
      const transcriptLength = transcriptionResult.transcript.length;
      const estimatedTokens = Math.ceil(transcriptLength / 3); // Rough estimate

      if (transcriptLength > 15000) {
        logToFile('⚠️  Long transcript detected', {
          coachingSessionId,
          transcriptLength,
          estimatedTokens,
          warning: 'May exceed GPT-5 mini output token limit'
        });

        // bd-di5ap (DC row 129): the teacher-facing send that used to sit here is
        // gone. The 15,000 gate is an ENGINEERING threshold — see the warning on
        // the log line above, it is about a model's output limit — and NIETE only
        // routes recordings of 15+ minutes into this job, so it fired for the
        // majority of sessions. A warning that is the normal case is not a
        // warning, and it contradicted the "30-60 seconds" promise made one
        // message earlier. The signal is real, so the telemetry stays; only the
        // message to the teacher goes.
      }

      // Backfill the true duration when the webhook never gave us one.
      // WhatsApp reports a duration for voice notes but NOT for documents, and a
      // recording sent as a file (.m4a/.mp4) is the normal case for a 40-minute
      // lesson. A null duration surfaced to Riffat as "your 0-minute recording"
      // and also reached analyzePedagogy as metadata.duration. We already have the
      // audio downloaded here, so probe it. Non-fatal: a probe failure must never
      // cost us a transcript we just paid for.
      let backfilledDuration = null;
      if (!session.audio_duration_seconds) {
        try {
          const probed = await AudioService.getAudioDuration(audioData);
          if (probed > 0) {
            backfilledDuration = Math.round(probed);
            logToFile('⏱️  Audio duration backfilled via ffprobe', {
              coachingSessionId,
              durationSeconds: backfilledDuration,
            });
          }
        } catch (err) {
          logToFile('⚠️  Duration probe failed (non-fatal)', {
            coachingSessionId,
            error: err && err.message,
          });
        }
      }

      // From here on the text is the one we keep: without names when app_settings `lesson_text_names_out` says so.
      transcriptionResult = await require('./lesson-names/service').namesOut(transcriptionResult, session, 'lesson');

      // Update database with transcription data and tokens for enhanced viewer
      const updateData = {
        audio_url: r2Url,
        audio_format: 'ogg',
        audio_size_bytes: audioData.length,
        transcript_text: transcriptionResult.transcript,
        transcript_language: transcriptionResult.language,
        diarization_data: transcriptionResult.diarization,
        diarization_confidence: transcriptionResult.diarization.confidence,
        status: 'transcription_complete',
        transcription_completed_at: new Date().toISOString(),
        transcription_cost: transcriptionResult.cost || 0
      };

      if (backfilledDuration) {
        updateData.audio_duration_seconds = backfilledDuration;
        session.audio_duration_seconds = backfilledDuration; // downstream reads this row object
      }

      // Add tokens and silences for enhanced transcript viewer (Phase 1)
      // These columns may not exist yet - migration required
      if (transcriptionResult.tokens && transcriptionResult.tokens.length > 0) {
        updateData.tokens_raw = transcriptionResult.tokens;
        logToFile('Storing tokens for enhanced viewer', {
          coachingSessionId,
          tokenCount: transcriptionResult.tokens.length
        });
      }
      if (transcriptionResult.silences && transcriptionResult.silences.length > 0) {
        updateData.silence_markers = transcriptionResult.silences;
        logToFile('Storing silence markers for enhanced viewer', {
          coachingSessionId,
          silenceCount: transcriptionResult.silences.length
        });
      }

      // bd-n9832: the transcription job outlives a cancel — it was queued
      // before it and lands after. An unpredicated write here reopened the
      // session AND then sent the photo gate, which is the very stale button
      // that started the revival chain.
      const { updateIfNotTerminal } = require('./session-terminal');
      const { applied: transcriptApplied } = await updateIfNotTerminal(coachingSessionId, updateData);
      if (!transcriptApplied) {
        logToFile('🚫 transcription finished but the session is over — not reopened', { coachingSessionId });
        return;
      }

      // bd-7beiz — stamp the hash a future resubmission matches on. Written in
      // its OWN update, deliberately: `updateIfNotTerminal` reports `applied:
      // true` on a Postgres error, so folding a brand-new column into the
      // transcript write above would silently DISCARD the transcript in any
      // environment where the migration has not run yet, and look like success.
      // Isolated here, an unmigrated environment loses only the dedupe.
      try {
        const { error: hashErr } = await supabase
          .from('coaching_sessions')
          .update({ audio_hash: audioHash })
          .eq('id', coachingSessionId);
        if (hashErr) {
          logWarn('⚠️ could not store audio_hash — has coaching_audio_hash.sql been applied here?', {
            coachingSessionId, error: hashErr.message,
          });
        }
      } catch (hashWriteErr) {
        logWarn('⚠️ audio_hash write threw (non-fatal)', {
          coachingSessionId, error: hashWriteErr && hashWriteErr.message,
        });
      }

      // Ported from the main bot: leader observations
      // skip every teacher interstitial (encouraging message, agency reminder) — those
      // are teacher-praise, not coach UI. bd-9hzdn.1 (observe parity): when
      // OBSERVE_CAPTURE_GATES_ENABLED, the COACH now gets the same photo → LP gates the
      // teacher flow has (prompts addressed to the coach `from`, in the COACH's language
      // — the observer row, not the observed teacher's). The downstream tap/media
      // routing is observer-aware (bd-9hzdn.2/.3), and analysis queues after the LP
      // step exactly like the teacher flow. Flag OFF → legacy direct-to-analysis.
      // Observe-ness derives from the session ROW — never the queue payload.
      if (session.observation_type === 'leader_observation') {
        await TranscriptionProcessorService.observePostTranscription(coachingSessionId, session, from);
        if (fs.existsSync(tempAudioPath)) {
          fs.unlinkSync(tempAudioPath);
        }
        return;
      }

      // DC row 129: nothing is sent here.
      //
      // This slot held an acknowledgement — first a GPT-4o "encouraging message"
      // that invented a verdict on a lesson nothing had read (bd-di5ap), then a
      // fixed catalog line in its place. Row 129 asked for the stretch between
      // Step 1/5 and the photo prompt to carry no extra messages at all, so the
      // slot is empty and the photo prompt below follows transcription directly.
      //
      // Step 1/5 now states the real wait ("up to 15 minutes") rather than
      // "30-60 seconds", which is what made this silence feel like a fault.
      // Anything re-added here must come from coaching-messages.js with an `ur`
      // variant — an English literal at this send site is refused by the
      // no-hardcoded-coaching-strings ratchet, and a model call is the shape
      // that caused row 129 in the first place.

      // Phase 3: Agency follow-up — remind teacher of prior commitment.
      // Meta bill cut NC4 (N2-C10): the reminder now OPENS the photo offer below
      // instead of going out as its own text; a reminder too long for the offer's
      // 1,024 body cap is still sent on its own first.
      let priorReminder = null;
      let priorSessionId = null;
      const prior = await TranscriptionProcessorService.priorActionReminder(session);
      if (prior) ({ text: priorReminder, sessionId: priorSessionId } = prior);

      // bd-lfzoz: a PORTAL upload collected its classroom photos and lesson plan
      // at upload, so there is nothing to ask her on WhatsApp — and she may not
      // be looking at her chat (outside the 24h window Meta drops the buttons,
      // and after 60 minutes the gate sweep would advance the session
      // report-only, with NO reflective question). afterTranscription queues
      // exactly what the WhatsApp photo/LP taps would have queued.
      const PortalCoaching = require('./portal-coaching.service');
      const { isPortalSession } = PortalCoaching;
      if (isPortalSession(session)) {
        // bd-aqotzx (ICT IAB row 16): a recording that does not sound like a class waits for her answer on
        // the portal — nothing is queued until she says it is her class. A failed check lets it through.
        const { pauseIfNotAClass } = require('./portal-class-check');
        const classCheck = await pauseIfNotAClass({ session, coachingSessionId, transcript: transcriptionResult.transcript });
        if (classCheck.paused) {
          if (fs.existsSync(tempAudioPath)) {
            fs.unlinkSync(tempAudioPath);
          }
          logToFile('⏸️ Transcription complete (portal — not a class, waiting for her answer)', {
            coachingSessionId, kind: classCheck.verdict && classCheck.verdict.kind,
          });
          return;
        }
        await PortalCoaching.afterTranscription(session, coachingSessionId, from);
        if (fs.existsSync(tempAudioPath)) {
          fs.unlinkSync(tempAudioPath);
        }
        logToFile('✅ Transcription complete (portal — attachments collected at upload, gates skipped)', {
          coachingSessionId, hasLessonPlan: !!session.has_lesson_plan,
        });
        return;
      }

      // Phase 3: Ask about classroom photo FIRST, before LP question
      const { buildPhotoPromptWithLead } = require('./classroom-photo/photo-prompt.service');
      const userLanguage = await getUserLanguage(session.user_id) || 'en';
      const { prompt: photoPrompt, leadMerged } = buildPhotoPromptWithLead(coachingSessionId, userLanguage, priorReminder);
      if (priorReminder && !leadMerged) await WhatsAppService.sendMessage(from, priorReminder);
      await WhatsAppService.sendInteractiveButtons(from, photoPrompt);
      if (priorReminder) {
        // bd-v0toag.1.2 — the check-back: her prior commitment, back in front of her.
        require('./report-events').checkBackSent({
          userId: session.user_id, sessionId: coachingSessionId, priorSessionId, merged: !!leadMerged,
        });
      }

      // Update conversation state to AWAITING_PHOTO
      await CoachingSessionService.updateConversationState(coachingSessionId, {
        current_state: 'AWAITING_PHOTO'
      });

      await CoachingSessionService.updateStatus(coachingSessionId, 'awaiting_photo');

      // Clean up temp file
      if (fs.existsSync(tempAudioPath)) {
        fs.unlinkSync(tempAudioPath);
      }

      logToFile('✅ Transcription processing complete', { coachingSessionId });
    } catch (error) {
      // Clean up temp file on error
      if (fs.existsSync(tempAudioPath)) {
        fs.unlinkSync(tempAudioPath);
      }

      // bd-brblff — bytes no transcriber can decode fail the same way on every delivery: say so, and the
      // worker removes the message instead of letting SQS send it round again (27 Nov: 3 uploads, 8 runs).
      require('./unreadable-audio').markPermanentIfUnreadable(error);
      // bd-8sr958: the three transcribers refusing the bytes AFTER the repair step passed them is the same situation.
      const Damaged = require('./recording-repair/damaged-audio');
      if (Damaged.asDamaged(error) && !error.details && damageContext.audioData) {
        const { computeAudioHash } = require('./audio-hash-cache');
        error.details = {
          audioHash: computeAudioHash(damageContext.audioData), bytes: damageContext.audioData.length,
          original: damageContext.audioData, kind: 'unreadable_by_all_transcribers',
        };
      }

      await this.handleTranscriptionError(coachingSessionId, error, payload.from);
      throw error;
    }
  }

  /**
   * Transcribe audio with speaker diarization
   * Returns real tokens from Soniox for enhanced transcript processing
   *
   * @param {string} audioPath - Path to audio file
   * @returns {Promise<object>} Transcription result with diarization and tokens
   *   - transcript: Formatted text with speaker labels
   *   - language: Detected language code
   *   - diarization: Speaker segments built from tokens
   *   - tokens: Raw token array from Soniox (for enhanced viewer)
   *   - silences: Detected silence markers (gaps > 3s)
   *   - cost: Estimated transcription cost
   */
  /**
   * bd-9hzdn.1 (observe parity) — what happens after an /observe transcription.
   *
   * Flag OFF (legacy): queue analysis directly — the original behaviour.
   * Flag ON (OBSERVE_CAPTURE_GATES_ENABLED='true'): the COACH gets the same
   * photo → LP gates the teacher flow has. The prompt goes to the coach's phone
   * (`from` is the coach in the observe path) in the COACH's language (the
   * observer row, not the observed teacher's). Teacher-praise interstitials
   * stay skipped either way. Downstream tap/media routing is observer-aware
   * (bd-9hzdn.2/.3) and queues analysis after the LP step.
   *
   * @param {object} deps injectable for tests: { queueAnalysis, sendButtons,
   *   buildPhotoPrompt, getLanguage, updateConversationState, updateStatus, env }
   */
  /**
   * Phase 3: Agency follow-up — the reminder of her prior commitment, if she said yes to it:
   * `{ text, sessionId }`, or null. v10 coaching test (bd-v0toag.8): null for C and D, whose
   * next plan carries the thing to try. Never throws.
   */
  static async priorActionReminder(session) {
    try {
      const { data: priorSessions } = await supabase
        .from('coaching_sessions')
        .select('id, prioritized_action')
        .eq('user_id', session.user_id)
        .not('prioritized_action', 'is', null)
        .order('created_at', { ascending: false })
        .limit(1);

      const priorAction = priorSessions?.[0]?.prioritized_action;
      // v10 coaching test (bd-v0toag.8): for C and D the thing to try on the next plan
      // replaces this reminder; A, B and everyone outside the draw still get it.
      if (priorAction?.teacher_response === 'yes' && priorAction?.action
        && await ThingToTry.sendsPriorReminder(session.user_id)) {
        // Substitute {{action}} into the catalog template — keeps the
        // string translatable 1:1 (translators see {{action}}, not ${}).
        const reminderLang = await getUserLanguage(session.user_id) || 'en';
        const text = getCoachingMessage('priorActionReminder', reminderLang)
          .replace('{{action}}', priorAction.action);
        return { text, sessionId: priorSessions[0].id || null };
      }
    } catch (agencyError) {
      logToFile('⚠️ Agency follow-up check failed (non-critical)', { error: agencyError.message });
    }
    return null;
  }

  static async observePostTranscription(coachingSessionId, session, from, deps = {}) {
    const env = deps.env || process.env;
    const gatesOn = env.OBSERVE_CAPTURE_GATES_ENABLED === 'true';

    // bd-pni007: an FDE (obs612) visit is scored by the coach on FDE's form: no model reads it. The transcript is
    // kept; the session leaves the statuses the watchdog would re-queue for FICO analysis.
    const Obs612 = deps.obs612 || require('../observe/obs612/visit');
    const o612 = await Obs612.afterTranscription(coachingSessionId, session);
    if (o612 && o612.handled) {
      logToFile('✅ Transcription complete (FDE visit — kept, no analysis)', { coachingSessionId, action: o612.action });
      return { action: 'obs612', result: o612 };
    }

    // /observe2: a recording linked to a field form goes to its own moments step. The coach took
    // the photos and answered the lesson-plan question in the form, and the classic FICO draft is
    // not what /observe2 sends, so the gates and the analysis below are skipped for it.
    // Queue #184: a FICO 6-12 visit for the Digital Coach is not an /observe2 visit, though its form row is in the same
    // store (observe2's moments step would claim it as 'obs612' and nothing would queue the analysis; staging walk,
    // 19 Nov). It goes on to the portal step / the gates / the analysis below, as a v6 visit does.
    const observe2 = deps.observe2 || require('../observe/observe2/moments');
    const o2 = o612 && o612.dc ? null : await observe2.runForSession(coachingSessionId, from);
    if (o2 && o2.handled) {
      logToFile('✅ Transcription complete (observe2 path — moments step ran)', { coachingSessionId, action: o2.action });
      return { action: 'observe2', result: o2 };
    }

    // bd-5rz1v.6: an observation started in the PORTAL brought the teacher's plan
    // and the board photos with it, and the coach is not asked anything on
    // WhatsApp — so the gates below are skipped and the step queues what a
    // portal upload queues (plan extraction, then analysis; or analysis alone).
    const PortalCoaching = deps.portal || require('./portal-coaching.service');
    if (PortalCoaching.isPortalSession(session)) {
      const result = await PortalCoaching.afterTranscription(session, coachingSessionId, from);
      logToFile('✅ Transcription complete (portal observation — attachments collected at upload, gates skipped)', {
        coachingSessionId, hasLessonPlan: !!session.has_lesson_plan,
      });
      return { action: 'portal', result };
    }

    if (!gatesOn) {
      const queueAnalysis = deps.queueAnalysis
        || ((sid, payload) => require('./coaching-job-queue.service').queueAnalysis(sid, payload));
      await queueAnalysis(coachingSessionId, { from });
      logToFile('✅ Transcription complete (observe path — analysis queued directly)', { coachingSessionId });
      return { action: 'queued_analysis' };
    }

    const getLanguage = deps.getLanguage || getUserLanguage;
    const buildPrompt = deps.buildPhotoPrompt
      || require('./classroom-photo/photo-prompt.service').buildPhotoPrompt;
    const sendButtons = deps.sendButtons
      || ((to, prompt) => WhatsAppService.sendInteractiveButtons(to, prompt));
    const updateConversationState = deps.updateConversationState
      || ((sid, cs) => CoachingSessionService.updateConversationState(sid, cs));
    const updateStatus = deps.updateStatus
      || ((sid, st) => CoachingSessionService.updateStatus(sid, st));

    // Coach-addressed photo gate. Language = the OBSERVER's preference, falling
    // back to the session owner's (unbound observation: observer IS the owner).
    const coachLangUserId = session.observer_user_id || session.user_id;
    const observerLanguage = (await getLanguage(coachLangUserId)) || 'en';
    await sendButtons(from, buildPrompt(coachingSessionId, observerLanguage));
    await updateConversationState(coachingSessionId, { current_state: 'AWAITING_PHOTO' });
    await updateStatus(coachingSessionId, 'awaiting_photo');
    logToFile('✅ Transcription complete (observe path — coach photo gate sent)', { coachingSessionId, observerLanguage });
    return { action: 'photo_gate', observerLanguage };
  }

  /**
   * bd-5rz1v.6 — how the capture step tells the COACH something about her
   * recording. A portal-started observation is followed in the portal (the row
   * says what happened), so nothing is sent; any other observation is told on
   * WhatsApp exactly as before.
   * @param {object} session  coaching_sessions row
   * @param {(to: string, body: string) => Promise<boolean>} send
   */
  /** Is this row a coach's portal observation? One narrow read (two columns). */
  static async _isPortalObservationId(coachingSessionId) {
    const { isPortalObservationId } = require('./portal-observe-marker');
    return isPortalObservationId(supabase, coachingSessionId);
  }

  static coachNotice(session, send) {
    const { isPortalSession } = require('./portal-coaching.service');
    if (isPortalSession(session)) return async () => true;
    return send;
  }

  /**
   * What audio-hash-cache needs to handle a teacher's (DC) recording of bytes she sent before: reuse a completed copy's
   * report (bd-7beiz), or close this copy behind one still in flight (bd-r2uzg1.18.15). One wiring for both places the
   * check runs: here, right after the audio is hashed, and in analysis-processor just before the analysis starts
   * (audio-hash-cache.refuseIfAlreadyAnalysed). `quiet` (her page recording: nothing to WhatsApp) is set by the caller.
   * @param {object} session the coaching_sessions row
   * @param {string} from her number
   */
  static dcDuplicateDeps(session, from) {
    const Cache = () => require('./audio-hash-cache');
    return {
      from,
      findDone: (opts) => Cache().findRecentDuplicateSession(supabase, opts),
      findInFlight: (opts) => Cache().findInFlightCopies(supabase, opts),
      updateIfNotTerminal: require('./session-terminal').updateIfNotTerminal,
      sendMessage: (to, body) => WhatsAppService.sendMessage(to, body),
      // bd-5tgzv — the stored report is a PNG on this deployment, so the
      // resend needs the image sender too; without it the branch would
      // hit `undefined` at runtime.
      sendImageFromUrl: (to, url, caption) => WhatsAppService.sendImageFromUrl(to, url, caption),
      sendDocumentFromUrl: (to, url, filename) => WhatsAppService.sendDocumentFromUrl(to, url, filename),
      getMessage: getCoachingMessage,
      getLanguage: (uid) => getUserLanguage(uid),
      log: logToFile,
      warn: logWarn,
    };
  }

  /**
   * What audio-hash-cache.refuseDuplicateObservation needs to close a coach's repeated recording and tell her.
   * One wiring for both places the check runs: here, right after the audio is hashed (bd-erpvf), and in
   * analysis-processor just before the analysis starts (bd-r2uzg1.18.9).
   * @param {object} session the coaching_sessions row
   * @param {string} coachingSessionId
   */
  static observeRefusalDeps(session, coachingSessionId) {
    return {
      updateIfNotTerminal: require('./session-terminal').updateIfNotTerminal,
      sendMessage: TranscriptionProcessorService.coachNotice(session, (to, body) => WhatsAppService.sendMessage(to, body)),
      getLanguage: (uid) => getUserLanguage(uid),
      getStrings: require('../observe/observe-strings').observeStrings,
      log: logToFile,
      // /observe2: the refused recording had already joined the visit's form; give it back
      // so the right recording can attach, and tell the coach it is still waiting.
      afterApplied: async (lang) => {
        const { releaseRefusedRecording } = require('../observe/observe2/capture-link');
        const out = await releaseRefusedRecording(coachingSessionId);
        if (!out.released) return null;
        return require('../observe/observe2/strings').observe2Strings(lang).duplicate_form_waiting;
      },
    };
  }

  /**
   * @param {string} audioPath
   * @param {{roles?: object}} [opts] bd-ri5o9.2 — the speaker vocabulary.
   *   OMITTED means CLASSROOM (Teacher/Student), so the lesson path is unchanged.
   *   The debrief caller passes DEBRIEF_ROLES because a debrief is two adults —
   *   coach and teacher — and labelling one of them "Student" made every
   *   downstream pass misattribute who said what.
   */
  static async transcribeWithDiarization(audioPath, opts = {}) {
    const roles = (opts && opts.roles) || null;
    // Enable diarization for classroom audio transcription
    const transcriptionResult = await AudioService.transcribe(audioPath, true, null, roles);
    // bd-2kxxa.5: the token→diarization/silence assembly lives in
    // diarization-from-tokens.js so the Section B backfill writes the identical
    // shape without loading this module (and its WhatsApp import).
    return assembleDiarizedTranscription(transcriptionResult, roles);
  }

  /**
   * Send progress update to user
   * @param {string} phoneNumber - User's phone number
   * @param {number} step - Current step (1-5)
   * @returns {Promise<void>}
   */
  static async sendProgressUpdate(phoneNumber, step, languageCode = offerDefaultLanguage()) {
    try {
      await WhatsAppService.sendMessage(phoneNumber, getCoachingMessage('step1_transcribing', languageCode));

      // Send listening animation if available
      if (LISTENING_ANIMATION_MEDIA_ID) {
        await WhatsAppService.sendSticker(phoneNumber, LISTENING_ANIMATION_MEDIA_ID);
      }
    } catch (error) {
      logToFile('⚠️  Failed to send progress update (non-critical)', {
        error: error.message,
        phoneNumber
      });
    }
  }

  /**
   * Handle transcription error
   * @param {string} coachingSessionId - Coaching session UUID
   * @param {Error} error - Error object
   * @param {string} phoneNumber - User's phone number (optional)
   * @returns {Promise<void>}
   */
  static async handleTranscriptionError(coachingSessionId, error, phoneNumber) {
    try {
      logToFile('❌ Error in processTranscription', {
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

      // bd-8sr958: a damaged recording is failed as 'damaged_audio', said ONCE (catalog copy, never "try again") and
      // told to the team once; everything else below is unchanged.
      const Damaged = require('./recording-repair/damaged-audio');
      if (Damaged.asDamaged(error)) {
        await Damaged.handleDamagedFailure({ coachingSessionId, error, phoneNumber: from });
        return;
      }

      // Update session with error
      await CoachingSessionService.markAsFailed(coachingSessionId, 'transcription', error.message);

      // A coach's portal observation is followed in the portal: the row says it
      // failed, and nothing is sent to her WhatsApp.
      if (from && await TranscriptionProcessorService._isPortalObservationId(coachingSessionId)) {
        logToFile('🖥️ Transcription failed on a portal observation — the portal shows it, nothing sent', { coachingSessionId });
        return;
      }

      // Notify user with specific error message (bilingual)
      if (from) {
        let errorMessage;

        // Check if it's a timeout error
        if (error.message.includes('timeout') || error.message.includes('took too long')) {
          errorMessage = "معذرت، آڈیو کو ٹرانسکرائب کرنے میں بہت زیادہ وقت لگ رہا ہے۔ براہ کرم تھوڑی دیر بعد دوبارہ کوشش کریں۔\n\nSorry, the audio transcription is taking longer than expected. This might be due to high server load. Please try again in a few minutes.";
        } else if (error.message.includes('network') || error.message.includes('connection')) {
          errorMessage = "معذرت، نیٹ ورک کی خرابی کی وجہ سے ٹرانسکرپشن ناکام ہو گیا۔ براہ کرم دوبارہ کوشش کریں۔\n\nSorry, transcription failed due to a network issue. Please try again.";
        } else {
          // Generic error
          errorMessage = "معذرت، آپ کی کلاس کی آڈیو کو ٹرانسکرائب کرتے وقت خرابی آ گئی۔ براہ کرم دوبارہ کوشش کریں۔\n\nSorry, there was an error transcribing your classroom audio. Please try again.";
        }

        await WhatsAppService.sendMessage(from, errorMessage);
      }
    } catch (handlerError) {
      logToFile('❌ Error in handleTranscriptionError', {
        error: handlerError.message,
        coachingSessionId
      });
    }
  }

  /**
   * Build diarization data from Soniox tokens (delegates to diarization-from-tokens.js).
   * @param {Array} tokens - Array of token objects from Soniox
   * @returns {Object} { segments, speakers, totalSegments, confidence }
   */
  static _buildDiarizationFromTokens(tokens) {
    return buildDiarizationFromTokens(tokens);
  }

  /**
   * Detect silence gaps in token stream (delegates to diarization-from-tokens.js).
   * @param {Array} tokens - Array of token objects from Soniox
   * @param {number} minGapMs - Minimum gap to consider as silence (default: 3000ms)
   * @returns {Array} Array of silence markers { start_ms, end_ms, duration_ms }
   */
  static detectSilences(tokens, minGapMs = 3000) {
    return detectSilences(tokens, minGapMs);
  }
}

module.exports = TranscriptionProcessorService;
