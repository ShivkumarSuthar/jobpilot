"use client";

import { Activity, AlertTriangle, Coins, Database, KeyRound, Users, Wrench } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { PlatformKeys, PlatformSettingsCard } from "@/components/admin/AdminKeysAndSettings";
import { DailyRunCard, ErrorsCard, PostedJobsCard, ReportsCard, SourcesCard } from "@/components/admin/AdminOps";
import { money, PaymentsCard, UsersTable } from "@/components/admin/AdminUsers";
import { ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { AdminOverview, AdminUser } from "@/lib/types";

type AdminTab = "users" | "config" | "ops";

const TABS: { id: AdminTab; label: string; icon: ReactNode }[] = [
  { id: "users", label: "Users & Revenue", icon: <Users className="h-4 w-4" /> },
  { id: "config", label: "Keys & Settings", icon: <KeyRound className="h-4 w-4" /> },
  { id: "ops", label: "Ops & Health", icon: <Wrench className="h-4 w-4" /> },
];

export default function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>("users");
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const router = useRouter();

  // Only admins may see this page: everyone else goes back to the dashboard (the API refuses them anyway).
  useEffect(() => {
    api
      .me()
      .then((u) => (u.role === "admin" ? setAllowed(true) : (setAllowed(false), router.replace("/"))))
      .catch(() => setAllowed(false));
  }, [router]);

  const load = useCallback(async () => {
    try {
      const [o, u] = await Promise.all([api.admin.overview(), api.admin.users()]);
      setOverview(o);
      setUsers(u);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }, []);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  useEffect(() => {
    if (window.location.hash === "#errors") setTab("ops");
  }, []);

  if (!allowed) return null;
  if (error && !overview) return <ErrorBox message={error} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Admin" subtitle="Platform keys, limits, users, and operations." />
      <ErrorBox message={error} />

      {overview && overview.setup_warnings.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4" /> Fix before going live ({overview.setup_warnings.length})
          </p>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-amber-900 dark:text-amber-200">
            {overview.setup_warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat icon={<Users />} label="Users" value={overview?.users} sub={overview ? `${overview.active_today} active today` : ""} />
        <Stat
          icon={<Activity />}
          label="Agent runs today"
          value={overview?.runs_today}
          sub={overview ? `${overview.ai_runs_today} with AI · ${overview.kits_today} AI documents` : ""}
        />
        <Stat
          icon={<Coins />}
          label="AI cost this month"
          value={overview ? money(overview.platform_cost_month) : undefined}
          sub={overview ? `Today ${money(overview.platform_cost_today)}` : ""}
        />
        <Stat icon={<Database />} label="Jobs in shared pool" value={overview?.pooled_jobs.toLocaleString("en-IN")} sub="Fetched once, reused by all" />
      </div>

      <div className="-mx-1 flex gap-1.5 overflow-x-auto border-b border-border px-1 pb-3">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`focus-ring flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
              tab === t.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2 hover:text-foreground"
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {tab === "users" && (
        <div className="space-y-6">
          <UsersTable users={users} onChange={(u) => setUsers((list) => list?.map((x) => (x.id === u.id ? u : x)) ?? null)} />
          <PaymentsCard />
        </div>
      )}

      {tab === "config" && (
        <div className="space-y-6">
          <PlatformKeys />
          <PlatformSettingsCard />
        </div>
      )}

      {tab === "ops" && (
        <div className="space-y-6">
          {overview && <DailyRunCard overview={overview} onRefresh={load} />}
          <ErrorsCard />
          <PostedJobsCard />
          <SourcesCard />
          <ReportsCard />
        </div>
      )}
    </div>
  );
}

function Stat({ icon, label, value, sub }: { icon: ReactNode; label: string; value?: string | number; sub: string }) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted">{label}</span>
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-accent [&_svg]:h-[18px] [&_svg]:w-[18px]">
          {icon}
        </span>
      </div>
      {value === undefined ? (
        <Skeleton className="mt-3 h-8 w-16" />
      ) : (
        <p className="mt-2 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      )}
      <p className="mt-1 text-xs text-muted">{sub}</p>
    </div>
  );
}
