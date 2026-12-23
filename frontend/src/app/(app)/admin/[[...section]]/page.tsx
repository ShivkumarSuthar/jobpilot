"use client";

import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  CreditCard,
  FileText,
  Globe,
  KeyRound,
  Newspaper,
  PanelTop,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ModeSwitch, useUser } from "@/components/Nav";
import { AdminPageSkeleton } from "@/components/PageSkeletons";
import { SafeSection } from "@/components/SafeSection";
import { AdminAccordionGroup, AdminAccordionItem } from "@/components/admin/AdminAccordion";
import { AdminAutoEmails } from "@/components/admin/AdminAutoEmails";
import { AdminBlogManager } from "@/components/admin/AdminBlogManager";
import { CatalogCard } from "@/components/admin/AdminCatalog";
import { AnnouncementCard, AuditCard, CoinsEditor } from "@/components/admin/AdminCoins";
import { AdminContactManager } from "@/components/admin/AdminContactManager";
import { AdminExpensesPanel } from "@/components/admin/AdminExpensesPanel";
import { AdminHeaderManager } from "@/components/admin/AdminHeaderManager";
import { PhoneRolloutPanel, PlatformKeys, PlatformSettingsCard } from "@/components/admin/AdminKeysAndSettings";
import { DailyRunCard, ErrorsCard, PostedJobsCard, SourcesCard } from "@/components/admin/AdminOps";
import { AdminOverviewHome } from "@/components/admin/AdminOverviewHome";
import { AdminPagesManager } from "@/components/admin/AdminPagesManager";
import { AdminRefreshButton } from "@/components/admin/AdminRefreshButton";
import { PaymentsCard, RevenueCard } from "@/components/admin/AdminRevenue";
import { AdminSeoWorkspace } from "@/components/admin/AdminSeoWorkspace";
import { AdminUnifiedInbox, type InboxFilter } from "@/components/admin/AdminUnifiedInbox";
import { UsersTable } from "@/components/admin/AdminUsers";
import { AiSignupsCard } from "@/components/admin/AiSignupsCard";
import { AutofillStatsCard } from "@/components/admin/AutofillStats";
import { BrandThemeCard } from "@/components/admin/BrandThemeCard";
import { SignupInsightsCard } from "@/components/admin/SignupInsightsCard";
import { Button, ErrorBox, Skeleton } from "@/components/ui";
import {
  ADMIN_ITEM_EVENT,
  ADMIN_SUB_TABS,
  ADMIN_TABS,
  SETTINGS_NAV_ITEMS,
  adminHref,
  dispatchAdminRefresh,
  onAdminTabChange,
  resolveAdminLocation,
  showAdminTab,
  type AdminTab,
  type SettingsSectionId,
} from "@/lib/adminTabs";
import { api } from "@/lib/api";
import type { AdminOverview } from "@/lib/types";

const VIEW_SWITCHES: Partial<Record<AdminTab, { id: string; label: string }[]>> = {
  comms: [
    { id: "emails", label: "Auto emails" },
    { id: "announce", label: "Announcements" },
  ],
  revenue: [
    { id: "pnl", label: "P&L" },
    { id: "payments", label: "Payments" },
    { id: "expenses", label: "Expenses" },
    { id: "plans", label: "Sparks & Plans" },
  ],
  jobs: [
    { id: "posted", label: "Posted jobs" },
    { id: "catalog", label: "Company catalog" },
    { id: "sources", label: "Sources & Autofill" },
  ],
  ops: [
    { id: "run", label: "Daily run" },
    { id: "errors", label: "Errors" },
    { id: "automation", label: "Automation" },
    { id: "audit", label: "Audit log" },
  ],
};

const CMS_HUB_CARDS = [
  { id: "pages", title: "Pages", desc: "Static pages, content & SEO", icon: FileText },
  { id: "blog", title: "Blog & Guides", desc: "Posts, AI Studio & Media", icon: Newspaper },
  { id: "brand", title: "Nav & Brand", desc: "Header links & color theme", icon: PanelTop },
  { id: "contact", title: "Contact & Team", desc: "Form topics & team directory", icon: Users },
  { id: "seo", title: "SEO & Analytics", desc: "Health, setup, GA4 & PageSpeed", icon: Globe },
] as const;

export default function AdminPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>("overview");
  const [sub, setSub] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [needsMfa, setNeedsMfa] = useState(false);
  const router = useRouter();
  const me = useUser();

  useEffect(() => {
    if (!me) return;
    if (me.role !== "admin") return (setAllowed(false), router.replace("/dashboard"));
    setNeedsMfa(!!me.admin_mfa_required);
    setAllowed(!me.admin_mfa_required);
  }, [me, router]);

  const loadingOverview = useRef(false);
  const load = useCallback(async (): Promise<boolean> => {
    if (loadingOverview.current) return true;
    loadingOverview.current = true;
    try {
      const next = await api.admin.overview();
      setOverview(next);
      setLoadedAt(new Date());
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
    if (allowed) void load();
  }, [allowed, load]);

  const refreshActive = useCallback(async () => {
    await Promise.all([load(), dispatchAdminRefresh()]);
  }, [load]);

  useEffect(() => {
    const sync = () => {
      const { pathname, hash, search } = window.location;
      const loc = resolveAdminLocation(pathname, hash);
      const want = adminHref(loc.tab, loc.sub, loc.item);
      if (loc.isLegacy || (pathname !== want && !loc.item)) {
        window.history.replaceState(null, "", want + search);
        if (loc.item) window.dispatchEvent(new Event(ADMIN_ITEM_EVENT));
      }
      setTab(loc.tab);
      setSub(loc.sub ?? ADMIN_SUB_TABS[loc.tab][0] ?? null);
    };
    sync();
    return onAdminTabChange(sync);
  }, []);

  if (allowed === null) return <AdminPageSkeleton />;
  if (needsMfa) {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-2xl border border-border bg-surface p-6 text-center">
        <KeyRound className="mx-auto h-8 w-8 text-muted" aria-hidden />
        <h1 className="mt-3 text-lg font-semibold">Turn on two-factor authentication</h1>
        <p className="mt-2 text-sm text-muted">
          Admin accounts can see every user and payment settings, so the panel opens after you add an authenticator app.
        </p>
        <Button className="mt-5" variant="primary" onClick={() => router.push("/account#mfa")}>
          Set up 2FA
        </Button>
      </div>
    );
  }
  if (!allowed) return null;

  const currentTab = ADMIN_TABS.find((t) => t.id === tab) ?? ADMIN_TABS[0];
  const switches = VIEW_SWITCHES[tab];
  const activeSub = sub ?? ADMIN_SUB_TABS[tab][0] ?? null;
  const activeSetting =
    tab === "settings"
      ? SETTINGS_NAV_ITEMS.find((s) => s.id === (activeSub as SettingsSectionId)) ?? SETTINGS_NAV_ITEMS[0]
      : null;
  const activeCmsCard =
    tab === "cms" && activeSub && activeSub !== "hub"
      ? CMS_HUB_CARDS.find((c) => c.id === activeSub) ?? null
      : null;

  const headerTitle = activeSetting ? `${activeSetting.label} Settings` : activeCmsCard ? activeCmsCard.title : currentTab.label;
  const headerMeta =
    activeSetting
      ? activeSetting.sub
      : tab === "overview" && loadedAt
        ? `Updated ${loadedAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`
        : tab === "users" && overview
          ? `${overview.users.toLocaleString("en-IN")} people · ${overview.new_users_week ?? overview.new_users_today} joined ${overview.new_users_week !== undefined ? "this week" : "today"}`
          : activeCmsCard
            ? activeCmsCard.desc
            : currentTab.sub ?? "";

  const openSub = (next: string) => {
    setSub(next);
    showAdminTab(tab, next);
  };

  return (
    <div className="space-y-4">
      {/* Compact single-row header (Linear / Stripe style) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          {activeCmsCard && (
            <button
              type="button"
              onClick={() => openSub("hub")}
              className="focus-ring inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-[12.5px] font-semibold text-[var(--grey)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Website
            </button>
          )}
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.025em] text-[var(--ink)] sm:text-[24px]">
            {headerTitle}
          </h1>
          {headerMeta && <span className="truncate text-[13px] text-[var(--grey)]">{headerMeta}</span>}
        </div>

        <div className="flex items-center gap-2">
          {tab === "overview" && overview && (
            <span
              className={`hidden rounded-full px-2.5 py-1 text-[11.5px] font-bold sm:inline-flex ${
                overview.auto_run.running
                  ? "bg-[var(--accent-soft)] text-[var(--green)]"
                  : overview.auto_run.enabled
                    ? "bg-success-soft text-success"
                    : "bg-[var(--surface-2)] text-[var(--grey)]"
              }`}
            >
              Daily search: {overview.auto_run.running ? "Running" : overview.auto_run.enabled ? "Idle" : "Paused"}
            </span>
          )}
          {tab !== "settings" && !(tab === "comms" && activeSub === "announce") && (
            <AdminRefreshButton
              onRefresh={refreshActive}
              lastRefreshedAt={loadedAt}
              label="Refresh"
              size="sm"
              variant="secondary"
              ariaLabel={`Refresh ${currentTab.label}`}
            />
          )}
          <span className="sm:hidden">
            <ModeSwitch compact />
          </span>
        </div>
      </div>

      {/* Mobile horizontal switcher */}
      <div className="-mt-1 flex gap-1.5 overflow-x-auto pb-1 lg:hidden" role="tablist" aria-label="Admin navigation">
        {ADMIN_TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => showAdminTab(t.id)}
              className={`focus-ring shrink-0 rounded-full px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap ${
                active
                  ? "bg-[var(--deep)] text-white"
                  : "border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
              }`}
            >
              {t.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Clean inline view switch (only when a section has 2–4 sibling views) */}
      {switches && (
        <div className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[11px] bg-[var(--surface-2)] p-1">
          {switches.map((s) => {
            const on = activeSub === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => openSub(s.id)}
                className={`focus-ring shrink-0 rounded-[8px] px-3.5 py-1.5 text-[13px] font-semibold whitespace-nowrap transition ${
                  on
                    ? "bg-[var(--surface)] text-[var(--ink)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--grey)] hover:text-[var(--ink)]"
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Mobile settings picker */}
      {tab === "settings" && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
          {SETTINGS_NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => openSub(item.id)}
              className={`focus-ring shrink-0 rounded-full px-3 py-1.5 text-[12.5px] font-semibold whitespace-nowrap ${
                activeSub === item.id
                  ? "bg-[var(--deep)] text-white"
                  : "border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <ErrorBox message={error} />

      {/* Setup warnings only on Overview & Ops */}
      {overview && overview.setup_warnings.length > 0 && (tab === "overview" || tab === "ops") && (
        <details className="group rounded-[14px] border border-warning/35 bg-warning-soft px-4 py-2.5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[13px] font-semibold text-warning">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" /> Fix before going live ({overview.setup_warnings.length})
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <ul className="mt-2.5 list-disc space-y-1 pl-5 text-[13px] text-warning">
            {overview.setup_warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      {/* OVERVIEW */}
      {tab === "overview" && (
        <SafeSection name="Overview">
          <AdminOverviewHome overview={overview} />
        </SafeSection>
      )}

      {/* UNIFIED INBOX */}
      {tab === "inbox" && (
        <SafeSection name="Inbox">
          <AdminUnifiedInbox
            filter={((activeSub ?? "all") as InboxFilter)}
            onFilterChange={(next) => openSub(next)}
          />
        </SafeSection>
      )}

      {/* USERS */}
      {tab === "users" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <MiniStat
              icon={<Users />}
              label="All users"
              value={overview?.users.toLocaleString("en-IN")}
              sub={overview?.new_users_week !== undefined ? `+${overview.new_users_week} this week` : ""}
            />
            <MiniStat
              icon={<Activity />}
              label="Active (7d)"
              value={overview ? (overview.active_week ?? overview.active_today).toLocaleString("en-IN") : undefined}
              sub={overview && overview.users ? `${Math.round(((overview.active_week ?? overview.active_today) / overview.users) * 100)}%` : ""}
            />
            <MiniStat
              icon={<CreditCard />}
              label="Paying"
              value={overview ? (overview.paying_users ?? "—").toLocaleString("en-IN") : undefined}
              sub={overview?.paying_users !== undefined && overview.users ? `${((overview.paying_users / overview.users) * 100).toFixed(1)}%` : ""}
            />
            <MiniStat
              icon={<AlertTriangle />}
              label="Unverified email"
              value={overview?.unverified_users.toLocaleString("en-IN")}
              sub="Filter below to resend"
            />
          </div>
          <SafeSection name="Users">
            <UsersTable />
          </SafeSection>
          <AdminAccordionGroup defaultOpen="">
            <AdminAccordionItem
              id="insights"
              title="Signup insights & AI signups"
              subtitle="Channels, roles & 30-day trend"
              icon={<Sparkles />}
            >
              <div className="space-y-4">
                <SignupInsightsCard />
                {overview?.ai_signups && <AiSignupsCard stats={overview.ai_signups} />}
              </div>
            </AdminAccordionItem>
            <AdminAccordionItem
              id="phone-rollout"
              title="Phone verification rollout"
              subtitle="SMS / WhatsApp status, dev codes & rollout deadline"
              icon={<ShieldCheck />}
            >
              <SafeSection name="Phone rollout">
                <PhoneRolloutPanel />
              </SafeSection>
            </AdminAccordionItem>
          </AdminAccordionGroup>
        </div>
      )}

      {/* COMMS */}
      {tab === "comms" && activeSub === "emails" && (
        <SafeSection name="Auto emails">
          <AdminAutoEmails />
        </SafeSection>
      )}
      {tab === "comms" && activeSub === "announce" && (
        <SafeSection name="Announcements">
          <AnnouncementCard />
        </SafeSection>
      )}

      {/* REVENUE */}
      {tab === "revenue" && activeSub === "pnl" && (
        <SafeSection name="Revenue & P&L">
          <RevenueCard />
        </SafeSection>
      )}
      {tab === "revenue" && activeSub === "payments" && (
        <SafeSection name="Payments">
          <PaymentsCard />
        </SafeSection>
      )}
      {tab === "revenue" && activeSub === "expenses" && (
        <SafeSection name="Expenses">
          <AdminExpensesPanel overview={overview} />
        </SafeSection>
      )}
      {tab === "revenue" && activeSub === "plans" && (
        <SafeSection name="Sparks & Plans">
          <CoinsEditor />
        </SafeSection>
      )}

      {/* JOBS */}
      {tab === "jobs" && activeSub === "posted" && (
        <SafeSection name="Posted jobs">
          <PostedJobsCard />
        </SafeSection>
      )}
      {tab === "jobs" && activeSub === "catalog" && (
        <SafeSection name="Company catalog">
          <CatalogCard />
        </SafeSection>
      )}
      {tab === "jobs" && activeSub === "sources" && (
        <div className="space-y-4">
          <SafeSection name="Sources health">
            <SourcesCard />
          </SafeSection>
          <AdminAccordionGroup defaultOpen="">
            <AdminAccordionItem
              id="autofill"
              title="Extension autofill stats"
              subtitle="Success rates by site over the last 30 days"
              icon={<Activity />}
            >
              <SafeSection name="Autofill stats">
                <AutofillStatsCard />
              </SafeSection>
            </AdminAccordionItem>
          </AdminAccordionGroup>
        </div>
      )}

      {/* WEBSITE (CMS Hub -> clean dedicated full-page tool with ← Website back button) */}
      {tab === "cms" && activeSub === "hub" && (
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {CMS_HUB_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => openSub(card.id)}
                className="focus-ring flex flex-col items-start rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-5 text-left transition hover:border-[var(--green)]"
              >
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-[11px] bg-[var(--accent-soft)] text-[var(--gdark)]">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="mt-3 text-[15px] font-semibold text-[var(--ink)]">{card.title}</span>
                <span className="mt-1 text-[13px] text-[var(--grey)]">{card.desc}</span>
              </button>
            );
          })}
        </div>
      )}
      {tab === "cms" && activeSub === "pages" && (
        <SafeSection name="Pages">
          <AdminPagesManager />
        </SafeSection>
      )}
      {tab === "cms" && activeSub === "blog" && (
        <SafeSection name="Blog & Guides">
          <AdminBlogManager />
        </SafeSection>
      )}
      {tab === "cms" && activeSub === "brand" && (
        <div className="space-y-4">
          <SafeSection name="Header navigation">
            <AdminHeaderManager />
          </SafeSection>
          <SafeSection name="Brand theme">
            <BrandThemeCard />
          </SafeSection>
        </div>
      )}
      {tab === "cms" && activeSub === "contact" && (
        <SafeSection name="Contact & Team">
          <AdminContactManager mode="cms" />
        </SafeSection>
      )}
      {tab === "cms" && activeSub === "seo" && (
        <SafeSection name="SEO & Analytics">
          <AdminSeoWorkspace />
        </SafeSection>
      )}

      {/* OPS & LOGS */}
      {tab === "ops" && activeSub === "run" && overview && (
        <SafeSection name="Daily run">
          <DailyRunCard overview={overview} onRefresh={load} />
        </SafeSection>
      )}
      {tab === "ops" && activeSub === "errors" && (
        <SafeSection name="Errors">
          <ErrorsCard />
        </SafeSection>
      )}
      {tab === "ops" && activeSub === "automation" && (
        <SafeSection name="Automation">
          <PlatformSettingsCard section="automation" onSaved={load} />
        </SafeSection>
      )}
      {tab === "ops" && activeSub === "audit" && (
        <SafeSection name="Audit log">
          <AuditCard />
        </SafeSection>
      )}

      {/* DEDICATED FULL-WIDTH SETTINGS (Zero double sidebar!) */}
      {tab === "settings" && (
        <div className="w-full space-y-4">
          {activeSub === "general" && (
            <SafeSection name="General settings">
              <PlatformSettingsCard section="site" />
            </SafeSection>
          )}
          {activeSub === "email" && (
            <>
              <SafeSection name="Email settings">
                <PlatformSettingsCard section="email" />
              </SafeSection>
              <SafeSection name="Email secrets">
                <PlatformKeys group="email" />
              </SafeSection>
            </>
          )}
          {activeSub === "auth" && (
            <>
              <SafeSection name="Mobile OTP & SMS settings">
                <PlatformSettingsCard section="sms" />
              </SafeSection>
              <SafeSection name="Auth & SMS keys">
                <PlatformKeys group="login" />
              </SafeSection>
            </>
          )}
          {activeSub === "payments" && (
            <>
              <SafeSection name="Payment settings">
                <PlatformSettingsCard section="payments" />
              </SafeSection>
              <SafeSection name="Razorpay keys">
                <PlatformKeys group="payments" />
              </SafeSection>
            </>
          )}
          {activeSub === "ai" && (
            <>
              <SafeSection name="AI settings">
                <PlatformSettingsCard section="ai" />
              </SafeSection>
              <SafeSection name="AI keys">
                <PlatformKeys group="ai" />
              </SafeSection>
            </>
          )}
          {activeSub === "sources" && (
            <>
              <SafeSection name="Job source limits">
                <PlatformSettingsCard section="sources" />
              </SafeSection>
              <SafeSection name="Job source keys">
                <PlatformKeys group="sources" />
              </SafeSection>
            </>
          )}
          {activeSub === "autofix" && (
            <>
              <SafeSection name="Auto-fix settings">
                <PlatformSettingsCard section="autofix" />
              </SafeSection>
              <SafeSection name="Auto-fix GitHub token">
                <PlatformKeys group="autofix" />
              </SafeSection>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function MiniStat({
  icon,
  label,
  value,
  sub,
}: {
  icon: ReactNode;
  label: string;
  value?: string | number;
  sub: string;
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-[16px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-[var(--grey)]">{label}</span>
        <span className="text-[var(--grey)] [&_svg]:h-4 [&_svg]:w-4">{icon}</span>
      </div>
      {value === undefined ? (
        <Skeleton className="mt-1.5 h-7 w-14" />
      ) : (
        <p className="mt-1.5 text-[24px] font-light leading-none tracking-[-0.03em] text-[var(--ink)] tabular-nums">
          {value}
        </p>
      )}
      {sub && <span className="mt-1 text-[11.5px] font-medium text-[var(--grey)]">{sub}</span>}
    </div>
  );
}
