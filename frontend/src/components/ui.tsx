import type { ButtonHTMLAttributes, ReactNode } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import type { JobStatus } from "@/lib/types";
import { adminDebugFor, isOurProblem } from "@/lib/api";
import { ReportProblem } from "./ReportProblem";
import { SwalOnError } from "./SwalOnError";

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
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions}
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

/* ------------------------------------------------------------------ buttons */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "soft";
type Size = "sm" | "md" | "lg";

// Buttons ("btn-press" in globals.css): flat. Primary = solid ink, secondary = thin outline, soft = grey fill,
// ghost = text only.
const VARIANTS: Record<Variant, string> = {
  primary: "btn-press btn-press-fill font-bold",
  secondary: "btn-press font-semibold",
  soft: "btn-press btn-soft font-semibold",
  ghost: "font-medium text-muted hover:bg-surface-2 hover:text-foreground active:translate-y-px",
  danger: "btn-press font-semibold",
};

const SIZES: Record<Size, string> = {
  // 40px tall on phones (a finger needs it), the compact 32px from sm up
  sm: "h-10 px-3 text-sm sm:h-8 sm:text-xs rounded-lg btn-press-sm",
  md: "h-10 px-4 text-sm rounded-xl",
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
  return (
    <button {...props} disabled={disabled || loading} className={buttonClass(variant, size, className)}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ data display */
export function Chip({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "good" | "bad" | "neutral" | "accent";
}) {
  const tones = {
    // Black and white only: "good" is solid, "bad" is a dashed outline (plus the ✓ / ✕ icons callers add).
    good: "bg-surface-2 text-foreground ring-border",
    bad: "bg-transparent text-muted ring-0 border border-dashed border-border",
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
  if (score >= 85) return { stroke: "var(--foreground)", text: "text-foreground", label: "Strong" };
  if (score >= 65) return { stroke: "var(--accent)", text: "text-foreground", label: "Good" };
  if (score >= 40) return { stroke: "var(--accent-2)", text: "text-muted", label: "Weak" };
  return { stroke: "var(--muted)", text: "text-muted", label: "Low" };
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

export function CompanyAvatar({ name, size = 40 }: { name: string; size?: number }) {
  const clean = (name || "?").trim();
  const initials = clean
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-xl bg-foreground font-semibold text-background"
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden
    >
      {initials || "?"}
    </div>
  );
}

const STATUS_STYLE: Record<JobStatus, { dot: string; cls: string }> = {
  new: { dot: "bg-neutral-400", cls: "bg-surface-2 text-muted" },
  shortlisted: { dot: "bg-neutral-500", cls: "bg-neutral-500/10 text-neutral-700 dark:text-neutral-300" },
  skipped: { dot: "bg-neutral-400", cls: "bg-surface-2 text-muted" },
  applied: { dot: "bg-neutral-500", cls: "bg-neutral-500/10 text-neutral-700 dark:text-neutral-300" },
  interview: { dot: "bg-neutral-500", cls: "bg-neutral-500/10 text-neutral-700 dark:text-neutral-300" },
  rejected: { dot: "bg-neutral-500", cls: "bg-neutral-500/10 text-neutral-700 dark:text-neutral-300" },
  offer: { dot: "bg-neutral-500", cls: "bg-neutral-500/15 text-neutral-700 dark:text-neutral-300" },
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
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {STATUS_LABEL[status]}
    </span>
  );
}

/* ------------------------------------------------------------------ feedback */
export function ErrorBox({ message, popup = true }: { message: string | null; popup?: boolean }) {
  if (!message) return null;
  const adminDebug = adminDebugFor(message);
  return (
    <div className="flex items-start gap-3 rounded-xl border border-foreground/25 bg-surface-2/80 px-4 py-3 text-sm text-foreground">
      {popup && <SwalOnError message={message} />}
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <span>{message}</span>
        {adminDebug && (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs font-semibold text-muted underline underline-offset-2 hover:text-foreground">
              Technical traceback (Admin)
            </summary>
            <pre className="mt-2 max-h-56 select-all overflow-auto rounded-lg border border-border bg-surface p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
              {adminDebug}
            </pre>
          </details>
        )}
        {/* only for problems on our side, not for "enter your name" */}
        {!adminDebug && isOurProblem(message) && <ReportProblem message={message} compact />}
      </div>
    </div>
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
