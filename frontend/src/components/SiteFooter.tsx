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
  ["/ats-resume-checker", "ATS resume checker"],
  ["/resume-keyword-checker", "Resume keyword checker"],
  ["/fake-job-checker", "Fake job checker"],
  ["/linkedin-profile-checker", "LinkedIn profile checker"],
  ["/jobs-in", "Jobs by city & role"],
];

// Guides that answer one search each; linked here so people and search engines can reach them from every page.
const GUIDE_LINKS: [string, string][] = [
  ["/ai-resume-tailoring", "AI resume tailoring"],
  ["/ai-resume-job-matching", "AI job matching"],
  ["/job-application-tracker", "Job application tracker"],
  ["/recruiter-outreach", "Recruiter outreach"],
  ["/profile-optimizer", "Naukri & LinkedIn profile optimizer"],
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

export function SiteFooter({ wide = false }: { wide?: boolean }) {
  const containerCls = wide ? "max-w-[1440px] px-4 sm:px-6 lg:px-8" : "max-w-[1240px] px-5 sm:px-8";

  return (
    <footer className="bg-[#12372a] text-white">
      <div
        className={`mx-auto grid gap-8 py-12 sm:grid-cols-2 lg:grid-cols-[1.3fr_1fr_1fr_1.2fr_1fr_1fr] ${containerCls}`}
      >
        <div>
          <Link href="/" className="focus-ring inline-flex items-center rounded-md transition hover:opacity-85">
            <BrandLockup variant="dark" iconSize={28} textClassName="text-[18px]" gapClassName="gap-2.5" />
          </Link>
          <p className="mt-3 max-w-xs text-[15px] leading-[1.5] text-[#a9c7b8]">
            Apply smart. Learn more. Made in India.
          </p>
        </div>
        <FooterCol title="Product" links={PRODUCT_LINKS} />
        <FooterCol title="Free tools" links={FREE_TOOL_LINKS} />
        <FooterCol title="Guides" links={GUIDE_LINKS} />
        <FooterCol title="Company" links={COMPANY_LINKS} />
        <FooterCol title="Legal" links={LEGAL_LINKS} />
      </div>
      <div className="border-t border-[#1d4a39]">
        <div
          className={`mx-auto flex flex-col items-center justify-between gap-3 py-5 text-[13px] text-[#a9c7b8] sm:flex-row ${containerCls}`}
        >
          <p>© {new Date().getFullYear()} ApplyAlter. All rights reserved.</p>
          <p>Fewer applications, better ones, and nothing invented.</p>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div className="flex flex-col gap-2.5 text-[15px]">
      <b className="font-bold text-white">{title}</b>
      <ul className="flex flex-col gap-2.5">
        {links.map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="focus-ring rounded text-[#cfe0d6] transition hover:text-white">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
