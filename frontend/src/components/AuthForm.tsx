"use client";

import { Eye, EyeOff, Loader2, Mail, MapPin } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { BrandLockup } from "@/components/BrandMark";
import { resetUserCache } from "@/components/Nav";
import { api, setAccount } from "@/lib/api";
import { trackEvent } from "@/lib/analytics";
import { useFieldTips } from "@/lib/fieldTips";
import { clearPreviewChoice, savePreviewChoice } from "@/lib/signupPreview";
import { HOME_AFTER_LOGIN } from "@/lib/siteMode";
import type { PublicJobsPreview } from "@/lib/types";
import { ChangeEmail, CodeHelp, useCodeState } from "./EmailCodeHelp";
import { FormError, badCls, badField, meantEmail } from "./FormError";
import { Button } from "./ui";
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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  // null = no 2FA step. "" = after a Google sign-in (?mfa=1): the server keeps the token in a cookie.
  const [mfaToken, setMfaToken] = useState<string | null>(() => (params.get("mfa") === "1" ? "" : null));
  const [mfaCode, setMfaCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  // Option 2 inline 6-digit email OTP step right on the /signup card (never leaves the tab)
  const [otpPendingUserId, setOtpPendingUserId] = useState<number | null>(null);
  const [otpDigits, setOtpDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpResending, setOtpResending] = useState(false);
  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [otpSent, setOtpSent] = useState(0); // goes up with every new code: what became of it is checked afresh
  const [changingEmail, setChangingEmail] = useState(false);
  const codeState = useCodeState(otpPendingUserId !== null && !changingEmail, otpSent);
  const askedEmail = useRef(""); // the address we asked "did you mean" about: sent again, it counts as right
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bad = badField(error);
  const isSignup = mode === "signup";
  // The Terms box, on both forms. Log in remembers a tick this person made here before, so it's asked once per browser.
  const [agreed, setAgreed] = useState(false);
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
      : toOnboarding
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
      // A wrong code: empty boxes to type the next one into (a full set would send itself again on the first digit).
      if (badField(message) === "code") setOtpDigits(["", "", "", "", "", ""]);
      setError(message);
      setLoading(false);
    }
  }, [finishAuth]);

  function handleOtpChange(idx: number, raw: string) {
    const digits = raw.replace(/\D/g, "");
    setError(null);
    if (!digits) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[idx] = "";
        return next;
      });
      return;
    }
    if (digits.length > 1) {
      const filled = ["", "", "", "", "", ""];
      for (let i = 0; i < Math.min(6, digits.length); i += 1) filled[i] = digits[i];
      setOtpDigits(filled);
      const focusIdx = Math.min(5, digits.length - 1);
      otpRefs.current[focusIdx]?.focus();
      if (digits.length >= 6) void verifySignupOtp(digits.slice(0, 6));
      return;
    }
    const next = [...otpDigits];
    next[idx] = digits;
    setOtpDigits(next);
    if (idx < 5) otpRefs.current[idx + 1]?.focus();
    const joined = next.join("");
    if (joined.length === 6) void verifySignupOtp(joined);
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
      setOtpDigits(["", "", "", "", "", ""]);
      setOtpCooldown(res.resend_in || 30);
      setOtpSent((n) => n + 1);
      otpRefs.current[0]?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend code");
    } finally {
      setOtpResending(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (otpPendingUserId !== null) {
      await verifySignupOtp(otpDigits.join(""));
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
      if (isSignup) {
        if (preview) {
          savePreviewChoice({
            role: preview.selected.role,
            city: preview.selected.city,
            roleName: preview.selected.role_name,
            cityName: preview.selected.city_name,
            choseRole: !!pickRole,
            choseCity: !!pickCity,
          });
        }
        const sure = askedEmail.current === email;
        const user = await api.signup("", email, password, null, true /* the Terms box is required */, sure);
        rememberTermsTick();
        trackEvent("sign_up", { method: "email" });
        if (!user.email_verified && user.next_step === "verify_email") {
          setAccount(user.id);
          resetUserCache();
          setOtpPendingUserId(user.id);
          setOtpDigits(["", "", "", "", "", ""]);
          setOtpCooldown(30);
          setLoading(false);
          setTimeout(() => otpRefs.current[0]?.focus(), 50);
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
      setError(message);
      setLoading(false);
    }
  }

  // Real openings to look at before signing up. Desktop: in the brand panel; phones: under the form, so the form is
  // what a new person sees first.
  const jobsPreview = isSignup && preview && (
    <div className="max-w-[500px] rounded-[20px] bg-[var(--off)] p-3.5 text-[var(--ink)] shadow-[0_20px_50px_rgba(0,0,0,0.12)] sm:rounded-[22px] sm:p-4 lg:shadow-[0_20px_50px_rgba(0,0,0,0.28)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-bold text-[var(--ink)]">Preview matches right now</span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--success-soft)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--success)] tabular-nums">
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
              onClick={() => setPickRole(r.slug)}
              className={`focus-ring rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition ${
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
              onClick={() => setPickCity(c.slug)}
              className={`focus-ring rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold transition ${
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
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[var(--accent-soft,var(--mint))] text-[13px] font-bold text-[var(--green)]">
                {(j.company || "?").slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-bold leading-tight text-[var(--ink)]">{j.title}</p>
                <p className="truncate text-[11.5px] text-[var(--muted)]">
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
          <p className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3 py-4 text-center text-[12.5px] text-[var(--muted)]">
            Fresh openings sync daily — sign up free to run a live search for your role.
          </p>
        )}
      </div>

      <div className="mt-2.5 flex items-center justify-between text-[11.5px] text-[var(--muted)]">
        <span>
          {preview.selected.widened_label
            ? preview.selected.widened_label
            : preview.more_count > 0
              ? `+${preview.more_count} more matches unlocked inside`
              : "Updated from today’s job pool"}
        </span>
        {preview.skills.length > 0 && (
          <span className="truncate pl-2 font-semibold text-[var(--green)]">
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
        {/* Brand panel: a rounded green card. Desktop: left, full height. Tablet/phone: on top, without the example card */}
        <div className="m-2.5 flex flex-col justify-between gap-[18px] rounded-[24px] bg-[var(--deep)] p-6 text-white max-sm:gap-3 max-sm:p-5 sm:m-3.5 sm:gap-5 sm:rounded-[30px] sm:p-9 lg:gap-8 lg:p-11">
          <Link href="/" className="focus-ring inline-flex w-fit items-center rounded-md transition hover:opacity-90">
            <BrandLockup variant="dark" iconSize={30} textClassName="text-[18px]" />
          </Link>
          <div>
            <h1 className="max-w-[520px] text-[28px] leading-[1.06] font-semibold tracking-[-0.04em] sm:text-[40px] sm:leading-[1.04] lg:text-[46px] xl:text-[52px]">
              {/* The brand slogan, same as the home page H1 (user, 2026-12-22): "applied" struck through. */}
              Don&rsquo;t get{" "}
              <s className="text-[var(--on-deep-muted)] decoration-[3px]">applied</s>, get shortlisted.
            </h1>
            <p className={`mt-3 max-w-[460px] text-[15px] leading-[1.55] text-[var(--on-deep-faint)] sm:mt-3.5 sm:text-[17px] ${isSignup ? "max-lg:hidden" : ""}`}>
              {isSignup
                ? "Tap your role & city below to preview real jobs from today’s pool — no OTP or resume needed to look around."
                : "Fresh jobs every morning, ranked against your resume. A tailored resume for each. The people who can refer you."}
            </p>
          </div>

          {isSignup && preview ? (
            <div className="hidden lg:block">{jobsPreview}</div>
          ) : (
            <div className="hidden max-w-[420px] rounded-[22px] bg-[var(--off)] p-5 text-[var(--ink)] lg:block">
              <div className="flex items-baseline justify-between gap-2.5 text-[13px] text-[var(--grey)]">
                <span>Best match today</span>
                <span>6h ago</span>
              </div>
              <p className="mt-2.5 text-[48px] leading-none font-light tracking-[-0.04em] text-[var(--ink)] tabular-nums">
                92
              </p>
              <p className="mt-2 font-semibold text-[var(--ink)]">Senior Frontend Engineer</p>
              <p className="text-[13px] text-[var(--grey)]">Northwind Labs · Bengaluru · Example</p>
            </div>
          )}
        </div>

        {/* Right form — only this panel scrolls on short screens */}
        <div className="flex items-center justify-center px-[18px] pt-6 pb-8 sm:p-10 lg:overflow-y-auto">
          <div className="w-full max-w-[400px]">
            {isSignup && preview && preview.total > 0 && (
              <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--accent-soft,var(--mint))] px-3 py-1 text-[12.5px] font-bold text-[var(--ink)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" aria-hidden="true" />
                {preview.total} {preview.selected.role_name.replace(" Developer", "")} jobs ready
                {preview.selected.city !== "india" ? ` near ${preview.selected.city_name}` : " in India"}
              </div>
            )}
            <h2 className="text-[28px] font-semibold tracking-[-0.03em] text-[var(--foreground)] sm:text-[32px]">
              {otpPendingUserId !== null
                ? changingEmail
                  ? "Correct your email"
                  : "Check your inbox"
                : isSignup
                  ? "Save your shortlist"
                  : "Welcome back"}
            </h2>
            <p className="mt-1.5 text-[15px] text-[var(--muted)]">
              {otpPendingUserId !== null && changingEmail ? (
                "Your account stays the same. The code goes to the new address."
              ) : otpPendingUserId !== null ? (
                <>
                  Enter the 6-digit code we sent to{" "}
                  <b className="text-[var(--foreground)]">{email}</b>.
                </>
              ) : isSignup ? (
                "Sign up once with Google or email — 100 free Sparks unlock after quick verification."
              ) : (
                "Log in to see this morning’s shortlist."
              )}
            </p>

            {otpPendingUserId === null && (
              <OAuthButtons
                isSignup={isSignup}
                next={params.get("next")}
                error={params.get("oauth_error")}
                initialProviders={initialProviders}
              />
            )}

            <div ref={tips.host} className="relative">
              <form ref={tips.form} noValidate onSubmit={submit} className="mt-4 space-y-3.5">
                {otpPendingUserId !== null && changingEmail ? (
                  <ChangeEmail
                    current={email}
                    onCancel={() => setChangingEmail(false)}
                    onChanged={(changed, wait) => {
                      setEmail(changed);
                      setOtpDigits(["", "", "", "", "", ""]);
                      setOtpCooldown(wait);
                      setOtpSent((n) => n + 1);
                      setError(null);
                      setChangingEmail(false);
                      setTimeout(() => otpRefs.current[0]?.focus(), 50);
                    }}
                  />
                ) : otpPendingUserId !== null ? (
                  <>
                    <div className="flex flex-col items-center rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-5 py-6 shadow-[0_8px_24px_rgba(28,43,34,0.06)]">
                      <span className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-[var(--success-soft)] text-[var(--green)]">
                        <Mail className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div className="mt-5 flex items-center justify-center gap-2">
                        {otpDigits.map((d, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            {idx === 3 && <span className="font-bold text-[var(--muted)]" aria-hidden="true">–</span>}
                            <input
                              ref={(el) => {
                                otpRefs.current[idx] = el;
                              }}
                              type="text"
                              inputMode="numeric"
                              autoComplete={idx === 0 ? "one-time-code" : "off"}
                              aria-label={`Digit ${idx + 1}`}
                              maxLength={6}
                              value={d}
                              onChange={(e) => handleOtpChange(idx, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Backspace" && !otpDigits[idx] && idx > 0) {
                                  otpRefs.current[idx - 1]?.focus();
                                } else if (e.key === "ArrowLeft" && idx > 0) {
                                  otpRefs.current[idx - 1]?.focus();
                                } else if (e.key === "ArrowRight" && idx < 5) {
                                  otpRefs.current[idx + 1]?.focus();
                                }
                              }}
                              className={`focus-ring h-[54px] w-[44px] rounded-[12px] border-[1.5px] text-center text-[22px] font-bold text-[var(--ink)] transition sm:w-[48px] ${
                                d
                                  ? "border-[var(--green)] bg-[var(--success-soft)]/40"
                                  : "border-[var(--border-strong)] bg-[var(--background)] focus:border-[var(--green)] focus:bg-[var(--surface)]"
                              }${badCls(bad === "code")}`}
                              aria-invalid={bad === "code" || undefined}
                            />
                          </div>
                        ))}
                      </div>
                      <p className="mt-2.5 text-[11.5px] text-[var(--muted)]">
                        Tip: Paste the full 6-digit code directly.
                      </p>

                      <div className="mt-4 w-full">
                        <FormError message={error} />
                      </div>

                      <Button type="submit" variant="primary" size="lg" loading={loading} className="mt-4 w-full">
                        Verify &amp; continue →
                      </Button>

                      <div className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[12.5px] text-[var(--muted)]">
                        <button
                          type="button"
                          disabled={otpCooldown > 0 || otpResending}
                          onClick={() => void resendSignupOtp()}
                          className="font-semibold text-[var(--green)] hover:underline disabled:cursor-not-allowed disabled:text-[var(--muted)] disabled:no-underline"
                        >
                          {otpResending
                            ? "Sending…"
                            : otpCooldown > 0
                              ? `Resend in ${otpCooldown}s`
                              : "Resend code"}
                        </button>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => {
                            setError(null);
                            setChangingEmail(true);
                          }}
                          className="font-medium hover:text-[var(--foreground)] hover:underline"
                        >
                          Wrong email? Change it
                        </button>
                      </div>

                      <div className="mt-3 w-full">
                        <CodeHelp state={codeState} onChangeEmail={() => (setError(null), setChangingEmail(true))} />
                      </div>

                      <span className="mt-4 inline-flex items-center rounded-full bg-[var(--success-soft)] px-3 py-1 text-[11.5px] font-semibold text-[var(--green)]">
                        ✦ Unlocks 100 free Sparks immediately
                      </span>
                    </div>
                  </>
                ) : mfaToken !== null ? (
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
                        required
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => (setEmail(e.target.value), setError(null))}
                        aria-invalid={bad === "email" || undefined}
                        className={`${inputCls}${badCls(bad === "email")}`}
                        placeholder="you@example.com"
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
                          onChange={(e) => (setPassword(e.target.value), setError(null))}
                          aria-invalid={bad === "password" || undefined}
                          className={`${inputCls} pr-11${badCls(bad === "password")}`}
                          placeholder={isSignup ? "Create a password (8+ characters)" : "Enter your password"}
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

                    <FormError message={error} onUseEmail={(better) => (setEmail(better), setError(null))} />

                    <label className="mt-3 flex cursor-pointer items-start gap-[7px] text-[13px] leading-[20px] text-[var(--foreground)] sm:text-[14px]">
                      <input
                        required
                        type="checkbox"
                        name="terms"
                        checked={agreed}
                        onChange={(e) => setAgreed(e.target.checked)}
                        className="agree-box focus-ring mt-px"
                      />
                      <span>
                        I agree to the <LegalLinks />
                      </span>
                    </label>

                    <Button type="submit" variant="primary" size="lg" loading={loading} className="mt-3 w-full">
                      {loading
                        ? isSignup
                          ? "Creating account…"
                          : "Logging in…"
                        : isSignup
                          ? "Create account"
                          : "Log in"}
                    </Button>
                  </>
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
            {/* Google makes an account without the box above, from the login page too: this line covers it. */}
            {hasOAuth && otpPendingUserId === null && (
              <p className="mt-4 text-center text-[12px] leading-[18px] text-[var(--muted)]">
                {isSignup ? "Signing up" : "Continuing"} with Google means you agree to these too.
              </p>
            )}
            {jobsPreview && otpPendingUserId === null && (
              <div className="mt-8 lg:hidden">
                <p className="mb-3 text-center text-[13.5px] text-[var(--muted)]">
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

const TERMS_TICKED_KEY = "applyalter:terms-ticked";

function rememberTermsTick() {
  try {
    localStorage.setItem(TERMS_TICKED_KEY, "1");
  } catch {
    /* storage blocked: they tick it again next time */
  }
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

/* "Continue with Google". Each is a plain link to the backend, which sends the browser to the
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
      <FormError message={error} />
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
