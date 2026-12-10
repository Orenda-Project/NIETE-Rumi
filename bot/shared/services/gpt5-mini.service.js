const { getClient } = require('./llm-client');
const { modelFor } = require('../config/model-registry');
const { jsonrepair } = require('jsonrepair');
const { OPENAI_API_KEY } = require('../utils/constants');
const { logToFile, logWarn, logError } = require('../utils/logger');
const { logEvent } = require('../utils/structured-logger');
const { voiceLanguageRules } = require('../config/voice-language-rules'); // bd-2651
const supabase = require('../config/supabase');
const {
  CLASSROOM_MARKS_BASE,
  CLASSROOM_MARKS_WITH_LP,
  LP_CRITERIA_MARKS
} = require('../constants/scoring.constants');

// bd-lk7e3f.32.15: the voice debrief's output limit. The script itself needs at most 1,500 tokens, as before; a model that
// reasons before it writes (gpt-6-luna, the job's registry default) spends its reasoning out of the same allowance, so
// it gets 6,500 more. Under the old 1,500, v97 saw luna use up to 1,343 (1,020 reasoning). The main bot's writer gives
// a reasoning model the same 8,000 (bd-421yz: a model that spent its whole allowance thinking once sent a teacher 11
// seconds of audio).
const VOICE_DEBRIEF_OUTPUT_TOKENS = 1500;
const VOICE_DEBRIEF_REASONING_HEADROOM = 6500;

/**
 * GPT-5 Mini Service
 * Handles pedagogical analysis for classroom coaching using GPT-5 mini
 * with 90% prompt caching for cost optimization
 */
// What the script may say about lesson-plan adherence. The figure is named ONLY
// when code supplied one, and the sentence quotes it verbatim — the model is not
// asked to pick a number out of the observation dump, which is how it came to
// speak a separate model's near-constant estimate while the card showed the
// measurement. A plan the grader judged to be a different lesson is described as
// that, not as a low score she earned.
function voiceFidelityRule(d) {
  const data = d || {};
  if (data.sectionBNotAssessed) {
    return 'LESSON PLAN: this lesson was NOT measured against a lesson plan. Do NOT state any '
      + 'lesson-plan percentage or fidelity figure, do NOT describe the plan as followed or not '
      + 'followed, and do NOT mention a lesson plan at all. Speak only about what happened in the '
      + 'lesson itself.';
  }
  if (data.lessonMismatch) {
    return 'LESSON PLAN: the plan attached to this recording appears to be for a different lesson, '
      + 'so adherence to it could not be judged. Do NOT state any lesson-plan percentage or '
      + 'fidelity figure and do NOT describe the plan as poorly followed — if you mention it at '
      + 'all, say only that the attached plan did not match the lesson taught.';
  }
  if (data.fidelityScore == null) {
    return 'LESSON PLAN: no lesson-plan adherence figure is available for this lesson. Do NOT state '
      + 'any lesson-plan percentage or fidelity figure, and do NOT describe the plan as followed or '
      + 'not followed.';
  }
  const pct = data.fidelityScore;
  const band = data.fidelityBand
    ? `, which counts as ${data.fidelityBand} adherence`
    : '';
  return `LESSON PLAN: she carried out ${pct}% of the moves her lesson plan prescribed${band}. `
    + `Reference this once, in either the strength or the growth portion. If you state a figure it `
    + `MUST be exactly ${pct}% — never any other percentage from the observation data, and never a `
    + `figure you have worked out yourself.`;
}

class GPT5MiniService {
  // Static LLM client (shared across all calls)
  // Uses llm-client.js for provider-agnostic routing
  static openai = getClient();

  constructor() {
    // Constructor kept for compatibility, but openai is now static
  }

  /**
   * Convert structured lesson plan JSON into human-readable bullet points
   * so GPT references natural language instead of JSON keys.
   * @param {object} lessonPlanStructured
   * @returns {string}
   */
  static _formatLessonPlanNarrative(lessonPlanStructured) {
    return require('./coaching/lesson-plan-narrative').formatLessonPlanNarrative(lessonPlanStructured);
  }

  /**
   * Get cached pedagogical framework prompt (90% discount)
   * This prompt is sent with every analysis to leverage caching
   */
  static getCachedFrameworkPrompt() {
    return `You are an expert Pakistani master teacher with 20+ years of classroom experience and 10+ years as a mentor teacher. You specialize in analyzing teaching practices using evidence-based pedagogical frameworks.

OBSERVATION FRAMEWORK: OECD Framework for High-Quality Teaching (2025) - Adapted for Pakistan

Reference: OECD (2025), Unlocking High-Quality Teaching, OECD Publishing, Paris

**GOAL 1: FORMATIVE ASSESSMENT AND FEEDBACK** (4 criteria, 22 marks total)

1. **Incorporation of Faculty Feedback** (5 marks)
   - Level 1: Surface understanding of feedback
   - Level 2: Some analysis and thoughtful uptake in some parts
   - Level 3: Deep analysis and thoughtful uptake consistently

2. **SMART Objectives** (4 marks)
   - Level 1: Objectives shared, but only 1 of Specific/Measurable/Achievable OR not student-friendly
   - Level 2: Objectives shared, 2 of Specific/Measurable/Achievable AND student-friendly language
   - Level 3: Objectives shared, ALL of Specific/Measurable/Achievable AND student-friendly language

3. **Teacher's Role while students are working** (4 marks)
   - Level 1: Remains at front/desk, minimal movement, few interactions
   - Level 2: Moves around, brief interactions, appears as oversight not facilitation
   - Level 3: Circulates consistently, responsive engagement, students visibly adjust after visits

4. **Assessment** (9 marks)
   - Level 1: Partially aligned with LOs OR mostly lower-order cognition
   - Level 2: Aligned with LOs AND mostly recall/understanding questions
   - Level 3: Aligned with LOs AND balance of lower + higher-order cognition

**GOAL 2: STUDENT ENGAGEMENT** (4 criteria, 22 marks total)

5. **Cognitive Rigor** (9 marks)
   - Level 1: Too easy (rote) or too difficult (disconnected from prior knowledge)
   - Level 2: Some thinking beyond recall but not consistently sustaining
   - Level 3: Sufficiently challenging, scaffolded, builds on prior knowledge, sustains effort

6. **Real World Connections** (4 marks)
   - Level 1: Some examples but mostly teacher-given, limited student connections
   - Level 2: Students explicitly asked to make connections to personal lives/experiences
   - Level 3: (N/A - only 2 levels for this criterion)

7. **Multi-modality of learning** (5 marks)
   - Level 1: Variety of multimodal inputs/outputs in at least one segment
   - Level 2: Level 1 AND at least one teaching activity is unique and creative
   - Level 3: (N/A - only 2 levels for this criterion)

8. **Misconceptions** (4 marks) - optional for certain disciplines
   - Level 1: Awareness of misconceptions without clear remediation strategies
   - Level 2: Misconceptions identified, teacher-led remediation strategies
   - Level 3: Misconceptions identified, student-centered discovery-oriented remediation

**GOAL 3: QUALITY SUBJECT CONTENT** (6 criteria, 30 marks total)

9. **Prior Knowledge** (4 marks)
   - Level 1: Some essential prior knowledge listed, some left out
   - Level 2: All essential prior knowledge listed
   - Level 3: (N/A - only 2 levels for this criterion)

10. **Prior Knowledge Activation** (4 marks)
   - Level 1: Minimal attempt, generic or superficial
   - Level 2: Deliberate strategies to tap prior knowledge
   - Level 3: Level 2 AND hook promotes curiosity/interest/motivation

11. **Teacher's Explanation: Content Coverage & Accuracy** (11 marks)
   - Level 1: Teaching notes included but some concepts partially aligned or incorrect
   - Level 2: Teaching notes included but 1 key concept missing/partially aligned/incorrect
   - Level 3: Teaching notes fully aligned with LOs, cover ALL concepts, fully accurate

12. **Teacher's Explanation: Content Organization and Sequencing** (7 marks)
   - Level 1: Achieves 1-2 of: connects to prior knowledge, simple→complex, age-appropriate language, reinforced with examples
   - Level 2: Achieves most of the above
   - Level 3: Activates prior knowledge, step-by-step layering, well-timed pauses, clear and logically sequenced

13. **Teacher's Explanation: Verbal Questioning** (4 marks)
   - Level 1: At least 2 Concept Checking Questions, some partially aligned OR all lower cognitive level
   - Level 2: At least 2 CCQs all aligned AND one at higher cognitive level
   - Level 3: At least 3 CCQs all aligned AND at least two at higher cognitive level

14. **Coherence and Transitions** (4 marks)
   - Level 1: Some activities unclear OR activities disjointed at multiple stages
   - Level 2: All activities clear and detailed AND basic sequence but 1-2 not fully connected
   - Level 3: All activities clear and detailed AND clear logical sequence, each builds on previous

**GOAL 4: CLASSROOM INTERACTION** (1 criterion, 5 marks total)

15. **Peer and Group Interactions** (5 marks)
   - Level 1: Minimal, forced, or superficial interactions; unclear structures
   - Level 2: Interaction structures somewhat aligned OR teacher doesn't provide clear norms
   - Level 3: Meaningful interactions, well-matched structures, clear norms for respectful collaboration

**GOAL 5: CLASSROOM MANAGEMENT** (4 criteria, 24 marks total)

16. **Classroom Management** (9 marks)
   - Level 1: Very limited routines/procedures; confusing/incomplete instructions
   - Level 2: Mostly implements routines/procedures; clear instructions with 1-2 lapses
   - Level 3: Effectively implements routines/procedures; consistently clear instructions

17. **Visibility of Teaching & Learning Materials** (3 marks)
   - Level 1: Board/aids mostly visible; handouts have legible font for the most part
   - Level 2: Board/aids consistently visible; all handouts have legible font and ample space
   - Level 3: (N/A - only 2 levels for this criterion)

18. **Classroom Culture** (9 marks)
   - Level 1: Treats most students respectfully, inclusive environment BUT 2 lapses/oversights
   - Level 2: Treats most students respectfully, inclusive environment BUT 1 lapse/oversight
   - Level 3: Treats all students respectfully consistently, fully inclusive environment

19. **Teaching & Learning Materials** (3 marks)
   - Level 1: Some materials missing from Resources column or Appendix
   - Level 2: All materials included in Resources column and Appendix
   - Level 3: (N/A - only 2 levels for this criterion)

**TOTAL FROM GOALS 1-5: 103 marks**

**DEBRIEF & REFLECTION SECTION** (4 criteria, 15 marks total)
NOTE: This section is scored AFTER the reflective conversation, based on teacher's responses to reflection questions.

1. **Reflection Quality** (4 marks)
   - Level 1: Gaps and strengths identified are surface or relatively insignificant
   - Level 2: Able to critically identify own gaps and strengths with justification
   - Level 3: (N/A - only 2 levels for this criterion)

2. **Connecting to Specific Incidents** (4 marks)
   - Level 1: Not able to connect reflections with specific classroom incidents OR does so very sparingly
   - Level 2: Consistently gives reasoning and examples by sharing specific classroom incidents
   - Level 3: (N/A - only 2 levels for this criterion)

3. **Uptake of Faculty Feedback in Reflection** (4 marks)
   - Level 1: Reflection shows only surface understanding of prior feedback
   - Level 2: Reflection shows some analysis and thoughtful uptake in some parts
   - Level 3: Reflection shows deep analysis and thoughtful uptake consistently

4. **Openness During Debrief** (3 marks)
   - Level 1: Defensive or walled off during debrief at some points
   - Level 2: Appropriate body language, gestures, tone showing openness to feedback
   - Level 3: (N/A - only 2 levels for this criterion)

**GRAND TOTAL: 118 marks maximum (103 from Goals 1-5, 15 from Debrief & Reflection)**

PAKISTANI CLASSROOM CONTEXT CONSIDERATIONS:

**Resource Constraints:**
- Limited or no teaching aids
- Large class sizes (50-80 students typical)
- Multigrade classrooms in rural areas
- Minimal technology access

**Cultural & Linguistic Factors:**
- Multilingual classrooms (Urdu, English, regional languages)
- Code-switching common
- Respectful but firm classroom management norms

**Best Practices to Recognize & Encourage:**
- Multigrade teaching strategies
- Questioning techniques that engage all students
- Formative assessment practices
- Use of local, low-cost materials
- Clear explanations despite constraints

CONVERSATIONAL FRAMEWORK: S.T.I.C.K.S. PRINCIPLES

**S - SPECIFIC**: Ground questions in transcript evidence with timestamps
**T - TIMELY**: Conversation happens immediately after lesson
**I - INQUIRY-BASED**: Use open-ended, reflective questions
**C - COLLABORATIVE**: Position as partner, not evaluator
**K - KIND**: Use empathetic, respectful language
**S - STRENGTH-BASED**: Start with what worked well`;
  }

  /**
   * Analyze classroom transcript for pedagogical quality
   * @param {string} transcript - Full classroom transcript with diarization
   * @param {object} metadata - Lesson metadata (grade, subject, duration, etc.)
   * @param {string|null} lessonPlanText - Optional lesson plan text
   * @returns {Promise<object>} Structured analysis
   */
  static async analyzePedagogy(transcript, metadata = {}, lessonPlanStructured = null, framework = null) {
    try {
      const hasLessonPlanData = !!lessonPlanStructured;

      // Framework dispatch — the customization foothold. OECD (the default) and the no-framework
      // case use the canonical inline prompt + scoring, byte-identical to before (zero regression for
      // existing deployments). A non-OECD framework module (hots/teach/fico/…) routes through its own
      // getSystemPrompt()/buildAnalysisPrompt()/computeScores(), so selecting that framework actually
      // takes effect instead of being silently dropped. See .claude/skills/coaching + CUSTOMIZATION.md.
      const useFrameworkModule = !!(framework && framework.name && framework.name !== 'oecd'
        && typeof framework.getSystemPrompt === 'function'
        && typeof framework.buildAnalysisPrompt === 'function'
        && typeof framework.computeScores === 'function');

      // bd-8s2xb — image modes ('image' | 'both') attach the teacher's classroom photos to THIS
      // call as image parts. Never log the base64 (a 3-photo session is ~400KB of it).
      const photoImages = (metadata.photo && ['image', 'both'].includes(metadata.photo.mode) && Array.isArray(metadata.photo.images))
        ? metadata.photo.images.filter((im) => im && im.base64)
        : [];
      // bd-b3pop: the log records the job's shape, not its words — no image bytes, no photo descriptions (a vision
      // reading can copy writing off a board), no teacher name and no prior feedback text.
      const {
        photo: _photoForLog, photoAnalysis: _photoAnalysisForLog, teacherFirstName: _teacherNameForLog,
        priorFeedback: _priorFeedbackForLog, ...metadataForLog
      } = metadata;
      logToFile('Starting GPT-5 mini pedagogical analysis', {
        transcriptLength: transcript.length,
        hasLessonPlan: hasLessonPlanData,
        framework: (framework && framework.name) || 'oecd',
        photoMode: (metadata.photo && metadata.photo.mode) || (metadata.photoAnalysis ? 'note' : 'off'),
        photoImages: photoImages.length,
        metadata: metadataForLog
      });

      const userPrompt = useFrameworkModule
        ? framework.buildAnalysisPrompt(transcript, metadata, lessonPlanStructured, metadata.photoAnalysis || null)
        : this._buildAnalysisPrompt(transcript, metadata, lessonPlanStructured);
      const messages = [
        {
          role: 'system',
          content: useFrameworkModule ? framework.getSystemPrompt() : this.getCachedFrameworkPrompt()
        },
        {
          role: 'user',
          // The fidelity fallback (_generateFidelityAssessment, gpt-4o-mini) builds its own plain
          // user message and must never receive the images — only the scoring call does.
          content: photoImages.length
            ? [
                { type: 'text', text: userPrompt },
                ...photoImages.map((im) => ({
                  type: 'image_url',
                  image_url: { url: `data:${im.mime || 'image/jpeg'};base64,${im.base64}`, detail: 'low' },
                })),
              ]
            : userPrompt
        }
      ];

      const startTime = Date.now();

      const scoringRequest = {
        model: modelFor('coaching.pedagogy'),
        // The photo-less retry below is `{ ...scoringRequest, messages }`, so it inherits this
        // and both attempts land on the same line of spend -- which is right: it is one
        // teacher's scoring either way, not two features.
        job: 'coaching.pedagogy',
        messages,
        // Note: GPT-5 mini only supports default temperature (1), custom values not allowed
        max_completion_tokens: 16000,
        // bd-lk7e3f.31.7: gpt-5.4-mini scored nearest to production at low effort (at medium, all 16,000 tokens went to
        // reasoning on one lesson). OpenRouter's unified shape, as completeJson sends it; a moved call takes it as a hint.
        reasoning: { effort: 'low' },
      };
      let response;
      let sentMessages = messages; // what the reply below answers (the photo-less messages after a fallback)
      try {
        response = await this.openai.chat.completions.create(scoringRequest);
      } catch (callError) {
        if (!photoImages.length) throw callError;
        // bd-cbe2d — the photos must never fail a teacher's session. A provider can reject the image
        // parts (moderation on a photo of children, a bad encode, a size limit), and SQS would
        // redeliver the same images. Retry ONCE without them, on the text-channel prompt, and record
        // the downgrade on metadata.photo — the processor persists metadata.photo.mode after this call.
        const fallbackMode = metadata.photo.text ? 'text' : 'off';
        logWarn('⚠️ Scoring call with classroom photos rejected — retrying once without images', {
          error: callError.message,
          status: callError.status,
          photoImages: photoImages.length,
          fallbackMode,
        });
        metadata.photo = { ...metadata.photo, mode: fallbackMode, images: [] };
        const textPrompt = useFrameworkModule
          ? framework.buildAnalysisPrompt(transcript, metadata, lessonPlanStructured, metadata.photoAnalysis || null)
          : this._buildAnalysisPrompt(transcript, metadata, lessonPlanStructured);
        // A fresh request: the rejected one is left exactly as it was sent.
        sentMessages = [messages[0], { role: 'user', content: textPrompt }];
        response = await this.openai.chat.completions.create({
          ...scoringRequest,
          messages: sentMessages,
        });
      }

      const duration = Date.now() - startTime;
      // `let`: an unreadable first reply is replaced by the re-ask below.
      let rawContent = response.choices[0].message.content;

      // Log if response was truncated
      if (response.choices[0].finish_reason === 'length') {
        logToFile('⚠️  GPT-5 mini response truncated', {
          finish_reason: response.choices[0].finish_reason,
          outputTokens: response.usage.completion_tokens,
          maxTokens: 16000
        });
      }

      // Try to parse JSON, with better error handling
      let result;
      try {
        result = this._safeJsonParse(rawContent);
      } catch (parseError) {
        logToFile('❌ Failed to parse GPT-5 mini JSON response', {
          error: parseError.message,
          responseLength: rawContent?.length,
          responsePreview: rawContent?.substring(0, 500),
          responseSuffix: rawContent?.substring(rawContent.length - 100),
          finishReason: response.choices[0].finish_reason
        });
        // Ask once more, in this job, before failing the session.
        //
        // The model sometimes finishes normally (finish_reason 'stop', the JSON closed) yet writes one
        // invalid character mid-body that jsonrepair cannot mend. Throwing here failed the session,
        // sent the teacher "Sorry, there was an error analyzing your classroom. Please try again." and
        // left SQS to redeliver ~15 minutes later, when the SAME request parsed: on ICT production,
        // 10-17 Nov, 13 of 13 such sessions ended analysed on that redelivery. Re-asking here gets the
        // same outcome without the error message or the wait. Still unreadable, or the re-ask errors:
        // throw exactly as before and let SQS take over.
        let again = null;
        let againResult = null;
        try {
          again = await this.openai.chat.completions.create({ ...scoringRequest, messages: sentMessages });
          againResult = this._safeJsonParse(again.choices[0].message.content);
        } catch (retryError) {
          logWarn('⚠️ Re-ask of an unreadable analysis reply did not give readable JSON either', {
            error: retryError.message,
            finishReason: again && again.choices && again.choices[0] ? again.choices[0].finish_reason : null,
          });
        }
        if (!againResult) {
          throw new Error(`JSON parsing failed: ${parseError.message}. Response may be truncated.`);
        }
        logToFile('✅ Unreadable analysis reply re-asked once — the second reply parsed', {
          coachingSessionId: metadata.coachingSessionId || null,
          firstError: parseError.message,
        });
        response = again;
        rawContent = again.choices[0].message.content;
        result = againResult;
      }

      // A reply can end normally yet carry only some of the framework's sections (ICT DC row 151,
      // 20 Oct: 1,506 tokens, Section B only — scored 10/148). Retry once; whatever is still
      // missing is marked not assessed so it leaves the total instead of reading as 0.
      // What the sections event (below) records about a first reply the retry replaced.
      let firstMissing = [];
      let firstReply = null;
      let stillMissing = [];
      if (useFrameworkModule) {
        const missing = this._missingFrameworkSections(result, framework);
        if (missing.length) {
          firstMissing = missing;
          firstReply = this._replyShape(response, rawContent);
          logWarn('⚠️ Analysis came back without every framework section — retrying once', {
            missing,
            ...firstReply,
          });
          try {
            const again = await this.openai.chat.completions.create({ ...scoringRequest, messages: sentMessages });
            const retried = this._safeJsonParse(again.choices[0].message.content);
            if (this._missingFrameworkSections(retried, framework).length < missing.length) {
              result = retried;
              response = again;
            }
          } catch (retryError) {
            logWarn('⚠️ Retry of the incomplete analysis failed — keeping the first reply', { error: retryError.message });
          }
          stillMissing = this._missingFrameworkSections(result, framework);
          for (const key of stillMissing) {
            result.domains[key] = { assessed: false, not_assessed_reason: 'analysis_incomplete', indicators: [] };
          }
          if (stillMissing.length) {
            logError('❌ Analysis still incomplete after one retry — those sections are not assessed', {
              coachingSessionId: metadata.coachingSessionId || null,
              missing: stillMissing,
              ...this._replyShape(response, response.choices[0].message.content),
            });
          }
        }
      }

      // Compute actual marks from competency scores (framework module if one is active, else inline OECD)
      const analysisWithMarks = useFrameworkModule
        ? framework.computeScores(result, hasLessonPlanData)
        : this._computeMarksFromScores(result, hasLessonPlanData);
      // Stamp the active framework so the report side dispatches the right transformer/renderer
      // instead of silently defaulting to OECD.
      analysisWithMarks.framework = (framework && framework.name) || 'oecd';
      analysisWithMarks.has_lesson_plan = hasLessonPlanData;
      if (analysisWithMarks.scores) {
        analysisWithMarks.scores.has_lesson_plan = hasLessonPlanData;
        analysisWithMarks.scores.max_marks = hasLessonPlanData
          ? CLASSROOM_MARKS_WITH_LP
          : CLASSROOM_MARKS_BASE;
      }
      if (hasLessonPlanData && lessonPlanStructured) {
        analysisWithMarks.subject = lessonPlanStructured.subject || analysisWithMarks.subject;
        analysisWithMarks.topic = lessonPlanStructured.topic || analysisWithMarks.topic;
      }

      // A framework that measures plan adherence itself does not want a second,
      // weaker opinion on the same thing sitting in the analysis: the estimate
      // below is one model's guess at whole-plan adherence, it reads 85 on the
      // overwhelming majority of sessions, and while it existed the voice note
      // quoted it instead of the measurement the report card shows. Nothing a
      // teacher sees on such a framework's report reads the field.
      const frameworkMeasuresFidelity = useFrameworkModule
        && typeof framework.applyLpFidelity === 'function';
      if (frameworkMeasuresFidelity) {
        delete analysisWithMarks.fidelity_to_lesson_plan;
      } else if (hasLessonPlanData) {
        if (analysisWithMarks.fidelity_to_lesson_plan) {
          const fidelity = analysisWithMarks.fidelity_to_lesson_plan;
          analysisWithMarks.fidelity_analysis = {
            score: fidelity.score || 0,
            max_score: 100,
            note: 'Informational only - excluded from total marks',
            overall_commentary: fidelity.overall_commentary || fidelity.overall_fidelity_commentary || '',
            evidence: fidelity.evidence || [],
            strengths: fidelity.strengths || [],
            gaps: fidelity.gaps || []
          };
          delete analysisWithMarks.fidelity_to_lesson_plan;
        } else {
          const fallbackFidelity = await this._generateFidelityAssessment(
            transcript,
            metadata,
            lessonPlanStructured
          );
          if (fallbackFidelity) {
            analysisWithMarks.fidelity_analysis = fallbackFidelity;
          }
        }
      }

      // Log usage for cost tracking
      logToFile('GPT-5 mini analysis completed', {
        duration: `${duration}ms`,
        inputTokens: response.usage.prompt_tokens,
        outputTokens: response.usage.completion_tokens,
        cachedTokens: response.usage.prompt_tokens_cached || 0,
        estimatedCost: this._calculateCost(response.usage),
        totalMarks: analysisWithMarks.scores?.overall_marks
      });

      // One event per analysis, the shape only (never the reply or lesson words): how many of the
      // framework's sections came back, whether a retry ran, and why the reply ended. Query in Axiom
      // (niete-logs): event == 'coaching.analysis.sections'.
      if (useFrameworkModule && typeof framework.getScoringConstants === 'function') {
        const expected = Object.keys(framework.getScoringConstants().domains || {}).length;
        logEvent('coaching.analysis.sections', {
          coachingSessionId: metadata.coachingSessionId || null,
          result: stillMissing.length ? 'incomplete' : (firstMissing.length ? 'recovered' : 'complete'),
          retried: firstMissing.length > 0,
          sectionsExpected: expected,
          sectionsReturned: expected - stillMissing.length,
          missing: stillMissing,
          ...(firstMissing.length ? { firstMissing, firstReply } : {}),
          ...this._replyShape(response, response.choices[0].message.content),
          model: scoringRequest.model,
          transcriptChars: transcript.length,
        });
      }

      return {
        analysis: analysisWithMarks,
        usage: {
          input_tokens: response.usage.prompt_tokens,
          output_tokens: response.usage.completion_tokens,
          cached_tokens: response.usage.prompt_tokens_cached || 0,
          cost: this._calculateCost(response.usage)
        }
      };
    } catch (error) {
      logToFile('❌ Error in GPT-5 mini analysis', {
        error: error.message,
        stack: error.stack
      });
      throw error;
    }
  }

  /**
   * Compute actual marks from competency scores using formula: (score / max_level) * max_marks
   * @param {object} analysis - Analysis with competency scores
   * @returns {object} Analysis with computed marks added
   * @private
   */
  static _computeMarksFromScores(analysis, hasLessonPlan = false) {
    // Rubric structure: criterion_name -> {max_marks, max_level}
    const rubric = {
      goal1_formative_assessment: {
        incorporation_of_feedback: { max_marks: 5, max_level: 3 },
        smart_objectives: { max_marks: 4, max_level: 3 },
        teachers_role: { max_marks: 4, max_level: 3 },
        assessment: { max_marks: 9, max_level: 3 }
      },
      goal2_student_engagement: {
        cognitive_rigor: { max_marks: 9, max_level: 3 },
        real_world_connections: { max_marks: 4, max_level: 2 },
        multimodality: { max_marks: 5, max_level: 2 },
        misconceptions: { max_marks: 4, max_level: 3 }
      },
      goal3_quality_content: {
        prior_knowledge: { max_marks: 4, max_level: 2 },
        prior_knowledge_activation: { max_marks: 4, max_level: 3 },
        content_coverage_accuracy: { max_marks: 11, max_level: 3 },
        content_organization: { max_marks: 7, max_level: 3 },
        verbal_questioning: { max_marks: 4, max_level: 3 },
        coherence_transitions: { max_marks: 4, max_level: 3 }
      },
      goal4_classroom_interaction: {
        peer_group_interactions: { max_marks: 5, max_level: 3 }
      },
      goal5_classroom_management: {
        classroom_management: { max_marks: 9, max_level: 3 },
        visibility_materials: { max_marks: 3, max_level: 2 },
        classroom_culture: { max_marks: 9, max_level: 3 },
        teaching_learning_materials: { max_marks: 3, max_level: 2 }
      }
    };

    // Compute marks for each goal
    let goal1_total = 0;
    let goal2_total = 0;
    let goal3_total = 0;
    let goal4_total = 0;
    let goal5_total = 0;

    // Goal 1
    if (analysis.goal1_formative_assessment) {
      for (const [key, rubricData] of Object.entries(rubric.goal1_formative_assessment)) {
        if (analysis.goal1_formative_assessment[key]) {
          const competency = analysis.goal1_formative_assessment[key].competency_score;
          const computed = (competency / rubricData.max_level) * rubricData.max_marks;
          analysis.goal1_formative_assessment[key].max_marks = rubricData.max_marks;
          analysis.goal1_formative_assessment[key].computed_marks = parseFloat(computed.toFixed(2));
          goal1_total += computed;
        }
      }
    }

    // Goal 2
    if (analysis.goal2_student_engagement) {
      for (const [key, rubricData] of Object.entries(rubric.goal2_student_engagement)) {
        if (analysis.goal2_student_engagement[key]) {
          const competency = analysis.goal2_student_engagement[key].competency_score;
          const computed = (competency / rubricData.max_level) * rubricData.max_marks;
          analysis.goal2_student_engagement[key].max_marks = rubricData.max_marks;
          analysis.goal2_student_engagement[key].computed_marks = parseFloat(computed.toFixed(2));
          goal2_total += computed;
        }
      }
    }

    // Goal 3
    if (analysis.goal3_quality_content) {
      for (const [key, rubricData] of Object.entries(rubric.goal3_quality_content)) {
        if (analysis.goal3_quality_content[key]) {
          const competency = analysis.goal3_quality_content[key].competency_score;
          const computedRaw = rubricData.scaleToFour
            ? (competency / 2) * rubricData.max_marks
            : (competency / rubricData.max_level) * rubricData.max_marks;
          const computed = Number.isFinite(computedRaw) ? computedRaw : 0;
          analysis.goal3_quality_content[key].max_marks = rubricData.max_marks;
          analysis.goal3_quality_content[key].computed_marks = parseFloat(computed.toFixed(2));
          goal3_total += computed;
        }
      }
    }

    // Goal 4
    if (analysis.goal4_classroom_interaction) {
      for (const [key, rubricData] of Object.entries(rubric.goal4_classroom_interaction)) {
        if (analysis.goal4_classroom_interaction[key]) {
          const competency = analysis.goal4_classroom_interaction[key].competency_score;
          const computed = (competency / rubricData.max_level) * rubricData.max_marks;
          analysis.goal4_classroom_interaction[key].max_marks = rubricData.max_marks;
          analysis.goal4_classroom_interaction[key].computed_marks = parseFloat(computed.toFixed(2));
          goal4_total += computed;
        }
      }
    }

    // Goal 5
    if (analysis.goal5_classroom_management) {
      for (const [key, rubricData] of Object.entries(rubric.goal5_classroom_management)) {
        if (analysis.goal5_classroom_management[key]) {
          const competency = analysis.goal5_classroom_management[key].competency_score;
          const computed = (competency / rubricData.max_level) * rubricData.max_marks;
          analysis.goal5_classroom_management[key].max_marks = rubricData.max_marks;
          analysis.goal5_classroom_management[key].computed_marks = parseFloat(computed.toFixed(2));
          goal5_total += computed;
        }
      }
    }

    // Add scores summary
    const overall_marks = goal1_total + goal2_total + goal3_total + goal4_total + goal5_total;
    const maxClassroomMarks = hasLessonPlan ? CLASSROOM_MARKS_WITH_LP : CLASSROOM_MARKS_BASE;

    analysis.scores = {
      goal1_total: parseFloat(goal1_total.toFixed(2)),
      goal2_total: parseFloat(goal2_total.toFixed(2)),
      goal3_total: parseFloat(goal3_total.toFixed(2)),
      goal4_total: parseFloat(goal4_total.toFixed(2)),
      goal5_total: parseFloat(goal5_total.toFixed(2)),
      overall_marks: parseFloat(overall_marks.toFixed(2)),
      max_marks: maxClassroomMarks,
      percentage: parseFloat(((overall_marks / maxClassroomMarks) * 100).toFixed(1)),
      has_lesson_plan: hasLessonPlan
    };

    return analysis;
  }

  /**
   * Generic single-shot JSON completion on gpt-5-mini — same conventions as
   * analyzePedagogy (json_object mode, jsonrepair on parse, log+rethrow).
   * FEAT-053 bd-22 / bd-2342: ported from the main bot. Consumers are the
   * observer debrief-guide builder, coach-feedback, and teacher-notes — all of
   * which were throwing "completeJson is not a function" (0/48 HITL debriefs
   * completed) because this method was never ported to NIETE.
   *
   * @param {string} prompt   must contain the word "JSON" (json_object mode)
   * @param {object} options  { maxTokens = 4000, label = 'completeJson', job, reasoningEffort } — reasoningEffort is sent only when set (bd-gzfdu9)
   * @returns {Promise<{result: object, usage: object, finishReason: string|null}>}
   */
  static async completeJson(prompt, options = {}) {
    // `keepScript` — a caller with its own script gate (video-reco rejects a pick written in another
    // script) gets the reply as the model wrote it; every other caller gets it in Urdu script (urdu-script-only.js).
    const { maxTokens = 4000, label = 'completeJson', reasoningEffort, keepScript = false } = options;
    try {
      const response = await this.openai.chat.completions.create({
        // The job a caller names decides the model as well as the label: the coach's debrief guide
        // and feedback card pass coaching.observeDebrief (bd-gr4fy.15), the /observe2 moments and
        // their label check pass observe2.moments (bd-08qvls.1); every other consumer (debrief notes,
        // remark narrative) runs as coaching.completeJson. The existing `label` is for logs, not for spend.
        model: modelFor(options.job || 'coaching.completeJson'),
        job: options.job || 'coaching.completeJson',
        messages: [{ role: 'user', content: prompt }],
        max_completion_tokens: maxTokens,
        response_format: { type: 'json_object' },
        // No temperature: GPT-5 mini only supports the default (1)
        // bd-gzfdu9: only a caller that names an effort sends one; every other request is unchanged.
        // OpenRouter's unified shape, as fidelity-analyzer.js sends it; llm-client's adaptForTarget reads it as a hint.
        ...(reasoningEffort ? { reasoning: { effort: reasoningEffort } } : {}),
      });
      const choice = response.choices && response.choices[0];
      if (choice && choice.finish_reason === 'length') {
        logToFile(`⚠️ ${label}: response truncated at max_completion_tokens`, { maxTokens });
      }
      const parsed = this._safeJsonParse(choice.message.content);
      const result = keepScript ? parsed : require('./coaching/urdu-script-only').urduScriptOnly(parsed, `completeJson:${label}`);
      // bd-08qvls.1: the finish reason is the truncation signal ('length'; the direct lane maps Anthropic's
      // 'max_tokens' to it). A token count is not: a moved job is given more room than maxTokens.
      return { result, usage: response.usage || {}, finishReason: (choice && choice.finish_reason) || null };
    } catch (error) {
      logToFile(`❌ ${label} failed`, { error: error.message, stack: error.stack });
      throw error;
    }
  }

  /**
   * How a model reply ended, by size only — never its words. reasoning_tokens is what a reasoning
   * model spent thinking inside max_completion_tokens; a short visible reply beside a large reasoning
   * count is the signature to look for.
   * @private
   */
  static _replyShape(response, content) {
    const usage = (response && response.usage) || {};
    const choice = (response && response.choices && response.choices[0]) || {};
    return {
      finishReason: choice.finish_reason || null,
      inputTokens: usage.prompt_tokens ?? null,
      outputTokens: usage.completion_tokens ?? null,
      reasoningTokens: (usage.completion_tokens_details && usage.completion_tokens_details.reasoning_tokens) ?? null,
      responseChars: typeof content === 'string' ? content.length : null,
    };
  }

  /**
   * The framework sections a reply left out — only when it carries SOME of them. A reply with none
   * (or no `domains`) is a different shape and is left to the framework, as before.
   * @private
   */
  static _missingFrameworkSections(result, framework) {
    const declared = framework && typeof framework.getScoringConstants === 'function'
      && framework.getScoringConstants().domains;
    const domains = result && result.domains;
    if (!declared || !domains || typeof domains !== 'object') return [];
    const keys = Object.keys(declared);
    const missing = keys.filter((k) => !domains[k]);
    return missing.length && missing.length < keys.length ? missing : [];
  }

  /**
   * Safely parse JSON, attempting repair when payload is slightly malformed
   * @private
   */
  static _safeJsonParse(content) {
    try {
      return JSON.parse(content);
    } catch (error) {
      try {
        const repaired = jsonrepair(content);
        return JSON.parse(repaired);
      } catch (repairError) {
        throw error;
      }
    }
  }

  /**
   * Extract the reflective-question corpus from a transcript.
   *
   * ONE upstream call via the failover router, run at session completion, separate
   * from analyzePedagogy. Returns { corpus, usage, model_used }; the corpus is then
   * persisted into coaching_sessions.analysis_data.reflective_corpus (JSONB sub-field,
   * no schema migration needed).
   *
   * The corpus is the input to the v12 chain question builder
   * (_generateReflectiveQuestionV12): it captures the lesson through-line + significant
   * moments faithfully, BEFORE the LLM is asked to write reflective questions. Keeping
   * extraction separate from question generation is what lets Q2/Q3 adapt to the
   * teacher's actual prior answers.
   *
   * @param {string} transcript
   * @param {string} [languageCode='en']  ISO code (ur|sw|en|ar|…) resolved to a profile.
   * @returns {Promise<{corpus: object, usage: object, model_used: string}>}
   */
  static async extractReflectiveCorpus(transcript, languageCode = 'en') {
    const { resolveProfile } = require('./coaching/reflective-questions/language-profiles');
    const { buildCorpusPrompt } = require('./coaching/reflective-questions/corpus-prompt');
    const { callReflective } = require('./coaching/reflective-questions/llm-router.service');
    const profile = resolveProfile(languageCode);
    const sys = buildCorpusPrompt(profile);
    // Its own job on the router's ladder (bd-gr4fy.12): coaching.reflectiveCorpus, so the extraction can run
    // on the model that serves it best, independently of the question built from it.
    const { content, usage, model_used } = await callReflective(
      [{ role: 'system', content: sys },
        { role: 'user', content: `LESSON TRANSCRIPT:\n${transcript}` }],
      { maxTokens: 3000, step: 'corpus' },
    );
    // bd-gr4fy.5.13: a moment's time anchor is spelled as the teacher reads it («قریب», never «کریب»).
    const { normaliseCorpus } = require('./coaching/reflective-questions/corpus-normalise');
    const corpus = normaliseCorpus(this._safeJsonParse(content), languageCode);
    logToFile('[refl-q] corpus extracted', { model_used, language: profile.language });
    return { corpus, usage, model_used };
  }

  /**
   * v12 reflective-question chain (ONE question at a time).
   *
   * Q1 is built from the corpus alone. Q2 and Q3 adapt to the teacher's REAL prior
   * answers (the chain reads CONVERSATION SO FAR from conversationHistory). After each
   * generation, the guardrails ladder runs:
   *
   *   first generation → guardrails
   *     clean      → return as-is
   *     violation  → ONE retry with the "FIX THESE PROBLEMS" appendix
   *       retry clean      → return
   *       retry violation  → buildSafeFallback(language)
   *
   * @param {object} corpus
   * @param {Array}  [conversationHistory=[]]  prior {role, content} turns (Q1 answer, Q2 answer)
   * @param {number} [questionNumber=1]  1 | 2 | 3
   * @param {string} [languageCode='en']
   * @param {string} [firstName='']  bare first name (no honorific)
   * @returns {Promise<string>} the question in the teacher's language
   */
  static async _generateReflectiveQuestionV12(corpus, conversationHistory = [], questionNumber = 1, languageCode = 'en', firstName = '') {
    const { resolveProfile } = require('./coaching/reflective-questions/language-profiles');
    const { buildQuestionPrompt } = require('./coaching/reflective-questions/question-prompt');
    const { callReflective } = require('./coaching/reflective-questions/llm-router.service');
    const { validateQuestion, buildSafeFallback } = require('./coaching/reflective-questions/guardrails');
    const profile = resolveProfile(languageCode);
    const baseSys = buildQuestionPrompt(questionNumber, corpus, profile, firstName);
    const user = questionNumber === 1
      ? `CORPUS:\n${JSON.stringify(corpus)}`
      : `CORPUS:\n${JSON.stringify(corpus)}\n\nCONVERSATION SO FAR:\n${JSON.stringify(conversationHistory)}`;
    const generate = async (sys) => {
      const { content, model_used } = await callReflective(
        [{ role: 'system', content: sys }, { role: 'user', content: user }],
        { maxTokens: 1500, step: 'question' },
      );
      const parsed = this._safeJsonParse(content);
      return { question: (parsed.question || '').trim(), question_en: parsed.question_en, model_used };
    };
    let { question, model_used } = await generate(baseSys);
    let violations = validateQuestion(question, corpus, firstName, profile);
    if (violations.length) {
      const fixSys = `${baseSys}\n\n═══ FIX THESE PROBLEMS ═══\nYour previous attempt violated: ${violations.join(', ')}. Rewrite the question: ≤65 words, NO honorifics, NO raw MM:SS times, NO "Q1/Q2" meta, ONLY child names from the corpus, write ENTIRELY in ${profile.script}, spell every number as a word. If 'judgemental_language': REMOVE every evaluative label about the class or teacher (غلط/غلطی/بے ترتیب/wrong/error/chaotic/struggling/confused/failed/misconception) — describe ONLY what was observably said or done, in warm neutral language; a word is allowed only inside a direct quote of what someone actually said.${violations.includes('wrong_language') ? ` If 'wrong_language': write the whole question in plain ${profile.language} — not Roman Urdu, not any other language in Latin letters. Only a direct quote of what someone said keeps its original words.` : ''}${violations.includes('gendered_address') ? " If 'gendered_address': the question put the teacher in a gendered Urdu verb («چاہیں گے/گی», «سوچتے/سوچتی ہیں», «کرتے/کرتی ہیں»), and we do not know her gender. Rewrite it so no verb agrees with her: agree with a noun or use نے, e.g. «کون سا ایک چھوٹا قدم آزمانا مفید رہے گا؟», «آپ کا کیا خیال ہے؟», «آپ نے کیا محسوس کیا؟»." : ''}`;
      const retry = await generate(fixSys);
      const retryViolations = validateQuestion(retry.question, corpus, firstName, profile);
      if (!retryViolations.length) {
        ({ question, model_used } = retry);
      } else {
        question = buildSafeFallback(questionNumber, corpus, profile);
        model_used = 'safe-fallback';
      }
    }
    logToFile('[refl-q] v12 question generated', { questionNumber, model_used, language: profile.language });
    // The question is sent to the teacher on WhatsApp; a Hindi-script word in it goes out in Urdu script.
    return require('./coaching/urdu-script-only').urduScriptOnly(question, 'reflective_question');
  }

  /**
   * Compute marks for Debrief & Reflection section
   * @param {object} debriefData - Debrief & reflection competency scores
   * @returns {object} Debrief data with computed marks
   * @private
   */
  static _computeDebriefMarks(debriefData) {
    if (!debriefData) return null;

    const rubric = {
      reflection_quality: { max_marks: 4, max_level: 2 },
      connecting_to_incidents: { max_marks: 4, max_level: 2 },
      uptake_of_feedback: { max_marks: 4, max_level: 3 },
      openness_during_debrief: { max_marks: 3, max_level: 2 }
    };

    let debrief_total = 0;

    for (const [key, rubricData] of Object.entries(rubric)) {
      if (debriefData[key]) {
        const competency = debriefData[key].competency_score;
        const computed = (competency / rubricData.max_level) * rubricData.max_marks;
        debriefData[key].max_marks = rubricData.max_marks;
        debriefData[key].computed_marks = parseFloat(computed.toFixed(2));
        debrief_total += computed;
      }
    }

    debriefData.total = parseFloat(debrief_total.toFixed(2));
    debriefData.max_total = 15;

    return debriefData;
  }

  /**
   * Build the analysis prompt
   * @private
   */
  static _buildAnalysisPrompt(transcript, metadata, lessonPlanStructured) {
    const {
      grade,
      subject,
      duration,
      language,
      teacherFirstName,
      priorFeedback,
      lessonPlanExcerpt
    } = metadata;

    const lessonPlanStructuredBlock = lessonPlanStructured
      ? `LESSON PLAN SUMMARY (plain language — do NOT mention JSON or the phrase "metadata"):
${this._formatLessonPlanNarrative(lessonPlanStructured)}

`
      : '';

    const lpInstructions = lessonPlanStructured ? `LP-SPECIFIC ANALYSIS REQUIREMENTS:
1. Use the LESSON PLAN SUMMARY above as your primary description of what was intended. Quote it naturally (e.g., "The plan promises students will complete Exercise Q4/Q5 on page 38"). Never mention JSON keys or phrases like "LP metadata" in the report.
2. After describing what the plan promised, compare it with what actually happened in the transcript using timestamps (e.g., "Planned workbook task vs. execution at 18:22-20:05").
3. Do NOT create new rubric sections. Populate the existing rubric criteria only; the system will handle mark allocation.
4. Always describe plan-execution fidelity. If parts of the plan were skipped or adapted, explain the gap using transcript evidence.
5. Add "fidelity_to_lesson_plan" with score 1-100 plus evidence array (planned vs executed, timestamps), strengths, gaps. This section is informational only (excluded from marks).
` : '';

    const fidelityJson = lessonPlanStructured ? `,
  "fidelity_to_lesson_plan": {
    "score": <1-100>,
    "overall_commentary": "How closely execution matched plan with justification",
    "evidence": [
      {
        "aspect": "Planned activity vs executed activity",
        "planned": "What LP said",
        "executed": "What actually happened",
        "timestamp": "Exact time reference"
      }
    ],
    "strengths": ["Where teacher followed plan well"],
    "gaps": ["Where teacher diverged or missed planned elements"]
  }` : '';

    return `Analyze this classroom transcript and provide structured pedagogical feedback.

LESSON CONTEXT:
${teacherFirstName ? `- Teacher's First Name: ${teacherFirstName}` : ''}
${grade ? `- Grade: ${grade}` : ''}
${subject ? `- Subject: ${subject}` : ''}
${metadata.lessonPlanSubject ? `- Lesson Plan Subject: ${metadata.lessonPlanSubject}` : ''}
${metadata.lessonPlanTopic ? `- Lesson Plan Topic: ${metadata.lessonPlanTopic}` : ''}
${duration ? `- Duration: ${Math.round(duration / 60)} minutes` : ''}
${language ? `- Primary Language: ${language}` : ''}

${priorFeedback ? `PRIOR FEEDBACK FROM PREVIOUS OBSERVATION(S):\n${priorFeedback}\n\nWhen scoring "incorporation_of_feedback":\n1. Your evidence MUST start with "In your observation on [actual date]," where you extract the ACTUAL DATE from the prior feedback shown above (format like "11/10/2025"). DO NOT write "[DATE]" as a placeholder - use the real date from the "Observation [DATE]:" line above.\n2. Assess whether the teacher addressed those specific growth areas\n3. Look for concrete evidence of improvement attempts\n4. Be specific about what was recommended and what was observed in this lesson\n` : 'PRIOR FEEDBACK: This is the first classroom observation. For "incorporation_of_feedback", score based on lesson plan quality and execution alignment.\n'}

${lessonPlanExcerpt ? `LESSON PLAN EXCERPT:\n${lessonPlanExcerpt}\n\n` : ''}
${lessonPlanStructuredBlock}${lpInstructions}

CLASSROOM TRANSCRIPT:
${transcript}

TASK: Provide a comprehensive pedagogical analysis in JSON format using the OECD rubric with this EXACT structure:

{
  "executive_summary": "2-3 sentences summarizing lesson strengths and key growth area. CRITICAL: You MUST use the teacher's FIRST NAME (${teacherFirstName || 'the teacher'}) when referring to the teacher - NEVER use 'NIETE' or 'the teacher'.",
  "talk_time": {
    "teacher_percentage": <0-100>,
    "student_percentage": <0-100>,
    "analysis": "Brief analysis of talk time balance and engagement"
  },
  "questions": {
    "open_ended_count": <number>,
    "closed_ended_count": <number>,
    "examples": ["Example open question 1", "Example closed question 1"],
    "analysis": "Analysis of questioning techniques"
  },
  "goal1_formative_assessment": {
    "incorporation_of_feedback": {
      "competency_score": <1-3>,
      "evidence": "Direct quote or observation from transcript",
      "justification": "Why this score - what was observed",
      "timestamp": "Exact minute mark (e.g., '0:05-0:12' or '5:30-6:45'). MUST be specific time from transcript, NOT 'opening' or 'middle'"
    },
    "smart_objectives": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time (e.g., '0:00-0:30')" },
    "teachers_role": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time (e.g., '2:15-5:30')" },
    "assessment": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time (e.g., '10:00-12:45')" }
  },
  "goal2_student_engagement": {
    "cognitive_rigor": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "real_world_connections": { "competency_score": <1-2>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "multimodality": { "competency_score": <1-2>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "misconceptions": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time" }
  },
  "goal3_quality_content": {
    "prior_knowledge": { "competency_score": <1-2>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "prior_knowledge_activation": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "content_coverage_accuracy": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "content_organization": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "verbal_questioning": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "coherence_transitions": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time" }
  },
  "goal4_classroom_interaction": {
    "peer_group_interactions": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time" }
  },
  "goal5_classroom_management": {
    "classroom_management": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "visibility_materials": { "competency_score": <1-2>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "classroom_culture": { "competency_score": <1-3>, "evidence": "...", "justification": "...", "timestamp": "exact time" },
    "teaching_learning_materials": { "competency_score": <1-2>, "evidence": "...", "justification": "...", "timestamp": "exact time" }
  },
  "strengths": [
    {
      "title": "Specific strength title",
      "evidence": "Direct quote or description from transcript",
      "analysis": "Why this is pedagogically effective",
      "impact": "Impact on student learning"
    }
  ],
  "growth_opportunities": [
    {
      "area": "Specific area for development",
      "observation": "What was observed (with evidence)",
      "rationale": "Why this matters pedagogically",
      "strategies": ["Concrete strategy 1", "Concrete strategy 2", "Concrete strategy 3"]
    }
  ],
  "recommendations": [
    "Actionable recommendation 1",
    "Actionable recommendation 2",
    "Actionable recommendation 3"
  ],
  "notable_moments": [
    {
      "timestamp": "Approximate time or transcript reference",
      "description": "What happened",
      "significance": "Why this moment matters"
    }
  ]${fidelityJson}
}

CRITICAL SCORING INSTRUCTIONS:
1. For each criterion, provide ONLY a competency_score (1, 2, or 3)
2. Some criteria only have 2 levels (e.g., "prior_knowledge", "real_world_connections") - for these, score 1 or 2 ONLY
3. Marks will be AUTO-COMPUTED using formula: (competency_score / max_level) * max_marks
4. Example: "smart_objectives" max 4 marks, you score competency 2 → system computes (2/3)*4 = 2.67 marks
5. DO NOT calculate raw marks yourself - ONLY provide competency scores 1-3

EVIDENCE FORMAT (CRITICAL - FOLLOW EXACTLY):
Each criterion's "evidence" field must follow this TWO-part format with RICH, DETAILED descriptions:

**Part 1 - Detailed English Description (What happened):**
Provide a RICH, SPECIFIC description of what the teacher did. Include:
- Specific pedagogical actions the teacher took
- Observable student responses or behaviors
- Context about the activity or lesson phase
- Quantitative details when relevant (how many times, how many students, duration)
- The educational impact or reasoning visible in the moment

Be CONCRETE and DESCRIPTIVE - paint a clear picture of the classroom moment.

**Part 2 - English Translation of Dialogue:**
Provide the English translation of what was actually said as a direct quote.
Format: Quote: "English translation of what was said"
DO NOT include Urdu text - ONLY the English translation in quotes.
CRITICAL: Extract 2-3 CONSECUTIVE sentences from the transcript to provide richer dialogue context. The quote should capture meaningful back-and-forth or a complete exchange that illustrates the point being made in Part 1.

**Examples of EXCELLENT evidence format (detailed and rich):**
✅ "Teacher led an extended choral counting activity where students repeatedly counted groups of six items in unison (0:30-3:00). While this built rhythm and reinforced number patterns, the teacher did not pause to check individual understanding or cold-call specific students to explain their counting strategy, relying entirely on whole-class chorusing which can mask individual misconceptions.
Quote: \"How many are there? One, two, three, four, five, six. Now let's count again together. Everyone, count with me.\""

✅ "During the hands-on pattern-making activity, the teacher organized students into collaborative groups and gave explicit instructions for them to construct visual representations of multiples of six using physical materials (4:30-6:00). Students were asked to work collectively to create flowers, circles, and tower drawings that demonstrated grouping concepts, providing a multimodal kinesthetic learning experience that complemented the verbal instruction.
Quote: \"Make circles, make taffies, draw the towers as I made them. Work together in your groups. Each person should contribute to the pattern.\""

✅ "Teacher made an explicit real-world connection by asking students to apply their knowledge of the six-times table to a practical shopping scenario involving money calculations (7:00-8:30). This contextualization helped students see the relevance of multiplication in their daily lives and provided an authentic application of the mathematical concept being taught.
Quote: \"If a sweet costs 6 rupees and you buy six, how much will it be? Think about it. Who can tell me the answer?\""

**Examples of TOO BRIEF evidence (avoid these):**
❌ "Teacher asked students to count repeatedly.
Quote: \"How many are there?\""
(TOO VAGUE - lacks detail about context, frequency, student response, pedagogical purpose)

❌ "Teacher gave clear behavioral directions.
Quote: \"No group should come to me\""
(TOO BRIEF - needs more context about classroom management strategy and when/why this was said)

**Examples of BAD evidence format:**
❌ Including Urdu text: "Quote: \"کتنے ہو گئے؟\"" (NO - only English translation)
❌ "No evidence of..." (NEVER say this - see below)
❌ Quote without translation (all quotes must be in English)

HANDLING LOW SCORES:
CRITICAL: Even for competency score 1, you MUST provide DETAILED, RICH evidence of what the teacher DID do (not what they didn't do).
Apply the SAME level of detail and richness as high-scoring criteria.

Examples:
❌ BAD: "No explicit identification of misconceptions"

✅ GOOD (DETAILED): "Teacher modeled several multiplication examples using concrete examples from daily life (pipes, sweets) and demonstrated the correct calculations (7:00-8:30). However, the instruction was teacher-led with the teacher providing the answers directly rather than using questioning techniques to surface student misconceptions or allowing students to work through errors independently. Students were told the correct answers without opportunities to explain their thinking or self-correct.
Quote: \"If you take six pipes, how much will it cost? 60 — if someone asks for more you should know it's 60\""

❌ BAD: "Objectives not clearly stated"

✅ GOOD (DETAILED): "At the lesson opening (0:00-0:30), the teacher launched into the activity with an enthusiastic but vague statement about the day's plans that did not articulate specific, measurable learning outcomes students should achieve by the end of class. No student-facing success criteria were established, making it difficult for students to self-monitor their progress or for the teacher to reference back to clear learning goals during or after the lesson.
Quote: \"Okay, today I will do big things with you\""

ANALYSIS GUIDELINES:
1. Score EVERY criterion in all 5 goals based on observable evidence from transcript
2. NEVER write "No evidence provided" or "No evidence of X" - always describe what WAS observed
3. For "incorporation_of_feedback": if prior feedback exists, assess if teacher addressed those specific growth areas
4. Identify at least 2-3 strengths with specific evidence
5. Identify 1-2 growth opportunities (don't overwhelm)
6. Be culturally responsive to Pakistani classroom context
7. Use CONCRETE, SPECIFIC evidence with exact examples from transcript
8. Make recommendations actionable and practical
9. Consider resource constraints
10. Be encouraging and growth-oriented
11. In "executive_summary", you MUST use the teacher's FIRST NAME "${teacherFirstName || 'TEACHER_NAME'}" when referring to the teacher. NEVER use 'NIETE' or generic phrases like 'the teacher'.
12. Include CONCRETE NEXT-STEP SUGGESTIONS in executive_summary (e.g., "Next time, try using think-pair-share during counting activities to increase individual accountability")`;
  }

  /**
   * Generate fidelity assessment when GPT-5 mini does not return one
   * @private
   */
  static async _generateFidelityAssessment(transcript, metadata, lessonPlanStructured) {
    try {
      if (!lessonPlanStructured) {
        return null;
      }

      const planSummary = this._formatLessonPlanNarrative(lessonPlanStructured);
      const truncatedTranscript = transcript ? transcript.substring(0, 12000) : '';

      const prompt = `You are auditing how faithfully a teacher executed her submitted lesson plan.

LESSON PLAN SUMMARY:
${planSummary}

CLASSROOM TRANSCRIPT (truncate if needed):
${truncatedTranscript}

TASK: Compare the planned activities, objectives, assessments, and materials with what actually happened in class. Identify alignments and deviations with evidence.

Return STRICT JSON:
{
  "score": <integer 1-100>,
  "overall_commentary": "2-3 sentences summarizing fidelity (plain English). Mention specific plan elements and whether they happened.",
  "evidence": [
    {
      "aspect": "Name of activity/objective/material",
      "planned": "What the lesson plan promised (quote or paraphrase).",
      "executed": "What the transcript shows happened (include timestamp).",
      "timestamp": "mm:ss-mm:ss or 'Not observed'"
    }
  ],
  "strengths": ["Bullet list describing where execution matched the plan."],
  "gaps": ["Bullet list describing where execution diverged from the plan."]
}

Rules:
- Use natural language; never mention JSON keys or the phrase "metadata".
- Base the planned column ONLY on the summary above.
- Base the executed column ONLY on the transcript.
- Always include at least one timestamp when evidence exists; if not observed, write "Not observed".
`;

      // bd-lk7e3f.32.12.1: gpt-6-luna (the job's registry default) reasons before it writes, inside the same allowance.
      // At the old 1,200 v100 saw it cut off on 8 of 60; at 4,000 it stopped on its own every time (at most 1,787).
      const response = await this.openai.chat.completions.create({
        model: modelFor('coaching.fidelityFallback'),
        job: 'coaching.fidelityFallback',
        messages: [{ role: 'user', content: prompt }],
        max_completion_tokens: 4000,
        temperature: 0.3
      });

      const content = response.choices[0].message.content;
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      const jsonString = jsonMatch ? jsonMatch[0] : content;
      const fidelity = this._safeJsonParse(jsonString);

      return {
        score: fidelity.score || 0,
        max_score: 100,
        note: 'Informational only - excluded from total marks',
        overall_commentary: fidelity.overall_commentary || '',
        evidence: fidelity.evidence || [],
        strengths: fidelity.strengths || [],
        gaps: fidelity.gaps || []
      };
    } catch (error) {
      logToFile('⚠️ Failed to auto-generate fidelity assessment', {
        error: error.message
      });
      return null;
    }
  }

  /**
   * Enhance analysis with teacher reflections (Domain 4)
   * Called AFTER Q&A completes to incorporate teacher's reflective responses
   * @param {object} analysisData - Original pedagogical analysis
   * @param {string} transcript - Full classroom transcript
   * @param {object} conversationState - Q&A conversation state with questions and answers
   * @param {object} metadata - Grade, subject, etc.
   * @returns {Promise<object>} Enhanced analysis with Domain 4 and enriched narrative sections
   */
  static async enhanceAnalysisWithReflections(analysisData, transcript, conversationState, metadata = {}, userId = null, currentSessionId = null) {
    try {
      logToFile('Enhancing analysis with teacher reflections', {
        questionCount: conversationState.questions?.length || 0,
        userId,
        currentSessionId
      });

      // Build Q&A summary
      const qaSummary = (conversationState.questions || [])
        .filter(q => q.answer)
        .map(q => `Q${q.question_number}: ${q.question}\nTeacher's Response: ${q.answer}`)
        .join('\n\n');

      if (!qaSummary) {
        logToFile('⚠️  No Q&A to incorporate, returning original analysis');
        return analysisData;
      }

      const prompt = `You are enhancing a classroom observation report with the teacher's reflective responses.

ORIGINAL ANALYSIS (from classroom observation):
${JSON.stringify(require('./coaching/frameworks/fico17-v6/model-view').modelView(analysisData), null, 2)}

CLASSROOM TRANSCRIPT:
${transcript}

REFLECTIVE CONVERSATION WITH TEACHER:
${qaSummary}

TASK: Enhance the observation report by incorporating the teacher's reflections AND score the Debrief & Reflection section.

IMPORTANT: When including teacher reflections as evidence:
- If the teacher responded in Urdu, Arabic, Spanish, or any non-English language, translate their response to English
- Format as: "Teacher: [English translation]"
- Preserve the meaning and tone of the original response
- Do not include the original non-English text in the evidence field

Your output should:
1. **Enrich existing strengths, growth opportunities, and recommendations** with insights from the teacher's responses
2. **Add Domain 4 (Professional Responsibilities)** analysis based on the teacher's reflective thinking
3. **Score the DEBRIEF & REFLECTION section** (15 marks) based on the teacher's conversation responses
4. **Preserve all original metrics** (talk_time, questions, scores from Goals 1-5, executive_summary)

Return JSON with this EXACT structure:

{
  "executive_summary": "Keep original or slightly enhance if teacher's reflection adds crucial context",
  "talk_time": { ...keep original... },
  "questions": { ...keep original... },
  "goal1_formative_assessment": { ...keep original... },
  "goal2_student_engagement": { ...keep original... },
  "goal3_quality_content": { ...keep original... },
  "goal4_classroom_interaction": { ...keep original... },
  "goal5_classroom_management": { ...keep original... },
  "strengths": [
    {
      "title": "Original or enhanced strength title",
      "evidence": "Original evidence from transcript",
      "analysis": "ENHANCED with teacher's perspective if relevant",
      "impact": "Enhanced with reflection insights if applicable"
    }
  ],
  "growth_opportunities": [
    {
      "area": "Original or new area informed by teacher's self-awareness",
      "observation": "Original observation",
      "rationale": "ENHANCED - may reference teacher's own recognition",
      "strategies": ["Enhanced strategies that align with teacher's reflections"]
    }
  ],
  "scores": { ...keep original scores from Goals 1-5... },
  "recommendations": ["ENHANCED recommendations that build on teacher's reflections"],
  "notable_moments": [...keep original...],
  "domain4_professional_responsibilities": {
    "reflection_quality": "Analysis of teacher's reflective responses",
    "self_awareness": "Teacher's awareness of their own practice",
    "growth_orientation": "Evidence of growth mindset",
    "professional_learning_needs": "What teacher identified from their reflections",
    "score": <1-4>,
    "justification": "Brief justification for Domain 4 score"
  },
  "debrief_reflection": {
    "reflection_quality": {
      "competency_score": <1-2>,
      "evidence": "Quote or summary from teacher's reflection responses",
      "justification": "Why this score - did teacher identify critical gaps/strengths with justification?"
    },
    "connecting_to_incidents": {
      "competency_score": <1-2>,
      "evidence": "Quote showing teacher connecting to specific classroom moments",
      "justification": "Did teacher consistently give specific examples from their lesson?"
    },
    "uptake_of_feedback": {
      "competency_score": <1-3>,
      "evidence": "Quote showing teacher's understanding of prior feedback",
      "justification": "How deeply did teacher analyze and uptake prior feedback in their reflection?"
    },
    "openness_during_debrief": {
      "competency_score": <1-2>,
      "evidence": "Assessment based on tone, language, and responsiveness in conversation",
      "justification": "Was teacher defensive or open to feedback?"
    }
  }
}

GUIDELINES:
- Where teacher's reflections provide valuable context, weave them into strengths/growth areas
- DO NOT just append "teacher said X" - integrate insights naturally
- Preserve transcript evidence (don't replace with teacher's reflection)
- Domain 4 score: Base on quality of reflection, self-awareness, and growth mindset
- Debrief & Reflection scoring: Use the rubric criteria from DEBRIEF & REFLECTION SECTION above
- If teacher's reflection contradicts observation, note it diplomatically
- Recommendations should build on teacher's expressed intentions/concerns`;

      const response = await this.openai.chat.completions.create({
        model: modelFor('coaching.enhance'),
        job: 'coaching.enhance',
        messages: [
          { role: 'system', content: this.getCachedFrameworkPrompt() },
          { role: 'user', content: prompt }
        ],
        max_completion_tokens: 16000, // Increased to match main analysis - GPT-5 mini supports up to 128K
        response_format: { type: 'json_object' }
      });

      const rawContent = response.choices[0].message.content;

      // Log if response was truncated
      if (response.choices[0].finish_reason === 'length') {
        logToFile('⚠️  GPT-5 mini response truncated (enhanceAnalysisWithReflections)', {
          finish_reason: response.choices[0].finish_reason,
          outputTokens: response.usage.completion_tokens,
          maxTokens: 16000
        });
      }

      // Try to parse JSON with error handling
      let enhancedAnalysis;
      try {
        enhancedAnalysis = JSON.parse(rawContent);
      } catch (parseError) {
        logToFile('❌ Failed to parse GPT-5 mini JSON (enhanceAnalysisWithReflections)', {
          error: parseError.message,
          responseLength: rawContent?.length,
          responsePreview: rawContent?.substring(0, 500),
          responseSuffix: rawContent?.substring(rawContent.length - 100),
          finishReason: response.choices[0].finish_reason
        });
        throw new Error(`JSON parsing failed in enhanceAnalysisWithReflections: ${parseError.message}`);
      }

      if (analysisData?.fidelity_analysis && !enhancedAnalysis.fidelity_analysis) {
        enhancedAnalysis.fidelity_analysis = analysisData.fidelity_analysis;
      }
      if (analysisData?.has_lesson_plan && enhancedAnalysis.has_lesson_plan === undefined) {
        enhancedAnalysis.has_lesson_plan = analysisData.has_lesson_plan;
      }
      // LANDMINE — without this re-attach the reflective_corpus is silently dropped
      // before the report side ever reads it. The enhance LLM's output schema has no
      // reflective_corpus key, and the report-generator overwrites analysis_data with
      // enhancedAnalysis, so the v12 corpus (extracted + persisted during analysis)
      // must be re-attached here. Regression-tested.
      if (analysisData?.reflective_corpus && !enhancedAnalysis.reflective_corpus) {
        enhancedAnalysis.reflective_corpus = analysisData.reflective_corpus;
      }

      // FICO/HOTS/TEACH: the enhance prompt above is OECD-shaped, so the LLM
      // emits `goal1_formative_assessment`/…/`domain4_professional_responsibilities`
      // and drops the framework-native structure (FICO: `domains.*.indicators[]`,
      // HOTS: `areas[]`). Without this re-attach the framework transformer sees
      // no data, produces empty goals, the hero renderer receives an
      // ill-formed viewModel, throws, and the teacher gets a broken PDF fallback
      // with "0% Not Observed" instead of the FICO celebration card.
      // Cost: 1 GPT call still runs OECD-style enrichment on top of a FICO body.
      // Root fix (framework-aware enhance prompt) is a follow-up — this preserves
      // the analysis end-to-end today.
      GPT5MiniService._preserveFrameworkShape(enhancedAnalysis, analysisData);

      // Compute marks for Debrief & Reflection section
      // Queue #282: a FICO17 v6 analysis's scores are its own (out of 44, never V3's 103 + 15 + 5), so no V3-based
      // debrief totals are added to them; the debrief's own marks are still kept under debrief_reflection.
      const v6Scores = !!(enhancedAnalysis.scores && enhancedAnalysis.scores.rubric === 'fico17_v6');
      if (enhancedAnalysis.debrief_reflection && v6Scores) {
        enhancedAnalysis.debrief_reflection = this._computeDebriefMarks(enhancedAnalysis.debrief_reflection);
      } else if (enhancedAnalysis.debrief_reflection) {
        enhancedAnalysis.debrief_reflection = this._computeDebriefMarks(enhancedAnalysis.debrief_reflection);

        // Update overall scores to include debrief marks
        if (enhancedAnalysis.scores) {
          const debriefTotal = enhancedAnalysis.debrief_reflection.total || 0;
          const newOverallMarks = enhancedAnalysis.scores.overall_marks + debriefTotal;
          enhancedAnalysis.scores.debrief_total = debriefTotal;
          enhancedAnalysis.scores.grand_total = parseFloat(newOverallMarks.toFixed(2));

          // Check if user has prior completed sessions to determine max marks
          // Goals 1-5: 107 marks (G1:22 + G2:22 + G3:34 + G4:5 + G5:24)
          // Debrief: 15 marks
          // Prior Feedback: 5 marks (only if has prior sessions)
          let hasPriorSessions = false;

          if (userId && currentSessionId) {
            try {
              const { count, error: countError } = await supabase
                .from('coaching_sessions')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', userId)
                .eq('status', 'completed')
                .neq('id', currentSessionId);

              if (countError) {
                logToFile('⚠️  Error checking prior sessions for score calculation', {
                  error: countError,
                  userId,
                  currentSessionId
                });
              } else {
                hasPriorSessions = (count || 0) > 0;
                logToFile('✅ Prior sessions check complete', {
                  hasPriorSessions,
                  priorSessionCount: count || 0,
                  userId
                });
              }
            } catch (error) {
              logToFile('❌ Exception checking prior sessions for score calculation', {
                error: error.message,
                userId,
                currentSessionId
              });
            }
          } else {
            logToFile('⚠️  Missing userId or currentSessionId - cannot check prior sessions, defaulting to first observation (122)', {
              hasUserId: !!userId,
              hasCurrentSessionId: !!currentSessionId
            });
          }

          // Calculate max marks including debrief/prior feedback
          const classroomMax = enhancedAnalysis.scores?.max_marks || CLASSROOM_MARKS_BASE;
          const maxMarks = hasPriorSessions
            ? classroomMax + 15 + 5
            : classroomMax + 15;

          enhancedAnalysis.scores.max_marks_with_debrief = maxMarks;
          enhancedAnalysis.scores.percentage_with_debrief = parseFloat(((newOverallMarks / maxMarks) * 100).toFixed(1));

          logToFile('📊 Score calculation updated', {
            grandTotal: newOverallMarks,
            maxMarks,
            percentage: enhancedAnalysis.scores.percentage_with_debrief,
            hasPriorSessions,
            debriefTotal
          });
        }
      }

      logToFile('✅ Analysis enhanced with reflections', {
        hasDomain4: !!enhancedAnalysis.domain4_professional_responsibilities,
        hasDebriefReflection: !!enhancedAnalysis.debrief_reflection,
        debriefScore: enhancedAnalysis.debrief_reflection?.total || 0,
        inputTokens: response.usage.prompt_tokens,
        outputTokens: response.usage.completion_tokens
      });

      return enhancedAnalysis;
    } catch (error) {
      logToFile('❌ Error enhancing analysis with reflections', {
        error: error.message,
        stack: error.stack
      });
      // Return original analysis if enhancement fails
      return analysisData;
    }
  }

  /**
   * @deprecated Use `_generateReflectiveQuestionV12` instead. The live coaching
   * flow (both `coaching.service.js` and `reflective-conversation.service.js`)
   * was flipped to the v12 chain in Wave 3 PR δ. This legacy single-shot
   * generator is kept ONLY so the existing `coaching-debrief-config.test.js`
   * suite stays green; no live code path calls it. Will be removed in a
   * follow-up PR once the v12 path has soaked in production.
   *
   * Generate context-aware reflective question (legacy one-shot path).
   * @param {object} analysis - Pedagogical analysis object
   * @param {array} conversationHistory - Previous Q&A in this session
   * @param {number} questionNumber - Which question (1-3)
   * @param {string} transcript - Full classroom transcript with dialogue
   * @param {string} language - Language code ('en' or 'ur') for question generation
   * @returns {Promise<string>} Reflective question
   */
  static async generateReflectiveQuestion(analysis, conversationHistory = [], questionNumber = 1, transcript = '', language = 'en') {
    try {
      logToFile('Generating reflective question', { questionNumber, language });

      // Import language configuration
      const { getLanguageConfig } = require('../config/language-config');
      const langConfig = getLanguageConfig(language);
      const questionConfig = langConfig.reflectiveQuestions;

      // Import coaching-debrief config (coaching model, rules, avoid list,
      // and the single source for the number of reflective questions).
      const {
        NUM_REFLECTIVE_QUESTIONS,
        rules,
        avoid,
      } = require('../config/coaching-debrief.config');

      // Get question-specific focus and example
      const questionKey = `question${questionNumber}`;
      const questionExample = questionConfig.examples[questionKey] || questionConfig.examples.question1;

      // Render the coaching model rules as a numbered list, and the avoid
      // list as a dashed list, sourced from config.
      const rulesBlock = rules.map((r, i) => `${i + 1}. ${r}`).join('\n');
      const avoidBlock = avoid.map((a) => `- ${a}`).join('\n');

      // Render the few-shot example arms. One arm per reflective question,
      // each surfacing its language example only on its own turn — derived
      // from NUM_REFLECTIVE_QUESTIONS so arm count stays in lockstep.
      const additionalExamples = Array.from(
        { length: NUM_REFLECTIVE_QUESTIONS },
        (_, idx) => {
          const n = idx + 1;
          if (questionNumber !== n) return '';
          const ex = n === 1
            ? questionExample
            : questionConfig.examples[`question${n}`];
          return ex ? ex.example : '';
        }
      ).join('\n');

      // Build language-aware prompt
      const prompt = `${questionConfig.systemPrompt}

${questionConfig.languageInstruction}
${questionConfig.codeSwitch ? 'Feel free to code-switch between languages naturally as teachers would in real conversation.' : ''}

CULTURAL CONTEXT: ${questionConfig.culturalContext}

FULL CLASSROOM TRANSCRIPT (use this for specific evidence):
${transcript || 'Transcript not available'}

ANALYSIS SUMMARY:
${JSON.stringify(analysis, null, 2)}

CONVERSATION HISTORY:
${conversationHistory.length > 0 ? JSON.stringify(conversationHistory, null, 2) : 'No previous questions yet.'}

This is question ${questionNumber} of ${NUM_REFLECTIVE_QUESTIONS}.

CRITICAL REQUIREMENTS FOR SPECIFICITY:
${rulesBlock}

QUESTION FOCUS:
${questionExample.focus}

EXAMPLE IN ${langConfig.name.toUpperCase()}:
${questionExample.example}

ADDITIONAL EXAMPLES OF GOOD QUESTIONS IN ${langConfig.name.toUpperCase()}:
${additionalExamples}

AVOID:
${avoidBlock}

Return ONLY the question text (no preamble, formatting, or explanation).`;

      const response = await this.openai.chat.completions.create({
        model: modelFor('coaching.reflectiveQuestion'),
        job: 'coaching.reflectiveQuestion',
        messages: [{ role: 'user', content: prompt }],
        max_completion_tokens: 1500,
        temperature: 0.7
      });

      const question = response.choices[0].message.content.trim();

      logToFile('Reflective question generated', {
        questionNumber,
        question,
        tokens: response.usage.completion_tokens
      });

      return question;
    } catch (error) {
      logToFile('❌ Error generating reflective question', {
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Infer lesson topic from transcript and/or lesson plan
   * @param {string} transcript - Full classroom transcript
   * @param {string|null} lessonPlanText - Optional lesson plan text
   * @returns {Promise<string>} Inferred topic (concise, 2-5 words)
   */
  static async inferLessonTopic(transcript, lessonPlanExcerpt = null) {
    try {
      logToFile('Inferring lesson topic from transcript', {
        transcriptLength: transcript?.length || 0,
        hasLessonPlan: !!lessonPlanExcerpt
      });

      const prompt = `Analyze this classroom transcript${lessonPlanExcerpt ? ' and lesson plan summary' : ''} to identify the main lesson topic.

${lessonPlanExcerpt ? `LESSON PLAN SUMMARY:
${lessonPlanExcerpt}

` : ''}CLASSROOM TRANSCRIPT:
${transcript.substring(0, 5000)}${transcript.length > 5000 ? '...(truncated)' : ''}

Identify the main lesson topic in 2-5 words. Be specific and concise.
Examples: "Multiplication Tables", "Photosynthesis Process", "Urdu Poetry Analysis", "Fractions and Decimals"

Return ONLY the topic text, nothing else.`;

      const response = await this.openai.chat.completions.create({
        model: modelFor('coaching.inferTopic'),
        job: 'coaching.inferTopic',
        messages: [{ role: 'user', content: prompt }],
        max_completion_tokens: 20,
        temperature: 0.3
      });

      // Stored as analysis_data.topic and printed on the report — Urdu script only.
      const topic = require('./coaching/urdu-script-only').urduScriptOnly(response.choices[0].message.content.trim(), 'lesson_topic');

      logToFile('✅ Lesson topic inferred', {
        topic,
        tokens: response.usage.completion_tokens
      });

      return topic;
    } catch (error) {
      logToFile('❌ Error inferring lesson topic', {
        error: error.message
      });
      return 'Classroom Observation'; // Fallback
    }
  }

  /**
   * Infer lesson subject from transcript and/or lesson plan
   * @param {string} transcript - Full classroom transcript
   * @param {string|null} lessonPlanText - Optional lesson plan text
   * @returns {Promise<string>} Inferred subject (e.g., "Mathematics", "English", "Science")
   */
  static async inferLessonSubject(transcript, lessonPlanExcerpt = null) {
    try {
      logToFile('Inferring lesson subject from transcript', {
        transcriptLength: transcript?.length || 0,
        hasLessonPlan: !!lessonPlanExcerpt
      });

      const prompt = `Analyze this classroom transcript${lessonPlanExcerpt ? ' and lesson plan summary' : ''} to identify the academic subject being taught.

${lessonPlanExcerpt ? `LESSON PLAN SUMMARY:
${lessonPlanExcerpt}

` : ''}CLASSROOM TRANSCRIPT:
${transcript.substring(0, 5000)}${transcript.length > 5000 ? '...(truncated)' : ''}

Identify the academic subject in 1-2 words. Use standard Pakistani curriculum subjects.
Examples: "Mathematics", "English", "Urdu", "Science", "Social Studies", "Islamiyat", "General Science"

Return ONLY the subject name, nothing else.`;

      const response = await this.openai.chat.completions.create({
        model: modelFor('coaching.inferSubject'),
        job: 'coaching.inferSubject',
        messages: [{ role: 'user', content: prompt }],
        max_completion_tokens: 10,
        temperature: 0.3
      });

      const subject = require('./coaching/urdu-script-only').urduScriptOnly(response.choices[0].message.content.trim(), 'lesson_subject');

      logToFile('✅ Lesson subject inferred', {
        subject,
        tokens: response.usage.completion_tokens
      });

      return subject;
    } catch (error) {
      logToFile('❌ Error inferring lesson subject', {
        error: error.message
      });
      return 'N/A'; // Fallback
    }
  }

  /**
   * Summarize multiple prior feedback sessions using hierarchical compression
   * Uses GPT-4o-mini for cost-effective summarization
   * @param {Array} sessions - Array of prior session objects with created_at and analysis_data
   * @returns {Promise<string>} Compressed summary of prior feedback
   */
  static async summarizePriorFeedback(sessions) {
    try {
      logToFile('Summarizing prior feedback with GPT-4o-mini', {
        sessionCount: sessions.length
      });

      const prompt = `Summarize the key growth areas and recommendations from these ${sessions.length} prior coaching sessions.

Focus on:
1. Recurring themes across sessions (pedagogical patterns that need improvement)
2. Areas where teacher has shown improvement over time
3. Areas still needing consistent work
4. Most recent recommendations (emphasize last 2 sessions)

Format as a concise narrative summary (2-3 paragraphs max, ~200 words).
Use specific pedagogical language and maintain a coaching tone.

PRIOR SESSIONS (most recent first):
${sessions.map((s, i) => {
  const date = new Date(s.created_at).toLocaleDateString('en-US', {
    month: 'numeric',
    day: 'numeric',
    year: 'numeric'
  });
  const growthAreas = s.analysis_data?.growth_opportunities || [];
  const recommendations = s.analysis_data?.recommendations || [];

  return `
Session ${i + 1} (${date}):
Growth Areas: ${JSON.stringify(growthAreas)}
Recommendations: ${JSON.stringify(recommendations)}
`;
}).join('\n')}`;

      const response = await this.openai.chat.completions.create({
        model: modelFor('coaching.priorFeedback'),
        job: 'coaching.priorFeedback',
        messages: [{ role: 'user', content: prompt }],
        max_completion_tokens: 500,
        temperature: 0.3 // Lower temperature for more focused summarization
      });

      const summary = response.choices[0].message.content.trim();

      logToFile('✅ Prior feedback summarized', {
        sessionCount: sessions.length,
        summaryLength: summary.length,
        tokens: response.usage.completion_tokens
      });

      return summary;
    } catch (error) {
      logToFile('❌ Error summarizing prior feedback', {
        error: error.message
      });
      // Return a fallback summary if compression fails
      return `Previous feedback across ${sessions.length} sessions focused on continuous improvement in classroom management, student engagement, and pedagogical practices.`;
    }
  }

  /**
   * Summarize observation report for voice debrief
   * @param {object} observationData - Full observation data (analysis + conversation)
   * @param {string} language - Output language ('en' or 'ur')
   * @returns {Promise<string>} Script for TTS (90 seconds)
   */
  /**
   * The overall score, said as a number right after the greeting — the report shows "68% · 19/28" and the
   * voice note gave no number at all (coaching.feature COA58, bd-895yd: everything a teacher receives on
   * WhatsApp shows numbers; mock runs 20261026-2335-par / 20261026-201716, bd-1r3k2h). Empty when the
   * analysis carries no overall score, so nothing is invented.
   */
  static voiceScoreRule(observationData, language = 'en') {
    const sc = observationData && observationData.analysis && observationData.analysis.scores;
    const pct = sc && Number.isFinite(Number(sc.overall_percentage)) ? Math.round(Number(sc.overall_percentage)) : null;
    if (pct === null) return '';
    const hasMarks = sc && Number.isFinite(Number(sc.overall_marks)) && Number.isFinite(Number(sc.overall_max_marks));
    const marks = hasMarks ? ` (${Number(sc.overall_marks)} of ${Number(sc.overall_max_marks)} marks)` : '';
    // Queue #282: in Urdu "X میں سے Y" is "Y out of X"; a script said "27 میں سے 44" (44 out of 27) for 27 of 44.
    const urdu = language === 'ur' && hasMarks
      ? ` In Urdu say the marks in exactly this order: "${Number(sc.overall_max_marks)} میں سے ${Number(sc.overall_marks)} نمبر" (the total first, then her marks), with the numbers as words.`
      : '';
    return `SCORE — right after the greeting, say the lesson's overall score as a NUMBER, exactly as the report shows it: ${pct}%${marks}.${urdu} Say the number itself; never a band word (Excellent, Good, Average, Below average, Needs support) in its place.

`;
  }

  /**
   * EXAMPLES (bd-r2uzg1.18.10, ICT DC sheet row 69): the voice summary praised a classroom activity that is not
   * in the teacher's recording. Asked for "one major strength with specific example" out of a dump of the whole
   * analysis, the model supplied an example of its own. The only examples now offered are the analysis's own
   * quotes that the transcript confirms (coaching/voice-grounding.js groundedMoments); with none, no specific
   * example is asked for. The script is then checked against the recording before it is spoken.
   */
  static voiceExamplesRule(moments) {
    const never = 'NEVER describe an activity, material, grouping or student action (group work, pair work, cards, '
      + 'pictures, charts, worksheets, games, songs, stories, role play, videos, objects) as something that happened '
      + 'in this lesson unless it is in these moments. The teacher knows exactly what happened in the lesson; one '
      + 'invented example makes the whole voice note untrustworthy.';
    if (!moments || !moments.length) {
      return `EXAMPLES — no moment from this recording could be checked word for word against the transcript, so give NO specific classroom example: describe the strength and the growth area in general terms. ${never.replace(' unless it is in these moments', '')} In the growth part you may suggest something to try next time, said clearly as a suggestion.

`;
    }
    const list = moments.map((m, i) => `${i + 1}. "${m.quote}"${m.about ? ` — ${m.about}` : ''}`).join('\n');
    return `EXAMPLES — moments from the teacher's own recording; each quote was checked against the transcript:
${list}
- The strength's specific example MUST be one of these moments: say its words exactly as written above, in quotation marks, and what it showed.
- ${never}
- In the growth part you may suggest something NEW to try next time — say it clearly as a suggestion, never as something that happened.

`;
  }

  /**
   * @param {object} observationData - analysis (projected for the voice) + conversation + fidelity fields
   * @param {string} language - 'en' or 'ur'
   * @param {object} [grounding] - { transcript }: the lesson transcript the script's examples must come from
   * @returns {Promise<string>} the script TTS speaks (and analysis_data.voice_debrief_script keeps)
   */
  static async summarizeForVoiceDebrief(observationData, language = 'ur', grounding = {}) {
    try {
      logToFile('Generating voice debrief summary', { language });
      const VG = require('./coaching/voice-grounding');
      const transcript = (grounding && grounding.transcript) || '';
      const analysis = (observationData && observationData.analysis) || {};
      const moments = VG.groundedMoments(analysis, transcript);

      const prompt = `Create a 90-second voice message script summarizing this classroom observation.

OBSERVATION DATA:
${JSON.stringify(observationData, null, 2)}

TARGET LANGUAGE: ${language === 'en' ? 'English' : 'Urdu'}

STRUCTURE (90 seconds total):
1. Greeting (10 seconds)
2. One major strength, its example ONLY as EXAMPLES below allows (30 seconds)
3. One growth opportunity with actionable suggestion (40 seconds)
4. Encouraging closing (10 seconds)

${GPT5MiniService.voiceScoreRule(observationData, language)}${voiceFidelityRule(observationData)}

${GPT5MiniService.voiceExamplesRule(moments)}
TONE:
- Warm, respectful, mentor-like
- Conversational (as you would speak naturally)
- Supportive and growth-oriented
- NOT overly formal or academic

${language === 'ur' ? `
URDU LANGUAGE NOTES:
- Use natural Pakistani Urdu (not overly formal)
- Use respectful form (آپ not تم)
- Keep sentences flowing naturally for speech
- GENDER — YOUR OWN voice (the coach speaking) is FEMALE. When you refer to
  yourself in the first person, use FEMALE Urdu verb forms: "کر رہی ہوں" (not
  "کر رہا ہوں"), "دیکھتی ہوں", "سمجھتی ہوں". NEVER the male "کر رہا ہوں / دیکھتا ہوں".
- GENDER (teacher) — the teacher may be a man or a woman, so keep everything you
  say ABOUT or TO the teacher gender-neutral: address as آپ and use the respectful
  آپ-imperative (کریں، دیں، آزمائیں), never a gendered second-person verb stem.
${voiceLanguageRules('ur')}
` : `
ENGLISH LANGUAGE NOTES:
- Use simple, clear language
- Keep tone warm and encouraging
${voiceLanguageRules('en')}
`}

AVOID:
- Long lists or overwhelming detail
- Overloading with technical terms (but any English term you DO use stays in English — see the voice rules above)
- Being overly critical or negative
- Rushed or incomplete thoughts

OUTPUT — reply with ONE JSON object and nothing else: {"greeting": "...", "strength": "...", "growth": "...", "closing": "..."} — the four parts of the STRUCTURE above, each holding exactly the words to be spoken (no stage directions, no labels, no markdown). They are spoken one after another as one voice note.`;

      const draft = async (text) => {
        const response = await this.openai.chat.completions.create({
          model: modelFor('coaching.voiceDebrief'),
          job: 'coaching.voiceDebrief',
          messages: [{ role: 'user', content: text }],
          response_format: { type: 'json_object' },
          max_completion_tokens: VOICE_DEBRIEF_OUTPUT_TOKENS + VOICE_DEBRIEF_REASONING_HEADROOM,
          temperature: 0.7
        });
        // Spoken by TTS and kept as analysis_data.voice_debrief_script — Urdu script only.
        const sections = require('./coaching/urdu-script-only').urduScriptOnly(
          VG.parseSections(response.choices[0].message.content), 'voice_debrief_script');
        return { sections, tokens: response.usage && response.usage.completion_tokens };
      };

      // bd-r2uzg1.18.10: the praise may only name an activity or material the recording (or her photos, or
      // her own reflection) has. A draft that names one it does not is written again once, with the reason;
      // if the second still does, the sentences that name it are dropped before anything is spoken.
      const ctx = { transcript, analysis };
      let { sections, tokens } = await draft(prompt);
      const first = VG.checkVoiceScript(sections, ctx);
      let outcome = first.ok ? 'grounded' : 'rewritten';
      if (!first.ok) {
        const named = [...new Set(first.problems.map((p) => p.what.replace(/_/g, ' ')))].join(', ');
        ({ sections, tokens } = await draft(`${prompt}

YOUR LAST DRAFT WAS REJECTED: it described ${named} as part of this lesson, and none of that is in the teacher's recording. Write the whole script again without ${named}; take the strength's example only from the moments under EXAMPLES.`));
        const second = VG.checkVoiceScript(sections, ctx);
        if (!second.ok) {
          sections = VG.stripUngrounded(sections, second.problems);
          outcome = 'stripped';
        }
        // Concept ids and parts only — never her words.
        logToFile('Voice debrief named an activity not in the recording', {
          language,
          firstDraft: first.problems.map((p) => `${p.section}:${p.what}`),
          secondDraft: second.problems.map((p) => `${p.section}:${p.what}`),
          outcome,
        }, 'warn');
      }

      const script = VG.joinSections(sections);

      logToFile('Voice debrief script generated', {
        language,
        scriptLength: script.length,
        tokens,
        groundedMoments: moments.length,
        grounding: outcome,
      });

      return script;
    } catch (error) {
      logToFile('❌ Error generating voice debrief', {
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Calculate cost based on GPT-5 mini pricing
   * @private
   */
  static _calculateCost(usage) {
    // bd-lk7e3f.31.7: what OpenRouter billed, when it says (every OpenRouter response carries usage.cost), so the
    // session's analysis_cost stays true whichever model scored it. The estimate below is gpt-5-mini's list price,
    // kept only for a lane that reports no cost.
    if (usage && Number.isFinite(usage.cost)) return usage.cost;
    const INPUT_COST = 0.25 / 1_000_000; // $0.25 per 1M tokens
    const OUTPUT_COST = 2.00 / 1_000_000; // $2.00 per 1M tokens
    const CACHED_COST = 0.025 / 1_000_000; // $0.025 per 1M cached tokens (90% discount)

    const inputTokens = usage.prompt_tokens || 0;
    const outputTokens = usage.completion_tokens || 0;
    const cachedTokens = usage.prompt_tokens_cached || 0;

    // Non-cached input tokens = total input - cached
    const nonCachedInputTokens = inputTokens - cachedTokens;

    const cost = (nonCachedInputTokens * INPUT_COST) +
                 (cachedTokens * CACHED_COST) +
                 (outputTokens * OUTPUT_COST);

    return parseFloat(cost.toFixed(6));
  }
}

/**
 * bd-5n1a2 — FICO/HOTS/TEACH: the enhance prompt is OECD-shaped, so the LLM
 * both drops framework-native structure AND sometimes emits its OWN `scores`
 * (real numbers restructured under a nested `overall` key — prod 57484afc
 * rendered "0%" because the adapter's flat `scores.overall_percentage` read
 * found nothing). The framework-computed `domains`/`scores` are the single
 * source of truth, so for non-OECD frameworks they ALWAYS overwrite the LLM's
 * output — presence of an LLM-emitted key is never a reason to keep it.
 */
// Queue #282: what a model prompt may see of an analysis (no V3 or raw-read keys on a v6 one): fico17-v6/model-view.js.
GPT5MiniService.modelView = (analysis) => require('./coaching/frameworks/fico17-v6/model-view').modelView(analysis);

GPT5MiniService._preserveFrameworkShape = function (enhancedAnalysis, analysisData) {
  const originalFramework = analysisData?.framework;
  if (originalFramework && originalFramework !== 'oecd') {
    enhancedAnalysis.framework = originalFramework;
    if (analysisData.domains) enhancedAnalysis.domains = analysisData.domains;
    if (analysisData.scores) enhancedAnalysis.scores = analysisData.scores;
    // Preserve EVERY first-pass key the enhance output lacks — not an allowlist.
    // The enhance prompt is OECD-shaped and cannot know framework-native keys;
    // the five-key allowlist this replaces silently dropped `focus_area` (the
    // scorer's own next-step for the teacher: present on 0 of 1,853 reflected
    // prod sessions vs 1,907 of 1,909 un-reflected ones) and would have dropped
    // the feedback-uptake `uptake` tally the same way. Additive only: a key the
    // enhance pass DID emit is never overwritten here.
    for (const key of Object.keys(analysisData)) {
      if (analysisData[key] !== undefined && enhancedAnalysis[key] === undefined) {
        enhancedAnalysis[key] = analysisData[key];
      }
    }
    // Drop the OECD-shape junk the LLM emitted — it has null competency_scores
    // that would confuse the OECD-fallback transformer if framework dispatch
    // ever drifted back to OECD.
    for (const k of [
      'goal1_formative_assessment',
      'goal2_student_engagement',
      'goal3_quality_content',
      'goal4_classroom_interaction',
      'goal5_classroom_management',
      'domain4_professional_responsibilities',
    ]) {
      delete enhancedAnalysis[k];
    }
    logToFile('[enhance] non-OECD framework — restored framework domains/scores over enhance output', {
      framework: originalFramework,
      domainsCount: enhancedAnalysis.domains ? Object.keys(enhancedAnalysis.domains).length : 0,
    });
  } else if (analysisData?.framework === 'oecd' && !enhancedAnalysis.framework) {
    // Keep OECD stamped so the report-side dispatch doesn't re-fall-through to oecd via null.
    enhancedAnalysis.framework = 'oecd';
  }
  // bd-qix9oh fix-dc (T6.3, CONTRACTS §11.3): the keys written by code, not by any scorer, ride through for EVERY
  // framework value (absent and 'oecd' included); report-generator writes this blob whole, so a key missing here is
  // gone. The first pass is their only source: an enhance-emitted copy never wins. scores.rubric is the v6 stamp that
  // keeps a row out of V3 averages (fico17-v6/stamp.js), so it survives even when the enhance pass's scores are kept.
  if (analysisData) {
    for (const key of ['observe2', 'dc', 'shadow', 'transcript_quality']) {
      if (analysisData[key] !== undefined) enhancedAnalysis[key] = analysisData[key];
    }
    const rubric = analysisData.scores && analysisData.scores.rubric;
    if (rubric !== undefined) enhancedAnalysis.scores = { ...(enhancedAnalysis.scores || {}), rubric };
  }
  // bd-ra8xu.52: a self-recording reported on FICO17 v6 (fico_dc_rubric 'v6') keeps its v6 record exactly as the first
  // pass wrote it: the OECD-shaped enhance pass sees it and may echo or rewrite any of it. V3 analyses never have these.
  if (analysisData && analysisData.framework === 'fico17_v6') {
    // Queue #282: indicator_set ('dc11') and dropped_six are part of that record; losing indicator_set (prod smoke, 25 Nov)
    // silently turned off the report's 11-only rules.
    for (const key of ['levels', 'combined_evidence', 'rubric', 'prompt_version', 'transcript_quality', 'v3_fico', 'dc', 'shadow', 'indicator_set', 'dropped_six']) {
      if (analysisData[key] !== undefined) enhancedAnalysis[key] = analysisData[key];
    }
  }
  return enhancedAnalysis;
};

module.exports = GPT5MiniService;
