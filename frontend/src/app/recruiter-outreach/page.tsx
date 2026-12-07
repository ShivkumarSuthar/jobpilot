import { MailCheck, MessagesSquare, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { FeatureShowcasePage } from "@/components/FeatureShowcasePage";
import { buildRouteMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/recruiter-outreach", {
    title: "Recruiter Email Finder & Cold Email Follow-Ups · Verified Emails Only",
    description:
      "Find a recruiter's verified work email (never guessed), send a short cold email from your own Gmail, and follow up in the same thread. Sparks are charged only when a verified email is found.",
  });
}

export default function RecruiterOutreachPage() {
  return (
    <FeatureShowcasePage
      slug="/recruiter-outreach"
      breadcrumbLabel="Recruiter outreach"
      eyebrow="Recruiter outreach"
      title="Reach the recruiter directly, with an email that actually exists"
      lead="ApplyAlter finds the recruiter or hiring manager for a job, gets their work email only when it is verified, and writes a short cold email from your resume. You send it from your own Gmail, and follow-ups stay in the same thread."
      primaryCta={{ label: "Create free account", href: "/signup" }}
      secondaryCta={{ label: "See pricing", href: "/pricing" }}
      highlights={[
        {
          icon: <ShieldCheck className="h-5 w-5" aria-hidden />,
          title: "Verified emails only, never guessed",
          body: "No firstname.lastname@ guesses. An email is shown only when it is verified as deliverable at that company. Catch-all domains and addresses at a different employer are dropped.",
        },
        {
          icon: <MailCheck className="h-5 w-5" aria-hidden />,
          title: "Short emails recruiters read",
          body: "A 45-80 word cold email built only from your resume and the job: who you are, one real result, why this role. No clichés, no invented claims.",
        },
        {
          icon: <MessagesSquare className="h-5 w-5" aria-hidden />,
          title: "Follow-ups in the same thread",
          body: "No reply after 7 days? A follow-up is drafted and sent as a reply in the same Gmail conversation, so the recruiter sees your first email right above it. Twice at most.",
        },
      ]}
      stepsTitle="How recruiter outreach works"
      steps={[
        {
          title: "Find the right person for the job",
          detail: "From a saved job, see the likely recruiter, hiring manager, and alumni or ex-colleagues who could refer you.",
        },
        {
          title: "Get their verified email",
          detail: "One click checks for a verified work email. Found: it gets a Verified badge and fills the To field. Not found: you are not charged, and you can send a LinkedIn note instead.",
        },
        {
          title: "Review, send from Gmail, follow up",
          detail: "Edit the drafted email and send it from your own Gmail. ApplyAlter reminds you when a follow-up is due and keeps it in the same thread.",
        },
      ]}
      exampleTitle="Built for accuracy, not volume"
      exampleSubtitle="Every email you send should reach a real inbox at the right company"
      examplePoints={[
        "Verified badge on every email that passed deliverability checks at that company.",
        "Bounced? Report it in one click and that address is hidden for every ApplyAlter user.",
        "Saved emails are reused for free: you pay once per verified email, not per view.",
        "Nothing is sent automatically. You read every email and press Send yourself.",
        "Your resume is attached as a PDF, and the email is tracked against that job in your tracker.",
      ]}
      faqs={[
        {
          q: "Does ApplyAlter guess recruiter email addresses?",
          a: "No. Guessed emails bounce and hurt your sender reputation. An email is shown only when it is verified as deliverable at that company; otherwise you see that no verified email was found.",
        },
        {
          q: "What does it cost?",
          a: "A verified email costs 1 spark, charged only when one is found. Emails already found are free to reuse. Recruiter search for a company is 3 sparks and a drafted recruiter email is 1 spark.",
        },
        {
          q: "Will it send emails or follow-ups on my behalf?",
          a: "No. You connect your own Gmail, review every email, and press Send. Follow-ups are drafted and reminded, and go out only when you send them.",
        },
        {
          q: "Why do follow-ups go in the same thread?",
          a: "A reply in the same conversation shows the recruiter your first email and resume right above it, so they don't have to search for context. ApplyAlter stops after two follow-ups.",
        },
      ]}
      relatedLinks={[
        { label: "Job Application Tracker", href: "/job-application-tracker", note: "Follow-up reminders and reply rates" },
        { label: "Profile Optimizer", href: "/profile-optimizer", note: "Let recruiters find you too" },
        { label: "Pricing & Spark Packs", href: "/pricing", note: "Pay-as-you-use spark rates" },
      ]}
    />
  );
}
