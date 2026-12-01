import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import i18n from "i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/**
 * bd-0kkp3i (queue #338, the operator 1 Dec: "add the following subjects for grade 11 and 12: Education and
 * Tarjuma-tul-Quran ... We do not have the book for these yet though. No LPs etc. Just for AI Coaching and HITL.") —
 * Check and send names the two for Grades 11-12 only, in the lesson-plan screen's own picker (and the dropdowns when the
 * switch is off). They have no book: they are added after the catalogue's subjects, never from it; the bot gets the
 * subject's key; the plans offered for the class are none (no plan is ever implied).
 */

vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: any) => <div>{children}</div> }));
vi.mock("../CoachGate", () => ({ default: ({ children }: any) => <>{children}</> }));
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { firstName: "Hataf", role: "coach", phoneNumber: "923001234567" }, loading: false }) }));
vi.mock("../../services/api", () => ({
  coach: { getVisit: vi.fn() },
  leader: { cancelSchedule: vi.fn(), getObserveRecentPlans: vi.fn(), getObserveLessonQuestion: vi.fn() },
  portal: {},
}));
const lp = vi.hoisted(() => ({ catalogue: vi.fn() }));
vi.mock("../../newui/lessons/lessonPlansApi", async (orig) => {
  const real = await orig<typeof import("../../newui/lessons/lessonPlansApi")>();
  return { ...real, lessonPlans: { ...real.lessonPlans, catalogue: lp.catalogue } };
});
vi.mock("../../lib/coachObserve", async (orig) => ({ ...(await orig<typeof import("../../lib/coachObserve")>()), sendObservation: vi.fn() }));
vi.mock("../../lib/recordingStore", () => ({ deleteRecording: vi.fn(async () => {}), latestUnsent: vi.fn(async () => null) }));
const flow = vi.hoisted(() => ({ on: true as boolean | null }));
vi.mock("../flow/useCoachFlowV2", async (orig) => ({ ...(await orig<object>()), useFlowV6: () => flow.on, useFlowV2: () => flow.on }));

import { coach, leader } from "../../services/api";
import { sendObservation } from "../../lib/coachObserve";
import CoachCheckSend from "./CoachCheckSend";
import CoachSending from "./CoachSending";
import { setDraft, clearDraft } from "../observeDraft";
import { resetSender } from "../observe/sender";
import { noticeTracker } from "../../teacher/notices/tracker";
import { COACH_OBSERVE_ROUTES, ObserveRoutesProvider } from "../observe/observeRoutes";

vi.setConfig({ testTimeout: 30_000 });
const C = coach as any;
const L = leader as any;
const send = sendObservation as any;
const VISIT_ID = "0d8a6d1c-1111-4c1c-9a1a-000000000040";
const VISIT = {
  success: true,
  visit: { id: VISIT_ID, teacherName: "Ayesha Bibi", teacherExtId: "923001110001", schoolName: "IMSG I-10/1", schoolExtId: "niete:110", scheduledFor: "2026-10-06", scheduledSlot: "11:30", status: "upcoming", overdue: false },
  teacher: null,
  lastVisit: null,
};
/** FICO-S on (production): every grade 6-12 asks its subject. */
const ASK = { ask: true, rubric: "fico_s", grades: [6, 7, 8, 9, 10, 11, 12], subjectGrades: [6, 7, 8, 9, 10, 11, 12], subjects: ["english", "urdu", "maths", "science", "social_studies", "islamiat", "computer", "other"] };
const subj = (...names: string[]) => names.map((name, i) => ({ key: `k${i}`, name }));
const CATALOGUE = {
  grades: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  byGrade: {
    1: subj("English", "Urdu", "Math"), 2: subj("English", "Urdu", "Math"), 3: subj("English", "Urdu", "Math", "General Science"),
    4: subj("English", "Urdu", "Math", "General Science"), 5: subj("English", "Urdu", "Math", "General Science"),
    6: subj("English", "Urdu", "Mathematics", "Science"), 7: subj("English", "Urdu", "Mathematics", "Science"), 8: subj("English", "Mathematics"),
    9: subj("Physics", "English"), 10: subj("Physics", "English"),
  },
};
const dl = (assetId: string, topic: string, grade: number | string, subject: string, day: string) =>
  ({ own: false, assetId, ownId: null, lessonId: null, topic, grade, subject, chapterNumber: null, downloadedAt: `2026-11-${day}T08:00:00Z` });
const RECENT = [
  dl("a1", "Ratios", 7, "Mathematics", "20"), dl("a2", "Nouns", 7, "English", "19"), dl("a3", "Describing words", 3, "english", "14"),
  dl("a4", "Halves", 3, "math", "13"), dl("a5", "Plants", 4, "General Science", "12"),
];
const PRINCIPAL_ROUTES = { ...COACH_OBSERVE_ROUTES, coachGate: false, showScores: false };

const renderCheck = (principal = false) => render(
  <ObserveRoutesProvider value={principal ? PRINCIPAL_ROUTES : COACH_OBSERVE_ROUTES}>
    <MemoryRouter initialEntries={[`/portal/coach/visit/${VISIT_ID}/check`]}>
      <Routes>
        <Route path="/portal/coach/visit/:id/check" element={<CoachCheckSend />} />
        <Route path="/portal/coach/visit/:id/sending" element={<CoachSending />} />
        <Route path="*" element={<div>elsewhere</div>} />
      </Routes>
    </MemoryRouter>
  </ObserveRoutesProvider>,
);
/** The picker's card, by what it says now: "Select grade and subject", or the pair picked ("Grade 7 · English"). */
const trigger = () => screen.findByRole("button", { name: /Select grade and subject|Grade \d+ · / }, { timeout: 8000 });
const pick = async (grade: number, subject: string) => {
  fireEvent.click(await trigger());
  const tray = await screen.findByRole("dialog", { name: "Select grade and subject" });
  fireEvent.click(within(tray).getByRole("radio", { name: new RegExp(`^Grade ${grade}\\b`) }));
  fireEvent.click(await within(tray).findByRole("button", { name: new RegExp(`Grade ${grade} · ${subject}`) }));
};

beforeEach(async () => {
  vi.clearAllMocks();
  noticeTracker.reset();
  resetSender();
  flow.on = true;
  if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} });
  await act(async () => { await i18n.changeLanguage("en"); });
  clearDraft(VISIT_ID);
  setDraft(VISIT_ID, { blob: new Blob(["x"], { type: "audio/webm" }), filename: "Observation.webm", durationMs: 2520000, recordingId: null, label: "Ayesha Bibi’s observation", sub: "42 min" });
  C.getVisit.mockResolvedValue(VISIT);
  L.getObserveRecentPlans.mockResolvedValue({ plans: RECENT });
  L.getObserveLessonQuestion.mockResolvedValue(ASK);
  lp.catalogue.mockResolvedValue(CATALOGUE);
  send.mockImplementation(() => new Promise(() => {}));
});
afterEach(() => { cleanup(); });


const ASK_NB = { ...ASK, extraSubjects: { "11": ["education", "tarjuma_tul_quran"], "12": ["education", "tarjuma_tul_quran"] } };
const openTray = async (grade: number) => {
  fireEvent.click(await screen.findByRole("button", { name: /Select grade and subject|Grade \d+ · |جماعت اور مضمون چنیں|جماعت \d+ · / }, { timeout: 8000 }));
  const tray = await screen.findByRole("dialog", { name: /Select grade and subject|جماعت اور مضمون چنیں/ });
  fireEvent.click(within(tray).getByRole("radio", { name: new RegExp(`^(Grade|جماعت) ${grade}\\b`) }));
  return tray;
};

describe("Check and send: Education and Tarjuma-tul-Quran for Grades 11-12 (no book)", () => {
  it("grade 11 Education: offered, picked, and sent as the key", async () => {
    L.getObserveLessonQuestion.mockResolvedValue(ASK_NB);
    renderCheck();
    await pick(11, "Education");
    expect(await screen.findByRole("button", { name: /Grade 11 · Education/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send observation" }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0][0].lesson).toEqual({ grade: 11, subject: "education" });
  });

  it("grade 12 Tarjuma-tul-Quran: sent as the key, and the principal's page is the same page", async () => {
    L.getObserveLessonQuestion.mockResolvedValue(ASK_NB);
    renderCheck(true);
    await pick(12, "Tarjuma-tul-Quran");
    fireEvent.click(screen.getByRole("button", { name: "Send observation" }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0][0].lesson).toEqual({ grade: 12, subject: "tarjuma_tul_quran" });
  });

  it("grades 9, 10 and 7 do not offer them (they are Grade 11-12 subjects)", async () => {
    L.getObserveLessonQuestion.mockResolvedValue(ASK_NB);
    renderCheck();
    for (const g of [7, 9, 10]) {
      const tray = await openTray(g);
      expect(within(tray).queryByRole("button", { name: /Education/ })).toBeNull();
      expect(within(tray).queryByRole("button", { name: /Tarjuma/ })).toBeNull();
      fireEvent.click(within(tray).getByRole("button", { name: /Close/ }));
    }
  });

  it("an older bot that names none: grade 11 is as before", async () => {
    renderCheck();
    const tray = await openTray(11);
    expect(within(tray).queryByRole("button", { name: /Education|Tarjuma/ })).toBeNull();
  });

  it("no book is implied: the plans offered for the class are none, and no plan is attached", async () => {
    L.getObserveLessonQuestion.mockResolvedValue(ASK_NB);
    renderCheck();
    await pick(11, "Education");
    fireEvent.click(await screen.findByText(/NIETE lesson plan/));
    const tray = await screen.findByRole("dialog");
    // the recent plans are Ayesha's (Maths, English …): none is a Grade 11 Education plan, so none is listed
    await waitFor(() => expect(L.getObserveRecentPlans).toHaveBeenCalled());
    expect(within(tray).queryByText("Ratios")).toBeNull();
    expect(within(tray).queryByText("Nouns")).toBeNull();
    expect(within(tray).queryByText("Plants")).toBeNull();
  });

  it("Urdu: the names are تعلیم and ترجمۃ القرآن", async () => {
    L.getObserveLessonQuestion.mockResolvedValue(ASK_NB);
    await act(async () => { await i18n.changeLanguage("ur"); });
    renderCheck();
    const tray = await openTray(12);
    expect(within(tray).getByRole("button", { name: /تعلیم/ })).toBeInTheDocument();
    expect(within(tray).getByRole("button", { name: /ترجمۃ القرآن/ })).toBeInTheDocument();
  });

  it("switch off (the dropdowns): grade 11 lists them before Other; grade 10 does not", async () => {
    flow.on = false;
    L.getObserveLessonQuestion.mockResolvedValue({ ...ASK_NB, rubric: "fde" });
    renderCheck();
    const choose = async (field: RegExp, option: string) => {
      fireEvent.click(await screen.findByRole("button", { name: field }, { timeout: 8000 }));
      fireEvent.click(within(await screen.findByRole("dialog")).getByText(option));
    };
    await choose(/^Class,/, "Grade 11");
    fireEvent.click(await screen.findByRole("button", { name: /^Subject,/ }));
    const dialog = await screen.findByRole("dialog");
    const names = within(dialog).getAllByRole("button").map((o) => (o.textContent || "").trim()).filter((t) => t && !/^Close/.test(t));
    expect(names.slice(-3)).toEqual(["Education", "Tarjuma-tul-Quran", "Other"]);
    fireEvent.click(within(dialog).getByText("Education"));
    fireEvent.click(screen.getByRole("button", { name: "Send observation" }));
    await waitFor(() => expect(send).toHaveBeenCalled());
    expect(send.mock.calls[0][0].lesson).toEqual({ grade: 11, subject: "education" });
  });
});
