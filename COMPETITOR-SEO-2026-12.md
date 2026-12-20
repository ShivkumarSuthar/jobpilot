# Why the landing pages rank only for "ApplyAlter", and how to beat the competitors

Date: 2026-12-20. Pages checked: `https://applyalter.in/` (web app) and `https://applyalter.in/chrome-extension`.

How this was checked: 10 web searches (a US-based search engine, not Google India, so the exact order of
results in India will differ), plus each landing page fetched and measured directly: title, meta description,
H1/H2, words on the page, internal links and structured data. We have no Search Console, Ahrefs or search volume
data, so this report talks about *which pages show up and why*, not traffic numbers.

---

## 1. The short answer

Our pages are fine technically, but **they never say the words people search for**. Google can only rank a page
for a search if the page's title, H1 and headings are about that search. Ours are about a slogan.

| | What people type | What our page says |
|---|---|---|
| Home title | "AI job search assistant", "AI job application assistant India" | "get more interview calls from job applications" |
| Home H1 | same | "Don't get ~~applied~~, get shortlisted." |
| Extension title | "job application autofill chrome extension", "tailor resume chrome extension" | "Job Saver & Form Autofill" ("job saver" is not something anyone searches) |
| Extension H1 | same | "Stop applying blindly. Make yourself shortlist-ready first." |

A search for the brand name works because "ApplyAlter" is in the title. Nothing else is.

Two more things hold us back, and they are not about page code:

1. **The domain is new (December 2026) and has almost no links from other sites.** Every competitor that shows up
   is listed on Product Hunt, Peerlist, Capterra India, G2, "There's an AI for that" or SourceForge, and has blog
   posts that other sites link to. Google trusts a page more when other sites point to it.
2. **Non-Google search engines don't know us yet.** In this search engine, even "applyalter" returned only Oracle
   database docs. Bing's index feeds ChatGPT search, DuckDuckGo, Yahoo and Copilot, so this hurts AEO/GEO directly.
   The live home page has no Bing (`msvalidate.01`) or Google verification tag (they may be verified by DNS
   instead: check both webmaster consoles).

---

## 2. Who shows up instead (from the sampled searches)

| Search | Who appeared |
|---|---|
| AI resume tailoring tool India free | Kickresume, ResumeGyani, Taylor My Resume (extension), Reztune, OphyAI, Capterra India listings |
| job application autofill chrome extension | Only Chrome Web Store listings: Autofill Smartly/JobFill, Simplify Copilot, JobCopilot, Job Application Autofill, ProfVault |
| Naukri auto apply chrome extension | myjobb AI, SmartApplAI, JobPilot, Naukri Auto-Fill Assistant, FastApply blog |
| AI job search assistant India daily job matches | RozgarAI (Product Hunt), myjobb (Peerlist), PrepVerse, Job Match Pro (Capterra India), WorkIndia |
| free ATS resume checker India | Naukri career advice, JobRise, Jobscan, freshershunt, ResumeGrade, 1millionresume |
| tailor resume to job description chrome extension | Only Chrome Web Store listings (Tailor Resume, Resume Tailor, ResumeClerk, TailorCV AI…) |
| not getting interview calls after applying India | apna.co, softwaretestinghelp, Naukrigulf, Analytics India Mag, Blind threads |
| best AI job application tools 2026 | Roundups by Jobright, Simplify, LoopCV, 6figr, Jobscan, Fast Company |

What this tells us:
- **For "extension" searches, the Chrome Web Store listing is what ranks**, not a website. Our listing exists
  ("ApplyAlter: AI-Powered Resume Tailor, Cover Letter & Job Autofill") but has **0 ratings**.
- **For "India" searches, directory and launch pages rank** (Product Hunt, Peerlist, Capterra India). We are on
  Product Hunt as a profile, but there is no launch page.
- **For problem searches** ("not getting interview calls"), long blog posts on job sites win. Our free tools
  answer exactly this, but no long article of ours shows up.
- **Roundups ("best AI job tools 2026") are written by competitors**, who list themselves first. We are in none.

---

## 3. Landing pages side by side (measured 2026-12-20)

| Site | Title has the search phrase? | H1 has it? | Words | Internal links | Structured data |
|---|---|---|---|---|---|
| **applyalter.in (home)** | No | No | 1,403 | 49 | FAQPage, SoftwareApplication (no offers), Organization |
| **applyalter.in/chrome-extension** | Partly ("Form Autofill") | No | 1,572 | 49 | same |
| AutoApplyMax | Yes: "AI Job Application Assistant, AI Resume & Auto Apply" | Yes | **4,236** | **107** | 19 types incl. Offer, VideoObject, ItemList, Service |
| myjobb | Yes: "AI Job Agent: Auto Apply to Jobs in India" | Yes | 1,237 | 39 | Offer + price, FAQPage, Person |
| ResumeGyani | Yes: "Resume Builder India: Free AI Resume Maker" | Yes | 2,337 | 101 | 21 types incl. HowTo, Speakable, AggregateOffer |
| Kickresume (tailoring page) | Yes: "Tailor Your Resume to a Specific Job With AI" | Yes: "Tailor Resume to Job Description" | **4,448** | 66 | none |
| Jobscan | Yes: "ATS Resume Checker" | partly | 2,023 | 60 | FAQPage, Offer, SoftwareApplication |
| Simplify | Yes: "Your AI Agent for the Job Search" | partly | 1,457 | 45 | FAQPage |
| Careerflow | Yes: "AI Job Search Tools" | No | 2,440 | 58 | AggregateRating, Offer |
| Jobright | Yes: "AI Job Search Copilot" | No | 927 | 27 | Organization only |

Jobright ranks with a thin page because it has millions of users and links. A new site can't do that: it needs
the keyword in the title and H1, **plus** more depth than the competitor. The two closest to us in market and
size, **AutoApplyMax and myjobb, both put "AI job application assistant" / "auto apply to jobs in India" in
the title and the H1**. AutoApplyMax also adds a long "complete guide" section at the bottom of its home page.

What we already do better: speed (live page served from Mumbai, ~0.2–0.5 s to first byte), FAQ data, llms.txt,
honest positioning (no auto-apply, no passwords), free tools, compare pages, and India-only focus.

---

## 4. Plan, in order of impact

### A. On-page changes to the two landing pages (1–2 days, we can do this now)

Keep the slogans and the design. Add the search words around them. Brand wording (user, 2026-12-20): we say
**"AI-powered"**, never plain "AI" ("AI-powered job assistant", not "AI job assistant"). Google still matches
"AI job assistant" searches to it, because the words are the same and in the same order.

**Home (`app/page.tsx`)**
- Title (≈60 characters): **"AI-Powered Job Search Assistant for India: Tailored Resumes & Daily Jobs | ApplyAlter"**
  (short version if Admin → SEO cuts it: "AI-Powered Job Assistant for India | ApplyAlter").
- H1: keep "Don't get ~~applied~~, get shortlisted." as the big line and put the keyword line inside the same H1
  as a small first line: "AI-powered job search assistant for India". Google reads both.
- Meta description: start with the phrase: "AI-powered job search assistant for India: daily job matches, an honest
  tailored resume for each job, form autofill in Chrome and recruiter contacts. Free to start."
- H2s should name the features as people search them: "Daily job matches in India", "Tailor your resume to the job
  description", "Autofill job applications in Chrome", "Find the recruiter and hiring manager", "Track applications
  and follow-ups".
- Add a long section at the bottom, "The complete guide to an AI-powered job search assistant in India" (≈1,500–2,000
  words: what it is, why applications get no calls, ATS, tailoring vs. auto-apply, fake jobs, how to use it daily).
  Link from it to every free tool and feature page (target ≥90 internal links on the page, like the leaders).
- Structured data: add `offers` (free tier + the packs as an `AggregateOffer` in ₹) to `SoftwareApplication`,
  and `HowTo` for the 4 steps. No `AggregateRating` until there are real ratings.

**Extension (`app/chrome-extension/page.tsx`)**
- Title: **"AI-Powered Resume Tailor & Job Application Autofill Chrome Extension | ApplyAlter"**.
- H1: keep "Stop applying blindly…" as the big line, with the keyword line "Chrome extension to tailor your resume
  and autofill job applications" inside the H1.
- H2s by site and task: "Autofill on LinkedIn, Naukri, Indeed and Workday", "Tailor your resume beside the job
  post", "Match score and fake job check", "Safe alternative to auto-apply bots".
- Add a list of every supported site and form type (each is a search: "Workday autofill extension", "Greenhouse
  autofill", "Naukri autofill").
- Add `VideoObject` once the demo video is live (the page already has a slot for it).
- Long-form section: "How a job application autofill extension works (and why we stop before Submit)".

### B. Chrome Web Store listing (1 hour, biggest win for extension searches)
- Ask the first users for honest ratings. Target 10–20 real reviews. A listing with 0 ratings rarely ranks.
- Name: keep it, but make the first words the search phrase: "ApplyAlter – AI-Powered Resume Tailor & Job Autofill for
  LinkedIn, Naukri". The store search reads the name and the summary first.
- Description: first two lines should list the searches: tailor resume, autofill job applications, LinkedIn,
  Naukri, Indeed, Workday, cover letter, ATS score, India.
- Screenshots with captions in words people search.

### C. Pages for searches we can win honestly (1–2 weeks)
| Page | For searches like | Note |
|---|---|---|
| `/naukri-auto-apply` (article + tool links) | "naukri auto apply", "naukri auto apply extension" | Big search, all competitors are bots. Our honest angle: Naukri caps 50 applies/day and bans bots; here is the safe, faster way (autofill + daily matches). |
| `/linkedin-easy-apply-autofill` | "linkedin easy apply extension", "linkedin autofill" | Same angle |
| `/compare/myjobb`, `/compare/simplify`, `/compare/jobright`, `/compare/careerflow` | "myjobb alternative", "simplify alternative India", "jobright alternative" | Use the existing `lib/compare.ts` rules (facts from their site, checked date) |
| `/best-ai-job-search-tools-india` | "best AI tools for job seekers India 2026" | A fair roundup that includes competitors; this is how they get into these searches |
| Make `/ai-resume-tailoring` long-form | "tailor resume to job description" | Kickresume wins with 4,400 words and an example; we have the honest-tailoring angle |

### D. Getting known by other sites (ongoing, the part that takes months)
- Listings where competitors already appear: Product Hunt **launch** (not just a profile), Peerlist project,
  Capterra India, G2, SaaSHub, AlternativeTo, There's An AI For That, Futurepedia, SourceForge.
- Answer real questions on Reddit (r/developersIndia, r/IndianWorkplace), Quora and LinkedIn posts, linking the
  free tools (not the signup).
- One or two Indian startup press mentions (YourStory, Inc42, Analytics India Mag) when the extension crosses a
  milestone.
- Blogs: the posts already drafted in `agent/blog_drafts.py` should be published and each linked from the
  matching tool page (rule already in CLAUDE.md).

### E. Search engines and AI assistants (1 hour)
- Add the site in **Bing Webmaster Tools** and submit the sitemap; turn on IndexNow (the backend already has the
  code). This is the base for ChatGPT search, Copilot, DuckDuckGo and Yahoo.
- In Google Search Console: submit the sitemap, then request indexing for `/`, `/chrome-extension`, `/pricing`,
  `/compare` and each tool page.
- Re-check this report's searches each month (GROWTH-PLAN.md §8 already has the routine).

---

## 5. What to expect

- On-page fixes (A, B) can show up for long, specific searches (for example "AI resume tailor chrome extension
  India", "Naukri autofill extension") within 2–6 weeks of Google re-reading the pages.
- Short, crowded searches ("AI job search assistant", "tailor resume") need links from other sites (D) and usually
  take 3–6 months for a new domain. No page change can skip that, and anyone promising "top in a week" is
  guessing.
- Measure it: Search Console impressions per query, and Chrome Web Store installs per week.

---

## Sources

Searches and pages used (fetched 2026-12-20):
- Kickresume tailoring: https://www.kickresume.com/en/resume-tailoring/
- ResumeGyani: https://resumegyani.in/ , https://resumegyani.in/pricing
- Taylor My Resume: https://chromewebstore.google.com/detail/paheckpklcmhfdknbojdkdlppnoalnee
- Autofill Smartly/JobFill: https://chrome.google.com/webstore/detail/autofill-job-application/kbgfilncepjeoodogmebahnloidgaibg
- Simplify Copilot: https://chrome.google.com/webstore/detail/simplify-copilot-autofill/pbanhockgagggenencehbnadejlgchfc
- JobCopilot: https://chromewebstore.google.com/detail/jobcopilot/bnnacanndojemikeabbdejlamlecikcn
- myjobb: https://myjobb.ai/ , https://chromewebstore.google.com/detail/myjobb-ai-auto-apply-to-j/aeoggmbongnapneiobbkonlicmfagpfg , https://peerlist.io/myjobb/project/ai-job-agent-auto-apply-to-jobs-in-india
- SmartApplAI: https://chromewebstore.google.com/detail/smartapplai-auto-apply-jo/bmobpdmhnagmiifameomabplgjpliokf
- FastApply on Naukri auto apply: https://blog.fastapply.co/naukri-auto-apply-2026
- RozgarAI: https://www.producthunt.com/posts/rozgar-ai
- Job Match Pro: https://www.capterra.in/software/1094470/Job-Match-Pro
- Naukri free ATS tools: https://www.naukri.com/career-advice/free-tools-to-test-your-resume-ats-friendly
- JobRise ATS India: https://jobrise.io/en/blog/ats-checker-free-india-2026/
- Jobscan: https://www.jobscan.co/
- AutoApplyMax: https://www.autoapplymax.com/
- Simplify: https://simplify.jobs/
- Jobright: https://jobright.ai/ , https://jobright.ai/blog/best-simplify-alternatives/
- Careerflow: https://www.careerflow.ai/
- apna on no job responses: https://apna.co/career-central/why-you-are-not-getting-job-responses/
- Roundups: https://blaze.today/blog/ai-job-application-tools/ , https://6figr.com/blog/simplify-alternatives-722 , https://blog.loopcv.pro/simplify-alternatives/
- Our Chrome Web Store listing: https://chromewebstore.google.com/detail/applyalter-job-applicatio/lgfkijbljdmajelfafnemcppihnonhfm
