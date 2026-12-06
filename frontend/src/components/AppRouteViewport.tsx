"use client";

import { usePathname } from "next/navigation";
import { SkeletonForRoute } from "@/components/PageSkeletons";
import { usePendingPath } from "@/lib/navTransition";

/**
 * Immediately swaps the current page for the target page's loading skeleton the moment a link is clicked,
 * rather than keeping the old page frozen until Next.js finishes loading the target route.
 */
export function AppRouteViewport({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const pendingPath = usePendingPath();

  if (pendingPath && pendingPath !== pathname) {
    return <>{SkeletonForRoute(pendingPath)}</>;
  }
  return (
    <div key={pathname} className="anim-page-in">
      {children}
    </div>
  );
}
