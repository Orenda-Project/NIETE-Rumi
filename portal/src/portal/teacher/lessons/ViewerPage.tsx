import { useCallback, useEffect, useState } from 'react';
import { AudioLines, Check, ChevronRight, Download, KeyRound, Printer } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import LessonPlanViewer from '../../components/LessonPlanViewer';
import { useRecordingSession } from '../../lib/recordingSession';
import { lessonPlanFileUrl, useLessonPlanOpener, type LessonPlanView } from '../../lib/lessonPlanOpen';
import { FeatureArt } from '../icons';
import { teacherPath } from '../routes';
import { CHEVRON, FOCUS } from '../ui/styles';
import { ShareActions } from '../ui/ShareActions';
import { ActionStrip, type ActionStripItem } from '../ui/ActionStrip';
import { useOpenTarget, type OpenFlash } from '../ui/useOpenTarget';
import { useKitCopy } from '../ui/useKitCopy';
import { LESSONS } from './copy';
import { useCopy } from '../i18n';
import TeacherPage from '../TeacherPage';
import { LESSONS_VIEWER, dcHref, type DcPrefill } from './paths';
import { attachToDc, PICK_DEPTH, type PickTarget } from '../coaching/libraryPick';
import { ThingToTryStrip } from './ThingToTryStrip';
import { LessonQuizButton } from '../home/LessonQuizButton';
import { useLessonsLeader } from './audience';
import { OwnSections } from './own/OwnSections';
import type { ChangeAt } from './own/change';
import { useViewerSlim } from './viewerFlags';
import { FeedbackBar } from './FeedbackBar';
import { useLpFeedbackBar } from './feedbackApi';

/**
 * bd-fmf24g.3 — a lesson plan, open (v28 canvas LessonViewer): the plan under its title, and above it
 *
 *   Start DC observation  option A, the light action card with the Digital Coaching art → Digital
 *                         Coaching with her grade, subject and THIS plan prefilled (paths.dcHref)
 *   Answer key            grades 1–5, in this same viewer
 *   Thing to try          grades 1–5, v10 coaching test groups C and D only (ThingToTryStrip; nothing for anyone else).
 *                         Its plan step is outlined in the viewer, and the tap that opens it takes her there (bd-v0toag.8)
 *   Quiz this lesson      the Home card's switch on and a quiz home for her: the signed quiz home (home/LessonQuizButton)
 *   ShareActions          the dock: Download PDF (bd-zrdvmi.70: the plan's SAVE link, an attachment, handed out the way her browser
 *                         allows). No Send on WhatsApp, for ICT or GB (bd-ain69z: the operator removed it, 22 Nov).
 *
 * While a lesson records, neither Start DC observation (one is running) nor Open in another app
 * (another app in front silences the microphone, bd-5rz1v.10); the frame's recording bar shows
 * instead. The viewer itself is the portal's one viewer (components/LessonPlanViewer). The page is
 * opened with the plan in its history entry (lib/lessonPlanOpen, `page`), so Back closes it; opened
 * any other way (a reload with no entry) it goes to Lesson Plans.
 *
 * bd-fgj73x.5 — opened from Digital Coaching (she is already in a DC observation), no Start DC observation card:
 *   `pick`    with the eye, from From the library: the dock is Use this lesson plan, which attaches it and steps back
 *             to her DC screen (coaching/libraryPick)
 *   `fromDc`  her attached plan, opened to read: Back is her DC screen
 *
 * bd-4joiqz — read by a LEADER (lessons/audience.ts): the plan, its answer key and Open in another app. None of the
 * teacher's own — no Start DC observation (her coaching), no Thing to try (her coaching test group), no Quiz this
 * lesson (her quiz home).
 *
 * Option A, the slim plan screen (portal_lp_viewer_slim → features.lpViewerSlim; off = all of the above, unchanged):
 *   one ActionStrip row over the plan   Observe (Start DC observation) · Answer key · Download (useOpenTarget, the
 *                                       logic of Open in another app). Observe: hers, not in pick / fromDc, not while a
 *                                       lesson records. Download: not while a lesson records. A leader: Answer key and
 *                                       Download.
 *   the plan, most of the screen
 *   end of the plan                     (the survey bar's place), then Quiz this lesson. No Send on WhatsApp.
 *   no dock                             except pick's Use this lesson plan.
 *
 * The survey bar (FeedbackBar, switch portal_lp_feedback_bar): after the last page of HER plan (grades 1-12) once it has
 * loaded, in both layouts; never for a leader, in `pick` / `fromDc`, on her own made plan (it has its own rating) or on
 * the answer key.
 */

type ViewerState = { lessonPlan?: LessonPlanView; dc?: DcPrefill; pick?: PickTarget; fromDc?: boolean; own?: ChangeAt; shelf?: boolean } | null;

export function ViewerPage() {
  const C = useCopy(LESSONS);
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const openPlan = useLessonPlanOpener();
  const recording = !!useRecordingSession()?.active;
  const slim = useViewerSlim();
  const kit = useKitCopy();
  const feedbackOn = useLpFeedbackBar();
  // The plan whose pages have loaded: the survey bar waits for it.
  const [readyKey, setReadyKey] = useState('');
  const state = location.state as ViewerState;
  const view = state?.lessonPlan ?? null;
  const dc = state?.dc ?? null;
  const pick = state?.pick ?? null;
  const inDc = !!pick || !!state?.fromDc;
  const leader = useLessonsLeader();
  // Hers only: Start DC observation and Quiz this lesson (also not while a lesson records, or inside a DC observation).
  const teacherActions = !recording && !inDc && !leader;
  // The strip's plan step and her taps on it, for the plan they were read for only: another plan opened from here
  // (the answer key) gets no highlight.
  const [step, setStep] = useState<{ key: string; index: number | null; jump: number }>({ key: '', index: null, jump: 0 });

  const close = useCallback(() => {
    if (location.key !== 'default') navigate(-1);
    else navigate(teacherPath('lessons'), { replace: true });
  }, [location.key, navigate]);

  // A plan opens at its top, wherever the page before was scrolled to.
  const key = view ? JSON.stringify(view.source) : '';
  // Download on the slim row: Open in another app's logic (not while a lesson records).
  // bd-zrdvmi.70 — both layouts ask for the SAVE link: the phone keeps the PDF, so it opens with no internet.
  const download = useOpenTarget(view && !recording ? { fileUrl: () => lessonPlanFileUrl(view.source, { download: true }) } : undefined);
  // bd-m8zwt1.23.2 — Print (grades 1-5): the plan's A4 copy, opened like Download. The plan shown here is cut for a phone,
  // a narrow column on paper. Not while a lesson records (another app in front silences the microphone).
  const print = useOpenTarget(view && !recording && view.source.lane === 'k5'
    ? { fileUrl: () => lessonPlanFileUrl(view.source, { paper: true }) } : undefined);
  useEffect(() => {
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [key]);

  if (!view) return <Navigate to={teacherPath('lessons')} replace />;

  const source = view.source;
  // A grades 1-5 plan (not its answer key): the strip's thing to try is read for it.
  const k5Plan = source.lane === 'k5' && source.assetKind === 'lesson' ? source : null;
  // bd-83qvad.1 — Answer key only where the list said the plan has one (233 of 3,289 do): every other tap was "not ready".
  const answerKey = k5Plan && k5Plan.answerKey === true
    ? { lane: 'k5' as const, lessonId: k5Plan.lessonId, assetKind: 'answer_key' as const }
    : null;

  const act = cn('flex min-h-[56px] items-center gap-2 rounded-2xl border border-[#e5e7eb] bg-white px-4 text-[15px] font-semibold text-[#33374a]', FOCUS);
  const openAnswerKey = () => {
    if (answerKey) void openPlan(answerKey, view.title, { crumb: C.crumb(view.crumb, C.answerKey), page: LESSONS_VIEWER, state: { dc } });
  };
  const usePlanDock = pick ? (
    <button
      type="button"
      onClick={() => attachToDc(navigate, pick, PICK_DEPTH.viewer, location.key !== 'default')}
      className={cn('flex h-14 w-full items-center justify-center gap-2 rounded-2xl border-[1.5px] border-[#33374a] bg-[#33374a] text-[16px] font-semibold text-white', FOCUS)}
    >
      <Check className="h-5 w-5" aria-hidden="true" />
      {C.usePlan}
    </button>
  ) : null;
  const ownSections = teacherActions && state?.own ? <OwnSections at={state.own} /> : null;
  const thingToTry = k5Plan && !leader ? (
    <ThingToTryStrip
      lessonId={k5Plan.lessonId}
      onStep={(index) => setStep({ key, index, jump: 0 })}
      onShowStep={() => setStep((s) => ({ ...s, jump: s.jump + 1 }))}
    />
  ) : null;
  const plan = (
    <LessonPlanViewer
      key={key}
      view={view}
      recording={recording}
      highlight={step.key === key && step.index ? { step: step.index, jump: step.jump } : undefined}
      chrome="none"
      onReady={() => setReadyKey(key)}
      onClose={close}
      onNotReady={() => {
        toast({ title: C.notReady });
        close();
      }}
    />
  );

  // bd-96f69c.16 — every 6-12 lane plan (grades 6-12, and a GB grades 1-5 plan, bd-m8zwt1.16) is asked by its render id.
  const barPlan = source.lane === 'k5' ? { kind: 'k5' as const, ref: source.lessonId }
    : source.lane === 'g612' && source.renderId ? { kind: 'g612' as const, ref: source.renderId }
      : null;
  const feedbackBar = feedbackOn && readyKey === key && barPlan && (source.lane !== 'k5' || source.assetKind === 'lesson') && !leader && !inDc && !state?.own && !state?.shelf
    ? <FeedbackBar plan={barPlan} />
    : null;

  if (slim) {
    const flashWord: Record<Exclude<OpenFlash, null>, string> = {
      opening: kit.share.opening, copied: kit.share.pasteIt, failed: kit.share.couldntOpen,
    };
    const strip: ActionStripItem[] = [];
    if (teacherActions) strip.push({ key: 'observe', icon: AudioLines, label: C.observe, spoken: C.startDc, to: dcHref(teacherPath('coaching'), dc) });
    if (answerKey) strip.push({ key: 'key', icon: KeyRound, label: C.answerKey, onPress: openAnswerKey });
    if (download.show) {
      strip.push({ key: 'download', icon: Download, label: C.download, onPress: () => { void download.press(); }, state: download.flash ? flashWord[download.flash] : null });
    }
    if (print.show) {
      strip.push({ key: 'print', icon: Printer, label: C.print, onPress: () => { void print.press(); }, state: print.flash ? flashWord[print.flash] : null });
    }
    return (
      <TeacherPage crumb={view.crumb} title={view.title} onBack={close} dock={usePlanDock ?? undefined}>
        <ActionStrip items={strip} />
        {ownSections}
        {thingToTry}
        {plan}
        {/* End of the plan, in this order: the survey bar (when on), Quiz this lesson. No Send on WhatsApp (bd-ain69z). */}
        {feedbackBar}
        {teacherActions ? <LessonQuizButton className={act} /> : null}
      </TeacherPage>
    );
  }

  return (
    <TeacherPage
      crumb={view.crumb}
      title={view.title}
      onBack={close}
      dock={usePlanDock ?? (
        // bd-ain69z — no Send on WhatsApp, grey or green (removed for ICT and GB, 22 Nov).
        // bd-zrdvmi.70 — the one button is Download PDF: the save link, handed out the way her browser allows.
        <ShareActions
          // While a lesson records, another app in front would silence the microphone (bd-5rz1v.10): no Download then.
          open={recording ? undefined : { fileUrl: () => lessonPlanFileUrl(source, { download: true }) }}
          copy={{ open: C.downloadPdf }}
        />
      )}
    >
      {teacherActions ? (
        <Link
          to={dcHref(teacherPath('coaching'), dc)}
          className={cn('flex min-h-[68px] items-center gap-3 rounded-2xl border border-[#e5e7eb] bg-[#f9fafb] px-3.5 text-[16px] font-semibold text-[#1d2025]', FOCUS)}
        >
          <FeatureArt feature="coaching" size={40} />
          <span className="flex-1">{C.startDc}</span>
          <ChevronRight className={cn('h-[22px] w-[22px]', CHEVRON)} strokeWidth={2.4} aria-hidden="true" />
        </Link>
      ) : null}
      {/* /.19 — her own plan, opened from its waiting screen: section cards (spec item 7), each with Change. */}
      {ownSections}
      {thingToTry}
      <div className="flex flex-wrap gap-2">
        {answerKey ? (
          <button
            type="button"
            className={act}
            onClick={openAnswerKey}
          >
            <KeyRound className="h-5 w-5" aria-hidden="true" />
            {C.answerKey}
          </button>
        ) : null}
        {print.show ? (
          <button type="button" className={act} data-testid="lp-print" onClick={() => { void print.press(); }}>
            <Printer className="h-5 w-5" aria-hidden="true" />
            {C.print}
          </button>
        ) : null}
        {teacherActions ? <LessonQuizButton className={act} /> : null}
      </div>
      {plan}
      {feedbackBar}
    </TeacherPage>
  );
}
