import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, within, fireEvent } from "@testing-library/react";
import i18n from "i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: any) => <div>{children}</div> }));
vi.mock("../CoachGate", () => ({ default: ({ children }: any) => <>{children}</> }));
// These are the pages as the full coach app draws them, with Schedule and Observe in it: Schedule a visit, and a HITL
// row opening its observation. While those are not in the coach app, the same pages leave both out
// (people/schoolsReady.test.tsx).
vi.mock("../training/appReady", async (orig) => ({ ...(await orig<Record<string, unknown>>()), coachFeatureReady: () => true }));
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { firstName: "Hataf", role: "coach", phoneNumber: "923001234567" }, loading: false }) }));
vi.mock("../../services/api", () => ({
  coach: { getPeople: vi.fn(), getSchool: vi.fn(), getTeacher: vi.fn(), getPending: vi.fn(() => Promise.resolve({ waiting: 0, ids: [] })) },
  language: { get: vi.fn(() => new Promise(() => {})), set: vi.fn() },
}));
import { coach } from "../../services/api";
import CoachPeople from "./CoachPeople";
import CoachSchool from "./CoachSchool";
import CoachTeacher from "./CoachTeacher";
import { PEOPLE_UR as U } from "../people/copy";

/**
 * bd-o15qnr — Schools & teachers: one page, Teachers | Schools tabs, numbers
 * only (no "Due", "Done" labels) → a school → its teachers → a teacher.
 */
const C = coach as any;
/** A row's title: the kit's HistoryRow title (the first one in the element). */
const titleOf = (el: Element) => el.querySelector("[data-history-row] .font-semibold.leading-\\[1\\.3\\]")?.textContent;
const T = (name: string, extra: Record<string, unknown>) => ({
  teacherExtId: extra.teacherExtId || "923001110000", name, phone: extra.teacherExtId || "923001110000", schoolName: "IMSG I-10/1",
  schoolExtId: "niete:110", emis: "110", hitl: 0, dc: 0, avgHitl: null, daysSinceVisit: null, daysSinceTraining: null, ...extra,
});
const PEOPLE = {
  success: true,
  teachers: [
    T("Ayesha Bibi", { teacherExtId: "923001110001", hitl: 3, dc: 7, avgHitl: 61, daysSinceVisit: 22, daysSinceTraining: 12 }),
    T("Sadia Noor", { teacherExtId: "923001110005", schoolName: "IMCB G-9/4", schoolExtId: "niete:494", emis: "494", hitl: 1, avgHitl: 49, daysSinceVisit: 41, daysSinceTraining: 64 }),
    T("Farah Naz", { teacherExtId: "923001110003", schoolName: "IMSG G-6/2", schoolExtId: "niete:620", emis: "620", dc: 2 }),
    T("Sana Gul", { teacherExtId: "923001110008", hitl: 1, avgHitl: 70, daysSinceVisit: 30, daysSinceTraining: 3 }),
    T("Zoya Ali", { teacherExtId: "923001110009", hitl: 1, avgHitl: 80, daysSinceVisit: 4, daysSinceTraining: 3 }),
  ],
  schools: [
    { schoolExtId: "niete:110", emis: "110", name: "IMSG I-10/1", teachers: 6, visits: 9, daysSinceVisit: 0, avgHitl: 66 },
    { schoolExtId: "niete:494", emis: "494", name: "IMCB G-9/4", teachers: 8, visits: 1, daysSinceVisit: 41, avgHitl: 58 },
    { schoolExtId: "niete:620", emis: "620", name: "IMSG G-6/2", teachers: 6, visits: 0, daysSinceVisit: null, avgHitl: null },
  ],
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/portal/coach/people" element={<CoachPeople />} />
        <Route path="/portal/coach/school/:emis" element={<CoachSchool />} />
        <Route path="/portal/coach/teacher/:ext" element={<CoachTeacher />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  C.getPeople.mockResolvedValue(PEOPLE);
});

describe("Teachers tab: grouped by school", () => {
  it("one card per school, most overdue school first; the first opens in place, the rest are closed", async () => {
    renderAt("/portal/coach/people?tab=teachers");
    const groups = await screen.findAllByTestId("school-group");
    expect(groups.map((g) => titleOf(g))).toEqual(["IMSG G-6/2", "IMCB G-9/4", "IMSG I-10/1"]);
    const toggles = groups.map((g) => within(g).getByTestId("school-toggle"));
    expect(toggles.map((t) => t.getAttribute("aria-expanded"))).toEqual(["true", "false", "false"]);
    expect(within(groups[0]).getByText("1 teacher")).toBeInTheDocument();
    expect(within(groups[2]).getByText("3 teachers")).toBeInTheDocument();
    expect(within(groups[1]).queryByTestId("teacher-row")).toBeNull();
  });

  it("a school opens in place: two teachers, then Show all N reveals the rest; no search, no school filter", async () => {
    renderAt("/portal/coach/people?tab=teachers");
    const groups = await screen.findAllByTestId("school-group");
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByPlaceholderText("Name or phone")).toBeNull();
    expect(screen.queryByLabelText("School")).toBeNull();
    const imsg = groups[2];
    fireEvent.click(within(imsg).getByTestId("school-toggle"));
    expect(within(imsg).getByTestId("school-toggle")).toHaveAttribute("aria-expanded", "true");
    const rows = within(imsg).getAllByTestId("teacher-row");
    expect(rows.map((r) => titleOf(r))).toEqual(["Sana Gul", "Ayesha Bibi"]);
    expect(rows[1].querySelector("a")).toHaveAttribute("href", "/portal/coach/teacher/923001110001");
    expect(rows[1]).toHaveTextContent("Last visit 22d");
    fireEvent.click(within(imsg).getByRole("button", { name: "Show all 3" }));
    expect(within(imsg).getAllByTestId("teacher-row")).toHaveLength(3);
    expect(within(imsg).queryByRole("button", { name: /Show all/ })).toBeNull();
  });

  it("Coach score (avg.) sorts the teachers inside a school and the schools by their first teacher", async () => {
    renderAt("/portal/coach/people?tab=teachers");
    await screen.findAllByTestId("school-group");
    fireEvent.click(screen.getByRole("radio", { name: "Coach score (avg.)" }));
    const groups = screen.getAllByTestId("school-group");
    expect(groups.map((g) => titleOf(g))).toEqual(["IMCB G-9/4", "IMSG I-10/1", "IMSG G-6/2"]);
  });

  // bd-17v39c.4.15 (queue #44) — the Teachers tab stays the directory a coach searches, so the principal stays in it, with
  // a small "Principal" tag; a teacher's row carries none.
  it("a principal stays in the directory with a small Principal tag; a teacher's row has none", async () => {
    C.getPeople.mockResolvedValue({ ...PEOPLE, teachers: PEOPLE.teachers.map((t) => (t.name === "Ayesha Bibi" ? { ...t, isPrincipal: true } : t)) });
    renderAt("/portal/coach/people?tab=teachers");
    const groups = await screen.findAllByTestId("school-group");
    const imsg = groups[2];
    fireEvent.click(within(imsg).getByTestId("school-toggle"));
    const rows = within(imsg).getAllByTestId("teacher-row");
    const ayesha = rows.find((r) => titleOf(r) === "Ayesha Bibi")!;
    const sana = rows.find((r) => titleOf(r) === "Sana Gul")!;
    expect(within(ayesha).getByText("Principal")).toBeInTheDocument();
    expect(within(sana).queryByText("Principal")).toBeNull();
  });

  // bd-17v39c.4.16 (queue #47, Q1 yes) — the principal's row stays, but the school's "N teachers" and the tab's own number
  // count teachers only, so the Teachers tab agrees with the Schools tab and the School card.
  it("the school's header and the tab number count teachers only; the principal's row stays", async () => {
    C.getPeople.mockResolvedValue({ ...PEOPLE, teachers: PEOPLE.teachers.map((t) => (t.name === "Ayesha Bibi" ? { ...t, isPrincipal: true } : t)) });
    renderAt("/portal/coach/people?tab=teachers");
    const groups = await screen.findAllByTestId("school-group");
    const imsg = groups.find((g) => g.getAttribute("data-school") === "niete:110")!;
    // Ayesha (principal), Sana and Zoya: 2 teachers
    expect(imsg).toHaveTextContent("2 teachers");
    expect(imsg).not.toHaveTextContent("3 teachers");
    const tab = screen.getAllByTestId("tab").find((t) => t.textContent?.startsWith("Teachers"))!;
    expect(tab).toHaveTextContent(/^Teachers4$/);
    fireEvent.click(within(imsg).getByTestId("school-toggle"));
    fireEvent.click(within(imsg).getByRole("button", { name: /show all/i }));
    expect(within(imsg).getAllByTestId("teacher-row").map((r) => titleOf(r))).toContain("Ayesha Bibi");
  });

  it("where principals teach (the server says teaches), the header and the tab number count them, tag and all", async () => {
    C.getPeople.mockResolvedValue({ ...PEOPLE, teachers: PEOPLE.teachers.map((t) => (t.name === "Ayesha Bibi" ? { ...t, isPrincipal: true, teaches: true } : t)) });
    renderAt("/portal/coach/people?tab=teachers");
    const groups = await screen.findAllByTestId("school-group");
    expect(groups.find((g) => g.getAttribute("data-school") === "niete:110")!).toHaveTextContent("3 teachers");
    const tab = screen.getAllByTestId("tab").find((t) => t.textContent?.startsWith("Teachers"))!;
    expect(tab).toHaveTextContent(/^Teachers5$/);
  });
});

// Where principals are shown apart the server sends daysSincePrincipalVisit for a teacher her principal has visited: a
// principal's visit is no coach visit, and "No visits yet" would be untrue.
describe("Teachers tab: a principal's visit is named beside the coach's", () => {
  const G = { schoolExtId: "niete:110", emis: "110" };
  const FOUR = [
    T("Only Principal", { ...G, teacherExtId: "923001110021", daysSincePrincipalVisit: 2 }),
    T("Nobody Yet", { ...G, teacherExtId: "923001110022" }),
    T("Both Came", { ...G, teacherExtId: "923001110023", daysSinceVisit: 2, daysSincePrincipalVisit: 1 }),
    T("Coach Only", { ...G, teacherExtId: "923001110024", daysSinceVisit: 4 }),
  ];
  const lines = async (showAll: string) => {
    C.getPeople.mockResolvedValue({ ...PEOPLE, teachers: FOUR });
    renderAt("/portal/coach/people?tab=teachers");
    const group = await screen.findByTestId("school-group");
    fireEvent.click(within(group).getByRole("button", { name: showAll }));
    return Object.fromEntries(within(group).getAllByTestId("teacher-row").map((r) => [
      titleOf(r), (r.querySelector(".text-\\[13px\\]")?.textContent || "").replace(/[\u2066\u2069]/g, ""),
    ]));
  };

  it("principal only, both, coach only, nobody", async () => {
    expect(await lines("Show all 4")).toEqual({
      "Only Principal": "No coach visits yet · Principal visit 2d",
      "Both Came": "Coach visit 2d · Principal visit 1d",
      "Coach Only": "Last visit 4d",
      "Nobody Yet": "No visits yet",
    });
  });

  it("days since visit stays the coaches' alone: a teacher only her principal visited sorts with the unvisited", async () => {
    expect(Object.keys(await lines("Show all 4"))).toEqual(["Only Principal", "Nobody Yet", "Coach Only", "Both Came"]);
  });
});

describe("Schools tab", () => {
  it("least visited first; visits, days since, teachers, average — and each opens its school", async () => {
    renderAt("/portal/coach/people?tab=schools");
    const cards = await screen.findAllByTestId("school-card");
    expect(cards.map((c) => titleOf(c))).toEqual(["IMSG G-6/2", "IMCB G-9/4", "IMSG I-10/1"]);
    expect(cards[1]).toHaveTextContent("41d");
    expect(cards[1].querySelector("a")).toHaveAttribute("href", "/portal/coach/school/494");
    fireEvent.click(screen.getByRole("radio", { name: "Most visited" }));
    expect(screen.getAllByTestId("school-card")[0].querySelector("[data-history-row] .font-semibold.leading-\\[1\\.3\\]")).toHaveTextContent("IMSG I-10/1");
  });

  it("no search box; sort chips; a legend for the visit-status chips", async () => {
    renderAt("/portal/coach/people?tab=schools");
    await screen.findAllByTestId("school-card");
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByPlaceholderText("School name")).toBeNull();
    for (const t of ["Least visited", "Most visited", "Days since visit"]) expect(screen.getByRole("radio", { name: t })).toBeInTheDocument();
    const legend = screen.getByTestId("visit-legend");
    for (const t of ["Over 30 days, or none", "8 to 30 days", "Within a week"]) expect(within(legend).getByText(t)).toBeInTheDocument();
  });

  it("each row's visit status is a chip in a status tone: amber none or over 30 days, grey 8-30, green within a week", async () => {
    C.getPeople.mockResolvedValue({ ...PEOPLE, schools: [
      ...PEOPLE.schools,
      { schoolExtId: "niete:700", emis: "700", name: "IMCG F-7/2", teachers: 7, visits: 4, daysSinceVisit: 3, avgHitl: 70 },
      { schoolExtId: "niete:701", emis: "701", name: "IMSG E-7/1", teachers: 7, visits: 4, daysSinceVisit: 21, avgHitl: 70 },
    ] });
    renderAt("/portal/coach/people?tab=schools");
    const cards = await screen.findAllByTestId("school-card");
    const chipOf = (name: string) => {
      const card = cards.find((c) => titleOf(c) === name) as HTMLElement;
      return card.querySelector("[data-chip]") as HTMLElement;
    };
    expect(chipOf("IMSG G-6/2")).toHaveTextContent("No visits yet");
    expect(chipOf("IMSG G-6/2").className).toMatch(/#fef3c7/);
    expect(chipOf("IMCB G-9/4")).toHaveTextContent("41 days ago");
    expect(chipOf("IMCB G-9/4").className).toMatch(/#fef3c7/);
    expect(chipOf("IMSG E-7/1")).toHaveTextContent("21 days ago");
    expect(chipOf("IMSG E-7/1").className).toMatch(/#f3f4f6/);
    expect(chipOf("IMCG F-7/2")).toHaveTextContent("3 days ago");
    expect(chipOf("IMCG F-7/2").className).toMatch(/#eaf6ef/);
    expect(chipOf("IMSG I-10/1")).toHaveTextContent("Today");
    expect(chipOf("IMSG I-10/1").className).toMatch(/#eaf6ef/);
  });

  it("a long school name wraps in full; it is never cut with an ellipsis", async () => {
    C.getPeople.mockResolvedValue({ ...PEOPLE, schools: [
      { schoolExtId: "niete:1", emis: "1", name: "Federal Government Girls Secondary School Tarlai", teachers: 31, visits: 0, daysSinceVisit: null, avgHitl: null },
    ] });
    renderAt("/portal/coach/people?tab=schools");
    const card = await screen.findByTestId("school-card");
    expect(within(card).getByText("Federal Government Girls Secondary School Tarlai")).toBeInTheDocument();
    // the kit's wrapTitle: the whole name, never clamped to two lines
    expect(within(card).getByText("Federal Government Girls Secondary School Tarlai").className).not.toMatch(/line-clamp|truncate|ellipsis/);
  });

  it("the tabs switch between the two lists", async () => {
    renderAt("/portal/coach/people?tab=teachers");
    await screen.findAllByTestId("school-group");
    fireEvent.click(screen.getByRole("link", { name: /Schools/ }));
    expect(await screen.findAllByTestId("school-card")).toHaveLength(3);
  });
});

describe("School and Teacher", () => {
  it("a school: its numbers and its teachers; Schedule visit here", async () => {
    C.getSchool.mockResolvedValue({ success: true, school: PEOPLE.schools[0], teachers: [PEOPLE.teachers[0]] });
    renderAt("/portal/coach/school/110");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("IMSG I-10/1");
    expect(screen.getByText("Ayesha Bibi").closest("a")).toHaveAttribute("href", "/portal/coach/teacher/923001110001");
    expect(screen.getByRole("link", { name: /Schedule visit here/ })).toHaveAttribute("href", "/portal/coach/new-visit?school=niete%3A110");
    // the kit's KpiTiles: visits, since visit, average, teachers
    for (const g of ["9 Visits · last 3 months", "0d Since visit", "66% Coach score (avg.)", "6 Teachers"]) expect(screen.getByRole("group", { name: g })).toBeInTheDocument();
  });

  // bd-17v39c.4.15 — the school's page (the School card switched off) tags its principal the same way.
  it("a school's page tags its principal", async () => {
    C.getSchool.mockResolvedValue({ success: true, school: PEOPLE.schools[0], teachers: [{ ...PEOPLE.teachers[0], isPrincipal: true }, PEOPLE.teachers[3]] });
    renderAt("/portal/coach/school/110");
    await screen.findByRole("heading", { level: 1 });
    const cards = screen.getAllByTestId("teacher-card");
    const ayesha = cards.find((c) => c.textContent?.includes("Ayesha Bibi"))!;
    const sana = cards.find((c) => c.textContent?.includes("Sana Gul"))!;
    expect(within(ayesha).getByText("Principal")).toBeInTheDocument();
    expect(within(sana).queryByText("Principal")).toBeNull();
  });

  it("a teacher: average, counts, history with HITL and DC; Schedule visit goes to step 3", async () => {
    C.getTeacher.mockResolvedValue({
      success: true,
      teacher: PEOPLE.teachers[0],
      history: [
        { id: "h1", date: "2026-09-28T09:00:00Z", kind: "DC", score: 63 },
        { id: "h2", date: "2026-09-14T09:00:00Z", kind: "HITL", score: 61 },
      ],
      nextVisit: { id: "v2", scheduledFor: "2026-10-06", scheduledSlot: "11:30" },
    });
    renderAt("/portal/coach/teacher/923001110001");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Ayesha Bibi");
    expect(screen.getByTestId("avg-hitl")).toHaveTextContent("61%");
    const history = within(screen.getByTestId("history"));
    const kinds = history.getAllByTestId("history-avatar").map((a) => a.textContent);
    expect(kinds).toEqual(expect.arrayContaining(["HITL", "DC"]));
    expect(history.getByText("63%")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Schedule visit/ })).toHaveAttribute("href", "/portal/coach/new-visit?school=niete%3A110&teacher=923001110001");
    expect(screen.getByTestId("next-visit")).toHaveTextContent("Next visit");
    expect(within(screen.getByTestId("next-visit")).getByLabelText("11:30 AM")).toBeInTheDocument();
    // the counts: Courses done (never Modules), DC observations, Papers made, Lesson Plans opened
    for (const t of ["Coach observations", "Digital Coaching observations", "Papers made", "Lesson Plans opened", "Courses done", "Last training"]) expect(screen.getByText(t)).toBeInTheDocument();
    expect(screen.queryByText(/Modules done/)).toBeNull();
  });
});

describe("Urdu (right to left)", () => {
  const setLang = async (lng: string) => { if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} }); await act(async () => { await i18n.changeLanguage(lng); }); };
  beforeEach(async () => { await setLang("ur"); });
  afterEach(async () => { await setLang("en"); });

  it("Schools: title, tabs, sort, legend and chips are the Urdu words", async () => {
    renderAt("/portal/coach/people?tab=schools");
    await screen.findAllByTestId("school-card");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(U.title);
    expect(screen.getByRole("radio", { name: U.sortLeast })).toBeInTheDocument();
    expect(within(screen.getByTestId("visit-legend")).getByText(U.legendRecent)).toBeInTheDocument();
    expect(screen.getAllByTestId("school-card")[0]).toHaveTextContent(U.noVisitsYet);
    expect(screen.queryByText("Least visited")).toBeNull();
  });

  it("Teachers: groups, the teacher count and Show all in Urdu", async () => {
    renderAt("/portal/coach/people?tab=teachers");
    const groups = await screen.findAllByTestId("school-group");
    // the kit isolates numerals inside Urdu text (bidi egress)
    expect((groups[2].textContent || "").replace(/[\u2066\u2069]/g, "")).toContain(U.teachersN(3));
    fireEvent.click(within(groups[2]).getByTestId("school-toggle"));
    expect(within(groups[2]).getByRole("button", { name: U.showAllN(3) })).toBeInTheDocument();
  });

  it("Teachers: the coach's and the principal's visit in Urdu", async () => {
    C.getPeople.mockResolvedValue({ ...PEOPLE, teachers: [T("Only Principal", { daysSincePrincipalVisit: 2 }), T("Both Came", { teacherExtId: "923001110023", daysSinceVisit: 0, daysSincePrincipalVisit: 1 })] });
    renderAt("/portal/coach/people?tab=teachers");
    const text = ((await screen.findByTestId("school-group")).textContent || "").replace(/[\u2066\u2069]/g, "");
    expect(text).toContain(`${U.noCoachVisitsYet} · ${U.principalVisitDays(2)}`);
    expect(text).toContain(`${U.coachVisitDays(0)} · ${U.principalVisitDays(1)}`);
    expect(text).not.toContain(U.noVisitsYet);
  });

  it("a teacher: Courses done and the other counts in Urdu", async () => {
    C.getTeacher.mockResolvedValue({ success: true, teacher: PEOPLE.teachers[0], history: [], nextVisit: null });
    renderAt("/portal/coach/teacher/923001110001");
    await screen.findByRole("heading", { level: 1 });
    for (const t of [U.coursesDone, U.hitlVisits, U.dcObservations, U.papersMade, U.lpOpened]) expect(screen.getByText(t)).toBeInTheDocument();
  });
});
