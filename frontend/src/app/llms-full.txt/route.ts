import { fetchPublicBlogPage, fetchPublicBootstrap } from "@/lib/seo";
import { CHROME_STORE_URL, SITE, SITE_URL } from "@/lib/site";
import { sparks } from "@/lib/sparks";

/* /llms-full.txt: extended structured reference of ApplyAlter for AI search & answer engines. */
export const dynamic = "force-dynamic";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

async function fetchLegal(): Promise<{
  operator_name?: string;
  contact_email?: string;
  interview_prep_enabled?: boolean;
  billing?: {
    packs?: { code: string; name: string; price_inr: number; coins: number }[];
    rates?: Record<string, number>;
    signup_coins?: number;
    purchase_days?: number;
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
  const signupCoins = b?.signup_coins ?? 50;
  const packs =
    b?.packs && b.packs.length > 0
      ? b.packs
      : [
          { code: "c99", name: "Starter", price_inr: 99, coins: 300 },
          { code: "c199", name: "Popular", price_inr: 349, coins: 1000 },
          { code: "c499", name: "Pro", price_inr: 449, coins: 2700 },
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

## Who ApplyAlter is built for
- Job seekers in India (tech, engineering, product, analytics, operations, and office roles) and remote candidates worldwide.
- Candidates tired of mass auto-apply spam who want higher-relevance applications, ATS-friendly tailored resumes, and direct recruiter/alumni outreach.

## Core capabilities (verified in production)
1. **Daily Ranked Job Shortlist:** Aggregates openings from Google Jobs, Adzuna, Jooble, Greenhouse, Lever, Ashby, Recruitee, Remotive, RemoteOK, Himalayas, We Work Remotely, and company career pages, plus job-alert email forwarding and manual URL import.
2. **AI Match Score & Scam/Ghost-Job Detection:** Scores each job (0–100) against the user's resume, lists matched vs. missing skills, and flags registration-fee scams, WhatsApp-only contacts, stale reposts, and closed postings.
3. **Honest AI Resume Tailoring & Free ATS Resume Builder:** Reorders and strengthens summaries and bullets using strictly facts already in the user's resume (never invents experience or employers). Exports A4 PDFs and provides a free no-login ATS Resume Builder with 3 templates.
4. **Free Public Resume Score:** Benchmarks a resume against recent Indian job market requirements without requiring an account.
5. **Recruiter, Hiring Manager & Alumni Finder:** Surfaces likely recruiters, hiring managers, alumni, and ex-colleagues at target companies with ready-to-copy emails and LinkedIn connection notes.
6. **Manifest V3 Chrome Extension Side Panel:** Works beside job posts on LinkedIn, Naukri, Indeed, Greenhouse, Lever, Ashby, Recruitee, Workday, SuccessFactors, iCIMS, and Taleo. Fills empty form fields from the user's Apply profile, attaches tailored/base PDFs, reuses saved answers, and never auto-submits or clicks Next.
7. **Application Tracker & Reply Analytics:** Tracks Saved, Applied, Interview, Offer, and Rejected stages with 7-day follow-up reminders and personal reply/interview rate breakdowns.

## Pricing & Spark System (No Subscriptions)
- Sign up is free with ${signupCoins} welcome sparks after email verification.
- Free forever: daily job discovery, tracker, follow-up reminders, Apply profile form filling, and saved-answer reuse.
- AI action spark costs: match score (${rates.score ?? 1}), recruiter email (${rates.email ?? 1}), cover letter (${rates.cover_letter ?? 2}), tailored resume (${rates.resume ?? 3}), recruiter search (${rates.people ?? 3}), verified recruiter email (${rates.email_find ?? 1}, only when found), profile headline & summary rewrite (${rates.profile_rewrite ?? 1}), form AI answer (${rates.form_answer ?? 1}). Failed AI requests refund sparks automatically.
- One-time Razorpay packs (UPI, card, netbanking; no auto-renewal): ${packs.map((p) => `${p.name} Rs ${p.price_inr} (${sparks(p.coins)})`).join(", ")}.

## Security & Privacy
- HTTPS + HSTS, salted bcrypt passwords, httpOnly SameSite=Lax JWT cookies, Fernet-encrypted secrets, optional RFC 6238 TOTP 2FA, and sliding-window rate limiting.
- Users can export all account data as JSON or permanently delete their account anytime at ${baseUrl}/account#data.
- Full details: ${baseUrl}/privacy, ${baseUrl}/terms, ${baseUrl}/refund-policy, ${baseUrl}/security.

## Public Pages
- [Home](${baseUrl}/)
- [Features](${baseUrl}/features)
- [AI resume & job matching](${baseUrl}/ai-resume-job-matching)
- [AI resume tailoring](${baseUrl}/ai-resume-tailoring)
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
