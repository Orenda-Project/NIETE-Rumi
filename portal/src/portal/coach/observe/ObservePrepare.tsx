import { useEffect, useState } from "react";
import { BookOpen, Paperclip } from "lucide-react";
import { useCopy } from "../../teacher/i18n";
import { ChoicePair, ChosenSoFar } from "../../teacher/ui";
import { LIST_CARD } from "../../teacher/ui/styles";
import { SectionHeading } from "../../teacher/coaching/parts";
import { LESSON_PLAN_SHEET_COPY } from "../../components/lessonPlanSheetCopy";
import { useFlowV6 } from "../flow/useCoachFlowV2";
import { AttachPlanLayer } from "../pages/RecordPlanButton";
import { getHeldClass, getHeldPlan, setHeldClass, setHeldPlan, type HeldPlan } from "../observePlan";
import { OBSERVE } from "./copy";
import { LessonClassFields, useLessonClass } from "./lessonClass";
import type { CoachVisit } from "../types";

/**
 * bd-5ctcm4 (queue #375; the operator 3 Dec, V2b: "the main observation page, top to bottom: grade, subject, lesson plan,
 * THEN Record / Attach") — what the visit page asks BEFORE Start recording / Upload recording, with portal_observe_lp_first on:
 *   Class and subject   the same question and pickers as Check and send (asked only while it is on for her)
 *   Lesson plan         optional: NIETE plan / Teacher's own plan (the layer that opens over the recording's page is reused)
 * Both are held per visit (observePlan): the recording screen shows the plan as a card under the recorder, and Check and
 * send starts from the class and the plan. Nothing here blocks Record or Upload: Check and send asks what is still missing.
 */
export default function ObservePrepare({ visit }: { visit: Pick<CoachVisit, "id" | "teacherExtId" | "schoolExtId"> }) {
  const C = useCopy(OBSERVE);
  const P = useCopy(LESSON_PLAN_SHEET_COPY);
  const v7 = useFlowV6() === true;
  const lc = useLessonClass(v7, getHeldClass(visit.id));
  const [plan, setPlan] = useState<HeldPlan | null>(() => getHeldPlan(visit.id));
  const [layer, setLayer] = useState<"library" | "own" | null>(null);

  // What she chose is held for this visit, so the recording screen and Check and send start from it.
  const { grade, subject, pair, planSubject } = lc;
  useEffect(() => {
    if (grade || pair) setHeldClass(visit.id, { grade, subject, planSubject, pair });
  }, [visit.id, grade, subject, planSubject, pair]);

  const choose = (p: HeldPlan | null) => { setHeldPlan(visit.id, p); setPlan(p); setLayer(null); };

  return (
    <div className="flex flex-col gap-3" data-testid="observe-prepare">
      {lc.question.ask && (
        <>
          <SectionHeading>{C.classAndSubject}</SectionHeading>
          <LessonClassFields v7={v7} lc={lc} />
        </>
      )}
      <SectionHeading chip={C.optional}>{C.lessonPlan}</SectionHeading>
      {plan ? (
        <div className={`${LIST_CARD} flex flex-col px-3 py-1`} data-testid="prepare-plan">
          <ChosenSoFar heading={C.lessonPlan}
            items={[{ label: plan.kind === "file" ? P.ownPlan : P.nietePlan, value: plan.title, sub: plan.sub || undefined,
              onChange: () => setLayer(plan.kind === "file" ? "own" : "library") }]} />
          <div className="flex justify-end border-t border-[#e5e7eb]">
            <button type="button" onClick={() => choose(null)} className="flex min-h-[56px] items-center px-0.5">
              <span className="inline-flex h-9 items-center rounded-full border-[1.5px] border-[#c7cad6] bg-white px-3.5 text-[14px] font-semibold text-[#33374a]">{C.removePlan}</span>
            </button>
          </div>
        </div>
      ) : (
        <ChoicePair compact items={[
          { key: "niete", label: P.nietePlan, art: <BookOpen className="h-[22px] w-[22px]" />, onPress: () => setLayer("library"), testId: "prepare-niete" },
          { key: "own", label: P.ownPlan, art: <Paperclip className="h-[22px] w-[22px]" />, onPress: () => setLayer("own"), testId: "prepare-own" },
        ]} />
      )}
      {layer && <AttachPlanLayer visit={visit} start={layer} onClose={() => setLayer(null)} onPicked={choose} />}
    </div>
  );
}
