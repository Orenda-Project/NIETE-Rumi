import { describe, it, expect, vi, beforeEach } from "vitest";

// bd-8l7i23 — the report screen's quiz-block ask carries its own 3 s timeout (the client has none by default), so a
// hung answer ends as an error and the screen keeps today's button.
const instance = vi.hoisted(() => ({
  interceptors: { response: { use: () => {} } },
  get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn(),
}));
vi.mock("axios", () => ({ default: { create: () => instance } }));

beforeEach(() => { vi.clearAllMocks(); });

describe("portal.getReportQuizBlock", () => {
  it("asks with a 3 s timeout", async () => {
    instance.get.mockResolvedValue({ status: 200, data: { success: true, mode: "page", url: "/cq/t?from=portal" } });
    const { portal, REPORT_QUIZ_BLOCK_TIMEOUT_MS } = await import("./api");
    expect(REPORT_QUIZ_BLOCK_TIMEOUT_MS).toBe(3000);
    await expect(portal.getReportQuizBlock("abc")).resolves.toEqual({ mode: "page", url: "/cq/t?from=portal" });
    expect(instance.get).toHaveBeenCalledWith("/teacher/coaching/abc/quiz-block", { timeout: 3000 });
  });

  it("a timeout is null (today's button)", async () => {
    instance.get.mockRejectedValue(Object.assign(new Error("timeout of 3000ms exceeded"), { code: "ECONNABORTED" }));
    const { portal } = await import("./api");
    await expect(portal.getReportQuizBlock("abc")).resolves.toBeNull();
  });
});
