import { Heart, Sparkles } from "lucide-react";
import Link from "next/link";

const PRODUCT_LINKS: [string, string][] = [
  ["/", "Home"],
  ["/features", "Features"],
  ["/chrome-extension", "Chrome extension"],
  ["/pricing", "Pricing"],
  ["/guides", "Guides"],
  ["/blog", "Blog & Hiring News"],
  ["/resume-builder", "Free resume builder"],
  ["/resume-score", "Free resume score"],
];

const ACCOUNT_LINKS: [string, string][] = [
  ["/signup", "Sign up"],
  ["/login", "Log in"],
  ["/about", "About"],
  ["/careers", "Careers"],
  ["/contact", "Contact"],
];

const LEGAL_LINKS: [string, string][] = [
  ["/privacy", "Privacy"],
  ["/terms", "Terms"],
  ["/refund-policy", "Refunds"],
  ["/security", "Security"],
  ["/status", "Status"],
];

export function SiteFooter({ wide = false }: { wide?: boolean }) {
  const containerCls = wide ? "max-w-[1440px] px-4 sm:px-6 lg:px-8" : "max-w-6xl px-5";

  return (
    <footer className="border-t border-border bg-surface">
      <div className={`mx-auto grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr] ${containerCls}`}>
        <div>
          <Link href="/" className="inline-flex items-center gap-2.5 transition hover:opacity-85">
            <span className="gradient-accent flex h-8 w-8 items-center justify-center rounded-lg text-white">
              <Sparkles className="h-4 w-4" aria-hidden />
            </span>
            <span className="font-semibold tracking-tight">ApplyAlter</span>
          </Link>
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted">
            A job-hunting agent for India. Find the right jobs, apply with a way in, and follow up.
          </p>
        </div>
        <FooterCol title="Product" links={PRODUCT_LINKS} />
        <FooterCol title="Account" links={ACCOUNT_LINKS} />
        <FooterCol title="Legal" links={LEGAL_LINKS} />
      </div>
      <div className="border-t border-border">
        <div className={`mx-auto flex flex-col items-center justify-between gap-3 py-6 text-xs text-muted sm:flex-row ${containerCls}`}>
          <p>© {new Date().getFullYear()} ApplyAlter. All rights reserved.</p>
          <p className="flex items-center gap-1.5 font-medium">
            Developed with <Heart className="h-3.5 w-3.5 fill-red-500 text-red-500 inline-block" aria-label="love" /> for job seekers in India
          </p>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <p className="text-sm font-semibold">{title}</p>
      <ul className="mt-4 space-y-2.5 text-sm text-muted">
        {links.map(([href, label]) => (
          <li key={href}>
            <Link href={href} className="transition hover:text-foreground">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
