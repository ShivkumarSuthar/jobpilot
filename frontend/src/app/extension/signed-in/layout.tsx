import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Signed in",
  robots: { index: false, follow: false },
};

export default function ExtensionSignedInLayout({ children }: { children: React.ReactNode }) {
  return children;
}
