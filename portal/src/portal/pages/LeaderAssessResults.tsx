import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronDown, ChevronLeft, RefreshCw } from 'lucide-react';
import PortalLayout from '../components/PortalLayout';
import { childTestSa } from '../services/api';
import { COPY, urDigits, type Lang } from '../lib/assess/copy';
import { fmtFloor, tapFloors } from '../lib/assess/guessFloor';
import { specOf, tapOf } from '../lib/assess/cohortStats';
import { isWordsTask } from '../lib/assess/cwpm';
import { useUrFit } from '../lib/assess/urFit';
import type { SaResults, SaSubjectLevel, SaTaskResult } from '../types/childTestSa';

/**
 * One Learning assessment session's results (/portal/leader/assess/results/:sessionId), read only.
 *
 * The server answers for the coach's own session only, behind the sa_results_view switch (404 when off or not
 * theirs — the page then says "not available"). Per task: how the child answered, attempted / correct, options per
 * tile and the chance-corrected score, correct per minute on 60-second tasks, how it ended; a spoken task says its
 * recording is kept and scored later, or shows the score once scored. A short "How scoring works" panel explains
 * the SA scale (design/SCORING.md is the long text). Never a child's name; the URL carries the session id only.
 * One card per task, so 360 px never scrolls sideways.
 */

const LANG_KEY = 'niete-assess-lang';
/** Urdu: the app's Nastaliq stack and line height (same as LeaderAssess). */
const URDU_ROOT = '[font-family:var(--font-urdu)] [word-spacing:0.15em] [&_*]:leading-[2] [&_.text-xs]:text-sm';
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const LRI = '⁦';
const PDI = '⁩';

function readLang(): Lang {
  try { return window.localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'ur'; } catch { return 'ur'; }
}

/** A number as the language writes it: Urdu digits, isolated so it keeps its order in right-to-left text. */
function numIn(lang: Lang, n: number | string): string {
  return lang === 'ur' ? `${LRI}${urDigits(n)}${PDI}` : String(n);
}

/** "2026-10-21 10:00" in Pakistan time. */
function whenIn(lang: Lang, iso: string | null): string | null {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return null;
  const s = new Date(t + PKT_OFFSET_MS).toISOString();
  return numIn(lang, `${s.slice(0, 10)} ${s.slice(11, 16)}`);
}

type Load = { kind: 'loading' } | { kind: 'off' } | { kind: 'failed' } | { kind: 'ok'; data: SaResults };

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="shrink-0 text-sm text-slate-600">{label}</dt>
      <dd className="min-w-0 text-end font-medium text-slate-900 [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

export default function LeaderAssessResults() {
  useUrFit();
  const { sessionId = '' } = useParams();
  const [lang, setLang] = useState<Lang>(readLang);
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [howOpen, setHowOpen] = useState(false);
  // sa_cwpm (round 7b item 14): a words task's per-minute number reads CWPM; off until the switches say so
  const [cwpm, setCwpm] = useState(false);
  const copy = COPY[lang];
  const r = copy.results;

  const fetchResults = useCallback(() => {
    let live = true;
    setLoad({ kind: 'loading' });
    childTestSa.getResults(sessionId)
      .then((data) => { if (live) setLoad({ kind: 'ok', data }); })
      .catch((err: unknown) => {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (live) setLoad({ kind: status === 404 || status === 403 ? 'off' : 'failed' });
      });
    return () => { live = false; };
  }, [sessionId]);

  useEffect(() => fetchResults(), [fetchResults]);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => childTestSa.getSwitches())
      .then((s) => { if (live) setCwpm(!!s && s.cwpm === true); })
      .catch(() => { /* fail closed: the labels as before */ });
    return () => { live = false; };
  }, []);

  const switchLang = () => {
    const next: Lang = lang === 'ur' ? 'en' : 'ur';
    setLang(next);
    try { window.localStorage.setItem(LANG_KEY, next); } catch { /* per-device convenience only */ }
  };

  const n = (v: number | null) => (v === null || v === undefined ? copy.none : numIn(lang, v));
  // a scorer's key reads as its catalog word; a key the catalog does not know yet shows "Score" alone, never the key
  const scoreLabel = (k: string, taskId?: string) => {
    if (cwpm && k === 'per_minute' && isWordsTask(taskId)) return `${r.score} · ${r.cwpmKey}`;
    const word = (r.scoreKeys as Record<string, string>)[k];
    return word ? `${r.score} · ${word}` : r.score;
  };

  const header = (
    <div className="flex items-center justify-between gap-2 mb-4">
      <Link to="/portal/leader/assess" className="flex min-h-[48px] items-center gap-1 text-slate-700">
        <ChevronLeft className="h-5 w-5 rtl:rotate-180" aria-hidden /> {copy.back}
      </Link>
      <h1 className="min-w-0 flex-1 text-center text-lg font-bold text-slate-900">{r.title}</h1>
      <button type="button" onClick={switchLang} className="min-h-[48px] rounded-full border border-slate-300 px-3 text-sm">{copy.lang}</button>
    </div>
  );

  const taskCard = (t: SaTaskResult) => {
    const mode = t.mode ? r.modes[t.mode] : copy.none;
    const spoken = t.mode === 'record' || t.mode === 'oral';
    const scored = t.recording === 'scored' && !!t.score && Object.values(t.score).some((v) => typeof v === 'number');
    const stop = t.stopReason ? (r.stops as Record<string, string>)[t.stopReason] || t.stopReason : null;
    // a task the child never did (sandbox Jump, level 2 skipped, no microphone) has no counts: say how it ended only
    const skipped = !!t.stopReason && (t.stopReason.startsWith('skipped_') || t.stopReason === 'mic_unavailable') && !t.attempted;
    // round 28: a tapped task heard too little is not rated (no score, never a low one); an extended timed task's first N
    const unrated = t.mode === 'tap' && t.unrated === true;
    const firstN = t.firstN && typeof t.firstN.correct === 'number' && typeof t.firstN.of === 'number' ? t.firstN : null;
    // round 28: the voice check's kind renders its own line, and then the one footnote (never on today's rows)
    const voiceKind = spoken && scored && t.secondVoiceKind && r.voiceKinds[t.secondVoiceKind] ? r.voiceKinds[t.secondVoiceKind] : null;
    // round 28 (SPEC F): a rated tapped picker / MCQ says how many children reach its rung by guessing alone (text only)
    // on the items this child actually had (presented / 6 − lost): the same tapOf the share divides by
    const tapSpec = t.mode === 'tap' ? specOf(t.taskId) : undefined;
    // a tapped task the reading floor withheld (taps kept, none credited) keeps its counts but has no guessing line:
    // the 0 is the floor's, not the child's guesses. Gated on the stop reason, which is what the server marks it with
    // (comprehension_not_counted; an older server still names a tapped one comprehension_not_asked).
    const gated = t.stopReason === 'comprehension_not_counted' || t.stopReason === 'comprehension_not_asked';
    const floors = t.mode === 'tap' && !unrated && !skipped && !gated ? tapFloors(t.taskId, t.optionsN, tapSpec ? tapOf(t, tapSpec) : null) : null;
    // round 29 (sa_r29_story_read_on): the story's questions two ways, only when the server sent both scores
    const egra = t.egra && typeof t.egra.correct === 'number' && typeof t.egra.of === 'number' && t.egra.all
      && typeof t.egra.all.correct === 'number' && typeof t.egra.all.of === 'number' ? t.egra : null;
    return (
      <li key={t.taskId} data-testid={`result-task-${t.taskId}`} className="rounded-2xl border border-slate-200 bg-white p-4">
        {t.title?.[lang] ? (
          <>
            <h2 className="font-semibold text-slate-900">{t.title[lang]}</h2>
            <p data-testid="result-task-id" dir="ltr" className="mb-1 text-start text-xs text-slate-500"><bdi>{t.taskId}</bdi></p>
          </>
        ) : <h2 className="mb-1 font-semibold text-slate-900"><bdi>{t.taskId}</bdi></h2>}
        <dl className="divide-y divide-slate-100">
          <Row label={r.mode} value={mode} />
          {skipped ? null : <>
          {!spoken && <Row label={r.attempted} value={n(t.attempted)} />}
          {!spoken && !unrated && <Row label={r.correct} value={n(t.correct)} />}
          {t.mode === 'tap' && <Row label={r.optionsN} value={n(t.optionsN)} />}
          {t.mode === 'tap' && !unrated && <Row label={r.chanceCorrected} value={n(t.chanceCorrected)} />}
          {unrated && <Row label={r.score} value={t.unratedWhy === 'ended' ? r.unrated_ended : r.unrated} />}
          {/* round 28: the child's own taps before the prompt's sound ended, of the answers timed */}
          {t.mode === 'tap' && t.tapBeforeSound && typeof t.tapBeforeSound.n === 'number' && t.tapBeforeSound.of > 0
            && <Row label={r.tapBefore} value={r.ofN(t.tapBeforeSound.n, t.tapBeforeSound.of)} />}
          {!spoken && t.itemsPerMin !== null && <Row label={r.itemsPerMin} value={n(t.itemsPerMin)} />}
          {spoken && scored && <Row label={r.recording} value={r.scored} />}
          {spoken && scored && Object.entries(t.score as Record<string, number>).map(([k, v]) => (
            <Row key={k} label={scoreLabel(k, t.taskId)} value={n(v)} />
          ))}
          {spoken && scored && firstN && <Row label={r.firstN(firstN.of)} value={r.ofN(firstN.correct, firstN.of)} />}
          {egra && <Row label={r.compEgra} value={r.ofN(egra.correct, egra.of)} />}
          {egra && <Row label={r.compAll} value={r.ofN(egra.all.correct, egra.all.of)} />}
          {/* no score yet is "kept, scored later" — never a 0 or an empty score (no scorer, or scoring off) */}
          {spoken && !scored && t.recording !== 'none' && <Row label={r.recording} value={r.scoredLater} />}
          {/* round 28: with the voice check's kind, say what was heard ('other_voice': no line); without it, today's line */}
          {spoken && scored && (t.secondVoiceKind
            ? (voiceKind ? <Row label={r.secondVoice} value={voiceKind} /> : null)
            : (t.secondVoice ? <Row label={r.secondVoice} value={r.secondVoiceYes} /> : null))}
          </>}
          {stop && <Row label={r.stopReason} value={stop} />}
          {stop && t.stopWhy && r.whys[t.stopWhy] && <Row label={r.why} value={r.whys[t.stopWhy]} />}
        </dl>
        {voiceKind ? <p data-testid="result-voice-note" className="mt-1 text-xs text-slate-500">{r.voiceNote}</p> : null}
        {egra && !skipped ? <p data-testid="result-egra-note" className="mt-1 text-xs text-slate-600">{r.egraNote(r.ofN(egra.reached, egra.of))}</p> : null}
        {floors ? <p data-testid="result-guess-floor" className="mt-2 text-xs text-slate-600">{r.guessFloor(floors.map((f) => ({ pct: numIn(lang, fmtFloor(f.share)), k: numIn(lang, f.k), n: numIn(lang, f.n) })))}</p> : null}
      </li>
    );
  };

  // round 20 (server switch sa_r20_level): per subject how far the child reached, the level and why it stopped; only when
  // the answer carries `levels`
  const lv = r.level;
  const levelLine = (l: SaSubjectLevel) => {
    const reached = l.reached ? (l.reached.title?.[lang] || l.reached.taskId) : lv.nothing;
    const word = l.level ? lv.words[l.level] || l.level : null;
    const level = !word ? lv.waiting : l.pending ? `${word} (${lv.more})` : word;
    return (
      <li key={l.subject} data-testid={`result-level-${l.subject}`} className="py-2">
        <p className="font-semibold text-slate-900">{lv.subjects[l.subject] || l.subject}</p>
        <p className="text-sm text-slate-800">{lv.reached}: <bdi>{reached}</bdi></p>
        <p className="text-sm text-slate-800">{lv.level}: {level}</p>
        {l.stop && lv.stops[l.stop] ? <p className="text-sm text-amber-800">{lv.stops[l.stop]}</p> : null}
      </li>
    );
  };

  let content: JSX.Element;
  if (load.kind === 'loading') content = <p className="text-slate-600">{copy.loading}</p>;
  else if (load.kind === 'off') content = <p className="text-slate-700">{r.notAvailable}</p>;
  else if (load.kind === 'failed') {
    content = (
      <div className="space-y-3">
        <p className="text-slate-700">{copy.loadFailed}</p>
        <button type="button" onClick={fetchResults} className="min-h-[48px] rounded-xl border px-4 flex items-center gap-2">
          <RefreshCw className="h-4 w-4" aria-hidden /> {copy.tryAgain}
        </button>
      </div>
    );
  } else {
    const s = load.data.session;
    const tasks = load.data.tasks || [];
    const status = (r.statuses as Record<string, string>)[s.status] || s.status;
    const voices = tasks.filter((t) => t.secondVoice && t.recording === 'scored').length;
    const part = !s.block ? null : s.block === 'rdf' ? r.rdf : (copy.blocks as Record<string, string>)[s.block] || s.block;
    content = (
      <div className="space-y-4">
        <dl data-testid="results-session" className="rounded-2xl bg-slate-50 p-4 divide-y divide-slate-100">
          <Row label={r.grade} value={copy.grade(s.grade)} />
          <Row label={r.form} value={s.form} />
          {part && <Row label={r.part} value={part} />}
          <Row label={r.status} value={status} />
          {whenIn(lang, s.startedAt) && <Row label={r.started} value={whenIn(lang, s.startedAt) as string} />}
          {whenIn(lang, s.endedAt) && <Row label={r.ended} value={whenIn(lang, s.endedAt) as string} />}
          {s.lang && <Row label={r.language} value={r.langs[s.lang]} />}
        </dl>
        {Array.isArray(load.data.levels) && load.data.levels.length > 0 && (
          <section data-testid="results-levels" aria-label={lv.title} className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
            <h2 className="mb-1 font-semibold text-emerald-900">{lv.title}</h2>
            <ul className="divide-y divide-emerald-100">{load.data.levels.map(levelLine)}</ul>
          </section>
        )}
        {voices > 0 && <p data-testid="results-second-voice" role="note" className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{r.secondVoiceNote(numIn(lang, voices), voices === 1)}</p>}
        <div className="rounded-2xl border border-sky-200 bg-sky-50">
          <button type="button" aria-expanded={howOpen} onClick={() => setHowOpen((o) => !o)}
            className="flex w-full min-h-[48px] items-center justify-between gap-2 px-4 text-start font-medium text-sky-900">
            {r.howTitle}
            <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${howOpen ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {howOpen && (
            <ul data-testid="results-how" className="list-disc space-y-1 px-4 pb-4 ps-8 text-sm text-slate-800">
              {[r.how1, r.how2, r.how3, r.how4, r.how5, r.how6, r.how7, ...(cwpm ? [r.cwpmHow] : [])].map((line) => <li key={line}>{line}</li>)}
            </ul>
          )}
        </div>
        {tasks.length === 0 ? <p className="text-slate-700">{r.noTasks}</p> : <ul className="space-y-3">{tasks.map(taskCard)}</ul>}
      </div>
    );
  }

  return (
    <PortalLayout>
      <div data-testid="results-root" className={`max-w-md mx-auto overflow-x-clip ${lang === 'ur' ? URDU_ROOT : ''}`} dir={lang === 'ur' ? 'rtl' : 'ltr'} lang={lang}>
        {header}
        {content}
      </div>
    </PortalLayout>
  );
}
