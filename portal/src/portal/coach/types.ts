/** bd-o15qnr — what /api/portal/coach/* answers (dashboard/services/coach-v2.service.js). */

import type { Obs612Line, Obs612Summary } from "../lib/obs612";

export type CoachVisit = {
  id: string;
  teacherName: string | null;
  schoolName: string | null;
  schoolExtId?: string | null;
  teacherExtId?: string | null;
  scheduledFor: string | null;
  scheduledSlot: string | null;
  status: string;
  sessionId?: string | null;
  /** bd-f5a245 (switch on) — where the observation this visit made stands (null: none yet); absent with the switch off. */
  sessionStep?: ReportStep | null;
  overdue?: boolean;
  current?: boolean;
};

export type CoachTeacher = {
  teacherExtId: string | null;
  name: string;
  phone: string | null;
  onRumi?: boolean;
  rumiUserId?: string | null;
  schoolName: string | null;
  emis: string | null;
  schoolExtId: string | null;
  hitl: number;
  dc: number;
  avgHitl: number | null;
  lastVisitAt?: string | null;
  daysSinceVisit: number | null;
  /** Only where principals are shown apart (principals_visible_regions) and a principal has visited: daysSinceVisit is then the coaches' alone. */
  daysSincePrincipalVisit?: number | null;
  /** bd-o15qnr.11 — shown on Edit teacher */
  isPrincipal?: boolean;
  /** Only on a principal the server counts as a teacher (coach_card_principals_teach_regions, as on the School card). */
  teaches?: boolean;
  /** bd-sf8ioj — this row is the person reading (a principal holding her own school): never offered for a booking */
  isSelf?: boolean;
  /** bd-o15qnr.13 — her teaching levels (PRIMARY / MIDDLE / HIGH), for Edit teacher; on every row since bd-ewbzns.1 (the filter) */
  levels?: string[];
  lastVisitScore?: number | null;
  lastTrainingAt?: string | null;
  daysSinceTraining: number | null;
  trainingModules?: number;
  /** bd-o15qnr.20 — ready assessment papers (the patch's exams_generated) */
  examsGenerated?: number;
  /** bd-o15qnr.20 — distinct lesson plans she used (lp-activity); null when not on Rumi. Teacher + Visit only. */
  lpOpened?: number | null;
};

export type CoachSchool = {
  schoolExtId: string;
  emis: string | null;
  name: string | null;
  teachers: number;
  visits: number;
  daysSinceVisit: number | null;
  avgHitl: number | null;
};

export type CoachHomeData = {
  today: CoachVisit[];
  /** bd-o15qnr.8 — her next upcoming visit on or after today, whatever its date. */
  next?: CoachVisit | null;
  counts: { week: number; overdue: number; waiting: number; inProgress: number; teachers: number; schools: number };
};

export type CoachScheduleData = { from: string; to: string; visits: CoachVisit[]; overdue: CoachVisit[] };

export type TeamVisit = {
  id: string;
  coachId: string;
  coachName: string | null;
  mine: boolean;
  teacherName: string | null;
  schoolName: string | null;
  status: string;
  done: boolean;
};

export type TeamData = {
  date: string;
  totals: { today: number; week: number; month: number };
  days: { date: string; count: number }[];
  groups: { slot: string | null; visits: TeamVisit[] }[];
  coaches: { id: string; name: string | null; me: boolean }[];
};

/** bd-15y1pc: `report` — her debrief is done, the report has not reached the teacher yet. */
/** bd-f5a245 — `stopped`: the analysis failed or was abandoned (the bot's portal-observe-step says the same). */
export type ReportStep = "draft" | "talk" | "analysing" | "report" | "sent" | "stopped";

export type CoachReport = {
  id: string;
  createdAt: string | null;
  teacherName: string | null;
  teacherPhone: string | null;
  teacherExtId: string | null;
  schoolName: string | null;
  schoolExtId: string | null;
  status: string;
  step: ReportStep;
  score: number | null;
  portal: boolean;
  /** bd-pni007 — an FDE visit: its tool, result and label (never a FICO score); null for every other row. */
  obs612?: Obs612Line | null;
  /**
   * bd-o15qnr.39 — her debrief is in and the Digital Coach is listening to it (step stays `talk` until the feedback is
   * written): the card's line says "Debrief: analysing". Absent from an older server.
   */
  listening?: boolean;
  /**
   * bd-o15qnr.45 (queue #240) — the step the observation page shows (the bot's portal-observe-step): analysing · draft ·
   * talk · listening · feedback · report · sending · waiting_teacher · sent · done. Absent from an older server.
   */
  stage?: string;
  /** bd-o15qnr.45 — the class the visit named: grade 1-12 and a subject key (english, maths …); null when none. */
  grade?: number | null;
  subject?: string | null;
};

export type ReportsData = {
  waiting: CoachReport[];
  inProgress: CoachReport[];
  all: { total: number; page: number; pageSize: number; items: CoachReport[] };
};

/** Queue #490 (TDE v2 part 2) — why the TDE recommended a visit. */
export type VisitReason = "escalate_coach" | "severe_slip" | "inactive" | "new_focus" | "no_hitl" | "low_confidence";

/** One visit the TDE recommended: a row of the visit ledger, for a teacher in HER patch. */
export type VisitRec = {
  id: string;
  teacherExtId: string;
  name: string;
  schoolName: string | null;
  schoolExtId: string | null;
  reason: VisitReason;
  reasons: VisitReason[];
  dueOn: string;
  openedOn: string;
  overdue: boolean;
};

/** GET /coach/visit-recs: `{ on: false }` for every leader the tde_visits switch does not show (the app then keeps its old lists and order). */
export type VisitRecs = { on: false } | { on: true; rows: VisitRec[]; order: string[]; mode: string };

export type PeopleData = { teachers: CoachTeacher[]; schools: CoachSchool[] };
export type SchoolData = { school: CoachSchool; teachers: CoachTeacher[] };

/** One school found by the Add a school search; `alreadyMine` = already on her list. */
export type SchoolHit = { schoolExtId: string; name: string | null; emis: string | null; alreadyMine: boolean };

/**
 * What adding a number to one of her schools will do (the /observe planAdd): `new` = nobody on record yet (a name is
 * needed), `move` = on record at another school (or none) and comes here, `already_here` = nothing to change.
 */
export type TeacherPlan = {
  outcome: "new" | "move" | "already_here";
  phone: string | null;
  name: string | null;
  isPrincipal: boolean;
  fromSchoolName: string | null;
  toSchoolName: string | null;
};
export type TeacherData = {
  teacher: CoachTeacher;
  /** bd-o15qnr.10 — `open`: 'observe' = her own portal observation's page, 'report' = the v2 report, null = nothing to open. */
  history: { id: string; date: string | null; kind: "HITL" | "DC"; score: number | null; step?: string | null; open?: "observe" | "report" | null }[];
  nextVisit: CoachVisit | null;
};
/** bd-o15qnr.9 — her latest HITL visit, for the Visit page's Last visit row. */
export type LastVisit = {
  id?: string | null;
  date: string | null;
  score: number | null;
  step?: ReportStep;
  byMe?: boolean;
  observerName?: string | null;
  /** Started in the portal, so it opens in the portal's observation view. */
  portal?: boolean;
};
export type VisitData = { visit: CoachVisit; teacher: CoachTeacher | null; lastVisit: LastVisit | null };

/** bd-o15qnr.10 — one sent HITL report, read-only (GET /coach/observation/:id). */
export type ObservationReport = {
  id: string;
  date: string | null;
  /** bd-o15qnr.19 — where it stands, from the session row (draft · talk · analysing · sent). */
  step?: ReportStep;
  /** Her own observation started in the portal: the portal can take it through each step. */
  portal?: boolean;
  mine?: boolean;
  /** bd-f5a245 — stopped because she cancelled it (the page keeps "Observation stopped"); a failed one is false. */
  cancelled?: boolean;
  /** The Digital Coach's score, before her check too. */
  dcScore?: number | null;
  audioUrl?: string | null;
  score: number | null;
  summary: string | null;
  /** bd-f5a245 — schoolExtId: a stopped visit's "Upload again" books the same teacher at the same school. */
  teacher: { name: string; teacherExtId: string | null; schoolName: string | null; schoolExtId?: string | null };
  observer: { self: boolean; name: string | null };
  sentAt: string | null;
  caption: string | null;
  imageUrl: string | null;
  /** bd-pni007 — an FDE visit's block (shown instead of the score); null for every other observation. */
  obs612?: Obs612Summary | null;
};

/**
 * bd-jphyet (queue #474) — the pre-visit brief, as the bot builds it (the same builder as the WhatsApp Flow's BRIEF
 * screen). Every line is already in the coach's language; `focus_text` is '' unless the teacher is on the Skills
 * Development focus ("Working on <Skill> since <Date>"). Bands, never a number.
 */
export type VisitBrief = {
  lang: string; rtl: boolean; teacher_name: string; subtitle: string;
  focus_text: string; strength_text: string; growth_text: string;
  moves_intro: string; moves: string[]; trend_text: string; debrief_reminder: string; guidance_text: string;
  firstVisit: boolean; noData: boolean;
  /** The hook for the focus variant of the moves (#472): which focus the teacher is on. Null for everyone else. */
  focus: { indicator: string; source: 'engine' | 'sd_focus_row' } | null;
};

/** Is this person one of her teachers, for a count, an average or a teachers list? One rule for every coach screen. */
export const countsAsTeacher = (t: Pick<CoachTeacher, 'isPrincipal' | 'teaches'>): boolean => !t.isPrincipal || t.teaches === true;
