import { linkOf, isUnlinked } from "../../lib/recordingLink";
import { lastSavedAt } from "../../lib/keptOffer";
import type { KeptRecording, KeptSummary } from "../../lib/recordingStore";

/**
 * bd-o15qnr.55 (queue #363) — a recording kept on this phone that belongs to no visit (made before 26 Nov, or by the old
 * Observations page): the operator, 3 Dec, "lets keep those, hide them from the home page in 3 days, and auto delete after
 * 30 days", and "upload to server first, phone deletes after confirmed upload (30-day deadline); kept for later analysis".
 * Replaces the 26 Nov "never lost" rule for these copies.
 *
 *   day 0–3    in Needs you and the Home count, with its tray
 *   day 3–30   off Needs you and Home; listed under "On this phone"; uploaded as soon as there is internet
 *   day 30+    removed from the phone only once the server has it (and its log has the key); else kept and retried
 *
 * No table: the R2 key and the `recording.unlinked_uploaded` / `recording.unlinked_deleted` log rows are the record.
 */
export const DAY_MS = 86_400_000;
export const HIDE_AFTER_DAYS = 3;
export const DELETE_AFTER_DAYS = 30;
/** The earliest removal on a phone is this many days after it first ran this rule: a copy already past 30 days is not taken at once. */
export const DELETE_GRACE_DAYS = 7;
const IDLE_MS = 10 * 60_000;
const MAX_FAILS_IN_A_ROW = 3;

const PK_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" });

/** Whole days since it started (0 when the time is unreadable). */
export function ageDays(startedAt: string, now: number): number {
  const at = Date.parse(startedAt);
  return Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / DAY_MS)) : 0;
}

/** Unlinked and at least 3 days old: off Needs you and Home, listed under On this phone. */
export function isOnPhoneOnly(it: { state: string; startedAt: string }, now: number): boolean {
  return it.state === "unlinked" && ageDays(it.startedAt, now) >= HIDE_AFTER_DAYS;
}

/** The Pakistan day (YYYY-MM-DD) it leaves the phone: 30 days after it was recorded. */
export function leavesOn(startedAt: string): string {
  const at = Date.parse(startedAt);
  return PK_DAY.format(new Date((Number.isFinite(at) ? at : 0) + DELETE_AFTER_DAYS * DAY_MS));
}

export const unlinkedFilename = (id: string, ext: string) => `unlinked-${id}${ext || ".webm"}`;

/** A copy this rule covers: not a teacher's lesson or spoken answer, and naming no visit or observation. */
export function isKeepable(meta: KeptSummary["meta"]): boolean {
  const link = linkOf(meta);
  if (link?.kind === "dc" || link?.kind === "reflection") return false;
  return isUnlinked(meta);
}

export type KeptCounts = {
  k: "listed"; total: number; linked: number; unlinked: number; paused: number; notSent: number; onPhone: number; unconfirmed: number;
  age: { d0_3: number; d3_7: number; d7_30: number; d30p: number };
};

/** The once-per-load log row: counts by state and age bucket (no ids, no names). */
export function keptCounts(items: { state: string; startedAt: string; uploadedAt?: string | null }[], now: number): KeptCounts {
  const c: KeptCounts = { k: "listed", total: items.length, linked: 0, unlinked: 0, paused: 0, notSent: 0, onPhone: 0, unconfirmed: 0, age: { d0_3: 0, d3_7: 0, d7_30: 0, d30p: 0 } };
  for (const it of items) {
    const d = ageDays(it.startedAt, now);
    if (it.state === "unlinked") {
      c.unlinked += 1;
      if (!it.uploadedAt) c.unconfirmed += 1;
      if (isOnPhoneOnly(it, now)) c.onPhone += 1;
    } else {
      c.linked += 1;
      if (it.state === "paused") c.paused += 1; else c.notSent += 1;
    }
    if (d < 3) c.age.d0_3 += 1; else if (d < 7) c.age.d3_7 += 1; else if (d < DELETE_AFTER_DAYS) c.age.d7_30 += 1; else c.age.d30p += 1;
  }
  return c;
}

export type KeeperDeps = {
  list: () => Promise<KeptSummary[]>;
  read: (id: string) => Promise<KeptRecording | null>;
  /** Up to the server; resolves to the R2 key once the server has it (the join answered). */
  upload: (blob: Blob, filename: string, id: string) => Promise<string>;
  markUploaded: (id: string, key: string, at: string, bytes: number) => Promise<void>;
  markTold: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** POST /funnel/recording-kept; true when it arrived. */
  tell: (body: Record<string, unknown>) => Promise<boolean>;
  /** Ids to leave alone: the recording going on now, and ones being sent. */
  busy: () => Set<string>;
  now: () => number;
  online: () => boolean;
  /** When this phone first ran this rule (epoch ms). */
  since: () => number;
};

function logBody(k: "uploaded" | "deleted", s: KeptSummary, now: number) {
  const u = s.meta.uploaded!;
  const link = linkOf(s.meta);
  return {
    k, rid: s.meta.id, ageDays: ageDays(s.meta.startedAt, now), bytes: u.bytes, ms: s.meta.elapsedMs || 0, key: u.key,
    // a copy with a link (the old recorder remembered its teacher) vs one nothing says anything about
    src: link ? "old_recorder" : "unknown",
    link: link ? { kind: link.kind, visitId: link.visitId ?? null, observationId: link.observationId ?? null, teacherExtId: link.teacherExtId ?? null, attemptId: link.attemptId ?? null } : null,
  };
}

/**
 * One pass, on a portal open: upload each unlinked copy not yet uploaded (oldest first, one at a time, only while online),
 * tell the server's log, and remove the ones 30+ days old that are uploaded and told. Never throws; a copy that cannot go
 * up stays on the phone and is tried again on the next open.
 */
export async function keepUnlinked(d: KeeperDeps): Promise<{ uploaded: number; deleted: number; failed: number }> {
  const out = { uploaded: 0, deleted: 0, failed: 0 };
  let rows: KeptSummary[];
  try { rows = (await d.list()).filter((r) => isKeepable(r.meta)); } catch { return out; }
  rows.sort((a, b) => (a.meta.startedAt < b.meta.startedAt ? -1 : 1));
  const now = d.now();
  const busy = d.busy();
  let failsInARow = 0;
  for (const row of rows) {
    const id = row.meta.id;
    if (busy.has(id)) continue;
    if (!row.meta.finished && now - lastSavedAt(row) < IDLE_MS) continue; // still being saved, here or in another tab
    try {
      if (!row.meta.uploaded) {
        if (!d.online() || failsInARow >= MAX_FAILS_IN_A_ROW) continue;
        const kept = await d.read(id);
        if (!kept || kept.blob.size === 0) continue;
        let key: string;
        try { key = await d.upload(kept.blob, unlinkedFilename(id, row.meta.ext), id); } catch { out.failed += 1; failsInARow += 1; continue; }
        failsInARow = 0;
        const at = new Date(now).toISOString();
        await d.markUploaded(id, key, at, kept.blob.size);
        row.meta = { ...row.meta, uploaded: { key, at, bytes: kept.blob.size } };
        out.uploaded += 1;
      }
      if (row.meta.uploaded && !row.meta.uploaded.told) {
        if (await d.tell(logBody("uploaded", row, now))) {
          await d.markTold(id);
          row.meta = { ...row.meta, uploaded: { ...row.meta.uploaded, told: true } };
        }
      }
      if (row.meta.uploaded?.told && ageDays(row.meta.startedAt, now) >= DELETE_AFTER_DAYS && now >= d.since() + DELETE_GRACE_DAYS * DAY_MS) {
        const body = logBody("deleted", row, now);
        await d.remove(id);
        out.deleted += 1;
        void d.tell(body).catch(() => {});
      }
    } catch { out.failed += 1; }
  }
  return out;
}
