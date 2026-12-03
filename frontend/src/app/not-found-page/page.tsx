import type { Metadata } from "next";
import { NotFoundView } from "@/components/NotFoundView";

export const metadata: Metadata = {
  title: "Page not found",
  description: "The page you are looking for does not exist or may have moved.",
  robots: { index: false, follow: false },
};

export default function NotFoundPage() {
  return <NotFoundView />;
}
