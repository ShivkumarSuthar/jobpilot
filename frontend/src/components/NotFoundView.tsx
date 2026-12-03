import { ArrowLeft, Compass, Home } from "lucide-react";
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
          <p className="font-mono text-xs font-semibold tracking-[0.2em] text-muted uppercase">404 · Not found</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">We couldn&apos;t find that page</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted sm:text-base">
            The link may be outdated or mistyped. You can head back to the homepage, explore ApplyAlter features, or
            check your resume score for free.
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link href="/" className={buttonClass("primary", "lg")}>
              <Home className="h-4 w-4" aria-hidden /> Go home
            </Link>
            <Link href="/features" className={buttonClass("secondary", "lg")}>
              <Compass className="h-4 w-4" aria-hidden /> Features
            </Link>
            <Link href="/contact" className={buttonClass("ghost", "lg")}>
              <ArrowLeft className="h-4 w-4" aria-hidden /> Contact support
            </Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
