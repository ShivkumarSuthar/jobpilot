import { BadgeCheck, Gauge, RefreshCw } from "lucide-react";
import type { Metadata } from "next";
import { FeatureShowcasePage } from "@/components/FeatureShowcasePage";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/profile-optimizer", {
    title: "Naukri & LinkedIn Profile Optimizer · Get Found by Recruiters",
    description:
      "Score your Naukri, LinkedIn, Instahyre or Foundit profile against live jobs for your role. Fix your headline and key skills using only your resume, keep profiles fresh, and share a proof-of-work talent page.",
  });
}

export default function ProfileOptimizerPage() {
  return (
    <FeatureShowcasePage
      slug="/profile-optimizer"
      breadcrumbLabel="Profile optimizer"
      eyebrow="Naukri & LinkedIn profile optimizer"
      title="Show up when recruiters search for your role"
      lead="Recruiters search Naukri Resdex and LinkedIn by role, skills, and how recently a profile was updated. ApplyAlter checks your own profile against live jobs for your role and suggests fixes from your resume, so recruiters find you instead of you only chasing them."
      primaryCta={{ label: "Get the Chrome extension", href: "/chrome-extension" }}
      secondaryCta={{ label: "Create free account", href: "/signup" }}
      highlights={[
        {
          icon: <Gauge className="h-5 w-5" aria-hidden />,
          title: "Free recruiter-search score",
          body: "A 0-100 score for your headline, skills, and profile details, compared with the skills live job posts for your role ask for. Every miss comes with the exact fix.",
        },
        {
          icon: <BadgeCheck className="h-5 w-5" aria-hidden />,
          title: "Suggestions only from your resume",
          body: "Headline, summary, and key skills built from facts already in your resume, plus the spellings recruiters search (React, ReactJS, React.js). Anything an AI writes that your resume doesn't back up is removed.",
        },
        {
          icon: <RefreshCw className="h-5 w-5" aria-hidden />,
          title: "Fresh profiles and real proof",
          body: "Reminders when your Naukri (7 days) or LinkedIn (10 days) profile is due for an update, a proof post about one real result, and an optional public talent page.",
        },
      ]}
      stepsTitle="How the profile optimizer works"
      steps={[
        {
          title: "Open your own profile with the extension",
          detail: "On your LinkedIn, Naukri, Instahyre, or Foundit profile, press Audit & optimize in the ApplyAlter side panel. It reads only that tab, only when you ask.",
        },
        {
          title: "Check what it read and get your score",
          detail: "Correct anything it read wrong, then see your score, the in-demand skills missing from your profile, and a suggested headline and skills list.",
        },
        {
          title: "Update it yourself and stay fresh",
          detail: "Copy the suggestions (or fill the open edit box on Naukri, Instahyre, and Foundit), press Save on the portal, and mark it updated to get a reminder when it's due again.",
        },
      ]}
      exampleTitle="Your proof-of-work talent page"
      exampleSubtitle="One link to share in emails, LinkedIn posts, and your GitHub bio"
      examplePoints={[
        "Your role, experience, city, notice period, and the skills your resume backs up.",
        "2-4 proof-of-work cards, checked so they don't claim tools or numbers your resume and GitHub don't show.",
        "Public GitHub repos, only from the GitHub account your resume links to.",
        "Recruiters message you through a form. Your email address is never shown on the page.",
        "Private until you publish it. Search engines can list it only if you choose that too.",
      ]}
      faqs={[
        {
          q: "Does ApplyAlter log in to my Naukri or LinkedIn account?",
          a: "No. It never asks for portal passwords and runs no bots. The extension reads the profile tab you have open, only when you press the button, and you make every change yourself.",
        },
        {
          q: "Will it change my LinkedIn profile?",
          a: "No. On LinkedIn you copy the suggestions and paste them yourself. On Naukri, Instahyre, and Foundit it can fill the edit box you opened, and you still review and press Save.",
        },
        {
          q: "Will it add skills I don't have?",
          a: "No. Suggested skills come only from your resume. Skills that jobs ask for but your resume doesn't show are listed separately as things to learn first, never added to your profile.",
        },
        {
          q: "What does it cost?",
          a: "The profile score, skill gaps, suggested headline, and freshness reminders are free. An AI-written headline and summary costs 1 spark, and a proof post costs the same as any post.",
        },
        {
          q: "Is my talent page public?",
          a: "Only if you publish it. Unpublished pages show nothing to anyone. Published pages stay out of Google unless you also turn on Let search engines find it.",
        },
      ]}
      relatedLinks={[
        { label: "Chrome Extension", href: "/chrome-extension", note: "Profile audit and job form autofill" },
        { label: "Recruiter Outreach", href: "/recruiter-outreach", note: "Verified recruiter emails and follow-ups" },
        { label: "Free Resume Score", href: "/resume-score", note: "Check your resume against live jobs" },
      ]}
    />
  );
}
