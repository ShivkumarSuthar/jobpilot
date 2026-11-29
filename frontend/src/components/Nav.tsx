"use client";

import {
  BookOpen,
  Briefcase,
  ChevronDown,
  Gauge,
  Globe,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Stats, User } from "@/lib/types";
import { ThemeToggleButton } from "./ThemeControl";

const PRIMARY_LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/jobs", label: "Jobs", icon: Briefcase },
  { href: "/tracker", label: "Tracker", icon: KanbanSquare },
  { href: "/settings", label: "Settings", icon: Settings },
];

const TOOL_LINKS = [
  { href: "/score", label: "Resume score", icon: Gauge },
  { href: "/portals", label: "Job portals", icon: Globe },
  { href: "/share", label: "Get found", icon: Megaphone },
  { href: "/guide", label: "Daily guide", icon: BookOpen },
];

const ADMIN_LINK = { href: "/admin", label: "Admin", icon: ShieldCheck };

function usePrimaryLinks() {
  const user = useUser();
  return user?.role === "admin" ? [...PRIMARY_LINKS, ADMIN_LINK] : PRIMARY_LINKS;
}

function useIsActive() {
  const pathname = usePathname();
  return (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
}

function Logo() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2.5">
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
    api
      .stats()
      .then((s) => (setStats(s), setOffline(false)))
      .catch(() => setOffline(true));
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
  const lim = stats.limits;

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
      {lim && !lim.admin && (
        <Link
          href="/settings#billing"
          className="block rounded-xl border border-border bg-surface-2/50 px-3 py-2.5 text-xs transition hover:border-foreground/40"
        >
          <div className="flex items-center justify-between">
            <span className="font-medium">{lim.plan.name} plan</span>
            <span className="tabular-nums text-muted">
              {lim.pass ? `${lim.pass.days_left}d left` : "Upgrade"}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-muted">
            <span>AI scores today</span>
            <span className="tabular-nums">
              {Math.max(0, lim.score.per_day + lim.score.extra_left - Math.min(lim.score.used_today, lim.score.per_day))} left
            </span>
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
      <ThemeToggleButton />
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
  const onToolPage = TOOL_LINKS.some((t) => pathname.startsWith(t.href));
  const [toolsOpen, setToolsOpen] = useState(onToolPage);

  useEffect(() => {
    if (onToolPage) setToolsOpen(true);
  }, [onToolPage]);

  return (
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col border-r border-border bg-[var(--sidebar)] px-4 py-5 lg:flex">
      <Logo />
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
              className={`focus-ring group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                active ? "bg-accent text-[var(--accent-fg)] shadow-sm" : "text-muted hover:bg-surface/60 hover:text-foreground"
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </Link>
          );
        })}

        <div className="mt-3 border-t border-border pt-3">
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
        </div>
      </nav>
      <div className="mt-auto space-y-3">
        <SetupPill />
        <div className="border-t border-border pt-3">
          <UserMenu />
        </div>
      </div>
    </aside>
  );
}

const SHORT_PLAN: Record<string, string> = { free: "Free", base: "Base", max: "Max", sprint: "Sprint", month: "Max 30d" };

/* Phones have no sidebar: the plan and today's AI scores sit in the top bar, linking to the plan page. */
function MobilePlanChip() {
  const [lim, setLim] = useState<Stats["limits"] | null>(null);
  const pathname = usePathname();
  useEffect(() => {
    api.stats().then((s) => setLim(s.limits)).catch(() => {});
  }, [pathname]);
  if (!lim || lim.admin) return null;
  const left = Math.max(0, lim.score.per_day + lim.score.extra_left - Math.min(lim.score.used_today, lim.score.per_day));
  return (
    <Link
      href="/settings#billing"
      className="focus-ring flex shrink-0 items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-medium whitespace-nowrap"
      aria-label={`${lim.plan.name} plan, ${left} AI scores left today`}
      title={`${lim.plan.name} plan · ${left} AI scores left today`}
    >
      <span>{SHORT_PLAN[lim.plan.code] ?? lim.plan.name}</span>
      <span className="text-muted tabular-nums">· {left}</span>
      <Sparkles className="h-3 w-3 text-muted" aria-hidden />
      {lim.plan.code === "free" && <span className="rounded bg-foreground px-1 text-[10px] font-semibold text-background">Upgrade</span>}
    </Link>
  );
}

export function MobileNav() {
  const isActive = useIsActive();
  const pathname = usePathname();
  const links = usePrimaryLinks();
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
          <MobilePlanChip />
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              className="focus-ring flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted hover:bg-surface-2 hover:text-foreground"
            >
              <Wrench className="h-4 w-4" />
              Tools
            </button>
            {menuOpen && (
              <div
                className="card absolute top-full right-0 mt-2 w-48 p-1.5"
                style={{ boxShadow: "var(--shadow-lg)" }}
              >
                {TOOL_LINKS.map(({ href, label, icon: Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium ${
                      isActive(href) ? "bg-accent text-[var(--accent-fg)]" : "text-muted hover:bg-surface-2 hover:text-foreground"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {label}
                  </Link>
                ))}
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
