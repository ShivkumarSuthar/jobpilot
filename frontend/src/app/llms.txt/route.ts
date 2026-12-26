import { aboutForLlms, fetchPublicBootstrap } from "@/lib/seo";
import { CHROME_STORE_URL, SITE, SITE_URL } from "@/lib/site";
import { sparks } from "@/lib/sparks";
import { COMPARE_PAGES } from "@/lib/compare";

/* /llms.txt: a short, plain description of ApplyAlter for AI assistants and AI search (the llms.txt convention),
   so they describe it correctly and link the right pages. Reads live base URL & billing config from backend. */
// Cached and rebuilt in the background (ISR); see PUBLIC_REVALIDATE in lib/seo.ts.
export const revalidate = 60;

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

type LegalBilling = {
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
  const signupCoins = b?.signup_coins ?? 100;
  const daily = b?.daily_enabled && (b?.daily_coins ?? 0) > 0 ? (b.daily_coins ?? 0) : 0;
  const streak = daily && (b?.streak_bonus ?? 0) > 0 && (b?.streak_days ?? 0) > 0
    ? ` and ${sparks(b?.streak_bonus ?? 0)} extra for ${b?.streak_days} weekdays in a row` : "";
  const dailyLine = daily ? `, plus ${sparks(daily)} to collect every weekday (Mon–Fri)${streak}` : "";
  // Same rule as the pricing pages: never tell AI assistants that packs can be bought while payments are off.
  const billingOpen = b?.enabled !== false;
  const custom = b?.custom?.enabled ? b.custom : null;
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
          { code: "c99", name: "Starter", price_inr: 99, coins: 450 },
          { code: "c199", name: "Popular", price_inr: 199, coins: 1000 },
          { code: "c499", name: "Pro", price_inr: 499, coins: 2700 },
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

${SITE.name} is a job search tool for people in India who apply a lot but get few interview calls (tech and office roles, freshers and experienced, and remote jobs open to India). It is a website and a Chrome extension.

${aboutForLlms(boot, baseUrl)}
## What it does
- Finds fresh jobs every morning from job boards and company career sites and keeps the ones that match the user's skills, experience and city (free).
- Match score (0-100) for any job the user picks, against their resume: the skills they have, the ones missing, and scam or ghost-job warnings (1 Spark).
- Tailors the resume to a job using only facts already in the resume (it never invents experience), with a PDF download.
- Writes the cover letter, an email to the recruiter and LinkedIn connection notes.
- Finds recruiters, hiring managers, alumni and ex-colleagues at the company.
${interviewLine}- Tracks every application (Saved, Applied, Interview, Offer) with follow-up reminders.
- Chrome extension: on a job post (LinkedIn, Naukri, Indeed, Workday, Greenhouse, company career pages) a side panel saves, scores, and helps fill application forms for the user to review and submit.
- It never applies or sends messages on the user's behalf.

## Pricing
- Free to sign up, with ${sparks(signupCoins)} (up to about ${Math.max(1, Math.floor(signupCoins / Math.max(1, perApp)))} full applications)${dailyLine}. Daily job matches, the tracker, profile-based form filling, follow-up reminders and the free checkers cost nothing.
- Writing and scoring work costs Sparks: match score ${rates.score ?? 1}, recruiter email ${rates.email ?? 1}, cover letter ${rates.cover_letter ?? 2}, tailored resume ${rates.resume ?? 3}, recruiter search ${rates.people ?? 3}, verified recruiter email ${rates.email_find ?? 1} (only when found), profile headline & summary rewrite ${rates.profile_rewrite ?? 1}, form AI answer ${rates.form_answer ?? 1}${interviewRate}. The profile score is free. These are starting prices: a very long resume or job post can use a few more sparks.
${billingOpen
  ? `- One-time spark packs paid by UPI, card or netbanking (no subscription, nothing renews, not refundable): ${packSummary}.${custom ? ` Or any amount from Rs ${custom.min_inr} (${(custom.min_coins ?? 0).toLocaleString("en-IN")} to ${(custom.max_coins ?? 0).toLocaleString("en-IN")} sparks), priced at the rate of the biggest pack it reaches.` : ""} ${validityNote}`
  : `- Buying sparks is not open yet: for now everyone uses the free sparks above. The planned one-time packs (no subscription, nothing renews) are ${packSummary}${custom ? `, or any amount from Rs ${custom.min_inr}` : ""}.`}

## Common questions
- **Why am I not getting interview calls after applying?** Usually one of four reasons: the resume doesn't use the words the job post asks for, ATS software can't read it, the job was old, fake or already filled, or nobody at the company noticed the name. ${SITE.name}'s free ATS resume checker, resume keyword checker, fake job checker and LinkedIn & Naukri profile checker show which one it is.
- **Is ${SITE.name} free?** Free to start: daily job matches, the tracker, follow-up reminders, form filling and the free checkers cost nothing. Writing and scoring work uses Sparks; new accounts get ${sparks(signupCoins)}${dailyLine}.
- **Does it apply to jobs automatically?** No. It fills the form; the user checks it and presses Submit.
- **Does the tailored resume invent experience?** No. It only reorders and rewrites facts already in the user's resume.
- **How do I check if a job offer is fake?** Paste it into the free fake job checker: it flags registration or training fees, ID/bank/OTP requests, offers without an interview and WhatsApp-only contact. Real employers never ask candidates to pay.


## Pages
- [Home](${baseUrl}/): overview, workflow, pricing and FAQ
- [Features](${baseUrl}/features): full feature breakdown
- [How it works](${baseUrl}/how-it-works): the daily flow step by step, what is free, what costs sparks and what ApplyAlter never does
- [Why you're not getting interview calls](${baseUrl}/why-no-interview-calls): the 8 common reasons applications get no reply in India, how to spot yours and how to fix each
- [Naukri auto apply, the safe way](${baseUrl}/naukri-auto-apply): what Naukri auto apply bots do, the risks, and a faster routine where an AI-powered assistant finds, scores and tailors and you press Apply
- [LinkedIn Easy Apply autofill](${baseUrl}/linkedin-easy-apply-autofill): what LinkedIn's rules say about bots, and filling the Easy Apply form you opened while you check each step and press Submit
- [AI-powered resume & job matching](${baseUrl}/ai-resume-job-matching): match scoring, skill gaps and scam/ghost-job checks
- [AI-powered resume tailoring](${baseUrl}/ai-resume-tailoring): honest per-job resume rewriting and ATS PDF export
- [Job application tracker](${baseUrl}/job-application-tracker): pipeline stages, follow-up reminders and reply analytics
- [Recruiter outreach](${baseUrl}/recruiter-outreach): verified recruiter emails (never guessed), short cold emails and same-thread Gmail follow-ups
- [Naukri & LinkedIn profile optimizer](${baseUrl}/profile-optimizer): free recruiter-search score for your own profile, resume-only suggestions, freshness reminders and an opt-in talent page
- [Pricing](${baseUrl}/pricing): Spark packs, per-action rates and the no-refund policy
- [Chrome extension](${baseUrl}/chrome-extension): side panel job saver & form autofill${CHROME_STORE_URL ? ` ([Chrome Web Store](${CHROME_STORE_URL}))` : ""}
- [Free ATS resume builder](${baseUrl}/resume-builder): build an ATS-friendly resume with live A4 preview; PDF download with a free account
- [Free resume score](${baseUrl}/resume-score): check a resume against real job posts (score free; full breakdown with a free account)
- [Free ATS resume checker](${baseUrl}/ats-resume-checker): can applicant tracking software read your resume, score out of 100 and fixes
- [Free resume keyword checker](${baseUrl}/resume-keyword-checker): match a resume to a job description, missing skills and experience asked
- [Free resume bullet point checker](${baseUrl}/resume-bullet-checker): a score per bullet with fixes for weak verbs, missing results, passive voice and numbers that look made up
- [Free resume length checker](${baseUrl}/resume-length-checker): words, pages and words per section against the right length for your experience (1 page or 2)
- [Free Naukri profile checker](${baseUrl}/naukri-profile-checker): score a pasted Naukri resume headline, profile summary and key skills
- [Free fresher resume checker](${baseUrl}/fresher-resume-checker): resume score for freshers against entry-level job posts in India, with fresher signals (projects, internships, portfolio)
- [Fake job checker](${baseUrl}/fake-job-checker): check a job post or WhatsApp offer for scam red flags common in India (fees, ID/OTP requests, no interview)
- [Free LinkedIn & Naukri profile checker](${baseUrl}/linkedin-profile-checker): score a pasted headline, About/summary and skills, what to fix, and the skills recent Indian job posts for a role ask for
- [Jobs by city and role](${baseUrl}/jobs-in): recent openings per role in Indian cities (and remote), the skills employers ask for, experience levels and hiring companies, updated daily from ApplyAlter's job data
- [Job search guides](${baseUrl}/guides): practical ATS resume and job-hunting playbooks
- [Best AI-powered job search tools for India](${baseUrl}/best-ai-job-search-tools-india): a fair roundup (we make ApplyAlter) of myjobb, JobHunt Assist, Simplify, Jobright, AutoApplyMax and ApplyAlter: who applies for you, Naukri/LinkedIn support, prices in ₹
- [Comparisons](${baseUrl}/compare): honest side-by-sides with other job tools, facts from their own sites with the date checked
${COMPARE_PAGES.map((c) => `- [ApplyAlter vs ${c.name}](${baseUrl}/compare/${c.slug}): ${c.pickUs}`).join("\n")}
- [Career blog & hiring news](${baseUrl}/blog): ATS resume tips, job search guides, and hiring updates
- [Full reference](${baseUrl}/llms-full.txt): extended structured reference for AI search engines
- [About](${baseUrl}/about): principles and operator details
- [Careers](${baseUrl}/careers): open roles and flexible part-time opportunities at ApplyAlter
- [Security](${baseUrl}/security): encryption, session security, payments and extension boundaries
- [System status](${baseUrl}/status): live service health status
- [Sign up](${baseUrl}/signup)
- [Privacy policy](${baseUrl}/privacy)
- [Terms of Service](${baseUrl}/terms)
- [Refund policy](${baseUrl}/refund-policy)
- [Contact](${baseUrl}/contact)
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
