/* Comparison pages (/compare/<slug>). Facts about other products are only what their own public pages said on
   `checked`; re-check before changing a page and update `checked`. Never guess a competitor's price or feature:
   leave the row out instead. Our own prices come from the live billing config on the page itself. */

export type CompareRow = { label: string; us: string; them: string };

export type ComparePage = {
  slug: string;
  name: string;           // the other product (or category)
  title: string;          // <title>, about 60 characters
  description: string;    // meta description, about 155 characters
  h1: string;
  intro: string;
  checked: string;        // "15 Dec 2026"
  source?: string;        // their site, for the reader to verify
  rows: CompareRow[];
  theyAreBetter: string[];
  weAreBetter: string[];
  pickThem: string;
  pickUs: string;
  faqs: { q: string; a: string }[];
};

export const COMPARE_PAGES: ComparePage[] = [
  {
    slug: "autoapplymax",
    name: "AutoApplyMax",
    title: "ApplyAlter vs AutoApplyMax: Honest Comparison (India)",
    description:
      "ApplyAlter vs AutoApplyMax for job seekers in India: auto-apply vs reviewed applications, Naukri support, resume scoring and pricing, side by side.",
    h1: "ApplyAlter vs AutoApplyMax",
    intro:
      "Both are Chrome extensions that speed up job applications. AutoApplyMax auto-applies on LinkedIn Easy Apply and is built mainly for the US, Canada and UK. ApplyAlter is built for India: it fills the form and you press Submit.",
    checked: "15 Dec 2026",
    source: "https://www.autoapplymax.com",
    rows: [
      { label: "Built for", us: "Job seekers in India", them: "Mainly US, Canada and UK; 7 languages" },
      { label: "Auto-apply", us: "No. It fills the form; you check it and press Submit", them: "Yes, on LinkedIn Easy Apply; autofill elsewhere" },
      { label: "Naukri", us: "Scores Naukri jobs and helps put your tailored resume on your Naukri profile", them: "Does not apply on Naukri (stated on its site)" },
      { label: "Resume score", us: "Compared with real job posts in India for your role", them: "Fixed rules and word lists (same score every time)" },
      { label: "Tailored resume", us: "Only from facts in your resume; edit every line", them: "AI rewrite tailored to a job description" },
      { label: "Daily job matches", us: "Fresh, scam-checked jobs in India every morning", them: "Personalised job picks" },
      { label: "Pricing model", us: "Pay once for Sparks in ₹; nothing renews", them: "Monthly plans or a one-time lifetime plan" },
      { label: "Paid plans", us: "See the prices below", them: "Premium ₹299/mo or ₹2,999 lifetime; Unlimited ₹999/mo or ₹5,999 lifetime" },
      { label: "Free plan", us: "Free Sparks on signup, form filling and tracker free", them: "1 AI credit a month, autofill, tracker" },
    ],
    theyAreBetter: [
      "You want volume: it can auto-apply on LinkedIn Easy Apply while you do other things.",
      "You apply outside India, or want the interface in French, German, Spanish and more.",
      "You like a one-time lifetime plan.",
    ],
    weAreBetter: [
      "You apply in India, on Naukri, LinkedIn and company career pages.",
      "You want fewer, better applications that recruiters actually read, without auto-apply risks on your account.",
      "You want your resume scored against what Indian employers ask for your role right now.",
      "You prefer paying once in ₹ for what you use, with no subscription.",
    ],
    pickThem: "Pick AutoApplyMax if you want LinkedIn auto-apply at volume, mostly for jobs outside India.",
    pickUs: "Pick ApplyAlter if you are job hunting in India and want each application tailored, checked and sent by you.",
    faqs: [
      {
        q: "Is ApplyAlter an AutoApplyMax alternative?",
        a: "Yes, for job seekers in India. Both speed up applications from a Chrome extension. ApplyAlter adds Naukri support and India-based resume scoring, and it never submits for you.",
      },
      {
        q: "Why doesn't ApplyAlter auto-apply?",
        a: "Mass applications get ignored by recruiters, and LinkedIn's user agreement does not allow bots or automated activity on the site. ApplyAlter does everything up to the Submit button instead.",
      },
      {
        q: "Which is cheaper?",
        a: "It depends on how you apply. AutoApplyMax sells monthly and lifetime plans. ApplyAlter sells one-time Spark packs in ₹, and form filling, tracking and daily matches are free. The table shows both.",
      },
    ],
  },
  {
    slug: "auto-apply-tools",
    name: "auto-apply bots",
    title: "Auto Apply Job Bots vs ApplyAlter: What Works in India",
    description:
      "Auto-apply bots send hundreds of applications for you. Here's why that rarely gets interview calls in India, the account risks, and what to use instead.",
    h1: "Auto-apply job bots vs ApplyAlter",
    intro:
      "Auto-apply tools send applications for you, often hundreds a day. It sounds like a shortcut. In practice, untailored applications rarely get calls, and bots break the rules of the sites they run on.",
    checked: "15 Dec 2026",
    rows: [
      { label: "Who presses Submit", us: "You, after checking the filled form", them: "The bot" },
      { label: "Resume per job", us: "Tailored from your own facts for each job", them: "Usually the same resume for every job" },
      { label: "Applications a day", us: "As many good ones as you choose", them: "Dozens to hundreds" },
      { label: "Account risk", us: "None from automation: you apply yourself", them: "LinkedIn's user agreement does not allow bots" },
      { label: "Job quality", us: "Scam, duplicate and old posts filtered out", them: "Applies to whatever matches a keyword" },
      { label: "Naukri", us: "Supported", them: "Varies by tool" },
    ],
    theyAreBetter: [
      "If your only goal is the number of applications sent, a bot sends more.",
    ],
    weAreBetter: [
      "Each application matches the job, so recruiters actually read it.",
      "You see every form before it goes, so wrong answers never reach an employer.",
      "Your LinkedIn and Naukri accounts stay safe.",
      "Old, duplicate and fee-charging scam posts are filtered out before you spend time on them.",
    ],
    pickThem: "Pick an auto-apply bot only if volume matters more to you than replies, and you accept the account risk.",
    pickUs: "Pick ApplyAlter if you want interview calls: fewer, tailored applications, filled in seconds and sent by you.",
    faqs: [
      {
        q: "Do auto-apply bots work?",
        a: "They send many applications, but untailored ones rarely get calls: recruiters skim in seconds and look for the job's own skills and title. A smaller number of matched applications usually gets more replies.",
      },
      {
        q: "Can LinkedIn ban me for using an auto-apply bot?",
        a: "LinkedIn's user agreement does not allow bots or other automated methods to access the site or send messages, and it can restrict accounts that break it. ApplyAlter runs in your own tab and never submits for you.",
      },
      {
        q: "Is there a safe way to apply faster?",
        a: "Yes: autofill plus your own review. ApplyAlter fills the form and tailors your resume in seconds; you check it and press Submit, so you get speed without automation risk.",
      },
    ],
  },
  {
    slug: "jobhuntassist",
    name: "JobHunt Assist",
    title: "ApplyAlter vs JobHunt Assist: Honest Comparison (India)",
    description:
      "ApplyAlter vs JobHunt Assist for job seekers in India: Chrome extension autofill vs web-only outreach, pay-once Sparks vs monthly plans, and login safety.",
    h1: "ApplyAlter vs JobHunt Assist",
    intro:
      "Both are built for job seekers in India and support Razorpay in ₹. JobHunt Assist is a web-only monthly subscription focused on portal scanning and bulk HR outreach via SMTP. ApplyAlter is a Chrome extension plus web app: it autofills forms in your own tab, never asks for portal passwords, and uses pay-once Sparks.",
    checked: "18 Dec 2026",
    source: "https://jobhuntassist.in",
    rows: [
      { label: "Built for", us: "Job seekers in India", them: "Job seekers in India" },
      { label: "Chrome extension", us: "On the page: LinkedIn, Naukri, Indeed & career sites; autofills forms", them: "No Chrome extension listed (web app only)" },
      { label: "Portal logins", us: "Never asks for your LinkedIn or Naukri password", them: "Stores LinkedIn and Naukri logins encrypted (stated in its FAQ)" },
      { label: "HR outreach", us: "Recruiter & alumni search, verified email finder, send via Gmail", them: "AI cold HR emails sent via your SMTP account (20–100/day on paid plans)" },
      { label: "Tailored resume", us: "Only from facts in your resume; edit every line; ATS PDF", them: "AI resume builder & per-job tailoring with keyword injection" },
      { label: "Free tools & prep", us: "Free ATS, keyword, bullet, length, profile & fake-job checkers; tracker", them: "1 free resume check/mo; salary negotiation AI, HTML portfolio & voice mock interview on paid plans" },
      { label: "Pricing model", us: "Pay once for Sparks in ₹; nothing renews", them: "Monthly subscription (cancel anytime)" },
      { label: "Paid plans", us: "See the prices below", them: "Seeker ₹499/mo; Pro ₹999/mo" },
      { label: "Free plan", us: "Free Sparks on signup, daily matches, form filling & tracker free", them: "1 resume analysis & 10 job scans/month; builder, tailoring & outreach on paid plans" },
    ],
    theyAreBetter: [
      "You want bulk cold HR email outreach sent through your own SMTP account (20 to 100 emails a day on paid plans).",
      "You want a built-in salary negotiation assistant, a static HTML portfolio generator, or voice mock interviews on a paid plan.",
      "You prefer a flat monthly plan instead of per-action Spark credits.",
    ],
    weAreBetter: [
      "You want a Chrome extension that scores jobs beside the post (Naukri included) and autofills Workday, Greenhouse, Lever and LinkedIn application forms.",
      "You prefer a tool that never asks for or stores your LinkedIn or Naukri login credentials.",
      "You want a tailored resume built strictly from facts already in your resume.",
      "You prefer paying once in ₹ for Sparks that never auto-renew, with free daily matches, tracker and form filling.",
    ],
    pickThem: "Pick JobHunt Assist if you want a web-only monthly plan focused on bulk SMTP HR outreach, salary negotiation scripts, and a static portfolio generator.",
    pickUs: "Pick ApplyAlter if you want a Chrome extension that tailors your resume from your own facts, autofills job forms without portal passwords, and lets you pay once in ₹.",
    faqs: [
      {
        q: "Is ApplyAlter a JobHunt Assist alternative?",
        a: "Yes, for job seekers in India. Both offer resume tailoring, job matching and recruiter outreach. ApplyAlter adds a Chrome extension for application form autofill, never asks for your LinkedIn or Naukri passwords, and charges per-use Sparks instead of a monthly subscription.",
      },
      {
        q: "Why doesn't ApplyAlter ask for my LinkedIn or Naukri password?",
        a: "Many job seekers prefer not to share their LinkedIn or Naukri login credentials with a third-party service. ApplyAlter runs in your own browser tab via the Chrome extension and gathers daily jobs from public company career pages, job APIs and job-alert emails you forward.",
      },
      {
        q: "Which pricing model costs less?",
        a: "If you apply steadily over a couple of months without high daily email volume, ApplyAlter's one-time Spark packs (plus free daily matches, tracker and autofill) usually cost less than ₹499–₹999 every month. If you send up to 100 cold emails a day via SMTP, a flat monthly plan may suit you better.",
      },
    ],
  },
  {
    slug: "myjobb",
    name: "myjobb",
    title: "ApplyAlter vs myjobb: Honest Comparison for India",
    description:
      "ApplyAlter vs myjobb for job seekers in India: an agent that applies for you vs an AI-powered assistant where you press Submit, LinkedIn and pricing.",
    h1: "ApplyAlter vs myjobb",
    intro:
      "Both are built for job seekers in India, with tailored resumes and job matching. myjobb is an AI job agent that fills in and submits applications for you on Naukri and other boards. ApplyAlter is an AI-powered assistant: it finds, scores, tailors and fills, and you check every application and press Submit.",
    checked: "20 Dec 2026",
    source: "https://myjobb.ai",
    rows: [
      { label: "Built for", us: "Job seekers in India", them: "Job seekers in India" },
      { label: "Who presses Submit", us: "You, after checking the filled form", them: "myjobb: it submits to strong matches each morning (stated on its store listing)" },
      { label: "LinkedIn", us: "Fit score, tailored resume and Easy Apply filling beside the job", them: "Does not apply on LinkedIn (stated on its site)" },
      { label: "Naukri and other boards", us: "Naukri, Indeed, company career sites, Workday, Greenhouse, Lever", them: "Naukri, Workday, Greenhouse, Ashby, Hirist, Instahyre, IIM Jobs, Foundit" },
      { label: "Your board logins", us: "Works in your own tab; never asks for or keeps portal logins", them: "Its extension keeps your board logins alive to apply (stated on its store listing)" },
      { label: "Tailored resume", us: "Only from facts in your resume; edit every line; ATS PDF", them: "Tailored resume per application, without inventing experience; you approve each one" },
      { label: "Recruiters and referrals", us: "Recruiter and alumni search, verified email finder, note to copy", them: "Referral finder and cold email outreach on the Max plan" },
      { label: "Pricing model", us: "Pay once for Sparks in ₹ per action; nothing renews", them: "Prepaid monthly or quarterly plans in ₹; never auto-renew" },
      { label: "Paid plans", us: "See the prices below", them: "Pro ₹999/month (₹2,398/quarter); Max ₹1,999/month (₹4,798/quarter)" },
      { label: "Free", us: "Free Sparks on signup; form filling, tracker and free checkers cost nothing", them: "First 10 applications free (its pricing page says there is no free tier)" },
    ],
    theyAreBetter: [
      "You want applications sent for you every morning without opening each job.",
      "You apply mostly on Naukri, Hirist, Instahyre, IIM Jobs or Foundit and want volume there.",
      "You want a flat monthly or quarterly plan instead of paying per action.",
    ],
    weAreBetter: [
      "You want to read every application before it goes, so wrong answers never reach an employer.",
      "You apply on LinkedIn as well as Naukri and company career sites.",
      "You'd rather not have a tool keep your job board logins to act on your accounts.",
      "You apply in bursts and prefer paying only for what you use, with form filling and tracking free.",
    ],
    pickThem: "Pick myjobb if you want an agent that applies for you on Naukri and similar boards, on a monthly or quarterly plan.",
    pickUs: "Pick ApplyAlter if you want an AI-powered assistant that does the slow work, including on LinkedIn, while you check and submit every application.",
    faqs: [
      {
        q: "Is ApplyAlter a myjobb alternative?",
        a: "Yes, for job seekers in India who want to stay in control. Both tailor your resume and match jobs. myjobb submits applications for you; ApplyAlter fills the form and you press Submit, and it also works beside LinkedIn jobs.",
      },
      {
        q: "Does ApplyAlter apply on Naukri for me?",
        a: "No. It scores Naukri jobs, tailors your resume, helps put it on your Naukri profile (which Naukri applies with) and tracks the job. You press Apply.",
      },
      {
        q: "Which costs less?",
        a: "myjobb's paid plans start at ₹999 a month (or ₹2,398 a quarter). ApplyAlter charges Sparks per AI-powered action, and form filling, tracking and the free checkers cost nothing. If you apply in bursts, paying per action is usually cheaper; if you want daily applications sent for you, a plan may suit you better.",
      },
    ],
  },
  {
    slug: "simplify",
    name: "Simplify",
    title: "ApplyAlter vs Simplify: Which Is Better in India?",
    description:
      "ApplyAlter vs Simplify Copilot for job seekers in India: Naukri and LinkedIn support, honest tailored resumes, daily matches in India and autofill.",
    h1: "ApplyAlter vs Simplify",
    intro:
      "Simplify is a popular free autofill extension with a job tracker, AI resumes and a paid Autopilot that submits on company career sites. Its job matches cover several countries, India included; we found no mention of Naukri. ApplyAlter is built only for job seekers in India: Naukri and LinkedIn support, CTC and notice period on forms, and you always press Submit.",
    checked: "27 Dec 2026",
    source: "https://simplify.jobs",
    rows: [
      { label: "Built for", us: "Job seekers in India", them: "Job seekers in the US, India and other listed countries; company career sites and ATS forms (Workday, iCIMS, Taleo...)" },
      { label: "Naukri", us: "Fit score, tailored resume onto your Naukri profile, profile check", them: "Not mentioned on its site or store listing" },
      { label: "Who presses Submit", us: "You, after checking the filled form", them: "You with Copilot; Autopilot submits jobs you select (one credit each)" },
      { label: "Autofill", us: "Free from your saved details; AI answers to new questions use Sparks", them: "Free, with no limit on applications autofilled (stated on its store listing)" },
      { label: "Tailored resume", us: "Only from facts in your resume; edit every line; ATS PDF", them: "Tailored ATS resumes and cover letters; never adds skills you don't have" },
      { label: "Job matches", us: "Fresh, scam-checked jobs in India every morning", them: "Recommended openings indexed from company career pages" },
      { label: "Recruiters", us: "Recruiter and alumni search, verified email finder, note to copy", them: "Meet people at target companies; tracks referrals" },
      { label: "Free", us: "Free Sparks on signup; form filling, tracker and free checkers cost nothing", them: "Search, matches, Copilot autofill, tracker and resume builder free" },
    ],
    theyAreBetter: [
      "You apply mostly to US or global company career sites, where Simplify's large user base and form coverage shine.",
      "You want unlimited free autofill and a free tracker, and rarely need AI help.",
      "You want a paid option that submits applications for jobs you pick.",
    ],
    weAreBetter: [
      "You job hunt in India and want fresh matches from Indian employers every morning.",
      "You apply on Naukri and LinkedIn as well as company career sites.",
      "You want your resume scored against what employers in India ask for your role.",
      "You want every application checked by you before it goes, with no auto-submit.",
    ],
    pickThem: "Pick Simplify if you apply mainly to US or global company career sites and want free unlimited autofill.",
    pickUs: "Pick ApplyAlter if you are job hunting in India, on Naukri, LinkedIn and Indian company sites, and want AI-powered help with every application you send.",
    faqs: [
      {
        q: "Is ApplyAlter a Simplify alternative for India?",
        a: "Yes. Both autofill applications, track jobs and tailor resumes. Simplify's matches cover India too. ApplyAlter adds Naukri support, CTC and notice period on forms, and resume scoring against Indian job posts.",
      },
      {
        q: "Does Simplify work on Naukri?",
        a: "Simplify's site and Chrome Web Store listing don't mention Naukri; they list company career sites and ATS forms such as Workday, iCIMS and Taleo. Try it on the sites you use.",
      },
      {
        q: "Is Simplify free?",
        a: "Its site says search, matches, Copilot autofill and the tracker are free, with paid Simplify+ features and Autopilot credits. ApplyAlter's form filling and tracker are free too; AI-powered actions use Sparks, and new accounts get free Sparks.",
      },
    ],
  },
  {
    slug: "jobright",
    name: "Jobright",
    title: "ApplyAlter vs Jobright: Honest Comparison for India",
    description:
      "ApplyAlter vs Jobright for job seekers in India: job matches in India vs the US, Naukri support, honest tailored resumes, referrals and autofill compared.",
    h1: "ApplyAlter vs Jobright",
    intro:
      "Jobright is an AI job search copilot with job matches, tailored resumes, insider referrals and autofill, focused on the US (its job search defaults to the United States and it lists H1B jobs). ApplyAlter does the same kind of work for job seekers in India, on Naukri, LinkedIn and Indian company sites.",
    checked: "20 Dec 2026",
    source: "https://jobright.ai",
    rows: [
      { label: "Built for", us: "Job seekers in India", them: "Mainly the US: job search defaults to the United States; H1B jobs" },
      { label: "Naukri", us: "Fit score, tailored resume onto your Naukri profile, profile check", them: "Not mentioned on its home page" },
      { label: "Job matches", us: "Fresh, scam-checked jobs in India every morning", them: "Personalized matches from millions of jobs" },
      { label: "Tailored resume", us: "Only from facts in your resume; edit every line; ATS PDF", them: "Job-specific tailored resume that passes ATS" },
      { label: "Autofill", us: "Fills forms beside the job; you press Submit", them: "1-click application autofill across major ATS platforms" },
      { label: "Referrals", us: "Recruiter and alumni search, verified email finder, note to copy", them: "Recommended insider connections and referrals" },
      { label: "Pricing", us: "See the prices below", them: "Job-seeker prices not stated on its home page" },
    ],
    theyAreBetter: [
      "You are job hunting in the US, including H1B jobs.",
      "You want a very large job pool across US employers.",
    ],
    weAreBetter: [
      "You job hunt in India and want matches from Indian employers, not a US feed.",
      "You apply on Naukri as well as LinkedIn and company career sites.",
      "You want your resume scored against what employers in India ask for your role.",
      "You want prices in ₹, paid once per action, with form filling and tracking free.",
    ],
    pickThem: "Pick Jobright if you are job hunting in the US.",
    pickUs: "Pick ApplyAlter if you are job hunting in India and want AI-powered help on Naukri, LinkedIn and Indian company sites, with you pressing Submit.",
    faqs: [
      {
        q: "Is ApplyAlter a Jobright alternative for India?",
        a: "Yes. Both match jobs, tailor resumes, suggest people to contact and autofill applications. ApplyAlter is built for India: matches from Indian employers, Naukri support and prices in ₹.",
      },
      {
        q: "Does Jobright work in India?",
        a: "Its home page centres on the US: the job search defaults to the United States and it highlights H1B jobs. Check its regions FAQ for the latest coverage.",
      },
      {
        q: "Which is cheaper?",
        a: "Jobright doesn't list job-seeker prices on its home page. ApplyAlter charges Sparks per AI-powered action in ₹, and form filling, tracking and the free checkers cost nothing.",
      },
    ],
  },
];

export const COMPARE_BY_SLUG = Object.fromEntries(COMPARE_PAGES.map((p) => [p.slug, p]));
