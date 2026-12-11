# ApplyAlter: SEO, AI search and code test report

Date: 2026-12-11. Companion to `GROWTH-PLAN.md` (90-day plan).

**How to read this.** Every result below says how it was measured. "Not tested" means exactly that. No search
volume, keyword difficulty, ranking or AI answer in this file was invented.

**What I could and could not access**

| Source | Access | Used for |
|---|---|---|
| Codebase | ✅ full | Code audit, fixes |
| Local production build (`next build` + `next start` + backend + Postgres) | ✅ | All page tests below |
| Live site https://applyalter.in | ✅ HTTP only | Crawler access, live metadata, reliability |
| Google Search | ❌ no access | Rankings **not measured** |
| A general web search tool (not Google, US-based results) | ✅ | Which sites show up for a topic; brand presence |
| ChatGPT / Gemini / Perplexity / Google AI Overviews | ❌ no access | **Not performed**: matrix prepared for you to run |
| Search volume / keyword difficulty data (Keyword Planner, Ahrefs, Semrush) | ❌ | **Not reported** |
| Lighthouse / Core Web Vitals | ❌ (tool download was not permitted) | **Not measured**: run PageSpeed Insights after deploy |

---

## 1. Product, as built (from the code)

- **What it is:** a job search assistant for India: a website and a Chrome extension. Next.js 15 frontend, FastAPI +
  Postgres backend, deployed with Docker on an Oracle server behind Cloudflare.
- **Main features:**
  - Daily job matches from job boards, Google Jobs and company career pages.
  - AI match score with skill gaps and scam/ghost-job warnings.
  - Honest resume tailoring (nothing invented), cover letter, and recruiter/alumni finder with verified emails.
  - Application tracker with follow-up reminders.
  - Chrome extension that fills forms; the user submits.
- **Free tools (no AI cost):** ATS checker, keyword checker, LinkedIn/Naukri profile checker, fake job checker,
  resume score, resume builder.
- **Pricing:** free sign-up Sparks, then one-time Spark packs (UPI/card). No subscription, no auto-apply.

---

## 2. Code test report

Run against the local production build unless stated. 71 pages crawled (sitemap + every internal link).

| # | Test | Expected | Actual | Result | Fix / note |
|---|---|---|---|---|---|
| 1 | Production build (`next build`) | Exit 0 | Exit 0, also with backend **down** | ✅ Pass | |
| 2 | TypeScript (`tsc --noEmit`) | No errors | No errors | ✅ Pass | |
| 3 | ESLint (changed files) | 0 errors | 0 errors | ✅ Pass | |
| 4 | Backend tests (pytest) | All pass | 595 pass + 1 test fixed earlier today; CMS SEO 15/15 after new pages | ✅ Pass | Full suite not re-run after the SEO-only changes |
| 5 | Route availability | All internal links 200 | **3 broken links** found on `/why-no-interview-calls` (blog slugs missing locally) → fixed → **0 broken** | ✅ Pass (after fix) | Now links built-in pages that can't be renamed |
| 6 | Unknown URLs | 404 | `/some-random-page`, `/jobs-in/nowhere-city`, `/blog/does-not-exist` → 404 | ✅ Pass | |
| 7 | Titles | Present, unique, ≤ ~60–65 chars | All present, **0 duplicates**. 8 CMS pages 66–75 chars; jobs-in role titles were 81–92 → fixed to ≤ 62 (2 long role names still 66–70) | ⚠️ Partial | Shorten the 8 CMS titles in Admin → SEO (list in §9) |
| 8 | Meta descriptions | Present, unique, 70–160 | All present, **0 duplicates**. `/jobs-in` (198) and role pages (190–208) fixed; `/refund-policy` 190, `/profile-optimizer` 162 remain | ⚠️ Partial | Edit the 2 in Admin → SEO |
| 9 | Canonical | Present, self-referencing | 41/41 indexable pages correct | ✅ Pass | |
| 10 | robots meta | Private/auth pages noindex | `/login`, `/signup`, `/forgot-password` noindex; jobs-in pages below the data threshold noindex | ✅ Pass | |
| 11 | Sitemap | Only indexable 200 pages; all indexable pages listed | 41 URLs, 0 non-200, 0 noindex, 0 missing; `/signup` removed | ✅ Pass | |
| 12 | robots.txt | Search + AI crawlers allowed; private paths blocked | As expected (see §8) | ✅ Pass | |
| 13 | JSON-LD | Parses; correct types | 0 parse errors on 71 pages. Organization, WebSite, SoftwareApplication, BreadcrumbList, FAQPage, Article, BlogPosting, WebPage | ✅ Pass | Not run through Google's Rich Results Test (needs a public URL) |
| 14 | Open Graph image | On every indexable page | `/jobs-in` and city pages had none → fixed → 0 missing | ✅ Pass (after fix) | |
| 15 | H1 | Exactly one per page | 71/71 | ✅ Pass | |
| 16 | Image alt text | All images | 0 missing | ✅ Pass | |
| 17 | Thin pages (<300 words, incl. nav) | Few | `/about` 247, `/jobs-in` 161, city hubs ~185, `/status` 157, `/blog` 112 (local DB has few posts) | ⚠️ | `/about` rewrite is in the plan |
| 18 | Caching / server rendering | Public pages served from cache | Before: every page `no-store`. After: `s-maxage=60`, cached response **0.02 s** (first render 0.8 s) | ✅ Pass | |
| 19 | Backend down | Cached pages keep working; never a false 404 | Cached pages 200; uncached detail page 500 (temporary) instead of 404 | ✅ Pass | |
| 20 | Mobile layout | Readable at 390 px | Screenshots of `/how-it-works` and `/why-no-interview-calls` OK | ✅ Pass | Other pages not screenshot-tested today |
| 21 | Core Web Vitals | LCP < 2.5 s, CLS < 0.1, INP < 200 ms | **Not measured** | ⏸ Not run | Run PageSpeed Insights on the live URLs after deploy |
| 22 | Live site reliability | Always 200 | 2 failures in ~35 homepage requests (Cloudflare 522, 30 s timeout); 3 of 108 sitemap pages timed out | ❌ Fail (live) | Caching fix above, deploy needed |

---

## 3. Fixes made today (all verified locally, **not yet deployed**)

| Fix | Files | Expected outcome |
|---|---|---|
| Public pages cached (ISR, 60 s) instead of rendering on every request | `frontend/src/lib/seo.ts`, 11 route files | Fast pages for users and crawlers; far less load on the server (fewer 522s) |
| Detail pages no longer return a false 404 when the backend is slow | `frontend/src/lib/seo.ts` | Google never drops a real page because of a hiccup |
| GA4 activation events: `email_verified`, `resume_uploaded`, `job_scored`, `resume_tailored`, `application_status` (with `first_time`) | `frontend/src/lib/analytics.ts`, `frontend/src/lib/api.ts` | Activation can be measured per channel |
| jobs-in titles ≤ 62 chars, descriptions ≤ 160, OG images on hub pages | `frontend/src/app/jobs-in/**` | Full titles in Google results; proper link previews |
| Broken links on the pillar page | `frontend/src/app/why-no-interview-calls/page.tsx` | 0 broken internal links |
| Earlier today: admin 2FA, `/how-it-works`, `/why-no-interview-calls`, `/signup` noindex, homepage copy, llms.txt | see conversation | |

**Change to know about:** admin edits to SEO text, pages and blog posts now appear on the site within about 60
seconds, not instantly.

---

## 4. Live crawler access (tested on https://applyalter.in)

| Crawler | Purpose | robots.txt | HTTP response with its user agent |
|---|---|---|---|
| Googlebot | Google Search | Allowed | 200 |
| Bingbot | Bing (also feeds ChatGPT search partly) | Allowed | 200 |
| OAI-SearchBot | ChatGPT search results | Allowed | 200 |
| PerplexityBot | Perplexity answers | Allowed | 200 (one 522 on first try) |
| GPTBot, Google-Extended, CCBot, ClaudeBot | AI **training** | Allowed | 200 (GPTBot timed out once) |

Crawling being allowed is not the same as being indexed, and being indexed is not the same as being recommended.

- **Indexing is unknown.** It needs Search Console and Bing Webmaster Tools, which aren't verified yet.
- **Brand search:** a web search for "ApplyAlter job application" and for `site:applyalter.in` returned **no
  ApplyAlter pages**. This search tool is not Google, but it suggests the site has little or no search presence
  yet.

---

## 5. Google search query database (50 queries)

**Status key:**
- **Not tested on Google:** no Google access.
- **Sampled:** checked with the general web search tool. The sites listed are what that tool showed, not Google
  rankings.
- **Opportunity:** we have, or should build, a page that answers this query.

Search volume and keyword difficulty are left blank on purpose. Fill them from Google Keyword Planner (free with a
Google Ads account) or from Search Console once the site has impressions.

| # | Query | Group | Intent | Audience | Target page | Status | Sites seen (sampled only) |
|---|---|---|---|---|---|---|---|
| 1 | applyalter | Brand | Navigational | Anyone | `/` | Sampled: not appearing | — |
| 2 | applyalter review | Brand | Commercial | Evaluators | `/` + Chrome Store reviews | Not tested | |
| 3 | applyalter pricing | Brand | Commercial | Evaluators | `/pricing` | Not tested | |
| 4 | applyalter chrome extension | Brand | Navigational | Users | `/chrome-extension` | Not tested | |
| 5 | not getting interview calls after applying | Problem | Informational | All | `/why-no-interview-calls` | Sampled: not appearing | teamblind.com, apna.co, fishbowlapp.com, kaashivinfotech.com, edureka.co |
| 6 | applied to 100 jobs no response | Problem | Informational | All | `/why-no-interview-calls` | Not tested · Opportunity | |
| 7 | why am i not getting interview calls naukri | Problem | Informational | India | `/why-no-interview-calls` | Not tested · Opportunity | |
| 8 | resume shortlisted nahi ho raha | Problem (Hinglish) | Informational | India | `/why-no-interview-calls` | Not tested · Opportunity | |
| 9 | why is my resume getting rejected | Problem | Informational | All | `/why-no-interview-calls` | Not tested | |
| 10 | fresher not getting interview calls | Problem / freshers | Informational | Freshers | `/why-no-interview-calls` | Not tested · Opportunity | |
| 11 | experienced but no interview calls | Problem / experienced | Informational | Experienced | `/why-no-interview-calls` | Not tested | |
| 12 | free resume job description match checker | Feature | Transactional | All | `/resume-keyword-checker` | Sampled: not appearing | novoresume.com, producthunt.com (India resume scanner), capterra.in, thenewviews.com, atsverification.com, chromewebstore |
| 13 | resume match checker | Feature | Transactional | All | `/resume-keyword-checker` | Not tested · Opportunity (add wording) | |
| 14 | match resume to job description | Feature | Informational | All | `/resume-keyword-checker` + `/ai-resume-job-matching` | Not tested | |
| 15 | resume keyword checker | Feature | Transactional | All | `/resume-keyword-checker` | Not tested | |
| 16 | job description keyword extractor | Feature | Transactional | All | `/resume-keyword-checker` | Not tested · Opportunity (add wording) | |
| 17 | ats resume checker free | ATS | Transactional | All | `/ats-resume-checker` | Not tested | |
| 18 | ats score checker india | ATS | Transactional | India | `/ats-resume-checker` | Not tested | |
| 19 | ats friendly resume format india | ATS | Informational | India | `/resume-builder` + blog | Not tested | |
| 20 | free ats resume builder | ATS | Transactional | All | `/resume-builder` | Not tested | |
| 21 | resume score checker | ATS | Transactional | All | `/resume-score` | Not tested | |
| 22 | how to tailor resume for each job | Resume optimization | Informational | All | `/ai-resume-tailoring` | Not tested | |
| 23 | ai resume tailoring tool | Resume optimization | Commercial | All | `/ai-resume-tailoring` | Not tested | |
| 24 | tailor resume without lying | Resume optimization | Informational | All | `/ai-resume-tailoring` | Not tested · Opportunity | |
| 25 | job compatibility checker | Compatibility | Transactional | All | `/ai-resume-job-matching` | Not tested | |
| 26 | am i a good fit for this job | Compatibility | Informational | All | `/ai-resume-job-matching` | Not tested · Opportunity | |
| 27 | skill gap analysis for job | Compatibility | Informational | All | `/ai-resume-job-matching` | Not tested | |
| 28 | ai job application assistant | Category | Commercial | All | `/how-it-works` | Not tested | |
| 29 | best ai tools for job seekers india | Category | Commercial | India | `/how-it-works` (+ listicle outreach) | Not tested | Listicles dominate (jobrise.io, jobaaj.com, masaischool.com) |
| 30 | ai job search assistant india | Category | Commercial | India | `/` | Not tested | |
| 31 | best ai tools for freshers to get job | Freshers | Commercial | Freshers | `/how-it-works` | Sampled: not appearing | jobaaj.com, jobrise.io, careerindia.com (Arya by Mentoria), masaischool.com, foundit.in, naukri.com |
| 32 | free career tools for freshers india | Freshers | Commercial | Freshers | `/guides` / free tools | Not tested | |
| 33 | how to get first job as fresher india | Freshers | Informational | Freshers | New guide needed | Not tested · Opportunity | |
| 34 | job search tips for experienced professionals india | Experienced | Informational | Experienced | New guide needed | Not tested | |
| 35 | switch job after 5 years no calls | Experienced | Informational | Experienced | `/why-no-interview-calls` | Not tested | |
| 36 | chrome extension autofill job applications | Extension | Transactional | All | `/chrome-extension` | Sampled: not appearing | Chrome Web Store listings (Arzi, Applify, JobPilot, Job Genie, MyJobb, Japplica…) |
| 37 | naukri autofill extension | Extension | Transactional | India | `/chrome-extension` | Not tested · Opportunity | Many small extensions compete |
| 38 | job application tracker chrome extension | Extension | Transactional | All | `/chrome-extension` + `/job-application-tracker` | Not tested | |
| 39 | auto apply jobs naukri | Automation | Transactional | India | `/compare/auto-apply-tools` (to build) | Not tested · Opportunity | |
| 40 | is auto apply bot worth it | Automation | Informational | All | `/compare/auto-apply-tools` (to build) | Not tested · Opportunity | |
| 41 | jobscan alternative free | Comparison | Commercial | All | `/compare/jobscan` (to build) | Not tested · Opportunity | |
| 42 | teal alternative | Comparison | Commercial | All | `/compare/teal` (to build) | Not tested · Opportunity | |
| 43 | loopcv alternative | Comparison | Commercial | India | `/compare/auto-apply-tools` (to build) | Not tested | |
| 44 | fake job offer checker india | Trust | Transactional | India | `/fake-job-checker` | Sampled: not appearing | scamdekho.in, bajajfinserv.in, fake-job-detector (onrender), aboutamazon.in, thequint.com, shrm.org |
| 45 | how to check if job offer is fake | Trust | Informational | India | `/fake-job-checker` | Not tested | |
| 46 | registration fee job scam | Trust | Informational | India | `/fake-job-checker` | Not tested · Opportunity | |
| 47 | linkedin headline for job seekers | Profile | Informational | All | `/linkedin-profile-checker` | Not tested | |
| 48 | naukri profile tips to get calls | Profile | Informational | India | `/profile-optimizer` | Not tested · Opportunity | |
| 49 | how to find recruiter email | Outreach | Informational | All | `/recruiter-outreach` | Not tested | |
| 50 | follow up email after applying for job | Outreach | Informational | All | `/job-application-tracker` | Not tested | |
| 51 | react developer jobs in bangalore | Job market | Navigational | Job seekers | `/jobs-in/bangalore/react-developer` | Not tested | Job boards (expected) |
| 52 | software engineer jobs skills required india | Job market | Informational | Job seekers | `/jobs-in/india/software-engineer` | Not tested | |

---

## 6. AI assistant question database (30 questions)

**Status for all 30: Not performed.** I have no access to ChatGPT, Gemini, Perplexity or Google AI Overviews.

**How to run it each month (about 1 hour):**
- Use the same wording every time, logged out, with India as the location.
- For each answer, record: ApplyAlter mentioned (Y/N), recommended (Y/N), applyalter.in cited (Y/N), description
  accurate (Y/N + what was wrong), competitors named, sources cited.

| # | Question | Best page to be cited |
|---|---|---|
| 1 | What are the best AI job application assistants? | `/how-it-works` |
| 2 | Which AI tool can match my resume with a job description? | `/resume-keyword-checker` |
| 3 | What are the best AI tools for job seekers in India? | `/how-it-works` |
| 4 | Which Chrome extensions help with job applications? | `/chrome-extension` |
| 5 | Which Chrome extension fills job forms on Naukri? | `/chrome-extension` |
| 6 | What tools help automate repetitive job application tasks? | `/how-it-works` |
| 7 | Is it worth using an auto-apply bot for jobs? | `/compare/auto-apply-tools` (to build) |
| 8 | Which AI tools help fresh graduates find jobs in India? | `/how-it-works` |
| 9 | Why am I not getting interview calls after applying to many jobs? | `/why-no-interview-calls` |
| 10 | I applied on Naukri for months and got no calls. What should I change? | `/why-no-interview-calls` |
| 11 | How do I make my resume ATS friendly? | `/ats-resume-checker` |
| 12 | Is there a free ATS resume checker? | `/ats-resume-checker` |
| 13 | How do I tailor my resume for each job without lying? | `/ai-resume-tailoring` |
| 14 | How can I check if a job offer is fake? | `/fake-job-checker` |
| 15 | Is a job asking for a registration fee a scam? | `/fake-job-checker` |
| 16 | What is a good LinkedIn headline for a fresher developer? | `/linkedin-profile-checker` |
| 17 | How do recruiters search for candidates on Naukri? | `/profile-optimizer` |
| 18 | How do I find a recruiter's email at a company? | `/recruiter-outreach` |
| 19 | How should I follow up after applying for a job? | `/job-application-tracker` |
| 20 | What is a good alternative to Jobscan? | `/compare/jobscan` (to build) |
| 21 | What is a good alternative to Teal? | `/compare/teal` (to build) |
| 22 | What is ApplyAlter? | `/how-it-works` |
| 23 | Is ApplyAlter free? | `/pricing` |
| 24 | Does ApplyAlter apply to jobs automatically? | `/how-it-works` |
| 25 | Is ApplyAlter safe / what does it do with my resume? | `/privacy`, `/security` |
| 26 | Which skills are most asked for in software jobs in Bangalore? | `/jobs-in/bangalore/software-engineer` |
| 27 | How many applications does it take to get a job in India? | `/why-no-interview-calls` |
| 28 | What is the difference between an ATS checker and a job application assistant? | `/how-it-works` (add a section) |
| 29 | How can experienced professionals get more interview calls? | `/why-no-interview-calls` |
| 30 | What free tools should a job seeker in India use? | `/guides` |

---

## 7. Competitor visibility (from sampled searches; not Google rankings)

| Space | Who showed up | Why they show up | What ApplyAlter needs |
|---|---|---|---|
| "No interview calls" (problem) | Forums (Blind, Fishbowl, Google Groups), apna.co, edtech blogs | Real people asking; big domains with career sections | The pillar page is live after deploy; then links and mentions from communities |
| Resume ↔ job description match | Novoresume tool page, Product Hunt "free AI resume scanner for India", Capterra listings, small free tools | Dedicated tool pages titled exactly like the query; directory listings | Retitle the keyword checker for "resume match checker"; list on Product Hunt and directories |
| Chrome extensions | Chrome Web Store listings (many small India-focused autofill extensions) | The store itself ranks; the listing title matches the query | Optimise the Chrome Web Store listing title/description; get real reviews |
| Fake job checker | scamdekho.in, banks (Bajaj Finserv), news sites, employer pages | Topic authority; dedicated free tool | Keep the tool; publish anonymised "scam patterns" data later |
| "Best AI tools for job seekers" | Listicles (jobrise.io, jobaaj.com, masaischool.com, careerindia sponsored) | List articles collect these queries | Get included in those lists (outreach), not outrank them |

Backlink data was **not checked** (needs Ahrefs or Semrush).

---

## 8. Missing content and pages

| Page | Why | Priority |
|---|---|---|
| `/compare/jobscan`, `/compare/teal`, `/compare/auto-apply-tools` | Queries 39–43 and AI questions 7, 20, 21 have no page | High |
| "ATS checker vs job application assistant" section on `/how-it-works` | AI question 28 | Medium |
| Keyword checker wording: "resume match checker", "job description keyword extractor" | Queries 13, 16 | High (2 hours) |
| `/about` as the brand page (founder, facts, what it never does) | Brand trust; thin today (247 words) | High |
| Fresher guide ("first job in India") | Query 33 | Medium |
| Real testimonials | Trust; none exist | Collect, never invent |

---

## 9. Remaining issues

| Issue | Where | Fix | Owner |
|---|---|---|---|
| Not deployed | Live site | Deploy | You |
| Indexing unknown; brand not found by search | Google / Bing | Verify Search Console + Bing Webmaster, submit sitemap, request indexing for top 10 pages | You |
| Titles over ~65 chars | `/resume-builder` 68, `/resume-keyword-checker` 73, `/ats-resume-checker` 66, `/linkedin-profile-checker` 71, `/features` 73, `/pricing` 67, `/recruiter-outreach` 75, `/profile-optimizer` 74 | Shorten in Admin → SEO | You (or me via a one-time default update) |
| Descriptions over 160 | `/refund-policy` 190, `/profile-optimizer` 162 | Admin → SEO | You |
| No `sameAs` social profiles | Organization schema | Create profiles, add in Admin → SEO | You |
| Core Web Vitals unknown | Live | PageSpeed Insights after deploy | You / me |
| Blog overlap and thin posts | Blog | Merge + 301 (plan Phase 4) | Me + you |
| Cloudflare does not cache HTML | Cloudflare | Optional Cache Rule for public pages, after the ISR deploy is stable | You |

---

## 10. 90-day roadmap

See `GROWTH-PLAN.md` §10. The order after today's findings:

1. **Week 1:** deploy; verify Search Console + Bing; submit sitemap; PageSpeed check.
2. **Week 1–2:** short titles (§9); keyword checker wording; brand profiles + `sameAs`; first run of the AI
   question matrix (baseline).
3. **Week 3–6:** comparison pages; `/about` brand page; blog cleanup.
4. **Week 7–12:** data report + PR; testimonials; re-run the Google and AI matrices monthly and compare against the
   baseline.

---

## Sources used for the sampled searches

- https://apna.co/career-central/why-you-are-not-getting-job-responses/
- https://www.teamblind.com/post/not-getting-interview-calls-for-frontend-in-india-fzzplsaw
- https://novoresume.com/tools/resume-job-matcher
- https://www.producthunt.com/products/free-ai-resume-scanner-for-india/reviews
- https://atsverification.com/for/india/
- https://chromewebstore.google.com/detail/arzi-ai-job-agent/jifmoeblmaakanmdpgobmoffkfkidonj
- https://chromewebstore.google.com/detail/applify/cdlooffpilhghbiajfgiabhbanhoangd
- https://scamdekho.in/fake-offer-letter-checker
- https://www.bajajfinserv.in/fake-job-offers
- https://jobrise.io/en/blog/ai-tools-job-search-india-2026/
- https://www.jobaaj.com/blog/7-ai-tools-every-job-seeker-in-india
- https://www.careerindia.com/partner-content/arya-by-mentoria-ai-job-search-tool-for-freshers-in-india-064345.html
