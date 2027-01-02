"use client";

import { ArrowRight, Check, Eye, EyeOff, FileText, Loader2, MapPin, Users } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { EXT_CONTINUE } from "@/lib/fromExtension";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { BrandLockup } from "@/components/BrandMark";
import { resetUserCache } from "@/components/Nav";
import { api, setAccount } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { useFieldTips } from "@/lib/fieldTips";
import { clearPreviewChoice, savePreviewChoice } from "@/lib/signupPreview";
import { HOME_AFTER_LOGIN } from "@/lib/siteMode";
import type { PublicJobsPreview } from "@/lib/types";
import { CodeHelp, useCodeState } from "./EmailCodeHelp";
import { FormError, badCls, badField, meantEmail } from "./FormError";
import { Button } from "./ui";
import { SmallPage } from "./ResultCard";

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
  const [email, setEmail] = useState("");
  // One screen for everybody (user, 2026-12-28): it never turns into a "log in" or a "create account" page. After the
  // email the password box opens under it, everything else stays where it is. null = the email isn't checked yet.
  const [account, setAccountKind] = useState<"new" | "password" | "google" | null>(null);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  // null = no 2FA step. "" = after a Google sign-in (?mfa=1): the server keeps the token in a cookie.
  const [mfaToken, setMfaToken] = useState<string | null>(() => (params.get("mfa") === "1" ? "" : null));
  const [mfaCode, setMfaCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  // The emailed code, on this same screen: its box opens where the password box was. A wrong address is corrected in the
  // email box itself (same account), which sends a new code there.
  const [otpPendingUserId, setOtpPendingUserId] = useState<number | null>(null);
  const [codeSentTo, setCodeSentTo] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpResending, setOtpResending] = useState(false);
  const emailBox = useRef<HTMLInputElement | null>(null);
  const [otpSent, setOtpSent] = useState(0); // goes up with every new code: what became of it is checked afresh
  const enteringCode = otpPendingUserId !== null && email.trim() === codeSentTo;
  const codeState = useCodeState(enteringCode, otpSent);
  const askedEmail = useRef(""); // the address we asked "did you mean" about: sent again, it counts as right
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bad = badField(error);
  const isSignup = mode === "signup";
  // The Terms box, on both forms. Log in remembers a tick this person made here before, so it's asked once per browser.
  const [agreed, setAgreed] = useState(false);
  const [freshTick, setFreshTick] = useState(false); // ticked now: a new account needs its own yes, not a kept one
  useEffect(() => {
    if (isSignup) return;
    try {
      if (localStorage.getItem(TERMS_TICKED_KEY)) setAgreed(true);
    } catch {
      /* storage blocked: they tick it again */
    }
  }, [isSignup]);
  const hasOAuth = initialProviders === null || initialProviders.length > 0;
  // Live geo-sorted preview for /signup: lets visitors see REAL jobs near their city before entering details.
  const [preview, setPreview] = useState<PublicJobsPreview | null>(null);
  const [pickRole, setPickRole] = useState("");
  const [pickCity, setPickCity] = useState("");
  const [previewBusy, setPreviewBusy] = useState(false);

  useEffect(() => {
    if (!isSignup) return;
    let alive = true;
    setPreviewBusy(true);
    api
      .publicJobsPreview(pickRole || undefined, pickCity || undefined, 3)
      .then((res) => {
        if (!alive) return;
        setPreview(res);
        savePreviewChoice({
          role: res.selected.role,
          city: res.selected.city,
          roleName: res.selected.role_name,
          cityName: res.selected.city_name,
          choseRole: !!pickRole,
          choseCity: !!pickCity,
        });
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setPreviewBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [isSignup, pickRole, pickCity]);

  const tips = useFieldTips(); // our red bubble on a wrong field instead of Chrome's grey one

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const id = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(id);
  }, [otpCooldown]);

  const finishAuth = useCallback((userId: number, usedRecoveryCode = false, toOnboarding = false) => {
    setAccount(userId); // other open tabs of a previous account switch at once
    const next = params.get("next");
    // Only allow same-site relative paths to prevent open redirects.
    resetUserCache();
    // A recovery code means the phone may be lost: go straight to the 2FA settings.
    const target = usedRecoveryCode
      ? "/account#mfa"
      : toOnboarding && next !== EXT_CONTINUE // the extension's page opens setup itself and ends back in the extension
        ? "/onboarding"
        : (safeNextPath(next) ?? HOME_AFTER_LOGIN);
    router.replace(target);
    router.refresh();
  }, [params, router]);

  const verifySignupOtp = useCallback(async (rawCode: string) => {
    const clean = rawCode.replace(/\D/g, "").slice(0, 6);
    if (clean.length !== 6) {
      setError("Enter the 6-digit code from your email.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.verifyEmailOtp(clean);
      trackEvent("email_verified", { method: "email_otp" });
      finishAuth(res.user.id, false, true);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not verify code";
      setError(message);
      setLoading(false);
    }
  }, [finishAuth]);

  function openCode(sentTo: string, wait: number) {
    setCodeSentTo(sentTo);
    setOtpCode("");
    setOtpCooldown(wait);
    setOtpSent((n) => n + 1);
  }

  async function resendSignupOtp() {
    if (otpCooldown > 0 || otpResending) return;
    setOtpResending(true);
    setError(null);
    try {
      const res = await api.sendEmailOtp();
      if (res.already_verified && otpPendingUserId) {
        finishAuth(otpPendingUserId, false, true);
        return;
      }
      openCode(codeSentTo, res.resend_in || 30);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend code");
    } finally {
      setOtpResending(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (enteringCode) {
      await verifySignupOtp(otpCode);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      if (mfaToken !== null) {
        const user = await api.mfaVerify(mfaToken, mfaCode);
        trackEvent("login", { method: mfaToken ? "email_mfa" : "oauth_mfa" });
        finishAuth(user.id, !!user.used_recovery_code);
        return;
      }
      if (otpPendingUserId !== null) {
        const res = await api.changeUnverifiedEmail(email.trim(), askedEmail.current === email);
        setEmail(res.email);
        openCode(res.email, res.resend_in || 30);
        setLoading(false);
        return;
      }
      if (account === null) {
        const { account: kind } = await api.emailCheck(email, askedEmail.current === email);
        if (kind === "new" && !freshTick) setAgreed(false);
        setPassword("");
        setAccountKind(kind);
        setLoading(false);
        return;
      }
      if (account === "google") {
        // no password to send: the same as pressing the Google button above
        document.querySelector<HTMLAnchorElement>('[data-oauth="google"]')?.click();
        setLoading(false);
        return;
      }
      if (account === "new") {
        if (isSignup && preview) {
          savePreviewChoice({
            role: preview.selected.role,
            city: preview.selected.city,
            roleName: preview.selected.role_name,
            cityName: preview.selected.city_name,
            choseRole: !!pickRole,
            choseCity: !!pickCity,
          });
        }
        const user = await api.signup("", email, password, null, true /* the Terms box is required */, true /* asked before */);
        rememberTermsTick();
        trackEvent("sign_up", { method: "email" });
        if (!user.email_verified && user.next_step === "verify_email") {
          setAccount(user.id);
          resetUserCache();
          setOtpPendingUserId(user.id);
          setEmail(user.email);
          openCode(user.email, 30);
          setLoading(false);
          return;
        }
        finishAuth(user.id, false, true);
        return;
      }
      const res = await api.login(email, password);
      rememberTermsTick();
      if ("mfa_required" in res) {
        setMfaToken(res.mfa_token);
        setMfaCode("");
        setLoading(false);
        return;
      }
      clearPreviewChoice(); // existing user logging in must never trigger starter-job seeding
      trackEvent("login", { method: "email" });
      finishAuth(res.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Something went wrong";
      if (meantEmail(message)) askedEmail.current = email;
      if (badField(message) === "email") setAccountKind(null); // about the address: back to where it can be corrected
      setError(message);
      setLoading(false);
    }
  }

  // Real openings to look at before signing up. Desktop: in the brand panel; phones: under the form, so the form is
  // what a new person sees first.
  const jobsPreview = isSignup && preview && (
    <div className="max-w-[500px] rounded-[20px] border border-[var(--line)] bg-[var(--surface)] p-3.5 text-[var(--ink)] sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-bold text-[var(--ink)]">Preview matches right now</span>
        <span role="status" className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[12px] font-bold text-[var(--success)] tabular-nums">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" aria-hidden="true" />
          {previewBusy ? "Updating…" : `${preview.total} open roles`}
        </span>
      </div>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {preview.roles.slice(0, 6).map((r) => {
          const active = preview.selected.role === r.slug;
          return (
            <button
              key={r.slug}
              type="button"
              aria-pressed={active}
              onClick={() => setPickRole(r.slug)}
              className={`focus-ring rounded-full border px-2.5 py-1 text-[12px] font-semibold transition ${
                active
                  ? "border-[var(--green)] bg-[var(--green)] text-white"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)]"
              }`}
            >
              {r.name.replace(" Developer", "").replace(" Engineer", "")}
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {preview.selected.detected_city && (
          <MapPin className="mr-0.5 h-3.5 w-3.5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
        )}
        {preview.cities.slice(0, 6).map((c) => {
          const active = preview.selected.city === c.slug;
          return (
            <button
              key={c.slug}
              type="button"
              aria-pressed={active}
              onClick={() => setPickCity(c.slug)}
              className={`focus-ring rounded-full border px-2.5 py-0.5 text-[12px] font-semibold transition ${
                active
                  ? "border-[var(--deep)] bg-[var(--deep)] text-white"
                  : "border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              {c.name}
            </button>
          );
        })}
      </div>

      <div className="mt-3 space-y-2">
        {preview.jobs.length > 0 ? (
          preview.jobs.map((j, idx) => (
            <div
              key={`${j.company}-${j.title}-${idx}`}
              className="flex items-center gap-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--accent-soft,var(--mint))] text-[13px] font-bold text-[var(--lead,var(--green))]">
                {(j.company || "?").slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-bold leading-tight text-[var(--ink)]">{j.title}</p>
                <p className="truncate text-[12px] text-[var(--muted)]">
                  {j.company} · {j.location}
                  {j.nearby && !j.remote ? " · Nearby" : ""}
                  {j.distance_km && j.distance_km > 0 ? ` · ~${j.distance_km} km` : ""}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-semibold text-[var(--muted)] capitalize">
                {j.level && j.level !== "unknown" ? j.level : j.remote ? "Remote" : "Open"}
              </span>
            </div>
          ))
        ) : (
          <p className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-4 text-center text-[13px] text-[var(--muted)]">
            Fresh openings sync daily — sign up free to run a live search for your role.
          </p>
        )}
      </div>

      <div className="mt-2.5 flex items-center justify-between text-[12px] text-[var(--muted)]">
        <span>
          {preview.selected.widened_label
            ? preview.selected.widened_label
            : preview.more_count > 0
              ? `+${preview.more_count} more matches unlocked inside`
              : "Updated from today’s job pool"}
        </span>
        {preview.skills.length > 0 && (
          <span className="truncate pl-2 font-semibold text-[var(--lead,var(--green))]">
            {preview.skills.slice(0, 2).join(" · ")}
          </span>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--background)]">
      <main
        id="main-content"
        className="grid flex-1 grid-cols-1 bg-[var(--background)] lg:h-dvh lg:overflow-hidden lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
      >
        {/* Brand panel (user, 2026-12-31, from their picture): dark in every theme, a glow and a ribbon of light, the slogan
            and a glass example card. Desktop: left, full height. Tablet/phone: on top, without ribbon and card. */}
        <div className="auth-art relative isolate m-2.5 flex flex-col justify-between gap-[18px] overflow-hidden rounded-[20px] p-6 text-white [scrollbar-width:none] lg:overflow-y-auto max-sm:gap-3 max-sm:p-5 sm:m-3.5 sm:gap-5 sm:p-9 lg:gap-8 lg:p-10 xl:px-11">
          <Ribbon />
          <Link href="/" className="focus-ring inline-flex w-fit items-center rounded-[8px] transition hover:opacity-90">
            <BrandLockup variant="dark" iconSize={30} textClassName="text-[20px]" />
          </Link>
          <div>
            <h1 className="max-w-[520px] text-[28px] leading-[1.06] font-semibold tracking-[-0.04em] sm:text-[40px] sm:leading-[1.04] lg:text-[48px] xl:text-[52px]">
              {/* The brand slogan, same as the home page H1 (user, 2026-12-22): "applied" struck through. */}
              Don&rsquo;t get{" "}
              <s className="auth-word decoration-[3px]">applied</s>, get <span className="auth-word">shortlisted.</span>
            </h1>
            <p className={`mt-3 max-w-[460px] text-[15px] leading-[1.55] text-balance text-[var(--on-deep-faint)] sm:mt-3.5 sm:text-[16px] ${isSignup ? "max-lg:hidden" : ""}`}>
              {isSignup && preview
                ? "Tap your role & city below to preview real jobs from today’s pool — no OTP or resume needed to look around."
                : "Fresh jobs every morning, ranked against your resume. A tailored resume for each. The people who can refer you."}
            </p>
          </div>

          {isSignup && preview ? (
            <div className="auth-glass hidden max-w-[500px] rounded-[20px] lg:block">{jobsPreview}</div>
          ) : (
            <ExampleMatch />
          )}
        </div>

        {/* Right form — only this panel scrolls on short screens. The card hangs from a fixed height, so it grows downwards when
            the password box opens and the heading doesn't jump. */}
        <div className={`flex justify-center px-[18px] pt-4 pb-8 sm:p-10 lg:overflow-y-auto lg:pb-6 ${isSignup ? "lg:pt-[max(24px,calc(50dvh-330px))]" : "lg:pt-[max(24px,calc(50dvh-290px))]"}`}>
          <div className="auth-card h-fit w-full max-w-[444px] rounded-[20px] border border-[var(--line)] bg-[var(--surface)] px-5 py-7 sm:px-9 sm:py-9">
            {isSignup && preview && preview.total > 0 && (
              <div className="mx-auto mb-4 flex w-fit items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--accent-soft,var(--mint))] px-3 py-1 text-[13px] font-bold text-[var(--ink)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" aria-hidden="true" />
                {preview.total} {preview.selected.role_name.replace(" Developer", "")} jobs ready
                {preview.selected.city !== "india" ? ` near ${preview.selected.city_name}` : " in India"}
              </div>
            )}
            <h2 className="text-center text-[28px] leading-[1.15] font-semibold tracking-[-0.03em] text-[var(--foreground)] sm:text-[32px]">
              {mfaToken !== null ? "One more step" : "Join ApplyAlter"}
            </h2>
            <p className="mt-2 text-center text-[15px] text-balance text-[var(--muted)]">
              {otpPendingUserId !== null
                ? "Last step: enter the code we emailed you."
                : mfaToken !== null
                  ? "Your account asks for a code too."
                  : isSignup
                    ? "Google or email: 100 free Sparks unlock after quick verification."
                    : "Create an account or sign in to get started"}
            </p>

            {otpPendingUserId === null && mfaToken === null && (
              <OAuthButtons
                next={params.get("next")}
                error={params.get("oauth_error")}
                initialProviders={initialProviders}
              />
            )}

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
                        onChange={(e) => (setMfaCode(e.target.value), setError(null))}
                        aria-invalid={bad === "code" || undefined}
                        className={`${inputCls} font-mono tracking-[0.25em]${badCls(bad === "code")}`}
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
                    <FormError message={error} />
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
                    <Field label="Email">
                      <input
                        ref={emailBox}
                        required
                        type="email"
                        name="email"
                        spellCheck={false}
                        autoComplete="email"
                        value={email}
                        readOnly={loading}
                        onChange={(e) => {
                          // another address: what it needs is asked again
                          setEmail(e.target.value);
                          setAccountKind(null);
                          setPassword("");
                          setError(null);
                        }}
                        aria-invalid={bad === "email" || undefined}
                        className={`${inputCls}${badCls(bad === "email")}`}
                        placeholder="you@example.com"
                      />
                    </Field>
                    {enteringCode && (
                      <Field
                        label="6-digit code"
                        aside={
                          <button
                            type="button"
                            disabled={otpCooldown > 0 || otpResending}
                            onClick={() => void resendSignupOtp()}
                            className="text-[13px] font-semibold text-[var(--foreground)] hover:underline disabled:cursor-default disabled:text-[var(--muted)] disabled:no-underline"
                          >
                            {otpResending ? "Sending…" : otpCooldown > 0 ? `Send again in ${otpCooldown}s` : "Send again"}
                          </button>
                        }
                      >
                        <input
                          key={otpSent /* a new code: an empty box with the cursor in it */}
                          autoFocus
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={7}
                          value={otpCode}
                          onChange={(e) => {
                            const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                            setOtpCode(digits);
                            setError(null);
                            if (digits.length === 6 && !loading) void verifySignupOtp(digits);
                          }}
                          aria-invalid={bad === "code" || undefined}
                          className={`${inputCls}${badCls(bad === "code")}`}
                          placeholder="Enter the code"
                        />
                      </Field>
                    )}
                    {account === "google" && (
                      <p role="status" className="text-[14px] leading-[1.5] text-[var(--muted)]">
                        This email signs in with Google, no password needed.{" "}
                        <Link href="/forgot-password" onClick={() => keepForForgot(email)} className="font-semibold text-[var(--foreground)] hover:underline">
                          Set a password
                        </Link>
                      </p>
                    )}
                    {otpPendingUserId === null && (account === "new" || account === "password") && (
                      <Field
                        label={account === "new" ? "Choose a password" : "Password"}
                        aside={
                          account === "password" && (
                            <Link
                              href="/forgot-password"
                              onClick={() => keepForForgot(email)}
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
                            autoFocus
                            type={show ? "text" : "password"}
                            name="password"
                            spellCheck={false}
                            autoComplete={account === "new" ? "new-password" : "current-password"}
                            minLength={account === "new" ? 8 : undefined}
                            value={password}
                            onChange={(e) => (setPassword(e.target.value), setError(null))}
                            aria-invalid={bad === "password" || undefined}
                            className={`${inputCls} pr-11${badCls(bad === "password")}`}
                            placeholder={account === "new" ? "8 or more characters" : "Enter your password"}
                          />
                          <button
                            type="button"
                            onClick={() => setShow((v) => !v)}
                            className="focus-ring absolute top-1/2 right-1.5 -translate-y-1/2 rounded-[8px] p-2 text-[var(--muted)] hover:text-[var(--foreground)]"
                            aria-label={show ? "Hide password" : "Show password"}
                          >
                            {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </Field>
                    )}
                    <FormError message={error} onUseEmail={(better) => (setEmail(better), setError(null))} />
                    {otpPendingUserId === null && <TermsBox agreed={agreed} onChange={(on) => (setAgreed(on), setFreshTick(on))} />}
                    <Button type="submit" variant="primary" size="lg" loading={loading} className="auth-go mt-3 w-full">
                      Continue <ArrowRight className="h-[18px] w-[18px]" aria-hidden="true" />
                    </Button>
                    {enteringCode && <CodeHelp state={codeState} onChangeEmail={() => emailBox.current?.select()} />}
                  </>
                )}
              </form>
            </div>

            {isSignup && params.get("deleted") && (
              <p className="mt-6 rounded-[12px] border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-center text-sm">
                Your account and data were deleted.
              </p>
            )}
            {/* Google makes an account without the box above: this line covers it. */}
            {hasOAuth && otpPendingUserId === null && mfaToken === null && (
              <p className="mt-5 text-center text-[12px] leading-[18px] text-balance text-[var(--muted)]">
                By continuing, you agree to our Terms of Service and Privacy Policy.
              </p>
            )}
            {jobsPreview && otpPendingUserId === null && (
              <div className="mt-8 lg:hidden">
                <p className="mb-3 text-center text-[14px] text-[var(--muted)]">
                  Just looking? Tap a role and city to see real jobs first.
                </p>
                {jobsPreview}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

/** The ribbon of light behind the slogan. Colours: --art-1 / --art-2 (globals.css, palettes.css). */
function Ribbon() {
  const top = "M0 378 C 120 378 190 452 300 492 S 452 536 540 446 S 640 330 714 318";
  const low = "M0 470 C 90 440 180 436 280 470 S 470 540 560 452 S 660 392 714 386";
  return (
    <svg className="absolute inset-0 -z-10 hidden h-full w-full lg:block" viewBox="0 0 714 680" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="auth-ribbon" x1="0" x2="1">
          <stop offset="0" stopColor="var(--art-1)" stopOpacity="0.55" />
          <stop offset="0.35" stopColor="var(--art-1)" />
          <stop offset="0.72" stopColor="var(--art-3)" />
          <stop offset="1" stopColor="var(--art-2)" />
        </linearGradient>
        <filter id="auth-soft" x="-10%" y="-30%" width="120%" height="160%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>
      <path d={`${top} L 714 386 C 660 392 648 364 560 452 S 380 504 280 470 S 90 440 0 470 Z`} fill="url(#auth-ribbon)" opacity="0.2" />
      {[top, low].map((d) => (
        <g key={d} fill="none" stroke="url(#auth-ribbon)">
          <path d={d} strokeWidth="9" opacity="0.5" filter="url(#auth-soft)" />
          <path d={d} strokeWidth="1.6" opacity="0.85" vectorEffect="non-scaling-stroke" />
        </g>
      ))}
    </svg>
  );
}

/** What a match looks like: an example, and it says so. */
function ExampleMatch() {
  return (
    <div className="auth-glass hidden max-w-[400px] rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-[18px] text-[var(--ink)] lg:block">
      <div className="flex items-baseline justify-between gap-2.5 text-[13px] text-[var(--muted)]">
        <span>Best match today</span>
        <span>6h ago</span>
      </div>
      <div className="mt-3 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-2.5">
            <span className="auth-word text-[48px] leading-none font-medium tracking-[-0.04em] tabular-nums">92</span>
            <span className="grid h-7 w-7 place-items-center rounded-full border-[3px] border-[var(--art-1)] text-[var(--art-1)]" aria-hidden="true">
              <Check className="h-3.5 w-3.5" strokeWidth={3} />
            </span>
          </p>
          <p className="mt-3 text-[16px] font-semibold">Senior Frontend Engineer</p>
          <p className="mt-0.5 text-[13px] text-[var(--muted)]">Northwind Labs · Bengaluru · Example</p>
        </div>
        <ResumePicture />
      </div>
      <div className="mt-3.5 flex flex-wrap gap-2 text-[13px]">
        {[
          { icon: FileText, text: "Resume ready" },
          { icon: Users, text: "3 people who can refer you" },
        ].map(({ icon: Icon, text }) => (
          <span key={text} className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-white/5 px-2.5 py-1">
            <Icon className="h-3.5 w-3.5 text-[var(--art-1)]" aria-hidden="true" />
            {text}
          </span>
        ))}
      </div>
    </div>
  );
}

function ResumePicture() {
  const bar = (x: number, y: number, w: number, o = 0.3) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height="3" rx="1.5" opacity={o} />;
  return (
    <svg viewBox="0 0 98 88" className="h-[88px] w-[98px] shrink-0 rounded-[8px] border border-white/15 bg-white/10" fill="#fff" aria-hidden="true">
      <circle cx="15" cy="15" r="8" opacity="0.45" />
      <rect x="31" y="0" width="1" height="88" opacity="0.14" />
      <rect x="38" y="10" width="34" height="4" rx="2" opacity="0.6" />
      {bar(38, 18, 24)}
      {[30, 48, 66].flatMap((y) => [bar(38, y, 16, 0.55), bar(38, y + 6, 52), bar(38, y + 11, 44)])}
      {[32, 38, 44, 58, 64, 70].map((y) => bar(8, y, y % 4 ? 15 : 12))}
    </svg>
  );
}

const TERMS_TICKED_KEY = "applyalter:terms-ticked";

function rememberTermsTick() {
  try {
    localStorage.setItem(TERMS_TICKED_KEY, "1");
  } catch {
    /* storage blocked: they tick it again next time */
  }
}

/** The typed address, for the reset page. Not in the link: an email in an address ends up in logs and analytics. */
export const FORGOT_EMAIL_KEY = "aa_forgot_email";
function keepForForgot(email: string) {
  try {
    sessionStorage.setItem(FORGOT_EMAIL_KEY, email.trim());
  } catch {
    /* storage blocked: they type it there */
  }
}

function TermsBox({ agreed, onChange }: { agreed: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="mt-3 flex cursor-pointer items-start gap-[7px] text-[13px] leading-[20px] text-[var(--foreground)] sm:text-[14px]">
      <input
        required
        type="checkbox"
        name="terms"
        checked={agreed}
        onChange={(e) => onChange(e.target.checked)}
        className="agree-box focus-ring mt-px"
      />
      <span>
        I agree to the <LegalLinks />
      </span>
    </label>
  );
}

/** New tab: reading them never loses what was typed in the form. */
function LegalLinks() {
  const cls =
    "whitespace-nowrap font-medium text-[var(--accent)] underline decoration-1 underline-offset-[3px] transition hover:decoration-2";
  return (
    <>
      <Link href="/terms" target="_blank" className={cls}>
        Terms of Service
      </Link>{" "}
      and{" "}
      <Link href="/privacy" target="_blank" className={cls}>
        Privacy Policy
      </Link>
    </>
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

/* "Continue with Google", above the email box. Each is a plain link to the backend, which sends the browser to the
   provider and back (agent/oauth.py). Shows nothing until the admin has set a provider up. */
function OAuthButtons({
  next,
  error,
  initialProviders,
}: {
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
      <FormError message={error} className="mb-4" />
      {loading && providers.length === 0 && (
        <div className="space-y-2.5" aria-hidden="true">
          <div className="h-12 w-full animate-pulse rounded-[12px] border border-border bg-surface-2/60" />
          <div className="flex items-center gap-3 pt-3.5">
            <span className="h-px flex-1 bg-border" />
            <span className="h-3 w-36 rounded bg-surface-2/60" />
            <span className="h-px flex-1 bg-border" />
          </div>
        </div>
      )}
      {providers.length > 0 && (
        <>
          <div className="space-y-2.5">
            {providers.map((p) => (
              <a
                key={p.id}
                data-oauth={p.id}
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
                {pending === p.id ? `Opening ${p.name}…` : `Continue with ${p.name}`}
              </a>
            ))}
          </div>
          <div className="mt-6 flex items-center gap-3 text-[14px] text-[var(--muted)]">
            <span className="h-px flex-1 bg-[var(--line)]" />
            or continue with email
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
  return null;
}

export const inputCls =
  "focus-ring min-h-[44px] w-full rounded-[12px] border-[1.5px] border-[var(--border-strong)] dark:border-[var(--border)] bg-[var(--surface)] px-[13px] py-[11px] text-[15px] text-[var(--ink)] transition placeholder:text-muted focus:border-[var(--green)]";

export function Field({ label, aside, children }: { label: string; aside?: React.ReactNode; children: React.ReactNode }) {
  // `aside` (Send again, Forgot password?) stands outside the <label>: a label belongs to the first control inside it, so
  // pressing the words "6-digit code" pressed "Send again", and a screen reader never heard the box's name.
  return (
    <div className="relative">
      <label className="block space-y-1.5">
        <span className="block text-[14px] font-semibold">{label}</span>
        {children}
      </label>
      {aside && <span className="absolute top-0 right-0 flex items-center">{aside}</span>}
    </div>
  );
}

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <SmallPage>
      <div className="card w-full max-w-[440px] p-6 sm:p-9">
        <h1 className="text-[24px] leading-tight text-balance sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-2 text-[15px] text-muted">{subtitle}</p>}
        <div className="mt-7">{children}</div>
      </div>
    </SmallPage>
  );
}
