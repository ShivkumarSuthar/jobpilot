# Profile check: what we look at and how we mark it (plan, 2026-12-30; the simple flow is built in `frontend/extension/profile.js`, the marks are not)

Goal: more shortlists. The check comes at the first "Start" on the job list, before the first job (user, 2026-12-30), then once a week.
It builds on PROFILE-RULES.md (4 gates) and `backend/agent/profile_audit.py`. Where the two differ, this file is newer.

**Decided by the user (2026-12-30): LinkedIn and Naukri only for now. One look, separate rules and a separate score for each.**

## 1. What is wrong with today's check (measured 2026-12-30)

| Problem | Seen |
|---|---|
| Only software people are marked fairly | A complete nurse, sales and accountant profile each got 55, with 0/30 for skills and 0/12 for headline skills. `skills.py` knows 133 skills, all tech |
| Wrong headline suggested | "Staff Nurse developer", "Accountant developer" (`social._role` adds "developer" to any title it doesn't know) |
| Many live job posts teach us nothing | 31,685 of 61,868 posts (51%) have no skill we know; health 79%, core engineering 75%, sales 52%, software 42% |
| The job title is read in the wrong place | LinkedIn's title filter reads the Experience section (A). We only look at the headline |
| Length counts as quality | "I like computers very much" repeated 8 times gets 12/12 for About |
| Freshers lose points for having no job | 0/8 for results and 0/5 for skills shown in work, though the project had a number |
| Not looked at at all | Photo, Open to Work, education, dates of jobs, industry, empty job descriptions, resume on Naukri, salary, preferred cities, does it agree with the resume |

## 2. How each portal really decides who the recruiter sees

No portal publishes its weights. LinkedIn says why: "due to SEO-related issues, we cannot release the actual feature
values or their order of importance" (paper 1). What IS published is the steps and what goes into each. The marks follow
those steps. How many points each line gets is our choice, kept in the published order.

**LinkedIn Recruiter: 3 steps**
1. **Filter.** Title, skills, location, industry and whatever else the recruiter ticks are "hard filters" (paper 2). Miss one
   the recruiter really set and you are normally not in the list. Not always: with few results LinkedIn adds people with
   similar titles (engineering blog 2019), and the AI search also finds qualifications that aren't written word for word (2026). What each filter reads (Recruiter help a414428): title = Experience section, current or
   past; skills = Skills section + words in relevant sections; years = START DATE OF THE EARLIEST JOB; industry = Industry field;
   degree, field of study and passing year = Education; workplace type = only people who are Open to Work.
2. **Rank.** The published inputs:
   - how close the work experience and skills are to the search (engineering blog 2019);
   - how good the person looks at each skill: seniority, endorsements, views, how well the skill fits the rest of the profile.
     One of the 4 strongest inputs (paper 1, 2015);
   - place: also one of the 4 strongest (paper 1);
   - words in job titles and job descriptions (paper 1);
   - common connections, companies, groups, schools (paper 1). LinkedIn's 2026 paper on people search (the normal search,
     not Recruiter) still uses network distance and common connections, and shows its AI title, company, location, seniority
     and text of a person (paper 3);
   - chance of a reply: the goal is "InMail Accept", a positive answer (paper 2). Open to Work and other signs of looking for
     a job put a person "higher in the ordering" (hiring blog 2019, said about Recommended Matches, the people LinkedIn
     suggests for a job; in the search itself it is known to be a filter and a group of its own, not a lift);
   - the recruiter's own taste, learned from whom they save or contact: 7 of the 10 strongest inputs in 2019
     (again Recommended Matches, not the search). **Nobody
     can improve this part of their place, so never promise a place.**
3. **A person looks.** The AI search also shows the recruiter which asked-for qualifications were found and which are missing
   (LinkedIn AI transparency page, 2026). Name, age, gender and race are not used.

**Naukri Resdex: a switch, then 3 steps**
0. **Visible at all?** "Not looking for a job change", "Not actively looking but open" and "No Email" from recruiters hide the
   profile from recruiters (Naukri blog; old, look at today's settings page before coding).
1. **Filter.** The first keyword is mandatory by itself: no word, no place in the list. Then designation, total experience,
   salary, location, notice period, education and year, last active.
2. **Order.** The recruiter picks: relevance, CV freshness or last active. Bigger customers get an order learned from their
   own choices, by skills, designation, company, location and education.
3. **The card** shows name, role, company, experience, skills, salary, cities, education. Skills are also guessed from the
   uploaded CV ("May also know"). "Recruiters are 40% more likely to contact profiles with a photo". The headline is
   "usually the first thing that a recruiter notices". Naukri says recruiters often contact only recently updated profiles.

**Instahyre**: "Active candidates" = actively looking AND profile updated in the last 60 days. Passive ones are seen only by
companies on the database plan. Its match uses skills ("the most important criterion"), location, salary, company type,
experience "along with 280 other parameters".

**Foundit**: the recruiter sees when the profile was last updated; "Active" = used it in the last 12 months. Nothing on order
is published, so it stays out of the first version.

How sure: **A** = the portal's own words or papers · **B** = a study or a guide · **C** = common sense, few points.

### Checked a second time (2026-12-30)

| Claim | Result |
|---|---|
| LinkedIn's title filter reads Experience | Sure: today's help page (a414428). It doesn't name the headline at all |
| Years counted from the start date of the earliest job | Sure: same page |
| Skills filter reads the Skills section and other relevant sections | Sure: same page |
| City, industry, company, degree, field, passing year are filters | Sure: same page |
| Open to Work: a filter, and a reason to be suggested for a job | Sure: a414428 and Recommended Matches (a413241) |
| Open to Work lifts the place in a normal recruiter search | NOT confirmed anywhere. Never say it |
| Similar titles are added when few people fit | Only the 2019 engineering blog |
| Chance of a reply counts when LinkedIn suggests people | Sure: a 2025 LinkedIn paper (STAR, https://arxiv.org/abs/2507.09797) still trains on InMail replies; it reads profile AND resume, title, skills, company, seniority, place |
| Naukri: searched by skills, education, years, employment; photo 40%; recently updated profiles get contacted | Sure for 2018: Naukri's own FAQ, read in full |
| Naukri: first keyword mandatory; sorted by CV freshness, last active, relevance; learned order for big customers | The same words from Naukri's own pages came up in several searches, the full pages were not read |
| Naukri: hidden by "Not looking for a job change" | Same, and from an old post |
| How much each thing weighs | Published by nobody |

### So the sure way to mark (recommended instead of sections 3 and 4)

Count only what is sure, all parts equal, no invented weights: **"Recruiters search by 8 things. 6 of yours are right (75%)."**
- LinkedIn 8: role in a job title, asked-for skills, city, dates on all jobs, education complete, industry, companies, Open to Work.
- Naukri 8: key skills, designation, cities, total experience, education, notice period, salary filled in, active in the last 7 days. Hidden
  profile = red line instead of a score.
- Each one is a yes or no. Skills are right when none of the 5 most asked-for skills the user really has is missing.
- Order (user, 2026-12-30): the popup comes right after log-in (new user: as soon as the details are saved), before the job
  search and never on "Start" of a job; then the tour, then the daily gift. Pictures: `dist/redesign/profile-check-flow.png`.
- Simple flow (user, 2026-12-30: "why so complex, update directly"; replaces copy only and any score or "Fix" screens): one
  popup, then the portal's own edit box opens with our text already in it, a green line on Save, the user presses Save, the
  next one opens by itself (headline, About, skills one by one, then Naukri), then "Find my jobs". We never press Save. The user
  sees no tabs at the bottom while this runs (user, 2026-12-30), and was told that filling the box is against LinkedIn's rules too, and wants it this way. The box must not cover the Save button.
- Headline, About, photo, descriptions and results are shown under it as "What the recruiter reads next": advice in the
  order of section 2, step 3, without marks.
Sections 3 and 4 stay as the list of everything to look at; their points are only used if real results ever support them.

## 3. Marks: LinkedIn (100)

| Step | Check | Points | Sure |
|---|---|---|---|
| Gets into the list 50 | Target role (or a common other name) in a current or past job title | 14 | A |
| | Skills the jobs ask for and the user really has, in the Skills section | 14 | A |
| | City | 8 | A |
| | Dates on every job, first one included, so the years come out right | 5 | A |
| | Degree, field of study, passing year | 4 | A |
| | Industry | 3 | A |
| | Company names filled in properly | 2 | A |
| Comes higher 30 | Open to Work on, right roles and cities ("Recruiters only" counts in full) | 10 | A, as a filter and in suggestions |
| | Top skills also in job titles and descriptions | 10 | A |
| | Connections in the same field (we can help: Find the recruiter) | 4 | A, size C |
| | Endorsements on the top 3 skills | 3 | A, 2015 |
| | Updated lately (LinkedIn's "Active talent" group) | 3 | B |
| A person says yes 20 | Headline: role, 2-3 skills, years | 6 | C |
| | About: what I do, skills, a result, what I want | 5 | C |
| | A result with a number | 4 | C |
| | Photo there (yes or no, never judged) | 3 | B, C |
| | Same companies, titles and dates as the resume | 2 | C |

Tips without points: answer recruiters' messages (the ranking is built around replies); verify the profile (LinkedIn: verified
members get 60% more views, but it needs an ID and may not be the cause). Not in the marks: Premium (nothing official says
it lifts a profile) and repeating a word many times (a training guide says it helps; LinkedIn's papers went past counting words
in 2015, and it reads badly).

## 4. Marks: Naukri (100)

| Step | Check | Points | Sure |
|---|---|---|---|
| Hidden? | Hidden from recruiters = no score, one red line "Recruiters can't see you" | - | A |
| Gets into the list 55 | Key skills the jobs ask for and the user really has, as recruiters write them | 18 | A |
| | Target role in the designation | 10 | A |
| | Current and preferred cities | 7 | A |
| | Total experience | 5 | A |
| | Notice period | 5 | A |
| | Current and expected salary filled in (never shown or judged by us) | 5 | A |
| | Education and passing year | 5 | A |
| Comes higher 20 | Updated or active in the last 7 days | 12 | A, 7 days C |
| | CV uploaded and the newest one | 8 | A |
| A person says yes 25 | Headline | 7 | A |
| | Photo | 5 | A |
| | Job descriptions | 5 | A |
| | Summary | 3 | A |
| | A result with a number | 3 | C |
| | Same as the resume | 2 | C |

**Instahyre (100, second version):** 10 best skills 40, experience 15, cities 15, salary 10, notice period 10, companies 5,
links 5. Not "actively looking", or not updated for 60 days = one red line first.

## 5. What makes a profile "good"

85+ Strong · 70-84 Good · 50-69 Needs work · under 50 Weak. Two rules on top:
- **Not in the list = can't be Good.** Filters are yes or no. Without the role anywhere, without any asked-for skill, or
  without a city the score stops at 69, however nice the text is.
- **"Can reach 88%"** counts only what the resume can fix, never what we'd have to invent.

The 3 fixes shown first: filters before order, order before looks; inside a step the most points first. The score says how well
the profile fits the portal's published steps. Never call it a place in the list or a chance of an interview.

## 6. Different for each person

| Who | What changes |
|---|---|
| Fresher (under 1.5 years) | Projects, internships and training count as work. LinkedIn: education 4 -> 12, the 8 points come from job dates and the role in a job title. Naukri: education 5 -> 10, total experience 5 -> 0. Headline "Fresher 2026" is right |
| 5+ years | Results should show size: team, budget, clients, area |
| Changing field | Old job titles don't match and must not be faked: those points move to skills and headline. Say plainly that the recruiter's title filter won't find them, so writing to recruiters matters more |
| Employed now | Open to Work "Recruiters only" is full marks; warn that LinkedIn can't promise full privacy. Never push the public green frame |
| Break in career | No points lost. Offer one optional line about it |
| Not in software | Skills from the job posts of that role, not from the tech list. Results in that work's words: patients or beds, target %, books closed, sites finished |
| Few posts for the role (under 15) | Compare with the resume only, and say so |
| A part the page didn't show | "Not seen", left out of the marks, never 0 |

Honesty: only facts from the resume. A changed title may add the real function ("Associate - Frontend (React)"), never a
new rank or a job that wasn't held.

## 7. Skills for every kind of work (the biggest piece)

1. The user's own skills: read from the resume when it is uploaded, confirmed once by the user.
2. What the role asks for: from our own live posts of that role. A new reader is needed, since the word list is tech only:
   one AI reading per role, not per user, kept and renewed monthly, checked by counting the words in the real posts.
3. Under 15 posts: only step 1.

## 8. Reading the page

Only the user's own, open profile, on their press. LinkedIn shows part of the skills on the profile, so the Skills page has
to be opened too. LinkedIn: copy only. Today's "Update on page" opens and fills its edit box: to be removed there.
Saved pages of the user's own LinkedIn and Naukri profile are needed; today's reader was never checked on them.

## 9. Every week

Naukri: one small, true update. LinkedIn: speak up only when the resume changed, the role asks for a new skill the user has, or
the score fell; otherwise "Profile is good", straight to the jobs. The panel says "We'll remind you", but neither the
extension, an email nor the bell does it today.

## 10. How we find out if the marks are right

- Before: about 24 made-up profiles (8 kinds of work x fresher, middle, senior), each with the band a person gives it. The
  code must agree.
- On one real person first: Naukri's Profile Performance shows how often recruiters found the profile and with which search words
  (its own help page), LinkedIn's Search Appearances shows how often it was found, the
  searchers' companies and "Job titles you were found for" (new numbers every Wednesday, help pages a553050 and a1620010; it
  doesn't say whether Recruiter searches are counted). Write both down, fix the profile by these rules, look again after 2
  weeks. That is the only proof we can get from the portals themselves.
- After: compare the score with what happened (requests accepted, replies, interviews marked). No link after 100+
  people = change the points. Until then the points are our best judgement, not proven.

## Sources (read 2026-12-30)

LinkedIn, its own:
- Paper 1, 2015, Personalized Expertise Search: https://arxiv.org/abs/1602.04572
- Paper 2, 2018, Talent Search in LinkedIn Recruiter: https://arxiv.org/abs/1809.06473 (short overview: https://arxiv.org/abs/1809.06481)
- Paper 3, 2026, Semantic Search (jobs and people): https://arxiv.org/abs/2602.07309
- Recruiter filters: https://www.linkedin.com/help/recruiter/answer/a414428
- Engineering blog, 2019: https://www.linkedin.com/blog/engineering/recommendations/ai-behind-linkedin-recruiter-search-and-recommendation-systems
- Hiring blog, 2019: https://www.linkedin.com/blog/engineering/learning/learning-hiring-preferences-the-ai-behind-linkedin-jobs
- AI transparency, 2026: https://business.linkedin.com/hire/ai-transparency/hire
- Open to Work: https://www.linkedin.com/help/linkedin/answer/a507508 · verification: https://www.linkedin.com/help/linkedin/answer/a1359065

Naukri, its own (the first two lines were read in full, marked 2018; the others refuse automatic reading and were only seen as
search extracts, so open them in a normal browser before coding):
- https://company.naukri.com/landing-page/naukri_faq/new/job_seeker/create_naukri_profile.html (and getting_naukri.html beside it)
- https://company.naukri.com/landing-page/naukri_faq/new/recruiter/resdex.html
- Resdex guide, new: https://www.naukri.com/recruit/learning-center/guides/resdex
- https://recruiterzone.naukri.com/introducing-resdex-enterprise/ (order) · https://www.naukri.com/blog/how-to-keep-job-search-confidential-on-naukri/ (hidden)

Instahyre: https://help.instahyre.com/en/article/reviewing-candidates-5kszrj/ , https://help.instahyre.com/en/article/your-profile-5pj32v/
Foundit (search extract): https://www.foundit.in/career-advice/speed-up-candidate-search-with-foundits-active-filter/

Others: LinkedIn guide of the US Department of Labor (https://www.dol.gov/sites/dolgov/files/VETS/files/LinkedInJobSearch_PG_Interactive_Feb2026.pdf);
experiment with 24,570 applications in 2018-19: a full LinkedIn profile 13.5% callbacks, none 7.9%, a bare one 7.2% (US, by a
resume company, all parts tested together: https://www.resumego.net/research/linkedin-interview-chances/).
No source for numbers often repeated in blogs ("21 times more views with a photo", "key skills are 35%"): don't use them.
