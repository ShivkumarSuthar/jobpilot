"use client";

/**
 * A tailored resume rendered as a clean A4 document. With `onChange` every text is editable in place
 * (click and type); without it, it is a read-only page for printing / "Save as PDF".
 * The document always uses black-on-white, whatever the app theme, because that is what gets printed.
 * Fonts, sizes, line heights and space are the PDF's own (lib/resumeType.ts = agent/pdf.py), so what the user
 * sees here is what they download. Styles: `.rd*` in globals.css.
 */
import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ResumeTemplateId, TailoredResume } from "@/lib/types";
import { RESUME_FONT_VARS } from "@/lib/resumeFonts";
import { RESUME_TEMPLATE_FONT, fitStepAllowed, resumeTypeVars } from "@/lib/resumeType";

export type ResumeTemplate = ResumeTemplateId | "skills";

export const RESUME_TEMPLATES: { id: ResumeTemplateId; name: string; tag: string; desc: string }[] = [
  { id: "classic", name: "Classic ATS", tag: "Most popular", desc: "Centered header, crisp rules, standard single-column flow." },
  { id: "modern", name: "Modern Accent", tag: "Tech & Product", desc: "Left accent bar, navy headings, clean visual hierarchy." },
  { id: "compact", name: "Executive Compact", tag: "1-page dense", desc: "Skills-first layout and tighter spacing to fit more cleanly." },
];

type Props = {
  resume: TailoredResume;
  onChange?: (r: TailoredResume) => void;
  template?: ResumeTemplate;
  /** 0 = normal size; 1.. = a "fit on 1 page" step (RESUME_FIT_STEPS), set by ScaledA4Preview. */
  fitStep?: number;
};

export function ResumeDocument({ resume: r, onChange, template = "classic", fitStep = 0 }: Props) {
  const editable = !!onChange;
  const set = (patch: Partial<TailoredResume>) => onChange?.({ ...r, ...patch });
  // Links print the way people type them: linkedin.com/in/x, not http://www.linkedin.com/in/x/
  const shortLink = (s: string) => s.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
  const contact = [r.contact.email, r.contact.phone, r.contact.location, ...r.contact.links.map(shortLink)]
    .map((s) => s.trim())
    .filter(Boolean);
  const compact = template === "compact" || template === "skills";
  const modern = template === "modern";
  const font = RESUME_TEMPLATE_FONT[template] ?? "newsreader";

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
    <Section title={compact ? "Summary" : "Professional Summary"}>
      <Text value={r.summary} editable={editable} multiline placeholder="Summary" onSave={(v) => set({ summary: v })} />
    </Section>
  );

  // "Group: item, item" bullets in every layout, like the PDF (the old blue chips are not in the PDF)
  const skillsBlock = visibleSkills.length > 0 && (
    <Section title={compact ? "Skills" : "Technical Skills"}>
      <ul className="rd-bullets">
        {visibleSkills.map((g, i) => {
          const cleanItems = editable ? g.items : g.items.map((s) => s.trim()).filter(Boolean);
          return (
            <li key={i} className="group relative">
              {(g.group.trim() || editable) && (
                <>
                  <Text
                    className="font-semibold"
                    value={g.group}
                    editable={editable}
                    placeholder="Group"
                    onSave={(v) => set({ skills: replace(r.skills, i, { ...g, group: v }) })}
                  />
                  <span className="mr-[0.25em] font-semibold">:</span>
                </>
              )}
              <Text
                value={cleanItems.join(", ")}
                editable={editable}
                placeholder="skills, comma separated"
                onSave={(v) => set({ skills: replace(r.skills, i, { ...g, items: splitBy(v, ",") }) })}
              />
              {editable && (
                <RemoveRowButton title="Remove skill group" onClick={() => set({ skills: r.skills.filter((_, j) => j !== i) })} />
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );

  const hasHeader = editable || !!r.name.trim() || !!r.headline.trim() || contact.length > 0;

  return (
    <div
      style={resumeTypeVars(template, fitStep)}
      className={`resume-doc rd rd-f-${font} ${modern ? "rd-modern" : ""} ${compact ? "rd-compact" : ""} ${
        editable ? "rd-edit" : ""
      } ${RESUME_FONT_VARS} mx-auto w-full max-w-[210mm] bg-white text-left`}
    >
      {hasHeader && (
        <header className={`rd-header ${modern || compact ? "text-left" : "text-center"}`}>
          <Text as="h1" className="rd-name" value={r.name} editable={editable} placeholder="Your name" onSave={(v) => set({ name: v })} />
          {(r.headline.trim() || editable) && (
            <Text className="rd-headline" value={r.headline} editable={editable} placeholder="Headline" onSave={(v) => set({ headline: v })} />
          )}
          {editable ? (
            <div className={`rd-contact flex flex-wrap gap-x-2 ${modern || compact ? "justify-start" : "justify-center"}`}>
              {(["email", "phone", "location"] as const).map((k) => (
                <Text key={k} value={r.contact[k]} editable placeholder={k} onSave={(v) => set({ contact: { ...r.contact, [k]: v } })} />
              ))}
              <Text value={r.contact.links.join(" | ")} editable placeholder="links" onSave={(v) => set({ contact: { ...r.contact, links: splitBy(v, "|") } })} />
            </div>
          ) : (
            contact.length > 0 && <p className="rd-contact">{contact.join("  |  ")}</p>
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

      {(() => {
        const experienceBlock = visibleExperience.length > 0 && (
          <Section title={compact ? "Experience" : "Work Experience"}>
            {visibleExperience.map((x, i) => {
              const upd = (patch: Partial<typeof x>) => set({ experience: replace(r.experience, i, { ...x, ...patch }) });
              const hasStart = !!x.start.trim();
              const hasEnd = !!x.end.trim();
              return (
                <div key={i} className="rd-item group relative break-inside-avoid">
                  {editable && (
                    <RemoveRowButton title="Remove experience" onClick={() => set({ experience: r.experience.filter((_, j) => j !== i) })} />
                  )}
                  {/* "Role · Company" left, dates right, location under it: the PDF's layout */}
                  <TitleRow
                    left={
                      <>
                        <Text value={x.title} editable={editable} placeholder="Title" onSave={(v) => upd({ title: v })} />
                        {(editable || (x.title.trim() && x.company.trim())) && <span> · </span>}
                        <Text value={x.company} editable={editable} placeholder="Company" onSave={(v) => upd({ company: v })} />
                      </>
                    }
                    right={
                      (editable || hasStart || hasEnd) && (
                        <>
                          <Text value={x.start} editable={editable} placeholder="Start" onSave={(v) => upd({ start: v })} />
                          {(editable || (hasStart && hasEnd)) && <span> – </span>}
                          <Text value={x.end} editable={editable} placeholder="End" onSave={(v) => upd({ end: v })} />
                        </>
                      )
                    }
                  />
                  {(x.location.trim() || editable) && (
                    <Text className="rd-meta" value={x.location} editable={editable} placeholder="Location" onSave={(v) => upd({ location: v })} />
                  )}
                  <Bullets items={x.bullets} editable={editable} onSave={(b) => upd({ bullets: b })} />
                </div>
              );
            })}
          </Section>
        );

        const projectsBlock = visibleProjects.length > 0 && (
          <Section title="Projects">
            {visibleProjects.map((p, i) => {
              const upd = (patch: Partial<typeof p>) => set({ projects: replace(r.projects, i, { ...p, ...patch }) });
              return (
                <div key={i} className="rd-item group relative break-inside-avoid">
                  {editable && (
                    <RemoveRowButton title="Remove project" onClick={() => set({ projects: r.projects.filter((_, j) => j !== i) })} />
                  )}
                  <TitleRow
                    left={<Text value={p.name} editable={editable} placeholder="Project" onSave={(v) => upd({ name: v })} />}
                    right={
                      (p.link.trim() || editable) && (
                        <Text value={editable ? p.link : shortLink(p.link)} editable={editable} placeholder="link" onSave={(v) => upd({ link: v })} />
                      )
                    }
                  />
                  {(p.tech.some((t) => t.trim()) || editable) && (
                    <Text
                      className="rd-meta"
                      value={p.tech.map((t) => t.trim()).filter(Boolean).join(", ")}
                      editable={editable}
                      placeholder="tech, comma separated"
                      onSave={(v) => upd({ tech: splitBy(v, ",") })}
                    />
                  )}
                  <Bullets items={p.bullets} editable={editable} onSave={(b) => upd({ bullets: b })} />
                </div>
              );
            })}
          </Section>
        );

        return r.layout === "projects_first" ? (
          <>
            {projectsBlock}
            {experienceBlock}
          </>
        ) : (
          <>
            {experienceBlock}
            {projectsBlock}
          </>
        );
      })()}

      {visibleEducation.length > 0 && (
        <Section title="Education">
          {visibleEducation.map((e, i) => {
            const upd = (patch: Partial<typeof e>) => set({ education: replace(r.education, i, { ...e, ...patch }) });
            const hasDegree = !!e.degree.trim();
            const hasSchool = !!e.school.trim();
            return (
              <div key={i} className="rd-edu group relative break-inside-avoid">
                {editable && (
                  <RemoveRowButton title="Remove education" onClick={() => set({ education: r.education.filter((_, j) => j !== i) })} />
                )}
                {/* degree left, year right, school under it (only the school when there is no degree) */}
                <TitleRow
                  left={
                    editable || hasDegree ? (
                      <Text value={e.degree} editable={editable} placeholder="Degree" onSave={(v) => upd({ degree: v })} />
                    ) : (
                      <span>{e.school}</span>
                    )
                  }
                  right={(e.year.trim() || editable) && <Text value={e.year} editable={editable} placeholder="Year" onSave={(v) => upd({ year: v })} />}
                />
                {(editable || (hasDegree && hasSchool)) && (
                  <Text className="rd-meta" value={e.school} editable={editable} placeholder="School" onSave={(v) => upd({ school: v })} />
                )}
                {(e.details.trim() || editable) && (
                  <Text className="rd-meta rd-details" value={e.details} editable={editable} placeholder="details" onSave={(v) => upd({ details: v })} />
                )}
              </div>
            );
          })}
        </Section>
      )}

      {visibleCerts.length > 0 && (
        <Section title="Certifications">
          <Bullets items={visibleCerts} editable={editable} onSave={(b) => set({ certifications: b })} />
        </Section>
      )}

      {visibleOther.map((sec, i) => (
        <div key={i} className="group relative">
          {editable && (
            <RemoveRowButton title="Remove section" onClick={() => set({ other_sections: r.other_sections.filter((_, j) => j !== i) })} />
          )}
          <Section
            title={sec.title}
            titleNode={
              editable ? (
                <Text
                  value={sec.title}
                  editable
                  placeholder="Section title"
                  onSave={(v) => set({ other_sections: replace(r.other_sections, i, { ...sec, title: v || "Additional" }) })}
                />
              ) : undefined
            }
          >
            <Bullets items={sec.items} editable={editable} onSave={(b) => set({ other_sections: replace(r.other_sections, i, { ...sec, items: b }) })} />
          </Section>
        </div>
      ))}
    </div>
  );
}

function RemoveRowButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="no-print absolute top-0 -right-6 hidden rounded p-0.5 text-neutral-400 group-hover:block hover:bg-neutral-100 hover:text-neutral-600"
      title={title}
      aria-label={title}
      onClick={onClick}
    >
      <X className="h-3.5 w-3.5" />
    </button>
  );
}

/* ------------------------------------------------------------------ pieces */
function Section({ title, titleNode, children }: { title: string; titleNode?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h2 className="rd-h">{titleNode ?? title}</h2>
      {children}
    </section>
  );
}

/** A SemiBold title with grey dates (or a link) on the right of its first line; the title comes first for ATS. */
function TitleRow({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return (
    <div className="rd-title-row">
      <span className="rd-title">{left}</span>
      {right ? <span className="rd-right">{right}</span> : null}
    </div>
  );
}

function Bullets({ items, editable, onSave }: { items: string[]; editable: boolean; onSave: (b: string[]) => void }) {
  const cleanItems = editable ? items : items.map((s) => s.trim()).filter(Boolean);
  if (!editable && cleanItems.length === 0) return null;
  return (
    <ul className="rd-bullets">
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
        <li className="rd-add no-print">
          <button
            type="button"
            className="inline-flex items-center gap-1 font-sans text-[11px] text-neutral-400 hover:text-neutral-600"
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

/** Scales the 794px A4 sheet to fit a compact container while preserving print typography & page breaks. */
export function ScaledA4Preview({
  resume,
  template,
  dimmed = false,
  className = "h-full max-h-[70vh] lg:max-h-full",
}: {
  resume: TailoredResume;
  template: ResumeTemplate;
  dimmed?: boolean;
  className?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(320);
  const [sheetHeight, setSheetHeight] = useState(1123);
  // "Fit on 1 page", like the downloaded PDF (pdf.py resume_pdf_info): a resume that runs to 2 pages at normal
  // size is tightened one FIT_STEP at a time until it fits; 3+ pages, or no step fits, keep the normal size.
  const [fit, setFit] = useState<{ key: string; step: number; done: boolean }>({ key: "", step: 0, done: false });
  const fitKey = `${template}|${JSON.stringify(resume)}`;
  const step = fit.key === fitKey ? fit.step : 0;

  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const pages = Math.max(1, Math.ceil((sheet.scrollHeight - 24) / 1123));
    if (fit.key !== fitKey) {
      // a new resume or layout: measured at normal size (step 0) on this render
      setFit({ key: fitKey, step: pages === 2 && fitStepAllowed(template, 1) ? 1 : 0, done: pages !== 2 });
      return;
    }
    if (fit.done || pages === 1) {
      if (!fit.done) setFit({ ...fit, done: true });
      return;
    }
    const next = fit.step + 1;
    setFit(fitStepAllowed(template, next) ? { ...fit, step: next } : { ...fit, step: 0, done: true });
  }, [fitKey, fit, template]);

  // the resume fonts arrive after the first paint and change the height: measure again once they are in
  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => live && setFit({ key: "", step: 0, done: false }));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const box = boxRef.current;
    const sheet = sheetRef.current;
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (box && box.clientWidth > 0) setBoxWidth(box.clientWidth);
      if (sheet && sheet.scrollHeight > 0) setSheetHeight(sheet.scrollHeight);
    });
    if (box) ro.observe(box);
    if (sheet) ro.observe(sheet);
    return () => ro.disconnect();
  }, []);

  const a4H = 1123;
  const scale = Math.min(1, Math.max(0.05, boxWidth / 794)); // a thumbnail is ~12%: never crop a small box
  const fullHeight = Math.max(a4H, sheetHeight);
  const scaledHeight = Math.round(fullHeight * scale);
  const pageCount = Math.max(1, Math.ceil((fullHeight - 24) / a4H));

  return (
    <div className={`min-w-0 overflow-x-hidden overflow-y-auto rounded-sm shadow-md ring-1 ring-black/10 ${className}`}>
      <div ref={boxRef} style={{ height: scaledHeight }} className="relative w-full overflow-hidden bg-white">
        <div
          ref={sheetRef}
          style={{
            width: 794,
            minHeight: a4H,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
          className={dimmed ? "pointer-events-none opacity-60 select-none" : ""}
        >
          <ResumeDocument resume={resume} template={template} fitStep={step} />
        </div>
        {pageCount > 1 &&
          Array.from({ length: pageCount - 1 }, (_, i) => {
            const topPx = Math.round((i + 1) * a4H * scale);
            return (
              <div
                key={i}
                style={{ top: topPx }}
                className="pointer-events-none absolute inset-x-0 flex items-center justify-end border-t border-dashed border-neutral-300 pr-2"
              >
                <span className="-mt-2 rounded bg-neutral-100 px-1.5 py-0.5 text-[9px] font-medium text-neutral-500">
                  Page {i + 2}
                </span>
              </div>
            );
          })}
      </div>
    </div>
  );
}

/** Quick-add bar for adding new entries or missing job keywords to an editable resume. */
export function ResumeAddControls({
  resume,
  onChange,
  compact = false,
}: {
  resume: TailoredResume;
  onChange: (next: TailoredResume) => void;
  compact?: boolean;
}) {
  const existingSkillsLower = new Set(
    (resume.skills ?? []).flatMap((g) => g.items.map((s) => s.trim().toLowerCase())).filter(Boolean),
  );
  const addableMissingKeywords = (resume.notes?.not_claimed ?? []).filter(
    (kw) => !existingSkillsLower.has(kw.trim().toLowerCase()),
  );

  function addSkillKeyword(keyword: string) {
    const trimmed = keyword.trim();
    if (!trimmed) return;
    const skills = resume.skills.length
      ? resume.skills.map((g, idx) =>
          idx === 0 && !g.items.some((s) => s.toLowerCase() === trimmed.toLowerCase())
            ? { ...g, items: [...g.items, trimmed] }
            : g,
        )
      : [{ group: "Additional Skills", items: [trimmed] }];
    onChange({ ...resume, skills });
  }

  const actions: { label: string; apply: () => TailoredResume }[] = [
    {
      label: "Skill group",
      apply: () => ({ ...resume, skills: [...resume.skills, { group: "Skills", items: ["New skill"] }] }),
    },
    {
      label: "Experience",
      apply: () => ({
        ...resume,
        experience: [
          ...resume.experience,
          {
            title: "Role Title",
            company: "Company Name",
            location: "",
            start: "2024",
            end: "Present",
            bullets: ["Describe your impact or key achievement"],
          },
        ],
      }),
    },
    {
      label: "Project",
      apply: () => ({
        ...resume,
        projects: [
          ...resume.projects,
          { name: "Project Name", link: "", tech: ["Tech"], bullets: ["What you built and measurable outcome"] },
        ],
      }),
    },
    {
      label: "Education",
      apply: () => ({
        ...resume,
        education: [...resume.education, { degree: "Degree", school: "Institution", year: "2024", details: "" }],
      }),
    },
    {
      label: "Certification",
      apply: () => ({ ...resume, certifications: [...resume.certifications, "Certification Name"] }),
    },
    {
      label: "Custom section",
      apply: () => ({
        ...resume,
        other_sections: [...resume.other_sections, { title: "Achievements", items: ["Highlight or award"] }],
      }),
    },
  ];

  return (
    <div className={`space-y-2 text-xs ${compact ? "" : "rounded-2xl border border-border bg-surface p-3.5 shadow-sm"}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 font-semibold text-foreground">Add to resume:</span>
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            onClick={() => onChange(a.apply())}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1 font-medium text-foreground transition hover:border-foreground/50"
          >
            <Plus className="h-3 w-3" /> {a.label}
          </button>
        ))}
      </div>

      {addableMissingKeywords.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
          <span className="text-[11px] text-muted">Missing job keywords (click to add to Skills if true):</span>
          {addableMissingKeywords.map((kw) => (
            <button
              key={kw}
              type="button"
              onClick={() => addSkillKeyword(kw)}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-foreground transition hover:border-foreground/50"
            >
              <Plus className="h-2.5 w-2.5" /> {kw}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
