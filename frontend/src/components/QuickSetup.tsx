"use client";

import { ArrowRight, Check, CloudUpload, FileText, MapPin, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import type { AppConfig, Stats } from "@/lib/types";
import { useToast } from "./Toast";
import { Button, Card } from "./ui";

/**
 * Inline 2-step onboarding shown on the Dashboard until the user has uploaded
 * a resume and confirmed their job-search role & cities.
 */
const ROLE_CHIPS = ["Frontend Developer", "Backend Developer", "Full Stack Developer", "Data Analyst", "Product Manager", "UI/UX Designer"];
const CITY_CHIPS = ["Bengaluru", "Pune", "Hyderabad", "Delhi NCR", "Mumbai"];

export function QuickSetup({
  stats,
  config,
  onDone,
  onSearchReady,
}: {
  stats: Stats;
  config: AppConfig;
  onDone: () => void;
  /** Called once the search settings are saved, to start the first search right away. */
  onSearchReady?: () => void;
}) {
  const [uploading, setUploading] = useState(false);
  const [pasteMode, setPasteMode] = useState(false);
  const [pastedText, setPastedText] = useState("");
  const [saving, setSaving] = useState(false);
  const [keywordsText, setKeywordsText] = useState(config.search.keywords.join(", "));
  const [citiesText, setCitiesText] = useState(config.search.locations.join(", "));
  const [remoteOk, setRemoteOk] = useState(config.search.remote_ok);
  const [fromResume, setFromResume] = useState(!!config.meta?.from_resume);
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const step1Done = stats.resume_found;
  const step2Done = stats.search_reviewed;
  const completed = Number(step1Done) + Number(step2Done);

  async function handleUpload(file: File) {
    setUploading(true);
    try {
      const res = await api.uploadResume(file);
      if (res.personalized) {
        setKeywordsText(res.personalized.keywords.join(", "));
        setFromResume(true);
        toast(`Resume read — suggested search: ${res.personalized.keywords.join(", ")}`);
      } else {
        toast("Resume uploaded");
      }
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Upload failed", "error");
    } finally {
      setUploading(false);
    }
  }

  async function handleSavePasted() {
    if (pastedText.trim().length < 50) {
      toast("Paste at least 50 characters from your resume", "error");
      return;
    }
    setUploading(true);
    try {
      const res = await api.saveResumeText(pastedText.trim());
      if (res.personalized) {
        setKeywordsText(res.personalized.keywords.join(", "));
        setFromResume(true);
        toast(`Resume saved — suggested search: ${res.personalized.keywords.join(", ")}`);
      } else {
        toast("Resume saved");
      }
      setPasteMode(false);
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save resume", "error");
    } finally {
      setUploading(false);
    }
  }

  async function confirmSearch() {
    const parseList = (s: string) =>
      s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);

    const keywords = parseList(keywordsText);
    const locations = parseList(citiesText);
    if (keywords.length === 0) {
      toast("Add at least one job role or keyword", "error");
      return;
    }

    setSaving(true);
    try {
      const fresh = await api.config();
      await api.saveConfig({
        ...fresh,
        search: {
          ...fresh.search,
          keywords,
          locations,
          remote_ok: remoteOk,
        },
      });
      onDone();
      // A new account had no jobs until the next morning's run: start the first search now.
      if (onSearchReady) onSearchReady();
      else toast("Search preferences saved — you're ready to find jobs");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not save search settings", "error");
    } finally {
      setSaving(false);
    }
  }

  function toggleChip(current: string, item: string, setter: (v: string) => void) {
    const list = current
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const exists = list.some((x) => x.toLowerCase() === item.toLowerCase());
    const next = exists ? list.filter((x) => x.toLowerCase() !== item.toLowerCase()) : [...list, item];
    setter(next.join(", "));
  }

  return (
    <Card className="border-2 !border-foreground/15">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
            <Sparkles className="h-3.5 w-3.5" /> Quick setup · {completed} of 2 done
          </span>
          <h2 className="mt-1 text-lg font-semibold tracking-tight">Get ready in two quick steps</h2>
        </div>
        <div className="h-2 w-28 rounded-full bg-surface-2">
          <div
            className="gradient-accent h-2 rounded-full transition-all"
            style={{ width: `${(completed / 2) * 100}%` }}
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Step 1: Resume */}
        <div
          className={`rounded-[12px] border p-4 transition ${
            step1Done ? "border-border bg-surface-2/50" : "border-foreground/30 bg-surface"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                  step1Done ? "bg-success-soft text-success" : "bg-surface-2 text-foreground"
                }`}
              >
                {step1Done ? <Check className="h-4 w-4" /> : "1"}
              </span>
              <span className="text-sm font-semibold">Upload your resume</span>
            </div>
            {step1Done && (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="text-xs font-medium text-muted underline hover:text-foreground"
              >
                Replace
              </button>
            )}
          </div>

          {step1Done ? (
            <p className="mt-2.5 flex items-center gap-2 text-xs text-muted">
              <FileText className="h-3.5 w-3.5 shrink-0" />
              Resume ready. ApplyAlter uses it to score jobs and tailor applications.
            </p>
          ) : pasteMode ? (
            <div className="mt-3 space-y-2.5">
              <textarea
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                rows={5}
                placeholder="Paste your resume text here..."
                className="focus-ring w-full rounded-[12px] border border-border bg-background p-2.5 text-xs leading-relaxed"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setPasteMode(false)}
                  className="text-xs font-medium text-muted hover:text-foreground"
                >
                  Upload file instead
                </button>
                <Button variant="primary" size="sm" loading={uploading} onClick={handleSavePasted}>
                  Save resume
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="flex w-full cursor-pointer flex-col items-center rounded-[12px] border-2 border-dashed border-border px-4 py-5 text-center transition hover:border-foreground/50 hover:bg-surface-2"
              >
                <CloudUpload className={`mb-2 h-6 w-6 ${uploading ? "animate-bounce" : ""}`} />
                <span className="text-sm font-medium">{uploading ? "Reading resume..." : "Click to upload PDF, Word, TXT or MD"}</span>
                <span className="mt-0.5 text-xs text-muted">Auto-fills your role, skills &amp; experience</span>
              </button>
              <button
                type="button"
                onClick={() => setPasteMode(true)}
                className="w-full text-center text-xs font-medium text-muted hover:text-foreground"
              >
                Or paste resume text directly
              </button>
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt,.md"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Cleared at once so picking the same file again (after a failed upload) still fires onChange.
              e.target.value = "";
              if (file) void handleUpload(file);
            }}
          />
        </div>

        {/* Step 2: Role & Cities */}
        <div
          className={`rounded-[12px] border p-4 transition ${
            step2Done ? "border-border bg-surface-2/50" : "border-foreground/30 bg-surface"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                  step2Done ? "bg-success-soft text-success" : "bg-surface-2 text-foreground"
                }`}
              >
                {step2Done ? <Check className="h-4 w-4" /> : "2"}
              </span>
              <span className="text-sm font-semibold">Confirm what to search</span>
            </div>
            <Link href="/settings" className="text-xs font-medium text-muted underline hover:text-foreground">
              All options
            </Link>
          </div>

          {step2Done ? (
            <p className="mt-2.5 text-xs text-muted">
              Searching for <b>{config.search.keywords.join(", ")}</b>
              {config.search.locations.length > 0 ? ` in ${config.search.locations.join(", ")}` : ""}
              {config.search.remote_ok ? " + remote" : ""}.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {fromResume && (
                <p className="text-xs text-muted">Pre-filled from your resume — adjust if needed:</p>
              )}
              {/* A div, not a label: a label around the chips sends a click on the caption to the first chip. */}
              <div>
                <label htmlFor="qs-roles" className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Search className="h-3 w-3" /> Roles / keywords (tap or type)
                </label>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {ROLE_CHIPS.map((role) => {
                    const active = keywordsText.toLowerCase().includes(role.toLowerCase());
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => toggleChip(keywordsText, role, setKeywordsText)}
                        className={`rounded-full border px-2.5 py-0.5 text-[12px] font-semibold transition ${
                          active
                            ? "border-[var(--green)] bg-[var(--green)] text-white"
                            : "border-border bg-surface text-muted hover:text-foreground"
                        }`}
                      >
                        {role.replace(" Developer", "").replace(" Manager", " Mgr")}
                      </button>
                    );
                  })}
                </div>
                <input
                  id="qs-roles"
                  value={keywordsText}
                  onChange={(e) => setKeywordsText(e.target.value)}
                  placeholder="e.g. frontend developer, data analyst"
                  className="focus-ring h-9 w-full rounded-[8px] border border-border bg-background px-3 text-sm"
                />
              </div>
              <div>
                <label htmlFor="qs-cities" className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <MapPin className="h-3 w-3" /> Cities (tap or type)
                </label>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {CITY_CHIPS.map((city) => {
                    const active = citiesText.toLowerCase().includes(city.toLowerCase());
                    return (
                      <button
                        key={city}
                        type="button"
                        onClick={() => toggleChip(citiesText, city, setCitiesText)}
                        className={`rounded-full border px-2.5 py-0.5 text-[12px] font-semibold transition ${
                          active
                            ? "border-[var(--deep)] bg-[var(--deep)] text-white"
                            : "border-border bg-surface text-muted hover:text-foreground"
                        }`}
                      >
                        {city}
                      </button>
                    );
                  })}
                </div>
                <input
                  id="qs-cities"
                  value={citiesText}
                  onChange={(e) => setCitiesText(e.target.value)}
                  placeholder="e.g. Jaipur, Pune (empty = anywhere)"
                  className="focus-ring h-9 w-full rounded-[8px] border border-border bg-background px-3 text-sm"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="flex cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={remoteOk}
                    onChange={(e) => setRemoteOk(e.target.checked)}
                    className="accent-current"
                  />
                  Include remote jobs
                </label>
                <Button variant="primary" size="sm" onClick={confirmSearch} loading={saving}>
                  Show my jobs <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {!stats.ai_key_set && stats.ai_billing !== "platform" && (
        <p className="mt-4 text-xs text-muted">
          AI fit scoring and tailored resumes turn on once the site admin adds an AI key.
        </p>
      )}
    </Card>
  );
}
