/* Every place jobs are posted in India and remote, plus our Precision Search Query & URL builder.
   - Tier "precision": supports full Boolean queries + freshness/work-mode URL filters reliably.
   - Tier "basic": supports clean single keyword + city links only (sending complex Boolean breaks results).
   - Tier "onsite": uses its own portal/profile matching rather than query URL parameters.

   coverage = how much of this site ApplyAlter already brings in automatically:
     "in"     fetched directly
     "partly" some jobs arrive through Google Jobs (JSearch)
     "no"     not fetched: open & use Chrome Extension
   Keep this in sync with backend/agent/sources.py when sources change. */

export type Coverage = "in" | "partly" | "no";
export type PortalTier = "precision" | "basic" | "onsite";
export type SearchMode = "all" | "focused";
export type FreshnessDays = 1 | 7 | 30;
export type WorkMode = "any" | "remote" | "hybrid";

export type Portal = {
  id: string;
  name: string;
  home: string;
  note: string;
  /** What a person finds there, in a few plain words (the line under its name). */
  short: string;
  coverage: Coverage;
  tier: PortalTier;
  /** Monogram + accent hex for clean card badges. */
  logo?: string;
  color?: string;
  /** Google search limited to this site's job pages, for sites without a search URL we can trust. */
  xray?: string;
  /** Plain single-keyword fallback search URL (used by basic links). */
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

/** Naukri's own city slugs (its pages use the older names). */
const NAUKRI_CITY: Record<string, string> = {
  bengaluru: "bangalore",
  gurugram: "gurgaon",
  "new delhi": "delhi",
  "delhi ncr": "delhi-ncr",
  mumbai: "mumbai",
  "navi mumbai": "navi-mumbai",
  thiruvananthapuram: "trivandrum",
  kochi: "cochin",
  mysuru: "mysore",
  vadodara: "baroda",
};
const naukriCity = (city: string) => NAUKRI_CITY[city.trim().toLowerCase()] ?? slug(city);
const naukriPath = (kw: string, city: string) => `${slug(kw)}-jobs${city ? `-in-${naukriCity(city)}` : ""}`;

/** Google's freshness filter (date Google first saw the page, close to the posting date for job pages). */
/** Cities with two names in use: search both so pages written either way are found. */
const CITY_ALSO: Record<string, string> = {
  bengaluru: "Bangalore", bangalore: "Bengaluru", gurugram: "Gurgaon", gurgaon: "Gurugram",
  kochi: "Cochin", cochin: "Kochi", mysuru: "Mysore", mysore: "Mysuru", vadodara: "Baroda",
  thiruvananthapuram: "Trivandrum", puducherry: "Pondicherry",
};
/* Cities whose jobs are often posted under a neighbouring city's name (one job market, several city names).
   Searched together when "nearby areas" is on. Most important first: Google queries take the first few. */
const NEARBY: Record<string, string[]> = {
  delhi: ["Gurgaon", "Noida", "Ghaziabad", "Faridabad"], "new delhi": ["Gurgaon", "Noida", "Ghaziabad", "Faridabad"],
  "delhi ncr": ["Delhi", "Gurgaon", "Noida", "Ghaziabad"], ncr: ["Delhi", "Gurgaon", "Noida", "Ghaziabad"],
  gurgaon: ["Delhi", "Noida", "Faridabad"], gurugram: ["Delhi", "Noida", "Faridabad"],
  noida: ["Delhi", "Greater Noida", "Ghaziabad", "Gurgaon"], "greater noida": ["Noida", "Delhi", "Ghaziabad"],
  ghaziabad: ["Noida", "Delhi"], faridabad: ["Delhi", "Gurgaon"],
  mumbai: ["Navi Mumbai", "Thane"], "navi mumbai": ["Mumbai", "Thane"], thane: ["Mumbai", "Navi Mumbai"],
  pune: ["Pimpri-Chinchwad"], "pimpri-chinchwad": ["Pune"],
  hyderabad: ["Secunderabad"], secunderabad: ["Hyderabad"],
  chandigarh: ["Mohali", "Panchkula"], mohali: ["Chandigarh", "Panchkula"], panchkula: ["Chandigarh", "Mohali"],
  ahmedabad: ["Gandhinagar"], gandhinagar: ["Ahmedabad"],
  kolkata: ["Howrah"], kochi: ["Ernakulam"], cochin: ["Ernakulam"],
};
/** The neighbouring cities searched with `city` (empty when it has none). */
export const nearbyOf = (city: string): string[] => NEARBY[city.trim().toLowerCase()] ?? [];

/** A city for a Google query: "Pune", or ("Bengaluru" OR "Bangalore"), plus extra places to OR in. */
const googlePlace = (city: string, extra: string[] = []) => {
  const names = [city, CITY_ALSO[city.trim().toLowerCase()], ...extra].filter(Boolean) as string[];
  return names.length === 1 ? `"${names[0]}"` : `(${names.map((n) => `"${n}"`).join(" OR ")})`;
};

const googleAge = (days: number) => (days <= 1 ? "qdr:d" : days <= 7 ? "qdr:w" : "qdr:m");
/** Google reads only the first 32 words of a query; count the way it does (operators and OR included). */
const googleWords = (q: string) => q.replace(/[()]/g, " ").split(/\s+/).filter(Boolean).length;
const GOOGLE_MAX_WORDS = 32;
/** "-word" / -"two words", optionally limited to the title ("-intitle:senior" on Google, "-title:senior" on Indeed). */
const minusTerm = (e: string, field = "") => {
  const clean = e.replace(/"/g, "").trim();
  return `-${field}${/\s/.test(clean) ? `"${clean}"` : clean}`;
};

/** A Google query that fits in 32 words: drops exclusions first (last = least important), then skills, then
    titles. `excludes` are ready tokens such as -intitle:senior. */
export function fitGoogleQuery(site: string, terms: string[], skills: string[], place: string, excludes: string[]): string {
  let t = terms.slice(0, 5);
  const s = [...skills];
  const e = [...excludes];
  for (;;) {
    const q = [
      site,
      `(${t.map(qTerm).join(" OR ")})`,
      s.length ? `(${s.map(qTerm).join(" OR ")})` : "",
      place,
      e.join(" "),
    ]
      .filter(Boolean)
      .join(" ");
    if (googleWords(q) <= GOOGLE_MAX_WORDS) return q;
    if (e.length) e.pop();
    else if (s.length) s.pop();
    else if (t.length > 1) t = t.slice(0, -1);
    else return q;
  }
}

const xraySearch = (site: string) => (kw: string, city: string) =>
  `https://www.google.com/search?q=${enc(fitGoogleQuery(site, [kw], [], city ? googlePlace(city) : "", []))}&tbs=qdr:w`;

/** Wellfound only has fixed role pages: map a title to the closest one (checked: frontend-engineer). */
const WELLFOUND_ROLES: [RegExp, string][] = [
  [/full[\s-]?stack|\bmern\b|\bmean\b/i, "full-stack-engineer"],
  [/front[\s-]?end|\breact\b|angular|\bvue|next\.?js|\bui developer/i, "frontend-engineer"],
  [/back[\s-]?end|node|\bjava\b|python|golang|django|spring/i, "backend-engineer"],
  [/devops|site reliability|\bsre\b|platform engineer|cloud engineer/i, "devops-engineer"],
  [/machine learning|\bml\b|\bai engineer/i, "machine-learning-engineer"],
  [/data scien/i, "data-scientist"],
  [/product manager|\bapm\b|product owner/i, "product-manager"],
  [/designer|ui\/ux|\bux\b/i, "product-designer"],
  [/android|\bios\b|flutter|react native|mobile/i, "mobile-engineer"],
];
export const wellfoundRole = (kw: string) => WELLFOUND_ROLES.find(([rx]) => rx.test(kw))?.[1] ?? "software-engineer";

export const PORTAL_GROUPS: PortalGroup[] = [
  {
    id: "portals",
    title: "Big job portals",
    hint: "India's major portals and global aggregators.",
    portals: [
      {
        id: "linkedin",
        name: "LinkedIn Jobs",
        home: "https://www.linkedin.com/jobs",
        coverage: "partly",
        tier: "precision",
        logo: "in",
        color: "#0a66c2",
        note: "Cleanest Boolean search, freshness filter, work mode & date sorting.",
        short: "All your titles, newest first",
        search: (kw, city) =>
          `https://www.linkedin.com/jobs/search/?keywords=${enc(kw)}&location=${enc(city || "India")}&f_TPR=r604800&sortBy=DD`,
      },
      {
        id: "naukri",
        name: "Naukri.com",
        home: "https://www.naukri.com",
        coverage: "no",
        tier: "precision",
        logo: "N",
        color: "#275df5",
        note: "Freshness, experience and WFH filters in the link, plus the titles to paste into Naukri's search box.",
        short: "We copy your titles to paste",
        search: (kw, city) => `https://www.naukri.com/${naukriPath(kw, city)}?jobAge=7`,
      },
      {
        id: "indeed",
        name: "Indeed India",
        home: "https://in.indeed.com",
        coverage: "partly",
        tier: "precision",
        logo: "i",
        color: "#2557a7",
        note: "Supports OR terms, -exclusions, date sorting & freshness (up to 14 days).",
        short: "All your titles, newest first",
        search: (kw, city) => `https://in.indeed.com/jobs?q=${enc(kw)}&l=${enc(city || "India")}&fromage=7&sort=date`,
      },
      {
        id: "google",
        name: "Google Jobs",
        home: "https://www.google.com/search?q=jobs&udm=8",
        coverage: "partly",
        tier: "precision",
        logo: "G",
        color: "#1a73e8",
        note: "Aggregates listings from multiple boards in one view.",
        short: "Many sites in one list",
        search: (kw, city) => `https://www.google.com/search?q=${enc(`${kw} jobs${city ? ` in ${city}` : ""}`)}&udm=8`,
      },
      {
        id: "foundit",
        name: "Foundit (Monster)",
        home: "https://www.foundit.in",
        coverage: "partly",
        tier: "basic",
        logo: "F",
        color: "#6d28d9",
        note: "Accepts basic keyword + city query; use variant chips for broader reach.",
        short: "Jobs across India",
        search: (kw, city) => `https://www.foundit.in/srp/results?query=${enc(kw)}&locations=${enc(city)}`,
      },
      {
        id: "shine",
        name: "Shine",
        home: "https://www.shine.com",
        coverage: "partly",
        tier: "basic",
        logo: "S",
        color: "#ea580c",
        note: "Path-based keyword search (use single-term variant chips).",
        short: "Jobs across India",
        search: (kw, city) => `https://www.shine.com/job-search/${inCity(kw, city)}`,
      },
      {
        id: "timesjobs",
        name: "TimesJobs",
        home: "https://www.timesjobs.com",
        coverage: "no",
        tier: "basic",
        logo: "T",
        color: "#be123c",
        note: "Classic keyword & city search.",
        short: "Jobs across India",
        search: (kw, city) =>
          `https://www.timesjobs.com/candidate/job-search.html?searchType=personalizedSearch&from=submit&txtKeywords=${enc(kw)}&txtLocation=${enc(city)}`,
      },
      {
        id: "apna",
        name: "Apna",
        home: "https://apna.co/jobs",
        coverage: "partly",
        tier: "precision",
        logo: "A",
        color: "#0d9488",
        note: "Apna has no keyword search link, so this searches Apna's job pages through Google.",
        short: "Local and entry-level jobs",
        xray: "site:apna.co/job",
        search: xraySearch("site:apna.co/job"),
      },
      {
        id: "simplyhired",
        name: "SimplyHired",
        home: "https://www.simplyhired.co.in",
        coverage: "partly",
        tier: "precision",
        logo: "SH",
        color: "#4f46e5",
        note: "Searches SimplyHired's job pages through Google.",
        short: "Many sites in one list",
        xray: "site:simplyhired.co.in",
        search: xraySearch("site:simplyhired.co.in"),
      },
      {
        id: "workindia",
        name: "WorkIndia",
        home: "https://www.workindia.in",
        coverage: "no",
        tier: "onsite",
        logo: "W",
        color: "#0284c7",
        note: "Uses in-app role & city dropdowns (no URL search params). Select city on site.",
        short: "Local jobs, pick the city there",
        search: (_kw, city) => (city ? `https://www.workindia.in/jobs-in-${slug(city)}/` : "https://www.workindia.in/"),
      },
      {
        id: "glassdoor",
        name: "Glassdoor",
        home: "https://www.glassdoor.co.in/Job/index.htm",
        coverage: "partly",
        tier: "onsite",
        logo: "GD",
        color: "#0caa41",
        note: "Requires sign-in for full search; also great for salary & company reviews.",
        short: "Jobs, salaries and reviews",
      },
      {
        id: "adzuna",
        name: "Adzuna",
        home: "https://www.adzuna.in",
        coverage: "in",
        tier: "basic",
        logo: "Az",
        color: "#16a34a",
        note: "Fetched automatically by ApplyAlter (when Adzuna key is enabled).",
        short: "Many sites in one list",
        search: (kw, city) => `https://www.adzuna.in/search?q=${enc(kw)}&w=${enc(city)}`,
      },
      {
        id: "jooble",
        name: "Jooble",
        home: "https://in.jooble.org",
        coverage: "no",
        tier: "basic",
        logo: "J",
        color: "#334155",
        note: "Basic keyword + region link.",
        short: "Many sites in one list",
        search: (kw, city) => `https://in.jooble.org/SearchResult?ukw=${enc(kw)}&rgns=${enc(city)}`,
      },
    ],
  },
  {
    id: "tech",
    title: "Tech & startup platforms",
    hint: "Startups and product companies that often post here first.",
    portals: [
      {
        id: "hirist",
        name: "Hirist",
        home: "https://www.hirist.tech",
        coverage: "no",
        tier: "precision",
        logo: "H",
        color: "#0369a1",
        note: "Tech-only portal. Searches Hirist's job pages through Google (Hirist has no search link).",
        short: "Tech jobs only",
        xray: "site:hirist.tech/j",
        search: xraySearch("site:hirist.tech/j"),
      },
      {
        id: "instahyre",
        name: "Instahyre",
        home: "https://www.instahyre.com",
        coverage: "no",
        tier: "onsite",
        logo: "IH",
        color: "#059669",
        note: "Profile-matched inside your logged-in Instahyre account.",
        short: "Matches jobs to your profile there",
      },
      {
        id: "cutshort",
        name: "Cutshort",
        home: "https://cutshort.io/jobs",
        coverage: "no",
        tier: "precision",
        logo: "C",
        color: "#7c3aed",
        note: "Startup jobs. Searches Cutshort's job pages through Google; log in there for its own matching.",
        short: "Startup jobs",
        xray: "site:cutshort.io/job",
        search: xraySearch("site:cutshort.io/job"),
      },
      {
        id: "wellfound",
        name: "Wellfound (AngelList)",
        home: "https://wellfound.com/jobs",
        coverage: "no",
        tier: "basic",
        logo: "Wf",
        color: "#18181b",
        note: "Opens Wellfound's closest role page (India or remote). It has fixed role pages, not keyword search.",
        short: "Startup jobs, India and remote",
        search: (kw) => `https://wellfound.com/role/l/${wellfoundRole(kw)}/india`,
      },
      {
        id: "hn",
        name: "Hacker News: Who is hiring",
        home: "https://news.ycombinator.com/submitted?id=whoishiring",
        coverage: "in",
        tier: "onsite",
        logo: "Y",
        color: "#ea580c",
        note: "Monthly startup & remote thread (fetched automatically by ApplyAlter).",
        short: "Monthly thread, startups and remote",
      },
      { id: "uplers", name: "Uplers", home: "https://www.uplers.com", coverage: "no", tier: "onsite", logo: "Up", color: "#0284c7", note: "Profile vetting for global remote roles.", short: "Remote jobs abroad" },
      { id: "turing", name: "Turing", home: "https://www.turing.com/jobs", coverage: "no", tier: "onsite", logo: "Tu", color: "#1d4ed8", note: "Remote US roles via skill tests.", short: "Remote US jobs, by skill test" },
    ],
  },
  {
    id: "freshers",
    title: "Freshers, internships & management",
    hint: "Early-career, campus, and MBA opportunities.",
    portals: [
      {
        id: "unstop",
        name: "Unstop",
        home: "https://unstop.com/jobs",
        coverage: "no",
        tier: "precision",
        logo: "U",
        color: "#1d4ed8",
        note: "Fresher jobs. Searches Unstop's job pages through Google (Unstop has no search link).",
        short: "Freshers and internships",
        xray: "site:unstop.com/jobs",
        search: xraySearch("site:unstop.com/jobs"),
      },
      {
        id: "iimjobs",
        name: "iimjobs",
        home: "https://www.iimjobs.com",
        coverage: "no",
        tier: "precision",
        logo: "I",
        color: "#334155",
        note: "Management, product, finance & marketing roles. Searches iimjobs' job pages through Google.",
        short: "Management, finance, product",
        xray: "site:iimjobs.com/j",
        search: xraySearch("site:iimjobs.com/j"),
      },
      {
        id: "freshersworld",
        name: "Freshersworld",
        home: "https://www.freshersworld.com/jobs",
        coverage: "no",
        tier: "precision",
        logo: "FW",
        color: "#4338ca",
        note: "Fresher jobs. Searches Freshersworld through Google.",
        short: "Freshers",
        xray: "site:freshersworld.com",
        search: xraySearch("site:freshersworld.com"),
      },
      {
        id: "internshala",
        name: "Internshala",
        home: "https://internshala.com/jobs/",
        coverage: "no",
        tier: "onsite",
        logo: "IS",
        color: "#008bdc",
        note: "Uses sidebar category & WFH filters rather than custom query strings.",
        short: "Internships and fresher jobs",
      },
    ],
  },
  {
    id: "remote",
    title: "Remote job boards (worldwide)",
    hint: "Most are already fetched directly by ApplyAlter.",
    portals: [
      { id: "remotive", name: "Remotive", home: "https://remotive.com/remote-jobs/software-dev", coverage: "in", tier: "onsite", logo: "Rm", color: "#15803d", note: "Fetched automatically by ApplyAlter.", short: "Remote jobs" },
      {
        id: "remoteok",
        name: "Remote OK",
        home: "https://remoteok.com",
        coverage: "in",
        tier: "basic",
        logo: "RO",
        color: "#dc2626",
        note: "Fetched automatically by ApplyAlter.",
        short: "Remote jobs",
        search: (kw) => `https://remoteok.com/remote-${slug(kw)}-jobs`,
      },
      { id: "jobicy", name: "Jobicy", home: "https://jobicy.com", coverage: "in", tier: "onsite", logo: "Jb", color: "#0284c7", note: "Fetched automatically by ApplyAlter.", short: "Remote jobs" },
      { id: "himalayas", name: "Himalayas", home: "https://himalayas.app/jobs", coverage: "in", tier: "onsite", logo: "Hm", color: "#4f46e5", note: "Fetched automatically by ApplyAlter.", short: "Remote jobs" },
      {
        id: "wwr",
        name: "We Work Remotely",
        home: "https://weworkremotely.com",
        coverage: "in",
        tier: "basic",
        logo: "WW",
        color: "#18181b",
        note: "Fetched automatically by ApplyAlter.",
        short: "Remote jobs",
        search: (kw) => `https://weworkremotely.com/remote-jobs/search?term=${enc(kw)}`,
      },
      {
        id: "workingnomads",
        name: "Working Nomads",
        home: "https://www.workingnomads.com/jobs",
        coverage: "no",
        tier: "precision",
        logo: "WN",
        color: "#0f766e",
        note: "Remote roles. Searches Working Nomads' job pages through Google.",
        short: "Remote jobs",
        xray: "site:workingnomads.com/jobs",
        search: xraySearch("site:workingnomads.com/jobs"),
      },
    ],
  },
  {
    id: "company",
    title: "Company career sites (Google X-Ray)",
    hint: "Direct company ATS pages with full Google Boolean & freshness filters.",
    portals: [
      {
        id: "boards",
        name: "Greenhouse, Lever, Ashby",
        home: "https://www.google.com/search?q=site%3Ajob-boards.greenhouse.io",
        coverage: "partly",
        tier: "precision",
        logo: "AT",
        color: "#0f766e",
        note: "Direct startup & SaaS ATS openings with zero middleman agencies.",
        short: "Startups' own career pages",
        search: (kw, city) =>
          `https://www.google.com/search?q=${enc(`(site:boards.greenhouse.io OR site:job-boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com) "${kw}" "${city || "India"}"`)}&tbs=qdr:w`,
      },
      {
        id: "workday",
        name: "Workday career sites",
        home: "https://www.google.com/search?q=site%3Amyworkdayjobs.com",
        coverage: "no",
        tier: "precision",
        logo: "Wd",
        color: "#0369a1",
        note: "Large MNCs, banks & enterprises on Workday (searchable cleanly via Google).",
        short: "Banks and large companies",
        search: (kw, city) => `https://www.google.com/search?q=${enc(`site:myworkdayjobs.com "${kw}" "${city || "India"}"`)}&tbs=qdr:w`,
      },
      {
        id: "smartrecruiters",
        name: "SmartRecruiters",
        home: "https://www.google.com/search?q=site%3Ajobs.smartrecruiters.com",
        coverage: "no",
        tier: "precision",
        logo: "SR",
        color: "#15803d",
        note: "Swiggy, Freshworks and Indian tech companies.",
        short: "Companies' own career pages",
        search: (kw, city) => `https://www.google.com/search?q=${enc(`site:jobs.smartrecruiters.com "${kw}" "${city || "India"}"`)}&tbs=qdr:w`,
      },
      {
        id: "darwinbox",
        name: "Darwinbox and Keka",
        home: "https://www.google.com/search?q=site%3Adarwinbox.in",
        coverage: "no",
        tier: "precision",
        logo: "DB",
        color: "#7c3aed",
        note: "Indian startups & enterprise career portals.",
        short: "Indian companies' career pages",
        search: (kw, city) =>
          `https://www.google.com/search?q=${enc(`(site:darwinbox.in OR site:keka.com) "${kw}" "${city || "India"}"`)}&tbs=qdr:w`,
      },
    ],
  },
  {
    id: "social",
    title: "Social media & founder posts",
    hint: "Direct hiring posts before listings get 500+ applicants.",
    portals: [
      {
        id: "linkedin-posts",
        name: "LinkedIn hiring posts",
        home: "https://www.linkedin.com/feed/",
        coverage: "no",
        tier: "precision",
        logo: "in",
        color: "#0284c7",
        note: "Founders & recruiters sharing direct emails / DMs.",
        short: "Recruiters posting on LinkedIn",
        search: (kw, city) =>
          `https://www.linkedin.com/search/results/content/?keywords=${enc(`hiring ${kw}${city ? ` ${city}` : ""}`)}&datePosted=${enc('"past-24h"')}&sortBy=${enc('"date_posted"')}`,
      },
      {
        id: "x",
        name: "X (Twitter)",
        home: "https://x.com",
        coverage: "no",
        tier: "precision",
        logo: "𝕏",
        color: "#18181b",
        note: "Latest startup hiring posts sorted chronologically.",
        short: "Hiring posts, newest first",
        search: (kw, city) => `https://x.com/search?q=${enc(`hiring ${kw}${city ? ` ${city}` : ""}`)}&f=live`,
      },
      {
        id: "reddit",
        name: "Reddit r/developersIndia",
        home: "https://www.reddit.com/r/developersIndia/",
        coverage: "no",
        tier: "precision",
        logo: "r/",
        color: "#ea580c",
        note: "Community hiring threads and referrals.",
        short: "Hiring threads and referrals",
        search: (kw) => `https://www.reddit.com/r/developersIndia/search/?q=${enc(`hiring ${kw}`)}&sort=new`,
      },
    ],
  },
  {
    id: "govt",
    title: "Government jobs",
    hint: "Official portals only. Never pay anyone promising a government job.",
    portals: [
      { id: "ncs", name: "National Career Service", home: "https://www.ncs.gov.in", coverage: "no", tier: "onsite", logo: "NC", color: "#15803d", note: "Government of India job portal.", short: "Government of India job portal" },
      { id: "upsc", name: "UPSC", home: "https://upsc.gov.in", coverage: "no", tier: "onsite", logo: "UP", color: "#334155", note: "Civil services and central exams.", short: "Civil services exams" },
      { id: "ssc", name: "SSC", home: "https://ssc.gov.in", coverage: "no", tier: "onsite", logo: "SS", color: "#334155", note: "Staff Selection Commission exams.", short: "Staff Selection Commission exams" },
    ],
  },
];

export const ALL_PORTALS = PORTAL_GROUPS.flatMap((g) => g.portals);

/** Which of ApplyAlter's own feeds are really running for this user (site has the key and the user has it on). */
export type ActiveFeeds = { jsearch: boolean; adzuna: boolean };

export function effectiveCoverage(p: Portal, active: ActiveFeeds | null): Coverage {
  if (!active) return p.coverage;
  if (p.id === "adzuna") return active.adzuna ? "in" : "no";
  if (p.coverage === "partly" && !active.jsearch) return "no";
  return p.coverage;
}

/* ------------------------------------------------------------------ Precision Search Query Engine */

/* Role families: `match` = how a title or skill can be written (matched as whole words, so "Java" never matches
   "JavaScript" and "HR" never matches "Chrome"); `variants` = the same job under other names. A family never pulls in
   a different technology (a "Frontend Developer" search doesn't add React or Vue). */
const ROLE_FAMILIES: { match: string[]; variants: string[] }[] = [
  { match: ["react", "reactjs", "react.js", "react js", "react developer"], variants: ["React Developer", "ReactJS Developer", "React.js Developer", "Frontend Developer", "Frontend Engineer"] },
  { match: ["react native"], variants: ["React Native Developer", "React Native Engineer", "Mobile App Developer"] },
  { match: ["mobile developer", "mobile app developer", "mobile application developer", "app developer"], variants: ["Mobile App Developer", "Mobile Developer", "Mobile Application Developer"] },
  { match: ["next.js", "nextjs", "next js"], variants: ["Next.js Developer", "React Developer", "Frontend Developer"] },
  { match: ["angular", "angularjs", "angular developer"], variants: ["Angular Developer", "AngularJS Developer", "Frontend Developer"] },
  { match: ["vue", "vue.js", "vuejs", "vue developer"], variants: ["Vue.js Developer", "VueJS Developer", "Frontend Developer"] },
  { match: ["frontend", "front end", "front-end", "ui developer"], variants: ["Frontend Developer", "Front End Developer", "Frontend Engineer", "UI Developer"] },
  { match: ["javascript", "javascript developer"], variants: ["JavaScript Developer", "Frontend Developer", "Full Stack Developer"] },
  { match: ["node", "node.js", "nodejs", "node js"], variants: ["Node.js Developer", "NodeJS Developer", "Backend Developer", "Backend Engineer"] },
  { match: ["backend", "back end", "back-end"], variants: ["Backend Developer", "Backend Engineer", "Back End Developer"] },
  { match: ["python", "python developer", "django", "fastapi", "flask"], variants: ["Python Developer", "Python Engineer", "Backend Developer"] },
  { match: ["java", "java developer", "spring boot", "spring"], variants: ["Java Developer", "Java Engineer", "Spring Boot Developer", "Backend Developer"] },
  { match: ["mern", "mern stack"], variants: ["MERN Stack Developer", "MERN Developer", "Full Stack Developer"] },
  { match: ["full stack", "fullstack", "full-stack"], variants: ["Full Stack Developer", "Fullstack Developer", "Full Stack Engineer"] },
  { match: ["software engineer", "software developer", "sde"], variants: ["Software Engineer", "Software Developer", "SDE"] },
  { match: ["data analyst", "data analytics"], variants: ["Data Analyst", "BI Analyst", "Business Intelligence Analyst"] },
  { match: ["business analyst"], variants: ["Business Analyst"] },
  { match: ["data scientist", "data science"], variants: ["Data Scientist", "Data Science"] },
  { match: ["machine learning", "ml engineer", "ai engineer", "ai/ml"], variants: ["Machine Learning Engineer", "ML Engineer", "AI Engineer", "AI/ML Engineer"] },
  { match: ["devops", "dev ops", "sre", "site reliability"], variants: ["DevOps Engineer", "Site Reliability Engineer", "SRE", "Platform Engineer"] },
  { match: ["cloud engineer", "aws engineer"], variants: ["Cloud Engineer", "AWS Engineer", "DevOps Engineer"] },
  { match: ["android", "kotlin"], variants: ["Android Developer", "Android Engineer", "Kotlin Developer"] },
  { match: ["ios", "swift", "swiftui"], variants: ["iOS Developer", "iOS Engineer", "Swift Developer"] },
  { match: ["flutter"], variants: ["Flutter Developer", "Flutter Engineer", "Mobile App Developer"] },
  { match: ["qa", "sdet", "quality assurance", "test engineer", "automation testing", "tester"], variants: ["QA Engineer", "SDET", "Quality Assurance Engineer", "Automation Test Engineer", "Software Tester"] },
  { match: ["ui/ux", "ux", "ui ux", "ux designer", "ui designer", "product designer"], variants: ["UI/UX Designer", "UX Designer", "UI Designer", "Product Designer"] },
  { match: ["product manager", "apm", "associate product manager", "product owner"], variants: ["Product Manager", "Associate Product Manager", "APM", "Product Owner"] },
  { match: ["digital marketing", "performance marketing", "growth marketing"], variants: ["Digital Marketing Executive", "Digital Marketing Specialist", "Performance Marketing Executive"] },
  { match: ["seo"], variants: ["SEO Specialist", "SEO Executive", "SEO Analyst"] },
  { match: ["content writer", "copywriter", "content marketing"], variants: ["Content Writer", "Copywriter", "Content Specialist"] },
  { match: ["technical writer"], variants: ["Technical Writer", "Documentation Writer"] },
  { match: ["hr", "human resources", "talent acquisition", "recruiter", "people operations"], variants: ["HR Executive", "HR Generalist", "Talent Acquisition", "Recruiter"] },
];

const qTerm = (s: string) => {
  const clean = s.replace(/"/g, "").trim();
  return clean ? `"${clean}"` : "";
};

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9+#./]+/g, " ").trim()} `;
/** `term` appears in `text` as whole words ("java" is not in "javascript", "hr" is not in "chrome"). */
const hasWords = (text: string, term: string) => norm(text).includes(norm(term));

/** The role families a title belongs to; a longer match wins over a shorter one inside it ("react native" over "react"). */
function familiesFor(title: string) {
  const hits = ROLE_FAMILIES.flatMap((f) => f.match.filter((m) => hasWords(title, m)).map((m) => ({ f, m })));
  return hits
    .filter((h) => !hits.some((o) => o.m.length > h.m.length && hasWords(o.m, h.m)))
    .map((h) => h.f)
    .filter((f, i, all) => all.indexOf(f) === i);
}

/* A job is often posted under a skill's name instead of the broad role: "React Developer" is a frontend job,
   "Tally Accountant" an accounts job, "Selenium Automation Tester" a QA job. So a role gets the skill titles of
   its own area, but only for skills the user has: a frontend developer who knows React gets "React Developer",
   never "Angular Developer". Add a role in ROLE_AREAS or a skill in SKILL_TITLES to cover more jobs.
   `need`: every group must be among the skills (any word of a group). STACK-DATA-START */
const ROLE_AREAS = [
  { areas: ["fe"], roles: ["frontend", "front end", "front-end", "ui developer", "ui engineer"] },
  { areas: ["be"], roles: ["backend", "back end", "back-end", "api developer", "server side"] },
  { areas: ["fs", "fe", "be"], roles: ["full stack", "fullstack", "full-stack", "mern", "mean"] },
  { areas: ["be", "fe", "fs", "mob", "crm"], roles: ["software engineer", "software developer", "sde", "programmer", "web developer", "application developer", "it developer"] },
  { areas: ["mob"], roles: ["mobile", "app developer", "android", "ios"] },
  { areas: ["bi"], roles: ["data analyst", "business analyst", "bi analyst", "bi developer", "mis", "reporting analyst", "analytics"] },
  { areas: ["ds"], roles: ["data scientist", "machine learning", "ml engineer", "ai engineer", "ai/ml", "nlp", "deep learning"] },
  { areas: ["de"], roles: ["data engineer", "etl", "big data"] },
  { areas: ["ops"], roles: ["devops", "dev ops", "cloud engineer", "sre", "site reliability", "platform engineer", "system administrator", "sysadmin", "infrastructure"] },
  { areas: ["qa"], roles: ["qa", "sdet", "tester", "test engineer", "testing", "quality assurance", "quality analyst"] },
  { areas: ["des"], roles: ["designer", "ui/ux", "ux", "graphic design", "video editor", "motion graphics"] },
  { areas: ["mkt"], roles: ["marketing", "seo", "growth", "social media", "content writer", "copywriter"] },
  { areas: ["acc"], roles: ["accountant", "accounts", "accounting", "finance executive", "bookkeeper", "audit", "taxation"] },
  { areas: ["hr"], roles: ["hr", "human resources", "recruiter", "talent acquisition", "payroll"] },
  { areas: ["crm"], roles: ["crm", "erp", "sap", "salesforce", "servicenow", "dynamics"] },
];
const SKILL_TITLES = [
  // frontend
  { title: "React Developer", areas: ["fe"], need: [["react", "reactjs", "react.js"]] },
  { title: "Next.js Developer", areas: ["fe"], need: [["next.js", "nextjs"]] },
  { title: "Angular Developer", areas: ["fe"], need: [["angular", "angularjs"]] },
  { title: "Vue.js Developer", areas: ["fe"], need: [["vue", "vue.js", "vuejs", "nuxt"]] },
  { title: "JavaScript Developer", areas: ["fe"], need: [["javascript"]] },
  { title: "Shopify Developer", areas: ["fe", "fs"], need: [["shopify", "liquid"]] },
  { title: "WordPress Developer", areas: ["fe", "fs", "be"], need: [["wordpress"]] },
  // full stack
  { title: "MERN Stack Developer", areas: ["fs"], need: [["mern"]] },
  { title: "MERN Stack Developer", areas: ["fs"], need: [["react", "reactjs", "react.js"], ["node", "node.js", "nodejs", "express"]] },
  { title: "MEAN Stack Developer", areas: ["fs"], need: [["mean"]] },
  { title: "MEAN Stack Developer", areas: ["fs"], need: [["angular", "angularjs"], ["node", "node.js", "nodejs", "express"]] },
  { title: "Java Full Stack Developer", areas: ["fs"], need: [["java", "spring boot", "spring"], ["react", "reactjs", "react.js", "angular", "angularjs", "vue", "javascript", "html", "typescript"]] },
  { title: "Python Full Stack Developer", areas: ["fs"], need: [["python", "django", "flask", "fastapi"], ["react", "reactjs", "react.js", "angular", "angularjs", "vue", "javascript", "html", "typescript"]] },
  { title: ".NET Full Stack Developer", areas: ["fs"], need: [[".net", "c#", "asp.net"], ["react", "reactjs", "react.js", "angular", "angularjs", "vue", "javascript", "html", "typescript"]] },
  // backend
  { title: "Node.js Developer", areas: ["be"], need: [["node", "node.js", "nodejs", "express", "nestjs"]] },
  { title: "Java Developer", areas: ["be"], need: [["java", "spring boot", "spring"]] },
  { title: "Python Developer", areas: ["be", "ds", "de"], need: [["python", "django", "flask", "fastapi"]] },
  { title: "Golang Developer", areas: ["be"], need: [["go", "golang"]] },
  { title: "PHP Developer", areas: ["be"], need: [["php"]] },
  { title: "Laravel Developer", areas: ["be"], need: [["laravel"]] },
  { title: ".NET Developer", areas: ["be"], need: [[".net", "c#", "asp.net"]] },
  { title: "Ruby on Rails Developer", areas: ["be"], need: [["ruby", "rails", "ruby on rails"]] },
  { title: "C++ Developer", areas: ["be"], need: [["c++"]] },
  // mobile
  { title: "Android Developer", areas: ["mob"], need: [["android", "kotlin"]] },
  { title: "iOS Developer", areas: ["mob"], need: [["ios", "swift", "swiftui"]] },
  { title: "Flutter Developer", areas: ["mob"], need: [["flutter", "dart"]] },
  { title: "React Native Developer", areas: ["mob"], need: [["react native"]] },
  // data analysis / BI
  { title: "Power BI Developer", areas: ["bi"], need: [["power bi", "powerbi"]] },
  { title: "Tableau Developer", areas: ["bi"], need: [["tableau"]] },
  { title: "SQL Developer", areas: ["de"], need: [["sql", "pl/sql", "t-sql"]] },
  { title: "MIS Executive", areas: ["bi"], need: [["advanced excel", "mis", "vba"]] },
  // data science / AI
  { title: "Generative AI Engineer", areas: ["ds"], need: [["generative ai", "genai", "llm", "llms", "langchain", "rag"]] },
  { title: "NLP Engineer", areas: ["ds"], need: [["nlp", "natural language processing"]] },
  { title: "Computer Vision Engineer", areas: ["ds"], need: [["computer vision", "opencv"]] },
  // data engineering
  { title: "PySpark Developer", areas: ["de"], need: [["pyspark", "spark", "apache spark"]] },
  { title: "Snowflake Developer", areas: ["de"], need: [["snowflake"]] },
  { title: "Databricks Engineer", areas: ["de"], need: [["databricks"]] },
  { title: "Azure Data Engineer", areas: ["de"], need: [["azure", "azure data factory", "adf"]] },
  { title: "AWS Data Engineer", areas: ["de"], need: [["aws", "glue", "redshift"]] },
  // devops / cloud
  { title: "AWS DevOps Engineer", areas: ["ops"], need: [["aws"]] },
  { title: "Azure DevOps Engineer", areas: ["ops"], need: [["azure"]] },
  { title: "GCP Cloud Engineer", areas: ["ops"], need: [["gcp", "google cloud"]] },
  { title: "Kubernetes Engineer", areas: ["ops"], need: [["kubernetes", "k8s"]] },
  { title: "Linux Administrator", areas: ["ops"], need: [["linux"]] },
  // QA
  { title: "Selenium Automation Tester", areas: ["qa"], need: [["selenium"]] },
  { title: "Playwright Automation Engineer", areas: ["qa"], need: [["playwright"]] },
  { title: "Cypress Automation Engineer", areas: ["qa"], need: [["cypress"]] },
  { title: "Mobile Automation Tester", areas: ["qa"], need: [["appium"]] },
  { title: "API Tester", areas: ["qa"], need: [["postman", "rest assured", "api testing"]] },
  { title: "Performance Tester", areas: ["qa"], need: [["jmeter", "loadrunner", "performance testing"]] },
  { title: "Manual Tester", areas: ["qa"], need: [["manual testing"]] },
  // design
  { title: "Motion Graphic Designer", areas: ["des"], need: [["after effects", "motion graphics"]] },
  { title: "Video Editor", areas: ["des"], need: [["premiere pro", "video editing", "final cut pro", "davinci resolve"]] },
  // marketing
  { title: "SEO Executive", areas: ["mkt"], need: [["seo"]] },
  { title: "PPC Executive", areas: ["mkt"], need: [["google ads", "ppc", "sem"]] },
  { title: "Performance Marketing Executive", areas: ["mkt"], need: [["performance marketing", "meta ads", "facebook ads"]] },
  { title: "Social Media Executive", areas: ["mkt"], need: [["social media marketing", "social media", "smm"]] },
  { title: "Email Marketing Executive", areas: ["mkt"], need: [["email marketing"]] },
  { title: "Content Writer", areas: ["mkt"], need: [["content writing", "copywriting"]] },
  // accounts / finance
  { title: "Tally Accountant", areas: ["acc"], need: [["tally", "tally erp", "tally prime"]] },
  { title: "GST Accountant", areas: ["acc"], need: [["gst"]] },
  { title: "Tax Accountant", areas: ["acc"], need: [["taxation", "income tax", "tds"]] },
  { title: "Payroll Executive", areas: ["acc", "hr"], need: [["payroll"]] },
  // HR
  { title: "IT Recruiter", areas: ["hr"], need: [["it recruitment", "technical recruitment", "tech hiring"]] },
  // CRM / ERP platforms
  { title: "Salesforce Developer", areas: ["crm"], need: [["salesforce", "apex"]] },
  { title: "SAP ABAP Developer", areas: ["crm"], need: [["abap", "sap abap"]] },
  { title: "SAP FICO Consultant", areas: ["crm", "acc"], need: [["sap fico", "fico"]] },
  { title: "ServiceNow Developer", areas: ["crm"], need: [["servicenow"]] },
  { title: "Dynamics 365 Developer", areas: ["crm"], need: [["dynamics 365", "d365"]] },
];
/* STACK-DATA-END */

/** Skill titles of the role's area, for skills the user has, in the user's skill order (first = strongest).
    Titles of the role's own main area come first: a full stack developer with React and Node gets MERN first. */
function stackTitles(role: string, skills: string[]): string[] {
  const picked = ROLE_AREAS.filter((r) => r.roles.some((p) => hasWords(role, p)));
  if (!picked.length) return [];
  const main = picked[0].areas[0];
  const areas = new Set(picked.flatMap((r) => r.areas));
  const at = (group: string[]) => skills.findIndex((s) => group.some((w) => hasWords(s, w)));
  const out: { title: string; at: number; main: boolean }[] = [];
  for (const st of SKILL_TITLES) {
    if (!st.areas.some((a) => areas.has(a))) continue;
    const where = st.need.map(at);
    if (where.every((i) => i >= 0)) out.push({ title: st.title, at: Math.max(...where), main: st.areas[0] === main });
  }
  out.sort((a, b) => Number(b.main) - Number(a.main) || a.at - b.at);
  return [...new Set(out.map((x) => x.title))];
}

/** Expand a role into spelling variants & the same job under other names, so one wording never hides jobs.
    `skills` adds the stack titles of a broad role ("Frontend Developer" + React -> "React Developer"). */
export function expandRoleVariants(primaryRole: string, extraKeywords: string[] = [], skills: string[] = []): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (v: string) => {
    const t = v.trim();
    const low = norm(t);
    if (t && !seen.has(low)) {
      seen.add(low);
      out.push(t);
    }
  };
  const families = familiesFor(primaryRole);
  // a bare skill ("React", "Java") matches any post that mentions it anywhere: use its job titles instead
  const bareSkill = families.some((f) => f.match.some((m) => norm(m) === norm(primaryRole)) && !f.variants.some((v) => norm(v) === norm(primaryRole)));
  if (!bareSkill) add(primaryRole);
  const stacks = stackTitles(primaryRole, skills);
  // two stack titles first (the user's real stack), then the other names of the role, then the rest
  stacks.slice(0, 2).forEach(add);
  for (const f of families) f.variants.forEach(add);
  stacks.slice(2).forEach(add);
  // the user's other search keywords are their own choice: keep them as they wrote them
  for (const extra of extraKeywords) add(extra);
  return out.slice(0, 8);
}

export type PrecisionInput = {
  variants: string[];
  coreSkills: string[];
  city: string;
  freshnessDays: FreshnessDays;
  workMode: WorkMode;
  mode: SearchMode;
  excludeNoise: boolean;
  customExcludes?: string[];
  experienceYears?: number | null;
  useExperienceFilter?: boolean;
  /** also search the city's neighbours (Delhi with Gurgaon, Noida...) */
  nearby?: boolean;
  /** more cities searched with `city` ("All my cities"): one query where the site takes several places, else a
      link per city */
  cities?: string[];
};

export type PrecisionResult = {
  url: string;
  query: string;
  paramsSummary: string[];
  variantLinks?: { label: string; url: string }[];
};

/** LinkedIn's f_E levels: 1 internship, 2 entry, 3 associate, 4 mid-senior, 5 director. Interns are excluded
    elsewhere, so a fresher gets "entry" only; directors only from 12+ years. */
function linkedinExperienceCode(years: number | null | undefined): string {
  if (years === null || years === undefined || Number.isNaN(years)) return "";
  if (years <= 1) return "2";
  if (years <= 3) return "2,3";
  if (years <= 7) return "3,4";
  if (years < 12) return "4";
  return "4,5";
}

/** Title words that mark the wrong level for this much experience, most important first. Used on job titles only:
    in a description "senior" or "intern" says nothing about the job ("you'll work with senior engineers").
    A word in the user's own target titles is never excluded ("Senior Frontend Developer", "Engineering Manager"). */
export function levelExcludes(years: number | null | undefined, terms: string[] = []): string[] {
  const list =
    years === null || years === undefined || Number.isNaN(years)
      ? ["Intern", "Internship", "Trainee", "Unpaid"]
      : years <= 2
        ? ["Senior", "Lead", "Sr", "Principal", "Staff", "Manager", "Director", "Architect", "Head", "Unpaid"]
        : years <= 5
          ? ["Intern", "Internship", "Fresher", "Trainee", "Principal", "Director", "Head", "Unpaid"]
          : ["Intern", "Internship", "Fresher", "Trainee", "Junior", "Jr", "Unpaid"];
  return list.filter((w) => !terms.some((t) => hasWords(t, w)));
}

/** The user's own exclusions (Settings: title must not include), cleaned and de-duplicated. */
export function customExcludesOf(custom: string[] = [], terms: string[] = []): string[] {
  const seen = new Set<string>();
  return custom
    .map((x) => x.trim())
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()) && !terms.some((t) => hasWords(t, x)))
    .slice(0, 6);
}

/** Generate portal-specific precision query & URL for any supported portal id. */
export function buildPortalPrecision(portal: Portal, input: PrecisionInput): PrecisionResult | null {
  const terms = input.variants.map((v) => v.trim()).filter(Boolean).slice(0, 7);
  if (!terms.length) return null;

  const city = input.city.trim();
  const skills = input.coreSkills
    .map((s) => s.trim())
    .filter((s) => s && !terms.some((t) => t.toLowerCase() === s.toLowerCase()))
    .slice(0, 3);
  const filtering = input.excludeNoise || input.mode === "focused";
  const custom = filtering ? customExcludesOf(input.customExcludes, terms) : [];
  const level = filtering ? levelExcludes(input.experienceYears, terms) : [];
  // title-only exclusions where the site supports it (the user's own words first: they matter most)
  const googleNot = [...custom, ...level].map((w) => minusTerm(w, "intitle:"));
  const indeedNot = [...custom, ...level].map((w) => minusTerm(w, "title:")).join(" ");

  const orTerms = `(${terms.map(qTerm).filter(Boolean).join(" OR ")})`;
  const skillOr = input.mode === "focused" && skills.length > 0 ? `(${skills.map(qTerm).join(" OR ")})` : "";
  // LinkedIn has no title-only search: NOT would also drop posts that merely mention the word, so only the user's
  // own exclusions go there and the level comes from LinkedIn's experience filter
  const negUpper = custom.length > 0 ? `NOT (${custom.map(qTerm).join(" OR ")})` : "";

  const near = input.nearby && city && input.workMode !== "remote" ? nearbyOf(city) : [];
  const more =
    city && input.workMode !== "remote"
      ? [...new Set((input.cities ?? []).map((c) => c.trim()).filter((c) => c && c.toLowerCase() !== city.toLowerCase() && c.toLowerCase() !== "remote"))].slice(0, 4)
      : [];
  // places OR'ed into Google queries: the other cities first, then neighbours, at most 5 besides the city
  const orPlaces = (room: number) => [...more, ...near.filter((n) => !more.some((m) => m.toLowerCase() === n.toLowerCase()))].slice(0, room);
  const ageLabel = input.freshnessDays === 1 ? "Last 24h" : input.freshnessDays === 7 ? "Last 7 days" : "Last 30 days";
  const placeLabel =
    (city && (more.length ? `${city} + ${more.length} more cit${more.length === 1 ? "y" : "ies"}` : near.length ? `${city} + nearby` : city)) ||
    (input.workMode === "remote" ? "Remote" : "India");

  if (portal.id === "linkedin") {
    let kw = orTerms;
    if (skillOr) kw = `${kw} AND ${skillOr}`;
    if (negUpper) kw = `${kw} ${negUpper}`;
    const tpr = input.freshnessDays === 1 ? "r86400" : input.freshnessDays === 7 ? "r604800" : "r2592000";
    const wt = input.workMode === "remote" ? "&f_WT=2" : input.workMode === "hybrid" ? "&f_WT=3" : "";
    const expCode = input.useExperienceFilter || filtering ? linkedinExperienceCode(input.experienceYears) : "";
    const expParam = expCode ? `&f_E=${expCode}` : "";
    const at = (place: string) => `https://www.linkedin.com/jobs/search/?keywords=${enc(kw)}&location=${enc(place)}&f_TPR=${tpr}${wt}${expParam}&sortBy=DD`;
    return {
      url: at(city || "India"),
      query: kw,
      paramsSummary: [`${terms.length} variants`, placeLabel, ageLabel, "Newest first"],
      variantLinks: more.length ? more.map((c) => ({ label: `in ${c}`, url: at(c) })) : undefined,
    };
  }

  if (portal.id === "linkedin-posts") {
    const shortOr = `(${terms.slice(0, 4).map(qTerm).join(" OR ")})`;
    let kw = `("hiring" OR "looking for") AND ${shortOr}`;
    if (city) kw += ` AND ${qTerm(city)}`;
    if (custom.length) kw += ` NOT (${custom.slice(0, 3).map(qTerm).join(" OR ")})`;
    const dp = input.freshnessDays === 1 ? '"past-24h"' : '"past-week"';
    return {
      url: `https://www.linkedin.com/search/results/content/?keywords=${enc(kw)}&datePosted=${enc(dp)}&sortBy=${enc('"date_posted"')}`,
      query: kw,
      paramsSummary: ["Hiring posts", placeLabel, input.freshnessDays === 1 ? "Past 24h" : "Past week"],
    };
  }

  if (portal.id === "indeed") {
    let q = orTerms;
    if (skillOr) q = `${q} ${skillOr}`;
    if (indeedNot) q = `${q} ${indeedNot}`;
    // Indeed's date filter only has 1, 3, 7 and 14 days; "Remote" as the place is its own remote search
    const days = Math.min(input.freshnessDays, 14);
    return {
      // radius (km) takes in the neighbouring cities
      url: `https://in.indeed.com/jobs?q=${enc(q)}&l=${enc(input.workMode === "remote" ? "Remote" : city || "India")}&fromage=${days}&sort=date${near.length ? "&radius=50" : ""}`,
      variantLinks: more.length
        ? more.map((c) => ({ label: `in ${c}`, url: `https://in.indeed.com/jobs?q=${enc(q)}&l=${enc(c)}&fromage=${days}&sort=date${nearbyOf(c).length && input.nearby ? "&radius=50" : ""}` }))
        : undefined,
      query: q,
      paramsSummary: [`${terms.length} variants`, placeLabel, days === 14 ? "Last 14 days" : ageLabel, "Newest first"],
    };
  }

  if (portal.id === "naukri") {
    const expParam =
      input.useExperienceFilter && typeof input.experienceYears === "number" && input.experienceYears >= 0
        ? `&experience=${Math.min(30, Math.round(input.experienceYears))}`
        : "";
    // wfhType: 0 office, 2 remote, 3 hybrid. Naukri's search box takes comma-separated titles (no OR / NOT).
    const wfhParam = input.workMode === "remote" ? "&wfhType=2" : input.workMode === "hybrid" ? "&wfhType=3" : "";
    const link = (kw: string) => `https://www.naukri.com/${naukriPath(kw, city)}?jobAge=${input.freshnessDays}${expParam}${wfhParam}`;
    return {
      url: link(terms[0]),
      query: terms.slice(0, 5).join(", "),
      paramsSummary: [placeLabel, ageLabel, input.workMode === "remote" ? "WFH filter" : "Titles to paste in Naukri", "Sort by Date on Naukri"],
      variantLinks: [
        ...terms.slice(0, 4).map((t) => ({ label: t, url: link(t) })),
        ...orPlaces(4).map((c) => ({ label: `${terms[0]} in ${c}`, url: `https://www.naukri.com/${naukriPath(terms[0], c)}?jobAge=${input.freshnessDays}${expParam}${wfhParam}` })),
      ],
    };
  }

  if (portal.id === "google") {
    const q = fitGoogleQuery("", terms.slice(0, 4), [], `jobs ${city ? googlePlace(city, orPlaces(4)) : '"India"'}`, googleNot);
    return {
      url: `https://www.google.com/search?q=${enc(q)}&udm=8`,
      query: q,
      paramsSummary: [`${Math.min(4, terms.length)} variants`, placeLabel, "Set “Date posted” in Google Jobs"],
    };
  }

  if (["boards", "workday", "smartrecruiters", "darwinbox"].includes(portal.id)) {
    const siteExpr: Record<string, string> = {
      boards: "(site:boards.greenhouse.io OR site:job-boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com)",
      workday: "site:myworkdayjobs.com",
      smartrecruiters: "site:jobs.smartrecruiters.com",
      darwinbox: "(site:darwinbox.in OR site:keka.com)",
    };
    const placePart = input.workMode === "remote" ? '"Remote"' : city ? googlePlace(city, [...orPlaces(3), "Remote"]) : '("India" OR "Remote")';
    const q = fitGoogleQuery(siteExpr[portal.id], terms.slice(0, 4), input.mode === "focused" ? skills : [], placePart, googleNot);
    return {
      url: `https://www.google.com/search?q=${enc(q)}&tbs=${googleAge(input.freshnessDays)}`,
      query: q,
      paramsSummary: ["Direct ATS", placeLabel, ageLabel],
    };
  }

  // job boards without a search link we can trust: Google, limited to their job pages
  if (portal.xray) {
    const placePart = input.workMode === "remote" ? '"Remote"' : city ? googlePlace(city, orPlaces(3)) : "";
    const q = fitGoogleQuery(portal.xray, terms.slice(0, 4), input.mode === "focused" ? skills : [], placePart, googleNot);
    return {
      url: `https://www.google.com/search?q=${enc(q)}&tbs=${googleAge(input.freshnessDays)}`,
      query: q,
      paramsSummary: ["Via Google", placeLabel, ageLabel],
    };
  }

  if (portal.id === "wellfound") {
    const role = wellfoundRole(terms[0]);
    return {
      url: input.workMode === "remote" ? `https://wellfound.com/role/r/${role}` : `https://wellfound.com/role/l/${role}/india`,
      query: role.replace(/-/g, " "),
      paramsSummary: ["Closest role page", input.workMode === "remote" ? "Remote" : "India"],
    };
  }

  if (portal.id === "x") {
    const q = `hiring (${terms.slice(0, 3).map(qTerm).join(" OR ")}) (${[city || "India", ...more.slice(0, 2), "Remote"].map((c) => `"${c}"`).join(" OR ")}) -intern`;
    return {
      url: `https://x.com/search?q=${enc(q)}&f=live`,
      query: q,
      paramsSummary: ["Live tweets", placeLabel],
    };
  }

  if (portal.id === "reddit") {
    const q = `hiring (${terms.slice(0, 3).map(qTerm).join(" OR ")})`;
    return {
      url: `https://www.reddit.com/r/developersIndia/search/?q=${enc(q)}&sort=new`,
      query: q,
      paramsSummary: ["Newest threads"],
    };
  }

  // Tier 2 / basic portals: generate clean individual term URLs so spelling variants never miss jobs.
  if (portal.search) {
    return {
      url: portal.search(terms[0], city),
      query: terms[0],
      paramsSummary: [placeLabel, "Sort by date on the site"],
      variantLinks: [
        ...terms.slice(0, 3).map((t) => ({ label: t, url: portal.search!(t, city) })),
        ...more.slice(0, 3).map((c) => ({ label: `${terms[0]} in ${c}`, url: portal.search!(terms[0], c) })),
      ],
    };
  }

  return null;
}
