import { duration } from "@/lib/coinValidity";
import { sparks } from "@/lib/sparks";
import type { TeamMember } from "@/lib/types";

export type PlanCard = {
  code: string;
  name: string;
  price: string;
  per: string;
  tag: string;
  points: string[];
  cta: string;
  featured?: boolean;
};

export type ApiPricing = {
  packs: { code: string; name: string; price_inr: number; coins: number }[];
  rates: Record<string, number>;
  labels: Record<string, string>;
  signup_coins: number;
  signup_days: number;
  purchase_days: number;
  refund_hours: number;
  refund_max_use_pct: number;
  daily_enabled: boolean;
  daily_coins: number;
  streak_days: number;
  streak_bonus: number;
  /** "Your own amount": the same limits the Buy popup and checkout use (coins.custom_limits). */
  custom: { enabled: boolean; min_inr: number; min_coins: number; max_coins: number };
};

// Fallback defaults when backend API is temporarily unreachable (matches backend/agent/coins.py).
export const FALLBACK_PRICING: ApiPricing = {
  packs: [
    { code: "c99", name: "Starter", price_inr: 99, coins: 450 },
    { code: "c199", name: "Popular", price_inr: 199, coins: 1000 },
    { code: "c499", name: "Pro", price_inr: 499, coins: 2700 },
  ],
  rates: {
    score: 1,
    email: 1,
    linkedin_note: 1,
    form_answer: 1,
    cover_letter: 2,
    resume: 3,
    interview_prep: 3,
    people: 3,
    mock_interview: 8,
  },
  labels: {
    score: "AI match score",
    email: "Recruiter email",
    linkedin_note: "LinkedIn note",
    form_answer: "Application answer",
    cover_letter: "Cover letter",
    resume: "Tailored resume",
    interview_prep: "Interview prep",
    people: "Recruiter search",
    mock_interview: "Mock interview",
  },
  signup_coins: 100,
  signup_days: 0,
  purchase_days: 0,
  refund_hours: 0,
  refund_max_use_pct: 0,
  daily_enabled: true,
  daily_coins: 5,
  streak_days: 5,
  streak_bonus: 10,
  custom: { enabled: true, min_inr: 50, min_coins: 223, max_coins: 25000 },
};

const TAGS: Record<string, string> = {
  c99: "Try it out",
  c199: "A focused job search",
  c499: "Applying every day",
};

export interface LandingConfig {
  plans: PlanCard[];
  /** "Your own amount", shown as a strip under the packs (null when Admin turned custom amounts off). */
  custom: ApiPricing["custom"] | null;
  billing: ApiPricing;
  billingEnabled: boolean;
  interviewPrepEnabled: boolean;
  /** Hour (India time, 0-23) the daily job search runs. */
  runHour: number;
  operatorName: string;
  contactEmail: string;
  operatorAddress: string;
  operatorPhone: string;
  teamMembers: TeamMember[];
}

/** Coin packs, prices and public legal/feature flags as configured by Admin, cached briefly. */
export async function loadLandingConfig(): Promise<LandingConfig> {
  let b: ApiPricing = FALLBACK_PRICING;
  let interviewPrepEnabled = false;
  let runHour = 6;
  let billingEnabled = true;
  let operatorName = "";
  let contactEmail = "";
  let operatorAddress = "";
  let operatorPhone = "";
  let teamMembers: TeamMember[] = [];

  try {
    const r = await fetch(`${process.env.BACKEND_URL ?? "http://127.0.0.1:8000"}/api/public/legal`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(2000),
    });
    const data = r.ok ? await r.json() : null;
    if (data) {
      interviewPrepEnabled = Boolean(data.interview_prep_enabled);
      if (Number.isInteger(data.auto_run_hour) && data.auto_run_hour >= 0 && data.auto_run_hour <= 23) runHour = data.auto_run_hour;
      operatorName = String(data.operator_name || "");
      contactEmail = String(data.contact_email || "");
      operatorAddress = String(data.operator_address || "");
      operatorPhone = String(data.operator_phone || "");
      if (Array.isArray(data.team_members)) {
        teamMembers = data.team_members.filter(
          (m: unknown): m is TeamMember => Boolean(m && typeof m === "object" && "name" in m && "role" in m),
        );
      }
      const got = data.billing as Partial<ApiPricing> & { enabled?: boolean } | undefined;
      if (typeof got?.enabled === "boolean") billingEnabled = got.enabled;
      if (got && Array.isArray(got.packs) && got.packs.length && got.rates && typeof got.rates === "object") {
        b = { ...FALLBACK_PRICING, ...got } as ApiPricing;
      }
    }
  } catch {
    /* backend unreachable: keep fallback defaults */
  }

  const r = b.rates;
  const perApp = (r.score ?? 1) + (r.resume ?? 3) + (r.cover_letter ?? 2) + (r.email ?? 1);
  const freeDays = Number(b.signup_days) || 0;
  const paidDays = Number(b.purchase_days) || 0;

  const plans: PlanCard[] = [
    {
      code: "free",
      name: "Free",
      price: "₹0",
      per: "to start",
      tag: "Try everything",
      points: [
        `${b.signup_coins} free sparks when you sign up (about ${Math.max(1, Math.floor(b.signup_coins / Math.max(1, perApp)))} full applications)${freeDays > 0 ? `, valid ${duration(freeDays)}` : ""}`,
        ...(b.daily_enabled && b.daily_coins > 0
          ? [
              `+${sparks(b.daily_coins)} free to collect every weekday (Mon–Fri)${
                b.streak_bonus > 0 && b.streak_days > 0
                  ? `, and ${sparks(b.streak_bonus)} extra for ${b.streak_days} weekdays in a row`
                  : ""
              }`,
            ]
          : []),
        "Daily job matches by skills, city and experience, the tracker and follow-up reminders",
        "Chrome extension, and forms filled from your profile",
        "Searches never cost sparks",
      ],
      cta: "Start free",
    },
    ...b.packs.map((p) => ({
      code: p.code,
      name: p.name,
      price: `₹${p.price_inr.toLocaleString("en-IN")}`,
      per: sparks(p.coins),
      tag: TAGS[p.code] ?? "",
      points: [
        `Up to about ${Math.max(1, Math.floor(p.coins / Math.max(1, perApp)))} full applications`,
        `Match score ${r.score ?? 1} · tailored resume ${r.resume ?? 3} · cover letter ${r.cover_letter ?? 2} sparks`,
        interviewPrepEnabled
          ? `Interview prep ${r.interview_prep ?? 3} · recruiter search ${r.people ?? 3} sparks`
          : `Recruiter outreach ${r.email ?? 1} · recruiter search ${r.people ?? 3} sparks`,
        `AI answers on application forms ${sparks(r.form_answer ?? 1)} each`,
        paidDays > 0 ? `Valid for ${duration(paidDays)}, nothing renews` : "Sparks never expire, nothing renews",
      ],
      // Payments off (Admin -> Billing, or no Razorpay key): the pack is shown for its price, but the button
      // must not promise a purchase that checkout would refuse.
      cta: billingEnabled ? `Get ${p.name}` : "Start free",
      featured: p.code === "c199",
    })),
  ];

  return {
    plans,
    custom: b.custom?.enabled ? b.custom : null,
    billing: b,
    billingEnabled,
    interviewPrepEnabled,
    runHour,
    operatorName,
    contactEmail,
    operatorAddress,
    operatorPhone,
    teamMembers,
  };
}
