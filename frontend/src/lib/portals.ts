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
  coverage: Coverage;
  tier: PortalTier;
  /** Monogram + accent hex for clean card badges. */
  logo?: string;
  color?: string;
  /** Plain single-keyword fallback search URL (used by basic links & SourcesPanel/tests). */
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
        note: "Supports freshness/WFH URL filters + copyable Boolean string to paste inside Naukri.",
        search: (kw, city) => `https://www.naukri.com/${inCity(kw, city)}?jobAge=7`,
      },
      {
        id: "indeed",
        name: "Indeed India",
        home: "https://in.indeed.com",
        coverage: "partly",
        tier: "precision",
        logo: "i",
        color: "#2557a7",
        note: "Supports Boolean OR terms, -exclusions, date sorting & freshness.",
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
        search: (kw, city) =>
          `https://www.timesjobs.com/candidate/job-search.html?searchType=personalizedSearch&from=submit&txtKeywords=${enc(kw)}&txtLocation=${enc(city)}`,
      },
      {
        id: "apna",
        name: "Apna",
        home: "https://apna.co/jobs",
        coverage: "partly",
        tier: "basic",
        logo: "A",
        color: "#0d9488",
        note: "Entry-level and non-tech roles. Filter city & salary inside Apna.",
        search: (kw) => `https://apna.co/jobs?text=${enc(kw)}`,
      },
      {
        id: "simplyhired",
        name: "SimplyHired",
        home: "https://www.simplyhired.co.in",
        coverage: "partly",
        tier: "basic",
        logo: "SH",
        color: "#4f46e5",
        note: "Simple keyword + city search.",
        search: (kw, city) => `https://www.simplyhired.co.in/search?q=${enc(kw)}&l=${enc(city)}`,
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
        tier: "basic",
        logo: "H",
        color: "#0369a1",
        note: "Tech-only portal using category/skill slugs.",
        search: (kw, city) => `https://www.hirist.tech/search/${inCity(kw, city)}`,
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
      },
      {
        id: "cutshort",
        name: "Cutshort",
        home: "https://cutshort.io/jobs",
        coverage: "no",
        tier: "onsite",
        logo: "C",
        color: "#7c3aed",
        note: "Startup skill slugs + logged-in AI matching.",
        search: (kw, city) => `https://cutshort.io/jobs/${inCity(kw, city)}`,
      },
      {
        id: "wellfound",
        name: "Wellfound (AngelList)",
        home: "https://wellfound.com/jobs",
        coverage: "no",
        tier: "onsite",
        logo: "Wf",
        color: "#18181b",
        note: "Uses preset role slugs & logged-in filters rather than query params.",
        search: (kw, city) =>
          city ? `https://wellfound.com/role/l/${slug(kw)}/${slug(city)}` : `https://wellfound.com/role/r/${slug(kw)}`,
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
      },
      { id: "uplers", name: "Uplers", home: "https://www.uplers.com", coverage: "no", tier: "onsite", logo: "Up", color: "#0284c7", note: "Profile vetting for global remote roles." },
      { id: "turing", name: "Turing", home: "https://www.turing.com/jobs", coverage: "no", tier: "onsite", logo: "Tu", color: "#1d4ed8", note: "Remote US roles via skill tests." },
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
        tier: "basic",
        logo: "U",
        color: "#1d4ed8",
        note: "Keyword entry; apply eligibility & work-mode filters inside Unstop.",
        search: (kw) => `https://unstop.com/jobs?search=${enc(kw)}`,
      },
      {
        id: "iimjobs",
        name: "iimjobs",
        home: "https://www.iimjobs.com",
        coverage: "no",
        tier: "basic",
        logo: "I",
        color: "#334155",
        note: "Management, product, finance & marketing roles.",
        search: (kw) => `https://www.iimjobs.com/search/${slug(kw)}-jobs`,
      },
      {
        id: "freshersworld",
        name: "Freshersworld",
        home: "https://www.freshersworld.com/jobs",
        coverage: "no",
        tier: "basic",
        logo: "FW",
        color: "#4338ca",
        note: "Fresher jobs via category/city slugs.",
        search: (kw) => `https://www.freshersworld.com/${slug(kw)}-jobs`,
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
      },
    ],
  },
  {
    id: "remote",
    title: "Remote job boards (worldwide)",
    hint: "Most are already fetched directly by ApplyAlter.",
    portals: [
      { id: "remotive", name: "Remotive", home: "https://remotive.com/remote-jobs/software-dev", coverage: "in", tier: "onsite", logo: "Rm", color: "#15803d", note: "Fetched automatically by ApplyAlter." },
      {
        id: "remoteok",
        name: "Remote OK",
        home: "https://remoteok.com",
        coverage: "in",
        tier: "basic",
        logo: "RO",
        color: "#dc2626",
        note: "Fetched automatically by ApplyAlter.",
        search: (kw) => `https://remoteok.com/remote-${slug(kw)}-jobs`,
      },
      { id: "jobicy", name: "Jobicy", home: "https://jobicy.com", coverage: "in", tier: "onsite", logo: "Jb", color: "#0284c7", note: "Fetched automatically by ApplyAlter." },
      { id: "himalayas", name: "Himalayas", home: "https://himalayas.app/jobs", coverage: "in", tier: "onsite", logo: "Hm", color: "#4f46e5", note: "Fetched automatically by ApplyAlter." },
      {
        id: "wwr",
        name: "We Work Remotely",
        home: "https://weworkremotely.com",
        coverage: "in",
        tier: "basic",
        logo: "WW",
        color: "#18181b",
        note: "Fetched automatically by ApplyAlter.",
        search: (kw) => `https://weworkremotely.com/remote-jobs/search?term=${enc(kw)}`,
      },
      {
        id: "workingnomads",
        name: "Working Nomads",
        home: "https://www.workingnomads.com/jobs",
        coverage: "no",
        tier: "basic",
        logo: "WN",
        color: "#0f766e",
        note: "Category slug links for remote roles.",
        search: (kw) => `https://www.workingnomads.com/remote-${slug(kw)}-jobs`,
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
        name: "Greenhouse, Lever & Ashby (X-Ray)",
        home: "https://www.google.com/search?q=site%3Ajob-boards.greenhouse.io",
        coverage: "partly",
        tier: "precision",
        logo: "AT",
        color: "#0f766e",
        note: "Direct startup & SaaS ATS openings with zero middleman agencies.",
        search: (kw, city) =>
          `https://www.google.com/search?q=${enc(`(site:boards.greenhouse.io OR site:job-boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com) "${kw}" "${city || "India"}"`)}&tbs=qdr:w`,
      },
      {
        id: "workday",
        name: "Workday career sites (X-Ray)",
        home: "https://www.google.com/search?q=site%3Amyworkdayjobs.com",
        coverage: "no",
        tier: "precision",
        logo: "Wd",
        color: "#0369a1",
        note: "Large MNCs, banks & enterprises on Workday (searchable cleanly via Google).",
        search: (kw, city) => `https://www.google.com/search?q=${enc(`site:myworkdayjobs.com "${kw}" "${city || "India"}"`)}&tbs=qdr:w`,
      },
      {
        id: "smartrecruiters",
        name: "SmartRecruiters (X-Ray)",
        home: "https://www.google.com/search?q=site%3Ajobs.smartrecruiters.com",
        coverage: "no",
        tier: "precision",
        logo: "SR",
        color: "#15803d",
        note: "Swiggy, Freshworks and Indian tech companies.",
        search: (kw, city) => `https://www.google.com/search?q=${enc(`site:jobs.smartrecruiters.com "${kw}" "${city || "India"}"`)}&tbs=qdr:w`,
      },
      {
        id: "darwinbox",
        name: "Darwinbox / Keka (X-Ray)",
        home: "https://www.google.com/search?q=site%3Adarwinbox.in",
        coverage: "no",
        tier: "precision",
        logo: "DB",
        color: "#7c3aed",
        note: "Indian startups & enterprise career portals.",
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
        name: "LinkedIn Hiring Posts",
        home: "https://www.linkedin.com/feed/",
        coverage: "no",
        tier: "precision",
        logo: "in",
        color: "#0284c7",
        note: "Founders & recruiters sharing direct emails / DMs.",
        search: (kw, city) =>
          `https://www.linkedin.com/search/results/content/?keywords=${enc(`hiring ${kw}${city ? ` ${city}` : ""}`)}&datePosted=${enc('"past-24h"')}&sortBy=${enc('"date_posted"')}`,
      },
      {
        id: "x",
        name: "X (Twitter) Live Hiring",
        home: "https://x.com",
        coverage: "no",
        tier: "precision",
        logo: "𝕏",
        color: "#18181b",
        note: "Latest startup hiring posts sorted chronologically.",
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
        search: (kw) => `https://www.reddit.com/r/developersIndia/search/?q=${enc(`hiring ${kw}`)}&sort=new`,
      },
    ],
  },
  {
    id: "govt",
    title: "Government jobs",
    hint: "Official portals only. Never pay anyone promising a government job.",
    portals: [
      { id: "ncs", name: "National Career Service", home: "https://www.ncs.gov.in", coverage: "no", tier: "onsite", logo: "NC", color: "#15803d", note: "Government of India job portal." },
      { id: "upsc", name: "UPSC", home: "https://upsc.gov.in", coverage: "no", tier: "onsite", logo: "UP", color: "#334155", note: "Civil services and central exams." },
      { id: "ssc", name: "SSC", home: "https://ssc.gov.in", coverage: "no", tier: "onsite", logo: "SS", color: "#334155", note: "Staff Selection Commission exams." },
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

const SYNONYM_CLUSTERS: string[][] = [
  ["React", "ReactJS", "React.js", "React JS", "Frontend Developer", "Frontend Engineer", "UI Developer"],
  ["Next.js", "NextJS", "React", "Frontend Developer", "Frontend Engineer"],
  ["Frontend", "Front End", "Frontend Developer", "Frontend Engineer", "React", "UI Developer"],
  ["Angular", "AngularJS", "Frontend Developer", "UI Developer"],
  ["Vue", "Vue.js", "VueJS", "Frontend Developer", "Frontend Engineer"],
  ["Node.js", "NodeJS", "Node JS", "Backend Developer", "Backend Engineer", "Express"],
  ["Python", "Python Developer", "Backend Developer", "Backend Engineer", "FastAPI", "Django", "Flask"],
  ["Java", "Java Developer", "Spring Boot", "Backend Developer", "Backend Engineer"],
  ["Full Stack", "Fullstack", "Full-Stack", "Full Stack Developer", "MERN", "Software Engineer"],
  ["Software Engineer", "Software Developer", "SDE", "Backend Developer", "Full Stack Developer"],
  ["Data Analyst", "Business Analyst", "Analytics", "BI Analyst", "SQL Analyst"],
  ["Data Scientist", "Machine Learning", "ML Engineer", "AI Engineer", "Data Science"],
  ["DevOps", "Site Reliability", "SRE", "Cloud Engineer", "Platform Engineer", "AWS"],
  ["Android", "Kotlin", "Android Developer", "Mobile Developer"],
  ["Flutter", "React Native", "Mobile Developer", "iOS Developer"],
  ["QA", "SDET", "Quality Assurance", "Automation Testing", "Test Engineer"],
  ["UI/UX", "Product Designer", "UX Designer", "UI Designer", "Figma"],
  ["Product Manager", "Associate Product Manager", "APM", "Product Owner"],
  ["Digital Marketing", "Growth Marketing", "Performance Marketing", "Marketing Associate", "SEO"],
  ["Content Writer", "Copywriter", "Content Marketing", "Technical Writer"],
  ["HR", "Talent Acquisition", "Recruiter", "People Operations"],
];

const qTerm = (s: string) => {
  const clean = s.replace(/"/g, "").trim();
  return clean ? `"${clean}"` : "";
};

/** Expand a role/keyword into spelling variants & closely equivalent titles so manual wording never hides jobs. */
export function expandRoleVariants(primaryRole: string, extraKeywords: string[] = []): string[] {
  const seed = primaryRole.trim();
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (v: string) => {
    const t = v.trim();
    const low = t.toLowerCase();
    if (t && !seen.has(low)) {
      seen.add(low);
      out.push(t);
    }
  };

  if (seed) add(seed);
  const seedLow = seed.toLowerCase();

  for (const cluster of SYNONYM_CLUSTERS) {
    if (seedLow && cluster.some((item) => item.toLowerCase() === seedLow || seedLow.includes(item.toLowerCase()) || item.toLowerCase().includes(seedLow))) {
      for (const item of cluster) add(item);
    }
  }

  for (const extra of extraKeywords) {
    if (out.length >= 8) break;
    add(extra);
  }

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
};

export type PrecisionResult = {
  url: string;
  query: string;
  paramsSummary: string[];
  variantLinks?: { label: string; url: string }[];
};

function linkedinExperienceCode(years: number | null | undefined): string {
  if (years === null || years === undefined || Number.isNaN(years)) return "";
  if (years <= 1) return "1,2";
  if (years <= 3) return "2,3";
  if (years <= 6) return "3,4";
  return "4,5";
}

export function buildDefaultExcludes(experienceYears: number | null | undefined, customExcludes: string[] = []): string[] {
  const list = [...customExcludes.map((x) => x.trim()).filter(Boolean)];
  const lowSet = new Set(list.map((x) => x.toLowerCase()));
  const defaults =
    experienceYears !== null && experienceYears !== undefined && experienceYears <= 1
      ? ["Unpaid", "Director", "Principal", "VP"]
      : ["Intern", "Internship", "Unpaid", "Training"];
  for (const d of defaults) {
    if (!lowSet.has(d.toLowerCase())) {
      lowSet.add(d.toLowerCase());
      list.push(d);
    }
  }
  return list.slice(0, 5);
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
  const excludes = input.excludeNoise || input.mode === "focused" ? buildDefaultExcludes(input.experienceYears, input.customExcludes) : [];

  const orTerms = `(${terms.map(qTerm).filter(Boolean).join(" OR ")})`;
  const skillOr = input.mode === "focused" && skills.length > 0 ? `(${skills.map(qTerm).join(" OR ")})` : "";
  const negUpper = excludes.length > 0 ? `NOT (${excludes.map(qTerm).join(" OR ")})` : "";
  const negMinus = excludes.length > 0 ? excludes.map((e) => `-${/\s/.test(e) ? qTerm(e) : e}`).join(" ") : "";

  const ageLabel = input.freshnessDays === 1 ? "Last 24h" : input.freshnessDays === 7 ? "Last 7 days" : "Last 30 days";
  const placeLabel = city || (input.workMode === "remote" ? "Remote" : "India");

  if (portal.id === "linkedin") {
    let kw = orTerms;
    if (skillOr) kw = `${kw} AND ${skillOr}`;
    if (negUpper) kw = `${kw} ${negUpper}`;
    const tpr = input.freshnessDays === 1 ? "r86400" : input.freshnessDays === 7 ? "r604800" : "r2592000";
    const wt = input.workMode === "remote" ? "&f_WT=2" : input.workMode === "hybrid" ? "&f_WT=3" : "";
    const expCode = input.useExperienceFilter ? linkedinExperienceCode(input.experienceYears) : "";
    const expParam = expCode ? `&f_E=${expCode}` : "";
    return {
      url: `https://www.linkedin.com/jobs/search/?keywords=${enc(kw)}&location=${enc(city || "India")}&f_TPR=${tpr}${wt}${expParam}&sortBy=DD`,
      query: kw,
      paramsSummary: [`${terms.length} variants`, placeLabel, ageLabel, "Newest first"],
    };
  }

  if (portal.id === "linkedin-posts") {
    const shortOr = `(${terms.slice(0, 4).map(qTerm).join(" OR ")})`;
    let kw = `("hiring" OR "looking for") AND ${shortOr}`;
    if (city) kw += ` AND ${qTerm(city)}`;
    if (excludes.length) kw += ` NOT (${excludes.slice(0, 3).map(qTerm).join(" OR ")})`;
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
    if (negMinus) q = `${q} ${negMinus}`;
    const remoteParam = input.workMode === "remote" ? "&sc=0kf%3Aattr(DSQF7)%3B" : "";
    return {
      url: `https://in.indeed.com/jobs?q=${enc(q)}&l=${enc(city || (input.workMode === "remote" ? "Remote" : "India"))}&fromage=${input.freshnessDays}&sort=date${remoteParam}`,
      query: q,
      paramsSummary: [`${terms.length} variants`, placeLabel, ageLabel],
    };
  }

  if (portal.id === "naukri") {
    const expParam =
      input.useExperienceFilter && typeof input.experienceYears === "number" && input.experienceYears >= 0
        ? `&experience=${Math.min(30, Math.round(input.experienceYears))}`
        : "";
    const wfhParam = input.workMode === "remote" ? "&wfhType=2" : input.workMode === "hybrid" ? "&wfhType=3" : "";
    const boolStr = `${terms.slice(0, 5).map(qTerm).join(" OR ")}${skillOr ? ` AND ${skillOr}` : ""}${negUpper ? ` ${negUpper}` : ""}`;
    return {
      url: `https://www.naukri.com/${inCity(terms[0], city)}?jobAge=${input.freshnessDays}${expParam}${wfhParam}`,
      query: boolStr,
      paramsSummary: [placeLabel, ageLabel, input.workMode === "remote" ? "WFH filter" : "Copy Boolean option"],
      variantLinks: terms.slice(0, 4).map((t) => ({
        label: t,
        url: `https://www.naukri.com/${inCity(t, city)}?jobAge=${input.freshnessDays}${expParam}${wfhParam}`,
      })),
    };
  }

  if (portal.id === "google") {
    const gTerms = terms.slice(0, 4).map(qTerm).join(" OR ");
    const q = `(${gTerms}) jobs ${city ? `"${city}"` : '"India"'}${negMinus ? ` ${negMinus}` : ""}`;
    return {
      url: `https://www.google.com/search?q=${enc(q)}&udm=8`,
      query: q,
      paramsSummary: [`${Math.min(4, terms.length)} variants`, placeLabel],
    };
  }

  if (["boards", "workday", "smartrecruiters", "darwinbox"].includes(portal.id)) {
    const siteExpr: Record<string, string> = {
      boards: "(site:boards.greenhouse.io OR site:job-boards.greenhouse.io OR site:jobs.lever.co OR site:jobs.ashbyhq.com)",
      workday: "site:myworkdayjobs.com",
      smartrecruiters: "site:jobs.smartrecruiters.com",
      darwinbox: "(site:darwinbox.in OR site:keka.com)",
    };
    const tPart = `(${terms.slice(0, 4).map(qTerm).join(" OR ")})`;
    const placePart = input.workMode === "remote" ? '"Remote"' : city ? `("${city}" OR "Remote")` : '("India" OR "Remote")';
    const q = `${siteExpr[portal.id]} ${tPart}${skillOr ? ` ${skillOr}` : ""} ${placePart}${negMinus ? ` ${negMinus}` : ""}`;
    const tbs = input.freshnessDays === 1 ? "qdr:d" : input.freshnessDays === 7 ? "qdr:w" : "qdr:m";
    return {
      url: `https://www.google.com/search?q=${enc(q)}&tbs=${tbs}`,
      query: q,
      paramsSummary: ["Direct ATS", placeLabel, ageLabel],
    };
  }

  if (portal.id === "x") {
    const q = `hiring (${terms.slice(0, 3).map(qTerm).join(" OR ")}) ("${city || "India"}" OR "Remote") -intern`;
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
      paramsSummary: [placeLabel],
      variantLinks: terms.slice(0, 3).map((t) => ({
        label: t,
        url: portal.search!(t, city),
      })),
    };
  }

  return null;
}
