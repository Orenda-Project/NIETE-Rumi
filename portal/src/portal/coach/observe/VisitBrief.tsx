import { useEffect, useState } from "react";
import { useCopy } from "../../teacher/i18n";
import { SectionLabel, Card } from "../ui";
import { useObserveRoutes } from "./observeRoutes";
import { OBSERVE } from "./copy";
import type { VisitBrief as Brief } from "../types";

/**
 * bd-jphyet (queue #474) — the pre-visit brief on the visit page, where the coach opens a teacher before she records.
 * It was only on the WhatsApp /observe Flow's BRIEF screen; coaches have been app-only since 8 Dec
 * (coach_observe_app_only), so the app carries it now: the SAME content, built by the same builder on the bot —
 * a teacher on the Teacher Development focus gets an amber "Working on <Skill> since <Date>" line in place of the
 * support line; the rest: what is working, where the
 * coach's support helps most (from the teacher's past Digital Coach sessions), the moves to watch for, and the band trend.
 * Bands, never a number. A guidance footnote, always.
 *
 * Every line arrives already in the coach's language (the bot's catalog); only the heading is the app's. A brief that
 * cannot be loaded draws nothing: the visit page works without it, and a guessed brief is worse than none.
 */
export default function VisitBrief({ teacherExtId, schoolExtId }: { teacherExtId: string; schoolExtId?: string | null }) {
  const C = useCopy(OBSERVE);
  const routes = useObserveRoutes();
  const [brief, setBrief] = useState<Brief | null>(null);
  const load = routes.loadBrief;

  useEffect(() => {
    let live = true;
    setBrief(null);
    if (!load || !teacherExtId) return undefined;
    Promise.resolve().then(() => load(teacherExtId, schoolExtId)).then((b) => { if (live) setBrief(b); }).catch(() => { /* no card */ });
    return () => { live = false; };
  }, [load, teacherExtId, schoolExtId]);

  if (!brief) return null;
  return (
    <div className="mt-1" data-testid="visit-brief" dir={brief.rtl ? "rtl" : "ltr"}>
      <SectionLabel>{C.beforeYouGoIn}</SectionLabel>
      <Card className="flex flex-col gap-3 px-4 py-3.5">
        {brief.focus_text && (
          <p data-testid="visit-brief-focus" data-brief-line="focus"
            className="m-0 rounded-xl border-s-4 border-[#e0a400] bg-[#fff1c2] px-3 py-2 text-[16px] font-semibold leading-snug text-[#5b4300] rtl:leading-[1.8]">
            {brief.focus_text}
          </p>
        )}
        <p data-brief-line="strength" className="m-0 text-[16px] leading-snug rtl:leading-[1.8]">{brief.strength_text}</p>
        {/* Queue #472: a focus teacher's amber line REPLACES "where your support helps most" (growth_text carries the same line). */}
        {!brief.focus_text && (
          <p data-brief-line="growth" className="m-0 text-[16px] leading-snug rtl:leading-[1.8]">{brief.growth_text}</p>
        )}
        {brief.moves.length > 0 && (
          <div data-brief-line="moves" className="flex flex-col gap-1">
            <p className="m-0 text-[15px] font-semibold text-[#4b5563]">{brief.moves_intro}</p>
            <ol className="m-0 flex list-decimal flex-col gap-1 ps-5 text-[16px] leading-snug rtl:leading-[1.8]">
              {brief.moves.map((m, i) => <li key={i}>{m}</li>)}
            </ol>
          </div>
        )}
        <p data-brief-line="trend" className="m-0 text-[15px] leading-snug text-[#4b5563] rtl:leading-[1.8]" style={{ whiteSpace: "pre-line" }}>{brief.trend_text}</p>
        <p data-brief-line="reminder" className="m-0 text-[15px] leading-snug text-[#4b5563] rtl:leading-[1.8]">{brief.debrief_reminder}</p>
        <p data-brief-line="guidance" className="m-0 text-[13px] leading-snug text-[#6b7280] rtl:leading-[1.8]">{brief.guidance_text}</p>
      </Card>
    </div>
  );
}
