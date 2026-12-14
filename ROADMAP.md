# Roadmap: future work

Ideas that were discussed and planned but are not built yet. Each one says why it is waiting and what should
trigger it, so it is picked up when it is worth the effort rather than as soon as it is possible.

Last updated: 2026-12-11.

---

## Open items (as of 2026-12-11)

Left over from the December 2026 work (URLs, profile menu, mobile landing, link wrapping, About page, GEO check).
Deploy steps, every admin key and the third-party setup are in `DEPLOY.md` (sections "Every key in the admin
panel", "Sending recruiter mail from the user's Gmail", "Cloudflare", "Search engines and AI search" and the
go-live checklist).

### Before deploy (code)
- [x] **Full backend test suite** after the AI-wait fix and the feedback system: 611 passed on 2026-12-11
      (`.venv/bin/python -m pytest`, about 8 minutes).
- [ ] **First git commit.** The repo has staged files and no commits.
- [ ] **`llms.txt` / `llms-full.txt` fallback.** When the backend doesn't answer while the page is regenerated, the
      default pricing lines (for example "Bought sparks do not expire") can be cached and may not match the real
      settings. Leave those lines out when the billing config can't be read.

### SEO / GEO (code)
- [ ] Code fallback titles over 60 characters: `/features`, `/recruiter-outreach`, `/profile-optimizer`,
      `/resume-keyword-checker`, `/linkedin-profile-checker`, `/resume-builder`, `/pricing`, `/ats-resume-checker`
      (the CMS titles in Admin → Pages are separate).
- [ ] Real "last updated" dates: show one on the feature pages and guides, and stop the sitemap giving every static
      page today's date as `lastmod`.
- [ ] `/refund-policy` meta description is 190 characters (keep under 160); `/careers` JobPosting has no
      `validThrough`.
- [ ] `/why-no-interview-calls` Article author is the Organization: point it at a named person (the founder's
      author page) once that author exists.
- [ ] `/about`: the story says "two friends"; add Kartik's and Pradeep's names only if they agree to be named.

### Mobile / UI
- [x] Chrome extension colours (done 2026-12-11, extension 3.8.1): dark `--green` darkened in all 3 palettes, new
      `--brand-text` and `--green-hover` tokens, riso light `--muted` fixed. All 3 palettes × light/dark × 4 tabs pass
      WCAG AA (checked with stub data, so mostly empty states). Also fixed a stray "null" on the empty Jobs tab.
- [ ] Pricing on phones: the four plans stack into a long scroll; make them side-swipe cards or a compact table, and
      lighten the "Choose" buttons.
- [ ] Audit the app pages on a phone with real data (dashboard, tracker, settings, resume builder); they were only
      checked with sample data.
- [ ] Lighthouse run (speed and accessibility) on the landing and free-tool pages.
- [ ] Remove the unused imports in `frontend/src/app/(app)/jobs/[id]/page.tsx` (lint warnings).
- [ ] Admin panels: a search typed in one panel can still show after switching panels and back, while the address
      no longer has it.
- [ ] Optional: the tracker's mobile stage in the address.
- [ ] Frontend error reporting in production (the hydration error fixed on 2026-12-11 had gone unnoticed).

### Waiting on a decision
- [ ] **Worker scaling:** move the background work to its own worker when users grow (planned, postponed).
- [ ] **Short demo video for the landing page:** record it by hand (Screenity/OBS), or script a recording. The
      landing sections are laid out so a recording can replace each visual.

---

## Future: custom brands (decided 2026-12-14: later, not now)

Today the admin picks one of three fixed palettes (riso, slate, forest: `frontend/src/app/palettes.css`).
- **Create a brand from one colour:** the admin picks the primary colour; every other token (hover, soft fills,
  lines, surfaces, dark mode) is computed from it by formula instead of hand-written per palette.
- **Text contrast checked automatically:** text on the primary and on every surface must pass WCAG AA (4.5:1), in
  light and dark; the formula darkens or lightens until it does, or the save is refused with the reason.
- **Several saved brands** to switch between; the extension follows the chosen one, as it does today.

---

## Blog: reader discussion (comments and replies)

**What:** readers can comment under a blog post and reply to each other. The team can answer too.

**Why it is waiting:** a new blog gets little traffic, and a comment section that says "0 comments" on every post
makes the site look empty. Public discussion also needs daily moderation (spam, abuse, fake "job offer" comments)
and adds legal responsibility for user content. The SEO gain from comments is small.

**Build it when:** several posts get steady traffic, and the "Ask a question" box (below) receives questions
regularly.

**Planned design:**
- **Placement:**
  - Large screens: a small "Discussion" card in the right sidebar (`BlogArticleView.tsx`, the 280px sticky aside)
    with the comment count and a button that scrolls to the thread.
  - All screens: the full thread below the article, after the author box. On mobile the card moves to the bottom.
- **Replies:** one level deep (Reddit/YouTube style), so threads stay readable on mobile.
- **Login required:** gives every comment a real identity, cuts spam, and brings sign-ups.
- **Moderation:** comments show immediately; approving each one first would kill the conversation.
  - Each comment has a "Report" button.
  - A comment with a link, or with 2–3 reports, is hidden until an admin checks it.
  - Each user has a rate limit per hour.
- **Likes:** helpful comments rise to the top.
- **Notifications:** an email when someone replies to your comment, with an unsubscribe link.
- **Admin:** a "Comments" tab in Admin -> Blog to see reported comments, delete them and reply as the team.
- **No private messages between readers:** fake recruiters target freshers through DMs, and the site's own fake
  job checker exists because of that. Readers talk only in public threads; private messages go only to the team.
- **SEO:** render approved comments on the server, and add `commentCount` / `Comment` to the post's JSON-LD.

## Blog: "Ask a question" box (smaller step, do this first)

**What:** a "Have a question about this topic? Ask us" box under each post and in the right sidebar on large
screens. Questions go privately to the team: shown in admin, optionally emailed.

**Why:**
- No moderation and no empty-section problem.
- The questions show what readers want: add them to the post's FAQ (FAQPage schema is already built) or turn them
  into new posts.

**Effort:** about 2–3 hours. It can reuse the contact form endpoint, tagged with the post.

## Growth: invite friends, get sparks (referrals)

**What:** each user gets a personal link (e.g. `/signup?ref=ASHA12`). A friend who signs up through it gets extra
sparks, and the inviter gets sparks once that friend becomes a real user.

**Why it fits:** job seekers hunt in groups (college friends, hostels, placement WhatsApp groups). A referral is
cheaper than ads, and sparks only cost AI money when the new user actually uses them.

**Why it is waiting:** referrals only work once people like the product. Build it after launch, when the first
100–200 users are in.

**Planned design:**
- **Account page:** an "Invite friends" card with the link, a copy button and a WhatsApp share button. It shows
  "3 friends joined, 2 active, 60 sparks earned".
- **Rewards for both sides,** all admin-editable. Example numbers: the friend gets +20 extra sparks at sign-up; the
  inviter gets +30 when the friend becomes active.
- **"Active" means a real user:**
  - The friend has confirmed their email, AND
  - has done one real action, e.g. uploaded a resume and run a first AI score.
  - A bonus on sign-up alone would be farmed with fake emails.
- **Anti-abuse:**
  - A monthly cap per inviter, e.g. 10 rewarded referrals.
  - No bonus, or admin review, when the friend signs up from the same device or IP as the inviter.
  - Self-referral is blocked.
  - Referral sparks expire, e.g. after 30 days, like daily sparks.
- **Admin:** referrals per user, a list of suspicious ones, and the sparks paid out (in the economics figures).
- **Terms:** add a short section with the referral rules.
- **Data:**
  - `users.referred_by` and `users.ref_code`.
  - The reward for the inviter is granted once, as a coin lot with source `referral`.
  - In the UI these are "sparks"; code and database still say coins.

**Open decisions:** the exact reward amounts, and the activation action, e.g. a first AI score vs. a first
tailored resume.

## SEO: salary pages (`/salary/<role>-<city>`)

**What:** salary range per role and city (median, 25–75%, by experience) from job posts that state pay.

**Waiting on:** `scripts/seo-salary-report.sql`, run on the live database about a week after deploying the Adzuna
fix (`salary_is_predicted`, `agent/sources.py`). Adzuna used to fill missing salaries with its own estimates. Only
real, advertised salaries may be shown.

**Build when:** the report shows enough role + city pairs with at least ~10 real salaries. Index only those; the
rest stay noindex.

**Needs:** a salary parser (formats differ per source; convert to ₹ LPA, drop foreign currency).

## SEO: role resume example pages (`/resume-examples/<role>`)

**What:** a sample resume per role, the skills recent job posts ask for (from the job-market data), example
bullet points, and an "Edit this template" button into the resume builder.

**Build when:** Search Console shows resume-example searches, or as blog posts first, since the Gemini draft
writer can do these today.

## SEO: Hindi pages

**What:** Hindi versions of the main tools and guides (`/hi/...` with `hreflang`).

**First small step:** if Hindi blog posts are written, add a per-post language setting so the page's `lang` is
right.

## SEO / GEO: data report from our own job data

**What:** a page such as "Most requested skills in Bengaluru, 2026", built only from the `/jobs-in` data, updated
on a schedule, with the date and how it was counted. Original data is what AI search engines quote.

**Condition:** numbers come from the database, never estimated.

## SEO: comparison pages ("ApplyAlter vs X", "best free resume builders in India")

**What:** pages for people choosing a tool.

**Condition:** every claim about another product must be checked and true. These can be blog posts; no code
needed.

---

## Before any of the above: ship what was built

The SEO and free-tool work from December 2026 is not tested or deployed yet:
- free tools: ATS, keyword, fake job, LinkedIn/Naukri profile checker
- `/jobs-in` pages
- author pages, generated OG images, Organization schema
- AI sign-up analytics
- Gemini blog drafts

To ship it:
1. Run `npm run setup && npm test`.
2. Fill in admin: Gemini key (from Google AI Studio), authors, social links, IndexNow key.
3. Deploy.
4. Submit the sitemap in Google Search Console and Bing Webmaster Tools.
5. Run `scripts/seo-pool-report.sql`.

Choose the next feature from Search Console data after 4–6 weeks.
