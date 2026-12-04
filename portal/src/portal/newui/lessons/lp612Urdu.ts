import { useContext, useEffect, useState } from "react";
import { peekConfig, readConfigShared } from "../../lib/useNewUi";
import { AuthContext } from "../../hooks/authContext";

/**
 * bd-zrdvmi.108 (ICT sheet, Lesson Plan row 1009) — a Grade 6-12 lesson page offers the same plan in Urdu. The bot
 * already writes Grade 6-12 plans in Urdu (an English-medium book gets its Urdu layer); the app only ever asked
 * English. Fail-closed: only a literal `true` in `features.lp612UrduOpen` (portal_lp612_urdu_open) shows the button.
 */
export function lp612UrduOn(cfg: unknown): boolean {
  const features = (cfg as { features?: unknown } | null | undefined)?.features;
  return !!features && typeof features === "object" && (features as { lp612UrduOpen?: unknown }).lp612UrduOpen === true;
}

/** The signed-in user's answer, from /config's shared read; false until it says true. */
export function useLp612UrduOpen(): boolean {
  const userKey = useContext(AuthContext)?.user?.phoneNumber || null;
  const [on, setOn] = useState<boolean>(() => lp612UrduOn(peekConfig()));
  useEffect(() => {
    let live = true;
    readConfigShared().then(lp612UrduOn).catch(() => false).then((value) => { if (live) setOn(value); });
    return () => { live = false; };
  }, [userKey]);
  return on;
}
