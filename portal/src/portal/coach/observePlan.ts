import type { LibraryPick } from "../lib/coachingSend";
import type { GradeSubjectPair } from "../teacher/ui";
import { planFileKindOf, type LessonPlanSource } from "../lib/lessonPlanOpen";

/**
 * bd-kijmb8 (queue #318) — the lesson plan attached to a visit, per visit, in memory: Check and send reads and writes it,
 * and the recording page shows it ("Lesson plan") or offers "Attach lesson plan" while nothing is attached. Same shape as
 * the plan Check and send always held; `lessonId` is the library lesson a recent or picked plan names, to open it.
 */
export type HeldPlan =
  | { kind: "library"; pick: LibraryPick; title: string; sub: string; lessonId?: string | null }
  | { kind: "file"; file: File; title: string; sub: string };

const held = new Map<string, HeldPlan>();

export const getHeldPlan = (visitId: string): HeldPlan | null => held.get(visitId) || null;
export function setHeldPlan(visitId: string, plan: HeldPlan | null): void {
  if (plan) held.set(visitId, plan); else held.delete(visitId);
}
export const clearHeldPlan = (visitId: string): void => { held.delete(visitId); };

/** What the viewer is opened with for this plan, or null when it cannot be opened over the page (a written 6-12 lesson). */
export function viewSourceOf(plan: HeldPlan): LessonPlanSource | null {
  if (plan.kind === "file") return { lane: "local", file: plan.file, fileKind: planFileKindOf(plan.file) };
  const id = "lessonId" in plan.pick ? plan.pick.lessonId : plan.lessonId;
  return id ? { lane: "k5", lessonId: id, assetKind: "lesson" } : null;
}

/**
 * bd-5ctcm4 (queue #375, portal_observe_lp_first) — the class and subject chosen on the visit page BEFORE the recording, per
 * visit, in memory (as the plan above): Check and send starts from it and shows it as one row. The four fields are what
 * Check and send's own picker always held (`grade`, `subject`, `planSubject`, and `pair` for the Lesson Plan picker).
 */
export type HeldClass = { grade: string | null; subject: string | null; planSubject: string | null; pair: GradeSubjectPair | null };
const heldClass = new Map<string, HeldClass>();
export const getHeldClass = (visitId: string): HeldClass | null => heldClass.get(visitId) || null;
export function setHeldClass(visitId: string, c: HeldClass | null): void {
  if (c && c.grade) heldClass.set(visitId, c); else heldClass.delete(visitId);
}
export const clearHeldClass = (visitId: string): void => { heldClass.delete(visitId); };
