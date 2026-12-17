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
      { label: "Naukri", us: "Reads Naukri jobs and fills Naukri forms", them: "Does not apply on Naukri (stated on its site)" },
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
];

export const COMPARE_BY_SLUG = Object.fromEntries(COMPARE_PAGES.map((p) => [p.slug, p]));
