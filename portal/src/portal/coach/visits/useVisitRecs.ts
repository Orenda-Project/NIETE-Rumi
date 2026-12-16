import { useEffect, useState } from "react";
import { coach } from "../../services/api";
import type { VisitRec, VisitRecs } from "../types";

/**
 * Queue #490 — the TDE's recommended visits for this leader (coach or principal), and the order her teacher lists use.
 *
 * DARK BY DEFAULT. `null` until the read comes back, and for ever when the server says { on: false } (the tde_visits switch does not show her), the
 * route is missing, or the read fails: every caller then renders exactly what it rendered before this existed. Shared for 30 s like the pending read.
 */
export type ActiveVisitRecs = Extract<VisitRecs, { on: true }>;

const TTL_MS = 30_000;
let cache: { at: number; value: Promise<ActiveVisitRecs | null> } | null = null;

export function readVisitRecs(): Promise<ActiveVisitRecs | null> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
  const value = Promise.resolve()
    .then(() => coach.getVisitRecs())
    .then((r) => (r && r.on === true && Array.isArray(r.rows) && Array.isArray(r.order) ? (r as ActiveVisitRecs) : null))
    .catch(() => null);
  cache = { at: Date.now(), value };
  return value;
}

/** Tests only: forget the shared read. */
export function resetVisitRecsCache(): void {
  cache = null;
}

export function useVisitRecs(): ActiveVisitRecs | null {
  const [recs, setRecs] = useState<ActiveVisitRecs | null>(null);
  useEffect(() => {
    let live = true;
    void readVisitRecs().then((r) => { if (live) setRecs(r); });
    return () => { live = false; };
  }, []);
  return recs;
}

/** The recommended visit for one teacher, if there is one. */
export function recOf(recs: ActiveVisitRecs | null, teacherExtId: string | null | undefined): VisitRec | null {
  if (!recs || !teacherExtId) return null;
  return recs.rows.find((r) => r.teacherExtId === teacherExtId) ?? null;
}

/**
 * Her teachers in the TDE list order (recommended first, then never observed, then the oldest last HITL observation), by the server's `order`.
 * No recs (the switch is off for her): the list comes back as it is, the same array. Anyone the server did not name goes last, in the order given.
 */
export function inVisitOrder<T>(list: T[], recs: ActiveVisitRecs | null, keyOf: (t: T) => string | null | undefined): T[] {
  if (!recs) return list;
  const rank = new Map(recs.order.map((k, i) => [k, i]));
  const at = (t: T) => rank.get(keyOf(t) ?? "") ?? Number.MAX_SAFE_INTEGER;
  return list.map((t, i) => ({ t, i })).sort((a, b) => at(a.t) - at(b.t) || a.i - b.i).map((x) => x.t);
}
