import { useEffect, useRef } from "react";
import { getApiBaseUrl } from "@/lib/runtime";
import { leader, portal } from "../../services/api";
import { uploadPiecesOn } from "../../lib/coachingSend";
import { PiecesUnavailable, sendInPieces } from "../../lib/pieceUpload";
import { listKept, markUploaded, markUploadTold, readKept, deleteRecording } from "../../lib/recordingStore";
import { forgetRecording } from "../../lib/coachObserve";
import { useRecordingSession } from "../../lib/recordingSession";
import { useSendingJobs } from "./sender";
import { keepUnlinked, type KeeperDeps } from "./unlinkedKeep";

/**
 * bd-o15qnr.55 (queue #363) — on each portal open, a coach's or principal's phone uploads the copies that belong to no
 * visit and removes the ones that are 30+ days old and confirmed (unlinkedKeep.ts is the rule). Mounted once above the
 * coach's pages (CoachGate) and on the principal's Home. One pass per page load, a few seconds after the page settles,
 * one file at a time, never while she is recording or sending.
 */
const SINCE_KEY = "niete.kept.keep.since";

/** When this phone first ran the rule: the 7-day grace before any removal counts from here. */
function since(now: number): number {
  try {
    const v = Number(window.localStorage.getItem(SINCE_KEY));
    if (Number.isFinite(v) && v > 0) return v;
    window.localStorage.setItem(SINCE_KEY, String(now));
  } catch { /* private window: no removal this time, since it is always "now" */ }
  return now;
}

async function tell(body: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(`${getApiBaseUrl()}/funnel/recording-kept`, {
      method: "POST", body: JSON.stringify(body), keepalive: true, credentials: "include", headers: { "Content-Type": "text/plain;charset=UTF-8" },
    });
    return res.ok || res.status === 400; // a 400 will never be accepted: do not ask again forever
  } catch { return false; }
}

/** To R2 under her own id: in pieces (resumes after a drop) when the line is on for her, else one signed PUT. Resolves to the R2 key. */
export async function uploadUnlinked(blob: Blob, filename: string, id: string): Promise<string> {
  if (leader.observePieces && await uploadPiecesOn()) {
    try {
      return await sendInPieces(blob, filename, { api: leader.observePieces, identity: `rec:${id}` });
    } catch (err) {
      if (!(err instanceof PiecesUnavailable)) throw err;
    }
  }
  const signed = await leader.presignObserveUpload({ filename, sizeBytes: blob.size, kind: "audio" });
  await portal.uploadToR2(signed.uploadUrl, blob, signed.contentType);
  return signed.key;
}

let ran = false;

export function useKeepUnlinked(enabled = true): void {
  const session = useRecordingSession();
  const sending = useSendingJobs();
  const busyRef = useRef<Set<string>>(new Set());
  busyRef.current = new Set([...(session?.active && session.recordingId ? [session.recordingId] : []), ...sending.map((j) => j.recordingId).filter((x): x is string => !!x)]);
  useEffect(() => {
    if (ran || !enabled) return undefined;
    const timer = setTimeout(() => {
      if (ran) return;
      ran = true;
      const deps: KeeperDeps = {
        list: listKept,
        read: readKept,
        upload: uploadUnlinked,
        markUploaded,
        markTold: markUploadTold,
        remove: async (id) => { await deleteRecording(id); forgetRecording(id); },
        tell,
        busy: () => busyRef.current,
        now: () => Date.now(),
        online: () => typeof navigator === "undefined" || navigator.onLine !== false,
        since: () => since(Date.now()),
      };
      void keepUnlinked(deps).catch(() => { /* it is kept and tried again on the next open */ });
    }, 4000);
    return () => clearTimeout(timer);
  }, [enabled]);
}

