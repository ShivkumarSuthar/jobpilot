# Profile rules: what a hiring team calls a "best" profile

Rules for scoring and improving a job seeker's resume, LinkedIn and Naukri profiles. Use them in profile check,
resume review and the AI rewrite prompts. Each rule can be checked from the profile text, gives points, and has
a fix the user can act on. Written 2026-12-14 (sources at the end; ranking details from third-party blogs are
marked "unconfirmed").

## How a hiring team actually reads a profile (the 4 gates)

A profile has to pass each gate in order. Fixing a later gate is wasted work if an earlier one fails.

1. **Found:** the recruiter types a title + skills + city (+ years) into LinkedIn Recruiter or Naukri search. No
   matching words in the indexed fields means the profile never shows up.
2. **Clicked:** in the results list the recruiter sees only a snippet: name, headline, current title and company,
   location, and on Naukri the last-updated date. The snippet decides the click.
3. **Shortlisted (6-8 second scan):** eye-tracking studies show ~80% of the first look goes to current title and
   company, the dates, previous title and company, and education. Then the summary at the top, bold titles and
   bullets.
4. **Trusted (hiring manager read):** numbers, scope and proof that the claims are real, with no gaps or red flags.

## Scoring (100 points)

| Gate | Points |
|---|---|
| 1. Found (keywords in the right fields) | 30 |
| 2. Clicked (headline + snippet) | 20 |
| 3. Shortlisted (scan-friendly structure) | 25 |
| 4. Trusted (proof, consistency) | 25 |

Labels: 85+ Strong, 70-84 Good, 50-69 Needs work, under 50 Weak. Every lost point must come with a one-line fix.
Never invent facts: a fix may only reword or reorder what the user's resume already says, or ask them for the
missing number.

## Gate 1: Found (30)

The target role and skills come from the user's job search (Settings: roles, skills) and from what the market asks
for that role (market score demand list).

- **F1 Target title in the headline / resume title (8).** The exact role title recruiters search for (e.g. "React
  Developer", not "Tech enthusiast"). Fix: put the title first.
- **F2 Title variants (4).** At least one other common name for the role somewhere (e.g. "Frontend Engineer"
  alongside "React Developer"), using `ROLE_FAMILIES`. Recruiters search different names.
- **F3 Top market skills present (8).** Of the 10 skills the market asks for most for this role, the ones the user
  really has appear in the skills list. -1 per missing skill the resume shows evidence of.
- **F4 Skills where they're indexed (4).** LinkedIn: in the Skills section (not only in text). Naukri: in Key
  Skills. Resume: a plain Skills section, not inside an image or table.
- **F5 Location and work mode set (3).** Current city + cities open to + remote if wanted. Recruiters filter by
  location first.
- **F6 Years of experience readable (3).** Clear dates on every job (month + year) so total years can be worked
  out; recruiters filter by years.

## Gate 2: Clicked (20)

- **C1 Headline formula (8):** `Role | X yrs | 2-3 core skills | one proof or differentiator`.
  Example: "React Developer | 3 yrs | TypeScript, Next.js | Cut checkout load time 40%". Not the default "Job at
  Company". Naukri headline: same formula, under 250 characters.
- **C2 Current title matches the target (4).** If the current job title is different (e.g. "Associate"), add the
  real function: "Associate - Frontend (React)".
- **C3 Open to work (4).** LinkedIn "Open to work" on (Recruiters only if employed). Naukri: actively looking,
  notice period filled. Recruiters filter for people who are available.
- **C4 Fresh (4).** Naukri profile updated in the last 7 days, LinkedIn active in the last 30 days (recency is
  shown to recruiters; its weight in ranking is unconfirmed).

## Gate 3: Shortlisted (25)

- **S1 Summary at the top (5).** 2-4 lines: who you are, years, stack, best result, what you want next.
- **S2 Current role first and clear (5).** Title, company, dates on one line each, newest first.
- **S3 Bullets, not paragraphs (5).** 3-6 bullets per recent job, each under ~2 lines, starting with an action verb.
- **S4 Clean layout (5).** One column, standard headings (Summary, Experience, Skills, Education, Projects), no
  photos/graphs/icons in the resume, enough white space. Parses cleanly as text (ATS).
- **S5 Length right for level (5).** Under 5 yrs: 1 page. 5+ yrs: up to 2 pages, with the strongest part on page 1.

## Gate 4: Trusted (25)

- **T1 Numbers (8).** At least half of the recent bullets have a number: %, time, money, users, scale, team size.
  Fix: ask the user for the number; never make one up.
- **T2 Skills backed by work (5).** Each top skill appears in at least one job or project bullet, not only in the
  list.
- **T3 Consistent everywhere (4).** Same titles, companies and dates on resume, LinkedIn and Naukri.
- **T4 Gaps and short stints explained (3).** A gap over 6 months or a job under 1 year has a one-line reason.
- **T5 Proof links (3).** GitHub, portfolio, or project links for tech/design roles; certificates only if relevant.
- **T6 No red flags (2).** No typos, no buzzword pile ("hardworking, passionate team player"), no "responsible for"
  bullets, professional email, no personal details beyond city (no DOB, religion, photo on the resume).

## Fresher version

Same gates, with these swaps: Projects replace Experience (each with stack + result + link), internships count as
experience, CGPA shown if 7+ (or 70%+), headline uses "Fresher" or the graduation year instead of years.

## Platform notes

- **Resume:** gates 1, 3, 4 matter most (ATS + 6-8 s scan). A tailored copy per job moves F1/F3 to the job's words.
- **LinkedIn:** headline, current title, Skills section and About are what search and the snippet use. Keywords in
  headline and job titles count most (third-party, unconfirmed).
- **Naukri:** Resume Headline, Key Skills, last-updated date and profile completeness. Naukri's own blog says
  missing key skills means not showing up in search; its exact ranking formula isn't published.

## Sources

- TheLadders eye-tracking study (2014, and the 2018 follow-up on HR Dive): https://www.bu.edu/com/files/2018/10/TheLadders-EyeTracking-StudyC2.pdf,
  https://www.hrdive.com/news/eye-tracking-study-shows-recruiters-look-at-resumes-for-7-seconds/541582/
- Naukri official blog (key skills, headline, completeness): https://www.naukri.com/blog/how-to-set-your-naukri-profile/amp/,
  https://www.naukri.com/blog/time-to-revisit-your-profile-on-naukri/
- How recruiters search LinkedIn (third-party): https://www.jobscan.co/blog/recruiters-find-linkedin/,
  https://www.jobscan.co/blog/job-seekers-linkedin-recruiter-search/
