"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { startActivity, trackView } from "@/lib/activity";

/** Visits, active minutes and screens opened in the signed-in app (lib/activity.ts). Renders nothing.
 *  `screen` names a step that has no page of its own (AccessGate's "gate:verify_phone"), else the path is used. */
export function ActivityTracker({ screen }: { screen?: string }) {
  const pathname = usePathname();
  useEffect(() => startActivity(), []);
  const page = screen || pathname;
  useEffect(() => {
    if (page) trackView(page);
  }, [page]);
  return null;
}
