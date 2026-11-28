import type { Metadata } from "next";

// Token links (password reset, email confirmation) must not be indexed.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
