"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { MarketScoreView } from "@/components/MarketScoreView";
import { Button, buttonClass, Card, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { MarketScore } from "@/lib/types";

/* "How does my resume compare with what employers want from someone like me?" Role comes from the job-search
   keywords, years from the profile (or the resume's dates). Recomputed on every visit; history kept. */
export default function ScorePage() {
  const [s, setS] = useState<MarketScore | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      setS(await api.marketScore());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't score your resume");
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Resume score"
        subtitle="Your resume compared with what real, recent job posts ask of someone with your role and experience."
        actions={
          s && (
            <Button variant="secondary" size="sm" loading={busy} onClick={load}>
              {!busy && <RefreshCw className="h-3.5 w-3.5" />} Recalculate
            </Button>
          )
        }
      />
      {error ? (
        <Card>
          <ErrorBox message={error} />
          <Link href="/settings" className={buttonClass("primary", "md", "mt-3")}>
            Go to Settings
          </Link>
        </Card>
      ) : !s ? (
        <Skeleton className="h-96 !rounded-2xl" />
      ) : (
        <MarketScoreView
          s={s}
          extra={
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/settings" className={buttonClass("secondary", "sm")}>
                Upload improved resume
              </Link>
              <Link href="/settings" className={buttonClass("ghost", "sm")}>
                Change role or years
              </Link>
            </div>
          }
        />
      )}
      {s && (
        <p className="text-xs text-muted">
          The role comes from your job-search keywords ({s.role || "not set"}) and your years of experience from your
          profile. The &quot;market&quot; is the jobs ApplyAlter has seen in the last 60 days; each company counts at most 3
          times so one big hirer can&apos;t skew it. It&apos;s a guide, not a recruiter&apos;s verdict.
        </p>
      )}
    </div>
  );
}
