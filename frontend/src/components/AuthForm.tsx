"use client";

import { Brain, Eye, EyeOff, KeyRound, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, setAccount } from "@/lib/api";
import { Button, ErrorBox } from "./ui";
import { resetUserCache } from "@/components/Nav";
import { ThemeToggleButton } from "./ThemeControl";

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
      const user = isSignup ? await api.signup(name, email, password) : await api.login(email, password);
      setAccount(user.id); // other open tabs of a previous account switch at once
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
      <div className="relative flex items-center justify-center px-5 py-12">
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
          <ThemeToggleButton variant="pill" />
        </div>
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

          <OAuthButtons isSignup={isSignup} next={params.get("next")} error={params.get("oauth_error")} />

          <form onSubmit={submit} className="mt-6 space-y-4">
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

/* "Continue with Google / GitHub / LinkedIn". Each is a plain link to the backend, which sends the browser to the
   provider and back (agent/oauth.py). Shows nothing until the admin has set a provider up. */
function OAuthButtons({ isSignup, next, error }: { isSignup: boolean; next: string | null; error: string | null }) {
  const [providers, setProviders] = useState<{ id: string; name: string }[]>([]);
  // The provider's page can take a few seconds to open; show which button is working so nobody clicks again.
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    api.oauthProviders().then((r) => setProviders(r.providers ?? [])).catch(() => setProviders([]));
    // Coming back with the browser's Back button restores this page from cache: clear the spinner.
    const reset = () => setPending(null);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : null;
  return (
    <div className="mt-8">
      {error && <ErrorBox message={error} />}
      {providers.length > 0 && (
        <>
          <div className={`space-y-2.5 ${error ? "mt-4" : ""}`}>
            {providers.map((p) => (
              <a
                key={p.id}
                href={`/api/auth/oauth/${p.id}/start${safeNext ? `?next=${encodeURIComponent(safeNext)}` : ""}`}
                onClick={(e) => {
                  if (pending) e.preventDefault();
                  // Ctrl/Cmd/Shift-click opens a new tab: this page stays usable, so no spinner here.
                  else if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) setPending(p.id);
                }}
                aria-busy={pending === p.id}
                aria-disabled={pending !== null}
                className={`focus-ring flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-border bg-surface text-sm font-medium transition hover:bg-surface-2 ${
                  pending && pending !== p.id ? "pointer-events-none opacity-50" : ""
                } ${pending === p.id ? "cursor-wait" : ""}`}
              >
                {pending === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <ProviderLogo id={p.id} />}
                {pending === p.id ? `Opening ${p.name}…` : `${isSignup ? "Sign up" : "Continue"} with ${p.name}`}
              </a>
            ))}
          </div>
          <div className="mt-6 flex items-center gap-3 text-xs text-muted">
            <span className="h-px flex-1 bg-border" />
            or with email
            <span className="h-px flex-1 bg-border" />
          </div>
        </>
      )}
    </div>
  );
}

function ProviderLogo({ id }: { id: string }) {
  if (id === "google")
    return (
      <svg viewBox="0 0 48 48" className="h-[18px] w-[18px]" aria-hidden>
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
    );
  if (id === "github")
    return (
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="currentColor" aria-hidden>
        <path d="M12 .5C5.7.5.5 5.7.5 12c0 5.1 3.3 9.4 7.9 10.9.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.9 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A11.5 11.5 0 0 0 23.5 12C23.5 5.7 18.3.5 12 .5z" />
      </svg>
    );
  if (id === "linkedin")
    return (
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" aria-hidden>
        <path fill="#0A66C2" d="M20.4 20.5h-3.6v-5.6c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9v5.7H9.4V9h3.4v1.6h.1c.5-.9 1.6-1.8 3.4-1.8 3.6 0 4.3 2.4 4.3 5.5v6.2zM5.3 7.4a2.1 2.1 0 1 1 0-4.2 2.1 2.1 0 0 1 0 4.2zM7.1 20.5H3.6V9h3.5v11.5zM22.2 0H1.8C.8 0 0 .8 0 1.7v20.6c0 .9.8 1.7 1.8 1.7h20.4c1 0 1.8-.8 1.8-1.7V1.7C24 .8 23.2 0 22.2 0z" />
      </svg>
    );
  return null;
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
    <div className="relative flex min-h-screen items-center justify-center px-5 py-12">
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
        <ThemeToggleButton variant="pill" />
      </div>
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
