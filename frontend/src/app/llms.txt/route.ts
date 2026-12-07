import { fetchPublicBootstrap } from "@/lib/seo";
import { CHROME_STORE_URL, SITE, SITE_URL } from "@/lib/site";
import { sparks } from "@/lib/sparks";

/* /llms.txt: a short, plain description of ApplyAlter for AI assistants and AI search (the llms.txt convention),
   so they describe it correctly and link the right pages. Reads live base URL & billing config from backend. */
export const dynamic = "force-dynamic";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";

type LegalBilling = {
  packs?: { code: string; name: string; price_inr: number; coins: number }[];
  rates?: Record<string, number>;
  signup_coins?: number;
  purchase_days?: number;
};

async function fetchLegalBilling(): Promise<{
  billing?: LegalBilling;
  interview_prep_enabled?: boolean;
} | null> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/public/legal`, {
      cache: "no-store",
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return null;
    return (await res.json()) as { billing?: LegalBilling; interview_prep_enabled?: boolean };
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const [boot, legal] = await Promise.all([fetchPublicBootstrap(), fetchLegalBilling()]);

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
  const rates = b?.rates ?? {
    score: 1,
    email: 1,
    cover_letter: 2,
    resume: 3,
    people: 3,
    form_answer: 1,
    interview_prep: 3,
    mock_interview: 8,
  };
  const packs =
    b?.packs && b.packs.length > 0
      ? b.packs
      : [
          { code: "c99", name: "Starter", price_inr: 99, coins: 300 },
          { code: "c199", name: "Popular", price_inr: 349, coins: 1000 },
          { code: "c499", name: "Pro", price_inr: 449, coins: 2700 },
        ];
  const perApp = (rates.score ?? 1) + (rates.resume ?? 3) + (rates.cover_letter ?? 2) + (rates.email ?? 1);
  const packSummary = packs
    .map((p) => `${p.name}: Rs ${p.price_inr.toLocaleString("en-IN")} for ${sparks(p.coins)}`)
    .join(", ");
  const validityNote =
    b && typeof b.purchase_days === "number" && b.purchase_days > 0
      ? `Bought sparks are valid for ${b.purchase_days} days.`
      : "Bought sparks do not expire; details are always shown on the pricing section.";

  const interviewLine = legal?.interview_prep_enabled
    ? "- Interview prep (likely questions with answer outlines) and mock interviews.\n"
    : "";
  const interviewRate = legal?.interview_prep_enabled
    ? `, interview prep ${rates.interview_prep ?? 3}, mock interview ${rates.mock_interview ?? 8}`
    : "";

  const body = `# ${SITE.name}

> ${SITE.description}

${SITE.name} is an AI job search assistant for people in India (tech and office roles, and remote jobs). It is a website and a Chrome extension.

## What it does
- Finds jobs every morning from job boards and company career sites, and ranks them by how well they fit the user's skills.
- AI match score for a job against the user's resume: the skills they have, the ones missing, and scam or ghost-job warnings.
- Tailors the resume to a job using only facts already in the resume (it never invents experience), with a PDF download.
- Writes the cover letter, an email to the recruiter and LinkedIn connection notes.
- Finds recruiters, hiring managers, alumni and ex-colleagues at the company.
${interviewLine}- Tracks every application (Saved, Applied, Interview, Offer) with follow-up reminders.
- Chrome extension: on a job post (LinkedIn, Naukri, Indeed, Workday, Greenhouse, company career pages) a side panel saves, scores, and helps fill application forms for the user to review and submit.
- It never applies or sends messages on the user's behalf.

## Pricing
- Free to sign up, with ${signupCoins} free sparks (about ${Math.max(1, Math.floor(signupCoins / Math.max(1, perApp)))} full applications). Job search, the tracker, profile-based form filling, and follow-ups are free.
- AI actions cost sparks: match score ${rates.score ?? 1}, recruiter email ${rates.email ?? 1}, cover letter ${rates.cover_letter ?? 2}, tailored resume ${rates.resume ?? 3}, recruiter search ${rates.people ?? 3}, verified recruiter email ${rates.email_find ?? 1} (only when found), profile headline & summary rewrite ${rates.profile_rewrite ?? 1}, form AI answer ${rates.form_answer ?? 1}${interviewRate}. The profile score is free.
- One-time spark packs paid by UPI, card or netbanking (no subscription, nothing renews): ${packSummary}. ${validityNote}

## Pages
- [Home](${baseUrl}/): overview, workflow, pricing and FAQ
- [Features](${baseUrl}/features): full feature breakdown
- [AI resume & job matching](${baseUrl}/ai-resume-job-matching): match scoring, skill gaps and scam/ghost-job checks
- [AI resume tailoring](${baseUrl}/ai-resume-tailoring): honest per-job resume rewriting and ATS PDF export
- [Job application tracker](${baseUrl}/job-application-tracker): pipeline stages, follow-up reminders and reply analytics
- [Recruiter outreach](${baseUrl}/recruiter-outreach): verified recruiter emails (never guessed), short cold emails and same-thread Gmail follow-ups
- [Naukri & LinkedIn profile optimizer](${baseUrl}/profile-optimizer): free recruiter-search score for your own profile, resume-only suggestions, freshness reminders and an opt-in talent page
- [Pricing](${baseUrl}/pricing): spark packs, per-action rates and refund rules
- [Chrome extension](${baseUrl}/chrome-extension): side panel job saver & form autofill${CHROME_STORE_URL ? ` ([Chrome Web Store](${CHROME_STORE_URL}))` : ""}
- [Free ATS resume builder](${baseUrl}/resume-builder): build an ATS-friendly resume with live A4 preview, no login required
- [Free resume score](${baseUrl}/resume-score): check a resume against real job posts (score free; full breakdown with a free account)
- [Free ATS resume checker](${baseUrl}/ats-resume-checker): can applicant tracking software read your resume, score out of 100 and fixes
- [Free resume keyword checker](${baseUrl}/resume-keyword-checker): match a resume to a job description, missing skills and experience asked
- [Fake job checker](${baseUrl}/fake-job-checker): check a job post or WhatsApp offer for scam red flags common in India (fees, ID/OTP requests, no interview)
- [Free LinkedIn & Naukri profile checker](${baseUrl}/linkedin-profile-checker): score a pasted headline, About/summary and skills, what to fix, and the skills recent Indian job posts for a role ask for
- [Jobs by city and role](${baseUrl}/jobs-in): recent openings per role in Indian cities (and remote), the skills employers ask for, experience levels and hiring companies, updated daily from ApplyAlter's job data
- [Job search guides](${baseUrl}/guides): practical ATS resume and job-hunting playbooks
- [Career blog & hiring news](${baseUrl}/blog): ATS resume tips, job search guides, and hiring updates
- [Full AI documentation](${baseUrl}/llms-full.txt): extended structured reference for AI search engines
- [About](${baseUrl}/about): principles and operator details
- [Careers](${baseUrl}/careers): open roles and flexible part-time opportunities at ApplyAlter
- [Security](${baseUrl}/security): encryption, session security, payments and extension boundaries
- [System status](${baseUrl}/status): live service health status
- [Sign up](${baseUrl}/signup)
- [Privacy policy](${baseUrl}/privacy)
- [Terms of use](${baseUrl}/terms)
- [Refund policy](${baseUrl}/refund-policy)
- [Contact](${baseUrl}/contact)
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
