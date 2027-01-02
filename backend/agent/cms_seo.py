"""CMS Pages, Header Navigation, Redirects, Sitemap/Robots, and SEO Audit Engine."""
from __future__ import annotations

import json
import os
import re
import threading
import time
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urlparse

from . import db, htmlsafe, platform_settings

RESERVED_PREFIXES = (
    "/api",
    "/admin",
    "/dashboard",
    "/jobs",
    "/tracker",
    "/settings",
    "/account",
    "/score",
    "/portals",
    "/share",
    "/guide",
    "/print",
    "/extension",
    "/blog",
    "/authors",
    "/og-image",
    "/sitemap",
    "/robots.txt",
    "/manifest.webmanifest",
    "/icon.svg",
    "/icon-96.png",
    "/icon-192.png",
    "/icon-512.png",
    "/apple-icon",
    "/opengraph-image",
    "/llms.txt",
    "/indexnow-key.txt",
    "/welcome",
    "/_next",
)

# Search results cut descriptions at about 155 characters; the old home text (176) lost its ending.
# Landing copy (user, 2026-12-20): lead with the phrase people search for, in our wording ("AI-powered", never
# plain "AI"), then everything the product does. The slogan stays on the page as the big H1 line.
# (user, 2026-12-20, later the same day) We are an AI-powered *job assistant*, not a "job search assistant": the
# product helps with the whole application (resume, forms, recruiters, tracking), not only searching.
HOME_DESCRIPTION = ("AI-powered job assistant for India: daily matching jobs, honest tailored resumes, "
                    "recruiter contacts, form autofill and a tracker. Start free.")
HOME_TITLE = "AI-Powered Job Assistant for India | ApplyAlter"
HOME_FOCUS = "AI job assistant India"
# The "job search assistant" defaults these replace; stored copies still equal to them move to the new text.
_PREV3_HOME_DESCRIPTION = ("AI-powered job search assistant for India: daily matching jobs, honest tailored resumes, "
                           "recruiter contacts, form autofill and a tracker. Start free.")
_PREV3_HOME_TITLE = "AI-Powered Job Search Assistant for India | ApplyAlter"
_PREV3_HOME_FOCUS = "AI job search assistant India"
EXT_TITLE = "AI-Powered Resume Tailor & Job Application Autofill Chrome Extension | ApplyAlter"
EXT_DESCRIPTION = ("Chrome extension for India: check job fit, tailor your resume honestly, write cover letters, find "
                   "recruiters and autofill job applications on LinkedIn.")
EXT_FOCUS = "job application autofill chrome extension"
# The defaults these replace (2026-12-20); stored copies still equal to them move to the new text.
_PREV2_HOME_DESCRIPTION = ("Applying but getting no interview calls? ApplyAlter finds fresh jobs in India that fit your "
                           "resume, tailors it honestly and fills forms. Start free.")
_PREV2_HOME_TITLE = "ApplyAlter: get more interview calls from job applications"
_PREV2_HOME_FOCUS = "no interview calls after applying"
_PREV2_EXT_TITLE = "ApplyAlter Chrome Extension · Job Saver & Form Autofill"
_PREV2_EXT_DESCRIPTION = ("Save jobs from LinkedIn, Naukri, Indeed, and career pages, check match scores, and fill multi-step "
                          "application forms from your Chrome side panel.")
_PREV2_EXT_FOCUS = "ApplyAlter Chrome extension"
HOME_EXCERPT = ("Fresh jobs in India matched to your resume every morning, an honest tailored resume for each one, "
                "forms filled in Chrome (you press Submit), the recruiter to contact, and follow-up reminders.")
# Earlier defaults: stored copies that still equal these are moved to the new text (admin edits are kept).
_PREV_HOME_DESCRIPTION = ("AI job search for India: jobs ranked against your resume every morning, honest tailored resumes, "
                          "verified recruiter emails and follow-up reminders.")
_PREV_HOME_TITLE = "ApplyAlter: AI job search, tailored resumes and recruiter outreach"
_PREV_HOME_EXCERPT = ("Fresh jobs every morning ranked against your resume, tailored resumes for each role, application "
                      "form autofill, recruiter & alumni outreach, and follow-up reminders.")
DEFAULT_TITLE = HOME_TITLE
DEFAULT_DESCRIPTION = HOME_DESCRIPTION
_PREV2_DEFAULT_DESCRIPTION = ("ApplyAlter helps job seekers in India get interview calls: jobs matched to your resume, an "
                              "honest tailored resume per job and forms filled in Chrome.")
DEFAULT_OG_IMAGE_ALT = "ApplyAlter: jobs matched to your resume, a tailored resume and the form filled"
_PREV_DEFAULT_DESCRIPTION = ("ApplyAlter finds fresh jobs in India, ranks them against your resume, tailors your resume "
                             "and cover letter to each role, and finds recruiters and alumni to contact.")
_PREV_DEFAULT_OG_IMAGE_ALT = "ApplyAlter AI job search and resume tailoring preview"
_OLD_HOME_DESCRIPTION = ("A job-hunting agent for India: fresh jobs every morning ranked against your resume, a tailored "
                         "resume for each role, form autofill, recruiter contacts, and follow-up reminders.")

PROTECTED_ROBOTS_DISALLOW = (
    "/api/",
    "/dashboard",
    "/admin",
    "/jobs$",    # the in-app job list only: a bare "/jobs" would also block the public /jobs-in pages
    "/jobs/",
    "/tracker",
    "/settings",
    "/account",
    "/portals",
    "/guide$",   # the in-app guide only: a bare "/guide" would also block the public /guides pages
    "/guide/",
    "/score$",   # the in-app score page only (not /resume-score)
    "/score/",
    "/share",
    "/print/",
    "/reset-password",
    "/verify-email",
    "/forgot-password",
    "/extension/",
)

ALLOWED_SCHEMA_TYPES = ("", "WebPage", "Article", "ContactPage", "FAQPage", "SoftwareApplication", "Product")

DEFAULT_SEO_GLOBAL: dict[str, Any] = {
    "brand_name": "ApplyAlter",
    "canonical_domain": "",
    "default_title": DEFAULT_TITLE,
    "default_description": DEFAULT_DESCRIPTION,
    "default_og_image": "/opengraph-image",
    "default_og_image_alt": DEFAULT_OG_IMAGE_ALT,
    "default_language": "en-IN",
    "default_index": True,
    "default_follow": True,
    "sitemap_enabled": True,
    "robots_custom_rules": "",
    "org_logo_url": "/icon-512.png",
    "org_social_urls": [
        "https://x.com/applyalter",
        "https://www.instagram.com/applyalter.jobs/",
        "https://www.linkedin.com/company/applyalter/",
        "https://www.producthunt.com/@applyalter",
    ],
    # Organization schema extras (blank = left out; nothing is invented).
    "org_alternate_names": [],
    "org_founding_date": "",
    "org_founder_name": "",
    "org_area_served": "IN",
    "org_languages": ["en", "hi"],
    # Blog authors (E-E-A-T): the first one is the default byline for posts without a named author.
    "authors": [],
    "google_verification": "",
    "bing_verification": "",
    "indexnow_key": "",
    "ga4_measurement_id": "",
    "ga4_property_id": "",
    "gtm_container_id": "",
    "clarity_project_id": "",
    "cookie_consent_required": True,
    "ga4_respect_consent": True,
}

BUILTIN_PAGES: list[dict[str, Any]] = [
    {
        "builtin_key": "home",
        "slug": "/",
        "title": "Don't get applied, get shortlisted",
        "excerpt": HOME_EXCERPT,
        "seo_title": HOME_TITLE,
        "meta_description": HOME_DESCRIPTION,
        "focus_keyword": HOME_FOCUS,
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "SoftwareApplication",
    },
    {
        "builtin_key": "builder",
        "slug": "/resume-builder",
        "title": "Free ATS resume builder",
        "excerpt": (
            "Build an ATS-friendly resume with 3 recruiter-approved templates and live A4 preview without logging in."
        ),
        "seo_title": "Free ATS Resume Builder · 3 Templates & Live A4 Preview | ApplyAlter",
        "meta_description": (
            "Build an ATS-friendly resume with 3 recruiter-approved templates and live A4 preview without logging in. "
            "Sign up free to download PDFs and unlock AI-powered review."
        ),
        "focus_keyword": "free ATS resume builder",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "score",
        "slug": "/resume-score",
        "title": "Free resume score",
        "excerpt": (
            "Compare your resume with real job posts for your role and experience: score out of 100, in-demand skills, "
            "and top fixes."
        ),
        "seo_title": "Free Resume Score & Market Skill Check | ApplyAlter",
        "meta_description": (
            "See how your resume compares with what real job posts ask for your role and experience: a score out of "
            "100, skills in demand, and what to fix first. Free."
        ),
        "focus_keyword": "free resume score",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "keyword-checker",
        "slug": "/resume-keyword-checker",
        "title": "Resume keyword checker",
        "excerpt": "Match your resume to a job description: match %, missing skills and the experience the post asks for.",
        "seo_title": "Free Resume Keyword Checker: Match Resume to Job Description | ApplyAlter",
        "meta_description": "Paste a job description and your resume to see your keyword match %, the skills you're missing and the experience the job wants. Free.",
        "focus_keyword": "resume keyword checker",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "fake-job-checker",
        "slug": "/fake-job-checker",
        "title": "Fake job checker",
        "excerpt": "Check a job post or recruiter message for common job-scam red flags in India.",
        "seo_title": "Fake Job Checker: Is This Job Offer a Scam? | ApplyAlter",
        "meta_description": "Paste a job post or WhatsApp offer to check it for job-scam red flags: registration fees, ID or OTP requests, no-interview offers and personal email IDs. Free.",
        "focus_keyword": "fake job checker",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "ats-checker",
        "slug": "/ats-resume-checker",
        "title": "ATS resume checker",
        "excerpt": "Can applicant tracking software read your resume? A score out of 100 and what to fix.",
        "seo_title": "Free ATS Resume Checker: Score Your Resume Out of 100 | ApplyAlter",
        "meta_description": "Check if ATS software can read your resume: contact details, sections, results with numbers, strong verbs and length. Score out of 100 and fixes. Free.",
        "focus_keyword": "ats resume checker",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "bullet-checker",
        "slug": "/resume-bullet-checker",
        "title": "Resume bullet point checker",
        "excerpt": "A score for every resume bullet, with fixes for weak verbs, missing results and numbers that look made up.",
        "seo_title": "Resume Bullet Point Checker: Score Every Bullet (Free)",
        "meta_description": "Free resume bullet point checker: a score for every bullet, with fixes for weak verbs, missing results, passive voice, buzzwords and numbers that look made up.",
        "focus_keyword": "resume bullet point checker",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "length-checker",
        "slug": "/resume-length-checker",
        "title": "Resume length checker",
        "excerpt": "Words, pages and words per section, checked against the right resume length for your experience.",
        "seo_title": "Resume Length Checker: 1 Page or 2? (Free, India)",
        "meta_description": "Free resume length checker: words, pages and words per section, checked against the right length for your experience. 1 page or 2? Find out in seconds.",
        "focus_keyword": "resume length checker",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "naukri-checker",
        "slug": "/naukri-profile-checker",
        "title": "Naukri profile checker",
        "excerpt": "Score your Naukri resume headline, profile summary and key skills, and see which skills recruiters search for.",
        "seo_title": "Naukri Profile Checker: Score Your Naukri Profile Free",
        "meta_description": "Free Naukri profile checker: paste your resume headline, profile summary and key skills to get a score out of 100, what to fix, and the skills recruiters search for.",
        "focus_keyword": "naukri profile checker",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "fresher-checker",
        "slug": "/fresher-resume-checker",
        "title": "Fresher resume checker",
        "excerpt": "A free resume score for freshers against real entry-level job posts in India, with the fresher signals recruiters look for.",
        "seo_title": "Fresher Resume Checker: Free Score for Freshers (India)",
        "meta_description": "Free resume checker for freshers in India: a score out of 100 against real entry-level job posts, the skills to show, and the fresher signals recruiters look for.",
        "focus_keyword": "fresher resume checker",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "profile-checker",
        "slug": "/linkedin-profile-checker",
        "title": "LinkedIn & Naukri profile checker",
        "excerpt": "Score your LinkedIn or Naukri headline, summary and skills, and see which skills posts for your role ask for.",
        "seo_title": "Free LinkedIn & Naukri Profile Checker: Score Your Profile | ApplyAlter",
        "meta_description": "Paste your LinkedIn or Naukri headline, About and skills to get a profile score, what to fix, and the skills recent job posts for your role ask for. Free.",
        "focus_keyword": "linkedin profile checker",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "contact",
        "slug": "/contact",
        "title": "Contact us",
        "excerpt": "Support, billing, refund, Chrome extension, and data privacy inquiries for ApplyAlter.",
        "seo_title": "Contact ApplyAlter Support & Business Details",
        "meta_description": (
            "Reach ApplyAlter for account support, payments, refunds, Chrome extension help, or privacy & data "
            "requests."
        ),
        "focus_keyword": "contact ApplyAlter",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "ContactPage",
    },
    {
        "builtin_key": "privacy",
        "slug": "/privacy",
        "title": "Privacy Policy",
        "excerpt": "What ApplyAlter and its Chrome extension store, process, and protect, plus your data rights.",
        "seo_title": "Privacy Policy | ApplyAlter",
        "meta_description": (
            "Learn what data ApplyAlter stores, how the Chrome extension handles job forms, how long data is kept, "
            "and how to export or delete your account."
        ),
        "focus_keyword": "ApplyAlter privacy policy",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "terms",
        "slug": "/terms",
        "title": "Terms of Use",
        "excerpt": "Rules for using the ApplyAlter website, AI tools, sparks, and Chrome extension.",
        "seo_title": "Terms of Use | ApplyAlter",
        "meta_description": (
            "Terms of Use governing your use of ApplyAlter job matching, tailored resumes, spark packs, and the "
            "Chrome extension."
        ),
        "focus_keyword": "ApplyAlter terms of use",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "refund-policy",
        "slug": "/refund-policy",
        "title": "Refunds, cancellation and delivery",
        "excerpt": "Spark packs are delivered instantly and are not refundable; failed payments are made right and failed AI calls return their sparks.",
        "seo_title": "Refunds & Cancellation Policy | ApplyAlter",
        "meta_description": (
            "ApplyAlter spark packs are delivered instantly and are final: no refunds. A payment taken without sparks, "
            "or charged twice, is refunded; failed AI requests return their sparks automatically."
        ),
        "focus_keyword": "ApplyAlter refund policy",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "login",
        "slug": "/login",
        "title": "Log in to ApplyAlter",
        "excerpt": "Log in to view your ranked daily job shortlist, tailored resumes, and application tracker.",
        "seo_title": "Log in | ApplyAlter",
        "meta_description": "Log in to your ApplyAlter account to check job matches, tailored resumes, and follow-ups.",
        "focus_keyword": "ApplyAlter login",
        "robots_index": 0,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "signup",
        "slug": "/signup",
        "title": "Create your ApplyAlter account",
        "excerpt": "Sign up free to get morning job matches ranked against your resume and welcome sparks.",
        "seo_title": "Sign up Free | ApplyAlter",
        "meta_description": (
            "Create a free ApplyAlter account to get fresh job matches ranked against your resume, tailored PDFs, "
            "and recruiter contacts."
        ),
        "focus_keyword": "ApplyAlter signup",
        "robots_index": 0,  # a form with no content of its own: crawlable (links), not a search result
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "blog",
        "slug": "/blog",
        "title": "Career Blog & Hiring News",
        "excerpt": "Practical ATS resume guides, interview prep playbooks, and latest Indian tech & fresher hiring updates.",
        "seo_title": "Career Blog & Latest Hiring News | ApplyAlter",
        "meta_description": (
            "Explore ATS resume writing guides, interview strategies, recruiter outreach tips, and latest hiring "
            "updates across India."
        ),
        "focus_keyword": "career blog India hiring news",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "features",
        "slug": "/features",
        "title": "Features",
        "excerpt": "Daily ranked job matches, honest resume tailoring, Chrome extension form autofill, recruiter finder, and application tracker.",
        "seo_title": "Features · AI-Powered Job Matching, Tailored Resumes & Form Autofill | ApplyAlter",
        "meta_description": (
            "Explore ApplyAlter features: daily job matches in India, honest resume tailoring, Chrome extension form "
            "autofill, recruiter search, and follow-up tracking."
        ),
        "focus_keyword": "AI job application assistant features",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "SoftwareApplication",
    },
    {
        "builtin_key": "pricing",
        "slug": "/pricing",
        "title": "Pricing",
        "excerpt": "Start free with welcome sparks and buy one-time UPI or card spark packs only when needed. No subscription.",
        "seo_title": "Pricing · Pay-As-You-Use Spark Packs (No Subscription) | ApplyAlter",
        "meta_description": (
            "Start free with welcome sparks. Job search, tracker, and profile form autofill are free. Buy one-time "
            "spark packs via UPI, card, or netbanking."
        ),
        "focus_keyword": "ApplyAlter pricing",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "chrome-extension",
        "slug": "/chrome-extension",
        "title": "ApplyAlter Chrome Extension",
        "excerpt": "Chrome extension that saves jobs from LinkedIn, Naukri and Indeed, and fills application forms on LinkedIn, Greenhouse, Workday and company sites.",
        "seo_title": EXT_TITLE,
        "meta_description": EXT_DESCRIPTION,
        "focus_keyword": EXT_FOCUS,
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "SoftwareApplication",
    },
    {
        "builtin_key": "about",
        "slug": "/about",
        "title": "About ApplyAlter",
        "excerpt": "Why ApplyAlter was built for job seekers in India, our honest AI principles, and operator contact details.",
        "seo_title": "About ApplyAlter · Built for Job Seekers in India",
        "meta_description": (
            "Learn how ApplyAlter helps Indian job seekers match roles, tailor resumes honestly without fake claims, "
            "and reach recruiters."
        ),
        "focus_keyword": "about ApplyAlter",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "careers",
        "slug": "/careers",
        "title": "Careers at ApplyAlter",
        "excerpt": "Join ApplyAlter — flexible part-time & remote opportunities in growth and marketing.",
        "seo_title": "Careers at ApplyAlter · Remote & Flexible Roles",
        "meta_description": (
            "Explore open roles at ApplyAlter. Currently hiring a part-time, remote Growth & Marketing Associate "
            "with flexible hours and negotiable compensation."
        ),
        "focus_keyword": "ApplyAlter careers",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "ai-resume-job-matching",
        "slug": "/ai-resume-job-matching",
        "title": "AI-Powered Resume & Job Matching",
        "excerpt": "See how well your resume matches each job description with skill gaps and scam/ghost-job warnings.",
        "seo_title": "AI-Powered Resume & Job Description Matching | ApplyAlter",
        "meta_description": (
            "Compare your resume against job descriptions with a 0-100 AI match score, matched vs missing skills, "
            "and scam or ghost-job warnings."
        ),
        "focus_keyword": "AI resume job matching",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "ai-resume-tailoring",
        "slug": "/ai-resume-tailoring",
        "title": "AI-Powered Resume Tailoring",
        "excerpt": "Tailor your resume and cover letter to each role using strictly facts already in your resume.",
        "seo_title": "AI-Powered Resume Tailoring · Honest ATS Resumes Per Job | ApplyAlter",
        "meta_description": (
            "Tailor your resume and cover letter around each job description without inventing experience. Edit every "
            "line and export an ATS-ready A4 PDF."
        ),
        "focus_keyword": "AI resume tailoring",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "recruiter-outreach",
        "slug": "/recruiter-outreach",
        "title": "Recruiter Outreach",
        "excerpt": "Verified recruiter emails (never guessed), short cold emails and follow-ups in the same Gmail thread.",
        "seo_title": "Recruiter Email Finder & Cold Email Follow-Ups · Verified Only | ApplyAlter",
        "meta_description": (
            "Find a recruiter's verified work email, send a short cold email from your Gmail, and follow up in the "
            "same thread. Sparks only when a verified email is found."
        ),
        "focus_keyword": "recruiter email finder",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "profile-optimizer",
        "slug": "/profile-optimizer",
        "title": "Naukri & LinkedIn Profile Optimizer",
        "excerpt": "Score your own Naukri or LinkedIn profile against live jobs and fix it with facts from your resume.",
        "seo_title": "Naukri & LinkedIn Profile Optimizer · Get Found by Recruiters | ApplyAlter",
        "meta_description": (
            "Score your Naukri, LinkedIn, Instahyre or Foundit profile against live jobs for your role, fix your "
            "headline and skills from your resume, and keep profiles fresh."
        ),
        "focus_keyword": "Naukri profile optimization",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "job-application-tracker",
        "slug": "/job-application-tracker",
        "title": "Job Application Tracker",
        "excerpt": "Track applications from Saved to Applied, Interview, and Offer with follow-up reminders and funnel stats.",
        "seo_title": "Job Application Tracker & Follow-Up Reminders | ApplyAlter",
        "meta_description": (
            "Track every job application across stages with automatic follow-up reminders and personal reply-rate "
            "analytics. Free to use."
        ),
        "focus_keyword": "job application tracker",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "security",
        "slug": "/security",
        "title": "Security & Data Protection",
        "excerpt": "How ApplyAlter secures accounts, resumes, encryption, Razorpay payments, and the Chrome extension.",
        "seo_title": "Security & Data Protection | ApplyAlter",
        "meta_description": (
            "Learn how ApplyAlter protects accounts, resumes, API keys, Razorpay payments, and Chrome extension "
            "permissions."
        ),
        "focus_keyword": "ApplyAlter security",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "status",
        "slug": "/status",
        "title": "System Status",
        "excerpt": "Live operational status for ApplyAlter web app, API, database, email, and checkout services.",
        "seo_title": "System Status | ApplyAlter",
        "meta_description": "Check the live operational status of ApplyAlter web, API, database, and email services.",
        "focus_keyword": "ApplyAlter status",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "guides",
        "slug": "/guides",
        "title": "Job Search & ATS Resume Guides",
        "excerpt": "Practical playbooks on resume-job matching, tailoring, tracking applications, and recruiter outreach.",
        "seo_title": "Job Search & ATS Resume Guides for India | ApplyAlter",
        "meta_description": (
            "Practical playbooks on matching resumes to job descriptions, tailoring honestly, tracking applications, "
            "and reaching recruiters in India."
        ),
        "focus_keyword": "job search guides India",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "how-it-works",
        "slug": "/how-it-works",
        "title": "How ApplyAlter works",
        "excerpt": "From fresh jobs every morning to a tailored resume, a filled form and a follow-up. You submit.",
        "seo_title": "How ApplyAlter works: from fresh jobs to interview calls",
        "meta_description": (
            "How ApplyAlter finds fresh jobs in India that fit your resume, scores them, tailors your resume honestly, "
            "fills forms and reminds you to follow up. You submit."
        ),
        "focus_keyword": "how ApplyAlter works",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "WebPage",
    },
    {
        "builtin_key": "no-interview-calls",
        "slug": "/why-no-interview-calls",
        "title": "Why you're not getting interview calls",
        "excerpt": "The 8 most common reasons applications get no reply, how to tell which is yours, and how to fix each.",
        "seo_title": "Applying but not getting interview calls? 8 reasons and fixes",
        "meta_description": (
            "Sent dozens of applications and no interview calls? The 8 most common reasons in India, how to tell which "
            "one is yours, and free tools to fix each."
        ),
        "focus_keyword": "not getting interview calls",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "Article",
    },
    {
        "builtin_key": "naukri-auto-apply",
        "slug": "/naukri-auto-apply",
        "title": "Naukri auto apply: a safer, faster way",
        "excerpt": "What Naukri auto apply bots do, what can go wrong, and a faster way that keeps you in control.",
        "seo_title": "Naukri Auto Apply: The Risks and a Safer, Faster Way",
        "meta_description": (
            "Thinking of a Naukri auto apply bot? What they really do, the risks, and a faster way that keeps you in "
            "control: daily matches, tailored resumes, autofill."
        ),
        "focus_keyword": "naukri auto apply",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "Article",
    },
    {
        "builtin_key": "linkedin-easy-apply-autofill",
        "slug": "/linkedin-easy-apply-autofill",
        "title": "LinkedIn Easy Apply autofill, without a bot",
        "excerpt": "What LinkedIn's rules say about automation, and how to fill Easy Apply forms fast while you stay in control.",
        "seo_title": "LinkedIn Easy Apply Autofill: Apply Faster Without a Bot",
        "meta_description": (
            "Fill LinkedIn Easy Apply forms faster without a bot: what LinkedIn's rules say about automation, and how "
            "autofill works while you stay in control."
        ),
        "focus_keyword": "linkedin easy apply autofill",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "Article",
    },
    {
        "builtin_key": "best-ai-job-search-tools-india",
        "slug": "/best-ai-job-search-tools-india",
        "title": "Best AI-powered job search tools for India",
        "excerpt": "A fair roundup of AI-powered job search tools for India: who applies for you, Naukri and LinkedIn support, prices.",
        "seo_title": "Best AI-Powered Job Search Tools for India, Compared",
        "meta_description": (
            "A fair look at AI-powered job search tools for India: who applies for you, who works on Naukri and "
            "LinkedIn, prices in ₹, and which fits how you job hunt."
        ),
        "focus_keyword": "best AI job search tools India",
        "robots_index": 1,
        "robots_follow": 1,
        "schema_type": "Article",
    },
]

_CACHE_LOCK = threading.Lock()
_REBUILD_LOCK = threading.Lock()
# The middleware payload is small and hit on page navigations: its own lock, so it never waits behind a full
# public bootstrap rebuild (sitemap, robots). Both take _SEEDED_LOCK (ensure_seed) only after their own: no cycle.
_MW_REBUILD_LOCK = threading.Lock()
_BOOTSTRAP_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_MW_BOOTSTRAP_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_GLOBAL_SEO_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_CACHE_TTL = 300.0
_GLOBAL_SEO_TTL = 30.0
_CACHE_VERSION = 0
_SEEDED_LOCK = threading.Lock()
_SEEDED_SCOPES: set[str] = set()


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def cache_version() -> int:
    return _CACHE_VERSION


def reset_cache() -> None:
    global _CACHE_VERSION
    with _CACHE_LOCK:
        _BOOTSTRAP_CACHE.clear()
        _MW_BOOTSTRAP_CACHE.clear()
        _GLOBAL_SEO_CACHE.clear()
        _CACHE_VERSION += 1


def normalize_slug(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    s = re.sub(r"\s+", "-", s.lower())
    s = "/" + s.lstrip("/")
    if s != "/":
        s = s.rstrip("/")
    return s


def validate_custom_slug(slug: str) -> str:
    norm = normalize_slug(slug)
    if not norm or norm == "/":
        raise ValueError("Slug cannot be empty or '/'.")
    if not re.fullmatch(r"/[a-z0-9][a-z0-9/_-]*", norm) or "//" in norm:
        raise ValueError("Slug must contain lowercase letters, numbers, hyphens, or '/' segments.")
    if len(norm) > 120:
        raise ValueError("Slug must be at most 120 characters.")
    for pref in RESERVED_PREFIXES:
        if norm == pref or norm.startswith(f"{pref}/"):
            raise ValueError(f"Slug cannot use reserved system path '{pref}'.")
    return norm


def normalize_redirect_source(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        raise ValueError("Source URL path is required.")
    if s.startswith(("http://", "https://")):
        s = urlparse(s).path or "/"
    s = "/" + s.lstrip("/")
    if s != "/":
        s = s.rstrip("/")
    s = s.lower()
    if s in ("/", "/robots.txt", "/sitemap.xml") or s.startswith(("/api/", "/_next/")):
        raise ValueError(f"Source path '{s}' cannot be redirected.")
    if len(s) > 250:
        raise ValueError("Source path is too long.")
    return s


def validate_destination_url(raw: str) -> str:
    dest = (raw or "").strip()
    if not dest:
        raise ValueError("Destination URL is required.")
    if dest.startswith("/"):
        if dest.startswith("//"):
            raise ValueError("Destination URL cannot start with '//'.")
        return dest if dest == "/" else dest.rstrip("/") or "/"
    parsed = urlparse(dest)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("Destination must be a relative path (/page) or full http(s) URL.")
    return dest


def validate_optional_url(raw: str, *, allow_relative: bool = True) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if allow_relative and val.startswith("/") and not val.startswith("//"):
        return val
    parsed = urlparse(val)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("URL must be an absolute http(s) URL" + (" or a leading-slash path." if allow_relative else "."))
    return val.rstrip("/") if not parsed.path or parsed.path == "/" else val


def _strip_html(html: str) -> str:
    text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html or "", flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", text).strip()


class _HtmlInspector(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.h1_count = 0
        self.missing_alt_imgs = 0
        self.total_imgs = 0
        self.internal_links: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        attr_map = {k.lower(): (v or "").strip() for k, v in attrs}
        if t == "h1":
            self.h1_count += 1
        elif t == "img":
            self.total_imgs += 1
            alt = attr_map.get("alt", "")
            if not alt:
                self.missing_alt_imgs += 1
        elif t == "a":
            href = attr_map.get("href", "")
            if href.startswith("/") and not href.startswith("//"):
                clean = href.split("#", 1)[0].split("?", 1)[0]
                if clean:
                    self.internal_links.append("/" if clean == "/" else clean.rstrip("/") or "/")


# ------------------------------------------------------------------ Seeding & Global Settings
def ensure_seed(conn) -> None:
    """Idempotently seed built-in public pages and default header menu items once per database scope."""
    scope = db.scope()
    if scope in _SEEDED_SCOPES:
        return
    with _SEEDED_LOCK:
        if scope in _SEEDED_SCOPES:
            return
        _run_seed(conn)
        _SEEDED_SCOPES.add(scope)
    # Hand-written blog drafts: after the lock (creating a post calls ensure_seed again, which now returns at once).
    from . import blog_drafts

    blog_drafts.seed(conn)


def _old_coin_text(text: str) -> str:
    """The same default text as it read before coins were renamed sparks (Dec 2026)."""
    for new, old in (("Sparks", "Coins"), ("sparks", "coins"), ("Spark", "Coin"), ("spark", "coin")):
        text = text.replace(new, old)
    return text


_OLD_REFUND_EX = "Digital spark pack delivery, refund eligibility window, and failed AI call spark refunds."
_OLD_REFUND_MD = ("Digital delivery of ApplyAlter spark packs, 7-day refund eligibility details, and automatic spark "
                  "refunds when AI requests fail.")
# The refund page's default texts before packs became non-refundable, with "spark" and the older "coin" wording.
_OLD_REFUND_TEXT = {
    "excerpt": [_OLD_REFUND_EX, _old_coin_text(_OLD_REFUND_EX)],
    "meta_description": [_OLD_REFUND_MD, _old_coin_text(_OLD_REFUND_MD)],
}


def _rename_coins_to_sparks(conn) -> None:
    """Built-in pages and menu items keep the text they were seeded with. Where that text is still exactly the old
    default (nobody edited it), switch it to the new wording; anything an admin wrote stays as it is."""
    for p in BUILTIN_PAGES:
        for field in ("excerpt", "seo_title", "meta_description"):
            new = p.get(field) or ""
            old = _old_coin_text(new)
            if old != new:
                conn.execute(f"UPDATE cms_pages SET {field} = ? WHERE builtin_key = ? AND {field} = ?",
                             (new, p["builtin_key"], old))
    conn.execute("UPDATE cms_nav_items SET subtitle = ? WHERE subtitle = ?",
                 ("Service rules & spark terms", "Service rules & coin terms"))
    # Spark packs became non-refundable (Dec 2026): the refund page's old default text promised a refund window.
    new = next(p for p in BUILTIN_PAGES if p["builtin_key"] == "refund-policy")
    for field, olds in _OLD_REFUND_TEXT.items():
        for old in olds:
            conn.execute(f"UPDATE cms_pages SET {field} = ? WHERE builtin_key = 'refund-policy' AND {field} = ?",
                         (new[field], old))


def _run_seed(conn) -> None:
    now = _now()
    for p in BUILTIN_PAGES:
        conn.execute(
            """INSERT INTO cms_pages (
                   slug, builtin_key, title, excerpt, content_html, status, is_public,
                   seo_title, meta_description, focus_keyword, canonical_url,
                   robots_index, robots_follow, og_title, og_description, og_image, og_image_alt,
                   schema_type, schema_json, audit_summary, created_at, updated_at, published_at
               ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
               ON CONFLICT(builtin_key) DO NOTHING""",
            (
                p["slug"],
                p["builtin_key"],
                p["title"],
                p["excerpt"],
                "",
                "published",
                1,
                p["seo_title"],
                p["meta_description"],
                p["focus_keyword"],
                "",
                p["robots_index"],
                p["robots_follow"],
                "",
                "",
                "",
                "",
                p["schema_type"],
                "",
                "",
                now,
                now,
                now,
            ),
        )
    _rename_coins_to_sparks(conn)
    nav_count = conn.execute("SELECT COUNT(*) FROM cms_nav_items").fetchone()[0]
    if nav_count == 0:
        page_by_key = {
            r["builtin_key"]: r["id"]
            for r in conn.execute("SELECT id, builtin_key FROM cms_pages WHERE builtin_key IS NOT NULL").fetchall()
        }
        defaults = [
            ("main", None, "Home", "", page_by_key.get("home"), "", 1),
            ("main", None, "Features", "", None, "/#features", 2),
            ("main", None, "Pricing", "", None, "/#pricing", 3),
            ("main", None, "Blog", "", page_by_key.get("blog"), "", 4),
            ("main", None, "Careers", "", page_by_key.get("careers"), "", 5),
            *[("tools", None, label, sub, page_by_key.get(key), "", i + 1) for i, (key, label, sub) in enumerate(TOOL_NAV)],
            ("tools", None, "Chrome extension", "Autofill job forms", None, "/#extension", len(TOOL_NAV) + 1),
            ("pages_guide", None, "How it works", "Setup to morning shortlist", None, "/#how", 1),
            ("pages_guide", None, "FAQ", "Common questions answered", None, "/#faq", 2),
            ("pages_legal", None, "Contact us", "Support & business details", page_by_key.get("contact"), "", 1),
            ("pages_legal", None, "Privacy policy", "How your data is handled", page_by_key.get("privacy"), "", 2),
            ("pages_legal", None, "Terms of use", "Service rules & spark terms", page_by_key.get("terms"), "", 3),
            ("pages_legal", None, "Refunds & cancellation", "Eligibility & timeline", page_by_key.get("refund-policy"), "", 4),
        ]
        for group, parent_id, label, subtitle, pid, ext, order in defaults:
            conn.execute(
                """INSERT INTO cms_nav_items (
                       menu_group, parent_id, label, subtitle, page_id, external_url,
                       sort_order, visible, open_in_new_tab, updated_at
                   ) VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (group, parent_id, label, subtitle, pid, ext, order, 1, 0, now),
            )
        db.set_setting(conn, "cms_blog_nav_seeded", True)
        db.set_setting(conn, "cms_careers_nav_seeded", True)
    elif not db.get_setting(conn, "cms_blog_nav_seeded"):
        blog_page = conn.execute("SELECT id FROM cms_pages WHERE builtin_key = 'blog'").fetchone()
        if blog_page:
            has_blog_nav = conn.execute(
                "SELECT 1 FROM cms_nav_items WHERE page_id = ? OR external_url = '/blog'",
                (blog_page["id"],),
            ).fetchone()
            if not has_blog_nav:
                max_order = conn.execute(
                    "SELECT COALESCE(MAX(sort_order), 3) FROM cms_nav_items WHERE menu_group = 'main'"
                ).fetchone()[0]
                conn.execute(
                    """INSERT INTO cms_nav_items (
                           menu_group, parent_id, label, subtitle, page_id, external_url,
                           sort_order, visible, open_in_new_tab, updated_at
                       ) VALUES ('main', NULL, 'Blog', '', ?, '', ?, 1, 0, ?)""",
                    (blog_page["id"], int(max_order) + 1, now),
                )
        db.set_setting(conn, "cms_blog_nav_seeded", True)
    if not db.get_setting(conn, "cms_careers_nav_seeded"):
        careers_page = conn.execute("SELECT id FROM cms_pages WHERE builtin_key = 'careers'").fetchone()
        if careers_page:
            has_careers_nav = conn.execute(
                "SELECT 1 FROM cms_nav_items WHERE page_id = ? OR external_url = '/careers'",
                (careers_page["id"],),
            ).fetchone()
            if not has_careers_nav:
                max_order = conn.execute(
                    "SELECT COALESCE(MAX(sort_order), 4) FROM cms_nav_items WHERE menu_group = 'main'"
                ).fetchone()[0]
                conn.execute(
                    """INSERT INTO cms_nav_items (
                           menu_group, parent_id, label, subtitle, page_id, external_url,
                           sort_order, visible, open_in_new_tab, updated_at
                       ) VALUES ('main', NULL, 'Careers', '', ?, '', ?, 1, 0, ?)""",
                    (careers_page["id"], int(max_order) + 1, now),
                )
        db.set_setting(conn, "cms_careers_nav_seeded", True)
    _seed_2026_12(conn, now)
    _seed_2026_12_positioning(conn, now)
    _seed_2026_12_signup_noindex(conn, now)
    _seed_2026_12_ai_powered(conn, now)
    _seed_2026_12_landing_copy(conn, now)
    _seed_2026_12_job_assistant(conn, now)
    _seed_2026_12_header(conn, now)
    _seed_2026_12_naukri_words(conn, now)
    conn.commit()


# The free tools in the header's Tools menu: (builtin page key, label, subtitle).
TOOL_NAV = (
    ("ats-checker", "ATS Resume Checker", "Scan & fix readability"),
    ("keyword-checker", "Keyword Checker", "Find missing JD skills"),
    ("bullet-checker", "Bullet Point Checker", "Impact & metric score"),
    ("length-checker", "Length Checker", "1-page vs 2-page check"),
    ("builder", "Resume Builder", "3 ATS templates, live A4"),
    ("profile-checker", "Profile Checker", "Score LinkedIn & Naukri"),
    ("fake-job-checker", "Fake Job Checker", "Spot scam & red flags"),
    ("score", "Resume Score", "Benchmark vs real JDs"),
)

# The Resources menu: (menu group, builtin page key, fixed address when it isn't a page, label, subtitle).
RESOURCE_NAV = (
    ("pages_guide", "blog", "", "Blog", "Resume, interview & hiring tips"),
    ("pages_guide", "guides", "", "Guides", "Tailoring, matching & tracking"),
    ("pages_guide", "how-it-works", "", "How it works", "Setup to morning shortlist"),
    ("pages_guide", "", "/#faq", "FAQ", "Common questions answered"),
    ("pages_legal", "about", "", "About", "Who we are & our principles"),
    ("pages_legal", "careers", "", "Careers", "Open roles at ApplyAlter"),
    ("pages_legal", "contact", "", "Contact us", "Support & business details"),
)

# Labels these menu items had by default before 2026-12-26: only rows still carrying one are changed.
_OLD_NAV_LABELS = {
    "ATS resume checker", "Resume keyword checker", "Bullet point checker", "Resume length checker", "Resume builder",
    "LinkedIn & Naukri profile checker", "Fake job checker", "Resume score", "Chrome extension", "Home", "Features",
    "Pricing", "Blog", "Careers", "How it works", "FAQ", "Contact us", "Recruiter outreach", "Profile optimizer",
    "Privacy policy", "Terms of use", "Refunds & cancellation",
}


def _seed_2026_12_header(conn, now: str) -> None:
    """Once: the shorter header (user, 2026-12-26): Tools, Features, Pricing, Resources. Home (the logo does it), the
    legal pages and two feature pages (all in the footer) are switched off, not deleted; Blog and Careers move into
    Resources. Items the admin renamed stay as they are, and everything can be changed in Admin -> Website -> Nav."""
    if db.get_setting(conn, "cms_seed_2026_12_header"):
        return
    pages = {r["builtin_key"]: (r["id"], r["slug"]) for r in conn.execute(
        "SELECT id, builtin_key, slug FROM cms_pages WHERE builtin_key IS NOT NULL").fetchall()}

    def put(group: str, key: str, url: str, label: str, subtitle: str, order: int, *old_urls: str) -> None:
        page_id, slug = pages.get(key, (None, ""))
        if not page_id and not url:
            return
        targets = [u for u in (slug, url, *old_urls) if u]
        rows = [r for r in conn.execute("SELECT id, label, page_id, external_url FROM cms_nav_items ORDER BY id").fetchall()
                if (page_id and r["page_id"] == page_id) or (not r["page_id"] and r["external_url"] in targets)]
        if not rows:
            conn.execute("INSERT INTO cms_nav_items (menu_group, parent_id, label, subtitle, page_id, external_url, "
                         "sort_order, visible, open_in_new_tab, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
                         (group, None, label, subtitle, page_id, "" if page_id else url, order, 1, 0, now))
        for r in rows:
            if r["label"] in _OLD_NAV_LABELS or r["label"] == label:
                conn.execute("UPDATE cms_nav_items SET menu_group = ?, label = ?, subtitle = ?, page_id = ?, "
                             "external_url = ?, sort_order = ?, updated_at = ? WHERE id = ?",
                             (group, label, subtitle, page_id, "" if page_id else url, order, now, r["id"]))

    put("main", "features", "", "Features", "", 1, "/#features")
    put("main", "pricing", "", "Pricing", "", 2, "/#pricing")
    for i, (key, label, sub) in enumerate(TOOL_NAV):
        put("tools", key, "", label, sub, i + 1)
    put("tools", "chrome-extension", "", "Chrome Extension", "LinkedIn, Indeed & Workday autofill",
        len(TOOL_NAV) + 1, "/#extension")
    for i, (group, key, url, label, sub) in enumerate(RESOURCE_NAV):
        put(group, key, url, label, sub, i + 1, *(["/#how"] if key == "how-it-works" else []))
    for label in ("Home", "Recruiter outreach", "Profile optimizer", "Privacy policy", "Terms of use",
                  "Refunds & cancellation"):
        conn.execute("UPDATE cms_nav_items SET visible = 0, updated_at = ? WHERE label = ?", (now, label))
    conn.execute("UPDATE cms_nav_items SET label = 'Terms of Service' WHERE label = 'Terms of use'")
    db.set_setting(conn, "cms_seed_2026_12_header", True)


def _seed_2026_12_naukri_words(conn, now: str) -> None:
    """Once: the extension doesn't fill Naukri's chat questions, so two saved lines stop saying it does. Only our own
    old words change; anything the admin wrote stays."""
    if db.get_setting(conn, "cms_seed_2026_12_naukri_words"):
        return
    conn.execute("UPDATE cms_nav_items SET subtitle = ?, updated_at = ? WHERE subtitle = ?",
                 ("LinkedIn, Indeed & Workday autofill", now, "LinkedIn, Naukri & Workday autofill"))
    new = next(p["excerpt"] for p in BUILTIN_PAGES if p["builtin_key"] == "chrome-extension")
    conn.execute("UPDATE cms_pages SET excerpt = ?, updated_at = ? WHERE excerpt = ?",
                 (new, now, "Side-panel Chrome extension for saving jobs and filling application forms on LinkedIn, Naukri, "
                            "Indeed, Greenhouse, and Workday."))
    db.set_setting(conn, "cms_seed_2026_12_naukri_words", True)


def _seed_2026_12_signup_noindex(conn, now: str) -> None:
    """Once: the sign-up form leaves search results and the sitemap (it has no content of its own). An admin who
    wants it indexed can switch it back afterwards; this runs only once."""
    if db.get_setting(conn, "cms_seed_2026_12_signup_noindex"):
        return
    conn.execute("UPDATE cms_pages SET robots_index = 0, updated_at = ? WHERE builtin_key = 'signup' AND robots_index = 1",
                 (now,))
    db.set_setting(conn, "cms_seed_2026_12_signup_noindex", True)


# Brand wording (user, 2026-12-20): ApplyAlter is "AI-powered" (AI helps, the user decides), never plain "AI ...".
# (builtin_key, column, old default, new default). Search phrases in focus_keyword stay as people type them.
_AI_POWERED_RENAMES = (
    ("features", "seo_title", "Features · AI Job Matching, Tailored Resumes & Form Autofill | ApplyAlter",
     "Features · AI-Powered Job Matching, Tailored Resumes & Form Autofill | ApplyAlter"),
    ("ai-resume-job-matching", "title", "AI Resume & Job Matching", "AI-Powered Resume & Job Matching"),
    ("ai-resume-job-matching", "seo_title", "AI Resume & Job Description Matching | ApplyAlter",
     "AI-Powered Resume & Job Description Matching | ApplyAlter"),
    ("ai-resume-tailoring", "title", "AI Resume Tailoring", "AI-Powered Resume Tailoring"),
    ("ai-resume-tailoring", "seo_title", "AI Resume Tailoring · Honest ATS Resumes Per Job | ApplyAlter",
     "AI-Powered Resume Tailoring · Honest ATS Resumes Per Job | ApplyAlter"),
)


def _seed_2026_12_landing_copy(conn, now: str) -> None:
    """Once: the new home and extension titles/descriptions (LANDING-COPY-DRAFT.md), only where the stored text is
    still the previous default; an admin's own wording is kept."""
    if db.get_setting(conn, "cms_seed_2026_12_landing_copy"):
        return
    for key, col, old, new in (
        ("home", "seo_title", _PREV2_HOME_TITLE, HOME_TITLE),
        ("home", "meta_description", _PREV2_HOME_DESCRIPTION, HOME_DESCRIPTION),
        ("home", "focus_keyword", _PREV2_HOME_FOCUS, HOME_FOCUS),
        ("chrome-extension", "seo_title", _PREV2_EXT_TITLE, EXT_TITLE),
        ("chrome-extension", "meta_description", _PREV2_EXT_DESCRIPTION, EXT_DESCRIPTION),
        ("chrome-extension", "focus_keyword", _PREV2_EXT_FOCUS, EXT_FOCUS),
    ):
        conn.execute(f"UPDATE cms_pages SET {col} = ?, updated_at = ? WHERE builtin_key = ? AND {col} = ?",
                     (new, now, key, old))
    saved = db.get_setting(conn, "seo_global")
    if isinstance(saved, dict):
        changed = False
        for k, new, old in (("default_title", DEFAULT_TITLE, _PREV2_HOME_TITLE),
                            ("default_description", DEFAULT_DESCRIPTION, _PREV2_DEFAULT_DESCRIPTION)):
            if saved.get(k) == old:
                saved[k], changed = new, True
        if changed:
            db.set_setting(conn, "seo_global", saved)
            _GLOBAL_SEO_CACHE.clear()
    db.set_setting(conn, "cms_seed_2026_12_landing_copy", True)


def _seed_2026_12_job_assistant(conn, now: str) -> None:
    """Once: "AI-powered job search assistant" -> "AI-powered job assistant" in the home page's stored SEO text and
    the site defaults, only where the stored text is still the previous default (an admin's own wording is kept)."""
    if db.get_setting(conn, "cms_seed_2026_12_job_assistant"):
        return
    for col, old, new in (("seo_title", _PREV3_HOME_TITLE, HOME_TITLE),
                          ("meta_description", _PREV3_HOME_DESCRIPTION, HOME_DESCRIPTION),
                          ("focus_keyword", _PREV3_HOME_FOCUS, HOME_FOCUS)):
        conn.execute(f"UPDATE cms_pages SET {col} = ?, updated_at = ? WHERE builtin_key = 'home' AND {col} = ?",
                     (new, now, old))
    saved = db.get_setting(conn, "seo_global")
    if isinstance(saved, dict):
        changed = False
        for k, new, old in (("default_title", DEFAULT_TITLE, _PREV3_HOME_TITLE),
                            ("default_description", DEFAULT_DESCRIPTION, _PREV3_HOME_DESCRIPTION)):
            if saved.get(k) == old:
                saved[k], changed = new, True
        if changed:
            db.set_setting(conn, "seo_global", saved)
            _GLOBAL_SEO_CACHE.clear()
    db.set_setting(conn, "cms_seed_2026_12_job_assistant", True)


def _seed_2026_12_ai_powered(conn, now: str) -> None:
    """Once: move the built-in pages' titles to the "AI-powered" wording, only where the stored text is still the
    old default (an admin's own edit is kept)."""
    if db.get_setting(conn, "cms_seed_2026_12_ai_powered"):
        return
    for key, col, old, new in _AI_POWERED_RENAMES:
        conn.execute(f"UPDATE cms_pages SET {col} = ?, updated_at = ? WHERE builtin_key = ? AND {col} = ?",
                     (new, now, key, old))
    # The seeded guides (cms_guides_seed) link to these pages with the old words; other text in a post is untouched.
    for old, new in ((">AI resume &amp; job matching</a>", ">AI-powered resume &amp; job matching</a>"),
                     (">AI resume tailoring</a>", ">AI-powered resume tailoring</a>")):
        conn.execute("UPDATE cms_posts SET content_html = REPLACE(content_html, ?, ?) WHERE content_html LIKE ?",
                     (old, new, f"%{old}%"))
    db.set_setting(conn, "cms_seed_2026_12_ai_powered", True)


def _seed_2026_12_positioning(conn, now: str) -> None:
    """Once: the plain-words home title/description (only where the stored text is still an old default) and
    the free checkers in the Tools menu (only those the menu doesn't link yet)."""
    if db.get_setting(conn, "cms_seed_2026_12_positioning"):
        return
    for col, new, old in (("meta_description", HOME_DESCRIPTION, _PREV_HOME_DESCRIPTION),
                          ("seo_title", HOME_TITLE, _PREV_HOME_TITLE),
                          ("excerpt", HOME_EXCERPT, _PREV_HOME_EXCERPT)):
        conn.execute(f"UPDATE cms_pages SET {col} = ?, updated_at = ? WHERE builtin_key = 'home' AND {col} = ?",
                     (new, now, old))
    saved = db.get_setting(conn, "seo_global")
    if isinstance(saved, dict):
        changed = False
        for key, new, old in (("default_title", DEFAULT_TITLE, _PREV_HOME_TITLE),
                              ("default_description", DEFAULT_DESCRIPTION, _PREV_DEFAULT_DESCRIPTION),
                              ("default_og_image_alt", DEFAULT_OG_IMAGE_ALT, _PREV_DEFAULT_OG_IMAGE_ALT)):
            if saved.get(key) == old:
                saved[key], changed = new, True
        if changed:
            db.set_setting(conn, "seo_global", saved)
            _GLOBAL_SEO_CACHE.clear()
    if conn.execute("SELECT COUNT(*) FROM cms_nav_items WHERE menu_group = 'tools'").fetchone()[0]:
        order = conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM cms_nav_items "
                             "WHERE menu_group = 'tools'").fetchone()[0]
        for key, label, sub in TOOL_NAV:
            page = conn.execute("SELECT id, slug FROM cms_pages WHERE builtin_key = ?", (key,)).fetchone()
            if not page or conn.execute("SELECT 1 FROM cms_nav_items WHERE page_id = ? OR external_url = ?",
                                        (page["id"], page["slug"])).fetchone():
                continue
            order += 1
            conn.execute(
                """INSERT INTO cms_nav_items (
                       menu_group, parent_id, label, subtitle, page_id, external_url,
                       sort_order, visible, open_in_new_tab, updated_at
                   ) VALUES (?,?,?,?,?,?,?,?,?,?)""",
                ("tools", None, label, sub, page["id"], "", order, 1, 0, now))
    db.set_setting(conn, "cms_seed_2026_12_positioning", True)


def _seed_2026_12(conn, now: str) -> None:
    """Once: the shorter home description (only if the admin never changed it) and menu links to the new
    feature pages (only if the menu doesn't link them yet)."""
    if db.get_setting(conn, "cms_seed_2026_12"):
        return
    conn.execute("UPDATE cms_pages SET meta_description = ?, updated_at = ? WHERE builtin_key = 'home' "
                 "AND meta_description = ?", (HOME_DESCRIPTION, now, _OLD_HOME_DESCRIPTION))
    if conn.execute("SELECT COUNT(*) FROM cms_nav_items").fetchone()[0]:
        order = conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM cms_nav_items "
                             "WHERE menu_group = 'pages_guide'").fetchone()[0]
        for key, label, sub in (("recruiter-outreach", "Recruiter outreach", "Verified emails & same-thread follow-ups"),
                                ("profile-optimizer", "Profile optimizer", "Get found on Naukri & LinkedIn")):
            page = conn.execute("SELECT id, slug FROM cms_pages WHERE builtin_key = ?", (key,)).fetchone()
            if not page or conn.execute("SELECT 1 FROM cms_nav_items WHERE page_id = ? OR external_url = ?",
                                        (page["id"], page["slug"])).fetchone():
                continue
            order += 1
            conn.execute(
                """INSERT INTO cms_nav_items (
                       menu_group, parent_id, label, subtitle, page_id, external_url,
                       sort_order, visible, open_in_new_tab, updated_at
                   ) VALUES (?,?,?,?,?,?,?,?,?,?)""",
                ("pages_guide", None, label, sub, page["id"], "", order, 1, 0, now))
    db.set_setting(conn, "cms_seed_2026_12", True)


def _base_domain(st: dict[str, Any], seo: dict[str, Any]) -> str:
    raw = (
        (seo.get("canonical_domain") or "").strip()
        or (st.get("app_url") or "").strip()
        or os.getenv("APP_URL", "").strip()
        or os.getenv("NEXT_PUBLIC_SITE_URL", "").strip()
        or "http://localhost:3000"
    )
    return raw.rstrip("/")


def get_global_seo(conn) -> dict[str, Any]:
    scope = db.scope()
    now_mono = time.monotonic()
    with _CACHE_LOCK:
        hit = _GLOBAL_SEO_CACHE.get(scope)
        if hit and now_mono < hit[0]:
            return dict(hit[1])

    st = platform_settings.settings(conn)
    saved = db.get_setting(conn, "seo_global") or {}
    keys = platform_settings.keys(conn)
    merged = {**DEFAULT_SEO_GLOBAL, **(saved if isinstance(saved, dict) else {})}
    if not merged["canonical_domain"] and st.get("app_url"):
        merged["canonical_domain"] = st["app_url"]
    if not merged["brand_name"]:
        merged["brand_name"] = "ApplyAlter"
    merged["operator_name"] = st.get("operator_name") or ""
    merged["contact_email"] = st.get("contact_email") or ""
    merged["operator_address"] = st.get("operator_address") or ""
    merged["operator_phone"] = st.get("operator_phone") or ""
    merged["resolved_base_url"] = _base_domain(st, merged)
    g_sa = (keys.get("google_service_account_json") or "").strip()
    merged["integrations"] = {
        "search_console_connected": bool(merged.get("google_verification") or merged.get("bing_verification")),
        "search_console_api_connected": bool(g_sa),
        "ga4_connected": bool(merged.get("ga4_measurement_id")),
        "ga4_data_api_connected": bool(merged.get("ga4_property_id") and g_sa),
        "gtm_connected": bool(merged.get("gtm_container_id")),
        "clarity_connected": bool(merged.get("clarity_project_id")),
        "pagespeed_api_configured": bool(
            (keys.get("pagespeed_api_key") or os.getenv("PAGESPEED_API_KEY") or "").strip()
        ),
    }
    with _CACHE_LOCK:
        _GLOBAL_SEO_CACHE[scope] = (now_mono + _GLOBAL_SEO_TTL, merged)
    return dict(merged)


def validate_robots_rules(text: str) -> str:
    cleaned = (text or "").strip()
    if len(cleaned) > 4000:
        raise ValueError("Custom robots rules must be at most 4000 characters.")
    # Guard against accidental blanket blocking under User-agent: *
    cur_agent = ""
    for raw_line in cleaned.splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line:
            continue
        low = line.lower()
        if low.startswith("user-agent:"):
            cur_agent = low.split(":", 1)[1].strip()
        elif low.startswith("disallow:") and cur_agent in ("", "*"):
            val = line.split(":", 1)[1].strip()
            if val in ("/", "/*") or val.startswith("/_next"):
                raise ValueError(f"Dangerous robots.txt rule rejected: '{line}' would block public site assets or pages.")
    return cleaned


MAX_AUTHORS = 10


def _clean_str_list(raw: Any, max_items: int, max_len: int) -> list[str]:
    if isinstance(raw, str):
        raw = raw.split(",")
    if not isinstance(raw, list):
        raise ValueError("Expected a list of values.")
    out: list[str] = []
    for x in raw:
        v = str(x or "").strip()[:max_len]
        if v and v not in out:
            out.append(v)
    return out[:max_items]


def validate_authors(raw: Any) -> list[dict[str, Any]]:
    """Clean the admin's author list. Each author gets a unique URL slug (/authors/<slug>)."""
    if not isinstance(raw, list):
        raise ValueError("Authors must be a list.")
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for item in raw[:MAX_AUTHORS]:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "").strip()[:100]
        if not name:
            continue
        slug = re.sub(r"[^a-z0-9]+", "-", str(item.get("slug") or name).lower()).strip("-")[:60]
        if not slug:
            raise ValueError(f"Author '{name}' needs a URL slug with letters or digits.")
        if slug in seen:
            raise ValueError(f"Two authors share the URL slug '{slug}'.")
        seen.add(slug)
        same_as = []
        for u in (item.get("same_as") or [])[:10]:
            clean = validate_optional_url(str(u or ""), allow_relative=False)
            if clean:
                same_as.append(clean)
        knows = [str(k).strip()[:60] for k in (item.get("knows_about") or []) if str(k).strip()][:15]
        out.append({
            "slug": slug,
            "name": name,
            "job_title": str(item.get("job_title") or "").strip()[:120],
            "bio": str(item.get("bio") or "").strip()[:1500],
            "photo_url": validate_optional_url(str(item.get("photo_url") or ""), allow_relative=True),
            "same_as": same_as,
            "knows_about": knows,
        })
    return out


def save_global_seo(conn, patch: dict[str, Any]) -> dict[str, Any]:
    current = get_global_seo(conn)
    next_cfg = {k: current.get(k, v) for k, v in DEFAULT_SEO_GLOBAL.items()}

    for k in ("brand_name", "default_title", "default_description", "default_og_image_alt", "default_language"):
        if k in patch:
            next_cfg[k] = str(patch[k] or "").strip()[:320]
    if not next_cfg["brand_name"]:
        raise ValueError("Brand / website name is required.")

    if "canonical_domain" in patch:
        dom = str(patch["canonical_domain"] or "").strip()
        next_cfg["canonical_domain"] = validate_optional_url(dom, allow_relative=False) if dom else ""
    if "default_og_image" in patch:
        next_cfg["default_og_image"] = validate_optional_url(str(patch["default_og_image"] or ""), allow_relative=True)
    if "org_logo_url" in patch:
        next_cfg["org_logo_url"] = validate_optional_url(str(patch["org_logo_url"] or ""), allow_relative=True)
    if "default_index" in patch:
        next_cfg["default_index"] = bool(patch["default_index"])
    if "default_follow" in patch:
        next_cfg["default_follow"] = bool(patch["default_follow"])
    if "sitemap_enabled" in patch:
        next_cfg["sitemap_enabled"] = bool(patch["sitemap_enabled"])
    if "robots_custom_rules" in patch:
        next_cfg["robots_custom_rules"] = validate_robots_rules(str(patch["robots_custom_rules"] or ""))
    if "org_social_urls" in patch:
        urls = []
        for u in (patch["org_social_urls"] or []):
            clean = validate_optional_url(str(u or ""), allow_relative=False)
            if clean:
                urls.append(clean)
        next_cfg["org_social_urls"] = urls[:10]
    if "authors" in patch:
        next_cfg["authors"] = validate_authors(patch["authors"] or [])
    if "org_alternate_names" in patch:
        next_cfg["org_alternate_names"] = _clean_str_list(patch["org_alternate_names"], 5, 80)
    if "org_languages" in patch:
        langs = _clean_str_list(patch["org_languages"], 8, 20)
        if any(not re.fullmatch(r"[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*", x) for x in langs):
            raise ValueError("Languages must be language codes such as en, hi or en-IN.")
        next_cfg["org_languages"] = langs
    if "org_founding_date" in patch:
        fd = str(patch["org_founding_date"] or "").strip()
        if fd and not re.fullmatch(r"\d{4}(-\d{2}(-\d{2})?)?", fd):
            raise ValueError("Founding date must look like 2025, 2025-06 or 2025-06-15.")
        next_cfg["org_founding_date"] = fd
    if "org_founder_name" in patch:
        next_cfg["org_founder_name"] = str(patch["org_founder_name"] or "").strip()[:100]
    if "org_area_served" in patch:
        area = str(patch["org_area_served"] or "").strip().upper()
        if area and not re.fullmatch(r"[A-Z]{2}", area):
            raise ValueError("Area served must be a 2-letter country code such as IN.")
        next_cfg["org_area_served"] = area
    for vk in ("google_verification", "bing_verification"):
        if vk in patch:
            v = str(patch[vk] or "").strip()[:120]
            if "<" in v or ">" in v:
                raise ValueError("Enter only the verification token value, not the HTML <meta> tag.")
            next_cfg[vk] = v
    if "indexnow_key" in patch:
        ink = str(patch["indexnow_key"] or "").strip()
        if ink and not re.fullmatch(r"[a-zA-Z0-9-]{8,128}", ink):
            raise ValueError("IndexNow key must be 8-128 characters using letters, digits, or hyphens.")
        next_cfg["indexnow_key"] = ink
    if "ga4_measurement_id" in patch:
        ga = str(patch["ga4_measurement_id"] or "").strip().upper()
        if ga and not re.fullmatch(r"G-[A-Z0-9]{4,20}", ga):
            raise ValueError("GA4 Measurement ID must look like G-XXXXXXXXXX.")
        next_cfg["ga4_measurement_id"] = ga
    if "ga4_property_id" in patch:
        pid = str(patch["ga4_property_id"] or "").strip()
        if pid and not re.fullmatch(r"[0-9]{4,20}", pid):
            raise ValueError("GA4 Property ID must be numeric (e.g. 123456789).")
        next_cfg["ga4_property_id"] = pid
    if "gtm_container_id" in patch:
        gtm = str(patch["gtm_container_id"] or "").strip().upper()
        if gtm and not re.fullmatch(r"GTM-[A-Z0-9]{4,16}", gtm):
            raise ValueError("GTM Container ID must look like GTM-XXXXXXX.")
        next_cfg["gtm_container_id"] = gtm
    if "clarity_project_id" in patch:
        cid = str(patch["clarity_project_id"] or "").strip()
        if cid and not re.fullmatch(r"[a-zA-Z0-9_-]{4,32}", cid):
            raise ValueError("Microsoft Clarity Project ID must be 4-32 alphanumeric characters.")
        next_cfg["clarity_project_id"] = cid
    if "cookie_consent_required" in patch:
        next_cfg["cookie_consent_required"] = bool(patch["cookie_consent_required"])
    if "ga4_respect_consent" in patch:
        next_cfg["ga4_respect_consent"] = bool(patch["ga4_respect_consent"])

    # Sync shared organization details cleanly into platform_settings (no duplicate tables).
    org_patch: dict[str, Any] = {}
    for ok in ("operator_name", "contact_email", "operator_phone", "operator_address"):
        if ok in patch:
            org_patch[ok] = patch[ok]
    if org_patch:
        platform_settings.save_settings(conn, org_patch)

    db.set_setting(conn, "seo_global", next_cfg)
    reset_cache()
    return get_global_seo(conn)


def build_organization_graph(global_seo: dict[str, Any]) -> list[dict[str, Any]]:
    """Organization + WebSite JSON-LD. Only details the admin entered are included; nothing is made up.

    `name` is the brand people search for; the operator's registered name (if different) goes in `legalName`.
    The founder links to a blog author's Person node when the names match, so Google/AI search see one entity.
    """
    base = global_seo["resolved_base_url"]
    brand = global_seo["brand_name"] or "ApplyAlter"
    operator = (global_seo.get("operator_name") or "").strip()
    logo = global_seo.get("org_logo_url") or "/icon-512.png"
    logo_abs = f"{base}{logo}" if logo.startswith("/") else logo
    lang = global_seo.get("default_language") or "en-IN"

    org: dict[str, Any] = {
        "@type": "Organization",
        "@id": f"{base}/#org",
        "name": brand,
        "url": base,
        "logo": {"@type": "ImageObject", "@id": f"{base}/#logo", "url": logo_abs, "caption": brand},
        "image": {"@id": f"{base}/#logo"},
    }
    if operator and operator.lower() != brand.lower():
        org["legalName"] = operator
    if global_seo.get("org_alternate_names"):
        org["alternateName"] = global_seo["org_alternate_names"]
    if global_seo.get("default_description"):
        org["description"] = global_seo["default_description"]
    if global_seo.get("org_founding_date"):
        org["foundingDate"] = global_seo["org_founding_date"]
    founder = (global_seo.get("org_founder_name") or "").strip()
    if founder:
        author = next((a for a in global_seo.get("authors") or [] if a["name"].strip().lower() == founder.lower()), None)
        org["founder"] = (
            {"@type": "Person", "@id": f"{base}/authors/{author['slug']}#person", "name": author["name"]}
            if author else {"@type": "Person", "name": founder}
        )
    area = global_seo.get("org_area_served") or ""
    if area:
        org["areaServed"] = {"@type": "Country", "name": {"IN": "India"}.get(area, area)}
    if global_seo.get("contact_email"):
        org["email"] = global_seo["contact_email"]
    if global_seo.get("operator_phone"):
        org["telephone"] = global_seo["operator_phone"]
    if global_seo.get("contact_email") or global_seo.get("operator_phone"):
        point: dict[str, Any] = {"@type": "ContactPoint", "contactType": "customer support", "url": f"{base}/contact"}
        if global_seo.get("contact_email"):
            point["email"] = global_seo["contact_email"]
        if global_seo.get("operator_phone"):
            point["telephone"] = global_seo["operator_phone"]
        if area:
            point["areaServed"] = area
        if global_seo.get("org_languages"):
            point["availableLanguage"] = global_seo["org_languages"]
        org["contactPoint"] = [point]
    if global_seo.get("operator_address"):
        addr: dict[str, Any] = {"@type": "PostalAddress", "streetAddress": global_seo["operator_address"]}
        if area:
            addr["addressCountry"] = area
        org["address"] = addr
    if global_seo.get("org_social_urls"):
        org["sameAs"] = global_seo["org_social_urls"]

    website: dict[str, Any] = {
        "@type": "WebSite",
        "@id": f"{base}/#website",
        "url": base,
        "name": brand,
        "description": global_seo.get("default_description") or "",
        "inLanguage": lang,
        "publisher": {"@id": f"{base}/#org"},
    }
    if global_seo.get("org_alternate_names"):
        website["alternateName"] = global_seo["org_alternate_names"]
    return [org, website]


# ------------------------------------------------------------------ Metadata Fallbacks & Page Schema
def generated_og_image(base: str, kind: str, key: str, stamp: str | None = None) -> str:
    """URL of the per-page social image drawn by the frontend's /og-image route.

    Only a page slug or post slug goes in the URL (the route looks the title up itself), so nobody can
    make an image with arbitrary text on our domain. `v` changes when the content does, so caches refresh.
    """
    from urllib.parse import urlencode

    params = {kind: key}
    digits = re.sub(r"\D", "", stamp or "")[:14]
    if digits:
        params["v"] = digits
    return f"{base}/og-image?{urlencode(params)}"


def resolve_effective_seo(page: dict[str, Any], global_seo: dict[str, Any]) -> dict[str, Any]:
    base = global_seo["resolved_base_url"]
    brand = global_seo.get("brand_name") or "ApplyAlter"
    slug = page["slug"]
    page_title = (page.get("title") or "").strip()
    custom_title = (page.get("seo_title") or "").strip()
    fallback_title = global_seo["default_title"] if slug == "/" else (f"{page_title} · {brand}" if page_title else global_seo["default_title"])
    effective_title = custom_title or fallback_title

    excerpt = (page.get("excerpt") or "").strip()
    content_text = _strip_html(page.get("content_html") or "")
    generated_desc = excerpt or (content_text[:157] + "..." if len(content_text) > 160 else content_text)
    effective_desc = (page.get("meta_description") or "").strip() or generated_desc or global_seo["default_description"]

    og_title = (page.get("og_title") or "").strip() or effective_title
    og_desc = (page.get("og_description") or "").strip() or effective_desc
    own_image = (page.get("og_image") or "").strip()
    if own_image:
        og_image = f"{base}{own_image}" if own_image.startswith("/") else own_image
    elif slug == "/":
        # The home page keeps the brand image (or the admin's default).
        home_raw = (global_seo.get("default_og_image") or "").strip() or "/opengraph-image"
        og_image = f"{base}{home_raw}" if home_raw.startswith("/") else home_raw
    else:
        og_image = generated_og_image(base, "page", slug, page.get("updated_at"))
    og_image_alt = (
        (page.get("og_image_alt") or "").strip()
        or ((global_seo.get("default_og_image_alt") or "").strip() if slug == "/" or own_image else "")
        or f"{brand}: {page_title or effective_title}"
    )

    custom_canonical = (page.get("canonical_url") or "").strip()
    canonical = custom_canonical or (f"{base}/" if slug == "/" else f"{base}{slug}")
    if custom_canonical.startswith("/"):
        canonical = f"{base}{custom_canonical}"

    indexable = (
        bool(page.get("robots_index", 1))
        and bool(global_seo.get("default_index", True))
        and page.get("status") == "published"
        and bool(page.get("is_public", 1))
    )
    followable = bool(page.get("robots_follow", 1)) and bool(global_seo.get("default_follow", True))

    return {
        "title": effective_title,
        "description": effective_desc,
        "canonical_url": canonical,
        "robots": {"index": indexable, "follow": followable},
        "og_title": og_title,
        "og_description": og_desc,
        "og_image": og_image,
        "og_image_alt": og_image_alt,
        "used_fallbacks": {
            "title": not bool(custom_title),
            "description": not bool((page.get("meta_description") or "").strip()),
            "og_image": not bool((page.get("og_image") or "").strip()),
            "canonical": not bool(custom_canonical),
        },
    }


def build_page_json_ld(page: dict[str, Any], global_seo: dict[str, Any], effective: dict[str, Any]) -> dict[str, Any] | None:
    schema_type = (page.get("schema_type") or "").strip()
    if not schema_type:
        return None
    base = global_seo["resolved_base_url"]
    custom_raw = (page.get("schema_json") or "").strip()
    extra: dict[str, Any] = {}
    if custom_raw:
        try:
            parsed = json.loads(custom_raw)
            if isinstance(parsed, dict):
                extra = parsed
        except json.JSONDecodeError:
            pass

    if schema_type == "SoftwareApplication":
        doc: dict[str, Any] = {
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            "name": global_seo.get("brand_name") or "ApplyAlter",
            "applicationCategory": "BusinessApplication",
            "operatingSystem": "Web, Chrome",
            "url": effective["canonical_url"],
            "description": effective["description"],
        }
        doc.update({k: v for k, v in extra.items() if k not in ("@context",)})
        return doc

    doc = {
        "@context": "https://schema.org",
        "@type": schema_type,
        "@id": f"{effective['canonical_url']}#webpage",
        "url": effective["canonical_url"],
        "name": effective["title"],
        "description": effective["description"],
        "inLanguage": global_seo.get("default_language") or "en-IN",
        "isPartOf": {"@id": f"{base}/#website"},
    }
    if schema_type == "Article":
        doc["headline"] = effective["title"]
        if page.get("published_at"):
            doc["datePublished"] = page["published_at"]
        if page.get("updated_at"):
            doc["dateModified"] = page["updated_at"]
        doc["publisher"] = {"@id": f"{base}/#org"}
    doc.update({k: v for k, v in extra.items() if k not in ("@context",)})
    return doc


# ------------------------------------------------------------------ Audit & Validation Engine
def audit_page(
    page: dict[str, Any],
    all_pages: list[dict[str, Any]],
    global_seo: dict[str, Any],
    active_redirect_sources: set[str],
) -> dict[str, Any]:
    """Validate actual metadata & HTML structure of a single page without full-site crawling."""
    issues: list[dict[str, str]] = []
    pid = page["id"]
    slug = page["slug"]
    seo_title = (page.get("seo_title") or "").strip()
    meta_desc = (page.get("meta_description") or "").strip()
    canonical = (page.get("canonical_url") or "").strip()
    schema_type = (page.get("schema_type") or "").strip()
    schema_json = (page.get("schema_json") or "").strip()
    content_html = page.get("content_html") or ""
    is_published = page.get("status") == "published" and bool(page.get("is_public", 1))
    is_indexable = bool(page.get("robots_index", 1))

    # Slug checks
    if not slug or not slug.startswith("/"):
        issues.append({"code": "invalid_slug", "severity": "critical", "message": "URL slug is empty or invalid."})

    # Title checks
    if not seo_title:
        issues.append({"code": "missing_title", "severity": "critical" if is_published else "warning", "message": "Missing custom SEO title (using fallback)."})
    else:
        if len(seo_title) > 65:
            issues.append({"code": "long_title", "severity": "recommendation", "message": f"SEO title is {len(seo_title)} chars (recommended <= 60)."})
        elif len(seo_title) < 20:
            issues.append({"code": "short_title", "severity": "recommendation", "message": f"SEO title is short ({len(seo_title)} chars; recommended 30-60)."})
        dup_title = [p["slug"] for p in all_pages if p["id"] != pid and (p.get("seo_title") or "").strip().lower() == seo_title.lower()]
        if dup_title:
            issues.append({"code": "duplicate_title", "severity": "critical", "message": f"Duplicate SEO title also used by {', '.join(dup_title[:3])}."})

    # Meta description checks
    if not meta_desc:
        issues.append({"code": "missing_description", "severity": "warning", "message": "Missing custom meta description (using fallback)."})
    else:
        if len(meta_desc) > 165:
            issues.append({"code": "long_description", "severity": "recommendation", "message": f"Meta description is {len(meta_desc)} chars (recommended <= 160)."})
        elif len(meta_desc) < 50:
            issues.append({"code": "short_description", "severity": "recommendation", "message": f"Meta description is short ({len(meta_desc)} chars; recommended 70-160)."})
        dup_desc = [p["slug"] for p in all_pages if p["id"] != pid and (p.get("meta_description") or "").strip().lower() == meta_desc.lower()]
        if dup_desc:
            issues.append({"code": "duplicate_description", "severity": "warning", "message": f"Duplicate meta description also used by {', '.join(dup_desc[:3])}."})

    # Canonical checks
    if canonical:
        try:
            validate_optional_url(canonical, allow_relative=True)
        except ValueError as e:
            issues.append({"code": "invalid_canonical", "severity": "critical", "message": f"Invalid canonical URL: {e}"})
    elif not global_seo.get("resolved_base_url"):
        issues.append({"code": "missing_canonical", "severity": "warning", "message": "Missing canonical domain/URL."})

    # HTML / Heading / Image / Link inspection for custom CMS pages (built-in React routes manage headings in TSX)
    if not page.get("builtin_key"):
        inspector = _HtmlInspector()
        inspector.feed(content_html)
        # Note: dynamic [slug]/page.tsx always renders a semantic <h1> from page.title unless omitted, OR checks content H1s
        if inspector.h1_count > 1:
            issues.append({"code": "multiple_h1", "severity": "warning", "message": f"Content contains {inspector.h1_count} <h1> tags (page already renders an H1 title)."})
        elif inspector.h1_count == 0 and not (page.get("title") or "").strip():
            issues.append({"code": "missing_h1", "severity": "critical", "message": "Page has neither a title nor an <h1> heading."})

        if inspector.missing_alt_imgs > 0:
            issues.append({
                "code": "missing_alt",
                "severity": "warning",
                "message": f"{inspector.missing_alt_imgs} image(s) in content are missing alt text.",
            })

        known_paths = {p["slug"] for p in all_pages if p.get("status") == "published"} | set(active_redirect_sources)
        broken = sorted({lnk for lnk in inspector.internal_links if lnk not in known_paths and not any(lnk.startswith(pref) for pref in RESERVED_PREFIXES)})
        if broken:
            issues.append({
                "code": "broken_internal_links",
                "severity": "warning",
                "message": f"Internal link(s) do not match an existing published page or redirect: {', '.join(broken[:5])}.",
            })

    # Structured data checks
    if is_published and is_indexable and not schema_type:
        issues.append({"code": "missing_schema", "severity": "recommendation", "message": "No structured data schema type selected for this public page."})
    if schema_json:
        try:
            parsed = json.loads(schema_json)
            if not isinstance(parsed, dict):
                issues.append({"code": "invalid_schema", "severity": "critical", "message": "Custom structured data JSON must be a JSON object."})
        except json.JSONDecodeError as e:
            issues.append({"code": "invalid_schema", "severity": "critical", "message": f"Invalid JSON-LD syntax: {e.msg}."})

    # Indexing alignment
    if is_published and not is_indexable and page.get("builtin_key") not in ("login", "signup"):
        issues.append({"code": "noindex_public", "severity": "warning", "message": "Published page is set to noindex and will be excluded from sitemap.xml."})

    counts = {
        "critical": sum(1 for i in issues if i["severity"] == "critical"),
        "warning": sum(1 for i in issues if i["severity"] == "warning"),
        "recommendation": sum(1 for i in issues if i["severity"] == "recommendation"),
    }
    return {"page_id": pid, "slug": slug, "title": page["title"], "counts": counts, "issues": issues}


def _persist_audit(conn, page_id: int, report: dict[str, Any]) -> None:
    conn.execute("UPDATE cms_pages SET audit_summary = ? WHERE id = ?", (json.dumps(report), page_id))


def run_single_page_audit(conn, page_id: int) -> dict[str, Any]:
    ensure_seed(conn)
    all_pages = [dict(r) for r in conn.execute("SELECT * FROM cms_pages ORDER BY id").fetchall()]
    page = next((p for p in all_pages if p["id"] == page_id), None)
    if not page:
        raise ValueError("Page not found.")
    global_seo = get_global_seo(conn)
    redirects = {r["source_path"] for r in conn.execute("SELECT source_path FROM seo_redirects WHERE enabled = 1").fetchall()}
    report = audit_page(page, all_pages, global_seo, redirects)
    _persist_audit(conn, page_id, report)
    conn.commit()
    return report


def run_full_audit(conn) -> dict[str, Any]:
    ensure_seed(conn)
    all_pages = [dict(r) for r in conn.execute("SELECT * FROM cms_pages ORDER BY id").fetchall()]
    global_seo = get_global_seo(conn)
    redirects = {r["source_path"] for r in conn.execute("SELECT source_path FROM seo_redirects WHERE enabled = 1").fetchall()}

    per_page: list[dict[str, Any]] = []
    all_issues: list[dict[str, Any]] = []
    for p in all_pages:
        rep = audit_page(p, all_pages, global_seo, redirects)
        _persist_audit(conn, p["id"], rep)
        per_page.append(rep)
        for iss in rep["issues"]:
            all_issues.append({"page_id": p["id"], "slug": p["slug"], "page_title": p["title"], **iss})
    conn.commit()

    return {
        "ran_at": _now(),
        "totals": {
            "critical": sum(1 for i in all_issues if i["severity"] == "critical"),
            "warning": sum(1 for i in all_issues if i["severity"] == "warning"),
            "recommendation": sum(1 for i in all_issues if i["severity"] == "recommendation"),
        },
        "issues": all_issues,
        "pages": per_page,
    }


def get_seo_dashboard(conn) -> dict[str, Any]:
    ensure_seed(conn)
    pages = [dict(r) for r in conn.execute("SELECT * FROM cms_pages ORDER BY id").fetchall()]
    redirects = [dict(r) for r in conn.execute("SELECT * FROM seo_redirects").fetchall()]
    global_seo = get_global_seo(conn)

    title_counts: dict[str, list[dict[str, Any]]] = {}
    desc_counts: dict[str, list[dict[str, Any]]] = {}
    missing_title: list[dict[str, Any]] = []
    missing_desc: list[dict[str, Any]] = []
    missing_canonical: list[dict[str, Any]] = []
    missing_h1: list[dict[str, Any]] = []
    broken_links_pages: list[dict[str, Any]] = []

    active_sources = {r["source_path"] for r in redirects if r["enabled"]}
    known_paths = {p["slug"] for p in pages if p["status"] == "published"} | active_sources

    for p in pages:
        ref = {"id": p["id"], "slug": p["slug"], "title": p["title"], "status": p["status"]}
        st = (p.get("seo_title") or "").strip()
        md = (p.get("meta_description") or "").strip()
        if not st:
            missing_title.append(ref)
        else:
            title_counts.setdefault(st.lower(), []).append(ref)
        if not md:
            missing_desc.append(ref)
        else:
            desc_counts.setdefault(md.lower(), []).append(ref)
        if not (p.get("canonical_url") or "").strip() and not global_seo.get("resolved_base_url"):
            missing_canonical.append(ref)
        if not p.get("builtin_key"):
            insp = _HtmlInspector()
            insp.feed(p.get("content_html") or "")
            if insp.h1_count == 0 and not (p.get("title") or "").strip():
                missing_h1.append(ref)
            broken = [lnk for lnk in insp.internal_links if lnk not in known_paths and not any(lnk.startswith(pref) for pref in RESERVED_PREFIXES)]
            if broken:
                broken_links_pages.append({**ref, "broken": broken})

    dup_titles = [refs for refs in title_counts.values() if len(refs) > 1]
    dup_descs = [refs for refs in desc_counts.values() if len(refs) > 1]
    sitemap_entries = get_sitemap_entries(conn)

    return {
        "stats": {
            "total_public_pages": sum(1 for p in pages if p["is_public"]),
            "published_pages": sum(1 for p in pages if p["status"] == "published"),
            "draft_pages": sum(1 for p in pages if p["status"] == "draft"),
            "indexable_pages": sum(1 for p in pages if p["status"] == "published" and p["is_public"] and p["robots_index"]),
            "noindex_pages": sum(1 for p in pages if not p["robots_index"]),
            "sitemap_urls": len(sitemap_entries),
            "missing_seo_titles": len(missing_title),
            "missing_meta_descriptions": len(missing_desc),
            "duplicate_seo_titles": sum(len(g) for g in dup_titles),
            "duplicate_descriptions": sum(len(g) for g in dup_descs),
            "missing_canonical_urls": len(missing_canonical),
            "missing_h1_pages": len(missing_h1),
            "broken_internal_link_pages": len(broken_links_pages),
            "redirects_total": len(redirects),
            "redirects_enabled": sum(1 for r in redirects if r["enabled"]),
            "redirects_hits": sum(int(r.get("hits") or 0) for r in redirects),
        },
        "lists": {
            "missing_title": missing_title,
            "missing_description": missing_desc,
            "duplicate_titles": dup_titles,
            "duplicate_descriptions": dup_descs,
            "missing_canonical": missing_canonical,
            "missing_h1": missing_h1,
            "broken_links": broken_links_pages,
        },
        "integrations": global_seo["integrations"],
    }


# ------------------------------------------------------------------ Pages CRUD
def _serialize_page(row: Any, global_seo: dict[str, Any]) -> dict[str, Any]:
    d = dict(row)
    d["is_builtin"] = bool(d.get("builtin_key"))
    d["is_public"] = bool(d.get("is_public", 1))
    d["robots_index"] = bool(d.get("robots_index", 1))
    d["robots_follow"] = bool(d.get("robots_follow", 1))
    try:
        d["audit"] = json.loads(d["audit_summary"]) if d.get("audit_summary") else None
    except json.JSONDecodeError:
        d["audit"] = None
    d["effective_seo"] = resolve_effective_seo(d, global_seo)
    d["structured_data"] = build_page_json_ld(d, global_seo, d["effective_seo"])
    return d


def list_pages(conn) -> list[dict[str, Any]]:
    ensure_seed(conn)
    global_seo = get_global_seo(conn)
    rows = conn.execute("SELECT * FROM cms_pages ORDER BY (builtin_key IS NULL), id").fetchall()
    return [_serialize_page(r, global_seo) for r in rows]


def get_page(conn, page_id: int) -> dict[str, Any]:
    ensure_seed(conn)
    row = conn.execute("SELECT * FROM cms_pages WHERE id = ?", (page_id,)).fetchone()
    if not row:
        raise ValueError("Page not found.")
    return _serialize_page(row, get_global_seo(conn))


def get_public_page_by_slug(conn, raw_slug: str, *, allow_draft: bool = False) -> dict[str, Any] | None:
    ensure_seed(conn)
    slug = normalize_slug(raw_slug) or "/"
    row = conn.execute("SELECT * FROM cms_pages WHERE slug = ?", (slug,)).fetchone()
    if not row:
        return None
    if not allow_draft and (row["status"] != "published" or not row["is_public"]):
        return None
    return _serialize_page(row, get_global_seo(conn))


def _prepare_page_fields(body: dict[str, Any], *, is_builtin: bool, existing_slug: str | None = None) -> dict[str, Any]:
    title = str(body.get("title") or "").strip()[:200]
    if not title:
        raise ValueError("Page title is required.")
    if is_builtin:
        slug = existing_slug or "/"
    else:
        slug = validate_custom_slug(str(body.get("slug") or ""))

    status = str(body.get("status") or "draft").strip().lower()
    if status not in ("draft", "published"):
        raise ValueError("Status must be 'draft' or 'published'.")

    canonical = validate_optional_url(str(body.get("canonical_url") or ""), allow_relative=True)
    og_image = validate_optional_url(str(body.get("og_image") or ""), allow_relative=True)
    schema_type = str(body.get("schema_type") or "").strip()
    if schema_type not in ALLOWED_SCHEMA_TYPES:
        raise ValueError(f"Unsupported schema_type '{schema_type}'.")

    schema_json = str(body.get("schema_json") or "").strip()
    if schema_json:
        try:
            parsed = json.loads(schema_json)
            if not isinstance(parsed, dict):
                raise ValueError("Structured data JSON must be an object.")
            schema_json = json.dumps(parsed, indent=2)
        except json.JSONDecodeError as e:
            raise ValueError(f"Invalid structured data JSON: {e.msg}") from e

    return {
        "slug": slug,
        "title": title,
        "excerpt": str(body.get("excerpt") or "").strip()[:500],
        "content_html": htmlsafe.sanitize(str(body.get("content_html") or "")[:100_000]),  # rendered as-is publicly
        "status": status,
        "is_public": 1 if body.get("is_public", True) else 0,
        "seo_title": str(body.get("seo_title") or "").strip()[:160],
        "meta_description": str(body.get("meta_description") or "").strip()[:320],
        "focus_keyword": str(body.get("focus_keyword") or "").strip()[:100],
        "canonical_url": canonical,
        "robots_index": 1 if body.get("robots_index", True) else 0,
        "robots_follow": 1 if body.get("robots_follow", True) else 0,
        "og_title": str(body.get("og_title") or "").strip()[:160],
        "og_description": str(body.get("og_description") or "").strip()[:320],
        "og_image": og_image,
        "og_image_alt": str(body.get("og_image_alt") or "").strip()[:200],
        "schema_type": schema_type,
        "schema_json": schema_json,
    }


def create_page(conn, body: dict[str, Any]) -> dict[str, Any]:
    ensure_seed(conn)
    fields = _prepare_page_fields(body, is_builtin=False)
    if conn.execute("SELECT 1 FROM cms_pages WHERE slug = ?", (fields["slug"],)).fetchone():
        raise ValueError(f"A page with slug '{fields['slug']}' already exists.")
    now = _now()
    published_at = now if fields["status"] == "published" else None
    cur = conn.execute(
        """INSERT INTO cms_pages (
               slug, builtin_key, title, excerpt, content_html, status, is_public,
               seo_title, meta_description, focus_keyword, canonical_url,
               robots_index, robots_follow, og_title, og_description, og_image, og_image_alt,
               schema_type, schema_json, audit_summary, created_at, updated_at, published_at
           ) VALUES (?,NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'',?,?,?) RETURNING id""",
        (
            fields["slug"], fields["title"], fields["excerpt"], fields["content_html"], fields["status"], fields["is_public"],
            fields["seo_title"], fields["meta_description"], fields["focus_keyword"], fields["canonical_url"],
            fields["robots_index"], fields["robots_follow"], fields["og_title"], fields["og_description"],
            fields["og_image"], fields["og_image_alt"], fields["schema_type"], fields["schema_json"],
            now, now, published_at,
        ),
    )
    page_id = cur.fetchone()[0]
    conn.commit()
    run_single_page_audit(conn, page_id)
    reset_cache()
    return get_page(conn, page_id)


def update_page(conn, page_id: int, body: dict[str, Any]) -> dict[str, Any]:
    ensure_seed(conn)
    existing = conn.execute("SELECT * FROM cms_pages WHERE id = ?", (page_id,)).fetchone()
    if not existing:
        raise ValueError("Page not found.")
    is_builtin = bool(existing["builtin_key"])
    fields = _prepare_page_fields(body, is_builtin=is_builtin, existing_slug=existing["slug"])

    if fields["slug"] != existing["slug"]:
        if conn.execute("SELECT 1 FROM cms_pages WHERE slug = ? AND id != ?", (fields["slug"], page_id)).fetchone():
            raise ValueError(f"Another page already uses slug '{fields['slug']}'.")

    now = _now()
    published_at = existing["published_at"]
    if fields["status"] == "published" and not published_at:
        published_at = now

    conn.execute(
        """UPDATE cms_pages
           SET slug=?, title=?, excerpt=?, content_html=?, status=?, is_public=?,
               seo_title=?, meta_description=?, focus_keyword=?, canonical_url=?,
               robots_index=?, robots_follow=?, og_title=?, og_description=?, og_image=?, og_image_alt=?,
               schema_type=?, schema_json=?, updated_at=?, published_at=?
           WHERE id = ?""",
        (
            fields["slug"], fields["title"], fields["excerpt"], fields["content_html"], fields["status"], fields["is_public"],
            fields["seo_title"], fields["meta_description"], fields["focus_keyword"], fields["canonical_url"],
            fields["robots_index"], fields["robots_follow"], fields["og_title"], fields["og_description"],
            fields["og_image"], fields["og_image_alt"], fields["schema_type"], fields["schema_json"],
            now, published_at, page_id,
        ),
    )
    slug_changed = None
    if not is_builtin and existing["status"] == "published" and fields["slug"] != existing["slug"]:
        slug_changed = {"from": existing["slug"], "to": fields["slug"]}
        if body.get("create_redirect_on_slug_change"):
            upsert_redirect(conn, {
                "source_path": existing["slug"],
                "destination_url": fields["slug"],
                "status_code": 301,
                "enabled": True,
                "note": f"Auto-created when '{fields['title']}' slug changed",
            })
    conn.commit()
    run_single_page_audit(conn, page_id)
    reset_cache()
    out = get_page(conn, page_id)
    out["slug_changed"] = slug_changed
    return out


def delete_page(conn, page_id: int) -> None:
    ensure_seed(conn)
    row = conn.execute("SELECT id, builtin_key FROM cms_pages WHERE id = ?", (page_id,)).fetchone()
    if not row:
        raise ValueError("Page not found.")
    if row["builtin_key"]:
        raise ValueError("Built-in system pages cannot be deleted; unpublish or set noindex instead.")
    conn.execute("DELETE FROM cms_pages WHERE id = ?", (page_id,))
    conn.commit()
    reset_cache()


# ------------------------------------------------------------------ Header Navigation CRUD
def list_nav(conn, *, public_only: bool = False) -> list[dict[str, Any]]:
    ensure_seed(conn)
    rows = conn.execute(
        """SELECT n.*, p.slug AS page_slug, p.status AS page_status, p.is_public AS page_public, p.title AS page_title
           FROM cms_nav_items n
           LEFT JOIN cms_pages p ON p.id = n.page_id
           ORDER BY n.menu_group, n.sort_order, n.id"""
    ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        d["visible"] = bool(d["visible"])
        d["open_in_new_tab"] = bool(d["open_in_new_tab"])
        has_valid_page = bool(d["page_id"] and d["page_slug"] and d["page_status"] == "published" and d["page_public"])
        href = d["page_slug"] if d["page_id"] and d["page_slug"] else (d["external_url"] or "")
        d["resolved_href"] = href
        d["broken_target"] = bool(d["page_id"] and not has_valid_page)
        if public_only:
            if not d["visible"]:
                continue
            if d["page_id"] and not has_valid_page:
                continue
            if not href:
                continue
        out.append(d)
    return out


def save_nav_item(conn, body: dict[str, Any], item_id: int | None = None) -> dict[str, Any]:
    ensure_seed(conn)
    group = str(body.get("menu_group") or "main").strip()
    if group not in ("main", "tools", "pages_guide", "pages_legal"):
        raise ValueError("Invalid menu group.")
    label = str(body.get("label") or "").strip()[:60]
    if not label:
        raise ValueError("Navigation label is required.")
    subtitle = str(body.get("subtitle") or "").strip()[:120]
    page_id = body.get("page_id")
    external_url = str(body.get("external_url") or "").strip()[:300]

    if page_id is not None and page_id != "":
        page_id = int(page_id)
        pg_row = conn.execute("SELECT id, status, is_public FROM cms_pages WHERE id = ?", (page_id,)).fetchone()
        if not pg_row:
            raise ValueError("Assigned page does not exist.")
        if bool(body.get("visible", True)) and (pg_row["status"] != "published" or not pg_row["is_public"]):
            if not external_url:
                raise ValueError("Cannot publish a visible navigation item pointing to a draft or private page.")
    else:
        page_id = None
        if not external_url:
            raise ValueError("Provide a page assignment or a target URL.")
        if not external_url.startswith(("/", "#")) and not external_url.startswith(("http://", "https://")):
            raise ValueError("URL must start with '/', '#', 'http://', or 'https://'.")

    parent_id = int(body["parent_id"]) if body.get("parent_id") else None
    if item_id and parent_id == item_id:
        raise ValueError("Navigation item cannot be its own parent.")

    sort_order = int(body.get("sort_order") or 0)
    visible = 1 if body.get("visible", True) else 0
    new_tab = 1 if body.get("open_in_new_tab", False) else 0
    now = _now()

    if item_id is None:
        cur = conn.execute(
            """INSERT INTO cms_nav_items (
                   menu_group, parent_id, label, subtitle, page_id, external_url,
                   sort_order, visible, open_in_new_tab, updated_at
               ) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id""",
            (group, parent_id, label, subtitle, page_id, external_url, sort_order, visible, new_tab, now),
        )
        item_id = cur.fetchone()[0]
    else:
        if not conn.execute("SELECT 1 FROM cms_nav_items WHERE id = ?", (item_id,)).fetchone():
            raise ValueError("Navigation item not found.")
        conn.execute(
            """UPDATE cms_nav_items
               SET menu_group=?, parent_id=?, label=?, subtitle=?, page_id=?, external_url=?,
                   sort_order=?, visible=?, open_in_new_tab=?, updated_at=?
               WHERE id = ?""",
            (group, parent_id, label, subtitle, page_id, external_url, sort_order, visible, new_tab, now, item_id),
        )
    conn.commit()
    reset_cache()
    return next(i for i in list_nav(conn) if i["id"] == item_id)


def delete_nav_item(conn, item_id: int) -> None:
    if not conn.execute("SELECT 1 FROM cms_nav_items WHERE id = ?", (item_id,)).fetchone():
        raise ValueError("Navigation item not found.")
    conn.execute("DELETE FROM cms_nav_items WHERE id = ?", (item_id,))
    conn.commit()
    reset_cache()


# ------------------------------------------------------------------ Redirect Manager
def _detect_loop(rules: dict[str, str], source: str, dest: str) -> None:
    if dest.startswith(("http://", "https://")):
        return
    clean_dest = normalize_slug(dest.split("?", 1)[0].split("#", 1)[0])
    if clean_dest == source:
        raise ValueError(f"Self-redirect not allowed ({source} -> {dest}).")
    seen = {source}
    cur = clean_dest
    for _ in range(20):
        if cur in seen:
            raise ValueError(f"Redirect loop detected involving '{cur}'.")
        seen.add(cur)
        nxt = rules.get(cur)
        if not nxt or nxt.startswith(("http://", "https://")):
            break
        cur = normalize_slug(nxt.split("?", 1)[0].split("#", 1)[0])


def list_redirects(conn) -> list[dict[str, Any]]:
    rows = [dict(r) for r in conn.execute("SELECT * FROM seo_redirects ORDER BY id DESC").fetchall()]
    active_map = {r["source_path"]: r["destination_url"] for r in rows if r["enabled"]}
    for r in rows:
        r["enabled"] = bool(r["enabled"])
        dest = r["destination_url"]
        r["chain_target"] = None
        if not dest.startswith(("http://", "https://")):
            dest_clean = normalize_slug(dest.split("?", 1)[0].split("#", 1)[0])
            if dest_clean in active_map and dest_clean != r["source_path"]:
                r["chain_target"] = active_map[dest_clean]
    return rows


def upsert_redirect(conn, body: dict[str, Any], redirect_id: int | None = None) -> dict[str, Any]:
    source = normalize_redirect_source(str(body.get("source_path") or ""))
    dest = validate_destination_url(str(body.get("destination_url") or ""))
    status_code = int(body.get("status_code") or 301)
    if status_code not in (301, 302):
        raise ValueError("Redirect status code must be 301 or 302.")
    enabled = 1 if body.get("enabled", True) else 0
    note = str(body.get("note") or "").strip()[:240]

    dup = conn.execute(
        "SELECT id FROM seo_redirects WHERE source_path = ? AND id != ?",
        (source, redirect_id or -1),
    ).fetchone()
    if dup and redirect_id is not None:
        raise ValueError(f"Duplicate redirect source '{source}' already exists.")

    existing_rules = {
        r["source_path"]: r["destination_url"]
        for r in conn.execute("SELECT id, source_path, destination_url FROM seo_redirects WHERE enabled = 1").fetchall()
        if r["id"] != (redirect_id or -1)
    }
    if enabled:
        _detect_loop(existing_rules, source, dest)

    now = _now()
    if dup and redirect_id is None:
        redirect_id = dup[0]
    if redirect_id is None:
        cur = conn.execute(
            """INSERT INTO seo_redirects (source_path, destination_url, status_code, enabled, hits, note, created_at, updated_at)
               VALUES (?,?,?,?,0,?,?,?) RETURNING id""",
            (source, dest, status_code, enabled, note, now, now),
        )
        redirect_id = cur.fetchone()[0]
    else:
        if not conn.execute("SELECT 1 FROM seo_redirects WHERE id = ?", (redirect_id,)).fetchone():
            raise ValueError("Redirect not found.")
        conn.execute(
            """UPDATE seo_redirects
               SET source_path=?, destination_url=?, status_code=?, enabled=?, note=?, updated_at=?
               WHERE id = ?""",
            (source, dest, status_code, enabled, note, now, redirect_id),
        )
    conn.commit()
    reset_cache()
    return next(r for r in list_redirects(conn) if r["id"] == redirect_id)


def delete_redirect(conn, redirect_id: int) -> None:
    if not conn.execute("SELECT 1 FROM seo_redirects WHERE id = ?", (redirect_id,)).fetchone():
        raise ValueError("Redirect not found.")
    conn.execute("DELETE FROM seo_redirects WHERE id = ?", (redirect_id,))
    conn.commit()
    reset_cache()


def record_redirect_hit(conn, source_path: str) -> None:
    try:
        norm = normalize_slug(source_path).lower()
        conn.execute(
            "UPDATE seo_redirects SET hits = hits + 1, last_hit_at = ? WHERE source_path = ? AND enabled = 1",
            (_now(), norm),
        )
        conn.commit()
    except Exception:  # noqa: BLE001
        pass


# ------------------------------------------------------------------ Sitemap, Robots & Public Bootstrap
# Public feature landing pages: product pages, so they rank and refresh like the other main pages.
FREE_TOOL_PAGES = ("keyword-checker", "fake-job-checker", "ats-checker", "profile-checker")
FEATURE_PAGES = ("ai-resume-job-matching", "ai-resume-tailoring", "job-application-tracker", "recruiter-outreach",
                 "profile-optimizer", "how-it-works", "no-interview-calls")


def get_sitemap_entries(conn) -> list[dict[str, Any]]:
    ensure_seed(conn)
    global_seo = get_global_seo(conn)
    if not global_seo.get("sitemap_enabled", True) or not global_seo.get("default_index", True):
        return []
    base = global_seo["resolved_base_url"]
    rows = conn.execute(
        """SELECT * FROM cms_pages
           WHERE status = 'published' AND is_public = 1 AND robots_index = 1
           ORDER BY (builtin_key IS NULL), id"""
    ).fetchall()
    seen_urls: set[str] = set()
    entries: list[dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        eff = resolve_effective_seo(d, global_seo)
        url = eff["canonical_url"]
        # Skip duplicate URLs or external canonical pointing to a different domain
        if url in seen_urls or (url.startswith("http") and not url.startswith(base)):
            continue
        seen_urls.add(url)
        bkey = d.get("builtin_key")
        prio = 1.0 if bkey == "home" else (0.9 if bkey in ("builder", "score", *FREE_TOOL_PAGES, "blog", "features", "pricing", "chrome-extension", *FEATURE_PAGES) else (0.8 if bkey is None or bkey in ("signup", "about") else 0.4))
        freq = "daily" if bkey == "blog" else ("weekly" if bkey == "home" else ("monthly" if bkey in ("builder", "score", *FREE_TOOL_PAGES, "features", "pricing", "chrome-extension", "about", None, *FEATURE_PAGES) else "yearly"))
        entries.append({
            "url": url,
            "lastModified": d.get("updated_at") or _now(),
            "changeFrequency": freq,
            "priority": prio,
            "slug": d["slug"],
            "title": d["title"],
        })

    # Also include published, indexable Blog & Latest News posts
    from . import cms_blog

    post_rows = conn.execute(
        """SELECT * FROM cms_posts
           WHERE status = 'published' AND robots_index = 1
           ORDER BY COALESCE(published_at, updated_at) DESC, id DESC"""
    ).fetchall()
    for r in post_rows:
        p = dict(r)
        if not cms_blog.is_live(p):  # scheduled for later: not in the sitemap until it goes live
            continue
        eff = cms_blog.resolve_post_seo(p, global_seo)
        url = eff["canonical_url"]
        if url in seen_urls or (url.startswith("http") and not url.startswith(base)):
            continue
        seen_urls.add(url)
        entries.append({
            "url": url,
            "lastModified": p.get("updated_at") or p.get("published_at") or _now(),
            "changeFrequency": "daily" if p.get("post_type") == "news" else "weekly",
            "priority": 0.85 if p.get("featured") else 0.8,
            "slug": f"/blog/{p['slug']}",
            "title": p["title"],
        })

    # Talent pages whose owners chose to be listed by search engines (agent/talent.py).
    from . import talent

    entries += [e for e in talent.sitemap_entries(conn, base) if e["url"] not in seen_urls]

    # Author pages with at least one live post.
    for a in cms_blog.author_sitemap_entries(conn, global_seo):
        if a["url"] not in seen_urls:
            seen_urls.add(a["url"])
            entries.append(a)
    return entries


def get_robots_config(conn) -> dict[str, Any]:
    global_seo = get_global_seo(conn)
    base = global_seo["resolved_base_url"]
    return {
        "base_url": base,
        "sitemap_url": f"{base}/sitemap.xml" if global_seo.get("sitemap_enabled", True) else None,
        "allow": ["/", "/features", "/pricing", "/chrome-extension", "/about", "/careers", "/blog", "/guides", "/resume-builder", "/resume-score", "/contact", "/privacy", "/terms", "/refund-policy", "/security", "/status", "/signup", "/how-it-works", "/why-no-interview-calls", "/naukri-auto-apply", "/linkedin-easy-apply-autofill", "/best-ai-job-search-tools-india", "/ai-resume-job-matching", "/ai-resume-tailoring", "/job-application-tracker", "/recruiter-outreach", "/profile-optimizer", "/talent/", "/authors/", "/jobs-in", "/resume-keyword-checker", "/fake-job-checker", "/ats-resume-checker", "/resume-bullet-checker", "/resume-length-checker", "/naukri-profile-checker", "/fresher-resume-checker", "/linkedin-profile-checker", "/llms.txt", "/llms-full.txt"],
        "disallow": list(PROTECTED_ROBOTS_DISALLOW),
        "custom_rules": global_seo.get("robots_custom_rules") or "",
    }


def get_public_bootstrap(conn) -> dict[str, Any]:
    scope = db.scope()
    now_mono = time.monotonic()
    with _CACHE_LOCK:
        hit = _BOOTSTRAP_CACHE.get(scope)
        if hit and now_mono < hit[0]:
            return hit[1]

    # Separate lock so reset_cache() (which only takes _CACHE_LOCK) can never deadlock during rebuild.
    with _REBUILD_LOCK:
        now_mono = time.monotonic()
        with _CACHE_LOCK:
            hit = _BOOTSTRAP_CACHE.get(scope)
            if hit and now_mono < hit[0]:
                return hit[1]
            ver = _CACHE_VERSION

        ensure_seed(conn)
        global_seo = get_global_seo(conn)
        nav_items = list_nav(conn, public_only=True)
        pages = list_pages(conn)
        redirects = [
            {"source_path": r["source_path"], "destination_url": r["destination_url"], "status_code": r["status_code"]}
            for r in list_redirects(conn)
            if r["enabled"]
        ]

        public_global = {
            "brand_name": global_seo["brand_name"],
            "resolved_base_url": global_seo["resolved_base_url"],
            "default_title": global_seo["default_title"],
            "default_description": global_seo["default_description"],
            "default_og_image": global_seo["default_og_image"],
            "default_og_image_alt": global_seo["default_og_image_alt"],
            "default_language": global_seo["default_language"],
            "default_index": global_seo["default_index"],
            "default_follow": global_seo["default_follow"],
            "google_verification": global_seo["google_verification"],
            "bing_verification": global_seo["bing_verification"],
            "indexnow_key": global_seo.get("indexnow_key", ""),
            "ga4_measurement_id": global_seo["ga4_measurement_id"],
            "gtm_container_id": global_seo["gtm_container_id"],
            "clarity_project_id": global_seo["clarity_project_id"],
            "cookie_consent_required": bool(global_seo.get("cookie_consent_required", True)),
            "ga4_respect_consent": bool(global_seo.get("ga4_respect_consent", True)),
            "organization_graph": build_organization_graph(global_seo),
            # brand colour variant chosen in Admin (riso | slate | forest; "" = the site's .env default)
            "brand_palette": str(db.get_setting(conn, "brand_palette") or ""),
        }

        payload = {
            "global": public_global,
            "nav": nav_items,
            "pages": [
                {
                    "id": p["id"],
                    "slug": p["slug"],
                    "builtin_key": p["builtin_key"],
                    "title": p["title"],
                    "status": p["status"],
                    "is_public": p["is_public"],
                    "effective_seo": p["effective_seo"],
                    "structured_data": p["structured_data"],
                }
                for p in pages
                if p["status"] == "published" and p["is_public"]
            ],
            "redirects": redirects,
            "sitemap": get_sitemap_entries(conn),
            "robots": get_robots_config(conn),
        }
        with _CACHE_LOCK:
            if _CACHE_VERSION == ver:
                _BOOTSTRAP_CACHE[scope] = (time.monotonic() + _CACHE_TTL, payload)
        return payload


def get_middleware_bootstrap(conn) -> dict[str, Any]:
    """Minimal payload for Next.js middleware (only active redirects and published public slugs)."""
    scope = db.scope()
    now_mono = time.monotonic()
    with _CACHE_LOCK:
        hit = _MW_BOOTSTRAP_CACHE.get(scope)
        if hit and now_mono < hit[0]:
            return hit[1]

    with _MW_REBUILD_LOCK:
        now_mono = time.monotonic()
        with _CACHE_LOCK:
            hit = _MW_BOOTSTRAP_CACHE.get(scope)
            if hit and now_mono < hit[0]:
                return hit[1]
            ver = _CACHE_VERSION

        ensure_seed(conn)
        redirects = [
            {"source_path": r["source_path"], "destination_url": r["destination_url"], "status_code": r["status_code"]}
            for r in list_redirects(conn)
            if r["enabled"]
        ]
        slugs = [
            r["slug"]
            for r in conn.execute(
                "SELECT slug FROM cms_pages WHERE status = 'published' AND is_public = 1"
            ).fetchall()
        ]
        payload = {"redirects": redirects, "slugs": slugs}
        with _CACHE_LOCK:
            if _CACHE_VERSION == ver:
                _MW_BOOTSTRAP_CACHE[scope] = (time.monotonic() + _CACHE_TTL, payload)
        return payload
