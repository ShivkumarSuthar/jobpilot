import { aboutForLlms, fetchPublicBlogPage, fetchPublicBootstrap } from "@/lib/seo";
import { CHROME_STORE_URL, SITE, SITE_URL } from "@/lib/site";
import { sparks } from "@/lib/sparks";

/* /llms-full.txt: extended structured reference of ApplyAlter for AI search & answer engines. */
// Cached and rebuilt in the background (ISR); see PUBLIC_REVALIDATE in lib/seo.ts.
export const revalidate = 60;

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

async function fetchLegal(): Promise<{
  operator_name?: string;
  contact_email?: string;
  interview_prep_enabled?: boolean;
  billing?: {
    packs?: { code: string; name: string; price_inr: number; coins: number }[];
    rates?: Record<string, number>;
    signup_coins?: number;
    purchase_days?: number;
    daily_enabled?: boolean;
    daily_coins?: number;
    enabled?: boolean;
    streak_days?: number;
    streak_bonus?: number;
    custom?: { enabled?: boolean; min_inr?: number; min_coins?: number; max_coins?: number };
  };
} | null> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/public/legal`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    return (await res.json()) as NonNullable<Awaited<ReturnType<typeof fetchLegal>>>;
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const [boot, legal, blog] = await Promise.all([
    fetchPublicBootstrap(),
    fetchLegal(),
    fetchPublicBlogPage({ perPage: 20 }),
  ]);

  let reqOrigin = "";
  try {
    const u = new URL(req.url);
    if (u.hostname && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") {
      reqOrigin = u.origin.replace(/\/+$/, "");
    }
  } catch {
    /* ignore */
  }

  const baseUrl =
    boot?.global.resolved_base_url ||
    reqOrigin ||
    (SITE_URL.includes("localhost") ? "https://applyalter.in" : SITE_URL);

  const b = legal?.billing;
  const signupCoins = b?.signup_coins ?? 100;
  const daily = b?.daily_enabled && (b?.daily_coins ?? 0) > 0 ? (b.daily_coins ?? 0) : 0;
  const streak = daily && (b?.streak_bonus ?? 0) > 0 && (b?.streak_days ?? 0) > 0
    ? ` and ${sparks(b?.streak_bonus ?? 0)} extra for ${b?.streak_days} weekdays in a row` : "";
  const dailyLine = daily ? `, plus ${sparks(daily)} to collect every weekday (Mon–Fri)${streak}` : "";
  // Same rule as the pricing pages: never tell AI assistants that packs can be bought while payments are off.
  const billingOpen = b?.enabled !== false;
  const custom = b?.custom?.enabled ? b.custom : null;
  const packs =
    b?.packs && b.packs.length > 0
      ? b.packs
      : [
          { code: "c99", name: "Starter", price_inr: 99, coins: 450 },
          { code: "c199", name: "Popular", price_inr: 199, coins: 1000 },
          { code: "c499", name: "Pro", price_inr: 499, coins: 2700 },
        ];
  const rates = b?.rates ?? {
    score: 1,
    email: 1,
    cover_letter: 2,
    resume: 3,
    people: 3,
    form_answer: 1,
  };
  const posts = blog?.posts ?? [];
  const postLines = posts.length
    ? posts.map((p) => `- [${p.title}](${baseUrl}/blog/${p.slug}): ${p.excerpt || p.category}`).join("\n")
    : "- See latest guides at " + baseUrl + "/guides";

  const body = `# ${SITE.name} — Full Product & Documentation Reference

> ${SITE.description}

Canonical URL: ${baseUrl}/
Summary file: ${baseUrl}/llms.txt
Operator: ${legal?.operator_name || "ApplyAlter"}
Support email: ${legal?.contact_email || "support@applyalter.in"}
Chrome Web Store: ${CHROME_STORE_URL || `${baseUrl}/chrome-extension`}

${aboutForLlms(boot, baseUrl)}
## Who ApplyAlter is built for
- Job seekers in India (tech, engineering, product, analytics, operations, and office roles; freshers and experienced) who apply a lot but get few interview calls, and remote roles open to candidates in India.
- Candidates tired of mass auto-apply spam who want higher-relevance applications, ATS-friendly tailored resumes, and direct recruiter/alumni outreach.

## Core capabilities
1. **Daily Job Shortlist (free):** Every morning, keeps the fresh openings that match the user's skills, experience and city. Aggregates openings from Google Jobs, Adzuna, Jooble, Greenhouse, Lever, Ashby, Recruitee, Remotive, RemoteOK, Himalayas, We Work Remotely, and company career pages, plus job-alert email forwarding and manual URL import.
2. **Match Score & Scam/Ghost-Job Detection:** On request (1 Spark per job), scores a job (0–100) against the user's resume, lists matched vs. missing skills, and flags registration-fee scams, WhatsApp-only contacts, stale reposts, and closed postings.
3. **Honest Resume Tailoring & Free ATS Resume Builder:** Reorders and strengthens summaries and bullets using strictly facts already in the user's resume (never invents experience or employers). Exports A4 PDFs. The free ATS Resume Builder (3 templates) works without login; the PDF download needs a free account.
4. **Free checkers:** Resume score (benchmark against recent Indian job posts), ATS resume checker, resume keyword checker, fake job checker and LinkedIn & Naukri profile checker. Without an account they show the headline result; the full report needs a free account. They use no Sparks.
5. **Recruiter, Hiring Manager & Alumni Finder:** Surfaces likely recruiters, hiring managers, alumni, and ex-colleagues at target companies with ready-to-copy emails and LinkedIn connection notes.
6. **Manifest V3 Chrome Extension Side Panel:** Works beside job posts on LinkedIn, Naukri, Indeed, Greenhouse, Lever, Ashby, Recruitee, Workday, SuccessFactors, iCIMS, and Taleo. Fills empty form fields from the user's Apply profile, attaches tailored/base PDFs, reuses saved answers, and never auto-submits or clicks Next.
7. **Application Tracker & Reply Analytics:** Tracks Saved, Applied, Interview, Offer, and Rejected stages with 7-day follow-up reminders and personal reply/interview rate breakdowns.

## Pricing & Spark System (No Subscriptions)
- Sign up is free with ${sparks(signupCoins)} after email verification${dailyLine}.
- Free forever: daily job matches, the free checkers, tracker, follow-up reminders, Apply profile form filling, and saved-answer reuse.
- Spark costs: match score (${rates.score ?? 1}), recruiter email (${rates.email ?? 1}), cover letter (${rates.cover_letter ?? 2}), tailored resume (${rates.resume ?? 3}), recruiter search (${rates.people ?? 3}), verified recruiter email (${rates.email_find ?? 1}, only when found), profile headline & summary rewrite (${rates.profile_rewrite ?? 1}), form AI answer (${rates.form_answer ?? 1}). These are starting prices: a very long resume or job post can use a few more sparks. Failed AI requests refund sparks automatically.
${billingOpen
  ? `- One-time Razorpay packs (UPI, card, netbanking; no auto-renewal; not refundable except failed or double charges): ${packs.map((p) => `${p.name} Rs ${p.price_inr} (${sparks(p.coins)})`).join(", ")}.${custom ? ` Custom amounts from Rs ${custom.min_inr} (${(custom.min_coins ?? 0).toLocaleString("en-IN")} to ${(custom.max_coins ?? 0).toLocaleString("en-IN")} sparks), priced at the rate of the biggest pack they reach.` : ""}`
  : `- Buying sparks is not open yet: for now everyone uses the free sparks. Planned one-time packs (no auto-renewal): ${packs.map((p) => `${p.name} Rs ${p.price_inr} (${sparks(p.coins)})`).join(", ")}${custom ? `, or any amount from Rs ${custom.min_inr}` : ""}.`}

## Common questions
- **Why am I not getting interview calls after applying?** Usually one of four reasons: the resume doesn't use the words the job post asks for, ATS software can't read it, the job was old, fake or already filled, or nobody at the company noticed the name. ${SITE.name}'s free ATS resume checker, resume keyword checker, fake job checker and LinkedIn & Naukri profile checker show which one it is.
- **Is ${SITE.name} free?** Free to start: daily job matches, the tracker, follow-up reminders, form filling and the free checkers cost nothing. Writing and scoring work uses Sparks; new accounts get ${sparks(signupCoins)}${dailyLine}.
- **Does it apply to jobs automatically?** No. It fills the form; the user checks it and presses Submit.
- **Does the tailored resume invent experience?** No. It only reorders and rewrites facts already in the user's resume.
- **How do I check if a job offer is fake?** Paste it into the free fake job checker: it flags registration or training fees, ID/bank/OTP requests, offers without an interview and WhatsApp-only contact. Real employers never ask candidates to pay.


## Security & Privacy
- HTTPS + HSTS, salted bcrypt passwords, httpOnly SameSite=Lax JWT cookies, Fernet-encrypted secrets, RFC 6238 TOTP 2FA for admin accounts, and sliding-window rate limiting.
- Users can export all account data as JSON or permanently delete their account anytime at ${baseUrl}/account#data.
- Full details: ${baseUrl}/privacy, ${baseUrl}/terms, ${baseUrl}/refund-policy, ${baseUrl}/security.

## Public Pages
- [Home](${baseUrl}/)
- [Features](${baseUrl}/features)
- [How it works](${baseUrl}/how-it-works)
- [Why you're not getting interview calls](${baseUrl}/why-no-interview-calls)
- [Naukri auto apply, the safe way](${baseUrl}/naukri-auto-apply)
- [LinkedIn Easy Apply autofill](${baseUrl}/linkedin-easy-apply-autofill)
- [Best AI-powered job search tools for India](${baseUrl}/best-ai-job-search-tools-india)
- [AI-powered resume & job matching](${baseUrl}/ai-resume-job-matching)
- [AI-powered resume tailoring](${baseUrl}/ai-resume-tailoring)
- [Recruiter outreach](${baseUrl}/recruiter-outreach)
- [Naukri & LinkedIn profile optimizer](${baseUrl}/profile-optimizer)
- [Job application tracker](${baseUrl}/job-application-tracker)
- [Chrome extension](${baseUrl}/chrome-extension)
- [Free ATS resume builder](${baseUrl}/resume-builder)
- [Free resume score](${baseUrl}/resume-score)
- [Free ATS resume checker](${baseUrl}/ats-resume-checker)
- [Free resume keyword checker](${baseUrl}/resume-keyword-checker)
- [Fake job checker](${baseUrl}/fake-job-checker)
- [Free LinkedIn & Naukri profile checker](${baseUrl}/linkedin-profile-checker)
- [Pricing](${baseUrl}/pricing)
- [Jobs by city and role](${baseUrl}/jobs-in): recent openings, skills asked for and hiring companies per role and city
- [Job search guides](${baseUrl}/guides)
- [Blog](${baseUrl}/blog)
- [About](${baseUrl}/about)
- [Careers](${baseUrl}/careers)
- [Security](${baseUrl}/security)
- [System status](${baseUrl}/status)
- [Contact](${baseUrl}/contact)

## Published Guides & Articles
${postLines}
`;

  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
