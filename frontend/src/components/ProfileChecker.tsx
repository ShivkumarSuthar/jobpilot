"use client";

import { Check, Lock, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { trackEvent } from "@/lib/analytics";
import { api } from "@/lib/api";
import { clearDraft, loadDraft, saveDraft, takeRunFlag } from "@/lib/toolDraft";
import type { ProfileCheck, ProfilePlatform } from "@/lib/types";
import { inputCls } from "./AuthForm";
import { Select } from "./Select";
import { ToolUnlock } from "./ToolUnlock";
import { Button, Card, ErrorBox } from "./ui";

const TOOL = "profile";
const PATH = "/linkedin-profile-checker";
type Draft = { platform: ProfilePlatform; headline: string; about: string; skills: string; role: string };

const COPY: Record<ProfilePlatform, { about: string; aboutHint: string; skillsHint: string }> = {
  linkedin: {
    about: "About section",
    aboutHint: "Paste the whole About section from your LinkedIn profile",
    skillsHint: "Your skills from the Skills section, separated by commas or one per line",
  },
  naukri: {
    about: "Profile Summary",
    aboutHint: "Paste your Profile Summary from Naukri",
    skillsHint: "Your Key Skills, separated by commas or one per line",
  },
};

/* LinkedIn / Naukri profile checker: the visitor pastes headline, About / summary and skills (nothing is fetched
   from LinkedIn or Naukri). Without an account: the score and how many top skills for the role they show; logged
   in: every check with its fix and the role's skills one by one (agent/profile_check.py). */
export function ProfileChecker({
  initialPlatform = "linkedin",
  path = PATH,
}: {
  /** /naukri-profile-checker opens with Naukri picked. */
  initialPlatform?: ProfilePlatform;
  /** The page to come back to after sign-up. */
  path?: string;
} = {}) {
  const [platform, setPlatform] = useState<ProfilePlatform>(initialPlatform);
  const [headline, setHeadline] = useState("");
  const [about, setAbout] = useState("");
  const [skills, setSkills] = useState("");
  const [role, setRole] = useState("");
  const [roles, setRoles] = useState<{ slug: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProfileCheck | null>(null);

  async function run(d: Draft) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    for (const [k, v] of Object.entries(d)) form.append(k, v);
    try {
      const r = await api.profileCheck(form);
      setResult(r);
      if (r.locked) saveDraft<Draft>(TOOL, d);
      else clearDraft(TOOL);
      trackEvent("free_tool_check", { tool: TOOL, locked: r.locked, platform: d.platform });
      setTimeout(() => document.getElementById("result")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't check the profile");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    api.profileRoles().then((r) => setRoles(r.roles)).catch(() => setRoles([]));  // the role is optional
    const d = loadDraft<Draft>(TOOL);
    if (!d) return;
    setPlatform(d.platform);
    setHeadline(d.headline);
    setAbout(d.about);
    setSkills(d.skills);
    setRole(d.role);
    if (takeRunFlag()) void run(d);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival

  const copy = COPY[platform];
  const ready = headline.trim().length >= 10 && about.trim().length >= 50;
  const failed = result ? result.total - result.passed : 0;
  const roleName = roles.find((r) => r.slug === role)?.name;

  return (
    <div className="space-y-6">
      <Card>
        <div role="radiogroup" aria-label="Which profile" className="inline-flex rounded-[12px] border border-border p-1">
          {(["linkedin", "naukri"] as const).map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={platform === p}
              onClick={() => setPlatform(p)}
              className={`rounded-[10px] px-4 py-1.5 text-sm font-medium ${platform === p ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}
            >
              {p === "linkedin" ? "LinkedIn" : "Naukri"}
            </button>
          ))}
        </div>

        <div className="mt-4 space-y-4">
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">{platform === "naukri" ? "Resume Headline" : "Headline"}</span>
            <input
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              maxLength={500}
              className={inputCls}
              placeholder="e.g. Data Analyst | SQL, Power BI, Python | Retail analytics"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">{copy.about}</span>
            <textarea
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              rows={8}
              placeholder={copy.aboutHint}
              className={`${inputCls} leading-relaxed`}
            />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">
              Skills <span className="font-normal text-muted">(recommended)</span>
            </span>
            <textarea value={skills} onChange={(e) => setSkills(e.target.value)} rows={3} placeholder={copy.skillsHint} className={inputCls} />
          </label>
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium">
              Target role <span className="font-normal text-muted">(optional: compare with recent job posts)</span>
            </span>
            <Select value={role} onChange={(e) => setRole(e.target.value)} className={inputCls} aria-label="Target role">
              <option value="">No role, just check the profile</option>
              {roles.map((r) => (
                <option key={r.slug} value={r.slug}>
                  {r.name}
                </option>
              ))}
            </Select>
          </label>
        </div>

        <ErrorBox message={error} />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" loading={busy} disabled={!ready} onClick={() => run({ platform, headline, about, skills, role })}>
            Check my profile
          </Button>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden /> Free. We never log in to your account; nothing is saved.
          </span>
        </div>
      </Card>

      {result && (
        <div id="result" className="scroll-mt-6 space-y-4">
          <Card>
            <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
              <p className="text-5xl font-bold tabular-nums">{result.score}</p>
              <p className="pb-1 text-sm text-muted">
                out of 100 · {result.passed} of {result.total} checks passed
              </p>
            </div>
            {result.role ? (
              <p className="mt-3 text-sm">
                Your profile mentions <strong>{result.role.have}</strong> of the {result.role.have + result.role.missing} skills{" "}
                {result.role.role.name} posts in India ask for most.
              </p>
            ) : (
              role && (
                <p className="mt-3 text-sm text-muted">
                  We don&apos;t have enough recent {roleName ?? "job"} posts yet to compare skills. The profile checks still apply.
                </p>
              )
            )}
          </Card>

          {result.locked ? (
            failed > 0 || (result.role?.missing ?? 0) > 0 ? (
              <ToolUnlock
                nextStep={result.next_step}
                path={path}
                title={failed > 0 ? `See the ${failed} thing${failed === 1 ? "" : "s"} to fix` : "See the skills you're missing"}
                points={[
                  "Each failed check and exactly how to fix it",
                  result.role
                    ? `Which ${result.role.role.name} skills you're missing, and how often posts ask for them`
                    : "Pick a target role to see the skills recent job posts ask for",
                ]}
              />
            ) : null
          ) : (
            <>
              <Card>
                <ul className="divide-y divide-border">
                  {result.items.map((i) => (
                    <li key={i.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                      {i.ok ? (
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-label="Passed" />
                      ) : (
                        <X className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-label="Fix this" />
                      )}
                      <div>
                        <p className="text-sm font-medium">{i.text}</p>
                        {!i.ok && <p className="mt-0.5 text-sm text-muted">{i.fix}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
              {result.role && (
                <Card>
                  <h2 className="font-semibold">Skills {result.role.role.name} posts ask for</h2>
                  <p className="mt-1 text-xs text-muted">
                    From {result.role.sample} recent job posts in India (last {result.role.window_days} days). Add only the ones you really have.
                  </p>
                  <ul className="mt-3 space-y-2">
                    {result.role.skills.map((s) => (
                      <li key={s.skill} className="flex items-center gap-3 text-sm">
                        {s.have ? (
                          <Check className="h-4 w-4 shrink-0 text-success" aria-label="In your profile" />
                        ) : (
                          <X className="h-4 w-4 shrink-0 text-danger" aria-label="Missing" />
                        )}
                        <span className="w-36 shrink-0 font-medium">{s.skill}</span>
                        <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                          <span className="block h-full rounded-full bg-accent" style={{ width: `${s.pct}%` }} />
                        </span>
                        <span className="w-12 text-right tabular-nums text-muted">{s.pct}%</span>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              <p className="text-sm text-muted">
                Next: <Link href="/profile-optimizer" className="font-medium text-foreground underline">check your live profile with the extension</Link> or{" "}
                <Link href="/ats-resume-checker" className="font-medium text-foreground underline">check your resume too</Link>.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
