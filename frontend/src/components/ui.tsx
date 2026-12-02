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
  return <div className={`card ${padded ? "p-5 sm:p-6" : ""} ${className}`}>{children}</div>;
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
    <div className="flex items-center justify-between gap-3 sm:items-end sm:gap-4">
      <div className="min-w-0">
        <h1 className="truncate text-[22px] font-semibold tracking-tight sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 hidden text-sm text-muted sm:block">{subtitle}</p>}
      </div>
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ icon, children, aside }: { icon?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex min-w-0 items-center gap-2 text-[15px] font-semibold">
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
  // 40px tall on phones (a finger needs it), the compact 32px from sm up
  sm: "h-10 px-3 text-sm sm:h-8 sm:text-xs rounded-lg btn-press-sm",
  md: "h-10 px-4 text-sm rounded-lg",
  lg: "h-12 px-6 text-[15px] rounded-xl",
};

export function buttonClass(variant: Variant = "secondary", size: Size = "md", className = "") {
  return `focus-ring inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer disabled:pointer-events-none disabled:opacity-50 ${VARIANTS[variant]} ${SIZES[size]} ${className}`;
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
        {icon && <span className="text-muted/70">{icon}</span>}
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
  if (score >= 85) return { stroke: "var(--success)", text: "text-success", label: "Strong" };
  if (score >= 65) return { stroke: "var(--success)", text: "text-foreground", label: "Good" };
  if (score >= 40) return { stroke: "var(--warning)", text: "text-foreground", label: "Weak" };
  return { stroke: "var(--danger)", text: "text-muted", label: "Low" };
}

export function ScoreRing({ score, size = 56 }: { score: number | null; size?: number }) {
  const stroke = size >= 80 ? 7 : 5;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  if (score === null) {
    return (
      <div
        className="flex shrink-0 items-center justify-center rounded-full border-2 border-dashed border-border text-[10px] font-medium text-muted"
        style={{ width: size, height: size }}
        title="Not scored by AI yet"
        aria-label="Not scored yet"
      >
        {/* Not "NEW": that reads like a status, and the job may already be applied. */}
        <span className="text-center leading-tight">{size >= 80 ? "NOT SCORED" : "—"}</span>
      </div>
    );
  }
  const c = scoreColor(score);
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} title={`${c.label} match`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={c.stroke}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - score / 100)}
          style={{ transition: "stroke-dashoffset 0.6s ease" }}
        />
      </svg>
      <div className={`absolute inset-0 flex flex-col items-center justify-center ${c.text}`}>
        <span className={`font-semibold tabular-nums leading-none ${size >= 80 ? "text-2xl" : "text-[15px]"}`}>{score}</span>
        {size >= 80 && <span className="mt-1 text-[10px] font-medium uppercase tracking-wide">{c.label}</span>}
      </div>
    </div>
  );
}

/* A soft tinted square with the company's initials. The tint comes from the name, so the same company always
   gets the same colour and a list reads as different companies (not a column of identical black blocks). */
export function CompanyAvatar({ name, size = 40 }: { name: string; size?: number }) {
  const clean = (name || "?").trim();
  const initials = clean
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  let h = 0;
  for (let i = 0; i < clean.length; i++) h = (h * 31 + clean.charCodeAt(i)) % 360;
  return (
    <div
      className="flex shrink-0 items-center justify-center font-semibold"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        borderRadius: Math.round(size * 0.28),
        background: `color-mix(in oklab, hsl(${h} 70% 50%) 14%, var(--surface))`,
        color: `color-mix(in oklab, hsl(${h} 65% 38%) 75%, var(--foreground))`,
        boxShadow: `inset 0 0 0 1px color-mix(in oklab, hsl(${h} 60% 50%) 18%, transparent)`,
      }}
      aria-hidden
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
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center px-6 py-14 text-center">
      {icon && (
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          {icon}
        </div>
      )}
      <p className="text-[15px] font-semibold">{title}</p>
      {children && <div className="mt-1.5 max-w-sm text-sm text-muted">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

export function JobCardSkeleton() {
  return (
    <div className="card flex gap-4 p-5">
      <Skeleton className="h-12 w-12 !rounded-xl" />
      <div className="flex-1 space-y-3">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-3 w-1/3" />
        <Skeleton className="h-3 w-full" />
        <div className="flex gap-2">
          <Skeleton className="h-5 w-16 !rounded-full" />
          <Skeleton className="h-5 w-20 !rounded-full" />
          <Skeleton className="h-5 w-14 !rounded-full" />
        </div>
      </div>
      <Skeleton className="h-14 w-14 !rounded-full" />
    </div>
  );
}
