"use client";

/**
 * A tailored resume rendered as a clean A4 document. With `onChange` every text is editable in place
 * (click and type); without it, it is a read-only page for printing / "Save as PDF".
 * The document always uses black-on-white, whatever the app theme, because that is what gets printed.
 */
import { Plus, X } from "lucide-react";
import { useRef, type ReactNode } from "react";
import type { ResumeTemplateId, TailoredResume } from "@/lib/types";

export type ResumeTemplate = ResumeTemplateId | "skills";

export const RESUME_TEMPLATES: { id: ResumeTemplateId; name: string; tag: string; desc: string }[] = [
  { id: "classic", name: "Classic ATS", tag: "Most popular", desc: "Centered header, crisp rules, standard single-column flow." },
  { id: "modern", name: "Modern Accent", tag: "Tech & Product", desc: "Left accent bar, navy headings, clean visual hierarchy." },
  { id: "compact", name: "Executive Compact", tag: "1-page dense", desc: "Skills-first layout and tighter spacing to fit more cleanly." },
];

type Props = { resume: TailoredResume; onChange?: (r: TailoredResume) => void; template?: ResumeTemplate };

export function ResumeDocument({ resume: r, onChange, template = "classic" }: Props) {
  const editable = !!onChange;
  const set = (patch: Partial<TailoredResume>) => onChange?.({ ...r, ...patch });
  const contact = [r.contact.email, r.contact.phone, r.contact.location, ...r.contact.links]
    .map((s) => s.trim())
    .filter(Boolean);
  const compact = template === "compact" || template === "skills";
  const modern = template === "modern";

  const visibleSkills = editable
    ? r.skills
    : r.skills.filter((g) => g.items.some((s) => s.trim()));
  const visibleExperience = editable
    ? r.experience
    : r.experience.filter(
        (x) =>
          x.title.trim() ||
          x.company.trim() ||
          x.location.trim() ||
          x.start.trim() ||
          x.bullets.some((b) => b.trim()),
      );
  const visibleProjects = editable
    ? r.projects
    : r.projects.filter(
        (p) =>
          p.name.trim() ||
          p.link.trim() ||
          p.tech.some((t) => t.trim()) ||
          p.bullets.some((b) => b.trim()),
      );
  const visibleEducation = editable
    ? r.education
    : r.education.filter((e) => e.degree.trim() || e.school.trim() || e.year.trim() || e.details.trim());
  const visibleCerts = editable ? r.certifications : r.certifications.map((c) => c.trim()).filter(Boolean);
  const visibleOther = editable
    ? r.other_sections
    : r.other_sections.filter((sec) => sec.title.trim() && sec.items.some((it) => it.trim()));

  const summaryBlock = (r.summary.trim() || editable) && (
    <Section title={compact ? "Summary" : "Professional Summary"} compact={compact} modern={modern}>
      <Text value={r.summary} editable={editable} multiline placeholder="Summary" onSave={(v) => set({ summary: v })} />
    </Section>
  );

  const skillsBlock = visibleSkills.length > 0 && (
    <Section title={compact ? "Skills" : "Technical Skills"} compact={compact} modern={modern}>
      {modern ? (
        <div className="space-y-1.5">
          {visibleSkills.map((g, i) => {
            const cleanItems = editable ? g.items : g.items.map((s) => s.trim()).filter(Boolean);
            return (
              <div key={i} className="flex flex-wrap items-baseline gap-1.5">
                {(g.group.trim() || editable) && (
                  <>
                    <Text
                      className="shrink-0 font-semibold text-neutral-900"
                      value={g.group}
                      editable={editable}
                      placeholder="Group"
                      onSave={(v) => set({ skills: replace(r.skills, i, { ...g, group: v }) })}
                    />
                    <span className="font-semibold text-neutral-500">:</span>
                  </>
                )}
                {editable ? (
                  <Text
                    value={g.items.join(", ")}
                    editable
                    placeholder="skills, comma separated"
                    onSave={(v) => set({ skills: replace(r.skills, i, { ...g, items: splitBy(v, ",") }) })}
                  />
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {cleanItems.map((item, j) => (
                      <span key={j} className="rounded bg-blue-50 px-1.5 py-0.5 text-[11.5px] font-medium text-blue-950">
                        {item}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <ul className="list-disc space-y-1 pl-5 marker:text-neutral-500">
          {visibleSkills.map((g, i) => {
            const cleanItems = editable ? g.items : g.items.map((s) => s.trim()).filter(Boolean);
            return (
              <li key={i} className="leading-[1.45]">
                {(g.group.trim() || editable) && (
                  <>
                    <Text
                      className="font-semibold text-neutral-900"
                      value={g.group}
                      editable={editable}
                      placeholder="Group"
                      onSave={(v) => set({ skills: replace(r.skills, i, { ...g, group: v }) })}
                    />
                    <span className="mr-1 font-semibold text-neutral-900">:</span>
                  </>
                )}
                <Text
                  className="text-neutral-800"
                  value={cleanItems.join(", ")}
                  editable={editable}
                  placeholder="skills, comma separated"
                  onSave={(v) => set({ skills: replace(r.skills, i, { ...g, items: splitBy(v, ",") }) })}
                />
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );

  const hasHeader = editable || !!r.name.trim() || !!r.headline.trim() || contact.length > 0;

  return (
    <div
      className={`resume-doc mx-auto w-full max-w-[210mm] bg-white text-neutral-900 ${
        compact ? "px-7 py-6 text-[12px] leading-[1.35] sm:px-9" : "px-8 py-9 text-[12.5px] leading-[1.48] sm:px-12 sm:py-10"
      }`}
    >
      {hasHeader && (
        <header
          className={
            modern
              ? "border-l-4 border-blue-800 pl-3.5 text-left"
              : compact
                ? "text-left"
                : "text-center"
          }
        >
          <Text
            as="h1"
            className={
              compact
                ? "text-[20px] font-bold tracking-tight text-neutral-900"
                : modern
                  ? "text-[22px] font-bold tracking-tight text-neutral-900"
                  : "text-[23px] font-bold tracking-[0.04em] uppercase text-neutral-900"
            }
            value={r.name}
            editable={editable}
            placeholder="Your name"
            onSave={(v) => set({ name: v })}
          />
          <Text
            className={`mt-1 text-[13.5px] ${modern ? "font-medium text-blue-800" : "font-medium text-neutral-700"}`}
            value={r.headline}
            editable={editable}
            placeholder="Headline"
            onSave={(v) => set({ headline: v })}
          />
          {editable ? (
            <div className={`mt-2 flex flex-wrap gap-x-2 text-[11.5px] text-neutral-600 ${modern || compact ? "justify-start" : "justify-center"}`}>
              {(["email", "phone", "location"] as const).map((k) => (
                <Text key={k} value={r.contact[k]} editable placeholder={k} onSave={(v) => set({ contact: { ...r.contact, [k]: v } })} />
              ))}
              <Text value={r.contact.links.join(" | ")} editable placeholder="links" onSave={(v) => set({ contact: { ...r.contact, links: splitBy(v, "|") } })} />
            </div>
          ) : (
            contact.length > 0 && (
              <p className="mt-2 text-[11.5px] leading-relaxed text-neutral-600">{contact.join("  |  ")}</p>
            )
          )}
        </header>
      )}

      {compact ? (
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

      {visibleExperience.length > 0 && (
        <Section title={compact ? "Experience" : "Work Experience"} compact={compact} modern={modern}>
          {visibleExperience.map((x, i) => {
            const upd = (patch: Partial<typeof x>) => set({ experience: replace(r.experience, i, { ...x, ...patch }) });
            const hasTitle = !!x.title.trim();
            const hasCompany = !!x.company.trim();
            const hasLoc = !!x.location.trim();
            const hasStart = !!x.start.trim();
            const hasEnd = !!x.end.trim();
            const hasDates = hasStart || hasEnd;
            return (
              <div key={i} className={`${compact ? "mb-2.5" : "mb-3.5"} break-inside-avoid last:mb-0`}>
                {compact || editable ? (
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="flex flex-wrap gap-x-1 font-semibold text-neutral-900">
                      <Text value={x.title} editable={editable} placeholder="Title" onSave={(v) => upd({ title: v })} />
                      {(editable || (hasTitle && hasCompany)) && <span>—</span>}
                      <Text value={x.company} editable={editable} placeholder="Company" onSave={(v) => upd({ company: v })} />
                    </span>
                    <span className="flex gap-1 text-[11.5px] text-neutral-500">
                      <Text value={x.location} editable={editable} placeholder="Location" onSave={(v) => upd({ location: v })} />
                      {(editable || (hasLoc && hasDates)) && <span>|</span>}
                      <Text value={x.start} editable={editable} placeholder="Start" onSave={(v) => upd({ start: v })} />
                      {(editable || (hasStart && hasEnd)) && <span>–</span>}
                      <Text value={x.end} editable={editable} placeholder="End" onSave={(v) => upd({ end: v })} />
                    </span>
                  </div>
                ) : (
                  <div>
                    <div className="font-semibold text-neutral-900">
                      <span>{x.title}</span>
                      {hasTitle && hasCompany && <span> — </span>}
                      <span>{x.company}</span>
                    </div>
                    {(hasDates || hasLoc) && (
                      <p className="mt-0.5 text-[11.5px] text-neutral-500">
                        {[
                          [x.start.trim(), x.end.trim()].filter(Boolean).join(" – "),
                          x.location.trim(),
                        ]
                          .filter(Boolean)
                          .join("  |  ")}
                      </p>
                    )}
                  </div>
                )}
                <Bullets items={x.bullets} editable={editable} onSave={(b) => upd({ bullets: b })} />
              </div>
            );
          })}
        </Section>
      )}

      {visibleProjects.length > 0 && (
        <Section title="Projects" compact={compact} modern={modern}>
          {visibleProjects.map((p, i) => {
            const upd = (patch: Partial<typeof p>) => set({ projects: replace(r.projects, i, { ...p, ...patch }) });
            return (
              <div key={i} className={`${compact ? "mb-2.5" : "mb-3.5"} break-inside-avoid last:mb-0`}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <Text className="font-semibold text-neutral-900" value={p.name} editable={editable} placeholder="Project" onSave={(v) => upd({ name: v })} />
                  <Text className="text-[11.5px] text-neutral-500" value={p.link} editable={editable} placeholder="link" onSave={(v) => upd({ link: v })} />
                </div>
                {(p.tech.some((t) => t.trim()) || editable) && (
                  <Text className="mt-0.5 text-[11.5px] text-neutral-500 italic" value={p.tech.join(", ")} editable={editable} placeholder="tech, comma separated" onSave={(v) => upd({ tech: splitBy(v, ",") })} />
                )}
                <Bullets items={p.bullets} editable={editable} onSave={(b) => upd({ bullets: b })} />
              </div>
            );
          })}
        </Section>
      )}

      {visibleEducation.length > 0 && (
        <Section title="Education" compact={compact} modern={modern}>
          {visibleEducation.map((e, i) => {
            const upd = (patch: Partial<typeof e>) => set({ education: replace(r.education, i, { ...e, ...patch }) });
            const hasDegree = !!e.degree.trim();
            const hasSchool = !!e.school.trim();
            const hasYear = !!e.year.trim();
            return (
              <div key={i} className="mb-2 break-inside-avoid last:mb-0">
                {compact || editable ? (
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="flex flex-wrap gap-x-1">
                      <Text className="font-semibold text-neutral-900" value={e.degree} editable={editable} placeholder="Degree" onSave={(v) => upd({ degree: v })} />
                      {(editable || (hasDegree && hasSchool)) && <span>—</span>}
                      <Text value={e.school} editable={editable} placeholder="School" onSave={(v) => upd({ school: v })} />
                    </span>
                    <Text className="text-[11.5px] text-neutral-500" value={e.year} editable={editable} placeholder="Year" onSave={(v) => upd({ year: v })} />
                  </div>
                ) : (
                  <div>
                    <p className="font-semibold text-neutral-900">
                      {hasDegree ? e.degree : e.school}
                    </p>
                    {((hasDegree && hasSchool) || hasYear) && (
                      <p className="mt-0.5 text-[11.5px] text-neutral-500">
                        {[hasDegree ? e.school.trim() : "", e.year.trim()].filter(Boolean).join("  |  ")}
                      </p>
                    )}
                  </div>
                )}
                {(e.details.trim() || editable) && (
                  <Text className="mt-0.5 text-[11.5px] text-neutral-700" value={e.details} editable={editable} placeholder="details" onSave={(v) => upd({ details: v })} />
                )}
              </div>
            );
          })}
        </Section>
      )}

      {visibleCerts.length > 0 && (
        <Section title="Certifications" compact={compact} modern={modern}>
          <Bullets items={visibleCerts} editable={editable} onSave={(b) => set({ certifications: b })} />
        </Section>
      )}

      {visibleOther.map((sec, i) => (
        <Section key={i} title={sec.title} compact={compact} modern={modern}>
          <Bullets items={sec.items} editable={editable} onSave={(b) => set({ other_sections: replace(r.other_sections, i, { ...sec, items: b }) })} />
        </Section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */
function Section({ title, compact = false, modern = false, children }: { title: string; compact?: boolean; modern?: boolean; children: ReactNode }) {
  return (
    <section className={compact ? "mt-3" : "mt-5"}>
      <h2
        className={`mb-2 border-b pb-1 text-[11.5px] font-bold tracking-[0.08em] uppercase ${
          modern ? "border-blue-200 text-blue-900" : "border-neutral-200 text-neutral-900"
        }`}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

function Bullets({ items, editable, onSave }: { items: string[]; editable: boolean; onSave: (b: string[]) => void }) {
  const cleanItems = editable ? items : items.map((s) => s.trim()).filter(Boolean);
  if (!editable && cleanItems.length === 0) return null;
  return (
    <ul className="mt-1 list-disc space-y-0.5 pl-5 marker:text-neutral-500">
      {cleanItems.map((b, i) => (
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
