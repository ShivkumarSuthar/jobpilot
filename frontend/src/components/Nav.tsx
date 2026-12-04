"use client";

import {
  BookOpen,
  Briefcase,
  ArrowLeftRight,
  ChevronDown,
  Coins,
  FileText,
  Globe,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  Menu,
  Megaphone,
  Search,
  Settings,
  UserRound,
  ShieldCheck,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, COINS_EVENT } from "@/lib/api";
import { ADMIN_TABS, onAdminTabChange, showAdminTab, type AdminTab } from "@/lib/adminTabs";
import { usePendingPath } from "@/lib/navTransition";
import type { Stats, User } from "@/lib/types";
import { ThemeToggleButton } from "./ThemeControl";
import { swalConfirm } from "./Toast";

const PRIMARY_LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/jobs", label: "Jobs", icon: Briefcase },
  { href: "/tracker", label: "Tracker", icon: KanbanSquare },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/account", label: "Account", icon: UserRound },
];

const TOOL_LINKS = [
  { href: "/score", label: "Resume & Score", icon: FileText },
  { href: "/portals", label: "Job portals", icon: Globe },
  { href: "/share", label: "Get found", icon: Megaphone },
  { href: "/guide", label: "Daily guide", icon: BookOpen },
];

/** Admin mode: the admin's navigation is the Admin page's sections, plus their own Account. */
const ADMIN_LINKS = [
  ...ADMIN_TABS.map((t) => ({ href: `/admin#${t.id}`, label: t.label, icon: t.icon })),
  { href: "/account", label: "Account", icon: UserRound },
];
/** Bottom bar on phones (5 fit); the rest are in the top menu. */
const ADMIN_MOBILE = ["/admin#revenue", "/admin#users", "/admin#plans", "/admin#ops", "/account"];

/** A sidebar link to an Admin section (/admin#users): on /admin it switches the section in place (Next's <Link>
    alone wouldn't tell the page); from any other page it navigates normally. */
function onNavClick(href: string, after?: () => void) {
  return (e: React.MouseEvent) => {
    const [path, id] = href.split("#");
    if (id && path === "/admin" && window.location.pathname === "/admin" && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      showAdminTab(id as AdminTab);
    }
    after?.();
  };
}

/** An admin who hasn't switched to the user app. Users, and admins in the user app, see the normal app. */
export function useAdminMode() {
  const user = useUser();
  return !!user && user.role === "admin" && !user.act_as_user;
}

function usePrimaryLinks() {
  return useAdminMode() ? ADMIN_LINKS : PRIMARY_LINKS;
}

function useIsActive() {
  const pathname = usePathname();
  const pendingPath = usePendingPath();
  const effectivePath = pendingPath ?? pathname;
  const [hash, setHash] = useState("");
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    sync();
    return onAdminTabChange(sync);
  }, [pathname]);
  return (href: string) => {
    const [path, h] = href.split("#");
    if (h !== undefined) return effectivePath.startsWith(path) && (hash || "#revenue") === `#${h}`;
    return href === "/" ? effectivePath === "/" : effectivePath.startsWith(href);
  };
}

/** Shown on every page while an admin uses the user app, so it is never mistaken for admin mode. */
export function UserModeBanner() {
  const user = useUser();
  if (!user || user.role !== "admin" || !user.act_as_user) return null;
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-foreground px-4 py-2.5 text-sm">
      <span>
        <b>User app.</b> You&apos;re using ApplyAlter exactly like a user.
      </span>
      <div className="w-auto">
        <ModeSwitch compact />
      </div>
    </div>
  );
}

/** Admin only: switch between admin mode (Admin panel) and the user app. Coins are charged in both (admins pay
    like users, so the numbers are real). Reloads into the other mode. */
export function ModeSwitch({ compact = false }: { compact?: boolean }) {
  const user = useUser();
  const [busy, setBusy] = useState(false);
  if (!user || user.role !== "admin") return null;
  const toUser = !user.act_as_user;
  async function flip() {
    setBusy(true);
    try {
      await api.admin.actAsUser(toUser);
      resetUserCache();
      window.location.href = toUser ? "/dashboard" : "/admin";
    } catch {
      setBusy(false);
    }
  }
  return (
    <button
      type="button"
      onClick={flip}
      disabled={busy}
      title={toUser ? "Use the app exactly like a user" : "Back to the Admin panel"}
      className={`focus-ring flex items-center justify-center gap-2 rounded-xl border border-border font-medium transition hover:border-foreground/40 disabled:opacity-60 ${
        compact ? "px-2.5 py-1.5 text-xs" : "w-full px-3 py-2.5 text-sm"
      }`}
    >
      {toUser ? <ArrowLeftRight className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
      {busy ? "Switching..." : toUser ? "Open user app" : "Back to admin"}
    </button>
  );
}

/** Desktop sidebar brand: mark + wordmark on one line, nothing else. */
function SidebarBrand() {
  return (
    <Link href="/" className="focus-ring flex min-w-0 items-center gap-2 rounded-md transition hover:opacity-80" aria-label="ApplyAlter home">
      <span className="gradient-accent flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[15px] leading-none font-bold">
        A
      </span>
      <span className="truncate text-[15px] font-semibold tracking-tight">ApplyAlter</span>
    </Link>
  );
}

/** One line in the sidebar / phone menu: coin balance, linking to Account. (Setup reminders live on the dashboard.) */
function CoinsLine() {
  const [c, setC] = useState<Stats["coins"] | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    const load = () => api.stats().then((s) => setC(s.coins)).catch(() => {});
    load();
    window.addEventListener(COINS_EVENT, load); // an AI action or a purchase changed the balance
    return () => window.removeEventListener(COINS_EVENT, load);
  }, [pathname]);

  if (!c || c.admin) return null;
  const low = c.balance < (c.rates.resume ?? 3) * 3;
  return (
    <Link
      href={low ? "/account#buy" : "/account#coins"}
      className="focus-ring flex h-9 items-center gap-2 rounded-lg px-2.5 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-foreground"
    >
      <Coins className="h-4 w-4 shrink-0" />
      <span className="font-semibold text-foreground tabular-nums">{c.balance.toLocaleString("en-IN")}</span>
      coins
      {low && <span className="ml-auto text-xs font-semibold text-foreground underline">Buy</span>}
    </Link>
  );
}

// One /api/auth/me request per page load, shared by the sidebar, mobile nav and user menu.
// Cleared on login, signup and logout so a new account never sees the previous one's name or Admin link.
let mePromise: Promise<User> | null = null;

const USER_UPDATED_EVENT = "applyalter:user-updated";

export function resetUserCache() {
  mePromise = null;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(USER_UPDATED_EVENT));
}

/** The signed-in user from the shared per-page-load request (no new request when it's already loaded). */
export function cachedUser(): Promise<User> {
  return (mePromise ??= api.me());
}

/** The access gate already loaded the user: share it instead of asking again. */
export function primeUserCache(u: User) {
  mePromise = Promise.resolve(u);
}

export function useUser() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      const p = (mePromise ??= api.me());
      p.then((u) => alive && setUser(u)).catch(() => {
        if (mePromise === p) mePromise = null;
      });
    };
    load();
    window.addEventListener(USER_UPDATED_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(USER_UPDATED_EVENT, load);
    };
  }, []);
  return user;
}

function useLogout() {
  const router = useRouter();
  return async () => {
    const ok = await swalConfirm({
      title: "Log out?",
      text: "You can sign back in anytime.",
      confirmText: "Log out",
      cancelText: "Stay signed in",
      icon: "question",
    });
    if (!ok) return;
    try {
      await api.logout();
    } finally {
      mePromise = null;
      router.replace("/login");
      router.refresh();
    }
  };
}

/** Account row at the bottom of the sidebar: opens a menu (account, theme, log out) above it. */
function UserMenu() {
  const user = useUser();
  const logout = useLogout();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const initials = (user?.name || "?").split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      {open && (
        <div
          role="menu"
          className="card absolute right-0 bottom-full left-0 mb-2 p-1.5"
          style={{ boxShadow: "var(--shadow-lg)" }}
        >
          <div className="px-2.5 pt-1.5 pb-2">
            <p className="truncate text-sm font-medium">{user?.name}</p>
            <p className="truncate text-xs text-muted">{user?.email}</p>
          </div>
          <div className="border-t border-border pt-1">
            <Link
              href="/account"
              role="menuitem"
              className="flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <UserRound className="h-4 w-4" /> Account
            </Link>
            <div className="flex h-9 items-center justify-between rounded-md pr-1 pl-2.5 text-[13px] font-medium text-muted">
              Theme
              <ThemeToggleButton variant="pill" />
            </div>
          </div>
          <LegalLinks className="mt-1 border-t border-border px-2.5 pt-2 pb-1" />
          <div className="mt-1 border-t border-border pt-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => (setOpen(false), logout())}
              className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <LogOut className="h-4 w-4" /> Log out
            </button>
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`focus-ring flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left transition-colors hover:bg-surface/60 ${open ? "bg-surface/60" : ""}`}
      >
        <span className="gradient-accent flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold">
          {initials}
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[13px] font-medium">{user?.name ?? "\u00a0"}</span>
          <span className="block truncate text-[11px] text-muted">{user?.email ?? "\u00a0"}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? "" : "rotate-180"}`} />
      </button>
    </div>
  );
}

export function Sidebar() {
  const isActive = useIsActive();
  const pathname = usePathname();
  const links = usePrimaryLinks();
  const adminMode = useAdminMode();
  const onToolPage = TOOL_LINKS.some((t) => pathname.startsWith(t.href));
  const [toolsOpen, setToolsOpen] = useState(onToolPage);

  useEffect(() => {
    if (onToolPage) setToolsOpen(true);
  }, [onToolPage]);

  const item = (active: boolean) =>
    `focus-ring flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors ${
      active
        ? "bg-surface-2 font-semibold text-foreground [&>svg]:text-foreground"
        : "font-medium text-muted hover:bg-surface-2/70 hover:text-foreground"
    }`;

  return (
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col border-r border-border bg-[var(--sidebar)] lg:flex">
      {/* Header: brand row + search, pinned; only the links below scroll */}
      <div className="shrink-0 px-3 pt-3">
        <div className="flex h-11 items-center px-1.5">
          <SidebarBrand />
        </div>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event("applyalter:command"))}
          className="focus-ring mt-2 flex h-9 w-full items-center gap-2 rounded-lg border border-border bg-surface/70 pr-1.5 pl-2.5 text-[13px] text-muted transition hover:bg-surface hover:text-foreground"
        >
          <Search className="h-4 w-4 shrink-0" />
          <span className="flex-1 text-left">Search...</span>
          <kbd className="rounded border border-border bg-[var(--sidebar)] px-1.5 py-px font-sans text-[10px] font-medium">Ctrl K</kbd>
        </button>
      </div>

      {/* the links scroll on a short screen, so the account block at the bottom is never cut off */}
      <nav className="mt-4 flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3">
        <p className="mb-1 px-2.5 text-[11px] font-medium text-muted/80">{adminMode ? "Admin" : "Workspace"}</p>
        <div className="flex flex-col gap-0.5">
          {links.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} onClick={onNavClick(href)} className={item(isActive(href))}>
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </Link>
          ))}
        </div>

        {!adminMode && (
          <>
            <button
              type="button"
              onClick={() => setToolsOpen((v) => !v)}
              aria-expanded={toolsOpen}
              className="focus-ring group mt-5 mb-1 flex items-center gap-1 rounded px-2.5 text-[11px] font-medium text-muted/80 hover:text-foreground"
            >
              Tools
              <ChevronDown className={`h-3 w-3 transition-transform ${toolsOpen ? "" : "-rotate-90"}`} />
            </button>
            {toolsOpen && (
              <div className="flex flex-col gap-0.5">
                {TOOL_LINKS.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className={item(isActive(href))}>
                    <Icon className="h-4 w-4 shrink-0" />
                    {label}
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
      </nav>

      <div className="shrink-0 space-y-2 border-t border-border p-3">
        {!adminMode && <CoinsLine />}
        <ModeSwitch />
        <UserMenu />
      </div>
    </aside>
  );
}

export function MobileNav() {
  const isActive = useIsActive();
  const pathname = usePathname();
  const allLinks = usePrimaryLinks();
  const adminMode = useAdminMode();
  const links = adminMode ? allLinks.filter((l) => ADMIN_MOBILE.includes(l.href)) : allLinks;
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  // While the drawer is open: Esc closes it and the page behind doesn't scroll.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  // active: a quiet filled row (not a glaring pill); hover only where a mouse exists, so a tap never leaves a
  // second row looking selected
  const row = (active: boolean) =>
    `focus-ring flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] transition-colors ${
      active
        ? "bg-accent-soft font-semibold text-foreground"
        : "font-medium text-foreground/70 active:bg-surface-2 [@media(hover:hover)]:hover:bg-surface-2 [@media(hover:hover)]:hover:text-foreground"
    }`;

  return (
    <>
      {/* Phones: logo on the left, menu on the right. Coins are inside the menu. */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-border bg-surface/85 pr-2 pl-4 backdrop-blur lg:hidden">
        <div className="min-w-0">
          <SidebarBrand />
        </div>
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={menuOpen}
          aria-controls="mobile-drawer"
          className="focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-surface-2"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Drawer lives outside the header: the header's backdrop-blur would trap a fixed child inside it. */}
      <div className={`fixed inset-0 z-50 lg:hidden ${menuOpen ? "" : "pointer-events-none"}`} aria-hidden={!menuOpen}>
        <div
          onClick={close}
          className={`absolute inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-200 ${menuOpen ? "opacity-100" : "opacity-0"}`}
        />
        <aside
          id="mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          inert={!menuOpen}
          className={`absolute inset-y-0 right-0 flex w-[min(20rem,86vw)] flex-col border-l border-border bg-[var(--sidebar)] shadow-2xl transition-transform duration-200 ease-out ${
            menuOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
          {/* who is signed in + coins at the top (the logo is already in the top bar) */}
          <div className="shrink-0 space-y-4 border-b border-border px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4">
            <div className="flex items-center gap-3">
              <DrawerProfile />
              <button
                type="button"
                onClick={close}
                aria-label="Close menu"
                className="focus-ring -mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-muted hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {!adminMode && <DrawerCoins />}
          </div>

          <nav className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4">
            <div className="flex flex-col gap-1">
              {allLinks.map(({ href, label, icon: Icon }) => (
                <Link key={href} href={href} onClick={onNavClick(href, close)} className={row(isActive(href))}>
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  {label}
                </Link>
              ))}
            </div>
            {!adminMode && (
              <>
                <p className="mt-5 mb-2 border-t border-border px-3 pt-5 text-xs font-medium text-muted">Tools</p>
                <div className="flex flex-col gap-1">
                  {TOOL_LINKS.map(({ href, label, icon: Icon }) => (
                    <Link key={href} href={href} onClick={close} className={row(isActive(href))}>
                      <Icon className="h-[18px] w-[18px] shrink-0" />
                      {label}
                    </Link>
                  ))}
                </div>
              </>
            )}
          </nav>

          <div className="shrink-0 space-y-1 border-t border-border px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <ModeSwitch />
            <div className="flex h-11 items-center justify-between px-3 text-[15px] font-medium text-foreground/70">
              Theme
              <ThemeToggleButton variant="pill" />
            </div>
            <DrawerLogout />
          </div>
        </aside>
      </div>
      <nav
        data-mobile-tabbar
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 grid border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        style={{ gridTemplateColumns: `repeat(${links.length}, minmax(0, 1fr))` }}
      >
        {links.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            onClick={onNavClick(href)}
            aria-current={isActive(href) ? "page" : undefined}
            className={`flex min-w-0 flex-col items-center gap-1 px-1 py-2.5 text-[11px] transition-colors ${
              isActive(href) ? "font-bold text-foreground" : "font-medium text-muted/55"
            }`}
          >
            <Icon className="h-5 w-5" strokeWidth={isActive(href) ? 2.5 : 1.75} />
            {/* one line under the icon: "Coins & Payments" -> "Coins" */}
            <span className="w-full truncate text-center">{label.split(" & ")[0]}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}

/** Contact and legal pages, small, inside the account menu (the app has no footer). */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={`flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted ${className}`}>
      {[
        ["/contact", "Contact"],
        ["/terms", "Terms"],
        ["/privacy", "Privacy"],
        ["/refund-policy", "Refunds"],
      ].map(([href, label]) => (
        <Link key={href} href={href} className="hover:text-foreground hover:underline">
          {label}
        </Link>
      ))}
    </p>
  );
}

/** Top of the phone drawer: who is signed in. */
function DrawerProfile() {
  const user = useUser();
  const initials = (user?.name || "?").split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className="gradient-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold">
        {initials}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-base leading-snug font-semibold">{user?.name ?? " "}</span>
        <span className="mt-0.5 block truncate text-[13px] text-muted">{user?.email ?? " "}</span>
      </span>
    </div>
  );
}

function DrawerLogout() {
  const logout = useLogout();
  return (
    <button
      type="button"
      onClick={logout}
      className="focus-ring flex h-11 w-full items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-foreground/70 active:bg-surface-2"
    >
      <LogOut className="h-[18px] w-[18px]" /> Log out
    </button>
  );
}

/** Coins in the phone menu: a full-width row, balance on the left and Buy / Details on the right. */
function DrawerCoins() {
  const [c, setC] = useState<Stats["coins"] | null>(null);
  useEffect(() => {
    const load = () => api.stats().then((s) => setC(s.coins)).catch(() => {});
    load();
    window.addEventListener(COINS_EVENT, load);
    return () => window.removeEventListener(COINS_EVENT, load);
  }, []);
  if (!c || c.admin) return null;
  const low = c.balance < (c.rates.resume ?? 3) * 3;
  return (
    <Link
      href={low ? "/account#buy" : "/account#coins"}
      className="focus-ring flex h-12 items-center gap-3 rounded-xl bg-surface-2 px-4 text-sm"
    >
      <Coins className="h-[18px] w-[18px] shrink-0 text-muted" />
      <span className="flex-1">
        <b className="font-semibold tabular-nums">{c.balance.toLocaleString("en-IN")}</b> <span className="text-muted">coins</span>
      </span>
      <span className="font-semibold">{low ? "Buy" : "Details"}</span>
    </Link>
  );
}
