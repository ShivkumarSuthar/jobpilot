"""Hand-written blog posts that link the free tools, seeded once as DRAFTS (never published by code).

The admin reads, edits and publishes them in Admin -> Blog, like Gemini drafts. Seeded after the CMS seed (not inside
it: create_post calls cms_seo.ensure_seed). A post whose slug already exists is skipped, so an edited or deleted
draft never comes back. No invented numbers: examples are labelled as examples, and tool facts match the tool code.
"""
from __future__ import annotations

import logging

from . import db

log = logging.getLogger(__name__)
SETTING = "blog_drafts_2026_12_tools"


def _p(*paras: str) -> str:
    return "".join(f"<p>{x}</p>" for x in paras)


def _ul(*items: str) -> str:
    return "<ul>" + "".join(f"<li>{x}</li>" for x in items) + "</ul>"


def _ol(*items: str) -> str:
    return "<ol>" + "".join(f"<li>{x}</li>" for x in items) + "</ol>"


def _ba(*pairs: tuple[str, str]) -> str:
    rows = "".join(f"<tr><td>{a}</td><td>{b}</td></tr>" for a, b in pairs)
    return f"<table><thead><tr><th>Before</th><th>After</th></tr></thead><tbody>{rows}</tbody></table>"


POSTS: list[dict] = [
    {
        "slug": "fresher-resume-format-india",
        "title": "Fresher Resume Format for India: A One-Page Template That Gets Calls",
        "category": "Resume Tips",
        "tags": ["fresher", "resume format", "first job"],
        "focus_keyword": "fresher resume format",
        "seo_title": "Fresher Resume Format (India): One-Page Template & Examples",
        "meta_description": "The fresher resume format recruiters in India expect: what goes in each section, project examples, what to leave out, and a free fresher resume check.",
        "excerpt": "What goes on a fresher resume in India, section by section, with project examples and a free check.",
        "content_html": (
            _p("A fresher resume has one job: prove you can do the work before anyone has paid you to do it. Recruiters "
               "hiring freshers skim for the role you want, skills that match the post, projects or internships that show "
               "those skills, and a way to see your work. Everything else is optional.",
               "Here is the format that does that on one page, section by section.")
            + "<h2>The fresher resume format, top to bottom</h2>"
            + _ol("<b>Header:</b> name, phone with +91, email, city, LinkedIn. Add GitHub or a portfolio for tech and design roles.",
                  "<b>Summary (2–3 lines):</b> the role you want and your top skills.",
                  "<b>Skills:</b> grouped (languages, tools, frameworks) and matched to the job posts you apply to.",
                  "<b>Projects:</b> 2–3, each with what you built, the tools, and one result.",
                  "<b>Internships and experience:</b> if you have any, written like work.",
                  "<b>Education:</b> degree, college, year, CGPA or percentage.",
                  "<b>Certifications, hackathons, achievements:</b> only the ones that relate to the role.")
            + _p("Put Projects above Education if they are your strongest proof. Keep it to one page: our "
                 "<a href=\"/resume-length-checker\">free resume length checker</a> tells you if you're over.")
            + "<h2>Summary: replace the career objective</h2>"
            + _p("\"Seeking a challenging position in a reputed organisation\" tells a recruiter nothing. A summary that "
                 "names the role and skills does.")
            + _ba(("Seeking a challenging position where I can utilise my skills and grow with the organisation.",
                   "Final-year B.Tech (CSE) student applying for Java developer roles. Spring Boot, MySQL and REST APIs; built 3 full-stack projects."))
            + "<h2>Projects: write them like work experience</h2>"
            + _p("For a fresher, projects are the experience section. Each one needs an action, the tools and a result. "
                 "The examples below are illustrations: use your own facts and numbers you can explain.")
            + _ba(("Made a college project on face recognition.",
                   "Built a face-recognition attendance system in Python and OpenCV, tested on a class of 60 students."),
                  ("Did an e-commerce website.",
                   "Built a MERN e-commerce site with cart, login and test payments; deployed with a live link."),
                  ("Internship at XYZ Pvt Ltd.",
                   "Automated a weekly Excel report with Python in a 2-month internship, saving the team about 3 hours a week."))
            + _p("Check each point with the <a href=\"/resume-bullet-checker\">free bullet point checker</a>: it flags weak "
                 "first words, missing results and numbers that look made up.")
            + "<h2>Skills: match the job posts, not the syllabus</h2>"
            + _p("List the skills you have used, in the spelling job posts use (\"Node.js\", \"Power BI\"). To see which skills "
                 "employers in India ask for most in your role, open the <a href=\"/resume-keywords\">resume keywords by role</a> "
                 "pages, built from recent job posts.")
            + "<h2>What to leave out</h2>"
            + _ul("Photo, date of birth, father's name, marital status and religion.",
                  "A declaration paragraph (\"I hereby declare…\").",
                  "Hobbies, unless they show something relevant (a tech blog, a sports captaincy).",
                  "Every subject you studied, and Class 10 marks unless they are strong or asked for.",
                  "Skill rating bars and icons: software reads words, not bars.")
            + "<h2>No internship? What to show instead</h2>"
            + _ul("A project built end to end, with a GitHub repo or live link.",
                  "Freelance or volunteer work for a small business, NGO or college club.",
                  "Open-source contributions, even small ones.",
                  "Hackathons, coding contests or case competitions, with your result.",
                  "A certification that matches the role, plus a project that uses it.")
            + "<h2>Check your fresher resume</h2>"
            + _p("The <a href=\"/fresher-resume-checker\">free fresher resume checker</a> compares your resume with recent "
                 "entry-level job posts for your role and looks for the signals recruiters expect from a fresher: projects, "
                 "internships, a portfolio link, hackathons or certifications, and results in your projects. Then run the "
                 "<a href=\"/ats-resume-checker\">ATS checker</a> once to make sure software can read the file.")
        ),
        "faqs": [
            {"q": "What is the best resume format for freshers in India?",
             "a": "A one-page, one-column format: header, 2–3 line summary, skills, projects, internships, education, then certifications and achievements."},
            {"q": "Should a fresher resume be one page?",
             "a": "Yes. One page holds everything a recruiter needs from a fresher, and it is easier to skim."},
            {"q": "Should I put projects or education first?",
             "a": "Put whichever is stronger first. For most freshers applying to skill-based roles, projects show more than marks."},
            {"q": "Is a career objective needed on a fresher resume?",
             "a": "No. A short summary naming the role and your top skills does the same job better."},
        ],
    },
    {
        "slug": "naukri-profile-tips",
        "title": "Naukri Profile Tips: How to Show Up in Recruiter Searches",
        "category": "Career Guides",
        "tags": ["naukri", "profile", "recruiters"],
        "focus_keyword": "naukri profile tips",
        "seo_title": "Naukri Profile Tips: Get Found in Recruiter Searches (2026)",
        "meta_description": "How recruiters search Naukri and what to fix first: resume headline, key skills, profile summary and the details that decide who gets a call.",
        "excerpt": "How recruiters search Naukri, and the headline, key skills and summary fixes that get your profile opened.",
        "content_html": (
            _p("Most recruiters don't scroll Naukri looking for you. They type a job title and a few skills into the resume "
               "search, filter by city, experience, notice period and salary, and open the profiles whose snippet fits. "
               "If your profile doesn't match the words they typed, it never appears.",
               "So the fixes that matter most are the ones search reads: your resume headline, key skills and profile summary.")
            + "<h2>1. Resume headline: the line that decides the click</h2>"
            + _p("In search results, recruiters see your headline next to your current role, experience, city and when the "
                 "profile was last updated. Lead with the exact role you want, then 2–4 key skills.")
            + _ba(("Looking for a job in IT sector", "Java Developer | Spring Boot, Microservices, MySQL | 3 years in fintech"),
                  ("B.Com graduate seeking opportunity", "Accounts Executive | Tally, GST filing, reconciliations | 2 years"),
                  ("Fresher", "Fresher Data Analyst | SQL, Excel, Power BI | 3 dashboard projects"))
            + _p("Keep it to one clear line. \"Looking for a job\" wastes the space recruiters skim first.")
            + "<h2>2. Key skills: the words search matches</h2>"
            + _ul("Add at least 8 key skills you have really used.",
                  "Put the ones job posts for your role ask for most first.",
                  "Use the spelling recruiters type: \"Power BI\", \"Node.js\", \"GST\".",
                  "Remove skills you can't talk about: recruiters often call and ask about the first few.")
            + _p("Not sure which skills are in demand? The <a href=\"/resume-keywords\">resume keywords by role</a> pages show "
                 "what recent job posts in India ask for, role by role.")
            + "<h2>3. Profile summary: what makes them call</h2>"
            + _p("Once a recruiter opens your profile, the summary decides the call. Open with your role, years of experience "
                 "and main skills, then add 2–3 results with numbers. About 250 to 1,000 characters is enough.")
            + _ba(("Hardworking and passionate professional with good communication skills.",
                   "Java developer with 3 years in fintech. Built payment APIs in Spring Boot; cut a slow report from 40 to 8 seconds."))
            + "<h2>4. The details recruiters filter on</h2>"
            + _ul("<b>Current designation and company:</b> exactly as on your resume.",
                  "<b>Preferred locations:</b> every city you would really move to.",
                  "<b>Notice period and CTC:</b> filled in honestly; recruiters filter by both.",
                  "<b>Resume file:</b> a text PDF, not a scan, so its words can be searched.")
            + "<h2>5. Keep it current</h2>"
            + _p("Recruiters see when a profile was last updated, and recently updated profiles look active. Update it when "
                 "something real changes: a new skill, project, certification or result.")
            + "<h2>Check your Naukri profile in a minute</h2>"
            + _p("Paste your headline, profile summary and key skills into the <a href=\"/naukri-profile-checker\">free Naukri "
                 "profile checker</a>. You get a score out of 100, what to fix first and, if you pick a role, which in-demand "
                 "skills your profile never mentions. It never logs in to Naukri. For LinkedIn, use the "
                 "<a href=\"/linkedin-profile-checker\">LinkedIn profile checker</a>.")
        ),
        "faqs": [
            {"q": "How do I get more recruiter calls on Naukri?",
             "a": "Make your headline and key skills match what recruiters search for your role, open your summary with your role and results, fill in notice period, CTC and locations honestly, and keep the profile updated."},
            {"q": "What should I write in my Naukri resume headline?",
             "a": "Your role, 2–4 key skills and one result or focus area, in one line."},
            {"q": "How many key skills should I add on Naukri?",
             "a": "At least 8 that you have really used, the most-asked ones first."},
        ],
    },
    {
        "slug": "resume-bullet-points-examples",
        "title": "Resume Bullet Points: 20 Before-and-After Examples by Role",
        "category": "Resume Tips",
        "tags": ["resume bullets", "examples", "action verbs"],
        "focus_keyword": "resume bullet points examples",
        "seo_title": "Resume Bullet Points: 20 Before & After Examples (By Role)",
        "meta_description": "Weak resume bullets rewritten for developers, analysts, sales, support, HR, marketing and freshers, with the formula behind them and a free bullet checker.",
        "excerpt": "Weak resume bullets rewritten for common roles, the formula behind them, and a free way to score your own.",
        "content_html": (
            _p("A resume bullet should answer three questions in one line: what did you do, how, and what changed. The "
               "formula is simple: <b>action verb + what you did + how or with what + the result</b>.",
               "The examples below are illustrations of the pattern. Use your own work and numbers you can explain in an interview.")
            + "<h2>Software developers</h2>"
            + _ba(("Worked on the backend.", "Built REST APIs in Node.js and MongoDB used by the mobile app's checkout."),
                  ("Fixed bugs in the website.", "Fixed 30+ production bugs in the React front end, cutting support tickets about the cart."),
                  ("Helped with performance.", "Cut page load time from 4.1s to 1.6s with image optimisation and code splitting."))
            + "<h2>Data analysts</h2>"
            + _ba(("Made reports for the team.", "Built a weekly Power BI sales dashboard used by 6 regional managers."),
                  ("Did data cleaning.", "Cleaned and joined data from 5 sources in SQL, so the monthly report closed 3 days sooner."),
                  ("Analysed customer data.", "Found the 3 product categories behind most returns, which led to new size guides."))
            + "<h2>Sales and business development</h2>"
            + _ba(("Responsible for sales in the region.", "Closed ₹18 lakh of new business in FY 2024-25 across 22 accounts."),
                  ("Handled clients.", "Managed 40 SMB clients and renewed 35 of them in the year."),
                  ("Generated leads.", "Booked 60 demos a month through LinkedIn and cold email outreach."))
            + "<h2>Customer support</h2>"
            + _ba(("Handled customer queries.", "Resolved 60+ customer tickets a day with a 92% satisfaction score."),
                  ("Worked on escalations.", "Wrote 12 help articles that cut repeat questions about refunds."))
            + "<h2>HR and recruitment</h2>"
            + _ba(("Helped in recruitment.", "Hired 25 engineers in 6 months, cutting time-to-hire from 45 to 30 days."),
                  ("Did onboarding.", "Rebuilt the onboarding checklist so new joiners got laptops and access on day one."))
            + "<h2>Marketing</h2>"
            + _ba(("Managed social media.", "Grew Instagram followers from 2,000 to 15,000 in 8 months with weekly reels."),
                  ("Did SEO.", "Rewrote 40 product pages for search, doubling organic sign-ups in a quarter."))
            + "<h2>Freshers</h2>"
            + _ba(("Did a project on machine learning.", "Trained a churn-prediction model in Python (scikit-learn) with 86% accuracy on a public dataset."),
                  ("Was part of the college fest team.", "Led a 12-person sponsorship team that raised ₹2.5 lakh for the college fest."),
                  ("Internship at a startup.", "Built 4 landing pages in React during a 3-month internship; one became the main sign-up page."))
            + "<h2>Three mistakes that weaken a bullet</h2>"
            + _ul("<b>Starting with a duty:</b> \"Responsible for\", \"Worked on\", \"Helped\". Start with what you did.",
                  "<b>No result:</b> if nothing changed, the bullet is a job description.",
                  "<b>Numbers that look made up:</b> \"increased revenue by 300% with 100% success\" invites doubt. Give the "
                  "starting point (\"from 2,000 to 15,000\") or an exact figure.")
            + "<h2>Score your own bullets</h2>"
            + _p("Paste your bullets into the <a href=\"/resume-bullet-checker\">free resume bullet point checker</a>. Each one "
                 "gets a score out of 100 with fixes for the first word, the result, the length, passive voice, buzzwords and "
                 "numbers a recruiter may not believe. Then check the whole resume with the "
                 "<a href=\"/ats-resume-checker\">ATS resume checker</a>.")
        ),
        "faqs": [
            {"q": "How do you write a good resume bullet point?",
             "a": "Start with an action verb, say what you did and how, and end with the result, ideally with a number you can explain."},
            {"q": "How many bullet points per job?",
             "a": "Three to five for recent or relevant jobs, one or two for older ones, strongest first."},
            {"q": "What if I don't have numbers?",
             "a": "Show scale (who used it), time saved, or quality (zero errors, adopted as the team standard). Never invent a figure."},
        ],
    },
    {
        "slug": "linkedin-headline-examples",
        "title": "LinkedIn Headline Examples for India: 15 That Get Found by Recruiters",
        "category": "Career Guides",
        "tags": ["linkedin", "headline", "profile"],
        "focus_keyword": "linkedin headline examples",
        "seo_title": "LinkedIn Headline Examples (India): 15 That Recruiters Find",
        "meta_description": "LinkedIn headline examples for developers, analysts, sales, HR, marketing and freshers in India, the formula behind them, and a free profile check.",
        "excerpt": "LinkedIn headline examples by role, the formula recruiters respond to, and a free LinkedIn profile check.",
        "content_html": (
            _p("Your LinkedIn headline does two jobs. It's one of the fields recruiter search matches against, and it's what "
               "people see next to your name in search results, comments and messages. A headline like \"Looking for "
               "opportunities\" fails both.",
               "The formula that works: <b>role | 2–4 key skills | one result or focus area</b>. LinkedIn allows up to 220 "
               "characters, but the start matters most because it's what shows in short views.")
            + "<h2>Developers and engineers</h2>"
            + _ul("Java Developer | Spring Boot, Microservices, AWS | Payments and fintech",
                  "Frontend Developer | React, TypeScript, Next.js | Fast, accessible web apps",
                  "DevOps Engineer | Kubernetes, Terraform, AWS | Cut cloud costs and deploy times",
                  "QA Automation Engineer | Selenium, Java, API testing | E-commerce releases")
            + "<h2>Data and analytics</h2>"
            + _ul("Data Analyst | SQL, Power BI, Python | Retail and sales analytics",
                  "Data Scientist | Python, ML, NLP | Churn and demand forecasting")
            + "<h2>Sales, marketing and HR</h2>"
            + _ul("Inside Sales | SaaS, B2B, Outbound | Building pipeline for SMB accounts",
                  "Digital Marketing Executive | SEO, Google Ads, Meta Ads | Lead generation for D2C brands",
                  "Talent Acquisition | Tech hiring, Sourcing, Naukri & LinkedIn Recruiter",
                  "Accounts Executive | Tally, GST, Reconciliations | Manufacturing and retail")
            + "<h2>Freshers and students</h2>"
            + _ul("Fresher Java Developer | Spring Boot, MySQL, REST APIs | 3 projects on GitHub",
                  "Aspiring Data Analyst | SQL, Excel, Power BI | Final-year B.Com",
                  "Computer Science Student | Python, Machine Learning | Open to 2026 internships",
                  "UI/UX Design Fresher | Figma, User research | Case studies in portfolio",
                  "MBA Marketing Fresher | Brand strategy, Digital campaigns | Summer intern at a D2C brand")
            + _p("These are patterns, not claims: use your own role, skills and results.")
            + "<h2>Headline mistakes to avoid</h2>"
            + _ul("Writing only \"Student at XYZ College\" or \"Open to work\": use LinkedIn's Open to Work setting instead.",
                  "Buzzwords like \"passionate\", \"hardworking\" or \"go-getter\".",
                  "A job title nobody searches for (\"Code Ninja\", \"Tech Enthusiast\").",
                  "Skills you can't back up in your About section or experience.")
            + "<h2>Then fix the About section</h2>"
            + _p("Only the first 2–3 lines of your About show before \"see more\". Open with your role and main skills, add "
                 "2–3 results with numbers, name at least 4 tools you use, and end with how to reach you.")
            + "<h2>Check your LinkedIn profile free</h2>"
            + _p("Paste your headline, About and skills into the <a href=\"/linkedin-profile-checker\">free LinkedIn profile "
                 "checker</a>. You get a score out of 100, what to fix first and, if you pick a role, the in-demand skills your "
                 "profile never mentions. It never logs in to LinkedIn. On Naukri? Use the "
                 "<a href=\"/naukri-profile-checker\">Naukri profile checker</a>.")
        ),
        "faqs": [
            {"q": "What is a good LinkedIn headline?",
             "a": "Your role, 2–4 key skills and one result or focus area, for example \"Data Analyst | SQL, Power BI, Python | Retail analytics\"."},
            {"q": "How long can a LinkedIn headline be?",
             "a": "Up to 220 characters. Put the role first, because short views show only the start."},
            {"q": "Should I write Open to Work in my headline?",
             "a": "No. Turn on LinkedIn's Open to Work setting and keep the headline for your role and skills."},
        ],
    },
]


def seed(conn) -> int:
    """Once per database: add the posts above as drafts. Returns how many were added."""
    if db.get_setting(conn, SETTING):
        return 0
    from . import cms_blog  # late import: cms_blog imports cms_seo, which calls this

    added = 0
    for p in POSTS:
        if conn.execute("SELECT 1 FROM cms_posts WHERE slug = ?", (p["slug"],)).fetchone():
            continue
        try:
            cms_blog.create_post(conn, {**p, "status": "draft", "post_type": "blog"})
            added += 1
        except ValueError as e:  # a bad post must never break the site
            log.warning("blog draft %s not seeded: %s", p["slug"], e)
    db.set_setting(conn, SETTING, True)
    return added
