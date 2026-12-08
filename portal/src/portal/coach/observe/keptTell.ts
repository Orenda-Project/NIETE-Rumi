import { getApiBaseUrl } from "@/lib/runtime";
import type { KeptCounts } from "./unlinkedKeep";

/**
 * bd-o15qnr.55 (queue #363) — `recording.kept_listed`: how many copies this phone holds, by state and age bucket, told to the
 * server once per Needs you load (counts only: no ids, no names, no audio). Best effort, throttled so a page that mounts
 * several lists tells it once. It is how the backlog (his 4, and every coach's) is read from the server.
 */
let lastAt = 0;
const EVERY_MS = 30_000;

export function tellKeptListed(counts: KeptCounts, now = Date.now()): void {
  if (counts.total === 0 || now - lastAt < EVERY_MS) return;
  lastAt = now;
  try {
    void fetch(`${getApiBaseUrl()}/funnel/recording-kept`, {
      method: "POST", body: JSON.stringify(counts), keepalive: true, credentials: "include", headers: { "Content-Type": "text/plain;charset=UTF-8" },
    }).catch(() => {});
  } catch { /* instrumentation only */ }
}

/** Tests only. */
export function __resetKeptTell(): void { lastAt = 0; }
