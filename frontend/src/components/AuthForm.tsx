"use client";

import { Brain, Eye, EyeOff, KeyRound, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { Button, ErrorBox } from "./ui";
import { resetUserCache } from "@/components/Nav";

const FEATURES = [
  { icon: Sparkles, title: "Fresh jobs every morning", body: "From job portals, LinkedIn and company career pages, with scam and ghost jobs flagged." },
  { icon: Brain, title: "The best fits first", body: "AI reads each job against your resume, and writes a resume tailored to it." },
  { icon: KeyRound, title: "A way in, not just an application", body: "Recruiters, alumni and ex-colleagues at the company, with messages ready to send." },
];

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const params = useSearchParams();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isSignup = mode === "signup";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (isSignup) await api.signup(name, email, password);
      else await api.login(email, password);
      const next = params.get("next");
      // Only allow same-site relative paths to prevent open redirects.
      resetUserCache();
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setLoading(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* brand panel */}
      {/* Always black with white text (in light and dark mode), so its white text stays readable. */}
      <div className="relative hidden overflow-hidden border-r border-border bg-neutral-950 p-12 text-white lg:flex lg:flex-col">
        <div className="relative flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 backdrop-blur">
            <Sparkles className="h-5 w-5" />
          </span>
          <span className="text-lg font-semibold tracking-tight">ApplyAlter</span>
        </div>
        <div className="relative mt-auto mb-auto max-w-md">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight">Get shortlisted, not just applied.</h2>
          <p className="mt-4 text-white/80">
            Your job-hunting agent finds the right jobs, tailors your resume, finds who to contact and reminds you to
            follow up. 30 minutes a day instead of hours of scrolling.
          </p>
          <ul className="mt-10 space-y-5">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                  <Icon className="h-5 w-5" />
                </span>
                <span>
                  <span className="block font-medium">{title}</span>
                  <span className="block text-sm text-white/75">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex items-center gap-2 text-xs text-white/70">
          <ShieldCheck className="h-4 w-4" /> Your data stays private. Delete it any time.
        </p>
      </div>

      {/* form */}
      <div className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="gradient-accent flex h-9 w-9 items-center justify-center rounded-xl text-white">
              <Sparkles className="h-[18px] w-[18px]" />
            </span>
            <span className="text-lg font-semibold">ApplyAlter</span>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight">{isSignup ? "Create your account" : "Welcome back"}</h1>
          <p className="mt-1.5 text-sm text-muted">
            {isSignup ? "Jobs found for you, ranked against your resume." : "Log in to see your matches."}
          </p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            {isSignup && (
              <Field label="Full name">
                <input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Asha Sharma" />
              </Field>
            )}
            <Field label="Email">
              <input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder="you@example.com" />
            </Field>
            <Field
              label="Password"
              aside={
                !isSignup && (
                  <Link href="/forgot-password" className="text-xs font-medium text-accent hover:underline">
                    Forgot password?
                  </Link>
                )
              }
            >
              <div className="relative">
                <input
                  required
                  type={show ? "text" : "password"}
                  autoComplete={isSignup ? "new-password" : "current-password"}
                  minLength={isSignup ? 8 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${inputCls} pr-11`}
                  placeholder={isSignup ? "At least 8 characters" : "••••••••"}
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  className="absolute top-1/2 right-3 -translate-y-1/2 text-muted hover:text-foreground"
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>

            <ErrorBox message={error} />

            <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
              {isSignup ? "Create account" : "Log in"}
            </Button>
            {isSignup && (
              <p className="text-center text-xs leading-relaxed text-muted">
                By creating an account you agree to the{" "}
                <Link href="/terms" className="font-medium text-foreground underline">
                  Terms of Use
                </Link>{" "}
                and{" "}
                <Link href="/privacy" className="font-medium text-foreground underline">
                  Privacy Policy
                </Link>
                .
              </p>
            )}
          </form>

          {isSignup && params.get("deleted") && (
            <p className="mt-6 rounded-xl border border-border bg-surface-2 px-4 py-3 text-center text-sm">
              Your account and data were deleted.
            </p>
          )}
          <p className="mt-6 text-center text-sm text-muted">
            {isSignup ? "Already have an account? " : "New here? "}
            <Link href={isSignup ? "/login" : "/signup"} className="font-medium text-accent hover:underline">
              {isSignup ? "Log in" : "Create an account"}
            </Link>
          </p>
          <p className="mt-8 text-center text-xs text-muted">
            <Link href="/privacy" className="hover:underline">
              Privacy
            </Link>{" "}
            ·{" "}
            <Link href="/terms" className="hover:underline">
              Terms
            </Link>{" "}
            ·{" "}
            <Link href="/refund-policy" className="hover:underline">
              Refunds
            </Link>{" "}
            ·{" "}
            <Link href="/contact" className="hover:underline">
              Contact
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}

export const inputCls =
  "focus-ring h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-sm transition placeholder:text-muted/70 focus:border-accent";

export function Field({ label, aside, children }: { label: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        {aside}
      </span>
      {children}
    </label>
  );
}

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-5 py-12">
      <div className="w-full max-w-sm">
        <Link href="/login" className="mb-8 flex items-center gap-2.5">
          <span className="gradient-accent flex h-9 w-9 items-center justify-center rounded-xl text-white">
            <Sparkles className="h-[18px] w-[18px]" />
          </span>
          <span className="text-lg font-semibold">ApplyAlter</span>
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1.5 text-sm text-muted">{subtitle}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </div>
  );
}
