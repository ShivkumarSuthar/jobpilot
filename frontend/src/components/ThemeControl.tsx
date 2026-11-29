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
  const iconCls = compact ? "h-4 w-4" : "h-4 w-4";

  if (variant === "pill") {
    return (
      <button
        type="button"
        onClick={toggle}
        title={label}
        aria-label={label}
        className={`focus-ring inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-foreground shadow-sm transition hover:bg-surface-2 ${className}`}
      >
        <Sun className={`theme-show-dark ${iconCls}`} aria-hidden />
        <Moon className={`theme-show-light ${iconCls}`} aria-hidden />
        <span className="theme-show-dark">Light</span>
        <span className="theme-show-light">Dark</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={label}
      aria-label={label}
      className={`focus-ring inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface/80 text-muted transition hover:bg-surface-2 hover:text-foreground ${className}`}
    >
      <Sun className={`theme-show-dark ${iconCls}`} aria-hidden />
      <Moon className={`theme-show-light ${iconCls}`} aria-hidden />
    </button>
  );
}

/**
 * Full 3-state theme selector (System / Light / Dark) for Settings -> Advanced.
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
              onClick={() => setPreference(id)}
              className={`focus-ring flex items-center gap-3 rounded-xl px-4 py-3 text-left transition ${
                active
                  ? "btn-press btn-press-sm bg-surface font-semibold"
                  : "border border-border bg-surface-2/50 text-muted hover:border-foreground/40 hover:text-foreground"
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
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
