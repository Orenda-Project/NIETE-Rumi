/**
 * bd-q431 (queue #431) — where an adaptive training video starts.
 *
 * The R2 ladders (scripts/training-abr/encode.py) begin at 360p. The legacy videos use Taleemabad core's asset-manager
 * ladder, which begins at 144p and 288p: too small to read a slide on. So the player starts on the LOWEST rung that is at
 * least 360 pixels tall, and the connection moves it from there (down on a stall, up when it can).
 */
export const MIN_START_HEIGHT = 360;

type Rung = { height?: number | null };

/** Index of the first rung (hls.js lists them lowest first) that is >= minHeight tall; 0 when none is, or the list is empty. */
export function startLevelFor(levels: Rung[] | null | undefined, minHeight: number = MIN_START_HEIGHT): number {
  if (!Array.isArray(levels) || levels.length === 0) return 0;
  const i = levels.findIndex((l) => typeof l?.height === "number" && l.height >= minHeight);
  return i < 0 ? 0 : i;
}
