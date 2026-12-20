import { AlarmClock, BarChart3, CheckCircle2 } from "lucide-react";
import type { Metadata } from "next";
import { FeatureShowcasePage } from "@/components/FeatureShowcasePage";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/job-application-tracker", {
    title: "Job Application Tracker & Follow-Up Reminders",
    description:
      "Track every job application from Saved to Applied, Interview, and Offer with automatic follow-up reminders and reply-rate analytics. Free to use.",
  });
}

export default function JobApplicationTrackerPage() {
  return (
    <FeatureShowcasePage
      slug="/job-application-tracker"
      breadcrumbLabel="Job application tracker"
      eyebrow="Job application tracker"
      title="Never lose track of where you applied—or when to follow up"
      lead="Keep every saved and submitted application in one organized pipeline with follow-up reminders, exact resume history, and personal reply-rate analytics."
      primaryCta={{ label: "Start tracking free", href: "/signup" }}
      secondaryCta={{ label: "See all features", href: "/features" }}
      highlights={[
        {
          icon: <CheckCircle2 className="h-5 w-5" aria-hidden />,
          title: "Full pipeline stages",
          body: "Track Saved, Shortlisted, Applied, Replied, Interview, Offer, and Rejected stages across both the web app and Chrome extension.",
        },
        {
          icon: <AlarmClock className="h-5 w-5" aria-hidden />,
          title: "Gentle follow-up reminders",
          body: "Know when an application has had no reply for a week, with ready-to-copy follow-up messages (capped so you never spam).",
        },
        {
          icon: <BarChart3 className="h-5 w-5" aria-hidden />,
          title: "See what gets replies",
          body: "Compare your reply and interview rates by tailored vs. base resume, applying early vs. late, source, and follow-up habit.",
        },
      ]}
      stepsTitle="How the tracker keeps you organized"
      steps={[
        {
          title: "Save jobs from daily matches or any job site",
          detail: "Shortlisted roles from ApplyAlter or saved from LinkedIn, Naukri, Indeed, and career pages via the Chrome extension land in one list.",
        },
        {
          title: "Auto-record submissions and resume version",
          detail: "When you submit a form filled with the extension—or mark a job applied—ApplyAlter saves the date, page link, and resume used.",
        },
        {
          title: "Follow up on time and review your funnel",
          detail: "Follow-up reminders highlight silent applications after 7 days, and your funnel chart shows what is actually landing interviews.",
        },
      ]}
      exampleTitle="Built-in tracking & funnel metrics"
      exampleSubtitle="Always free—no sparks required for tracking or follow-ups"
      examplePoints={[
        "Filter applications by stage: Saved, Applied, Interview, Offer, or Rejected.",
        "Stores which tailored resume or cover letter went into each application.",
        "Automatic follow-up queue with suggested polite check-in notes (up to 2 follow-ups), sent as a reply in the same Gmail thread when your first email went from Gmail.",
        "Reminders when your Naukri or LinkedIn profile is due for an update, so recruiters searching for your role still see you.",
        "Reply rate, interview rate, and median days to first reply calculated from your real history.",
        "Breakdown by source (company career pages, Google Jobs, Adzuna, remote boards, job alerts).",
      ]}
      faqs={[
        {
          q: "Does the job application tracker cost sparks?",
          a: "No. Searching jobs, tracking application stages, follow-up reminders, and viewing your reply-rate funnel are completely free.",
        },
        {
          q: "Does it sync with the Chrome extension?",
          a: "Yes. Jobs you save or submit while browsing LinkedIn, Naukri, Indeed, Greenhouse, Lever, or Workday update your tracker automatically.",
        },
        {
          q: "Can I export my tracked applications?",
          a: "Yes. You can download a complete JSON copy of your account, jobs, saved answers, and application records anytime from Account -> Your data.",
        },
        {
          q: "Does ApplyAlter send follow-up emails automatically?",
          a: "No. ApplyAlter prepares the reminder and message draft, and you decide whether and where to send it.",
        },
      ]}
      relatedLinks={[
        { label: "Chrome Extension", href: "/chrome-extension", note: "Auto-log jobs & form submissions" },
        { label: "AI-Powered Resume Tailoring", href: "/ai-resume-tailoring", note: "Save tailored PDFs per application" },
        { label: "Pricing", href: "/pricing", note: "Free tracker + optional AI spark packs" },
      ]}
    />
  );
}
