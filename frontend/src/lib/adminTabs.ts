import {
  Activity,
  Bot,
  Briefcase,
  Clock,
  CreditCard,
  Globe,
  Home,
  Inbox,
  IndianRupee,
  Mail,
  Plug,
  Settings,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { withFreshFetch } from "@/lib/api";

/* Max-2-Level Admin architecture (Linear / Stripe style):
   - Permanent flat left rail (NEVER swaps on Settings).
   - Every section uses inline Level 2 tabs (no CMS Hub grid, no giant Users stack).
   - Every setting & rollout lives in Settings (7 tight tabs); Ops is pure monitoring.
   - All legacy URLs redirect cleanly via resolveAdminLocation. */
export type AdminTab =
  | "overview"
  | "inbox"
  | "users"
  | "comms"
  | "revenue"
  | "jobs"
  | "cms"
  | "ops"
  | "settings";

export type SettingsSectionId =
  | "general"
  | "email"
  | "auth"
  | "payments"
  | "ai"
  | "automation"
  | "integrations";

export const ADMIN_TABS: { id: AdminTab; label: string; shortLabel: string; icon: LucideIcon; sub?: string }[] = [
  { id: "overview", label: "Overview", shortLabel: "Overview", icon: Home },
  {
    id: "inbox",
    label: "Inbox",
    shortLabel: "Inbox",
    icon: Inbox,
    sub: "Enquiries, job requests, scam reports & reviews in one place",
  },
  {
    id: "users",
    label: "Users",
    shortLabel: "Users",
    icon: Users,
    sub: "Accounts, product activity & signup insights",
  },
  {
    id: "comms",
    label: "Comms",
    shortLabel: "Comms",
    icon: Mail,
    sub: "Automated reminders & broadcast announcements",
  },
  {
    id: "revenue",
    label: "Revenue",
    shortLabel: "Revenue",
    icon: IndianRupee,
    sub: "Profit, payments, expenses & spark pricing",
  },
  {
    id: "jobs",
    label: "Jobs",
    shortLabel: "Jobs",
    icon: Briefcase,
    sub: "Curated jobs, career boards & source health",
  },
  {
    id: "cms",
    label: "Website",
    shortLabel: "Website",
    icon: Globe,
    sub: "Pages, blog, branding, contact info & SEO",
  },
  {
    id: "ops",
    label: "Ops & Logs",
    shortLabel: "Ops & Logs",
    icon: Activity,
    sub: "Daily search run, errors & audit log",
  },
  {
    id: "settings",
    label: "Settings",
    shortLabel: "Settings",
    icon: Settings,
    sub: "Platform configuration, rollout & encrypted API keys",
  },
];

export const ADMIN_GROUPS: { group: string; ids: AdminTab[] }[] = [
  { group: "Home", ids: ["overview"] },
  { group: "Daily Work", ids: ["inbox", "users", "jobs"] },
  { group: "Growth & Revenue", ids: ["revenue", "comms", "cms"] },
  { group: "System", ids: ["ops", "settings"] },
];

export const SETTINGS_NAV_ITEMS: { id: SettingsSectionId; label: string; sub: string; icon: LucideIcon }[] = [
  { id: "general", label: "General", sub: "Site access, legal details & signup", icon: Globe },
  { id: "email", label: "Email", sub: "Resend, Brevo, SMTP senders & keys", icon: Mail },
  { id: "auth", label: "Auth & SMS", sub: "Google OAuth, SMS/WhatsApp OTP & phone rollout", icon: ShieldCheck },
  { id: "payments", label: "Payments", sub: "Razorpay checkout toggle, keys & webhook", icon: CreditCard },
  { id: "ai", label: "AI", sub: "AI provider, models, budget & API keys", icon: Bot },
  { id: "automation", label: "Automation", sub: "Daily search schedule, workers & pause rules", icon: Clock },
  { id: "integrations", label: "Integrations", sub: "Job source APIs & GitHub auto-fix workflow", icon: Plug },
];

export const ADMIN_SUB_TABS: Record<AdminTab, readonly string[]> = {
  overview: [],
  inbox: ["all", "enquiries", "jobs", "scam", "reviews"],
  users: ["accounts", "activity", "insights"],
  comms: ["emails", "templates", "announce"],
  revenue: ["pnl", "payments", "expenses", "plans"],
  jobs: ["posted", "catalog", "sources"],
  cms: ["pages", "blog", "brand", "contact", "seo"],
  ops: ["run", "errors", "audit"],
  settings: ["general", "email", "auth", "payments", "ai", "automation", "integrations"],
};

export interface AdminLocation {
  tab: AdminTab;
  sub: string | null;
  item: string | null;
  isLegacy: boolean;
}

const VALID_ITEM = /^[a-z0-9-]{1,40}$/;

function cleanSeg(value: string | undefined): string | null {
  return value && VALID_ITEM.test(value) ? value : null;
}

function resolveLegacy(seg: string, rest: string[]): AdminLocation | null {
  const next = cleanSeg(rest[0]);
  const third = cleanSeg(rest[1]);
  switch (seg) {
    case "money":
      return { tab: "revenue", sub: next && ADMIN_SUB_TABS.revenue.includes(next) ? next : "pnl", item: third, isLegacy: true };
    case "plans":
      return { tab: "revenue", sub: "plans", item: null, isLegacy: true };
    case "emails":
      return { tab: "comms", sub: "emails", item: null, isLegacy: true };
    case "announce":
      return { tab: "comms", sub: "announce", item: null, isLegacy: true };
    case "requests":
      return { tab: "inbox", sub: "jobs", item: null, isLegacy: true };
    case "reports":
      return { tab: "inbox", sub: next === "reviews" ? "reviews" : "scam", item: null, isLegacy: true };
    case "pages":
      return { tab: "cms", sub: "pages", item: next, isLegacy: true };
    case "blog":
      return { tab: "cms", sub: "blog", item: next, isLegacy: true };
    case "header":
    case "brand":
      return { tab: "cms", sub: "brand", item: next, isLegacy: true };
    case "contact":
      return { tab: "cms", sub: "contact", item: next, isLegacy: true };
    case "seo":
      return { tab: "cms", sub: "seo", item: next, isLegacy: true };
    case "errors":
      return { tab: "ops", sub: "errors", item: null, isLegacy: true };
    case "audit":
      return { tab: "ops", sub: "audit", item: null, isLegacy: true };
    case "ai":
      return { tab: "settings", sub: "ai", item: null, isLegacy: true };
    case "site":
      return { tab: "settings", sub: "email", item: null, isLegacy: true };
    case "system": {
      if (next === "settings") {
        if (third === "sources" || third === "autofix") {
          return { tab: "settings", sub: "integrations", item: null, isLegacy: true };
        }
        const s = third && ADMIN_SUB_TABS.settings.includes(third) ? third : "general";
        return { tab: "settings", sub: s, item: null, isLegacy: true };
      }
      if (next === "audit") return { tab: "ops", sub: "audit", item: null, isLegacy: true };
      if (third === "errors") return { tab: "ops", sub: "errors", item: null, isLegacy: true };
      if (third === "automation" || next === "automation") {
        return { tab: "settings", sub: "automation", item: null, isLegacy: true };
      }
      return { tab: "ops", sub: "run", item: null, isLegacy: true };
    }
    default:
      return null;
  }
}

export function resolveAdminLocation(pathname: string, hash = ""): AdminLocation {
  const parts = pathname.replace(/^\/admin\/?/, "").split("/").filter(Boolean);
  const [seg, seg2, seg3] = parts;

  if (!seg) {
    const h = hash.replace(/^#/, "");
    if (h) {
      const legacyHash = resolveLegacy(h, []);
      if (legacyHash) return legacyHash;
      if (ADMIN_TABS.some((t) => t.id === h)) {
        const tab = h as AdminTab;
        return { tab, sub: ADMIN_SUB_TABS[tab][0] ?? null, item: null, isLegacy: true };
      }
    }
    return { tab: "overview", sub: null, item: null, isLegacy: false };
  }

  // Handle legacy /admin/users/inbox, /admin/users/emails, /admin/users/announce
  if (seg === "users" && seg2 === "inbox") return { tab: "inbox", sub: "enquiries", item: null, isLegacy: true };
  if (seg === "users" && seg2 === "emails") return { tab: "comms", sub: "emails", item: null, isLegacy: true };
  if (seg === "users" && seg2 === "announce") return { tab: "comms", sub: "announce", item: null, isLegacy: true };

  // Handle legacy /admin/jobs/requests, /admin/jobs/reports
  if (seg === "jobs" && seg2 === "requests") return { tab: "inbox", sub: "jobs", item: null, isLegacy: true };
  if (seg === "jobs" && seg2 === "reports") {
    return { tab: "inbox", sub: seg3 === "reviews" ? "reviews" : "scam", item: null, isLegacy: true };
  }

  // Handle legacy /admin/cms/hub -> /admin/cms (Pages)
  if (seg === "cms" && seg2 === "hub") return { tab: "cms", sub: "pages", item: null, isLegacy: true };
  // Handle legacy /admin/ops/automation -> /admin/settings/automation
  if (seg === "ops" && seg2 === "automation") return { tab: "settings", sub: "automation", item: null, isLegacy: true };
  // Handle legacy /admin/settings/sources & /admin/settings/autofix -> /admin/settings/integrations
  if (seg === "settings" && (seg2 === "sources" || seg2 === "autofix")) {
    return { tab: "settings", sub: "integrations", item: null, isLegacy: true };
  }

  if (ADMIN_TABS.some((t) => t.id === seg)) {
    const tab = seg as AdminTab;
    const allowedSubs = ADMIN_SUB_TABS[tab];
    if (tab === "overview") {
      return { tab, sub: null, item: cleanSeg(seg2), isLegacy: false };
    }
    if (!seg2) {
      return { tab, sub: allowedSubs[0] ?? null, item: null, isLegacy: false };
    }
    if (allowedSubs.includes(seg2)) {
      return { tab, sub: seg2, item: cleanSeg(seg3), isLegacy: false };
    }
    return { tab, sub: allowedSubs[0] ?? null, item: cleanSeg(seg2), isLegacy: false };
  }

  const legacy = resolveLegacy(seg, parts.slice(1));
  if (legacy) return legacy;

  return { tab: "overview", sub: null, item: null, isLegacy: true };
}

export function adminHref(id: AdminTab, sub?: string | null, item?: string | null): string {
  if (id === "overview") return "/admin";
  const defaultSub = ADMIN_SUB_TABS[id][0] ?? null;
  const effectiveSub = sub && sub !== defaultSub ? sub : null;
  if (item) {
    return `/admin/${id}/${sub ?? defaultSub ?? ""}/${item}`.replace(/\/+/g, "/");
  }
  return effectiveSub ? `/admin/${id}/${effectiveSub}` : `/admin/${id}`;
}

export function subFromLocation(pathname: string, hash = ""): string | null {
  return resolveAdminLocation(pathname, hash).sub;
}

export function itemFromLocation(pathname: string): string | null {
  return resolveAdminLocation(pathname).item;
}

export const ADMIN_ITEM_EVENT = "applyalter:admin-item";

export function showAdminItem(item: string | null) {
  const loc = resolveAdminLocation(window.location.pathname, window.location.hash);
  const href = adminHref(loc.tab, loc.sub, item);
  if (window.location.pathname !== href) window.history.replaceState(null, "", href);
  window.dispatchEvent(new Event(ADMIN_ITEM_EVENT));
}

export function tabFromLocation(pathname: string, hash = ""): AdminTab {
  return resolveAdminLocation(pathname, hash).tab;
}

export const ADMIN_REFRESH_EVENT = "applyalter:admin-refresh";

export interface AdminRefreshDetail {
  promises: Promise<unknown>[];
}

export async function dispatchAdminRefresh(): Promise<void> {
  const detail: AdminRefreshDetail = { promises: [] };
  withFreshFetch(() => {
    window.dispatchEvent(new CustomEvent<AdminRefreshDetail>(ADMIN_REFRESH_EVENT, { detail }));
  });
  if (detail.promises.length > 0) {
    await Promise.allSettled(detail.promises);
  }
}

export const ADMIN_TAB_EVENT = "applyalter:admin-tab";

export function showAdminTab(id: AdminTab, sub?: string | null, item?: string | null) {
  const href = adminHref(id, sub, item);
  if (window.location.pathname !== href) {
    window.history.pushState(null, "", href);
  }
  window.dispatchEvent(new Event(ADMIN_TAB_EVENT));
  if (item) window.dispatchEvent(new Event(ADMIN_ITEM_EVENT));
}

export function onAdminPage(): boolean {
  return window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/");
}

export function onAdminTabChange(fn: () => void): () => void {
  const events = ["hashchange", "popstate", ADMIN_TAB_EVENT];
  for (const e of events) window.addEventListener(e, fn);
  return () => events.forEach((e) => window.removeEventListener(e, fn));
}

export const CMS_EDIT_PAGE_EVENT = "applyalter:cms-edit-page";
let pendingEditPageId: number | null = null;

export function openCmsPageEditor(pageId: number, initialTab: "content" | "seo" | "audit" = "seo") {
  pendingEditPageId = pageId;
  showAdminTab("cms", "pages");
  window.dispatchEvent(new CustomEvent(CMS_EDIT_PAGE_EVENT, { detail: { pageId, initialTab } }));
}

export function consumePendingCmsPageId(): number | null {
  const id = pendingEditPageId;
  pendingEditPageId = null;
  return id;
}
