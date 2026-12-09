/**
 * bd-lbqlym (queue #425) — the shared training video player.
 *
 * Pinned, most important first:
 *   - With no `hls` prop it is today's plain <video src>, and hls.js is never even loaded.
 *   - With `hls` it starts at the LOWEST rung (startLevel 0), shows the rung it is on, and on any trouble walks down
 *     the same ladder the plan promised: HLS → progressive 360p MP4 → the original MP4.
 *   - An expired media link (403) re-asks for the playlist, which signs fresh links, twice at most.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "i18next";
import "@/i18n/config";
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
    currentLevel = -1; // hls.js: -1 = automatic (ABR); an index = that rung, held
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

const STORE_KEY = "niete.trainingVideo.quality";

beforeEach(() => {
  try { localStorage.clear(); } catch { /* none */ }
  h.instances.length = 0;
  h.FakeHls.isSupported.mockReturnValue(true);
  setUa(ANDROID);
  vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("");
});
afterEach(async () => { vi.restoreAllMocks(); await act(async () => { await i18n.changeLanguage("en"); }); });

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

/* ── bd-lbqlym.3 — the quality picker: Auto + every rendition that exists ─────────────────────────────────────────── */

/** Mount with hls and let hls.js "parse" the master playlist, so the rungs are known. */
async function mountParsed(props: Partial<React.ComponentProps<typeof TrainingVideo>> = {}) {
  const r = mount({ hls: HLS, fallback360: P360, ...props });
  await waitFor(() => expect(h.instances).toHaveLength(1));
  act(() => live().emit("hlsManifestParsed", { levels: live().levels }));
  return r;
}
const chip = () => screen.getByTestId("tv-quality-button");
const openMenu = () => act(() => { fireEvent.click(chip()); });
const option = (name: string) => screen.getByRole("menuitemradio", { name });

describe("quality picker: when it shows", () => {
  it("not without hls (today's plain player)", () => {
    mount();
    expect(screen.queryByTestId("tv-quality-button")).toBeNull();
  });

  it("not before the rungs are known", async () => {
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    expect(screen.queryByTestId("tv-quality-button")).toBeNull();
  });

  it("not when there is only one rendition to choose", async () => {
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(h.instances).toHaveLength(1));
    live().levels = [{ height: 360, bitrate: 500_000 }];
    act(() => live().emit("hlsManifestParsed", {}));
    expect(screen.queryByTestId("tv-quality-button")).toBeNull();
  });

  it("not on Apple's native player, which gives no control of the rung", async () => {
    setUa(IPHONE);
    (HTMLMediaElement.prototype.canPlayType as any).mockReturnValue("maybe");
    mount({ hls: HLS, fallback360: P360 });
    await waitFor(() => expect(video()).toHaveAttribute("src", HLS));
    expect(screen.queryByTestId("tv-quality-button")).toBeNull();
  });

  it("not once the player has fallen back to a plain MP4", async () => {
    await mountParsed();
    expect(chip()).toBeInTheDocument();
    act(() => live().emit("hlsError", { fatal: true, type: "otherError" }));
    await waitFor(() => expect(video()).toHaveAttribute("src", P360));
    expect(screen.queryByTestId("tv-quality-button")).toBeNull();
  });
});

describe("quality picker: choosing", () => {
  it("starts on Auto, and the menu lists Auto then each rendition that exists", async () => {
    await mountParsed();
    expect(chip()).toHaveTextContent("Auto");
    expect(chip()).toHaveAttribute("aria-expanded", "false");
    openMenu();
    expect(chip()).toHaveAttribute("aria-expanded", "true");
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual(["Auto", "360p", "1080p"]);
    expect(option("Auto")).toHaveAttribute("aria-checked", "true");
    expect(option("1080p")).toHaveAttribute("aria-checked", "false");
  });

  it("a rung is held with hls.js currentLevel, remembered, and shown on the chip", async () => {
    await mountParsed();
    openMenu();
    act(() => { fireEvent.click(option("1080p")); });
    expect(live().currentLevel).toBe(1);
    expect(localStorage.getItem(STORE_KEY)).toBe("1080");
    expect(chip()).toHaveTextContent("1080p");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("Auto hands control back to ABR (currentLevel -1) and is remembered", async () => {
    await mountParsed();
    openMenu(); act(() => { fireEvent.click(option("360p")); });
    expect(live().currentLevel).toBe(0);
    openMenu(); act(() => { fireEvent.click(option("Auto")); });
    expect(live().currentLevel).toBe(-1);
    expect(localStorage.getItem(STORE_KEY)).toBe("auto");
    expect(chip()).toHaveTextContent("Auto");
  });

  it("the menu closes on Escape and on a tap outside it", async () => {
    await mountParsed();
    openMenu();
    expect(screen.getByRole("menu")).toBeInTheDocument();
    act(() => { fireEvent.keyDown(document, { key: "Escape" }); });
    expect(screen.queryByRole("menu")).toBeNull();
    openMenu();
    act(() => { fireEvent.pointerDown(document.body); });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("the open menu is what Android Back closes first (role=menu, data-state=open)", async () => {
    await mountParsed();
    openMenu();
    expect(screen.getByRole("menu")).toHaveAttribute("data-state", "open");
  });
});

describe("quality picker: remembered on the device", () => {
  it("a remembered rung is applied as soon as the rungs are known", async () => {
    localStorage.setItem(STORE_KEY, "1080");
    await mountParsed();
    expect(live().currentLevel).toBe(1);
    expect(chip()).toHaveTextContent("1080p");
  });

  it("a remembered rung that no longer exists falls back to Auto and leaves ABR alone", async () => {
    localStorage.setItem(STORE_KEY, "720");
    await mountParsed();
    expect(live().currentLevel).toBe(-1);
    expect(chip()).toHaveTextContent("Auto");
  });

  it("junk in storage is Auto", async () => {
    localStorage.setItem(STORE_KEY, "{not a rung");
    await mountParsed();
    expect(live().currentLevel).toBe(-1);
    expect(chip()).toHaveTextContent("Auto");
  });

  it("storage that throws (a private window) changes nothing and breaks nothing", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    await mountParsed();
    openMenu(); act(() => { fireEvent.click(option("1080p")); });
    expect(live().currentLevel).toBe(1);
    expect(chip()).toHaveTextContent("1080p");
  });

  it("the choice survives the fresh hls.js instance made after an expired link (403)", async () => {
    await mountParsed();
    openMenu(); act(() => { fireEvent.click(option("1080p")); });
    act(() => live().emit("hlsError", { fatal: true, type: "networkError", response: { code: 403 } }));
    await waitFor(() => expect(h.instances).toHaveLength(2));
    act(() => live().emit("hlsManifestParsed", {}));
    expect(live().currentLevel).toBe(1);
  });
});

describe("quality picker: English and Urdu", () => {
  it("English labels", async () => {
    await mountParsed();
    expect(chip()).toHaveAccessibleName("Video quality");
  });

  it("Urdu labels, with the rung numbers isolated so they cannot reorder in right-to-left text", async () => {
    await act(async () => { await i18n.changeLanguage("ur"); });
    await mountParsed();
    expect(chip()).toHaveTextContent("خودکار");
    expect(chip()).toHaveAccessibleName("ویڈیو کا معیار");
    openMenu();
    const labels = screen.getAllByRole("menuitemradio").map((i) => i.textContent);
    expect(labels).toEqual(["خودکار", "\u2066360p\u2069", "\u20661080p\u2069"]);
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
