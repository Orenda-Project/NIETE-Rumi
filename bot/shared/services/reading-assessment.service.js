const WhatsAppService = require('./whatsapp.service');
const { resolveUx } = require('../config/ux-strings');
const ConversationState = require('./conversation-state.service');
const redisService = require('./cache/railway-redis.service');
const { logToFile } = require('../utils/logger');
const { getClient } = require('./llm-client');
const { OPENAI_API_KEY } = require('../utils/constants');

const openai = getClient();

/**
 * Reading Assessment Service
 * Manages early-grade reading fluency assessments based on EGRA/ASER frameworks
 */
class ReadingAssessmentService {
  /**
   * Initiate a new reading assessment
   * Sends language selection buttons to user
   */
  static async initiateAssessment(userId, sessionId, phoneNumber, userLanguage = 'en') {
    try {
      logToFile('📖 Initiating reading assessment', { userId, sessionId });

      // Check for concurrent active assessments
      const { data: activeAssessments } = await supabase
        .from('reading_assessments')
        .select('id, student_identifier')
        .eq('user_id', userId)
        .in('status', ['pending', 'passage_generated', 'processing'])
        .order('created_at', { ascending: false });

      const concurrentCount = activeAssessments?.length || 0;

      // Get or increment student counter from Redis
      const studentCountKey = `reading:user:${userId}:student_count`;
      const studentNum = await redisService.redis.incr(studentCountKey);
      await redisService.redis.expire(studentCountKey, 86400); // Reset daily

      const studentIdentifier = `Student ${studentNum}`;

      logToFile('📊 Concurrent assessment check', {
        userId,
        concurrentCount,
        studentIdentifier
      });

      // Store assessment initiation in Redis (temporary state)
      const assessmentStateKey = `reading:user:${userId}:current_assessment`;
      await redisService.redis.setex(
        assessmentStateKey,
        3600, // 1 hour expiry
        JSON.stringify({
          sessionId,
          studentIdentifier,
          studentNum,
          concurrentCount,
          initiatedAt: new Date().toISOString()
        })
      );

      // Reviewed copy, not a model call.
      //
      // This used to build a prompt — "write a friendly message in language code
      // X" — and send it to gpt-4o-mini at temperature 0.3, per teacher, per
      // session. Interface text that was non-deterministic, that no reviewer had
      // ever seen, that cost money on every assessment, and that was only
      // hopefully in the requested language because nothing checked.
      //
      // The named variant handles concurrent sessions, where the old prompt could
      // only ASK the model to mention which student it was for.
      const welcomeMessage = studentNum > 1 && studentIdentifier
        ? resolveUx('readingWelcomeNamed', {
            language: userLanguage,
            params: { student: studentIdentifier },
          })
        : resolveUx('readingWelcome', { language: userLanguage });

      // Send welcome + language selection list
      await WhatsAppService.sendMessage(phoneNumber, welcomeMessage);

      // Send language selection list
      const languageList = {
        type: 'list',
        header: {
          type: 'text',
          text: resolveUx('readingPickerHeader', { language: userLanguage })
        },
        body: {
          text: resolveUx('readingPickerBody', { language: userLanguage })
        },
        footer: {
          // Was English-only, like the /language footer before it was fixed. Both
          // are on WhatsApp's 60-character cap; the limits guard covers them.
          text: resolveUx('readingPickerFooter', { language: userLanguage })
        },
        action: {
          button: userLanguage === 'ur' ? 'زبانیں' : 'Languages',
          sections: [
            {
              title: userLanguage === 'ur' ? 'دستیاب زبانیں' : 'Available Languages',
              rows: [
                {
                  id: 'reading_lang_en',
                  title: 'English',
                  description: 'English reading passage'
                },
                {
                  id: 'reading_lang_ur',
                  title: 'اردو (Urdu)',
                  description: 'Urdu reading passage'
                }
              ]
            }
          ]
        }
      };

      await WhatsAppService.sendInteractiveMessage(phoneNumber, languageList);

      // one write, keyed on the teacher.
      //
      // This replaces ~85 lines of insert-or-update against `conversations`: query
      // the newest row for the session, UPDATE it if found, otherwise INSERT a
      // synthetic role:'system' row purely to carry a state string. That put
      // conversational state on the append-only message log, invented fake messages
      // to hold it, and scoped it to a session that rotates after 30 minutes idle.
      //
      // 1 hour: she is picking a language from a list that is on screen right now.
      await ConversationState.setState(userId, {
        flow: 'reading',
        step: 'AWAITING_READING_LANGUAGE',
        payload: { sessionId, studentIdentifier },
        ttlSeconds: 3600,
      });

      logToFile('✅ Reading assessment initiated - awaiting language selection', {
        userId,
        studentIdentifier,
      });

      return { success: true, studentIdentifier };

    } catch (error) {
      logToFile('❌ Error initiating reading assessment', {
        userId,
        error: error.message,
        stack: error.stack
      });
      throw error;
    }
  }

  /**
   * Handle language selection
   * Send grade level selection buttons
   */
  static async handleLanguageSelection(userId, sessionId, phoneNumber, language, userLanguage = 'en') {
    try {
      logToFile('🌐 Language selected for reading assessment', { userId, language });

      // Update Redis state
      const assessmentStateKey = `reading:user:${userId}:current_assessment`;
      const stateData = await redisService.redis.get(assessmentStateKey);

      if (!stateData) {
        throw new Error('Assessment state not found - please start again with /reading test');
      }

      const state = JSON.parse(stateData);
      state.passageLanguage = language;

      await redisService.redis.setex(
        assessmentStateKey,
        3600,
        JSON.stringify(state)
      );

      // Send grade level selection
      const gradeLevelPrompt = `Generate a brief message in language code "${userLanguage}" asking the teacher to select the student's grade/reading level. Use 1-2 sentences. NO markdown.`;

      const gradeResponse = await openai.chat.completions.create({
        model: 'gpt-6-luna',
        job: 'reading.assessLanguage',
        messages: [{ role: 'user', content: gradeLevelPrompt }],
        temperature: 0.3,
        max_tokens: 4100 // v106: gpt-6-luna reasons before it writes, so the old limit plus room for that (bd-lk7e3f.32.14.4)
      });

      const gradeMessage = gradeResponse.choices[0].message.content.trim();
      if (!gradeMessage) throw new Error('reading.assessLanguage: empty reply'); // v106: an empty reply takes the failure path, not a blank message

      await WhatsAppService.sendMessage(phoneNumber, gradeMessage);

      // Send grade level list (supports up to 10 rows)
      const gradeList = {
        type: 'list',
        header: {
          type: 'text',
          text: userLanguage === 'ur' ? 'گریڈ منتخب کریں' : 'Select Grade Level'
        },
        body: {
          text: userLanguage === 'ur'
            ? 'طالب علم کی پڑھنے کی سطح منتخب کریں:'
            : 'Select the student\'s reading level:'
        },
        footer: {
          text: 'Choose the best match'
        },
        action: {
          button: userLanguage === 'ur' ? 'سطحیں' : 'Levels',
          sections: [
            {
              title: userLanguage === 'ur' ? 'ابتدائی سطح' : 'Beginner Levels',
              rows: [
                {
                  id: 'reading_grade_0',
                  title: userLanguage === 'ur' ? 'حروف/آوازیں' : 'Letters/Sounds',
                  description: userLanguage === 'ur' ? 'ابتدائی (EY)' : 'Pre-reading (EY)'
                },
                {
                  id: 'reading_grade_1',
                  title: userLanguage === 'ur' ? 'الفاظ' : 'Words',
                  description: userLanguage === 'ur' ? 'گریڈ 1' : 'Grade 1'
                },
                {
                  id: 'reading_grade_2',
                  title: userLanguage === 'ur' ? 'جملے' : 'Sentences',
                  description: userLanguage === 'ur' ? 'گریڈ 1-2' : 'Grade 1-2'
                }
              ]
            },
            {
              title: userLanguage === 'ur' ? 'اعلیٰ سطح' : 'Advanced Levels',
              rows: [
                {
                  id: 'reading_grade_3',
                  title: userLanguage === 'ur' ? 'پیراگراف' : 'Paragraph',
                  description: userLanguage === 'ur' ? 'گریڈ 2-3' : 'Grade 2-3'
                },
                {
                  id: 'reading_grade_4',
                  title: userLanguage === 'ur' ? 'کہانی' : 'Story',
                  description: userLanguage === 'ur' ? 'گریڈ 3-5' : 'Grade 3-5'
                }
              ]
            }
          ]
        }
      };

      await WhatsAppService.sendInteractiveMessage(phoneNumber, gradeList);

      // one write, keyed on the teacher. Was an unbounded UPDATE on
      // `conversations` matching user_id + session_id, so it rewrote EVERY message
      // row in the session to carry a state string. She is picking a grade from a list already on screen.
      await ConversationState.setState(userId, {
        flow: 'reading',
        step: 'AWAITING_READING_GRADE',
        payload: { sessionId, language },
        ttlSeconds: 3600,
      });

      logToFile('✅ Language selected - awaiting grade level', {
        userId,
        language,
      });

      return { success: true };

    } catch (error) {
      logToFile('❌ Error handling language selection', {
        userId,
        error: error.message,
        stack: error.stack
      });
      throw error;
    }
  }

  /**
   * Handle grade level selection
   * Generate passage and create assessment record
   */
  static async handleGradeSelection(userId, sessionId, phoneNumber, gradeLevel, userLanguage = 'en') {
    try {
      logToFile('📊 Grade level selected for reading assessment', { userId, gradeLevel });

      // Get assessment state from Redis
      const assessmentStateKey = `reading:user:${userId}:current_assessment`;
      const stateData = await redisService.redis.get(assessmentStateKey);

      if (!stateData) {
        throw new Error('Assessment state not found - please start again with /reading test');
      }

      const state = JSON.parse(stateData);
      const passageLanguage = state.passageLanguage;
      const studentIdentifier = state.studentIdentifier;

      // Map grade level to passage type
      // Changed words from 30 to 14 for 2-column layout
      // Changed letters from 20 to 14 for 3x4+2 grid layout
      const gradeMap = {
        0: { type: 'letters', wordCount: 14, grade: 0 },
        1: { type: 'words', wordCount: 14, grade: 1 },
        2: { type: 'sentences', wordCount: 50, grade: 2 },
        3: { type: 'paragraph', wordCount: 80, grade: 2 },
        4: { type: 'story', wordCount: 120, grade: 3 }
      };

      const passageConfig = gradeMap[gradeLevel];

      // Create assessment record in database
      const { data: assessment, error: createError } = await supabase
        .from('reading_assessments')
        .insert({
          user_id: userId,
          session_id: sessionId,
          student_identifier: studentIdentifier,
          student_number: state.studentNum,
          concurrent_session_count: state.concurrentCount,
          redis_session_key: assessmentStateKey,
          grade_level: passageConfig.grade,
          language: passageLanguage,
          passage_type: passageConfig.type,
          passage_text: '', // Will be filled by passage generation
          passage_word_count: passageConfig.wordCount,
          status: 'pending',
          is_second_language: passageLanguage === 'ur' // Default true for Urdu (93% L2)
        })
        .select()
        .single();

      if (createError) {
        throw createError;
      }

      logToFile('✅ Assessment record created', {
        assessmentId: assessment.id,
        userId,
        studentIdentifier
      });

      // Send "generating passage" message
      const generatingPrompt = `Generate a brief message in language code "${userLanguage}" saying:
1. We're generating a ${passageConfig.type} passage for them
2. This will take 10-20 seconds
3. Use 1-2 sentences, friendly tone
4. NO markdown`;

      const generatingResponse = await openai.chat.completions.create({
        model: 'gpt-6-luna',
        job: 'reading.assessGrade',
        messages: [{ role: 'user', content: generatingPrompt }],
        temperature: 0.3,
        max_tokens: 4080 // v106: gpt-6-luna reasons before it writes, so the old limit plus room for that (bd-lk7e3f.32.14.4)
      });

      const generatingMessage = generatingResponse.choices[0].message.content.trim();
      if (!generatingMessage) throw new Error('reading.assessGrade: empty reply'); // v106: an empty reply takes the failure path, not a blank message

      await WhatsAppService.sendMessage(phoneNumber, generatingMessage);

      // Queue passage generation (will be handled by passage generation service)
      // For now, we'll call it directly (TODO: move to BullMQ worker)
      const PassageGenerationService = require('./reading/passage-generation.service');
      await PassageGenerationService.generateAndSendPassage(
        assessment.id,
        userId,
        phoneNumber,
        passageLanguage,
        passageConfig,
        userLanguage
      );

      // one write, keyed on the teacher. Was an unbounded UPDATE on
      // `conversations` matching user_id + session_id, so it rewrote EVERY message
      // row in the session to carry a state string. Six hours: she has to find the child and record them.
      await ConversationState.setState(userId, {
        flow: 'reading',
        step: 'AWAITING_READING_AUDIO',
        payload: { sessionId },
        ttlSeconds: 21600,
      });

      logToFile('✅ Passage generation initiated', {
        assessmentId: assessment.id,
      });

      return { success: true, assessmentId: assessment.id };

    } catch (error) {
      logToFile('❌ Error handling grade selection', {
        userId,
        error: error.message,
        stack: error.stack
      });
      throw error;
    }
  }

  /**
   * Handle audio receipt
   * Queue assessment analysis job
   */
  static async handleAudioReceipt(userId, sessionId, phoneNumber, audioData, userLanguage = 'en') {
    try {
      logToFile('🎤 Audio received for reading assessment', { userId });

      // FIX 3: Find active assessment with row-level locking
      // First, get the assessment ID without locking (only assessments from last 30 minutes)
      const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();

      const { data: assessments, error: findError } = await supabase
        .from('reading_assessments')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'passage_generated')
        .gte('created_at', thirtyMinutesAgo)
        .order('created_at', { ascending: false })
        .limit(1);

      if (findError || !assessments || assessments.length === 0) {
        logToFile('❌ No active assessment found for user', { userId, error: findError?.message });
        throw new Error('No active assessment found');
      }

      const assessmentId = assessments[0].id;

      // Acquire row-level lock using database function
      logToFile('🔒 Attempting to acquire assessment lock', { assessmentId, userId });

      const { data: lockResult, error: lockError } = await supabase
        .rpc('acquire_assessment_lock', {
          p_assessment_id: assessmentId,
          p_expected_status: 'passage_generated'
        });

      if (lockError) {
        logToFile('❌ Error calling acquire_assessment_lock function', {
          assessmentId,
          error: lockError.message,
          code: lockError.code
        });
        throw new Error(`Failed to acquire lock: ${lockError.message}`);
      }

      // Check if lock was acquired
      const lockData = lockResult && lockResult.length > 0 ? lockResult[0] : null;

      if (!lockData || !lockData.locked) {
        const errorMsg = lockData?.error_message || 'Unknown lock acquisition error';
        logToFile('🚫 Assessment lock not acquired', {
          assessmentId,
          userId,
          errorMessage: errorMsg,
          reason: errorMsg.includes('locked by another worker') ? 'concurrent_processing' :
                  errorMsg.includes('Status mismatch') ? 'status_changed' :
                  errorMsg.includes('too old') ? 'assessment_expired' :
                  'unknown'
        });

        // Send user-friendly error message
        const errorMessages = {
          en: "This reading assessment is already being processed or has expired. Please start a new assessment with /reading test",
          ur: "یہ reading assessment پہلے سے پروسیس ہو رہی ہے یا ختم ہو گئی ہے۔ براہ کرم \u2066/reading test\u2069 کے ساتھ نیا assessment شروع کریں",
          ar: "هذا التقييم القرائي قيد المعالجة بالفعل أو انتهت صلاحيته. يرجى بدء تقييم جديد باستخدام \u2066/reading test\u2069",
          es: "Esta evaluación de lectura ya está siendo procesada o ha caducado. Por favor, inicia una nueva evaluación con /reading test"
        };

        const userErrorMessage = errorMessages[userLanguage] || errorMessages.en;
        await WhatsAppService.sendMessage(phoneNumber, userErrorMessage);

        throw new Error(`Lock acquisition failed: ${errorMsg}`);
      }

      // Lock acquired successfully - extract assessment data from JSONB
      const assessment = lockData.assessment_data;
      logToFile('✅ Assessment lock acquired successfully', {
        assessmentId: assessment.id,
        userId,
        studentIdentifier: assessment.student_identifier,
        assessmentAge: Math.round((Date.now() - new Date(assessment.created_at).getTime()) / 60000) + ' minutes'
      });

      // Update assessment with audio info
      const { error: updateError } = await supabase
        .from('reading_assessments')
        .update({
          audio_url: audioData.url,
          audio_duration_seconds: audioData.duration,
          audio_format: audioData.format,
          audio_size_bytes: audioData.sizeBytes,
          audio_uploaded_at: new Date().toISOString(),
          status: 'audio_received'
        })
        .eq('id', assessment.id);

      if (updateError) {
        throw updateError;
      }

      logToFile('✅ Audio info stored', { assessmentId: assessment.id });

      // Send "analyzing" message
      const analyzingPrompt = `Generate a brief message in language code "${userLanguage}" saying:
1. We received the audio
2. We're analyzing ${assessment.student_identifier}'s reading
3. This will take 3-5 minutes
4. Use friendly, encouraging tone
5. NO markdown`;

      const analyzingResponse = await openai.chat.completions.create({
        model: 'gpt-6-luna',
        job: 'reading.assessAudio',
        messages: [{ role: 'user', content: analyzingPrompt }],
        temperature: 0.3,
        max_tokens: 4100 // v106: gpt-6-luna reasons before it writes, so the old limit plus room for that (bd-lk7e3f.32.14.4)
      });

      const analyzingMessage = analyzingResponse.choices[0].message.content.trim();
      if (!analyzingMessage) throw new Error('reading.assessAudio: empty reply'); // v106: an empty reply takes the failure path, not a blank message

      await WhatsAppService.sendMessage(phoneNumber, analyzingMessage);

      // Queue analysis job (TODO: move to BullMQ worker)
      const AnalysisService = require('./reading/analysis.service');
      await AnalysisService.queueAnalysis(assessment.id, userId, phoneNumber, userLanguage);

      logToFile('✅ Analysis job queued', { assessmentId: assessment.id });

      return { success: true, assessmentId: assessment.id };

    } catch (error) {
      logToFile('❌ Error handling audio receipt', {
        userId,
        error: error.message,
        stack: error.stack
      });
      throw error;
    }
  }
}

module.exports = ReadingAssessmentService;
