import type { Metadata } from "next";
import { AccessGate } from "@/components/AccessGate";
import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { AppRouteViewport } from "@/components/AppRouteViewport";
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
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-8 lg:px-8 lg:pb-8">
          <SafeSection name="Mode banner" quiet>
            <UserModeBanner />
          </SafeSection>
          <SafeSection name="Email banner" quiet>
            <VerifyBanner />
          </SafeSection>
          <SafeSection name="Announcement" quiet>
            <AnnouncementBanner />
          </SafeSection>
          <AppRouteViewport>{children}</AppRouteViewport>
        </main>
      </div>
    </AccessGate>
  );
}
