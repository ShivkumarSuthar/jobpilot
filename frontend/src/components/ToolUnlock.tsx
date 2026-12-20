import { ArrowRight, Lock, MailCheck, Smartphone } from "lucide-react";
import Link from "next/link";
import { unlockHref } from "@/lib/toolDraft";
import { HOME_AFTER_LOGIN } from "@/lib/siteMode";

/* The card under a free tool's teaser: what the full result has, and how to get it (sign up / log in, or verify
   the email first). The visitor's input is already saved in this browser (lib/toolDraft.ts). */
export function ToolUnlock({
  nextStep,
  path,
  title,
  points,
}: {
  nextStep: string;
  path: string;
  title: string;
  points: string[];
}) {
  if (nextStep === "verify_phone") {
    return (
      <div className="rounded-[22px] border border-border bg-surface p-5">
        <p className="flex items-center gap-2 font-semibold">
          <Smartphone className="h-4 w-4" aria-hidden /> Verify your mobile number to see the full result
        </p>
        <p className="mt-1.5 text-sm text-muted">
          <Link href={HOME_AFTER_LOGIN} className="font-semibold underline underline-offset-2">
            Open ApplyAlter
          </Link>{" "}
          and enter the code we send by SMS, then come back to this page. What you entered is saved in this browser and
          the full check will run by itself.
        </p>
      </div>
    );
  }
  if (nextStep === "verify_email") {
    return (
      <div className="rounded-[22px] border border-border bg-surface p-5">
        <p className="flex items-center gap-2 font-semibold">
          <MailCheck className="h-4 w-4" aria-hidden /> Verify your email to see the full result
        </p>
        <p className="mt-1.5 text-sm text-muted">
          Open the link we emailed you, then come back to this page. What you entered is saved in this browser and the
          full check will run by itself.
        </p>
      </div>
    );
  }
  return (
    <div className="rounded-[22px] bg-[var(--deep)] p-5 text-white sm:p-6">
      <p className="flex items-center gap-2 text-base font-semibold">
        <Lock className="h-4 w-4" aria-hidden /> {title}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--on-deep-faint)]">
        {points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Link
          href={unlockHref("signup", path)}
          className="inline-flex h-10 items-center gap-2 rounded-[12px] bg-white px-4 text-sm font-bold text-[var(--deep)]"
        >
          Sign up free to see it <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
        <Link href={unlockHref("login", path)} className="text-sm font-semibold underline underline-offset-2">
          I have an account
        </Link>
      </div>
      <p className="mt-3 text-xs text-[var(--on-deep-muted)]">
        Free, no card. What you entered stays in this browser and the full check runs as soon as you&apos;re back.
      </p>
    </div>
  );
}
