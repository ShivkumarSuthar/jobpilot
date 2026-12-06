"use client";

import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { PortalFreshness as Fresh, ProfilePortal } from "@/lib/types";

const PROFILE_URL: Record<ProfilePortal, string> = {
  naukri: "https://www.naukri.com/mnjuser/profile",
  linkedin: "https://www.linkedin.com/in/me/",
  instahyre: "https://www.instahyre.com/candidate/profile/",
  foundit: "https://www.foundit.in/seeker/profile",
};

function ago(days: number) {
  return days === 0 ? "Updated today" : days === 1 ? "Updated yesterday" : `Updated ${days} days ago`;
}

/** Get found: when each job-portal profile was last updated. Recruiter searches (Naukri Resdex most of all)
 *  rank recently updated profiles higher, so a stale one is flagged. The dates are what the user marks. */
export function PortalFreshnessCard() {
  const [portals, setPortals] = useState<Fresh[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.portalFreshness().then((r) => setPortals(r.portals)).catch(() => setPortals([]));
  }, []);

  async function mark(p: Fresh) {
    setBusy(p.portal);
    try {
      setPortals((await api.markPortalRefreshed(p.portal)).portals);
      toast(`${p.name} marked as updated today`);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save", "error");
    } finally {
      setBusy(null);
    }
  }

  async function untrack(p: Fresh) {
    setBusy(p.portal);
    try {
      setPortals((await api.untrackPortal(p.portal)).portals);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't save", "error");
    } finally {
      setBusy(null);
    }
  }

  if (portals !== null && portals.length === 0) return null; // couldn't load: the rest of the page still works
  return (
    <Card>
      <SectionTitle icon={<RefreshCw className="h-4 w-4" />}>Keep your profiles fresh</SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Recruiters searching Naukri and LinkedIn see recently updated profiles first. A small real edit (headline,
        a skill, your summary) and Save is enough. Mark it here after you do, and we&apos;ll remind you when it&apos;s due.
      </p>
      {portals === null ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {portals.map((p) => (
            <li key={p.portal} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <div className="min-w-0 flex-1">
                <a
                  href={PROFILE_URL[p.portal]}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring font-semibold hover:underline"
                >
                  {p.name}
                </a>
                <p className={`text-[13px] ${p.stale ? "font-semibold text-[#7a4e00] dark:text-[#f3c969]" : "text-muted"}`}>
                  {p.days === null
                    ? "Not tracked"
                    : p.stale
                      ? `${ago(p.days)} · due for an update`
                      : `${ago(p.days)} · fresh for ${Math.max(1, p.stale_after - p.days)} more day${p.stale_after - p.days === 1 ? "" : "s"}`}
                </p>
              </div>
              <Button size="sm" variant={p.stale ? "primary" : "secondary"} loading={busy === p.portal} onClick={() => mark(p)}>
                {p.days === null ? "I use it: updated today" : "Updated today"}
              </Button>
              {p.days !== null && (
                <button
                  type="button"
                  onClick={() => untrack(p)}
                  disabled={busy === p.portal}
                  className="focus-ring text-[13px] text-muted hover:text-foreground hover:underline"
                >
                  Stop tracking
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">
        Tip: the ApplyAlter extension checks your profile against live jobs for your role. Open your profile with the
        extension panel open.
      </p>
    </Card>
  );
}
