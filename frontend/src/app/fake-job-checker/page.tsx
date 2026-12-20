import type { Metadata } from "next";
import { FakeJobChecker } from "@/components/FakeJobChecker";
import { FreeToolPage } from "@/components/FreeToolPage";
import { buildRouteMetadata } from "@/lib/seo";

const DESCRIPTION =
  "Got a job offer on WhatsApp or a post asking for a registration fee? Paste it to check for common job-scam red flags in India: fees, ID or OTP requests, no-interview offers and personal email IDs. Free.";

export async function generateMetadata(): Promise<Metadata> {
  return buildRouteMetadata("/fake-job-checker", {
    title: "Fake Job Checker India: Is This Job Offer a Scam?",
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
      article={{
        selfCheck: {
          title: "10 checks before you trust a job offer",
          intro: "If even one of the first four is true, stop and verify before you share anything.",
          items: [
            "Nobody asked you to pay: no registration, training, kit, laptop or \"refundable\" deposit.",
            "Nobody asked for your OTP, bank details or UPI PIN. Aadhaar and PAN only after a real offer letter.",
            "There was a real interview, by phone or video, with questions about your work.",
            "The recruiter writes from a company email domain, not Gmail, Yahoo or only WhatsApp.",
            "The job is listed on the company's own careers page or official LinkedIn page.",
            "The pay is in line with similar jobs, not a lot higher for simple work.",
            "The work is a real role, not \"like videos\", \"rate hotels\" or \"complete tasks\" for money.",
            "The offer letter names a real office address, a reporting manager and a joining date.",
            "No pressure to decide or pay \"today only\".",
            "You searched the company name with \"scam\" or \"fraud\" and found nothing worrying.",
          ],
        },
        sections: [
          {
            title: "The most common job scams in India",
            list: [
              "Registration or training fee: you're \"selected\" and asked to pay a fee to confirm the seat, get training or receive a kit.",
              "Task scams on WhatsApp or Telegram: small payments for liking videos or rating hotels, then a request to \"invest\" to unlock bigger tasks.",
              "Fake offer letters from big brands: a letter that looks real, followed by a fee for verification, a laptop or a background check.",
              "Data entry and form-filling work from home: big promised earnings, then a fine or fee for \"errors\".",
              "Overseas job offers: visa or processing fees paid to an agent who disappears.",
              "Identity theft: asking for Aadhaar, PAN and bank details \"for onboarding\" before any interview.",
            ],
          },
          {
            title: "How to verify a company and a recruiter",
            list: [
              "Open the company's own website (type it yourself, don't click the link in the message) and look for the job on its careers page.",
              "Check the email domain matches the company's website exactly. Scammers use look-alikes, such as an extra word or a different ending (.co, .in-jobs).",
              "Look up the recruiter on LinkedIn: a real recruiter usually has a history at that company and real connections.",
              "Call the company's official number from its website and ask if the opening and the recruiter are real.",
              "Search the company name with \"scam\", \"fraud\" or \"reviews\".",
            ],
          },
          {
            title: "Real vs fake: what the messages look like",
            pairs: [
              { bad: "Congratulations! You are selected for a work-from-home job at a top MNC. Pay ₹1,999 registration to confirm.", good: "Thanks for applying to the Support Associate role. Are you free for a 30-minute video interview on Thursday?" },
              { bad: "Earn ₹5,000 daily by liking YouTube videos. Join our Telegram group now.", good: "Please find the job description attached. The role is based in our Pune office, 5 days a week." },
              { bad: "Send your Aadhaar, PAN and bank details for joining. Offer valid today only.", good: "Your offer letter is attached. Please sign by Friday; we'll collect documents on your first day." },
            ],
          },
          {
            title: "What this checker does and does not do",
            paras: [
              "It reads the text you paste, plus the company name and contact if you add them, and looks for patterns common in job scams: fees, requests for ID, bank details or OTP, off-platform contact, too-good-to-be-true offers, and posts that only collect CVs. It shows one of three levels: high risk, be careful, or no common red flags.",
              "It can't prove a job is real, and a careful scammer can avoid every pattern. Always verify the company yourself, and never pay to get a job.",
            ],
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
            q: "Is a job offer on WhatsApp always fake?",
            a: "Not always: some small companies and recruiters do use WhatsApp. But if WhatsApp or Telegram is the only way to reach them, there was no interview, or they ask for money or documents, treat it as a scam until you verify the company yourself.",
          },
          {
            q: "Are \"like and earn\" or \"task\" jobs real?",
            a: "No. Paying people to like videos, rate hotels or complete small online tasks is one of the most common scams in India. Small early payments build trust, then you're asked to deposit money for bigger tasks and can't withdraw it.",
          },
          {
            q: "Can a company ask for Aadhaar or PAN?",
            a: "Usually only after a real offer, for joining formalities and payroll. Sharing them before any interview, or with a personal email or WhatsApp number, risks identity theft. Never share an OTP or UPI PIN with anyone.",
          },
          {
            q: "How do I check if an offer letter is genuine?",
            a: "Check that it came from the company's own email domain, names a real office address and a manager, and that the company confirms the role when you call its official number. A request for any fee after the letter means it's fake.",
          },
          {
            q: "Is the fake job checker free? Do you save what I paste?",
            a: "Yes, it's free. The risk level shows without an account; the list of red flags needs a free account (no card, no Sparks). What you paste is checked and not saved on our servers.",
          },
          {
            q: "Does ApplyAlter check jobs for scams automatically?",
            a: "Yes. The daily job matches skip posts with these red flags, plus duplicates and old or closed posts, before they reach your shortlist.",
          },
          {
            q: "What should I do if I've already paid a job scammer?",
            a: "Stop paying more, keep the chats and payment receipts, report it on the National Cyber Crime portal (cybercrime.gov.in) or call 1930, and tell your bank at once if you shared card or bank details.",
          },
        ],
        relatedLinks: [
          { label: "AI-Powered Resume & Job Matching", href: "/ai-resume-job-matching", note: "Jobs checked for scams and ghost posts" },
          { label: "Jobs by city and role", href: "/jobs-in", note: "Recent openings from real employers" },
          { label: "Resume Keyword Checker", href: "/resume-keyword-checker", note: "Match your resume to a real job" },
        ],
      }}
    />
  );
}
