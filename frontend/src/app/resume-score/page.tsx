import { Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PublicScore } from "@/components/PublicScore";
import { ThemeToggleButton } from "@/components/ThemeControl";
import { buttonClass } from "@/components/ui";

export const metadata: Metadata = {
  title: "Free resume score",
  description:
    "See how your resume compares with what real job posts ask for your role and experience: a score out of 100, the skills in demand, and what to fix first. Free, nothing saved.",
};

export default function ResumeScorePage() {
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="gradient-accent flex h-9 w-9 items-center justify-center rounded-xl text-white">
            <Sparkles className="h-[18px] w-[18px]" />
          </span>
          <span className="text-lg font-semibold">ApplyAlter</span>
        </Link>
        <nav className="flex items-center gap-2">
          <ThemeToggleButton variant="pill" />
          <Link href="/login" className={buttonClass("ghost", "md")}>
            Log in
          </Link>
          <Link href="/signup" className={buttonClass("primary", "md")}>
            Sign up free
          </Link>
        </nav>
      </header>
      <main className="mx-auto max-w-5xl px-5 pb-20">
        <div className="mx-auto max-w-2xl py-8 text-center">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">What&apos;s your resume worth in today&apos;s market?</h1>
          <p className="mt-3 text-muted">
            We compare your resume with what recent job posts ask of someone with your role and experience, and tell you
            exactly what to fix. Free, in a few seconds.
          </p>
        </div>
        <PublicScore />
      </main>
    </div>
  );
}
