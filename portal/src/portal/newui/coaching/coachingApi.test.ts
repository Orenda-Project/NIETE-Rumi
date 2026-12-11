import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Coaching's "Select a lesson plan" lists a Reading Hour / Numeracy (FLN) plan she opened, while the
 * FLN picker switch is on: the pick is { flnId } (the server resolves it to the plan's text), and a
 * class filter matches it by subject (an FLN plan has no grade; Numeracy is Math).
 */
vi.mock("../../services/api", () => ({
  default: { get: vi.fn() },
  portal: { getConfig: vi.fn() },
}));
import api, { portal } from "../../services/api";
import { forgetConfig } from "../../lib/useNewUi";
import { getRecentPlans, pickOf, plansForClass } from "./coachingApi";
import type { LessonPlanUsed } from "../home/progressApi";

const fln = (planId: string, subject: string) => ({
  planKey: `fln:${planId}`, kind: "fln", planId, found: true, title: `Plan ${planId}`, grade: null, subject,
  chapterNumber: null, open: { lane: "fln", planId },
}) as unknown as LessonPlanUsed;
const k5 = (lessonId: string, grade: number, subject: string) => ({
  planKey: `k5:${lessonId}`, kind: "k5", lessonId, found: true, title: lessonId, grade, subject,
  chapterNumber: 1, open: { lane: "k5", lessonId },
}) as unknown as LessonPlanUsed;

const NUM = fln("11156", "Numeracy");
const RH_EN = fln("12001", "Reading Hour · English");
const RH_UR = fln("12002", "Reading Hour · Urdu");
const MATH4 = k5("G4M", 4, "Math");
const ENG3 = k5("G3E", 3, "English");

beforeEach(() => { vi.clearAllMocks(); forgetConfig(); });

describe("getRecentPlans", () => {
  it("keeps FLN plans while the FLN picker switch is on", async () => {
    vi.mocked(portal.getConfig).mockResolvedValue({ features: { lpFlnPicker: true } } as never);
    vi.mocked(api.get).mockResolvedValue({ data: { plans: [NUM, MATH4] } });
    expect((await getRecentPlans(20)).map((p) => p.planKey)).toEqual(["fln:11156", "k5:G4M"]);
  });

  it("leaves FLN plans out while the switch is off", async () => {
    vi.mocked(portal.getConfig).mockResolvedValue({ features: { lpFlnPicker: false } } as never);
    vi.mocked(api.get).mockResolvedValue({ data: { plans: [NUM, MATH4] } });
    expect((await getRecentPlans(20)).map((p) => p.planKey)).toEqual(["k5:G4M"]);
  });

  it("leaves FLN plans out when the config read fails", async () => {
    vi.mocked(portal.getConfig).mockRejectedValue(new Error("down"));
    vi.mocked(api.get).mockResolvedValue({ data: { plans: [NUM, MATH4] } });
    expect((await getRecentPlans(20)).map((p) => p.planKey)).toEqual(["k5:G4M"]);
  });
});

describe("pickOf", () => {
  it("an FLN plan is picked by its id", () => {
    expect(pickOf(NUM)).toEqual({ flnId: "11156" });
  });
  it("a grades 1-5 lesson is picked by its lesson id", () => {
    expect(pickOf(MATH4)).toEqual({ lessonId: "G4M" });
  });
});

describe("plansForClass", () => {
  const all = [NUM, RH_EN, RH_UR, MATH4, ENG3];
  it("a Grade 4 Math class gets its own plans and Numeracy", () => {
    expect(plansForClass(all, 4, "Math").map((p) => p.planKey)).toEqual(["fln:11156", "k5:G4M"]);
  });
  it("an English class gets Reading Hour · English, not Urdu", () => {
    expect(plansForClass(all, 3, "English").map((p) => p.planKey)).toEqual(["fln:12001", "k5:G3E"]);
  });
  it("an Urdu class gets Reading Hour · Urdu", () => {
    expect(plansForClass(all, 2, "Urdu").map((p) => p.planKey)).toEqual(["fln:12002"]);
  });
  it("a Science class gets no FLN plan", () => {
    expect(plansForClass(all, 4, "Science")).toEqual([]);
  });
  it("an FLN class (Numeracy) gets only its own FLN plans, never the grade's Math book", () => {
    expect(plansForClass(all, 4, "Numeracy", "num").map((p) => p.planKey)).toEqual(["fln:11156"]);
  });
  it("an FLN class named in Urdu matches by its key, not its name", () => {
    expect(plansForClass(all, 3, "ریڈنگ آور — انگریزی", "rh-en").map((p) => p.planKey)).toEqual(["fln:12001"]);
  });
  it("keeps at most three", () => {
    expect(plansForClass([NUM, NUM, NUM, NUM], 1, "Math")).toHaveLength(3);
  });
});
