import { useEffect, useMemo, useState } from "react";
import { useCopy } from "../../teacher/i18n";
import { ClassPicker, SelectField, type GradeSubjectPair, type SubjectsByGrade } from "../../teacher/ui";
import { lessonPlans } from "../../newui/lessons/lessonPlansApi";
import { LESSONS } from "../../teacher/lessons/copy";
import { leader, type ObserveLessonQuestion } from "../../services/api";
import { subjectKeyOf } from "../../lib/observePlanClass";
import { OBSERVE, type ObserveCopy } from "./copy";
import type { HeldClass } from "../observePlan";

/**
 * bd-5ctcm4 (queue #375) — the class and subject of the lesson being observed: one place for what Check and send always
 * did (the question the bot asks, the Lesson Plan screen's own picker on the live catalogue, the dropdowns when it cannot
 * be read), now also used by the visit page, where it is asked BEFORE the recording. `held` seeds it (what she chose on
 * the visit page, held per visit in observePlan). Moved here unchanged from CoachCheckSend (bd-ra8xu.40, bd-o15qnr.40.3,
 * bd-o15qnr.40.7, bd-0kkp3i).
 */

/** bd-o15qnr.40.3 — the grades 1-5 (FICO17 v6's), each named on its own with the switch on. */
export const PRIMARY_GRADES = [1, 2, 3, 4, 5];
export const isPrimaryGrade = (g: string | null) => !!g && PRIMARY_GRADES.includes(Number(g));

/**
 * bd-o15qnr.40.3 (queue #229, the operator 23 Nov ~15:20) — the Class list. Switch on: every grade its own row, Grade 1 …
 * Grade 5 then the grades the bot offers (6-12), in order; the rubric is picked from the grade behind the scenes (lessonOf).
 * Switch off: "Grade 1-5" as one row, as on production.
 */
export function classOptions(v7: boolean, offered: number[] | undefined, C: Pick<ObserveCopy, "gradePrimary" | "grade">) {
  const rest = (offered || []).filter((g) => !PRIMARY_GRADES.includes(g));
  if (!v7) return [{ value: "primary", label: C.gradePrimary }, ...rest.map((g) => ({ value: String(g), label: C.grade(g) }))];
  return [...PRIMARY_GRADES, ...rest].sort((a, b) => a - b).map((g) => ({ value: String(g), label: C.grade(g) }));
}

/** bd-0kkp3i — the subject keys offered for a grade: those for every grade, then the grade's own (before "other"). */
export function subjectKeysFor(question: { subjects?: string[]; extraSubjects?: Record<string, string[]> }, grade: string | null): string[] {
  const all = question.subjects || [];
  const extra = (grade && question.extraSubjects?.[grade]) || [];
  if (!extra.length) return all;
  const at = all.indexOf("other");
  return at < 0 ? [...all, ...extra] : [...all.slice(0, at), ...extra, ...all.slice(at)];
}

/** bd-o15qnr.40.7 — the picker's grades: 1-5, then the grades the bot offers, each only where the catalogue has subjects. */
export const NO_COMBOS: never[] = [];
export function pickerGrades(offered: number[] | undefined, byGrade: SubjectsByGrade): number[] {
  const all = [...PRIMARY_GRADES, ...(offered || []).filter((g) => !PRIMARY_GRADES.includes(g))].sort((a, b) => a - b);
  return all.filter((g) => (byGrade[g] || []).length > 0);
}


export function useLessonClass(v7: boolean, held: HeldClass | null = null) {
  const C = useCopy(OBSERVE);
  // bd-ra8xu.40 — the class taught (and, for grades 6-12, its subject), asked only while FDE's tools are on for her, as
  // WhatsApp's visit planner asks after Start: it chooses the form the observation is stamped with. A question that
  // cannot be read asks nothing (today's path).
  const [question, setQuestion] = useState<ObserveLessonQuestion>({ ask: false });
  const [grade, setGrade] = useState<string | null>(held?.grade ?? null);
  const [subject, setSubject] = useState<string | null>(held?.subject ?? null);
  const [lessonProblem, setLessonProblem] = useState<"class" | "subject" | null>(null);
  // bd-o15qnr.40.7 (queue #229, the operator 23 Nov ~19:22: "WE ALREADY HAVE A PICKER FOR GRADE SUBJECT ON THE LESSON
  // PLAN JUST USE THAT") — with the switch on, the class step is the Lesson Plan screen's own picker (the kit's
  // ClassPicker on the same live catalogue, lessonPlans.catalogue): the grade, then its subject. `pair` is what it shows;
  // the pick fills `grade` (and `subject`, as the question's key, where the bot asks it) as the dropdowns did, and
  // `planSubject` narrows the plans by the subject too. The catalogue unread or failed: the dropdowns, as before.
  const [pair, setPair] = useState<GradeSubjectPair | null>(held?.pair ?? null);
  const [planSubject, setPlanSubject] = useState<string | null>(held?.planSubject ?? null);
  const [catalogue, setCatalogue] = useState<SubjectsByGrade | null>(null);
  // A grade the bot offers that the lesson-plan catalogue has no subjects for (no plans yet) is still pickable, with the
  // bot's own subjects in the screen's words, so every observed lesson can be named.
  const pickerSubjects = useMemo<SubjectsByGrade | null>(() => {
    if (!catalogue) return null;
    const out: Record<number, readonly string[]> = { ...catalogue };
    const own = (question.subjects || []).map((k) => (C.subjects as Record<string, string>)[k] || k);
    for (const g of question.grades || []) if (!(out[g] || []).length && own.length) out[g] = own;
    // bd-0kkp3i (queue #338): the subjects the bot names for ONE grade (Education, Tarjuma-tul-Quran: 11-12) have no book,
    // so the catalogue never lists them; they are added after the books, in the screen's words. An older bot sends none.
    for (const [g, keys] of Object.entries(question.extraSubjects || {})) {
      const have = out[Number(g)] || [];
      const add = keys.map((k) => (C.subjects as Record<string, string>)[k] || k).filter((n) => !have.some((h) => subjectKeyOf(h) === subjectKeyOf(n)));
      if (add.length) out[Number(g)] = [...have, ...add];
    }
    return out;
  }, [catalogue, question.grades, question.subjects, question.extraSubjects, C.subjects]);
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => leader.getObserveLessonQuestion())
      .then((q) => { if (live && q && (q.ask || q.observationNotes === true)) setQuestion(q); })
      .catch(() => { /* not asked */ });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!v7 || !question.ask) return undefined;
    let live = true;
    Promise.resolve()
      .then(() => lessonPlans.catalogue())
      .then((c) => {
        if (!live) return;
        const byGrade: Record<number, readonly string[]> = {};
        for (const [g, list] of Object.entries(c.byGrade)) byGrade[Number(g)] = list.map((x) => x.name);
        // nothing to pick from (an empty catalogue): the dropdowns stay
        if (Object.values(byGrade).some((l) => l.length > 0)) setCatalogue(byGrade);
      })
      .catch(() => { /* the dropdowns stay */ });
    return () => { live = false; };
  }, [v7, question.ask]);
  // bd-ra8xu.40 (operator, 12 Nov): only FDE's grades (6-8) ask the subject; grades 9-12 are FICO lessons, the class alone.
  // An older bot that does not say which grades: every grade 6-12 asks it, as before.
  const needsSubject = (g: string | null) => !!g && g !== "primary" && !isPrimaryGrade(g) && (question.subjectGrades ? question.subjectGrades.includes(Number(g)) : true);

  return { question, grade, setGrade, subject, setSubject, pair, setPair, planSubject, setPlanSubject, lessonProblem, setLessonProblem, pickerSubjects, needsSubject };
}

export type LessonClass = ReturnType<typeof useLessonClass>;

/** The class (and subject) fields: the Lesson Plan screen's picker when the catalogue is read, else the dropdowns. */
export function LessonClassFields({ v7, lc }: { v7: boolean; lc: LessonClass }) {
  const C = useCopy(OBSERVE);
  const LP = useCopy(LESSONS);
  const { question, grade, setGrade, subject, setSubject, pair, setPair, setPlanSubject, setLessonProblem, pickerSubjects, needsSubject } = lc;
  return v7 && pickerSubjects ? (
    <div className="flex flex-col gap-2.5" data-testid="lesson-class">
      <ClassPicker label={LP.selectGradeSubject} feature="lessons" combos={NO_COMBOS} allowOther subjectsByGrade={pickerSubjects}
        grades={pickerGrades(question.grades, pickerSubjects)} value={pair}
        onChange={(v) => {
          const g = String(v.grade);
          const key = subjectKeyOf(v.subject) ?? "other";
          setPair(v);
          setGrade(g);
          setPlanSubject(key);
          setSubject(needsSubject(g) ? key : null);
          setLessonProblem(null);
        }} />
    </div>
  ) : (
    <div className="flex flex-col gap-2.5" data-testid="lesson-class">
      <SelectField label={C.classField} title={C.classField} value={grade}
        options={classOptions(v7, question.grades, C)}
        onChange={(v) => { setGrade(v); if (!needsSubject(v)) setSubject(null); setLessonProblem(null); }} />
      {needsSubject(grade) && (
        <SelectField label={C.subjectField} title={C.subjectField} value={subject}
          options={subjectKeysFor(question, grade).map((k) => ({ value: k, label: (C.subjects as Record<string, string>)[k] || k }))}
          onChange={(v) => { setSubject(v); setLessonProblem(null); }} />
      )}
    </div>
  );
}
