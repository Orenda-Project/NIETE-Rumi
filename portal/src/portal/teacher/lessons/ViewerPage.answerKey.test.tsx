import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/**
 * bd-83qvad.1 — Answer key shows only for a plan the lesson list said has one. On NIETE prod (4 Dec) 233 of 3,289
 * grades 1-5 plans had a key, and 66 of 69 "not found" answers in 48h were Answer key taps on plans with none.
 *
 * (Setup copied from ViewerPage.slim.test.) The plan screen, option A (portal_lp_viewer_slim → features.lpViewerSlim). Off: today's viewer (the Start DC card,
 * the action buttons, the dock). On: one slim row (Observe · Answer key · Download) over the plan, the plan, then
 * Quiz this lesson after it. No dock, except pick's Use this plan.
 * bd-ain69z — no Send on WhatsApp on the plan screen in either layout, for ICT or GB plans (the operator, 22 Nov: "send to
 * whatsapp has been removed completely for ICT and GB"), whatever the template or features.lpWhatsappSend say.
 */
const env = vi.hoisted(() => ({ features: {} as Record<string, unknown>, leader: false, recording: false, canSend: true }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../../components/LessonPlanViewer", () => ({ default: () => <div data-testid="viewer" /> }));
vi.mock("../../lib/recordingSession", () => ({ useRecordingSession: () => (env.recording ? { active: true } : null) }));
vi.mock("./audience", () => ({ useLessonsLeader: () => env.leader }));
vi.mock("../../lib/useNewUi", () => ({
  peekConfig: () => ({ features: env.features }),
  readConfigShared: () => Promise.resolve({ features: env.features }),
}));
vi.mock("../../services/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

import api from "../../services/api";
import { resetShareAvailability } from "../share/api";
import { resetHomeMemo } from "../home/api";
import { ViewerPage } from "./ViewerPage";
import { LESSONS_VIEWER } from "./paths";
import { LESSONS_V2_COPY as C } from "./copy";
import { HOME_CARD_COPY } from "../home/copy";

const http = api as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };
// bd-83qvad.1 — a plan the list said has an answer key (the button shows only then; ViewerPage.answerKey.test).
const VIEW = { source: { lane: "k5", lessonId: "g1e8s6", assetKind: "lesson", answerKey: true }, title: "Sounds" };
const DC = { grade: 3, subject: "math" };

beforeEach(() => {
  vi.clearAllMocks();
  resetShareAvailability();
  resetHomeMemo();
  env.features = { teacherHomeCard: true };
  env.leader = false;
  env.recording = false;
  env.canSend = true;
  http.get.mockImplementation(async (url: string) => {
    if (url === "/share/availability") return { data: { kinds: { lesson: env.canSend } } };
    if (url === "/me/home") return { data: { success: true, quizHome: "/quiz/teacher/tok", order: [], card: null, scores: {} } };
    if (url.startsWith("/curriculum/lp/")) return { data: { available: true, url: "https://x.r2.cloudflarestorage.com/p.pdf" } };
    throw Object.assign(new Error("404"), { response: { status: 404 } });
  });
  http.post.mockResolvedValue({ status: 204 });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const open = (state: Record<string, unknown> = {}) => render(
  <MemoryRouter initialEntries={[{ pathname: LESSONS_VIEWER, state: { lessonPlan: VIEW, dc: DC, ...state } }]}>
    <Routes><Route path={LESSONS_VIEWER} element={<ViewerPage />} /></Routes>
  </MemoryRouter>,
);
const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

const NO_KEY = { source: { lane: "k5", lessonId: "g1e8s6", assetKind: "lesson" }, title: "Sounds" };

describe("Answer key only where the plan has one", () => {
  it.each([[false], [true]])("slim %s: a plan with no key has no Answer key; one with a key has it", async (slim) => {
    env.features = { teacherHomeCard: true, lpViewerSlim: slim };
    const a = open({ lessonPlan: NO_KEY });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByTestId("action-strip-key")).toBeNull();
    expect(screen.queryByRole("button", { name: new RegExp(C.answerKey) })).toBeNull();
    a.unmount();
    open();
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryAllByText(C.answerKey).length).toBeGreaterThan(0);
  });

  it("the thing to try is still asked for a plan with no key", async () => {
    open({ lessonPlan: NO_KEY });
    await waitFor(() => expect(http.get).toHaveBeenCalledWith("/teacher/thing-to-try", expect.anything()));
  });
});
