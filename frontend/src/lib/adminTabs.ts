import {
  Bot,
  FileText,
  Globe,
  History,
  Inbox,
  IndianRupee,
  Mail,
  Megaphone,
  Newspaper,
  PanelTop,
  SearchCheck,
  Tags,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";

/* The Admin page's sections. The sidebar shows them as the admin's navigation (links to /admin/<id>), and the
   Admin page opens the one in the address. */
export type AdminTab =
  | "revenue"
  | "users"
  | "plans"
  | "ai"
  | "site"
  | "contact"
  | "header"
  | "pages"
  | "blog"
  | "seo"
  | "announce"
  | "requests"
  | "ops"
  | "audit";

export const ADMIN_TABS: { id: AdminTab; label: string; icon: LucideIcon; sub?: string }[] = [
  { id: "revenue", label: "Revenue", icon: IndianRupee },
  { id: "users", label: "Users", icon: Users },
  { id: "plans", label: "Sparks & Payments", icon: Tags, sub: "Prices and spark rules. Changes apply to new purchases and actions only." },
  { id: "ai", label: "AI & Job sources", icon: Bot, sub: "Job sources and AI scoring settings" },
  { id: "site", label: "Email & site", icon: Globe, sub: "Email settings and site configuration" },
  { id: "contact", label: "Contact & team", icon: Mail, sub: "Contact details, form topics, team/founders, and enquiries inbox" },
  { id: "header", label: "Header", icon: PanelTop, sub: "Navigation header and branding" },
  { id: "pages", label: "Pages", icon: FileText, sub: "Manage static pages" },
  { id: "blog", label: "Blog & News", icon: Newspaper, sub: "Publish job search guides and tips" },
  { id: "seo", label: "SEO", icon: SearchCheck, sub: "Search engine optimization settings" },
  { id: "announce", label: "Announce", icon: Megaphone, sub: "Send announcements to users" },
  { id: "requests", label: "Job requests", icon: Inbox, sub: "Jobs users added, waiting for your check" },
  { id: "ops", label: "Ops & Health", icon: Wrench, sub: "Everything that runs in the background" },
  { id: "audit", label: "Audit log", icon: History, sub: "Every admin change, newest first" },
];

/** The address of an Admin section: every section has its own URL (/admin/users), and an open panel inside it
    too (/admin/ops/errors). */
export function adminHref(id: AdminTab, item?: string | null): string {
  return item ? `/admin/${id}/${item}` : `/admin/${id}`;
}

/** The panel named in the address (/admin/ops/errors → "errors"), or null. The old /admin/errors opens Ops → Errors. */
export function itemFromLocation(pathname: string): string | null {
  const [seg, item] = pathname.replace(/^\/admin\/?/, "").split("/");
  if (seg === "errors") return "errors";
  return item && /^[a-z0-9-]{1,40}$/.test(item) ? item : null;
}

/** Fired when the open panel inside an Admin section changes. */
export const ADMIN_ITEM_EVENT = "applyalter:admin-item";

/** Open (or with null, close) a panel in the current Admin section and put it in the address. */
export function showAdminItem(item: string | null) {
  const tab = tabFromLocation(window.location.pathname, window.location.hash);
  const href = adminHref(tab, item);
  // null, not window.history.state: given Next.js's own state, Next ignores the change and usePathname() (the
  // sidebar's active link) keeps the old address. Given anything else, it copies its state in and follows.
  if (window.location.pathname !== href) window.history.replaceState(null, "", href);
  window.dispatchEvent(new Event(ADMIN_ITEM_EVENT));
}

function toTab(name: string): AdminTab | null {
  if (name === "errors") return "ops"; // old link to Ops
  if (name === "settings") return "ai"; // old top-nav link
  return ADMIN_TABS.some((t) => t.id === name) ? (name as AdminTab) : null;
}

/** The section named in the address: /admin/users, or the old /admin#users form. Defaults to the first one. */
export function tabFromLocation(pathname: string, hash = ""): AdminTab {
  const seg = pathname.replace(/^\/admin\/?/, "").split("/")[0];
  return toTab(seg) ?? toTab(hash.replace(/^#/, "")) ?? "revenue";
}

import { withFreshFetch } from "@/lib/api";

/** The Admin header's "Refresh": cards that load their own data (Revenue, Payments...) reload on it. */
export const ADMIN_REFRESH_EVENT = "applyalter:admin-refresh";

export interface AdminRefreshDetail {
  promises: Promise<unknown>[];
}

/** Dispatch a cache-bypassing refresh across every mounted Admin card and await all card reloads. */
export async function dispatchAdminRefresh(): Promise<void> {
  const detail: AdminRefreshDetail = { promises: [] };
  withFreshFetch(() => {
    window.dispatchEvent(new CustomEvent<AdminRefreshDetail>(ADMIN_REFRESH_EVENT, { detail }));
  });
  if (detail.promises.length > 0) {
    await Promise.allSettled(detail.promises);
  }
}

/** Fired when the admin section changes without a page load (tab click, sidebar link on /admin). */
export const ADMIN_TAB_EVENT = "applyalter:admin-tab";

/** Open an Admin section while already on the Admin page: puts /admin/<id> in the address (so back/forward,
    refresh and sharing work) without reloading the page, and tells the page and the sidebar. */
export function showAdminTab(id: AdminTab) {
  if (window.location.pathname !== adminHref(id)) {
    window.history.pushState(null, "", adminHref(id)); // null: see showAdminItem (keeps the active link right)
  }
  window.dispatchEvent(new Event(ADMIN_TAB_EVENT));
}

/** True when the browser is on the Admin page (any section). */
export function onAdminPage(): boolean {
  return window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/");
}

/** Call `fn` whenever the Admin section in the address may have changed. Returns the cleanup. */
export function onAdminTabChange(fn: () => void): () => void {
  const events = ["hashchange", "popstate", ADMIN_TAB_EVENT];
  for (const e of events) window.addEventListener(e, fn);
  return () => events.forEach((e) => window.removeEventListener(e, fn));
}

export const CMS_EDIT_PAGE_EVENT = "applyalter:cms-edit-page";
let pendingEditPageId: number | null = null;

/** Jump straight to Pages Management and open the requested page editor. */
export function openCmsPageEditor(pageId: number, initialTab: "content" | "seo" | "audit" = "seo") {
  pendingEditPageId = pageId;
  showAdminTab("pages");
  window.dispatchEvent(new CustomEvent(CMS_EDIT_PAGE_EVENT, { detail: { pageId, initialTab } }));
}

export function consumePendingCmsPageId(): number | null {
  const id = pendingEditPageId;
  pendingEditPageId = null;
  return id;
}
