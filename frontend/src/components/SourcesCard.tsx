"use client";

import { Check, ChevronDown, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertImport } from "@/components/AlertImport";
import { AlertSites } from "@/components/AlertSites";
import { TagInput } from "@/components/TagInput";
import { useToast } from "@/components/Toast";
import { Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { useKept } from "@/lib/kept";
import type { AlertSettings, AppConfig, BoardInfo, SourceInfo, SourcesStatus } from "@/lib/types";

/* What we search for the user, as one band: company career pages, remote boards, Indian cities, and the alert emails.
   Each part's switch stands beside its name; a press on the name opens its sites under the band, one part at a time.
   Every change is saved at once, on top of a fresh copy, so one made elsewhere meanwhile isn't undone. */

type Sources = AppConfig["sources"];
type BoardKey = `${Exclude<BoardInfo["id"], "zoho">}_companies`; // Zoho Recruit sites: the admin adds them, not users
type Part = "companies" | "remote" | "city" | "alerts";

const isOn = (src: Sources, id: string) =>
  id === "adzuna" ? !!src.adzuna?.enabled : !!(src as unknown as Record<string, unknown>)[id];
const jobs = (n: number) => `${n} ${n === 1 ? "job" : "jobs"} this week`;

function Switch({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`focus-ring relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-40 ${on ? "bg-success" : "bg-border-strong"}`}
    >
      <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-surface transition-transform ${on ? "translate-x-5" : ""}`} />
    </button>
  );
}

function SourceRow({ s, on, onToggle }: { s: SourceInfo; on: boolean; onToggle: (v: boolean) => void }) {
  return (
    <li className="flex items-center gap-4 py-3">
      <div className="min-w-0 flex-1">
        <a href={s.url} target="_blank" rel="noopener noreferrer" className="focus-ring inline-flex items-center gap-1 rounded text-[14px] font-semibold hover:underline">
          {s.name}
          <ExternalLink className="h-3 w-3 text-muted" aria-hidden="true" />
        </a>
        <p className="text-[13px] text-muted">{s.available ? s.about : "Not on ApplyAlter yet"}</p>
      </div>
      {s.available && <span className="shrink-0 text-[13px] text-muted tabular-nums max-sm:hidden">{on ? jobs(s.jobs_7d) : "Off"}</span>}
      {s.available && <Switch on={on} label={`Search ${s.name}`} onChange={onToggle} />}
    </li>
  );
}

export function SourcesCard() {
  const toast = useToast();
  const [cfg, setCfg] = useKept<AppConfig | null>("sources:cfg", null);
  const [data, setData] = useKept<SourcesStatus | null>("sources:data", null);
  const [alerts, setAlerts] = useKept<AlertSettings | null>("sources:alerts", null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Part | null>(null);
  const before = useRef<Partial<Record<SourceInfo["group"], string[]>>>({});
  const saving = useRef<Promise<void>>(Promise.resolve());

  const load = () => {
    setFailed(false);
    Promise.all([api.config(), api.sourcesStatus()]).then(
      ([c, d]) => {
        setCfg(c);
        setData(d);
      },
      () => setFailed(true),
    );
  };
  useEffect(() => {
    load();
    api.alertSettings().then(setAlerts, () => {});
  }, []);
  useEffect(() => {
    const sync = () => {
      if (window.location.hash !== "#alerts") return;
      setOpen("alerts");
      document.getElementById("alerts")?.scrollIntoView({ block: "center" });
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function set(patch: Partial<Sources>) {
    setCfg((c) => (c ? { ...c, sources: { ...c.sources, ...patch } } : c));
    // one after the other: two quick presses must not overwrite each other
    saving.current = saving.current.then(async () => {
      try {
        const fresh = await api.config();
        await api.saveConfig({ ...fresh, sources: { ...fresh.sources, ...patch } });
      } catch (e) {
        toast(e instanceof Error ? e.message : "That wasn't saved. Try again.", "error");
        api.config().then(setCfg, () => {}); // show what is really saved
      }
    });
  }

  if (failed)
    return (
      <div className="card flex items-center justify-between gap-4 p-5 text-[14px]">
        <span>We couldn&apos;t load the sites we search for you.</span>
        <button type="button" onClick={load} className="focus-ring rounded font-semibold hover:underline">
          Try again
        </button>
      </div>
    );

  const src = cfg?.sources;
  const ready = !!(cfg && data && src);
  const list = (group: SourceInfo["group"]) => (data?.sources ?? []).filter((s) => s.group === group);
  const usable = (group: SourceInfo["group"]) => list(group).filter((s) => s.available);
  const running = (group: SourceInfo["group"]) => (src ? usable(group).filter((s) => isOn(src, s.id)) : []);
  const week = (l: { jobs_7d: number }[]) => l.reduce((n, s) => n + s.jobs_7d, 0);
  const one = (id: string, v: boolean): Partial<Sources> =>
    id === "adzuna" ? { adzuna: { ...src!.adzuna, enabled: v } } : ({ [id]: v } as Partial<Sources>);
  // off and on again brings back the same sites, not also the ones the user had switched off
  const all = (group: SourceInfo["group"], v: boolean) => {
    if (!v) before.current[group] = running(group).map((s) => s.id);
    const ids = before.current[group];
    set(Object.assign({}, ...usable(group).filter((s) => !v || !ids?.length || ids.includes(s.id)).map((s) => one(s.id, v))));
  };

  const builtinOn = src?.company_list !== false;
  const builtin = (data?.boards ?? []).reduce((n, b) => n + (b.total ?? b.companies.length), 0);
  const own = (data?.boards ?? []).reduce((n, b) => n + ((src?.[`${b.id}_companies` as BoardKey] as string[] | undefined)?.length ?? 0), 0);
  const remoteOk = !!cfg?.search.remote_ok;
  const mailWorks = alerts?.gmail.state === "working";

  const sites = (group: SourceInfo["group"]) => {
    const on = running(group).length;
    return on ? `${on} of ${list(group).length} sites · ${jobs(week(list(group)))}` : usable(group).length ? "Off" : "Not on ApplyAlter yet";
  };
  // no site with a key here yet: a part the user can do nothing with isn't shown
  const cities = !ready || usable("city").length > 0;
  const parts: { id: Part; name: string; line: string; end?: ReactNode }[] = [
    {
      id: "companies",
      name: "Company career pages",
      line: builtinOn || own ? `${(builtinOn ? builtin : 0) + own} companies · ${jobs(week(data?.boards ?? []))}` : "Off",
      end: <Switch on={builtinOn} label="Search company career pages" onChange={(v) => set({ company_list: v })} />,
    },
    {
      id: "remote",
      name: "Remote job boards",
      line: remoteOk ? sites("remote") : "Remote jobs are off in your search",
      end: remoteOk && usable("remote").length > 0 && (
        <Switch on={running("remote").length > 0} label="Search remote job boards" onChange={(v) => all("remote", v)} />
      ),
    },
    ...(cities ? [{
      id: "city" as const,
      name: "Jobs in Indian cities",
      line: sites("city"),
      end: usable("city").length > 0 && (
        <Switch on={running("city").length > 0} label="Search jobs in Indian cities" onChange={(v) => all("city", v)} />
      ),
    }] : []),
    {
      id: "alerts",
      name: "Alerts from your email",
      line: mailWorks ? "Coming in by themselves" : "LinkedIn, Naukri, Indeed",
      end: mailWorks && <Check className="h-4 w-4 shrink-0 text-success" aria-label="Working" />,
    },
  ];

  return (
    <section aria-label="What we search for you" className="card overflow-clip">
      <div className={`grid ${cities ? "sm:grid-cols-2 xl:grid-cols-4" : "lg:grid-cols-3"}`}>
        {parts.map((p, i) => (
          <div
            key={p.id}
            id={p.id === "alerts" ? "alerts" : undefined}
            className={`flex min-w-0 items-center gap-3 border-border py-4 pr-5 pl-3 ${
              !i
                ? ""
                : !cities
                  ? "max-lg:border-t lg:border-l"
                  : `max-sm:border-t ${i > 1 ? "sm:max-xl:border-t" : ""} ${i % 2 ? "sm:border-l" : "xl:border-l"}`
            }`}
          >
            <button
              type="button"
              onClick={() => setOpen((o) => (o === p.id ? null : p.id))}
              aria-expanded={open === p.id}
              className="focus-ring group min-w-0 flex-1 rounded-[8px] px-2 py-1 text-left"
            >
              <span className="flex items-center gap-1 text-[14px] font-semibold">
                <span className="truncate group-hover:underline">{p.name}</span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-muted transition-transform ${open === p.id ? "rotate-180" : ""}`} aria-hidden="true" />
              </span>
              {ready ? <span className="mt-0.5 block truncate text-[13px] text-muted">{p.line}</span> : <Skeleton className="mt-1.5 h-3.5 w-32" />}
            </button>
            {ready && p.end}
          </div>
        ))}
      </div>

      {open && ready && (
        <div className="border-t border-border px-5 py-4">
          {(open === "remote" || open === "city") && (
            <>
              {open === "remote" && !remoteOk && (
                <p className="text-[13px] text-muted">
                  These are searched once remote jobs are on in your{" "}
                  <Link href="/settings/search" className="font-semibold text-foreground underline">
                    job search settings
                  </Link>
                  .
                </p>
              )}
              <ul className="grid gap-x-10 divide-y divide-border lg:grid-cols-2 lg:[&>li:nth-child(2)]:border-t-0">
                {list(open).map((s) => (
                  <SourceRow key={s.id} s={s} on={s.available && isOn(src, s.id)} onToggle={(v) => set(one(s.id, v))} />
                ))}
              </ul>
            </>
          )}
          {open === "companies" && (
            <>
              <p className="text-[13px] text-muted">
                {builtin} companies hiring in India, read from their own career pages once a day. Missing one? Add it here.
              </p>
              <div className="mt-4 grid gap-x-10 gap-y-6 lg:grid-cols-2">
                {data.boards.map((b) => {
                  const key = `${b.id}_companies` as BoardKey;
                  const more = (b.total ?? b.companies.length) - b.companies.length;
                  return (
                    <div key={b.id}>
                      <p className="mb-2 text-[13px] text-muted">
                        <b className="text-[14px] font-semibold text-foreground">{b.name}</b> · {jobs(b.jobs_7d)}
                      </p>
                      {builtinOn && b.companies.length > 0 && (
                        <p className="mb-3 text-[13px] leading-6">
                          {b.companies.map((c, i) => (
                            <span key={c.slug}>
                              {i > 0 && ", "}
                              <a href={c.url} target="_blank" rel="noopener noreferrer" className="focus-ring rounded hover:underline">
                                {c.name}
                              </a>
                            </span>
                          ))}
                          {more > 0 && <span className="text-muted"> and {more} more</span>}
                        </p>
                      )}
                      {/* Zoho Recruit sites are added by the admin only: there is no zoho_companies setting. */}
                      {b.id !== "zoho" && (
                        <>
                          <TagInput
                            value={(src[key] as string[] | undefined) ?? []}
                            onChange={(v) => set({ [key]: v } as Partial<Sources>)}
                            placeholder={b.id === "careers" ? "Add a careers page link" : `Add a company on ${b.name}`}
                          />
                          <p className="mt-1 text-[12px] text-muted">From the careers page address: {b.example}</p>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          {open === "alerts" && (
            <div className="max-w-[760px]">
              <AlertSites />
              <AlertImport />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
