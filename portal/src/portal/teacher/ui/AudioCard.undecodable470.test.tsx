import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "i18next";
import { AudioCard, SPEED_KEY } from "./AudioCard";

/**
 * Queue #470 (the operator 11 Dec, Zen on Fedora: "the recording does not play on this page ... this should be playable
 * from this page"; and after Send, the visit page's player was dead too). Not an upload problem: the picked file plays
 * from a local blob link at once. Zen (Firefox) on Fedora has no AAC decoder (Mozilla's own build only decodes
 * Opus/Vorbis/MP3/FLAC; AAC comes from the system's codecs, and Fedora's free ffmpeg has none): a .m4a answers
 * "Failed to init decoder" whatever its type, and the same bytes as ogg/opus play. So the player must SAY so, instead of a
 * Play button that does nothing and a length of "—". An expired signed link looks the same to the element (code 4), so a
 * served link is only blamed on the browser while it is still inside its hour (signedLink.nearItsEnd).
 */

const SIGNED = (key = "classroom_audio/u/2026-12/portal_x.m4a") =>
  `https://acct.r2.cloudflarestorage.com/digital-coach-audio/${key}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Date=20261211T080100Z&X-Amz-Expires=3600&X-Amz-Signature=abc&x-id=GetObject`;

const audioEl = () => document.querySelector("audio") as HTMLAudioElement;
const failWith = (el: HTMLAudioElement, code: number) => {
  Object.defineProperty(el, "error", { configurable: true, get: () => ({ code, message: "Failed to init decoder" }) });
  el.dispatchEvent(new Event("error"));
};
const MESSAGE = /can.t play this recording/i;

beforeEach(async () => {
  try { window.localStorage.removeItem(SPEED_KEY); } catch { /* none */ }
  if (!i18n.isInitialized) await i18n.init({ lng: "en", resources: {} });
  await act(async () => { await i18n.changeLanguage("en"); });
});
afterEach(() => { vi.useRealTimers(); });

describe("AudioCard: a recording this browser cannot decode (queue #470)", () => {
  it("a picked file (local blob link) the browser cannot decode: a plain message, at once, on both players", async () => {
    for (const controls of [true, false]) {
      const { unmount } = render(<AudioCard title="sample-recording.m4a" src="blob:https://portal/abc" controls={controls} />);
      expect(screen.queryByText(MESSAGE)).toBeNull();
      await act(async () => { failWith(audioEl(), 4); });
      expect(screen.getByRole("alert").textContent).toMatch(MESSAGE);
      unmount();
    }
  });

  it("Play refused with NotSupportedError says the same", async () => {
    render(<AudioCard title="a.m4a" src="blob:https://portal/abc" controls />);
    audioEl().play = vi.fn(() => Promise.reject(new DOMException("no decoder", "NotSupportedError")));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Play" })); });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(MESSAGE));
  });

  it("a served link still inside its hour that will not decode: the same message (no guessing at expiry)", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-11T08:10:00Z") }); // signed 08:01, good till 09:01
    try {
      render(<AudioCard title="Class recording" src={SIGNED()} controls />);
      await act(async () => { failWith(audioEl(), 4); });
      expect(screen.getByRole("alert").textContent).toMatch(MESSAGE);
    } finally { vi.useRealTimers(); }
  });

  it("a served link past its hour (R2 refuses it: also code 4) is NOT blamed on the browser", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-11T10:30:00Z") });
    try {
      render(<AudioCard title="Class recording" src={SIGNED()} controls />);
      await act(async () => { failWith(audioEl(), 4); });
      expect(screen.queryByRole("alert")).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it("a network error (code 2) is not a decode failure", async () => {
    render(<AudioCard title="a.m4a" src="blob:https://portal/abc" controls />);
    await act(async () => { failWith(audioEl(), 2); });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("another recording clears the message", async () => {
    const { rerender } = render(<AudioCard title="a.m4a" src="blob:https://portal/abc" controls />);
    await act(async () => { failWith(audioEl(), 4); });
    expect(screen.getByRole("alert")).toBeTruthy();
    rerender(<AudioCard title="b.ogg" src="blob:https://portal/def" controls />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("in Urdu too", async () => {
    await act(async () => { await i18n.changeLanguage("ur"); });
    render(<AudioCard title="a.m4a" src="blob:https://portal/abc" controls />);
    await act(async () => { failWith(audioEl(), 4); });
    const text = screen.getByRole("alert").textContent || "";
    expect(text).toMatch(/[؀-ۿ]/);
    expect(text).not.toMatch(MESSAGE);
    await act(async () => { await i18n.changeLanguage("en"); });
  });
});
