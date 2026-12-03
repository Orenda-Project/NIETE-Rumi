import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { useRecordingSession } from './recordingSession';

/**
 * bd-5rz1v.10 — how a lesson plan opens.
 *
 * TODAY'S WAY ("outside"): ask the API for a presigned R2 link and
 * window.open it. On the web that is a new tab. In the Android app (a Capacitor
 * WebView, which has no PDF viewer of its own) it hands the PDF to another app:
 * the portal goes to the background, and Android silences the microphone of a
 * background app — the operator's phone showed exactly that, mid-recording.
 *
 * THE PORTAL'S OWN VIEWER ("in app"): the PDF's bytes come from the portal's
 * own server (GET …/file, a same-origin relay — the R2 bucket's CORS does not
 * cover every portal host) and pdf.js draws them on the page
 * (components/LessonPlanViewer.tsx). Nothing leaves the app.
 *
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │ THE ONE SWITCH. 'always' = every lesson plan opens in the portal's viewer │
 * │ (operator, 2026-10-03). 'while-recording' = only while a lesson records.  │
 * │ 'never' = today's way everywhere. Change this line and nothing else.      │
 * └──────────────────────────────────────────────────────────────────────────┘
 */
export type InAppMode = 'always' | 'while-recording' | 'never';
export const IN_APP_LESSON_PLANS: InAppMode = 'always';

export function shouldOpenInApp(recording: boolean, mode: InAppMode = IN_APP_LESSON_PLANS): boolean {
  if (mode === 'always') return true;
  if (mode === 'while-recording') return recording;
  return false;
}

/**
 * Which lesson plan: a grades 1-5 catalogue lesson, or a written grades 6-12 lesson.
 * bd-7tgiyc — or an assessment paper (or its answer key): Paper ready shows it in this same viewer.
 */
export type LessonPlanSource =
  // bd-83qvad.1 — answerKey: the lesson list said this plan has an answer key (only then is Answer key offered).
  | { lane: 'k5'; lessonId: string; assetKind: 'lesson' | 'answer_key'; answerKey?: boolean }
  | { lane: 'g612'; renderId: string }
  | { lane: 'paper'; paperId: string; artifact: 'paper' | 'answer_key' }
  // bd-kijmb8 (queue #318) — the plan linked to a recording, from the portal's server; `fileKind` says how to draw it.
  | { lane: 'session'; sessionId: string; fileKind: PlanFileKind }
  // bd-kijmb8 — a plan she has picked on this phone and not sent yet (a photo, a PDF or a Word file).
  | { lane: 'local'; file: File; fileKind: PlanFileKind };

export type PlanFileKind = 'pdf' | 'image' | 'word';

/** How a source is drawn: the lanes that serve plans are PDFs; a session's or a local file's kind is its own. */
export function fileKindOfSource(source: LessonPlanSource): PlanFileKind {
  return source.lane === 'session' || source.lane === 'local' ? source.fileKind : 'pdf';
}

/** 'pdf' | 'image' | 'word' for a picked file, by its type, else its name. */
export function planFileKindOf(file: { name?: string; type?: string }): PlanFileKind {
  const t = String(file.type || '').toLowerCase();
  const n = String(file.name || '').toLowerCase();
  if (t.startsWith('image/') || /\.(jpe?g|png|heic|webp)$/.test(n)) return 'image';
  if (t.includes('word') || /\.docx?$/.test(n)) return 'word';
  return 'pdf';
}

/**
 * What the viewer is opened with, in the history entry (so Back closes it). `crumb` is the new
 * UI's breadcrumb over the viewer ("Lesson Plans · Day 3", bd-5rz1v.14); the old page ignores it.
 */
export type LessonPlanView = { source: LessonPlanSource; title: string; crumb?: string };

/** bd-5rz1v.14 — how the new Lesson Plans opens one: its breadcrumb, and whether the viewer
 *  REPLACES the page it opens from (a "Preparing…" page that opened it by itself).
 *  bd-fmf24g.3 — `page`: the viewer page to open it on (the teacher v2 Lesson Plans has its own;
 *  default the Curriculum page), and `state`: anything more that page reads from its history entry. */
export type OpenOptions = { crumb?: string; replace?: boolean; page?: string; state?: Record<string, unknown> };

/** The viewer sits over the Curriculum page, where every lesson plan is opened. */
export const LESSON_PLAN_PAGE = '/portal/curriculum';

export function sourceKey(source: LessonPlanSource): string {
  if (source.lane === 'session') return `session:${source.sessionId}`;
  if (source.lane === 'local') return `local:${source.file.name}:${source.file.size}:${source.file.lastModified}`;
  if (source.lane === 'paper') return `paper:${source.paperId}:${source.artifact}`;
  return source.lane === 'k5' ? `k5:${source.lessonId}:${source.assetKind}` : `g612:${source.renderId}`;
}

/** A paper's presigned link, the same lookup as its download (GET /assessment/paper/:id/download). */
async function paperLink(source: { paperId: string; artifact: 'paper' | 'answer_key' }): Promise<string | null> {
  const { data } = await api.get(`/assessment/paper/${encodeURIComponent(source.paperId)}/download`, { params: { artifact: source.artifact } });
  return data?.available && data.url ? (data.url as string) : null;
}

/** "Not published yet" (1-5) / "still being written" (6-12): an answer, not a fault. */
export class LessonPlanNotReady extends Error {
  constructor() { super('lesson plan not ready'); this.name = 'LessonPlanNotReady'; }
}

/** A picked file's bytes. FileReader, not Blob.arrayBuffer(): the older Android WebViews teachers use lack the latter. */
function readFileBytes(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('could not read the file'));
    reader.readAsArrayBuffer(file);
  });
}

/** The PDF's bytes, from the portal's own server. */
export async function fetchLessonPlanPdf(
  source: LessonPlanSource,
  onProgress?: (percent: number) => void,
): Promise<ArrayBuffer> {
  if (source.lane === 'local') return readFileBytes(source.file);
  const path = source.lane === 'session'
    ? `/coaching-session/${encodeURIComponent(source.sessionId)}/lesson-plan/file`
    : source.lane === 'k5'
    ? `/curriculum/lp/${encodeURIComponent(source.lessonId)}/file`
    : source.lane === 'paper'
      ? `/assessment/paper/${encodeURIComponent(source.paperId)}/file`
      : `/lp612/file/${encodeURIComponent(source.renderId)}`;
  const get = () => api.get(path, {
    ...(source.lane === 'k5' ? { params: { kind: source.assetKind } } : {}),
    ...(source.lane === 'paper' ? { params: { artifact: source.artifact } } : {}),
    responseType: 'arraybuffer',
    timeout: 120_000,
    onDownloadProgress: (e: { loaded: number; total?: number }) => {
      if (onProgress && e.total) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
    },
  });
  try {
    try {
      return (await get()).data as ArrayBuffer;
    } catch (first) {
      // bd-zrdvmi.89 (ICT sheet row 868) — most plans that fail to open die mid-download on a dropped
      // connection or a 5xx; one more try, after a short pause, opens most of them.
      if (!isPassingDrop(first)) throw first;
      await new Promise((r) => setTimeout(r, RETRY_PAUSE_MS));
      return (await get()).data as ArrayBuffer;
    }
  } catch (err) {
    const status = (err as { response?: { status?: number } })?.response?.status;
    if (status === 404 || status === 409) throw new LessonPlanNotReady();
    throw err;
  }
}

const RETRY_PAUSE_MS = 1_500;

/** A dropped connection (no answer, not our 2-minute timeout) or a server error: worth one more try. */
function isPassingDrop(err: unknown): boolean {
  const e = err as { response?: { status?: number }; code?: string };
  if (e?.response?.status) return e.response.status >= 500;
  return e?.code !== 'ECONNABORTED' && e?.code !== 'ERR_CANCELED';
}

/**
 * bd-fmf24g.30 — the plan's presigned PDF link WITHOUT opening it (ShareActions opens it its own way: an intent link in
 * WhatsApp's browser on Android, Copy link on iPhone, a plain open elsewhere). Null when there is nothing to open yet.
 * Minting is an open as far as the server is concerned, exactly as in openLessonPlanOutside.
 */
export async function lessonPlanFileUrl(source: LessonPlanSource, { download = false, paper = false }: { download?: boolean; paper?: boolean } = {}): Promise<string | null> {
  if (source.lane === 'paper') return paperLink(source);
  // bd-kijmb8 — a session's or a local plan has no share link.
  if (source.lane === 'session' || source.lane === 'local') return null;
  // bd-zrdvmi.70 — `download`: the SAVE link (an attachment the phone keeps, so the plan opens with no internet).
  const dl = download ? { download: 1 } : {};
  if (source.lane === 'k5') {
    // bd-m8zwt1.23.2 — `paper`: Print's link, the plan's A4 copy (grades 1-5; the plan itself when it has none).
    const pp = paper ? { paper: 1 } : dl;
    const { data } = await api.get(`/curriculum/lp/${source.lessonId}/pdf`, { params: { kind: source.assetKind, ...pp } });
    return data.available && data.url ? (data.url as string) : null;
  }
  const { data } = await api.get(`/lp612/status/${source.renderId}`, { params: { open: 1, ...dl } });
  return data.state === 'ready' && data.url ? (data.url as string) : null;
}

/** The share route's id for a plan: g612 by its render, k5 by its lesson and asset (bd-fmf24g.54: the plan or its answer key). */
export function lessonPlanShareId(source: LessonPlanSource): string {
  // A paper is shared as a paper (share kind 'paper', by its id), never through the lesson plan share route.
  if (source.lane === 'paper') return source.paperId;
  if (source.lane === 'session' || source.lane === 'local') return '';
  return source.lane === 'k5' ? `k5:${source.lessonId}:${source.assetKind}` : `g612:${source.renderId}`;
}

/**
 * TODAY'S WAY, unchanged: mint the link, window.open it. 'not_ready' when the
 * API says there is nothing to open (yet); throws on a real failure.
 */
export async function openLessonPlanOutside(source: LessonPlanSource): Promise<'opened' | 'not_ready'> {
  if (source.lane === 'local') {
    window.open(URL.createObjectURL(source.file), '_blank', 'noopener');
    return 'opened';
  }
  if (source.lane === 'session') {
    const { data } = await api.get(`/coaching-session/${encodeURIComponent(source.sessionId)}/lesson-plan/file`, { params: { link: 1 } });
    if (data?.available && data.url) {
      window.open(data.url as string, '_blank', 'noopener');
      return 'opened';
    }
    return 'not_ready';
  }
  if (source.lane === 'paper') {
    const url = await paperLink(source);
    if (!url) return 'not_ready';
    window.open(url, '_blank', 'noopener');
    return 'opened';
  }
  if (source.lane === 'k5') {
    const { data } = await api.get(`/curriculum/lp/${source.lessonId}/pdf`, { params: { kind: source.assetKind } });
    if (data.available && data.url) {
      window.open(data.url, '_blank', 'noopener');
      return 'opened';
    }
    return 'not_ready';
  }
  // `open: 1` — this status call IS an open, so the server records it (bd-5rz1v.15). The same
  // route is the poll that waits for a lesson to be written, which must record nothing.
  const { data } = await api.get(`/lp612/status/${source.renderId}`, { params: { open: 1 } });
  if (data.state === 'ready' && data.url) {
    window.open(data.url, '_blank', 'noopener,noreferrer');
    return 'opened';
  }
  return 'not_ready';
}

/**
 * Open a lesson plan the way the switch says: in the portal's viewer (a history
 * entry over Curriculum, so Back closes it and Curriculum keeps her picks), or
 * today's way. Resolves to what the outside way answered, for its messages.
 */
export function useLessonPlanOpener() {
  const navigate = useNavigate();
  const recording = !!useRecordingSession()?.active;
  return useCallback(async (source: LessonPlanSource, title: string, opts: OpenOptions = {}): Promise<'viewer' | 'opened' | 'not_ready'> => {
    if (shouldOpenInApp(recording)) {
      const lessonPlan: LessonPlanView = opts.crumb ? { source, title, crumb: opts.crumb } : { source, title };
      navigate(opts.page ?? LESSON_PLAN_PAGE, { state: { ...opts.state, lessonPlan }, ...(opts.replace ? { replace: true } : {}) });
      return 'viewer';
    }
    return openLessonPlanOutside(source);
  }, [navigate, recording]);
}
