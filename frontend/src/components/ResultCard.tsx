import { Check, Clock, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLockup } from "./BrandMark";

/* The pages between two others: "email confirmed", "payment closed", "this link has expired". Each says what happened in
   its title, one line on what it means, and has ONE button for the next thing to do, so nobody is left on a page with
   nowhere to go. */

type Tone = "done" | "wait" | "stopped" | "plain";

const TONES: Record<Tone, { box: string; icon: LucideIcon }> = {
  done: { box: "bg-success-soft text-success", icon: Check },
  wait: { box: "bg-surface-2 text-foreground", icon: Clock },
  stopped: { box: "bg-danger-soft text-danger", icon: X },
  plain: { box: "bg-surface-2 text-foreground", icon: Clock },
};

export function ResultCard({
  tone = "plain",
  icon,
  title,
  children,
  action,
  more,
  className = "",
}: {
  tone?: Tone;
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
  /** The next thing to do: full width, under the text. */
  action?: ReactNode;
  /** A second way on, or a small note. */
  more?: ReactNode;
  className?: string;
}) {
  const Icon = icon ?? TONES[tone].icon;
  return (
    <div className={`card w-full max-w-[440px] p-6 text-center sm:p-9 ${className}`}>
      <span className={`mx-auto grid h-14 w-14 place-items-center rounded-full ${TONES[tone].box}`} aria-hidden="true">
        <Icon className="h-6 w-6" strokeWidth={2.25} />
      </span>
      <h1 className="mt-5 text-[24px] leading-tight text-balance sm:text-[28px]">{title}</h1>
      {children && <div className="mt-2.5 text-[15px] leading-relaxed text-pretty break-words text-muted">{children}</div>}
      {action && <div className="mt-7 flex flex-col gap-2.5">{action}</div>}
      {more && <div className="mt-5 text-[13px] text-muted">{more}</div>}
    </div>
  );
}

/** Logo, the card in the middle, three small links. No menu and no big footer: these pages have one job. */
export function SmallPage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="px-5 pt-6 sm:px-8">
        <Link href="/" prefetch={false} aria-label="ApplyAlter home" className="focus-ring inline-flex rounded-[8px]">
          <BrandLockup />
        </Link>
      </header>
      <main id="main-content" className="flex flex-1 items-center justify-center px-5 py-10">
        {children}
      </main>
      <footer className="flex flex-wrap justify-center gap-x-6 gap-y-2 px-5 pb-7 text-[13px] text-muted">
        {[
          ["Contact support", "/contact"],
          ["Terms of Service", "/terms"],
          ["Privacy Policy", "/privacy"],
        ].map(([label, href]) => (
          <Link key={href} href={href} prefetch={false} className="focus-ring rounded hover:text-foreground hover:underline">
            {label}
          </Link>
        ))}
      </footer>
    </div>
  );
}
