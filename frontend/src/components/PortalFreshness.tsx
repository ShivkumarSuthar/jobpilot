"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, Skeleton } from "@/components/ui";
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
      <h2 className="text-[16px] font-semibold">Keep your profiles fresh</h2>
      <p className="mt-0.5 text-[13px] text-muted">
        Recently updated profiles come first in recruiter searches. Change one small thing there, then mark it here.
      </p>
      {portals === null ? (
        <div className="mt-3 space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-border border-t border-border">
          {portals.map((p) => (
            <li key={p.portal} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <a href={PROFILE_URL[p.portal]} target="_blank" rel="noopener noreferrer" className="focus-ring rounded text-[14px] font-semibold hover:underline">
                  {p.name}
                </a>
                <p className={`text-[13px] ${p.stale ? "font-semibold text-foreground" : "text-muted"}`}>
                  {p.days === null ? "Not updated yet" : p.stale ? `${ago(p.days)}. Time for an update` : ago(p.days)}
                  {p.days !== null && (
                    <>
                      {" · "}
                      <button type="button" onClick={() => untrack(p)} disabled={busy === p.portal} className="focus-ring rounded font-normal text-muted hover:text-foreground hover:underline" title="Stop reminding me about this site">
                        Stop
                      </button>
                    </>
                  )}
                </p>
              </div>
              {p.days !== 0 && (
                <Button size="sm" loading={busy === p.portal} onClick={() => mark(p)} aria-label={`${p.name}: updated today`}>
                  Updated today
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
