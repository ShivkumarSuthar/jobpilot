import {
  AlarmClock,
  ArrowRight,
  BarChart3,
  ClipboardCheck,
  Check,
  CircleCheck,
  Clock,
  Download,
  FilePenLine,
  Handshake,
  Lock,
  MapPin,
  MessagesSquare,
  Minus,
  Plus,
  Puzzle,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  UserRound,
  X,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";

/* Public home page for logged-out visitors. Every claim here must match what the product actually does:
   no promised interview numbers, no invented testimonials or user counts, no "all jobs from everywhere".
   The hero preview uses made-up example companies, labelled as an example. */

export const metadata: Metadata = {
  title: "Get shortlisted, not just applied",
  description:
    "A job-hunting agent for India: fresh jobs every morning ranked against your resume, a tailored resume for each, application forms filled for you to check and submit, the recruiters and alumni to contact, and follow-up reminders.",
  openGraph: {
    title: "Get shortlisted, not just applied",
    description: "Fresh jobs ranked against your resume, tailored resumes, application forms filled in a click, recruiters and referrals to contact, and follow-ups.",
    type: "website",
  },
};

const SOURCES = [
  "Google Jobs",
  "Adzuna",
  "Jooble",
  "Greenhouse",
  "Lever",
  "Ashby",
  "Recruitee",
  "Remotive",
  "RemoteOK",
  "Himalayas",
  "We Work Remotely",
  "Company career pages",
];

const BEFORE_AFTER: { before: string; after: string }[] = [
  { before: "Scroll five job portals every morning", after: "One shortlist, ranked against your resume" },
  { before: "Same resume sent to every job", after: "A resume rewritten around each job's skills" },
  { before: "Type the same details into every application form", after: "Forms filled from your profile, the right resume attached" },
  { before: "Apply and hope someone reads it", after: "Recruiters and alumni to message, drafts ready" },
  { before: "Forget who you applied to last week", after: "A tracker with follow-up reminders" },
  { before: "Fall for a fee-charging 'job'", after: "Scams, ghost jobs and closed posts flagged" },
];

const STEPS = [
  { n: "01", title: "Add your resume", body: "Upload it once and pick the roles and cities you want. About two minutes." },
  { n: "02", title: "Get your best matches", body: "Every morning it searches job boards and career pages, drops scams and duplicates, and ranks the rest against you." },
  { n: "03", title: "Apply with a way in", body: "A resume tailored to the job, the form filled for you to check and submit, and the recruiters and alumni who can refer you." },
  { n: "04", title: "Follow up and improve", body: "Reminders when nobody replies, and your own numbers on what actually gets replies." },
];

const SMALL_FEATURES: { icon: ReactNode; title: string; body: string }[] = [
  { icon: <ShieldAlert className="h-5 w-5" />, title: "Fake jobs flagged", body: "Fee requests, WhatsApp-only contacts, ghost jobs open for months, and posts that have already closed." },
  { icon: <BarChart3 className="h-5 w-5" />, title: "Know what works", body: "Your reply and interview rate, and how tailoring, applying early, following up or the resume you sent changes it." },
  { icon: <MessagesSquare className="h-5 w-5" />, title: "Interview coach", body: "Prep packs tailored to the job with STAR outlines, plus AI mock interviews with live scoring." },
  { icon: <Puzzle className="h-5 w-5" />, title: "Save from any site", body: "Found a job on Naukri, LinkedIn or a career page? Save it with the Chrome extension in one click, or paste the link." },
];

const NOT = [
  "Submit applications or send messages for you. It fills a form when you ask, and you press Submit: bots get accounts banned and recruiters ignore them.",
  "Log in to LinkedIn or Naukri as you, or crawl them. The extension works only on the page you open, when you use it.",
  "Answer personal questions on forms (gender, category, date of birth) or store your passwords.",
  "Invent skills, numbers or experience in your resume.",
  "Promise a job. It helps you get noticed; the interview is yours.",
];

type PlanCard = { name: string; price: string; per: string; tag: string; points: string[]; cta: string; featured?: boolean };
type ApiPricing = {
  packs: { code: string; name: string; price_inr: number; coins: number }[];
  rates: Record<string, number>;
  signup_coins: number;
  purchase_days: number;
};

// What the pricing section shows if the backend can't be reached (the defaults in backend/agent/coins.py).
const FALLBACK: ApiPricing = {
  packs: [
    { code: "c99", name: "Starter", price_inr: 99, coins: 450 },
    { code: "c199", name: "Popular", price_inr: 199, coins: 1000 },
    { code: "c499", name: "Pro", price_inr: 499, coins: 2700 },
  ],
  rates: { score: 1, email: 1, linkedin_note: 1, form_answer: 1, cover_letter: 2, resume: 3, interview_prep: 3, people: 3, mock_interview: 8 },
  signup_coins: 100,
  purchase_days: 365,
};
const TAGS: Record<string, string> = { c99: "Try it out", c199: "A focused job search", c499: "Applying every day" };

/** Coin packs and prices as the admin set them (Admin -> Coins), cached for 5 minutes. */
async function loadPlans(): Promise<PlanCard[]> {
  let b = FALLBACK;
  try {
    const r = await fetch(`${process.env.BACKEND_URL ?? "http://localhost:8000"}/api/public/legal`, { next: { revalidate: 300 } });
    const got = r.ok ? ((await r.json()).billing as Partial<ApiPricing> | undefined) : undefined;
    // An older backend (plans, no coin rates) or a partial answer: keep the defaults rather than break the page.
    if (got && Array.isArray(got.packs) && got.packs.length && got.rates && typeof got.rates === "object")
      b = { ...FALLBACK, ...got } as ApiPricing;
  } catch {
    /* backend down: show the defaults */
  }
  const r = b.rates;
  const perApp = (r.score ?? 1) + (r.resume ?? 3) + (r.cover_letter ?? 2) + (r.email ?? 1);
  const valid = b.purchase_days % 365 === 0 ? `${b.purchase_days / 365} year` : `${b.purchase_days} days`;
  return [
    {
      name: "Free",
      price: "₹0",
      per: "to start",
      tag: "Try everything",
      points: [
        `${b.signup_coins} free coins when you sign up`,
        "Every matching job, the tracker and follow-ups",
        "Chrome extension, and forms filled from your profile",
        "Searches never cost coins",
      ],
      cta: "Start free",
    },
    ...b.packs.map((p) => ({
      name: p.name,
      price: `₹${p.price_inr.toLocaleString("en-IN")}`,
      per: `${p.coins.toLocaleString("en-IN")} coins`,
      tag: TAGS[p.code] ?? "",
      points: [
        `About ${Math.floor(p.coins / perApp)} full applications`,
        `Match score ${r.score ?? 1} · tailored resume ${r.resume ?? 3} · cover letter ${r.cover_letter ?? 2} coins`,
        `Interview prep ${r.interview_prep ?? 3} · recruiter search ${r.people ?? 3} coins`,
        `AI answers on application forms ${r.form_answer ?? 1} coin each`,
        `Valid for ${valid}, nothing renews`,
      ],
      cta: "Start free, buy later",
      featured: p.code === "c199",
    })),
  ];
}

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: "Is it really free?",
    a: "Yes. Job matches, the tracker and follow-ups are always free, and every new account gets free coins for AI match scores and tailored applications. When they run out, buy a coin pack with one UPI payment and use it at your own pace. Nothing renews automatically.",
  },
  {
    q: "Does it cover Naukri and LinkedIn?",
    a: "LinkedIn job listings arrive through Google Jobs. Naukri doesn't allow other apps to read its jobs, so for a job you find there (or on LinkedIn, Indeed or any career page), click the ApplyAlter Chrome extension while viewing it, or paste the link or description into the app. Either way you get the same score, tailored resume and recruiter search. A job-sites page lists every portal worth checking, with your search pre-filled.",
  },
  {
    q: "What does the Chrome extension do?",
    a: "It brings ApplyAlter to the job post. Click the icon on LinkedIn, Naukri, Indeed or a company's career page and a side panel opens: save the job and see your match score, tailor your resume, fill the job's application form, find recruiters and alumni with a note ready to copy, write the recruiter email or cover letter, prep for the interview, and track the application. It works only on the page you're on, when you use it, and never logs in, submits or sends messages for you.",
  },
  {
    q: "Will it apply to jobs for me?",
    a: "It does everything up to the Submit button, and you press it. On the application form it fills your details, attaches the resume and cover letter, and answers questions you've answered before; you check it and submit. Auto-apply bots get accounts flagged and recruiters ignore spray-and-pray applications, so the applications you send stay few, strong and yours.",
  },
  {
    q: "Which application forms can it fill?",
    a: "Greenhouse, Lever, Ashby, Recruitee, Workday, SuccessFactors, iCIMS, Taleo, LinkedIn Easy Apply, Indeed and most company career pages, including forms with several steps. It fills only empty fields: your name, contact details, address, experience, notice period, CTC and links from your Apply profile, attaches your tailored resume (or main resume) and cover letter as PDFs, and fills questions you've answered on earlier forms. Open questions like \"Why do you want to join?\" can be written with AI from your resume, 1 coin per answer. Personal questions (gender, category, date of birth) are always left for you.",
  },
  {
    q: "Does the tailored resume make things up?",
    a: "No. It reorders and rewrites using only facts from your resume, putting the skills a job asks for first. You can edit every line before downloading the PDF.",
  },
  {
    q: "Who sees my resume?",
    a: (
      <>
        Only you, until you choose to send it. It goes to the AI provider only to score jobs or write documents for you,
        and an employer gets it only when you submit their application form. Never sold or shared. You can download or
        delete everything any time. Details in the{" "}
        <Link href="/privacy" className="font-medium text-foreground underline underline-offset-2">
          Privacy Policy
        </Link>
        .
      </>
    ),
  },
  {
    q: "Which jobs is it best for?",
    a: "Tech and office roles in Indian cities, and remote roles, where job boards and career pages carry most openings.",
  },
];

/* ------------------------------------------------------------------ small pieces */

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-xs font-semibold tracking-[0.18em] text-muted uppercase">{children}</p>;
}

function SectionHead({ eyebrow, title, body }: { eyebrow: string; title: ReactNode; body?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">{title}</h2>
      {body && <p className="mt-4 text-base leading-relaxed text-pretty text-muted sm:text-lg">{body}</p>}
    </div>
  );
}

function ScoreRing({ value, size = 44 }: { value: number; size?: number }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="22" cy="22" r={r} fill="none" stroke="var(--border)" strokeWidth="4" />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="var(--foreground)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={`${(value / 100) * c} ${c}`}
        />
      </svg>
      <span className="text-[13px] font-bold tabular-nums">{value}</span>
    </span>
  );
}

const PREVIEW_JOBS = [
  {
    title: "Senior Frontend Engineer",
    company: "Northwind Labs",
    meta: "Bengaluru · Hybrid",
    posted: "6h ago",
    score: 92,
    have: ["React", "TypeScript", "Next.js"],
    miss: "GraphQL",
    verified: true,
    people: 3,
  },
  {
    title: "Full Stack Developer (MERN)",
    company: "Kestrel Pay",
    meta: "Pune · On-site",
    posted: "1d ago",
    score: 84,
    have: ["Node.js", "MongoDB", "React"],
    miss: "AWS",
    verified: true,
    people: 2,
  },
];

/* The hero visual: a static, illustrative slice of the dashboard. */
function ProductPreview() {
  return (
    <div className="relative">
      <div aria-hidden className="absolute -inset-6 -z-10 rounded-[2.5rem] bg-surface-2 blur-2xl sm:-inset-10" />
      <div className="card overflow-hidden rounded-2xl text-left shadow-[var(--shadow-lg)]">
        <div className="flex items-center gap-2 border-b border-border bg-surface-2 px-4 py-2.5">
          <span className="h-2.5 w-2.5 rounded-full bg-border" />
          <span className="h-2.5 w-2.5 rounded-full bg-border" />
          <span className="h-2.5 w-2.5 rounded-full bg-border" />
          <span className="ml-3 truncate text-xs text-muted">Today&apos;s matches · example</span>
        </div>

        <div className="space-y-3 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Good morning. 14 new matches.</p>
              <p className="text-xs text-muted">38 scanned · 9 duplicates and 2 scams removed</p>
            </div>
            <span className="hidden items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[11px] font-medium text-muted sm:inline-flex">
              <Clock className="h-3 w-3" /> 7:00 AM run
            </span>
          </div>

          {PREVIEW_JOBS.map((j, i) => (
            <div key={j.title} className={`rounded-xl border border-border bg-surface p-3.5 ${i === 0 ? "ring-1 ring-foreground" : ""}`}>
              <div className="flex items-start gap-3">
                <ScoreRing value={j.score} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="truncate text-sm font-semibold">{j.title}</p>
                    {j.verified && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium ring-1 ring-border ring-inset">
                        <ShieldCheck className="h-3 w-3" /> Verified
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
                    {j.company}
                    <span aria-hidden>·</span>
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <MapPin className="h-3 w-3" />
                      {j.meta}
                    </span>
                    <span aria-hidden>·</span>
                    {j.posted}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {j.have.map((s) => (
                      <span key={s} className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium">
                        <Check className="h-3 w-3" /> {s}
                      </span>
                    ))}
                    <span className="inline-flex items-center gap-1 rounded-md border border-dashed border-border px-1.5 py-0.5 text-[11px] text-muted">
                      <Minus className="h-3 w-3" /> {j.miss}
                    </span>
                  </div>
                </div>
              </div>
              {i === 0 && (
                <div className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3 text-[11px]">
                  <span className="flex items-center gap-1.5 font-medium">
                    <FilePenLine className="h-3.5 w-3.5" /> Tailored resume ready
                  </span>
                  <span className="flex items-center gap-1.5 font-medium">
                    <UserRound className="h-3.5 w-3.5" /> {j.people} people to contact
                  </span>
                </div>
              )}
            </div>
          ))}

          <div className="flex items-center gap-3 rounded-xl border border-dashed border-border p-3 text-xs">
            <AlarmClock className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 text-muted">
              <span className="font-medium text-foreground">Follow up with Lumen Health?</span> No reply in 7 days.
            </span>
            <span className="rounded-md bg-foreground px-2 py-1 text-[11px] font-semibold text-background">Draft</span>
          </div>
        </div>
      </div>

      {/* floating chip */}
      <div className="card absolute -bottom-5 -left-3 hidden items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium shadow-[var(--shadow-lg)] sm:flex">
        <ShieldAlert className="h-4 w-4" /> &ldquo;Pay ₹2,000 registration fee&rdquo; flagged as scam
      </div>
    </div>
  );
}

/* Set NEXT_PUBLIC_CHROME_STORE_URL once the extension is live on the Chrome Web Store; until then visitors
   download a zip (already pointing at this site, see app/extension/download) and load it in Developer mode. */
const CHROME_STORE_URL = process.env.NEXT_PUBLIC_CHROME_STORE_URL ?? "";

const INSTALL_STEPS: ReactNode[] = [
  <>Download the zip and unzip it (right-click, <b className="font-semibold text-foreground">Extract All</b>). You get a <b className="font-semibold text-foreground">applyalter-extension</b> folder with <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[12px] text-foreground">manifest.json</code> inside.</>,
  <>Open <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[12px] text-foreground">chrome://extensions</code> in Chrome and turn on <b className="font-semibold text-foreground">Developer mode</b> (top right).</>,
  <>Click <b className="font-semibold text-foreground">Load unpacked</b> and pick that folder (the one that has manifest.json, not the .zip). Then pin ApplyAlter from the puzzle icon in the toolbar.</>,
];

function ExtensionInstall() {
  if (CHROME_STORE_URL) {
    return (
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <a href={CHROME_STORE_URL} target="_blank" rel="noopener" className={buttonClass("primary", "lg")}>
          <Puzzle className="h-4 w-4" /> Add to Chrome
        </a>
        <span className="text-sm text-muted">Free · works in Chrome, Edge and Brave</span>
      </div>
    );
  }
  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <a href="/extension/download" download className={buttonClass("primary", "lg")}>
          <Download className="h-4 w-4" /> Download for Chrome
        </a>
        <span className="text-sm text-muted">Free · Chrome, Edge and Brave</span>
      </div>
      <details className="group mt-5 rounded-xl border border-border bg-background">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
          How to install (1 minute)
          <Plus className="h-4 w-4 shrink-0 transition group-open:rotate-45" />
        </summary>
        <ol className="space-y-3 border-t border-border px-4 py-4 text-sm leading-relaxed text-muted">
          {INSTALL_STEPS.map((s, i) => (
            <li key={i} className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-foreground text-[11px] font-bold text-background">
                {i + 1}
              </span>
              <span>{s}</span>
            </li>
          ))}
          <li className="pl-8 text-xs">Log in to ApplyAlter in the same browser, then open any job post and click the icon.</li>
        </ol>
      </details>
    </div>
  );
}

/* The extension filling an application form (illustrative, example company): the form with outlined answers and
   the side panel beside it. */
function ExtensionPreview() {
  const fields: { label: string; value: string; color: string }[] = [
    { label: "Full name", value: "Asha Rao", color: "#16a34a" },
    { label: "Phone", value: "+91 98765 43210", color: "#16a34a" },
    { label: "Notice period", value: "30 days", color: "#16a34a" },
    { label: "Open to night shifts?", value: "Yes", color: "#2563eb" },
    { label: "Why do you want to join Lumen Health?", value: "I've built payment flows for 4 years and…", color: "#7c3aed" },
  ];
  return (
    <div className="relative mx-auto w-full min-w-0 max-w-lg pb-8 sm:pb-14 lg:max-w-none">
      <div className="card overflow-hidden rounded-2xl">
        <div className="flex items-center gap-3 border-b border-border bg-surface-2 px-4 py-2.5">
          <span className="flex gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-border" />
            <span className="h-2.5 w-2.5 rounded-full bg-border" />
            <span className="h-2.5 w-2.5 rounded-full bg-border" />
          </span>
          <span className="min-w-0 flex-1 truncate rounded-md bg-background px-3 py-1 text-[11px] text-muted">
            lumenhealth.example.com/careers/backend-engineer/apply
          </span>
          <span className="gradient-accent flex h-6 w-6 shrink-0 items-center justify-center rounded-md ring-2 ring-foreground ring-offset-2 ring-offset-surface-2">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
        </div>
        <div className="space-y-2.5 p-5 pr-5 sm:pr-[15.5rem]">
          <p className="text-sm font-semibold">Apply: Backend Engineer, Payments</p>
          {fields.map((f) => (
            <div key={f.label}>
              <p className="text-[10px] font-semibold tracking-wide text-muted">{f.label}</p>
              <p className="truncate rounded-md bg-background px-2 py-1 text-xs" style={{ boxShadow: `inset 0 0 0 2px ${f.color}` }}>
                {f.value}
              </p>
            </div>
          ))}
          <p className="truncate rounded-md border border-dashed border-border px-2 py-1 text-[11px] text-muted">
            Resume: Asha_Rao_Resume_Lumen_Health.pdf ✓
          </p>
        </div>
      </div>

      <div className="card relative mx-auto mt-4 w-full max-w-[15rem] rounded-xl p-4 shadow-[var(--shadow-lg)] sm:absolute sm:top-14 sm:right-4 sm:mt-0 sm:w-[13rem]">
        <div className="flex items-center gap-2">
          <span className="gradient-accent flex h-6 w-6 items-center justify-center rounded-md">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <p className="text-sm font-semibold">Apply</p>
        </div>
        <p className="mt-2 text-[11px] leading-snug text-muted">Form found · 9 details · resume upload</p>
        <div className="mt-2 grid grid-cols-2 gap-1 rounded-md bg-surface-2 p-0.5 text-[10px] font-medium">
          <span className="rounded bg-background px-1.5 py-1 text-center shadow-sm">Tailored</span>
          <span className="px-1.5 py-1 text-center text-muted">Main</span>
        </div>
        <span className="mt-3 flex h-8 items-center justify-center rounded-lg bg-foreground text-xs font-semibold text-background">
          Fill this form
        </span>
        <p className="mt-2 text-[10px] leading-snug text-muted">You check it and press Submit.</p>
      </div>
      <p className="absolute bottom-0 left-1 text-[11px] text-muted">Example</p>
    </div>
  );
}

/* Mini visuals inside the big feature cards. */
function MatchVisual() {
  const have = ["React", "Node.js", "REST APIs", "MongoDB", "Git"];
  const miss = ["Docker", "System design"];
  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <div className="flex items-center gap-3">
        <ScoreRing value={88} size={52} />
        <div>
          <p className="text-sm font-semibold">Strong match</p>
          <p className="text-xs text-muted">Fits your 4 years and the role&apos;s level</p>
        </div>
      </div>
      <p className="mt-4 text-[11px] font-semibold tracking-wide text-muted uppercase">You have</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {have.map((s) => (
          <span key={s} className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium">
            <Check className="h-3 w-3" /> {s}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[11px] font-semibold tracking-wide text-muted uppercase">Worth adding</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {miss.map((s) => (
          <span key={s} className="inline-flex items-center gap-1 rounded-md border border-dashed border-border px-1.5 py-0.5 text-[11px] text-muted">
            <Minus className="h-3 w-3" /> {s}
          </span>
        ))}
      </div>
    </div>
  );
}

function ResumeVisual() {
  return (
    <div className="space-y-2 rounded-xl border border-border bg-background p-4 font-mono text-[11.5px] leading-relaxed">
      <p className="rounded-md bg-surface-2 px-2 py-1 text-muted line-through decoration-muted/60">
        Worked on checkout page (40k monthly users)
      </p>
      <p className="rounded-md bg-surface-2 px-2 py-1 font-medium ring-1 ring-foreground ring-inset">
        Built React + TypeScript checkout used by 40k monthly users
      </p>
      <p className="flex items-center gap-1.5 pt-1 font-sans text-[11px] text-muted">
        <Lock className="h-3 w-3" /> Only facts already in your resume
      </p>
    </div>
  );
}

function PeopleVisual() {
  const people = [
    { name: "Talent partner", note: "Recruiter at the company" },
    { name: "Engineering manager", note: "Likely hiring manager" },
    { name: "Alumni of your college", note: "Can refer you" },
  ];
  return (
    <div className="divide-y divide-border rounded-xl border border-border bg-background">
      {people.map((p) => (
        <div key={p.name} className="flex items-center gap-3 px-4 py-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-2">
            <UserRound className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold">{p.name}</span>
            <span className="block truncate text-[11px] text-muted">{p.note}</span>
          </span>
          <span className="text-[11px] font-medium underline underline-offset-2">Message</span>
        </div>
      ))}
    </div>
  );
}

function ApplyVisual() {
  const rows: { color: string; label: string; text: string }[] = [
    { color: "#16a34a", label: "From your profile", text: "Name, email, phone, city, experience, notice period, CTC, LinkedIn" },
    { color: "#2563eb", label: "Answered before", text: "\u201cAre you open to night shifts?\u201d Yes" },
    { color: "#7c3aed", label: "Written with AI", text: "\u201cWhy do you want to join us?\u201d from your resume" },
  ];
  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-background p-4">
      {rows.map((r) => (
        <div key={r.label} className="rounded-lg px-3 py-2" style={{ boxShadow: `inset 0 0 0 2px ${r.color}` }}>
          <p className="text-[11px] font-semibold tracking-wide uppercase" style={{ color: r.color }}>
            {r.label}
          </p>
          <p className="mt-0.5 truncate text-xs">{r.text}</p>
        </div>
      ))}
      <p className="flex items-center gap-1.5 pt-1 text-[11px] text-muted">
        <FilePenLine className="h-3 w-3" /> Asha_Rao_Resume_Northwind.pdf attached · you press Submit
      </p>
    </div>
  );
}

function FollowVisual() {
  const steps = [
    { day: "Day 0", text: "Applied with tailored resume", done: true },
    { day: "Day 7", text: "Follow-up drafted for you", done: true },
    { day: "Day 14", text: "Last nudge, then it lets go", done: false },
  ];
  return (
    <ol className="space-y-3 rounded-xl border border-border bg-background p-4">
      {steps.map((s) => (
        <li key={s.day} className="flex items-center gap-3 text-xs">
          <span
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
              s.done ? "bg-foreground text-background" : "border border-dashed border-muted"
            }`}
          >
            {s.done && <Check className="h-3 w-3" />}
          </span>
          <span className="w-12 shrink-0 font-semibold tabular-nums">{s.day}</span>
          <span className="text-muted">{s.text}</span>
        </li>
      ))}
    </ol>
  );
}

const BIG_FEATURES: { icon: ReactNode; title: string; body: string; visual: ReactNode; wide?: boolean; full?: boolean }[] = [
  {
    icon: <Target className="h-5 w-5" />,
    title: "A match score with reasons",
    body: "AI reads every job against your resume: a score, the skills you already have, and the ones you're missing. Jobs posted in the last two days come first.",
    visual: <MatchVisual />,
    wide: true,
  },
  {
    icon: <FilePenLine className="h-5 w-5" />,
    title: "A resume for each job",
    body: "Rewritten around the job's skills. Edit any line and download a clean PDF.",
    visual: <ResumeVisual />,
  },
  {
    icon: <Handshake className="h-5 w-5" />,
    title: "Recruiters and referrals",
    body: "Who to contact at the company, with messages ready to copy and send yourself.",
    visual: <PeopleVisual />,
  },
  {
    icon: <AlarmClock className="h-5 w-5" />,
    title: "Follow-ups that happen",
    body: "A week with no reply? A ready follow-up, at most twice, then it lets go. Your tracker keeps every application in one place.",
    visual: <FollowVisual />,
    wide: true,
  },
  {
    icon: <ClipboardCheck className="h-5 w-5" />,
    title: "Application forms in a click",
    body: "On Workday, Greenhouse, Lever, LinkedIn Easy Apply, Indeed and most career pages, the Chrome extension fills the form from your Apply profile, attaches the resume tailored to that job and your cover letter, and fills questions you answered before. Open questions can be written with AI. You check it and press Submit, and the job moves to Applied.",
    visual: <ApplyVisual />,
    full: true,
  },
];

/* ------------------------------------------------------------------ page */

export default async function WelcomePage() {
  const PLANS = await loadPlans();
  return (
    <div className="flex min-h-screen flex-col overflow-x-clip">
      <PublicHeader active="home" />

      <main className="flex-1">
        {/* hero */}
        <section className="relative">
          <div aria-hidden className="hero-grid pointer-events-none absolute inset-0 -z-10" />
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-14 pb-20 sm:pt-20 lg:grid-cols-[1.05fr_1fr] lg:gap-12 lg:pt-24 lg:pb-28">
            <div className="fade-up text-center lg:text-left">
              <a
                href="#extension"
                className="group inline-flex items-center gap-2 rounded-full border border-border bg-surface py-1 pr-3 pl-1 text-xs font-medium text-muted transition hover:text-foreground"
              >
                <span className="rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background">New</span>
                Application forms filled in a click
                <ArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" />
              </a>
              <h1 className="mt-6 text-[2.6rem] leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl lg:text-[4.1rem]">
                Get shortlisted,
                <br />
                <span className="text-muted">not just applied.</span>
              </h1>
              <p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-pretty text-muted lg:mx-0">
                ApplyAlter finds fresh jobs that fit your resume, tailors your resume to each one, fills the application form
                for you to check and submit, shows you who to contact for a referral, and reminds you to follow up. Thirty
                focused minutes a day instead of hours of scrolling.
              </p>
              <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
                <Link href="/signup" className={buttonClass("primary", "lg")}>
                  Start free <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href="/resume-builder" className={buttonClass("secondary", "lg")}>
                  Build my resume
                </Link>
                <Link href="/resume-score" className={buttonClass("ghost", "lg")}>
                  Score my resume
                </Link>
              </div>
              <ul className="mt-7 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm text-muted lg:justify-start">
                {["Free to start", "No card needed", "Made for India"].map((x) => (
                  <li key={x} className="flex items-center gap-1.5">
                    <CircleCheck className="h-4 w-4 text-foreground" /> {x}
                  </li>
                ))}
              </ul>
            </div>
            <div className="fade-up mx-auto w-full max-w-lg [animation-delay:120ms] lg:max-w-none">
              <ProductPreview />
            </div>
          </div>
        </section>

        {/* sources */}
        <section aria-label="Where jobs come from" className="border-y border-border bg-surface py-8">
          <p className="px-5 text-center text-xs font-medium tracking-wide text-muted">
            Searches every morning across job boards and the hiring systems companies post on
          </p>
          <div className="marquee mt-5">
            <div className="marquee-track">
              {[...SOURCES, ...SOURCES].map((s, i) => (
                <span key={i} aria-hidden={i >= SOURCES.length} className="shrink-0 text-base font-semibold tracking-tight text-muted sm:text-lg">
                  {s}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* before / after */}
        <section className="mx-auto max-w-5xl px-5 py-20 sm:py-28">
          <SectionHead
            eyebrow="Why ApplyAlter"
            title="Job hunting is a numbers game. Until it isn't."
            body="Sending a hundred generic applications gets silence. A few well-aimed ones, with a referral and a follow-up, get calls."
          />
          <div className="mt-12 overflow-hidden rounded-2xl border border-border">
            <div className="grid grid-cols-2 bg-surface-2 text-xs font-semibold tracking-wide uppercase">
              <span className="px-4 py-3 text-muted sm:px-6">The usual way</span>
              <span className="border-l border-border px-4 py-3 sm:px-6">With ApplyAlter</span>
            </div>
            {BEFORE_AFTER.map((r) => (
              <div key={r.before} className="grid grid-cols-2 border-t border-border bg-surface text-sm">
                <span className="flex gap-2.5 px-4 py-4 text-muted sm:px-6">
                  <X className="mt-0.5 h-4 w-4 shrink-0" /> {r.before}
                </span>
                <span className="flex gap-2.5 border-l border-border px-4 py-4 font-medium sm:px-6">
                  <Check className="mt-0.5 h-4 w-4 shrink-0" /> {r.after}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* how it works */}
        <section id="how" className="scroll-mt-20 border-y border-border bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
            <SectionHead eyebrow="How it works" title="Set it up once. Wake up to a shortlist." />
            <ol className="relative mt-14 grid gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
              <span aria-hidden className="absolute top-5 right-[12%] left-[12%] hidden h-px bg-border lg:block" />
              {STEPS.map((s) => (
                <li key={s.n} className="relative text-center lg:px-2">
                  <span className="relative mx-auto flex h-10 w-10 items-center justify-center rounded-full border-2 border-foreground bg-surface text-xs font-bold tabular-nums">
                    {s.n}
                  </span>
                  <h3 className="mt-5 text-lg font-semibold">{s.title}</h3>
                  <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-muted">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* features */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20 sm:py-28">
          <SectionHead
            eyebrow="Features"
            title={<>Everything between &ldquo;found a job&rdquo; and &ldquo;got the call&rdquo;</>}
          />
          <div className="mt-14 grid gap-5 md:grid-cols-5">
            {BIG_FEATURES.map((f) => (
              <div
                key={f.title}
                className={`card flex min-w-0 flex-col gap-6 p-6 sm:p-7 ${f.full ? "md:col-span-5" : f.wide ? "md:col-span-3" : "md:col-span-2"} ${
                  f.wide || f.full ? "lg:flex-row lg:items-center" : ""
                }`}
              >
                <div className={f.wide || f.full ? "lg:flex-1" : ""}>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft">{f.icon}</span>
                  <h3 className="mt-4 text-lg font-semibold">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{f.body}</p>
                </div>
                <div className={`mt-auto ${f.full ? "lg:mt-0 lg:w-[46%] lg:shrink-0" : f.wide ? "lg:mt-0 lg:w-[52%] lg:shrink-0" : ""}`}>{f.visual}</div>
              </div>
            ))}
          </div>
          <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {SMALL_FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl border border-border p-5 transition hover:border-foreground">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft">{f.icon}</span>
                <h3 className="mt-4 font-semibold">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* chrome extension */}
        <section id="extension" className="scroll-mt-20 border-y border-border bg-surface">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-20 sm:py-28 lg:grid-cols-2 lg:gap-16">
            <div className="min-w-0">
              <Eyebrow>Chrome extension</Eyebrow>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                All of ApplyAlter, right next to the job post.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
                On LinkedIn, Naukri, Indeed or any company&apos;s career page, click the ApplyAlter icon. A side panel opens
                beside the job: save it, see your match, tailor your resume, fill the application form and reach the
                recruiter without switching tabs. Pick another job in the list and the panel follows.
              </p>
              <ul className="mt-7 space-y-3 text-sm">
                {[
                  "Match score with the skills you have and the ones you're missing",
                  "A resume tailored to the job, downloaded as a PDF",
                  "Application forms filled from your profile, with your tailored resume and cover letter attached, step by step on multi-page forms",
                  "Questions you answered before filled again; open questions written with AI if you want",
                  "Recruiters, alumni and ex-colleagues, with a note or email ready to copy",
                  "Interview prep pack, application status and follow-up reminders",
                  "Works only on the page you're on, when you use it, and never submits or messages for you",
                ].map((x) => (
                  <li key={x} className="flex gap-2.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0" /> {x}
                  </li>
                ))}
              </ul>
              <ExtensionInstall />
            </div>
            <ExtensionPreview />
          </div>
        </section>

        {/* free resume builder + score */}
        <section className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
          <div className="relative overflow-hidden rounded-3xl bg-foreground px-6 py-10 text-background sm:px-12 sm:py-14">
            <div aria-hidden className="hero-grid-inverse pointer-events-none absolute inset-0" />
            <div className="relative grid items-center gap-8 md:grid-cols-[1.3fr_1fr]">
              <div>
                <p className="text-xs font-semibold tracking-[0.18em] uppercase opacity-60">Free tools · no account needed</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                  Build your resume &amp; see how it scores
                </h2>
                <p className="mt-4 max-w-lg leading-relaxed opacity-75">
                  Build an ATS-friendly resume with 3 recruiter-approved templates and live A4 preview without logging in,
                  or compare your existing resume against real jobs for your role. Sign up free when you&apos;re ready to
                  download PDFs and unlock AI review.
                </p>
              </div>
              <div className="flex flex-wrap gap-3 md:justify-end">
                <Link
                  href="/resume-builder"
                  className="inline-flex h-12 items-center gap-2 rounded-xl bg-background px-6 font-bold text-foreground transition hover:opacity-90"
                >
                  Build my resume <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/resume-score"
                  className="inline-flex h-12 items-center gap-2 rounded-xl border border-background/35 px-5 font-semibold text-background transition hover:bg-background/10"
                >
                  Score my resume
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* honesty */}
        <section className="border-y border-border bg-surface">
          <div className="mx-auto grid max-w-5xl gap-10 px-5 py-20 md:grid-cols-[1fr_1.3fr] md:gap-16">
            <div>
              <Eyebrow>Our principles</Eyebrow>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight">What ApplyAlter won&apos;t do</h2>
              <p className="mt-4 leading-relaxed text-muted">
                On purpose. These shortcuts hurt your chances more than they help, and your accounts and reputation are
                worth more than a faster click.
              </p>
            </div>
            <ul className="space-y-3">
              {NOT.map((n) => (
                <li key={n} className="flex gap-3 rounded-xl border border-border bg-background p-4 text-sm leading-relaxed">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-foreground">
                    <X className="h-3 w-3" />
                  </span>
                  <span>{n}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* pricing */}
        <section id="pricing" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20 sm:py-28">
          <SectionHead
            eyebrow="Pricing"
            title="Start free. Pay only for what you use."
            body="Every AI action costs a few coins; searching, tracking and follow-ups are free. One UPI payment, nothing that renews on its own. A full application is a match score, tailored resume, cover letter and recruiter email for one job."
          />
          <div className="mt-14 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
            {PLANS.map((p) => (
              <div
                key={p.name}
                className={`relative flex flex-col rounded-2xl p-7 ${
                  p.featured ? "border-2 border-foreground bg-surface shadow-[var(--shadow-lg)]" : "border border-border bg-surface"
                }`}
              >
                {p.featured && (
                  <span className="absolute -top-3 left-7 rounded-full bg-foreground px-3 py-1 text-[11px] font-semibold text-background">
                    Most popular
                  </span>
                )}
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-semibold">{p.name}</h3>
                </div>
                <p className="mt-1 text-sm text-muted">{p.tag}</p>
                <p className="mt-5 flex items-baseline gap-1.5">
                  <span className="text-3xl font-semibold tracking-tight">{p.price}</span>
                  <span className="text-sm text-muted">/ {p.per}</span>
                </p>
                <ul className="mt-6 space-y-2.5 border-t border-border pt-6 text-sm">
                  {p.points.map((pt) => (
                    <li key={pt} className="flex gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0" /> {pt}
                    </li>
                  ))}
                </ul>
                <Link href="/signup" className={buttonClass(p.featured ? "primary" : "secondary", "lg", "mt-8 w-full")}>
                  {p.cta}
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ as structured data, for search engines and AI assistants (string answers only) */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: FAQ.filter((f) => typeof f.a === "string").map((f) => ({
                "@type": "Question",
                name: f.q,
                acceptedAnswer: { "@type": "Answer", text: f.a },
              })),
            }).replace(/</g, "\\u003c"),
          }}
        />
        {/* faq */}
        <section id="faq" className="scroll-mt-20 border-t border-border bg-surface">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:py-28 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
            <div>
              <Eyebrow>FAQ</Eyebrow>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Questions, answered</h2>
              <p className="mt-4 leading-relaxed text-muted">
                Something else?{" "}
                <Link href="/contact" className="font-medium text-foreground underline underline-offset-2">
                  Get in touch
                </Link>
                .
              </p>
            </div>
            <div className="divide-y divide-border border-y border-border">
              {FAQ.map((f, i) => (
                <details key={f.q} name="faq" className="group py-5" open={i === 0}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-medium [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border transition group-open:rotate-45">
                      <Plus className="h-3.5 w-3.5" />
                    </span>
                  </summary>
                  <p className="mt-3 pr-10 text-sm leading-relaxed text-muted">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* final cta */}
        <section className="relative border-t border-border">
          <div aria-hidden className="hero-grid pointer-events-none absolute inset-0 -z-10" />
          <div className="mx-auto max-w-3xl px-5 py-24 text-center sm:py-32">
            <h2 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Your next job search, organised.</h2>
            <p className="mx-auto mt-5 max-w-xl text-lg text-muted">
              Two minutes to set up. Tomorrow morning, your first shortlist.
            </p>
            <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href="/signup" className={buttonClass("primary", "lg")}>
                Create your free account <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/login" className={buttonClass("secondary", "lg")}>
                I have an account
              </Link>
            </div>
            <ul className="mt-7 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted">
              {["Free tier to start", "Nothing auto-renews", "Delete your data any time"].map((x) => (
                <li key={x} className="flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-foreground" /> {x}
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
