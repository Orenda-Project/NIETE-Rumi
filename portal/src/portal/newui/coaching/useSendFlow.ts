import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { RecordStart } from '../../components/coaching/CoachingHome';
import { checkAudioFile, checkFile, MAX_PHOTOS, readAudioDuration } from '../../lib/coachingUpload';
import { holdFile, isFileRefused, tellUnreadablePick } from '../../lib/pickedRead';
import { sendLesson, SendError, type LibraryPick, type TeacherClass } from '../../lib/coachingSend';
import { takeHandedOffRecording } from '../../lib/lessonHandoff';
import { newAttemptId } from '../../lib/recordingLink';
import { lessonFilename } from '../../lib/recordFlow';
import { deleteRecording, latestUnsent, type StoredRecording } from '../../lib/recordingStore';
import type { RecordingSession } from '../../lib/recordingSession';
import { portal, type LiveMovesRecord } from '../../services/api';
import { liveEligibleNow } from './liveEligible';
import { withDuration } from '../../lib/webmDuration';
import { inspectRecording } from '../../lib/inspectRecording';
import { reportSendFailure } from '../../lib/dcUploadReport';
import { useRecordingRepair } from '../../lib/recordingRepair';

/**
 * bd-5rz1v.26 — the record-and-send flow behind the new UI's record page (RecordPage), the same
 * behaviour as today's PortalCoachingRecord, held apart from how it looks:
 *
 *   arrival    the choice Coaching made, in the route state, taken ONCE and cleared, so Back
 *              to this page never starts anything: record → recording at once; file → the
 *              recording Coaching handed over; resume → the recording left on the phone. No
 *              choice, or nothing to work on: back to Coaching with its Send a lesson sheet.
 *   recording  owned by the app-level session (bd-5rz1v.10); this page is a view onto it.
 *              Finished elsewhere (Logout's Stop & log out): back to Coaching, which offers it.
 *   check      the recording, a lesson plan (a pick from the library or recent plans, or a
 *              file / photo), up to 3 board photos; problems are CODES the page puts in words
 *   send       every file to R2, then the analysis; a recording made here is deleted from the
 *              phone only once it has arrived. A failure is a SendError kind.
 *   pick       bd-v0toag.31, RecordPage only: a group D teacher picks the lesson she is about to teach before
 *              Record, so its moves can follow her live. Not eligible, or no answer in 1.5 s: recording as today.
 */

export const RECORD_PATH = '/portal/coaching/new';

export type Stage =
  | 'starting' | 'pick' | 'micBlocked' | 'recording' | 'check' | 'library' | 'sending' | 'failed' | 'busy' | 'sent';

export type Audio = {
  blob: Blob;
  filename: string;
  durationMs: number | null;
  /** Set when it was recorded here (or recovered): the phone copy to delete once sent. */
  recordingId: string | null;
  /** recorded here now, recovered from the phone, or a file she picked */
  source: 'recorded' | 'resumed' | 'file';
  size: number;
  /** When a recovered recording was started (ISO). */
  startedAt: string | null;
  /** bd-8sr958 — a picked m4a with no moov (the recorder never finished): sent as is, the server rebuilds it. */
  damaged?: boolean;
};

export type Plan =
  | { kind: 'library'; pick: LibraryPick; title: string; chips: string[] }
  | { kind: 'file'; file: File; asPhoto: boolean };

/** bd-bsc0ox: 'wont_open' — the phone would not read the recording she picked (the page says "File will not open"). */
export type FileProblem = 'not_audio' | 'too_large' | 'video' | 'wont_open' | 'empty' | null;
export type PlanProblem = 'not_a_plan' | null;
export type PhotosProblem = 'not_a_photo' | 'too_many' | null;

/**
 * Where this flow lives and where it goes back to. Today's pages by default; the teacher v2 send page
 * (teacher/coaching/SendPage, bd-fmf24g.4) passes its own, so the bar's Return and every way out land
 * on v2 pages for a flagged teacher.
 */
export type SendFlowPaths = {
  record: string;
  hub: string;
  /** The route state a way back to the hub carries (today's hub opens its Send a lesson sheet; the v2 page keeps its draft). */
  hubState?: object;
};
const TODAY_PATHS: SendFlowPaths = { record: RECORD_PATH, hub: '/portal/coaching' };

/**
 * bd-fmf24g.76 — what the teacher v2 Digital Coaching page hands over to be sent: the page holds the recording, the
 * lesson plan and the photos (teacher/coaching/draft.ts) and the send page only sends them. Today's pages pass none.
 */
export type SendDraft = { audio: Audio | null; plan: Plan | null; photos: File[] };
export type SendFlowOptions = {
  adopt?: () => SendDraft | null;
  /** bd-v0toag.31: ask an eligible teacher for her lesson before Record (RecordPage only). */
  pickBeforeRecord?: boolean;
  /** bd-v0toag.31: the live record that goes with the lesson, read at send. */
  liveMoves?: () => LiveMovesRecord | null;
};

/** The plan she picked before Record, for her return to this page while still recording. */
let heldPlan: Plan | null = null;

export function useSendFlow(session: RecordingSession, paths: SendFlowPaths = TODAY_PATHS, options: SendFlowOptions = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [stage, setStage] = useState<Stage>(() => (session.active ? 'recording' : 'starting'));
  const begun = useRef(false);
  const finishingHere = useRef(false);

  const [audio, setAudio] = useState<Audio | null>(null);
  const repairOn = useRecordingRepair() === true; // app_settings.recording_repair; off = every pick as before
  const [fileProblem, setFileProblem] = useState<FileProblem>(null);
  const [plan, setPlan] = useState<Plan | null>(() => (options.pickBeforeRecord && session.active ? heldPlan : null));
  const [planProblem, setPlanProblem] = useState<PlanProblem>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [photosProblem, setPhotosProblem] = useState<PhotosProblem>(null);
  const [progress, setProgress] = useState(0);
  const [failure, setFailure] = useState<SendError | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);

  const toCoaching = useCallback(
    () => navigate(paths.hub, { replace: true, state: paths.hubState ?? { sendSheet: true } }),
    [navigate, paths.hub, paths.hubState],
  );

  const startRecording = async () => {
    // bd-o15qnr.55 (queue #363): a teacher's take says so, so a coach's phone never lists it as one of hers.
    const result = await session.start({ returnTo: paths.record, beat: { kind: 'dc', attemptId: newAttemptId() } });
    setStage(result === 'recording' ? 'recording' : 'micBlocked');
  };

  /**
   * A recording file she picked; false when it is not one (and why, in fileProblem).
   *
   * bd-bsc0ox (queue #200): it is read the moment she picks it and the page keeps those bytes (lib/pickedRead
   * holdFile), as the coach's files are since bd-tymy1n: in the Android app the WebView let go of a picked recording
   * before Send, and Send stopped on reading it. One the phone will not open is refused here, with its reason logged.
   */
  const chooseAudio = async (picked: File | undefined): Promise<boolean> => {
    setFileProblem(null);
    if (!picked) return false;
    // bd-i0u6n2: a video is refused on its own line; a file the phone marks as audio is taken whatever its name.
    const checked = await checkAudioFile(picked);
    if (checked.problem) {
      setFileProblem(checked.problem === 'too_large' ? 'too_large' : checked.problem === 'video' ? 'video' : 'not_audio');
      return false;
    }
    const out = await holdFile(picked);
    if (isFileRefused(out)) {
      tellUnreadablePick('audio', picked, out.errName);
      setFileProblem('wont_open');
      return false;
    }
    const file = out.file;
    // bd-8sr958: look at the boxes, never decode. Empty = refused (choose another); damaged = chips, Send stays on.
    let damaged = false;
    if (repairOn) {
      const looked = await inspectRecording(file);
      if (looked.kind === 'empty' || looked.kind === 'damaged') {
        reportSendFailure({
          stage: 'pick', kind: 'audio', item: 1, items: 1, status: null, reason: looked.kind, sizeBytes: file.size,
          type: String(file.type || '').split(';')[0].trim(), elapsedMs: 0, sentBytes: 0,
          online: typeof navigator === 'undefined' || navigator.onLine !== false, sentAs: 'none', recorder: looked.signature,
        });
      }
      if (looked.kind === 'empty') { setFileProblem('empty'); return false; }
      damaged = looked.kind === 'damaged';
    }
    const seconds = await readAudioDuration(file);
    setAudio({
      blob: file, filename: checked.filename || picked.name, durationMs: seconds != null ? seconds * 1000 : null,
      recordingId: null, source: 'file', size: picked.size, startedAt: null, ...(damaged ? { damaged: true } : {}),
    });
    setStage('check');
    return true;
  };

  const continueUnsent = async ({ meta, blob: raw }: { meta: StoredRecording; blob: Blob }) => {
    const blob = await withDuration(raw, meta.ext, meta.elapsedMs);
    setAudio({
      blob, filename: lessonFilename(meta.ext, new Date(meta.startedAt)), durationMs: meta.elapsedMs || null,
      recordingId: meta.id, source: 'resumed', size: blob.size, startedAt: meta.startedAt,
    });
    setStage('check');
  };

  // Arrival: what she chose on Coaching, once.
  useEffect(() => {
    if (begun.current) return;
    begun.current = true;
    const start = (location.state as { start?: RecordStart['start'] | 'submit' } | null)?.start;
    navigate(location.pathname, { replace: true, state: null });
    // A lesson already recording (Return, Send a lesson, Back) is shown, never a second one.
    if (session.active) { setStage('recording'); return; }
    // bd-fmf24g.76: the teacher v2 page's Submit: send what its page holds, with no class.
    if (start === 'submit') {
      const held = options.adopt?.();
      if (!held || !held.audio) { toCoaching(); return; }
      setAudio(held.audio); setPlan(held.plan); setPhotos(held.photos);
      void sendDraft(held, null);
      return;
    }
    if (start === 'record' && options.pickBeforeRecord) {
      heldPlan = null;
      void liveEligibleNow().then((on) => { if (on) setStage('pick'); else void startRecording(); });
      return;
    }
    if (start === 'record') { void startRecording(); return; }
    if (start === 'file') {
      const file = takeHandedOffRecording();
      if (!file) { toCoaching(); return; }
      void chooseAudio(file).then((ok) => { if (!ok) toCoaching(); });
      return;
    }
    if (start === 'resume') {
      latestUnsent().then((u) => (u ? continueUnsent(u) : toCoaching())).catch(toCoaching);
      return;
    }
    toCoaching();
    // Once, on arrival; the handlers are this render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Pick stage: the lesson she chose (none on Skip), then Record. */
  const startAfterPick = (p?: { pick: LibraryPick; title: string; chips: string[] }) => {
    heldPlan = p ? { kind: 'library', ...p } : null;
    setPlan(heldPlan);
    void startRecording();
  };

  const togglePause = () => { if (session.paused) session.resume(); else session.pause(); };

  const finishRecording = async () => {
    finishingHere.current = true;
    const out = await session.finish();
    finishingHere.current = false;
    if (!out) return;
    setAudio({
      blob: out.blob, filename: lessonFilename(out.type.ext), durationMs: out.durationMs,
      recordingId: out.id, source: 'recorded', size: out.blob.size, startedAt: null,
    });
    setStage('check');
  };

  // Finished somewhere else (Logout's "Stop & log out") while this page showed it: it is on the
  // phone, and Coaching offers to Continue it.
  useEffect(() => {
    if (stage === 'recording' && !session.active && !finishingHere.current) toCoaching();
  }, [stage, session.active, toCoaching]);

  /**
   * A recording made here: delete it and go back to Coaching's sheet, to record again or upload.
   * A file: the page opens the picker (from this tap); she keeps hers unless she picks another.
   */
  const redo = async (openPicker: () => void) => {
    const id = audio?.recordingId;
    if (!id) { openPicker(); return; }
    try { await deleteRecording(id); } catch { /* gone */ }
    setAudio(null);
    toCoaching();
  };

  const choosePlanFile = (file: File | undefined, asPhoto: boolean): boolean => {
    setPlanProblem(null);
    if (!file) return false;
    if (checkFile(file, 'lesson_plan')) { setPlanProblem('not_a_plan'); return false; }
    setPlan({ kind: 'file', file, asPhoto });
    return true;
  };

  const pickPlan = (p: { pick: LibraryPick; title: string; chips: string[] }) => {
    setPlanProblem(null);
    setPlan({ kind: 'library', ...p });
  };

  const addPhotos = (list: FileList | File[] | null) => {
    setPhotosProblem(null);
    const chosen = Array.from(list || []);
    if (!chosen.length) return;
    if (chosen.some((f) => checkFile(f, 'photo'))) { setPhotosProblem('not_a_photo'); return; }
    const all = [...photos, ...chosen];
    if (all.length > MAX_PHOTOS) { setPhotosProblem('too_many'); return; }
    setPhotos(all);
  };

  const removePhoto = (i: number) => { setPhotosProblem(null); setPhotos((p) => p.filter((_, j) => j !== i)); };

  /** The files go, then the analysis. `teacherClass`: a class when the caller has one; the teacher app v2 sends none. */
  const sendDraft = async (d: SendDraft, teacherClass?: TeacherClass | null) => {
    if (!d.audio) return;
    const { audio: sending, plan: sendingPlan, photos: sendingPhotos } = d;
    setFailure(null);
    setProgress(0);
    setStage('sending');
    try {
      const { coachingSessionId } = await sendLesson({
        audio: { blob: sending.blob, filename: sending.filename },
        plan: sendingPlan ? (sendingPlan.kind === 'library' ? { kind: 'library', pick: sendingPlan.pick } : { kind: 'file', file: sendingPlan.file }) : null,
        photos: sendingPhotos,
        teacherClass: teacherClass ?? null,
        liveMoves: options.liveMoves?.() ?? null,
      }, portal, setProgress);
      heldPlan = null;
      if (sending.recordingId) { try { await deleteRecording(sending.recordingId); } catch { /* gone */ } }
      setSessionId(coachingSessionId);
      setStage('sent');
    } catch (err) {
      const e = err instanceof SendError ? err : new SendError('network');
      setFailure(e);
      setStage(e.kind === 'in_progress' ? 'busy' : 'failed');
    }
  };

  /** What this page holds, sent. `teacherClass`: the class she picked (today's v2 check page); today's pages send none. */
  const send = async (teacherClass?: TeacherClass | null) => {
    if (!audio) return;
    await sendDraft({ audio, plan, photos }, teacherClass);
  };

  /** The plan was refused: drop it and go back to choose another. */
  const dropPlan = () => { setPlan(null); setStage('check'); };

  return {
    stage, setStage, audio, fileProblem, plan, planProblem, photos, photosProblem, progress, failure, sessionId,
    startRecording, startAfterPick, chooseAudio, togglePause, finishRecording, redo, choosePlanFile, pickPlan, addPhotos, removePhoto,
    send, dropPlan, toCoaching, clearPlanProblem: () => setPlanProblem(null),
  };
}

export type SendFlow = ReturnType<typeof useSendFlow>;
