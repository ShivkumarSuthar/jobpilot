"use client";

import { Check, ExternalLink, Inbox, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Accordion } from "@/components/Accordion";
import { AlertImport } from "@/components/AlertImport";
import { inputCls } from "@/components/AuthForm";
import { buttonClass, Card, Chip, PageHeader, Tabs } from "@/components/ui";
import { api } from "@/lib/api";
import { ALL_PORTALS, effectiveCoverage, PORTAL_GROUPS, type ActiveFeeds, type Coverage, type Portal } from "@/lib/portals";

/* Every job site in one table: which ones ApplyAlter already searches (the default view), and the rest to check
   by hand, each search opening with the user's role and city filled in. A per-day checklist (this browser only)
   shows which of those haven't been checked yet today. */

const COVERAGE: Record<Coverage, { label: string; tone: "good" | "neutral" | "bad" }> = {
  in: { label: "Yes", tone: "good" },
  partly: { label: "Partly auto-searched", tone: "neutral" },
  no: { label: "Not auto-searched", tone: "neutral" },
};
const ORDER: Record<Coverage, number> = { in: 0, partly: 1, no: 2 };

type Show = "feeds" | "yourself" | "all";
const SHOW_OPTIONS: { id: Show; label: string; hint: string }[] = [
  { id: "feeds", label: "Auto-searched", hint: "ApplyAlter searches these every morning for your roles. Nothing to do here." },
  { id: "yourself", label: "Check yourself", hint: "ApplyAlter can't fetch these. Open each with your search filled in, then tick it off." },
  { id: "all", label: "All", hint: "Every job site worth knowing." },
];

const today = () => new Date().toISOString().slice(0, 10);
const storeKey = () => `portals-checked:${today()}`;

function loadChecked(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(storeKey()) || "[]"));
  } catch {
    return new Set();
  }
}

function saveChecked(ids: Set<string>) {
  try {
    localStorage.setItem(storeKey(), JSON.stringify([...ids]));
  } catch {
    /* private window or storage blocked: the checklist just won't persist */
  }
}

export default function PortalsPage() {
  const [keywords, setKeywords] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [kw, setKw] = useState("");
  const [city, setCity] = useState("");
  const [show, setShow] = useState<Show>("feeds"); // by default: the sites ApplyAlter's own jobs come from
  const [type, setType] = useState("all");
  const [nameQuery, setNameQuery] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  // Which of ApplyAlter's feeds really run for this user: "In ApplyAlter" only where that's true.
  const [active, setActive] = useState<ActiveFeeds | null>(null);

  useEffect(() => {
    setChecked(loadChecked());
    api
      .config()
      .then((cfg) => {
        const k = (cfg.search.keywords || []).filter(Boolean);
        const c = (cfg.search.locations || []).filter(Boolean);
        setKeywords(k);
        setCities(c);
        setKw((v) => v || k[0] || "");
        setCity((v) => v || c[0] || "");
        api
          .sourcesStatus()
          .then((st) => {
            const ok = (id: string) => !!st.sources.find((x) => x.id === id)?.available;
            setActive({
              jsearch: ok("jsearch") && !!cfg.sources.jsearch,
              adzuna: ok("adzuna") && !!cfg.sources.adzuna?.enabled,
            });
          })
          .catch(() => {});
      })
      .catch(() => {});
  }, []);

  function mark(id: string, on: boolean) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      saveChecked(next);
      return next;
    });
  }

  const cov = (p: Portal) => effectiveCoverage(p, active);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const mustCheck = useMemo(() => ALL_PORTALS.filter((p) => cov(p) !== "in"), [active]);
  const done = mustCheck.filter((p) => checked.has(p.id)).length;
  const k = kw.trim();
  const c = city.trim();

  // One table: every portal with its type, whether ApplyAlter already brings its jobs in, and a search link.
  const rows = useMemo(() => {
    const q = nameQuery.trim().toLowerCase();
    return PORTAL_GROUPS.flatMap((g) => g.portals.map((p) => ({ p, group: g })))
      .filter(({ p, group }) => {
        const cv = cov(p);
        if (show === "feeds" && cv === "no") return false;
        if (show === "yourself" && cv === "in") return false;
        if (type !== "all" && group.id !== type) return false;
        return !q || p.name.toLowerCase().includes(q);
      })
      .sort((a, b) => ORDER[cov(a.p)] - ORDER[cov(b.p)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, type, nameQuery, active]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Job portals"
        subtitle="Where jobs get posted, and which of them ApplyAlter already searches for you."
        actions={
          <Link href="/jobs?add=1" className={buttonClass("primary", "sm")}>
            <Plus className="h-4 w-4" /> Add a job
          </Link>
        }
      />

      <Card>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">Search portals for (role)</span>
            <input value={kw} onChange={(e) => setKw(e.target.value)} placeholder="e.g. react developer" className={inputCls} list="portal-kw" />
            <datalist id="portal-kw">
              {keywords.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">City (empty = anywhere)</span>
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Bangalore" className={inputCls} list="portal-city" />
            <datalist id="portal-city">
              {cities.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </label>
        </div>
        {(keywords.length > 0 || cities.length > 0) && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {keywords.map((x) => (
              <QuickChip key={`k-${x}`} active={k.toLowerCase() === x.toLowerCase()} onClick={() => setKw(x)}>
                {x}
              </QuickChip>
            ))}
            <span className="mx-1 w-px self-stretch bg-border" />
            {cities.map((x) => (
              <QuickChip key={`c-${x}`} active={c.toLowerCase() === x.toLowerCase()} onClick={() => setCity(x)}>
                {x}
              </QuickChip>
            ))}
            <QuickChip active={!c} onClick={() => setCity("")}>
              Anywhere
            </QuickChip>
          </div>
        )}
      </Card>

      <section className="space-y-4">
        <Tabs
          label="Which portals"
          value={show}
          onChange={setShow}
          tabs={SHOW_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
        />

        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              value={nameQuery}
              onChange={(e) => setNameQuery(e.target.value)}
              placeholder="Find a portal"
              className="focus-ring h-10 w-full rounded-xl border border-border bg-surface pr-3 pl-9 text-sm placeholder:text-muted/70 sm:h-9"
            />
          </div>
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="focus-ring h-10 max-w-[45%] shrink-0 rounded-xl border border-border bg-surface px-3 text-sm sm:h-9 sm:max-w-none"
            aria-label="Type of site"
          >
            <option value="all">All types</option>
            {PORTAL_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px] text-muted">
          <span>{SHOW_OPTIONS.find((o) => o.id === show)?.hint}</span>
          {show !== "feeds" && mustCheck.length > 0 && (
            <span className="flex items-center gap-2">
              <span className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-2">
                <span className="block h-full rounded-full bg-success" style={{ width: `${Math.round((done / mustCheck.length) * 100)}%` }} />
              </span>
              <span className="tabular-nums">
                <b className="font-semibold text-foreground">{done}</b>/{mustCheck.length} today
              </span>
              {checked.size > 0 && (
                <button onClick={() => (setChecked(new Set()), saveChecked(new Set()))} className="underline hover:text-foreground">
                  Reset
                </button>
              )}
            </span>
          )}
        </div>

        {rows.length === 0 ? (
          <p className="card border-dashed px-5 py-8 text-center text-sm text-muted shadow-none">No portals match these filters.</p>
        ) : (
          <ul className="card divide-y divide-border overflow-hidden">
            {rows.map(({ p, group }) => {
              const cv = cov(p);
              const canSearch = !!(p.search && k);
              const href = canSearch ? p.search!(k, c) : p.home;
              const done_ = checked.has(p.id);
              const why =
                cv !== p.coverage
                  ? p.coverage === "partly"
                    ? "Comes in through Google Jobs, which isn't switched on for this site right now."
                    : "Not switched on for this site right now."
                  : p.note;
              return (
                <li key={p.id} className="flex items-start gap-3 px-4 py-3.5 sm:items-center sm:px-5">
                  {cv !== "in" ? (
                    <input
                      type="checkbox"
                      checked={done_}
                      onChange={(e) => mark(p.id, e.target.checked)}
                      className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-current sm:mt-0 sm:h-4 sm:w-4"
                      aria-label={`Checked ${p.name} today`}
                    />
                  ) : (
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success sm:mt-0 sm:h-4 sm:w-4" title="ApplyAlter searches this for you">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={`text-sm font-semibold ${done_ ? "text-muted line-through" : ""}`}>{p.name}</span>
                      <span className="text-xs text-muted">{group.title}</span>
                    </div>
                    {why && <p className="mt-0.5 line-clamp-2 text-[13px] text-muted">{why}</p>}
                    {cv !== "in" && (
                      <span className="mt-1.5 inline-flex">
                        <Chip tone={COVERAGE[cv].tone}>{COVERAGE[cv].label}</Chip>
                      </span>
                    )}
                  </div>
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => cv !== "in" && mark(p.id, true)}
                    className={buttonClass("secondary", "sm", "shrink-0")}
                    title={canSearch ? `Search ${p.name} for "${k}"` : `Open ${p.name}`}
                  >
                    {done_ ? <Check className="h-3.5 w-3.5" /> : canSearch ? <Search className="h-3.5 w-3.5" /> : <ExternalLink className="h-3.5 w-3.5" />}
                    {canSearch ? "Search" : "Open"}
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Accordion id="alerts" icon={<Inbox />} title="Import job-alert emails" desc="Naukri, LinkedIn and Indeed alerts">
        <AlertImport />
      </Accordion>

      <p className="text-xs text-muted">
        &quot;Checked today&quot; resets every day and is saved only in this browser. Links open the sites themselves;
        ApplyAlter doesn&apos;t log in to them or copy their listings.
      </p>
    </div>
  );
}

function QuickChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`focus-ring rounded-full border px-3 py-1 text-xs font-medium transition ${
        active ? "border-foreground/60 bg-surface-2 text-foreground" : "border-border text-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}
