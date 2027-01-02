import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { JobStatus } from "@/lib/types";
import { adminDebugFor, isOurProblem } from "@/lib/api";
import { AsyncButton } from "./AsyncButton";
import { ErrorBoxClient } from "./ErrorBoxClient";
import { ReportProblem } from "./ReportProblem";

/* ------------------------------------------------------------------ layout */
export function Card({
  children,
  className = "",
  padded = true,
}: {
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return <div className={`card ${padded ? "p-5" : ""} ${className}`}>{children}</div>;
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[28px] break-words font-semibold tracking-[-0.03em] leading-[1.1] sm:text-[32px]">
          {title}
        </h1>
        {subtitle && <p className="mt-1.5 max-w-[72ch] text-[14px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ icon, children, aside }: { icon?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex min-w-0 items-center gap-2 text-[16px] font-semibold">
        {icon && <span className="text-accent">{icon}</span>}
        {children}
      </h2>
      {aside}
    </div>
  );
}

/** Page-level tabs: one line with an underline under the active one. Scrolls sideways on a narrow phone
    instead of wrapping onto a second row. */
export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: { id: T; label: ReactNode; icon?: ReactNode; badge?: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className="-mx-4 flex gap-6 overflow-x-auto border-b border-border px-4 [scrollbar-width:none] sm:mx-0 sm:px-0"
    >
      {tabs.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(t.id)}
            className={`focus-ring -mb-px flex h-11 shrink-0 items-center gap-2 border-b-2 text-sm font-medium whitespace-nowrap transition-colors ${
              on ? "border-foreground text-foreground" : "border-transparent text-muted hover:text-foreground"
            }`}
          >
            {t.icon && <span className={on ? "" : "opacity-70"}>{t.icon}</span>}
            {t.label}
            {t.badge}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ buttons */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "soft";
type Size = "sm" | "md" | "lg";

// Buttons ("btn-press" in globals.css): flat. Primary = solid ink, secondary = thin outline, soft = grey fill,
// ghost = text only.
const VARIANTS: Record<Variant, string> = {
  primary: "btn-press btn-press-fill font-semibold",
  secondary: "btn-press font-semibold",
  soft: "btn-press btn-soft font-semibold",
  ghost: "font-medium text-muted hover:bg-surface-2 hover:text-foreground active:translate-y-px",
  danger: "btn-press font-semibold !border-danger/40 !text-danger hover:!bg-danger-soft",
};

const SIZES: Record<Size, string> = {
  // Use min-block-size (never fixed height) so text spacing / zoom never clips label content (WCAG 1.4.12).
  sm: "min-h-10 px-3.5 py-2 text-sm sm:min-h-9 sm:py-1.5 sm:text-[13px] rounded-[12px] btn-press-sm",
  md: "min-h-[42px] px-4 py-2.5 text-[14px] rounded-[12px]",
  lg: "min-h-12 px-[22px] py-3.5 text-[16px] rounded-[12px]",
};

export function buttonClass(variant: Variant = "secondary", size: Size = "md", className = "") {
  return `focus-ring inline-flex items-center justify-center gap-2 text-center sm:whitespace-nowrap cursor-pointer disabled:pointer-events-none disabled:opacity-50 ${VARIANTS[variant]} ${SIZES[size]} ${className}`;
}

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  className = "",
  children,
  disabled,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }) {
  // AsyncButton: shows a spinner while an async onClick runs (see components/AsyncButton.tsx)
  return (
    <AsyncButton {...props} loading={loading} disabled={disabled} className={buttonClass(variant, size, className)}>
      {children}
    </AsyncButton>
  );
}

/* ------------------------------------------------------------------ data display */
/** One number on a dashboard: label on top, big figure, a short line under it. Links somewhere when given href. */
export function StatTile({
  label,
  value,
  hint,
  icon,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 text-[13px] font-medium text-muted">
        {label}
        {icon && <span className="text-muted">{icon}</span>}
      </div>
      <div className="mt-2 text-[28px] leading-none font-semibold tracking-tight tabular-nums">{value}</div>
      {hint && <div className="mt-2 text-xs text-muted">{hint}</div>}
      {children}
    </div>
  );
}

export function Chip({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "good" | "bad" | "neutral" | "accent";
}) {
  const tones = {
    // Meaning colours: green for a match / good, red for a gap / bad.
    good: "bg-success-soft text-success ring-success/20",
    bad: "bg-danger-soft text-danger ring-danger/20",
    accent: "bg-accent-soft text-accent ring-accent/20",
    neutral: "bg-surface-2 text-muted ring-border",
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}>
      {children}
    </span>
  );
}

function scoreColor(score: number) {
  if (score >= 85) return { text: "text-[var(--gdark)]", fill: "bg-[var(--green)]", label: "Strong" };
  if (score >= 65) return { text: "text-[var(--gdark)]", fill: "bg-[var(--green)]", label: "Good" };
  if (score >= 40) return { text: "text-[var(--warning)]", fill: "bg-warning", label: "Weak" };
  return { text: "text-[var(--danger)]", fill: "bg-[var(--danger)]", label: "Low" };
}

/**
 * Brand System rule: "Score is a big number, not a ring — Rings and progress donuts are the template look."
 * Renders a light-weight tabular big figure + optional 4-segment mini bar (like Dashboard `.sc` + `.mini`).
 */
export function ScoreRing({ score, size = 56 }: { score: number | null; size?: number }) {
  const large = size >= 80;
  if (score === null) {
    return (
      <div
        className={`flex shrink-0 flex-col items-center justify-center rounded-[12px] border border-dashed border-[var(--border-strong)] px-2.5 py-1.5 text-muted ${
          large ? "min-w-[84px]" : "min-w-[52px]"
        }`}
        title="Not scored by AI yet"
        aria-label="Not scored yet"
      >
        <span className={`font-semibold leading-none tabular-nums ${large ? "text-[24px]" : "text-[20px]"}`}>—</span>
        {large && <span className="mt-1 text-[11px] font-semibold uppercase tracking-wide">Not scored</span>}
      </div>
    );
  }
  const c = scoreColor(score);
  const segs = Math.max(1, Math.min(4, Math.round(score / 25)));
  return (
    <div
      className={`flex shrink-0 flex-col justify-center ${large ? "min-w-[84px]" : "min-w-[52px]"}`}
      title={`${c.label} match (${score}/100)`}
      aria-label={`${score} out of 100 — ${c.label} match`}
    >
      <span
        className={`font-semibold leading-none tracking-[-0.03em] tabular-nums ${c.text} ${
          large ? "text-[40px]" : "text-[24px]"
        }`}
      >
        {score}
      </span>
      <div className="mt-1.5 flex gap-[3px]" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={`h-1 flex-1 rounded-[3px] ${i <= segs ? c.fill : "bg-[var(--line)]"}`}
          />
        ))}
      </div>
      {large && <span className="mt-1.5 text-[11px] font-semibold text-muted">{c.label} match</span>}
    </div>
  );
}

/* Soft Finance monogram tile (.mono): quiet grey fill (mint is kept for things to collect), 12px radius. */
export function CompanyAvatar({ name, size = 44 }: { name: string; size?: number }) {
  const clean = (name || "?").trim();
  const initials = clean
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <div
      className="flex shrink-0 items-center justify-center bg-[var(--surface-2)] font-bold text-[var(--foreground)]"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(12, Math.round(size * 0.36)),
        borderRadius: Math.round(size * 0.27),
      }}
      aria-hidden="true"
    >
      {initials || "?"}
    </div>
  );
}

// Each stage its own colour, so a list of applications can be read at a glance.
const STATUS_STYLE: Record<JobStatus, { dot: string; cls: string }> = {
  new: { dot: "bg-muted", cls: "bg-surface-2 text-muted" },
  shortlisted: { dot: "bg-foreground", cls: "bg-surface-2 text-foreground" },
  skipped: { dot: "bg-muted", cls: "bg-surface-2 text-muted" },
  applied: { dot: "bg-info", cls: "bg-info-soft text-info" },
  interview: { dot: "bg-warning", cls: "bg-warning-soft text-warning" },
  rejected: { dot: "bg-danger", cls: "bg-danger-soft text-danger" },
  offer: { dot: "bg-success", cls: "bg-success-soft text-success" },
};

/** The same plain names everywhere (Jobs tabs, tracker, badges). */
export const STATUS_LABEL: Record<JobStatus, string> = {
  new: "To review",
  shortlisted: "Saved",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
  skipped: "Not interested",
};

export function StatusBadge({ status }: { status: JobStatus }) {
  const s = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {STATUS_LABEL[status]}
    </span>
  );
}

/* ------------------------------------------------------------------ feedback */
export function ErrorBox({
  message,
  popup = true,
  onDismiss,
}: {
  message: string | null;
  popup?: boolean;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  const adminDebug = adminDebugFor(message);
  return (
    <ErrorBoxClient
      message={message}
      popup={popup}
      onDismiss={onDismiss}
      adminDebug={adminDebug}
      /* only for problems on our side, not for "enter your name" */
      reportNode={!adminDebug && isOurProblem(message) ? <ReportProblem message={message} compact /> : null}
    />
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
  bare = false,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** Inside a card already: no second box. */
  bare?: boolean;
}) {
  return (
    <div className={`${bare ? "" : "card"} flex flex-col items-center px-6 py-12 text-center sm:py-16`}>
      {icon && (
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-surface-2 text-foreground" aria-hidden="true">
          {icon}
        </div>
      )}
      <h2 className="text-[20px] leading-tight font-semibold tracking-[-0.02em] text-balance">{title}</h2>
      {children && <div className="mt-2 max-w-[420px] text-[15px] leading-relaxed text-pretty text-muted">{children}</div>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function Skeleton({
  className = "",
  tone = "default",
}: {
  className?: string;
  tone?: "default" | "dark" | "mint";
}) {
  const base = tone === "dark" ? "skeleton-dark" : tone === "mint" ? "skeleton-mint" : "skeleton";
  return <div className={`${base} ${className}`} />;
}

export function JobCardSkeleton() {
  return (
    <div className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-x-3.5 gap-y-3 border-t border-[var(--line)] py-3.5 first:border-t-0 sm:grid-cols-[44px_minmax(0,1fr)_52px_auto]">
      <Skeleton tone="mint" className="h-11 w-11 !rounded-[12px]" />
      <div className="min-w-0 space-y-2">
        <Skeleton className="h-4 w-3/5 max-w-[260px]" />
        <Skeleton className="h-3 w-2/5 max-w-[190px]" />
        <div className="flex gap-1.5 pt-0.5">
          <Skeleton tone="mint" className="h-5 w-14 !rounded-[8px]" />
          <Skeleton tone="mint" className="h-5 w-16 !rounded-[8px]" />
        </div>
      </div>
      {/* Phone: score + action sit on their own row under the title, like the real job card */}
      <div className="col-span-2 flex items-center justify-between sm:contents">
        <div className="space-y-1.5 sm:text-right">
          <Skeleton className="h-6 w-9 sm:ml-auto" />
          <Skeleton className="h-1 w-12 !rounded-full" />
        </div>
        <Skeleton className="h-8 w-20 !rounded-[12px]" />
      </div>
    </div>
  );
}
