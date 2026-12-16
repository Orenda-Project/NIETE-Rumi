import type { PiecesApi } from '../lib/pieceUpload';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/runtime';
import { isLinkSession, LINK_EXPIRED_PAGE } from '../lib/linkSession';
import { ANALYTICS_LOGIN } from '../lib/homeRoute';
import type { User, DashboardStats, LessonPlan, CoachingSession, SessionDetail, CoachingAnalytics, Pagination, VideoRequest, VideoDetail, LeaderOverview, LeaderPatchTeacher, LeaderTeacherDetail, LeaderObservationsData, SchoolAnalyticsResponse,
  AttendanceResponse } from '../types/portal';
import type { ChildTestVisit, ChildTestList, ChildTestCard, ChildTestSession, ChildTestBlockName } from '../types/childTest';
import type { SaBlock, SaDashboardSession, SaEarMark, SaList, SaOutcome, SaResults, SaReview, SaSchool, SaSessionStatus, SaSwitches } from '../types/childTestSa';
import type { ReadingAssessment, ReadingAssessmentDetail, ReadingStats } from '../types/readingAssessment';
import type { MyAnalyticsResponse, ClassesResponse, CreateClassPayload, CreateClassResponse, RosterStudent, AddStudentsResponse, CoachingProgress } from '../types/portal';
import type { AnalyticsScope, CoachingAnalyticsResponse, SchoolsAnalyticsResponse } from '../types/portal';
import type { LpBand, LpEngagementResponse } from '../types/portal';
import type { CoachHomeData, CoachScheduleData, TeamData, PeopleData, SchoolData, TeacherData, VisitData, ReportsData, ObservationReport, SchoolHit, TeacherPlan, VisitBrief, VisitRecs } from '../coach/types';

// On the web, frontend and backend share a domain, so a relative URL avoids
// CORS and third-party cookies entirely. In the Capacitor app there is no
// such origin — the WebView serves from localhost — so an absolute URL
// (VITE_API_BASE_URL) is required. getApiBaseUrl() picks the right one and
// fails loudly if a native build is missing its config.
const API_BASE_URL = getApiBaseUrl();

/** bd-q261rec — a pieces ask (begin, sign) on a dead line is given up after this; the sender waits and asks again. */
const PIECES_ASK_MS = 30_000;
/** A join reads every piece back from storage and writes the whole file (the bot allows it 120 s). */
const PIECES_JOIN_MS = 150_000;
/** bd-8l7i23 — the report screen's quiz-block ask gives up after this (the screen keeps today's quiz button). */
export const REPORT_QUIZ_BLOCK_TIMEOUT_MS = 3_000;

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true, // CRITICAL: Includes session cookies
  headers: { 
    'Content-Type': 'application/json' 
  }
});

// Global error interceptor
api.interceptors.response.use(
  (response) => response,
  (error) => {
    // Session expired - redirect to login
    if (error.response?.status === 401) {
      // A session from a template's link goes back to the link page, not a password
      // login she may never have set (lib/linkSession.ts).
      if (isLinkSession()) {
        window.location.replace(LINK_EXPIRED_PAGE);
        return Promise.reject(error);
      }
      const currentPath = window.location.pathname;
      // Don't redirect if already on login/setup pages (the analytics accounts' own sign-in is one: its signed-out
      // session read and a refused name both answer 401, and neither may send her to the teacher sign-in).
      if (!currentPath.includes('/portal/login') && 
          !currentPath.includes(ANALYTICS_LOGIN) &&
          !currentPath.includes('/portal/setup') &&
          !currentPath.includes('/portal/reset-password')) {
        window.location.href = '/portal/login';
      }
    }
    return Promise.reject(error);
  }
);

// Auth endpoints
export const auth = {
  validateToken: async (token: string) => {
    const response = await api.post('/validate-token', { token });
    return response.data;
  },
  
  setup: async (token: string, password: string) => {
    const response = await api.post('/setup', { token, password });
    return response.data;
  },
  
  login: async (phoneNumber: string, password: string) => {
    const response = await api.post('/login', { phoneNumber, password });
    return response.data;
  },
  
  logout: async () => {
    const response = await api.post('/logout');
    return response.data;
  },
  
  requestReset: async (phoneNumber: string) => {
    const response = await api.post('/request-reset', { phoneNumber });
    return response.data;
  },
  
  verifyResetCode: async (phoneNumber: string, code: string) => {
    const response = await api.post('/verify-reset-code', { phoneNumber, code });
    return response.data;
  },
  
  resetPassword: async (password: string) => {
    const response = await api.post('/reset-password', { password });
    return response.data;
  },

  // An old /portal/setup/<token> link signs her in (the token is spent); a dead one answers 400 LINK_EXPIRED.
  setupSignIn: async (token: string) => {
    const response = await api.post('/setup-sign-in', { token });
    return response.data;
  }
};

// Data endpoints
// The teacher's ONE language setting, shared with the bot.
//
// The portal used to decide its own language from the browser and write nothing
// back, so it could disagree with every WhatsApp message she received. These two
// calls make the portal a reader and a writer of the same setting.
export const language = {
  get: async (): Promise<{ language: string; locked: boolean }> => {
    const response = await api.get('/me/language');
    return { language: response.data.language, locked: response.data.locked };
  },

  set: async (language: string): Promise<void> => {
    // Throws on rejection so the caller does NOT re-render into a language the
    // bot never accepted.
    await api.put('/me/language', { language });
  },
};


/** bd-v0toag.31: the live moves record sent with a recording (stored as analysis_data.live_moves). */
export type LiveMovesTap = { idx: number; choice: 'did' | 'did_not'; at: string; live_state: 'ticked' | 'unticked' };
export type LiveMovesRecord = {
  lessonId: string; stamp: string | null; liveId: string;
  moves: { idx: number; covers: string[]; tickedAtMs: number | null }[];
  taps: LiveMovesTap[]; drops: number; bytesSent: number;
};

export const portal = {
  getDashboard: async (): Promise<{
    user: User;
    stats: DashboardStats;
    recentLessonPlans: LessonPlan[];
    recentCoachingSession?: CoachingSession;
  }> => {
    const response = await api.get('/dashboard');
    return response.data;
  },

  /** bd-fxk3t8 — who is signed in: the same user as getDashboard, without its counts. */
  getMe: async (): Promise<{ success: boolean; user: User }> => {
    const response = await api.get('/me');
    return response.data;
  },
  
  getLessonPlans: async (page = 1, limit = 20, type?: string): Promise<{
    lessonPlans: LessonPlan[];
    pagination: Pagination;
  }> => {
    const response = await api.get('/lesson-plans', { 
      params: { page, limit, type } 
    });
    return response.data;
  },
  
  getCoachingSessions: async (page = 1, limit = 20): Promise<{
    sessions: CoachingSession[];
    pagination: Pagination;
  }> => {
    const response = await api.get('/coaching-sessions', { 
      params: { page, limit } 
    });
    return response.data;
  },
  
  getCoachingSession: async (id: string): Promise<{
    session: SessionDetail;
  }> => {
    const response = await api.get(`/coaching-session/${id}`);
    return response.data;
  },
  
  getCoachingAnalytics: async (): Promise<{
    analytics: CoachingAnalytics;
  }> => {
    const response = await api.get('/coaching-analytics');
    return response.data;
  },

  // ── bd-7hyj7: teacher self-observation from the portal ───────────────────

  /** Sign a direct-to-R2 upload for one file. reflection_audio (bd-eygg2f): her spoken answer to the question. */
  presignCoachingUpload: async (args: {
    filename: string; sizeBytes: number; kind: 'audio' | 'lesson_plan' | 'photo' | 'reflection_audio';
  }): Promise<{ key: string; uploadUrl: string; contentType: string }> => {
    const response = await api.post('/coaching-upload/presign', args);
    return response.data;
  },

  /**
   * bd-q261rec (queue #261) — her recording in PIECES (lib/pieceUpload): begin (or pick up again with `key`), sign the
   * pieces still to send, join. Each ask has its own timeout so a dead line never hangs a send (the sender waits and
   * asks again); a join reads every piece back on the server, so it gets longer.
   */
  pieces: {
    begin: async (a: { filename: string; sizeBytes: number; pieceBytes: number; key?: string }) =>
      (await api.post('/coaching-upload/pieces/begin', a, { timeout: PIECES_ASK_MS })).data,
    sign: async (a: { key: string; pieces: number[]; attempt: number }) =>
      (await api.post('/coaching-upload/pieces/sign', a, { timeout: PIECES_ASK_MS })).data,
    join: async (a: { key: string; sizeBytes: number; pieceBytes: number; digests?: string[] }) =>
      (await api.post('/coaching-upload/pieces/join', a, { timeout: PIECES_JOIN_MS })).data,
  } as PiecesApi,

  /** bd-x1tl95 — Send feedback (More): sign one direct-to-R2 upload of her voice note or a screenshot. */
  presignFeedbackUpload: async (args: {
    filename: string; sizeBytes: number; kind: 'feedback_audio' | 'feedback_photo';
  }): Promise<{ key: string; uploadUrl: string; contentType: string }> => {
    const response = await api.post('/feedback/presign', args);
    return response.data;
  },

  /** bd-x1tl95 — Send feedback: the topic, her words and the keys of what she uploaded. A refusal rejects with its reason. */
  sendFeedback: async (body: {
    topic: 'broken' | 'numbers' | 'idea' | 'other'; text?: string; audioKey?: string; photoKeys: string[];
    page: string; context: { native?: boolean };
  }): Promise<{ success: boolean; feedbackId: string }> => {
    const response = await api.post('/feedback', body);
    return response.data;
  },

  /**
   * PUT the file straight to R2. Plain XHR rather than the `api` instance: it
   * reports upload progress, and it sends NO session cookie — R2 does not need
   * it, and a credentialed cross-origin request would need a stricter CORS rule.
   * The Content-Type must be exactly the signed one or R2 rejects the PUT.
   */
  uploadToR2: (
    uploadUrl: string, file: Blob, contentType: string, onProgress?: (loaded: number, total: number) => void,
  ): Promise<void> => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => { if (onProgress && e.lengthComputable) onProgress(e.loaded, e.total); };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300
      ? resolve()
      : reject(new Error(`upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error('upload failed (network)'));
    // bd-1d6g8o: told apart in the failure report (an upload the phone cut off is not the network).
    xhr.onabort = () => reject(new Error('upload failed (abort)'));
    xhr.send(file);
  }),

  /**
   * Start the analysis. A 409 (one already running) rejects with err.response.
   * `lessonPlan` (bd-5rz1v) is a library pick instead of an uploaded plan.
   */
  startCoachingUpload: async (args: {
    key: string; lessonPlanKey?: string; photoKeys: string[];
    lessonPlan?: { assetId: string } | { lessonId: string } | { segmentId: string; lang: 'en' | 'ur' } | { ownId: string };
    /** bd-fmf24g.9: the class she picked in the teacher app (grade 1–12 and her subject). */
    teacherClass?: { grade: number; subject: string; subjectKey?: string };
    /** bd-v0toag.31: what the live screen saw while she recorded; the bot validates it. */
    liveMoves?: LiveMovesRecord;
    /** bd-bmc9a0.2: "Save recording" (ICT IAB row 31) — the same start, marked saved to come back to. */
    saveForLater?: boolean;
  }): Promise<{ coachingSessionId: string }> => {
    const response = await api.post('/coaching-upload/start', args);
    return response.data;
  },

  // ── bd-5rz1v: a lesson plan from the library, for "Record your class" ─────

  /** Her recent plans — what the WhatsApp "Recent Lesson Plans" list offers. */
  getRecentLessonPlans: async (): Promise<{ plans: RecentLessonPlan[] }> => {
    const response = await api.get('/coaching-upload/recent-plans');
    return response.data;
  },

  // ── bd-v0toag.31: live moves while she records (group D only; the bot decides) ──

  liveEligible: async (): Promise<{ on: boolean }> => (await api.post('/coaching-live/eligible', {})).data,
  liveCard: async (lessonId: string): Promise<{ on: boolean; card?: LiveCard }> => (
    (await api.post('/coaching-live/card', { lessonId })).data
  ),
  liveKey: async (liveId: string): Promise<LiveKey> => (await api.post('/coaching-live/key', { liveId })).data,
  liveDetect: async (body: {
    liveId: string; lessonId: string; window: string; unticked: number[];
  }): Promise<{ ticked: number[] }> => (await api.post('/coaching-live/detect', body)).data,
  liveEnd: async (body: { liveId: string; drops: number; bytesSent: number }): Promise<{ ok: boolean }> => (
    (await api.post('/coaching-live/end', body)).data
  ),
  liveTaps: async (body: { coachingSessionId: string; taps: LiveTap[] }): Promise<{ ok: boolean; reason?: string }> => (
    (await api.post('/coaching-live/taps', body)).data
  ),

  /**
   * The library, one step at a time. Grades 1-5 and 6-12 are two catalogues
   * behind one picker (as on the Curriculum page): `lane` says which one a grade
   * lives in, and every later step asks that one.
   */
  getLibraryGrades: async (): Promise<LibraryGrade[]> => {
    const [k5, g612] = await Promise.allSettled([api.get('/curriculum/grades'), api.get('/lp612/grades')]);
    const grades: LibraryGrade[] = [];
    if (k5.status === 'fulfilled') for (const g of k5.value.data.grades || []) grades.push({ grade: Number(g.grade), lane: 'k5' });
    if (g612.status === 'fulfilled') for (const g of g612.value.data.grades || []) grades.push({ grade: Number(g.grade), lane: 'g612' });
    if (!grades.length) throw new Error('no grades');
    return grades.sort((a, b) => a.grade - b.grade);
  },

  getLibrarySubjects: async (grade: number, lane: LibraryLane): Promise<LibraryOption[]> => {
    const { data } = lane === 'g612'
      ? await api.get('/lp612/subjects', { params: { grade } })
      : await api.get('/curriculum/subjects', { params: { grade } });
    return (data.subjects || []).map((s: Record<string, unknown>) => ({
      // 6-12 has no subject_key — its display name IS the key it wants back.
      key: String(s.subject_key ?? s.subject),
      label: String(s.subject),
    }));
  },

  getLibraryChapters: async (grade: number, lane: LibraryLane, subject: string): Promise<LibraryOption[]> => {
    const { data } = lane === 'g612'
      ? await api.get('/lp612/chapters', { params: { grade, subject } })
      : await api.get('/curriculum/chapters', { params: { grade, subject } });
    return (data.chapters || []).map((c: Record<string, unknown>) => {
      const n = c.chapter_number != null ? `Chapter ${c.chapter_number}` : 'Chapter';
      return {
        // K-5 addresses a chapter by number; 6-12 by chapter_key.
        key: String(c.chapter_key ?? c.chapter_number),
        // A review chapter (GB 'R1' "Review 1") is named by its title alone (bd-97daxo.5).
        label: c.review === true && c.chapter_title ? String(c.chapter_title) : (c.chapter_title ? `${n}: ${c.chapter_title}` : n),
      };
    });
  },

  getLibraryLessons: async (grade: number, lane: LibraryLane, subject: string, chapter: string): Promise<LibraryLesson[]> => {
    if (lane === 'g612') {
      const { data } = await api.get('/lp612/lessons', {
        params: { grade, subject, chapter_key: chapter, lang: 'en' },
      });
      return (data.lessons || []).map((l: Record<string, unknown>) => ({
        id: String(l.segment_id),
        label: String(l.title ?? ''),
        sub: (l.pages_label as string) || null,
        ready: l.ready === true,
        used: false,
      }));
    }
    const { data } = await api.get('/curriculum/lps', { params: { grade, subject, chapter_number: chapter } });
    return (data.lessons || []).map((l: Record<string, unknown>) => ({
      id: String(l.lesson_id),
      label: String(l.topic || l.section || `Lesson ${l.segment_index}`),
      sub: [l.day_label, l.pages_label].filter(Boolean).join(' · ') || null,
      // A GB lesson (queue #71) says whether it is written yet; every other 1-5 lesson is there.
      ready: l.on_request === true ? l.ready === true : true,
      used: l.downloaded === true,
      ...(l.on_request === true ? { onRequest: true } : {}),
    }));
  },

  /** Ask for a 6-12 (or GB) lesson to be written (the Curriculum page's request). */
  requestLibraryLesson: async (segmentId: string): Promise<{ state: string; renderId: string }> => {
    const { data } = await api.post('/lp612/request', { segment_id: segmentId, lang: 'en' });
    return data;
  },

  getLibraryLessonStatus: async (renderId: string): Promise<{ state: string }> => {
    const { data } = await api.get(`/lp612/status/${renderId}`);
    return data;
  },

  /**
   * bd-5rz1v — her lessons still in the pipeline, OLDEST first: what the
   * Coaching list shows above the finished ones, and what its "needs your
   * answer" banner walks through.
   */
  getActiveCoachingSessions: async (): Promise<{ sessions: ActiveCoachingSession[] }> => {
    const response = await api.get('/coaching-sessions/active');
    return response.data;
  },

  getCoachingProgress: async (id: string): Promise<CoachingProgress> => {
    const response = await api.get(`/coaching-session/${id}/progress`);
    return response.data;
  },

  /** bd-aqotzx — her answer when the recording did not sound like a class: yes carries on, no closes it. */
  answerClassCheck: async (id: string, answer: 'yes' | 'no'): Promise<{ next?: 'analysis' | 'record_again' }> => {
    const response = await api.post(`/coaching-session/${id}/class-check`, { answer });
    return response.data;
  },

  submitCoachingReflection: async (id: string, answer: string): Promise<{
    done?: boolean; acknowledgement?: string | null; acknowledgementAudioUrl?: string; reportStatus?: string;
  }> => {
    const response = await api.post(`/coaching-session/${id}/reflection`, { answer });
    return response.data;
  },

  /**
   * bd-eygg2f — her spoken answer, already in R2 (presign kind reflection_audio). The bot transcribes it before
   * it acknowledges, so this waits longer than a typed answer (the dashboard gives the bot 90 s).
   */
  /**
   * bd-oawrlt — her report image, signed NOW (Download: attachment, Open: inline). A link signed when the page loaded
   * expires after an hour; this is asked for at tap time. null when there is no report.
   */
  getCoachingReportFile: async (id: string, disposition: 'attachment' | 'inline'): Promise<string | null> => {
    const response = await api.get(`/coaching-session/${id}/report-file`, { params: { disposition } });
    return response.data?.url || null;
  },

  /**
   * bd-kcv8s5 — what the foot of the teacher's ready DC report draws for the quiz: the quiz maker in a frame ('inline'), a button
   * to it as its own page ('page'), or null (switch off, not the teacher's, any error): the screen then keeps today's button.
   * Only a known mode and a same-site '/cq/' path are accepted.
   */
  getReportQuizBlock: async (id: string): Promise<{ mode: 'inline' | 'page'; url: string } | null> => {
    try {
      const response = await api.get(`/teacher/coaching/${encodeURIComponent(id)}/quiz-block`, { timeout: REPORT_QUIZ_BLOCK_TIMEOUT_MS });
      if (response.status !== 200) return null;
      const d = response.data as { success?: unknown; mode?: unknown; url?: unknown } | undefined;
      if (!d || d.success !== true) return null;
      if (d.mode !== 'inline' && d.mode !== 'page') return null;
      if (typeof d.url !== 'string' || !d.url.startsWith('/cq/')) return null;
      return { mode: d.mode, url: d.url };
    } catch {
      return null;
    }
  },

  submitCoachingVoiceReflection: async (id: string, audioKey: string): Promise<{
    done?: boolean; acknowledgement?: string | null; acknowledgementAudioUrl?: string; reportStatus?: string;
  }> => {
    const response = await api.post(`/coaching-session/${id}/reflection`, { audioKey }, { timeout: 120_000 });
    return response.data;
  },

  /** The teacher's own Analytics page — the principal's single-teacher view, for her. */
  getMyAnalytics: async (range: { from?: string | null; to?: string | null } = {}): Promise<MyAnalyticsResponse> => {
    const params: Record<string, string> = {};
    if (range.from) params.from = range.from;
    if (range.to) params.to = range.to;
    const response = await api.get('/my-analytics', { params: Object.keys(params).length ? params : undefined });
    return response.data;
  },

  /** The Attendance page, for a teacher: her classes and her own days. */
  getMyAttendance: async (params: { from?: string | null; to?: string | null } = {}): Promise<AttendanceResponse> => {
    const query: Record<string, string> = {};
    if (params.from) query.from = params.from;
    if (params.to) query.to = params.to;
    const response = await api.get('/my-attendance', { params: query });
    return response.data;
  },
  
  getReadingAssessments: async (
    page = 1, 
    limit = 20,
    language?: string,
    gradeLevel?: number,
    passageType?: string
  ): Promise<{
    assessments: ReadingAssessment[];
    stats: ReadingStats;
    pagination: Pagination;
  }> => {
    const response = await api.get('/reading-assessments', {
      params: { page, limit, language, gradeLevel, passageType }
    });
    return response.data;
  },
  
  getReadingAssessment: async (id: string): Promise<{
    assessment: ReadingAssessmentDetail;
  }> => {
    const response = await api.get(`/reading-assessment/${id}`);
    return response.data;
  },

  // Issue #7: Video Library endpoints
  getVideos: async (page = 1, limit = 20): Promise<{
    videos: VideoRequest[];
    pagination: Pagination;
  }> => {
    const response = await api.get('/videos', {
      params: { page, limit }
    });
    return response.data;
  },

  getVideo: async (id: string): Promise<{
    video: VideoDetail;
  }> => {
    const response = await api.get(`/video/${id}`);
    return response.data;
  },

  // bd-2460 — what this deployment currently offers. Fail-closed on the server,
  // and fail-closed here too: if the call fails we assume the feature is off
  // rather than rendering a form that would 503 on submit.
  getConfig: async (): Promise<PortalConfig> => {
    try {
      const response = await api.get('/config');
      return response.data;
    } catch {
      return {
        success: true,
        features: {
          assessmentGenerator: false,
          assessmentGeneratorMessage:
            "The assessment generator is being prepared for you. We'll notify you when it's live.",
          selfObservation: false,
          childTest: false,
          childTestSa: false,
          coachObservation: false,
          observeOnPortal: false,
          newUi: false,
          assessmentEditing: false,
          coachV2: false,
          coachDisagreements: false,
          teacherV2: false,
          coachip: false,
          coachipRm: false,
          coachipDecode: false,
          roleSwitch: false,
        },
        roleSwitchRoles: [],
      };
    }
  },

  // ── Assessment Generator ────────────────────────────────────────────────
  //
  // These call the BOT's pipeline over the portal's internal-API client. The
  // previous pair pointed at /assessment/generate and /assessment/status/:jobId
  // on an engine that had been deleted — 404 on production, while the config
  // flag kept the tab lit.
  //
  // Nothing here holds an assessment rule. The question cap, the subject list
  // and the per-subject question types all arrive from getAssessmentOptions,
  // so the form cannot offer something the generator will refuse.

  /** Everything the form needs to draw itself. */
  getAssessmentOptions: async (
    grade?: number,
    subject?: string
  ): Promise<AssessmentOptions> => {
    const response = await api.get('/assessment/options', {
      params: { grade, subject },
    });
    return response.data;
  },

  /** The chapters of one book — full titles, and the pages each covers. */
  getAssessmentChapters: async (
    grade: number,
    subject: string
  ): Promise<{ success: boolean; chapters: AssessmentChapter[] }> => {
    const response = await api.get('/assessment/chapters', { params: { grade, subject } });
    return response.data;
  },

  /** One chapter's topics for the topic picker — names and headings only, never SLO codes. [] when none loaded. */
  getAssessmentTopics: async (
    grade: number,
    subject: string,
    chapter: number
  ): Promise<{ success: boolean; topics: AssessmentTopic[] }> => {
    const response = await api.get('/assessment/topics', { params: { grade, subject, chapter } });
    return response.data;
  },

  /** AG row 21: her chapters' own exercise questions for Pick from the book; enabled false = no picker. */
  getAssessmentExercises: async (
    grade: number,
    subject: string,
    chapters: number[]
  ): Promise<{ success: boolean; enabled: boolean; chapters: AssessmentExerciseChapter[] }> => {
    // The first read of a chapter asks the model (cached after it), so this one read may take a while.
    const response = await api.get('/assessment/exercises', { params: { grade, subject, chapters: chapters.join(',') }, timeout: 120_000 });
    return response.data;
  },

  /** Ask for a paper. 202 + a requestId to poll on; the paper does not exist yet. */
  generateAssessment: async (
    spec: AssessmentSpec
  ): Promise<{ success: boolean; requestId?: string; error?: string }> => {
    lastGenerateFailure = null;
    try {
      const response = await api.post('/assessment/generate', spec);
      return response.data;
    } catch (e) {
      // The refusal's code (PATTERN_OFF, ALREADY_GENERATING, RATE_LIMITED …) for the screen that asked; the error
      // itself goes on unchanged, so every caller that reads `response.data.error` behaves as before.
      lastGenerateFailure = generateFailureOf(e);
      throw e;
    }
  },

  /** The code of the last refused generateAssessment, read once (the job tracker keeps only the message). */
  takeGenerateFailure: (): GenerateFailure | null => {
    const f = lastGenerateFailure;
    lastGenerateFailure = null;
    return f;
  },

  /**
   * Where a request has got to.
   *
   * `queued` and `generating` are ordinary answers, not errors — the page draws
   * a spinner for them and an apology only for `failed`, which carries the code
   * saying which real thing went wrong.
   */
  getAssessmentStatus: async (requestId: string): Promise<AssessmentStatus> => {
    const response = await api.get(`/assessment/status/${requestId}`);
    return response.data;
  },

  /**
   * A time-limited link, or `available: false`.
   *
   * Not-available covers four situations the page treats identically: not hers,
   * gone, not finished, or an answer key whose location was never recorded
   * (any paper made before we started storing it).
   */
  getAssessmentDownload: async (
    paperId: string,
    artifact: 'paper' | 'answer_key' = 'paper'
  ): Promise<{ success: boolean; available: boolean; url?: string; filename?: string }> => {
    const response = await api.get(`/assessment/paper/${paperId}/download`, {
      params: { artifact },
    });
    return response.data;
  },

  /** Her finished papers, newest first, filterable by class and subject. */
  getAssessmentPapers: async (
    params: { page?: number; page_size?: number; grade?: number; subject?: string } = {}
  ): Promise<AssessmentPaperList> => {
    const response = await api.get('/assessment/papers', { params });
    return response.data;
  },

  // ── bd-hb8qs: edit a finished paper (saves a NEW version; the bot owns every rule) ──
  getAssessmentVersions: async (paperId: string): Promise<{ versions: EditVersion[]; pattern?: string | null }> => {
    const response = await api.get(`/assessment/edit/${encodeURIComponent(paperId)}/versions`);
    return response.data;
  },

  /** bd-fmf24g.31: the paper's own questions (hers only; not behind the editing switch). */
  getAssessmentPaperView: async (paperId: string): Promise<PaperView> => {
    const response = await api.get(`/assessment/paper/${encodeURIComponent(paperId)}/view`);
    return response.data;
  },

  getAssessmentEditQuestions: async (
    paperId: string
  ): Promise<{ paper: EditPaper; items: EditItem[] }> => {
    const response = await api.get(`/assessment/edit/${encodeURIComponent(paperId)}/questions`);
    return response.data;
  },

  getAssessmentAddKinds: async (paperId: string): Promise<{ kinds: AddKind[]; slotCap: number }> => {
    const response = await api.get(`/assessment/edit/${encodeURIComponent(paperId)}/add-kinds`);
    return response.data;
  },

  /** Throws an axios error on 400; `error.response.data.error` is the message. */
  validateAssessmentEdit: async (
    paperId: string,
    body: { id?: string; kind?: string; edit: Record<string, unknown> }
  ): Promise<{ ok: true; marks: number; text: string }> => {
    const response = await api.post(`/assessment/edit/${encodeURIComponent(paperId)}/validate`, body);
    return response.data;
  },

  /** bd-ylyr8f: her (already shrunk) photo, sent as its own bytes; the key goes in the question's edit. */
  uploadAssessmentPicture: async (paperId: string, photo: Blob): Promise<{ key: string; url: string }> => {
    const response = await api.post(`/assessment/edit/${encodeURIComponent(paperId)}/picture`, photo, {
      headers: { 'Content-Type': photo.type || 'image/jpeg' },
      timeout: 60000,
    });
    return response.data;
  },

  saveAssessmentVersion: async (
    paperId: string,
    changes: EditChanges
  ): Promise<{ status: 'ready'; paperId: string; version: number; questionCount: number; marks: number }> => {
    const response = await api.post(
      `/assessment/edit/${encodeURIComponent(paperId)}/save`,
      { changes },
      { timeout: 60000 }
    );
    return response.data;
  },
};

// ── Portal config ─────────────────────────────────────────────────────────
// ── bd-5rz1v: a lesson still in the pipeline (GET /coaching-sessions/active) ─
export type ActiveCoachingSession = {
  id: string;
  createdAt: string;
  status?: string;
  stage: CoachingProgress['stage'];
  source: 'portal' | 'whatsapp';
  /** A portal lesson whose reflective question is waiting for her answer here. */
  needsAnswer: boolean;
  topic?: string | null;
  subject?: string | null;
  /** bd-aqotzx — set on a stopped row kept in the list (a recording that did not sound like a class). */
  stopReason?: string | null;
};

// ── bd-5rz1v: the lesson-plan library, for "Record your class" ─────────────
// ── bd-v0toag.31: live moves ──
export interface LiveMove { idx: number; covers: string[]; chip: string; do: string; say: string }
export interface LiveCard { lessonId: string; stamp: string; sections: { sec: string; minutes: number; moves: LiveMove[] }[] }
export type LiveKey =
  | { ok: true; api_key: string; expires_at: string; ws: string; model: string }
  | { ok: false; reason: 'off' | 'cap' | 'mint' };
export interface LiveTap { idx: number; choice: 'did' | 'did_not'; at: string; live_state: 'ticked' | 'unticked' }

export type RecentLessonPlan = {
  assetId: string;
  lessonId: string;
  topic: string | null;
  grade: string | number | null;
  subject: string | null;
  chapterNumber: number | null;
  dayLabel: string | null;
  pagesLabel: string | null;
  downloadedAt: string | null;
};
/** bd-snkn32.41 — a plan the observed teacher made herself (Make my own), listed beside her downloads. */
export type OwnRecentPlan = {
  own: true;
  ownId: string;
  lessonId: string | null;
  topic: string | null;
  grade: string | number | null;
  subject: string | null;
  chapterNumber: string | number | null;
  madeAt: string | null;
};
export type ObserveRecentPlan = RecentLessonPlan | OwnRecentPlan;
export type LibraryLane = 'k5' | 'g612';
export type LibraryGrade = { grade: number; lane: LibraryLane };
export type LibraryOption = { key: string; label: string };
/**
 * `ready` is false only for a lesson not written yet (6-12, or GB); `used` = she downloaded it. `onRequest`: a
 * Grades 1-5 lesson served like a 6-12 one — asked for, written once, kept (GB's own books, queue #71).
 */
export type LibraryLesson = { id: string; label: string; sub: string | null; ready: boolean; used: boolean; onRequest?: boolean };

export type PortalConfig = {
  success: boolean;
  /** This tier's WhatsApp bot number (digits), or null when the server has none configured: show no chat button. */
  bot?: string | null;
  features: {
    assessmentGenerator: boolean;
    assessmentGeneratorMessage: string | null;
    /** bd-3bvfj — "Analyse a lesson" is on for THIS user (fail-closed). */
    selfObservation?: boolean;
    /** bd-s1oo0.7 — the child test in the coach app is on for THIS user (fail-closed). */
    childTest?: boolean;
    /** The coach's Learning assessment (child test on the SA engine) is on for THIS user (fail-closed). */
    childTestSa?: boolean;
    /** bd-5rz1v.6 — a coach can run an /observe observation from the portal (fail-closed). */
    coachObservation?: boolean;
    /** bd-w0zbbe — the portal's observe page is hers: the observe API's own gate (a principal only on the principal app). */
    observeOnPortal?: boolean;
    /** Coach reports in the app — her debrief report as a page and its Home card (coach_reports_app; fail-closed). */
    coachReportsApp?: boolean;
    /** bd-5rz1v.12 — the new UI (Direction B) is on for THIS user (fail-closed). */
    newUi?: boolean;
    /** bd-hb8qs — she can edit a finished paper into a new version (fail-closed). */
    assessmentEditing?: boolean;
    /** bd-o15qnr — the coach app v2 is on for THIS user (fail-closed; shown to role=coach only). */
    coachV2?: boolean;
    /** bd-tbprit.1 — the coach's disagreement card is on for THIS user (fail-closed). */
    coachDisagreements?: boolean;
    /** bd-fmf24g.1 — the teacher app v2 is on for THIS user (fail-closed; shown to teachers only). */
    teacherV2?: boolean;
    /** The teacher Home card, its score chips and tap log (portal_teacher_home_card; fail-closed). */
    teacherHomeCard?: boolean;
    /** The teacher sign-in takes a non-PK number with its country code (portal_login_intl_numbers; one switch, fail-closed). */
    loginIntlNumbers?: boolean;
    /** The per-teacher Home tile order (portal_teacher_home_order; read only with the card's switch). */
    teacherHomeOrder?: boolean;
    /** The teacher Home's new look (portal_teacher_home_look; read only with the card's switch; fail-closed). */
    teacherHomeLook?: boolean;
    /** COACHIP, the coach insight portal (portal_coachip, per user; fail-closed). bd-sex15q.13 */
    coachip?: boolean;
    /** COACHIP for an RM: this user has a sector in portal_coachip_rm (an object; fail-closed). bd-sex15q.13 */
    coachipRm?: boolean;
    /** COACHIP's "Show name" tap (portal_coachip_decode, and only with coachip on; fail-closed). bd-sex15q.13 */
    coachipDecode?: boolean;
    /** bd-tacnwy — this user is an internal tester on portal_role_switch (list-only; fail-closed): draw "Profile type". */
    roleSwitch?: boolean;
    /**
     * bd-33wxxi.1 — this user is a principal on the principal app (portal_principal_app; fail-closed): the teacher app
     * (teacherV2, teacherHomeCard and teacherHomeLook already answer on for her) plus her school.
     */
    principalApp?: boolean;
    /** bd-snkn32 — Make my own lesson plan (portal_lp_make_own, with the teacher app on; fail-closed). */
    lpMakeOwn?: boolean;
    /** bd-snkn32.42 — "Made by a teacher" on a chapter page (portal_lp_own_shelf, with the teacher app on; fail-closed). */
    lpOwnShelf?: boolean;
    /** bd-snkn32.42 — this user approves plans for the shelf (portal_lp_own_reviewers, list-only; fail-closed). */
    lpOwnReviewer?: boolean;
    /** bd-snkn32.56 — Make my own from a learning goal or topic (portal_lp_own_goal_start: a list or "teachers" minus GB; fail-closed). */
    lpOwnGoalStart?: boolean;
    /** bd-snkn32.59 — Make my own → A whole unit (portal_lp_own_unit, list-only, with Make my own on; fail-closed). */
    lpOwnUnit?: boolean;
    /** Send on WhatsApp on the plan screen: false only when her programme is on lp_whatsapp_pdf_off (absent = today). */
    lpWhatsappSend?: boolean;
    /** bd-ik5e8j.4 — the help videos: the "?" and More → How to use (portal_help_videos, with the teacher app on; fail-closed). */
    helpVideos?: boolean;
    /** The survey bar at the end of a grades 1-5 plan (portal_lp_feedback_bar, with the teacher app on; fail-closed). */
    lpFeedbackBar?: boolean;
    /** bd-4b0l9b — FLN subjects inside the one Grade and subject picker, no separate band (portal_lp_fln_picker; fail-closed). */
    lpFlnPicker?: boolean;
  };
  /** bd-tacnwy — the profile types the switch offers (teacher, coach, principal); empty unless features.roleSwitch. */
  roleSwitchRoles?: string[];
};

// ── bd-5rz1v.6: a coach's /observe observation, run from the portal ────────

/** Where an observation stands — the bot's portal-observe-step, verbatim. */
export type ObserveStep =
  | 'analysing' | 'draft' | 'talk' | 'listening' | 'feedback' | 'report'
  | 'sending' | 'waiting_teacher' | 'sent' | 'done' | 'stopped';

export type ObserveProblem = 'too_short' | 'failed' | 'feedback_failed' | 'duplicate' | 'send_failed' | null;

export type CoachObservationSummary = {
  id: string;
  createdAt: string | null;
  teacherName: string | null;
  step: ObserveStep;
  problem: ObserveProblem;
};

export type TalkGuideSection = { title: string; body?: string; say_this?: string };
export type TalkGuide = {
  intro?: string;
  outro?: string;
  reflection_question?: string;
  sections?: { strengths?: TalkGuideSection; growth?: TalkGuideSection; action?: TalkGuideSection };
  steps?: TalkGuideSection[];
  /** The rubric-shaped notes (ur/en, current): went well, work on first, a moment, six lines in rubric order. */
  went_well?: string[];
  work_on_first?: { title: string; seen?: string; next_step?: string; recall?: string };
  moment?: { time?: string | null; text: string; answer?: "right" | "partly right" | "wrong" | null } | null;
  conversation?: string[];
  /** The lesson plan check, the notes' last section (HITL switch; the ICT HITL owner's spec, 23 Nov 2026). */
  lp_check?: import("../coach/report/LessonPlan").LpCheck | null;
};

export type CoachFeedback = {
  harmful: boolean;
  praise_line: string | null;
  /** bd-ewbzns.4.3 — `name`: a rubric key named in both languages (bot observe-strings); null for free text. */
  wins: { behaviour: string; evidence: string; name?: { en: string; ur: string } | null }[];
  try: { move: string; evidence: string; instead: string | null } | null;
  reflection_question: string | null;
  concern: { what_happened: string; why_it_matters: string; instead: string } | null;
};

export type CoachObservationView = {
  id: string;
  /** bd-ra8xu.40 — the rubric this visit was scored with, framework + version only ("FICO17 v6"); absent from an older bot. */
  rubric?: RubricLabel | null;
  createdAt: string | null;
  sessionStatus: string;
  step: ObserveStep;
  problem: ObserveProblem;
  preparing: boolean;
  /** bd-15y1pc — false: captured on WhatsApp, read here, acted on there. Absent from an older bot. */
  portal?: boolean;
  teacher: { name: string | null; phone: string | null } | null;
  lesson: { topic: string | null; subject: string | null; hasLessonPlan: boolean };
  /** bd-fmf24g.66 — what became of the plan attached: her own file (reading / read / unreadable), a library plan, or none. Absent from an older bot. */
  lessonPlan?: { source: 'own' | 'library' | 'none'; format: string | null; state: 'reading' | 'read' | 'unreadable' | null; topic: string | null;
    /** bd-kijmb8 — the plan can be opened over the page (the Lesson plan button), its file kind, and the name to show; absent from an older bot. */
    openable?: boolean; fileKind?: 'pdf' | 'image' | 'word' | null; title?: string | null };
  draft: { edited: boolean };
  /** bd-o15qnr.39 — `audioUrl`: a signed link to the debrief recorded or attached in the portal (none for a WhatsApp one). */
  talk: { guide: TalkGuide | null; recordedAt: string | null; audioUrl?: string | null; feedback: CoachFeedback | null };
  report: {
    status: string | null; teacherName: string | null; teacherPhone: string | null;
    caption: string | null; companionText: string | null; imageUrl: string | null;
    sentAt: string | null; templateSentAt: string | null;
  };
};

/** bd-ra8xu.40 — the class of the observed lesson, named on Check and send: grades 1-5, or a grade 6-12 class and its subject. */
/** bd-o15qnr.40.7 — a grades 1-5 lesson may name its grade and subject (the Lesson Plan picker); the bot keeps FICO17 v6. */
export type ObserveLesson = { primary: true; grade?: number; subject?: string } | { grade: number; subject?: string };
/**
 * bd-ra8xu.40 — ask: FDE's tools are on for her, so Check and send asks the class; the grades and subject keys to offer.
 * bd-ra8xu.60 — `observationNotes: true`: her observation_notes switch is on, so Record and Check and send take Observation
 * Notes. Absent means off (the answer is byte-identical to before while it is off).
 */
/** `extraSubjects` (bd-0kkp3i): the subjects offered for ONE grade only, by grade ({ "11": ["education", …] }); absent from an older bot. */
export type ObserveLessonQuestion = { ask: boolean; grades?: number[]; subjects?: string[]; extraSubjects?: Record<string, string[]>; subjectGrades?: number[]; observationNotes?: boolean };
/**
 * bd-ra8xu.60 — one Observation Note as POST /leader/observe/start takes it: what she saw that the recording cannot hear.
 * `rec_time` is the recording clock ('MM:SS') when typed on Record; absent for one added on Check and send. Text at most
 * 600 characters, at most 40 notes (the dashboard and the bot cap them again).
 */
export type ObserveNote = { text: string; rec_time?: string; source: 'portal_record' | 'portal_check'; typed_at: string };
/** bd-ra8xu.60 — a note as a FICO17 v6 draft returns it (GET /leader/observe/:id/draft `notes`), to show read only. */
export type DraftObservationNote = { text: string; recTime: string | null };

export type DraftOption = { id: string; title: string };
export type DraftIndicator = {
  id: string; field: string; name: string;
  rating: string | undefined; evidence: string | undefined; improvement: string | undefined;
};
export type DraftMove = { k: number; plan: string; verdict: string; evidence: string };
/** bd-ra8xu.40 — a level a FICO17 v6 indicator offers: "1".."4", "NA" or "IE", its short title and the rubric's words. */
export type V6Option = { id: string; title: string; description?: string };
/**
 * bd-o15qnr.31 (#188, 21 Nov ~10:05, evidence option B with editing) — the coach's review of the NIETE Teaching
 * Assistant's evidence for one indicator, sent beside `ev_<code>` (POST …/draft `evidence_review`, keyed by code):
 *   summary   the assistant's line and the coach's (the same when unchanged);
 *   items     each of the assistant's quotes with what the coach did (kept / removed / edited, the edit as coach_text),
 *             then the coach's own lines (an optional MM:SS time).
 * `ev_<code>` is still the one text the reports read; this is the record of what changed.
 */
export type EvidenceReviewItem =
  | { source: 'rumi'; time: string | null; quote: string; status: 'kept' | 'removed' | 'edited'; coach_text?: string }
  | { source: 'coach'; time?: string | null; text: string };
export type EvidenceReview = { summary: { rumi: string; coach: string }; items: EvidenceReviewItem[] };
/**
 * bd-ra8xu.40 — one of the 17 on a FICO17 v6 review (the v6 Flow's screen, in the portal):
 *   'dc'        one of Rumi's 11: `rumi` is his level (null when he had none), `rating` pre-filled, evidence editable;
 *   'combined'  one of the six set from the room: `body` is the definition and Rumi's evidence (read only), blank
 *               `rating` until set, a reason (`why`); D2 also its two counts.
 */
export type V6Indicator =
  | {
    id: string; field: string; name: string; kind: 'dc'; options: V6Option[]; rumi: string | null; rating: string; evidence: string; improvement: string;
    /** bd-o15qnr.31 — the Digital Coach's own evidence: its one line and each {time MM:SS, quote}. Absent from an older bot. */
    rumiEvidence?: { because: string | null; items: { time: string | null; quote: string }[] };
    /** bd-o15qnr.31 — the coach's review of that evidence, as last saved; null/absent before one is saved. */
    evidenceReview?: EvidenceReview | null;
    /**
     * Queue #251 — the Digital Coach's own Evidence text (what the box held before the coach wrote anything), so the form
     * can tell "kept" from her own words (`evidence` differs). Absent from an older bot.
     */
    rumiText?: string | null;
    /** bd-o15qnr.37 — one plain line on what the indicator looks at (#217's guide line), under its name. Absent from an older bot. */
    about?: string;
  }
  | {
    id: string; field: string; name: string; kind: 'combined'; options: V6Option[]; body: string; rating: string; why: string; d2?: { children: string; quietLater: string };
    /** bd-o15qnr.36 — the "From the recording" box as parts (observe-fico17-v6.combinedParts). Absent from an older bot: `body`. */
    recording?: V6Recording;
    /** bd-o15qnr.37 — one plain line on what the indicator looks at, under its name (then not repeated in the box). */
    about?: string;
    /** bd-o15qnr.39.1 — how to fill it, said after that line (D2: "Chorus answers don't count."). Absent from an older bot. */
    hint?: string;
  };
/**
 * bd-o15qnr.36 — one of the six's "From the recording", in the person's language: what to look for, the state, every
 * snippet the recording did find, the indicator's own N/A words, D2's counts, and what the person adds (without the
 * rubric's "sets the final level with a written justification").
 */
export interface V6Recording {
  lookFor: string;
  state: 'found' | 'none' | 'ie' | 'na' | 'starred' | 'd2';
  found: { time: string | null; quote: string }[];
  naText: string | null;
  turns: { first: number; second: number } | null;
  youAdd: string;
}
export type DraftSection =
  | { key: string; letter: string; title: string; kind: 'indicators'; notes: string[]; indicators: DraftIndicator[] }
  | { key: string; letter: string; title: string; kind: 'moves'; header: string; fallback: string; moves: DraftMove[] }
  | { key: string; letter: string; title: string; kind: 'v6'; indicators: V6Indicator[]; changeReason: string };
/** The rubric a visit was scored with, framework + version only ("FICO17 v6"), shown in very small type. */
export type RubricLabel = { id: string; label: string };
/**
 * bd-15y1pc — `editable: false`: her answers, to read; the portal can no longer change them. Absent from an older bot.
 * bd-ra8xu.40 — `kind: 'fico17_v6'` for a FICO17 v6 visit (its C/D/F sections are kind 'v6', every reason at least
 * `minReason` letters); `rubric` on every draft from a current bot.
 */
export type ObservationDraft = {
  scale: DraftOption[]; fidelityScale: DraftOption[]; sections: DraftSection[]; saved: boolean; editable?: boolean;
  kind?: 'fico17_v6'; rubric?: RubricLabel | null; minReason?: number;
  /** bd-ra8xu.60 — a v6 visit's Observation Notes, word for word ([] when none; absent from an older bot). */
  notes?: DraftObservationNote[];
};

/**
 * bd-ra8xu.40 — an FDE (obs612) visit's form, as GET/POST /leader/observe/:id/draft answer for it (`kind: 'obs612'`;
 * a FICO draft has no `kind`). The bot's obs612/portal.js: the WhatsApp Flow's own screens, fields and options. FDE's
 * own wording (`text`, option titles, headings, row labels) is data, in English as FDE printed it; a field's `role`
 * and an error's code are said by the portal's copy (REPORTS.fde).
 */
export type Obs612Option = { id: string; title: string; description?: string };
export type Obs612FieldRole = 'item' | 'comment' | 'observation' | 'context' | 'plan_area' | 'plan_goal' | 'plan_action' | 'feedback' | 'line' | 'other';
export type Obs612Field = {
  type: 'field'; name: string; role: Obs612FieldRole;
  input: 'radio' | 'dropdown' | 'textarea' | 'textinput' | 'number';
  kind: 'yes_no' | 'level' | 'points' | null; n: number | null; short: string | null; text: string | null;
  options: Obs612Option[] | null; required: boolean; max: number | null;
  /** Queue #218 (FICO-S v1.2): this level arrives on N/A when the field `code` is set to `level` (C3 after C1 = 1). */
  follows?: { code: string; level: string };
  /** bd-o15qnr.40.5 (FICO-S on a Digital Coach visit): the level it set ('1'..'4' | 'NA'), marked on that card. Absent: none. */
  dcLevel?: string;
  /**
   * Queue #256 (FICO-S on a Digital Coach visit, "Indicator to work on"): the option it picked (its lowest level), which
   * the form opens on and marks on that option. Absent: none.
   */
  dcChoice?: string;
  /**
   * bd-o15qnr.37 (FICO-S indicators): one plain line on what it looks at (shown under its name), and `text` without the
   * look-for paragraph (its scoring note, N/A note, "How: …"), so the v7 form does not say it twice. Absent: `text`.
   */
  about?: string;
  notes?: string;
  /**
   * bd-o15qnr.39.1 (FICO-S on a Digital Coach visit): the Digital Coach's own findings for this indicator, shown read only
   * as the "Digital Coach's evidence" box (its line where it set a level, each quote with its time). Absent: no box.
   */
  dcEvidence?: { because: string; items: { time: string | null; quote: string }[] };
  /**
   * Queue #251 (FICO-S on a Digital Coach visit, on the Evidence field ev_<code>): the text the Digital Coach pre-filled
   * into it. While the field still holds it, the v7 form shows only the "Digital Coach's evidence" box and "Edit evidence".
   * Absent (nothing pre-filled, an older bot): the Evidence box as before.
   */
  dcText?: string | null;
  /**
   * bd-o15qnr.46 (queue #241, FICO-S checklist items): the item's category in the observer's language; the v7 form draws
   * one heading per category, then its questions numbered (`n`), each on its own line. Absent: today's chip (`short`).
   */
  group?: string;
};
export type Obs612Part =
  | { type: 'heading'; text: string }
  /** bd-o15qnr.40.5 — `dc`: a FICO-S line on the Digital Coach's pre-fill: `chose` (the v7 form marks the card instead) or `none`. */
  | { type: 'sub'; text?: string; role?: 'plan' | 'second' | 'feedback'; dc?: 'chose' | 'none' | null }
  | { type: 'context'; rows: { key: string; label: string; value: string | null }[] }
  | { type: 'levels'; label: string; rows: { key: string; n: number; name: string; level: string | null }[] }
  | { type: 'score'; total: number; max: number; pct: number; band: string | null }
  | Obs612Field;
export type Obs612ErrorCode = 'item' | 'choice' | 'text' | 'number' | 'row_two' | 'same_area' | 'evidence' | 'same_focus' | 'change';
export type Obs612Draft = {
  kind: 'obs612'; label: string; rubricId: string; tool: 'gen' | 'msci' | 'enur' | 'ficos'; toolName: string; toolTitle: string;
  sheet: string | null; grade: number | null; subject: string | null;
  /**
   * bd-o15qnr.40.6 (FICO-S): what each section is (`kind`), its rubric section (`sec`), an intro's name (`title`), an
   * indicator's `code`, `name` and `starred`; the v7 form groups them as the 1-5 form does. An older bot: absent.
   */
  sections: {
    id: string; parts: Obs612Part[];
    kind?: 'start' | 'intro' | 'indicator' | 'checklist' | 'feedback'; sec?: string; title?: string; code?: string; name?: string; starred?: boolean;
  }[];
  values: Record<string, string>; errors: Record<string, Obs612ErrorCode>; missing: string[];
  editable: boolean; sealed: boolean; submittedAt: string | null;
  saved?: boolean; submitted?: boolean;
};
/** A refused Submit (HTTP 400): what is still missing, and each refused field's code. */
export type Obs612Refusal = { status: 'invalid'; reason: 'obs612_incomplete'; missing: string[]; errors: Record<string, Obs612ErrorCode> };

// ── Assessment Generator types ────────────────────────────────────────────

/** A refused POST /assessment/generate: the server's code, the HTTP status, and for 429 when to try again. */
export type GenerateFailure = { errorCode: string; status: number | null; retryAt: string | null; requestId: string | null };

let lastGenerateFailure: GenerateFailure | null = null;

/** The code inside an axios error from /assessment/generate, or null when the server gave none. */
export function generateFailureOf(e: unknown): GenerateFailure | null {
  const r = (e as { response?: { status?: number; data?: { errorCode?: unknown; retryAt?: unknown; requestId?: unknown } } })?.response;
  const code = r?.data?.errorCode;
  if (typeof code !== 'string' || !code) return null;
  return {
    errorCode: code,
    status: typeof r?.status === 'number' ? r.status : null,
    retryAt: typeof r?.data?.retryAt === 'string' ? r.data.retryAt : null,
    requestId: typeof r?.data?.requestId === 'string' ? r.data.requestId : null,
  };
}
//
// These mirror what the BOT returns. Nothing here carries a default the bot
// could disagree with — notably there is no MAX_COUNT: the cap lives in
// AssessmentOptions.maxQuestions and arrives with the options.

/** A question type the generator supports for a given subject and grade. */
export type AssessmentQuestionType = {
  id: string;
  category: 'objective' | 'subjective';
  /** bd-5jmnfj.38.40 — the readable name the server sends for a grade 6+ type; absent for G1-5. */
  label?: string;
  /** bd-5jmnfj.38.41 — one plain line on what the type asks for, so "Short Response" is not a guess; absent for G1-5. */
  hint?: string;
  /** bd-6clakk.12 — the wording she may tick for this type on a topic paper; absent = none offered. */
  stems?: Array<{ id: string; text: string }>;
};

export type AssessmentSubject = {
  subject_key: string;
  subject: string;
};

export type AssessmentChapter = {
  chapter_number: number;
  chapter_title: string;
  page_start: number | null;
  page_end: number | null;
  page_count: number | null;
};

/** A topic of one chapter (assessment_topics). `heading` groups topics on screen; sortOrder is book order. */
export type AssessmentTopic = {
  topicId: string;
  name: string;
  heading: string | null;
  headingOrder: number | null;
  sortOrder: number;
};

/** AG row 21: one exercise question printed in the book, as the bot read it off the chapter's pages. */
export type AssessmentExercise = { ref: string; heading: string | null; text: string; type: string; page: number | null };
export type AssessmentExerciseChapter = { chapterNumber: number; title: string | null; exercises: AssessmentExercise[] };

export type AssessmentOptions = {
  success: boolean;
  grades: number[];
  /** AG row 21: present (true) only while the bot offers Pick from the book for this grade + subject. */
  bookPicker?: boolean;
  subjects?: AssessmentSubject[];
  types?: AssessmentQuestionType[];
  /** The one cap. Never hardcoded here — the dead panel's 20 vs the bot's 25. */
  maxQuestions: number;
  defaultQuestions: number;
  /** AG row 12: types printed as a group under one heading count as one toward maxQuestions; maxItems bounds the print. */
  groupedTypes?: string[];
  maxItems?: number;
  /** Only while the board pattern is on: the grades it serves (any call), and the pattern for this grade + subject. */
  patternGrades?: number[];
  patterns?: AssessmentPattern[];
};

/** EN + UR, as /assessment/options sends a board pattern's lines (data from the pattern module, never typed here). */
export type BiText = { en: string; ur: string };

/** A board pattern for one grade + subject: what the teacher is shown before Make (api.md §1). */
export type AssessmentPattern = {
  id: string;
  name: BiText;
  holds: BiText;
  sections: Array<{ id: string } & BiText>;
  choice: BiText | null;
  choices?: Array<{ slot: string; label_en: string; label_ur: string; generate: number; attempt: number; marks_each: number }>;
  youAdd: (BiText & { kind?: string; slot?: string }) | null;
  files: BiText;
  scope: BiText & {
    label: BiText;
    chapters: number[];
    displayChapters?: number[];
    excluded: number[];
    topicsOnly: number[];
    held: number[];
    unitRanges: Array<{ chapter: number; ranges: string }>;
  };
  generateTotal: number;
  totalMarks: number;
  totalTime: BiText;
  waitHint: BiText;
};

export type AssessmentSpec = {
  grade: number;
  subject: string;
  chapterNumber?: number | null;
  /** Every chapter the paper covers, in book order (bd-ix9uhr). One chapter also goes as chapterNumber. */
  chapterNumbers?: number[] | null;
  pageRanges?: string | null;
  contentSource?: 'seen' | 'unseen' | 'both';
  questionCount: number;
  /** Bare type ids; the bot spreads the count across them. */
  questionTypes?: string[];
  /** Ignored: every paper is made with its answer key. Kept so older callers still type-check. */
  includeAnswerKey?: boolean;
  answerLines?: boolean;
  /** bd-ipoxhx.5 — Save paper: a tighter A4 page. */
  compact?: boolean;
  outputFormat?: 'pdf' | 'docx';
  /** A board-pattern request (absent on every other paper). */
  pattern?: string;
  scope?: 'fde';
};

export type AssessmentStatus = {
  success: boolean;
  status: 'queued' | 'generating' | 'ready' | 'failed' | 'not_found';
  paperId?: string | null;
  errorCode?: string | null;
  /** The board pattern the request was made with (api.md §4.5, R5-16); null/absent for a plain request or an older server. */
  pattern?: string | null;
  /** When the request was asked for (ISO), sent with `pattern` for a board-pattern request; absent otherwise. */
  created_at?: string | null;
};

export type AssessmentPaper = {
  paper_id: string;
  grade: number | null;
  subject_key: string;
  subject: string;
  chapter_number: number | null;
  question_count: number | null;
  total_marks: number | null;
  ready_at: string | null;
  /** Whether the answer-key button can be drawn at all. */
  has_answer_key: boolean;
  /** Which version of the paper this entry is (1 = as generated). One entry per paper, its latest version. */
  version?: number;
  /** How many ready versions the paper has. */
  version_count?: number;
  /** The board pattern the paper was made in (null / absent: a plain paper), and its two files' page counts. */
  pattern?: string | null;
  pages?: { paper: number | null; scheme: number | null } | null;
};

export type AssessmentPaperList = {
  success: boolean;
  papers: AssessmentPaper[];
  total: number;
  page: number;
  pageSize: number;
};

// ── bd-fmf24g.31: a paper's questions, as the paper page reads them ──
export type PaperSub = { letter: string; text: string; marks: number | null; options: string[] };
export type PaperQuestion = {
  number: number; text: string; marks: number | null;
  shape: 'options' | 'columns' | 'words' | 'comprehension' | 'passage' | 'standard';
  options?: string[]; pairs?: { left: string; right: string }[]; words?: string[]; passage?: string; subs?: PaperSub[];
};
export type PaperSection = { heading: string | null; lead: string | null; questions: PaperQuestion[] };
export type PaperView = {
  success: boolean;
  paper: {
    paperId: string; version: number | null; grade: number | null; subject: string; chapterNumber: number | null; rtl: boolean; questionCount: number; marks: number;
    /** A board-pattern paper: the pattern, its page counts, and what the teacher adds (with the page it goes on). */
    pattern?: string | null; totalMarks?: number | null; pages?: { paper: number | null; scheme: number | null } | null;
    youAdd?: (BiText & { page: number | null }) | null;
  };
  sections: PaperSection[];
};

// ── bd-hb8qs: edit-a-paper types ──────────────────────────────────────────
export type EditFields = {
  shape: 'options' | 'columns' | 'words' | 'comprehension' | 'passage' | 'standard';
  question: string; marks: string; answer: string; lines: string; lines_default: number | null;
  lines_options: { id: string; title: string }[]; show_lines: boolean;
  slots?: string[]; correct?: string; correct_options?: { id: string; title: string }[];
  msq?: boolean; show_correct?: boolean; show_answer_text?: boolean;
  pairs?: { left: string; right: string }[]; passage?: string;
  subs?: { index: number; text: string; marks: number | null }[];
  /** bd-ylyr8f: her own picture's key ('' when none) and a short-lived link to show it. */
  picture?: string; picture_url?: string;
};
export type EditItem = {
  id: string; number: number | null; removed: boolean; type: string;
  section: 'objective' | 'subjective'; marks: number; text: string; fields: EditFields;
  /** The question's Bloom's level as the bot tagged it (editor-only; ICT sheet AG rows 6-7). */
  blooms?: string;
  subs?: { index: number; fields: EditFields }[];
};
export type EditPaper = { paperId: string; version: number; grade: number; subject: string;
  chapterNumber: number | null; rtl: boolean; questionCount: number; marks: number;
  /** bd-ylyr8f: she may add her own pictures to questions. */
  pictures?: boolean };
export type EditVersion = { paperId: string; version: number | null; status: 'ready' | 'failed' | 'generating';
  createdAt: string; questionCount: number | null; marks: number | null; editedFrom: string | null; latest: boolean };
export type AddLayout = 'standard' | 'options' | 'columns' | 'words' | 'comprehension';
export type AddKind = {
  kind: string;            // catalogue type id, sent back as `kind`
  label: string;
  layout: AddLayout;
  section: 'objective' | 'subjective';
  marks: number; lines: number;
  msq?: boolean;           // several correct
  presetOptions?: string[]; // True/False: ['True','False']
  meanings?: boolean;      // Word Meanings: a meaning beside each word
  needsPicture?: boolean;  // bd-ylyr8f: a drawing type, added only with her picture
};
export type EditChanges = {
  edits?: { id: string; edit: Record<string, unknown> }[];
  removed?: string[]; restored?: string[];
  added?: { kind: string; edit: Record<string, unknown> }[];
};
export type EditError = { id?: string; subIndex?: number; addedIndex?: number; message: string };

// bd-s6qbts.3 — the schools analytics page, for analytics-only accounts (the server 403s everyone else).
// `from`/`to` are inclusive days (YYYY-MM-DD); null leaves that end open. `region` is one of the six sector
// names or 'all' (null = all).
export const analytics = {
  // Whose view this is (organization + its regions): the page reads it once, before it shows a word, so another
  // organization's account (Moawin's Gilgit-Baltistan) is never shown FDE's wording.
  getScope: async (): Promise<AnalyticsScope> => {
    const response = await api.get('/analytics/scope');
    return response.data;
  },
  getSchools: async (q: { from: string | null; to: string | null; region: string | null }): Promise<SchoolsAnalyticsResponse> => {
    const params: Record<string, string> = {};
    if (q.from) params.from = q.from;
    if (q.to) params.to = q.to;
    params.region = q.region || 'all';
    const response = await api.get('/analytics/schools', { params });
    return response.data;
  },
  // bd-97x22y.2 — the Coaching tab's numbers (PLAN v6 §3, served by bd-97x22y.1): same window and region as the
  // schools read, its own endpoint so its cost never slows the other tabs.
  getCoaching: async (q: { from: string | null; to: string | null; region: string | null }): Promise<CoachingAnalyticsResponse> => {
    const params: Record<string, string> = {};
    if (q.from) params.from = q.from;
    if (q.to) params.to = q.to;
    params.region = q.region || 'all';
    const response = await api.get('/analytics/coaching', { params });
    return response.data;
  },
  // bd-97x22y.3 — the LP Engagement tab (schools analytics v7): her formula, her Primary / Mid-High toggle (`band`).
  // Same window and region as the schools read; its own endpoint so its cost never slows the other tabs.
  getLpEngagement: async (q: { from: string | null; to: string | null; region: string | null; band: LpBand }): Promise<LpEngagementResponse> => {
    const params: Record<string, string> = {};
    if (q.from) params.from = q.from;
    if (q.to) params.to = q.to;
    params.region = q.region || 'all';
    params.band = q.band;
    const response = await api.get('/analytics/lp-engagement', { params });
    return response.data;
  },
};

// Leader Portal endpoints (bd-2434) — school-leader family only.
// The backend gate 403s non-leaders; the frontend also hides these via isLeader.
export const leader = {
  // bd-r2uzg1.21.4 — noSchool: a principal whose account names no school (the pages say so instead of zeros).
  getOverview: async (): Promise<{ success: boolean; noSchool?: boolean; overview: LeaderOverview }> => {
    const response = await api.get('/leader/overview');
    return response.data;
  },

  getTeachers: async (): Promise<{ success: boolean; noSchool?: boolean; total: number; onRumi: number; teachers: LeaderPatchTeacher[] }> => {
    const response = await api.get('/leader/teachers');
    return response.data;
  },

  getTeacher: async (id: string): Promise<{ success: boolean } & LeaderTeacherDetail> => {
    const response = await api.get(`/leader/teacher/${id}`);
    return response.data;
  },

  // bd-60117 — a principal's SCHOOL analytics. 403s for the rest of the leader
  // family: they are multi-school, so a single school's numbers would be a
  // confident wrong answer rather than a missing one.
  // bd-60118 — teacherId narrows every STEPS component to one teacher. The
  // server validates it against her school and 404s otherwise, so this is a
  // convenience, not the boundary.
  getSchoolAnalytics: async (
    teacherId?: string | null,
    range: { from?: string | null; to?: string | null } = {},
  ): Promise<SchoolAnalyticsResponse> => {
    const params: Record<string, string> = {};
    if (teacherId) params.teacherId = teacherId;
    if (range.from) params.from = range.from;
    if (range.to) params.to = range.to;
    const response = await api.get('/leader/school-analytics', {
      params: Object.keys(params).length ? params : undefined,
    });
    return response.data;
  },

  // bd-60123 — attendance, merged per group (G3) and split per day. Window
  // defaults to the last 30 days server-side.
  getAttendance: async (params: { from?: string | null; to?: string | null; teacherId?: string | null } = {}):
    Promise<AttendanceResponse> => {
    const query: Record<string, string> = {};
    if (params.from) query.from = params.from;
    if (params.to) query.to = params.to;
    if (params.teacherId) query.teacherId = params.teacherId;
    const response = await api.get('/leader/attendance', { params: query });
    return response.data;
  },

  // bd-2455 — upcoming schedules + pending debriefs + completed observations.
  getObservations: async (): Promise<{ success: boolean; observations: LeaderObservationsData }> => {
    const response = await api.get('/leader/observations');
    return response.data;
  },

  // bd-2676 — book a visit from the portal (Riffat R33: clearing WhatsApp
  // storage used to lose the schedule). Create + cancel only, no edit.
  // bd-o15qnr.27 (v6): `now: true` = "Schedule for Now" (the coach is in the class): the server sends no notice or invite.
  createSchedule: async (input: { teacherExtId: string; date: string; slot?: string; now?: boolean }):
    Promise<{ success: boolean; id?: string; updated?: boolean }> => {
    const response = await api.post('/leader/schedules', input);
    return response.data;
  },

  cancelSchedule: async (id: string): Promise<{ success: boolean; cancelled?: boolean }> => {
    const response = await api.post(`/leader/schedules/${id}/cancel`);
    return response.data;
  },

  // ── bd-5rz1v.6: an /observe observation, run from the portal ─────────────

  /** Sign a direct-to-R2 upload (signed under the coach's own id). */
  presignObserveUpload: async (args: {
    filename: string; sizeBytes: number; kind: 'audio' | 'lesson_plan' | 'photo';
  }): Promise<{ key: string; uploadUrl: string; contentType: string }> => {
    const response = await api.post('/leader/observe-upload/presign', args);
    return response.data;
  },

  /** bd-q261rec (queue #261) — her recording (observation or debrief talk) in pieces, signed under her own id. */
  observePieces: {
    begin: async (a: { filename: string; sizeBytes: number; pieceBytes: number; key?: string }) =>
      (await api.post('/leader/observe-upload/pieces/begin', a, { timeout: PIECES_ASK_MS })).data,
    sign: async (a: { key: string; pieces: number[]; attempt: number }) =>
      (await api.post('/leader/observe-upload/pieces/sign', a, { timeout: PIECES_ASK_MS })).data,
    join: async (a: { key: string; sizeBytes: number; pieceBytes: number; digests?: string[] }) =>
      (await api.post('/leader/observe-upload/pieces/join', a, { timeout: PIECES_JOIN_MS })).data,
  } as PiecesApi,

  /** Start the observation of one teacher in her patch. A refusal rejects with err.response. */
  startObservation: async (args: {
    teacherExtId: string; schoolExtId?: string | null; key: string; lessonPlanKey?: string; photoKeys: string[];
    lessonPlan?: { assetId: string } | { lessonId: string } | { segmentId: string; lang: 'en' | 'ur' } | { ownId: string };
    /** bd-ra8xu.40 — the class she named (asked only while FDE's tools are on for her). */
    lesson?: ObserveLesson;
    /** bd-ra8xu.60 — her Observation Notes; sent only when there is at least one (no key otherwise). */
    notes?: ObserveNote[];
  }): Promise<{ coachingSessionId: string }> => {
    const response = await api.post('/leader/observe/start', args);
    return response.data;
  },

  /** bd-ra8xu.40 — whether Check and send asks the class (and, for grades 6-12, the subject): FDE's switch for her. */
  getObserveLessonQuestion: async (): Promise<ObserveLessonQuestion> => {
    const response = await api.get('/leader/observe/lesson-question');
    return response.data;
  },

  /** HER recent plans — the teacher being observed: downloads and (bd-snkn32.41) the plans she made herself. */
  getObserveRecentPlans: async (teacherExtId: string, schoolExtId?: string | null): Promise<{ plans: ObserveRecentPlan[] }> => {
    const response = await api.get('/leader/observe/recent-plans', {
      params: schoolExtId ? { teacherExtId, schoolExtId } : { teacherExtId },
    });
    return response.data;
  },

  getActiveObservations: async (): Promise<{ observations: CoachObservationSummary[] }> => {
    const response = await api.get('/leader/observe/active');
    return response.data;
  },

  getObservation: async (id: string): Promise<CoachObservationView> => {
    const response = await api.get(`/leader/observe/${id}`);
    return response.data;
  },

  getObservationDraft: async (id: string): Promise<ObservationDraft> => {
    const response = await api.get(`/leader/observe/${id}/draft`);
    return response.data;
  },

  /**
   * The review form's own keys: r_/ev_/imp_ per indicator, fid_r_/fid_e_ per lesson-plan move. bd-o15qnr.31 — with
   * `evidenceReview` (by indicator code) also `evidence_review`; none (or empty), today's body exactly.
   */
  saveObservationDraft: async (id: string, edits: Record<string, string>, evidenceReview?: Record<string, EvidenceReview>): Promise<{ success: boolean }> => {
    const review = evidenceReview && Object.keys(evidenceReview).length ? { evidence_review: evidenceReview } : {};
    const response = await api.post(`/leader/observe/${id}/draft`, { edits, ...review });
    return response.data;
  },

  /**
   * bd-ra8xu.40 — save an FDE (obs612) visit's form (the Flow's field names), and with `submit` submit it. Answers the
   * form as it now stands. A Submit with anything missing is a 400 whose body is an Obs612Refusal (the answers are saved).
   */
  saveObs612Form: async (id: string, values: Record<string, string>, submit = false, evidenceReview?: Record<string, EvidenceReview>): Promise<Obs612Draft> => {
    const review = evidenceReview && Object.keys(evidenceReview).length ? { evidence_review: evidenceReview } : {};
    const response = await api.post(`/leader/observe/${id}/draft`, submit ? { edits: values, submit: true, ...review } : { edits: values, ...review });
    return response.data;
  },

  /** The guide for her talk with the teacher (the first open can take a minute). */
  getTalkGuide: async (id: string): Promise<{ guide: TalkGuide | null }> => {
    const response = await api.post(`/leader/observe/${id}/talk/guide`, {}, { timeout: 120_000 });
    return response.data;
  },

  startTalk: async (id: string, key: string): Promise<{ success: boolean }> => {
    const response = await api.post(`/leader/observe/${id}/talk`, { key });
    return response.data;
  },

  retryTalk: async (id: string): Promise<{ success: boolean }> => {
    const response = await api.post(`/leader/observe/${id}/talk/retry`);
    return response.data;
  },

  previewReport: async (id: string): Promise<{ success: boolean }> => {
    const response = await api.post(`/leader/observe/${id}/report/preview`);
    return response.data;
  },

  // bd-r2uzg1.23.12 (call 28): `body` only when she changed the note under the report; without it the stored note goes.
  sendReport: async (id: string, body?: { note: string; reason: string | null }): Promise<{ success: boolean }> => {
    const response = body
      ? await api.post(`/leader/observe/${id}/report/send`, { note: body.note, ...(body.reason ? { note_reason: body.reason } : {}) })
      : await api.post(`/leader/observe/${id}/report/send`);
    return response.data;
  },
};

// Classes — the teacher's own classes (teacher-owned only; a principal's or
// coach's view of a school's classes is deliberately not here yet).
//
// The backend proxies these to the bot, so the grade/subject labels below are
// already resolved for this teacher's language. The page renders them as given
// rather than keeping its own copy of the vocabulary.
// ── bd-o15qnr: the coach app v2 (behind portal_coach_v2) ─────────────────
// Every call sends the coach's own day (?today=); the server uses it only when
// it is within a day of its own UTC date (Pakistan is UTC+5).
const coachDay = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const coach = {
  getHome: async (): Promise<{ success: boolean; home: CoachHomeData }> => {
    const response = await api.get('/coach/home', { params: { today: coachDay() } });
    return response.data;
  },
  getSchedule: async (range: { from?: string; to?: string } = {}): Promise<{ success: boolean } & CoachScheduleData> => {
    const response = await api.get('/coach/schedule', { params: { ...range, today: coachDay() } });
    return response.data;
  },
  getTeam: async (args: { date?: string; coach?: string } = {}): Promise<{ success: boolean } & TeamData> => {
    const params: Record<string, string> = { today: coachDay() };
    if (args.date) params.date = args.date;
    if (args.coach) params.coach = args.coach;
    const response = await api.get('/coach/team', { params });
    return response.data;
  },
  /**
   * bd-9652yj (queue #166) — "Continue on WhatsApp": a 5-character code the bot reads to carry on with this visit
   * (dashboard/routes/coach-handoff.routes.js). code null: no code today; the chat still opens.
   */
  handoff: async (body: { screen: string; visitId?: string }): Promise<{ success: boolean; code: string | null }> => {
    const response = await api.post('/coach/handoff', body, { timeout: 4000 });
    return response.data;
  },
  /** bd-rlxkkt.9 — Coach Training: the modules she marked done ({ module key: ISO time }). */
  getCoachTrainingProgress: async (): Promise<{ success: boolean; done: Record<string, string> }> => {
    const response = await api.get('/coach/coach-training/progress');
    return response.data;
  },
  /** bd-rlxkkt.9 — mark one Coach Training module done (true) or take it back (false); answers with the new map. */
  setCoachModuleDone: async (key: string, done: boolean): Promise<{ success: boolean; done: Record<string, string> }> => {
    const response = await api.put(`/coach/coach-training/progress/${encodeURIComponent(key)}`, { done });
    return response.data;
  },
  getPeople: async (): Promise<{ success: boolean } & PeopleData> => {
    const response = await api.get('/coach/people', { params: { today: coachDay() } });
    return response.data;
  },
  getSchool: async (emis: string): Promise<{ success: boolean } & SchoolData> => {
    const response = await api.get(`/coach/school/${encodeURIComponent(emis)}`, { params: { today: coachDay() } });
    return response.data;
  },
  getTeacher: async (teacherExtId: string): Promise<{ success: boolean } & TeacherData> => {
    const response = await api.get(`/coach/teacher/${encodeURIComponent(teacherExtId)}`, { params: { today: coachDay() } });
    return response.data;
  },
  /** bd-o15qnr.10 — one sent HITL report from a teacher's History. */
  getObservation: async (id: string): Promise<{ success: boolean } & ObservationReport> => {
    const response = await api.get(`/coach/observation/${encodeURIComponent(id)}`, { params: { today: coachDay() } });
    return response.data;
  },
  /** bd-o15qnr.11 — Edit teacher: saved by the /observe teacher admin (commitAdd moves her). */
  moveTeacher: async (teacherExtId: string, schoolExtId: string): Promise<{ success: boolean; outcome?: string; reason?: string }> => {
    const response = await api.post(`/coach/teacher/${encodeURIComponent(teacherExtId)}/move`, { schoolExtId });
    return response.data;
  },
  /**
   * bd-o15qnr.13 — name | level (bands[]) | role | phone_check | phone, saved by
   * main's /observe edit path (ported). A refusal arrives as an HTTP error whose
   * body carries `reason` (and, for a taken number, main's heading/message).
   */
  editTeacher: async (teacherExtId: string, edit: "name" | "level" | "role" | "phone_check" | "phone", value: unknown): Promise<{ success: boolean; outcome?: string; phone?: string; reason?: string; heading?: string; message?: string; hoursRemaining?: number }> => {
    const response = await api.post(`/coach/teacher/${encodeURIComponent(teacherExtId)}/edit`, { edit, value });
    return response.data;
  },
  /** bd-o15qnr.11 — Remove from school: the /observe teacher admin's commitRemovals. */
  removeTeacher: async (teacherExtId: string): Promise<{ success: boolean; reason?: string }> => {
    const response = await api.post(`/coach/teacher/${encodeURIComponent(teacherExtId)}/remove`, {});
    return response.data;
  },
  // Her school list and its teachers — saved by the /observe school and teacher admin. A refusal arrives as an HTTP
  // error whose body carries `reason` (not_found, not_my_school, invalid_phone, is_coach, name_required).
  searchSchools: async (q: string): Promise<{ success: boolean; schools: SchoolHit[] }> => {
    const response = await api.get('/coach/schools/search', { params: { q } });
    return response.data;
  },
  addSchool: async (schoolExtId: string): Promise<{ success: boolean; schoolName?: string | null; emis?: string | null; teacherCount?: number }> => {
    const response = await api.post('/coach/schools', { schoolExtId });
    return response.data;
  },
  removeSchool: async (emis: string): Promise<{ success: boolean; schoolName?: string | null }> => {
    const response = await api.post(`/coach/school/${encodeURIComponent(emis)}/remove`, {});
    return response.data;
  },
  checkTeacher: async (emis: string, phone: string): Promise<{ success: boolean } & TeacherPlan> => {
    const response = await api.post(`/coach/school/${encodeURIComponent(emis)}/teachers/check`, { phone });
    return response.data;
  },
  addTeacher: async (emis: string, phone: string, name: string): Promise<{ success: boolean } & TeacherPlan> => {
    const response = await api.post(`/coach/school/${encodeURIComponent(emis)}/teachers`, { phone, name });
    return response.data;
  },
  removeTeachers: async (emis: string, teacherExtIds: string[], reason: string): Promise<{ success: boolean; removed: { name: string | null }[]; skipped: number; visitsCancelled: number }> => {
    const response = await api.post(`/coach/school/${encodeURIComponent(emis)}/teachers/remove`, { teacherExtIds, reason });
    return response.data;
  },
  getVisit: async (id: string): Promise<{ success: boolean } & VisitData> => {
    const response = await api.get(`/coach/visit/${encodeURIComponent(id)}`, { params: { today: coachDay() } });
    return response.data;
  },
  /** bd-jphyet (queue #474) — the pre-visit brief for one teacher (the WhatsApp Flow's BRIEF, built by the bot). */
  getBrief: async (teacherExtId: string, schoolExtId?: string | null): Promise<{ success: boolean; brief: VisitBrief }> => {
    const response = await api.get('/coach/brief', { params: { teacher: teacherExtId, school: schoolExtId || '' } });
    return response.data;
  },
  /** bd-o15qnr.21 — what waits on her (Feedback Form, Debrief): the pending banner. */
  getPending: async (): Promise<{ success: boolean; waiting: number; ids: string[] }> => {
    const response = await api.get('/coach/pending');
    return response.data;
  },
  /** Queue #490 — the visits the TDE recommended and the order her teacher lists use; { on: false } unless the tde_visits switch shows her. */
  getVisitRecs: async (): Promise<{ success: boolean } & VisitRecs> => {
    const response = await api.get('/coach/visit-recs');
    return response.data;
  },
  getReports: async (args: { page?: number; q?: string } = {}): Promise<{ success: boolean } & ReportsData> => {
    const params: Record<string, string> = {};
    if (args.page) params.page = String(args.page);
    if (args.q) params.q = args.q;
    const response = await api.get('/coach/reports', { params });
    return response.data;
  },
  /** Reschedule — the existing edit route (bd-88krt); same time rule as booking. */
  editSchedule: async (id: string, input: { date: string; slot: string }): Promise<{ success: boolean; id?: string }> => {
    const response = await api.post(`/leader/schedules/${encodeURIComponent(id)}/edit`, input);
    return response.data;
  },
};

export const classes = {
  list: async (): Promise<ClassesResponse> => {
    const response = await api.get('/classes');
    return response.data;
  },

  create: async (payload: CreateClassPayload): Promise<CreateClassResponse> => {
    const response = await api.post('/classes', payload);
    return response.data;
  },

  // The roster belongs to the CLASS — every teacher assigned to it sees and edits
  // the same children.
  students: async (classId: string): Promise<{ success: boolean; students: RosterStudent[] }> => {
    const response = await api.get(`/classes/${classId}/students`);
    return response.data;
  },

  // A list is the teacher app's rows (one child each, taken as typed); a string is the older paste.
  addStudents: async (classId: string, input: string | string[]): Promise<AddStudentsResponse> => {
    const body = Array.isArray(input) ? { names: input } : { rawText: input };
    const response = await api.post(`/classes/${classId}/students`, body);
    return response.data;
  },

  // bd-mx822w — fix a child's name; the roll no and enrolment stay. POST (CORS allows GET/POST only).
  renameStudent: async (classId: string, studentId: string, name: string): Promise<{ success: boolean; studentName: string }> => {
    const response = await api.post(`/classes/${classId}/students/${studentId}/name`, { name });
    return response.data;
  },

  removeStudent: async (classId: string, studentId: string): Promise<{ success: boolean }> => {
    const response = await api.delete(`/classes/${classId}/students/${studentId}`);
    return response.data;
  },

  // bd-ql2j3p — off her list. The bot retires a class that is hers alone and empty, and
  // otherwise takes her off it, so a colleague's class or a roster is never lost.
  removeClass: async (classId: string): Promise<{ success: boolean; removed: boolean; how: 'retired' | 'left' | null }> => {
    const response = await api.delete(`/classes/${classId}`);
    return response.data;
  },
};

// ── bd-s1oo0.7: the child test in the coach app ─────────────────────────────
// Every call relays to the bot (dashboard/routes/portal-child-test.routes.js);
// the server's draw picks the children and can never be redrawn from here.

const CT = '/leader/child-test';

export const childTest = {
  getVisits: async (): Promise<{ visits: ChildTestVisit[] }> => (await api.get(`${CT}/visits`)).data,

  getList: async (visitId: string): Promise<{ list: ChildTestList }> =>
    (await api.get(`${CT}/list`, { params: { visitId } })).data,

  markOutcome: async (args: { visitId: string; drawId: string; outcome: 'present' | 'absent' | 'refused'; note?: string }):
    Promise<{ sessionId?: string; list: ChildTestList | null }> => (await api.post(`${CT}/outcome`, args)).data,

  getSession: async (sessionId: string): Promise<ChildTestSession> =>
    (await api.get(`${CT}/session/${encodeURIComponent(sessionId)}`)).data,

  getCard: async (sessionId: string, block: ChildTestBlockName): Promise<{ card: ChildTestCard }> =>
    (await api.get(`${CT}/session/${encodeURIComponent(sessionId)}/card/${block}`)).data,

  presignBlockUpload: async (sessionId: string, args: { block: string; kind: 'audio' | 'photo'; contentType: string; sizeBytes: number }):
    Promise<{ key: string; uploadUrl: string; contentType: string }> =>
    (await api.post(`${CT}/session/${encodeURIComponent(sessionId)}/presign`, args)).data,

  uploadToR2: (uploadUrl: string, blob: Blob, contentType: string): Promise<void> =>
    portal.uploadToR2(uploadUrl, blob, contentType),

  registerBlockMedia: async (sessionId: string, args: { block: string; audioKey?: string; photoKey?: string; timing?: Record<string, unknown>; photoDeclined?: boolean }):
    Promise<{ scoring?: string }> => (await api.post(`${CT}/session/${encodeURIComponent(sessionId)}/media`, args)).data,

  submitCheck: async (sessionId: string, args: { block: ChildTestBlockName; coachMarks: Record<string, unknown> }):
    Promise<{ edits: number; allChecked: boolean }> =>
    (await api.post(`${CT}/session/${encodeURIComponent(sessionId)}/check`, args)).data,
};

// ── The coach's Learning assessment (child test on the SA engine) ──────────
// Relays to the bot like childTest; the server draws the children and names the visit.

const CTS = '/leader/child-test/sa';

export const childTestSa = {
  getSchools: async (): Promise<{ schools: SaSchool[] }> => (await api.get(`${CTS}/schools`)).data,

  /** The page's own switches for this coach (each off unless its app_settings row names them). */
  getSwitches: async (): Promise<SaSwitches> => (await api.get(`${CTS}/switches`)).data.switches,

  /** sa_add_child: seat a child who is not on the roster on the open list; the server answers with the list. */
  addChild: async (args: { schoolId: string; visitId?: string | null; grade: number; listGrade?: number; firstName: string; section?: string | null; clientChildId: string }):
    Promise<{ list: SaList }> => {
    const { visitId, ...rest } = args;
    return (await api.post(`${CTS}/child`, visitId ? { ...rest, visitId } : rest)).data;
  },

  getList: async (schoolId: string, visitId?: string | null, grade?: number): Promise<{ list: SaList }> =>
    (await api.get(`${CTS}/list`, { params: { schoolId, ...(visitId ? { visitId } : {}), ...(grade ? { grade } : {}) } })).data,

  markOutcome: async (args: { schoolId: string; visitId?: string | null; drawId: string; outcome: SaOutcome; note?: string; clientSessionId?: string; block?: SaBlock; repick?: boolean; grade?: number; restart?: boolean }):
    Promise<{ sessionId?: string; list?: SaList | null; block?: SaBlock }> => {
    const { visitId, ...rest } = args;
    return (await api.post(`${CTS}/outcome`, visitId ? { ...rest, visitId } : rest)).data;
  },

  /** sessionId: the server's id or the phone-minted clientSessionId. */
  getStatus: async (sessionId: string): Promise<SaSessionStatus> =>
    (await api.get(`${CTS}/session/${encodeURIComponent(sessionId)}/status`)).data,

  /** One session's results, read only (switch sa_results_view: 404 when off or not this coach's session). */
  getResults: async (sessionId: string): Promise<SaResults> =>
    (await api.get(`${CTS}/session/${encodeURIComponent(sessionId)}/results`)).data,

  /** The results dashboard's sessions: this coach's, or every coach's for a results admin (switch sa_real_dashboard). */
  /** stopSessions (sa_dash_filters only): sessions with a skip/stop but no task yet, for the stops view, never the results. */
  getSessions: async (): Promise<{ sessions: SaDashboardSession[]; stopSessions?: SaDashboardSession[]; practiceFilter?: boolean }> =>
    (await api.get(`${CTS}/sessions`)).data,

  /** The visit review of one session (switch sa_review_page: 404 when off or not this coach's session). */
  getReview: async (sessionId: string): Promise<SaReview> =>
    (await api.get(`${CTS}/session/${encodeURIComponent(sessionId)}/review`)).data,

  /** The reviewer's own mark on one item (null clears it); the note is never a child's name. */
  markReviewItem: async (sessionId: string, body: { taskId: string; itemKey: string; mark: SaEarMark | null; note: string | null }): Promise<{ status: string }> =>
    (await api.post(`${CTS}/session/${encodeURIComponent(sessionId)}/review/mark`, body)).data,

  /** A one-hour token for opening the server's session on another phone. */
  mintLink: async (sessionId: string): Promise<{ token: string; expiresAt: string }> =>
    (await api.post(`${CTS}/session/${encodeURIComponent(sessionId)}/link`)).data,
};

export default api;

// bd-97x22y.4 — the Trainings tab's level progress (PLAN v7): its own read, all time (no window, as hers); the region
// as the other analytics reads ('all' when none), and her Primary / Mid-High toggle as `band`.
export const trainingLevelsAnalytics = {
  get: async (q: { region: string | null; band: import('../types/portal').TrainingBand }): Promise<import('../types/portal').TrainingLevelsResponse> => {
    const response = await api.get('/analytics/training-levels', { params: { region: q.region || 'all', band: q.band } });
    return response.data;
  },
};

// bd-97x22y.5 — the schools analytics Observations tab's numbers (PLAN v7, her FICO section breakdown for Human and
// Digital Coach observations): its own endpoint, same window and region as the schools read (the server 403s anyone
// but an analytics-only account).
/** bd-97daxo.33 — a non-FDE view's observations by who observed whom (FDE's view: 404). */
export const observersAnalytics = {
  get: async (q: { from: string | null; to: string | null; region: string | null }): Promise<import('../types/portal').ObserverAnalyticsResponse> => {
    const params: Record<string, string> = {};
    if (q.from) params.from = q.from;
    if (q.to) params.to = q.to;
    params.region = q.region || 'all';
    const response = await api.get('/analytics/observers', { params });
    return response.data;
  },
};

export const observationsAnalytics = {
  get: async (q: { from: string | null; to: string | null; region: string | null }): Promise<import('../types/portal').ObservationsAnalyticsResponse> => {
    const params: Record<string, string> = {};
    if (q.from) params.from = q.from;
    if (q.to) params.to = q.to;
    params.region = q.region || 'all';
    const response = await api.get('/analytics/observations', { params });
    return response.data;
  },
};
