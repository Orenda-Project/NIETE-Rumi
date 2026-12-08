import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import i18n from "i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: any) => <div>{children}</div> }));
vi.mock("../CoachGate", () => ({ default: ({ children }: any) => <>{children}</> }));
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { firstName: "Hataf", role: "coach", phoneNumber: "923001234567" }, loading: false }) }));
vi.mock("../../services/api", () => ({
  coach: { getVisit: vi.fn(), getPending: vi.fn(), getSchedule: vi.fn(), getReports: vi.fn(), getHome: vi.fn() },
  leader: {
    cancelSchedule: vi.fn(), createSchedule: vi.fn(), getObserveRecentPlans: vi.fn(), getObserveLessonQuestion: vi.fn(),
    getObservation: vi.fn(), getTalkGuide: vi.fn(), retryTalk: vi.fn(), presignObserveUpload: vi.fn(), startTalk: vi.fn(),
  },
  portal: { uploadToR2: vi.fn() },
}));
vi.mock("../../lib/useChildTest", () => ({ useChildTest: vi.fn(() => false) }));
vi.mock("../../lib/useChildTestSa", () => ({ useChildTestSa: vi.fn(() => false) }));
vi.mock("../../lib/recordingSupport", () => ({
  canRecordHere: () => Promise.resolve(true),
  pickRecordingType: () => ({ mimeType: "audio/webm;codecs=opus", ext: ".webm" }),
}));
vi.mock("../../lib/keepAwake", () => ({ keepScreenOn: async () => async () => {} }));
vi.mock("fix-webm-duration", () => ({ default: vi.fn(async (blob: Blob) => blob) }));
vi.mock("../../lib/recordingBeat", () => ({
  RecordingHeart: class { sample() { return {}; } saved() {} event() {} flush() { return Promise.resolve(); } dispose() { return Promise.resolve(); } },
  cutOf: () => null,
  beatLink: (beat: Record<string, unknown>) => ({ ...beat }),
}));
// The phone's kept recordings (IndexedDB). latestUnsent honours `accept`; listKept is every one, newest first.
const kept = vi.hoisted(() => ({ list: [] as any[] }));
vi.mock("../../lib/recordingStore", () => ({
  deleteRecording: vi.fn(async () => {}),
  markFinished: vi.fn(async () => {}),
  createRecording: vi.fn(async () => {}),
  appendChunk: vi.fn(async () => {}),
  latestUnsent: vi.fn(async (accept?: (m: any) => boolean) => kept.list.find((r) => !accept || accept(r.meta)) ?? null),
  listKept: vi.fn(async () => kept.list.map((r) => ({ meta: r.meta, beats: r.beats.slice(-1) }))),
  readKept: vi.fn(async (id: string) => kept.list.find((r) => r.meta.id === id) ?? null),
  setLink: vi.fn(async (id: string, link: any) => { const r = kept.list.find((x) => x.meta.id === id); if (r) r.meta.link = link; }),
}));
vi.mock("./uploadOnly", async (orig) => ({ ...(await orig<typeof import("./uploadOnly")>()), useUploadOnly: () => false }));
vi.mock("../flow/useCoachFlowV2", async (orig) => ({ ...(await orig<typeof import("../flow/useCoachFlowV2")>()), useFlowV6: () => false, useFlowV2: () => false }));
vi.mock("../flow/track", () => ({ trackFlow: vi.fn() }));

import { coach, leader } from "../../services/api";
import CoachObserveToday from "../pages/CoachObserveToday";
import CoachHome from "../pages/CoachHome";
import { karachiDay } from "../time";
import { addDays } from "../../teacher/ui";
import { __resetKeptTell } from "./keptTell";

/**
 * bd-o15qnr.55 (queue #363; the operator 3 Dec: "lets keep those, hide them from the home page in 3 days, and auto delete
 * after 30 days") — an unlinked copy 3+ days old is off Needs you and Home, and listed under "On this phone · N" on Observe
 * (the list opens in place, each row says where the copy stands). A linked copy (Not sent, Paused) keeps today's rule.
 */
const C = coach as any;
const L = leader as any;
const DAY = 86_400_000;
const copy = (id: string, days: number, extra: Record<string, unknown> = {}, link: Record<string, unknown> | null = null) => {
  const at = Date.now() - days * DAY;
  kept.list.push({
    meta: { id, mimeType: "audio/webm;codecs=opus", startedAt: new Date(at).toISOString(), elapsedMs: 11 * 60_000, ext: ".webm", finished: true, ...(link ? { link } : {}), ...extra },
    blob: new Blob(["kept"], { type: "audio/webm" }), nextSeq: 10, parts: 1, beats: [{ t: at + 11 * 60_000, s: 9, st: "i" }],
  });
};
const renderAt = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/portal/coach" element={<CoachHome />} />
      <Route path="/portal/coach/observe" element={<CoachObserveToday />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(async () => {
  vi.clearAllMocks();
  kept.list = [];
  __resetKeptTell();
  (globalThis as any).fetch = vi.fn(async () => ({ ok: true, status: 204 }));
  window.localStorage.clear();
  if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} });
  await act(async () => { await i18n.changeLanguage("en"); });
  C.getPending.mockResolvedValue({ waiting: 0, ids: [] });
  C.getSchedule.mockResolvedValue({ success: true, from: karachiDay(), to: addDays(karachiDay(), 90), overdue: [], visits: [] });
  C.getReports.mockResolvedValue({ success: true, waiting: [], inProgress: [], all: { total: 0 } });
  C.getHome.mockResolvedValue({ success: true, home: { today: [], counts: { week: 0, overdue: 0, waiting: 0, inProgress: 0, teachers: 3, schools: 1 } } });
  L.getObserveLessonQuestion.mockResolvedValue({ ask: false });
});
afterEach(() => cleanup());

describe("Observe: unlinked copies by age", () => {
  it("under 3 days: a Needs you row (Recording, no teacher, the day, the length, Unlinked); no On this phone row", async () => {
    copy("rec-fresh", 1);
    renderAt("/portal/coach/observe");
    const needs = await screen.findByTestId("needs-you");
    const row = await within(needs).findByRole("button", { name: /Recording, no teacher/ });
    expect(row).toHaveTextContent("11 min");
    expect(row).toHaveTextContent("Unlinked");
    expect(screen.queryByTestId("on-this-phone")).toBeNull();
  });

  it("3 days and older: off Needs you, under 'On this phone · N'; the list opens in place and says where each stands", async () => {
    copy("rec-3d", 3);
    copy("rec-12d", 12, { uploaded: { key: "classroom_audio/u/2026-12/portal_x.webm", at: new Date().toISOString(), bytes: 5, told: true } });
    copy("rec-fresh", 1);
    renderAt("/portal/coach/observe");
    const needs = await screen.findByTestId("needs-you");
    await within(needs).findByRole("button", { name: /Recording, no teacher/ });
    expect(within(needs).getAllByRole("button", { name: /Recording, no teacher/ })).toHaveLength(1);
    const phone = await screen.findByTestId("on-this-phone");
    expect(phone).toHaveTextContent("On this phone");
    expect(phone).toHaveTextContent("2");
    expect(screen.queryByTestId("on-this-phone-list")).toBeNull();
    fireEvent.click(within(phone).getByRole("button", { name: /On this phone/ }));
    const list = await screen.findByTestId("on-this-phone-list");
    expect(list).toHaveTextContent("removed from this phone 30 days after recording");
    expect(within(list).getAllByRole("button", { name: /Recording, no teacher/ })).toHaveLength(2);
    expect(list).toHaveTextContent(/Saved · leaves/);
    expect(list).toHaveTextContent("Saving…");
  });

  it("a linked copy keeps today's rule whatever its age: still a Needs you row, never On this phone", async () => {
    copy("rec-linked", 20, {}, { kind: "obs", visitId: "0d8a6d1c-1111-4c1c-9a1a-000000000001", teacherExtId: "923001110001", teacherName: "Ayesha Bibi" });
    renderAt("/portal/coach/observe");
    const needs = await screen.findByTestId("needs-you");
    expect(await within(needs).findByText("Ayesha Bibi")).toBeInTheDocument();
    expect(screen.queryByTestId("on-this-phone")).toBeNull();
  });

  it("a teacher's own take on a coach's phone is listed nowhere", async () => {
    copy("rec-dc", 1, {}, { kind: "dc", attemptId: "att-0001" });
    copy("rec-dc-old", 9, {}, { kind: "dc", attemptId: "att-0002" });
    renderAt("/portal/coach/observe");
    await screen.findByTestId("needs-you");
    await waitFor(() => expect(screen.queryByText(/Recording, no teacher/)).toBeNull());
    expect(screen.queryByTestId("on-this-phone")).toBeNull();
  });

  it("the Home count leaves out the 3-day-old copy", async () => {
    copy("rec-12d", 12);
    renderAt("/portal/coach");
    await waitFor(() => expect(C.getHome).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("home-kept")).toBeNull();
  });
});

describe("the server is told how many copies the phone holds (counts only)", () => {
  it("one recording.kept_listed post per load: totals by state and age, no ids", async () => {
    copy("rec-fresh", 1);
    copy("rec-12d", 12);
    renderAt("/portal/coach/observe");
    await waitFor(() => expect((globalThis as any).fetch).toHaveBeenCalled());
    const [url, init] = (globalThis as any).fetch.mock.calls[0];
    expect(String(url)).toMatch(/\/funnel\/recording-kept$/);
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ k: "listed", total: 2, unlinked: 2, onPhone: 1, unconfirmed: 2, age: { d0_3: 1, d7_30: 1 } });
    expect(JSON.stringify(body)).not.toMatch(/rec-/);
  });
});
