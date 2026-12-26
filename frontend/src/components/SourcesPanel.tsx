"use client";

import { Building2, Check, ChevronDown, ExternalLink, Globe, Lock, MapPin, SearchX, Wifi } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { effectiveCoverage, PORTAL_GROUPS } from "@/lib/portals";
import type { AppConfig, BoardInfo, SourceInfo, SourcesStatus } from "@/lib/types";
import { buttonClass, Skeleton } from "./ui";

/* "Where your jobs come from": every site ApplyAlter searches for this user (with its link, what it brings, whether
   it is running, and how many jobs it found this week), the company career pages, and the sites it can't search
   (check those yourself). Grouped in an accordion. On/off edits the settings page's config, saved with its Save. */

type Sources = AppConfig["sources"];
type BoardKey = `${Exclude<BoardInfo["id"], "zoho">}_companies`; // Zoho Recruit sites: the admin adds them, not users
type State = "on" | "off" | "no_key" | "paused";

const STATE: Record<State, { label: string; cls: string; icon?: ReactNode }> = {
  on: { label: "Searching", cls: "bg-success-soft text-success" },
  off: { label: "Off", cls: "bg-surface-2 text-muted" },
  no_key: { label: "Not on this site yet", cls: "border border-dashed border-border text-muted", icon: <Lock className="h-3 w-3" /> },
  paused: { label: "Paused: remote jobs off", cls: "border border-dashed border-border text-muted" },
};

function isOn(src: Sources, id: string): boolean {
  if (id === "adzuna") return !!src.adzuna?.enabled;
  return !!(src as unknown as Record<string, unknown>)[id];
}

function Group({
  icon,
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  icon: ReactNode;
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="focus-ring flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left hover:bg-surface-2/60"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 [&_svg]:h-4 [&_svg]:w-4">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{title}</span>
          <span className="block text-xs text-muted">{summary}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="border-t border-border px-4 py-3">{children}</div>}
    </div>
  );
}

function SiteLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold hover:underline">
      {children}
      <ExternalLink className="h-3 w-3 text-muted" />
    </a>
  );
}

function SourceRow({ s, state, on, onToggle }: { s: SourceInfo; state: State; on: boolean; onToggle: (v: boolean) => void }) {
  const st = STATE[state];
  return (
    <li className="flex items-start gap-3 py-3">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`Search ${s.name}`}
        disabled={!s.available}
        onClick={() => onToggle(!on)}
        className={`focus-ring mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition disabled:opacity-40 ${
          on ? "border-foreground bg-foreground text-background" : "border-border"
        }`}
      >
        {on && <Check className="h-3.5 w-3.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <SiteLink href={s.url}>{s.name}</SiteLink>
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${st.cls}`}>
            {st.icon}
            {st.label}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-muted">
          {s.about}
          {state === "no_key" && " The site admin hasn't switched this source on yet."}
        </p>
      </div>
      <span className="shrink-0 text-right text-xs text-muted tabular-nums">
        <b className="block text-sm text-foreground">{s.jobs_7d}</b>
        this week
      </span>
    </li>
  );
}

export function SourcesPanel({
  cfg,
  set,
  tagInput,
}: {
  cfg: AppConfig;
  set: (patch: Partial<Sources>) => void;
  tagInput: (value: string[], onChange: (v: string[]) => void, placeholder: string) => ReactNode;
}) {
  const [data, setData] = useState<SourcesStatus | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    api.sourcesStatus().then(setData).catch(() => {});
  }, []);
  const src = cfg.sources;
  const remoteOk = !!cfg.search.remote_ok;
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));

  const stateOf = (s: SourceInfo): State => {
    if (!s.available) return "no_key";
    if (!isOn(src, s.id)) return "off";
    if (s.group === "remote" && !remoteOk) return "paused";
    return "on";
  };
  const setOn = (id: string, v: boolean) =>
    id === "adzuna" ? set({ adzuna: { ...src.adzuna, enabled: v } }) : set({ [id]: v } as Partial<Sources>);

  const active = useMemo(() => {
    const by = (id: string) => data?.sources.find((s) => s.id === id);
    const running = (id: string) => !!by(id)?.available && isOn(src, id);
    return data ? { jsearch: running("jsearch"), adzuna: running("adzuna") } : null;
  }, [data, src]);
  const notFetched = useMemo(
    () =>
      PORTAL_GROUPS.flatMap((g) => g.portals)
        .filter((p) => effectiveCoverage(p, active) === "no")
        .slice(0, 40),
    [active],
  );

  if (!data) return <Skeleton className="h-64 !rounded-xl" />;
  const remote = data.sources.filter((s) => s.group === "remote");
  const city = data.sources.filter((s) => s.group === "city");
  const count = (list: SourceInfo[]) => list.filter((s) => stateOf(s) === "on").length;
  const week = (list: { jobs_7d: number }[]) => list.reduce((n, s) => n + s.jobs_7d, 0);
  const builtinOn = src.company_list !== false;
  const builtinCount = data.boards.reduce((n, b) => n + (b.total ?? b.companies.length), 0);
  const ownCount = data.boards.reduce((n, b) => n + ((src[`${b.id}_companies` as BoardKey] as string[] | undefined)?.length ?? 0), 0);

  return (
    <div className="space-y-2.5">
      <Group
        icon={<Wifi />}
        title="Remote job boards"
        summary={`${count(remote)} of ${remote.length} searching · ${week(remote)} jobs this week${remoteOk ? "" : " · paused: remote jobs are off"}`}
        open={!!open.remote}
        onToggle={() => toggle("remote")}
      >
        <ul className="divide-y divide-border">
          {remote.map((s) => (
            <SourceRow key={s.id} s={s} state={stateOf(s)} on={s.available && isOn(src, s.id)} onToggle={(v) => setOn(s.id, v)} />
          ))}
        </ul>
        {!remoteOk && (
          <p className="mt-2 text-xs text-muted">Turn on &quot;Include remote jobs&quot; above to search these boards.</p>
        )}
      </Group>

      <Group
        icon={<MapPin />}
        title="Jobs in Indian cities"
        summary={`${count(city)} of ${city.length} searching · ${week(city)} jobs this week`}
        open={!!open.city}
        onToggle={() => toggle("city")}
      >
        <ul className="divide-y divide-border">
          {city.map((s) => (
            <SourceRow key={s.id} s={s} state={stateOf(s)} on={s.available && isOn(src, s.id)} onToggle={(v) => setOn(s.id, v)} />
          ))}
        </ul>
      </Group>

      <Group
        icon={<Building2 />}
        title="Company career pages"
        summary={`${builtinOn ? builtinCount : 0} built-in${ownCount ? ` + ${ownCount} of yours` : ""} · ${week(data.boards)} jobs this week`}
        open={!!open.companies}
        onToggle={() => toggle("companies")}
      >
        <label className="flex cursor-pointer items-start gap-3 py-2">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 accent-current"
            checked={builtinOn}
            onChange={(e) => set({ company_list: e.target.checked })}
          />
          <span className="text-sm">
            <b>Search {builtinCount} companies hiring in India</b>
            <span className="block text-xs text-muted">
              Their own career pages, read once a day for everyone. Companies whose pages can&apos;t be read (Workday,
              or sites without job data) reach you through Google Jobs.
            </span>
          </span>
        </label>
        <div className="mt-2 space-y-4">
          {data.boards.map((b) => {
            const key = `${b.id}_companies` as BoardKey;
            const own = (src[key] as string[] | undefined) ?? [];
            const more = (b.total ?? b.companies.length) - b.companies.length;
            return (
              <div key={b.id}>
                <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
                  {b.name} <span className="font-normal normal-case">· {b.jobs_7d} jobs this week</span>
                </p>
                {builtinOn && b.companies.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {b.companies.map((c) => (
                      <a
                        key={c.slug}
                        href={c.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs hover:border-foreground"
                      >
                        {c.name}
                        <ExternalLink className="h-3 w-3 text-muted" />
                      </a>
                    ))}
                    {more > 0 && <span className="px-1 py-1 text-xs text-muted">and {more} more</span>}
                  </div>
                )}
                {/* Zoho Recruit sites are added by the admin only: there is no zoho_companies setting. */}
                {b.id !== "zoho" && (
                  <>
                    {tagInput(own, (v) => set({ [key]: v } as Partial<Sources>), b.id === "careers" ? "Add a careers page link" : `Add a company on ${b.name}`)}
                    <p className="mt-1 text-[11px] text-muted">From the careers page address: {b.example}</p>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </Group>

      <Group
        icon={<SearchX />}
        title="Sites ApplyAlter can't search (check these yourself)"
        summary={`${notFetched.length} sites, like Naukri, Instahyre and Cutshort · links open the site`}
        open={!!open.not}
        onToggle={() => toggle("not")}
      >
        <p className="mb-2 text-xs text-muted">
          These have no public feed ApplyAlter may use. Found a job there? Add it with <b>Add a job</b> or the Chrome
          extension to score it, tailor your resume and track it.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {notFetched.map((p) => (
            <a
              key={p.id}
              href={p.home}
              target="_blank"
              rel="noopener noreferrer"
              title={p.note}
              className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs hover:border-foreground"
            >
              {p.name}
              <ExternalLink className="h-3 w-3 text-muted" />
            </a>
          ))}
        </div>
        <Link href="/portals" className={buttonClass("secondary", "sm", "mt-3")}>
          <Globe className="h-3.5 w-3.5" /> Open the job sites checklist (with your search filled in)
        </Link>
      </Group>

      {data.other_7d > 0 && (
        <p className="px-1 text-xs text-muted">
          Plus {data.other_7d} jobs this week that you added yourself, from forwarded alerts, or posted by the admin.
        </p>
      )}
    </div>
  );
}
