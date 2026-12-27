"use client";

import {
  ArrowLeftRight,
  Briefcase,
  ChevronDown,
  Coins,
  FileText,
  Globe,
  Home,
  KanbanSquare,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  SunMoon,
  UserRound,
  X,
  Zap,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BrandLockup, BrandLogoIcon } from "@/components/BrandMark";
import { useAdminBadges } from "@/lib/adminBadges";
import {
  ADMIN_GROUPS,
  ADMIN_TABS,
  adminHref,
  onAdminPage,
  tabFromLocation,
  showAdminTab,
  type AdminTab,
} from "@/lib/adminTabs";
import { usePendingPath } from "@/lib/navTransition";
import { api, COINS_EVENT, rememberMe } from "@/lib/api";
import { statsNow } from "@/lib/statsCache";
import { CHROME_STORE_URL } from "@/lib/site";
import { EXTENSION_ONLY, HOME_AFTER_LOGIN } from "@/lib/siteMode";
import type { Stats, User } from "@/lib/types";
import { keepSideCollapsed, sideCollapsed } from "@/lib/sideMenu";
import { sparks } from "@/lib/sparks";
import { DailyCoinsPill } from "./DailyCoins";
import { NotificationBell } from "./NotificationBell";
import { ThemeSwitch } from "./ThemeControl";
import { busyToast, swalConfirm, useToast } from "./Toast";

const TOP_USER_LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/jobs", label: "Jobs", icon: Briefcase },
  { href: "/tracker", label: "Tracker", icon: KanbanSquare },
  { href: "/score", label: "Resume", icon: FileText },
  { href: "/portals", label: "Job sources", icon: Globe },
  { href: "/settings", label: "Settings", icon: Settings },
];


const PRIMARY_LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/jobs", label: "Jobs", icon: Briefcase },
  { href: "/tracker", label: "Tracker", icon: KanbanSquare },
  { href: "/score", label: "Resume", icon: FileText },
  { href: "/settings", label: "Settings", icon: Settings },
];

// Get found is a tab on the Resume page and the Daily guide is gone (dashboard "Do these today"): one job, one place.
/** Only for people it is open for (User.apply_ready). */
const AUTO_APPLY_LINK = { href: "/auto-apply", label: "Auto apply", icon: Zap };
const withAutoApply = <T extends { href: string }>(links: T[], user: User | null) =>
  user?.apply_ready ? links.flatMap((l) => (l.href === "/jobs" ? [l, AUTO_APPLY_LINK as unknown as T] : [l])) : links;

const TOOL_LINKS = [{ href: "/portals", label: "Job sources", icon: Globe }];

/** Admin mode: the admin's navigation is the Admin page's sections, plus their own Account. */
const ADMIN_LINKS = [
  ...ADMIN_TABS.map((t) => ({ href: adminHref(t.id), label: t.label, icon: t.icon })),
  { href: "/account", label: "My Profile", icon: UserRound },
];

function onNavClick(href: string, after?: () => void) {
  return (e: React.MouseEvent) => {
    // Already on the Admin page: switch domain in place (no reload, no refetch of overview).
    const isAdminHref = href === "/admin" || href.startsWith("/admin/");
    if (isAdminHref && onAdminPage() && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      e.preventDefault();
      const id = href === "/admin" ? "overview" : (href.slice(7).split("/")[0] as AdminTab);
      showAdminTab(id);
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
  const user = useUser();
  return useAdminMode() ? ADMIN_LINKS : withAutoApply(PRIMARY_LINKS, user);
}

function useIsActive() {
  const pathname = usePathname();
  const pendingPath = usePendingPath();
  const effectivePath = pendingPath ?? pathname;
  return (href: string) => {
    // Admin domains: /admin matches Overview only; /admin/<domain> matches that domain (and its sub-tabs).
    if (href === "/admin" || href.startsWith("/admin/")) {
      const onAdmin = effectivePath === "/admin" || effectivePath.startsWith("/admin/");
      return onAdmin && adminHref(tabFromLocation(effectivePath)) === href;
    }
    return href === "/" ? effectivePath === "/" : effectivePath === href || effectivePath.startsWith(`${href}/`);
  };
}

/* The balance, shared by every nav (top bar, phone tab bar). Moving between pages re-asks
   only after a minute; a spend or a purchase sends COINS_EVENT, which always re-asks. Each figure shows as soon
   as its own answer comes. */
const navCounts: { coins: Stats["coins"] | null; at: number } = { coins: null, at: 0 };

function useCoins() {
  const [coins, setCoins] = useState<Stats["coins"] | null>(navCounts.coins);
  const pathname = usePathname();

  useEffect(() => {
    let alive = true;
    const load = () => {
      navCounts.at = Date.now();
      // Kept in statsCache too, so the email banner and daily gift reuse this answer.
      statsNow().then((s) => {
        navCounts.coins = s.coins;
        if (alive) setCoins(s.coins);
      }, () => {});
    };
    if (Date.now() - navCounts.at > 60_000) load();
    window.addEventListener(COINS_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(COINS_EVENT, load);
    };
  }, [pathname]);

  return { coins };
}

/** Switch back to admin mode now lives directly in the top header bar instead of pushing page content down. */
export function UserModeBanner() {
  return null;
}

/** Admin only: switch between admin mode (Admin panel) and the user app. */
export function ModeSwitch({
  compact = false,
  variant = "default",
}: {
  compact?: boolean;
  variant?: "default" | "topbar" | "menu";
}) {
  const user = useUser();
  const [busy, setBusy] = useState(false);
  if (!user || user.role !== "admin") return null;
  const toUser = !user.act_as_user;
  async function flip() {
    setBusy(true);
    try {
      await api.admin.actAsUser(toUser);
      resetUserCache();
      window.location.href = toUser ? HOME_AFTER_LOGIN : "/admin";
    } catch {
      setBusy(false);
    }
  }
  const cls =
    variant === "menu"
      ? "focus-ring flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-left text-[13.5px] font-medium text-[var(--foreground)] transition hover:bg-surface-2 disabled:opacity-60"
      : variant === "topbar"
      ? "focus-ring inline-flex h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-[11px] border-[1.5px] border-[var(--deep-hover)] bg-[var(--on-deep-line)]/70 px-3 text-[13px] font-semibold whitespace-nowrap text-[var(--mint)] transition hover:bg-[var(--on-deep-line)] disabled:opacity-60"
      : `focus-ring flex items-center justify-center gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] font-medium text-[var(--foreground)] transition hover:bg-[var(--mint)] disabled:opacity-60 ${
          compact ? "px-2.5 py-1.5 text-xs" : "w-full px-3 py-2.5 text-sm"
        }`;
  return (
    <button
      type="button"
      onClick={flip}
      disabled={busy}
      title={toUser ? "Use the app exactly like a user" : "Back to the Admin panel"}
      className={cls}
    >
      {toUser ? <ArrowLeftRight className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
      {busy ? "Switching..." : toUser ? "Open user app" : "Back to admin"}
    </button>
  );
}

// One /api/auth/me request per page load, shared across top bar, mobile nav and user menu.
let mePromise: Promise<User> | null = null;
const USER_UPDATED_EVENT = "applyalter:user-updated";

export function resetUserCache() {
  mePromise = null;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(USER_UPDATED_EVENT));
}

export function cachedUser(): Promise<User> {
  return (mePromise ??= api.me());
}

/** The user is known (a fresh /me answer, or the copy kept from the last one). With `notify`, every useUser()
 *  on the page picks it up now. */
export function primeUserCache(u: User, notify = false) {
  mePromise = Promise.resolve(u);
  rememberMe(u);
  if (typeof window !== "undefined" && notify) window.dispatchEvent(new Event(USER_UPDATED_EVENT));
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
  const toast = useToast();
  return async () => {
    const ok = await swalConfirm({
      title: "Log out?",
      text: "You can sign back in anytime.",
      confirmText: "Log out",
      cancelText: "Stay signed in",
      icon: "question",
    });
    if (!ok) return;
    const done = busyToast("Logging you out…");
    try {
      await Promise.all([api.logout(), new Promise((r) => setTimeout(r, 500))]); // long enough to be read, no flash
    } catch (e) {
      done();
      toast((e as Error).message, "error"); // still logged in: stay here instead of pretending
      return;
    }
    mePromise = null;
    router.replace("/login");
    router.refresh();
    // Keep saying it until the login page is there; then "You're logged out." takes its place.
    for (let i = 0; i < 80 && window.location.pathname !== "/login"; i++) await new Promise((r) => setTimeout(r, 100));
    toast("You're logged out.");
  };
}

/** Human name to show: falls back to the email's local part when no real name is set. */
export function displayName(name?: string | null, email?: string | null) {
  const raw = (name || "").trim();
  if (raw && !raw.includes("@")) return raw;
  const local = (raw || email || "").split("@")[0].replace(/[._-]+/g, " ").trim();
  return local ? local.replace(/\b\w/g, (c) => c.toUpperCase()) : "Your account";
}

function getInitials(name?: string | null) {
  return (name || "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

/** User profile menu: in the top bar, or at the foot of the left sidebar (`side`), where it opens upwards. */
function TopUserMenu({ coins, adminMode, side = false }: { coins: Stats["coins"] | null; adminMode: boolean; side?: boolean }) {
  const user = useUser();
  const logout = useLogout();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const name = user ? displayName(user.name, user.email) : "";
  const initials = getInitials(name);
  const itemCls =
    "focus-ring flex h-10 items-center gap-3 rounded-[10px] px-3 text-[13.5px] font-medium text-[var(--foreground)] transition hover:bg-surface-2";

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
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={side ? "Account menu" : undefined}
        className={`focus-ring flex items-center gap-2.5 rounded-xl px-1.5 py-1 text-left text-white transition hover:bg-[var(--on-deep-line)] ${side ? "max-w-full" : ""}`}
      >
        <span className="aa-av">{initials}</span>
        <span className={`min-w-0 leading-tight ${side ? "aa-side-label flex-1" : "hidden lg:block"}`}>
          <span className="block max-w-[140px] truncate text-[14px] font-bold">{user ? displayName(user.name, user.email) : "\u00a0"}</span>
          <span className="block text-[13px] text-[var(--on-deep-muted)]">
            {adminMode ? "Admin" : coins && !coins.admin ? sparks(coins.balance) : "Account"}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--on-deep-muted)] transition-transform ${side ? "aa-side-label" : "hidden lg:block"} ${open !== side ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className={`menu-pop absolute z-[100] w-[280px] ${side ? "bottom-full left-0 mb-2 origin-bottom-left" : "top-full right-0 mt-2 origin-top-right"} rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-1.5 text-[var(--foreground)]`}
          style={{ boxShadow: "var(--shadow-lg)" }}
        >
          {/* who is signed in, and the spark balance in one place */}
          <div className="rounded-[13px] bg-surface-2 p-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--deep)] text-[14px] font-bold text-white ring-1 ring-[var(--line)]">
                {initials}
              </span>
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold leading-tight">{name}</p>
                <p className="mt-0.5 truncate text-[12.5px] text-[var(--muted)]">{user?.email}</p>
              </div>
            </div>
            {coins && !coins.admin && (
              <Link
                href="/account#coins"
                role="menuitem"
                className="focus-ring mt-3 flex items-center justify-between rounded-[10px] bg-[var(--surface)] px-3 py-2 text-[13px] shadow-[0_0_0_1px_var(--line)] transition hover:shadow-[0_0_0_1px_var(--border-strong)]"
              >
                <span className="text-[var(--muted)]">Spark balance</span>
                <span className="font-semibold tabular-nums">{sparks(coins.balance)}</span>
              </Link>
            )}
          </div>

          <div className="py-1.5">
            <Link href="/account" role="menuitem" className={itemCls}>
              <UserRound className="h-4 w-4 text-[var(--muted)]" /> Account
            </Link>
            {(!EXTENSION_ONLY || adminMode) && (
              <Link href="/settings" role="menuitem" className={itemCls}>
                <Settings className="h-4 w-4 text-[var(--muted)]" /> Settings
              </Link>
            )}
            {user?.role === "admin" && <ModeSwitch variant="menu" />}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--line)] px-3 py-2.5">
            <span className="flex items-center gap-2.5 text-[13.5px] font-medium">
              <SunMoon className="h-4 w-4 text-[var(--muted)]" /> Theme
            </span>
            <ThemeSwitch />
          </div>

          <div className="border-t border-[var(--line)] pt-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => (setOpen(false), logout())}
              className="focus-ring flex h-10 w-full items-center gap-3 rounded-[10px] px-3 text-[13.5px] font-medium text-[var(--danger)] transition hover:bg-[var(--danger-soft)]"
            >
              <LogOut className="h-4 w-4" /> Log out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Top deep green navigation bar inside `.aa-frame`.
 * Renders desktop/tablet `.aa-top` (`>= 640px`) with a green underline under the active link,
 * and `.aa-ptop` on phones (`< 640px`).
 */
export function Sidebar() {
  const isActive = useIsActive();
  const adminMode = useAdminMode();
  const { coins } = useCoins();
  const topLinks = withAutoApply(TOP_USER_LINKS, useUser());

  return (
    <header className="aa-topbar hidden sm:block">
      <div className="aa-top">
        <Link
          href={adminMode ? "/admin" : HOME_AFTER_LOGIN}
          className="focus-ring flex shrink-0 items-center gap-2.5 rounded-lg transition hover:opacity-90"
          aria-label="ApplyAlter home"
        >
          <BrandLockup variant="dark" iconSize={26} textClassName="text-[18px]" />
          {adminMode && (
            <span className="rounded-[7px] bg-[var(--green)] px-2 py-[3px] text-[12px] font-bold tracking-[0.04em] text-white">
              Admin
            </span>
          )}
        </Link>

        {adminMode || EXTENSION_ONLY ? (
          // "Open user app" lives in the profile menu; in extension-only mode the web app nav is hidden.
          <span className="flex-1" />

        ) : (
          <nav aria-label="Primary navigation" className="aa-top-nav">
            {topLinks.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavClick(item.href)}
                  aria-current={active ? "page" : undefined}
                  className="focus-ring rounded px-1 py-0.5"
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}

        <div className="flex shrink-0 items-center gap-2.5">

          {(!EXTENSION_ONLY || adminMode) && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("applyalter:command"))}
              aria-label="Search (Ctrl+K)"
              title="Quick search (Ctrl+K)"
              className="aa-ib focus-ring hidden lg:inline-flex"
            >
              <Search className="h-[17px] w-[17px]" aria-hidden="true" />
            </button>
          )}
          <NotificationBell adminMode={adminMode} />
          {!adminMode && <DailyCoinsPill daily={coins?.daily} />}
          <TopUserMenu coins={coins} adminMode={adminMode} />
        </div>
      </div>
    </header>
  );
}

const ADMIN_RAIL_KEY = "aa:admin-rail-collapsed";

/** Left rail inside `.aa-inner` (visible from 900px up).
    Permanent flat rail in admin mode — never swaps out when entering Settings. */
export function AppRail() {
  const isActive = useIsActive();
  const adminMode = useAdminMode();
  const user = useUser();
  const badges = useAdminBadges(adminMode);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(ADMIN_RAIL_KEY) === "1");
    } catch {
      // ignore storage restrictions
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(ADMIN_RAIL_KEY, next ? "1" : "0");
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }

  if (adminMode) {
    const inboxTotal = badges.enquiries + badges.requests + badges.reports + badges.reviews;
    const railBadge = (id: AdminTab): { count: number; warn?: boolean } | null => {
      if (id === "inbox" && inboxTotal > 0) return { count: inboxTotal };
      if (id === "ops" && badges.errors > 0) return { count: badges.errors, warn: true };
      return null;
    };
    const profName = user ? displayName(user.name, user.email) : "My Profile";
    const profInit = getInitials(profName);

    return (
      <aside className={`aa-anav ${collapsed ? "collapsed" : ""}`} aria-label="Admin sections">
        {ADMIN_GROUPS.map((g) => (
          <div key={g.group}>
            <p className="aa-anav-group">{g.group}</p>
            {g.ids.map((id) => {
              const tabDef = ADMIN_TABS.find((t) => t.id === id);
              if (!tabDef) return null;
              const href = adminHref(tabDef.id);
              const active = isActive(href);
              const Icon = tabDef.icon;
              const badge = railBadge(id);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={onNavClick(href)}
                  title={collapsed ? tabDef.label : undefined}
                  aria-label={collapsed ? tabDef.label : undefined}
                  aria-current={active ? "page" : undefined}
                  className={`aa-ai focus-ring ${active ? "on" : ""}`}
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  {!collapsed && <span className="truncate">{tabDef.shortLabel}</span>}
                  {badge &&
                    (collapsed ? (
                      <span
                        className={`absolute top-1.5 right-1.5 h-2 w-2 rounded-full ring-2 ring-[var(--panel)] ${
                          badge.warn ? "bg-warning" : "bg-[var(--green)]"
                        }`}
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        className={`ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none tabular-nums ${
                          active
                            ? "bg-[var(--green)] text-white"
                            : badge.warn
                              ? "bg-warning-soft text-warning"
                              : "bg-[var(--accent-soft)] text-[var(--green)]"
                        }`}
                      >
                        {badge.count}
                      </span>
                    ))}
                </Link>
              );
            })}
          </div>
        ))}
        <span className="flex-1" />
        <div className="mt-2 border-t border-[var(--line)] pt-2">
          <Link
            href="/account"
            title={collapsed ? "My Profile" : undefined}
            aria-label={collapsed ? "My Profile" : undefined}
            aria-current={isActive("/account") ? "page" : undefined}
            className={`focus-ring flex items-center gap-2.5 rounded-[11px] px-2 py-2 transition ${
              isActive("/account")
                ? "bg-[var(--surface)] text-[var(--ink)] shadow-[0_1px_3px_rgba(0,0,0,0.06),0_0_0_1.5px_var(--green)]"
                : "text-[var(--anav-text)] hover:bg-[var(--anav-hover-bg)]"
            }`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--green)] text-[11px] font-bold text-white">
              {profInit}
            </span>
            {!collapsed && (
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[13px] font-bold text-[var(--ink)]">My Profile</span>
                <span className="block truncate text-[11px] text-[var(--grey)]">{user?.email || "Account & 2FA"}</span>
              </span>
            )}
          </Link>
        </div>
        <button
          type="button"
          onClick={toggleCollapsed}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          className="aa-ai aa-anav-toggle focus-ring mt-0.5"
        >
          {collapsed ? (
            <PanelLeftOpen className="h-[18px] w-[18px]" aria-hidden="true" />
          ) : (
            <>
              <PanelLeftClose className="h-[18px] w-[18px]" aria-hidden="true" />
              <span className="truncate">Collapse</span>
            </>
          )}
        </button>
      </aside>
    );
  }

  // The top bar stays the navigation where the sidebar has no links to show, and until we know who this is.
  if (EXTENSION_ONLY || !user) return null;
  return <UserSide />;
}

/** The user app's navigation from 1024px up (user, 2026-12-27, our own look, only moved): the top bar's menu on
    the left, icons only below 1280px. Smaller screens keep the top bar and the phone tab bar. */
function UserSide() {
  const isActive = useIsActive();
  const { coins } = useCoins();
  const links = withAutoApply(TOP_USER_LINKS, useUser());
  const [collapsed, setCollapsed] = useState(sideCollapsed); // drawn only in the browser, once the user is known
  const toggle = () => {
    keepSideCollapsed(!collapsed);
    setCollapsed(!collapsed);
  };
  return (
    <aside className={`aa-side ${collapsed ? "collapsed" : ""}`} aria-label="Sidebar">
      <div className="aa-side-head">
        <Link href={HOME_AFTER_LOGIN} aria-label="ApplyAlter home" className="focus-ring rounded-lg">
          <span className="aa-side-label">
            <BrandLockup variant="dark" iconSize={26} textClassName="text-[18px]" />
          </span>
          <BrandLogoIcon size={28} className="aa-side-mark" />
        </Link>
        <div className="aa-side-tools">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("applyalter:command"))}
            aria-label="Search (Ctrl+K)"
            title="Quick search (Ctrl+K)"
            className="aa-ib focus-ring"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>
          <NotificationBell adminMode={false} side />
        </div>
      </div>

      <nav aria-label="Primary navigation" className="aa-side-nav">
        {links.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            onClick={onNavClick(href)}
            title={label}
            aria-current={isActive(href) ? "page" : undefined}
            className="aa-side-link focus-ring"
          >
            <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            <span className="aa-side-label truncate">{label}</span>
          </Link>
        ))}
      </nav>

      <div className="aa-side-foot">
        <button
          type="button"
          onClick={toggle}
          title={collapsed ? "Expand menu" : "Collapse menu"}
          aria-label={collapsed ? "Expand menu" : "Collapse menu"}
          aria-expanded={!collapsed}
          className="aa-side-link aa-side-toggle focus-ring"
        >
          {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px] shrink-0" aria-hidden="true" /> : <PanelLeftClose className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />}
          <span className="aa-side-label">Collapse</span>
        </button>
        <DailyCoinsPill daily={coins?.daily} />
        <TopUserMenu coins={coins} adminMode={false} side />
      </div>
    </aside>
  );
}

export function MobileNav() {
  const isActive = useIsActive();
  const pathname = usePathname();
  const allLinks = usePrimaryLinks();
  const adminMode = useAdminMode();
  const links = adminMode
    ? allLinks.filter((l) => ["/admin", "/admin/inbox", "/admin/users", "/admin/revenue", "/account"].includes(l.href))
    : allLinks;
  const [menuOpen, setMenuOpen] = useState(false);
  const close = () => setMenuOpen(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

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

  const row = (active: boolean) =>
    `focus-ring flex h-11 items-center gap-3 rounded-xl px-3 text-[15px] transition-colors ${
      active
        ? "bg-[var(--mint)] font-semibold text-[var(--foreground)]"
        : "font-medium text-body active:bg-[var(--panel)] [@media(hover:hover)]:hover:bg-[var(--panel)] [@media(hover:hover)]:hover:text-[var(--foreground)]"
    }`;

  return (
    <>
      {/* Phone top deep green bar (< 640px) matching 17_Dashboard_Phone_390 */}
      <header className="flex items-center gap-2.5 bg-[var(--deep)] px-4 pt-3.5 pb-4 text-white sm:hidden">
        <Link href={adminMode ? "/admin" : HOME_AFTER_LOGIN} className="focus-ring flex flex-1 items-center rounded-md">
          <BrandLockup variant="dark" iconSize={24} textClassName="text-[17px]" />
        </Link>
        <NotificationBell adminMode={adminMode} small />
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={menuOpen}
          aria-controls="mobile-drawer"
          className="aa-ib focus-ring h-9 w-9"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>

      {/* Slide-out mobile drawer */}
      <div className={`fixed inset-0 z-50 sm:hidden ${menuOpen ? "" : "pointer-events-none"}`} aria-hidden={!menuOpen}>
        <div
          onClick={close}
          className={`absolute inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity duration-200 ${
            menuOpen ? "opacity-100" : "opacity-0"
          }`}
        />
        <aside
          id="mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          inert={!menuOpen}
          className={`absolute inset-0 flex w-full flex-col bg-[var(--off)] text-[var(--ink)] shadow-2xl transition-transform duration-200 ease-out ${
            menuOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
          <div className="shrink-0 space-y-4 border-b border-[var(--line)] px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-4">
            <div className="flex items-center gap-3">
              <DrawerProfile />
              <button
                type="button"
                onClick={close}
                aria-label="Close menu"
                className="focus-ring -mr-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--muted)] hover:text-[var(--foreground)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {!adminMode && <DrawerCoins />}
          </div>

          <nav className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-4">
            {adminMode || !EXTENSION_ONLY ? (
              <div className="flex flex-col gap-1">
                {allLinks.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} onClick={onNavClick(href, close)} className={row(isActive(href))}>
                    <Icon className="h-[18px] w-[18px] shrink-0" />
                    {label}
                  </Link>
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <Link href="/account" onClick={close} className={row(isActive("/account"))}>
                  <UserRound className="h-[18px] w-[18px] shrink-0" />
                  Account &amp; Sparks
                </Link>
                <a
                  href={CHROME_STORE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={close}
                  className={row(false)}
                >
                  <Globe className="h-[18px] w-[18px] shrink-0" />
                  Chrome Web Store
                </a>
              </div>
            )}
            {!adminMode && !EXTENSION_ONLY && (
              <>
                <p className="mt-5 mb-2 border-t border-[var(--line)] px-3 pt-5 text-xs font-medium text-[var(--muted)]">
                  Tools
                </p>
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

          <div className="shrink-0 space-y-1 border-t border-[var(--line)] px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <ModeSwitch />
            <div className="flex h-11 items-center justify-between px-3 text-[15px] font-medium text-body">
              Theme
              <ThemeSwitch labels />
            </div>
            <DrawerLogout />
          </div>
        </aside>
      </div>

      {/* Bottom tab bar on phones (< 640px) */}
      {(adminMode || !EXTENSION_ONLY) && (
        <nav
          data-mobile-tabbar
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-20 grid border-t border-[var(--line)] bg-[var(--surface)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:hidden"
          style={{ gridTemplateColumns: `repeat(${links.length}, minmax(0, 1fr))` }}
        >
          {links.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              onClick={onNavClick(href)}
              aria-current={isActive(href) ? "page" : undefined}
              className={`flex min-w-0 flex-col items-center gap-1 px-1 py-2.5 text-[11px] transition-colors ${
                isActive(href) ? "font-bold text-[var(--foreground)]" : "font-medium text-[var(--muted)]"
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={isActive(href) ? 2.5 : 1.75} />
              <span className="w-full truncate text-center">{label.split(" & ")[0]}</span>
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}

/** Contact and legal pages, small, inside the account menu (the app has no footer). */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={`flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--muted)] ${className}`}>
      {[
        ["/contact", "Contact"],
        ["/terms", "Terms"],
        ["/privacy", "Privacy"],
        ["/refund-policy", "Refunds"],
      ].map(([href, label]) => (
        <Link key={href} href={href} className="hover:text-[var(--foreground)] hover:underline">
          {label}
        </Link>
      ))}
    </p>
  );
}

function DrawerProfile() {
  const user = useUser();
  const initials = getInitials(user ? displayName(user.name, user.email) : "");
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className="aa-av h-11 w-11 text-sm">{initials}</span>
      <span className="min-w-0">
        <span className="block truncate text-base leading-snug font-semibold">{user ? displayName(user.name, user.email) : "\u00a0"}</span>
        <span className="mt-0.5 block truncate text-[13px] text-[var(--muted)]">{user?.email ?? "\u00a0"}</span>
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
      className="focus-ring flex h-11 w-full items-center gap-3 rounded-xl px-3 text-[15px] font-medium text-body active:bg-[var(--panel)]"
    >
      <LogOut className="h-[18px] w-[18px]" /> Log out
    </button>
  );
}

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
      className="focus-ring flex h-12 items-center gap-3 rounded-[14px] bg-[var(--mint)] px-4 text-sm text-[var(--foreground)]"
    >
      <Coins className="h-[18px] w-[18px] shrink-0" />
      <span className="flex-1">
        <b className="font-semibold tabular-nums">{c.balance.toLocaleString("en-IN")}</b>{" "}
        <span className="text-[var(--muted)]">sparks</span>
      </span>
      <span className="font-semibold">{low ? "Buy" : "Details"}</span>
    </Link>
  );
}
