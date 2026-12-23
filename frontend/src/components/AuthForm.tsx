"use client";

import { Eye, EyeOff, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { BrandLockup } from "@/components/BrandMark";
import { resetUserCache } from "@/components/Nav";
import { api, setAccount } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { useFieldTips } from "@/lib/fieldTips";
import { HOME_AFTER_LOGIN } from "@/lib/siteMode";
import { Button, ErrorBox } from "./ui";
import { PublicHeader } from "./PublicHeader";
import { SiteFooter } from "./SiteFooter";

/** A same-site path to go to after login, or null. Browsers read "/\\evil.com" like "//evil.com" and drop tabs and
    newlines inside URLs, so those are refused too (no open redirect). */
function safeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return null;
  return /[\u0000-\u001f\u007f]/.test(next) ? null : next;
}

export function AuthForm({
  mode,
  initialProviders = null,
}: {
  mode: "login" | "signup";
  initialProviders?: { id: string; name: string }[] | null;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  // null = no 2FA step. "" = after Google/GitHub sign-in (?mfa=1): the server keeps the token in a cookie.
  const [mfaToken, setMfaToken] = useState<string | null>(() => (params.get("mfa") === "1" ? "" : null));
  const [mfaCode, setMfaCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isSignup = mode === "signup";
  // Permission for reminder emails: never ticked for them. null text = not loaded, so not shown and not recorded.
  const [tipsText, setTipsText] = useState<string | null>(null);
  const [tipsOk, setTipsOk] = useState(false);
  useEffect(() => {
    if (isSignup) api.emailConsentText().then((r) => setTipsText(r.text), () => {});
  }, [isSignup]);
  const tips = useFieldTips(); // our red bubble on a wrong field instead of Chrome's grey one

  function finishAuth(userId: number, usedRecoveryCode = false) {
    setAccount(userId); // other open tabs of a previous account switch at once
    const next = params.get("next");
    // Only allow same-site relative paths to prevent open redirects.
    resetUserCache();
    // A recovery code means the phone may be lost: go straight to the 2FA settings.
    router.replace(usedRecoveryCode ? "/account#mfa" : (safeNextPath(next) ?? HOME_AFTER_LOGIN));
    router.refresh();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (mfaToken !== null) {
        const user = await api.mfaVerify(mfaToken, mfaCode);
        trackEvent("login", { method: mfaToken ? "email_mfa" : "oauth_mfa" });
        finishAuth(user.id, !!user.used_recovery_code);
        return;
      }
      if (isSignup) {
        const user = await api.signup(name, email, password, tipsText ? tipsOk : null);
        trackEvent("sign_up", { method: "email" });
        finishAuth(user.id);
        return;
      }
      const res = await api.login(email, password);
      if ("mfa_required" in res) {
        setMfaToken(res.mfa_token);
        setMfaCode("");
        setLoading(false);
        return;
      }
      trackEvent("login", { method: "email" });
      finishAuth(res.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--background)]">
      <main
        id="main-content"
        className="grid flex-1 grid-cols-1 bg-[var(--background)] lg:h-dvh lg:overflow-hidden lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
      >
        {/* Brand panel: a rounded green card. Desktop: left, full height. Tablet/phone: on top, without the example card */}
        <div className="m-2.5 flex flex-col justify-between gap-[18px] rounded-[24px] bg-[var(--deep)] p-6 text-white sm:m-3.5 sm:gap-5 sm:rounded-[30px] sm:p-9 lg:gap-8 lg:p-11">
          <Link href="/" className="focus-ring inline-flex w-fit items-center rounded-md transition hover:opacity-90">
            <BrandLockup variant="dark" iconSize={30} textClassName="text-[18px]" />
          </Link>
          <div>
            <h1 className="max-w-[520px] text-[28px] leading-[1.06] font-semibold tracking-[-0.04em] sm:text-[40px] sm:leading-[1.04] lg:text-[46px] xl:text-[52px]">
              {/* The brand slogan, same as the home page H1 (user, 2026-12-22): "applied" struck through. */}
              Don&rsquo;t get{" "}
              <s className="text-[var(--border-strong)] decoration-[3px]">applied</s>, get shortlisted.
            </h1>
            <p className="mt-3 max-w-[460px] text-[15px] leading-[1.6] text-[var(--border-strong)] sm:mt-4 sm:text-[18px]">
              Fresh jobs every morning, ranked against your resume. A tailored resume for each. The people who can refer
              you.
            </p>
          </div>
          <div className="hidden max-w-[420px] rounded-[22px] bg-[var(--off)] p-5 text-[var(--ink)] lg:block">
            <div className="flex items-baseline justify-between gap-2.5 text-[13px] text-[var(--grey)]">
              <span>Best match today</span>
              <span>6h ago</span>
            </div>
            <p className="mt-2.5 text-[48px] leading-none font-light tracking-[-0.04em] text-[var(--deep)] tabular-nums">
              92
            </p>
            <p className="mt-2 font-semibold text-[var(--ink)]">Senior Frontend Engineer</p>
            <p className="text-[13px] text-[var(--grey)]">Northwind Labs · Bengaluru · ₹28–36 LPA</p>
            <p className="mt-2 text-[13px] text-[var(--grey)]">Example</p>
          </div>
        </div>

        {/* Right form — only this panel scrolls on short screens */}
        <div className="flex items-center justify-center px-[18px] pt-6 pb-8 sm:p-10 lg:overflow-y-auto">
          <div className="w-full max-w-[400px]">
            <h2 className="text-[28px] font-semibold tracking-[-0.03em] text-[var(--foreground)] sm:text-[32px]">
              {isSignup ? "Create your account" : "Welcome back"}
            </h2>
            <p className="mt-1.5 text-[15px] text-[var(--muted)]">
              {isSignup
                ? "Jobs found for you, ranked against your resume."
                : "Log in to see this morning’s shortlist."}
            </p>

            <OAuthButtons
              isSignup={isSignup}
              next={params.get("next")}
              error={params.get("oauth_error")}
              initialProviders={initialProviders}
            />

            <div ref={tips.host} className="relative">
              <form ref={tips.form} noValidate onSubmit={submit} className="mt-4 space-y-3.5">
                {mfaToken !== null ? (
                  <>
                    <div className="rounded-[12px] border border-[var(--line)] bg-[var(--panel)] p-3 text-xs text-[var(--muted)]">
                      {useRecovery
                        ? "Enter one of the recovery codes you saved when you turned on 2FA. Each code works once."
                        : "Enter the 6-digit code from your authenticator app to finish signing in."}
                    </div>
                    <Field label={useRecovery ? "Recovery code" : "Authenticator code"}>
                      <input
                        required
                        autoFocus
                        inputMode={useRecovery ? "text" : "numeric"}
                        autoComplete="one-time-code"
                        autoCapitalize="off"
                        spellCheck={false}
                        maxLength={useRecovery ? 12 : 8}
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value)}
                        className={`${inputCls} font-mono tracking-[0.25em]`}
                        placeholder={useRecovery ? "abcd-efgh" : "123456"}
                      />
                    </Field>
                    <button
                      type="button"
                      onClick={() => (setUseRecovery(!useRecovery), setMfaCode(""), setError(null))}
                      className="text-xs font-medium text-[var(--muted)] underline hover:text-[var(--foreground)]"
                    >
                      {useRecovery ? "Use the authenticator app instead" : "Lost your phone? Use a recovery code"}
                    </button>
                    <ErrorBox message={error} onDismiss={() => setError(null)} />
                    <Button type="submit" variant="primary" size="lg" loading={loading} className="w-full">
                      Verify &amp; log in
                    </Button>
                    <button
                      type="button"
                      onClick={() => (setMfaToken(null), setMfaCode(""), setUseRecovery(false), setError(null))}
                      className="block w-full text-center text-xs text-[var(--muted)] hover:text-[var(--foreground)]"
                    >
                      Use a different account
                    </button>
                  </>
                ) : (
                  <>
                    {isSignup && (
                      <Field label="Full name">
                        <input
                          required
                          autoComplete="name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className={inputCls}
                          placeholder="Asha Sharma"
                        />
                      </Field>
                    )}
                    <Field label="Email">
                      <input
                        required
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className={inputCls}
                        placeholder="asha.rao@example.com"
                      />
                    </Field>
                    <Field
                      label="Password"
                      aside={
                        !isSignup && (
                          <Link
                            href="/forgot-password"
                            className="text-[13px] font-semibold text-[var(--foreground)] hover:underline"
                          >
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
                          className="absolute top-1/2 right-3 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--foreground)]"
                          aria-label={show ? "Hide password" : "Show password"}
                        >
                          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </Field>

                    {isSignup && tipsText && (
                      <label className="flex cursor-pointer items-start gap-2.5 text-[13px] leading-relaxed text-[var(--muted)]">
                        <input type="checkbox" className="mt-[3px]" checked={tipsOk} onChange={(e) => setTipsOk(e.target.checked)} />
                        {tipsText}
                      </label>
                    )}

                    <ErrorBox message={error} onDismiss={() => setError(null)} />

                    <Button type="submit" variant="primary" size="lg" loading={loading} className="mt-3 w-full">
                      {isSignup ? "Create account" : "Log in"}
                    </Button>
                  </>
                )}
                {isSignup && (
                  <p className="text-center text-xs leading-relaxed text-[var(--muted)]">
                    By signing up, you agree to our{" "}
                    <Link
                      href="/terms"
                      className="font-semibold whitespace-nowrap text-[var(--foreground)] underline underline-offset-4"
                    >
                      Terms
                    </Link>{" "}
                    and{" "}
                    <Link
                      href="/privacy"
                      className="font-semibold whitespace-nowrap text-[var(--foreground)] underline underline-offset-4"
                    >
                      Privacy Policy
                    </Link>
                    .
                  </p>
                )}
              </form>
            </div>

            {isSignup && params.get("deleted") && (
              <p className="mt-6 rounded-[12px] border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-center text-sm">
                Your account and data were deleted.
              </p>
            )}
            <p className="mt-[22px] text-center text-[14px] text-[var(--muted)]">
              {isSignup ? "Already have an account? " : "New here? "}
              <Link
                href={isSignup ? "/login" : "/signup"}
                className="font-semibold text-[var(--deep)] hover:underline dark:text-[var(--foreground)]"
              >
                {isSignup ? "Log in" : "Create a free account"}
              </Link>
              {!isSignup && " · free Sparks to start"}
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}

const OAUTH_CACHE_KEY = "applyalter:oauth-providers";
let cachedOAuthProviders: { id: string; name: string }[] | null = null;

function readCachedOAuthProviders(): { id: string; name: string }[] | null {
  if (cachedOAuthProviders !== null) return cachedOAuthProviders;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(OAUTH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      cachedOAuthProviders = parsed;
      return parsed;
    }
  } catch {
    /* private mode */
  }
  return null;
}

function writeCachedOAuthProviders(list: { id: string; name: string }[]) {
  cachedOAuthProviders = list;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(OAUTH_CACHE_KEY, JSON.stringify(list));
  } catch {
    /* private mode */
  }
}

/* "Continue with Google / GitHub / LinkedIn". Each is a plain link to the backend, which sends the browser to the
   provider and back (agent/oauth.py). Shows nothing until the admin has set a provider up. */
function OAuthButtons({
  isSignup,
  next,
  error,
  initialProviders,
}: {
  isSignup: boolean;
  next: string | null;
  error: string | null;
  initialProviders: { id: string; name: string }[] | null;
}) {
  const [fetchedProviders, setFetchedProviders] = useState<{ id: string; name: string }[] | null>(null);
  const [settled, setSettled] = useState(initialProviders !== null);
  // The provider's page can take a few seconds to open; show which button is working so nobody clicks again.
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => {
    if (initialProviders !== null) {
      writeCachedOAuthProviders(initialProviders);
    }

    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    if (initialProviders === null) {
      const cached = readCachedOAuthProviders();
      if (cached !== null) {
        Promise.resolve().then(() => {
          if (alive) setFetchedProviders(cached);
        });
      }

      const load = (attempt: number) => {
        api
          .oauthProviders()
          .then((r) => {
            if (!alive) return;
            const list = r.providers ?? [];
            setFetchedProviders(list);
            writeCachedOAuthProviders(list);
            setSettled(true);
          })
          .catch(() => {
            if (!alive) return;
            if (attempt < 2) {
              timer = setTimeout(() => load(attempt + 1), attempt === 0 ? 700 : 1800);
            } else {
              setSettled(true);
            }
          });
      };

      load(0);
    }

    // Coming back with the browser's Back button restores this page from cache: clear the spinner.
    const reset = () => setPending(null);
    window.addEventListener("pageshow", reset);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      window.removeEventListener("pageshow", reset);
    };
  }, [initialProviders]);

  const providers = initialProviders ?? fetchedProviders ?? [];
  const loading = initialProviders === null && fetchedProviders === null && !settled;
  const safeNext = safeNextPath(next);
  return (
    <div className="mt-7">
      {error && <ErrorBox message={error} />}
      {loading && providers.length === 0 && (
        <div className="space-y-2.5" aria-hidden="true">
          <div className="h-11 w-full animate-pulse rounded-xl border border-border bg-surface-2/60" />
          <div className="mt-6 flex items-center gap-3">
            <span className="h-px flex-1 bg-border" />
            <span className="h-3 w-20 rounded bg-surface-2/60" />
            <span className="h-px flex-1 bg-border" />
          </div>
        </div>
      )}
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
                className={`focus-ring flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-[12px] border-[1.5px] border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-[15px] font-bold text-[var(--deep)] transition hover:bg-[var(--mint)] dark:text-[var(--foreground)] ${pending && pending !== p.id ? "pointer-events-none opacity-50" : ""
                  } ${pending === p.id ? "cursor-wait" : ""}`}
              >
                {pending === p.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <ProviderLogo id={p.id} />}
                {pending === p.id ? `Opening ${p.name}…` : `${isSignup ? "Sign up" : "Continue"} with ${p.name}`}
              </a>
            ))}
          </div>
          <div className="mt-[22px] flex items-center gap-3 text-[13px] text-[var(--muted)]">
            <span className="h-px flex-1 bg-[var(--line)]" />
            or
            <span className="h-px flex-1 bg-[var(--line)]" />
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
  "focus-ring min-h-[44px] w-full rounded-[12px] border-[1.5px] border-[var(--border-strong)] dark:border-[var(--border)] bg-[var(--surface)] px-[13px] py-[11px] text-[15px] text-[var(--ink)] transition placeholder:text-muted focus:border-[var(--green)]";

export function Field({ label, aside, children }: { label: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="flex items-center justify-between">
        <span className="text-[14px] font-semibold">{label}</span>
        {aside}
      </span>
      {children}
    </label>
  );
}

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader active="auth" />
      <main id="main-content" className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-5 py-12 sm:py-16">
        <div className="card w-full max-w-md p-6 sm:p-8">
          <h1 className="text-[28px] font-semibold tracking-[-0.03em]">{title}</h1>
          {subtitle && <p className="mt-1.5 text-[15px] text-muted">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
