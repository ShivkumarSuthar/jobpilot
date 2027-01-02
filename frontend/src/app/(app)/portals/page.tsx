"use client";

import { ArrowUpRight, Check, Copy, MoreHorizontal } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { SourcesCard } from "@/components/SourcesCard";
import { inputCls } from "@/components/AuthForm";
import { useToast } from "@/components/Toast";
import { buttonClass, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import type { PortalUsage } from "@/lib/types";
import {
  ALL_PORTALS,
  buildPortalPrecision,
  nearbyOf,
  effectiveCoverage,
  expandRoleVariants,
  type ActiveFeeds,
  type FreshnessDays,
  type Portal,
  type SearchMode,
  type WorkMode,
} from "@/lib/portals";
import { Select } from "@/components/Select";
import { useUrlParam } from "@/lib/useUrlParam";

// Two parts: what we search for the user (the band, SourcesCard) and the sites they open themselves, each link
// carrying their titles, cities and dates.
const SEARCH_MODES: readonly SearchMode[] = ["all", "focused"];
const WORK_MODES: readonly WorkMode[] = ["any", "remote", "hybrid"];

/** The sites shown first; the rest come with "Show more". Four rows of three. */
const FIRST = 12;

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
  // one box, several cities with commas between them
  const [cityText, setCityText] = useState("");
  const [freshnessDays, setFreshnessDays] = useState<FreshnessDays>(7);
  const [workMode, setWorkMode] = useUrlParam<WorkMode>("work", "any", WORK_MODES);
  const [mode, setMode] = useUrlParam<SearchMode>("mode", "all", SEARCH_MODES);
  const [excludeNoise, setExcludeNoise] = useState(false);
  const [useExperienceFilter, setUseExperienceFilter] = useState(false);

  const [allVariants, setAllVariants] = useState<string[]>([]);
  const [activeVariants, setActiveVariants] = useState<Set<string>>(new Set());
  const [customVariant, setCustomVariant] = useState("");

  const [filters, setFilters] = useState(false);
  const [nameQuery, setNameQuery] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [openRow, setOpenRow] = useState<string | null>(null);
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
  const places = useMemo(() => cityText.split(",").map((c) => c.trim()).filter(Boolean), [cityText]);
  const city = places[0] ?? "";

  useEffect(() => {
    setChecked(loadChecked());
    api
      .config()
      .then((cfg) => {
        const kList = (cfg.search.keywords || []).filter(Boolean);
        const cList = (cfg.search.locations || []).filter(Boolean);
        const skills = (cfg.search.skills || []).filter(Boolean);
        const firstKw = kList[0] || cfg.search.title_must_include?.[0] || skills[0] || "";
        const real = cList.filter((c) => c.trim() && c.trim().toLowerCase() !== "remote");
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
        setCityText((v) => v || (real.length ? real.join(", ") : cList[0] || ""));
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

  // a press anywhere else closes the row that is open
  useEffect(() => {
    if (!openRow) return;
    const close = (e: PointerEvent) => !(e.target as Element).closest?.(`[data-site="${openRow}"]`) && setOpenRow(null);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [openRow]);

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

  async function copyQuery(id: string, text: string, says = "Search copied. Paste it in the site's search box.") {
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
    toast(says, "success");
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  }

  const cov = useCallback((p: Portal) => effectiveCoverage(p, active), [active]);
  const effectiveVariants = useMemo(() => {
    const selected = allVariants.filter((v) => activeVariants.has(v));
    if (selected.length > 0) return selected;
    return kw.trim() ? [kw.trim()] : [];
  }, [allVariants, activeVariants, kw]);

  // every site we don't read ourselves (those are in the band above)
  const mine = useMemo(() => ALL_PORTALS.filter((p) => cov(p) !== "in"), [cov]);
  const rows = useMemo(() => {
    const q = nameQuery.trim().toLowerCase();
    return mine
      .filter((p) => !q || p.name.toLowerCase().includes(q) || p.short.toLowerCase().includes(q))
      // the sites that have worked for this user first: most applied, then the best results from their searches
      // there (match % the extension saw), then best average match of saved jobs, then most saved
      .sort((a, b) => {
        const ua = usage[a.id], ub = usage[b.id];
        if (!ua && !ub) return 0;
        if (!ua || !ub) return ua ? -1 : 1;
        return (
          ub.applied - ua.applied ||
          (ub.results_match ?? 0) - (ua.results_match ?? 0) ||
          (ub.avg_score ?? 0) - (ua.avg_score ?? 0) ||
          ub.saved - ua.saved
        );
      });
  }, [mine, nameQuery, usage]);
  const shown = allRows || nameQuery.trim() ? rows : rows.slice(0, FIRST);
  const doneCount = mine.filter((p) => checked.has(p.id)).length;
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
      cities: places.length > 1 ? places : [],
    }),
    [
      nearby,
      places,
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

  const off = new Set(choices.removed.map((x) => x.toLowerCase()));
  const check = "inline-flex min-h-8 cursor-pointer items-center gap-2 text-[13px]";

  function row(p: Portal) {
    // this site's own titles first: the ones the user saved or applied to here (not ones switched off)
    const u = usage[p.id];
    const siteTitles = (u?.titles ?? []).filter((t) => !off.has(t.toLowerCase()));
    const variants = [...siteTitles, ...effectiveVariants].filter((t, i, a) => a.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i);
    const found = effectiveVariants.length > 0 ? buildPortalPrecision(p, { ...precisionInput, variants }) : null;
    const query = p.tier === "precision" ? found?.query : "";
    const done = checked.has(p.id);
    const more = openRow === p.id;
    const opened = () => mark(p.id, true);
    return (
      <li
        key={p.id}
        data-site={p.id}
        className="relative min-w-0 border-t border-border"
        onBlur={(e) => more && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpenRow(null)}
        onKeyDown={(e) => more && e.key === "Escape" && setOpenRow(null)}
      >
        <div className="group flex min-h-[68px] items-center gap-3">
          <a
            href={found?.url || p.home}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              opened();
              // Naukri's link takes one title; its search box takes them all
              if (p.id === "naukri" && query) void copyQuery(p.id, query, "Your titles are copied. Paste them in Naukri's search box.");
            }}
            className="focus-ring flex min-w-0 flex-1 items-center gap-3 rounded-[12px] py-2"
          >
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] text-[12px] font-bold text-white"
              style={{ backgroundColor: p.color || "var(--deep)" }}
              aria-hidden="true"
            >
              {p.logo || p.name.slice(0, 2).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold group-hover:underline">{p.name}</span>
              <span className="block truncate text-[13px] text-muted">
                {done ? (
                  <span className="inline-flex items-center gap-1 text-success">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" /> Opened today
                  </span>
                ) : u?.saved ? (
                  `You saved ${u.saved} here${u.applied ? `, applied to ${u.applied}` : ""}`
                ) : (
                  p.short
                )}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-0.5 text-[13px] font-semibold">
              Open <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </a>
          <button
            type="button"
            onClick={() => setOpenRow(more ? null : p.id)}
            aria-expanded={more}
            aria-label={`More for ${p.name}`}
            className="focus-ring -ml-2 grid h-9 w-8 shrink-0 place-items-center rounded-[8px] text-muted hover:bg-surface-2 hover:text-foreground"
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {more && (
          // over the rows under it, so nothing on the page moves
          <div className="absolute inset-x-0 top-[calc(100%-4px)] z-20 space-y-3 rounded-[16px] border border-border bg-surface p-4 text-[13px] shadow-[var(--shadow-lg)]">
            {(done || !!u?.saved) && <p className="text-muted">{p.short}</p>}
            {u?.searches ? (
              <p>
                Your searches here: {u.results_match}% average match, {u.results_good} of {u.results_cards} jobs strong
              </p>
            ) : null}
            {found?.variantLinks && found.variantLinks.length > 0 && (
              <p className="flex flex-wrap gap-x-4 gap-y-1">
                {found.variantLinks.map((v) => (
                  <a key={v.label} href={v.url} target="_blank" rel="noopener noreferrer" onClick={opened} className="focus-ring rounded font-semibold hover:underline">
                    {v.label} ↗
                  </a>
                ))}
              </p>
            )}
            {query && p.id !== "naukri" && <p className="text-[12px] break-words text-muted select-all">{query}</p>}
            <div className="flex flex-wrap items-center gap-2">
              {query && (
                <button type="button" onClick={() => copyQuery(p.id, query)} className={buttonClass("secondary", "sm")}>
                  {copiedId === p.id ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === p.id ? "Copied" : "Copy search"}
                </button>
              )}
              <button type="button" onClick={() => mark(p.id, !done)} className={buttonClass("ghost", "sm")}>
                {done ? "Not opened yet" : "Mark as opened"}
              </button>
            </div>
          </div>
        )}
      </li>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Job sources" subtitle="We search for you every day. The sites below you open yourself." />

      <SourcesCard />

      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-[16px] font-semibold">Check yourself</h2>
          <p className="text-[13px] text-muted tabular-nums">
            {doneCount} of {mine.length} opened today
            {doneCount > 0 && (
              <button type="button" onClick={() => (setChecked(new Set()), saveChecked(new Set()))} className="focus-ring ml-2 rounded font-semibold text-foreground hover:underline">
                Reset
              </button>
            )}
          </p>
        </div>

        <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.8fr)_auto]">
          <input value={kw} onChange={(e) => applyPrimaryRole(e.target.value)} placeholder="Role, like React Developer" aria-label="Role" className={inputCls} list="portal-kw" />
          <datalist id="portal-kw">
            {keywords.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <input
            value={cityText}
            onChange={(e) => setCityText(e.target.value)}
            placeholder="Anywhere in India"
            aria-label="Cities, with commas between them"
            className={inputCls}
            list="portal-city"
          />
          <datalist id="portal-city">
            {cities.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <Select
            value={freshnessDays}
            onChange={(e) => setFreshnessDays(Number(e.target.value) as FreshnessDays)}
            aria-label="Posted within"
            className={inputCls}
          >
            <option value={1}>Last 24 hours</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </Select>
          <button type="button" onClick={() => setFilters((v) => !v)} aria-expanded={filters} className={buttonClass("ghost", "md")}>
            {filters ? "Fewer filters" : "More filters"}
          </button>
        </div>

        {!filters && effectiveVariants.length > 1 && (
          <p className="mt-2.5 truncate text-[13px] text-muted" title={effectiveVariants.join(", ")}>
            Searches for {effectiveVariants.join(", ")}
          </p>
        )}

        {filters && (
          <div className="mt-4 space-y-4 border-t border-border pt-4">
            <div>
              <p className="text-[13px] font-semibold">Job titles in this search</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {allVariants.map((term) => {
                  const on = activeVariants.has(term);
                  const own = choices.added.some((x) => x.toLowerCase() === term.toLowerCase());
                  return (
                    <span key={term} className="inline-flex items-center">
                      <button
                        type="button"
                        onClick={() => toggleVariant(term)}
                        aria-pressed={on}
                        className={`focus-ring rounded-full border px-3 py-1.5 text-[13px] font-medium transition ${
                          on ? "border-transparent bg-[var(--deep)] text-white" : "border-border text-muted hover:text-foreground"
                        }`}
                      >
                        {term}
                      </button>
                      {own && (
                        <button
                          type="button"
                          onClick={() => removeCustomVariant(term)}
                          aria-label={`Delete ${term}`}
                          className="focus-ring ml-0.5 grid h-7 w-6 place-items-center rounded-full text-[13px] text-muted hover:text-foreground"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  );
                })}
                {suggested.map((t) => (
                  <button
                    key={`s-${t}`}
                    type="button"
                    onClick={() => addSuggested(t)}
                    title="From jobs you saved"
                    className="focus-ring rounded-full border border-dashed border-border-strong px-3 py-1.5 text-[13px] font-medium text-muted hover:text-foreground"
                  >
                    + {t}
                  </button>
                ))}
                <form onSubmit={addCustomVariant}>
                  <input
                    value={customVariant}
                    onChange={(e) => setCustomVariant(e.target.value)}
                    placeholder="Add a title"
                    aria-label="Add a title"
                    className="focus-ring h-[34px] w-36 rounded-full border border-dashed border-border-strong bg-transparent px-3 text-[13px] placeholder:text-muted"
                  />
                </form>
              </div>
              {autoOff.length > 0 && (
                <p className="mt-2 text-[13px] text-muted" role="status">
                  Switched off <b className="font-semibold text-foreground">{autoOff.join(", ")}</b>: you skipped several of
                  {autoOff.length === 1 ? " its" : " their"} jobs and saved none. Press {autoOff.length === 1 ? "it" : "them"} to switch back on.
                  <button type="button" onClick={() => setAutoOff([])} className="focus-ring ml-1.5 rounded font-semibold text-foreground hover:underline">
                    OK
                  </button>
                </p>
              )}
              {aiState === "loading" && (
                <p className="mt-2 text-[13px] text-muted" aria-live="polite">
                  Finding the titles employers use for your profile…
                </p>
              )}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:max-w-[620px]">
              <Select value={workMode} onChange={(e) => setWorkMode(e.target.value as WorkMode)} aria-label="Work mode" className={inputCls}>
                <option value="any">Office, hybrid or remote</option>
                <option value="remote">Remote only</option>
                <option value="hybrid">Hybrid</option>
              </Select>
              <Select value={mode} onChange={(e) => setMode(e.target.value as SearchMode)} aria-label="How many results" className={inputCls}>
                <option value="all">Every job with these titles</option>
                <option value="focused">Only jobs that name my skills too</option>
              </Select>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <label className={check}>
                <input type="checkbox" checked={excludeNoise} onChange={(e) => setExcludeNoise(e.target.checked)} className="h-4 w-4 accent-current" />
                Hide wrong-level titles (Senior, Intern…)
              </label>
              {nearbyOf(city).length > 0 && workMode !== "remote" && (
                <label className={check}>
                  <input type="checkbox" checked={nearby} onChange={(e) => setNearby(e.target.checked)} className="h-4 w-4 accent-current" />
                  Nearby areas ({nearbyOf(city).slice(0, 3).join(", ")})
                </label>
              )}
              {typeof experienceYears === "number" && (
                <label className={check}>
                  <input type="checkbox" checked={useExperienceFilter} onChange={(e) => setUseExperienceFilter(e.target.checked)} className="h-4 w-4 accent-current" />
                  Match my experience ({experienceYears} {experienceYears === 1 ? "year" : "years"})
                </label>
              )}
            </div>
          </div>
        )}

        {allRows && (
          <input
            value={nameQuery}
            onChange={(e) => setNameQuery(e.target.value)}
            placeholder="Find a site"
            aria-label="Find a site"
            className={`${inputCls} mt-4 sm:max-w-[280px]`}
          />
        )}
        <ul className="mt-4 grid grid-cols-1 items-start gap-x-7 md:grid-cols-2 xl:grid-cols-3">{shown.map(row)}</ul>
        {rows.length === 0 && <p className="border-t border-border py-6 text-center text-[14px] text-muted">No site with that name.</p>}
        {mine.length > FIRST && !nameQuery.trim() && (
          <div className="border-t border-border pt-3 text-center">
            <button type="button" onClick={() => setAllRows((v) => !v)} className={buttonClass("ghost", "sm")}>
              {allRows ? "Show fewer sites" : `Show ${mine.length - FIRST} more sites`}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
