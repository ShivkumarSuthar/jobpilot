"use client";

import { Activity, AlertTriangle, ChevronDown, Coins, Database, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ModeSwitch } from "@/components/Nav";
import { AdminBlogManager } from "@/components/admin/AdminBlogManager";
import { CatalogCard } from "@/components/admin/AdminCatalog";
import { AnnouncementCard, AuditCard, CoinsEditor } from "@/components/admin/AdminCoins";
import { AdminHeaderManager } from "@/components/admin/AdminHeaderManager";
import { PlatformKeys, PlatformSettingsCard } from "@/components/admin/AdminKeysAndSettings";
import { DailyRunCard, ErrorsCard, PostedJobsCard, ReportsCard, SourcesCard } from "@/components/admin/AdminOps";
import { AdminPagesManager } from "@/components/admin/AdminPagesManager";
import { ExpensesCard } from "@/components/admin/AdminExpenses";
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

  const loadingOverview = useRef(false);
  const load = useCallback(async (): Promise<boolean> => {
    if (loadingOverview.current) return true;
    loadingOverview.current = true;
    try {
      setOverview(await api.admin.overview());
      setError(null);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
      return false;
    } finally {
      loadingOverview.current = false;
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
  const CurrentIcon = (ADMIN_TABS.find((t) => t.id === tab) ?? ADMIN_TABS[0]).icon;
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

      {/* Phones: the summary only on the first section, so the other sections start at the top of the screen. */}
      <div className={`grid-cols-2 gap-3 sm:gap-4 lg:grid xl:grid-cols-4 ${tab === "revenue" ? "grid" : "hidden"}`}>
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
          sub={overview ? `${overview.ai_scores_today} scores · ${overview.ai_docs_today} docs · ${overview.searches_today} searches` : ""}
        />
        <Stat
          icon={<Coins />}
          label="AI cost this month"
          value={overview ? money(overview.platform_cost_month) : undefined}
          sub={overview ? `Today ${money(overview.platform_cost_today)}` : ""}
        />
        <Stat icon={<Database />} label="Jobs in shared pool" value={overview?.pooled_jobs.toLocaleString("en-IN")} sub="Fetched once, reused by all" />
      </div>

      {/* Phones and tablets: pick the section from one list (12 tabs in a sideways-scrolling row hid most of them).
          On wider screens the sidebar lists them. */}
      <label className="block lg:hidden">
        <span className="mb-1.5 block text-xs font-medium text-muted">Section</span>
        <span className="relative block">
          <CurrentIcon className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-muted" />
          <select
            value={tab}
            onChange={(e) => open(e.target.value as AdminTab)}
            className="focus-ring h-12 w-full appearance-none rounded-xl border border-border bg-surface pr-10 pl-10 text-[15px] font-semibold"
          >
            {ADMIN_TABS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 h-4 w-4 -translate-y-1/2 text-muted" />
        </span>
      </label>

      {tab === "revenue" && (
        <div className="space-y-6">
          <SafeSection name="Revenue"><RevenueCard /></SafeSection>
          <SafeSection name="Expenses"><ExpensesCard /></SafeSection>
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
    <div className="card min-w-0 p-3.5 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs text-muted sm:text-sm">{label}</span>
        <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent sm:flex [&_svg]:h-[18px] [&_svg]:w-[18px]">
          {icon}
        </span>
      </div>
      {value === undefined ? (
        <Skeleton className="mt-3 h-8 w-16" />
      ) : (
        <p className="mt-1.5 text-xl font-semibold tabular-nums tracking-tight break-words sm:mt-2 sm:text-2xl">{value}</p>
      )}
      <p className="mt-1 text-xs text-muted">{sub}</p>
    </div>
  );
}
