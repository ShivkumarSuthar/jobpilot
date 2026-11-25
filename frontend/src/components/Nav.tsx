"use client";

import { Briefcase, KanbanSquare, LayoutDashboard, LogOut, Settings, Sparkles } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Stats, User } from "@/lib/types";

const LINKS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/jobs", label: "Jobs", icon: Briefcase },
  { href: "/tracker", label: "Tracker", icon: KanbanSquare },
  { href: "/settings", label: "Settings", icon: Settings },
];

function useIsActive() {
  const pathname = usePathname();
  return (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));
}

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="gradient-accent flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-md shadow-indigo-500/30">
        <Sparkles className="h-[18px] w-[18px]" />
      </span>
      <span className="leading-tight">
        <span className="block text-[15px] font-semibold tracking-tight">JobPilot</span>
        <span className="block text-[11px] text-muted">AI job hunting agent</span>
      </span>
    </Link>
  );
}

function SystemStatus() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [offline, setOffline] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    api
      .stats()
      .then((s) => (setStats(s), setOffline(false)))
      .catch(() => setOffline(true));
  }, [pathname]);

  const rows = offline
    ? [{ ok: false, label: "Backend offline" }]
    : stats
      ? [
          { ok: true, label: "Backend connected" },
          { ok: stats.resume_found, label: stats.resume_found ? "Resume loaded" : "No resume" },
          {
            ok: stats.ai_key_set,
            label: stats.ai_key_set
              ? `AI ready (${stats.ai_provider === "gemini" ? "Gemini" : "Claude"})`
              : `${stats.ai_provider === "gemini" ? "Gemini" : "Claude"} key missing`,
          },
          { ok: stats.adzuna_key_set, label: stats.adzuna_key_set ? "India jobs on" : "Adzuna key missing" },
        ]
      : [];

  return (
    <Link href="/settings#keys" className="block rounded-xl border border-border bg-surface-2/60 p-3 transition hover:border-accent/40">
      <p className="mb-2 text-[11px] font-semibold tracking-wide text-muted uppercase">Setup</p>
      <ul className="space-y-1.5">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-2 text-xs">
            <span className={`h-2 w-2 rounded-full ${r.ok ? "bg-emerald-500" : "bg-amber-500"}`} />
            <span className={r.ok ? "text-foreground" : "text-muted"}>{r.label}</span>
          </li>
        ))}
        {rows.length === 0 && <li className="skeleton h-3 w-24" />}
      </ul>
    </Link>
  );
}

function useUser() {
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    api.me().then(setUser).catch(() => {});
  }, []);
  return user;
}

function useLogout() {
  const router = useRouter();
  return async () => {
    try {
      await api.logout();
    } finally {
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
        <span className="block truncate text-sm font-medium">{user?.name ?? " "}</span>
        <span className="block truncate text-xs text-muted">{user?.email ?? " "}</span>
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
  return (
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 flex-col border-r border-border bg-surface px-4 py-5 lg:flex">
      <Logo />
      <nav className="mt-8 flex flex-col gap-1">
        {LINKS.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link
              key={href}
              href={href}
              className={`focus-ring group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-foreground"
              }`}
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto space-y-3">
        <SystemStatus />
        <div className="border-t border-border pt-3">
          <UserMenu />
        </div>
      </div>
    </aside>
  );
}

export function MobileNav() {
  const isActive = useIsActive();
  return (
    <>
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-border bg-surface/85 px-4 py-3 backdrop-blur lg:hidden">
        <Logo />
        <MobileLogout />
      </header>
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-border bg-surface/95 backdrop-blur lg:hidden">
        {LINKS.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={`flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium ${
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
