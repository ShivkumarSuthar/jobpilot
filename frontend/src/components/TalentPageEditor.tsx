"use client";

import { Copy, ExternalLink, Github, Globe, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useToast } from "@/components/Toast";
import { Button, Card, ErrorBox, SectionTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { SITE_URL } from "@/lib/site";
import type { TalentOwnerView, TalentSettings } from "@/lib/types";

const MAX_PROJECTS = 4;
const field = "focus-ring w-full rounded-[12px] border border-border bg-background px-3 text-sm";

/** Get found: the opt-in public talent page. Private until "Publish"; Google may list it only with "Let search
 *  engines find it". Everything on it is backed by the resume (the server checks project cards and skills). */
export function TalentPageEditor({ onlyIfPublished = false }: { onlyIfPublished?: boolean } = {}) {
  const [view, setView] = useState<TalentOwnerView | null>(null);
  const [s, setS] = useState<TalentSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api
      .talent()
      .then((v) => {
        setView(v);
        setS({ ...v.settings, github: v.settings.github || v.suggest.github });
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : "Couldn't load"));
  }, []);

  // Parked feature: shown only to someone whose page is already live, so they can still edit or unpublish it.
  // Checked against what the server has saved (view), not the form, so unticking "Publish" keeps the card open.
  if (onlyIfPublished && (loadError || !view || !view.settings.published)) return null;
  if (loadError) {
    return (
      <Card>
        <SectionTitle icon={<Globe className="h-4 w-4" />}>Your talent page</SectionTitle>
        <p className="text-sm text-muted">{loadError}</p>
      </Card>
    );
  }
  if (!view || !s) {
    return (
      <Card>
        <Skeleton className="h-40 w-full" />
      </Card>
    );
  }

  const url = `${SITE_URL}/talent/${view.settings.slug}`;
  const set = (patch: Partial<TalentSettings>) => setS((prev) => (prev ? { ...prev, ...patch } : prev));
  const setProject = (i: number, patch: Partial<TalentSettings["projects"][number]>) =>
    set({ projects: s.projects.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  async function save(next: TalentSettings = s!) {
    setSaving(true);
    setError(null);
    try {
      const v = await api.saveTalent(next);
      setView(v);
      setS({ ...v.settings, github: v.settings.github || next.github });
      toast(v.settings.published ? "Talent page saved and live" : "Saved (not published)");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  async function sync() {
    if (!s?.github) return;
    setSyncing(true);
    setError(null);
    try {
      const r = await api.syncGithub(s.github);
      toast(`${r.repos.length} public repo${r.repos.length === 1 ? "" : "s"} found`);
      await save({ ...s });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reach GitHub");
    } finally {
      setSyncing(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied");
    } catch {
      toast("Couldn't copy the link", "error");
    }
  }

  const unusedAchievements = view.suggest.achievements.filter((a) => !s.projects.some((p) => p.text === a));
  const repos = view.preview.github?.repos ?? [];

  return (
    <Card>
      <SectionTitle
        icon={<Globe className="h-4 w-4" />}
        aside={
          view.settings.published ? (
            <span className="rounded-full bg-[var(--mint)] px-2.5 py-0.5 text-xs font-bold text-[var(--gdark)]">
              Live · {view.views} view{view.views === 1 ? "" : "s"}
            </span>
          ) : (
            <span className="rounded-full bg-[var(--surface-2)] px-2.5 py-0.5 text-xs font-bold text-muted dark:bg-[var(--surface-2)]">
              Private
            </span>
          )
        }
      >
        Your talent page
      </SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        One link with your role, skills and real proof of work, to put in emails, LinkedIn and your GitHub bio.
        Recruiters message you through a form: your email is never shown. Nothing is public until you publish.
      </p>

      <div className="space-y-5">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">Page address</span>
          <div className="flex items-center overflow-hidden rounded-[12px] border border-border bg-background">
            <span className="shrink-0 pl-3 text-sm text-muted">{SITE_URL.replace(/^https?:\/\//, "")}/talent/</span>
            <input
              value={s.slug}
              maxLength={40}
              onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
              className="focus-ring h-10 min-w-0 flex-1 bg-transparent pr-3 text-sm"
              aria-label="Page address"
            />
          </div>
        </label>

        <div className="rounded-[12px] bg-[var(--off)] p-3 text-sm">
          <p className="font-semibold">{view.preview.name}</p>
          <p className="text-muted">
            {[view.preview.role, view.preview.experience, view.preview.city, view.preview.notice].filter(Boolean).join(" · ") ||
              "Add your role in Settings"}
          </p>
          <p className="mt-1 text-xs text-muted">From Settings and your Apply profile. Change them there.</p>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Skills (from your resume)</legend>
          <div className="flex flex-wrap gap-2">
            {view.suggest.skills.map((k) => {
              const on = s.skills.includes(k);
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set({ skills: on ? s.skills.filter((x) => x !== k) : [...s.skills, k] })}
                  className={`focus-ring rounded-full border px-3 py-1 text-[13px] font-semibold ${
                    on ? "border-[var(--deep)] bg-[var(--deep)] text-white" : "border-border text-muted"
                  }`}
                >
                  {k}
                </button>
              );
            })}
          </div>
        </fieldset>

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">
            About <span className="font-normal text-muted">{s.about.length}/600</span>
          </span>
          <textarea
            value={s.about}
            maxLength={600}
            rows={3}
            onChange={(e) => set({ about: e.target.value })}
            placeholder="Two or three lines: what you build and with what."
            className={`${field} py-2`}
          />
        </label>

        <div>
          <p className="mb-1.5 text-sm font-medium">Proof of work (up to {MAX_PROJECTS})</p>
          <div className="space-y-3">
            {s.projects.map((p, i) => (
              <div key={i} className="space-y-2 rounded-[12px] border border-border p-3">
                <div className="flex gap-2">
                  <input
                    value={p.title}
                    maxLength={80}
                    onChange={(e) => setProject(i, { title: e.target.value })}
                    placeholder="Project or result, e.g. Checkout rebuild"
                    className={`${field} h-9`}
                    aria-label={`Project ${i + 1} title`}
                  />
                  <button
                    type="button"
                    onClick={() => set({ projects: s.projects.filter((_, j) => j !== i) })}
                    aria-label={`Remove project ${i + 1}`}
                    className="focus-ring shrink-0 rounded-[8px] px-2 text-muted hover:text-foreground"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <textarea
                  value={p.text}
                  maxLength={400}
                  rows={2}
                  onChange={(e) => setProject(i, { text: e.target.value })}
                  placeholder="What you built and the result (with numbers from your resume)"
                  className={`${field} py-2`}
                  aria-label={`Project ${i + 1} description`}
                />
                <input
                  value={p.link}
                  maxLength={300}
                  onChange={(e) => setProject(i, { link: e.target.value })}
                  placeholder="https:// link (live demo or repo), optional"
                  className={`${field} h-9`}
                  aria-label={`Project ${i + 1} link`}
                />
              </div>
            ))}
          </div>
          {s.projects.length < MAX_PROJECTS && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => set({ projects: [...s.projects, { title: "", text: "", link: "" }] })}>
                <Plus className="h-3.5 w-3.5" /> Add project
              </Button>
              {unusedAchievements.slice(0, 2).map((a) => (
                <Button
                  key={a}
                  size="sm"
                  variant="ghost"
                  onClick={() => set({ projects: [...s.projects, { title: "", text: a, link: "" }] })}
                  title={a}
                >
                  <Plus className="h-3.5 w-3.5" /> From resume: {a.length > 38 ? `${a.slice(0, 38)}…` : a}
                </Button>
              ))}
            </div>
          )}
        </div>

        <div>
          <span className="mb-1.5 block text-sm font-medium">
            GitHub <span className="font-normal text-muted">optional · only the account your resume links to</span>
          </span>
          <div className="flex gap-2">
            <input
              value={s.github}
              maxLength={39}
              onChange={(e) => set({ github: e.target.value.trim() })}
              placeholder="username"
              className={`${field} h-10`}
              aria-label="GitHub username"
            />
            <Button loading={syncing} onClick={sync} disabled={!s.github}>
              {!syncing && <Github className="h-4 w-4" />} Sync repos
            </Button>
          </div>
          {repos.length > 0 && (
            <p className="mt-1.5 text-xs text-muted">
              {repos.length} repo{repos.length === 1 ? "" : "s"} shown: {repos.map((r) => r.name).join(", ")}
            </p>
          )}
        </div>

        <div className="space-y-2 rounded-[12px] border border-border p-3">
          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              checked={s.published}
              onChange={(e) => set({ published: e.target.checked, listed: e.target.checked ? s.listed : false })}
              className="mt-0.5 h-4 w-4 accent-[var(--deep)]"
            />
            <span>
              <span className="font-semibold">Publish my page</span>
              <span className="block text-muted">Anyone with the link can see it. Turn off any time.</span>
            </span>
          </label>
          <label className={`flex items-start gap-2.5 text-sm ${s.published ? "" : "opacity-50"}`}>
            <input
              type="checkbox"
              checked={s.listed}
              disabled={!s.published}
              onChange={(e) => set({ listed: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-[var(--deep)]"
            />
            <span>
              <span className="font-semibold">Let Google and other search engines find it</span>
              <span className="block text-muted">Off: only people you share the link with can open it.</span>
            </span>
          </label>
        </div>

        <ErrorBox message={error} onDismiss={() => setError(null)} />
        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="primary" loading={saving} onClick={() => save()}>
            Save
          </Button>
          {view.settings.published && (
            <>
              <Button onClick={copyLink}>
                <Copy className="h-4 w-4" /> Copy link
              </Button>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex items-center gap-1 text-sm font-semibold hover:underline"
              >
                Open page <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
