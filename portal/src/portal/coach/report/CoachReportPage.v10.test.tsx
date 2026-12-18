import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "i18next";

vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: { children: unknown }) => <div>{children as never}</div> }));
vi.mock("../CoachGate", () => ({ default: ({ children }: { children: unknown }) => <>{children as never}</> }));
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { firstName: "Test", role: "coach" }, loading: false }) }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
const getCoachReport = vi.fn();
vi.mock("./api", async (orig) => ({ ...(await orig<typeof import("./api")>()), getCoachReport: (id: string) => getCoachReport(id), markOpened: async () => undefined, markSeen: async () => undefined, getReadyReports: async () => [] }));
vi.mock("../../services/api", async (orig) => {
  const real = await orig<typeof import("../../services/api")>();
  return { ...real, portal: { ...real.portal, getConfig: async () => ({}) }, language: { get: async () => ({ language: "en", locked: false }), set: async () => ({}) } };
});

import CoachReportPage from "./CoachReportPage";
import { ReportBodyView } from "./CoachReportPage";
import { COACH_REPORT_EN, COACH_REPORT } from "./copy";
import type { CoachReport } from "./api";

/**
 * Queue #498: the debrief report for a version-10 debrief. Ten behaviours in four parts (Connect, Strength, One improvement,
 * Next step) then "all through"; a grey box when a behaviour does not apply (first visit) or was not shown; a "New" tag and
 * a note on the ones that do not count yet; the count is counted behaviours only; under "Not scored" the classroom
 * management line beside the lesson plan block. An old debrief keeps its eight and says so.
 */
const ID = "44444444-4444-4444-8444-444444444444";
const both = (en: string, ur: string) => ({ en, ur });
const G = {
  connect: both("Connect", "بات کا آغاز"), strength: both("Strength", "خوبی"), improvement: both("One improvement", "ایک بہتری"),
  next_step: both("Next step", "اگلا قدم"), all_through: both("All through", "پوری گفتگو میں"),
};
const m = (key: string, group: keyof typeof G, name: [string, string], done: boolean | null, extra: Record<string, unknown> = {}) => ({
  key, group, groupName: G[group], name: both(name[0], name[1]), done, isNew: false, counted: done !== null, na: null, ...extra,
});
const REPORT: CoachReport = {
  id: ID, version: 10,
  header: { teacher: "Ms. Sadia", grade: "3", subject: "Maths", topic: null, at: new Date().toISOString() },
  harmful: false, concern: null,
  groups: (Object.keys(G) as (keyof typeof G)[]).map((k) => ({ key: k, name: G[k], keys: [] })),
  marks: [
    m("teacher_own_reflection", "connect", ["Teacher’s reflection", "استاد کا اپنا جائزہ"], true, { isNew: true, counted: false }),
    m("reviewed_last_step", "connect", ["Last step review", "پچھلے قدم کا جائزہ"], null, { isNew: true, counted: false, na: "not_applicable" }),
    m("specific_praise", "strength", ["Specific praise", "مخصوص تعریف"], true),
    m("anchored_in_real_moment", "strength", ["Real moment", "سبق کے لمحے کا حوالہ"], true),
    m("one_improvement_only", "improvement", ["One improvement", "صرف ایک بہتری"], true),
    m("reached_the_cause", "improvement", ["Reaching the cause", "وجہ تک پہنچنا"], false, { isNew: true, counted: false }),
    m("teacher_own_step", "next_step", ["Teacher’s own step", "استاد کا اپنا اگلا قدم"], false),
    m("prepared_next_step", "next_step", ["Preparing next step", "اگلے قدم کی تیاری"], null, { na: "not_shown", counted: false }),
    m("question_before_advice", "all_through", ["Question first", "پہلے سوال، پھر مشورہ"], true),
    m("moves_not_teacher", "all_through", ["Moves, not person", "تدریس پر بات، ذات پر نہیں"], true),
  ],
  done: 5, total: 6, respectHeld: true,
  did: [{ key: "specific_praise", name: both("Specific praise", "مخصوص تعریف"), line: "\"آپ نے\"" }],
  missed: [{ key: "teacher_own_step", name: both("Teacher’s own step", "استاد کا اپنا اگلا قدم"), line: null, why: both("Own words stick.", "اپنے الفاظ") }],
  focus: { key: "teacher_own_step", move: "", why: null, tryLine: { en: "“Next time, what will you do differently?”", ur: "\"اگلی بار؟\"" } },
  lessonPlan: null,
  notScored: { lessonPlan: null, classroomManagement: false },
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={[`/portal/coach/report/${ID}`]}>
      <Routes><Route path="/portal/coach/report/:id" element={<CoachReportPage />} /></Routes>
    </MemoryRouter>,
  );
}

beforeAll(async () => { if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} }); });
beforeEach(async () => {
  await act(async () => { await i18n.changeLanguage("en"); });
  getCoachReport.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("a version-10 debrief report", () => {
  it("groups the ten behaviours in four parts then all through, counted behaviours only in the count", async () => {
    getCoachReport.mockResolvedValue(REPORT);
    renderPage();
    const marks = await screen.findByTestId("report-marks");
    const heads = within(marks).getAllByTestId("v10-group").map((g) => g.getAttribute("data-group"));
    expect(heads).toEqual(["connect", "strength", "improvement", "next_step", "all_through"]);
    expect(within(marks).getAllByTestId("behaviour-box")).toHaveLength(10);
    expect(marks.textContent).toContain("Your 10 behaviours");
    expect(marks.textContent).toContain("5 of 6");
    expect(screen.getByTestId("report-hero").textContent).toContain("5/6");
    expect(within(marks).getByText("Connect")).toBeTruthy();
    expect(within(marks).getByText("All through")).toBeTruthy();
  });

  it("a grey box for first visit and for not shown; a New tag and the note on the new ones", async () => {
    getCoachReport.mockResolvedValue(REPORT);
    renderPage();
    const marks = await screen.findByTestId("report-marks");
    const boxes = within(marks).getAllByTestId("behaviour-box");
    const by = (k: string) => boxes.find((b) => b.getAttribute("data-key") === k)!;
    expect(by("reviewed_last_step").getAttribute("data-mark")).toBe("na");
    expect(by("reviewed_last_step").textContent).toContain("First visit");
    expect(by("prepared_next_step").getAttribute("data-mark")).toBe("na");
    expect(by("prepared_next_step").textContent).toContain("Not shown");
    expect(by("specific_praise").getAttribute("data-mark")).toBe("done");
    expect(by("teacher_own_step").getAttribute("data-mark")).toBe("missed");
    expect(by("teacher_own_reflection").textContent).toContain("New");
    expect(by("specific_praise").textContent).not.toContain("New");
    expect(marks.textContent).toContain("New behaviours show but do not count yet.");
  });

  it("Not scored: classroom management says discussed or not; no talk-time anywhere", async () => {
    getCoachReport.mockResolvedValue(REPORT);
    renderPage();
    const ns = await screen.findByTestId("report-not-scored");
    expect(ns.textContent).toContain("Not scored");
    expect(ns.textContent).toContain("Classroom management");
    expect(ns.textContent).toContain("Not discussed");
    expect(document.body.textContent).not.toMatch(/talk(ed)? (time|less)/i);
  });

  it("a tap goes to that behaviour's entry; the next focus carries its Try line", async () => {
    getCoachReport.mockResolvedValue(REPORT);
    renderPage();
    const marks = await screen.findByTestId("report-marks");
    fireEvent.click(within(marks).getAllByTestId("behaviour-box").find((b) => b.getAttribute("data-key") === "teacher_own_step")!);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(screen.getByTestId("report-try").textContent).toContain("Next time, what will you do differently?");
  });

  it("the same page in Urdu, from the same payload", async () => {
    await act(async () => { await i18n.changeLanguage("ur"); });
    getCoachReport.mockResolvedValue(REPORT);
    renderPage();
    const marks = await screen.findByTestId("report-marks");
    expect(marks.textContent).toContain("بات کا آغاز");
    expect(marks.textContent).toContain("استاد کا اپنا جائزہ");
    expect(marks.textContent).toContain(COACH_REPORT.ur.v10New);
    expect(marks.textContent).toContain(COACH_REPORT.ur.v10FirstVisit);
  });

  it("the v7 layout groups them too", () => {
    render(<MemoryRouter><ReportBodyView report={REPORT} C={COACH_REPORT.en} lang="en" v7 /></MemoryRouter>);
    expect(screen.getAllByTestId("behaviour-box")).toHaveLength(10);
    expect(screen.getAllByTestId("v10-group")).toHaveLength(5);
    expect(screen.getByTestId("report-not-scored")).toBeTruthy();
  });

  it("an old debrief keeps its eight and says so; a version-less payload shows no label", () => {
    const old: CoachReport = { ...REPORT, version: 8, groups: undefined, notScored: undefined,
      marks: [{ key: "opened_with_specific_praise", done: true, name: both("Specific praise", "مخصوص تعریف") }], done: 1, total: 8 };
    const { unmount } = render(<MemoryRouter><ReportBodyView report={old} C={COACH_REPORT.en} lang="en" /></MemoryRouter>);
    expect(screen.getByTestId("report-old-version").textContent).toContain(COACH_REPORT_EN.v10OldVersion);
    expect(screen.queryAllByTestId("v10-group")).toHaveLength(0);
    unmount();
    render(<MemoryRouter><ReportBodyView report={{ ...old, version: undefined }} C={COACH_REPORT.en} lang="en" /></MemoryRouter>);
    expect(screen.queryByTestId("report-old-version")).toBeNull();
  });

  it("the harm path draws the concern only, no boxes", () => {
    const h: CoachReport = { ...REPORT, harmful: true, marks: [], total: 0, done: 0, concern: { what_happened: "w", why_it_matters: "y", instead: "i" } };
    render(<MemoryRouter><ReportBodyView report={h} C={COACH_REPORT.en} lang="en" /></MemoryRouter>);
    expect(screen.getByTestId("report-concern")).toBeTruthy();
    expect(screen.queryAllByTestId("behaviour-box")).toHaveLength(0);
  });
});
