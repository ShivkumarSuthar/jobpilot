"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemePreference } from "@/lib/theme";
import { Card, SectionTitle } from "./ui";

/**
 * Compact 2-state comfort toggle for nav chrome: switches between the currently rendered
 * scheme and its opposite, reverting to System whenever the target matches the OS.
 */
export function ThemeToggleButton({
  compact = false,
  variant = "icon",
  className = "",
}: {
  compact?: boolean;
  variant?: "icon" | "pill";
  className?: string;
}) {
  const { resolved, toggle } = useTheme();
  const isDark = resolved === "dark";
  const label = isDark ? "Switch to light theme" : "Switch to dark theme";
  const iconCls = compact ? "h-4.5 w-4.5" : "h-4 w-4";

  // "pill" is kept as a prop for older callers; every toggle is now one icon button.
  void variant;

  return (
    <button
      type="button"
      onClick={(e) => toggle(e)}
      title={label}
      aria-label={label}
      className={`focus-ring inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[12px] border border-[var(--line)] bg-transparent text-foreground transition hover:bg-surface-2 active:scale-95 ${className}`}
    >
      <Sun className={`theme-show-dark theme-icon-pop ${iconCls}`} aria-hidden />
      <Moon className={`theme-show-light theme-icon-pop ${iconCls}`} aria-hidden />
    </button>
  );
}

const THEME_OPTIONS: { id: ThemePreference; label: string; icon: typeof Monitor }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor },
];

/**
 * Light / Dark / System as one small segmented switch, for menus and drawers: every choice is visible,
 * the current one sits on a raised knob. `labels` shows the words next to the icons (wider rows).
 */
export function ThemeSwitch({ labels = false, className = "" }: { labels?: boolean; className?: string }) {
  const { preference, setPreference } = useTheme();
  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className={`inline-flex shrink-0 items-center gap-0.5 rounded-full bg-surface-2 p-[3px] shadow-[inset_0_0_0_1px_var(--line)] ${className}`}
    >
      {THEME_OPTIONS.map(({ id, label, icon: Icon }) => {
        const on = preference === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={label}
            title={label}
            onClick={(e) => setPreference(id, e)}
            className={`focus-ring inline-flex h-7 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold transition ${
              labels ? "px-2.5" : "w-8"
            } ${
              on
                ? "bg-[var(--surface)] text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.12),0_0_0_1px_var(--line)]"
                : "text-[var(--muted)] hover:text-foreground"
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden />
            {labels && label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Full 3-state theme selector (System / Light / Dark) (not currently shown; the sidebar and phone menu have a light/dark switch).
 */
export function ThemePreferenceCard() {
  const { preference, systemTheme, setPreference } = useTheme();
  const options: { id: ThemePreference; label: string; hint: string; icon: typeof Monitor }[] = [
    {
      id: "system",
      label: "System",
      hint: `Currently ${systemTheme}`,
      icon: Monitor,
    },
    {
      id: "light",
      label: "Light",
      hint: "Sage light theme",
      icon: Sun,
    },
    {
      id: "dark",
      label: "Dark",
      hint: "Obsidian dark theme",
      icon: Moon,
    },
  ];

  return (
    <Card>
      <SectionTitle icon={<Sun className="h-4 w-4" />}>Appearance</SectionTitle>
      <p className="-mt-2 mb-4 text-sm text-muted">
        Choose how ApplyAlter looks on this browser. System follows your device setting automatically.
      </p>
      <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Color theme">
        {options.map(({ id, label, hint, icon: Icon }) => {
          const active = preference === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={(e) => setPreference(id, e)}
              className={`focus-ring flex items-center gap-3 rounded-[12px] px-4 py-3 text-left transition ${
                active
                  ? "btn-press btn-press-sm bg-surface font-semibold"
                  : "border border-border bg-surface-2/50 text-muted hover:border-foreground/40 hover:text-foreground"
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] ${
                  active ? "bg-foreground text-background" : "bg-surface text-foreground"
                }`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{label}</span>
                <span className="block text-xs text-muted">{hint}</span>
              </span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}
