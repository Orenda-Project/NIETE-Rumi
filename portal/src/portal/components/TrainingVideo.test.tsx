/**
 * bd-lbqlym (queue #425) — the shared training video player.
 *
 * Pinned, most important first:
 *   - With no `hls` prop it is today's plain <video src>, and hls.js is never even loaded.
 *   - With `hls` it starts at the LOWEST rung (startLevel 0), shows the rung it is on, and on any trouble walks down
 *     the same ladder the plan promised: HLS → progressive 360p MP4 → the original MP4.
 *   - An expired media link (403) re-asks for the playlist, which signs fresh links, twice at most.
 */
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const instances: any[] = [];
  class FakeHls {
    static isSupported = vi.fn(() => true);
    static Events = { ERROR: "hlsError", LEVEL_SWITCHED: "hlsLevelSwitched", MANIFEST_PARSED: "hlsManifestParsed" };
    static ErrorTypes = { NETWORK_ERROR: "networkError", MEDIA_ERROR: "mediaError", OTHER_ERROR: "otherError" };
    cfg: any;
    handlers: Record<string, Array<(e: string, d: any) => void>> = {};
    levels = [{ height: 360, bitrate: 500_000 }, { height: 1080, bitrate: 7_000_000 }];
    startLevel = -2; // hls.js: the rung to start on; -2 here means "never set"
    loadSource = vi.fn();
    attachMedia = vi.fn();
    destroy = vi.fn();
    startLoad = vi.fn();
    recoverMediaError = vi.fn();
    constructor(cfg: any) { this.cfg = cfg; instances.push(this); }
    on(e: string, fn: (e: string, d: any) => void) { (this.handlers[e] ||= []).push(fn); }
    emit(e: string, d: any) { (this.handlers[e] || []).forEach((fn) => fn(e, d)); }
  }
  return { instances, FakeHls };
});
vi.mock("hls.js", () => ({ default: h.FakeHls }));

import { TrainingVideo, chooseEngine } from "./TrainingVideo";
import { startLevelFor } from "./trainingVideoLadder";

const ORIGINAL = "https://r2.test/original.mp4?sig=1";
const HLS = "/api/portal/training/abr/tok.sig/master.m3u8";
const P360 = "https://r2.test/360p.mp4?sig=2";

function setUa(ua: string) { Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true }); }
const ANDROID = "Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36";
const WEBVIEW = "Mozilla/5.0 (Linux; Android 13; SM-A135F; wv) AppleWebKit/537.36 Version/4.0 Chrome/120.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 Version/17.2 Mobile/15E148 Safari/604.1";

const video = () => screen.getByTestId("tv") as HTMLVideoElement;
const live = () => h.instances[h.instances.length - 1];
const mount = (props: Partial<React.ComponentProps<typeof TrainingVideo>> = {}) =>
  render(<TrainingVideo testId="tv" src={ORIGINAL} {...props} />);

beforeEach(() => {
  h.instances.length = 0;
  h.FakeHls.isSupported.mockReturnValue(true);
  setUa(ANDROID);
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
});
afterEach(() => { vi.restoreAllMocks(); });

describe("chooseEngine", () => {
  it.each([
    [{ hlsJsSupported: true, nativeHls: false, isApple: false }, "hlsjs"],
    [{ hlsJsSupported: true, nativeHls: true, isApple: false }, "hlsjs"],
    [{ hlsJsSupported: true, nativeHls: true, isApple: true }, "native"],
    [{ hlsJsSupported: false, nativeHls: true, isApple: true }, "native"],
    [{ hlsJsSupported: false, nativeHls: true, isApple: false }, "native"],
    [{ hlsJsSupported: false, nativeHls: false, isApple: false }, "mp4"],
  ])("%j → %s", (input, want) => { expect(chooseEngine(input)).toBe(want); });
});

describe("no hls: exactly today's player", () => {
  it("renders a plain <video src> and never loads hls.js", () => {
    mount();
    expect(video()).toHaveAttribute("src", ORIGINAL);
    expect(video()).toHaveAttribute("controls");
    expect(video()).toHaveAttribute("preload", "metadata");
    expect(screen.queryByTestId("tv-quality")).toBeNull();
    expect(h.instances).toHaveLength(0);
  });

  it("passes the label and class through", () => {
    mount({ ariaLabel: "Video", className: "aspect-video w-full" });
    expect(video()).toHaveAttribute("aria-label", "Video");
    expect(video()).toHaveClass("aspect-video", "w-full");
  });
});

describe("hls on Android Chrome and the WhatsApp in-app browser (hls.js)", () => {
  it.each([["Android Chrome", ANDROID], ["WhatsApp in-app (Android WebView)", WEBVIEW]])("%s: starts at the lowest rung", async (_n, ua) => {
    setUa(ua);
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    expect(live().cfg.startLevel).toBe(0);
    expect(live().loadSource).toHaveBeenCalledWith(HLS);
    expect(live().attachMedia).toHaveBeenCalledWith(video());
    expect(video()).not.toHaveAttribute("src");
  });

  it("shows the rung it is on, and moves the badge when hls.js switches", async () => {
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    act(() => live().emit("hlsLevelSwitched", { level: 0 }));
    expect(await screen.findByTestId("tv-quality")).toHaveTextContent("360p");
    act(() => live().emit("hlsLevelSwitched", { level: 1 }));
    expect(screen.getByTestId("tv-quality")).toHaveTextContent("1080p");
  });

  it("destroys the instance on unmount", async () => {
    const { unmount } = mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    const first = live();
    unmount();
    expect(first.destroy).toHaveBeenCalled();
  });
});

describe("hls on iPhone (native)", () => {
  it("hands the playlist straight to <video> and does not build hls.js", async () => {
    setUa(IPHONE);
    (HTMLMediaElement.prototype.canPlayType as any).mockReturnValue("maybe");
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(video()).toHaveAttribute("src", HLS));
    expect(h.instances).toHaveLength(0);
  });
});

describe("the fallback ladder", () => {
  it("fatal non-network error: progressive 360p, then the original", async () => {
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    act(() => live().emit("hlsError", { fatal: true, type: "otherError" }));
    await waitFor(() => expect(video()).toHaveAttribute("src", P360));
    expect(live().destroy).toHaveBeenCalled();
    act(() => { video().dispatchEvent(new Event("error")); });
    await waitFor(() => expect(video()).toHaveAttribute("src", ORIGINAL));
  });

  it("no 360p copy supplied: straight to the original", async () => {
    mount({ hls: HLS });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    act(() => live().emit("hlsError", { fatal: true, type: "otherError" }));
    await waitFor(() => expect(video()).toHaveAttribute("src", ORIGINAL));
  });

  it("a non-fatal error is ignored", async () => {
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    act(() => live().emit("hlsError", { fatal: false, type: "networkError" }));
    expect(video()).not.toHaveAttribute("src");
    expect(h.instances).toHaveLength(1);
  });

  it("hls.js not supported and no native HLS: skips HLS entirely", async () => {
    h.FakeHls.isSupported.mockReturnValue(false);
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(video()).toHaveAttribute("src", P360));
    expect(h.instances).toHaveLength(0);
  });

  it("a recoverable media error is retried by hls.js before giving up", async () => {
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    act(() => live().emit("hlsError", { fatal: true, type: "mediaError" }));
    expect(live().recoverMediaError).toHaveBeenCalledTimes(1);
    expect(video()).not.toHaveAttribute("src");
  });
});

describe("expired media link (403)", () => {
  const expired = { fatal: true, type: "networkError", response: { code: 403 } };

  it("re-asks for the playlist with a fresh instance, twice at most, then walks the ladder", async () => {
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    act(() => live().emit("hlsError", expired));
    await waitFor(() => expect(h.instances).toHaveLength(2));
    expect(live().loadSource).toHaveBeenCalledWith(HLS);
    act(() => live().emit("hlsError", expired));
    await waitFor(() => expect(h.instances).toHaveLength(3));
    act(() => live().emit("hlsError", expired));
    await waitFor(() => expect(video()).toHaveAttribute("src", P360));
    expect(h.instances).toHaveLength(3);
  });

  it("any other network failure goes down the ladder at once", async () => {
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    act(() => live().emit("hlsError", { fatal: true, type: "networkError", response: { code: 0 } }));
    await waitFor(() => expect(video()).toHaveAttribute("src", P360));
  });
});

/* ── bd-q431 — the legacy asset-manager ladder (144/288/432/576/720p) starts on its first readable rung ─────────────── */

describe("startLevelFor", () => {
  const ladder = (...hs: number[]) => hs.map((height) => ({ height }));
  it.each([
    [ladder(144, 288, 432, 576, 720), 2],
    [ladder(360, 1080), 0],
    [ladder(240, 360, 480), 1],
    [ladder(144, 288), 0],
    [ladder(144, 720), 1],
    [[{ height: undefined }, { height: 480 }], 1],
    [[], 0],
    [null, 0],
    [undefined, 0],
  ])("%j → %i", (levels, want) => { expect(startLevelFor(levels as any)).toBe(want); });
});

describe("hls start rung", () => {
  it("a ladder that begins below 360p starts on its first rung that is 360p or more", async () => {
    mount({ hls: "https://variants.test/u/main-manifest.m3u8" });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    live().levels = [144, 288, 432, 576, 720].map((height) => ({ height, bitrate: height * 1000 }));
    act(() => live().emit("hlsManifestParsed", { levels: live().levels }));
    expect(live().startLevel).toBe(2);
  });

  it("the R2 ladder (360p first) is left exactly as before", async () => {
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    act(() => live().emit("hlsManifestParsed", { levels: live().levels }));
    expect(live().startLevel).toBe(-2);
    expect(live().cfg.startLevel).toBe(0);
  });
});
