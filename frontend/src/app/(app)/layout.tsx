import type { Metadata } from "next";
import Link from "next/link";
import { AccessGate } from "@/components/AccessGate";
import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { CommandPalette } from "@/components/CommandPalette";
import { MobileNav, Sidebar, UserModeBanner } from "@/components/Nav";
import { SafeSection } from "@/components/SafeSection";
import { UpgradeModal } from "@/components/UpgradeModal";
import { VerifyBanner } from "@/components/VerifyBanner";

// Everything inside the logged-in app is private: keep it out of search results.
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <AccessGate>
      {/* Navigation, banners and popups sit outside the page's error screen: if one of them breaks, it hides
          itself instead of taking the whole app down (components/SafeSection). */}
      <SafeSection name="Sidebar" quiet>
        <Sidebar />
      </SafeSection>
      <SafeSection name="Mobile menu" quiet>
        <MobileNav />
      </SafeSection>
      <SafeSection name="Quick jump" quiet>
        <CommandPalette />
      </SafeSection>
      <SafeSection name="Coins popup" quiet>
        <UpgradeModal />
      </SafeSection>
      <div className="flex min-h-screen flex-col lg:pl-64">
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-10 sm:px-6 sm:pt-8 lg:px-8">
          <SafeSection name="Mode banner" quiet>
            <UserModeBanner />
          </SafeSection>
          <SafeSection name="Email banner" quiet>
            <VerifyBanner />
          </SafeSection>
          <SafeSection name="Announcement" quiet>
            <AnnouncementBanner />
          </SafeSection>
          {children}
        </main>
        <footer className="border-t border-border/80 bg-surface/50 pb-20 lg:pb-0">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-muted sm:px-6 lg:px-8">
            <span>© {new Date().getFullYear()} ApplyAlter · AI job-hunting agent</span>
            <nav aria-label="Footer links" className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <Link href="/" className="transition hover:text-foreground">
                Home
              </Link>
              <Link href="/resume-builder" className="transition hover:text-foreground">
                Resume builder
              </Link>
              <Link href="/resume-score" className="transition hover:text-foreground">
                Resume score
              </Link>
              <Link href="/privacy" className="transition hover:text-foreground">
                Privacy
              </Link>
              <Link href="/terms" className="transition hover:text-foreground">
                Terms
              </Link>
              <Link href="/refund-policy" className="transition hover:text-foreground">
                Refunds
              </Link>
              <Link href="/contact" className="transition hover:text-foreground">
                Contact
              </Link>
            </nav>
          </div>
        </footer>
      </div>
    </AccessGate>
  );
}
