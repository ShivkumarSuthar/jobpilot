import { CommandPalette } from "@/components/CommandPalette";
import { MobileNav, Sidebar } from "@/components/Nav";
import { VerifyBanner } from "@/components/VerifyBanner";

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <Sidebar />
      <MobileNav />
      <CommandPalette />
      <div className="lg:pl-64">
        <main className="mx-auto max-w-6xl px-4 pt-6 pb-24 sm:px-8 sm:pt-10 lg:pb-12">
          <VerifyBanner />
          {children}
        </main>
      </div>
    </>
  );
}
