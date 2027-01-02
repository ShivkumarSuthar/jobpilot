import Link from "next/link";
import { PublicHeader } from "@/components/PublicHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { buttonClass } from "@/components/ui";

export function NotFoundView() {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-5 py-16">
        <div className="mx-auto max-w-lg text-center">
          <h1 className="text-[32px] leading-[1.1] text-balance sm:text-[40px]">We couldn&apos;t find that page</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-pretty text-muted sm:text-[16px]">
            The link may be old or mistyped. Start again from the home page, or check your resume for free.
          </p>
          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/" className={buttonClass("primary", "lg")}>
              Go to the home page
            </Link>
            <Link href="/resume-score" className={buttonClass("secondary", "lg")}>
              Check my resume
            </Link>
          </div>
          <p className="mt-6 text-[13px] text-muted">
            Followed a link from us?{" "}
            <Link href="/contact" className="font-semibold text-foreground underline">
              Tell us about it
            </Link>
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
