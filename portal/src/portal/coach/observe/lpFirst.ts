import { useContext, useEffect, useState } from "react";
import { peekConfig, readConfigShared } from "../../lib/useNewUi";
import { AuthContext } from "../../hooks/authContext";

/**
 * bd-5ctcm4 (queue #375; the operator 3 Dec, V2b) — portal_observe_lp_first, served as `features.observeLpFirst`: the
 * LP-first Observe flow. When? is Schedule + Start Observing Now; Start Observing Now opens the visit's page, where class,
 * subject and lesson plan come BEFORE Start recording / Upload recording; the recording screen shows the chosen plan as a
 * card under the recording. Fail-closed: only a literal `true` turns it on (the server also needs portal_lesson_plan_open,
 * whose viewer the plan card opens); unread or failed config is off and every screen is exactly as it was.
 */
export function observeLpFirstOn(cfg: unknown): boolean {
  const features = (cfg as { features?: unknown } | null | undefined)?.features;
  return !!features && typeof features === "object" && (features as { observeLpFirst?: unknown }).observeLpFirst === true;
}

/** The signed-in user's answer, from /config's shared read (no extra request); false until it says true. */
export function useObserveLpFirst(): boolean {
  const userKey = useContext(AuthContext)?.user?.phoneNumber || null;
  const [on, setOn] = useState<boolean>(() => observeLpFirstOn(peekConfig()));
  useEffect(() => {
    let live = true;
    readConfigShared().then(observeLpFirstOn).catch(() => false).then((value) => { if (live) setOn(value); });
    return () => { live = false; };
  }, [userKey]);
  return on;
}
