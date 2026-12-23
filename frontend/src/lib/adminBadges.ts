"use client";

import { useEffect, useState } from "react";
import { ADMIN_REFRESH_EVENT } from "@/lib/adminTabs";
import { api } from "@/lib/api";

export interface AdminBadgeCounts {
  enquiries: number;
  requests: number;
  reports: number;
  reviews: number;
  errors: number;
}

const ZERO: AdminBadgeCounts = { enquiries: 0, requests: 0, reports: 0, reviews: 0, errors: 0 };

let cached: AdminBadgeCounts | null = null;
let cachedAt = 0;
let inflight: Promise<AdminBadgeCounts> | null = null;
const listeners = new Set<(c: AdminBadgeCounts) => void>();

function notify(next: AdminBadgeCounts) {
  cached = next;
  cachedAt = Date.now();
  listeners.forEach((fn) => fn(next));
}

async function fetchBadges(): Promise<AdminBadgeCounts> {
  if (inflight) return inflight;
  inflight = Promise.allSettled([
    api.admin.contactMessages(""),
    api.admin.jobRequests("pending"),
    api.admin.reports(),
    api.admin.feedback(),
    api.admin.errors(),
  ])
    .then(([enq, req, rep, fb, err]) => {
      const next: AdminBadgeCounts = {
        enquiries: enq.status === "fulfilled" ? enq.value.counts.new : (cached?.enquiries ?? 0),
        requests: req.status === "fulfilled" ? req.value.counts.pending : (cached?.requests ?? 0),
        reports: rep.status === "fulfilled" ? rep.value.length : (cached?.reports ?? 0),
        reviews: fb.status === "fulfilled" ? fb.value.items.filter((i) => i.status === "new").length : (cached?.reviews ?? 0),
        errors: err.status === "fulfilled" ? err.value.length : (cached?.errors ?? 0),
      };
      notify(next);
      return next;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Shared live badge counts for the admin left rail and domain pill sub-tabs (60s TTL, refreshes on ADMIN_REFRESH_EVENT). */
export function useAdminBadges(enabled = true): AdminBadgeCounts {
  const [counts, setCounts] = useState<AdminBadgeCounts>(cached ?? ZERO);

  useEffect(() => {
    if (!enabled) return;
    listeners.add(setCounts);
    if (!cached || Date.now() - cachedAt > 60_000) {
      void fetchBadges();
    } else {
      setCounts(cached);
    }
    const onRefresh = () => {
      void fetchBadges();
    };
    window.addEventListener(ADMIN_REFRESH_EVENT, onRefresh);
    return () => {
      listeners.delete(setCounts);
      window.removeEventListener(ADMIN_REFRESH_EVENT, onRefresh);
    };
  }, [enabled]);

  return counts;
}
