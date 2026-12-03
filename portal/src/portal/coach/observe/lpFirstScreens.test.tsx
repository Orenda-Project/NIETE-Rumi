import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor, act } from "@testing-library/react";
import i18n from "i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("../observe/uploadOnly", () => ({ useUploadOnly: () => false, uploadOnlyOn: () => false }));
vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: any) => <div>{children}</div> }));
vi.mock("../CoachGate", () => ({ default: ({ children }: any) => <>{children}</> }));
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { firstName: "Hataf", role: "coach", phoneNumber: "923001234567" }, loading: false }) }));
vi.mock("../../services/api", () => ({
  coach: { getVisit: vi.fn() },
  leader: { cancelSchedule: vi.fn(), getObserveRecentPlans: vi.fn(async () => ({ plans: [] })), getObserveLessonQuestion: vi.fn(async () => ({ ask: false })) },
  portal: {},
}));
const sw = vi.hoisted(() => ({ lp: true, planOpen: true }));
vi.mock("./lpFirst", () => ({ useObserveLpFirst: () => sw.lp, observeLpFirstOn: () => sw.lp }));
vi.mock("../observe/lpFirst", () => ({ useObserveLpFirst: () => sw.lp, observeLpFirstOn: () => sw.lp }));
vi.mock("../../lib/lessonPlanSwitch", () => ({ useLessonPlanOpen: () => sw.planOpen, lessonPlanOpenOn: () => sw.planOpen }));
vi.mock("../../components/LessonPlanSheet", () => ({ default: ({ recording }: any) => <div data-testid="lesson-plan-sheet">{recording ? "recording" : "idle"}</div> }));
vi.mock("../../lib/useCoachRecording", () => ({
  useCoachRecording: (opts: { onStarted?: (id: string) => void }) => {
    opts.onStarted?.("rec-1");
    return { recording: true, paused: false, elapsed: 61000, level: 0.4, screenWentOff: false, micBlocked: false, togglePause: vi.fn(), finish: vi.fn(), elapsedNow: () => 61000 };
  },
}));
vi.mock("../../lib/recordingStore", () => ({ deleteRecording: vi.fn(async () => {}), latestUnsent: vi.fn(async () => null) }));

import { coach } from "../../services/api";
import CoachRecord from "../pages/CoachRecord";
import CoachVisit from "../pages/CoachVisit";
import { clearHeldClass, clearHeldPlan, setHeldPlan } from "../observePlan";

/**
 * bd-5ctcm4 (queue #375; the operator 3 Dec, V2b + section 3): with portal_observe_lp_first on, the visit page asks
 * the lesson plan before Start / Upload recording; the recording screen shows the plan as a card UNDER the recorder.
 */
const ID = "0d8a6d1c-1111-4c1c-9a1a-000000000007";
const VISIT = {
  success: true,
  visit: { id: ID, teacherName: "Ayesha Bibi", teacherExtId: "923001110001", schoolName: "IMSG I-10/1", schoolExtId: "niete:110", scheduledFor: "2026-12-03", scheduledSlot: "11:30", status: "upcoming", overdue: false },
  teacher: null, lastVisit: null,
};
const at = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/portal/coach/visit/:id/record" element={<CoachRecord />} />
      <Route path="/portal/coach/visit/:id" element={<CoachVisit />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(async () => {
  vi.clearAllMocks();
  sw.lp = true; sw.planOpen = true;
  clearHeldPlan(ID); clearHeldClass(ID);
  (coach as any).getVisit.mockResolvedValue(VISIT);
  if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} });
  await act(async () => { await i18n.changeLanguage("en"); });
});
afterEach(() => cleanup());

describe("the recording screen (section 3)", () => {
  it("switch on, plan chosen: the card is under the timer and the level meter, and opens over the recording", async () => {
    setHeldPlan(ID, { kind: "library", pick: { assetId: "a1" }, title: "Plants and their parts", sub: "x", lessonId: "g4_sci_ch2_seg1" });
    at(`/portal/coach/visit/${ID}/record`);
    const card = await screen.findByTestId("lesson-plan-card");
    expect(card).toHaveTextContent("Plants and their parts");
    const timer = screen.getByRole("timer");
    const meter = screen.getByTestId("level-meter");
    expect(timer.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(meter.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("lesson-plan-open")).toBeNull();
  });

  it("switch off: today's row above the timer, no card", async () => {
    sw.lp = false;
    setHeldPlan(ID, { kind: "library", pick: { assetId: "a1" }, title: "Plants", sub: "x", lessonId: "g4_sci_ch2_seg1" });
    at(`/portal/coach/visit/${ID}/record`);
    const row = await screen.findByTestId("lesson-plan-open");
    expect(screen.queryByTestId("lesson-plan-card")).toBeNull();
    expect(row.compareDocumentPosition(screen.getByRole("timer")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("the visit page", () => {
  it("switch on: the lesson plan is asked above Start recording and Upload recording", async () => {
    at(`/portal/coach/visit/${ID}`);
    const prep = await screen.findByTestId("observe-prepare");
    const start = await screen.findByRole("link", { name: /Start recording/ });
    expect(prep.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("switch off: nothing is asked, as today", async () => {
    sw.lp = false;
    at(`/portal/coach/visit/${ID}`);
    await screen.findByRole("link", { name: /Start recording/ });
    expect(screen.queryByTestId("observe-prepare")).toBeNull();
  });

  it("in Urdu the section is Urdu", async () => {
    await act(async () => { await i18n.changeLanguage("ur"); });
    at(`/portal/coach/visit/${ID}`);
    await waitFor(() => expect(screen.getByTestId("observe-prepare")).toHaveTextContent("لیسن پلان"));
    await act(async () => { await i18n.changeLanguage("en"); });
  });
});
