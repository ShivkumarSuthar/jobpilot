import type { Metadata } from "next";
import { FakeJobChecker } from "@/components/FakeJobChecker";
import { FreeToolPage } from "@/components/FreeToolPage";
import { buildRouteMetadata } from "@/lib/seo";

const DESCRIPTION =
  "Got a job offer on WhatsApp or a post asking for a registration fee? Paste it to check for common job-scam red flags in India: fees, ID or OTP requests, no-interview offers and personal email IDs. Free.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/fake-job-checker", {
    title: "Fake Job Checker: is this job offer a scam?",
    description: DESCRIPTION,
  });
}

export default function FakeJobCheckerPage() {
  return (
    <FreeToolPage
      path="/fake-job-checker"
      crumb="Fake Job Checker"
      title="Is this job offer real or a scam?"
      intro="Paste the job post, WhatsApp message or email you received. We check it for the red flags common in job scams in India, before you pay anything or share your documents."
      appName="ApplyAlter Fake Job Checker"
      appDescription={DESCRIPTION}
      tool={<FakeJobChecker />}
      checks={{
        title: "Red flags the fake job checker looks for",
        items: [
          {
            name: "Asking you to pay",
            detail:
              "Registration, training, joining, kit or \"refundable security deposit\" fees. Real employers don't charge candidates to apply or join.",
          },
          {
            name: "Asking for ID, bank details or an OTP",
            detail: "Requests to send Aadhaar, PAN, bank account details or an OTP before any interview or offer letter.",
          },
          {
            name: "Off-platform contact",
            detail: "WhatsApp or Telegram as the only way to reach the \"recruiter\", or a personal Gmail/Yahoo address instead of a company domain.",
          },
          {
            name: "Too good to be true",
            detail: "No interview, joining today, daily payouts, or typing / copy-paste / form-filling \"jobs\" with big earnings.",
          },
          {
            name: "Cheque and gift-card tricks",
            detail: "Offers to send you a cheque for equipment, or asks to buy gift cards: classic advance-fee scams.",
          },
          {
            name: "Not a real opening",
            detail: "Posts that only collect CVs for a \"talent pool\" or evergreen applications with no specific role. Not a scam, but rarely a job.",
          },
        ],
      }}
      guide={{
        stepsTitle: "How to check if a job is fake",
        steps: [
          { title: "Paste the post or message", detail: "Copy the full text: the job ad, the WhatsApp/SMS message or the email. Add the company name and contact if you have them." },
          { title: "See the risk level", detail: "High risk, be careful, or no common red flags: shown right away, free, with or without an account." },
          { title: "See exactly what's wrong", detail: "Sign up free to see each red flag we found and why it matters. Your text stays in your browser while you do." },
        ],
        faqs: [
          {
            q: "How can I tell if a job offer is fake?",
            a: "The surest sign is being asked to pay: a registration, training or security fee. Others: no interview, contact only on WhatsApp or Telegram, a personal email address, requests for Aadhaar, bank details or an OTP up front, and pay that's far above the market.",
          },
          {
            q: "Do real companies ask for a registration fee?",
            a: "No. Genuine employers and placement agencies paid by employers don't charge job seekers. If a fee is called \"refundable\", it's still a red flag.",
          },
          {
            q: "Can this tool prove a job is real?",
            a: "No. It reads the text for patterns common in scams. A clean result means none of those patterns were found; still check the company's own website and careers page, and never pay to get hired.",
          },
          {
            q: "What should I do if I've already paid a job scammer?",
            a: "Stop paying more, keep the chats and payment receipts, report it on the National Cyber Crime portal (cybercrime.gov.in) or call 1930, and tell your bank at once if you shared card or bank details.",
          },
        ],
        relatedLinks: [
          { label: "AI Resume Job Matching", href: "/ai-resume-job-matching", note: "Jobs checked for scams and ghost posts" },
          { label: "Jobs by city and role", href: "/jobs-in", note: "Recent openings from real employers" },
          { label: "Resume Keyword Checker", href: "/resume-keyword-checker", note: "Match your resume to a real job" },
        ],
      }}
    />
  );
}
