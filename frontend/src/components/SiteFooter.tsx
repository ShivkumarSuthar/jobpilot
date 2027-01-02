import Link from "next/link";
import { BrandLockup } from "@/components/BrandMark";
import { CHROME_STORE_URL, SOCIAL_LINKS } from "@/lib/site";

// Every public page links here, so people and search engines can reach each page from anywhere. Keep each list
// short and in one column: a footer is scanned, not read.
const COLUMNS: { title: string; links: [string, string][]; twoCol?: boolean }[] = [
  {
    title: "Product",
    links: [
      ["/features", "Features"],
      ["/how-it-works", "How it works"],
      ["/chrome-extension", "Chrome extension"],
      ["/pricing", "Pricing"],
      ["/jobs-in", "Jobs by city"],
    ],
  },
  {
    title: "Free tools",
    twoCol: true,
    links: [
      ["/resume-builder", "Resume builder"],
      ["/resume-score", "Resume score"],
      ["/ats-resume-checker", "ATS checker"],
      ["/resume-keyword-checker", "Keyword checker"],
      ["/resume-bullet-checker", "Bullet point checker"],
      ["/resume-length-checker", "Length checker"],
      ["/fake-job-checker", "Fake job checker"],
      ["/linkedin-profile-checker", "LinkedIn checker"],
      ["/naukri-profile-checker", "Naukri checker"],
      ["/fresher-resume-checker", "Fresher resume checker"],
    ],
  },
  {
    title: "Guides",
    links: [
      ["/why-no-interview-calls", "No interview calls?"],
      ["/naukri-auto-apply", "Naukri auto apply"],
      ["/linkedin-easy-apply-autofill", "LinkedIn Easy Apply autofill"],
      ["/best-ai-job-search-tools-india", "Best AI-powered job tools"],
      ["/ai-resume-tailoring", "Resume tailoring"],
      ["/ai-resume-job-matching", "Job matching"],
      ["/job-application-tracker", "Application tracker"],
      ["/recruiter-outreach", "Recruiter outreach"],
      ["/profile-optimizer", "Profile optimizer"],
      ["/guides", "All guides"],
    ],
  },
  {
    title: "Company",
    links: [
      ["/about", "About"],
      ["/blog", "Blog"],
      ["/careers", "Careers"],
      ["/contact", "Contact"],
      ["/security", "Security"],
    ],
  },
];

const LEGAL_LINKS: [string, string][] = [
  ["/privacy", "Privacy"],
  ["/terms", "Terms"],
  ["/refund-policy", "Refunds"],
  ["/status", "Status"],
];

// cta={false} where the page already ends with its own sign-up section (the landing page)
export function SiteFooter({ wide = false, cta = true }: { wide?: boolean; cta?: boolean }) {
  const containerCls = wide ? "max-w-[1440px] px-4 sm:px-6 lg:px-8" : "max-w-[1240px] px-5 sm:px-8";

  return (
    <footer className="overflow-hidden bg-[var(--deep)] text-[var(--on-deep-chip)]">
      <div
        className={`mx-auto grid grid-cols-1 gap-12 pt-16 pb-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,3.6fr)] lg:gap-12 ${containerCls}`}
      >
        {/* Who we are + the two actions */}
        <div>
          <Link prefetch={false} href="/" className="focus-ring inline-flex items-center rounded-[8px] transition hover:opacity-85">
            <BrandLockup variant="dark" iconSize={30} textClassName="text-[20px]" />
          </Link>
          <p className="mt-4 max-w-[320px] text-[15px] leading-[1.55] text-[var(--on-deep-muted)]">
            AI-powered job assistant for India. Check your match, tailor your resume honestly, and fill forms fast.
          </p>
          <div className="mt-6 flex flex-wrap gap-2.5">
            {cta && (
              <Link prefetch={false}
                href="/signup"
                className="focus-ring inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[var(--green)] px-5 text-[15px] font-semibold text-white transition hover:bg-[var(--green-hover)]"
              >
                Start free
              </Link>
            )}
            <a
              href={CHROME_STORE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring hidden min-h-[44px] items-center justify-center rounded-[12px] px-5 text-[15px] font-semibold text-[var(--on-deep-chip)] lg:inline-flex shadow-[inset_0_0_0_1.5px_var(--on-deep-line)] transition hover:shadow-[inset_0_0_0_1.5px_var(--on-deep-chip)]"
            >
              Add to Chrome
            </a>
          </div>
          <nav aria-label="Social links" className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[14px]">
            {SOCIAL_LINKS.map((s) => (
              <a
                key={s.label}
                href={s.href}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring rounded text-[var(--on-deep-muted)] transition hover:text-[var(--on-deep-chip)]"
              >
                {s.label}
              </a>
            ))}
          </nav>
        </div>

        {/* Product, Free tools (2 columns), Guides, Company */}
        <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-5">
          {COLUMNS.map((col) => (
            <div key={col.title} className={col.twoCol ? "col-span-2" : undefined}>
              <p className="text-[13px] font-semibold tracking-[0.04em] text-[var(--on-deep-accent)]">{col.title}</p>
              <ul className={col.twoCol ? "mt-4 grid grid-cols-2 gap-x-6 gap-y-2.5" : "mt-4 flex flex-col gap-2.5"}>
                {col.links.map(([href, label]) => (
                  <li key={href}>
                    <Link prefetch={false}
                      href={href}
                      className="focus-ring rounded text-[15px] text-[var(--on-deep-faint)] transition hover:text-[var(--on-deep-chip)]"
                    >
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      {/* Bottom bar: copyright + legal */}
      <div className={`mx-auto ${containerCls}`}>
        <div className="flex flex-col gap-3 border-t border-[var(--on-deep-line)] py-6 text-[13px] text-[var(--on-deep-muted)] sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} ApplyAlter · Made in India</p>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {LEGAL_LINKS.map(([href, label]) => (
              <li key={href}>
                <Link prefetch={false} href={href} className="focus-ring rounded transition hover:text-[var(--on-deep-chip)]">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
