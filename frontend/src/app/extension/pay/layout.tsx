import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Buy sparks",
  robots: { index: false, follow: false },
};

export default function ExtensionPayLayout({ children }: { children: React.ReactNode }) {
  return children;
}
