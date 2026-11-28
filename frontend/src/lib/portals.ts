/* Every place jobs are posted, so nothing is missed. Search links were checked live on 27 Nov 2026
   (sites that block bots answer 403 to scripts but open normally in a browser). Where a site's search URL
   could not be confirmed, only its home page is linked: better than a link that silently drops the search.

   coverage = how much of this site ApplyAlter already brings in on its own:
     "in"     fetched directly
     "partly" some jobs arrive through Google Jobs (JSearch), roughly 10 a day or fewer
     "no"     not fetched: check it yourself
   Keep this in sync with backend/agent/sources.py when sources change. */

export type Coverage = "in" | "partly" | "no";

export type Portal = {
  id: string;
  name: string;
  home: string;
  note: string;
  coverage: Coverage;
  /** kw and city are already trimmed; city is "" for "anywhere / remote". */
  search?: (kw: string, city: string) => string;
};

export type PortalGroup = { id: string; title: string; hint: string; portals: Portal[] };

const enc = encodeURIComponent;
/** "Full Stack" -> "full-stack" for sites that put the search in the path. */
export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const inCity = (kw: string, city: string) => `${slug(kw)}-jobs${city ? `-in-${slug(city)}` : ""}`;

export const PORTAL_GROUPS: PortalGroup[] = [
  {
    id: "portals",
    title: "Big job portals",
    hint: "Most Indian jobs are posted here. Naukri isn't fetched at all, so check it daily.",
    portals: [
      {
        id: "naukri", name: "Naukri", home: "https://www.naukri.com", coverage: "no",
        note: "India's biggest portal. No public API, so ApplyAlter can't fetch it.",
        search: (kw, city) => `https://www.naukri.com/${inCity(kw, city)}`,
      },
      {
        id: "linkedin", name: "LinkedIn Jobs", home: "https://www.linkedin.com/jobs", coverage: "partly",
        note: "Opens jobs from the last 24 hours. Only about 10 a day reach ApplyAlter.",
        search: (kw, city) =>
          `https://www.linkedin.com/jobs/search/?keywords=${enc(kw)}&location=${enc(city || "India")}&f_TPR=r86400`,
      },
      {
        id: "indeed", name: "Indeed", home: "https://in.indeed.com", coverage: "partly",
        note: "Opens jobs from the last day.",
        search: (kw, city) => `https://in.indeed.com/jobs?q=${enc(kw)}&l=${enc(city)}&fromage=1`,
      },
      {
        id: "shine", name: "Shine", home: "https://www.shine.com", coverage: "partly",
        note: "Some arrive through Google Jobs.",
        search: (kw, city) => `https://www.shine.com/job-search/${inCity(kw, city)}`,
      },
      {
        id: "foundit", name: "Foundit (Monster)", home: "https://www.foundit.in", coverage: "partly",
        note: "Formerly Monster India.",
        search: (kw, city) => `https://www.foundit.in/srp/results?query=${enc(kw)}&locations=${enc(city)}`,
      },
      {
        id: "glassdoor", name: "Glassdoor", home: "https://www.glassdoor.co.in/Job/index.htm", coverage: "partly",
        note: "Also useful for company reviews and salaries.",
      },
      {
        id: "timesjobs", name: "TimesJobs", home: "https://www.timesjobs.com", coverage: "no",
        note: "Not fetched.",
        search: (kw, city) =>
          `https://www.timesjobs.com/candidate/job-search.html?searchType=personalizedSearch&from=submit&txtKeywords=${enc(kw)}&txtLocation=${enc(city)}`,
      },
      {
        id: "simplyhired", name: "SimplyHired", home: "https://www.simplyhired.co.in", coverage: "partly",
        note: "Some arrive through Google Jobs.",
        search: (kw, city) => `https://www.simplyhired.co.in/search?q=${enc(kw)}&l=${enc(city)}`,
      },
      {
        id: "apna", name: "Apna", home: "https://apna.co/jobs", coverage: "partly",
        note: "Large for entry-level and non-tech roles.",
        search: (kw) => `https://apna.co/jobs?text=${enc(kw)}`,
      },
      {
        id: "adzuna", name: "Adzuna", home: "https://www.adzuna.in", coverage: "in",
        note: "Fetched by ApplyAlter (when the Adzuna key is set).",
        search: (kw, city) => `https://www.adzuna.in/search?q=${enc(kw)}&w=${enc(city)}`,
      },
      {
        id: "jooble", name: "Jooble", home: "https://in.jooble.org", coverage: "no",
        note: "Off in ApplyAlter: its API gives no city-level results for India.",
        search: (kw, city) => `https://in.jooble.org/SearchResult?ukw=${enc(kw)}&rgns=${enc(city)}`,
      },
      {
        id: "google", name: "Google Jobs", home: "https://www.google.com/search?q=jobs&udm=8", coverage: "partly",
        note: "Collects jobs from many sites at once. A good last check.",
        search: (kw, city) => `https://www.google.com/search?q=${enc(`${kw} jobs${city ? ` in ${city}` : ""}`)}&udm=8`,
      },
    ],
  },
  {
    id: "tech",
    title: "Tech & startup platforms",
    hint: "Startups and product companies often post here and nowhere else.",
    portals: [
      {
        id: "instahyre", name: "Instahyre", home: "https://www.instahyre.com", coverage: "no",
        note: "Companies contact you. Keep your profile complete. Login needed.",
      },
      {
        id: "cutshort", name: "Cutshort", home: "https://cutshort.io/jobs", coverage: "no",
        note: "Startup tech jobs.",
        search: (kw, city) => `https://cutshort.io/jobs/${inCity(kw, city)}`,
      },
      {
        id: "wellfound", name: "Wellfound (AngelList)", home: "https://wellfound.com/jobs", coverage: "no",
        note: "Startup jobs. If a keyword isn't a known role, it shows all startup jobs in the city.",
        search: (kw, city) =>
          city ? `https://wellfound.com/role/l/${slug(kw)}/${slug(city)}` : `https://wellfound.com/role/r/${slug(kw)}`,
      },
      {
        id: "hirist", name: "Hirist", home: "https://www.hirist.tech", coverage: "no",
        note: "Tech-only job portal.",
        search: (kw, city) => `https://www.hirist.tech/search/${inCity(kw, city)}`,
      },
      {
        id: "hn", name: "Hacker News: Who is hiring", home: "https://news.ycombinator.com/submitted?id=whoishiring",
        coverage: "no", note: "A monthly thread with good startup and remote jobs. Open the latest 'Who is hiring?'.",
      },
      { id: "uplers", name: "Uplers", home: "https://www.uplers.com", coverage: "no", note: "Remote jobs with global companies for Indian talent." },
      { id: "turing", name: "Turing", home: "https://www.turing.com/jobs", coverage: "no", note: "Remote jobs with US companies, after tests." },
    ],
  },
  {
    id: "freshers",
    title: "Freshers, internships & management",
    hint: "For early-career or MBA roles.",
    portals: [
      { id: "internshala", name: "Internshala", home: "https://internshala.com/jobs/", coverage: "no", note: "Internships and fresher jobs." },
      { id: "unstop", name: "Unstop", home: "https://unstop.com/jobs", coverage: "no", note: "Jobs, hiring challenges and hackathons." },
      { id: "freshersworld", name: "Freshersworld", home: "https://www.freshersworld.com/jobs", coverage: "no", note: "Fresher jobs." },
      { id: "iimjobs", name: "iimjobs", home: "https://www.iimjobs.com", coverage: "no", note: "Management and MBA roles." },
    ],
  },
  {
    id: "remote",
    title: "Remote job boards (worldwide)",
    hint: "Most are already in ApplyAlter. Check the others for remote roles.",
    portals: [
      { id: "remotive", name: "Remotive", home: "https://remotive.com/remote-jobs/software-dev", coverage: "in", note: "Fetched by ApplyAlter." },
      {
        id: "remoteok", name: "Remote OK", home: "https://remoteok.com", coverage: "in", note: "Fetched by ApplyAlter.",
        search: (kw) => `https://remoteok.com/remote-${slug(kw)}-jobs`,
      },
      { id: "jobicy", name: "Jobicy", home: "https://jobicy.com", coverage: "in", note: "Fetched by ApplyAlter." },
      { id: "himalayas", name: "Himalayas", home: "https://himalayas.app/jobs", coverage: "in", note: "Fetched by ApplyAlter." },
      {
        id: "wwr", name: "We Work Remotely", home: "https://weworkremotely.com", coverage: "in", note: "Fetched by ApplyAlter.",
        search: (kw) => `https://weworkremotely.com/remote-jobs/search?term=${enc(kw)}`,
      },
      {
        id: "workingnomads", name: "Working Nomads", home: "https://www.workingnomads.com/jobs", coverage: "no",
        note: "Not fetched.", search: (kw) => `https://www.workingnomads.com/remote-${slug(kw)}-jobs`,
      },
    ],
  },
  {
    id: "company",
    title: "Company career sites",
    hint: "Many big companies post only on their own site. These Google searches find those pages.",
    portals: [
      {
        id: "workday", name: "Workday career sites", home: "https://www.google.com/search?q=site%3Amyworkdayjobs.com",
        coverage: "no", note: "Used by many large companies and banks (via Google search).",
        search: (kw, city) => `https://www.google.com/search?q=${enc(`site:myworkdayjobs.com "${kw}" ${city || "India"}`)}`,
      },
      {
        id: "smartrecruiters", name: "SmartRecruiters", home: "https://www.google.com/search?q=site%3Ajobs.smartrecruiters.com",
        coverage: "no", note: "Freshworks, Swiggy and others (via Google search).",
        search: (kw, city) => `https://www.google.com/search?q=${enc(`site:jobs.smartrecruiters.com "${kw}" ${city || "India"}`)}`,
      },
      {
        id: "darwinbox", name: "Darwinbox / Keka career pages", home: "https://www.google.com/search?q=site%3Adarwinbox.in",
        coverage: "no", note: "Common with Indian startups (via Google search).",
        search: (kw, city) =>
          `https://www.google.com/search?q=${enc(`(site:darwinbox.in OR site:keka.com) "${kw}" ${city || "India"}`)}`,
      },
      {
        id: "boards", name: "Greenhouse, Lever & Ashby", home: "https://www.google.com/search?q=site%3Ajob-boards.greenhouse.io",
        coverage: "partly", note: "ApplyAlter fetches 29 companies. This search finds the rest.",
        search: (kw, city) =>
          `https://www.google.com/search?q=${enc(`(site:boards.greenhouse.io OR site:job-boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com) "${kw}" ${city || "India"}`)}`,
      },
    ],
  },
  {
    id: "social",
    title: "Social media & communities",
    hint: "Many jobs appear here first, as 'we're hiring' posts.",
    portals: [
      {
        id: "linkedin-posts", name: "LinkedIn 'hiring' posts", home: "https://www.linkedin.com/feed/", coverage: "no",
        note: "Recruiters' posts from the last 24 hours. Comment or DM fast.",
        search: (kw, city) =>
          `https://www.linkedin.com/search/results/content/?keywords=${enc(`hiring ${kw}${city ? ` ${city}` : ""}`)}&datePosted=${enc('"past-24h"')}&sortBy=${enc('"date_posted"')}`,
      },
      {
        id: "x", name: "X (Twitter)", home: "https://x.com", coverage: "no", note: "Latest 'hiring' tweets. Login needed.",
        search: (kw, city) => `https://x.com/search?q=${enc(`hiring ${kw}${city ? ` ${city}` : ""}`)}&f=live`,
      },
      {
        id: "reddit", name: "Reddit r/developersIndia", home: "https://www.reddit.com/r/developersIndia/", coverage: "no",
        note: "Hiring threads and referrals.",
        search: (kw) => `https://www.reddit.com/r/developersIndia/search/?q=${enc(`hiring ${kw}`)}&sort=new`,
      },
    ],
  },
  {
    id: "govt",
    title: "Government jobs",
    hint: "Official sites only. Never pay anyone who promises a government job.",
    portals: [
      { id: "ncs", name: "National Career Service", home: "https://www.ncs.gov.in", coverage: "no", note: "Government of India job portal." },
      { id: "upsc", name: "UPSC", home: "https://upsc.gov.in", coverage: "no", note: "Civil services and other central exams." },
      { id: "ssc", name: "SSC", home: "https://ssc.gov.in", coverage: "no", note: "Staff Selection Commission exams." },
    ],
  },
];

export const ALL_PORTALS = PORTAL_GROUPS.flatMap((g) => g.portals);

/** Which of ApplyAlter's own feeds are really running for this user (site has the key and the user has it on).
    "partly" portals reach ApplyAlter only through Google Jobs, Adzuna's own site only through Adzuna. */
export type ActiveFeeds = { jsearch: boolean; adzuna: boolean };

export function effectiveCoverage(p: Portal, active: ActiveFeeds | null): Coverage {
  if (!active) return p.coverage;
  if (p.id === "adzuna") return active.adzuna ? "in" : "no";
  if (p.coverage === "partly" && !active.jsearch) return "no";
  return p.coverage;
}
