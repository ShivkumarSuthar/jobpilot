"use client";

import { Check, ExternalLink, Globe, Plus, RotateCcw, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertImport } from "@/components/AlertImport";
import { inputCls } from "@/components/AuthForm";
import { buttonClass, Card, Chip, PageHeader, SectionTitle } from "@/components/ui";
import { api } from "@/lib/api";
import { ALL_PORTALS, PORTAL_GROUPS, type Coverage, type Portal } from "@/lib/portals";

/* Every job site in one place: each search opens with the user's keyword and city filled in, and a
   per-day checklist (this browser only) shows which sites haven't been checked yet today. */

const COVERAGE: Record<Coverage, { label: string; tone: "good" | "neutral" | "bad" }> = {
  in: { label: "In JobPilot", tone: "good" },
  partly: { label: "Partly in JobPilot", tone: "neutral" },
  no: { label: "Not in JobPilot", tone: "bad" },
};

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
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());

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

  const mustCheck = useMemo(() => ALL_PORTALS.filter((p) => p.coverage !== "in"), []);
  const done = mustCheck.filter((p) => checked.has(p.id)).length;
  const k = kw.trim();
  const c = city.trim();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Job portals"
        subtitle="Every place jobs get posted. JobPilot can't fetch all of them, so check the rest here."
        actions={
          <Link href="/jobs?add=1" className={buttonClass("primary", "sm")}>
            <Plus className="h-4 w-4" /> Found one? Add it
          </Link>
        }
      />

      <AlertImport />

      <Card>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted">Search for</span>
            <input
              value={kw}
              onChange={(e) => setKw(e.target.value)}
              placeholder="e.g. react developer"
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
            <span className="mb-1.5 block text-xs font-medium text-muted">City (leave empty for anywhere)</span>
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Bangalore"
              className={inputCls}
              list="portal-city"
            />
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

        <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 sm:flex-1">
            <p className="text-sm font-medium">
              Checked today: {done} of {mustCheck.length}
              <span className="font-normal text-muted"> sites JobPilot doesn&apos;t fully cover</span>
            </p>
            <div className="mt-2 h-1.5 max-w-sm overflow-hidden rounded-full bg-surface-2">
              <div
                className="h-full rounded-full bg-foreground transition-all"
                style={{ width: `${mustCheck.length ? (done / mustCheck.length) * 100 : 0}%` }}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={onlyMissing}
                onChange={(e) => setOnlyMissing(e.target.checked)}
                className="h-4 w-4 accent-current"
              />
              Hide sites already in JobPilot
            </label>
            {checked.size > 0 && (
              <button
                onClick={() => (setChecked(new Set()), saveChecked(new Set()))}
                className={buttonClass("ghost", "sm")}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
            )}
          </div>
        </div>
      </Card>

      {PORTAL_GROUPS.map((g) => {
        const list = onlyMissing ? g.portals.filter((p) => p.coverage !== "in") : g.portals;
        if (!list.length) return null;
        return (
          <Card key={g.id}>
            <SectionTitle icon={<Globe className="h-4 w-4" />}>{g.title}</SectionTitle>
            <p className="-mt-2 mb-3 text-sm text-muted">{g.hint}</p>
            <ul className="divide-y divide-border">
              {list.map((p) => (
                <PortalRow
                  key={p.id}
                  p={p}
                  kw={k}
                  city={c}
                  checked={checked.has(p.id)}
                  onCheck={(on) => mark(p.id, on)}
                />
              ))}
            </ul>
          </Card>
        );
      })}

      <p className="text-xs text-muted">
        The checklist resets every day and is saved only in this browser. Links open the sites themselves;
        JobPilot doesn&apos;t log in to them or copy their listings.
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

function PortalRow({
  p,
  kw,
  city,
  checked,
  onCheck,
}: {
  p: Portal;
  kw: string;
  city: string;
  checked: boolean;
  onCheck: (on: boolean) => void;
}) {
  const canSearch = !!(p.search && kw);
  const href = canSearch ? p.search!(kw, city) : p.home;
  const cov = COVERAGE[p.coverage];
  return (
    <li className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center">
      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onCheck(e.target.checked)}
          className="mt-1 h-4 w-4 shrink-0 accent-current"
          aria-label={`Checked ${p.name} today`}
        />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className={`text-sm font-semibold ${checked ? "text-muted line-through" : ""}`}>{p.name}</span>
            <Chip tone={cov.tone}>{cov.label}</Chip>
          </span>
          <span className="mt-0.5 block text-sm text-muted">{p.note}</span>
        </span>
      </label>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => onCheck(true)}
        className={`${buttonClass(p.coverage === "no" ? "primary" : "secondary", "sm")} shrink-0 self-start sm:self-center`}
      >
        {canSearch ? <Search className="h-3.5 w-3.5" /> : <ExternalLink className="h-3.5 w-3.5" />}
        {canSearch ? "Search" : "Open"}
        {checked && <Check className="h-3.5 w-3.5" />}
      </a>
    </li>
  );
}
