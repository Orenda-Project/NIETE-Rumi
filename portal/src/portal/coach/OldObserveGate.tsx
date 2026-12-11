import { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useCoachV2, isCoachV2For } from "./useCoachV2";

/**
 * bd-o15qnr.55 (queue #363) — the old Observations pages (/portal/leader/observations and /observe/new) for a coach who
 * has the v2 app: Observe is the one place she records, so she is sent to /portal/coach (as LeaderHome already does).
 * The old "Send a lesson" page made recordings that belong to no visit (the operator's 4 "unlinked" ones); calendar
 * invites still link there. Anyone else (a leader without v2) sees the page as before. While the flag is read nothing
 * of the old page renders, so a v2 coach never sees it flash.
 */
const OldObserveGate = ({ children }: { children: ReactNode }) => {
  const { user, loading } = useAuth();
  const flag = useCoachV2(user?.phoneNumber || null, !loading && !!user);
  if (loading || !user) return <>{children}</>; // the page's own login guard decides
  if (flag === null) return null;
  if (isCoachV2For(user, flag)) return <Navigate to="/portal/coach" replace />;
  return <>{children}</>;
};

export default OldObserveGate;
