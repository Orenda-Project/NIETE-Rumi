import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The quick check's sends on a weak signal (GB, Dec 2026: "the next question takes about 3 minutes").
 * Each try has a time limit; a try the server never answered, or answered 502/503/504, is tried
 * again; the server's own answers (409, 404, 400, 500) go straight back to the page.
 */

vi.mock("../../services/api", () => ({ default: { post: vi.fn() } }));

import api from "../../services/api";
import { postQuiz, isWorthRetrying, QUIZ_SEND_TIMEOUT_MS } from "./quizSend";

const noAnswer = () => Object.assign(new Error("timeout of 20000ms exceeded"), { code: "ECONNABORTED" });
const status = (s: number) => Object.assign(new Error(`HTTP ${s}`), { response: { status: s } });
const fast = { pauseMs: 0 };

// mockClear, not mockReset: under vitest 2.1 a reset mock that returns a rejected promise is reported
// as a failure even when the caller handles the rejection.
beforeEach(() => { vi.mocked(api.post).mockClear(); vi.mocked(api.post).mockImplementation(() => Promise.resolve({ data: {} }) as never); });

describe("every try has a time limit", () => {
  it("sends with the quiz timeout, never the client's none", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { ok: 1 } } as never);
    await postQuiz("/u", { a: 1 });
    expect(api.post).toHaveBeenCalledWith("/u", { a: 1 }, { timeout: QUIZ_SEND_TIMEOUT_MS });
    expect(QUIZ_SEND_TIMEOUT_MS).toBeLessThanOrEqual(30_000);
  });
});

describe("what is tried again", () => {
  it("a send the server never answered is tried again, and the second answer is used", async () => {
    vi.mocked(api.post).mockRejectedValueOnce(noAnswer()).mockResolvedValueOnce({ data: { is_correct: true } } as never);
    await expect(postQuiz("/u", {}, fast)).resolves.toEqual({ data: { is_correct: true } });
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it("503 is tried again (the bot could not mark it just now)", async () => {
    vi.mocked(api.post).mockRejectedValueOnce(status(503)).mockResolvedValueOnce({ data: {} } as never);
    await postQuiz("/u", {}, fast);
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it("gives up after three tries and throws the last error, so the page says Not sent", async () => {
    vi.mocked(api.post).mockImplementation(() => Promise.reject(noAnswer()));
    const err = await postQuiz("/u", {}, fast).then(() => null, (e: Error) => e);
    expect(err?.message).toContain("timeout");
    expect(api.post).toHaveBeenCalledTimes(3);
  });

  it.each([409, 404, 400, 500])("%i is the server's answer: no retry", async (s) => {
    vi.mocked(api.post).mockImplementation(() => Promise.reject(status(s)));
    const err = await postQuiz("/u", {}, fast).then(() => null, (e: { response?: { status?: number } }) => e);
    expect(err?.response?.status).toBe(s);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("isWorthRetrying: no response, 502, 503, 504 only", () => {
    expect(isWorthRetrying(noAnswer())).toBe(true);
    expect([502, 503, 504].every((s) => isWorthRetrying(status(s)))).toBe(true);
    expect([400, 401, 404, 409, 500].some((s) => isWorthRetrying(status(s)))).toBe(false);
  });
});
