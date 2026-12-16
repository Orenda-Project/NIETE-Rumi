import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/**
 * bd-jphyet (queue #474) — the pre-visit brief on the coach's visit page. Coaches are app-only for /observe since 8 Dec
 * (coach_observe_app_only), and the brief lived only on the WhatsApp Flow's BRIEF screen. The visit page (booked or
 * picked teacher) now shows the same brief, built by the same builder on the bot: strength, growth area, the moves to
 * watch, the band trend — never a number — and, for a teacher on the Teacher Development focus, an amber line
 * "Working on <Skill> since <Date>" in place of the support line. Everyone else's brief is unchanged.
 */

vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: { children: unknown }) => <div>{children as never}</div> }));
vi.mock("../CoachGate", () => ({ default: ({ children }: { children: unknown }) => <>{children as never}</> }));
vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: { firstName: "Hataf", role: "coach", phoneNumber: "923001234567" }, loading: false }) }));
vi.mock("../../services/api", () => ({
  coach: { getVisit: vi.fn(), getPending: vi.fn(), getBrief: vi.fn() },
  leader: { cancelSchedule: vi.fn(), getObservation: vi.fn() },
  portal: { uploadToR2: vi.fn() },
}));
vi.mock("../observe/sender", async (orig) => ({ ...(await orig<object>()), useSendJob: () => null, retrySend: vi.fn() }));

import { coach } from "../../services/api";
import CoachVisit from "./CoachVisit";

vi.setConfig({ testTimeout: 30_000 });
const C = coach as unknown as Record<string, ReturnType<typeof vi.fn>>;
const VISIT = { id: "v1", teacherName: "Lubna Arif", teacherExtId: "923001110001", schoolName: "IMSG G-7/3", schoolExtId: "niete:110", scheduledFor: "2099-01-01", scheduledSlot: "09:00", status: "upcoming" };
const BRIEF = {
  lang: "en", rtl: false, teacher_name: "Lubna Arif", subtitle: "Grade 2 · IMSG G-7/3", focus_text: "",
  strength_text: "✅ What's working: Student engagement", growth_text: "🌱 Where your support helps most: Questioning",
  moves_intro: "During your visit:", moves: ["Watch who answers.", "Ask one why."],
  trend_text: "📈 Journey: Emerging → Developing (2 sessions)", debrief_reminder: "Pick just ONE thing.", guidance_text: "This is guidance — not a grade.",
  firstVisit: false, noData: false, focus: null,
};
const page = () => render(
  <MemoryRouter initialEntries={["/portal/coach/visit/v1"]}>
    <Routes><Route path="/portal/coach/visit/:id" element={<CoachVisit />} /></Routes>
  </MemoryRouter>,
);

beforeEach(() => { vi.clearAllMocks(); C.getVisit.mockResolvedValue({ success: true, teacher: null, lastVisit: null, visit: VISIT }); });

describe("the pre-visit brief on the visit page", () => {
  it("asks for THIS teacher's brief (teacher + school) and shows strength, growth, moves, trend and the footnote", async () => {
    C.getBrief.mockResolvedValue({ success: true, brief: BRIEF });
    page();
    const card = await screen.findByTestId("visit-brief");
    expect(C.getBrief).toHaveBeenCalledWith("923001110001", "niete:110");
    expect(card).toHaveTextContent("Before you go in");
    expect(card).toHaveTextContent("Student engagement");
    expect(card).toHaveTextContent("Questioning");
    expect(card).toHaveTextContent("Watch who answers.");
    expect(card).toHaveTextContent("Emerging → Developing");
    expect(card).toHaveTextContent("not a grade");
    expect(card.textContent).not.toMatch(/\d+\s?%/);
    expect(screen.queryByTestId("visit-brief-focus")).toBeNull();
  });

  it("a teacher on the focus: an amber 'Working on <Skill> since <Date>' line REPLACES the support-helps-most line", async () => {
    C.getBrief.mockResolvedValue({ success: true, brief: { ...BRIEF, growth_text: "🎯 Working on Children Questioning since 11 Dec", focus_text: "Working on Children Questioning since 11 Dec", focus: { indicator: "D5", source: "tde" } } });
    page();
    const card = await screen.findByTestId("visit-brief");
    const line = await screen.findByTestId("visit-brief-focus");
    expect(line).toHaveTextContent("Working on Children Questioning since 11 Dec");
    expect(line.className).toMatch(/fff1c2/); // the amber of the focus strip
    const lines = Array.from(card.querySelectorAll("[data-brief-line]")).map((n) => n.getAttribute("data-brief-line"));
    expect(lines[0]).toBe("focus");
    expect(lines).not.toContain("growth");
    expect(card.textContent).not.toMatch(/Working on Children Questioning since 11 Dec.*Working on Children Questioning/s);
  });

  it("no data for the teacher: the honest opening tips, no invented strength", async () => {
    C.getBrief.mockResolvedValue({ success: true, brief: { ...BRIEF, noData: true, firstVisit: true, strength_text: "ℹ️ No coaching data for this teacher yet", growth_text: "Below are good first moves for any first visit.", trend_text: "First visit with this teacher on Rumi." } });
    page();
    expect(await screen.findByTestId("visit-brief")).toHaveTextContent("No coaching data for this teacher yet");
  });

  it("the brief could not be loaded: no card, and the visit page still works (Start recording is there)", async () => {
    C.getBrief.mockRejectedValue(new Error("502"));
    page();
    await screen.findByTestId("teacher-card");
    expect(screen.queryByTestId("visit-brief")).toBeNull();
    expect(await screen.findByText("Start recording")).toBeTruthy();
  });

  it("a visit already done: no brief is asked for", async () => {
    C.getVisit.mockResolvedValue({ success: true, teacher: null, lastVisit: null, visit: { ...VISIT, status: "done", sessionId: "cs-1" } });
    page();
    await screen.findByTestId("teacher-card");
    expect(C.getBrief).not.toHaveBeenCalled();
    expect(screen.queryByTestId("visit-brief")).toBeNull();
  });

  it("Urdu brief: the card is right-to-left", async () => {
    C.getBrief.mockResolvedValue({ success: true, brief: { ...BRIEF, lang: "ur", rtl: true } });
    page();
    expect((await screen.findByTestId("visit-brief")).getAttribute("dir")).toBe("rtl");
  });
});
