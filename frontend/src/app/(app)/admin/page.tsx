"use client";

import { Activity, AlertTriangle, Coins, Database, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ModeSwitch } from "@/components/Nav";
import { AdminBlogManager } from "@/components/admin/AdminBlogManager";
import { CatalogCard } from "@/components/admin/AdminCatalog";
import { AnnouncementCard, AuditCard, CoinsEditor } from "@/components/admin/AdminCoins";
import { AdminHeaderManager } from "@/components/admin/AdminHeaderManager";
import { PlatformKeys, PlatformSettingsCard } from "@/components/admin/AdminKeysAndSettings";
import { DailyRunCard, ErrorsCard, PostedJobsCard, ReportsCard, SourcesCard } from "@/components/admin/AdminOps";
import { AdminPagesManager } from "@/components/admin/AdminPagesManager";
import { PaymentsCard, RevenueCard } from "@/components/admin/AdminRevenue";
import { AdminSeoManager } from "@/components/admin/AdminSeoManager";
import { money, UsersTable } from "@/components/admin/AdminUsers";
import { ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { ADMIN_TABS, onAdminTabChange, showAdminTab, tabFromHash, type AdminTab } from "@/lib/adminTabs";
import type { AdminOverview } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";

export default function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>("revenue");
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const router = useRouter();

  // Only admins may see this page: everyone else goes back to the dashboard (the API refuses them anyway).
  useEffect(() => {
    api
      .me()
      .then((u) => (u.role === "admin" ? setAllowed(true) : (setAllowed(false), router.replace("/dashboard"))))
      .catch(() => setAllowed(false));
  }, [router]);

  const load = useCallback(async () => {
    try {
      setOverview(await api.admin.overview());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    }
  }, []);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  // The section is in the address (#users): the sidebar links to it, and back/forward work.
  useEffect(() => {
    const sync = () => setTab(tabFromHash(window.location.hash));
    sync();
    return onAdminTabChange(sync);
  }, []);

  function open(t: AdminTab) {
    setTab(t);
    showAdminTab(t);
  }

  if (!allowed) return null;
  if (error && !overview) return <ErrorBox message={error} />;

  return (
    <div className="space-y-6">
      <PageHeader title="Admin" subtitle="Revenue, users, coins, keys and operations." actions={<ModeSwitch compact />} />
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
        <Stat
          icon={<Users />}
          label="Users"
          value={overview?.users}
          sub={overview ? `${overview.active_today} active · ${overview.new_users_today} new today` : ""}
        />
        <Stat
          icon={<Activity />}
          label="AI use today"
          value={overview ? overview.ai_scores_today + overview.ai_docs_today : undefined}
          sub={overview ? `${overview.ai_scores_today} scores · ${overview.ai_docs_today} documents · ${overview.searches_today} free searches` : ""}
        />
        <Stat
          icon={<Coins />}
          label="AI cost this month"
          value={overview ? money(overview.platform_cost_month) : undefined}
          sub={overview ? `Today ${money(overview.platform_cost_today)}` : ""}
        />
        <Stat icon={<Database />} label="Jobs in shared pool" value={overview?.pooled_jobs.toLocaleString("en-IN")} sub="Fetched once, reused by all" />
      </div>

      {/* Phones: the sections as tabs. On wider screens the sidebar lists them, so this row would repeat it. */}
      <div className="-mx-1 flex gap-1.5 overflow-x-auto border-b border-border px-1 pb-3 lg:hidden">
        {ADMIN_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => open(t.id)}
            className={`focus-ring flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition ${
              tab === t.id ? "bg-foreground text-background" : "text-muted hover:bg-surface-2 hover:text-foreground"
            }`}
          >
            <t.icon className="h-4 w-4" />
            {t.label}
          </button>
        ))}
      </div>

      {tab === "revenue" && (
        <div className="space-y-6">
          <SafeSection name="Revenue"><RevenueCard /></SafeSection>
          <SafeSection name="Payments"><PaymentsCard /></SafeSection>
        </div>
      )}

      {tab === "users" && <SafeSection name="Users"><UsersTable /></SafeSection>}

      {tab === "plans" && (
        <div className="space-y-6">
          <SafeSection name="Settings"><PlatformSettingsCard section="payments" /></SafeSection>
          <SafeSection name="Coins & prices"><CoinsEditor /></SafeSection>
          <SafeSection name="Keys"><PlatformKeys group="payments" /></SafeSection>
        </div>
      )}

      {tab === "ai" && (
        <div className="space-y-6">
          <SafeSection name="Settings"><PlatformSettingsCard section="ai" /></SafeSection>
          <SafeSection name="Keys"><PlatformKeys group="ai" /></SafeSection>
          <SafeSection name="Settings"><PlatformSettingsCard section="sources" /></SafeSection>
          <SafeSection name="Keys"><PlatformKeys group="sources" /></SafeSection>
        </div>
      )}

      {tab === "site" && (
        <div className="space-y-6">
          <SafeSection name="Settings"><PlatformSettingsCard section="email" /></SafeSection>
          <SafeSection name="Keys"><PlatformKeys group="email" /></SafeSection>
          <SafeSection name="Settings"><PlatformSettingsCard section="site" /></SafeSection>
          <SafeSection name="Login keys"><PlatformKeys group="login" /></SafeSection>
        </div>
      )}

      {tab === "header" && <SafeSection name="Header Management"><AdminHeaderManager /></SafeSection>}

      {tab === "pages" && <SafeSection name="Pages Management"><AdminPagesManager /></SafeSection>}

      {tab === "blog" && <SafeSection name="Blog & News"><AdminBlogManager /></SafeSection>}

      {tab === "seo" && <SafeSection name="SEO Management"><AdminSeoManager /></SafeSection>}

      {tab === "announce" && <SafeSection name="Announcement"><AnnouncementCard /></SafeSection>}

      {tab === "ops" && (
        <div className="space-y-6">
          {overview && <SafeSection name="Daily run"><DailyRunCard overview={overview} onRefresh={load} /></SafeSection>}
          <SafeSection name="Settings"><PlatformSettingsCard section="automation" onSaved={load} /></SafeSection>
          <SafeSection name="Errors"><ErrorsCard /></SafeSection>
          <SafeSection name="Posted jobs"><PostedJobsCard /></SafeSection>
          <SafeSection name="Company catalog"><CatalogCard /></SafeSection>
          <SafeSection name="Job sources"><SourcesCard /></SafeSection>
          <SafeSection name="Reports"><ReportsCard /></SafeSection>
        </div>
      )}

      {tab === "audit" && <SafeSection name="Audit log"><AuditCard /></SafeSection>}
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
