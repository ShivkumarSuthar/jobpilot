/* Brand and site facts in one place: metadata, sitemap, structured data, emails and legal pages read these. */
export const SITE = {
  name: "ApplyAlter",
  tagline: "AI job search that tailors your resume and finds the recruiter",
  description:
    "ApplyAlter finds jobs from many sources, shows how well each one fits your resume, tailors your resume and cover letter to it, and finds the recruiters and alumni to contact. You apply yourself; nothing is sent on your behalf.",
  keywords: [
    "job search India",
    "AI job matching",
    "resume tailoring",
    "tailored resume",
    "cover letter generator",
    "recruiter finder",
    "job tracker",
    "fake job check",
    "resume score",
    "fresher jobs India",
    "naukri alternative",
    "job application tracker",
  ],
  email: "",
} as const;

/** Public address of the site. Set NEXT_PUBLIC_SITE_URL in the frontend environment for the live domain. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/+$/, "");

/** Official Chrome Web Store listing URL (overrideable via NEXT_PUBLIC_CHROME_STORE_URL). */
export const CHROME_STORE_URL = (
  process.env.NEXT_PUBLIC_CHROME_STORE_URL ||
  "https://chromewebstore.google.com/detail/applyalter-job-applicatio/lgfkijbljdmajelfafnemcppihnonhfm"
).trim();
