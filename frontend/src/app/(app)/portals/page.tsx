"use client";

import { Check, ChevronDown, Copy, ExternalLink, Inbox, Plus, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Accordion } from "@/components/Accordion";
import { AlertImport } from "@/components/AlertImport";
import { SourcesCard } from "@/components/SourcesCard";
import { inputCls } from "@/components/AuthForm";
import { useToast } from "@/components/Toast";
import { buttonClass, Card, Chip, PageHeader, Tabs } from "@/components/ui";
import { api } from "@/lib/api";
import type { PortalUsage } from "@/lib/types";
import {
  ALL_PORTALS,
  buildPortalPrecision,
  nearbyOf,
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
import { useUrlParam } from "@/lib/useUrlParam";

// The sites ApplyAlter fetches itself are listed (and switched on/off) in "Sites we search for you" above the
// tabs, so the tabs are only the sites you search yourself. An old ?view=auto link falls back to the first tab.
type PortalView = PortalTier;
const PORTAL_VIEWS: readonly PortalView[] = ["precision", "basic", "onsite"];
const SEARCH_MODES: readonly SearchMode[] = ["all", "focused"];
const WORK_MODES: readonly WorkMode[] = ["any", "remote", "hybrid"];

/** Phones show this many site cards first (the full list is ~9 screens long there), then "Show all". */
const PHONE_ROWS = 6;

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
  const [allRows, setAllRows] = useState(false);
  const [keywords, setKeywords] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [coreSkills, setCoreSkills] = useState<string[]>([]);
  const [customExcludes, setCustomExcludes] = useState<string[]>([]);
  const [experienceYears, setExperienceYears] = useState<number | null>(null);

  const [kw, setKw] = useState("");
  const [city, setCity] = useState("");
  const [freshnessDays, setFreshnessDays] = useState<FreshnessDays>(7);
  const [workMode, setWorkMode] = useUrlParam<WorkMode>("work", "any", WORK_MODES);
  const [mode, setMode] = useUrlParam<SearchMode>("mode", "all", SEARCH_MODES);
  const [excludeNoise, setExcludeNoise] = useState(false);
  const [useExperienceFilter, setUseExperienceFilter] = useState(false);

  const [allVariants, setAllVariants] = useState<string[]>([]);
  const [activeVariants, setActiveVariants] = useState<Set<string>>(new Set());
  const [customVariant, setCustomVariant] = useState("");

  const [view, setView] = useUrlParam<PortalView>("view", "precision", PORTAL_VIEWS);
  const [nameQuery, setNameQuery] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [expandedQueries, setExpandedQueries] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [active, setActive] = useState<ActiveFeeds | null>(null);
  // titles real posts used for the user's best matches (learned from their own jobs)
  const [learned, setLearned] = useState<string[]>([]);
  // AI titles for the profile ("what do employers call this job?"), and the titles the user switched off / added:
  // saved, so the next visit and the extension's match % use the same list
  const [aiTitles, setAiTitles] = useState<string[]>([]);
  const [aiState, setAiState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [choices, setChoices] = useState<{ removed: string[]; added: string[] }>({ removed: [], added: [] });
  const [baseRole, setBaseRole] = useState("");
  // how each portal has worked for this user (jobs they saved from it), by portal id
  const [usage, setUsage] = useState<Record<string, PortalUsage>>({});
  const [autoOff, setAutoOff] = useState<string[]>([]);
  // also search the city's neighbours (Delhi with Gurgaon and Noida): on, since one job market has several names
  const [nearby, setNearby] = useState(true);
  // "All my cities": every city from Settings in one go (on by default when there are two or more)
  const [allCities, setAllCities] = useState(false);
  const realCities = useMemo(() => cities.filter((c) => c.trim() && c.trim().toLowerCase() !== "remote"), [cities]);
  const pickCity = (c: string) => {
    setAllCities(false);
    setCity(c);
  };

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
        // on by default: wrong-level titles are the biggest source of useless results
        setExcludeNoise(true);
        if (typeof cfg.profile?.experience_years === "number") setUseExperienceFilter(true);

        setKw((v) => v || firstKw);
        setCity((v) => v || firstCity);
        if (cList.filter((c) => c.trim().toLowerCase() !== "remote").length >= 2) setAllCities(true);
        if (age <= 1) setFreshnessDays(1);
        else if (age <= 7) setFreshnessDays(7);
        else setFreshnessDays(30);
        // a work mode in the link (?work=hybrid) wins over the profile default
        if (cfg.search.remote_ok && cList.length === 0 && !new URLSearchParams(window.location.search).has("work")) setWorkMode("remote");

        setBaseRole(firstKw);
        api
          .searchTitles()
          .then((st) => {
            setChoices({ removed: st.removed, added: st.added });
            if (st.auto_off?.length) setAutoOff(st.auto_off);
            if (st.ai) setAiTitles(st.ai);
            if (!st.stale) return setAiState("done");
            setAiState("loading");
            return api
              .makeSearchTitles()
              .then((made) => {
                setAiTitles(made.ai ?? []);
                setAiState("done");
              })
              .catch(() => setAiState("error")); // the built-in titles still work
          })
          .catch(() => {});

        api
          .portalStats()
          .then(({ items }) => {
            // "in.indeed.com" -> "indeed": match a saved job's site to a portal by its main name
            const core = (host: string) => host.replace(/^(www|in|m)\./, "").split(".")[0];
            const byCore = new Map(items.map((i) => [core(i.host), i]));
            const next: typeof usage = {};
            for (const p of ALL_PORTALS) {
              const hit = byCore.get(core(new URL(p.home).hostname));
              if (hit) next[p.id] = hit;
            }
            setUsage(next);
          })
          .catch(() => {});

        api
          .portalTitles()
          .then(({ titles }) => {
            if (!titles.length) return;
            setLearned(titles);
          })
          .catch(() => {});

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
  },[setWorkMode]);

  // The title chips: the role, the AI titles for the profile, the built-in variants and stack titles, titles
  // learned from the user's best jobs, and the user's own. Switched-off ones stay as chips to switch back on.
  useEffect(() => {
    if (!baseRole && !aiTitles.length && !choices.added.length) return;
    const base = baseRole ? expandRoleVariants(baseRole, keywords, coreSkills) : [];
    const seen = new Set<string>();
    const all: string[] = [];
    const add = (t: string) => {
      const k = t.trim().toLowerCase();
      if (k && !seen.has(k)) {
        seen.add(k);
        all.push(t.trim());
      }
    };
    if (base[0]) add(base[0]);
    aiTitles.slice(0, 6).forEach(add);
    base.slice(1).forEach(add);
    const list = all.slice(0, 12);
    for (const t of choices.added) if (!list.some((x) => x.toLowerCase() === t.toLowerCase())) list.push(t);
    const off = new Set(choices.removed.map((x) => x.toLowerCase()));
    const on = list.filter((t) => !off.has(t.toLowerCase()));
    setAllVariants(list);
    setActiveVariants(new Set(on.length ? on : list.slice(0, 1)));
  }, [baseRole, aiTitles, keywords, coreSkills, choices]);

  // Titles from the user's own saved / applied jobs that aren't chips yet: offered, one click to add
  const suggested = useMemo(() => {
    const have = new Set([...allVariants, ...choices.removed].map((x) => x.toLowerCase()));
    return learned.filter((t) => !have.has(t.toLowerCase())).slice(0, 4);
  }, [learned, allVariants, choices.removed]);

  function addSuggested(term: string) {
    if (choices.added.some((x) => x.toLowerCase() === term.toLowerCase())) return;
    saveChoices({ removed: choices.removed, added: [...choices.added, term] });
  }

  function saveChoices(next: { removed: string[]; added: string[] }) {
    setChoices(next);
    api.saveSearchTitles(next.removed, next.added).catch(() => {});
  }

  function applyPrimaryRole(nextKw: string) {
    setKw(nextKw);
    setBaseRole(nextKw);
  }

  function toggleVariant(term: string) {
    const k = term.toLowerCase();
    const isOff = choices.removed.some((x) => x.toLowerCase() === k);
    if (!isOff && activeVariants.size <= 1) return; // keep at least one title
    saveChoices({
      removed: isOff ? choices.removed.filter((x) => x.toLowerCase() !== k) : [...choices.removed, term],
      added: choices.added,
    });
  }

  function addCustomVariant(e: FormEvent) {
    e.preventDefault();
    const val = customVariant.trim();
    if (!val) return;
    const k = val.toLowerCase();
    saveChoices({
      removed: choices.removed.filter((x) => x.toLowerCase() !== k),
      added: choices.added.some((x) => x.toLowerCase() === k) || allVariants.some((x) => x.toLowerCase() === k) ? choices.added : [...choices.added, val],
    });
    setCustomVariant("");
  }

  function removeCustomVariant(term: string) {
    const k = term.toLowerCase();
    saveChoices({ removed: choices.removed.filter((x) => x.toLowerCase() !== k), added: choices.added.filter((x) => x.toLowerCase() !== k) });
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
    };
  }, [cov]);

  const rows = useMemo(() => {
    const q = nameQuery.trim().toLowerCase();
    return PORTAL_GROUPS.flatMap((g) => g.portals.map((p) => ({ p, group: g }))).filter(({ p }) => {
      const cv = cov(p);
      if (view === "onsite") {
        if (p.tier !== "onsite" || cv === "in") return false;
      } else {
        if (p.tier !== view) return false;
      }
      return !q || p.name.toLowerCase().includes(q) || p.note.toLowerCase().includes(q);
    })
      // the sites that have worked for this user first: most applied, then the best results from their searches
      // there (match % the extension saw), then best average match of saved jobs, then most saved
      .sort((a, b) => {
        const ua = usage[a.p.id], ub = usage[b.p.id];
        if (!ua && !ub) return 0;
        if (!ua || !ub) return ua ? -1 : 1;
        return (
          ub.applied - ua.applied ||
          (ub.results_match ?? 0) - (ua.results_match ?? 0) ||
          (ub.avg_score ?? 0) - (ua.avg_score ?? 0) ||
          ub.saved - ua.saved
        );
      });
  }, [view, nameQuery, cov, usage]);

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
      nearby,
      cities: allCities ? realCities : [],
    }),
    [
      nearby,
      allCities,
      realCities,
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
        title="Job sources"
        subtitle="Where your jobs come from: the sites we search for you every day, the ones you can search yourself with ready links, and your job-alert emails."
        actions={
          <Link href="/jobs?add=1" className={buttonClass("primary", "sm")}>
            <Plus className="h-4 w-4" /> Add a job
          </Link>
        }
      />

      <SourcesCard />

      <h2 className="pt-2 text-[17px] font-semibold text-[var(--ink)]">Search more sites yourself</h2>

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
              onChange={(e) => pickCity(e.target.value)}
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
            {realCities.length >= 2 && (
              <QuickChip
                active={allCities}
                onClick={() => {
                  setAllCities(true);
                  setCity(realCities[0]);
                }}
              >
                All my cities ({realCities.length})
              </QuickChip>
            )}
            {cities.map((x) => (
              <QuickChip key={`c-${x}`} active={!allCities && city.trim().toLowerCase() === x.toLowerCase()} onClick={() => pickCity(x)}>
                {x}
              </QuickChip>
            ))}
            <QuickChip active={!allCities && !city.trim()} onClick={() => pickCity("")}>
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
                <span>Hide wrong-level titles (Senior, Intern…)</span>
              </label>
              {nearbyOf(city).length > 0 && workMode !== "remote" && (
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={nearby}
                    onChange={(e) => setNearby(e.target.checked)}
                    className="h-3.5 w-3.5 accent-current"
                  />
                  <span>Nearby areas ({nearbyOf(city).slice(0, 3).join(", ")})</span>
                </label>
              )}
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
              const own = choices.added.some((x) => x.toLowerCase() === term.toLowerCase());
              return (
                <span key={term} className="inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => toggleVariant(term)}
                    aria-pressed={on}
                    className={`focus-ring rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                      on
                        ? "border-foreground/70 bg-foreground text-background"
                        : "border-border bg-surface text-muted hover:text-foreground"
                    }`}
                  >
                    {on ? `✓ ${term}` : `+ ${term}`}
                  </button>
                  {own && (
                    <button
                      type="button"
                      onClick={() => removeCustomVariant(term)}
                      aria-label={`Delete ${term}`}
                      title="Delete this title"
                      className="focus-ring ml-0.5 grid h-5 w-5 place-items-center rounded-full text-xs text-muted hover:bg-panel hover:text-foreground"
                    >
                      ×
                    </button>
                  )}
                </span>
              );
            })}
            <form onSubmit={addCustomVariant} className="inline-flex items-center gap-1">
              <input
                value={customVariant}
                onChange={(e) => setCustomVariant(e.target.value)}
                placeholder="+ Add variant"
                className="focus-ring h-7 w-32 rounded-full border border-dashed border-border bg-background px-2.5 text-xs placeholder:text-muted"
              />
            </form>
          </div>

          {suggested.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted">From jobs you saved:</span>
              {suggested.map((t) => (
                <button
                  key={`s-${t}`}
                  type="button"
                  onClick={() => addSuggested(t)}
                  className="focus-ring rounded-full border border-dashed border-border px-2.5 py-1 text-xs font-medium text-muted hover:border-foreground/40 hover:text-foreground"
                >
                  + {t}
                </button>
              ))}
            </div>
          )}

          {autoOff.length > 0 && (
            <p className="text-xs text-muted" role="status">
              Switched off <b className="font-medium text-foreground">{autoOff.join(", ")}</b>: you skipped several of
              {autoOff.length === 1 ? " its" : " their"} jobs and saved none. Switch {autoOff.length === 1 ? "it" : "them"} back on any time.
              <button type="button" onClick={() => setAutoOff([])} className="ml-1.5 font-medium text-foreground underline underline-offset-2">
                OK
              </button>
            </p>
          )}

          <p className="text-xs text-muted" aria-live="polite">
            {aiState === "loading"
              ? "Finding the titles employers use for your profile…"
              : aiTitles.length
                ? "Includes the titles employers use for your profile (worked out by AI from your roles and skills). Your switches are saved."
                : "Switch titles on or off, or add your own: your choice is saved for next time."}
          </p>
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
              className="focus-ring h-9 w-full rounded-xl border border-border bg-surface pr-3 pl-9 text-sm placeholder:text-muted"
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
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {rows.map(({ p }, i) => {
              const cv = cov(p);
              // this site's own titles first: the ones the user saved or applied to here (not ones switched off)
              const off = new Set(choices.removed.map((x) => x.toLowerCase()));
              const siteTitles = (usage[p.id]?.titles ?? []).filter((t) => !off.has(t.toLowerCase()));
              const siteVariants = siteTitles.length
                ? [...siteTitles, ...effectiveVariants].filter((t, i, a) => a.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i)
                : effectiveVariants;
              const precision =
                effectiveVariants.length > 0
                  ? buildPortalPrecision(p, siteTitles.length ? { ...precisionInput, variants: siteVariants } : precisionInput)
                  : null;
              const href = precision?.url || p.home;
              const done = checked.has(p.id);
              const showQ = expandedQueries.has(p.id);
              const hasPrecisionQuery = p.tier === "precision" && !!precision?.query;

              return (
                <article
                  key={p.id}
                  className={`card flex flex-col justify-between gap-3.5 p-4 transition sm:p-5 ${
                    done ? "opacity-75" : ""
                  } ${i >= PHONE_ROWS && !allRows ? "max-md:hidden" : ""}`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white"
                          style={{ backgroundColor: p.color || "var(--deep)" }}
                          aria-hidden
                        >
                          {p.logo || p.name.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <h3 className={`truncate text-sm font-semibold ${done ? "line-through text-muted" : ""}`}>
                            {p.name}
                          </h3>
                          <p className="mt-0.5 line-clamp-2 text-xs text-muted">{p.note}</p>
                          {usage[p.id]?.searches ? (
                            <p
                              className={`mt-1 text-[11.5px] font-semibold ${
                                (usage[p.id].results_match ?? 0) >= 60 ? "text-[var(--gdark)]" : "text-muted"
                              }`}
                              title="From the match % the extension showed on your search pages here, last 30 days"
                            >
                              Your searches here: {usage[p.id].results_match}% avg match · {usage[p.id].results_good} of{" "}
                              {usage[p.id].results_cards} jobs strong ({usage[p.id].searches} search{usage[p.id].searches === 1 ? "" : "es"})
                            </p>
                          ) : null}
                          {usage[p.id] && usage[p.id].saved > 0 && (
                            <p className="mt-1 text-[11.5px] font-semibold text-[var(--gdark)]">
                              You saved {usage[p.id].saved} here
                              {usage[p.id].applied ? ` · applied to ${usage[p.id].applied}` : ""}
                              {usage[p.id].avg_score !== null ? ` · avg match ${usage[p.id].avg_score}%` : ""}
                              {siteTitles.length > 0 && p.tier === "precision" ? ` · searches “${siteTitles[0]}” first` : ""}
                            </p>
                          )}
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
                        <span className="text-[11px] text-muted">Also open:</span>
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
        {rows.length > PHONE_ROWS && !allRows && (
          <button type="button" onClick={() => setAllRows(true)} className={buttonClass("secondary", "md", "w-full md:hidden")}>
            Show all {rows.length} sites
          </button>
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
