const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const path = require('path');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
const ffprobePath = require('@ffprobe-installer/ffprobe').path;
const {
  SONIOX_API_KEY,
  UPLIFT_API_KEY,
  UPLIFT_VOICE_ID,
  SONIOX_V3_TIMEOUT,
  SONIOX_V2_TIMEOUT,
  SONIOX_PRIMARY_MODEL,
  SONIOX_BACKUP_MODEL,
  TEMP_DIR,
  OPENAI_API_KEY
} = require('../utils/constants');
const { logToFile } = require('../utils/logger');
const OpenAI = require('openai');
const { planWhisperChunks, WHISPER_UPLOAD_CAP_BYTES } = require('./whisper-chunk-planner');
const { privateTempPath, removePrivateTemp } = require('../utils/private-temp');
const { rescueIfStuck } = require('./stuck-transcript');

// bd-2kxxa.3 — the containers Whisper accepts (by extension). Anything else is
// transcoded to mp3 before upload in _whisperSingleFile.
const WHISPER_EXTENSIONS = new Set(['.flac', '.m4a', '.mp3', '.mp4', '.mpeg', '.mpga', '.oga', '.ogg', '.wav', '.webm']);

// Set ffmpeg and ffprobe paths
ffmpeg.setFfmpegPath(ffmpegPath);
ffmpeg.setFfprobePath(ffprobePath);

/**
 * ASR Engine Routing Configuration
 *
 * Soniox: 7 mainstream languages (en, ur, ar, es, ta-LK, pa-PK, plus simplified codes)
 * - Includes Punjabi (pa-PK) because:
 *   1. Soniox supports Punjabi (pa) natively
 *   2. Both Soniox and MMS output Gurmukhi (not Shahmukhi)
 *   3. GPT understands Gurmukhi and responds in Shahmukhi
 *   4. No benefit to adding MMS complexity for Punjabi
 *
 * MMS-ASR: 3 regional languages (bal-PK, sd-PK, ps-PK)
 * - Balochi, Sindhi, Pashto - not supported by Soniox
 */
const SONIOX_LANGUAGES = ['en', 'ur', 'ar', 'es', 'ta', 'ta-LK', 'pa', 'pa-PK'];
const MMS_LANGUAGES = {
  'bal-PK': 'bcc-script_arabic',  // Southern Balochi with Arabic script
  'sd-PK': 'snd',                  // Sindhi
  'ps-PK': 'pus'                   // Pashto
  // Note: Punjabi NOT here - uses Soniox
};

/**
 * Audio Service
 * Handles audio processing, transcription (Soniox), and text-to-speech (Uplift)
 */
class AudioService {
  /**
   * Convert audio to WAV format for Soniox
   * @param {Buffer} inputBuffer - Input audio buffer
   * @param {string} outputPath - Output file path
   * @returns {Promise<string>} Output file path
   */
  static async convertToWav(inputBuffer, outputPath) {
    // bd-x74wv: the input is staged in a directory of its own. It used to be
    // `input_${Date.now()}.ogg`, and ffmpeg opens it only after it starts — so two
    // voice notes in the same millisecond were both converted from the second one.
    const input = privateTempPath(TEMP_DIR, 'input.ogg', 'wav-in-');
    try {
      fs.writeFileSync(input.filePath, inputBuffer);

      return await new Promise((resolve, reject) => {
        ffmpeg(input.filePath)
          .toFormat('wav')
          .audioFrequency(16000) // Soniox works best with 16kHz
          .audioChannels(1) // Mono
          .on('end', () => resolve(outputPath))
          .on('error', (err) => reject(err))
          .save(outputPath);
      });
    } finally {
      removePrivateTemp(input);
    }
  }

  /**
   * Attempt transcription with a specific Soniox model version
   * @param {string} fileId - Soniox file ID
   * @param {string} modelVersion - Soniox async model id (primary or backup, e.g. stt-async-v5 / stt-async-v4)
   * @param {number} timeoutSeconds - Timeout in seconds
   * @param {boolean} enableDiarization - Whether to enable speaker diarization (for classroom audio)
   * @returns {Promise<string>} Transcription text
   * @private
   */
  /**
   * Build the Soniox transcription request body. The PRIMARY model gets the
   * advanced features (language identification, educational context, optional
   * diarization); the BACKUP model stays basic for speed/robustness.
   * bd-2377: the "advanced" gate keys off the configured primary model, not a
   * hardcoded 'stt-async-v3' (which Soniox retired 2026-02-28).
   * @private
   */
  static _buildSonioxRequestBody({ fileId, modelVersion, isPrimary, enableDiarization = false, language = null }) {
    // Use a specific language hint if provided (reading assessment); otherwise
    // all supported languages (coaching multi-language audio). Soniox expects
    // ISO 639-1 codes (e.g. 'pa'), NOT locale codes ('pa-PK') — strip the suffix.
    const normalizedLanguage = language ? language.split('-')[0] : null;
    // bd-bfy69 — LAYER 1 of the Devanagari defence: stop inviting it.
    //
    // This list used to be ['en','ur','es','ar','pa','ta'] — six languages, four
    // of which this deployment does not serve. Hints only BIAS Soniox's language
    // identification; they do not restrict it, and a wide, mostly-irrelevant list
    // widens the search. Urdu and Hindi are the same spoken language, so the
    // identifier settled on Hindi and wrote the transcript in DEVANAGARI: one
    // prod session came back with 4,926 tokens tagged `hi`, 139 tagged `en`, and
    // not one tagged `ur` (2026-08-19). Coaches then read that script in the FICO
    // evidence box, where it cannot even be drawn — we ship no Devanagari font.
    //
    // The default now comes from LANGUAGE_OFFER, the single source of truth for
    // what this deployment serves, rather than a second hardcoded list that can
    // drift from it (language-protocol: one offer source).
    //
    // Callers passing an explicit language (reading assessment) are unaffected —
    // they take the single-hint branch above, exactly as before.
    const { LANGUAGE_OFFER } = require('../config/languages');
    const languageHints = normalizedLanguage ? [normalizedLanguage] : [...LANGUAGE_OFFER];

    const requestBody = {
      file_id: fileId,
      model: modelVersion,
      language_hints: languageHints,
    };

    if (isPrimary) {
      requestBody.enable_language_identification = true;
      requestBody.enable_speaker_diarization = !!enableDiarization;
      if (enableDiarization) {
        requestBody.speaker_diarization_config = {
          min_speakers: 2, // At least teacher + students
          max_speakers: 5  // Teacher + up to 4 student voices
        };
      }
      requestBody.include_words = true; // detailed word-level data (timestamps, language)
      requestBody.context = {
        general: [
          { key: 'domain', value: 'Education' },
          { key: 'setting', value: 'Classroom observation with 1 teacher and approximately 30 children' },
          { key: 'participants', value: 'One teacher conducting a lesson with a class of about 30 students' },
          { key: 'topic', value: 'Classroom teaching, lesson delivery, student learning activities' },
          { key: 'organization', value: 'Education' }
        ],
        text: 'This is a classroom observation recording of a teacher in Pakistan teaching a lesson to approximately 30 students. The recording captures the teacher delivering instruction, asking questions, explaining concepts, and interacting with students. Students may be heard responding to questions, participating in activities, or asking questions. The lesson may cover subjects like science, math, Urdu, English, social studies, or other academic topics taught in Pakistani schools. The teacher may give instructions, provide examples, conduct assessments, and manage classroom activities.',
        terms: [
          'school', 'classroom', 'students', 'teacher', 'ustaad', 'taleem',
          'lesson', 'activity', 'exercise', 'homework', 'question', 'answer',
          'board', 'copy', 'notebook', 'group work', 'assessment', 'learning objective'
        ]
      };
    }

    return requestBody;
  }

  static async _attemptTranscription(fileId, modelVersion, timeoutSeconds, enableDiarization = false, language = null, roles = null) {
    let transcriptionId = null;

    try {
      logToFile(`Attempting transcription with ${modelVersion}...`, {
        timeout: `${timeoutSeconds} seconds`,
        language: language || 'auto-detect'
      });

      const isPrimary = modelVersion === SONIOX_PRIMARY_MODEL;
      const requestBody = this._buildSonioxRequestBody({
        fileId, modelVersion, isPrimary, enableDiarization, language,
      });

      logToFile(isPrimary
        ? 'Using PRIMARY Soniox model with advanced features (language ID + educational context)'
        : 'Using BACKUP Soniox model with basic features', {
        model: modelVersion,
        hints: requestBody.language_hints,
        diarization: !!requestBody.enable_speaker_diarization,
        mode: language ? 'single-language (reading)' : 'multi-language (coaching)',
      });

      // Create transcription job
      const createResponse = await axios.post(
        'https://api.soniox.com/v1/transcriptions',
        requestBody,
        {
          headers: {
            'Authorization': `Bearer ${SONIOX_API_KEY}`,
            'Content-Type': 'application/json',
          },
        }
      );

      transcriptionId = createResponse.data.id;
      logToFile('Transcription job created', { transcriptionId, model: modelVersion });

      // Poll for completion
      let transcription = '';
      let attempts = 0;
      const maxAttempts = timeoutSeconds;

      while (attempts < maxAttempts) {
        await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second

        const statusResponse = await axios.get(
          `https://api.soniox.com/v1/transcriptions/${transcriptionId}`,
          {
            headers: {
              'Authorization': `Bearer ${SONIOX_API_KEY}`,
            },
          }
        );

        const status = statusResponse.data.status;
        const errorType = statusResponse.data.error_type;
        const errorMessage = statusResponse.data.error_message;

        // Log every 10 attempts to reduce noise
        if (attempts % 10 === 0 || status !== 'queued') {
          logToFile(`Transcription status: ${status} (${modelVersion})`, {
            attempt: attempts + 1,
            transcriptionId,
            model: modelVersion,
            errorType,
            errorMessage,
            fullResponse: statusResponse.data
          });
        }

        // Check for errors
        if (errorType || errorMessage) {
          logToFile('Transcription has error fields', {
            model: modelVersion,
            errorType,
            errorMessage,
            fullResponse: statusResponse.data
          });
          throw new Error(`Soniox transcription error (${modelVersion}): ${errorType} - ${errorMessage}`);
        }

        if (status === 'completed') {
          // Get the transcript
          const transcriptResponse = await axios.get(
            `https://api.soniox.com/v1/transcriptions/${transcriptionId}/transcript`,
            {
              headers: {
                'Authorization': `Bearer ${SONIOX_API_KEY}`,
              },
            }
          );

          const rawTranscript = transcriptResponse.data.text || transcriptResponse.data.transcript || '';
          const tokens = transcriptResponse.data.tokens || []; // Soniox returns 'tokens', not 'words'
          const speakerInfo = transcriptResponse.data.speakers || [];

          // Try to get language from various possible fields in the response
          let detectedLanguage = transcriptResponse.data.language
            || transcriptResponse.data.detected_language
            || transcriptResponse.data.language_code
            || null;

          // If Soniox didn't return language, use our language detector on the text
          if (!detectedLanguage && rawTranscript) {
            const LanguageDetectorService = require('./language-detector.service');
            detectedLanguage = LanguageDetectorService.detectLanguage(rawTranscript);
            logToFile('Language detected from transcription text (Soniox did not provide)', {
              detectedLanguage
            });
          }

          // Format transcript with speaker labels if diarization is available
          let formattedTranscript = rawTranscript;
          let diarizationData = null;

          if (tokens && tokens.length > 0 && tokens.some(t => t.speaker)) {
            // We have speaker diarization data - format transcript with speaker labels
            const result = this._formatTranscriptWithSpeakers(tokens, speakerInfo, roles);
            formattedTranscript = result.transcript;
            diarizationData = result.diarization;

            logToFile('Transcription completed with speaker diarization', {
              model: modelVersion,
              speakerCount: diarizationData.speakers.length,
              teacherTurns: diarizationData.speakers[0]?.segments.length || 0,
              language_info: detectedLanguage || 'not available'
            });
          } else {
            logToFile('Transcription completed (no diarization)', {
              model: modelVersion,
              transcription: rawTranscript,
              language_info: detectedLanguage || 'not available'
            });
          }

          transcription = formattedTranscript;

          // Clean up this transcription
          try {
            await axios.delete(
              `https://api.soniox.com/v1/transcriptions/${transcriptionId}`,
              {
                headers: {
                  'Authorization': `Bearer ${SONIOX_API_KEY}`,
                },
              }
            );
            logToFile('Transcription deleted from Soniox', { transcriptionId, model: modelVersion });
          } catch (cleanupError) {
            logToFile('Warning: Transcription cleanup failed (non-critical)', {
              error: cleanupError.message,
              transcriptionId,
              model: modelVersion
            });
          }

          return {
            text: transcription,
            language: detectedLanguage,
            tokens: tokens // Include tokens for language detection
          };
        } else if (status === 'failed') {
          logToFile('Soniox transcription failed', {
            model: modelVersion,
            statusData: statusResponse.data
          });
          throw new Error(`Soniox transcription failed (${modelVersion}): ${JSON.stringify(statusResponse.data)}`);
        } else if (status === 'processing') {
          logToFile('Transcription processing...', { attempt: attempts + 1, model: modelVersion });
        }

        attempts++;
      }

      if (!transcription && attempts >= maxAttempts) {
        logToFile('Transcription timeout after max attempts', {
          attempts,
          transcriptionId,
          model: modelVersion,
          timeoutSeconds
        });
        throw new Error(`Transcription timeout (${modelVersion}) - Soniox API took too long (${timeoutSeconds}s).`);
      }

      return transcription;
    } catch (error) {
      // Clean up transcription on error
      if (transcriptionId) {
        try {
          await axios.delete(
            `https://api.soniox.com/v1/transcriptions/${transcriptionId}`,
            {
              headers: {
                'Authorization': `Bearer ${SONIOX_API_KEY}`,
              },
            }
          );
          logToFile('Transcription deleted from Soniox (error cleanup)', {
            transcriptionId,
            model: modelVersion
          });
        } catch (cleanupError) {
          logToFile('Warning: Error cleanup failed (non-critical)', {
            error: cleanupError.message,
            transcriptionId,
            model: modelVersion
          });
        }
      }
      throw error;
    }
  }

  /**
   * Transcribe audio using OpenAI Whisper API
   * @param {string} audioPath - Path to audio file
   * @returns {Promise<Object>} Transcription result with text and language
   * @private
   */
  /**
   * bd-2377: Whisper is the LAST resort in the cascade and caps uploads at 25MB.
   * A long classroom recording (≫25MB) that reaches it — as happened in the
   * 2026-07-23 Soniox outage — used to throw "Audio file too large" and fail the
   * whole session. When the file is over the cap we split it into sub-cap chunks,
   * transcribe each, and stitch the text back together so the fallback can catch
   * a long recording. Under the cap, behaviour is unchanged (single upload).
   */
  static async _transcribeWithWhisper(audioPath) {
    let sizeBytes = 0;
    try { sizeBytes = fs.statSync(audioPath).size; } catch (_e) { /* stat may fail — treat as single */ }

    if (sizeBytes <= WHISPER_UPLOAD_CAP_BYTES) {
      return this._whisperSingleFile(audioPath);
    }

    const durationSec = await this._ffprobeDurationSeconds(audioPath);
    const plan = planWhisperChunks(sizeBytes, durationSec);
    if (plan.length === 1) {
      // Duration unknown → can't split; try the single upload (may 413, but the
      // caller already treats that as a hard failure — no worse than before).
      return this._whisperSingleFile(audioPath);
    }

    logToFile('🎙️ Whisper: audio over 25MB cap — chunking for the fallback', {
      sizeMB: (sizeBytes / (1024 * 1024)).toFixed(1),
      durationSec,
      chunks: plan.length,
    });

    const texts = [];
    let detectedLanguage = null;
    // bd-x74wv: one private directory for this recording's chunks. They used to be
    // `whisper_chunk_${Date.now()}_${i}.mp3`, shared by any two recordings chunked in
    // the same millisecond — one session transcribed from another's audio.
    const chunks = privateTempPath(TEMP_DIR, 'chunk.mp3', 'whisper-chunks-');
    try {
      for (let i = 0; i < plan.length; i++) {
        const { startSec, durationSec: dur } = plan[i];
        const chunkPath = path.join(chunks.dir, `chunk_${i}.mp3`);
        await this._extractAudioSegment(audioPath, startSec, dur, chunkPath);
        const res = await this._whisperSingleFile(chunkPath);
        if (res && res.text) texts.push(String(res.text).trim());
        if (!detectedLanguage && res && res.language) detectedLanguage = res.language;
      }
    } finally {
      removePrivateTemp(chunks);
    }

    const combined = texts.filter(Boolean).join(' ').trim();
    if (!combined) {
      throw new Error('Whisper: chunked transcription produced no text');
    }
    logToFile('✅ Whisper chunked transcription complete', {
      chunks: plan.length,
      textLength: combined.length,
      detectedLanguage: detectedLanguage || 'unknown',
    });
    return {
      text: combined,
      language: detectedLanguage || 'en',
      tokens: [],
      source: 'whisper-chunked',
      metadata: { model: 'whisper-1', chunks: plan.length },
    };
  }

  /** ffprobe the audio duration in seconds; 0 if it can't be determined. */
  static _ffprobeDurationSeconds(audioPath) {
    return new Promise((resolve) => {
      try {
        ffmpeg.ffprobe(audioPath, (err, metadata) => {
          const dur = metadata && metadata.format && metadata.format.duration;
          resolve(err || !dur ? 0 : Math.ceil(dur));
        });
      } catch (_e) {
        resolve(0);
      }
    });
  }

  /** Cut [startSec, startSec+durationSec) out of audioPath into outPath (mp3). */
  static _extractAudioSegment(audioPath, startSec, durationSec, outPath) {
    return new Promise((resolve, reject) => {
      ffmpeg(audioPath)
        .setStartTime(startSec)
        .setDuration(durationSec)
        .audioCodec('libmp3lame')
        .format('mp3')
        .output(outPath)
        .on('end', () => resolve(outPath))
        .on('error', (err) => reject(err))
        .run();
    });
  }

  /**
   * bd-2kxxa.3 — Whisper sniffs the file EXTENSION and accepts only these. A
   * debrief recorded by a phone recorder arrives as an AAC document; handed to
   * Whisper as .aac (or, before bd-2kxxa.3, mislabelled .ogg) it answers
   * "400 invalid format" and the whole fallback dies. So: unsupported extension
   * → transcode to mp3 first. Supported files are untouched — this is the
   * last-resort path of a SHARED service and only the unsupported-extension
   * case changes behaviour.
   */
  static _whisperAcceptsExtension(audioPath) {
    const ext = path.extname(String(audioPath || '')).toLowerCase();
    return WHISPER_EXTENSIONS.has(ext);
  }

  /** Transcode to mp3 for Whisper. Resolves the new path; the caller unlinks it. */
  static _transcodeForWhisper(audioPath) {
    const outPath = path.join(TEMP_DIR,
      `whisper_conv_${Date.now()}_${process.pid}_${Math.random().toString(36).slice(2, 8)}.mp3`);
    return new Promise((resolve, reject) => {
      ffmpeg(audioPath)
        .audioCodec('libmp3lame')
        .format('mp3')
        .output(outPath)
        .on('end', () => resolve(outPath))
        .on('error', (err) => reject(err))
        .run();
    });
  }

  static async _whisperSingleFile(audioPath) {
    let uploadPath = audioPath;
    let converted = null;
    try {
      logToFile('🎙️ Starting OpenAI Whisper transcription...', { audioPath });

      if (!this._whisperAcceptsExtension(audioPath)) {
        converted = await this._transcodeForWhisper(audioPath);
        uploadPath = converted;
        logToFile('🎙️ Whisper: unsupported container transcoded to mp3', {
          from: path.extname(audioPath), to: converted,
        });
      }

      // Initialize OpenAI client
      const openai = new OpenAI({
        apiKey: OPENAI_API_KEY
      });

      // Read the audio file
      const audioFile = fs.createReadStream(uploadPath);

      // Get file size for logging
      const stats = fs.statSync(uploadPath);
      const fileSizeInMB = stats.size / (1024 * 1024);

      logToFile('Whisper: Uploading audio file', {
        fileSizeMB: fileSizeInMB.toFixed(2),
        path: uploadPath
      });

      // Call Whisper API with turbo model for speed
      const startTime = Date.now();
      const transcription = await openai.audio.transcriptions.create({
        file: audioFile,
        model: "whisper-1",
        language: undefined, // Let Whisper auto-detect the language
        response_format: "verbose_json", // Get detailed response with language info
        prompt: "This is a classroom observation recording from Pakistan. The recording contains a teacher teaching a lesson to students. Languages may include Urdu, English, Punjabi, or a mix."
      });

      const elapsedTime = (Date.now() - startTime) / 1000;

      logToFile('✅ Whisper transcription completed', {
        elapsedTimeSeconds: elapsedTime,
        detectedLanguage: transcription.language,
        duration: transcription.duration,
        textLength: transcription.text.length
      });

      // Map Whisper language codes to our system's codes
      let mappedLanguage = transcription.language;
      if (transcription.language === 'urdu') {
        mappedLanguage = 'ur';
      } else if (transcription.language === 'english') {
        mappedLanguage = 'en';
      }

      // Format segments if available (for future speaker diarization)
      let formattedText = transcription.text;
      if (transcription.segments && transcription.segments.length > 0) {
        // Log segment information for debugging
        logToFile('Whisper provided segments', {
          segmentCount: transcription.segments.length,
          sampleSegment: transcription.segments[0]
        });
      }

      return {
        text: formattedText,
        language: mappedLanguage,
        tokens: [], // Whisper doesn't provide token-level data like Soniox
        source: 'whisper',
        metadata: {
          duration: transcription.duration,
          detectedLanguage: transcription.language,
          model: 'whisper-1'
        }
      };

    } catch (error) {
      logToFile('❌ Whisper transcription failed', {
        error: error.message,
        errorType: error.constructor.name,
        statusCode: error.status || error.response?.status
      });

      // Provide more specific error messages
      if (error.status === 413 || error.message.includes('413')) {
        throw new Error('Whisper: Audio file too large (max 25MB)');
      } else if (error.status === 401) {
        throw new Error('Whisper: Invalid OpenAI API key');
      } else if (error.status === 429) {
        throw new Error('Whisper: Rate limit exceeded');
      } else if (error.status === 400) {
        throw new Error(`Whisper: Invalid request - ${error.message}`);
      } else {
        throw new Error(`Whisper transcription failed: ${error.message}`);
      }
    } finally {
      if (converted) {
        try { if (fs.existsSync(converted)) fs.unlinkSync(converted); } catch (_e) { /* best-effort */ }
      }
    }
  }

  /**
   * Transcribe audio using Soniox with v3 and v2 fallback
   * @param {string} audioPath - Path to audio file
   * @param {boolean} enableDiarization - Whether to enable speaker diarization (for classroom audio)
   * @returns {Promise<string>} Transcription text
   */
  /**
   * bd-bfy69 — LAYERS 2 AND 3 of the Devanagari defence.
   *
   * Layer 1 (the hints, in _buildSonioxRequestBody) makes Hindi much less
   * likely, but hints only bias the language identifier; they cannot forbid an
   * outcome. So this wrapper checks what actually came back:
   *
   *   layer 2 — Devanagari present and the caller did not pin a language:
   *             transcribe once more with a single forced `ur` hint, which
   *             takes the single-language branch and leaves the identifier no
   *             room to choose Hindi.
   *   layer 3 — still Devanagari (or the retry failed, or the caller pinned a
   *             language so a retry would be pointless): transliterate to
   *             Perso-Arabic. Never return Devanagari to a caller. We ship no
   *             Devanagari font, so anything that reaches a report or a Flow in
   *             that script renders as empty boxes.
   *
   * Both layers log at level='error': reaching either means the language
   * identifier is still getting Urdu wrong, and that is worth seeing.
   *
   * The unwrapped single attempt is `_transcribeOnce`.
   */
  // bd-ri5o9.2 — `roles` is the speaker vocabulary for diarization. Omitted
  // means CLASSROOM (Teacher/Student), i.e. every existing caller is unchanged.
  // `opts.keepAsHeard`: the transcript as the supplier wrote it, even when it is stuck on a phrase (see
  // _rescueIfStuck). A child is marked from each word's time and speaker, which pieces cannot give.
  static async transcribe(audioPath, enableDiarization = false, language = null, roles = null, opts = {}) {
    const { hasDevanagari, countDevanagari, ensureNoDevanagari } = require('../utils/devanagari-guard');

    const result = await this._transcribeOnce(audioPath, enableDiarization, language, roles, opts);
    if (!result || !hasDevanagari(result.text)) return result;

    logToFile('❌ Transcript returned in Devanagari — Urdu speech identified as Hindi', {
      audioPath,
      devanagariChars: countDevanagari(result.text),
      sonioxLanguage: result.language,
      callerLanguage: language || null,
      willRetryAsUrdu: !language,
    }, 'error');

    // Layer 2 — only worth trying when the caller left the language open. If a
    // caller already pinned one, Soniox was given a single hint and re-running
    // the identical request would return the identical answer.
    if (!language) {
      try {
        const retry = await this._transcribeOnce(audioPath, enableDiarization, 'ur', roles, opts);
        if (retry && retry.text && !hasDevanagari(retry.text)) {
          logToFile('✅ Devanagari cleared by re-transcribing with a forced Urdu hint', {
            audioPath, textLength: retry.text.length,
          });
          return { ...retry, language: retry.language || 'ur', devanagariRetried: true };
        }
        logToFile('❌ Forced-Urdu retry still returned Devanagari — falling back to transliteration', {
          audioPath, devanagariChars: countDevanagari(retry && retry.text),
        }, 'error');
      } catch (retryError) {
        logToFile('❌ Forced-Urdu retry threw — falling back to transliteration', {
          audioPath, error: retryError.message,
        }, 'error');
      }
    }

    // Layer 3 — the guarantee. Lossy, and deliberately loud about it.
    const text = ensureNoDevanagari(result.text, {
      onDetected: ({ count, sample }) => logToFile(
        '❌ Transliterating Devanagari to Urdu script as a last resort — the transcript is readable but not verbatim',
        { audioPath, devanagariChars: count, sample }, 'error',
      ),
    });
    // The language label was part of the same wrong answer: Soniox reported
    // 'en'/'hindi' for speech we have now written in Urdu script. Downstream
    // (resolveReportLanguage) picks the report's script from this field, so
    // leaving the bad label would send an Urdu report down the Latin branch.
    return { ...result, text, language: 'ur', devanagariTransliterated: true };
  }

  // bd-s192t.1 — `roles` must survive EVERY hop down to the speaker labeller.
  // 44fe3ae added it to transcribe() but dropped it here, so line ~280 read a
  // free identifier: ReferenceError on every diarization-success, silent
  // fallback to the no-diarization backup, and timestamp-free transcripts
  // fleet-wide (which starved the LP-fidelity grader — Section B incident).
  /**
   * Cassette front for the live Soniox/Whisper call (E2E_CASSETTE=replay|record, staging only).
   * Keyed by the AUDIO BYTES + options, never the temp path — see e2e-cassette.js.
   */
  static async _transcribeOnce(audioPath, enableDiarization = false, language = null, roles = null, opts = {}) {
    const cassette = require('./e2e-cassette');
    if (cassette.mode() === 'off') return this._transcribeOnceLive(audioPath, enableDiarization, language, roles, opts);
    return cassette.wrap('asr', cassette.audioKey(audioPath, { enableDiarization, language, roles }),
      () => this._transcribeOnceLive(audioPath, enableDiarization, language, roles, opts));
  }

  static async _transcribeOnceLive(audioPath, enableDiarization = false, language = null, roles = null, opts = {}) {
    const first = await this._transcribeChain(audioPath, enableDiarization, language, roles);
    if (opts && opts.keepAsHeard) return first;
    return this._rescueIfStuck(first, audioPath, enableDiarization, language, roles);
  }

  /**
   * A speech model can write one word or phrase over and over instead of the lesson (bd-lk7e3f.32.25.1). Such a
   * recording is cut and asked again in pieces; what Soniox still cannot hear goes to Whisper. When nothing helps this
   * throws, like any failed transcription. Any other transcript comes back as it is, with no extra request. The rules
   * are in stuck-transcript.js.
   * @private
   */
  static async _rescueIfStuck(first, audioPath, enableDiarization, language, roles) {
    let temp = null;
    try {
      return await rescueIfStuck(first, {
        recording: audioPath,
        seconds: () => this._ffprobeDurationSeconds(audioPath),
        cut: (file, at) => {
          temp = temp || privateTempPath(TEMP_DIR, 'piece.wav', 'stuck-');
          return this._cutAudio(file, at, temp.dir);
        },
        hear: (file) => this._transcribeChain(file, enableDiarization, language, roles, { noWhisper: true }),
        hearElsewhere: (file) => this._transcribeWithWhisper(file),
        answerFrom: (joined) => {
          if (!joined.tokens.length) return { ...joined, source: 'whisper' };
          const raw = joined.tokens.map((t) => t.text).join('').trim();
          // Two adults (a debrief) cannot be told apart from one piece to the next, so they keep neutral names.
          const names = roles && roles.neutral ? { ...roles, primary: `${roles.neutral} 1`, secondary: `${roles.neutral} 2` } : roles;
          const text = joined.tokens.some((t) => t.speaker) ? this._formatTranscriptWithSpeakers(joined.tokens, [], names).transcript : raw;
          return { text, language: require('./language-detector.service').detectLanguage(raw), tokens: joined.tokens };
        },
        log: (level, event, data) => logToFile('Transcript stuck on a repeated phrase', { event, ...data }, level),
      });
    } finally {
      removePrivateTemp(temp);
    }
  }

  /**
   * Cut a recording at the given seconds into 16 kHz mono WAV files in `dir` (WAV, because its pieces have exactly the
   * length asked for). Returns the files in order; fewer than asked when the recording is shorter.
   * @private
   */
  static _cutAudio(audioPath, at, dir) {
    const name = `cut${fs.readdirSync(dir).length}_`; // the folder can already hold the pieces of an earlier cut
    return new Promise((resolve, reject) => {
      ffmpeg(audioPath)
        .noVideo()
        .audioFrequency(16000)
        .audioChannels(1)
        .outputOptions(['-f', 'segment', '-segment_times', at.join(','), '-reset_timestamps', '1'])
        .on('end', () => resolve(fs.readdirSync(dir).filter((f) => f.startsWith(name)).sort().map((f) => path.join(dir, f))))
        .on('error', reject)
        .save(path.join(dir, `${name}%03d.wav`));
    });
  }

  /**
   * The suppliers in turn, for one file: Soniox's model, its backup, then Whisper.
   * `noWhisper`: stop after Soniox (a piece of a stuck recording is asked again in smaller pieces first).
   * @private
   */
  static async _transcribeChain(audioPath, enableDiarization = false, language = null, roles = null, { noWhisper = false } = {}) {
    let fileId = null;

    try {
      logToFile('Starting Soniox transcription...', {
        audioPath,
        language: language || 'auto-detect',
        mode: language ? 'single-language' : 'multi-language'
      });

      // Step 1: Upload file to Soniox to get file_id
      const formData = new FormData();
      formData.append('file', fs.createReadStream(audioPath));

      const uploadResponse = await axios.post(
        'https://api.soniox.com/v1/files',
        formData,
        {
          headers: {
            'Authorization': `Bearer ${SONIOX_API_KEY}`,
            ...formData.getHeaders(),
          },
        }
      );

      fileId = uploadResponse.data.id;
      logToFile('File uploaded to Soniox', { fileId });

      // Step 2: Try v3 first, fallback to v2, then Whisper if both fail
      let transcriptionResult = { text: '', language: null };
      let soniox3Error = null;
      let soniox2Error = null;

      try {
        logToFile(`Attempting transcription with ${SONIOX_PRIMARY_MODEL} (primary, 3 minute timeout)...`, {
          enableDiarization,
          language: language || 'auto-detect'
        });
        transcriptionResult = await this._attemptTranscription(fileId, SONIOX_PRIMARY_MODEL, SONIOX_V3_TIMEOUT, enableDiarization, language, roles);
      } catch (v3Error) {
        soniox3Error = v3Error;
        logToFile(`⚠️ ${SONIOX_PRIMARY_MODEL} failed, trying ${SONIOX_BACKUP_MODEL} backup (2 minute timeout)...`, {
          primaryError: v3Error.message,
          enableDiarization
        });

        try {
          logToFile(`Attempting transcription with ${SONIOX_BACKUP_MODEL} (backup)...`);
          transcriptionResult = await this._attemptTranscription(fileId, SONIOX_BACKUP_MODEL, SONIOX_V2_TIMEOUT, false, language, roles); // backup runs basic (no diarization)
          logToFile('✅ Backup Soniox model succeeded!');
        } catch (v2Error) {
          soniox2Error = v2Error;
          logToFile('❌ Both Soniox v3 and v2 failed', {
            v3Error: v3Error.message,
            v2Error: v2Error.message
          });
          if (noWhisper) throw v2Error; // the Soniox file is deleted below

          // Try Whisper as final fallback
          logToFile('🔄 Attempting OpenAI Whisper as final fallback...');

          // Clean up Soniox file before trying Whisper
          try {
            if (fileId) {
              await axios.delete(
                `https://api.soniox.com/v1/files/${fileId}`,
                {
                  headers: {
                    'Authorization': `Bearer ${SONIOX_API_KEY}`,
                  },
                }
              );
              logToFile('File deleted from Soniox before Whisper attempt', { fileId });
              fileId = null; // Mark as deleted
            }
          } catch (cleanupError) {
            logToFile('Warning: Pre-Whisper cleanup failed (non-critical)', {
              error: cleanupError.message,
              fileId
            });
          }

          try {
            transcriptionResult = await this._transcribeWithWhisper(audioPath);
            logToFile('✅ Whisper fallback succeeded!', {
              source: 'whisper',
              language: transcriptionResult.language,
              textLength: transcriptionResult.text.length
            });
          } catch (whisperError) {
            logToFile('❌ All transcription methods failed', {
              soniox3: soniox3Error.message,
              soniox2: soniox2Error.message,
              whisper: whisperError.message
            });

            // Throw comprehensive error with all failure details
            throw new Error(
              `All transcription methods failed:\n` +
              `- Soniox V3: ${soniox3Error.message}\n` +
              `- Soniox V2: ${soniox2Error.message}\n` +
              `- OpenAI Whisper: ${whisperError.message}`
            );
          }
        }
      }

      // Step 3: Clean up file from Soniox
      try {
        if (fileId) {
          await axios.delete(
            `https://api.soniox.com/v1/files/${fileId}`,
            {
              headers: {
                'Authorization': `Bearer ${SONIOX_API_KEY}`,
              },
            }
          );
          logToFile('File deleted from Soniox', { fileId });
        }
      } catch (cleanupError) {
        logToFile('Warning: File cleanup failed (non-critical)', {
          error: cleanupError.message,
          fileId
        });
      }

      return transcriptionResult;
    } catch (error) {
      // Clean up file even on error
      if (fileId) {
        try {
          await axios.delete(
            `https://api.soniox.com/v1/files/${fileId}`,
            {
              headers: {
                'Authorization': `Bearer ${SONIOX_API_KEY}`,
              },
            }
          );
          logToFile('File deleted from Soniox (error cleanup)', { fileId });
        } catch (cleanupError) {
          logToFile('Warning: File error cleanup failed (non-critical)', {
            error: cleanupError.message,
            fileId
          });
        }
      }

      logToFile('Error transcribing with Soniox', {
        error: error.message,
        errorDetails: error.response?.data
      });
      throw error;
    }
  }

  /**
   * Generate speech using Uplift AI (Urdu) with female voice
   * @param {string} text - Text to convert to speech
   * @returns {Promise<Buffer>} Audio buffer
   */
  static async generateSpeech(text) {
    try {
      const response = await axios.post(
        'https://api.upliftai.org/v1/synthesis/text-to-speech',
        {
          voiceId: UPLIFT_VOICE_ID,
          text: text,
          outputFormat: 'MP3_22050_128', // High quality MP3 format
        },
        {
          headers: {
            'Authorization': `Bearer ${UPLIFT_API_KEY}`,
            'Content-Type': 'application/json',
          },
          responseType: 'arraybuffer',
        }
      );

      return Buffer.from(response.data);
    } catch (error) {
      console.error('Error generating speech with Uplift:', error.response?.data || error.message);
      throw error;
    }
  }

  /**
   * @deprecated No caller: every voice note goes through the voice gateway
   * (services/tts), where TTS_PROVIDER picks the vendor. Kept until the gateway
   * is live everywhere; tests/setup/tts-single-seam.test.js stops new callers.
   *
   * Generate speech using appropriate TTS service based on language
   * Routes to ElevenLabs, Uplift, or OpenAI TTS based on VOICE_MODELS config
   *
   * @param {string} text - Text to convert to speech
   * @param {string} language - Language code (en, ur, ar, es, pa-PK, ps-PK, sd-PK, bal-PK, ta-LK)
   * @returns {Promise<Buffer>} Audio buffer
   */
  static async generateSpeechForLanguage(text, language) {
    logToFile('Generating speech for language', { language, textLength: text.length });

    try {
      // Use VOICE_MODELS configuration to determine provider
      const { VOICE_MODELS } = require('../utils/constants');
      const voiceConfig = VOICE_MODELS[language];

      // Tier 3 (no config): Use OpenAI TTS directly as fallback
      if (!voiceConfig) {
        logToFile('Tier 3 language - using OpenAI TTS fallback', { language });
        const ElevenLabsService = require('./elevenlabs.service');
        return await ElevenLabsService.generateSpeechOpenAI(text, language);
      }

      // Strip emotion tags for Uplift languages (they don't support it)
      let processedText = text;
      if (!voiceConfig.supportsEmotionTags) {
        processedText = text.replace(/\[[\w\s]+\]/g, '').trim();
        if (processedText !== text) {
          logToFile('Stripped emotion tags for non-ElevenLabs provider', { originalLength: text.length, newLength: processedText.length });
        }
      }

      // Route based on provider
      if (voiceConfig.provider === 'elevenlabs') {
        const ElevenLabsService = require('./elevenlabs.service');
        logToFile('Routing to ElevenLabs for TTS', { language, voiceId: voiceConfig.voiceId, tier: voiceConfig.tier });
        try {
          return await ElevenLabsService.generateSpeechForLanguage(processedText, language);
        } catch (error) {
          // ElevenLabs failed - fallback to OpenAI TTS
          logToFile('ElevenLabs failed, falling back to OpenAI TTS', { error: error.message, language });
          return await ElevenLabsService.generateSpeechOpenAI(processedText, language);
        }
      } else if (voiceConfig.provider === 'uplift') {
        logToFile('Routing to Uplift for TTS', { language, voiceId: voiceConfig.voiceId, tier: voiceConfig.tier });
        try {
          return await this.generateSpeechWithUplift(processedText, voiceConfig.voiceId);
        } catch (error) {
          // Uplift failed - fallback to OpenAI TTS
          logToFile('Uplift failed, falling back to OpenAI TTS', { error: error.message, language });
          const ElevenLabsService = require('./elevenlabs.service');
          return await ElevenLabsService.generateSpeechOpenAI(processedText, language);
        }
      } else {
        // Unknown provider - use OpenAI fallback
        logToFile('Unknown provider, using OpenAI TTS fallback', { provider: voiceConfig.provider, language });
        const ElevenLabsService = require('./elevenlabs.service');
        return await ElevenLabsService.generateSpeechOpenAI(processedText, language);
      }
    } catch (error) {
      logToFile('❌ Error in generateSpeechForLanguage', {
        error: error.message,
        language,
        textSample: text.substring(0, 100)
      });
      throw error;
    }
  }

  /**
   * Generate speech using Uplift AI with specific voice ID
   * Supports Urdu, Sindhi, and Balochi voices
   *
   * @param {string} text - Text to convert to speech
   * @param {string} voiceId - Uplift voice ID
   * @returns {Promise<Buffer>} Audio buffer
   */
  static async generateSpeechWithUplift(text, voiceId) {
    try {
      logToFile('Generating speech with Uplift', { voiceId, textLength: text.length });

      const response = await axios.post(
        'https://api.upliftai.org/v1/synthesis/text-to-speech',
        {
          voiceId: voiceId,
          text: text,
          outputFormat: 'MP3_22050_128',
        },
        {
          headers: {
            'Authorization': `Bearer ${UPLIFT_API_KEY}`,
            'Content-Type': 'application/json',
          },
          responseType: 'arraybuffer',
        }
      );

      logToFile('Uplift TTS success', { voiceId, bytes: response.data.length });
      return Buffer.from(response.data);
    } catch (error) {
      logToFile('❌ Error generating speech with Uplift', {
        error: error.message,
        voiceId,
        status: error.response?.status
      });
      throw error;
    }
  }

  /**
   * Format transcript with speaker labels, timestamps, and language markers
   * @param {Array} tokens - Array of token objects from Soniox (with speaker, text, start_ms, end_ms, language)
   * @param {Array} speakerInfo - Metadata about each speaker
   * @returns {Object} { transcript: string, diarization: object }
   * @private
   */
  static _formatTranscriptWithSpeakers(tokens, speakerInfo, roles) {
    if (!tokens || tokens.length === 0) {
      return { transcript: '', diarization: null };
    }

    // Calculate speaking time for each speaker to identify the teacher
    const speakerStats = {};
    tokens.forEach(token => {
      const speakerId = token.speaker || 'unknown'; // Soniox uses 'speaker', not 'speaker_id'
      if (!speakerStats[speakerId]) {
        speakerStats[speakerId] = { wordCount: 0, segments: 0 };
      }
      speakerStats[speakerId].wordCount++;
    });

    // Sort speakers by word count (descending)
    const sortedSpeakers = Object.entries(speakerStats)
      .sort((a, b) => b[1].wordCount - a[1].wordCount)
      .map(([id]) => id);

    // bd-ri5o9.2 — labels come from the shared role vocabulary. Unset `roles`
    // means CLASSROOM, which is byte-identical to the behaviour this replaced
    // (Teacher, Student, Student 2, …). Only the debrief path passes anything.
    const { assignSpeakerLabels, CLASSROOM_ROLES } = require('./speaker-roles');
    const activeRoles = roles || CLASSROOM_ROLES;
    const speakerLabels = assignSpeakerLabels(speakerStats, activeRoles);

    logToFile('Speaker identification', {
      totalSpeakers: sortedSpeakers.length,
      speakerWordCounts: speakerStats,
      roles: activeRoles.primary,
      labels: speakerLabels
    });

    // Helper function to format timestamp (milliseconds to MM:SS)
    const formatTimestamp = (ms) => {
      if (!ms && ms !== 0) return '00:00';
      const totalSeconds = Math.floor(ms / 1000);
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    };

    // Group consecutive tokens from same speaker into segments
    const segments = [];
    let currentSpeaker = null;
    let currentText = [];
    let currentStartTime = null;
    let currentLanguage = null;

    tokens.forEach((token, index) => {
      const speakerId = token.speaker || 'unknown'; // Soniox uses 'speaker'
      const tokenLanguage = token.language || null;

      if (speakerId !== currentSpeaker) {
        // Speaker changed - save previous segment
        if (currentSpeaker && currentText.length > 0) {
          // Soniox returns sub-word tokens (e.g., "Beautiful" → ["Beau", "ti", "ful"])
          // Tokens include trailing spaces to mark word boundaries
          const rawText = currentText.join(''); // Join without separator (preserves spaces in token.text)

          // FIX: Use same space normalization for ALL languages
          // Soniox tokens already include proper word boundaries (trailing spaces)
          // Previous bug: Urdu branch removed ALL spaces, concatenating words
          // Correct: Normalize multiple spaces to single, add space after punctuation
          let cleanedText = rawText
            .replace(/\s+/g, ' ') // Normalize multiple spaces to single space
            .replace(/([۔،؟!])([^\s])/g, '$1 $2') // Add space after Urdu punctuation if missing
            .replace(/([.?!])([^\s])/g, '$1 $2') // Add space after Latin punctuation if missing
            .trim();

          segments.push({
            speaker: currentSpeaker,
            label: speakerLabels[currentSpeaker] || currentSpeaker,
            text: cleanedText,
            startTime: currentStartTime,
            endTime: tokens[index - 1]?.end_ms || null, // Soniox uses 'end_ms'
            language: currentLanguage
          });
          speakerStats[currentSpeaker].segments = (speakerStats[currentSpeaker].segments || 0) + 1;
        }

        // Start new segment
        currentSpeaker = speakerId;
        currentText = [token.text];
        currentStartTime = token.start_ms || null; // Soniox uses 'start_ms'
        currentLanguage = tokenLanguage;
      } else {
        // Same speaker - accumulate tokens
        currentText.push(token.text);
        // Update language if it changes within same speaker
        if (tokenLanguage && tokenLanguage !== currentLanguage) {
          currentLanguage = tokenLanguage;
        }
      }
    });

    // Add final segment
    if (currentSpeaker && currentText.length > 0) {
      // Soniox returns sub-word tokens (e.g., "Beautiful" → ["Beau", "ti", "ful"])
      // Tokens include trailing spaces to mark word boundaries
      const rawText = currentText.join(''); // Join without separator (preserves spaces in token.text)

      // FIX: Use same space normalization for ALL languages
      // Soniox tokens already include proper word boundaries (trailing spaces)
      // Previous bug: Urdu branch removed ALL spaces, concatenating words
      // Correct: Normalize multiple spaces to single, add space after punctuation
      let cleanedText = rawText
        .replace(/\s+/g, ' ') // Normalize multiple spaces to single space
        .replace(/([۔،؟!])([^\s])/g, '$1 $2') // Add space after Urdu punctuation if missing
        .replace(/([.?!])([^\s])/g, '$1 $2') // Add space after Latin punctuation if missing
        .trim();

      segments.push({
        speaker: currentSpeaker,
        label: speakerLabels[currentSpeaker] || currentSpeaker,
        text: cleanedText,
        startTime: currentStartTime,
        endTime: tokens[tokens.length - 1]?.end_ms || null, // Soniox uses 'end_ms'
        language: currentLanguage
      });
      speakerStats[currentSpeaker].segments = (speakerStats[currentSpeaker].segments || 0) + 1;
    }

    // Format transcript with speaker labels, timestamps, and language markers
    const formattedTranscript = segments
      .map(seg => {
        const timestamp = seg.startTime !== null ? `[${formatTimestamp(seg.startTime)}]` : '[00:00]';
        const langMarker = seg.language ? ` (${seg.language.toUpperCase()})` : '';
        return `${timestamp} ${seg.label}${langMarker}: ${seg.text}`;
      })
      .join('\n\n');

    // Build diarization data object
    const diarizationData = {
      speakers: sortedSpeakers.map(speakerId => ({
        id: speakerId,
        label: speakerLabels[speakerId],
        wordCount: speakerStats[speakerId].wordCount,
        segments: segments.filter(s => s.speaker === speakerId)
      })),
      totalSegments: segments.length,
      confidence: 85 // Soniox diarization confidence estimate
    };

    logToFile('Transcript formatted with speaker labels', {
      segmentCount: segments.length,
      formattedLength: formattedTranscript.length,
      speakers: diarizationData.speakers.map(s => ({
        label: s.label,
        segments: s.segments.length,
        words: s.wordCount
      }))
    });

    return { transcript: formattedTranscript, diarization: diarizationData };
  }

  /**
   * Get audio duration in seconds using ffprobe
   * @param {Buffer} audioBuffer - Audio file buffer
   * @returns {Promise<number>} Duration in seconds
   */
  static async getAudioDuration(audioBuffer) {
    // bd-x74wv: probe a file no other call can share. It used to be
    // `duration_check_${Date.now()}.m4a`; ffprobe reads it after it starts, so two
    // probes in the same millisecond measured the same recording (a classroom
    // recording could be taken for a short question, or the reverse).
    const probe = privateTempPath(TEMP_DIR, 'duration_check.m4a', 'duration-');
    try {
      try {
        fs.writeFileSync(probe.filePath, audioBuffer);
      } catch (error) {
        logToFile('Error in getAudioDuration', { error: error.message });
        throw error;
      }

      const metadata = await new Promise((resolve, reject) => {
        ffmpeg.ffprobe(probe.filePath, (err, data) => {
          if (err) {
            logToFile('Error getting audio duration with ffprobe', { error: err.message });
            reject(err);
            return;
          }
          resolve(data);
        });
      });

      const duration = metadata?.format?.duration || 0;
      logToFile('Audio duration extracted', {
        duration,
        durationMinutes: Math.round(duration / 60)
      });
      return duration;
    } finally {
      removePrivateTemp(probe);
    }
  }

  /**
   * Determine which ASR engine to use for a language
   * @param {string} languageCode - Our language code (e.g., 'bal-PK', 'en')
   * @returns {string} ASR engine: 'soniox' or 'mms-asr'
   */
  static getASREngine(languageCode) {
    if (MMS_LANGUAGES[languageCode]) {
      return 'mms-asr';
    }
    return 'soniox';
  }

  /**
   * Get MMS language code for regional languages
   * @param {string} ourCode - Our language code (e.g., 'bal-PK')
   * @returns {string|null} MMS language code (e.g., 'bcc-script_arabic')
   */
  static getMmsLanguageCode(ourCode) {
    return MMS_LANGUAGES[ourCode] || null;
  }

  /**
   * Transcribe audio using user's preferred language
   * Routes to Soniox or MMS-ASR based on language
   *
   * @param {string} wavPath - Path to WAV audio file
   * @param {string} userLanguage - User's preferred language code
   * @returns {Promise<{text: string, language: string, engine: string}>}
   */
  static async transcribeWithLanguagePreference(wavPath, userLanguage) {
    const engine = this.getASREngine(userLanguage);

    logToFile('🔀 ASR routing', {
      userLanguage,
      engine,
      mmsCode: engine === 'mms-asr' ? this.getMmsLanguageCode(userLanguage) : null
    });

    // Route to MMS-ASR for regional languages (bal-PK, sd-PK, ps-PK)
    if (engine === 'mms-asr') {
      const MmsInferenceService = require('./mms-inference.service');

      // Check if MMS service is available
      const health = await MmsInferenceService.healthCheck();

      if (health.healthy && health.modelLoaded) {
        logToFile('🔊 Using MMS-ASR for regional language', {
          userLanguage,
          mmsCode: this.getMmsLanguageCode(userLanguage),
          gpuAvailable: health.gpuAvailable
        });

        const mmsResult = await MmsInferenceService.transcribe(wavPath, userLanguage);

        if (mmsResult.success) {
          return {
            text: mmsResult.text,
            language: userLanguage,
            engine: 'mms-asr'
          };
        }

        // MMS failed - fall back to Soniox with warning
        logToFile('⚠️ MMS-ASR failed, falling back to Soniox', {
          userLanguage,
          error: mmsResult.error
        });
      } else {
        // MMS service not available - fall back to Soniox
        logToFile('⚠️ MMS service unavailable, falling back to Soniox', {
          userLanguage,
          health
        });
      }

      // Fallback to Soniox (will produce poor results but won't crash)
      const result = await this.transcribe(wavPath, false, userLanguage);
      return {
        text: result.text,
        language: result.language || userLanguage,
        engine: 'soniox-fallback'
      };
    }

    // Use Soniox for mainstream languages (en, ur, ar, es, ta, pa)
    const result = await this.transcribe(wavPath, false, userLanguage);

    return {
      text: result.text,
      language: result.language || userLanguage,
      engine: 'soniox'
    };
  }
}

module.exports = AudioService;
