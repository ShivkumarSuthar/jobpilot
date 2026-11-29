import { Bot, Globe, History, IndianRupee, Megaphone, Tags, Users, Wrench, type LucideIcon } from "lucide-react";

/* The Admin page's sections. The sidebar shows them as the admin's navigation (links to /admin#<id>), and the
   Admin page opens the one in the address. */
export type AdminTab = "revenue" | "users" | "plans" | "ai" | "site" | "announce" | "ops" | "audit";

export const ADMIN_TABS: { id: AdminTab; label: string; icon: LucideIcon }[] = [
  { id: "revenue", label: "Revenue", icon: IndianRupee },
  { id: "users", label: "Users", icon: Users },
  { id: "plans", label: "Coins & Payments", icon: Tags },
  { id: "ai", label: "AI & Job sources", icon: Bot },
  { id: "site", label: "Email & site", icon: Globe },
  { id: "announce", label: "Announce", icon: Megaphone },
  { id: "ops", label: "Ops & Health", icon: Wrench },
  { id: "audit", label: "Audit log", icon: History },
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
