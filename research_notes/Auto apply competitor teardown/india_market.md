# India auto-apply / job application automation market (researched 2026-12-24)

Source caveat up front: much of the price/feature data on Indian auto-apply tools comes from comparison blogs written by competing vendors (FastApply, Gravity/Job Scout). They are dated and cite primary pages, but they are self-interested. Naukri's own pages (terms, FAQ, NEO page) returned HTTP 403 to my fetcher, so Naukri facts below are second-hand unless marked otherwise.

## 1. Which tools promise Naukri / LinkedIn auto-apply for Indians, how they work, INR pricing

### Takeaway
The Indian market has moved from GitHub Selenium scripts to paid "AI agent" services that hold the user's job-board session (cookies) and apply from the vendor's servers on a schedule (myjobb, ApplyCove, FastApply "Apply for Me"), plus Chrome extensions that click Apply in the user's browser. Typical price band is ₹349-₹1,999/month or ₹399-₹1,299 per application pack; Naukri itself now sells an in-house auto-apply (NEO) inside Naukri Pro / Naukri360 Pro.

### Cited Findings
**Server-side "agent" services (hold your session, apply on a schedule)**
- myjobb AI (Infyn Technologies Pvt Ltd) Chrome extension: ~4K users, 5.0 from 2 ratings, v1.0.9 updated 13 Oct 2026. You "connect" job-board accounts once; the extension reads board cookies (only after "I agree & connect"), sends them over HTTPS to api.myjobb.ai (stored AES-256), keeps sessions alive with a background alarm "heartbeat", and the agent scores new postings 0-100 vs the resume and submits to strong matches every morning at 6 AM IST within user-set limits; tailored resume variants need user approval; each submission logged — [Chrome Web Store listing](https://chromewebstore.google.com/detail/myjobb-ai-auto-apply-to-j/aeoggmbongnapneiobbkonlicmfagpfg)
- myjobb boards: Naukri, Foundit, Hirist, IIM Jobs, Instahyre, plus Workday/Greenhouse/Ashby career pages; free start of 10 applications; pays by UPI/cards/net banking — [Peerlist project page](https://peerlist.io/myjobb/project/ai-job-agent-auto-apply-to-jobs-in-india)
- myjobb pricing (as checked 12 Nov 2026 by a competitor): Pro ₹999/month for 350 applications, Max ₹1,999/month for 1,000; quarterly options; plans don't auto-renew; unused applications expire monthly; 20 free applications once. Free-tier count conflicts across sources (10 vs 20 vs 30) — [FastApply "Best auto apply tools in India 2026"](https://blog.fastapply.co/best-auto-apply-tools-india-2026); [gappsy](https://www.gappsy.com/tools/myjobb-ai/)
- ApplyCove: scheduled sessions run from its servers in a "supervised browser session"; Starter ₹349/month (30 AI matches/day, one board: Naukri or LinkedIn), Growth ₹799 (75/day, both boards), Pro ₹1,299 (150/day); free 5 auto-applies/day with no end date — [FastApply roundup](https://blog.fastapply.co/best-auto-apply-tools-india-2026)
- JobsEye: picks roles, fills each company's career-page form, sends a receipt; packs ₹399 (20 applications), ₹699 (50), ₹1,299 (150), never expire; first 15 free — [FastApply roundup](https://blog.fastapply.co/best-auto-apply-tools-india-2026)
- FastApply: Chrome extension that fills and submits in-browser, plus "Apply for Me" on its servers (paid). Modes: Co-pilot (fills, waits for user to submit), Browse & Apply (open tab), Auto-pilot. Covers Naukri, LinkedIn Easy Apply, Indeed, Glassdoor and Workday/Greenhouse/Lever/SmartRecruiters career pages; skips unsupported ATSs. ₹599/month Starter (200 applications/month), tiers of 500/1,000/2,000, ₹1,299 "90-Day Interview Sprint" (≈₹433/month); tailored resumes a USD add-on (+$7 to +$29/month); 7-day free trial — [FastApply Naukri auto apply 2026 (pub. 18 Sep 2026)](https://blog.fastapply.co/naukri-auto-apply-2026); [FastApply roundup (updated 21 Dec 2026)](https://blog.fastapply.co/best-auto-apply-tools-india-2026)
- GullyHire: "AI that applies to jobs in India", refund within 7 days if fewer than 2 drafts used; no INR price found — [mcpservers listing](https://mcpservers.org/servers/gullyhire-in-llms-txt)

**Chrome extensions (in-browser)**
- SmartApplAI "Auto Apply Jobs on LinkedIn, Naukri, Indeed" (also Foundit), 5.0 from 11 ratings — [Chrome Web Store](https://chromewebstore.google.com/detail/smartapplai-auto-apply-jo/bmobpdmhnagmiifameomabplgjpliokf)
- JobPilot: "1-Click Easy Apply" on LinkedIn, Naukri, Indeed — [Chrome Web Store](https://chromewebstore.google.com/detail/jobpilot/iamjnkhpdacbnhibbllhmmlggkjofipd)
- Job Genie: automation across LinkedIn, Naukri and Internshala on a token system — [Chrome Web Store](https://chromewebstore.google.com/detail/job-genie/bneiakaceagbgndkbmjdchnmhceldljb)
- Naukri Auto-Fill Assistant: naukri.com only, fills forms rather than applying; says no data sent to servers — [Chrome Web Store](https://chromewebstore.google.com/detail/naukri-auto-fill-assistan/iggoogkgadebfnoaepgpodmpegfiahje)
- Others listed for "Naukri auto apply": Jobs Co-Pilot | AI Auto-Applier, Jobpplyer, LinkedIn Auto Apply Bot — [Chrome Web Store search results](https://chromewebstore.google.com/detail/ceclbjolnneedbfgniakmlmhcinepbhn)

**Open-source scripts**
- lordzohar/Naukri-autoapply-bot: Selenium + BeautifulSoup, README says updated for Naukri's 2026 redesign, logs applied/failed URLs to CSV, warns excessive automation may lead to account restrictions — [GitHub](https://github.com/lordzohar/Naukri-autoapply-bot)
- GoliathReaper/JobSailor (Naukri apply + answers screening questions), snapfast/AutoMates (Naukri + LinkedIn bots, Python 3.10+); a GitHub topic "naukri-bot" exists — [relatedrepos](https://relatedrepos.com/gh/GoliathReaper/JobSailor); [ecosyste.ms](https://awesome.ecosyste.ms/projects/github.com%2Fsnapfast%2FAutoMates); [naukri-bot topic](https://repos.ecosyste.ms/hosts/GitHub/topics/naukri-bot)
- Very common adjacent script: daily Naukri profile "refresh" bots (navchandar/Naukri; kartikeyporwal resume update scheduler; Automation Anywhere "Naukri Profile Update" bot) to keep the profile looking recently updated — [GitHub navchandar](https://WWW.GITHUB.COM/navchandar/Naukri); [GitHub kartikeyporwal](https://github.com/kartikeyporwal/naukri.com_resume_update_scheduler); [Automation Anywhere bot store](https://botstore.automationanywhere.com/bot/naurki-profile-update)
- Developer write-up of an AI Naukri auto-apply tool — [DEV Community](https://dev.to/pranesh_nangare_2dff2c3a1/built-a-tool-to-auto-apply-to-jobs-on-naukricom-using-ai-1557)

**Human "we apply for you" services**
- mployee.me "Apply for you": experts apply to 15-25 jobs/day with customised resumes, from $399/month (USD, India listed among markets) — [mployee.me](https://www.mployee.me/job-application-plan)
- Freelance gigs (Fiverr/Freelancer) from Indian sellers, e.g. ₹1,050 for 30-40 applications over 7 days — [Fiverr seller](https://fiverr.com/senboy96/apply-job-for-you); [Freelancer.in](https://www.freelancer.in/projects/time-management/professional-job-hunter-required)

### Inferences
- The leading Indian products compete on "applies while you sleep" (cookie-holding server agents). That design requires users to hand over job-board sessions — a privacy and ToS weak point a "you press Submit" product can attack.
- Price anchors for Indian users: ₹349-₹999/month entry, ~₹3-₹20 per application. An auto-apply-to-submit feature priced in Sparks should land inside that per-application range.
- Most competitors cap per day (5-150) and most skip unsupported company ATSs; career-page coverage is a differentiator (JobsEye's whole pitch).

### Gaps
- No verified INR prices for Jobsbuddy, Apna, HireMee, SmartApplAI, JobPilot or Job Genie; I did not find primary pricing pages for them.
- Telegram/WhatsApp "we apply for you" groups: found no citable sources.
- myjobb pricing seen only via a competitor's blog; myjobb.ai/pricing not fetched directly.

## 2. Naukri's own features, paid services, daily limit, and terms on automation

### Takeaway
Naukri now sells its own auto-apply (Naukri NEO, inside Naukri Pro / Naukri360 Pro), keeps a reported 50-applications-a-day cap per account, sells FastForward visibility services (₹1,050-₹1,950), and its terms ban automated crawling/scraping. I could not read Naukri's pages myself (403).

### Cited Findings
- Naukri NEO = Naukri's AI job agent inside Naukri360 Pro: matches to live Naukri roles, tailors the resume, and can apply automatically if the user turns that on (citing Info Edge FY26 annual report p.39) — [Gravity blog, 11 Dec 2026](https://gravity.fast/blog/naukri-fastforward-vs-job-scout/); NEO page itself: [naukri.com/naukri360/neo-auto-apply-job-agent](https://www.naukri.com/naukri360/neo-auto-apply-job-agent) (403 to me; title "What Is Naukri Neo, the Auto Apply Job Agent?")
- NEO covers Naukri jobs only; "Apply on company site" postings leave Naukri and Naukri-only tools can't complete them; a standard account has one-click Apply and can apply to up to five jobs at once — [FastApply roundup](https://blog.fastapply.co/best-auto-apply-tools-india-2026)
- Naukri Pro price: App Store in-app listing shows Naukri Pro 1 month $25, 3 months $50, 6 months $75 (USD store figures); a Devdiscourse article cites ₹2,999 for 6 months. Conflicting; verify in-account — [App Store](https://apps.apple.com/app/id482877505); [Devdiscourse](https://www.devdiscourse.com/article/technology/3705486-naukri-launches-ai-powered-resume-maker-to-help-job-seekers-build-professional-recruiter-ready-cvs-effortlessly)
- Daily cap: Naukri FAQ (naukri.com/faq/job-seeker-apply) reportedly says "maximum of 50 jobs in a day"; manual and tool applications share it — [FastApply Naukri article](https://blog.fastapply.co/naukri-auto-apply-2026) (I could not open the FAQ: 403)
- FastForward price list checked 4 Dec 2026 incl. 18% GST: Resume Display from ₹1,050/1 month (link now goes to "Expert Power Profile"), Priority Applicant ₹1,146/3 months (link now redirects to Naukri360 Pro), Resume Writing ₹1,950, Jobs For You ₹1,848/3 months; pre-tax ₹890/₹971/₹1,653/₹1,566 — [Gravity blog](https://gravity.fast/blog/naukri-fastforward-vs-job-scout/)
- Naukri launched an AI resume maker (Naukri Pro) — [Tribune India](https://www.tribuneindia.com/news/business/naukri-launches-ai-powered-resume-maker-to-help-job-seekers-build-professional-recruiter-ready-cvs-effortlessly)
- Naukri terms (search snippet, not read in full): prohibited activities include "Use automated means to crawl and/or scrape content from Naukri.com" and loads imposing disproportionate strain on infrastructure — [naukri.com/termsconditions](https://www.naukri.com/termsconditions) (403 to fetcher)
- Naukri's llms.txt (updated 2025-10-15) sets "AllowCommercialUse: No" — [naukri.com/llms.txt](https://naukri.com/llms.txt)
- No published Naukri penalty policy for job seekers using browser tools found; a competitor says it "will not pretend to know" — [FastApply Naukri article](https://blog.fastapply.co/naukri-auto-apply-2026)
- Recruiter side: Naukri recruiter sees "recruiter viewed your resume"-type signals; a r/developersIndia commenter (Nov 2024) says they get that notification and "nothing happens", "I have no faith left in Naukri" — [r/developersIndia mirror](https://reddit.birdcat.cafe/r/developersIndia/comments/1gspkgn/share_the_wildest_thing_youve_automated_as_a/lxg0yge)

### Inferences
- With NEO, Naukri legitimises auto-apply on its own board while its ToS bans automation by others; third-party Naukri auto-apply is exposed to Naukri tightening enforcement. A tool that fills + lets the user press Submit is the lower-risk position (consistent with ApplyAlter's existing "never presses Submit" claim).
- The 50/day cap means "unlimited auto-apply" claims on Naukri are capped by Naukri anyway; quality/fit is the real lever.

### Gaps
- Could not read Naukri's terms, FAQ or NEO page directly (HTTP 403). Exact NEO price, daily cap inside NEO, and whether recruiters see NEO applications differently: unknown.
- No source on Naukri recruiter-side flags for bot applications.

## 3. LinkedIn India specifics

### Takeaway
LinkedIn explicitly bans automation extensions and has added unpublished daily/speed limits on Easy Apply; India-specific Easy Apply share and ban counts are not public.

### Cited Findings
- LinkedIn "has introduced daily and speed limits on Easy Apply submissions" to help users "focus on creating thoughtful, genuine applications"; no numbers given — [LinkedIn Help a512353](https://www.linkedin.com/help/linkedin/answer/a512353)
- "we don't permit the use of unauthorized third party software", including "browser plug-ins/extensions" that automate activity; "using unauthorized tools may result in a degraded user experience, restricted functionality, or account restriction" — [LinkedIn Help a1341387](https://www.linkedin.com/help/linkedin/answer/a1341387)
- Restricted members are asked to disable the software; account re-enabled at the time in the notice — [LinkedIn Help 90586](https://www.linkedin.com/help/linkedin/answer/90586)
- LinkedIn restricted the developer of an open-source auto-apply bot for "repeatedly sharing content that facilitates access to tools that automate activity" — [Semafor, 12 Sep 2024](https://semafor.com/article/09/12/2024/linkedins-have-nots-and-have-bots)
- Global: ~11,000 applications/minute on LinkedIn, up 45% in a year — [eWeek (citing NYT)](https://www.eweek.com/news/ai-job-applications-linkedin/)
- India: applicants per open role more than doubled since 2022; 94% of Indian job seekers plan to use AI in job search; 76% say job hunting got tougher; 72% actively looking — [People Matters, 8 Jan 2026 (LinkedIn research)](https://www.peoplematters.in/news/recruiting-and-onboarding/applicants-per-job-double-in-india-intensifying-job-search-pressure-linkedin-47949)
- India 2025: 49% of job seekers apply to more jobs than ever but hear back less — [LinkedIn press release 2025](https://news.linkedin.com/2025/talent-campaign-b2b-press-release)

### Inferences
- Any LinkedIn feature should stay "fill, user submits" with no automated clicks to avoid account restrictions for users.

### Gaps
- No India-specific Easy Apply share or count of Indian account restrictions found. Third-party "safe thresholds" (e.g. 100-150/day) come from vendor blogs and are unverified.

## 4. What Indian recruiters say about mass / bot applications

### Takeaway
LinkedIn's 2026 India research is the main hard data: AI-generated applications are the top reason recruiters say hiring got harder (53%), and recruiters respond by adding more AI screening — meaning bulk applications increasingly meet AI filters, not people.

### Cited Findings
- Among Indian recruiters who say hiring got harder, 53% cite a surge in AI-generated applications vs 47% skills shortage; 74% struggle to find the right talent; ~8 in 10 plan to expand AI use in screening; 71% of AI-using recruiters say it surfaces candidates they'd miss — [HR Katha, 5 Feb 2026](https://www.hrkatha.com/automation/are-ai-generated-applications-adding-to-recruiters-woes-in-india/); [Hans India](https://www.thehansindia.com/business/as-hiring-gets-tougher-in-india-71-of-recruiters-are-turning-to-ai-to-find-hidden-talent-they-would-otherwise-miss-linkedin-1045193)
- Indeed India: only 5% of Indian employers aren't using AI-powered hiring tools — [Indeed India insights](https://in.indeed.com/insights/indias-ai-hiring-paradox-high-adoption-zero-resistance-plus-a-growing-human-gap)
- Coverage of AI-generated applications adding to hiring challenges in India — [Storyboard18](https://www.storyboard18.com/digital/ai-generated-job-applications-add-to-hiring-challenges-in-india-report-88724.htm); SHRM India on fraudulent candidates/AI applications "breaking recruitment" — [SHRM India](https://www.shrm.org/in/topics-tools/news/blogs/fraudulent-candidates-ai-generated-applications-breaking-recruitment)
- Vendor claim (less rigorous): Indian TA teams "swamped" by polished applications from gen-AI and auto-apply tools, "411% more applications, half the recruiters" — [TalentRecruit blog](https://www.talentrecruit.com/?p=48223)

### Inferences
- Mass auto-apply in India is a declining-returns strategy: recruiters screen harder with AI. Positioning "fewer, better-fit applications that get shortlisted" fits the evidence.

### Gaps
- No Naukri/foundit/Indeed India survey specifically on bot-submitted applications found. No sample size given for the LinkedIn India recruiter figures.

## 5. Indian job seeker pain points (volume, reply rates, scams)

### Takeaway
Indian seekers apply more and hear back less, report widespread ghosting, and face very high scam exposure — so trust, fit, and verified postings matter as much as speed.

### Cited Findings
- 93% of 1,161 Indian respondents encountered suspicious/fraudulent job opportunities; 51% not confident spotting a genuine recruiter; 52% missed a genuine opportunity due to fakes; 46% lost money; Gen Z / ≤2 years' experience most vulnerable — [Business Today, 9 Jul 2026 (Indeed survey)](https://www.businesstoday.in/jobs/story/more-than-9-in-10-job-seekers-encounter-fake-job-offers-542006-2026-07-09); [CXOToday](https://cxotoday.com/research/indeed-report-job-scams-erode-trust-as-50-of-indian-job-seekers-struggle-to-spot-real-recruiters/)
- 63% of Indian professionals have seen a job they suspected was a scam; 57% never saw anyone in their network share a scam experience — [Deccan Chronicle (LinkedIn study)](https://www.deccanchronicle.com/jobs-and-education/linkedin-study-on-the-scam-stigma-gap-2012868); 8 in 10 now vet roles for scams before applying — [Lokmat Times](https://www.lokmattimes.com/business/eight-in-ten-indian-job-seekers-now-vet-roles-for-scams-before-applying-report/amp/)
- 73% of 1,000 respondents experienced ghosting by prospective employers (April 2024 survey) — [Media India, Jan 2025](https://mediaindia.eu/?p=133538)
- 49% apply to more jobs than ever but hear back less (LinkedIn 2025) — [LinkedIn press release](https://news.linkedin.com/2025/talent-campaign-b2b-press-release)
- Job seeker calls LinkedIn/Naukri in 2025 "nothing short of horror" — [Business Today, 9 Jan 2025](https://www.businesstoday.in/amp/latest/trends/story/linkedin-naukri-nothing-short-of-horror-frustrated-job-seeker-on-how-job-platforms-in-2025-are-sucking-soul-460167-2025-01-09)
- Unverified: a blog claims ~60% of Easy Apply applications at Infosys/TCS/Wipro never reach a human (unnamed "2025 study") — [jobrise blog](https://jobrise.io/en/blog/linkedin-job-search-strategy-india/)

### Inferences
- An auto-apply-to-submit feature for India should pair with fake-job checks (ApplyAlter already has `trust.text_flags`) and fit scoring before submission; that addresses the two loudest pains (scams, no replies) that pure-volume bots ignore.

### Gaps
- No reliable India figure for applications per hire or average reply rate per application.
- No data on Internshala, Instahyre or foundit daily limits or native auto-apply features; searches returned nothing authoritative.
