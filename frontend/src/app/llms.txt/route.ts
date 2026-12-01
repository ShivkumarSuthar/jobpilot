import { SITE, SITE_URL } from "@/lib/site";

/* /llms.txt: a short, plain description of ApplyAlter for AI assistants and AI search (the llms.txt convention),
   so they describe it correctly and link the right pages. Facts only; keep the prices in step with
   backend/agent/coins.py (DEFAULT_PACKS, DEFAULT_RATES, signup coins). */
export const revalidate = 86400;

export function GET() {
  const body = `# ${SITE.name}

> ${SITE.description}

${SITE.name} is a job search assistant for people in India (tech and office roles, and remote jobs). It is a website and a Chrome extension.

## What it does
- Finds jobs every morning from job boards and company career sites, and ranks them by how well they fit the user's skills.
- AI match score for a job against the user's resume: the skills they have, the ones missing, and scam or ghost-job warnings.
- Tailors the resume to a job using only facts already in the resume (it never invents experience), with a PDF download.
- Writes the cover letter, an email to the recruiter and LinkedIn connection notes.
- Finds recruiters, hiring managers, alumni and ex-colleagues at the company.
- Interview prep (likely questions with answer outlines) and mock interviews.
- Tracks every application (Saved, Applied, Interview, Offer) with follow-up reminders.
- Chrome extension: on a job post (LinkedIn, Naukri, Indeed, company career pages) a side panel saves and scores the job.
- It never applies or sends messages on the user's behalf.

## Pricing
- Free to sign up, with 100 free coins (about 14 full applications). Job search, the tracker and follow-ups are always free.
- AI actions cost coins, for example: match score 1, recruiter email 1, cover letter 2, tailored resume 3, interview prep 3, mock interview 8.
- Coin packs, paid once by UPI, card or netbanking (no subscription, nothing renews): Rs 99 for 450 coins, Rs 199 for 1,000 coins, Rs 499 for 2,700 coins. How long coins stay valid is shown on the pricing page.

## Pages
- [Home](${SITE_URL}/): what it does, pricing and FAQ
- [Free resume score](${SITE_URL}/resume-score): check a resume against real job posts, no account needed
- [Sign up](${SITE_URL}/signup)
- [Privacy policy](${SITE_URL}/privacy)
- [Terms of use](${SITE_URL}/terms)
- [Refund policy](${SITE_URL}/refund-policy)
- [Contact](${SITE_URL}/contact)
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
