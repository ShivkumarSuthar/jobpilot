"use client";

import {
  Activity,
  AlarmClock,
  AlertTriangle,
  Briefcase,
  Bug,
  Building2,
  ChevronDown,
  CreditCard,
  Flag,
  MessageSquareHeart,
  KeyRound,
  LogIn,
  Play,
  ReceiptText,
  Settings2,
  Users,
} from "lucide-react";
import { AiSignupsCard } from "@/components/admin/AiSignupsCard";
import { SignupInsightsCard } from "@/components/admin/SignupInsightsCard";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ModeSwitch, useUser } from "@/components/Nav";
import { AdminAccordionGroup, AdminAccordionItem } from "@/components/admin/AdminAccordion";
import { AdminBlogManager } from "@/components/admin/AdminBlogManager";
import { AdminContactManager } from "@/components/admin/AdminContactManager";
import { CatalogCard } from "@/components/admin/AdminCatalog";
import { AnnouncementCard, AuditCard, CoinsEditor } from "@/components/admin/AdminCoins";
import { AdminHeaderManager } from "@/components/admin/AdminHeaderManager";
import { PlatformKeys, PlatformSettingsCard } from "@/components/admin/AdminKeysAndSettings";
import { BrandThemeCard } from "@/components/admin/BrandThemeCard";
import { FeedbackCard } from "@/components/admin/AdminFeedback";
import { AiSummary, DailyRunCard, ErrorsCard, OpsSummary, PostedJobsCard, ReportsCard, SourcesCard } from "@/components/admin/AdminOps";
import { AdminPagesManager } from "@/components/admin/AdminPagesManager";
import { ExpensesCard } from "@/components/admin/AdminExpenses";
import { PaymentsCard, RevenueCard } from "@/components/admin/AdminRevenue";
import { AdminSeoManager } from "@/components/admin/AdminSeoManager";
import { UsersTable } from "@/components/admin/AdminUsers";
import { AdminPageSkeleton } from "@/components/PageSkeletons";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import {
  ADMIN_ITEM_EVENT,
  ADMIN_TABS,
  adminHref,
  dispatchAdminRefresh,
  itemFromLocation,
  onAdminTabChange,
  showAdminItem,
  showAdminTab,
  tabFromLocation,
  type AdminTab,
} from "@/lib/adminTabs";
import { AdminRefreshButton } from "@/components/admin/AdminRefreshButton";
import type { AdminOverview } from "@/lib/types";
import { SafeSection } from "@/components/SafeSection";
import { ClaudeBillCard } from "@/components/admin/ClaudeBill";
import { AdminJobRequests } from "@/components/admin/AdminJobRequests";
import { AutofillStatsCard } from "@/components/admin/AutofillStats";

export default function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [lastRefreshedByTab, setLastRefreshedByTab] = useState<Partial<Record<AdminTab, Date>>>({});
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>("revenue");
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [needsMfa, setNeedsMfa] = useState(false);
  const router = useRouter();
  const me = useUser(); // the account AccessGate already loaded: no second /me before the panel opens

  // Only admins may see this page: everyone else goes back to the dashboard (the API refuses them anyway).
  useEffect(() => {
    if (!me) return;
    if (me.role !== "admin") return (setAllowed(false), router.replace("/dashboard"));
    // On the live site an admin must turn on 2FA first; the admin APIs refuse until then.
    setNeedsMfa(!!me.admin_mfa_required);
    setAllowed(!me.admin_mfa_required);
  }, [me, router]);

  const loadingOverview = useRef(false);
  const load = useCallback(async (): Promise<boolean> => {
    if (loadingOverview.current) return true;
    loadingOverview.current = true;
    try {
      const next = await api.admin.overview();
      const now = new Date();
      setOverview(next);
      setLoadedAt(now);
      setLastRefreshedByTab((prev) => ({ ...prev, revenue: now, users: now, ops: now }));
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

  useEffect(() => {
    if (!allowed) return;
    setLastRefreshedByTab((prev) => ({ ...prev, [tab]: new Date() }));
  }, [allowed, tab]);

  const refreshActiveTab = useCallback(async () => {
    await Promise.all([load(), dispatchAdminRefresh()]);
    setLastRefreshedByTab((prev) => ({ ...prev, [tab]: new Date() }));
  }, [load, tab]);

  // Every section has its own address (/admin/users): the sidebar links to it, and back/forward, refresh and
  // shared links work. Old /admin#users links and a bare /admin are rewritten to the section's own URL.
  useEffect(() => {
    const sync = () => {
      const { pathname, hash, search } = window.location;
      const t = tabFromLocation(pathname, hash);
      const named = pathname.replace(/^\/admin\/?/, "").split("/")[0];
      // A hash that isn't a section (#keys) is an in-page anchor: keep it.
      const h = hash.slice(1);
      const legacyHash = !named && (ADMIN_TABS.some((x) => x.id === h) || h === "errors" || h === "settings");
      // the open panel stays in the address (/admin/ops/errors); old /admin/errors and #errors become that
      const item = itemFromLocation(pathname) ?? (hash === "#errors" ? "errors" : null);
      const want = adminHref(t, item);
      if (pathname !== want || legacyHash) {
        window.history.replaceState(null, "", want + search + (legacyHash || hash === "#errors" ? "" : hash));
        if (item) window.dispatchEvent(new Event(ADMIN_ITEM_EVENT));
      }
      setTab(t);
    };
    sync();
    return onAdminTabChange(sync);
  }, []);

  function open(t: AdminTab) {
    setTab(t);
    showAdminTab(t);
  }

  if (allowed === null) return <AdminPageSkeleton />;
  if (needsMfa)
    return (
      <div className="mx-auto mt-16 max-w-md rounded-2xl border border-border bg-surface p-6 text-center">
        <KeyRound className="mx-auto h-8 w-8 text-muted" aria-hidden />
        <h1 className="mt-3 text-lg font-semibold">Turn on two-factor authentication</h1>
        <p className="mt-2 text-sm text-muted">
          Admin accounts can see every user and the payment settings, so the admin panel opens only after you add an
          authenticator app (Google Authenticator, Authy or 1Password). It takes a minute.
        </p>
        <Button className="mt-5" variant="primary" onClick={() => router.push("/account#mfa")}>
          Set up 2FA
        </Button>
      </div>
    );
  if (!allowed) return null;
  const currentTab = ADMIN_TABS.find((t) => t.id === tab) ?? ADMIN_TABS[0];

  return (
    <div className="space-y-5">
      {/* Admin page header matching Brand Board 30..61 */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="m-0 text-[16px] text-[var(--grey)]">
            {currentTab.sub
              ? currentTab.sub
              : overview
              ? tab === "revenue" && loadedAt
                ? `Updated ${loadedAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` // the card shows its own month
                : tab === "users" && overview.new_users_week !== undefined
                ? `${overview.users.toLocaleString("en-IN")} people · ${overview.new_users_week} joined this week`
                : `${overview.users.toLocaleString("en-IN")} users · ${overview.active_today} active today`
              : "Revenue, users, sparks, keys and operations."}
          </p>
          <h1 className="mt-0.5 text-[32px] font-semibold leading-[1.1] tracking-[-0.03em] text-[var(--ink)] min-[1440px]:text-[36px]">
            {currentTab.label}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {tab !== "announce" && (
            <AdminRefreshButton
              onRefresh={refreshActiveTab}
              lastRefreshedAt={lastRefreshedByTab[tab] ?? loadedAt}
              label="Refresh"
              size="md"
              variant="secondary"
              ariaLabel={`Refresh ${currentTab.label}`}
            />
          )}
          <span className="sm:hidden">
            <ModeSwitch compact />
          </span>
        </div>
      </div>

      {/* Tablet & Phone horizontal chips matching 32_Admin_Revenue_Tablet / 33_Admin_Revenue_Phone */}
      <div className="-mt-1 flex gap-2 overflow-x-auto pb-1 lg:hidden" role="tablist" aria-label="Admin sections">
        {ADMIN_TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => open(t.id)}
              className={`focus-ring shrink-0 rounded-full px-3.5 py-2 text-[13.5px] font-semibold whitespace-nowrap transition ${
                active
                  ? "bg-[var(--deep)] text-white dark:bg-[var(--deep-hover)]"
                  : "bg-[var(--surface)] text-[var(--ink)] shadow-[inset_0_0_0_1.5px_var(--line)] hover:bg-[var(--mint)]"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <ErrorBox message={error} />

      {overview && overview.setup_warnings.length > 0 && (
        <details className="group rounded-[16px] border border-warning/40 bg-warning-soft px-5 py-3.5" open>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-warning">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" /> Fix before going live ({overview.setup_warnings.length})
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-warning">
            {overview.setup_warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      {tab === "revenue" && (
        <div className="space-y-[14px]">
          {/* Revenue bento (KPIs, chart, money out, packs, coins, funnel), then payments; expenses fold below */}
          <SafeSection name="Revenue"><RevenueCard /></SafeSection>
          <SafeSection name="Payments"><PaymentsCard /></SafeSection>
          <AdminAccordionGroup defaultOpen="">
            <AdminAccordionItem
              id="expenses"
              title="Business expenses"
              subtitle="Hosting, domain, ads, and manual monthly costs"
              icon={<ReceiptText />}
            >
              <SafeSection name="Expenses"><ExpensesCard /></SafeSection>
            </AdminAccordionItem>
          </AdminAccordionGroup>
        </div>
      )}

      {tab === "users" && (
        <>
          {/* Users KPI row like the design: all, active this week, paying, email not confirmed */}
          <div className="grid grid-cols-2 gap-[14px] xl:grid-cols-4">
            <Stat
              icon={<Users />}
              label="All users"
              value={overview?.users.toLocaleString("en-IN")}
              sub={overview?.new_users_week !== undefined ? `+${overview.new_users_week} this week` : overview ? `+${overview.new_users_today} today` : ""}
              badgeTone="up"
            />
            <Stat
              icon={<Activity />}
              label={overview?.active_week !== undefined ? "Active in last 7 days" : "Active today"}
              value={overview ? (overview.active_week ?? overview.active_today).toLocaleString("en-IN") : undefined}
              sub={overview && overview.users ? `${Math.round(((overview.active_week ?? overview.active_today) / overview.users) * 100)}% of all` : ""}
            />
            <Stat
              icon={<CreditCard />}
              label="Paying"
              value={overview ? (overview.paying_users ?? "—").toLocaleString("en-IN") : undefined}
              sub={overview?.paying_users !== undefined && overview.users ? `${((overview.paying_users / overview.users) * 100).toFixed(1)}%` : ""}
              badgeTone="up"
            />
            <Stat
              icon={<AlertTriangle />}
              label="Email not confirmed"
              value={overview?.unverified_users.toLocaleString("en-IN")}
              sub={overview?.unverified_users ? "Select them below to resend" : ""}
            />
          </div>
          <SignupInsightsCard />
          {overview?.ai_signups && <AiSignupsCard stats={overview.ai_signups} />}
          <SafeSection name="Users"><UsersTable /></SafeSection>
        </>
      )}

      {tab === "plans" && (
        <div className="space-y-[14px]">
        <SafeSection name="Sparks & prices"><CoinsEditor /></SafeSection>
        <AdminAccordionGroup defaultOpen="">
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
        </div>
      )}

      {tab === "ai" && (
        <div className="space-y-[14px]">
        <AiSummary />
        <SafeSection name="Claude bill"><ClaudeBillCard /></SafeSection>
        {/* each settings card full width with its fields in a row (half-width cards left a gap under the short one) */}
        <div className="space-y-[14px]">
          <SafeSection name="Settings"><PlatformSettingsCard section="sources" /></SafeSection>
          <SafeSection name="Settings"><PlatformSettingsCard section="ai" /></SafeSection>
        </div>
        <AdminAccordionGroup defaultOpen="">
          <AdminAccordionItem
            id="ai-keys"
            title="AI keys"
            subtitle="Claude and Gemini API keys"
            icon={<KeyRound />}
          >
            <SafeSection name="Keys"><PlatformKeys group="ai" /></SafeSection>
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
        </div>
      )}

      {tab === "site" && (
        <div className="space-y-[14px]">
        {/* each settings card full width with its fields in a row; secrets and login keys fold below */}
        <div className="space-y-[14px]">
          <SafeSection name="Settings"><PlatformSettingsCard section="email" /></SafeSection>
          <SafeSection name="Settings"><PlatformSettingsCard section="site" /></SafeSection>
          <SafeSection name="Brand theme"><BrandThemeCard /></SafeSection>
        </div>
        <AdminAccordionGroup defaultOpen="">
          <AdminAccordionItem
            id="email-keys"
            title="Email secrets"
            subtitle="Resend API key, Brevo API key, SMTP password, inbound secret"
            icon={<KeyRound />}
          >
            <SafeSection name="Keys"><PlatformKeys group="email" /></SafeSection>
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
        </div>
      )}

      {tab === "header" && <SafeSection name="Header Management"><AdminHeaderManager /></SafeSection>}

      {tab === "contact" && <SafeSection name="Contact & Support"><AdminContactManager /></SafeSection>}

      {tab === "pages" && <SafeSection name="Pages Management"><AdminPagesManager /></SafeSection>}

      {tab === "blog" && <SafeSection name="Blog & News"><AdminBlogManager /></SafeSection>}

      {tab === "seo" && <SafeSection name="SEO Management"><AdminSeoManager /></SafeSection>}

      {tab === "announce" && <SafeSection name="Announcement"><AnnouncementCard /></SafeSection>}

      {tab === "ops" && (
        <div className="space-y-[14px]">
        {overview && (
          <OpsSummary
            overview={overview}
            onOpen={(section) => {
              showAdminItem(section);
              requestAnimationFrame(() => document.getElementById(`admin-acc-${section}`)?.parentElement?.scrollIntoView({ behavior: "smooth", block: "start" }));
            }}
          />
        )}
        <SafeSection name="Autofill by site"><AutofillStatsCard /></SafeSection>
        <AdminAccordionGroup defaultOpen="run">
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
            id="sources"
            title="Job sources health"
            subtitle="7-day API requests, quotas, jobs found, and errors"
            icon={<Activity />}
          >
            <SafeSection name="Job sources"><SourcesCard /></SafeSection>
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
            id="reports"
            title="Fake-hiring & scam reports"
            subtitle="Jobs flagged by users for review"
            icon={<Flag />}
          >
            <SafeSection name="Reports"><ReportsCard /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="feedback"
            title="User feedback & reviews"
            subtitle="Every rating users sent; approve the ones allowed on the site"
            icon={<MessageSquareHeart />}
          >
            <SafeSection name="Feedback"><FeedbackCard /></SafeSection>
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
            id="automation"
            title="Automation schedule & concurrency"
            subtitle="Daily run hour, parallel users, and catalog sweep behavior"
            icon={<AlarmClock />}
          >
            <SafeSection name="Settings"><PlatformSettingsCard section="automation" onSaved={load} /></SafeSection>
          </AdminAccordionItem>
          <AdminAccordionItem
            id="autofix"
            title="Auto-fix errors with AI"
            subtitle="New errors become GitHub issues; an AI opens a fix PR for you to review"
            icon={<Bug />}
          >
            <SafeSection name="Settings"><PlatformSettingsCard section="autofix" /></SafeSection>
            <SafeSection name="Keys"><PlatformKeys group="autofix" /></SafeSection>
          </AdminAccordionItem>
        </AdminAccordionGroup>
        </div>
      )}

      {tab === "requests" && <SafeSection name="Job requests"><AdminJobRequests /></SafeSection>}
      {tab === "audit" && <SafeSection name="Audit log"><AuditCard /></SafeSection>}
    </div>
  );
}

function Stat({
  icon,
  label,
  value,
  sub,
  dark = false,
  badgeTone = "neutral",
  onClick,
}: {
  icon: ReactNode;
  label: string;
  value?: string | number;
  sub: string;
  dark?: boolean;
  badgeTone?: "up" | "neutral";
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`focus-ring flex min-w-0 flex-col rounded-[22px] p-4 text-left transition sm:p-5 ${
        dark
          ? "bg-[var(--deep)] text-white hover:bg-[var(--deep-hover)] dark:bg-[var(--deep-hover)] dark:hover:bg-[var(--deep-hover)]"
          : "bg-[var(--surface)] text-[var(--ink)] shadow-[0_0_0_1px_var(--line)] hover:shadow-[0_0_0_1px_var(--green)]"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className={`text-[13px] ${dark ? "text-[var(--on-deep-muted)]" : "text-[var(--grey)]"}`}>{label}</span>
        <span
          className={`hidden h-8 w-8 shrink-0 items-center justify-center rounded-[10px] [&_svg]:h-4 [&_svg]:w-4 ${
            dark ? "bg-[var(--on-deep-line)] text-[var(--on-deep-accent)]" : "bg-[var(--mint)] text-[var(--gdark)]"
          }`}
        >
          {icon}
        </span>
      </div>
      {value === undefined ? (
        <Skeleton className="mt-3 h-8 w-16" />
      ) : (
        <p className="mt-2.5 text-[28px] font-light leading-none tracking-[-0.035em] break-words tabular-nums sm:text-[34px] min-[1440px]:text-[40px]">
          {value}
        </p>
      )}
      {sub && (
        <span
          className={`mt-2.5 inline-block self-start rounded-full px-2 py-0.5 text-[12px] font-bold ${
            dark
              ? "bg-[var(--on-deep-line)] text-[var(--on-deep-accent)]"
              : badgeTone === "up"
                ? "bg-[var(--mint)] text-[var(--gdark)]"
                : "bg-[var(--surface-2)] text-[var(--muted)] dark:bg-[var(--surface-2)] dark:text-[var(--grey)]"
          }`}
        >
          {sub}
        </span>
      )}
    </button>
  );
}
