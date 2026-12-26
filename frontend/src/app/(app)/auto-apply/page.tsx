"use client";

import { useCallback, useEffect, useState } from "react";
import { AutoApplySetup } from "@/components/auto-apply/AutoApplySetup";
import { AutoApplyToday } from "@/components/auto-apply/AutoApplyToday";
import { useUser } from "@/components/Nav";
import { EmptyState, ErrorBox, PageHeader, Skeleton, Tabs } from "@/components/ui";
import { api } from "@/lib/api";
import type { AutoSetupAnswer } from "@/lib/autoApplyTypes";
import { useUrlParam } from "@/lib/useUrlParam";

const VIEWS = ["today", "setup"] as const;

/* Auto apply: the roles and skills jobs are ordered by, and what went out. Applying happens in the extension. */
export default function AutoApplyPage() {
  const user = useUser();
  const [view, setView] = useUrlParam<(typeof VIEWS)[number]>("tab", "today", VIEWS);
  const [data, setData] = useState<AutoSetupAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = user?.apply_ready;

  const load = useCallback(() => {
    setError(null);
    api.autoApply.setup().then(setData, (e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  if (user && !open)
    return <EmptyState title="Auto apply isn't open yet">You can already check, tailor and fill each job with the Chrome extension.</EmptyState>;

  const shown = data && !data.setup ? "setup" : view; // nothing to show before the first save
  return (
    <div className="space-y-6">
      <PageHeader title="Auto apply" subtitle="We prepare each job and fill its form. You read it and press Submit." />
      <Tabs
        label="Auto apply"
        value={shown}
        onChange={setView}
        tabs={[{ id: "today", label: "Today" }, { id: "setup", label: "Roles & skills" }]}
      />
      <ErrorBox message={error} />
      {!data ? (
        error ? null : <Skeleton className="h-64 w-full rounded-2xl" />
      ) : shown === "setup" ? (
        <AutoApplySetup data={data} onSaved={(setup) => { setData({ ...data, setup }); setView("today"); }} />
      ) : (
        <AutoApplyToday onSetup={() => setView("setup")} />
      )}
    </div>
  );
}
