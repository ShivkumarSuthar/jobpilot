"use client";

import {
  ArrowRight,
  Briefcase,
  FileText,
  Gauge,
  Globe,
  KanbanSquare,
  LayoutDashboard,
  Megaphone,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  Coins,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { ADMIN_TABS, adminHref, onAdminPage, showAdminTab, type AdminTab } from "@/lib/adminTabs";
import { isAppRoute, startNavTransition } from "@/lib/navTransition";
import { EXTENSION_ONLY } from "@/lib/siteMode";
import { toggleTheme } from "@/lib/theme";
import type { Job } from "@/lib/types";
import { ScoreRing } from "./ui";

const NAV_COMMANDS = [
  { id: "dash", label: "Go to Dashboard", hint: "Overview & agent run", href: "/dashboard", icon: LayoutDashboard },
  { id: "home", label: "Landing page", hint: "Public home page", href: "/", icon: Sparkles },
  { id: "jobs", label: "Go to Jobs", hint: "Browse & filter matches", href: "/jobs", icon: Briefcase },
  { id: "add", label: "Add a job manually", hint: "Paste URL or description", href: "/jobs?add=1", icon: Plus },
  { id: "tracker", label: "Go to Tracker", hint: "Kanban & list pipeline", href: "/tracker", icon: KanbanSquare },
  { id: "builder", label: "Resume Builder", hint: "Build with 3 templates & export PDF", href: "/score?tab=builder", icon: FileText },
  { id: "score", label: "Resume market score", hint: "Benchmark against real jobs", href: "/score?tab=score", icon: Gauge },
  { id: "portals", label: "Job sources & alert import", hint: "Sites we search, Naukri, LinkedIn, Indeed", href: "/portals", icon: Globe },
  { id: "share", label: "Get found (LinkedIn post)", hint: "Open-to-work post, on the Resume page", href: "/score?tab=found", icon: Megaphone },
  { id: "resume", label: "Upload or edit resume", hint: "Resume page", href: "/score", icon: FileText },
  { id: "settings", label: "Settings", hint: "Profile, job search, apply answers", href: "/settings", icon: Settings },
  { id: "account", label: "Account & sparks", hint: "Balance, buy sparks, payments, password", href: "/account", icon: Coins },
  { id: "theme", label: "Toggle color theme", hint: "Switch between Light and Dark", href: "__toggle_theme__", icon: Sun },
];

/** Admin mode: the Admin sections, the Account, and the switch's destinations (no user pages). */
const ADMIN_COMMANDS = [
  ...ADMIN_TABS.map((t) => ({ id: `admin-${t.id}`, label: `Admin: ${t.label}`, hint: "Admin panel", href: adminHref(t.id), icon: t.icon })),
  { id: "account", label: "Account", hint: "Profile, password, data", href: "/account", icon: Coins },
  { id: "theme", label: "Toggle color theme", hint: "Switch between Light and Dark", href: "__toggle_theme__", icon: Sun },
];

/**
 * Global Ctrl+K / Cmd+K quick command & job jump palette.
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [adminMode, setAdminMode] = useState(false); // an admin not in the user app: Admin sections, no jobs
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    const onOpenEvent = () => setOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("applyalter:command", onOpenEvent);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("applyalter:command", onOpenEvent);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setTimeout(() => inputRef.current?.focus(), 20);
    if (!loaded) {
      api
        .me()
        .then((u) => setAdminMode(u.role === "admin" && !u.act_as_user))
        .catch(() => {});
      api
        .jobs()
        .then((j) => {
          setJobs(j);
          setLoaded(true);
        })
        .catch(() => {});
    }
  }, [open, loaded]);

  const q = query.trim().toLowerCase();

  const matchingNav = useMemo(() => {
    const base = adminMode
      ? ADMIN_COMMANDS
      : EXTENSION_ONLY
        ? NAV_COMMANDS.filter((c) => c.id === "home" || c.id === "account" || c.id === "theme")
        : NAV_COMMANDS;
    return base.filter((c) => !q || `${c.label} ${c.hint}`.toLowerCase().includes(q));
  }, [q, adminMode]);

  const matchingJobs = useMemo(() => {
    if (adminMode || EXTENSION_ONLY) return [];
    if (!q) return jobs.slice(0, 5);
    return jobs.filter((j) => `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(q)).slice(0, 8);
  }, [jobs, q, adminMode]);

  function go(href: string) {
    setOpen(false);
    if (href === "__toggle_theme__") {
      toggleTheme();
      return;
    }
    const path = href.split(/[?#]/)[0];
    if ((path === "/admin" || path.startsWith("/admin/")) && onAdminPage()) {
      const seg = path === "/admin" ? "overview" : (path.slice(7).split("/")[0] as AdminTab);
      showAdminTab(seg);
      return;
    }
    if (isAppRoute(path)) startNavTransition(path);
    router.push(href);
  }

  if (!open) return null;

  return (
    <div
      className="modal-backdrop-in fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Quick command palette"
    >
      <div className="modal-panel-in card w-full max-w-xl overflow-hidden shadow-[var(--shadow-lg)]">
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (matchingJobs.length > 0 && q) go(`/jobs/${matchingJobs[0].id}`);
                else if (matchingNav.length > 0) go(matchingNav[0].href);
              }
            }}
            placeholder="Jump to a job, company, page, or action..."
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted"
          />
          <kbd className="rounded border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted">ESC</kbd>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-3">
          {matchingJobs.length > 0 && (
            <div>
              <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                {q ? "Matching jobs" : "Recent / top jobs"}
              </p>
              <div className="space-y-0.5">
                {matchingJobs.map((j) => (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => go(`/jobs/${j.id}`)}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-surface-2"
                  >
                    <ScoreRing score={j.score} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{j.title}</p>
                      <p className="truncate text-xs text-muted">
                        {j.company}
                        {j.location ? ` · ${j.location}` : ""}
                      </p>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchingNav.length > 0 && (
            <div>
              <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Actions &amp; Pages</p>
              <div className="space-y-0.5">
                {matchingNav.map(({ id, label, hint, href, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => go(href)}
                    className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-surface-2"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 text-sm font-medium">{label}</span>
                    <span className="hidden text-xs text-muted sm:inline">{hint}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchingJobs.length === 0 && matchingNav.length === 0 && (
            <p className="py-8 text-center text-sm text-muted">No matching jobs or pages.</p>
          )}
        </div>
      </div>
    </div>
  );
}
