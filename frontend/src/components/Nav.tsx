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
  Megaphone,
  Search,
  Settings,
  UserRound,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, COINS_EVENT } from "@/lib/api";
import { ADMIN_TABS, onAdminTabChange, showAdminTab, type AdminTab } from "@/lib/adminTabs";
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
  const [hash, setHash] = useState("");
  useEffect(() => {
    const sync = () => setHash(window.location.hash);
    sync();
    return onAdminTabChange(sync);
  }, [pathname]);
  return (href: string) => {
    const [path, h] = href.split("#");
    if (h !== undefined) return pathname.startsWith(path) && (hash || "#revenue") === `#${h}`;
    return href === "/" ? pathname === "/" : pathname.startsWith(href);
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

function Logo() {
  return (
    <Link href="/" className="focus-ring flex items-center gap-2.5 rounded-lg transition hover:opacity-85" aria-label="ApplyAlter home">
      <span className="gradient-accent flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-md shadow-neutral-500/30">
        <Sparkles className="h-[18px] w-[18px]" />
      </span>
      <span className="leading-tight">
        <span className="block text-[15px] font-semibold tracking-tight">ApplyAlter</span>
        <span className="hidden text-[11px] text-muted sm:block">AI job hunting agent</span>
      </span>
    </Link>
  );
}

function SetupPill() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [offline, setOffline] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    const load = () =>
      api
        .stats()
        .then((s) => (setStats(s), setOffline(false)))
        .catch(() => setOffline(true));
    load();
    window.addEventListener(COINS_EVENT, load); // an AI action or a purchase changed the balance
    return () => window.removeEventListener(COINS_EVENT, load);
  }, [pathname]);

  if (offline) {
    return (
      <div className="rounded-xl border border-border bg-surface-2/60 px-3 py-2 text-xs text-muted">
        Can&apos;t reach ApplyAlter. Retrying...
      </div>
    );
  }
  if (!stats) return null;

  const checks = [stats.resume_found, stats.search_reviewed]; // same two steps as the dashboard's Quick setup
  const done = checks.filter(Boolean).length;
  const setupIncomplete = done < checks.length;
  const c = stats.coins;
  const total = c ? Math.max(c.total ?? 0, c.balance) : 0;
  const used = c ? total - c.balance : 0;

  return (
    <div className="space-y-2">
      {setupIncomplete && (
        <Link
          href="/dashboard"
          className="flex items-center justify-between rounded-xl border border-border bg-surface-2/60 px-3 py-2.5 text-xs transition hover:border-foreground/40"
        >
          <span className="font-medium">Finish setup</span>
          <span className="rounded-md bg-surface px-1.5 py-0.5 font-medium tabular-nums text-muted">
            {done}/{checks.length}
          </span>
        </Link>
      )}
      {c && !c.admin && (
        <Link
          href="/account#coins"
          className="block rounded-xl border border-border bg-surface-2/50 px-3 py-2.5 text-xs transition hover:border-foreground/40"
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-medium">
              <Coins className="h-3.5 w-3.5" /> Coins
            </span>
            <span className="tabular-nums">
              <span className="text-sm font-semibold">{c.balance.toLocaleString("en-IN")}</span>
              {total > 0 && <span className="text-muted"> / {total.toLocaleString("en-IN")}</span>}
            </span>
          </div>
          {total > 0 && (
            <div
              className="mt-2 h-1 overflow-hidden rounded-full bg-surface"
              role="progressbar"
              aria-label="Coins left"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={c.balance}
            >
              <div className="h-full rounded-full bg-foreground transition-all" style={{ width: `${(c.balance / total) * 100}%` }} />
            </div>
          )}
          <div className="mt-1.5 flex items-center justify-between text-muted">
            {c.expiring_soon > 0 ? (
              <span>{c.expiring_soon} expire soon</span>
            ) : c.balance < (c.rates.resume ?? 3) * 3 ? (
              <span>Running low</span>
            ) : used > 0 ? (
              <span className="tabular-nums">{used.toLocaleString("en-IN")} used</span>
            ) : (
              <span>AI actions use coins</span>
            )}
            <span className="font-medium text-foreground">{c.balance < (c.rates.resume ?? 3) * 3 ? "Buy" : "Details"}</span>
          </div>
        </Link>
      )}
    </div>
  );
}

// One /api/auth/me request per page load, shared by the sidebar, mobile nav and user menu.
// Cleared on login, signup and logout so a new account never sees the previous one's name or Admin link.
let mePromise: Promise<User> | null = null;

export function resetUserCache() {
  mePromise = null;
}

/** The access gate already loaded the user: share it instead of asking again. */
export function primeUserCache(u: User) {
  mePromise = Promise.resolve(u);
}

function useUser() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    const p = (mePromise ??= api.me());
    let alive = true;
    p.then((u) => alive && setUser(u)).catch(() => {
      if (mePromise === p) mePromise = null;
    });
    return () => {
      alive = false;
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

function UserMenu() {
  const user = useUser();
  const logout = useLogout();
  const initials = (user?.name || "?").split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");
  return (
    <div className="flex items-center gap-3 rounded-xl px-1 py-1">
      <span className="gradient-accent flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white">
        {initials}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-sm font-medium">{user?.name ?? "\u00a0"}</span>
        <span className="block truncate text-xs text-muted">{user?.email ?? "\u00a0"}</span>
      </span>
      <button
        onClick={logout}
        title="Log out"
        aria-label="Log out"
        className="focus-ring rounded-lg p-2 text-muted transition hover:bg-surface-2 hover:text-foreground"
      >
        <LogOut className="h-4 w-4" />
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

  return (
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col border-r border-border bg-[var(--sidebar)] px-4 py-5 lg:flex">
      <div className="flex items-center justify-between gap-2">
        <Logo />
        <ThemeToggleButton variant="pill" />
      </div>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event("applyalter:command"))}
        className="focus-ring mt-5 flex w-full items-center justify-between rounded-xl border border-border bg-surface/75 px-3 py-2 text-xs text-muted transition hover:border-foreground/30 hover:text-foreground"
      >
        <span className="flex items-center gap-2">
          <Search className="h-3.5 w-3.5" /> Quick jump...
        </span>
        <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] font-medium">Ctrl K</kbd>
      </button>
      <nav className="mt-4 flex flex-col gap-1">
        {links.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavClick(href)}
              className={`focus-ring group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                active ? "bg-accent text-[var(--accent-fg)] shadow-sm" : "text-muted hover:bg-surface/60 hover:text-foreground"
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </Link>
          );
        })}

        {!adminMode && <div className="mt-3 border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setToolsOpen((v) => !v)}
            aria-expanded={toolsOpen}
            className={`focus-ring flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold tracking-wide uppercase transition-colors ${
              onToolPage ? "text-foreground" : "text-muted hover:bg-surface/60 hover:text-foreground"
            }`}
          >
            <span className="flex items-center gap-2">
              <Wrench className="h-3.5 w-3.5" />
              Tools
            </span>
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${toolsOpen ? "rotate-180" : ""}`} />
          </button>
          {toolsOpen && (
            <div className="mt-1 flex flex-col gap-0.5 pl-1">
              {TOOL_LINKS.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`focus-ring flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                      active ? "bg-accent text-[var(--accent-fg)] shadow-sm" : "text-muted hover:bg-surface/60 hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </Link>
                );
              })}
            </div>
          )}
        </div>}
      </nav>
      <div className="mt-auto space-y-3">
        {!adminMode && <SetupPill />}
        <ModeSwitch />
        <div className="border-t border-border pt-3">
          <UserMenu />
        </div>
      </div>
    </aside>
  );
}

/* Phones have no sidebar: the coin balance sits in the top bar, linking to the Account page. */
function MobileCoinChip() {
  const [c, setC] = useState<Stats["coins"] | null>(null);
  const pathname = usePathname();
  useEffect(() => {
    const load = () => api.stats().then((s) => setC(s.coins)).catch(() => {});
    load();
    window.addEventListener(COINS_EVENT, load);
    return () => window.removeEventListener(COINS_EVENT, load);
  }, [pathname]);
  if (!c || c.admin) return null;
  return (
    <Link
      href="/account#coins"
      className="focus-ring flex shrink-0 items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-medium whitespace-nowrap"
      aria-label={`${c.balance} coins`}
      title={`${c.balance} coins`}
    >
      <Coins className="h-3.5 w-3.5" aria-hidden />
      <span className="tabular-nums">{c.balance.toLocaleString("en-IN")}</span>
    </Link>
  );
}

export function MobileNav() {
  const isActive = useIsActive();
  const pathname = usePathname();
  const allLinks = usePrimaryLinks();
  const adminMode = useAdminMode();
  const links = adminMode ? allLinks.filter((l) => ADMIN_MOBILE.includes(l.href)) : allLinks;
  const menuLinks = adminMode ? allLinks.filter((l) => !ADMIN_MOBILE.includes(l.href)) : TOOL_LINKS;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  return (
    <>
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-surface/85 px-4 py-3 backdrop-blur lg:hidden">
        <Logo />
        <div className="flex items-center gap-1" ref={menuRef}>
          <MobileCoinChip />
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              className="focus-ring flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <Wrench className="h-4 w-4" />
              {adminMode ? "More" : "Tools"}
            </button>
            {menuOpen && (
              <div
                className="card absolute top-full right-0 mt-2 w-48 p-1.5"
                style={{ boxShadow: "var(--shadow-lg)" }}
              >
                {menuLinks.map(({ href, label, icon: Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    onClick={onNavClick(href, () => setMenuOpen(false))}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium ${
                      isActive(href) ? "bg-accent text-[var(--accent-fg)]" : "text-muted hover:bg-surface-2 hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </Link>
                ))}
                <div className="mt-1 border-t border-border pt-1.5">
                  <ModeSwitch compact />
                </div>
              </div>
            )}
          </div>
          <ThemeToggleButton compact />
          <MobileLogout />
        </div>
      </header>
      <nav
        className="fixed inset-x-0 bottom-0 z-20 grid border-t border-border bg-surface/95 backdrop-blur lg:hidden"
        style={{ gridTemplateColumns: `repeat(${links.length}, minmax(0, 1fr))` }}
      >
        {links.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            onClick={onNavClick(href)}
            className={`flex min-w-0 flex-col items-center gap-1 py-2.5 text-[10.5px] font-medium ${
              isActive(href) ? "text-accent" : "text-muted"
            }`}
          >
            <Icon className="h-5 w-5" />
            {label}
          </Link>
        ))}
      </nav>
    </>
  );
}

function MobileLogout() {
  const logout = useLogout();
  return (
    <button onClick={logout} aria-label="Log out" className="focus-ring rounded-lg p-2 text-muted hover:bg-surface-2">
      <LogOut className="h-5 w-5" />
    </button>
  );
}
