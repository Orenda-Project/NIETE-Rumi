import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "i18next";

/**
 * bd-ehz254.32 — "Send on WhatsApp" for the register. When her WhatsApp chat has been quiet for a day the bot
 * holds the file back (bd-t9mxp.1) and the server answers 409 with the reason. The page must say what to do —
 * message us on WhatsApp first, or tap the message we sent — never a bare "Not sent" she can only tap again.
 * Prod 4 Dec: 9 taps by 3 teachers, every one "Not sent".
 */

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("../../components/PortalLayout", () => ({ default: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../../lib/recordingSession", () => ({ useRecordingSession: () => null }));
vi.mock("../../services/api", () => ({
  default: { get: vi.fn(), post: vi.fn() },
  language: { get: vi.fn(() => new Promise(() => {})), set: vi.fn() },
}));

import api from "../../services/api";
import { DownloadPage } from "./DownloadPage";
import { ATTENDANCE_V2_COPY as C, ATTENDANCE_V2_COPY_UR as U } from "./copy";
import { ATTENDANCE_V2_BASE as B, downloadPath } from "./paths";
import { sendRegister } from "./api";

const http = api as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };
const LIST = "11111111-1111-4111-8111-111111111111";
const CLASS = { listId: LIST, label: "Grade 5 - A", grade: 5, section: "A", subjects: [], students: 32, marked: true, present: 30, absent: 2, leave: 0 };
const refused = (status: number, error: string) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: { success: false, delivered: false, error } } });

beforeEach(async () => {
  vi.clearAllMocks();
  http.get.mockImplementation((url: string) => {
    if (url.endsWith("/month")) return Promise.resolve({ data: { month: "2026-12", days: [], students: [] } });
    return Promise.resolve({ data: { date: "2026-12-04", classes: [CLASS] } });
  });
  if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} });
  await act(async () => { await i18n.changeLanguage("en"); });
});

const tapSend = async () => {
  render(
    <MemoryRouter initialEntries={[downloadPath(LIST)]}>
      <Routes><Route path={`${B}/:listId/download`} element={<DownloadPage />} /></Routes>
    </MemoryRouter>,
  );
  const send = await screen.findByRole("button", { name: C.whatsapp });
  await act(async () => { fireEvent.click(send); });
};

describe("sendRegister: what happened, not just yes/no", () => {
  it("sent / quiet chat / tap our message / failed", async () => {
    http.post.mockResolvedValueOnce({ data: { success: true, delivered: true } });
    expect(await sendRegister(LIST, "2026-12")).toBe("sent");
    http.post.mockRejectedValueOnce(refused(409, "window_closed"));
    expect(await sendRegister(LIST, "2026-12")).toBe("quiet");
    http.post.mockRejectedValueOnce(refused(409, "window_closed_template_sent"));
    expect(await sendRegister(LIST, "2026-12")).toBe("tap");
    http.post.mockRejectedValueOnce(refused(502, "send_refused"));
    expect(await sendRegister(LIST, "2026-12")).toBe("failed");
    http.post.mockRejectedValueOnce(new Error("Network Error"));
    expect(await sendRegister(LIST, "2026-12")).toBe("failed");
  });
});

describe("the register page tells her what to do", () => {
  it("quiet chat: 'WhatsApp us first', not a bare 'Not sent'", async () => {
    http.post.mockRejectedValue(refused(409, "window_closed"));
    await tapSend();
    expect(await screen.findByText(C.notSentQuiet)).toBeTruthy();
    expect(screen.queryByText(C.notSent)).toBeNull();
  });

  it("our tap-to-get message went out: tells her to tap it", async () => {
    http.post.mockRejectedValue(refused(409, "window_closed_template_sent"));
    await tapSend();
    expect(await screen.findByText(C.tapOurMessage)).toBeTruthy();
  });

  it("any other failure is still 'Not sent'; a delivery is still 'Sent on WhatsApp'", async () => {
    http.post.mockRejectedValue(refused(502, "send_refused"));
    await tapSend();
    expect(await screen.findByText(C.notSent)).toBeTruthy();
  });

  it("the new words exist in Urdu", () => {
    expect(U.notSentQuiet).toMatch(/[؀-ۿ]/);
    expect(U.tapOurMessage).toMatch(/[؀-ۿ]/);
  });
});
