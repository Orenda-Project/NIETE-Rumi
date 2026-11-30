import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Download, FileText, FileX2, KeyRound, Loader2, Pencil, Plus, RotateCcw, ClipboardCheck } from 'lucide-react';
import { browserEnv } from '@/lib/runtime';
import LessonPlanViewer from '../../components/LessonPlanViewer';
import { lessonPlanFileUrl, sourceKey, type LessonPlanSource } from '../../lib/lessonPlanOpen';
import { useRecordingSession } from '../../lib/recordingSession';
import { ShareActions } from '../ui/ShareActions';
import { shareToWhatsApp, useShareAvailable } from '../share/api';
import { findPaper } from './paperCache';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { portal } from '../../services/api';
import { downloadArtifact, type DownloadResult } from '../../newui/assessment/assessmentApi';
import { dataOf, useLoad } from '../../newui/lessons/shared';
import TeacherPage from '../TeacherPage';
import { HistoryRow } from '../ui';
import { CARD, FOCUS, GRID } from '../ui/styles';
import { ASSESSMENT } from './copy';
import { useCopy, useLang } from '../i18n';
import { isolateRuns } from '../ui/bidi';
import { catalogueOnce, patternFor, subjectName, useAssessmentSwitches } from './api';
import { failureLabel } from './failure';
import { fromSpec, isBoardId, questionsOf, type AnySpec } from './model';
import { openArtifact } from './openArtifact';
import { ASSESSMENT_V2_BASE, editPath, newPaperPath, paperPath, requestPath } from './paths';
import { resetPicks, setPicks } from './store';
import { useJobs } from './useJobs';
import { Chip, ListCard, LoadState, OUTLINE, PRIMARY } from './ui';
import { LeaveNote } from '../ui';
import { NOTICES } from '../notices/copy';

/**
 * bd-fmf24g.6 — one paper she asked for (v28 canvas AssessWriting / AssessFailed / AssessReady):
 *
 *   writing  a ring, ~1 min, "You can leave. We'll tell you here." (the shell follows the job; the strip shows it),
 *            My papers / Make another
 *   failed   the bot's reason (its error code, as a label), Try again (the same request again),
 *            Change choices (back to Check and make with her choices), Dismiss
 *   ready    bd-7tgiyc (canvas "New paper · new flow", NReady): the paper itself in the portal's PDF viewer (the
 *            lesson plan one), Edit (editing on) and Answer key above it (the key in the same viewer), Send on
 *            WhatsApp + Download PDF docked. No Make another and no Word (operator, 2026-10-20).
 *
 * The job comes from today's tracking (usePaperJobs). If it is not there (another tab, or it was
 * delivered already), GET /assessment/status says where the request got to.
 */

/** The card's count line: none when the count is not known (a board-pattern job before its pattern is read). */
const countLine = (n: number | null, say: (n: number) => string) => (n != null ? say(n) : undefined);

type Seen = { status: 'writing' | 'ready' | 'failed' | 'missing'; paperId?: string | null; errorCode?: string | null; pattern?: string | null; startedAt?: number | null };

/** When the request was asked for (the status answer's created_at, a board-pattern request only), as ms; null when absent or unreadable. */
const askedAt = (iso?: string | null): number | null => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? t : null;
};

function useDirectStatus(requestId: string, ask: boolean): Seen | null {
  const [seen, setSeen] = useState<Seen | null>(null);
  useEffect(() => {
    if (!ask) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let settled = false;
    const poll = async () => {
      if (timer) { clearTimeout(timer); timer = null; }
      try {
        const res = await portal.getAssessmentStatus(requestId);
        if (!live) return;
        // R5-16: the status read says whether the request is a board-pattern one (absent on an older server).
        const pattern = res.pattern ?? null;
        if (res.status === 'ready' && res.paperId) { settled = true; setSeen({ status: 'ready', paperId: res.paperId, pattern }); return; }
        if (res.status === 'failed') { settled = true; setSeen({ status: 'failed', errorCode: res.errorCode, pattern }); return; }
        if (res.status === 'not_found') { settled = true; setSeen({ status: 'missing' }); return; }
        // FB20: a reopened page counts from when the request was asked for, not from when this tab opened.
        setSeen({ status: 'writing', pattern, startedAt: askedAt(res.created_at) });
      } catch {
        if (!live) return;
      }
      timer = setTimeout(poll, 4000);
    };
    // SPEC §8.2: a page brought back to the front (WhatsApp reopened, the phone woken) asks at once, not at the next tick.
    const onVisible = () => { if (live && !settled && document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', onVisible);
    poll();
    return () => { live = false; if (timer) clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [requestId, ask]);
  return seen;
}

export function RequestPage() {
  const C = useCopy(ASSESSMENT);
  const N = useCopy(NOTICES);
  const { requestId = '' } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const switches = useAssessmentSwitches();
  const [cat] = useLoad(catalogueOnce, 'assessment:catalogue');
  const catalogue = dataOf(cat);
  const { jobs, retry, dismiss, retrying } = useJobs();
  const job = jobs.find((j) => j.requestId === requestId) ?? null;
  const direct = useDirectStatus(requestId, !job);
  const seen: Seen | null = job
    ? { status: job.status, paperId: job.paperId, errorCode: job.errorCode }
    : direct;

  const spec = (job?.spec ?? null) as AnySpec | null;
  const name = spec ? subjectName(catalogue, spec.grade, spec.subject) : '';
  // A board-pattern paper (the request carried `pattern`, or the paper says so): ~3 min, two named files, no editor.
  const readyId = seen?.status === 'ready' ? seen.paperId ?? null : null;
  // Read the paper's row only when the request might be a board-pattern one (a plain job's ready screen is today's).
  const askRow = !!readyId && (!spec || !!spec.pattern);
  const [paperRow] = useLoad(askRow ? () => findPaper(readyId as string) : null, `paper:${askRow ? readyId : ''}`);
  const row = dataOf(paperRow) ?? null;
  const patternId = spec?.pattern || row?.pattern || direct?.pattern;
  const fde = !!patternId;
  const patternChip = isBoardId(patternId) ? C.fbiseChip : C.fdeChip;
  // DESIGN §2.8: a board-pattern paper's Ready also names what the teacher adds by hand and the paper page it goes on
  // (the paper view carries it; a plain paper's Ready reads nothing new).
  const lang = useLang();
  // A board-pattern request is sent with questionCount 0 (the pattern fixes it): the card counts the pattern's questions.
  const [offer] = useLoad(spec?.pattern ? () => patternFor(spec.grade, spec.subject) : null, `pattern:${spec?.pattern ? `${spec.grade}:${spec.subject}` : ''}`);
  const patternTotal = dataOf(offer)?.generateTotal ?? null;
  const viewId = fde && readyId ? readyId : null;
  const [viewRead] = useLoad(viewId ? () => portal.getAssessmentPaperView(viewId) : null, `paperview:${viewId ?? ''}`);
  const youAdd = dataOf(viewRead)?.paper?.youAdd ?? null;
  const canSend = useShareAvailable('paper');
  const recording = !!useRecordingSession()?.active;
  // Paper ready: the viewer shows the paper, or its answer key in its place.
  const [showKey, setShowKey] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!fde || seen?.status !== 'writing') return undefined;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [fde, seen?.status]);
  const card = spec && (
    <ListCard label={C.newPaper}>
      <HistoryRow
        subject={name}
        grade={spec.grade}
        title={job?.label ?? ''}
        extra={countLine(questionsOf(spec, patternTotal || null), C.questionsCount)}
        action="none"
      />
    </ListCard>
  );

  const open = async (artifact: 'paper' | 'answer_key') => {
    if (!seen?.paperId) return;
    // A board-pattern paper's rows hand their own file off inside WhatsApp's browser (R5-18); a plain paper downloads as today.
    const r: DownloadResult = await (fde ? openArtifact : downloadArtifact)(seen.paperId, artifact);
    if (r === 'unavailable') toast({ title: artifact === 'answer_key' ? C.noKey : C.notAvailable });
    if (r === 'failed') toast({ title: C.couldNotOpen, variant: 'destructive' });
  };
  const another = () => {
    resetPicks(catalogue?.defaultQuestions);
    // Make another board-pattern paper: the FDE door again (Class, then Check).
    if (fde) setPicks({ grade: spec?.grade ?? row?.grade ?? null, patternIntent: spec?.pattern ?? row?.pattern ?? 'fde', coverBy: 'fde', style: 'fde', pattern: null });
    navigate(newPaperPath('class'));
  };
  // This tab's own job counts from when it started it; a reopened page (no job here) from the request's created_at.
  const startedAt = job ? job.startedAt : direct?.startedAt ?? null;
  const minutes = startedAt != null ? Math.max(1, Math.floor((now - startedAt) / 60_000)) : 0;
  // A reopened board-pattern wait says how long ago it was started instead of "~3 min" (FB20).
  const reopenedAt = !job && startedAt != null;

  let title: string = C.writingTitle;
  let body = <LoadState status="loading" onRetry={() => {}} />;
  let dock: JSX.Element | undefined;

  if (seen?.status === 'writing') {
    body = (
      <div className="flex flex-col items-center gap-5 pt-4">
        <div className="relative flex h-[200px] w-[200px] items-center justify-center" role="status" aria-label={C.writing}>
          <span className="absolute inset-0 rounded-full border-[12px] border-[#e3eefc]" />
          <span className="absolute inset-0 rounded-full border-[12px] border-transparent border-e-[#1d6fd8] border-t-[#1d6fd8] motion-safe:animate-spin" />
          <span className="flex h-24 w-24 items-center justify-center rounded-3xl bg-white shadow-[0_1px_3px_rgba(16,24,40,0.1)]">
            <FileText className="h-11 w-11 text-[#1d6fd8]" aria-hidden="true" />
          </span>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {fde
            ? (job?.slow
              ? <><Chip tone="warn">{C.slow}</Chip><Chip tone="warn">{C.elapsed(minutes)}</Chip></>
              : <><Chip tone="warn">{reopenedAt ? C.elapsed(minutes) : C.aboutThreeMin}</Chip><Chip>{patternChip}</Chip></>)
            : <Chip tone="warn">{job?.slow ? C.slow : C.aboutAMinute}</Chip>}
        </div>
        {/* bd-fmf24g.15 — replaces the "Safe to leave" chip: the app tells her here when it is ready. */}
        {fde && job?.slow ? <p className="px-2 text-center text-[16px] font-semibold">{C.longerBody}</p> : <LeaveNote text={N.leave} />}
        {fde && (
          <div className="flex flex-col items-center gap-1 px-2 text-center text-[15px] text-[#4b5563]">
            {!job?.slow && <p>{C.waitHub}</p>}
            <p>{C.waitPoll}</p>
          </div>
        )}
        <div className="w-full">{card}</div>
      </div>
    );
    dock = fde
      ? <Link to={ASSESSMENT_V2_BASE} className={cn(OUTLINE, FOCUS)}>{C.myPapers}</Link>
      : (
        <div className="flex w-full flex-col gap-2.5">
          <Link to={ASSESSMENT_V2_BASE} className={cn(OUTLINE, FOCUS)}>{C.myPapers}</Link>
          <button type="button" onClick={another} className={cn(OUTLINE, FOCUS)}>{C.makeAnother}</button>
        </div>
      );
  } else if (seen?.status === 'failed') {
    title = C.notMadeTitle;
    const busy = retrying.has(requestId);
    // Busy: the same choices will work in a minute, so no Change choices (bd-nr8mrm.10).
    const hint = (seen.errorCode && C.failureHints[seen.errorCode]) || '';
    body = (
      <div className="flex flex-col items-center gap-4 pt-4">
        <span className="flex h-[120px] w-[120px] items-center justify-center rounded-full bg-[#fee4e2] text-[#c8331f]">
          <FileX2 className="h-[52px] w-[52px]" aria-hidden="true" />
        </span>
        <div role="alert" className={cn('flex w-full items-center gap-3 p-4', CARD)}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fee4e2] text-[#c8331f]">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="flex flex-1 flex-col">
            <span className="text-[17px] font-semibold">{failureLabel(seen.errorCode, C)}</span>
            {hint && <span className="text-[15px] text-[#4b5563]">{hint}</span>}
          </span>
          {fde && <Chip>{patternChip}</Chip>}
        </div>
        <div className="w-full">{card}</div>
      </div>
    );
    dock = (
      <div className="flex w-full flex-col gap-2.5">
        <button
          type="button"
          disabled={!job || busy}
          onClick={async () => {
            const res = await retry(requestId);
            if (res && 'job' in res) navigate(requestPath(res.job.requestId), { replace: true });
            else if (res && 'error' in res) toast({ title: C.couldNotStart, description: res.error, variant: 'destructive' });
          }}
          className={cn(job && !busy ? PRIMARY : OUTLINE, FOCUS)}
        >
          {busy ? <Loader2 className="h-5 w-5 motion-safe:animate-spin" aria-hidden="true" /> : <RotateCcw className="h-5 w-5" aria-hidden="true" />}
          {C.tryAgain}
        </button>
        {spec && !hint && (
          <button
            type="button"
            onClick={() => { setPicks(fromSpec(spec, name || null)); navigate(newPaperPath('check')); }}
            className={cn(OUTLINE, FOCUS)}
          >
            {C.changeChoices}
          </button>
        )}
        <button type="button" onClick={() => { dismiss(requestId); navigate(ASSESSMENT_V2_BASE, { replace: true }); }} className={cn(OUTLINE, FOCUS)}>
          {C.dismiss}
        </button>
      </div>
    );
  } else if (seen?.status === 'ready' && seen.paperId && fde) {
    title = C.readyTitle;
    const paperId = seen.paperId;
    const pages = row?.pages ?? null;
    const fileRow = (testId: string, artifact: 'paper' | 'answer_key', icon: JSX.Element, label: string, n: number | null | undefined, who: string, first?: boolean) => (
      <button type="button" data-testid={testId} onClick={() => open(artifact)}
        className={cn('flex min-h-[68px] w-full items-center gap-3.5 px-3 text-start', !first && 'border-t border-[#f0f1f3]', FOCUS)}>
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#f3f4f6] text-[#33374a]">{icon}</span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[16px] font-semibold">{label}</span>
          <span className="text-[13px] text-[#6b7280]">{C.join(n ? C.pagesCount(n) : null, who)}</span>
        </span>
        <Download className="h-5 w-5 shrink-0 text-[#33374a]" aria-hidden="true" />
      </button>
    );
    const inWhatsApp = ['android-iab', 'ios-iab'].includes(browserEnv());
    // The two files first: they are what the teacher came for, and the kit's dock (two 64px buttons + Copy link inside
    // WhatsApp's browser) leaves little room above it on a 360×740 phone.
    body = (
      <div className="flex flex-col gap-3 pt-1">
        <div className="flex flex-wrap justify-center gap-2">
          <Chip tone="done">{C.ready}</Chip>
          {row?.question_count != null && <Chip>{C.questionsCount(row.question_count)}</Chip>}
          <Chip>{patternChip}</Chip>
        </div>
        <ListCard label={C.readyTitle}>
          {fileRow('fde-ready-paper', 'paper', <FileText className="h-5 w-5" aria-hidden="true" />, C.questionPaper, pages?.paper, C.forClass, true)}
          {fileRow('fde-ready-scheme', 'answer_key', <ClipboardCheck className="h-5 w-5" aria-hidden="true" />, C.markingScheme, pages?.scheme, C.forTeacher)}
          {youAdd && (
            // The Check screen's amber line, now with the page: "You add · the map of Pakistan · p. 2".
            <div data-testid="fde-ready-youadd" className="flex min-h-[52px] items-center border-t border-[#f0f1f3] bg-[#fffbeb] px-3.5 py-2 text-[15px] font-semibold leading-snug text-[#b45309]">
              {C.join(C.youAdd, lang === 'ur' ? isolateRuns(youAdd.ur || youAdd.en) : youAdd.en, youAdd.page != null ? C.onPage(youAdd.page) : null)}
            </div>
          )}
        </ListCard>
        {inWhatsApp && <p data-testid="fde-if-no-download" className="px-2 text-center text-[14px] text-[#4b5563]">{C.ifNoDownload}</p>}
        <div className={cn(GRID, 'grid-cols-2 gap-2.5')}>
          <Link to={paperPath(paperId)} className={cn('flex min-h-[64px] items-center justify-center gap-2 p-2 text-[15px] font-semibold', CARD, FOCUS)}>
            <FileText className="h-5 w-5" aria-hidden="true" />
            {C.open}
          </Link>
          <button type="button" onClick={another} className={cn('flex min-h-[64px] items-center justify-center gap-2 p-2 text-[15px] font-semibold', CARD, FOCUS)}>
            <Plus className="h-5 w-5" aria-hidden="true" />
            {C.makeAnother}
          </button>
        </div>
      </div>
    );
    // The kit's ShareActions, exactly as the paper page has it: Send on WhatsApp (locked until a template exists), and
    // Open in another app = the question paper's PDF through the hand-off page.
    dock = (
      <ShareActions
        available={canSend}
        onSend={() => shareToWhatsApp('paper', paperId)}
        open={{ fileUrl: async () => (await portal.getAssessmentDownload(paperId, 'paper'))?.url ?? null }}
      />
    );
  } else if (seen?.status === 'ready' && seen.paperId) {
    title = C.readyTitle;
    const paperId = seen.paperId;
    const source: LessonPlanSource = { lane: 'paper', paperId, artifact: showKey ? 'answer_key' : 'paper' };
    const act = cn('flex min-h-[56px] items-center gap-2 rounded-2xl border px-4 text-[15px] font-semibold', FOCUS);
    body = (
      <div className="flex flex-col gap-2.5 pt-1">
        <div className="flex flex-wrap gap-2">
          <Chip tone="done">{C.ready}</Chip>
          {spec && <Chip>{C.questionsCount(spec.questionCount)}</Chip>}
          {spec?.totalMarks ? <Chip>{C.marksCount(spec.totalMarks)}</Chip> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {switches?.editing && (
            <Link to={editPath(paperId)} className={cn(act, 'border-[#e5e7eb] bg-white text-[#33374a]')}>
              <Pencil className="h-5 w-5" aria-hidden="true" />
              {C.edit}
            </Link>
          )}
          <button
            type="button"
            aria-pressed={showKey}
            onClick={() => setShowKey((k) => !k)}
            className={cn(act, showKey ? 'border-[#33374a] bg-[#33374a] text-white' : 'border-[#e5e7eb] bg-white text-[#33374a]')}
          >
            <KeyRound className="h-5 w-5" aria-hidden="true" />
            {showKey ? C.backToPaper : C.answerKey}
          </button>
        </div>
        <LessonPlanViewer
          key={sourceKey(source)}
          view={{ source, title: job?.label || C.thePaper }}
          chrome="none"
          recording={recording}
          onClose={() => navigate(ASSESSMENT_V2_BASE)}
          onNotReady={() => {
            // A paper made before answer keys were kept has none: say so and show the paper again.
            if (showKey) { toast({ title: C.noKey }); setShowKey(false); } else toast({ title: C.notAvailable });
          }}
        />
      </div>
    );
    // The kit's ShareActions: Send on WhatsApp (locked until a template exists), and its Open as Download PDF (what is on
    // screen, the paper or its key). While a lesson records, nothing that puts another app in front (bd-5rz1v.10).
    dock = (
      <ShareActions
        available={canSend}
        onSend={() => shareToWhatsApp('paper', paperId)}
        open={recording ? undefined : { fileUrl: () => lessonPlanFileUrl(source) }}
        copy={{ open: C.downloadPdf }}
      />
    );
  } else if (seen?.status === 'missing') {
    title = C.notFoundTitle;
    body = <LoadState status="ok" empty emptyLabel={C.notFoundTitle} onRetry={() => {}} />;
  }

  return (
    <TeacherPage crumb={C.title} title={title} backTo={ASSESSMENT_V2_BASE} dock={dock} testId="assessment-request">
      {body}
    </TeacherPage>
  );
}
