import { cn } from "@/lib/utils";
import { useCopy } from "../../teacher/i18n";
import { LIST_CARD } from "../../teacher/ui/styles";
import { StatusChip } from "../../teacher/ui/StatusChip";
import { HistoryRow } from "../../teacher/ui";
import { SectionLabel } from "../ui";
import { SCHEDULE } from "../schedule/copy";
import { dayLong } from "../schedule/model";
import { VISITS } from "./copy";
import { useVisitRecs } from "./useVisitRecs";
import type { VisitRec } from "../types";

/**
 * Queue #490 (TDE v2 part 2) — Home's Needs you, one more kind: the visits the TDE recommended for her teachers, each with its reason and due
 * date, the soonest due first. A row opens that teacher's booking (`linkFor`: the coach's New visit, or the principal's). Nothing at all (no
 * section, no space) for a leader the tde_visits switch does not show, while loading, and when there is nothing recommended.
 * A row leaves by itself when a HITL observation of that teacher lands (the server stops offering it).
 */
export function VisitRecsCard({ linkFor }: { linkFor: (r: VisitRec) => string }) {
  const C = useCopy(VISITS);
  const S = useCopy(SCHEDULE);
  const recs = useVisitRecs();
  if (!recs || recs.rows.length === 0) return null;
  return (
    <section data-testid="home-visit-recs" className="flex flex-col gap-2">
      <SectionLabel count={recs.rows.length} countTone="warn">{C.heading}</SectionLabel>
      <div className={cn(LIST_CARD)}>
        {recs.rows.map((r) => (
          <div key={r.id} data-testid="visit-rec" data-reason={r.reason}>
            <HistoryRow lead="person" title={r.name} to={linkFor(r)}
              extra={[C.reasons[r.reason], r.schoolName].filter(Boolean).join(" · ")}
              chip={{ text: r.overdue ? C.overdue : C.due(dayLong(r.dueOn, S)), tone: r.overdue ? "waiting" : "info" }} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** The chip a recommended teacher wears on a teacher list (New visit, Pick the teacher). */
export function RecChip({ rec }: { rec: VisitRec }) {
  const C = useCopy(VISITS);
  return <StatusChip text={C.reasons[rec.reason]} tone="waiting" />;
}
