"use client";

/**
 * A tailored resume rendered as a clean A4 document. With `onChange` every text is editable in place
 * (click and type); without it, it is a read-only page for printing / "Save as PDF".
 * The document always uses black-on-white, whatever the app theme, because that is what gets printed.
 */
import { Plus, X } from "lucide-react";
import { useRef, type ReactNode } from "react";
import type { TailoredResume } from "@/lib/types";

export type ResumeTemplate = "classic" | "compact" | "skills";

type Props = { resume: TailoredResume; onChange?: (r: TailoredResume) => void; template?: ResumeTemplate };

export function ResumeDocument({ resume: r, onChange, template = "classic" }: Props) {
  const editable = !!onChange;
  const set = (patch: Partial<TailoredResume>) => onChange?.({ ...r, ...patch });
  const contact = [r.contact.email, r.contact.phone, r.contact.location, ...r.contact.links].filter(Boolean);
  const compact = template === "compact";

  const summaryBlock = (r.summary || editable) && (
    <Section title="Summary" compact={compact}>
      <Text value={r.summary} editable={editable} multiline placeholder="Summary" onSave={(v) => set({ summary: v })} />
    </Section>
  );

  const skillsBlock = r.skills.length > 0 && (
    <Section title="Skills" compact={compact}>
      <div className="space-y-0.5">
        {r.skills.map((g, i) => (
          <div key={i} className="flex gap-1.5">
            <Text className="shrink-0 font-semibold" value={g.group} editable={editable} placeholder="Group" onSave={(v) => set({ skills: replace(r.skills, i, { ...g, group: v }) })} />
            <span className="font-semibold">:</span>
            <Text value={g.items.join(", ")} editable={editable} placeholder="skills, comma separated" onSave={(v) => set({ skills: replace(r.skills, i, { ...g, items: splitBy(v, ",") }) })} />
          </div>
        ))}
      </div>
    </Section>
  );

  return (
    <div
      className={`resume-doc mx-auto w-full max-w-[210mm] bg-white text-neutral-900 ${
        compact ? "px-7 py-6 text-[12px] leading-tight sm:px-9" : "px-8 py-9 text-[13px] leading-snug sm:px-12"
      }`}
    >
      <header className="text-center">
        <Text as="h1" className={compact ? "text-[20px] font-bold tracking-tight" : "text-[22px] font-bold tracking-tight"} value={r.name} editable={editable} placeholder="Your name" onSave={(v) => set({ name: v })} />
        <Text className="mt-0.5 text-[14px] text-neutral-700" value={r.headline} editable={editable} placeholder="Headline" onSave={(v) => set({ headline: v })} />
        {editable ? (
          <div className="mt-1.5 flex flex-wrap justify-center gap-x-2 text-[12px] text-neutral-600">
            {(["email", "phone", "location"] as const).map((k) => (
              <Text key={k} value={r.contact[k]} editable placeholder={k} onSave={(v) => set({ contact: { ...r.contact, [k]: v } })} />
            ))}
            <Text value={r.contact.links.join(" | ")} editable placeholder="links" onSave={(v) => set({ contact: { ...r.contact, links: splitBy(v, "|") } })} />
          </div>
        ) : (
          contact.length > 0 && <p className="mt-1.5 text-[12px] text-neutral-600">{contact.join("  |  ")}</p>
        )}
      </header>

      {template === "skills" ? (
        <>
          {skillsBlock}
          {summaryBlock}
        </>
      ) : (
        <>
          {summaryBlock}
          {skillsBlock}
        </>
      )}

      {r.experience.length > 0 && (
        <Section title="Experience">
          {r.experience.map((x, i) => {
            const upd = (patch: Partial<typeof x>) => set({ experience: replace(r.experience, i, { ...x, ...patch }) });
            return (
              <div key={i} className="mb-2.5 break-inside-avoid last:mb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="flex flex-wrap gap-x-1 font-semibold">
                    <Text value={x.title} editable={editable} placeholder="Title" onSave={(v) => upd({ title: v })} />
                    <span>—</span>
                    <Text value={x.company} editable={editable} placeholder="Company" onSave={(v) => upd({ company: v })} />
                  </span>
                  <span className="flex gap-1 text-[12px] text-neutral-600">
                    <Text value={x.location} editable={editable} placeholder="Location" onSave={(v) => upd({ location: v })} />
                    {(x.location || editable) && <span>·</span>}
                    <Text value={x.start} editable={editable} placeholder="Start" onSave={(v) => upd({ start: v })} />
                    <span>–</span>
                    <Text value={x.end} editable={editable} placeholder="End" onSave={(v) => upd({ end: v })} />
                  </span>
                </div>
                <Bullets items={x.bullets} editable={editable} onSave={(b) => upd({ bullets: b })} />
              </div>
            );
          })}
        </Section>
      )}

      {r.projects.length > 0 && (
        <Section title="Projects">
          {r.projects.map((p, i) => {
            const upd = (patch: Partial<typeof p>) => set({ projects: replace(r.projects, i, { ...p, ...patch }) });
            return (
              <div key={i} className="mb-2.5 break-inside-avoid last:mb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <Text className="font-semibold" value={p.name} editable={editable} placeholder="Project" onSave={(v) => upd({ name: v })} />
                  <Text className="text-[12px] text-neutral-600" value={p.link} editable={editable} placeholder="link" onSave={(v) => upd({ link: v })} />
                </div>
                {(p.tech.length > 0 || editable) && (
                  <Text className="text-[12px] text-neutral-600 italic" value={p.tech.join(", ")} editable={editable} placeholder="tech, comma separated" onSave={(v) => upd({ tech: splitBy(v, ",") })} />
                )}
                <Bullets items={p.bullets} editable={editable} onSave={(b) => upd({ bullets: b })} />
              </div>
            );
          })}
        </Section>
      )}

      {r.education.length > 0 && (
        <Section title="Education">
          {r.education.map((e, i) => {
            const upd = (patch: Partial<typeof e>) => set({ education: replace(r.education, i, { ...e, ...patch }) });
            return (
              <div key={i} className="mb-1.5 break-inside-avoid last:mb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="flex flex-wrap gap-x-1">
                    <Text className="font-semibold" value={e.degree} editable={editable} placeholder="Degree" onSave={(v) => upd({ degree: v })} />
                    <span>—</span>
                    <Text value={e.school} editable={editable} placeholder="School" onSave={(v) => upd({ school: v })} />
                  </span>
                  <Text className="text-[12px] text-neutral-600" value={e.year} editable={editable} placeholder="Year" onSave={(v) => upd({ year: v })} />
                </div>
                {(e.details || editable) && (
                  <Text className="text-[12px] text-neutral-700" value={e.details} editable={editable} placeholder="details" onSave={(v) => upd({ details: v })} />
                )}
              </div>
            );
          })}
        </Section>
      )}

      {r.certifications.length > 0 && (
        <Section title="Certifications">
          <Bullets items={r.certifications} editable={editable} onSave={(b) => set({ certifications: b })} />
        </Section>
      )}

      {r.other_sections.map((sec, i) => (
        <Section key={i} title={sec.title}>
          <Bullets items={sec.items} editable={editable} onSave={(b) => set({ other_sections: replace(r.other_sections, i, { ...sec, items: b }) })} />
        </Section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */
function Section({ title, compact = false, children }: { title: string; compact?: boolean; children: ReactNode }) {
  return (
    <section className={compact ? "mt-2.5" : "mt-4"}>
      <h2 className="mb-1.5 border-b border-neutral-300 pb-0.5 text-[12px] font-bold tracking-[0.08em] text-neutral-800 uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Bullets({ items, editable, onSave }: { items: string[]; editable: boolean; onSave: (b: string[]) => void }) {
  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-5 marker:text-neutral-500">
      {items.map((b, i) => (
        <li key={`${i}-${b.slice(0, 20)}`} className="group relative">
          <Text value={b} editable={editable} multiline placeholder="bullet" onSave={(v) => onSave(v ? replace(items, i, v) : items.filter((_, j) => j !== i))} />
          {editable && (
            <button
              type="button"
              className="no-print absolute top-0 -right-6 hidden rounded p-0.5 text-neutral-400 group-hover:block hover:bg-neutral-100 hover:text-neutral-600"
              title="Remove this line"
              onClick={() => onSave(items.filter((_, j) => j !== i))}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </li>
      ))}
      {editable && (
        <li className="no-print list-none">
          <button
            type="button"
            className="-ml-5 inline-flex items-center gap-1 text-[11px] text-neutral-400 hover:text-neutral-600"
            onClick={() => onSave([...items, "New point"])}
          >
            <Plus className="h-3 w-3" /> add line
          </button>
        </li>
      )}
    </ul>
  );
}

/** Plain text, or an in-place editable field that saves on blur. */
function Text({
  value,
  onSave,
  editable,
  placeholder,
  className = "",
  multiline,
  as: Tag = "span",
}: {
  value: string;
  onSave: (v: string) => void;
  editable: boolean;
  placeholder?: string;
  className?: string;
  multiline?: boolean;
  as?: "span" | "h1";
}) {
  const ref = useRef<HTMLElement>(null);
  if (!editable) return value ? <Tag className={`${className} ${Tag === "span" ? "" : "block"}`}>{value}</Tag> : null;
  return (
    <Tag
      ref={ref as never}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      data-placeholder={placeholder}
      className={`resume-editable rounded-sm outline-none hover:bg-neutral-50 focus:bg-neutral-50 focus:ring-1 focus:ring-neutral-300 ${
        Tag === "span" && !multiline ? "" : "block"
      } ${className}`}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !(multiline && e.shiftKey)) {
          e.preventDefault();
          (e.target as HTMLElement).blur();
        }
      }}
      onBlur={(e) => {
        const v = (e.target as HTMLElement).innerText.replace(/\s+/g, " ").trim();
        if (v !== value) onSave(v);
      }}
    >
      {value}
    </Tag>
  );
}

function replace<T>(list: T[], i: number, item: T): T[] {
  return list.map((x, j) => (j === i ? item : x));
}

function splitBy(v: string, sep: string): string[] {
  return v.split(sep).map((x) => x.trim()).filter(Boolean);
}
