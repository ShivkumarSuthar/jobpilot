import type { Metadata } from "next";
import { AccessGate } from "@/components/AccessGate";
import { ActivityTracker } from "@/components/ActivityTracker";
import { AnnouncementBanner } from "@/components/AnnouncementBanner";
import { AppRouteViewport } from "@/components/AppRouteViewport";
import { CommandPalette } from "@/components/CommandPalette";
import { DailyGift } from "@/components/DailyGift";
import { FeedbackPrompt } from "@/components/FeedbackPrompt";
import { AppRail, MobileNav, Sidebar, UserModeBanner } from "@/components/Nav";
import { SafeSection } from "@/components/SafeSection";
import { SwalWarmup } from "@/components/Toast";
import { UpgradeModal } from "@/components/UpgradeModal";
import { VerifyBanner } from "@/components/VerifyBanner";

// Everything inside the logged-in app is private: keep it out of search results.
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <AccessGate>
      {/* visits, active minutes, screens opened (lib/activity.ts) */}
      <ActivityTracker />
      {/* the popup library, fetched while idle so the first error/confirm popup opens at once */}
      <SwalWarmup />
      <SafeSection name="Quick jump" quiet>
        <CommandPalette />
      </SafeSection>
      <SafeSection name="Coins popup" quiet>
        <UpgradeModal />
      </SafeSection>
      <SafeSection name="Daily gift" quiet>
        <DailyGift />
      </SafeSection>
      <SafeSection name="Feedback" quiet>
        <FeedbackPrompt />
      </SafeSection>
      <div className="aa-app-bg">
        <div className="aa-wrap">
          <div className="aa-frame">
            <SafeSection name="Top navigation" quiet>
              <Sidebar />
            </SafeSection>
            <SafeSection name="Mobile navigation" quiet>
              <MobileNav />
            </SafeSection>

            <div className="aa-inner">
              <SafeSection name="Workspace rail" quiet>
                <AppRail />
              </SafeSection>

              <main id="main-content" className="min-w-0 flex-1">
                <div className="aa-page">
                  <div className="aa-banners">
                    <SafeSection name="Mode banner" quiet>
                      <UserModeBanner />
                    </SafeSection>
                    <SafeSection name="Email banner" quiet>
                      <VerifyBanner />
                    </SafeSection>
                    <SafeSection name="Announcement" quiet>
                      <AnnouncementBanner />
                    </SafeSection>
                  </div>
                  <AppRouteViewport>{children}</AppRouteViewport>
                </div>
              </main>
            </div>
          </div>
        </div>
      </div>
    </AccessGate>
  );
}
