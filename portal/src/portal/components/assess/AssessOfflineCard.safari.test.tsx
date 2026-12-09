import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

// "Get ready for offline" on an iPhone inside WhatsApp's browser (switch sa_voice_stream, OFF by default): that browser
// gives the page no service worker, so nothing can be kept on the phone. The card says so and offers the kit's
// Copy link → "Link copied · Open in Safari" (ShareActions, its words in en and ur). Elsewhere, or with the switch
// OFF, the card is as before.

vi.mock("../../services/api", () => ({ childTestSa: { getList: vi.fn() } }));
vi.mock("../../lib/assess/offlineReport", () => ({
  reportSaOffline: vi.fn(), safely: (f: () => unknown) => { try { void f(); } catch { /* */ } }, watchSaWorker: () => null, workerState: async () => ({}),
}));
vi.mock("./offlineReady", async (orig) => {
  const real = await orig<typeof import("./offlineReady")>();
  return { ...real, checkForms: vi.fn(async () => ({ ready: false, total: 0, cached: 0, why: "no_service_worker" })), prepForms: vi.fn() };
});

import AssessOfflineCard from "./AssessOfflineCard";

const SCHOOLS = [{ schoolId: "s1", name: "Test School Testwala", visitId: null, observedGrade: 3, visitToday: true }];

beforeEach(() => {
  window.localStorage.clear();
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } });
});

describe("AssessOfflineCard: WhatsApp's browser on an iPhone", () => {
  it("switch ON, iPhone WhatsApp: the card says the test cannot be kept here and offers Copy link, then Open in Safari", async () => {
    render(<AssessOfflineCard schools={SCHOOLS} lang="en" allGrades={false} safariHint env="ios-iab" />);
    expect(screen.getByTestId("assess-offline-safari")).toHaveTextContent("WhatsApp's browser cannot keep the test");
    const copy = screen.getByTestId("share-open");
    expect(copy).toHaveTextContent("Copy link");
    await act(async () => { fireEvent.click(copy); });
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(window.location.href);
    expect(screen.getByTestId("share-open")).toHaveTextContent("Link copied");
    expect(screen.getByTestId("share-open")).toHaveTextContent("Open in Safari");
  });

  it("in Urdu: the line and the kit's Urdu words (Nastaliq copy, no English left)", () => {
    render(<AssessOfflineCard schools={SCHOOLS} lang="ur" allGrades={false} safariHint env="ios-iab" />);
    const box = screen.getByTestId("assess-offline-safari");
    expect(box).toHaveTextContent("سفاری میں");
    expect(screen.getByTestId("share-open")).toHaveTextContent("لنک کاپی کریں");
    expect(box.textContent || "").not.toMatch(/[A-Za-z]/);
  });

  it("switch OFF: no hint, even on an iPhone in WhatsApp", () => {
    render(<AssessOfflineCard schools={SCHOOLS} lang="en" allGrades={false} env="ios-iab" />);
    expect(screen.queryByTestId("assess-offline-safari")).toBeNull();
    expect(screen.queryByTestId("share-open")).toBeNull();
  });

  it("switch ON but Safari, Chrome or the app: no hint", () => {
    for (const env of ["browser", "android-iab", "native"] as const) {
      const { unmount } = render(<AssessOfflineCard schools={SCHOOLS} lang="en" allGrades={false} safariHint env={env} />);
      expect(screen.queryByTestId("assess-offline-safari")).toBeNull();
      unmount();
    }
  });

  it("switch ON, iPhone WhatsApp, a Get ready already tried there: the hint, not \"files missing\"", async () => {
    window.localStorage.setItem("assess:r8:prep", JSON.stringify({ at: Date.now(), day: "2026-12-09", schools: [], forms: ["sa.coach.G3.A.ur"], ok: false, total: 0, cached: 0, bytes: 0, why: "no_service_worker" }));
    render(<AssessOfflineCard schools={SCHOOLS} lang="en" allGrades={false} safariHint env="ios-iab" />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTestId("assess-offline-safari")).toBeInTheDocument();
    expect(screen.queryByTestId("assess-offline-partly")).toBeNull();
  });
});
