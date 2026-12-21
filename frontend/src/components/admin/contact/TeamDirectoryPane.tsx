"use client";

import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Briefcase,
  Eye,
  Globe,
  GripVertical,
  Lock,
  Mail,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  UserRound,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { swalConfirm } from "@/components/Toast";
import { Button } from "@/components/ui";
import type { TeamMember } from "@/lib/types";
import { getInitials, INPUT_CLS, isFounderRole, slugifyTopicId, TEXTAREA_CLS } from "./shared";

interface TeamDirectoryPaneProps {
  team: TeamMember[];
  saving: boolean;
  onSaveTeam: (next: TeamMember[]) => Promise<boolean>;
  externalAddSignal?: number;
  onEditingChange?: (isEditing: boolean) => void;
}

const ROLE_PRESETS = [
  "Founder",
  "Co-founder",
  "Founder & CEO",
  "Co-founder & CTO",
  "Engineering",
  "Product",
  "Design",
  "Growth & Marketing",
  "Operations",
  "Advisor",
];

const AVATAR_TONES = [
  "bg-accent-soft text-accent",
  "bg-success-soft text-success",
  "bg-warning-soft text-warning",
  "bg-info-soft text-info",
];

function LinkedInLogo({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
    </svg>
  );
}

function XLogo({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function TeamDirectoryPane({
  team,
  saving,
  onSaveTeam,
  externalAddSignal = 0,
  onEditingChange,
}: TeamDirectoryPaneProps) {
  const [roleFilter, setRoleFilter] = useState<"all" | "founders" | "core">("all");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<{ mode: "new" | "edit"; index: number; draft: TeamMember } | null>(null);
  const [customRoleMode, setCustomRoleMode] = useState(false);
  const [lastSignal, setLastSignal] = useState(externalAddSignal);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const roleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    onEditingChange?.(editing !== null);
  }, [editing, onEditingChange]);

  useEffect(() => {
    return () => {
      onEditingChange?.(false);
    };
  }, [onEditingChange]);

  if (externalAddSignal !== lastSignal) {
    setLastSignal(externalAddSignal);
    setCustomRoleMode(false);
    setEditing({
      mode: "new",
      index: team.length,
      draft: {
        id: `member-${Date.now()}-${team.length + 1}`,
        name: "",
        role: "",
        bio: "",
        linkedin_url: "",
        x_url: "",
        email: "",
      },
    });
  }

  function openNew(defaultRole = "") {
    setCustomRoleMode(Boolean(defaultRole && !ROLE_PRESETS.includes(defaultRole)));
    setEditing({
      mode: "new",
      index: team.length,
      draft: {
        id: `member-${Date.now()}-${team.length + 1}`,
        name: "",
        role: defaultRole,
        bio: "",
        linkedin_url: "",
        x_url: "",
        email: "",
      },
    });
  }

  function openEdit(index: number) {
    const member = team[index];
    setCustomRoleMode(Boolean(member.role && !ROLE_PRESETS.includes(member.role)));
    setEditing({
      mode: "edit",
      index,
      draft: { ...member },
    });
  }

  function selectCustomRole() {
    if (!editing) return;
    setCustomRoleMode(true);
    if (ROLE_PRESETS.includes(editing.draft.role)) {
      setEditing({ ...editing, draft: { ...editing.draft, role: "" } });
    }
    window.setTimeout(() => roleInputRef.current?.focus(), 0);
  }

  const founderCount = useMemo(() => team.filter((m) => isFounderRole(m.role)).length, [team]);
  const socialLinked = useMemo(
    () => team.reduce((sum, m) => sum + (m.linkedin_url ? 1 : 0) + (m.x_url ? 1 : 0), 0),
    [team],
  );

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return team
      .map((member, index) => ({ member, index }))
      .filter(({ member }) => {
        if (roleFilter === "founders" && !isFounderRole(member.role)) return false;
        if (roleFilter === "core" && isFounderRole(member.role)) return false;
        if (q) {
          const hay = `${member.name} ${member.role} ${member.email || ""} ${member.bio || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [team, roleFilter, query]);

  const canDrag = roleFilter === "all" && !query.trim();

  async function moveMember(fromIdx: number, toIdx: number) {
    if (toIdx < 0 || toIdx >= team.length || fromIdx === toIdx) return;
    const next = [...team];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    await onSaveTeam(next);
  }

  async function removeMember(index: number) {
    const member = team[index];
    if (!member) return;
    const ok = await swalConfirm({
      title: "Remove team member?",
      text: `Remove ${member.name || "this member"} from the public /about#team directory?`,
      confirmText: "Remove",
    });
    if (!ok) return;
    const next = team.filter((_, i) => i !== index);
    const saved = await onSaveTeam(next);
    if (saved && editing?.index === index) setEditing(null);
  }

  async function commitDraft() {
    if (!editing) return;
    const name = editing.draft.name.trim();
    const role = editing.draft.role.trim();
    if (!name && !role) return;
    const clean: TeamMember = {
      id: slugifyTopicId(editing.draft.id || name) || `member-${editing.index + 1}`,
      name,
      role,
      bio: (editing.draft.bio || "").trim(),
      email: (editing.draft.email || "").trim(),
      linkedin_url: (editing.draft.linkedin_url || "").trim(),
      x_url: (editing.draft.x_url || "").trim(),
    };
    const next =
      editing.mode === "new"
        ? [...team, clean]
        : team.map((m, i) => (i === editing.index ? clean : m));
    const ok = await onSaveTeam(next);
    if (ok) setEditing(null);
  }

  if (editing) {
    const currentRole = editing.draft.role;
    const isPresetSelected = !customRoleMode && ROLE_PRESETS.includes(currentRole);
    const isCustomActive = customRoleMode || (Boolean(currentRole.trim()) && !ROLE_PRESETS.includes(currentRole));

    return (
      <div className="space-y-4">
        {/* Full-Page Create / Edit Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-surface px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setEditing(null)}
              disabled={saving}
              className="focus-ring inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[9px] border border-border bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-foreground hover:bg-surface-2 disabled:opacity-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Team
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-[17px] font-bold tracking-tight text-foreground">
                {editing.mode === "new"
                  ? "Add Team Member"
                  : `Edit Member — ${editing.draft.name.trim() || "Unnamed"}`}
              </h2>
              <p className="truncate text-[12px] text-muted">
                Position #{editing.index + 1} in directory · Published on <strong>/about#team</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {editing.mode === "edit" && (
              <Button
                size="sm"
                variant="danger"
                disabled={saving}
                onClick={() => removeMember(editing.index)}
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </Button>
            )}
            <Button size="sm" variant="secondary" disabled={saving} onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={saving}
              disabled={!editing.draft.name.trim() && !editing.draft.role.trim()}
              onClick={commitDraft}
            >
              <Save className="h-3.5 w-3.5" /> {editing.mode === "new" ? "Create member" : "Save changes"}
            </Button>
          </div>
        </div>

        {/* Spacious 2-Column Editor Layout */}
        <div className="grid gap-4 xl:grid-cols-[1.45fr_1fr]">
          {/* Left: Structured Form Sections */}
          <div className="space-y-4">
            <section className="rounded-[14px] border border-border bg-surface p-4 sm:p-5">
              <div className="mb-4 border-b border-border pb-3">
                <h3 className="flex items-center gap-2 text-[14px] font-bold text-foreground">
                  <UserRound className="h-4 w-4 text-accent" /> Identity &amp; Position
                </h3>
                <p className="mt-0.5 text-[12px] text-muted">
                  Pick a quick position suggestion or write any custom role/title — it appears verbatim on /about#team.
                </p>
              </div>

              <div className="space-y-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-semibold text-foreground">
                    Full name <span className="text-accent">*</span>
                  </span>
                  <input
                    autoFocus
                    className={INPUT_CLS}
                    value={editing.draft.name}
                    maxLength={80}
                    placeholder="e.g. Shivkumar Suthar"
                    onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, name: e.target.value } })}
                  />
                </label>

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[12px] font-semibold text-foreground">
                      <Briefcase className="h-3.5 w-3.5 text-muted" /> Position / Role{" "}
                      <span className="text-accent">*</span>
                    </span>
                    <span className="text-[11px] font-medium text-muted">
                      {isCustomActive ? "Custom position active" : isPresetSelected ? "Preset selected" : "Any title allowed"}
                    </span>
                  </div>

                  {/* Quick Suggestions + Explicit Custom Option */}
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Position suggestions">
                    {ROLE_PRESETS.map((preset) => {
                      const active = !customRoleMode && currentRole === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setCustomRoleMode(false);
                            setEditing({ ...editing, draft: { ...editing.draft, role: preset } });
                          }}
                          className={`focus-ring rounded-[7px] border px-2.5 py-1 text-[11.5px] font-semibold transition ${
                            active
                              ? "border-accent bg-accent-soft text-accent"
                              : "border-border bg-background/60 text-muted hover:border-[var(--border-strong)] hover:text-foreground"
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={selectCustomRole}
                      className={`focus-ring inline-flex items-center gap-1 rounded-[7px] border border-dashed px-2.5 py-1 text-[11.5px] font-semibold transition ${
                        isCustomActive
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-accent/60 bg-surface text-accent hover:bg-accent-soft/60"
                      }`}
                    >
                      <Plus className="h-3 w-3" /> Custom position
                    </button>
                  </div>

                  <input
                    ref={roleInputRef}
                    className={INPUT_CLS}
                    value={currentRole}
                    maxLength={80}
                    placeholder="Type any custom position (e.g. Head of Placements, Community Lead, Intern)..."
                    aria-label="Position or role"
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomRoleMode(!ROLE_PRESETS.includes(val));
                      setEditing({ ...editing, draft: { ...editing.draft, role: val } });
                    }}
                  />
                  <p className="text-[11px] text-muted">
                    Examples: <span className="font-medium text-body">Co-founder &amp; CPO</span>,{" "}
                    <span className="font-medium text-body">Head of Placements</span>,{" "}
                    <span className="font-medium text-body">Full-Stack Engineer</span>,{" "}
                    <span className="font-medium text-body">Campus Ambassador Lead</span>.
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-[14px] border border-border bg-surface p-4 sm:p-5">
              <div className="mb-4 border-b border-border pb-3">
                <h3 className="flex items-center gap-2 text-[14px] font-bold text-foreground">
                  <Globe className="h-4 w-4 text-accent" /> Contact &amp; Social Profiles
                </h3>
                <p className="mt-0.5 text-[12px] text-muted">
                  All fields below are optional. Leave blank to hide that icon or email link publicly.
                </p>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 sm:col-span-2">
                  <span className="flex items-center justify-between text-[12px] font-semibold text-foreground">
                    <span>Public email</span>
                    <span className="text-[10.5px] font-medium text-muted">Optional</span>
                  </span>
                  <input
                    type="email"
                    className={INPUT_CLS}
                    value={editing.draft.email || ""}
                    maxLength={200}
                    placeholder="name@applyalter.in"
                    onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, email: e.target.value } })}
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-semibold text-foreground">LinkedIn profile URL</span>
                  <input
                    type="url"
                    className={INPUT_CLS}
                    value={editing.draft.linkedin_url || ""}
                    maxLength={300}
                    placeholder="https://www.linkedin.com/in/..."
                    onChange={(e) =>
                      setEditing({ ...editing, draft: { ...editing.draft, linkedin_url: e.target.value } })
                    }
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-[12px] font-semibold text-foreground">X / Twitter profile URL</span>
                  <input
                    type="url"
                    className={INPUT_CLS}
                    value={editing.draft.x_url || ""}
                    maxLength={300}
                    placeholder="https://x.com/..."
                    onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, x_url: e.target.value } })}
                  />
                </label>
              </div>
            </section>

            <section className="rounded-[14px] border border-border bg-surface p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between border-b border-border pb-3">
                <div>
                  <h3 className="text-[14px] font-bold text-foreground">Short Bio</h3>
                  <p className="mt-0.5 text-[12px] text-muted">
                    Briefly share what they lead at ApplyAlter and their background.
                  </p>
                </div>
                <span className="text-[11.5px] font-semibold tabular-nums text-muted">
                  {(editing.draft.bio || "").length} / 400
                </span>
              </div>
              <textarea
                rows={4}
                maxLength={400}
                className={TEXTAREA_CLS}
                value={editing.draft.bio || ""}
                placeholder="What they lead at ApplyAlter and their background..."
                onChange={(e) => setEditing({ ...editing, draft: { ...editing.draft, bio: e.target.value } })}
              />
            </section>
          </div>

          {/* Right: Sticky Live /about#team Preview */}
          <div className="flex flex-col gap-4">
            <div className="overflow-hidden rounded-[14px] border border-border bg-surface xl:sticky xl:top-4">
              <div className="flex items-center gap-2 border-b border-border bg-surface-2/70 px-3.5 py-2.5 text-[11px] font-semibold text-muted">
                <span className="flex gap-1.5" aria-hidden>
                  <i className="h-2.5 w-2.5 rounded-full bg-border" />
                  <i className="h-2.5 w-2.5 rounded-full bg-border" />
                  <i className="h-2.5 w-2.5 rounded-full bg-border" />
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-foreground">
                  <Lock className="h-3 w-3 shrink-0 text-muted" />
                  <span className="truncate">applyalter.in/about#team</span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-accent">
                  <Eye className="h-3.5 w-3.5" /> Live Preview
                </span>
              </div>

              <div className="space-y-4 bg-background/70 p-5">
                <div className="rounded-[12px] border border-border bg-surface p-4">
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`grid h-12 w-12 shrink-0 place-items-center rounded-full text-[15px] font-bold ${
                        AVATAR_TONES[editing.index % AVATAR_TONES.length]
                      }`}
                    >
                      {getInitials(editing.draft.name || "NA")}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[16px] font-bold text-foreground">
                        {editing.draft.name || "Full Name"}
                      </p>
                      <p className="mt-0.5 text-[12.5px] font-semibold text-accent">
                        {editing.draft.role || "Position / Role"}
                      </p>
                    </div>
                  </div>

                  <p className="mt-3 text-[12.5px] leading-relaxed text-body">
                    {editing.draft.bio || "Short bio displayed under their name and position on /about#team."}
                  </p>

                  {(editing.draft.email || editing.draft.linkedin_url || editing.draft.x_url) && (
                    <div className="mt-3.5 flex flex-wrap items-center gap-3 border-t border-border pt-3 text-[11.5px] font-semibold text-body">
                      {editing.draft.email && (
                        <span className="inline-flex items-center gap-1">
                          <Mail className="h-3.5 w-3.5 text-muted" /> {editing.draft.email}
                        </span>
                      )}
                      {editing.draft.linkedin_url && (
                        <span className="inline-flex items-center gap-1">
                          <LinkedInLogo className="h-3.5 w-3.5" /> LinkedIn
                        </span>
                      )}
                      {editing.draft.x_url && (
                        <span className="inline-flex items-center gap-1">
                          <XLogo className="h-3 w-3" /> X
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <p className="flex items-center gap-1.5 text-[11px] text-muted">
                  <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden />
                  Updates live as you edit. Click <strong>{editing.mode === "new" ? "Create member" : "Save changes"}</strong> to publish.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Published Members</p>
            <p className="mt-0.5 text-[22px] leading-tight font-bold tabular-nums text-foreground">{team.length}</p>
            <p className="mt-0.5 text-[11.5px] text-muted">Live on /about#team</p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent">
            <Users className="h-[17px] w-[17px]" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Social Profiles Linked</p>
            <p className="mt-0.5 text-[22px] leading-tight font-bold tabular-nums text-foreground">
              {socialLinked} / {team.length * 2}
            </p>
            <p className="mt-0.5 text-[11.5px] text-muted">LinkedIn &amp; X visibility</p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-success-soft text-success">
            <Globe className="h-[17px] w-[17px]" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 rounded-[14px] border border-border bg-surface px-4 py-3">
          <div>
            <p className="text-[11px] font-semibold tracking-wider text-muted uppercase">Display Order</p>
            <p className="mt-0.5 text-[16px] leading-tight font-bold text-foreground">Custom Drag Order</p>
            <p className="mt-0.5 text-[11.5px] text-muted">Synced to /about &amp; author schema</p>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-surface-2 text-muted">
            <GripVertical className="h-[17px] w-[17px]" />
          </div>
        </div>
      </div>

      {/* Full-Width Directory Table */}
      <div className="flex flex-col overflow-hidden rounded-[14px] border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter team members">
              {(
                [
                  ["all", `All (${team.length})`],
                  ["founders", `Founders (${founderCount})`],
                  ["core", `Core Team (${team.length - founderCount})`],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setRoleFilter(k)}
                  className={`focus-ring rounded-[7px] px-2.5 py-1 text-[12px] font-semibold transition ${
                    roleFilter === k
                      ? "bg-[var(--deep)] text-[var(--on-deep-chip)]"
                      : "text-muted hover:bg-surface-2 hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter team..."
                aria-label="Filter team members"
                className="focus-ring h-8 w-full rounded-[8px] border border-border bg-background pr-2.5 pl-8 text-[12px] text-foreground focus:border-accent"
              />
            </div>
          </div>

          {team.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-10 text-center">
              <Users className="h-9 w-9 text-muted/50" />
              <p className="mt-2.5 text-sm font-semibold text-foreground">No custom team members yet</p>
              <p className="mt-1 max-w-md text-xs text-muted">
                <strong>/about#team</strong> is currently showing the default single Founder fallback. Add your Founder,
                Co-founders, and core team below.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button size="sm" variant="primary" onClick={() => openNew("Founder")}>
                  <Plus className="h-3.5 w-3.5" /> Add Founder
                </Button>
                <Button size="sm" variant="secondary" onClick={() => openNew("Co-founder")}>
                  <Plus className="h-3.5 w-3.5" /> Add Co-founder
                </Button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse">
                <thead>
                  <tr className="border-b border-border bg-background/60 text-left text-[11px] font-bold tracking-wider text-muted uppercase">
                    <th className="w-10 px-3 py-2.5" />
                    <th className="px-3 py-2.5">Member</th>
                    <th className="px-3 py-2.5">Role</th>
                    <th className="px-3 py-2.5">Social</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visibleRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-sm text-muted">
                        No team members match your filter.
                      </td>
                    </tr>
                  ) : (
                    visibleRows.map(({ member, index }) => {
                      const founder = isFounderRole(member.role);
                      return (
                        <tr
                          key={member.id}
                          draggable={canDrag}
                          onDragStart={() => canDrag && setDragIdx(index)}
                          onDragOver={(e) => {
                            if (!canDrag) return;
                            e.preventDefault();
                            setOverIdx(index);
                          }}
                          onDragLeave={() => setOverIdx((prev) => (prev === index ? null : prev))}
                          onDrop={(e) => {
                            if (!canDrag) return;
                            e.preventDefault();
                            if (dragIdx !== null) moveMember(dragIdx, index);
                            setDragIdx(null);
                            setOverIdx(null);
                          }}
                          onDragEnd={() => {
                            setDragIdx(null);
                            setOverIdx(null);
                          }}
                          className={`transition-colors ${
                            overIdx === index && dragIdx !== index
                              ? "bg-accent-soft/35"
                              : "hover:bg-surface-2/45"
                          }`}
                        >
                          <td className="px-3 py-3 text-muted/60">
                            {canDrag ? (
                              <span className="cursor-grab active:cursor-grabbing" title="Drag to reorder">
                                <GripVertical className="h-4 w-4" />
                              </span>
                            ) : (
                              <span className="block h-4 w-4" />
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-3">
                              <div
                                className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-bold ${
                                  AVATAR_TONES[index % AVATAR_TONES.length]
                                }`}
                              >
                                {getInitials(member.name)}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="truncate text-[13px] font-bold text-foreground">
                                    {member.name || "Unnamed member"}
                                  </span>
                                </div>
                                <p className="truncate text-[11.5px] text-muted">
                                  {member.email || "No public email"}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${
                                founder ? "bg-accent-soft text-accent" : "bg-surface-2 text-body"
                              }`}
                            >
                              {member.role || "Member"}
                            </span>
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`grid h-7 w-7 place-items-center rounded-[7px] border border-border bg-surface text-foreground ${
                                  member.linkedin_url ? "" : "opacity-25"
                                }`}
                                title={member.linkedin_url ? "LinkedIn linked" : "No LinkedIn URL"}
                              >
                                <LinkedInLogo className="h-3.5 w-3.5" />
                              </span>
                              <span
                                className={`grid h-7 w-7 place-items-center rounded-[7px] border border-border bg-surface text-foreground ${
                                  member.x_url ? "" : "opacity-25"
                                }`}
                                title={member.x_url ? "X profile linked" : "No X URL"}
                              >
                                <XLogo className="h-3 w-3" />
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1">
                              {canDrag && (
                                <>
                                  <button
                                    type="button"
                                    disabled={index === 0 || saving}
                                    onClick={() => moveMember(index, index - 1)}
                                    className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-foreground disabled:opacity-30"
                                    title="Move up"
                                    aria-label={`Move ${member.name} up`}
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={index === team.length - 1 || saving}
                                    onClick={() => moveMember(index, index + 1)}
                                    className="rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-foreground disabled:opacity-30"
                                    title="Move down"
                                    aria-label={`Move ${member.name} down`}
                                  >
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
                              <Button size="sm" variant="secondary" onClick={() => openEdit(index)}>
                                <Pencil className="h-3.5 w-3.5" /> Edit
                              </Button>
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => removeMember(index)}
                                className="grid h-9 w-9 place-items-center rounded-[9px] border border-border text-muted hover:border-danger/30 hover:bg-danger-soft hover:text-danger disabled:opacity-40"
                                title="Remove member"
                                aria-label={`Remove ${member.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}

          {team.length > 0 && (
            <>
              <div className="mx-4 my-3.5 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-dashed border-border bg-background/50 px-3.5 py-2.5 text-[12px] text-muted">
                <span>
                  Drag rows by the handle to change how members appear on{" "}
                  <strong className="text-foreground">/about#team</strong>.
                </span>
                <button
                  type="button"
                  onClick={() => openNew("")}
                  className="font-semibold text-accent hover:underline"
                >
                  + Add member
                </button>
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border bg-background/60 px-4 py-2.5 text-[12px] text-muted">
                <span>Changes sync directly to the public About page &amp; author schema.</span>
                <span className="font-semibold text-success">
                  {saving ? "Saving..." : "● Order synced"}
                </span>
              </div>
            </>
          )}
      </div>
    </div>
  );
}
