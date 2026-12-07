import Link from "next/link";
import { BrandLockup } from "@/components/BrandMark";

const PRODUCT_LINKS: [string, string][] = [
  ["/features", "Features"],
  ["/chrome-extension", "Chrome extension"],
  ["/pricing", "Pricing"],
  ["/status", "Status"],
];

const FREE_TOOL_LINKS: [string, string][] = [
  ["/resume-builder", "Resume builder"],
  ["/resume-score", "Resume score"],
  ["/ats-resume-checker", "ATS checker"],
  ["/resume-keyword-checker", "Keyword checker"],
  ["/fake-job-checker", "Fake job checker"],
  ["/linkedin-profile-checker", "LinkedIn checker"],
  ["/jobs-in", "Jobs by city"],
];

// Guides that answer one search each; linked here so people and search engines can reach them from every page.
const GUIDE_LINKS: [string, string][] = [
  ["/ai-resume-tailoring", "Resume tailoring"],
  ["/ai-resume-job-matching", "Job matching"],
  ["/job-application-tracker", "Application tracker"],
  ["/recruiter-outreach", "Recruiter outreach"],
  ["/profile-optimizer", "Profile optimizer"],
  ["/guides", "All guides"],
  ["/blog", "Blog"],
];

const COMPANY_LINKS: [string, string][] = [
  ["/about", "About"],
  ["/careers", "Careers"],
  ["/contact", "Contact"],
  ["/security", "Security"],
];

const LEGAL_LINKS: [string, string][] = [
  ["/privacy", "Privacy"],
  ["/terms", "Terms"],
  ["/refund-policy", "Refunds"],
];

// cta={false} where the page already ends with its own sign-up section (the landing page)
export function SiteFooter({ wide = false, cta = true }: { wide?: boolean; cta?: boolean }) {
  const containerCls = wide ? "max-w-[1440px] px-4 sm:px-6 lg:px-8" : "max-w-[1240px] px-5 sm:px-8";

  return (
    <footer className="bg-[var(--deep)] text-[var(--on-deep-chip)]">
      {/* Top band: who we are + one action */}
      <div className={`mx-auto flex flex-col gap-6 pt-14 pb-10 sm:flex-row sm:items-end sm:justify-between ${containerCls}`}>
        <div>
          <Link href="/" className="focus-ring inline-flex items-center rounded-md transition hover:opacity-85">
            <BrandLockup variant="dark" iconSize={30} textClassName="text-[20px]" gapClassName="gap-2.5" />
          </Link>
          <p className="mt-3 max-w-sm text-[15px] leading-[1.5] text-[var(--on-deep-muted)]">
            Fewer applications, better ones, and nothing invented. Made in India.
          </p>
        </div>
        {cta && (
        <Link
          href="/signup"
          className="focus-ring inline-flex shrink-0 items-center justify-center self-start rounded-[10px] bg-[var(--green)] px-5 py-3 text-[15px] font-semibold text-[var(--accent-fg)] transition hover:bg-[var(--gdark)] sm:self-auto"
        >
          Start free
        </Link>
        )}
      </div>

      {/* Link grid: long lists get two inner columns so nothing runs tall or wraps */}
      <div className={`mx-auto ${containerCls}`}>
        <div className="grid grid-cols-2 gap-x-8 gap-y-10 border-t border-[var(--on-deep-line)] py-10 lg:grid-cols-6">
          <FooterCol title="Product" links={PRODUCT_LINKS} />
          <FooterCol title="Company" links={COMPANY_LINKS} className="lg:order-last" />
          <FooterCol title="Free tools" links={FREE_TOOL_LINKS} split />
          <FooterCol title="Guides" links={GUIDE_LINKS} split />
        </div>
      </div>

      {/* Bottom bar: copyright + legal */}
      <div className="border-t border-[var(--on-deep-line)]">
        <div
          className={`mx-auto flex flex-col gap-3 py-5 text-[13px] text-[var(--on-deep-muted)] sm:flex-row sm:items-center sm:justify-between ${containerCls}`}
        >
          <p>© {new Date().getFullYear()} ApplyAlter. All rights reserved.</p>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {LEGAL_LINKS.map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="focus-ring rounded transition hover:text-[var(--on-deep-chip)]">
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

function FooterCol({
  title,
  links,
  split = false,
  className = "",
}: {
  title: string;
  links: [string, string][];
  split?: boolean;
  className?: string;
}) {
  return (
    <div className={`flex flex-col gap-4 ${split ? "col-span-2" : ""} ${className}`}>
      <b className="font-mono text-[12px] font-semibold tracking-[0.12em] text-[var(--on-deep-accent)] uppercase">{title}</b>
      <ul className={split ? "grid grid-cols-2 gap-x-6 gap-y-3" : "flex flex-col gap-3"}>
        {links.map(([href, label]) => (
          <li key={href}>
            <Link
              href={href}
              className="focus-ring rounded text-[15px] text-[var(--on-deep-faint)] transition hover:text-[var(--on-deep-chip)] hover:underline hover:underline-offset-4"
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
