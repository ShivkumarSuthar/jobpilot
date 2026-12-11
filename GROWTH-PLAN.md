# ApplyAlter growth plan: 90 days

Written 2026-12-11. Companion to `SOCIAL-POSTS.md` (ready posts), `ROADMAP.md` (deferred product ideas) and the SEO
audit of the same date. Every recommendation below is based on what the product does today; nothing here asks for
fake reviews, bought links or invented numbers.

**The one problem we sell against:** "I apply everywhere and get no interview calls." Every page, post and
experiment should connect back to that sentence.

---

## 0. Where we start (checked, not assumed)

| Area | State today |
|---|---|
| Live site | Old version. Admin 2FA, new homepage copy, `/how-it-works`, `/why-no-interview-calls`, signup noindex are built and tested locally, **not deployed**. |
| Reliability | Cloudflare 522s and >30 s responses seen on the live site. Homepage is `no-store`, so every crawl hits the server. |
| Free tools (no AI cost per use) | ATS checker, keyword checker (resume vs job description), LinkedIn/Naukri profile checker, fake job checker, resume score, resume builder. |
| Brand data | `/about` is thin. Organization schema has **no `sameAs`** (no social profiles set in Admin → SEO). Chrome Web Store listing exists. |
| Social proof | No testimonials, no reviews, no case studies anywhere. (Correct: none were invented.) |
| Referrals | No user referral program. |
| Analytics | GA4 events exist for sign-up, login, free tool use, purchase, AI referrals. **Missing:** email verified, resume uploaded, first match score, first tailored resume, extension installed, first application marked "Applied". Activation can't be measured yet. |
| Search Console / Bing | Not verified yet (user task). |

---

## 1. Brand knowledge infrastructure

**Goal:** Google, ChatGPT, Perplexity and Gemini all describe ApplyAlter the same, correct way.

1. **One approved description, used everywhere.** Copy these exactly into every profile and listing:
   - *One line:* ApplyAlter finds fresh jobs in India that fit your resume, tailors your resume honestly and fills
     application forms. You check and submit.
   - *Two lines:* add "Free to start; pay once for Sparks when you need AI help. No subscription, no auto-apply."
   - *100 words:* the "What is ApplyAlter?" answer on `/how-it-works`.
2. **Rewrite `/about` into the brand page:** who built it and why (founder story, with Kartik's permission), who
   it is for, what it does, what it never does, pricing model, where it runs (web + Chrome), contact, last updated.
   Add a plain "Facts" box: founded year, based in India, product type, platforms.
3. **Create the profiles, then link them:** LinkedIn company page, YouTube channel, X, Instagram, Product Hunt
   (when launching), Chrome Web Store (exists). Add each URL in Admin → SEO → social profiles so the
   Organization schema gets `sameAs`.
4. **Keep `llms.txt` / `llms-full.txt` current** whenever pricing or features change (they read live prices
   already; the feature list is static text).

| Effort | Cost | Time to results |
|---|---|---|
| 1–2 days | ₹0 | 4–8 weeks (as pages get recrawled) |

---

## 2. Competitor comparison pages

**Build three pages, not ten:**

| Page | Searcher's intent | ApplyAlter's honest angle |
|---|---|---|
| `/compare/jobscan` | "Jobscan alternative", "free Jobscan India" | Free keyword/ATS checks; ₹ pay-per-use instead of a US-dollar monthly plan; daily jobs + tailoring, not only scanning |
| `/compare/teal` | "Teal alternative" | Tracker is free; tailoring never invents; Naukri support |
| `/compare/auto-apply-tools` | "auto apply bot India", "LoopCV / JobTatkal review" | We don't auto-apply, and say why: fewer, better applications |

**Rules for every comparison page:**
- Check each competitor's features and prices on **their own site**, and print "Checked on <date>" on the page.
  Re-check every quarter.
- Include a "Where <competitor> is better" section. Pages that only praise us are not trusted by readers or AI.
- No competitor logos or screenshots; names in text only.
- One page per competitor (or category); never several pages chasing the same query.

| Effort | Cost | Time to results |
|---|---|---|
| ~1 day per page | ₹0 | 1–3 months |

---

## 3. Trust and social proof (real only)

1. **Ask at the right moment.** When a user moves an application to **Interview** in the tracker, show a small
   prompt: "Did ApplyAlter help? Tell us in one line." with a checkbox "You may show this with my first name and
   city." Store consent with the quote. *(Small build: needs approval.)*
2. **Case studies:** once 3 users reach an interview, ask for a 15-minute call. Write: situation → what changed
   (resume, targeting, follow-up) → result, with their approval of the final text.
3. **Founder story:** Kartik's story, only after he says yes, and with his approved wording.
4. **Show it honestly:** a "What users say" block only when there are at least 3 real, consented quotes. No
   star ratings in structured data until there are real reviews on a third-party site.
5. **Reviews off-site:** after ~20 active users, ask happy users for a Chrome Web Store review (that listing is
   seen by everyone installing the extension). G2/Capterra later; they matter less in India for B2C.
6. **Policies already exist** (privacy, terms, refunds, security). Link them from the signup page footer.

---

## 4. Free tools: what to build (and what not)

| Proposed tool | Already covered by | Verdict |
|---|---|---|
| Resume match checker | `/resume-keyword-checker` (resume vs job description) | **Don't build.** Add "resume match checker" wording to that page's headings and FAQ instead. A second page would compete with the first. |
| Job description analyzer | Same keyword checker (it extracts what the job asks for) | **Don't build** a separate page. Consider a "paste only the job post" mode on the same page. |
| Resume keyword extractor | Same | **Don't build.** |
| ATS resume checker | `/ats-resume-checker` | Exists. Improve page content only. |
| Resume summary generator | Nothing | **Maybe later.** Needs an AI call per use (real cost + abuse risk). If built: 1 free try without login, more after sign-up, strict rate limit. Build only if search data shows demand. |
| Notice period / CTC hike calculator | Nothing | **Candidate to research.** India-specific, no AI cost, easy to build. Check real search volume in Google Keyword Planner first. |

**Before building any new tool:** look up the main query in Keyword Planner (or Search Console after launch),
confirm it fits the "no calls" problem, and confirm it can lead to a sign-up. Budget ~2 days per tool.

---

## 5. Digital PR and brand authority

**Our unfair advantage is our own data.** Publish it, aggregated and anonymous:

1. **Monthly "skills employers ask for" report** per city/role, from the `/jobs-in` data (already computed).
   One page per month + a LinkedIn post + a short note to journalists who cover hiring.
2. **"Fake job patterns in India" report** from fake job checker results: only counts and red-flag types, never
   user text. *(Check that the checker stores nothing personal before publishing anything.)*

**Where to pitch (editorial, no paid placements):** Indian startup and tech media (e.g. YourStory, Inc42,
Analytics India Magazine), career writers on LinkedIn, college placement cells (the TPO email in
`SOCIAL-POSTS.md`), expert-quote platforms for journalists (e.g. Qwoted, Featured).

**Links we want:** college placement/career pages, "free tools for job seekers" resource lists, our research
cited by news. **Links we refuse:** bought links, link exchanges, directory spam.

---

## 6. Video and social

Ready material: `SOCIAL-POSTS.md` (6 posts, reel scripts, bios). Post only after deploy.

| Channel | Format | Cadence | Notes |
|---|---|---|---|
| LinkedIn (founder profile first) | Text + screenshot; "no calls" lessons; build-in-public | 3 / week | Founder profile reaches more people than a company page |
| Instagram Reels / YouTube Shorts | 30–60 s screen recordings: "fix this resume line", "3 signs this job is fake" | 3 / week (same video) | Real product on screen, real voice |
| YouTube (long) | 8–12 min: "Why you're not getting calls: fixing a real resume" | 2 / month | Embed each video on the matching page |
| Reddit (r/developersIndia, r/IndianWorkplace, r/cscareerquestionsIN) | Answer questions in full; link only where the sub allows | Few answers / week | Read each sub's self-promotion rules first; one ban hurts more than ten posts help |
| WhatsApp / Telegram job groups | Fake job red-flag cards | When relevant | Educational, not ads |

---

## 7. Conversion: visitor → active user

**First fix measurement (needs approval, ~1 day):** add GA4 events `email_verified`, `resume_uploaded`,
`first_match_score`, `first_tailored_resume`, `extension_installed`, `application_marked_applied`.

**Funnel to watch:** visit → sign-up → email verified → resume uploaded → first match score (**activation**) →
first tailored resume → returns within 7 days (**retention**).

**Likely leaks to check once data exists:**
- Email verification step: how many never click the link? (Resend must be set up before launch.)
- Users who sign up without a resume never see value: the first screen after sign-up should ask for the resume.
- Free tool users: do they see a clear "do this for every job, daily" next step after their result?
- Mobile: most Indian job seekers are on phones; the extension is desktop-only, so the mobile path must make
  sense on its own (matches, scores, tracker).

Targets get set **after** 2 weeks of baseline data, not before.

---

## 8. AI visibility monitoring (monthly, 1 hour)

1. **Fixed prompt set (20 prompts),** e.g.:
   - "Best AI tools for job seekers in India"
   - "Jobscan alternative free"
   - "Why am I not getting interview calls after applying on Naukri"
   - "How to check if a job offer is fake in India"
   - "What is ApplyAlter"
   - Plus 15 more across the keyword groups in the audit.
2. **Run them in** ChatGPT (search on), Perplexity, Gemini and Google (India, logged out, note if an AI Overview
   appears). Same wording every month.
3. **Record in a sheet:** date · engine · prompt · ApplyAlter mentioned (Y/N) · recommended (Y/N) · our URL cited ·
   description accurate (Y/N + what was wrong) · competitors named.
4. **Also look at:** Admin → AI sign-ups card (visitors arriving from AI assistants), Search Console clicks on the
   new pages.
5. **Act on it:** if an engine describes us wrongly, fix the page it cites; if a competitor is always named,
   check what page of theirs is cited and whether we answer that question better.

---

## 9. Growth experiments

Each runs 2–4 weeks. Start only 2–3 at a time.

| # | Experiment | Objective | Audience | Cost | Steps | Success metric | What we learn |
|---|---|---|---|---|---|---|---|
| E1 | College placement cells | Sign-ups from final-year students | Freshers via TPOs | Time | Email 30 TPOs with the template; offer a free 20-min session | ≥3 colleges share; activated sign-ups per college | Whether freshers are our best segment |
| E2 | Helpful Reddit answers | Referral traffic + brand awareness | Tech job seekers | Time | 3 full answers/week on "no calls" threads; link only where allowed | Referral visits, sign-ups from Reddit | Whether community answers convert |
| E3 | Free tool → next step | Tool users become users | Free tool visitors | ~1 day build | Show "Get jobs like this every morning" CTA after result; compare two wordings | Tool → sign-up rate | Which promise works best |
| E4 | Founder LinkedIn series | Trust + sign-ups | Working professionals | Time | 12 posts in 4 weeks on "no calls" lessons | Profile visits, site clicks, sign-ups | Whether founder content outperforms brand content |
| E5 | Comparison pages | Capture "alternative" searches | People comparing tools | ~3 days | Publish the 3 pages in section 2 | Impressions/clicks in Search Console | Whether we can rank for competitor terms |
| E6 | Shorts with real fixes | Reach | 20–30 yr job seekers | Time | 12 shorts in 4 weeks from reel scripts | Views → site visits → sign-ups | Which topics travel |
| E7 | Product Hunt launch | Backlink + early adopters | Makers, early adopters | Time | Launch after 3 real testimonials exist; prepare a demo video | Upvotes, sign-ups, backlinks | International interest (secondary) |
| E8 | User referral (later) | Product-led growth | Activated users | ~3–4 days build + Sparks given | "Invite a friend: you both get Sparks after they score a job", with anti-abuse (verified email, one per device) | Invites sent, invited users activated | Whether users share; run **only after** activation is measured and healthy |

---

## 10. 90-day roadmap

### Days 1–14: make the base solid (no new features)
- Deploy everything that is built.
- Fix reliability: cache public pages; check the server size.
- Verify Search Console and Bing Webmaster, submit the sitemap; IndexNow key.
- Add the missing activation events (section 7).
- Create the brand profiles, add them to Admin → SEO (`sameAs`).
- Start LinkedIn founder posts (E4).

### Days 15–45: trust and content
- Rewrite `/about` as the brand page.
- Blog cleanup: merge overlapping posts, add 301 redirects, real author.
- Publish 2 comparison pages (E5).
- Build the "Did it help?" testimonial prompt (approval needed).
- Run E1 (colleges), E2 (Reddit) and E3 (tool CTA).
- First AI visibility check (baseline).

### Days 46–90: authority and scale
- First monthly skills report (section 5) and pitch it.
- Third comparison page; YouTube long videos for the top 2 pages.
- Product Hunt launch, once 3+ real testimonials exist (E7).
- Decide on the referral program (E8) using the activation data.
- Second and third AI visibility checks: compare with the baseline.
- Review: which channel brought **activated** users, not just visits? Double down on the top two, drop the rest.

### Not doing in these 90 days
- New free tools before search data justifies them.
- G2/Capterra listings (little B2C weight in India now).
- Paid ads (until activation and retention are measured).
- More programmatic pages.

**What success looks like at day 90** (to confirm with real baselines at day 14): pages indexed and getting
impressions in Search Console, a steady weekly number of activated users from at least two channels,
ApplyAlter described correctly in AI answers that mention it, and at least 3 real testimonials.
