"use client";

import { usePathname } from "next/navigation";
import { SkeletonForRoute } from "@/components/PageSkeletons";
import { usePendingPath } from "@/lib/navTransition";
import { isAccountPath, isSettingsPath, pageKey } from "@/lib/settingsNav";
import { useAdminMode } from "./Nav";
import { SettingsFrame } from "./SettingsFrame";

/**
 * Immediately swaps the current page for the target page's loading skeleton the moment a link is clicked,
 * rather than keeping the old page frozen until Next.js finishes loading the target route.
 * What both pages share stays: a tab of the same page is never a page change (pageKey), and Settings <-> Account keep
 * their title and left menu, only the right side loads.
 */
export function AppRouteViewport({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const pendingPath = usePendingPath();
  const adminMode = useAdminMode();

  const loading = pendingPath && pageKey(pendingPath) !== pageKey(pathname) ? pendingPath : null;
  const path = loading ?? pathname;
  const body = loading ? (
    SkeletonForRoute(loading)
  ) : (
    <div key={pageKey(pathname)} className="anim-page-in">
      {children}
    </div>
  );
  // an admin's own profile has the admin menu on its left already
  if (!adminMode && (isSettingsPath(path) || isAccountPath(path))) return <SettingsFrame path={path}>{body}</SettingsFrame>;
  return <>{body}</>;
}
