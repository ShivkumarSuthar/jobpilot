"use client";

import { Radar } from "lucide-react";
import { useEffect, useState } from "react";
import { SafeSection } from "@/components/SafeSection";
import { SourcesPanel } from "@/components/SourcesPanel";
import { TagInput } from "@/components/TagInput";
import { useToast } from "@/components/Toast";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AppConfig } from "@/lib/types";

/* "Sites we search for you" on the Job sources page (it was under Settings → Job Search). Saves only the sources
   part of the settings, on top of a fresh copy, so a change made elsewhere meanwhile isn't undone. */
export function SourcesCard() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  useEffect(() => {
    api.config().then(setCfg, (e) => setError(e instanceof Error ? e.message : "Couldn't load your sources"));
  }, []);

  function set(patch: Partial<AppConfig["sources"]>) {
    setCfg((c) => (c ? { ...c, sources: { ...c.sources, ...patch } } : c));
    setDirty(true);
  }

  async function save() {
    if (!cfg) return;
    setSaving(true);
    setError(null);
    try {
      const fresh = await api.config();
      const saved = await api.saveConfig({ ...fresh, sources: cfg.sources });
      setCfg(saved);
      setDirty(false);
      toast("Sources saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-[20px] bg-[var(--surface)] p-4 shadow-[0_0_0_1px_var(--line)] sm:rounded-[22px] sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="m-0 flex items-center gap-2 text-[15px] font-semibold text-[var(--ink)] sm:text-[17px]">
            <Radar className="h-4 w-4" aria-hidden /> Sites we search for you
          </h2>
          <p className="mt-0.5 text-[13px] text-[var(--grey)]">
            Every site ApplyAlter searches in your daily search, with a link to each. Switch any off, or add companies.
          </p>
        </div>
        {dirty && (
          <Button variant="primary" size="sm" onClick={save} loading={saving}>
            Save changes
          </Button>
        )}
      </div>
      <ErrorBox message={error} onDismiss={() => setError(null)} />
      <div className="mt-3">
        {cfg ? (
          <SafeSection name="Job sources">
            <SourcesPanel
              cfg={cfg}
              set={set}
              tagInput={(value, onChange, placeholder) => <TagInput value={value} onChange={onChange} placeholder={placeholder} />}
            />
          </SafeSection>
        ) : !error ? (
          <Skeleton className="h-40 w-full" />
        ) : null}
      </div>
    </section>
  );
}
