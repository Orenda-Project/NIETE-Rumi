import { describe, it, expect, vi } from "vitest";
import {
  DAY_MS, DELETE_AFTER_DAYS, DELETE_GRACE_DAYS, HIDE_AFTER_DAYS, ageDays, isOnPhoneOnly, keepUnlinked, keptCounts, leavesOn, unlinkedFilename,
  type KeeperDeps,
} from "./unlinkedKeep";
import type { KeptSummary } from "../../lib/recordingStore";

/**
 * bd-o15qnr.55 (queue #363) — a recording that belongs to no visit: off Needs you and Home after 3 days (still listed under
 * "On this phone"), uploaded to the server for later analysis, and removed from the phone 30 days after recording, only
 * once the server has it. The operator, 3 Dec: "lets keep those, hide them from the home page in 3 days, and auto delete
 * after 30 days" + "upload to server first, phone deletes after confirmed upload (30-day deadline); kept for later analysis".
 */
const NOW = Date.parse("2026-12-04T10:00:00Z");
const ago = (days: number) => new Date(NOW - days * DAY_MS).toISOString();

const row = (id: string, days: number, extra: Partial<KeptSummary["meta"]> = {}): KeptSummary => ({
  meta: { id, mimeType: "audio/webm", ext: ".webm", startedAt: ago(days), elapsedMs: 600_000, finished: true, ...extra },
  beats: [],
});

function deps(rows: KeptSummary[], over: Partial<KeeperDeps> = {}): KeeperDeps & { told: Record<string, unknown>[]; removed: string[]; uploads: string[] } {
  const told: Record<string, unknown>[] = [];
  const removed: string[] = [];
  const uploads: string[] = [];
  const d: KeeperDeps = {
    list: async () => rows,
    read: async (id) => ({ meta: rows.find((r) => r.meta.id === id)!.meta, blob: new Blob([new Uint8Array(1234)]), nextSeq: 1, parts: 1, beats: [] }),
    upload: async (_blob, filename, id) => { uploads.push(filename); return `classroom_audio/u1/2026-12/portal_${id}.webm`; },
    markUploaded: async (id, key, at, bytes) => {
      const r = rows.find((x) => x.meta.id === id)!;
      r.meta = { ...r.meta, uploaded: { key, at, bytes } };
    },
    markTold: async (id) => {
      const r = rows.find((x) => x.meta.id === id)!;
      r.meta = { ...r.meta, uploaded: { ...r.meta.uploaded!, told: true } };
    },
    remove: async (id) => { removed.push(id); const i = rows.findIndex((x) => x.meta.id === id); if (i >= 0) rows.splice(i, 1); },
    tell: async (body) => { told.push(body); return true; },
    busy: () => new Set(),
    now: () => NOW,
    online: () => true,
    since: () => NOW - 30 * DAY_MS, // this phone has had the keeper for a month: the grace is over
    ...over,
  };
  return Object.assign(d, { told, removed, uploads });
}

describe("the rules in numbers", () => {
  it("3 days off Needs you and Home, 30 days off the phone, 7 days grace after the release reaches a phone", () => {
    expect([HIDE_AFTER_DAYS, DELETE_AFTER_DAYS, DELETE_GRACE_DAYS]).toEqual([3, 30, 7]);
  });
  it("ageDays counts whole days since the recording started", () => {
    expect(ageDays(ago(0.5), NOW)).toBe(0);
    expect(ageDays(ago(3), NOW)).toBe(3);
    expect(ageDays(ago(12.9), NOW)).toBe(12);
    expect(ageDays("not a date", NOW)).toBe(0);
  });
  it("an unlinked copy is On this phone from 3 days; a linked one never", () => {
    expect(isOnPhoneOnly({ state: "unlinked", startedAt: ago(2.9) }, NOW)).toBe(false);
    expect(isOnPhoneOnly({ state: "unlinked", startedAt: ago(3) }, NOW)).toBe(true);
    expect(isOnPhoneOnly({ state: "unsent", startedAt: ago(40) }, NOW)).toBe(false);
    expect(isOnPhoneOnly({ state: "paused", startedAt: ago(40) }, NOW)).toBe(false);
  });
  it("leavesOn is the day 30 days after it was recorded (Pakistan day)", () => {
    expect(leavesOn("2026-11-24T08:00:00Z")).toBe("2026-12-24");
    expect(leavesOn("2026-11-21T20:00:00Z")).toBe("2026-12-22"); // 01:00 on the 22nd in Pakistan
  });
  it("names the file unlinked-<id><ext>", () => {
    expect(unlinkedFilename("rec-1", ".webm")).toBe("unlinked-rec-1.webm");
    expect(unlinkedFilename("rec-1", ".m4a")).toBe("unlinked-rec-1.m4a");
  });
});

describe("keepUnlinked — upload", () => {
  it("uploads each unlinked copy, oldest first, one at a time; marks it; tells the server", async () => {
    const rows = [row("new-0001", 4), row("old-0001", 20)];
    const d = deps(rows);
    const out = await keepUnlinked(d);
    expect(d.uploads).toEqual(["unlinked-old-0001.webm", "unlinked-new-0001.webm"]);
    expect(out).toMatchObject({ uploaded: 2, deleted: 0, failed: 0 });
    expect(rows[0].meta.uploaded?.key).toMatch(/^classroom_audio\//);
    expect(d.told.map((t) => [t.k, t.rid, t.ageDays])).toEqual([["uploaded", "old-0001", 20], ["uploaded", "new-0001", 4]]);
    expect(d.told[0]).toMatchObject({ bytes: 1234, ms: 600_000, key: "classroom_audio/u1/2026-12/portal_old-0001.webm", src: "unknown" });
  });
  it("a copy still in Needs you (under 3 days) is uploaded too: the server should have it as soon as it can", async () => {
    const d = deps([row("fresh-001", 1)]);
    await keepUnlinked(d);
    expect(d.uploads).toEqual(["unlinked-fresh-001.webm"]);
  });
  it("a copy that already went up is not sent again", async () => {
    const r = row("done-0001", 10);
    r.meta.uploaded = { key: "classroom_audio/u1/2026-12/portal_done.webm", at: ago(5), bytes: 10, told: true };
    const d = deps([r]);
    await keepUnlinked(d);
    expect(d.uploads).toEqual([]);
    expect(d.told).toEqual([]);
  });
  it("never a linked copy, a teacher's take, her spoken answer, the one recording now, or one being sent", async () => {
    const rows = [
      row("linked-001", 10, { link: { kind: "obs", visitId: "visit-1" } }),
      row("debrief-01", 10, { link: { kind: "dbrf", observationId: "obs-1" } }),
      row("dc-000001", 10, { link: { kind: "dc", attemptId: "att-1" } }),
      row("dc-no-att1", 10, { link: { kind: "dc" } }),
      row("reflect-01", 10, { link: { kind: "reflection", observationId: "obs-2" } }),
      row("busy-0001", 10),
      row("mine-00001", 10),
    ];
    const d = deps(rows, { busy: () => new Set(["busy-0001"]) });
    await keepUnlinked(d);
    expect(d.uploads).toEqual(["unlinked-mine-00001.webm"]);
  });
  it("a link with no visit (kept before 25 Nov) is unlinked: uploaded, tagged old_recorder with its link fields", async () => {
    const d = deps([row("nov-00001", 15, { link: { kind: "obs", visitId: null, teacherExtId: "niete:t1", teacherName: "Ayesha Bibi" } })]);
    await keepUnlinked(d);
    expect(d.told[0]).toMatchObject({ k: "uploaded", src: "old_recorder", link: { kind: "obs", teacherExtId: "niete:t1" } });
    expect(JSON.stringify(d.told[0])).not.toMatch(/Ayesha/);
  });
  it("one still being saved (not finished, saved a minute ago) is left alone", async () => {
    const d = deps([row("live-00001", 0, { finished: false, startedAt: new Date(NOW - 60_000).toISOString(), elapsedMs: 30_000 })]);
    await keepUnlinked(d);
    expect(d.uploads).toEqual([]);
  });
  it("offline: nothing is sent, nothing is lost", async () => {
    const rows = [row("off-000001", 20)];
    const d = deps(rows, { online: () => false });
    const out = await keepUnlinked(d);
    expect(d.uploads).toEqual([]);
    expect(out.uploaded).toBe(0);
    expect(rows).toHaveLength(1);
  });
  it("a failed upload keeps the copy, marks nothing, and stops after 3 failures in a row (a dead line is not hammered)", async () => {
    const rows = [row("f-0000001", 9), row("f-0000002", 8), row("f-0000003", 7), row("f-0000004", 6)];
    const upload = vi.fn(async () => { throw new Error("network"); });
    const d = deps(rows, { upload });
    const out = await keepUnlinked(d);
    expect(upload).toHaveBeenCalledTimes(3);
    expect(out).toMatchObject({ uploaded: 0, failed: 3 });
    expect(rows.every((r) => !r.meta.uploaded)).toBe(true);
    expect(d.told).toEqual([]);
  });
  it("an empty recording is not uploaded (nothing to keep)", async () => {
    const d = deps([row("empty-0001", 10)], { read: async (id) => ({ meta: row(id, 10).meta, blob: new Blob([]), nextSeq: 0, parts: 0, beats: [] }) });
    await keepUnlinked(d);
    expect(d.uploads).toEqual([]);
  });
  it("the server was not told (offline right after the upload): the copy is marked uploaded and the next run tells again", async () => {
    const rows = [row("tell-00001", 10)];
    const d1 = deps(rows, { tell: async () => false });
    await keepUnlinked(d1);
    expect(rows[0].meta.uploaded?.told).toBeFalsy();
    const d2 = deps(rows);
    await keepUnlinked(d2);
    expect(d2.uploads).toEqual([]); // not uploaded twice
    expect(d2.told.map((t) => t.k)).toEqual(["uploaded"]);
    expect(rows[0].meta.uploaded?.told).toBe(true);
  });
});

describe("keepUnlinked — leaving the phone", () => {
  const uploaded = (id: string, days: number, told = true): KeptSummary => {
    const r = row(id, days);
    r.meta.uploaded = { key: `classroom_audio/u1/2026-12/portal_${id}.webm`, at: ago(days - 1), bytes: 4321, ...(told ? { told: true } : {}) };
    return r;
  };
  it("30+ days old AND confirmed: removed, and logged (ids, age, size, R2 key)", async () => {
    const rows = [uploaded("gone-00001", 31)];
    const d = deps(rows);
    const out = await keepUnlinked(d);
    expect(d.removed).toEqual(["gone-00001"]);
    expect(out.deleted).toBe(1);
    expect(d.told).toEqual([expect.objectContaining({ k: "deleted", rid: "gone-00001", ageDays: 31, bytes: 4321, key: "classroom_audio/u1/2026-12/portal_gone-00001.webm" })]);
  });
  it("exactly 30 days is enough; 29 is not", async () => {
    const rows = [uploaded("d30-000001", 30), uploaded("d29-000001", 29)];
    const d = deps(rows);
    await keepUnlinked(d);
    expect(d.removed).toEqual(["d30-000001"]);
  });
  it("30+ days old but NOT confirmed: kept, and uploaded now (retried); removed on a later open, once confirmed", async () => {
    const rows = [row("late-00001", 40)];
    const d1 = deps(rows, { upload: async () => { throw new Error("network"); } });
    await keepUnlinked(d1);
    expect(d1.removed).toEqual([]);
    expect(rows).toHaveLength(1);
    const d2 = deps(rows);
    const out = await keepUnlinked(d2);
    expect(out.uploaded).toBe(1);
    expect(d2.removed).toEqual(["late-00001"]); // upload, tell, then the 30-day rule: gone in the same open
  });
  it("uploaded but the server was never told: kept until it is (the log must hold the key before the copy goes)", async () => {
    const rows = [uploaded("untold-001", 45, false)];
    const d = deps(rows, { tell: async () => false });
    await keepUnlinked(d);
    expect(d.removed).toEqual([]);
  });
  it("the first 7 days after this phone got the release, nothing is removed (the earliest removal)", async () => {
    const rows = [uploaded("grace-0001", 60)];
    const d = deps(rows, { since: () => NOW - 2 * DAY_MS });
    const out = await keepUnlinked(d);
    expect(d.removed).toEqual([]);
    expect(out.deleted).toBe(0);
    const d2 = deps(rows, { since: () => NOW - 7 * DAY_MS });
    await keepUnlinked(d2);
    expect(d2.removed).toEqual(["grace-0001"]);
  });
  it("a copy being sent or recorded now is never removed", async () => {
    const rows = [uploaded("busy-00001", 60)];
    const d = deps(rows, { busy: () => new Set(["busy-00001"]) });
    await keepUnlinked(d);
    expect(d.removed).toEqual([]);
  });
});

describe("keptCounts — the once-per-load log row", () => {
  it("counts by state and age bucket, ids and names never", () => {
    const item = (state: string, days: number, uploaded = false) => ({ state, startedAt: ago(days), uploadedAt: uploaded ? ago(1) : null });
    const c = keptCounts([item("unlinked", 1), item("unlinked", 4), item("unlinked", 10, true), item("unlinked", 40), item("paused", 0), item("unsent", 2)] as never, NOW);
    expect(c).toEqual({
      k: "listed", total: 6, linked: 2, unlinked: 4, paused: 1, notSent: 1, onPhone: 3, unconfirmed: 3,
      age: { d0_3: 3, d3_7: 1, d7_30: 1, d30p: 1 },
    });
  });
});
