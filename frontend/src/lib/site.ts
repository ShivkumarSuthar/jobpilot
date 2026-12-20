/* Brand and site facts in one place: metadata, sitemap, structured data, emails and legal pages read these. */
export const SITE = {
  name: "ApplyAlter",
  tagline: "AI-powered job assistant & Chrome extension for India",
  description:
    "ApplyAlter is an AI-powered job search assistant for India, on the web and in Chrome: fresh matching jobs every morning, an honest tailored resume per job, recruiter contacts, form autofill and a tracker. You decide and press Submit.",
  keywords: [
    "no interview calls after applying",
    "job search India",
    "ATS resume checker",
    "resume keyword checker",
    "LinkedIn profile checker",
    "job matching",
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

/** Official public social profiles for footer navigation, Organization schema (sameAs) & llms.txt. */
export const SOCIAL_LINKS = [
  { label: "X", href: "https://x.com/applyalter" },
  { label: "Instagram", href: "https://www.instagram.com/applyalter.jobs/" },
  { label: "LinkedIn", href: "https://www.linkedin.com/company/applyalter/" },
  { label: "Product Hunt", href: "https://www.producthunt.com/@applyalter" },
] as const;
