"use client";

import { useUrlParam, useUrlText } from "@/lib/useUrlParam";
import { Building2, ExternalLink, Pause, Play, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { swalConfirm, useToast } from "@/components/Toast";
import { Button, Card, Chip, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { useAdminRefresh } from "@/components/admin/AdminRefreshButton";
import { api } from "@/lib/api";
import { usePoll } from "@/lib/usePoll";
import type { CatalogCompany, CatalogResponse } from "@/lib/types";
import { Select } from "@/components/Select";
import { BulkPill, RowBox, SelectAllBox, SortTh, runEach, useClientSort, useSelection } from "@/components/admin/TableKit";

/* The shared company catalog (backend agent/catalog.py): companies whose own career boards ApplyAlter reads once a
   day for every user, before the daily search. Add one by pasting its careers link; the system is recognised from
   the link and the board is read once at once, so it shows straight away whether it works. */

const SYSTEM_NAMES: Record<string, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  recruitee: "Recruitee",
  smartrecruiters: "SmartRecruiters",
  workable: "Workable",
  zoho: "Zoho Recruit",
  careers: "Careers page",
};

const inputCls =
  "focus-ring h-10 w-full rounded-xl border border-border bg-background px-3.5 text-sm transition placeholder:text-muted focus:border-accent";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "never";

export function CatalogCard() {
  const [data, setData] = useState<CatalogResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  const [addingKnown, setAddingKnown] = useState(false);
  const [q, setQ] = useUrlText("q");
  const [systemFilter, setSystemFilter] = useUrlText("system");
  const [healthFilter, setHealthFilter] = useUrlParam<"all" | "active" | "errors" | "paused">("health", "all", ["all", "active", "errors", "paused"]);
  const [busy, setBusy] = useState<number | null>(null);
  const toast = useToast();

  const load = useCallback(async (): Promise<boolean> => {
    try {
      const d = await api.admin.catalog();
      setData(d);
      setError(null);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the catalog");
      return false;
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefresh(load);
  usePoll(load, !!data?.sweeping, 5000);

  const systems = useMemo(
    () => Array.from(new Set((data?.companies ?? []).map((c) => c.system))).sort(),
    [data],
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.companies ?? []).filter((c) => {
      if (systemFilter && c.system !== systemFilter) return false;
      if (healthFilter === "active" && !c.active) return false;
      if (healthFilter === "paused" && c.active) return false;
      if (healthFilter === "errors" && !c.last_error) return false;
      if (needle && !c.name.toLowerCase().includes(needle) && !c.ident.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [data, q, systemFilter, healthFilter]);

  const { sorted, sort, setSort } = useClientSort(
    shown,
    {
      name: (c) => c.name.toLowerCase(),
      system: (c) => SYSTEM_NAMES[c.system] ?? c.system,
      jobs: (c) => c.last_india_jobs ?? c.last_jobs,
      read: (c) => (c.last_fetched_at ? Date.parse(c.last_fetched_at) : null),
    },
    "name_asc",
  );
  const sel = useSelection(sorted, (c) => c.id);
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);

  async function bulk(key: string, done: string, rows: CatalogCompany[], fn: (c: CatalogCompany) => Promise<unknown>) {
    if (!rows.length) return;
    setBulkBusy(key);
    const failed = await runEach(rows, fn);
    setBulkBusy(null);
    load();
    toast(failed ? `${rows.length - failed} done, ${failed} failed.` : `${done} · ${rows.length}`, failed ? "error" : "success");
  }
  async function bulkRemove() {
    const rows = sel.picked;
    const ok = await swalConfirm({
      title: `Remove ${rows.length} ${rows.length === 1 ? "company" : "companies"}?`,
      text: "Their jobs stop reaching users after a few days.",
      confirmText: "Remove",
    });
    if (!ok) return;
    await bulk("remove", "Removed", rows, (c) => api.admin.removeCatalog(c.id));
    sel.clear();
  }
  const toPause = sel.picked.filter((c) => c.active);
  const toResume = sel.picked.filter((c) => !c.active);

  async function add() {
    setAdding(true);
    try {
      const row = await api.admin.addCatalog(url.trim(), name.trim());
      setUrl("");
      setName("");
      toast(
        row.last_error
          ? `${row.name} added, but its first read failed: ${row.last_error}`
          : `${row.name} added: ${row.last_india_jobs ?? 0} open roles in India or remote`,
        row.last_error ? "info" : "success",
      );
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't add it", "error");
    } finally {
      setAdding(false);
    }
  }

  async function toggle(c: CatalogCompany) {
    setBusy(c.id);
    try {
      await api.admin.setCatalogActive(c.id, !c.active);
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't change it", "error");
    } finally {
      setBusy(null);
    }
  }

  async function remove(c: CatalogCompany) {
    if (!(await swalConfirm({ title: `Remove ${c.name}?`, text: "Its jobs stop reaching users after a few days.", confirmText: "Remove" }))) return;
    setBusy(c.id);
    try {
      await api.admin.removeCatalog(c.id);
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't remove it", "error");
    } finally {
      setBusy(null);
    }
  }

  async function sweep() {
    try {
      const r = await api.admin.sweepCatalog();
      toast(r.started ? "Reading every company now. This can take a while; the list updates as it goes." : "A read is already running.", "info");
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't start it", "error");
    }
  }

  async function discover() {
    try {
      const r = await api.admin.discoverCatalog();
      toast(
        r.started
          ? "Looking for more company boards with India jobs. Each one is checked before it's added; refresh in a few minutes."
          : "A search is already running.",
        "info",
      );
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't start it", "error");
    }
  }

  async function addKnown() {
    setAddingKnown(true);
    try {
      const r = await api.admin.addKnownCatalog();
      toast(`${r.added} companies added. Reading their boards now.`, "success");
      load();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Couldn't add them", "error");
    } finally {
      setAddingKnown(false);
    }
  }

  if (error && !data) return <ErrorBox message={error} />;
  if (!data) return <Skeleton className="h-64 !rounded-2xl" />;
  const s = data.summary;

  return (
    <Card>
      <SectionTitle
        icon={<Building2 className="h-4 w-4" />}
        aside={
          <div className="flex flex-wrap justify-end gap-2">
            {!!data.known?.left && (
              <Button
                size="sm"
                variant="secondary"
                onClick={addKnown}
                loading={addingKnown}
                disabled={addingKnown || data.sweeping}
                title={`${data.known.left} checked companies with jobs open to India are waiting. Add a few, check the server, then add more.`}
              >
                <Plus className="h-3.5 w-3.5" /> Add {Math.min(data.known.step, data.known.left)} checked companies
              </Button>
            )}
            {data.discovery?.available && (
              <Button
                size="sm"
                variant="secondary"
                onClick={discover}
                loading={data.discovery.running}
                disabled={data.discovery.running}
                title="Finds company boards with India jobs from Google results; each is checked before it's added"
              >
                <Search className="h-3.5 w-3.5" /> {data.discovery.running ? "Finding…" : "Find more companies"}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={sweep} loading={data.sweeping} disabled={data.sweeping}>
              <RefreshCw className="h-3.5 w-3.5" /> {data.sweeping ? "Reading…" : "Read all now"}
            </Button>
          </div>
        }
      >
        Company catalog
      </SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Companies whose own career boards are read once a day for every user, before the daily search.{" "}
        <b>{s.companies}</b> companies · <b>{s.india_jobs}</b> open roles in India or remote at the last read
        {s.last_sweep ? ` · last read ${when(s.last_sweep.finished_at)} (${s.last_sweep.companies_read} companies)` : ""}.
        {data.discovery?.last && (
          <span className="mt-1 block text-xs">
            Last search for new companies {when(data.discovery.last.finished_at ?? data.discovery.last.started_at)}:{" "}
            {data.discovery.last.found} boards found, {data.discovery.last.checked} checked,{" "}
            <b>{data.discovery.last.added.length} added</b> (with jobs open to India), {data.discovery.last.rejected} skipped
            (no jobs open to India). Runs every week by itself.
          </span>
        )}
      </p>

      <div className="mb-5 grid gap-2 sm:grid-cols-[1fr_12rem_auto]">
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Careers link, e.g. careers.smartrecruiters.com/Freshworks" className={inputCls} aria-label="Careers link" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" className={inputCls} aria-label="Company name" />
        <Button variant="primary" onClick={add} loading={adding} disabled={url.trim().length < 4}>
          <Plus className="h-4 w-4" /> Add
        </Button>
      </div>
      <p className="-mt-3 mb-5 text-xs text-muted">
        Greenhouse, Lever, Ashby, Recruitee, SmartRecruiters and Workable boards are read through their public APIs. Any
        other careers page works when it publishes job data in the page (schema.org JobPosting); the first read shows
        whether it does. Workday, LinkedIn, Naukri and Indeed can&apos;t be added: they don&apos;t allow automated reading.
      </p>

      {data.companies.length > 0 && (
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search companies" className={`${inputCls} pl-9`} />
          </div>
          <Select
            value={systemFilter}
            onChange={(e) => setSystemFilter(e.target.value)}
            aria-label="Filter by ATS board"
            className="focus-ring h-10 rounded-xl border border-border bg-background px-3 text-xs font-medium"
          >
            <option value="">All systems</option>
            {systems.map((sys) => (
              <option key={sys} value={sys}>
                {SYSTEM_NAMES[sys] ?? sys}
              </option>
            ))}
          </Select>
          <div className="flex flex-wrap gap-1">
            {(
              [
                { id: "all", label: "All" },
                { id: "active", label: "Active" },
                { id: "errors", label: "With errors" },
                { id: "paused", label: "Paused" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setHealthFilter(f.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium ${healthFilter === f.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2"}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="max-h-[32rem] overflow-y-auto rounded-xl border border-border">
        <table className="rtable rtable-inset w-full min-w-[640px] text-sm">
          <thead className="sticky top-0 bg-surface">
            <tr className="text-left text-xs text-muted">
              <th className="w-8 py-2 pr-0 pl-3"><SelectAllBox sel={sel} label="Select all companies" /></th>
              <SortTh label="Company" col="name" firstAsc sort={sort} onSort={setSort} className="px-3 py-2 font-medium" />
              <SortTh label="System" col="system" firstAsc sort={sort} onSort={setSort} className="px-3 py-2 font-medium" />
              <SortTh label="India / all" col="jobs" align="right" sort={sort} onSort={setSort} className="px-3 py-2 text-right font-medium" />
              <SortTh label="Last read" col="read" sort={sort} onSort={setSort} className="px-3 py-2 font-medium" />
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {sorted.map((c) => (
              <tr key={c.id} className={`border-t border-border ${c.active ? "" : "opacity-50"}`}>
                <td className="w-8 py-2 pr-0 pl-3">
                  <RowBox checked={sel.has(c)} onChange={() => sel.toggle(c)} label={`Select ${c.name}`} />
                </td>
                <td className="rt-main px-3 py-2">
                  <a href={c.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium hover:underline">
                    {c.name} <ExternalLink className="h-3 w-3 text-muted" />
                  </a>
                  {c.last_error && <p className="text-xs text-muted">Last read failed: {c.last_error}</p>}
                </td>
                <td data-label="System" className="px-3 py-2">
                  <Chip>{SYSTEM_NAMES[c.system] ?? c.system}</Chip>
                </td>
                <td data-label="India / all" className="px-3 py-2 text-right tabular-nums">
                  {c.last_jobs === null ? "-" : `${c.last_india_jobs ?? 0} / ${c.last_jobs}`}
                </td>
                <td data-label="Last read" className="px-3 py-2 text-xs text-muted">{when(c.last_fetched_at)}</td>
                <td className="rt-actions px-3 py-2 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggle(c)}
                    disabled={busy === c.id}
                    className="focus-ring min-h-10 rounded-lg px-3 py-1 text-sm font-medium text-muted hover:text-foreground disabled:opacity-50 sm:min-h-0 sm:px-2 sm:text-xs"
                  >
                    {c.active ? "Pause" : "Resume"}
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(c)}
                    disabled={busy === c.id}
                    aria-label={`Remove ${c.name}`}
                    className="focus-ring flex h-10 w-10 items-center justify-center rounded-lg text-muted hover:text-foreground disabled:opacity-50 sm:inline-flex sm:h-auto sm:w-auto sm:p-1.5"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={6} className="rt-empty px-3 py-4 text-sm text-muted">
                  No company matches.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <BulkPill
        count={sel.picked.length}
        busy={bulkBusy}
        onClear={sel.clear}
        actions={[
          { key: "pause", label: "Pause", busyLabel: "Pausing...", icon: Pause, hidden: !toPause.length,
            onClick: () => bulk("pause", "Paused", toPause, (c) => api.admin.setCatalogActive(c.id, false)) },
          { key: "resume", label: "Resume", busyLabel: "Resuming...", icon: Play, hidden: !toResume.length,
            onClick: () => bulk("resume", "Resumed", toResume, (c) => api.admin.setCatalogActive(c.id, true)) },
          { key: "remove", label: "Remove", busyLabel: "Removing...", icon: Trash2, danger: true, onClick: bulkRemove },
        ]}
      />
    </Card>
  );
}
