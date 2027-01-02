import type { Obs612Summary } from "../lib/obs612";

export interface User {
  firstName: string;
  lastName: string;
  phoneNumber: string;
  /** The user's registered country (users.country on the API). Optional
   *  because older API responses may omit it. */
  country?: string | null;
  /**
   * bd-2434 (Leader Portal): the user's role (users.role on the API). Decides
   * whether the portal shows the school-leader dashboard vs the teacher
   * experience. Optional because older API responses may omit it (→ teacher).
   * See src/portal/lib/leaderRole.ts (LEADER_ROLES / isLeader).
   */
  role?: string | null;
  /**
   * bd-3wb0s: her own school's name, for the My account page (/dashboard only;
   * users.school_id → schools.name, else the legacy users.school_name). Null
   * when unknown — a coach who covers many schools has none.
   */
  schoolName?: string | null;
  /**
   * The area she came in by, from the link on a template (WhatsApp's own
   * browser): 'training' or 'lessons'. The session reads that area only
   * (lib/linkSession.ts). Null for a password login; absent in older API responses.
   */
  sessionScope?: string | null;
  /**
   * bd-s6qbts.3 — an analytics-only account (app_settings.portal_analytics_only lists her users.id): she sees the
   * schools analytics page and nothing else (lib/homeRoute.ts). Sent on /login, /me and /dashboard; absent in older
   * API responses, which means false. Only a literal true counts.
   */
  analyticsOnly?: boolean;
}

/**
 * What she has completed, and where she is up to.
 *
 * Deliberately no total. A teacher is scoped to certain levels by her
 * programme AND is not expected to finish everything inside that scope, so
 * any denominator states a target that does not exist — and makes real
 * progress read as permanent incompleteness.
 */
export interface TrainingProgressSummary {
  modulesCompleted: number;
  /** The level she is furthest into, or null before she has started. */
  currentLevel: string | null;
}

export interface DashboardStats {
  totalCoachingSessions: number;
  /** Exam papers she has asked the generator for. */
  totalAssessments: number;
  training: TrainingProgressSummary;
}

export interface LessonPlan {
  id: string;
  title: string;
  subject?: string;
  grade_level?: string;
  content_type: 'lesson_plan' | 'presentation';
  gamma_url?: string;
  pdf_url?: string;
  created_at: string;
}

export interface CoachingSession {
  id: string;
  date: string;
  duration: number;
  overallScore: number;
  /** null until the session has been scored — never a stand-in zero. */
  maxScore: number | null;
  percentage: number | null;
  /** The framework she was actually scored on: 'fico' for every NIETE region. */
  framework?: string | null;
  /** bd-5rz1v — what the lesson was about, as its analysis found it. */
  topic?: string | null;
  subject?: string | null;
  /**
   * bd-5rz1v.6.4 — a coach's observation of her, served only once the coach
   * sent it to her. null for her own lessons.
   */
  observation?: ObservationOfHer | null;
}

/** Who observed her and when (the list); the detail adds the report as WhatsApp delivered it. */
export interface ObservationOfHer {
  observerName: string | null;
  observedAt: string | null;
  sentAt: string | null;
  reportImageUrl?: string | null;
  caption?: string | null;
  companionText?: string | null;
}

/**
 * One indicator inside a domain, with the quote from her own lesson that
 * justifies its score. This is the most useful thing in the payload and has
 * never been visible on any surface.
 */
export interface BreakdownIndicator {
  id: string | null;
  name: string | null;
  score: number | null;
  evidence: string | null;
  evidence_summary: string | null;
  /**
   * FICO gates seven Section F indicators on the subject, so a maths lesson is
   * scored out of 42 and a literacy one out of 44. `false` means the question
   * was never asked — not a mark she lost.
   */
  applicable: boolean;
}

/** One scored domain. `key` is the printed rubric's section letter (B/C/D/F). */
export interface BreakdownGroup {
  key: string;
  domainKey: string;
  name: string;
  score: number;
  max: number;
  pct: number;
  indicators: BreakdownIndicator[];
  /** A section the paper could not assess (no bar). The bot writes its `why` in code, never the model. */
  notAssessed?: boolean;
  /** bd-foyqpc — the bot's words for a not-assessed section, in her language (what the WhatsApp report says). */
  notAssessedWords?: string;
  why?: string;
}

/**
 * The framework-correct score breakdown, built by the BOT.
 *
 * The portal names no framework and no domain: it renders what comes back, so
 * a sixth framework never requires a portal change. Groups arrive
 * strongest-first, so the weakest is last and is the one worth opening.
 */
export interface ScoreBreakdown {
  framework: string | null;
  /** The scale one INDICATOR is scored on (FICO: 2), so it can be banded. */
  scaleMax?: number | null;
  language: string;
  overall: number | null;
  marks: number | null;
  max: number | null;
  groups: BreakdownGroup[];
}

/** A question Rumi asked her, and her own answer. Read-only on the portal. */
export interface ReflectionEntry {
  question: string | null;
  answer: string | null;
  language: string | null;
  asked_at: string | null;
  answered_at: string | null;
}

export interface PrioritizedAction {
  action?: string | null;
  commitment?: string | null;
  language?: string | null;
  /** Her yes/no, when she answered it on WhatsApp. */
  teacher_response?: string | null;
  /** v10 test (C/D): the one move picked from the plan, as on her slim image and the next plan's caption. */
  thing_to_try?: { move_id?: string | null; text?: string | null; tag?: string | null } | null;
}

export interface AnalysisData {
  overall_score: {
    points: number;
    max_points: number | null;
    percentage: number | null;
  };
  executive_summary?: string | null;
  strengths: string[];
  growth_opportunities: string[];
  recommendations: string[];
  notable_moments?: unknown[];
  /** `{ status: 'lp_absent' }` when she attached no plan — honest, not a gap. */
  lp_fidelity?: { status?: string } | null;
  photo_analysis?: unknown;
}

/**
 * bd-fmf24g.10 — the written part of her report, as the bot stored it when it rendered the report image
 * (analysis_data.report_narrative) and the server maps it. Null on a session that has none (older lessons,
 * or a narrative that never generated): the page then leaves those sections out.
 */
export interface ReportNarrative {
  headline: string;
  identity: string;
  moments: Array<{ title: string; quote: string; why: string }>;
  strength: { title: string; note: string } | null;
  horizon: { title: string; note: string } | null;
  /** The per-section "why" lines, by the section's domainKey. */
  domainWhys: Record<string, string>;
  language: string | null;
  /** bd-foyqpc — the lesson's topic as her WhatsApp report names it (her language); null on older sessions. */
  topic?: string | null;
  /** bd-z3cadk — the note under the progress graph on her WhatsApp report. */
  journeyNote?: string | null;
  /** Queue #472 — the focused (TDE) report's banner: name + since; absent for everyone else. */
  focusBanner?: { label: string; skill: string; since: string } | null;
}

/** bd-gzfdu9 (VIDREC, SPEC §4.7) — GET /coaching-session/:id `video_recommendation`: one clip, its /v player link. */
export interface VideoRecommendation {
  title: string | null;
  /** Always null (SPEC v1.2.1: no surface shows the ladder level). */
  levelLabel: string | null;
  durationS: number | null;
  /** The clip's spoken language ('ur' | 'en'), null when unknown. */
  language: string | null;
  reason: string | null;
  thumbUrl: string | null;
  href: string;
}

export interface SessionDetail extends CoachingSession {
  status?: string;
  /** bd-ra8xu.43 — the rubric this session was scored with, from what was stored (e.g. "FICO V3"); null when none. */
  rubric?: string | null;
  /** HER lesson recording. Present on 100% of sessions, never served before. */
  lessonAudioUrl?: string | null;
  /** The coach's spoken feedback — what the "Session Recording" player used to play. */
  debriefAudioUrl?: string | null;
  /** Legacy alias, now pointing at her lesson. */
  audioUrl?: string | null;
  transcript?: string;
  transcriptLanguage?: string | null;
  reportUrl?: string | null;
  /** 897 of 914 stored reports are png, despite the column name. */
  reportFormat?: 'png' | 'pdf';
  reportPdfUrl?: string | null;
  lessonPlanUrl?: string | null;
  hasLessonPlan?: boolean;
  /** bd-kijmb8 — the plan linked to this recording and whether the page can open it (the Lesson plan button). */
  lessonPlan?: { source: 'library' | 'own' | 'none'; openable: boolean; fileKind: 'pdf' | 'image' | 'word' | null; title: string | null };
  photoUrls?: string[];
  breakdown?: ScoreBreakdown | null;
  reportNarrative?: ReportNarrative | null;
  /** bd-z3cadk — the same recording was sent before; the earlier report was reused. */
  duplicate?: boolean;
  /** bd-z3cadk — the date of the report shown (the original's, for a repeat). */
  reportDate?: string | null;
  /** bd-z3cadk — the WhatsApp report's "Last time we asked" block, in the report's language. */
  lastAsked?: { text: string; status: string; statusLabel: string; line: string } | null;
  /** bd-gzfdu9 (VIDREC) — the recommended training clip; absent while VIDEO_RECO_ENABLED is off, null when none. */
  video_recommendation?: VideoRecommendation | null;
  reflection?: ReflectionEntry[];
  prioritizedAction?: PrioritizedAction | null;
  /** bd-pni007 — an FDE visit: its block, shown instead of the FICO report body; null for every other session. */
  obs612?: Obs612Summary | null;
  analysisData: AnalysisData;
}

export interface ScoreTrend {
  date: string;
  score: number;
  percentage: number;
}

export interface GoalBreakdown {
  name: string;
  score: number;
  maxScore: number;
  /** Averaged ACROSS sessions, not read off the latest one. */
  percentage: number;
  /** How many sessions this domain was scored in. */
  sessions?: number;
}

export interface AnalyticsInsights {
  totalSessions: number;
  averageScore: number;
  improvement: number;
  /** null until something has been scored — never a guess. */
  bestGoalArea: string | null;
  focusArea: string | null;
}

export interface CoachingAnalytics {
  overallScoreTrend: ScoreTrend[];
  goalAreaBreakdown: GoalBreakdown[];
  insights: AnalyticsInsights;
}

export interface Pagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ApiResponse<T> {
  success: boolean;
  error?: string;
  data?: T;
}

// Issue #7: Video Library Types
export interface VideoRequest {
  id: string;
  topic: string;
  language: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  video_url?: string;
  pdf_url?: string;
  slide_urls?: string[];
  thumbnailUrl?: string; // Presigned URL from backend
  generation_time_seconds?: number;
  created_at: string;
  completed_at?: string;
}

export interface VideoSlide {
  slideId: number;
  title: string;
  narration: string;
  startUrl?: string;
  endUrl?: string;
}

export interface VideoDetail extends VideoRequest {
  script_data?: {
    slides: VideoSlide[];
    audioDurations: number[];
  };
  slide_urls?: string[];
  thumbnailUrl?: string; // Presigned URL from backend
  current_step?: number;
  error_message?: string;
}

// ============================================================================
// Leader Portal (bd-2434) — the school-leader "My Patch" surface.
// ============================================================================

/** One teacher in a leader's patch (leader_teachers ∩ Rumi activity). */
export interface LeaderPatchTeacher {
  teacherExtId: string | null;
  name: string | null;
  phone: string | null;
  onRumi: boolean;
  rumiUserId: string | null;
  coachingSessions: number;   // sessions the teacher recorded herself
  observations: number;       // bd-2671: visits by a coach (/observe)
  lessonPlans: number;
  // per-feature engagement, so the landing view can be organised by
  // feature. attendanceSessions is registers SHE took, not her own presence.
  attendanceSessions: number;
  trainingModules: number;    // COMPLETED modules, distinct
  lastSessionAt: string | null;
  lastScore: number | null;   // framework-agnostic %, null if never coached
  focusArea: string | null;   // bd-2672: the named area, not just "Focus Area"
  schoolName: string | null;
  emis: string | null;
  /** The roster carries principals too; the teacher lists leave them out. */
  isPrincipal?: boolean;
}

/** My Patch headline KPIs + focus list (GET /leader/overview). */
export interface LeaderOverview {
  totalTeachers: number;
  onRumi: number;
  notOnRumi: number;
  totalCoachingSessions: number;
  totalLessonPlans: number;
  // patch-wide feature engagement for the landing tiles, plus the
  // reach counts, which are the honest figure: 21 registers across 19 teachers
  // reads healthy until you learn one teacher took all 21.
  totalAttendanceSessions: number;
  totalTrainingModules: number;
  teachersMarkingAttendance: number;
  teachersInTraining: number;
  scoredTeachers: number;
  avgLastScore: number | null;
  focus: LeaderPatchTeacher[];
}

/**
 * School-level coaching analytics for a principal — GET /leader/school-analytics
 * (bd-60117).
 *
 * Domains are DISCOVERED from the data, never a fixed list: NIETE has two
 * coexisting rubrics in live sessions, and `sessions` says how many sessions
 * each domain was actually measured in so a rarely-scored domain cannot be
 * misread as the school's weakness.
 */
export interface SchoolDomainScore {
  key: string;
  name: string;
  percentage: number;
  sessions: number;
}

export interface SchoolAnalytics {
  totalSessions: number;
  /** null — not 0 — when the school has no scored session yet. */
  averageScore: number | null;
  /** Doubles as the coaching-history list — each point is one observed lesson. */
  scoreTrend: Array<{
    date: string;
    percentage: number;
    points: number | null;
    maxPoints: number | null;
    /** Whose lesson. Only shown when the view is not already one teacher. */
    teacherName: string | null;
  }>;
  domainBreakdown: SchoolDomainScore[];
  /** Human Observations (a coach or principal in class) vs Digital Coach
   *  Observations (the teacher recorded her own lesson). Ratings use Human only. */
  humanObservations?: number;
  digitalCoachObservations?: number;
  /** The three STEPS areas from Human Observations, strongest first. */
  areas?: Array<{ key: 's' | 't' | 'e'; name: string; pct: number; band: string; observations: number }>;
  /** Both kinds, per month ("2026-09", Pakistan time), oldest first. */
  byMonth?: Array<{ month: string; human: number; digitalCoach: number }>;
  /** Both kinds, newest first. `percentage` is null on a Digital Coach Observation. */
  observations?: Array<{ date: string; kind: 'human' | 'digital_coach'; percentage: number | null; teacherName: string | null }>;
  strongestDomain: string | null;
  focusDomain: string | null;
}

/**
 * STEPS "P" — Presence (bd-60118). Teacher and student presence stay SEPARATE:
 * the 60:40 weighting between them was never locked (Sabeena, 2026-08-10:
 * adjust after the pilot), so there is deliberately no combined figure.
 */
export interface SchoolPresence {
  teacher: {
    records: number;
    present: number;
    absent: number;
    leave: number;
    /** null — not 0 — when nothing has been marked. Leave is out of the denominator. */
    presentPct: number | null;
  };
  student: {
    sessions: number;
    totalMarked: number;
    present: number;
    presentPct: number | null;
  };
}

/** STEPS "S" — the principal's own quarterly supervisor remarks (bd-60118). */
export interface SchoolRemarkIndicator {
  key: string;
  ordinal: number;
  name: string;
  /** Mean of the 1..4 rubric scores. */
  average: number;
  percentage: number;
  teachers: number;
}

export interface SchoolRemarks {
  /** Committed forms only — a part-answered form is not a result. */
  submitted: number;
  averagePct: number | null;
  indicatorBreakdown: SchoolRemarkIndicator[];
  focusIndicator: string | null;
}

export interface SchoolAnalyticsResponse {
  success: boolean;
  /** bd-r2uzg1.21.4 — true when the principal's account names no school (users.school_id empty): nothing to count. */
  noSchool?: boolean;
  /** The date window the server applied; null ends are open (all time). */
  range?: { from: string | null; to: string | null };
  school: {
    name: string | null;
    totalTeachers: number;
    onRumi: number;
    totalLessonPlans: number;
    /** Question papers that finished generating (status 'ready'). */
    totalExams?: number;
  };
  /** Set when ?teacherId= narrowed the view to one teacher. */
  focusTeacher: { id: string; name: string } | null;
  /** Everyone in the school, for the filter control. */
  teachers: Array<{ id: string; name: string; isPrincipal: boolean }>;
  analytics: SchoolAnalytics;
  presence: SchoolPresence;
  remarks: SchoolRemarks;
}

/** One quarterly remark a teacher received — submitted forms only. */
export interface RemarkReceived {
  cycleName: string | null;
  submittedAt: string | null;
  comment: string | null;
  areas: Array<{ ordinal: number; name: string; score: number }>;
}

/** GET /my-analytics — a teacher's own Analytics page. */
export interface MyAnalyticsResponse {
  success: boolean;
  range?: { from: string | null; to: string | null };
  totals: { lessonPlans: number; examsGenerated: number };
  analytics: SchoolAnalytics;
  presence: SchoolPresence;
  remarksReceived: RemarkReceived[];
}

/**
 * Attendance detail (GET /leader/attendance) — bd-60123.
 *
 * The unit is a PERSON-DAY: `chances` = people x school days. Unmarked
 * person-days are their own block, so thin coverage cannot hide inside the
 * numerator the way a bare percentage lets it.
 */
export interface AttendanceGroup {
  name: string;
  /** Roster size — the largest register ever recorded for this group. */
  people: number;
  days: number;
  /** people x days. */
  chances: number;
  present: number;
  absent: number;
  neverMarked: number;
  /** How many of the window's days this group was marked at all. */
  markedDays: number;
}

export interface AttendanceDayCell {
  date: string;
  marked: boolean;
  total: number | null;
  /** null — never 0 — when nobody marked that day. */
  present: number | null;
  absent: number | null;
}

export interface AttendanceByDay {
  name: string;
  days: AttendanceDayCell[];
}

export interface AttendanceSection {
  groups: AttendanceGroup[];
  byDay: AttendanceByDay[];
}

export interface AttendanceResponse {
  success: boolean;
  from: string;
  to: string;
  focusTeacher: { id: string; name: string } | null;
  teachers: Array<{ id: string; name: string; isPrincipal: boolean }>;
  schoolDays: string[];
  students: AttendanceSection;
  staff: AttendanceSection;
}

/** The coach's /observe world (GET /leader/observations) — bd-2455. */
export interface LeaderScheduledObservation {
  id: string;
  teacherName: string | null;
  schoolName: string | null;
  schoolExtId: string | null;
  teacherExtId: string | null;
  scheduledFor: string | null;   // YYYY-MM-DD
  scheduledSlot: string | null;  // e.g. "09:30"
  overdue: boolean;
}

export interface LeaderObservationSession {
  id: string;
  createdAt: string | null;
  // bd-2670: resolved from the linked schedule → the name given at send →
  // the bound teacher's account. Null only when nothing identifies her.
  teacherName: string | null;
  teacherUserId: string | null;
  schoolName: string | null;
  emis: string | null;           // '509' from school_ext_id 'niete:509'
  status: string;
  debriefStatus: string | null;
  score: number | null;          // framework-agnostic %
  reportPdfUrl: string | null;
}

export interface LeaderObservationsData {
  upcoming: LeaderScheduledObservation[];
  pendingDebriefs: LeaderObservationSession[];
  completed: LeaderObservationSession[];
}

/** Single teacher detail (GET /leader/teacher/:id) — patch-membership guarded. */
export interface LeaderTeacherDetail {
  teacher: { rumiUserId: string; name: string; phone: string; onRumi: boolean };
  stats: {
    coachingSessions: number;
    lessonPlans: number;
    readingAssessments: number;
    /**
     * still computed, still sent, NOT rendered in the leader UI.
     * Hiding is a render decision; the pipeline that produces this is untouched.
     */
    lastScore: number | null;
    /** The newest written summary — what the leader reads instead. */
    lastSummary: string | null;
  };
  sessions: Array<{
    id: string;
    date: string;
    score: number | null;
    points: number | null;
    maxPoints: number | null;
    /** analysis_data.executive_summary — prose, 2-3 lines. Null on old rows. */
    summary: string | null;
  }>;
}


// ---------------------------------------------------------------------------
// Classes
//
// `gradeLabel` / `subjects[].label` arrive already localised for this teacher —
// the labels live in ONE catalog in the bot process, so the portal never keeps a
// second copy of the grade or subject vocabulary. `gradeCode` / `subjects[].code`
// are the canonical reference-table codes and are what any logic should key on.
// ---------------------------------------------------------------------------

export interface ClassSubject {
  code: string;
  label: string;
}

export interface TeacherClass {
  classId: string;
  gradeCode: string;
  gradeLabel: string;
  section: string | null;
  shiftCode: string;
  sessionCode: string;
  isClassTeacher: boolean;
  /** "Grade 4 - A", ready to render. */
  display: string;
  subjects: ClassSubject[];
}

export interface ClassOption {
  code: string;
  label: string;
}

export interface ClassesResponse {
  success: boolean;
  classes: TeacherClass[];
  /** False when the account cannot yet have a class created (no school on file). */
  canAdd: boolean;
  currentSession: string | null;
  grades: ClassOption[];
  subjects: ClassOption[];
  /** Closed vocabularies. A section support adds appears here without a deploy. */
  sections: ClassOption[];
  shifts: ClassOption[];
}

export interface CreateClassPayload {
  gradeCode: string;
  section?: string | null;
  shiftCode?: string;
  subjectCodes?: string[];
  isClassTeacher?: boolean;
}

export interface CreateClassResponse {
  success: boolean;
  class?: {
    classId: string;
    gradeCode: string;
    section: string | null;
    sessionCode: string;
  };
  created?: boolean;
  /** Reported alongside success: the class was saved, these claims were declined. */
  classTeacherTaken?: boolean;
  subjectsTaken?: string[];
  error?: string;
}


export interface RosterStudent {
  studentId: string;
  studentName: string;
  fatherName: string | null;
  rollNumber: number | null;
  enrolledOn: string | null;
}

export interface AddStudentsResponse {
  success: boolean;
  /** How many children were actually enrolled. */
  added?: number;
  /** Already on the roster, or repeated within the paste — not an error. */
  duplicates?: number;
  /** Cut by the paste cap. Surfaced so nobody wonders where their students went. */
  dropped?: number;
  error?: string;
}


/**
 * bd-7hyj7 — GET /api/portal/coaching-session/:id/progress.
 * `reflection` is set only for a PORTAL session whose question is ready; a
 * WhatsApp session's debrief is in her chat. `shortRecording` is null until
 * transcription has measured the audio.
 */
export type CoachingStage =
  | 'queued' | 'transcribing' | 'analysing' | 'reflection' | 'report' | 'done' | 'stopped'
  /** bd-aqotzx — the recording did not sound like a class; waiting for her yes/no. */
  | 'confirm_class';

export interface CoachingProgress {
  id: string;
  status: string;
  stage: CoachingStage;
  source?: 'portal' | 'whatsapp';
  /** audioUrl (bd-czmyoh): the question as a voice note, as on WhatsApp; absent when it could not be voiced. */
  reflection: { questionNumber: number; question: string; audioUrl?: string } | null;
  reportReady?: boolean;
  shortRecording?: boolean | null;
  hasLessonPlan?: boolean;
  photoCount?: number;
  /** bd-aqotzx — why a stopped session stopped: 'not_a_class' | 'not_a_class_no_answer' | 'too_short' | … */
  stopReason?: string | null;
  /** bd-8sr958 — a stopped lesson whose damaged file the team is recovering (app_settings.recording_repair on): no Send again. */
  recovering?: boolean;
  /** bd-z3cadk — the same recording was sent before; the earlier report was reused. */
  duplicate?: boolean;
  createdAt?: string;
}

/* ── bd-s6qbts.3 — GET /api/portal/analytics/schools (PLAN v3 §3) ──────────────────────────────────────────────── */

/**
 * The numbers for one school, one region or the whole selection. Counts of things that happened in the window;
 * `teachersOpenedLp`, `teachersTrained` and `teachersWithDc` are read as "x of `teachers`". An average is null when
 * nothing was scored (its n is 0); a count is never null — 0 is a real 0. No LPs generated (bd-wfl8oz). The page
 * shows avgFico / avgHitl (out of 100) as "64.8%" and nothing else as a percentage (bd-97x22y.2); coach visits come
 * from their own read (CoachingAnalyticsResponse).
 *
 * With `minTeachers` in the answer an average is also null when it was left out; its n still says how many were scored.
 */
export interface SchoolsAnalyticsCounts {
  teachers: number;
  /** v7: LPs opened. v8 (basis.teachers 'rdf'): lesson plans used — the same number as lpsUsed. */
  lpsOpened: number;
  teachersOpenedLp: number;
  /** v8 — "Lesson plans used": the RDF's lp_use (lesson_plans rows + app opens, deduped as the RDF does). */
  lpsUsed?: number;
  /** v8 — teachers with at least one lesson plan used ("x of N"). */
  teachersUsedLp?: number;
  /** bd-9vkl9x — training modules completed in the window, each counted once per teacher. */
  trainingModules: number;
  /** bd-9vkl9x — teachers who completed at least one module in the window. */
  teachersTrained: number;
  dcObservations: number;
  teachersWithDc: number;
  humanObservations: number;
  avgFico: number | null;
  ficoN: number;
  avgHitl: number | null;
  hitlN: number;
}

export interface SchoolsAnalyticsOverview extends SchoolsAnalyticsCounts {
  schools: number;
}

/**
 * The view's principals and their own activity in the window, by the teachers' definitions. Apart from every teacher
 * number: none of these people is in `overview.teachers`. Scoped by the filter, as the overview is.
 */
export interface PrincipalsSummary {
  total: number;
  lpsOpened: number;
  openedLp: number;
  dcObservations: number;
  withDc: number;
  trainingModules: number;
  trained: number;
}

/** One of the six ICT regions; all six are listed whatever the filter. Schools outside them are not counted anywhere. */
export interface SchoolsAnalyticsRegion extends SchoolsAnalyticsCounts {
  region: string;
  schools: number;
}

export interface SchoolsAnalyticsSchool extends SchoolsAnalyticsCounts {
  schoolId: string;
  emis: string | null;
  /** null on a v8 "No school" row. */
  name: string | null;
  region: string;
  /** v8 — the sector's teachers with no school on FDE's list in that sector (schoolId 'no-school:<sector>'). */
  noSchool?: boolean;
}

/**
 * v8 — which rule each list follows (the server falls back to v7 for a list it cannot read) and the snapshot dates.
 *   schools  'fde' = FDE's programme list · 'all' = every active school in the six regions (v7)
 *   teachers 'rdf' = the RDF's Primary + 6-12 populations · 'roster' = teachers at a school today (v7)
 *   coaches  'rdf' = the RDF coach roster · 'leader_schools' = coaches with a school on record (v7)
 */
export interface AnalyticsBasis {
  schools: 'fde' | 'all';
  teachers: 'rdf' | 'roster';
  coaches: 'rdf' | 'leader_schools';
  asOf: { schools: string | null; teachers: string | null; coaches: string | null };
}

/** GET /api/portal/analytics/scope: whose view this is — the viewer's organization and the regions it owns. */
export interface AnalyticsScope {
  success: boolean;
  /** region_features.organization: 'niete' (FDE's six ICT sectors), 'moawin' (Gilgit-Baltistan), … */
  organization: string;
  regions: string[];
  /** bd-97daxo.33: the view's areas (Gilgit, Baltistan) when its region is split by district; absent for FDE's view. */
  areas?: string[];
  /** bd-97daxo.33: each area's districts (dashboard/config/gb-areas.json), for the Information tab. */
  areaDistricts?: Record<string, string[]>;
}

/** bd-97daxo.33 — GET /api/portal/analytics/observers: who observed whom, FICO17 v6 (a non-FDE view only). */
export type ObserverKind = 'principal' | 'fmo' | 'other';
export type ObservedRole = 'teacher' | 'principal';
export type VisitRubric = 'v6' | 'v3' | 'hots' | 'fde612' | 'other';
export interface ObserverMean { avg: number | null; n: number }
export interface ObserverCounts {
  observations: number;
  byObserver: Record<ObserverKind, number>;
  pairs: {
    principalTeacher: number; principalPrincipal: number; fmoTeacher: number; fmoPrincipal: number;
    otherTeacher: number; otherPrincipal: number;
  };
  /** Distinct observers of each kind. */
  observers: { principal: number; fmo: number };
  teachersObserved: number;
  principalsObserved: number;
  /** Today's roster at the counted schools. */
  teachers: number;
  principals: number;
  v6: ObserverMean & { sections: { c: ObserverMean; d: ObserverMean; f: ObserverMean } };
  v3: ObserverMean;
  hots: number;
  fde612: number;
  unscored: number;
  awaitingReview: Record<ObserverKind, number>;
}
export interface ObserverVisit {
  /** Pakistan day, YYYY-MM-DD. */
  date: string;
  observer: ObserverKind;
  /** The FMO's name; null for a principal (by role only) or another observer. */
  observerName: string | null;
  observed: ObservedRole;
  rubric: VisitRubric;
  pct: number | null;
}
export interface ObserverAnalyticsResponse {
  success: boolean;
  range: { from: string | null; to: string | null };
  overview: ObserverCounts & { schools: number; areasActive: number };
  regions: Array<ObserverCounts & { region: string; schools: number }>;
  schools: Array<ObserverCounts & { schoolId: string; emis: string | null; name: string; region: string; district: string | null; visits: ObserverVisit[] }>;
}

export interface SchoolsAnalyticsResponse {
  success: boolean;
  /** The window the numbers cover, both days inclusive; null = open at that end. */
  range: { from: string | null; to: string | null };
  /** LP opens are recorded from this day (YYYY-MM-DD) only; a window starting earlier undercounts them. */
  lpOpensLoggedSince: string;
  /** v8 — absent from an older server. */
  basis?: AnalyticsBasis;
  /**
   * FDE's view with the small-groups rule on: the fewest different teachers an average may rest on. One that rests on
   * fewer, or that would give such a one away, is null while its n stays. Absent when the rule is off.
   */
  minTeachers?: number;
  overview: SchoolsAnalyticsOverview;
  /** Only where principals_visible_regions lists the view's region (never FDE's view). */
  principals?: PrincipalsSummary;
  regions: SchoolsAnalyticsRegion[];
  schools: SchoolsAnalyticsSchool[];
}

/**
 * bd-97x22y.2 — GET /api/portal/analytics/coaching (PLAN v6 §3; served by bd-97x22y.1). Same guards, window and six
 * regions as /analytics/schools, its own endpoint so the Coaching tab's cost never slows the other tabs.
 *   coaches         coaches (not test accounts) with at least one school in the region; not window-dependent
 *   coachVisits     observation_schedules marked done, scheduled on a Pakistan day in the window
 *   schoolsVisited  schools with at least one counted visit
 */
export interface CoachingAnalyticsCounts {
  coaches: number;
  coachVisits: number;
  schoolsVisited: number;
}

export interface CoachingAnalyticsRegion extends CoachingAnalyticsCounts {
  region: string;
}

export interface CoachingAnalyticsSchool {
  schoolId: string;
  emis: string | null;
  name: string;
  region: string;
  coachVisits: number;
}

export interface CoachingAnalyticsResponse {
  success: boolean;
  range: { from: string | null; to: string | null };
  overview: CoachingAnalyticsCounts;
  regions: CoachingAnalyticsRegion[];
  schools: CoachingAnalyticsSchool[];
}

/* ── bd-97x22y.4 — GET /api/portal/analytics/training-levels (PLAN v7 "Trainings") ──────────────────────────────── */

/**
 * The Primary / Mid-High toggle: NIETE's two training programmes, as the RDF counts them (v8): Primary = everyone on
 * niete_primary (levels 1-4, order 0-3), Mid/High = everyone on niete_middle_high (levels 3-4, order 2-3, and the
 * partner programmes) — any role, any school. A teacher on both programmes counts in both.
 */
export type TrainingBand = 'primary' | 'midhigh';

/**
 * One NIETE training level for a school, a region or the selection, all time. passed = holds the level's certificate
 * (the RDF's count); inProgress = no certificate, but the bot's level rule has it under way; notStarted = the rest.
 * teachers = the programme's teachers there (= passed + inProgress + notStarted); pctPassed = passed ÷ teachers × 100,
 * one decimal, null when teachers is 0.
 */
export interface TrainingLevelCounts {
  levelId: number;
  /** 0 Aspiring Teacher · 1 Emerging Practitioner · 2 Skilled Practitioner · 3 Teacher Leader. */
  levelOrder: number;
  passed: number;
  inProgress: number;
  notStarted: number;
  teachers: number;
  pctPassed: number | null;
}

/** "N of M teachers have passed all levels": passedAll = passed Teacher Leader, teachers = its teachers. */
export interface TrainingLevelsBlock {
  teachers: number;
  passedAll: number;
}

/**
 * A Mid/High programme card: passed = holds its certificate (Beaconhouse: in any subject); inProgress = activity
 * without it. teachers = the middle/high programme's teachers (I-SAPS: those of them assigned it); pctPassed = passed
 * ÷ teachers × 100, one decimal.
 */
export interface TrainingPartnerCard {
  passed: number;
  inProgress: number;
  notStarted: number;
  teachers: number;
  pctPassed: number | null;
}

/** Teachers by grade band: a teacher teaching both counts in both columns and once in the total. */
export interface TrainingBandSplit {
  middle: number;
  high: number;
  total: number;
}

/** One level of the Teacher Development Programme (I-SAPS): its own Passed / In Progress / Not Started. */
export interface TrainingIsapsLevel {
  levelId: string | null;
  levelOrder: number;
  name: string;
  passed: number;
  inProgress: number;
  notStarted: number;
  teachers: number;
  pctPassed: number | null;
}

/** The Teacher Development Programme (I-SAPS): over the teachers required to take it (HIGH), one status PER LEVEL, never one overall. */
export interface TrainingIsaps {
  teachers: number;
  levels: TrainingIsapsLevel[];
}

export interface TrainingPartners {
  oxbridge: TrainingPartnerCard;
  beaconhouse: TrainingPartnerCard;
  isaps: TrainingIsaps;
}

/** The overview's panels: her Oxbridge session funnel, her Beaconhouse per-subject table, and the I-SAPS module funnel. */
export interface TrainingPartnersDetail {
  oxbridge: TrainingPartnerCard & { sessions: Array<TrainingBandSplit & { name: string }>; completedAll: TrainingBandSplit };
  beaconhouse: TrainingPartnerCard & { levels: Array<TrainingBandSplit & { name: string }> };
  isaps: TrainingIsaps;
}

export interface TrainingLevelsRegion extends TrainingLevelsBlock {
  region: string;
  levels: TrainingLevelCounts[];
  /** Mid/High only. */
  partners?: TrainingPartners;
}

/** A school on FDE's list, or (noSchool, id 'no-school:<sector>', no name) the sector's teachers at no school on it. */
export interface TrainingLevelsSchool extends TrainingLevelsBlock {
  schoolId: string;
  emis: string | null;
  name: string | null;
  noSchool?: boolean;
  region: string;
  levels: Array<Pick<TrainingLevelCounts, 'levelOrder' | 'passed' | 'teachers' | 'pctPassed'>>;
}

export interface TrainingLevelsResponse {
  success: boolean;
  band: TrainingBand | 'all';
  /** When the server's snapshot was read (ISO); the numbers are as of then. */
  computedAt: string;
  /**
   * On Mid/High, teachers = the Mid/High cohort and passedAll = hers: NIETE Skilled Practitioner + Teacher Leader +
   * Oxbridge + Beaconhouse all passed (I-SAPS is not in it); partners carry the panels. On Primary, passedAll = passed
   * Teacher Leader.
   */
  overview: TrainingLevelsBlock & { levels: Array<TrainingLevelCounts & { name: string }>; partners?: TrainingPartnersDetail };
  /** The six regions (the RDF's sectors), whatever the filter. */
  regions: TrainingLevelsRegion[];
  /** The programme's teachers the RDF gives no sector: with the six, they add up to the unfiltered overview. */
  noSector: TrainingLevelsBlock & { levels: TrainingLevelCounts[]; partners?: TrainingPartners };
  /** The chosen region's schools (all regions' when none is chosen); a school with none of the band's teachers is left out. */
  schools: TrainingLevelsSchool[];
}

/* ── bd-97x22y.5 — GET /api/portal/analytics/observations (PLAN v7 "Observations") ──────────────────────────────── */

/**
 * Her FICO score breakdown (the ICT dashboard's Observations tab, 1 to 1): Section B LP Fidelity, C Teaching
 * Practices, D Engagement — each out of 100 (one decimal), pooled over the observations it was scored on (its n). A
 * section is null when its n is 0 (B is not scored without a lesson plan) or when the answer's `minTeachers` leaves it
 * out; a count is never null.
 */
export interface ObservationSections {
  sectionB: number | null;
  sectionBN: number;
  sectionC: number | null;
  sectionCN: number;
  sectionD: number | null;
  sectionDN: number;
}

export interface ObservationsCounts extends ObservationSections {
  observations: number;
  /** Distinct teachers with at least one observation of this kind in the window. */
  teachersObserved: number;
}

export interface ObservationsOverview extends ObservationsCounts {
  schools: number;
  /** Regions in scope with at least one observation of this kind. */
  sectorsActive: number;
}

export interface ObservationsRegion extends ObservationsCounts {
  region: string;
  schools: number;
}

export interface ObservationsSchool extends ObservationsCounts {
  schoolId: string;
  emis: string | null;
  /** null on a v8 "No school" row. */
  name: string | null;
  region: string;
  /** v8 — observations of the sector's teachers with no school on FDE's list in that sector. */
  noSchool?: boolean;
}

/** One kind of observation (Digital Coach or Human): the whole selection, the six regions (whatever the filter), the schools. */
export interface ObservationsKind {
  overview: ObservationsOverview;
  regions: ObservationsRegion[];
  schools: ObservationsSchool[];
}

export interface ObservationsAnalyticsResponse {
  success: boolean;
  range: { from: string | null; to: string | null };
  /** v8 — absent from an older server. */
  basis?: AnalyticsBasis;
  /** As on SchoolsAnalyticsResponse. */
  minTeachers?: number;
  dc: ObservationsKind;
  human: ObservationsKind;
}

/**
 * bd-97x22y.5 — /analytics/coaching v7 (her Coaching tab, 1 to 1): each region also carries how many schools are in it
 * (visited or not) and its coaches' names, sorted — staff, never teachers. Merged into the interface above.
 */
export interface CoachingAnalyticsRegion {
  schools: number;
  coachNames: string[];
}

/* ── GET /api/portal/analytics/lp-engagement (schools analytics v8: Active / Non-Active) ─────────────────────────── */

/**
 * The LP Engagement tab on the RDF's numbers (FDE feedback, 2026-10-19): the band's RDF teacher population, each
 * teacher in her RDF sector; Active = used at least one lesson plan in the period by the RDF's rule for the band;
 * Non-Active = the rest. `activePct` = active ÷ teachers, one decimal; null (shown "—", never 0) when there is no
 * teacher.
 */
export type LpBand = 'primary' | 'midhigh';
/** The tab's two teacher groups — also the count fields that hold them. */
export type LpGroup = 'active' | 'nonActive';

export interface LpEngagementCounts {
  teachers: number;
  active: number;
  nonActive: number;
  activePct: number | null;
}

export interface LpEngagementOverview extends LpEngagementCounts {
  /** Sectors with at least one Active teacher. */
  activeSectors: number;
}

export interface LpEngagementRegion extends LpEngagementCounts {
  region: string;
}

/**
 * A school on FDE's list in the sector, or the sector's "No school" line: noSchool true, schoolId `no-school:<sector>`
 * (the server's lib/analytics-lists noSchoolId), emis and name null.
 */
export interface LpEngagementSchool extends LpEngagementCounts {
  region: string;
  schoolId: string;
  emis: string | null;
  name: string | null;
  noSchool: boolean;
}

export interface LpEngagementSubjectRow extends LpEngagementCounts {
  subject: string;
  name: string;
}
export interface LpEngagementGradeRow extends LpEngagementCounts {
  grade: number;
}

/** A subject / grade table: one row each, and the Overall row — the tab's overall (null when the table is empty). */
export interface LpEngagementTable<R> {
  rows: R[];
  overall: LpEngagementCounts | null;
}

/** One sector's Active % in every subject (or grade): the grouped bars. */
export interface LpEngagementSectorValues {
  region: string;
  values: Record<string, number | null>;
}

export interface LpEngagementResponse {
  success: boolean;
  range: { from: string | null; to: string | null };
  band: LpBand;
  /** Which rule each list follows ('rdf' teachers = the RDF's populations; 'roster' = v7, when they are not loaded). */
  basis: AnalyticsBasis;
  overview: LpEngagementOverview;
  /** All six sectors, whatever the region filter. */
  regions: LpEngagementRegion[];
  /** Per sector: its schools, then its "No school" line, in the chosen region (all when none is chosen). */
  schools: LpEngagementSchool[];
  bySubject: LpEngagementTable<LpEngagementSubjectRow>;
  byGrade: LpEngagementTable<LpEngagementGradeRow>;
  /** All six sectors, whatever the region filter. */
  sectorSubjects: LpEngagementSectorValues[];
  sectorGrades: LpEngagementSectorValues[];
}
