import { useEffect, useMemo, useState } from 'react';
import { CloudDownload } from 'lucide-react';
import { browserEnv, type BrowserEnv } from '@/lib/runtime';
import { ShareActions } from '../../teacher/ui/ShareActions';
import { TEACHER_UI_COPY, TEACHER_UI_UR } from '../../teacher/ui/copy';
import { childTestSa } from '../../services/api';
import { readVisit, visitKey, writeVisit } from '../../lib/assess/visitStore';
import type { SaSchool } from '../../types/childTestSa';
import { OFFLINE_COPY } from './offlineCopy';
import { reportSaOffline, safely, watchSaWorker, workerState, type PrepWaiting } from '../../lib/assess/offlineReport';
import {
  checkForms, formsFor, isUpdating, keepPageOffline, listUrl, mb, prepForms, readPrep, today, writePrep, writePreparedList, type Lang, type PrepRecord, type Progress,
} from './offlineReady';

/**
 * "Get ready for offline" (switch sa_r8_offline_prep), on the schools screen. While online, the coach picks schools
 * (today's visits ticked) and taps Get ready: each school's list is read now and kept on the phone (today's visit
 * memory and a prepared copy), then every battery those lists need, in both languages, goes on the phone through the
 * engine's worker. Arriving at a school with no signal, the coach opens the school, picks a child and runs the test.
 * The card says how much came down and when; a record from an earlier day says to get ready again. The page itself is
 * kept too (public/assess-sw.js), so a tab the phone reloads at the school still opens.
 *
 * safariHint (switch sa_voice_stream): WhatsApp's browser on an iPhone (ios-iab, lib/runtime.ts) gives the page no service
 * worker, so nothing can be kept there. The card says so (the test still runs there with internet: the engine streams
 * Jugnu's clips) and offers the kit's Copy link → "Link copied · Open in Safari" (ShareActions), in place of a
 * "files missing" line that no Get ready again could fix.
 */

const SHOW_ALL_UP_TO = 15;
/** Get ready still running this long after the tap is reported once (sa_prep.still_waiting). */
export const PREP_WAIT_MS = 120_000;

const ALL_GRADES = [1, 2, 3, 4, 5];

/** safariHint: sa_voice_stream; env: a test seam (the page reads browserEnv()). */
type Props = { schools: SaSchool[]; lang: Lang; allGrades: boolean; safariHint?: boolean; env?: BrowserEnv };

export default function AssessOfflineCard({ schools, lang, allGrades, safariHint = false, env: envProp }: Props) {
  const c = OFFLINE_COPY[lang];
  // an iPhone in WhatsApp's browser, with the switch ON: Get ready cannot keep anything here, Safari can
  const safari = safariHint === true && (envProp ?? browserEnv()) === 'ios-iab';
  const [record, setRecord] = useState<PrepRecord | null>(readPrep);
  const [still, setStill] = useState<boolean | null>(null);
  // the engine's reason when it is not ready because the phone's worker is being replaced: no file count, tap again
  const [updating, setUpdating] = useState(() => isUpdating(readPrep()?.why));
  const shown = useMemo(() => {
    const kept = new Set((record?.schools || []).map((s) => s.schoolId));
    const some = schools.filter((s) => s.visitToday || kept.has(s.schoolId));
    return schools.length <= SHOW_ALL_UP_TO ? schools : some.length ? some : schools.slice(0, SHOW_ALL_UP_TO);
  }, [schools, record]);
  const [picked, setPicked] = useState<Set<string>>(() => {
    const kept = (readPrep()?.schools || []).map((s) => s.schoolId);
    const todays = schools.filter((s) => s.visitToday).map((s) => s.schoolId);
    return new Set(todays.length ? todays : kept);
  });
  // sa_all_grades: the grades the coach will test at each school (the list is drawn per grade); the school's observed
  // grade is ticked to start with
  const [gradesAt, setGradesAt] = useState<Record<string, number[]>>(() => Object.fromEntries(
    schools.map((s) => [s.schoolId, s.observedGrade ? [s.observedGrade] : []])));
  const [noGrade, setNoGrade] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [nothing, setNothing] = useState(false);

  // a record on the phone: are its files still there (the browser may clear them)?
  useEffect(() => {
    if (!record || !record.forms.length) return undefined;
    let live = true;
    checkForms(record.forms).then((r) => { if (live) { setStill(r.ready); setUpdating(!r.ready && isUpdating(r.why)); } });
    return () => { live = false; };
  }, [record]);

  const toggle = (id: string) => setPicked((p) => {
    const n = new Set(p);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const toggleGrade = (id: string, g: number) => setGradesAt((m) => {
    const had = m[id] || [];
    return { ...m, [id]: had.includes(g) ? had.filter((x) => x !== g) : [...had, g].sort() };
  });
  const needsGrades = (s: SaSchool) => allGrades && !s.grade;

  const getReady = async () => {
    const chosen = schools.filter((s) => picked.has(s.schoolId));
    if (!chosen.length) { setNothing(true); return; }
    setNothing(false);
    const missingGrade = chosen.find((s) => needsGrades(s) && !(gradesAt[s.schoolId] || []).length);
    if (missingGrade) { setNoGrade(missingGrade.name); return; }
    setNoGrade(null);
    // what this tap did, for the logs (sa_prep.result / sa_prep.still_waiting): where it is, how far, how long
    const t0 = Date.now();
    const watch = (() => { try { return watchSaWorker(); } catch { return null; } })();
    const workers = () => (watch ? watch.state() : workerState());
    const at: { phase: PrepWaiting['phase']; done: number; total: number } = { phase: 'lists', done: 0, total: 0 };
    const waiting = window.setTimeout(() => safely(async () => {
      const w = await workers();
      reportSaOffline({ k: 'prep_waiting', ...at, elapsedMs: Date.now() - t0, ...w });
    }), PREP_WAIT_MS);
    // the page itself first: a list read that is slow or fails must not leave the page without its offline copy
    const pageFirst = keepPageOffline([]);
    setProgress({ done: 0, total: 0, bytes: 0 });
    const grades = new Set<number>();
    const done: PrepRecord['schools'] = [];
    const lists: string[] = [];
    // one list: the school's (grade = the school's own, or a grade the coach ticked under sa_all_grades)
    const prepList = async (s: SaSchool, grade: number | undefined) => {
      try {
        const out = grade ? await childTestSa.getList(s.schoolId, s.visitId, grade) : await childTestSa.getList(s.schoolId, s.visitId);
        const l = out.list;
        lists.push(listUrl(s.schoolId, s.visitId, grade));
        writePreparedList(s.schoolId, grade, l);
        const key = visitKey(s.schoolId, undefined, grade);
        writeVisit(key, { ...readVisit(key), list: l });
        grades.add(l.grade);
        l.children.concat(l.alternates || []).forEach((k) => { if (k.grade) grades.add(k.grade); });
        done.push({ schoolId: s.schoolId, name: s.name, grade: grade ?? l.grade, listed: true });
      } catch {
        const g = grade ?? s.observedGrade ?? null;
        if (g) grades.add(g);
        done.push({ schoolId: s.schoolId, name: s.name, grade: g, listed: false });
      }
    };
    for (const s of chosen) {
      if (needsGrades(s)) { for (const g of gradesAt[s.schoolId] || []) await prepList(s, g); }
      else await prepList(s, s.grade);
    }
    const forms = formsFor([...grades].sort());
    // then once more with the lists just read (registering again is a no-op); the page is small, so it is kept in full
    // before the tests start to download (a coach who loses the signal early can still reopen the page)
    at.phase = 'page';
    const pageOut: { missing?: string[] } = {};
    const pageKept = await pageFirst.then(() => keepPageOffline(lists, pageOut));
    at.phase = 'files';
    const r = await prepForms(forms, (p) => { at.done = p.done; at.total = p.total; setProgress(p); });
    const rec: PrepRecord = { at: Date.now(), day: today(), schools: done, forms, ok: r.ok && done.every((d) => d.listed), total: r.total, cached: r.cached, bytes: r.bytes, ...(r.why ? { why: r.why } : {}) };
    writePrep(rec);
    setRecord(rec);
    setStill(r.ok);
    setUpdating(!r.ok && isUpdating(r.why));
    setProgress(null);
    window.clearTimeout(waiting);
    safely(async () => {
      const w = await workers();
      safely(() => watch?.stop());
      reportSaOffline({
        k: 'prep',
        outcome: rec.ok ? 'ready' : isUpdating(r.why) ? 'updating' : 'partly',
        ok: rec.ok,
        why: r.why || null,
        total: r.total,
        cached: r.cached,
        missing: r.missing,
        // the page worker's misses first (the page and its reads), then nothing more: the engine names batteries, not files
        missingPaths: (pageOut.missing || []).map((u) => u.split('?')[0]).slice(0, 5),
        missingForms: (r.forms || []).filter((f) => !f.ok || f.missing > 0).map((f) => f.form),
        bytes: r.bytes,
        forms: forms.length,
        schools: done.length,
        listed: done.filter((d) => d.listed).length,
        grades: grades.size,
        elapsedMs: Date.now() - t0,
        pageKept: pageKept === true,
        ...w,
      });
    });
  };

  const when = record ? new Date(record.at).toLocaleTimeString(lang === 'ur' ? 'ur-PK-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  const missing = record ? record.total - record.cached : 0;

  return (
    <section data-testid="assess-offline-card" className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50 p-4">
      <h2 className="flex items-center gap-2 font-semibold text-slate-900"><CloudDownload className="h-5 w-5 shrink-0" aria-hidden /> {c.prepTitle}</h2>
      <p className="text-sm text-slate-700">{c.prepBody}</p>
      {safari && (
        <div data-testid="assess-offline-safari" className="space-y-2">
          <p role="note" className="text-sm text-amber-900">{c.iphoneSafari}</p>
          <ShareActions open={{ page: true }} pageHandoff env="ios-iab" copy={(lang === 'ur' ? TEACHER_UI_UR : TEACHER_UI_COPY).share} testId="assess-offline-safari-link" />
        </div>
      )}
      {record && !progress && (
        <div className="space-y-1">
          {updating
            ? <p data-testid="assess-offline-updating" role="alert" className="text-sm text-amber-900">{c.updating}</p>
            : missing === 0 && still !== false
              ? <p data-testid="assess-offline-ready" role="status" className="font-medium text-emerald-800">{c.ready(record.schools.length, mb(record.bytes), when)}</p>
              : safari && record.why === 'no_service_worker'
                ? null
                : <p data-testid="assess-offline-partly" role="alert" className="text-sm text-amber-900">{c.partly(Math.max(missing, 1))}</p>}
          {record.schools.filter((s) => !s.listed).map((s) => (
            <p key={`${s.schoolId}:${s.grade}`} className="text-sm text-amber-900">{c.noList(s.name)}</p>
          ))}
          {record.day !== today() && <p data-testid="assess-offline-earlier" className="text-sm text-amber-900">{c.earlierDay}</p>}
        </div>
      )}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium text-slate-800">{c.prepSchools}</legend>
        {shown.map((s) => (
          <div key={s.schoolId} className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <label className="flex min-h-[48px] items-center gap-3">
              <input type="checkbox" className="h-6 w-6 shrink-0" checked={picked.has(s.schoolId)} disabled={!!progress}
                data-testid={`assess-offline-school-${s.schoolId}`} onChange={() => toggle(s.schoolId)} />
              <span className="min-w-0 flex-1 break-words text-slate-900">{s.name || '—'}</span>
            </label>
            {needsGrades(s) && picked.has(s.schoolId) && (
              <div className="mt-1 flex flex-wrap items-center gap-2" role="group" aria-label={c.gradesLabel}>
                <span className="text-sm text-slate-700">{c.gradesLabel}</span>
                {ALL_GRADES.map((g) => {
                  const on = (gradesAt[s.schoolId] || []).includes(g);
                  return (
                    <button key={g} type="button" aria-pressed={on} disabled={!!progress} onClick={() => toggleGrade(s.schoolId, g)}
                      data-testid={`assess-offline-grade-${s.schoolId}-${g}`}
                      className={`min-h-[44px] min-w-[44px] rounded-xl border text-base ${on ? 'border-sky-700 bg-sky-700 text-white' : 'border-slate-300 bg-white text-slate-900'}`}>{g}</button>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </fieldset>
      {nothing && <p role="alert" className="text-sm text-amber-900">{c.noSchools}</p>}
      {noGrade && <p role="alert" data-testid="assess-offline-no-grade" className="text-sm text-amber-900">{c.pickGrades(noGrade)}</p>}
      {progress ? (
        <div data-testid="assess-offline-progress" role="status" className="space-y-1">
          <p className="text-sm text-slate-800">{c.working(progress.done, progress.total)}</p>
          <div className="h-2 w-full overflow-hidden rounded-full bg-sky-100">
            <div className="h-2 bg-sky-600" style={{ width: `${progress.total ? Math.round((100 * progress.done) / progress.total) : 0}%` }} />
          </div>
        </div>
      ) : (
        <button type="button" data-testid="assess-offline-go" onClick={getReady}
          className="w-full min-h-[56px] rounded-2xl bg-sky-700 text-lg font-semibold text-white">{record ? c.prepAgain : c.prepButton}</button>
      )}
    </section>
  );
}
