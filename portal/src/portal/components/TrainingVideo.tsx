import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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

  // A new module (new URLs) starts the ladder again from the top.
  useEffect(() => {
    setStage(hls ? "hls" : "original");
    setRung(null);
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
        let recovered = false;
        // A ladder whose lowest rungs are below 360p (the legacy asset-manager one) starts on its first readable rung.
        h.on(Hls.Events.MANIFEST_PARSED, () => {
          const first = startLevelFor(h.levels);
          if (first > 0) h.startLevel = first;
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

    return () => { cancelled = true; instance?.destroy(); };
  }, [hls, stage, stepDown]);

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
  return (
    <div className="relative">
      {video}
      {stage === "hls" && rung ? (
        <span
          aria-hidden="true"
          data-testid={testId ? `${testId}-quality` : undefined}
          className="pointer-events-none absolute start-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-medium leading-4 text-white"
        >
          {rung}p
        </span>
      ) : null}
    </div>
  );
}
