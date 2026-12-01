"use client";

import { Check, ExternalLink, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertImport } from "@/components/AlertImport";
import { inputCls } from "@/components/AuthForm";
import { buttonClass, Card, Chip, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { ALL_PORTALS, effectiveCoverage, PORTAL_GROUPS, type ActiveFeeds, type Coverage, type Portal } from "@/lib/portals";

/* Every job site in one table: which ones ApplyAlter already searches (the default view), and the rest to check
   by hand, each search opening with the user's role and city filled in. A per-day checklist (this browser only)
   shows which of those haven't been checked yet today. */

const COVERAGE: Record<Coverage, { label: string; tone: "good" | "neutral" | "bad" }> = {
  in: { label: "Yes", tone: "good" },
  partly: { label: "Partly", tone: "neutral" },
  no: { label: "No: check it yourself", tone: "bad" },
};
const ORDER: Record<Coverage, number> = { in: 0, partly: 1, no: 2 };

type Show = "feeds" | "yourself" | "all";
const SHOW_OPTIONS: { id: Show; label: string; hint: string }[] = [
  { id: "feeds", label: "Where ApplyAlter gets jobs", hint: "ApplyAlter already searches these every morning for your roles. Nothing to do here, unless you want to look yourself." },
  { id: "yourself", label: "Check these yourself", hint: "ApplyAlter can't fetch these. Open each one with your search filled in, then tick it off for today." },
  { id: "all", label: "All", hint: "Every job site worth knowing, in one list." },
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
            <Plus className="h-4 w-4" /> Found one? Add it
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

      <Card padded={false}>
        {/* filters */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-4 sm:px-5">
          <div className="flex rounded-xl border border-border p-1 text-xs font-medium">
            {SHOW_OPTIONS.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setShow(o.id)}
                className={`rounded-lg px-2.5 py-1.5 transition ${show === o.id ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="focus-ring h-9 rounded-xl border border-border bg-background px-3 text-sm"
            aria-label="Type of site"
          >
            <option value="all">All types</option>
            {PORTAL_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title}
              </option>
            ))}
          </select>
          <div className="relative min-w-[160px] flex-1 sm:max-w-[220px]">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              value={nameQuery}
              onChange={(e) => setNameQuery(e.target.value)}
              placeholder="Find a portal"
              className="focus-ring h-9 w-full rounded-xl border border-border bg-background pr-3 pl-8 text-sm"
            />
          </div>
          <span className="ml-auto text-xs text-muted">
            Checked today: <b className="text-foreground">{done}</b> of {mustCheck.length} to check yourself
            {checked.size > 0 && (
              <button onClick={() => (setChecked(new Set()), saveChecked(new Set()))} className="ml-2 underline">
                reset
              </button>
            )}
          </span>
        </div>
        <p className="border-b border-border px-4 py-2.5 text-xs text-muted sm:px-5">{SHOW_OPTIONS.find((o) => o.id === show)?.hint}</p>

        {/* table */}
        <div className="overflow-x-auto">
          <table className="rtable rtable-inset w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="w-10 px-4 py-2.5 font-medium sm:px-5" aria-label="Checked today" />
                <th className="py-2.5 pr-3 font-medium">Portal</th>
                <th className="py-2.5 pr-3 font-medium">Type</th>
                <th className="py-2.5 pr-3 font-medium">In ApplyAlter</th>
                <th className="px-4 py-2.5 text-right font-medium sm:px-5">Search</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="rt-empty px-5 py-8 text-center text-sm text-muted">
                    No portals match these filters.
                  </td>
                </tr>
              ) : (
                rows.map(({ p, group }) => {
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
                    <tr key={p.id} className="border-t border-border align-top">
                      <td data-label="Checked today" className="px-4 py-3 sm:px-5">
                        {cv !== "in" && (
                          <input
                            type="checkbox"
                            checked={done_}
                            onChange={(e) => mark(p.id, e.target.checked)}
                            className="mt-0.5 h-5 w-5 accent-current sm:h-4 sm:w-4"
                            aria-label={`Checked ${p.name} today`}
                          />
                        )}
                      </td>
                      <td className="rt-main py-3 pr-3">
                        <span className={`font-semibold ${done_ ? "text-muted line-through" : ""}`}>{p.name}</span>
                        <span className="mt-0.5 block max-w-md text-xs text-muted">{why}</span>
                      </td>
                      <td data-label="Type" className="py-3 pr-3 text-xs text-muted">{group.title}</td>
                      <td data-label="In ApplyAlter" className="py-3 pr-3">
                        <Chip tone={COVERAGE[cv].tone}>{COVERAGE[cv].label}</Chip>
                      </td>
                      <td className="rt-actions px-4 py-3 text-right sm:px-5">
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => cv !== "in" && mark(p.id, true)}
                          className={buttonClass(cv === "no" ? "primary" : "secondary", "sm")}
                        >
                          {canSearch ? <Search className="h-3.5 w-3.5" /> : <ExternalLink className="h-3.5 w-3.5" />}
                          {canSearch ? "Search" : "Open"}
                          {done_ && <Check className="h-3.5 w-3.5" />}
                        </a>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <details className="card px-5 py-4">
        <summary className="cursor-pointer text-[15px] font-semibold">
          Get job-alert emails into ApplyAlter{" "}
          <span className="text-sm font-normal text-muted">(Naukri, LinkedIn, Indeed alerts)</span>
        </summary>
        <div className="mt-4">
          <AlertImport />
        </div>
      </details>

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
        active ? "border-foreground bg-foreground text-background" : "border-border text-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}
