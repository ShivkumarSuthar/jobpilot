"""Idempotent seeder for the 7 core SEO & AI-search job-seeker guides (Checklist IDs 83-89).

Run manually:  python -m agent.cms_guides_seed
Or trigger from Admin -> Blog via POST /api/admin/blog/seed-guides.
"""
from __future__ import annotations

from typing import Any

from . import cms_blog, db

STARTER_GUIDES: list[dict[str, Any]] = [
    {
        "slug": "how-to-match-your-resume-with-a-job-description",
        "post_type": "blog",
        "category": "Resume Tips",
        "tags": ["resume matching", "ATS", "job description", "India jobs"],
        "title": "How to Match Your Resume With a Job Description (Without Keyword Stuffing)",
        "excerpt": "A practical step-by-step method to compare your resume against any job description, spot real skill gaps, and decide whether a role is worth applying to.",
        "seo_title": "How to Match Your Resume With a Job Description | ApplyAlter",
        "meta_description": "Learn how to compare your resume with a job description, separate must-have skills from nice-to-haves, and avoid applying blindly.",
        "focus_keyword": "match resume with job description",
        "schema_type": "BlogPosting",
        "status": "published",
        "featured": True,
        "faqs": [
            {"q": "What is a good resume-to-job match score?", "a": "Aim for roles where you meet most core technical and experience requirements rather than chasing 100%. If more than half of the mandatory stack is missing, tailor only if you genuinely have transferable experience."},
            {"q": "Should I copy-paste the whole job description in white text?", "a": "No. Modern ATS parsers strip hidden formatting and recruiters flag keyword stuffing immediately."},
        ],
        "content_html": (
            "<p>Sending the exact same PDF to 50 openings wastes time and lowers your shortlist rate. Matching your resume to a job description first takes two minutes and tells you both <strong>whether to apply</strong> and <strong>what to highlight</strong>.</p>"
            "<h2>1. Split the job description into three buckets</h2>"
            "<p>Before editing anything, read the posting once and divide its lines into:</p>"
            "<ul><li><strong>Must-have skills &amp; experience:</strong> core languages, frameworks, tools, or years of experience listed near the top.</li>"
            "<li><strong>Domain &amp; workflow context:</strong> e.g. payment APIs, B2B SaaS, high-traffic dashboards, or CI/CD ownership.</li>"
            "<li><strong>Nice-to-haves:</strong> bonus items usually marked &ldquo;good to have&rdquo; or &ldquo;preferred.&rdquo;</li></ul>"
            "<h2>2. Check seniority and scam signals before you spend effort</h2>"
            "<p>Verify the required years of experience and watch for red flags—registration fees, WhatsApp-only hiring contacts, or stale reposts open for months. You can check these automatically using <a href=\"/ai-resume-job-matching\">AI-powered resume &amp; job matching</a> or benchmark your baseline on the <a href=\"/resume-score\">free Resume Score tool</a>.</p>"
            "<h2>3. Map your real bullets to the top requirements</h2>"
            "<p>For each must-have requirement you actually have, confirm it appears clearly in your summary, skills section, and top 1–2 roles using the same terminology the job post uses (for example, spelling out &ldquo;PostgreSQL&rdquo; if your resume only wrote &ldquo;SQL&rdquo; and you used Postgres).</p>"
        ),
    },
    {
        "slug": "how-to-tailor-your-resume-for-every-job",
        "post_type": "blog",
        "category": "Resume Tips",
        "tags": ["resume tailoring", "ATS resume", "job applications"],
        "title": "How to Tailor Your Resume for Every Job in 5 Minutes (Using Only Real Experience)",
        "excerpt": "How to reorder skills, sharpen your summary, and adapt project bullets for each role without inventing fake experience.",
        "seo_title": "How to Tailor Your Resume for Each Job Honestly | ApplyAlter",
        "meta_description": "Step-by-step workflow to tailor your resume for each job application in 5 minutes without fabricating skills or companies.",
        "focus_keyword": "tailor resume for each job",
        "schema_type": "BlogPosting",
        "status": "published",
        "faqs": [
            {"q": "Do I need to rewrite my entire resume for every application?", "a": "No. Keep your master resume intact and adjust the 2-line summary, skill ordering, and the 3–4 most relevant bullets per role."},
            {"q": "Can AI tailoring invent fake experience?", "a": "It should never. With ApplyAlter's honest tailoring, every rewritten bullet is grounded in your uploaded resume and unverified keywords are listed separately."},
        ],
        "content_html": (
            "<p>Tailoring a resume does not mean inventing skills you have never used. It means putting the most relevant parts of your real work right where a recruiter sees them in the first 10 seconds.</p>"
            "<h2>1. Keep one clean master resume</h2>"
            "<p>Maintain one complete master resume (or build one in the <a href=\"/resume-builder\">free ATS Resume Builder</a>) containing every project, metric, and stack you have worked on. Tailor copies from this master rather than overwriting past versions.</p>"
            "<h2>2. Adapt these three areas per job</h2>"
            "<ul><li><strong>Headline &amp; 2-line summary:</strong> match the role title and highlight your strongest matching domain.</li>"
            "<li><strong>Skills grouping:</strong> move the job's required stack to the front of each skill line.</li>"
            "<li><strong>Top experience &amp; project bullets:</strong> reorder bullets so the work closest to the role appears first, keeping measurable outcomes intact.</li></ul>"
            "<h2>3. Export a clean single-column A4 PDF</h2>"
            "<p>Avoid multi-column graphics that scramble ATS text extraction. You can generate an editable, fact-grounded version for any posting with <a href=\"/ai-resume-tailoring\">AI-powered resume tailoring</a> and attach the PDF directly via the <a href=\"/chrome-extension\">Chrome extension</a>.</p>"
        ),
    },
    {
        "slug": "how-to-track-job-applications-and-follow-up",
        "post_type": "blog",
        "category": "Career Guides",
        "tags": ["job tracker", "follow up email", "job search organization"],
        "title": "How to Track Multiple Job Applications and Follow Up Without Being Pushy",
        "excerpt": "A simple pipeline system to record every application, save the exact resume version you sent, and send polite follow-ups after 7 days.",
        "seo_title": "How to Track Job Applications & Follow Up | ApplyAlter",
        "meta_description": "Organize Saved, Applied, Interview, and Offer stages, remember which resume version you sent, and follow up cleanly after a week.",
        "focus_keyword": "track job applications",
        "schema_type": "BlogPosting",
        "status": "published",
        "faqs": [
            {"q": "When should I follow up after applying?", "a": "Wait 5 to 7 days after submitting, send one polite check-in referencing the role and one relevant achievement, and at most one final nudge a week later."},
        ],
        "content_html": (
            "<p>When you apply across LinkedIn, Naukri, company career portals, and referrals, it is easy to forget where you applied or which resume version you uploaded when a recruiter calls three weeks later.</p>"
            "<h2>1. Use five clear pipeline stages</h2>"
            "<ul><li><strong>Saved:</strong> roles worth applying to once you tailor your resume.</li>"
            "<li><strong>Applied:</strong> submitted applications with date and exact resume PDF attached.</li>"
            "<li><strong>Replied / Screening:</strong> active recruiter conversations.</li>"
            "<li><strong>Interview:</strong> technical or HR rounds scheduled.</li>"
            "<li><strong>Offer / Closed:</strong> final outcomes for tracking what worked.</li></ul>"
            "<h2>2. Follow up once—then move on</h2>"
            "<p>A concise follow-up after 7 days shows genuine interest without spamming. Keep it to 3–4 sentences mentioning the job title, submission date, and a direct link to your work. You can manage every stage and 7-day reminder for free in the <a href=\"/job-application-tracker\">ApplyAlter application tracker</a>.</p>"
            "<h2>3. Review your reply-rate funnel weekly</h2>"
            "<p>Notice which sources (direct company career pages vs. job boards) and habits (tailoring vs. generic resume, applying within 48 hours of posting) actually earn replies.</p>"
        ),
    },
    {
        "slug": "ai-tools-for-job-seekers-what-actually-helps",
        "post_type": "blog",
        "category": "Career Guides",
        "tags": ["AI job search", "job seeker tools", "auto apply risks"],
        "title": "AI Tools for Job Seekers: What Actually Helps vs. What Gets You Ignored",
        "excerpt": "An honest breakdown of where AI saves hours in a job search—and why blind auto-apply bots hurt candidates.",
        "seo_title": "AI Tools for Job Seekers: What Actually Helps | ApplyAlter",
        "meta_description": "A realistic guide to using AI for job matching, resume tailoring, form autofill, and interview prep without falling into auto-apply spam.",
        "focus_keyword": "AI tools for job seekers",
        "schema_type": "BlogPosting",
        "status": "published",
        "faqs": [
            {"q": "Are auto-apply bots safe to use on LinkedIn or company portals?", "a": "Mass auto-apply bots often send mismatched resumes, answer screening questions poorly, and risk account restrictions. Human-in-the-loop autofill where you review and click Submit is far safer."},
        ],
        "content_html": (
            "<p>AI can save hours of repetitive job-search busywork—or it can flood recruiters with generic spam that gets filtered out immediately. Knowing the difference keeps your applications credible.</p>"
            "<h2>Where AI genuinely helps</h2>"
            "<ul><li><strong>Filtering &amp; ranking daily openings:</strong> comparing dozens of postings against your skills so you read the best matches first.</li>"
            "<li><strong>Spotting missing keywords &amp; red flags:</strong> highlighting gaps and scam/ghost-job warnings before you apply.</li>"
            "<li><strong>Tailoring wording honestly:</strong> reorganizing your existing projects around each role's language.</li>"
            "<li><strong>Filling repetitive ATS forms:</strong> populating contact details, links, and previously answered questions while leaving final review and Submit to you.</li></ul>"
            "<h2>Where you should stay firmly in control</h2>"
            "<p>Never let a tool fabricate skills, auto-submit applications unseen, or mass-DM recruiters with identical copy. Tools like <a href=\"/features\">ApplyAlter</a> and its <a href=\"/chrome-extension\">Chrome extension</a> stop right before Submit so every application remains yours.</p>"
        ),
    },
    {
        "slug": "how-to-find-jobs-matching-your-skills",
        "post_type": "blog",
        "category": "Career Guides",
        "tags": ["find matching jobs", "company career pages", "India tech jobs"],
        "title": "How to Find Jobs Matching Your Skills Beyond Scrolling One Portal",
        "excerpt": "Why relying on a single job board misses direct company openings, and how to combine career pages, aggregators, and job-alert emails.",
        "seo_title": "How to Find Jobs Matching Your Skills in India | ApplyAlter",
        "meta_description": "Combine direct ATS company career boards, remote job feeds, and alert emails to surface skill-matched openings early.",
        "focus_keyword": "find jobs matching skills",
        "schema_type": "BlogPosting",
        "status": "published",
        "faqs": [
            {"q": "Why do direct company career pages matter?", "a": "Many product startups and MNCs publish roles on Greenhouse, Lever, Ashby, or Workday days before aggregators pick them up, giving early applicants less competition."},
        ],
        "content_html": (
            "<p>Most candidates open the same two job portals at noon and apply to posts that already have 500 applicants. Combining direct career boards with structured skill matching puts you in front of openings earlier.</p>"
            "<h2>1. Track direct ATS boards alongside job portals</h2>"
            "<p>Fast-growing tech and SaaS companies host their openings directly on Greenhouse, Lever, Ashby, Recruitee, and Workday. Checking those alongside Google Jobs, Adzuna, and remote boards (Remotive, Himalayas, We Work Remotely) uncovers fresh postings with fewer applicants.</p>"
            "<h2>2. Apply within the first 48 hours</h2>"
            "<p>Hiring teams often shortlist from the first strong batch of candidates. Prioritize jobs posted in the last 1–2 days that match your core tech stack and experience range.</p>"
            "<h2>3. Bring portal finds into one shortlist</h2>"
            "<p>When you spot a role on LinkedIn, Naukri, or Indeed, save it with the <a href=\"/chrome-extension\">ApplyAlter Chrome extension</a> or forward job-alert emails so every opening gets ranked in one place. See the full workflow on <a href=\"/ai-resume-job-matching\">AI-powered resume &amp; job matching</a>.</p>"
        ),
    },
    {
        "slug": "how-to-prepare-for-interviews-using-ai",
        "post_type": "blog",
        "category": "Interview Prep",
        "tags": ["interview preparation", "STAR method", "AI interview prep"],
        "title": "How to Prepare for Job Interviews Using the Job Description and STAR Method",
        "excerpt": "Turn any job description and your tailored resume into targeted technical, behavioral, and STAR-method practice questions.",
        "seo_title": "Practical Interview Preparation Guide Using AI | ApplyAlter",
        "meta_description": "Use the job description and your real resume projects to prepare crisp STAR stories, system trade-offs, and questions for the interviewer.",
        "focus_keyword": "AI interview preparation",
        "schema_type": "BlogPosting",
        "status": "published",
        "faqs": [
            {"q": "What is the STAR method?", "a": "STAR stands for Situation, Task, Action, and Result—a concise 60–90 second structure for answering behavioral and project deep-dive questions clearly."},
        ],
        "content_html": (
            "<p>Good interview prep starts from two documents you already have: the job description you applied with and the exact tailored resume you sent.</p>"
            "<h2>1. Map each resume project to 3 STAR stories</h2>"
            "<p>Pick two projects from your resume and prepare one story each for: a difficult technical bug or bottleneck, a cross-team disagreement or trade-off, and a measurable outcome you owned end to end.</p>"
            "<h2>2. Drill the gap areas listed in the JD</h2>"
            "<p>Review the <a href=\"/ai-resume-job-matching\">skill gaps</a> you spotted while matching your resume. Prepare concise explanations of adjacent tools you have used and how you ramp up quickly on unfamiliar stacks.</p>"
            "<h2>3. Practice out loud and prepare 3 smart questions</h2>"
            "<p>Keep your answers under two minutes and bring specific questions for the interviewer about team roadmap, onboarding expectations, and engineering/product metrics. Organize every interview stage cleanly inside the <a href=\"/job-application-tracker\">application tracker</a>.</p>"
        ),
    },
    {
        "slug": "how-to-find-missing-resume-keywords-and-skills",
        "post_type": "blog",
        "category": "Resume Tips",
        "tags": ["resume keywords", "missing skills", "ATS score"],
        "title": "How to Identify Missing Resume Keywords and Skills Before Applying",
        "excerpt": "Spot the exact tools, domain terms, and skill phrasing recruiters and ATS searches look for—and know which ones to add vs. skip.",
        "seo_title": "How to Find Missing Resume Keywords & Skills | ApplyAlter",
        "meta_description": "Identify missing resume keywords across real job descriptions, fix naming mismatches honestly, and check your market score free.",
        "focus_keyword": "missing resume keywords",
        "schema_type": "BlogPosting",
        "status": "published",
        "faqs": [
            {"q": "What if I see a keyword I have never worked with?", "a": "Leave it off your resume. Instead, treat repeated missing skills across 10+ job posts as a real learning roadmap for your next side project."},
        ],
        "content_html": (
            "<p>Many qualified candidates get skipped simply because their resume says &ldquo;frontend&rdquo; while a recruiter searches for &ldquo;React, TypeScript, Next.js,&rdquo; or because key production skills sit buried in one bullet at the bottom.</p>"
            "<h2>1. Compare against 10–15 real job posts, not just one</h2>"
            "<p>Looking at a single job post can mislead you with one company's niche wishlist. Instead, compare your resume against recent openings for your target role and years of experience using the <a href=\"/resume-score\">free Resume Score tool</a>.</p>"
            "<h2>2. Fix wording mismatches vs. real skill gaps</h2>"
            "<ul><li><strong>Wording mismatch (fix immediately):</strong> you already used AWS S3 or PostgreSQL, but only wrote &ldquo;cloud storage&rdquo; or &ldquo;databases.&rdquo; Name the exact technology you actually used.</li>"
            "<li><strong>Real gap (do not fake):</strong> skills like Docker, Redis, or Kubernetes appear in 70% of target roles and you haven't used them yet—note them to learn next, don't claim them prematurely.</li></ul>"
            "<h2>3. Run an automated structure check</h2>"
            "<p>Before exporting, verify clean section headings, quantified bullets, and active verbs in the <a href=\"/resume-builder\">ATS Resume Builder</a> or <a href=\"/guides\">ApplyAlter job-search guides</a>.</p>"
        ),
    },
]


def seed_default_guides(conn) -> dict[str, Any]:
    """Insert any missing starter guides as published blog posts (idempotent)."""
    created = 0
    skipped = 0
    slugs: list[str] = []
    for guide in STARTER_GUIDES:
        exists = conn.execute("SELECT 1 FROM cms_posts WHERE slug = ?", (guide["slug"],)).fetchone()
        if exists:
            skipped += 1
            continue
        cms_blog.create_post(conn, guide)
        created += 1
        slugs.append(guide["slug"])
    return {"created": created, "skipped": skipped, "slugs": slugs}


if __name__ == "__main__":
    conn = db.connect()
    try:
        res = seed_default_guides(conn)
        print(f"Seeded starter guides: created={res['created']}, skipped={res['skipped']}")
    finally:
        conn.close()
