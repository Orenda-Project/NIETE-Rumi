import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "../teacher/i18n";
import { TRAINING_VIDEO } from "./trainingVideoCopy";
import { startLevelFor } from "./trainingVideoLadder";

/**
 * bd-lbqlym (queue #425) — the one training video player, shared by the four training pages.
 *
 * Without `hls` it is exactly today's `<video controls preload="metadata" src>`. With `hls` (the backend adds it only
 * for modules switched on in app_settings.training_video_abr) it plays an adaptive stream that STARTS at the lowest
 * rung (360p) and moves up when the connection allows, and shows the rung it is on as a bare number.
 *
 * On trouble it walks down one ladder, never leaving a blank player:
 *     HLS  →  the progressive 360p MP4 (`fallback360`)  →  the original MP4 (`src`)
 * An expired media link (403) first re-asks for the playlist, which signs fresh links; twice at most.
 *
 * hls.js is imported lazily, so a page that never plays an HLS video never downloads it.
 *
 * bd-lbqlym.3 — a quality picker (a chip on the player): "Auto" (the default: hls.js moves between renditions by itself)
 * and each rendition the playlist offers, named by its height. A rung is held with hls.js `currentLevel`; Auto gives
 * control back (`currentLevel = -1`). The choice is remembered on the device (localStorage) as "auto" or a height, and is
 * applied to every fresh hls.js instance, so it survives an expired-link reload. A remembered height the playlist no
 * longer has is Auto. The picker shows only where it can act: the hls.js engine, with two or more renditions. Apple's native
 * player gives no control of the rung, and the plain-MP4 fallbacks have no rungs.
 */

export type Engine = "native" | "hlsjs" | "mp4";
type Stage = "hls" | "360" | "original";

/** Which engine plays the playlist. Apple's own player is best on Apple devices; hls.js everywhere else it can run. */
export function chooseEngine(c: { hlsJsSupported: boolean; nativeHls: boolean; isApple: boolean }): Engine {
  if (c.isApple && c.nativeHls) return "native";
  if (c.hlsJsSupported) return "hlsjs";
  if (c.nativeHls) return "native";
  return "mp4";
}

const MAX_RELOADS = 2;
const STORE_KEY = "niete.trainingVideo.quality";
type Choice = "auto" | number;

/** The remembered choice: "auto", or a rung's height. Anything else, or storage that throws, is Auto. */
function readChoice(): Choice {
  try {
    const v = localStorage.getItem(STORE_KEY);
    return v && /^\d{3,4}$/.test(v) ? Number(v) : "auto";
  } catch {
    return "auto";
  }
}
function saveChoice(c: Choice) {
  try { localStorage.setItem(STORE_KEY, String(c)); } catch { /* a private window: the choice lasts until the page closes */ }
}
const NATIVE_TYPE = "application/vnd.apple.mpegurl";

function isAppleWebKit(): boolean {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Android/.test(ua));
}

export type TrainingVideoProps = {
  /** The original MP4 (presigned). Always the last fallback. */
  src: string;
  /** Same-origin master playlist, present only when the module is switched on. */
  hls?: string | null;
  /** Presigned progressive 360p MP4, the first fallback. */
  fallback360?: string | null;
  className?: string;
  ariaLabel?: string;
  testId?: string;
  children?: ReactNode;
};

export function TrainingVideo({ src, hls, fallback360, className, ariaLabel, testId, children }: TrainingVideoProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const [stage, setStage] = useState<Stage>(hls ? "hls" : "original");
  const [rung, setRung] = useState<number | null>(null);
  const resumeAt = useRef(0);
  const Q = useCopy(TRAINING_VIDEO);
  const [choice, setChoice] = useState<Choice>(readChoice);
  const choiceRef = useRef<Choice>(choice);
  choiceRef.current = choice;
  const [heights, setHeights] = useState<number[]>([]);
  const [open, setOpen] = useState(false);
  const hlsRef = useRef<any>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // A new module (new URLs) starts the ladder again from the top.
  useEffect(() => {
    setStage(hls ? "hls" : "original");
    setRung(null);
    setHeights([]);
    setOpen(false);
    resumeAt.current = 0;
  }, [hls, src]);

  const stepDown = useCallback((from: Stage) => {
    resumeAt.current = ref.current?.currentTime ?? 0;
    setRung(null);
    if (from === "hls") setStage(fallback360 ? "360" : "original");
    else setStage("original");
  }, [fallback360]);

  useEffect(() => {
    if (!hls || stage !== "hls") return undefined;
    const el = ref.current;
    if (!el) return undefined;
    let cancelled = false;
    let instance: { destroy: () => void } | null = null;
    let reloads = 0;
    const nativeHls = !!el.canPlayType(NATIVE_TYPE);

    const playNative = () => {
      el.src = hls;
      const onError = () => stepDown("hls");
      el.addEventListener("error", onError, { once: true });
      // Only the listener goes: this cleanup runs AFTER React has committed the next stage's src, so touching src here would wipe it.
      instance = { destroy: () => el.removeEventListener("error", onError) };
    };

    // Apple devices go native without ever loading hls.js.
    if (isAppleWebKit() && nativeHls) {
      playNative();
      return () => { cancelled = true; instance?.destroy(); };
    }

    (async () => {
      let Hls: any;
      try {
        Hls = (await import("hls.js")).default;
      } catch {
        if (!cancelled) stepDown("hls");
        return;
      }
      if (cancelled) return;
      const engine = chooseEngine({ hlsJsSupported: !!Hls.isSupported(), nativeHls, isApple: false });
      if (engine === "native") { playNative(); return; }
      if (engine === "mp4") { stepDown("hls"); return; }

      const start = (position: number) => {
        const h = new Hls({
          startLevel: 0, // the lowest rung (360p): the first frame must come fast on a weak connection
          abrEwmaDefaultEstimate: 500_000, // assume half a megabit until it has measured the real speed
          capLevelToPlayerSize: false,
          startPosition: position > 0 ? position : -1,
        });
        instance = h;
        hlsRef.current = h;
        let recovered = false;
        h.on(Hls.Events.MANIFEST_PARSED, () => {
          const levels: Array<{ height?: number }> = h.levels || [];
          // A ladder whose lowest rungs are below 360p (the legacy asset-manager one) starts on its first readable rung.
          const first = startLevelFor(levels);
          if (first > 0) h.startLevel = first;
          setHeights(levels.map((l) => l?.height || 0).filter(Boolean));
          const want = choiceRef.current;
          if (want === "auto") return;
          const at = levels.findIndex((l) => l?.height === want);
          if (at >= 0) h.currentLevel = at; // her remembered rung; a missing one leaves ABR alone
        });
        h.on(Hls.Events.LEVEL_SWITCHED, (_e: string, d: { level: number }) => {
          const height = h.levels?.[d.level]?.height;
          if (height) setRung(height);
        });
        h.on(Hls.Events.ERROR, (_e: string, d: any) => {
          if (!d?.fatal || cancelled) return;
          const at = el.currentTime || position;
          if (d.type === Hls.ErrorTypes.NETWORK_ERROR && d.response?.code === 403 && reloads < MAX_RELOADS) {
            // The signed media link expired: asking for the playlist again signs a fresh one.
            reloads += 1;
            h.destroy();
            start(at);
            return;
          }
          if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
            recovered = true;
            h.recoverMediaError();
            return;
          }
          h.destroy();
          stepDown("hls");
        });
        h.loadSource(hls);
        h.attachMedia(el);
      };
      start(0);
    })();

    return () => { cancelled = true; instance?.destroy(); hlsRef.current = null; };
  }, [hls, stage, stepDown]);

  // The open menu closes on Escape (which is also what Android Back sends to an open menu) and on a tap outside it.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: Event) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [open]);

  const pick = (c: Choice) => {
    setChoice(c);
    saveChoice(c);
    setOpen(false);
    const h = hlsRef.current;
    if (!h) return;
    if (c === "auto") { h.currentLevel = -1; return; }
    const at = (h.levels || []).findIndex((l: { height?: number }) => l?.height === c);
    if (at >= 0) h.currentLevel = at;
  };

  const shownSrc = stage === "original" ? src : stage === "360" ? fallback360 || src : undefined;

  const onLoadedMetadata = () => {
    const el = ref.current;
    if (el && resumeAt.current > 0) { el.currentTime = resumeAt.current; resumeAt.current = 0; }
  };
  const onError = () => { if (stage === "360") stepDown("360"); };

  const video = (
    <video
      ref={ref}
      controls
      preload="metadata"
      src={shownSrc}
      aria-label={ariaLabel}
      className={className}
      data-testid={testId}
      onLoadedMetadata={onLoadedMetadata}
      onError={onError}
    >
      {children}
    </video>
  );

  if (!hls) return video;

  const showPicker = stage === "hls" && heights.length > 1;
  const effective: Choice = choice !== "auto" && heights.includes(choice) ? choice : "auto";
  const label = (c: Choice) => (c === "auto" ? Q.auto : Q.level(c));
  const quality = testId ? `${testId}-quality` : undefined;

  return (
    <div className="relative">
      {video}
      {showPicker ? (
        <div ref={boxRef} className="absolute end-1 top-1 z-10">
          <button
            type="button"
            data-testid={quality ? `${quality}-button` : undefined}
            aria-label={Q.quality}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="flex h-14 min-w-14 items-center justify-center"
          >
            <span className="pointer-events-none inline-flex items-center gap-1 rounded-full bg-black/60 px-3 py-1.5 text-sm font-medium leading-5 text-white">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
              </svg>
              <span>{label(effective)}</span>
            </span>
          </button>
          {open ? (
            <div
              role="menu"
              data-state="open"
              aria-label={Q.quality}
              className="absolute end-0 top-full z-10 min-w-40 overflow-hidden rounded-xl bg-white py-1 shadow-lg ring-1 ring-black/10"
            >
              {(["auto", ...heights] as Choice[]).map((c) => {
                const on = c === effective;
                return (
                  <button
                    key={String(c)}
                    type="button"
                    role="menuitemradio"
                    aria-checked={on}
                    onClick={() => pick(c)}
                    className={`flex min-h-14 w-full items-center justify-between gap-3 px-4 text-base ${on ? "font-semibold text-indigo-700" : "text-slate-800"}`}
                  >
                    <span>{label(c)}</span>
                    {on ? (
                      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
      {stage === "hls" && rung ? (
        <span
          aria-hidden="true"
          data-testid={quality}
          className="pointer-events-none absolute start-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium leading-4 text-white"
        >
          {rung}p
        </span>
      ) : null}
    </div>
  );
}
