"use client";

import {
  Activity,
  AlarmClock,
  AlertTriangle,
  Bot,
  Briefcase,
  Bug,
  Building2,
  ChevronDown,
  Coins,
  CreditCard,
  Database,
  Flag,
  Globe,
  KeyRound,
  LogIn,
  Mail,
  Play,
  ReceiptText,
  RefreshCw,
  Search,
  Settings2,
  TrendingUp,
  Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ModeSwitch } from "@/components/Nav";
import { AdminAccordionGroup, AdminAccordionItem } from "@/components/admin/AdminAccordion";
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
import { AppPageSkeleton } from "@/components/PageSkeletons";
import { Button, ErrorBox, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { ADMIN_TABS, onAdminTabChange, showAdminTab, tabFromHash, type AdminTab } from "@/lib/adminTabs";
import type { AdminOverview } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";

export default function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>("revenue");
  const [opsDefaultOpen, setOpsDefaultOpen] = useState<string>("run");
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
    const sync = () => {
      const h = window.location.hash.replace(/^#/, "");
      setTab(tabFromHash(window.location.hash));
      if (h === "errors") setOpsDefaultOpen("errors");
    };
    sync();
    return onAdminTabChange(sync);
  }, []);

  function open(t: AdminTab) {
    setTab(t);
    showAdminTab(t);
  }

  if (allowed === null) return <AppPageSkeleton />;
  if (!allowed) return null;
  const CurrentIcon = (ADMIN_TABS.find((t) => t.id === tab) ?? ADMIN_TABS[0]).icon;
  if (error && !overview) return <ErrorBox message={error} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin"
        subtitle="Revenue, users, coins, keys and operations."
        actions={
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => void load()} aria-label="Refresh overview">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
            <ModeSwitch compact />
          </div>
        }
      />
      <ErrorBox message={error} />

      {overview && overview.setup_warnings.length > 0 && (
        <details className="group rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-3.5" open>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" /> Fix before going live ({overview.setup_warnings.length})
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-amber-900 dark:text-amber-200">
            {overview.setup_warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      {/* Phones: the summary only on the first section, so the other sections start at the top of the screen. */}
      <div className={`grid-cols-2 gap-3 sm:gap-4 lg:grid xl:grid-cols-4 ${tab === "revenue" ? "grid" : "hidden"}`}>
        <Stat
          icon={<Users />}
          label="Users"
          value={overview?.users}
          sub={overview ? `${overview.active_today} active · ${overview.new_users_today} new today` : ""}
          onClick={() => open("users")}
        />
        <Stat
          icon={<Activity />}
          label="AI use today"
          value={overview ? overview.ai_scores_today + overview.ai_docs_today : undefined}
          sub={overview ? `${overview.ai_scores_today} scores · ${overview.ai_docs_today} docs · ${overview.searches_today} searches` : ""}
          onClick={() => open("ops")}
        />
        <Stat
          icon={<Coins />}
          label="AI cost this month"
          value={overview ? money(overview.platform_cost_month) : undefined}
          sub={overview ? `Today ${money(overview.platform_cost_today)}` : ""}
          onClick={() => open("revenue")}
        />
        <Stat
          icon={<Database />}
          label="Jobs in shared pool"
          value={overview?.pooled_jobs.toLocaleString("en-IN")}
          sub="Fetched once, reused by all"
          onClick={() => open("ops")}
        />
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
        <AdminAccordionGroup defaultOpen="revenue">
          <AdminAccordionItem
            id="revenue"
            title="Monthly revenue & profit"
            subtitle="Sales, refunds, Razorpay fees, AI cost, and 30-day trend"
            icon={<TrendingUp />}
          >
            <SafeSection name="Revenue"><RevenueCard /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="expenses"
            title="Business expenses"
            subtitle="Hosting, domain, ads, and manual monthly costs"
            icon={<ReceiptText />}
          >
            <SafeSection name="Expenses"><ExpensesCard /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="payments"
            title="Recent payments"
            subtitle="Coin pack orders, payment status, and refunds"
            icon={<CreditCard />}
          >
            <SafeSection name="Payments"><PaymentsCard /></SafeSection>
          </AdminAccordionItem>
        </AdminAccordionGroup>
      )}

      {tab === "users" && <SafeSection name="Users"><UsersTable /></SafeSection>}

      {tab === "plans" && (
        <AdminAccordionGroup defaultOpen="coins">
          <AdminAccordionItem
            id="coins"
            title="Coins & prices"
            subtitle="Action prices, coin packs, signup bonus, and expiry"
            icon={<Coins />}
          >
            <SafeSection name="Coins & prices"><CoinsEditor /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="payment-settings"
            title="Payment settings"
            subtitle="Enable or pause Razorpay checkout"
            icon={<Settings2 />}
          >
            <SafeSection name="Settings"><PlatformSettingsCard section="payments" /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="payment-keys"
            title="Razorpay keys"
            subtitle="Key ID, Key Secret, and Webhook secret"
            icon={<KeyRound />}
          >
            <SafeSection name="Keys"><PlatformKeys group="payments" /></SafeSection>
          </AdminAccordionItem>
        </AdminAccordionGroup>
      )}

      {tab === "ai" && (
        <AdminAccordionGroup defaultOpen="ai-settings">
          <AdminAccordionItem
            id="ai-settings"
            title="AI provider, models & budget"
            subtitle="Provider, scoring/writing models, and daily platform spend limit"
            icon={<Bot />}
          >
            <SafeSection name="Settings"><PlatformSettingsCard section="ai" /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="ai-keys"
            title="AI keys"
            subtitle="Claude and Gemini API keys"
            icon={<KeyRound />}
          >
            <SafeSection name="Keys"><PlatformKeys group="ai" /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="source-settings"
            title="Job sources & quotas"
            subtitle="Enable job boards and set monthly/daily fetch limits"
            icon={<Search />}
          >
            <SafeSection name="Settings"><PlatformSettingsCard section="sources" /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="source-keys"
            title="Job source & recruiter keys"
            subtitle="Adzuna, Jooble, Careerjet, JSearch, and Serper keys"
            icon={<KeyRound />}
          >
            <SafeSection name="Keys"><PlatformKeys group="sources" /></SafeSection>
          </AdminAccordionItem>
        </AdminAccordionGroup>
      )}

      {tab === "site" && (
        <AdminAccordionGroup defaultOpen="email-settings">
          <AdminAccordionItem
            id="email-settings"
            title="Email senders & daily limits"
            subtitle="Auth (no-reply), General (support replies), SMTP fallback"
            icon={<Mail />}
          >
            <SafeSection name="Settings"><PlatformSettingsCard section="email" /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="email-keys"
            title="Email secrets"
            subtitle="Resend API key, Brevo API key, SMTP password, inbound secret"
            icon={<KeyRound />}
          >
            <SafeSection name="Keys"><PlatformKeys group="email" /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="site-settings"
            title="Site identity, verification & legal"
            subtitle="Public URL, email verification, and business contact details"
            icon={<Globe />}
          >
            <SafeSection name="Settings"><PlatformSettingsCard section="site" /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="login-keys"
            title="Login with Google, GitHub, LinkedIn"
            subtitle="OAuth client IDs and secrets"
            icon={<LogIn />}
          >
            <SafeSection name="Login keys"><PlatformKeys group="login" /></SafeSection>
          </AdminAccordionItem>
        </AdminAccordionGroup>
      )}

      {tab === "header" && <SafeSection name="Header Management"><AdminHeaderManager /></SafeSection>}

      {tab === "pages" && <SafeSection name="Pages Management"><AdminPagesManager /></SafeSection>}

      {tab === "blog" && <SafeSection name="Blog & News"><AdminBlogManager /></SafeSection>}

      {tab === "seo" && <SafeSection name="SEO Management"><AdminSeoManager /></SafeSection>}

      {tab === "announce" && <SafeSection name="Announcement"><AnnouncementCard /></SafeSection>}

      {tab === "ops" && (
        <AdminAccordionGroup key={opsDefaultOpen} defaultOpen={opsDefaultOpen}>
          {overview && (
            <AdminAccordionItem
              id="run"
              title="Daily automatic search"
              subtitle="Schedule status, last pass report, and manual Run now"
              icon={<Play />}
              badge={
                overview.auto_run.running ? (
                  <span className="rounded-full bg-foreground px-2 py-0.5 text-[11px] font-medium text-background">
                    Running
                  </span>
                ) : null
              }
            >
              <SafeSection name="Daily run"><DailyRunCard overview={overview} onRefresh={load} /></SafeSection>
            </AdminAccordionItem>
          )}
          <AdminAccordionItem
            id="automation"
            title="Automation schedule & concurrency"
            subtitle="Daily run hour, parallel users, and catalog sweep behavior"
            icon={<AlarmClock />}
          >
            <SafeSection name="Settings"><PlatformSettingsCard section="automation" onSaved={load} /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="errors"
            title="Errors & diagnostics"
            subtitle="Grouped backend, scheduler, AI, and client errors"
            icon={<Bug />}
          >
            <SafeSection name="Errors"><ErrorsCard /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="posted"
            title="Curated posted jobs"
            subtitle="Manually posted jobs delivered to matching users"
            icon={<Briefcase />}
          >
            <SafeSection name="Posted jobs"><PostedJobsCard /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="catalog"
            title="Company catalog"
            subtitle="Career boards swept daily into the shared job pool"
            icon={<Building2 />}
          >
            <SafeSection name="Company catalog"><CatalogCard /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="sources"
            title="Job sources health"
            subtitle="7-day API requests, quotas, jobs found, and errors"
            icon={<Activity />}
          >
            <SafeSection name="Job sources"><SourcesCard /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="reports"
            title="Fake-hiring & scam reports"
            subtitle="Jobs flagged by users for review"
            icon={<Flag />}
          >
            <SafeSection name="Reports"><ReportsCard /></SafeSection>
          </AdminAccordionItem>
        </AdminAccordionGroup>
      )}

      {tab === "audit" && <SafeSection name="Audit log"><AuditCard /></SafeSection>}
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
  sub,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value?: string | number;
  sub: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card focus-ring min-w-0 p-3.5 text-left transition hover:border-foreground/50 sm:p-5"
    >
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
    </button>
  );
}
