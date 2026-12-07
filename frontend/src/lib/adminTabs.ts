import {
  Bot,
  FileText,
  Globe,
  History,
  Inbox,
  IndianRupee,
  Megaphone,
  Newspaper,
  PanelTop,
  SearchCheck,
  Tags,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";

/* The Admin page's sections. The sidebar shows them as the admin's navigation (links to /admin#<id>), and the
   Admin page opens the one in the address. */
export type AdminTab =
  | "revenue"
  | "users"
  | "plans"
  | "ai"
  | "site"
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
  { id: "header", label: "Header", icon: PanelTop, sub: "Navigation header and branding" },
  { id: "pages", label: "Pages", icon: FileText, sub: "Manage static pages" },
  { id: "blog", label: "Blog & News", icon: Newspaper, sub: "Publish job search guides and tips" },
  { id: "seo", label: "SEO", icon: SearchCheck, sub: "Search engine optimization settings" },
  { id: "announce", label: "Announce", icon: Megaphone, sub: "Send announcements to users" },
  { id: "requests", label: "Job requests", icon: Inbox, sub: "Jobs users added, waiting for your check" },
  { id: "ops", label: "Ops & Health", icon: Wrench, sub: "Everything that runs in the background" },
  { id: "audit", label: "Audit log", icon: History, sub: "Every admin change, newest first" },
];

/** The tab named in the address (#users), or the first one. "#errors" is an old link to Ops. */
export function tabFromHash(hash: string): AdminTab {
  const h = hash.replace(/^#/, "");
  if (h === "errors") return "ops";
  return ADMIN_TABS.some((t) => t.id === h) ? (h as AdminTab) : "revenue";
}

/** Fired when the admin section changes without a page load (tab click, sidebar link on /admin). */
export const ADMIN_TAB_EVENT = "applyalter:admin-tab";

/** Open an Admin section while already on /admin: updates the address (so back/forward work) and tells the
    page and the sidebar. Next's <Link> doesn't fire "hashchange" for a hash-only change, so this does it. */
export function showAdminTab(id: AdminTab) {
  if (window.location.pathname !== "/admin" || window.location.hash !== `#${id}`) {
    window.history.pushState(window.history.state, "", `/admin#${id}`);
  }
  window.dispatchEvent(new Event(ADMIN_TAB_EVENT));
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
