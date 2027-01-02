import { ArrowLeft, Briefcase, Check, ChevronDown, ChevronRight, FileText, Home, Minus, User, X } from "lucide-react";
import { BrandLogoIcon } from "@/components/BrandMark";

type PanelView = "job" | "form" | "home";

/** The four steps of an open job, in the extension's own order and words. */
const STEPS = [
  { title: "Resume", note: "Written for this job", done: true },
  { title: "Find the recruiter", note: "Priya Nair, recruiter", done: true },
  { title: "Mail the recruiter", note: "With your resume. You press Send", done: false },
  { title: "Form", note: "Filled for you", done: false },
];

const TABS = [
  { label: "Home", Icon: Home },
  { label: "Tracker", Icon: Briefcase },
  { label: "Resume", Icon: FileText },
  { label: "Account", Icon: User },
];

function PanelButton({ children }: { children: string }) {
  return <div className="mt-3 rounded-[12px] bg-[var(--green)] px-4 py-3 text-center text-[14px] font-bold text-white">{children}</div>;
}

/**
 * A still picture of the extension's box for the public pages. It must look like the real panel (extension/jobpage.js
 * and startlist.js): when a screen changes there, change it here too. It showed a panel that no longer existed once.
 */
export function PanelMock({ view, role, company }: { view: PanelView; role: string; company: string }) {
  return (
    <div
      role="img"
      aria-label="The ApplyAlter box on a job page"
      className="flex h-full min-h-[430px] w-full flex-col overflow-hidden rounded-[16px] border border-[var(--line)] bg-[var(--surface)] text-left shadow-[0_18px_44px_-20px_rgba(0,0,0,0.35)]"
    >
      <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-2.5">
        <BrandLogoIcon size={18} />
        <span className="flex-1 text-[13px] font-bold">ApplyAlter</span>
        <Minus className="h-3.5 w-3.5 text-[var(--muted)]" />
        <X className="h-3.5 w-3.5 text-[var(--muted)]" />
      </div>

      {view !== "home" && (
        <div className="flex items-start gap-3 border-b border-[var(--line)] px-4 py-3">
          <ArrowLeft className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold tracking-[-0.01em]">{view === "form" ? "Form" : role}</p>
            {view === "job" && <p className="truncate text-[12px] text-[var(--muted)]">{company}</p>}
          </div>
          {view === "job" && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-[8px] bg-[var(--surface-2)] px-2 py-1 text-[12px] font-semibold">
              Saved <ChevronDown className="h-3 w-3" />
            </span>
          )}
        </div>
      )}

      {view === "job" && (
        <div className="flex flex-1 flex-col px-4 pt-4 pb-4">
          <div className="flex items-baseline gap-2">
            <span className="text-[24px] leading-none font-bold tracking-[-0.03em] text-[var(--success)] tabular-nums">88%</span>
            <span className="flex-1 text-[14px] font-semibold">Strong match</span>
            <span className="text-[13px] font-semibold text-[var(--success)]">Why?</span>
          </div>
          <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-[var(--surface-2)]">
            <div className="h-full w-[88%] rounded-full bg-[var(--success)]" />
          </div>
          <ul className="mt-3 flex-1 divide-y divide-[var(--line)]">
            {STEPS.map((s) => (
              <li key={s.title} className="flex items-center gap-3 py-3">
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                    s.done ? "bg-[var(--success)] text-[var(--surface)]" : "border-[1.5px] border-[var(--border-strong)]"
                  }`}
                >
                  {s.done && <Check className="h-3 w-3" strokeWidth={3} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold">{s.title}</span>
                  <span className="block truncate text-[12px] text-[var(--muted)]">{s.note}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" />
              </li>
            ))}
          </ul>
          <PanelButton>Mail the recruiter</PanelButton>
        </div>
      )}

      {view === "form" && (
        <div className="flex flex-1 flex-col px-4 pt-4 pb-4">
          <p className="text-[16px] font-bold">Ready to submit</p>
          <p className="mt-0.5 text-[13px] text-[var(--muted)]">Read it once on the page, then press Submit</p>
          <dl className="mt-3 flex-1 divide-y divide-[var(--line)] text-[13px]">
            {[
              ["6 boxes filled", "Name, phone, resume"],
              ["1 from a saved answer", "Work permission"],
              ["1 written by AI", "Why this company"],
              ["2 left empty", "Not required"],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-3 py-3">
                <dt className="font-semibold">{k}</dt>
                <dd className="truncate text-[var(--muted)]">{v}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-3 rounded-[12px] bg-[var(--surface-2)] px-4 py-3 text-center text-[14px] font-semibold text-[var(--muted)]">
            Now press Submit on the page
          </div>
        </div>
      )}

      {view === "home" && (
        <>
          <div className="flex flex-1 flex-col px-4 pt-4 pb-4">
            <p className="text-[20px] font-bold tracking-[-0.02em]">24 jobs for you</p>
            <p className="text-[13px] text-[var(--muted)]">Best match first</p>
            <ul className="mt-2 flex-1 divide-y divide-[var(--line)]">
              {[
                ["Backend Engineer", "Acme Payments, Bengaluru", "91%"],
                ["Python API Developer", "Northwind Labs, Remote", "86%"],
                ["Platform Engineer", "KTech Products, Pune", "82%"],
              ].map(([t, c, s]) => (
                <li key={t} className="flex items-center justify-between gap-3 py-3">
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold">{t}</span>
                    <span className="block truncate text-[12px] text-[var(--muted)]">{c}</span>
                  </span>
                  <span className="text-[14px] font-bold text-[var(--success)] tabular-nums">{s}</span>
                </li>
              ))}
            </ul>
            <PanelButton>Start</PanelButton>
          </div>
          <div className="grid grid-cols-4 border-t border-[var(--line)] py-2.5 text-center text-[11px]">
            {TABS.map(({ label, Icon }, i) => (
              <span key={label} className={`flex flex-col items-center gap-1 ${i === 0 ? "font-bold text-[var(--success)]" : "text-[var(--muted)]"}`}>
                <Icon className="h-4 w-4" />
                {label}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
