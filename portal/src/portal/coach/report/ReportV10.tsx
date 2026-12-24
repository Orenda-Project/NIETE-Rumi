import { cn } from "@/lib/utils";
import { FOCUS } from "../../teacher/ui/styles";
import type { Lang } from "../../teacher/i18n";
import type { CoachReportCopy } from "./copy";
import type { CoachReport, CoachWeek } from "./api";
import { LABEL, PILL, SECTION, Tick, pick } from "./CoachReportPage";

/**
 * Queue #498 — the parts of the debrief report that change for a version-10 debrief (Rifat's ten behaviours in four parts:
 * Connect, Strength, One improvement, Next step, then "all through"). The rest of the page is shared with the eight-behaviour
 * report. Names and part names come with the data in both languages; the labels here are the page's own (copy.ts).
 *   - a behaviour that does not apply (first visit) or was not shown is a grey box, never a miss and not counted;
 *   - a "New" behaviour shows but does not count yet (the note says so);
 *   - the count is counted behaviours only; "Not scored" holds what is shown but never scored.
 */
export const isV10 = (r: CoachReport) => r.version === 10 && Array.isArray(r.groups);

type Mark = CoachReport["marks"][number];

function Box({ m, C, lang, onTap }: { m: Mark; C: CoachReportCopy; lang: Lang; onTap: (key: string) => void }) {
  const state = m.done === true ? "done" : m.done === false ? "missed" : "na";
  const tag = m.na === "not_shown" ? C.v10NotShown : m.na ? C.v10FirstVisit : null;
  return (
    <button type="button" data-testid="behaviour-box" data-key={m.key} data-mark={state} data-seen={m.done ? "yes" : "no"}
      onClick={() => { if (state !== "na") onTap(m.key); }} aria-disabled={state === "na" ? true : undefined}
      className={cn("flex min-h-[56px] items-center gap-2 rounded-[14px] px-2.5 py-1.5 text-start text-[14px] font-semibold leading-[1.25] text-[#1d2025]", FOCUS,
        state === "done" && "border-[1.5px] border-[#2f7a52] bg-white",
        state === "missed" && "border-[1.5px] border-dashed border-[#c4c9d2] bg-white",
        state === "na" && "border-[1.5px] border-[#e5e7eb] bg-[#f3f4f6] text-[#6b7280]")}>
      <span aria-hidden="true" className={cn("flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full",
        state === "done" && "bg-[#2f7a52] text-white",
        state === "missed" && "border-[1.5px] border-dashed border-[#9ca3af]",
        state === "na" && "bg-[#e5e7eb] text-[#6b7280]")}>
        {state === "done" ? <Tick size={12} /> : state === "na" ? <span className="text-[14px] font-black leading-none">–</span> : null}
      </span>
      <span className="min-w-0 flex-1">
        {pick(m.name, lang)}
        {tag ? <span className="block text-[12px] font-medium">{tag}</span> : null}
      </span>
      {m.isNew ? <span className={cn(PILL, "h-5 shrink-0 bg-[#eeeafd] px-2 text-[11px] text-[#6e52e0]")}>{C.v10New}</span> : null}
    </button>
  );
}

/** The ten behaviours, grouped by part. `onTap` takes her to that behaviour's entry below. */
export function MarksV10({ r, C, lang, onTap }: { r: CoachReport; C: CoachReportCopy; lang: Lang; onTap: (key: string) => void }) {
  const parts = (r.groups ?? []).map((g) => ({ g, marks: r.marks.filter((m) => m.group === g.key) })).filter((p) => p.marks.length > 0);
  const anyNew = r.marks.some((m) => m.isNew);
  return (
    <section aria-label={C.v10Marks} className={SECTION} data-testid="report-marks">
      <h3 className={LABEL}>{C.v10Marks} <span className={cn(PILL, "bg-[#e8e9f0] text-[#33374a]")}>{C.ofTotal(r.done, r.total)}</span></h3>
      <div className="flex flex-col gap-3">
        {parts.map(({ g, marks }) => (
          <div key={g.key} data-testid="v10-group" data-group={g.key}>
            <h4 className="m-0 mb-1.5 text-[13px] font-bold text-[#33374a]">{pick(g.name, lang)}</h4>
            <div className="[display:grid] grid-cols-2 gap-2">
              {marks.map((m) => <Box key={m.key} m={m} C={C} lang={lang} onTap={onTap} />)}
            </div>
          </div>
        ))}
      </div>
      {anyNew ? <p className="m-0 mt-2.5 text-[13px] text-[#6b7280]">{C.v10NewNote}</p> : null}
      <p className="m-0 mt-1 text-[13px] text-[#6b7280]">{C.tapHint}</p>
    </section>
  );
}

/** Shown, never scored: classroom management (the lesson plan check keeps its own block after this). Null when nothing to say. */
export function NotScoredV10({ r, C }: { r: CoachReport; C: CoachReportCopy }) {
  const crm = r.notScored?.classroomManagement;
  if (typeof crm !== "boolean") return null;
  return (
    <section aria-label={C.v10NotScored} className={SECTION} data-testid="report-not-scored">
      <h3 className={LABEL}>{C.v10NotScored}</h3>
      <p className="m-0 flex items-center justify-between gap-3 text-[15px] leading-[1.45] text-[#374151]">
        <b className="font-semibold text-[#1d2025]">{C.v10Crm}</b>
        <span data-testid="crm-line" className={cn(PILL, crm ? "bg-[#eaf6ef] text-[#2f7a52]" : "bg-[#f3f4f6] text-[#6b7280]")}>{crm ? C.v10Discussed : C.v10NotDiscussed}</span>
      </p>
    </section>
  );
}

/** A small label on an eight-behaviour debrief opened after the switch: which version it was judged on. */
export function OldVersionLabel({ r, C }: { r: CoachReport; C: CoachReportCopy }) {
  if (r.version !== 8) return null;
  return <p data-testid="report-old-version" className="m-0 px-1 text-[12px] font-semibold text-[#6b7280]">{C.v10OldVersion}</p>;
}

/* ── the weekly report ─────────────────────────────────────────────────────────────────────────────────────────── */

/** Version-10 week: how many debriefs of the week (before the switch) are on the old 8 and so not counted here. One grey line. */
export function OlderVersionLine({ w, C }: { w: CoachWeek; C: CoachReportCopy }) {
  if (w.version !== 10 || !w.olderVersionCount) return null;
  return <p data-testid="week-older-version" className="m-0 px-1 text-[13px] text-[#6b7280]">{C.v10Older(w.olderVersionCount)}</p>;
}

/** The "New" tag on a behaviour in the week's table (shown, not counted yet). */
export function NewTag({ C }: { C: CoachReportCopy }) {
  return <span className={cn(PILL, "ms-2 h-5 bg-[#eeeafd] px-2 text-[11px] text-[#6e52e0]")}>{C.v10New}</span>;
}
