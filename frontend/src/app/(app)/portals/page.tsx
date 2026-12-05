"use client";

import { Check, ChevronDown, Copy, ExternalLink, Inbox, Plus, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Accordion } from "@/components/Accordion";
import { AlertImport } from "@/components/AlertImport";
import { inputCls } from "@/components/AuthForm";
import { useToast } from "@/components/Toast";
import { buttonClass, Card, Chip, PageHeader, Tabs } from "@/components/ui";
import { api } from "@/lib/api";
import {
  ALL_PORTALS,
  buildPortalPrecision,
  effectiveCoverage,
  expandRoleVariants,
  PORTAL_GROUPS,
  type ActiveFeeds,
  type FreshnessDays,
  type Portal,
  type PortalTier,
  type SearchMode,
  type WorkMode,
} from "@/lib/portals";
import { Select } from "@/components/Select";

type PortalView = PortalTier | "auto";

const VIEW_TABS: { id: PortalView; label: string; hint: string }[] = [
  {
    id: "precision",
    label: "Smart Precision Ready",
    hint: "Supports expanded OR variants, freshness & copyable Boolean queries — zero bot risk.",
  },
  {
    id: "basic",
    label: "Quick Keyword Sites",
    hint: "Accepts clean role + city links. Use the variant buttons so spelling differences aren't missed.",
  },
  {
    id: "onsite",
    label: "Filter on Portal",
    hint: "These sites use in-app dropdowns or profile matching instead of URL parameters.",
  },
  {
    id: "auto",
    label: "Auto-Fetched in ApplyAlter",
    hint: "ApplyAlter already sweeps these into your Jobs feed.",
  },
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
    /* private window or storage blocked */
  }
}

export default function PortalsPage() {
  const toast = useToast();
  const [keywords, setKeywords] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [coreSkills, setCoreSkills] = useState<string[]>([]);
  const [customExcludes, setCustomExcludes] = useState<string[]>([]);
  const [experienceYears, setExperienceYears] = useState<number | null>(null);

  const [kw, setKw] = useState("");
  const [city, setCity] = useState("");
  const [freshnessDays, setFreshnessDays] = useState<FreshnessDays>(7);
  const [workMode, setWorkMode] = useState<WorkMode>("any");
  const [mode, setMode] = useState<SearchMode>("all");
  const [excludeNoise, setExcludeNoise] = useState(false);
  const [useExperienceFilter, setUseExperienceFilter] = useState(false);

  const [allVariants, setAllVariants] = useState<string[]>([]);
  const [activeVariants, setActiveVariants] = useState<Set<string>>(new Set());
  const [customVariant, setCustomVariant] = useState("");

  const [view, setView] = useState<PortalView>("precision");
  const [nameQuery, setNameQuery] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [expandedQueries, setExpandedQueries] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [active, setActive] = useState<ActiveFeeds | null>(null);

  useEffect(() => {
    setChecked(loadChecked());
    api
      .config()
      .then((cfg) => {
        const kList = (cfg.search.keywords || []).filter(Boolean);
        const cList = (cfg.search.locations || []).filter(Boolean);
        const skills = (cfg.search.skills || []).filter(Boolean);
        const firstKw = kList[0] || cfg.search.title_must_include?.[0] || skills[0] || "";
        const firstCity = cList[0] || "";
        const age = cfg.search.max_job_age_days;

        setKeywords(kList);
        setCities(cList);
        setCoreSkills(skills);
        setCustomExcludes((cfg.search.title_exclude || []).filter(Boolean));
        setExperienceYears(cfg.profile?.experience_years ?? null);

        setKw((v) => v || firstKw);
        setCity((v) => v || firstCity);
        if (age <= 1) setFreshnessDays(1);
        else if (age <= 7) setFreshnessDays(7);
        else setFreshnessDays(30);
        if (cfg.search.remote_ok && cList.length === 0) setWorkMode("remote");

        const expanded = expandRoleVariants(firstKw, kList);
        setAllVariants(expanded);
        setActiveVariants(new Set(expanded));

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

  function applyPrimaryRole(nextKw: string) {
    setKw(nextKw);
    const expanded = expandRoleVariants(nextKw, keywords);
    setAllVariants(expanded);
    setActiveVariants(new Set(expanded));
  }

  function toggleVariant(term: string) {
    setActiveVariants((prev) => {
      const next = new Set(prev);
      if (next.has(term) && next.size > 1) {
        next.delete(term);
      } else {
        next.add(term);
      }
      return next;
    });
  }

  function addCustomVariant(e: FormEvent) {
    e.preventDefault();
    const val = customVariant.trim();
    if (!val) return;
    setAllVariants((prev) => (prev.some((x) => x.toLowerCase() === val.toLowerCase()) ? prev : [...prev, val]));
    setActiveVariants((prev) => new Set([...prev, val]));
    setCustomVariant("");
  }

  function mark(id: string, on: boolean) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      saveChecked(next);
      return next;
    });
  }

  function toggleQuery(id: string) {
    setExpandedQueries((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function copyQuery(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = Object.assign(document.createElement("textarea"), { value: text });
      ta.style.cssText = "position:fixed;opacity:0";
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopiedId(id);
    toast("Search query copied — paste into the portal anytime.", "success");
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  }

  const cov = useCallback((p: Portal) => effectiveCoverage(p, active), [active]);
  const effectiveVariants = useMemo(() => {
    const selected = allVariants.filter((v) => activeVariants.has(v));
    if (selected.length > 0) return selected;
    return kw.trim() ? [kw.trim()] : [];
  }, [allVariants, activeVariants, kw]);

  const counts = useMemo(() => {
    const all = PORTAL_GROUPS.flatMap((g) => g.portals);
    return {
      precision: all.filter((p) => p.tier === "precision").length,
      basic: all.filter((p) => p.tier === "basic").length,
      onsite: all.filter((p) => p.tier === "onsite" && cov(p) !== "in").length,
      auto: all.filter((p) => cov(p) === "in").length,
    };
  }, [cov]);

  const rows = useMemo(() => {
    const q = nameQuery.trim().toLowerCase();
    return PORTAL_GROUPS.flatMap((g) => g.portals.map((p) => ({ p, group: g }))).filter(({ p }) => {
      const cv = cov(p);
      if (view === "auto") {
        if (cv !== "in") return false;
      } else if (view === "onsite") {
        if (p.tier !== "onsite" || cv === "in") return false;
      } else {
        if (p.tier !== view) return false;
      }
      return !q || p.name.toLowerCase().includes(q) || p.note.toLowerCase().includes(q);
    });
  }, [view, nameQuery, cov]);

  const mustCheck = useMemo(() => ALL_PORTALS.filter((p) => cov(p) !== "in"), [cov]);
  const doneCount = mustCheck.filter((p) => checked.has(p.id)).length;
  const precisionInput = useMemo(
    () => ({
      variants: effectiveVariants,
      coreSkills,
      city,
      freshnessDays,
      workMode,
      mode,
      excludeNoise,
      customExcludes,
      experienceYears,
      useExperienceFilter,
    }),
    [
      effectiveVariants,
      coreSkills,
      city,
      freshnessDays,
      workMode,
      mode,
      excludeNoise,
      customExcludes,
      experienceYears,
      useExperienceFilter,
    ],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Job portals"
        subtitle="Precision search links tuned from your resume & preferences — then use the Chrome extension on any listing."
        actions={
          <Link href="/jobs?add=1" className={buttonClass("primary", "sm")}>
            <Plus className="h-4 w-4" /> Add a job
          </Link>
        }
      />

      {/* Smart Precision Launchpad */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Sparkles className="h-4 w-4 text-accent" aria-hidden />
              <span>Smart portal search builder</span>
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Auto-expands spelling variants (so searching one title doesn&apos;t hide others). Open any portal below or copy its query.
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-border bg-surface-2 p-0.5">
            <button
              type="button"
              onClick={() => setMode("all")}
              className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                mode === "all" ? "bg-surface text-foreground shadow-xs font-semibold" : "text-muted hover:text-foreground"
              }`}
            >
              All Matches (Safe default)
            </button>
            <button
              type="button"
              onClick={() => setMode("focused")}
              className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                mode === "focused" ? "bg-surface text-foreground shadow-xs font-semibold" : "text-muted hover:text-foreground"
              }`}
            >
              Focused (Less noise)
            </button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">Target role / core skill</span>
            <input
              value={kw}
              onChange={(e) => applyPrimaryRole(e.target.value)}
              placeholder="e.g. React, Python, Marketing"
              className={inputCls}
              list="portal-kw"
            />
            <datalist id="portal-kw">
              {keywords.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">City (empty = anywhere)</span>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Bengaluru"
              className={inputCls}
              list="portal-city"
            />
            <datalist id="portal-city">
              {cities.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">Posted within</span>
            <Select
              value={freshnessDays}
              onChange={(e) => setFreshnessDays(Number(e.target.value) as FreshnessDays)}
              className={inputCls}
            >
              <option value={7}>Last 7 days (Recommended)</option>
              <option value={1}>Last 24 hours (Daily repeat)</option>
              <option value={30}>Last 30 days (Widest)</option>
            </Select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">Work mode</span>
            <Select
              value={workMode}
              onChange={(e) => setWorkMode(e.target.value as WorkMode)}
              className={inputCls}
            >
              <option value="any">Any (Office / Hybrid / Remote)</option>
              <option value="remote">Remote / WFH only</option>
              <option value="hybrid">Hybrid</option>
            </Select>
          </label>
        </div>

        {(keywords.length > 0 || cities.length > 0) && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {keywords.map((x) => (
              <QuickChip key={`k-${x}`} active={kw.trim().toLowerCase() === x.toLowerCase()} onClick={() => applyPrimaryRole(x)}>
                {x}
              </QuickChip>
            ))}
            {cities.length > 0 && <span className="mx-1 h-4 w-px bg-border" />}
            {cities.map((x) => (
              <QuickChip key={`c-${x}`} active={city.trim().toLowerCase() === x.toLowerCase()} onClick={() => setCity(x)}>
                {x}
              </QuickChip>
            ))}
            <QuickChip active={!city.trim()} onClick={() => setCity("")}>
              Anywhere
            </QuickChip>
          </div>
        )}

        {/* Included Role Variants (OR expansion) */}
        <div className="mt-4 space-y-2.5 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">
              Included variants (searched together with OR so no spelling variant is missed):
            </span>
            <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={excludeNoise}
                  onChange={(e) => setExcludeNoise(e.target.checked)}
                  className="h-3.5 w-3.5 accent-current"
                />
                <span>Filter out Intern / Unpaid noise</span>
              </label>
              {typeof experienceYears === "number" && (
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={useExperienceFilter}
                    onChange={(e) => setUseExperienceFilter(e.target.checked)}
                    className="h-3.5 w-3.5 accent-current"
                  />
                  <span>Match experience ({experienceYears} yrs)</span>
                </label>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {allVariants.map((term) => {
              const on = activeVariants.has(term);
              return (
                <button
                  key={term}
                  type="button"
                  onClick={() => toggleVariant(term)}
                  className={`focus-ring rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                    on
                      ? "border-foreground/70 bg-foreground text-background"
                      : "border-border bg-surface text-muted hover:text-foreground"
                  }`}
                >
                  {on ? `✓ ${term}` : `+ ${term}`}
                </button>
              );
            })}
            <form onSubmit={addCustomVariant} className="inline-flex items-center gap-1">
              <input
                value={customVariant}
                onChange={(e) => setCustomVariant(e.target.value)}
                placeholder="+ Add variant"
                className="focus-ring h-7 w-32 rounded-full border border-dashed border-border bg-background px-2.5 text-xs placeholder:text-muted/70"
              />
            </form>
          </div>

          <p className="text-xs font-medium text-success">
            {mode === "all"
              ? "All Matches mode uses OR expansion only with zero strict AND gates — highest recall."
              : "Focused mode tightens results with core skills from your settings + exclusions."}
          </p>
        </div>
      </Card>

      {/* Portal Tabs & Search */}
      <section className="space-y-4">
        <Tabs
          label="Portal support tiers"
          value={view}
          onChange={setView}
          tabs={VIEW_TABS.map((t) => ({
            id: t.id,
            label: `${t.label} (${counts[t.id]})`,
          }))}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1 max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              value={nameQuery}
              onChange={(e) => setNameQuery(e.target.value)}
              placeholder="Find a portal"
              className="focus-ring h-9 w-full rounded-xl border border-border bg-surface pr-3 pl-9 text-sm placeholder:text-muted/70"
            />
          </div>

          {mustCheck.length > 0 && (
            <div className="flex items-center gap-2.5 text-xs text-muted">
              <span className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-2">
                <span
                  className="block h-full rounded-full bg-success transition-all"
                  style={{ width: `${Math.round((doneCount / mustCheck.length) * 100)}%` }}
                />
              </span>
              <span className="tabular-nums">
                <b className="font-semibold text-foreground">{doneCount}</b>/{mustCheck.length} checked today
              </span>
              {checked.size > 0 && (
                <button
                  type="button"
                  onClick={() => (setChecked(new Set()), saveChecked(new Set()))}
                  className="underline hover:text-foreground"
                >
                  Reset
                </button>
              )}
            </div>
          )}
        </div>

        <p className="text-[13px] text-muted">{VIEW_TABS.find((t) => t.id === view)?.hint}</p>

        {rows.length === 0 ? (
          <p className="card border-dashed px-5 py-8 text-center text-sm text-muted shadow-none">
            No portals match your filter.
          </p>
        ) : (
          <div className="grid gap-3.5 md:grid-cols-2">
            {rows.map(({ p }) => {
              const cv = cov(p);
              const precision = effectiveVariants.length > 0 ? buildPortalPrecision(p, precisionInput) : null;
              const href = precision?.url || p.home;
              const done = checked.has(p.id);
              const showQ = expandedQueries.has(p.id);
              const hasPrecisionQuery = p.tier === "precision" && !!precision?.query;

              return (
                <article
                  key={p.id}
                  className={`card flex flex-col justify-between gap-3.5 p-4 transition sm:p-5 ${
                    done ? "opacity-75" : ""
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white"
                          style={{ backgroundColor: p.color || "#191a23" }}
                          aria-hidden
                        >
                          {p.logo || p.name.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <h3 className={`truncate text-sm font-semibold ${done ? "line-through text-muted" : ""}`}>
                            {p.name}
                          </h3>
                          <p className="mt-0.5 line-clamp-2 text-xs text-muted">{p.note}</p>
                        </div>
                      </div>
                      <Chip tone={cv === "in" ? "good" : p.tier === "precision" ? "good" : "neutral"}>
                        {cv === "in"
                          ? "Auto-fetched"
                          : p.tier === "precision"
                            ? p.id === "naukri"
                              ? "Filters + Copy"
                              : "Precision Ready"
                            : p.tier === "basic"
                              ? "Keyword links"
                              : "Filter on site"}
                      </Chip>
                    </div>

                    {precision && precision.paramsSummary.length > 0 && p.tier === "precision" && (
                      <div className="flex flex-wrap gap-1.5">
                        {precision.paramsSummary.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-lg border border-border bg-surface-2/70 px-2.5 py-0.5 text-[11px] font-medium text-foreground"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {precision?.variantLinks && precision.variantLinks.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="text-[11px] text-muted">Quick variants:</span>
                        {precision.variantLinks.map((v) => (
                          <a
                            key={v.label}
                            href={v.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => cv !== "in" && mark(p.id, true)}
                            className="focus-ring rounded-full border border-border bg-surface-2/50 px-2.5 py-0.5 text-[11.5px] font-medium transition hover:border-foreground/50"
                          >
                            {v.label} ↗
                          </a>
                        ))}
                      </div>
                    )}

                    {hasPrecisionQuery && showQ && (
                      <div className="rounded-xl border border-border bg-surface-2/70 p-2.5 font-mono text-[11.5px] break-words select-all">
                        {precision!.query}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => cv !== "in" && mark(p.id, true)}
                        className={buttonClass(p.tier === "precision" ? "primary" : "secondary", "sm")}
                      >
                        {precision ? <Search className="h-3.5 w-3.5" /> : <ExternalLink className="h-3.5 w-3.5" />}
                        {precision ? "Open Search" : "Open Site"}
                      </a>

                      {hasPrecisionQuery && (
                        <>
                          <button
                            type="button"
                            onClick={() => copyQuery(p.id, precision!.query)}
                            className={buttonClass("secondary", "sm")}
                          >
                            {copiedId === p.id ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                            {copiedId === p.id ? "Copied" : "Copy query"}
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleQuery(p.id)}
                            aria-expanded={showQ}
                            className="inline-flex items-center gap-1 px-1.5 py-1 text-xs text-muted hover:text-foreground"
                          >
                            <span>{showQ ? "Hide" : "View"}</span>
                            <ChevronDown className={`h-3 w-3 transition-transform ${showQ ? "rotate-180" : ""}`} />
                          </button>
                        </>
                      )}
                    </div>

                    {cv !== "in" && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted">
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={(e) => mark(p.id, e.target.checked)}
                          className="h-4 w-4 accent-current"
                          aria-label={`Checked ${p.name} today`}
                        />
                        <span>Done</span>
                      </label>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <Accordion id="alerts" icon={<Inbox />} title="Import job-alert emails" desc="Naukri, LinkedIn and Indeed alerts">
        <AlertImport />
      </Accordion>

      <p className="text-xs text-muted">
        Tip: When you open any listing from these links, open the ApplyAlter Chrome extension side panel to score your
        resume match, highlight jobs you already applied to or skipped, tailor your resume PDF, and autofill forms.
      </p>
    </div>
  );
}

function QuickChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`focus-ring rounded-full border px-3 py-1 text-xs font-medium transition ${
        active ? "border-foreground/60 bg-surface-2 text-foreground" : "border-border text-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}
