import { describe, it, expect, vi, beforeEach } from "vitest";

// bd-zrdvmi.89 — ICT sheet, Lesson Plan row 868 ("Open nhi ho rha"). Live records (lp_viewer.failed, 14 days):
// about 100 plans failed to open, nearly all while the file was still downloading — the connection dropped
// (ERR_NETWORK, p50 31 s) or the server answered 502. None failed while drawing. One automatic second try
// turns a passing drop into an opened plan. A "not ready" answer, and a 2-minute timeout, are not tried again.

const get = vi.fn();
vi.mock("../services/api", () => ({ default: { get: (...args: unknown[]) => get(...args) } }));
vi.mock("./recordingSession", () => ({ useRecordingSession: () => null }));

import { fetchLessonPlanPdf, LessonPlanNotReady, type LessonPlanSource } from "./lessonPlanOpen";

const k5: LessonPlanSource = { lane: "k5", lessonId: "L1", assetKind: "lesson" };
const g612: LessonPlanSource = { lane: "g612", renderId: "R1" };
const bytes = new ArrayBuffer(8);
const dropped = { code: "ERR_NETWORK", message: "Network Error" };

beforeEach(() => {
  get.mockReset();
  vi.useFakeTimers();
});

async function run(source: LessonPlanSource) {
  const p = fetchLessonPlanPdf(source);
  p.catch(() => {});
  await vi.runAllTimersAsync();
  return p;
}

describe("fetchLessonPlanPdf — one more try on a dropped connection (row 868)", () => {
  it("opens the plan when the first download drops and the second arrives", async () => {
    get.mockRejectedValueOnce(dropped).mockResolvedValueOnce({ data: bytes });
    await expect(run(k5)).resolves.toBe(bytes);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1][0]).toBe(get.mock.calls[0][0]);
  });

  it("tries again after a 502 from the server, for grades 6-12 too", async () => {
    get.mockRejectedValueOnce({ response: { status: 502 } }).mockResolvedValueOnce({ data: bytes });
    await expect(run(g612)).resolves.toBe(bytes);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("tries only once more: two drops still fail, with the second error", async () => {
    const second = { code: "ERR_NETWORK", message: "Network Error 2" };
    get.mockRejectedValueOnce(dropped).mockRejectedValueOnce(second);
    await expect(run(k5)).rejects.toBe(second);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("does not try again when the plan is not ready (404)", async () => {
    get.mockRejectedValue({ response: { status: 404 } });
    await expect(run(k5)).rejects.toBeInstanceOf(LessonPlanNotReady);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("does not try again after the 2-minute timeout (she has already waited)", async () => {
    get.mockRejectedValue({ code: "ECONNABORTED", message: "timeout of 120000ms exceeded" });
    await expect(run(k5)).rejects.toMatchObject({ code: "ECONNABORTED" });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("does not try again on a 400-type answer other than not-ready", async () => {
    get.mockRejectedValue({ response: { status: 403 } });
    await expect(run(k5)).rejects.toMatchObject({ response: { status: 403 } });
    expect(get).toHaveBeenCalledTimes(1);
  });
});
